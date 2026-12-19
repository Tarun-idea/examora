import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Award,
  Lock,
  Download,
} from 'lucide-react';
import {
  examStore,
  isAttemptEligibleForCertificate,
  normalizeSection,
} from '../../services/examStore.ts';
import { normalizeCertificateTemplate } from '../../utils/certificateTemplateDefaults.ts';
import { OfficialCertificateSheet } from '../common/OfficialCertificateSheet.tsx';
import { downloadCertificateRecord } from '../../utils/certificateDownload.ts';
import {
  generateCertificateQrBase64,
  getCertificateQrThemeColor,
} from '../../services/qrGenerator.ts';

interface StudentResultsViewProps {
  attemptId: string;
  onBack: () => void;
}

export const StudentResultsView: React.FC<StudentResultsViewProps> = ({
  attemptId,
  onBack,
}) => {
  const state = examStore.getState();
  const attempt = state.attempts.find((a) => a.id === attemptId);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const isCertEligible = Boolean(
    attempt &&
      isAttemptEligibleForCertificate(attempt, state.exams) &&
      !examStore.isCertificateRevoked(attempt.id)
  );

  // If eligible (passed or participation exam), find certificate or ensure issuance
  const existingCertificate =
    attempt && isCertEligible
      ? state.certificates.find((c) => c.attemptId === attempt.id)
      : undefined;

  useEffect(() => {
    if (attempt && isCertEligible && !existingCertificate) {
      examStore.ensureCertificateIssued(attempt, true);
    }
  }, [attempt, isCertEligible, existingCertificate]);

  const certificate =
    existingCertificate ||
    (attempt && isCertEligible
      ? {
          id: `cert-${attempt.id}`,
          certificateNumber: `EF-2026-${attempt.subjectName.slice(0, 3).toUpperCase()}-001`,
          attemptId: attempt.id,
          examId: attempt.examId,
          examTitle: attempt.examTitle,
          subjectName: attempt.subjectName,
          studentId: attempt.studentId,
          studentName: attempt.studentName,
          studentRegId: attempt.studentRegId,
          score: attempt.totalScore,
          maxScore: attempt.maxScore,
          percentage: attempt.percentage,
          grade: !attempt.passed
            ? 'Participant'
            : attempt.percentage >= 90
            ? 'A+ (Distinction)'
            : attempt.percentage >= 80
            ? 'A (First Class)'
            : attempt.percentage >= 70
            ? 'B+ (Merit)'
            : 'B (Pass)',
          issuedAt: (
            attempt.publishedAt ||
            attempt.submittedAt ||
            attempt.startedAt ||
            new Date().toISOString()
          ).split('T')[0],
          publishedToStudent: true,
          customRemarks: !attempt.passed
            ? 'Awarded for active participation and completion of the examination.'
            : 'Awarded for passing the proctored examination with verified distinction.',
        }
      : undefined);
  const tpl = normalizeCertificateTemplate(state.certificateTemplate);

  const matchedStudent = state.students.find(
    (s) =>
      s.id === attempt?.studentId ||
      s.studentId.trim().toLowerCase() ===
        (attempt?.studentRegId || '').trim().toLowerCase()
  );
  const studentSection = `Section ${normalizeSection(
    certificate?.section || matchedStudent?.section || 'A'
  )}`;

  const cardAccent =
    tpl.accentTheme === 'blue'
      ? {
          cardBorder: 'border-blue-300 dark:border-blue-500/40',
          iconBg: 'bg-blue-600',
          labelText: 'text-blue-700 dark:text-blue-300',
        }
      : tpl.accentTheme === 'amber'
      ? {
          cardBorder: 'border-amber-300 dark:border-amber-500/40',
          iconBg: 'bg-amber-600',
          labelText: 'text-amber-700 dark:text-amber-300',
        }
      : tpl.accentTheme === 'indigo'
      ? {
          cardBorder: 'border-indigo-300 dark:border-indigo-500/40',
          iconBg: 'bg-indigo-600',
          labelText: 'text-indigo-700 dark:text-indigo-300',
        }
      : {
          cardBorder: 'border-[#B59449]/60 dark:border-[#B59449]/45',
          iconBg: 'bg-[#0D3B2E]',
          labelText: 'text-[#0D3B2E] dark:text-emerald-300',
        };

  const certQrKey = certificate
    ? [
        certificate.certificateNumber,
        certificate.studentName,
        certificate.studentRegId,
        certificate.section || studentSection,
        certificate.examTitle,
        certificate.subjectName,
        certificate.score,
        certificate.maxScore,
        certificate.percentage,
        certificate.grade,
        certificate.issuedAt,
        certificate.verifiedAt || '',
        tpl.institutionName,
      ].join('|')
    : '';

  const certQrColor = getCertificateQrThemeColor(tpl.accentTheme);

  useEffect(() => {
    if (!tpl.showQrCode) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    if (certificate) {
      generateCertificateQrBase64(
        {
          certificateNumber: certificate.certificateNumber,
          studentName: certificate.studentName,
          studentRegId: certificate.studentRegId,
          section: certificate.section || studentSection,
          examTitle: certificate.examTitle,
          subjectName: certificate.subjectName,
          scoreText: `${certificate.score} / ${certificate.maxScore} (${certificate.percentage}%)`,
          grade: certificate.grade,
          issuedAt: certificate.issuedAt,
          verifiedAt: certificate.verifiedAt || certificate.issuedAt,
          verificationStatus: 'VERIFIED & ACTIVE CREDENTIAL',
          institutionName: tpl.institutionName,
        },
        360,
        certQrColor
      ).then((url) => {
        if (active) setQrDataUrl(url);
      }).catch(() => {
        if (active) setQrDataUrl('');
      });
    }
    return () => {
      active = false;
    };
  }, [certQrKey, certQrColor, tpl.showQrCode]);

  if (!attempt) {
    return (
      <div className="max-w-4xl mx-auto bg-white dark:bg-[#0E1132] rounded-3xl p-8 border border-slate-200 dark:border-white/10 text-center space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">Attempt record not found.</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const handleDownloadCertificate = async (format: 'png' | 'pdf' = 'png') => {
    if (!certificate) return;
    setDownloadError(null);
    setDownloadNotice(null);
    try {
      await downloadCertificateRecord(
        tpl,
        certificate,
        studentSection,
        format,
        state.settings.collegeLogoUrl
      );
      setDownloadNotice(
        format === 'pdf'
          ? `Certificate ${certificate.certificateNumber} downloaded as landscape A4 PDF!`
          : `Certificate ${certificate.certificateNumber} downloaded as high-resolution PNG!`
      );
    } catch {
      setDownloadError(
        `Could not export certificate ${certificate.certificateNumber} as ${format.toUpperCase()}. Please try again.`
      );
    }
  };

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-[#131742] border border-slate-200 dark:border-white/15 text-xs font-bold text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1C215C] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Student Dashboard
        </button>

        {isCertEligible && certificate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDownloadCertificate('png')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PNG
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCertificate('pdf')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Official PDF
            </button>
          </div>
        )}
      </div>

      {downloadNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{downloadNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDownloadNotice(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {downloadError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{downloadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setDownloadError(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Score Card */}
      <div className="bg-white dark:bg-[#0E1132] rounded-3xl border border-slate-200/80 dark:border-white/10 p-6 sm:p-8 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold ${
                attempt.passed
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : isCertEligible
                  ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
              }`}
            >
              {attempt.passed ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> PASSED — CERTIFICATE ATTACHED
                </>
              ) : isCertEligible ? (
                <>
                  <Award className="w-3.5 h-3.5" /> PARTICIPATION CERTIFICATE ATTACHED
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5" /> DID NOT PASS
                </>
              )}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Attempt ID: {attempt.id}
            </span>
          </div>

          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {attempt.examTitle}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-300">
            Candidate: {attempt.studentName} ({attempt.studentRegId}) ·{' '}
            {studentSection} · Published:{' '}
            {attempt.publishedAt
              ? new Date(attempt.publishedAt).toLocaleDateString()
              : 'Verified'}
          </p>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Final Score
            </div>
            <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {attempt.totalScore}{' '}
              <span className="text-lg text-slate-400 dark:text-slate-400">
                / {attempt.maxScore}
              </span>
            </div>
          </div>

          <div className="w-20 h-20 rounded-2xl bg-blue-600 text-white flex flex-col items-center justify-center font-mono">
            <span className="text-xl font-extrabold">{attempt.percentage}%</span>
            <span className="text-[10px] uppercase">Accuracy</span>
          </div>
        </div>
      </div>

      {/* Section Score Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-slate-200/80 dark:border-white/10 p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">MCQ Auto-Evaluated</div>
          <div className="text-xl font-extrabold text-blue-600 dark:text-blue-400 font-mono mt-1">
            {attempt.mcqScore} pts
          </div>
        </div>
        <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-slate-200/80 dark:border-white/10 p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Descriptive Assessment</div>
          <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 font-mono mt-1">
            {attempt.descriptiveScore} pts
          </div>
        </div>
        <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-slate-200/80 dark:border-white/10 p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Programming Test Cases</div>
          <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono mt-1">
            {attempt.codingScore} pts
          </div>
        </div>
      </div>

      {/* Evaluator Overall Remarks (if provided) */}
      {attempt.overallFeedback && (
        <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-slate-200/80 dark:border-white/10 p-5 space-y-1.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Official Evaluator Remarks
          </div>
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {attempt.overallFeedback}
          </p>
        </div>
      )}

      {/* Automatically Attached Full Certificate for Eligible Candidate */}
      {isCertEligible && certificate && (
        <div className={`bg-white dark:bg-[#0E1132] rounded-3xl border-2 ${cardAccent.cardBorder} p-6 sm:p-8 shadow-md space-y-5`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/10">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl ${cardAccent.iconBg} text-white flex items-center justify-center shrink-0`}>
                <Award className="w-5 h-5" />
              </div>
              <div>
                <div className={`text-xs font-mono font-bold ${cardAccent.labelText}`}>
                  {tpl.showSerialId
                    ? `Attached Certificate #${certificate.certificateNumber}`
                    : 'Official Certificate Attached'}
                  {tpl.showScoreAndGrade ? ` · ${certificate.grade}` : ''}
                </div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {tpl.certificateTitle} {tpl.certificateSubtitle || ''}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadCertificate('png')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCertificate('pdf')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>
          </div>

          <OfficialCertificateSheet
            template={tpl}
            payload={{
              certificateNumber: certificate.certificateNumber,
              studentName: certificate.studentName,
              studentRegId: certificate.studentRegId,
              section: studentSection,
              examTitle: certificate.examTitle,
              subjectName: certificate.subjectName,
              scoreText: `${certificate.score} / ${certificate.maxScore} (${certificate.percentage}%)`,
              grade: certificate.grade,
              issuedAt: certificate.issuedAt,
              remarks: certificate.customRemarks,
            }}
            qrDataUrl={qrDataUrl}
          />
        </div>
      )}

      {/* Confidential Question & Answer Key Protection Notice */}
      <div className="bg-slate-50 dark:bg-[#0E1132] rounded-2xl border border-slate-200/80 dark:border-white/10 p-5 flex items-start gap-3.5">
        <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-violet-600/30 text-white dark:text-violet-200 flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
            Examination Questions &amp; Answer Key Protected
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            To prevent question leakage and unfair advantage across student cohorts, individual question prompts and official correct answers are restricted to the Administrator Evaluation Station.
          </p>
        </div>
      </div>
    </div>
  );
};
