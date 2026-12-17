import {
  TestCase,
  TestCaseResult,
  ProgrammingLanguage,
  STARTER_CODE_TEMPLATES,
  getDeterministicQuestionOrder,
  evaluateProgrammingSubmission,
  applyLiveCompilerMetadata,
  normalizeToNativeLanguage,
} from '../utils/examLogic.ts';
import { UiThemeId, resolveUiTheme } from '../utils/uiThemes.ts';
import { loadFirebaseModule } from './firebaseLoader.ts';
import {
  DEFAULT_CERTIFICATE_TEMPLATE,
  normalizeCertificateTemplate,
  type CertificateTemplateConfig,
} from '../utils/certificateTemplateDefaults.ts';

export type { CertificateTemplateConfig };

export const ALL_SECTIONS: string[] = Array.from({ length: 12 }, (_, i) =>
  String.fromCharCode(65 + i)
);
export const SECTION_OPTIONS = ALL_SECTIONS;

export function isAttemptEligibleForCertificate(
  attempt: Pick<ExamAttempt, 'examId' | 'passed' | 'status'>,
  exams: Pick<Exam, 'id' | 'certificateEligibility'>[]
): boolean {
  if (attempt.status === 'in-progress') return false;
  if (attempt.passed) return true;
  const linkedExam = exams.find((e) => e.id === attempt.examId);
  return linkedExam?.certificateEligibility === 'submitted';
}

export function normalizeSection(sec?: string): string {
  if (!sec) return 'A';
  const cleaned = sec.replace(/^section\s+/i, '').trim().toUpperCase();
  if (ALL_SECTIONS.includes(cleaned)) return cleaned;
  const firstChar = cleaned.charAt(0);
  return ALL_SECTIONS.includes(firstChar) ? firstChar : 'A';
}

/**
 * Default automatic student roster ordering:
 * 1. Section wise (Section A → Section L)
 * 2. Name wise (A → Z) within each section
 * 3. Student ID (natural alphanumeric) as tie-breaker
 */
export function sortStudentsBySectionAndName<
  T extends { section?: string; name?: string; studentId?: string }
>(students: T[]): T[] {
  return [...students].sort((a, b) => {
    const secA = normalizeSection(a.section || 'A');
    const secB = normalizeSection(b.section || 'A');
    const secCmp = secA.localeCompare(secB, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (secCmp !== 0) return secCmp;

    const nameCmp = (a.name || '')
      .trim()
      .localeCompare((b.name || '').trim(), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    if (nameCmp !== 0) return nameCmp;

    return (a.studentId || '').localeCompare(b.studentId || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'faculty' | 'student';
  studentId?: string;
  staffId?: string;
  designation?: string;
  assignedSubjectIds?: string[];
  assignedSections?: string[];
  department?: string;
  year?: string;
  section?: string;
  phone?: string;
  dateOfBirth?: string;
  gender?: string;
  cgpa?: string;
  address?: string;
  city?: string;
  guardianName?: string;
  guardianPhone?: string;
  linkedinUrl?: string;
  githubUrl?: string;
  skills?: string;
  bio?: string;
}

export interface FacultyMember {
  id: string;
  staffId: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  role: 'faculty';
  assignedSubjectIds: string[];
  assignedSections: string[];
  status: 'Active' | 'Inactive';
  password?: string;
  hasPassword?: boolean;
  sessionVersion?: number;
  createdAt: string;
  updatedAtMs?: number;
}

export interface StaffAuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'faculty';
  action: string;
  target: string;
  timestamp: string;
  updatedAtMs?: number;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string;
  status: 'Active' | 'Inactive';
  cohorts: string[];
  webcamProctoring: boolean;
  createdAt: string;
  updatedAtMs?: number;
}

export interface StudentRecord {
  id: string;
  studentId: string;
  name: string;
  email: string;
  department: string;
  year: string;
  section: string;
  batch?: string;
  isActive?: boolean;
  status: 'Active' | 'Inactive';
  password?: string;
  hasPassword?: boolean;
  createdAt: string;
  updatedAtMs?: number;
  phone?: string;
  dateOfBirth?: string;
  gender?: string;
  cgpa?: string;
  address?: string;
  city?: string;
  guardianName?: string;
  guardianPhone?: string;
  linkedinUrl?: string;
  githubUrl?: string;
  skills?: string;
  bio?: string;
}

export type ExamStatus =
  | 'Draft'
  | 'Scheduled'
  | 'Published'
  | 'Ongoing'
  | 'Completed'
  | 'Results Published';

export interface Exam {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  description: string;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  totalMarks: number;
  passingMarks: number;
  instructions: string;
  status: ExamStatus;
  assignedStudentIds: string[];
  assignedCohorts: string[];
  autoPublishAt?: string;
  webcamProctoring: boolean;
  certificateEligibility?: 'passed' | 'submitted';
  createdById?: string;
  createdByName?: string;
  updatedAtMs?: number;
}

export type QuestionType = 'mcq' | 'descriptive' | 'programming';

export interface McqOption {
  id: string;
  label: string;
  text: string;
}

export interface Question {
  id: string;
  examId: string;
  subjectId: string;
  type: QuestionType;
  questionType?: string;
  text: string;
  questionText?: string;
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  explanation?: string;
  // MCQ fields
  options?: McqOption[];
  correctOptionId?: string;
  // Descriptive fields
  answerLengthGuidance?: string;
  sampleRubric?: string;
  // Programming fields
  programmingLanguage?: ProgrammingLanguage;
  codingLanguage?: string;
  starterCode?: string;
  inputFormat?: string;
  outputFormat?: string;
  constraints?: string;
  testCases?: TestCase[];
  hiddenTestCaseCount?: number;
  createdById?: string;
  createdByName?: string;
  updatedAtMs?: number;
}

export interface StudentAnswer {
  questionId: string;
  selectedOptionId?: string;
  descriptiveText?: string;
  codeText?: string;
  codeLanguage?: ProgrammingLanguage;
  testCaseResults?: TestCaseResult[];
  awardedMarks?: number;
  instructorFeedback?: string;
  updatedAt: string;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  studentId: string;
  studentName: string;
  studentRegId: string;
  studentEmail: string;
  status: 'in-progress' | 'submitted' | 'evaluated' | 'published';
  startedAt: string;
  submittedAt?: string;
  publishedAt?: string;
  questionOrder: string[];
  answers: Record<string, StudentAnswer>;
  markedForReview: string[];
  mcqScore: number;
  descriptiveScore: number;
  codingScore: number;
  totalScore: number;
  mcqMarks?: number;
  descriptiveMarks?: number;
  codingMarks?: number;
  totalMarks?: number;
  resultReleased?: boolean;
  maxScore: number;
  percentage: number;
  passed: boolean;
  violationCount: number;
  attemptNumber?: number;
  terminatedByProctoring?: boolean;
  terminationReason?: string;
  retakeRequestId?: string;
  overallFeedback?: string;
  evaluatedById?: string;
  evaluatedByName?: string;
  updatedAtMs?: number;
}

export type RetakeRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'consumed'
  | 'revoked';

export interface RetakeRequest {
  id: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  studentId: string;
  studentName: string;
  studentRegId: string;
  studentEmail: string;
  section: string;
  previousAttemptId: string;
  previousAttemptStatus: 'completed' | 'terminated';
  previousScorePercentage: number;
  previousViolationCount: number;
  source: 'student-request' | 'admin-direct';
  reason: string;
  status: RetakeRequestStatus;
  adminNote?: string;
  requestedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedById?: string;
  consumedAt?: string;
  retakeAttemptId?: string;
  updatedAtMs?: number;
}

export interface StudentExamRetakeSummary {
  inProgressAttempt?: ExamAttempt;
  finishedAttempts: ExamAttempt[];
  latestFinishedAttempt?: ExamAttempt;
  latestPublishedAttempt?: ExamAttempt;
  latestSubmittedAttempt?: ExamAttempt;
  approvedRequest?: RetakeRequest;
  pendingRequest?: RetakeRequest;
  latestRejectedRequest?: RetakeRequest;
  canStartFresh: boolean;
  canStartApprovedRetake: boolean;
  canRequestRetake: boolean;
  isLocked: boolean;
}

export function evaluateStudentExamRetakeState(
  attempts: ExamAttempt[],
  retakeRequests: RetakeRequest[],
  studentId: string,
  examId: string
): StudentExamRetakeSummary {
  const sortNewest = <T extends { updatedAtMs?: number; submittedAt?: string; startedAt?: string; requestedAt?: string }>(
    list: T[]
  ): T[] =>
    [...list].sort((a, b) => {
      const ta =
        Number(a.updatedAtMs || 0) ||
        Date.parse(a.submittedAt || a.startedAt || a.requestedAt || '') ||
        0;
      const tb =
        Number(b.updatedAtMs || 0) ||
        Date.parse(b.submittedAt || b.startedAt || b.requestedAt || '') ||
        0;
      return tb - ta;
    });

  const examAttempts = sortNewest(
    (attempts || []).filter((a) => a.studentId === studentId && a.examId === examId)
  );
  const inProgressAttempt = examAttempts.find((a) => a.status === 'in-progress');
  const finishedAttempts = examAttempts.filter((a) => a.status !== 'in-progress');
  const latestFinishedAttempt = finishedAttempts[0];
  const latestPublishedAttempt = finishedAttempts.find((a) => a.status === 'published');
  const latestSubmittedAttempt = finishedAttempts.find(
    (a) => a.status === 'submitted' || a.status === 'evaluated'
  );

  const examRequests = sortNewest(
    (retakeRequests || []).filter((r) => r.studentId === studentId && r.examId === examId)
  );
  const approvedRequest = examRequests.find(
    (r) => r.status === 'approved' && !r.retakeAttemptId
  );
  const pendingRequest = examRequests.find((r) => r.status === 'pending');

  const latestFinishedTs = latestFinishedAttempt
    ? Number(latestFinishedAttempt.updatedAtMs || 0) ||
      Date.parse(latestFinishedAttempt.submittedAt || latestFinishedAttempt.startedAt || '') ||
      0
    : 0;
  const latestRejectedRequest = examRequests.find((r) => {
    if (r.status !== 'rejected') return false;
    const reqTs =
      Number(r.updatedAtMs || 0) || Date.parse(r.reviewedAt || r.requestedAt || '') || 0;
    return reqTs >= latestFinishedTs || r.previousAttemptId === latestFinishedAttempt?.id;
  });

  const hasFinished = finishedAttempts.length > 0;
  const canStartFresh = !inProgressAttempt && !hasFinished;
  const canStartApprovedRetake = !inProgressAttempt && hasFinished && Boolean(approvedRequest);
  const canRequestRetake =
    !inProgressAttempt && hasFinished && !approvedRequest && !pendingRequest;
  const isLocked = !inProgressAttempt && hasFinished && !approvedRequest;

  return {
    inProgressAttempt,
    finishedAttempts,
    latestFinishedAttempt,
    latestPublishedAttempt,
    latestSubmittedAttempt,
    approvedRequest,
    pendingRequest,
    latestRejectedRequest,
    canStartFresh,
    canStartApprovedRetake,
    canRequestRetake,
    isLocked,
  };
}

export interface ViolationEvent {
  id: string;
  attemptId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  studentRegId: string;
  type:
    | 'Tab Switching'
    | 'Fullscreen Exit'
    | 'Window Blur'
    | 'Camera Alert'
    | 'Forbidden Key Blocked'
    | 'Copy/Paste Blocked';
  details: string;
  timestamp: string;
  updatedAtMs?: number;
}

export interface CertificateRecord {
  id: string;
  certificateNumber: string;
  attemptId: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  studentId: string;
  studentName: string;
  studentRegId: string;
  section?: string;
  score: number;
  maxScore: number;
  percentage: number;
  grade: string;
  issuedAt: string;
  verifiedAt?: string;
  publishedToStudent?: boolean;
  customRemarks?: string;
  updatedAtMs?: number;
}

export interface ActivityLog {
  id: string;
  type: 'student' | 'exam' | 'result' | 'question' | 'violation';
  text: string;
  timeAgo: string;
  timestamp: string;
  updatedAtMs?: number;
}

export type AccentColorTheme = 'blue' | 'indigo' | 'emerald' | 'purple' | 'rose' | 'amber';

export interface PlatformSettings {
  institutionName: string;
  academicSession?: string;
  adminName: string;
  adminEmail: string;
  contactPhone?: string;
  websiteUrl?: string;
  institutionAddress?: string;
  timezone?: string;
  adminPassword?: string;
  themeMode?: 'light' | 'dark';
  accentColor?: AccentColorTheme;
  uiTheme?: UiThemeId;
  collegeLogoUrl?: string;
  privatePortalMode?: boolean;
  hideWelcomePage?: boolean;
  blockBotsAndSocialPreviews?: boolean;
  enforceCountryRestriction?: boolean;
  allowedCountries?: string[];
  enforceFullscreen: boolean;
  autoSubmitOnMaxViolations: boolean;
  maxViolationsAllowed: number;
  webcamProctoringDefault: boolean;
  defaultPassingPercentage: number;
  lateJoinRemainingTimeOnly: boolean;
}

export interface ExamStoreState {
  isAuthenticated: boolean;
  currentUser: UserProfile;
  subjects: Subject[];
  students: StudentRecord[];
  faculty: FacultyMember[];
  exams: Exam[];
  questions: Question[];
  attempts: ExamAttempt[];
  violations: ViolationEvent[];
  retakeRequests: RetakeRequest[];
  certificates: CertificateRecord[];
  certificateTemplate: CertificateTemplateConfig;
  activities: ActivityLog[];
  staffAuditLogs: StaffAuditEntry[];
  settings: PlatformSettings;
  deletedIds?: string[];
  deletedTimestamps?: Record<string, number>;
  settingsUpdatedAt?: number;
  templateUpdatedAt?: number;
  adminUpdatedAt?: number;
  publicSummary?: {
    enrolledStudentsCount: number;
    liveExamsCount: number;
  };
}

const STORAGE_KEY = 'examflow_live_data_v2';
const SESSION_STORAGE_KEY = 'examflow_session_v2';

export function makeDeterministicStudentDocId(studentId: string): string {
  const cleaned = studentId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return `stu-${cleaned || Date.now()}`;
}

export function makeDeterministicFacultyDocId(staffId: string): string {
  const cleaned = staffId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return `fac-${cleaned || Date.now()}`;
}

export function normalizeAndDedupeSections(cohorts?: string[]): string[] {
  if (!Array.isArray(cohorts)) {
    return ['A'];
  }
  if (cohorts.length === 0) {
    return [];
  }
  const normalizedSet = new Set(cohorts.map((c) => normalizeSection(c)));
  return ALL_SECTIONS.filter((sec) => normalizedSet.has(sec));
}

export interface FacultyScopeLike {
  assignedSubjectIds?: string[];
  assignedSections?: string[];
}

export function isSubjectInFacultyScope(
  faculty: FacultyScopeLike,
  subjectId?: string
): boolean {
  if (!subjectId) return false;
  const subSet = new Set(faculty.assignedSubjectIds || []);
  return subSet.has(subjectId);
}

export function isSectionInFacultyScope(
  faculty: FacultyScopeLike,
  section?: string
): boolean {
  const secSet = new Set(
    normalizeAndDedupeSections(faculty.assignedSections || [])
  );
  if (secSet.size === 0) return false;
  return secSet.has(normalizeSection(section || 'A'));
}

export function isExamInFacultyScope(
  faculty: FacultyScopeLike,
  exam: Pick<Exam, 'subjectId' | 'assignedCohorts' | 'assignedStudentIds'>,
  students: Pick<StudentRecord, 'id' | 'section'>[] = []
): boolean {
  if (!isSubjectInFacultyScope(faculty, exam.subjectId)) return false;
  const secSet = new Set(
    normalizeAndDedupeSections(faculty.assignedSections || [])
  );
  if (secSet.size === 0) return false;

  const examCohorts = normalizeAndDedupeSections(exam.assignedCohorts || []);
  if (examCohorts.some((sec) => secSet.has(sec))) {
    return true;
  }

  const assignedStudentIds = Array.isArray(exam.assignedStudentIds)
    ? exam.assignedStudentIds
    : [];
  if (assignedStudentIds.length > 0 && students.length > 0) {
    const stuById = new Map(students.map((s) => [s.id, s]));
    if (
      assignedStudentIds.some((sid) => {
        const stu = stuById.get(sid);
        return stu ? secSet.has(normalizeSection(stu.section)) : false;
      })
    ) {
      return true;
    }
  }

  // Unassigned draft exams for an assigned subject remain visible to that subject's faculty
  return examCohorts.length === 0 && assignedStudentIds.length === 0;
}

export function isAttemptInFacultyScope(
  faculty: FacultyScopeLike,
  attempt: Pick<ExamAttempt, 'examId' | 'studentId'>,
  exams: Pick<Exam, 'id' | 'subjectId' | 'assignedCohorts' | 'assignedStudentIds'>[],
  students: Pick<StudentRecord, 'id' | 'section'>[]
): boolean {
  const exam = exams.find((e) => e.id === attempt.examId);
  if (!exam || !isExamInFacultyScope(faculty, exam, students)) return false;
  const stu = students.find((s) => s.id === attempt.studentId);
  if (!stu) return false;
  return isSectionInFacultyScope(faculty, stu.section);
}

export function isViolationInFacultyScope(
  faculty: FacultyScopeLike,
  violation: Pick<ViolationEvent, 'examId' | 'studentId'>,
  exams: Pick<Exam, 'id' | 'subjectId' | 'assignedCohorts' | 'assignedStudentIds'>[],
  students: Pick<StudentRecord, 'id' | 'section'>[]
): boolean {
  const exam = exams.find((e) => e.id === violation.examId);
  if (!exam || !isExamInFacultyScope(faculty, exam, students)) return false;
  const stu = students.find((s) => s.id === violation.studentId);
  if (!stu) return false;
  return isSectionInFacultyScope(faculty, stu.section);
}

export function isRetakeInFacultyScope(
  faculty: FacultyScopeLike,
  req: Pick<RetakeRequest, 'examId' | 'studentId' | 'section'>,
  exams: Pick<Exam, 'id' | 'subjectId' | 'assignedCohorts' | 'assignedStudentIds'>[],
  students: Pick<StudentRecord, 'id' | 'section'>[]
): boolean {
  const exam = exams.find((e) => e.id === req.examId);
  if (!exam || !isExamInFacultyScope(faculty, exam, students)) return false;
  const stu = students.find((s) => s.id === req.studentId);
  const resolvedSection = stu?.section || req.section;
  if (!resolvedSection) return false;
  return isSectionInFacultyScope(faculty, resolvedSection);
}

export function filterStateForFacultyScope(
  source: Partial<ExamStoreState>,
  faculty: FacultyScopeLike
): Omit<ExamStoreState, 'isAuthenticated' | 'currentUser'> {
  const seed = createInitialSeedState();
  const allStudents = Array.isArray(source.students) ? source.students : [];
  const allSubjects = Array.isArray(source.subjects) ? source.subjects : [];
  const allExams = Array.isArray(source.exams) ? source.exams : [];
  const allQuestions = Array.isArray(source.questions) ? source.questions : [];
  const allAttempts = Array.isArray(source.attempts) ? source.attempts : [];
  const allViolations = Array.isArray(source.violations) ? source.violations : [];
  const allRetakes = Array.isArray(source.retakeRequests) ? source.retakeRequests : [];
  const allCerts = Array.isArray(source.certificates) ? source.certificates : [];

  const scopedSubjects = allSubjects.filter((s) =>
    isSubjectInFacultyScope(faculty, s.id)
  );
  const scopedStudents = allStudents.filter((s) =>
    isSectionInFacultyScope(faculty, s.section)
  );
  const scopedExams = allExams.filter((e) =>
    isExamInFacultyScope(faculty, e, allStudents)
  );
  const scopedExamIds = new Set(scopedExams.map((e) => e.id));
  const scopedSubjectIds = new Set(scopedSubjects.map((s) => s.id));

  const scopedQuestions = allQuestions.filter(
    (q) => scopedExamIds.has(q.examId) && scopedSubjectIds.has(q.subjectId)
  );
  const scopedAttempts = allAttempts.filter((a) =>
    isAttemptInFacultyScope(faculty, a, allExams, allStudents)
  );
  const scopedAttemptIds = new Set(scopedAttempts.map((a) => a.id));
  const scopedViolations = allViolations.filter((v) =>
    isViolationInFacultyScope(faculty, v, allExams, allStudents)
  );
  const scopedRetakes = allRetakes.filter((r) =>
    isRetakeInFacultyScope(faculty, r, allExams, allStudents)
  );
  const scopedCerts = allCerts.filter((c) => scopedAttemptIds.has(c.attemptId));

  return {
    subjects: scopedSubjects,
    students: scopedStudents,
    faculty: [],
    exams: scopedExams,
    questions: scopedQuestions,
    attempts: scopedAttempts,
    violations: scopedViolations,
    retakeRequests: scopedRetakes,
    certificates: scopedCerts,
    certificateTemplate: source.certificateTemplate || seed.certificateTemplate,
    activities: Array.isArray(source.activities) ? source.activities.slice(0, 20) : [],
    staffAuditLogs: [],
    settings: source.settings || seed.settings,
    deletedIds: Array.isArray(source.deletedIds) ? source.deletedIds : [],
    deletedTimestamps: source.deletedTimestamps || {},
    settingsUpdatedAt: source.settingsUpdatedAt || 0,
    templateUpdatedAt: source.templateUpdatedAt || 0,
    adminUpdatedAt: source.adminUpdatedAt || 0,
    publicSummary: source.publicSummary,
  };
}

const LEGACY_PURGED_QUESTION_IDS = new Set([
  'q-1793854326823-a32',
  'q-1793854397160-tms',
  'q-1793854455536-6bj',
  'q-1793861915239-f4y',
  'q-1793856022167-ruw',
  'q-1793860253544-gue',
  'q-1793854611447-2l5',
  'q-1793861853240-iur',
  'q-1793854501466-mtu',
  'q-1793860336057-zmg',
]);

function mergeArrayById<T extends { id: string; updatedAtMs?: number }>(
  existingArr: T[] = [],
  incomingArr: T[] = [],
  deletedSet: Set<string>,
  isStudentArray = false,
  isAttemptArray = false
): T[] {
  const map = new Map<string, T>();
  const stuIdToKey = new Map<string, string>();
  const statusRank: Record<string, number> = {
    'in-progress': 1,
    submitted: 2,
    evaluated: 3,
    published: 4,
  };

  const processItem = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || '');
    if (!id || deletedSet.has(id) || LEGACY_PURGED_QUESTION_IDS.has(id)) return;

    const normStuId =
      isStudentArray && item.studentId
        ? String(item.studentId).trim().toUpperCase()
        : '';

    if (normStuId) {
      const stuKey = `stuid:${normStuId.toLowerCase()}`;
      if (deletedSet.has(stuKey)) return;
    }

    const idMatch = map.has(id) ? id : undefined;
    const stuMatch = normStuId ? stuIdToKey.get(normStuId) : undefined;
    const matchedKey = idMatch || stuMatch;

    if (!matchedKey) {
      map.set(id, item as T);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
      return;
    }

    const prevIdObj: any = idMatch ? map.get(idMatch) : undefined;
    const prevStuObj: any = stuMatch ? map.get(stuMatch) : undefined;
    const prev: any =
      prevIdObj && prevStuObj && idMatch !== stuMatch
        ? Number(prevIdObj.updatedAtMs || 0) >= Number(prevStuObj.updatedAtMs || 0)
          ? prevIdObj
          : prevStuObj
        : prevIdObj || prevStuObj;

    if (!prev) {
      map.set(id, item as T);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
      return;
    }

    if (isAttemptArray) {
      const prevRank = statusRank[prev.status] || 0;
      const nextRank = statusRank[item.status] || 0;
      if (nextRank > prevRank) {
        map.set(matchedKey, item as T);
        return;
      }
      if (nextRank < prevRank) {
        return;
      }
    }

    const prevTime = Number(prev.updatedAtMs || 0);
    const nextTime = Number(item.updatedAtMs || 0);
    if (nextTime >= prevTime) {
      if (idMatch && idMatch !== id) map.delete(idMatch);
      if (stuMatch && stuMatch !== id) map.delete(stuMatch);
      if (isStudentArray) {
        if (prevIdObj?.studentId) {
          stuIdToKey.delete(String(prevIdObj.studentId).trim().toUpperCase());
        }
        if (prevStuObj?.studentId) {
          stuIdToKey.delete(String(prevStuObj.studentId).trim().toUpperCase());
        }
      }
      const merged = { ...prev, ...item, id } as T;
      map.set(id, merged);
      if (normStuId) {
        stuIdToKey.set(normStuId, id);
      }
    } else if (idMatch && stuMatch && idMatch !== stuMatch) {
      const winnerKey =
        Number(prevIdObj?.updatedAtMs || 0) >= Number(prevStuObj?.updatedAtMs || 0)
          ? idMatch
          : stuMatch;
      const loserKey = winnerKey === idMatch ? stuMatch : idMatch;
      map.delete(loserKey);
    }
  };

  for (const item of existingArr) processItem(item);
  for (const item of incomingArr) processItem(item);

  const uniqueOut: T[] = [];
  const seenIds = new Set<string>();
  const seenStuIds = new Set<string>();
  for (const val of map.values()) {
    const anyVal = val as any;
    const vid = String(anyVal?.id || '');
    if (!vid || seenIds.has(vid)) continue;
    if (isStudentArray && anyVal?.studentId) {
      const vsid = String(anyVal.studentId).trim().toUpperCase();
      if (vsid && seenStuIds.has(vsid)) continue;
      if (vsid) seenStuIds.add(vsid);
    }
    seenIds.add(vid);
    uniqueOut.push(val);
  }
  return uniqueOut;
}

export function mergeSharedPlatformState(
  current: Partial<ExamStoreState>,
  incoming: Partial<ExamStoreState>
): Omit<ExamStoreState, 'isAuthenticated' | 'currentUser'> {
  const seed = createInitialSeedState();

  const currentAdminTime = Number(current.adminUpdatedAt || 0);
  const incomingAdminTime = Number(incoming.adminUpdatedAt || 0);

  // If incoming is remote authoritative Admin state (or newer Admin state), prefer incoming's Admin collections
  // without letting uninitialized local seed data resurrect items or overwrite Admin data.
  const mergedDeletedTimestamps: Record<string, number> = {};
  for (const [k, v] of Object.entries(current.deletedTimestamps || {})) {
    mergedDeletedTimestamps[k] = Math.max(
      mergedDeletedTimestamps[k] || 0,
      Number(v || 0)
    );
  }
  for (const [k, v] of Object.entries(incoming.deletedTimestamps || {})) {
    mergedDeletedTimestamps[k] = Math.max(
      mergedDeletedTimestamps[k] || 0,
      Number(v || 0)
    );
  }

  const deletedSet = new Set<string>([
    ...(Array.isArray(current.deletedIds) ? current.deletedIds : []),
    ...(Array.isArray(incoming.deletedIds) ? incoming.deletedIds : []),
    ...LEGACY_PURGED_QUESTION_IDS,
  ]);

  const unmarkIfNewer = (items?: any[], isStudent = false) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const itemTime = Number(item.updatedAtMs || 0);
      if (!itemTime) continue;
      const id = String(item.id || '');
      const delTime = mergedDeletedTimestamps[id] || 0;
      if (id && delTime > 0 && itemTime > delTime) {
        deletedSet.delete(id);
        delete mergedDeletedTimestamps[id];
      }
      if (isStudent && item.studentId) {
        const stuKey = `stuid:${String(item.studentId).trim().toLowerCase()}`;
        const stuDelTime = mergedDeletedTimestamps[stuKey] || delTime || 0;
        if (stuDelTime > 0 && itemTime > stuDelTime) {
          deletedSet.delete(stuKey);
          deletedSet.delete(id);
          delete mergedDeletedTimestamps[stuKey];
          delete mergedDeletedTimestamps[id];
        }
      }
    }
  };

  unmarkIfNewer(current.students, true);
  unmarkIfNewer(incoming.students, true);
  unmarkIfNewer(current.subjects);
  unmarkIfNewer(incoming.subjects);
  unmarkIfNewer(current.exams);
  unmarkIfNewer(incoming.exams);
  unmarkIfNewer(current.questions);
  unmarkIfNewer(incoming.questions);

  const students = sortStudentsBySectionAndName(
    mergeArrayById<StudentRecord>(
      current.students || [],
      incoming.students || [],
      deletedSet,
      true,
      false
    ).map((stu) => ({
      ...stu,
      studentId: stu.studentId.trim().toUpperCase(),
      section: normalizeSection(stu.section),
    }))
  );

  const subjects = mergeArrayById<Subject>(
    current.subjects || [],
    incoming.subjects || [],
    deletedSet
  ).map((sub) => {
    const clean = normalizeAndDedupeSections(sub.cohorts);
    return {
      ...sub,
      cohorts: clean.length > 0 ? clean : ['A'],
    };
  });

  let exams = mergeArrayById<Exam>(
    current.exams || [],
    incoming.exams || [],
    deletedSet
  ).map((ex) => ({
    ...ex,
    assignedCohorts: Array.isArray(ex.assignedCohorts)
      ? normalizeAndDedupeSections(ex.assignedCohorts)
      : [...ALL_SECTIONS],
    assignedStudentIds: Array.isArray(ex.assignedStudentIds)
      ? Array.from(new Set(ex.assignedStudentIds))
      : [],
  }));

  const rawQuestions = mergeArrayById<Question>(
    current.questions || [],
    incoming.questions || [],
    deletedSet
  );

  // Strip out any corrupted PDF binary mojibake questions if previously saved
  const isMojibakeQuestion = (text?: string): boolean => {
    if (!text || typeof text !== 'string') return true;
    const trimmed = text.trim();
    if (!trimmed) return true;
    let badCount = 0;
    let asciiAlphaNum = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const code = trimmed.charCodeAt(i);
      if (
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) ||
        (code >= 48 && code <= 57)
      ) {
        asciiAlphaNum++;
      } else if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
        badCount += 2;
      } else if (code >= 127 && code <= 255) {
        badCount++;
      } else if (code === 65533) {
        badCount += 2;
      }
    }
    if (asciiAlphaNum === 0) return true;
    return badCount / trimmed.length > 0.12;
  };

  const questions = rawQuestions
    .filter((q) => !isMojibakeQuestion(q.text))
    .map((q) => {
      if (q.type !== 'programming') return q;
      const lang = normalizeToNativeLanguage(q.programmingLanguage || 'c');
      const normalizedQ =
        lang !== q.programmingLanguage ? { ...q, programmingLanguage: lang } : q;
      const rawCode = normalizedQ.starterCode || '';
      const hasTodo = /TODO|Write your logic|Write your solution/i.test(rawCode);
      const isLeakedSolution =
        !hasTodo &&
        /\b(?:printf|cout|System\.out\.print|Console\.Write|fmt\.Print|println!|print\s*\()\b/.test(
          rawCode
        );
      if (!rawCode.trim() || isLeakedSolution) {
        return {
          ...normalizedQ,
          starterCode:
            STARTER_CODE_TEMPLATES[lang] || STARTER_CODE_TEMPLATES.c,
        };
      }
      return normalizedQ;
    });

  // Auto-link students in matching sections to exams while preserving Admin's exam status (Draft vs Published)
  exams = exams.map((ex) => {
    const examQuestions = questions.filter((q) => q.examId === ex.id);
    const qSum = examQuestions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
    const nextCohorts = Array.isArray(ex.assignedCohorts)
      ? normalizeAndDedupeSections(ex.assignedCohorts)
      : [...ALL_SECTIONS];
    const nextAssigned = new Set(ex.assignedStudentIds || []);
    for (const stu of students) {
      if (nextCohorts.includes(stu.section)) {
        nextAssigned.add(stu.id);
      }
    }
    return {
      ...ex,
      status: ex.status || 'Published',
      totalMarks: qSum > 0 ? qSum : ex.totalMarks,
      assignedCohorts: nextCohorts,
      assignedStudentIds: Array.from(nextAssigned),
    };
  });

  const attempts = mergeArrayById<ExamAttempt>(
    current.attempts || [],
    incoming.attempts || [],
    deletedSet,
    false,
    true
  );

  const violations = mergeArrayById<ViolationEvent>(
    current.violations || [],
    incoming.violations || [],
    deletedSet
  );

  const retakeRequests = mergeArrayById<RetakeRequest>(
    current.retakeRequests || [],
    incoming.retakeRequests || [],
    deletedSet
  );

  const certificates = mergeArrayById<CertificateRecord>(
    current.certificates || [],
    incoming.certificates || [],
    deletedSet
  );

  // Ensure every eligible finished attempt (passed OR exam set to All Submitted Participants) has an attached certificate
  const examEligibilityMap = new Map(
    exams.map((e) => [e.id, e.certificateEligibility || 'passed'])
  );
  for (const att of attempts) {
    const isParticipationEligible =
      examEligibilityMap.get(att.examId) === 'submitted' &&
      att.status !== 'in-progress';
    const isEligible = Boolean(att.passed || isParticipationEligible);
    if (
      isEligible &&
      !deletedSet.has(`cert-revoked:${att.id}`) &&
      !certificates.some((c) => c.attemptId === att.id)
    ) {
      const grade = !att.passed
        ? 'Participant'
        : att.percentage >= 90
        ? 'A+ (Distinction)'
        : att.percentage >= 80
        ? 'A (First Class)'
        : att.percentage >= 70
        ? 'B+ (Merit)'
        : 'B (Pass)';
      const maxCertSeq = certificates.reduce((maxVal, c) => {
        const m = String(c.certificateNumber || '').match(/-(\d+)$/);
        const n = m ? Number(m[1]) : 0;
        return Number.isFinite(n) && n > maxVal ? n : maxVal;
      }, certificates.length);
      certificates.push({
        id: `cert-auto-${att.id}`,
        certificateNumber: `EF-2026-${(att.subjectName || 'EXM')
          .slice(0, 3)
          .toUpperCase()}-${String(maxCertSeq + 1).padStart(3, '0')}`,
        attemptId: att.id,
        examId: att.examId,
        examTitle: att.examTitle,
        subjectName: att.subjectName,
        studentId: att.studentId,
        studentName: att.studentName,
        studentRegId: att.studentRegId,
        score: att.totalScore,
        maxScore: att.maxScore,
        percentage: att.percentage,
        grade,
        issuedAt: (att.submittedAt || new Date().toISOString()).split('T')[0],
        publishedToStudent: true,
        customRemarks: att.passed
          ? 'Awarded for passing the proctored examination with verified distinction.'
          : 'Awarded for active participation and completion of the examination.',
        updatedAtMs: att.updatedAtMs || Date.now(),
      });
    }
  }

  const activities = mergeArrayById<ActivityLog>(
    current.activities || [],
    incoming.activities || [],
    deletedSet
  ).slice(0, 20);

  const currentSettingsTime = Number(current.settingsUpdatedAt || 0);
  const incomingSettingsTime = Number(incoming.settingsUpdatedAt || 0);
  const rawSettings: PlatformSettings =
    incomingSettingsTime > currentSettingsTime || currentSettingsTime === 0
      ? {
          ...seed.settings,
          ...(current.settings || {}),
          ...(incoming.settings || {}),
        }
      : {
          ...seed.settings,
          ...(incoming.settings || {}),
          ...(current.settings || {}),
        };
  // Never store or expose plaintext admin passwords in shared state
  const { adminPassword: _strippedPassword, ...mergedSettings } = rawSettings;
  const rawLogo = String(mergedSettings.collegeLogoUrl || '').trim();
  const normalizedLogo =
    !rawLogo ||
    rawLogo.includes('college-logo-bd9fb83a48b7') ||
    rawLogo.startsWith('/assets/aistudio/')
      ? '/assets/panimalar-crest.png'
      : rawLogo;
  const settings: PlatformSettings = {
    ...mergedSettings,
    collegeLogoUrl: normalizedLogo,
  };

  const currentTemplateTime = Number(current.templateUpdatedAt || 0);
  const incomingTemplateTime = Number(incoming.templateUpdatedAt || 0);
  const rawMergedTemplate =
    incomingTemplateTime >= currentTemplateTime
      ? incoming.certificateTemplate || current.certificateTemplate
      : current.certificateTemplate || incoming.certificateTemplate;
  const certificateTemplate: CertificateTemplateConfig = normalizeCertificateTemplate(
    rawMergedTemplate
  );

  const faculty = mergeArrayById<FacultyMember>(
    current.faculty || [],
    incoming.faculty || [],
    deletedSet
  ).map((f) => ({
    ...f,
    role: 'faculty' as const,
    assignedSubjectIds: Array.isArray(f.assignedSubjectIds)
      ? Array.from(new Set(f.assignedSubjectIds.filter(Boolean)))
      : [],
    assignedSections: normalizeAndDedupeSections(f.assignedSections || []),
    status: f.status === 'Inactive' ? ('Inactive' as const) : ('Active' as const),
  }));

  const staffAuditLogs = mergeArrayById<StaffAuditEntry>(
    current.staffAuditLogs || [],
    incoming.staffAuditLogs || [],
    deletedSet
  )
    .sort((a, b) => Number(b.updatedAtMs || 0) - Number(a.updatedAtMs || 0))
    .slice(0, 120);

  return {
    subjects,
    students,
    faculty,
    exams,
    questions,
    attempts,
    violations,
    retakeRequests,
    certificates,
    certificateTemplate,
    activities,
    staffAuditLogs,
    settings,
    deletedIds: Array.from(deletedSet),
    deletedTimestamps: mergedDeletedTimestamps,
    settingsUpdatedAt: Math.max(currentSettingsTime, incomingSettingsTime),
    templateUpdatedAt: Math.max(currentTemplateTime, incomingTemplateTime),
    adminUpdatedAt: Math.max(currentAdminTime, incomingAdminTime),
    publicSummary: incoming.publicSummary ?? current.publicSummary,
  };
}

function createInitialSeedState(): ExamStoreState {
  const subjects: Subject[] = [];
  const students: StudentRecord[] = [];
  const faculty: FacultyMember[] = [];
  const exams: Exam[] = [];
  const questions: Question[] = [];
  const attempts: ExamAttempt[] = [];
  const violations: ViolationEvent[] = [];
  const retakeRequests: RetakeRequest[] = [];
  const certificates: CertificateRecord[] = [];
  const activities: ActivityLog[] = [];
  const staffAuditLogs: StaffAuditEntry[] = [];

  return {
    isAuthenticated: false,
    currentUser: {
      id: 'admin-1',
      name: 'Administrator',
      email: 'admin@examflow.edu',
      role: 'admin',
    },
    subjects,
    students,
    faculty,
    exams,
    questions,
    attempts,
    violations,
    retakeRequests,
    certificates,
    certificateTemplate: { ...DEFAULT_CERTIFICATE_TEMPLATE },
    activities,
    staffAuditLogs,
    settings: {
      institutionName: 'Panimalar Engineering College',
      academicSession: '2025 - 2026 Academic Year',
      adminName: 'Administrator',
      adminEmail: '',
      contactPhone: '',
      websiteUrl: 'https://panimalar.ac.in',
      institutionAddress:
        'Department of AI and Data Science, Panimalar Engineering College, Chennai',
      timezone: 'UTC+05:30 (Indian Standard Time)',
      themeMode: 'light',
      accentColor: 'blue',
      collegeLogoUrl: '/assets/panimalar-crest.png',
      privatePortalMode: true,
      hideWelcomePage: false,
      blockBotsAndSocialPreviews: true,
      enforceCountryRestriction: false,
      allowedCountries: ['IN'],
      enforceFullscreen: true,
      autoSubmitOnMaxViolations: true,
      maxViolationsAllowed: 3,
      webcamProctoringDefault: true,
      defaultPassingPercentage: 50,
      lateJoinRemainingTimeOnly: true,
    },
    deletedIds: [],
    deletedTimestamps: {},
    settingsUpdatedAt: 1000,
    templateUpdatedAt: 1000,
    adminUpdatedAt: 0,
  };
}

export interface PlatformDataCounts {
  students: number;
  subjects: number;
  exams: number;
  questions: number;
  attempts: number;
  violations: number;
  certificates: number;
  total: number;
}

export function summarizePlatformDataCounts(
  state?: Partial<ExamStoreState> | Record<string, any> | null
): PlatformDataCounts {
  const students = Array.isArray(state?.students) ? state.students.length : 0;
  const subjects = Array.isArray(state?.subjects) ? state.subjects.length : 0;
  const exams = Array.isArray(state?.exams) ? state.exams.length : 0;
  const questions = Array.isArray(state?.questions) ? state.questions.length : 0;
  const attempts = Array.isArray(state?.attempts) ? state.attempts.length : 0;
  const violations = Array.isArray(state?.violations) ? state.violations.length : 0;
  const certificates = Array.isArray(state?.certificates) ? state.certificates.length : 0;
  return {
    students,
    subjects,
    exams,
    questions,
    attempts,
    violations,
    certificates,
    total: students + subjects + exams + questions + attempts + violations + certificates,
  };
}

export function hasCollectionRecords(
  state?: Partial<ExamStoreState> | Record<string, any> | null
): boolean {
  return summarizePlatformDataCounts(state).total > 0;
}

export function formatPlatformCountsSummary(counts: PlatformDataCounts): string {
  const parts: string[] = [];
  if (counts.students > 0) parts.push(`${counts.students} student${counts.students === 1 ? '' : 's'}`);
  if (counts.subjects > 0) parts.push(`${counts.subjects} subject${counts.subjects === 1 ? '' : 's'}`);
  if (counts.exams > 0) parts.push(`${counts.exams} exam${counts.exams === 1 ? '' : 's'}`);
  if (counts.questions > 0) parts.push(`${counts.questions} question${counts.questions === 1 ? '' : 's'}`);
  if (counts.attempts > 0) parts.push(`${counts.attempts} attempt${counts.attempts === 1 ? '' : 's'}`);
  if (counts.certificates > 0) parts.push(`${counts.certificates} certificate${counts.certificates === 1 ? '' : 's'}`);
  return parts.length > 0 ? parts.join(', ') : '0 records';
}

export function shouldPreserveLocalCollectionsOverEmptyRemote(
  localState: Partial<ExamStoreState>,
  remoteState: Partial<ExamStoreState>
): boolean {
  if (!hasCollectionRecords(localState) || hasCollectionRecords(remoteState)) {
    return false;
  }
  const deletedSet = new Set<string>(
    Array.isArray(remoteState.deletedIds) ? remoteState.deletedIds : []
  );
  const allLocalIds: string[] = [
    ...(Array.isArray(localState.students) ? localState.students.map((s) => s.id) : []),
    ...(Array.isArray(localState.faculty) ? localState.faculty.map((f) => f.id) : []),
    ...(Array.isArray(localState.subjects) ? localState.subjects.map((s) => s.id) : []),
    ...(Array.isArray(localState.exams) ? localState.exams.map((e) => e.id) : []),
    ...(Array.isArray(localState.questions) ? localState.questions.map((q) => q.id) : []),
    ...(Array.isArray(localState.attempts) ? localState.attempts.map((a) => a.id) : []),
    ...(Array.isArray(localState.certificates) ? localState.certificates.map((c) => c.id) : []),
  ].filter(Boolean);

  // If any local record was NOT explicitly deleted in remoteState.deletedIds,
  // treat the empty remote payload as an ephemeral container reset and preserve local records.
  return allLocalIds.some((id) => !deletedSet.has(id));
}

export interface CloudSyncStatus {
  connected: boolean;
  email: string | null;
  lastCloudSyncedAt: number | null;
  lastCloudRestoredAt: number | null;
  isRestoring: boolean;
  isBackingUp: boolean;
  message: string | null;
  error: string | null;
}

class ExamStore {
  private state: ExamStoreState;
  private listeners: Set<() => void> = new Set();
  private isApplyingRemote = false;
  private lastIssuedTs = 0;
  private syncInFlight = false;
  private lastRemoteApiUpdatedAt = -1;
  // Server-verified Admin, Faculty & Student Bearer tokens held strictly in memory (never in localStorage or sessionStorage)
  private adminSessionToken: string | null = null;
  private facultySessionToken: string | null = null;
  private studentSessionToken: string | null = null;
  // Set to true when server verifies the persistent HttpOnly session cookie
  private adminCookieAuthenticated = false;
  private facultyCookieAuthenticated = false;
  private studentCookieAuthenticated = false;
  // Non-secret UI hint indicating a session was active prior to refresh so App avoids welcome flash
  private adminSessionHintOnBoot = false;
  private facultySessionHintOnBoot = false;
  private studentSessionHintOnBoot = false;
  // Firestore Cloud Backup & Real-Time Restore state (Admin-only via verified Firebase Google Auth)
  private cloudSyncInitialized = false;
  private cloudAuthUnsub: (() => void) | null = null;
  private cloudSnapshotUnsub: (() => void) | null = null;
  private cloudMirrorTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudAutoRestoreAttempted = false;
  private cloudSyncStatus: CloudSyncStatus = {
    connected: false,
    email: null,
    lastCloudSyncedAt: null,
    lastCloudRestoredAt: null,
    isRestoring: false,
    isBackingUp: false,
    message: null,
    error: null,
  };

  private compilerCapabilitiesHydrated = false;

  constructor() {
    this.state = this.loadFromStorage();
    if (typeof window !== 'undefined') {
      this.initCrossDeviceSync();
      if (this.state.isAuthenticated) {
        void this.hydrateCompilerCapabilities();
      }
    }
  }

  public getCloudSyncStatus(): CloudSyncStatus {
    return { ...this.cloudSyncStatus };
  }

  private emitListeners() {
    if (
      typeof window !== 'undefined' &&
      this.state.isAuthenticated &&
      !this.compilerCapabilitiesHydrated
    ) {
      void this.hydrateCompilerCapabilities();
    }
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate UI listener errors
      }
    }
  }

  private updateCloudSyncStatus(patch: Partial<CloudSyncStatus>) {
    this.cloudSyncStatus = {
      ...this.cloudSyncStatus,
      ...patch,
    };
    this.emitListeners();
  }

  private async hydrateCompilerCapabilities() {
    if (this.compilerCapabilitiesHydrated || !this.state.isAuthenticated) return;
    this.compilerCapabilitiesHydrated = true;
    try {
      const resp = await fetch('/api/compilers', {
        method: 'GET',
        credentials: 'include',
        headers: this.getActiveAuthHeaders(false),
      });
      if (!resp.ok) {
        this.compilerCapabilitiesHydrated = false;
        return;
      }
      const data = await resp.json();
      if (data?.ok && Array.isArray(data.compilers)) {
        const changed = applyLiveCompilerMetadata(data.compilers);
        if (changed) {
          this.emitListeners();
        }
      }
    } catch {
      this.compilerCapabilitiesHydrated = false;
      // Keep default C23/C++23 labels if server metadata endpoint is temporarily unreachable
    }
  }

  public hasAdminSessionHint(): boolean {
    return this.adminSessionHintOnBoot;
  }

  public hasSessionHint(): boolean {
    return (
      this.adminSessionHintOnBoot ||
      this.facultySessionHintOnBoot ||
      this.studentSessionHintOnBoot
    );
  }

  public getAdminAuthHeaders(includeJson = true): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Requested-With': 'ExamFlow-Client',
    };
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.adminSessionToken) {
      headers.Authorization = `Bearer ${this.adminSessionToken}`;
    }
    return headers;
  }

  private getActiveAuthHeaders(includeJson = true): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Requested-With': 'ExamFlow-Client',
    };
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    const token =
      this.adminSessionToken ||
      this.facultySessionToken ||
      this.studentSessionToken;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private hasActiveAdminAuth(): boolean {
    return Boolean(this.adminSessionToken || this.adminCookieAuthenticated);
  }

  private hasActiveStudentAuth(): boolean {
    return Boolean(this.studentSessionToken || this.studentCookieAuthenticated);
  }

  private isStaffAuthenticated(): boolean {
    return (
      this.state.isAuthenticated &&
      (this.state.currentUser.role === 'admin' ||
        this.state.currentUser.role === 'faculty')
    );
  }

  private getActiveStaffRole(): 'admin' | 'faculty' {
    return this.state.currentUser.role === 'faculty' ? 'faculty' : 'admin';
  }

  /**
   * Resilient API fetch with timeout and automatic retry on transient network drops
   * or server cold-start/restart statuses (502/503/504).
   */
  private async fetchApiWithRetry(
    url: string,
    init: RequestInit = {},
    maxAttempts = 3,
    timeoutMs = 15000
  ): Promise<Response> {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller
        ? globalThis.setTimeout(() => controller.abort(), timeoutMs)
        : null;
      try {
        const res = await fetch(url, {
          credentials: 'include',
          ...init,
          signal: controller ? controller.signal : init.signal,
        });
        if (timer) globalThis.clearTimeout(timer);
        if (
          (res.status === 502 || res.status === 503 || res.status === 504) &&
          attempt < maxAttempts
        ) {
          await new Promise((r) => globalThis.setTimeout(r, attempt * 500));
          continue;
        }
        return res;
      } catch (err) {
        if (timer) globalThis.clearTimeout(timer);
        lastError = err;
        if (attempt < maxAttempts) {
          await new Promise((r) => globalThis.setTimeout(r, attempt * 500));
          continue;
        }
      }
    }
    throw lastError || new Error('Network request failed');
  }

  private nextTimestamp(): number {
    let maxExisting = Math.max(
      Date.now(),
      this.lastIssuedTs,
      Number(this.state?.adminUpdatedAt || 0),
      Number(this.state?.settingsUpdatedAt || 0),
      Number(this.state?.templateUpdatedAt || 0)
    );
    if (this.state) {
      for (const ex of this.state.exams || []) {
        if (ex.updatedAtMs && ex.updatedAtMs > maxExisting) maxExisting = ex.updatedAtMs;
      }
      for (const q of this.state.questions || []) {
        if (q.updatedAtMs && q.updatedAtMs > maxExisting) maxExisting = q.updatedAtMs;
      }
      for (const s of this.state.students || []) {
        if (s.updatedAtMs && s.updatedAtMs > maxExisting) maxExisting = s.updatedAtMs;
      }
      for (const f of this.state.faculty || []) {
        if (f.updatedAtMs && f.updatedAtMs > maxExisting) maxExisting = f.updatedAtMs;
      }
      for (const sub of this.state.subjects || []) {
        if (sub.updatedAtMs && sub.updatedAtMs > maxExisting) maxExisting = sub.updatedAtMs;
      }
      for (const att of this.state.attempts || []) {
        if (att.updatedAtMs && att.updatedAtMs > maxExisting) maxExisting = att.updatedAtMs;
      }
      if (this.state.deletedTimestamps) {
        for (const ts of Object.values(this.state.deletedTimestamps)) {
          if (Number(ts || 0) > maxExisting) maxExisting = Number(ts || 0);
        }
      }
    }
    const next = Math.max(Date.now(), maxExisting + 1);
    this.lastIssuedTs = next;
    return next;
  }

  private getSharedPayload(): Omit<ExamStoreState, 'isAuthenticated' | 'currentUser'> {
    const { isAuthenticated: _auth, currentUser: _user, ...shared } = this.state;
    const { adminPassword: _removedPass, ...safeSettings } = shared.settings;
    return {
      ...shared,
      settings: safeSettings,
    };
  }

  private initCrossDeviceSync() {
    // 1. Immediately pull role-scoped Express /api/state (~3ms) on boot
    void this.syncWithRemoteNow(false, false);

    // 2. Lightweight Express /api/state poll every 15s (skips hidden tabs & unchanged timestamps)
    setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.syncWithRemoteNow(false, false);
    }, 15000);

    window.addEventListener('focus', () => {
      void this.syncWithRemoteNow(false, false);
    });
    window.addEventListener('online', () => {
      const canPushAdmin =
        this.state.isAuthenticated &&
        this.state.currentUser.role === 'admin' &&
        Number(this.state.adminUpdatedAt || 0) > 0;
      void this.syncWithRemoteNow(canPushAdmin, false);
    });
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          this.applyRemoteState(parsed);
        } catch {
          // ignore
        }
      }
    });
  }

  private applyRemoteState(remoteState: Partial<ExamStoreState>) {
    if (!remoteState || typeof remoteState !== 'object') return;
    const beforeJson = JSON.stringify(this.getSharedPayload());

    const localAdminTime = Number(this.state.adminUpdatedAt || 0);
    const remoteAdminTime = Number(remoteState.adminUpdatedAt || 0);
    const isAdminSession =
      this.state.isAuthenticated && this.state.currentUser.role === 'admin';
    const isFacultySession =
      this.state.isAuthenticated && this.state.currentUser.role === 'faculty';
    const isStudentSession =
      this.state.isAuthenticated && this.state.currentUser.role === 'student';

    let baseForMerge: Partial<ExamStoreState> = this.state;
    let shouldPushLocalRecoveryToServer = false;

    if (!this.state.isAuthenticated) {
      // Unauthenticated public view: update branding settings & publicSummary in memory only,
      // without erasing cached local collections while a saved session cookie is still restoring.
      const nextSettings = remoteState.settings
        ? { ...this.state.settings, ...remoteState.settings }
        : this.state.settings;
      const nextSummary = remoteState.publicSummary ?? this.state.publicSummary;
      const nextSettingsTs =
        remoteState.settingsUpdatedAt ?? this.state.settingsUpdatedAt;
      const changed =
        JSON.stringify(nextSettings) !== JSON.stringify(this.state.settings) ||
        JSON.stringify(nextSummary) !== JSON.stringify(this.state.publicSummary);
      if (changed) {
        this.isApplyingRemote = true;
        this.state = {
          ...this.state,
          settings: nextSettings,
          publicSummary: nextSummary,
          settingsUpdatedAt: nextSettingsTs,
        };
        this.emitListeners();
        this.isApplyingRemote = false;
      }
      return;
    } else if (isFacultySession) {
      // Faculty session: treat server's dual-scoped (assignedSubjectIds ∩ assignedSections) projection as authoritative
      baseForMerge = {
        ...this.state,
        faculty: [],
        staffAuditLogs: [],
        students: remoteState.students ?? [],
        subjects: remoteState.subjects ?? [],
        exams: remoteState.exams ?? [],
        questions: remoteState.questions ?? [],
        attempts: remoteState.attempts ?? [],
        violations: remoteState.violations ?? [],
        retakeRequests: remoteState.retakeRequests ?? [],
        certificates: remoteState.certificates ?? [],
        deletedIds: remoteState.deletedIds ?? this.state.deletedIds,
        deletedTimestamps:
          remoteState.deletedTimestamps ?? this.state.deletedTimestamps,
        settings: remoteState.settings ?? this.state.settings,
        certificateTemplate:
          remoteState.certificateTemplate ?? this.state.certificateTemplate,
        publicSummary: remoteState.publicSummary ?? this.state.publicSummary,
        settingsUpdatedAt:
          remoteState.settingsUpdatedAt ?? this.state.settingsUpdatedAt,
        templateUpdatedAt:
          remoteState.templateUpdatedAt ?? this.state.templateUpdatedAt,
        adminUpdatedAt: remoteAdminTime || localAdminTime,
      };
    } else if (isStudentSession) {
      // Student session: treat server's role-scoped projection as authoritative for catalog
      // while preserving newer local in-progress attempts/violations via updatedAtMs merge
      baseForMerge = {
        ...this.state,
        faculty: [],
        staffAuditLogs: [],
        students: remoteState.students ?? [],
        subjects: remoteState.subjects ?? [],
        exams: remoteState.exams ?? [],
        questions: remoteState.questions ?? [],
        attempts: this.state.attempts,
        violations: this.state.violations,
        retakeRequests: this.state.retakeRequests || [],
        certificates: remoteState.certificates ?? this.state.certificates,
        deletedIds: remoteState.deletedIds ?? this.state.deletedIds,
        deletedTimestamps:
          remoteState.deletedTimestamps ?? this.state.deletedTimestamps,
        settings: remoteState.settings ?? this.state.settings,
        certificateTemplate:
          remoteState.certificateTemplate ?? this.state.certificateTemplate,
        publicSummary: remoteState.publicSummary ?? this.state.publicSummary,
        settingsUpdatedAt:
          remoteState.settingsUpdatedAt ?? this.state.settingsUpdatedAt,
        templateUpdatedAt:
          remoteState.templateUpdatedAt ?? this.state.templateUpdatedAt,
        adminUpdatedAt: remoteAdminTime || localAdminTime,
      };
    } else if (
      isAdminSession &&
      shouldPreserveLocalCollectionsOverEmptyRemote(this.state, remoteState)
    ) {
      // Ephemeral server disk restarted empty while Admin still has local/cloud records:
      // preserve Admin collections and immediately rehydrate the Express server.
      shouldPushLocalRecoveryToServer = true;
      baseForMerge = {
        ...this.state,
        adminUpdatedAt: Math.max(localAdminTime, remoteAdminTime, Date.now()),
      };
    } else if (
      remoteAdminTime > localAdminTime ||
      (!isAdminSession &&
        ((remoteState.students && remoteState.students.length > 0) ||
          (remoteState.deletedIds && remoteState.deletedIds.length > 0)))
    ) {
      baseForMerge = {
        ...this.state,
        students: remoteState.students ?? this.state.students,
        faculty: remoteState.faculty ?? this.state.faculty,
        subjects: remoteState.subjects ?? this.state.subjects,
        exams: remoteState.exams ?? this.state.exams,
        questions: remoteState.questions ?? this.state.questions,
        staffAuditLogs: remoteState.staffAuditLogs ?? this.state.staffAuditLogs,
        deletedIds: remoteState.deletedIds ?? this.state.deletedIds,
        deletedTimestamps:
          remoteState.deletedTimestamps ?? this.state.deletedTimestamps,
        settings: remoteState.settings ?? this.state.settings,
        certificateTemplate:
          remoteState.certificateTemplate ?? this.state.certificateTemplate,
        publicSummary: remoteState.publicSummary ?? this.state.publicSummary,
        settingsUpdatedAt:
          remoteState.settingsUpdatedAt ?? this.state.settingsUpdatedAt,
        templateUpdatedAt:
          remoteState.templateUpdatedAt ?? this.state.templateUpdatedAt,
        adminUpdatedAt: remoteAdminTime || localAdminTime,
      };
    }

    const merged = mergeSharedPlatformState(baseForMerge, remoteState);
    const afterJson = JSON.stringify(merged);

    if (shouldPushLocalRecoveryToServer && !this.isApplyingRemote) {
      this.state = {
        ...this.state,
        ...merged,
        adminUpdatedAt: Math.max(
          Number(merged.adminUpdatedAt || 0),
          remoteAdminTime + 1,
          Date.now()
        ),
      };
      this.saveToStorage();
      this.emitListeners();
      void this.pushStateToRemote('admin');
      return;
    }

    if (beforeJson !== afterJson) {
      this.isApplyingRemote = true;
      let nextCurrentUser = this.state.currentUser;
      if (isStudentSession) {
        const matchedStu = merged.students.find(
          (s) =>
            s.id === this.state.currentUser.id ||
            (this.state.currentUser.studentId &&
              s.studentId.toLowerCase() ===
                this.state.currentUser.studentId.toLowerCase())
        );
        if (matchedStu) {
          nextCurrentUser = {
            ...this.state.currentUser,
            id: matchedStu.id,
            name: matchedStu.name,
            email: matchedStu.email,
            studentId: matchedStu.studentId,
            department: matchedStu.department,
            year: matchedStu.year,
            section: matchedStu.section,
            phone: matchedStu.phone,
            dateOfBirth: matchedStu.dateOfBirth,
            gender: matchedStu.gender,
            cgpa: matchedStu.cgpa,
            address: matchedStu.address,
            city: matchedStu.city,
            guardianName: matchedStu.guardianName,
            guardianPhone: matchedStu.guardianPhone,
            linkedinUrl: matchedStu.linkedinUrl,
            githubUrl: matchedStu.githubUrl,
            skills: matchedStu.skills,
            bio: matchedStu.bio,
          };
        }
      }

      this.state = {
        ...this.state,
        ...merged,
        currentUser: nextCurrentUser,
      };
      this.saveToStorage();
      for (const listener of this.listeners) {
        listener();
      }
      this.isApplyingRemote = false;
    }
  }

  public async syncWithRemoteNow(
    pushBackIfLocalHasData = false,
    _includeFirestoreFetch = false
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    if (this.syncInFlight && !pushBackIfLocalHasData) return;
    this.syncInFlight = true;
    try {
      const stateHeaders: Record<string, string> = {
        Accept: 'application/json',
        ...this.getActiveAuthHeaders(false),
      };
      const apiRes = await this.fetchApiWithRetry(
        '/api/state',
        {
          method: 'GET',
          headers: stateHeaders,
          cache: 'no-store',
        },
        2
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

      const apiUpdatedAt = Number(apiRes?.updatedAt || 0);
      if (
        !pushBackIfLocalHasData &&
        apiUpdatedAt > 0 &&
        apiUpdatedAt === this.lastRemoteApiUpdatedAt
      ) {
        return;
      }
      if (apiUpdatedAt > 0) {
        this.lastRemoteApiUpdatedAt = apiUpdatedAt;
      }

      if (apiRes?.state && typeof apiRes.state === 'object') {
        const hasRemoteData =
          Number(apiRes.state.adminUpdatedAt || 0) > 0 ||
          Boolean(apiRes.state.publicSummary) ||
          Boolean(apiRes.state.settings) ||
          (Array.isArray(apiRes.state.students) && apiRes.state.students.length > 0) ||
          (Array.isArray(apiRes.state.subjects) && apiRes.state.subjects.length > 0) ||
          (Array.isArray(apiRes.state.exams) && apiRes.state.exams.length > 0) ||
          (Array.isArray(apiRes.state.deletedIds) && apiRes.state.deletedIds.length > 0);

        if (hasRemoteData) {
          this.applyRemoteState(apiRes.state);
        } else if (
          this.state.isAuthenticated &&
          this.state.currentUser.role === 'admin'
        ) {
          await this.pushStateToRemote('admin');
          return;
        }
      }

      if (pushBackIfLocalHasData) {
        const activeRole = this.state.isAuthenticated
          ? this.state.currentUser.role
          : 'anonymous';
        if (
          activeRole === 'admin' ||
          activeRole === 'faculty' ||
          activeRole === 'student'
        ) {
          await this.pushStateToRemote(activeRole);
        }
      }
    } catch {
      // ignore offline sync errors
    } finally {
      this.syncInFlight = false;
    }
  }

  private async pushStateToRemote(
    explicitRole?: 'admin' | 'faculty' | 'student'
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    const role: 'admin' | 'faculty' | 'student' | 'anonymous' =
      explicitRole ||
      (this.state.isAuthenticated ? this.state.currentUser.role : 'anonymous');

    // Never allow unauthenticated / anonymous clients to push state to remote
    if (role === 'anonymous') return;

    const shared = this.getSharedPayload();
    try {
      if (role === 'admin') {
        if (!this.hasActiveAdminAuth()) {
          return;
        }
        const apiRaw = await this.fetchApiWithRetry(
          '/api/state/sync',
          {
            method: 'POST',
            headers: this.getAdminAuthHeaders(true),
            body: JSON.stringify({ state: shared, role: 'admin' }),
          },
          2
        ).catch(() => null);

        if (apiRaw && apiRaw.status === 401) {
          this.adminSessionToken = null;
          this.adminCookieAuthenticated = false;
          this.state.isAuthenticated = false;
          this.saveToStorage();
          for (const listener of this.listeners) {
            try {
              listener();
            } catch {
              // isolate UI listener errors
            }
          }
          return;
        }

        const apiRes = apiRaw && apiRaw.ok ? await apiRaw.json().catch(() => null) : null;
        if (apiRes?.state && typeof apiRes.state === 'object') {
          if (apiRes.updatedAt) {
            this.lastRemoteApiUpdatedAt = Number(apiRes.updatedAt);
          }
          this.applyRemoteState(apiRes.state);
        }
        // Mirror non-empty Admin state to Cloud Firestore whenever Google Cloud Sync is connected
        this.scheduleCloudFirestoreMirror();
      } else if (role === 'faculty') {
        // Faculty Portal is strictly view-only; never push state mutations from a faculty session.
        return;
      } else {
        if (!this.hasActiveStudentAuth()) {
          return;
        }
        const selfId = this.state.currentUser.id;
        const ownAttempts = shared.attempts.filter((a) => a.studentId === selfId);
        const hasSubmittedAttempt = ownAttempts.some((a) => a.status !== 'in-progress');
        const apiRaw = await this.fetchApiWithRetry(
          '/api/state/sync',
          {
            method: 'POST',
            headers: this.getActiveAuthHeaders(true),
            body: JSON.stringify({
              role: 'student',
              state: {
                students: shared.students.filter((s) => s.id === selfId),
                attempts: ownAttempts,
                violations: shared.violations.filter((v) => v.studentId === selfId),
                retakeRequests: (shared.retakeRequests || []).filter(
                  (r) => r.studentId === selfId
                ),
              },
            }),
          },
          2,
          hasSubmittedAttempt ? 45000 : 15000
        ).catch(() => null);

        if (apiRaw && apiRaw.status === 401) {
          this.studentSessionToken = null;
          this.studentCookieAuthenticated = false;
          this.state.isAuthenticated = false;
          this.saveToStorage();
          for (const listener of this.listeners) {
            try {
              listener();
            } catch {
              // isolate UI listener errors
            }
          }
          return;
        }

        const apiRes = apiRaw && apiRaw.ok ? await apiRaw.json().catch(() => null) : null;
        if (apiRes?.state && typeof apiRes.state === 'object') {
          if (apiRes.updatedAt) {
            this.lastRemoteApiUpdatedAt = Number(apiRes.updatedAt);
          }
          this.applyRemoteState(apiRes.state);
        }
      }
    } catch {
      // ignore network errors
    }
  }

  private markAdminModified() {
    this.state.adminUpdatedAt = this.nextTimestamp();
  }

  private markDeleted(ids: string[]) {
    const now = this.nextTimestamp();
    this.state.adminUpdatedAt = now;
    const next = new Set(this.state.deletedIds || []);
    const nextTimestamps: Record<string, number> = {
      ...(this.state.deletedTimestamps || {}),
    };
    for (const id of ids) {
      if (id) {
        next.add(id);
        nextTimestamps[id] = now;
      }
    }
    this.state.deletedIds = Array.from(next);
    this.state.deletedTimestamps = nextTimestamps;
  }

  private unmarkDeleted(ids: string[]) {
    this.state.adminUpdatedAt = this.nextTimestamp();
    const removeSet = new Set(ids);
    if (this.state.deletedIds && this.state.deletedIds.length > 0) {
      this.state.deletedIds = this.state.deletedIds.filter(
        (id) => !removeSet.has(id)
      );
    }
    if (this.state.deletedTimestamps) {
      const nextTimestamps = { ...this.state.deletedTimestamps };
      for (const id of ids) {
        delete nextTimestamps[id];
      }
      this.state.deletedTimestamps = nextTimestamps;
    }
  }

  private loadFromStorage(): ExamStoreState {
    const seed = createInitialSeedState();
    try {
      if (typeof window !== 'undefined') {
        let sessionAuth = false;
        let sessionUser: UserProfile = seed.currentUser;
        const rawSession = window.localStorage.getItem(SESSION_STORAGE_KEY);
        if (rawSession) {
          try {
            const parsedSession = JSON.parse(rawSession);
            if (typeof parsedSession.isAuthenticated === 'boolean') {
              sessionAuth = parsedSession.isAuthenticated;
            }
            if (parsedSession.currentUser) {
              sessionUser = parsedSession.currentUser;
            }
          } catch {
            // ignore
          }
        }

        const raw = window.localStorage.getItem(STORAGE_KEY);
        let mergedShared: Omit<ExamStoreState, 'isAuthenticated' | 'currentUser'> = seed;
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            // Migrate legacy session if SESSION_STORAGE_KEY was not yet written
            if (!rawSession && typeof parsed.isAuthenticated === 'boolean') {
              sessionAuth = parsed.isAuthenticated;
              if (parsed.currentUser) {
                sessionUser = parsed.currentUser;
              }
            }
            mergedShared = mergeSharedPlatformState(seed, parsed);
          } catch {
            // ignore corrupt cache, still preserve session below
          }
        }

        if (sessionUser.section) {
          sessionUser.section = normalizeSection(sessionUser.section);
        }

        // Admin, Faculty, and Student sessions require server verification via HttpOnly cookies
        // in restoreSessionFromServer(); never trust localStorage alone for authentication.
        if (sessionAuth) {
          if (sessionUser.role === 'admin') {
            this.adminSessionHintOnBoot = true;
          } else if (sessionUser.role === 'faculty') {
            this.facultySessionHintOnBoot = true;
          } else if (sessionUser.role === 'student') {
            this.studentSessionHintOnBoot = true;
          }
        }

        return {
          ...mergedShared,
          isAuthenticated: false,
          currentUser: sessionUser,
        };
      }
    } catch {
      // ignore storage errors
    }
    return seed;
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    // Always persist lightweight session state independently so large cache quota errors never log users out
    try {
      window.localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({
          isAuthenticated: this.state.isAuthenticated,
          currentUser: this.state.currentUser,
        })
      );
    } catch {
      // ignore storage errors
    }
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(this.getSharedPayload())
      );
    } catch {
      // ignore quota errors on large shared payload
    }
  }

  private notify(explicitRole?: 'admin' | 'faculty' | 'student') {
    if (
      explicitRole === 'admin' ||
      (this.state.isAuthenticated && this.state.currentUser.role === 'admin')
    ) {
      this.markAdminModified();
    }
    this.saveToStorage();
    if (!this.isApplyingRemote) {
      void this.pushStateToRemote(explicitRole);
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  public getState(): ExamStoreState {
    return this.state;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public logActivity(type: ActivityLog['type'], text: string) {
    const now = this.nextTimestamp();
    const entry: ActivityLog = {
      id: `act-${now}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      text,
      timeAgo: 'Just now',
      timestamp: new Date().toISOString(),
      updatedAtMs: now,
    };
    this.state.activities = [entry, ...this.state.activities.slice(0, 19)];
  }

  private recordStaffAudit(action: string, target: string) {
    if (!this.isStaffAuthenticated()) return;
    const now = this.nextTimestamp();
    const actorRole = this.getActiveStaffRole();
    const entry: StaffAuditEntry = {
      id: `audit-${now}-${Math.random().toString(36).slice(2, 6)}`,
      actorId: this.state.currentUser.id || (actorRole === 'admin' ? 'admin-1' : 'faculty'),
      actorName:
        this.state.currentUser.name ||
        (actorRole === 'admin' ? 'Administrator' : 'Subject Faculty'),
      actorRole,
      action,
      target,
      timestamp: new Date().toISOString(),
      updatedAtMs: now,
    };
    this.state.staffAuditLogs = [entry, ...(this.state.staffAuditLogs || [])].slice(0, 120);
  }

  public deleteActivity(activityId: string) {
    if (this.state.currentUser.role === 'faculty') return;
    this.markDeleted([activityId]);
    this.state.activities = this.state.activities.filter(
      (a) => a.id !== activityId
    );
    this.notify('admin');
  }

  public clearAllActivities() {
    if (this.state.currentUser.role === 'faculty') return;
    this.markDeleted(this.state.activities.map((a) => a.id));
    this.state.activities = [];
    this.notify('admin');
  }

  // =========================================================
  // AUTHENTICATION & ROLE SWITCHING (WITH SERVER-VERIFIED ADMIN AUTH)
  // =========================================================
  public async fetchAdminAuthStatus(): Promise<{
    needsInitialSetup: boolean;
    smtpConfigured: boolean;
    maskedRecoveryEmail: string;
    cooldownSecondsRemaining: number;
  }> {
    try {
      const res = await this.fetchApiWithRetry(
        '/api/auth/admin/status',
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          cache: 'no-store',
        },
        3
      );
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // ignore network error
    }
    return {
      needsInitialSetup: false,
      smtpConfigured: false,
      maskedRecoveryEmail: 'Authorized Admin Email',
      cooldownSecondsRemaining: 0,
    };
  }

  public async restoreSessionFromServer(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (this.state.isAuthenticated) {
      this.adminSessionHintOnBoot = false;
      this.facultySessionHintOnBoot = false;
      this.studentSessionHintOnBoot = false;
      return true;
    }

    const tryAdminSession = async (): Promise<boolean> => {
      try {
        const res = await this.fetchApiWithRetry(
          '/api/auth/admin/session',
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-Requested-With': 'ExamFlow-Client',
            },
            cache: 'no-store',
          },
          2
        );
        if (!res.ok) return false;
        const data = await res.json().catch(() => ({}));
        if (!data?.ok || !data?.authenticated) return false;

        this.adminCookieAuthenticated = true;
        this.facultyCookieAuthenticated = false;
        this.studentCookieAuthenticated = false;
        this.facultySessionToken = null;
        this.studentSessionToken = null;
        this.adminSessionHintOnBoot = false;
        this.facultySessionHintOnBoot = false;
        this.studentSessionHintOnBoot = false;
        const user: UserProfile = {
          id: 'admin-1',
          name:
            data.user?.name ||
            this.state.settings.adminName ||
            'Administrator',
          email:
            data.user?.email ||
            data.email ||
            this.state.settings.adminEmail ||
            '',
          role: 'admin',
        };
        this.state.currentUser = user;
        this.state.isAuthenticated = true;
        this.lastRemoteApiUpdatedAt = -1;
        await this.syncWithRemoteNow(false, false);
        void this.initAdminCloudSync();
        this.saveToStorage();
        for (const listener of this.listeners) {
          try {
            listener();
          } catch {
            // isolate UI listener errors
          }
        }
        return true;
      } catch {
        return false;
      }
    };

    const tryFacultySession = async (): Promise<boolean> => {
      try {
        const res = await this.fetchApiWithRetry(
          '/api/auth/faculty/session',
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-Requested-With': 'ExamFlow-Client',
            },
            cache: 'no-store',
          },
          2
        );
        if (!res.ok) return false;
        const data = await res.json().catch(() => ({}));
        if (!data?.ok || !data?.authenticated || !data?.user) return false;

        this.facultyCookieAuthenticated = true;
        this.adminCookieAuthenticated = false;
        this.studentCookieAuthenticated = false;
        this.adminSessionToken = null;
        this.studentSessionToken = null;
        this.adminSessionHintOnBoot = false;
        this.facultySessionHintOnBoot = false;
        this.studentSessionHintOnBoot = false;
        this.state.currentUser = data.user as UserProfile;
        this.state.isAuthenticated = true;
        this.lastRemoteApiUpdatedAt = -1;
        await this.syncWithRemoteNow(false, false);
        this.saveToStorage();
        for (const listener of this.listeners) {
          try {
            listener();
          } catch {
            // isolate UI listener errors
          }
        }
        return true;
      } catch {
        return false;
      }
    };

    const tryStudentSession = async (): Promise<boolean> => {
      try {
        const res = await this.fetchApiWithRetry(
          '/api/auth/student/session',
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-Requested-With': 'ExamFlow-Client',
            },
            cache: 'no-store',
          },
          2
        );
        if (!res.ok) return false;
        const data = await res.json().catch(() => ({}));
        if (!data?.ok || !data?.authenticated || !data?.user) return false;

        this.studentCookieAuthenticated = true;
        this.adminCookieAuthenticated = false;
        this.facultyCookieAuthenticated = false;
        this.adminSessionToken = null;
        this.facultySessionToken = null;
        this.adminSessionHintOnBoot = false;
        this.facultySessionHintOnBoot = false;
        this.studentSessionHintOnBoot = false;
        this.state.currentUser = data.user as UserProfile;
        this.state.isAuthenticated = true;
        this.lastRemoteApiUpdatedAt = -1;
        await this.syncWithRemoteNow(false, false);
        this.saveToStorage();
        for (const listener of this.listeners) {
          try {
            listener();
          } catch {
            // isolate UI listener errors
          }
        }
        return true;
      } catch {
        return false;
      }
    };

    let restored = false;
    if (this.facultySessionHintOnBoot && !this.adminSessionHintOnBoot) {
      restored =
        (await tryFacultySession()) ||
        (await tryAdminSession()) ||
        (await tryStudentSession());
    } else if (this.studentSessionHintOnBoot && !this.adminSessionHintOnBoot) {
      restored =
        (await tryStudentSession()) ||
        (await tryFacultySession()) ||
        (await tryAdminSession());
    } else {
      restored =
        (await tryAdminSession()) ||
        (await tryFacultySession()) ||
        (await tryStudentSession());
    }

    if (!restored) {
      this.adminCookieAuthenticated = false;
      this.facultyCookieAuthenticated = false;
      this.studentCookieAuthenticated = false;
      this.adminSessionToken = null;
      this.facultySessionToken = null;
      this.studentSessionToken = null;
      this.adminSessionHintOnBoot = false;
      this.facultySessionHintOnBoot = false;
      this.studentSessionHintOnBoot = false;
      this.state.isAuthenticated = false;
      this.saveToStorage();
    }
    return restored;
  }

  public async restoreAdminSessionFromServer(): Promise<boolean> {
    return this.restoreSessionFromServer();
  }

  public async setupInitialAdminPassword(
    email: string,
    password: string,
    confirmPassword: string
  ): Promise<{ success: boolean; error?: string; user?: UserProfile }> {
    let res: Response;
    try {
      res = await this.fetchApiWithRetry(
        '/api/auth/admin/setup',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          body: JSON.stringify({ email, password, confirmPassword }),
        },
        3
      );
    } catch {
      return {
        success: false,
        error: 'Unable to reach the authentication server. Please try again in a moment.',
      };
    }

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return {
        success: false,
        error: 'The server is waking up. Please click Save & Continue again in a moment.',
      };
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.token) {
      return {
        success: false,
        error: data.error || 'Could not complete initial Administrator setup.',
      };
    }

    this.adminSessionToken = data.token;
    this.adminCookieAuthenticated = true;
    const user: UserProfile = {
      id: 'admin-1',
      name: this.state.settings.adminName || 'Administrator',
      email: data.user?.email || email.trim(),
      role: 'admin',
    };
    this.state.settings.adminEmail = user.email;
    this.state.currentUser = user;
    this.state.isAuthenticated = true;
    this.saveToStorage();
    try {
      await this.syncWithRemoteNow(false);
    } catch {
      // non-fatal background sync error
    }
    void this.initAdminCloudSync();
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate UI listener errors
      }
    }
    return { success: true, user };
  }

  public async loginWithRemoteSync(
    identifier: string,
    password: string,
    role: 'admin' | 'faculty' | 'student',
    rememberMe: boolean = true
  ): Promise<{ success: boolean; error?: string; user?: UserProfile }> {
    if (role === 'admin') {
      const cleanId = identifier.trim();
      const rawPass = password;
      if (!cleanId) {
        return { success: false, error: 'Please enter the Administrator username or email.' };
      }
      if (!rawPass) {
        return { success: false, error: 'Please enter your Administrator password.' };
      }

      let res: Response;
      try {
        res = await this.fetchApiWithRetry(
          '/api/auth/admin/login',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ExamFlow-Client',
            },
            body: JSON.stringify({ identifier: cleanId, password: rawPass, rememberMe }),
          },
          3
        );
      } catch {
        return {
          success: false,
          error: 'Could not reach the authentication server. Please try again in a moment.',
        };
      }

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        return {
          success: false,
          error: 'The authentication server is starting up. Please click Login again in a moment.',
        };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.token) {
        return {
          success: false,
          error:
            data.error ||
            'Access denied. Invalid Administrator username or password.',
        };
      }

      this.adminSessionToken = data.token;
      this.adminCookieAuthenticated = true;
      this.facultyCookieAuthenticated = false;
      this.studentCookieAuthenticated = false;
      this.facultySessionToken = null;
      this.studentSessionToken = null;
      const user: UserProfile = {
        id: 'admin-1',
        name: this.state.settings.adminName || 'Administrator',
        email: data.user?.email || this.state.settings.adminEmail || '',
        role: 'admin',
      };
      this.state.currentUser = user;
      this.state.isAuthenticated = true;
      this.lastRemoteApiUpdatedAt = -1;
      try {
        await this.syncWithRemoteNow(false, false);
      } catch {
        // non-fatal: keep authenticated session even if remote sync retries in background
      }
      void this.initAdminCloudSync();
      this.saveToStorage();
      for (const listener of this.listeners) {
        try {
          listener();
        } catch {
          // isolate UI listener errors
        }
      }
      return { success: true, user };
    }

    if (role === 'faculty') {
      const cleanId = identifier.trim();
      const rawPass = password.trim();
      if (!cleanId) {
        return {
          success: false,
          error: 'Please enter your Faculty Staff ID or Institutional Email.',
        };
      }
      if (!rawPass) {
        return {
          success: false,
          error: 'Please enter your Faculty password.',
        };
      }

      let res: Response;
      try {
        res = await this.fetchApiWithRetry(
          '/api/auth/faculty/login',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ExamFlow-Client',
            },
            body: JSON.stringify({ identifier: cleanId, password: rawPass, rememberMe }),
          },
          3
        );
      } catch {
        return {
          success: false,
          error: 'Could not reach the authentication server. Please try again in a moment.',
        };
      }

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        return {
          success: false,
          error: 'The authentication server is starting up. Please click Login again in a moment.',
        };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return {
          success: false,
          error:
            data?.error ||
            'Invalid Faculty Staff ID, email, or password. Please contact your Department Super Admin.',
        };
      }

      this.facultySessionToken = typeof data.token === 'string' ? data.token : null;
      this.facultyCookieAuthenticated = true;
      this.adminCookieAuthenticated = false;
      this.studentCookieAuthenticated = false;
      this.adminSessionToken = null;
      this.studentSessionToken = null;
      this.state.currentUser = data.user as UserProfile;
      this.state.isAuthenticated = true;
      this.lastRemoteApiUpdatedAt = -1;
      try {
        await this.syncWithRemoteNow(false, false);
      } catch {
        // non-fatal
      }
      this.saveToStorage();
      for (const listener of this.listeners) {
        try {
          listener();
        } catch {
          // isolate UI listener errors
        }
      }
      return { success: true, user: data.user as UserProfile };
    }

    // Student login: strictly verified on the server with scrypt password hashing + HttpOnly cookie
    const cleanId = identifier.trim();
    const rawPass = password.trim();
    if (!cleanId) {
      return {
        success: false,
        error: 'Please enter your registered Student ID or Email.',
      };
    }
    if (!rawPass) {
      return {
        success: false,
        error: 'Please enter your Student password.',
      };
    }

    let res: Response;
    try {
      res = await this.fetchApiWithRetry(
        '/api/auth/student/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          body: JSON.stringify({ identifier: cleanId, password: rawPass, rememberMe }),
        },
        3
      );
    } catch {
      return {
        success: false,
        error: 'Could not reach the authentication server. Please try again in a moment.',
      };
    }

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return {
        success: false,
        error: 'The authentication server is starting up. Please click Login again in a moment.',
      };
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.user) {
      return {
        success: false,
        error:
          data?.error ||
          'Invalid Student ID or password. Please check your credentials or contact your Administrator.',
      };
    }

    this.studentSessionToken = typeof data.token === 'string' ? data.token : null;
    this.studentCookieAuthenticated = true;
    this.adminCookieAuthenticated = false;
    this.facultyCookieAuthenticated = false;
    this.adminSessionToken = null;
    this.facultySessionToken = null;
    this.state.currentUser = data.user as UserProfile;
    this.state.isAuthenticated = true;
    this.lastRemoteApiUpdatedAt = -1;
    try {
      await this.syncWithRemoteNow(false, false);
    } catch {
      // non-fatal
    }
    this.saveToStorage();
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate UI listener errors
      }
    }
    return { success: true, user: data.user as UserProfile };
  }

  public login(
    _identifier: string,
    _password: string,
    _role: 'admin' | 'faculty' | 'student'
  ): { success: boolean; error?: string; user?: UserProfile } {
    return {
      success: false,
      error: 'Sign-in requires server verification. Please use the Login form.',
    };
  }

  public switchRoleQuick(role: 'admin' | 'student', studentId?: string) {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return;
    }
    if (role === 'admin') {
      this.state.currentUser = {
        id: 'admin-1',
        name: this.state.settings.adminName || 'Administrator',
        email: this.state.settings.adminEmail || 'admin@examflow.edu',
        role: 'admin',
      };
    } else {
      const target =
        this.state.students.find((s) => s.id === studentId) || this.state.students[0];
      if (target) {
        this.state.currentUser = {
          id: target.id,
          name: target.name,
          email: target.email,
          role: 'student',
          studentId: target.studentId,
          department: target.department,
          year: target.year,
          section: target.section,
          phone: target.phone,
          dateOfBirth: target.dateOfBirth,
          gender: target.gender,
          cgpa: target.cgpa,
          address: target.address,
          city: target.city,
          guardianName: target.guardianName,
          guardianPhone: target.guardianPhone,
          linkedinUrl: target.linkedinUrl,
          githubUrl: target.githubUrl,
          skills: target.skills,
          bio: target.bio,
        };
      }
    }
    this.notify();
  }

  public async changeAdminPasswordAsync(
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.hasActiveAdminAuth()) {
      return {
        success: false,
        error: 'Your Administrator session has expired. Please sign in again.',
      };
    }
    try {
      const res = await this.fetchApiWithRetry(
        '/api/auth/admin/password',
        {
          method: 'POST',
          headers: this.getAdminAuthHeaders(true),
          body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
        },
        3
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return {
          success: false,
          error: data.error || 'Failed to update Administrator password.',
        };
      }
      if (typeof data.token === 'string' && data.token) {
        this.adminSessionToken = data.token;
        this.adminCookieAuthenticated = true;
      }
      this.logActivity('student', 'Administrator security password updated.');
      this.notify('admin');
      return { success: true };
    } catch {
      return {
        success: false,
        error: 'Could not reach the authentication server to update password.',
      };
    }
  }

  public async requestAdminOtpViaSmtp(email: string): Promise<{
    success: boolean;
    maskedEmail?: string;
    expiresInMinutes?: number;
    cooldownSeconds?: number;
    error?: string;
  }> {
    try {
      const res = await this.fetchApiWithRetry(
        '/api/auth/admin/otp/request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          body: JSON.stringify({ email }),
        },
        2
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return {
          success: false,
          error: data.error || 'Could not dispatch verification email.',
          cooldownSeconds: data.cooldownSeconds,
        };
      }
      return {
        success: true,
        maskedEmail: data.maskedEmail,
        expiresInMinutes: data.expiresInMinutes || 10,
        cooldownSeconds: data.cooldownSeconds || 60,
      };
    } catch {
      return {
        success: false,
        error: 'Could not reach the authentication server.',
      };
    }
  }

  public async requestAdminOtpViaVerifiedGoogle(
    email: string,
    accessToken: string
  ): Promise<{
    success: boolean;
    maskedEmail?: string;
    expiresInMinutes?: number;
    cooldownSeconds?: number;
    error?: string;
  }> {
    try {
      const res = await this.fetchApiWithRetry(
        '/api/auth/admin/otp/google',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          body: JSON.stringify({ email, accessToken }),
        },
        2
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return {
          success: false,
          error: data.error || 'Google verification failed.',
          cooldownSeconds: data.cooldownSeconds,
        };
      }
      return {
        success: true,
        maskedEmail: data.maskedEmail,
        expiresInMinutes: data.expiresInMinutes || 10,
        cooldownSeconds: data.cooldownSeconds || 60,
      };
    } catch {
      return {
        success: false,
        error: 'Could not reach the authentication server.',
      };
    }
  }

  public async verifyAdminOtpAndResetPassword(
    otp: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await this.fetchApiWithRetry(
        '/api/auth/admin/otp/verify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamFlow-Client',
          },
          body: JSON.stringify({ otp, newPassword, confirmPassword }),
        },
        2
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return {
          success: false,
          error: data.error || 'Verification code invalid or expired.',
        };
      }
      // Clear any previous Admin token since the server revoked all old sessions
      this.adminSessionToken = null;
      this.adminCookieAuthenticated = false;
      return { success: true };
    } catch {
      return {
        success: false,
        error: 'Could not reach the authentication server.',
      };
    }
  }

  public logout() {
    const tokenToRevoke = this.adminSessionToken;
    const facultyTokenToRevoke = this.facultySessionToken;
    const wasAdmin =
      this.adminCookieAuthenticated ||
      Boolean(tokenToRevoke) ||
      this.state.currentUser.role === 'admin';
    const wasFaculty =
      this.facultyCookieAuthenticated ||
      Boolean(facultyTokenToRevoke) ||
      this.state.currentUser.role === 'faculty';
    const wasStudent =
      this.studentCookieAuthenticated ||
      this.state.currentUser.role === 'student';

    const studentTokenToRevoke = this.studentSessionToken;
    this.adminSessionToken = null;
    this.facultySessionToken = null;
    this.studentSessionToken = null;
    this.adminCookieAuthenticated = false;
    this.facultyCookieAuthenticated = false;
    this.studentCookieAuthenticated = false;
    this.adminSessionHintOnBoot = false;
    this.facultySessionHintOnBoot = false;
    this.studentSessionHintOnBoot = false;
    this.lastRemoteApiUpdatedAt = -1;
    this.teardownAdminCloudSync();

    if (typeof window !== 'undefined') {
      if (wasAdmin) {
        const headers: Record<string, string> = {
          'X-Requested-With': 'ExamFlow-Client',
        };
        if (tokenToRevoke) {
          headers.Authorization = `Bearer ${tokenToRevoke}`;
        }
        void fetch('/api/auth/admin/logout', {
          method: 'POST',
          credentials: 'include',
          headers,
        }).catch(() => {});
      }
      if (wasFaculty) {
        const headers: Record<string, string> = {
          'X-Requested-With': 'ExamFlow-Client',
        };
        if (facultyTokenToRevoke) {
          headers.Authorization = `Bearer ${facultyTokenToRevoke}`;
        }
        void fetch('/api/auth/faculty/logout', {
          method: 'POST',
          credentials: 'include',
          headers,
        }).catch(() => {});
      }
      if (wasStudent) {
        const headers: Record<string, string> = {
          'X-Requested-With': 'ExamFlow-Client',
        };
        if (studentTokenToRevoke) {
          headers.Authorization = `Bearer ${studentTokenToRevoke}`;
        }
        void fetch('/api/auth/student/logout', {
          method: 'POST',
          credentials: 'include',
          headers,
        }).catch(() => {});
      }
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }

    // Scrub sensitive cached collections from memory on logout while retaining public branding/counts
    const preservedSettings = this.state.settings;
    const preservedPublicSummary = this.state.publicSummary;
    const freshSeed = createInitialSeedState();
    this.state = {
      ...freshSeed,
      settings: {
        ...preservedSettings,
        adminEmail: '',
      },
      publicSummary: preservedPublicSummary,
      isAuthenticated: false,
    };
    this.saveToStorage();
    for (const listener of this.listeners) {
      listener();
    }
  }

  // =========================================================
  // SUBJECT MANAGEMENT
  // =========================================================
  public addSubject(data: {
    code: string;
    name: string;
    description: string;
    cohorts: string[];
    webcamProctoring: boolean;
  }): Subject {
    const now = this.nextTimestamp();
    const normalizedCohorts = normalizeAndDedupeSections(data.cohorts);
    const newSub: Subject = {
      id: `sub-${now}`,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      description: data.description.trim(),
      status: 'Active',
      cohorts: normalizedCohorts.length > 0 ? normalizedCohorts : ['A'],
      webcamProctoring: data.webcamProctoring,
      createdAt: new Date().toISOString().split('T')[0],
      updatedAtMs: now,
    };
    this.unmarkDeleted([newSub.id]);
    this.state.subjects = [newSub, ...this.state.subjects];
    this.logActivity('exam', `New subject created: ${newSub.name} (${newSub.code})`);
    this.notify();
    return newSub;
  }

  public updateSubject(id: string, updates: Partial<Subject>) {
    const now = this.nextTimestamp();
    this.state.subjects = this.state.subjects.map((s) =>
      s.id === id
        ? {
            ...s,
            ...updates,
            code: updates.code ? updates.code.trim().toUpperCase() : s.code,
            name: updates.name ? updates.name.trim() : s.name,
            cohorts: (() => {
              const clean = updates.cohorts
                ? normalizeAndDedupeSections(updates.cohorts)
                : normalizeAndDedupeSections(s.cohorts);
              return clean.length > 0 ? clean : ['A'];
            })(),
            updatedAtMs: now,
          }
        : s
    );
    if (updates.name) {
      const cleanName = updates.name.trim();
      this.state.exams = this.state.exams.map((ex) =>
        ex.subjectId === id ? { ...ex, subjectName: cleanName, updatedAtMs: now } : ex
      );
    }
    this.logActivity('exam', `Updated subject configuration (${updates.name || id})`);
    this.notify();
    return;
  }

  public deleteSubject(id: string): { success: boolean; error?: string } {
    const linkedExams = this.state.exams.filter((e) => e.subjectId === id);
    if (linkedExams.length > 0) {
      return {
        success: false,
        error: `Cannot delete subject because ${linkedExams.length} examination(s) depend on it.`,
      };
    }
    this.markDeleted([id]);
    this.state.subjects = this.state.subjects.filter((s) => s.id !== id);
    this.notify();
    return { success: true };
  }

  // =========================================================
  // STUDENT MANAGEMENT
  // =========================================================
  public addStudent(
    data: {
      studentId: string;
      name: string;
      email: string;
      department: string;
      year: string;
      section?: string;
      password?: string;
    },
    silent = false
  ): StudentRecord {
    const cleanStudentId = data.studentId.trim().toUpperCase();
    const deterministicId = makeDeterministicStudentDocId(cleanStudentId);
    const now = this.nextTimestamp();
    this.unmarkDeleted([
      deterministicId,
      `stuid:${cleanStudentId.toLowerCase()}`,
    ]);

    const existingIdx = this.state.students.findIndex(
      (s) =>
        s.studentId.trim().toUpperCase() === cleanStudentId ||
        s.id === deterministicId
    );

    const stu: StudentRecord = {
      id: existingIdx >= 0 ? this.state.students[existingIdx].id : deterministicId,
      studentId: cleanStudentId,
      name: data.name.trim() || `Student ${cleanStudentId}`,
      email:
        data.email.trim() ||
        `${cleanStudentId.toLowerCase().replace(/[^a-z0-9]/g, '')}@student.edu`,
      department: data.department.trim() || 'Computer Science & Engineering',
      year: data.year.trim() || 'Year 3',
      section: normalizeSection(data.section || 'A'),
      status: 'Active',
      password: data.password?.trim() || cleanStudentId,
      createdAt: new Date().toISOString().split('T')[0],
      updatedAtMs: now,
    };

    if (existingIdx >= 0) {
      this.state.students = this.state.students.map((s, idx) =>
        idx === existingIdx ? stu : s
      );
    } else {
      this.state.students = [stu, ...this.state.students];
    }
    this.state.students = sortStudentsBySectionAndName(
      mergeArrayById<StudentRecord>(
        this.state.students,
        [],
        new Set(),
        true,
        false
      )
    );

    // Auto-assign to published exams in their section
    this.state.exams = this.state.exams.map((ex) => {
      if (ex.assignedCohorts.includes(stu.section) && !ex.assignedStudentIds.includes(stu.id)) {
        return {
          ...ex,
          assignedStudentIds: [...ex.assignedStudentIds, stu.id],
          updatedAtMs: now,
        };
      }
      return ex;
    });
    if (!silent) {
      this.logActivity('student', `New student registered: ${stu.name} (${stu.studentId})`);
      this.notify('admin');
    }
    return stu;
  }

  public bulkImportStudents(
    rows: Array<{
      studentId: string;
      name?: string;
      email?: string;
      department?: string;
      year?: string;
      section?: string;
      password?: string;
      hasCustomPassword?: boolean;
    }>,
    options?: { updateExisting?: boolean }
  ): { added: number; updated: number; skipped: number } {
    let added = 0;
    let updated = 0;
    let skipped = 0;
    const updateExisting = Boolean(options?.updateExisting);

    for (const r of rows) {
      const cleanId = String(r.studentId || '').trim();
      if (!cleanId) continue;
      const existing = this.state.students.find(
        (s) => s.studentId.trim().toLowerCase() === cleanId.toLowerCase()
      );
      if (existing) {
        if (!updateExisting) {
          skipped++;
          continue;
        }
        const patch: Partial<
          Pick<
            StudentRecord,
            'studentId' | 'name' | 'email' | 'department' | 'year' | 'section' | 'password'
          >
        > = {};
        if (r.name && r.name.trim()) patch.name = r.name.trim();
        if (r.email && r.email.trim()) patch.email = r.email.trim();
        if (r.department && r.department.trim()) patch.department = r.department.trim();
        if (r.year && r.year.trim()) patch.year = r.year.trim();
        if (r.section && r.section.trim()) patch.section = r.section.trim();
        if (r.password && r.password.trim()) patch.password = r.password.trim();
        this.updateStudent(existing.id, patch);
        updated++;
      } else {
        this.addStudent(
          {
            studentId: cleanId,
            name: r.name?.trim() || `Student ${cleanId.toUpperCase()}`,
            email: r.email?.trim() || '',
            department: r.department?.trim() || 'AI & Data Science',
            year: r.year?.trim() || 'Year 1',
            section: r.section?.trim() || 'A',
            password: r.password?.trim() || cleanId.toUpperCase(),
          },
          true
        );
        added++;
      }
    }
    if (added > 0 || updated > 0) {
      this.logActivity(
        'student',
        `Bulk student import completed: ${added} added, ${updated} updated, ${skipped} skipped`
      );
      this.notify('admin');
    }
    return { added, updated, skipped };
  }

  public toggleStudentStatus(id: string) {
    const now = this.nextTimestamp();
    this.state.students = this.state.students.map((s) =>
      s.id === id
        ? {
            ...s,
            status: s.status === 'Active' ? 'Inactive' : 'Active',
            updatedAtMs: now,
          }
        : s
    );
    this.notify();
  }

  public updateStudent(
    id: string,
    updates: Partial<
      Pick<
        StudentRecord,
        | 'studentId'
        | 'name'
        | 'email'
        | 'department'
        | 'year'
        | 'section'
        | 'password'
        | 'status'
      >
    >
  ): StudentRecord | undefined {
    let updatedStudent: StudentRecord | undefined;
    let previousStudentId: string | undefined;
    const now = this.nextTimestamp();
    this.state.students = this.state.students.map((s) => {
      if (s.id !== id) return s;
      previousStudentId = s.studentId;
      const nextStudentId = updates.studentId
        ? updates.studentId.trim().toUpperCase()
        : s.studentId;
      const nextName = updates.name ? updates.name.trim() : s.name;
      const nextEmail = updates.email ? updates.email.trim() : s.email;
      const nextDept = updates.department
        ? updates.department.trim()
        : s.department;
      const nextYear = updates.year ? updates.year.trim() : s.year;
      const nextSection = updates.section
        ? normalizeSection(updates.section)
        : s.section;
      const nextPassword =
        updates.password !== undefined && updates.password.trim() !== ''
          ? updates.password.trim()
          : undefined;
      const nextStatus = updates.status || s.status;

      updatedStudent = {
        ...s,
        studentId: nextStudentId,
        name: nextName,
        email: nextEmail,
        department: nextDept,
        year: nextYear,
        section: nextSection,
        ...(nextPassword ? { password: nextPassword } : {}),
        status: nextStatus,
        updatedAtMs: now,
      };
      return updatedStudent;
    });

    if (updatedStudent) {
      const stu = updatedStudent;
      this.state.students = sortStudentsBySectionAndName(
        this.state.students.filter(
          (s) =>
            s.id === stu.id ||
            s.studentId.trim().toUpperCase() !== stu.studentId.trim().toUpperCase()
        )
      );
      if (
        previousStudentId &&
        previousStudentId.trim().toLowerCase() !== stu.studentId.toLowerCase()
      ) {
        this.markDeleted([`stuid:${previousStudentId.trim().toLowerCase()}`]);
      }
      this.unmarkDeleted([stu.id, `stuid:${stu.studentId.toLowerCase()}`]);
      // Sync exam assignments if student's section is included in exam's assignedCohorts
      this.state.exams = this.state.exams.map((ex) => {
        if (
          ex.assignedCohorts.includes(stu.section) &&
          !ex.assignedStudentIds.includes(stu.id)
        ) {
          return {
            ...ex,
            assignedStudentIds: [...ex.assignedStudentIds, stu.id],
            updatedAtMs: now,
          };
        }
        return ex;
      });

      // Sync student name / reg ID / email in any existing attempts & certificates
      this.state.attempts = this.state.attempts.map((att) =>
        att.studentId === stu.id
          ? {
              ...att,
              studentName: stu.name,
              studentRegId: stu.studentId,
              studentEmail: stu.email,
              updatedAtMs: now,
            }
          : att
      );
      this.state.certificates = this.state.certificates.map((cert) =>
        cert.studentId === stu.id
          ? {
              ...cert,
              studentName: stu.name,
              studentRegId: stu.studentId,
              updatedAtMs: now,
            }
          : cert
      );

      this.logActivity(
        'student',
        `Updated student details: ${stu.name} (${stu.studentId})`
      );
      this.notify();
    }
    return updatedStudent;
  }

  public deleteStudent(id: string) {
    const target = this.state.students.find((s) => s.id === id);
    const toDelete = [id];
    if (target?.studentId) {
      toDelete.push(`stuid:${target.studentId.trim().toLowerCase()}`);
    }
    this.markDeleted(toDelete);
    const now = this.nextTimestamp();
    this.state.students = this.state.students.filter((s) => s.id !== id);
    this.state.exams = this.state.exams.map((ex) => ({
      ...ex,
      assignedStudentIds: ex.assignedStudentIds.filter((sid) => sid !== id),
      updatedAtMs: now,
    }));
    if (target) {
      this.logActivity(
        'student',
        `Deleted student from roster: ${target.name} (${target.studentId})`
      );
    }
    this.notify();
  }

  // =========================================================
  // FACULTY MANAGEMENT (SUPER ADMIN ONLY)
  // =========================================================
  public addFaculty(
    data: {
      staffId: string;
      name: string;
      email: string;
      department?: string;
      designation?: string;
      assignedSubjectIds: string[];
      assignedSections: string[];
      password?: string;
      status?: 'Active' | 'Inactive';
    },
    silent = false
  ): FacultyMember {
    const cleanStaffId = data.staffId.trim().toUpperCase();
    const deterministicId = makeDeterministicFacultyDocId(cleanStaffId);
    const now = this.nextTimestamp();
    this.unmarkDeleted([
      deterministicId,
      `facid:${cleanStaffId.toLowerCase()}`,
    ]);

    const existingIdx = (this.state.faculty || []).findIndex(
      (f) =>
        f.staffId.trim().toUpperCase() === cleanStaffId ||
        f.id === deterministicId
    );
    const existing = existingIdx >= 0 ? this.state.faculty[existingIdx] : undefined;

    const cleanSubjectIds = Array.from(
      new Set((data.assignedSubjectIds || []).filter(Boolean))
    );
    const cleanSections = normalizeAndDedupeSections(data.assignedSections || []);
    const cleanPassword = data.password?.trim();

    const record: FacultyMember = {
      id: existing ? existing.id : deterministicId,
      staffId: cleanStaffId,
      name: data.name.trim() || `Faculty ${cleanStaffId}`,
      email:
        data.email.trim().toLowerCase() ||
        `${cleanStaffId.toLowerCase().replace(/[^a-z0-9]/g, '')}@panimalar.ac.in`,
      department: data.department?.trim() || 'AI & Data Science',
      designation: data.designation?.trim() || 'Assistant Professor',
      role: 'faculty',
      assignedSubjectIds: cleanSubjectIds,
      assignedSections: cleanSections,
      status: data.status === 'Inactive' ? 'Inactive' : 'Active',
      ...(cleanPassword ? { password: cleanPassword, hasPassword: true } : {}),
      sessionVersion: existing?.sessionVersion || 1,
      createdAt: existing?.createdAt || new Date().toISOString().split('T')[0],
      updatedAtMs: now,
    };

    if (existingIdx >= 0) {
      this.state.faculty = (this.state.faculty || []).map((f, idx) =>
        idx === existingIdx ? record : f
      );
    } else {
      this.state.faculty = [record, ...(this.state.faculty || [])];
    }

    if (!silent) {
      this.logActivity(
        'student',
        `Faculty account saved: ${record.name} (${record.staffId})`
      );
      this.recordStaffAudit(
        existing ? 'Updated faculty account' : 'Created faculty account',
        `${record.name} (${record.staffId})`
      );
      this.notify('admin');
    }
    return record;
  }

  public updateFaculty(
    id: string,
    updates: Partial<
      Pick<
        FacultyMember,
        | 'staffId'
        | 'name'
        | 'email'
        | 'department'
        | 'designation'
        | 'assignedSubjectIds'
        | 'assignedSections'
        | 'password'
        | 'status'
      >
    >
  ): FacultyMember | undefined {
    let updatedRecord: FacultyMember | undefined;
    let previousStaffId: string | undefined;
    const now = this.nextTimestamp();

    this.state.faculty = (this.state.faculty || []).map((f) => {
      if (f.id !== id) return f;
      previousStaffId = f.staffId;
      const nextStaffId = updates.staffId
        ? updates.staffId.trim().toUpperCase()
        : f.staffId;
      const nextPassword =
        updates.password !== undefined && updates.password.trim() !== ''
          ? updates.password.trim()
          : undefined;
      const nextStatus = updates.status || f.status;
      const shouldBumpVersion =
        Boolean(nextPassword) ||
        (nextStatus === 'Inactive' && f.status !== 'Inactive');

      updatedRecord = {
        ...f,
        staffId: nextStaffId,
        name: updates.name ? updates.name.trim() : f.name,
        email: updates.email ? updates.email.trim().toLowerCase() : f.email,
        department: updates.department ? updates.department.trim() : f.department,
        designation: updates.designation ? updates.designation.trim() : f.designation,
        assignedSubjectIds:
          updates.assignedSubjectIds !== undefined
            ? Array.from(new Set(updates.assignedSubjectIds.filter(Boolean)))
            : f.assignedSubjectIds,
        assignedSections:
          updates.assignedSections !== undefined
            ? normalizeAndDedupeSections(updates.assignedSections)
            : f.assignedSections,
        ...(nextPassword ? { password: nextPassword, hasPassword: true } : {}),
        status: nextStatus,
        sessionVersion: shouldBumpVersion
          ? Number(f.sessionVersion || 1) + 1
          : f.sessionVersion || 1,
        updatedAtMs: now,
      };
      return updatedRecord;
    });

    if (updatedRecord) {
      if (
        previousStaffId &&
        previousStaffId.trim().toLowerCase() !== updatedRecord.staffId.toLowerCase()
      ) {
        this.markDeleted([`facid:${previousStaffId.trim().toLowerCase()}`]);
      }
      this.unmarkDeleted([
        updatedRecord.id,
        `facid:${updatedRecord.staffId.toLowerCase()}`,
      ]);
      this.recordStaffAudit(
        'Updated faculty assignment',
        `${updatedRecord.name} (${updatedRecord.staffId})`
      );
      this.notify('admin');
    }
    return updatedRecord;
  }

  public resetFacultyPassword(id: string, newPassword: string): boolean {
    const clean = newPassword.trim();
    if (clean.length < 4) return false;
    const res = this.updateFaculty(id, { password: clean });
    if (res) {
      this.logActivity('student', `Password reset for faculty ${res.name} (${res.staffId})`);
      this.recordStaffAudit('Reset faculty password', `${res.name} (${res.staffId})`);
      return true;
    }
    return false;
  }

  public toggleFacultyStatus(id: string): FacultyMember | undefined {
    const target = (this.state.faculty || []).find((f) => f.id === id);
    if (!target) return undefined;
    const nextStatus = target.status === 'Active' ? 'Inactive' : 'Active';
    const updated = this.updateFaculty(id, { status: nextStatus });
    if (updated) {
      this.logActivity(
        'student',
        `${nextStatus === 'Active' ? 'Activated' : 'Deactivated'} faculty ${updated.name} (${updated.staffId})`
      );
    }
    return updated;
  }

  public deleteFaculty(id: string) {
    const target = (this.state.faculty || []).find((f) => f.id === id);
    const toDelete = [id];
    if (target?.staffId) {
      toDelete.push(`facid:${target.staffId.trim().toLowerCase()}`);
    }
    this.markDeleted(toDelete);
    this.state.faculty = (this.state.faculty || []).filter((f) => f.id !== id);
    if (target) {
      this.logActivity(
        'student',
        `Deleted faculty account: ${target.name} (${target.staffId})`
      );
      this.recordStaffAudit(
        'Deleted faculty account',
        `${target.name} (${target.staffId})`
      );
    }
    this.notify('admin');
  }

  public bulkImportFaculty(
    rows: Array<{
      staffId: string;
      name: string;
      email: string;
      password?: string;
      department?: string;
      designation?: string;
      assignedSubjectIds: string[];
      assignedSections: string[];
    }>,
    options?: { updateExisting?: boolean }
  ): { added: number; updated: number; skipped: number } {
    let added = 0;
    let updated = 0;
    let skipped = 0;
    const updateExisting = Boolean(options?.updateExisting);

    for (const r of rows) {
      const cleanStaffId = String(r.staffId || '').trim().toUpperCase();
      if (!cleanStaffId) continue;
      const existing = (this.state.faculty || []).find(
        (f) =>
          f.staffId.trim().toUpperCase() === cleanStaffId ||
          (r.email && f.email.trim().toLowerCase() === r.email.trim().toLowerCase())
      );

      if (existing) {
        if (!updateExisting) {
          skipped++;
          continue;
        }
        const now = this.nextTimestamp();
        const nextPassword = r.password?.trim();
        this.state.faculty = (this.state.faculty || []).map((f) =>
          f.id === existing.id
            ? {
                ...f,
                name: r.name.trim() || f.name,
                email: r.email.trim().toLowerCase() || f.email,
                department: r.department?.trim() || f.department,
                designation: r.designation?.trim() || f.designation,
                assignedSubjectIds:
                  r.assignedSubjectIds.length > 0
                    ? Array.from(new Set(r.assignedSubjectIds))
                    : f.assignedSubjectIds,
                assignedSections:
                  r.assignedSections.length > 0
                    ? normalizeAndDedupeSections(r.assignedSections)
                    : f.assignedSections,
                ...(nextPassword
                  ? {
                      password: nextPassword,
                      hasPassword: true,
                      sessionVersion: Number(f.sessionVersion || 1) + 1,
                    }
                  : {}),
                updatedAtMs: now,
              }
            : f
        );
        updated++;
      } else {
        this.addFaculty(
          {
            staffId: cleanStaffId,
            name: r.name.trim() || `Faculty ${cleanStaffId}`,
            email: r.email.trim(),
            password: r.password?.trim() || cleanStaffId,
            department: r.department?.trim() || 'AI & Data Science',
            designation: r.designation?.trim() || 'Assistant Professor',
            assignedSubjectIds: r.assignedSubjectIds,
            assignedSections: r.assignedSections,
          },
          true
        );
        added++;
      }
    }

    if (added > 0 || updated > 0) {
      this.logActivity(
        'student',
        `Bulk faculty import completed: ${added} added, ${updated} updated, ${skipped} skipped`
      );
      this.recordStaffAudit(
        'Bulk imported faculty accounts',
        `${added} added, ${updated} updated`
      );
      this.notify('admin');
    }
    return { added, updated, skipped };
  }

  // =========================================================
  // EXAMINATION MANAGEMENT & TIMED AUTO-PUBLISH
  // =========================================================
  public addExam(data: Omit<Exam, 'id'>): Exam {
    const now = this.nextTimestamp();
    if (this.state.currentUser.role === 'faculty') {
      return {
        ...data,
        id: `readonly-exam-${now}`,
        assignedCohorts: normalizeAndDedupeSections(data.assignedCohorts),
        assignedStudentIds: data.assignedStudentIds || [],
        updatedAtMs: now,
      };
    }

    const normalizedCohorts = normalizeAndDedupeSections(data.assignedCohorts);

    const sectionStudentIds = this.state.students
      .filter((s) => normalizedCohorts.includes(s.section))
      .map((s) => s.id);
    const mergedStudentIds = Array.from(
      new Set([...(data.assignedStudentIds || []), ...sectionStudentIds])
    );

    const newExam: Exam = {
      ...data,
      id: `exam-${now}`,
      assignedCohorts: normalizedCohorts,
      assignedStudentIds: mergedStudentIds,
      createdById: this.state.currentUser.id,
      createdByName: this.state.currentUser.name || 'Administrator',
      updatedAtMs: now,
    };
    this.unmarkDeleted([newExam.id]);
    this.state.exams = [newExam, ...this.state.exams];
    this.logActivity('exam', `Examination created: ${newExam.title} (${newExam.durationMinutes} mins)`);
    this.recordStaffAudit('Created examination', `${newExam.title} (${newExam.subjectName})`);
    this.notify('admin');
    return newExam;
  }

  public updateExam(id: string, updates: Partial<Exam>) {
    if (this.state.currentUser.role === 'faculty') return;
    const now = this.nextTimestamp();
    let updatedTitle: string | undefined;
    let updatedSubjectName: string | undefined;

    this.state.exams = this.state.exams.map((e) => {
      if (e.id !== id) return e;
      const prevCohorts = normalizeAndDedupeSections(e.assignedCohorts);
      const nextCohorts =
        updates.assignedCohorts !== undefined
          ? normalizeAndDedupeSections(updates.assignedCohorts)
          : prevCohorts;

      let nextStudentIds = updates.assignedStudentIds ?? e.assignedStudentIds;
      if (updates.assignedCohorts !== undefined && !updates.assignedStudentIds) {
        const removedSections = new Set(
          prevCohorts.filter((c) => !nextCohorts.includes(c))
        );
        const removedSectionStudentIds = new Set(
          this.state.students
            .filter((s) => removedSections.has(s.section))
            .map((s) => s.id)
        );
        const retainedIds = (e.assignedStudentIds || []).filter(
          (sid) => !removedSectionStudentIds.has(sid)
        );
        const cohortStudents = this.state.students
          .filter((s) => nextCohorts.includes(s.section))
          .map((s) => s.id);
        nextStudentIds = Array.from(new Set([...retainedIds, ...cohortStudents]));
      }

      if (updates.title && updates.title !== e.title) {
        updatedTitle = updates.title;
      }
      if (updates.subjectName && updates.subjectName !== e.subjectName) {
        updatedSubjectName = updates.subjectName;
      }

      return {
        ...e,
        ...updates,
        assignedCohorts: nextCohorts,
        assignedStudentIds: Array.from(new Set(nextStudentIds)),
        updatedAtMs: now,
      };
    });

    if (updatedTitle || updatedSubjectName) {
      this.state.attempts = this.state.attempts.map((att) =>
        att.examId === id
          ? {
              ...att,
              examTitle: updatedTitle || att.examTitle,
              subjectName: updatedSubjectName || att.subjectName,
              updatedAtMs: now,
            }
          : att
      );
      this.state.certificates = this.state.certificates.map((cert) =>
        cert.examId === id
          ? {
              ...cert,
              examTitle: updatedTitle || cert.examTitle,
              subjectName: updatedSubjectName || cert.subjectName,
              updatedAtMs: now,
            }
          : cert
      );
      this.state.violations = this.state.violations.map((v) =>
        v.examId === id
          ? {
              ...v,
              examTitle: updatedTitle || v.examTitle,
              updatedAtMs: now,
            }
          : v
      );
    }

    if (updates.certificateEligibility === 'submitted') {
      for (const att of this.state.attempts) {
        if (
          att.examId === id &&
          att.status !== 'in-progress' &&
          !this.isCertificateRevoked(att.id)
        ) {
          this.ensureCertificateIssued(att, true);
        }
      }
    }

    this.notify();
  }

  public deleteExam(id: string) {
    if (this.state.currentUser.role === 'faculty') return;
    const linkedQIds = this.state.questions
      .filter((q) => q.examId === id)
      .map((q) => q.id);
    this.markDeleted([id, ...linkedQIds]);
    this.state.exams = this.state.exams.filter((e) => e.id !== id);
    this.state.questions = this.state.questions.filter((q) => q.examId !== id);
    this.notify();
  }

  public assignStudentsToExam(examId: string, studentIds: string[], cohorts: string[]) {
    if (this.state.currentUser.role === 'faculty') return;
    const now = this.nextTimestamp();
    const normalizedCohorts = normalizeAndDedupeSections(cohorts);
    const dedupedStudents = Array.from(new Set(studentIds));
    this.state.exams = this.state.exams.map((e) =>
      e.id === examId
        ? {
            ...e,
            assignedStudentIds: dedupedStudents,
            assignedCohorts: normalizedCohorts,
            updatedAtMs: now,
          }
        : e
    );
    this.logActivity('exam', `Updated student roster assignments for exam ID ${examId}`);
    this.notify();
  }

  public checkTimedAutoPublish() {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return;
    }
    const realNow = Date.now();
    let changed = false;
    const nextTs = this.nextTimestamp();
    this.state.exams = this.state.exams.map((exam) => {
      if (
        exam.autoPublishAt &&
        exam.status !== 'Results Published' &&
        new Date(exam.autoPublishAt).getTime() <= realNow
      ) {
        changed = true;
        this.publishExamResultsInternal(exam.id);
        return { ...exam, status: 'Results Published', updatedAtMs: nextTs };
      }
      return exam;
    });
    if (changed) {
      this.notify('admin');
    }
  }

  // =========================================================
  // QUESTION BANK MANAGEMENT
  // =========================================================
  public addQuestion(data: Omit<Question, 'id'>): Question {
    const now = this.nextTimestamp();
    if (this.state.currentUser.role === 'faculty') {
      return {
        ...data,
        id: `readonly-q-${now}`,
        updatedAtMs: now,
      };
    }
    const q: Question = {
      ...data,
      id: `q-${now}-${Math.random().toString(36).slice(2, 5)}`,
      createdById: this.state.currentUser.id,
      createdByName: this.state.currentUser.name || 'Administrator',
      updatedAtMs: now,
    };
    this.unmarkDeleted([q.id]);
    this.state.questions = [...this.state.questions, q];
    // Recalculate exam totalMarks based on questions if linked
    this.recalculateExamTotalMarks(q.examId);
    this.logActivity('question', `New ${q.type.toUpperCase()} question added (${q.marks} pts)`);
    this.recordStaffAudit('Added question', `${q.type.toUpperCase()} (${q.marks} pts)`);
    this.notify('admin');
    return q;
  }

  public addQuestionsBulk(
    examId: string,
    items: Array<Omit<Question, 'id' | 'examId' | 'subjectId'>>,
    publishExam = false
  ): Question[] {
    if (this.state.currentUser.role === 'faculty') return [];
    const targetExam = this.state.exams.find((e) => e.id === examId);
    if (!targetExam || items.length === 0) return [];

    const now = this.nextTimestamp();
    const created: Question[] = items.map((item, idx) => ({
      ...item,
      id: `q-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      examId: targetExam.id,
      subjectId: targetExam.subjectId,
      createdById: this.state.currentUser.id,
      createdByName: this.state.currentUser.name || 'Administrator',
      updatedAtMs: now + idx,
    }));

    this.unmarkDeleted(created.map((q) => q.id));
    this.state.questions = [...this.state.questions, ...created];
    this.recalculateExamTotalMarks(targetExam.id);

    const examTs = this.nextTimestamp();
    this.state.exams = this.state.exams.map((e) =>
      e.id === targetExam.id
        ? {
            ...e,
            status: publishExam
              ? e.status === 'Results Published'
                ? 'Results Published'
                : 'Published'
              : 'Draft',
            updatedAtMs: examTs,
          }
        : e
    );

    this.logActivity(
      'question',
      `Imported ${created.length} question(s) into "${targetExam.title}" (${
        publishExam ? 'Published to Students' : 'Saved as Draft — Hidden from Students'
      })`
    );
    this.notify();
    return created;
  }

  public updateQuestion(id: string, updates: Partial<Question>) {
    if (this.state.currentUser.role === 'faculty') return;
    let targetExamId = '';
    const now = this.nextTimestamp();
    this.state.questions = this.state.questions.map((q) => {
      if (q.id === id) {
        targetExamId = q.examId;
        return { ...q, ...updates, updatedAtMs: now };
      }
      return q;
    });
    if (targetExamId) {
      this.recalculateExamTotalMarks(targetExamId);
    }
    this.notify();
  }

  public deleteQuestion(id: string) {
    if (this.state.currentUser.role === 'faculty') return;
    const target = this.state.questions.find((q) => q.id === id);
    this.markDeleted([id]);
    this.state.questions = this.state.questions.filter((q) => q.id !== id);
    if (target) {
      this.recalculateExamTotalMarks(target.examId);
    }
    this.notify();
  }

  private recalculateExamTotalMarks(examId: string) {
    const examQuestions = this.state.questions.filter((q) => q.examId === examId);
    if (examQuestions.length > 0) {
      const now = this.nextTimestamp();
      const sum = examQuestions.reduce((acc, q) => acc + q.marks, 0);
      this.state.exams = this.state.exams.map((e) =>
        e.id === examId
          ? {
              ...e,
              totalMarks: sum,
              passingMarks: Math.min(e.passingMarks, sum) || Math.ceil(sum * 0.5),
              assignedCohorts: Array.isArray(e.assignedCohorts)
                ? normalizeAndDedupeSections(e.assignedCohorts)
                : [...ALL_SECTIONS],
              assignedStudentIds: Array.from(new Set(e.assignedStudentIds || [])),
              updatedAtMs: now,
            }
          : e
      );
    }
  }

  // =========================================================
  // STUDENT EXAM ATTEMPT, RANDOMIZATION, AUTOSAVE & SUBMISSION
  // =========================================================
  public startOrResumeAttempt(
    examId: string,
    studentId: string,
    silent: boolean = false
  ): ExamAttempt | null {
    const exam = this.state.exams.find((e) => e.id === examId);
    const student = this.state.students.find((s) => s.id === studentId);
    const examQuestions = this.state.questions.filter((q) => q.examId === examId);
    const qIds = examQuestions.map((q) => q.id);

    // Deterministic randomized question order per student + exam (never changes on refresh)
    const randomizedOrder = getDeterministicQuestionOrder(qIds, studentId, examId);
    const maxScore = examQuestions.reduce((acc, q) => acc + q.marks, 0) || exam?.totalMarks || 100;

    const existing = this.state.attempts.find(
      (a) => a.examId === examId && a.studentId === studentId && a.status === 'in-progress'
    );
    if (existing) {
      const durationMs = (exam?.durationMinutes || 45) * 60 * 1000;
      const elapsedMs = Date.now() - new Date(existing.startedAt).getTime();
      const isTimerExpired = elapsedMs >= durationMs - 30000;
      const orderChanged =
        existing.questionOrder.length !== randomizedOrder.length ||
        randomizedOrder.some((id) => !existing.questionOrder.includes(id));

      const nextAnswers: Record<string, StudentAnswer> = { ...existing.answers };
      let answersRefreshed = false;
      for (const q of examQuestions) {
        if (q.type === 'programming') {
          const prevAns = nextAnswers[q.id];
          const prevCode = prevAns?.codeText || '';
          const hasUntouchedLeakedCode =
            prevAns &&
            !prevAns.testCaseResults &&
            prevCode.trim().length > 0 &&
            !/\bTODO\b/i.test(prevCode) &&
            /\b(printf\s*\(\s*"%lld\\n"\s*,\s*a\s*\+\s*b\s*\)|print\s*\(\s*a\s*\+\s*b\s*\))/.test(
              prevCode
            );
          if (!prevAns || hasUntouchedLeakedCode) {
            nextAnswers[q.id] = {
              questionId: q.id,
              codeText: q.starterCode || '',
              codeLanguage: q.programmingLanguage || 'python',
              updatedAt: new Date().toISOString(),
            };
            answersRefreshed = true;
          }
        }
      }

      if (
        orderChanged ||
        isTimerExpired ||
        existing.maxScore !== maxScore ||
        answersRefreshed
      ) {
        const refreshed: ExamAttempt = {
          ...existing,
          examTitle: exam?.title || existing.examTitle,
          subjectName: exam?.subjectName || existing.subjectName,
          questionOrder: randomizedOrder,
          answers: nextAnswers,
          maxScore,
          startedAt: isTimerExpired ? new Date().toISOString() : existing.startedAt,
          updatedAtMs: this.nextTimestamp(),
        };
        this.state.attempts = this.state.attempts.map((a) =>
          a.id === existing.id ? refreshed : a
        );
        if (silent) {
          this.saveToStorage();
        } else {
          this.notify();
        }
        return refreshed;
      }
      return existing;
    }

    // Enforce Admin-approved retake gate whenever the student already has a completed or terminated attempt
    const retakeSummary = evaluateStudentExamRetakeState(
      this.state.attempts,
      this.state.retakeRequests || [],
      studentId,
      examId
    );
    const priorFinishedCount = retakeSummary.finishedAttempts.length;
    if (priorFinishedCount > 0 && !retakeSummary.approvedRequest) {
      return null;
    }

    const initialAnswers: Record<string, StudentAnswer> = {};
    for (const q of examQuestions) {
      if (q.type === 'programming') {
        initialAnswers[q.id] = {
          questionId: q.id,
          codeText: q.starterCode || '',
          codeLanguage: q.programmingLanguage || 'python',
          updatedAt: new Date().toISOString(),
        };
      }
    }

    const now = this.nextTimestamp();
    const approvedGrant = retakeSummary.approvedRequest;
    const attempt: ExamAttempt = {
      id: `att-${now}`,
      examId,
      examTitle: exam?.title || 'Examination',
      subjectName: exam?.subjectName || 'General',
      studentId,
      studentName: student?.name || this.state.currentUser.name,
      studentRegId: student?.studentId || this.state.currentUser.studentId || 'STU-2026-001',
      studentEmail: student?.email || this.state.currentUser.email,
      status: 'in-progress',
      startedAt: new Date().toISOString(),
      questionOrder: randomizedOrder,
      answers: initialAnswers,
      markedForReview: [],
      mcqScore: 0,
      descriptiveScore: 0,
      codingScore: 0,
      totalScore: 0,
      maxScore,
      percentage: 0,
      passed: false,
      violationCount: 0,
      attemptNumber: priorFinishedCount + 1,
      ...(approvedGrant ? { retakeRequestId: approvedGrant.id } : {}),
      updatedAtMs: now,
    };

    // Consume the single-use Admin-approved retake grant atomically as the new attempt starts
    if (approvedGrant) {
      const consumedTs = this.nextTimestamp();
      this.state.retakeRequests = (this.state.retakeRequests || []).map((req) =>
        req.id === approvedGrant.id
          ? {
              ...req,
              status: 'consumed',
              consumedAt: new Date().toISOString(),
              retakeAttemptId: attempt.id,
              updatedAtMs: consumedTs,
            }
          : req
      );
    }

    this.state.attempts = [attempt, ...this.state.attempts];
    this.logActivity(
      'exam',
      approvedGrant
        ? `Approved retake (Attempt #${attempt.attemptNumber}) started: ${attempt.examTitle} by ${attempt.studentName}`
        : `Exam started: ${attempt.examTitle} by ${attempt.studentName}`
    );
    if (silent) {
      this.saveToStorage();
    } else {
      this.notify();
    }
    return attempt;
  }

  public getStudentExamRetakeSummary(
    studentId: string,
    examId: string
  ): StudentExamRetakeSummary {
    return evaluateStudentExamRetakeState(
      this.state.attempts,
      this.state.retakeRequests || [],
      studentId,
      examId
    );
  }

  public async submitRetakeRequest(
    examId: string,
    rawReason: string
  ): Promise<{ ok: boolean; request?: RetakeRequest; error?: string }> {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'student') {
      return { ok: false, error: 'Student sign-in is required to request a retake.' };
    }
    const reason = rawReason.trim();
    if (reason.length < 10) {
      return {
        ok: false,
        error: 'Please enter a brief reason (at least 10 characters) for Administrator review.',
      };
    }
    if (reason.length > 600) {
      return {
        ok: false,
        error: 'Retake reason must be 600 characters or fewer.',
      };
    }

    const studentId = this.state.currentUser.id;
    const exam = this.state.exams.find((e) => e.id === examId);
    if (!exam) {
      return { ok: false, error: 'Examination not found.' };
    }

    const summary = evaluateStudentExamRetakeState(
      this.state.attempts,
      this.state.retakeRequests || [],
      studentId,
      examId
    );
    if (summary.inProgressAttempt) {
      return { ok: false, error: 'You already have an active attempt in progress for this exam.' };
    }
    if (!summary.latestFinishedAttempt) {
      return { ok: false, error: 'You have not finished an attempt for this exam yet.' };
    }
    if (summary.approvedRequest) {
      return { ok: false, error: 'An Administrator has already approved your retake for this exam.' };
    }
    if (summary.pendingRequest) {
      return { ok: false, error: 'Your retake request is already pending Administrator review.' };
    }

    const prev = summary.latestFinishedAttempt;
    const stuRecord = this.state.students.find((s) => s.id === studentId);
    const maxViolations = this.state.settings.maxViolationsAllowed || 3;
    const wasTerminated =
      Boolean(prev.terminatedByProctoring) || prev.violationCount >= maxViolations;

    const now = this.nextTimestamp();
    const request: RetakeRequest = {
      id: `retake-${now}-${Math.random().toString(36).slice(2, 6)}`,
      examId: exam.id,
      examTitle: exam.title,
      subjectName: exam.subjectName,
      studentId,
      studentName: stuRecord?.name || this.state.currentUser.name,
      studentRegId:
        stuRecord?.studentId || this.state.currentUser.studentId || prev.studentRegId,
      studentEmail: stuRecord?.email || this.state.currentUser.email,
      section: normalizeSection(stuRecord?.section || this.state.currentUser.section || 'A'),
      previousAttemptId: prev.id,
      previousAttemptStatus: wasTerminated ? 'terminated' : 'completed',
      previousScorePercentage: prev.percentage,
      previousViolationCount: prev.violationCount,
      source: 'student-request',
      reason,
      status: 'pending',
      requestedAt: new Date().toISOString(),
      updatedAtMs: now,
    };

    this.state.retakeRequests = [request, ...(this.state.retakeRequests || [])];
    this.notify('student');
    await this.pushStateToRemote('student');
    return { ok: true, request };
  }

  public approveRetakeRequest(
    requestId: string,
    adminNote?: string
  ): { ok: boolean; request?: RetakeRequest; error?: string } {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return {
        ok: false,
        error:
          this.state.currentUser.role === 'faculty'
            ? 'Faculty Portal is view-only. Only Administrators can approve retake requests.'
            : 'Administrator authentication is required.',
      };
    }
    const existing = (this.state.retakeRequests || []).find((r) => r.id === requestId);
    if (!existing) {
      return { ok: false, error: 'Retake request not found.' };
    }
    if (existing.status === 'consumed') {
      return { ok: false, error: 'This retake approval has already been used by the student.' };
    }

    const now = this.nextTimestamp();
    const cleanNote = (adminNote || '').trim().slice(0, 400);
    const actorName = this.state.currentUser.name || 'Administrator';
    const updated: RetakeRequest = {
      ...existing,
      status: 'approved',
      adminNote: cleanNote || existing.adminNote,
      reviewedAt: new Date().toISOString(),
      reviewedBy: actorName,
      reviewedById: this.state.currentUser.id,
      updatedAtMs: now,
    };

    this.state.retakeRequests = (this.state.retakeRequests || []).map((r) =>
      r.id === requestId ? updated : r
    );
    this.markAdminModified();
    this.logActivity(
      'exam',
      `Approved exam retake for ${updated.studentName} (${updated.studentRegId}) — ${updated.examTitle}`
    );
    this.recordStaffAudit(
      'Approved exam retake',
      `${updated.studentName} (${updated.studentRegId}) · ${updated.examTitle}`
    );
    this.notify('admin');
    return { ok: true, request: updated };
  }

  public rejectRetakeRequest(
    requestId: string,
    adminNote?: string
  ): { ok: boolean; request?: RetakeRequest; error?: string } {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return {
        ok: false,
        error:
          this.state.currentUser.role === 'faculty'
            ? 'Faculty Portal is view-only. Only Administrators can decline retake requests.'
            : 'Administrator authentication is required.',
      };
    }
    const existing = (this.state.retakeRequests || []).find((r) => r.id === requestId);
    if (!existing) {
      return { ok: false, error: 'Retake request not found.' };
    }
    if (existing.status === 'consumed') {
      return { ok: false, error: 'Cannot decline a retake that has already been started.' };
    }

    const now = this.nextTimestamp();
    const cleanNote = (adminNote || '').trim().slice(0, 400);
    const actorName = this.state.currentUser.name || 'Administrator';
    const updated: RetakeRequest = {
      ...existing,
      status: 'rejected',
      adminNote: cleanNote || 'Retake request declined by Administrator.',
      reviewedAt: new Date().toISOString(),
      reviewedBy: actorName,
      reviewedById: this.state.currentUser.id,
      updatedAtMs: now,
    };

    this.state.retakeRequests = (this.state.retakeRequests || []).map((r) =>
      r.id === requestId ? updated : r
    );
    this.markAdminModified();
    this.logActivity(
      'exam',
      `Declined exam retake for ${updated.studentName} (${updated.studentRegId}) — ${updated.examTitle}`
    );
    this.recordStaffAudit(
      'Declined exam retake',
      `${updated.studentName} (${updated.studentRegId}) · ${updated.examTitle}`
    );
    this.notify('admin');
    return { ok: true, request: updated };
  }

  public revokeRetakeApproval(
    requestId: string,
    adminNote?: string
  ): { ok: boolean; request?: RetakeRequest; error?: string } {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return {
        ok: false,
        error:
          this.state.currentUser.role === 'faculty'
            ? 'Faculty Portal is view-only. Only Administrators can revoke retake approvals.'
            : 'Administrator authentication is required.',
      };
    }
    const existing = (this.state.retakeRequests || []).find((r) => r.id === requestId);
    if (!existing) {
      return { ok: false, error: 'Retake approval record not found.' };
    }
    if (existing.status !== 'approved') {
      return { ok: false, error: 'Only unused approved retake grants can be revoked.' };
    }

    const now = this.nextTimestamp();
    const cleanNote = (adminNote || '').trim().slice(0, 400);
    const actorName = this.state.currentUser.name || 'Administrator';
    const updated: RetakeRequest = {
      ...existing,
      status: 'revoked',
      adminNote: cleanNote || 'Retake approval revoked by Administrator.',
      reviewedAt: new Date().toISOString(),
      reviewedBy: actorName,
      reviewedById: this.state.currentUser.id,
      updatedAtMs: now,
    };

    this.state.retakeRequests = (this.state.retakeRequests || []).map((r) =>
      r.id === requestId ? updated : r
    );
    this.markAdminModified();
    this.logActivity(
      'exam',
      `Revoked unused retake approval for ${updated.studentName} (${updated.studentRegId}) — ${updated.examTitle}`
    );
    this.recordStaffAudit(
      'Revoked retake approval',
      `${updated.studentName} (${updated.studentRegId}) · ${updated.examTitle}`
    );
    this.notify('admin');
    return { ok: true, request: updated };
  }

  public grantDirectRetake(
    studentId: string,
    examId: string,
    adminNote?: string
  ): { ok: boolean; request?: RetakeRequest; error?: string } {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return {
        ok: false,
        error:
          this.state.currentUser.role === 'faculty'
            ? 'Faculty Portal is view-only. Only Administrators can unlock retakes.'
            : 'Administrator authentication is required.',
      };
    }
    const student = this.state.students.find((s) => s.id === studentId);
    const exam = this.state.exams.find((e) => e.id === examId);
    if (!student || !exam) {
      return { ok: false, error: 'Selected student or examination could not be found.' };
    }

    const summary = evaluateStudentExamRetakeState(
      this.state.attempts,
      this.state.retakeRequests || [],
      studentId,
      examId
    );
    if (summary.inProgressAttempt) {
      return {
        ok: false,
        error: `${student.name} already has an active in-progress attempt for this examination.`,
      };
    }
    if (!summary.latestFinishedAttempt) {
      return {
        ok: false,
        error: `${student.name} has no completed or terminated attempt for this examination yet.`,
      };
    }
    if (summary.approvedRequest) {
      return {
        ok: true,
        request: summary.approvedRequest,
      };
    }

    const staffRole = this.getActiveStaffRole();
    const actorLabel = staffRole === 'faculty' ? 'Subject Faculty' : 'Administrator';

    // If the student already submitted a pending request, promote it directly to approved
    if (summary.pendingRequest) {
      return this.approveRetakeRequest(
        summary.pendingRequest.id,
        adminNote || `Approved directly by ${actorLabel}.`
      );
    }

    const prev = summary.latestFinishedAttempt;
    const maxViolations = this.state.settings.maxViolationsAllowed || 3;
    const wasTerminated =
      Boolean(prev.terminatedByProctoring) || prev.violationCount >= maxViolations;
    const cleanNote = (adminNote || '').trim().slice(0, 400);
    const now = this.nextTimestamp();
    const actorName = this.state.currentUser.name || actorLabel;

    const directGrant: RetakeRequest = {
      id: `retake-direct-${now}-${Math.random().toString(36).slice(2, 6)}`,
      examId: exam.id,
      examTitle: exam.title,
      subjectName: exam.subjectName,
      studentId: student.id,
      studentName: student.name,
      studentRegId: student.studentId,
      studentEmail: student.email,
      section: normalizeSection(student.section || 'A'),
      previousAttemptId: prev.id,
      previousAttemptStatus: wasTerminated ? 'terminated' : 'completed',
      previousScorePercentage: prev.percentage,
      previousViolationCount: prev.violationCount,
      source: 'admin-direct',
      reason: cleanNote || `Directly unlocked by ${actorLabel}.`,
      status: 'approved',
      adminNote: cleanNote || `Directly unlocked by ${actorLabel}.`,
      requestedAt: new Date().toISOString(),
      reviewedAt: new Date().toISOString(),
      reviewedBy: actorName,
      reviewedById: this.state.currentUser.id,
      updatedAtMs: now,
    };

    this.state.retakeRequests = [directGrant, ...(this.state.retakeRequests || [])];
    this.markAdminModified();
    this.logActivity(
      'exam',
      `Directly unlocked exam retake for ${student.name} (${student.studentId}) — ${exam.title}`
    );
    this.recordStaffAudit(
      'Directly unlocked retake',
      `${student.name} (${student.studentId}) · ${exam.title}`
    );
    this.notify(staffRole);
    return { ok: true, request: directGrant };
  }

  public saveStudentAnswer(
    attemptId: string,
    questionId: string,
    patch: Partial<StudentAnswer>
  ) {
    const now = this.nextTimestamp();
    this.state.attempts = this.state.attempts.map((att) => {
      if (att.id !== attemptId) return att;
      const existing = att.answers[questionId] || {
        questionId,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...att,
        updatedAtMs: now,
        answers: {
          ...att.answers,
          [questionId]: {
            ...existing,
            ...patch,
            questionId,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
    this.notify();
  }

  public toggleMarkForReview(attemptId: string, questionId: string) {
    const now = this.nextTimestamp();
    this.state.attempts = this.state.attempts.map((att) => {
      if (att.id !== attemptId) return att;
      const exists = att.markedForReview.includes(questionId);
      const next = exists
        ? att.markedForReview.filter((id) => id !== questionId)
        : [...att.markedForReview, questionId];
      return { ...att, markedForReview: next, updatedAtMs: now };
    });
    this.notify();
  }

  public recordViolation(
    attemptId: string,
    type: ViolationEvent['type'],
    details: string
  ): ViolationEvent | null {
    const att = this.state.attempts.find((a) => a.id === attemptId);
    if (!att) return null;

    const now = this.nextTimestamp();
    const event: ViolationEvent = {
      id: `viol-${now}-${Math.random().toString(36).slice(2, 5)}`,
      attemptId: att.id,
      examId: att.examId,
      examTitle: att.examTitle,
      studentId: att.studentId,
      studentName: att.studentName,
      studentRegId: att.studentRegId,
      type,
      details,
      timestamp: new Date().toLocaleString('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: '2-digit',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      }),
      updatedAtMs: now,
    };

    this.state.violations = [event, ...this.state.violations];
    this.state.attempts = this.state.attempts.map((a) =>
      a.id === attemptId
        ? { ...a, violationCount: a.violationCount + 1, updatedAtMs: now }
        : a
    );
    this.logActivity(
      'violation',
      `${type} logged for ${att.studentName} in ${att.examTitle}`
    );
    this.notify();
    return event;
  }

  public submitAttempt(
    attemptId: string,
    options?: { terminatedByProctoring?: boolean; terminationReason?: string }
  ): ExamAttempt | undefined {
    const att = this.state.attempts.find((a) => a.id === attemptId);
    if (!att) return undefined;

    const exam = this.state.exams.find((e) => e.id === att.examId);
    const examQuestions = this.state.questions.filter((q) => q.examId === att.examId);

    let mcqScore = 0;
    let descriptiveScore = 0;
    let codingScore = 0;
    let hasDescriptive = false;

    const updatedAnswers: Record<string, StudentAnswer> = { ...att.answers };

    for (const q of examQuestions) {
      const ans = updatedAnswers[q.id];
      if (!ans) continue;

      if (q.type === 'mcq') {
        const isCorrect = ans.selectedOptionId && ans.selectedOptionId === q.correctOptionId;
        const pts = isCorrect ? q.marks : 0;
        mcqScore += pts;
        updatedAnswers[q.id] = { ...ans, awardedMarks: pts };
      } else if (q.type === 'programming') {
        const hasServerEvaluatedResults =
          Array.isArray(ans.testCaseResults) &&
          ans.testCaseResults.length > 0 &&
          typeof ans.awardedMarks === 'number';
        if (hasServerEvaluatedResults) {
          const clampedMarks = Math.max(0, Math.min(q.marks, Number(ans.awardedMarks) || 0));
          codingScore += clampedMarks;
          updatedAnswers[q.id] = {
            ...ans,
            awardedMarks: clampedMarks,
          };
        } else {
          const evalRes = evaluateProgrammingSubmission(
            ans.codeText || '',
            ans.codeLanguage || q.programmingLanguage || 'python',
            q.testCases || [],
            q.marks
          );
          codingScore += evalRes.awardedMarks;
          updatedAnswers[q.id] = {
            ...ans,
            testCaseResults: evalRes.results,
            awardedMarks: evalRes.awardedMarks,
          };
        }
      } else if (q.type === 'descriptive') {
        hasDescriptive = true;
        // Auto-provisional score heuristic if descriptive text has substantial length, still flagged for admin review
        const wordCount = (ans.descriptiveText || '').trim().split(/\s+/).filter(Boolean).length;
        const provisional = wordCount >= 15 ? Math.round(q.marks * 0.8) : 0;
        descriptiveScore += ans.awardedMarks ?? provisional;
        updatedAnswers[q.id] = {
          ...ans,
          awardedMarks: ans.awardedMarks ?? provisional,
        };
      }
    }

    const totalScore = mcqScore + descriptiveScore + codingScore;
    const maxScore = examQuestions.reduce((acc, q) => acc + q.marks, 0) || att.maxScore || 60;
    const percentage = Math.round((totalScore / maxScore) * 100);
    const passingMarks = exam?.passingMarks ?? Math.ceil(maxScore * 0.5);
    const passed = totalScore >= passingMarks;

    // If no descriptive questions or exam results are already published, mark as published immediately so student can inspect results
    const nextStatus: ExamAttempt['status'] =
      !hasDescriptive || exam?.status === 'Results Published' ? 'published' : 'submitted';

    const maxViolations = this.state.settings.maxViolationsAllowed || 3;
    const isProctoringTerminated =
      Boolean(options?.terminatedByProctoring) ||
      Boolean(att.terminatedByProctoring) ||
      att.violationCount >= maxViolations;
    const terminationReason = isProctoringTerminated
      ? options?.terminationReason ||
        att.terminationReason ||
        `Automatically terminated after reaching ${att.violationCount}/${maxViolations} proctoring violations.`
      : undefined;

    const finalized: ExamAttempt = {
      ...att,
      status: nextStatus,
      submittedAt: new Date().toISOString(),
      publishedAt: nextStatus === 'published' ? new Date().toISOString() : undefined,
      answers: updatedAnswers,
      mcqScore,
      descriptiveScore,
      codingScore,
      totalScore,
      maxScore,
      percentage,
      passed,
      ...(isProctoringTerminated
        ? { terminatedByProctoring: true, terminationReason }
        : {}),
      updatedAtMs: this.nextTimestamp(),
    };

    this.state.attempts = this.state.attempts.map((a) =>
      a.id === attemptId ? finalized : a
    );

    if (
      isAttemptEligibleForCertificate(finalized, this.state.exams) &&
      !this.isCertificateRevoked(finalized.id)
    ) {
      this.ensureCertificateIssued(finalized, true);
    }

    this.logActivity(
      isProctoringTerminated ? 'violation' : 'exam',
      isProctoringTerminated
        ? `Exam terminated (proctoring limit) for ${finalized.studentName} in ${finalized.examTitle}`
        : `Attempt submitted by ${finalized.studentName} for ${finalized.examTitle} (${finalized.totalScore}/${finalized.maxScore})`
    );
    this.notify();
    return finalized;
  }

  /**
   * Submits the student's exam attempt and awaits authoritative server grading
   * so results, answer keys, and merit certificates are immediately accurate.
   */
  public async submitAttemptAndSync(
    attemptId: string,
    options?: { terminatedByProctoring?: boolean; terminationReason?: string }
  ): Promise<ExamAttempt | undefined> {
    const submitted = this.submitAttempt(attemptId, options);
    if (!submitted) return undefined;
    const role =
      this.state.isAuthenticated && this.state.currentUser.role === 'admin'
        ? 'admin'
        : 'student';
    await this.pushStateToRemote(role);
    return this.state.attempts.find((a) => a.id === attemptId) || submitted;
  }

  /**
   * Compiles and runs source code on the server using the real native compiler
   * (GCC for C, G++ for C++, Java, Python 3, Node.js, SQLite) against canonical test cases.
   */
  public async runCodeTestCases(params: {
    code: string;
    language: ProgrammingLanguage;
    questionId?: string;
    testCases?: TestCase[];
    maxMarks?: number;
  }): Promise<{
    ok: boolean;
    compiled: boolean;
    compilerLabel: string;
    results: TestCaseResult[];
    awardedMarks: number;
    maxMarks: number;
    passedCount: number;
    totalCount: number;
    compilationError?: string;
    error?: string;
  }> {
    try {
      const headers = this.getActiveAuthHeaders(true);
      const res = await this.fetchApiWithRetry(
        '/api/code/run',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mode: 'testcases',
            code: params.code,
            language: params.language,
            questionId: params.questionId,
            testCases: params.testCases,
            maxMarks: params.maxMarks,
          }),
        },
        2,
        30000
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data && typeof data === 'object' && Array.isArray(data.results)) {
        return {
          ok: true,
          compiled: Boolean(data.compiled),
          compilerLabel: String(data.compilerLabel || 'Native Compiler'),
          results: data.results as TestCaseResult[],
          awardedMarks: Number(data.awardedMarks || 0),
          maxMarks: Number(data.maxMarks || params.maxMarks || 10),
          passedCount: Number(
            data.passedCount ??
              (data.results as TestCaseResult[]).filter((r) => r.passed).length
          ),
          totalCount: Number(data.totalCount ?? data.results.length),
          compilationError:
            typeof data.compilationError === 'string' && data.compilationError
              ? data.compilationError
              : undefined,
        };
      }
      const errMsg =
        typeof data?.error === 'string' && data.error
          ? data.error
          : res.status === 401
          ? 'Your session expired. Please save and sign in again to run the compiler.'
          : 'Compiler server could not execute your code. Please click Compile & Run Tests again.';
      return {
        ok: false,
        compiled: false,
        compilerLabel: 'Compiler Service',
        results: [],
        awardedMarks: 0,
        maxMarks: Number(params.maxMarks || 10),
        passedCount: 0,
        totalCount: 0,
        compilationError: errMsg,
        error: errMsg,
      };
    } catch {
      const errMsg =
        'Unable to reach the compiler server. Please check your connection and click Compile & Run Tests again.';
      return {
        ok: false,
        compiled: false,
        compilerLabel: 'Compiler Service',
        results: [],
        awardedMarks: 0,
        maxMarks: Number(params.maxMarks || 10),
        passedCount: 0,
        totalCount: 0,
        compilationError: errMsg,
        error: errMsg,
      };
    }
  }

  /**
   * Compiles and runs source code on the server with custom stdin input.
   */
  public async runCodeCustomInput(params: {
    code: string;
    language: ProgrammingLanguage;
    customInput: string;
    questionId?: string;
  }): Promise<{
    ok: boolean;
    compiled: boolean;
    compilerLabel: string;
    stdout: string;
    stderr: string;
    exitCode: number | null;
    timedOut: boolean;
    executionTimeMs: number;
    compilationError?: string;
    error?: string;
  }> {
    try {
      const headers = this.getActiveAuthHeaders(true);
      const res = await this.fetchApiWithRetry(
        '/api/code/run',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mode: 'custom',
            code: params.code,
            language: params.language,
            questionId: params.questionId,
            customInput: params.customInput,
          }),
        },
        2,
        30000
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data && typeof data === 'object') {
        return {
          ok: true,
          compiled: Boolean(data.compiled),
          compilerLabel: String(data.compilerLabel || 'Native Compiler'),
          stdout: String(data.stdout || ''),
          stderr: String(data.stderr || ''),
          exitCode: typeof data.exitCode === 'number' ? data.exitCode : null,
          timedOut: Boolean(data.timedOut),
          executionTimeMs: Number(data.executionTimeMs || 0),
          compilationError:
            typeof data.compilationError === 'string' && data.compilationError
              ? data.compilationError
              : undefined,
        };
      }
      return {
        ok: false,
        compiled: false,
        compilerLabel: 'Compiler Service',
        stdout: '',
        stderr: String(data?.error || 'Could not reach compiler server.'),
        exitCode: 1,
        timedOut: false,
        executionTimeMs: 0,
        compilationError: String(data?.error || 'Could not reach compiler server.'),
        error: String(data?.error || 'Could not reach compiler server.'),
      };
    } catch {
      return {
        ok: false,
        compiled: false,
        compilerLabel: 'Compiler Service',
        stdout: '',
        stderr: 'Could not reach the compiler server. Please check your connection and try again.',
        exitCode: 1,
        timedOut: false,
        executionTimeMs: 0,
        compilationError: 'Could not reach the compiler server.',
      };
    }
  }

  // =========================================================
  // ADMIN EVALUATION, GRADING & RESULT PUBLICATION
  // =========================================================
  public gradeAttemptQuestion(
    attemptId: string,
    questionId: string,
    awardedMarks: number,
    instructorFeedback?: string
  ) {
    if (this.state.currentUser.role === 'faculty') return;
    const att = this.state.attempts.find((a) => a.id === attemptId);
    if (!att) return;

    const exam = this.state.exams.find((e) => e.id === att.examId);
    const examQuestions = this.state.questions.filter((q) => q.examId === att.examId);
    const targetQ = examQuestions.find((q) => q.id === questionId);
    const clampedMarks = Math.max(0, Math.min(awardedMarks, targetQ?.marks ?? awardedMarks));

    const nextAnswers: Record<string, StudentAnswer> = {
      ...att.answers,
      [questionId]: {
        ...(att.answers[questionId] || { questionId, updatedAt: new Date().toISOString() }),
        awardedMarks: clampedMarks,
        instructorFeedback,
        updatedAt: new Date().toISOString(),
      },
    };

    let mcqScore = 0;
    let descriptiveScore = 0;
    let codingScore = 0;

    for (const q of examQuestions) {
      const pts = nextAnswers[q.id]?.awardedMarks ?? 0;
      if (q.type === 'mcq') mcqScore += pts;
      else if (q.type === 'descriptive') descriptiveScore += pts;
      else if (q.type === 'programming') codingScore += pts;
    }

    const totalScore = mcqScore + descriptiveScore + codingScore;
    const maxScore = examQuestions.reduce((acc, q) => acc + q.marks, 0) || att.maxScore || 60;
    const percentage = Math.round((totalScore / maxScore) * 100);
    const passingMarks = exam?.passingMarks ?? Math.ceil(maxScore * 0.5);
    const passed = totalScore >= passingMarks;

    let updatedAttempt: ExamAttempt | undefined;
    const now = this.nextTimestamp();
    this.state.attempts = this.state.attempts.map((a) => {
      if (a.id !== attemptId) return a;
      updatedAttempt = {
        ...a,
        answers: nextAnswers,
        mcqScore,
        descriptiveScore,
        codingScore,
        totalScore,
        maxScore,
        percentage,
        passed,
        status: a.status === 'published' ? 'published' : 'evaluated',
        evaluatedById: this.state.currentUser.id,
        evaluatedByName: this.state.currentUser.name || 'Administrator',
        updatedAtMs: now,
      };
      return updatedAttempt;
    });

    if (
      updatedAttempt &&
      isAttemptEligibleForCertificate(updatedAttempt, this.state.exams) &&
      !this.isCertificateRevoked(updatedAttempt.id)
    ) {
      this.ensureCertificateIssued(updatedAttempt, true);
    }
    if (updatedAttempt) {
      this.recordStaffAudit(
        'Graded student submission',
        `${updatedAttempt.studentName} · ${updatedAttempt.examTitle} (${updatedAttempt.totalScore}/${updatedAttempt.maxScore})`
      );
    }

    this.notify('admin');
  }

  public publishAttemptResult(attemptId: string, overallFeedback?: string) {
    if (this.state.currentUser.role === 'faculty') return;
    let targetAttempt: ExamAttempt | undefined;
    const now = this.nextTimestamp();
    this.state.attempts = this.state.attempts.map((a) => {
      if (a.id !== attemptId) return a;
      targetAttempt = {
        ...a,
        status: 'published',
        publishedAt: new Date().toISOString(),
        overallFeedback: overallFeedback ?? a.overallFeedback,
        evaluatedById: a.evaluatedById || this.state.currentUser.id,
        evaluatedByName: a.evaluatedByName || this.state.currentUser.name || 'Administrator',
        updatedAtMs: now,
      };
      return targetAttempt;
    });

    if (
      targetAttempt &&
      isAttemptEligibleForCertificate(targetAttempt, this.state.exams) &&
      !this.isCertificateRevoked(targetAttempt.id)
    ) {
      this.ensureCertificateIssued(targetAttempt, true);
    }
    if (targetAttempt) {
      this.logActivity(
        'result',
        `Result published for ${targetAttempt.studentName} – ${targetAttempt.examTitle}`
      );
      this.recordStaffAudit(
        'Published student result',
        `${targetAttempt.studentName} · ${targetAttempt.examTitle}`
      );
    }
    this.notify('admin');
  }

  public publishAllExamResults(examId: string) {
    if (this.state.currentUser.role === 'faculty') return;
    const now = this.nextTimestamp();
    this.publishExamResultsInternal(examId);
    this.state.exams = this.state.exams.map((e) =>
      e.id === examId ? { ...e, status: 'Results Published', updatedAtMs: now } : e
    );
    const exam = this.state.exams.find((e) => e.id === examId);
    this.logActivity(
      'result',
      `Results published for all candidates in ${exam?.title || 'Examination'}`
    );
    this.recordStaffAudit(
      'Published exam results',
      exam?.title || examId
    );
    this.notify('admin');
  }

  private publishExamResultsInternal(examId: string) {
    const now = this.nextTimestamp();
    this.state.attempts = this.state.attempts.map((a) => {
      if (a.examId === examId && a.status !== 'in-progress') {
        const updated: ExamAttempt = {
          ...a,
          status: 'published',
          publishedAt: new Date().toISOString(),
          evaluatedById: a.evaluatedById || this.state.currentUser.id,
          evaluatedByName: a.evaluatedByName || this.state.currentUser.name || 'Administrator',
          updatedAtMs: now,
        };
        if (
          isAttemptEligibleForCertificate(updated, this.state.exams) &&
          !this.isCertificateRevoked(updated.id)
        ) {
          this.ensureCertificateIssued(updated, true);
        }
        return updated;
      }
      return a;
    });
  }

  public isAttemptEligibleForCertificate(attempt: ExamAttempt): boolean {
    return isAttemptEligibleForCertificate(attempt, this.state.exams);
  }

  public ensureCertificateIssued(
    attempt: ExamAttempt,
    publishImmediately: boolean = true
  ): CertificateRecord {
    const now = this.nextTimestamp();
    const grade = !attempt.passed
      ? 'Participant'
      : attempt.percentage >= 90
      ? 'A+ (Distinction)'
      : attempt.percentage >= 80
      ? 'A (First Class)'
      : attempt.percentage >= 70
      ? 'B+ (Merit)'
      : 'B (Pass)';

    const studentRec = this.state.students.find(
      (s) =>
        s.id === attempt.studentId ||
        s.studentId.toLowerCase() === attempt.studentRegId.toLowerCase()
    );
    const resolvedSection = normalizeSection(studentRec?.section);

    const defaultPassingRemark =
      'Awarded for passing the proctored examination with verified distinction.';
    const defaultParticipationRemark =
      'Awarded for active participation and completion of the examination.';
    const expectedDefaultRemark = attempt.passed
      ? defaultPassingRemark
      : defaultParticipationRemark;

    const existing = this.state.certificates.find((c) => c.attemptId === attempt.id);
    if (existing) {
      const nextRemarks =
        !existing.customRemarks ||
        existing.customRemarks === defaultPassingRemark ||
        existing.customRemarks === defaultParticipationRemark
          ? expectedDefaultRemark
          : existing.customRemarks;
      const synced: CertificateRecord = {
        ...existing,
        studentName: attempt.studentName,
        studentRegId: attempt.studentRegId,
        section: resolvedSection,
        examTitle: attempt.examTitle,
        subjectName: attempt.subjectName,
        score: attempt.totalScore,
        maxScore: attempt.maxScore,
        percentage: attempt.percentage,
        grade,
        customRemarks: nextRemarks,
        publishedToStudent: publishImmediately ? true : existing.publishedToStudent,
        updatedAtMs: now,
      };
      this.state.certificates = this.state.certificates.map((c) =>
        c.id === existing.id ? synced : c
      );
      return synced;
    }

    const maxSeq = this.state.certificates.reduce((maxVal, c) => {
      const m = String(c.certificateNumber || '').match(/-(\d+)$/);
      const n = m ? Number(m[1]) : 0;
      return Number.isFinite(n) && n > maxVal ? n : maxVal;
    }, this.state.certificates.length);

    const cert: CertificateRecord = {
      id: `cert-${now}-${Math.random().toString(36).slice(2, 5)}`,
      certificateNumber: `EF-2026-${attempt.subjectName.slice(0, 3).toUpperCase()}-${String(
        maxSeq + 1
      ).padStart(3, '0')}`,
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitle: attempt.examTitle,
      subjectName: attempt.subjectName,
      studentId: attempt.studentId,
      studentName: attempt.studentName,
      studentRegId: attempt.studentRegId,
      section: resolvedSection,
      score: attempt.totalScore,
      maxScore: attempt.maxScore,
      percentage: attempt.percentage,
      grade,
      issuedAt: new Date().toISOString().split('T')[0],
      publishedToStudent: publishImmediately,
      customRemarks: expectedDefaultRemark,
      updatedAtMs: now,
    };

    this.state.certificates = [cert, ...this.state.certificates];
    return cert;
  }

  public updateCertificateTemplate(patch: Partial<CertificateTemplateConfig>) {
    this.state.certificateTemplate = normalizeCertificateTemplate({
      ...this.state.certificateTemplate,
      ...patch,
      templateRevision: 2,
    });
    this.state.templateUpdatedAt = this.nextTimestamp();
    this.notify();
  }

  public updateCertificateRecord(
    certId: string,
    patch: Partial<CertificateRecord>
  ) {
    const now = this.nextTimestamp();
    this.state.certificates = this.state.certificates.map((c) =>
      c.id === certId ? { ...c, ...patch, updatedAtMs: now } : c
    );
    this.notify();
  }

  public publishCertificateToStudent(certId: string) {
    let targetCert: CertificateRecord | undefined;
    const now = this.nextTimestamp();
    this.state.certificates = this.state.certificates.map((c) => {
      if (c.id !== certId) return c;
      targetCert = { ...c, publishedToStudent: true, updatedAtMs: now };
      return targetCert;
    });
    if (targetCert) {
      // Also ensure the linked attempt is marked published so the student sees it attached to their result
      this.state.attempts = this.state.attempts.map((a) =>
        a.id === targetCert!.attemptId
          ? {
              ...a,
              status: 'published',
              publishedAt: a.publishedAt || new Date().toISOString(),
              updatedAtMs: now,
            }
          : a
      );
      this.logActivity(
        'result',
        `Certificate ${targetCert.certificateNumber} published & attached to ${targetCert.studentName}'s result`
      );
    }
    this.notify();
  }

  public updateStudentProfile(
    studentId: string,
    patch: Partial<StudentRecord>
  ) {
    const isAdmin =
      this.state.isAuthenticated && this.state.currentUser.role === 'admin';

    // Students may update personal contact/bio fields on their own profile,
    // while Admin-managed fields (studentId, section, department, year, status) are strictly Admin-only.
    const safePatch: Partial<StudentRecord> = isAdmin
      ? patch
      : {
          phone: patch.phone,
          dateOfBirth: patch.dateOfBirth,
          gender: patch.gender,
          cgpa: patch.cgpa,
          address: patch.address,
          city: patch.city,
          guardianName: patch.guardianName,
          guardianPhone: patch.guardianPhone,
          linkedinUrl: patch.linkedinUrl,
          githubUrl: patch.githubUrl,
          skills: patch.skills,
          bio: patch.bio,
        };

    const now = this.nextTimestamp();
    this.state.students = sortStudentsBySectionAndName(
      this.state.students.map((s) =>
        s.id === studentId ? { ...s, ...safePatch, updatedAtMs: now } : s
      )
    );
    if (this.state.currentUser.id === studentId) {
      this.state.currentUser = {
        ...this.state.currentUser,
        ...safePatch,
      };
    }
    this.logActivity(
      'student',
      `Student profile updated by ${safePatch.name || this.state.currentUser.name}`
    );
    this.notify(isAdmin ? 'admin' : 'student');
  }

  public deleteAttempt(attemptId: string): boolean {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return false;
    }
    const target = this.state.attempts.find((a) => a.id === attemptId);
    if (!target) return false;

    const linkedCertIds = this.state.certificates
      .filter((c) => c.attemptId === attemptId)
      .map((c) => c.id);
    this.markDeleted([attemptId, ...linkedCertIds]);
    this.state.attempts = this.state.attempts.filter((a) => a.id !== attemptId);
    if (linkedCertIds.length > 0) {
      const certSet = new Set(linkedCertIds);
      this.state.certificates = this.state.certificates.filter(
        (c) => !certSet.has(c.id)
      );
    }
    this.logActivity(
      'result',
      `Removed evaluation & result record for ${target.studentName} (${target.examTitle})`
    );
    this.notify('admin');
    return true;
  }

  public isCertificateRevoked(attemptId: string): boolean {
    if (!attemptId) return false;
    return Boolean(this.state.deletedIds?.includes(`cert-revoked:${attemptId}`));
  }

  public deleteCertificate(certificateId: string, attemptId?: string): boolean {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return false;
    }
    const target = this.state.certificates.find(
      (c) =>
        c.id === certificateId ||
        (attemptId ? c.attemptId === attemptId : false)
    );
    const resolvedAttemptId = target?.attemptId || attemptId || '';
    if (!target && !resolvedAttemptId) return false;

    const idsToTombstone: string[] = [];
    if (certificateId) idsToTombstone.push(certificateId);
    if (target?.id && target.id !== certificateId) idsToTombstone.push(target.id);
    if (resolvedAttemptId) {
      idsToTombstone.push(`cert-revoked:${resolvedAttemptId}`);
    }
    this.markDeleted(idsToTombstone);
    this.state.certificates = this.state.certificates.filter(
      (c) =>
        c.id !== certificateId &&
        (!target || c.id !== target.id) &&
        (!resolvedAttemptId || c.attemptId !== resolvedAttemptId)
    );
    this.logActivity(
      'result',
      `Deleted certificate ${target?.certificateNumber || certificateId}${
        target?.studentName ? ` for ${target.studentName}` : ''
      }`
    );
    this.notify('admin');
    return true;
  }

  public deleteViolation(violationId: string) {
    if (this.state.currentUser.role === 'faculty') return;
    this.markDeleted([violationId]);
    this.state.violations = this.state.violations.filter(
      (v) => v.id !== violationId
    );
    this.recordStaffAudit('Dismissed proctoring alert', violationId);
    this.notify('admin');
  }

  public clearAllViolations() {
    if (this.state.currentUser.role === 'faculty') return;
    this.markDeleted(this.state.violations.map((v) => v.id));
    this.state.violations = [];
    this.recordStaffAudit('Cleared proctoring alerts', 'Scoped alerts');
    this.notify('admin');
  }

  public updateSettings(patch: Partial<PlatformSettings>) {
    const nextTs = Math.max(Date.now(), (this.state.settingsUpdatedAt || 0) + 1);
    this.state.settings = { ...this.state.settings, ...patch };
    this.state.settingsUpdatedAt = nextTs;
    if (patch.institutionName) {
      this.state.certificateTemplate.institutionName = patch.institutionName;
      this.state.templateUpdatedAt = nextTs;
    }
    this.notify('admin');
  }

  public toggleThemeMode(): 'light' | 'dark' {
    const next: 'light' | 'dark' =
      this.state.settings.themeMode === 'dark' ? 'light' : 'dark';
    this.state.settings = {
      ...this.state.settings,
      themeMode: next,
    };
    if (this.state.isAuthenticated && this.state.currentUser.role === 'admin') {
      this.state.settingsUpdatedAt = Date.now();
      this.notify('admin');
    } else {
      this.saveToStorage();
      for (const listener of this.listeners) {
        listener();
      }
    }
    return next;
  }

  public setThemeMode(mode: 'light' | 'dark') {
    this.state.settings = {
      ...this.state.settings,
      themeMode: mode,
    };
    if (this.state.isAuthenticated && this.state.currentUser.role === 'admin') {
      this.state.settingsUpdatedAt = Date.now();
      this.notify('admin');
    } else {
      this.saveToStorage();
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  public setUiTheme(themeId: UiThemeId) {
    const resolved = resolveUiTheme(themeId);
    const nextTs = Math.max(Date.now(), (this.state.settingsUpdatedAt || 0) + 1);
    this.state.settings = {
      ...this.state.settings,
      uiTheme: resolved.id,
      themeMode: resolved.isLight ? 'light' : 'dark',
    };
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-ui-theme', resolved.id);
      document.documentElement.setAttribute(
        'data-theme-mode',
        resolved.isLight ? 'light' : 'dark'
      );
      document.documentElement.classList.toggle('dark', !resolved.isLight);
    }
    this.state.settingsUpdatedAt = nextTs;
    this.state.adminUpdatedAt = Math.max(
      nextTs,
      (this.state.adminUpdatedAt || 0) + 1
    );
    this.notify('admin');
  }

  // =========================================================
  // FIRESTORE CLOUD BACKUP, AUTO-RESTORE & JSON EXPORT/IMPORT
  // =========================================================
  private teardownAdminCloudSync() {
    if (this.cloudMirrorTimer) {
      clearTimeout(this.cloudMirrorTimer);
      this.cloudMirrorTimer = null;
    }
    if (this.cloudSnapshotUnsub) {
      try {
        this.cloudSnapshotUnsub();
      } catch {
        // ignore
      }
      this.cloudSnapshotUnsub = null;
    }
    if (this.cloudAuthUnsub) {
      try {
        this.cloudAuthUnsub();
      } catch {
        // ignore
      }
      this.cloudAuthUnsub = null;
    }
    this.cloudSyncInitialized = false;
    this.cloudAutoRestoreAttempted = false;
    this.cloudSyncStatus = {
      connected: false,
      email: null,
      lastCloudSyncedAt: null,
      lastCloudRestoredAt: null,
      isRestoring: false,
      isBackingUp: false,
      message: null,
      error: null,
    };
  }

  private async initAdminCloudSync(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') return;
    if (this.cloudSyncInitialized) return;
    this.cloudSyncInitialized = true;

    try {
      const fb = await loadFirebaseModule();
      void fb.testFirestoreConnection();

      this.cloudAuthUnsub = fb.onFirebaseAuthChange((user) => {
        if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
          return;
        }
        if (user && user.emailVerified) {
          this.updateCloudSyncStatus({
            connected: true,
            email: user.email || null,
            error: null,
          });
          this.attachFirestoreRealtimeListener(fb);
          if (!this.cloudAutoRestoreAttempted) {
            this.cloudAutoRestoreAttempted = true;
            void this.pullFirestoreBackupIntoState(fb, true);
          }
        } else {
          if (this.cloudSnapshotUnsub) {
            try {
              this.cloudSnapshotUnsub();
            } catch {
              // ignore
            }
            this.cloudSnapshotUnsub = null;
          }
          this.updateCloudSyncStatus({
            connected: false,
            email: null,
          });
        }
      });
    } catch {
      this.cloudSyncInitialized = false;
    }
  }

  private attachFirestoreRealtimeListener(
    fb: Awaited<ReturnType<typeof loadFirebaseModule>>
  ) {
    if (this.cloudSnapshotUnsub) return;
    this.cloudSnapshotUnsub = fb.listenToFirestoreSyncState((remoteState, updatedAt) => {
      if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') return;
      if (!hasCollectionRecords(remoteState)) return;

      const localHasRecords = hasCollectionRecords(this.state);
      const localAdminTs = Number(this.state.adminUpdatedAt || 0);
      const remoteAdminTs = Number(remoteState.adminUpdatedAt || updatedAt || 0);

      if (!localHasRecords || remoteAdminTs > localAdminTs) {
        void this.applyRestoredSnapshot(remoteState, true);
      }
    });
  }

  private async pullFirestoreBackupIntoState(
    fb: Awaited<ReturnType<typeof loadFirebaseModule>>,
    silentIfEmpty: boolean
  ): Promise<{
    ok: boolean;
    status: string;
    counts?: PlatformDataCounts;
    updatedAt?: number;
    message?: string;
    error?: string;
  }> {
    this.updateCloudSyncStatus({ isRestoring: true, error: null });
    try {
      const res = await fb.fetchFirestoreSyncStateDetailed();
      if (res.status !== 'found') {
        this.updateCloudSyncStatus({
          isRestoring: false,
          error: silentIfEmpty && res.status === 'empty' ? null : res.errorMessage,
          message:
            silentIfEmpty && res.status === 'empty'
              ? 'Connected to Firestore Cloud. No prior cloud snapshot found yet—new changes will back up automatically.'
              : null,
        });
        return {
          ok: false,
          status: res.status,
          error: res.errorMessage,
        };
      }

      const counts = summarizePlatformDataCounts(res.state);
      if (counts.total === 0) {
        const msg =
          'Cloud backup document exists in Firestore, but it currently contains 0 students, subjects, exams, questions, or attempts.';
        this.updateCloudSyncStatus({
          isRestoring: false,
          message: msg,
          error: null,
        });
        return {
          ok: false,
          status: 'empty',
          counts,
          updatedAt: res.updatedAt,
          error: msg,
        };
      }

      await this.applyRestoredSnapshot(res.state, true);
      const summary = formatPlatformCountsSummary(counts);
      const msg = `Restored ${summary} from Firestore Cloud Backup and synced to server.`;
      this.updateCloudSyncStatus({
        isRestoring: false,
        connected: true,
        email: res.email || this.cloudSyncStatus.email,
        lastCloudRestoredAt: Date.now(),
        lastCloudSyncedAt: res.updatedAt,
        message: msg,
        error: null,
      });
      return {
        ok: true,
        status: 'found',
        counts,
        updatedAt: res.updatedAt,
        message: msg,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to restore data from Firestore Cloud.';
      this.updateCloudSyncStatus({
        isRestoring: false,
        error: errMsg,
      });
      return {
        ok: false,
        status: 'error',
        error: errMsg,
      };
    }
  }

  private async applyRestoredSnapshot(
    snapshotState: Partial<ExamStoreState>,
    syncToExpressServer: boolean
  ): Promise<void> {
    if (!snapshotState || typeof snapshotState !== 'object') return;
    // Merge restored snapshot into current state without letting an empty local server
    // timestamp suppress restored records.
    const merged = mergeSharedPlatformState(
      {
        ...this.state,
        deletedIds: this.state.deletedIds || [],
        deletedTimestamps: this.state.deletedTimestamps || {},
      },
      snapshotState
    );
    const nextAdminTs = Math.max(
      this.nextTimestamp(),
      Number(merged.adminUpdatedAt || 0) + 1
    );

    this.isApplyingRemote = true;
    this.state = {
      ...this.state,
      ...merged,
      adminUpdatedAt: nextAdminTs,
      settingsUpdatedAt: Math.max(
        Number(this.state.settingsUpdatedAt || 0),
        Number(merged.settingsUpdatedAt || 0)
      ),
      templateUpdatedAt: Math.max(
        Number(this.state.templateUpdatedAt || 0),
        Number(merged.templateUpdatedAt || 0)
      ),
    };
    this.saveToStorage();
    this.emitListeners();
    this.isApplyingRemote = false;

    if (syncToExpressServer && this.hasActiveAdminAuth()) {
      await this.pushStateToRemote('admin');
    }
  }

  private scheduleCloudFirestoreMirror() {
    if (typeof window === 'undefined') return;
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') return;
    if (!this.cloudSyncStatus.connected) return;
    // CRITICAL SAFETY GUARD: Never automatically overwrite Firestore with an empty container state
    if (!hasCollectionRecords(this.state)) return;

    if (this.cloudMirrorTimer) {
      clearTimeout(this.cloudMirrorTimer);
    }
    this.cloudMirrorTimer = setTimeout(() => {
      this.cloudMirrorTimer = null;
      void this.mirrorCurrentStateToFirestoreBackground();
    }, 1500);
  }

  private async mirrorCurrentStateToFirestoreBackground(): Promise<void> {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') return;
    if (!hasCollectionRecords(this.state)) return;
    try {
      const fb = await loadFirebaseModule();
      const user = fb.getCurrentFirebaseUser();
      if (!user || !user.emailVerified) return;
      const pushRes = await fb.pushFirestoreSyncStateDetailed(this.getSharedPayload());
      if (pushRes.ok) {
        this.updateCloudSyncStatus({
          connected: true,
          email: pushRes.email || user.email || null,
          lastCloudSyncedAt: pushRes.updatedAt,
          error: null,
        });
      }
    } catch {
      // keep silent in background; manual backup surfaces explicit diagnostics
    }
  }

  public async restoreFromFirestoreCloud(
    forceAccountPicker = false
  ): Promise<{
    ok: boolean;
    status?: string;
    counts?: PlatformDataCounts;
    updatedAt?: number;
    message?: string;
    error?: string;
  }> {
    if (typeof window === 'undefined') {
      return { ok: false, error: 'Cloud restore is only available in the browser.' };
    }
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return { ok: false, error: 'Administrator login is required to restore cloud data.' };
    }
    this.updateCloudSyncStatus({ isRestoring: true, error: null, message: null });
    try {
      const fb = await loadFirebaseModule();
      const user = await fb.signInWithGoogleForCloudSync(forceAccountPicker);
      this.updateCloudSyncStatus({
        connected: Boolean(user?.emailVerified),
        email: user?.email || null,
      });
      this.attachFirestoreRealtimeListener(fb);
      this.cloudAutoRestoreAttempted = true;
      return await this.pullFirestoreBackupIntoState(fb, false);
    } catch (err: any) {
      const code = String(err?.code || '');
      let friendly = err?.message || 'Google Sign-In failed.';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        friendly = 'Google sign-in popup was closed before completing cloud restore.';
      } else if (code === 'auth/popup-blocked') {
        friendly =
          'Browser blocked the Google sign-in popup. Please allow popups for this site and click Restore again.';
      }
      this.updateCloudSyncStatus({
        isRestoring: false,
        error: friendly,
      });
      return { ok: false, error: friendly };
    }
  }

  public async backupToFirestoreCloud(
    forceAccountPicker = false
  ): Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    updatedAt?: number;
  }> {
    if (typeof window === 'undefined') {
      return { ok: false, error: 'Cloud backup is only available in the browser.' };
    }
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return { ok: false, error: 'Administrator login is required to back up cloud data.' };
    }
    this.updateCloudSyncStatus({ isBackingUp: true, error: null, message: null });
    try {
      const fb = await loadFirebaseModule();
      const user = await fb.signInWithGoogleForCloudSync(forceAccountPicker);
      this.attachFirestoreRealtimeListener(fb);

      // Protect existing cloud backup from being overwritten by an empty local container
      if (!hasCollectionRecords(this.state)) {
        const existingCloud = await fb.fetchFirestoreSyncStateDetailed();
        if (existingCloud.status === 'found' && hasCollectionRecords(existingCloud.state)) {
          const existingCounts = summarizePlatformDataCounts(existingCloud.state);
          const guardMsg = `Stopped empty backup to protect your existing cloud data (${formatPlatformCountsSummary(
            existingCounts
          )}). Click "Restore Last Data from Firestore" instead.`;
          this.updateCloudSyncStatus({
            isBackingUp: false,
            connected: true,
            email: user?.email || null,
            error: guardMsg,
          });
          return { ok: false, error: guardMsg };
        }
      }

      const pushRes = await fb.pushFirestoreSyncStateDetailed(this.getSharedPayload());
      if (!pushRes.ok) {
        this.updateCloudSyncStatus({
          isBackingUp: false,
          connected: Boolean(user?.emailVerified),
          email: user?.email || null,
          error: pushRes.errorMessage,
        });
        return { ok: false, error: pushRes.errorMessage };
      }

      const counts = summarizePlatformDataCounts(this.state);
      const msg = `Backed up ${formatPlatformCountsSummary(counts)} to Firestore Cloud (${Math.max(
        1,
        Math.round(pushRes.byteLength / 1024)
      )} KB). Future changes will auto-sync.`;
      this.updateCloudSyncStatus({
        isBackingUp: false,
        connected: true,
        email: pushRes.email || user?.email || null,
        lastCloudSyncedAt: pushRes.updatedAt,
        message: msg,
        error: null,
      });
      return { ok: true, message: msg, updatedAt: pushRes.updatedAt };
    } catch (err: any) {
      const code = String(err?.code || '');
      let friendly = err?.message || 'Failed to back up data to Firestore Cloud.';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        friendly = 'Google sign-in popup was closed before completing cloud backup.';
      } else if (code === 'auth/popup-blocked') {
        friendly =
          'Browser blocked the Google sign-in popup. Please allow popups for this site and click Backup again.';
      }
      this.updateCloudSyncStatus({
        isBackingUp: false,
        error: friendly,
      });
      return { ok: false, error: friendly };
    }
  }

  public exportFullBackupJson(): string {
    return JSON.stringify(
      {
        format: 'examflow-backup-v1',
        exportedAt: new Date().toISOString(),
        updatedAt: Date.now(),
        state: this.getSharedPayload(),
      },
      null,
      2
    );
  }

  public async importFullBackupJson(rawJson: string): Promise<{
    ok: boolean;
    counts?: PlatformDataCounts;
    message?: string;
    error?: string;
  }> {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return { ok: false, error: 'Administrator login is required to import a backup.' };
    }
    const parsedResult = parseBackupSnapshotPayload(rawJson);
    if (!parsedResult.ok || !parsedResult.state) {
      return { ok: false, error: parsedResult.error || 'Invalid backup file format.' };
    }

    await this.applyRestoredSnapshot(parsedResult.state, true);
    const counts = summarizePlatformDataCounts(parsedResult.state);
    const msg = `Restored ${formatPlatformCountsSummary(counts)} from backup file and synced to server.`;
    this.updateCloudSyncStatus({
      message: msg,
      error: null,
      lastCloudRestoredAt: Date.now(),
    });
    return { ok: true, counts, message: msg };
  }

  public resetToDefaultDemoData() {
    if (!this.state.isAuthenticated || this.state.currentUser.role !== 'admin') {
      return;
    }
    this.state = createInitialSeedState();
    this.state.isAuthenticated = true;
    this.notify('admin');
  }
}

export function parseBackupSnapshotPayload(rawJson: string): {
  ok: boolean;
  state?: Partial<ExamStoreState>;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup JSON must be an object.' };
    }
    const candidate: Record<string, any> =
      parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;

    const hasRecognizedKey = [
      'students',
      'subjects',
      'exams',
      'questions',
      'attempts',
      'certificates',
      'violations',
      'settings',
    ].some((key) => key in candidate);

    if (!hasRecognizedKey) {
      return {
        ok: false,
        error:
          'This file does not look like an ExamFlow backup (missing students, subjects, exams, or questions).',
      };
    }

    return {
      ok: true,
      state: candidate as Partial<ExamStoreState>,
    };
  } catch {
    return {
      ok: false,
      error: 'Could not read JSON file. Please select a valid ExamFlow .json backup file.',
    };
  }
}

export const examStore = new ExamStore();

