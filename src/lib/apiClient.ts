import { auth } from './firebase.ts';
import type { GradeEvaluationResult } from '../shared/grading.ts';
import type {
  MasteryStatus,
  SessionType,
  StudentSafeQuestionPayload,
} from '../shared/mastery.ts';
import type { OrgRole, UserRole } from '../shared/rbac.ts';
import type {
  AssignmentDetailDto,
  AssignmentSummaryDto,
  AuditLogDto,
  ClassroomDto,
  ExecutiveReportDto,
  MeResponseDto,
  OnboardingProgressDto,
  OrgMemberDto,
  OrganizationOverviewDto,
  OrganizationSummaryDto,
  ParentPortalDashboardDto,
  PracticeDashboardDto,
  PracticeSessionStateDto,
  PracticeSubmitResultDto,
  QuestionDto,
  QuestionsSummaryDto,
  SkillDetailDto,
  SkillMasteryCriteria,
  SkillSummaryDto,
  SkillsDomainSummaryDto,
  SubjectDto,
  TeacherDashboardDto,
  TeacherRemediationPlanDto,
  TeacherStudentDetailDto,
} from '../shared/types.ts';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('لم يتم تسجيل الدخول.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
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

  getSubjects: () => apiRequest<{ subjects: SubjectDto[] }>('/api/subjects'),

  listOrganizations: () =>
    apiRequest<{ organizations: OrganizationSummaryDto[] }>('/api/organizations'),

  createOrganization: (input: {
    name: string;
    city?: string;
    stageSummary?: string;
    planCode?: 'school_pilot' | 'school_standard' | 'school_enterprise';
    seatLimitStudents?: number;
    seatLimitTeachers?: number;
  }) =>
    apiRequest<{ organization: OrganizationSummaryDto }>('/api/organizations', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getOrganizationOverview: (orgId: number) =>
    apiRequest<OrganizationOverviewDto>(`/api/organizations/${orgId}/overview`),

  updateOrganization: (
    orgId: number,
    input: { name?: string; city?: string | null; stageSummary?: string | null; status?: string }
  ) =>
    apiRequest<{ organization: OrganizationSummaryDto }>(`/api/organizations/${orgId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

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

  // Phase 4: Student Adaptive Practice, Error Diagnosis & Verified Mastery APIs
  getPracticeDashboard: (organizationId?: number | null) => {
    const qs = organizationId ? `?organizationId=${organizationId}` : '';
    return apiRequest<{ dashboard: PracticeDashboardDto }>(`/api/practice/dashboard${qs}`);
  },

  startPracticeSession: (input: {
    organizationId?: number | null;
    skillId: number;
    sessionType: SessionType;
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
};
