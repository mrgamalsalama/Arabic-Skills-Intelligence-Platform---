import crypto from 'crypto';

export const PLATFORM_OWNER_EMAIL = (
  process.env.PLATFORM_OWNER_EMAIL || 'mr.gamal.salama@gmail.com'
)
  .trim()
  .toLowerCase();

export const ADMIN_PIN_MIN_LENGTH = 6;
export const ADMIN_PIN_MAX_LENGTH = 12;
export const ADMIN_PIN_MAX_FAILED_ATTEMPTS = 5;
export const ADMIN_PIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const ADMIN_ELEVATION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

const ADMIN_ELEVATION_SECRET =
  (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim()) ||
  crypto.randomBytes(32).toString('hex');

export function isPlatformOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === PLATFORM_OWNER_EMAIL;
}

export function isValidAdminPinFormat(pin: string): boolean {
  return /^\d{6,12}$/.test(pin);
}

export function getEnvOverrideAdminPin(): string | null {
  const raw = process.env.PLATFORM_ADMIN_PIN;
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length >= ADMIN_PIN_MIN_LENGTH ? trimmed : null;
}

export function hashAdminPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyAdminPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyPlaintextPinConstantTime(candidatePin: string, referencePin: string): boolean {
  const a = crypto.createHash('sha256').update(candidatePin, 'utf8').digest();
  const b = crypto.createHash('sha256').update(referencePin, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

interface AdminElevationPayload {
  userId: number;
  uid: string;
  email: string;
  iat: number;
  exp: number;
}

function signPayloadB64(payloadB64: string): string {
  return crypto
    .createHmac('sha256', ADMIN_ELEVATION_SECRET)
    .update(payloadB64)
    .digest('base64url');
}

export function issueAdminElevationToken(input: {
  userId: number;
  uid: string;
  email: string;
  ttlMs?: number;
}): { token: string; issuedAt: number; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + (input.ttlMs ?? ADMIN_ELEVATION_TTL_MS);
  const payload: AdminElevationPayload = {
    userId: input.userId,
    uid: input.uid,
    email: input.email.trim().toLowerCase(),
    iat: now,
    exp: expiresAt,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayloadB64(payloadB64);
  return {
    token: `${payloadB64}.${sig}`,
    issuedAt: now,
    expiresAt,
  };
}

export function verifyAdminElevationToken(
  token: string | null | undefined,
  expected: {
    userId: number;
    uid: string;
    email: string;
    revokedBeforeMs?: number | null;
    nowMs?: number;
  }
):
  | { valid: true; issuedAt: number; expiresAt: number }
  | { valid: false; reason: 'missing' | 'malformed' | 'invalid_signature' | 'expired' | 'mismatch' | 'revoked' } {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0 || dotIndex === token.length - 1) {
    return { valid: false, reason: 'malformed' };
  }
  const payloadB64 = token.slice(0, dotIndex);
  const providedSig = token.slice(dotIndex + 1);
  const expectedSig = signPayloadB64(payloadB64);

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let parsed: AdminElevationPayload;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AdminElevationPayload;
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  const now = expected.nowMs ?? Date.now();
  if (typeof parsed.exp !== 'number' || typeof parsed.iat !== 'number' || parsed.exp <= now) {
    return { valid: false, reason: 'expired' };
  }

  if (
    parsed.userId !== expected.userId ||
    parsed.uid !== expected.uid ||
    parsed.email.toLowerCase() !== expected.email.trim().toLowerCase()
  ) {
    return { valid: false, reason: 'mismatch' };
  }

  if (
    typeof expected.revokedBeforeMs === 'number' &&
    parsed.iat < expected.revokedBeforeMs
  ) {
    return { valid: false, reason: 'revoked' };
  }

  return { valid: true, issuedAt: parsed.iat, expiresAt: parsed.exp };
}
