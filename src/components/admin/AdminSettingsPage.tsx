import React, { useState, useRef, useEffect } from 'react';
import {
  Settings,
  CheckCircle2,
  Building2,
  Mail,
  Phone,
  Globe,
  MapPin,
  Clock,
  UserCheck,
  Calendar,
  Upload,
  GraduationCap,
  Trash2,
  Lock,
  KeyRound,
  AlertCircle,
  CloudDownload,
  CloudUpload,
  Download,
  RefreshCw,
  Database,
  SunMoon,
  ShieldCheck,
} from 'lucide-react';
import {
  examStore,
  summarizePlatformDataCounts,
  formatPlatformCountsSummary,
} from '../../services/examStore.ts';
import { preloadFirebaseModule } from '../../services/firebaseLoader.ts';
import { ThemePreferenceSelector } from '../common/ThemeModeToggle.tsx';
import { sanitizeClientUrl } from '../../utils/csvSafe.ts';
import { toastSuccess, toastError } from '../../services/toastStore.ts';

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const DEFAULT_IST_TIMEZONE = 'UTC+05:30 (IST / India Standard Time)';

function normalizeTimezoneValue(raw?: string): string {
  if (!raw || raw === 'UTC+05:30 (Indian Standard Time)') {
    return DEFAULT_IST_TIMEZONE;
  }
  return raw;
}

export const AdminSettingsPage: React.FC = () => {
  const state = examStore.getState();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [institutionName, setInstitutionName] = useState<string>(
    state.settings.institutionName
  );
  const [academicSession, setAcademicSession] = useState<string>(
    state.settings.academicSession || '2026 - 2027 Academic Year'
  );
  const [adminName, setAdminName] = useState<string>(state.settings.adminName);
  const [adminEmail, setAdminEmail] = useState<string>(
    state.settings.adminEmail
  );
  const [contactPhone, setContactPhone] = useState<string>(
    state.settings.contactPhone || ''
  );
  const [websiteUrl, setWebsiteUrl] = useState<string>(
    state.settings.websiteUrl || 'https://panimalar.ac.in'
  );
  const [institutionAddress, setInstitutionAddress] = useState<string>(
    state.settings.institutionAddress ||
      'Department of AI and Data Science, Panimalar Engineering College, Chennai'
  );
  const [timezone, setTimezone] = useState<string>(
    normalizeTimezoneValue(state.settings.timezone)
  );
  const [collegeLogoUrl, setCollegeLogoUrl] = useState<string>(
    state.settings.collegeLogoUrl || ''
  );
  const [privatePortalMode, setPrivatePortalMode] = useState<boolean>(
    state.settings.privatePortalMode !== false
  );
  const [hideWelcomePage, setHideWelcomePage] = useState<boolean>(
    Boolean(state.settings.hideWelcomePage)
  );
  const [blockBotsAndSocialPreviews, setBlockBotsAndSocialPreviews] =
    useState<boolean>(state.settings.blockBotsAndSocialPreviews !== false);
  const [enforceCountryRestriction, setEnforceCountryRestriction] =
    useState<boolean>(Boolean(state.settings.enforceCountryRestriction));
  const [allowedCountriesInput, setAllowedCountriesInput] = useState<string>(
    Array.isArray(state.settings.allowedCountries) &&
      state.settings.allowedCountries.length > 0
      ? state.settings.allowedCountries.join(', ')
      : 'IN'
  );
  const [logoError, setLogoError] = useState<string | null>(null);
  const [cloudSync, setCloudSync] = useState(() => examStore.getCloudSyncStatus());
  const [cloudBanner, setCloudBanner] = useState<{
    type: 'success' | 'error';
    text: string;
    canSwitchAccount?: boolean;
  } | null>(null);
  const backupImportRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    preloadFirebaseModule();
    const unsub = examStore.subscribe(() => {
      const latestLogo = examStore.getState().settings.collegeLogoUrl || '';
      setCollegeLogoUrl((prev) => (prev !== latestLogo ? latestLogo : prev));
      setCloudSync(examStore.getCloudSyncStatus());
    });
    return unsub;
  }, []);

  const currentCounts = summarizePlatformDataCounts(state);

  const handleRestoreFromFirestore = async (forceAccountPicker = false) => {
    setCloudBanner(null);
    const res = await examStore.restoreFromFirestoreCloud(forceAccountPicker);
    if (res.ok) {
      const msg = res.message || 'Restored data from Firestore Cloud.';
      toastSuccess('Cloud Restore Complete', msg);
    } else {
      const errMsg = res.error || 'Could not restore data from Firestore Cloud.';
      setCloudBanner({
        type: 'error',
        text: errMsg,
        canSwitchAccount: res.status === 'permission-denied',
      });
      toastError('Cloud Restore Failed', errMsg);
    }
  };

  const handleBackupToFirestore = async (forceAccountPicker = false) => {
    setCloudBanner(null);
    const res = await examStore.backupToFirestoreCloud(forceAccountPicker);
    if (res.ok) {
      const msg = res.message || 'Saved snapshot to Firestore Cloud.';
      toastSuccess('Cloud Backup Saved', msg);
    } else {
      const errMsg = res.error || 'Could not save backup to Firestore Cloud.';
      setCloudBanner({
        type: 'error',
        text: errMsg,
        canSwitchAccount: Boolean(
          res.error?.includes('authorized Administrator Google account') ||
            res.error?.includes('does not have Firestore Admin') ||
            res.error?.includes('cannot write to Firestore')
        ),
      });
      toastError('Cloud Backup Failed', errMsg);
    }
  };

  const handleDownloadJsonBackup = () => {
    const json = examStore.exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `examflow-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    const msg = `Downloaded full JSON backup (${formatPlatformCountsSummary(currentCounts)}).`;
    toastSuccess('Backup Exported', msg);
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCloudBanner(null);
    try {
      const text = await file.text();
      const res = await examStore.importFullBackupJson(text);
      if (res.ok) {
        const msg = res.message || 'Backup restored from JSON file.';
        toastSuccess('Backup Imported', msg);
      } else {
        const errMsg = res.error || 'Invalid JSON backup file.';
        setCloudBanner({ type: 'error', text: errMsg });
        toastError('Import Failed', errMsg);
      }
    } catch {
      const errMsg = 'Could not read the selected backup file.';
      setCloudBanner({ type: 'error', text: errMsg });
      toastError('Import Failed', errMsg);
    }
  };

  // Change Password state inside Admin Settings
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setLogoError('Please upload a PNG, JPG, or WebP image file (SVG files are not permitted).');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo image must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCollegeLogoUrl(reader.result);
        examStore.updateSettings({ collegeLogoUrl: reader.result });
        const msg =
          'Custom College Logo uploaded! Updated across Sidebar, Login Screen, Hall Tickets, and Certificates.';
        toastSuccess('Logo Updated', msg);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearLogo = () => {
    setLogoError(null);
    setCollegeLogoUrl('/assets/panimalar-crest.png');
    examStore.updateSettings({ collegeLogoUrl: '/assets/panimalar-crest.png' });
    const msg = 'Restored official Panimalar Engineering College Crest.';
    toastSuccess('Logo Reset', msg);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const safeWebsite = sanitizeClientUrl(websiteUrl);
    setWebsiteUrl(safeWebsite);
    examStore.updateSettings({
      institutionName: institutionName.trim() || state.settings.institutionName,
      academicSession: academicSession.trim(),
      adminName: adminName.trim() || state.settings.adminName,
      adminEmail: adminEmail.trim() || state.settings.adminEmail,
      contactPhone: contactPhone.trim(),
      websiteUrl: safeWebsite,
      institutionAddress: institutionAddress.trim(),
      timezone: normalizeTimezoneValue(timezone),
      collegeLogoUrl,
    });
    const msg =
      'General institution details and official college logo saved across all portals, Hall Tickets, and Certificates.';
    toastSuccess('Settings Saved', msg);
  };

  const handleSavePrivacySettings = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCountries = Array.from(
      new Set(
        allowedCountriesInput
          .split(/[\s,;]+/)
          .map((c) => c.trim().toUpperCase())
          .filter((c) => /^[A-Z]{2}$/.test(c))
      )
    );
    const finalCountries = parsedCountries.length > 0 ? parsedCountries : ['IN'];
    setAllowedCountriesInput(finalCountries.join(', '));
    examStore.updateSettings({
      privatePortalMode,
      hideWelcomePage,
      blockBotsAndSocialPreviews,
      enforceCountryRestriction,
      allowedCountries: finalCountries,
    });
    toastSuccess(
      'Privacy Controls Saved',
      'Portal visibility and security rules updated on the server.'
    );
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.trim().length < 8) {
      const msg = 'New administrator password must be at least 8 characters long.';
      setPasswordError(msg);
      toastError('Password Update Failed', msg);
      return;
    }

    const res = await examStore.changeAdminPasswordAsync(
      currentPassword.trim(),
      newPassword.trim(),
      confirmPassword.trim()
    );
    if (!res.success) {
      const errMsg = res.error || 'Failed to update administrator password.';
      setPasswordError(errMsg);
      toastError('Password Update Failed', errMsg);
      return;
    }

    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    const successMsg =
      'Administrator password updated and hashed securely on the server!';
    setPasswordSuccess(successMsg);
    toastSuccess('Password Changed', successMsg);
  };

  return (
    <div className="space-y-6 max-w-[1480px] w-full mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Settings className="w-6 h-6 text-blue-600" />
            <h1 className="text-2xl font-extrabold text-slate-900">
              General Settings
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Configure your Official College / University Logo, General
            Institutional Details, and Administrator Password.
          </p>
        </div>
      </div>

      {/* Interface Appearance (Light & Dark Mode) Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <SunMoon className="w-5 h-5 text-violet-600 dark:text-purple-400" />
            <h2 className="text-base font-extrabold text-slate-900">
              Interface Appearance (Light &amp; Dark Mode)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Choose whether ExamFlow matches your device setting automatically or stays in Crisp Ivory Light or Amethyst Midnight Dark mode. Code editors remain dark during live exams for syntax contrast.
          </p>
        </div>

        <ThemePreferenceSelector />
      </div>

      {/* Privacy & Access Security Controls Card */}
      <form
        onSubmit={handleSavePrivacySettings}
        className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-5"
      >
        <div className="pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-base font-extrabold text-slate-900">
              Privacy &amp; Access Security Controls
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Keep ExamFlow private to authorized institutional users, prevent search engine indexing, and block social media link previewers (Facebook, Instagram, WhatsApp) and automated bots.
          </p>
        </div>

        <div className="space-y-4">
          <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/70 cursor-pointer">
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-slate-900">
                Private Portal Data Protection (Recommended)
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Keeps student/exam counts, personal contact details, and runtime metadata hidden from unauthenticated visitors while clearly marking the portal as authorized-access only.
              </p>
            </div>
            <input
              type="checkbox"
              checked={privatePortalMode}
              onChange={(e) => setPrivatePortalMode(e.target.checked)}
              className="mt-1 h-4 w-4 accent-violet-600 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/70 cursor-pointer">
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-slate-900">
                Direct Sign-In Gate (Hide Welcome Page)
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Optional: skips the Welcome Page and sends unauthenticated visitors straight to the Sign-In screen. Leave off to keep the Welcome Page visible.
              </p>
            </div>
            <input
              type="checkbox"
              checked={hideWelcomePage}
              onChange={(e) => setHideWelcomePage(e.target.checked)}
              className="mt-1 h-4 w-4 accent-violet-600 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/70 cursor-pointer">
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-slate-900">
                Block Search Crawlers &amp; Social Media Preview Bots (Facebook / Instagram / Meta)
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Enforces <code className="font-mono">robots.txt (Disallow: /)</code>, <code className="font-mono">noindex</code> and <code className="font-mono">no-referrer</code> headers, and rejects social preview scrapers and automated scanners with HTTP 403.
              </p>
            </div>
            <input
              type="checkbox"
              checked={blockBotsAndSocialPreviews}
              onChange={(e) => setBlockBotsAndSocialPreviews(e.target.checked)}
              className="mt-1 h-4 w-4 accent-violet-600 shrink-0"
            />
          </label>

          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-1">
                <div className="text-xs font-extrabold text-slate-900">
                  Restrict Access by Country (Optional Geo-Filter)
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Blocks requests whose cloud proxy country header is outside your allowed ISO country codes (for example, <strong className="text-slate-700">IN</strong> for India only). Leave off if authorized users sign in via VPNs or international networks.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enforceCountryRestriction}
                onChange={(e) => setEnforceCountryRestriction(e.target.checked)}
                className="mt-1 h-4 w-4 accent-violet-600 shrink-0"
              />
            </label>

            {enforceCountryRestriction && (
              <div className="pt-1">
                <label
                  htmlFor="setting-allowed-countries"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Allowed Country Codes (2-letter ISO codes, comma-separated)
                </label>
                <input
                  id="setting-allowed-countries"
                  type="text"
                  value={allowedCountriesInput}
                  onChange={(e) => setAllowedCountriesInput(e.target.value)}
                  placeholder="IN"
                  className="w-full sm:max-w-xs px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono uppercase text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 cursor-pointer"
          >
            Save Privacy &amp; Security Settings
          </button>
        </div>
      </form>

      {/* Cloud Backup & Data Restore Card (Firestore + JSON) */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                Cloud Backup &amp; Data Restore (Firestore + JSON)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Restore your previous students, subjects, exams, questions, attempts, and certificates
              from Firestore Cloud Backup (sign in with your{' '}
              <span className="font-semibold text-slate-700">
                authorized Administrator Google account
              </span>
              ) or keep an offline JSON backup copy.
            </p>
          </div>
          <div className="text-xs font-semibold text-slate-600 shrink-0">
            Active Data: <span className="text-slate-900 font-bold">{formatPlatformCountsSummary(currentCounts)}</span>
          </div>
        </div>

        {(cloudBanner || cloudSync.error || cloudSync.message) && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
              cloudBanner?.type === 'error' || (!cloudBanner && cloudSync.error)
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {cloudBanner?.type === 'error' || (!cloudBanner && cloudSync.error) ? (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>
                {cloudBanner?.text || cloudSync.error || cloudSync.message}
              </span>
            </div>
            <div className="flex items-center gap-3">
              {cloudBanner?.canSwitchAccount && (
                <button
                  type="button"
                  onClick={() => void handleRestoreFromFirestore(true)}
                  className="text-xs font-bold underline cursor-pointer"
                >
                  Switch Google Account
                </button>
              )}
              {cloudBanner && (
                <button
                  type="button"
                  onClick={() => setCloudBanner(null)}
                  className="text-xs font-bold underline cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
          <div className="space-y-1 text-xs">
            <div className="font-bold text-slate-900">
              {cloudSync.connected && cloudSync.email
                ? `Connected to Firestore Cloud as ${cloudSync.email}`
                : 'Google Cloud Sync Not Connected Yet'}
            </div>
            <p className="text-[11px] text-slate-500">
              {cloudSync.lastCloudSyncedAt
                ? `Last cloud snapshot timestamp: ${new Date(cloudSync.lastCloudSyncedAt).toLocaleString()}`
                : 'Once connected, every Admin update automatically mirrors to Firestore so data survives container restarts and redeployments.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={cloudSync.isRestoring}
              onClick={() => void handleRestoreFromFirestore(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {cloudSync.isRestoring ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudDownload className="w-3.5 h-3.5" />
              )}
              {cloudSync.isRestoring ? 'Restoring...' : 'Restore Last Data from Firestore'}
            </button>

            <button
              type="button"
              disabled={cloudSync.isBackingUp}
              onClick={() => void handleBackupToFirestore(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {cloudSync.isBackingUp ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {cloudSync.isBackingUp ? 'Backing Up...' : 'Backup Now to Firestore'}
            </button>

            <button
              type="button"
              onClick={handleDownloadJsonBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON Backup
            </button>

            <input
              ref={backupImportRef}
              type="file"
              accept=".json,application/json"
              aria-label="Import ExamFlow JSON Backup"
              onChange={handleImportJsonBackup}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON Backup
            </button>
          </div>
        </div>
      </div>

      {/* Official College / University Logo Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="pb-4 border-b border-slate-100">
          <h2 className="text-base font-extrabold text-slate-900">
            Official College / University Logo
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload your institution logo to display across the Sidebar, Login
            Screen, Student Hall Tickets, and Official Certificates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/60">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-800 flex items-center justify-center text-white shadow-md overflow-hidden shrink-0 border border-slate-200">
            {collegeLogoUrl ? (
              <img
                src={collegeLogoUrl}
                alt="Custom College Logo"
                className="w-full h-full object-contain bg-white p-1"
              />
            ) : (
              <GraduationCap className="w-8 h-8" />
            )}
          </div>

          <div className="flex-1 min-w-[200px] space-y-2">
            <div className="text-xs font-bold text-slate-900">
              {collegeLogoUrl
                ? 'Custom College Emblem Active'
                : 'Default ExamFlow Academic Crest'}
            </div>
            <p className="text-[11px] text-slate-500">
              Upload PNG, JPG, or WebP emblem up to 2 MB (recommended square 120×120px).
            </p>
            {logoError && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{logoError}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Upload College Logo"
                onChange={handleLogoFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Logo Image
              </button>
              {collegeLogoUrl && (
                <button
                  type="button"
                  onClick={handleClearLogo}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset Logo
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* General Institution Details Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6"
      >
        <div className="pb-4 border-b border-slate-100">
          <h2 className="text-base font-extrabold text-slate-900">
            General Institution Details
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            These details appear across student portals, Hall Tickets, result
            transcripts, and official achievement certificates.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="sm:col-span-2">
            <label
              htmlFor="setting-institution-name"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Building2 className="w-3.5 h-3.5 text-blue-600" />
              Institution / University Name
            </label>
            <input
              id="setting-institution-name"
              type="text"
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              placeholder="Enter institution name"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-academic-session"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-blue-600" />
              Academic Session / Term
            </label>
            <input
              id="setting-academic-session"
              type="text"
              value={academicSession}
              onChange={(e) => setAcademicSession(e.target.value)}
              placeholder="e.g., 2026 - 2027 Academic Year"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-timezone"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              Default Institutional Timezone
            </label>
            <select
              id="setting-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            >
              <option value="UTC-08:00 (Pacific Time)">
                UTC-08:00 (Pacific Time)
              </option>
              <option value="UTC-05:00 (Eastern Time)">
                UTC-05:00 (Eastern Time)
              </option>
              <option value="UTC+00:00 (GMT / London)">
                UTC+00:00 (GMT / London)
              </option>
              <option value="UTC+05:30 (IST / India Standard Time)">
                UTC+05:30 (IST / India Standard Time)
              </option>
              <option value="UTC+08:00 (Singapore / CST)">
                UTC+08:00 (Singapore / CST)
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="setting-admin-name"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
              Chief Examination Officer Name
            </label>
            <input
              id="setting-admin-name"
              type="text"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="Enter administrator full name"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-admin-email"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Mail className="w-3.5 h-3.5 text-blue-600" />
              Administrator Contact Email
            </label>
            <input
              id="setting-admin-email"
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="admin@institution.edu"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              This email is also authorized for Administrator login and Forgot Password OTP email delivery.
            </p>
          </div>

          <div>
            <label
              htmlFor="setting-contact-phone"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Phone className="w-3.5 h-3.5 text-blue-600" />
              Examination Helpdesk Phone
            </label>
            <input
              id="setting-contact-phone"
              type="text"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="Optional institutional helpdesk number"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-website-url"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              Official Portal Website URL
            </label>
            <input
              id="setting-website-url"
              type="text"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://exams.panimalar.ac.in"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Supports custom HTTPS institutional domains (e.g. https://exams.panimalar.ac.in) once pointed via DNS.
            </p>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="setting-address"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-600" />
              Institution Campus / Mailing Address
            </label>
            <input
              id="setting-address"
              type="text"
              value={institutionAddress}
              onChange={(e) => setInstitutionAddress(e.target.value)}
              placeholder="Enter campus address"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer"
          >
            Save General Settings
          </button>
        </div>
      </form>

      {/* Change Admin Password Card (Inside Admin Settings Page) */}
      <form
        onSubmit={handleChangeAdminPassword}
        className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6"
      >
        <div className="pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-extrabold text-slate-900">
              Change Password
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Update the Administrator login password using your current password
            and a new password. Changes sync permanently across all devices.
          </p>
        </div>

        {passwordError && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{passwordError}</span>
          </div>
        )}

        {passwordSuccess && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{passwordSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setPasswordSuccess(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <label
              htmlFor="setting-current-password"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              Current Password
            </label>
            <input
              id="setting-current-password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-new-password"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              New Password
            </label>
            <input
              id="setting-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="setting-confirm-password"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              Confirm New Password
            </label>
            <input
              id="setting-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer"
          >
            Change Password
          </button>
        </div>
      </form>
    </div>
  );
};

