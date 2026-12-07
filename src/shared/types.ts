import type { OrgRole, UserRole } from './rbac.ts';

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
  seatLimitStudents: number;
  seatLimitTeachers: number;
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
}

export interface MeResponseDto {
  user: UserProfileDto;
  memberships: MembershipDto[];
  allOrganizations: OrganizationSummaryDto[]; // Populated ONLY for platform_super_admin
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
  teacherId?: number | null;
  specialization?: string | null;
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
  updatedAt: string;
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
  triggerErrorType: string;
  status: string;
  interventionNotes: string | null;
  preScore: number | null;
  postScore: number | null;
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
    reasonAr: string;
  } | null;
  skills: StudentSkillMasteryItemDto[];
  remediationPlans: RemediationPlanDto[];
  recentSessions: RecentLearningSessionDto[];
}

export interface PracticeSessionStateDto {
  id: number;
  organizationId: number;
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
