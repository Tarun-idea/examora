import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCStandardFlag,
  resolveCppStandardFlag,
  formatStandardLabel,
  getNativeCompilerCapabilities,
  runCodeAgainstTestCases,
  runCodeWithCustomInput,
  configureToolchainsForTests,
  resetDetectedToolchainsCache,
} from './serverCodeRunner.ts';

test('resolveCStandardFlag selects gnu23 on GCC 14/15 and gnu2x on GCC 12/13', () => {
  assert.equal(resolveCStandardFlag(15), '-std=gnu23');
  assert.equal(resolveCStandardFlag(14), '-std=gnu23');
  assert.equal(resolveCStandardFlag(13), '-std=gnu2x');
  assert.equal(resolveCStandardFlag(12), '-std=gnu2x');

  // Safely adapts gnu23/c23 overrides when running on GCC 12
  assert.equal(resolveCStandardFlag(12, 'gnu23'), '-std=gnu2x');
  assert.equal(resolveCStandardFlag(12, 'c23'), '-std=c2x');
  assert.equal(resolveCStandardFlag(15, 'c23'), '-std=c23');
  assert.equal(resolveCStandardFlag(15, '-std=gnu17'), '-std=gnu17');

  // Rejects unsafe/unknown standard overrides
  assert.equal(resolveCStandardFlag(15, 'gnu23; rm -rf /'), '-std=gnu23');
  assert.equal(resolveCStandardFlag(12, 'invalid'), '-std=gnu2x');
});

test('resolveCppStandardFlag selects gnu++23 on G++ 12 through 15 and validates allowlist', () => {
  assert.equal(resolveCppStandardFlag(15), '-std=gnu++23');
  assert.equal(resolveCppStandardFlag(12), '-std=gnu++23');
  assert.equal(resolveCppStandardFlag(11), '-std=gnu++20');
  assert.equal(resolveCppStandardFlag(15, 'c++23'), '-std=c++23');
  assert.equal(resolveCppStandardFlag(12, 'gnu++17'), '-std=gnu++17');
  assert.equal(resolveCppStandardFlag(15, 'bad;flag'), '-std=gnu++23');
});

test('formatStandardLabel produces concise C/C++ standard names', () => {
  assert.equal(formatStandardLabel('-std=gnu23', false), 'C23');
  assert.equal(formatStandardLabel('-std=gnu2x', false), 'C23');
  assert.equal(formatStandardLabel('-std=c17', false), 'C17');
  assert.equal(formatStandardLabel('-std=gnu11', false), 'C11');
  assert.equal(formatStandardLabel('-std=gnu++23', true), 'C++23');
  assert.equal(formatStandardLabel('-std=c++20', true), 'C++20');
  assert.equal(formatStandardLabel('-std=gnu++17', true), 'C++17');
});

test('getNativeCompilerCapabilities exposes all 6 compilers with real availability and no host paths', () => {
  resetDetectedToolchainsCache();
  const caps = getNativeCompilerCapabilities();
  assert.equal(caps.length, 6);
  const cCap = caps.find((c) => c.id === 'c');
  const cppCap = caps.find((c) => c.id === 'cpp');
  const pyCap = caps.find((c) => c.id === 'python');
  assert.ok(cCap && cCap.available, 'C capability present and available');
  assert.ok(cppCap && cppCap.available, 'C++ capability present and available');
  assert.ok(pyCap && pyCap.available, 'Python capability present and available');
  assert.equal(cCap.standard, 'C23');
  assert.equal(cppCap.standard, 'C++23');
  assert.match(cCap.compilerLabel, /^GCC \d+\.\d+ \(C23 Native\)$/);
  assert.match(cppCap.compilerLabel, /^G\+\+ \d+\.\d+ \(C\+\+23 Native\)$/);
  assert.match(pyCap.compilerLabel, /^Python 3\.\d+ \(Native Runtime\)$/);
  assert.ok(!JSON.stringify(caps).includes('/usr/bin'), 'Never expose host binary paths');
});

test('Compiler present: C Hello World compiles and runs cleanly', async () => {
  resetDetectedToolchainsCache();
  const helloWorldC = `#include<stdio.h>
int main(){
    printf("Hello, World!\\n");
    return 0;
}`;
  const outcome = await runCodeAgainstTestCases(
    helloWorldC,
    'c',
    [{ id: 'tc-1', input: '-', expectedOutput: 'Hello, World!', isHidden: false }],
    10,
    false
  );
  assert.equal(outcome.ok, true);
  assert.equal(outcome.compiled, true, outcome.compilationError);
  assert.equal(outcome.passedCount, 1);
  assert.equal(outcome.totalCount, 1);
  assert.equal(outcome.results[0]?.actualOutput, 'Hello, World!');
  assert.equal(outcome.results[0]?.passed, true);
  assert.match(outcome.compilerLabel, /^GCC \d+\.\d+ \(C23 Native\)$/);
});

test('Published Node-only runtime (no gcc/g++/python3): built-in sandbox fallback runs C, C++, and Python cleanly with honest labels', async () => {
  configureToolchainsForTests({
    candidates: {
      c: ['/nonexistent/gcc-15', '/nonexistent/gcc'],
      cpp: ['/nonexistent/g++-15', '/nonexistent/g++'],
      python: ['/nonexistent/python3'],
    },
  });
  try {
    const caps = getNativeCompilerCapabilities();
    const cCap = caps.find((c) => c.id === 'c')!;
    const cppCap = caps.find((c) => c.id === 'cpp')!;
    const pyCap = caps.find((c) => c.id === 'python')!;

    assert.equal(cCap.available, true);
    assert.equal(cCap.compilerLabel, 'C (Built-in Sandbox)');
    assert.ok(!/GCC 12\.2/i.test(cCap.compilerLabel), 'Must not fake GCC 12.2 when using sandbox');

    assert.equal(cppCap.available, true);
    assert.equal(cppCap.compilerLabel, 'C++ (Built-in Sandbox)');

    assert.equal(pyCap.available, true);
    assert.equal(pyCap.compilerLabel, 'Python 3 (WASM Sandbox)');

    // 1. Exact student Hello World C fixture (previously failed with spawn /usr/bin/gcc ENOENT)
    const helloWorldC = `#include<stdio.h>
int main(){
    printf("Hello, World!\\n");
    return 0;
}`;
    const helloRes = await runCodeAgainstTestCases(
      helloWorldC,
      'c',
      [{ id: 'tc-1', input: '-', expectedOutput: 'Hello, World!', isHidden: false }],
      10,
      false
    );
    assert.equal(helloRes.ok, true);
    assert.equal(helloRes.compiled, true, helloRes.compilationError);
    assert.equal(helloRes.passedCount, 1);
    assert.equal(helloRes.results[0]?.actualOutput, 'Hello, World!');
    assert.equal(helloRes.compilerLabel, 'C (Built-in Sandbox)');

    // 2. C arrays + scanf(&a[i]) + float formatting + void main()
    const arraySumC = `#include <stdio.h>
void main() {
    int n, a[50], sum = 0;
    scanf("%d", &n);
    for (int i = 0; i < n; i++) {
        scanf("%d", &a[i]);
        sum += a[i];
    }
    double avg = (double)sum / n;
    printf("Sum = %d, Avg = %.2f\\n", sum, avg);
}`;
    const arrRes = await runCodeAgainstTestCases(
      arraySumC,
      'c',
      [
        { id: 'tc-a', input: '4\n10 20 30 40', expectedOutput: 'Sum = 100, Avg = 25.00', isHidden: false },
        { id: 'tc-b', input: '3\n1 2 4', expectedOutput: 'Sum = 7, Avg = 2.33', isHidden: true },
      ],
      10,
      false
    );
    assert.equal(arrRes.compiled, true, arrRes.compilationError);
    assert.equal(arrRes.passedCount, 2, JSON.stringify(arrRes.results));

    // 3. C syntax error reported cleanly (no ENOENT)
    const badC = await runCodeWithCustomInput('#include <stdio.h>\nint main(){ printf("oops" return 0; }', 'c', '');
    assert.equal(badC.compiled, false);
    assert.ok(badC.compilationError && !/ENOENT/i.test(badC.compilationError));

    // 4. C infinite loop terminates cleanly via timeout
    const loopC = await runCodeWithCustomInput('#include <stdio.h>\nint main(){ while(1){} return 0; }', 'c', '');
    assert.equal(loopC.timedOut, true);
    assert.match(loopC.stderr, /Time Limit Exceeded/i);

    // 5. C++ cin/cout
    const cppRes = await runCodeAgainstTestCases(
      `#include <iostream>\nusing namespace std;\nint main(){ int x, y; cin >> x >> y; cout << x * y << endl; return 0; }`,
      'cpp',
      [{ id: 'tc-cpp', input: '6 7', expectedOutput: '42', isHidden: false }],
      10,
      false
    );
    assert.equal(cppRes.compiled, true, cppRes.compilationError);
    assert.equal(cppRes.passedCount, 1);

    // 6. Python 3 WASM (Pyodide) runs stdin/stdout + catches SyntaxError
    const pyRes = await runCodeAgainstTestCases(
      `a = int(input())\nb = int(input())\nprint(a + b)`,
      'python',
      [
        { id: 'tc-p1', input: '12\n30', expectedOutput: '42', isHidden: false },
        { id: 'tc-p2', input: '-5\n9', expectedOutput: '4', isHidden: true },
      ],
      10,
      false
    );
    assert.equal(pyRes.compiled, true, pyRes.compilationError);
    assert.equal(pyRes.passedCount, 2, JSON.stringify(pyRes.results));
    assert.equal(pyRes.compilerLabel, 'Python 3 (WASM Sandbox)');

    const badPy = await runCodeWithCustomInput('def broken(\n  print(1)', 'python', '');
    assert.equal(badPy.compiled, false);
    assert.match(badPy.compilationError || '', /SyntaxError/i);
  } finally {
    resetDetectedToolchainsCache();
  }
});

test('Compiler missing (native & fallback disabled): reports unavailable honestly and returns clear config error before spawn (no fake GCC 12.2 or raw ENOENT)', async () => {
  configureToolchainsForTests({
    candidates: {
      c: ['/nonexistent/gcc-15', '/nonexistent/gcc'],
      cpp: ['/nonexistent/g++-15', '/nonexistent/g++'],
      python: ['/nonexistent/python3'],
    },
    disableFallback: true,
  });
  try {
    const caps = getNativeCompilerCapabilities();
    const cCap = caps.find((c) => c.id === 'c')!;
    const cppCap = caps.find((c) => c.id === 'cpp')!;
    const pyCap = caps.find((c) => c.id === 'python')!;
    const jsCap = caps.find((c) => c.id === 'javascript')!;

    assert.equal(cCap.available, false);
    assert.equal(cCap.version, null);
    assert.equal(cCap.standard, null);
    assert.ok(!/12\.2|GCC \d/i.test(cCap.compilerLabel), `Must not fabricate GCC version: ${cCap.compilerLabel}`);
    assert.ok(!/12\.2|GCC \d/i.test(cCap.label), `Must not fabricate GCC UI label: ${cCap.label}`);

    assert.equal(cppCap.available, false);
    assert.equal(cppCap.version, null);
    assert.ok(!/12\.2|G\+\+ \d/i.test(cppCap.compilerLabel));

    assert.equal(pyCap.available, false);
    assert.equal(pyCap.version, null);
    assert.ok(!/3\.11/i.test(pyCap.compilerLabel));

    // Node-backed languages remain available
    assert.equal(jsCap.available, true);

    const helloWorldC = `#include<stdio.h>\nint main(){ printf("Hello, World!\\n"); return 0; }`;
    const tcOutcome = await runCodeAgainstTestCases(
      helloWorldC,
      'c',
      [{ id: 'tc-1', input: '-', expectedOutput: 'Hello, World!', isHidden: false }],
      10,
      false
    );
    assert.equal(tcOutcome.ok, true);
    assert.equal(tcOutcome.compiled, false);
    assert.equal(tcOutcome.passedCount, 0);
    assert.equal(tcOutcome.totalCount, 1);
    assert.equal(tcOutcome.awardedMarks, 0);
    assert.equal(tcOutcome.compilerLabel, 'C Compiler Unavailable');
    assert.ok(tcOutcome.compilationError, 'Must return clear configuration error');
    assert.match(tcOutcome.compilationError!, /not installed on this server runtime/i);
    assert.ok(!/ENOENT|spawn /i.test(tcOutcome.compilationError!), `Must not emit raw spawn ENOENT: ${tcOutcome.compilationError}`);

    const customC = await runCodeWithCustomInput(helloWorldC, 'c', '');
    assert.equal(customC.ok, true);
    assert.equal(customC.compiled, false);
    assert.match(customC.compilationError || '', /not installed on this server runtime/i);
    assert.ok(!/ENOENT|spawn /i.test(customC.compilationError || ''));

    const customCpp = await runCodeWithCustomInput('#include <iostream>\nint main(){}', 'cpp', '');
    assert.equal(customCpp.compiled, false);
    assert.match(customCpp.compilationError || '', /C\+\+ compiler \(g\+\+\) is not installed/i);
    assert.ok(!/ENOENT|spawn /i.test(customCpp.compilationError || ''));

    const customPy = await runCodeWithCustomInput('print("hi")', 'python', '');
    assert.equal(customPy.compiled, false);
    assert.match(customPy.compilationError || '', /Python 3 runtime \(python3\) is not installed/i);
    assert.ok(!/ENOENT|spawn /i.test(customPy.compilationError || ''));
  } finally {
    resetDetectedToolchainsCache();
  }
});

test('C compiler runs modern C23 features alongside college compatibility shims', async () => {
  resetDetectedToolchainsCache();
  const c23Code = `
#include <stdio.h>
#include <conio.h>

void main() {
  int mask = 0b101010;
  int thousand = 1'000;
  [[maybe_unused]] int unused = 0;
  int n;
  clrscr();
  printf("Enter n: ");
  scanf("%d", &n);
  if (n < 0) {
    printf("Neg");
    return;
  }
  printf("Result = %d", mask + thousand + n);
  getch();
}
`;
  const outcome = await runCodeAgainstTestCases(
    c23Code,
    'c',
    [
      { id: '1', input: '8', expectedOutput: '1050', isHidden: false },
      { id: '2', input: '-1', expectedOutput: 'Neg', isHidden: true },
    ],
    10,
    false
  );
  assert.equal(outcome.compiled, true, outcome.compilationError);
  assert.equal(outcome.passedCount, 2);
  assert.match(outcome.compilerLabel, /C23 Native/);
});

test('C++ compiler runs C++23 features alongside college void main() compatibility', async () => {
  resetDetectedToolchainsCache();
  const cpp23Code = `
#include <bits/stdc++.h>
using namespace std;

void main() {
  string s;
  cin >> s;
  if (s.contains("flow")) {
    cout << "YES";
    return;
  }
  cout << "NO";
}
`;
  const outcome = await runCodeAgainstTestCases(
    cpp23Code,
    'cpp',
    [
      { id: '1', input: 'examflow', expectedOutput: 'YES', isHidden: false },
      { id: '2', input: 'hello', expectedOutput: 'NO', isHidden: true },
    ],
    10,
    false
  );
  assert.equal(outcome.compiled, true, outcome.compilationError);
  assert.equal(outcome.passedCount, 2);
  assert.match(outcome.compilerLabel, /C\+\+23 Native/);
});
