import React, { useMemo, useState, useRef } from 'react';
import {
  UserPlus,
  Upload,
  Search,
  Edit3,
  KeyRound,
  Trash2,
  Download,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  Power,
  Users,
  BookOpen,
  History,
  FileSpreadsheet,
} from 'lucide-react';
import {
  examStore,
  SECTION_OPTIONS,
  type FacultyMember,
} from '../../services/examStore.ts';
import {
  buildSampleFacultyCsv,
  parseFacultyCsvText,
} from '../../utils/facultyImport.ts';
import { escapeCsvCell } from '../../utils/csvSafe.ts';

interface FacultyFormState {
  staffId: string;
  name: string;
  email: string;
  password: string;
  department: string;
  designation: string;
  assignedSubjectIds: string[];
  assignedSections: string[];
  status: 'Active' | 'Inactive';
}

const EMPTY_FORM: FacultyFormState = {
  staffId: '',
  name: '',
  email: '',
  password: '',
  department: 'AI & Data Science',
  designation: 'Assistant Professor',
  assignedSubjectIds: [],
  assignedSections: [],
  status: 'Active',
};

export const FacultyManagement: React.FC = () => {
  const state = examStore.getState();
  const facultyList = state.faculty || [];
  const subjects = state.subjects || [];
  const auditLogs = state.staffAuditLogs || [];

  const [activeView, setActiveView] = useState<'directory' | 'audit'>('directory');
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingFacultyId, setEditingFacultyId] = useState<string | null>(null);
  const [form, setForm] = useState<FacultyFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset Password modal
  const [resetTarget, setResetTarget] = useState<FacultyMember | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  // Inline Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Bulk CSV Import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [updateExistingOnImport, setUpdateExistingOnImport] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const subjectById = useMemo(() => {
    const map = new Map<string, (typeof subjects)[number]>();
    for (const s of subjects) map.set(s.id, s);
    return map;
  }, [subjects]);

  const parsedImport = useMemo(
    () => parseFacultyCsvText(csvText, subjects),
    [csvText, subjects]
  );

  const filteredFaculty = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return facultyList.filter((f) => {
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (subjectFilter !== 'all' && !(f.assignedSubjectIds || []).includes(subjectFilter)) {
        return false;
      }
      if (sectionFilter !== 'all' && !(f.assignedSections || []).includes(sectionFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.staffId.toLowerCase().includes(q) ||
        f.email.toLowerCase().includes(q) ||
        (f.designation || '').toLowerCase().includes(q)
      );
    });
  }, [facultyList, searchQuery, subjectFilter, sectionFilter, statusFilter]);

  const activeCount = facultyList.filter((f) => f.status === 'Active').length;
  const coveredSubjectsCount = useMemo(() => {
    const set = new Set<string>();
    for (const f of facultyList) {
      if (f.status === 'Active') {
        for (const sid of f.assignedSubjectIds || []) set.add(sid);
      }
    }
    return set.size;
  }, [facultyList]);

  const openAddModal = () => {
    setEditingFacultyId(null);
    setForm({
      ...EMPTY_FORM,
      assignedSubjectIds: subjects.length > 0 ? [subjects[0].id] : [],
      assignedSections: ['A'],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (member: FacultyMember) => {
    setEditingFacultyId(member.id);
    setForm({
      staffId: member.staffId,
      name: member.name,
      email: member.email,
      password: '',
      department: member.department || 'AI & Data Science',
      designation: member.designation || 'Assistant Professor',
      assignedSubjectIds: [...(member.assignedSubjectIds || [])],
      assignedSections: [...(member.assignedSections || [])],
      status: member.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const toggleFormSubject = (subjectId: string) => {
    setForm((prev) => {
      const exists = prev.assignedSubjectIds.includes(subjectId);
      return {
        ...prev,
        assignedSubjectIds: exists
          ? prev.assignedSubjectIds.filter((id) => id !== subjectId)
          : [...prev.assignedSubjectIds, subjectId],
      };
    });
  };

  const toggleFormSection = (section: string) => {
    setForm((prev) => {
      const exists = prev.assignedSections.includes(section);
      return {
        ...prev,
        assignedSections: exists
          ? prev.assignedSections.filter((s) => s !== section)
          : [...prev.assignedSections, section],
      };
    });
  };

  const handleSaveFaculty = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanStaffId = form.staffId.trim().toUpperCase();
    const cleanName = form.name.trim();
    const cleanEmail = form.email.trim().toLowerCase();
    const cleanPass = form.password.trim();

    if (!cleanStaffId) {
      setFormError('Staff ID is required (e.g., FAC-AI-101).');
      return;
    }
    if (!cleanName) {
      setFormError('Full name is required.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Please enter a valid institutional email address.');
      return;
    }
    if (!editingFacultyId && cleanPass.length < 4) {
      setFormError('Initial password must be at least 4 characters.');
      return;
    }
    if (editingFacultyId && cleanPass && cleanPass.length < 4) {
      setFormError('New password must be at least 4 characters.');
      return;
    }
    if (form.assignedSubjectIds.length === 0) {
      setFormError('Assign at least one subject to this faculty member.');
      return;
    }
    if (form.assignedSections.length === 0) {
      setFormError('Assign at least one section (A–L) to this faculty member.');
      return;
    }

    const duplicate = facultyList.find(
      (f) =>
        f.id !== editingFacultyId &&
        (f.staffId.trim().toUpperCase() === cleanStaffId ||
          f.email.trim().toLowerCase() === cleanEmail)
    );
    if (duplicate) {
      setFormError(
        `Another faculty account already uses Staff ID "${duplicate.staffId}" or email "${duplicate.email}".`
      );
      return;
    }

    if (editingFacultyId) {
      examStore.updateFaculty(editingFacultyId, {
        staffId: cleanStaffId,
        name: cleanName,
        email: cleanEmail,
        department: form.department.trim() || 'AI & Data Science',
        designation: form.designation.trim() || 'Assistant Professor',
        assignedSubjectIds: form.assignedSubjectIds,
        assignedSections: form.assignedSections,
        status: form.status,
        ...(cleanPass ? { password: cleanPass } : {}),
      });
      setBanner({
        type: 'success',
        text: `Updated faculty account for ${cleanName} (${cleanStaffId}).`,
      });
    } else {
      examStore.addFaculty({
        staffId: cleanStaffId,
        name: cleanName,
        email: cleanEmail,
        password: cleanPass,
        department: form.department.trim() || 'AI & Data Science',
        designation: form.designation.trim() || 'Assistant Professor',
        assignedSubjectIds: form.assignedSubjectIds,
        assignedSections: form.assignedSections,
        status: form.status,
      });
      setBanner({
        type: 'success',
        text: `Created Subject Faculty account for ${cleanName} (${cleanStaffId}).`,
      });
    }

    setModalOpen(false);
  };

  const handleConfirmPasswordReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const clean = newPasswordInput.trim();
    if (clean.length < 4) {
      setResetError('New password must be at least 4 characters long.');
      return;
    }
    const ok = examStore.resetFacultyPassword(resetTarget.id, clean);
    if (!ok) {
      setResetError('Could not update password. Please try again.');
      return;
    }
    setBanner({
      type: 'success',
      text: `Password reset for ${resetTarget.name} (${resetTarget.staffId}). Existing active sessions have been signed out.`,
    });
    setResetTarget(null);
    setNewPasswordInput('');
    setResetError(null);
  };

  const handleDownloadSampleCsv = () => {
    const content = buildSampleFacultyCsv(subjects);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'examflow_faculty_import_template.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportFacultyCsv = () => {
    if (filteredFaculty.length === 0) return;
    const headers = [
      'Staff ID',
      'Full Name',
      'Email',
      'Department',
      'Designation',
      'Assigned Subjects',
      'Sections',
      'Status',
    ];
    const rows = filteredFaculty.map((member) => {
      const subjectLabels = (member.assignedSubjectIds || [])
        .map((id) => {
          const s = subjectById.get(id);
          return s ? `${s.code} (${s.name})` : id;
        })
        .join('; ');
      return [
        member.staffId,
        member.name,
        member.email,
        member.department || '',
        member.designation || '',
        subjectLabels,
        (member.assignedSections || []).join('; '),
        member.status,
      ].map(escapeCsvCell);
    });
    const csvContent = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `examflow_faculty_directory_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setBanner({
      type: 'success',
      text: `Exported ${filteredFaculty.length} faculty account(s) to CSV.`,
    });
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunBulkImport = () => {
    if (parsedImport.validRows.length === 0) return;
    const summary = examStore.bulkImportFaculty(parsedImport.validRows, {
      updateExisting: updateExistingOnImport,
    });
    setBanner({
      type: 'success',
      text: `Bulk faculty import completed: ${summary.added} added, ${summary.updated} updated, ${summary.skipped} skipped.`,
    });
    setImportModalOpen(false);
    setCsvText('');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Faculty Access &amp; Assignments
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            Create Subject Faculty viewer accounts and assign strict read-only subject and section (A–L) access scopes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={filteredFaculty.length === 0}
            onClick={handleExportFacultyCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#11153A] hover:bg-[#F3F1EC] dark:hover:bg-[#191E4D] disabled:opacity-50 border border-[#E4E1DA] dark:border-purple-500/30 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvText('');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#11153A] hover:bg-[#F3F1EC] dark:hover:bg-[#191E4D] border border-[#E4E1DA] dark:border-purple-500/30 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk CSV Import
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] dark:from-[#8B5CF6] dark:to-[#6366F1] hover:from-[#6D28D9] hover:to-[#4338CA] text-white text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Faculty
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/12 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-500/12 border-rose-200 dark:border-rose-500/35 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/25 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Total Faculty</span>
            <Users className="w-4 h-4 text-violet-600 dark:text-purple-400" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {facultyList.length}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/25 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active Accounts</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {activeCount}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/25 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Subjects Covered</span>
            <BookOpen className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {coveredSubjectsCount}
            <span className="text-xs font-medium text-slate-400 ml-1">
              / {subjects.length}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/25 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Staff Audit Events</span>
            <History className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {auditLogs.length}
          </div>
        </div>
      </div>

      {/* View Switcher & Filters */}
      <div className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/25 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-xl bg-[#F3F1EC] dark:bg-[#141840] border border-[#E4E1DA] dark:border-purple-500/25 w-fit">
            <button
              type="button"
              onClick={() => setActiveView('directory')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                activeView === 'directory'
                  ? 'bg-white dark:bg-[#232864] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Faculty Directory ({facultyList.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('audit')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                activeView === 'audit'
                  ? 'bg-white dark:bg-[#232864] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Staff Audit Log ({auditLogs.length})
            </button>
          </div>

          {activeView === 'directory' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Staff ID, name, or email..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/30 bg-[#FAF9F7] dark:bg-[#0A0D27] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-violet-600 dark:focus:border-purple-400"
                />
              </div>

              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                aria-label="Filter by subject"
                className="px-3 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/30 bg-[#FAF9F7] dark:bg-[#0A0D27] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                <option value="all">All Subjects</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>

              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                aria-label="Filter by section"
                className="px-3 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/30 bg-[#FAF9F7] dark:bg-[#0A0D27] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                <option value="all">All Sections</option>
                {SECTION_OPTIONS.map((sec) => (
                  <option key={sec} value={sec}>
                    Section {sec}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive')
                }
                aria-label="Filter by status"
                className="px-3 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/30 bg-[#FAF9F7] dark:bg-[#0A0D27] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          )}
        </div>

        {activeView === 'directory' ? (
          filteredFaculty.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-3">
              <Users className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {facultyList.length === 0
                  ? 'No Subject Faculty accounts yet'
                  : 'No faculty match your current filters'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {facultyList.length === 0
                  ? 'Add individual Subject Faculty accounts or upload a CSV roster to grant read-only access to exams, students, results, and retake records by subject and section.'
                  : 'Try clearing your search text or selecting a different subject or section filter.'}
              </p>
              {facultyList.length === 0 && (
                <div className="flex items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Add First Faculty Member
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#161B47] hover:bg-[#E7E4DC] dark:hover:bg-[#1F255E] text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                  >
                    Import from CSV
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E1DA] dark:border-purple-500/20 bg-[#FAF9F7] dark:bg-[#0B0E2A] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-5">Faculty Member</th>
                    <th className="py-3 px-4">Assigned Subjects</th>
                    <th className="py-3 px-4">Sections</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE6] dark:divide-purple-500/15 text-xs">
                  {filteredFaculty.map((member) => {
                    const resolvedSubs = (member.assignedSubjectIds || [])
                      .map((id) => subjectById.get(id))
                      .filter(Boolean);
                    const isConfirmingDelete = confirmDeleteId === member.id;
                    return (
                      <tr
                        key={member.id}
                        className="hover:bg-[#FAF9F7]/80 dark:hover:bg-[#13173F]/60 transition-colors"
                      >
                        <td className="py-3.5 px-5 align-top">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {member.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-semibold text-violet-700 dark:text-purple-300">
                              {member.staffId}
                            </span>
                            <span>·</span>
                            <span>{member.designation || 'Faculty'}</span>
                            <span>·</span>
                            <span>{member.email}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top max-w-[260px]">
                          {resolvedSubs.length > 0 ? (
                            <div className="text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
                              {resolvedSubs
                                .map((s) => `${s!.code} (${s!.name})`)
                                .join(' · ')}
                            </div>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              No subjects assigned
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            {(member.assignedSections || []).length > 0
                              ? member.assignedSections.join(', ')
                              : '—'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span
                            className={`inline-flex items-center gap-1.5 font-bold ${
                              member.status === 'Active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                member.status === 'Active'
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-400'
                              }`}
                            />
                            {member.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 align-top text-right">
                          {isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  examStore.deleteFaculty(member.id);
                                  setConfirmDeleteId(null);
                                  setBanner({
                                    type: 'success',
                                    text: `Removed faculty account ${member.name} (${member.staffId}).`,
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 rounded-lg bg-[#F3F1EC] dark:bg-[#191E4D] text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(member)}
                                title="Edit faculty assignment"
                                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-violet-700 dark:hover:text-purple-300 hover:bg-violet-50 dark:hover:bg-purple-500/15 transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(member);
                                  setNewPasswordInput('');
                                  setResetError(null);
                                }}
                                title="Reset password"
                                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 hover:bg-cyan-50 dark:hover:bg-cyan-500/15 transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = examStore.toggleFacultyStatus(member.id);
                                  if (updated) {
                                    setBanner({
                                      type: 'success',
                                      text: `${updated.name} is now ${updated.status}.${
                                        updated.status === 'Inactive'
                                          ? ' Active sessions have been revoked.'
                                          : ''
                                      }`,
                                    });
                                  }
                                }}
                                title={
                                  member.status === 'Active'
                                    ? 'Deactivate account'
                                    : 'Activate account'
                                }
                                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/15 transition-colors cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(member.id)}
                                title="Delete faculty account"
                                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : auditLogs.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2">
            <History className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              No staff audit events recorded yet
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Administrative actions (exam creation, grading, retake approvals, and faculty account changes) will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E1DA] dark:border-purple-500/20 bg-[#FAF9F7] dark:bg-[#0B0E2A] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">Staff Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6] dark:divide-purple-500/15 text-xs">
                {auditLogs.slice(0, 60).map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-[#FAF9F7]/80 dark:hover:bg-[#13173F]/60 transition-colors"
                  >
                    <td className="py-3 px-5 font-semibold text-slate-900 dark:text-white">
                      {entry.actorName}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 capitalize">
                      {entry.actorRole === 'admin' ? 'Super Admin' : 'Subject Faculty'}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">
                      {entry.action}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {entry.target || '—'}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {entry.timestamp
                        ? new Date(entry.timestamp).toLocaleString()
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Faculty Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/35 shadow-2xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingFacultyId ? 'Edit Subject Faculty Account' : 'Add Subject Faculty Account'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Faculty will have view-only access to exams, questions, students, results, violations, and retake records matching both their assigned subjects and sections.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFaculty} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Staff ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.staffId}
                    onChange={(e) => setForm({ ...form, staffId: e.target.value })}
                    placeholder="e.g. FAC-AI-101"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Dr. Kavitha Sundaram"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Institutional Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="name@panimalar.ac.in"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {editingFacultyId
                      ? 'New Password (leave blank to keep current)'
                      : 'Initial Password *'}
                  </label>
                  <input
                    type="password"
                    required={!editingFacultyId}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={
                      editingFacultyId
                        ? 'Leave blank to keep unchanged'
                        : 'Min 4 characters'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Department
                  </label>
                  <input
                    type="text"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: e.target.value })}
                    placeholder="Assistant Professor"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Account Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as 'Active' | 'Inactive',
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Assigned Subjects Multi-Select */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Assigned Subjects ({form.assignedSubjectIds.length} selected) *
                  </label>
                  <div className="flex items-center gap-3 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          assignedSubjectIds: subjects.map((s) => s.id),
                        }))
                      }
                      className="text-violet-700 dark:text-purple-300 hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, assignedSubjectIds: [] }))
                      }
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-3 rounded-xl border border-[#E4E1DA] dark:border-purple-500/25 bg-[#FAF9F7] dark:bg-[#090D24]">
                  {subjects.length === 0 ? (
                    <div className="sm:col-span-2 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      No subjects have been created yet. Add subjects in the{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        Subjects
                      </strong>{' '}
                      workspace first so you can assign them to faculty accounts.
                    </div>
                  ) : (
                    subjects.map((sub) => {
                      const checked = form.assignedSubjectIds.includes(sub.id);
                      return (
                        <label
                          key={sub.id}
                          className={`flex items-start gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-violet-50 dark:bg-purple-500/15 border-violet-300 dark:border-purple-400/45'
                              : 'bg-white dark:bg-[#0E1132] border-[#E4E1DA] dark:border-purple-500/20 hover:border-violet-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFormSubject(sub.id)}
                            className="mt-0.5 accent-violet-600"
                          />
                          <div className="text-xs leading-tight">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {sub.code}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                              {sub.name}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Assigned Sections A–L Grid */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Assigned Sections A–L ({form.assignedSections.length} selected) *
                  </label>
                  <div className="flex items-center gap-3 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          assignedSections: [...SECTION_OPTIONS],
                        }))
                      }
                      className="text-violet-700 dark:text-purple-300 hover:underline cursor-pointer"
                    >
                      All A–L
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, assignedSections: [] }))
                      }
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                  {SECTION_OPTIONS.map((sec) => {
                    const selected = form.assignedSections.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => toggleFormSection(sec)}
                        className={`py-2 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-violet-600 border-violet-600 text-white'
                            : 'bg-[#FAF9F7] dark:bg-[#090D24] border-[#E4E1DA] dark:border-purple-500/25 text-slate-700 dark:text-slate-300 hover:border-violet-400'
                        }`}
                      >
                        {sec}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E4E1DA] dark:border-purple-500/20">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#161B47] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  {editingFacultyId ? 'Save Changes' : 'Create Faculty Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/35 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Reset Password — {resetTarget.name}
              </h2>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmPasswordReset} className="p-6 space-y-4">
              {resetError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 text-xs text-rose-700 dark:text-rose-200">
                  {resetError}
                </div>
              )}
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Setting a new password for{' '}
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {resetTarget.staffId}
                </span>{' '}
                immediately revokes any active browser sessions for this faculty account.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  New Password (min 4 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Enter new faculty password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#090D24] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#161B47] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/35 shadow-2xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-violet-600 dark:text-purple-400" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Bulk Import Subject Faculty (CSV)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Upload or paste CSV rows with Subject Codes (separated by ;) and Sections (A;B or A-C or ALL).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#161B47] hover:bg-[#E7E4DC] dark:hover:bg-[#1F255E] text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose CSV File
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/30 bg-white dark:bg-[#0B0E2A] hover:bg-[#FAF9F7] text-xs font-bold text-violet-700 dark:text-purple-300 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Template
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updateExistingOnImport}
                    onChange={(e) => setUpdateExistingOnImport(e.target.checked)}
                    className="accent-violet-600"
                  />
                  Update existing accounts on Staff ID / Email match
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  CSV Data (Staff ID, Full Name, Email, Password, Department, Designation, Subject Codes, Sections)
                </label>
                <textarea
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="Paste CSV rows here or click Choose CSV File above..."
                  className="w-full p-3 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-[#FAF9F7] dark:bg-[#090D24] font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600"
                />
              </div>

              {csvText.trim() && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Valid rows ready: {parsedImport.validRows.length}
                    </span>
                    {parsedImport.errors.length > 0 && (
                      <span className="text-rose-600 dark:text-rose-400">
                        Rows with errors: {parsedImport.errors.length}
                      </span>
                    )}
                  </div>

                  {parsedImport.errors.length > 0 && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 p-3 space-y-1.5 max-h-32 overflow-y-auto">
                      {parsedImport.errors.map((err) => (
                        <div
                          key={`${err.rowNumber}-${err.message}`}
                          className="text-[11px] text-rose-800 dark:text-rose-200"
                        >
                          <strong className="font-mono">Row {err.rowNumber}</strong>
                          {err.staffId ? ` (${err.staffId})` : ''}: {err.message}
                        </div>
                      ))}
                    </div>
                  )}

                  {parsedImport.validRows.length > 0 && (
                    <div className="rounded-xl border border-[#E4E1DA] dark:border-purple-500/25 overflow-x-auto max-h-48">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-[#FAF9F7] dark:bg-[#0B0E2A] border-b border-[#E4E1DA] dark:border-purple-500/20 text-slate-500 dark:text-slate-400 font-bold">
                            <th className="py-2 px-3">Staff ID</th>
                            <th className="py-2 px-3">Name &amp; Email</th>
                            <th className="py-2 px-3">Subjects</th>
                            <th className="py-2 px-3">Sections</th>
                            <th className="py-2 px-3">Password</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFECE6] dark:divide-purple-500/15">
                          {parsedImport.validRows.map((row) => (
                            <tr key={row.rowNumber}>
                              <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-white">
                                {row.staffId}
                              </td>
                              <td className="py-2 px-3 text-slate-700 dark:text-slate-300">
                                {row.name} · {row.email}
                              </td>
                              <td className="py-2 px-3 font-mono text-violet-700 dark:text-purple-300">
                                {row.resolvedSubjectCodes.join(', ')}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-200">
                                {row.assignedSections.join(', ')}
                              </td>
                              <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                                {row.hasCustomPassword ? 'Custom' : 'Default (Staff ID)'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E4E1DA] dark:border-purple-500/20">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#161B47] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={parsedImport.validRows.length === 0}
                  onClick={handleRunBulkImport}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  Import {parsedImport.validRows.length} Valid Account
                  {parsedImport.validRows.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
