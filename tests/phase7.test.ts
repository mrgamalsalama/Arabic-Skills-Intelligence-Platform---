import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStudentTutorPrompt,
  buildTeacherSummaryPrompt,
  canUseAiTutorInSession,
  mapGeminiErrorToArabic,
  validateAndNormalizeAiQuestionDraft,
} from '../src/shared/aiTutor.ts';

test('Phase 7: AI Tutor is strictly blocked in independent verification sessions', () => {
  assert.equal(canUseAiTutorInSession('verification'), false);
  assert.equal(canUseAiTutorInSession('practice'), true);
  assert.equal(canUseAiTutorInSession('remediation'), true);
  assert.equal(canUseAiTutorInSession('enrichment'), true);
  assert.equal(canUseAiTutorInSession(null), true);
});

test('Phase 7: Student hint prompt forbids revealing final answer keys and enforces non-grading boundary', () => {
  const { systemInstruction, prompt } = buildStudentTutorPrompt({
    skillCode: 'ORT-4-01',
    skillTitle: 'الهمزة المتوسطة على واو',
    skillDescription: 'كتابة الهمزة المتوسطة المضمومة أو المسبوقة بضم',
    subjectNameAr: 'الإملاء',
    explanationContent: 'تُكتب الهمزة المتوسطة على واو إذا كانت الضمة أقوى الحركتين.',
    minGrade: 4,
    maxGrade: 6,
    feedbackType: 'hint',
    questionText: 'اختر الرسم الإملائي الصحيح لكلمة (مُؤْمِن).',
    errorType: 'orthographic_linguistic_error',
  });

  assert.match(systemInstruction, /ممنوع تمامًا كشف الإجابة النهائية/);
  assert.match(systemInstruction, /لا تمنح درجات/);
  assert.match(prompt, /ORT-4-01/);
  assert.match(prompt, /الإملاء/);
});

test('Phase 7: Teacher classroom diagnostic summary prompt includes live classroom metrics without inventing data', () => {
  const { systemInstruction, prompt } = buildTeacherSummaryPrompt({
    classroomName: 'الرابع أ',
    gradeLevel: 4,
    studentsCount: 24,
    studentsNeedingIntervention: 5,
    averageMasteryScore: 68,
    verifiedSkillsTotal: 19,
    activeRemediationPlansCount: 4,
    topSkillGaps: [
      {
        skillCode: 'GRM-4-01',
        skillTitle: 'الجملة الاسمية: المبتدأ والخبر',
        averageMasteryScore: 52,
        foundationNeededCount: 4,
        dominantErrorType: 'rule_application',
      },
    ],
    topErrorPatterns: [
      {
        errorType: 'rule_application',
        occurrences: 14,
        affectedStudentsCount: 7,
      },
    ],
  });

  assert.match(systemInstruction, /دون اختلاق بيانات/);
  assert.match(prompt, /الرابع أ/);
  assert.match(prompt, /GRM-4-01/);
  assert.match(prompt, /68%/);
});

test('Phase 7: AI question draft validator enforces mandatory Human Review Gate and rejects invalid answer keys', () => {
  const validDraft = validateAndNormalizeAiQuestionDraft(
    {
      questionText: 'أي جملة مما يلي تبدأ بمبتدأ مرفوع بالواو لأنه جمع مذكر سالم؟',
      explanation: 'جمع المذكر السالم يُرفع بالواو عند وقوعه مبتدأ.',
      rationaleCorrect: 'المعلمون مبتدأ مرفوع وعلامة رفعه الواو.',
      expectedErrorType: 'rule_application',
      commonWrongReasons: ['الخلط بين علامات الرفع الأصلية والفرعية'],
      hints: ['ابحث عن جمع مذكر سالم في بداية الجملة.', 'علامة رفع جمع المذكر السالم هي الواو.'],
      expectedTimeSec: 40,
      options: [
        {
          optionKey: 'A',
          optionText: 'المعلمون مخلصون في عملهم.',
          isCorrect: true,
          feedbackText: 'أحسنت! المعلمون مبتدأ مرفوع بالواو.',
        },
        {
          optionKey: 'B',
          optionText: 'المعلمين مخلصون في عملهم.',
          isCorrect: false,
          distractorErrorType: 'rule_application',
          feedbackText: 'الياء علامة نصب وجر وليست علامة رفع.',
        },
        {
          optionKey: 'C',
          optionText: 'يكتب الطالب الدرس.',
          isCorrect: false,
          distractorErrorType: 'discrimination_error',
          feedbackText: 'هذه جملة فعلية تبدأ بفعل.',
        },
        {
          optionKey: 'D',
          optionText: 'الطالب مجتهد.',
          isCorrect: false,
          distractorErrorType: 'concept_misunderstanding',
          feedbackText: 'الطالب مفرد مرفوع بالضمة وليس جمع مذكر سالم.',
        },
      ],
    },
    { questionType: 'mcq', difficultyLevel: 3, gradeBand: '4-6' }
  );

  assert.equal(validDraft.aiGenerated, true);
  assert.equal(validDraft.reviewStatus, 'pending_review');
  assert.equal(validDraft.publishStatus, 'draft');
  assert.equal(validDraft.answerKeyJson.correctOptionKey, 'A');
  assert.equal(validDraft.options.length, 4);

  // Must reject draft with 0 or multiple correct options
  assert.throws(() =>
    validateAndNormalizeAiQuestionDraft(
      {
        questionText: 'سؤال تجريبي غير مكتمل المفاتيح',
        explanation: 'تفسير كافٍ للتجربة الاختبارية',
        options: [
          { optionKey: 'A', optionText: 'خيار 1', isCorrect: true },
          { optionKey: 'B', optionText: 'خيار 2', isCorrect: true },
          { optionKey: 'C', optionText: 'خيار 3', isCorrect: false },
        ],
      },
      { questionType: 'mcq', difficultyLevel: 2, gradeBand: '4-6' }
    )
  );
});

test('Phase 7: Gemini error mapper returns honest actionable Arabic messages without faking success', () => {
  const missing = mapGeminiErrorToArabic(new Error('GEMINI_API_KEY_MISSING'));
  assert.equal(missing.status, 503);
  assert.match(missing.message, /Settings > Secrets/);

  const invalidKey = mapGeminiErrorToArabic(new Error('403 API_KEY_INVALID'));
  assert.equal(invalidKey.status, 502);
  assert.match(invalidKey.message, /Gemini API/);

  const quota = mapGeminiErrorToArabic(new Error('429 RESOURCE_EXHAUSTED'));
  assert.equal(quota.status, 429);
  assert.match(quota.message, /للحد الأقصى/);
});
