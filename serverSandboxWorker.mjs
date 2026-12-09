import fs from 'fs';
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

  const res = runJscppOnce(source, stdinRaw);
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exit(res.compileError ? 2 : res.exitCode || 0);
}

main().catch((err) => {
  process.stderr.write(String(err?.message || err || 'Sandbox worker error'));
  process.exit(1);
});
