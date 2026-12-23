import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  questionOptions,
  questionProductionBatches,
  questions,
  skills,
  skillUnits,
  subjects,
} from '../db/schema.ts';
import { generateGeminiJson } from '../lib/geminiServer.ts';
import {
  BANK_PRODUCTION_STAGES,
  computeArabicQuestionFingerprint,
  computeSkillMatrixGap,
  resolveProductionStageForUnit,
  runArabicQuestionQaGate,
  TARGET_QUESTIONS_PER_SKILL,
  type MatrixQuestionType,
  type PlannedQuestionSlot,
  type QuestionQaReport,
} from '../shared/questionBankQa.ts';
import {
  ERROR_TYPES,
  GRADE_BANDS,
  type ErrorType,
  type GradeBand,
} from '../shared/questions.ts';
import type {
  BankDepthOverviewDto,
  BankDepthQuestionReviewItemDto,
  BankDepthSkillRowDto,
  BankDepthStageSummaryDto,
  BankDepthUnitSummaryDto,
  BankProductionBatchDto,
  BulkApproveQuestionsResponseDto,
  GenerateStagedBatchResponseDto,
  QuestionOptionDto,
  SkillBankDepthDetailDto,
  SkillQaAuditResponseDto,
} from '../shared/types.ts';

function deriveExpectedGradeBands(minGrade: number, maxGrade: number): GradeBand[] {
  const bands: GradeBand[] = [];
  if (minGrade <= 3 && maxGrade >= 1) bands.push('1-3');
  if (minGrade <= 6 && maxGrade >= 4) bands.push('4-6');
  if (minGrade <= 9 && maxGrade >= 7) bands.push('7-9');
  if (maxGrade >= 10) bands.push('10-12');
  return bands.length > 0 ? bands : ['4-6'];
}

function defaultGradeBandForSkill(minGrade: number, maxGrade: number): GradeBand {
  const mid = Math.round((minGrade + maxGrade) / 2);
  if (mid <= 3) return '1-3';
  if (mid <= 6) return '4-6';
  if (mid <= 9) return '7-9';
  return '10-12';
}

function mapBatchRow(
  row: typeof questionProductionBatches.$inferSelect,
  skillMeta?: { skillCode: string; title: string } | null
): BankProductionBatchDto {
  return {
    id: row.id,
    unitId: row.unitId ?? null,
    skillId: row.skillId ?? null,
    skillCode: skillMeta?.skillCode ?? null,
    skillTitle: skillMeta?.title ?? null,
    stageCode: row.stageCode,
    targetPerSkill: row.targetPerSkill,
    requestedCount: row.requestedCount,
    generatedCount: row.generatedCount,
    qaPassedCount: row.qaPassedCount,
    duplicateRejectedCount: row.duplicateRejectedCount,
    approvedCount: row.approvedCount,
    status: row.status,
    modelName: row.modelName ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function isStoredQaReport(val: unknown): val is QuestionQaReport {
  if (!val || typeof val !== 'object') return false;
  const rec = val as Record<string, unknown>;
  return (
    typeof rec.passed === 'boolean' &&
    typeof rec.score === 'number' &&
    Array.isArray(rec.blockingIssues) &&
    Array.isArray(rec.warnings) &&
    Array.isArray(rec.checks)
  );
}

export async function getBankDepthOverview(): Promise<BankDepthOverviewDto> {
  const [unitRows, skillRows, questionRows, batchRows] = await Promise.all([
    db
      .select({
        unit: skillUnits,
        subjectCode: subjects.code,
        subjectNameAr: subjects.nameAr,
      })
      .from(skillUnits)
      .innerJoin(subjects, eq(skillUnits.subjectId, subjects.id))
      .orderBy(asc(skillUnits.sortOrder), asc(skillUnits.id)),
    db
      .select()
      .from(skills)
      .orderBy(asc(skills.unitOrder), asc(skills.id)),
    db
      .select({
        id: questions.id,
        skillId: questions.skillId,
        reviewStatus: questions.reviewStatus,
        publishStatus: questions.publishStatus,
        qaReportJson: questions.qaReportJson,
      })
      .from(questions),
    db
      .select()
      .from(questionProductionBatches)
      .orderBy(desc(questionProductionBatches.createdAt), desc(questionProductionBatches.id))
      .limit(20),
  ]);

  const skillMetaById = new Map<number, { skillCode: string; title: string }>();
  const skillsByUnitId = new Map<number, Array<typeof skills.$inferSelect>>();
  for (const sk of skillRows) {
    skillMetaById.set(sk.id, { skillCode: sk.skillCode, title: sk.title });
    if (sk.unitId !== null) {
      const list = skillsByUnitId.get(sk.unitId) ?? [];
      list.push(sk);
      skillsByUnitId.set(sk.unitId, list);
    }
  }

  const statsBySkillId = new Map<
    number,
    { approved: number; pending: number; qaPassedPending: number }
  >();
  for (const q of questionRows) {
    const stat = statsBySkillId.get(q.skillId) ?? {
      approved: 0,
      pending: 0,
      qaPassedPending: 0,
    };
    if (q.reviewStatus === 'approved' && q.publishStatus === 'published') {
      stat.approved += 1;
    } else if (q.reviewStatus === 'pending_review' || q.reviewStatus === 'needs_revision') {
      stat.pending += 1;
      if (isStoredQaReport(q.qaReportJson) && q.qaReportJson.passed) {
        stat.qaPassedPending += 1;
      }
    }
    statsBySkillId.set(q.skillId, stat);
  }

  const stageAccumulator = new Map<
    string,
    {
      unitCount: number;
      skillCount: number;
      approvedCount: number;
      pendingCount: number;
      targetCount: number;
    }
  >();
  for (const stage of BANK_PRODUCTION_STAGES) {
    stageAccumulator.set(stage.code, {
      unitCount: 0,
      skillCount: 0,
      approvedCount: 0,
      pendingCount: 0,
      targetCount: 0,
    });
  }

  let totalSkills = 0;
  let totalApproved = 0;
  let totalPending = 0;

  const units: BankDepthUnitSummaryDto[] = unitRows.map(({ unit, subjectCode, subjectNameAr }) => {
    const stageCode = resolveProductionStageForUnit(subjectCode, unit.unitCode);
    const unitSkills = skillsByUnitId.get(unit.id) ?? [];

    let unitApproved = 0;
    let unitPending = 0;
    let unitQaPassedPending = 0;

    const skillDtos: BankDepthSkillRowDto[] = unitSkills.map((sk) => {
      const st = statsBySkillId.get(sk.id) ?? { approved: 0, pending: 0, qaPassedPending: 0 };
      unitApproved += st.approved;
      unitPending += st.pending;
      unitQaPassedPending += st.qaPassedPending;
      return {
        skillId: sk.id,
        skillCode: sk.skillCode,
        title: sk.title,
        unitOrder: sk.unitOrder ?? 1,
        isUnitMasteryExam: sk.isUnitMasteryExam,
        minGrade: sk.minGrade,
        maxGrade: sk.maxGrade,
        approvedCount: st.approved,
        pendingCount: st.pending,
        qaPassedPendingCount: st.qaPassedPending,
        targetCount: TARGET_QUESTIONS_PER_SKILL,
        completionPercent: Math.min(
          100,
          Math.round((st.approved / TARGET_QUESTIONS_PER_SKILL) * 100)
        ),
      };
    });

    const unitTarget = skillDtos.length * TARGET_QUESTIONS_PER_SKILL;
    totalSkills += skillDtos.length;
    totalApproved += unitApproved;
    totalPending += unitPending;

    const stAcc = stageAccumulator.get(stageCode);
    if (stAcc) {
      stAcc.unitCount += 1;
      stAcc.skillCount += skillDtos.length;
      stAcc.approvedCount += unitApproved;
      stAcc.pendingCount += unitPending;
      stAcc.targetCount += unitTarget;
    }

    return {
      unitId: unit.id,
      unitCode: unit.unitCode,
      title: unit.title,
      subjectCode,
      subjectNameAr,
      stageCode,
      minGrade: unit.minGrade,
      maxGrade: unit.maxGrade,
      skillCount: skillDtos.length,
      approvedCount: unitApproved,
      pendingCount: unitPending,
      qaPassedPendingCount: unitQaPassedPending,
      targetCount: unitTarget,
      completionPercent: unitTarget > 0 ? Math.min(100, Math.round((unitApproved / unitTarget) * 100)) : 0,
      skills: skillDtos,
    };
  });

  const stages: BankDepthStageSummaryDto[] = BANK_PRODUCTION_STAGES.map((stage) => {
    const acc = stageAccumulator.get(stage.code) ?? {
      unitCount: 0,
      skillCount: 0,
      approvedCount: 0,
      pendingCount: 0,
      targetCount: 0,
    };
    return {
      code: stage.code,
      order: stage.order,
      titleAr: stage.titleAr,
      subtitleAr: stage.subtitleAr,
      unitCount: acc.unitCount,
      skillCount: acc.skillCount,
      approvedCount: acc.approvedCount,
      pendingCount: acc.pendingCount,
      targetCount: acc.targetCount,
      completionPercent:
        acc.targetCount > 0 ? Math.min(100, Math.round((acc.approvedCount / acc.targetCount) * 100)) : 0,
    };
  });

  const totalTargetQuestions = totalSkills * TARGET_QUESTIONS_PER_SKILL;

  return {
    targetPerSkill: TARGET_QUESTIONS_PER_SKILL,
    totals: {
      totalUnits: units.length,
      totalSkills,
      totalTargetQuestions,
      totalApprovedQuestions: totalApproved,
      totalPendingQuestions: totalPending,
      completionPercent:
        totalTargetQuestions > 0
          ? Math.min(100, Math.round((totalApproved / totalTargetQuestions) * 100))
          : 0,
    },
    stages,
    units,
    recentBatches: batchRows.map((b) =>
      mapBatchRow(b, b.skillId ? skillMetaById.get(b.skillId) ?? null : null)
    ),
  };
}

export async function getSkillBankDepthDetail(
  skillId: number,
  options?: { batchSize?: number }
): Promise<SkillBankDepthDetailDto | null> {
  const [skillJoin] = await db
    .select({
      skill: skills,
      subjectCode: subjects.code,
      subjectNameAr: subjects.nameAr,
      unitCode: skillUnits.unitCode,
      unitTitle: skillUnits.title,
    })
    .from(skills)
    .innerJoin(subjects, eq(skills.subjectId, subjects.id))
    .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
    .where(eq(skills.id, skillId))
    .limit(1);

  if (!skillJoin) return null;

  const { skill, subjectCode, subjectNameAr, unitCode, unitTitle } = skillJoin;
  const stageCode = resolveProductionStageForUnit(subjectCode, unitCode ?? '');

  const [qRows, batchRows] = await Promise.all([
    db
      .select()
      .from(questions)
      .where(eq(questions.skillId, skillId))
      .orderBy(desc(questions.createdAt), desc(questions.id)),
    db
      .select()
      .from(questionProductionBatches)
      .where(eq(questionProductionBatches.skillId, skillId))
      .orderBy(desc(questionProductionBatches.createdAt), desc(questionProductionBatches.id))
      .limit(10),
  ]);

  const qIds = qRows.map((q) => q.id);
  const optRows =
    qIds.length > 0
      ? await db
          .select()
          .from(questionOptions)
          .where(inArray(questionOptions.questionId, qIds))
          .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id))
      : [];

  const optsByQId = new Map<number, QuestionOptionDto[]>();
  for (const o of optRows) {
    const list = optsByQId.get(o.questionId) ?? [];
    list.push({
      id: o.id,
      optionKey: o.optionKey,
      optionText: o.optionText,
      isCorrect: o.isCorrect,
      distractorErrorType: (o.distractorErrorType as ErrorType | null) ?? null,
      feedbackText: o.feedbackText ?? null,
      sortOrder: o.sortOrder,
    });
    optsByQId.set(o.questionId, list);
  }

  const expectedGradeBands = deriveExpectedGradeBands(skill.minGrade, skill.maxGrade);
  const allTextsById = new Map<number, string>(qRows.map((q) => [q.id, q.questionText]));

  const mapReviewItem = (q: typeof questions.$inferSelect): BankDepthQuestionReviewItemDto => {
    const opts = optsByQId.get(q.id) ?? [];
    let qaReport: QuestionQaReport;
    if (isStoredQaReport(q.qaReportJson)) {
      qaReport = q.qaReportJson;
    } else {
      const otherTexts: string[] = [];
      for (const [id, text] of allTextsById.entries()) {
        if (id !== q.id) otherTexts.push(text);
      }
      qaReport = runArabicQuestionQaGate(
        {
          questionText: q.questionText,
          questionType: q.questionType,
          difficultyLevel: q.difficultyLevel,
          answerKeyJson: (q.answerKeyJson as Record<string, unknown>) ?? {},
          explanation: q.explanation,
          rationaleCorrect: q.rationaleCorrect,
          expectedErrorType: q.expectedErrorType,
          hintsJson: q.hintsJson ?? [],
          gradeBand: q.gradeBand,
          options: opts,
        },
        {
          existingQuestionTexts: otherTexts,
          isUnitMasteryExam: skill.isUnitMasteryExam,
          expectedGradeBands,
        }
      );
    }

    return {
      id: q.id,
      skillId: q.skillId,
      questionText: q.questionText,
      questionType: q.questionType,
      difficultyLevel: q.difficultyLevel,
      gradeBand: q.gradeBand,
      reviewStatus: q.reviewStatus,
      publishStatus: q.publishStatus,
      aiGenerated: q.aiGenerated,
      explanation: q.explanation,
      rationaleCorrect: q.rationaleCorrect ?? null,
      expectedErrorType: q.expectedErrorType ?? null,
      hints: q.hintsJson ?? [],
      answerKeyJson: (q.answerKeyJson as Record<string, unknown>) ?? {},
      options: opts,
      productionBatchId: q.productionBatchId ?? null,
      fingerprintHash: q.fingerprintHash ?? qaReport.fingerprintHash,
      qaReport,
      createdAt: q.createdAt.toISOString(),
    };
  };

  const pendingQuestions = qRows
    .filter((q) => q.reviewStatus === 'pending_review' || q.reviewStatus === 'needs_revision')
    .map(mapReviewItem);

  const approvedQuestions = qRows
    .filter((q) => q.reviewStatus === 'approved' && q.publishStatus === 'published')
    .map(mapReviewItem);

  const matrix = computeSkillMatrixGap(qRows, {
    batchSize: options?.batchSize ?? 6,
    targetTotal: TARGET_QUESTIONS_PER_SKILL,
  });

  return {
    skill: {
      id: skill.id,
      skillCode: skill.skillCode,
      title: skill.title,
      description: skill.description,
      subjectCode,
      subjectNameAr,
      unitId: skill.unitId ?? null,
      unitCode: unitCode ?? null,
      unitTitle: unitTitle ?? null,
      stageCode,
      minGrade: skill.minGrade,
      maxGrade: skill.maxGrade,
      isUnitMasteryExam: skill.isUnitMasteryExam,
    },
    matrix,
    pendingQuestions,
    approvedQuestions,
    recentBatches: batchRows.map((b) =>
      mapBatchRow(b, { skillCode: skill.skillCode, title: skill.title })
    ),
  };
}

interface GeminiBatchItemRaw {
  questionType: MatrixQuestionType;
  difficultyLevel: number;
  questionText: string;
  expectedErrorType: string;
  explanation: string;
  rationaleCorrect?: string;
  hints?: string[];
  expectedTimeSec?: number;
  // For mcq, true_false, error_spotting:
  correctOptionKey?: string;
  options?: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType?: string;
    feedbackText?: string;
  }>;
  // For fill_blank:
  acceptedAnswers?: string[];
  strictOrthography?: boolean;
  // For classification:
  categories?: Array<{ key: string; label: string }>;
  items?: Array<{ key: string; text: string; categoryKey: string }>;
}

const VALID_ERROR_SET = new Set<string>(ERROR_TYPES);
const VALID_GRADE_BAND_SET = new Set<string>(GRADE_BANDS);

const STAGED_BATCH_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionType: {
            type: 'string',
            enum: ['mcq', 'true_false', 'fill_blank', 'error_spotting', 'classification'],
          },
          difficultyLevel: { type: 'integer', minimum: 1, maximum: 4 },
          questionText: { type: 'string' },
          expectedErrorType: {
            type: 'string',
            enum: [...ERROR_TYPES],
          },
          explanation: { type: 'string' },
          rationaleCorrect: { type: 'string' },
          hints: { type: 'array', items: { type: 'string' } },
          expectedTimeSec: { type: 'integer' },
          correctOptionKey: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                optionKey: { type: 'string' },
                optionText: { type: 'string' },
                isCorrect: { type: 'boolean' },
                distractorErrorType: { type: 'string', enum: [...ERROR_TYPES] },
                feedbackText: { type: 'string' },
              },
              required: ['optionKey', 'optionText', 'isCorrect', 'feedbackText'],
            },
          },
          acceptedAnswers: { type: 'array', items: { type: 'string' } },
          strictOrthography: { type: 'boolean' },
          categories: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                label: { type: 'string' },
              },
              required: ['key', 'label'],
            },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                text: { type: 'string' },
                categoryKey: { type: 'string' },
              },
              required: ['key', 'text', 'categoryKey'],
            },
          },
        },
        required: ['questionType', 'difficultyLevel', 'questionText', 'expectedErrorType', 'explanation'],
      },
    },
  },
  required: ['questions'],
};

function sanitizeErrorType(raw: string | undefined, fallback: ErrorType = 'rule_application'): ErrorType {
  if (raw && VALID_ERROR_SET.has(raw)) {
    return raw as ErrorType;
  }
  return fallback;
}

function normalizeGeminiCandidate(
  raw: GeminiBatchItemRaw,
  fallbackSlot: PlannedQuestionSlot,
  gradeBand: GradeBand,
  isUnitMasteryExam: boolean,
  isSpellingSkill: boolean
): {
  questionType: MatrixQuestionType;
  difficultyLevel: number;
  questionText: string;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string;
  expectedErrorType: ErrorType;
  hints: string[];
  expectedTimeSec: number;
  gradeBand: GradeBand;
  options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType: ErrorType | null;
    feedbackText: string | null;
    sortOrder: number;
  }>;
} {
  const allowedTypes: MatrixQuestionType[] = [
    'mcq',
    'true_false',
    'fill_blank',
    'error_spotting',
    'classification',
  ];
  const questionType: MatrixQuestionType = allowedTypes.includes(raw.questionType)
    ? raw.questionType
    : fallbackSlot.questionType;

  const difficultyLevel = Math.max(
    1,
    Math.min(4, Math.round(Number(raw.difficultyLevel) || fallbackSlot.difficultyLevel))
  );
  const expectedErrorType = sanitizeErrorType(
    raw.expectedErrorType,
    isSpellingSkill ? 'orthographic_linguistic_error' : 'rule_application'
  );
  const questionText = String(raw.questionText ?? '').trim();
  const explanation = String(raw.explanation ?? '').trim();
  const rationaleCorrect = String(raw.rationaleCorrect ?? '').trim() || 'إجابة دقيقة وموفّقة وفق القاعدة العربية المعتمدة.';
  const hints = isUnitMasteryExam
    ? []
    : (Array.isArray(raw.hints) ? raw.hints : [])
        .map((h) => String(h ?? '').trim())
        .filter((h) => h.length >= 4)
        .slice(0, 2);

  const expectedTimeSec = Math.max(
    20,
    Math.min(180, Math.round(Number(raw.expectedTimeSec) || (difficultyLevel >= 3 ? 60 : 40)))
  );

  let answerKeyJson: Record<string, unknown> = {};
  let options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType: ErrorType | null;
    feedbackText: string | null;
    sortOrder: number;
  }> = [];

  if (
    questionType === 'mcq' ||
    questionType === 'true_false' ||
    questionType === 'error_spotting'
  ) {
    const rawOpts = Array.isArray(raw.options) ? raw.options : [];
    const seenKeys = new Set<string>();
    const normalizedOpts = rawOpts
      .map((o, idx) => {
        let key = String(o.optionKey ?? '').trim();
        if (!key || seenKeys.has(key)) {
          key = questionType === 'true_false' ? (idx === 0 ? 'true' : 'false') : String.fromCharCode(65 + idx);
        }
        seenKeys.add(key);
        const isCorrect = Boolean(o.isCorrect);
        return {
          optionKey: key,
          optionText: String(o.optionText ?? '').trim(),
          isCorrect,
          distractorErrorType: isCorrect
            ? null
            : sanitizeErrorType(o.distractorErrorType, expectedErrorType),
          feedbackText: String(o.feedbackText ?? '').trim() || (isCorrect ? rationaleCorrect : explanation),
          sortOrder: idx + 1,
        };
      })
      .filter((o) => o.optionText.length > 0);

    // Ensure exactly one correct option matches correctOptionKey
    let correctOpt = normalizedOpts.find((o) => o.isCorrect);
    if (!correctOpt && raw.correctOptionKey) {
      const byKey = normalizedOpts.find((o) => o.optionKey === raw.correctOptionKey);
      if (byKey) {
        byKey.isCorrect = true;
        byKey.distractorErrorType = null;
        correctOpt = byKey;
      }
    }
    if (correctOpt) {
      for (const o of normalizedOpts) {
        if (o.optionKey !== correctOpt.optionKey && o.isCorrect) {
          o.isCorrect = false;
          o.distractorErrorType = expectedErrorType;
        }
      }
      answerKeyJson = { correctOptionKey: correctOpt.optionKey };
    }
    options = normalizedOpts;
  } else if (questionType === 'fill_blank') {
    const accepted = (Array.isArray(raw.acceptedAnswers) ? raw.acceptedAnswers : [])
      .map((a) => String(a ?? '').trim())
      .filter(Boolean);
    answerKeyJson = {
      acceptedAnswers: accepted,
      strictOrthography:
        typeof raw.strictOrthography === 'boolean' ? raw.strictOrthography : isSpellingSkill,
    };
  } else if (questionType === 'classification') {
    const categories = (Array.isArray(raw.categories) ? raw.categories : [])
      .map((c, idx) => ({
        key: String(c.key ?? `cat${idx + 1}`).trim() || `cat${idx + 1}`,
        label: String(c.label ?? '').trim(),
      }))
      .filter((c) => c.label.length > 0);

    const catKeySet = new Set(categories.map((c) => c.key));
    const items: Array<{ key: string; text: string }> = [];
    const correctCategories: Record<string, string> = {};

    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    rawItems.forEach((it, idx) => {
      const key = String(it.key ?? `item${idx + 1}`).trim() || `item${idx + 1}`;
      const text = String(it.text ?? '').trim();
      const categoryKey = String(it.categoryKey ?? '').trim();
      if (text && catKeySet.has(categoryKey)) {
        items.push({ key, text });
        correctCategories[key] = categoryKey;
      }
    });

    answerKeyJson = {
      categories,
      items,
      correctCategories,
    };
  }

  return {
    questionType,
    difficultyLevel,
    questionText,
    answerKeyJson,
    explanation,
    rationaleCorrect,
    expectedErrorType,
    hints,
    expectedTimeSec,
    gradeBand: VALID_GRADE_BAND_SET.has(gradeBand) ? gradeBand : '4-6',
    options,
  };
}

export async function generateStagedSkillBatch(params: {
  skillId: number;
  batchSize: number;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<GenerateStagedBatchResponseDto> {
  const clampedBatchSize = Math.max(1, Math.min(8, Math.round(params.batchSize || 6)));

  const [skillJoin] = await db
    .select({
      skill: skills,
      subjectCode: subjects.code,
      subjectNameAr: subjects.nameAr,
      unitCode: skillUnits.unitCode,
      unitTitle: skillUnits.title,
    })
    .from(skills)
    .innerJoin(subjects, eq(skills.subjectId, subjects.id))
    .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
    .where(eq(skills.id, params.skillId))
    .limit(1);

  if (!skillJoin) {
    throw new Error('المهارة المستهدفة غير موجودة.');
  }

  const { skill, subjectCode, subjectNameAr, unitCode, unitTitle } = skillJoin;
  const stageCode = resolveProductionStageForUnit(subjectCode, unitCode ?? '');
  const expectedGradeBands = deriveExpectedGradeBands(skill.minGrade, skill.maxGrade);
  const gradeBand = defaultGradeBandForSkill(skill.minGrade, skill.maxGrade);
  const isSpellingSkill = subjectCode === 'SP';

  const existingRows = await db
    .select({
      id: questions.id,
      questionText: questions.questionText,
      questionType: questions.questionType,
      difficultyLevel: questions.difficultyLevel,
      reviewStatus: questions.reviewStatus,
      publishStatus: questions.publishStatus,
    })
    .from(questions)
    .where(eq(questions.skillId, skill.id));

  const matrixGap = computeSkillMatrixGap(existingRows, {
    batchSize: clampedBatchSize,
    targetTotal: TARGET_QUESTIONS_PER_SKILL,
  });

  if (matrixGap.nextBatchSlots.length === 0) {
    throw new Error(
      'هذه المهارة استوفت بالفعل مصفوفة الـ ٢٥ سؤالًا (بين الأسئلة المعتمدة والمسودات قيد المراجعة).'
    );
  }

  const slots = matrixGap.nextBatchSlots;

  // Create batch tracking row upfront in 'generating' state
  const [batchRow] = await db
    .insert(questionProductionBatches)
    .values({
      unitId: skill.unitId ?? null,
      skillId: skill.id,
      stageCode,
      targetPerSkill: TARGET_QUESTIONS_PER_SKILL,
      requestedCount: slots.length,
      generatedCount: 0,
      qaPassedCount: 0,
      duplicateRejectedCount: 0,
      approvedCount: 0,
      status: 'generating',
      createdByUserId: params.actorUserId,
    })
    .returning();

  const existingTexts = existingRows.map((q) => q.questionText);
  const slotScheduleText = slots
    .map(
      (s, i) =>
        `${i + 1}) النمط: ${s.questionType} | مستوى الصعوبة: ${s.difficultyLevel} من 4`
    )
    .join('\n');

  const existingSamplesForAntiDup = existingTexts
    .slice(0, 25)
    .map((t, i) => `- (${i + 1}) ${t.slice(0, 160)}`)
    .join('\n');

  const systemInstruction = `أنت عالم لغة عربية خبير في القياس والتقويم التربوي للمناهج العربية (الصفوف 1–12).
مهمتك إعداد دفعة أسئلة عربية فصيحة خالية تمامًا من الأخطاء النحوية والإملائية والتربوية لقياس مهارة مصغّرة محددة بدقة.
التزم بالقواعد الصارمة الآتية دون استثناء:
1. لا تكرر أو تُعد صياغة أي سؤال من القائمة الموجودة مسبقًا؛ اختر أمثلة وسياقات وجملًا جديدة ومتنوعة تمامًا.
2. اضبط الكلمات المحورية بالشكل التام حيث يلزم الضبط الإعرابي أو الصرفي أو القرائي.
3. للأنماط (mcq, error_spotting): أنشئ 4 خيارات متقاربة في الطول (A, B, C, D) بخيار صحيح واحد بالضبط، وحدد لكل مشتّت distractorErrorType من القائمة المعتمدة وتفسيرًا مخصصًا (feedbackText) يشرح للطالب سبب خطأ هذا الخيار.
4. لنمط (true_false): أنشئ خيارين فقط بمفتاحَي ("true": "صواب"، "false": "خطأ") وحدد الصحيح والمشتّت مع feedbackText واضح.
5. لنمط (fill_blank): ضع فراغًا واضحًا (.......) في الجملة، وأضف جميع الصيغ الصحيحة المقبولة في acceptedAnswers (مشكولة وغير مشكولة عند الحاجة)، واضبط strictOrthography=${isSpellingSkill ? 'true' : 'false'}.
6. لنمط (classification): أنشئ فئتين أو ثلاث فئات في categories [{key, label}] و4 عناصر في items [{key, text, categoryKey}] بحيث يطابق كل categoryKey أحد مفاتيح categories.
7. اجعل التفسير العلمي (explanation) تعليلًا تربويًا واضحًا للقاعدة لا يكرر نص السؤال حرفيًا.
8. تجنب النفي المزدوج المربك وأي كلمات أجنبية أو رموز برمجية.
${skill.isUnitMasteryExam ? '9. هذه المهارة هي اختبار إتقان وحدة شامل؛ اجعل مصفوفة hints فارغة [] دائمًا.' : '9. أضف تلميحًا واحدًا أو تلميحين إرشاديين في hints دون كشف الإجابة الصحيحة حرفيًا.'}`;

  const prompt = `المجال: ${subjectNameAr} (${subjectCode})
الوحدة: ${unitTitle ?? 'وحدة مهارية'} (${unitCode ?? '-'})
المهارة المصغّرة: [${skill.skillCode}] ${skill.title}
وصف المهارة: ${skill.description}
الصفوف المستهدفة: من الصف ${skill.minGrade} إلى الصف ${skill.maxGrade} (المرحلة: ${gradeBand})
الأهداف التعليمية: ${(skill.learningObjectivesJson ?? []).join(' ؛ ') || 'تطبيق المهارة بدقة في سياقات متنوعة'}
الأخطاء الشائعة لدى الطلبة: ${(skill.commonErrorsJson ?? []).join(' ؛ ') || 'الخلط في تطبيق القاعدة'}
${skill.explanationContent ? `ملخص القاعدة العلمية:\n${skill.explanationContent.slice(0, 900)}` : ''}

المطلوب إنتاج (${slots.length}) أسئلة جديدة تمامًا وفق الجدول الآتي بالضبط:
${slotScheduleText}

الأسئلة الموجودة مسبقًا في هذه المهارة (يُمنع منعًا باتًا تكرارها أو الاقتراب من صياغتها):
${existingSamplesForAntiDup || 'لا توجد أسئلة سابقة بعد.'}

أرجع النتيجة بصيغة JSON مطابقة تمامًا للـ Schema المحدد.`;

  let generatedPayload: { questions?: GeminiBatchItemRaw[] };
  let modelName = 'gemini-helium';

  try {
    const res = await generateGeminiJson<{ questions?: GeminiBatchItemRaw[] }>({
      prompt,
      systemInstruction,
      schema: STAGED_BATCH_JSON_SCHEMA,
    });
    generatedPayload = res.data;
    modelName = res.modelName;
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : '';
    const isQuotaError =
      rawMessage.includes('429') ||
      rawMessage.toLowerCase().includes('rate limit') ||
      rawMessage.toLowerCase().includes('quota') ||
      rawMessage.includes('RESOURCE_EXHAUSTED');

    const errMsg =
      rawMessage === 'GEMINI_API_KEY_MISSING'
        ? 'مفتاح خدمة التوليد الذكي (GEMINI_API_KEY) غير مهيأ في بيئة الخادم.'
        : isQuotaError
          ? 'تم بلوغ الحد اليومي أو الدقيقي لطلبات محرك التوليد الذكي (رمز 429). يرجى المحاولة بعد قليل أو ترقية باقة مفتاح التوليد لاستكمال التوليد الفوري.'
          : rawMessage || 'تعذّر الاتصال بمحرك التوليد الذكي لإنتاج الدفعة.';

    await db
      .update(questionProductionBatches)
      .set({
        status: 'failed',
        errorMessage: errMsg,
        updatedAt: new Date(),
      })
      .where(eq(questionProductionBatches.id, batchRow.id));

    throw new Error(errMsg);
  }

  const rawItems = Array.isArray(generatedPayload?.questions) ? generatedPayload.questions : [];
  if (rawItems.length === 0) {
    await db
      .update(questionProductionBatches)
      .set({
        status: 'failed',
        modelName,
        errorMessage: 'لم يُنتج محرك التوليد أي أسئلة صالحة في هذه الدفعة.',
        updatedAt: new Date(),
      })
      .where(eq(questionProductionBatches.id, batchRow.id));
    throw new Error('لم يُنتج محرك التوليد أي أسئلة صالحة في هذه الدفعة؛ يرجى إعادة المحاولة.');
  }

  const runningExistingTexts = [...existingTexts];
  let createdCount = 0;
  let qaPassedCount = 0;
  let duplicateRejectedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < rawItems.length; i += 1) {
    const fallbackSlot = slots[Math.min(i, slots.length - 1)];
    const candidate = normalizeGeminiCandidate(
      rawItems[i],
      fallbackSlot,
      gradeBand,
      skill.isUnitMasteryExam,
      isSpellingSkill
    );

    if (candidate.questionText.length < 8) {
      skippedCount += 1;
      continue;
    }

    const qaReport = runArabicQuestionQaGate(
      {
        questionText: candidate.questionText,
        questionType: candidate.questionType,
        difficultyLevel: candidate.difficultyLevel,
        answerKeyJson: candidate.answerKeyJson,
        explanation: candidate.explanation,
        rationaleCorrect: candidate.rationaleCorrect,
        expectedErrorType: candidate.expectedErrorType,
        hintsJson: candidate.hints,
        gradeBand: candidate.gradeBand,
        options: candidate.options,
      },
      {
        existingQuestionTexts: runningExistingTexts,
        isUnitMasteryExam: skill.isUnitMasteryExam,
        expectedGradeBands,
      }
    );

    // Hard reject exact/high-similarity duplicates immediately so bank stays 100% unique
    if (qaReport.maxSimilarity >= 0.75) {
      duplicateRejectedCount += 1;
      continue;
    }

    // Persist as pending_review + draft ALWAYS (Zero-Error Editorial Gate!)
    const [insertedQ] = await db
      .insert(questions)
      .values({
        skillId: skill.id,
        questionText: candidate.questionText,
        questionType: candidate.questionType,
        difficultyLevel: candidate.difficultyLevel,
        answerKeyJson: candidate.answerKeyJson,
        explanation: candidate.explanation || 'راجع القاعدة اللغوية المعتمدة لهذه المهارة.',
        rationaleCorrect: candidate.rationaleCorrect,
        commonWrongReasonsJson: [],
        expectedErrorType: candidate.expectedErrorType,
        hintsJson: candidate.hints,
        expectedTimeSec: candidate.expectedTimeSec,
        gradeBand: candidate.gradeBand,
        rubricJson: null,
        aiGenerated: true,
        reviewStatus: qaReport.passed ? 'pending_review' : 'needs_revision',
        publishStatus: 'draft',
        fingerprintHash: qaReport.fingerprintHash,
        qaReportJson: qaReport as unknown as Record<string, unknown>,
        productionBatchId: batchRow.id,
        reviewedByUserId: null,
      })
      .returning();

    if (candidate.options.length > 0) {
      await db.insert(questionOptions).values(
        candidate.options.map((opt) => ({
          questionId: insertedQ.id,
          optionKey: opt.optionKey,
          optionText: opt.optionText,
          isCorrect: opt.isCorrect,
          distractorErrorType: opt.distractorErrorType,
          feedbackText: opt.feedbackText,
          sortOrder: opt.sortOrder,
        }))
      );
    }

    runningExistingTexts.push(candidate.questionText);
    createdCount += 1;
    if (qaReport.passed) {
      qaPassedCount += 1;
    }
  }

  const finalStatus = createdCount > 0 ? 'ready_for_review' : 'completed_no_new_items';

  const [updatedBatch] = await db
    .update(questionProductionBatches)
    .set({
      generatedCount: createdCount,
      qaPassedCount,
      duplicateRejectedCount,
      status: finalStatus,
      modelName,
      summaryJson: {
        requestedSlots: slots,
        skippedCount,
      },
      updatedAt: new Date(),
    })
    .where(eq(questionProductionBatches.id, batchRow.id))
    .returning();

  await db.insert(auditLogs).values({
    organizationId: null,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'question_bank.staged_batch_generated',
    resourceType: 'question_production_batch',
    resourceId: String(batchRow.id),
    metadataJson: {
      skillId: skill.id,
      skillCode: skill.skillCode,
      stageCode,
      requestedCount: slots.length,
      createdCount,
      qaPassedCount,
      duplicateRejectedCount,
      modelName,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const detail = await getSkillBankDepthDetail(skill.id, { batchSize: clampedBatchSize });
  if (!detail) {
    throw new Error('تعذّر تحديث تفاصيل المهارة بعد إنتاج الدفعة.');
  }

  return {
    batch: mapBatchRow(updatedBatch, { skillCode: skill.skillCode, title: skill.title }),
    createdCount,
    qaPassedCount,
    duplicateRejectedCount,
    skippedCount,
    modelName,
    detail,
  };
}

export async function auditSkillQuestionsQa(skillId: number): Promise<SkillQaAuditResponseDto> {
  const [skill] = await db
    .select()
    .from(skills)
    .where(eq(skills.id, skillId))
    .limit(1);

  if (!skill) {
    throw new Error('المهارة غير موجودة.');
  }

  const qRows = await db
    .select()
    .from(questions)
    .where(eq(questions.skillId, skillId))
    .orderBy(asc(questions.id));

  if (qRows.length === 0) {
    return { auditedCount: 0, passedCount: 0, flaggedCount: 0, averageScore: 100 };
  }

  const optRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, qRows.map((q) => q.id)))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  const optsByQ = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const list = optsByQ.get(o.questionId) ?? [];
    list.push(o);
    optsByQ.set(o.questionId, list);
  }

  const expectedGradeBands = deriveExpectedGradeBands(skill.minGrade, skill.maxGrade);
  let passedCount = 0;
  let flaggedCount = 0;
  let scoreSum = 0;

  for (const q of qRows) {
    const otherTexts = qRows.filter((other) => other.id !== q.id).map((other) => other.questionText);
    const report = runArabicQuestionQaGate(
      {
        questionText: q.questionText,
        questionType: q.questionType,
        difficultyLevel: q.difficultyLevel,
        answerKeyJson: (q.answerKeyJson as Record<string, unknown>) ?? {},
        explanation: q.explanation,
        rationaleCorrect: q.rationaleCorrect,
        expectedErrorType: q.expectedErrorType,
        hintsJson: q.hintsJson ?? [],
        gradeBand: q.gradeBand,
        options: (optsByQ.get(q.id) ?? []).map((o) => ({
          optionKey: o.optionKey,
          optionText: o.optionText,
          isCorrect: o.isCorrect,
          distractorErrorType: o.distractorErrorType,
          feedbackText: o.feedbackText,
        })),
      },
      {
        existingQuestionTexts: otherTexts,
        isUnitMasteryExam: skill.isUnitMasteryExam,
        expectedGradeBands,
      }
    );

    if (report.passed) passedCount += 1;
    else flaggedCount += 1;
    scoreSum += report.score;

    await db
      .update(questions)
      .set({
        fingerprintHash: report.fingerprintHash || computeArabicQuestionFingerprint(q.questionText),
        qaReportJson: report as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .where(eq(questions.id, q.id));
  }

  return {
    auditedCount: qRows.length,
    passedCount,
    flaggedCount,
    averageScore: Math.round(scoreSum / qRows.length),
  };
}

export async function bulkApproveBankDepthQuestions(params: {
  approveAll?: boolean;
  unitId?: number;
  skillId?: number;
  batchId?: number;
  questionIds?: number[];
  onlyQaPassed: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<BulkApproveQuestionsResponseDto> {
  const conditions = [inArray(questions.reviewStatus, ['pending_review', 'needs_revision'])];
  if (!params.approveAll) {
    if (params.unitId) {
      const unitSkillRows = await db
        .select({ id: skills.id })
        .from(skills)
        .where(eq(skills.unitId, params.unitId));
      const unitSkillIds = unitSkillRows.map((s) => s.id);
      if (unitSkillIds.length === 0) {
        return { approvedCount: 0, skippedCount: 0, approvedIds: [] };
      }
      conditions.push(inArray(questions.skillId, unitSkillIds));
    }
    if (params.skillId) conditions.push(eq(questions.skillId, params.skillId));
    if (params.batchId) conditions.push(eq(questions.productionBatchId, params.batchId));
    if (params.questionIds && params.questionIds.length > 0) {
      conditions.push(inArray(questions.id, params.questionIds));
    }
  }

  const candidates = await db
    .select({
      id: questions.id,
      qaReportJson: questions.qaReportJson,
      productionBatchId: questions.productionBatchId,
    })
    .from(questions)
    .where(and(...conditions))
    .orderBy(asc(questions.id));

  if (candidates.length === 0) {
    return { approvedCount: 0, skippedCount: 0, approvedIds: [] };
  }

  const eligibleIds: number[] = [];
  const touchedBatchIds = new Set<number>();
  let skippedCount = 0;
  const requireQaPass = params.approveAll ? true : params.onlyQaPassed;

  for (const q of candidates) {
    const qaPassed = isStoredQaReport(q.qaReportJson) ? q.qaReportJson.passed : false;
    if (requireQaPass && !qaPassed) {
      skippedCount += 1;
      continue;
    }
    eligibleIds.push(q.id);
    if (q.productionBatchId) touchedBatchIds.add(q.productionBatchId);
  }

  if (eligibleIds.length === 0) {
    return { approvedCount: 0, skippedCount, approvedIds: [] };
  }

  const now = new Date();
  const CHUNK_SIZE = 500;
  for (let i = 0; i < eligibleIds.length; i += CHUNK_SIZE) {
    const slice = eligibleIds.slice(i, i + CHUNK_SIZE);
    await db
      .update(questions)
      .set({
        reviewStatus: 'approved',
        publishStatus: 'published',
        reviewedByUserId: params.actorUserId,
        updatedAt: now,
      })
      .where(inArray(questions.id, slice));
  }

  // Refresh approvedCount & status on any affected production batches cleanly
  const batchIdList = Array.from(touchedBatchIds);
  if (batchIdList.length > 0) {
    const byBatch = new Map<number, Array<{ reviewStatus: string; publishStatus: string }>>();
    for (let i = 0; i < batchIdList.length; i += CHUNK_SIZE) {
      const batchSlice = batchIdList.slice(i, i + CHUNK_SIZE);
      const rows = await db
        .select({
          productionBatchId: questions.productionBatchId,
          reviewStatus: questions.reviewStatus,
          publishStatus: questions.publishStatus,
        })
        .from(questions)
        .where(inArray(questions.productionBatchId, batchSlice));

      for (const r of rows) {
        if (!r.productionBatchId) continue;
        const arr = byBatch.get(r.productionBatchId) ?? [];
        arr.push({ reviewStatus: r.reviewStatus, publishStatus: r.publishStatus });
        byBatch.set(r.productionBatchId, arr);
      }
    }

    for (const bId of batchIdList) {
      const batchQuestions = byBatch.get(bId) ?? [];
      const approvedInBatch = batchQuestions.filter(
        (q) => q.reviewStatus === 'approved' && q.publishStatus === 'published'
      ).length;
      const allDone =
        batchQuestions.length > 0 &&
        batchQuestions.every(
          (q) =>
            (q.reviewStatus === 'approved' && q.publishStatus === 'published') ||
            q.reviewStatus === 'rejected'
        );

      await db
        .update(questionProductionBatches)
        .set({
          approvedCount: approvedInBatch,
          status: allDone ? 'approved' : 'partially_approved',
          reviewedByUserId: params.actorUserId,
          updatedAt: now,
        })
        .where(eq(questionProductionBatches.id, bId));
    }
  }

  await db.insert(auditLogs).values({
    organizationId: null,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'question_bank.bulk_approved_published',
    resourceType: 'question',
    resourceId: params.approveAll
      ? 'all'
      : params.unitId
        ? `unit:${params.unitId}`
        : params.skillId
          ? `skill:${params.skillId}`
          : `count:${eligibleIds.length}`,
    metadataJson: {
      approveAll: Boolean(params.approveAll),
      approvedCount: eligibleIds.length,
      skippedCount,
      unitId: params.unitId ?? null,
      batchId: params.batchId ?? null,
      skillId: params.skillId ?? null,
      onlyQaPassed: requireQaPass,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    approvedCount: eligibleIds.length,
    skippedCount,
    approvedIds: eligibleIds,
  };
}
