/**
 * Safe CSV cell escaping and client-side URL scheme sanitization utilities.
 */

const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

/**
 * Escapes a value for safe CSV output:
 * 1. Neutralizes spreadsheet formula injection (leading =, +, -, @, tab, CR) by prefixing an apostrophe.
 * 2. Doubles internal double-quotes per RFC 4180.
 * 3. Wraps the result in double-quotes.
 */
export function escapeCsvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\r\n/g, '\n');
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Sanitizes a user-supplied URL, allowing only http(s) URLs or safe relative paths.
 * Rejects dangerous schemes such as javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeClientUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) return '';
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}
