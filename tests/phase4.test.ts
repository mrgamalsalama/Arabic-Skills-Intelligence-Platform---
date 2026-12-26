import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSkillMasteryMetrics,
  computeNextDifficulty,
  diagnoseErrorPattern,
  evaluateVerificationSessionPass,
  sanitizeQuestionForStudent,
  type AdaptiveResponseSignal,
} from '../src/shared/mastery.ts';

test('Phase 4: Adaptive Engine ramps difficulty up on consecutive unassisted mastery and down on repeated errors', () => {
  // Two consecutive unassisted correct answers -> step UP from 2 to 3
  const up = computeNextDifficulty({
    currentDifficulty: 2,
    sessionType: 'practice',
    recentSessionResponses: [
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 2,
        questionType: 'mcq',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'practice',
      },
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 2,
        questionType: 'fill_blank',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'practice',
      },
    ],
  });
  assert.equal(up.nextDifficulty, 3);
  assert.equal(up.direction, 'up');

  // Two consecutive errors -> step DOWN from 3 to 2
  const down = computeNextDifficulty({
    currentDifficulty: 3,
    sessionType: 'practice',
    recentSessionResponses: [
      {
        isCorrect: false,
        scoreAwarded: 0,
        difficultyLevel: 3,
        questionType: 'mcq',
        hintsUsedCount: 0,
        errorType: 'rule_application',
        sessionType: 'practice',
      },
      {
        isCorrect: false,
        scoreAwarded: 0,
        difficultyLevel: 3,
        questionType: 'error_spotting',
        hintsUsedCount: 1,
        errorType: 'rule_application',
        sessionType: 'practice',
      },
    ],
  });
  assert.equal(down.nextDifficulty, 2);
  assert.equal(down.direction, 'down');
});

test('Phase 4: Error Diagnosis detects recurring error patterns and recommends prerequisite review when foundational', () => {
  const diag = diagnoseErrorPattern({
    hasPrerequisiteSkill: true,
    recentResponses: [
      {
        isCorrect: false,
        scoreAwarded: 0,
        difficultyLevel: 2,
        questionType: 'mcq',
        hintsUsedCount: 0,
        errorType: 'prerequisite_gap',
        sessionType: 'practice',
      },
      {
        isCorrect: false,
        scoreAwarded: 0,
        difficultyLevel: 1,
        questionType: 'true_false',
        hintsUsedCount: 1,
        errorType: 'prerequisite_gap',
        sessionType: 'practice',
      },
    ],
  });

  assert.equal(diag.shouldTriggerRemediation, true);
  assert.equal(diag.dominantErrorType, 'prerequisite_gap');
  assert.equal(diag.recommendPrerequisiteReview, true);
  assert.ok(diag.guidanceAr && diag.guidanceAr.length > 10);
});

test('Phase 4: Verified Mastery NEVER grants verified status from practice alone when verificationRequired is true', () => {
  const practiceResponses: AdaptiveResponseSignal[] = [
    {
      isCorrect: true,
      scoreAwarded: 100,
      difficultyLevel: 2,
      questionType: 'mcq',
      hintsUsedCount: 0,
      errorType: null,
      sessionType: 'practice',
    },
    {
      isCorrect: true,
      scoreAwarded: 100,
      difficultyLevel: 3,
      questionType: 'fill_blank',
      hintsUsedCount: 0,
      errorType: null,
      sessionType: 'practice',
    },
    {
      isCorrect: true,
      scoreAwarded: 100,
      difficultyLevel: 3,
      questionType: 'error_spotting',
      hintsUsedCount: 0,
      errorType: null,
      sessionType: 'practice',
    },
    {
      isCorrect: true,
      scoreAwarded: 100,
      difficultyLevel: 4,
      questionType: 'mcq',
      hintsUsedCount: 0,
      errorType: null,
      sessionType: 'practice',
    },
  ];

  const criteria = {
    minMasteryScore: 85,
    minAttempts: 4,
    minQuestionTypes: 2,
    verificationRequired: true,
  };

  // Even with 100% practice score across 3 question types, status becomes 'candidate', NOT 'verified'!
  const candidateMetrics = calculateSkillMasteryMetrics({
    responses: practiceResponses,
    criteria,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });
  assert.equal(candidateMetrics.masteryScore, 100);
  assert.equal(candidateMetrics.verificationStatus, 'candidate');
  assert.equal(candidateMetrics.verifiedNow, false);
  assert.ok(
    candidateMetrics.confidenceLevel <= 75,
    `Single-session practice confidenceLevel (${candidateMetrics.confidenceLevel}) must not exceed 75%`
  );

  // Passing independent verification promotes to 'verified' and boosts confidence
  const verifiedMetrics = calculateSkillMasteryMetrics({
    responses: practiceResponses,
    criteria,
    previousStatus: 'candidate',
    verificationSessionPassed: true,
  });
  assert.equal(verifiedMetrics.verificationStatus, 'verified');
  assert.equal(verifiedMetrics.verifiedNow, true);
  assert.ok(verifiedMetrics.confidenceLevel > candidateMetrics.confidenceLevel);
  assert.equal(verifiedMetrics.nextReviewDays, 3);
});

test('Phase 4: Independent Verification Session requires >= 80% score and zero hints', () => {
  const passCheck = evaluateVerificationSessionPass({
    targetQuestionCount: 3,
    sessionResponses: [
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 3,
        questionType: 'mcq',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'verification',
      },
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 3,
        questionType: 'fill_blank',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'verification',
      },
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 4,
        questionType: 'error_spotting',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'verification',
      },
    ],
  });
  assert.equal(passCheck.passed, true);
  assert.equal(passCheck.averageScore, 100);

  // Using even 1 hint invalidates independent verification
  const hintUsedCheck = evaluateVerificationSessionPass({
    targetQuestionCount: 3,
    sessionResponses: [
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 3,
        questionType: 'mcq',
        hintsUsedCount: 1,
        errorType: null,
        sessionType: 'verification',
      },
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 3,
        questionType: 'fill_blank',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'verification',
      },
      {
        isCorrect: true,
        scoreAwarded: 100,
        difficultyLevel: 4,
        questionType: 'error_spotting',
        hintsUsedCount: 0,
        errorType: null,
        sessionType: 'verification',
      },
    ],
  });
  assert.equal(hintUsedCheck.passed, false);
});

test('Phase 4 Security: sanitizeQuestionForStudent strips ALL answer keys, isCorrect flags, and hints in verification', () => {
  const safeMcq = sanitizeQuestionForStudent({
    id: 99,
    skillId: 9,
    questionText: 'سؤال تجريبي',
    questionType: 'mcq',
    difficultyLevel: 3,
    expectedTimeSec: 45,
    gradeBand: '4-6',
    hints: ['تلميح سري ١', 'تلميح سري ٢'],
    answerKeyJson: { correctOptionKey: 'B' },
    options: [
      { optionKey: 'A', optionText: 'خيار أ', sortOrder: 1 },
      { optionKey: 'B', optionText: 'خيار ب', sortOrder: 2 },
    ],
    hintsAllowed: false,
  });

  const serialized = JSON.stringify(safeMcq);
  assert.equal(serialized.includes('correctOptionKey'), false);
  assert.equal(serialized.includes('تلميح سري'), false);
  assert.equal(safeMcq.totalHintsCount, 0);
  assert.equal(safeMcq.hintsAllowed, false);

  const safeMatch = sanitizeQuestionForStudent({
    id: 100,
    skillId: 6,
    questionText: 'سؤال توصيل',
    questionType: 'matching',
    difficultyLevel: 2,
    expectedTimeSec: 45,
    gradeBand: '4-6',
    hints: ['تلميح'],
    answerKeyJson: {
      leftItems: [{ key: 'L1', text: 'الشجاعة' }],
      rightItems: [{ key: 'R1', text: 'الجبن' }],
      correctPairs: { L1: 'R1' },
    },
    options: [],
    hintsAllowed: true,
  });

  const matchStr = JSON.stringify(safeMatch);
  assert.equal(matchStr.includes('correctPairs'), false);
  assert.equal(safeMatch.matching?.leftItems.length, 1);
  assert.equal(safeMatch.totalHintsCount, 1);
});
