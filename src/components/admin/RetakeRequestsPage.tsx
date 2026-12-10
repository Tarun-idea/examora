import React, { useMemo, useState } from 'react';
import {
  RotateCcw,
  CheckCircle2,
  XCircle,
  Search,
  Unlock,
  AlertTriangle,
  Clock,
  X,
  ShieldAlert,
} from 'lucide-react';
import {
  examStore,
  RetakeRequest,
  RetakeRequestStatus,
  evaluateStudentExamRetakeState,
  normalizeSection,
} from '../../services/examStore.ts';

type FilterTab = 'pending' | 'approved' | 'consumed' | 'declined' | 'all';

interface EligibleRetakeCandidate {
  key: string;
  studentId: string;
  studentName: string;
  studentRegId: string;
  section: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  wasTerminated: boolean;
  violationCount: number;
  percentage: number;
  passed: boolean;
  attemptCount: number;
  hasPendingRequest: boolean;
}

export const RetakeRequestsPage: React.FC = () => {
  const state = examStore.getState();
  const isFaculty = state.currentUser.role === 'faculty';
  const requests = state.retakeRequests || [];
  const maxViolationsLimit = Math.max(
    1,
    state.settings.maxViolationsAllowed || 3
  );

  const [statusFilter, setStatusFilter] = useState<FilterTab>('pending');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Review action modal (Approve / Decline / Revoke with optional Admin note)
  const [reviewModal, setReviewModal] = useState<{
    mode: 'approve' | 'reject' | 'revoke';
    request: RetakeRequest;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState<string>('');

  // Direct Admin Unlock modal
  const [showDirectUnlockModal, setShowDirectUnlockModal] =
    useState<boolean>(false);
  const [directUnlockSearch, setDirectUnlockSearch] = useState<string>('');
  const [selectedCandidateKey, setSelectedCandidateKey] = useState<string>('');
  const [directUnlockNote, setDirectUnlockNote] = useState<string>('');

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let consumed = 0;
    let declined = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved' && !r.retakeAttemptId) approved += 1;
      else if (r.status === 'consumed' || Boolean(r.retakeAttemptId)) consumed += 1;
      else if (r.status === 'rejected' || r.status === 'revoked') declined += 1;
    }
    return { pending, approved, consumed, declined, all: requests.length };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...requests]
      .filter((r) => {
        if (statusFilter === 'pending' && r.status !== 'pending') return false;
        if (
          statusFilter === 'approved' &&
          !(r.status === 'approved' && !r.retakeAttemptId)
        ) {
          return false;
        }
        if (
          statusFilter === 'consumed' &&
          !(r.status === 'consumed' || Boolean(r.retakeAttemptId))
        ) {
          return false;
        }
        if (
          statusFilter === 'declined' &&
          r.status !== 'rejected' &&
          r.status !== 'revoked'
        ) {
          return false;
        }
        if (!q) return true;
        return (
          (r.studentName || '').toLowerCase().includes(q) ||
          (r.studentRegId || '').toLowerCase().includes(q) ||
          (r.examTitle || '').toLowerCase().includes(q) ||
          (r.subjectName || '').toLowerCase().includes(q) ||
          (r.reason || '').toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.reviewedAt || b.requestedAt || 0).getTime() -
          new Date(a.reviewedAt || a.requestedAt || 0).getTime()
      );
  }, [requests, statusFilter, searchQuery]);

  // All (student, exam) pairs with at least 1 finished/terminated attempt that can be directly unlocked
  const eligibleCandidates = useMemo<EligibleRetakeCandidate[]>(() => {
    const pairMap = new Map<string, { studentId: string; examId: string }>();
    for (const att of state.attempts) {
      if (att.status === 'in-progress') continue;
      const key = `${att.studentId}::${att.examId}`;
      if (!pairMap.has(key)) {
        pairMap.set(key, { studentId: att.studentId, examId: att.examId });
      }
    }

    const list: EligibleRetakeCandidate[] = [];
    for (const [key, { studentId, examId }] of pairMap.entries()) {
      const summary = evaluateStudentExamRetakeState(
        state.attempts,
        requests,
        studentId,
        examId
      );
      if (
        !summary.latestFinishedAttempt ||
        summary.inProgressAttempt ||
        summary.approvedRequest
      ) {
        continue;
      }
      const student = state.students.find((s) => s.id === studentId);
      const exam = state.exams.find((e) => e.id === examId);
      const latest = summary.latestFinishedAttempt;
      const wasTerminated = Boolean(
        latest.terminatedByProctoring ||
          latest.violationCount >= maxViolationsLimit
      );
      list.push({
        key,
        studentId,
        studentName: student?.name || latest.studentName || 'Student',
        studentRegId: student?.studentId || latest.studentRegId || '',
        section: normalizeSection(student?.section || 'A'),
        examId,
        examTitle: exam?.title || latest.examTitle || 'Examination',
        subjectName: exam?.subjectName || latest.subjectName || '',
        wasTerminated,
        violationCount: latest.violationCount,
        percentage: latest.percentage,
        passed: latest.passed,
        attemptCount: summary.finishedAttempts.length,
        hasPendingRequest: Boolean(summary.pendingRequest),
      });
    }

    return list.sort((a, b) => {
      if (a.wasTerminated !== b.wasTerminated) return a.wasTerminated ? -1 : 1;
      if (a.hasPendingRequest !== b.hasPendingRequest) {
        return a.hasPendingRequest ? -1 : 1;
      }
      return a.studentName.localeCompare(b.studentName);
    });
  }, [state.attempts, state.students, state.exams, requests, maxViolationsLimit]);

  const filteredCandidates = useMemo(() => {
    const q = directUnlockSearch.trim().toLowerCase();
    if (!q) return eligibleCandidates;
    return eligibleCandidates.filter(
      (c) =>
        c.studentName.toLowerCase().includes(q) ||
        c.studentRegId.toLowerCase().includes(q) ||
        c.examTitle.toLowerCase().includes(q) ||
        c.subjectName.toLowerCase().includes(q)
    );
  }, [eligibleCandidates, directUnlockSearch]);

  const openReviewModal = (
    mode: 'approve' | 'reject' | 'revoke',
    request: RetakeRequest
  ) => {
    setReviewModal({ mode, request });
    setReviewNote(request.adminNote || '');
  };

  const handleConfirmReviewAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModal) return;
    const { mode, request } = reviewModal;
    const note = reviewNote.trim() || undefined;
    let res: { ok: boolean; error?: string };

    if (mode === 'approve') {
      res = examStore.approveRetakeRequest(request.id, note);
    } else if (mode === 'reject') {
      res = examStore.rejectRetakeRequest(request.id, note);
    } else {
      res = examStore.revokeRetakeApproval(request.id, note);
    }

    setReviewModal(null);
    setReviewNote('');

    if (!res.ok) {
      setFeedbackBanner({
        tone: 'error',
        text: res.error || 'Could not update retake request.',
      });
      return;
    }

    if (mode === 'approve') {
      setFeedbackBanner({
        tone: 'success',
        text: `Approved one-time retake for ${request.studentName} on "${request.examTitle}". Previous attempt remains saved in history.`,
      });
    } else if (mode === 'reject') {
      setFeedbackBanner({
        tone: 'success',
        text: `Declined retake request from ${request.studentName} for "${request.examTitle}".`,
      });
    } else {
      setFeedbackBanner({
        tone: 'success',
        text: `Revoked unused retake approval for ${request.studentName} on "${request.examTitle}".`,
      });
    }
  };

  const handleConfirmDirectUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = eligibleCandidates.find(
      (c) => c.key === selectedCandidateKey
    );
    if (!candidate) return;
    const res = examStore.grantDirectRetake(
      candidate.studentId,
      candidate.examId,
      directUnlockNote.trim() || undefined
    );
    if (!res.ok) {
      setFeedbackBanner({
        tone: 'error',
        text: res.error || 'Could not unlock retake for this student.',
      });
      return;
    }
    setShowDirectUnlockModal(false);
    setSelectedCandidateKey('');
    setDirectUnlockNote('');
    setDirectUnlockSearch('');
    setFeedbackBanner({
      tone: 'success',
      text: `Directly unlocked one retake attempt for ${candidate.studentName} on "${candidate.examTitle}".`,
    });
  };

  const getStatusDisplay = (status: RetakeRequestStatus, consumed: boolean) => {
    if (status === 'consumed' || consumed) {
      return {
        label: 'Used · Retake Started',
        tone: 'text-slate-600 dark:text-slate-300',
      };
    }
    if (status === 'pending') {
      return {
        label: 'Pending Review',
        tone: 'text-amber-700 dark:text-amber-400',
      };
    }
    if (status === 'approved') {
      return {
        label: 'Approved · Ready',
        tone: 'text-emerald-700 dark:text-emerald-400',
      };
    }
    if (status === 'revoked') {
      return {
        label: 'Revoked',
        tone: 'text-slate-500 dark:text-slate-400',
      };
    }
    return {
      label: 'Declined',
      tone: 'text-red-600 dark:text-red-400',
    };
  };

  const filterTabs: { id: FilterTab; label: string; count: number }[] = [
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'consumed', label: 'Used', count: counts.consumed },
    { id: 'declined', label: 'Declined', count: counts.declined },
    { id: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <RotateCcw className="w-6 h-6 text-purple-700 dark:text-purple-400" />
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Retake Approvals
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isFaculty
              ? `Read-only view of student retake requests and Administrator decisions for your assigned sections (${
                  (state.currentUser.assignedSections || []).join(', ') || 'None'
                }).`
              : 'Review student retake requests for completed or terminated exams, or directly unlock a one-time retake while preserving prior attempt history.'}
          </p>
        </div>

        {!isFaculty && (
          <button
            type="button"
            onClick={() => {
              setShowDirectUnlockModal(true);
              setSelectedCandidateKey(eligibleCandidates[0]?.key || '');
              setDirectUnlockNote('');
              setDirectUnlockSearch('');
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-xs transition-colors cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            Direct Unlock Retake
          </button>
        )}
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold ${
            feedbackBanner.tone === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/12 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-500/12 border-red-200 dark:border-red-500/35 text-red-800 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedbackBanner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="hover:opacity-75 cursor-pointer shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 p-5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Pending Review
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {counts.pending}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Awaiting staff review
          </div>
        </div>

        <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 p-5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Active Approvals
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {counts.approved}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Unlocked &amp; ready for student launch
          </div>
        </div>

        <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 p-5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
            Retakes Started
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {counts.consumed}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Single-use grants consumed
          </div>
        </div>

        <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 p-5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Eligible Candidates
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {eligibleCandidates.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Locked finished/terminated exams
          </div>
        </div>
      </div>

      {/* Filter Tabs + Search Bar */}
      <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-purple-700 text-white'
                    : 'bg-[#F3F1EC] dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-[#E9E5DC] dark:hover:bg-white/10'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active
                      ? 'text-purple-100'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student, ID, exam, or reason..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/25 bg-[#FAF9F7] dark:bg-[#0B0F2B] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-600"
          />
        </div>
      </div>

      {/* Retake Requests Table */}
      <div className="bg-white dark:bg-[#101432] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/25 overflow-hidden">
        {filteredRequests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E1DA] dark:border-purple-500/20 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-[#FAF9F7] dark:bg-[#0B0F2B]">
                  <th className="py-3.5 px-5">Student</th>
                  <th className="py-3.5 px-5">Examination</th>
                  <th className="py-3.5 px-5">Prior Attempt</th>
                  <th className="py-3.5 px-5">Reason &amp; Notes</th>
                  <th className="py-3.5 px-5">Status</th>
                  {!isFaculty && (
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E1DA]/80 dark:divide-purple-500/15">
                {filteredRequests.map((req) => {
                  const isConsumed =
                    req.status === 'consumed' || Boolean(req.retakeAttemptId);
                  const statusDisplay = getStatusDisplay(req.status, isConsumed);
                  const isTerminated = req.previousAttemptStatus === 'terminated';

                  return (
                    <tr
                      key={req.id}
                      className="hover:bg-[#FAF9F7] dark:hover:bg-white/[0.03] align-top"
                    >
                      <td className="py-4 px-5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {req.studentName}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          {req.studentRegId} · Sec {req.section}
                        </div>
                      </td>

                      <td className="py-4 px-5">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {req.examTitle}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {req.subjectName} ·{' '}
                          {req.source === 'admin-direct'
                            ? 'Direct Admin Unlock'
                            : 'Student Request'}
                        </div>
                      </td>

                      <td className="py-4 px-5">
                        {isTerminated ? (
                          <div className="font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Terminated · {req.previousViolationCount} violations
                            </span>
                          </div>
                        ) : (
                          <div className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                            Completed · {req.previousScorePercentage}%
                          </div>
                        )}
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          {(() => {
                            const priorAtt = state.attempts.find(
                              (a) => a.id === req.previousAttemptId
                            );
                            return priorAtt
                              ? `Score: ${priorAtt.totalScore} / ${priorAtt.maxScore}`
                              : `Previous Score: ${req.previousScorePercentage}%`;
                          })()}
                        </div>
                      </td>

                      <td className="py-4 px-5 max-w-md">
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                          {req.reason}
                        </p>
                        {req.adminNote && (
                          <p className="mt-1.5 text-[11px] text-purple-700 dark:text-purple-300 font-medium">
                            Reviewer note: {req.adminNote}
                          </p>
                        )}
                      </td>

                      <td className="py-4 px-5">
                        <div className={`font-bold ${statusDisplay.tone}`}>
                          {statusDisplay.label}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                          {new Date(
                            req.reviewedAt || req.requestedAt
                          ).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        {req.reviewedBy && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[160px]">
                            by {req.reviewedBy}
                          </div>
                        )}
                      </td>

                      {!isFaculty && (
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {req.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openReviewModal('approve', req)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openReviewModal('reject', req)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-500/35 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/15 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Decline
                                </button>
                              </>
                            )}

                            {req.status === 'approved' && !isConsumed && (
                              <button
                                type="button"
                                onClick={() => openReviewModal('revoke', req)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-500/15 hover:text-red-700 dark:hover:text-red-300 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              >
                                Revoke
                              </button>
                            )}

                            {(req.status === 'rejected' ||
                              req.status === 'revoked') && (
                              <button
                                type="button"
                                onClick={() => openReviewModal('approve', req)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-purple-200 dark:border-purple-500/35 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-500/15 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                Approve Retake
                              </button>
                            )}

                            {isConsumed && (
                              <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                                Completed
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#F3F1EC] dark:bg-white/5 border border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-center mx-auto text-slate-500 dark:text-slate-400">
              <Clock className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              No {statusFilter === 'all' ? '' : `${statusFilter} `}retake requests
              found
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {isFaculty
                ? 'Student retake requests and Administrator approval statuses for your assigned sections will appear here.'
                : 'Students whose exams are completed or terminated by proctoring must submit a retake request for your approval, or you can proactively unlock a retake directly below.'}
            </p>
            {!isFaculty && eligibleCandidates.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowDirectUnlockModal(true);
                    setSelectedCandidateKey(eligibleCandidates[0]?.key || '');
                    setDirectUnlockNote('');
                    setDirectUnlockSearch('');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Direct Unlock Retake
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Review Confirmation Modal (Approve / Decline / Revoke) */}
      {reviewModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleConfirmReviewAction}
            className="bg-white dark:bg-[#101432] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#E4E1DA] dark:border-purple-500/25 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                  {reviewModal.mode === 'approve'
                    ? 'Confirm Retake Approval'
                    : reviewModal.mode === 'reject'
                    ? 'Decline Retake Request'
                    : 'Revoke Retake Approval'}
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {reviewModal.request.studentName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {reviewModal.request.examTitle} ·{' '}
                  {reviewModal.request.studentRegId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-white/5 border border-[#E4E1DA] dark:border-white/10 text-xs space-y-1">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                Student Reason
              </div>
              <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                {reviewModal.request.reason}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-retake-note"
                className="text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Optional Reviewer Note (visible to student)
              </label>
              <textarea
                id="admin-retake-note"
                rows={3}
                maxLength={400}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder={
                  reviewModal.mode === 'approve'
                    ? 'e.g., Approved due to verified lab network outage. Complete within today’s window.'
                    : reviewModal.mode === 'reject'
                    ? 'e.g., Multiple verified tab-switch violations recorded during exam.'
                    : 'e.g., Retake window closed.'
                }
                className="w-full rounded-xl border border-[#E4E1DA] dark:border-white/15 bg-white dark:bg-[#0B0F2B] px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="px-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-white/15 text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  reviewModal.mode === 'approve'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {reviewModal.mode === 'approve'
                  ? 'Approve & Unlock 1 Retake'
                  : reviewModal.mode === 'reject'
                  ? 'Decline Request'
                  : 'Revoke Approval'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Direct Admin Unlock Modal */}
      {showDirectUnlockModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleConfirmDirectUnlock}
            className="bg-white dark:bg-[#101432] rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-[#E4E1DA] dark:border-purple-500/25 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                  {isFaculty ? 'Direct Faculty Override' : 'Direct Administrator Override'}
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Direct Unlock Exam Retake
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Select a student with a completed or terminated exam to grant
                  one new attempt immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDirectUnlockModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close direct unlock modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {eligibleCandidates.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF9F7] dark:bg-white/5 border border-[#E4E1DA] dark:border-white/10 text-center text-xs text-slate-500 dark:text-slate-400">
                All students with finished or terminated exams either already have
                an active retake unlocked or an attempt in progress.
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={directUnlockSearch}
                    onChange={(e) => setDirectUnlockSearch(e.target.value)}
                    placeholder="Filter by student name, ID, or examination..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-white/15 bg-[#FAF9F7] dark:bg-[#0B0F2B] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-600"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-[#E4E1DA]/80 dark:divide-white/10 rounded-2xl border border-[#E4E1DA] dark:border-white/15">
                  {filteredCandidates.map((cand) => {
                    const selected = selectedCandidateKey === cand.key;
                    return (
                      <button
                        key={cand.key}
                        type="button"
                        onClick={() => setSelectedCandidateKey(cand.key)}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-purple-50 dark:bg-purple-500/15'
                            : 'hover:bg-[#FAF9F7] dark:hover:bg-white/5'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {cand.studentName}{' '}
                            <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                              · {cand.studentRegId} · Sec {cand.section}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            {cand.examTitle}
                            {cand.hasPendingRequest
                              ? ' · Has pending request'
                              : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`text-[11px] font-bold tabular-nums ${
                              cand.wasTerminated
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {cand.wasTerminated
                              ? `Terminated (${cand.violationCount}v)`
                              : `${cand.percentage}% (${
                                  cand.passed ? 'Pass' : 'Fail'
                                })`}
                          </div>
                          <div className="text-[10px] text-slate-400 tabular-nums">
                            {cand.attemptCount} prior attempt
                            {cand.attemptCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {filteredCandidates.length === 0 && (
                    <div className="p-5 text-center text-xs text-slate-500">
                      No matching locked attempts found.
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="direct-unlock-note"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    Optional Note for Student
                  </label>
                  <input
                    id="direct-unlock-note"
                    type="text"
                    maxLength={400}
                    value={directUnlockNote}
                    onChange={(e) => setDirectUnlockNote(e.target.value)}
                    placeholder="e.g., Direct retake unlocked by faculty coordinator."
                    className="w-full rounded-xl border border-[#E4E1DA] dark:border-white/15 bg-white dark:bg-[#0B0F2B] px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-600"
                  />
                </div>
              </>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowDirectUnlockModal(false)}
                className="px-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-white/15 text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!selectedCandidateKey}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                Unlock Retake Now
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
