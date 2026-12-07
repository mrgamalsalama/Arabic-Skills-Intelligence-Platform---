import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERROR_TYPES,
  QUESTION_TYPES,
  canPublishQuestion,
} from '../src/shared/questions.ts';
import {
  evaluateStudentResponse,
  normalizeArabicText,
  type QuestionRubric,
} from '../src/shared/grading.ts';

test('Phase 3: supports all 10 required Arabic question types and 7 diagnostic error types', () => {
  assert.equal(QUESTION_TYPES.length, 10);
  assert.equal(ERROR_TYPES.length, 7);
});

test('Phase 3: Human Review & Approval Gate blocks unapproved and AI-generated unreviewed publishing', () => {
  // Pending review must be blocked
  const pendingCheck = canPublishQuestion({
    reviewStatus: 'pending_review',
    aiGenerated: false,
    reviewedByUserId: 1,
  });
  assert.equal(pendingCheck.allowed, false);

  // AI-generated without human reviewer must ALWAYS be blocked even if status were approved
  const aiWithoutReviewer = canPublishQuestion({
    reviewStatus: 'approved',
    aiGenerated: true,
    reviewedByUserId: null,
  });
  assert.equal(aiWithoutReviewer.allowed, false);

  // AI-generated WITH explicit human reviewer approval is allowed
  const aiWithReviewer = canPublishQuestion({
    reviewStatus: 'approved',
    aiGenerated: true,
    reviewedByUserId: 42,
  });
  assert.equal(aiWithReviewer.allowed, true);

  // Needs revision / rejected must be blocked
  assert.equal(
    canPublishQuestion({
      reviewStatus: 'needs_revision',
      aiGenerated: false,
      reviewedByUserId: 1,
    }).allowed,
    false
  );
  assert.equal(
    canPublishQuestion({
      reviewStatus: 'rejected',
      aiGenerated: false,
      reviewedByUserId: 1,
    }).allowed,
    false
  );
});

test('Phase 3: normalizeArabicText respects strict vs lenient Arabic orthography', () => {
  // Diacritics & tatweel are stripped in both modes
  assert.equal(normalizeArabicText('  سُـؤال  ', { strictOrthography: true }), 'سؤال');

  // Strict orthography preserves hamza and ta marbuta differences
  assert.notEqual(
    normalizeArabicText('ساحة', { strictOrthography: true }),
    normalizeArabicText('ساحه', { strictOrthography: true })
  );
  assert.notEqual(
    normalizeArabicText('أحمد', { strictOrthography: true }),
    normalizeArabicText('احمد', { strictOrthography: true })
  );

  // Lenient mode normalizes hamza/ta marbuta/alif maqsura for non-spelling skills
  assert.equal(
    normalizeArabicText('أحمد', { strictOrthography: false }),
    normalizeArabicText('احمد', { strictOrthography: false })
  );
  assert.equal(
    normalizeArabicText('ساحة', { strictOrthography: false }),
    normalizeArabicText('ساحه', { strictOrthography: false })
  );
});

test('Phase 3: deterministic grading for MCQ and Error Spotting extracts distractor error diagnostics', () => {
  const options = [
    {
      optionKey: 'A',
      optionText: 'حال منصوبة',
      isCorrect: false,
      distractorErrorType: 'discrimination_error',
      feedbackText: 'الفرق بين الحال والتمييز هو دلالة الجمود والإبهام.',
    },
    {
      optionKey: 'B',
      optionText: 'تمييز منصوب',
      isCorrect: true,
      distractorErrorType: null,
      feedbackText: 'إجابة دقيقة!',
    },
  ];

  const correctRes = evaluateStudentResponse({
    questionType: 'mcq',
    answerKey: { correctOptionKey: 'B' },
    options,
    submittedAnswer: { selectedOptionKey: 'B' },
  });
  assert.equal(correctRes.isCorrect, true);
  assert.equal(correctRes.scoreAwarded, 100);
  assert.equal(correctRes.detectedErrorType, null);

  const wrongRes = evaluateStudentResponse({
    questionType: 'mcq',
    answerKey: { correctOptionKey: 'B' },
    options,
    submittedAnswer: { selectedOptionKey: 'A' },
  });
  assert.equal(wrongRes.isCorrect, false);
  assert.equal(wrongRes.scoreAwarded, 0);
  assert.equal(wrongRes.detectedErrorType, 'discrimination_error');
});

test('Phase 3: fill_blank strictOrthography flags orthographic_linguistic_error on ta marbuta / hamza mistakes', () => {
  // Exact spelling succeeds
  const exact = evaluateStudentResponse({
    questionType: 'fill_blank',
    answerKey: { acceptedAnswers: ['ساحة'], strictOrthography: true },
    expectedErrorType: 'orthographic_linguistic_error',
    submittedAnswer: { text: 'سَاحَة' },
  });
  assert.equal(exact.isCorrect, true);
  assert.equal(exact.scoreAwarded, 100);

  // Missing two dots on ta marbuta triggers specific orthographic error diagnosis
  const typo = evaluateStudentResponse({
    questionType: 'fill_blank',
    answerKey: { acceptedAnswers: ['ساحة'], strictOrthography: true },
    expectedErrorType: 'concept_misunderstanding',
    submittedAnswer: { text: 'ساحه' },
  });
  assert.equal(typo.isCorrect, false);
  assert.equal(typo.detectedErrorType, 'orthographic_linguistic_error');
});

test('Phase 3: deterministic grading for ordering, matching, and classification computes partial and full scores', () => {
  const orderFull = evaluateStudentResponse({
    questionType: 'ordering',
    answerKey: { correctOrder: ['1', '2', '3', '4'] },
    submittedAnswer: { orderedKeys: ['1', '2', '3', '4'] },
  });
  assert.equal(orderFull.isCorrect, true);
  assert.equal(orderFull.scoreAwarded, 100);

  const orderPartial = evaluateStudentResponse({
    questionType: 'ordering',
    answerKey: { correctOrder: ['1', '2', '3', '4'] },
    submittedAnswer: { orderedKeys: ['1', '3', '2', '4'] },
  });
  assert.equal(orderPartial.isCorrect, false);
  assert.equal(orderPartial.scoreAwarded, 50);

  const matchRes = evaluateStudentResponse({
    questionType: 'matching',
    answerKey: { correctPairs: { L1: 'R3', L2: 'R1', L3: 'R2' } },
    submittedAnswer: { pairs: { L1: 'R3', L2: 'R1', L3: 'R2' } },
  });
  assert.equal(matchRes.isCorrect, true);
  assert.equal(matchRes.scoreAwarded, 100);

  const classWrong = evaluateStudentResponse({
    questionType: 'classification',
    answerKey: { correctCategories: { I1: 'noun', I2: 'verb' } },
    submittedAnswer: { classifications: { I1: 'noun', I2: 'noun' } },
  });
  assert.equal(classWrong.isCorrect, false);
  assert.equal(classWrong.scoreAwarded, 50);
  assert.equal(classWrong.detectedErrorType, 'discrimination_error');
});

test('Phase 3: open-ended short_answer and free_writing use Rubric criteria and honor requiresHumanReview', () => {
  const rubric: QuestionRubric = {
    maxScore: 100,
    passingScore: 70,
    requiresHumanReview: false,
    criteria: [
      {
        name: 'تحديد نوع الاستعارة',
        description: 'ذكر أنها مكنية',
        maxPoints: 50,
        keywords: ['مكنية'],
      },
      {
        name: 'توضيح المحذوف',
        description: 'ذكر حذف الإنسان والقرينة',
        maxPoints: 50,
        keywords: ['إنسان', 'حدثنا'],
      },
    ],
  };

  const shortPass = evaluateStudentResponse({
    questionType: 'short_answer',
    answerKey: { modelAnswer: 'استعارة مكنية' },
    rubric,
    submittedAnswer: { text: 'هي استعارة مكنية لأنه حذف الإنسان وأبقى لازمة حدثنا.' },
  });
  assert.equal(shortPass.isCorrect, true);
  assert.equal(shortPass.scoreAwarded, 100);
  assert.equal(shortPass.requiresHumanReview, false);
  assert.equal(shortPass.rubricBreakdown?.length, 2);

  // free_writing ALWAYS routes to human review even when Rubric score is 100%
  const freeWriting = evaluateStudentResponse({
    questionType: 'free_writing',
    answerKey: { modelAnswer: 'فقرة نموذجية' },
    rubric: { ...rubric, requiresHumanReview: false },
    submittedAnswer: { text: 'استعارة مكنية شبّه فيها التاريخ بإنسان يتحدث إلينا.' },
  });
  assert.equal(freeWriting.requiresHumanReview, true);
  assert.equal(freeWriting.scoreAwarded, 100);
});
