import { normalizeSection } from '../services/examStore.ts';

export interface ParsedBulkStudentRow {
  studentId: string;
  name?: string;
  email?: string;
  department?: string;
  year?: string;
  section?: string;
  password?: string;
  hasCustomPassword: boolean;
}

export const SAMPLE_STUDENT_IMPORT_CSV = [
  'Student ID,Full Name,Email,Department,Year,Section,Password',
  '2025PECAI101,Aarav Sharma,aarav.sharma@student.edu,AI & Data Science,Year 2,A,Aarav@2026',
  '2025PECAI102,Priya Nair,priya.nair@student.edu,AI & Data Science,Year 2,A,',
].join('\n');

export function parseDelimitedRow(
  line: string,
  delimiter: ',' | '\t'
): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

type ColumnKey =
  | 'studentId'
  | 'name'
  | 'email'
  | 'department'
  | 'year'
  | 'section'
  | 'password';

function detectHeaderColumn(cell: string): ColumnKey | null {
  const norm = cell
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;
  if (
    norm === 'id' ||
    norm === 'student id' ||
    norm === 'studentid' ||
    norm.includes('reg') ||
    norm.includes('roll')
  ) {
    return 'studentId';
  }
  if (norm === 'name' || norm === 'full name' || norm === 'student name') {
    return 'name';
  }
  if (norm.includes('email') || norm === 'mail' || norm === 'e mail') {
    return 'email';
  }
  if (
    norm.includes('department') ||
    norm === 'dept' ||
    norm === 'branch' ||
    norm === 'program'
  ) {
    return 'department';
  }
  if (norm === 'year' || norm === 'academic year' || norm === 'yr') {
    return 'year';
  }
  if (norm === 'section' || norm === 'sec' || norm === 'cohort') {
    return 'section';
  }
  if (
    norm.includes('password') ||
    norm === 'pass' ||
    norm === 'pwd' ||
    norm === 'passcode' ||
    norm === 'pin'
  ) {
    return 'password';
  }
  return null;
}

export function parseStudentBulkImportText(rawText: string): ParsedBulkStudentRow[] {
  const lines = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const splitLine = (line: string): string[] => {
    const delimiter: ',' | '\t' = line.includes('\t') ? '\t' : ',';
    return parseDelimitedRow(line, delimiter);
  };

  const firstParts = splitLine(lines[0]);
  const detectedHeaders = firstParts.map((cell) => detectHeaderColumn(cell));
  const matchedHeaderCount = detectedHeaders.filter(Boolean).length;
  const hasHeaderRow =
    matchedHeaderCount >= 2 ||
    detectedHeaders[0] === 'studentId' ||
    detectedHeaders[1] === 'name';

  const colIndex: Record<ColumnKey, number> = {
    studentId: 0,
    name: 1,
    email: 2,
    department: 3,
    year: 4,
    section: 5,
    password: 6,
  };

  if (hasHeaderRow) {
    // Reset to -1 for columns not explicitly present when a custom header row is provided
    colIndex.studentId = -1;
    colIndex.name = -1;
    colIndex.email = -1;
    colIndex.department = -1;
    colIndex.year = -1;
    colIndex.section = -1;
    colIndex.password = -1;
    detectedHeaders.forEach((key, idx) => {
      if (key && colIndex[key] === -1) {
        colIndex[key] = idx;
      }
    });
    if (colIndex.studentId === -1) {
      colIndex.studentId = 0;
    }
  }

  const dataLines = hasHeaderRow ? lines.slice(1) : lines;
  const byStudentId = new Map<string, ParsedBulkStudentRow>();

  for (const line of dataLines) {
    const parts = splitLine(line);
    if (parts.length === 0) continue;

    const getCell = (key: ColumnKey): string => {
      const idx = colIndex[key];
      if (idx < 0 || idx >= parts.length) return '';
      return (parts[idx] || '').trim();
    };

    const rawId = getCell('studentId');
    const rawName = getCell('name');
    if (!rawId && !rawName) continue;

    const studentId = (
      rawId || `STU-2026-${Math.floor(100 + Math.random() * 900)}`
    ).toUpperCase();
    const rawEmail = getCell('email');
    const rawDept = getCell('department');
    const rawYear = getCell('year');
    const rawSec = getCell('section');
    const rawPass = getCell('password');

    byStudentId.set(studentId.toLowerCase(), {
      studentId,
      ...(rawName ? { name: rawName } : {}),
      ...(rawEmail ? { email: rawEmail } : {}),
      ...(rawDept ? { department: rawDept } : {}),
      ...(rawYear ? { year: rawYear } : {}),
      ...(rawSec ? { section: normalizeSection(rawSec) } : {}),
      ...(rawPass ? { password: rawPass } : {}),
      hasCustomPassword: Boolean(rawPass),
    });
  }

  return Array.from(byStudentId.values());
}
