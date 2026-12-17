import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import type { ProgrammingLanguage, TestCase, TestCaseResult } from './src/utils/examLogic.ts';

const nodeRequire = createRequire(import.meta.url);
const SANDBOX_WORKER_PATH = fileURLToPath(
  new URL('./serverSandboxWorker.mjs', import.meta.url)
);

const MAX_CODE_BYTES = 64 * 1024; // 64 KB source code limit
const MAX_STDIN_BYTES = 64 * 1024; // 64 KB stdin limit
const MAX_OUTPUT_BYTES = 64 * 1024; // 64 KB stdout/stderr cap per run
const COMPILE_TIMEOUT_MS = 12000; // 12s max compile time (handles concurrent javac/g++ cold starts)
const RUN_TIMEOUT_MS = 2000; // 2s max execution time per test case
const MAX_TEST_CASES = 25;

export interface SingleRunOutcome {
  ok: boolean;
  compiled: boolean;
  compilerLabel: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  executionTimeMs: number;
  compilationError?: string;
}

export interface TestCasesRunOutcome {
  ok: boolean;
  compiled: boolean;
  compilerLabel: string;
  results: TestCaseResult[];
  awardedMarks: number;
  maxMarks: number;
  passedCount: number;
  totalCount: number;
  compilationError?: string;
}

export interface CompilerCapabilityInfo {
  id: ProgrammingLanguage;
  label: string;
  shortLabel: string;
  compilerLabel: string;
  available: boolean;
  version: string | null;
  standard: string | null;
  unavailableReason?: string;
}

interface DetectedNativeBinary {
  available: boolean;
  mode: 'native' | 'sandbox' | 'unavailable';
  binaryPath: string | null;
  runtimePath?: string | null;
  majorVersion: number | null;
  fullVersion: string | null;
  shortVersion: string | null;
  standardFlag: string | null;
  standardLabel: string | null;
  compilerLabel: string;
  uiLabel: string;
  unavailableReason: string | null;
}

export interface ToolchainProbeOverrides {
  env?: NodeJS.ProcessEnv;
  candidates?: Partial<Record<'c' | 'cpp' | 'java' | 'python', string[]>>;
  disableFallback?: boolean;
}

function isSandboxPackageAvailable(pkgName: 'JSCPP' | 'pyodide'): boolean {
  if (!fs.existsSync(SANDBOX_WORKER_PATH)) return false;
  if (!process.execPath || !isExecutableAbsoluteFile(process.execPath)) return false;
  try {
    nodeRequire.resolve(pkgName);
    return true;
  } catch {
    return false;
  }
}

export const ALLOWED_C_STANDARDS = new Set<string>([
  'gnu23',
  'c23',
  'gnu2x',
  'c2x',
  'gnu17',
  'c17',
  'gnu11',
  'c11',
]);

export const ALLOWED_CPP_STANDARDS = new Set<string>([
  'gnu++23',
  'c++23',
  'gnu++20',
  'c++20',
  'gnu++17',
  'c++17',
]);

export function resolveCStandardFlag(
  majorVersion: number,
  envOverride?: string
): string {
  const cleaned = String(envOverride || '')
    .trim()
    .toLowerCase()
    .replace(/^-std=/, '');
  if (cleaned && ALLOWED_C_STANDARDS.has(cleaned)) {
    // GCC 12-13 spell C23 as gnu2x/c2x; GCC 14+ (including GCC 15) accept gnu23/c23
    if (majorVersion < 14 && (cleaned === 'gnu23' || cleaned === 'c23')) {
      return `-std=${cleaned === 'c23' ? 'c2x' : 'gnu2x'}`;
    }
    return `-std=${cleaned}`;
  }
  return majorVersion >= 14 ? '-std=gnu23' : '-std=gnu2x';
}

export function resolveCppStandardFlag(
  majorVersion: number,
  envOverride?: string
): string {
  const cleaned = String(envOverride || '')
    .trim()
    .toLowerCase()
    .replace(/^-std=/, '');
  if (cleaned && ALLOWED_CPP_STANDARDS.has(cleaned)) {
    if (majorVersion < 12 && (cleaned === 'gnu++23' || cleaned === 'c++23')) {
      return `-std=${cleaned === 'c++23' ? 'c++20' : 'gnu++20'}`;
    }
    return `-std=${cleaned}`;
  }
  return majorVersion >= 12 ? '-std=gnu++23' : '-std=gnu++20';
}

export function formatStandardLabel(stdFlag: string, isCpp: boolean): string {
  const val = String(stdFlag || '').replace(/^-std=/, '').toLowerCase();
  if (isCpp) {
    if (val.includes('23')) return 'C++23';
    if (val.includes('20')) return 'C++20';
    return 'C++17';
  }
  if (val.includes('23') || val.includes('2x')) return 'C23';
  if (val.includes('17')) return 'C17';
  return 'C11';
}

function isExecutableAbsoluteFile(candidate: string): boolean {
  if (!candidate || !path.isAbsolute(candidate)) return false;
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function readGccFullVersion(binaryPath: string): string | null {
  for (const flag of ['-dumpfullversion', '-dumpversion']) {
    try {
      const out = execFileSync(binaryPath, [flag], {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (/^\d+(?:\.\d+){0,2}/.test(out)) {
        return out.match(/^\d+(?:\.\d+){0,2}/)![0];
      }
    } catch {
      // try next flag
    }
  }
  return null;
}

function resolveCandidatesOnPath(
  binaryNames: string[],
  pathEnv?: string
): string[] {
  const dirs = String(pathEnv || '')
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter((d) => d.length > 0 && path.isAbsolute(d));
  const out: string[] = [];
  for (const name of binaryNames) {
    for (const dir of dirs) {
      const full = path.join(dir, name);
      if (!out.includes(full)) out.push(full);
    }
  }
  return out;
}

function readPythonFullVersion(binaryPath: string): string | null {
  try {
    const out = execFileSync(binaryPath, ['--version'], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const match = out.match(/Python\s+(3\.\d+(?:\.\d+)?)/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function readJavaVersion(javacPath: string): string | null {
  try {
    const out = execFileSync(javacPath, ['-version'], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const match = out.match(/(\d+(?:\.\d+){0,2})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function detectJavaMainClassName(code: string): string {
  const stripped = (code || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');

  const classHeaderRe =
    /(?:^|[;}\n])\s*(?:(?:public|private|protected|abstract|final|static|strictfp)\s+)*class\s+([A-Za-z_]\w*)[^{]*\{/g;
  let publicClass: string | null = null;
  let firstClass: string | null = null;
  let m: RegExpExecArray | null;

  while ((m = classHeaderRe.exec(stripped)) !== null) {
    const name = m[1];
    if (!firstClass) firstClass = name;
    if (/\bpublic\b/.test(m[0]) && !publicClass) publicClass = name;

    const openBrace = m.index + m[0].length - 1;
    let depth = 0;
    let closeBrace = -1;
    for (let i = openBrace; i < stripped.length; i++) {
      if (stripped[i] === '{') depth++;
      else if (stripped[i] === '}') {
        depth--;
        if (depth === 0) {
          closeBrace = i;
          break;
        }
      }
    }
    if (closeBrace !== -1) {
      const body = stripped.slice(openBrace + 1, closeBrace);
      if (
        /\b(?:public\s+static|static\s+public)\s+void\s+main\s*\(\s*String\b/.test(
          body
        )
      ) {
        return name;
      }
    }
  }

  return publicClass || firstClass || 'Main';
}

function detectGccFamilyBinary(
  kind: 'c' | 'cpp',
  overrides?: ToolchainProbeOverrides
): DetectedNativeBinary {
  const isCpp = kind === 'cpp';
  const env = overrides?.env || process.env;
  const envPathKey = isCpp ? 'EXAMFLOW_GXX_PATH' : 'EXAMFLOW_GCC_PATH';
  const envStdKey = isCpp ? 'EXAMFLOW_CPP_STD' : 'EXAMFLOW_C_STD';
  const envPath = String(env[envPathKey] || '').trim();
  const familyName = isCpp ? 'G++' : 'GCC';
  const langName = isCpp ? 'C++' : 'C';
  const binShort = isCpp ? 'g++' : 'gcc';

  let orderedCandidates: string[];
  if (overrides?.candidates && Array.isArray(overrides.candidates[kind])) {
    orderedCandidates = [...overrides.candidates[kind]!];
  } else {
    const defaultCandidates = isCpp
      ? [
          '/usr/bin/g++-15',
          '/usr/local/bin/g++-15',
          '/opt/gcc-15/bin/g++',
          '/usr/bin/g++-14',
          '/usr/local/bin/g++-14',
          '/usr/bin/g++-13',
          '/usr/local/bin/g++-13',
          '/usr/bin/g++',
          '/usr/local/bin/g++',
        ]
      : [
          '/usr/bin/gcc-15',
          '/usr/local/bin/gcc-15',
          '/opt/gcc-15/bin/gcc',
          '/usr/bin/gcc-14',
          '/usr/local/bin/gcc-14',
          '/usr/bin/gcc-13',
          '/usr/local/bin/gcc-13',
          '/usr/bin/gcc',
          '/usr/local/bin/gcc',
        ];
    const pathCandidates = resolveCandidatesOnPath(
      isCpp
        ? ['g++-15', 'g++-14', 'g++-13', 'g++']
        : ['gcc-15', 'gcc-14', 'gcc-13', 'gcc'],
      env.PATH
    );

    orderedCandidates = [];
    if (envPath) {
      if (isExecutableAbsoluteFile(envPath)) {
        orderedCandidates.push(envPath);
      } else {
        console.warn(
          `[ExamFlow] ${envPathKey}="${envPath}" is not an executable absolute file; falling back to auto-detected ${familyName}.`
        );
      }
    }
    for (const c of [...defaultCandidates, ...pathCandidates]) {
      if (!orderedCandidates.includes(c)) orderedCandidates.push(c);
    }
  }

  for (const cand of orderedCandidates) {
    if (!isExecutableAbsoluteFile(cand)) continue;
    const ver = readGccFullVersion(cand);
    if (!ver) continue;
    const majorVersion = Number.parseInt(ver.split('.')[0], 10);
    if (!Number.isFinite(majorVersion)) continue;
    const parts = ver.split('.');
    const shortVersion =
      parts.length >= 2 ? `${parts[0]}.${parts[1]}` : `${majorVersion}`;
    const standardFlag = isCpp
      ? resolveCppStandardFlag(majorVersion, env[envStdKey])
      : resolveCStandardFlag(majorVersion, env[envStdKey]);
    const standardLabel = formatStandardLabel(standardFlag, isCpp);
    return {
      available: true,
      mode: 'native',
      binaryPath: cand,
      majorVersion,
      fullVersion: ver,
      shortVersion,
      standardFlag,
      standardLabel,
      compilerLabel: `${familyName} ${shortVersion} (${standardLabel} Native)`,
      uiLabel: `${langName} (${familyName} ${shortVersion} · ${standardLabel})`,
      unavailableReason: null,
    };
  }

  if (!overrides?.disableFallback && isSandboxPackageAvailable('JSCPP')) {
    return {
      available: true,
      mode: 'sandbox',
      binaryPath: null,
      majorVersion: null,
      fullVersion: 'JSCPP 2.0',
      shortVersion: '2.0',
      standardFlag: null,
      standardLabel: isCpp ? 'C++ Sandbox' : 'C Sandbox',
      compilerLabel: `${langName} (Built-in Sandbox)`,
      uiLabel: `${langName} (Built-in Sandbox)`,
      unavailableReason: null,
    };
  }

  return {
    available: false,
    mode: 'unavailable',
    binaryPath: null,
    majorVersion: null,
    fullVersion: null,
    shortVersion: null,
    standardFlag: null,
    standardLabel: null,
    compilerLabel: `${langName} Compiler Unavailable`,
    uiLabel: `${langName} (Unavailable)`,
    unavailableReason: `${langName} compiler (${binShort}) is not installed on this server runtime. Deploy using the project Dockerfile (which installs gcc, g++, and python3) or configure ${envPathKey} on a host with ${familyName} installed.`,
  };
}

function detectPythonBinary(
  overrides?: ToolchainProbeOverrides
): DetectedNativeBinary {
  const env = overrides?.env || process.env;
  const envPathKey = 'EXAMFLOW_PYTHON_PATH';
  const envPath = String(env[envPathKey] || '').trim();

  let orderedCandidates: string[];
  if (overrides?.candidates && Array.isArray(overrides.candidates.python)) {
    orderedCandidates = [...overrides.candidates.python];
  } else {
    const defaultCandidates = [
      '/usr/bin/python3',
      '/usr/local/bin/python3',
      '/usr/bin/python',
      '/usr/local/bin/python',
    ];
    const pathCandidates = resolveCandidatesOnPath(['python3', 'python'], env.PATH);
    orderedCandidates = [];
    if (envPath) {
      if (isExecutableAbsoluteFile(envPath)) {
        orderedCandidates.push(envPath);
      } else {
        console.warn(
          `[ExamFlow] ${envPathKey}="${envPath}" is not an executable absolute file; falling back to auto-detected Python 3.`
        );
      }
    }
    for (const c of [...defaultCandidates, ...pathCandidates]) {
      if (!orderedCandidates.includes(c)) orderedCandidates.push(c);
    }
  }

  for (const cand of orderedCandidates) {
    if (!isExecutableAbsoluteFile(cand)) continue;
    const ver = readPythonFullVersion(cand);
    if (!ver) continue;
    const parts = ver.split('.');
    const majorVersion = Number.parseInt(parts[0], 10) || 3;
    const shortVersion =
      parts.length >= 2 ? `${parts[0]}.${parts[1]}` : `${majorVersion}`;
    return {
      available: true,
      mode: 'native',
      binaryPath: cand,
      majorVersion,
      fullVersion: ver,
      shortVersion,
      standardFlag: null,
      standardLabel: 'Python 3',
      compilerLabel: `Python ${shortVersion} (Native Runtime)`,
      uiLabel: `Python 3 (${shortVersion} Native)`,
      unavailableReason: null,
    };
  }

  if (!overrides?.disableFallback && isSandboxPackageAvailable('pyodide')) {
    return {
      available: true,
      mode: 'sandbox',
      binaryPath: null,
      majorVersion: 3,
      fullVersion: 'Pyodide WASM',
      shortVersion: '3',
      standardFlag: null,
      standardLabel: 'Python 3',
      compilerLabel: 'Python 3 (WASM Sandbox)',
      uiLabel: 'Python 3 (WASM Sandbox)',
      unavailableReason: null,
    };
  }

  return {
    available: false,
    mode: 'unavailable',
    binaryPath: null,
    majorVersion: null,
    fullVersion: null,
    shortVersion: null,
    standardFlag: null,
    standardLabel: null,
    compilerLabel: 'Python 3 Runtime Unavailable',
    uiLabel: 'Python 3 (Unavailable)',
    unavailableReason:
      'Python 3 runtime (python3) is not installed on this server runtime. Deploy using the project Dockerfile (which installs gcc, g++, and python3) or configure EXAMFLOW_PYTHON_PATH on a host with Python 3 installed.',
  };
}

function detectJavaBinary(overrides?: ToolchainProbeOverrides): DetectedNativeBinary {
  const env = overrides?.env || process.env;
  const envJavacPath = String(env.EXAMFLOW_JAVAC_PATH || '').trim();
  const envJavaPath = String(env.EXAMFLOW_JAVA_PATH || '').trim();
  const javaHome = String(env.JAVA_HOME || '').trim();

  let orderedCandidates: string[];
  if (overrides?.candidates && Array.isArray(overrides.candidates.java)) {
    orderedCandidates = [...overrides.candidates.java];
  } else {
    const defaultCandidates = [
      ...(javaHome ? [path.join(javaHome, 'bin', 'javac')] : []),
      '/usr/bin/javac',
      '/usr/local/bin/javac',
      '/opt/java/openjdk/bin/javac',
      ...resolveCandidatesOnPath(['javac'], env.PATH),
    ];
    orderedCandidates = [
      ...(envJavacPath ? [envJavacPath] : []),
      ...defaultCandidates,
    ];
  }

  const seen = new Set<string>();
  for (const candidate of orderedCandidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (!isExecutableAbsoluteFile(candidate)) continue;

    // Pair javac with sibling java runtime (or explicit EXAMFLOW_JAVA_PATH / PATH)
    const siblingJava = path.join(path.dirname(candidate), 'java');
    const runtimeCandidates = [
      ...(envJavaPath ? [envJavaPath] : []),
      siblingJava,
      '/usr/bin/java',
      '/usr/local/bin/java',
      ...resolveCandidatesOnPath(['java'], env.PATH),
    ];
    const resolvedJava = runtimeCandidates.find((p) => isExecutableAbsoluteFile(p));
    if (!resolvedJava) continue;

    const fullVersion = readJavaVersion(candidate) || '21';
    const majorMatch = fullVersion.match(/^(\d+)/);
    const majorNum = majorMatch ? parseInt(majorMatch[1], 10) : 21;
    const shortVersion = String(majorNum);

    return {
      available: true,
      mode: 'native',
      binaryPath: candidate,
      runtimePath: resolvedJava,
      majorVersion: majorNum,
      fullVersion,
      shortVersion,
      standardFlag: null,
      standardLabel: `OpenJDK ${shortVersion}`,
      compilerLabel: `OpenJDK ${fullVersion} (Native)`,
      uiLabel: `Java (OpenJDK ${shortVersion} Native)`,
      unavailableReason: null,
    };
  }

  if (
    !overrides?.disableFallback &&
    fs.existsSync(SANDBOX_WORKER_PATH) &&
    Boolean(process.execPath && isExecutableAbsoluteFile(process.execPath))
  ) {
    return {
      available: true,
      mode: 'sandbox',
      binaryPath: SANDBOX_WORKER_PATH,
      runtimePath: null,
      majorVersion: 17,
      fullVersion: '17 (Built-in Sandbox)',
      shortVersion: '17',
      standardFlag: null,
      standardLabel: 'Java 17 (Sandbox)',
      compilerLabel: 'Java (Built-in Sandbox)',
      uiLabel: 'Java (Built-in Sandbox)',
      unavailableReason: null,
    };
  }

  return {
    available: false,
    mode: 'unavailable',
    binaryPath: null,
    runtimePath: null,
    majorVersion: null,
    fullVersion: null,
    shortVersion: null,
    standardFlag: null,
    standardLabel: null,
    compilerLabel: 'Java (Unavailable)',
    uiLabel: 'Java (Not Installed)',
    unavailableReason:
      'Java JDK (javac/java) is not installed on this server runtime and built-in Java sandbox fallback is disabled.',
  };
}

let activeProbeOverrides: ToolchainProbeOverrides | undefined;
let cachedToolchains: {
  c: DetectedNativeBinary;
  cpp: DetectedNativeBinary;
  java: DetectedNativeBinary;
  python: DetectedNativeBinary;
} | null = null;

export function configureToolchainsForTests(
  overrides?: ToolchainProbeOverrides
): void {
  activeProbeOverrides = overrides;
  cachedToolchains = null;
}

export function resetDetectedToolchainsCache(): void {
  activeProbeOverrides = undefined;
  cachedToolchains = null;
}

function getDetectedToolchains() {
  if (!cachedToolchains) {
    cachedToolchains = {
      c: detectGccFamilyBinary('c', activeProbeOverrides),
      cpp: detectGccFamilyBinary('cpp', activeProbeOverrides),
      java: detectJavaBinary(activeProbeOverrides),
      python: detectPythonBinary(activeProbeOverrides),
    };
  }
  return cachedToolchains;
}

function getNodeRuntimeVersion(): { full: string; major: string; available: boolean } {
  const full = String(process.versions?.node || '22');
  const major = full.split('.')[0] || '22';
  const available = Boolean(process.execPath && isExecutableAbsoluteFile(process.execPath));
  return { full, major, available };
}

const NODE_BASED_COMPILER_LABELS: Partial<Record<ProgrammingLanguage, string>> = {
  javascript: `Node.js ${String(process.versions?.node || '22').split('.')[0]} (Native Runtime)`,
  sql: 'SQLite 3 (Native SQL Engine)',
};

export function getNativeCompilerCapabilities(): CompilerCapabilityInfo[] {
  const { c, cpp, java, python } = getDetectedToolchains();
  const nodeInfo = getNodeRuntimeVersion();
  return [
    {
      id: 'c',
      label: c.uiLabel,
      shortLabel: 'C',
      compilerLabel: c.compilerLabel,
      available: c.available,
      version: c.fullVersion,
      standard: c.standardLabel,
      ...(c.unavailableReason ? { unavailableReason: c.unavailableReason } : {}),
    },
    {
      id: 'cpp',
      label: cpp.uiLabel,
      shortLabel: 'C++',
      compilerLabel: cpp.compilerLabel,
      available: cpp.available,
      version: cpp.fullVersion,
      standard: cpp.standardLabel,
      ...(cpp.unavailableReason ? { unavailableReason: cpp.unavailableReason } : {}),
    },
    {
      id: 'java',
      label: java.uiLabel,
      shortLabel: 'Java',
      compilerLabel: java.compilerLabel,
      available: java.available,
      version: java.fullVersion,
      standard: java.standardLabel,
      ...(java.unavailableReason ? { unavailableReason: java.unavailableReason } : {}),
    },
    {
      id: 'python',
      label: python.uiLabel,
      shortLabel: 'Python 3',
      compilerLabel: python.compilerLabel,
      available: python.available,
      version: python.fullVersion,
      standard: python.standardLabel,
      ...(python.unavailableReason ? { unavailableReason: python.unavailableReason } : {}),
    },
    {
      id: 'javascript',
      label: `JavaScript (Node.js ${nodeInfo.major})`,
      shortLabel: 'JavaScript',
      compilerLabel: `Node.js ${nodeInfo.major} (Native Runtime)`,
      available: nodeInfo.available,
      version: nodeInfo.available ? nodeInfo.full : null,
      standard: 'ES2024',
    },
    {
      id: 'sql',
      label: 'SQL (SQLite Native)',
      shortLabel: 'SQL',
      compilerLabel: NODE_BASED_COMPILER_LABELS.sql!,
      available: nodeInfo.available,
      version: nodeInfo.available ? '3' : null,
      standard: 'SQLite 3',
    },
  ];
}

export function isNativeLanguageSupported(language: ProgrammingLanguage): boolean {
  return (
    language === 'c' ||
    language === 'cpp' ||
    language === 'java' ||
    language === 'python' ||
    Boolean(NODE_BASED_COMPILER_LABELS[language])
  );
}

function getCompilerUnavailableReason(language: ProgrammingLanguage): string | null {
  const toolchains = getDetectedToolchains();
  if (language === 'c') {
    const tc = toolchains.c;
    if (tc.mode === 'sandbox' && tc.available) return null;
    if (!tc.available || !tc.binaryPath || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return (
        tc.unavailableReason ||
        'C compiler (gcc) is not available on this server runtime.'
      );
    }
    return null;
  }
  if (language === 'cpp') {
    const tc = toolchains.cpp;
    if (tc.mode === 'sandbox' && tc.available) return null;
    if (!tc.available || !tc.binaryPath || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return (
        tc.unavailableReason ||
        'C++ compiler (g++) is not available on this server runtime.'
      );
    }
    return null;
  }
  if (language === 'java') {
    const tc = toolchains.java;
    if (tc.mode === 'sandbox' && tc.available) return null;
    if (
      !tc.available ||
      !tc.binaryPath ||
      !tc.runtimePath ||
      !isExecutableAbsoluteFile(tc.binaryPath) ||
      !isExecutableAbsoluteFile(tc.runtimePath)
    ) {
      return (
        tc.unavailableReason ||
        'Java JDK (javac/java) is not available on this server runtime.'
      );
    }
    return null;
  }
  if (language === 'python') {
    const tc = toolchains.python;
    if (tc.mode === 'sandbox' && tc.available) return null;
    if (!tc.available || !tc.binaryPath || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return (
        tc.unavailableReason ||
        'Python 3 runtime (python3) is not available on this server runtime.'
      );
    }
    return null;
  }
  return null;
}

function isSandboxFallbackActive(language: ProgrammingLanguage): boolean {
  const toolchains = getDetectedToolchains();
  if (language === 'c') return toolchains.c.mode === 'sandbox' && toolchains.c.available;
  if (language === 'cpp') return toolchains.cpp.mode === 'sandbox' && toolchains.cpp.available;
  if (language === 'java') return toolchains.java.mode === 'sandbox' && toolchains.java.available;
  if (language === 'python') {
    return toolchains.python.mode === 'sandbox' && toolchains.python.available;
  }
  return false;
}

function prepareSandboxSource(
  code: string,
  language: 'c' | 'cpp' | 'java' | 'python'
): string {
  if (language === 'python' || language === 'java') return code;
  let normalized = normalizeCStyleMain(code);
  // Strip legacy college Turbo C calls that have no effect in headless stdin/stdout exams
  normalized = normalized
    .replace(/^\s*#\s*include\s*[<"]\s*conio\.h\s*[>"]\s*$/gim, '')
    .replace(/^\s*#\s*include\s*[<"]\s*iostream\.h\s*[>"]\s*$/gim, '#include <iostream>\nusing namespace std;')
    .replace(/\bclrscr\s*\(\s*\)\s*;/g, '')
    .replace(/\bgetch\s*\(\s*\)\s*;/g, '');
  return normalized;
}

interface SandboxWorkerRunItem {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  outputExceeded: boolean;
  elapsedMs: number;
  compileError?: string | null;
}

async function runSandboxFallbackBatch(
  code: string,
  language: 'c' | 'cpp' | 'java' | 'python',
  inputs: string[],
  tmpDir: string
): Promise<{ compileError: string | null; runs: SandboxWorkerRunItem[] }> {
  const ext =
    language === 'python'
      ? 'py'
      : language === 'java'
      ? 'java'
      : language === 'cpp'
      ? 'cpp'
      : 'c';
  const srcPath = path.join(tmpDir, `main.${ext}`);
  fs.writeFileSync(srcPath, prepareSandboxSource(code, language), 'utf8');

  const batchTimeoutMs =
    language === 'python'
      ? Math.min(25000, 10000 + inputs.length * 1500)
      : Math.min(15000, 3500 + inputs.length * 1500);

  const resolvedTmpDir = fs.realpathSync(tmpDir);
  const resolvedWorkerPath = fs.realpathSync(SANDBOX_WORKER_PATH);
  const resolvedNodeModulesDir = path.resolve(path.dirname(resolvedWorkerPath), 'node_modules');
  const workerArgs =
    language === 'python'
      ? ['--no-warnings', resolvedWorkerPath, '--batch', language, srcPath]
      : [
          '--no-warnings',
          '--permission',
          `--allow-fs-read=${resolvedTmpDir}`,
          `--allow-fs-read=${resolvedWorkerPath}`,
          `--allow-fs-read=${resolvedNodeModulesDir}`,
          resolvedWorkerPath,
          '--batch',
          language,
          srcPath,
        ];

  const workerRes = await runProcessIsolated(
    process.execPath,
    workerArgs,
    {
      cwd: tmpDir,
      stdin: JSON.stringify(inputs),
      timeoutMs: batchTimeoutMs,
    }
  );

  if (workerRes.timedOut) {
    return {
      compileError: null,
      runs: inputs.map(() => ({
        stdout: '',
        stderr: 'Time Limit Exceeded (2.0s) — Check for infinite loops or missing input.',
        exitCode: 1,
        timedOut: true,
        outputExceeded: false,
        elapsedMs: RUN_TIMEOUT_MS,
      })),
    };
  }

  try {
    const parsed = JSON.parse(workerRes.stdout || '{}');
    if (parsed && Array.isArray(parsed.runs)) {
      return {
        compileError: parsed.compileError ? String(parsed.compileError) : null,
        runs: parsed.runs.map((r: any) => ({
          stdout: String(r?.stdout ?? ''),
          stderr: String(r?.stderr ?? ''),
          exitCode: typeof r?.exitCode === 'number' ? r.exitCode : 0,
          timedOut: Boolean(r?.timedOut),
          outputExceeded: Boolean(r?.outputExceeded),
          elapsedMs: Number(r?.elapsedMs || 0),
          compileError: r?.compileError ? String(r.compileError) : null,
        })),
      };
    }
  } catch {
    // Fall through to stderr reporting
  }

  const errMsg =
    sanitizeCompilerOutput(workerRes.stderr || workerRes.stdout, tmpDir) ||
    'Sandbox runtime encountered an unexpected error.';
  return {
    compileError: errMsg,
    runs: [],
  };
}

function getCompilerLabel(language: ProgrammingLanguage): string {
  if (language === 'c') return getDetectedToolchains().c.compilerLabel;
  if (language === 'cpp') return getDetectedToolchains().cpp.compilerLabel;
  if (language === 'java') return getDetectedToolchains().java.compilerLabel;
  if (language === 'python') return getDetectedToolchains().python.compilerLabel;
  return NODE_BASED_COMPILER_LABELS[language] || 'Unsupported Language';
}

export function sanitizeSourceCodeUnicode(code: string): string {
  return (code || '')
    .replace(/\r\n?/g, '\n')
    // Strip BOM and invisible zero-width characters commonly introduced by copy/paste
    .replace(/[\uFEFF\u200B\u200C\u200D\u2060]/g, '')
    // Normalize non-breaking and Unicode spaces to standard ASCII space
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    // Normalize typographic smart quotes and Unicode minus sign
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2212/g, '-');
}

function stripAccidentalLanguageHeader(code: string): string {
  return sanitizeSourceCodeUnicode(code).replace(
    /^\s*(c|cpp|c\+\+|java|python|python3|javascript|sql)\s*\r?\n/i,
    ''
  );
}

/**
 * Static pre-flight guard blocking obvious host/process/network/file-escape calls
 * inside untrusted exam submissions.
 */
export function checkSandboxSafety(
  code: string,
  language: ProgrammingLanguage
): string | null {
  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    return 'Source code exceeds the 64 KB size limit.';
  }

  // Block path/secret probing across all languages
  const universalBlocked: Array<{ pattern: RegExp; reason: string }> = [
    { pattern: /\/etc\/passwd|\/etc\/shadow|\/proc\/self|\/proc\/\d/i, reason: 'System file paths are restricted in the exam sandbox.' },
    { pattern: /\.examflow-store|firebase-applet-config|serverAuth/i, reason: 'Internal platform paths are restricted in the exam sandbox.' },
  ];
  for (const rule of universalBlocked) {
    if (rule.pattern.test(code)) {
      return `Sandbox Security Restriction: ${rule.reason}`;
    }
  }

  if (language === 'c' || language === 'cpp') {
    const cBlocked: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\bsystem\s*\(/, label: 'system()' },
      { pattern: /\bpopen\s*\(/, label: 'popen()' },
      { pattern: /\bfork\s*\(/, label: 'fork()' },
      { pattern: /\bvfork\s*\(/, label: 'vfork()' },
      { pattern: /\b(execl|execle|execlp|execv|execve|execvp|execvpe)\s*\(/, label: 'exec*()' },
      { pattern: /\bsyscall\s*\(/, label: 'syscall()' },
      { pattern: /\bsocket\s*\(/, label: 'socket()' },
      { pattern: /\b(dlopen|dlsym)\s*\(/, label: 'dynamic loader call' },
      { pattern: /\b(openat|opendir|freopen)\s*\(/, label: 'low-level file open()' },
      { pattern: /(?<![.\w>])\bopen\s*\(\s*(?:"|[^,)]+,)/, label: 'low-level POSIX open()' },
      { pattern: /\b(unlink|unlinkat|chmod|chown)\s*\(/, label: 'filesystem mutation call' },
      { pattern: /(?<![.\w>:])\b(?:remove|rename)\s*\(\s*(?:"|[^,)]+\s*(?:,\s*[^,)]+\s*)?\))/, label: 'filesystem mutation call' },
      { pattern: /\bfopen\s*\(\s*"\s*(?:\/|\.\.)/, label: 'restricted path fopen()' },
      { pattern: /#\s*(?:include|include_next|embed)\s*[<"]\s*(?:\/|\.\.|\\)/, label: 'restricted file path #include/#embed' },
      { pattern: /#\s*include\s*[<"]\s*(?:sys\/socket\.h|sys\/syscall\.h|sys\/mman\.h|sys\/stat\.h|netinet\/|arpa\/|unistd\.h|dlfcn\.h|spawn\.h|fcntl\.h|dirent\.h)/, label: 'restricted system header' },
      { pattern: /\b(?:__asm__|__asm|asm)\s*(?:volatile\s*)?\(/, label: 'inline assembly' },
    ];
    for (const rule of cBlocked) {
      if (rule.pattern.test(code)) {
        return `Sandbox Security Restriction: ${rule.label} is not allowed during examinations.`;
      }
    }
  } else if (language === 'python') {
    const pyBlocked: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\b(import\s+subprocess|from\s+subprocess\b)/, label: 'subprocess module' },
      { pattern: /\b(import\s+socket|from\s+socket\b)/, label: 'socket module' },
      { pattern: /\b(import\s+urllib|from\s+urllib\b|import\s+http\b|from\s+http\b|import\s+requests\b)/, label: 'network modules' },
      { pattern: /\b(import\s+shutil|from\s+shutil\b|import\s+ctypes|from\s+ctypes\b|import\s+pty\b|import\s+importlib|from\s+importlib\b)/, label: 'system/dynamic-loader module' },
      { pattern: /\b(import\s+js\b|from\s+js\b|import\s+pyodide\b|from\s+pyodide\b|pyodide_js|_pyodide|import\s+emscripten\b|from\s+emscripten\b)/, label: 'runtime bridge module' },
      { pattern: /\bos\s*\.\s*(system|popen|exec|spawn|fork|remove|unlink|rmdir|environ|listdir|walk|scandir)\b/, label: 'os process/file call' },
      { pattern: /\b__import__\s*\(/, label: 'dynamic __import__()' },
      { pattern: /\bopen\s*\(\s*['"]\s*(?:\/|\.\.)/, label: 'restricted file open()' },
    ];
    for (const rule of pyBlocked) {
      if (rule.pattern.test(code)) {
        return `Sandbox Security Restriction: ${rule.label} is not allowed during examinations.`;
      }
    }
  } else if (language === 'java') {
    const javaBlocked: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\bRuntime\s*\.\s*getRuntime\b/, label: 'Runtime.getRuntime()' },
      { pattern: /\bProcessBuilder\b/, label: 'ProcessBuilder' },
      { pattern: /\bjava\s*\.\s*nio\s*\.\s*file\b|\bFiles\s*\./, label: 'java.nio.file filesystem API' },
      { pattern: /\bjava\s*\.\s*io\s*\.\s*(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile)\b/, label: 'java.io file access' },
      { pattern: /\bnew\s+(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile)\s*\(/, label: 'filesystem I/O class' },
      { pattern: /\bjava\s*\.\s*net\b|\b(?:Socket|ServerSocket|DatagramSocket|HttpURLConnection|URLConnection|HttpClient)\b/, label: 'network socket/HTTP API' },
      { pattern: /\bnew\s+URL\s*\(/, label: 'URL network API' },
      { pattern: /\bjava\s*\.\s*lang\s*\.\s*reflect\b|\bClass\s*\.\s*forName\b|\bClassLoader\b|\bMethodHandles\b/, label: 'reflection/classloader API' },
      { pattern: /\bSystem\s*\.\s*(?:getenv|getProperties|getProperty|setProperty|load|loadLibrary)\s*\(/, label: 'System environment/native library call' },
      { pattern: /\b(?:ScriptEngineManager|sun\s*\.\s*misc\s*\.\s*Unsafe|jdk\s*\.\s*internal)\b/, label: 'restricted JVM internal API' },
    ];
    for (const rule of javaBlocked) {
      if (rule.pattern.test(code)) {
        return `Sandbox Security Restriction: ${rule.label} is not allowed during examinations.`;
      }
    }
  } else if (language === 'javascript') {
    const jsBlocked: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /child_process|worker_threads|\bcluster\b|\bnet\b|\bdgram\b|\btls\b|\bhttps?\b|\bhttp2\b|\bdns\b/, label: 'process/network module' },
      { pattern: /\bprocess\s*\.\s*(env|kill|binding|dlopen|mainModule|getBuiltinModule)\b/, label: 'process internals' },
      { pattern: /\b(fetch|WebSocket|XMLHttpRequest|EventSource)\s*\(/, label: 'network client call' },
      { pattern: /\bimport\s*\(/, label: 'dynamic import()' },
    ];
    for (const rule of jsBlocked) {
      if (rule.pattern.test(code)) {
        return `Sandbox Security Restriction: ${rule.label} is not allowed during examinations.`;
      }
    }
  } else if (language === 'sql') {
    const sqlBlocked: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\bATTACH\s+DATABASE\b/i, label: 'ATTACH DATABASE' },
      { pattern: /\bload_extension\s*\(/i, label: 'load_extension()' },
      { pattern: /\bPRAGMA\s+writable_schema\b/i, label: 'PRAGMA writable_schema' },
    ];
    for (const rule of sqlBlocked) {
      if (rule.pattern.test(code)) {
        return `Sandbox Security Restriction: ${rule.label} is not allowed during examinations.`;
      }
    }
  }

  return null;
}

function sanitizeCompilerOutput(text: string, tmpDir: string): string {
  if (!text) return '';
  const escapedDir = tmpDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text
    .replace(new RegExp(`${escapedDir}[/\\\\]?`, 'g'), '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function normalizeStdinForExecution(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'none') {
    return '';
  }
  // Support slash-delimited multi-line test inputs such as "5 / 1 2 3 4 5"
  const normalized = trimmed.includes(' / ')
    ? trimmed.replace(/\s+\/\s+/g, '\n')
    : trimmed;
  return normalized.replace(/\r\n/g, '\n') + '\n';
}

export function normalizeProgramOutput(str: string): string {
  return (str || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
}

function stripInteractivePromptsAndLabels(text: string): string {
  let cleaned = (text || '').replace(/\r\n/g, '\n').trim();
  // Iteratively strip leading interactive prompts such as "Enter 5 integers: " or "Enter a string:\n"
  const promptPrefixRe =
    /^(?:(?:please\s+)?(?:enter|input|give|type|provide)\b[^:\n]{0,80}:\s*)+/i;
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(promptPrefixRe, '').trim();
  }
  // Also strip prompt lines that appear on their own lines before actual output
  const lines = cleaned
    .split('\n')
    .map((line) => line.replace(promptPrefixRe, '').trim())
    .filter((line) => line.length > 0);
  return lines.join('\n').trim();
}

export function compareProgramOutputs(actual: string, expected: string): boolean {
  const normActual = normalizeProgramOutput(actual);
  const normExpected = normalizeProgramOutput(expected);
  if (normActual === normExpected) return true;

  // Support slash-separated expected multi-line outputs (e.g. "1 / 1 2 / 1 2 3")
  const slashExpandedExpected = normalizeProgramOutput(
    normExpected.replace(/\s*\/\s*/g, '\n')
  );
  if (slashExpandedExpected && normActual === slashExpandedExpected) return true;

  const flatExpected = normExpected
    .replace(/\s*\/\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const candidateActuals = [
    normActual,
    stripInteractivePromptsAndLabels(normActual),
  ].filter((v, idx, arr) => v.length > 0 && arr.indexOf(v) === idx);

  const labelPrefixRe =
    /^(?:output|result|answer|sum|area|length|reverse|reversed|factorial|fibonacci|last\s+digit|total|count|value)\s*[:=]\s*/i;
  const strippedExpected = flatExpected.replace(labelPrefixRe, '').trim();

  for (const cand of candidateActuals) {
    if (cand === normExpected) return true;
    if (slashExpandedExpected && cand === slashExpandedExpected) return true;

    const flatActual = cand.replace(/\s+/g, ' ').trim();
    if (flatActual && flatActual === flatExpected) return true;

    const strippedActual = flatActual.replace(labelPrefixRe, '').trim();
    if (strippedActual && strippedActual === strippedExpected) return true;
  }

  return false;
}

interface SpawnCapture {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  outputExceeded: boolean;
  elapsedMs: number;
}

function runProcessIsolated(
  command: string,
  args: string[],
  options: {
    cwd: string;
    stdin?: string;
    timeoutMs: number;
  }
): Promise<SpawnCapture> {
  return new Promise((resolve) => {
    const startMs = Date.now();
    const env: NodeJS.ProcessEnv = {
      PATH: '/usr/local/bin:/usr/bin:/bin',
      HOME: options.cwd,
      TMPDIR: options.cwd,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
    };

    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let outputExceeded = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd: options.cwd,
      env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    // Attach stream error handlers immediately so early-exiting student code never crashes Node with unhandled EPIPE
    child.stdin?.on('error', () => {});
    child.stdout?.on('error', () => {});
    child.stderr?.on('error', () => {});

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already exited
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, options.timeoutMs);

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode,
        timedOut,
        outputExceeded,
        elapsedMs: Math.max(1, Date.now() - startMs),
      });
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes + chunk.length > MAX_OUTPUT_BYTES) {
        const remaining = Math.max(0, MAX_OUTPUT_BYTES - stdoutBytes);
        if (remaining > 0) {
          stdoutChunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
        }
        outputExceeded = true;
        killChild();
        return;
      }
      stdoutChunks.push(chunk);
      stdoutBytes += chunk.length;
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes + chunk.length > MAX_OUTPUT_BYTES) {
        const remaining = Math.max(0, MAX_OUTPUT_BYTES - stderrBytes);
        if (remaining > 0) {
          stderrChunks.push(chunk.subarray(0, remaining));
          stderrBytes += remaining;
        }
        return;
      }
      stderrChunks.push(chunk);
      stderrBytes += chunk.length;
    });

    child.on('error', (err) => {
      stderrChunks.push(Buffer.from(err.message || 'Process execution failed'));
      finish(1);
    });

    child.on('close', (code) => {
      finish(code);
    });

    try {
      if (child.stdin && !child.stdin.destroyed && child.stdin.writable) {
        if (options.stdin && options.stdin.length > 0) {
          const safeStdin =
            Buffer.byteLength(options.stdin, 'utf8') > MAX_STDIN_BYTES
              ? options.stdin.slice(0, MAX_STDIN_BYTES)
              : options.stdin;
          child.stdin.write(safeStdin, () => {
            // ignore async EPIPE if process exited early
          });
        }
        child.stdin.end();
      }
    } catch {
      // ignore EPIPE if process exited early
    }
  });
}

interface PreparedExecutable {
  command: string;
  args: string[];
  compilerLabel: string;
  compileError?: string;
}

function normalizeCStyleMain(code: string): string {
  // Rewrite legacy college "void main(...)" to standard "int main(...)" without shifting line numbers.
  // Also rewrite bare "return;" inside the rewritten main() body to "return 0;" so C++ compiles cleanly
  // and C never exits with a garbage register code.
  const voidMainRe = /\bvoid\s+main\s*\(/g;
  if (!voidMainRe.test(code)) return code;

  const rewritten = code.replace(/\bvoid\s+main\s*\(/g, 'int main(');
  const mainDefMatch = rewritten.match(/\bint\s+main\s*\([^)]*\)\s*\{/);
  if (!mainDefMatch || mainDefMatch.index === undefined) return rewritten;

  // Locate opening brace of the main() definition (skipping any forward declarations ending in ;)
  const idx = rewritten.indexOf('{', mainDefMatch.index);
  if (idx === -1) return rewritten;

  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let mainEnd = -1;

  for (let i = idx; i < rewritten.length; i++) {
    const ch = rewritten[i];
    const next = rewritten[i + 1] || '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\') { i++; continue; }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (ch === "'") {
      const prev = i > 0 ? rewritten[i - 1] : '';
      const isDigitSeparator =
        /[0-9a-fA-F]/.test(prev) && /[0-9a-fA-F]/.test(next);
      if (!isDigitSeparator) inSingle = true;
      continue;
    }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        mainEnd = i;
        break;
      }
    }
  }

  if (mainEnd === -1) return rewritten;
  const mainBody = rewritten
    .slice(idx, mainEnd + 1)
    .replace(/\breturn\s*;/g, 'return 0;');
  return rewritten.slice(0, idx) + mainBody + rewritten.slice(mainEnd + 1);
}

function writeCCompatHeaders(tmpDir: string, code: string, isCpp: boolean): string[] {
  // Always provide conio.h shim for college C/C++ programs
  fs.writeFileSync(
    path.join(tmpDir, 'conio.h'),
    '#pragma once\nstatic inline void clrscr(void) {}\nstatic inline int getch(void) { return 0; }\nstatic inline int getche(void) { return 0; }\n',
    'utf8'
  );

  // Support legacy Turbo C++ <iostream.h>
  if (isCpp && /#\s*include\s*[<"]\s*iostream\.h\s*[>"]/i.test(code)) {
    fs.writeFileSync(
      path.join(tmpDir, 'iostream.h'),
      '#pragma once\n#include <iostream>\nusing namespace std;\n',
      'utf8'
    );
  }

  // Conditionally provide legacy gets(), strrev(), strupr(), strlwr() shims ONLY when called
  // and not already defined by the student's own code (so custom student implementations never collide).
  // Also auto-include <stdbool.h> for C23 bool/true/false compatibility on GCC 12 when not colliding with user variables.
  const compatParts: string[] = ['#pragma once'];
  const callsGets = /\bgets\s*\(/.test(code) && !/\b(?:char\s*\*|int|void)\s+gets\s*\(/.test(code);
  const callsStrrev = /\bstrrev\s*\(/.test(code) && !/\b(?:char\s*\*|int|void)\s+strrev\s*\(/.test(code);
  const callsStrupr = /\bstrupr\s*\(/.test(code) && !/\b(?:char\s*\*|int|void)\s+strupr\s*\(/.test(code);
  const callsStrlwr = /\bstrlwr\s*\(/.test(code) && !/\b(?:char\s*\*|int|void)\s+strlwr\s*\(/.test(code);
  const needsC23Bool =
    !isCpp &&
    /\bbool\b/.test(code) &&
    !/#\s*include\s*[<"]\s*stdbool\.h\s*[>"]/.test(code) &&
    !/\b(?:int|char|short|long|float|double|unsigned|signed)\s+(?:bool|true|false)\b/.test(code);

  if (needsC23Bool) {
    compatParts.push('#include <stdbool.h>');
  }

  if (callsGets) {
    compatParts.push(
      '#include <stdio.h>',
      'static inline char* __ef_gets(char *s) { if (!s) return NULL; if (!fgets(s, 65536, stdin)) return NULL; for (char *p = s; *p; ++p) { if (*p == \'\\n\' || *p == \'\\r\') { *p = \'\\0\'; break; } } return s; }',
      '#define gets(s) __ef_gets(s)'
    );
  }
  if (callsStrrev) {
    compatParts.push(
      '#include <string.h>',
      'static inline char* strrev(char *s) { if (!s) return s; size_t i = 0, j = strlen(s); if (j == 0) return s; j--; while (i < j) { char t = s[i]; s[i++] = s[j]; s[j--] = t; } return s; }'
    );
  }
  if (callsStrupr) {
    compatParts.push(
      '#include <ctype.h>',
      'static inline char* strupr(char *s) { if (!s) return s; for (char *p = s; *p; ++p) *p = (char)toupper((unsigned char)*p); return s; }'
    );
  }
  if (callsStrlwr) {
    compatParts.push(
      '#include <ctype.h>',
      'static inline char* strlwr(char *s) { if (!s) return s; for (char *p = s; *p; ++p) *p = (char)tolower((unsigned char)*p); return s; }'
    );
  }

  if (compatParts.length > 1) {
    const compatPath = path.join(tmpDir, 'examflow_compat.h');
    fs.writeFileSync(compatPath, compatParts.join('\n') + '\n', 'utf8');
    return ['-include', 'examflow_compat.h'];
  }
  return [];
}

function formatEsbuildError(err: any, fallbackLabel: string): string {
  if (Array.isArray(err?.errors) && err.errors.length > 0) {
    return err.errors
      .slice(0, 5)
      .map((e: any) => {
        const loc = e.location
          ? `${e.location.file || fallbackLabel}:${e.location.line}:${e.location.column}: `
          : '';
        const lineText = e.location?.lineText ? `\n  ${e.location.lineText}` : '';
        return `${loc}Syntax Error: ${e.text}${lineText}`;
      })
      .join('\n');
  }
  return String(err?.message || `${fallbackLabel} compilation failed.`).trim();
}

function splitSqlStatementsServer(sql: string): string[] {
  const stmts: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] || '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      cur += ch;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        cur += '*/';
        i++;
        continue;
      }
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        cur += '--';
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        cur += '/*';
        i++;
        continue;
      }
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = cur.trim();
      if (trimmed) stmts.push(trimmed);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function stripLeadingSqlComments(stmt: string): string {
  return (stmt || '')
    .replace(/^(\s*--[^\n]*(?:\n|$)|\s*\/\*[\s\S]*?\*\/\s*)+/g, '')
    .trim();
}

function precheckSqlSyntax(code: string): string | null {
  const stmts = splitSqlStatementsServer(code)
    .map(stripLeadingSqlComments)
    .filter(Boolean);
  if (stmts.length === 0) {
    return 'SQL Error: No executable SQL statement found.';
  }
  try {
    const { DatabaseSync } = nodeRequire('node:sqlite') as {
      DatabaseSync: new (loc: string) => {
        exec: (sql: string) => void;
        prepare: (sql: string) => unknown;
        close: () => void;
      };
    };
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE TABLE IF NOT EXISTS input_values (id INTEGER PRIMARY KEY AUTOINCREMENT, val TEXT, num REAL);');
      for (const stmt of stmts) {
        try {
          db.prepare(stmt);
        } catch (err: any) {
          const msg = String(err?.message || '');
          // Only reject true syntax/token errors here; missing tables may be created by test-case stdin setup
          if (/syntax error|incomplete input|unrecognized token|malformed/i.test(msg)) {
            return `SQL Syntax Error: ${msg}`;
          }
        }
      }
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  } catch {
    // Fallback to runtime check inside isolated worker if node:sqlite unavailable in parent
  }
  return null;
}

async function prepareExecutable(
  code: string,
  language: ProgrammingLanguage,
  tmpDir: string
): Promise<PreparedExecutable> {
  const compilerLabel = getCompilerLabel(language);

  if (language === 'c') {
    const tc = getDetectedToolchains().c;
    if (!tc.available || !tc.binaryPath || !tc.standardFlag || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return {
        command: '',
        args: [],
        compilerLabel,
        compileError:
          tc.unavailableReason ||
          'C compiler (gcc) is not installed on this server runtime.',
      };
    }
    const srcPath = path.join(tmpDir, 'main.c');
    const binPath = path.join(tmpDir, 'main');
    const compatArgs = writeCCompatHeaders(tmpDir, code, false);
    fs.writeFileSync(srcPath, normalizeCStyleMain(code), 'utf8');
    const res = await runProcessIsolated(
      tc.binaryPath,
      ['-O2', tc.standardFlag, '-I.', ...compatArgs, 'main.c', '-lm', '-o', 'main'],
      { cwd: tmpDir, timeoutMs: COMPILE_TIMEOUT_MS }
    );
    if (res.timedOut) {
      return {
        command: binPath,
        args: [],
        compilerLabel,
        compileError: 'Compilation timed out (exceeded 8.0s).',
      };
    }
    if (res.exitCode !== 0 || !fs.existsSync(binPath)) {
      const msg = sanitizeCompilerOutput(res.stderr || res.stdout, tmpDir);
      return {
        command: binPath,
        args: [],
        compilerLabel,
        compileError: msg || 'C compilation failed with syntax or linker errors.',
      };
    }
    return { command: binPath, args: [], compilerLabel };
  }

  if (language === 'cpp') {
    const tc = getDetectedToolchains().cpp;
    if (!tc.available || !tc.binaryPath || !tc.standardFlag || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return {
        command: '',
        args: [],
        compilerLabel,
        compileError:
          tc.unavailableReason ||
          'C++ compiler (g++) is not installed on this server runtime.',
      };
    }
    const srcPath = path.join(tmpDir, 'main.cpp');
    const binPath = path.join(tmpDir, 'main');
    const compatArgs = writeCCompatHeaders(tmpDir, code, true);
    fs.writeFileSync(srcPath, normalizeCStyleMain(code), 'utf8');
    const res = await runProcessIsolated(
      tc.binaryPath,
      ['-O2', tc.standardFlag, '-I.', ...compatArgs, 'main.cpp', '-o', 'main'],
      { cwd: tmpDir, timeoutMs: COMPILE_TIMEOUT_MS }
    );
    if (res.timedOut) {
      return {
        command: binPath,
        args: [],
        compilerLabel,
        compileError: 'Compilation timed out (exceeded 8.0s).',
      };
    }
    if (res.exitCode !== 0 || !fs.existsSync(binPath)) {
      const msg = sanitizeCompilerOutput(res.stderr || res.stdout, tmpDir);
      return {
        command: binPath,
        args: [],
        compilerLabel,
        compileError: msg || 'C++ compilation failed with syntax or linker errors.',
      };
    }
    return { command: binPath, args: [], compilerLabel };
  }

  if (language === 'python') {
    const tc = getDetectedToolchains().python;
    if (!tc.available || !tc.binaryPath || !isExecutableAbsoluteFile(tc.binaryPath)) {
      return {
        command: '',
        args: [],
        compilerLabel,
        compileError:
          tc.unavailableReason ||
          'Python 3 runtime (python3) is not installed on this server runtime.',
      };
    }
    const srcPath = path.join(tmpDir, 'main.py');
    fs.writeFileSync(srcPath, code, 'utf8');
    // Quick syntax check before running multiple test cases
    const check = await runProcessIsolated(
      tc.binaryPath,
      ['-I', '-B', '-m', 'py_compile', 'main.py'],
      { cwd: tmpDir, timeoutMs: COMPILE_TIMEOUT_MS }
    );
    if (check.exitCode !== 0) {
      const msg = sanitizeCompilerOutput(check.stderr || check.stdout, tmpDir);
      return {
        command: tc.binaryPath,
        args: ['-I', '-B', '__ef_py_runner.py'],
        compilerLabel,
        compileError: msg || 'Python syntax error.',
      };
    }
    // Runtime CPython audit-hook wrapper confining file/process/network access to tmpDir
    const pyRunnerPath = path.join(tmpDir, '__ef_py_runner.py');
    const resolvedTmpDir = fs.realpathSync(tmpDir);
    const pyRunnerScript = `import os, sys
_ALLOWED_DIR = os.path.realpath(${JSON.stringify(resolvedTmpDir)})
_STDLIB_PREFIXES = tuple(
    os.path.realpath(p) for p in sys.path if isinstance(p, str) and p and os.path.isdir(p)
)
_BLOCKED_EVENTS = frozenset({
    'os.system', 'os.popen', 'subprocess.Popen',
    'os.exec', 'os.spawn', 'os.fork', 'os.posix_spawn',
    'os.remove', 'os.unlink', 'os.rmdir', 'os.rename', 'os.replace',
    'os.chmod', 'os.chown', 'os.mkdir', 'os.walk',
    'shutil.rmtree', 'shutil.copyfile', 'shutil.move',
    'socket.connect', 'socket.bind', 'socket.getaddrinfo', 'socket.gethostbyname',
    'urllib.Request', 'http.client.connect', 'ctypes.dlopen', 'ctypes.dlsym',
})
with open('main.py', 'r', encoding='utf-8') as _fh:
    _SRC = _fh.read()
_CODE = compile(_SRC, 'main.py', 'exec')
def _ef_is_allowed_path(raw_target, allow_stdlib=True):
    if raw_target is None:
        p = os.getcwd()
    elif isinstance(raw_target, bytes):
        p = raw_target.decode('utf-8', 'ignore')
    elif isinstance(raw_target, str):
        p = raw_target
    else:
        try:
            p = os.fspath(raw_target)
            if isinstance(p, bytes):
                p = p.decode('utf-8', 'ignore')
        except Exception:
            return False
    rp = os.path.realpath(p)
    if rp == _ALLOWED_DIR or rp.startswith(_ALLOWED_DIR + os.sep):
        return True
    if allow_stdlib and any(rp == sp or rp.startswith(sp + os.sep) for sp in _STDLIB_PREFIXES):
        return True
    return False
def _ef_audit_hook(event, args):
    if event in _BLOCKED_EVENTS:
        raise PermissionError(f'Sandbox Security Restriction: {event} is not allowed.')
    if event in ('os.listdir', 'os.scandir'):
        target = args[0] if len(args) > 0 else None
        if isinstance(target, int) or not _ef_is_allowed_path(target, allow_stdlib=True):
            raise PermissionError('Sandbox Security Restriction: directory listing outside sandbox is blocked.')
        return
    if event == 'open':
        target = args[0] if len(args) > 0 else None
        mode = str(args[1]) if len(args) > 1 and args[1] is not None else 'r'
        if isinstance(target, int):
            if target not in (0, 1, 2):
                raise PermissionError('Sandbox Security Restriction: raw file descriptor access is blocked.')
            return
        is_write = any(ch in mode for ch in ('w', 'a', 'x', '+'))
        if is_write and not _ef_is_allowed_path(target, allow_stdlib=False):
            raise PermissionError('Sandbox Security Restriction: filesystem writes are blocked.')
        if not _ef_is_allowed_path(target, allow_stdlib=(not is_write)):
            raise PermissionError('Sandbox Security Restriction: file access outside sandbox is blocked.')
sys.addaudithook(_ef_audit_hook)
_ns = {'__name__': '__main__', '__file__': 'main.py'}
exec(_CODE, _ns, _ns)
`;
    fs.writeFileSync(pyRunnerPath, pyRunnerScript, 'utf8');
    return {
      command: tc.binaryPath,
      args: ['-I', '-B', '__ef_py_runner.py'],
      compilerLabel,
    };
  }

  if (language === 'java') {
    const tc = getDetectedToolchains().java;
    if (!tc.available || !tc.binaryPath || !tc.runtimePath) {
      return {
        command: '',
        args: [],
        compilerLabel,
        compileError:
          tc.unavailableReason ||
          'Java JDK (javac/java) is not available on this server runtime.',
      };
    }

    const mainClassName = detectJavaMainClassName(code);
    // Strip 'public ' from any class declaration whose name differs from mainClassName
    // so javac never rejects multi-class or custom-named student files.
    const preparedJavaSource = code.replace(
      /\bpublic\s+(class\s+([A-Za-z_]\w*))/g,
      (full, rest, clsName) => (clsName === mainClassName ? full : rest)
    );
    const srcFileName = `${mainClassName}.java`;
    const srcPath = path.join(tmpDir, srcFileName);
    fs.writeFileSync(srcPath, preparedJavaSource, 'utf8');

    const compileRes = await runProcessIsolated(
      tc.binaryPath,
      ['-encoding', 'UTF-8', srcFileName],
      {
        cwd: tmpDir,
        stdin: '',
        timeoutMs: COMPILE_TIMEOUT_MS,
      }
    );

    if (compileRes.timedOut) {
      return {
        command: tc.runtimePath,
        args: ['-Xmx128m', '-XX:+UseSerialGC', mainClassName],
        compilerLabel,
        compileError: 'Java compilation timed out after 8 seconds.',
      };
    }

    if (compileRes.exitCode !== 0) {
      const errText = sanitizeCompilerOutput(
        compileRes.stderr || compileRes.stdout || 'Java compilation failed.',
        tmpDir
      );
      return {
        command: tc.runtimePath,
        args: ['-Xmx128m', '-XX:+UseSerialGC', mainClassName],
        compilerLabel,
        compileError: errText,
      };
    }

    return {
      command: tc.runtimePath,
      args: ['-Xmx128m', '-XX:+UseSerialGC', mainClassName],
      compilerLabel,
    };
  }

  if (language === 'javascript') {
    const sourcefile = 'main.js';
    let compiledBody = '';
    try {
      const { transform: esbuildTransform } = await import('esbuild');
      const transformed = await esbuildTransform(code, {
        loader: 'js',
        format: 'cjs',
        target: 'node22',
        sourcefile,
        logLevel: 'silent',
      });
      compiledBody = transformed.code;
    } catch (err: any) {
      return {
        command: process.execPath || '/usr/local/bin/node',
        args: ['--no-warnings', 'main.cjs'],
        compilerLabel,
        compileError: formatEsbuildError(err, sourcefile),
      };
    }

    const srcPath = path.join(tmpDir, 'main.cjs');
    // Define lazy globalThis.INPUT / globalThis.input getters, redirect /dev/stdin to fd 0,
    // AND lock down Node's module loader + network globals so obfuscated require('ht'+'tp') or
    // globalThis['fetch']() cannot perform outbound network/SSRF calls from student code.
    const wrapped = [
      `(() => { const __Module = require('module'); const __fs = require('fs'); const __origRead = __fs.readFileSync.bind(__fs); const __safeFs = { readFileSync(p, ...rest) { if (p === 0 || p === '/dev/stdin' || p === '/dev/fd/0') return __origRead(0, ...rest); throw new Error('Sandbox Security Restriction: filesystem reads are restricted to stdin.'); } }; let __cached; const __readStdin = () => { if (__cached === undefined) { try { __cached = __origRead(0, 'utf8'); } catch { __cached = ''; } } return __cached; }; for (const __k of ['INPUT', 'input']) { Object.defineProperty(globalThis, __k, { configurable: true, get() { return __readStdin(); }, set(v) { Object.defineProperty(globalThis, __k, { value: v, writable: true, enumerable: true, configurable: true }); } }); } const __allowedMods = new Set(['readline', 'path', 'util', 'crypto', 'buffer', 'string_decoder', 'stream', 'events', 'assert', 'querystring', 'url', 'zlib']); const __origLoad = __Module._load.bind(__Module); __Module._load = function(request, parent, isMain) { const __norm = String(request || '').replace(/^node:/, ''); if (__norm === 'fs') return __safeFs; if (!__allowedMods.has(__norm)) { throw new Error('Sandbox Security Restriction: module "' + __norm + '" is not allowed.'); } return __origLoad(request, parent, isMain); }; for (const __netGlobal of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource', 'Request', 'Response', 'Headers']) { try { Object.defineProperty(globalThis, __netGlobal, { value: undefined, writable: false, configurable: false }); } catch {} } for (const __procFn of ['getBuiltinModule', 'binding', 'dlopen', 'kill', 'mainModule']) { try { Object.defineProperty(process, __procFn, { value: undefined, writable: false, configurable: false }); } catch {} } })();`,
      compiledBody,
    ].join('\n');
    fs.writeFileSync(srcPath, wrapped, 'utf8');
    const resolvedTmpDir = fs.realpathSync(tmpDir);
    return {
      command: process.execPath || '/usr/local/bin/node',
      args: [
        '--no-warnings',
        '--permission',
        `--allow-fs-read=${resolvedTmpDir}`,
        'main.cjs',
      ],
      compilerLabel,
    };
  }

  if (language === 'sql') {
    const sqlSyntaxErr = precheckSqlSyntax(code);
    if (sqlSyntaxErr) {
      return {
        command: process.execPath || '/usr/local/bin/node',
        args: ['--no-warnings', 'sql_runner.mjs'],
        compilerLabel,
        compileError: sqlSyntaxErr,
      };
    }

    const queryPath = path.join(tmpDir, 'query.sql');
    const runnerPath = path.join(tmpDir, 'sql_runner.mjs');
    fs.writeFileSync(queryPath, code, 'utf8');

    // Isolated Node 22 native SQLite runner using built-in node:sqlite (DatabaseSync)
    const sqlRunnerScript = `
import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';

function splitSqlStatements(sql) {
  const stmts = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] || '';
    if (inLineComment) {
      if (ch === '\\n') inLineComment = false;
      cur += ch;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        cur += '*/';
        i++;
        continue;
      }
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        cur += '--';
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        cur += '/*';
        i++;
        continue;
      }
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = cur.trim();
      if (trimmed) stmts.push(trimmed);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function stripLeadingComments(stmt) {
  return (stmt || '')
    .replace(/^(\\s*--[^\\n]*(?:\\n|$)|\\s*\\/\\*[\\s\\S]*?\\*\\/\\s*)+/g, '')
    .trim();
}

try {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS input_values (id INTEGER PRIMARY KEY AUTOINCREMENT, val TEXT, num REAL);');

  const stdinRaw = fs.readFileSync(0, 'utf8').trim();
  const userSql = fs.readFileSync('query.sql', 'utf8');

  if (stdinRaw) {
    const stdinStripped = stripLeadingComments(stdinRaw);
    const looksLikeSqlSetup = /^(CREATE|INSERT|WITH|DROP|ALTER|BEGIN|PRAGMA|UPDATE|DELETE)\\b/i.test(stdinStripped);
    if (looksLikeSqlSetup) {
      db.exec(stdinRaw);
    } else {
      const tokens = stdinRaw.split(/\\s+/).filter(Boolean);
      const ins = db.prepare('INSERT INTO input_values (val, num) VALUES (?, ?)');
      for (const tok of tokens) {
        const n = Number(tok);
        ins.run(tok, Number.isFinite(n) ? n : null);
      }
    }
  }

  const stmts = splitSqlStatements(userSql);
  if (stmts.length === 0) {
    console.error('SQL Error: No executable SQL statement found.');
    process.exit(1);
  }

  const outLines = [];
  for (const rawStmt of stmts) {
    const cleaned = stripLeadingComments(rawStmt);
    if (!cleaned) continue;
    const isSelectLike = /^(SELECT|VALUES|EXPLAIN|PRAGMA)\\b/i.test(cleaned);
    const isWithSelect = /^WITH\\b/i.test(cleaned) && !/\\b(INSERT|UPDATE|DELETE)\\b/i.test(cleaned);
    const hasReturning = /\\bRETURNING\\b/i.test(cleaned);
    if (isSelectLike || isWithSelect || hasReturning) {
      const stmt = db.prepare(cleaned);
      const rows = stmt.all();
      for (const row of rows) {
        const vals = Object.values(row).map((v) => (v === null || v === undefined ? 'NULL' : String(v)));
        outLines.push(vals.join(' '));
      }
    } else {
      db.exec(cleaned);
    }
  }

  if (outLines.length > 0) {
    process.stdout.write(outLines.join('\\n') + '\\n');
  }
} catch (err) {
  const msg = err && err.message ? err.message : String(err);
  console.error('SQL Error: ' + msg);
  process.exit(1);
}
`;
    fs.writeFileSync(runnerPath, sqlRunnerScript, 'utf8');
    const resolvedTmpDir = fs.realpathSync(tmpDir);
    return {
      command: process.execPath || '/usr/local/bin/node',
      args: [
        '--no-warnings',
        '--permission',
        `--allow-fs-read=${resolvedTmpDir}`,
        'sql_runner.mjs',
      ],
      compilerLabel,
    };
  }

  return {
    command: '',
    args: [],
    compilerLabel,
    compileError: `Native compiler is not available for "${language}". Supported native compilers: C, C++, Java, Python 3, JavaScript, and SQL.`,
  };
}

/**
 * Compiles and executes source code once against custom stdin input.
 */
export async function runCodeWithCustomInput(
  rawCode: string,
  language: ProgrammingLanguage,
  customInput: string
): Promise<SingleRunOutcome> {
  const compilerLabel = getCompilerLabel(language);
  const code = stripAccidentalLanguageHeader(rawCode).trim();
  if (!code) {
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      stdout: '',
      stderr: 'Empty submission: Please write source code before running.',
      exitCode: 1,
      timedOut: false,
      executionTimeMs: 0,
      compilationError: 'Empty submission: Please write source code before running.',
    };
  }

  if (!isNativeLanguageSupported(language)) {
    const errMsg = `Native compiler is not available for "${language}". Supported native compilers: C, C++, Java, Python 3, JavaScript, and SQL.`;
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      stdout: '',
      stderr: errMsg,
      exitCode: 1,
      timedOut: false,
      executionTimeMs: 0,
      compilationError: errMsg,
    };
  }

  const unavailableErr = getCompilerUnavailableReason(language);
  if (unavailableErr) {
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      stdout: '',
      stderr: unavailableErr,
      exitCode: 1,
      timedOut: false,
      executionTimeMs: 0,
      compilationError: unavailableErr,
    };
  }

  const safetyErr = checkSandboxSafety(code, language);
  if (safetyErr) {
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      stdout: '',
      stderr: safetyErr,
      exitCode: 1,
      timedOut: false,
      executionTimeMs: 0,
      compilationError: safetyErr,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-run-'));
  try {
    if (
      (language === 'c' || language === 'cpp' || language === 'java' || language === 'python') &&
      isSandboxFallbackActive(language)
    ) {
      const stdinStr = normalizeStdinForExecution(customInput);
      const batch = await runSandboxFallbackBatch(code, language, [stdinStr], tmpDir);
      if (batch.compileError) {
        const cleanErr = sanitizeCompilerOutput(batch.compileError, tmpDir);
        return {
          ok: true,
          compiled: false,
          compilerLabel,
          stdout: '',
          stderr: cleanErr,
          exitCode: 1,
          timedOut: false,
          executionTimeMs: 0,
          compilationError: cleanErr,
        };
      }
      const runRes = batch.runs[0] || {
        stdout: '',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        outputExceeded: false,
        elapsedMs: 0,
      };
      const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
      let cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);
      if (runRes.timedOut) {
        cleanStderr = 'Time Limit Exceeded (2.0s) — Check for infinite loops or missing input.';
      } else if (runRes.outputExceeded) {
        cleanStderr = 'Output Limit Exceeded (64 KB) — Program printed too much output.';
      }
      return {
        ok: true,
        compiled: true,
        compilerLabel,
        stdout: cleanStdout,
        stderr: cleanStderr,
        exitCode: runRes.exitCode,
        timedOut: runRes.timedOut,
        executionTimeMs: runRes.elapsedMs,
      };
    }

    const prepared = await prepareExecutable(code, language, tmpDir);
    if (prepared.compileError) {
      return {
        ok: true,
        compiled: false,
        compilerLabel,
        stdout: '',
        stderr: prepared.compileError,
        exitCode: 1,
        timedOut: false,
        executionTimeMs: 0,
        compilationError: prepared.compileError,
      };
    }

    const stdinStr = normalizeStdinForExecution(customInput);
    const runRes = await runProcessIsolated(prepared.command, prepared.args, {
      cwd: tmpDir,
      stdin: stdinStr,
      timeoutMs: RUN_TIMEOUT_MS,
    });

    const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
    let cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);
    if (runRes.timedOut) {
      cleanStderr = 'Time Limit Exceeded (2.0s) — Check for infinite loops or missing input.';
    } else if (runRes.outputExceeded) {
      cleanStderr = 'Output Limit Exceeded (64 KB) — Program printed too much output.';
    }

    return {
      ok: true,
      compiled: true,
      compilerLabel,
      stdout: cleanStdout,
      stderr: cleanStderr,
      exitCode: runRes.exitCode,
      timedOut: runRes.timedOut,
      executionTimeMs: runRes.elapsedMs,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Compiles source code ONCE and executes it against all provided test cases (sample + hidden).
 * When redactHidden is true, hidden test cases never leak input, expectedOutput, or raw actualOutput.
 */
export async function runCodeAgainstTestCases(
  rawCode: string,
  language: ProgrammingLanguage,
  testCases: TestCase[],
  maxMarks: number,
  redactHidden = false
): Promise<TestCasesRunOutcome> {
  const compilerLabel = getCompilerLabel(language);
  const safeCases = Array.isArray(testCases) ? testCases.slice(0, MAX_TEST_CASES) : [];
  const code = stripAccidentalLanguageHeader(rawCode).trim();

  const formatResult = (res: TestCaseResult): TestCaseResult => {
    if (redactHidden && res.isHidden) {
      return {
        testCaseId: res.testCaseId,
        input: 'Hidden',
        expectedOutput: 'Hidden',
        actualOutput: res.passed ? 'Passed' : 'Failed',
        passed: res.passed,
        isHidden: true,
        executionTimeMs: res.executionTimeMs,
      };
    }
    return res;
  };

  if (!code) {
    const emptyErr = 'Empty submission: No source code provided.';
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      results: safeCases.map((tc) =>
        formatResult({
          testCaseId: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: '',
          passed: false,
          isHidden: Boolean(tc.isHidden),
          executionTimeMs: 0,
        })
      ),
      awardedMarks: 0,
      maxMarks,
      passedCount: 0,
      totalCount: safeCases.length,
      compilationError: emptyErr,
    };
  }

  if (!isNativeLanguageSupported(language)) {
    const errMsg = `Native compiler is not available for "${language}". Supported native compilers: C, C++, Java, Python 3, JavaScript, and SQL.`;
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      results: safeCases.map((tc) =>
        formatResult({
          testCaseId: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: 'Unsupported Language',
          passed: false,
          isHidden: Boolean(tc.isHidden),
          executionTimeMs: 0,
        })
      ),
      awardedMarks: 0,
      maxMarks,
      passedCount: 0,
      totalCount: safeCases.length,
      compilationError: errMsg,
    };
  }

  const unavailableErr = getCompilerUnavailableReason(language);
  if (unavailableErr) {
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      results: safeCases.map((tc) =>
        formatResult({
          testCaseId: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: 'Compiler Unavailable',
          passed: false,
          isHidden: Boolean(tc.isHidden),
          executionTimeMs: 0,
        })
      ),
      awardedMarks: 0,
      maxMarks,
      passedCount: 0,
      totalCount: safeCases.length,
      compilationError: unavailableErr,
    };
  }

  const safetyErr = checkSandboxSafety(code, language);
  if (safetyErr) {
    return {
      ok: true,
      compiled: false,
      compilerLabel,
      results: safeCases.map((tc) =>
        formatResult({
          testCaseId: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: safetyErr,
          passed: false,
          isHidden: Boolean(tc.isHidden),
          executionTimeMs: 0,
        })
      ),
      awardedMarks: 0,
      maxMarks,
      passedCount: 0,
      totalCount: safeCases.length,
      compilationError: safetyErr,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-run-'));
  try {
    if (
      (language === 'c' || language === 'cpp' || language === 'java' || language === 'python') &&
      isSandboxFallbackActive(language)
    ) {
      const inputs =
        safeCases.length === 0
          ? ['']
          : safeCases.map((tc) => normalizeStdinForExecution(tc.input));
      const batch = await runSandboxFallbackBatch(code, language, inputs, tmpDir);
      if (batch.compileError) {
        const cleanCompileErr = sanitizeCompilerOutput(batch.compileError, tmpDir);
        return {
          ok: true,
          compiled: false,
          compilerLabel,
          results: safeCases.map((tc) =>
            formatResult({
              testCaseId: tc.id,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: 'Compilation Error',
              passed: false,
              isHidden: Boolean(tc.isHidden),
              executionTimeMs: 0,
            })
          ),
          awardedMarks: 0,
          maxMarks,
          passedCount: 0,
          totalCount: safeCases.length,
          compilationError: cleanCompileErr,
        };
      }

      if (safeCases.length === 0) {
        const runRes = batch.runs[0] || {
          stdout: '',
          stderr: '',
          exitCode: 0,
          timedOut: false,
          outputExceeded: false,
          elapsedMs: 0,
        };
        const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
        const cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);
        let runtimeErr: string | undefined;
        if (runRes.timedOut) {
          runtimeErr = 'Time Limit Exceeded (2.0s)';
        } else if (runRes.outputExceeded) {
          runtimeErr = 'Output Limit Exceeded (64 KB)';
        } else if (runRes.exitCode !== 0) {
          runtimeErr = cleanStderr || `Runtime Error (exit code ${runRes.exitCode})`;
        }
        return {
          ok: true,
          compiled: true,
          compilerLabel,
          results: [
            {
              testCaseId: 'tc-smoke-1',
              input: '(none)',
              expectedOutput: '(compiled & executed cleanly)',
              actualOutput: runtimeErr
                ? cleanStdout
                  ? `${cleanStdout}\n[stderr]: ${runtimeErr}`
                  : `Runtime Error: ${runtimeErr}`
                : cleanStdout || '(program exited cleanly with no output)',
              passed: !runtimeErr,
              isHidden: false,
              executionTimeMs: runRes.elapsedMs,
            },
          ],
          awardedMarks: !runtimeErr ? maxMarks : 0,
          maxMarks,
          passedCount: !runtimeErr ? 1 : 0,
          totalCount: 1,
          compilationError: runtimeErr,
        };
      }

      const results: TestCaseResult[] = [];
      let firstRuntimeErr: string | undefined;
      for (let i = 0; i < safeCases.length; i++) {
        const tc = safeCases[i];
        const runRes = batch.runs[i] || {
          stdout: '',
          stderr: 'Execution did not produce a result.',
          exitCode: 1,
          timedOut: false,
          outputExceeded: false,
          elapsedMs: 0,
        };
        const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
        const cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);

        let actualDisplay = cleanStdout;
        let runtimeErr: string | undefined;
        if (runRes.timedOut) {
          runtimeErr = 'Time Limit Exceeded (2.0s)';
          actualDisplay = runtimeErr;
        } else if (runRes.outputExceeded) {
          runtimeErr = 'Output Limit Exceeded (64 KB)';
          actualDisplay = runtimeErr;
        } else if (runRes.exitCode !== 0) {
          runtimeErr = cleanStderr || `Runtime Error (exit code ${runRes.exitCode})`;
          actualDisplay = cleanStdout
            ? `${cleanStdout}\n[stderr]: ${runtimeErr}`
            : `Runtime Error: ${runtimeErr}`;
        }

        if (runtimeErr && !firstRuntimeErr) {
          firstRuntimeErr = runtimeErr;
        }

        const passed =
          !runtimeErr && compareProgramOutputs(cleanStdout, tc.expectedOutput);
        results.push(
          formatResult({
            testCaseId: tc.id,
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            actualOutput: actualDisplay,
            passed,
            isHidden: Boolean(tc.isHidden),
            executionTimeMs: runRes.elapsedMs,
          })
        );
      }

      const passedCount = results.filter((r) => r.passed).length;
      const totalCount = results.length;
      const awardedMarks =
        totalCount > 0 ? Math.round((passedCount / totalCount) * maxMarks) : 0;

      return {
        ok: true,
        compiled: true,
        compilerLabel,
        results,
        awardedMarks,
        maxMarks,
        passedCount,
        totalCount,
        compilationError: firstRuntimeErr,
      };
    }

    const prepared = await prepareExecutable(code, language, tmpDir);
    if (prepared.compileError) {
      return {
        ok: true,
        compiled: false,
        compilerLabel,
        results: safeCases.map((tc) =>
          formatResult({
            testCaseId: tc.id,
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            actualOutput: 'Compilation Error',
            passed: false,
            isHidden: Boolean(tc.isHidden),
            executionTimeMs: 0,
          })
        ),
        awardedMarks: 0,
        maxMarks,
        passedCount: 0,
        totalCount: safeCases.length,
        compilationError: prepared.compileError,
      };
    }

    const results: TestCaseResult[] = [];
    let firstRuntimeErr: string | undefined;

    if (safeCases.length === 0) {
      const runRes = await runProcessIsolated(prepared.command, prepared.args, {
        cwd: tmpDir,
        stdin: '',
        timeoutMs: RUN_TIMEOUT_MS,
      });
      const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
      const cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);
      let runtimeErr: string | undefined;
      if (runRes.timedOut) {
        runtimeErr = 'Time Limit Exceeded (2.0s)';
      } else if (runRes.outputExceeded) {
        runtimeErr = 'Output Limit Exceeded (64 KB)';
      } else if (runRes.exitCode !== 0) {
        runtimeErr = cleanStderr || `Runtime Error (exit code ${runRes.exitCode})`;
      }
      results.push({
        testCaseId: 'tc-smoke-1',
        input: '(none)',
        expectedOutput: '(compiled & executed cleanly)',
        actualOutput: runtimeErr
          ? cleanStdout
            ? `${cleanStdout}\n[stderr]: ${runtimeErr}`
            : `Runtime Error: ${runtimeErr}`
          : cleanStdout || '(program exited cleanly with no output)',
        passed: !runtimeErr,
        isHidden: false,
        executionTimeMs: runRes.elapsedMs,
      });
      return {
        ok: true,
        compiled: true,
        compilerLabel,
        results,
        awardedMarks: !runtimeErr ? maxMarks : 0,
        maxMarks,
        passedCount: !runtimeErr ? 1 : 0,
        totalCount: 1,
        compilationError: runtimeErr,
      };
    }

    for (const tc of safeCases) {
      const stdinStr = normalizeStdinForExecution(tc.input);
      const runRes = await runProcessIsolated(prepared.command, prepared.args, {
        cwd: tmpDir,
        stdin: stdinStr,
        timeoutMs: RUN_TIMEOUT_MS,
      });

      const cleanStdout = sanitizeCompilerOutput(runRes.stdout, tmpDir);
      const cleanStderr = sanitizeCompilerOutput(runRes.stderr, tmpDir);

      let actualDisplay = cleanStdout;
      let runtimeErr: string | undefined;
      if (runRes.timedOut) {
        runtimeErr = 'Time Limit Exceeded (2.0s)';
        actualDisplay = runtimeErr;
      } else if (runRes.outputExceeded) {
        runtimeErr = 'Output Limit Exceeded (64 KB)';
        actualDisplay = runtimeErr;
      } else if (runRes.exitCode !== 0) {
        runtimeErr = cleanStderr || `Runtime Error (exit code ${runRes.exitCode})`;
        actualDisplay = cleanStdout
          ? `${cleanStdout}\n[stderr]: ${runtimeErr}`
          : `Runtime Error: ${runtimeErr}`;
      }

      if (runtimeErr && !firstRuntimeErr) {
        firstRuntimeErr = runtimeErr;
      }

      const passed =
        !runtimeErr && compareProgramOutputs(cleanStdout, tc.expectedOutput);

      results.push(
        formatResult({
          testCaseId: tc.id,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: actualDisplay,
          passed,
          isHidden: Boolean(tc.isHidden),
          executionTimeMs: runRes.elapsedMs,
        })
      );
    }

    const passedCount = results.filter((r) => r.passed).length;
    const totalCount = results.length;
    const awardedMarks =
      totalCount > 0 ? Math.round((passedCount / totalCount) * maxMarks) : 0;

    return {
      ok: true,
      compiled: true,
      compilerLabel,
      results,
      awardedMarks,
      maxMarks,
      passedCount,
      totalCount,
      compilationError: firstRuntimeErr,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}
