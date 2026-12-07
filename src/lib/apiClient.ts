import { auth } from './firebase.ts';
import type { OrgRole, UserRole } from '../shared/rbac.ts';
import type {
  AuditLogDto,
  ClassroomDto,
  MeResponseDto,
  OnboardingProgressDto,
  OrgMemberDto,
  OrganizationOverviewDto,
  OrganizationSummaryDto,
  SkillDetailDto,
  SkillMasteryCriteria,
  SkillSummaryDto,
  SkillsDomainSummaryDto,
  SubjectDto,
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

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const response = await fetch(path, {
    ...init,
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'حدث خطأ غير متوقع أثناء الاتصال بالخادم.');
  }
  return payload as T;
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
};
