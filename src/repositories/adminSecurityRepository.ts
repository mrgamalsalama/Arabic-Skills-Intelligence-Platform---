import { eq } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import { platformAdminSecurity } from '../db/schema.ts';
import {
  ADMIN_PIN_LOCKOUT_MS,
  ADMIN_PIN_MAX_FAILED_ATTEMPTS,
  PLATFORM_OWNER_EMAIL,
  getEnvOverrideAdminPin,
  hashAdminPin,
  verifyAdminPinHash,
  verifyPlaintextPinConstantTime,
} from '../lib/adminSecurity.ts';

export interface AdminSecurityRecord {
  id: number;
  ownerEmail: string;
  pinHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  sessionRevokedBefore: Date | null;
  updatedAt: Date;
}

export async function getAdminSecurityRecord(
  ownerEmail: string = PLATFORM_OWNER_EMAIL
): Promise<AdminSecurityRecord | null> {
  const normalized = ownerEmail.trim().toLowerCase();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(platformAdminSecurity)
      .where(eq(platformAdminSecurity.ownerEmail, normalized))
      .limit(1)
  );
  return rows[0] ?? null;
}

export async function setupInitialAdminPin(
  pin: string,
  ownerEmail: string = PLATFORM_OWNER_EMAIL
): Promise<{ created: boolean }> {
  const normalized = ownerEmail.trim().toLowerCase();
  const pinHash = hashAdminPin(pin);

  const inserted = await withDbRetry(() =>
    db
      .insert(platformAdminSecurity)
      .values({
        ownerEmail: normalized,
        pinHash,
        failedAttempts: 0,
        lockedUntil: null,
      })
      .onConflictDoNothing({ target: platformAdminSecurity.ownerEmail })
      .returning({ id: platformAdminSecurity.id })
  );

  return { created: inserted.length > 0 };
}

export interface VerifyAdminPinResult {
  ok: boolean;
  locked?: boolean;
  lockedUntil?: string | null;
  remainingAttempts?: number;
  needsSetup?: boolean;
}

export async function verifyAdminPinWithLockout(
  candidatePin: string,
  ownerEmail: string = PLATFORM_OWNER_EMAIL
): Promise<VerifyAdminPinResult> {
  const normalized = ownerEmail.trim().toLowerCase();
  const envPin = getEnvOverrideAdminPin();
  const record = await getAdminSecurityRecord(normalized);
  const now = new Date();

  // Enforce lockout window even if env override is used
  if (record?.lockedUntil && record.lockedUntil.getTime() > now.getTime()) {
    return {
      ok: false,
      locked: true,
      lockedUntil: record.lockedUntil.toISOString(),
      remainingAttempts: 0,
    };
  }

  if (!envPin && !record) {
    return { ok: false, needsSetup: true };
  }

  const matched = envPin
    ? verifyPlaintextPinConstantTime(candidatePin, envPin)
    : verifyAdminPinHash(candidatePin, record!.pinHash);

  if (matched) {
    if (record && (record.failedAttempts > 0 || record.lockedUntil !== null)) {
      await withDbRetry(() =>
        db
          .update(platformAdminSecurity)
          .set({
            failedAttempts: 0,
            lockedUntil: null,
            updatedAt: now,
          })
          .where(eq(platformAdminSecurity.id, record.id))
      );
    }
    return { ok: true };
  }

  // Record failed attempt and enforce lockout after ADMIN_PIN_MAX_FAILED_ATTEMPTS
  const nextFailed = (record?.failedAttempts ?? 0) + 1;
  const shouldLock = nextFailed >= ADMIN_PIN_MAX_FAILED_ATTEMPTS;
  const lockedUntil = shouldLock ? new Date(now.getTime() + ADMIN_PIN_LOCKOUT_MS) : null;

  if (record) {
    await withDbRetry(() =>
      db
        .update(platformAdminSecurity)
        .set({
          failedAttempts: shouldLock ? 0 : nextFailed,
          lockedUntil,
          updatedAt: now,
        })
        .where(eq(platformAdminSecurity.id, record.id))
    );
  }

  return {
    ok: false,
    locked: shouldLock,
    lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
    remainingAttempts: shouldLock ? 0 : Math.max(0, ADMIN_PIN_MAX_FAILED_ATTEMPTS - nextFailed),
  };
}

export async function updateAdminPin(
  newPin: string,
  ownerEmail: string = PLATFORM_OWNER_EMAIL
): Promise<void> {
  const normalized = ownerEmail.trim().toLowerCase();
  const pinHash = hashAdminPin(newPin);
  const now = new Date();

  await withDbRetry(() =>
    db
      .insert(platformAdminSecurity)
      .values({
        ownerEmail: normalized,
        pinHash,
        failedAttempts: 0,
        lockedUntil: null,
        sessionRevokedBefore: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: platformAdminSecurity.ownerEmail,
        set: {
          pinHash,
          failedAttempts: 0,
          lockedUntil: null,
          sessionRevokedBefore: now,
          updatedAt: now,
        },
      })
  );
}

export async function revokeAdminElevationSessions(
  ownerEmail: string = PLATFORM_OWNER_EMAIL
): Promise<void> {
  const normalized = ownerEmail.trim().toLowerCase();
  const now = new Date();
  await withDbRetry(() =>
    db
      .update(platformAdminSecurity)
      .set({
        sessionRevokedBefore: now,
        updatedAt: now,
      })
      .where(eq(platformAdminSecurity.ownerEmail, normalized))
  );
}
