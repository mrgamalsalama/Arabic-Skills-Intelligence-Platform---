import { and, desc, eq, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  enrollments,
  organizationMembers,
  organizations,
  students,
  subscriptions,
  teachers,
  userOnboardingProgress,
  users,
} from '../db/schema.ts';
import {
  getGrantablePermissionsForTarget,
  sanitizeDelegatedPermissions,
  type OrgRole,
  type Permission,
  type UserRole,
} from '../shared/rbac.ts';
import { canAddSeatForRole } from '../shared/commercialTracks.ts';
import {
  computeExtendedEndDate,
  matchesOrganizationDeleteConfirmation,
} from '../shared/organizationManagement.ts';
import type {
  ClassroomDto,
  MembershipDto,
  OrgMemberDto,
  OrganizationOverviewDto,
  OrganizationSummaryDto,
} from '../shared/types.ts';

function slugifyOrgName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'school'}-${suffix}`;
}

function generateSchoolCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `SCH-${num}`;
}

export async function getOrganizationStatusById(
  organizationId: number
): Promise<{ id: number; status: string } | null> {
  const rows = await withDbRetry(() =>
    db
      .select({ id: organizations.id, status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1)
  );
  return rows[0] ?? null;
}

export async function listAllOrganizations(): Promise<OrganizationSummaryDto[]> {
  try {
    const [rows, memberCounts, classroomCounts] = await withDbRetry(() =>
      Promise.all([
        db
          .select({
            org: organizations,
            sub: subscriptions,
          })
          .from(organizations)
          .leftJoin(subscriptions, eq(subscriptions.organizationId, organizations.id))
          .orderBy(desc(organizations.createdAt)),
        db
          .select({
            organizationId: organizationMembers.organizationId,
            role: organizationMembers.role,
            count: sql<number>`count(*)::int`,
          })
          .from(organizationMembers)
          .groupBy(organizationMembers.organizationId, organizationMembers.role),
        db
          .select({
            organizationId: classrooms.organizationId,
            count: sql<number>`count(*)::int`,
          })
          .from(classrooms)
          .groupBy(classrooms.organizationId),
      ])
    );

    const studentsByOrg = new Map<number, number>();
    const teachersByOrg = new Map<number, number>();
    const totalMembersByOrg = new Map<number, number>();
    for (const row of memberCounts) {
      totalMembersByOrg.set(
        row.organizationId,
        (totalMembersByOrg.get(row.organizationId) ?? 0) + row.count
      );
      if (row.role === 'student') {
        studentsByOrg.set(row.organizationId, row.count);
      } else if (row.role === 'teacher') {
        teachersByOrg.set(row.organizationId, row.count);
      }
    }
    const classroomsByOrg = new Map(classroomCounts.map((c) => [c.organizationId, c.count]));

    return rows.map(({ org, sub }) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      schoolCode: org.schoolCode,
      city: org.city,
      stageSummary: org.stageSummary,
      status: org.status,
      planCode: sub?.planCode ?? 'school_pilot',
      subscriptionStatus: sub?.status ?? 'active',
      billingCycle: sub?.billingCycle ?? 'annual',
      startsAt: sub?.startsAt ? sub.startsAt.toISOString() : null,
      endsAt: sub?.endsAt ? sub.endsAt.toISOString() : null,
      seatLimitStudents: sub?.seatLimitStudents ?? 250,
      seatLimitTeachers: sub?.seatLimitTeachers ?? 25,
      studentsCount: studentsByOrg.get(org.id) ?? 0,
      teachersCount: teachersByOrg.get(org.id) ?? 0,
      membersCount: totalMembersByOrg.get(org.id) ?? 0,
      classroomsCount: classroomsByOrg.get(org.id) ?? 0,
      createdAt: org.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list organizations:', error);
    throw new Error('تعذّر تحميل قائمة المؤسسات.', { cause: error });
  }
}

export async function listUserMemberships(userId: number): Promise<MembershipDto[]> {
  try {
    const rows = await withDbRetry(() =>
      db
        .select({
          member: organizationMembers,
          org: organizations,
          sub: subscriptions,
        })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .leftJoin(subscriptions, eq(subscriptions.organizationId, organizations.id))
        .where(eq(organizationMembers.userId, userId))
        .orderBy(desc(organizationMembers.createdAt))
    );

    return rows.map(({ member, org, sub }) => ({
      memberId: member.id,
      organizationId: org.id,
      organizationName: org.name,
      organizationSlug: org.slug,
      schoolCode: org.schoolCode,
      role: member.role as OrgRole,
      status: member.status,
      planCode: sub?.planCode ?? 'school_pilot',
      delegatedPermissions: sanitizeDelegatedPermissions(
        member.role as OrgRole,
        member.delegatedPermissionsJson ?? []
      ),
    }));
  } catch (error) {
    console.error('Failed to list user memberships:', error);
    throw new Error('تعذّر تحميل عضويات المستخدم.', { cause: error });
  }
}

export async function getUserOrgMembership(userId: number, organizationId: number) {
  try {
    const rows = await withDbRetry(() =>
      db
        .select()
        .from(organizationMembers)
        .where(
          and(
            eq(organizationMembers.userId, userId),
            eq(organizationMembers.organizationId, organizationId),
            eq(organizationMembers.status, 'active')
          )
        )
        .limit(1)
    );
    return rows[0] ?? null;
  } catch (error) {
    console.error('Failed to fetch org membership:', error);
    throw new Error('تعذّر التحقق من صلاحيات المؤسسة.', { cause: error });
  }
}

export async function createOrganizationWithAdmin(params: {
  name: string;
  city?: string | null;
  stageSummary?: string | null;
  status?: 'active' | 'trial' | 'suspended';
  planCode?: string;
  billingCycle?: 'monthly' | 'annual';
  seatLimitStudents?: number;
  seatLimitTeachers?: number;
  durationDays?: number | null;
  endsAt?: string | null;
  adminEmail?: string | null;
  adminFullName?: string | null;
  creatorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<OrganizationSummaryDto> {
  try {
    return await db.transaction(async (tx) => {
      const slug = slugifyOrgName(params.name);
      const schoolCode = generateSchoolCode();
      const orgStatus = params.status ?? 'active';
      const now = new Date();

      let computedEndsAt: Date | null = null;
      if (params.endsAt) {
        const parsed = new Date(params.endsAt);
        if (!Number.isNaN(parsed.getTime())) computedEndsAt = parsed;
      } else if (params.durationDays && params.durationDays > 0) {
        computedEndsAt = computeExtendedEndDate(null, params.durationDays, now);
      }

      const [org] = await tx
        .insert(organizations)
        .values({
          name: params.name.trim(),
          slug,
          schoolCode,
          city: params.city?.trim() || null,
          stageSummary: params.stageSummary?.trim() || '1-12',
          status: orgStatus,
        })
        .returning();

      const [sub] = await tx
        .insert(subscriptions)
        .values({
          organizationId: org.id,
          planCode: params.planCode || 'school_pilot',
          status: orgStatus === 'trial' ? 'trial' : 'active',
          seatLimitStudents: params.seatLimitStudents ?? 250,
          seatLimitTeachers: params.seatLimitTeachers ?? 25,
          billingCycle: params.billingCycle ?? 'annual',
          startsAt: now,
          endsAt: computedEndsAt,
        })
        .returning();

      await tx.insert(organizationMembers).values({
        organizationId: org.id,
        userId: params.creatorUserId,
        role: 'organization_admin',
        status: 'active',
        invitedByUserId: params.creatorUserId,
      });

      let membersCount = 1;

      // Optional: Invite designated School Principal/Admin in the same transaction
      const invitedAdminEmail = params.adminEmail?.trim().toLowerCase();
      if (invitedAdminEmail) {
        let [adminUser] = await tx
          .select()
          .from(users)
          .where(eq(users.email, invitedAdminEmail))
          .limit(1);

        if (!adminUser) {
          const [createdUser] = await tx
            .insert(users)
            .values({
              uid: `pending:${invitedAdminEmail}`,
              email: invitedAdminEmail,
              fullName:
                params.adminFullName?.trim() || invitedAdminEmail.split('@')[0] || 'مدير المدرسة',
              platformRole: 'standard',
              status: 'invited',
            })
            .returning();
          adminUser = createdUser;
        }

        if (adminUser.id !== params.creatorUserId) {
          await tx
            .insert(organizationMembers)
            .values({
              organizationId: org.id,
              userId: adminUser.id,
              role: 'organization_admin',
              status: adminUser.status === 'active' ? 'active' : 'invited',
              invitedByUserId: params.creatorUserId,
            })
            .onConflictDoNothing();
          membersCount += 1;
        }
      }

      await tx.insert(auditLogs).values({
        organizationId: org.id,
        actorUserId: params.creatorUserId,
        actorRole: params.actorRole,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: String(org.id),
        metadataJson: {
          name: org.name,
          schoolCode: org.schoolCode,
          planCode: sub.planCode,
          endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
          invitedAdminEmail: invitedAdminEmail ?? null,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        schoolCode: org.schoolCode,
        city: org.city,
        stageSummary: org.stageSummary,
        status: org.status,
        planCode: sub.planCode,
        subscriptionStatus: sub.status,
        billingCycle: sub.billingCycle,
        startsAt: sub.startsAt.toISOString(),
        endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
        seatLimitStudents: sub.seatLimitStudents,
        seatLimitTeachers: sub.seatLimitTeachers,
        studentsCount: 0,
        teachersCount: 0,
        membersCount,
        classroomsCount: 0,
        createdAt: org.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to create organization:', error);
    throw new Error('تعذّر إنشاء المؤسسة التعليمية.', { cause: error });
  }
}

export async function updateOrganizationSettings(params: {
  organizationId: number;
  name?: string;
  city?: string | null;
  stageSummary?: string | null;
  status?: 'active' | 'trial' | 'suspended';
  // Platform Super Admin commercial & duration controls
  planCode?: 'school_pilot' | 'school_standard' | 'school_enterprise';
  subscriptionStatus?: 'trial' | 'active' | 'past_due' | 'cancelled';
  billingCycle?: 'monthly' | 'annual';
  seatLimitStudents?: number;
  seatLimitTeachers?: number;
  startsAt?: string | null;
  endsAt?: string | null;
  extendDays?: number;
  isPlatformSuperAdmin?: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<OrganizationSummaryDto> {
  try {
    return await db.transaction(async (tx) => {
      const updates: Partial<typeof organizations.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (params.name !== undefined) updates.name = params.name.trim();
      if (params.city !== undefined) updates.city = params.city?.trim() || null;
      if (params.stageSummary !== undefined) {
        updates.stageSummary = params.stageSummary?.trim() || '1-12';
      }
      if (params.status !== undefined && params.isPlatformSuperAdmin) {
        updates.status = params.status;
      }

      const [updated] = await tx
        .update(organizations)
        .set(updates)
        .where(eq(organizations.id, params.organizationId))
        .returning();

      if (!updated) {
        throw new Error('المؤسسة غير موجودة.');
      }

      let [sub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, params.organizationId))
        .limit(1);

      const hasSubMutation =
        params.isPlatformSuperAdmin &&
        (params.planCode !== undefined ||
          params.subscriptionStatus !== undefined ||
          params.billingCycle !== undefined ||
          params.seatLimitStudents !== undefined ||
          params.seatLimitTeachers !== undefined ||
          params.startsAt !== undefined ||
          params.endsAt !== undefined ||
          (params.extendDays !== undefined && params.extendDays > 0));

      if (hasSubMutation) {
        if (!sub) {
          const [createdSub] = await tx
            .insert(subscriptions)
            .values({
              organizationId: params.organizationId,
              planCode: params.planCode ?? 'school_pilot',
              status: params.subscriptionStatus ?? 'active',
              billingCycle: params.billingCycle ?? 'annual',
              seatLimitStudents: params.seatLimitStudents ?? 250,
              seatLimitTeachers: params.seatLimitTeachers ?? 25,
            })
            .returning();
          sub = createdSub;
        }

        const subUpdates: Partial<typeof subscriptions.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (params.planCode !== undefined) subUpdates.planCode = params.planCode;
        if (params.subscriptionStatus !== undefined) subUpdates.status = params.subscriptionStatus;
        if (params.billingCycle !== undefined) subUpdates.billingCycle = params.billingCycle;
        if (params.seatLimitStudents !== undefined) {
          subUpdates.seatLimitStudents = params.seatLimitStudents;
        }
        if (params.seatLimitTeachers !== undefined) {
          subUpdates.seatLimitTeachers = params.seatLimitTeachers;
        }
        if (params.startsAt !== undefined && params.startsAt) {
          const parsedStart = new Date(params.startsAt);
          if (!Number.isNaN(parsedStart.getTime())) subUpdates.startsAt = parsedStart;
        }
        if (params.extendDays !== undefined && params.extendDays > 0) {
          subUpdates.endsAt = computeExtendedEndDate(sub.endsAt, params.extendDays);
        } else if (params.endsAt !== undefined) {
          if (params.endsAt === null || params.endsAt === '') {
            subUpdates.endsAt = null;
          } else {
            const parsedEnd = new Date(params.endsAt);
            if (!Number.isNaN(parsedEnd.getTime())) subUpdates.endsAt = parsedEnd;
          }
        }

        const [updatedSub] = await tx
          .update(subscriptions)
          .set(subUpdates)
          .where(eq(subscriptions.id, sub.id))
          .returning();
        sub = updatedSub;
      }

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'organization.updated',
        resourceType: 'organization',
        resourceId: String(params.organizationId),
        metadataJson: {
          name: updated.name,
          city: updated.city,
          stageSummary: updated.stageSummary,
          status: updated.status,
          planCode: sub?.planCode ?? null,
          endsAt: sub?.endsAt ? sub.endsAt.toISOString() : null,
          extendDays: params.extendDays ?? null,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        schoolCode: updated.schoolCode,
        city: updated.city,
        stageSummary: updated.stageSummary,
        status: updated.status,
        planCode: sub?.planCode ?? 'school_pilot',
        subscriptionStatus: sub?.status ?? 'active',
        billingCycle: sub?.billingCycle ?? 'annual',
        startsAt: sub?.startsAt ? sub.startsAt.toISOString() : null,
        endsAt: sub?.endsAt ? sub.endsAt.toISOString() : null,
        seatLimitStudents: sub?.seatLimitStudents ?? 250,
        seatLimitTeachers: sub?.seatLimitTeachers ?? 25,
        createdAt: updated.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to update organization:', error);
    throw new Error('تعذّر تحديث إعدادات المؤسسة.', { cause: error });
  }
}

export async function deleteOrganizationAsPlatformAdmin(params: {
  organizationId: number;
  confirmText: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{ deletedId: number; name: string; schoolCode: string }> {
  try {
    return await db.transaction(async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.organizationId))
        .limit(1);

      if (!org) {
        throw new Error('ORG_NOT_FOUND:المؤسسة المطلوب حذفها غير موجودة.');
      }

      if (
        !matchesOrganizationDeleteConfirmation(params.confirmText, {
          schoolCode: org.schoolCode,
          name: org.name,
        })
      ) {
        throw new Error(
          `CONFIRM_MISMATCH:نص التأكيد لا يطابق رمز المدرسة (${org.schoolCode}) أو اسمها.`
        );
      }

      const [memberCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(organizationMembers)
        .where(eq(organizationMembers.organizationId, org.id));

      const [classroomCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(classrooms)
        .where(eq(classrooms.organizationId, org.id));

      // Preserve an immutable platform-level audit record before cascading delete
      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'organization.deleted',
        resourceType: 'organization',
        resourceId: String(org.id),
        metadataJson: {
          deletedOrgId: org.id,
          name: org.name,
          schoolCode: org.schoolCode,
          city: org.city,
          membersCount: memberCountRow?.count ?? 0,
          classroomsCount: classroomCountRow?.count ?? 0,
        },
        ipAddress: params.ipAddress ?? null,
      });

      await tx.delete(organizations).where(eq(organizations.id, org.id));

      return {
        deletedId: org.id,
        name: org.name,
        schoolCode: org.schoolCode,
      };
    });
  } catch (error) {
    console.error('Failed to delete organization:', error);
    if (
      error instanceof Error &&
      (error.message.startsWith('ORG_NOT_FOUND:') || error.message.startsWith('CONFIRM_MISMATCH:'))
    ) {
      throw error;
    }
    throw new Error('تعذّر حذف المؤسسة من قاعدة البيانات.', { cause: error });
  }
}

export async function getOrganizationOverview(
  organizationId: number
): Promise<OrganizationOverviewDto | null> {
  try {
    const orgRows = await db
      .select({ org: organizations, sub: subscriptions })
      .from(organizations)
      .leftJoin(subscriptions, eq(subscriptions.organizationId, organizations.id))
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (!orgRows[0]) return null;

    const { org, sub } = orgRows[0];

    const roleCounts = await db
      .select({
        role: organizationMembers.role,
        count: sql<number>`count(*)::int`,
      })
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, organizationId))
      .groupBy(organizationMembers.role);

    const [classroomCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(classrooms)
      .where(eq(classrooms.organizationId, organizationId));

    const [enrollmentCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(eq(enrollments.organizationId, organizationId));

    const [onboardingCompleted] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(userOnboardingProgress)
      .where(
        and(
          eq(userOnboardingProgress.organizationId, organizationId),
          eq(userOnboardingProgress.onboardingCompleted, true)
        )
      );

    const logs = await db
      .select({
        log: auditLogs,
        actorName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(eq(auditLogs.organizationId, organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(10);

    const countByRole = new Map(roleCounts.map((r) => [r.role, r.count]));
    const totalMembers = roleCounts.reduce((acc, r) => acc + r.count, 0);

    return {
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        schoolCode: org.schoolCode,
        city: org.city,
        stageSummary: org.stageSummary,
        status: org.status,
        planCode: sub?.planCode ?? 'school_pilot',
        seatLimitStudents: sub?.seatLimitStudents ?? 250,
        seatLimitTeachers: sub?.seatLimitTeachers ?? 25,
        createdAt: org.createdAt.toISOString(),
      },
      counts: {
        totalMembers,
        admins: countByRole.get('organization_admin') ?? 0,
        supervisors: countByRole.get('academic_supervisor') ?? 0,
        teachers: countByRole.get('teacher') ?? 0,
        students: countByRole.get('student') ?? 0,
        parents: countByRole.get('parent') ?? 0,
        classrooms: classroomCount?.count ?? 0,
        enrollments: enrollmentCount?.count ?? 0,
        onboardingCompletedCount: onboardingCompleted?.count ?? 0,
      },
      recentAuditLogs: logs.map(({ log, actorName }) => ({
        id: log.id,
        organizationId: log.organizationId,
        actorUserId: log.actorUserId,
        actorName: actorName ?? 'النظام',
        actorRole: log.actorRole,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        metadataJson: log.metadataJson ?? {},
        createdAt: log.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('Failed to get organization overview:', error);
    throw new Error('تعذّر تحميل نظرة عامة على المؤسسة.', { cause: error });
  }
}

export async function listOrganizationMembers(organizationId: number): Promise<OrgMemberDto[]> {
  try {
    const rows = await withDbRetry(() =>
      db
        .select({
          member: organizationMembers,
          user: users,
          student: students,
          teacher: teachers,
        })
        .from(organizationMembers)
        .innerJoin(users, eq(organizationMembers.userId, users.id))
        .leftJoin(
          students,
          and(
            eq(students.userId, users.id),
            eq(students.organizationId, organizationId)
          )
        )
        .leftJoin(
          teachers,
          and(
            eq(teachers.userId, users.id),
            eq(teachers.organizationId, organizationId)
          )
        )
        .where(eq(organizationMembers.organizationId, organizationId))
        .orderBy(desc(organizationMembers.createdAt))
    );

    const userNameById = new Map(rows.map((r) => [r.user.id, r.user.fullName]));

    return rows.map(({ member, user, student, teacher }) => ({
      memberId: member.id,
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      role: member.role as OrgRole,
      status: member.status,
      joinedAt: member.joinedAt.toISOString(),
      gradeLevel: student?.gradeLevel ?? null,
      studentId: student?.id ?? null,
      guardianUserId: student?.guardianUserId ?? null,
      guardianName: student?.guardianUserId
        ? userNameById.get(student.guardianUserId) ?? null
        : null,
      teacherId: teacher?.id ?? null,
      specialization: teacher?.specialization ?? null,
      delegatedPermissions: sanitizeDelegatedPermissions(
        member.role as OrgRole,
        member.delegatedPermissionsJson ?? []
      ),
    }));
  } catch (error) {
    console.error('Failed to list organization members:', error);
    throw new Error('تعذّر تحميل قائمة أعضاء المؤسسة.', { cause: error });
  }
}

export async function addOrInviteOrganizationMember(params: {
  organizationId: number;
  email: string;
  fullName: string;
  role: OrgRole;
  gradeLevel?: number;
  specialization?: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<OrgMemberDto> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const displayName = params.fullName.trim();

  try {
    return await db.transaction(async (tx) => {
      let [targetUser] = await tx
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (!targetUser) {
        const [createdUser] = await tx
          .insert(users)
          .values({
            uid: `pending:${normalizedEmail}`,
            email: normalizedEmail,
            fullName: displayName,
            platformRole: 'standard',
            status: 'invited',
          })
          .returning();
        targetUser = createdUser;
      }

      const existingMembership = await tx
        .select()
        .from(organizationMembers)
        .where(
          and(
            eq(organizationMembers.organizationId, params.organizationId),
            eq(organizationMembers.userId, targetUser.id)
          )
        )
        .limit(1);

      const isNewSeatForRole =
        !existingMembership[0] || existingMembership[0].role !== params.role;

      if (params.role === 'student' || params.role === 'teacher') {
        const [subRow] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.organizationId, params.organizationId))
          .limit(1);

        const [studentCountRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, params.organizationId),
              eq(organizationMembers.role, 'student')
            )
          );

        const [teacherCountRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, params.organizationId),
              eq(organizationMembers.role, 'teacher')
            )
          );

        const quotaCheck = canAddSeatForRole({
          role: params.role,
          isNewSeatForRole,
          currentStudents: studentCountRow?.count ?? 0,
          seatLimitStudents: subRow?.seatLimitStudents ?? 250,
          currentTeachers: teacherCountRow?.count ?? 0,
          seatLimitTeachers: subRow?.seatLimitTeachers ?? 25,
          subscriptionStatus: subRow?.status ?? 'active',
        });

        if (!quotaCheck.allowed) {
          throw new Error(`SEAT_QUOTA_EXCEEDED:${quotaCheck.reason}`);
        }
      }

      let memberRow: typeof organizationMembers.$inferSelect;
      if (existingMembership[0]) {
        const [updated] = await tx
          .update(organizationMembers)
          .set({
            role: params.role,
            status: targetUser.status === 'active' ? 'active' : 'invited',
          })
          .where(eq(organizationMembers.id, existingMembership[0].id))
          .returning();
        memberRow = updated;
      } else {
        const [inserted] = await tx
          .insert(organizationMembers)
          .values({
            organizationId: params.organizationId,
            userId: targetUser.id,
            role: params.role,
            status: targetUser.status === 'active' ? 'active' : 'invited',
            invitedByUserId: params.actorUserId,
          })
          .returning();
        memberRow = inserted;
      }

      let studentRow: typeof students.$inferSelect | undefined;
      let teacherRow: typeof teachers.$inferSelect | undefined;

      if (params.role === 'student') {
        const [s] = await tx
          .insert(students)
          .values({
            organizationId: params.organizationId,
            userId: targetUser.id,
            memberId: memberRow.id,
            gradeLevel: params.gradeLevel ?? 4,
            studentCode: `STD-${params.organizationId}-${targetUser.id}`,
          })
          .onConflictDoUpdate({
            target: [students.organizationId, students.userId],
            set: {
              gradeLevel: params.gradeLevel ?? 4,
              memberId: memberRow.id,
            },
          })
          .returning();
        studentRow = s;
      }

      if (params.role === 'teacher') {
        const [t] = await tx
          .insert(teachers)
          .values({
            organizationId: params.organizationId,
            userId: targetUser.id,
            memberId: memberRow.id,
            specialization: params.specialization?.trim() || 'اللغة العربية',
            employeeCode: `TCH-${params.organizationId}-${targetUser.id}`,
          })
          .onConflictDoUpdate({
            target: [teachers.organizationId, teachers.userId],
            set: {
              specialization: params.specialization?.trim() || 'اللغة العربية',
              memberId: memberRow.id,
            },
          })
          .returning();
        teacherRow = t;
      }

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'member.added_or_updated',
        resourceType: 'organization_member',
        resourceId: String(memberRow.id),
        metadataJson: { email: normalizedEmail, role: params.role },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        memberId: memberRow.id,
        userId: targetUser.id,
        fullName: targetUser.fullName,
        email: targetUser.email,
        role: memberRow.role as OrgRole,
        status: memberRow.status,
        joinedAt: memberRow.joinedAt.toISOString(),
        gradeLevel: studentRow?.gradeLevel ?? null,
        studentId: studentRow?.id ?? null,
        teacherId: teacherRow?.id ?? null,
        specialization: teacherRow?.specialization ?? null,
      };
    });
  } catch (error) {
    console.error('Failed to add/invite org member:', error);
    if (error instanceof Error && error.message.startsWith('SEAT_QUOTA_EXCEEDED:')) {
      throw error;
    }
    throw new Error('تعذّر إضافة العضو إلى المؤسسة.', { cause: error });
  }
}

export async function updateOrganizationMemberRole(params: {
  organizationId: number;
  memberId: number;
  role?: OrgRole;
  status?: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(organizationMembers)
        .where(
          and(
            eq(organizationMembers.id, params.memberId),
            eq(organizationMembers.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (!existing) {
        return null;
      }

      const [updated] = await tx
        .update(organizationMembers)
        .set({
          role: params.role ?? existing.role,
          status: params.status ?? existing.status,
        })
        .where(
          and(
            eq(organizationMembers.id, params.memberId),
            eq(organizationMembers.organizationId, params.organizationId)
          )
        )
        .returning();

      if (params.role === 'teacher') {
        await tx
          .insert(teachers)
          .values({
            organizationId: params.organizationId,
            userId: existing.userId,
            memberId: existing.id,
            specialization: 'اللغة العربية',
          })
          .onConflictDoNothing();
      } else if (params.role === 'student') {
        await tx
          .insert(students)
          .values({
            organizationId: params.organizationId,
            userId: existing.userId,
            memberId: existing.id,
            gradeLevel: 4,
          })
          .onConflictDoNothing();
      }

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'member.role_updated',
        resourceType: 'organization_member',
        resourceId: String(existing.id),
        metadataJson: {
          previousRole: existing.role,
          nextRole: updated.role,
          status: updated.status,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return updated;
    });
  } catch (error) {
    console.error('Failed to update org member:', error);
    throw new Error('تعذّر تحديث صلاحية العضو.', { cause: error });
  }
}

export async function listClassroomsForOrg(params: {
  organizationId: number;
  onlyForTeacherUserId?: number;
}): Promise<ClassroomDto[]> {
  try {
    let filterTeacherId: number | null = null;
    if (params.onlyForTeacherUserId !== undefined) {
      const [teacherRow] = await db
        .select()
        .from(teachers)
        .where(
          and(
            eq(teachers.organizationId, params.organizationId),
            eq(teachers.userId, params.onlyForTeacherUserId)
          )
        )
        .limit(1);
      if (!teacherRow) {
        return [];
      }
      filterTeacherId = teacherRow.id;
    }

    const whereClause =
      filterTeacherId !== null
        ? and(
            eq(classrooms.organizationId, params.organizationId),
            eq(classrooms.teacherId, filterTeacherId)
          )
        : eq(classrooms.organizationId, params.organizationId);

    const rows = await db
      .select({
        classroom: classrooms,
        teacherUserName: users.fullName,
      })
      .from(classrooms)
      .leftJoin(teachers, eq(classrooms.teacherId, teachers.id))
      .leftJoin(users, eq(teachers.userId, users.id))
      .where(whereClause)
      .orderBy(classrooms.gradeLevel, classrooms.name);

    const enrollmentCounts = await db
      .select({
        classroomId: enrollments.classroomId,
        count: sql<number>`count(*)::int`,
      })
      .from(enrollments)
      .where(eq(enrollments.organizationId, params.organizationId))
      .groupBy(enrollments.classroomId);

    const countMap = new Map(enrollmentCounts.map((e) => [e.classroomId, e.count]));

    return rows.map(({ classroom, teacherUserName }) => ({
      id: classroom.id,
      organizationId: classroom.organizationId,
      name: classroom.name,
      gradeLevel: classroom.gradeLevel,
      academicYear: classroom.academicYear,
      teacherId: classroom.teacherId,
      teacherName: teacherUserName ?? null,
      studentCount: countMap.get(classroom.id) ?? 0,
      status: classroom.status,
      createdAt: classroom.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list classrooms:', error);
    throw new Error('تعذّر تحميل الفصول الدراسية.', { cause: error });
  }
}

export async function createClassroomForOrg(params: {
  organizationId: number;
  name: string;
  gradeLevel: number;
  academicYear: string;
  teacherId?: number | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<ClassroomDto> {
  try {
    return await db.transaction(async (tx) => {
      let validTeacherId: number | null = null;
      let teacherName: string | null = null;

      if (params.teacherId) {
        const [teacherMatch] = await tx
          .select({ teacher: teachers, userName: users.fullName })
          .from(teachers)
          .innerJoin(users, eq(teachers.userId, users.id))
          .where(
            and(
              eq(teachers.id, params.teacherId),
              eq(teachers.organizationId, params.organizationId)
            )
          )
          .limit(1);

        if (!teacherMatch) {
          throw new Error('المعلم المحدد غير تابع لهذه المؤسسة.');
        }
        validTeacherId = teacherMatch.teacher.id;
        teacherName = teacherMatch.userName;
      }

      const [created] = await tx
        .insert(classrooms)
        .values({
          organizationId: params.organizationId,
          name: params.name.trim(),
          gradeLevel: params.gradeLevel,
          academicYear: params.academicYear.trim(),
          teacherId: validTeacherId,
          status: 'active',
        })
        .returning();

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'classroom.created',
        resourceType: 'classroom',
        resourceId: String(created.id),
        metadataJson: { name: created.name, gradeLevel: created.gradeLevel },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        id: created.id,
        organizationId: created.organizationId,
        name: created.name,
        gradeLevel: created.gradeLevel,
        academicYear: created.academicYear,
        teacherId: created.teacherId,
        teacherName,
        studentCount: 0,
        status: created.status,
        createdAt: created.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to create classroom:', error);
    if (error instanceof Error && error.message.includes('المعلم المحدد')) {
      throw error;
    }
    throw new Error('تعذّر إنشاء الفصل الدراسي.', { cause: error });
  }
}

export async function enrollStudentInClassroom(params: {
  organizationId: number;
  classroomId: number;
  studentId: number;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}) {
  try {
    return await db.transaction(async (tx) => {
      // Strictly verify BOTH classroom and student belong to the same tenant!
      const [classroom] = await tx
        .select()
        .from(classrooms)
        .where(
          and(
            eq(classrooms.id, params.classroomId),
            eq(classrooms.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (!classroom) {
        throw new Error('الفصل غير موجود ضمن نطاق هذه المؤسسة.');
      }

      const [student] = await tx
        .select()
        .from(students)
        .where(
          and(
            eq(students.id, params.studentId),
            eq(students.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (!student) {
        throw new Error('الطالب غير مسجل ضمن نطاق هذه المؤسسة.');
      }

      const [enrolled] = await tx
        .insert(enrollments)
        .values({
          organizationId: params.organizationId,
          classroomId: params.classroomId,
          studentId: params.studentId,
          status: 'active',
        })
        .onConflictDoUpdate({
          target: [enrollments.classroomId, enrollments.studentId],
          set: { status: 'active' },
        })
        .returning();

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'enrollment.created',
        resourceType: 'enrollment',
        resourceId: String(enrolled.id),
        metadataJson: { classroomId: params.classroomId, studentId: params.studentId },
        ipAddress: params.ipAddress ?? null,
      });

      return enrolled;
    });
  } catch (error) {
    console.error('Failed to enroll student:', error);
    if (error instanceof Error && error.message.includes('نطاق هذه المؤسسة')) {
      throw error;
    }
    throw new Error('تعذّر تسكين الطالب في الفصل.', { cause: error });
  }
}

export async function assignStudentGuardian(params: {
  organizationId: number;
  studentId: number;
  guardianUserId: number | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{ studentId: number; guardianUserId: number | null; guardianName: string | null }> {
  try {
    return await db.transaction(async (tx) => {
      const [studentRow] = await tx
        .select()
        .from(students)
        .where(
          and(
            eq(students.id, params.studentId),
            eq(students.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (!studentRow) {
        throw new Error('الطالب غير مسجل ضمن نطاق هذه المؤسسة.');
      }

      let guardianName: string | null = null;
      if (params.guardianUserId !== null) {
        const [guardianMatch] = await tx
          .select({
            member: organizationMembers,
            user: users,
          })
          .from(organizationMembers)
          .innerJoin(users, eq(organizationMembers.userId, users.id))
          .where(
            and(
              eq(organizationMembers.organizationId, params.organizationId),
              eq(organizationMembers.userId, params.guardianUserId),
              eq(organizationMembers.role, 'parent')
            )
          )
          .limit(1);

        if (!guardianMatch || guardianMatch.member.status === 'suspended') {
          throw new Error('ولي الأمر المحدد غير مسجل بدور ولي أمر نشط ضمن هذه المؤسسة.');
        }
        guardianName = guardianMatch.user.fullName;
      }

      await tx
        .update(students)
        .set({ guardianUserId: params.guardianUserId })
        .where(
          and(
            eq(students.id, params.studentId),
            eq(students.organizationId, params.organizationId)
          )
        );

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'student.guardian_updated',
        resourceType: 'student',
        resourceId: String(params.studentId),
        metadataJson: {
          previousGuardianUserId: studentRow.guardianUserId,
          nextGuardianUserId: params.guardianUserId,
          guardianName,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        studentId: params.studentId,
        guardianUserId: params.guardianUserId,
        guardianName,
      };
    });
  } catch (error) {
    console.error('Failed to assign student guardian:', error);
    if (
      error instanceof Error &&
      (error.message.includes('نطاق هذه المؤسسة') || error.message.includes('ولي الأمر المحدد'))
    ) {
      throw error;
    }
    throw new Error('تعذّر تحديث ربط ولي الأمر بالطالب.', { cause: error });
  }
}

export async function updateOrganizationMemberDelegations(params: {
  organizationId: number;
  memberId: number;
  requestedPermissions: string[];
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<{ memberId: number; role: OrgRole; delegatedPermissions: Permission[] }> {
  const [member] = await withDbRetry(() =>
    db
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.id, params.memberId),
          eq(organizationMembers.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );

  if (!member) {
    throw new Error('MEMBER_NOT_FOUND:العضو غير موجود ضمن هذه المؤسسة.');
  }

  const targetRole = member.role as OrgRole;
  const grantableByActor = getGrantablePermissionsForTarget(params.actorRole, targetRole);
  if (grantableByActor.length === 0) {
    throw new Error(
      'DELEGATION_FORBIDDEN:لا يمكنك تعديل الصلاحيات الإضافية لهذا الدور وفق التسلسل الإداري.'
    );
  }

  const grantableSet = new Set<string>(grantableByActor);
  const existingSanitized = sanitizeDelegatedPermissions(
    targetRole,
    member.delegatedPermissionsJson ?? []
  );

  // Preserve any higher-level delegated permissions that the current actor is not authorized to revoke,
  // while rejecting any requested permission outside the actor's grantable set (unless already present).
  const nextSet = new Set<Permission>();
  for (const perm of existingSanitized) {
    if (!grantableSet.has(perm)) {
      nextSet.add(perm);
    }
  }

  for (const rawPerm of params.requestedPermissions) {
    if (grantableSet.has(rawPerm)) {
      nextSet.add(rawPerm as Permission);
    } else if (!existingSanitized.includes(rawPerm as Permission)) {
      throw new Error(
        'DELEGATION_FORBIDDEN:تتضمن القائمة صلاحية غير مخوّل لك منحها لهذا الدور.'
      );
    }
  }

  const nextPermissions = Array.from(nextSet);

  await withDbRetry(() =>
    db
      .update(organizationMembers)
      .set({
        delegatedPermissionsJson: nextPermissions,
      })
      .where(eq(organizationMembers.id, member.id))
  );

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'member.delegations_updated',
    resourceType: 'organization_member',
    resourceId: String(member.id),
    metadataJson: {
      targetRole,
      previousPermissions: existingSanitized,
      nextPermissions,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    memberId: member.id,
    role: targetRole,
    delegatedPermissions: nextPermissions,
  };
}

