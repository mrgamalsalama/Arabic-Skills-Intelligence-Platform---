import { eq, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import { organizationMembers, users } from '../db/schema.ts';
import type { UserProfileDto } from '../shared/types.ts';

const PLATFORM_OWNER_EMAIL = 'mr.gamal.salama@gmail.com';

export interface SyncUserInput {
  uid: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
}

function toUserProfileDto(row: typeof users.$inferSelect): UserProfileDto {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl,
    platformRole:
      row.platformRole === 'platform_super_admin' ? 'platform_super_admin' : 'standard',
    status: row.status,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  };
}

export async function syncAuthenticatedUser(input: SyncUserInput): Promise<UserProfileDto> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const displayName = input.fullName.trim() || normalizedEmail.split('@')[0];

  try {
    return await withDbRetry(() =>
      db.transaction(async (tx) => {
        const superAdminCountRes = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.platformRole, 'platform_super_admin'));

        const hasAnySuperAdmin = (superAdminCountRes[0]?.count ?? 0) > 0;
        const shouldBeSuperAdmin =
          normalizedEmail === PLATFORM_OWNER_EMAIL || !hasAnySuperAdmin;

        // 1. Try race-safe insert first (catches conflicts on BOTH uid and email unique indexes)
        const inserted = await tx
          .insert(users)
          .values({
            uid: input.uid,
            email: normalizedEmail,
            fullName: displayName,
            avatarUrl: input.avatarUrl ?? null,
            platformRole: shouldBeSuperAdmin ? 'platform_super_admin' : 'standard',
            status: 'active',
            lastLoginAt: new Date(),
          })
          .onConflictDoNothing()
          .returning();

        if (inserted.length > 0) {
          return toUserProfileDto(inserted[0]);
        }

        // 2. Row already exists (either existing user, invited email stub, or concurrent first-login insert)
        const existingRows = await tx
          .select()
          .from(users)
          .where(or(eq(users.uid, input.uid), eq(users.email, normalizedEmail)))
          .limit(1);

        const existing = existingRows[0];
        if (!existing) {
          throw new Error('تعذّر العثور على سجل المستخدم بعد محاولة المزامنة.');
        }

        const wasInvitedStub = existing.uid !== input.uid;
        const nextPlatformRole =
          existing.platformRole === 'platform_super_admin' || shouldBeSuperAdmin
            ? 'platform_super_admin'
            : 'standard';

        const [updated] = await tx
          .update(users)
          .set({
            uid: input.uid,
            email: normalizedEmail,
            fullName: displayName,
            avatarUrl: input.avatarUrl ?? existing.avatarUrl,
            platformRole: nextPlatformRole,
            status: 'active',
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id))
          .returning();

        if (wasInvitedStub) {
          await tx
            .update(organizationMembers)
            .set({ status: 'active', joinedAt: new Date() })
            .where(eq(organizationMembers.userId, updated.id));
        }

        return toUserProfileDto(updated);
      })
    );
  } catch (error) {
    console.error('Failed to synchronize user record:', error);
    throw new Error('تعذّر مزامنة حساب المستخدم مع قاعدة البيانات. يرجى المحاولة لاحقًا.', {
      cause: error,
    });
  }
}

export async function findUserById(userId: number): Promise<UserProfileDto | null> {
  try {
    const rows = await withDbRetry(() =>
      db.select().from(users).where(eq(users.id, userId)).limit(1)
    );
    return rows[0] ? toUserProfileDto(rows[0]) : null;
  } catch (error) {
    console.error('Failed to query user by id:', error);
    throw new Error('تعذّر قراءة بيانات المستخدم.', { cause: error });
  }
}
