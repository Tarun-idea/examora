import QRCode from 'qrcode';

export interface CertificateQrDataInput {
  certificateNumber: string;
  studentName: string;
  studentRegId: string;
  section?: string;
  examTitle: string;
  subjectName?: string;
  scoreText: string;
  grade: string;
  issuedAt: string;
  institutionName?: string;
  verifiedAt?: string;
  verificationStatus?: string;
}

/**
 * Formats a concise, high-readability verification payload encoded inside the
 * certificate QR code so the matrix stays compact and reliably scannable on
 * smartphones both on screen and in printed exports.
 */
export function buildCertificateQrText(input: CertificateQrDataInput): string {
  const institution = (input.institutionName || 'Panimalar Engineering College').trim();
  const section = (input.section || 'Section A').trim();
  const examLine =
    input.subjectName && input.subjectName.trim() !== input.examTitle.trim()
      ? `${input.examTitle.trim()} (${input.subjectName.trim()})`
      : input.examTitle.trim();
  const statusLabel = (input.verificationStatus || 'VERIFIED & ACTIVE CREDENTIAL').trim();
  const verifiedDate = input.verifiedAt?.trim();
  const issuedDate = input.issuedAt.trim();

  const lines = [
    institution,
    `Serial: ${input.certificateNumber}`,
    `Name: ${input.studentName}`,
    `ID: ${input.studentRegId}`,
    `Section: ${section}`,
    `Exam: ${examLine}`,
    `Score: ${input.scoreText}`,
    `Grade: ${input.grade}`,
    `Issued: ${issuedDate}`,
  ];

  if (verifiedDate && verifiedDate !== issuedDate && !statusLabel.includes(verifiedDate)) {
    lines.push(`Verified: ${verifiedDate}`);
  }

  lines.push(`Status: ${statusLabel}`);
  return lines.join('\n');
}

export function getCertificateQrThemeColor(
  accentTheme?: 'parchment' | 'amber' | 'blue' | 'emerald' | 'indigo'
): string {
  switch (accentTheme) {
    case 'parchment':
      return '#0D3B2E';
    case 'blue':
      return '#1E3A8A';
    case 'amber':
      return '#92400E';
    case 'indigo':
      return '#312E81';
    case 'emerald':
    default:
      return '#064E3B';
  }
}

const QR_ERROR_CORRECTION = 'M' as const;
const QR_QUIET_ZONE_MODULES = 2;

function computeCrispQrScale(qrText: string, targetPx: number, margin: number): number {
  const qr = QRCode.create(qrText, { errorCorrectionLevel: QR_ERROR_CORRECTION });
  const totalModules = qr.modules.size + margin * 2;
  return Math.max(2, Math.floor(targetPx / totalModules));
}

/**
 * Generates a Base64 PNG Data URL (`data:image/png;base64,...`) for the student certificate QR code.
 * Uses an integer pixel scale so every module edge stays sharp without anti-aliasing blur.
 */
export async function generateCertificateQrBase64(
  input: CertificateQrDataInput,
  sizeOrColor: number | string = '#064E3B',
  explicitDarkColor?: string
): Promise<string> {
  const qrText = buildCertificateQrText(input);
  const targetWidth = typeof sizeOrColor === 'number' ? Math.max(sizeOrColor, 320) : 360;
  const darkColor =
    explicitDarkColor ||
    (typeof sizeOrColor === 'string' ? sizeOrColor : '#064E3B');
  const scale = computeCrispQrScale(qrText, targetWidth, QR_QUIET_ZONE_MODULES);

  return QRCode.toDataURL(qrText, {
    errorCorrectionLevel: QR_ERROR_CORRECTION,
    margin: QR_QUIET_ZONE_MODULES,
    scale,
    color: {
      dark: darkColor,
      light: '#FFFFFF',
    },
  });
}

/**
 * Alias for generateCertificateQrBase64 for compatibility across certificate views.
 */
export const generateCertificateQrDataUrl = generateCertificateQrBase64;

/**
 * Generates an HTMLCanvasElement containing a crisp, integer-scaled QR code matrix
 * for drawing onto high-resolution PNG and multi-page PDF certificate exports.
 */
export async function generateCertificateQrCanvas(
  input: CertificateQrDataInput,
  sizeOrColor: number | string = '#064E3B',
  explicitDarkColor?: string
): Promise<HTMLCanvasElement> {
  const qrText = buildCertificateQrText(input);
  const targetWidth = typeof sizeOrColor === 'number' ? sizeOrColor : 260;
  const darkColor =
    explicitDarkColor ||
    (typeof sizeOrColor === 'string' ? sizeOrColor : '#064E3B');
  const scale = computeCrispQrScale(qrText, targetWidth, QR_QUIET_ZONE_MODULES);
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrText, {
    errorCorrectionLevel: QR_ERROR_CORRECTION,
    margin: QR_QUIET_ZONE_MODULES,
    scale,
    color: {
      dark: darkColor,
      light: '#FFFFFF',
    },
  });
  return qrCanvas;
}

/**
 * Renders the certificate QR code directly at an exact integer module size centered
 * inside a rectangular box on an existing 2D canvas context so modules are never blurred
 * by fractional downsampling in exported PNG or PDF certificates.
 */
export function drawCertificateQrOnContext(
  ctx: CanvasRenderingContext2D,
  qrCanvas: HTMLCanvasElement,
  boxX: number,
  boxY: number,
  boxSize: number
): void {
  const srcW = qrCanvas.width;
  const srcH = qrCanvas.height;
  if (srcW <= 0 || srcH <= 0) return;

  // Prefer drawing at exact 1:1 when the source canvas was generated for this box;
  // otherwise disable smoothing so scaled module edges stay razor sharp.
  const drawW = srcW <= boxSize ? srcW : boxSize;
  const drawH = srcH <= boxSize ? srcH : boxSize;
  const drawX = Math.round(boxX + (boxSize - drawW) / 2);
  const drawY = Math.round(boxY + (boxSize - drawH) / 2);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, drawX, drawY, drawW, drawH);
  ctx.restore();
}
