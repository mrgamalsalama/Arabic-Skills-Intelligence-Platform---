import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { computeRemediationEffectiveness } from '../src/shared/reportsAnalytics.ts';
import {
  assertMandatoryIdempotencyKey,
  assertValidPlanStatusClosure,
  assertValidPlanType,
  assertWritableRemediationStatus,
  computeDispatchRequestFingerprint,
  DomainValidationError,
  parseValidatedScore,
} from '../src/shared/remediationValidation.ts';

test('Bundle 1 Analytics: exact 4 equations, separate denominators when preScore is null, and MECE partition invariant', () => {
  const metrics = computeRemediationEffectiveness([
    // 1. P_rem + P_gain (remediation_completed, pre=40, post=80, delta=+40)
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: true,
      preScore: 40,
      postScore: 80,
      verificationScore: null,
    },
    // 2. P_rem ONLY (remediation_completed with postScore=95, preScore=null -> enters averagePostScore ONLY, NOT averageMasteryGain)
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: true,
      preScore: null,
      postScore: 95,
      verificationScore: null,
    },
    // 3. P_rem + P_gain + P_ver + P_verGain (remediation_and_verified, pre=50, post=85, ver=92)
    {
      status: 'completed',
      closureType: 'remediation_and_verified',
      hasCompletedRemediationSession: true,
      preScore: 50,
      postScore: 85,
      verificationScore: 92,
    },
    // 4. P_rem + P_ver ONLY (remediation_and_verified with preScore=null, post=80, ver=88)
    {
      status: 'completed',
      closureType: 'remediation_and_verified',
      hasCompletedRemediationSession: true,
      preScore: null,
      postScore: 80,
      verificationScore: 88,
    },
    // 5. manual_teacher_completed (MUST be excluded from remediation impact averages even if scores exist)
    {
      status: 'completed',
      closureType: 'manual_teacher_completed',
      hasCompletedRemediationSession: false,
      preScore: 10,
      postScore: 100,
      verificationScore: null,
    },
    // 6. independent_verification_only (MUST be excluded from remediation impact averages)
    {
      status: 'completed',
      closureType: 'independent_verification_only',
      hasCompletedRemediationSession: false,
      preScore: 30,
      postScore: null,
      verificationScore: 96,
    },
    // 7. remediation_completed WITHOUT a completed linked remediation session (excluded from P_rem)
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: false,
      preScore: 20,
      postScore: 99,
      verificationScore: null,
    },
    // 8. remediation_completed WITH session but MISSING postScore (excluded from P_rem)
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: true,
      preScore: 45,
      postScore: null,
      verificationScore: null,
    },
    // 9. legacy unclassified completed plan (closureType = null)
    {
      status: 'completed',
      closureType: null,
      hasCompletedRemediationSession: false,
      preScore: 40,
      postScore: 80,
      verificationScore: null,
    },
    // 10. legacy pending open plan -> counted under activePlans
    {
      status: 'pending',
      closureType: null,
      preScore: 55,
      postScore: null,
    },
    // 11. dismissed plan
    {
      status: 'dismissed',
      closureType: 'dismissed_by_staff',
      preScore: 35,
      postScore: null,
    },
  ]);

  assert.equal(metrics.totalPlans, 11);
  assert.equal(metrics.activePlans, 1);
  assert.equal(metrics.completedPlans, 9);
  assert.equal(metrics.dismissedPlans, 1);

  // Strict MECE partition check: every completed plan belongs to EXACTLY ONE bucket
  assert.equal(metrics.evaluatedRemediationPlansCount, 4);
  assert.equal(metrics.remediationCompletedMissingPostScoreCount, 1);
  assert.equal(metrics.remediationCompletedWithoutSessionCount, 1);
  assert.equal(metrics.independentVerificationOnlyCount, 1);
  assert.equal(metrics.manualTeacherCompletedCount, 1);
  assert.equal(metrics.legacyUnclassifiedCompletedCount, 1);
  assert.equal(
    metrics.evaluatedRemediationPlansCount +
      metrics.remediationCompletedMissingPostScoreCount +
      metrics.remediationCompletedWithoutSessionCount +
      metrics.independentVerificationOnlyCount +
      metrics.manualTeacherCompletedCount +
      metrics.legacyUnclassifiedCompletedCount,
    metrics.completedPlans
  );

  // Sample counts & 4 exact equations:
  // P_rem postScores = [80, 95, 85, 80] => sum 340 / 4 = 85.0
  assert.equal(metrics.averagePostScore, 85);

  // P_gain (subset of P_rem with preScore != null) = [(40, 80), (50, 85)] => |P_gain| = 2
  assert.equal(metrics.remediationGainSampleCount, 2);
  // averagePreScore = (40 + 50) / 2 = 45.0
  assert.equal(metrics.averagePreScore, 45);
  // averageMasteryGain = ((80 - 40) + (85 - 50)) / 2 = (40 + 35) / 2 = 37.5
  assert.equal(metrics.averageMasteryGain, 37.5);
  assert.equal(metrics.improvedPlansCount, 2);

  // P_ver (remediation_and_verified within P_rem) = [92, 88] => |P_ver| = 2 => avg 90.0
  assert.equal(metrics.verifiedAfterRemediationCount, 2);
  assert.equal(metrics.averageVerificationScore, 90);

  // P_verGain (subset of P_ver with preScore != null) = [(50, 92)] => |P_verGain| = 1 => avg 42.0
  assert.equal(metrics.verificationGainSampleCount, 1);
  assert.equal(metrics.averageVerificationGain, 42);
});

test('Bundle 1 Analytics: returns null (never 0) when denominators are empty', () => {
  const onlyOpen = computeRemediationEffectiveness([
    { status: 'active', preScore: 40, postScore: null },
    { status: 'in_progress', preScore: 50, postScore: null },
    {
      status: 'completed',
      closureType: 'manual_teacher_completed',
      hasCompletedRemediationSession: false,
      preScore: 30,
      postScore: 90,
    },
  ]);

  assert.equal(onlyOpen.activePlans, 2);
  assert.equal(onlyOpen.completedPlans, 1);
  assert.equal(onlyOpen.manualTeacherCompletedCount, 1);
  assert.equal(onlyOpen.evaluatedRemediationPlansCount, 0);
  assert.equal(onlyOpen.averagePreScore, null);
  assert.equal(onlyOpen.averagePostScore, null);
  assert.equal(onlyOpen.averageMasteryGain, null);
  assert.equal(onlyOpen.averageVerificationScore, null);
  assert.equal(onlyOpen.averageVerificationGain, null);
});

test('Bundle 1 Validation: parseValidatedScore enforces [0, 100] and rejects invalid/out-of-range inputs', () => {
  assert.equal(parseValidatedScore(null, 'preScore'), null);
  assert.equal(parseValidatedScore(undefined, 'preScore'), null);
  assert.equal(parseValidatedScore(0, 'preScore'), '0.00');
  assert.equal(parseValidatedScore(100, 'postScore'), '100.00');
  assert.equal(parseValidatedScore('85.5', 'verificationScore'), '85.50');

  for (const invalid of [-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY, '', 'abc', true]) {
    assert.throws(
      () => parseValidatedScore(invalid, 'preScore'),
      (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
    );
  }
});

test('Bundle 1 Validation: blocks writing pending status and validates plan types & status-closure matrix', () => {
  assert.equal(assertValidPlanType('remediation'), 'remediation');
  assert.equal(assertValidPlanType('reinforcement'), 'reinforcement');
  assert.equal(assertValidPlanType('enrichment'), 'enrichment');
  assert.throws(() => assertValidPlanType('unknown_type'), DomainValidationError);

  assert.equal(assertWritableRemediationStatus('active'), 'active');
  assert.equal(assertWritableRemediationStatus('in_progress'), 'in_progress');
  assert.equal(assertWritableRemediationStatus('completed'), 'completed');
  assert.equal(assertWritableRemediationStatus('dismissed'), 'dismissed');
  assert.throws(
    () => assertWritableRemediationStatus('pending'),
    (err: unknown) =>
      err instanceof DomainValidationError && err.code === 'PENDING_STATUS_FORBIDDEN'
  );

  // Valid pairs
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'active',
      closureType: null,
      postScore: null,
      verificationScore: null,
    })
  );
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'completed',
      closureType: 'remediation_completed',
      postScore: '85.00',
      verificationScore: null,
    })
  );
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'completed',
      closureType: 'remediation_and_verified',
      postScore: '85.00',
      verificationScore: '92.00',
    })
  );
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'completed',
      closureType: 'independent_verification_only',
      postScore: null,
      verificationScore: '90.00',
    })
  );
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'completed',
      closureType: 'manual_teacher_completed',
      postScore: null,
      verificationScore: null,
    })
  );
  assert.doesNotThrow(() =>
    assertValidPlanStatusClosure({
      status: 'dismissed',
      closureType: 'dismissed_by_staff',
      postScore: null,
      verificationScore: null,
    })
  );

  // Contradictory pairs MUST throw
  assert.throws(
    () =>
      assertValidPlanStatusClosure({
        status: 'active',
        closureType: 'remediation_completed',
        postScore: '85.00',
        verificationScore: null,
      }),
    DomainValidationError
  );
  assert.throws(
    () =>
      assertValidPlanStatusClosure({
        status: 'completed',
        closureType: 'remediation_completed',
        postScore: null,
        verificationScore: null,
      }),
    DomainValidationError
  );
  assert.throws(
    () =>
      assertValidPlanStatusClosure({
        status: 'completed',
        closureType: 'independent_verification_only',
        postScore: '80.00',
        verificationScore: '90.00',
      }),
    DomainValidationError
  );
  assert.throws(
    () =>
      assertValidPlanStatusClosure({
        status: 'dismissed',
        closureType: 'manual_teacher_completed',
        postScore: null,
        verificationScore: null,
      }),
    DomainValidationError
  );
});

test('Bundle 1 Validation: mandatory UUID v4 idempotencyKey and deterministic request fingerprinting', () => {
  const key = crypto.randomUUID();
  assert.equal(assertMandatoryIdempotencyKey(key.toUpperCase()), key.toLowerCase());

  for (const bad of [undefined, null, '', 'not-a-uuid', '12345678-1234-1234-1234-1234567890ab']) {
    assert.throws(
      () => assertMandatoryIdempotencyKey(bad),
      (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
    );
  }

  const fp1 = computeDispatchRequestFingerprint({ b: 2, a: 1, nested: { y: 'y', x: 'x' } });
  const fp2 = computeDispatchRequestFingerprint({ a: 1, nested: { x: 'x', y: 'y' }, b: 2 });
  const fp3 = computeDispatchRequestFingerprint({ a: 1, nested: { x: 'changed', y: 'y' }, b: 2 });
  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);
});
