import { and, desc, eq, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  organizationMembers,
  organizations,
  subscriptions,
} from '../db/schema.ts';
import {
  SUBSCRIPTION_PLAN_MAP,
  computeSeatUtilization,
  type BillingCycle,
  type SubscriptionPlanCode,
  type SubscriptionStatus,
} from '../shared/commercialTracks.ts';
import type {
  OrganizationSubscriptionDetailDto,
  PlatformCommercialSummaryDto,
} from '../shared/types.ts';

function buildOrgSubscriptionDetail(params: {
  org: typeof organizations.$inferSelect;
  sub: typeof subscriptions.$inferSelect | null;
  studentsUsed: number;
  teachersUsed: number;
  totalMembersCount: number;
  classroomsCount: number;
}): OrganizationSubscriptionDetailDto {
  const planCode = (params.sub?.planCode as SubscriptionPlanCode) ?? 'school_pilot';
  const status = (params.sub?.status as SubscriptionStatus) ?? 'active';
  const billingCycle = (params.sub?.billingCycle as BillingCycle) ?? 'annual';
  const studentLimit = params.sub?.seatLimitStudents ?? 250;
  const teacherLimit = params.sub?.seatLimitTeachers ?? 25;

  return {
    subscriptionId: params.sub?.id ?? 0,
    organizationId: params.org.id,
    organizationName: params.org.name,
    schoolCode: params.org.schoolCode,
    city: params.org.city,
    orgStatus: params.org.status,
    planCode,
    status,
    billingCycle,
    startsAt: (params.sub?.startsAt ?? params.org.createdAt).toISOString(),
    endsAt: params.sub?.endsAt ? params.sub.endsAt.toISOString() : null,
    updatedAt: (params.sub?.updatedAt ?? params.org.updatedAt).toISOString(),
    studentSeats: computeSeatUtilization(params.studentsUsed, studentLimit),
    teacherSeats: computeSeatUtilization(params.teachersUsed, teacherLimit),
    classroomsCount: params.classroomsCount,
    totalMembersCount: params.totalMembersCount,
  };
}

export async function getOrganizationSubscriptionDetail(
  organizationId: number
): Promise<OrganizationSubscriptionDetailDto | null> {
  try {
    const [orgRows, roleCounts, classroomCounts] = await withDbRetry(() =>
      Promise.all([
        db
          .select({ org: organizations, sub: subscriptions })
          .from(organizations)
          .leftJoin(subscriptions, eq(subscriptions.organizationId, organizations.id))
          .where(eq(organizations.id, organizationId))
          .limit(1),
        db
          .select({
            role: organizationMembers.role,
            count: sql<number>`count(*)::int`,
          })
          .from(organizationMembers)
          .where(eq(organizationMembers.organizationId, organizationId))
          .groupBy(organizationMembers.role),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(classrooms)
          .where(eq(classrooms.organizationId, organizationId)),
      ])
    );

    if (!orgRows[0]) return null;

    const roleMap = new Map(roleCounts.map((r) => [r.role, r.count]));
    const totalMembersCount = roleCounts.reduce((sum, r) => sum + r.count, 0);

    return buildOrgSubscriptionDetail({
      org: orgRows[0].org,
      sub: orgRows[0].sub,
      studentsUsed: roleMap.get('student') ?? 0,
      teachersUsed: roleMap.get('teacher') ?? 0,
      totalMembersCount,
      classroomsCount: classroomCounts[0]?.count ?? 0,
    });
  } catch (error) {
    console.error('Failed to get organization subscription detail:', error);
    throw new Error('تعذّر تحميل تفاصيل اشتراك المؤسسة.', { cause: error });
  }
}

export async function getPlatformCommercialOverview(): Promise<PlatformCommercialSummaryDto> {
  try {
    const [orgRows, memberCountsByOrgRole, classroomCountsByOrg] = await withDbRetry(() =>
      Promise.all([
        db
          .select({ org: organizations, sub: subscriptions })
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

    for (const row of memberCountsByOrgRole) {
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

    const classroomsMap = new Map(classroomCountsByOrg.map((c) => [c.organizationId, c.count]));

    const details: OrganizationSubscriptionDetailDto[] = orgRows.map(({ org, sub }) =>
      buildOrgSubscriptionDetail({
        org,
        sub,
        studentsUsed: studentsByOrg.get(org.id) ?? 0,
        teachersUsed: teachersByOrg.get(org.id) ?? 0,
        totalMembersCount: totalMembersByOrg.get(org.id) ?? 0,
        classroomsCount: classroomsMap.get(org.id) ?? 0,
      })
    );

    let activeSubscriptionsCount = 0;
    let trialSubscriptionsCount = 0;
    let nearOrOverQuotaOrgsCount = 0;
    let totalStudentsUsed = 0;
    let totalStudentsLimit = 0;
    let totalTeachersUsed = 0;
    let totalTeachersLimit = 0;
    let estimatedAnnualValueSar = 0;

    const planCounts = new Map<
      SubscriptionPlanCode,
      { organizationsCount: number; studentsUsed: number }
    >([
      ['school_pilot', { organizationsCount: 0, studentsUsed: 0 }],
      ['school_standard', { organizationsCount: 0, studentsUsed: 0 }],
      ['school_enterprise', { organizationsCount: 0, studentsUsed: 0 }],
    ]);

    for (const item of details) {
      if (item.status === 'active') activeSubscriptionsCount += 1;
      if (item.status === 'trial') trialSubscriptionsCount += 1;
      if (item.studentSeats.status !== 'healthy' || item.teacherSeats.status !== 'healthy') {
        nearOrOverQuotaOrgsCount += 1;
      }

      totalStudentsUsed += item.studentSeats.used;
      totalStudentsLimit += item.studentSeats.limit;
      totalTeachersUsed += item.teacherSeats.used;
      totalTeachersLimit += item.teacherSeats.limit;

      const plan = SUBSCRIPTION_PLAN_MAP[item.planCode];
      if (plan && item.status !== 'cancelled') {
        estimatedAnnualValueSar += plan.annualReferenceSar;
      }

      const bucket = planCounts.get(item.planCode);
      if (bucket) {
        bucket.organizationsCount += 1;
        bucket.studentsUsed += item.studentSeats.used;
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        organizationsCount: details.length,
        activeSubscriptionsCount,
        trialSubscriptionsCount,
        nearOrOverQuotaOrgsCount,
        totalStudentsUsed,
        totalStudentsLimit,
        totalTeachersUsed,
        totalTeachersLimit,
        estimatedAnnualValueSar,
      },
      planDistribution: Array.from(planCounts.entries()).map(([planCode, stats]) => ({
        planCode,
        organizationsCount: stats.organizationsCount,
        studentsUsed: stats.studentsUsed,
      })),
      organizations: details,
    };
  } catch (error) {
    console.error('Failed to build platform commercial overview:', error);
    throw new Error('تعذّر تحميل التقرير التجاري والاشتراكات.', { cause: error });
  }
}

export async function updateOrganizationSubscription(params: {
  organizationId: number;
  planCode: SubscriptionPlanCode;
  status: SubscriptionStatus;
  seatLimitStudents: number;
  seatLimitTeachers: number;
  billingCycle: BillingCycle;
  endsAt?: string | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<OrganizationSubscriptionDetailDto> {
  try {
    await db.transaction(async (tx) => {
      const [orgRow] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.organizationId))
        .limit(1);

      if (!orgRow) {
        throw new Error('المؤسسة غير موجودة.');
      }

      const parsedEndsAt = params.endsAt ? new Date(params.endsAt) : null;

      const [existingSub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, params.organizationId))
        .limit(1);

      if (existingSub) {
        await tx
          .update(subscriptions)
          .set({
            planCode: params.planCode,
            status: params.status,
            seatLimitStudents: params.seatLimitStudents,
            seatLimitTeachers: params.seatLimitTeachers,
            billingCycle: params.billingCycle,
            endsAt: parsedEndsAt,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(subscriptions.id, existingSub.id),
              eq(subscriptions.organizationId, params.organizationId)
            )
          );
      } else {
        await tx.insert(subscriptions).values({
          organizationId: params.organizationId,
          planCode: params.planCode,
          status: params.status,
          seatLimitStudents: params.seatLimitStudents,
          seatLimitTeachers: params.seatLimitTeachers,
          billingCycle: params.billingCycle,
          endsAt: parsedEndsAt,
        });
      }

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'subscription.updated',
        resourceType: 'subscription',
        resourceId: String(params.organizationId),
        metadataJson: {
          planCode: params.planCode,
          status: params.status,
          seatLimitStudents: params.seatLimitStudents,
          seatLimitTeachers: params.seatLimitTeachers,
          billingCycle: params.billingCycle,
        },
        ipAddress: params.ipAddress ?? null,
      });
    });

    const refreshed = await getOrganizationSubscriptionDetail(params.organizationId);
    if (!refreshed) {
      throw new Error('المؤسسة غير موجودة.');
    }
    return refreshed;
  } catch (error) {
    console.error('Failed to update organization subscription:', error);
    if (error instanceof Error && error.message.includes('المؤسسة غير موجودة')) {
      throw error;
    }
    throw new Error('تعذّر تحديث باقة الاشتراك وحدود المقاعد.', { cause: error });
  }
}
