import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL_DEFAULT_SKILL_UNITS } from '../src/repositories/skillUnitsSeed.ts';
import { evaluateStudentResponse } from '../src/shared/grading.ts';
import {
  BANK_PRODUCTION_STAGES,
  computeArabicQuestionFingerprint,
  computeArabicSimilarity,
  computeSkillMatrixGap,
  MATRIX_DIFFICULTY_TARGETS,
  MATRIX_TYPE_TARGETS,
  normalizeArabicForFingerprint,
  pickNonRepeatingAdaptiveQuestion,
  resolveProductionStageForUnit,
  runArabicQuestionQaGate,
  TARGET_QUESTIONS_PER_SKILL,
  type StudentQuestionHistoryEntry,
} from '../src/shared/questionBankQa.ts';

describe('محرك عمق بنك الأسئلة (25 سؤالًا / مهارة) والفحص اللغوي ومنع التكرار', () => {
  it('يوزّع جميع الوحدات الـ 50 بالضبط على المراحل الخمس بإجمالي مستهدف 10,000 سؤال', () => {
    assert.equal(TARGET_QUESTIONS_PER_SKILL, 25);
    assert.equal(BANK_PRODUCTION_STAGES.length, 5);

    const typeSum = Object.values(MATRIX_TYPE_TARGETS).reduce((a, b) => a + b, 0);
    const diffSum = Object.values(MATRIX_DIFFICULTY_TARGETS).reduce((a, b) => a + b, 0);
    assert.equal(typeSum, 25);
    assert.equal(diffSum, 25);

    const countsByStage = new Map<string, number>();
    for (const unit of ALL_DEFAULT_SKILL_UNITS) {
      const stage = resolveProductionStageForUnit(unit.subjectCode, unit.unitCode);
      countsByStage.set(stage, (countsByStage.get(stage) ?? 0) + 1);
    }

    assert.deepEqual(Object.fromEntries(countsByStage), {
      stage_1_reading_spelling: 11,
      stage_2_grammar_core: 10,
      stage_3_grammar_adv_morph: 13,
      stage_4_writing_vocab: 9,
      stage_5_listening_rhetoric: 7,
    });

    const totalUnits = Array.from(countsByStage.values()).reduce((a, b) => a + b, 0);
    assert.equal(totalUnits, 50);
    assert.equal(totalUnits * 8 * TARGET_QUESTIONS_PER_SKILL, 10_000);
  });

  it('يحسب فجوة مصفوفة الـ 25 سؤالًا ويقترح دفعات متوازنة الأنماط والصعوبة', () => {
    const existing = [
      { questionType: 'mcq', difficultyLevel: 1, reviewStatus: 'approved', publishStatus: 'published' },
      { questionType: 'mcq', difficultyLevel: 2, reviewStatus: 'approved', publishStatus: 'published' },
      { questionType: 'fill_blank', difficultyLevel: 2, reviewStatus: 'approved', publishStatus: 'published' },
      { questionType: 'true_false', difficultyLevel: 1, reviewStatus: 'pending_review', publishStatus: 'draft' },
    ];

    const gap = computeSkillMatrixGap(existing, { batchSize: 6 });
    assert.equal(gap.targetTotal, 25);
    assert.equal(gap.currentApprovedCount, 3);
    assert.equal(gap.currentPendingCount, 1);
    assert.equal(gap.remainingToTarget, 22);
    assert.equal(gap.byType.mcq.missing, 8);
    assert.equal(gap.byType.fill_blank.missing, 3);
    assert.equal(gap.byType.error_spotting.missing, 4);
    assert.equal(gap.byType.classification.missing, 3);
    assert.equal(gap.nextBatchSlots.length, 6);

    // Next batch should cover diverse types (not all MCQ)
    const uniqueTypes = new Set(gap.nextBatchSlots.map((s) => s.questionType));
    assert.ok(uniqueTypes.size >= 4, 'الدفعة المقترحة يجب أن تتنوع عبر 4 أنماط على الأقل');

    // When 25 active questions exist, nextBatchSlots must be empty
    const full25 = Array.from({ length: 25 }, (_, i) => ({
      questionType: i < 10 ? 'mcq' : i < 14 ? 'true_false' : i < 18 ? 'fill_blank' : i < 22 ? 'error_spotting' : 'classification',
      difficultyLevel: (i % 4) + 1,
      reviewStatus: 'approved',
      publishStatus: 'published',
    }));
    const fullGap = computeSkillMatrixGap(full25, { batchSize: 6 });
    assert.equal(fullGap.remainingToTarget, 0);
    assert.equal(fullGap.completionPercent, 100);
    assert.equal(fullGap.nextBatchSlots.length, 0);
  });

  it('يرصد البصمة الحتمية والتكرار الدلالي رغم اختلاف التشكيل أو الهمزات', () => {
    const a = 'اختر الإعرابَ الصحيحَ لكلمةِ «الطالبُ» في جملةِ: كتبَ الطالبُ الدرسَ.';
    const b = 'اختر الاعراب الصحيح لكلمه الطالب في جمله كتب الطالب الدرس';
    const c = 'حدّد نوعَ التاءِ في آخرِ كلمةِ «شجرة» عند الوقفِ عليها بالسكون.';

    assert.equal(normalizeArabicForFingerprint(a), normalizeArabicForFingerprint(b));
    assert.equal(computeArabicQuestionFingerprint(a), computeArabicQuestionFingerprint(b));
    assert.equal(computeArabicSimilarity(a, b), 1);

    const simDistinct = computeArabicSimilarity(a, c);
    assert.ok(simDistinct < 0.25, `التشابه بين سؤالين مختلفين يجب أن يكون منخفضًا (${simDistinct})`);
  });

  it('يجيز الأسئلة الموضوعية السليمة (بما فيها التصنيف المتطابق مع محرك التصحيح) ويمنع الأخطاء البنيوية', () => {
    const validMcq = runArabicQuestionQaGate(
      {
        questionText: 'ما علامةُ رفعِ الفاعلِ في الجملةِ الآتية: «نجحَ المجتهدون في الاختبارِ»؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'A' },
        explanation: 'كلمة «المجتهدون» جمع مذكر سالم، وجمع المذكر السالم يُرفع بالواو نيابةً عن الضمة.',
        rationaleCorrect: 'أحسنت! الواو هي علامة رفع جمع المذكر السالم.',
        expectedErrorType: 'rule_application',
        hintsJson: ['تأمّل نوع الكلمة من حيث العدد قبل اختيار العلامة الإعرابية.'],
        gradeBand: '4-6',
        options: [
          { optionKey: 'A', optionText: 'الواو لأنه جمع مذكر سالم', isCorrect: true, feedbackText: 'إجابة دقيقة.' },
          { optionKey: 'B', optionText: 'الضمة لأنه اسم مفرد', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الضمة للمفرد وجمع التكسير والمؤنث السالم.' },
          { optionKey: 'C', optionText: 'الألف لأنه اسم مثنى', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الألف علامة رفع المثنى لا الجمع.' },
          { optionKey: 'D', optionText: 'الياء لأنه جمع مذكر سالم', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'الياء علامة النصب والجر لا الرفع.' },
        ],
      },
      { existingQuestionTexts: [], expectedGradeBands: ['4-6'] }
    );

    assert.equal(validMcq.passed, true);
    assert.equal(validMcq.blockingIssues.length, 0);
    assert.ok(validMcq.score >= 90);

    // Canonical classification question must pass BOTH QA gate AND deterministic grading
    const classificationAnswerKey = {
      categories: [
        { key: 'shamsiya', label: 'لام شمسية' },
        { key: 'qamariya', label: 'لام قمرية' },
      ],
      items: [
        { key: 'i1', text: 'الشمس' },
        { key: 'i2', text: 'القمر' },
        { key: 'i3', text: 'السماء' },
        { key: 'i4', text: 'الكتاب' },
      ],
      correctCategories: {
        i1: 'shamsiya',
        i2: 'qamariya',
        i3: 'shamsiya',
        i4: 'qamariya',
      },
    };

    const validClassification = runArabicQuestionQaGate(
      {
        questionText: 'صنّف الكلماتِ الآتيةَ إلى كلماتٍ تبدأ بلامٍ شمسيةٍ وأخرى بلامٍ قمريةٍ:',
        questionType: 'classification',
        difficultyLevel: 1,
        answerKeyJson: classificationAnswerKey,
        explanation: 'اللام الشمسية تُكتب ولا تُنطق ويُشدّد الحرف بعدها، أما القمرية فتُكتب وتُنطق ساكنة.',
        rationaleCorrect: 'تصنيف متقن للّامين الشمسية والقمرية.',
        expectedErrorType: 'discrimination_error',
        hintsJson: ['جرّب نطق الكلمة بصوت واضح ولاحظ هل تظهر اللام في النطق أم لا.'],
        gradeBand: '1-3',
      },
      { existingQuestionTexts: [], expectedGradeBands: ['1-3'] }
    );
    assert.equal(validClassification.passed, true);

    const gradeCheck = evaluateStudentResponse({
      questionType: 'classification',
      answerKey: classificationAnswerKey,
      submittedAnswer: {
        classifications: { i1: 'shamsiya', i2: 'qamariya', i3: 'shamsiya', i4: 'qamariya' },
      },
    });
    assert.equal(gradeCheck.isCorrect, true);
    assert.equal(gradeCheck.scoreAwarded, 100);

    // Duplicate + mastery exam with hints + code leak must all fail
    const badCandidate = runArabicQuestionQaGate(
      {
        questionText: 'ما علامة رفع الفاعل في الجملة الاتية نجح المجتهدون في الاختبار undefined',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'A' },
        explanation: 'تفسير صحيح ومناسب للقاعدة النحوية.',
        expectedErrorType: 'rule_application',
        hintsJson: ['تلميح غير مسموح في اختبار الإتقان'],
        gradeBand: '4-6',
        options: [
          { optionKey: 'A', optionText: 'الواو', isCorrect: true },
          { optionKey: 'B', optionText: 'الضمة', isCorrect: false },
          { optionKey: 'C', optionText: 'الألف', isCorrect: false },
        ],
      },
      {
        existingQuestionTexts: ['ما علامةُ رفعِ الفاعلِ في الجملةِ الآتية: «نجحَ المجتهدون في الاختبارِ»؟'],
        isUnitMasteryExam: true,
        expectedGradeBands: ['4-6'],
      }
    );
    assert.equal(badCandidate.passed, false);
    assert.ok(badCandidate.checks.some((c) => c.ruleId === 'R04_DISTRACTORS' && c.status === 'fail'));
    assert.ok(badCandidate.checks.some((c) => c.ruleId === 'R06_HINT_HYGIENE' && c.status === 'fail'));
    assert.ok(badCandidate.checks.some((c) => c.ruleId === 'R07_ANTI_DUPLICATION' && c.status === 'fail'));
    assert.ok(badCandidate.checks.some((c) => c.ruleId === 'R10_ARABIC_PURITY' && c.status === 'fail'));
  });

  it('يسحب للطالب أسئلة غير مكررة عبر الجلسات ويعيد تدوير الأسئلة المخطأ فيها أولًا بعد استنفاد البنك', () => {
    const pool = [
      { id: 1, skillId: 10, difficultyLevel: 1 },
      { id: 2, skillId: 10, difficultyLevel: 2 },
      { id: 3, skillId: 10, difficultyLevel: 2 },
      { id: 4, skillId: 10, difficultyLevel: 3 },
    ];

    // Student already answered Q1 (correct) and Q2 (wrong) in an earlier session
    const history = new Map<number, StudentQuestionHistoryEntry>([
      [1, { questionId: 1, seenCount: 1, lastSeenAtMs: 1000, lastWasCorrect: true }],
      [2, { questionId: 2, seenCount: 1, lastSeenAtMs: 2000, lastWasCorrect: false }],
    ]);

    // Target difficulty 2 -> must pick unseen Q3 (NOT previously seen Q2!)
    const firstPick = pickNonRepeatingAdaptiveQuestion({
      pool,
      excludeInCurrentSessionIds: [],
      historyByQuestionId: history,
      targetDifficulty: 2,
    });
    assert.equal(firstPick?.id, 3);

    // Next pick in same session (excluding Q3) -> must pick unseen Q4
    const secondPick = pickNonRepeatingAdaptiveQuestion({
      pool,
      excludeInCurrentSessionIds: [3],
      historyByQuestionId: history,
      targetDifficulty: 2,
    });
    assert.equal(secondPick?.id, 4);

    // Once ALL 4 questions have been seen across past sessions -> recycle missed question Q2 FIRST!
    const fullHistory = new Map<number, StudentQuestionHistoryEntry>([
      [1, { questionId: 1, seenCount: 1, lastSeenAtMs: 1000, lastWasCorrect: true }],
      [2, { questionId: 2, seenCount: 1, lastSeenAtMs: 2000, lastWasCorrect: false }],
      [3, { questionId: 3, seenCount: 1, lastSeenAtMs: 3000, lastWasCorrect: true }],
      [4, { questionId: 4, seenCount: 1, lastSeenAtMs: 4000, lastWasCorrect: true }],
    ]);
    const recycledPick = pickNonRepeatingAdaptiveQuestion({
      pool,
      excludeInCurrentSessionIds: [],
      historyByQuestionId: fullHistory,
      targetDifficulty: 2,
    });
    assert.equal(recycledPick?.id, 2);

    // After Q2 is answered in this session, next recycled pick should be oldest-seen Q1 (lastSeenAtMs=1000)
    const recycledSecond = pickNonRepeatingAdaptiveQuestion({
      pool,
      excludeInCurrentSessionIds: [2],
      historyByQuestionId: fullHistory,
      targetDifficulty: 2,
    });
    assert.equal(recycledSecond?.id, 1);
  });
});
