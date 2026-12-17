export type CertificateAccentTheme =
  | 'parchment'
  | 'emerald'
  | 'blue'
  | 'amber'
  | 'indigo';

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
