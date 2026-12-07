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
