import React, { useState } from 'react';
import {
  Trophy,
  Download,
  Medal,
  CheckCircle2,
  XCircle,
  Crown,
  TrendingUp,
  ArrowUpDown,
  Trash2,
} from 'lucide-react';
import { examStore } from '../../services/examStore.ts';
import { escapeCsvCell } from '../../utils/csvSafe.ts';

type LeaderboardSortOrder =
  | 'score-desc'
  | 'score-asc'
  | 'reg-asc'
  | 'reg-desc'
  | 'name-asc'
  | 'name-desc';

export const LeaderboardPage: React.FC = () => {
  const state = examStore.getState();
  const isFaculty = state.currentUser.role === 'faculty';
  const [selectedExamId, setSelectedExamId] = useState<string>('ALL');
  const [categoryTab, setCategoryTab] = useState<
    'overall' | 'contests' | 'exams' | 'college'
  >('overall');
  const [sortOrder, setSortOrder] =
    useState<LeaderboardSortOrder>('score-desc');
  const [confirmDeleteAttemptId, setConfirmDeleteAttemptId] = useState<
    string | null
  >(null);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  const filteredAttempts = [...state.attempts]
    .filter((a) => (selectedExamId === 'ALL' ? true : a.examId === selectedExamId))
    .filter((a) => {
      if (categoryTab === 'contests') return a.codingScore > 0;
      if (categoryTab === 'exams') return a.status !== 'in-progress';
      if (categoryTab === 'college') return a.passed;
      return true;
    });

  // Compute true merit rank strictly by performance (percentage desc, then totalScore desc)
  const meritOrdered = [...filteredAttempts].sort(
    (a, b) => b.percentage - a.percentage || b.totalScore - a.totalScore
  );
  const meritRankById = new Map<string, number>();
  meritOrdered.forEach((att, idx) => {
    meritRankById.set(att.id, idx + 1);
  });

  const rankedAttempts = [...filteredAttempts].sort((a, b) => {
    if (sortOrder === 'reg-asc') {
      return a.studentRegId.localeCompare(b.studentRegId, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    if (sortOrder === 'reg-desc') {
      return b.studentRegId.localeCompare(a.studentRegId, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    if (sortOrder === 'name-asc') {
      return a.studentName.localeCompare(b.studentName, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    if (sortOrder === 'name-desc') {
      return b.studentName.localeCompare(a.studentName, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    if (sortOrder === 'score-asc') {
      return a.percentage - b.percentage || a.totalScore - b.totalScore;
    }
    return b.percentage - a.percentage || b.totalScore - a.totalScore;
  });

  const handleExportLeaderboard = () => {
    const header =
      'Rank,Student ID,Full Name,Examination,Score,Max Score,Percentage,Status,Violations\n';
    const rows = rankedAttempts
      .map((a, idx) =>
        [
          meritRankById.get(a.id) ?? idx + 1,
          a.studentRegId,
          a.studentName,
          a.examTitle,
          a.totalScore,
          a.maxScore,
          `${a.percentage}%`,
          a.passed ? 'PASS' : 'FAIL',
          a.violationCount,
        ]
          .map(escapeCsvCell)
          .join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'examflow_results_leaderboard.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200 dark:border-cyan-400/35 flex items-center justify-center text-cyan-700 dark:text-cyan-400">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Global Leaderboard &amp; Merit Results
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              See how candidates rank across examinations, coding assessments, and cohorts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter Leaderboard by Exam"
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="px-4 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-white dark:bg-[#12163E] text-xs font-bold text-slate-900 dark:text-white"
          >
            <option value="ALL" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
              All Examinations
            </option>
            {state.exams.map((ex) => (
              <option key={ex.id} value={ex.id} className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                {ex.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportLeaderboard}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white text-xs font-bold shadow-md shadow-violet-600/20 dark:shadow-[0_0_20px_rgba(124,58,237,0.45)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export Results CSV
          </button>
        </div>
      </div>

      {/* Global Leaderboard Split Showcase */}
      <div className="rounded-3xl bg-white dark:bg-[#0D102D] border border-[#E4E1DA] dark:border-purple-500/30 p-6 sm:p-8 shadow-sm dark:shadow-xl">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-4">
            {/* Category Filter Pill Tabs & Student Sort Order */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#F3F1EC] dark:bg-[#141946] border border-[#E4E1DA] dark:border-purple-500/30">
                {(
                  [
                    { id: 'overall', label: 'Overall' },
                    { id: 'contests', label: 'Coding' },
                    { id: 'exams', label: 'Exams' },
                    { id: 'college', label: 'Passed' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryTab(tab.id)}
                    className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      categoryTab === tab.id
                        ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <ArrowUpDown className="w-4 h-4 text-violet-600 dark:text-purple-400 shrink-0" />
                <label
                  htmlFor="leaderboard-student-sort"
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
                >
                  Student Sort Order:
                </label>
                <select
                  id="leaderboard-student-sort"
                  value={sortOrder}
                  onChange={(e) =>
                    setSortOrder(e.target.value as LeaderboardSortOrder)
                  }
                  className="px-3.5 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-violet-600 dark:focus:border-purple-400"
                >
                  <option value="score-desc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Rank / Score (High → Low)
                  </option>
                  <option value="score-asc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Score (Low → High)
                  </option>
                  <option value="reg-asc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Student ID / Roll No (A → Z)
                  </option>
                  <option value="reg-desc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Student ID / Roll No (Z → A)
                  </option>
                  <option value="name-asc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Student Name (A → Z)
                  </option>
                  <option value="name-desc" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                    Student Name (Z → A)
                  </option>
                </select>
              </div>
            </div>

            {deleteNotice && (
              <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/35 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{deleteNotice}</span>
                <button
                  type="button"
                  onClick={() => setDeleteNotice(null)}
                  className="text-emerald-700 dark:text-emerald-200 hover:text-emerald-950 dark:hover:text-white text-[11px] font-bold cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Leaderboard Table */}
            <div className="rounded-2xl bg-white dark:bg-[#11153A] border border-[#E4E1DA] dark:border-purple-500/25 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E1DA] dark:border-purple-500/20 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase bg-[#F3F1EC] dark:bg-[#151A48]">
                      <th className="py-3.5 px-4">#</th>
                      <th className="py-3.5 px-4">Candidate</th>
                      <th className="py-3.5 px-4">Examination</th>
                      <th className="py-3.5 px-4">MCQ / Desc / Code</th>
                      <th className="py-3.5 px-4">Total Score</th>
                      <th className="py-3.5 px-4">Accuracy</th>
                      <th className="py-3.5 px-4">Outcome</th>
                      <th className="py-3.5 px-4">Publication</th>
                      {!isFaculty && (
                        <th className="py-3.5 px-4 text-right">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6] dark:divide-purple-500/15 text-xs">
                    {rankedAttempts.length > 0 ? (
                      rankedAttempts.map((att, idx) => {
                        const meritRank = meritRankById.get(att.id) ?? idx + 1;
                        const isTopPodium =
                          meritRank <= 3 && (att.totalScore > 0 || att.passed);
                        return (
                        <tr key={att.id} className="hover:bg-[#FAF9F7] dark:hover:bg-white/5">
                          <td className="py-4 px-4 font-mono font-extrabold text-slate-900 dark:text-white">
                            <span className="inline-flex items-center gap-1">
                              {isTopPodium && (
                                <Medal className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                              )}
                              {meritRank}
                            </span>
                          </td>
                          <td className="py-4 px-4">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              {isTopPodium && (
                                <Crown
                                  className={`w-4 h-4 ${
                                    meritRank === 1
                                      ? 'text-amber-500 dark:text-amber-400'
                                      : meritRank === 2
                                      ? 'text-slate-500 dark:text-slate-300'
                                      : 'text-orange-500 dark:text-orange-400'
                                  }`}
                                />
                              )}
                              <span>{att.studentName}</span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {att.studentRegId}
                            </div>
                          </td>
                          <td className="py-4 px-4 text-slate-700 dark:text-slate-200 font-medium">
                            {att.examTitle}
                          </td>
                          <td className="py-4 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                            {att.mcqScore} / {att.descriptiveScore} /{' '}
                            {att.codingScore}
                          </td>
                          <td className="py-4 px-4 font-mono font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {att.totalScore} / {att.maxScore}
                          </td>
                          <td className="py-4 px-4 font-mono font-extrabold text-cyan-700 dark:text-cyan-400 tabular-nums">
                            {att.percentage}%
                          </td>
                          <td className="py-4 px-4">
                            {att.passed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-bold">
                                <XCircle className="w-3.5 h-3.5" /> FAIL
                              </span>
                            )}
                          </td>
                          <td className="py-4 px-4">
                            {att.status === 'published' ? (
                              <span className="px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-purple-500/20 text-violet-700 dark:text-purple-300 text-[11px] font-bold">
                                Published
                              </span>
                            ) : isFaculty ? (
                              <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                                Pending
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  examStore.publishAttemptResult(att.id)
                                }
                                className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white text-[11px] font-bold cursor-pointer"
                              >
                                Publish Now
                              </button>
                            )}
                          </td>
                          {!isFaculty && (
                            <td className="py-4 px-4 text-right whitespace-nowrap">
                              {confirmDeleteAttemptId === att.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const ok = examStore.deleteAttempt(att.id);
                                      setConfirmDeleteAttemptId(null);
                                      if (ok) {
                                        setDeleteNotice(
                                          `Deleted result record for ${att.studentName} (${att.examTitle}).`
                                        );
                                      }
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAttemptId(null)}
                                    className="px-2 py-1 rounded-lg bg-[#F3F1EC] hover:bg-[#E7E4DC] dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Delete result for ${att.studentName}`}
                                  onClick={() => setConfirmDeleteAttemptId(att.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td
                          colSpan={isFaculty ? 8 : 9}
                          className="py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                        >
                          No examination attempts recorded yet. Rankings populate
                          automatically as candidates complete assessments.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Golden Trophy Podium */}
          <div className="lg:col-span-4 rounded-3xl bg-gradient-to-b from-[#F5F2FF] via-[#FAF9F7] to-white dark:from-[#1E1654] dark:via-[#13113C] dark:to-[#0C0F2C] border border-violet-200 dark:border-purple-400/35 p-6 flex flex-col items-center justify-center text-center shadow-sm dark:shadow-[0_0_40px_rgba(124,58,237,0.3)]">
            <div className="w-24 h-24 rounded-full bg-amber-100 dark:bg-amber-400/20 border-2 border-amber-400/70 dark:border-amber-400/60 flex items-center justify-center text-amber-600 dark:text-amber-300 shadow-md shadow-amber-400/25 dark:shadow-[0_0_45px_rgba(245,158,11,0.55)]">
              <Trophy className="w-12 h-12" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white mt-4">
              Champions Podium
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Every candidate who passes an examination automatically receives an
              official achievement certificate attached to their result.
            </p>
            <div className="mt-5 w-44 h-3 rounded-full bg-gradient-to-r from-violet-600 via-amber-400 to-cyan-500 shadow-sm dark:shadow-[0_0_20px_rgba(245,158,11,0.5)]" />
          </div>
        </div>
      </div>
    </div>
  );
};
