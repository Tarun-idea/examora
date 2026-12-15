import React, { useState, useEffect, Suspense, lazy } from 'react';
import { examStore } from './services/examStore.ts';
import { useThemeMode } from './utils/uiThemes.ts';
import { WelcomeLandingPage } from './components/welcome/WelcomeLandingPage.tsx';
import { AuthPage } from './components/auth/AuthPage.tsx';

// Code-split authenticated shell & portal pages so Welcome + Auth load instantaneously
const AppSidebarLayout = lazy(() =>
  import('./components/AppSidebarLayout.tsx').then((m) => ({
    default: m.AppSidebarLayout,
  }))
);
const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard.tsx').then((m) => ({
    default: m.AdminDashboard,
  }))
);
const ExamManagement = lazy(() =>
  import('./components/admin/ExamManagement.tsx').then((m) => ({
    default: m.ExamManagement,
  }))
);
const QuestionBank = lazy(() =>
  import('./components/admin/QuestionBank.tsx').then((m) => ({
    default: m.QuestionBank,
  }))
);
const SubjectManagement = lazy(() =>
  import('./components/admin/SubjectManagement.tsx').then((m) => ({
    default: m.SubjectManagement,
  }))
);
const StudentManagement = lazy(() =>
  import('./components/admin/StudentManagement.tsx').then((m) => ({
    default: m.StudentManagement,
  }))
);
const FacultyManagement = lazy(() =>
  import('./components/admin/FacultyManagement.tsx').then((m) => ({
    default: m.FacultyManagement,
  }))
);
const LeaderboardPage = lazy(() =>
  import('./components/admin/LeaderboardPage.tsx').then((m) => ({
    default: m.LeaderboardPage,
  }))
);
const EvaluationStation = lazy(() =>
  import('./components/admin/EvaluationStation.tsx').then((m) => ({
    default: m.EvaluationStation,
  }))
);
const CertificateManagement = lazy(() =>
  import('./components/admin/CertificateManagement.tsx').then((m) => ({
    default: m.CertificateManagement,
  }))
);
const ViolationMonitoring = lazy(() =>
  import('./components/admin/ViolationMonitoring.tsx').then((m) => ({
    default: m.ViolationMonitoring,
  }))
);
const RetakeRequestsPage = lazy(() =>
  import('./components/admin/RetakeRequestsPage.tsx').then((m) => ({
    default: m.RetakeRequestsPage,
  }))
);
const AdminSettingsPage = lazy(() =>
  import('./components/admin/AdminSettingsPage.tsx').then((m) => ({
    default: m.AdminSettingsPage,
  }))
);
const StudentDashboard = lazy(() =>
  import('./components/student/StudentDashboard.tsx').then((m) => ({
    default: m.StudentDashboard,
  }))
);
const ExamEnvironment = lazy(() =>
  import('./components/student/ExamEnvironment.tsx').then((m) => ({
    default: m.ExamEnvironment,
  }))
);
const StudentResultsView = lazy(() =>
  import('./components/student/StudentResultsView.tsx').then((m) => ({
    default: m.StudentResultsView,
  }))
);

class PageErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-xl mx-auto my-12 rounded-2xl bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-500/35 p-8 text-center space-y-4 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Something went wrong loading this view
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Retry View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const PageLoader: React.FC = () => (
  <div className="flex items-center justify-center min-h-[260px] w-full">
    <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white dark:bg-[#111827] border border-[#E4E1DA] dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-xs">
      <span className="w-4 h-4 rounded-full border-2 border-violet-600 dark:border-purple-400 border-t-transparent animate-spin" />
      <span>Loading workspace...</span>
    </div>
  </div>
);

const ACTIVE_TAB_STORAGE_KEY = 'examflow_active_tab_v1';
const ADMIN_ONLY_TABS = new Set([
  'admin-faculty',
  'admin-subjects',
  'admin-certificates',
  'admin-settings',
]);
const VALID_WORKSPACE_TABS = new Set([
  'admin-dashboard',
  'admin-exams',
  'admin-questions',
  'admin-subjects',
  'admin-students',
  'admin-faculty',
  'admin-evaluations',
  'admin-leaderboard',
  'admin-certificates',
  'admin-violations',
  'admin-retakes',
  'admin-settings',
  'student-dashboard',
  'student-exams',
  'student-upcoming',
  'student-history',
  'student-results',
  'student-certificates',
  'student-profile',
]);

function readStoredActiveTab(defaultTab: string): string {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
      if (saved && VALID_WORKSPACE_TABS.has(saved.trim())) {
        return saved.trim();
      }
    }
  } catch {
    // ignore storage errors
  }
  return defaultTab;
}

export function App() {
  const [storeState, setStoreState] = useState(() => examStore.getState());
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(
    () => !examStore.getState().isAuthenticated && examStore.hasSessionHint()
  );
  const [showWelcomePage, setShowWelcomePage] = useState<boolean>(true);
  const [authInitialRole, setAuthInitialRole] = useState<
    'admin' | 'faculty' | 'student'
  >('admin');

  const [currentTab, setCurrentTab] = useState<string>(() => {
    const init = examStore.getState();
    const fallback =
      init.currentUser.role === 'student' ? 'student-dashboard' : 'admin-dashboard';
    return readStoredActiveTab(fallback);
  });
  const [selectedQuestionExamId, setSelectedQuestionExamId] = useState<string | undefined>(
    undefined
  );
  const [openCreateExamInit, setOpenCreateExamInit] = useState<boolean>(false);

  // Active live exam session or result inspection for student
  const [activeExamSessionId, setActiveExamSessionId] = useState<string | null>(null);
  const [viewingResultAttemptId, setViewingResultAttemptId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = examStore.subscribe(() => {
      setStoreState({ ...examStore.getState() });
    });
    return unsub;
  }, []);

  // Automatically restore server-verified persistent Admin or Student session cookie on page reload / browser reopen
  useEffect(() => {
    let active = true;
    if (!examStore.getState().isAuthenticated) {
      examStore
        .restoreSessionFromServer()
        .finally(() => {
          if (active) {
            setIsRestoringSession(false);
          }
        });
    } else {
      setIsRestoringSession(false);
    }
    return () => {
      active = false;
    };
  }, []);

  // Remember active workspace tab while signed in so refreshes stay on the exact same screen
  useEffect(() => {
    if (!storeState.isAuthenticated) return;
    try {
      window.localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, currentTab);
    } catch {
      // ignore
    }
  }, [storeState.isAuthenticated, currentTab]);

  const { isDarkMode, toggleMode } = useThemeMode();
  const accentColor = storeState.settings.accentColor || 'blue';

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accentColor);
  }, [accentColor]);

  // Poll for Timed Auto-Publishing of scheduled exam results every 30 seconds (paused in background tabs)
  useEffect(() => {
    examStore.checkTimedAutoPublish();
    const timer = setInterval(() => {
      if (!document.hidden) {
        examStore.checkTimedAutoPublish();
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Keep currentTab aligned when user switches between Admin, Faculty, and Student
  useEffect(() => {
    const role = storeState.currentUser.role;
    if ((role === 'admin' || role === 'faculty') && currentTab.startsWith('student-')) {
      setCurrentTab('admin-dashboard');
      setActiveExamSessionId(null);
      setViewingResultAttemptId(null);
    } else if (role === 'faculty' && ADMIN_ONLY_TABS.has(currentTab)) {
      setCurrentTab('admin-dashboard');
    } else if (role === 'student' && currentTab.startsWith('admin-')) {
      setCurrentTab('student-dashboard');
    }
  }, [storeState.currentUser.role, currentTab]);

  const currentUser = storeState.currentUser;
  const isAdmin = currentUser.role === 'admin';
  const isFaculty = currentUser.role === 'faculty';
  const isStaff = isAdmin || isFaculty;
  const isPrivatePortal = storeState.settings.privatePortalMode !== false;
  const hideWelcomePage = Boolean(storeState.settings.hideWelcomePage);

  // =========================================================
  // STAGE 1 & STAGE 2: UNAUTHENTICATED WORKFLOW
  // =========================================================
  if (!storeState.isAuthenticated) {
    if (isRestoringSession) {
      return (
        <div className="min-h-screen bg-[#FAF9F7] dark:bg-[#07081B] text-slate-900 dark:text-slate-100 flex items-center justify-center">
          <div className="flex items-center gap-3 px-5 py-3 rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/30 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-sm">
            <span className="w-4 h-4 rounded-full border-2 border-violet-600 dark:border-purple-400 border-t-transparent animate-spin" />
            <span>Restoring your ExamFlow session...</span>
          </div>
        </div>
      );
    }

    if (!hideWelcomePage && showWelcomePage) {
      return (
        <PageErrorBoundary resetKey="welcome">
          <WelcomeLandingPage
            onNavigateToLogin={(role = 'admin') => {
              setAuthInitialRole(role);
              setShowWelcomePage(false);
            }}
          />
        </PageErrorBoundary>
      );
    }

    return (
      <PageErrorBoundary resetKey={`auth-${authInitialRole}`}>
        <AuthPage
          initialRole={authInitialRole}
          isPrivatePortal={isPrivatePortal}
          canReturnToWelcome={!hideWelcomePage}
          onBackToWelcome={() => setShowWelcomePage(true)}
          onSuccess={(role) => {
            const freshState = examStore.getState();
            setStoreState({ ...freshState });
            setCurrentTab(
              role === 'admin' || role === 'faculty'
                ? 'admin-dashboard'
                : 'student-dashboard'
            );
          }}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleMode}
        />
      </PageErrorBoundary>
    );
  }

  // =========================================================
  // PROCTORED EXAM ENVIRONMENT (FULL-SCREEN LOCK FOR STUDENT)
  // =========================================================
  const activeSessionExam = activeExamSessionId
    ? storeState.exams.find((e) => e.id === activeExamSessionId)
    : undefined;
  const isSessionExamDraft =
    activeSessionExam &&
    String(activeSessionExam.status || '').trim().toLowerCase() === 'draft';

  if (!isStaff && activeExamSessionId && !isSessionExamDraft) {
    return (
      <PageErrorBoundary resetKey={`exam-${activeExamSessionId}`}>
        <Suspense fallback={<PageLoader />}>
          <ExamEnvironment
            examId={activeExamSessionId}
            studentId={currentUser.id}
            onExit={() => setActiveExamSessionId(null)}
            onViewResults={(attemptId) => {
              setActiveExamSessionId(null);
              setViewingResultAttemptId(attemptId);
            }}
          />
        </Suspense>
      </PageErrorBoundary>
    );
  }

  // =========================================================
  // STAGE 3: STRUCTURED SIDEBAR & DASHBOARD SHELL
  // =========================================================
  return (
    <Suspense fallback={<PageLoader />}>
      <AppSidebarLayout
        currentUser={currentUser}
        currentTab={currentTab}
        onSelectTab={(tab) => {
          setCurrentTab(tab);
          setOpenCreateExamInit(false);
          setViewingResultAttemptId(null);
        }}
        onOpenExamQuestions={(examId) => {
          setSelectedQuestionExamId(examId);
          setOpenCreateExamInit(false);
          setCurrentTab('admin-questions');
        }}
        onOpenStudentResult={(attemptId) => {
          setViewingResultAttemptId(attemptId);
        }}
        onLogout={() => {
          setActiveExamSessionId(null);
          setViewingResultAttemptId(null);
          try {
            window.localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
          } catch {
            // ignore
          }
          examStore.logout();
          setShowWelcomePage(false);
        }}
      >
        <PageErrorBoundary resetKey={`${currentTab}-${viewingResultAttemptId || ''}`}>
          <Suspense fallback={<PageLoader />}>
          {isStaff ? (
            <>
              {currentTab === 'admin-dashboard' && (
                <AdminDashboard
                  onNavigate={(tab) => {
                    if (isFaculty && ADMIN_ONLY_TABS.has(tab)) return;
                    setCurrentTab(tab);
                    setOpenCreateExamInit(false);
                  }}
                  onOpenCreateExam={() => {
                    setOpenCreateExamInit(true);
                    setCurrentTab('admin-exams');
                  }}
                />
              )}

              {currentTab === 'admin-exams' && (
                <ExamManagement
                  viewMode="exams"
                  showCreateModalInit={openCreateExamInit}
                  onNavigateToQuestions={(examId) => {
                    setSelectedQuestionExamId(examId);
                    setCurrentTab('admin-questions');
                  }}
                />
              )}

              {currentTab === 'admin-questions' && (
                <QuestionBank initialExamId={selectedQuestionExamId} />
              )}

              {currentTab === 'admin-subjects' && isAdmin && <SubjectManagement />}

              {currentTab === 'admin-students' && <StudentManagement />}

              {currentTab === 'admin-faculty' && isAdmin && <FacultyManagement />}

              {currentTab === 'admin-evaluations' && (
                <EvaluationStation viewMode="evaluations" />
              )}

              {currentTab === 'admin-leaderboard' && <LeaderboardPage />}

              {currentTab === 'admin-certificates' && isAdmin && (
                <CertificateManagement />
              )}

              {currentTab === 'admin-violations' && <ViolationMonitoring />}

              {currentTab === 'admin-retakes' && <RetakeRequestsPage />}

              {currentTab === 'admin-settings' && isAdmin && <AdminSettingsPage />}
            </>
          ) : viewingResultAttemptId ? (
            <StudentResultsView
              attemptId={viewingResultAttemptId}
              onBack={() => setViewingResultAttemptId(null)}
            />
          ) : (
            <StudentDashboard
              currentUser={currentUser}
              activeTab={currentTab}
              onSelectTab={(tab) => setCurrentTab(tab)}
              onStartExam={(examId) => {
                const targetExam = examStore
                  .getState()
                  .exams.find((e) => e.id === examId);
                if (
                  !targetExam ||
                  String(targetExam.status || '').trim().toLowerCase() === 'draft'
                ) {
                  return;
                }
                const startedAttempt = examStore.startOrResumeAttempt(
                  examId,
                  currentUser.id,
                  false
                );
                if (!startedAttempt) {
                  return;
                }
                setActiveExamSessionId(examId);
              }}
              onViewResults={(attemptId) => setViewingResultAttemptId(attemptId)}
            />
          )}
          </Suspense>
        </PageErrorBoundary>
      </AppSidebarLayout>
    </Suspense>
  );
}

export default App;
