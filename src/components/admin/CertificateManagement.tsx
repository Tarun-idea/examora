import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award,
  CheckCircle2,
  Sparkles,
  Save,
  RotateCcw,
  FileCheck2,
  Download,
  Edit3,
  X,
  Users,
  Filter,
  FolderDown,
  QrCode,
  Trash2,
  Check,
} from 'lucide-react';
import {
  examStore,
  CertificateTemplateConfig,
  CertificateRecord,
} from '../../services/examStore.ts';
import {
  CERTIFICATE_BODY_FONT_SIZES,
  CERTIFICATE_BODY_INK_SWATCHES,
  CERTIFICATE_FONT_THEMES,
  CERTIFICATE_HEADING_INK_SWATCHES,
  CertificateBodyFontSize,
  CertificateFontTheme,
  DEFAULT_CERTIFICATE_TEMPLATE,
  DEFAULT_LEFT_CREST_URL,
  DEFAULT_PARTNER_LOGOS_URL,
  DEFAULT_RIGHT_BADGE_URL,
  normalizeCertificateTemplate,
  sanitizeCertificateBodyColor,
  sanitizeCertificateBodyFontSize,
  sanitizeCertificateFontTheme,
  sanitizeCertificateHeadingColor,
} from '../../utils/certificateTemplateDefaults.ts';
import { OfficialCertificateSheet } from '../common/OfficialCertificateSheet.tsx';
import {
  downloadAndPrintCertificate,
  downloadCertificateRecord,
  downloadBatchCertificates,
} from '../../utils/certificateDownload.ts';
import { toastSuccess, toastWarning } from '../../services/toastStore.ts';
import {
  generateCertificateQrBase64,
  buildCertificateQrText,
  getCertificateQrThemeColor,
} from '../../services/qrGenerator.ts';

const ALL_SECTIONS_A_TO_Z = Array.from(
  { length: 12 },
  (_, idx) => `Section ${String.fromCharCode(65 + idx)}`
);

function normalizeSectionLabel(rawSection?: string): string {
  const cleaned = (rawSection || '').trim();
  if (!cleaned) return 'Section A';
  const match = cleaned.match(/^(?:section|sec)?[\s\-_]*([a-l])$/i);
  if (match) {
    return `Section ${match[1].toUpperCase()}`;
  }
  return ALL_SECTIONS_A_TO_Z.includes(cleaned) ? cleaned : 'Section A';
}

export const CertificateManagement: React.FC = () => {
  const state = examStore.getState();
  const tpl = normalizeCertificateTemplate(state.certificateTemplate);

  // Certificate Template & Details State (Every line, heading, paragraph, signatory & toggle)
  const [institutionName, setInstitutionName] = useState<string>(
    tpl.institutionName
  );
  const [autonomousLine, setAutonomousLine] = useState<string>(
    tpl.autonomousLine || ''
  );
  const [departmentLine, setDepartmentLine] = useState<string>(
    tpl.departmentLine || ''
  );
  const [associationLine, setAssociationLine] = useState<string>(
    tpl.associationLine || ''
  );
  const [headerBadgeText, setHeaderBadgeText] = useState<string>(
    tpl.headerBadgeText
  );
  const [certificateTitle, setCertificateTitle] = useState<string>(
    tpl.certificateTitle
  );
  const [certificateSubtitle, setCertificateSubtitle] = useState<string>(
    tpl.certificateSubtitle || ''
  );
  const [presentationLine, setPresentationLine] = useState<string>(
    tpl.presentationLine
  );
  const [bodyTextTemplate, setBodyTextTemplate] = useState<string>(
    tpl.bodyTextTemplate
  );
  const [signatoryLeftName, setSignatoryLeftName] = useState<string>(
    tpl.signatoryLeftName
  );
  const [signatoryLeftTitle, setSignatoryLeftTitle] = useState<string>(
    tpl.signatoryLeftTitle
  );
  const [signatoryCenterName, setSignatoryCenterName] = useState<string>(
    tpl.signatoryCenterName || DEFAULT_CERTIFICATE_TEMPLATE.signatoryCenterName || ''
  );
  const [signatoryCenterTitle, setSignatoryCenterTitle] = useState<string>(
    tpl.signatoryCenterTitle || DEFAULT_CERTIFICATE_TEMPLATE.signatoryCenterTitle || ''
  );
  const [signatoryRightName, setSignatoryRightName] = useState<string>(
    tpl.signatoryRightName
  );
  const [signatoryRightTitle, setSignatoryRightTitle] = useState<string>(
    tpl.signatoryRightTitle
  );
  const [sealText, setSealText] = useState<string>(tpl.sealText);
  const [footerNote, setFooterNote] = useState<string>(tpl.footerNote || '');
  const [leftCrestUrl, setLeftCrestUrl] = useState<string>(
    tpl.leftCrestUrl || DEFAULT_LEFT_CREST_URL
  );
  const [rightBadgeUrl, setRightBadgeUrl] = useState<string>(
    tpl.rightBadgeUrl || DEFAULT_RIGHT_BADGE_URL
  );
  const [partnerLogosUrl, setPartnerLogosUrl] = useState<string>(
    tpl.partnerLogosUrl || DEFAULT_PARTNER_LOGOS_URL
  );
  const [showLeftCrest, setShowLeftCrest] = useState<boolean>(
    tpl.showLeftCrest !== false
  );
  const [showRightBadge, setShowRightBadge] = useState<boolean>(
    tpl.showRightBadge !== false
  );
  const [showPartnerLogos, setShowPartnerLogos] = useState<boolean>(
    tpl.showPartnerLogos !== false
  );
  const [showQrCode, setShowQrCode] = useState<boolean>(Boolean(tpl.showQrCode));
  const [showSerialId, setShowSerialId] = useState<boolean>(
    Boolean(tpl.showSerialId)
  );
  const [showScoreAndGrade, setShowScoreAndGrade] = useState<boolean>(
    Boolean(tpl.showScoreAndGrade)
  );
  const [showRemarks, setShowRemarks] = useState<boolean>(
    Boolean(tpl.showRemarks)
  );
  const [showWatermark, setShowWatermark] = useState<boolean>(
    Boolean(tpl.showWatermark)
  );
  const [accentTheme, setAccentTheme] = useState<
    CertificateTemplateConfig['accentTheme']
  >(tpl.accentTheme || 'parchment');
  const [fontTheme, setFontTheme] = useState<CertificateFontTheme>(
    sanitizeCertificateFontTheme(tpl.fontTheme)
  );
  const [bodyFontSize, setBodyFontSize] = useState<CertificateBodyFontSize>(
    sanitizeCertificateBodyFontSize(tpl.bodyFontSize)
  );
  const [headingColor, setHeadingColor] = useState<string>(
    sanitizeCertificateHeadingColor(tpl.headingColor)
  );
  const [bodyColor, setBodyColor] = useState<string>(
    sanitizeCertificateBodyColor(tpl.bodyColor)
  );
  const [defaultRemarks, setDefaultRemarks] = useState<string>(
    tpl.defaultRemarks ||
      DEFAULT_CERTIFICATE_TEMPLATE.defaultRemarks ||
      'Awarded for active participation and completion of the examination.'
  );
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [showQrDetailsModal, setShowQrDetailsModal] = useState<boolean>(false);
  const [selectedPreviewCertId, setSelectedPreviewCertId] =
    useState<string>('');
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string>('');
  const [isDownloadingPreview, setIsDownloadingPreview] = useState<boolean>(false);

  // Track local edits vs remote sync so background polling never reverts toggled options or active typing
  const hasDirtyTextRef = useRef<boolean>(false);
  const lastCommittedTimestampRef = useRef<number>(
    Number(state.templateUpdatedAt || 0)
  );

  // Section-Wise (Section A - Section L) & Exam Filter State for Group Certificate Download
  const [selectedExamFilter, setSelectedExamFilter] = useState<string>('ALL');
  const [selectedSectionFilter, setSelectedSectionFilter] =
    useState<string>('Section A');
  const [batchProgress, setBatchProgress] = useState<{
    sectionLabel: string;
    current: number;
    total: number;
  } | null>(null);
  const [pendingDeleteCertId, setPendingDeleteCertId] = useState<string | null>(
    null
  );
  const [, setSyncTick] = useState<number>(0);

  useEffect(() => {
    return examStore.subscribe(() => setSyncTick((t) => t + 1));
  }, []);

  // Keep editor inputs synchronized only when an external remote update arrives and no unsaved typing is active
  useEffect(() => {
    const incomingTs = Number(state.templateUpdatedAt || 0);
    if (incomingTs <= lastCommittedTimestampRef.current || hasDirtyTextRef.current) {
      return;
    }
    lastCommittedTimestampRef.current = incomingTs;
    const latestTpl = normalizeCertificateTemplate(
      examStore.getState().certificateTemplate
    );
    setInstitutionName(latestTpl.institutionName);
    setAutonomousLine(latestTpl.autonomousLine || '');
    setDepartmentLine(latestTpl.departmentLine || '');
    setAssociationLine(latestTpl.associationLine || '');
    setHeaderBadgeText(latestTpl.headerBadgeText);
    setCertificateTitle(latestTpl.certificateTitle);
    setCertificateSubtitle(latestTpl.certificateSubtitle || '');
    setPresentationLine(latestTpl.presentationLine);
    setBodyTextTemplate(latestTpl.bodyTextTemplate);
    setSignatoryLeftName(latestTpl.signatoryLeftName);
    setSignatoryLeftTitle(latestTpl.signatoryLeftTitle);
    setSignatoryCenterName(latestTpl.signatoryCenterName || '');
    setSignatoryCenterTitle(latestTpl.signatoryCenterTitle || '');
    setSignatoryRightName(latestTpl.signatoryRightName);
    setSignatoryRightTitle(latestTpl.signatoryRightTitle);
    setSealText(latestTpl.sealText);
    setFooterNote(latestTpl.footerNote || '');
    setLeftCrestUrl(latestTpl.leftCrestUrl || DEFAULT_LEFT_CREST_URL);
    setRightBadgeUrl(latestTpl.rightBadgeUrl || DEFAULT_RIGHT_BADGE_URL);
    setPartnerLogosUrl(latestTpl.partnerLogosUrl || DEFAULT_PARTNER_LOGOS_URL);
    setShowLeftCrest(latestTpl.showLeftCrest !== false);
    setShowRightBadge(latestTpl.showRightBadge !== false);
    setShowPartnerLogos(latestTpl.showPartnerLogos !== false);
    setShowQrCode(Boolean(latestTpl.showQrCode));
    setShowSerialId(Boolean(latestTpl.showSerialId));
    setShowScoreAndGrade(Boolean(latestTpl.showScoreAndGrade));
    setShowRemarks(Boolean(latestTpl.showRemarks));
    setShowWatermark(Boolean(latestTpl.showWatermark));
    if (typeof latestTpl.defaultRemarks === 'string') {
      setDefaultRemarks(latestTpl.defaultRemarks);
    }
    setAccentTheme(latestTpl.accentTheme || 'parchment');
    setFontTheme(sanitizeCertificateFontTheme(latestTpl.fontTheme));
    setBodyFontSize(sanitizeCertificateBodyFontSize(latestTpl.bodyFontSize));
    setHeadingColor(sanitizeCertificateHeadingColor(latestTpl.headingColor));
    setBodyColor(sanitizeCertificateBodyColor(latestTpl.bodyColor));
  }, [state.templateUpdatedAt]);

  // Auto-ensure every eligible student attempt has an official CertificateRecord issued (unless revoked by admin)
  useEffect(() => {
    const current = examStore.getState();
    for (const att of current.attempts) {
      if (
        examStore.isAttemptEligibleForCertificate(att) &&
        !examStore.isCertificateRevoked(att.id)
      ) {
        const exists = current.certificates.some((c) => c.attemptId === att.id);
        if (!exists) {
          examStore.ensureCertificateIssued(att, true);
        }
      }
    }
  }, [state.attempts.length, state.exams]);

  const currentTemplateConfig: CertificateTemplateConfig = useMemo(
    () => ({
      institutionName: institutionName.trim(),
      autonomousLine: autonomousLine.trim(),
      departmentLine: departmentLine.trim(),
      associationLine: associationLine.trim(),
      headerBadgeText: headerBadgeText.trim() || tpl.headerBadgeText,
      certificateTitle: certificateTitle.trim(),
      certificateSubtitle: certificateSubtitle.trim(),
      presentationLine: presentationLine.trim(),
      bodyTextTemplate: bodyTextTemplate.trim(),
      signatoryLeftName: signatoryLeftName.trim(),
      signatoryLeftTitle: signatoryLeftTitle.trim(),
      signatoryCenterName: signatoryCenterName.trim(),
      signatoryCenterTitle: signatoryCenterTitle.trim(),
      signatoryRightName: signatoryRightName.trim(),
      signatoryRightTitle: signatoryRightTitle.trim(),
      sealText: sealText.trim() || tpl.sealText,
      footerNote: footerNote.trim(),
      leftCrestUrl: leftCrestUrl.trim() || DEFAULT_LEFT_CREST_URL,
      rightBadgeUrl: rightBadgeUrl.trim() || DEFAULT_RIGHT_BADGE_URL,
      partnerLogosUrl: partnerLogosUrl.trim() || DEFAULT_PARTNER_LOGOS_URL,
      showLeftCrest,
      showRightBadge,
      showPartnerLogos,
      showQrCode,
      showSerialId,
      showScoreAndGrade,
      showRemarks,
      showWatermark,
      defaultRemarks: defaultRemarks.trim(),
      accentTheme,
      fontTheme,
      bodyFontSize,
      headingColor,
      bodyColor,
      templateRevision: 2,
    }),
    [
      institutionName,
      autonomousLine,
      departmentLine,
      associationLine,
      headerBadgeText,
      certificateTitle,
      certificateSubtitle,
      presentationLine,
      bodyTextTemplate,
      signatoryLeftName,
      signatoryLeftTitle,
      signatoryCenterName,
      signatoryCenterTitle,
      signatoryRightName,
      signatoryRightTitle,
      sealText,
      footerNote,
      leftCrestUrl,
      rightBadgeUrl,
      partnerLogosUrl,
      showLeftCrest,
      showRightBadge,
      showPartnerLogos,
      showQrCode,
      showSerialId,
      showScoreAndGrade,
      showRemarks,
      showWatermark,
      defaultRemarks,
      accentTheme,
      fontTheme,
      bodyFontSize,
      headingColor,
      bodyColor,
      tpl.headerBadgeText,
      tpl.sealText,
    ]
  );

  // Immediately persist toggle/theme changes without clobbering active edits
  const persistTemplatePatchImmediately = (
    patch: Partial<CertificateTemplateConfig>
  ) => {
    const nextConfig: CertificateTemplateConfig = {
      ...currentTemplateConfig,
      ...patch,
      templateRevision: 2,
    };
    examStore.updateCertificateTemplate(nextConfig);
    lastCommittedTimestampRef.current = Number(
      examStore.getState().templateUpdatedAt || Date.now()
    );
  };

  // Build enriched list of passed student certificates mapped to their Section (Section A - Section L)
  const passedCertificatesWithSection = useMemo(() => {
    const certMap = new Map<
      string,
      { cert: CertificateRecord; section: string }
    >();

    const findStudentSection = (studentId: string, studentRegId: string) => {
      const stu = state.students.find(
        (s) =>
          s.id === studentId ||
          s.studentId.trim().toLowerCase() ===
            (studentRegId || '').trim().toLowerCase()
      );
      return normalizeSectionLabel(stu?.section);
    };

    for (const cert of state.certificates) {
      const matchingAttempt = state.attempts.find(
        (a) => a.id === cert.attemptId
      );
      if (
        matchingAttempt &&
        !examStore.isAttemptEligibleForCertificate(matchingAttempt)
      ) {
        continue;
      }
      const section = findStudentSection(cert.studentId, cert.studentRegId);
      certMap.set(cert.id, { cert, section });
    }

    // Also include any eligible attempt that hasn't been synced into state.certificates yet (unless revoked by admin)
    for (const att of state.attempts) {
      if (
        !examStore.isAttemptEligibleForCertificate(att) ||
        examStore.isCertificateRevoked(att.id)
      ) {
        continue;
      }
      const alreadyHasCert = Array.from(certMap.values()).some(
        (item) => item.cert.attemptId === att.id
      );
      if (!alreadyHasCert) {
        const section = findStudentSection(att.studentId, att.studentRegId);
        const issuedDate = (
          att.publishedAt ||
          att.submittedAt ||
          att.startedAt
        ).split('T')[0];
        const fallbackCert: CertificateRecord = {
          id: `cert-${att.id}`,
          certificateNumber: `EF-2026-${att.id.slice(-4).toUpperCase()}`,
          attemptId: att.id,
          examId: att.examId,
          examTitle: att.examTitle,
          subjectName: att.subjectName,
          studentId: att.studentId,
          studentName: att.studentName,
          studentRegId: att.studentRegId,
          section,
          score: att.totalScore,
          maxScore: att.maxScore,
          percentage: att.percentage,
          grade: !att.passed
            ? 'Participant'
            : att.percentage >= 90
            ? 'A+ (Distinction)'
            : att.percentage >= 80
            ? 'A (First Class)'
            : att.percentage >= 70
            ? 'B+ (Merit)'
            : 'B (Pass)',
          issuedAt: issuedDate,
          verifiedAt: issuedDate,
          publishedToStudent: true,
          customRemarks: defaultRemarks,
        };
        certMap.set(fallbackCert.id, { cert: fallbackCert, section });
      }
    }

    return Array.from(certMap.values())
      .filter((item) =>
        selectedExamFilter === 'ALL'
          ? true
          : item.cert.examId === selectedExamFilter
      )
      .sort((a, b) => {
        const secCmp = a.section.localeCompare(b.section, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        if (secCmp !== 0) return secCmp;
        const nameCmp = a.cert.studentName.localeCompare(
          b.cert.studentName,
          undefined,
          { sensitivity: 'base' }
        );
        if (nameCmp !== 0) return nameCmp;
        return a.cert.studentRegId.localeCompare(b.cert.studentRegId, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      });
  }, [
    state.certificates,
    state.attempts,
    state.students,
    selectedExamFilter,
    defaultRemarks,
  ]);

  // Active preview payload (uses selected or first passed certificate)
  const previewSample = useMemo(() => {
    const selectedItem =
      passedCertificatesWithSection.find(
        (item) => item.cert.id === selectedPreviewCertId
      ) || passedCertificatesWithSection[0];
    const latestCert = selectedItem?.cert || state.certificates[0];
    const firstStudent = state.students[0];
    const firstExam = state.exams[0];
    const issuedDate =
      latestCert?.issuedAt || new Date().toISOString().split('T')[0];

    return {
      certificateNumber:
        latestCert?.certificateNumber || 'EF-2026-OFFICIAL-001',
      studentName:
        latestCert?.studentName || firstStudent?.name || 'Sample Candidate',
      studentRegId:
        latestCert?.studentRegId || firstStudent?.studentId || 'REG-2026-001',
      section:
        selectedItem?.section ||
        normalizeSectionLabel(firstStudent?.section) ||
        'Section A',
      examTitle:
        latestCert?.examTitle || firstExam?.title || 'Technical Assessment',
      subjectName:
        latestCert?.subjectName ||
        firstExam?.subjectName ||
        state.subjects[0]?.name ||
        'Official Assessment',
      scoreText: latestCert
        ? `${latestCert.score} / ${latestCert.maxScore} (${latestCert.percentage}%)`
        : '60 / 60 (100%)',
      grade: latestCert?.grade || 'A+ (Distinction)',
      issuedAt: issuedDate,
      verifiedAt: latestCert?.verifiedAt || issuedDate,
      verificationStatus: `VERIFIED & ACTIVE CREDENTIAL (Issued: ${issuedDate})`,
      institutionName:
        institutionName.trim() || tpl.institutionName || 'Panimalar Engineering College',
    };
  }, [
    passedCertificatesWithSection,
    selectedPreviewCertId,
    state.certificates,
    state.students,
    state.exams,
    state.subjects,
    institutionName,
    tpl.institutionName,
  ]);

  const previewSampleKey = JSON.stringify(previewSample);
  const qrThemeColor = getCertificateQrThemeColor(accentTheme);

  useEffect(() => {
    if (!showQrCode && !showQrDetailsModal) {
      setPreviewQrDataUrl('');
      return;
    }
    let active = true;
    generateCertificateQrBase64(previewSample, 360, qrThemeColor)
      .then((url) => {
        if (active) setPreviewQrDataUrl(url);
      })
      .catch(() => {
        if (active) setPreviewQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [previewSampleKey, qrThemeColor, showQrCode, showQrDetailsModal]);

  // Count of passed certificates per section (Section A - Section L)
  const sectionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sec of ALL_SECTIONS_A_TO_Z) {
      counts[sec] = 0;
    }
    for (const item of passedCertificatesWithSection) {
      counts[item.section] = (counts[item.section] || 0) + 1;
    }
    return counts;
  }, [passedCertificatesWithSection]);

  // Filtered passed certificates for the selected section
  const displayedSectionCertificates = useMemo(() => {
    if (selectedSectionFilter === 'ALL') {
      return passedCertificatesWithSection;
    }
    return passedCertificatesWithSection.filter(
      (item) => item.section === selectedSectionFilter
    );
  }, [passedCertificatesWithSection, selectedSectionFilter]);

  const handleGroupDownloadBySection = async (sectionLabel: string) => {
    const targetItems =
      sectionLabel === 'ALL'
        ? passedCertificatesWithSection
        : passedCertificatesWithSection.filter(
            (item) => item.section === sectionLabel
          );
    if (targetItems.length === 0) {
      toastWarning(
        'No Certificates Found',
        `No passed student certificates found in ${
          sectionLabel === 'ALL' ? 'any section' : sectionLabel
        } for the selected examination filter.`
      );
      return;
    }
    setBatchProgress({
      sectionLabel,
      current: 1,
      total: targetItems.length,
    });
    const certsToDownload = targetItems.map((item) => ({
      ...item.cert,
      section: item.section,
    }));
    const downloadedCount = await downloadBatchCertificates(
      currentTemplateConfig,
      certsToDownload,
      (current, total) => {
        setBatchProgress({ sectionLabel, current, total });
      },
      sectionLabel === 'ALL' ? 'All_Sections' : sectionLabel,
      state.settings.collegeLogoUrl
    );
    setBatchProgress(null);
    toastSuccess(
      'Batch PDF Exported',
      `Downloaded ${downloadedCount} certificate${
        downloadedCount === 1 ? '' : 's'
      } for ${
        sectionLabel === 'ALL' ? 'All Sections (A–L)' : sectionLabel
      }.`
    );
  };

  const handleSaveAndPublishTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    hasDirtyTextRef.current = false;
    examStore.updateCertificateTemplate(currentTemplateConfig);
    lastCommittedTimestampRef.current = Number(
      examStore.getState().templateUpdatedAt || Date.now()
    );

    // Ensure every eligible student automatically has their certificate issued (unless deleted/revoked by admin)
    const latestState = examStore.getState();
    for (const att of latestState.attempts) {
      if (
        examStore.isAttemptEligibleForCertificate(att) &&
        !examStore.isCertificateRevoked(att.id)
      ) {
        const cert = examStore.ensureCertificateIssued(att, true);
        if (defaultRemarks.trim()) {
          examStore.updateCertificateRecord(cert.id, {
            customRemarks: defaultRemarks.trim(),
            publishedToStudent: true,
          });
        }
      }
    }

    toastSuccess(
      'Certificate Template Published',
      'Saved permanently and applied automatically to every eligible candidate.'
    );
  };

  const handleResetDefaults = () => {
    const def = DEFAULT_CERTIFICATE_TEMPLATE;
    hasDirtyTextRef.current = false;
    setInstitutionName(def.institutionName);
    setAutonomousLine(def.autonomousLine || '');
    setDepartmentLine(def.departmentLine || '');
    setAssociationLine(def.associationLine || '');
    setHeaderBadgeText(def.headerBadgeText);
    setCertificateTitle(def.certificateTitle);
    setCertificateSubtitle(def.certificateSubtitle || '');
    setPresentationLine(def.presentationLine);
    setBodyTextTemplate(def.bodyTextTemplate);
    setSignatoryLeftName(def.signatoryLeftName);
    setSignatoryLeftTitle(def.signatoryLeftTitle);
    setSignatoryCenterName(def.signatoryCenterName || '');
    setSignatoryCenterTitle(def.signatoryCenterTitle || '');
    setSignatoryRightName(def.signatoryRightName);
    setSignatoryRightTitle(def.signatoryRightTitle);
    setSealText(def.sealText);
    setFooterNote(def.footerNote || '');
    setLeftCrestUrl(def.leftCrestUrl || DEFAULT_LEFT_CREST_URL);
    setRightBadgeUrl(def.rightBadgeUrl || DEFAULT_RIGHT_BADGE_URL);
    setPartnerLogosUrl(def.partnerLogosUrl || DEFAULT_PARTNER_LOGOS_URL);
    setShowLeftCrest(true);
    setShowRightBadge(true);
    setShowPartnerLogos(true);
    setShowQrCode(false);
    setShowSerialId(false);
    setShowScoreAndGrade(false);
    setShowRemarks(false);
    setShowWatermark(false);
    setAccentTheme('parchment');
    setFontTheme('classic');
    setBodyFontSize('md');
    setHeadingColor('theme');
    setBodyColor('theme');
    setDefaultRemarks(
      def.defaultRemarks ||
        'Awarded for active participation and completion of the examination.'
    );
    examStore.updateCertificateTemplate({ ...def });
    lastCommittedTimestampRef.current = Number(
      examStore.getState().templateUpdatedAt || Date.now()
    );
    toastSuccess(
      'Defaults Restored',
      'Certificate template restored to the official design.'
    );
  };

  const renderTypographyControls = (isModal = false) => {
    const labelTone = isModal
      ? 'text-slate-700 dark:text-slate-200'
      : 'text-slate-700';
    const subTone = isModal
      ? 'text-slate-500 dark:text-slate-400'
      : 'text-slate-500';
    const sectionTone = isModal
      ? 'text-slate-600 dark:text-slate-300'
      : 'text-slate-500';
    const inactiveCard = isModal
      ? 'bg-slate-50 dark:bg-[#141946] text-slate-800 dark:text-slate-200 border-slate-200 dark:border-purple-500/35 hover:bg-slate-100 dark:hover:bg-[#1B2158]'
      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100';
    const activeCard = isModal
      ? 'bg-[#0D3B2E] dark:bg-violet-600 text-white border-[#0D3B2E] dark:border-violet-400 shadow-xs'
      : 'bg-[#0D3B2E] text-white border-[#0D3B2E] shadow-xs';
    const swatchBaseInactive = isModal
      ? 'bg-white dark:bg-[#141946] text-slate-800 dark:text-slate-200 border-slate-200 dark:border-purple-500/30 hover:border-slate-400'
      : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400';
    const swatchBaseActive = isModal
      ? 'bg-slate-900 dark:bg-violet-600/30 text-white border-slate-900 dark:border-violet-400 ring-1 ring-slate-900 dark:ring-violet-400'
      : 'bg-slate-900 text-white border-slate-900 ring-1 ring-slate-900';

    return (
      <div
        className={`space-y-3.5 pt-3 border-t ${
          isModal ? 'border-slate-200 dark:border-purple-500/25' : 'border-slate-100'
        }`}
      >
        <div className={`text-[11px] font-extrabold uppercase tracking-wider ${sectionTone}`}>
          {isModal
            ? 'Typography & Dark Ink Colors'
            : '6. Typography & Dark Ink Colors'}
        </div>

        {/* Font Theme Presets */}
        <div>
          <label className={`block text-xs font-bold mb-1.5 ${labelTone}`}>
            Font Theme
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {CERTIFICATE_FONT_THEMES.map((ft) => {
              const isSelected = fontTheme === ft.id;
              return (
                <button
                  key={ft.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setFontTheme(ft.id);
                    persistTemplatePatchImmediately({ fontTheme: ft.id });
                  }}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
                    isSelected ? activeCard : inactiveCard
                  }`}
                >
                  <div
                    className="text-xs font-bold leading-tight truncate"
                    style={{ fontFamily: ft.headingFont }}
                  >
                    {ft.label}
                  </div>
                  <div
                    className={`text-[10.5px] mt-0.5 leading-tight truncate ${
                      isSelected ? 'text-white/85' : subTone
                    }`}
                  >
                    {ft.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bounded Citation Body Font Size */}
        <div>
          <label className={`block text-xs font-bold mb-1.5 ${labelTone}`}>
            Citation Body Font Size
          </label>
          <div className="grid grid-cols-3 gap-2">
            {CERTIFICATE_BODY_FONT_SIZES.map((sz) => {
              const isSelected = bodyFontSize === sz.id;
              return (
                <button
                  key={sz.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setBodyFontSize(sz.id);
                    persistTemplatePatchImmediately({ bodyFontSize: sz.id });
                  }}
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
                    isSelected ? activeCard : inactiveCard
                  }`}
                >
                  {sz.label} · {sz.previewPx}px
                </button>
              );
            })}
          </div>
          <p className={`text-[10.5px] mt-1 leading-snug ${subTone}`}>
            Matches PNG &amp; Landscape A4 PDF output and automatically guards spacing above the signatories.
          </p>
        </div>

        {/* Dark Heading & Title Ink */}
        <div>
          <label className={`block text-xs font-bold mb-1.5 ${labelTone}`}>
            Heading &amp; Title Ink (Dark Print Colors)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {CERTIFICATE_HEADING_INK_SWATCHES.map((ink) => {
              const isSelected =
                headingColor.toUpperCase() === ink.value.toUpperCase();
              return (
                <button
                  key={`head-${ink.value}`}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setHeadingColor(ink.value);
                    persistTemplatePatchImmediately({ headingColor: ink.value });
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
                    isSelected ? swatchBaseActive : swatchBaseInactive
                  }`}
                >
                  {ink.swatchHex ? (
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                      style={{ backgroundColor: ink.swatchHex }}
                    />
                  ) : null}
                  <span>{ink.label}</span>
                  {isSelected && <Check className="w-3 h-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dark Citation Body Ink */}
        <div>
          <label className={`block text-xs font-bold mb-1.5 ${labelTone}`}>
            Citation Body Ink (Dark Print Colors)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {CERTIFICATE_BODY_INK_SWATCHES.map((ink) => {
              const isSelected =
                bodyColor.toUpperCase() === ink.value.toUpperCase();
              return (
                <button
                  key={`body-${ink.value}`}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setBodyColor(ink.value);
                    persistTemplatePatchImmediately({ bodyColor: ink.value });
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
                    isSelected ? swatchBaseActive : swatchBaseInactive
                  }`}
                >
                  {ink.swatchHex ? (
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                      style={{ backgroundColor: ink.swatchHex }}
                    />
                  ) : null}
                  <span>{ink.label}</span>
                  {isSelected && <Check className="w-3 h-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const previewPalette = {
    parchment: {
      sealBox: 'bg-[#FBF9ED] border-[#B59449] text-[#0D3B2E]',
      qrBorder: 'border-[#0D3B2E]',
    },
    blue: {
      sealBox: 'bg-blue-50 border-blue-700 text-blue-800',
      qrBorder: 'border-blue-700',
    },
    amber: {
      sealBox: 'bg-amber-50 border-amber-700 text-amber-800',
      qrBorder: 'border-amber-700',
    },
    emerald: {
      sealBox: 'bg-emerald-50 border-emerald-700 text-emerald-800',
      qrBorder: 'border-emerald-700',
    },
    indigo: {
      sealBox: 'bg-indigo-50 border-indigo-700 text-indigo-800',
      qrBorder: 'border-indigo-700',
    },
  }[accentTheme || 'parchment'];

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Award className="w-6 h-6 text-[#7C3AED] dark:text-purple-400" />
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Certificate Details &amp; Official QR Template Studio
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            Configure and preview the official Panimalar Engineering College
            certificate with embedded scannable student verification QR code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowQrDetailsModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#131742] dark:hover:bg-[#1B2158] border border-cyan-200 dark:border-cyan-400/45 text-[#0E7490] dark:text-cyan-200 text-xs font-bold cursor-pointer shadow-xs dark:shadow-none"
          >
            <QrCode className="w-4 h-4 text-[#0E7490] dark:text-cyan-400" />
            Inspect QR Verification Data
          </button>
          <button
            type="button"
            onClick={() => setShowEditModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold shadow-sm dark:shadow-[0_0_20px_rgba(124,58,237,0.45)] cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            Customize Certificate Modal
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#131742] dark:hover:bg-[#1B2158] border border-[#E4E1DA] dark:border-purple-500/35 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer shadow-xs dark:shadow-none"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Default Template
          </button>
        </div>
      </div>

      {/* Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#FBF9ED] via-[#FAF9F7] to-emerald-50/70 dark:from-[#0B282A] dark:via-[#0F1E3A] dark:to-[#12153A] border border-[#B59449]/40 dark:border-emerald-500/45 flex items-center gap-3.5 text-xs shadow-xs dark:shadow-lg">
        <div className="w-10 h-10 rounded-xl bg-[#0D3B2E] text-[#FBF9ED] flex items-center justify-center shrink-0">
          <Sparkles className="w-5 h-5" />
        </div>
        <div>
          <div className="font-extrabold text-slate-900 dark:text-white text-xs sm:text-sm">
            Official Certificate of Participation Studio · Fully Editable Lines &amp; Paragraphs
          </div>
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-200 mt-0.5 leading-relaxed">
            Every heading line, department/association text, citation paragraph (supports{' '}
            <code className="font-mono">*bold*</code>, <code className="font-mono">_italic_</code>, and{' '}
            <code className="font-mono">{'{{examTitle}}'}</code>), 3 signatories, footer, and partner emblems can be edited freely. Optional QR Code, Serial ID, Score, and Remarks are disabled by default and can be toggled on whenever needed.
          </div>
        </div>
      </div>

      {/* Split Layout: Left Certificate Details Editor, Right Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Edit & Modify Every Certificate Line & Paragraph */}
        <form
          onSubmit={handleSaveAndPublishTemplate}
          className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-7 shadow-xs space-y-4"
        >
          <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Edit All Certificate Lines &amp; Content
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Top masthead, headings, citation paragraph, 3 signatories, footer &amp; optional overlays.
              </p>
            </div>
          </div>

          {/* 1. Masthead Lines */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              1. Institution &amp; Masthead Lines
            </div>
            <div>
              <label
                htmlFor="cert-inst-name"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                Institution Name
              </label>
              <input
                id="cert-inst-name"
                type="text"
                value={institutionName}
                onChange={(e) => {
                  hasDirtyTextRef.current = true;
                  setInstitutionName(e.target.value);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="cert-auto-line"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Autonomous Subtitle Line
                </label>
                <input
                  id="cert-auto-line"
                  type="text"
                  value={autonomousLine}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setAutonomousLine(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="cert-dept-line"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Department Line
                </label>
                <input
                  id="cert-dept-line"
                  type="text"
                  value={departmentLine}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setDepartmentLine(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="cert-assoc-line"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                Association / Partner Line
              </label>
              <input
                id="cert-assoc-line"
                type="text"
                value={associationLine}
                onChange={(e) => {
                  hasDirtyTextRef.current = true;
                  setAssociationLine(e.target.value);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          {/* 2. Headings & Presentation */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              2. Main Title &amp; Recipient Intro
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="cert-main-title"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Main Title
                </label>
                <input
                  id="cert-main-title"
                  type="text"
                  value={certificateTitle}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setCertificateTitle(e.target.value);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="cert-subtitle"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Sub-Title
                </label>
                <input
                  id="cert-subtitle"
                  type="text"
                  value={certificateSubtitle}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setCertificateSubtitle(e.target.value);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="cert-pres-line"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                Presentation Line (Above Recipient Name)
              </label>
              <input
                id="cert-pres-line"
                type="text"
                value={presentationLine}
                onChange={(e) => {
                  hasDirtyTextRef.current = true;
                  setPresentationLine(e.target.value);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          {/* 3. Full Citation Paragraph */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="cert-body-text"
                className="block text-xs font-bold text-slate-700"
              >
                3. Citation Paragraph (Fully Editable)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    hasDirtyTextRef.current = true;
                    setBodyTextTemplate((prev) => `${prev} {{examTitle}}`);
                  }}
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-mono font-bold text-slate-700 cursor-pointer"
                >
                  + {'{{examTitle}}'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hasDirtyTextRef.current = true;
                    setBodyTextTemplate((prev) => `${prev} {{date}}`);
                  }}
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-mono font-bold text-slate-700 cursor-pointer"
                >
                  + {'{{date}}'}
                </button>
              </div>
            </div>
            <textarea
              id="cert-body-text"
              rows={4}
              value={bodyTextTemplate}
              onChange={(e) => {
                hasDirtyTextRef.current = true;
                setBodyTextTemplate(e.target.value);
              }}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs leading-relaxed"
            />
            <p className="text-[11px] text-slate-500 leading-snug">
              Use <code className="font-mono">*bold*</code> and{' '}
              <code className="font-mono">_italic_</code> for inline emphasis, plus optional placeholders{' '}
              <code className="font-mono">{'{{examTitle}}'}</code>,{' '}
              <code className="font-mono">{'{{subjectName}}'}</code>,{' '}
              <code className="font-mono">{'{{section}}'}</code>,{' '}
              <code className="font-mono">{'{{date}}'}</code>.
            </p>
          </div>

          {/* 4. Three Signatories & Footer Note */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              4. Signatories &amp; Footer Line
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Left Signatory
                </label>
                <input
                  type="text"
                  value={signatoryLeftName}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryLeftName(e.target.value);
                  }}
                  placeholder="Left Name"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                />
                <input
                  type="text"
                  value={signatoryLeftTitle}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryLeftTitle(e.target.value);
                  }}
                  placeholder="Left Role"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Center Signatory
                </label>
                <input
                  type="text"
                  value={signatoryCenterName}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryCenterName(e.target.value);
                  }}
                  placeholder="Center Name"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                />
                <input
                  type="text"
                  value={signatoryCenterTitle}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryCenterTitle(e.target.value);
                  }}
                  placeholder="Center Role"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Right Signatory
                </label>
                <input
                  type="text"
                  value={signatoryRightName}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryRightName(e.target.value);
                  }}
                  placeholder="Right Name"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                />
                <input
                  type="text"
                  value={signatoryRightTitle}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setSignatoryRightTitle(e.target.value);
                  }}
                  placeholder="Right Role"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cert-footer-note"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                Bottom Footer Note
              </label>
              <input
                id="cert-footer-note"
                type="text"
                value={footerNote}
                onChange={(e) => {
                  hasDirtyTextRef.current = true;
                  setFooterNote(e.target.value);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          {/* 5. Emblems & Optional Verification Toggles */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              5. Crests &amp; Optional Verification Features
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <span className="font-semibold text-slate-800">Left Crest Emblem</span>
                <input
                  type="checkbox"
                  checked={showLeftCrest}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowLeftCrest(checked);
                    persistTemplatePatchImmediately({ showLeftCrest: checked });
                  }}
                  className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <span className="font-semibold text-slate-800">26-Years Seal Badge</span>
                <input
                  type="checkbox"
                  checked={showRightBadge}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowRightBadge(checked);
                    persistTemplatePatchImmediately({ showRightBadge: checked });
                  }}
                  className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <span className="font-semibold text-slate-800">Partner Logos Strip</span>
                <input
                  type="checkbox"
                  checked={showPartnerLogos}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowPartnerLogos(checked);
                    persistTemplatePatchImmediately({ showPartnerLogos: checked });
                  }}
                  className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <span className="font-semibold text-slate-800">Subtle Crest Watermark</span>
                <input
                  type="checkbox"
                  checked={showWatermark}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowWatermark(checked);
                    persistTemplatePatchImmediately({ showWatermark: checked });
                  }}
                  className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                />
              </label>
            </div>

            <div className="p-3 rounded-2xl bg-[#FBF9ED] border border-[#B59449]/40 space-y-2">
              <div className="text-[11px] font-bold text-[#0D3B2E]">
                Optional Verification Extras (Off by Default · Apply Instantly)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <span className="font-semibold text-slate-800">Verification QR Code</span>
                  <input
                    type="checkbox"
                    checked={showQrCode}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setShowQrCode(checked);
                      persistTemplatePatchImmediately({ showQrCode: checked });
                    }}
                    className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <span className="font-semibold text-slate-800">Certificate Serial ID</span>
                  <input
                    type="checkbox"
                    checked={showSerialId}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setShowSerialId(checked);
                      persistTemplatePatchImmediately({ showSerialId: checked });
                    }}
                    className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <span className="font-semibold text-slate-800">Exam Score &amp; Grade</span>
                  <input
                    type="checkbox"
                    checked={showScoreAndGrade}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setShowScoreAndGrade(checked);
                      persistTemplatePatchImmediately({
                        showScoreAndGrade: checked,
                      });
                    }}
                    className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <span className="font-semibold text-slate-800">Custom Remarks Line</span>
                  <input
                    type="checkbox"
                    checked={showRemarks}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setShowRemarks(checked);
                      persistTemplatePatchImmediately({ showRemarks: checked });
                    }}
                    className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                  />
                </label>
              </div>
              {showRemarks && (
                <input
                  type="text"
                  value={defaultRemarks}
                  onChange={(e) => {
                    hasDirtyTextRef.current = true;
                    setDefaultRemarks(e.target.value);
                  }}
                  onBlur={() =>
                    persistTemplatePatchImmediately({
                      defaultRemarks: defaultRemarks.trim(),
                    })
                  }
                  placeholder="Optional remarks note displayed below paragraph..."
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Certificate Theme Preset
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {(['parchment', 'emerald', 'blue', 'amber', 'indigo'] as const).map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setAccentTheme(t);
                        persistTemplatePatchImmediately({ accentTheme: t });
                      }}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold capitalize border transition-all cursor-pointer ${
                        accentTheme === t
                          ? 'bg-[#0D3B2E] text-white border-[#0D3B2E] shadow-xs'
                          : 'bg-slate-100 dark:bg-[#141946] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-purple-500/35 hover:bg-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  )
                )}
              </div>
            </div>

            {renderTypographyControls(false)}
          </div>

          <div className="pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold shadow-[0_0_20px_rgba(124,58,237,0.45)] cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Save &amp; Publish Certificate Template
            </button>
          </div>
        </form>

        {/* Right Column: Live Certificate Preview */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs dark:shadow-lg">
            <div className="flex items-center gap-2.5">
              <FileCheck2 className="w-5 h-5 text-[#0E7490] dark:text-cyan-400" />
              <div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Live Official Certificate Preview
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-300">
                  Matches PNG &amp; Landscape A4 PDF output in real time as you edit.
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {passedCertificatesWithSection.length > 0 && (
                <select
                  aria-label="Select candidate for certificate preview"
                  value={
                    selectedPreviewCertId ||
                    passedCertificatesWithSection[0]?.cert.id ||
                    ''
                  }
                  onChange={(e) => setSelectedPreviewCertId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#141946] border border-[#E4E1DA] dark:border-purple-500/40 text-xs font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                >
                  {passedCertificatesWithSection.map(({ cert, section }) => (
                    <option
                      key={cert.id}
                      value={cert.id}
                      className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white"
                    >
                      {cert.studentName} ({cert.studentRegId} • {section})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={isDownloadingPreview}
                onClick={async () => {
                  setIsDownloadingPreview(true);
                  try {
                    await downloadAndPrintCertificate(
                      currentTemplateConfig,
                      {
                        ...previewSample,
                        remarks: defaultRemarks,
                        logoUrl: leftCrestUrl,
                      },
                      'png'
                    );
                    toastSuccess(
                      'PNG Certificate Ready',
                      'Certificate downloaded as high-resolution PNG.'
                    );
                  } finally {
                    setIsDownloadingPreview(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] disabled:opacity-60 text-white text-xs font-bold shadow-[0_0_20px_rgba(124,58,237,0.35)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isDownloadingPreview ? 'Rendering...' : 'Download PNG'}
              </button>

              <button
                type="button"
                disabled={isDownloadingPreview}
                onClick={async () => {
                  setIsDownloadingPreview(true);
                  try {
                    await downloadAndPrintCertificate(
                      currentTemplateConfig,
                      {
                        ...previewSample,
                        remarks: defaultRemarks,
                        logoUrl: leftCrestUrl,
                      },
                      'pdf'
                    );
                    toastSuccess(
                      'PDF Certificate Ready',
                      'Certificate downloaded as landscape A4 PDF.'
                    );
                  } finally {
                    setIsDownloadingPreview(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                <FolderDown className="w-3.5 h-3.5" />
                {isDownloadingPreview ? 'Rendering...' : 'Download PDF'}
              </button>
            </div>
          </div>

          <OfficialCertificateSheet
            template={currentTemplateConfig}
            payload={{
              ...previewSample,
              remarks: defaultRemarks,
            }}
            qrDataUrl={previewQrDataUrl}
            onInspectQr={() => setShowQrDetailsModal(true)}
          />
        </div>
      </div>

      {/* Section-Wise (Section A – Section L) Group Certificate Download & Passed Students Registry */}
      <div className="bg-white dark:bg-[#0E1132] rounded-3xl border border-[#E4E1DA] dark:border-purple-500/35 p-6 sm:p-8 shadow-sm dark:shadow-xl space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#E4E1DA] dark:border-purple-500/25">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0E7490] dark:text-cyan-400">
              <FolderDown className="w-4 h-4" />
              <span>Section-Wise Group Certificate Download (Section A – Section L)</span>
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Eligible Student Certificates by Section (All-in-One PDF Format)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Includes passed candidates as well as all submitted participants for exams configured with participation certificates. Select any section (<strong className="text-slate-900 dark:text-white">Section A</strong> to <strong className="text-slate-900 dark:text-white">Section L</strong>) to download all certificates in <strong className="text-[#0E7490] dark:text-cyan-300">one combined PDF</strong>.
            </p>
          </div>

          {/* Examination Filter + Active Section Group Download Button */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 bg-[#F3F1EC] dark:bg-[#141946] border border-[#E4E1DA] dark:border-purple-500/35 rounded-xl px-3 py-2">
              <Filter className="w-3.5 h-3.5 text-[#7C3AED] dark:text-purple-300 shrink-0" />
              <label
                htmlFor="cert-exam-filter"
                className="text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                Examination:
              </label>
              <select
                id="cert-exam-filter"
                value={selectedExamFilter}
                onChange={(e) => setSelectedExamFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
              >
                <option value="ALL" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                  All Examinations ({passedCertificatesWithSection.length} Passed)
                </option>
                {state.exams.map((ex) => (
                  <option
                    key={ex.id}
                    value={ex.id}
                    className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white"
                  >
                    {ex.title}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={
                Boolean(batchProgress) ||
                displayedSectionCertificates.length === 0
              }
              onClick={() => handleGroupDownloadBySection(selectedSectionFilter)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm dark:shadow-[0_0_20px_rgba(16,185,129,0.4)] transition-all cursor-pointer"
            >
              <FolderDown className="w-4 h-4" />
              {batchProgress &&
              batchProgress.sectionLabel === selectedSectionFilter
                ? `Building PDF (${batchProgress.current}/${batchProgress.total})...`
                : selectedSectionFilter === 'ALL'
                ? `Download All Sections in 1 PDF (${displayedSectionCertificates.length} Passed)`
                : `Download ${selectedSectionFilter} in 1 PDF (${displayedSectionCertificates.length} Passed)`}
            </button>
          </div>
        </div>

        {/* Active Sections Quick One-Click Group Download Cards */}
        {ALL_SECTIONS_A_TO_Z.some((sec) => (sectionCounts[sec] || 0) > 0) && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-[#7C3AED] dark:text-purple-200 flex items-center justify-between flex-wrap gap-2">
              <span>Quick Section-Wise Separate Group Downloads (Sections with Passed Students):</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Click any section card below to download all passed certificates for that section separately
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {ALL_SECTIONS_A_TO_Z.filter(
                (sec) => (sectionCounts[sec] || 0) > 0
              ).map((sec) => {
                const count = sectionCounts[sec] || 0;
                const isSelected = selectedSectionFilter === sec;
                const isDownloadingThis =
                  batchProgress?.sectionLabel === sec;
                return (
                  <div
                    key={sec}
                    onClick={() => setSelectedSectionFilter(sec)}
                    className={`rounded-2xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-violet-50/80 dark:bg-[#1A215A] border-[#7C3AED] dark:border-cyan-400 shadow-sm dark:shadow-[0_0_20px_rgba(56,189,248,0.25)]'
                        : 'bg-[#FAF9F7] dark:bg-[#131842] border-[#E4E1DA] dark:border-purple-500/30 hover:border-[#7C3AED]/50 dark:hover:border-purple-400/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {sec}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold">
                        {count} Eligible
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSectionFilter(sec);
                        handleGroupDownloadBySection(sec);
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isDownloadingThis
                        ? `Building PDF (${batchProgress?.current}/${batchProgress?.total})...`
                        : `Download ${sec} PDF (${count})`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Complete Section A to Section L Selector Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs flex-wrap gap-2">
            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#0E7490] dark:text-cyan-400" />
              Filter Eligible Students by Section (A – L):
            </span>
            <button
              type="button"
              onClick={() => setSelectedSectionFilter('ALL')}
              className={`px-3 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                selectedSectionFilter === 'ALL'
                  ? 'bg-[#0E7490] dark:bg-cyan-500 text-white dark:text-slate-950 border-[#0E7490] dark:border-cyan-400'
                  : 'bg-[#F3F1EC] dark:bg-[#141946] text-slate-700 dark:text-slate-300 border-[#E4E1DA] dark:border-purple-500/35 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Show All Sections ({passedCertificatesWithSection.length} Eligible)
            </button>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
            {ALL_SECTIONS_A_TO_Z.map((sec) => {
              const shortLabel = sec.replace('Section ', 'Sec ');
              const count = sectionCounts[sec] || 0;
              const active = selectedSectionFilter === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSelectedSectionFilter(sec)}
                  className={`py-2 px-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                    active
                      ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white border-[#7C3AED] dark:border-cyan-300 shadow-sm dark:shadow-[0_0_14px_rgba(124,58,237,0.5)]'
                      : count > 0
                      ? 'bg-emerald-50 dark:bg-[#161C4F] text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/40 hover:border-emerald-400'
                      : 'bg-[#FAF9F7] dark:bg-[#11153A] text-slate-500 dark:text-slate-400 border-[#E4E1DA] dark:border-purple-500/20 hover:bg-[#F3F1EC] dark:hover:bg-[#161B4A] hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="text-[11px] font-extrabold">{shortLabel}</span>
                  <span
                    className={`text-[10px] font-mono ${
                      active
                        ? 'text-violet-100 dark:text-cyan-200 font-bold'
                        : count > 0
                        ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {count} cert
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Eligible Students Certificate Table for Selected Section */}
        <div className="bg-[#FAF9F7] dark:bg-[#0B0E29] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30 overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F3F1EC] dark:bg-[#121742] border-b border-[#E4E1DA] dark:border-purple-500/25 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {selectedSectionFilter === 'ALL'
                  ? 'All Sections (A – L) — Eligible Student Certificates'
                  : `${selectedSectionFilter} — Eligible Student Certificates`}
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold">
                {displayedSectionCertificates.length} Eligible
              </span>
            </div>

            {displayedSectionCertificates.length > 0 && (
              <button
                type="button"
                disabled={Boolean(batchProgress)}
                onClick={() =>
                  handleGroupDownloadBySection(selectedSectionFilter)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {selectedSectionFilter === 'ALL'
                  ? `Download All (${displayedSectionCertificates.length}) in 1 PDF`
                  : `Download All ${selectedSectionFilter} (${displayedSectionCertificates.length}) in 1 PDF`}
              </button>
            )}
          </div>

          {displayedSectionCertificates.length > 0 ? (
            <div className="overflow-x-auto bg-white dark:bg-transparent">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E1DA] dark:border-purple-500/20 text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase bg-[#F3F1EC]/70 dark:bg-[#0E1235]">
                    <th className="py-3.5 px-4">Certificate No.</th>
                    <th className="py-3.5 px-4">Passed Student</th>
                    <th className="py-3.5 px-4">Reg ID</th>
                    <th className="py-3.5 px-4">Section</th>
                    <th className="py-3.5 px-4">Examination</th>
                    <th className="py-3.5 px-4">Verified Score</th>
                    <th className="py-3.5 px-4">Merit Grade</th>
                    <th className="py-3.5 px-4 text-right">Certificate Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E1DA]/80 dark:divide-purple-500/15">
                  {displayedSectionCertificates.map(({ cert, section }) => (
                    <tr
                      key={cert.id}
                      className="hover:bg-violet-50/40 dark:hover:bg-purple-500/10 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-[#0E7490] dark:text-cyan-300">
                        {cert.certificateNumber}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                        {cert.studentName}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                        {cert.studentRegId}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-md bg-violet-50 dark:bg-purple-500/20 border border-violet-200 dark:border-purple-400/40 text-violet-700 dark:text-purple-200 font-bold text-[11px]">
                          {section}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-200 font-semibold">
                        {cert.examTitle}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {cert.score} / {cert.maxScore} ({cert.percentage}%)
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-300 font-bold text-[11px]">
                          {cert.grade}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await downloadCertificateRecord(
                                currentTemplateConfig,
                                cert,
                                section,
                                'png',
                                leftCrestUrl
                              );
                              toastSuccess(
                                'Certificate Exported',
                                `Downloaded PNG certificate for ${cert.studentName} (${section}).`
                              );
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PNG
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              await downloadCertificateRecord(
                                currentTemplateConfig,
                                cert,
                                section,
                                'pdf',
                                leftCrestUrl
                              );
                              toastSuccess(
                                'Certificate Exported',
                                `Downloaded PDF certificate for ${cert.studentName} (${section}).`
                              );
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                          >
                            <FolderDown className="w-3.5 h-3.5" />
                            PDF
                          </button>

                          {pendingDeleteCertId === cert.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const ok = examStore.deleteCertificate(
                                    cert.id,
                                    cert.attemptId
                                  );
                                  setPendingDeleteCertId(null);
                                  if (ok) {
                                    toastSuccess(
                                      'Certificate Deleted',
                                      `Removed ${cert.certificateNumber} for ${cert.studentName}.`
                                    );
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteCertId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Delete certificate ${cert.certificateNumber}`}
                              onClick={() => setPendingDeleteCertId(cert.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-8 text-center space-y-2 bg-white dark:bg-transparent">
              <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                No Eligible Student Certificates in{' '}
                {selectedSectionFilter === 'ALL'
                  ? 'Any Section'
                  : selectedSectionFilter}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Certificates are automatically issued for eligible students
                (passing candidates, or all submitted candidates on participation
                exams). Switch to a highlighted section above or select
                &ldquo;Show All Sections&rdquo; to view other sections.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* QR Code Verification Payload Modal */}
      {showQrDetailsModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0E1132] rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 dark:border-purple-500/35 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-purple-500/25">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-xl text-white flex items-center justify-center"
                  style={{ backgroundColor: qrThemeColor }}
                >
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Scannable QR Code Verification Payload
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-300">
                    Scan with any smartphone camera to verify student &amp;
                    credential details
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close QR modal"
                onClick={() => setShowQrDetailsModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-[#141946] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={`flex flex-col sm:flex-row items-center gap-5 rounded-2xl p-4 border ${previewPalette.sealBox}`}>
              {previewQrDataUrl && (
                <img
                  src={previewQrDataUrl}
                  alt="Scannable QR Code"
                  className={`w-36 h-36 rounded-xl border-2 ${previewPalette.qrBorder} bg-white neu-keep-white p-1.5 shrink-0 shadow-xs [image-rendering:pixelated]`}
                />
              )}
              <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-white text-[10px] font-extrabold uppercase tracking-wider"
                  style={{ backgroundColor: qrThemeColor }}
                >
                  <CheckCircle2 className="w-3 h-3" /> Verified Official QR
                </div>
                <div className="font-bold text-slate-900 dark:text-white">
                  Student: {previewSample.studentName} ({previewSample.studentRegId})
                </div>
                <div>Section: {previewSample.section}</div>
                <div>Exam: {previewSample.examTitle}</div>
                <div className="font-mono font-bold">
                  Score: {previewSample.scoreText} • {previewSample.grade}
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-300">
                  Serial: {previewSample.certificateNumber} • Issued:{' '}
                  {previewSample.issuedAt}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Exact Text Shown When QR Code is Scanned:
              </div>
              <pre className="bg-slate-900 text-emerald-300 font-mono text-[11px] p-4 rounded-2xl overflow-x-auto leading-relaxed whitespace-pre-wrap">
                {buildCertificateQrText(previewSample)}
              </pre>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowQrDetailsModal(false)}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Floating Certificate Customization Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0E1132] rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-purple-500/35">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-purple-500/25">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  Customize Official Certificate Details &amp; Emblems
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                  Edit every text line, citation paragraph, 3 signatories, emblem URLs, and optional extras.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowEditModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-[#141946] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                handleSaveAndPublishTemplate(e);
                setShowEditModal(false);
              }}
              className="mt-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Institution Name
                  </label>
                  <input
                    type="text"
                    value={institutionName}
                    onChange={(e) => setInstitutionName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Autonomous Subtitle Line
                  </label>
                  <input
                    type="text"
                    value={autonomousLine}
                    onChange={(e) => setAutonomousLine(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Department Line
                  </label>
                  <input
                    type="text"
                    value={departmentLine}
                    onChange={(e) => setDepartmentLine(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Association / Partner Line
                  </label>
                  <input
                    type="text"
                    value={associationLine}
                    onChange={(e) => setAssociationLine(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Main Title
                  </label>
                  <input
                    type="text"
                    value={certificateTitle}
                    onChange={(e) => setCertificateTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Sub-Title
                  </label>
                  <input
                    type="text"
                    value={certificateSubtitle}
                    onChange={(e) => setCertificateSubtitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Presentation Line
                  </label>
                  <input
                    type="text"
                    value={presentationLine}
                    onChange={(e) => setPresentationLine(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Bottom Footer Note
                  </label>
                  <input
                    type="text"
                    value={footerNote}
                    onChange={(e) => setFooterNote(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Citation Paragraph (supports *bold*, _italic_, {'{{examTitle}}'}, {'{{date}}'})
                </label>
                <textarea
                  rows={4}
                  value={bodyTextTemplate}
                  onChange={(e) => setBodyTextTemplate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Left Crest URL
                  </label>
                  <input
                    type="text"
                    value={leftCrestUrl}
                    onChange={(e) => setLeftCrestUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Right Badge URL
                  </label>
                  <input
                    type="text"
                    value={rightBadgeUrl}
                    onChange={(e) => setRightBadgeUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Partner Logos URL
                  </label>
                  <input
                    type="text"
                    value={partnerLogosUrl}
                    onChange={(e) => setPartnerLogosUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Left Signatory
                  </label>
                  <input
                    type="text"
                    value={signatoryLeftName}
                    onChange={(e) => setSignatoryLeftName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                  />
                  <input
                    type="text"
                    value={signatoryLeftTitle}
                    onChange={(e) => setSignatoryLeftTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Center Signatory
                  </label>
                  <input
                    type="text"
                    value={signatoryCenterName}
                    onChange={(e) => setSignatoryCenterName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                  />
                  <input
                    type="text"
                    value={signatoryCenterTitle}
                    onChange={(e) => setSignatoryCenterTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Right Signatory
                  </label>
                  <input
                    type="text"
                    value={signatoryRightName}
                    onChange={(e) => setSignatoryRightName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold mb-1.5"
                  />
                  <input
                    type="text"
                    value={signatoryRightTitle}
                    onChange={(e) => setSignatoryRightTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#141946] border border-slate-200 dark:border-purple-500/35 space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Crests, Watermark &amp; Optional Verification Features
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Left Crest</span>
                    <input
                      type="checkbox"
                      checked={showLeftCrest}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowLeftCrest(checked);
                        persistTemplatePatchImmediately({ showLeftCrest: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">26-Yrs Seal</span>
                    <input
                      type="checkbox"
                      checked={showRightBadge}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowRightBadge(checked);
                        persistTemplatePatchImmediately({ showRightBadge: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Partners</span>
                    <input
                      type="checkbox"
                      checked={showPartnerLogos}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowPartnerLogos(checked);
                        persistTemplatePatchImmediately({ showPartnerLogos: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Watermark</span>
                    <input
                      type="checkbox"
                      checked={showWatermark}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowWatermark(checked);
                        persistTemplatePatchImmediately({ showWatermark: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">QR Code</span>
                    <input
                      type="checkbox"
                      checked={showQrCode}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowQrCode(checked);
                        persistTemplatePatchImmediately({ showQrCode: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Serial ID</span>
                    <input
                      type="checkbox"
                      checked={showSerialId}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowSerialId(checked);
                        persistTemplatePatchImmediately({ showSerialId: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Score</span>
                    <input
                      type="checkbox"
                      checked={showScoreAndGrade}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowScoreAndGrade(checked);
                        persistTemplatePatchImmediately({ showScoreAndGrade: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-[#0E1132] border border-slate-200 dark:border-purple-500/30 cursor-pointer">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Remarks</span>
                    <input
                      type="checkbox"
                      checked={showRemarks}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setShowRemarks(checked);
                        persistTemplatePatchImmediately({ showRemarks: checked });
                      }}
                      className="w-4 h-4 rounded text-emerald-700 cursor-pointer"
                    />
                  </label>
                </div>
                {showRemarks && (
                  <input
                    type="text"
                    value={defaultRemarks}
                    onChange={(e) => {
                      hasDirtyTextRef.current = true;
                      setDefaultRemarks(e.target.value);
                    }}
                    placeholder="Optional remarks note displayed below paragraph..."
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                  />
                )}
              </div>

              {renderTypographyControls(true)}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-purple-500/25">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-purple-500/35 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold shadow-md shadow-violet-600/25 cursor-pointer"
                >
                  Save &amp; Publish Certificate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
