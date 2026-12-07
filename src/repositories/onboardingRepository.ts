import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userOnboardingProgress } from '../db/schema.ts';
import type { UserRole } from '../shared/rbac.ts';
import type { OnboardingProgressDto } from '../shared/types.ts';

export const CURRENT_ONBOARDING_VERSION = '1.0.0';

function toDto(
  row: typeof userOnboardingProgress.$inferSelect | null,
  userId: number,
  organizationId: number | null,
  userRole: UserRole
): OnboardingProgressDto {
  if (!row) {
    return {
      userId,
      organizationId,
      userRole,
      onboardingCompleted: false,
      onboardingCompletedAt: null,
      onboardingLastStep: 0,
      onboardingVersion: CURRENT_ONBOARDING_VERSION,
      onboardingSkipped: false,
      currentVersion: CURRENT_ONBOARDING_VERSION,
      shouldAutoShow: true,
      canResume: false,
    };
  }

  const versionOutdated = row.onboardingVersion !== CURRENT_ONBOARDING_VERSION;
  const shouldAutoShow =
    versionOutdated || (!row.onboardingCompleted && !row.onboardingSkipped);
  const canResume =
    !row.onboardingCompleted && !row.onboardingSkipped && row.onboardingLastStep > 0;

  return {
    userId: row.userId,
    organizationId: row.organizationId,
    userRole: row.userRole as UserRole,
    onboardingCompleted: row.onboardingCompleted,
    onboardingCompletedAt: row.onboardingCompletedAt
      ? row.onboardingCompletedAt.toISOString()
      : null,
    onboardingLastStep: row.onboardingLastStep,
    onboardingVersion: row.onboardingVersion,
    onboardingSkipped: row.onboardingSkipped,
    currentVersion: CURRENT_ONBOARDING_VERSION,
    shouldAutoShow,
    canResume,
  };
}

export async function getOnboardingProgress(params: {
  userId: number;
  organizationId: number | null;
  userRole: UserRole;
}): Promise<OnboardingProgressDto> {
  try {
    const orgCondition =
      params.organizationId === null
        ? isNull(userOnboardingProgress.organizationId)
        : eq(userOnboardingProgress.organizationId, params.organizationId);

    const rows = await db
      .select()
      .from(userOnboardingProgress)
      .where(
        and(
          eq(userOnboardingProgress.userId, params.userId),
          orgCondition,
          eq(userOnboardingProgress.userRole, params.userRole)
        )
      )
      .limit(1);

    return toDto(rows[0] ?? null, params.userId, params.organizationId, params.userRole);
  } catch (error) {
    console.error('Failed to get onboarding progress:', error);
    throw new Error('تعذّر قراءة حالة دليل الاستخدام.', { cause: error });
  }
}

export async function updateOnboardingProgress(params: {
  userId: number;
  organizationId: number | null;
  userRole: UserRole;
  lastStep?: number;
  completed?: boolean;
  skipped?: boolean;
  reset?: boolean;
}): Promise<OnboardingProgressDto> {
  try {
    const orgCondition =
      params.organizationId === null
        ? isNull(userOnboardingProgress.organizationId)
        : eq(userOnboardingProgress.organizationId, params.organizationId);

    const existingRows = await db
      .select()
      .from(userOnboardingProgress)
      .where(
        and(
          eq(userOnboardingProgress.userId, params.userId),
          orgCondition,
          eq(userOnboardingProgress.userRole, params.userRole)
        )
      )
      .limit(1);

    const existing = existingRows[0] ?? null;

    const nextCompleted = params.reset
      ? false
      : params.completed !== undefined
      ? params.completed
      : existing?.onboardingCompleted ?? false;

    const nextSkipped = params.reset
      ? false
      : params.skipped !== undefined
      ? params.skipped
      : existing?.onboardingSkipped ?? false;

    const nextLastStep = params.reset
      ? 0
      : params.lastStep !== undefined
      ? Math.max(0, params.lastStep)
      : existing?.onboardingLastStep ?? 0;

    const nextCompletedAt = params.reset
      ? null
      : nextCompleted
      ? existing?.onboardingCompletedAt ?? new Date()
      : null;

    if (existing) {
      const [updated] = await db
        .update(userOnboardingProgress)
        .set({
          onboardingCompleted: nextCompleted,
          onboardingCompletedAt: nextCompletedAt,
          onboardingLastStep: nextLastStep,
          onboardingVersion: CURRENT_ONBOARDING_VERSION,
          onboardingSkipped: nextSkipped,
          updatedAt: new Date(),
        })
        .where(eq(userOnboardingProgress.id, existing.id))
        .returning();

      return toDto(updated, params.userId, params.organizationId, params.userRole);
    }

    const [inserted] = await db
      .insert(userOnboardingProgress)
      .values({
        userId: params.userId,
        organizationId: params.organizationId,
        userRole: params.userRole,
        onboardingCompleted: nextCompleted,
        onboardingCompletedAt: nextCompletedAt,
        onboardingLastStep: nextLastStep,
        onboardingVersion: CURRENT_ONBOARDING_VERSION,
        onboardingSkipped: nextSkipped,
      })
      .returning();

    return toDto(inserted, params.userId, params.organizationId, params.userRole);
  } catch (error) {
    console.error('Failed to save onboarding progress:', error);
    throw new Error('تعذّر حفظ تقدم دليل الاستخدام.', { cause: error });
  }
}
