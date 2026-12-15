/**
 * ExamFlow Server Privacy & Access Hardening Helpers
 * - Blocks social media link-preview scrapers (Facebook, Instagram, Meta, Twitter, WhatsApp, etc.)
 * - Blocks search engine crawlers, SEO scrapers, AI training bots, and vulnerability scanners
 * - Optional ISO-3166 country allowlist filtering using trusted edge proxy headers
 */

const BLOCKED_BOT_PATTERNS: RegExp[] = [
  // Meta / Facebook / Instagram / WhatsApp link previewers & crawlers
  /facebookexternalhit/i,
  /facebot/i,
  /meta-externalagent/i,
  /meta-externalfetcher/i,
  /instagram/i,
  /whatsapp/i,
  // Other social & chat preview scrapers
  /twitterbot/i,
  /linkedinbot/i,
  /telegrambot/i,
  /slackbot/i,
  /discordbot/i,
  /pinterestbot/i,
  /snapchat/i,
  /redditbot/i,
  /skypeuripreview/i,
  /viber/i,
  // Search engines & archive crawlers
  /googlebot/i,
  /bingbot/i,
  /yandexbot/i,
  /baiduspider/i,
  /duckduckbot/i,
  /slurp/i,
  /applebot/i,
  /ia_archiver/i,
  /archive\.org_bot/i,
  // SEO & AI crawlers
  /ahrefsbot/i,
  /semrushbot/i,
  /mj12bot/i,
  /dotbot/i,
  /petalbot/i,
  /bytespider/i,
  /gptbot/i,
  /oai-searchbot/i,
  /chatgpt-user/i,
  /claudebot/i,
  /anthropic-ai/i,
  /ccbot/i,
  /perplexitybot/i,
  /amazonbot/i,
  // Automated scrapers & vulnerability scanners
  /scrapy/i,
  /nikto/i,
  /sqlmap/i,
  /masscan/i,
  /zgrab/i,
  /censysinspect/i,
  /shodan/i,
  /nmap/i,
  /nessus/i,
  /acunetix/i,
  /dirbuster/i,
  /gobuster/i,
  /nuclei/i,
];

const SOCIAL_REFERRER_PATTERNS: RegExp[] = [
  /(^|\.)facebook\.com$/i,
  /(^|\.)fb\.com$/i,
  /(^|\.)m\.facebook\.com$/i,
  /(^|\.)l\.facebook\.com$/i,
  /(^|\.)lm\.facebook\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)l\.instagram\.com$/i,
  /(^|\.)threads\.net$/i,
  /(^|\.)t\.co$/i,
  /(^|\.)tiktok\.com$/i,
];

export interface BotCheckResult {
  blocked: boolean;
  reason?: 'social-preview-bot' | 'search-crawler' | 'scanner-bot';
}

export function checkBlockedBotUserAgent(userAgent: string): BotCheckResult {
  const ua = String(userAgent || '').trim();
  if (!ua) return { blocked: false };

  for (const pattern of BLOCKED_BOT_PATTERNS) {
    if (pattern.test(ua)) {
      if (
        /facebook|facebot|meta-external|instagram|whatsapp|twitter|linkedin|telegram|slack|discord|pinterest|snapchat|reddit|skype|viber/i.test(
          ua
        )
      ) {
        return { blocked: true, reason: 'social-preview-bot' };
      }
      if (/nikto|sqlmap|masscan|zgrab|censys|shodan|nmap|nessus|acunetix|dirbuster|gobuster|nuclei|scrapy/i.test(ua)) {
        return { blocked: true, reason: 'scanner-bot' };
      }
      return { blocked: true, reason: 'search-crawler' };
    }
  }
  return { blocked: false };
}

export function isSocialMediaReferrer(refererHeader: string): boolean {
  const raw = String(refererHeader || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    return SOCIAL_REFERRER_PATTERNS.some((re) => re.test(host));
  } catch {
    return false;
  }
}

export function normalizeCountryCodeList(raw?: unknown): string[] {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(/[\s,;]+/)
    : [];
  const cleaned = items
    .map((item) => String(item || '').trim().toUpperCase())
    .filter((code) => /^[A-Z]{2}$/.test(code));
  return Array.from(new Set(cleaned));
}

export function extractRequestCountryCode(
  headers: Record<string, string | string[] | undefined>
): string | null {
  const candidates = [
    headers['x-appengine-country'],
    headers['cf-ipcountry'],
    headers['x-client-country'],
    headers['x-geo-country'],
    headers['x-country-code'],
  ];
  for (const raw of candidates) {
    const first = Array.isArray(raw) ? raw[0] : raw;
    const code = String(first || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && code !== 'ZZ' && code !== 'XX' && code !== 'T1') {
      return code;
    }
  }
  return null;
}

export interface CountryAccessDecision {
  allowed: boolean;
  detectedCountry: string | null;
}

/**
 * Evaluates optional country-level access restriction.
 * When `enforce` is true and a valid proxy country header is present, only requests
 * from `allowedCountries` are permitted. Requests without a proxy geo header (e.g. local
 * preview or internal proxy checks) remain allowed so administrators are never locked out.
 */
export function evaluateCountryAccess(params: {
  enforce: boolean;
  allowedCountries: string[];
  headers: Record<string, string | string[] | undefined>;
}): CountryAccessDecision {
  const detectedCountry = extractRequestCountryCode(params.headers);
  if (!params.enforce) {
    return { allowed: true, detectedCountry };
  }
  const allowlist = normalizeCountryCodeList(params.allowedCountries);
  if (allowlist.length === 0 || !detectedCountry) {
    return { allowed: true, detectedCountry };
  }
  return {
    allowed: allowlist.includes(detectedCountry),
    detectedCountry,
  };
}
