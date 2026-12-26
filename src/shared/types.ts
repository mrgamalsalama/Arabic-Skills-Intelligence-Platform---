import type { OrgRole, UserRole } from './rbac.ts';
import type {
  ReadableRemediationStatus,
  RemediationClosureType,
  RemediationPlanType,
  WritableRemediationStatus,
} from './remediationValidation.ts';
import type {
  OralFluencyAttemptDto,
  OralFluencyBenchmarkStatus,
  OralFluencyGradeBand,
} from './oralFluency.ts';
import type { LongitudinalWritingPortfolioDto } from './writingPortfolio.ts';

export type {
  ReadableRemediationStatus,
  RemediationClosureType,
  RemediationPlanType,
  WritableRemediationStatus,
};

export interface UserProfileDto {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  platformRole: 'standard' | 'platform_super_admin';
  status: string;
  lastLoginAt: string | null;
}

export interface OrganizationSummaryDto {
  id: number;
  name: string;
  slug: string;
  schoolCode: string;
  city: string | null;
  stageSummary: string | null;
  status: string;
  planCode: string;
  subscriptionStatus?: string;
  billingCycle?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  seatLimitStudents: number;
  seatLimitTeachers: number;
  studentsCount?: number;
  teachersCount?: number;
  membersCount?: number;
  classroomsCount?: number;
  createdAt: string;
}

export interface MembershipDto {
  memberId: number;
  organizationId: number;
  organizationName: string;
  organizationSlug: string;
  schoolCode: string;
  role: OrgRole;
  status: string;
  planCode: string;
  delegatedPermissions?: string[];
}

export interface AdminSecurityStatusDto {
  pinConfigured: boolean;
  managedByEnv: boolean;
  unlocked: boolean;
  expiresAt: string | null;
  locked: boolean;
  lockedUntil: string | null;
  failedAttempts: number;
  maxAttempts: number;
  ownerEmail: string;
}

export interface MeResponseDto {
  user: UserProfileDto;
  memberships: MembershipDto[];
  allOrganizations: OrganizationSummaryDto[]; // Populated ONLY for unlocked platform_super_admin
  adminSecurity?: AdminSecurityStatusDto | null;
}

export interface OrgMemberDto {
  memberId: number;
  userId: number;
  fullName: string;
  email: string;
  role: OrgRole;
  status: string;
  joinedAt: string;
  gradeLevel?: number | null;
  studentId?: number | null;
  guardianUserId?: number | null;
  guardianName?: string | null;
  teacherId?: number | null;
  specialization?: string | null;
  delegatedPermissions?: string[];
}

export interface ClassroomDto {
  id: number;
  organizationId: number;
  name: string;
  gradeLevel: number;
  academicYear: string;
  teacherId: number | null;
  teacherName: string | null;
  studentCount: number;
  status: string;
  createdAt: string;
}

export interface AuditLogDto {
  id: number;
  organizationId: number | null;
  actorUserId: number | null;
  actorName: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface OrganizationOverviewDto {
  organization: OrganizationSummaryDto;
  counts: {
    totalMembers: number;
    admins: number;
    supervisors: number;
    teachers: number;
    students: number;
    parents: number;
    classrooms: number;
    enrollments: number;
    onboardingCompletedCount: number;
  };
  recentAuditLogs: AuditLogDto[];
}

export interface SubjectDto {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  description: string;
  sortOrder: number;
}

export interface OnboardingProgressDto {
  userId: number;
  organizationId: number | null;
  userRole: UserRole;
  onboardingCompleted: boolean;
  onboardingCompletedAt: string | null;
  onboardingLastStep: number;
  onboardingVersion: string;
  onboardingSkipped: boolean;
  currentVersion: string;
  shouldAutoShow: boolean;
  canResume: boolean;
}

export interface SkillMasteryCriteria {
  minMasteryScore: number;
  minAttempts: number;
  minQuestionTypes: number;
  verificationRequired: boolean;
}

export interface LinkedSkillRefDto {
  id: number;
  skillCode: string;
  title: string;
  subjectCode: string;
  strength?: 'required' | 'recommended';
}

export interface SkillSummaryDto {
  id: number;
  subjectId: number;
  subjectCode: string;
  subjectNameAr: string;
  unitId?: number | null;
  unitTitle?: string | null;
  unitOrder?: number | null;
  microSkillTag?: string | null;
  skillCode: string;
  title: string;
  description: string;
  minGrade: number;
  maxGrade: number;
  cognitiveLevel: string;
  difficultyLevels: number[];
  trackType: string;
  grammarTier: string | null;
  publishStatus: string;
  version: number;
  prerequisiteCount: number;
  dependentCount: number;
  questionCount: number;
  publishedQuestionCount?: number;
  draftQuestionCount?: number;
  readinessStatus?: 'ready' | 'needs_questions' | 'empty';
  updatedAt: string;
}

export interface SkillGraphEdgeDto {
  skillId: number;
  prerequisiteSkillId: number;
  strength: 'required' | 'recommended';
}

export interface SkillsGraphReadinessSummaryDto {
  total: number;
  readyCount: number;
  needsQuestionsCount: number;
  emptyCount: number;
  edgeCount: number;
  orphanCount: number;
}

export interface SkillsGraphResponseDto {
  skills: SkillSummaryDto[];
  edges: SkillGraphEdgeDto[];
  readinessSummary: SkillsGraphReadinessSummaryDto;
}

export interface SkillBulkImportRowResultDto {
  rowNumber: number;
  skillCode: string;
  subjectCode: string;
  title: string;
  status: 'ready_create' | 'ready_update' | 'duplicate_skip' | 'invalid';
  outcome?: 'created' | 'updated' | 'skipped' | 'failed';
  errors: string[];
  warnings: string[];
}

export interface SkillBulkImportResponseDto {
  dryRun: boolean;
  summary: {
    totalRows: number;
    readyToCreate: number;
    readyToUpdate: number;
    duplicatesSkipped: number;
    invalidRows: number;
    cycleErrors: number;
    createdCount: number;
    updatedCount: number;
    prerequisitesLinkedCount: number;
  };
  rows: SkillBulkImportRowResultDto[];
}

export interface SkillDetailDto extends SkillSummaryDto {
  learningObjectives: string[];
  masteryCriteria: SkillMasteryCriteria;
  commonErrors: string[];
  explanationContent: string | null;
  prerequisites: LinkedSkillRefDto[];
  dependents: LinkedSkillRefDto[];
  createdAt: string;
}

export interface SkillsDomainSummaryDto {
  bySubject: Array<{
    subjectId: number;
    code: string;
    nameAr: string;
    total: number;
    published: number;
    inReview: number;
    draft: number;
  }>;
  byTrack: Array<{
    trackType: string;
    total: number;
    published: number;
  }>;
  totals: {
    total: number;
    published: number;
    inReview: number;
    draft: number;
    prerequisiteLinks: number;
  };
}

export interface QuestionOptionDto {
  id: number;
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType: string | null;
  feedbackText: string | null;
  sortOrder: number;
}

export interface QuestionDto {
  id: number;
  skillId: number;
  unitId?: number | null;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  subjectNameAr: string;
  organizationId: number | null;
  questionText: string;
  questionType: string;
  difficultyLevel: number;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string | null;
  commonWrongReasons: string[];
  expectedErrorType: string | null;
  hints: string[];
  expectedTimeSec: number;
  gradeBand: string;
  rubricJson: Record<string, unknown> | null;
  aiGenerated: boolean;
  reviewStatus: string;
  reviewedByUserId: number | null;
  reviewedByName: string | null;
  publishStatus: string;
  version: number;
  options: QuestionOptionDto[];
  createdAt: string;
  updatedAt: string;
}

export interface QuestionsSummaryDto {
  totals: {
    total: number;
    publishedAndApproved: number;
    pendingReview: number;
    needsRevision: number;
    aiPendingReview: number;
  };
  byType: Array<{
    questionType: string;
    count: number;
  }>;
  bySubject: Array<{
    subjectCode: string;
    subjectNameAr: string;
    count: number;
  }>;
}

// Phase 4: Student Adaptive Practice, Error Diagnosis & Verified Mastery DTOs
export interface StudentSkillMasteryItemDto {
  skillId: number;
  skillCode: string;
  title: string;
  description: string;
  subjectCode: string;
  subjectNameAr: string;
  minGrade: number;
  maxGrade: number;
  publishedQuestionCount: number;
  masteryScore: number;
  confidenceLevel: number;
  attemptsCount: number;
  correctCount: number;
  verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
  verifiedAt: string | null;
  lastPracticeAt: string | null;
  nextReviewAt: string | null;
  prerequisiteSkill: { id: number; skillCode: string; title: string } | null;
}

export interface RemediationPlanDto {
  id: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  prerequisiteSkillId: number | null;
  prerequisiteSkillCode: string | null;
  prerequisiteSkillTitle: string | null;
  planType: RemediationPlanType;
  interventionBatchId?: number | null;
  triggerErrorType: string;
  status: ReadableRemediationStatus | string;
  interventionNotes: string | null;
  preScore: number | null;
  preScoreSource?: string | null;
  preScoreLockedAt?: string | null;
  postScore: number | null;
  verificationScore?: number | null;
  verifiedAt?: string | null;
  closureType?: RemediationClosureType | null;
  closureReason?: string | null;
  createdAt: string;
}

export interface RecentLearningSessionDto {
  id: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  sessionType: 'practice' | 'remediation' | 'verification' | 'enrichment';
  status: string;
  currentDifficulty: number;
  answeredCount: number;
  correctCount: number;
  averageScore: number;
  verificationPassed?: boolean;
  startedAt: string;
  completedAt: string | null;
}

export interface PracticeDashboardDto {
  studentId: number;
  organizationId: number;
  summary: {
    verifiedCount: number;
    candidateCount: number;
    inProgressCount: number;
    foundationNeededCount: number;
    totalPublishedSkills: number;
    totalAttempts: number;
    overallAccuracy: number;
    activeRemediationCount: number;
  };
  recommendedAction: {
    skillId: number;
    skillCode: string;
    skillTitle: string;
    sessionType: 'practice' | 'remediation' | 'verification' | 'enrichment';
    remediationPlanId?: number | null;
    reasonAr: string;
  } | null;
  skills: StudentSkillMasteryItemDto[];
  remediationPlans: RemediationPlanDto[];
  recentSessions: RecentLearningSessionDto[];
  studentAssignments: StudentAssignmentItemDto[];
}

export interface StudentAssignmentItemDto {
  assignmentId: number;
  submissionId: number;
  classroomId: number;
  classroomName: string;
  teacherName: string;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectNameAr: string;
  title: string;
  instructions: string | null;
  targetMasteryScore: number;
  dueAt: string | null;
  assignmentStatus: 'draft' | 'active' | 'closed';
  submissionStatus: 'not_started' | 'in_progress' | 'submitted' | 'reviewed';
  achievedScore: number | null;
  submittedAt: string | null;
  isOverdue: boolean;
}

export interface PracticeSessionStateDto {
  id: number;
  organizationId: number;
  remediationPlanId?: number | null;
  studentId: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectNameAr: string;
  sessionType: 'practice' | 'remediation' | 'verification' | 'enrichment';
  status: 'active' | 'completed' | 'abandoned';
  currentDifficulty: number;
  answeredCount: number;
  correctCount: number;
  targetQuestionCount: number;
  averageScore: number;
  verificationPassed?: boolean;
  verificationSummaryAr?: string;
  startedAt: string;
  completedAt: string | null;
}

export interface PracticeSubmitResultDto {
  evaluation: {
    isCorrect: boolean;
    scoreAwarded: number;
    detectedErrorType: string | null;
    feedbackAr: string;
    explanation: string;
    rationaleCorrect: string | null;
    requiresHumanReview: boolean;
    rubricBreakdown?: Array<{
      criterionName: string;
      matched: boolean;
      pointsAwarded: number;
      maxPoints: number;
    }>;
  };
  adaptiveStep: {
    previousDifficulty: number;
    nextDifficulty: number;
    direction: 'up' | 'down' | 'same';
    reasonAr: string;
  };
  mastery: {
    masteryScore: number;
    confidenceLevel: number;
    attemptsCount: number;
    correctCount: number;
    verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
    verifiedNow: boolean;
  };
  remediationTriggered: {
    id: number;
    triggerErrorType: string;
    guidanceAr: string;
    prerequisiteSkill: { id: number; skillCode: string; title: string } | null;
  } | null;
  session: PracticeSessionStateDto;
  nextQuestion: import('./mastery.ts').StudentSafeQuestionPayload | null;
}

// Phase 5: Teacher Dashboard, Classroom Mastery, Assignments & Remediation DTOs
export interface TeacherClassroomOptionDto {
  id: number;
  name: string;
  gradeLevel: number;
  academicYear: string;
  teacherId: number | null;
  teacherName: string | null;
  studentCount: number;
  activeAssignmentsCount: number;
}

export interface TeacherStudentProgressRowDto {
  studentId: number;
  userId: number;
  fullName: string;
  email: string;
  gradeLevel: number;
  classroomId: number;
  classroomName: string;
  verifiedSkillsCount: number;
  candidateSkillsCount: number;
  foundationNeededCount: number;
  averageMasteryScore: number;
  totalAttempts: number;
  overallAccuracy: number;
  activeRemediationCount: number;
  overdueAssignmentsCount: number;
  lastPracticeAt: string | null;
  dominantErrorType: string | null;
  attentionLevel: 'needs_intervention' | 'watch' | 'on_track' | 'not_started';
}

export interface TeacherSkillGapDto {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  subjectNameAr: string;
  practicedStudentsCount: number;
  verifiedCount: number;
  candidateCount: number;
  inProgressCount: number;
  foundationNeededCount: number;
  averageMasteryScore: number;
  dominantErrorType: string | null;
  needsGroupIntervention: boolean;
}

export interface TeacherErrorPatternStatDto {
  errorType: string;
  occurrences: number;
  affectedStudentsCount: number;
}

export interface TeacherDashboardDto {
  organizationId: number;
  scopeMode: 'teacher_own' | 'organization_wide';
  selectedClassroomId: number | null;
  classrooms: TeacherClassroomOptionDto[];
  summary: {
    classroomsCount: number;
    studentsCount: number;
    studentsNeedingIntervention: number;
    averageMasteryScore: number;
    verifiedSkillsTotal: number;
    activeAssignmentsCount: number;
    assignmentCompletionRate: number;
    activeRemediationPlansCount: number;
  };
  students: TeacherStudentProgressRowDto[];
  skillGaps: TeacherSkillGapDto[];
  errorPatterns: TeacherErrorPatternStatDto[];
}

export interface TeacherStudentDetailDto {
  student: {
    studentId: number;
    fullName: string;
    email: string;
    gradeLevel: number;
    classroomId: number;
    classroomName: string;
    attentionLevel: 'needs_intervention' | 'watch' | 'on_track' | 'not_started';
    averageMasteryScore: number;
    verifiedSkillsCount: number;
    totalAttempts: number;
    overallAccuracy: number;
  };
  masteryRecords: Array<{
    skillId: number;
    skillCode: string;
    skillTitle: string;
    subjectNameAr: string;
    masteryScore: number;
    confidenceLevel: number;
    attemptsCount: number;
    correctCount: number;
    verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
    verifiedAt: string | null;
    lastPracticeAt: string | null;
  }>;
  remediationPlans: TeacherRemediationPlanDto[];
  assignments: Array<{
    assignmentId: number;
    title: string;
    skillCode: string;
    skillTitle: string;
    targetMasteryScore: number;
    dueAt: string | null;
    submissionStatus: 'not_started' | 'in_progress' | 'submitted' | 'reviewed';
    achievedScore: number | null;
    submittedAt: string | null;
  }>;
  recentResponses: Array<{
    id: number;
    skillCode: string;
    skillTitle: string;
    questionText: string;
    isCorrect: boolean;
    scoreAwarded: number;
    errorType: string | null;
    hintsUsedCount: number;
    createdAt: string;
  }>;
}

export interface AssignmentSummaryDto {
  id: number;
  organizationId: number;
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  teacherId: number;
  teacherName: string;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectNameAr: string;
  title: string;
  instructions: string | null;
  targetMasteryScore: number;
  dueAt: string | null;
  status: 'draft' | 'active' | 'closed';
  createdAt: string;
  counts: {
    totalStudents: number;
    notStarted: number;
    inProgress: number;
    submitted: number;
    reviewed: number;
    completionRate: number;
    averageScore: number;
  };
}

export interface AssignmentSubmissionRowDto {
  id: number;
  assignmentId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  status: 'not_started' | 'in_progress' | 'submitted' | 'reviewed';
  achievedScore: number | null;
  currentSkillMasteryScore: number;
  verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface AssignmentDetailDto {
  assignment: AssignmentSummaryDto;
  submissions: AssignmentSubmissionRowDto[];
}

export interface TeacherRemediationPlanDto {
  id: number;
  organizationId: number;
  studentId: number;
  studentName: string;
  classroomId: number | null;
  classroomName: string | null;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  prerequisiteSkillId: number | null;
  prerequisiteSkillCode: string | null;
  prerequisiteSkillTitle: string | null;
  planType: RemediationPlanType;
  interventionBatchId?: number | null;
  triggerErrorType: string;
  assignedByName: string | null;
  status: ReadableRemediationStatus;
  interventionNotes: string | null;
  preScore: number | null;
  preScoreSource?: string | null;
  preScoreLockedAt?: string | null;
  postScore: number | null;
  verificationScore?: number | null;
  verifiedAt?: string | null;
  closureType?: RemediationClosureType | null;
  closureReason?: string | null;
  currentMasteryScore: number;
  createdAt: string;
  completedAt: string | null;
}

// Phase 6: Parent Portal & Executive Academic Reports DTOs
export interface ParentChildSkillSnapshotDto {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectNameAr: string;
  masteryScore: number;
  attemptsCount: number;
  verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
  verifiedAt: string | null;
  lastPracticeAt: string | null;
  prerequisiteSkillTitle: string | null;
}

export interface ParentChildAssignmentDto {
  assignmentId: number;
  title: string;
  skillTitle: string;
  classroomName: string;
  teacherName: string;
  targetMasteryScore: number;
  dueAt: string | null;
  submissionStatus: 'not_started' | 'in_progress' | 'submitted' | 'reviewed';
  achievedScore: number | null;
  isOverdue: boolean;
}

export interface ParentChildSummaryDto {
  studentId: number;
  fullName: string;
  gradeLevel: number;
  classroomNames: string[];
  guardianName: string | null;
  summary: {
    verifiedCount: number;
    candidateCount: number;
    inProgressCount: number;
    foundationNeededCount: number;
    averageMasteryScore: number;
    totalAttempts: number;
    overallAccuracy: number;
    completedAssignmentsCount: number;
    pendingAssignmentsCount: number;
    overdueAssignmentsCount: number;
    activeRemediationCount: number;
  };
  verifiedSkills: ParentChildSkillSnapshotDto[];
  supportNeededSkills: ParentChildSkillSnapshotDto[];
  inProgressSkills: ParentChildSkillSnapshotDto[];
  assignments: ParentChildAssignmentDto[];
  homeSupportTips: string[];
  lastActivityAt: string | null;
  certificates?: Array<{
    certificateCode: string;
    unitTitle: string;
    masteryScore: number;
    issuedAt: string;
  }>;
  latestDiagnostic?: {
    overallScore: number;
    strengthsCount: number;
    gapsCount: number;
    summaryAr: string;
    completedAt: string;
  } | null;
}

export interface ParentPortalDashboardDto {
  organizationId: number;
  organizationName: string;
  isAdminPreview: boolean;
  children: ParentChildSummaryDto[];
}

export interface ExecutiveDomainMetricDto {
  subjectId: number;
  subjectCode: string;
  subjectNameAr: string;
  publishedSkillsCount: number;
  practicedStudentsCount: number;
  masteryRecordsCount: number;
  verifiedCount: number;
  candidateCount: number;
  inProgressCount: number;
  foundationNeededCount: number;
  averageMasteryScore: number;
}

export interface ExecutiveClassroomMetricDto {
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  academicYear: string;
  teacherName: string | null;
  studentCount: number;
  practicedStudentsCount: number;
  averageMasteryScore: number;
  verifiedSkillsCount: number;
  foundationNeededCount: number;
  activeAssignmentsCount: number;
  assignmentCompletionRate: number;
  activeRemediationCount: number;
}

export interface ExecutiveRemediationImpactDto {
  totalPlans: number;
  activePlans: number;
  completedPlans: number;
  dismissedPlans: number;
  completionRate: number;
  // MECE partition of completedPlans (sum === completedPlans):
  evaluatedRemediationPlansCount: number;
  remediationCompletedMissingPostScoreCount: number;
  remediationCompletedWithoutSessionCount: number;
  independentVerificationOnlyCount: number;
  manualTeacherCompletedCount: number;
  legacyUnclassifiedCompletedCount: number;
  // Sample subsets within P_rem:
  remediationGainSampleCount: number;
  verifiedAfterRemediationCount: number;
  verificationGainSampleCount: number;
  // Strictly isolated metrics (null when sample size === 0):
  averagePreScore: number | null;
  averagePostScore: number | null;
  averageMasteryGain: number | null;
  averageVerificationScore: number | null;
  averageVerificationGain: number | null;
  improvedPlansCount: number;
}

export interface ExecutiveReportDto {
  organizationId: number;
  organizationName: string;
  schoolCode: string;
  gradeBand: 'all' | '1-3' | '4-6' | '7-9' | '10-12';
  generatedAt: string;
  kpis: {
    totalStudents: number;
    activeStudents: number;
    totalClassrooms: number;
    totalTeachers: number;
    averageMasteryScore: number;
    totalVerifiedSkills: number;
    totalFoundationNeeded: number;
    assignmentCompletionRate: number;
    totalResponsesLogged: number;
    overallAccuracyRate: number;
  };
  domains: ExecutiveDomainMetricDto[];
  classrooms: ExecutiveClassroomMetricDto[];
  remediationImpact: ExecutiveRemediationImpactDto;
  topErrorPatterns: TeacherErrorPatternStatDto[];
  questionBankQuality: {
    totalQuestions: number;
    publishedApprovedCount: number;
    pendingReviewCount: number;
    needsRevisionCount: number;
  };
}

// Phase 8: Cumulative Educational Tracks & Commercial Subscriptions DTOs
export interface TrackSkillNodeDto {
  skillId: number;
  skillCode: string;
  title: string;
  description: string;
  subjectCode: string;
  subjectNameAr: string;
  minGrade: number;
  maxGrade: number;
  trackType: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';
  grammarTier: 'foundational' | 'intermediate' | 'advanced' | null;
  cognitiveLevel: string;
  publishedQuestionCount: number;
  prerequisites: Array<{ id: number; skillCode: string; title: string }>;
  masteryScore: number;
  attemptsCount: number;
  verificationStatus: 'unverified' | 'foundation_needed' | 'in_progress' | 'candidate' | 'verified';
}

export interface GrammarTierProgressDto {
  tier: 'foundational' | 'intermediate' | 'advanced';
  labelAr: string;
  orderIndex: number;
  totalSkills: number;
  verifiedSkills: number;
  practicedSkills: number;
  averageMasteryScore: number;
  completionPercent: number;
  isRecommendedUnlocked: boolean;
  skills: TrackSkillNodeDto[];
}

export interface TrackRoadmapItemDto {
  trackType: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';
  labelAr: string;
  shortAr: string;
  subtitleAr: string;
  pedagogyAr: string;
  outcomeAr: string;
  totalSkills: number;
  verifiedSkills: number;
  inProgressSkills: number;
  averageMasteryScore: number;
  completionPercent: number;
  recommendedSkillId: number | null;
  recommendedSkillTitle: string | null;
  skills: TrackSkillNodeDto[];
  grammarTiers: GrammarTierProgressDto[];
}

export interface TracksWorkspaceDto {
  organizationId: number | null;
  primaryTrack: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';
  canSelectPrimaryTrack: boolean;
  hasStudentProgress: boolean;
  tracks: TrackRoadmapItemDto[];
}

export interface SeatQuotaMetricDto {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  status: 'healthy' | 'warning' | 'exceeded';
}

export interface OrganizationSubscriptionDetailDto {
  subscriptionId: number;
  organizationId: number;
  organizationName: string;
  schoolCode: string;
  city: string | null;
  orgStatus: string;
  planCode: 'school_pilot' | 'school_standard' | 'school_enterprise';
  status: 'trial' | 'active' | 'past_due' | 'cancelled';
  billingCycle: 'monthly' | 'annual';
  startsAt: string;
  endsAt: string | null;
  updatedAt: string;
  studentSeats: SeatQuotaMetricDto;
  teacherSeats: SeatQuotaMetricDto;
  classroomsCount: number;
  totalMembersCount: number;
}

export interface PlatformCommercialSummaryDto {
  generatedAt: string;
  totals: {
    organizationsCount: number;
    activeSubscriptionsCount: number;
    trialSubscriptionsCount: number;
    nearOrOverQuotaOrgsCount: number;
    totalStudentsUsed: number;
    totalStudentsLimit: number;
    totalTeachersUsed: number;
    totalTeachersLimit: number;
    estimatedAnnualValueSar: number;
  };
  planDistribution: Array<{
    planCode: 'school_pilot' | 'school_standard' | 'school_enterprise';
    organizationsCount: number;
    studentsUsed: number;
  }>;
  organizations: OrganizationSubscriptionDetailDto[];
}

// Phase 7: Server-Side Gemini AI Tutor & Educational Assistant DTOs
export interface AiFeedbackItemDto {
  id: number;
  organizationId: number | null;
  userId: number;
  userName: string | null;
  studentId: number | null;
  skillId: number | null;
  skillCode: string | null;
  skillTitle: string | null;
  questionId: number | null;
  feedbackType: 'hint' | 'explanation' | 'rule_simplification' | 'teacher_summary';
  responseText: string;
  modelName: string;
  qualityRating: number | null;
  reportedIssue: string | null;
  createdAt: string;
}

export interface AiFeedbackSummaryDto {
  totalInteractions: number;
  ratedCount: number;
  averageRating: number | null;
  reportedIssuesCount: number;
  byType: {
    rule_simplification: number;
    explanation: number;
    hint: number;
    teacher_summary: number;
  };
}

export interface AiFeedbackListResponseDto {
  summary: AiFeedbackSummaryDto;
  items: AiFeedbackItemDto[];
  scope: 'personal' | 'organization';
}

export interface AiStudentExplainResponseDto {
  feedback: AiFeedbackItemDto;
}

export interface AiTeacherSummaryResponseDto {
  classroomId: number;
  classroomName: string;
  feedback: AiFeedbackItemDto;
}

export interface AiQuestionDraftResponseDto {
  question: QuestionDto;
  questions?: QuestionDto[];
  modelName: string;
}

export interface QtiImportPreviewItemDto {
  index: number;
  sourceFile: string;
  qtiIdentifier: string;
  qtiTitle: string | null;
  questionText: string;
  questionType: string;
  difficultyLevel: number;
  gradeBand: string;
  explanation: string;
  optionsCount: number;
  targetSkillId: number;
  targetSkillCode: string;
  targetSkillTitle: string;
  warnings: string[];
}

export interface QtiImportResponseDto {
  dryRun: boolean;
  manifestTitle: string | null;
  totalXmlFilesScanned: number;
  importedCount: number;
  items: QtiImportPreviewItemDto[];
  createdQuestions?: QuestionDto[];
  warnings: string[];
  errors: Array<{ fileName: string; message: string }>;
}

// Question Bank Depth Engine (25 Questions per Micro-Skill) DTOs
export interface BankDepthSkillRowDto {
  skillId: number;
  skillCode: string;
  title: string;
  unitOrder: number;
  isUnitMasteryExam: boolean;
  minGrade: number;
  maxGrade: number;
  approvedCount: number;
  pendingCount: number;
  qaPassedPendingCount: number;
  targetCount: number;
  completionPercent: number;
}

export interface BankDepthUnitSummaryDto {
  unitId: number;
  unitCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
  stageCode: string;
  minGrade: number;
  maxGrade: number;
  skillCount: number;
  approvedCount: number;
  pendingCount: number;
  qaPassedPendingCount: number;
  targetCount: number;
  completionPercent: number;
  skills: BankDepthSkillRowDto[];
}

export interface BankDepthStageSummaryDto {
  code: string;
  order: number;
  titleAr: string;
  subtitleAr: string;
  unitCount: number;
  skillCount: number;
  approvedCount: number;
  pendingCount: number;
  targetCount: number;
  completionPercent: number;
}

export interface BankProductionBatchDto {
  id: number;
  unitId: number | null;
  skillId: number | null;
  skillCode: string | null;
  skillTitle: string | null;
  stageCode: string;
  targetPerSkill: number;
  requestedCount: number;
  generatedCount: number;
  qaPassedCount: number;
  duplicateRejectedCount: number;
  approvedCount: number;
  status: string;
  modelName: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface BankDepthOverviewDto {
  targetPerSkill: number;
  totals: {
    totalUnits: number;
    totalSkills: number;
    totalTargetQuestions: number;
    totalApprovedQuestions: number;
    totalPendingQuestions: number;
    completionPercent: number;
  };
  stages: BankDepthStageSummaryDto[];
  units: BankDepthUnitSummaryDto[];
  recentBatches: BankProductionBatchDto[];
}

export interface BankDepthQuestionReviewItemDto {
  id: number;
  skillId: number;
  questionText: string;
  questionType: string;
  difficultyLevel: number;
  gradeBand: string;
  reviewStatus: string;
  publishStatus: string;
  aiGenerated: boolean;
  explanation: string;
  rationaleCorrect: string | null;
  expectedErrorType: string | null;
  hints: string[];
  answerKeyJson: Record<string, unknown>;
  options: QuestionOptionDto[];
  productionBatchId: number | null;
  fingerprintHash: string | null;
  qaReport: {
    passed: boolean;
    score: number;
    fingerprintHash: string;
    maxSimilarity: number;
    closestExistingText?: string | null;
    blockingIssues: string[];
    warnings: string[];
    checks: Array<{
      ruleId: string;
      labelAr: string;
      status: 'pass' | 'warning' | 'fail';
      detailAr: string;
    }>;
  };
  createdAt: string;
}

export interface SkillBankDepthDetailDto {
  skill: {
    id: number;
    skillCode: string;
    title: string;
    description: string;
    subjectCode: string;
    subjectNameAr: string;
    unitId: number | null;
    unitCode: string | null;
    unitTitle: string | null;
    stageCode: string;
    minGrade: number;
    maxGrade: number;
    isUnitMasteryExam: boolean;
  };
  matrix: {
    targetTotal: number;
    currentApprovedCount: number;
    currentPendingCount: number;
    remainingToTarget: number;
    completionPercent: number;
    byType: Record<
      'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification',
      { current: number; target: number; missing: number }
    >;
    byDifficulty: Record<1 | 2 | 3 | 4, { current: number; target: number; missing: number }>;
    nextBatchSlots: Array<{
      questionType: 'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification';
      difficultyLevel: 1 | 2 | 3 | 4;
    }>;
  };
  pendingQuestions: BankDepthQuestionReviewItemDto[];
  approvedQuestions: BankDepthQuestionReviewItemDto[];
  recentBatches: BankProductionBatchDto[];
}

export interface GenerateStagedBatchResponseDto {
  batch: BankProductionBatchDto;
  createdCount: number;
  qaPassedCount: number;
  duplicateRejectedCount: number;
  skippedCount: number;
  modelName: string;
  detail: SkillBankDepthDetailDto;
}

export interface BulkApproveQuestionsResponseDto {
  approvedCount: number;
  skippedCount: number;
  approvedIds: number[];
}

export interface SkillQaAuditResponseDto {
  auditedCount: number;
  passedCount: number;
  flaggedCount: number;
  averageScore: number;
}

// ============================================================================
// Bundle 2: Student Holistic Impact & Unified Individual Intervention Card
// ============================================================================

export interface StudentOralFluencySummaryDto {
  totalAttempts: number;
  latestWcpm: number | null;
  bestWcpm: number | null;
  wcpmGrowthDelta: number | null;
  latestAccuracyPct: number | null;
  recommendedGradeBand: OralFluencyGradeBand;
  stageLabelAr: string;
  stageBenchmarkWcpm: number;
  benchmarkStatus: OralFluencyBenchmarkStatus | null;
  benchmarkLabelAr: string | null;
  disclaimerAr: string;
  recentAttempts: OralFluencyAttemptDto[];
}

export interface StudentHomeActivityLogSummaryDto {
  id: number;
  weekKey: string;
  activityTitleAr: string;
  targetSkillTitleAr: string;
  engagementRating: string | null;
  parentNoteAr: string | null;
  completedAt: string | null;
}

export interface StudentSpacedReviewItemDto {
  id: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  intervalStage: number;
  intervalDays: number;
  dueAt: string;
  lastReviewedAt: string | null;
  retentionScore: number;
  consecutivePasses: number;
  status: string;
}

export interface IndividualInterventionImpactCardDto {
  planId: number;
  planType: RemediationPlanType;
  status: ReadableRemediationStatus;
  createdAt: string;
  completedAt: string | null;
  skill: {
    id: number;
    skillCode: string;
    title: string;
    subjectNameAr: string;
    currentMasteryScore: number | null;
    currentConfidenceLevel: number | null;
    verificationStatus: string | null;
  };
  prerequisiteSkill: {
    id: number;
    skillCode: string;
    title: string;
  } | null;
  triggerErrorType: string;
  interventionNotes: string | null;
  schoolIntervention: {
    batchId: number | null;
    batchTitle: string | null;
    batchCreatedAt: string | null;
    linkedSessionsCount: number;
    completedRemediationSessionsCount: number;
    relatedAssignmentsCount: number;
    completedAssignmentsCount: number;
  };
  homeActivities: {
    matchedCount: number;
    totalStudentCompletedCount: number;
    recentMatchedLogs: StudentHomeActivityLogSummaryDto[];
  };
  measurement: {
    preScore: number | null;
    preScoreSource: string | null;
    postScore: number | null;
    remediationGain: number | null;
    verificationScore: number | null;
    verificationGain: number | null;
    verifiedAt: string | null;
    closureType: RemediationClosureType | null;
    closureLabelAr: string;
    closureReason: string | null;
  };
  spacedRepetition: {
    review: StudentSpacedReviewItemDto | null;
    scheduleLadderDays: readonly number[];
  };
}

export interface StudentHolisticImpactDto {
  student: {
    id: number;
    userId: number;
    fullName: string;
    email: string;
    gradeLevel: number;
    classroomName: string | null;
    organizationId: number;
    organizationName: string;
    generatedAt: string;
  };
  oralFluency: StudentOralFluencySummaryDto;
  writingPortfolio: LongitudinalWritingPortfolioDto;
  interventionCards: IndividualInterventionImpactCardDto[];
  spacedRepetitionSchedule: StudentSpacedReviewItemDto[];
  homeActivitiesSummary: {
    totalCompletedCount: number;
    currentWeekCompletedCount: number;
    recentLogs: StudentHomeActivityLogSummaryDto[];
  };
}





