import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagnosticGapMap,
  classifyReviewDueStatus,
  computeNextSpacedReview,
  evaluateSentenceLabInflection,
  evaluateSentenceLabRoleTagging,
  generateCertificateCode,
  isEligibleForUnitCertificate,
  SENTENCE_LAB_EXERCISES,
} from '../src/shared/competitiveFeatures.ts';

test('Diagnostic Placement: builds personal gap map with strengths, gaps, and prioritized remediation path', () => {
  const gapMap = buildDiagnosticGapMap([
    {
      skillId: 1,
      skillCode: 'GR-FAIL-02',
      skillTitle: 'الفاعل اسم ظاهر',
      microSkillTag: 'ف-2',
      isCorrect: true,
    },
    {
      skillId: 2,
      skillCode: 'GR-FAIL-05',
      skillTitle: 'الفاعل ضمير مستتر',
      microSkillTag: 'ف-5',
      isCorrect: false,
    },
    {
      skillId: 3,
      skillCode: 'GR-FAIL-06',
      skillTitle: 'تمييز الفاعل من المفعول به',
      microSkillTag: 'ف-6',
      isCorrect: false,
    },
  ]);

  assert.equal(gapMap.overallScore, 33);
  assert.deepEqual(
    gapMap.strengths.map((s) => s.skillId),
    [1]
  );
  assert.deepEqual(
    gapMap.gaps.map((s) => s.skillId),
    [2, 3]
  );
  assert.deepEqual(gapMap.recommendedSkillIds, [2, 3]);
  assert.match(gapMap.summaryAr, /الفاعل اسم ظاهر/);
  assert.match(gapMap.summaryAr, /الفاعل ضمير مستتر/);
});

test('Spaced Repetition: advances stages 3 -> 10 -> 30 -> 60 days on pass and resets to 3 days on fail', () => {
  const baseNow = new Date('2026-01-01T00:00:00.000Z');

  const stage2 = computeNextSpacedReview({
    currentStage: 1,
    consecutivePasses: 0,
    retentionScore: 90,
    passed: true,
    now: baseNow,
  });
  assert.equal(stage2.nextStage, 2);
  assert.equal(stage2.nextIntervalDays, 10);
  assert.equal(stage2.status, 'scheduled');

  const stage3 = computeNextSpacedReview({
    currentStage: 2,
    consecutivePasses: 1,
    retentionScore: 95,
    passed: true,
    now: baseNow,
  });
  assert.equal(stage3.nextStage, 3);
  assert.equal(stage3.nextIntervalDays, 30);

  const completed = computeNextSpacedReview({
    currentStage: 4,
    consecutivePasses: 3,
    retentionScore: 100,
    passed: true,
    now: baseNow,
  });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.nextIntervalDays, 60);

  const reset = computeNextSpacedReview({
    currentStage: 3,
    consecutivePasses: 2,
    retentionScore: 95,
    passed: false,
    now: baseNow,
  });
  assert.equal(reset.nextStage, 1);
  assert.equal(reset.nextIntervalDays, 3);
  assert.equal(reset.nextConsecutivePasses, 0);

  const overdue = classifyReviewDueStatus('2025-12-30T00:00:00.000Z', 'scheduled', baseNow);
  assert.equal(overdue.state, 'due_now');
});

test('Mastery Certificates: generates valid ASIP verification codes and enforces unit mastery eligibility', () => {
  const code = generateCertificateCode();
  assert.match(code, /^ASIP-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  assert.equal(
    isEligibleForUnitCertificate({
      examVerified: true,
      verifiedMicroSkillsCount: 3,
      totalMicroSkillsCount: 8,
    }),
    true
  );

  assert.equal(
    isEligibleForUnitCertificate({
      examVerified: false,
      verifiedMicroSkillsCount: 7,
      totalMicroSkillsCount: 8,
    }),
    false
  );

  assert.equal(
    isEligibleForUnitCertificate({
      examVerified: false,
      verifiedMicroSkillsCount: 8,
      totalMicroSkillsCount: 8,
    }),
    true
  );
});

test('Interactive Sentence Lab: grades Arabic visual role tagging and inflection marks accurately', () => {
  assert.equal(SENTENCE_LAB_EXERCISES.length, 86);

  // SLAB-04: أكلَ التفاحةَ الطفلُ (object precedes subject)
  const perfectRoles = evaluateSentenceLabRoleTagging('SLAB-04', {
    0: 'verb',
    1: 'object',
    2: 'subject',
  });
  assert.equal(perfectRoles.isCorrect, true);
  assert.equal(perfectRoles.scoreAwarded, 100);

  const swappedRoles = evaluateSentenceLabRoleTagging('SLAB-04', {
    0: 'verb',
    1: 'subject',
    2: 'object',
  });
  assert.equal(swappedRoles.isCorrect, false);
  assert.equal(swappedRoles.correctTokens, 1);

  // SLAB-02: أنجزَ المهندسانِ المشروعَ -> alif for dual subject
  const correctInflection = evaluateSentenceLabInflection('SLAB-02', 'alif');
  assert.equal(correctInflection.isCorrect, true);
  assert.equal(correctInflection.scoreAwarded, 100);

  const wrongInflection = evaluateSentenceLabInflection('SLAB-02', 'damma');
  assert.equal(wrongInflection.isCorrect, false);
});
