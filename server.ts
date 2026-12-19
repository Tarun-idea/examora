import 'dotenv/config';
import compression from 'compression';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ServerAdminAuthService,
  hashStudentPassword,
  hashStudentPasswordAsync,
  isHashedStudentPassword,
  verifyStudentPasswordAsync,
  sanitizeText,
  sanitizeSafeUrl,
  SlidingWindowRateLimiter,
} from './serverAuth.ts';
import {
  getNativeCompilerCapabilities,
  runCodeAgainstTestCases,
  runCodeWithCustomInput,
} from './serverCodeRunner.ts';
import {
  checkBlockedBotUserAgent,
  evaluateCountryAccess,
  isSocialMediaReferrer,
  normalizeCountryCodeList,
} from './serverPrivacy.ts';
import type { ProgrammingLanguage } from './src/utils/examLogic.ts';
import { normalizeCertificateTemplate } from './src/utils/certificateTemplateDefaults.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prevent transient background network/Firestore errors from crashing the server process
process.on('unhandledRejection', (reason) => {
  console.error('[ExamFlow] Unhandled promise rejection (kept alive):', reason);
});

// Keep live-mutated runtime state & admin auth hashes in a hidden, gitignored dot-folder
// so it persists across container restarts WITHOUT showing up or causing errors in the IDE file tree.
// On read-only or non-root Cloud Run filesystems, fall back automatically to os.tmpdir().
function resolveWritableDataDir(): string {
  const preferred =
    process.env.EXAMFLOW_DATA_DIR || path.join(__dirname, '.examflow-store');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true });
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const tmpFallback = path.join(os.tmpdir(), 'examflow-store');
    try {
      if (!fs.existsSync(tmpFallback)) {
        fs.mkdirSync(tmpFallback, { recursive: true });
      }
    } catch {
      // ignore fallback mkdir errors
    }
    return tmpFallback;
  }
}

const DATA_DIR = resolveWritableDataDir();
const DATA_ASSETS_DIR = path.join(DATA_DIR, 'assets');
const PUBLIC_ASSETS_DIR = path.join(__dirname, 'public', 'assets');
const STATE_FILE = path.join(DATA_DIR, 'examflow_shared_state.json');
const adminAuth = new ServerAdminAuthService(DATA_DIR);
let lastPersistedStateJson = '';

// Hardened firestore.rules restricts direct Firestore access to verified Firebase Admin sessions.
// Express persists authoritative platform state atomically to DATA_DIR/examflow_shared_state.json.
const serverFirestoreDb: null = null;

interface SharedSyncPayload {
  updatedAt: number;
  state: Record<string, any>;
}

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DATA_ASSETS_DIR)) {
      fs.mkdirSync(DATA_ASSETS_DIR, { recursive: true });
    }
  } catch {
    // ignore fs errors on read-only mounts
  }
}

function writeFileAtomic(filePath: string, content: string | Buffer) {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore temp cleanup errors
    }
    fs.writeFileSync(filePath, content);
  }
}

async function writeFileAtomicAsync(
  filePath: string,
  content: string | Buffer,
  isStillCurrent?: () => boolean
) {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto
    .randomBytes(4)
    .toString('hex')}.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, content);
    if (isStillCurrent && !isStillCurrent()) {
      await fs.promises.unlink(tmpPath).catch(() => {});
      return false;
    }
    await fs.promises.rename(tmpPath, filePath);
    return true;
  } catch {
    try {
      await fs.promises.unlink(tmpPath);
    } catch {
      // ignore temp cleanup errors
    }
    if (isStillCurrent && !isStillCurrent()) {
      return false;
    }
    await fs.promises.writeFile(filePath, content);
    return true;
  }
}

const IMAGE_MIME_TO_EXT: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  jpg: 'jpg',
  webp: 'webp',
  gif: 'gif',
};

const ASSET_EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

/**
 * Extracts oversized inline base64 data:image/... strings into real binary image files
 * under data/assets/ so examflow_shared_state.json stays compact, fast, and easy to inspect/download.
 */
function externalizeInlineImageDataUrl(rawUrl?: string): {
  url: string;
  migrated: boolean;
} {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { url: rawUrl || '', migrated: false };
  }
  const trimmed = rawUrl.trim();
  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    return { url: '/assets/panimalar-crest.png', migrated: true };
  }
  if (!trimmed.startsWith('data:image/') || trimmed.length <= 2048) {
    return { url: trimmed, migrated: false };
  }
  const match = trimmed.match(
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i
  );
  if (!match) {
    return { url: trimmed, migrated: false };
  }
  const mimeSub = match[1].toLowerCase();
  const ext = IMAGE_MIME_TO_EXT[mimeSub];
  if (!ext) {
    return { url: trimmed, migrated: false };
  }
  try {
    const cleanB64 = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return { url: trimmed, migrated: false };
    }
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12);
    const filename = `college-logo-${hash}.${ext}`;
    const destPath = path.join(DATA_ASSETS_DIR, filename);
    ensureDataDir();
    if (!fs.existsSync(destPath)) {
      writeFileAtomic(destPath, buffer);
    }
    return { url: `/api/assets/${filename}`, migrated: true };
  } catch {
    return { url: trimmed, migrated: false };
  }
}

const VALID_SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

function normalizeServerSection(sec?: string): string {
  if (!sec) return 'A';
  const clean = String(sec)
    .replace(/^section\s+/i, '')
    .trim()
    .toUpperCase();
  if (VALID_SECTIONS.includes(clean)) return clean;
  const firstChar = clean.charAt(0);
  if (VALID_SECTIONS.includes(firstChar)) return firstChar;
  return 'L';
}

function normalizeAndDedupeServerSections(arr?: any[]): string[] {
  if (!Array.isArray(arr)) return ['A'];
  if (arr.length === 0) return [];
  const unique = Array.from(new Set(arr.map((c) => normalizeServerSection(String(c)))));
  return unique.sort((a, b) => VALID_SECTIONS.indexOf(a) - VALID_SECTIONS.indexOf(b));
}

function isCorruptedMojibakeText(text?: string): boolean {
  if (!text || typeof text !== 'string') return true;
  const trimmed = text.trim();
  if (!trimmed) return true;
  let badCount = 0;
  let asciiAlphaNum = 0;
  let printableAscii = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57)
    ) {
      asciiAlphaNum++;
      printableAscii++;
    } else if (code >= 32 && code <= 126) {
      printableAscii++;
    } else if (
      code < 32 &&
      code !== 9 &&
      code !== 10 &&
      code !== 13
    ) {
      badCount += 2;
    } else if (code >= 127 && code <= 255) {
      badCount++;
    } else if (code === 65533) {
      badCount += 2;
    }
  }
  if (asciiAlphaNum === 0) {
    // Allow standalone printable ASCII code/symbol lines such as `{`, `}`, `};`, `* * *`, `---`
    return !(badCount === 0 && printableAscii > 0);
  }
  return badCount / trimmed.length > 0.12;
}

function sortServerStudentsBySectionAndName(students: any[]): any[] {
  return [...students].sort((a, b) => {
    const secA = normalizeServerSection(a?.section);
    const secB = normalizeServerSection(b?.section);
    const idxA = VALID_SECTIONS.indexOf(secA);
    const idxB = VALID_SECTIONS.indexOf(secB);
    if (idxA !== idxB) return idxA - idxB;

    const nameCmp = String(a?.name || '')
      .trim()
      .localeCompare(String(b?.name || '').trim(), undefined, { sensitivity: 'base' });
    if (nameCmp !== 0) return nameCmp;

    return String(a?.studentId || '')
      .trim()
      .localeCompare(String(b?.studentId || '').trim(), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
  });
}

const LEGACY_PURGED_QUESTION_IDS = new Set([
  'q-1793854326823-a32',
  'q-1793854397160-tms',
  'q-1793854455536-6bj',
  'q-1793861915239-f4y',
  'q-1793856022167-ruw',
  'q-1793860253544-gue',
  'q-1793854611447-2l5',
  'q-1793861853240-iur',
  'q-1793854501466-mtu',
  'q-1793860336057-zmg',
]);

function sanitizeStudentRecord(raw: any): any {
  const s = raw && typeof raw === 'object' ? { ...raw } : {};
  const cleanStudentId = sanitizeText(String(s.studentId || ''), 64).toUpperCase();
  const rawPlainPass = typeof s.password === 'string' ? s.password.trim() : '';
  const rawHashPass = typeof s.passwordHash === 'string' ? s.passwordHash.trim() : '';

  let passwordHash = '';
  if (rawPlainPass) {
    passwordHash = hashStudentPassword(rawPlainPass);
  } else if (rawHashPass) {
    passwordHash = hashStudentPassword(rawHashPass);
  } else if (cleanStudentId) {
    passwordHash = hashStudentPassword(cleanStudentId);
  }

  delete s.password;
  delete s.hasPassword;

  return {
    ...s,
    studentId: cleanStudentId || String(s.studentId || ''),
    name: sanitizeText(String(s.name || ''), 160) || `Student ${cleanStudentId}`,
    email: sanitizeText(String(s.email || ''), 160),
    department: sanitizeText(String(s.department || ''), 160),
    year: sanitizeText(String(s.year || ''), 40),
    section: normalizeServerSection(s.section),
    phone: s.phone !== undefined ? sanitizeText(String(s.phone), 40) : undefined,
    dateOfBirth:
      s.dateOfBirth !== undefined ? sanitizeText(String(s.dateOfBirth), 40) : undefined,
    gender: s.gender !== undefined ? sanitizeText(String(s.gender), 40) : undefined,
    cgpa: s.cgpa !== undefined ? sanitizeText(String(s.cgpa), 20) : undefined,
    address: s.address !== undefined ? sanitizeText(String(s.address), 300) : undefined,
    city: s.city !== undefined ? sanitizeText(String(s.city), 100) : undefined,
    guardianName:
      s.guardianName !== undefined ? sanitizeText(String(s.guardianName), 160) : undefined,
    guardianPhone:
      s.guardianPhone !== undefined ? sanitizeText(String(s.guardianPhone), 40) : undefined,
    linkedinUrl:
      s.linkedinUrl !== undefined ? sanitizeSafeUrl(s.linkedinUrl, false) : undefined,
    githubUrl:
      s.githubUrl !== undefined ? sanitizeSafeUrl(s.githubUrl, false) : undefined,
    skills: s.skills !== undefined ? sanitizeText(String(s.skills), 500) : undefined,
    bio: s.bio !== undefined ? sanitizeText(String(s.bio), 1500) : undefined,
    passwordHash,
  };
}

function sanitizeFacultyRecord(f: any): any {
  if (!f || typeof f !== 'object') return f;
  const cleanStaffId = sanitizeText(String(f.staffId || ''), 64).toUpperCase();
  const cleanId =
    sanitizeText(String(f.id || ''), 120) ||
    `fac-${cleanStaffId.toLowerCase().replace(/[^a-z0-9_-]/g, '') || Date.now()}`;
  const rawPlain = typeof f.password === 'string' ? f.password.trim() : '';
  const rawHash = typeof f.passwordHash === 'string' ? f.passwordHash.trim() : '';
  let passwordHash = '';
  if (rawPlain) {
    passwordHash = hashStudentPassword(rawPlain);
  } else if (rawHash) {
    passwordHash = hashStudentPassword(rawHash);
  } else if (cleanStaffId) {
    passwordHash = hashStudentPassword(cleanStaffId);
  }

  const assignedSubjectIds = Array.isArray(f.assignedSubjectIds)
    ? Array.from(
        new Set(
          f.assignedSubjectIds
            .map((id: any) => sanitizeText(String(id || ''), 120))
            .filter(Boolean)
        )
      )
    : [];
  const assignedSections = normalizeAndDedupeServerSections(
    Array.isArray(f.assignedSections) ? f.assignedSections : []
  );

  return {
    id: cleanId,
    staffId: cleanStaffId,
    name: sanitizeText(String(f.name || ''), 160) || `Faculty ${cleanStaffId}`,
    email: sanitizeText(String(f.email || ''), 160).toLowerCase(),
    department: sanitizeText(String(f.department || 'AI & Data Science'), 160),
    designation: sanitizeText(String(f.designation || 'Assistant Professor'), 120),
    role: 'faculty' as const,
    assignedSubjectIds,
    assignedSections,
    status: f.status === 'Inactive' ? 'Inactive' : 'Active',
    sessionVersion: Math.max(1, Number(f.sessionVersion || 1)),
    createdAt: sanitizeText(
      String(f.createdAt || new Date().toISOString().split('T')[0]),
      40
    ),
    updatedAtMs: Number(f.updatedAtMs || Date.now()),
    passwordHash,
  };
}

function sanitizeServerStateCollections(stateObj: Record<string, any>): Record<string, any> {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  if (Array.isArray(stateObj.students)) {
    stateObj.students = sortServerStudentsBySectionAndName(
      stateObj.students.map((s: any) => sanitizeStudentRecord(s))
    );
  }
  if (Array.isArray(stateObj.faculty)) {
    stateObj.faculty = stateObj.faculty
      .filter((f: any) => f && typeof f === 'object' && (f.staffId || f.id))
      .map((f: any) => sanitizeFacultyRecord(f));
  }
  if (Array.isArray(stateObj.subjects)) {
    stateObj.subjects = stateObj.subjects.map((sub: any) => {
      const clean = normalizeAndDedupeServerSections(sub.cohorts);
      return {
        ...sub,
        cohorts: clean.length > 0 ? clean : ['A'],
      };
    });
  }
  if (Array.isArray(stateObj.questions)) {
    stateObj.questions = stateObj.questions
      .filter(
        (q: any) =>
          q &&
          typeof q === 'object' &&
          !LEGACY_PURGED_QUESTION_IDS.has(String(q.id || '')) &&
          !isCorruptedMojibakeText(q.text)
      )
      .map((q: any) => {
        if (q.type === 'programming') {
          const rawLang = String(q.programmingLanguage || 'c').trim().toLowerCase();
          const migratedLang =
            rawLang === 'typescript' || rawLang === 'ts'
              ? 'javascript'
              : rawLang === 'jdk' || rawLang === 'openjdk'
              ? 'java'
              : q.programmingLanguage;
          const nextQ =
            migratedLang !== q.programmingLanguage
              ? { ...q, programmingLanguage: migratedLang }
              : q;

          if (typeof nextQ.starterCode === 'string') {
            const code = nextQ.starterCode.trim();
            const hasTodo = /\bTODO\b/i.test(code);
            const hasSolutionOutput =
              /\b(printf|puts|putchar|cout|print|System\.out\.print|Console\.Write|console\.log|fmt\.Print|println!)\b/.test(
                code
              );
            if (!hasTodo && hasSolutionOutput) {
              const lang = String(nextQ.programmingLanguage || 'c').toLowerCase();
              const fallbackStarter =
                lang === 'python'
                  ? "# Write your Python solution below\n\ndef solve():\n    # TODO: Implement logic and print the required output\n    pass\n\nif __name__ == '__main__':\n    solve()"
                  : lang === 'cpp'
                  ? '#include <iostream>\nusing namespace std;\n\nint main() {\n    // TODO: Read input from cin, implement your solution, and print output\n    return 0;\n}'
                  : lang === 'java'
                  ? 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // TODO: Read input, implement your solution, and print output\n    }\n}'
                  : lang === 'javascript'
                  ? '// Read from INPUT string and log output using console.log()\nconst lines = INPUT.trim().split(/\\s+/);\n// TODO: Implement your solution here\n'
                  : lang === 'sql'
                  ? '-- TODO: Write your SQL query below (SQLite syntax)\nSELECT * FROM input_values;\n'
                  : '#include <stdio.h>\n\nint main() {\n    // TODO: Read input using scanf, implement your solution, and print the result using printf\n    return 0;\n}';
              return {
                ...nextQ,
                starterCode: fallbackStarter,
              };
            }
          }
          return nextQ;
        }
        return q;
      });
  }
  if (Array.isArray(stateObj.exams)) {
    const qByExam = new Map<string, number>();
    if (Array.isArray(stateObj.questions)) {
      for (const q of stateObj.questions) {
        if (q?.examId) {
          qByExam.set(
            q.examId,
            (qByExam.get(q.examId) || 0) + (Number(q.marks) || 0)
          );
        }
      }
    }
    stateObj.exams = stateObj.exams.map((ex: any) => {
      const qMarks = qByExam.get(ex.id) || 0;
      const cohorts = Array.isArray(ex.assignedCohorts)
        ? normalizeAndDedupeServerSections(ex.assignedCohorts)
        : [...VALID_SECTIONS];
      const studentSet = new Set<string>(
        Array.isArray(ex.assignedStudentIds) ? ex.assignedStudentIds : []
      );
      if (Array.isArray(stateObj.students)) {
        for (const s of stateObj.students) {
          if (s?.id && cohorts.includes(normalizeServerSection(s.section))) {
            studentSet.add(s.id);
          }
        }
      }
      return {
        ...ex,
        status: ex.status || 'Published',
        totalMarks: qMarks > 0 ? qMarks : ex.totalMarks,
        assignedCohorts: cohorts,
        assignedStudentIds: Array.from(studentSet),
      };
    });
  }
  // Never persist or return plaintext Admin passwords in shared state,
  // and extract oversized inline base64 logos into real image files under data/assets/
  if (stateObj.settings && typeof stateObj.settings === 'object') {
    if ('adminPassword' in stateObj.settings) {
      const { adminPassword: _removed, ...safeSettings } = stateObj.settings;
      stateObj.settings = safeSettings;
    }
    if ('websiteUrl' in stateObj.settings) {
      stateObj.settings = {
        ...stateObj.settings,
        websiteUrl: sanitizeSafeUrl(stateObj.settings.websiteUrl, false),
      };
    }
    const currentLogo = String(stateObj.settings.collegeLogoUrl || '').trim();
    if (
      !currentLogo ||
      currentLogo.includes('college-logo-bd9fb83a48b7') ||
      currentLogo.startsWith('/assets/aistudio/')
    ) {
      stateObj.settings = {
        ...stateObj.settings,
        collegeLogoUrl: '/assets/panimalar-crest.png',
      };
      stateObj.settingsUpdatedAt = Math.max(
        Date.now(),
        Number(stateObj.settingsUpdatedAt || 0) + 1
      );
    } else {
      const extRes = externalizeInlineImageDataUrl(currentLogo);
      if (extRes.migrated) {
        stateObj.settings = {
          ...stateObj.settings,
          collegeLogoUrl: extRes.url,
        };
        stateObj.settingsUpdatedAt = Math.max(
          Date.now(),
          Number(stateObj.settingsUpdatedAt || 0) + 1
        );
      } else if (!currentLogo.startsWith('data:image/')) {
        const safeLogo = sanitizeSafeUrl(currentLogo, true);
        stateObj.settings = {
          ...stateObj.settings,
          collegeLogoUrl: safeLogo || '/assets/panimalar-crest.png',
        };
      }
    }
  }
  return stateObj;
}

function hasPlaintextStudentPasswords(stateObj?: Record<string, any>): boolean {
  if (!stateObj) return false;
  const studentHasPlain =
    Array.isArray(stateObj.students) &&
    stateObj.students.some(
      (s: any) =>
        s &&
        typeof s === 'object' &&
        ((typeof s.password === 'string' && s.password.trim().length > 0) ||
          (typeof s.passwordHash === 'string' &&
            s.passwordHash.trim().length > 0 &&
            !isHashedStudentPassword(s.passwordHash)) ||
          (!s.password && !s.passwordHash))
    );
  const facultyHasPlain =
    Array.isArray(stateObj.faculty) &&
    stateObj.faculty.some(
      (f: any) =>
        f &&
        typeof f === 'object' &&
        ((typeof f.password === 'string' && f.password.trim().length > 0) ||
          (typeof f.passwordHash === 'string' &&
            f.passwordHash.trim().length > 0 &&
            !isHashedStudentPassword(f.passwordHash)) ||
          (!f.password && !f.passwordHash))
    );
  return studentHasPlain || facultyHasPlain;
}

function loadServerState(): SharedSyncPayload {
  try {
    ensureDataDir();
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.state) {
        const legacyEmail = parsed.state?.settings?.adminEmail;
        const legacyPass = parsed.state?.settings?.adminPassword;
        adminAuth.migrateLegacyAdminCredentials(legacyEmail, legacyPass);

        const hadPlaintextPass = Boolean(
          parsed.state?.settings && 'adminPassword' in parsed.state.settings
        );
        const hadPlaintextStudentPass = hasPlaintextStudentPasswords(parsed.state);
        const rawLogoOnDisk = String(parsed.state?.settings?.collegeLogoUrl || '').trim();
        const hadLegacyOrOversizedLogo =
          !rawLogoOnDisk ||
          rawLogoOnDisk.includes('college-logo-bd9fb83a48b7') ||
          rawLogoOnDisk.startsWith('/assets/aistudio/') ||
          (rawLogoOnDisk.startsWith('data:image/') && rawLogoOnDisk.length > 2048);

        parsed.state = sanitizeServerStateCollections(parsed.state);
        const serializedState = JSON.stringify(parsed.state);
        lastPersistedStateJson = serializedState;

        if (hadPlaintextPass || hadLegacyOrOversizedLogo || hadPlaintextStudentPass) {
          try {
            writeFileAtomic(STATE_FILE, JSON.stringify(parsed, null, 2));
          } catch {
            // ignore write errors
          }
        }
        return parsed as SharedSyncPayload;
      }
    }
  } catch {
    // ignore read errors
  }
  return {
    updatedAt: 0,
    state: {},
  };
}

let memoryStore: SharedSyncPayload = loadServerState();

function hasMeaningfulState(st?: Record<string, any>): boolean {
  if (!st || typeof st !== 'object') return false;
  return (
    Number(st.adminUpdatedAt || 0) > 0 ||
    (Array.isArray(st.students) && st.students.length > 0) ||
    (Array.isArray(st.subjects) && st.subjects.length > 0) ||
    (Array.isArray(st.exams) && st.exams.length > 0)
  );
}

const DEFERRED_DISK_FLUSH_MS = 1000;
let diskFlushTimer: ReturnType<typeof setTimeout> | null = null;
let diskFlushInFlight: Promise<void> | null = null;
let diskFlushPending = false;
let diskWriteGeneration = 0;

function flushServerStateToDiskSync() {
  if (diskFlushTimer) {
    clearTimeout(diskFlushTimer);
    diskFlushTimer = null;
  }
  diskFlushPending = false;
  diskWriteGeneration += 1;
  const payload = memoryStore;
  const nextStateJson = JSON.stringify(payload.state);
  if (nextStateJson !== lastPersistedStateJson || !fs.existsSync(STATE_FILE)) {
    try {
      writeFileAtomic(STATE_FILE, JSON.stringify(payload, null, 2));
      lastPersistedStateJson = nextStateJson;
    } catch {
      // ignore write errors if ephemeral filesystem
    }
  }
}

async function runCoalescedDiskFlushAsync(): Promise<void> {
  if (diskFlushInFlight) {
    diskFlushPending = true;
    return;
  }
  diskFlushInFlight = (async () => {
    try {
      while (diskFlushPending) {
        diskFlushPending = false;
        const snapshot = memoryStore;
        const nextStateJson = JSON.stringify(snapshot.state);
        const startGen = diskWriteGeneration;
        if (nextStateJson !== lastPersistedStateJson || !fs.existsSync(STATE_FILE)) {
          try {
            const wrote = await writeFileAtomicAsync(
              STATE_FILE,
              JSON.stringify(snapshot, null, 2),
              () => diskWriteGeneration === startGen
            );
            if (wrote && diskWriteGeneration === startGen) {
              lastPersistedStateJson = nextStateJson;
            }
          } catch {
            // ignore write errors if ephemeral filesystem
          }
        }
      }
    } finally {
      diskFlushInFlight = null;
      if (diskFlushPending) {
        scheduleDeferredDiskFlush();
      }
    }
  })();
  await diskFlushInFlight;
}

function scheduleDeferredDiskFlush() {
  diskFlushPending = true;
  if (diskFlushTimer || diskFlushInFlight) return;
  diskFlushTimer = setTimeout(() => {
    diskFlushTimer = null;
    void runCoalescedDiskFlushAsync();
  }, DEFERRED_DISK_FLUSH_MS);
  if (typeof diskFlushTimer.unref === 'function') {
    diskFlushTimer.unref();
  }
}

function saveServerState(
  payload: SharedSyncPayload,
  _mirrorToFirestore = false,
  options?: { deferDiskFlush?: boolean }
) {
  payload.state = sanitizeServerStateCollections(payload.state);
  memoryStore = payload;
  if (options?.deferDiskFlush) {
    scheduleDeferredDiskFlush();
    return;
  }
  flushServerStateToDiskSync();
}

function hydrateServerStateFromFirestore(): Promise<void> {
  // Server-side persistence is authoritative via local atomic storage; Firestore remains locked by verified Admin rules.
  void serverFirestoreDb;
  return Promise.resolve();
}

function mergeArrayById(
  existingArr: any[] = [],
  incomingArr: any[] = [],
  deletedSet: Set<string>,
  isStudentArray = false,
  isAttemptArray = false,
  preferIncoming = false
): any[] {
  const map = new Map<string, any>();
  const stuIdToKey = new Map<string, string>();

  const statusRank: Record<string, number> = {
    'in-progress': 1,
    submitted: 2,
    evaluated: 3,
    published: 4,
  };

  const processItem = (item: any, fromIncoming: boolean) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || '');
    if (!id || deletedSet.has(id) || LEGACY_PURGED_QUESTION_IDS.has(id)) return;

    const normStuId =
      isStudentArray && item.studentId
        ? String(item.studentId).trim().toUpperCase()
        : '';

    if (normStuId) {
      const stuKey = `stuid:${normStuId.toLowerCase()}`;
      if (deletedSet.has(stuKey)) return;
    }

    const idMatch = map.has(id) ? id : undefined;
    const stuMatch = normStuId ? stuIdToKey.get(normStuId) : undefined;
    const matchedKey = idMatch || stuMatch;

    if (!matchedKey) {
      map.set(id, item);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
      return;
    }

    const prevIdObj = idMatch ? map.get(idMatch) : undefined;
    const prevStuObj = stuMatch ? map.get(stuMatch) : undefined;
    const prev =
      prevIdObj && prevStuObj && idMatch !== stuMatch
        ? Number(prevIdObj.updatedAtMs || 0) >= Number(prevStuObj.updatedAtMs || 0)
          ? prevIdObj
          : prevStuObj
        : prevIdObj || prevStuObj;

    if (!prev) {
      map.set(id, item);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
      return;
    }

    if (isAttemptArray) {
      const prevRank = statusRank[prev.status] || 0;
      const nextRank = statusRank[item.status] || 0;
      if (nextRank > prevRank) {
        map.set(matchedKey, item);
        return;
      }
      if (nextRank < prevRank) {
        return;
      }
    }

    const prevTime = Number(prev.updatedAtMs || 0);
    const nextTime = Number(item.updatedAtMs || 0);
    if ((fromIncoming && preferIncoming) || nextTime >= prevTime) {
      if (idMatch && idMatch !== id) map.delete(idMatch);
      if (stuMatch && stuMatch !== id) map.delete(stuMatch);
      if (isStudentArray) {
        if (prevIdObj?.studentId) {
          stuIdToKey.delete(String(prevIdObj.studentId).trim().toUpperCase());
        }
        if (prevStuObj?.studentId) {
          stuIdToKey.delete(String(prevStuObj.studentId).trim().toUpperCase());
        }
      }
      const merged: any = { ...prev, ...item, id };
      if (isStudentArray) {
        const incomingPlain =
          typeof item.password === 'string' ? item.password.trim() : '';
        const incomingHash =
          typeof item.passwordHash === 'string' ? item.passwordHash.trim() : '';
        let passwordChanged = false;
        if (incomingPlain) {
          merged.passwordHash = hashStudentPassword(incomingPlain);
          passwordChanged = true;
        } else if (incomingHash) {
          const nextHash = hashStudentPassword(incomingHash);
          passwordChanged = Boolean(prev.passwordHash && prev.passwordHash !== nextHash);
          merged.passwordHash = nextHash;
        } else if (prev.passwordHash) {
          merged.passwordHash = prev.passwordHash;
        } else if (typeof prev.password === 'string' && prev.password.trim()) {
          merged.passwordHash = hashStudentPassword(prev.password.trim());
        }
        const statusDeactivated =
          prev.status !== 'Inactive' && merged.status === 'Inactive';
        const baseVersion = Math.max(
          1,
          Number(prev.sessionVersion || 1),
          Number(item.sessionVersion || 1)
        );
        merged.sessionVersion =
          passwordChanged || statusDeactivated
            ? Math.max(baseVersion, Number(prev.sessionVersion || 1) + 1)
            : baseVersion;
        delete merged.password;
      }
      map.set(id, merged);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
    } else if (idMatch && stuMatch && idMatch !== stuMatch) {
      // Keep the newer existing record and drop the duplicate key
      const winnerKey =
        Number(prevIdObj?.updatedAtMs || 0) >= Number(prevStuObj?.updatedAtMs || 0)
          ? idMatch
          : stuMatch;
      const loserKey = winnerKey === idMatch ? stuMatch : idMatch;
      map.delete(loserKey);
    }
  };

  for (const item of existingArr) processItem(item, false);
  for (const item of incomingArr) processItem(item, true);

  const uniqueOut: any[] = [];
  const seenIds = new Set<string>();
  const seenStuIds = new Set<string>();
  for (const val of map.values()) {
    const vid = String(val?.id || '');
    if (!vid || seenIds.has(vid)) continue;
    if (isStudentArray && val?.studentId) {
      const vsid = String(val.studentId).trim().toUpperCase();
      if (vsid && seenStuIds.has(vsid)) continue;
      if (vsid) seenStuIds.add(vsid);
    }
    seenIds.add(vid);
    uniqueOut.push(val);
  }
  return uniqueOut;
}

function mergeServerStates(
  current: Record<string, any>,
  incoming: Record<string, any>,
  role: 'admin' | 'student' | 'anonymous' = 'admin'
): Record<string, any> {
  const hasCurrentData =
    current &&
    Object.keys(current).length > 0 &&
    (Number(current.adminUpdatedAt || 0) > 0 ||
      (Array.isArray(current.students) && current.students.length > 0) ||
      (Array.isArray(current.subjects) && current.subjects.length > 0) ||
      (Array.isArray(current.exams) && current.exams.length > 0));

  if (!hasCurrentData) {
    return incoming || {};
  }
  if (!incoming || Object.keys(incoming).length === 0) {
    return current;
  }

  // Allow incoming payload to mutate Admin-owned collections whenever the request is from Admin
  const currentAdminTime = Number(current.adminUpdatedAt || 0);
  const incomingAdminTime = Number(incoming.adminUpdatedAt || 0);
  const canMutateAdminData = role === 'admin';

  const mergedDeletedTimestamps: Record<string, number> = {};
  for (const [k, v] of Object.entries(current.deletedTimestamps || {})) {
    mergedDeletedTimestamps[k] = Math.max(
      mergedDeletedTimestamps[k] || 0,
      Number(v || 0)
    );
  }
  if (canMutateAdminData) {
    for (const [k, v] of Object.entries(incoming.deletedTimestamps || {})) {
      mergedDeletedTimestamps[k] = Math.max(
        mergedDeletedTimestamps[k] || 0,
        Number(v || 0)
      );
    }
  }

  const deletedIds = Array.from(
    new Set([
      ...(Array.isArray(current.deletedIds) ? current.deletedIds : []),
      ...(canMutateAdminData && Array.isArray(incoming.deletedIds)
        ? incoming.deletedIds
        : []),
      ...Array.from(LEGACY_PURGED_QUESTION_IDS),
    ])
  );
  const deletedSet = new Set<string>(deletedIds);

  const unmarkIfNewer = (items?: any[], isStudent = false) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const itemTime = Number(item.updatedAtMs || 0);
      if (!itemTime) continue;
      const id = String(item.id || '');
      if (LEGACY_PURGED_QUESTION_IDS.has(id)) continue;
      const delTime = mergedDeletedTimestamps[id] || 0;
      if (id && delTime > 0 && itemTime > delTime) {
        deletedSet.delete(id);
        delete mergedDeletedTimestamps[id];
      }
      if (isStudent && item.studentId) {
        const stuKey = `stuid:${String(item.studentId).trim().toLowerCase()}`;
        const stuDelTime = mergedDeletedTimestamps[stuKey] || delTime || 0;
        if (stuDelTime > 0 && itemTime > stuDelTime) {
          deletedSet.delete(stuKey);
          deletedSet.delete(id);
          delete mergedDeletedTimestamps[stuKey];
          delete mergedDeletedTimestamps[id];
        }
      }
    }
  };

  if (!canMutateAdminData) {
    unmarkIfNewer(current.students, true);
    unmarkIfNewer(current.faculty);
    unmarkIfNewer(current.subjects);
    unmarkIfNewer(current.exams);
    unmarkIfNewer(current.questions);
  } else {
    unmarkIfNewer(incoming.students, true);
    unmarkIfNewer(incoming.faculty);
    unmarkIfNewer(incoming.subjects);
    unmarkIfNewer(incoming.exams);
    unmarkIfNewer(incoming.questions);
  }

  const students = canMutateAdminData
    ? mergeArrayById(current.students, incoming.students, deletedSet, true, false, true)
    : mergeArrayById(current.students, [], deletedSet, true, false);

  const mergeFacultyList = (): any[] => {
    const baseList = Array.isArray(current.faculty) ? current.faculty : [];
    const incomingList =
      canMutateAdminData && Array.isArray(incoming.faculty) ? incoming.faculty : [];
    const byId = new Map<string, any>();
    for (const f of baseList) {
      if (!f || typeof f !== 'object') continue;
      const fid = String(f.id || '');
      const fsid = String(f.staffId || '').trim().toLowerCase();
      if (!fid || deletedSet.has(fid) || (fsid && deletedSet.has(`facid:${fsid}`))) {
        continue;
      }
      byId.set(fid, f);
    }
    for (const f of incomingList) {
      if (!f || typeof f !== 'object') continue;
      const fid = String(f.id || '');
      const fsid = String(f.staffId || '').trim().toLowerCase();
      if (!fid || deletedSet.has(fid) || (fsid && deletedSet.has(`facid:${fsid}`))) {
        continue;
      }
      const prev = byId.get(fid);
      const merged: any = prev ? { ...prev, ...f, id: fid } : { ...f, id: fid };
      const incomingPlain =
        typeof f.password === 'string' ? f.password.trim() : '';
      const incomingHash =
        typeof f.passwordHash === 'string' ? f.passwordHash.trim() : '';
      let passwordChanged = false;
      if (incomingPlain) {
        merged.passwordHash = hashStudentPassword(incomingPlain);
        passwordChanged = true;
      } else if (incomingHash) {
        merged.passwordHash = hashStudentPassword(incomingHash);
      } else if (prev?.passwordHash) {
        merged.passwordHash = prev.passwordHash;
      } else if (typeof prev?.password === 'string' && prev.password.trim()) {
        merged.passwordHash = hashStudentPassword(prev.password.trim());
      }
      delete merged.password;
      const statusDeactivated =
        prev && prev.status !== 'Inactive' && merged.status === 'Inactive';
      const baseVersion = Math.max(
        1,
        Number(prev?.sessionVersion || 1),
        Number(f.sessionVersion || 1)
      );
      merged.sessionVersion =
        passwordChanged || statusDeactivated
          ? Math.max(baseVersion, Number(prev?.sessionVersion || 1) + 1)
          : baseVersion;
      byId.set(fid, merged);
    }
    return Array.from(byId.values());
  };

  const faculty = mergeFacultyList();

  const subjects = canMutateAdminData
    ? mergeArrayById(current.subjects, incoming.subjects, deletedSet, false, false, true)
    : mergeArrayById(current.subjects, [], deletedSet);

  const exams = canMutateAdminData
    ? mergeArrayById(current.exams, incoming.exams, deletedSet, false, false, true)
    : mergeArrayById(current.exams, [], deletedSet);

  const questions = canMutateAdminData
    ? mergeArrayById(current.questions, incoming.questions, deletedSet, false, false, true)
    : mergeArrayById(current.questions, [], deletedSet);

  const attempts = mergeArrayById(
    current.attempts,
    incoming.attempts,
    deletedSet,
    false,
    true
  );
  const violations = mergeArrayById(
    current.violations,
    incoming.violations,
    deletedSet
  );
  const certificates = mergeArrayById(
    current.certificates,
    incoming.certificates,
    deletedSet
  );
  const activities = mergeArrayById(
    current.activities,
    incoming.activities,
    deletedSet
  ).slice(0, 25);
  const staffAuditLogs = mergeArrayById(
    current.staffAuditLogs,
    canMutateAdminData ? incoming.staffAuditLogs : [],
    deletedSet
  )
    .sort((a: any, b: any) => Number(b?.updatedAtMs || 0) - Number(a?.updatedAtMs || 0))
    .slice(0, 120);
  const retakeRequests = canMutateAdminData
    ? mergeArrayById(
        current.retakeRequests,
        incoming.retakeRequests,
        deletedSet,
        false,
        false,
        true
      )
    : mergeArrayById(current.retakeRequests, [], deletedSet);

  const currentSettingsTime = Number(current.settingsUpdatedAt || 0);
  const incomingSettingsTime = canMutateAdminData
    ? Number(incoming.settingsUpdatedAt || 0)
    : 0;
  const settings = canMutateAdminData
    ? { ...(current.settings || {}), ...(incoming.settings || {}) }
    : { ...(incoming.settings || {}), ...(current.settings || {}) };

  const currentTemplateTime = Number(current.templateUpdatedAt || 0);
  const incomingTemplateTime = canMutateAdminData
    ? Number(incoming.templateUpdatedAt || 0)
    : 0;
  const rawServerTemplate = canMutateAdminData
    ? incoming.certificateTemplate || current.certificateTemplate
    : current.certificateTemplate || incoming.certificateTemplate;
  const certificateTemplate = normalizeCertificateTemplate(
    rawServerTemplate as any
  );

  return {
    subjects,
    students,
    faculty,
    exams,
    questions,
    attempts,
    violations,
    certificates,
    certificateTemplate,
    activities,
    staffAuditLogs,
    retakeRequests,
    settings,
    deletedIds: Array.from(deletedSet),
    deletedTimestamps: mergedDeletedTimestamps,
    settingsUpdatedAt: Math.max(currentSettingsTime, incomingSettingsTime),
    templateUpdatedAt: Math.max(currentTemplateTime, incomingTemplateTime),
    adminUpdatedAt: Math.max(
      currentAdminTime,
      canMutateAdminData ? incomingAdminTime : 0
    ),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '30mb' }));

  const isHttpsRequest = (req: express.Request): boolean => {
    if (req.secure) return true;
    const xfProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (xfProto === 'https') return true;
    const origin = String(req.headers.origin || '').trim().toLowerCase();
    if (origin.startsWith('https://')) return true;
    const referer = String(req.headers.referer || '').trim().toLowerCase();
    if (referer.startsWith('https://')) return true;
    return false;
  };

  // Global HTTP Security & Privacy Headers (omits X-Frame-Options so AI Studio preview iframe works seamlessly)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'X-Robots-Tag',
      'noindex, nofollow, noarchive, nosnippet, noimageindex'
    );
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), geolocation=(), microphone=(), payment=(), usb=()'
    );
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss: ws:",
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
    if (isHttpsRequest(req)) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains'
      );
    }
    next();
  });

  // Strict robots.txt blocking all search engines and automated crawlers
  app.get('/robots.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send('User-agent: *\nDisallow: /\n');
  });

  // Serve PWA Web App Manifest cleanly across both dev middleware mode and production builds
  app.get('/manifest.webmanifest', (_req, res) => {
    const distManifest = path.join(__dirname, 'dist', 'manifest.webmanifest');
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (fs.existsSync(distManifest)) {
      res.sendFile(distManifest);
      return;
    }
    res.json({
      name: 'ExamFlow – Institutional Examination Portal',
      short_name: 'ExamFlow',
      description:
        'Cloud-based examination and automated programming evaluation portal with fullscreen proctoring, automated grading, Hall Tickets, and verifiable certificates.',
      theme_color: '#07081B',
      background_color: '#07081B',
      display: 'standalone',
      orientation: 'any',
      scope: '/',
      start_url: '/',
      id: '/',
      categories: ['education', 'productivity'],
      icons: [
        {
          src: '/icons/icon-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icons/icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icons/icon-maskable-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    });
  });

  // Block direct HTTP access to sensitive server/config/workspace files in both dev and prod modes
  const BLOCKED_EXACT_PATHS = new Set<string>([
    '/firebase-applet-config.json',
    '/firebase-blueprint.json',
    '/firestore.rules',
    '/server.ts',
    '/server.js',
    '/serverauth.ts',
    '/servercoderunner.ts',
    '/servercoderunner.test.ts',
    '/serversandboxworker.mjs',
    '/package.json',
    '/package-lock.json',
    '/bun.lock',
    '/bun.lockb',
    '/tsconfig.json',
    '/vite.config.ts',
    '/metadata.json',
    '/readme.md',
    '/.env',
    '/.env.local',
    '/.env.example',
  ]);
  const BLOCKED_PREFIXES = [
    '/.examflow-store',
    '/.git',
    '/.env',
    '/@fs/',
  ];
  app.use((req, res, next) => {
    let decodedPath = req.path || '/';
    try {
      decodedPath = decodeURIComponent(decodedPath);
    } catch {
      res.status(400).json({ ok: false, error: 'Malformed request path.' });
      return;
    }
    const normalizedPath = decodedPath.replace(/\\/g, '/').replace(/\/+/g, '/');
    const lowerPath = normalizedPath.toLowerCase();

    const hasTraversal =
      lowerPath.includes('..') ||
      lowerPath.includes('\0') ||
      BLOCKED_EXACT_PATHS.has(lowerPath) ||
      /^\/server[^/]*\.(ts|js|mjs|cjs)$/.test(lowerPath) ||
      /\.test\.(ts|tsx|js|mjs)$/.test(lowerPath) ||
      BLOCKED_PREFIXES.some(
        (prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`) || lowerPath.startsWith(prefix)
      ) ||
      (/^\/\.[a-z0-9_-]/i.test(lowerPath) && !lowerPath.startsWith('/.well-known/'));

    if (hasTraversal) {
      res.status(403).json({ ok: false, error: 'Forbidden' });
      return;
    }
    next();
  });

  // Privacy Shield: Block social media preview scrapers (Facebook, Instagram, Meta, etc.),
  // search crawlers, vulnerability scanners, and optional restricted countries
  const HEALTH_PATHS = new Set(['/api/health', '/healthz', '/_ah/health', '/robots.txt']);
  app.use((req, res, next) => {
    if (HEALTH_PATHS.has(req.path)) {
      next();
      return;
    }

    const privacySettings = memoryStore.state?.settings || {};
    const blockBots = privacySettings.blockBotsAndSocialPreviews !== false;
    if (blockBots) {
      const botCheck = checkBlockedBotUserAgent(
        String(req.headers['user-agent'] || '')
      );
      if (botCheck.blocked) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        if (req.path.startsWith('/api/')) {
          res.status(403).json({
            ok: false,
            error: 'Private institutional portal. Automated access is not permitted.',
          });
        } else {
          res
            .status(403)
            .type('text/plain; charset=utf-8')
            .send(
              'Private institutional portal. Automated crawling and social link previews are disabled.'
            );
        }
        return;
      }

      if (
        req.path.startsWith('/api/') &&
        isSocialMediaReferrer(String(req.headers.referer || ''))
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.status(403).json({
          ok: false,
          error: 'External social referral API requests are not permitted.',
        });
        return;
      }
    }

    const enforceCountry = Boolean(privacySettings.enforceCountryRestriction);
    if (enforceCountry) {
      const allowedCountries = normalizeCountryCodeList(
        privacySettings.allowedCountries
      );
      const geoDecision = evaluateCountryAccess({
        enforce: true,
        allowedCountries: allowedCountries.length > 0 ? allowedCountries : ['IN'],
        headers: req.headers,
      });
      if (!geoDecision.allowed) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        if (req.path.startsWith('/api/')) {
          res.status(403).json({
            ok: false,
            error: 'Access to this private portal is restricted to authorized regions.',
          });
        } else {
          res
            .status(403)
            .type('text/plain; charset=utf-8')
            .send(
              'ExamFlow Private Institutional Portal — Access is restricted to authorized regions.'
            );
        }
        return;
      }
    }

    next();
  });

  // Strict Same-Origin CORS Guard on all /api/* routes (never exposes wildcard ACAO)
  app.use('/api', (req, res, next) => {
    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader) {
      const expectedHost = String(
        req.headers['x-forwarded-host'] || req.headers.host || ''
      )
        .split(',')[0]
        .trim()
        .toLowerCase();
      let originHost = '';
      try {
        originHost = new URL(originHeader).host.toLowerCase();
      } catch {
        originHost = '';
      }
      if (!originHost || !expectedHost || originHost !== expectedHost) {
        res.status(403).json({
          ok: false,
          error: 'Cross-origin API requests are not permitted.',
        });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Sliding-Window Rate Limiters (campus NAT-friendly: 300+ students/15m on 1 IP, per-Student-ID enforcement)
  const adminLoginLimiter = new SlidingWindowRateLimiter(15, 15 * 60 * 1000);
  const facultyLoginIpLimiter = new SlidingWindowRateLimiter(120, 15 * 60 * 1000);
  const facultyLoginFailLimiter = new SlidingWindowRateLimiter(10, 15 * 60 * 1000);
  const studentLoginIpLimiter = new SlidingWindowRateLimiter(600, 15 * 60 * 1000);
  const studentLoginFailLimiter = new SlidingWindowRateLimiter(10, 15 * 60 * 1000);
  const otpLimiter = new SlidingWindowRateLimiter(10, 15 * 60 * 1000);
  const pdfParseLimiter = new SlidingWindowRateLimiter(20, 10 * 60 * 1000);
  const studentSyncLimiter = new SlidingWindowRateLimiter(40, 5 * 60 * 1000);
  const adminSyncLimiter = new SlidingWindowRateLimiter(200, 5 * 60 * 1000);
  const unauthSyncLimiter = new SlidingWindowRateLimiter(60, 5 * 60 * 1000);
  const studentCodeRunLimiter = new SlidingWindowRateLimiter(30, 5 * 60 * 1000);
  const adminCodeRunLimiter = new SlidingWindowRateLimiter(120, 5 * 60 * 1000);

  // =========================================================
  // SECURE SERVER-SIDE AUTH, SESSION COOKIES & ROLE SCOPING
  // =========================================================
  const getSettingsAdminEmail = (): string | undefined =>
    typeof memoryStore.state?.settings?.adminEmail === 'string'
      ? memoryStore.state.settings.adminEmail
      : undefined;

  const getSettingsAdminName = (): string | undefined =>
    typeof memoryStore.state?.settings?.adminName === 'string'
      ? memoryStore.state.settings.adminName
      : undefined;

  const ensureHydratedIfEmpty = async () => {
    if (!hasMeaningfulState(memoryStore.state)) {
      await hydrateServerStateFromFirestore();
    }
  };

  const getClientIpKey = (req: express.Request): string =>
    String(req.ip || req.socket?.remoteAddress || 'unknown-client').trim();

  const ADMIN_SESSION_COOKIE = 'examflow_admin_session';
  const FACULTY_SESSION_COOKIE = 'examflow_faculty_session';
  const STUDENT_SESSION_COOKIE = 'examflow_student_session';
  const SESSION_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 1 year (persists until explicit Logout)

  const parseCookieValue = (
    cookieHeader: string | undefined,
    name: string
  ): string | undefined => {
    if (!cookieHeader || typeof cookieHeader !== 'string') return undefined;
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      const key = part.slice(0, eqIdx).trim();
      if (key === name) {
        try {
          return decodeURIComponent(part.slice(eqIdx + 1).trim());
        } catch {
          return part.slice(eqIdx + 1).trim();
        }
      }
    }
    return undefined;
  };

  const appendSetCookie = (res: express.Response, cookieValue: string) => {
    const existing = res.getHeader('Set-Cookie');
    if (!existing) {
      res.setHeader('Set-Cookie', cookieValue);
    } else if (Array.isArray(existing)) {
      res.setHeader('Set-Cookie', [...existing, cookieValue]);
    } else {
      res.setHeader('Set-Cookie', [String(existing), cookieValue]);
    }
  };

  const setSessionCookie = (
    req: express.Request,
    res: express.Response,
    cookieName: string,
    token: string,
    rememberMe = true
  ) => {
    const attrs = [
      `${cookieName}=${encodeURIComponent(token)}`,
      'HttpOnly',
      'Path=/',
    ];
    if (rememberMe) {
      attrs.push(`Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`);
    }
    if (isHttpsRequest(req)) {
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      attrs.push('SameSite=Lax');
    }
    appendSetCookie(res, attrs.join('; '));
  };

  const clearSessionCookie = (
    req: express.Request,
    res: express.Response,
    cookieName: string
  ) => {
    const attrs = [
      `${cookieName}=`,
      'HttpOnly',
      'Path=/',
      'Max-Age=0',
    ];
    if (isHttpsRequest(req)) {
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      attrs.push('SameSite=Lax');
    }
    appendSetCookie(res, attrs.join('; '));
  };

  const setAdminSessionCookie = (
    req: express.Request,
    res: express.Response,
    token: string,
    rememberMe = true
  ) => setSessionCookie(req, res, ADMIN_SESSION_COOKIE, token, rememberMe);

  const clearAdminSessionCookie = (
    req: express.Request,
    res: express.Response
  ) => clearSessionCookie(req, res, ADMIN_SESSION_COOKIE);

  const setFacultySessionCookie = (
    req: express.Request,
    res: express.Response,
    token: string,
    rememberMe = true
  ) => setSessionCookie(req, res, FACULTY_SESSION_COOKIE, token, rememberMe);

  const clearFacultySessionCookie = (
    req: express.Request,
    res: express.Response
  ) => clearSessionCookie(req, res, FACULTY_SESSION_COOKIE);

  const setStudentSessionCookie = (
    req: express.Request,
    res: express.Response,
    token: string,
    rememberMe = true
  ) => setSessionCookie(req, res, STUDENT_SESSION_COOKIE, token, rememberMe);

  const clearStudentSessionCookie = (
    req: express.Request,
    res: express.Response
  ) => clearSessionCookie(req, res, STUDENT_SESSION_COOKIE);

  const verifyCookieCsrf = (req: express.Request): boolean => {
    // Allow requests carrying our explicit non-simple custom header
    const xrw = String(req.headers['x-requested-with'] || '').trim();
    if (xrw === 'ExamFlow-Client') return true;

    // Otherwise verify Origin strictly matches X-Forwarded-Host or Host
    const originHeader = String(req.headers.origin || '').trim();
    const expectedHost = String(
      req.headers['x-forwarded-host'] || req.headers.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!originHeader || !expectedHost) return false;
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  };

  const resolveAdminSession = (
    req: express.Request,
    requireCsrfForCookie = false
  ) => {
    const bearerSession = adminAuth.verifyBearerHeader(req.headers.authorization);
    if (bearerSession) return bearerSession;

    const cookieToken = parseCookieValue(
      req.headers.cookie,
      ADMIN_SESSION_COOKIE
    );
    if (!cookieToken) return null;
    if (requireCsrfForCookie && !verifyCookieCsrf(req)) {
      return null;
    }
    return adminAuth.verifyToken(cookieToken);
  };

  const resolveFacultySession = (
    req: express.Request,
    requireCsrfForCookie = false
  ) => {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const bearerToken = authHeader.slice(7).trim();
      const bearerSession = adminAuth.verifyFacultySessionToken(bearerToken);
      if (bearerSession) return bearerSession;
    }

    const cookieToken = parseCookieValue(
      req.headers.cookie,
      FACULTY_SESSION_COOKIE
    );
    if (!cookieToken) return null;
    if (requireCsrfForCookie && !verifyCookieCsrf(req)) {
      return null;
    }
    return adminAuth.verifyFacultySessionToken(cookieToken);
  };

  const resolveStudentSession = (
    req: express.Request,
    requireCsrfForCookie = false
  ) => {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const bearerToken = authHeader.slice(7).trim();
      const bearerSession = adminAuth.verifyStudentSessionToken(bearerToken);
      if (bearerSession) return bearerSession;
    }

    const cookieToken = parseCookieValue(
      req.headers.cookie,
      STUDENT_SESSION_COOKIE
    );
    if (!cookieToken) return null;
    if (requireCsrfForCookie && !verifyCookieCsrf(req)) {
      return null;
    }
    return adminAuth.verifyStudentSessionToken(cookieToken);
  };

  const findCanonicalStudent = (
    students: any[] | undefined,
    id?: string,
    studentId?: string
  ): any | undefined => {
    if (!Array.isArray(students)) return undefined;
    const cleanId = String(id || '').trim();
    const cleanStuId = String(studentId || '').trim().toLowerCase();
    return students.find(
      (s: any) =>
        (cleanId && String(s?.id || '') === cleanId) ||
        (cleanStuId &&
          String(s?.studentId || '').trim().toLowerCase() === cleanStuId)
    );
  };

  const findCanonicalFaculty = (
    facultyList: any[] | undefined,
    id?: string,
    staffId?: string
  ): any | undefined => {
    if (!Array.isArray(facultyList)) return undefined;
    const cleanId = String(id || '').trim();
    const cleanStaffId = String(staffId || '').trim().toLowerCase();
    return facultyList.find(
      (f: any) =>
        (cleanId && String(f?.id || '') === cleanId) ||
        (cleanStaffId &&
          String(f?.staffId || '').trim().toLowerCase() === cleanStaffId)
    );
  };

  const stripStudentSecrets = (student: any): any => {
    if (!student || typeof student !== 'object') return student;
    const { password: _p, passwordHash: _ph, ...safe } = student;
    return {
      ...safe,
      hasPassword: Boolean(student.passwordHash || student.password),
    };
  };

  const stripFacultySecrets = (faculty: any): any => {
    if (!faculty || typeof faculty !== 'object') return faculty;
    const { password: _p, passwordHash: _ph, ...safe } = faculty;
    return {
      ...safe,
      hasPassword: Boolean(faculty.passwordHash || faculty.password),
    };
  };

  const buildFacultyUserProfile = (faculty: any) => ({
    id: faculty.id,
    name: faculty.name,
    email: faculty.email,
    role: 'faculty' as const,
    staffId: faculty.staffId,
    department: faculty.department,
    designation: faculty.designation,
    assignedSubjectIds: Array.isArray(faculty.assignedSubjectIds)
      ? faculty.assignedSubjectIds
      : [],
    assignedSections: normalizeAndDedupeServerSections(
      Array.isArray(faculty.assignedSections) ? faculty.assignedSections : []
    ),
  });

  const isServerSubjectInFacultyScope = (faculty: any, subjectId?: string): boolean => {
    if (!subjectId) return false;
    const subs = Array.isArray(faculty?.assignedSubjectIds)
      ? faculty.assignedSubjectIds
      : [];
    return subs.includes(String(subjectId));
  };

  const isServerSectionInFacultyScope = (faculty: any, section?: string): boolean => {
    const secs = normalizeAndDedupeServerSections(
      Array.isArray(faculty?.assignedSections) ? faculty.assignedSections : []
    );
    if (secs.length === 0) return false;
    return secs.includes(normalizeServerSection(section || 'A'));
  };

  const isServerExamInFacultyScope = (
    faculty: any,
    exam: any,
    students: any[] = []
  ): boolean => {
    if (!exam || !isServerSubjectInFacultyScope(faculty, exam.subjectId)) return false;
    const secs = new Set(
      normalizeAndDedupeServerSections(
        Array.isArray(faculty?.assignedSections) ? faculty.assignedSections : []
      )
    );
    if (secs.size === 0) return false;
    const cohorts = normalizeAndDedupeServerSections(
      Array.isArray(exam.assignedCohorts) ? exam.assignedCohorts : []
    );
    if (cohorts.some((c) => secs.has(c))) return true;
    const stuIds = Array.isArray(exam.assignedStudentIds)
      ? exam.assignedStudentIds
      : [];
    if (stuIds.length > 0 && students.length > 0) {
      const stuById = new Map(students.map((s: any) => [String(s?.id || ''), s]));
      if (
        stuIds.some((sid: any) => {
          const stu = stuById.get(String(sid));
          return stu ? secs.has(normalizeServerSection(stu.section)) : false;
        })
      ) {
        return true;
      }
    }
    return cohorts.length === 0 && stuIds.length === 0;
  };

  const isServerAttemptInFacultyScope = (
    faculty: any,
    attempt: any,
    exams: any[],
    students: any[]
  ): boolean => {
    const exam = exams.find((e: any) => String(e?.id || '') === String(attempt?.examId || ''));
    if (!exam || !isServerExamInFacultyScope(faculty, exam, students)) return false;
    const stu = students.find(
      (s: any) => String(s?.id || '') === String(attempt?.studentId || '')
    );
    if (!stu) return false;
    return isServerSectionInFacultyScope(faculty, stu.section);
  };

  const isServerRetakeInFacultyScope = (
    faculty: any,
    reqItem: any,
    exams: any[],
    students: any[]
  ): boolean => {
    const exam = exams.find((e: any) => String(e?.id || '') === String(reqItem?.examId || ''));
    if (!exam || !isServerExamInFacultyScope(faculty, exam, students)) return false;
    const stu = students.find(
      (s: any) => String(s?.id || '') === String(reqItem?.studentId || '')
    );
    const sec = stu?.section || reqItem?.section;
    if (!sec) return false;
    return isServerSectionInFacultyScope(faculty, sec);
  };

  const buildStudentUserProfile = (student: any) => ({
    id: student.id,
    name: student.name,
    email: student.email,
    role: 'student' as const,
    studentId: student.studentId,
    department: student.department,
    year: student.year,
    section: normalizeServerSection(student.section),
    phone: student.phone,
    dateOfBirth: student.dateOfBirth,
    gender: student.gender,
    cgpa: student.cgpa,
    address: student.address,
    city: student.city,
    guardianName: student.guardianName,
    guardianPhone: student.guardianPhone,
    linkedinUrl: student.linkedinUrl,
    githubUrl: student.githubUrl,
    skills: student.skills,
    bio: student.bio,
  });

  const getPublicSummary = (stateObj: Record<string, any>) => {
    const enrolledStudentsCount = Array.isArray(stateObj?.students)
      ? stateObj.students.length
      : 0;
    const liveExamsCount = Array.isArray(stateObj?.exams)
      ? stateObj.exams.filter(
          (e: any) => String(e?.status || '').trim().toLowerCase() !== 'draft'
        ).length
      : 0;
    return {
      enrolledStudentsCount,
      liveExamsCount,
    };
  };

  const buildPublicStateView = (payload: SharedSyncPayload): SharedSyncPayload => {
    const s = payload.state?.settings || {};
    const privatePortalMode = s.privatePortalMode !== false;
    const blockBotsAndSocialPreviews = s.blockBotsAndSocialPreviews !== false;
    const enforceCountryRestriction = Boolean(s.enforceCountryRestriction);
    const allowedCountries = normalizeCountryCodeList(s.allowedCountries);
    return {
      updatedAt: payload.updatedAt,
      state: {
        subjects: [],
        students: [],
        faculty: [],
        exams: [],
        questions: [],
        attempts: [],
        violations: [],
        certificates: [],
        activities: [],
        staffAuditLogs: [],
        retakeRequests: [],
        publicSummary: privatePortalMode ? undefined : getPublicSummary(payload.state),
        settings: {
          institutionName: s.institutionName || 'Panimalar Engineering College',
          academicSession: privatePortalMode
            ? ''
            : s.academicSession || '2025 - 2026 Academic Year',
          adminName: 'Administrator',
          adminEmail: '',
          contactPhone: privatePortalMode ? '' : s.contactPhone || '',
          websiteUrl: privatePortalMode ? '' : s.websiteUrl || '',
          institutionAddress: privatePortalMode ? '' : s.institutionAddress || '',
          timezone: s.timezone || 'UTC+05:30 (IST / India Standard Time)',
          themeMode: s.themeMode || 'dark',
          accentColor: s.accentColor || 'blue',
          uiTheme: s.uiTheme,
          collegeLogoUrl: s.collegeLogoUrl || '/assets/panimalar-crest.png',
          privatePortalMode,
          hideWelcomePage: Boolean(s.hideWelcomePage),
          blockBotsAndSocialPreviews,
          enforceCountryRestriction,
          allowedCountries: allowedCountries.length > 0 ? allowedCountries : ['IN'],
          enforceFullscreen: s.enforceFullscreen ?? true,
          autoSubmitOnMaxViolations: s.autoSubmitOnMaxViolations ?? true,
          maxViolationsAllowed: s.maxViolationsAllowed ?? 3,
          webcamProctoringDefault: s.webcamProctoringDefault ?? true,
          defaultPassingPercentage: s.defaultPassingPercentage ?? 50,
          lateJoinRemainingTimeOnly: s.lateJoinRemainingTimeOnly ?? true,
        },
        settingsUpdatedAt: payload.state?.settingsUpdatedAt || 0,
        templateUpdatedAt: 0,
        adminUpdatedAt: 0,
      },
    };
  };

  const buildAdminStateView = (payload: SharedSyncPayload): SharedSyncPayload => {
    const students = Array.isArray(payload.state?.students)
      ? payload.state.students.map(stripStudentSecrets)
      : [];
    const faculty = Array.isArray(payload.state?.faculty)
      ? payload.state.faculty.map(stripFacultySecrets)
      : [];
    const retakeRequests = Array.isArray(payload.state?.retakeRequests)
      ? payload.state.retakeRequests
      : [];
    const staffAuditLogs = Array.isArray(payload.state?.staffAuditLogs)
      ? payload.state.staffAuditLogs
      : [];
    return {
      updatedAt: payload.updatedAt,
      state: {
        ...payload.state,
        students,
        faculty,
        retakeRequests,
        staffAuditLogs,
        publicSummary: getPublicSummary(payload.state),
      },
    };
  };

  const buildFacultyStateView = (
    payload: SharedSyncPayload,
    faculty: any
  ): SharedSyncPayload => {
    const st = payload.state || {};
    const allStudents = Array.isArray(st.students) ? st.students : [];
    const allSubjects = Array.isArray(st.subjects) ? st.subjects : [];
    const allExams = Array.isArray(st.exams) ? st.exams : [];
    const allQuestions = Array.isArray(st.questions) ? st.questions : [];
    const allAttempts = Array.isArray(st.attempts) ? st.attempts : [];
    const allViolations = Array.isArray(st.violations) ? st.violations : [];
    const allRetakes = Array.isArray(st.retakeRequests) ? st.retakeRequests : [];
    const allCerts = Array.isArray(st.certificates) ? st.certificates : [];

    const scopedSubjects = allSubjects.filter((s: any) =>
      isServerSubjectInFacultyScope(faculty, s?.id)
    );
    const scopedStudents = allStudents
      .filter((s: any) => isServerSectionInFacultyScope(faculty, s?.section))
      .map(stripStudentSecrets);
    const scopedExams = allExams.filter((e: any) =>
      isServerExamInFacultyScope(faculty, e, allStudents)
    );
    const scopedExamIds = new Set(scopedExams.map((e: any) => String(e?.id || '')));
    const scopedSubjectIds = new Set(scopedSubjects.map((s: any) => String(s?.id || '')));

    const scopedQuestions = allQuestions.filter(
      (q: any) =>
        scopedExamIds.has(String(q?.examId || '')) &&
        scopedSubjectIds.has(String(q?.subjectId || ''))
    );
    const scopedAttempts = allAttempts.filter((a: any) =>
      isServerAttemptInFacultyScope(faculty, a, allExams, allStudents)
    );
    const scopedAttemptIds = new Set(scopedAttempts.map((a: any) => String(a?.id || '')));
    const scopedViolations = allViolations.filter((v: any) => {
      const exam = allExams.find((e: any) => String(e?.id || '') === String(v?.examId || ''));
      if (!exam || !isServerExamInFacultyScope(faculty, exam, allStudents)) return false;
      const stu = allStudents.find((s: any) => String(s?.id || '') === String(v?.studentId || ''));
      return stu ? isServerSectionInFacultyScope(faculty, stu.section) : false;
    });
    const scopedRetakes = allRetakes.filter((r: any) =>
      isServerRetakeInFacultyScope(faculty, r, allExams, allStudents)
    );
    const scopedCerts = allCerts.filter((c: any) =>
      scopedAttemptIds.has(String(c?.attemptId || ''))
    );

    const rawSettings = st.settings || {};
    const safeSettings = {
      ...rawSettings,
      adminEmail: '',
    };
    delete safeSettings.adminPassword;

    return {
      updatedAt: payload.updatedAt,
      state: {
        subjects: scopedSubjects,
        students: scopedStudents,
        faculty: [],
        exams: scopedExams,
        questions: scopedQuestions,
        attempts: scopedAttempts,
        violations: scopedViolations,
        retakeRequests: scopedRetakes,
        certificates: scopedCerts,
        certificateTemplate: st.certificateTemplate,
        activities: [],
        staffAuditLogs: [],
        settings: safeSettings,
        publicSummary: getPublicSummary(st),
        deletedIds: Array.isArray(st.deletedIds) ? st.deletedIds : [],
        deletedTimestamps: st.deletedTimestamps || {},
        settingsUpdatedAt: st.settingsUpdatedAt || 0,
        templateUpdatedAt: st.templateUpdatedAt || 0,
        adminUpdatedAt: st.adminUpdatedAt || 0,
      },
    };
  };

  const buildStudentStateView = (
    payload: SharedSyncPayload,
    student: any
  ): SharedSyncPayload => {
    const st = payload.state || {};
    const studentId = String(student.id);
    const studentSection = normalizeServerSection(student.section);

    const ownAttempts = Array.isArray(st.attempts)
      ? st.attempts.filter((a: any) => String(a?.studentId || '') === studentId)
      : [];
    const ownAttemptExamIds = new Set<string>(
      ownAttempts.map((a: any) => String(a?.examId || ''))
    );

    const allExams = Array.isArray(st.exams) ? st.exams : [];
    const visibleExams = allExams.filter((ex: any) => {
      const status = String(ex?.status || '').trim().toLowerCase();
      if (status === 'draft') return false;
      if (ownAttemptExamIds.has(String(ex?.id || ''))) return true;
      const assignedIds = Array.isArray(ex?.assignedStudentIds)
        ? ex.assignedStudentIds
        : [];
      const assignedCohorts = Array.isArray(ex?.assignedCohorts)
        ? ex.assignedCohorts.map((c: any) => normalizeServerSection(String(c)))
        : [];
      if (assignedIds.length === 0 && assignedCohorts.length === 0) return true;
      return (
        assignedIds.includes(studentId) ||
        assignedCohorts.includes(studentSection)
      );
    });
    const visibleExamIds = new Set<string>(
      visibleExams.map((ex: any) => String(ex?.id || ''))
    );

    const publishedExamIds = new Set<string>();
    for (const att of ownAttempts) {
      if (att?.status === 'published' || att?.resultReleased) {
        publishedExamIds.add(String(att.examId));
      }
    }

    const allQuestions = Array.isArray(st.questions) ? st.questions : [];
    const visibleQuestions = allQuestions
      .filter((q: any) => visibleExamIds.has(String(q?.examId || '')))
      .map((q: any) => {
        const isPublished = publishedExamIds.has(String(q?.examId || ''));
        const hiddenTestCaseCount = Array.isArray(q.testCases)
          ? q.testCases.filter((tc: any) => Boolean(tc?.isHidden)).length
          : 0;
        const publicTestCases = Array.isArray(q.testCases)
          ? q.testCases.filter((tc: any) => !tc?.isHidden)
          : q.testCases;
        if (isPublished) {
          return {
            ...q,
            testCases: publicTestCases,
            hiddenTestCaseCount,
          };
        }
        const {
          correctOptionId: _co,
          explanation: _exp,
          sampleRubric: _sr,
          ...safeQ
        } = q;
        return {
          ...safeQ,
          testCases: publicTestCases,
          hiddenTestCaseCount,
        };
      });

    const ownViolations = Array.isArray(st.violations)
      ? st.violations.filter((v: any) => String(v?.studentId || '') === studentId)
      : [];
    const ownCertificates = Array.isArray(st.certificates)
      ? st.certificates.filter(
          (c: any) =>
            String(c?.studentId || '') === studentId &&
            c?.publishedToStudent !== false
        )
      : [];
    const ownRetakeRequests = Array.isArray(st.retakeRequests)
      ? st.retakeRequests.filter((r: any) => String(r?.studentId || '') === studentId)
      : [];

    const rawSettings = st.settings || {};
    const safeSettings = {
      ...rawSettings,
      adminEmail: '',
      adminName: 'Administrator',
    };
    delete safeSettings.adminPassword;

    return {
      updatedAt: payload.updatedAt,
      state: {
        subjects: Array.isArray(st.subjects) ? st.subjects : [],
        students: [stripStudentSecrets(student)],
        faculty: [],
        exams: visibleExams,
        questions: visibleQuestions,
        attempts: ownAttempts,
        violations: ownViolations,
        certificates: ownCertificates,
        certificateTemplate: st.certificateTemplate,
        activities: [],
        staffAuditLogs: [],
        retakeRequests: ownRetakeRequests,
        settings: safeSettings,
        publicSummary: getPublicSummary(st),
        deletedIds: Array.isArray(st.deletedIds) ? st.deletedIds : [],
        deletedTimestamps: st.deletedTimestamps || {},
        settingsUpdatedAt: st.settingsUpdatedAt || 0,
        templateUpdatedAt: st.templateUpdatedAt || 0,
        adminUpdatedAt: st.adminUpdatedAt || 0,
      },
    };
  };

  /**
   * Authoritatively grades student MCQ, programming (real native compiler on server),
   * and descriptive provisional scores using canonical server questions & hidden test cases.
   */
  const gradeStudentAttemptAuthoritatively = async (
    incomingAttempt: any,
    existingAttempt: any | undefined,
    canonicalState: Record<string, any>
  ) => {
    if (
      existingAttempt &&
      (existingAttempt.status === 'evaluated' ||
        existingAttempt.status === 'published')
    ) {
      return existingAttempt;
    }

    const isSubmitting =
      incomingAttempt?.status === 'submitted' ||
      incomingAttempt?.status === 'published';
    if (!isSubmitting) {
      // Keep in-progress answers while never allowing client to pre-populate scores
      return {
        ...incomingAttempt,
        status: 'in-progress',
        mcqScore: 0,
        descriptiveScore: 0,
        codingScore: 0,
        totalScore: 0,
        percentage: 0,
        passed: false,
      };
    }

    const exam = Array.isArray(canonicalState.exams)
      ? canonicalState.exams.find((e: any) => e?.id === incomingAttempt.examId)
      : undefined;
    const examQuestions = Array.isArray(canonicalState.questions)
      ? canonicalState.questions.filter(
          (q: any) => q?.examId === incomingAttempt.examId
        )
      : [];

    let mcqScore = 0;
    let descriptiveScore = 0;
    let codingScore = 0;
    let hasDescriptive = false;

    const updatedAnswers: Record<string, any> = {
      ...(incomingAttempt.answers || {}),
    };

    const allowedLangs = new Set<string>([
      'python',
      'c',
      'cpp',
      'java',
      'javascript',
      'sql',
    ]);

    for (const q of examQuestions) {
      const ans = updatedAnswers[q.id];
      if (!ans) continue;
      const qMarks = Math.max(0, Number(q.marks) || 0);

      if (q.type === 'mcq') {
        const isCorrect =
          Boolean(ans.selectedOptionId) &&
          String(ans.selectedOptionId) === String(q.correctOptionId || '');
        const pts = isCorrect ? qMarks : 0;
        mcqScore += pts;
        updatedAnswers[q.id] = { ...ans, awardedMarks: pts };
      } else if (q.type === 'programming') {
        const rawCode = String(ans.codeText || '');
        // Authoritatively enforce the fixed programming language configured on the question
        const rawLang = String(q.programmingLanguage || 'c').trim().toLowerCase();
        const aliasedLang =
          rawLang === 'c++' || rawLang === 'cxx' || rawLang === 'g++'
            ? 'cpp'
            : rawLang === 'gcc'
              ? 'c'
              : rawLang === 'jdk' || rawLang === 'openjdk'
                ? 'java'
                : rawLang === 'py' || rawLang === 'python3'
                  ? 'python'
                  : rawLang === 'js' ||
                      rawLang === 'node' ||
                      rawLang === 'nodejs' ||
                      rawLang === 'ts' ||
                      rawLang === 'typescript'
                    ? 'javascript'
                    : rawLang === 'sqlite' ||
                        rawLang === 'sqlite3' ||
                        rawLang === 'mysql' ||
                        rawLang === 'postgres' ||
                        rawLang === 'postgresql'
                      ? 'sql'
                      : rawLang;
        const lang = (allowedLangs.has(aliasedLang)
          ? aliasedLang
          : 'c') as ProgrammingLanguage;
        const canonicalTestCases = Array.isArray(q.testCases) ? q.testCases : [];
        if (rawCode.trim().length > 0 && canonicalTestCases.length > 0) {
          const evalRes = await runCodeAgainstTestCases(
            rawCode,
            lang,
            canonicalTestCases,
            qMarks,
            true
          );
          codingScore += evalRes.awardedMarks;
          updatedAnswers[q.id] = {
            ...ans,
            codeLanguage: lang,
            testCaseResults: evalRes.results,
            awardedMarks: evalRes.awardedMarks,
          };
        } else {
          updatedAnswers[q.id] = { ...ans, codeLanguage: lang, awardedMarks: 0 };
        }
      } else if (q.type === 'descriptive') {
        hasDescriptive = true;
        const text = sanitizeText(String(ans.descriptiveText || ''), 12000);
        const wordCount = text.split(/\s+/).filter(Boolean).length;
        const provisional = wordCount >= 15 ? Math.round(qMarks * 0.8) : 0;
        descriptiveScore += provisional;
        updatedAnswers[q.id] = {
          ...ans,
          descriptiveText: text,
          awardedMarks: provisional,
        };
      }
    }

    const totalScore = mcqScore + descriptiveScore + codingScore;
    const maxScore =
      examQuestions.reduce(
        (acc: number, q: any) => acc + Math.max(0, Number(q.marks) || 0),
        0
      ) ||
      Number(incomingAttempt.maxScore) ||
      60;
    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
    const passingMarks = exam?.passingMarks ?? Math.ceil(maxScore * 0.5);
    const passed = totalScore >= passingMarks;
    const nextStatus =
      !hasDescriptive || exam?.status === 'Results Published'
        ? 'published'
        : 'submitted';

    const maxViolations = Number(canonicalState?.settings?.maxViolationsAllowed) || 3;
    const violationCount = Math.max(0, Math.floor(Number(incomingAttempt.violationCount) || 0));
    const terminatedByProctoring = Boolean(
      incomingAttempt.terminatedByProctoring ||
        existingAttempt?.terminatedByProctoring ||
        violationCount >= maxViolations
    );
    const terminationReason = terminatedByProctoring
      ? sanitizeText(
          String(
            incomingAttempt.terminationReason ||
              existingAttempt?.terminationReason ||
              `Automatically terminated after reaching ${violationCount}/${maxViolations} proctoring violations.`
          ),
          300
        )
      : undefined;

    return {
      ...incomingAttempt,
      status: nextStatus,
      attemptNumber:
        existingAttempt?.attemptNumber ?? incomingAttempt.attemptNumber,
      retakeRequestId:
        existingAttempt?.retakeRequestId ?? incomingAttempt.retakeRequestId,
      terminatedByProctoring,
      terminationReason,
      submittedAt: incomingAttempt.submittedAt || new Date().toISOString(),
      publishedAt:
        nextStatus === 'published'
          ? incomingAttempt.publishedAt || new Date().toISOString()
          : undefined,
      answers: updatedAnswers,
      mcqScore,
      descriptiveScore,
      codingScore,
      totalScore,
      maxScore,
      percentage,
      passed,
      updatedAtMs: Math.max(Date.now(), Number(incomingAttempt.updatedAtMs || 0) + 1),
    };
  };

  // Real Native Code Compiler & Sandbox Execution API (Authenticated Student, Faculty, or Admin + CSRF + Rate-Limited)
  app.post('/api/code/run', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const adminSession = resolveAdminSession(req, true);
      const facultySession = adminSession ? null : resolveFacultySession(req, true);
      const studentSession =
        adminSession || facultySession ? null : resolveStudentSession(req, true);
      if (!adminSession && !facultySession && !studentSession) {
        res.status(401).json({
          ok: false,
          error: 'Please sign in as a Student, Faculty member, or Administrator to compile and run code.',
        });
        return;
      }

      const limit = adminSession
        ? adminCodeRunLimiter.check(`code:admin:${adminSession.email}`)
        : facultySession
          ? adminCodeRunLimiter.check(`code:faculty:${facultySession.id}`)
          : studentCodeRunLimiter.check(`code:student:${studentSession!.id}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many code execution requests for your account. Please wait a few seconds and try again.',
        });
        return;
      }

      await ensureHydratedIfEmpty();
      let canonicalFacultyRecord: any = null;
      if (facultySession) {
        canonicalFacultyRecord = findCanonicalFaculty(
          memoryStore.state?.faculty,
          facultySession.id,
          facultySession.staffId
        );
        if (
          !canonicalFacultyRecord ||
          canonicalFacultyRecord.status === 'Inactive' ||
          Number(canonicalFacultyRecord.sessionVersion || 1) !==
            Number(facultySession.sessionVersion || 1)
        ) {
          clearFacultySessionCookie(req, res);
          res.status(401).json({
            ok: false,
            error: 'Your faculty session has expired or been reset. Please sign in again.',
          });
          return;
        }
      }
      if (studentSession) {
        const canonicalStudent = findCanonicalStudent(
          memoryStore.state?.students,
          studentSession.id,
          studentSession.studentId
        );
        if (
          !canonicalStudent ||
          canonicalStudent.status === 'Inactive' ||
          Number(canonicalStudent.sessionVersion || 1) !==
            Number(studentSession.sessionVersion || 1)
        ) {
          clearStudentSessionCookie(req, res);
          res.status(401).json({
            ok: false,
            error: 'Your student session has expired or been reset. Please sign in again.',
          });
          return;
        }
      }
      const isStaffSession = Boolean(adminSession || canonicalFacultyRecord);

      const allowedLangs = new Set<string>([
        'python',
        'c',
        'cpp',
        'java',
        'javascript',
        'sql',
      ]);
      const normalizeApiLanguage = (inputLang: unknown): string => {
        const raw = String(inputLang || 'c').trim().toLowerCase();
        if (raw === 'c++' || raw === 'cxx' || raw === 'g++') return 'cpp';
        if (raw === 'gcc') return 'c';
        if (raw === 'jdk' || raw === 'openjdk') return 'java';
        if (raw === 'py' || raw === 'python3') return 'python';
        if (
          raw === 'js' ||
          raw === 'node' ||
          raw === 'nodejs' ||
          raw === 'ts' ||
          raw === 'typescript'
        ) {
          return 'javascript';
        }
        if (raw === 'sqlite' || raw === 'sqlite3' || raw === 'mysql' || raw === 'postgres' || raw === 'postgresql') return 'sql';
        return raw;
      };
      const normalizedLang = normalizeApiLanguage(req.body?.language);
      if (!allowedLangs.has(normalizedLang)) {
        res.status(400).json({
          ok: false,
          error:
            'Unsupported programming language. Supported native compilers: C, C++, Java, Python 3, JavaScript, and SQL.',
        });
        return;
      }
      let language = normalizedLang as ProgrammingLanguage;
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const mode = req.body?.mode === 'custom' ? 'custom' : 'testcases';
      const questionId =
        typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';

      let matchedQuestion: any = null;
      if (questionId) {
        const allQuestions = Array.isArray(memoryStore.state?.questions)
          ? memoryStore.state.questions
          : [];
        matchedQuestion = allQuestions.find(
          (q: any) => String(q?.id || '') === questionId
        );
        if (!matchedQuestion || matchedQuestion.type !== 'programming') {
          if (isStaffSession && (mode === 'custom' || Array.isArray(req.body?.testCases))) {
            matchedQuestion = null;
          } else {
            res.status(404).json({ ok: false, error: 'Programming question not found.' });
            return;
          }
        }

        if (matchedQuestion) {
          // Verify Faculty is permitted to access this exam's question within their assigned scope
          if (canonicalFacultyRecord) {
            const facultyView = buildFacultyStateView(memoryStore, canonicalFacultyRecord);
            const allowedExamIds = new Set(
              (facultyView.state.exams || []).map((e: any) => String(e?.id || ''))
            );
            if (!allowedExamIds.has(String(matchedQuestion.examId || ''))) {
              res.status(403).json({
                ok: false,
                error: 'This question is outside your assigned subject/section scope.',
              });
              return;
            }
          }

          // Verify Student is permitted to access this exam's question
          if (!isStaffSession && studentSession) {
            const canonicalStudent = findCanonicalStudent(
              memoryStore.state?.students,
              studentSession.id,
              studentSession.studentId
            );
            if (!canonicalStudent || canonicalStudent.status === 'Inactive') {
              res.status(401).json({ ok: false, error: 'Student session is no longer active.' });
              return;
            }
            const studentView = buildStudentStateView(memoryStore, canonicalStudent);
            const allowedExamIds = new Set(
              (studentView.state.exams || []).map((e: any) => String(e?.id || ''))
            );
            if (!allowedExamIds.has(String(matchedQuestion.examId || ''))) {
              res.status(403).json({
                ok: false,
                error: 'You are not assigned to this examination.',
              });
              return;
            }
          }

          // Enforce the question's fixed programming language configured by the instructor
          const fixedLang = normalizeApiLanguage(matchedQuestion.programmingLanguage);
          language = (allowedLangs.has(fixedLang) ? fixedLang : 'c') as ProgrammingLanguage;
        }
      }

      if (mode === 'custom') {
        const customInput =
          typeof req.body?.customInput === 'string' ? req.body.customInput : '';
        const outcome = await runCodeWithCustomInput(code, language, customInput);
        res.json(outcome);
        return;
      }

      // Test-cases execution mode
      if (matchedQuestion) {
        const canonicalTestCases = Array.isArray(matchedQuestion.testCases)
          ? matchedQuestion.testCases
          : [];
        const maxMarks = Math.max(0, Number(matchedQuestion.marks) || 10);
        const outcome = await runCodeAgainstTestCases(
          code,
          language,
          canonicalTestCases,
          maxMarks,
          !isStaffSession
        );
        res.json(outcome);
        return;
      }

      // Staff (Admin or Faculty) ad-hoc test cases preview (for QuestionBank creation/testing before saving)
      if (isStaffSession && Array.isArray(req.body?.testCases)) {
        const adHocCases = req.body.testCases
          .slice(0, 25)
          .map((tc: any, idx: number) => ({
            id: String(tc?.id || `tc-${idx + 1}`),
            input: String(tc?.input ?? ''),
            expectedOutput: String(tc?.expectedOutput ?? ''),
            isHidden: Boolean(tc?.isHidden),
          }));
        const maxMarks = Math.max(1, Number(req.body?.maxMarks) || 10);
        const outcome = await runCodeAgainstTestCases(
          code,
          language,
          adHocCases,
          maxMarks,
          false
        );
        res.json(outcome);
        return;
      }

      res.status(400).json({
        ok: false,
        error: 'Please provide a questionId or switch to Custom Input mode.',
      });
    } catch (err) {
      console.error('[ExamFlow] Code runner error:', err);
      res.status(500).json({
        ok: false,
        error: 'Code compiler service encountered an error. Please try again.',
      });
    }
  });

  // PDF Question Paper Text Extraction API using Mozilla pdfjs-dist (Super Admin only + rate-limited)
  app.post('/api/parse-pdf', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const adminSession = resolveAdminSession(req, true);
      if (!adminSession) {
        res.status(401).json({
          ok: false,
          error: 'Administrator authentication is required to parse question papers.',
        });
        return;
      }

      const limit = pdfParseLimiter.check(getClientIpKey(req));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many PDF parsing requests. Please wait a moment and try again.',
        });
        return;
      }

      const base64Pdf = req.body?.base64Pdf;
      if (!base64Pdf || typeof base64Pdf !== 'string') {
        res.status(400).json({ ok: false, error: 'Missing base64Pdf payload' });
        return;
      }

      const cleanBase64 = base64Pdf.replace(/^data:application\/pdf;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
        res.status(413).json({
          ok: false,
          error: 'PDF file exceeds the 20 MB upload limit.',
        });
        return;
      }
      const uint8 = new Uint8Array(buffer);

      const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const loadingTask = pdfjs.getDocument({
        data: uint8,
        useSystemFonts: true,
        disableFontFace: true,
        isEvalSupported: false,
      });
      let pdfDoc: any = null;
      try {
        pdfDoc = await loadingTask.promise;
        const maxPages = Math.min(Number(pdfDoc.numPages) || 0, 150);

        const pageTexts: string[] = [];
        for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
          const page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          const items: any[] = Array.isArray(textContent?.items)
            ? textContent.items
            : [];

          // Group text items by Y coordinate (within 3.5pt tolerance) and sort X left-to-right
          interface LineBucket {
            y: number;
            parts: Array<{ x: number; str: string }>;
          }
          const buckets: LineBucket[] = [];

          for (const item of items) {
            const rawStr = typeof item?.str === 'string' ? item.str : '';
            if (!rawStr) continue;
            const transform = Array.isArray(item?.transform)
              ? item.transform
              : [1, 0, 0, 1, 0, 0];
            const x = Number(transform[4]) || 0;
            const y = Number(transform[5]) || 0;

            let matchedBucket = buckets.find((b) => Math.abs(b.y - y) <= 3.5);
            if (!matchedBucket) {
              matchedBucket = { y, parts: [] };
              buckets.push(matchedBucket);
            }
            matchedBucket.parts.push({ x, str: rawStr });
          }

          // Sort buckets top-to-bottom (higher Y is higher on PDF page)
          buckets.sort((a, b) => b.y - a.y);

          const lines: string[] = [];
          for (const bucket of buckets) {
            bucket.parts.sort((a, b) => a.x - b.x);
            const lineStr = bucket.parts
              .map((p) => p.str)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (lineStr && !isCorruptedMojibakeText(lineStr)) {
              lines.push(lineStr);
            }
          }

          if (lines.length > 0) {
            pageTexts.push(lines.join('\n'));
          }
        }

        const fullText = pageTexts.join('\n\n').trim();
        res.json({
          ok: true,
          pageCount: pdfDoc.numPages,
          text: fullText,
        });
      } finally {
        try {
          if (pdfDoc && typeof pdfDoc.destroy === 'function') {
            await pdfDoc.destroy();
          } else if (loadingTask && typeof loadingTask.destroy === 'function') {
            await loadingTask.destroy();
          }
        } catch {
          // ignore pdf cleanup errors
        }
      }
    } catch {
      res.status(200).json({
        ok: false,
        text: '',
        error: 'Could not extract readable text from this PDF file.',
      });
    }
  });

  app.get('/api/auth/admin/status', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const status = adminAuth.getPublicStatus(getSettingsAdminEmail());
      const isPrivateMode = memoryStore.state?.settings?.privatePortalMode !== false;
      const isAuthedAdmin = Boolean(resolveAdminSession(req, false));
      res.json(
        isPrivateMode && !isAuthedAdmin
          ? { ...status, maskedRecoveryEmail: 'Authorized Admin Email' }
          : status
      );
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to read authentication status.' });
    }
  });

  app.post('/api/auth/admin/setup', async (req, res) => {
    try {
      const limit = adminLoginLimiter.check(`setup:${getClientIpKey(req)}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many setup attempts. Please wait a few minutes and try again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const result = adminAuth.setupInitialPassword(email, password, confirmPassword);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }

      // Keep Admin Settings email synced with the claimed setup email
      if (result.email) {
        const nextState = {
          ...memoryStore.state,
          settings: {
            ...(memoryStore.state.settings || {}),
            adminEmail: result.email,
          },
          settingsUpdatedAt: Date.now(),
        };
        saveServerState({ updatedAt: Date.now(), state: nextState }, true);
      }

      if (result.token) {
        clearStudentSessionCookie(req, res);
        clearFacultySessionCookie(req, res);
        setAdminSessionCookie(req, res, result.token);
      }

      res.json({
        ok: true,
        token: result.token,
        user: {
          id: 'admin-1',
          name: memoryStore.state?.settings?.adminName || 'Administrator',
          email: result.email,
          role: 'admin',
        },
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Initial setup encountered a server error. Please try again.' });
    }
  });

  app.post('/api/auth/admin/login', async (req, res) => {
    try {
      const limit = adminLoginLimiter.check(`admin:${getClientIpKey(req)}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many login attempts. Please wait a few minutes and try again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const identifier = String(req.body?.identifier || '');
      const password = String(req.body?.password || '');
      const result = adminAuth.loginAdmin(
        identifier,
        password,
        getClientIpKey(req),
        getSettingsAdminEmail(),
        getSettingsAdminName()
      );
      if (!result.ok) {
        res.status(result.statusCode || 401).json({ ok: false, error: result.error });
        return;
      }

      if (result.token) {
        const rememberMe = req.body?.rememberMe !== false;
        clearStudentSessionCookie(req, res);
        clearFacultySessionCookie(req, res);
        setAdminSessionCookie(req, res, result.token, rememberMe);
      }

      res.json({
        ok: true,
        token: result.token,
        user: {
          id: 'admin-1',
          name: memoryStore.state?.settings?.adminName || 'Administrator',
          email: result.email,
          role: 'admin',
        },
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Authentication server encountered an error. Please try again.' });
    }
  });

  app.get('/api/auth/admin/session', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const session = resolveAdminSession(req, false);
      if (!session) {
        res.status(200).json({ ok: true, authenticated: false });
        return;
      }
      res.json({
        ok: true,
        authenticated: true,
        email: session.email,
        user: {
          id: 'admin-1',
          name: memoryStore.state?.settings?.adminName || 'Administrator',
          email: session.email,
          role: 'admin',
        },
      });
    } catch {
      res.status(500).json({ ok: false, authenticated: false });
    }
  });

  app.post('/api/auth/admin/logout', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const hasBearer = Boolean(req.headers.authorization);
      const cookieToken = parseCookieValue(
        req.headers.cookie,
        ADMIN_SESSION_COOKIE
      );
      if (!hasBearer && cookieToken && !verifyCookieCsrf(req)) {
        res.status(403).json({ ok: false, error: 'Cross-site logout request blocked.' });
        return;
      }
      adminAuth.revokeBearerHeader(req.headers.authorization);
      if (cookieToken) {
        adminAuth.revokeToken(cookieToken);
      }
      clearAdminSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Logout failed.' });
    }
  });

  app.post('/api/auth/admin/password', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const verifiedSession = resolveAdminSession(req, true);
      if (!verifiedSession) {
        res.status(401).json({
          ok: false,
          error: 'Your Administrator session has expired. Please sign in again.',
        });
        return;
      }
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const result = adminAuth.changePasswordAuthenticated(
        verifiedSession.token,
        currentPassword,
        newPassword,
        confirmPassword,
        getSettingsAdminEmail()
      );
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ ok: false, error: result.error });
        return;
      }
      if (result.token) {
        setAdminSessionCookie(req, res, result.token);
      }
      res.json({ ok: true, token: result.token });
    } catch {
      res.status(500).json({ ok: false, error: 'Password update failed. Please try again.' });
    }
  });

  app.post('/api/auth/admin/otp/request', async (req, res) => {
    try {
      const limit = otpLimiter.check(`otp-req:${getClientIpKey(req)}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many OTP requests. Please wait before trying again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const email = String(req.body?.email || '').trim();
      const result = await adminAuth.requestOtpViaSmtp(email, getSettingsAdminEmail());
      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          ok: false,
          error: result.error,
          cooldownSeconds: result.cooldownSeconds,
        });
        return;
      }
      res.json({
        ok: true,
        maskedEmail: result.maskedEmail,
        expiresInMinutes: result.expiresInMinutes,
        cooldownSeconds: result.cooldownSeconds,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to dispatch verification email. Please try again.' });
    }
  });

  app.post('/api/auth/admin/otp/google', async (req, res) => {
    try {
      const limit = otpLimiter.check(`otp-google:${getClientIpKey(req)}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many verification requests. Please wait before trying again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const email = String(req.body?.email || '').trim();
      const accessToken = String(req.body?.accessToken || '').trim();
      const result = await adminAuth.requestOtpViaVerifiedGoogle(
        email,
        accessToken,
        getSettingsAdminEmail()
      );
      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          ok: false,
          error: result.error,
          cooldownSeconds: result.cooldownSeconds,
        });
        return;
      }
      res.json({
        ok: true,
        maskedEmail: result.maskedEmail,
        expiresInMinutes: result.expiresInMinutes,
        cooldownSeconds: result.cooldownSeconds,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Google verification dispatch failed. Please try again.' });
    }
  });

  app.post('/api/auth/admin/otp/verify', async (req, res) => {
    try {
      const limit = otpLimiter.check(`otp-verify:${getClientIpKey(req)}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many OTP verification attempts. Please wait before trying again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const otp = String(req.body?.otp || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const result = adminAuth.verifyOtpAndResetPassword(
        otp,
        newPassword,
        confirmPassword,
        getSettingsAdminEmail()
      );
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ ok: false, error: result.error });
        return;
      }
      clearAdminSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Verification failed. Please try again.' });
    }
  });

  // =========================================================
  // SERVER-SIDE STUDENT AUTHENTICATION (SCRYPT + HTTPONLY COOKIE)
  // =========================================================
  app.post('/api/auth/student/login', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      // 1. Broad shared-IP safety ceiling (600 requests / 15 min supports 300+ students on one college Wi-Fi IP)
      const ipLimit = studentLoginIpLimiter.check(`student-ip:${getClientIpKey(req)}`);
      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many sign-in requests from this network right now. Please wait a moment and try again.',
        });
        return;
      }

      await ensureHydratedIfEmpty();
      const cleanId = String(req.body?.identifier || '').trim().toLowerCase();
      const compactId = cleanId.replace(/\s+/g, '');
      const rawPass = String(req.body?.password || '').trim();

      if (!cleanId || cleanId.length > 200) {
        res.status(400).json({
          ok: false,
          error: 'Please enter your registered Student ID or Email.',
        });
        return;
      }
      if (!rawPass || rawPass.length > 512) {
        res.status(400).json({
          ok: false,
          error: 'Please enter your Student password.',
        });
        return;
      }

      // 2. Per-Student-ID failed-attempt lockout (max 10 failed tries / 15 min per account)
      const inputFailKey = `student-fail:input:${compactId || cleanId}`;
      const inputFailCheck = studentLoginFailLimiter.isBlocked(inputFailKey);
      if (!inputFailCheck.allowed) {
        res.setHeader('Retry-After', String(inputFailCheck.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: `Too many failed password attempts for this Student ID. Please wait ${Math.max(
            1,
            Math.ceil(inputFailCheck.retryAfterSec / 60)
          )} minute(s) or contact your Administrator.`,
        });
        return;
      }

      const students: any[] = Array.isArray(memoryStore.state?.students)
        ? memoryStore.state.students
        : [];
      const student = students.find((s: any) => {
        const sid = String(s?.studentId || '').trim().toLowerCase();
        const sEmail = String(s?.email || '').trim().toLowerCase();
        return (
          sid === cleanId ||
          sid.replace(/\s+/g, '') === compactId ||
          sEmail === cleanId
        );
      });

      if (!student) {
        studentLoginFailLimiter.record(inputFailKey);
        res.status(401).json({
          ok: false,
          error:
            'Student account not found. Please check your Student ID or Email, or contact the Administrator.',
        });
        return;
      }

      const canonicalFailKey = `student-fail:id:${String(student.id)}`;
      const canonicalFailCheck = studentLoginFailLimiter.isBlocked(canonicalFailKey);
      if (!canonicalFailCheck.allowed) {
        res.setHeader('Retry-After', String(canonicalFailCheck.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: `Too many failed password attempts for ${student.studentId}. Please wait ${Math.max(
            1,
            Math.ceil(canonicalFailCheck.retryAfterSec / 60)
          )} minute(s) or contact your Administrator.`,
        });
        return;
      }

      if (student.status === 'Inactive') {
        res.status(403).json({
          ok: false,
          error: `Student account ${student.studentId} is currently marked Inactive. Please ask the Administrator to set your status to Active in Student Management.`,
        });
        return;
      }

      const storedSecret = student.passwordHash || student.password;
      // 3. Non-blocking async scrypt verification across Node worker threads
      const valid = await verifyStudentPasswordAsync(
        rawPass,
        storedSecret,
        String(student.studentId || '')
      );
      if (!valid) {
        studentLoginFailLimiter.record(inputFailKey);
        studentLoginFailLimiter.record(canonicalFailKey);
        res.status(401).json({
          ok: false,
          error:
            'Invalid Student password. Please enter your assigned password or contact the Administrator.',
        });
        return;
      }

      // Clear per-account failure counters across Student ID and Email aliases on valid login
      studentLoginFailLimiter.reset(inputFailKey);
      studentLoginFailLimiter.reset(canonicalFailKey);
      const canonicalCompactSid = String(student.studentId || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
      const canonicalCompactEmail = String(student.email || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
      if (canonicalCompactSid) {
        studentLoginFailLimiter.reset(`student-fail:input:${canonicalCompactSid}`);
      }
      if (canonicalCompactEmail) {
        studentLoginFailLimiter.reset(`student-fail:input:${canonicalCompactEmail}`);
      }

      // Auto-upgrade any legacy plaintext password to salted scrypt asynchronously on successful login
      if (!isHashedStudentPassword(student.passwordHash)) {
        student.passwordHash = await hashStudentPasswordAsync(rawPass);
        delete student.password;
        saveServerState(
          { updatedAt: Date.now(), state: memoryStore.state },
          true,
          { deferDiskFlush: true }
        );
      }

      const token = adminAuth.issueStudentSessionToken({
        id: String(student.id),
        studentId: String(student.studentId),
        email: String(student.email || ''),
        sessionVersion: Math.max(1, Number(student.sessionVersion || 1)),
      });
      const rememberMe = req.body?.rememberMe !== false;
      clearAdminSessionCookie(req, res);
      clearFacultySessionCookie(req, res);
      setStudentSessionCookie(req, res, token, rememberMe);

      res.json({
        ok: true,
        token,
        user: buildStudentUserProfile(student),
      });
    } catch {
      res.status(500).json({
        ok: false,
        error: 'Authentication server encountered an error. Please try again.',
      });
    }
  });

  app.get('/api/auth/student/session', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const session = resolveStudentSession(req, false);
      if (!session) {
        res.status(200).json({ ok: true, authenticated: false });
        return;
      }
      const student = findCanonicalStudent(
        memoryStore.state?.students,
        session.id,
        session.studentId
      );
      if (
        !student ||
        student.status === 'Inactive' ||
        Number(student.sessionVersion || 1) !== Number(session.sessionVersion || 1)
      ) {
        clearStudentSessionCookie(req, res);
        res.status(200).json({ ok: true, authenticated: false });
        return;
      }
      res.status(200).json({
        ok: true,
        authenticated: true,
        user: buildStudentUserProfile(student),
      });
    } catch {
      res.status(500).json({ ok: false, authenticated: false });
    }
  });

  app.post('/api/auth/student/logout', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const authHeader = String(req.headers.authorization || '').trim();
      const hasBearer = authHeader.toLowerCase().startsWith('bearer ');
      const cookieToken = parseCookieValue(
        req.headers.cookie,
        STUDENT_SESSION_COOKIE
      );
      if (!hasBearer && cookieToken && !verifyCookieCsrf(req)) {
        res.status(403).json({ ok: false, error: 'Cross-site logout request blocked.' });
        return;
      }
      if (hasBearer) {
        adminAuth.revokeStudentSessionToken(authHeader.slice(7).trim());
      }
      if (cookieToken) {
        adminAuth.revokeStudentSessionToken(cookieToken);
      }
      clearStudentSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Logout failed.' });
    }
  });

  // Faculty Authentication (Staff ID or Email + Salted Scrypt Password + Session Version Check)
  app.post('/api/auth/faculty/login', async (req, res) => {
    try {
      const ipLimit = facultyLoginIpLimiter.check(`faculty-ip:${getClientIpKey(req)}`);
      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many login requests from this network. Please wait a minute and try again.',
        });
        return;
      }
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      const rawId = String(req.body?.identifier || '').trim();
      const rawPass = String(req.body?.password || '').trim();
      const normalizedId = rawId.toLowerCase();
      const compactId = normalizedId.replace(/\s+/g, '');

      if (!normalizedId || !rawPass) {
        res.status(400).json({
          ok: false,
          error: 'Please enter your Staff ID (or institutional email) and password.',
        });
        return;
      }

      const inputFailKey = `faculty-fail:input:${compactId}`;
      const inputCheck = facultyLoginFailLimiter.isBlocked(inputFailKey);
      if (!inputCheck.allowed) {
        res.setHeader('Retry-After', String(inputCheck.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: `Too many incorrect password attempts for this account. Please wait ${inputCheck.retryAfterSec} seconds and try again.`,
        });
        return;
      }

      const facultyList: any[] = Array.isArray(memoryStore.state?.faculty)
        ? memoryStore.state.faculty
        : [];
      const faculty = facultyList.find((f: any) => {
        const fid = String(f?.staffId || '').trim().toLowerCase();
        const fidCompact = fid.replace(/\s+/g, '');
        const email = String(f?.email || '').trim().toLowerCase();
        return (
          (fid && (fid === normalizedId || fidCompact === compactId)) ||
          (email && email === normalizedId)
        );
      });

      if (!faculty) {
        facultyLoginFailLimiter.record(inputFailKey);
        res.status(401).json({
          ok: false,
          error: 'Faculty account not found. Please contact the Department Super Admin.',
        });
        return;
      }

      const canonicalFailKey = `faculty-fail:id:${String(faculty.id)}`;
      const canonicalCheck = facultyLoginFailLimiter.isBlocked(canonicalFailKey);
      if (!canonicalCheck.allowed) {
        res.setHeader('Retry-After', String(canonicalCheck.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: `Too many incorrect password attempts for this account. Please wait ${canonicalCheck.retryAfterSec} seconds and try again.`,
        });
        return;
      }

      if (faculty.status === 'Inactive') {
        res.status(403).json({
          ok: false,
          error: 'Your faculty account is currently inactive. Please contact the Department Super Admin.',
        });
        return;
      }

      const storedSecret = String(faculty.passwordHash || faculty.password || '');
      const valid = await verifyStudentPasswordAsync(
        rawPass,
        storedSecret,
        String(faculty.staffId || '')
      );
      if (!valid) {
        facultyLoginFailLimiter.record(inputFailKey);
        facultyLoginFailLimiter.record(canonicalFailKey);
        res.status(401).json({
          ok: false,
          error: 'Invalid faculty password. Please check your credentials or contact the Department Super Admin.',
        });
        return;
      }

      facultyLoginFailLimiter.reset(inputFailKey);
      facultyLoginFailLimiter.reset(canonicalFailKey);
      const canonicalCompactFid = String(faculty.staffId || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
      const canonicalCompactEmail = String(faculty.email || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
      if (canonicalCompactFid) {
        facultyLoginFailLimiter.reset(`faculty-fail:input:${canonicalCompactFid}`);
      }
      if (canonicalCompactEmail) {
        facultyLoginFailLimiter.reset(`faculty-fail:input:${canonicalCompactEmail}`);
      }

      if (!isHashedStudentPassword(faculty.passwordHash)) {
        faculty.passwordHash = await hashStudentPasswordAsync(rawPass);
        delete faculty.password;
        saveServerState(
          { updatedAt: Date.now(), state: memoryStore.state },
          true,
          { deferDiskFlush: true }
        );
      }

      const token = adminAuth.issueFacultySessionToken({
        id: String(faculty.id),
        staffId: String(faculty.staffId),
        email: String(faculty.email || ''),
        sessionVersion: Math.max(1, Number(faculty.sessionVersion || 1)),
      });
      const rememberMe = req.body?.rememberMe !== false;
      clearAdminSessionCookie(req, res);
      clearStudentSessionCookie(req, res);
      setFacultySessionCookie(req, res, token, rememberMe);

      res.json({
        ok: true,
        token,
        user: buildFacultyUserProfile(faculty),
      });
    } catch {
      res.status(500).json({
        ok: false,
        error: 'Authentication server encountered an error. Please try again.',
      });
    }
  });

  app.get('/api/auth/faculty/session', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const session = resolveFacultySession(req, false);
      if (!session) {
        res.status(200).json({ ok: true, authenticated: false });
        return;
      }
      const faculty = findCanonicalFaculty(
        memoryStore.state?.faculty,
        session.id,
        session.staffId
      );
      if (
        !faculty ||
        faculty.status === 'Inactive' ||
        Number(faculty.sessionVersion || 1) !== Number(session.sessionVersion || 1)
      ) {
        clearFacultySessionCookie(req, res);
        res.status(200).json({ ok: true, authenticated: false });
        return;
      }
      res.status(200).json({
        ok: true,
        authenticated: true,
        user: buildFacultyUserProfile(faculty),
      });
    } catch {
      res.status(500).json({ ok: false, authenticated: false });
    }
  });

  app.post('/api/auth/faculty/logout', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const authHeader = String(req.headers.authorization || '').trim();
      const hasBearer = authHeader.toLowerCase().startsWith('bearer ');
      const cookieToken = parseCookieValue(
        req.headers.cookie,
        FACULTY_SESSION_COOKIE
      );
      if (!hasBearer && cookieToken && !verifyCookieCsrf(req)) {
        res.status(403).json({ ok: false, error: 'Cross-site logout request blocked.' });
        return;
      }
      if (hasBearer) {
        adminAuth.revokeFacultySessionToken(authHeader.slice(7).trim());
      }
      if (cookieToken) {
        adminAuth.revokeFacultySessionToken(cookieToken);
      }
      clearFacultySessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Logout failed.' });
    }
  });

  // Serve extracted institution logo/asset images safely with strict filename allowlist & directory confinement
  app.get('/api/assets/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    const match = filename.match(/^[a-zA-Z0-9_-]+\.(png|jpe?g|webp|gif|svg)$/i);
    if (!match) {
      res.status(400).json({ error: 'Invalid asset filename' });
      return;
    }
    const ext = match[1].toLowerCase();
    const mimeType = ASSET_EXT_TO_MIME[ext] || 'application/octet-stream';
    const resolveConfined = (baseDir: string): string | null => {
      const resolvedBase = path.resolve(baseDir);
      const resolvedTarget = path.resolve(resolvedBase, filename);
      if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
      return fs.existsSync(resolvedTarget) ? resolvedTarget : null;
    };
    const targetPath =
      resolveConfined(DATA_ASSETS_DIR) ||
      resolveConfined(PUBLIC_ASSETS_DIR) ||
      resolveConfined(path.join(__dirname, 'dist', 'assets'));

    if (!targetPath) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    if (ext === 'svg') {
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }
    res.sendFile(targetPath);
  });

  // Serve official Panimalar crest for browsers requesting /favicon.ico directly
  app.get('/favicon.ico', (_req, res) => {
    const publicCrest = path.join(PUBLIC_ASSETS_DIR, 'panimalar-crest.png');
    const distCrest = path.join(__dirname, 'dist', 'assets', 'panimalar-crest.png');
    const targetPath = fs.existsSync(publicCrest)
      ? publicCrest
      : fs.existsSync(distCrest)
      ? distCrest
      : null;
    if (!targetPath) {
      res.status(204).end();
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(targetPath);
  });

  // Minimal Health Check API (no internal server diagnostics or file metadata)
  app.get(['/api/health', '/healthz', '/_ah/health'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ ok: true });
  });

  // Authenticated Native Compiler Capabilities API (exposes live GCC/G++/Python/Node/SQL versions to signed-in users only)
  app.get('/api/compilers', async (req, res) => {
    await ensureHydratedIfEmpty();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const adminSession = resolveAdminSession(req, false);
    const facultySession = adminSession ? null : resolveFacultySession(req, false);
    const facultyValid = (() => {
      if (!facultySession) return false;
      const faculty = findCanonicalFaculty(
        memoryStore.state?.faculty,
        facultySession.id,
        facultySession.staffId
      );
      return Boolean(
        faculty &&
          faculty.status !== 'Inactive' &&
          Number(faculty.sessionVersion || 1) ===
            Number(facultySession.sessionVersion || 1)
      );
    })();
    const studentSession =
      adminSession || facultyValid ? null : resolveStudentSession(req, false);
    const studentValid = (() => {
      if (!studentSession) return false;
      const student = findCanonicalStudent(
        memoryStore.state?.students,
        studentSession.id,
        studentSession.studentId
      );
      return Boolean(
        student &&
          student.status !== 'Inactive' &&
          Number(student.sessionVersion || 1) ===
            Number(studentSession.sessionVersion || 1)
      );
    })();
    if (!adminSession && !facultyValid && !studentValid) {
      res.status(401).json({
        ok: false,
        error: 'Authentication is required to inspect compiler runtimes.',
      });
      return;
    }
    res.json({
      ok: true,
      compilers: getNativeCompilerCapabilities(),
    });
  });

  const applyServerTimedAutoPublish = () => {
    const st = memoryStore.state;
    if (!st || !Array.isArray(st.exams) || st.exams.length === 0) return;
    const nowMs = Date.now();
    let changed = false;
    const publishedExamIds = new Set<string>();
    const nextExams = st.exams.map((exam: any) => {
      if (
        exam?.autoPublishAt &&
        exam?.status !== 'Results Published' &&
        new Date(exam.autoPublishAt).getTime() <= nowMs
      ) {
        changed = true;
        publishedExamIds.add(String(exam.id));
        return { ...exam, status: 'Results Published', updatedAtMs: nowMs };
      }
      return exam;
    });
    if (!changed) return;
    const nextAttempts = Array.isArray(st.attempts)
      ? st.attempts.map((a: any) =>
          publishedExamIds.has(String(a?.examId)) && a?.status !== 'in-progress'
            ? {
                ...a,
                status: 'published',
                publishedAt: a.publishedAt || new Date(nowMs).toISOString(),
                updatedAtMs: Math.max(nowMs, Number(a.updatedAtMs || 0) + 1),
              }
            : a
        )
      : [];
    saveServerState(
      {
        updatedAt: nowMs,
        state: { ...st, exams: nextExams, attempts: nextAttempts },
      },
      true
    );
  };

  // Role-Scoped Live Shared State API
  app.get('/api/state', async (req, res) => {
    try {
      await ensureHydratedIfEmpty();
      applyServerTimedAutoPublish();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      const adminSession = resolveAdminSession(req, false);
      if (adminSession) {
        res.json(buildAdminStateView(memoryStore));
        return;
      }

      const facultySession = resolveFacultySession(req, false);
      if (facultySession) {
        const faculty = findCanonicalFaculty(
          memoryStore.state?.faculty,
          facultySession.id,
          facultySession.staffId
        );
        if (
          faculty &&
          faculty.status !== 'Inactive' &&
          Number(faculty.sessionVersion || 1) ===
            Number(facultySession.sessionVersion || 1)
        ) {
          res.json(buildFacultyStateView(memoryStore, faculty));
          return;
        }
        clearFacultySessionCookie(req, res);
      }

      const studentSession = resolveStudentSession(req, false);
      if (studentSession) {
        const student = findCanonicalStudent(
          memoryStore.state?.students,
          studentSession.id,
          studentSession.studentId
        );
        if (
          student &&
          student.status !== 'Inactive' &&
          Number(student.sessionVersion || 1) ===
            Number(studentSession.sessionVersion || 1)
        ) {
          res.json(buildStudentStateView(memoryStore, student));
          return;
        }
        clearStudentSessionCookie(req, res);
      }

      res.json(buildPublicStateView(memoryStore));
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load shared state.' });
    }
  });

  app.post('/api/state/sync', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      await ensureHydratedIfEmpty();
      const incomingState = req.body?.state;
      const replaceAll = Boolean(req.body?.replaceAll);
      const requestedRole: 'admin' | 'faculty' | 'student' | 'anonymous' =
        req.body?.role === 'admin'
          ? 'admin'
          : req.body?.role === 'faculty'
          ? 'faculty'
          : req.body?.role === 'student'
          ? 'student'
          : 'anonymous';

      if (requestedRole === 'admin' || replaceAll) {
        const verifiedAdmin = resolveAdminSession(req, true);
        if (!verifiedAdmin) {
          const anonLimit = unauthSyncLimiter.check(`sync:anon:${getClientIpKey(req)}`);
          if (!anonLimit.allowed) {
            res.setHeader('Retry-After', String(anonLimit.retryAfterSec));
            res.status(429).json({
              ok: false,
              error: 'Too many sync requests. Please pause briefly and try again.',
            });
            return;
          }
          res.status(401).json({
            ok: false,
            error:
              'Unauthorized Administrator mutation. Please sign in with valid Admin credentials.',
          });
          return;
        }

        const adminLimit = adminSyncLimiter.check(`sync:admin:${verifiedAdmin.email}`);
        if (!adminLimit.allowed) {
          res.setHeader('Retry-After', String(adminLimit.retryAfterSec));
          res.status(429).json({
            ok: false,
            error: 'Too many sync requests. Please pause briefly and try again.',
          });
          return;
        }

        if (incomingState && typeof incomingState === 'object') {
          let nextState: Record<string, any>;
          if (replaceAll) {
            // Preserve existing student password hashes for students edited without a new password
            const prevStudents: any[] = Array.isArray(memoryStore.state?.students)
              ? memoryStore.state.students
              : [];
            const incomingStudents: any[] = Array.isArray(incomingState.students)
              ? incomingState.students.map((stu: any) => {
                  const prevMatch = findCanonicalStudent(
                    prevStudents,
                    stu?.id,
                    stu?.studentId
                  );
                  const hasNewPassword =
                    (typeof stu?.password === 'string' && stu.password.trim()) ||
                    (typeof stu?.passwordHash === 'string' &&
                      stu.passwordHash.trim() &&
                      stu.passwordHash.trim() !== prevMatch?.passwordHash);
                  const statusDeactivated =
                    prevMatch &&
                    prevMatch.status !== 'Inactive' &&
                    stu?.status === 'Inactive';
                  const baseVersion = Math.max(
                    1,
                    Number(stu?.sessionVersion || 1),
                    Number(prevMatch?.sessionVersion || 1)
                  );
                  const nextSessionVersion =
                    hasNewPassword || statusDeactivated
                      ? Math.max(baseVersion, Number(prevMatch?.sessionVersion || 1) + 1)
                      : baseVersion;
                  if (
                    (typeof stu?.password === 'string' && stu.password.trim()) ||
                    (typeof stu?.passwordHash === 'string' && stu.passwordHash.trim())
                  ) {
                    return { ...stu, sessionVersion: nextSessionVersion };
                  }
                  return prevMatch?.passwordHash
                    ? {
                        ...stu,
                        passwordHash: prevMatch.passwordHash,
                        sessionVersion: nextSessionVersion,
                      }
                    : { ...stu, sessionVersion: nextSessionVersion };
                })
              : [];
            const prevFaculty: any[] = Array.isArray(memoryStore.state?.faculty)
              ? memoryStore.state.faculty
              : [];
            const incomingFaculty: any[] = Array.isArray(incomingState.faculty)
              ? incomingState.faculty.map((fac: any) => {
                  const prevMatch = findCanonicalFaculty(
                    prevFaculty,
                    fac?.id,
                    fac?.staffId
                  );
                  const hasNewPassword =
                    (typeof fac?.password === 'string' && fac.password.trim()) ||
                    (typeof fac?.passwordHash === 'string' &&
                      fac.passwordHash.trim() &&
                      fac.passwordHash.trim() !== prevMatch?.passwordHash);
                  const statusDeactivated =
                    prevMatch &&
                    prevMatch.status !== 'Inactive' &&
                    fac?.status === 'Inactive';
                  const baseVersion = Math.max(
                    1,
                    Number(fac?.sessionVersion || 1),
                    Number(prevMatch?.sessionVersion || 1)
                  );
                  const nextSessionVersion =
                    hasNewPassword || statusDeactivated
                      ? Math.max(baseVersion, Number(prevMatch?.sessionVersion || 1) + 1)
                      : baseVersion;
                  if (
                    (typeof fac?.password === 'string' && fac.password.trim()) ||
                    (typeof fac?.passwordHash === 'string' && fac.passwordHash.trim())
                  ) {
                    return { ...fac, sessionVersion: nextSessionVersion };
                  }
                  return prevMatch?.passwordHash
                    ? {
                        ...fac,
                        passwordHash: prevMatch.passwordHash,
                        sessionVersion: nextSessionVersion,
                      }
                    : { ...fac, sessionVersion: nextSessionVersion };
                })
              : prevFaculty;
            nextState = {
              ...incomingState,
              students: incomingStudents,
              faculty: incomingFaculty,
            };
          } else {
            nextState = mergeServerStates(
              memoryStore.state,
              incomingState,
              'admin'
            );
          }

          if (typeof nextState?.settings?.adminEmail === 'string') {
            adminAuth.syncRecoveryEmail(nextState.settings.adminEmail);
          }

          saveServerState({ updatedAt: Date.now(), state: nextState }, true);
        }

        res.json(buildAdminStateView(memoryStore));
        return;
      }

      if (requestedRole === 'faculty') {
        res.status(403).json({
          ok: false,
          error:
            'Faculty Portal is view-only. Modifying records requires Administrator access.',
        });
        return;
      }

      if (requestedRole === 'student') {
        const verifiedStudent = resolveStudentSession(req, true);
        if (!verifiedStudent) {
          const anonLimit = unauthSyncLimiter.check(`sync:anon:${getClientIpKey(req)}`);
          if (!anonLimit.allowed) {
            res.setHeader('Retry-After', String(anonLimit.retryAfterSec));
            res.status(429).json({
              ok: false,
              error: 'Too many sync requests. Please pause briefly and try again.',
            });
            return;
          }
          res.status(401).json({
            ok: false,
            error: 'Unauthorized Student sync. Please sign in again.',
          });
          return;
        }

        // Per-Student-ID sync quota so 300 students on one college Wi-Fi IP never block each other
        const stuLimit = studentSyncLimiter.check(`sync:student:${verifiedStudent.id}`);
        if (!stuLimit.allowed) {
          res.setHeader('Retry-After', String(stuLimit.retryAfterSec));
          res.status(429).json({
            ok: false,
            error: 'Too many answer sync requests for your account. Please pause a few seconds and try again.',
          });
          return;
        }

        const canonicalStudent = findCanonicalStudent(
          memoryStore.state?.students,
          verifiedStudent.id,
          verifiedStudent.studentId
        );
        if (
          !canonicalStudent ||
          canonicalStudent.status === 'Inactive' ||
          Number(canonicalStudent.sessionVersion || 1) !==
            Number(verifiedStudent.sessionVersion || 1)
        ) {
          clearStudentSessionCookie(req, res);
          res.status(401).json({
            ok: false,
            error: 'Student session is no longer active. Please sign in again.',
          });
          return;
        }

        if (incomingState && typeof incomingState === 'object') {
          const verifiedId = String(canonicalStudent.id);

          // Pre-grade incoming attempts asynchronously BEFORE merging into the latest memoryStore.state
          // so concurrent student syncs never overwrite each other's updates across await boundaries.
          // Also enforce the Admin retake approval gate BEFORE grading so unauthorized retake attempts
          // cannot even consume server compiler cycles.
          const snapshotBeforeGrade = memoryStore.state;
          const existingAttemptsSnapshot: any[] = Array.isArray(snapshotBeforeGrade.attempts)
            ? snapshotBeforeGrade.attempts
            : [];
          const existingRetakeRequestsSnapshot: any[] = Array.isArray(
            snapshotBeforeGrade.retakeRequests
          )
            ? snapshotBeforeGrade.retakeRequests
            : [];

          const preAuthorizedIncomingAttempts: any[] = Array.isArray(incomingState.attempts)
            ? incomingState.attempts.filter((a: any) => {
                if (String(a?.studentId || '') !== verifiedId) return false;
                const attId = String(a?.id || '').trim();
                const examId = String(a?.examId || '').trim();
                if (!attId || !examId) return false;
                const existingById = existingAttemptsSnapshot.find(
                  (e: any) => String(e?.id || '') === attId
                );
                if (existingById) {
                  // Prevent cross-student attempt IDOR overwrite
                  return String(existingById?.studentId || '') === verifiedId;
                }
                const finishedForExam = existingAttemptsSnapshot.filter(
                  (e: any) =>
                    String(e?.studentId || '') === verifiedId &&
                    String(e?.examId || '') === examId &&
                    e?.status !== 'in-progress'
                );
                if (finishedForExam.length === 0) return true;
                // Require an unused Admin-approved retake grant for this student & exam
                return existingRetakeRequestsSnapshot.some(
                  (r: any) =>
                    String(r?.studentId || '') === verifiedId &&
                    String(r?.examId || '') === examId &&
                    r?.status === 'approved' &&
                    !r?.retakeAttemptId
                );
              })
            : [];

          const incomingOwnAttempts: any[] =
            preAuthorizedIncomingAttempts.length > 0
              ? await Promise.all(
                  preAuthorizedIncomingAttempts.map((att: any) => {
                    const prev = existingAttemptsSnapshot.find(
                      (e: any) =>
                        String(e?.id || '') === String(att?.id || '') &&
                        String(e?.studentId || '') === verifiedId
                    );
                    return gradeStudentAttemptAuthoritatively(
                      {
                        ...att,
                        studentId: verifiedId,
                        studentName: canonicalStudent.name,
                        studentRegId: canonicalStudent.studentId,
                        studentEmail: canonicalStudent.email,
                      },
                      prev,
                      snapshotBeforeGrade
                    );
                  })
                )
              : [];

          // Re-read latest memoryStore.state synchronously after awaits to guarantee zero lost updates
          const nextState: Record<string, any> = { ...memoryStore.state };
          let latestRetakeRequests: any[] = Array.isArray(nextState.retakeRequests)
            ? nextState.retakeRequests.map((r: any) => ({ ...r }))
            : [];

          // 1. Allow student to update ONLY their own editable contact/bio profile fields (sanitized server-side)
          if (Array.isArray(incomingState.students)) {
            const selfPatch = incomingState.students.find(
              (s: any) => String(s?.id || '') === verifiedId
            );
            if (selfPatch && typeof selfPatch === 'object') {
              const fieldSanitizers: Record<string, (val: unknown) => string> = {
                phone: (v) => sanitizeText(String(v ?? ''), 40),
                dateOfBirth: (v) => sanitizeText(String(v ?? ''), 40),
                gender: (v) => sanitizeText(String(v ?? ''), 40),
                cgpa: (v) => sanitizeText(String(v ?? ''), 20),
                address: (v) => sanitizeText(String(v ?? ''), 300),
                city: (v) => sanitizeText(String(v ?? ''), 100),
                guardianName: (v) => sanitizeText(String(v ?? ''), 160),
                guardianPhone: (v) => sanitizeText(String(v ?? ''), 40),
                linkedinUrl: (v) => sanitizeSafeUrl(v, false),
                githubUrl: (v) => sanitizeSafeUrl(v, false),
                skills: (v) => sanitizeText(String(v ?? ''), 500),
                bio: (v) => sanitizeText(String(v ?? ''), 1500),
              };
              const patchObj: Record<string, any> = {};
              for (const [field, cleanFn] of Object.entries(fieldSanitizers)) {
                if (selfPatch[field] !== undefined) {
                  patchObj[field] = cleanFn(selfPatch[field]);
                }
              }
              if (Object.keys(patchObj).length > 0) {
                nextState.students = (nextState.students || []).map((s: any) =>
                  String(s?.id || '') === verifiedId
                    ? {
                        ...s,
                        ...patchObj,
                        updatedAtMs: Math.max(
                          Date.now(),
                          Number(selfPatch.updatedAtMs || 0)
                        ),
                      }
                    : s
                );
              }
            }
          }

          // 2. Authoritatively enforce retake approval & consume single-use grants atomically,
          // then merge accepted attempts and auto-issue certificates into latest state.
          if (incomingOwnAttempts.length > 0) {
            const latestAttempts: any[] = Array.isArray(nextState.attempts)
              ? nextState.attempts
              : [];
            const existingCertificates: any[] = Array.isArray(nextState.certificates)
              ? [...nextState.certificates]
              : [];
            const deletedSet = new Set<string>(
              Array.isArray(nextState.deletedIds) ? nextState.deletedIds : []
            );

            const acceptedAttempts: any[] = [];
            const workingAttempts: any[] = [...latestAttempts];

            for (const att of incomingOwnAttempts) {
              const attId = String(att?.id || '');
              const examId = String(att?.examId || '');
              const existingCanonical = workingAttempts.find(
                (e: any) => String(e?.id || '') === attId
              );
              if (existingCanonical) {
                if (String(existingCanonical?.studentId || '') !== verifiedId) {
                  continue;
                }
                acceptedAttempts.push({
                  ...att,
                  attemptNumber:
                    existingCanonical.attemptNumber ?? att.attemptNumber,
                  retakeRequestId:
                    existingCanonical.retakeRequestId ?? att.retakeRequestId,
                });
                continue;
              }

              const finishedForExam = workingAttempts.filter(
                (e: any) =>
                  String(e?.studentId || '') === verifiedId &&
                  String(e?.examId || '') === examId &&
                  e?.status !== 'in-progress'
              );
              const existingInProgressForExam = workingAttempts.find(
                (e: any) =>
                  String(e?.studentId || '') === verifiedId &&
                  String(e?.examId || '') === examId &&
                  e?.status === 'in-progress'
              );
              if (existingInProgressForExam) {
                // Prevent duplicate concurrent attempts for the same exam
                continue;
              }

              if (finishedForExam.length === 0) {
                const normalized = {
                  ...att,
                  attemptNumber: 1,
                };
                acceptedAttempts.push(normalized);
                workingAttempts.push(normalized);
                continue;
              }

              // Student already has >= 1 finished/terminated attempt -> require unused Admin-approved grant
              const grantIdx = latestRetakeRequests.findIndex(
                (r: any) =>
                  String(r?.studentId || '') === verifiedId &&
                  String(r?.examId || '') === examId &&
                  r?.status === 'approved' &&
                  !r?.retakeAttemptId
              );
              if (grantIdx === -1) {
                // Drop unauthorized retake attempt silently on server
                continue;
              }

              const grant = latestRetakeRequests[grantIdx];
              const nowIso = new Date().toISOString();
              const nowMs = Date.now();
              latestRetakeRequests[grantIdx] = {
                ...grant,
                status: 'consumed',
                consumedAt: nowIso,
                retakeAttemptId: attId,
                updatedAtMs: Math.max(nowMs, Number(grant.updatedAtMs || 0) + 1),
              };
              const authorizedAttempt = {
                ...att,
                attemptNumber: finishedForExam.length + 1,
                retakeRequestId: grant.id,
              };
              acceptedAttempts.push(authorizedAttempt);
              workingAttempts.push(authorizedAttempt);
            }

            if (acceptedAttempts.length > 0) {
              nextState.attempts = mergeArrayById(
                latestAttempts,
                acceptedAttempts,
                deletedSet,
                false,
                true
              );

              // Auto-issue certificate on the server for passed attempts OR exams configured for All Submitted Participants
              const examsList = Array.isArray(nextState.exams) ? nextState.exams : [];
              for (const att of acceptedAttempts) {
                const targetExam = examsList.find((e: any) => e?.id === att.examId);
                const isEligibleForCert =
                  Boolean(att.passed) ||
                  targetExam?.certificateEligibility === 'submitted';
                if (
                  isEligibleForCert &&
                  (att.status === 'submitted' || att.status === 'published') &&
                  !deletedSet.has(`cert-revoked:${att.id}`) &&
                  !existingCertificates.some((c: any) => c?.attemptId === att.id)
                ) {
                  const grade = !att.passed
                    ? 'Participant'
                    : att.percentage >= 90
                    ? 'A+ (Distinction)'
                    : att.percentage >= 80
                    ? 'A (First Class)'
                    : att.percentage >= 70
                    ? 'B+ (Merit)'
                    : 'B (Pass)';
                  const maxCertSeq = existingCertificates.reduce((maxVal, c) => {
                    const m = String(c?.certificateNumber || '').match(/-(\d+)$/);
                    const n = m ? Number(m[1]) : 0;
                    return Number.isFinite(n) && n > maxVal ? n : maxVal;
                  }, existingCertificates.length);
                  existingCertificates.push({
                    id: `cert-auto-${att.id}`,
                    certificateNumber: `EF-2026-${String(att.subjectName || 'EXM')
                      .slice(0, 3)
                      .toUpperCase()}-${String(maxCertSeq + 1).padStart(3, '0')}`,
                    attemptId: att.id,
                    examId: att.examId,
                    examTitle: att.examTitle,
                    subjectName: att.subjectName,
                    studentId: verifiedId,
                    studentName: canonicalStudent.name,
                    studentRegId: canonicalStudent.studentId,
                    section: normalizeServerSection(canonicalStudent.section),
                    score: att.totalScore,
                    maxScore: att.maxScore,
                    percentage: att.percentage,
                    grade,
                    issuedAt: (att.submittedAt || new Date().toISOString()).split('T')[0],
                    publishedToStudent: true,
                    customRemarks: att.passed
                      ? 'Awarded for passing the proctored examination with verified distinction.'
                      : 'Awarded for active participation and completion of the examination.',
                    updatedAtMs: Date.now(),
                  });
                }
              }
              nextState.certificates = existingCertificates;
            }
          }

          // 3. Allow student to log ONLY their own proctoring violations (prevent IDOR overwrite)
          if (Array.isArray(incomingState.violations)) {
            const existingViolations: any[] = Array.isArray(nextState.violations)
              ? nextState.violations
              : [];
            const ownViolations = incomingState.violations
              .filter((v: any) => {
                if (!v || String(v?.studentId || '') !== verifiedId) return false;
                const vid = String(v?.id || '').trim();
                if (!vid || vid.length > 120) return false;
                const existingV = existingViolations.find(
                  (ev: any) => String(ev?.id || '') === vid
                );
                if (existingV && String(existingV?.studentId || '') !== verifiedId) {
                  return false;
                }
                return true;
              })
              .map((v: any) => ({
                ...v,
                id: sanitizeText(String(v.id), 120),
                studentId: verifiedId,
                studentName: canonicalStudent.name,
                studentRegId: canonicalStudent.studentId,
                type: sanitizeText(String(v?.type || 'Proctoring Alert'), 120),
                details: sanitizeText(String(v?.details || ''), 500),
              }));
            if (ownViolations.length > 0) {
              const deletedSet = new Set<string>(
                Array.isArray(nextState.deletedIds) ? nextState.deletedIds : []
              );
              nextState.violations = mergeArrayById(
                nextState.violations || [],
                ownViolations,
                deletedSet
              );
            }
          }

          // 4. Allow student to submit NEW pending retake requests for finished/terminated exams
          // (Students can NEVER self-approve, modify existing requests, or bypass reason validation.)
          if (Array.isArray(incomingState.retakeRequests)) {
            const canonicalAttempts: any[] = Array.isArray(nextState.attempts)
              ? nextState.attempts
              : [];
            const canonicalExams: any[] = Array.isArray(nextState.exams)
              ? nextState.exams
              : [];
            const canonicalSubjects: any[] = Array.isArray(nextState.subjects)
              ? nextState.subjects
              : [];
            const canonicalStudents: any[] = Array.isArray(nextState.students)
              ? nextState.students
              : [];
            const deletedSet = new Set<string>(
              Array.isArray(nextState.deletedIds) ? nextState.deletedIds : []
            );
            const reservedEntityIds = new Set<string>([
              ...canonicalAttempts.map((a: any) => String(a?.id || '')),
              ...canonicalExams.map((e: any) => String(e?.id || '')),
              ...canonicalStudents.map((s: any) => String(s?.id || '')),
              ...canonicalSubjects.map((s: any) => String(s?.id || '')),
            ]);
            const maxViolationsAllowed =
              Number(nextState?.settings?.maxViolationsAllowed) || 3;

            for (const reqItem of incomingState.retakeRequests) {
              if (!reqItem || String(reqItem?.studentId || '') !== verifiedId) continue;
              const reqId = sanitizeText(String(reqItem?.id || ''), 120).trim();
              const examId = String(reqItem?.examId || '').trim();
              if (!reqId || !examId || !/^[a-zA-Z0-9_-]{4,120}$/.test(reqId)) continue;
              if (deletedSet.has(reqId) || reservedEntityIds.has(reqId)) continue;

              // Never allow student to overwrite an existing retake request record
              if (latestRetakeRequests.some((r: any) => String(r?.id || '') === reqId)) {
                continue;
              }

              const reason = sanitizeText(String(reqItem?.reason || ''), 600).trim();
              if (reason.length < 10) continue;

              const canonicalExam = canonicalExams.find(
                (e: any) => String(e?.id || '') === examId
              );
              if (!canonicalExam) continue;

              const studentExamAttempts = canonicalAttempts.filter(
                (a: any) =>
                  String(a?.studentId || '') === verifiedId &&
                  String(a?.examId || '') === examId
              );
              const hasInProgress = studentExamAttempts.some(
                (a: any) => a?.status === 'in-progress'
              );
              const finishedAttempts = studentExamAttempts
                .filter((a: any) => a?.status !== 'in-progress')
                .sort(
                  (a: any, b: any) =>
                    new Date(b.submittedAt || b.startedAt || 0).getTime() -
                    new Date(a.submittedAt || a.startedAt || 0).getTime()
                );
              if (hasInProgress || finishedAttempts.length === 0) continue;

              // Do not create duplicate pending or already-approved retake requests
              const hasActiveRequest = latestRetakeRequests.some(
                (r: any) =>
                  String(r?.studentId || '') === verifiedId &&
                  String(r?.examId || '') === examId &&
                  (r?.status === 'pending' ||
                    (r?.status === 'approved' && !r?.retakeAttemptId))
              );
              if (hasActiveRequest) continue;

              const latestFinished = finishedAttempts[0];
              const wasTerminated = Boolean(
                latestFinished?.terminatedByProctoring ||
                  Number(latestFinished?.violationCount || 0) >= maxViolationsAllowed
              );
              const subject = canonicalSubjects.find(
                (s: any) => String(s?.id || '') === String(canonicalExam.subjectId || '')
              );
              const nowIso = new Date().toISOString();

              latestRetakeRequests.unshift({
                id: reqId,
                studentId: verifiedId,
                studentName: canonicalStudent.name,
                studentRegId: canonicalStudent.studentId,
                studentEmail: canonicalStudent.email,
                section: normalizeServerSection(canonicalStudent.section),
                examId,
                examTitle: canonicalExam.title || latestFinished.examTitle || 'Examination',
                subjectName:
                  subject?.name || latestFinished.subjectName || 'AI & Data Science',
                previousAttemptId: latestFinished.id,
                previousAttemptStatus: wasTerminated ? 'terminated' : 'completed',
                previousScorePercentage: Number(latestFinished.percentage || 0),
                previousViolationCount: Number(latestFinished.violationCount || 0),
                reason,
                source: 'student-request',
                status: 'pending',
                requestedAt: nowIso,
                updatedAtMs: Date.now(),
              });
            }
          }

          nextState.retakeRequests = latestRetakeRequests;

          // Update in-memory store immediately and coalesce disk writes asynchronously (~1s window)
          saveServerState({ updatedAt: Date.now(), state: nextState }, true, {
            deferDiskFlush: true,
          });
        }

        const refreshedStudent =
          findCanonicalStudent(
            memoryStore.state?.students,
            verifiedStudent.id,
            verifiedStudent.studentId
          ) || canonicalStudent;
        res.json(buildStudentStateView(memoryStore, refreshedStudent));
        return;
      }

      const anonFallbackLimit = unauthSyncLimiter.check(`sync:anon:${getClientIpKey(req)}`);
      if (!anonFallbackLimit.allowed) {
        res.setHeader('Retry-After', String(anonFallbackLimit.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many sync requests. Please pause briefly and try again.',
        });
        return;
      }

      res.status(401).json({
        ok: false,
        error: 'Authentication is required to synchronize platform state.',
      });
    } catch (err) {
      console.error('[ExamFlow] Sync error:', err);
      res.status(500).json({ ok: false, error: 'Failed to synchronize state.' });
    }
  });

  // Always return safe JSON for API parsing/body errors instead of HTML error pages or stack traces
  app.use(
    '/api',
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status = Number(err?.status || err?.statusCode || 500);
      const safeStatus = status >= 400 && status < 600 ? status : 500;
      if (safeStatus >= 500) {
        console.error('[ExamFlow] API error:', err);
      }
      res.status(safeStatus).json({
        ok: false,
        error:
          safeStatus >= 500
            ? 'An unexpected server error occurred. Please try again.'
            : safeStatus === 413
            ? 'Request payload is too large.'
            : 'Invalid API request.',
      });
    }
  );

  const distPath = path.join(__dirname, 'dist');
  const isTsxDev = process.execArgv.some((arg) => arg.includes('tsx'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (!isTsxDev && fs.existsSync(path.join(distPath, 'index.html')));

  if (isProd && fs.existsSync(path.join(distPath, 'index.html'))) {
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use('/assets', express.static(PUBLIC_ASSETS_DIR, { maxAge: '1h' }));
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('sw.js') ||
            path.basename(filePath).startsWith('workbox-') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate'
            );
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader(
              'Content-Type',
              'application/manifest+json; charset=utf-8'
            );
          }
        },
      })
    );
    app.use((_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[ExamFlow] Production mode started without dist/index.html. Serving API and health endpoints only.'
    );
    app.use((_req, res) => {
      res.status(503).send('Application build artifacts are unavailable.');
    });
  } else {
    // Allow browser disk-caching of Vite's content-hashed prebundled deps (?v=...) across page reloads
    app.use('/node_modules/.vite/deps', (req, res, next) => {
      if (req.query?.v) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const rawPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT) || 3000;
  const primaryPort =
    Number.isFinite(rawPort) &&
    rawPort > 0 &&
    (!Number.isFinite(nginxPort) || nginxPort <= 0 || rawPort !== nginxPort)
      ? rawPort
      : defaultAppPort;

  let activeServer: ReturnType<typeof app.listen> | null = null;
  const listenOnPort = (port: number, allowFallback: boolean) => {
    const server = app.listen(port, '0.0.0.0', () => {
      console.log(
        `ExamFlow server running on http://0.0.0.0:${port} (prod=${isProd})`
      );
    });
    activeServer = server;
    server.on('error', (err: NodeJS.ErrnoException) => {
      if (
        allowFallback &&
        err?.code === 'EADDRINUSE' &&
        port !== defaultAppPort
      ) {
        console.warn(
          `[ExamFlow] Port ${port} already in use; falling back to port ${defaultAppPort}.`
        );
        listenOnPort(defaultAppPort, false);
        return;
      }
      console.error(`[ExamFlow] Failed to bind port ${port}:`, err);
      process.exit(1);
    });
  };
  listenOnPort(primaryPort, true);

  const handleGracefulShutdown = () => {
    flushServerStateToDiskSync();
    if (activeServer) {
      activeServer.close(() => process.exit(0));
    } else {
      process.exit(0);
    }
  };
  process.once('SIGTERM', handleGracefulShutdown);
  process.once('SIGINT', handleGracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
