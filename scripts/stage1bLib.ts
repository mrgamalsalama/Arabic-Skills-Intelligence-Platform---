import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  auditLogs,
  questionOptions,
  questionProductionBatches,
  questions,
  skills,
} from '../src/db/schema.ts';
import { evaluateStudentResponse } from '../src/shared/grading.ts';
import {
  runArabicQuestionQaGate,
  TARGET_QUESTIONS_PER_SKILL,
} from '../src/shared/questionBankQa.ts';
import type { ErrorType, GradeBand } from '../src/shared/questions.ts';

export interface Stage1bScholarQuestion {
  skillCode: string;
  questionType: 'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification';
  difficultyLevel: 1 | 2 | 3 | 4;
  gradeBand: GradeBand;
  questionText: string;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string;
  expectedErrorType: ErrorType;
  hints: string[];
  expectedTimeSec: number;
  options?: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType: ErrorType | null;
    feedbackText: string;
  }>;
}

export function makeMcq(
  skillCode: string,
  difficultyLevel: 1 | 2 | 3 | 4,
  questionText: string,
  opts: [string, string, string, string],
  correctIdx: 0 | 1 | 2 | 3,
  explanation: string,
  hint: string | null,
  wrongFeedback: string,
  options?: {
    gradeBand?: GradeBand;
    errorType?: ErrorType;
    qType?: 'mcq' | 'error_spotting';
    rationaleCorrect?: string;
    correctFeedback?: string;
  }
): Stage1bScholarQuestion {
  const keys = ['A', 'B', 'C', 'D'] as const;
  const errorType = options?.errorType ?? 'prompt_reading_error';
  const qType = options?.qType ?? 'mcq';
  const gradeBand = options?.gradeBand ?? (difficultyLevel >= 3 ? '7-9' : '4-6');
  return {
    skillCode,
    questionType: qType,
    difficultyLevel,
    gradeBand,
    questionText,
    answerKeyJson: { correctOptionKey: keys[correctIdx] },
    explanation,
    rationaleCorrect: options?.rationaleCorrect ?? 'إجابة دقيقة وموفّقة مستندة إلى النص والقاعدة.',
    expectedErrorType: errorType,
    hints: hint ? [hint] : [],
    expectedTimeSec: difficultyLevel >= 3 ? 60 : 45,
    options: opts.map((text, idx) => ({
      optionKey: keys[idx],
      optionText: text,
      isCorrect: idx === correctIdx,
      distractorErrorType: idx === correctIdx ? null : errorType,
      feedbackText:
        idx === correctIdx
          ? options?.correctFeedback ?? 'أحسنت! اختيارك دقيق ومطابق للمطلوب.'
          : wrongFeedback,
    })),
  };
}

export function makeTf(
  skillCode: string,
  difficultyLevel: 1 | 2 | 3 | 4,
  questionText: string,
  isTrue: boolean,
  explanation: string,
  hint: string | null,
  options?: {
    gradeBand?: GradeBand;
    errorType?: ErrorType;
  }
): Stage1bScholarQuestion {
  const gradeBand = options?.gradeBand ?? (difficultyLevel >= 3 ? '7-9' : '4-6');
  const errorType = options?.errorType ?? 'concept_misunderstanding';
  return {
    skillCode,
    questionType: 'true_false',
    difficultyLevel,
    gradeBand,
    questionText,
    answerKeyJson: { correctOptionKey: isTrue ? 'true' : 'false' },
    explanation,
    rationaleCorrect: isTrue ? 'صواب! العبارة دقيقة ومطابقة للمضمون.' : 'أحسنت اكتشاف خطأ العبارة!',
    expectedErrorType: errorType,
    hints: hint ? [hint] : [],
    expectedTimeSec: 40,
    options: [
      {
        optionKey: 'true',
        optionText: 'صواب',
        isCorrect: isTrue,
        distractorErrorType: isTrue ? null : errorType,
        feedbackText: isTrue ? 'صحيح تمامًا.' : explanation,
      },
      {
        optionKey: 'false',
        optionText: 'خطأ',
        isCorrect: !isTrue,
        distractorErrorType: !isTrue ? null : errorType,
        feedbackText: !isTrue ? 'أحسنت! العبارة غير صحيحة كما بيّن التعليل.' : explanation,
      },
    ],
  };
}

export function makeBlank(
  skillCode: string,
  difficultyLevel: 1 | 2 | 3 | 4,
  questionText: string,
  acceptedAnswers: string[],
  explanation: string,
  hint: string | null,
  options?: {
    strictOrthography?: boolean;
    gradeBand?: GradeBand;
    errorType?: ErrorType;
  }
): Stage1bScholarQuestion {
  const gradeBand = options?.gradeBand ?? (difficultyLevel >= 3 ? '7-9' : '4-6');
  return {
    skillCode,
    questionType: 'fill_blank',
    difficultyLevel,
    gradeBand,
    questionText,
    answerKeyJson: {
      acceptedAnswers,
      strictOrthography: options?.strictOrthography ?? false,
    },
    explanation,
    rationaleCorrect: 'إجابة دقيقة وموفّقة!',
    expectedErrorType: options?.errorType ?? 'prompt_reading_error',
    hints: hint ? [hint] : [],
    expectedTimeSec: 50,
  };
}

export function makeClassify(
  skillCode: string,
  difficultyLevel: 1 | 2 | 3 | 4,
  questionText: string,
  categories: Array<{ key: string; label: string }>,
  items: Array<{ key: string; text: string; cat: string }>,
  explanation: string,
  hint: string | null,
  options?: {
    gradeBand?: GradeBand;
    errorType?: ErrorType;
  }
): Stage1bScholarQuestion {
  const gradeBand = options?.gradeBand ?? (difficultyLevel >= 3 ? '7-9' : '4-6');
  const correctCategories: Record<string, string> = {};
  items.forEach((it) => {
    correctCategories[it.key] = it.cat;
  });
  return {
    skillCode,
    questionType: 'classification',
    difficultyLevel,
    gradeBand,
    questionText,
    answerKeyJson: {
      categories,
      items: items.map(({ key, text }) => ({ key, text })),
      correctCategories,
    },
    explanation,
    rationaleCorrect: 'تصنيف دقيق ومتقن لجميع العناصر!',
    expectedErrorType: options?.errorType ?? 'concept_misunderstanding',
    hints: hint ? [hint] : [],
    expectedTimeSec: 65,
  };
}

export async function insertVerifiedUnitQuestions(params: {
  unitLabel: string;
  stageCode: string;
  modelName: string;
  items: Stage1bScholarQuestion[];
  expectedGradeBands?: GradeBand[];
}): Promise<{ totalInserted: number; totalQaPassed: number }> {
  const grouped = new Map<string, Stage1bScholarQuestion[]>();
  for (const item of params.items) {
    const arr = grouped.get(item.skillCode) ?? [];
    arr.push(item);
    grouped.set(item.skillCode, arr);
  }

  let totalInserted = 0;
  let totalQaPassed = 0;
  const expectedGradeBands = params.expectedGradeBands ?? ['1-3', '4-6', '7-9'];

  for (const [skillCode, skillItems] of grouped.entries()) {
    const [skill] = await db
      .select()
      .from(skills)
      .where(eq(skills.skillCode, skillCode))
      .limit(1);

    if (!skill) {
      throw new Error(`Skill not found: ${skillCode}`);
    }

    const existingRows = await db
      .select({
        id: questions.id,
        questionText: questions.questionText,
        reviewStatus: questions.reviewStatus,
        publishStatus: questions.publishStatus,
      })
      .from(questions)
      .where(eq(questions.skillId, skill.id));

    const activeExisting = existingRows.filter(
      (r) => r.publishStatus !== 'archived' && r.reviewStatus !== 'rejected'
    );
    const remainingSlots = Math.max(0, TARGET_QUESTIONS_PER_SKILL - activeExisting.length);
    if (remainingSlots === 0) {
      console.log(`• ${skillCode}: already at ${activeExisting.length}/25, skipping.`);
      continue;
    }

    const existingTexts = activeExisting.map((r) => r.questionText);
    const validatedQueue: Array<{
      item: Stage1bScholarQuestion;
      qaReport: ReturnType<typeof runArabicQuestionQaGate>;
    }> = [];

    // Pre-validate every item BEFORE opening a batch row so no orphan 'generating' row is ever left behind!
    for (const item of skillItems) {
      if (validatedQueue.length >= remainingSlots) break;

      const qaReport = runArabicQuestionQaGate(
        {
          questionText: item.questionText,
          questionType: item.questionType,
          difficultyLevel: item.difficultyLevel,
          answerKeyJson: item.answerKeyJson,
          explanation: item.explanation,
          rationaleCorrect: item.rationaleCorrect,
          expectedErrorType: item.expectedErrorType,
          hintsJson: item.hints,
          gradeBand: item.gradeBand,
          options: item.options ?? [],
        },
        {
          existingQuestionTexts: existingTexts,
          isUnitMasteryExam: skill.isUnitMasteryExam,
          expectedGradeBands,
        }
      );

      if (qaReport.maxSimilarity === 1) {
        continue;
      }

      if (!qaReport.passed) {
        throw new Error(
          `QA failed for ${skillCode}: "${item.questionText.slice(0, 75)}" -> ${qaReport.blockingIssues.join(' | ')}`
        );
      }

      // Deterministic server-side grading roundtrip verification
      const sampleSubmission: Record<string, unknown> =
        item.questionType === 'fill_blank'
          ? { text: (item.answerKeyJson.acceptedAnswers as string[])[0] }
          : item.questionType === 'classification'
            ? { classifications: item.answerKeyJson.correctCategories }
            : { selectedOptionKey: item.answerKeyJson.correctOptionKey };

      const gradeCheck = evaluateStudentResponse({
        questionType: item.questionType,
        answerKey: item.answerKeyJson,
        options: (item.options ?? []).map((o) => ({
          optionKey: o.optionKey,
          optionText: o.optionText,
          isCorrect: o.isCorrect,
          distractorErrorType: o.distractorErrorType,
          feedbackText: o.feedbackText,
        })),
        expectedErrorType: item.expectedErrorType,
        rubric: null,
        submittedAnswer: sampleSubmission,
      });

      if (!gradeCheck.isCorrect) {
        throw new Error(
          `Grading roundtrip failed for ${skillCode}: "${item.questionText.slice(0, 75)}"`
        );
      }

      validatedQueue.push({ item, qaReport });
      existingTexts.push(item.questionText);
    }

    if (validatedQueue.length === 0) {
      console.log(`• ${skillCode}: no new non-duplicate items to insert.`);
      continue;
    }

    const [batch] = await db
      .insert(questionProductionBatches)
      .values({
        unitId: skill.unitId,
        skillId: skill.id,
        stageCode: params.stageCode,
        targetPerSkill: TARGET_QUESTIONS_PER_SKILL,
        requestedCount: validatedQueue.length,
        generatedCount: 0,
        qaPassedCount: 0,
        duplicateRejectedCount: 0,
        approvedCount: 0,
        status: 'generating',
        modelName: params.modelName,
        createdByUserId: 1,
      })
      .returning();

    let inserted = 0;
    let passed = 0;

    for (const { item, qaReport } of validatedQueue) {
      const [insertedQ] = await db
        .insert(questions)
        .values({
          skillId: skill.id,
          questionText: item.questionText,
          questionType: item.questionType,
          difficultyLevel: item.difficultyLevel,
          answerKeyJson: item.answerKeyJson,
          explanation: item.explanation,
          rationaleCorrect: item.rationaleCorrect,
          commonWrongReasonsJson: [],
          expectedErrorType: item.expectedErrorType,
          hintsJson: item.hints,
          expectedTimeSec: item.expectedTimeSec,
          gradeBand: item.gradeBand,
          rubricJson: null,
          aiGenerated: false,
          reviewStatus: 'pending_review',
          publishStatus: 'draft',
          fingerprintHash: qaReport.fingerprintHash,
          qaReportJson: qaReport as unknown as Record<string, unknown>,
          productionBatchId: batch.id,
          reviewedByUserId: null,
        })
        .returning();

      if (item.options && item.options.length > 0) {
        await db.insert(questionOptions).values(
          item.options.map((opt, idx) => ({
            questionId: insertedQ.id,
            optionKey: opt.optionKey,
            optionText: opt.optionText,
            isCorrect: opt.isCorrect,
            distractorErrorType: opt.distractorErrorType,
            feedbackText: opt.feedbackText,
            sortOrder: idx + 1,
          }))
        );
      }

      inserted += 1;
      passed += 1;
    }

    await db
      .update(questionProductionBatches)
      .set({
        generatedCount: inserted,
        qaPassedCount: passed,
        status: 'ready_for_review',
        updatedAt: new Date(),
      })
      .where(eq(questionProductionBatches.id, batch.id));

    await db.insert(auditLogs).values({
      organizationId: null,
      actorUserId: 1,
      actorRole: 'platform_super_admin',
      action: 'question_bank.staged_batch_generated',
      resourceType: 'question_production_batch',
      resourceId: String(batch.id),
      metadataJson: {
        skillId: skill.id,
        skillCode,
        stageCode: params.stageCode,
        requestedCount: validatedQueue.length,
        createdCount: inserted,
        qaPassedCount: passed,
        duplicateRejectedCount: 0,
        modelName: params.modelName,
      },
    });

    totalInserted += inserted;
    totalQaPassed += passed;
    console.log(
      `✓ ${skillCode}: inserted ${inserted} verified questions (${passed}/${inserted} QA-pass -> ${activeExisting.length + inserted}/25)`
    );
  }

  console.log(
    `[DONE] ${params.unitLabel}: +${totalInserted} inserted, ${totalQaPassed} QA-pass`
  );
  return { totalInserted, totalQaPassed };
}
