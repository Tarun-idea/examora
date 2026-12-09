import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStudentBulkImportText,
  SAMPLE_STUDENT_IMPORT_CSV,
} from './studentImport.ts';

test('parseStudentBulkImportText parses sample CSV with custom and blank Password column', () => {
  const rows = parseStudentBulkImportText(SAMPLE_STUDENT_IMPORT_CSV);
  assert.equal(rows.length, 2);

  assert.equal(rows[0].studentId, '2025PECAI101');
  assert.equal(rows[0].name, 'Aarav Sharma');
  assert.equal(rows[0].email, 'aarav.sharma@student.edu');
  assert.equal(rows[0].department, 'AI & Data Science');
  assert.equal(rows[0].year, 'Year 2');
  assert.equal(rows[0].section, 'A');
  assert.equal(rows[0].password, 'Aarav@2026');
  assert.equal(rows[0].hasCustomPassword, true);

  assert.equal(rows[1].studentId, '2025PECAI102');
  assert.equal(rows[1].name, 'Priya Nair');
  assert.equal(rows[1].password, undefined);
  assert.equal(rows[1].hasCustomPassword, false);
});

test('parseStudentBulkImportText parses Google Sheets tab-separated rows with passwords', () => {
  const tsv = [
    'Student ID\tFull Name\tEmail\tDepartment\tYear\tSection\tPassword',
    '2025PECAI201\tKiran Rao\tkiran@student.edu\tAI & DS\tYear 3\tB\tPass#201',
    '2025PECAI202\tMeera Devi\tmeera@student.edu\tAI & DS\tYear 3\tC\t',
  ].join('\n');

  const rows = parseStudentBulkImportText(tsv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].studentId, '2025PECAI201');
  assert.equal(rows[0].section, 'B');
  assert.equal(rows[0].password, 'Pass#201');
  assert.equal(rows[0].hasCustomPassword, true);

  assert.equal(rows[1].studentId, '2025PECAI202');
  assert.equal(rows[1].section, 'C');
  assert.equal(rows[1].password, undefined);
  assert.equal(rows[1].hasCustomPassword, false);
});

test('parseStudentBulkImportText maps reordered columns when header row is present', () => {
  const csv = [
    'Reg No,Name,Password,Section',
    '2025PECAI301,Vikram S,Secret99,D',
    '2025PECAI302,Divya K,,E',
  ].join('\n');

  const rows = parseStudentBulkImportText(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].studentId, '2025PECAI301');
  assert.equal(rows[0].name, 'Vikram S');
  assert.equal(rows[0].password, 'Secret99');
  assert.equal(rows[0].section, 'D');

  assert.equal(rows[1].studentId, '2025PECAI302');
  assert.equal(rows[1].password, undefined);
  assert.equal(rows[1].section, 'E');
});

test('parseStudentBulkImportText handles headerless 6-column and 7-column CSV rows', () => {
  const csv = [
    'stu-10,Ananya,ananya@edu.in,"Computer Science, AI",Year 1,F,MyPass!1',
    'stu-11,Rohan,rohan@edu.in,CSE,Year 1,F',
  ].join('\n');

  const rows = parseStudentBulkImportText(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].studentId, 'STU-10');
  assert.equal(rows[0].department, 'Computer Science, AI');
  assert.equal(rows[0].password, 'MyPass!1');
  assert.equal(rows[1].studentId, 'STU-11');
  assert.equal(rows[1].password, undefined);
});
