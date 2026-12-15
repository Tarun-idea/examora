import fs from 'fs';
import vm from 'node:vm';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const MAX_OUTPUT_CHARS = 64 * 1024;
const PER_RUN_TIMEOUT_MS = 2000;

/**
 * Preserves spaces immediately following commas inside C/C++ double-quoted string literals.
 * JSCPP's preprocessor trims spaces after commas inside function-call arguments such as
 * printf("Hello, World!\n") unless the space is encoded as \x20.
 */
function preserveCommaSpacesInStrings(source) {
  let out = '';
  let i = 0;
  const len = source.length;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (inDouble) {
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inDouble = false;
        i++;
        continue;
      }
      if (ch === ',') {
        out += ',';
        i++;
        while (i < len && source[i] === ' ') {
          out += '\\x20';
          i++;
        }
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      out += '//';
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '/*';
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") {
      out += ch;
      inSingle = true;
      i++;
      continue;
    }
    if (ch === '"') {
      out += ch;
      inDouble = true;
      i++;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/**
 * Formats C printf-style format strings faithfully for JSCPP fallback execution.
 */
function formatPrintf(formatStr, args) {
  let argIdx = 0;
  let out = '';
  let i = 0;
  const len = formatStr.length;

  while (i < len) {
    if (formatStr[i] !== '%') {
      out += formatStr[i++];
      continue;
    }
    if (i + 1 < len && formatStr[i + 1] === '%') {
      out += '%';
      i += 2;
      continue;
    }

    const start = i++;
    let flags = '';
    while (i < len && '+- #0'.includes(formatStr[i])) {
      flags += formatStr[i++];
    }
    let widthStr = '';
    if (i < len && formatStr[i] === '*') {
      widthStr = String(Number(args[argIdx++] ?? 0));
      i++;
    } else {
      while (i < len && formatStr[i] >= '0' && formatStr[i] <= '9') {
        widthStr += formatStr[i++];
      }
    }
    let precStr = '';
    let hasPrec = false;
    if (i < len && formatStr[i] === '.') {
      hasPrec = true;
      i++;
      if (i < len && formatStr[i] === '*') {
        precStr = String(Math.max(0, Number(args[argIdx++] ?? 0)));
        i++;
      } else {
        while (i < len && formatStr[i] >= '0' && formatStr[i] <= '9') {
          precStr += formatStr[i++];
        }
      }
    }
    // Length modifiers (hh, h, l, ll, z, j, t, L)
    while (i < len && 'hlzjLt'.includes(formatStr[i])) {
      i++;
    }
    if (i >= len) {
      out += formatStr.slice(start);
      break;
    }

    const spec = formatStr[i++];
    const rawVal = args[argIdx++];
    const width = widthStr ? parseInt(widthStr, 10) : 0;
    const prec = hasPrec ? (precStr ? parseInt(precStr, 10) : 0) : null;
    const leftAlign = flags.includes('-');
    const zeroPad = flags.includes('0') && !leftAlign;
    const plusSign = flags.includes('+');
    const spaceSign = flags.includes(' ');

    let formatted = '';
    switch (spec) {
      case 'd':
      case 'i': {
        const n = Math.trunc(Number(rawVal ?? 0));
        const sign = n < 0 ? '-' : plusSign ? '+' : spaceSign ? ' ' : '';
        let digits = String(Math.abs(n));
        if (prec !== null) digits = digits.padStart(prec, '0');
        formatted = sign + digits;
        if (zeroPad && prec === null && formatted.length < width) {
          formatted = sign + digits.padStart(width - sign.length, '0');
        }
        break;
      }
      case 'u': {
        const n = (Math.trunc(Number(rawVal ?? 0)) >>> 0);
        let digits = String(n);
        if (prec !== null) digits = digits.padStart(prec, '0');
        formatted = digits;
        break;
      }
      case 'x':
      case 'X': {
        const n = (Math.trunc(Number(rawVal ?? 0)) >>> 0);
        let digits = n.toString(16);
        if (spec === 'X') digits = digits.toUpperCase();
        if (prec !== null) digits = digits.padStart(prec, '0');
        formatted = (flags.includes('#') && n !== 0 ? (spec === 'X' ? '0X' : '0x') : '') + digits;
        break;
      }
      case 'o': {
        const n = (Math.trunc(Number(rawVal ?? 0)) >>> 0);
        let digits = n.toString(8);
        if (prec !== null) digits = digits.padStart(prec, '0');
        formatted = digits;
        break;
      }
      case 'f':
      case 'F': {
        const n = Number(rawVal ?? 0);
        const p = prec !== null ? Math.min(prec, 20) : 6;
        const sign = n < 0 ? '-' : plusSign ? '+' : spaceSign ? ' ' : '';
        formatted = sign + Math.abs(n).toFixed(p);
        break;
      }
      case 'e':
      case 'E': {
        const n = Number(rawVal ?? 0);
        const p = prec !== null ? Math.min(prec, 20) : 6;
        formatted = n.toExponential(p);
        if (spec === 'E') formatted = formatted.toUpperCase();
        break;
      }
      case 'g':
      case 'G': {
        const n = Number(rawVal ?? 0);
        const p = prec !== null ? Math.max(1, Math.min(prec, 20)) : 6;
        formatted = Number(n.toPrecision(p)).toString();
        if (spec === 'G') formatted = formatted.toUpperCase();
        break;
      }
      case 'c': {
        const code = typeof rawVal === 'string' ? rawVal.charCodeAt(0) : Number(rawVal ?? 0);
        formatted = String.fromCharCode(code & 0xff);
        break;
      }
      case 's': {
        let s = String(rawVal ?? '');
        if (prec !== null) s = s.slice(0, prec);
        formatted = s;
        break;
      }
      case 'p': {
        formatted = '0x' + (Number(rawVal ?? 0) >>> 0).toString(16);
        break;
      }
      default: {
        formatted = '%' + spec;
        break;
      }
    }

    if (width > formatted.length) {
      const padChar = zeroPad && 'diuxXofFeEgG'.includes(spec) ? '0' : ' ';
      formatted = leftAlign
        ? formatted.padEnd(width, ' ')
        : formatted.padStart(width, padChar);
    }
    out += formatted;
  }

  return out;
}

/**
 * Builds a custom, standards-faithful stdio.h / cstdio header implementation for JSCPP.
 * Fixes array-element pointer writes (&a[i]), multi-char length modifiers (%lf/%ld/%lld),
 * puts() trailing newline, fgets()/stdin, and EOF return counts.
 */
function createStdioInclude(inputText, writeOut) {
  return {
    load(rt) {
      const charPtr = rt.normalPointerType(rt.charTypeLiteral);
      let cursor = 0;
      const buf = String(inputText ?? '');

      const getStringArg = (val) => {
        if (!val) return '';
        if (rt.isStringType(val.t)) {
          const target = val.v.target;
          const startPos = typeof val.v.position === 'number' ? val.v.position : 0;
          let res = '';
          for (let i = startPos; i < target.length; i++) {
            const c = target[i];
            if (!c || c.v === 0) break;
            res += String.fromCharCode(c.v);
          }
          return res;
        }
        return String(val.v ?? '');
      };

      const writeCharBuffer = (pointer, str, maxLen) => {
        if (!pointer || !pointer.v || !pointer.v.target) {
          rt.raiseException('Invalid character buffer passed to stdio function');
        }
        const target = pointer.v.target;
        const startPos = typeof pointer.v.position === 'number' ? pointer.v.position : 0;
        const cap = maxLen !== undefined ? Math.min(maxLen - 1, target.length - startPos - 1) : target.length - startPos - 1;
        const limit = Math.max(0, Math.min(str.length, cap));
        for (let i = 0; i < limit; i++) {
          target[startPos + i] = rt.val(rt.charTypeLiteral, str.charCodeAt(i), true);
        }
        if (startPos + limit < target.length) {
          target[startPos + limit] = rt.val(rt.charTypeLiteral, 0, true);
        }
      };

      const assignPointerValue = (pointer, value, isStringVal) => {
        if (!pointer) return;
        if (isStringVal) {
          writeCharBuffer(pointer, String(value));
          return;
        }
        // Array element pointer (e.g. &a[i] in JSCPP is an array pointer with position = i)
        if (rt.isArrayType(pointer)) {
          const target = pointer.v.target;
          const pos = typeof pointer.v.position === 'number' ? pointer.v.position : 0;
          if (!target || pos < 0 || pos >= target.length) {
            rt.raiseException('Array index out of bounds in scanf');
          }
          const eleType = pointer.t.eleType;
          const numericVal =
            typeof value === 'string' && !rt.isNumericType(eleType)
              ? value.charCodeAt(0)
              : Number(value);
          const coerced = rt.val(eleType, numericVal, true);
          target[pos].v = coerced.v;
          return;
        }
        // Scalar pointer (e.g. &x)
        if (rt.isNormalPointerType(pointer)) {
          const targetType = pointer.t.targetType;
          const numericVal =
            typeof value === 'string'
              ? (rt.isNumericType(targetType) && targetType.name !== 'char'
                  ? Number(value)
                  : value.charCodeAt(0))
              : Number(value);
          const coerced = rt.val(targetType, numericVal, true);
          pointer.v.target.v = coerced.v;
          return;
        }
        rt.raiseException('Invalid pointer argument passed to scanf');
      };

      const extractPrintfValues = (formatStr, params) => {
        const specs = [];
        let i = 0;
        while (i < formatStr.length) {
          if (formatStr[i] === '%') {
            if (formatStr[i + 1] === '%') {
              i += 2;
              continue;
            }
            i++;
            while (i < formatStr.length && '+- #0'.includes(formatStr[i])) i++;
            if (formatStr[i] === '*') {
              specs.push('d');
              i++;
            } else {
              while (i < formatStr.length && formatStr[i] >= '0' && formatStr[i] <= '9') i++;
            }
            if (formatStr[i] === '.') {
              i++;
              if (formatStr[i] === '*') {
                specs.push('d');
                i++;
              } else {
                while (i < formatStr.length && formatStr[i] >= '0' && formatStr[i] <= '9') i++;
              }
            }
            while (i < formatStr.length && 'hlzjLt'.includes(formatStr[i])) i++;
            if (i < formatStr.length) {
              specs.push(formatStr[i]);
              i++;
            }
          } else {
            i++;
          }
        }

        const values = [];
        for (let idx = 0; idx < specs.length; idx++) {
          const p = params[idx];
          const spec = specs[idx];
          if (!p) {
            values.push(spec === 's' ? '' : 0);
            continue;
          }
          if (spec === 's') {
            values.push(getStringArg(p));
          } else if (spec === 'c') {
            values.push(Number(p.v ?? 0));
          } else if (spec === 'p') {
            values.push(typeof p.v?.position === 'number' ? p.v.position : 0);
          } else {
            values.push(Number(p.v ?? 0));
          }
        }
        return values;
      };

      const runScanf = (sourceStr, startOffset, formatStr, args) => {
        let pos = startOffset;
        let argIdx = 0;
        let assigned = 0;
        let fi = 0;

        const skipWs = () => {
          while (pos < sourceStr.length && /\s/.test(sourceStr[pos])) pos++;
        };

        while (fi < formatStr.length) {
          const fch = formatStr[fi];
          if (/\s/.test(fch)) {
            skipWs();
            while (fi < formatStr.length && /\s/.test(formatStr[fi])) fi++;
            continue;
          }
          if (fch !== '%') {
            if (pos < sourceStr.length && sourceStr[pos] === fch) {
              pos++;
              fi++;
              continue;
            }
            break;
          }
          if (formatStr[fi + 1] === '%') {
            if (pos < sourceStr.length && sourceStr[pos] === '%') {
              pos++;
              fi += 2;
              continue;
            }
            break;
          }

          fi++;
          let suppress = false;
          if (formatStr[fi] === '*') {
            suppress = true;
            fi++;
          }
          let widthStr = '';
          while (fi < formatStr.length && formatStr[fi] >= '0' && formatStr[fi] <= '9') {
            widthStr += formatStr[fi++];
          }
          const maxWidth = widthStr ? parseInt(widthStr, 10) : Infinity;
          while (fi < formatStr.length && 'hlzjLt'.includes(formatStr[fi])) fi++;
          if (fi >= formatStr.length) break;

          const spec = formatStr[fi++];
          if (spec === '[') {
            // Scanset e.g. %[^\n]
            let invert = false;
            if (formatStr[fi] === '^') {
              invert = true;
              fi++;
            }
            let setChars = '';
            while (fi < formatStr.length && formatStr[fi] !== ']') {
              if (formatStr[fi] === '\\' && formatStr[fi + 1] === 'n') {
                setChars += '\n';
                fi += 2;
              } else {
                setChars += formatStr[fi++];
              }
            }
            if (formatStr[fi] === ']') fi++;
            let matched = '';
            while (pos < sourceStr.length && matched.length < maxWidth) {
              const inSet = setChars.includes(sourceStr[pos]);
              if (invert ? inSet : !inSet) break;
              matched += sourceStr[pos++];
            }
            if (matched.length === 0) break;
            if (!suppress) {
              assignPointerValue(args[argIdx++], matched, true);
              assigned++;
            }
            continue;
          }

          if (spec === 'c') {
            if (pos >= sourceStr.length) break;
            const ch = sourceStr[pos++];
            if (!suppress) {
              assignPointerValue(args[argIdx++], ch.charCodeAt(0), false);
              assigned++;
            }
            continue;
          }

          skipWs();
          if (pos >= sourceStr.length) break;

          if (spec === 's') {
            let word = '';
            while (
              pos < sourceStr.length &&
              !/\s/.test(sourceStr[pos]) &&
              word.length < maxWidth
            ) {
              word += sourceStr[pos++];
            }
            if (!word) break;
            if (!suppress) {
              assignPointerValue(args[argIdx++], word, true);
              assigned++;
            }
            continue;
          }

          const rem = sourceStr.slice(pos, maxWidth === Infinity ? undefined : pos + maxWidth);
          let match = null;
          let parsedNum = 0;

          if (spec === 'd' || spec === 'i' || spec === 'u') {
            match = rem.match(spec === 'i' ? /^[+-]?(?:0[xX][0-9a-fA-F]+|0[0-7]*|\d+)/ : /^[+-]?\d+/);
            if (!match) break;
            pos += match[0].length;
            parsedNum = spec === 'i' ? parseInt(match[0], 0) : parseInt(match[0], 10);
          } else if (spec === 'x' || spec === 'X') {
            match = rem.match(/^[+-]?(?:0[xX])?[0-9a-fA-F]+/);
            if (!match) break;
            pos += match[0].length;
            parsedNum = parseInt(match[0], 16);
          } else if (spec === 'o') {
            match = rem.match(/^[+-]?[0-7]+/);
            if (!match) break;
            pos += match[0].length;
            parsedNum = parseInt(match[0], 8);
          } else if (spec === 'f' || spec === 'F' || spec === 'e' || spec === 'E' || spec === 'g' || spec === 'G') {
            match = rem.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
            if (!match) break;
            pos += match[0].length;
            parsedNum = parseFloat(match[0]);
          } else {
            break;
          }

          if (!suppress) {
            assignPointerValue(args[argIdx++], parsedNum, false);
            assigned++;
          }
        }

        if (assigned === 0 && startOffset >= sourceStr.length) {
          return { count: -1, nextPos: pos };
        }
        return { count: assigned, nextPos: pos };
      };

      rt.defVar('EOF', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, -1));
      rt.defVar('NULL', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 0));
      rt.defVar('stdin', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 0));
      rt.defVar('stdout', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 1));
      rt.defVar('stderr', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 2));

      rt.regFunc(
        (rtInner, _this, format, ...params) => {
          const fmt = getStringArg(format);
          const vals = extractPrintfValues(fmt, params);
          const rendered = formatPrintf(fmt, vals);
          writeOut(rendered);
          return rtInner.val(rtInner.intTypeLiteral, rendered.length);
        },
        'global',
        'printf',
        [charPtr, '?'],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner, _this, target, format, ...params) => {
          const fmt = getStringArg(format);
          const vals = extractPrintfValues(fmt, params);
          const rendered = formatPrintf(fmt, vals);
          writeCharBuffer(target, rendered);
          return rtInner.val(rtInner.intTypeLiteral, rendered.length);
        },
        'global',
        'sprintf',
        [charPtr, charPtr, '?'],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner, _this, strPtr) => {
          const text = getStringArg(strPtr);
          writeOut(text + '\n');
          return rtInner.val(rtInner.intTypeLiteral, text.length + 1);
        },
        'global',
        'puts',
        [charPtr],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner, _this, chVal) => {
          const code = Number(chVal?.v ?? 0) & 0xff;
          writeOut(String.fromCharCode(code));
          return rtInner.val(rtInner.intTypeLiteral, code);
        },
        'global',
        'putchar',
        [rt.intTypeLiteral],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner) => {
          if (cursor >= buf.length) {
            return rtInner.val(rtInner.intTypeLiteral, -1);
          }
          const code = buf.charCodeAt(cursor++);
          return rtInner.val(rtInner.intTypeLiteral, code);
        },
        'global',
        'getchar',
        [],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner, _this, targetPtr) => {
          if (cursor >= buf.length) {
            writeCharBuffer(targetPtr, '');
            return rtInner.val(charPtr, targetPtr.v);
          }
          const nlIdx = buf.indexOf('\n', cursor);
          const line = nlIdx === -1 ? buf.slice(cursor) : buf.slice(cursor, nlIdx);
          cursor = nlIdx === -1 ? buf.length : nlIdx + 1;
          writeCharBuffer(targetPtr, line.replace(/\r$/, ''));
          return rtInner.val(charPtr, targetPtr.v);
        },
        'global',
        'gets',
        [charPtr],
        charPtr
      );

      rt.regFunc(
        (rtInner, _this, targetPtr, maxCount) => {
          const limit = Math.max(1, Number(maxCount?.v ?? 256));
          if (cursor >= buf.length) {
            writeCharBuffer(targetPtr, '', limit);
            return rtInner.val(rtInner.intTypeLiteral, 0);
          }
          let line = '';
          while (cursor < buf.length && line.length < limit - 1) {
            const c = buf[cursor++];
            line += c;
            if (c === '\n') break;
          }
          writeCharBuffer(targetPtr, line, limit);
          return rtInner.val(charPtr, targetPtr.v);
        },
        'global',
        'fgets',
        [charPtr, rt.intTypeLiteral, rt.intTypeLiteral],
        charPtr
      );

      rt.regFunc(
        (rtInner, _this, formatPtr, ...args) => {
          const fmt = getStringArg(formatPtr);
          const res = runScanf(buf, cursor, fmt, args);
          cursor = res.nextPos;
          return rtInner.val(rtInner.intTypeLiteral, res.count);
        },
        'global',
        'scanf',
        [charPtr, '?'],
        rt.intTypeLiteral
      );

      rt.regFunc(
        (rtInner, _this, srcPtr, formatPtr, ...args) => {
          const src = getStringArg(srcPtr);
          const fmt = getStringArg(formatPtr);
          const res = runScanf(src, 0, fmt, args);
          return rtInner.val(rtInner.intTypeLiteral, res.count);
        },
        'global',
        'sscanf',
        [charPtr, charPtr, '?'],
        rt.intTypeLiteral
      );
    },
  };
}

function createCtypeInclude() {
  return {
    load(rt) {
      const reg = (name, fn) => {
        rt.regFunc(
          (rtInner, _this, c) =>
            rtInner.val(rtInner.intTypeLiteral, fn(Number(c?.v ?? 0))),
          'global',
          name,
          [rt.intTypeLiteral],
          rt.intTypeLiteral
        );
      };
      reg('isalpha', (c) => ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1 : 0));
      reg('isdigit', (c) => (c >= 48 && c <= 57 ? 1 : 0));
      reg('isalnum', (c) =>
        (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) ? 1 : 0
      );
      reg('isspace', (c) => (c === 32 || (c >= 9 && c <= 13) ? 1 : 0));
      reg('isupper', (c) => (c >= 65 && c <= 90 ? 1 : 0));
      reg('islower', (c) => (c >= 97 && c <= 122 ? 1 : 0));
      reg('toupper', (c) => (c >= 97 && c <= 122 ? c - 32 : c));
      reg('tolower', (c) => (c >= 65 && c <= 90 ? c + 32 : c));
    },
  };
}

function createLimitsInclude() {
  return {
    load(rt) {
      rt.defVar('CHAR_BIT', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 8));
      rt.defVar('INT_MAX', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 2147483647));
      rt.defVar('INT_MIN', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, -2147483648));
      rt.defVar('LONG_MAX', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 2147483647));
      rt.defVar('LONG_MIN', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, -2147483648));
      rt.defVar('SHRT_MAX', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, 32767));
      rt.defVar('SHRT_MIN', rt.intTypeLiteral, rt.val(rt.intTypeLiteral, -32768));
    },
  };
}

function createNoopInclude() {
  return {
    load() {
      // Built-in bool/true/false or integer types already supported by JSCPP
    },
  };
}

function createAlgorithmInclude() {
  return {
    load(rt) {
      const registerMinMax = (type) => {
        rt.regFunc(
          (rtInner, _this, a, b) =>
            rtInner.val(type, Math.min(Number(a?.v ?? 0), Number(b?.v ?? 0))),
          'global',
          'min',
          [type, type],
          type
        );
        rt.regFunc(
          (rtInner, _this, a, b) =>
            rtInner.val(type, Math.max(Number(a?.v ?? 0), Number(b?.v ?? 0))),
          'global',
          'max',
          [type, type],
          type
        );
      };
      registerMinMax(rt.intTypeLiteral);
      registerMinMax(rt.doubleTypeLiteral);

      const extractSlice = (beginPtr, endPtr) => {
        if (!beginPtr?.v?.target || !endPtr?.v?.target) return null;
        const target = beginPtr.v.target;
        const start = typeof beginPtr.v.position === 'number' ? beginPtr.v.position : 0;
        const end = typeof endPtr.v.position === 'number' ? endPtr.v.position : target.length;
        if (start < 0 || end > target.length || start >= end) return null;
        return { target, start, end };
      };

      const arrTypes = [rt.intTypeLiteral, rt.doubleTypeLiteral, rt.charTypeLiteral];
      for (const eleType of arrTypes) {
        const ptrType = rt.normalPointerType(eleType);
        rt.regFunc(
          (_rtInner, _this, beginPtr, endPtr) => {
            const slice = extractSlice(beginPtr, endPtr);
            if (!slice) return;
            const vals = [];
            for (let i = slice.start; i < slice.end; i++) {
              vals.push(Number(slice.target[i]?.v ?? 0));
            }
            vals.sort((a, b) => a - b);
            for (let i = 0; i < vals.length; i++) {
              slice.target[slice.start + i].v = vals[i];
            }
          },
          'global',
          'sort',
          [ptrType, ptrType],
          rt.voidTypeLiteral
        );

        rt.regFunc(
          (_rtInner, _this, beginPtr, endPtr) => {
            const slice = extractSlice(beginPtr, endPtr);
            if (!slice) return;
            let l = slice.start;
            let r = slice.end - 1;
            while (l < r) {
              const tmp = slice.target[l].v;
              slice.target[l].v = slice.target[r].v;
              slice.target[r].v = tmp;
              l++;
              r--;
            }
          },
          'global',
          'reverse',
          [ptrType, ptrType],
          rt.voidTypeLiteral
        );
      }

      rt.regFunc(
        (_rtInner, _this, a, b) => {
          if (a && b && typeof a.v === 'number' && typeof b.v === 'number') {
            const tmp = a.v;
            a.v = b.v;
            b.v = tmp;
          }
        },
        'global',
        'swap',
        [rt.intTypeLiteral, rt.intTypeLiteral],
        rt.voidTypeLiteral
      );
    },
  };
}

function createNumericInclude() {
  return {
    load(rt) {
      const gcdCalc = (a, b) => {
        let x = Math.abs(Math.trunc(a));
        let y = Math.abs(Math.trunc(b));
        while (y !== 0) {
          const t = x % y;
          x = y;
          y = t;
        }
        return x;
      };
      rt.regFunc(
        (rtInner, _this, a, b) =>
          rtInner.val(rtInner.intTypeLiteral, gcdCalc(Number(a?.v ?? 0), Number(b?.v ?? 0))),
        'global',
        'gcd',
        [rt.intTypeLiteral, rt.intTypeLiteral],
        rt.intTypeLiteral
      );
      rt.regFunc(
        (rtInner, _this, a, b) => {
          const av = Math.abs(Math.trunc(Number(a?.v ?? 0)));
          const bv = Math.abs(Math.trunc(Number(b?.v ?? 0)));
          const g = gcdCalc(av, bv);
          return rtInner.val(rtInner.intTypeLiteral, g === 0 ? 0 : Math.trunc((av / g) * bv));
        },
        'global',
        'lcm',
        [rt.intTypeLiteral, rt.intTypeLiteral],
        rt.intTypeLiteral
      );
    },
  };
}

/**
 * ISO C/C++ allows omitting `return 0;` at the end of `main()`, whereas JSCPP requires
 * an explicit return value for `int main()`. Safely inserts `return 0;` immediately
 * before main()'s closing brace.
 */
function ensureMainReturnsZero(source) {
  const mainMatch = /\bint\s+main\s*\([^)]*\)\s*\{/.exec(source);
  if (!mainMatch) return source;
  const openIdx = mainMatch.index + mainMatch[0].length - 1;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    const next = i + 1 < source.length ? source[i + 1] : '';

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
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return `${source.slice(0, i)}\nreturn 0;\n${source.slice(i)}`;
      }
    }
  }
  return source;
}

function runJscppOnce(source, inputText) {
  const JSCPP = require('JSCPP');
  const startMs = Date.now();
  let stdout = '';
  let outputExceeded = false;

  const preparedSource = ensureMainReturnsZero(preserveCommaSpacesInStrings(source))
    // Remove unsupported college/C23-only preprocessor lines that JSCPP ignores
    .replace(/^\s*#\s*include\s*<\s*conio\.h\s*>\s*$/gm, '')
    .replace(/^\s*#\s*include\s*<\s*bits\/stdc\+\+\.h\s*>\s*$/gm, '#include <iostream>\n#include <cstdio>\n#include <cmath>\n#include <cstring>\n#include <cstdlib>\n#include <algorithm>');

  const stdioInclude = createStdioInclude(inputText, (chunk) => {
    if (outputExceeded) return;
    stdout += chunk;
    if (stdout.length > MAX_OUTPUT_CHARS) {
      stdout = stdout.slice(0, MAX_OUTPUT_CHARS);
      outputExceeded = true;
    }
  });

  const ctypeInclude = createCtypeInclude();
  const limitsInclude = createLimitsInclude();
  const noopInclude = createNoopInclude();
  const algorithmInclude = createAlgorithmInclude();
  const numericInclude = createNumericInclude();

  try {
    const exitCode = JSCPP.run(preparedSource, String(inputText ?? ''), {
      stdio: {
        write(s) {
          if (outputExceeded) return;
          stdout += String(s ?? '');
          if (stdout.length > MAX_OUTPUT_CHARS) {
            stdout = stdout.slice(0, MAX_OUTPUT_CHARS);
            outputExceeded = true;
          }
        },
      },
      includes: {
        'stdio.h': stdioInclude,
        cstdio: stdioInclude,
        'ctype.h': ctypeInclude,
        cctype: ctypeInclude,
        'limits.h': limitsInclude,
        climits: limitsInclude,
        'stdbool.h': noopInclude,
        'stdint.h': noopInclude,
        cstdint: noopInclude,
        algorithm: algorithmInclude,
        utility: algorithmInclude,
        numeric: numericInclude,
      },
      unsigned_overflow: 'ignore',
      maxTimeout: PER_RUN_TIMEOUT_MS,
    });

    return {
      stdout,
      stderr: outputExceeded
        ? 'Output Limit Exceeded (64 KB) — Program printed too much output.'
        : '',
      exitCode: typeof exitCode === 'number' ? exitCode : 0,
      timedOut: false,
      outputExceeded,
      elapsedMs: Date.now() - startMs,
      compileError: null,
    };
  } catch (err) {
    const rawMsg = String(err?.message || err || 'Execution error').trim();
    const isTimeout = /timeout|time limit/i.test(rawMsg);
    const isSyntax =
      /SyntaxError|Expected |parsing|undeclared|not defined|unknown type|header .* not found|cannot find/i.test(
        rawMsg
      );
    return {
      stdout,
      stderr: isTimeout
        ? 'Time Limit Exceeded (2.0s) — Check for infinite loops or missing input.'
        : rawMsg,
      exitCode: 1,
      timedOut: isTimeout,
      outputExceeded,
      elapsedMs: Date.now() - startMs,
      compileError: !isTimeout && isSyntax ? rawMsg : null,
    };
  }
}

async function runPyodideBatch(source, inputs) {
  const { loadPyodide } = await import('pyodide');
  const pyodide = await loadPyodide();

  // Disable outbound network, dynamic module loading, and dangerous Node internals after Pyodide WASM finishes loading
  try {
    const Module = require('module');
    Module._load = function (request) {
      throw new Error(`Sandbox Security Restriction: module "${String(request || '')}" is not allowed.`);
    };
  } catch {
    // ignore
  }
  for (const netGlobal of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource', 'Request', 'Response', 'Headers']) {
    try {
      Object.defineProperty(globalThis, netGlobal, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      // ignore non-configurable globals
    }
  }
  for (const procFn of ['getBuiltinModule', 'dlopen', 'kill', 'mainModule']) {
    try {
      Object.defineProperty(process, procFn, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      // ignore non-configurable process props
    }
  }

  // Install a permanent CPython audit hook inside Pyodide before compiling/running any student code,
  // blocking access to JS/Pyodide bridges, network/process/dynamic-loader modules, and restricted paths.
  pyodide.runPython(`
import sys, os

def _ef_install_sandbox():
    _active = [False]
    _blocked_mod_roots = frozenset({
        'js', 'pyodide', 'pyodide_js', '_pyodide', '_pyodide_core', '_pyodide_js',
        'emscripten', 'ctypes', 'subprocess', 'socket', 'http', 'urllib',
        'shutil', 'pty', 'fcntl', 'resource', 'signal', 'webbrowser',
        'ftplib', 'smtplib', 'telnetlib', 'xmlrpc', 'multiprocessing', 'ssl',
        'importlib',
    })
    _blocked_events = frozenset({
        'os.system', 'os.popen', 'subprocess.Popen',
        'os.exec', 'os.spawn', 'os.fork', 'os.posix_spawn',
        'os.remove', 'os.unlink', 'os.rmdir', 'os.rename', 'os.replace',
        'os.chmod', 'os.chown', 'os.mkdir', 'os.listdir', 'os.scandir', 'os.walk',
        'shutil.rmtree', 'shutil.copyfile', 'shutil.move',
        'socket.connect', 'socket.bind', 'socket.getaddrinfo', 'socket.gethostbyname',
        'urllib.Request', 'http.client.connect', 'ctypes.dlopen', 'ctypes.dlsym',
    })

    def _audit_hook(event, args):
        if not _active[0]:
            return
        if event in _blocked_events:
            raise PermissionError(f'Sandbox Security Restriction: {event} is not allowed.')
        if event == 'import':
            mod_name = str(args[0]) if args and args[0] is not None else ''
            root = mod_name.split('.')[0]
            if root in _blocked_mod_roots or mod_name in _blocked_mod_roots:
                raise PermissionError(f'Sandbox Security Restriction: importing "{mod_name}" is not allowed.')
        if event == 'open':
            target = args[0] if len(args) > 0 else None
            if isinstance(target, int):
                if target not in (0, 1, 2):
                    raise PermissionError('Sandbox Security Restriction: raw file descriptor access is blocked.')
                return
            path_str = target.decode('utf-8', 'ignore') if isinstance(target, bytes) else str(target or '')
            if path_str.startswith('/') or '..' in path_str:
                raise PermissionError('Sandbox Security Restriction: file access outside sandbox is blocked.')

    sys.addaudithook(_audit_hook)

    def _exec_isolated(compiled_code, namespace):
        hidden_mods = {}
        for k in list(sys.modules.keys()):
            root = k.split('.')[0]
            if root in _blocked_mod_roots or k in _blocked_mod_roots:
                hidden_mods[k] = sys.modules.pop(k)
        _active[0] = True
        try:
            exec(compiled_code, namespace, namespace)
        finally:
            _active[0] = False
            sys.modules.update(hidden_mods)

    return _exec_isolated

__ef_exec_isolated = _ef_install_sandbox()
del _ef_install_sandbox
`);

  // Compile once to catch SyntaxErrors upfront
  pyodide.globals.set('__ef_source', source);
  const syntaxCheck = pyodide.runPython(`
import traceback
__ef_compiled = None
__ef_compile_err = ""
try:
    __ef_compiled = compile(__ef_source, "main.py", "exec")
except SyntaxError as e:
    __ef_compile_err = "".join(traceback.format_exception_only(type(e), e)).strip()
__ef_compile_err
`);

  if (syntaxCheck) {
    return {
      compileError: String(syntaxCheck),
      runs: inputs.map(() => ({
        stdout: '',
        stderr: String(syntaxCheck),
        exitCode: 1,
        timedOut: false,
        outputExceeded: false,
        elapsedMs: 0,
      })),
    };
  }

  const runs = [];
  for (const inputText of inputs) {
    const t0 = Date.now();
    pyodide.globals.set('__ef_stdin', String(inputText ?? ''));
    const jsonRes = pyodide.runPython(`
import sys, io, json, traceback

_orig_in, _orig_out, _orig_err = sys.stdin, sys.stdout, sys.stderr
sys.stdin = io.StringIO(__ef_stdin)
_out_buf = io.StringIO()
_err_buf = io.StringIO()
sys.stdout = _out_buf
sys.stderr = _err_buf
_exit_code = 0

try:
    _ns = {"__name__": "__main__"}
    __ef_exec_isolated(__ef_compiled, _ns)
except SystemExit as se:
    if isinstance(se.code, int):
        _exit_code = se.code
    elif se.code not in (None, 0):
        _exit_code = 1
        _err_buf.write(str(se.code) + "\\n")
except Exception as exc:
    _exit_code = 1
    tb_lines = traceback.format_exception(type(exc), exc, exc.__traceback__)
    _err_buf.write("".join(tb_lines[-3:]).strip())
finally:
    sys.stdin, sys.stdout, sys.stderr = _orig_in, _orig_out, _orig_err

json.dumps({
    "stdout": _out_buf.getvalue(),
    "stderr": _err_buf.getvalue(),
    "exitCode": _exit_code,
})
`);
    const parsed = JSON.parse(String(jsonRes));
    let outStr = String(parsed.stdout || '');
    let outputExceeded = false;
    if (outStr.length > MAX_OUTPUT_CHARS) {
      outStr = outStr.slice(0, MAX_OUTPUT_CHARS);
      outputExceeded = true;
    }
    runs.push({
      stdout: outStr,
      stderr: outputExceeded
        ? 'Output Limit Exceeded (64 KB) — Program printed too much output.'
        : String(parsed.stderr || ''),
      exitCode: Number(parsed.exitCode ?? 0),
      timedOut: false,
      outputExceeded,
      elapsedMs: Date.now() - t0,
    });
  }

  return { compileError: null, runs };
}

/**
 * ============================================================================
 * Built-in Sandboxed Java Execution Engine (VM-Isolated, Zero Host Access)
 * ============================================================================
 * Supports auto-detected main class, helper/nested classes, Scanner,
 * BufferedReader + InputStreamReader + StringTokenizer, StringBuilder,
 * Arrays, Collections, ArrayList, LinkedList, HashMap, TreeMap, HashSet,
 * TreeSet, Stack, ArrayDeque, PriorityQueue, Integer/Long/Double/Character,
 * Math, integer division semantics, enhanced for-loops, lambdas, and printf.
 */

function stripJavaCommentsAndMaskLiterals(source) {
  const strings = [];
  const chars = [];
  let out = '';
  let i = 0;
  const len = source.length;
  let line = 1;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < len) {
        if (source[i] === '\n') {
          line++;
          out += '\n';
        }
        if (source[i] === '*' && i + 1 < len && source[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new Error(`CompilationError: Unterminated block comment near line ${line}.`);
      }
      out += ' ';
      continue;
    }
    // Text block """ ... """
    if (ch === '"' && next === '"' && i + 2 < len && source[i + 2] === '"') {
      i += 3;
      if (source[i] === '\n') {
        line++;
        i++;
      }
      let raw = '';
      let closed = false;
      while (i < len) {
        if (source[i] === '"' && source[i + 1] === '"' && source[i + 2] === '"') {
          i += 3;
          closed = true;
          break;
        }
        if (source[i] === '\n') line++;
        raw += source[i++];
      }
      if (!closed) {
        throw new Error(`CompilationError: Unterminated text block near line ${line}.`);
      }
      const idx = strings.length;
      strings.push(JSON.stringify(raw));
      out += `__JSTR_${idx}__`;
      continue;
    }
    // Double-quoted string literal
    if (ch === '"') {
      let lit = '"';
      i++;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\n') {
          throw new Error(`CompilationError: Unclosed string literal on line ${line}.`);
        }
        if (c === '\\' && i + 1 < len) {
          lit += c + source[i + 1];
          i += 2;
          continue;
        }
        lit += c;
        i++;
        if (c === '"') {
          closed = true;
          break;
        }
      }
      if (!closed) {
        throw new Error(`CompilationError: Unclosed string literal on line ${line}.`);
      }
      const idx = strings.length;
      strings.push(lit);
      out += `__JSTR_${idx}__`;
      continue;
    }
    // Single-quoted char literal
    if (ch === "'") {
      let raw = '';
      i++;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\n') {
          throw new Error(`CompilationError: Unclosed character literal on line ${line}.`);
        }
        if (c === '\\' && i + 1 < len) {
          raw += c + source[i + 1];
          i += 2;
          continue;
        }
        if (c === "'") {
          i++;
          closed = true;
          break;
        }
        raw += c;
        i++;
      }
      if (!closed) {
        throw new Error(`CompilationError: Unclosed character literal on line ${line}.`);
      }
      let decoded = raw;
      if (raw.startsWith('\\')) {
        const escMap = {
          '\\n': '\n',
          '\\r': '\r',
          '\\t': '\t',
          '\\b': '\b',
          '\\f': '\f',
          '\\0': '\0',
          "\\'": "'",
          '\\"': '"',
          '\\\\': '\\',
        };
        if (raw in escMap) {
          decoded = escMap[raw];
        } else if (raw.startsWith('\\u') && raw.length === 6) {
          decoded = String.fromCharCode(parseInt(raw.slice(2), 16));
        } else {
          decoded = raw.slice(1);
        }
      }
      const idx = chars.length;
      chars.push({
        raw,
        decoded,
        codePoint: decoded.length > 0 ? decoded.charCodeAt(0) : 0,
        jsString: JSON.stringify(decoded),
      });
      out += `__JCHR_${idx}__`;
      continue;
    }

    if (ch === '\n') line++;
    out += ch;
    i++;
  }

  return { masked: out, strings, chars };
}

function findMatchingDelimiter(str, openIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openCh) depth++;
    else if (str[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function validateBalancedJavaDelimiters(masked) {
  const stack = [];
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const closers = { '}': '{', ')': '(', ']': '[' };
  let line = 1;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '\n') line++;
    if (pairs[ch]) {
      stack.push({ ch, line });
    } else if (closers[ch]) {
      if (stack.length === 0 || stack[stack.length - 1].ch !== closers[ch]) {
        throw new Error(`CompilationError: Unexpected '${ch}' on line ${line}.`);
      }
      stack.pop();
    }
  }
  if (stack.length > 0) {
    const top = stack[stack.length - 1];
    throw new Error(
      `CompilationError: Unclosed '${top.ch}' opened on line ${top.line}.`
    );
  }
}

function splitTopLevelByChar(str, sep) {
  const parts = [];
  let cur = '';
  let p = 0;
  let b = 0;
  let c = 0;
  let a = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const next = str[i + 1] || '';
    if (ch === '(') p++;
    else if (ch === ')') p--;
    else if (ch === '[') b++;
    else if (ch === ']') b--;
    else if (ch === '{') c++;
    else if (ch === '}') c--;
    else if (ch === '<' && next !== '=' && next !== '<' && str[i - 1] !== '<') a++;
    else if (ch === '>' && str[i - 1] !== '-' && str[i - 1] !== '=' && a > 0) a--;
    if (ch === sep && p === 0 && b === 0 && c === 0 && a === 0) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0 || parts.length > 0) parts.push(cur);
  return parts;
}

function getJavaDefaultValue(typeStr) {
  const t = String(typeStr || '').trim().replace(/\s+/g, '');
  if (t.includes('[')) return 'null';
  if (/^(?:byte|short|int|long|float|double)$/.test(t)) return '0';
  if (t === 'boolean') return 'false';
  if (t === 'char') return '"\\u0000"';
  return 'null';
}

function isJavaIntType(typeStr) {
  const t = String(typeStr || '').trim().replace(/\s+/g, '');
  return /^(?:byte|short|int|long)$/.test(t);
}

const JAVA_PRIMITIVE_TYPES = new Set([
  'byte',
  'short',
  'int',
  'long',
  'float',
  'double',
  'boolean',
  'char',
  'void',
]);

const JAVA_KNOWN_REF_TYPES = new Set([
  'String',
  'Object',
  'Integer',
  'Long',
  'Double',
  'Float',
  'Boolean',
  'Character',
  'Byte',
  'Short',
  'Number',
  'StringBuilder',
  'StringBuffer',
  'Scanner',
  'BufferedReader',
  'InputStreamReader',
  'PrintWriter',
  'BufferedWriter',
  'OutputStreamWriter',
  'StringTokenizer',
  'List',
  'ArrayList',
  'LinkedList',
  'Map',
  'HashMap',
  'TreeMap',
  'LinkedHashMap',
  'Set',
  'HashSet',
  'TreeSet',
  'LinkedHashSet',
  'Queue',
  'Deque',
  'ArrayDeque',
  'PriorityQueue',
  'Stack',
  'Collection',
  'Iterable',
  'Iterator',
  'Comparable',
  'Comparator',
  'Exception',
  'RuntimeException',
  'IOException',
  'BigInteger',
  'BigDecimal',
]);

function isJavaTypeName(token, userClassNames) {
  if (!token) return false;
  const base = token.split('.')[0];
  return (
    JAVA_PRIMITIVE_TYPES.has(base) ||
    JAVA_KNOWN_REF_TYPES.has(base) ||
    userClassNames.has(base) ||
    /^[A-Z][A-Za-z0-9_]*$/.test(base)
  );
}

function stripGenericsFromType(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '<') {
      let depth = 1;
      let j = i + 1;
      let validGeneric = true;
      while (j < text.length && depth > 0) {
        const ch = text[j];
        if (ch === '<') depth++;
        else if (ch === '>') depth--;
        else if (/[;{}]/.test(ch)) {
          validGeneric = false;
          break;
        }
        j++;
      }
      if (validGeneric && depth === 0) {
        i = j;
        continue;
      }
    }
    out += text[i++];
  }
  return out;
}

function parseJavaParamList(paramsStr) {
  const trimmed = paramsStr.trim();
  if (!trimmed) return { names: [], intNames: [], intArrayNames: [] };
  const parts = splitTopLevelByChar(trimmed, ',');
  const names = [];
  const intNames = [];
  const intArrayNames = [];
  for (const part of parts) {
    let p = part
      .trim()
      .replace(/@[A-Za-z_]\w*(?:\([^)]*\))?\s*/g, '')
      .replace(/\bfinal\s+/g, '')
      .trim();
    if (!p) continue;
    const isVarargs = /\.\.\.\s*[A-Za-z_]\w*$/.test(p);
    p = stripGenericsFromType(p);
    const m = p.match(/^(.+?)\s*(?:\.\.\.|\s)\s*([A-Za-z_]\w*)\s*(?:\[\s*\])*$/);
    if (m) {
      const typePart = m[1].trim();
      const baseType = typePart.replace(/\[\s*\]/g, '').trim();
      const varName = m[2].trim();
      const isArr = isVarargs || /\[\s*\]/.test(p);
      names.push(isVarargs ? `...${varName}` : varName);
      if (isJavaIntType(baseType)) {
        if (isArr) intArrayNames.push(varName);
        else intNames.push(varName);
      }
    } else {
      const tokens = p.split(/\s+/);
      names.push(tokens[tokens.length - 1]);
    }
  }
  return { names, intNames, intArrayNames };
}

function transformArrayInitializerBraces(expr) {
  // Convert nested {1, 2, {3, 4}} Java array initializer into [1, 2, [3, 4]]
  let out = '';
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '{') out += '[';
    else if (expr[i] === '}') out += ']';
    else out += expr[i];
  }
  return out;
}

function convertNewArrayExpressions(code) {
  // 1) new Type[]{a, b} or new Type[][]{ {1,2}, {3,4} }
  const initRe = /\bnew\s+([A-Za-z_][\w.]*)(?:\s*\[\s*\])+\s*\{/g;
  let result = '';
  let lastIdx = 0;
  let match;
  while ((match = initRe.exec(code)) !== null) {
    const braceStart = match.index + match[0].length - 1;
    const braceEnd = findMatchingDelimiter(code, braceStart, '{', '}');
    if (braceEnd === -1) break;
    result += code.slice(lastIdx, match.index);
    const inner = code.slice(braceStart, braceEnd + 1);
    result += transformArrayInitializerBraces(inner);
    lastIdx = braceEnd + 1;
    initRe.lastIndex = lastIdx;
  }
  result += code.slice(lastIdx);
  code = result;

  // 2) new Type[d1][d2][d3] or new Type[d1][d2] or new Type[d1]
  const sizedRe = /\bnew\s+([A-Za-z_][\w.]*)\s*\[/g;
  result = '';
  lastIdx = 0;
  while ((match = sizedRe.exec(code)) !== null) {
    const typeName = match[1];
    const dims = [];
    let cursor = match.index + match[0].length - 1;
    while (cursor < code.length) {
      while (cursor < code.length && /\s/.test(code[cursor])) cursor++;
      if (code[cursor] !== '[') break;
      const closeIdx = findMatchingDelimiter(code, cursor, '[', ']');
      if (closeIdx === -1) break;
      dims.push(code.slice(cursor + 1, closeIdx).trim());
      cursor = closeIdx + 1;
    }
    if (dims.length === 0) continue;
    const fillVal = getJavaDefaultValue(typeName);
    let replacement;
    if (dims.length === 1) {
      replacement = `__jArr1D(${dims[0]}, ${fillVal})`;
    } else if (dims.length === 2) {
      replacement = dims[1]
        ? `__jArr2D(${dims[0]}, ${dims[1]}, ${fillVal})`
        : `__jArr1D(${dims[0]}, null)`;
    } else if (dims.length === 3) {
      replacement = `__jArr3D(${dims[0]}, ${dims[1] || '0'}, ${dims[2] || '0'}, ${fillVal})`;
    } else {
      replacement = `__jArrND([${dims.map((d) => d || '0').join(', ')}], ${fillVal})`;
    }
    result += code.slice(lastIdx, match.index) + replacement;
    lastIdx = cursor;
    sizedRe.lastIndex = lastIdx;
  }
  result += code.slice(lastIdx);
  return result;
}

function transformTryWithResources(code) {
  const re = /\btry\s*\(/g;
  let result = '';
  let lastIdx = 0;
  let match;
  while ((match = re.exec(code)) !== null) {
    const parenStart = match.index + match[0].length - 1;
    const parenEnd = findMatchingDelimiter(code, parenStart, '(', ')');
    if (parenEnd === -1) break;
    const resources = code
      .slice(parenStart + 1, parenEnd)
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const decls = resources.map((r) => `${r};`).join(' ');
    result += code.slice(lastIdx, match.index) + `{ ${decls} try `;
    // Find matching try block and optional catch/finally to close the wrapper block
    let cursor = parenEnd + 1;
    while (cursor < code.length && /\s/.test(code[cursor])) cursor++;
    if (code[cursor] !== '{') {
      result += code.slice(parenEnd + 1, cursor);
      lastIdx = cursor;
      re.lastIndex = lastIdx;
      continue;
    }
    const blockEnd = findMatchingDelimiter(code, cursor, '{', '}');
    if (blockEnd === -1) break;
    let endPos = blockEnd + 1;
    // Consume trailing catch/finally blocks
    while (endPos < code.length) {
      const rest = code.slice(endPos);
      const cfMatch = rest.match(/^\s*(catch\s*\([^)]*\)\s*|finally\s*)\{/);
      if (!cfMatch) break;
      const cfBrace = endPos + cfMatch[0].length - 1;
      const cfClose = findMatchingDelimiter(code, cfBrace, '{', '}');
      if (cfClose === -1) break;
      endPos = cfClose + 1;
    }
    const tryBody = code.slice(cursor, endPos);
    const hasCatchOrFinally = /\}\s*(?:catch|finally)\b/.test(tryBody);
    result += hasCatchOrFinally ? `${tryBody} }` : `${tryBody} finally {} }`;
    lastIdx = endPos;
    re.lastIndex = lastIdx;
  }
  result += code.slice(lastIdx);
  return result;
}

function transformJavaBody(body, ctx) {
  const {
    userClassNames,
    intVars,
    intArrayVars = new Set(),
    chars,
    className,
    isStatic,
    staticMembers,
    instanceMembers,
    localNames,
  } = ctx;

  let code = body;

  // Strip annotations inside methods
  code = code.replace(/@[A-Za-z_]\w*(?:\s*\([^)]*\))?/g, '');

  // Handle try-with-resources
  code = transformTryWithResources(code);

  // Convert Java lambdas -> to JS =>
  code = code.replace(/->/g, '=>');

  // Convert catch (ExceptionType e) or catch (IOException | NumberFormatException e)
  code = code.replace(
    /\bcatch\s*\(\s*(?:final\s+)?[A-Za-z_][\w.<>|,\s]*\s+([A-Za-z_]\w*)\s*\)/g,
    'catch ($1)'
  );

  // Convert numeric literals: 1_000_000 -> 1000000, 1000000007L -> 1000000007, 3.14f -> 3.14
  code = code.replace(/\b(\d(?:[\d_]*\d)?)(?:\.(\d(?:[\d_]*\d)?))?([eE][+-]?\d+)?([lLfFdD])?\b/g, (m, intPart, fracPart, expPart, suffix) => {
    const cleanInt = intPart.replace(/_/g, '');
    const cleanFrac = fracPart ? '.' + fracPart.replace(/_/g, '') : '';
    const cleanExp = expPart || '';
    if (!suffix && !intPart.includes('_') && !(fracPart && fracPart.includes('_'))) {
      return m;
    }
    return `${cleanInt}${cleanFrac}${cleanExp}`;
  });

  // Special case: for (char c = __JCHR_a__; c <= __JCHR_b__; c++)
  code = code.replace(
    /\bfor\s*\(\s*char\s+([A-Za-z_]\w*)\s*=\s*__JCHR_(\d+)__\s*;\s*\1\s*(<=|<|>=|>)\s*__JCHR_(\d+)__\s*;\s*(?:\1(\+\+|--)|(\+\+|--)\1)\s*\)/g,
    (_m, varName, startIdx, op, endIdx, postOp, preOp) => {
      const startCp = chars[Number(startIdx)]?.codePoint ?? 0;
      const endCp = chars[Number(endIdx)]?.codePoint ?? 0;
      const step = (postOp || preOp) === '--' ? '--' : '++';
      localNames.add(varName);
      return `for (let __jcp_${varName} = ${startCp}, ${varName} = String.fromCharCode(__jcp_${varName}); __jcp_${varName} ${op} ${endCp}; __jcp_${varName}${step}, ${varName} = String.fromCharCode(__jcp_${varName}))`;
    }
  );

  // Enhanced for-loop: for (final? Type var : iterable)
  code = code.replace(
    /\bfor\s*\(\s*(?:final\s+)?([A-Za-z_][\w.<>,\s\[\]?]*?)\s+([A-Za-z_]\w*)\s*:\s*([^)]+)\)/g,
    (m, typePart, varName, iterableExpr) => {
      const baseType = stripGenericsFromType(typePart).replace(/\[\s*\]/g, '').trim();
      if (!isJavaTypeName(baseType, userClassNames) && baseType !== 'var') {
        return m;
      }
      localNames.add(varName);
      if (isJavaIntType(baseType)) intVars.add(varName);
      return `for (let ${varName} of __jIter(${iterableExpr.trim()}))`;
    }
  );

  // Convert new GenericClass<...>(...) -> new GenericClass(...)
  code = code.replace(
    /\bnew\s+([A-Za-z_][\w.]*)\s*<[^;{}()]*>\s*\(/g,
    'new $1('
  );

  // Convert Java array creations: new int[n], new int[r][c], new int[]{1, 2, 3}
  code = convertNewArrayExpressions(code);

  // Convert typed local variable declarations (both standalone statements and for-loop init)
  // Matches: [final] Type[<...>] ([])* var1 [= init1], var2 [= init2] (; | ))
  const declLineTransform = (segment) => {
    // Match declaration at start of statement or after for(
    const declRe =
      /(^|[;{}\n]|\bfor\s*\()\s*(?:final\s+)?([A-Za-z_][\w.]*(?:\s*<[^;{}()=]*>)?(?:\s*\[\s*\])*)\s+([A-Za-z_]\w*(?:\s*\[\s*\])?\s*(?:=[^;]+)?(?:\s*,\s*[A-Za-z_]\w*(?:\s*\[\s*\])?\s*(?:=[^;]+)?)*)\s*(?=;)/g;

    return segment.replace(declRe, (full, prefix, rawType, declList) => {
      const cleanType = stripGenericsFromType(rawType).trim();
      const baseType = cleanType.replace(/\[\s*\]/g, '').trim();
      if (
        baseType === 'return' ||
        baseType === 'throw' ||
        baseType === 'case' ||
        baseType === 'else' ||
        baseType === 'new' ||
        baseType === 'delete' ||
        baseType === 'typeof' ||
        baseType === 'yield' ||
        baseType === 'await' ||
        baseType === 'break' ||
        baseType === 'continue' ||
        baseType === 'package' ||
        baseType === 'import' ||
        baseType === 'let' ||
        baseType === 'const'
      ) {
        return full;
      }
      if (baseType !== 'var' && !isJavaTypeName(baseType, userClassNames)) {
        return full;
      }
      // Guard against method calls or expressions misread as declarations
      if (/\b(?:instanceof|in)\b/.test(declList.split('=')[0])) {
        return full;
      }

      const isArrayType = /\[\s*\]/.test(cleanType);
      const isBaseInt = isJavaIntType(baseType);
      const defaultVal = getJavaDefaultValue(cleanType);

      const items = splitTopLevelByChar(declList, ',');
      const convertedItems = [];
      for (const item of items) {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const eqIdx = (() => {
          let p = 0, b = 0, c = 0;
          for (let i = 0; i < trimmed.length; i++) {
            const ch = trimmed[i];
            if (ch === '(') p++;
            else if (ch === ')') p--;
            else if (ch === '[') b++;
            else if (ch === ']') b--;
            else if (ch === '{') c++;
            else if (ch === '}') c--;
            else if (ch === '=' && p === 0 && b === 0 && c === 0 && trimmed[i + 1] !== '=' && trimmed[i - 1] !== '!' && trimmed[i - 1] !== '<' && trimmed[i - 1] !== '>') {
              return i;
            }
          }
          return -1;
        })();

        if (eqIdx === -1) {
          const vName = trimmed.replace(/\[\s*\]/g, '').trim();
          const itemIsArr = isArrayType || /\[\s*\]/.test(trimmed);
          localNames.add(vName);
          if (isBaseInt) {
            if (itemIsArr) intArrayVars.add(vName);
            else intVars.add(vName);
          }
          convertedItems.push(`${vName} = ${itemIsArr ? 'null' : defaultVal}`);
        } else {
          const lhs = trimmed.slice(0, eqIdx).trim();
          const rhs = trimmed.slice(eqIdx + 1).trim();
          const vName = lhs.replace(/\[\s*\]/g, '').trim();
          const itemIsArr = isArrayType || /\[\s*\]/.test(lhs);
          localNames.add(vName);
          if (isBaseInt) {
            if (itemIsArr) intArrayVars.add(vName);
            else intVars.add(vName);
          }
          const convertedRhs = rhs.startsWith('{')
            ? transformArrayInitializerBraces(rhs)
            : rhs;
          convertedItems.push(`${vName} = ${convertedRhs}`);
        }
      }

      if (convertedItems.length === 0) return full;
      return `${prefix} let ${convertedItems.join(', ')}`;
    });
  };

  // Run twice in case adjacent declarations share boundary semicolons
  code = declLineTransform(code);
  code = declLineTransform(code);

  // Convert Java casts: (int), (long), (short), (byte), (double), (float), (char), (String), (boolean)
  code = code.replace(
    /\(\s*(int|long|short|byte)\s*\)\s*(\([^)]*\)|[A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*|__JCHR_\d+__|\d+(?:\.\d+)?)/g,
    '__jToInt($2)'
  );
  code = code.replace(
    /\(\s*(double|float)\s*\)\s*(\([^)]*\)|[A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*|\d+(?:\.\d+)?)/g,
    'Number($2)'
  );
  code = code.replace(
    /\(\s*char\s*\)\s*(\([^)]*\)|[A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*|\d+)/g,
    '__jToChar($1)'
  );
  code = code.replace(
    /\(\s*String\s*\)\s*(\([^)]*\)|[A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*)/g,
    'String($1)'
  );
  code = code.replace(
    /\(\s*boolean\s*\)\s*(\([^)]*\)|[A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*)/g,
    'Boolean($1)'
  );

  // Handle char arithmetic with char literals: expr - __JCHR_k__ and __JCHR_k__ - expr
  code = code.replace(
    /([A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*)\s*-\s*__JCHR_(\d+)__/g,
    (_m, expr, idx) => `(__jCharCode(${expr}) - ${chars[Number(idx)]?.codePoint ?? 0})`
  );
  code = code.replace(
    /__JCHR_(\d+)__\s*-\s*([A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*)/g,
    (_m, idx, expr) => `(${chars[Number(idx)]?.codePoint ?? 0} - __jCharCode(${expr}))`
  );
  code = code.replace(
    /__JCHR_(\d+)__\s*\+\s*([A-Za-z_][\w$.]*(?:\([^)]*\))?(?:\[[^\]]*\])*|\d+)/g,
    (_m, idx, expr) => `(${chars[Number(idx)]?.codePoint ?? 0} + __jCharCode(${expr}))`
  );

  // Convert .length() -> .__jLen() BEFORE integer division pass so s.length() / 2 truncates cleanly
  code = code.replace(/\.length\s*\(\s*\)/g, '.__jLen()');

  // Handle integer /= compound assignment for scalar int vars AND int[] elements (e.g. n /= 10, a[i] /= 2)
  if (intVars.size > 0 || intArrayVars.size > 0) {
    code = code.replace(
      /\b([A-Za-z_]\w*)((?:\[[^\]]+\])*)\s*\/=\s*([^;)\n]+)/g,
      (m, vName, idxPart, rhs) => {
        const isTargetInt = idxPart ? intArrayVars.has(vName) : intVars.has(vName);
        if (!isTargetInt) return m;
        const target = `${vName}${idxPart || ''}`;
        return `${target} = Math.trunc(${target} / (${rhs.trim()}))`;
      }
    );
  }

  // Handle integer division a / b when both operands are integer atoms:
  // integer literals (7 / 2), int vars (n / 10), int[] elements (a[0] / 2),
  // .length / .__jLen() / .size(), or parenthesized integer expressions ((lo + hi) / 2)
  const isIntAtom = (tok) => {
    const t = tok.trim();
    if (/^\d+$/.test(t)) return true;
    if (intVars.has(t)) return true;
    if (/^[A-Za-z_]\w*(?:\[[^\]]+\])+$/.test(t)) {
      const base = t.slice(0, t.indexOf('['));
      return intArrayVars.has(base);
    }
    if (/^[A-Za-z_][\w$.]*(?:\.(?:length|__jLen\(\)|size\(\)))$/.test(t)) {
      return true;
    }
    if (/^\([\s\S]+\)$/.test(t)) {
      const inner = t.slice(1, -1);
      if (/\d+\.\d+|Number\(/.test(inner)) return false;
      const strippedLengths = inner.replace(/\.(?:length|__jLen\(\)|size\(\))/g, '');
      const idents = strippedLengths.match(/\b[A-Za-z_]\w*\b/g) || [];
      if (idents.length === 0) return /\d/.test(inner);
      return idents.every((id) => intVars.has(id) || intArrayVars.has(id));
    }
    return false;
  };

  const intAtomPattern =
    '(?:\\([^()]+\\)|\\b[A-Za-z_]\\w*(?:\\[[^\\]]+\\])+|\\b[A-Za-z_][\\w$.]*\\.(?:length|__jLen\\(\\)|size\\(\\))|\\b[A-Za-z_]\\w*\\b|\\b\\d+\\b)';
  const intDivRe = new RegExp(
    `(?<![A-Za-z0-9_$.])(${intAtomPattern})\\s*\\/\\s*(${intAtomPattern})(?!\\s*(?:\\.\\d|\\(|\\[))`,
    'g'
  );
  code = code.replace(intDivRe, (m, left, right) => {
    if (isIntAtom(left) && isIntAtom(right)) {
      return `Math.trunc((${left}) / (${right}))`;
    }
    return m;
  });

  // Rewrite unqualified static/instance member references inside this class
  if (className && (staticMembers.size > 0 || instanceMembers.size > 0)) {
    const memberNames = new Set([...staticMembers, ...instanceMembers]);
    const sorted = Array.from(memberNames).filter((n) => !localNames.has(n));
    if (sorted.length > 0) {
      const memberRe = new RegExp(`(?<!\\.)\\b(${sorted.join('|')})\\b`, 'g');
      code = code.replace(memberRe, (match, name, offset, fullStr) => {
        // Don't rewrite property names or labels or declaration targets
        const before = fullStr.slice(Math.max(0, offset - 20), offset);
        if (/\.\s*$/.test(before)) return match;
        if (/\b(?:let|const|var|class|function|new)\s+$/.test(before)) return match;
        if (staticMembers.has(name)) {
          return `${className}.${name}`;
        }
        if (!isStatic && instanceMembers.has(name)) {
          return `this.${name}`;
        }
        return match;
      });
    }
  }

  return code;
}

function parseClassMembers(classBody, className, userClassNames, chars, inherited = null) {
  const fields = [];
  const methods = [];
  const constructors = [];
  const staticBlocks = [];
  const nestedClasses = [];
  let hasMain = false;

  const staticMembers = new Set(inherited?.staticMembers || []);
  const instanceMembers = new Set(inherited?.instanceMembers || []);
  const classIntFields = new Set(inherited?.intFields || []);
  const classIntArrayFields = new Set(inherited?.intArrayFields || []);

  // First pass: scan top-level declarations inside classBody to collect member names & raw items
  const rawItems = [];
  let i = 0;
  const len = classBody.length;

  while (i < len) {
    while (i < len && /[\s;]/.test(classBody[i])) i++;
    if (i >= len) break;

    // Skip annotations
    while (classBody[i] === '@') {
      i++;
      while (i < len && /[A-Za-z0-9_.]/.test(classBody[i])) i++;
      while (i < len && /\s/.test(classBody[i])) i++;
      if (classBody[i] === '(') {
        const endP = findMatchingDelimiter(classBody, i, '(', ')');
        if (endP !== -1) i = endP + 1;
      }
      while (i < len && /\s/.test(classBody[i])) i++;
    }
    if (i >= len) break;

    const start = i;
    let p = 0;
    let b = 0;
    let a = 0;
    let foundDelim = '';
    while (i < len) {
      const ch = classBody[i];
      if (ch === '(') p++;
      else if (ch === ')') p--;
      else if (ch === '[') b++;
      else if (ch === ']') b--;
      else if (ch === '<' && classBody[i + 1] !== '=' && classBody[i + 1] !== '<') a++;
      else if (ch === '>' && classBody[i - 1] !== '-' && classBody[i - 1] !== '=' && a > 0) a--;
      else if (p === 0 && b === 0 && a === 0 && (ch === ';' || ch === '{')) {
        foundDelim = ch;
        break;
      }
      i++;
    }

    if (foundDelim === ';') {
      const stmt = classBody.slice(start, i).trim();
      i++;
      if (stmt) rawItems.push({ kind: 'field', header: stmt, body: '' });
    } else if (foundDelim === '{') {
      const header = classBody.slice(start, i).trim();
      const closeIdx = findMatchingDelimiter(classBody, i, '{', '}');
      if (closeIdx === -1) {
        throw new Error(`CompilationError: Unclosed brace in class ${className}.`);
      }
      const body = classBody.slice(i + 1, closeIdx);
      i = closeIdx + 1;

      if (/\b(?:class|interface|enum)\s+[A-Za-z_]\w*/.test(header)) {
        rawItems.push({ kind: 'nestedClass', header, body });
      } else if (/^static$/.test(header)) {
        rawItems.push({ kind: 'staticBlock', header, body });
      } else if (header.includes('=')) {
        // Field with array initializer e.g. static int[] dx = {1, -1, 0, 0};
        // Consume optional trailing semicolon
        while (i < len && /\s/.test(classBody[i])) i++;
        if (classBody[i] === ';') i++;
        rawItems.push({ kind: 'field', header: `${header} {${body}}`, body: '' });
      } else {
        rawItems.push({ kind: 'methodOrCtor', header, body });
      }
    } else {
      break;
    }
  }

  // Register nested class names
  for (const item of rawItems) {
    if (item.kind === 'nestedClass') {
      const cm = item.header.match(/\b(?:class|enum)\s+([A-Za-z_]\w*)/);
      if (cm) {
        userClassNames.add(cm[1]);
        staticMembers.add(cm[1]);
      }
    }
  }

  // Classify fields & methods to know all member names before transforming bodies
  for (const item of rawItems) {
    if (item.kind === 'field') {
      const isStaticField = /\bstatic\b/.test(item.header);
      const cleaned = item.header
        .replace(/\b(?:public|private|protected|static|final|volatile|transient)\b/g, ' ')
        .trim();
      const m = cleaned.match(/^([A-Za-z_][\w.]*(?:\s*<[^>]*>)?(?:\s*\[\s*\])*)\s+([\s\S]+)$/);
      if (m) {
        const rawType = stripGenericsFromType(m[1]).trim();
        const baseType = rawType.replace(/\[\s*\]/g, '').trim();
        const isArrType = /\[\s*\]/.test(rawType);
        const isBaseInt = isJavaIntType(baseType);
        const parts = splitTopLevelByChar(m[2], ',');
        for (const part of parts) {
          const trimmed = part.trim();
          if (!trimmed) continue;
          const eqIdx = trimmed.indexOf('=');
          const lhs = (eqIdx === -1 ? trimmed : trimmed.slice(0, eqIdx)).trim();
          const rhs = eqIdx === -1 ? null : trimmed.slice(eqIdx + 1).trim();
          const fName = lhs.replace(/\[\s*\]/g, '').trim();
          const itemIsArr = isArrType || /\[\s*\]/.test(lhs);
          if (!fName) continue;
          if (isStaticField) staticMembers.add(fName);
          else instanceMembers.add(fName);
          if (isBaseInt) {
            if (itemIsArr) classIntArrayFields.add(fName);
            else classIntFields.add(fName);
          }
          fields.push({
            isStatic: isStaticField,
            name: fName,
            type: itemIsArr ? `${rawType}[]` : rawType,
            rhs,
          });
        }
      }
    } else if (item.kind === 'methodOrCtor') {
      const headerClean = item.header
        .replace(/\bthrows\s+[\w.,\s]+$/, '')
        .trim();
      const parenIdx = headerClean.indexOf('(');
      const closeParen = parenIdx !== -1 ? findMatchingDelimiter(headerClean, parenIdx, '(', ')') : -1;
      if (parenIdx === -1 || closeParen === -1) continue;
      const beforeParen = headerClean.slice(0, parenIdx).trim();
      const paramsStr = headerClean.slice(parenIdx + 1, closeParen).trim();
      const isStaticMethod = /\bstatic\b/.test(beforeParen);

      const strippedBefore = stripGenericsFromType(
        beforeParen.replace(
          /\b(?:public|private|protected|static|final|synchronized|native|abstract|strictfp|default)\b/g,
          ' '
        )
      ).trim();

      const tokens = strippedBefore.split(/\s+/).filter(Boolean);
      const name = tokens[tokens.length - 1];
      if (!name) continue;

      if (tokens.length === 1 && name === className) {
        constructors.push({ paramsStr, body: item.body });
      } else {
        const retType = tokens.slice(0, -1).join(' ');
        if (
          isStaticMethod &&
          name === 'main' &&
          retType === 'void' &&
          /\bString\b/.test(paramsStr)
        ) {
          hasMain = true;
        }
        if (isStaticMethod) staticMembers.add(name);
        else instanceMembers.add(name);
        methods.push({
          isStatic: isStaticMethod,
          name,
          paramsStr,
          body: item.body,
        });
      }
    } else if (item.kind === 'staticBlock') {
      staticBlocks.push(item.body);
    } else if (item.kind === 'nestedClass') {
      nestedClasses.push(item);
    }
  }

  // Emit JS class body
  const jsLines = [];

  // Emit fields
  for (const f of fields) {
    const initVal = f.rhs
      ? f.rhs.startsWith('{')
        ? transformArrayInitializerBraces(f.rhs)
        : transformJavaBody(f.rhs, {
            userClassNames,
            intVars: new Set(classIntFields),
            intArrayVars: new Set(classIntArrayFields),
            chars,
            className,
            isStatic: f.isStatic,
            staticMembers,
            instanceMembers,
            localNames: new Set(),
          })
      : getJavaDefaultValue(f.type);
    jsLines.push(`${f.isStatic ? 'static ' : ''}${f.name} = ${initVal};`);
  }

  // Emit constructors (support overloading by arity if multiple constructors exist)
  if (constructors.length === 1) {
    const c = constructors[0];
    const parsed = parseJavaParamList(c.paramsStr);
    const localNames = new Set(parsed.names.map((n) => n.replace(/^\.\.\./, '')));
    const intVars = new Set([...classIntFields, ...parsed.intNames]);
    const intArrayVars = new Set([...classIntArrayFields, ...parsed.intArrayNames]);
    const transformed = transformJavaBody(c.body, {
      userClassNames,
      intVars,
      intArrayVars,
      chars,
      className,
      isStatic: false,
      staticMembers,
      instanceMembers,
      localNames,
    });
    jsLines.push(`constructor(${parsed.names.join(', ')}) {\n${transformed}\n}`);
  } else if (constructors.length > 1) {
    const branches = constructors.map((c) => {
      const parsed = parseJavaParamList(c.paramsStr);
      const localNames = new Set(parsed.names.map((n) => n.replace(/^\.\.\./, '')));
      const intVars = new Set([...classIntFields, ...parsed.intNames]);
      const intArrayVars = new Set([...classIntArrayFields, ...parsed.intArrayNames]);
      const transformed = transformJavaBody(c.body, {
        userClassNames,
        intVars,
        intArrayVars,
        chars,
        className,
        isStatic: false,
        staticMembers,
        instanceMembers,
        localNames,
      });
      const binds = parsed.names
        .map((n, idx) =>
          n.startsWith('...')
            ? `let ${n.slice(3)} = __args.slice(${idx});`
            : `let ${n} = __args[${idx}];`
        )
        .join(' ');
      return `if (__args.length === ${parsed.names.length}) { ${binds}\n${transformed}\nreturn; }`;
    });
    jsLines.push(`constructor(...__args) {\n${branches.join('\n')}\n}`);
  }

  // Group methods by (isStatic + name) to support arity-based overloading cleanly
  const methodGroups = new Map();
  for (const m of methods) {
    const key = `${m.isStatic ? 'S:' : 'I:'}${m.name}`;
    if (!methodGroups.has(key)) methodGroups.set(key, []);
    methodGroups.get(key).push(m);
  }

  for (const group of methodGroups.values()) {
    if (group.length === 1) {
      const m = group[0];
      const parsed = parseJavaParamList(m.paramsStr);
      const localNames = new Set(parsed.names.map((n) => n.replace(/^\.\.\./, '')));
      const intVars = new Set([...classIntFields, ...parsed.intNames]);
      const intArrayVars = new Set([...classIntArrayFields, ...parsed.intArrayNames]);
      const transformed = transformJavaBody(m.body, {
        userClassNames,
        intVars,
        intArrayVars,
        chars,
        className,
        isStatic: m.isStatic,
        staticMembers,
        instanceMembers,
        localNames,
      });
      jsLines.push(
        `${m.isStatic ? 'static ' : ''}${m.name}(${parsed.names.join(', ')}) {\n${transformed}\n}`
      );
    } else {
      const first = group[0];
      const branches = group.map((m) => {
        const parsed = parseJavaParamList(m.paramsStr);
        const localNames = new Set(parsed.names.map((n) => n.replace(/^\.\.\./, '')));
        const intVars = new Set([...classIntFields, ...parsed.intNames]);
        const intArrayVars = new Set([...classIntArrayFields, ...parsed.intArrayNames]);
        const transformed = transformJavaBody(m.body, {
          userClassNames,
          intVars,
          intArrayVars,
          chars,
          className,
          isStatic: m.isStatic,
          staticMembers,
          instanceMembers,
          localNames,
        });
        const binds = parsed.names
          .map((n, idx) =>
            n.startsWith('...')
              ? `let ${n.slice(3)} = __args.slice(${idx});`
              : `let ${n} = __args[${idx}];`
          )
          .join(' ');
        return `if (__args.length === ${parsed.names.length}) { ${binds}\n${transformed}\n}`;
      });
      jsLines.push(
        `${first.isStatic ? 'static ' : ''}${first.name}(...__args) {\n${branches.join('\nelse ')}\n}`
      );
    }
  }

  // Emit static blocks
  for (const sb of staticBlocks) {
    const transformed = transformJavaBody(sb, {
      userClassNames,
      intVars: new Set(classIntFields),
      intArrayVars: new Set(classIntArrayFields),
      chars,
      className,
      isStatic: true,
      staticMembers,
      instanceMembers,
      localNames: new Set(),
    });
    jsLines.push(`static {\n${transformed}\n}`);
  }

  // Emit nested classes as static class properties + hoisted helper aliases
  const hoistedNested = [];
  for (const nc of nestedClasses) {
    const cm = nc.header.match(/\bclass\s+([A-Za-z_]\w*)(?:\s+extends\s+([A-Za-z_]\w*))?/);
    if (!cm) continue;
    const nestedName = cm[1];
    const nestedExtends = cm[2] ? ` extends ${cm[2]}` : '';
    const nestedParsed = parseClassMembers(nc.body, nestedName, userClassNames, chars);
    jsLines.push(
      `static ${nestedName} = class ${nestedName}${nestedExtends} {\n${nestedParsed.jsClassBody}\n};`
    );
    hoistedNested.push(`const ${nestedName} = ${className}.${nestedName};`);
  }

  return {
    hasMain,
    jsClassBody: jsLines.join('\n'),
    hoistedNested,
    members: {
      staticMembers,
      instanceMembers,
      intFields: classIntFields,
      intArrayFields: classIntArrayFields,
    },
  };
}

function transpileJavaToJs(source) {
  const { masked, strings, chars } = stripJavaCommentsAndMaskLiterals(source);
  validateBalancedJavaDelimiters(masked);

  // Strip package and import statements
  let cleaned = masked
    .replace(/^\s*package\s+[A-Za-z0-9_.*]+\s*;/gm, '')
    .replace(/^\s*import\s+(?:static\s+)?[A-Za-z0-9_.*]+\s*;/gm, '');

  // Extract all top-level class / enum declarations
  const topClasses = [];
  const userClassNames = new Set();
  const classHeaderRe =
    /(?:^|[;}\n])\s*(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s*)*(?:(?:public|private|protected|abstract|final|static|strictfp)\s+)*(class|enum)\s+([A-Za-z_]\w*)(?:\s*<[^>]*>)?(?:\s+extends\s+([A-Za-z_]\w*)(?:\s*<[^>]*>)?)?(?:\s+implements\s+[A-Za-z0-9_<>,.\s]+)?\s*\{/g;

  let cursor = 0;
  while (cursor < cleaned.length) {
    classHeaderRe.lastIndex = cursor;
    const m = classHeaderRe.exec(cleaned);
    if (!m) break;
    const braceIdx = m.index + m[0].length - 1;
    const closeIdx = findMatchingDelimiter(cleaned, braceIdx, '{', '}');
    if (closeIdx === -1) {
      throw new Error(`CompilationError: Unclosed class body for '${m[2]}'.`);
    }
    const kind = m[1];
    const name = m[2];
    const superClass = m[3] || null;
    const isPublic = /\bpublic\b/.test(m[0]);
    const body = cleaned.slice(braceIdx + 1, closeIdx);
    userClassNames.add(name);
    topClasses.push({ kind, name, superClass, isPublic, body });
    cursor = closeIdx + 1;
  }

  if (topClasses.length === 0) {
    throw new Error(
      'CompilationError: No class declaration found. Define a class with public static void main(String[] args).'
    );
  }

  let mainClassName = null;
  let publicClassName = null;
  const emittedClasses = [];
  const classMembersRegistry = new Map();

  for (const cls of topClasses) {
    if (cls.isPublic && !publicClassName) publicClassName = cls.name;
    if (cls.kind === 'enum') {
      const vals = cls.body
        .split(';')[0]
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      const entries = vals.map((v) => `${v}: ${JSON.stringify(v)}`).join(', ');
      emittedClasses.push(`const ${cls.name} = Object.freeze({ ${entries}, values: () => [${vals.map((v) => JSON.stringify(v)).join(', ')}] });`);
      continue;
    }

    const inherited = cls.superClass ? classMembersRegistry.get(cls.superClass) || null : null;
    const parsed = parseClassMembers(cls.body, cls.name, userClassNames, chars, inherited);
    classMembersRegistry.set(cls.name, parsed.members);
    if (parsed.hasMain && !mainClassName) {
      mainClassName = cls.name;
    }
    const extClause = cls.superClass ? ` extends ${cls.superClass}` : '';
    emittedClasses.push(
      `class ${cls.name}${extClause} {\n${parsed.jsClassBody}\n}\n${parsed.hoistedNested.join('\n')}`
    );
  }

  if (!mainClassName) {
    throw new Error(
      `CompilationError: Main method not found in class ${publicClassName || topClasses[0].name}. Define: public static void main(String[] args)`
    );
  }

  // Restore masked string and char literals
  let jsCode = emittedClasses.join('\n\n') + `\n\n${mainClassName}.main([]);\n`;
  jsCode = jsCode.replace(/__JSTR_(\d+)__/g, (_m, idx) => strings[Number(idx)] ?? '""');
  jsCode = jsCode.replace(/__JCHR_(\d+)__/g, (_m, idx) => chars[Number(idx)]?.jsString ?? '""');

  // Syntax-check generated JS before running any test cases
  try {
    new vm.Script(jsCode, { filename: `${mainClassName}.java` });
  } catch (err) {
    const rawMsg = String(err?.message || err || 'Syntax error');
    throw new Error(`CompilationError: ${rawMsg}`);
  }

  return { jsCode, mainClassName };
}

function formatJavaPrintf(fmt, args) {
  let argIdx = 0;
  return String(fmt).replace(
    /%(\d+\$)?([-+# 0,(]*)(\d+)?(?:\.(\d+))?(?:hh|h|ll|l|L)?([%nscbBdxXoOeEfFgGaA])/g,
    (match, pos, flags, widthStr, precStr, spec) => {
      if (spec === '%') return '%';
      if (spec === 'n') return '\n';
      const idx = pos ? parseInt(pos, 10) - 1 : argIdx++;
      const val = args[idx];
      const width = widthStr ? parseInt(widthStr, 10) : 0;
      const prec = precStr !== undefined ? parseInt(precStr, 10) : undefined;
      const leftAlign = flags.includes('-');
      const zeroPad = flags.includes('0') && !leftAlign;
      const plusSign = flags.includes('+');

      let out = '';
      if (spec === 's' || spec === 'S') {
        out = val === null || val === undefined ? 'null' : String(val);
        if (prec !== undefined) out = out.slice(0, prec);
        if (spec === 'S') out = out.toUpperCase();
      } else if (spec === 'c' || spec === 'C') {
        out = typeof val === 'number' ? String.fromCharCode(val) : String(val ?? '').slice(0, 1);
        if (spec === 'C') out = out.toUpperCase();
      } else if (spec === 'b' || spec === 'B') {
        out = val ? 'true' : 'false';
        if (spec === 'B') out = out.toUpperCase();
      } else if (spec === 'd') {
        const num = Math.trunc(Number(val ?? 0));
        out = (num >= 0 && plusSign ? '+' : '') + String(num);
      } else if (spec === 'x' || spec === 'X') {
        const num = Math.trunc(Number(val ?? 0)) >>> 0;
        out = num.toString(16);
        if (spec === 'X') out = out.toUpperCase();
      } else if (spec === 'o') {
        out = (Math.trunc(Number(val ?? 0)) >>> 0).toString(8);
      } else if (spec === 'f' || spec === 'F') {
        const num = Number(val ?? 0);
        const p = prec !== undefined ? prec : 6;
        out = (num >= 0 && plusSign ? '+' : '') + num.toFixed(p);
      } else if (spec === 'e' || spec === 'E') {
        const num = Number(val ?? 0);
        const p = prec !== undefined ? prec : 6;
        out = (num >= 0 && plusSign ? '+' : '') + num.toExponential(p);
        if (spec === 'E') out = out.toUpperCase();
      } else if (spec === 'g' || spec === 'G') {
        const num = Number(val ?? 0);
        const p = prec !== undefined ? prec : 6;
        out = (num >= 0 && plusSign ? '+' : '') + num.toPrecision(Math.max(1, p));
        if (spec === 'G') out = out.toUpperCase();
      } else {
        out = String(val ?? '');
      }

      if (width > out.length) {
        const padLen = width - out.length;
        if (leftAlign) {
          out = out + ' '.repeat(padLen);
        } else if (zeroPad && (out.startsWith('-') || out.startsWith('+'))) {
          out = out[0] + '0'.repeat(padLen) + out.slice(1);
        } else {
          out = (zeroPad ? '0' : ' ').repeat(padLen) + out;
        }
      }
      return out;
    }
  );
}

function createJavaSandboxRuntime(stdinStr, onStdout, onStderr) {
  class __JavaExit {
    constructor(code) {
      this.code = Number(code) || 0;
    }
  }

  const normalizedStdin = String(stdinStr ?? '').replace(/\r\n/g, '\n');

  const stdinStream = {
    __raw: normalizedStdin,
  };

  class Scanner {
    constructor(src) {
      this._src = typeof src === 'string' ? src : String(src?.__raw ?? normalizedStdin);
      this._pos = 0;
      this._delimRe = /\s+/g;
      this._customDelim = null;
    }
    useDelimiter(pat) {
      this._customDelim = pat instanceof RegExp ? pat : new RegExp(String(pat), 'g');
      return this;
    }
    _skipDelims() {
      const re = this._customDelim
        ? new RegExp(this._customDelim.source, 'gy')
        : /\s+/gy;
      re.lastIndex = this._pos;
      const m = re.exec(this._src);
      if (m) this._pos = re.lastIndex;
    }
    _peekToken() {
      const saved = this._pos;
      this._skipDelims();
      if (this._pos >= this._src.length) {
        this._pos = saved;
        return null;
      }
      const start = this._pos;
      const re = this._customDelim
        ? new RegExp(this._customDelim.source, 'g')
        : /\s+/g;
      re.lastIndex = start;
      const m = re.exec(this._src);
      const end = m ? m.index : this._src.length;
      const tok = this._src.slice(start, end);
      this._pos = saved;
      return { tok, end };
    }
    hasNext() {
      return this._peekToken() !== null;
    }
    next() {
      const res = this._peekToken();
      if (!res) throw new Error('NoSuchElementException: No more tokens in Scanner input.');
      this._pos = res.end;
      return res.tok;
    }
    hasNextInt() {
      const res = this._peekToken();
      return Boolean(res && /^[+-]?\d+$/.test(res.tok));
    }
    nextInt(radix = 10) {
      const tok = this.next();
      const val = parseInt(tok, radix);
      if (Number.isNaN(val)) throw new Error(`InputMismatchException: Expected int, got "${tok}".`);
      return val;
    }
    hasNextLong() {
      return this.hasNextInt();
    }
    nextLong(radix = 10) {
      return this.nextInt(radix);
    }
    hasNextDouble() {
      const res = this._peekToken();
      return Boolean(res && res.tok !== '' && Number.isFinite(Number(res.tok)));
    }
    nextDouble() {
      const tok = this.next();
      const val = Number(tok);
      if (!Number.isFinite(val)) throw new Error(`InputMismatchException: Expected double, got "${tok}".`);
      return val;
    }
    hasNextFloat() {
      return this.hasNextDouble();
    }
    nextFloat() {
      return this.nextDouble();
    }
    hasNextBoolean() {
      const res = this._peekToken();
      return Boolean(res && /^(?:true|false)$/i.test(res.tok));
    }
    nextBoolean() {
      const tok = this.next().toLowerCase();
      if (tok === 'true') return true;
      if (tok === 'false') return false;
      throw new Error(`InputMismatchException: Expected boolean, got "${tok}".`);
    }
    hasNextLine() {
      return this._pos < this._src.length;
    }
    nextLine() {
      if (this._pos >= this._src.length) return '';
      const nl = this._src.indexOf('\n', this._pos);
      if (nl === -1) {
        const line = this._src.slice(this._pos);
        this._pos = this._src.length;
        return line;
      }
      const line = this._src.slice(this._pos, nl);
      this._pos = nl + 1;
      return line;
    }
    close() {}
  }

  class InputStreamReader {
    constructor(stream) {
      this.__raw = typeof stream === 'string' ? stream : String(stream?.__raw ?? normalizedStdin);
    }
  }

  class BufferedReader {
    constructor(reader) {
      const raw = typeof reader === 'string' ? reader : String(reader?.__raw ?? normalizedStdin);
      this._src = raw.replace(/\r\n/g, '\n');
      this._pos = 0;
    }
    readLine() {
      if (this._pos >= this._src.length) return null;
      const nl = this._src.indexOf('\n', this._pos);
      if (nl === -1) {
        const line = this._src.slice(this._pos);
        this._pos = this._src.length;
        return line;
      }
      const line = this._src.slice(this._pos, nl);
      this._pos = nl + 1;
      return line;
    }
    read() {
      if (this._pos >= this._src.length) return -1;
      return this._src.charCodeAt(this._pos++);
    }
    ready() {
      return this._pos < this._src.length;
    }
    close() {}
  }

  class StringTokenizer {
    constructor(str, delim = ' \t\n\r\f') {
      const escaped = String(delim).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`[${escaped}]+`);
      this._tokens = String(str ?? '')
        .split(re)
        .filter((t) => t.length > 0);
      this._idx = 0;
    }
    hasMoreTokens() {
      return this._idx < this._tokens.length;
    }
    hasMoreElements() {
      return this.hasMoreTokens();
    }
    nextToken() {
      if (this._idx >= this._tokens.length) {
        throw new Error('NoSuchElementException: No more tokens in StringTokenizer.');
      }
      return this._tokens[this._idx++];
    }
    nextElement() {
      return this.nextToken();
    }
    countTokens() {
      return Math.max(0, this._tokens.length - this._idx);
    }
  }

  class OutputStreamWriter {
    constructor(out) {
      this._out = out;
    }
  }

  class PrintWriter {
    constructor(out) {
      this._out = out || System.out;
    }
    print(x = '') {
      onStdout(x === null || x === undefined ? 'null' : String(x));
    }
    println(x) {
      if (arguments.length === 0) onStdout('\n');
      else onStdout((x === null || x === undefined ? 'null' : String(x)) + '\n');
    }
    printf(fmt, ...args) {
      onStdout(formatJavaPrintf(fmt, args));
      return this;
    }
    flush() {}
    close() {}
  }

  class BufferedWriter extends PrintWriter {
    write(x) {
      this.print(x);
    }
    newLine() {
      this.println();
    }
  }

  class StringBuilder {
    constructor(init = '') {
      this._buf = typeof init === 'number' ? '' : String(init ?? '');
    }
    append(x) {
      this._buf += x === null || x === undefined ? 'null' : String(x);
      return this;
    }
    reverse() {
      this._buf = [...this._buf].reverse().join('');
      return this;
    }
    length() {
      return this._buf.length;
    }
    __jLen() {
      return this._buf.length;
    }
    isEmpty() {
      return this._buf.length === 0;
    }
    charAt(i) {
      return this._buf.charAt(i);
    }
    setCharAt(i, ch) {
      const c = String(ch).slice(0, 1);
      this._buf = this._buf.slice(0, i) + c + this._buf.slice(i + 1);
    }
    deleteCharAt(i) {
      this._buf = this._buf.slice(0, i) + this._buf.slice(i + 1);
      return this;
    }
    delete(start, end) {
      this._buf = this._buf.slice(0, start) + this._buf.slice(end);
      return this;
    }
    insert(offset, val) {
      this._buf = this._buf.slice(0, offset) + String(val) + this._buf.slice(offset);
      return this;
    }
    substring(start, end) {
      return end === undefined ? this._buf.slice(start) : this._buf.slice(start, end);
    }
    replace(start, end, str) {
      this._buf = this._buf.slice(0, start) + String(str) + this._buf.slice(end);
      return this;
    }
    indexOf(s, from = 0) {
      return this._buf.indexOf(String(s), from);
    }
    setLength(n) {
      if (n < this._buf.length) this._buf = this._buf.slice(0, n);
    }
    toString() {
      return this._buf;
    }
  }

  const defaultJavaCompare = (a, b) => {
    if (a === b) return 0;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b));
  };

  class ArrayList {
    constructor(init) {
      if (Array.isArray(init)) this._arr = [...init];
      else if (init && typeof init[Symbol.iterator] === 'function') this._arr = Array.from(init);
      else this._arr = [];
    }
    add(a, b) {
      if (arguments.length === 2) {
        this._arr.splice(a, 0, b);
      } else {
        this._arr.push(a);
      }
      return true;
    }
    addAll(col) {
      for (const item of __jIter(col)) this._arr.push(item);
      return true;
    }
    get(i) {
      return this._arr[i];
    }
    set(i, v) {
      const prev = this._arr[i];
      this._arr[i] = v;
      return prev;
    }
    remove(arg) {
      if (typeof arg === 'number' && Number.isInteger(arg) && arg >= 0 && arg < this._arr.length) {
        return this._arr.splice(arg, 1)[0];
      }
      const idx = this._arr.indexOf(arg);
      if (idx === -1) return false;
      this._arr.splice(idx, 1);
      return true;
    }
    size() {
      return this._arr.length;
    }
    isEmpty() {
      return this._arr.length === 0;
    }
    contains(v) {
      return this._arr.includes(v);
    }
    indexOf(v) {
      return this._arr.indexOf(v);
    }
    lastIndexOf(v) {
      return this._arr.lastIndexOf(v);
    }
    clear() {
      this._arr.length = 0;
    }
    subList(from, to) {
      return new ArrayList(this._arr.slice(from, to));
    }
    toArray() {
      return [...this._arr];
    }
    sort(cmp) {
      this._arr.sort(cmp || defaultJavaCompare);
    }
    addFirst(v) {
      this._arr.unshift(v);
    }
    addLast(v) {
      this._arr.push(v);
    }
    getFirst() {
      return this._arr[0];
    }
    getLast() {
      return this._arr[this._arr.length - 1];
    }
    removeFirst() {
      return this._arr.shift();
    }
    removeLast() {
      return this._arr.pop();
    }
    offer(v) {
      this._arr.push(v);
      return true;
    }
    poll() {
      return this._arr.length ? this._arr.shift() : null;
    }
    peek() {
      return this._arr.length ? this._arr[0] : null;
    }
    toString() {
      return '[' + this._arr.map((x) => String(x)).join(', ') + ']';
    }
    [Symbol.iterator]() {
      return this._arr[Symbol.iterator]();
    }
  }

  class HashMap {
    constructor(init) {
      this._map = new Map();
      if (init instanceof HashMap) {
        for (const [k, v] of init._map.entries()) this._map.set(k, v);
      }
    }
    put(k, v) {
      const prev = this._map.has(k) ? this._map.get(k) : null;
      this._map.set(k, v);
      return prev;
    }
    putIfAbsent(k, v) {
      if (!this._map.has(k)) {
        this._map.set(k, v);
        return null;
      }
      return this._map.get(k);
    }
    get(k) {
      return this._map.has(k) ? this._map.get(k) : null;
    }
    getOrDefault(k, def) {
      return this._map.has(k) ? this._map.get(k) : def;
    }
    containsKey(k) {
      return this._map.has(k);
    }
    containsValue(v) {
      for (const val of this._map.values()) {
        if (val === v) return true;
      }
      return false;
    }
    remove(k) {
      const prev = this._map.has(k) ? this._map.get(k) : null;
      this._map.delete(k);
      return prev;
    }
    size() {
      return this._map.size;
    }
    isEmpty() {
      return this._map.size === 0;
    }
    clear() {
      this._map.clear();
    }
    keySet() {
      return new HashSet(Array.from(this._map.keys()));
    }
    values() {
      return new ArrayList(Array.from(this._map.values()));
    }
    entrySet() {
      return Array.from(this._map.entries()).map(([k, v]) => ({
        getKey: () => k,
        getValue: () => v,
        setValue: (nv) => {
          this._map.set(k, nv);
          return v;
        },
      }));
    }
    forEach(fn) {
      for (const [k, v] of this._map.entries()) fn(k, v);
    }
    toString() {
      const items = Array.from(this._map.entries()).map(([k, v]) => `${k}=${v}`);
      return `{${items.join(', ')}}`;
    }
  }

  class TreeMap extends HashMap {
    _sortedEntries() {
      return Array.from(this._map.entries()).sort((a, b) => defaultJavaCompare(a[0], b[0]));
    }
    keySet() {
      return new HashSet(this._sortedEntries().map(([k]) => k));
    }
    values() {
      return new ArrayList(this._sortedEntries().map(([, v]) => v));
    }
    entrySet() {
      return this._sortedEntries().map(([k, v]) => ({
        getKey: () => k,
        getValue: () => v,
        setValue: (nv) => {
          this._map.set(k, nv);
          return v;
        },
      }));
    }
    firstKey() {
      const e = this._sortedEntries();
      return e.length ? e[0][0] : null;
    }
    lastKey() {
      const e = this._sortedEntries();
      return e.length ? e[e.length - 1][0] : null;
    }
    toString() {
      const items = this._sortedEntries().map(([k, v]) => `${k}=${v}`);
      return `{${items.join(', ')}}`;
    }
  }

  class HashSet {
    constructor(init) {
      this._set = new Set();
      if (init && typeof init[Symbol.iterator] === 'function') {
        for (const item of init) this._set.add(item);
      }
    }
    add(v) {
      const had = this._set.has(v);
      this._set.add(v);
      return !had;
    }
    remove(v) {
      return this._set.delete(v);
    }
    contains(v) {
      return this._set.has(v);
    }
    size() {
      return this._set.size;
    }
    isEmpty() {
      return this._set.size === 0;
    }
    clear() {
      this._set.clear();
    }
    toArray() {
      return Array.from(this._set);
    }
    toString() {
      return '[' + Array.from(this._set).join(', ') + ']';
    }
    [Symbol.iterator]() {
      return this._set[Symbol.iterator]();
    }
  }

  class TreeSet extends HashSet {
    _sorted() {
      return Array.from(this._set).sort(defaultJavaCompare);
    }
    first() {
      const a = this._sorted();
      return a.length ? a[0] : null;
    }
    last() {
      const a = this._sorted();
      return a.length ? a[a.length - 1] : null;
    }
    toArray() {
      return this._sorted();
    }
    toString() {
      return '[' + this._sorted().join(', ') + ']';
    }
    [Symbol.iterator]() {
      return this._sorted()[Symbol.iterator]();
    }
  }

  class Stack {
    constructor() {
      this._arr = [];
    }
    push(v) {
      this._arr.push(v);
      return v;
    }
    pop() {
      if (!this._arr.length) throw new Error('EmptyStackException');
      return this._arr.pop();
    }
    peek() {
      if (!this._arr.length) throw new Error('EmptyStackException');
      return this._arr[this._arr.length - 1];
    }
    isEmpty() {
      return this._arr.length === 0;
    }
    empty() {
      return this._arr.length === 0;
    }
    size() {
      return this._arr.length;
    }
    clear() {
      this._arr.length = 0;
    }
    toString() {
      return '[' + this._arr.join(', ') + ']';
    }
    [Symbol.iterator]() {
      return this._arr[Symbol.iterator]();
    }
  }

  class ArrayDeque {
    constructor() {
      this._arr = [];
    }
    add(v) { this._arr.push(v); return true; }
    addFirst(v) { this._arr.unshift(v); }
    addLast(v) { this._arr.push(v); }
    offer(v) { this._arr.push(v); return true; }
    offerFirst(v) { this._arr.unshift(v); return true; }
    offerLast(v) { this._arr.push(v); return true; }
    push(v) { this._arr.unshift(v); }
    pop() { return this._arr.shift(); }
    poll() { return this._arr.length ? this._arr.shift() : null; }
    pollFirst() { return this._arr.length ? this._arr.shift() : null; }
    pollLast() { return this._arr.length ? this._arr.pop() : null; }
    remove() { return this._arr.shift(); }
    removeFirst() { return this._arr.shift(); }
    removeLast() { return this._arr.pop(); }
    peek() { return this._arr.length ? this._arr[0] : null; }
    peekFirst() { return this._arr.length ? this._arr[0] : null; }
    peekLast() { return this._arr.length ? this._arr[this._arr.length - 1] : null; }
    isEmpty() { return this._arr.length === 0; }
    size() { return this._arr.length; }
    clear() { this._arr.length = 0; }
    [Symbol.iterator]() { return this._arr[Symbol.iterator](); }
  }

  class PriorityQueue {
    constructor(cmpOrCap) {
      this._heap = [];
      this._cmp = typeof cmpOrCap === 'function' ? cmpOrCap : defaultJavaCompare;
    }
    add(v) { return this.offer(v); }
    offer(v) {
      this._heap.push(v);
      let i = this._heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this._cmp(this._heap[i], this._heap[p]) < 0) {
          [this._heap[i], this._heap[p]] = [this._heap[p], this._heap[i]];
          i = p;
        } else break;
      }
      return true;
    }
    peek() {
      return this._heap.length ? this._heap[0] : null;
    }
    poll() {
      if (!this._heap.length) return null;
      const top = this._heap[0];
      const last = this._heap.pop();
      if (this._heap.length) {
        this._heap[0] = last;
        let i = 0;
        const n = this._heap.length;
        while (true) {
          let best = i;
          const l = 2 * i + 1;
          const r = 2 * i + 2;
          if (l < n && this._cmp(this._heap[l], this._heap[best]) < 0) best = l;
          if (r < n && this._cmp(this._heap[r], this._heap[best]) < 0) best = r;
          if (best === i) break;
          [this._heap[i], this._heap[best]] = [this._heap[best], this._heap[i]];
          i = best;
        }
      }
      return top;
    }
    remove() { return this.poll(); }
    size() { return this._heap.length; }
    isEmpty() { return this._heap.length === 0; }
    clear() { this._heap.length = 0; }
  }

  const Arrays = {
    sort(arr, a, b) {
      if (!Array.isArray(arr)) return;
      if (typeof a === 'number' && typeof b === 'number') {
        const slice = arr.slice(a, b).sort(defaultJavaCompare);
        for (let i = 0; i < slice.length; i++) arr[a + i] = slice[i];
      } else {
        arr.sort(typeof a === 'function' ? a : defaultJavaCompare);
      }
    },
    fill(arr, val, from, to) {
      if (!Array.isArray(arr)) return;
      if (from !== undefined && to !== undefined) arr.fill(val, from, to);
      else arr.fill(val);
    },
    copyOf(arr, len) {
      const out = arr.slice(0, len);
      while (out.length < len) out.push(0);
      return out;
    },
    copyOfRange(arr, from, to) {
      return arr.slice(from, to);
    },
    toString(arr) {
      if (arr === null || arr === undefined) return 'null';
      return '[' + arr.map((x) => String(x)).join(', ') + ']';
    },
    deepToString(arr) {
      if (arr === null || arr === undefined) return 'null';
      return '[' + arr.map((x) => (Array.isArray(x) ? Arrays.deepToString(x) : String(x))).join(', ') + ']';
    },
    equals(a, b) {
      if (a === b) return true;
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    },
    binarySearch(arr, key) {
      let lo = 0;
      let hi = arr.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const cmp = defaultJavaCompare(arr[mid], key);
        if (cmp < 0) lo = mid + 1;
        else if (cmp > 0) hi = mid - 1;
        else return mid;
      }
      return -(lo + 1);
    },
    asList(...items) {
      if (items.length === 1 && Array.isArray(items[0])) return new ArrayList(items[0]);
      return new ArrayList(items);
    },
  };

  const Collections = {
    sort(list, cmp) {
      if (list instanceof ArrayList) list.sort(cmp);
      else if (Array.isArray(list)) list.sort(cmp || defaultJavaCompare);
    },
    reverse(list) {
      if (list instanceof ArrayList) list._arr.reverse();
      else if (Array.isArray(list)) list.reverse();
    },
    reverseOrder() {
      return (a, b) => defaultJavaCompare(b, a);
    },
    max(col) {
      const arr = Array.from(__jIter(col));
      return arr.reduce((m, x) => (defaultJavaCompare(x, m) > 0 ? x : m));
    },
    min(col) {
      const arr = Array.from(__jIter(col));
      return arr.reduce((m, x) => (defaultJavaCompare(x, m) < 0 ? x : m));
    },
    swap(list, i, j) {
      const arr = list instanceof ArrayList ? list._arr : list;
      [arr[i], arr[j]] = [arr[j], arr[i]];
    },
    frequency(col, val) {
      let c = 0;
      for (const x of __jIter(col)) if (x === val) c++;
      return c;
    },
    fill(list, val) {
      const arr = list instanceof ArrayList ? list._arr : list;
      arr.fill(val);
    },
    emptyList() {
      return new ArrayList();
    },
    singletonList(x) {
      return new ArrayList([x]);
    },
    nCopies(n, x) {
      return new ArrayList(new Array(n).fill(x));
    },
  };

  const Integer = {
    MAX_VALUE: 2147483647,
    MIN_VALUE: -2147483648,
    parseInt: (s, r = 10) => {
      const v = parseInt(String(s).trim(), r);
      if (Number.isNaN(v)) throw new Error(`NumberFormatException: For input string: "${s}"`);
      return v;
    },
    valueOf: (s, r = 10) => (typeof s === 'number' ? Math.trunc(s) : Integer.parseInt(s, r)),
    toString: (n, r = 10) => Math.trunc(Number(n)).toString(r),
    toBinaryString: (n) => (Math.trunc(Number(n)) >>> 0).toString(2),
    toHexString: (n) => (Math.trunc(Number(n)) >>> 0).toString(16),
    toOctalString: (n) => (Math.trunc(Number(n)) >>> 0).toString(8),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    max: (a, b) => Math.max(a, b),
    min: (a, b) => Math.min(a, b),
    sum: (a, b) => a + b,
    bitCount: (n) => {
      let x = n >>> 0;
      let c = 0;
      while (x) {
        c += x & 1;
        x >>>= 1;
      }
      return c;
    },
  };

  const Long = {
    MAX_VALUE: Number.MAX_SAFE_INTEGER,
    MIN_VALUE: Number.MIN_SAFE_INTEGER,
    parseLong: (s, r = 10) => Integer.parseInt(s, r),
    valueOf: (s, r = 10) => (typeof s === 'number' ? Math.trunc(s) : Integer.parseInt(s, r)),
    toString: (n, r = 10) => Math.trunc(Number(n)).toString(r),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    max: (a, b) => Math.max(a, b),
    min: (a, b) => Math.min(a, b),
  };

  const Double = {
    MAX_VALUE: Number.MAX_VALUE,
    MIN_VALUE: Number.MIN_VALUE,
    POSITIVE_INFINITY: Infinity,
    NEGATIVE_INFINITY: -Infinity,
    NaN: Number.NaN,
    parseDouble: (s) => {
      const v = Number(String(s).trim());
      if (Number.isNaN(v)) throw new Error(`NumberFormatException: For input string: "${s}"`);
      return v;
    },
    valueOf: (s) => Number(s),
    isNaN: (x) => Number.isNaN(x),
    isInfinite: (x) => !Number.isFinite(x) && !Number.isNaN(x),
    toString: (n) => String(n),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
  };

  const Float = {
    ...Double,
    parseFloat: (s) => Double.parseDouble(s),
  };

  const Character = {
    isDigit: (c) => /^[0-9]$/.test(String(c)),
    isLetter: (c) => /^[A-Za-z]$/.test(String(c)),
    isAlphabetic: (c) => /^[A-Za-z]$/.test(String(c)),
    isLetterOrDigit: (c) => /^[A-Za-z0-9]$/.test(String(c)),
    isUpperCase: (c) => /^[A-Z]$/.test(String(c)),
    isLowerCase: (c) => /^[a-z]$/.test(String(c)),
    isWhitespace: (c) => /^\s$/.test(String(c)),
    toLowerCase: (c) => String(c).toLowerCase(),
    toUpperCase: (c) => String(c).toUpperCase(),
    getNumericValue: (c) => {
      const s = String(c);
      if (/^[0-9]$/.test(s)) return s.charCodeAt(0) - 48;
      if (/^[A-Za-z]$/.test(s)) return s.toUpperCase().charCodeAt(0) - 55;
      return -1;
    },
    toString: (c) => String(c),
  };

  const JavaMath = Object.create(Math);
  JavaMath.toDegrees = (rad) => (rad * 180) / Math.PI;
  JavaMath.toRadians = (deg) => (deg * Math.PI) / 180;

  const Objects = {
    equals: (a, b) => a === b,
    isNull: (a) => a === null || a === undefined,
    nonNull: (a) => a !== null && a !== undefined,
    toString: (a, def = 'null') => (a === null || a === undefined ? def : String(a)),
  };

  const System = {
    in: stdinStream,
    out: {
      print(x = '') {
        onStdout(x === null || x === undefined ? 'null' : String(x));
      },
      println(x) {
        if (arguments.length === 0) onStdout('\n');
        else onStdout((x === null || x === undefined ? 'null' : String(x)) + '\n');
      },
      printf(fmt, ...args) {
        onStdout(formatJavaPrintf(fmt, args));
        return this;
      },
      format(fmt, ...args) {
        onStdout(formatJavaPrintf(fmt, args));
        return this;
      },
      flush() {},
    },
    err: {
      print(x = '') {
        onStderr(x === null || x === undefined ? 'null' : String(x));
      },
      println(x) {
        if (arguments.length === 0) onStderr('\n');
        else onStderr((x === null || x === undefined ? 'null' : String(x)) + '\n');
      },
      printf(fmt, ...args) {
        onStderr(formatJavaPrintf(fmt, args));
        return this;
      },
      flush() {},
    },
    exit(code = 0) {
      throw new __JavaExit(code);
    },
    currentTimeMillis: () => Date.now(),
    nanoTime: () => Date.now() * 1e6,
    arraycopy(src, srcPos, dest, destPos, len) {
      for (let i = 0; i < len; i++) {
        dest[destPos + i] = src[srcPos + i];
      }
    },
  };

  const __jIter = (x) => {
    if (x === null || x === undefined) return [];
    if (typeof x[Symbol.iterator] === 'function') return x;
    if (Array.isArray(x)) return x;
    return [];
  };

  const __jToInt = (x) => {
    if (typeof x === 'string' && x.length === 1) return x.charCodeAt(0);
    return Math.trunc(Number(x));
  };

  const __jToChar = (x) => {
    if (typeof x === 'number') return String.fromCharCode(Math.trunc(x));
    return String(x).slice(0, 1);
  };

  const __jCharCode = (x) => {
    if (typeof x === 'string' && x.length > 0) return x.charCodeAt(0);
    return Number(x);
  };

  const __jArr1D = (n, fill) => new Array(Math.max(0, Math.trunc(n))).fill(fill);
  const __jArr2D = (r, c, fill) =>
    Array.from({ length: Math.max(0, Math.trunc(r)) }, () =>
      new Array(Math.max(0, Math.trunc(c))).fill(fill)
    );
  const __jArr3D = (a, b, c, fill) =>
    Array.from({ length: Math.max(0, Math.trunc(a)) }, () => __jArr2D(b, c, fill));
  const __jArrND = (dims, fill) => {
    if (dims.length <= 1) return __jArr1D(dims[0] || 0, fill);
    return Array.from({ length: Math.max(0, Math.trunc(dims[0] || 0)) }, () =>
      __jArrND(dims.slice(1), fill)
    );
  };

  const sandbox = {
    System,
    Scanner,
    BufferedReader,
    InputStreamReader,
    StringTokenizer,
    PrintWriter,
    BufferedWriter,
    OutputStreamWriter,
    StringBuilder,
    StringBuffer: StringBuilder,
    ArrayList,
    LinkedList: ArrayList,
    HashMap,
    LinkedHashMap: HashMap,
    TreeMap,
    HashSet,
    LinkedHashSet: HashSet,
    TreeSet,
    Stack,
    ArrayDeque,
    PriorityQueue,
    Arrays,
    Collections,
    Integer,
    Long,
    Double,
    Float,
    Character,
    Objects,
    Math: JavaMath,
    __JavaExit,
    __jIter,
    __jToInt,
    __jToChar,
    __jCharCode,
    __jArr1D,
    __jArr2D,
    __jArr3D,
    __jArrND,
    __formatJavaPrintf: formatJavaPrintf,
  };

  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  });

  // Patch String.prototype & String static helpers strictly inside this isolated VM realm
  vm.runInContext(
    `
    String.prototype.__jLen = function() { return this.length; };
    String.prototype.equals = function(other) { return other !== null && other !== undefined && String(this) === String(other); };
    String.prototype.equalsIgnoreCase = function(other) { return other !== null && other !== undefined && String(this).toLowerCase() === String(other).toLowerCase(); };
    String.prototype.compareTo = function(other) { const a = String(this), b = String(other); return a < b ? -1 : a > b ? 1 : 0; };
    String.prototype.compareToIgnoreCase = function(other) { const a = String(this).toLowerCase(), b = String(other).toLowerCase(); return a < b ? -1 : a > b ? 1 : 0; };
    String.prototype.isEmpty = function() { return this.length === 0; };
    String.prototype.isBlank = function() { return this.trim().length === 0; };
    String.prototype.strip = function() { return this.trim(); };
    String.prototype.toCharArray = function() { return Array.from(String(this)); };
    String.prototype.contains = function(s) { return this.includes(String(s)); };
    String.prototype.matches = function(re) { return new RegExp('^(?:' + re + ')$').test(String(this)); };
    const __origSplit = String.prototype.split;
    String.prototype.split = function(sep, limit) {
      if (typeof sep === 'string') {
        const parts = __origSplit.call(this, new RegExp(sep), limit && limit > 0 ? limit : undefined);
        if (limit === undefined || limit === 0) {
          while (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
        }
        return parts;
      }
      return __origSplit.call(this, sep, limit);
    };
    const __origReplace = String.prototype.replace;
    String.prototype.replace = function(target, replacement) {
      if (typeof target === 'string') return __origSplit.call(this, target).join(String(replacement));
      return __origReplace.call(this, target, replacement);
    };
    String.prototype.replaceAll = function(regex, replacement) {
      return __origReplace.call(this, new RegExp(regex, 'g'), String(replacement));
    };
    String.prototype.replaceFirst = function(regex, replacement) {
      return __origReplace.call(this, new RegExp(regex), String(replacement));
    };
    String.valueOf = function(x) { return x === null || x === undefined ? 'null' : String(x); };
    String.format = function(fmt, ...args) { return __formatJavaPrintf(fmt, args); };
    String.join = function(delim, ...parts) {
      if (parts.length === 1 && parts[0] && typeof parts[0][Symbol.iterator] === 'function' && typeof parts[0] !== 'string') {
        return Array.from(parts[0]).join(String(delim));
      }
      return parts.join(String(delim));
    };
    Boolean.parseBoolean = function(s) { return String(s).trim().toLowerCase() === 'true'; };
    Boolean.valueOf = function(s) { return typeof s === 'boolean' ? s : Boolean.parseBoolean(s); };
    `,
    context
  );

  return { context, __JavaExit };
}

function runJavaSandboxBatch(source, inputs) {
  let compiled;
  try {
    compiled = transpileJavaToJs(source);
  } catch (err) {
    return {
      compileError: String(err?.message || err || 'Java compilation failed.'),
      runs: [],
    };
  }

  const script = new vm.Script(compiled.jsCode, {
    filename: `${compiled.mainClassName}.java`,
  });

  const runs = [];
  for (const inp of inputs) {
    const t0 = Date.now();
    let stdout = '';
    let stderr = '';
    let outputExceeded = false;
    let timedOut = false;
    let exitCode = 0;

    const { context, __JavaExit } = createJavaSandboxRuntime(
      inp,
      (chunk) => {
        if (outputExceeded) return;
        stdout += chunk;
        if (stdout.length > MAX_OUTPUT_CHARS) {
          stdout = stdout.slice(0, MAX_OUTPUT_CHARS);
          outputExceeded = true;
        }
      },
      (chunk) => {
        if (stderr.length < MAX_OUTPUT_CHARS) {
          stderr += chunk;
        }
      }
    );

    try {
      script.runInContext(context, { timeout: PER_RUN_TIMEOUT_MS });
    } catch (err) {
      if (err instanceof __JavaExit) {
        exitCode = err.code;
      } else {
        const msg = String(err?.message || err || 'Runtime error');
        if (/Script execution timed out/i.test(msg)) {
          timedOut = true;
          exitCode = 1;
          stderr =
            'Time Limit Exceeded (2.0s) — Check for infinite loops or missing input.';
        } else {
          exitCode = 1;
          stderr = stderr ? `${stderr}\nRuntimeError: ${msg}` : `RuntimeError: ${msg}`;
        }
      }
    }

    if (outputExceeded) {
      stderr = 'Output Limit Exceeded (64 KB) — Program printed too much output.';
      exitCode = 1;
    }

    runs.push({
      stdout,
      stderr,
      exitCode,
      timedOut,
      outputExceeded,
      elapsedMs: Date.now() - t0,
    });
  }

  return { compileError: null, runs };
}

async function readStdinAll() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const args = process.argv.slice(2);
  const isBatch = args[0] === '--batch';
  const language = isBatch ? args[1] : args[0];
  const sourcePath = isBatch ? args[2] : args[1];

  if (!language || !sourcePath) {
    process.stderr.write('Missing worker arguments.\n');
    process.exit(1);
  }

  const source = fs.readFileSync(sourcePath, 'utf8');
  const stdinRaw = await readStdinAll();

  if (isBatch) {
    let inputs = [];
    try {
      const parsed = JSON.parse(stdinRaw || '[]');
      inputs = Array.isArray(parsed) ? parsed.map((v) => String(v ?? '')) : [];
    } catch {
      inputs = [];
    }

    if (language === 'python') {
      const result = await runPyodideBatch(source, inputs);
      process.stdout.write(JSON.stringify(result));
      process.exit(0);
    }

    if (language === 'java') {
      const result = runJavaSandboxBatch(source, inputs);
      process.stdout.write(JSON.stringify(result));
      process.exit(0);
    }

    const runs = [];
    let firstCompileError = null;
    for (const inp of inputs) {
      const res = runJscppOnce(source, inp);
      if (res.compileError && !firstCompileError) {
        firstCompileError = res.compileError;
        runs.push(res);
        break;
      }
      runs.push(res);
    }
    process.stdout.write(
      JSON.stringify({
        compileError: firstCompileError,
        runs,
      })
    );
    process.exit(0);
  }

  // Single execution mode
  if (language === 'python') {
    const result = await runPyodideBatch(source, [stdinRaw]);
    if (result.compileError) {
      process.stderr.write(result.compileError);
      process.exit(2);
    }
    const first = result.runs[0] || { stdout: '', stderr: '', exitCode: 0 };
    if (first.stdout) process.stdout.write(first.stdout);
    if (first.stderr) process.stderr.write(first.stderr);
    process.exit(first.exitCode || 0);
  }

  if (language === 'java') {
    const result = runJavaSandboxBatch(source, [stdinRaw]);
    if (result.compileError) {
      process.stderr.write(result.compileError);
      process.exit(2);
    }
    const first = result.runs[0] || { stdout: '', stderr: '', exitCode: 0 };
    if (first.stdout) process.stdout.write(first.stdout);
    if (first.stderr) process.stderr.write(first.stderr);
    process.exit(first.exitCode || 0);
  }

  const res = runJscppOnce(source, stdinRaw);
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exit(res.compileError ? 2 : res.exitCode || 0);
}

main().catch((err) => {
  process.stderr.write(String(err?.message || err || 'Sandbox worker error'));
  process.exit(1);
});
