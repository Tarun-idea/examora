import React, { useState, useEffect } from 'react';
import {
  GraduationCap,
  Settings,
  UserCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Send,
  KeyRound,
  RefreshCw,
  X,
  Zap,
  Trophy,
  Briefcase,
} from 'lucide-react';
import { examStore } from '../../services/examStore.ts';
import {
  getLoadedFirebaseModule,
  loadFirebaseModule,
  preloadFirebaseModule,
} from '../../services/firebaseLoader.ts';
import { InstitutionalHeaderBrand } from '../common/InstitutionalHeaderBrand.tsx';
import { ThemeModeToggle } from '../common/ThemeModeToggle.tsx';
import { useThemeMode } from '../../utils/uiThemes.ts';

function suggestCorrectedEmail(rawEmail: string): string | null {
  const clean = rawEmail.trim().toLowerCase();
  const match = clean.match(/^([^@\s]+)@([a-z0-9.-]+)$/);
  if (!match) return null;
  const [, local, domain] = match;
  const gmailTypos = new Set([
    'gmai.com',
    'gmial.com',
    'gmal.com',
    'gamil.com',
    'gmali.com',
    'gmail.co',
    'gmail.con',
    'gmail.cm',
    'gmail.om',
    'gnail.com',
  ]);
  if (gmailTypos.has(domain)) {
    return `${local}@gmail.com`;
  }
  return null;
}

interface AuthPageProps {
  initialRole?: 'admin' | 'faculty' | 'student';
  isPrivatePortal?: boolean;
  canReturnToWelcome?: boolean;
  onBackToWelcome: () => void;
  onSuccess: (role: 'admin' | 'faculty' | 'student') => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialRole = 'admin',
  isPrivatePortal = true,
  canReturnToWelcome = true,
  onBackToWelcome,
  onSuccess,
}) => {
  const { isDarkMode } = useThemeMode();
  const state = examStore.getState();
  const collegeLogoUrl = state.settings.collegeLogoUrl || '';
  const institutionName = state.settings.institutionName;
  const activeSettingsAdminEmail = state.settings.adminEmail || '';

  const [role, setRole] = useState<'admin' | 'faculty' | 'student'>(initialRole);
  const [identifier, setIdentifier] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Server Admin Auth Status (first-run setup detection + SMTP availability)
  const [needsInitialSetup, setNeedsInitialSetup] = useState<boolean>(false);
  const [smtpConfigured, setSmtpConfigured] = useState<boolean>(false);
  const [maskedAdminEmail, setMaskedAdminEmail] = useState<string>('Authorized Admin Email');

  // First-Run Initial Admin Setup state
  const [setupEmail, setSetupEmail] = useState<string>(activeSettingsAdminEmail);
  const [setupPassword, setSetupPassword] = useState<string>('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState<string>('');

  // Secure 2-Step Forgot Password / Email OTP flow (Administrator only — NEVER displays OTP on screen)
  const [forgotStep, setForgotStep] = useState<'none' | 'request' | 'verify'>('none');
  const [recoveryEmailInput, setRecoveryEmailInput] = useState<string>(
    activeSettingsAdminEmail
  );
  const [sentMaskedEmail, setSentMaskedEmail] = useState<string>('');
  const [enteredOtp, setEnteredOtp] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [otpSuccessMsg, setOtpSuccessMsg] = useState<string | null>(null);
  const [sendingEmail, setSendingEmail] = useState<boolean>(false);
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  // Sync role and clear stale messages when initialRole prop changes
  useEffect(() => {
    setRole(initialRole);
    setError(null);
    setOtpSuccessMsg(null);
    setForgotStep('none');
  }, [initialRole]);

  // Preload Firebase Auth asynchronously ONLY when entering Forgot Password flow
  useEffect(() => {
    if (forgotStep === 'request' || forgotStep === 'verify') {
      preloadFirebaseModule();
    }
  }, [forgotStep]);

  // Fetch server Admin auth status on mount
  useEffect(() => {
    let active = true;
    examStore
      .fetchAdminAuthStatus()
      .then((status) => {
        if (!active) return;
        setNeedsInitialSetup(status.needsInitialSetup);
        setSmtpConfigured(status.smtpConfigured);
        setMaskedAdminEmail(status.maskedRecoveryEmail);
        if (status.cooldownSecondsRemaining > 0) {
          setResendCooldown(status.cooldownSecondsRemaining);
        }
      })
      .catch(() => {
        // Keep safe defaults if status request fails transiently
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep recoveryEmailInput synced when settings.adminEmail updates from remote sync
  useEffect(() => {
    if (activeSettingsAdminEmail) {
      setRecoveryEmailInput((prev) => prev || activeSettingsAdminEmail);
      setSetupEmail((prev) => prev || activeSettingsAdminEmail);
    }
  }, [activeSettingsAdminEmail]);

  // 60-second resend countdown timer (single clean interval while active)
  const isResendCoolingDown = resendCooldown > 0;
  useEffect(() => {
    if (!isResendCoolingDown) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isResendCoolingDown]);

  const handleRoleSwitch = (nextRole: 'admin' | 'faculty' | 'student') => {
    setRole(nextRole);
    setError(null);
    setOtpSuccessMsg(null);
    setForgotStep('none');
    setIdentifier('');
    setPassword('');
  };

  const handleInitialAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOtpSuccessMsg(null);
    if (setupPassword.length < 8) {
      setError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setError('Password and confirmation do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await examStore.setupInitialAdminPassword(
        setupEmail.trim(),
        setupPassword,
        setupConfirmPassword
      );
      if (!res.success) {
        setError(res.error || 'Initial setup failed.');
        return;
      }
      setNeedsInitialSetup(false);
      setSetupPassword('');
      setSetupConfirmPassword('');
      onSuccess('admin');
    } catch {
      setError('Unable to complete setup right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOtpSuccessMsg(null);

    if (!identifier.trim()) {
      setError(
        role === 'admin'
          ? 'Please enter the Administrator username or email.'
          : role === 'faculty'
          ? 'Please enter your Staff ID or institutional email.'
          : 'Please enter your registered Student ID or Email.'
      );
      return;
    }

    if (!password.trim()) {
      setError(
        role === 'admin'
          ? 'Please enter your Administrator password.'
          : role === 'faculty'
          ? 'Please enter your Faculty password.'
          : 'Please enter your Student password.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await examStore.loginWithRemoteSync(identifier, password, role, rememberMe);
      if (!res.success) {
        setError(res.error || 'Authentication failed.');
        return;
      }
      onSuccess(role);
    } catch {
      setError('Unable to sign in right now. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenForgot = () => {
    if (role !== 'admin') return;
    preloadFirebaseModule();
    setForgotStep('request');
    setRecoveryEmailInput(activeSettingsAdminEmail);
    setEnteredOtp('');
    setNewPassword('');
    setConfirmNewPassword('');
    setError(null);
    setOtpSuccessMsg(null);
  };

  const handleSendOtpViaSmtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setOtpSuccessMsg(null);
    const cleanEmail = recoveryEmailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter your authorized Administrator email address.');
      return;
    }
    const typoSuggestion = suggestCorrectedEmail(cleanEmail);
    if (typoSuggestion) {
      setRecoveryEmailInput(typoSuggestion);
      setError(
        `We corrected the email spelling to ${typoSuggestion}. Click "Send 6-Digit Code to Inbox" again to send.`
      );
      return;
    }

    setSendingEmail(true);
    try {
      const res = await examStore.requestAdminOtpViaSmtp(cleanEmail);
      if (!res.success) {
        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setResendCooldown(res.cooldownSeconds);
        }
        setError(res.error || 'Could not send verification email.');
        return;
      }
      setSentMaskedEmail(res.maskedEmail || maskedAdminEmail);
      setResendCooldown(res.cooldownSeconds || 60);
      setEnteredOtp('');
      setForgotStep('verify');
      setOtpSuccessMsg(
        `A 6-digit verification code has been sent to ${
          res.maskedEmail || maskedAdminEmail
        }. Please check your email inbox (valid for ${res.expiresInMinutes || 10} minutes).`
      );
    } catch {
      setError('Could not reach the email verification service. Please try again.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSendOtpViaVerifiedGoogle = async () => {
    setError(null);
    setOtpSuccessMsg(null);
    const cleanEmail = recoveryEmailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter your authorized Administrator email address first.');
      return;
    }
    const typoSuggestion = suggestCorrectedEmail(cleanEmail);
    const targetEmail = typoSuggestion || cleanEmail;
    if (typoSuggestion) {
      setRecoveryEmailInput(typoSuggestion);
    }

    setSendingEmail(true);
    try {
      const loadedFb = getLoadedFirebaseModule();
      const signInResult = loadedFb
        ? await loadedFb.googleSignIn()
        : await (await loadFirebaseModule()).googleSignIn();
      if (!signInResult?.accessToken) {
        setError(
          'Google account verification was cancelled or did not return Gmail permission.'
        );
        return;
      }

      const res = await examStore.requestAdminOtpViaVerifiedGoogle(
        targetEmail,
        signInResult.accessToken
      );
      if (!res.success) {
        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setResendCooldown(res.cooldownSeconds);
        }
        setError(res.error || 'Google verification failed.');
        return;
      }

      setSentMaskedEmail(res.maskedEmail || maskedAdminEmail);
      setResendCooldown(res.cooldownSeconds || 60);
      setEnteredOtp('');
      setForgotStep('verify');
      setOtpSuccessMsg(
        `Verified! A 6-digit reset code was emailed to ${
          res.maskedEmail || maskedAdminEmail
        }. Open your Gmail inbox and enter the code below.`
      );
    } catch (err: any) {
      const code = err?.code;
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setError(
          'Google sign-in window was closed before verification completed. Click again when ready.'
        );
      } else if (code === 'auth/popup-blocked') {
        setError(
          'Browser blocked the Google sign-in popup. Please allow popups for this site and click again.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          'This preview domain is not authorized for Google popups. Use the "Send 6-Digit Code to Inbox" button above instead.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError(
          'Network error while connecting to Google sign-in. Please check your internet connection and retry.'
        );
      } else {
        setError(
          'Unable to verify Google account. Only the authorized Administrator email can request a reset code.'
        );
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const handleVerifyOtpAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanOtp = enteredOtp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the exact 6-digit verification code from your email inbox.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New Administrator password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await examStore.verifyAdminOtpAndResetPassword(
        cleanOtp,
        newPassword,
        confirmNewPassword
      );
      if (!res.success) {
        setError(res.error || 'Invalid or expired verification code.');
        return;
      }
      setEnteredOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPassword('');
      setForgotStep('none');
      setOtpSuccessMsg(
        'Administrator password has been updated securely! Please sign in with your new password.'
      );
    } catch {
      setError('Could not verify your reset code right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] dark:bg-[#07081B] text-slate-900 dark:text-slate-50 grid grid-cols-1 lg:grid-cols-2 transition-colors duration-200">
      {/* Left Institutional Branding Pane */}
      <div
        className="p-8 sm:p-12 lg:p-14 border-b lg:border-b-0 lg:border-r border-[#E4E1DA] dark:border-purple-500/25 flex flex-col justify-between gap-10"
        style={{
          background: isDarkMode
            ? 'radial-gradient(ellipse 80% 55% at 25% 15%, rgba(99, 102, 241, 0.24), transparent 62%), linear-gradient(160deg, #0D1036 0%, #11103E 55%, #0A0D2B 100%)'
            : 'radial-gradient(ellipse 80% 55% at 25% 15%, rgba(124, 58, 237, 0.12), transparent 62%), linear-gradient(160deg, #FFFFFF 0%, #FAF9F7 55%, #F4F1FF 100%)',
        }}
      >
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <InstitutionalHeaderBrand
              logoUrl={collegeLogoUrl}
              arenaSubtitle={institutionName}
              compact
            />
            <ThemeModeToggle className="lg:hidden rounded-full" />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canReturnToWelcome && (
              <button
                type="button"
                onClick={onBackToWelcome}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-[#F3F1EC] dark:bg-[#161948] dark:hover:bg-[#1E225E] border border-[#E4E1DA] dark:border-purple-400/35 text-xs font-bold text-slate-700 dark:text-slate-100 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Welcome Page
              </button>
            )}
            {isPrivatePortal && (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/35 text-xs font-bold text-amber-900 dark:text-amber-200">
                <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
                <span>Private Institutional Portal · Authorized Access Only</span>
              </div>
            )}
          </div>

          <div className="border-t border-[#E4E1DA] dark:border-purple-500/20 pt-8 space-y-6">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-violet-50 dark:bg-[#18164A] border border-violet-200 dark:border-purple-400/35 text-xs font-bold text-violet-900 dark:text-slate-200">
              <Zap className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
              <span>Private Examination Portal</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-black tracking-tight leading-[1.05]">
              <span className="block text-slate-900 dark:text-white">
                Dream Big.
              </span>
              <span className="block bg-gradient-to-r from-[#7C3AED] via-[#6366F1] to-[#0891B2] dark:from-[#A855F7] dark:via-[#8B5CF6] dark:to-[#38BDF8] bg-clip-text text-transparent">
                Crack It.
              </span>
            </h1>

            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md leading-relaxed">
              This is a private institutional examination portal for{' '}
              <strong className="text-slate-900 dark:text-white">
                {institutionName}
              </strong>{' '}
              used to conduct proctored online exams, live coding assessments, and academic
              evaluations.
            </p>

            <div className="space-y-3.5 pt-2">
              <div className="flex items-center gap-3 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
                <span className="w-7 h-7 rounded-full bg-violet-100 dark:bg-purple-500/20 border border-violet-300 dark:border-purple-400/40 flex items-center justify-center text-violet-700 dark:text-purple-300 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
                <span>Multiple Question Types (MCQ, Descriptive &amp; Coding)</span>
              </div>
              <div className="flex items-center gap-3 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
                <span className="w-7 h-7 rounded-full bg-cyan-100 dark:bg-cyan-500/20 border border-cyan-300 dark:border-cyan-400/40 flex items-center justify-center text-cyan-700 dark:text-cyan-300 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
                <span>Real-Time Fullscreen &amp; Tab-Switch Monitoring</span>
              </div>
              <div className="flex items-center gap-3 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
                <span className="w-7 h-7 rounded-full bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/40 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
                  <Trophy className="w-3.5 h-3.5" />
                </span>
                <span>Instant Evaluation &amp; Verifiable Certificates</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[#E4E1DA] dark:border-purple-500/20 pt-6">
          <div className="rounded-2xl bg-white/90 dark:bg-[#0D1033]/85 border border-[#E4E1DA] dark:border-purple-500/30 p-4 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed shadow-xs dark:shadow-none">
            <ShieldCheck className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0 mt-0.5" />
            <span>
              <strong className="text-slate-900 dark:text-white font-bold">
                Private &amp; Restricted System:
              </strong>{' '}
              Public search indexing, social media link previews, and unauthenticated data access
              are disabled. Only authorized Super Admins, Subject Faculty (view-only), and
              registered Students with valid institutional credentials may sign in.
            </span>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Pane */}
      <div className="p-8 sm:p-12 lg:p-16 bg-[#FAF9F7] dark:bg-[#07081B] flex flex-col relative">
        <div className="hidden lg:flex justify-end mb-4">
          <ThemeModeToggle className="rounded-full" />
        </div>

        <div className="flex-1 flex flex-col items-center justify-center">
          <div className="w-full max-w-md -mb-[4px] mr-[3px] bg-white dark:bg-transparent border border-[#E4E1DA] dark:border-transparent rounded-3xl p-6 sm:p-8 dark:p-0 shadow-sm dark:shadow-none">
            {/* Centered Icon + Heading */}
            <div className="flex flex-col items-center text-center mb-7">
              <div className="w-14 h-14 rounded-2xl bg-violet-50 dark:bg-[#181442] border border-violet-200 dark:border-purple-400/40 shadow-sm dark:shadow-[0_0_24px_rgba(124,58,237,0.35)] flex items-center justify-center text-violet-700 dark:text-purple-300 mt-[20px] mb-[10px]">
                <GraduationCap className="w-7 h-7" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                {role === 'admin' && needsInitialSetup
                  ? 'Set Up Admin Security'
                  : forgotStep !== 'none'
                  ? 'Administrator Password Reset'
                  : 'Welcome Back!'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5">
                {role === 'admin'
                  ? needsInitialSetup
                    ? 'Create your private Administrator password to secure ExamFlow'
                    : 'Enter your Administrator username or email and password'
                  : role === 'faculty'
                  ? 'Sign in with your Staff ID or institutional email for view-only access to assigned subjects'
                  : 'Enter your registered Student ID and password'}
              </p>
            </div>

            {/* 3-Role Segmented Switcher */}
            <div className="w-[430.222px] max-w-[calc(100%-10px)] ml-[10px] grid grid-cols-3 gap-1.5 p-1.5 bg-[#F3F1EC] dark:bg-[#0D102D] rounded-2xl border border-[#E4E1DA] dark:border-purple-500/30">
              <button
                type="button"
                onClick={() => handleRoleSwitch('admin')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-left transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  role === 'admin'
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] dark:from-[#8B5CF6] dark:to-[#6366F1] text-white shadow-md shadow-violet-600/20 dark:shadow-[0_0_22px_-3px_rgba(124,58,237,0.65)]'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-violet-500/10'
                }`}
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <div>
                  <div className="text-xs font-extrabold leading-none">Admin</div>
                  <div className={`text-[10px] mt-0.5 leading-none ${role === 'admin' ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'}`}>
                    Full Access
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleRoleSwitch('faculty')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-left transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  role === 'faculty'
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] dark:from-[#8B5CF6] dark:to-[#6366F1] text-white shadow-md shadow-violet-600/20 dark:shadow-[0_0_22px_-3px_rgba(124,58,237,0.65)]'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-violet-500/10'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                <div>
                  <div className="text-xs font-extrabold leading-none">Faculty</div>
                  <div className={`text-[10px] mt-0.5 leading-none ${role === 'faculty' ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'}`}>
                    View Only
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleRoleSwitch('student')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-left transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  role === 'student'
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] dark:from-[#8B5CF6] dark:to-[#6366F1] text-white shadow-md shadow-violet-600/20 dark:shadow-[0_0_22px_-3px_rgba(124,58,237,0.65)]'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-violet-500/10'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <div>
                  <div className="text-xs font-extrabold leading-none">Student</div>
                  <div className={`text-[10px] mt-0.5 leading-none ${role === 'student' ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'}`}>
                    Take Exams
                  </div>
                </div>
              </button>
            </div>

                {error && (
                  <div className="mt-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-500/12 border border-red-200 dark:border-red-500/35 text-red-800 dark:text-red-200 text-xs font-medium flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                      <span>{error}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss error"
                      onClick={() => setError(null)}
                      className="text-red-500 dark:text-red-300/80 hover:text-red-800 dark:hover:text-white p-0.5 rounded cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {otpSuccessMsg && (
                  <div className="mt-5 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs font-medium flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{otpSuccessMsg}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss notice"
                      onClick={() => setOtpSuccessMsg(null)}
                      className="text-emerald-600 dark:text-emerald-300/80 hover:text-emerald-900 dark:hover:text-white p-0.5 rounded cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {role === 'admin' && needsInitialSetup ? (
                  /* One-Time First-Run Administrator Password Claim Form */
                  <form onSubmit={handleInitialAdminSetup} className="mt-6 space-y-4">
                    <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/25 text-xs text-slate-700 dark:text-slate-200 leading-relaxed flex items-start gap-2.5">
                      <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <span>
                        <strong>First-Time Security Setup:</strong> Set your private
                        Administrator password below. It is hashed securely on the
                        server and never stored in plain text.
                      </span>
                    </div>

                    <div>
                      <label
                        htmlFor="setup-admin-email"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Authorized Admin Email (for Login &amp; Password Reset)
                      </label>
                      <input
                        id="setup-admin-email"
                        type="email"
                        required
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        placeholder="admin@institution.edu"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="setup-admin-pass"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        New Administrator Password (min 8 characters)
                      </label>
                      <input
                        id="setup-admin-pass"
                        type="password"
                        required
                        minLength={8}
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="setup-admin-confirm"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Confirm Administrator Password
                      </label>
                      <input
                        id="setup-admin-confirm"
                        type="password"
                        required
                        minLength={8}
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-6 rounded-xl bg-violet-600 hover:bg-violet-700 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {isSubmitting
                        ? 'Securing Administrator Account...'
                        : 'Save Admin Password & Sign In'}
                    </button>
                  </form>
                ) : forgotStep === 'none' ? (
                  /* Standard Login Form */
                  <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                    <div>
                      <label
                        htmlFor="auth-identifier"
                        className="block ml-[10px] text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {role === 'admin'
                          ? 'Admin Username or Email'
                          : role === 'faculty'
                          ? 'Staff ID or Institutional Email'
                          : 'Student ID or Email'}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 ml-[10px] pl-0 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="auth-identifier"
                          type="text"
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder={
                            role === 'admin'
                              ? 'admin or your Admin Settings email'
                              : role === 'faculty'
                              ? 'e.g. FAC-AI-101 or name@panimalar.ac.in'
                              : 'Enter your registered Student ID'
                          }
                          autoComplete="username"
                          className="w-[430.222px] max-w-[calc(100%-10px)] mt-0 ml-[10px] pl-10 pr-4 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none transition-colors"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="auth-password"
                        className="block ml-[10px] text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {role === 'admin'
                          ? 'Password'
                          : role === 'faculty'
                          ? 'Faculty Password'
                          : 'Password (or Student ID)'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 mt-0 ml-[10px] text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder={
                            role === 'admin'
                              ? 'Enter Administrator password'
                              : role === 'faculty'
                              ? 'Enter your assigned Faculty password'
                              : 'Enter your assigned Student password'
                          }
                          autoComplete="current-password"
                          className="w-[430.222px] max-w-[calc(100%-10px)] ml-[10px] pl-10 pr-10 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none transition-colors"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <label className="ml-[10px] inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="rounded border-slate-400 dark:border-slate-600 accent-violet-600 dark:accent-sky-500"
                        />
                        Remember Me
                      </label>
                      {role === 'admin' ? (
                        <button
                          type="button"
                          onClick={handleOpenForgot}
                          className="ml-[10px] mr-[10px] font-semibold text-violet-700 dark:text-sky-400 hover:text-violet-600 dark:hover:text-sky-300 cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      ) : role === 'faculty' ? (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Accounts managed by Super Admin
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Need help? Contact Department Admin
                        </span>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-[430.222px] max-w-[calc(100%-10px)] ml-[10px] py-3.5 px-6 pl-[24px] rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] dark:from-[#8B5CF6] dark:to-[#6366F1] hover:from-[#6D28D9] hover:to-[#4338CA] dark:hover:from-[#9333EA] dark:hover:to-[#6366F1] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20 dark:shadow-[0_0_24px_-3px_rgba(124,58,237,0.65)] transition-all cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" />
                      {isSubmitting ? 'Verifying & Signing In...' : 'Login'}
                    </button>
                  </form>
                ) : forgotStep === 'request' ? (
                  /* Step 1: Secure Email OTP Request */
                  <form onSubmit={handleSendOtpViaSmtp} className="mt-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#E4E1DA] dark:border-slate-800 pb-2.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        Step 1: Send Reset Code to Admin Email
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('none');
                          setError(null);
                        }}
                        className="text-xs font-bold text-violet-700 dark:text-sky-400 hover:text-violet-600 dark:hover:text-sky-300 cursor-pointer"
                      >
                        Back to Login
                      </button>
                    </div>

                    <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/25 text-xs text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <span>
                        For security, 6-digit reset codes are generated strictly on
                        the server and sent only to your authorized Admin email inbox (
                        <span className="font-mono font-semibold text-sky-700 dark:text-sky-300">
                          {maskedAdminEmail}
                        </span>
                        ). Codes are never displayed on this screen.
                      </span>
                    </div>

                    <div>
                      <label
                        htmlFor="recovery-admin-email"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Authorized Administrator Email
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="recovery-admin-email"
                          type="email"
                          required
                          value={recoveryEmailInput}
                          onChange={(e) => {
                            setRecoveryEmailInput(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="Enter your authorized Admin Settings email"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-violet-600 dark:focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    {smtpConfigured ? (
                      <div className="space-y-2.5">
                        <button
                          type="submit"
                          disabled={sendingEmail || resendCooldown > 0}
                          className="w-full py-3 px-5 rounded-xl bg-violet-600 hover:bg-violet-700 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <Send className="w-4 h-4" />
                          {sendingEmail
                            ? 'Sending Code to Inbox...'
                            : resendCooldown > 0
                            ? `Wait ${resendCooldown}s to Send`
                            : 'Send 6-Digit Code to Inbox'}
                        </button>

                        <button
                          type="button"
                          disabled={sendingEmail || resendCooldown > 0}
                          onClick={handleSendOtpViaVerifiedGoogle}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#F3F1EC] hover:bg-[#E7E4DC] dark:bg-[#162032] dark:hover:bg-[#1E293B] border border-[#E4E1DA] dark:border-slate-700 disabled:opacity-60 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Or Verify Authorized Google Account &amp; Send via Gmail
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={sendingEmail || resendCooldown > 0}
                        onClick={handleSendOtpViaVerifiedGoogle}
                        className="w-full py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {sendingEmail
                          ? 'Verifying Admin Google Account...'
                          : resendCooldown > 0
                          ? `Wait ${resendCooldown}s to Send`
                          : 'Verify Admin Google Account & Send OTP'}
                      </button>
                    )}

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setForgotStep('verify');
                        }}
                        className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-violet-700 dark:hover:text-sky-300 underline cursor-pointer"
                      >
                        Already received the 6-digit code in your inbox? Enter it here
                      </button>
                    </div>
                  </form>
                ) : (
                  /* Step 2: Enter Code from Email Inbox & Set New Password */
                  <form onSubmit={handleVerifyOtpAndReset} className="mt-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#E4E1DA] dark:border-slate-800 pb-2.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        Step 2: Check Email &amp; Reset Password
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('none');
                          setError(null);
                        }}
                        className="text-xs font-bold text-violet-700 dark:text-sky-400 hover:text-violet-600 dark:hover:text-sky-300 cursor-pointer"
                      >
                        Back to Login
                      </button>
                    </div>

                    <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/25 flex items-center justify-between gap-3 text-xs">
                      <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        Enter the 6-digit code delivered to{' '}
                        <span className="font-mono font-bold text-sky-700 dark:text-sky-300">
                          {sentMaskedEmail || maskedAdminEmail}
                        </span>
                        .
                      </div>
                      <button
                        type="button"
                        disabled={sendingEmail || resendCooldown > 0}
                        onClick={() =>
                          smtpConfigured
                            ? void handleSendOtpViaSmtp()
                            : void handleSendOtpViaVerifiedGoogle()
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-[#F3F1EC] dark:bg-[#162032] dark:hover:bg-[#1E293B] disabled:opacity-50 border border-[#E4E1DA] dark:border-slate-700 text-[11px] font-bold text-violet-700 dark:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend'}
                      </button>
                    </div>

                    <div>
                      <label
                        htmlFor="otp-inbox-code"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        6-Digit Verification Code from Email
                      </label>
                      <input
                        id="otp-inbox-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={enteredOtp}
                        onChange={(e) =>
                          setEnteredOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="• • • • • •"
                        className="w-full py-3 px-4 text-center font-mono font-extrabold tracking-[0.4em] text-base rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white focus:outline-none focus:border-violet-600 dark:focus:border-sky-400"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        className="w-full py-2.5 px-3.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600 dark:focus:border-sky-400"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Confirm new password"
                        className="w-full py-2.5 px-3.5 rounded-xl border border-[#D6D3CB] dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-600 dark:focus:border-sky-400"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-6 rounded-xl bg-violet-600 hover:bg-violet-700 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {isSubmitting
                        ? 'Verifying Code...'
                        : 'Verify Code & Update Password'}
                    </button>
                  </form>
                )}

                <div className="mt-[33px] h-[20px] flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-violet-600 dark:text-purple-400 shrink-0 [&>path:first-of-type]:-mt-[9px] [&>path:first-of-type]:ml-[7px] [&>path:first-of-type]:-mr-[5px] [&>path:first-of-type]:-mb-[8px] [&>path:first-of-type]:pl-[3px] [&>path:first-of-type]:w-auto" />
                  <span className="ml-[1px] mt-0">Your data is safe and secure with ExamFlow</span>
                </div>
          </div>
        </div>
      </div>
    </div>
  );
};
