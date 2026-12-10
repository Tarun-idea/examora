import {
  SECTION_OPTIONS,
  normalizeSection,
  type Subject,
} from '../services/examStore.ts';
import { parseDelimitedRow } from './studentImport.ts';

export interface ParsedBulkFacultyRow {
  rowNumber: number;
  staffId: string;
  name: string;
  email: string;
  password?: string;
  department: string;
  designation: string;
  assignedSubjectIds: string[];
  resolvedSubjectCodes: string[];
  assignedSections: string[];
  hasCustomPassword: boolean;
}

export interface FacultyCsvRowError {
  rowNumber: number;
  staffId?: string;
  name?: string;
  message: string;
}

export interface FacultyCsvParseResult {
  validRows: ParsedBulkFacultyRow[];
  errors: FacultyCsvRowError[];
  totalRows: number;
}

export const SAMPLE_FACULTY_IMPORT_CSV = [
  'Staff ID,Full Name,Email,Password,Department,Designation,Subject Codes,Sections',
  'FAC-AI-101,Dr. Kavitha Sundaram,kavitha.s@panimalar.ac.in,Faculty@2026,AI & Data Science,Associate Professor,AD3491;AD3411,A;B;C',
  'FAC-AI-102,Prof. Karthik Rajan,karthik.r@panimalar.ac.in,,AI & Data Science,Assistant Professor,CS3391,D-F',
].join('\n');

export function buildSampleFacultyCsv(subjects: Subject[]): string {
  const activeSubs = subjects.filter((s) => s.status !== 'Inactive');
  const firstCode = activeSubs[0]?.code || 'AD3491';
  const secondCode = activeSubs[1]?.code || firstCode;
  const thirdCode = activeSubs[2]?.code || firstCode;
  return [
    'Staff ID,Full Name,Email,Password,Department,Designation,Subject Codes,Sections',
    `FAC-AI-101,Dr. Kavitha Sundaram,kavitha.s@panimalar.ac.in,Faculty@2026,AI & Data Science,Associate Professor,${firstCode};${secondCode},A;B;C`,
    `FAC-AI-102,Prof. Karthik Rajan,karthik.r@panimalar.ac.in,,AI & Data Science,Assistant Professor,${thirdCode},D-F`,
  ].join('\n');
}

type FacultyColumnKey =
  | 'staffId'
  | 'name'
  | 'email'
  | 'password'
  | 'department'
  | 'designation'
  | 'subjects'
  | 'sections';

function detectFacultyHeaderColumn(cell: string): FacultyColumnKey | null {
  const norm = cell
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;
  if (
    norm === 'id' ||
    norm === 'staff id' ||
    norm === 'staffid' ||
    norm === 'faculty id' ||
    norm === 'employee id' ||
    norm === 'emp id'
  ) {
    return 'staffId';
  }
  if (norm === 'name' || norm === 'full name' || norm === 'faculty name') {
    return 'name';
  }
  if (norm.includes('email') || norm === 'mail' || norm === 'e mail') {
    return 'email';
  }
  if (
    norm.includes('password') ||
    norm === 'pass' ||
    norm === 'pwd' ||
    norm === 'passcode'
  ) {
    return 'password';
  }
  if (norm.includes('department') || norm === 'dept' || norm === 'branch') {
    return 'department';
  }
  if (
    norm.includes('designation') ||
    norm === 'title' ||
    norm === 'position' ||
    norm === 'rank'
  ) {
    return 'designation';
  }
  if (
    norm.includes('subject') ||
    norm.includes('course') ||
    norm === 'codes'
  ) {
    return 'subjects';
  }
  if (
    norm.includes('section') ||
    norm.includes('cohort') ||
    norm === 'sec'
  ) {
    return 'sections';
  }
  return null;
}

const VALID_SECTION_SET = new Set<string>(SECTION_OPTIONS);

function parseSectionTokens(raw: string): { sections: string[]; invalidTokens: string[] } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { sections: [], invalidTokens: [] };

  const upper = trimmed.toUpperCase();
  if (upper === 'ALL' || upper === 'A-L' || upper === 'A TO L') {
    return { sections: [...SECTION_OPTIONS], invalidTokens: [] };
  }

  const tokens = trimmed
    .split(/[;|,/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const out: string[] = [];
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    const cleanToken = token.replace(/^section\s+/i, '').replace(/^sec\s+/i, '').trim().toUpperCase();
    if (!cleanToken) continue;

    if (cleanToken === 'ALL') {
      out.push(...SECTION_OPTIONS);
      continue;
    }

    const rangeMatch = cleanToken.match(/^([A-L])\s*[-–]\s*([A-L])$/);
    if (rangeMatch) {
      const startIdx = SECTION_OPTIONS.indexOf(rangeMatch[1] as (typeof SECTION_OPTIONS)[number]);
      const endIdx = SECTION_OPTIONS.indexOf(rangeMatch[2] as (typeof SECTION_OPTIONS)[number]);
      if (startIdx >= 0 && endIdx >= startIdx) {
        for (let i = startIdx; i <= endIdx; i++) {
          out.push(SECTION_OPTIONS[i]);
        }
        continue;
      }
    }

    if (/^[A-L]$/.test(cleanToken)) {
      out.push(normalizeSection(cleanToken));
    } else if (/^SECTION\s+[A-L]$/.test(cleanToken)) {
      out.push(normalizeSection(cleanToken));
    } else {
      invalidTokens.push(token);
    }
  }

  const deduped = Array.from(new Set(out)).filter((s) => VALID_SECTION_SET.has(s));
  deduped.sort((a, b) => SECTION_OPTIONS.indexOf(a as (typeof SECTION_OPTIONS)[number]) - SECTION_OPTIONS.indexOf(b as (typeof SECTION_OPTIONS)[number]));
  return { sections: deduped, invalidTokens };
}

function parseSubjectTokens(
  raw: string,
  subjects: Subject[]
): { subjectIds: string[]; subjectCodes: string[]; unknownTokens: string[] } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { subjectIds: [], subjectCodes: [], unknownTokens: [] };

  if (trimmed.toUpperCase() === 'ALL') {
    const active = subjects.filter((s) => s.status !== 'Inactive');
    return {
      subjectIds: active.map((s) => s.id),
      subjectCodes: active.map((s) => s.code),
      unknownTokens: [],
    };
  }

  const tokens = trimmed
    .split(/[;|,/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const byKey = new Map<string, Subject>();
  for (const sub of subjects) {
    if (sub.id) byKey.set(sub.id.trim().toLowerCase(), sub);
    if (sub.code) byKey.set(sub.code.trim().toLowerCase(), sub);
    if (sub.name) byKey.set(sub.name.trim().toLowerCase(), sub);
  }

  const ids: string[] = [];
  const codes: string[] = [];
  const unknownTokens: string[] = [];
  const seenIds = new Set<string>();

  for (const token of tokens) {
    const match = byKey.get(token.toLowerCase());
    if (match) {
      if (!seenIds.has(match.id)) {
        seenIds.add(match.id);
        ids.push(match.id);
        codes.push(match.code);
      }
    } else {
      unknownTokens.push(token);
    }
  }

  return { subjectIds: ids, subjectCodes: codes, unknownTokens };
}

export function parseFacultyCsvText(
  rawText: string,
  subjects: Subject[]
): FacultyCsvParseResult {
  const lines = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { validRows: [], errors: [], totalRows: 0 };
  }

  const splitLine = (line: string): string[] => {
    const delimiter: ',' | '\t' = line.includes('\t') ? '\t' : ',';
    return parseDelimitedRow(line, delimiter);
  };

  const firstParts = splitLine(lines[0]);
  const detectedHeaders = firstParts.map((cell) => detectFacultyHeaderColumn(cell));
  const matchedHeaderCount = detectedHeaders.filter(Boolean).length;
  const hasHeaderRow =
    matchedHeaderCount >= 2 ||
    detectedHeaders[0] === 'staffId' ||
    detectedHeaders[1] === 'name';

  const colIndex: Record<FacultyColumnKey, number> = {
    staffId: 0,
    name: 1,
    email: 2,
    password: 3,
    department: 4,
    designation: 5,
    subjects: 6,
    sections: 7,
  };

  if (hasHeaderRow) {
    (Object.keys(colIndex) as FacultyColumnKey[]).forEach((k) => {
      colIndex[k] = -1;
    });
    detectedHeaders.forEach((key, idx) => {
      if (key && colIndex[key] === -1) {
        colIndex[key] = idx;
      }
    });
    if (colIndex.staffId === -1) colIndex.staffId = 0;
  }

  const dataLines = hasHeaderRow ? lines.slice(1) : lines;
  const validRows: ParsedBulkFacultyRow[] = [];
  const errors: FacultyCsvRowError[] = [];
  const seenStaffIds = new Set<string>();

  dataLines.forEach((line, idx) => {
    const rowNumber = hasHeaderRow ? idx + 2 : idx + 1;
    const parts = splitLine(line);
    if (parts.length === 0 || parts.every((c) => !c)) return;

    const getCell = (key: FacultyColumnKey): string => {
      const i = colIndex[key];
      if (i < 0 || i >= parts.length) return '';
      return (parts[i] || '').trim();
    };

    const staffId = getCell('staffId').toUpperCase();
    const name = getCell('name');
    const email = getCell('email').toLowerCase();
    const password = getCell('password');
    const department = getCell('department') || 'AI & Data Science';
    const designation = getCell('designation') || 'Assistant Professor';
    const rawSubjects = getCell('subjects');
    const rawSections = getCell('sections');

    const rowErrors: string[] = [];
    if (!staffId) {
      rowErrors.push('Missing Staff ID');
    } else if (seenStaffIds.has(staffId)) {
      rowErrors.push(`Duplicate Staff ID "${staffId}" in CSV`);
    }

    if (!name) {
      rowErrors.push('Missing Full Name');
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      rowErrors.push('Invalid or missing Email address');
    }

    if (password && password.length < 4) {
      rowErrors.push('Password must be at least 4 characters (or leave blank to default to Staff ID)');
    }

    const parsedSubs = parseSubjectTokens(rawSubjects, subjects);
    if (parsedSubs.unknownTokens.length > 0) {
      rowErrors.push(`Unknown subject(s): ${parsedSubs.unknownTokens.join(', ')}`);
    }
    if (parsedSubs.subjectIds.length === 0) {
      rowErrors.push('At least one valid Subject Code is required');
    }

    const parsedSecs = parseSectionTokens(rawSections);
    if (parsedSecs.invalidTokens.length > 0) {
      rowErrors.push(`Invalid section(s): ${parsedSecs.invalidTokens.join(', ')}`);
    }
    if (parsedSecs.sections.length === 0) {
      rowErrors.push('At least one valid Section (A–L) is required');
    }

    if (rowErrors.length > 0) {
      errors.push({
        rowNumber,
        staffId: staffId || undefined,
        name: name || undefined,
        message: rowErrors.join(' · '),
      });
      return;
    }

    seenStaffIds.add(staffId);
    validRows.push({
      rowNumber,
      staffId,
      name,
      email,
      ...(password ? { password } : {}),
      department,
      designation,
      assignedSubjectIds: parsedSubs.subjectIds,
      resolvedSubjectCodes: parsedSubs.subjectCodes,
      assignedSections: parsedSecs.sections,
      hasCustomPassword: Boolean(password),
    });
  });

  return {
    validRows,
    errors,
    totalRows: validRows.length + errors.length,
  };
}
