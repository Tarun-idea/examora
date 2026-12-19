import React from 'react';
import {
  CertificateTemplateConfig,
  DEFAULT_LEFT_CREST_URL,
  DEFAULT_PARTNER_LOGOS_URL,
  DEFAULT_RIGHT_BADGE_URL,
  parseCertificateRichSegments,
  resolveCertificateTemplateText,
  resolveCertificateTypography,
} from '../../utils/certificateTemplateDefaults.ts';

export interface OfficialCertificateSheetPayload {
  certificateNumber: string;
  studentName: string;
  studentRegId: string;
  section?: string;
  examTitle: string;
  subjectName: string;
  scoreText: string;
  grade: string;
  issuedAt: string;
  remarks?: string;
}

interface OfficialCertificateSheetProps {
  template: CertificateTemplateConfig;
  payload: OfficialCertificateSheetPayload;
  qrDataUrl?: string;
  onInspectQr?: () => void;
}

const THEME_PALETTES = {
  parchment: {
    paperBg: '#FBF9ED',
    outerBorder: '#0D3B2E',
    innerBorder: '#B59449',
    headingColor: '#0D3B2E',
    goldColor: '#9A7B32',
    goldRule: '#B59449',
    textMain: '#1E293B',
    textMuted: '#475569',
    sigRule: '#334155',
    badgeBorder: '#B59449',
  },
  emerald: {
    paperBg: '#FFFFFF',
    outerBorder: '#065F46',
    innerBorder: '#34D399',
    headingColor: '#064E3B',
    goldColor: '#047857',
    goldRule: '#10B981',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
    badgeBorder: '#047857',
  },
  blue: {
    paperBg: '#FFFFFF',
    outerBorder: '#1E3A8A',
    innerBorder: '#60A5FA',
    headingColor: '#1E3A8A',
    goldColor: '#1D4ED8',
    goldRule: '#3B82F6',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
    badgeBorder: '#1D4ED8',
  },
  amber: {
    paperBg: '#FFFDF5',
    outerBorder: '#78350F',
    innerBorder: '#F59E0B',
    headingColor: '#78350F',
    goldColor: '#B45309',
    goldRule: '#D97706',
    textMain: '#1E293B',
    textMuted: '#475569',
    sigRule: '#334155',
    badgeBorder: '#B45309',
  },
  indigo: {
    paperBg: '#FFFFFF',
    outerBorder: '#312E81',
    innerBorder: '#818CF8',
    headingColor: '#312E81',
    goldColor: '#4338CA',
    goldRule: '#6366F1',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
    badgeBorder: '#4338CA',
  },
} as const;

export const OfficialCertificateSheet: React.FC<OfficialCertificateSheetProps> = ({
  template,
  payload,
  qrDataUrl,
  onInspectQr,
}) => {
  const theme =
    THEME_PALETTES[template.accentTheme || 'parchment'] ||
    THEME_PALETTES.parchment;
  const typo = resolveCertificateTypography(template, {
    headingColor: theme.headingColor,
    bodyColor: theme.textMain,
  });

  const textCtx = {
    studentName: payload.studentName,
    studentRegId: payload.studentRegId,
    section: payload.section,
    examTitle: payload.examTitle,
    subjectName: payload.subjectName,
    scoreText: payload.scoreText,
    grade: payload.grade,
    issuedAt: payload.issuedAt,
    certificateNumber: payload.certificateNumber,
  };

  const institutionName = resolveCertificateTemplateText(
    template.institutionName,
    textCtx
  );
  const autonomousLine = resolveCertificateTemplateText(
    template.autonomousLine,
    textCtx
  );
  const departmentLine = resolveCertificateTemplateText(
    template.departmentLine,
    textCtx
  );
  const associationLine = resolveCertificateTemplateText(
    template.associationLine,
    textCtx
  );
  const certificateTitle = resolveCertificateTemplateText(
    template.certificateTitle,
    textCtx
  );
  const certificateSubtitle = resolveCertificateTemplateText(
    template.certificateSubtitle,
    textCtx
  );
  const presentationLine = resolveCertificateTemplateText(
    template.presentationLine,
    textCtx
  );
  const resolvedBody = resolveCertificateTemplateText(
    template.bodyTextTemplate,
    textCtx
  );
  const bodySegments = parseCertificateRichSegments(resolvedBody);

  const footerNote = resolveCertificateTemplateText(template.footerNote, textCtx);
  const leftCrestSrc =
    (template.leftCrestUrl || '').trim() || DEFAULT_LEFT_CREST_URL;
  const rightBadgeSrc =
    (template.rightBadgeUrl || '').trim() || DEFAULT_RIGHT_BADGE_URL;
  const partnerLogosSrc =
    (template.partnerLogosUrl || '').trim() || DEFAULT_PARTNER_LOGOS_URL;

  const showLeftCrest = template.showLeftCrest !== false;
  const showRightBadge = template.showRightBadge !== false;
  const showPartnerLogos = template.showPartnerLogos !== false;
  const showQrCode = Boolean(template.showQrCode) && Boolean(qrDataUrl);
  const showSerialId = Boolean(template.showSerialId) && Boolean(payload.certificateNumber);
  const showScoreAndGrade = Boolean(template.showScoreAndGrade);
  const resolvedRemarks = (
    payload.remarks?.trim() ||
    template.defaultRemarks?.trim() ||
    ''
  ).trim();
  const showRemarks = Boolean(template.showRemarks) && Boolean(resolvedRemarks);
  const showWatermark = Boolean(template.showWatermark);

  return (
    <div className="certificate-sheet cert-parchment-paper rounded-2xl p-1.5 sm:p-2 shadow-xl border border-slate-200">
      <div
        className="relative overflow-hidden p-[7px] sm:p-[9px]"
        style={{
          backgroundColor: theme.paperBg,
          border: `5px solid ${theme.outerBorder}`,
        }}
      >
        {/* Inner Gold / Accent Hairline Frame */}
        <div
          className="relative overflow-hidden px-4 py-4 sm:px-9 sm:py-6 flex flex-col justify-between min-h-[430px] sm:min-h-[530px]"
          style={{
            border: `1.5px solid ${theme.innerBorder}`,
            backgroundColor: theme.paperBg,
          }}
        >
          {/* Optional Subtle Centered Watermark */}
          {showWatermark && (
            <img
              src={leftCrestSrc}
              alt=""
              aria-hidden="true"
              onError={(e) => {
                if (!e.currentTarget.src.includes('/api/assets/cert-crest-left.png')) {
                  e.currentTarget.src = e.currentTarget.src.endsWith(DEFAULT_LEFT_CREST_URL)
                    ? '/api/assets/cert-crest-left.png'
                    : DEFAULT_LEFT_CREST_URL;
                }
              }}
              className="pointer-events-none select-none absolute left-1/2 top-[54%] -translate-x-1/2 -translate-y-1/2 w-40 sm:w-56 h-auto object-contain opacity-[0.045] z-0"
            />
          )}

          {/* Top Masthead Grid: Left Crest + Center Institutional Stack + Right 26-Year Seal */}
          <div className="relative z-10 flex items-start justify-between gap-2 sm:gap-4">
            <div className="w-12 sm:w-20 shrink-0 flex justify-start">
              {showLeftCrest && (
                <img
                  src={leftCrestSrc}
                  alt="Institution Crest"
                  onError={(e) => {
                    if (!e.currentTarget.src.includes('/api/assets/cert-crest-left.png')) {
                      e.currentTarget.src = e.currentTarget.src.endsWith(DEFAULT_LEFT_CREST_URL)
                        ? '/api/assets/cert-crest-left.png'
                        : DEFAULT_LEFT_CREST_URL;
                    }
                  }}
                  className="w-11 h-11 sm:w-[70px] sm:h-[70px] object-contain"
                />
              )}
            </div>

            <div className="flex-1 text-center leading-tight min-w-0">
              {institutionName && (
                <h2
                  className="text-[13px] sm:text-[20px] font-bold tracking-[0.04em] uppercase"
                  style={{
                    color: typo.headingColor,
                    fontFamily: typo.fontTheme.headingFont,
                  }}
                >
                  {institutionName}
                </h2>
              )}
              {autonomousLine && (
                <div
                  className="text-[7px] sm:text-[9.5px] font-bold tracking-[0.28em] uppercase mt-1"
                  style={{
                    color: theme.goldColor,
                    fontFamily: typo.fontTheme.bodyFont,
                  }}
                >
                  {autonomousLine}
                </div>
              )}
              {departmentLine && (
                <div
                  className="text-[9px] sm:text-[12px] font-bold mt-1.5"
                  style={{
                    color: typo.bodyColor,
                    fontFamily: typo.fontTheme.bodyFont,
                  }}
                >
                  {departmentLine}
                </div>
              )}
              {associationLine && (
                <div
                  className="italic text-[8.5px] sm:text-[11px] mt-0.5"
                  style={{
                    color: theme.textMuted,
                    fontFamily: typo.fontTheme.italicFont,
                  }}
                >
                  {associationLine}
                </div>
              )}
              {showPartnerLogos && (
                <div className="mt-2 flex justify-center">
                  <img
                    src={partnerLogosSrc}
                    alt="Partner Logos"
                    onError={(e) => {
                      if (!e.currentTarget.src.includes('/api/assets/cert-partner-logos.png')) {
                        e.currentTarget.src = e.currentTarget.src.endsWith(DEFAULT_PARTNER_LOGOS_URL)
                          ? '/api/assets/cert-partner-logos.png'
                          : DEFAULT_PARTNER_LOGOS_URL;
                      }
                    }}
                    className="h-5 sm:h-7 w-auto max-w-full object-contain mix-blend-multiply"
                  />
                </div>
              )}
            </div>

            <div className="w-12 sm:w-20 shrink-0 flex justify-end">
              {showRightBadge && (
                <img
                  src={rightBadgeSrc}
                  alt="Celebration Seal"
                  onError={(e) => {
                    if (!e.currentTarget.src.includes('/api/assets/cert-badge-26years.png')) {
                      e.currentTarget.src = e.currentTarget.src.endsWith(DEFAULT_RIGHT_BADGE_URL)
                        ? '/api/assets/cert-badge-26years.png'
                        : DEFAULT_RIGHT_BADGE_URL;
                    }
                  }}
                  className="w-12 h-11 sm:w-[74px] sm:h-[68px] object-contain"
                />
              )}
            </div>
          </div>

          {/* Center Title, Recipient Name & Rich Citation Body */}
          <div className="relative z-10 text-center my-2.5 sm:my-3.5 space-y-1.5 sm:space-y-2">
            <div>
              {certificateTitle && (
                <div
                  className="text-2xl sm:text-[38px] font-bold tracking-[0.14em] leading-none uppercase"
                  style={{
                    color: typo.headingColor,
                    fontFamily: typo.fontTheme.headingFont,
                  }}
                >
                  {certificateTitle}
                </div>
              )}
              {certificateSubtitle && (
                <div
                  className="text-[8px] sm:text-[10.5px] font-bold tracking-[0.42em] uppercase mt-1.5"
                  style={{
                    color: theme.goldColor,
                    fontFamily: typo.fontTheme.bodyFont,
                  }}
                >
                  {certificateSubtitle}
                </div>
              )}
            </div>

            {presentationLine && (
              <div
                className="text-[9.5px] sm:text-[11.5px] pt-1"
                style={{
                  color: theme.textMuted,
                  fontFamily: typo.fontTheme.bodyFont,
                }}
              >
                {presentationLine}
              </div>
            )}

            <div className="px-4 sm:px-10">
              <div
                className="italic font-semibold text-lg sm:text-[26px] leading-snug pb-1.5"
                style={{
                  color: typo.bodyColor,
                  fontFamily: typo.fontTheme.italicFont,
                }}
              >
                {payload.studentName}
              </div>
              <div
                className="mx-auto max-w-[76%] h-[1px]"
                style={{ backgroundColor: theme.goldRule }}
              />
            </div>

            {bodySegments.length > 0 && (
              <p
                className="mx-auto max-w-[84%] text-center pt-2"
                style={{
                  color: typo.bodyColor,
                  fontFamily: typo.fontTheme.bodyFont,
                  fontSize: `${typo.bodySize.previewPx}px`,
                  lineHeight: typo.bodySize.previewLineHeight,
                }}
              >
                {bodySegments.map((seg, idx) => (
                  <span
                    key={idx}
                    className={seg.italic ? 'italic' : ''}
                    style={{
                      fontWeight: seg.bold ? 700 : 400,
                      fontFamily: seg.italic
                        ? typo.fontTheme.italicFont
                        : typo.fontTheme.bodyFont,
                    }}
                  >
                    {seg.text}
                  </span>
                ))}
              </p>
            )}

            {showScoreAndGrade && (
              <div
                className="text-[9.5px] sm:text-[11px] font-mono font-bold pt-1"
                style={{ color: typo.headingColor }}
              >
                Verified Score: {payload.scoreText} &nbsp;|&nbsp; Grade:{' '}
                {payload.grade}
              </div>
            )}

            {showRemarks && (
              <div
                className="italic text-[9px] sm:text-[10.5px]"
                style={{
                  color: theme.textMuted,
                  fontFamily: typo.fontTheme.italicFont,
                }}
              >
                &ldquo;{resolvedRemarks}&rdquo;
              </div>
            )}
          </div>

          {/* Bottom 3-Column Signatories + Non-Overlapping QR Column & Balanced Footer */}
          <div className="relative z-10 pt-3 sm:pt-4">
            <div className="flex items-center gap-3 sm:gap-5">
              <div className="flex-1 min-w-0 grid grid-cols-3 gap-2 sm:gap-4 items-start text-center">
                <div className="px-1">
                  <div
                    className="mx-auto max-w-[165px] border-t pt-1.5"
                    style={{ borderColor: theme.sigRule }}
                  >
                    <div
                      className="text-[8.5px] sm:text-[10.5px] font-bold leading-tight"
                      style={{
                        color: typo.bodyColor,
                        fontFamily: typo.fontTheme.bodyFont,
                      }}
                    >
                      {template.signatoryLeftName}
                    </div>
                    <div
                      className="text-[6.5px] sm:text-[8px] font-bold tracking-[0.06em] uppercase mt-0.5"
                      style={{ color: theme.goldColor }}
                    >
                      {template.signatoryLeftTitle}
                    </div>
                  </div>
                </div>

                <div className="px-1">
                  <div
                    className="mx-auto max-w-[165px] border-t pt-1.5"
                    style={{ borderColor: theme.sigRule }}
                  >
                    <div
                      className="text-[8.5px] sm:text-[10.5px] font-bold leading-tight"
                      style={{
                        color: typo.bodyColor,
                        fontFamily: typo.fontTheme.bodyFont,
                      }}
                    >
                      {template.signatoryCenterName}
                    </div>
                    <div
                      className="text-[6.5px] sm:text-[8px] font-bold tracking-[0.06em] uppercase mt-0.5"
                      style={{ color: theme.goldColor }}
                    >
                      {template.signatoryCenterTitle}
                    </div>
                  </div>
                </div>

                <div className="px-1">
                  <div
                    className="mx-auto max-w-[165px] border-t pt-1.5"
                    style={{ borderColor: theme.sigRule }}
                  >
                    <div
                      className="text-[8.5px] sm:text-[10.5px] font-bold leading-tight"
                      style={{
                        color: typo.bodyColor,
                        fontFamily: typo.fontTheme.bodyFont,
                      }}
                    >
                      {template.signatoryRightName}
                    </div>
                    <div
                      className="text-[6.5px] sm:text-[8px] font-bold tracking-[0.06em] uppercase mt-0.5"
                      style={{ color: theme.goldColor }}
                    >
                      {template.signatoryRightTitle}
                    </div>
                  </div>
                </div>
              </div>

              {showQrCode && qrDataUrl && (
                <div className="flex flex-col items-center shrink-0 pl-1 sm:pl-2">
                  <button
                    type="button"
                    onClick={onInspectQr}
                    title="Inspect encoded QR verification payload"
                    className="p-1 sm:p-1.5 rounded-lg bg-white border cursor-pointer shadow-xs"
                    style={{ borderColor: theme.badgeBorder }}
                  >
                    <img
                      src={qrDataUrl}
                      alt={`Verification QR for ${payload.studentName}`}
                      className="w-16 h-16 sm:w-[88px] sm:h-[88px] object-contain [image-rendering:pixelated]"
                    />
                  </button>
                  <span
                    className="text-[6.5px] sm:text-[7.5px] font-bold uppercase tracking-wider mt-1"
                    style={{ color: theme.textMuted }}
                  >
                    Verify QR
                  </span>
                </div>
              )}
            </div>

            {(footerNote || showSerialId) && (
              <div className="mt-3 sm:mt-4 flex flex-wrap items-center justify-between gap-2">
                {footerNote ? (
                  <div
                    className="text-[7px] sm:text-[8.5px] font-medium text-left min-w-0 truncate"
                    style={{ color: theme.textMuted }}
                  >
                    {footerNote}
                  </div>
                ) : (
                  <div />
                )}
                {showSerialId && (
                  <div
                    className="text-[7px] sm:text-[8.5px] font-mono font-bold text-right shrink-0"
                    style={{ color: typo.headingColor }}
                  >
                    Serial ID: {payload.certificateNumber} &nbsp;·&nbsp; Issued:{' '}
                    {payload.issuedAt}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
