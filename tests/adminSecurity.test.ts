import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashAdminPin,
  isPlatformOwnerEmail,
  isValidAdminPinFormat,
  issueAdminElevationToken,
  verifyAdminElevationToken,
  verifyAdminPinHash,
  verifyPlaintextPinConstantTime,
} from '../src/lib/adminSecurity.ts';

test('Admin Security: exclusively recognizes configured platform owner email (case-insensitive)', () => {
  assert.equal(isPlatformOwnerEmail('mr.gamal.salama@gmail.com'), true);
  assert.equal(isPlatformOwnerEmail('  MR.GAMAL.SALAMA@GMAIL.COM  '), true);
  assert.equal(isPlatformOwnerEmail('other.admin@school.edu.sa'), false);
  assert.equal(isPlatformOwnerEmail(''), false);
  assert.equal(isPlatformOwnerEmail(null), false);
});

test('Admin Security: validates PIN format and hashes/verifies with unique salted scrypt digests', () => {
  assert.equal(isValidAdminPinFormat('482910'), true);
  assert.equal(isValidAdminPinFormat('123456789012'), true);
  assert.equal(isValidAdminPinFormat('12345'), false); // too short
  assert.equal(isValidAdminPinFormat('1234567890123'), false); // too long
  assert.equal(isValidAdminPinFormat('48291a'), false); // non-numeric

  const hashA = hashAdminPin('482910');
  const hashB = hashAdminPin('482910');
  assert.notEqual(hashA, hashB); // unique random salt per hash
  assert.ok(hashA.startsWith('scrypt$'));
  assert.equal(verifyAdminPinHash('482910', hashA), true);
  assert.equal(verifyAdminPinHash('739104', hashA), false);
  assert.equal(verifyAdminPinHash('482910', 'invalid-hash'), false);

  assert.equal(verifyPlaintextPinConstantTime('482910', '482910'), true);
  assert.equal(verifyPlaintextPinConstantTime('482910', '482911'), false);
});

test('Admin Security: issues and verifies HMAC elevation tokens with binding, expiry, and revocation', () => {
  const issued = issueAdminElevationToken({
    userId: 1,
    uid: 'firebase-owner-uid',
    email: 'mr.gamal.salama@gmail.com',
    ttlMs: 60_000,
  });

  // Valid token
  const ok = verifyAdminElevationToken(issued.token, {
    userId: 1,
    uid: 'firebase-owner-uid',
    email: 'mr.gamal.salama@gmail.com',
    nowMs: issued.issuedAt + 1000,
  });
  assert.equal(ok.valid, true);

  // Tampered signature rejected
  const tampered = `${issued.token.slice(0, -4)}AAAA`;
  const badSig = verifyAdminElevationToken(tampered, {
    userId: 1,
    uid: 'firebase-owner-uid',
    email: 'mr.gamal.salama@gmail.com',
    nowMs: issued.issuedAt + 1000,
  });
  assert.equal(badSig.valid, false);

  // User mismatch rejected
  const mismatch = verifyAdminElevationToken(issued.token, {
    userId: 2,
    uid: 'firebase-other-uid',
    email: 'other@school.edu.sa',
    nowMs: issued.issuedAt + 1000,
  });
  assert.equal(mismatch.valid, false);
  if (!mismatch.valid) assert.equal(mismatch.reason, 'mismatch');

  // Expired token rejected
  const expired = verifyAdminElevationToken(issued.token, {
    userId: 1,
    uid: 'firebase-owner-uid',
    email: 'mr.gamal.salama@gmail.com',
    nowMs: issued.expiresAt + 1,
  });
  assert.equal(expired.valid, false);
  if (!expired.valid) assert.equal(expired.reason, 'expired');

  // Revoked token rejected
  const revoked = verifyAdminElevationToken(issued.token, {
    userId: 1,
    uid: 'firebase-owner-uid',
    email: 'mr.gamal.salama@gmail.com',
    revokedBeforeMs: issued.issuedAt + 500,
    nowMs: issued.issuedAt + 1000,
  });
  assert.equal(revoked.valid, false);
  if (!revoked.valid) assert.equal(revoked.reason, 'revoked');
});
