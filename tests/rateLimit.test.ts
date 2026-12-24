import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { createRateLimiter } from '../src/middleware/rateLimit.ts';

function invokeLimiter(
  limiter: ReturnType<typeof createRateLimiter>,
  opts: {
    ip?: string;
    baseUrl?: string;
    authUserId?: number;
    bearerToken?: string;
  }
): { allowed: boolean; statusCode: number; retryAfter?: string } {
  const headers: Record<string, string> = {};
  if (opts.ip) {
    headers['x-forwarded-for'] = opts.ip;
  }
  if (opts.bearerToken) {
    headers.authorization = `Bearer ${opts.bearerToken}`;
  }

  const req = {
    headers,
    baseUrl: opts.baseUrl ?? '/api/organizations/1/masar',
    socket: { remoteAddress: opts.ip ?? '10.20.30.40' },
    ...(opts.authUserId !== undefined ? { authUser: { id: opts.authUserId } } : {}),
  } as unknown as Request;

  let statusCode = 200;
  let retryAfter: string | undefined;
  let allowed = false;

  const res = {
    setHeader(name: string, value: string) {
      if (name.toLowerCase() === 'retry-after') {
        retryAfter = value;
      }
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;

  limiter(req, res, () => {
    allowed = true;
  });

  return { allowed, statusCode, retryAfter };
}

test('Rate Limiter (School NAT Lab Safety): 40 concurrent students behind one school IP all join Masar smoothly', () => {
  const passcodeJoinLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 15,
    maxRequestsPerIp: 500,
  });

  const sharedSchoolIp = '198.51.100.77';

  // 40 distinct students behind the SAME school NAT IP each join the exam twice
  for (let studentId = 1; studentId <= 40; studentId += 1) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = invokeLimiter(passcodeJoinLimiter, {
        ip: sharedSchoolIp,
        authUserId: studentId,
      });
      assert.equal(
        result.allowed,
        true,
        `Student #${studentId} attempt #${attempt} should NOT be blocked behind school NAT`
      );
    }
  }

  // A single student trying to brute-force passcodes 16 times IS blocked
  for (let i = 1; i <= 15; i += 1) {
    const res = invokeLimiter(passcodeJoinLimiter, {
      ip: sharedSchoolIp,
      authUserId: 999,
    });
    assert.equal(res.allowed, true);
  }
  const blocked = invokeLimiter(passcodeJoinLimiter, {
    ip: sharedSchoolIp,
    authUserId: 999,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.statusCode, 429);
  assert.ok(blocked.retryAfter, '429 response must include Retry-After header');
});

test('Rate Limiter (Pre-Auth JWT Token Keying + School NAT Ceiling): distinct student tokens succeed while single-IP flood is capped', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 5,
    maxRequestsPerIp: 25,
  });

  const sharedIp = '203.0.113.10';
  const makeJwtShape = (n: number) =>
    `eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJzdHVkZW50XzAwMDAw${n}In0.sig_${String(n).padStart(20, '0')}`;

  // 5 students x 5 requests = 25 total -> all pass
  for (let s = 1; s <= 5; s += 1) {
    const token = makeJwtShape(s);
    for (let reqIdx = 1; reqIdx <= 5; reqIdx += 1) {
      const res = invokeLimiter(limiter, { ip: sharedIp, bearerToken: token });
      assert.equal(res.allowed, true);
    }
  }

  // 26th request from the same IP with a new spoofed token hits the school NAT IP ceiling
  const floodBlocked = invokeLimiter(limiter, {
    ip: sharedIp,
    bearerToken: makeJwtShape(99),
  });
  assert.equal(floodBlocked.allowed, false);
  assert.equal(floodBlocked.statusCode, 429);
});

test('Rate Limiter (Unauthenticated & ip_strict): blocks unauthenticated traffic and PIN brute force strictly per IP', () => {
  const actorLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 3 });
  const anonIp = '192.0.2.55';

  for (let i = 1; i <= 3; i += 1) {
    assert.equal(invokeLimiter(actorLimiter, { ip: anonIp }).allowed, true);
  }
  const anonBlocked = invokeLimiter(actorLimiter, { ip: anonIp });
  assert.equal(anonBlocked.allowed, false);
  assert.equal(anonBlocked.statusCode, 429);

  // ip_strict ignores userId differences and enforces strictly per IP (for admin PIN unlock)
  const pinLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 2,
    scope: 'ip_strict',
  });
  assert.equal(invokeLimiter(pinLimiter, { ip: '192.0.2.88', authUserId: 1 }).allowed, true);
  assert.equal(invokeLimiter(pinLimiter, { ip: '192.0.2.88', authUserId: 2 }).allowed, true);
  const pinBlocked = invokeLimiter(pinLimiter, { ip: '192.0.2.88', authUserId: 3 });
  assert.equal(pinBlocked.allowed, false);
  assert.equal(pinBlocked.statusCode, 429);
});
