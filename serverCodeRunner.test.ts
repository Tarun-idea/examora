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

test('All 6 compilers: Python stdlib imports, JS/TS input + /dev/stdin, C++ std::remove, SQL, and sandbox escapes', async () => {
  resetDetectedToolchainsCache();

  // 1. Python 3 stdlib package imports (re, json, collections, statistics, decimal, fractions, typing, dataclasses, csv, base64)
  const pyStdlib = await runCodeAgainstTestCases(
    `import re, json, collections, statistics, decimal, fractions, typing, dataclasses, csv, base64, heapq, itertools
nums = [int(x) for x in re.findall(r'-?\\d+', input())]
print(json.dumps({"sum": sum(nums), "mean": int(statistics.mean(nums))}))`,
    'python',
    [{ id: 'py-1', input: '10, 20, 30', expectedOutput: '{"sum": 60, "mean": 20}', isHidden: false }],
    10,
    false
  );
  assert.equal(pyStdlib.compiled, true, pyStdlib.compilationError);
  assert.equal(pyStdlib.passedCount, 1, JSON.stringify(pyStdlib.results));

  // Python sandbox must STILL block listing host directories outside tmpDir/stdlib
  const pyEscape = await runCodeWithCustomInput(
    `import os\nprint(os.listdir('/'))`,
    'python',
    ''
  );
  assert.equal(pyEscape.compiled, false);
  assert.match(pyEscape.compilationError || '', /Sandbox Security Restriction/i);

  // Even dynamic getattr(os, 'listdir')('/') is blocked by the runtime audit hook
  const pyAuditEscape = await runCodeWithCustomInput(
    `import os\nfn = getattr(os, 'list' + 'dir')\nprint(fn('/'))`,
    'python',
    ''
  );
  assert.notEqual(pyAuditEscape.exitCode, 0);
  assert.match(pyAuditEscape.stderr || '', /Sandbox Security Restriction/i);

  // 2. JavaScript: INPUT, lowercase input, and fs.readFileSync('/dev/stdin')
  const jsLowerInput = await runCodeAgainstTestCases(
    `const [a, b] = input.trim().split(/\\s+/).map(Number);\nconsole.log(a + b);`,
    'javascript',
    [{ id: 'js-1', input: '14 28', expectedOutput: '42', isHidden: false }],
    10,
    false
  );
  assert.equal(jsLowerInput.compiled, true, jsLowerInput.compilationError);
  assert.equal(jsLowerInput.passedCount, 1, JSON.stringify(jsLowerInput.results));

  const jsDevStdin = await runCodeAgainstTestCases(
    `const fs = require('fs');\nconst [a, b] = fs.readFileSync('/dev/stdin', 'utf8').trim().split(/\\s+/).map(Number);\nconsole.log(a * b);`,
    'javascript',
    [{ id: 'js-2', input: '6 7', expectedOutput: '42', isHidden: false }],
    10,
    false
  );
  assert.equal(jsDevStdin.compiled, true, jsDevStdin.compilationError);
  assert.equal(jsDevStdin.passedCount, 1, JSON.stringify(jsDevStdin.results));

  // JS sandbox must STILL block reading host files outside tmpDir
  const jsEscape = await runCodeWithCustomInput(
    `const fs = require('fs');\nconsole.log(fs.readFileSync('/app/applet/package.json', 'utf8'));`,
    'javascript',
    ''
  );
  assert.notEqual(jsEscape.exitCode, 0);
  assert.match(jsEscape.stderr || '', /ERR_ACCESS_DENIED|restricted/i);

  // 3. Java: auto-detected main class + Scanner execution
  const javaScanner = await runCodeAgainstTestCases(
    `import java.util.*;\npublic class Solution {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    System.out.println(sc.nextInt() + sc.nextInt());\n  }\n}`,
    'java',
    [{ id: 'java-1', input: '19 23', expectedOutput: '42', isHidden: false }],
    10,
    false
  );
  assert.equal(javaScanner.compiled, true, javaScanner.compilationError);
  assert.equal(javaScanner.passedCount, 1, JSON.stringify(javaScanner.results));

  // 4. C++ STL std::remove() must NOT trigger false-positive filesystem restriction
  const cppStdRemove = await runCodeAgainstTestCases(
    `#include <iostream>\n#include <string>\n#include <algorithm>\nusing namespace std;\nint main() {\n  string s;\n  cin >> s;\n  s.erase(std::remove(s.begin(), s.end(), 'a'), s.end());\n  cout << s;\n  return 0;\n}`,
    'cpp',
    [{ id: 'cpp-1', input: 'banana', expectedOutput: 'bnn', isHidden: false }],
    10,
    false
  );
  assert.equal(cppStdRemove.compiled, true, cppStdRemove.compilationError);
  assert.equal(cppStdRemove.passedCount, 1, JSON.stringify(cppStdRemove.results));

  // Bare C remove("/tmp/foo") must STILL be blocked
  const cRemoveEscape = await runCodeWithCustomInput(
    `#include <stdio.h>\nint main(){ remove("/tmp/foo"); return 0; }`,
    'c',
    ''
  );
  assert.equal(cRemoveEscape.compiled, false);
  assert.match(cRemoveEscape.compilationError || '', /Sandbox Security Restriction/i);

  // 5. SQL: input_values + CREATE/INSERT/SELECT
  const sqlRes = await runCodeAgainstTestCases(
    `SELECT CAST(SUM(num) AS INTEGER) FROM input_values;`,
    'sql',
    [{ id: 'sql-1', input: '15 27', expectedOutput: '42', isHidden: false }],
    10,
    false
  );
  assert.equal(sqlRes.compiled, true, sqlRes.compilationError);
  assert.equal(sqlRes.passedCount, 1, JSON.stringify(sqlRes.results));

  // 6. C++ JSCPP fallback <algorithm> sort/min/max/reverse
  configureToolchainsForTests({ candidates: { c: [], cpp: [], python: [] } });
  try {
    const fallbackAlgo = await runCodeAgainstTestCases(
      `#include <iostream>\n#include <algorithm>\nusing namespace std;\nint main(){ int a[3]={9,1,5}; sort(a, a+3); cout << a[0] << " " << a[1] << " " << a[2]; return 0; }`,
      'cpp',
      [{ id: 'fb-1', input: '', expectedOutput: '1 5 9', isHidden: false }],
      10,
      false
    );
    assert.equal(fallbackAlgo.compiled, true, fallbackAlgo.compilationError);
    assert.equal(fallbackAlgo.passedCount, 1, JSON.stringify(fallbackAlgo.results));
  } finally {
    resetDetectedToolchainsCache();
  }
});

test('Security hardening: JS/TS blocks obfuscated network/module bypasses and Pyodide blocks JS bridge escapes', async () => {
  resetDetectedToolchainsCache();

  // 1. JS/TS: obfuscated require('ht' + 'tp') must be blocked at runtime by Module._load allowlist
  const jsHttpBypass = await runCodeWithCustomInput(
    `const m = require('ht' + 'tp'); console.log(typeof m);`,
    'javascript',
    ''
  );
  assert.notEqual(jsHttpBypass.exitCode, 0);
  assert.match(jsHttpBypass.stderr || '', /Sandbox Security Restriction/i);

  // 2. JS/TS: obfuscated globalThis['fe' + 'tch'] and process['getBuiltin' + 'Module'] must be undefined
  const jsNetGlobals = await runCodeWithCustomInput(
    `console.log(typeof globalThis['fe' + 'tch'], typeof process['getBuiltin' + 'Module']);`,
    'javascript',
    ''
  );
  assert.equal(jsNetGlobals.exitCode, 0, jsNetGlobals.stderr);
  assert.equal(jsNetGlobals.stdout.trim(), 'undefined undefined');

  // 3. Python (Pyodide WASM fallback): static + dynamic JS-bridge imports and sys.modules['js'] must be blocked
  configureToolchainsForTests({ candidates: { c: [], cpp: [], python: [] } });
  try {
    const pyStaticBridge = await runCodeWithCustomInput(
      `import js\nprint(js)`,
      'python',
      ''
    );
    assert.equal(pyStaticBridge.compiled, false);
    assert.match(pyStaticBridge.compilationError || '', /Sandbox Security Restriction/i);

    const pyDynamicBridge = await runCodeWithCustomInput(
      `imp = __builtins__['__imp' + 'ort__']\nmod = imp('j' + 's')\nprint(mod)`,
      'python',
      ''
    );
    assert.notEqual(pyDynamicBridge.exitCode, 0);
    assert.match(pyDynamicBridge.stderr || '', /Sandbox Security Restriction/i);

    const pySysModulesCheck = await runCodeWithCustomInput(
      `import sys\nprint(('j' + 's') in sys.modules, ('pyo' + 'dide_js') in sys.modules)`,
      'python',
      ''
    );
    assert.equal(pySysModulesCheck.exitCode, 0, pySysModulesCheck.stderr);
    assert.equal(pySysModulesCheck.stdout.trim(), 'False False');
  } finally {
    resetDetectedToolchainsCache();
  }
});

test('Java sandbox regression: literal String.replace, integer division edge cases, and subclass member inheritance', async () => {
  resetDetectedToolchainsCache();

  // 1. String.replace must treat '.' and '+' as literals (not regex), while replaceAll uses regex
  const replaceRes = await runCodeWithCustomInput(
    `public class Main {
      public static void main(String[] args) {
        System.out.println("a.b.c".replace(".", "-"));
        System.out.println("a+b+c".replace("+", "*"));
        System.out.println("item123and45".replaceAll("[0-9]+", "#"));
      }
    }`,
    'java',
    ''
  );
  assert.equal(replaceRes.compiled, true, replaceRes.compilationError);
  assert.equal(replaceRes.exitCode, 0, replaceRes.stderr);
  assert.equal(replaceRes.stdout.trim(), 'a-b-c\na*b*c\nitem#and#');

  // 2. Integer division on int[] elements, /=, literal-only division, .length/.size(), while preserving (double) & float literals
  const divRes = await runCodeWithCustomInput(
    `import java.util.*;
    public class Main {
      public static void main(String[] args) {
        int[] a = {7, 9, 11};
        a[1] /= 2;
        String s = "hello";
        ArrayList<Integer> list = new ArrayList<>();
        list.add(1); list.add(2); list.add(3); list.add(4); list.add(5);
        int sum = 5, n = 2;
        double avg = (double) sum / n;
        System.out.println((a[0] / 2) + " " + a[1] + " " + (a[2] / 3) + " " + (7 / 2) + " " + (7 / 2.0) + " " + (a.length / 2) + " " + (s.length() / 2) + " " + (list.size() / 2) + " " + avg);
      }
    }`,
    'java',
    ''
  );
  assert.equal(divRes.compiled, true, divRes.compilationError);
  assert.equal(divRes.exitCode, 0, divRes.stderr);
  assert.equal(divRes.stdout.trim(), '3 4 3 3 3.5 1 2 2 2.5');

  // 3. Subclass bare access to inherited parent fields and methods (single and multi-level extends)
  const inheritRes = await runCodeWithCustomInput(
    `class Animal {
      String name;
      Animal(String name) { this.name = name; }
      String tag() { return "[" + name + "]"; }
    }
    class Dog extends Animal {
      Dog(String name) { super(name); }
      String speak() { return name + ":woof " + tag(); }
    }
    class Puppy extends Dog {
      Puppy(String name) { super(name); }
      String yip() { return name + ":yip " + tag(); }
    }
    public class Main {
      public static void main(String[] args) {
        Puppy p = new Puppy("Rex");
        System.out.println(p.speak() + " | " + p.yip());
      }
    }`,
    'java',
    ''
  );
  assert.equal(inheritRes.compiled, true, inheritRes.compilationError);
  assert.equal(inheritRes.exitCode, 0, inheritRes.stderr);
  assert.equal(inheritRes.stdout.trim(), 'Rex:woof [Rex] | Rex:yip [Rex]');
});


