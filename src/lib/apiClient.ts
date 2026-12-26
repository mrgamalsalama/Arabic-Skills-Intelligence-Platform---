import { auth } from './firebase.ts';
import type {
  InflectionMarkCode,
  SentenceGrammaticalRole,
  SentenceLabCategory,
} from '../shared/competitiveFeatures.ts';
import type { GradeEvaluationResult } from '../shared/grading.ts';
import type {
  MasteryStatus,
  SessionType,
  StudentSafeQuestionPayload,
} from '../shared/mastery.ts';
import type { OrgRole, UserRole } from '../shared/rbac.ts';
import type {
  BulkImportResponseDto,
  DuplicateStrategy,
  RawBulkMemberRow,
} from '../shared/bulkImport.ts';
import type { SkillUnitDto } from '../shared/skillUnits.ts';
import type {
  BlueprintUnitRow,
  CognitiveDistributionInput,
  InterventionGroupType,
  ParentWeeklyDigestDto,
  SuggestedInterventionGroup,
  WeeklyChallengeResult,
} from '../shared/growthAndExams.ts';
import type { RawSkillImportRow } from '../shared/skillsGraph.ts';
import type { NotificationsFeedDto } from '../shared/notifications.ts';
import type {
  OralFluencyAttemptDto,
  OralFluencyGradeBand,
  OralFluencyPassageDef,
  OralFluencyStudentOverviewRowDto,
} from '../shared/oralFluency.ts';
import type { LongitudinalWritingPortfolioDto } from '../shared/writingPortfolio.ts';
import type {
  ParentActivityEngagementRating,
  ParentHomeActivitiesWorkspaceDto,
} from '../shared/parentHomeActivities.ts';
import type {
  MasarAnalyticsDto,
  MasarAttemptStatus,
  MasarAttemptSummaryDto,
  MasarCalibrationOverviewDto,
  MasarCalibrationStatus,
  MasarClassroomPrescriptionPlanDto,
  MasarCrossSchoolBenchmarkDto,
  MasarDomainCode,
  MasarIntegrityEventType,
  MasarInvalidationCategory,
  MasarLiveRadarEventDto,
  MasarLiveSessionDetailDto,
  MasarOrgConfigDto,
  MasarOrgPlatformComparisonDto,
  MasarParentChildReportDto,
  MasarPassageCognitiveLevel,
  MasarPassageFrameworkTag,
  MasarPrescriptionTier,
  MasarPrintableStudentReportDto,
  MasarProctorSessionDto,
  MasarQuestionAudioMetaDto,
  MasarReadingPassageAdminDto,
  MasarRetestGovernanceOverviewDto,
  MasarServedQuestionDto,
  MasarSessionStatus,
  MasarSnapshotDto,
  MasarSnapshotRetentionSummaryDto,
  MasarStageKey,
  MasarStudentGoalDto,
  MasarStudentJoinResponseDto,
  MasarSuperAdminOrgRowDto,
  MasarTerm,
  MasarTestMode,
  MasarWindowDto,
  MasarWindowStatus,
} from '../shared/masar.ts';
import type {
  AdminSecurityStatusDto,
  AiFeedbackItemDto,
  AiFeedbackListResponseDto,
  AiQuestionDraftResponseDto,
  AiStudentExplainResponseDto,
  AiTeacherSummaryResponseDto,
  AssignmentDetailDto,
  AssignmentSummaryDto,
  AuditLogDto,
  BankDepthOverviewDto,
  BulkApproveQuestionsResponseDto,
  ClassroomDto,
  ExecutiveReportDto,
  GenerateStagedBatchResponseDto,
  MeResponseDto,
  OnboardingProgressDto,
  OrgMemberDto,
  OrganizationOverviewDto,
  OrganizationSubscriptionDetailDto,
  OrganizationSummaryDto,
  ParentPortalDashboardDto,
  PlatformCommercialSummaryDto,
  PracticeDashboardDto,
  PracticeSessionStateDto,
  PracticeSubmitResultDto,
  QtiImportResponseDto,
  QuestionDto,
  QuestionsSummaryDto,
  SkillBankDepthDetailDto,
  SkillBulkImportResponseDto,
  SkillDetailDto,
  SkillMasteryCriteria,
  SkillQaAuditResponseDto,
  SkillsDomainSummaryDto,
  SkillsGraphResponseDto,
  SkillSummaryDto,
  StudentHolisticImpactDto,
  SubjectDto,
  TeacherDashboardDto,
  TeacherRemediationPlanDto,
  TeacherStudentDetailDto,
  TracksWorkspaceDto,
} from '../shared/types.ts';

// Kept strictly in JS memory (never persisted to localStorage or sessionStorage)
let adminElevationToken: string | null = null;
let onAdminPinRequiredHandler: (() => void) | null = null;

export function setAdminElevationToken(token: string | null): void {
  adminElevationToken = token;
}

export function clearAdminElevationToken(): void {
  adminElevationToken = null;
}

export function registerAdminPinRequiredHandler(handler: (() => void) | null): void {
  onAdminPinRequiredHandler = handler;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('لم يتم تسجيل الدخول.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (adminElevationToken) {
    headers['X-Admin-Elevation-Token'] = adminElevationToken;
  }
  return headers;
}

const RETRYABLE_GET_STATUSES = new Set([502, 503, 504]);

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isSafeRead = method === 'GET';
  const maxAttempts = isSafeRead ? 3 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const headers = await getAuthHeaders();
    let response: Response;
    try {
      response = await fetch(path, {
        ...init,
        headers: {
          ...headers,
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    } catch (networkErr) {
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      throw networkErr;
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 403 && payload?.code === 'ADMIN_PIN_REQUIRED') {
        clearAdminElevationToken();
        onAdminPinRequiredHandler?.();
      }
      if (isSafeRead && attempt < maxAttempts && RETRYABLE_GET_STATUSES.has(response.status)) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      throw new Error(payload.error || 'حدث خطأ غير متوقع أثناء الاتصال بالخادم.');
    }
    return payload as T;
  }

  throw new Error('حدث خطأ غير متوقع أثناء الاتصال بالخادم.');
}

export const apiClient = {
  getMe: () => apiRequest<MeResponseDto>('/api/me'),

  getNotifications: (organizationId: number | null, activeRole?: UserRole) => {
    const qs = new URLSearchParams();
    if (organizationId) qs.set('organizationId', String(organizationId));
    if (activeRole) qs.set('role', activeRole);
    const q = qs.toString();
    return apiRequest<NotificationsFeedDto>(`/api/notifications${q ? `?${q}` : ''}`);
  },

  markNotificationsRead: (input: {
    organizationId: number | null;
    notificationKeys: string[];
  }) =>
    apiRequest<{ markedCount: number }>('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getSubjects: () => apiRequest<{ subjects: SubjectDto[] }>('/api/subjects'),

  listOrganizations: () =>
    apiRequest<{ organizations: OrganizationSummaryDto[] }>('/api/organizations'),

  createOrganization: (input: {
    name: string;
    city?: string;
    stageSummary?: string;
    status?: 'active' | 'trial' | 'suspended';
    planCode?: 'school_pilot' | 'school_standard' | 'school_enterprise';
    billingCycle?: 'monthly' | 'annual';
    seatLimitStudents?: number;
    seatLimitTeachers?: number;
    durationDays?: number | null;
    endsAt?: string | null;
    adminEmail?: string | null;
    adminFullName?: string | null;
  }) =>
    apiRequest<{ organization: OrganizationSummaryDto }>('/api/organizations', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getOrganizationOverview: (orgId: number) =>
    apiRequest<OrganizationOverviewDto>(`/api/organizations/${orgId}/overview`),

  updateOrganization: (
    orgId: number,
    input: {
      name?: string;
      city?: string | null;
      stageSummary?: string | null;
      status?: 'active' | 'trial' | 'suspended';
      planCode?: 'school_pilot' | 'school_standard' | 'school_enterprise';
      subscriptionStatus?: 'trial' | 'active' | 'past_due' | 'cancelled';
      billingCycle?: 'monthly' | 'annual';
      seatLimitStudents?: number;
      seatLimitTeachers?: number;
      startsAt?: string | null;
      endsAt?: string | null;
      extendDays?: number;
    }
  ) =>
    apiRequest<{ organization: OrganizationSummaryDto }>(`/api/organizations/${orgId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  deleteOrganization: (orgId: number, confirmText: string) =>
    apiRequest<{ deleted: { deletedId: number; name: string; schoolCode: string } }>(
      `/api/organizations/${orgId}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmText }),
      }
    ),

  listMembers: (orgId: number) =>
    apiRequest<{ members: OrgMemberDto[] }>(`/api/organizations/${orgId}/members`),

  addMember: (
    orgId: number,
    input: {
      email: string;
      fullName: string;
      role: OrgRole;
      gradeLevel?: number;
      specialization?: string;
    }
  ) =>
    apiRequest<{ member: OrgMemberDto }>(`/api/organizations/${orgId}/members`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  bulkImportMembers: (
    orgId: number,
    input: {
      rows: RawBulkMemberRow[];
      dryRun: boolean;
      duplicateStrategy: DuplicateStrategy;
      autoCreateClassrooms: boolean;
      academicYear?: string;
    }
  ) =>
    apiRequest<BulkImportResponseDto>(`/api/organizations/${orgId}/members/bulk-import`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateMember: (
    orgId: number,
    memberId: number,
    input: { role?: OrgRole; status?: 'active' | 'invited' | 'suspended' }
  ) =>
    apiRequest<{ member: OrgMemberDto }>(
      `/api/organizations/${orgId}/members/${memberId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  listClassrooms: (orgId: number) =>
    apiRequest<{ classrooms: ClassroomDto[] }>(`/api/organizations/${orgId}/classrooms`),

  createClassroom: (
    orgId: number,
    input: { name: string; gradeLevel: number; academicYear: string; teacherId?: number | null }
  ) =>
    apiRequest<{ classroom: ClassroomDto }>(`/api/organizations/${orgId}/classrooms`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  enrollStudent: (orgId: number, classroomId: number, studentId: number) =>
    apiRequest(`/api/organizations/${orgId}/classrooms/${classroomId}/enroll`, {
      method: 'POST',
      body: JSON.stringify({ studentId }),
    }),

  listAuditLogs: (orgId: number) =>
    apiRequest<{ logs: AuditLogDto[] }>(`/api/organizations/${orgId}/audit-logs`),

  getOnboarding: (organizationId: number | null, role: UserRole) => {
    const params = new URLSearchParams({
      role,
      organizationId: organizationId === null ? '' : String(organizationId),
    });
    return apiRequest<{ progress: OnboardingProgressDto }>(
      `/api/onboarding?${params.toString()}`
    );
  },

  updateOnboarding: (input: {
    organizationId: number | null;
    role: UserRole;
    lastStep?: number;
    completed?: boolean;
    skipped?: boolean;
    reset?: boolean;
  }) =>
    apiRequest<{ progress: OnboardingProgressDto }>('/api/onboarding', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  // Phase 2: Central Arabic Skills Map APIs
  getSkillsSummary: () =>
    apiRequest<{ summary: SkillsDomainSummaryDto }>('/api/skills/summary'),

  getSkillsGraph: () =>
    apiRequest<SkillsGraphResponseDto>('/api/skills/graph'),

  bulkImportSkills: (input: {
    rows: RawSkillImportRow[];
    dryRun: boolean;
    duplicateStrategy: 'skip' | 'update';
  }) =>
    apiRequest<SkillBulkImportResponseDto>('/api/skills/bulk-import', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  listSkills: (filters?: {
    subject?: string;
    grade?: number;
    track?: string;
    grammarTier?: string;
    status?: string;
    q?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.subject && filters.subject !== 'all') params.set('subject', filters.subject);
    if (filters?.grade) params.set('grade', String(filters.grade));
    if (filters?.track && filters.track !== 'all') params.set('track', filters.track);
    if (filters?.grammarTier && filters.grammarTier !== 'all')
      params.set('grammarTier', filters.grammarTier);
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.q?.trim()) params.set('q', filters.q.trim());
    const qs = params.toString();
    return apiRequest<{ skills: SkillSummaryDto[] }>(`/api/skills${qs ? `?${qs}` : ''}`);
  },

  getSkillDetail: (skillId: number) =>
    apiRequest<{ skill: SkillDetailDto }>(`/api/skills/${skillId}`),

  createSkill: (input: {
    subjectCode: string;
    skillCode: string;
    title: string;
    description: string;
    learningObjectives: string[];
    minGrade: number;
    maxGrade: number;
    cognitiveLevel: string;
    difficultyLevels: number[];
    masteryCriteria: SkillMasteryCriteria;
    commonErrors: string[];
    explanationContent?: string | null;
    trackType: string;
    grammarTier?: string | null;
    publishStatus?: string;
    prerequisiteSkillIds?: number[];
  }) =>
    apiRequest<{ skill: SkillDetailDto }>('/api/skills', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateSkill: (
    skillId: number,
    input: {
      title?: string;
      description?: string;
      learningObjectives?: string[];
      minGrade?: number;
      maxGrade?: number;
      cognitiveLevel?: string;
      difficultyLevels?: number[];
      masteryCriteria?: SkillMasteryCriteria;
      commonErrors?: string[];
      explanationContent?: string | null;
      trackType?: string;
      grammarTier?: string | null;
      bumpVersion?: boolean;
    }
  ) =>
    apiRequest<{ skill: SkillDetailDto }>(`/api/skills/${skillId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  updateSkillStatus: (skillId: number, publishStatus: string) =>
    apiRequest<{ skill: SkillDetailDto }>(`/api/skills/${skillId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ publishStatus }),
    }),

  addSkillPrerequisite: (
    skillId: number,
    prerequisiteSkillId: number,
    strength: 'required' | 'recommended' = 'required'
  ) =>
    apiRequest<{ skill: SkillDetailDto }>(`/api/skills/${skillId}/prerequisites`, {
      method: 'POST',
      body: JSON.stringify({ prerequisiteSkillId, strength }),
    }),

  removeSkillPrerequisite: (skillId: number, prerequisiteSkillId: number) =>
    apiRequest<{ skill: SkillDetailDto }>(
      `/api/skills/${skillId}/prerequisites/${prerequisiteSkillId}`,
      {
        method: 'DELETE',
      }
    ),

  // Phase 3: Question Bank & Deterministic Grading APIs
  getQuestionsSummary: () =>
    apiRequest<{ summary: QuestionsSummaryDto; accessLevel: string }>('/api/questions/summary'),

  listQuestions: (filters?: {
    subject?: string;
    unitId?: number;
    skillId?: number;
    type?: string;
    difficulty?: number;
    reviewStatus?: string;
    publishStatus?: string;
    gradeBand?: string;
    aiGenerated?: boolean;
    q?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.subject && filters.subject !== 'all') params.set('subject', filters.subject);
    if (filters?.unitId) params.set('unitId', String(filters.unitId));
    if (filters?.skillId) params.set('skillId', String(filters.skillId));
    if (filters?.type && filters.type !== 'all') params.set('type', filters.type);
    if (filters?.difficulty) params.set('difficulty', String(filters.difficulty));
    if (filters?.reviewStatus && filters.reviewStatus !== 'all')
      params.set('reviewStatus', filters.reviewStatus);
    if (filters?.publishStatus && filters.publishStatus !== 'all')
      params.set('publishStatus', filters.publishStatus);
    if (filters?.gradeBand && filters.gradeBand !== 'all')
      params.set('gradeBand', filters.gradeBand);
    if (filters?.aiGenerated !== undefined)
      params.set('aiGenerated', String(filters.aiGenerated));
    if (filters?.q?.trim()) params.set('q', filters.q.trim());
    const qs = params.toString();
    return apiRequest<{ questions: QuestionDto[]; accessLevel: string }>(
      `/api/questions${qs ? `?${qs}` : ''}`
    );
  },

  importQtiQuestions: (input: {
    zipBase64: string;
    fileName?: string;
    targetMode: 'skill' | 'unit';
    skillId?: number | null;
    unitId?: number | null;
    distributionMode?: 'single_skill' | 'round_robin_unit';
    difficultyLevel?: number;
    gradeBand?: '1-3' | '4-6' | '7-9' | '10-12';
    dryRun: boolean;
    selectedIndexes?: number[];
  }) =>
    apiRequest<QtiImportResponseDto>('/api/questions/import-qti', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  downloadQtiSampleZip: async (params?: {
    unitTitle?: string;
    skillTitle?: string;
  }): Promise<Blob> => {
    const headers = await getAuthHeaders();
    delete headers['Content-Type'];
    const qs = new URLSearchParams();
    if (params?.unitTitle) qs.set('unitTitle', params.unitTitle);
    if (params?.skillTitle) qs.set('skillTitle', params.skillTitle);
    const query = qs.toString();
    const response = await fetch(`/api/questions/qti-sample${query ? `?${query}` : ''}`, {
      method: 'GET',
      headers,
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.error || 'تعذّر تحميل حزمة QTI v2.1 النموذجية.');
    }
    return response.blob();
  },

  getQuestionDetail: (questionId: number) =>
    apiRequest<{ question: QuestionDto }>(`/api/questions/${questionId}`),

  createQuestion: (input: {
    skillId: number;
    questionText: string;
    questionType: string;
    difficultyLevel: number;
    answerKeyJson: Record<string, unknown>;
    explanation: string;
    rationaleCorrect?: string | null;
    commonWrongReasons: string[];
    expectedErrorType?: string | null;
    hints: string[];
    expectedTimeSec: number;
    gradeBand: string;
    rubricJson?: Record<string, unknown> | null;
    aiGenerated: boolean;
    options: Array<{
      optionKey: string;
      optionText: string;
      isCorrect: boolean;
      distractorErrorType?: string | null;
      feedbackText?: string | null;
      sortOrder?: number;
    }>;
  }) =>
    apiRequest<{ question: QuestionDto }>('/api/questions', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateQuestion: (
    questionId: number,
    input: {
      questionText?: string;
      difficultyLevel?: number;
      answerKeyJson?: Record<string, unknown>;
      explanation?: string;
      rationaleCorrect?: string | null;
      commonWrongReasons?: string[];
      expectedErrorType?: string | null;
      hints?: string[];
      expectedTimeSec?: number;
      gradeBand?: string;
      rubricJson?: Record<string, unknown> | null;
      options?: Array<{
        optionKey: string;
        optionText: string;
        isCorrect: boolean;
        distractorErrorType?: string | null;
        feedbackText?: string | null;
        sortOrder?: number;
      }>;
    }
  ) =>
    apiRequest<{ question: QuestionDto }>(`/api/questions/${questionId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  reviewQuestion: (
    questionId: number,
    input: { reviewStatus?: string; publishStatus?: string }
  ) =>
    apiRequest<{ question: QuestionDto }>(`/api/questions/${questionId}/review`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  testGradeQuestion: (questionId: number, submittedAnswer: Record<string, unknown>) =>
    apiRequest<{ evaluation: GradeEvaluationResult }>(
      `/api/questions/${questionId}/test-grade`,
      {
        method: 'POST',
        body: JSON.stringify({ submittedAnswer }),
      }
    ),

  // Question Bank Depth Engine (25 Questions per Micro-Skill) APIs
  getBankDepthOverview: () =>
    apiRequest<{ overview: BankDepthOverviewDto; accessLevel: string }>(
      '/api/questions/bank-depth/overview'
    ),

  getSkillBankDepthDetail: (skillId: number, batchSize = 6) =>
    apiRequest<{ detail: SkillBankDepthDetailDto; accessLevel: string }>(
      `/api/questions/bank-depth/skills/${skillId}?batchSize=${batchSize}`
    ),

  generateStagedSkillBatch: (skillId: number, batchSize = 6) =>
    apiRequest<GenerateStagedBatchResponseDto>(
      `/api/questions/bank-depth/skills/${skillId}/generate`,
      {
        method: 'POST',
        body: JSON.stringify({ batchSize }),
      }
    ),

  auditSkillQuestionsQa: (skillId: number) =>
    apiRequest<{ audit: SkillQaAuditResponseDto }>(
      `/api/questions/bank-depth/skills/${skillId}/audit`,
      {
        method: 'POST',
      }
    ),

  bulkApproveBankDepthQuestions: (input: {
    approveAll?: boolean;
    unitId?: number;
    skillId?: number;
    batchId?: number;
    questionIds?: number[];
    onlyQaPassed?: boolean;
  }) =>
    apiRequest<BulkApproveQuestionsResponseDto>('/api/questions/bank-depth/approve', {
      method: 'POST',
      body: JSON.stringify({
        approveAll: input.approveAll,
        unitId: input.unitId,
        skillId: input.skillId,
        batchId: input.batchId,
        questionIds: input.questionIds,
        onlyQaPassed: input.onlyQaPassed ?? true,
      }),
    }),

  // Phase 4: Student Adaptive Practice, Error Diagnosis & Verified Mastery APIs
  getPracticeDashboard: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ dashboard: PracticeDashboardDto }>(`/api/practice/dashboard${qs}`);
  },

  startPracticeSession: (input: {
    organizationId?: number | null;
    skillId: number;
    sessionType: SessionType;
    remediationPlanId?: number | null;
  }) =>
    apiRequest<{
      session: PracticeSessionStateDto;
      currentQuestion: StudentSafeQuestionPayload;
      mastery: {
        masteryScore: number;
        confidenceLevel: number;
        attemptsCount: number;
        correctCount: number;
        verificationStatus: MasteryStatus;
      };
    }>('/api/practice/sessions', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        skillId: input.skillId,
        sessionType: input.sessionType,
        remediationPlanId: input.remediationPlanId ?? undefined,
      }),
    }),

  requestPracticeHint: (
    sessionId: number,
    input: { organizationId?: number | null; questionId: number; hintIndex: number }
  ) =>
    apiRequest<{ hintText: string; hintIndex: number; totalHintsCount: number }>(
      `/api/practice/sessions/${sessionId}/hint`,
      {
        method: 'POST',
        body: JSON.stringify({
          organizationId: input.organizationId ?? undefined,
          questionId: input.questionId,
          hintIndex: input.hintIndex,
        }),
      }
    ),

  submitPracticeAnswer: (
    sessionId: number,
    input: {
      organizationId?: number | null;
      questionId: number;
      idempotencyKey: string;
      submittedAnswer: Record<string, unknown>;
      hintsUsedCount: number;
      responseTimeMs?: number;
    }
  ) =>
    apiRequest<PracticeSubmitResultDto>(`/api/practice/sessions/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        questionId: input.questionId,
        idempotencyKey: input.idempotencyKey,
        submittedAnswer: input.submittedAnswer,
        hintsUsedCount: input.hintsUsedCount,
        responseTimeMs: input.responseTimeMs,
      }),
    }),

  completePracticeSession: (sessionId: number, organizationId?: number | null) =>
    apiRequest<{ completed: boolean }>(`/api/practice/sessions/${sessionId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ organizationId: organizationId ?? undefined }),
    }),

  // Phase 5: Teacher Dashboard, Classroom Mastery, Assignments & Remediation APIs
  getTeacherDashboard: (orgId: number, classroomId?: number | null) => {
    const qs = classroomId ? `?classroomId=${classroomId}` : '';
    return apiRequest<{ dashboard: TeacherDashboardDto }>(
      `/api/organizations/${orgId}/teacher/dashboard${qs}`
    );
  },

  getTeacherStudentDetail: (orgId: number, classroomId: number, studentId: number) =>
    apiRequest<{ detail: TeacherStudentDetailDto }>(
      `/api/organizations/${orgId}/teacher/classrooms/${classroomId}/students/${studentId}`
    ),

  listAssignments: (orgId: number, filters?: { classroomId?: number | null; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.classroomId) params.set('classroomId', String(filters.classroomId));
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    const qs = params.toString();
    return apiRequest<{ assignments: AssignmentSummaryDto[] }>(
      `/api/organizations/${orgId}/assignments${qs ? `?${qs}` : ''}`
    );
  },

  createAssignment: (
    orgId: number,
    input: {
      classroomId: number;
      skillId: number;
      title: string;
      instructions?: string | null;
      targetMasteryScore: number;
      dueAt?: string | null;
      status: 'draft' | 'active';
    }
  ) =>
    apiRequest<{ assignment: AssignmentSummaryDto }>(`/api/organizations/${orgId}/assignments`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateAssignment: (
    orgId: number,
    assignmentId: number,
    input: {
      title?: string;
      instructions?: string | null;
      targetMasteryScore?: number;
      dueAt?: string | null;
      status?: 'draft' | 'active' | 'closed';
    }
  ) =>
    apiRequest<{ assignment: AssignmentSummaryDto }>(
      `/api/organizations/${orgId}/assignments/${assignmentId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  getAssignmentDetail: (orgId: number, assignmentId: number) =>
    apiRequest<AssignmentDetailDto>(
      `/api/organizations/${orgId}/assignments/${assignmentId}/submissions`
    ),

  markAssignmentSubmissionReviewed: (
    orgId: number,
    assignmentId: number,
    submissionId: number
  ) =>
    apiRequest<{ reviewed: boolean }>(
      `/api/organizations/${orgId}/assignments/${assignmentId}/submissions/${submissionId}`,
      {
        method: 'PATCH',
      }
    ),

  listRemediationPlans: (
    orgId: number,
    filters?: { classroomId?: number | null; status?: string }
  ) => {
    const params = new URLSearchParams();
    if (filters?.classroomId) params.set('classroomId', String(filters.classroomId));
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    const qs = params.toString();
    return apiRequest<{ plans: TeacherRemediationPlanDto[] }>(
      `/api/organizations/${orgId}/remediation${qs ? `?${qs}` : ''}`
    );
  },

  createRemediationPlan: (
    orgId: number,
    input: {
      studentId: number;
      skillId: number;
      prerequisiteSkillId?: number | null;
      triggerErrorType: string;
      interventionNotes?: string | null;
    }
  ) =>
    apiRequest<{ plan: TeacherRemediationPlanDto }>(`/api/organizations/${orgId}/remediation`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateRemediationPlan: (
    orgId: number,
    planId: number,
    input: {
      status?: 'active' | 'in_progress' | 'completed' | 'dismissed';
      interventionNotes?: string | null;
    }
  ) =>
    apiRequest<{ plan: TeacherRemediationPlanDto }>(
      `/api/organizations/${orgId}/remediation/${planId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  // Phase 6: Guardian Linking, Parent Portal & Executive Reports APIs
  assignStudentGuardian: (orgId: number, studentId: number, guardianUserId: number | null) =>
    apiRequest<{
      link: { studentId: number; guardianUserId: number | null; guardianName: string | null };
    }>(`/api/organizations/${orgId}/students/${studentId}/guardian`, {
      method: 'PATCH',
      body: JSON.stringify({ guardianUserId }),
    }),

  getParentPortalDashboard: (orgId: number) =>
    apiRequest<{ dashboard: ParentPortalDashboardDto }>(
      `/api/organizations/${orgId}/parent/dashboard`
    ),

  getExecutiveReport: (orgId: number, gradeBand: 'all' | '1-3' | '4-6' | '7-9' | '10-12' = 'all') => {
    const qs = gradeBand !== 'all' ? `?gradeBand=${encodeURIComponent(gradeBand)}` : '';
    return apiRequest<{ report: ExecutiveReportDto }>(
      `/api/organizations/${orgId}/reports/executive${qs}`
    );
  },

  getStudentHolisticImpact: (orgId: number, studentId: number) =>
    apiRequest<{ impact: StudentHolisticImpactDto }>(
      `/api/organizations/${orgId}/students/${studentId}/holistic-impact`
    ),

  // Phase 8: Cumulative Educational Tracks & Commercial Subscriptions APIs
  getTracksOverview: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ workspace: TracksWorkspaceDto }>(`/api/tracks/overview${qs}`);
  },

  updateMyPrimaryTrack: (input: {
    organizationId: number;
    primaryTrack: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';
  }) =>
    apiRequest<{ primaryTrack: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar' }>(
      '/api/tracks/my-track',
      {
        method: 'PUT',
        body: JSON.stringify(input),
      }
    ),

  getPlatformCommercialOverview: () =>
    apiRequest<{ overview: PlatformCommercialSummaryDto }>('/api/subscriptions/platform-overview'),

  getOrganizationSubscription: (orgId: number) =>
    apiRequest<{ subscription: OrganizationSubscriptionDetailDto }>(
      `/api/organizations/${orgId}/subscription`
    ),

  updateOrganizationSubscription: (
    orgId: number,
    input: {
      planCode: 'school_pilot' | 'school_standard' | 'school_enterprise';
      status: 'trial' | 'active' | 'past_due' | 'cancelled';
      seatLimitStudents: number;
      seatLimitTeachers: number;
      billingCycle: 'monthly' | 'annual';
      endsAt?: string | null;
    }
  ) =>
    apiRequest<{ subscription: OrganizationSubscriptionDetailDto }>(
      `/api/organizations/${orgId}/subscription`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  // Phase 7: Server-Side Gemini AI Tutor & Educational Assistant APIs
  requestStudentAiExplanation: (input: {
    organizationId?: number | null;
    skillId: number;
    questionId?: number | null;
    sessionType?: SessionType | null;
    feedbackType: 'hint' | 'explanation' | 'rule_simplification';
    errorType?: string | null;
    studentQuestion?: string | null;
  }) =>
    apiRequest<AiStudentExplainResponseDto>('/api/ai/student/explain', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? null,
        skillId: input.skillId,
        questionId: input.questionId ?? null,
        sessionType: input.sessionType ?? null,
        feedbackType: input.feedbackType,
        errorType: input.errorType ?? null,
        studentQuestion: input.studentQuestion ?? null,
      }),
    }),

  generateTeacherClassroomSummary: (input: { organizationId: number; classroomId: number }) =>
    apiRequest<AiTeacherSummaryResponseDto>('/api/ai/teacher/classroom-summary', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  generateAiQuestionDraft: (input: {
    organizationId?: number | null;
    skillId?: number | null;
    unitId?: number | null;
    questionType: 'mcq' | 'true_false' | 'fill_blank' | 'error_spotting';
    difficultyLevel: number;
    gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
    count?: number;
    topicHint?: string | null;
  }) =>
    apiRequest<AiQuestionDraftResponseDto>('/api/ai/questions/generate-draft', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  listAiFeedback: (params?: { organizationId?: number | null; feedbackType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.feedbackType && params.feedbackType !== 'all')
      qs.set('feedbackType', params.feedbackType);
    const str = qs.toString();
    return apiRequest<AiFeedbackListResponseDto>(`/api/ai/feedback${str ? `?${str}` : ''}`);
  },

  rateAiFeedback: (
    feedbackId: number,
    input: {
      organizationId?: number | null;
      qualityRating: number;
      reportedIssue?: string | null;
    }
  ) =>
    apiRequest<{ feedback: AiFeedbackItemDto }>(`/api/ai/feedback/${feedbackId}/rate`, {
      method: 'PATCH',
      body: JSON.stringify({
        organizationId: input.organizationId ?? null,
        qualityRating: input.qualityRating,
        reportedIssue: input.reportedIssue ?? null,
      }),
    }),

  // Dedicated Platform Super Admin Portal & PIN security
  getAdminSecurityStatus: () =>
    apiRequest<AdminSecurityStatusDto>('/api/admin-security/status'),

  setupAdminPin: (pin: string) =>
    apiRequest<{ token: string; expiresAt: string }>('/api/admin-security/setup-pin', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  verifyAdminPin: (pin: string) =>
    apiRequest<{ token: string; expiresAt: string }>('/api/admin-security/verify-pin', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  changeAdminPin: (currentPin: string, newPin: string) =>
    apiRequest<{ token: string; expiresAt: string }>('/api/admin-security/change-pin', {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    }),

  lockAdminSession: () =>
    apiRequest<{ locked: boolean }>('/api/admin-security/lock', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Skill Units & Micro-Skills (e.g., وحدة الفاعل ف-1 إلى ف-8)
  listSkillUnits: (params?: {
    organizationId?: number | null;
    subjectCode?: string;
    trackType?: string;
    includeDrafts?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.subjectCode && params.subjectCode !== 'all') qs.set('subjectCode', params.subjectCode);
    if (params?.trackType && params.trackType !== 'all') qs.set('trackType', params.trackType);
    if (params?.includeDrafts) qs.set('includeDrafts', 'true');
    const str = qs.toString();
    return apiRequest<{ units: SkillUnitDto[] }>(`/api/units${str ? `?${str}` : ''}`);
  },

  createSkillUnit: (input: {
    organizationId?: number | null;
    subjectCode: string;
    unitCode: string;
    title: string;
    subtitle: string;
    description: string;
    trackType: 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';
    grammarTier?: 'foundational' | 'intermediate' | 'advanced' | null;
    minGrade: number;
    maxGrade: number;
    microSkills: Array<{
      microSkillTag: string;
      title: string;
      description: string;
      isUnitMasteryExam?: boolean;
    }>;
  }) =>
    apiRequest<{
      unit: {
        unitId: number;
        unitCode: string;
        createdMicroSkillsCount: number;
        publishStatus: 'draft' | 'published';
      };
    }>('/api/units', {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        organizationId: input.organizationId ?? undefined,
      }),
    }),

  publishSkillUnit: (unitId: number, organizationId?: number | null) =>
    apiRequest<{ unit: { unitId: number; unitCode: string; title: string } }>(
      `/api/units/${unitId}/publish`,
      {
        method: 'PATCH',
        body: JSON.stringify({ organizationId: organizationId ?? undefined }),
      }
    ),

  updateMemberDelegations: (
    orgId: number,
    memberId: number,
    delegatedPermissions: string[]
  ) =>
    apiRequest<{
      delegation: { memberId: number; role: string; delegatedPermissions: string[] };
    }>(`/api/organizations/${orgId}/members/${memberId}/delegations`, {
      method: 'PATCH',
      body: JSON.stringify({ delegatedPermissions }),
    }),

  // ============================================================
  // Competitive Mastery Suite (Diagnostic, Spaced Rep, Certificates, Sentence Lab)
  // ============================================================
  getMasterySuiteOverview: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<MasterySuiteOverviewDto>(`/api/mastery-suite/overview${qs}`);
  },

  startDiagnosticPlacement: (organizationId?: number | null) =>
    apiRequest<DiagnosticStartResponseDto>('/api/mastery-suite/diagnostic/start', {
      method: 'POST',
      body: JSON.stringify({ organizationId: organizationId ?? undefined }),
    }),

  submitDiagnosticPlacement: (
    diagnosticId: number,
    input: {
      organizationId?: number | null;
      elapsedSec: number;
      answers: Array<{ questionId: number; submittedAnswer: Record<string, unknown> }>;
    }
  ) =>
    apiRequest<{ diagnostic: DiagnosticRecordClientDto }>(
      `/api/mastery-suite/diagnostic/${diagnosticId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({
          organizationId: input.organizationId ?? undefined,
          elapsedSec: input.elapsedSec,
          answers: input.answers,
        }),
      }
    ),

  getSchoolDiagnosticSummary: (orgId: number) =>
    apiRequest<{ summary: SchoolDiagnosticSummaryDto }>(
      `/api/mastery-suite/diagnostic/school-summary/${orgId}`
    ),

  startSpacedReviewQuiz: (reviewId: number, organizationId?: number | null) =>
    apiRequest<SpacedReviewQuizDto>(`/api/mastery-suite/spaced-repetition/${reviewId}/start`, {
      method: 'POST',
      body: JSON.stringify({ organizationId: organizationId ?? undefined }),
    }),

  submitSpacedReviewQuiz: (
    reviewId: number,
    input: {
      organizationId?: number | null;
      answers: Array<{ questionId: number; submittedAnswer: Record<string, unknown> }>;
    }
  ) =>
    apiRequest<{
      result: {
        passed: boolean;
        scorePct: number;
        correctCount: number;
        totalCount: number;
        nextStage: number;
        nextIntervalDays: number;
        nextDueAt: string;
        retentionScore: number;
        status: string;
        messageAr: string;
      };
    }>(`/api/mastery-suite/spaced-repetition/${reviewId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        answers: input.answers,
      }),
    }),

  claimUnitCertificate: (unitId: number, organizationId?: number | null) =>
    apiRequest<{ certificate: MasteryCertificateClientDto }>(
      '/api/mastery-suite/certificates/claim',
      {
        method: 'POST',
        body: JSON.stringify({
          unitId,
          organizationId: organizationId ?? undefined,
        }),
      }
    ),

  verifyCertificateByCode: (code: string) =>
    apiRequest<{
      found: boolean;
      certificate?: Omit<MasteryCertificateClientDto, 'id' | 'unitId'>;
    }>(`/api/mastery-suite/certificates/verify/${encodeURIComponent(code.trim())}`),

  submitSentenceLabAttempt: (input: {
    organizationId?: number | null;
    exerciseCode: string;
    mode: 'role_tagging' | 'inflection_marking';
    selectedRolesByIndex?: Record<string, SentenceGrammaticalRole>;
    selectedMark?: InflectionMarkCode;
  }) =>
    apiRequest<SentenceLabSubmitResponseDto>('/api/mastery-suite/sentence-lab/submit', {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        organizationId: input.organizationId ?? undefined,
      }),
    }),

  // ============================================================
  // Pillars 4 & 5: Differentiated Grouping, Exam Blueprints,
  // Weekly Mastery Challenge, and Parent 10-Minute Weekly Digest
  // ============================================================
  getDifferentiatedGroups: (orgId: number, classroomId: number) =>
    apiRequest<DifferentiatedGroupingClientDto>(
      `/api/organizations/${orgId}/teacher/differentiated-groups?classroomId=${classroomId}`
    ),

  dispatchDifferentiatedBatch: (
    orgId: number,
    input: {
      classroomId: number;
      batchTitle: string;
      dueAt?: string | null;
      createAssignments: boolean;
      idempotencyKey?: string;
      groups: Array<{
        groupNameAr: string;
        groupType: InterventionGroupType;
        targetSkillId: number;
        dominantErrorType: string;
        instructionsAr: string;
        targetMasteryScore: number;
        studentIds: number[];
      }>;
    }
  ) =>
    apiRequest<{
      batch: InterventionBatchHistoryClientDto;
      remediationPlansCreated: number;
      assignmentsCreated: number;
      idempotentReplay?: boolean;
    }>(`/api/organizations/${orgId}/teacher/differentiated-groups/dispatch`, {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        idempotencyKey: input.idempotencyKey ?? crypto.randomUUID(),
      }),
    }),

  listExamBlueprints: (orgId: number, classroomId?: number | null) => {
    const qs = classroomId ? `?classroomId=${classroomId}` : '';
    return apiRequest<{
      units: ExamCatalogUnitOptionClientDto[];
      passages: ExamCatalogPassageOptionClientDto[];
      blueprints: ExamBlueprintSummaryClientDto[];
    }>(`/api/organizations/${orgId}/exams/blueprints${qs}`);
  },

  getExamBlueprintDetail: (orgId: number, blueprintId: number) =>
    apiRequest<{ blueprint: ExamBlueprintDetailClientDto }>(
      `/api/organizations/${orgId}/exams/blueprints/${blueprintId}`
    ),

  generateExamBlueprint: (
    orgId: number,
    input: {
      title: string;
      gradeLabel: string;
      classroomId?: number | null;
      unitCodes: string[];
      passageIds?: number[];
      totalQuestions: number;
      marksPerQuestion: number;
      cognitiveDistribution: CognitiveDistributionInput;
    }
  ) =>
    apiRequest<{ blueprint: ExamBlueprintDetailClientDto }>(
      `/api/organizations/${orgId}/exams/blueprints/generate`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  swapExamBlueprintQuestion: (orgId: number, blueprintId: number, replaceQuestionId: number) =>
    apiRequest<{ blueprint: ExamBlueprintDetailClientDto }>(
      `/api/organizations/${orgId}/exams/blueprints/${blueprintId}/swap-question`,
      {
        method: 'POST',
        body: JSON.stringify({ replaceQuestionId }),
      }
    ),

  assignExamBlueprintDigitally: (
    orgId: number,
    blueprintId: number,
    input: { classroomId: number; dueAt?: string | null }
  ) =>
    apiRequest<{ assignmentId: number; blueprint: ExamBlueprintDetailClientDto }>(
      `/api/organizations/${orgId}/exams/blueprints/${blueprintId}/assign`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  getWeeklyMasteryChallenge: (
    orgId: number,
    params?: { scope?: 'school' | 'classroom'; classroomId?: number | null }
  ) => {
    const qs = new URLSearchParams();
    if (params?.scope) qs.set('scope', params.scope);
    if (params?.classroomId) qs.set('classroomId', String(params.classroomId));
    const q = qs.toString();
    return apiRequest<WeeklyChallengeApiClientDto>(
      `/api/organizations/${orgId}/weekly-challenge${q ? `?${q}` : ''}`
    );
  },

  getParentWeeklyDigest: (orgId: number, studentId: number) =>
    apiRequest<ParentWeeklyDigestApiClientDto>(
      `/api/organizations/${orgId}/parent/weekly-digest/${studentId}`
    ),

  // ============================================================
  // Stage 1: Adaptive Diagnostic (DAG Root-Cause) & Listening/Dictation Studio
  // ============================================================
  startAdaptiveDiagnostic: (input: {
    organizationId?: number | null;
    subjectCode?: string | null;
    maxQuestions?: number;
  }) =>
    apiRequest<AdaptiveDiagnosticStartClientDto>('/api/stage1/adaptive-diagnostics/start', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        subjectCode: input.subjectCode ?? undefined,
        maxQuestions: input.maxQuestions ?? 8,
      }),
    }),

  answerAdaptiveDiagnostic: (
    sessionId: number,
    submittedAnswer: Record<string, unknown>,
    organizationId?: number | null
  ) =>
    apiRequest<AdaptiveDiagnosticAnswerClientDto>(
      `/api/stage1/adaptive-diagnostics/${sessionId}/answer`,
      {
        method: 'POST',
        body: JSON.stringify({
          submittedAnswer,
          organizationId: organizationId ?? undefined,
        }),
      }
    ),

  getAdaptiveDiagnosticHistory: (params?: {
    organizationId?: number | null;
    studentId?: number | null;
    studentProfileId?: number | null;
  }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.studentId) qs.set('studentId', String(params.studentId));
    if (params?.studentProfileId) qs.set('studentProfileId', String(params.studentProfileId));
    const q = qs.toString();
    return apiRequest<{ sessions: AdaptiveDiagnosticHistoryItemClientDto[] }>(
      `/api/stage1/adaptive-diagnostics/history${q ? `?${q}` : ''}`
    );
  },

  listAudioLabItems: (params?: {
    organizationId?: number | null;
    mode?: 'all' | 'dictation' | 'listening';
  }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.mode) qs.set('mode', params.mode);
    const q = qs.toString();
    return apiRequest<{ items: AudioLabItemClientDto[]; canManageAudio: boolean }>(
      `/api/stage1/audio-lab/items${q ? `?${q}` : ''}`
    );
  },

  getAudioLabItemAudio: (
    itemId: number,
    params?: { organizationId?: number | null; refreshTts?: boolean }
  ) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.refreshTts) qs.set('refreshTts', '1');
    const q = qs.toString();
    return apiRequest<{
      source: 'teacher_recording' | 'tts_cached' | 'tts_generated';
      mimeType: string;
      base64Data: string;
      fileName: string;
    }>(`/api/stage1/audio-lab/items/${itemId}/audio${q ? `?${q}` : ''}`);
  },

  submitAudioLabAttempt: (
    itemId: number,
    input: {
      organizationId?: number | null;
      submittedText?: string;
      submittedAnswers?: Record<string, string>;
      listenCount?: number;
    }
  ) =>
    apiRequest<AudioLabSubmitResultClientDto>(`/api/stage1/audio-lab/items/${itemId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        submittedText: input.submittedText,
        submittedAnswers: input.submittedAnswers,
        listenCount: input.listenCount ?? 1,
      }),
    }),

  createAudioLabItem: (input: {
    organizationId?: number | null;
    mode: 'dictation' | 'listening';
    title: string;
    difficultyLevel: 1 | 2 | 3;
    gradeBand: string;
    targetSkillCode: string;
    vocalizedText: string;
    maxReplays: number;
    focusRuleAr: string;
    comprehensionQuestions?: Array<{
      id: string;
      prompt: string;
      options: Array<{ key: string; text: string }>;
      correctKey: string;
      explanation: string;
    }>;
  }) =>
    apiRequest<{ item: { id: number; itemCode: string } }>('/api/stage1/audio-lab/items', {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        organizationId: input.organizationId ?? undefined,
      }),
    }),

  uploadAudioLabCustomRecording: (
    itemId: number,
    input: {
      organizationId?: number | null;
      mimeType: string;
      base64Data: string;
      fileName: string;
    }
  ) =>
    apiRequest<{ itemId: number; mimeType: string; fileName: string; byteSize: number }>(
      `/api/stage1/audio-lab/items/${itemId}/custom-audio`,
      {
        method: 'POST',
        body: JSON.stringify({
          organizationId: input.organizationId ?? undefined,
          mimeType: input.mimeType,
          base64Data: input.base64Data,
          fileName: input.fileName,
        }),
      }
    ),

  clearAudioLabCustomRecording: (itemId: number, organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ cleared: boolean }>(
      `/api/stage1/audio-lab/items/${itemId}/custom-audio${qs}`,
      { method: 'DELETE' }
    );
  },

  // ============================================================
  // Stage 2: Arabic Writing Studio (5-Criterion Rubric + Teacher Approval)
  //          & Interactive Reading Lab (Progressive Tashkeel + Evidence Highlight)
  // ============================================================
  listWritingPrompts: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ prompts: WritingPromptClientDto[]; canManagePrompts: boolean }>(
      `/api/stage2/writing/prompts${qs}`
    );
  },

  createWritingPrompt: (input: {
    organizationId?: number | null;
    title: string;
    genre: 'informative' | 'persuasive' | 'descriptive' | 'narrative' | 'functional';
    genreLabelAr: string;
    gradeBand: string;
    difficultyLevel: number;
    targetSkillCode: string;
    instructions: string;
    scaffold: Array<{ slotTitleAr: string; hintAr: string; starterAr: string }>;
    minWords: number;
    maxWords: number;
  }) =>
    apiRequest<{ prompt: { id: number; promptCode: string; title: string } }>(
      '/api/stage2/writing/prompts',
      {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          organizationId: input.organizationId ?? undefined,
        }),
      }
    ),

  submitWritingDraft: (input: {
    organizationId?: number | null;
    promptId: number;
    draftText: string;
  }) =>
    apiRequest<{ submission: WritingSubmissionClientDto }>('/api/stage2/writing/submissions', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? undefined,
        promptId: input.promptId,
        draftText: input.draftText,
      }),
    }),

  retryWritingAiRubric: (submissionId: number, organizationId?: number | null) =>
    apiRequest<{
      submissionId: number;
      aiRubric: WritingRubricEvaluationClientDto;
      aiPreliminaryScore: number;
    }>(`/api/stage2/writing/submissions/${submissionId}/retry-ai`, {
      method: 'POST',
      body: JSON.stringify({ organizationId: organizationId ?? undefined }),
    }),

  listMyWritingSubmissions: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ submissions: WritingSubmissionClientDto[] }>(
      `/api/stage2/writing/submissions/mine${qs}`
    );
  },

  listWritingReviewQueue: (
    organizationId: number,
    status: 'all' | 'pending_teacher_review' | 'approved' | 'needs_revision' = 'all'
  ) =>
    apiRequest<{ submissions: TeacherWritingReviewItemClientDto[] }>(
      `/api/stage2/writing/submissions/review-queue?organizationId=${organizationId}&status=${status}`
    ),

  reviewWritingSubmission: (
    submissionId: number,
    input: {
      organizationId: number;
      criteriaScores: Record<string, number>;
      teacherFeedbackAr: string;
      decision: 'approved' | 'needs_revision';
    }
  ) =>
    apiRequest<{
      review: {
        submissionId: number;
        status: 'approved' | 'needs_revision';
        teacherRubricScores: Record<string, number>;
        finalApprovedScore: number;
        bandAr: string;
        teacherFeedbackAr: string;
        reviewedAt: string;
      };
    }>(`/api/stage2/writing/submissions/${submissionId}/review`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  listReadingPassages: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ passages: ReadingPassageClientDto[]; canManagePassages: boolean }>(
      `/api/stage2/reading/passages${qs}`
    );
  },

  submitReadingAttempt: (
    passageId: number,
    input: {
      organizationId?: number | null;
      tashkeelMode: 'full' | 'partial' | 'none';
      readingSeconds: number;
      submittedMcqAnswers: Record<string, string>;
      submittedEvidenceByQuestion: Record<string, string[]>;
    }
  ) =>
    apiRequest<ReadingAttemptResultClientDto>(
      `/api/stage2/reading/passages/${passageId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          organizationId: input.organizationId ?? undefined,
        }),
      }
    ),

  // Stage 3: Arabic Morphology & Root Explorer Lab + Early Warning Radar
  listMorphologyExercises: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<MorphologyCatalogResponseDto>(`/api/stage3/morphology/exercises${qs}`);
  },

  submitMorphologyAttempt: (
    exerciseId: string,
    input: {
      organizationId?: number | null;
      submittedRoot: string;
      submittedPattern: string;
      submittedExtraLetters: string[];
    }
  ) =>
    apiRequest<MorphologySubmitResponseDto>(
      `/api/stage3/morphology/exercises/${encodeURIComponent(exerciseId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          organizationId: input.organizationId ?? undefined,
        }),
      }
    ),

  listEarlyWarningAlerts: (input: {
    organizationId: number;
    classroomId?: number | null;
    status?: 'all' | 'open' | 'acknowledged' | 'resolved';
  }) => {
    const params = new URLSearchParams({
      organizationId: String(input.organizationId),
      status: input.status ?? 'open',
    });
    if (input.classroomId) {
      params.set('classroomId', String(input.classroomId));
    }
    return apiRequest<EarlyWarningRadarResponseDto>(
      `/api/stage3/early-warnings?${params.toString()}`
    );
  },

  updateEarlyWarningAlert: (
    alertId: number,
    input: {
      organizationId: number;
      status: 'open' | 'acknowledged' | 'resolved';
      resolutionNoteAr?: string;
    }
  ) =>
    apiRequest<{
      alert: {
        id: number;
        status: 'open' | 'acknowledged' | 'resolved';
        resolutionNoteAr: string | null;
        resolvedAt: string | null;
      };
    }>(`/api/stage3/early-warnings/${alertId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  // ============================================================
  // Masar Adaptive Growth Assessment & Secure Proctoring
  // ============================================================
  listMasarSuperAdminOrgs: () =>
    apiRequest<{ organizations: MasarSuperAdminOrgRowDto[] }>(
      '/api/masar/super-admin/organizations'
    ),

  setMasarPlatformEnabled: (orgId: number, enabled: boolean) =>
    apiRequest<{ config: MasarOrgConfigDto }>(
      `/api/masar/super-admin/organizations/${orgId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      }
    ),

  getMasarOrgConfig: (orgId: number) =>
    apiRequest<{ config: MasarOrgConfigDto }>(`/api/organizations/${orgId}/masar/config`),

  updateMasarSchoolConfig: (
    orgId: number,
    input: {
      schoolEnabled?: boolean;
      defaultQuestionCount?: number;
      defaultTestMode?: MasarTestMode;
      violationWarningLimit?: number;
      requireCamera?: boolean;
      snapshotIntervalSec?: number;
      requireFullscreen?: boolean;
      snapshotRetentionDays?: number;
    }
  ) =>
    apiRequest<{ config: MasarOrgConfigDto }>(`/api/organizations/${orgId}/masar/config`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  getMasarSnapshotRetention: (orgId: number) =>
    apiRequest<{ summary: MasarSnapshotRetentionSummaryDto }>(
      `/api/organizations/${orgId}/masar/snapshots/retention`
    ),

  purgeExpiredMasarSnapshots: (orgId: number) =>
    apiRequest<{
      deletedCount: number;
      retentionDays: number;
      summary: MasarSnapshotRetentionSummaryDto;
    }>(`/api/organizations/${orgId}/masar/snapshots/purge-expired`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  listMasarWindows: (orgId: number) =>
    apiRequest<{ windows: MasarWindowDto[] }>(`/api/organizations/${orgId}/masar/windows`),

  upsertMasarWindow: (
    orgId: number,
    input: {
      academicYear: string;
      term: MasarTerm;
      titleAr?: string;
      status: MasarWindowStatus;
    }
  ) =>
    apiRequest<{ window: MasarWindowDto }>(`/api/organizations/${orgId}/masar/windows`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  listMasarSessions: (orgId: number) =>
    apiRequest<{ sessions: MasarProctorSessionDto[] }>(
      `/api/organizations/${orgId}/masar/sessions`
    ),

  createMasarSession: (
    orgId: number,
    input: {
      windowId: number;
      classroomId: number;
      titleAr?: string;
      testMode?: MasarTestMode;
      targetQuestionCount?: number;
      customPasscode?: string;
    }
  ) =>
    apiRequest<{ session: MasarProctorSessionDto }>(
      `/api/organizations/${orgId}/masar/sessions`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  updateMasarSessionPasscode: (
    orgId: number,
    sessionId: number,
    input: { customPasscode?: string; rotateRandom?: boolean }
  ) =>
    apiRequest<{ session: MasarProctorSessionDto }>(
      `/api/organizations/${orgId}/masar/sessions/${sessionId}/passcode`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  updateMasarSessionStatus: (
    orgId: number,
    sessionId: number,
    status: MasarSessionStatus
  ) =>
    apiRequest<{ session: MasarProctorSessionDto }>(
      `/api/organizations/${orgId}/masar/sessions/${sessionId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),

  getMasarLiveSession: (orgId: number, sessionId: number) =>
    apiRequest<MasarLiveSessionDetailDto>(
      `/api/organizations/${orgId}/masar/sessions/${sessionId}/live`
    ),

  /**
   * Opens an authenticated Server-Sent Events (SSE) stream using Authorization: Bearer
   * headers (never exposing tokens in URL query strings). Automatically reconnects with backoff.
   */
  subscribeMasarLiveRadarStream: (
    orgId: number,
    sessionId: number,
    callbacks: {
      onEvent: (event: MasarLiveRadarEventDto) => void;
      onStatusChange?: (status: 'connecting' | 'connected' | 'reconnecting') => void;
    }
  ): (() => void) => {
    let closed = false;
    let activeController: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;

    const connect = async () => {
      if (closed) return;
      callbacks.onStatusChange?.(retryAttempt === 0 ? 'connecting' : 'reconnecting');

      try {
        const headers = await getAuthHeaders();
        if (closed) return;

        activeController = new AbortController();
        const response = await fetch(
          `/api/organizations/${orgId}/masar/sessions/${sessionId}/stream`,
          {
            method: 'GET',
            headers: {
              Authorization: headers.Authorization,
              Accept: 'text/event-stream',
            },
            signal: activeController.signal,
          }
        );

        if (!response.ok || !response.body) {
          throw new Error(`SSE HTTP ${response.status}`);
        }

        retryAttempt = 0;
        callbacks.onStatusChange?.('connected');

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const rawChunk = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            sepIdx = buffer.indexOf('\n\n');

            const dataLines = rawChunk
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim());
            if (dataLines.length > 0) {
              try {
                const parsed = JSON.parse(dataLines.join('\n')) as MasarLiveRadarEventDto;
                callbacks.onEvent(parsed);
              } catch {
                // Ignore malformed keep-alive fragments
              }
            }
          }
        }
      } catch {
        // Disconnect or abort triggers clean backoff reconnect unless closed
      }

      if (!closed) {
        callbacks.onStatusChange?.('reconnecting');
        const delayMs = Math.min(15_000, 1500 * Math.pow(1.6, retryAttempt));
        retryAttempt += 1;
        retryTimer = setTimeout(() => {
          void connect();
        }, delayMs);
      }
    };

    void connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (activeController) activeController.abort();
    };
  },

  listMasarAttemptSnapshots: (orgId: number, attemptId: number) =>
    apiRequest<{ snapshots: MasarSnapshotDto[] }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/snapshots`
    ),

  decideMasarAttempt: (
    orgId: number,
    attemptId: number,
    input: { action: 'resume' | 'terminate'; noteAr?: string }
  ) =>
    apiRequest<{ attemptId: number; status: MasarAttemptStatus }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/decision`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  getMasarStudentWorkspace: (orgId: number, preview = false) =>
    apiRequest<{
      sessions: MasarProctorSessionDto[];
      myAttemptsBySession: Record<
        number,
        { attemptId: number; status: MasarAttemptStatus; finalScaleScore: number | null }
      >;
      history: MasarAttemptSummaryDto[];
    }>(`/api/organizations/${orgId}/masar/student/sessions${preview ? '?preview=1' : ''}`),

  joinMasarSession: (
    orgId: number,
    sessionId: number,
    input: { passcode: string; previewMode?: boolean }
  ) =>
    apiRequest<MasarStudentJoinResponseDto>(
      `/api/organizations/${orgId}/masar/sessions/${sessionId}/join`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  completeMasarPreflight: (
    orgId: number,
    attemptId: number,
    input: {
      cameraVerified: boolean;
      fullscreenActive: boolean;
      consentAccepted: boolean;
      entrySnapshotDataUrl?: string;
      brightnessScore?: number;
    }
  ) =>
    apiRequest<MasarStudentJoinResponseDto>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/preflight`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  submitMasarAnswer: (
    orgId: number,
    attemptId: number,
    input: {
      attemptItemId: number;
      submittedAnswer: Record<string, unknown>;
      responseTimeMs: number;
    }
  ) =>
    apiRequest<{
      completed: boolean;
      attempt: MasarAttemptSummaryDto;
      nextQuestion: MasarServedQuestionDto | null;
    }>(`/api/organizations/${orgId}/masar/attempts/${attemptId}/answer`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  consumeMasarItemAudioPlay: (orgId: number, attemptId: number, attemptItemId: number) =>
    apiRequest<{ audio: MasarQuestionAudioMetaDto }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/items/${attemptItemId}/audio-play`,
      {
        method: 'POST',
      }
    ),

  reportMasarIntegrityEvent: (
    orgId: number,
    attemptId: number,
    input: {
      eventType: Exclude<
        MasarIntegrityEventType,
        'rapid_guessing_alert' | 'auto_suspended' | 'teacher_resumed' | 'teacher_terminated'
      >;
      detailAr?: string;
      snapshotDataUrl?: string;
      brightnessScore?: number;
    }
  ) =>
    apiRequest<{
      violationCount: number;
      warningsRemaining: number;
      suspended: boolean;
      suspendedReasonAr: string | null;
      attemptStatus: MasarAttemptStatus;
    }>(`/api/organizations/${orgId}/masar/attempts/${attemptId}/integrity`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  sendMasarHeartbeat: (
    orgId: number,
    attemptId: number,
    input: {
      cameraActive: boolean;
      fullscreenActive: boolean;
      snapshotDataUrl?: string;
      triggerType?: 'entry' | 'periodic' | 'violation';
      brightnessScore?: number;
      isDarkFrame?: boolean;
    }
  ) =>
    apiRequest<{
      status: MasarAttemptStatus;
      suspendedReasonAr: string | null;
      violationCount: number;
      currentQuestion: MasarServedQuestionDto | null;
    }>(`/api/organizations/${orgId}/masar/attempts/${attemptId}/heartbeat`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getMasarAnalytics: (
    orgId: number,
    params?: { classroomId?: number | null; windowId?: number | null }
  ) => {
    const qs = new URLSearchParams();
    if (params?.classroomId) qs.set('classroomId', String(params.classroomId));
    if (params?.windowId) qs.set('windowId', String(params.windowId));
    const q = qs.toString();
    return apiRequest<{ analytics: MasarAnalyticsDto }>(
      `/api/organizations/${orgId}/masar/analytics${q ? `?${q}` : ''}`
    );
  },

  // Phase 2: Cross-School Benchmarking, Empirical IRT Recalibration, Parent & A4 Reports
  getMasarCrossSchoolBenchmarks: (term: MasarTerm | 'all' = 'all') =>
    apiRequest<{ benchmarks: MasarCrossSchoolBenchmarkDto }>(
      `/api/masar/super-admin/benchmarks?term=${encodeURIComponent(term)}`
    ),

  getMasarCalibrationOverview: (params?: {
    status?: MasarCalibrationStatus | 'all';
    domain?: MasarDomainCode | 'all';
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.domain) qs.set('domain', params.domain);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return apiRequest<{ overview: MasarCalibrationOverviewDto }>(
      `/api/masar/super-admin/calibrations${q ? `?${q}` : ''}`
    );
  },

  recalibrateMasarItemBank: () =>
    apiRequest<{
      result: {
        processedQuestions: number;
        newlyCalibratedCount: number;
        preliminaryCount: number;
        flaggedDriftCount: number;
        flaggedLowDiscCount: number;
        totalValidResponses: number;
        avgAbsDriftPoints: number;
        executedAt: string;
      };
    }>('/api/masar/super-admin/calibrations/recalibrate', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getMasarSchoolPlatformComparison: (orgId: number, term: MasarTerm | 'all' = 'all') =>
    apiRequest<{ comparison: MasarOrgPlatformComparisonDto | null }>(
      `/api/organizations/${orgId}/masar/benchmark-comparison?term=${encodeURIComponent(term)}`
    ),

  getMasarParentReports: (orgId: number) =>
    apiRequest<{
      organizationName: string;
      schoolCode: string;
      city: string | null;
      children: MasarParentChildReportDto[];
    }>(`/api/organizations/${orgId}/masar/parent/reports`),

  getMasarPrintableStudentReport: (orgId: number, attemptId: number) =>
    apiRequest<{ report: MasarPrintableStudentReportDto }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/printable-report`
    ),

  // Stage A: Re-Test Governance & Soft Invalidation
  getMasarRetestGovernance: (orgId: number) =>
    apiRequest<{
      overview: MasarRetestGovernanceOverviewDto;
      canAuthorizeRetest: boolean;
    }>(`/api/organizations/${orgId}/masar/retest-governance`),

  requestMasarAttemptRetest: (orgId: number, attemptId: number, noteAr: string) =>
    apiRequest<{ attemptId: number; retestRequestedAt: string }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/request-retest`,
      {
        method: 'POST',
        body: JSON.stringify({ noteAr }),
      }
    ),

  invalidateMasarAttemptAndAuthorizeRetest: (
    orgId: number,
    attemptId: number,
    input: {
      category: MasarInvalidationCategory;
      reasonAr?: string;
      reopenSessionIfClosed?: boolean;
    }
  ) =>
    apiRequest<{
      attemptId: number;
      sessionId: number;
      nextAttemptNumber: number;
      sessionReopened: boolean;
    }>(`/api/organizations/${orgId}/masar/attempts/${attemptId}/invalidate-retest`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Stage B: Auto-Prescription Differentiated Groups & Growth Goal Commitment Cards
  getMasarPrescriptionGroups: (
    orgId: number,
    params: { classroomId: number; windowId?: number | null }
  ) => {
    const qs = new URLSearchParams({ classroomId: String(params.classroomId) });
    if (params.windowId) qs.set('windowId', String(params.windowId));
    return apiRequest<{ plan: MasarClassroomPrescriptionPlanDto }>(
      `/api/organizations/${orgId}/masar/prescription-groups?${qs.toString()}`
    );
  },

  dispatchMasarPrescriptionGroups: (
    orgId: number,
    input: {
      classroomId: number;
      dueAt?: string | null;
      createRemediationPlans: boolean;
      idempotencyKey?: string;
      groups: Array<{
        tier: MasarPrescriptionTier;
        skillId: number;
        studentUserIds: number[];
        targetMasteryScore: number;
        title?: string;
        instructions?: string;
        includeRemediation?: boolean;
      }>;
    }
  ) =>
    apiRequest<{
      result: {
        assignmentsCreated: number;
        submissionsCreated: number;
        remediationPlansCreated: number;
        idempotentReplay?: boolean;
        dispatchedGroups: Array<{
          tier: MasarPrescriptionTier;
          assignmentId: number;
          title: string;
          skillTitle: string;
          studentsCount: number;
          remediationCreatedCount: number;
        }>;
      };
    }>(`/api/organizations/${orgId}/masar/prescription-groups/dispatch`, {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        idempotencyKey: input.idempotencyKey ?? crypto.randomUUID(),
      }),
    }),

  getMasarStudentGoal: (orgId: number, attemptId: number) =>
    apiRequest<{ goal: MasarStudentGoalDto }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/goal`
    ),

  saveMasarStudentGoal: (
    orgId: number,
    attemptId: number,
    input: {
      chosenTargetScore?: number;
      studentCommitmentNoteAr?: string | null;
      confirmStudentCommitment?: boolean;
      parentCommitmentNoteAr?: string | null;
      confirmParentCommitment?: boolean;
      teacherGuidanceNoteAr?: string | null;
    }
  ) =>
    apiRequest<{ goal: MasarStudentGoalDto }>(
      `/api/organizations/${orgId}/masar/attempts/${attemptId}/goal`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      }
    ),

  // Stage D: Extended Reading Passages Library & Admin Editor (PIRLS / PISA)
  listMasarReadingPassages: (
    orgId: number,
    params?: {
      gradeBand?: MasarStageKey | 'all';
      frameworkTag?: MasarPassageFrameworkTag | 'all';
    }
  ) => {
    const qs = new URLSearchParams();
    if (params?.gradeBand && params.gradeBand !== 'all') qs.set('gradeBand', params.gradeBand);
    if (params?.frameworkTag && params.frameworkTag !== 'all') {
      qs.set('frameworkTag', params.frameworkTag);
    }
    const q = qs.toString();
    return apiRequest<{
      passages: MasarReadingPassageAdminDto[];
      canCreateGlobal: boolean;
    }>(`/api/organizations/${orgId}/masar/passages${q ? `?${q}` : ''}`);
  },

  createMasarReadingPassage: (
    orgId: number,
    input: {
      titleAr: string;
      gradeBand: MasarStageKey;
      frameworkTag: MasarPassageFrameworkTag;
      genreAr: string;
      passageTextAr: string;
      calibratedScale: number;
      isPublished: boolean;
      isGlobalLibrary?: boolean;
      questions: Array<{
        cognitiveLevel: MasarPassageCognitiveLevel;
        calibratedScale: number;
        questionText: string;
        options: Array<{ optionKey: string; optionText: string }>;
        correctOptionKey: string;
        explanationAr?: string;
      }>;
    }
  ) =>
    apiRequest<{ passage: MasarReadingPassageAdminDto }>(
      `/api/organizations/${orgId}/masar/passages`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  updateMasarReadingPassage: (
    orgId: number,
    passageId: number,
    input: {
      titleAr: string;
      gradeBand: MasarStageKey;
      frameworkTag: MasarPassageFrameworkTag;
      genreAr: string;
      passageTextAr: string;
      calibratedScale: number;
      isPublished: boolean;
      questions: Array<{
        questionId?: number;
        cognitiveLevel: MasarPassageCognitiveLevel;
        calibratedScale: number;
        questionText: string;
        options: Array<{ optionKey: string; optionText: string }>;
        correctOptionKey: string;
        explanationAr?: string;
      }>;
    }
  ) =>
    apiRequest<{ passage: MasarReadingPassageAdminDto }>(
      `/api/organizations/${orgId}/masar/passages/${passageId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),

  cloneMasarReadingPassage: (orgId: number, passageId: number) =>
    apiRequest<{ passage: MasarReadingPassageAdminDto }>(
      `/api/organizations/${orgId}/masar/passages/${passageId}/clone`,
      {
        method: 'POST',
      }
    ),

  deleteMasarReadingPassage: (orgId: number, passageId: number) =>
    apiRequest<{ mode: 'deleted' | 'archived'; messageAr: string }>(
      `/api/organizations/${orgId}/masar/passages/${passageId}`,
      {
        method: 'DELETE',
      }
    ),

  // ============================================================
  // Bundle 3: Oral Reading Fluency (ORF / WCPM), Writing Portfolio,
  //           and Actionable 10-Min Home Micro-Activities for Parents
  // ============================================================
  getOralFluencyCatalog: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{
      passages: OralFluencyPassageDef[];
      attempts: OralFluencyAttemptDto[];
      bestWcpm: number | null;
      latestWcpm: number | null;
      wcpmGrowthDelta: number | null;
      recommendedGradeBand: OralFluencyGradeBand;
    }>(`/api/bundle3/oral-fluency/catalog${qs}`);
  },

  submitOralFluencyAttempt: (input: {
    organizationId?: number | null;
    passageCode: string;
    durationSeconds: number;
    audioBase64: string;
    audioMimeType: string;
  }) =>
    apiRequest<{ attempt: OralFluencyAttemptDto }>('/api/bundle3/oral-fluency/submit', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: input.organizationId ?? null,
        passageCode: input.passageCode,
        durationSeconds: input.durationSeconds,
        audioBase64: input.audioBase64,
        audioMimeType: input.audioMimeType,
      }),
    }),

  getOralFluencyOrgOverview: (organizationId: number) =>
    apiRequest<{
      overview: {
        totalAttempts: number;
        averageWcpm: number;
        averageAccuracyPct: number;
        onOrAboveBenchmarkPct: number;
        recentAttempts: OralFluencyStudentOverviewRowDto[];
      };
    }>(`/api/bundle3/oral-fluency/org-overview?organizationId=${organizationId}`),

  getWritingPortfolio: (params?: {
    organizationId?: number | null;
    studentUserId?: number | null;
  }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set('organizationId', String(params.organizationId));
    if (params?.studentUserId) qs.set('studentUserId', String(params.studentUserId));
    const q = qs.toString();
    return apiRequest<{ portfolio: LongitudinalWritingPortfolioDto }>(
      `/api/bundle3/writing-portfolio${q ? `?${q}` : ''}`
    );
  },

  getParentHomeActivities: (organizationId: number, studentId: number) =>
    apiRequest<{ workspace: ParentHomeActivitiesWorkspaceDto }>(
      `/api/bundle3/parent/home-activities?organizationId=${organizationId}&studentId=${studentId}`
    ),

  checkinParentHomeActivity: (input: {
    organizationId: number;
    studentId: number;
    activityKey: string;
    activityTitleAr: string;
    targetSkillTitleAr: string;
    completed: boolean;
    engagementRating?: ParentActivityEngagementRating | null;
    parentNoteAr?: string | null;
  }) =>
    apiRequest<{ workspace: ParentHomeActivitiesWorkspaceDto }>(
      '/api/bundle3/parent/home-activities/checkin',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),
};

export interface DiagnosticSkillResultClientDto {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  microSkillTag: string | null;
  unitId: number | null;
  unitTitle: string | null;
  attempted: number;
  correct: number;
  accuracyPct: number;
  band: 'strength' | 'developing' | 'gap';
}

export interface DiagnosticGapMapClientDto {
  overallScore: number;
  totalQuestions: number;
  correctCount: number;
  strengths: DiagnosticSkillResultClientDto[];
  developing: DiagnosticSkillResultClientDto[];
  gaps: DiagnosticSkillResultClientDto[];
  skillBreakdown: DiagnosticSkillResultClientDto[];
  recommendedSkillIds: number[];
  recommendedPathTitles: string[];
  summaryAr: string;
}

export interface DiagnosticRecordClientDto {
  id: number;
  status: string;
  durationLimitSec: number;
  elapsedSec: number;
  totalQuestions: number;
  correctCount: number;
  overallScore: number;
  gapMap: DiagnosticGapMapClientDto | null;
  startedAt: string;
  completedAt: string | null;
}

export interface DiagnosticStartResponseDto {
  diagnosticId: number;
  durationLimitSec: number;
  startedAt: string;
  questions: Array<
    StudentSafeQuestionPayload & {
      skillCode: string;
      skillTitle: string;
      microSkillTag: string | null;
      unitTitle: string | null;
    }
  >;
}

export interface SchoolDiagnosticSummaryDto {
  organizationId: number;
  totalStudentsInOrg: number;
  assessedStudentsCount: number;
  completionRatePct: number;
  averageScore: number;
  topSchoolGaps: Array<{
    skillId: number;
    skillTitle: string;
    microSkillTag: string | null;
    studentsWithGap: number;
    avgAccuracyPct: number;
  }>;
  recentAssessments: Array<{
    studentName: string;
    overallScore: number;
    gapsCount: number;
    strengthsCount: number;
    completedAt: string;
  }>;
}

export interface SpacedReviewItemClientDto {
  id: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  microSkillTag: string | null;
  unitTitle: string | null;
  intervalStage: number;
  intervalDays: number;
  dueAt: string;
  lastReviewedAt: string | null;
  retentionScore: number;
  consecutivePasses: number;
  status: string;
  dueState: 'due_now' | 'due_soon' | 'scheduled' | 'mastered_long_term';
  daysRemaining: number;
}

export interface SpacedReviewQuizDto {
  reviewId: number;
  skillId: number;
  skillTitle: string;
  intervalStage: number;
  intervalDays: number;
  questions: StudentSafeQuestionPayload[];
}

export interface MasteryCertificateClientDto {
  id: number;
  certificateCode: string;
  unitId: number;
  recipientName: string;
  organizationName: string;
  unitTitle: string;
  masteryScore: number;
  verifiedSkillsCount: number;
  totalSkillsCount: number;
  issuedAt: string;
  isValid: boolean;
}

export interface UnitCertificateProgressClientDto {
  unitId: number;
  unitCode: string;
  unitTitle: string;
  verifiedCount: number;
  totalCount: number;
  examVerified: boolean;
  isEligible: boolean;
  certificate: MasteryCertificateClientDto | null;
}

export interface SentenceLabSafeExerciseClientDto {
  code: string;
  unitCode: string;
  unitTitleAr: string;
  labCategory: SentenceLabCategory;
  relevantRoles: SentenceGrammaticalRole[];
  microSkillTag: string;
  titleAr: string;
  difficulty: 'أساسي' | 'متوسط' | 'تحدٍّ';
  promptRoleAr: string;
  promptInflectionAr: string;
  sentenceDisplay: string;
  tokens: Array<{ index: number; text: string }>;
  inflectionTarget: {
    tokenIndex: number;
    wordUnmarked: string;
  };
  roleTaggingSolved: boolean;
  inflectionSolved: boolean;
  bestRoleScore: number;
  bestInflectionScore: number;
}

export type SentenceLabSubmitResponseDto =
  | {
      mode: 'role_tagging';
      evaluation: {
        exerciseCode: string;
        isCorrect: boolean;
        scoreAwarded: number;
        correctTokens: number;
        requiredTokens: number;
        tokenResults: Array<{
          index: number;
          text: string;
          expectedRole: SentenceGrammaticalRole;
          selectedRole: SentenceGrammaticalRole | null;
          matched: boolean;
        }>;
        ruleSummaryAr: string;
      };
    }
  | {
      mode: 'inflection_marking';
      evaluation: {
        exerciseCode: string;
        isCorrect: boolean;
        scoreAwarded: number;
        selectedMark: InflectionMarkCode;
        correctMark: InflectionMarkCode;
        wordMarked: string;
        grammaticalCaseAr: string;
        explanationAr: string;
      };
    };

export interface MasterySuiteOverviewDto {
  organizationId: number;
  studentId: number;
  diagnostics: DiagnosticRecordClientDto[];
  spacedRepetition: {
    dueNowCount: number;
    dueSoonCount: number;
    scheduledCount: number;
    masteredLongTermCount: number;
    reviews: SpacedReviewItemClientDto[];
  };
  certificates: MasteryCertificateClientDto[];
  unitCertificates: UnitCertificateProgressClientDto[];
  sentenceLab: {
    totalExercises: number;
    roleSolvedCount: number;
    inflectionSolvedCount: number;
    rolePalette: Array<{
      role: SentenceGrammaticalRole;
      labelAr: string;
      shortAr: string;
      hintAr: string;
    }>;
    inflectionMarks: Array<{
      code: InflectionMarkCode;
      category: SentenceLabCategory;
      labelAr: string;
      symbol: string;
      usageAr: string;
    }>;
    exercises: SentenceLabSafeExerciseClientDto[];
  };
}

// ============================================================
// Pillars 4 & 5 Client DTOs
// ============================================================

export interface InterventionBatchHistoryClientDto {
  id: number;
  classroomId: number;
  batchTitle: string;
  groupsCount: number;
  remediationPlansCreated: number;
  assignmentsCreated: number;
  createdAt: string;
  groupsSummary: Array<{
    groupNameAr: string;
    groupType: string;
    targetSkillTitle: string;
    studentCount: number;
  }>;
}

export interface DifferentiatedGroupingClientDto {
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  totalStudents: number;
  groups: SuggestedInterventionGroup[];
  recentBatches: InterventionBatchHistoryClientDto[];
}

export interface ExamCatalogUnitOptionClientDto {
  unitCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
  sortOrder: number;
  questionsCount: number;
}

export interface ExamBlueprintQuestionClientDto {
  id: number;
  orderIndex: number;
  unitCode: string;
  unitTitle: string;
  subjectCode: string;
  skillId: number;
  skillTitle: string;
  microSkillTag: string | null;
  cognitiveLevel: string;
  cognitiveBucket: 'recall_comprehension' | 'application' | 'analysis';
  difficultyLevel: number;
  questionType: string;
  questionText: string;
  options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
  }>;
  correctAnswerDisplayAr: string;
  explanation: string;
  marks: number;
}

export interface ExamCatalogPassageOptionClientDto {
  id: number;
  titleAr: string;
  stageKey: string;
  frameworkTag: string;
  genreAr: string;
  wordCount: number;
  questionsCount: number;
}

export interface ExamBlueprintPassageClientDto {
  id: number;
  titleAr: string;
  stageKey: string;
  frameworkTag: string;
  genreAr: string;
  passageTextAr: string;
  wordCount: number;
  questionIds: number[];
}

export interface ExamBlueprintSummaryClientDto {
  id: number;
  title: string;
  gradeLabel: string;
  classroomId: number | null;
  totalQuestions: number;
  totalMarks: number;
  unitCodes: string[];
  passageIds?: number[];
  cognitiveDistribution: CognitiveDistributionInput;
  assignedAssignmentId: number | null;
  createdAt: string;
}

export interface ExamBlueprintDetailClientDto extends ExamBlueprintSummaryClientDto {
  organizationName: string;
  blueprintRows: BlueprintUnitRow[];
  passages?: ExamBlueprintPassageClientDto[];
  questions: ExamBlueprintQuestionClientDto[];
}

export interface WeeklyChallengeApiClientDto {
  organizationId: number;
  organizationName: string;
  scope: 'school' | 'classroom';
  classroomId: number | null;
  classroomName: string | null;
  weekLabelAr: string;
  challenge: WeeklyChallengeResult;
}

export interface ParentWeeklyDigestApiClientDto {
  studentId: number;
  studentName: string;
  gradeLevel: number;
  organizationName: string;
  digest: ParentWeeklyDigestDto;
}

export interface AdaptiveDiagnosticSkillRefDto {
  id: number;
  skillCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
}

export interface AdaptiveDiagnosticStartClientDto {
  sessionId: number;
  status: 'in_progress' | 'completed';
  subjectCodeFilter: string | null;
  maxQuestions: number;
  stepNumber: number;
  currentSkill: AdaptiveDiagnosticSkillRefDto;
  probeReason: 'initial' | 'escalate' | 'root_cause_backtrack' | 'breadth';
  depth: number;
  question: StudentSafeQuestionPayload;
}

export interface AdaptiveDiagnosticAnswerClientDto {
  completed: boolean;
  lastEvaluation: {
    isCorrect: boolean;
    feedbackAr: string;
    explanation: string;
    skillTitle: string;
    probeReason: 'initial' | 'escalate' | 'root_cause_backtrack' | 'breadth';
  };
  nextStep?: {
    stepNumber: number;
    maxQuestions: number;
    probeReason: 'initial' | 'escalate' | 'root_cause_backtrack' | 'breadth';
    depth: number;
    currentSkill: AdaptiveDiagnosticSkillRefDto;
    question: StudentSafeQuestionPayload;
  };
  report?: import('../shared/adaptiveDiagnostic.ts').AdaptiveDiagnosticReportDto;
}

export interface AdaptiveDiagnosticHistoryItemClientDto {
  id: number;
  subjectCodeFilter: string | null;
  overallAccuracyPercent: number;
  rootGapsCount: number;
  completedAt: string;
  report: import('../shared/adaptiveDiagnostic.ts').AdaptiveDiagnosticReportDto | null;
}

export interface AudioLabItemClientDto {
  id: number;
  itemCode: string;
  mode: 'dictation' | 'listening';
  title: string;
  difficultyLevel: number;
  gradeBand: string;
  targetSkillCode: string;
  targetSkillId: number | null;
  targetSkillTitle: string;
  vocalizedTextPreview: string | null;
  maxReplays: number;
  focusRuleAr: string;
  comprehensionQuestions: Array<{
    id: string;
    prompt: string;
    options: Array<{ key: string; text: string }>;
  }>;
  audioSource: 'teacher_recording' | 'tts_cached' | 'tts_on_demand';
  customAudioFileName: string | null;
  bestAccuracy: number | null;
  attemptsCount: number;
}

export type AudioLabSubmitResultClientDto =
  | {
      mode: 'dictation';
      accuracyPercent: number;
      matchedWordsCount: number;
      totalExpectedWords: number;
      vocalizedText: string;
      focusRuleAr: string;
      encouragingFeedbackAr: string;
      tokens: import('../shared/arabicDictation.ts').DictationTokenDiff[];
      errorSummary: Array<
        import('../shared/arabicDictation.ts').DictationErrorSummaryItem & {
          recommendedSkillId: number | null;
          recommendedSkillTitle: string;
        }
      >;
    }
  | {
      mode: 'listening';
      accuracyPercent: number;
      correctCount: number;
      totalQuestions: number;
      vocalizedText: string;
      focusRuleAr: string;
      questionResults: Array<{
        id: string;
        prompt: string;
        selectedKey: string;
        correctKey: string;
        isCorrect: boolean;
        explanation: string;
      }>;
      recommendedSkillId: number | null;
      recommendedSkillTitle: string;
    };

// ============================================================
// Stage 2 Client DTOs: Writing Studio & Interactive Reading Lab
// ============================================================

export interface WritingRubricEvaluationClientDto {
  criteria: Array<{
    key:
      | 'ideas_relevance'
      | 'organization_cohesion'
      | 'grammar_accuracy'
      | 'spelling_punctuation'
      | 'vocabulary_style';
    score: number;
    maxScore: number;
    commentAr: string;
  }>;
  totalScore: number;
  overallSummaryAr: string;
  strengthsAr: string[];
  improvementTipsAr: string[];
  nextSkillRecommendationAr: string;
}

export interface WritingLocalMetricsClientDto {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  uniqueWordCount: number;
  lexicalDiversityPercent: number;
  connectorsCount: number;
  connectorGroups: Array<{ categoryAr: string; found: string[] }>;
  punctuationMarksCount: number;
  hasTerminalPunctuation: boolean;
  hasCommas: boolean;
  wordCountStatus: 'too_short' | 'on_target' | 'above_target';
  orthographicFlags: Array<{
    foundToken: string;
    suggestionAr: string;
    ruleAr: string;
  }>;
  readinessNotesAr: string[];
}

export interface WritingPromptClientDto {
  id: number;
  promptCode: string;
  title: string;
  genre: 'informative' | 'persuasive' | 'descriptive' | 'narrative' | 'functional';
  genreLabelAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  instructions: string;
  scaffold: Array<{ slotTitleAr: string; hintAr: string; starterAr: string }>;
  minWords: number;
  maxWords: number;
  isCustomOrgPrompt: boolean;
  latestSubmission: {
    id: number;
    status: 'pending_teacher_review' | 'approved' | 'needs_revision';
    aiPreliminaryScore: number | null;
    finalApprovedScore: number | null;
    createdAt: string;
  } | null;
}

export interface WritingSubmissionClientDto {
  id: number;
  promptId: number;
  promptTitle: string;
  genreLabelAr?: string;
  targetSkillCode: string;
  draftText: string;
  wordCount: number;
  localMetrics: WritingLocalMetricsClientDto;
  aiRubric: WritingRubricEvaluationClientDto | null;
  aiPreliminaryScore: number | null;
  aiStatus: 'completed' | 'unavailable';
  aiErrorAr: string | null;
  status: 'pending_teacher_review' | 'approved' | 'needs_revision';
  teacherRubricScores: Record<string, number> | null;
  finalApprovedScore: number | null;
  teacherFeedbackAr: string | null;
  reviewerName?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface TeacherWritingReviewItemClientDto extends WritingSubmissionClientDto {
  studentId: number;
  studentName: string;
  studentEmail: string;
}

export interface ReadingPassageClientDto {
  id: number;
  passageCode: string;
  title: string;
  categoryAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  wordCount: number;
  sentences: Array<{ id: string; vocalizedText: string }>;
  glossary: Array<{
    term: string;
    meaningAr: string;
    rootAr?: string;
    exampleAr?: string;
  }>;
  questions: Array<{
    id: string;
    kind: 'literal' | 'inferential' | 'evidence_highlight';
    prompt: string;
    options?: Array<{ key: string; text: string }>;
  }>;
  bestAccuracy: number | null;
  attemptsCount: number;
  lastWpm: number | null;
}

export interface ReadingAttemptResultClientDto {
  attemptId: number;
  passageId: number;
  tashkeelMode: 'full' | 'partial' | 'none';
  evaluation: {
    accuracyPercent: number;
    correctCount: number;
    totalQuestions: number;
    readingWpm: number;
    questionResults: Array<{
      questionId: string;
      kind: 'literal' | 'inferential' | 'evidence_highlight';
      prompt: string;
      isCorrect: boolean;
      submittedAnswer: string | string[];
      expectedAnswer: string | string[];
      explanation: string;
    }>;
  };
  recommendedSkillId: number | null;
  recommendedSkillTitle: string;
}

// ============================================================
// Stage 3 Client DTOs: Arabic Morphology Lab & Early Warning Radar
// ============================================================

export interface RootDerivativeNodeClientDto {
  word: string;
  patternAr: string;
  roleAr: string;
  meaningAr: string;
}

export interface MorphologyExerciseClientDto {
  id: string;
  vocalizedWord: string;
  plainWord: string;
  patternOptions: string[];
  derivationTypeAr: string;
  meaningAr: string;
  exampleSentenceAr: string;
  difficultyLevel: 1 | 2 | 3;
  targetSkillCode: string;
  bestScore: number | null;
  attemptsCount: number;
  solved: boolean;
  unlockedRootDisplay: string | null;
  unlockedPattern: string | null;
  unlockedRootFamily: RootDerivativeNodeClientDto[] | null;
}

export interface MorphologyRootFamilyClientDto {
  rootKey: string;
  rootDisplay: string;
  derivatives: RootDerivativeNodeClientDto[];
  solvedWordsCount: number;
  totalWordsCount: number;
}

export interface MorphologyCatalogResponseDto {
  exercises: MorphologyExerciseClientDto[];
  rootFamilies: MorphologyRootFamilyClientDto[];
  summary: {
    totalExercises: number;
    solvedCount: number;
    attemptedCount: number;
    averageBestScore: number;
  };
}

export interface MorphologySubmitResponseDto {
  attemptId: number;
  exerciseId: string;
  vocalizedWord: string;
  derivationTypeAr: string;
  meaningAr: string;
  exampleSentenceAr: string;
  evaluation: {
    scorePercent: number;
    isRootCorrect: boolean;
    isPatternCorrect: boolean;
    isExtraLettersCorrect: boolean;
    expectedRootDisplay: string;
    expectedPattern: string;
    expectedExtraLetters: string[];
    feedbackItemsAr: Array<{
      dimensionAr: string;
      isCorrect: boolean;
      messageAr: string;
    }>;
    morphologicalBreakdown: Array<{
      letter: string;
      isRootLetter: boolean;
      scaleSlotAr: 'ف' | 'ع' | 'ل' | 'زائد';
    }>;
  };
  rootFamily: RootDerivativeNodeClientDto[];
  recommendedSkillId: number | null;
  recommendedSkillTitle: string;
}

export interface EarlyWarningAlertClientDto {
  id: number;
  alertKey: string;
  alertType:
    | 'repeated_error_pattern'
    | 'inactivity_drop'
    | 'mastery_low_foundation'
    | 'slow_response_struggle';
  severity: 'critical' | 'high' | 'medium';
  status: 'open' | 'acknowledged' | 'resolved';
  classroomId: number | null;
  classroomName: string;
  studentProfileId: number;
  studentUserId: number;
  studentName: string;
  gradeLevel: number;
  titleAr: string;
  evidenceSummaryAr: string;
  recommendedActionAr: string;
  recommendedSkillId: number | null;
  recommendedSkillTitle: string | null;
  metrics: Record<string, number | string>;
  resolutionNoteAr: string | null;
  resolvedAt: string | null;
  lastDetectedAt: string;
}

export interface EarlyWarningRadarResponseDto {
  alerts: EarlyWarningAlertClientDto[];
  summary: {
    openCount: number;
    acknowledgedCount: number;
    resolvedCount: number;
    criticalOpenCount: number;
    highOpenCount: number;
    mediumOpenCount: number;
  };
  scannedStudentsCount: number;
}





