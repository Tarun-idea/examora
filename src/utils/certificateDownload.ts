import {
  CertificateRecord,
  CertificateTemplateConfig,
} from '../services/examStore.ts';
import {
  drawCertificateQrOnContext,
  generateCertificateQrCanvas,
  getCertificateQrThemeColor,
} from '../services/qrGenerator.ts';
import {
  CERTIFICATE_BODY_FONT_SIZES,
  DEFAULT_LEFT_CREST_URL,
  DEFAULT_PARTNER_LOGOS_URL,
  DEFAULT_RIGHT_BADGE_URL,
  normalizeCertificateTemplate,
  parseCertificateRichSegments,
  resolveCertificateTemplateText,
  resolveCertificateTypography,
  RichTextSegment,
} from './certificateTemplateDefaults.ts';

export interface PrintableCertificatePayload {
  certificateNumber: string;
  studentName: string;
  studentRegId: string;
  section?: string;
  examTitle: string;
  subjectName: string;
  scoreText: string;
  grade: string;
  issuedAt: string;
  verifiedAt?: string;
  remarks?: string;
  logoUrl?: string;
}

const CANVAS_THEMES = {
  parchment: {
    paperBg: '#FBF9ED',
    outerBorder: '#0D3B2E',
    innerBorder: '#B59449',
    heading: '#0D3B2E',
    gold: '#9A7B32',
    goldRule: '#B59449',
    textMain: '#1E293B',
    textMuted: '#475569',
    sigRule: '#334155',
  },
  emerald: {
    paperBg: '#FFFFFF',
    outerBorder: '#065F46',
    innerBorder: '#34D399',
    heading: '#064E3B',
    gold: '#047857',
    goldRule: '#10B981',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
  },
  blue: {
    paperBg: '#FFFFFF',
    outerBorder: '#1E3A8A',
    innerBorder: '#60A5FA',
    heading: '#1E3A8A',
    gold: '#1D4ED8',
    goldRule: '#3B82F6',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
  },
  amber: {
    paperBg: '#FFFDF5',
    outerBorder: '#78350F',
    innerBorder: '#F59E0B',
    heading: '#78350F',
    gold: '#B45309',
    goldRule: '#D97706',
    textMain: '#1E293B',
    textMuted: '#475569',
    sigRule: '#334155',
  },
  indigo: {
    paperBg: '#FFFFFF',
    outerBorder: '#312E81',
    innerBorder: '#818CF8',
    heading: '#312E81',
    gold: '#4338CA',
    goldRule: '#6366F1',
    textMain: '#0F172A',
    textMuted: '#475569',
    sigRule: '#334155',
  },
} as const;

function isSameOriginUrl(src: string): boolean {
  if (!src) return false;
  if (src.startsWith('/') && !src.startsWith('//')) return true;
  if (src.startsWith('data:') || src.startsWith('blob:')) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function loadRawImageTag(
  src: string,
  useAnonymousCors: boolean
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || typeof window === 'undefined' || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    if (useAnonymousCors) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // Proceed with loaded naturalWidth check
      }
      resolve(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadImageElement(
  src: string,
  revokeUrls?: string[]
): Promise<HTMLImageElement | null> {
  if (!src || typeof window === 'undefined') return null;

  if (src.startsWith('data:') || src.startsWith('blob:')) {
    return loadRawImageTag(src, false);
  }

  const sameOrigin = isSameOriginUrl(src);
  if (sameOrigin) {
    // Load via credentialed same-origin fetch -> blob URL so Cloud Run proxy cookies
    // and non-CORS <img> disk caches never trigger crossOrigin='anonymous' failures.
    try {
      const res = await fetch(src, { credentials: 'include' });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0 && typeof URL?.createObjectURL === 'function') {
          const objectUrl = URL.createObjectURL(blob);
          const loaded = await loadRawImageTag(objectUrl, false);
          if (loaded) {
            revokeUrls?.push(objectUrl);
            return loaded;
          }
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch {
      // Fallback to direct same-origin Image element below
    }
    return loadRawImageTag(src, false);
  }

  // Cross-origin external URL: request CORS so canvas remains untainted
  const corsImg = await loadRawImageTag(src, true);
  if (corsImg) return corsImg;
  try {
    const res = await fetch(src, { mode: 'cors' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0 && typeof URL?.createObjectURL === 'function') {
        const objectUrl = URL.createObjectURL(blob);
        const loaded = await loadRawImageTag(objectUrl, false);
        if (loaded) {
          revokeUrls?.push(objectUrl);
          return loaded;
        }
        URL.revokeObjectURL(objectUrl);
      }
    }
  } catch {
    // External URL blocked CORS
  }
  return null;
}

function getApiAssetBackupUrl(assetUrl: string): string | null {
  const clean = (assetUrl || '').trim().split('?')[0];
  if (clean.startsWith('/assets/') && !clean.includes('aistudio')) {
    const fileName = clean.slice('/assets/'.length);
    if (/^[a-zA-Z0-9_-]+\.(png|jpe?g|webp|gif|svg)$/i.test(fileName)) {
      return `/api/assets/${fileName}`;
    }
  }
  return null;
}

async function loadImageWithFallback(
  primaryUrl: string | undefined,
  fallbackUrl: string,
  revokeUrls?: string[]
): Promise<HTMLImageElement | null> {
  const candidates: string[] = [];
  const cleanPrimary = (primaryUrl || '').trim();
  if (cleanPrimary && cleanPrimary !== fallbackUrl) {
    candidates.push(cleanPrimary);
  }
  candidates.push(fallbackUrl);
  const apiBackup = getApiAssetBackupUrl(fallbackUrl);
  if (apiBackup) {
    candidates.push(apiBackup);
  }

  for (const url of candidates) {
    const loaded = await loadImageElement(url, revokeUrls);
    if (loaded) return loaded;
  }
  return null;
}

async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 600)),
  ]);
}

function drawTrackedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  letterSpacingPx: number,
  maxWidth: number
): void {
  const chars = Array.from(text || '');
  if (chars.length === 0) return;

  let totalW = 0;
  const charWidths = chars.map((ch) => {
    const w = ctx.measureText(ch).width;
    totalW += w;
    return w;
  });
  totalW += letterSpacingPx * Math.max(0, chars.length - 1);

  const scale = totalW > maxWidth && totalW > 0 ? maxWidth / totalW : 1;
  const effectiveSpacing = letterSpacingPx * scale;
  const finalW =
    charWidths.reduce((sum, w) => sum + w * scale, 0) +
    effectiveSpacing * Math.max(0, chars.length - 1);

  let cursorX = centerX - finalW / 2;
  ctx.save();
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    const drawW = charWidths[i] * scale;
    ctx.fillText(chars[i], cursorX, y);
    cursorX += drawW + effectiveSpacing;
  }
  ctx.restore();
}

interface RichToken {
  text: string;
  bold: boolean;
  italic: boolean;
  font: string;
  width: number;
}

function segmentFont(
  seg: { bold: boolean; italic: boolean },
  fontSizePx: number,
  bodyFont: string,
  italicFont: string
): string {
  if (seg.italic) {
    return `italic 400 ${fontSizePx}px ${italicFont}`;
  }
  if (seg.bold) {
    return `700 ${fontSizePx}px ${bodyFont}`;
  }
  return `400 ${fontSizePx}px ${bodyFont}`;
}

function wrapRichSegments(
  ctx: CanvasRenderingContext2D,
  segments: RichTextSegment[],
  maxWidth: number,
  fontSizePx: number,
  bodyFont: string,
  italicFont: string
): RichToken[][] {
  const pieces: Array<{ text: string; bold: boolean; italic: boolean }> = [];
  for (const seg of segments) {
    const parts = seg.text.split(/(\s+)/).filter((p) => p.length > 0);
    for (const part of parts) {
      pieces.push({ text: part, bold: seg.bold, italic: seg.italic });
    }
  }

  const lines: RichToken[][] = [];
  let currentLine: RichToken[] = [];
  let currentWidth = 0;

  for (const piece of pieces) {
    const isSpace = /^\s+$/.test(piece.text);
    if (isSpace && currentLine.length === 0) continue;

    const font = segmentFont(piece, fontSizePx, bodyFont, italicFont);
    ctx.font = font;
    const width = ctx.measureText(piece.text).width;

    if (!isSpace && currentWidth + width > maxWidth && currentLine.length > 0) {
      // Trim trailing whitespace on wrapped line
      while (
        currentLine.length > 0 &&
        /^\s+$/.test(currentLine[currentLine.length - 1].text)
      ) {
        currentLine.pop();
      }
      if (currentLine.length > 0) {
        lines.push(currentLine);
      }
      currentLine = [{ ...piece, font, width }];
      currentWidth = width;
    } else {
      currentLine.push({ ...piece, font, width });
      currentWidth += width;
    }
  }

  while (
    currentLine.length > 0 &&
    /^\s+$/.test(currentLine[currentLine.length - 1].text)
  ) {
    currentLine.pop();
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines;
}

function renderCertificateToCanvas(
  rawTemplate: CertificateTemplateConfig,
  payload: PrintableCertificatePayload,
  assets: {
    leftCrestImg: HTMLImageElement | null;
    rightBadgeImg: HTMLImageElement | null;
    partnerLogosImg: HTMLImageElement | null;
    qrCanvas: HTMLCanvasElement | null;
  }
): HTMLCanvasElement {
  const template = normalizeCertificateTemplate(rawTemplate);
  const theme =
    CANVAS_THEMES[template.accentTheme || 'parchment'] ||
    CANVAS_THEMES.parchment;
  const typo = resolveCertificateTypography(template, {
    headingColor: theme.heading,
    bodyColor: theme.textMain,
  });

  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');

  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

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
  ).trim();
  const autonomousLine = resolveCertificateTemplateText(
    template.autonomousLine,
    textCtx
  ).trim();
  const departmentLine = resolveCertificateTemplateText(
    template.departmentLine,
    textCtx
  ).trim();
  const associationLine = resolveCertificateTemplateText(
    template.associationLine,
    textCtx
  ).trim();
  const certificateTitle = resolveCertificateTemplateText(
    template.certificateTitle,
    textCtx
  ).trim();
  const certificateSubtitle = resolveCertificateTemplateText(
    template.certificateSubtitle,
    textCtx
  ).trim();
  const presentationLine = resolveCertificateTemplateText(
    template.presentationLine,
    textCtx
  ).trim();
  const resolvedBody = resolveCertificateTemplateText(
    template.bodyTextTemplate,
    textCtx
  ).trim();
  const footerNote = resolveCertificateTemplateText(
    template.footerNote,
    textCtx
  ).trim();

  // 1. Warm Parchment / Paper Background
  ctx.fillStyle = theme.paperBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 2. Thick Forest Green Outer Border
  ctx.strokeStyle = theme.outerBorder;
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  // 3. Inner Gold Hairline Frame
  ctx.strokeStyle = theme.innerBorder;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);

  // 4. Optional Subtle Watermark
  if (template.showWatermark && assets.leftCrestImg) {
    const wmH = 390;
    const wmW = Math.round(
      wmH * (assets.leftCrestImg.naturalWidth / assets.leftCrestImg.naturalHeight)
    );
    ctx.save();
    ctx.globalAlpha = 0.045;
    ctx.drawImage(
      assets.leftCrestImg,
      Math.round((canvas.width - wmW) / 2),
      Math.round((canvas.height - wmH) / 2) + 45,
      wmW,
      wmH
    );
    ctx.restore();
  }

  // 5. Top Crests (Aligned cleanly to 120..1480 safe frame)
  if (template.showLeftCrest !== false && assets.leftCrestImg) {
    const crestH = 116;
    const crestW = Math.round(
      crestH * (assets.leftCrestImg.naturalWidth / assets.leftCrestImg.naturalHeight)
    );
    ctx.drawImage(assets.leftCrestImg, 120, 70, crestW, crestH);
  }

  if (template.showRightBadge !== false && assets.rightBadgeImg) {
    const badgeH = 108;
    const badgeW = Math.round(
      badgeH *
        (assets.rightBadgeImg.naturalWidth / assets.rightBadgeImg.naturalHeight)
    );
    ctx.drawImage(
      assets.rightBadgeImg,
      canvas.width - 120 - badgeW,
      70,
      badgeW,
      badgeH
    );
  }

  // 6. Center Institutional Masthead
  ctx.textAlign = 'center';
  if (institutionName) {
    ctx.fillStyle = typo.headingColor;
    ctx.font = `700 39px ${typo.fontTheme.headingFont}`;
    ctx.fillText(institutionName.toUpperCase(), canvas.width / 2, 108, 900);
  }

  if (autonomousLine) {
    ctx.fillStyle = theme.gold;
    ctx.font = `700 15px ${typo.fontTheme.bodyFont}`;
    drawTrackedCenteredText(
      ctx,
      autonomousLine.toUpperCase(),
      canvas.width / 2,
      139,
      4.0,
      860
    );
  }

  if (departmentLine) {
    ctx.fillStyle = typo.bodyColor;
    ctx.font = `700 21px ${typo.fontTheme.bodyFont}`;
    ctx.fillText(departmentLine, canvas.width / 2, 172, 900);
  }

  if (associationLine) {
    ctx.fillStyle = theme.textMuted;
    ctx.font = `italic 400 19px ${typo.fontTheme.italicFont}`;
    ctx.fillText(associationLine, canvas.width / 2, 201, 860);
  }

  if (template.showPartnerLogos !== false && assets.partnerLogosImg) {
    const pHeight = 58;
    const pWidth = Math.round(
      pHeight *
        (assets.partnerLogosImg.naturalWidth /
          assets.partnerLogosImg.naturalHeight)
    );
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(
      assets.partnerLogosImg,
      Math.round((canvas.width - pWidth) / 2),
      217,
      pWidth,
      pHeight
    );
    ctx.restore();
  }

  // 7. Certificate Main Heading & Sub-Heading
  if (certificateTitle) {
    ctx.fillStyle = typo.headingColor;
    ctx.font = `700 68px ${typo.fontTheme.headingFont}`;
    drawTrackedCenteredText(
      ctx,
      certificateTitle.toUpperCase(),
      canvas.width / 2,
      366,
      8.5,
      1260
    );
  }

  if (certificateSubtitle) {
    ctx.fillStyle = theme.gold;
    ctx.font = `700 18px ${typo.fontTheme.bodyFont}`;
    drawTrackedCenteredText(
      ctx,
      certificateSubtitle.toUpperCase(),
      canvas.width / 2,
      404,
      7.5,
      1100
    );
  }

  // 8. Presentation Line & Prominent Italic Recipient Name
  if (presentationLine) {
    ctx.fillStyle = theme.textMuted;
    ctx.font = `400 20px ${typo.fontTheme.bodyFont}`;
    ctx.fillText(presentationLine, canvas.width / 2, 456, 1120);
  }

  ctx.fillStyle = typo.bodyColor;
  ctx.font = `italic 600 48px ${typo.fontTheme.italicFont}`;
  ctx.fillText(payload.studentName, canvas.width / 2, 522, 1160);

  // Gold Hairline Rule anchored cleanly beneath Participant Name
  ctx.strokeStyle = theme.goldRule;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(canvas.width / 2 - 410, 552);
  ctx.lineTo(canvas.width / 2 + 410, 552);
  ctx.stroke();

  // 9. Rich Citation Paragraph (*bold* & _italic_ segments) with Overflow Guard above signatories
  let nextY = 626;
  const maxContentBottomY = template.showScoreAndGrade || template.showRemarks ? 810 : 856;
  if (resolvedBody) {
    const richSegments = parseCertificateRichSegments(resolvedBody);
    const startSizeIdx = CERTIFICATE_BODY_FONT_SIZES.findIndex(
      (s) => s.id === typo.bodySize.id
    );
    let activeSize = typo.bodySize;
    let wrappedLines = wrapRichSegments(
      ctx,
      richSegments,
      1160,
      activeSize.canvasPx,
      typo.fontTheme.bodyFont,
      typo.fontTheme.italicFont
    );

    // Gracefully step down size tier if a long citation would collide with score/remarks/signatories
    for (let idx = Math.max(0, startSizeIdx) - 1; idx >= 0; idx--) {
      const projectedBottom =
        nextY + Math.max(0, wrappedLines.length - 1) * activeSize.canvasLineHeight;
      if (
        wrappedLines.length <= activeSize.maxCanvasLines &&
        projectedBottom <= maxContentBottomY
      ) {
        break;
      }
      activeSize = CERTIFICATE_BODY_FONT_SIZES[idx];
      wrappedLines = wrapRichSegments(
        ctx,
        richSegments,
        1160,
        activeSize.canvasPx,
        typo.fontTheme.bodyFont,
        typo.fontTheme.italicFont
      );
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = typo.bodyColor;

    const maxLinesFit = Math.max(
      1,
      Math.min(
        activeSize.maxCanvasLines,
        Math.floor((maxContentBottomY - nextY) / activeSize.canvasLineHeight) + 1
      )
    );
    for (const lineTokens of wrappedLines.slice(0, maxLinesFit)) {
      const totalLineW = lineTokens.reduce((acc, tok) => acc + tok.width, 0);
      let cursorX = (canvas.width - totalLineW) / 2;
      for (const tok of lineTokens) {
        ctx.font = tok.font;
        ctx.fillText(tok.text, cursorX, nextY);
        cursorX += tok.width;
      }
      nextY += activeSize.canvasLineHeight;
    }
  }

  // 10. Optional Score & Remarks (Off by Default; spaced cleanly above signatories)
  const hasQr = Boolean(template.showQrCode && assets.qrCanvas);
  const metaMaxWidth = hasQr ? 1040 : 1160;
  ctx.textAlign = 'center';
  if (template.showScoreAndGrade) {
    ctx.fillStyle = typo.headingColor;
    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.fillText(
      `Verified Score: ${payload.scoreText}   |   Grade: ${payload.grade}`,
      canvas.width / 2,
      Math.min(nextY + 12, 845),
      metaMaxWidth
    );
    nextY = Math.min(nextY + 32, 865);
  }

  const activeRemarks = (
    payload.remarks?.trim() ||
    template.defaultRemarks?.trim() ||
    ''
  ).trim();
  if (template.showRemarks && activeRemarks) {
    ctx.fillStyle = theme.textMuted;
    ctx.font = `italic 17px ${typo.fontTheme.italicFont}`;
    ctx.fillText(`"${activeRemarks}"`, canvas.width / 2, Math.min(nextY + 8, 875), metaMaxWidth);
  }

  // 11. Three Signatory Columns + Non-Overlapping Optional Right Verification QR
  const sigY = 920;
  const sigRuleHalfWidth = hasQr ? 120 : 135;
  const cols = hasQr
    ? [
        {
          x: 248,
          name: template.signatoryLeftName,
          title: template.signatoryLeftTitle,
        },
        {
          x: 672,
          name: template.signatoryCenterName || '',
          title: template.signatoryCenterTitle || '',
        },
        {
          x: 1096,
          name: template.signatoryRightName,
          title: template.signatoryRightTitle,
        },
      ]
    : [
        {
          x: 265,
          name: template.signatoryLeftName,
          title: template.signatoryLeftTitle,
        },
        {
          x: canvas.width / 2,
          name: template.signatoryCenterName || '',
          title: template.signatoryCenterTitle || '',
        },
        {
          x: canvas.width - 265,
          name: template.signatoryRightName,
          title: template.signatoryRightTitle,
        },
      ];

  for (const col of cols) {
    ctx.strokeStyle = theme.sigRule;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(col.x - sigRuleHalfWidth, sigY);
    ctx.lineTo(col.x + sigRuleHalfWidth, sigY);
    ctx.stroke();

    ctx.textAlign = 'center';
    if (col.name) {
      ctx.fillStyle = typo.bodyColor;
      ctx.font = hasQr
        ? `700 19px ${typo.fontTheme.bodyFont}`
        : `700 20px ${typo.fontTheme.bodyFont}`;
      ctx.fillText(col.name, col.x, sigY + 29, hasQr ? 310 : 340);
    }
    if (col.title) {
      ctx.fillStyle = theme.gold;
      ctx.font = hasQr
        ? `700 13px ${typo.fontTheme.bodyFont}`
        : `700 13.5px ${typo.fontTheme.bodyFont}`;
      ctx.fillText(col.title.toUpperCase(), col.x, sigY + 52, hasQr ? 310 : 340);
    }
  }

  // 12. Optional Right Verification QR Badge (Crisp integer-pixel modules, clear of Signatory 3 & Serial ID)
  if (hasQr && assets.qrCanvas) {
    const qrBadgeSize = 140;
    const qrInnerPadding = 4;
    const qrX = canvas.width - 120 - qrBadgeSize;
    const qrY = 860;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = theme.innerBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(qrX, qrY, qrBadgeSize, qrBadgeSize, 8);
    ctx.fill();
    ctx.stroke();

    drawCertificateQrOnContext(
      ctx,
      assets.qrCanvas,
      qrX + qrInnerPadding,
      qrY + qrInnerPadding,
      qrBadgeSize - qrInnerPadding * 2
    );

    ctx.textAlign = 'center';
    ctx.fillStyle = theme.textMuted;
    ctx.font = '700 10px "Plus Jakarta Sans", Inter, Arial, sans-serif';
    ctx.fillText('VERIFY QR', qrX + qrBadgeSize / 2, qrY + qrBadgeSize + 15);
  }

  // 13. Balanced Bottom Footer Row (Left: Institution Note, Right: Optional Serial ID)
  if (footerNote) {
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.textMuted;
    ctx.font = '500 13.5px "Plus Jakarta Sans", Inter, Arial, sans-serif';
    ctx.fillText(footerNote, 120, 1042, 760);
  }

  if (template.showSerialId && payload.certificateNumber) {
    ctx.textAlign = 'right';
    ctx.fillStyle = typo.headingColor;
    ctx.font = '700 12.5px "JetBrains Mono", monospace';
    ctx.fillText(
      `Serial ID: ${payload.certificateNumber}  ·  Issued: ${payload.issuedAt}`,
      canvas.width - 120,
      1042,
      540
    );
  }

  return canvas;
}

async function loadCertificateAssets(
  template: CertificateTemplateConfig,
  payloadLogoUrl?: string
) {
  const revokeUrls: string[] = [];
  const [leftCrestImg, rightBadgeImg, partnerLogosImg] = await Promise.all([
    template.showLeftCrest !== false || template.showWatermark
      ? loadImageWithFallback(
          template.leftCrestUrl || payloadLogoUrl,
          DEFAULT_LEFT_CREST_URL,
          revokeUrls
        )
      : Promise.resolve(null),
    template.showRightBadge !== false
      ? loadImageWithFallback(
          template.rightBadgeUrl,
          DEFAULT_RIGHT_BADGE_URL,
          revokeUrls
        )
      : Promise.resolve(null),
    template.showPartnerLogos !== false
      ? loadImageWithFallback(
          template.partnerLogosUrl,
          DEFAULT_PARTNER_LOGOS_URL,
          revokeUrls
        )
      : Promise.resolve(null),
  ]);
  return {
    leftCrestImg,
    rightBadgeImg,
    partnerLogosImg,
    cleanup: () => {
      for (const u of revokeUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    },
  };
}

/**
 * Renders a high-resolution (1600x1120) official certificate canvas matching the
 * parchment-green-gold layout and triggers PNG or landscape A4 PDF download.
 */
export async function downloadAndPrintCertificate(
  rawTemplate: CertificateTemplateConfig,
  payload: PrintableCertificatePayload,
  format: 'png' | 'pdf' = 'png'
): Promise<void> {
  let assetImgs: Awaited<ReturnType<typeof loadCertificateAssets>> | null = null;
  try {
    const template = normalizeCertificateTemplate(rawTemplate);
    const qrColor = getCertificateQrThemeColor(template.accentTheme);
    const [, loadedAssets, qrCanvas] = await Promise.all([
      ensureFontsLoaded(),
      loadCertificateAssets(template, payload.logoUrl),
      template.showQrCode
        ? generateCertificateQrCanvas(
            {
              certificateNumber: payload.certificateNumber,
              studentName: payload.studentName,
              studentRegId: payload.studentRegId,
              section: payload.section || 'Section A',
              examTitle: payload.examTitle,
              subjectName: payload.subjectName,
              scoreText: payload.scoreText,
              grade: payload.grade,
              issuedAt: payload.issuedAt,
              verifiedAt: payload.verifiedAt || payload.issuedAt,
              institutionName:
                template.institutionName || 'Panimalar Engineering College',
            },
            132,
            qrColor
          )
        : Promise.resolve(null),
    ]);
    assetImgs = loadedAssets;

    const canvas = renderCertificateToCanvas(template, payload, {
      leftCrestImg: loadedAssets.leftCrestImg,
      rightBadgeImg: loadedAssets.rightBadgeImg,
      partnerLogosImg: loadedAssets.partnerLogosImg,
      qrCanvas,
    });

    const cleanName = payload.studentName
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_');

    if (format === 'pdf') {
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.98);
      const pdfBlob = buildMultiPagePdfFromJpegs(
        [dataUrlToUint8Array(jpegDataUrl)],
        1600,
        1120
      );
      const pdfUrl = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.download = `Certificate_${payload.certificateNumber}_${cleanName}.pdf`;
      link.href = pdfUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(pdfUrl), 5000);
      return;
    }

    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `Certificate_${payload.certificateNumber}_${cleanName}.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    // Fallback if canvas fails
  } finally {
    assetImgs?.cleanup();
  }
}

export async function downloadCertificateRecord(
  template: CertificateTemplateConfig,
  cert: CertificateRecord,
  sectionLabel?: string,
  format: 'png' | 'pdf' = 'png',
  logoUrl?: string
): Promise<void> {
  await downloadAndPrintCertificate(
    template,
    {
      certificateNumber: cert.certificateNumber,
      studentName: cert.studentName,
      studentRegId: cert.studentRegId,
      section: sectionLabel || cert.section || 'Section A',
      examTitle: cert.examTitle,
      subjectName: cert.subjectName,
      scoreText: `${cert.score} / ${cert.maxScore} (${cert.percentage}%)`,
      grade: cert.grade,
      issuedAt: cert.issuedAt,
      verifiedAt: cert.verifiedAt || cert.issuedAt,
      remarks: cert.customRemarks,
      logoUrl,
    },
    format
  );
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

/**
 * Packs multiple 1600x1120 JPEG certificate images into a single standards-compliant
 * multi-page landscape PDF document (1 certificate per page).
 */
function buildMultiPagePdfFromJpegs(
  jpegPages: Uint8Array[],
  imgWidthPx = 1600,
  imgHeightPx = 1120
): Blob {
  const pageWidthPt = 842; // A4 Landscape width in points
  const pageHeightPt = 595; // A4 Landscape height in points
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // 1-indexed object offsets
  let currentOffset = 0;

  const pushStr = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    currentOffset += bytes.length;
  };

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentOffset += bytes.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const numPages = jpegPages.length;
  const totalObjects = 2 + numPages * 3;

  offsets[1] = currentOffset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const kidsRefs = Array.from(
    { length: numPages },
    (_, i) => `${3 + i * 3} 0 R`
  ).join(' ');
  offsets[2] = currentOffset;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${numPages} >>\nendobj\n`
  );

  for (let i = 0; i < numPages; i++) {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const jpegBytes = jpegPages[i];

    offsets[pageObjId] = currentOffset;
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im${i} ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im${i} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[contentObjId] = currentOffset;
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`
    );
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    offsets[imageObjId] = currentOffset;
    pushStr(
      `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = currentOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let objId = 1; objId <= totalObjects; objId++) {
    const paddedOffset = String(offsets[objId] || 0).padStart(10, '0');
    pushStr(`${paddedOffset} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Blob(chunks as unknown as BlobPart[], { type: 'application/pdf' });
}

/**
 * Renders all eligible student certificates for a selected section (or all sections)
 * and downloads them in ONE combined multi-page PDF document.
 */
export async function downloadBatchCertificates(
  rawTemplate: CertificateTemplateConfig,
  certs: CertificateRecord[],
  onProgress?: (current: number, total: number) => void,
  sectionLabel = 'All_Sections',
  logoUrl?: string
): Promise<number> {
  if (certs.length === 0) return 0;
  const template = normalizeCertificateTemplate(rawTemplate);
  await ensureFontsLoaded();
  const assetImgs = await loadCertificateAssets(template, logoUrl);
  const qrColor = getCertificateQrThemeColor(template.accentTheme);
  const jpegPages: Uint8Array[] = [];
  const total = certs.length;

  try {
    for (let i = 0; i < total; i++) {
      onProgress?.(i + 1, total);
      const cert = certs[i];
      const scoreText = `${cert.score} / ${cert.maxScore} (${cert.percentage}%)`;
      const qrCanvas = template.showQrCode
        ? await generateCertificateQrCanvas(
            {
              certificateNumber: cert.certificateNumber,
              studentName: cert.studentName,
              studentRegId: cert.studentRegId,
              section: cert.section || sectionLabel.replace('_', ' '),
              examTitle: cert.examTitle,
              subjectName: cert.subjectName,
              scoreText,
              grade: cert.grade,
              issuedAt: cert.issuedAt,
              verifiedAt: cert.verifiedAt || cert.issuedAt,
              institutionName:
                template.institutionName || 'Panimalar Engineering College',
            },
            132,
            qrColor
          )
        : null;

      const canvas = renderCertificateToCanvas(
        template,
        {
          certificateNumber: cert.certificateNumber,
          studentName: cert.studentName,
          studentRegId: cert.studentRegId,
          section: cert.section || sectionLabel.replace('_', ' '),
          examTitle: cert.examTitle,
          subjectName: cert.subjectName,
          scoreText,
          grade: cert.grade,
          issuedAt: cert.issuedAt,
          verifiedAt: cert.verifiedAt || cert.issuedAt,
          remarks: cert.customRemarks,
          logoUrl,
        },
        {
          leftCrestImg: assetImgs.leftCrestImg,
          rightBadgeImg: assetImgs.rightBadgeImg,
          partnerLogosImg: assetImgs.partnerLogosImg,
          qrCanvas,
        }
      );
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
      jpegPages.push(dataUrlToUint8Array(jpegDataUrl));
      await new Promise((res) => setTimeout(res, 25));
    }
  } finally {
    assetImgs.cleanup();
  }

  const pdfBlob = buildMultiPagePdfFromJpegs(jpegPages, 1600, 1120);
  const pdfUrl = URL.createObjectURL(pdfBlob);
  const cleanSection = sectionLabel
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_');
  const link = document.createElement('a');
  link.download = `Certificates_${cleanSection}_${total}_Students.pdf`;
  link.href = pdfUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(pdfUrl), 5000);

  return total;
}
