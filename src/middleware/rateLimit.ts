import { createHash } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

export type RateLimitScope = 'actor' | 'ip_strict';

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  /**
   * 'actor' (default): keys authenticated users by verified userId (or hashed Bearer token
   * when running before requireAuth) so 30-100+ students sharing one school NAT IP never
   * collide, while still enforcing a high school-NAT IP ceiling + strict IP cap for
   * unauthenticated traffic.
   * 'ip_strict': enforces `maxRequests` directly per IP regardless of user identity
   * (recommended for admin PIN unlock / brute-force sensitive endpoints).
   */
  scope?: RateLimitScope;
  /** Optional ceiling across a single shared IP when `scope === 'actor'`. */
  maxRequestsPerIp?: number;
  /** Optional memory safety cap on tracked buckets. */
  maxBuckets?: number;
}

interface MaybeAuthRequest extends Request {
  authUser?: { id?: number | string };
}

const DEFAULT_MAX_BUCKETS = 25_000;

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function extractJwtShapeToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  // Require JWT-like 3-part structure and reasonable length to avoid trivial noise keys
  if (token.length < 40 || token.length > 8192) {
    return null;
  }
  const dotCount = (token.match(/\./g) ?? []).length;
  if (dotCount !== 2) {
    return null;
  }
  return token;
}

function hashTokenShort(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, Bucket>();
  const scope: RateLimitScope = options.scope ?? 'actor';
  const maxBuckets = Math.max(100, options.maxBuckets ?? DEFAULT_MAX_BUCKETS);
  const schoolNatCeiling =
    options.maxRequestsPerIp ?? Math.max(options.maxRequests * 20, 600);

  // Periodic cleanup to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, options.windowMs);
  cleanupTimer.unref();

  const consumeBucket = (
    key: string,
    limit: number,
    now: number
  ): { allowed: boolean; retryAfterSec: number } => {
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      // Guard against memory exhaustion if flooded with random keys
      if (!existing && buckets.size >= maxBuckets) {
        for (const [k, b] of buckets.entries()) {
          if (b.resetAt <= now) {
            buckets.delete(k);
          }
          if (buckets.size < maxBuckets) break;
        }
        if (buckets.size >= maxBuckets) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }

    existing.count += 1;
    if (existing.count > limit) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    return { allowed: true, retryAfterSec: 0 };
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const clientIp = extractClientIp(req);
    const routePrefix = req.baseUrl || '/';
    const now = Date.now();

    if (scope === 'ip_strict') {
      const ipCheck = consumeBucket(`ip:${clientIp}:${routePrefix}`, options.maxRequests, now);
      if (!ipCheck.allowed) {
        res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
        return res.status(429).json({
          error: 'تم تجاوز الحد المسموح من الطلبات مؤقتًا. يرجى الانتظار قليلًا ثم المحاولة مجددًا.',
        });
      }
      return next();
    }

    const authUserId = (req as MaybeAuthRequest).authUser?.id;
    let actorKey: string | null = null;
    if (authUserId !== undefined && authUserId !== null && String(authUserId).length > 0) {
      actorKey = `u:${authUserId}:${routePrefix}`;
    } else {
      const jwtToken = extractJwtShapeToken(req);
      if (jwtToken) {
        actorKey = `t:${hashTokenShort(jwtToken)}:${routePrefix}`;
      }
    }

    // Unauthenticated requests are strictly capped at base `maxRequests` per IP
    if (!actorKey) {
      const ipCheck = consumeBucket(`anon:${clientIp}:${routePrefix}`, options.maxRequests, now);
      if (!ipCheck.allowed) {
        res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
        return res.status(429).json({
          error: 'تم تجاوز الحد المسموح من الطلبات مؤقتًا. يرجى الانتظار قليلًا ثم المحاولة مجددًا.',
        });
      }
      return next();
    }

    // Authenticated / school-NAT traffic: enforce per-user cap AND high shared-IP ceiling
    const natCheck = consumeBucket(`nat:${clientIp}:${routePrefix}`, schoolNatCeiling, now);
    if (!natCheck.allowed) {
      res.setHeader('Retry-After', String(natCheck.retryAfterSec));
      return res.status(429).json({
        error: 'يوجد ضغط مرتفع جدًا من نفس الشبكة حاليًا. يرجى الانتظار لحظات ثم المحاولة مجددًا.',
      });
    }

    const actorCheck = consumeBucket(actorKey, options.maxRequests, now);
    if (!actorCheck.allowed) {
      res.setHeader('Retry-After', String(actorCheck.retryAfterSec));
      return res.status(429).json({
        error: 'تم تجاوز الحد المسموح من الطلبات مؤقتًا. يرجى الانتظار قليلًا ثم المحاولة مجددًا.',
      });
    }

    return next();
  };
}
