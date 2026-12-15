import React, { useState, useRef, useMemo } from 'react';
import {
  Users,
  Plus,
  Search,
  FileSpreadsheet,
  X,
  CheckCircle2,
  Trash2,
  Edit3,
  Upload,
  Download,
  KeyRound,
} from 'lucide-react';
import {
  examStore,
  StudentRecord,
  ALL_SECTIONS,
  normalizeSection,
  sortStudentsBySectionAndName,
} from '../../services/examStore.ts';
import {
  parseStudentBulkImportText,
  SAMPLE_STUDENT_IMPORT_CSV,
} from '../../utils/studentImport.ts';
import { escapeCsvCell } from '../../utils/csvSafe.ts';

export const StudentManagement: React.FC = () => {
  const state = examStore.getState();
  const isFaculty = state.currentUser.role === 'faculty';
  const [search, setSearch] = useState<string>('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');

  // Modal states
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [csvText, setCsvText] = useState<string>('');
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [updateExistingOnImport, setUpdateExistingOnImport] =
    useState<boolean>(false);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);

  // Student form fields (shared by Add & Edit Modal)
  const [studentId, setStudentId] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [studentPassword, setStudentPassword] = useState<string>('');
  const [department, setDepartment] = useState<string>(
    'Computer Science & Engineering'
  );
  const [year, setYear] = useState<string>('Year 3');
  const [section, setSection] = useState<string>('A');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');

  const departments = Array.from(
    new Set(state.students.map((s) => s.department))
  );

  const openAddStudentModal = () => {
    setEditingStudentId(null);
    setStudentId('');
    setName('');
    setEmail('');
    setStudentPassword('');
    setDepartment('Computer Science & Engineering');
    setYear('Year 3');
    setSection('A');
    setStatus('Active');
    setShowAddModal(true);
  };

  const openEditStudentModal = (stu: StudentRecord) => {
    setEditingStudentId(stu.id);
    setStudentId(stu.studentId);
    setName(stu.name);
    setEmail(stu.email);
    setStudentPassword('');
    setDepartment(stu.department || 'Computer Science & Engineering');
    setYear(stu.year || 'Year 3');
    setSection(normalizeSection(stu.section || 'A'));
    setStatus(stu.status || 'Active');
    setShowAddModal(true);
  };

  const handleSaveStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId.trim()) return;
    const cleanId = studentId.trim().toUpperCase();
    const resolvedName = name.trim() || `Student ${cleanId}`;
    const trimmedPass = studentPassword.trim();

    if (editingStudentId) {
      const updated = examStore.updateStudent(editingStudentId, {
        studentId: cleanId,
        name: resolvedName,
        email:
          email.trim() ||
          `${cleanId.toLowerCase().replace(/[^a-z0-9]/g, '')}@student.edu`,
        department: department.trim() || 'Computer Science & Engineering',
        year,
        section: normalizeSection(section),
        ...(trimmedPass ? { password: trimmedPass } : {}),
        status,
      });
      if (updated) {
        setBannerMsg(
          `Updated & synced student ${updated.name} (Student ID: ${updated.studentId}, Section ${updated.section})${
            trimmedPass ? ' with a new hashed password' : ''
          } across all devices.`
        );
      }
    } else {
      const assignedPass = trimmedPass || cleanId;
      const stu = examStore.addStudent({
        studentId: cleanId,
        name: resolvedName,
        email,
        department,
        year,
        section: normalizeSection(section),
        password: assignedPass,
      });
      setBannerMsg(
        `Registered & synced ${stu.name} (Student ID: ${stu.studentId}, Section ${stu.section}). Password is encrypted on the server and ready for cross-device login.`
      );
    }

    setShowAddModal(false);
    setEditingStudentId(null);
    setStudentId('');
    setName('');
    setEmail('');
    setStudentPassword('');
  };

  const parsedCsvPreview = useMemo(() => {
    const rows = parseStudentBulkImportText(csvText);
    const existingIds = new Set(
      state.students.map((s) => s.studentId.trim().toLowerCase())
    );
    let customPasswordCount = 0;
    let defaultPasswordCount = 0;
    let existingMatchCount = 0;
    for (const row of rows) {
      if (row.hasCustomPassword) {
        customPasswordCount++;
      } else {
        defaultPasswordCount++;
      }
      if (existingIds.has(row.studentId.trim().toLowerCase())) {
        existingMatchCount++;
      }
    }
    return {
      rows,
      total: rows.length,
      customPasswordCount,
      defaultPasswordCount,
      existingMatchCount,
      newCount: rows.length - existingMatchCount,
    };
  }, [csvText, state.students]);

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_STUDENT_IMPORT_CSV], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'examflow_student_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setCsvText(content);
      setCsvFileName(file.name);
    } finally {
      e.target.value = '';
    }
  };

  const handleBulkCsvImport = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseStudentBulkImportText(csvText);
    const result = examStore.bulkImportStudents(parsed, {
      updateExisting: updateExistingOnImport,
    });
    setShowCsvModal(false);
    setCsvText('');
    setCsvFileName(null);
    setUpdateExistingOnImport(false);

    const summaryParts: string[] = [];
    if (result.added > 0) {
      summaryParts.push(`imported ${result.added} new student(s)`);
    }
    if (result.updated > 0) {
      summaryParts.push(`updated ${result.updated} existing student(s)`);
    }
    if (result.skipped > 0) {
      summaryParts.push(`skipped ${result.skipped} existing`);
    }

    setBannerMsg(
      result.added > 0 || result.updated > 0
        ? `Successfully ${summaryParts.join(', ')} in Section-wise order. Passwords are encrypted on the server (blank passwords default to Student ID for new accounts).`
        : 'No students were imported (all listed Student IDs already exist or input was empty). Enable "Update existing students" to overwrite matching IDs.'
    );
  };

  const seenStudentKeys = new Set<string>();
  const filteredStudents = sortStudentsBySectionAndName(
    state.students.filter((stu) => {
      const key = `${stu.id}::${stu.studentId.trim().toUpperCase()}`;
      if (seenStudentKeys.has(stu.id) || seenStudentKeys.has(key)) return false;
      const matchesDept = deptFilter === 'ALL' || stu.department === deptFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        stu.name.toLowerCase().includes(q) ||
        stu.studentId.toLowerCase().includes(q) ||
        stu.email.toLowerCase().includes(q);
      if (matchesDept && matchesSearch) {
        seenStudentKeys.add(stu.id);
        seenStudentKeys.add(key);
        return true;
      }
      return false;
    })
  );

  // Precompute student counts per section for section list divider headers
  const sectionCounts = filteredStudents.reduce<Record<string, number>>(
    (acc, stu) => {
      const sec = normalizeSection(stu.section || 'A');
      acc[sec] = (acc[sec] || 0) + 1;
      return acc;
    },
    {}
  );

  const handleExportCsv = () => {
    const header =
      'Student ID,Full Name,Email,Department,Year,Section,Status\n';
    const rows = filteredStudents
      .map((s) =>
        [
          s.studentId,
          s.name,
          s.email,
          s.department,
          s.year,
          normalizeSection(s.section || 'A'),
          s.status,
        ]
          .map(escapeCsvCell)
          .join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'examflow_students_roster.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Users className="w-6 h-6 text-[#7C3AED] dark:text-purple-400" />
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {isFaculty ? 'Assigned Section Students' : 'Student Management'}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            {isFaculty
              ? `Read-only roster for your assigned sections (${
                  (state.currentUser.assignedSections || []).join(', ') || 'None'
                }). Student enrollment and passwords are managed by the Super Admin.`
              : 'Enrolled students, edit student details, eligibility status, and bulk Google Sheets / CSV imports.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#131742] dark:hover:bg-[#1B2158] border border-[#E4E1DA] dark:border-purple-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs dark:shadow-none"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Google Sheets Export &amp; Tools
          </button>

          {!isFaculty && (
            <>
              <button
                type="button"
                onClick={() => setShowCsvModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#131742] dark:hover:bg-[#1B2158] border border-[#E4E1DA] dark:border-purple-500/35 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs dark:shadow-none"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Import Google Sheets / CSV
              </button>

              <button
                type="button"
                onClick={openAddStudentModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:from-[#8B5CF6] hover:to-[#6366F1] text-white text-xs font-bold shadow-sm dark:shadow-[0_0_20px_rgba(124,58,237,0.45)] transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add Student
              </button>
            </>
          )}
        </div>
      </div>

      {bannerMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Department Filter Bar */}
      <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs dark:shadow-lg">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, student ID, email..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#7C3AED] dark:focus:border-purple-400"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <label
            htmlFor="dept-filter"
            className="text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            Department:
          </label>
          <select
            id="dept-filter"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
          >
            <option value="ALL" className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
              All Departments
            </option>
            {departments.map((d) => (
              <option key={d} value={d} className="bg-white dark:bg-[#0E1132] text-slate-900 dark:text-white">
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Students Table (Automatically Sorted Section-Wise A→L, Name-Wise A→Z) */}
      <div className="bg-white dark:bg-[#0E1132] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30 shadow-xs dark:shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E1DA] dark:border-purple-500/25 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 uppercase bg-[#F3F1EC] dark:bg-[#141946]">
                <th className="py-4 px-5">Student ID</th>
                <th className="py-4 px-5">Full Name</th>
                <th className="py-4 px-5">Email</th>
                <th className="py-4 px-5">Department</th>
                <th className="py-4 px-5">Year &amp; Sec</th>
                <th className="py-4 px-5">Status</th>
                {!isFaculty && <th className="py-4 px-5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E1DA]/80 dark:divide-purple-500/15 text-xs">
              {filteredStudents.length > 0 ? (
                filteredStudents.map((stu, idx) => {
                  const sec = normalizeSection(stu.section || 'A');
                  const prevSec =
                    idx > 0
                      ? normalizeSection(filteredStudents[idx - 1].section || 'A')
                      : null;
                  const showSectionDivider = sec !== prevSec;
                  return (
                    <React.Fragment key={stu.id}>
                      {showSectionDivider && (
                        <tr className="bg-[#FAF9F7] dark:bg-[#121740] border-y border-[#E4E1DA] dark:border-purple-500/25">
                          <td
                            colSpan={isFaculty ? 6 : 7}
                            className="py-2.5 px-5 text-[11px] font-extrabold tracking-wide text-[#7C3AED] dark:text-purple-200"
                          >
                            Section {sec}
                            <span className="text-slate-500 dark:text-slate-400 font-normal ml-2 font-mono tabular-nums">
                              · {sectionCounts[sec] || 0}{' '}
                              {(sectionCounts[sec] || 0) === 1
                                ? 'Student'
                                : 'Students'}
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr className="hover:bg-violet-50/40 dark:hover:bg-purple-500/10 transition-colors">
                    <td className="py-4 px-5 font-mono font-extrabold text-[#0E7490] dark:text-cyan-300">
                      {stu.studentId}
                    </td>
                    <td className="py-4 px-5 font-bold text-slate-900 dark:text-white">
                      {stu.name}
                    </td>
                    <td className="py-4 px-5 text-slate-600 dark:text-slate-300">{stu.email}</td>
                    <td className="py-4 px-5 text-slate-700 dark:text-slate-200 font-medium">
                      {stu.department}
                    </td>
                    <td className="py-4 px-5 text-slate-700 dark:text-slate-300 font-semibold">
                      {stu.year} ·{' '}
                      <span className="px-2 py-0.5 rounded-md bg-violet-50 dark:bg-purple-500/20 border border-violet-200 dark:border-purple-400/30 text-violet-700 dark:text-purple-200 font-mono font-bold">
                        {stu.section}
                      </span>
                    </td>
                    <td className="py-4 px-5">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          stu.status === 'Active'
                            ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/40'
                            : 'bg-slate-100 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
                        }`}
                      >
                        {stu.status}
                      </span>
                    </td>
                    {!isFaculty && (
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditStudentModal(stu)}
                            aria-label={`Edit ${stu.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 dark:bg-purple-500/20 dark:hover:bg-purple-500/35 border border-violet-200 dark:border-purple-400/40 text-violet-700 dark:text-purple-200 dark:hover:text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => examStore.toggleStudentStatus(stu.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                              stu.status === 'Active'
                                ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/40 dark:hover:bg-amber-500/30'
                                : 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/40 dark:hover:bg-emerald-500/30'
                            }`}
                          >
                            {stu.status === 'Active' ? 'Deactivate' : 'Activate'}
                          </button>

                          {confirmDeleteStudentId === stu.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/40 rounded-lg px-1.5 py-1">
                              <button
                                type="button"
                                onClick={() => {
                                  examStore.deleteStudent(stu.id);
                                  setConfirmDeleteStudentId(null);
                                  setBannerMsg(
                                    `Deleted student ${stu.name} (${stu.studentId}) from the list.`
                                  );
                                }}
                                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStudentId(null)}
                                className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStudentId(stu.id)}
                              title={`Delete ${stu.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/20 dark:hover:bg-rose-500/35 border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 dark:hover:text-white text-xs font-bold cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                      </tr>
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={isFaculty ? 6 : 7}
                    className="py-12 text-center text-xs text-slate-600 dark:text-slate-300"
                  >
                    {isFaculty ? (
                      'No students enrolled in your assigned sections match this filter.'
                    ) : (
                      <>
                        No students registered yet. Click{' '}
                        <strong className="text-slate-900 dark:text-white">
                          Add Student
                        </strong>{' '}
                        or{' '}
                        <strong className="text-slate-900 dark:text-white">
                          Import Google Sheets / CSV
                        </strong>{' '}
                        to add live student records.
                      </>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Student Details Modal */}
      {!isFaculty && showAddModal && (
        <div className="fixed inset-0 bg-slate-950/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0E1132] rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-[#E4E1DA] dark:border-purple-500/40">
            <div className="flex items-center justify-between pb-4 border-b border-[#E4E1DA] dark:border-purple-500/25">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {editingStudentId
                  ? 'Edit Student Details'
                  : 'Register New Student'}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => {
                  setShowAddModal(false);
                  setEditingStudentId(null);
                }}
                className="p-2 rounded-xl text-slate-500 dark:text-slate-300 hover:bg-[#F3F1EC] dark:hover:bg-purple-500/20 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Student Registration ID *
                </label>
                <input
                  type="text"
                  required
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  placeholder="e.g. 2025PECAI or STU-2026-001"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Full Name (Optional — auto-fills from ID if blank)
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Sophia Martinez"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Institutional Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sophia.m@student.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Department / Program
                </label>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Computer Science & Engineering"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {editingStudentId
                    ? 'Reset Student Password (Leave blank to keep current password)'
                    : 'Student Login Password (Defaults to Student ID if left blank)'}
                </label>
                <input
                  type="text"
                  value={studentPassword}
                  onChange={(e) => setStudentPassword(e.target.value)}
                  placeholder={
                    editingStudentId
                      ? 'Leave blank to keep existing password'
                      : 'Enter initial password (or leave blank for Student ID)'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Academic Year
                  </label>
                  <select
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Year 1">Year 1</option>
                    <option value="Year 2">Year 2</option>
                    <option value="Year 3">Year 3</option>
                    <option value="Year 4">Year 4</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Section (A – L)
                  </label>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] text-xs font-bold text-slate-900 dark:text-white"
                  >
                    {ALL_SECTIONS.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4E1DA] dark:border-purple-500/20">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingStudentId(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#F3F1EC] dark:bg-[#141946] text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white text-xs font-bold shadow-sm dark:shadow-[0_0_20px_rgba(124,58,237,0.45)] cursor-pointer"
                >
                  {editingStudentId
                    ? 'Save Student Changes'
                    : 'Register Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {!isFaculty && showCsvModal && (
        <div className="fixed inset-0 bg-slate-950/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0E1132] rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-[#E4E1DA] dark:border-purple-500/40">
            <div className="flex items-center justify-between pb-4 border-b border-[#E4E1DA] dark:border-purple-500/25">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Bulk Google Sheets / CSV Student Import
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowCsvModal(false)}
                className="p-2 rounded-xl text-slate-500 dark:text-slate-300 hover:bg-[#F3F1EC] dark:hover:bg-purple-500/20 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBulkCsvImport} className="mt-4 space-y-4">
              <div className="rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30 bg-[#FAF9F7] dark:bg-[#141946]/80 p-3.5 space-y-2">
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  Paste comma-separated CSV or tab-separated Google Sheets rows:{' '}
                  <code className="font-mono text-[#0E7490] dark:text-cyan-300 break-words">
                    StudentID, Full Name, Email, Department, Year, Section, Password
                  </code>
                </p>
                <div className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900 dark:text-white">Password details:</strong>{' '}
                    Optional 7th column. Leave blank for new students to default
                    to their <strong className="text-[#0E7490] dark:text-cyan-300">Student ID</strong>.
                    All passwords are encrypted on the server.
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#F3F1EC] hover:bg-[#EAE6DE] dark:bg-[#141946] dark:hover:bg-[#1B2158] text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#7C3AED] dark:text-purple-300" />
                    Upload CSV / Sheets File
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Download Sample CSV
                  </button>
                </div>
                {csvFileName && (
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 truncate max-w-[180px]">
                    Loaded: {csvFileName}
                  </span>
                )}
              </div>

              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  if (csvFileName) setCsvFileName(null);
                }}
                placeholder={
                  '2025PECAI101, Aarav Sharma, aarav@student.edu, AI & Data Science, Year 2, A, Aarav@2026\n2025PECAI102, Priya Nair, priya@student.edu, AI & Data Science, Year 2, A,'
                }
                className="w-full p-3.5 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#FAF9F7] dark:bg-[#141946] font-mono text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#7C3AED] dark:focus:border-purple-400"
              />

              {parsedCsvPreview.total > 0 && (
                <div className="px-3.5 py-2.5 rounded-xl bg-cyan-50/70 dark:bg-[#121740] border border-cyan-200 dark:border-cyan-500/30 text-[11px] text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-[#0E7490] dark:text-cyan-300 font-mono">
                      {parsedCsvPreview.total}
                    </strong>{' '}
                    {parsedCsvPreview.total === 1 ? 'row' : 'rows'} ready (
                    <strong className="text-emerald-700 dark:text-emerald-300">
                      {parsedCsvPreview.newCount} new
                    </strong>
                    {parsedCsvPreview.existingMatchCount > 0 && (
                      <>
                        ,{' '}
                        <strong className="text-amber-700 dark:text-amber-300">
                          {parsedCsvPreview.existingMatchCount} existing{' '}
                          {updateExistingOnImport ? 'will update' : 'will skip'}
                        </strong>
                      </>
                    )}
                    )
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 font-mono">
                    {parsedCsvPreview.customPasswordCount} custom ·{' '}
                    {parsedCsvPreview.defaultPasswordCount} default ID pass
                  </span>
                </div>
              )}

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E4E1DA] dark:border-purple-500/25 bg-[#FAF9F7] dark:bg-[#141946]/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={updateExistingOnImport}
                  onChange={(e) => setUpdateExistingOnImport(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-purple-400/50 bg-white dark:bg-[#0E1132] accent-[#7C3AED] cursor-pointer"
                />
                <span className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                  <strong className="text-slate-900 dark:text-white block">
                    Update existing students (details &amp; password)
                  </strong>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Matching Student IDs will be updated with provided columns.
                    Blank password cells preserve their current password.
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCsvModal(false);
                    setCsvFileName(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#F3F1EC] dark:bg-[#141946] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={parsedCsvPreview.total === 0}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {parsedCsvPreview.total > 0
                    ? `Import ${parsedCsvPreview.total} ${parsedCsvPreview.total === 1 ? 'Row' : 'Rows'}`
                    : 'Import Rows'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
