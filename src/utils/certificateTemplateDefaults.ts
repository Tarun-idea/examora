export type CertificateAccentTheme =
  | 'parchment'
  | 'emerald'
  | 'blue'
  | 'amber'
  | 'indigo';

export type CertificateFontTheme =
  | 'classic'
  | 'modern'
  | 'academic'
  | 'archival';

export type CertificateBodyFontSize = 'sm' | 'md' | 'lg';

export interface CertificateFontThemeOption {
  id: CertificateFontTheme;
  label: string;
  description: string;
  headingFont: string;
  bodyFont: string;
  italicFont: string;
}

export interface CertificateBodySizeOption {
  id: CertificateBodyFontSize;
  label: string;
  previewPx: number;
  previewLineHeight: number;
  canvasPx: number;
  canvasLineHeight: number;
  maxCanvasLines: number;
}

export interface CertificateInkSwatch {
  value: string;
  label: string;
  swatchHex?: string;
}

export const CERTIFICATE_FONT_THEMES: readonly CertificateFontThemeOption[] = [
  {
    id: 'classic',
    label: 'Classic Editorial',
    description: 'Serif titles & clean sans body',
    headingFont: '"Playfair Display", Georgia, serif',
    bodyFont: '"Plus Jakarta Sans", Arial, sans-serif',
    italicFont: '"Playfair Display", Georgia, serif',
  },
  {
    id: 'modern',
    label: 'Modern Clean',
    description: 'Crisp sans-serif throughout',
    headingFont: '"Plus Jakarta Sans", Arial, sans-serif',
    bodyFont: '"Plus Jakarta Sans", Arial, sans-serif',
    italicFont: '"Plus Jakarta Sans", Arial, sans-serif',
  },
  {
    id: 'academic',
    label: 'Traditional Academic',
    description: 'Formal serif throughout',
    headingFont: '"Playfair Display", Georgia, serif',
    bodyFont: '"Playfair Display", Georgia, serif',
    italicFont: '"Playfair Display", Georgia, serif',
  },
  {
    id: 'archival',
    label: 'Archival Serif',
    description: 'Display serif & book serif body',
    headingFont: '"Playfair Display", Georgia, serif',
    bodyFont: 'Georgia, "Times New Roman", serif',
    italicFont: 'Georgia, "Times New Roman", serif',
  },
] as const;

export const CERTIFICATE_BODY_FONT_SIZES: readonly CertificateBodySizeOption[] = [
  {
    id: 'sm',
    label: 'Compact',
    previewPx: 12,
    previewLineHeight: 1.55,
    canvasPx: 19,
    canvasLineHeight: 30,
    maxCanvasLines: 6,
  },
  {
    id: 'md',
    label: 'Standard',
    previewPx: 14,
    previewLineHeight: 1.55,
    canvasPx: 22,
    canvasLineHeight: 34,
    maxCanvasLines: 5,
  },
  {
    id: 'lg',
    label: 'Large',
    previewPx: 16,
    previewLineHeight: 1.45,
    canvasPx: 25,
    canvasLineHeight: 38,
    maxCanvasLines: 5,
  },
] as const;

export const CERTIFICATE_HEADING_INK_SWATCHES: readonly CertificateInkSwatch[] = [
  { value: 'theme', label: 'Match Theme' },
  { value: '#062B20', label: 'Forest Black', swatchHex: '#062B20' },
  { value: '#0A0F1C', label: 'Obsidian', swatchHex: '#0A0F1C' },
  { value: '#0F214A', label: 'Midnight Navy', swatchHex: '#0F214A' },
  { value: '#4A0E17', label: 'Dark Burgundy', swatchHex: '#4A0E17' },
  { value: '#1E1B4B', label: 'Midnight Indigo', swatchHex: '#1E1B4B' },
  { value: '#3E1C07', label: 'Dark Espresso', swatchHex: '#3E1C07' },
  { value: '#043227', label: 'Deep Pine', swatchHex: '#043227' },
] as const;

export const CERTIFICATE_BODY_INK_SWATCHES: readonly CertificateInkSwatch[] = [
  { value: 'theme', label: 'Match Theme' },
  { value: '#111827', label: 'Deep Charcoal', swatchHex: '#111827' },
  { value: '#09090B', label: 'Ink Black', swatchHex: '#09090B' },
  { value: '#1E293B', label: 'Dark Slate', swatchHex: '#1E293B' },
  { value: '#0F172A', label: 'Midnight Navy', swatchHex: '#0F172A' },
  { value: '#271710', label: 'Dark Espresso', swatchHex: '#271710' },
  { value: '#0C231D', label: 'Deep Forest', swatchHex: '#0C231D' },
] as const;

const ALLOWED_FONT_THEMES = new Set<CertificateFontTheme>(
  CERTIFICATE_FONT_THEMES.map((f) => f.id)
);
const ALLOWED_BODY_SIZES = new Set<CertificateBodyFontSize>(
  CERTIFICATE_BODY_FONT_SIZES.map((s) => s.id)
);
const ALLOWED_HEADING_INKS = new Set<string>(
  CERTIFICATE_HEADING_INK_SWATCHES.map((s) => s.value.toUpperCase())
);
const ALLOWED_BODY_INKS = new Set<string>(
  CERTIFICATE_BODY_INK_SWATCHES.map((s) => s.value.toUpperCase())
);

export function sanitizeCertificateFontTheme(
  raw?: string | null
): CertificateFontTheme {
  const clean = String(raw || '').trim().toLowerCase() as CertificateFontTheme;
  return ALLOWED_FONT_THEMES.has(clean) ? clean : 'classic';
}

export function sanitizeCertificateBodyFontSize(
  raw?: string | null
): CertificateBodyFontSize {
  const clean = String(raw || '')
    .trim()
    .toLowerCase() as CertificateBodyFontSize;
  return ALLOWED_BODY_SIZES.has(clean) ? clean : 'md';
}

export function sanitizeCertificateHeadingColor(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean || clean.toLowerCase() === 'theme') return 'theme';
  const upper = clean.toUpperCase();
  return ALLOWED_HEADING_INKS.has(upper) ? upper : 'theme';
}

export function sanitizeCertificateBodyColor(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean || clean.toLowerCase() === 'theme') return 'theme';
  const upper = clean.toUpperCase();
  return ALLOWED_BODY_INKS.has(upper) ? upper : 'theme';
}

export interface ResolvedCertificateTypography {
  fontTheme: CertificateFontThemeOption;
  bodySize: CertificateBodySizeOption;
  headingColor: string;
  bodyColor: string;
}

export function resolveCertificateTypography(
  template: Partial<CertificateTemplateConfig>,
  themeDefaults: { headingColor: string; bodyColor: string }
): ResolvedCertificateTypography {
  const fontId = sanitizeCertificateFontTheme(template.fontTheme);
  const sizeId = sanitizeCertificateBodyFontSize(template.bodyFontSize);
  const headingInk = sanitizeCertificateHeadingColor(template.headingColor);
  const bodyInk = sanitizeCertificateBodyColor(template.bodyColor);

  return {
    fontTheme:
      CERTIFICATE_FONT_THEMES.find((f) => f.id === fontId) ||
      CERTIFICATE_FONT_THEMES[0],
    bodySize:
      CERTIFICATE_BODY_FONT_SIZES.find((s) => s.id === sizeId) ||
      CERTIFICATE_BODY_FONT_SIZES[1],
    headingColor:
      headingInk === 'theme' ? themeDefaults.headingColor : headingInk,
    bodyColor: bodyInk === 'theme' ? themeDefaults.bodyColor : bodyInk,
  };
}

export interface CertificateTemplateConfig {
  institutionName: string;
  autonomousLine?: string;
  departmentLine?: string;
  associationLine?: string;
  headerBadgeText: string;
  certificateTitle: string;
  certificateSubtitle?: string;
  presentationLine: string;
  bodyTextTemplate: string;
  signatoryLeftName: string;
  signatoryLeftTitle: string;
  signatoryCenterName?: string;
  signatoryCenterTitle?: string;
  signatoryRightName: string;
  signatoryRightTitle: string;
  sealText: string;
  footerNote?: string;
  leftCrestUrl?: string;
  rightBadgeUrl?: string;
  partnerLogosUrl?: string;
  showLeftCrest?: boolean;
  showRightBadge?: boolean;
  showPartnerLogos?: boolean;
  showQrCode?: boolean;
  showSerialId?: boolean;
  showScoreAndGrade?: boolean;
  showRemarks?: boolean;
  showWatermark?: boolean;
  defaultRemarks?: string;
  accentTheme: CertificateAccentTheme;
  fontTheme?: CertificateFontTheme;
  bodyFontSize?: CertificateBodyFontSize;
  headingColor?: string;
  bodyColor?: string;
  templateRevision?: number;
}

export const CERTIFICATE_TEMPLATE_REVISION = 2;

export const DEFAULT_LEFT_CREST_URL = '/assets/cert-crest-left.png';
export const DEFAULT_RIGHT_BADGE_URL = '/assets/cert-badge-26years.png';
export const DEFAULT_PARTNER_LOGOS_URL = '/assets/cert-partner-logos.png';

export const DEFAULT_CERTIFICATE_TEMPLATE: CertificateTemplateConfig = {
  institutionName: 'PANIMALAR ENGINEERING COLLEGE',
  autonomousLine: 'AN AUTONOMOUS INSTITUTION',
  departmentLine: 'Department of Artificial Intelligence & Data Science',
  associationLine: 'in association with MIT Square – London',
  headerBadgeText: 'OFFICIAL ACADEMIC CREDENTIAL',
  certificateTitle: 'CERTIFICATE',
  certificateSubtitle: 'OF PARTICIPATION',
  presentationLine: 'This is to certify that',
  bodyTextTemplate:
    'has successfully participated in the three-day hands-on training of *AI STUDIO UNLEASHED 2026* — _AI Studio Mastery: Practical Applications of Generative AI in Education_, held on 15th, 16th and 17th *December 2026*, organised by the Department of Artificial Intelligence & Data Science, Panimalar Engineering College, in association with MIT Square – London, IEEE Madras Section and IEEE Computer Society.',
  signatoryLeftName: 'Dr. W. Gracy Theresa, M.E., Ph.D',
  signatoryLeftTitle: 'FACULTY COORDINATOR',
  signatoryCenterName: 'Dr. A. Joshi, M.E., Ph.D',
  signatoryCenterTitle: 'CO-CONVENER',
  signatoryRightName: 'Dr. S. Malathi, M.E., Ph.D',
  signatoryRightTitle: 'CONVENER',
  sealText: 'VERIFIED MERIT SEAL',
  footerNote:
    'Department of Artificial Intelligence & Data Science · Panimalar Engineering College, Chennai',
  leftCrestUrl: DEFAULT_LEFT_CREST_URL,
  rightBadgeUrl: DEFAULT_RIGHT_BADGE_URL,
  partnerLogosUrl: DEFAULT_PARTNER_LOGOS_URL,
  showLeftCrest: true,
  showRightBadge: true,
  showPartnerLogos: true,
  showQrCode: false,
  showSerialId: false,
  showScoreAndGrade: false,
  showRemarks: false,
  showWatermark: false,
  defaultRemarks:
    'Awarded for active participation and completion of the examination.',
  accentTheme: 'parchment',
  fontTheme: 'classic',
  bodyFontSize: 'md',
  headingColor: 'theme',
  bodyColor: 'theme',
  templateRevision: CERTIFICATE_TEMPLATE_REVISION,
};

/**
 * Ensures any legacy pre-redesign template (revision < 2) permanently upgrades
 * to the official Certificate of Participation format while preserving any future
 * edits saved at revision >= 2.
 */
export function normalizeCertificateTemplate(
  raw?: Partial<CertificateTemplateConfig> | null
): CertificateTemplateConfig {
  if (!raw || Number(raw.templateRevision || 0) < CERTIFICATE_TEMPLATE_REVISION) {
    return { ...DEFAULT_CERTIFICATE_TEMPLATE };
  }
  return {
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    ...raw,
    leftCrestUrl: (raw.leftCrestUrl ?? DEFAULT_LEFT_CREST_URL).trim() || DEFAULT_LEFT_CREST_URL,
    rightBadgeUrl:
      (raw.rightBadgeUrl ?? DEFAULT_RIGHT_BADGE_URL).trim() || DEFAULT_RIGHT_BADGE_URL,
    partnerLogosUrl:
      (raw.partnerLogosUrl ?? DEFAULT_PARTNER_LOGOS_URL).trim() || DEFAULT_PARTNER_LOGOS_URL,
    showLeftCrest: raw.showLeftCrest !== false,
    showRightBadge: raw.showRightBadge !== false,
    showPartnerLogos: raw.showPartnerLogos !== false,
    showQrCode: Boolean(raw.showQrCode),
    showSerialId: Boolean(raw.showSerialId),
    showScoreAndGrade: Boolean(raw.showScoreAndGrade),
    showRemarks: Boolean(raw.showRemarks),
    showWatermark: Boolean(raw.showWatermark),
    defaultRemarks:
      typeof raw.defaultRemarks === 'string'
        ? raw.defaultRemarks
        : DEFAULT_CERTIFICATE_TEMPLATE.defaultRemarks,
    accentTheme: raw.accentTheme || 'parchment',
    fontTheme: sanitizeCertificateFontTheme(raw.fontTheme),
    bodyFontSize: sanitizeCertificateBodyFontSize(raw.bodyFontSize),
    headingColor: sanitizeCertificateHeadingColor(raw.headingColor),
    bodyColor: sanitizeCertificateBodyColor(raw.bodyColor),
    templateRevision: CERTIFICATE_TEMPLATE_REVISION,
  };
}

export interface CertificateTextContext {
  studentName?: string;
  studentRegId?: string;
  section?: string;
  examTitle?: string;
  subjectName?: string;
  scoreText?: string;
  grade?: string;
  issuedAt?: string;
  certificateNumber?: string;
}

export function resolveCertificateTemplateText(
  text: string | undefined,
  ctx: CertificateTextContext
): string {
  const source = String(text ?? '');
  if (!source.includes('{{')) return source;
  return source
    .replace(/\{\{\s*studentName\s*\}\}/gi, ctx.studentName || '')
    .replace(/\{\{\s*studentRegId\s*\}\}/gi, ctx.studentRegId || '')
    .replace(/\{\{\s*section\s*\}\}/gi, ctx.section || '')
    .replace(/\{\{\s*examTitle\s*\}\}/gi, ctx.examTitle || '')
    .replace(/\{\{\s*subjectName\s*\}\}/gi, ctx.subjectName || '')
    .replace(/\{\{\s*score\s*\}\}/gi, ctx.scoreText || '')
    .replace(/\{\{\s*grade\s*\}\}/gi, ctx.grade || '')
    .replace(/\{\{\s*(?:date|issuedAt)\s*\}\}/gi, ctx.issuedAt || '')
    .replace(/\{\{\s*certificateNumber\s*\}\}/gi, ctx.certificateNumber || '');
}

export interface RichTextSegment {
  text: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Parses lightweight inline *bold* and _italic_ spans for citation paragraphs
 * so both browser preview and canvas PNG/PDF rendering share exact emphasis.
 */
export function parseCertificateRichSegments(input: string): RichTextSegment[] {
  const clean = String(input || '').trim();
  if (!clean) return [];
  const tokens = clean.split(/(\*[^*]+\*|_[^_]+_)/g).filter(Boolean);
  return tokens.map((tok) => {
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return { text: tok.slice(1, -1), bold: true, italic: false };
    }
    if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
      return { text: tok.slice(1, -1), bold: false, italic: true };
    }
    return { text: tok, bold: false, italic: false };
  });
}
