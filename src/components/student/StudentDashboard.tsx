import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Trophy,
  Award,
  Play,
  Eye,
  ShieldCheck,
  Calendar,
  BookOpen,
  Clock,
  Save,
  User,
  Phone,
  MapPin,
  GraduationCap,
  Code2,
  Globe,
  Search,
  FileText,
  Download,
  RotateCcw,
  Lock,
  AlertTriangle,
  X,
  Send,
} from 'lucide-react';
import {
  UserProfile,
  examStore,
  Exam,
  CertificateRecord,
  isAttemptEligibleForCertificate,
  normalizeSection,
  evaluateStudentExamRetakeState,
} from '../../services/examStore.ts';
import { normalizeCertificateTemplate } from '../../utils/certificateTemplateDefaults.ts';
import { OfficialCertificateSheet } from '../common/OfficialCertificateSheet.tsx';
import {
  generateCertificateQrBase64,
  getCertificateQrThemeColor,
} from '../../services/qrGenerator.ts';
import { downloadCertificateRecord } from '../../utils/certificateDownload.ts';
import { HallTicketModal } from './HallTicketModal.tsx';
import { sanitizeClientUrl } from '../../utils/csvSafe.ts';

interface StudentDashboardProps {
  currentUser: UserProfile;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onStartExam: (examId: string) => void;
  onViewResults: (attemptId: string) => void;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  currentUser,
  activeTab,
  onSelectTab,
  onStartExam,
  onViewResults,
}) => {
  const state = examStore.getState();
  const [confirmStartExam, setConfirmStartExam] = useState<Exam | null>(null);
  const [hallTicketExam, setHallTicketExam] = useState<Exam | null>(null);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(
    null
  );
  const [previewCertQr, setPreviewCertQr] = useState<string>('');
  const [retakeRequestExam, setRetakeRequestExam] = useState<Exam | null>(null);
  const [retakeReason, setRetakeReason] = useState<string>('');
  const [retakeFormError, setRetakeFormError] = useState<string | null>(null);
  const [retakeSubmitting, setRetakeSubmitting] = useState<boolean>(false);
  const [retakeNotice, setRetakeNotice] = useState<string | null>(null);
  const [profileSavedBanner, setProfileSavedBanner] = useState<string | null>(
    null
  );

  // Filters for dedicated "My Examinations" tab
  const [examSearch, setExamSearch] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [examStatusFilter, setExamStatusFilter] = useState<
    'ALL' | 'available' | 'completed'
  >('ALL');

  // Student record lookup (matches by internal ID or Student Registration ID across devices)
  const studentRecord = state.students.find(
    (s) =>
      s.id === currentUser.id ||
      (currentUser.studentId &&
        s.studentId.toLowerCase() === currentUser.studentId.toLowerCase())
  );

  // Read-Only Admin-Managed Academic Identity Fields
  const fullName = studentRecord?.name || currentUser.name || '';
  const email = studentRecord?.email || currentUser.email || '';
  const department =
    studentRecord?.department ||
    currentUser.department ||
    'Computer Science & Engineering';
  const year = studentRecord?.year || currentUser.year || 'Year 3';
  const section = normalizeSection(
    studentRecord?.section || currentUser.section || 'A'
  );

  // Editable Student Profile Form States (Server-Permitted Personal & Contact Fields)
  const [phone, setPhone] = useState<string>(
    currentUser.phone || studentRecord?.phone || ''
  );
  const [dateOfBirth, setDateOfBirth] = useState<string>(
    currentUser.dateOfBirth || studentRecord?.dateOfBirth || ''
  );
  const [gender, setGender] = useState<string>(
    currentUser.gender || studentRecord?.gender || ''
  );
  const [cgpa, setCgpa] = useState<string>(
    currentUser.cgpa || studentRecord?.cgpa || ''
  );
  const [address, setAddress] = useState<string>(
    currentUser.address || studentRecord?.address || ''
  );
  const [city, setCity] = useState<string>(
    currentUser.city || studentRecord?.city || ''
  );
  const [guardianName, setGuardianName] = useState<string>(
    currentUser.guardianName || studentRecord?.guardianName || ''
  );
  const [guardianPhone, setGuardianPhone] = useState<string>(
    currentUser.guardianPhone || studentRecord?.guardianPhone || ''
  );
  const [linkedinUrl, setLinkedinUrl] = useState<string>(
    currentUser.linkedinUrl || studentRecord?.linkedinUrl || ''
  );
  const [githubUrl, setGithubUrl] = useState<string>(
    currentUser.githubUrl || studentRecord?.githubUrl || ''
  );
  const [skills, setSkills] = useState<string>(
    currentUser.skills || studentRecord?.skills || ''
  );
  const [bio, setBio] = useState<string>(
    currentUser.bio || studentRecord?.bio || ''
  );

  // Keep profile form fields synced when switching students or after remote sync
  useEffect(() => {
    setPhone(studentRecord?.phone || currentUser.phone || '');
    setDateOfBirth(studentRecord?.dateOfBirth || currentUser.dateOfBirth || '');
    setGender(studentRecord?.gender || currentUser.gender || '');
    setCgpa(studentRecord?.cgpa || currentUser.cgpa || '');
    setAddress(studentRecord?.address || currentUser.address || '');
    setCity(studentRecord?.city || currentUser.city || '');
    setGuardianName(
      studentRecord?.guardianName || currentUser.guardianName || ''
    );
    setGuardianPhone(
      studentRecord?.guardianPhone || currentUser.guardianPhone || ''
    );
    setLinkedinUrl(studentRecord?.linkedinUrl || currentUser.linkedinUrl || '');
    setGithubUrl(studentRecord?.githubUrl || currentUser.githubUrl || '');
    setSkills(studentRecord?.skills || currentUser.skills || '');
    setBio(studentRecord?.bio || currentUser.bio || '');
  }, [currentUser.id, studentRecord?.updatedAtMs]);

  // Helper: strictly hide any Draft examination from Student Login
  const isDraftExam = (status?: string) =>
    String(status || '').trim().toLowerCase() === 'draft';

  const visibleStudentExams = state.exams.filter(
    (e) => !isDraftExam(e.status)
  );
  const visibleExamIds = new Set(visibleStudentExams.map((e) => e.id));

  // Exams assigned to this student or their section (strictly excluding Draft exams)
  const effectiveSection = normalizeSection(
    currentUser.section || studentRecord?.section || 'A'
  );
  const assignedExams = visibleStudentExams.filter(
    (e) =>
      e.assignedStudentIds.includes(currentUser.id) ||
      (studentRecord && e.assignedStudentIds.includes(studentRecord.id)) ||
      e.assignedCohorts.map(normalizeSection).includes(effectiveSection)
  );

  const myAttempts = state.attempts.filter((a) => {
    const belongsToStudent =
      a.studentId === currentUser.id ||
      (currentUser.studentId &&
        a.studentRegId?.toLowerCase() === currentUser.studentId.toLowerCase());
    if (!belongsToStudent) return false;
    const parentExam = state.exams.find((e) => e.id === a.examId);
    if (parentExam && isDraftExam(parentExam.status)) return false;
    return visibleExamIds.has(a.examId) || !parentExam;
  });
  const publishedAttempts = myAttempts.filter((a) => a.status === 'published');

  const normalizedCertTpl = normalizeCertificateTemplate(
    state.certificateTemplate
  );

  // Generate QR for preview modal only if enabled on template
  useEffect(() => {
    if (!previewCert || !normalizedCertTpl.showQrCode) {
      setPreviewCertQr('');
      return;
    }
    let active = true;
    generateCertificateQrBase64(
      {
        certificateNumber: previewCert.certificateNumber,
        studentName: previewCert.studentName,
        studentRegId: previewCert.studentRegId,
        section: previewCert.section || `Section ${section}`,
        examTitle: previewCert.examTitle,
        subjectName: previewCert.subjectName,
        scoreText: `${previewCert.score} / ${previewCert.maxScore} (${previewCert.percentage}%)`,
        grade: previewCert.grade,
        issuedAt: previewCert.issuedAt,
        verifiedAt: previewCert.verifiedAt || previewCert.issuedAt,
        institutionName: normalizedCertTpl.institutionName,
      },
      360,
      getCertificateQrThemeColor(normalizedCertTpl.accentTheme)
    ).then((url) => {
      if (active) setPreviewCertQr(url);
    }).catch(() => {
      if (active) setPreviewCertQr('');
    });
    return () => {
      active = false;
    };
  }, [previewCert, normalizedCertTpl.showQrCode, normalizedCertTpl.accentTheme, normalizedCertTpl.institutionName, section]);

  // Ensure every eligible attempt has a certificate available for this student (excluding Draft & ineligible failed attempts)
  const myCertificates = state.certificates.filter((c) => {
    const belongsToStudent =
      c.studentId === currentUser.id ||
      (currentUser.studentId &&
        c.studentRegId?.toLowerCase() === currentUser.studentId.toLowerCase());
    if (!belongsToStudent) return false;
    const parentExam = state.exams.find((e) => e.id === c.examId);
    if (parentExam && isDraftExam(parentExam.status)) return false;
    const matchingAttempt = state.attempts.find((a) => a.id === c.attemptId);
    if (
      matchingAttempt &&
      !isAttemptEligibleForCertificate(matchingAttempt, state.exams)
    ) {
      return false;
    }
    return true;
  });
  const maxViolationsLimit = Math.max(
    1,
    state.settings.maxViolationsAllowed || 3
  );

  const getRetakeSummary = (examId: string) =>
    evaluateStudentExamRetakeState(
      state.attempts,
      state.retakeRequests || [],
      currentUser.id,
      examId
    );

  const upcomingExams = assignedExams.filter((e) => {
    const summary = getRetakeSummary(e.id);
    return (
      !summary.isLocked ||
      summary.canStartApprovedRetake ||
      Boolean(summary.inProgressAttempt)
    );
  });

  const avgPercentage =
    publishedAttempts.length > 0
      ? Math.round(
          publishedAttempts.reduce((acc, a) => acc + a.percentage, 0) /
            publishedAttempts.length
        )
      : 0;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const safeLinkedin = sanitizeClientUrl(linkedinUrl);
    const safeGithub = sanitizeClientUrl(githubUrl);
    setLinkedinUrl(safeLinkedin);
    setGithubUrl(safeGithub);
    examStore.updateStudentProfile(currentUser.id, {
      phone: phone.trim(),
      dateOfBirth,
      gender,
      cgpa: cgpa.trim(),
      address: address.trim(),
      city: city.trim(),
      guardianName: guardianName.trim(),
      guardianPhone: guardianPhone.trim(),
      linkedinUrl: safeLinkedin,
      githubUrl: safeGithub,
      skills: skills.trim(),
      bio: bio.trim(),
    });
    setProfileSavedBanner(
      'Your contact details, skills, and bio have been saved!'
    );
  };

  const handleOpenRetakeModal = (exam: Exam) => {
    setRetakeRequestExam(exam);
    setRetakeReason('');
    setRetakeFormError(null);
  };

  const handleSubmitRetakeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retakeRequestExam || retakeSubmitting) return;
    const trimmed = retakeReason.trim();
    if (trimmed.length < 10) {
      setRetakeFormError(
        'Please provide a brief reason (at least 10 characters) for Administrator review.'
      );
      return;
    }
    setRetakeSubmitting(true);
    setRetakeFormError(null);
    try {
      const result = await examStore.submitRetakeRequest(
        retakeRequestExam.id,
        trimmed
      );
      if (!result.ok) {
        setRetakeFormError(
          result.error || 'Unable to submit retake request right now.'
        );
        return;
      }
      const submittedTitle = retakeRequestExam.title;
      setRetakeRequestExam(null);
      setRetakeReason('');
      setRetakeNotice(
        `Retake request submitted for "${submittedTitle}". An Administrator will review your request before unlocking a new attempt.`
      );
    } finally {
      setRetakeSubmitting(false);
    }
  };

  const renderRetakeNoticeBanner = () =>
    retakeNotice && (
      <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/30 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{retakeNotice}</span>
        </div>
        <button
          type="button"
          onClick={() => setRetakeNotice(null)}
          className="text-emerald-700 dark:text-emerald-300 hover:opacity-80 cursor-pointer shrink-0"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );

  // Pre-Exam Modal Helper
  const renderConfirmStartModal = () => {
    if (!confirmStartExam) return null;
    const summary = getRetakeSummary(confirmStartExam.id);
    const isApprovedRetake = summary.canStartApprovedRetake;
    const nextAttemptNum = summary.finishedAttempts.length + 1;

    return (
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
        <div className="bg-white dark:bg-[#101432] rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-purple-500/25 space-y-5">
          <div>
            <div className="text-xs font-bold text-blue-600 dark:text-purple-400 uppercase">
              {isApprovedRetake
                ? `Admin-Approved Retake · Attempt #${nextAttemptNum}`
                : 'Examination Instructions & Proctoring Verification'}
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
              {confirmStartExam.title}
            </h2>
          </div>

          {isApprovedRetake && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <div className="font-bold">
                One-time Retake Unlocked by Administrator
              </div>
              <p className="text-emerald-800/90 dark:text-emerald-200/85">
                Starting this examination consumes your approved retake grant. Your previous
                attempt remains preserved in your attempt history.
              </p>
              {summary.approvedRequest?.adminNote && (
                <p className="pt-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                  Admin note: {summary.approvedRequest.adminNote}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs">
            <div>
              <div className="text-slate-400">Duration</div>
              <div className="font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {confirmStartExam.durationMinutes} Minutes
              </div>
            </div>
            <div>
              <div className="text-slate-400">Total Marks</div>
              <div className="font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {confirmStartExam.totalMarks} Points
              </div>
            </div>
            <div>
              <div className="text-slate-400">Passing Marks</div>
              <div className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {confirmStartExam.passingMarks} Points
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line bg-blue-50/50 dark:bg-white/5 p-4 rounded-2xl border border-blue-100 dark:border-white/10">
            {confirmStartExam.instructions}
          </div>

          <div className="p-4 rounded-2xl bg-red-50/80 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 space-y-2 text-xs text-red-900 dark:text-red-200">
            <div className="font-extrabold uppercase tracking-wider text-red-700 dark:text-red-300">
              Strict Proctoring &amp; Key Lockdown Rules
            </div>
            <ul className="list-disc pl-4 space-y-1 font-medium">
              <li>
                <strong>No Tab Shifting or Window Switching:</strong> Switching browser tabs or losing window focus is immediately logged as a violation.
              </li>
              <li>
                <strong>Escape &amp; Shortcut Keys Blocked:</strong> Keys that escape or bypass rules (<code className="font-mono">Esc</code>, <code className="font-mono">F1–F12</code>, <code className="font-mono">Alt+Tab</code>, <code className="font-mono">Ctrl+Tab</code>, <code className="font-mono">Ctrl+C/V/X/R/U/P</code>, <code className="font-mono">Meta/Win</code>) are strictly disobeyed and flagged.
              </li>
              <li>
                <strong>{maxViolationsLimit}-Violation Automatic Termination:</strong> Reaching {maxViolationsLimit} logged proctoring violations automatically locks and submits your examination. Retakes require Administrator approval.
              </li>
            </ul>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setConfirmStartExam(null)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const id = confirmStartExam.id;
                setConfirmStartExam(null);
                try {
                  if (
                    document.fullscreenEnabled &&
                    !document.fullscreenElement
                  ) {
                    document.documentElement
                      .requestFullscreen?.()
                      .catch(() => {});
                  }
                  const nav = navigator as any;
                  if (nav.keyboard && typeof nav.keyboard.lock === 'function') {
                    nav.keyboard
                      .lock([
                        'Escape',
                        'Tab',
                        'F11',
                        'MetaLeft',
                        'MetaRight',
                        'AltLeft',
                        'AltRight',
                      ])
                      .catch(() => {});
                  }
                } catch {
                  // ignore fullscreen error in headless/iframe
                }
                onStartExam(id);
              }}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isApprovedRetake
                ? 'Accept Rules & Start Approved Retake'
                : 'Accept Rules & Launch Fullscreen Exam'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Request Retake Modal Helper
  const renderRetakeRequestModal = () => {
    if (!retakeRequestExam) return null;
    const summary = getRetakeSummary(retakeRequestExam.id);
    const latest = summary.latestFinishedAttempt;
    const wasTerminated = Boolean(
      latest?.terminatedByProctoring ||
        (latest && latest.violationCount >= maxViolationsLimit)
    );
    const trimmedLen = retakeReason.trim().length;

    return (
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
        <form
          onSubmit={handleSubmitRetakeRequest}
          className="bg-white dark:bg-[#101432] rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 dark:border-purple-500/25 space-y-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                Administrator Retake Review
              </div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                Request Exam Retake
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {retakeRequestExam.title} · {retakeRequestExam.subjectName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRetakeRequestExam(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Close retake request modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {latest && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Previous Attempt #{latest.attemptNumber || summary.finishedAttempts.length}
                </span>
                {' · '}
                {wasTerminated ? (
                  <span className="font-bold text-red-600 dark:text-red-400">
                    Terminated ({latest.violationCount} violations)
                  </span>
                ) : (
                  <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    Completed · {latest.percentage}% ({latest.passed ? 'Passed' : 'Failed'})
                  </span>
                )}
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {latest.submittedAt
                  ? new Date(latest.submittedAt).toLocaleDateString()
                  : 'Submitted'}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="retake-reason-textarea"
                className="text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                Reason for requesting a retake <span className="text-red-500">*</span>
              </label>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  trimmedLen < 10
                    ? 'text-slate-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {trimmedLen} / 600
              </span>
            </div>
            <textarea
              id="retake-reason-textarea"
              rows={4}
              maxLength={600}
              required
              value={retakeReason}
              onChange={(e) => {
                setRetakeReason(e.target.value);
                if (retakeFormError) setRetakeFormError(null);
              }}
              placeholder="Explain clearly why you need a retake (e.g., network interruption, system freeze, accidental focus loss, or medical disruption)..."
              className="w-full rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1028] px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
            />
            {retakeFormError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{retakeFormError}</span>
              </p>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Your previous attempt stays recorded in your history. Once an Administrator approves
              this request, one new attempt will be unlocked on your dashboard.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={retakeSubmitting}
              onClick={() => setRetakeRequestExam(null)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={retakeSubmitting || trimmedLen < 10}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              {retakeSubmitting ? 'Submitting...' : 'Submit Retake Request'}
            </button>
          </div>
        </form>
      </div>
    );
  };

  const renderHallTicketModal = () =>
    hallTicketExam && (
      <HallTicketModal
        exam={hallTicketExam}
        student={currentUser}
        settings={state.settings}
        onClose={() => setHallTicketExam(null)}
      />
    );

  // Shared retake-aware action controls for exam cards across student views
  const renderExamRetakeMetaAndActions = (exam: Exam) => {
    const summary = getRetakeSummary(exam.id);
    const latestFinished = summary.latestFinishedAttempt;
    const latestPublished = summary.finishedAttempts.find(
      (a) => a.status === 'published'
    );
    const wasTerminated = Boolean(
      latestFinished?.terminatedByProctoring ||
        (latestFinished && latestFinished.violationCount >= maxViolationsLimit)
    );

    const statusText = summary.inProgressAttempt
      ? 'In Progress'
      : summary.canStartApprovedRetake
      ? 'Retake Approved · Ready'
      : wasTerminated
      ? `Terminated · ${latestFinished?.violationCount || maxViolationsLimit} Violations`
      : latestPublished
      ? `Completed · ${latestPublished.percentage}% (${
          latestPublished.passed ? 'PASSED' : 'FAILED'
        })`
      : latestFinished
      ? 'Submitted · Under Review'
      : exam.status;

    const statusToneClass = summary.canStartApprovedRetake
      ? 'text-purple-700 dark:text-purple-300'
      : wasTerminated
      ? 'text-red-600 dark:text-red-400'
      : latestPublished
      ? 'text-emerald-700 dark:text-emerald-400'
      : latestFinished
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-600 dark:text-slate-300';

    const noteBanner = summary.canStartApprovedRetake ? (
      <div className="mt-3 px-3 py-2 rounded-xl bg-purple-50 dark:bg-purple-500/12 border border-purple-200/80 dark:border-purple-500/30 text-[11px] text-purple-900 dark:text-purple-200">
        <span className="font-bold">Admin approved a one-time retake.</span>
        {summary.approvedRequest?.adminNote
          ? ` Note: ${summary.approvedRequest.adminNote}`
          : ' Previous attempt stays saved in your history.'}
      </div>
    ) : summary.pendingRequest ? (
      <div className="mt-3 px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200">
        <span className="font-bold">Retake request pending Admin review</span>
        {' · '}
        Submitted {new Date(summary.pendingRequest.requestedAt).toLocaleDateString()}
      </div>
    ) : summary.latestRejectedRequest && summary.isLocked ? (
      <div className="mt-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="font-bold text-red-600 dark:text-red-400">
          Previous retake request declined
        </span>
        {summary.latestRejectedRequest.adminNote
          ? ` · ${summary.latestRejectedRequest.adminNote}`
          : ' · You may submit an updated request if needed.'}
      </div>
    ) : null;

    const actionButtons = (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setHallTicketExam(exam)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Hall Ticket
        </button>

        {latestPublished && (
          <button
            type="button"
            onClick={() => onViewResults(latestPublished.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            View Result
          </button>
        )}

        {summary.inProgressAttempt ? (
          <button
            type="button"
            onClick={() => setConfirmStartExam(exam)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-sm transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            Resume Exam
          </button>
        ) : summary.canStartFresh ? (
          <button
            type="button"
            onClick={() => setConfirmStartExam(exam)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-sm transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            Start Examination
          </button>
        ) : summary.canStartApprovedRetake ? (
          <button
            type="button"
            onClick={() => setConfirmStartExam(exam)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-sm transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            Start Approved Retake
          </button>
        ) : summary.pendingRequest ? (
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold whitespace-nowrap shrink-0">
            <Clock className="w-3.5 h-3.5" />
            Retake Requested
          </span>
        ) : summary.canRequestRetake ? (
          <button
            type="button"
            onClick={() => handleOpenRetakeModal(exam)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-purple-400/35 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-slate-800 dark:text-slate-100 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Request Retake
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 text-xs font-semibold whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5" />
            Retake Locked
          </span>
        )}
      </div>
    );

    return { summary, statusText, statusToneClass, noteBanner, actionButtons };
  };

  // 1. DEDICATED "MY EXAMINATIONS" PAGE ('student-exams')
  if (activeTab === 'student-exams') {
    const subjectsList = Array.from(
      new Set(assignedExams.map((e) => e.subjectName))
    );

    const filteredMyExams = assignedExams.filter((ex) => {
      const matchesSub =
        subjectFilter === 'ALL' || ex.subjectName === subjectFilter;
      const q = examSearch.trim().toLowerCase();
      const matchesQuery =
        !q ||
        ex.title.toLowerCase().includes(q) ||
        ex.subjectName.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q);
      const isCompleted = myAttempts.some(
        (a) =>
          a.examId === ex.id &&
          (a.status === 'published' ||
            a.status === 'submitted' ||
            a.status === 'evaluated')
      );
      const matchesStatus =
        examStatusFilter === 'ALL'
          ? true
          : examStatusFilter === 'completed'
          ? Boolean(isCompleted)
          : !isCompleted;
      return matchesSub && matchesQuery && matchesStatus;
    });

    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <FileText className="w-6 h-6 text-blue-600" />
              <h1 className="text-2xl font-extrabold text-slate-900">
                My Assigned Examinations
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              All examinations assigned to {currentUser.name} (Section{' '}
              {effectiveSection}). Questions are randomized independently per
              candidate.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExamStatusFilter('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                examStatusFilter === 'ALL'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              All Exams ({assignedExams.length})
            </button>
            <button
              type="button"
              onClick={() => setExamStatusFilter('available')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                examStatusFilter === 'available'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Ready to Start
            </button>
            <button
              type="button"
              onClick={() => setExamStatusFilter('completed')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                examStatusFilter === 'completed'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Completed
            </button>
          </div>
        </div>

        {/* Search & Subject Filter Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={examSearch}
              onChange={(e) => setExamSearch(e.target.value)}
              placeholder="Search examination title or subject..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <label
              htmlFor="stu-exam-subject-filter"
              className="text-xs font-bold text-slate-600"
            >
              Subject:
            </label>
            <select
              id="stu-exam-subject-filter"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800"
            >
              <option value="ALL">All Subjects</option>
              {subjectsList.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
        </div>

        {renderRetakeNoticeBanner()}

        {/* Examinations Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredMyExams.map((exam) => {
            const { statusText, statusToneClass, noteBanner, actionButtons } =
              renderExamRetakeMetaAndActions(exam);
            const examQuestions = state.questions.filter(
              (q) => q.examId === exam.id
            );
            const mcqCount = examQuestions.filter(
              (q) => q.type === 'mcq'
            ).length;
            const descCount = examQuestions.filter(
              (q) => q.type === 'descriptive'
            ).length;
            const codeCount = examQuestions.filter(
              (q) => q.type === 'programming'
            ).length;

            const compositionParts = [
              `${examQuestions.length} Questions`,
              mcqCount > 0 ? `${mcqCount} MCQ` : null,
              descCount > 0 ? `${descCount} Descriptive` : null,
              codeCount > 0 ? `${codeCount} Coding` : null,
            ].filter(Boolean);

            return (
              <div
                key={exam.id}
                className="bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-6 shadow-xs flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-blue-700 dark:text-purple-300">
                      {exam.subjectName}
                    </span>
                    <span className={`font-bold tabular-nums ${statusToneClass}`}>
                      {statusText}
                    </span>
                  </div>

                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white mt-2">
                    {exam.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {exam.description}
                  </p>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-400">Date &amp; Start</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.scheduledDate} · {exam.startTime}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Duration</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.durationMinutes} mins
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Marks &amp; Pass</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.totalMarks} pts (Pass: {exam.passingMarks})
                      </div>
                    </div>
                  </div>

                  {/* Clean unboxed question composition */}
                  <div className="mt-3 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {compositionParts.join(' · ')}
                  </div>

                  {noteBanner}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/10">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Proctored Lockdown</span>
                  </div>

                  {actionButtons}
                </div>
              </div>
            );
          })}
          {filteredMyExams.length === 0 && (
            <div className="md:col-span-2 bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-10 text-center text-slate-500 text-sm">
              No assigned examinations match your current filter.
            </div>
          )}
        </div>

        {renderConfirmStartModal()}
        {renderRetakeRequestModal()}
        {renderHallTicketModal()}
      </div>
    );
  }

  // 2. STUDENT PROFILE TAB (Rich Editable Student Form)
  if (activeTab === 'student-profile') {
    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white text-3xl font-extrabold flex items-center justify-center shadow-md shrink-0">
              {(fullName || currentUser.name).charAt(0)}
            </div>
            <div>
              <div className="text-xs font-mono font-bold text-blue-600">
                {currentUser.studentId || 'STU-2026-001'} ·{' '}
                {state.settings.institutionName}
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900">
                {fullName || currentUser.name}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {department} · {year} ({section}) · CGPA: {cgpa}
              </p>
            </div>
          </div>

          <span className="px-4 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
            Verified Student Candidate
          </span>
        </div>

        {profileSavedBanner && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{profileSavedBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setProfileSavedBanner(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <form
          onSubmit={handleSaveProfile}
          className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-8"
        >
          {/* Personal & Contact Information */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <User className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                1. Personal &amp; Contact Details
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="stu-full-name"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Full Legal Name (Admin Managed)
                </label>
                <input
                  id="stu-full-name"
                  type="text"
                  disabled
                  value={fullName}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-reg-id"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Registration / Roll Number (Admin Managed)
                </label>
                <input
                  id="stu-reg-id"
                  type="text"
                  disabled
                  value={currentUser.studentId || 'STU-2026-001'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-email"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Institutional Email Address (Admin Managed)
                </label>
                <input
                  id="stu-email"
                  type="email"
                  disabled
                  value={email}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-phone"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Mobile Phone Number
                </label>
                <input
                  id="stu-phone"
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 (555) 000-0000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-dob"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Date of Birth
                </label>
                <input
                  id="stu-dob"
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-gender"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Gender
                </label>
                <select
                  id="stu-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                >
                  <option value="">Select Gender</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Non-Binary">Non-Binary</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
            </div>
          </div>

          {/* Academic Details */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <GraduationCap className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                2. Academic &amp; Enrollment Information
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="stu-department"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Academic Department / Major (Admin Managed)
                </label>
                <input
                  id="stu-department"
                  type="text"
                  disabled
                  value={department}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-year"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Current Study Year (Admin Managed)
                </label>
                <input
                  id="stu-year"
                  type="text"
                  disabled
                  value={year}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-cgpa"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Current CGPA (4.0 Scale)
                </label>
                <input
                  id="stu-cgpa"
                  type="text"
                  value={cgpa}
                  onChange={(e) => setCgpa(e.target.value)}
                  placeholder="3.88"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-section"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Assigned Section (Admin Managed)
                </label>
                <input
                  id="stu-section"
                  type="text"
                  disabled
                  value={`Section ${section}`}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-500 cursor-not-allowed"
                />
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="stu-skills"
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1"
                >
                  <Code2 className="w-3.5 h-3.5 text-blue-600" />
                  Technical Skills &amp; Core Competencies
                </label>
                <input
                  id="stu-skills"
                  type="text"
                  value={skills}
                  onChange={(e) => setSkills(e.target.value)}
                  placeholder="TypeScript, Python, SQL, Machine Learning..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          {/* Address, Guardian & Portfolio Links */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <MapPin className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                3. Residential Address, Emergency Guardian &amp; Portfolio
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="stu-address"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Residential Street Address
                </label>
                <input
                  id="stu-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-city"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  City / State / Postal Code
                </label>
                <input
                  id="stu-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-guardian-name"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Parent / Emergency Guardian Name
                </label>
                <input
                  id="stu-guardian-name"
                  type="text"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-guardian-phone"
                  className="flex items-center gap-1 text-xs font-bold text-slate-700 mb-1"
                >
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  Guardian Emergency Phone
                </label>
                <input
                  id="stu-guardian-phone"
                  type="text"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-linkedin"
                  className="flex items-center gap-1 text-xs font-bold text-slate-700 mb-1"
                >
                  <Globe className="w-3.5 h-3.5 text-blue-600" />
                  LinkedIn Profile URL
                </label>
                <input
                  id="stu-linkedin"
                  type="text"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-github"
                  className="flex items-center gap-1 text-xs font-bold text-slate-700 mb-1"
                >
                  <Globe className="w-3.5 h-3.5 text-slate-700" />
                  GitHub / Coding Portfolio URL
                </label>
                <input
                  id="stu-github"
                  type="text"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="stu-bio"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Academic Bio &amp; Career Objective
                </label>
                <textarea
                  id="stu-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Save Student Profile Details
            </button>
          </div>
        </form>
      </div>
    );
  }

  // 3. STUDENT CERTIFICATES TAB
  if (activeTab === 'student-certificates') {
    const resolvedStudentSection = `Section ${section}`;
    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            My Certificates
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300 mt-1">
            Official certificates automatically issued upon qualifying or participating in an examination.
          </p>
        </div>

        {myCertificates.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {myCertificates.map((cert) => {
              const certSection = cert.section
                ? `Section ${normalizeSection(cert.section)}`
                : resolvedStudentSection;
              return (
                <div
                  key={cert.id}
                  className="bg-white dark:bg-[#0E1132] rounded-3xl border-2 border-blue-200 dark:border-purple-500/35 p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {normalizedCertTpl.showSerialId && (
                        <span className="text-xs font-mono font-bold text-blue-600 dark:text-cyan-300">
                          {cert.certificateNumber}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-violet-50 dark:bg-purple-500/20 border border-violet-200 dark:border-purple-400/35 text-[11px] font-bold text-violet-700 dark:text-purple-200">
                        {certSection}
                      </span>
                    </div>
                    {normalizedCertTpl.showScoreAndGrade && (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/20 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        {cert.grade}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase text-slate-400 dark:text-slate-400">
                      {normalizedCertTpl.institutionName ||
                        state.settings.institutionName}
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {cert.examTitle}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                      Candidate: <strong>{cert.studentName}</strong>
                      {normalizedCertTpl.showScoreAndGrade
                        ? ` · Score: ${cert.score} / ${cert.maxScore} (${cert.percentage}%)`
                        : ''}
                      {' · '}Issued {cert.issuedAt}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        downloadCertificateRecord(
                          normalizedCertTpl,
                          cert,
                          certSection,
                          'png',
                          state.settings.collegeLogoUrl
                        )
                      }
                      className="w-full py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PNG
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCertificateRecord(
                          normalizedCertTpl,
                          cert,
                          certSection,
                          'pdf',
                          state.settings.collegeLogoUrl
                        )
                      }
                      className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Sheet
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white dark:bg-[#0E1132] rounded-3xl border border-slate-200/80 dark:border-purple-500/30 p-12 text-center text-slate-500 dark:text-slate-300 text-sm">
            No published certificates yet. Complete an examination to receive your certificate automatically when eligible!
          </div>
        )}

        {previewCert && (
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 z-50">
            <div className="bg-white dark:bg-[#0E1132] rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-7 shadow-2xl border border-slate-200 dark:border-purple-500/35 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {normalizedCertTpl.certificateTitle}{' '}
                  {normalizedCertTpl.certificateSubtitle || ''}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadCertificateRecord(
                        normalizedCertTpl,
                        previewCert,
                        previewCert.section || resolvedStudentSection,
                        'png',
                        state.settings.collegeLogoUrl
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCertificateRecord(
                        normalizedCertTpl,
                        previewCert,
                        previewCert.section || resolvedStudentSection,
                        'pdf',
                        state.settings.collegeLogoUrl
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    aria-label="Close certificate preview"
                    onClick={() => setPreviewCert(null)}
                    className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <OfficialCertificateSheet
                template={normalizedCertTpl}
                payload={{
                  certificateNumber: previewCert.certificateNumber,
                  studentName: previewCert.studentName,
                  studentRegId: previewCert.studentRegId,
                  section: previewCert.section || resolvedStudentSection,
                  examTitle: previewCert.examTitle,
                  subjectName: previewCert.subjectName,
                  scoreText: `${previewCert.score} / ${previewCert.maxScore} (${previewCert.percentage}%)`,
                  grade: previewCert.grade,
                  issuedAt: previewCert.issuedAt,
                  remarks: previewCert.customRemarks,
                }}
                qrDataUrl={previewCertQr}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // 4. UPCOMING EXAMS TAB
  if (activeTab === 'student-upcoming') {
    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div>
          <div className="flex items-center gap-2.5">
            <Calendar className="w-6 h-6 text-blue-600" />
            <h1 className="text-2xl font-extrabold text-slate-900">
              Upcoming &amp; Scheduled Examinations
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Examinations scheduled for your cohort ({currentUser.section}) that
            are open or upcoming.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {upcomingExams.map((exam) => {
            const { statusText, statusToneClass, noteBanner, actionButtons } =
              renderExamRetakeMetaAndActions(exam);
            const qCount = state.questions.filter(
              (q) => q.examId === exam.id
            ).length;
            return (
              <div
                key={exam.id}
                className="bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-6 shadow-xs flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-blue-600 dark:text-purple-300">
                      {exam.subjectName}
                    </span>
                    <span className={`font-bold tabular-nums ${statusToneClass}`}>
                      {statusText}
                    </span>
                  </div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                    {exam.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                    {exam.description}
                  </p>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-400">Date &amp; Window</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.scheduledDate} · {exam.startTime}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Duration</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.durationMinutes} mins
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Marks</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.totalMarks} pts ({qCount} Qs)
                      </div>
                    </div>
                  </div>
                  {noteBanner}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/10">
                  <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-purple-400" />
                    Starts: {exam.startTime} ({exam.durationMinutes} mins)
                  </span>
                  {actionButtons}
                </div>
              </div>
            );
          })}
          {upcomingExams.length === 0 && (
            <div className="md:col-span-2 bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-10 text-center text-slate-500 text-sm">
              You have completed all currently scheduled examinations for Section {effectiveSection}.
            </div>
          )}
        </div>
        {renderConfirmStartModal()}
        {renderRetakeRequestModal()}
        {renderHallTicketModal()}
      </div>
    );
  }

  // 5. EXAM HISTORY TAB
  if (activeTab === 'student-history') {
    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Examination Attempt History
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Complete audit log of all your submitted and in-progress examination
            attempts.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/60">
                  <th className="py-3.5 px-5">Examination</th>
                  <th className="py-3.5 px-5">Subject</th>
                  <th className="py-3.5 px-5">Submitted At</th>
                  <th className="py-3.5 px-5">Score</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {myAttempts.map((att) => {
                  const wasTerminated = Boolean(
                    att.terminatedByProctoring ||
                      (att.status !== 'in-progress' &&
                        att.violationCount >= maxViolationsLimit)
                  );
                  return (
                    <tr key={att.id} className="hover:bg-slate-50/80 dark:hover:bg-white/5">
                      <td className="py-4 px-5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {att.examTitle}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          Attempt #{att.attemptNumber || 1}
                          {att.retakeRequestId ? ' · Approved Retake' : ''}
                        </div>
                      </td>
                      <td className="py-4 px-5 text-slate-600 dark:text-slate-300">
                        {att.subjectName}
                      </td>
                      <td className="py-4 px-5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {att.submittedAt
                          ? new Date(att.submittedAt).toLocaleString()
                          : 'In Progress'}
                      </td>
                      <td className="py-4 px-5 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {att.totalScore} / {att.maxScore} ({att.percentage}%)
                      </td>
                      <td className="py-4 px-5">
                        <span
                          className={`text-[11px] font-bold ${
                            wasTerminated
                              ? 'text-red-600 dark:text-red-400'
                              : att.status === 'published'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : att.status === 'in-progress'
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {wasTerminated
                            ? `Terminated (${att.violationCount} violations)`
                            : att.status === 'published'
                            ? 'Published'
                            : att.status === 'in-progress'
                            ? 'In Progress'
                            : 'Submitted (Under Review)'}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right">
                        {att.status === 'published' ? (
                          <button
                            type="button"
                            onClick={() => onViewResults(att.id)}
                            className="text-xs font-bold text-blue-600 dark:text-purple-400 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            View Report →
                          </button>
                        ) : att.status === 'in-progress' ? (
                          <button
                            type="button"
                            onClick={() => onStartExam(att.examId)}
                            className="text-xs font-bold text-blue-600 dark:text-purple-400 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Resume Exam →
                          </button>
                        ) : (
                          <span className="text-slate-400">Pending Release</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {myAttempts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No examination attempts recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 6. PUBLISHED RESULTS TAB
  if (activeTab === 'student-results') {
    return (
      <div className="max-w-[1480px] w-full mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Published Examination Results
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Inspect question-by-question grading rubrics and download your
            automatically attached achievement certificates for passed exams.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {publishedAttempts.map((att) => {
            return (
              <div
                key={att.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-600">
                    {att.subjectName}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      att.passed
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {att.passed ? 'PASSED' : 'FAILED'} · {att.percentage}%
                  </span>
                </div>

                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {att.examTitle}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Total Score:{' '}
                    <strong className="text-slate-900">
                      {att.totalScore} / {att.maxScore}
                    </strong>{' '}
                    (MCQ: {att.mcqScore}, Descriptive: {att.descriptiveScore},
                    Coding: {att.codingScore})
                  </p>
                </div>

                {isAttemptEligibleForCertificate(att, state.exams) && (
                  <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-center gap-2 text-xs font-bold text-emerald-800">
                    <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      {att.passed
                        ? 'Official Certificate Automatically Attached to Result'
                        : 'Certificate of Participation Automatically Attached to Result'}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onViewResults(att.id)}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Open Full Evaluation &amp; Attached Certificate
                </button>
              </div>
            );
          })}
          {publishedAttempts.length === 0 && (
            <div className="md:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-slate-500 text-sm">
              No published examination results yet. Complete an examination to view your detailed score breakdown and certificate.
            </div>
          )}
        </div>
      </div>
    );
  }

  // DEFAULT: STUDENT DASHBOARD ('student-dashboard')
  const assignedExamIdSet = new Set(assignedExams.map((e) => e.id));
  const attemptedAssignedExamCount = new Set(
    myAttempts
      .filter((a) => assignedExamIdSet.has(a.examId))
      .map((a) => a.examId)
  ).size;
  const studentProgressPct =
    assignedExams.length > 0
      ? Math.min(
          100,
          Math.round((attemptedAssignedExamCount / assignedExams.length) * 100)
        )
      : 0;
  const studentCertRatePct =
    myAttempts.length > 0
      ? Math.min(
          100,
          Math.round((myCertificates.length / myAttempts.length) * 100)
        )
      : 0;

  return (
    <div className="space-y-6 max-w-[1440px] w-full mx-auto">
      {/* Student Workspace Header */}
      <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-4 pb-2 border-b border-[#E4E1DA] dark:border-slate-800/80">
        <div>
          <div className="text-xs font-mono text-violet-700 dark:text-sky-400 font-semibold">
            {currentUser.studentId || 'STU-2026-001'} · Section{' '}
            {effectiveSection} ·{' '}
            {currentUser.department || 'Computer Science'}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
            Welcome back, {currentUser.name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review assigned examinations, download Hall Tickets, and inspect published results.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('student-profile')}
            className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#162032] dark:hover:bg-[#1E293B] border border-[#E4E1DA] dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Edit Profile
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('student-results')}
            className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            View My Results
          </button>
        </div>
      </div>

      {/* 4 Crisp Student Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#111827] p-5 border border-[#E4E1DA] dark:border-slate-800 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Attempts
            </span>
            <Play className="w-4 h-4 text-violet-600 dark:text-sky-400" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-2.5">
            {myAttempts.length}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1.5 font-mono">
            {assignedExams.length} exam{assignedExams.length === 1 ? '' : 's'} assigned
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#111827] p-5 border border-[#E4E1DA] dark:border-slate-800 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Assigned Cohort
            </span>
            <Trophy className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-2.5">
            {assignedExams.length}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1.5 font-mono">
            Section {effectiveSection} schedule
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#111827] p-5 border border-[#E4E1DA] dark:border-slate-800 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Certificates Earned
            </span>
            <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-2.5">
            {myCertificates.length}
          </div>
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1.5">
            Verified merit records
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#111827] p-5 border border-[#E4E1DA] dark:border-slate-800 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Average Accuracy
            </span>
            <CheckCircle2 className="w-4 h-4 text-violet-600 dark:text-sky-400" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-2.5">
            {avgPercentage}%
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1.5">
            Across published results
          </div>
        </div>
      </div>

      {/* Middle Row: Progress Summary + Next Examination Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#111827] border border-[#E4E1DA] dark:border-slate-800 p-6 shadow-xs dark:shadow-none">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-5">
            Academic Progress Summary
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-4 flex flex-col items-center justify-center text-center">
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    stroke="rgba(148, 163, 184, 0.25)"
                    strokeWidth="9"
                    fill="none"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    stroke="#7C3AED"
                    strokeWidth="9"
                    strokeDasharray="314"
                    strokeDashoffset={314 - (314 * studentProgressPct) / 100}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <span className="absolute text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
                  {studentProgressPct}%
                </span>
              </div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-2">
                Completion Rate
              </div>
            </div>

            <div className="md:col-span-8 space-y-3.5">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  <span>
                    Examinations Attempted ({attemptedAssignedExamCount}/{assignedExams.length})
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {studentProgressPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#EFECE6] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-violet-600 dark:bg-sky-500 transition-all"
                    style={{ width: `${studentProgressPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  <span>Published Results Accuracy</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {avgPercentage}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#EFECE6] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${avgPercentage}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  <span>
                    Merit Certificates Earned ({myCertificates.length})
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {studentCertRatePct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#EFECE6] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{ width: `${studentCertRatePct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#111827] border border-[#E4E1DA] dark:border-slate-800 p-6 shadow-xs dark:shadow-none flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-violet-700 dark:text-sky-400">
                Up Next
              </span>
              <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                {upcomingExams[0] ? upcomingExams[0].title : 'All Caught Up'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {upcomingExams[0]
                  ? `${upcomingExams[0].durationMinutes} mins · Section ${effectiveSection}`
                  : 'No pending examinations right now'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              upcomingExams[0]
                ? setConfirmStartExam(upcomingExams[0])
                : onSelectTab('student-exams')
            }
            className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {upcomingExams[0] ? 'Start Examination →' : 'Browse Examinations →'}
          </button>
        </div>
      </div>

      {/* Assigned & Available Examinations */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Assigned Examinations
          </h2>
          <button
            type="button"
            onClick={() => onSelectTab('student-exams')}
            className="text-xs font-bold text-blue-600 dark:text-purple-400 hover:underline cursor-pointer"
          >
            Open My Examinations Page →
          </button>
        </div>

        {renderRetakeNoticeBanner()}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {assignedExams.map((exam) => {
            const { statusText, statusToneClass, noteBanner, actionButtons } =
              renderExamRetakeMetaAndActions(exam);
            const qCount = state.questions.filter(
              (q) => q.examId === exam.id
            ).length;

            return (
              <div
                key={exam.id}
                className="bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-6 shadow-xs flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-blue-600 dark:text-purple-300">
                      {exam.subjectName}
                    </span>
                    <span className={`font-bold tabular-nums ${statusToneClass}`}>
                      {statusText}
                    </span>
                  </div>

                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-1.5">
                    {exam.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {exam.description}
                  </p>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-400">Schedule</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.scheduledDate}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Duration</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.durationMinutes} mins
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Total Marks</div>
                      <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                        {exam.totalMarks} pts ({qCount} Qs)
                      </div>
                    </div>
                  </div>

                  {noteBanner}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/10">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Fullscreen Proctored</span>
                  </div>

                  {actionButtons}
                </div>
              </div>
            );
          })}
          {assignedExams.length === 0 && (
            <div className="md:col-span-2 bg-white dark:bg-[#101432] rounded-2xl border border-slate-200/80 dark:border-purple-500/20 p-10 text-center space-y-2.5">
              <BookOpen className="w-8 h-8 text-blue-500 dark:text-purple-400 mx-auto" />
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                No examinations assigned to your section yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Once your institution publishes an assessment for Section{' '}
                {normalizeSection(currentUser.section || 'A')}, it will appear here with your schedule and launch button.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Published Results History Section */}
      {publishedAttempts.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Published Examination Results
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase">
                  <th className="py-3 px-4">Examination</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Score</th>
                  <th className="py-3 px-4">Percentage</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {publishedAttempts.map((att) => (
                  <tr key={att.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-4 font-bold text-slate-900">
                      {att.examTitle}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {att.subjectName}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                      {att.totalScore} / {att.maxScore}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-extrabold text-blue-600">
                      {att.percentage}%
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          att.passed
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {att.passed ? 'PASSED' : 'FAILED'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onViewResults(att.id)}
                        className="text-xs font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        Inspect Breakdown &amp; Certificate →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {renderConfirmStartModal()}
      {renderRetakeRequestModal()}
      {renderHallTicketModal()}
    </div>
  );
};
