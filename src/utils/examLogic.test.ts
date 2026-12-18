import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDeterministicQuestionOrder,
  calculateRemainingSeconds,
  formatCountdownTimer,
  evaluateProgrammingSubmission,
  classifyViolationRisk,
  mergeStudentListsCrossDevice,
  verifyCrossDeviceStudentLogin,
  mergeAuthoritativeAdminState,
} from './examLogic.ts';
import {
  createHardCProgramsDrafts,
  createMediumCProgramsDrafts,
  formatQuestionPromptForDisplay,
  isCleanReadableText,
  sanitizeExtractedText,
  parseQuestionsFromText,
  parseQuestionsFromCsv,
} from './questionPaperParser.ts';

test('getDeterministicQuestionOrder returns same order on repeated calls (refresh safe) and differs across students', () => {
  const qIds = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
  const orderA1 = getDeterministicQuestionOrder(qIds, 'student-1', 'exam-101');
  const orderA2 = getDeterministicQuestionOrder(qIds, 'student-1', 'exam-101');
  const orderB = getDeterministicQuestionOrder(qIds, 'student-2', 'exam-101');

  assert.deepEqual(orderA1, orderA2);
  assert.equal(orderA1.length, qIds.length);
  assert.deepEqual([...orderA1].sort(), [...qIds].sort());
  assert.notDeepEqual(orderA1, orderB);
});

test('calculateRemainingSeconds respects exam duration and caps late joiners at scheduled deadline', () => {
  const startIso = '2026-11-05T10:00:00.000Z';
  const startMs = new Date(startIso).getTime();
  // 90 mins exam, 30 mins elapsed -> 60 mins (3600s) left
  const remNormal = calculateRemainingSeconds(
    startIso,
    90,
    startMs + 30 * 60 * 1000
  );
  assert.equal(remNormal, 3600);

  // Late student starts at 10:40, but hard exam window ends at 11:30 (only 50 mins left instead of 90)
  const lateStartIso = '2026-11-05T10:40:00.000Z';
  const deadlineIso = '2026-11-05T11:30:00.000Z';
  const remLate = calculateRemainingSeconds(
    lateStartIso,
    90,
    new Date(lateStartIso).getTime(),
    deadlineIso
  );
  assert.equal(remLate, 50 * 60);
});

test('formatCountdownTimer formats seconds into HH:MM:SS', () => {
  assert.equal(formatCountdownTimer(5075), '01:24:35');
  assert.equal(formatCountdownTimer(0), '00:00:00');
});

test('evaluateProgrammingSubmission executes Python and JS against sample & hidden test cases', () => {
  const testCases = [
    { id: 'tc1', input: '10 20', expectedOutput: '30', isHidden: false },
    { id: 'tc2', input: '100 250', expectedOutput: '350', isHidden: true },
  ];

  const pyRes = evaluateProgrammingSubmission(
    'a, b = map(int, input().split())\nprint(a + b)',
    'python',
    testCases,
    20
  );
  assert.equal(pyRes.awardedMarks, 20);
  assert.equal(pyRes.results.every((r) => r.passed), true);

  const jsRes = evaluateProgrammingSubmission(
    'const [a, b] = input.trim().split(/\\s+/).map(Number); console.log(a + b);',
    'javascript',
    testCases,
    20
  );
  assert.equal(jsRes.awardedMarks, 20);

  const cRes = evaluateProgrammingSubmission(
    '#include <stdio.h>\nint main() { int a, b; scanf("%d %d", &a, &b); printf("%d\\n", a + b); return 0; }',
    'c',
    testCases,
    20
  );
  assert.equal(cRes.awardedMarks, 20);

  const cppRes = evaluateProgrammingSubmission(
    '#include <iostream>\nusing namespace std;\nint main() { int a, b; cin >> a >> b; cout << a + b; return 0; }',
    'cpp',
    testCases,
    20
  );
  assert.equal(cppRes.awardedMarks, 20);

  const javaRes = evaluateProgrammingSubmission(
    'import java.util.*; public class Main { public static void main(String[] args) { Scanner s = new Scanner(System.in); System.out.println(s.nextInt() + s.nextInt()); } }',
    'java',
    testCases,
    20
  );
  assert.equal(javaRes.awardedMarks, 20);
});

test('classifyViolationRisk returns Low, Medium, High accurately', () => {
  assert.equal(classifyViolationRisk(1).label, 'Low (1x)');
  assert.equal(classifyViolationRisk(2).label, 'Medium (2x)');
  assert.equal(classifyViolationRisk(4).label, 'High (4x)');
});

test('mergeStudentListsCrossDevice merges Admin-registered students across devices and respects deletions', () => {
  const deviceAStudents = [
    {
      id: 'stu-2025pecai',
      studentId: '2025PECAI',
      name: 'Student 2025PECAI',
      email: '2025pecai@student.edu',
      password: '123',
      status: 'Active' as const,
      updatedAtMs: 1000,
    },
    {
      id: 'stu-new',
      studentId: '2025PECAI02',
      name: 'Arun Kumar',
      email: 'arun@student.edu',
      password: '123',
      status: 'Active' as const,
      updatedAtMs: 2000,
    },
  ];
  const deviceBStudents: typeof deviceAStudents = [];

  const merged = mergeStudentListsCrossDevice(deviceBStudents, deviceAStudents, []);
  assert.equal(merged.length, 2);

  // Student 2025pecai can login with their assigned password; blank or wrong password must be rejected
  const loginWithAssigned = verifyCrossDeviceStudentLogin('2025pecai', '123', merged);
  assert.equal(loginWithAssigned.success, true);
  assert.equal(loginWithAssigned.student?.studentId, '2025PECAI');

  const blankPasswordRejected = verifyCrossDeviceStudentLogin('2025pecai', '', merged);
  assert.equal(blankPasswordRejected.success, false);

  const wrongPasswordRejected = verifyCrossDeviceStudentLogin('2025pecai02', 'wrong-pass', merged);
  assert.equal(wrongPasswordRejected.success, false);

  // Unregistered student ID is rejected
  const unregistered = verifyCrossDeviceStudentLogin('unknown999', '123', merged);
  assert.equal(unregistered.success, false);
});

test('mergeAuthoritativeAdminState keeps Admin data permanent across devices and prevents student or fresh-device overwrites', () => {
  const permanentAdminState = {
    students: [
      {
        id: 'stu-2025pecai',
        studentId: '2025PECAI',
        name: 'Student 2025PECAI',
        email: '2025pecai@student.edu',
        password: '123',
        status: 'Active' as const,
        updatedAtMs: 5000,
      },
    ],
    subjects: [{ id: 'sub-101', code: 'CS101', name: 'C Programming' }],
    exams: [{ id: 'exam-101', title: 'Midterm Assessment' }],
    questions: [{ id: 'q-101', examId: 'exam-101', text: 'Print Hello World' }],
    deletedIds: ['stu-removed'],
    adminUpdatedAt: 5000,
  };

  // 1. A student device syncing must NEVER alter Admin students, subjects, exams, or questions
  const afterStudentSync = mergeAuthoritativeAdminState(
    permanentAdminState,
    {
      students: [],
      subjects: [],
      exams: [],
      questions: [],
      deletedIds: [],
      adminUpdatedAt: 99999,
    },
    'student'
  );
  assert.equal(afterStudentSync.students.length, 1);
  assert.equal(afterStudentSync.subjects.length, 1);
  assert.equal(afterStudentSync.exams.length, 1);
  assert.equal(afterStudentSync.questions.length, 1);

  // 2. A fresh uninitialized browser booting with adminUpdatedAt: 0 must NEVER overwrite saved Admin state
  const afterFreshDeviceBoot = mergeAuthoritativeAdminState(
    permanentAdminState,
    {
      students: [],
      subjects: [],
      exams: [],
      questions: [],
      adminUpdatedAt: 0,
    },
    'admin'
  );
  assert.equal(afterFreshDeviceBoot.subjects.length, 1);
  assert.equal(afterFreshDeviceBoot.exams.length, 1);

  // 3. Only an explicit newer Admin modification (adminUpdatedAt > 5000) updates the permanent Admin state
  const afterAdminAddStudent = mergeAuthoritativeAdminState(
    permanentAdminState,
    {
      students: [
        ...permanentAdminState.students,
        {
          id: 'stu-2025pecai99',
          studentId: '2025PECAI99',
          name: 'New Student 99',
          email: 'stu99@student.edu',
          password: '123',
          status: 'Active' as const,
          updatedAtMs: 6000,
        },
      ],
      adminUpdatedAt: 6000,
    },
    'admin'
  );
  assert.equal(afterAdminAddStudent.students.length, 2);
  assert.equal(afterAdminAddStudent.adminUpdatedAt, 6000);
});

test('UI_THEME_TEMPLATES supports dual Amethyst Dark and Crisp Ivory Light themes with system-auto default', async () => {
  const {
    UI_THEME_TEMPLATES,
    resolveUiTheme,
    DEFAULT_UI_THEME,
    DEFAULT_THEME_PREFERENCE,
    normalizeThemePreference,
    resolveThemeMode,
  } = await import('./uiThemes.ts');

  assert.equal(UI_THEME_TEMPLATES.length, 2);
  assert.equal(DEFAULT_THEME_PREFERENCE, 'system');

  const darkTheme = resolveUiTheme('amethyst-cobalt');
  assert.equal(darkTheme.id, 'amethyst-cobalt');
  assert.equal(darkTheme.isLight, false);

  const lightTheme = resolveUiTheme('amethyst-ivory');
  assert.equal(lightTheme.id, 'amethyst-ivory');
  assert.equal(lightTheme.isLight, true);

  const legacyLight = resolveUiTheme('light');
  assert.equal(legacyLight.id, 'amethyst-ivory');
  assert.equal(legacyLight.isLight, true);

  const fallback = resolveUiTheme('any-other-theme');
  assert.equal(fallback.id, DEFAULT_UI_THEME);
  assert.equal(fallback.isLight, false);

  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference('unknown'), 'system');

  assert.equal(resolveThemeMode('light'), 'light');
  assert.equal(resolveThemeMode('dark'), 'dark');
  assert.equal(resolveThemeMode('system'), 'dark');
});

test('evaluateProgrammingSubmission executes all 3 C programs from Hard_C-programs PDF accurately', () => {
  // 1. Move All Zeros to the End
  const moveZerosCode = `#include <stdio.h>
int main() {
  int n, a[100], i, j = 0;
  scanf("%d", &n);
  for(i = 0; i < n; i++) scanf("%d", &a[i]);
  for(i = 0; i < n; i++) {
    if(a[i] != 0) a[j++] = a[i];
  }
  while(j < n) a[j++] = 0;
  for(i = 0; i < n; i++) printf("%d ", a[i]);
  return 0;
}`;
  const moveZerosRes = evaluateProgrammingSubmission(
    moveZerosCode,
    'c',
    [
      { id: 'tc-1', input: '6 0 1 0 3 12 0', expectedOutput: '1 3 12 0 0 0', isHidden: false },
      { id: 'tc-2', input: '5 / 1 2 3 4 5', expectedOutput: '1 2 3 4 5', isHidden: true },
      { id: 'tc-3', input: '5 / 0 0 1 2 3', expectedOutput: '1 2 3 0 0', isHidden: true },
      { id: 'tc-4', input: '4 / 0 0 0 0', expectedOutput: '0 0 0 0', isHidden: true },
    ],
    20
  );
  assert.equal(moveZerosRes.awardedMarks, 20);
  assert.equal(moveZerosRes.results.every((r) => r.passed), true);

  // 2. Check Whether Two Strings Are Anagrams
  const anagramCode = `#include <stdio.h>
#include <string.h>
int main() {
  char a[100], b[100];
  int count[26] = {0};
  int i;
  scanf("%99s", a);
  scanf("%99s", b);
  if(strlen(a) != strlen(b)) { printf("Not Anagram"); return 0; }
  for(i = 0; a[i] != '\\0'; i++) {
    count[a[i] - 'a']++;
    count[b[i] - 'a']--;
  }
  for(i = 0; i < 26; i++) {
    if(count[i] != 0) { printf("Not Anagram"); return 0; }
  }
  printf("Anagram");
  return 0;
}`;
  const anagramRes = evaluateProgrammingSubmission(
    anagramCode,
    'c',
    [
      { id: 'tc-1', input: 'listen Silent', expectedOutput: 'Anagram', isHidden: false },
      { id: 'tc-2', input: 'race / care', expectedOutput: 'Anagram', isHidden: true },
      { id: 'tc-3', input: 'hello / world', expectedOutput: 'Not Anagram', isHidden: true },
      { id: 'tc-4', input: 'abc / abcd', expectedOutput: 'Not Anagram', isHidden: true },
      { id: 'tc-5', input: 'aabb / bbaa', expectedOutput: 'Anagram', isHidden: true },
    ],
    20
  );
  assert.equal(anagramRes.awardedMarks, 20);
  assert.equal(anagramRes.results.every((r) => r.passed), true);

  // 3. Rotate an Array by K Positions
  const rotateCode = `#include <stdio.h>
int main() {
  int n, a[100], temp[100];
  int k, i;
  scanf("%d", &n);
  for(i = 0; i < n; i++) scanf("%d", &a[i]);
  scanf("%d", &k);
  k = k % n;
  for(i = 0; i < n; i++) temp[(i + k) % n] = a[i];
  for(i = 0; i < n; i++) printf("%d ", temp[i]);
  return 0;
}`;
  const rotateRes = evaluateProgrammingSubmission(
    rotateCode,
    'c',
    [
      { id: 'tc-1', input: '5 1 2 3 4 5 2', expectedOutput: '4 5 1 2 3', isHidden: false },
      { id: 'tc-2', input: '4 / 1 2 3 4 / 1', expectedOutput: '4 1 2 3', isHidden: true },
      { id: 'tc-3', input: '3 / 1 2 3 / 3', expectedOutput: '1 2 3', isHidden: true },
      { id: 'tc-4', input: '3 / 1 2 3 / 5', expectedOutput: '2 3 1', isHidden: true },
    ],
    20
  );
  assert.equal(rotateRes.awardedMarks, 20);
  assert.equal(rotateRes.results.every((r) => r.passed), true);
});

test('evaluateProgrammingSubmission executes all 12 C programs from medium_c_programs PDF (Set 1, Set 2, Set 3) accurately', () => {
  // Set 1 - 1. Find the Area of a Circle
  const circleCode = `#include <stdio.h>
int main() {
  float r, area;
  scanf("%f", &r);
  area = 3.14 * r * r;
  printf("Area = %.2f", area);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      circleCode,
      'c',
      [
        { id: 'tc-1', input: '5', expectedOutput: 'Area = 78.50', isHidden: false },
        { id: 'tc-2', input: '10', expectedOutput: 'Area = 314.00', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 1 - 2. Print Number Triangle
  const triangleCode = `#include <stdio.h>
int main() {
  int i, j;
  for(i = 1; i <= 5; i++) {
    for(j = 1; j <= i; j++)
      printf("%d ", j);
    printf("\\n");
  }
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      triangleCode,
      'c',
      [
        { id: 'tc-1', input: '-', expectedOutput: '1 / 1 2 / 1 2 3 / 1 2 3 4 / 1 2 3 4 5', isHidden: false },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 1 - a. Sum of Two Numbers
  const sumTwoCode = `#include <stdio.h>
int main() {
  int a,b;
  scanf("%d%d",&a,&b);
  printf("%d",a+b);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      sumTwoCode,
      'c',
      [
        { id: 'tc-1', input: '10 20', expectedOutput: '30', isHidden: false },
        { id: 'tc-2', input: '25 75', expectedOutput: '100', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 1 - b. Find the Last Digit
  const lastDigitCode = `#include <stdio.h>
int main() {
  int n;
  scanf("%d",&n);
  printf("%d",n%10);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      lastDigitCode,
      'c',
      [
        { id: 'tc-1', input: '1234', expectedOutput: '4', isHidden: false },
        { id: 'tc-2', input: '987', expectedOutput: '7', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 2 - 3. Check Even or Odd
  const evenOddCode = `#include <stdio.h>
int main() {
  int n;
  scanf("%d", &n);
  if(n % 2 == 0) printf("Even");
  else printf("Odd");
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      evenOddCode,
      'c',
      [
        { id: 'tc-1', input: '4', expectedOutput: 'Even', isHidden: false },
        { id: 'tc-2', input: '7', expectedOutput: 'Odd', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 2 - 4. Print Star Pattern
  const starCode = `#include <stdio.h>
int main() {
  int i,j;
  for(i=1;i<=3;i++) {
    for(j=1;j<=3;j++)
      printf("* ");
    printf("\\n");
  }
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      starCode,
      'c',
      [
        { id: 'tc-1', input: '-', expectedOutput: '* * * / * * * / * * *', isHidden: false },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 2 - c. Reverse a Number
  const reverseNumCode = `#include <stdio.h>
int main() {
  int n,rev=0;
  scanf("%d",&n);
  while(n>0) {
    rev=rev*10+n%10;
    n=n/10;
  }
  printf("%d",rev);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      reverseNumCode,
      'c',
      [
        { id: 'tc-1', input: '12345', expectedOutput: '54321', isHidden: false },
        { id: 'tc-2', input: '908', expectedOutput: '809', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 2 - d. Print Multiplication Table
  const multTableCode = `#include <stdio.h>
int main() {
  int n,i;
  scanf("%d",&n);
  for(i=1;i<=10;i++)
    printf("%d\\n",n*i);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      multTableCode,
      'c',
      [
        { id: 'tc-1', input: '5', expectedOutput: '5 10 15 20 25 30 35 40 45 50', isHidden: false },
        { id: 'tc-2', input: '2', expectedOutput: '2 4 6 8 10 12 14 16 18 20', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 3 - 5. Print Numbers from 1 to 10
  const oneToTenCode = `#include <stdio.h>
int main() {
  int i;
  for(i = 1; i <= 10; i++)
    printf("%d ", i);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      oneToTenCode,
      'c',
      [
        { id: 'tc-1', input: '-', expectedOutput: '1 2 3 4 5 6 7 8 9 10', isHidden: false },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 3 - 6. Find Sum of Array Elements
  const arraySumCode = `#include <stdio.h>
int main() {
  int a[5], i, sum = 0;
  for(i = 0; i < 5; i++) scanf("%d", &a[i]);
  for(i = 0; i < 5; i++) sum = sum + a[i];
  printf("Sum = %d", sum);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      arraySumCode,
      'c',
      [
        { id: 'tc-1', input: '10 20 30 40 50', expectedOutput: 'Sum = 150', isHidden: false },
        { id: 'tc-2', input: '1 2 3 4 5', expectedOutput: 'Sum = 15', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 3 - e. Find the Length of a String
  const strLenCode = `#include <stdio.h>
int main() {
  char str[100];
  int i=0;
  scanf("%99s",str);
  while(str[i]!='\\0')
    i++;
  printf("%d",i);
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      strLenCode,
      'c',
      [
        { id: 'tc-1', input: 'Hello', expectedOutput: '5', isHidden: false },
        { id: 'tc-2', input: 'Programming', expectedOutput: '11', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );

  // Set 3 - f. Print Fibonacci Series
  const fibSeriesCode = `#include <stdio.h>
int main() {
  int n,a=0,b=1,c,i;
  scanf("%d",&n);
  for(i=1;i<=n;i++) {
    printf("%d ",a);
    c=a+b;
    a=b;
    b=c;
  }
  return 0;
}`;
  assert.equal(
    evaluateProgrammingSubmission(
      fibSeriesCode,
      'c',
      [
        { id: 'tc-1', input: '6', expectedOutput: '0 1 1 2 3 5', isHidden: false },
        { id: 'tc-2', input: '5', expectedOutput: '0 1 1 2 3', isHidden: true },
      ],
      10
    ).awardedMarks,
    10
  );
});

test('questionPaperParser analyzes Input/Output formats, synthesizes test cases, and generates starter code skeletons (never solution code)', () => {
  const hardDrafts = createHardCProgramsDrafts();
  assert.equal(hardDrafts.length, 3);

  for (const q of hardDrafts) {
    assert.equal(q.type, 'programming');
    assert.equal(q.programmingLanguage, 'c');
    assert.ok(q.inputFormat.length > 10);
    assert.ok(q.outputFormat.length > 10);
    assert.ok(q.testCases.length >= 3);
    assert.ok(q.starterCode.includes('// TODO:'));
    // Starter code skeleton must NOT pass test cases on its own
    const starterEval = evaluateProgrammingSubmission(
      q.starterCode,
      q.programmingLanguage,
      q.testCases,
      q.marks
    );
    assert.equal(starterEval.awardedMarks, 0);
  }

  const mediumDrafts = createMediumCProgramsDrafts();
  assert.equal(mediumDrafts.length, 12);

  for (const q of mediumDrafts) {
    assert.equal(q.type, 'programming');
    assert.equal(q.programmingLanguage, 'c');
    assert.ok(q.inputFormat.length > 5);
    assert.ok(q.outputFormat.length > 5);
    assert.ok(q.testCases.length >= 1);
    assert.ok(q.starterCode.includes('// TODO:'));
    const starterEval = evaluateProgrammingSubmission(
      q.starterCode,
      q.programmingLanguage,
      q.testCases,
      q.marks
    );
    assert.equal(starterEval.awardedMarks, 0);
  }
});

test('mergeSharedPlatformState preserves Draft status on exams with questions and strips purged legacy IDs', async () => {
  const { mergeSharedPlatformState } = await import('../services/examStore.ts');
  const merged = mergeSharedPlatformState(
    {
      exams: [
        {
          id: 'exam-draft-1',
          title: 'Technical skill - 1',
          subjectId: 'sub-1',
          subjectName: 'C Programming',
          description: 'Draft exam hidden from students',
          scheduledDate: '2026-11-10',
          startTime: '10:00',
          durationMinutes: 90,
          totalMarks: 20,
          passingMarks: 10,
          instructions: 'Instructions',
          status: 'Draft',
          assignedStudentIds: [],
          assignedCohorts: ['A', 'L'],
          webcamProctoring: true,
          updatedAtMs: 1794085000000,
        },
      ],
      questions: [
        {
          id: 'q-valid-1',
          examId: 'exam-draft-1',
          subjectId: 'sub-1',
          type: 'mcq',
          text: 'Valid question for draft exam',
          marks: 20,
          difficulty: 'Medium',
          options: [
            { id: 'opt-a', label: 'A', text: '1' },
            { id: 'opt-b', label: 'B', text: '2' },
            { id: 'opt-c', label: 'C', text: '3' },
            { id: 'opt-d', label: 'D', text: '4' },
          ],
          correctOptionId: 'opt-a',
          updatedAtMs: 1794085000000,
        },
        {
          id: 'q-1793854326823-a32',
          examId: 'exam-draft-1',
          subjectId: 'sub-1',
          type: 'programming',
          text: 'Legacy broken question',
          marks: 15,
          difficulty: 'Hard',
          updatedAtMs: 1794085000000,
        },
      ],
    },
    {}
  );

  const draftExam = merged.exams.find((e) => e.id === 'exam-draft-1');
  assert.ok(draftExam);
  assert.equal(draftExam.status, 'Draft');
  assert.equal(merged.questions.some((q) => q.id === 'q-1793854326823-a32'), false);
  assert.equal(merged.questions.some((q) => q.id === 'q-valid-1'), true);
});

test('normalizeAndDedupeSections and mergeSharedPlatformState preserve cleared or individual student assignments without forcing Section A', async () => {
  const { normalizeAndDedupeSections, mergeSharedPlatformState } = await import(
    '../services/examStore.ts'
  );
  assert.deepEqual(normalizeAndDedupeSections([]), []);
  assert.deepEqual(normalizeAndDedupeSections(undefined), ['A']);

  const merged = mergeSharedPlatformState(
    {
      students: [
        {
          id: 'stu-a1',
          studentId: '2025PECA1',
          name: 'Student A1',
          email: 'a1@student.edu',
          department: 'AI & DS',
          year: 'Year 1',
          section: 'A',
          status: 'Active',
          createdAt: '2026-11-10',
          updatedAtMs: 1000,
        },
        {
          id: 'stu-a2',
          studentId: '2025PECA2',
          name: 'Student A2',
          email: 'a2@student.edu',
          department: 'AI & DS',
          year: 'Year 1',
          section: 'A',
          status: 'Active',
          createdAt: '2026-11-10',
          updatedAtMs: 1000,
        },
      ],
      exams: [
        {
          id: 'exam-custom-assign',
          title: 'Custom Matrix Exam',
          subjectId: 'sub-1',
          subjectName: 'C Programming',
          description: 'Only stu-a1 is assigned',
          scheduledDate: '2026-11-10',
          startTime: '10:00',
          durationMinutes: 60,
          totalMarks: 50,
          passingMarks: 25,
          instructions: 'Instructions',
          status: 'Published',
          assignedStudentIds: ['stu-a1'],
          assignedCohorts: [],
          webcamProctoring: true,
          updatedAtMs: 2000,
        },
      ],
    },
    {}
  );

  const customExam = merged.exams.find((e) => e.id === 'exam-custom-assign');
  assert.ok(customExam);
  assert.deepEqual(customExam.assignedCohorts, []);
  assert.deepEqual(customExam.assignedStudentIds, ['stu-a1']);
});

test('formatQuestionPromptForDisplay preserves user-typed multi-line code as-is and formats flattened single-line C code into multi-line structure', () => {
  // 1. User-typed multi-line MCQ with C code in Question Box
  const userTypedMultiLine = `What will be the output of the following C code?

#include <stdio.h>
int main() {
    int y = 10000;
    int y = 34;
    printf("Hello World! %d\\n", y);
    return 0;
}`;
  assert.equal(formatQuestionPromptForDisplay(userTypedMultiLine), userTypedMultiLine);

  // 2. Flattened single-line C code from legacy or single-line PDF extraction
  const flattenedSingleLine =
    'What will be the output of the following C code? #include <stdio.h> int main() { int y = 10000; int y = 34; printf("Hello World! %d\\n", y); return 0; }';
  const formatted = formatQuestionPromptForDisplay(flattenedSingleLine);
  assert.ok(formatted.includes('What will be the output of the following C code?\n\n#include <stdio.h>\nint main() {'));
  assert.ok(formatted.includes('    int y = 10000;\n    int y = 34;\n    printf("Hello World! %d\\n", y);\n    return 0;\n}'));
});

test('parseQuestionsFromText and parseQuestionsFromCsv accurately parse MCQs containing multi-line C code and options', () => {
  const sampleMcqWithCodeText = `
Q1. [MCQ] [10 Marks] [Difficulty: Easy] What will be the output of the following C code?
#include <stdio.h>
int main() {
    int y = 10000;
    int y = 34;
    printf("Hello World! %d\\n", y);
    return 0;
}
A) Compile time error
B) Hello World! 34
C) Hello World! 1000
D) Hello World! followed by a junk value
Answer: A
Explanation: Redefinition of variable y in the same scope causes a compile time error.
`;

  const parsedFromText = parseQuestionsFromText(sampleMcqWithCodeText);
  assert.equal(parsedFromText.length, 1);
  assert.equal(parsedFromText[0].type, 'mcq');
  assert.equal(parsedFromText[0].optA, 'Compile time error');
  assert.equal(parsedFromText[0].optB, 'Hello World! 34');
  assert.equal(parsedFromText[0].optC, 'Hello World! 1000');
  assert.equal(parsedFromText[0].optD, 'Hello World! followed by a junk value');
  assert.equal(parsedFromText[0].correctOpt, 'opt-a');
  assert.ok(parsedFromText[0].text.includes('#include <stdio.h>\nint main() {'));
  assert.ok(parsedFromText[0].text.includes('    int y = 10000;'));

  // Multi-line quoted CSV cell containing C code
  const csvWithMultiLineCode = `Type,Marks,Difficulty,QuestionText,OptionA,OptionB,OptionC,OptionD,CorrectOption,ExplanationOrRubric
mcq,10,Easy,"What will be the output of the following C code?
#include <stdio.h>
int main() {
    int y = 10000;
    int y = 34;
    printf(""Hello World! %d\\n"", y);
    return 0;
}",Compile time error,Hello World! 34,Hello World! 1000,Hello World! followed by a junk value,A,Variable y is redefined`;

  const parsedFromCsv = parseQuestionsFromCsv(csvWithMultiLineCode);
  assert.equal(parsedFromCsv.length, 1);
  assert.equal(parsedFromCsv[0].type, 'mcq');
  assert.equal(parsedFromCsv[0].optA, 'Compile time error');
  assert.equal(parsedFromCsv[0].correctOpt, 'opt-a');
  assert.ok(parsedFromCsv[0].text.includes('#include <stdio.h>\nint main() {'));
});

test('sortStudentsBySectionAndName and mergeSharedPlatformState automatically place students in Section-wise (A→L) and Name-wise (A→Z) order by default', async () => {
  const { sortStudentsBySectionAndName, mergeSharedPlatformState } = await import(
    '../services/examStore.ts'
  );

  const unsorted = [
    { id: 's1', studentId: '2025C02', name: 'Zara Khan', section: 'C' },
    { id: 's2', studentId: '2025A03', name: 'Meera Nair', section: 'A' },
    { id: 's3', studentId: '2025B01', name: 'Karthik Raj', section: 'B' },
    { id: 's4', studentId: '2025A01', name: 'Arun Kumar', section: 'Section A' },
    { id: 's5', studentId: '2025A02', name: 'Arun Kumar', section: 'a' },
    { id: 's6', studentId: '2025C01', name: 'Bala Murugan', section: 'C' },
    { id: 's7', studentId: '2025B02', name: 'Ananya Sharma', section: 'B' },
  ];

  const sorted = sortStudentsBySectionAndName(unsorted);
  assert.deepEqual(
    sorted.map((s) => `${s.studentId}:${s.name}`),
    [
      '2025A01:Arun Kumar',
      '2025A02:Arun Kumar',
      '2025A03:Meera Nair',
      '2025B02:Ananya Sharma',
      '2025B01:Karthik Raj',
      '2025C01:Bala Murugan',
      '2025C02:Zara Khan',
    ]
  );

  // Verify mergeSharedPlatformState automatically places a newly added student into their exact Section + Name slot
  const merged = mergeSharedPlatformState(
    {
      students: [
        {
          id: 'stu-c1',
          studentId: '2025C10',
          name: 'Vikram',
          email: 'vikram@student.edu',
          department: 'CSE',
          year: 'Year 1',
          section: 'C',
          status: 'Active',
          createdAt: '2026-11-10',
          updatedAtMs: 1000,
        },
        {
          id: 'stu-a2',
          studentId: '2025A20',
          name: 'Divya',
          email: 'divya@student.edu',
          department: 'CSE',
          year: 'Year 1',
          section: 'A',
          status: 'Active',
          createdAt: '2026-11-10',
          updatedAtMs: 1000,
        },
      ],
    },
    {
      students: [
        {
          id: 'stu-a1',
          studentId: '2025A05',
          name: 'Aarav',
          email: 'aarav@student.edu',
          department: 'CSE',
          year: 'Year 1',
          section: 'A',
          status: 'Active',
          createdAt: '2026-11-11',
          updatedAtMs: 2000,
        },
        {
          id: 'stu-b1',
          studentId: '2025B01',
          name: 'Bhavna',
          email: 'bhavna@student.edu',
          department: 'CSE',
          year: 'Year 1',
          section: 'B',
          status: 'Active',
          createdAt: '2026-11-11',
          updatedAtMs: 2000,
        },
      ],
    }
  );

  assert.deepEqual(
    merged.students.map((s) => `${s.section}:${s.name}`),
    ['A:Aarav', 'A:Divya', 'B:Bhavna', 'C:Vikram']
  );
});

test('isCleanReadableText and sanitizeExtractedText preserve standalone code braces and symbol lines while rejecting binary mojibake', () => {
  assert.equal(isCleanReadableText('{'), true);
  assert.equal(isCleanReadableText('}'), true);
  assert.equal(isCleanReadableText('};'), true);
  assert.equal(isCleanReadableText('* * *'), true);
  assert.equal(isCleanReadableText('\u0000\u0001\u00FF\u00FE\uFFFD'), false);

  const rawCodeMcq = [
    'Q1. [MCQ] [5 Marks] What is the output of this C program?',
    '#include <stdio.h>',
    'int main()',
    '{',
    '    printf("* * *\\n");',
    '    return 0;',
    '}',
    'A) * * *',
    'B) Error',
    'C) Nothing',
    'D) 0',
    'Answer: A',
  ].join('\n');

  const sanitized = sanitizeExtractedText(rawCodeMcq);
  assert.ok(sanitized.includes('\n{\n'));
  assert.ok(sanitized.includes('\n}\n'));

  const parsed = parseQuestionsFromText(sanitized);
  assert.equal(parsed.length, 1);
  assert.ok(parsed[0].text.includes('{'));
  assert.ok(parsed[0].text.includes('}'));
  assert.equal(parsed[0].optA, '* * *');
});

test('ServerAdminAuthService enforces scrypt hashing, dynamic Admin Settings email, Bearer sessions, and zero-leak OTP reset', async () => {
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const { ServerAdminAuthService } = await import('../../serverAuth.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'examflow-auth-test-'));
  const prevEnvPass = process.env.ADMIN_INITIAL_PASSWORD;
  const prevSmtpUser = process.env.SMTP_USER;
  const prevSmtpPass = process.env.SMTP_PASS;

  try {
    delete process.env.ADMIN_INITIAL_PASSWORD;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const auth = new ServerAdminAuthService(tmpDir);

    // 1. Fresh instance requires one-time initial password setup
    assert.equal(auth.needsInitialSetup(), true);
    const shortPass = auth.setupInitialPassword('tarunkumarv2008@gmail.com', 'short', 'short');
    assert.equal(shortPass.ok, false);

    const setup = auth.setupInitialPassword('tarunkumarv2008@gmail.com', 'StrongInit#2026', 'StrongInit#2026');
    assert.equal(setup.ok, true);
    assert.ok(setup.token && setup.token.includes('.') && setup.token.length >= 80);
    assert.equal(auth.needsInitialSetup(), false);

    // Second setup attempt must be permanently blocked
    const secondSetup = auth.setupInitialPassword('attacker@evil.com', 'HackedPass99', 'HackedPass99');
    assert.equal(secondSetup.ok, false);

    // Stored file must NEVER contain plaintext password
    const savedRaw = fs.readFileSync(path.join(tmpDir, 'examflow_admin_auth.json'), 'utf8');
    assert.equal(savedRaw.includes('StrongInit#2026'), false);

    // 2. Login rejects wrong password & unauthorized email, accepts owner email and dynamic Admin Settings email
    assert.equal(auth.loginAdmin('admin', 'admin123', '127.0.0.1').ok, false);
    assert.equal(auth.loginAdmin('random@evil.com', 'StrongInit#2026', '127.0.0.1').ok, false);

    const loginOk = auth.loginAdmin('tarunkumarv2008@gmail.com', 'StrongInit#2026', '127.0.0.1');
    assert.equal(loginOk.ok, true);
    assert.ok(loginOk.token);

    // Updating Admin Settings email dynamically authorizes the new email alongside owner email
    auth.syncRecoveryEmail('principal.exam@college.edu');
    const customEmailLogin = auth.loginAdmin(
      'principal.exam@college.edu',
      'StrongInit#2026',
      '127.0.0.1',
      'principal.exam@college.edu'
    );
    assert.equal(customEmailLogin.ok, true);
    assert.ok(auth.verifyBearerHeader(`Bearer ${customEmailLogin.token}`));
    assert.equal(auth.verifyBearerHeader('Bearer invalid-token'), null);

    // 3. Unrequested OTP must be rejected
    const unrequested = auth.verifyOtpAndResetPassword('123456', 'NewSecret#99', 'NewSecret#99');
    assert.equal(unrequested.ok, false);

    // Unauthorized email must be rejected by SMTP OTP request (even when SMTP env vars are set)
    process.env.SMTP_USER = 'sender@example.com';
    process.env.SMTP_PASS = 'app-password';
    const unauthorizedOtp = await auth.requestOtpViaSmtp('hacker@evil.com', 'principal.exam@college.edu');
    assert.equal(unauthorizedOtp.ok, false);
    assert.equal(unauthorizedOtp.statusCode, 403);

    // 4. Issued OTP rejects wrong code, accepts exact code, updates password, is one-time use, and revokes old sessions
    const otpCode = auth._issueTestOtpForUnitTests('principal.exam@college.edu');
    assert.match(otpCode, /^\d{6}$/);

    const wrongOtp = auth.verifyOtpAndResetPassword(
      otpCode === '000000' ? '111111' : '000000',
      'ResetSecret#2026',
      'ResetSecret#2026'
    );
    assert.equal(wrongOtp.ok, false);

    const validReset = auth.verifyOtpAndResetPassword(
      otpCode,
      'ResetSecret#2026',
      'ResetSecret#2026',
      'principal.exam@college.edu'
    );
    assert.equal(validReset.ok, true);

    // Old sessions must be revoked immediately after password reset
    assert.equal(auth.verifyBearerHeader(`Bearer ${loginOk.token}`), null);
    assert.equal(auth.verifyBearerHeader(`Bearer ${customEmailLogin.token}`), null);

    // OTP cannot be reused
    const reuseOtp = auth.verifyOtpAndResetPassword(otpCode, 'AnotherPass#1', 'AnotherPass#1');
    assert.equal(reuseOtp.ok, false);

    // Old password rejected, new password accepted
    assert.equal(auth.loginAdmin('admin', 'StrongInit#2026', '127.0.0.1').ok, false);
    const postResetLogin = auth.loginAdmin(
      'principal.exam@college.edu',
      'ResetSecret#2026',
      '127.0.0.1',
      'principal.exam@college.edu'
    );
    assert.equal(postResetLogin.ok, true);

    // 5. Authenticated password change rotates session tokens
    const unauthChange = auth.changePasswordAuthenticated(undefined, 'ResetSecret#2026', 'Rotated#2026', 'Rotated#2026');
    assert.equal(unauthChange.ok, false);
    assert.equal(unauthChange.statusCode, 401);

    const authChange = auth.changePasswordAuthenticated(
      `Bearer ${postResetLogin.token}`,
      'ResetSecret#2026',
      'Rotated#2026',
      'Rotated#2026',
      'principal.exam@college.edu'
    );
    assert.equal(authChange.ok, true);
    assert.ok(authChange.token && authChange.token !== postResetLogin.token);
    assert.equal(auth.verifyBearerHeader(`Bearer ${postResetLogin.token}`), null);
    assert.ok(auth.verifyBearerHeader(`Bearer ${authChange.token}`));
  } finally {
    if (prevEnvPass === undefined) delete process.env.ADMIN_INITIAL_PASSWORD;
    else process.env.ADMIN_INITIAL_PASSWORD = prevEnvPass;
    if (prevSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevSmtpUser;
    if (prevSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = prevSmtpPass;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Student scrypt password hashing, signed student sessions, URL sanitization, and rate limiting enforce security controls', async () => {
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const {
    ServerAdminAuthService,
    hashStudentPassword,
    isHashedStudentPassword,
    verifyStudentPassword,
    sanitizeSafeUrl,
    sanitizeText,
    SlidingWindowRateLimiter,
  } = await import('../../serverAuth.ts');

  // 1. Student scrypt password hashing & verification (zero backdoors)
  const hash1 = hashStudentPassword('2025PECAI584');
  const hash2 = hashStudentPassword('2025PECAI584');
  assert.equal(isHashedStudentPassword(hash1), true);
  assert.notEqual(hash1, hash2); // Unique random salt per hash
  assert.equal(hash1.includes('2025PECAI584'), false); // Never plaintext
  assert.equal(verifyStudentPassword('2025PECAI584', hash1, '2025PECAI584'), true);
  assert.equal(verifyStudentPassword('', hash1, '2025PECAI584'), false);
  assert.equal(verifyStudentPassword('123', hash1, '2025PECAI584'), false);
  assert.equal(verifyStudentPassword('student123', hash1, '2025PECAI584'), false);

  // 2. Signed student session token lifecycle (issue, verify, reject tamper, revoke on logout)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'examflow-stu-sess-'));
  try {
    const auth = new ServerAdminAuthService(tmpDir);
    const stuToken = auth.issueStudentSessionToken({
      id: 'stu-001',
      studentId: '001',
      email: '001@student.edu',
      sessionVersion: 3,
    });
    assert.ok(stuToken.startsWith('stu.'));
    const verified = auth.verifyStudentSessionToken(stuToken);
    assert.ok(verified);
    assert.equal(verified.id, 'stu-001');
    assert.equal(verified.studentId, '001');
    assert.equal(verified.sessionVersion, 3);

    // Default sessionVersion falls back to 1 when omitted
    const stuTokenV1 = auth.issueStudentSessionToken({
      id: 'stu-002',
      studentId: '002',
      email: '002@student.edu',
    });
    const verifiedV1 = auth.verifyStudentSessionToken(stuTokenV1);
    assert.ok(verifiedV1);
    assert.equal(verifiedV1.sessionVersion, 1);

    // Tampered signature must fail
    const tampered = `${stuToken.slice(0, -4)}AAAA`;
    assert.equal(auth.verifyStudentSessionToken(tampered), null);

    // Explicit logout revokes token immediately
    auth.revokeStudentSessionToken(stuToken);
    assert.equal(auth.verifyStudentSessionToken(stuToken), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. URL & text sanitization blocks javascript:/vbscript:/data: XSS vectors
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('JaVaScRiPt:alert(document.cookie)'), '');
  assert.equal(sanitizeSafeUrl('vbscript:msgbox(1)'), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeSafeUrl('https://panimalar.ac.in'), 'https://panimalar.ac.in');
  assert.equal(sanitizeSafeUrl('panimalar.ac.in'), 'https://panimalar.ac.in');
  assert.equal(sanitizeSafeUrl('/assets/panimalar-crest.png', true), '/assets/panimalar-crest.png');
  assert.equal(sanitizeSafeUrl('//evil.example/logo.png', true), '');
  assert.equal(sanitizeText('Hello\u0000\u0007World', 8), 'HelloWor');

  // 4. Sliding-window rate limiter enforces quota & returns retryAfterSec
  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  assert.equal(limiter.check('10.0.0.1').allowed, true);
  assert.equal(limiter.check('10.0.0.1').allowed, true);
  assert.equal(limiter.check('10.0.0.1').allowed, true);
  const blocked = limiter.check('10.0.0.1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  // Separate IP remains unaffected
  assert.equal(limiter.check('10.0.0.2').allowed, true);
});

test('serverCodeRunner compiles real C/C++/Python/JS code, catches syntax errors, redacts hidden cases, and blocks unsafe calls', async () => {
  const { runCodeAgainstTestCases, runCodeWithCustomInput } = await import(
    '../../serverCodeRunner.ts'
  );

  // 1. Real C compilation & execution with arbitrary student variable names (not regex matched!)
  const realCCode = `
#include <stdio.h>
int main() {
    int alpha, beta;
    if (scanf("%d %d", &alpha, &beta) == 2) {
        printf("%d\\n", alpha * 2 + beta);
    }
    return 0;
}
`;
  const cRes = await runCodeAgainstTestCases(
    realCCode,
    'c',
    [
      { id: 't1', input: '5 3', expectedOutput: '13', isHidden: false },
      { id: 't2', input: '10 7', expectedOutput: '27', isHidden: true },
    ],
    20,
    true
  );
  assert.equal(cRes.compiled, true);
  assert.equal(cRes.passedCount, 2);
  assert.equal(cRes.awardedMarks, 20);
  assert.equal(cRes.results[0].actualOutput, '13');
  // Hidden test case input/expectedOutput must be redacted for students
  assert.equal(cRes.results[1].isHidden, true);
  assert.equal(cRes.results[1].input, 'Hidden');
  assert.equal(cRes.results[1].expectedOutput, 'Hidden');
  assert.equal(cRes.results[1].passed, true);

  // 2. Real GCC syntax error is reported cleanly without leaking /tmp paths
  const brokenC = `#include <stdio.h>\nint main() { int x = 5\n return 0; }`;
  const brokenRes = await runCodeAgainstTestCases(
    brokenC,
    'c',
    [{ id: 't1', input: '', expectedOutput: '5', isHidden: false }],
    10,
    true
  );
  assert.equal(brokenRes.compiled, false);
  assert.equal(brokenRes.awardedMarks, 0);
  assert.ok(brokenRes.compilationError && brokenRes.compilationError.includes('error:'));
  assert.ok(!brokenRes.compilationError.includes('/tmp/ef-run-'));

  // 3. Real Python 3 custom input execution
  const pyCustom = await runCodeWithCustomInput(
    `nums = list(map(int, input().split()))\nprint(sum(x*x for x in nums))`,
    'python',
    '2 3 4'
  );
  assert.equal(pyCustom.compiled, true);
  assert.equal(pyCustom.exitCode, 0);
  assert.equal(pyCustom.stdout, '29');

  // 4. Real C++ compilation & slash-delimited multi-line output comparison
  const cppTriangle = `
#include <iostream>
using namespace std;
int main() {
    for (int row = 1; row <= 3; row++) {
        for (int col = 1; col <= row; col++) {
            cout << col << (col < row ? " " : "");
        }
        cout << "\\n";
    }
    return 0;
}
`;
  const cppRes = await runCodeAgainstTestCases(
    cppTriangle,
    'cpp',
    [{ id: 't1', input: '-', expectedOutput: '1 / 1 2 / 1 2 3', isHidden: false }],
    10,
    false
  );
  assert.equal(cppRes.compiled, true);
  assert.equal(cppRes.passedCount, 1);

  // 5. Sandbox safety blocks dangerous system calls
  const unsafeRes = await runCodeWithCustomInput(
    `#include <stdlib.h>\nint main() { system("whoami"); return 0; }`,
    'c',
    ''
  );
  assert.equal(unsafeRes.compiled, false);
  assert.ok(unsafeRes.compilationError?.includes('Sandbox Security Restriction'));
});

test('serverCodeRunner natively executes SQL via Node SQLite and rejects non-native languages cleanly', async () => {
  const { runCodeAgainstTestCases, runCodeWithCustomInput } = await import(
    '../../serverCodeRunner.ts'
  );
  const {
    NATIVE_COMPILER_LANGUAGES,
    normalizeToNativeLanguage,
    getLanguageDisplayLabel,
  } = await import('./examLogic.ts');

  assert.deepEqual(
    NATIVE_COMPILER_LANGUAGES.map((l) => l.id),
    ['c', 'cpp', 'java', 'python', 'javascript', 'sql']
  );
  assert.equal(normalizeToNativeLanguage('python'), 'python');
  assert.equal(normalizeToNativeLanguage('java'), 'java');
  assert.equal(normalizeToNativeLanguage('typescript'), 'javascript');
  assert.equal(normalizeToNativeLanguage('ts'), 'javascript');
  assert.equal(normalizeToNativeLanguage('rust'), 'c');
  assert.ok(getLanguageDisplayLabel('sql').includes('SQL'));
  assert.ok(getLanguageDisplayLabel('java').includes('Java'));

  // 1. SQL with DDL/DML setup in stdin
  const sqlRes = await runCodeAgainstTestCases(
    `SELECT name, score FROM students WHERE score >= 80 ORDER BY score DESC;`,
    'sql',
    [
      {
        id: 'sql-1',
        input:
          "CREATE TABLE students (name TEXT, score INT); INSERT INTO students VALUES ('Asha', 92), ('Bala', 71), ('Charu', 85);",
        expectedOutput: 'Asha 92\nCharu 85',
        isHidden: false,
      },
      {
        id: 'sql-2',
        input:
          "CREATE TABLE students (name TEXT, score INT); INSERT INTO students VALUES ('Dev', 80), ('Esha', 60);",
        expectedOutput: 'Dev 80',
        isHidden: true,
      },
    ],
    20,
    true
  );
  assert.equal(sqlRes.compiled, true);
  assert.equal(sqlRes.passedCount, 2);
  assert.equal(sqlRes.awardedMarks, 20);
  assert.equal(sqlRes.results[1].input, 'Hidden');

  // 2. SQL with numeric stdin auto-loaded into input_values
  const sqlSum = await runCodeWithCustomInput(
    `SELECT CAST(SUM(num) AS INTEGER) FROM input_values;`,
    'sql',
    '10 20 30'
  );
  assert.equal(sqlSum.compiled, true);
  assert.equal(sqlSum.exitCode, 0);
  assert.equal(sqlSum.stdout, '60');

  // 3. Unsupported non-native language returns clear error (no silent simulation)
  const rustRes = await runCodeWithCustomInput(
    `fn main() { println!("hello"); }`,
    'rust',
    ''
  );
  assert.equal(rustRes.compiled, false);
  assert.ok(rustRes.compilationError?.includes('Native compiler is not available'));
});

test('parseQuestionsFromText cleanly parses 50 pasted questions at once without mis-splitting MCQ options', () => {
  const chunks: string[] = [];
  const answerCycle = ['A', 'B', 'C', 'D'] as const;
  for (let i = 1; i <= 50; i++) {
    const ans = answerCycle[(i - 1) % 4];
    chunks.push(
      [
        `${i}. What is the best algorithm step for problem #${i}?`,
        `a) Find the optimal element in O(log n)`,
        `b) Sort the array with merge sort`,
        `c) Reverse the linked list iteratively`,
        `d) Print all visited nodes in BFS order`,
        `Answer: ${ans}`,
      ].join('\n')
    );
  }
  const pasted50 = chunks.join('\n\n');
  const parsed = parseQuestionsFromText(pasted50);
  assert.equal(parsed.length, 50);
  assert.equal(parsed[0].type, 'mcq');
  assert.equal(parsed[0].optA, 'Find the optimal element in O(log n)');
  assert.equal(parsed[0].correctOpt, 'opt-a');
  assert.equal(parsed[1].correctOpt, 'opt-b');
  assert.equal(parsed[49].type, 'mcq');
  assert.ok(parsed[49].text.includes('problem #50'));
  assert.equal(parsed[49].correctOpt, 'opt-b');
});

test('mergeSharedPlatformState permanently honors deletedIds for deleted attempts and linked certificates', async () => {
  const { mergeSharedPlatformState } = await import('../services/examStore.ts');
  const merged = mergeSharedPlatformState(
    {
      attempts: [
        {
          id: 'att-del-1',
          examId: 'exam-1',
          examTitle: 'Midterm',
          subjectName: 'C',
          studentId: 'stu-1',
          studentName: 'Asha',
          studentRegId: '2026',
          studentEmail: 'asha@test.edu',
          startedAt: '2026-11-10T10:00:00.000Z',
          status: 'submitted',
          questionOrder: [],
          markedForReview: [],
          answers: {},
          mcqScore: 10,
          descriptiveScore: 0,
          codingScore: 0,
          totalScore: 10,
          maxScore: 10,
          percentage: 100,
          passed: true,
          violationCount: 0,
          updatedAtMs: 1000,
        },
      ],
      certificates: [
        {
          id: 'cert-auto-att-del-1',
          certificateNumber: 'EF-2026-001',
          attemptId: 'att-del-1',
          examId: 'exam-1',
          examTitle: 'Midterm',
          subjectName: 'C',
          studentId: 'stu-1',
          studentName: 'Asha',
          studentRegId: '2026',
          section: 'A',
          score: 10,
          maxScore: 10,
          percentage: 100,
          grade: 'A+ (Distinction)',
          issuedAt: '2026-11-10',
          publishedToStudent: true,
          updatedAtMs: 1000,
        },
      ],
    },
    {
      deletedIds: ['att-del-1', 'cert-auto-att-del-1'],
      deletedTimestamps: {
        'att-del-1': 2000,
        'cert-auto-att-del-1': 2000,
      },
      attempts: [],
      certificates: [],
    }
  );
  assert.equal(merged.attempts.some((a) => a.id === 'att-del-1'), false);
  assert.equal(
    merged.certificates.some((c) => c.id === 'cert-auto-att-del-1'),
    false
  );
});

test('shouldPreserveLocalCollectionsOverEmptyRemote protects local/restored records from ephemeral empty server resets while respecting explicit deletions', async () => {
  const { shouldPreserveLocalCollectionsOverEmptyRemote } = await import(
    '../services/examStore.ts'
  );

  const localWithData: any = {
    students: [{ id: 'stu-101', studentId: '211424243001', name: 'Asha' }],
    exams: [{ id: 'exam-1', title: 'C Midterm' }],
    adminUpdatedAt: 1000,
  };

  // Fresh ephemeral container restarted with empty arrays and newer adminUpdatedAt
  const emptyResetRemote: any = {
    students: [],
    subjects: [],
    exams: [],
    questions: [],
    attempts: [],
    deletedIds: ['q-1793854326823-a32'],
    adminUpdatedAt: 999999,
  };
  assert.equal(
    shouldPreserveLocalCollectionsOverEmptyRemote(localWithData, emptyResetRemote),
    true
  );

  // Explicit Admin deletion of all items MUST still be honored
  const explicitDeleteRemote: any = {
    students: [],
    exams: [],
    deletedIds: ['stu-101', 'exam-1'],
    adminUpdatedAt: 999999,
  };
  assert.equal(
    shouldPreserveLocalCollectionsOverEmptyRemote(localWithData, explicitDeleteRemote),
    false
  );
});

test('parseBackupSnapshotPayload parses wrapped backup files, raw state JSON, and rejects invalid payloads', async () => {
  const { parseBackupSnapshotPayload, summarizePlatformDataCounts } = await import(
    '../services/examStore.ts'
  );

  const wrapped = JSON.stringify({
    format: 'examflow-backup-v1',
    updatedAt: 1796200000000,
    state: {
      students: [{ id: 'stu-1', studentId: '211424243001', name: 'Ravi' }],
      subjects: [{ id: 'sub-1', code: 'CS101', name: 'C Programming' }],
      exams: [{ id: 'ex-1', title: 'Unit Test 1' }],
      questions: [],
    },
  });
  const resWrapped = parseBackupSnapshotPayload(wrapped);
  assert.equal(resWrapped.ok, true);
  assert.equal(summarizePlatformDataCounts(resWrapped.state).students, 1);
  assert.equal(summarizePlatformDataCounts(resWrapped.state).exams, 1);

  const rawState = JSON.stringify({
    students: [{ id: 'stu-2', studentId: '211424243002', name: 'Divya' }],
  });
  const resRaw = parseBackupSnapshotPayload(rawState);
  assert.equal(resRaw.ok, true);
  assert.equal(summarizePlatformDataCounts(resRaw.state).students, 1);

  assert.equal(parseBackupSnapshotPayload('not-json').ok, false);
  assert.equal(parseBackupSnapshotPayload(JSON.stringify({ hello: 'world' })).ok, false);
});

test('hashStudentPasswordAsync and verifyStudentPasswordAsync match sync hashes and verify concurrently', async () => {
  const {
    hashStudentPassword,
    hashStudentPasswordAsync,
    verifyStudentPassword,
    verifyStudentPasswordAsync,
    isHashedStudentPassword,
  } = await import('../../serverAuth.ts');

  // Cross-compatibility between sync and async scrypt helpers
  const syncHash = hashStudentPassword('2025PECAI001');
  const asyncHash = await hashStudentPasswordAsync('2025PECAI002');
  assert.equal(isHashedStudentPassword(asyncHash), true);
  assert.equal(await verifyStudentPasswordAsync('2025PECAI001', syncHash, '2025PECAI001'), true);
  assert.equal(await verifyStudentPasswordAsync('wrong-pass', syncHash, '2025PECAI001'), false);
  assert.equal(verifyStudentPassword('2025PECAI002', asyncHash, '2025PECAI002'), true);
  assert.equal(await verifyStudentPasswordAsync('2025PECAI002', asyncHash, '2025PECAI002'), true);

  // Concurrent batch verification across worker threads
  const batch = Array.from({ length: 16 }, (_, idx) => ({
    id: `2025PECAI${String(idx + 1).padStart(3, '0')}`,
    pass: `Pass#${idx + 1}`,
  }));
  const hashes = await Promise.all(batch.map((b) => hashStudentPasswordAsync(b.pass)));
  const validResults = await Promise.all(
    batch.map((b, i) => verifyStudentPasswordAsync(b.pass, hashes[i], b.id))
  );
  const invalidResults = await Promise.all(
    batch.map((b, i) => verifyStudentPasswordAsync('BadPassword', hashes[i], b.id))
  );
  assert.equal(validResults.every(Boolean), true);
  assert.equal(invalidResults.some(Boolean), false);
});

test('SlidingWindowRateLimiter supports 300+ shared-IP logins while enforcing 10-failure per-Student-ID lockout with reset on success', async () => {
  const { SlidingWindowRateLimiter } = await import('../../serverAuth.ts');

  const sharedIpLimiter = new SlidingWindowRateLimiter(600, 15 * 60 * 1000);
  const perStudentFailLimiter = new SlidingWindowRateLimiter(10, 15 * 60 * 1000);

  // 300 distinct students on the exact same college Wi-Fi IP all pass
  for (let i = 1; i <= 300; i++) {
    assert.equal(sharedIpLimiter.check('student-ip:203.0.113.10').allowed, true);
    assert.equal(perStudentFailLimiter.isBlocked(`student-fail:id:stu-${i}`).allowed, true);
  }

  // Student 1 mistypes password 10 times -> 11th check is blocked, while Student 2 on same IP is unaffected
  const stu1Key = 'student-fail:id:stu-1';
  const stu2Key = 'student-fail:id:stu-2';
  for (let attempt = 1; attempt <= 10; attempt++) {
    assert.equal(perStudentFailLimiter.isBlocked(stu1Key).allowed, true);
    perStudentFailLimiter.record(stu1Key);
  }
  const blocked = perStudentFailLimiter.isBlocked(stu1Key);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(perStudentFailLimiter.isBlocked(stu2Key).allowed, true);

  // Resetting on valid login unlocks the account immediately
  perStudentFailLimiter.reset(stu1Key);
  assert.equal(perStudentFailLimiter.isBlocked(stu1Key).allowed, true);
});

test('Security audit protections block obfuscated sandbox escapes in JS/TS, Python, C/C++, and client JS evaluator', async () => {
  const { runCodeWithCustomInput } = await import('../../serverCodeRunner.ts');

  // 1. Node.js --permission blocks obfuscated fs read & child_process even when static regexes are bypassed
  const jsFsEscape = await runCodeWithCustomInput(
    `const m = require('f' + 's'); console.log(m.readFileSync('/etc/' + 'hosts', 'utf8'));`,
    'javascript',
    ''
  );
  assert.equal(jsFsEscape.stdout, '');
  assert.notEqual(jsFsEscape.exitCode, 0);
  assert.ok(
    jsFsEscape.stderr.includes('ERR_ACCESS_DENIED') ||
      jsFsEscape.stderr.includes('Access to this API has been restricted') ||
      jsFsEscape.stderr.includes('Sandbox Security Restriction')
  );

  // Legitimate Node.js stdin/stdout script still executes cleanly under --permission
  const jsOk = await runCodeWithCustomInput(
    `const nums = INPUT.trim().split(/\\s+/).map(Number); console.log(nums[0] * nums[1]);`,
    'javascript',
    '6 7'
  );
  assert.equal(jsOk.compiled, true);
  assert.equal(jsOk.exitCode, 0);
  assert.equal(jsOk.stdout, '42');

  // 2. Python sys.addaudithook blocks obfuscated host file read while allowing stdlib math
  const pyEscape = await runCodeWithCustomInput(
    `p = '/etc/' + 'hosts'\nprint(open(p).read())`,
    'python',
    ''
  );
  assert.equal(pyEscape.stdout, '');
  assert.notEqual(pyEscape.exitCode, 0);
  assert.ok(pyEscape.stderr.includes('Sandbox Security Restriction'));

  const pyOk = await runCodeWithCustomInput(
    `import math\na, b = map(int, input().split())\nprint(math.gcd(a, b))`,
    'python',
    '12 18'
  );
  assert.equal(pyOk.compiled, true);
  assert.equal(pyOk.exitCode, 0);
  assert.equal(pyOk.stdout, '6');

  // 3. C preprocessor absolute/relative #include file disclosure is blocked
  const cIncludeEscape = await runCodeWithCustomInput(
    `#include "/etc/hosts"\nint main() { return 0; }`,
    'c',
    ''
  );
  assert.equal(cIncludeEscape.compiled, false);
  assert.ok(cIncludeEscape.compilationError?.includes('Sandbox Security Restriction'));

  // 4. Client-side JS evaluator rejects browser/DOM/storage/fetch access
  const clientEscape = evaluateProgrammingSubmission(
    `console.log(typeof document, typeof localStorage);`,
    'javascript',
    [{ id: 't1', input: '', expectedOutput: 'object object', isHidden: false }],
    10
  );
  assert.equal(clientEscape.awardedMarks, 0);
  assert.equal(clientEscape.results[0].passed, false);
  assert.ok(clientEscape.results[0].actualOutput.includes('Sandbox Security Restriction'));
});

test('evaluateStudentExamRetakeState locks completed & terminated exams and enforces single-use Admin approval', async () => {
  const { evaluateStudentExamRetakeState } = await import('../services/examStore.ts');

  // 1. Fresh student with no attempts -> canStartFresh
  const fresh = evaluateStudentExamRetakeState([], [], 'stu-1', 'exam-1');
  assert.equal(fresh.canStartFresh, true);
  assert.equal(fresh.isLocked, false);
  assert.equal(fresh.canRequestRetake, false);
  assert.equal(fresh.canStartApprovedRetake, false);

  // 2. Completed attempt -> locked, can request retake, cannot start
  const completedAttempt: any = {
    id: 'att-1',
    examId: 'exam-1',
    examTitle: 'Python Finals',
    subjectName: 'Python',
    studentId: 'stu-1',
    studentName: 'Aarav',
    studentRegId: 'PEC-101',
    studentEmail: 'aarav@pec.edu',
    startedAt: '2026-04-01T10:00:00.000Z',
    submittedAt: '2026-04-01T10:40:00.000Z',
    status: 'published',
    attemptNumber: 1,
    questionOrder: ['q1'],
    answers: {},
    violationCount: 0,
    mcqScore: 40,
    descriptiveScore: 0,
    codingScore: 0,
    totalScore: 40,
    maxScore: 50,
    percentage: 80,
    passed: true,
  };

  const afterComplete = evaluateStudentExamRetakeState(
    [completedAttempt],
    [],
    'stu-1',
    'exam-1'
  );
  assert.equal(afterComplete.canStartFresh, false);
  assert.equal(afterComplete.isLocked, true);
  assert.equal(afterComplete.canRequestRetake, true);
  assert.equal(afterComplete.canStartApprovedRetake, false);

  // 3. Pending student request -> locked, cannot submit duplicate request
  const pendingReq: any = {
    id: 'retake-1',
    studentId: 'stu-1',
    studentName: 'Aarav',
    studentRegId: 'PEC-101',
    studentEmail: 'aarav@pec.edu',
    section: 'A',
    examId: 'exam-1',
    examTitle: 'Python Finals',
    subjectName: 'Python',
    previousAttemptId: 'att-1',
    previousAttemptStatus: 'completed',
    previousAttemptScore: 40,
    previousAttemptMaxScore: 50,
    previousAttemptPercentage: 80,
    previousViolationCount: 0,
    reason: 'Network dropped midway through coding section.',
    source: 'student-request',
    status: 'pending',
    requestedAt: '2026-04-01T11:00:00.000Z',
  };
  const whilePending = evaluateStudentExamRetakeState(
    [completedAttempt],
    [pendingReq],
    'stu-1',
    'exam-1'
  );
  assert.equal(whilePending.isLocked, true);
  assert.equal(whilePending.canRequestRetake, false);
  assert.equal(whilePending.pendingRequest?.id, 'retake-1');

  // 4. Admin approves request -> unlocks exactly one retake
  const approvedReq: any = {
    ...pendingReq,
    status: 'approved',
    reviewedAt: '2026-04-01T11:15:00.000Z',
    reviewedBy: 'Administrator',
  };
  const afterApproval = evaluateStudentExamRetakeState(
    [completedAttempt],
    [approvedReq],
    'stu-1',
    'exam-1'
  );
  assert.equal(afterApproval.isLocked, false);
  assert.equal(afterApproval.canStartApprovedRetake, true);
  assert.equal(afterApproval.approvedRequest?.id, 'retake-1');

  // 5. After retake is consumed and terminated -> locked again and eligible for a new request
  const consumedReq: any = {
    ...approvedReq,
    status: 'consumed',
    consumedAt: '2026-04-01T11:20:00.000Z',
    retakeAttemptId: 'att-2',
  };
  const terminatedRetakeAttempt: any = {
    ...completedAttempt,
    id: 'att-2',
    attemptNumber: 2,
    retakeRequestId: 'retake-1',
    violationCount: 3,
    terminatedByProctoring: true,
    terminationReason: 'Reached 3/3 violations.',
    submittedAt: '2026-04-01T11:35:00.000Z',
  };
  const afterTerminatedRetake = evaluateStudentExamRetakeState(
    [completedAttempt, terminatedRetakeAttempt],
    [consumedReq],
    'stu-1',
    'exam-1'
  );
  assert.equal(afterTerminatedRetake.isLocked, true);
  assert.equal(afterTerminatedRetake.canStartApprovedRetake, false);
  assert.equal(afterTerminatedRetake.canRequestRetake, true);
  assert.equal(afterTerminatedRetake.finishedAttempts.length, 2);
  assert.equal(afterTerminatedRetake.latestFinishedAttempt?.id, 'att-2');
});

test('examStore enforces retake lock on completed/terminated exams, validates student requests, preserves history, and supports direct Admin unlock', async () => {
  const { examStore } = await import('../services/examStore.ts');

  // Seed a clean student + subject + exam directly in store state for isolated testing
  const subject = examStore.addSubject({
    code: 'AI-RTK',
    name: 'Retake Verification Subject',
    description: 'Unit test subject for Admin-gated retake verification.',
    cohorts: ['A'],
    webcamProctoring: true,
  });
  const student = examStore.addStudent({
    name: 'Test Candidate',
    studentId: 'PEC-RTK-001',
    email: 'rtk001@pec.edu',
    department: 'AI & Data Science',
    year: 'Year 3',
    section: 'A',
  });
  const exam = examStore.addExam({
    title: 'Retake Gate Proctored Exam',
    subjectId: subject.id,
    subjectName: subject.name,
    description: 'Testing retake lock & Admin approval.',
    instructions: 'Follow all proctoring rules.',
    scheduledDate: '2026-04-10',
    startTime: '10:00',
    durationMinutes: 60,
    totalMarks: 20,
    passingMarks: 10,
    status: 'Published',
    webcamProctoring: true,
    assignedCohorts: ['A'],
    assignedStudentIds: [student.id],
  });

  // 1. Fresh attempt starts cleanly as Attempt #1
  const att1 = examStore.startOrResumeAttempt(exam.id, student.id, true);
  assert.ok(att1, 'First attempt should start without approval');
  assert.equal(att1.attemptNumber, 1);

  // 2. Terminate Attempt #1 via proctoring limit
  const submitted1 = examStore.submitAttempt(att1.id, {
    terminatedByProctoring: true,
    terminationReason: 'Auto-terminated after 3/3 proctoring violations.',
  });
  assert.ok(submitted1);
  assert.equal(submitted1.terminatedByProctoring, true);

  // 3. Student CANNOT restart terminated exam without Admin approval
  const blockedAttempt = examStore.startOrResumeAttempt(exam.id, student.id, true);
  assert.equal(blockedAttempt, null, 'Unauthorized retake must be blocked');

  // 4. Switch active user to authenticated student and test request reason validation
  (examStore as any).state.isAuthenticated = true;
  (examStore as any).state.currentUser = {
    id: student.id,
    name: student.name,
    email: student.email,
    role: 'student',
    studentId: student.studentId,
    section: student.section,
  };
  const tooShort = await examStore.submitRetakeRequest(exam.id, 'short');
  assert.equal(tooShort.ok, false);

  const validReqRes = await examStore.submitRetakeRequest(
    exam.id,
    'My workstation rebooted unexpectedly during the exam due to power trip.'
  );
  assert.equal(validReqRes.ok, true);
  assert.ok(validReqRes.request);
  assert.equal(validReqRes.request.status, 'pending');
  assert.equal(validReqRes.request.previousAttemptStatus, 'terminated');

  // Duplicate pending request is blocked
  const dupReq = await examStore.submitRetakeRequest(
    exam.id,
    'Submitting another duplicate request while still pending.'
  );
  assert.equal(dupReq.ok, false);

  // Still blocked while pending
  assert.equal(examStore.startOrResumeAttempt(exam.id, student.id, true), null);

  // 5. Switch back to Admin and approve the request
  (examStore as any).state.currentUser = {
    id: 'admin-test',
    name: 'Administrator',
    email: 'admin@pec.edu',
    role: 'admin',
  };
  const approveRes = examStore.approveRetakeRequest(
    validReqRes.request.id,
    'Verified lab power outage with invigilator.'
  );
  assert.equal(approveRes.ok, true);

  // 6. Now student can start Attempt #2, preserving Attempt #1 in history & consuming grant atomically
  const att2 = examStore.startOrResumeAttempt(exam.id, student.id, true);
  assert.ok(att2, 'Approved retake must allow starting Attempt #2');
  assert.notEqual(att2.id, att1.id);
  assert.equal(att2.attemptNumber, 2);
  assert.equal(att2.retakeRequestId, validReqRes.request.id);

  const consumedReq = examStore
    .getState()
    .retakeRequests.find((r) => r.id === validReqRes.request!.id);
  assert.equal(consumedReq?.status, 'consumed');
  assert.equal(consumedReq?.retakeAttemptId, att2.id);

  // Both attempts exist in history
  const attemptsForExam = examStore
    .getState()
    .attempts.filter((a) => a.studentId === student.id && a.examId === exam.id);
  assert.equal(attemptsForExam.length, 2);

  // 7. Complete Attempt #2 -> locked again (single-use grant cannot be reused)
  examStore.submitAttempt(att2.id);
  assert.equal(
    examStore.startOrResumeAttempt(exam.id, student.id, true),
    null,
    'Third attempt must remain locked after single-use grant was consumed'
  );

  // 8. Admin direct unlock works without any student request, and revoke re-locks it
  const directRes = examStore.grantDirectRetake(
    student.id,
    exam.id,
    'Direct faculty override unlock.'
  );
  assert.equal(directRes.ok, true);
  assert.ok(directRes.request);
  assert.equal(directRes.request.source, 'admin-direct');
  assert.equal(directRes.request.status, 'approved');

  const revokeRes = examStore.revokeRetakeApproval(
    directRes.request.id,
    'Window closed.'
  );
  assert.equal(revokeRes.ok, true);
  assert.equal(
    examStore.startOrResumeAttempt(exam.id, student.id, true),
    null,
    'Revoked approval must re-lock retake immediately'
  );
});

test('ServerAdminAuthService issues, verifies, rejects tampered, and revokes signed faculty session tokens', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { ServerAdminAuthService } = await import('../../serverAuth.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'examflow-fac-auth-'));
  try {
    const auth = new ServerAdminAuthService(tmpDir);
    const token = auth.issueFacultySessionToken({
      id: 'fac-ai-101',
      staffId: 'fac-ai-101',
      email: 'Kavitha.S@Panimalar.ac.in',
      sessionVersion: 2,
    });

    assert.ok(token.startsWith('fac.'), 'Faculty token must use fac. prefix');

    const verified = auth.verifyFacultySessionToken(token);
    assert.ok(verified, 'Valid faculty token must verify');
    assert.equal(verified.id, 'fac-ai-101');
    assert.equal(verified.staffId, 'FAC-AI-101');
    assert.equal(verified.email, 'kavitha.s@panimalar.ac.in');
    assert.equal(verified.sessionVersion, 2);

    // Tampered signature must be rejected
    const parts = token.split('.');
    const tamperedSig =
      parts[2].slice(0, -2) + (parts[2].endsWith('aa') ? 'bb' : 'aa');
    assert.equal(
      auth.verifyFacultySessionToken(`${parts[0]}.${parts[1]}.${tamperedSig}`),
      null,
      'Tampered faculty token signature must fail verification'
    );

    // Tampered payload must be rejected
    const fakePayload = Buffer.from(
      JSON.stringify({
        role: 'faculty',
        sid: verified.sid,
        id: 'fac-other',
        staffId: 'FAC-OTHER',
        email: 'other@panimalar.ac.in',
        sessionVersion: 99,
        iat: Date.now(),
        exp: Date.now() + 60_000,
      }),
      'utf8'
    ).toString('base64url');
    assert.equal(
      auth.verifyFacultySessionToken(`fac.${fakePayload}.${parts[2]}`),
      null,
      'Tampered faculty payload must fail verification'
    );

    // Revocation immediately invalidates the token
    auth.revokeFacultySessionToken(token);
    assert.equal(
      auth.verifyFacultySessionToken(token),
      null,
      'Revoked faculty session token must immediately fail verification'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseFacultyCsvText parses subject codes, section ranges, ALL sections, optional passwords, and flags row-level errors', async () => {
  const { parseFacultyCsvText } = await import('./facultyImport.ts');

  const subjects: any[] = [
    { id: 'sub-ad3491', code: 'AD3491', name: 'Fundamentals of Data Science', status: 'Active' },
    { id: 'sub-cs3391', code: 'CS3391', name: 'Object Oriented Programming', status: 'Active' },
    { id: 'sub-ad3501', code: 'AD3501', name: 'Deep Learning', status: 'Active' },
  ];

  const csv = [
    'Staff ID,Full Name,Email,Password,Department,Designation,Subject Codes,Sections',
    'FAC-AI-201,Dr. Kavitha Sundaram,kavitha@panimalar.ac.in,Faculty@2026,AI & Data Science,Associate Professor,AD3491;CS3391,A-C',
    'FAC-AI-202,Prof. Karthik Rajan,karthik@panimalar.ac.in,,AI & Data Science,Assistant Professor,AD3501,ALL',
    'FAC-AI-203,Dr. Bad Subject,badsub@panimalar.ac.in,Pass@123,AI & Data Science,Professor,UNKNOWN999,A;B',
    'FAC-AI-204,Dr. Bad Section,badsec@panimalar.ac.in,Pass@123,AI & Data Science,Professor,AD3491,Z',
    'FAC-AI-205,Dr. Bad Email,not-an-email,Pass@123,AI & Data Science,Professor,AD3491,A',
    'FAC-AI-201,Duplicate Staff,dup@panimalar.ac.in,Pass@123,AI & Data Science,Assistant Professor,AD3491,A',
  ].join('\n');

  const parsed = parseFacultyCsvText(csv, subjects);
  assert.equal(parsed.totalRows, 6);
  assert.equal(parsed.validRows.length, 2);
  assert.equal(parsed.errors.length, 4);

  // Row 2: range A-C + two subject codes + custom password
  const row1 = parsed.validRows[0];
  assert.equal(row1.rowNumber, 2);
  assert.equal(row1.staffId, 'FAC-AI-201');
  assert.deepEqual(row1.assignedSubjectIds, ['sub-ad3491', 'sub-cs3391']);
  assert.deepEqual(row1.assignedSections, ['A', 'B', 'C']);
  assert.equal(row1.hasCustomPassword, true);
  assert.equal(row1.password, 'Faculty@2026');

  // Row 3: ALL sections + blank password
  const row2 = parsed.validRows[1];
  assert.equal(row2.rowNumber, 3);
  assert.equal(row2.staffId, 'FAC-AI-202');
  assert.deepEqual(row2.assignedSubjectIds, ['sub-ad3501']);
  assert.equal(row2.assignedSections.length, 12);
  assert.equal(row2.assignedSections[0], 'A');
  assert.equal(row2.assignedSections[11], 'L');
  assert.equal(row2.hasCustomPassword, false);

  // Error row numbers match CSV lines 4, 5, 6, 7
  assert.deepEqual(
    parsed.errors.map((e) => e.rowNumber),
    [4, 5, 6, 7]
  );
  assert.match(parsed.errors[0].message, /unknown subject/i);
  assert.match(parsed.errors[1].message, /section/i);
  assert.match(parsed.errors[2].message, /email/i);
  assert.match(parsed.errors[3].message, /duplicate/i);
});

test('filterStateForFacultyScope and isRetakeInFacultyScope enforce strict subject AND section intersection', async () => {
  const { filterStateForFacultyScope, isRetakeInFacultyScope } = await import(
    '../services/examStore.ts'
  );

  const facultyScope = {
    assignedSubjectIds: ['sub-ml'],
    assignedSections: ['A', 'B'],
  };

  const students: any[] = [
    { id: 'stu-a', name: 'Ananya', studentId: 'PEC-A1', section: 'A', status: 'Active' },
    { id: 'stu-b', name: 'Bala', studentId: 'PEC-B1', section: 'B', status: 'Active' },
    { id: 'stu-d', name: 'Deepak', studentId: 'PEC-D1', section: 'D', status: 'Active' },
  ];

  const subjects: any[] = [
    { id: 'sub-ml', code: 'AD3491', name: 'Machine Learning' },
    { id: 'sub-os', code: 'CS3451', name: 'Operating Systems' },
  ];

  const exams: any[] = [
    { id: 'exam-ml-ab', subjectId: 'sub-ml', title: 'ML Midsem A/B', assignedCohorts: ['A', 'B'], assignedStudentIds: [] },
    { id: 'exam-ml-d', subjectId: 'sub-ml', title: 'ML Midsem D', assignedCohorts: ['D'], assignedStudentIds: [] },
    { id: 'exam-os-a', subjectId: 'sub-os', title: 'OS Midsem A', assignedCohorts: ['A'], assignedStudentIds: [] },
  ];

  const questions: any[] = [
    { id: 'q-ml-ab', examId: 'exam-ml-ab', subjectId: 'sub-ml', prompt: 'In scope Q' },
    { id: 'q-ml-d', examId: 'exam-ml-d', subjectId: 'sub-ml', prompt: 'Out of section Q' },
    { id: 'q-os-a', examId: 'exam-os-a', subjectId: 'sub-os', prompt: 'Out of subject Q' },
  ];

  const attempts: any[] = [
    { id: 'att-ml-a', examId: 'exam-ml-ab', studentId: 'stu-a', status: 'Submitted' },
    { id: 'att-ml-d', examId: 'exam-ml-ab', studentId: 'stu-d', status: 'Submitted' },
    { id: 'att-os-a', examId: 'exam-os-a', studentId: 'stu-a', status: 'Submitted' },
  ];

  const violations: any[] = [
    { id: 'vio-ml-a', attemptId: 'att-ml-a', examId: 'exam-ml-ab', studentId: 'stu-a', type: 'Tab Switch' },
    { id: 'vio-ml-d', attemptId: 'att-ml-d', examId: 'exam-ml-d', studentId: 'stu-d', type: 'Tab Switch' },
    { id: 'vio-os-a', attemptId: 'att-os-a', examId: 'exam-os-a', studentId: 'stu-a', type: 'Tab Switch' },
  ];

  const retakeRequests: any[] = [
    { id: 'rtk-ml-a', examId: 'exam-ml-ab', studentId: 'stu-a', section: 'A', status: 'pending' },
    { id: 'rtk-ml-d', examId: 'exam-ml-d', studentId: 'stu-d', section: 'D', status: 'pending' },
    { id: 'rtk-os-a', examId: 'exam-os-a', studentId: 'stu-a', section: 'A', status: 'pending' },
  ];

  const certificates: any[] = [
    { id: 'cert-ml-a', attemptId: 'att-ml-a', studentId: 'stu-a', examId: 'exam-ml-ab' },
    { id: 'cert-os-a', attemptId: 'att-os-a', studentId: 'stu-a', examId: 'exam-os-a' },
  ];

  assert.equal(isRetakeInFacultyScope(facultyScope, retakeRequests[0], exams, students), true);
  assert.equal(isRetakeInFacultyScope(facultyScope, retakeRequests[1], exams, students), false);
  assert.equal(isRetakeInFacultyScope(facultyScope, retakeRequests[2], exams, students), false);

  const filtered = filterStateForFacultyScope(
    {
      subjects,
      students,
      faculty: [{ id: 'fac-secret', staffId: 'FAC-1', name: 'Secret' } as any],
      staffAuditLogs: [{ id: 'aud-1', actorId: 'a', actorName: 'Admin', actorRole: 'admin', action: 'Test', target: 'X', timestamp: '' }],
      exams,
      questions,
      attempts,
      violations,
      retakeRequests,
      certificates,
    },
    facultyScope
  );

  assert.deepEqual(filtered.subjects.map((s) => s.id), ['sub-ml']);
  assert.deepEqual(filtered.students.map((s) => s.id), ['stu-a', 'stu-b']);
  assert.deepEqual(filtered.exams.map((e) => e.id), ['exam-ml-ab']);
  assert.deepEqual(filtered.questions.map((q) => q.id), ['q-ml-ab']);
  assert.deepEqual(filtered.attempts.map((a) => a.id), ['att-ml-a']);
  assert.deepEqual(filtered.violations.map((v) => v.id), ['vio-ml-a']);
  assert.deepEqual(filtered.retakeRequests.map((r) => r.id), ['rtk-ml-a']);
  assert.deepEqual(filtered.certificates.map((c) => c.id), ['cert-ml-a']);
  assert.deepEqual(filtered.faculty, [], 'Faculty directory must be stripped from faculty state view');
  assert.deepEqual(filtered.staffAuditLogs, [], 'Staff audit logs must be stripped from faculty state view');
});

test('examStore manages faculty CRUD, bumps sessionVersion on password reset/deactivation, and enforces faculty retake scope', async () => {
  const { examStore } = await import('../services/examStore.ts');

  // Ensure Super Admin session for CRUD
  (examStore as any).state.isAuthenticated = true;
  (examStore as any).state.currentUser = {
    id: 'admin-super',
    name: 'Super Admin',
    email: 'admin@pec.edu',
    role: 'admin',
  };

  const subIn = examStore.addSubject({
    code: 'RBAC-101',
    name: 'RBAC In-Scope Subject',
    description: 'In-scope subject',
    cohorts: ['A', 'B'],
    webcamProctoring: false,
  });
  const subOut = examStore.addSubject({
    code: 'RBAC-202',
    name: 'RBAC Out-of-Scope Subject',
    description: 'Out-of-scope subject',
    cohorts: ['A', 'D'],
    webcamProctoring: false,
  });

  // 1. Add faculty
  const created = examStore.addFaculty({
    staffId: 'fac-rbac-01',
    name: 'Dr. Meena Krishnan',
    email: 'Meena.K@panimalar.ac.in',
    department: 'AI & Data Science',
    designation: 'Associate Professor',
    assignedSubjectIds: [subIn.id],
    assignedSections: ['A'],
    password: 'InitialPassword@1',
  });
  assert.equal(created.staffId, 'FAC-RBAC-01');
  assert.equal(created.email, 'meena.k@panimalar.ac.in');
  assert.equal(created.sessionVersion, 1);
  assert.equal(created.status, 'Active');

  // 2. Update assignments without password/status change -> sessionVersion unchanged
  const updatedScope = examStore.updateFaculty(created.id, {
    assignedSections: ['A', 'B'],
  });
  assert.ok(updatedScope);
  assert.deepEqual(updatedScope.assignedSections, ['A', 'B']);
  assert.equal(updatedScope.sessionVersion, 1);

  // 3. Password reset -> bumps sessionVersion from 1 to 2
  const resetOk = examStore.resetFacultyPassword(created.id, 'NewSecure@2026');
  assert.equal(resetOk, true);
  const afterReset = examStore.getState().faculty.find((f) => f.id === created.id);
  assert.equal(afterReset?.sessionVersion, 2);

  // 4. Deactivate -> bumps sessionVersion from 2 to 3; Reactivate keeps 3
  const deactivated = examStore.toggleFacultyStatus(created.id);
  assert.equal(deactivated?.status, 'Inactive');
  assert.equal(deactivated?.sessionVersion, 3);
  const reactivated = examStore.toggleFacultyStatus(created.id);
  assert.equal(reactivated?.status, 'Active');
  assert.equal(reactivated?.sessionVersion, 3);

  // 5. Bulk import: skip existing by default, add new, then update existing when opted in
  const bulkFirst = examStore.bulkImportFaculty(
    [
      {
        staffId: 'FAC-RBAC-01',
        name: 'Should Skip',
        email: 'meena.k@panimalar.ac.in',
        assignedSubjectIds: [subIn.id],
        assignedSections: ['A'],
      },
      {
        staffId: 'FAC-RBAC-02',
        name: 'Prof. Arun Kumar',
        email: 'arun.k@panimalar.ac.in',
        assignedSubjectIds: [subOut.id],
        assignedSections: ['D'],
      },
    ],
    { updateExisting: false }
  );
  assert.deepEqual(bulkFirst, { added: 1, updated: 0, skipped: 1 });

  const bulkUpdate = examStore.bulkImportFaculty(
    [
      {
        staffId: 'FAC-RBAC-02',
        name: 'Prof. Arun Kumar (Senior)',
        email: 'arun.k@panimalar.ac.in',
        password: 'Rotated@2026',
        assignedSubjectIds: [subOut.id],
        assignedSections: ['C', 'D'],
      },
    ],
    { updateExisting: true }
  );
  assert.deepEqual(bulkUpdate, { added: 0, updated: 1, skipped: 0 });
  const updatedBulkFac = examStore
    .getState()
    .faculty.find((f) => f.staffId === 'FAC-RBAC-02');
  assert.equal(updatedBulkFac?.name, 'Prof. Arun Kumar (Senior)');
  assert.equal(updatedBulkFac?.sessionVersion, 2);

  // 6. Faculty scoped retake approval vs out-of-scope rejection
  const stuA = examStore.addStudent({
    name: 'Scoped Student A',
    studentId: 'PEC-RBAC-A1',
    email: 'rbac.a1@pec.edu',
    department: 'AI & Data Science',
    year: 'Year 3',
    section: 'A',
  });
  const examIn = examStore.addExam({
    title: 'In-Scope ML Exam',
    subjectId: subIn.id,
    subjectName: subIn.name,
    description: 'In-scope exam',
    instructions: 'Follow rules',
    scheduledDate: '2026-05-01',
    startTime: '09:00',
    durationMinutes: 45,
    totalMarks: 20,
    passingMarks: 10,
    status: 'Published',
    webcamProctoring: false,
    assignedCohorts: ['A', 'B'],
    assignedStudentIds: [stuA.id],
  });
  const examOut = examStore.addExam({
    title: 'Out-of-Scope OS Exam',
    subjectId: subOut.id,
    subjectName: subOut.name,
    description: 'Out-of-scope exam',
    instructions: 'Follow rules',
    scheduledDate: '2026-05-01',
    startTime: '11:00',
    durationMinutes: 45,
    totalMarks: 20,
    passingMarks: 10,
    status: 'Published',
    webcamProctoring: false,
    assignedCohorts: ['A'],
    assignedStudentIds: [stuA.id],
  });

  // Finish one attempt in each exam so retake requests can be created
  const attIn = examStore.startOrResumeAttempt(examIn.id, stuA.id, true)!;
  examStore.submitAttempt(attIn.id);
  const attOut = examStore.startOrResumeAttempt(examOut.id, stuA.id, true)!;
  examStore.submitAttempt(attOut.id);

  (examStore as any).state.currentUser = {
    id: stuA.id,
    name: stuA.name,
    email: stuA.email,
    role: 'student',
    studentId: stuA.studentId,
    section: stuA.section,
  };
  const reqIn = await examStore.submitRetakeRequest(
    examIn.id,
    'Network disconnected during in-scope lab exam.'
  );
  const reqOut = await examStore.submitRetakeRequest(
    examOut.id,
    'Network disconnected during out-of-scope lab exam.'
  );
  assert.equal(reqIn.ok, true);
  assert.equal(reqOut.ok, true);

  // Switch active session to Faculty (assigned subIn + sections A, B) — strictly VIEW-ONLY
  (examStore as any).state.currentUser = {
    id: created.id,
    name: created.name,
    email: created.email,
    role: 'faculty',
    staffId: created.staffId,
    assignedSubjectIds: [subIn.id],
    assignedSections: ['A', 'B'],
  };

  // Faculty cannot approve, reject, revoke, or directly unlock retakes (even for in-scope subjects/sections)
  const outApprove = examStore.approveRetakeRequest(reqOut.request!.id, 'Trying out-of-scope');
  assert.equal(outApprove.ok, false);
  assert.match(outApprove.error || '', /view-only/i);

  const inApprove = examStore.approveRetakeRequest(
    reqIn.request!.id,
    'Trying in-scope approval as Faculty'
  );
  assert.equal(inApprove.ok, false);
  assert.match(inApprove.error || '', /view-only/i);

  const inReject = examStore.rejectRetakeRequest(reqIn.request!.id, 'Trying reject');
  assert.equal(inReject.ok, false);
  assert.match(inReject.error || '', /view-only/i);

  const directUnlock = examStore.grantDirectRetake(stuA.id, examIn.id, 'Trying direct unlock');
  assert.equal(directUnlock.ok, false);
  assert.match(directUnlock.error || '', /view-only/i);

  const stillPendingRecord = examStore
    .getState()
    .retakeRequests.find((r) => r.id === reqIn.request!.id);
  assert.equal(stillPendingRecord?.status, 'pending');

  // Faculty cannot mutate exams, questions, grades, or published results
  const examCountBefore = examStore.getState().exams.length;
  examStore.updateExam(examIn.id, { title: 'Tampered By Faculty' });
  assert.equal(
    examStore.getState().exams.find((e) => e.id === examIn.id)?.title,
    'In-Scope ML Exam'
  );
  examStore.deleteExam(examIn.id);
  assert.equal(examStore.getState().exams.length, examCountBefore);

  const qCountBefore = examStore.getState().questions.length;
  examStore.addQuestion({
    examId: examIn.id,
    subjectId: subIn.id,
    type: 'mcq',
    text: 'Blocked Faculty Question',
    marks: 5,
    difficulty: 'Easy',
  });
  assert.equal(examStore.getState().questions.length, qCountBefore);

  const feedbackBefore = examStore
    .getState()
    .attempts.find((a) => a.id === attIn.id)?.overallFeedback;
  examStore.publishAttemptResult(attIn.id, 'Blocked Faculty Publish');
  assert.equal(
    examStore.getState().attempts.find((a) => a.id === attIn.id)?.overallFeedback,
    feedbackBefore
  );

  // 7. Super Admin retains full control: can approve retake and delete faculty with tombstone
  (examStore as any).state.currentUser = {
    id: 'admin-super',
    name: 'Super Admin',
    email: 'admin@pec.edu',
    role: 'admin',
  };
  const adminApprove = examStore.approveRetakeRequest(
    reqIn.request!.id,
    'Approved by Super Admin'
  );
  assert.equal(adminApprove.ok, true);
  assert.equal(
    examStore.getState().retakeRequests.find((r) => r.id === reqIn.request!.id)?.status,
    'approved'
  );

  examStore.deleteFaculty(created.id);
  assert.equal(
    examStore.getState().faculty.some((f) => f.id === created.id),
    false
  );
  assert.ok(examStore.getState().deletedIds?.includes(created.id));
});

test('escapeCsvCell neutralizes spreadsheet formula prefixes and sanitizeClientUrl blocks unsafe schemes', async () => {
  const { escapeCsvCell, sanitizeClientUrl } = await import('./csvSafe.ts');

  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+2+3'), `"'` + `+2+3"`);
  assert.equal(escapeCsvCell('-10'), `"'` + `-10"`);
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('  =HYPERLINK("http://evil")'), `"'  =HYPERLINK(""http://evil"")"`);
  assert.equal(escapeCsvCell('Normal "Quoted", Cell'), `"Normal ""Quoted"", Cell"`);
  assert.equal(escapeCsvCell(null), '""');
  assert.equal(escapeCsvCell(98.5), '"98.5"');

  assert.equal(sanitizeClientUrl('https://panimalar.ac.in/portal'), 'https://panimalar.ac.in/portal');
  assert.equal(sanitizeClientUrl('http://example.com'), 'http://example.com/');
  assert.equal(sanitizeClientUrl('/assets/panimalar-crest.png'), '/assets/panimalar-crest.png');
  assert.equal(sanitizeClientUrl('panimalar.ac.in'), 'https://panimalar.ac.in/');
  assert.equal(sanitizeClientUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeClientUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeClientUrl('//evil.example/phish'), '');
  assert.equal(sanitizeClientUrl(''), '');
});

test('serverPrivacy blocks Facebook/Instagram previewers, search crawlers, scanners, and enforces optional country allowlists', async () => {
  const {
    checkBlockedBotUserAgent,
    isSocialMediaReferrer,
    normalizeCountryCodeList,
    evaluateCountryAccess,
  } = await import('../../serverPrivacy.ts');

  // Social link previewers (Facebook, Instagram, Meta, WhatsApp, Twitter) are blocked
  assert.deepEqual(
    checkBlockedBotUserAgent('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'),
    { blocked: true, reason: 'social-preview-bot' }
  );
  assert.deepEqual(
    checkBlockedBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Instagram 301.0.0.21.111'),
    { blocked: true, reason: 'social-preview-bot' }
  );
  assert.deepEqual(
    checkBlockedBotUserAgent('meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)'),
    { blocked: true, reason: 'social-preview-bot' }
  );

  // Search crawlers & scanners are blocked
  assert.deepEqual(
    checkBlockedBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'),
    { blocked: true, reason: 'search-crawler' }
  );
  assert.deepEqual(
    checkBlockedBotUserAgent('sqlmap/1.7.11#stable'),
    { blocked: true, reason: 'scanner-bot' }
  );

  // Normal desktop & mobile browsers remain allowed
  assert.deepEqual(
    checkBlockedBotUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    ),
    { blocked: false }
  );

  // Social referrers detected accurately
  assert.equal(isSocialMediaReferrer('https://l.instagram.com/'), true);
  assert.equal(isSocialMediaReferrer('https://lm.facebook.com/l.php?u=test'), true);
  assert.equal(isSocialMediaReferrer('https://panimalar.ac.in/portal'), false);
  assert.equal(isSocialMediaReferrer(''), false);

  // Country code normalization & geo allowlist enforcement
  assert.deepEqual(normalizeCountryCodeList('in, us, IN, bad, 123'), ['IN', 'US']);
  assert.deepEqual(
    evaluateCountryAccess({
      enforce: true,
      allowedCountries: ['IN'],
      headers: { 'x-appengine-country': 'IN' },
    }),
    { allowed: true, detectedCountry: 'IN' }
  );
  assert.deepEqual(
    evaluateCountryAccess({
      enforce: true,
      allowedCountries: ['IN'],
      headers: { 'cf-ipcountry': 'US' },
    }),
    { allowed: false, detectedCountry: 'US' }
  );
  // Missing proxy country header stays allowed so local/preview admin access is never locked out
  assert.deepEqual(
    evaluateCountryAccess({
      enforce: true,
      allowedCountries: ['IN'],
      headers: {},
    }),
    { allowed: true, detectedCountry: null }
  );
  assert.deepEqual(
    evaluateCountryAccess({
      enforce: false,
      allowedCountries: ['IN'],
      headers: { 'cf-ipcountry': 'DE' },
    }),
    { allowed: true, detectedCountry: 'DE' }
  );
});

test('serverCodeRunner executes Java with Scanner, BufferedReader, custom class names, collections, and integer math', async () => {
  const {
    getNativeCompilerCapabilities,
    runCodeWithCustomInput,
    runCodeAgainstTestCases,
    detectJavaMainClassName,
    checkSandboxSafety,
  } = await import('../../serverCodeRunner.ts');

  // 1. Capabilities include Java and no longer expose TypeScript
  const caps = getNativeCompilerCapabilities();
  const capIds = caps.map((c) => c.id);
  assert.deepEqual(capIds, ['c', 'cpp', 'java', 'python', 'javascript', 'sql']);
  const javaCap = caps.find((c) => c.id === 'java');
  assert.ok(javaCap && javaCap.available === true);

  // 2. Main class auto-detection works for arbitrary class names & multi-class files
  assert.equal(
    detectJavaMainClassName(`
      class Helper { int x; }
      public class Solution {
        public static void main(String[] args) {}
      }
    `),
    'Solution'
  );

  // 3. Scanner + test-case grading with hidden test case redaction
  const scannerCode = `
    import java.util.Scanner;
    public class Solution {
      public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        int rev = 0;
        while (n > 0) {
          rev = rev * 10 + (n % 10);
          n /= 10;
        }
        System.out.println(rev);
      }
    }
  `;
  const gradeRes = await runCodeAgainstTestCases(
    scannerCode,
    'java',
    [
      { id: 'j1', input: '1234', expectedOutput: '4321', isHidden: false },
      { id: 'j2', input: '905', expectedOutput: '509', isHidden: true },
    ],
    10,
    true
  );
  assert.equal(gradeRes.compiled, true);
  assert.equal(gradeRes.passedCount, 2);
  assert.equal(gradeRes.awardedMarks, 10);
  assert.equal(gradeRes.results[1].input, 'Hidden');

  // 4. BufferedReader + InputStreamReader + StringTokenizer + Arrays.sort + printf
  const brCode = `
    import java.io.*;
    import java.util.*;
    class FastReaderApp {
      public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        int n = Integer.parseInt(br.readLine().trim());
        StringTokenizer st = new StringTokenizer(br.readLine());
        int[] arr = new int[n];
        int sum = 0;
        for (int i = 0; i < n; i++) {
          arr[i] = Integer.parseInt(st.nextToken());
          sum += arr[i];
        }
        Arrays.sort(arr);
        double avg = (double) sum / n;
        System.out.printf("%d %.2f\\n", arr[n - 1], avg);
      }
    }
  `;
  const brRes = await runCodeWithCustomInput(brCode, 'java', '4\n10 2 35 13');
  assert.equal(brRes.compiled, true);
  assert.equal(brRes.exitCode, 0);
  assert.equal(brRes.stdout.trim(), '35 15.00');

  // 5. Collections (HashMap, ArrayList, StringBuilder) + static helper recursion
  const colCode = `
    import java.util.*;
    public class WordStats {
      static int fib(int n) {
        if (n <= 1) return n;
        return fib(n - 1) + fib(n - 2);
      }
      public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        String word = sc.next();
        int k = sc.nextInt();
        HashMap<Character, Integer> freq = new HashMap<>();
        for (char c : word.toCharArray()) {
          freq.put(c, freq.getOrDefault(c, 0) + 1);
        }
        StringBuilder sb = new StringBuilder(word);
        System.out.println(sb.reverse().toString() + " " + freq.get('a') + " " + fib(k));
      }
    }
  `;
  const colRes = await runCodeWithCustomInput(colCode, 'java', 'banana 7');
  assert.equal(colRes.compiled, true);
  assert.equal(colRes.exitCode, 0);
  assert.equal(colRes.stdout.trim(), 'ananab 3 13');

  // 6. Compilation error reported cleanly when main() is missing
  const badRes = await runCodeWithCustomInput(
    `public class Broken { void hello() { System.out.println("hi"); } }`,
    'java',
    ''
  );
  assert.equal(badRes.compiled, false);
  assert.ok(badRes.compilationError && /main/i.test(badRes.compilationError));

  // 7. Security guard blocks Java host/process/file/network/reflection escapes
  assert.ok(
    checkSandboxSafety(
      `class Hack { public static void main(String[] a) throws Exception { Runtime.getRuntime().exec("ls"); } }`,
      'java'
    )?.includes('Sandbox Security Restriction')
  );
  assert.ok(
    checkSandboxSafety(
      `import java.io.File; class Hack { public static void main(String[] a) { new File("/etc/passwd"); } }`,
      'java'
    )?.includes('Sandbox Security Restriction')
  );
  assert.ok(
    checkSandboxSafety(
      `import java.net.Socket; class Hack { public static void main(String[] a) {} }`,
      'java'
    )?.includes('Sandbox Security Restriction')
  );
  assert.ok(
    checkSandboxSafety(
      `class Hack { public static void main(String[] a) { System.getenv("SECRET"); } }`,
      'java'
    )?.includes('Sandbox Security Restriction')
  );
});

test('questionPaperParser migrates legacy TypeScript tags to JavaScript and preserves Java questions', () => {
  const samplePaper = `
1. [Programming] [10 Marks] [Language: typescript] Write a program to double an input number.
Sample Input: 5
Sample Output: 10

2. [Programming] [15 Marks] [Language: java] Write a Java program to print the square of a number.
Sample Input: 4
Sample Output: 16
`;
  const parsed = parseQuestionsFromText(samplePaper);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].type, 'programming');
  assert.equal(parsed[0].programmingLanguage, 'javascript');
  assert.equal(parsed[1].type, 'programming');
  assert.equal(parsed[1].programmingLanguage, 'java');
});

test('certificate QR payload, theme colors, and collision-free certificate serial numbering behave consistently', async () => {
  const { getCertificateQrThemeColor, buildCertificateQrText } = await import(
    '../services/qrGenerator.ts'
  );
  const { examStore } = await import('../services/examStore.ts');

  // 1. Theme-matched QR colors cover all 4 certificate accent themes
  assert.equal(getCertificateQrThemeColor('emerald'), '#064E3B');
  assert.equal(getCertificateQrThemeColor('blue'), '#1E3A8A');
  assert.equal(getCertificateQrThemeColor('amber'), '#92400E');
  assert.equal(getCertificateQrThemeColor('indigo'), '#312E81');

  // 2. QR payload includes serial, section, score, and verification status
  const qrText = buildCertificateQrText({
    certificateNumber: 'EF-2026-0042',
    studentName: 'Asha',
    studentRegId: '2025PECAI042',
    section: 'Section B',
    examTitle: 'Midterm Coding Exam',
    subjectName: 'Java Programming',
    scoreText: '48 / 50 (96%)',
    grade: 'A+ (Distinction)',
    issuedAt: '2026-11-15',
    verifiedAt: '2026-11-15',
    verificationStatus: 'VERIFIED & ACTIVE CREDENTIAL',
  });
  assert.ok(qrText.includes('EF-2026-0042'));
  assert.ok(qrText.includes('Section: Section B'));
  assert.ok(qrText.includes('48 / 50 (96%)'));
  assert.ok(qrText.includes('VERIFIED & ACTIVE CREDENTIAL'));

  // 3. Deleting an issued certificate never produces a duplicate serial number on next issuance
  const firstCert = examStore.ensureCertificateIssued(
    {
      id: 'att-cert-test-1',
      examId: 'exam-cert-test',
      examTitle: 'Certificate Unit Test Exam',
      subjectName: 'CS101',
      studentId: 'stu-cert-test-1',
      studentName: 'Test Student One',
      studentRegId: '2025CERT',
      studentEmail: 'cert@student.edu',
      startedAt: '2026-11-15T10:00:00.000Z',
      questionOrder: [],
      markedForReview: [],
      violationCount: 0,
      totalScore: 95,
      maxScore: 100,
      percentage: 95,
      mcqScore: 95,
      descriptiveScore: 0,
      codingScore: 0,
      status: 'published',
      passed: true,
      answers: {},
    },
    true
  );
  const secondCert = examStore.ensureCertificateIssued(
    {
      id: 'att-cert-test-2',
      examId: 'exam-cert-test',
      examTitle: 'Certificate Unit Test Exam',
      subjectName: 'CS101',
      studentId: 'stu-cert-test-2',
      studentName: 'Test Student Two',
      studentRegId: '2025CERT02',
      studentEmail: 'cert2@student.edu',
      startedAt: '2026-11-15T10:00:00.000Z',
      questionOrder: [],
      markedForReview: [],
      violationCount: 0,
      totalScore: 85,
      maxScore: 100,
      percentage: 85,
      mcqScore: 85,
      descriptiveScore: 0,
      codingScore: 0,
      status: 'published',
      passed: true,
      answers: {},
    },
    true
  );
  assert.notEqual(firstCert.certificateNumber, secondCert.certificateNumber);

  assert.equal(examStore.deleteCertificate(firstCert.id, firstCert.attemptId), true);
  const thirdCert = examStore.ensureCertificateIssued(
    {
      id: 'att-cert-test-3',
      examId: 'exam-cert-test',
      examTitle: 'Certificate Unit Test Exam',
      subjectName: 'CS101',
      studentId: 'stu-cert-test-3',
      studentName: 'Test Student Three',
      studentRegId: '2025CERT03',
      studentEmail: 'cert3@student.edu',
      startedAt: '2026-11-15T10:00:00.000Z',
      questionOrder: [],
      markedForReview: [],
      violationCount: 0,
      totalScore: 72,
      maxScore: 100,
      percentage: 72,
      mcqScore: 72,
      descriptiveScore: 0,
      codingScore: 0,
      status: 'published',
      passed: true,
      answers: {},
    },
    true
  );
  assert.notEqual(thirdCert.certificateNumber, secondCert.certificateNumber);
  assert.equal(thirdCert.grade, 'B+ (Merit)');

  // Clean up test certificates from in-memory store
  examStore.deleteCertificate(secondCert.id, secondCert.attemptId);
  examStore.deleteCertificate(thirdCert.id, thirdCert.attemptId);
});

test('normalizeCertificateTemplate upgrades legacy templates to parchment PDF format with optional verification toggles disabled by default', async () => {
  const {
    DEFAULT_CERTIFICATE_TEMPLATE,
    normalizeCertificateTemplate,
    parseCertificateRichSegments,
    resolveCertificateTemplateText,
  } = await import('./certificateTemplateDefaults.ts');

  const upgraded = normalizeCertificateTemplate({
    institutionName: 'Old Institution',
    certificateTitle: 'Old Merit Certificate',
    accentTheme: 'emerald',
    showQrCode: true,
  });

  assert.equal(upgraded.templateRevision, 2);
  assert.equal(upgraded.accentTheme, 'parchment');
  assert.equal(upgraded.institutionName, 'PANIMALAR ENGINEERING COLLEGE');
  assert.equal(upgraded.certificateTitle, 'CERTIFICATE');
  assert.equal(upgraded.certificateSubtitle, 'OF PARTICIPATION');
  assert.equal(upgraded.showQrCode, false);
  assert.equal(upgraded.showSerialId, false);
  assert.equal(upgraded.showScoreAndGrade, false);
  assert.equal(upgraded.showRemarks, false);

  const customV2 = normalizeCertificateTemplate({
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    templateRevision: 2,
    institutionName: 'Custom College',
    bodyTextTemplate: 'Completed *{{examTitle}}* on _{{date}}_.',
    showQrCode: true,
    showSerialId: true,
  });

  assert.equal(customV2.institutionName, 'Custom College');
  assert.equal(customV2.showQrCode, true);
  assert.equal(customV2.showSerialId, true);
  assert.equal(customV2.showScoreAndGrade, false);

  const resolved = resolveCertificateTemplateText(customV2.bodyTextTemplate, {
    examTitle: 'AI Studio Workshop',
    issuedAt: '2026-12-17',
  });
  assert.equal(resolved, 'Completed *AI Studio Workshop* on _2026-12-17_.');

  const segments = parseCertificateRichSegments(resolved);
  assert.deepEqual(segments, [
    { text: 'Completed ', bold: false, italic: false },
    { text: 'AI Studio Workshop', bold: true, italic: false },
    { text: ' on ', bold: false, italic: false },
    { text: '2026-12-17', bold: false, italic: true },
    { text: '.', bold: false, italic: false },
  ]);
});

test('certificate typography and dark ink controls normalize safely and guarantee dark print contrast', async () => {
  const {
    DEFAULT_CERTIFICATE_TEMPLATE,
    CERTIFICATE_HEADING_INK_SWATCHES,
    CERTIFICATE_BODY_INK_SWATCHES,
    normalizeCertificateTemplate,
    resolveCertificateTypography,
  } = await import('./certificateTemplateDefaults.ts');

  // Backward-compatible v2 template without new typography fields
  const legacyV2 = normalizeCertificateTemplate({
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    templateRevision: 2,
    fontTheme: undefined,
    bodyFontSize: undefined,
    headingColor: undefined,
    bodyColor: undefined,
  });
  assert.equal(legacyV2.templateRevision, 2);
  assert.equal(legacyV2.fontTheme, 'classic');
  assert.equal(legacyV2.bodyFontSize, 'md');
  assert.equal(legacyV2.headingColor, 'theme');
  assert.equal(legacyV2.bodyColor, 'theme');

  // Rejects invalid/bright/non-allowlisted values cleanly
  const sanitized = normalizeCertificateTemplate({
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    templateRevision: 2,
    fontTheme: 'comic-sans' as never,
    bodyFontSize: 'huge' as never,
    headingColor: '#FF00FF',
    bodyColor: '#FFFFFF',
  });
  assert.equal(sanitized.fontTheme, 'classic');
  assert.equal(sanitized.bodyFontSize, 'md');
  assert.equal(sanitized.headingColor, 'theme');
  assert.equal(sanitized.bodyColor, 'theme');

  // Preserves valid selections (case-insensitive hex)
  const custom = normalizeCertificateTemplate({
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    templateRevision: 2,
    fontTheme: 'modern',
    bodyFontSize: 'lg',
    headingColor: '#0f214a',
    bodyColor: '#111827',
  });
  assert.equal(custom.fontTheme, 'modern');
  assert.equal(custom.bodyFontSize, 'lg');
  assert.equal(custom.headingColor, '#0F214A');
  assert.equal(custom.bodyColor, '#111827');

  const resolvedDefault = resolveCertificateTypography(legacyV2, {
    headingColor: '#0D3B2E',
    bodyColor: '#1E293B',
  });
  assert.equal(resolvedDefault.headingColor, '#0D3B2E');
  assert.equal(resolvedDefault.bodyColor, '#1E293B');
  assert.equal(resolvedDefault.bodySize.previewPx, 14);
  assert.equal(resolvedDefault.bodySize.canvasPx, 22);

  const resolvedCustom = resolveCertificateTypography(custom, {
    headingColor: '#0D3B2E',
    bodyColor: '#1E293B',
  });
  assert.equal(resolvedCustom.headingColor, '#0F214A');
  assert.equal(resolvedCustom.bodyColor, '#111827');
  assert.equal(resolvedCustom.bodySize.previewPx, 16);
  assert.equal(resolvedCustom.bodySize.canvasPx, 25);

  // Every custom heading & body ink swatch must be deep dark (>= 10:1 vs parchment #FBF9ED)
  const relativeLuminance = (hex: string) => {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const lin = (c: number) =>
      c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const parchmentLum = relativeLuminance('#FBF9ED');
  for (const sw of [
    ...CERTIFICATE_HEADING_INK_SWATCHES,
    ...CERTIFICATE_BODY_INK_SWATCHES,
  ]) {
    if (!sw.swatchHex) continue;
    const contrast =
      (parchmentLum + 0.05) / (relativeLuminance(sw.swatchHex) + 0.05);
    assert.ok(
      contrast >= 10,
      `Expected dark ink ${sw.label} (${sw.swatchHex}) to have >= 10:1 contrast vs parchment, got ${contrast.toFixed(2)}`
    );
  }
});

test('isAttemptEligibleForCertificate and examStore issue Participant certificates for submitted-eligible exams even below passing marks', async () => {
  const { examStore, isAttemptEligibleForCertificate } = await import(
    '../services/examStore.ts'
  );

  const exams = [
    { id: 'ex-passed-only', certificateEligibility: 'passed' as const },
    { id: 'ex-participation', certificateEligibility: 'submitted' as const },
  ];

  assert.equal(
    isAttemptEligibleForCertificate(
      { examId: 'ex-passed-only', passed: false, status: 'submitted' },
      exams
    ),
    false
  );
  assert.equal(
    isAttemptEligibleForCertificate(
      { examId: 'ex-participation', passed: false, status: 'in-progress' },
      exams
    ),
    false
  );
  assert.equal(
    isAttemptEligibleForCertificate(
      { examId: 'ex-participation', passed: false, status: 'submitted' },
      exams
    ),
    true
  );

  const participantCert = examStore.ensureCertificateIssued(
    {
      id: 'att-participation-test-1',
      examId: 'ex-participation',
      examTitle: 'AI Studio Unleashed 2026',
      subjectName: 'AI & DS',
      studentId: 'stu-part-1',
      studentName: 'Participation Candidate',
      studentRegId: '2026PART01',
      studentEmail: 'part@student.edu',
      startedAt: '2026-12-15T10:00:00.000Z',
      submittedAt: '2026-12-15T11:00:00.000Z',
      questionOrder: [],
      markedForReview: [],
      violationCount: 0,
      totalScore: 20,
      maxScore: 100,
      percentage: 20,
      mcqScore: 20,
      descriptiveScore: 0,
      codingScore: 0,
      status: 'submitted',
      passed: false,
      answers: {},
    },
    true
  );

  assert.equal(participantCert.grade, 'Participant');
  assert.equal(participantCert.publishedToStudent, true);
  examStore.deleteCertificate(participantCert.id, participantCert.attemptId);
});




