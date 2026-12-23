import express, { Router } from 'express';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { skills, skillUnits } from '../db/schema.ts';
import {
  extractClientIp,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listUserMemberships } from '../repositories/organizationsRepository.ts';
import {
  bulkCreateQtiQuestions,
  createQuestion,
  getQuestionById,
  getQuestionsSummary,
  listQuestions,
  reviewAndPublishQuestion,
  updateQuestion,
} from '../repositories/questionsRepository.ts';
import {
  auditSkillQuestionsQa,
  bulkApproveBankDepthQuestions,
  generateStagedSkillBatch,
  getBankDepthOverview,
  getSkillBankDepthDetail,
} from '../repositories/bankDepthRepository.ts';
import { evaluateStudentResponse, type QuestionRubric } from '../shared/grading.ts';
import {
  buildSampleQti21ZipBytes,
  parseQti21ZipBuffer,
  QTI_MAX_IMPORT_ITEMS,
  QTI_MAX_ZIP_BYTES,
} from '../shared/qti21.ts';
import {
  ERROR_TYPES,
  GRADE_BANDS,
  QUESTION_PUBLISH_STATUSES,
  QUESTION_TYPES,
  REVIEW_STATUSES,
  type ErrorType,
  type GradeBand,
  type QuestionPublishStatus,
  type QuestionReviewStatus,
  type QuestionType,
} from '../shared/questions.ts';

const questionsRouter = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });

const qtiImportJsonParser = express.json({ limit: '6mb' });
const qtiImportLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 15 });
const batchGenerateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 12 });

type QuestionBankAccessLevel = 'full' | 'review' | 'author' | 'none';

/**
 * Enforces strict server-side Answer Key Isolation & Human Approval Gate:
 * - platform_super_admin ('full'): full authoring, editing, review, publishing
 * - academic_supervisor ('review'): read all + manual/AI/QTI authoring + editing + human review/publishing gate
 * - teacher ('author'): read approved & published questions + author manual/AI/QTI drafts (saved as pending_review + draft)
 * - student / parent / unauthorized ('none'): HTTP 403 Forbidden (answer keys are NEVER exposed)
 */
async function resolveQuestionBankAccess(req: AuthRequest): Promise<{
  level: QuestionBankAccessLevel;
  actorRole: string;
}> {
  const user = req.authUser;
  if (!user) return { level: 'none', actorRole: 'anonymous' };

  if (user.platformRole === 'platform_super_admin') {
    return { level: 'full', actorRole: 'platform_super_admin' };
  }

  const memberships = await listUserMemberships(user.id);
  const activeMemberships = memberships.filter((m) => m.status === 'active');

  if (
    activeMemberships.some(
      (m) =>
        m.role === 'academic_supervisor' ||
        (m.delegatedPermissions ?? []).includes('academic:review_content')
    )
  ) {
    const isSupervisor = activeMemberships.some((m) => m.role === 'academic_supervisor');
    return { level: 'review', actorRole: isSupervisor ? 'academic_supervisor' : 'teacher' };
  }
  if (activeMemberships.some((m) => m.role === 'teacher')) {
    return { level: 'author', actorRole: 'teacher' };
  }

  return { level: 'none', actorRole: 'restricted' };
}

const optionSchema = z.object({
  optionKey: z.string().trim().min(1).max(32),
  optionText: z.string().trim().min(1).max(400),
  isCorrect: z.boolean(),
  distractorErrorType: z
    .enum(ERROR_TYPES as [string, ...string[]])
    .optional()
    .nullable(),
  feedbackText: z.string().trim().max(400).optional().nullable(),
  sortOrder: z.number().int().min(1).max(50).optional(),
});

const rubricCriterionSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(2).max(400),
  maxPoints: z.number().int().min(1).max(100),
  keywords: z.array(z.string().trim().min(1).max(80)).optional(),
});

const rubricSchema = z.object({
  maxScore: z.number().int().min(10).max(100).default(100),
  passingScore: z.number().int().min(10).max(100).default(70),
  requiresHumanReview: z.boolean().default(true),
  criteria: z.array(rubricCriterionSchema).min(1),
});

const createQuestionSchema = z.object({
  skillId: z.number().int().positive('يجب تحديد المهارة المرتبطة بالسؤال.'),
  questionText: z.string().trim().min(8, 'نص السؤال قصير جدًا').max(2500),
  questionType: z.enum(QUESTION_TYPES as [string, ...string[]]),
  difficultyLevel: z.number().int().min(1).max(5).default(2),
  answerKeyJson: z.record(z.string(), z.unknown()),
  explanation: z.string().trim().min(6, 'التفسير التوضيحي مطلوب').max(2000),
  rationaleCorrect: z.string().trim().max(1500).optional().nullable(),
  commonWrongReasons: z.array(z.string().trim().min(2).max(300)).default([]),
  expectedErrorType: z
    .enum(ERROR_TYPES as [string, ...string[]])
    .optional()
    .nullable(),
  hints: z.array(z.string().trim().min(2).max(400)).default([]),
  expectedTimeSec: z.number().int().min(10).max(900).default(45),
  gradeBand: z.enum(GRADE_BANDS as [string, ...string[]]).default('4-6'),
  rubricJson: rubricSchema.optional().nullable(),
  aiGenerated: z.boolean().default(false),
  options: z.array(optionSchema).default([]),
});

const updateQuestionSchema = z.object({
  questionText: z.string().trim().min(8).max(2500).optional(),
  difficultyLevel: z.number().int().min(1).max(5).optional(),
  answerKeyJson: z.record(z.string(), z.unknown()).optional(),
  explanation: z.string().trim().min(6).max(2000).optional(),
  rationaleCorrect: z.string().trim().max(1500).optional().nullable(),
  commonWrongReasons: z.array(z.string().trim().min(2).max(300)).optional(),
  expectedErrorType: z
    .enum(ERROR_TYPES as [string, ...string[]])
    .optional()
    .nullable(),
  hints: z.array(z.string().trim().min(2).max(400)).optional(),
  expectedTimeSec: z.number().int().min(10).max(900).optional(),
  gradeBand: z.enum(GRADE_BANDS as [string, ...string[]]).optional(),
  rubricJson: rubricSchema.optional().nullable(),
  options: z.array(optionSchema).optional(),
});

const reviewQuestionSchema = z
  .object({
    reviewStatus: z.enum(REVIEW_STATUSES as [string, ...string[]]).optional(),
    publishStatus: z.enum(QUESTION_PUBLISH_STATUSES as [string, ...string[]]).optional(),
  })
  .refine((data) => data.reviewStatus !== undefined || data.publishStatus !== undefined, {
    message: 'يلزم تحديد حالة المراجعة أو حالة النشر.',
  });

const testGradeSchema = z.object({
  submittedAnswer: z.record(z.string(), z.unknown()),
});

const qtiImportSchema = z
  .object({
    zipBase64: z.string().min(16, 'ملف QTI المضغوط غير صالح.').max(6_200_000, 'حجم الملف يتجاوز الحد الأقصى المسموح به.'),
    fileName: z.string().trim().max(200).optional(),
    targetMode: z.enum(['skill', 'unit']).default('skill'),
    skillId: z.number().int().positive().optional().nullable(),
    unitId: z.number().int().positive().optional().nullable(),
    distributionMode: z.enum(['single_skill', 'round_robin_unit']).default('round_robin_unit'),
    difficultyLevel: z.number().int().min(1).max(5).default(2),
    gradeBand: z.enum(GRADE_BANDS as [string, ...string[]]).default('4-6'),
    dryRun: z.boolean().default(true),
    selectedIndexes: z.array(z.number().int().min(0).max(QTI_MAX_IMPORT_ITEMS)).optional(),
  })
  .refine(
    (data) =>
      (data.targetMode === 'skill' && Boolean(data.skillId)) ||
      (data.targetMode === 'unit' && Boolean(data.unitId)),
    { message: 'يرجى تحديد المهارة أو الوحدة الدراسية المستهدفة للاستيراد.' }
  );

// GET /api/questions/summary
questionsRouter.get('/summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'بنك الأسئلة ومفاتيح التصحيح مخصصة للمعلمين والمشرفين وإدارة المنصة فقط.',
      });
    }

    const summary = await getQuestionsSummary(access.level === 'author');
    return res.json({ summary, accessLevel: access.level });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل ملخص بنك الأسئلة.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/questions/qti-sample (Downloads a ready-to-import Arabic IMS QTI v2.1 .zip sample)
questionsRouter.get('/qti-sample', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'تحميل نموذج QTI v2.1 مخصص للمعلمين والمشرفين وإدارة المنصة فقط.',
      });
    }

    const unitTitle = typeof req.query.unitTitle === 'string' ? req.query.unitTitle.slice(0, 120) : undefined;
    const skillTitle = typeof req.query.skillTitle === 'string' ? req.query.skillTitle.slice(0, 120) : undefined;

    const bytes = buildSampleQti21ZipBytes({ unitTitle, skillTitle });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="arabic-qti-v21-sample.zip"');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(Buffer.from(bytes));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر إنشاء حزمة QTI النموذجية.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/questions/import-qti (IMS QTI v2.1 .zip preview & import for Teacher, Academic Supervisor, Platform Super Admin)
questionsRouter.post(
  '/import-qti',
  qtiImportLimiter,
  qtiImportJsonParser,
  requireAuth,
  async (req: AuthRequest, res) => {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'استيراد أسئلة QTI v2.1 مخصص للمعلمين والمشرفين الأكاديميين وإدارة المنصة فقط.',
      });
    }

    const parsed = qtiImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات استيراد QTI غير مكتملة أو غير صالحة.',
      });
    }

    const payload = parsed.data;
    const rawBase64 = payload.zipBase64.includes(',')
      ? payload.zipBase64.slice(payload.zipBase64.indexOf(',') + 1)
      : payload.zipBase64;

    let zipBuffer: Buffer;
    try {
      zipBuffer = Buffer.from(rawBase64.trim(), 'base64');
    } catch {
      return res.status(400).json({ error: 'تعذّر فك ترميز ملف الحزمة المضغوطة.' });
    }

    if (zipBuffer.byteLength === 0 || zipBuffer.byteLength > QTI_MAX_ZIP_BYTES) {
      return res.status(400).json({
        error: 'حجم ملف QTI غير صالح أو يتجاوز الحد الأقصى المسموح به (٤ ميجابايت).',
      });
    }

    try {
      // Resolve target skill(s) cleanly from DB
      let targetSkills: Array<{ id: number; skillCode: string; title: string }> = [];
      let resolvedUnitId: number | null = payload.unitId ?? null;

      if (payload.targetMode === 'skill' && payload.skillId) {
        const [sk] = await db
          .select({ id: skills.id, skillCode: skills.skillCode, title: skills.title, unitId: skills.unitId })
          .from(skills)
          .where(eq(skills.id, payload.skillId))
          .limit(1);
        if (!sk) {
          return res.status(404).json({ error: 'المهارة المحددة للاستيراد غير موجودة.' });
        }
        targetSkills = [{ id: sk.id, skillCode: sk.skillCode, title: sk.title }];
        resolvedUnitId = sk.unitId ?? resolvedUnitId;
      } else if (payload.targetMode === 'unit' && payload.unitId) {
        const [unit] = await db
          .select({ id: skillUnits.id, title: skillUnits.title })
          .from(skillUnits)
          .where(eq(skillUnits.id, payload.unitId))
          .limit(1);
        if (!unit) {
          return res.status(404).json({ error: 'الوحدة الدراسية المحددة غير موجودة.' });
        }

        if (payload.distributionMode === 'single_skill' && payload.skillId) {
          const [sk] = await db
            .select({ id: skills.id, skillCode: skills.skillCode, title: skills.title, unitId: skills.unitId })
            .from(skills)
            .where(eq(skills.id, payload.skillId))
            .limit(1);
          if (!sk || sk.unitId !== payload.unitId) {
            return res.status(400).json({ error: 'المهارة الفرعية المحددة لا تنتمي لهذه الوحدة.' });
          }
          targetSkills = [{ id: sk.id, skillCode: sk.skillCode, title: sk.title }];
        } else {
          const unitSkillRows = await db
            .select({
              id: skills.id,
              skillCode: skills.skillCode,
              title: skills.title,
              isUnitMasteryExam: skills.isUnitMasteryExam,
            })
            .from(skills)
            .where(eq(skills.unitId, payload.unitId))
            .orderBy(asc(skills.unitOrder), asc(skills.id));

          const regular = unitSkillRows.filter((s) => !s.isUnitMasteryExam);
          targetSkills = (regular.length > 0 ? regular : unitSkillRows).map((s) => ({
            id: s.id,
            skillCode: s.skillCode,
            title: s.title,
          }));
        }

        if (targetSkills.length === 0) {
          return res.status(400).json({
            error: 'لا توجد مهارات مرتبطة بهذه الوحدة لاستيراد الأسئلة إليها.',
          });
        }
      }

      const parsedZip = parseQti21ZipBuffer(new Uint8Array(zipBuffer), {
        defaultDifficultyLevel: payload.difficultyLevel,
        defaultGradeBand: payload.gradeBand as GradeBand,
      });

      const mappedItems = parsedZip.items.map((draft, index) => {
        const skill = targetSkills[index % targetSkills.length];
        return { index, draft, skill };
      });

      const previewItems = mappedItems.map(({ index, draft, skill }) => ({
        index,
        sourceFile: draft.sourceFile,
        qtiIdentifier: draft.qtiIdentifier,
        qtiTitle: draft.qtiTitle,
        questionText: draft.questionText,
        questionType: draft.questionType,
        difficultyLevel: draft.difficultyLevel,
        gradeBand: draft.gradeBand,
        explanation: draft.explanation,
        optionsCount: draft.options.length,
        targetSkillId: skill.id,
        targetSkillCode: skill.skillCode,
        targetSkillTitle: skill.title,
        warnings: draft.warnings,
      }));

      if (payload.dryRun) {
        return res.json({
          dryRun: true,
          manifestTitle: parsedZip.manifestTitle,
          totalXmlFilesScanned: parsedZip.totalXmlFilesScanned,
          importedCount: 0,
          items: previewItems,
          warnings: parsedZip.warnings,
          errors: parsedZip.errors,
        });
      }

      const selectedSet =
        payload.selectedIndexes && payload.selectedIndexes.length > 0
          ? new Set(payload.selectedIndexes)
          : null;

      const toInsert = mappedItems.filter((m) => !selectedSet || selectedSet.has(m.index));
      if (toInsert.length === 0) {
        return res.status(400).json({
          error: 'لم يتم اختيار أي سؤال صالح للاستيراد.',
        });
      }

      const createdQuestions = await bulkCreateQtiQuestions({
        items: toInsert.map(({ draft, skill }) => ({
          skillId: skill.id,
          questionText: draft.questionText,
          questionType: draft.questionType,
          difficultyLevel: draft.difficultyLevel,
          answerKeyJson: draft.answerKeyJson,
          explanation: draft.explanation,
          rationaleCorrect: draft.rationaleCorrect,
          commonWrongReasons: draft.commonWrongReasons,
          expectedErrorType: draft.expectedErrorType,
          hints: draft.hints,
          expectedTimeSec: draft.expectedTimeSec,
          gradeBand: draft.gradeBand,
          rubricJson: draft.rubricJson,
          options: draft.options,
        })),
        fileName: payload.fileName || 'qti-package.zip',
        targetMode: payload.targetMode,
        unitId: resolvedUnitId,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({
        dryRun: false,
        manifestTitle: parsedZip.manifestTitle,
        totalXmlFilesScanned: parsedZip.totalXmlFilesScanned,
        importedCount: createdQuestions.length,
        items: previewItems,
        createdQuestions,
        warnings: parsedZip.warnings,
        errors: parsedZip.errors,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'تعذّر تحليل أو استيراد حزمة QTI v2.1.';
      return res.status(400).json({ error: message });
    }
  }
);

// GET /api/questions
questionsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'لا تملك صلاحية استعراض بنك الأسئلة أو مفاتيح الإجابة.',
      });
    }

    const rawUnitId = req.query.unitId ? Number(req.query.unitId) : undefined;
    if (rawUnitId !== undefined && (!Number.isInteger(rawUnitId) || rawUnitId <= 0)) {
      return res.status(400).json({ error: 'معرّف الوحدة الدراسية غير صالح.' });
    }

    const rawSkillId = req.query.skillId ? Number(req.query.skillId) : undefined;
    if (rawSkillId !== undefined && (!Number.isInteger(rawSkillId) || rawSkillId <= 0)) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const rawDifficulty = req.query.difficulty ? Number(req.query.difficulty) : undefined;
    if (
      rawDifficulty !== undefined &&
      (!Number.isInteger(rawDifficulty) || rawDifficulty < 1 || rawDifficulty > 5)
    ) {
      return res.status(400).json({ error: 'مستوى الصعوبة يجب أن يكون بين ١ و ٥.' });
    }

    const rawAi = req.query.aiGenerated;
    const aiGenerated =
      rawAi === 'true' ? true : rawAi === 'false' ? false : undefined;

    const questions = await listQuestions({
      subjectCode: typeof req.query.subject === 'string' ? req.query.subject : undefined,
      unitId: rawUnitId,
      skillId: rawSkillId,
      questionType: typeof req.query.type === 'string' ? req.query.type : undefined,
      difficultyLevel: rawDifficulty,
      reviewStatus: typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus : undefined,
      publishStatus:
        typeof req.query.publishStatus === 'string' ? req.query.publishStatus : undefined,
      gradeBand: typeof req.query.gradeBand === 'string' ? req.query.gradeBand : undefined,
      aiGenerated,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      onlyApprovedPublished: access.level === 'author',
    });

    return res.json({ questions, accessLevel: access.level });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل بنك الأسئلة.';
    return res.status(500).json({ error: message });
  }
});

// -----------------------------------------------------------------------------
// Question Bank Depth Engine (25 Questions per Micro-Skill) Endpoints
// -----------------------------------------------------------------------------

const generateBatchSchema = z.object({
  batchSize: z.number().int().min(1).max(8).default(6),
});

const bulkApproveSchema = z
  .object({
    approveAll: z.boolean().optional(),
    unitId: z.number().int().positive().optional(),
    skillId: z.number().int().positive().optional(),
    batchId: z.number().int().positive().optional(),
    questionIds: z.array(z.number().int().positive()).max(250).optional(),
    onlyQaPassed: z.boolean().default(true),
  })
  .refine(
    (d) =>
      Boolean(
        d.approveAll ||
          d.unitId ||
          d.skillId ||
          d.batchId ||
          (d.questionIds && d.questionIds.length > 0)
      ),
    { message: 'يجب تحديد الوحدة أو المهارة أو الدفعة أو قائمة الأسئلة المراد اعتمادها.' }
  );

// GET /api/questions/bank-depth/overview
questionsRouter.get('/bank-depth/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'استوديو عمق بنك الأسئلة مخصص للمعلمين والمشرفين الأكاديميين وإدارة المنصة فقط.',
      });
    }
    const overview = await getBankDepthOverview();
    return res.json({ overview, accessLevel: access.level });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'تعذّر تحميل لوحة عمق بنك الأسئلة.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/questions/bank-depth/skills/:skillId
questionsRouter.get('/bank-depth/skills/:skillId', requireAuth, async (req: AuthRequest, res) => {
  const skillId = Number(req.params.skillId);
  if (!Number.isInteger(skillId) || skillId <= 0) {
    return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
  }

  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'استعراض مصفوفة عمق المهارة مخصص للمعلمين والمشرفين وإدارة المنصة فقط.',
      });
    }
    const batchSize = req.query.batchSize ? Number(req.query.batchSize) : 6;
    const detail = await getSkillBankDepthDetail(skillId, {
      batchSize: Number.isInteger(batchSize) ? batchSize : 6,
    });
    if (!detail) {
      return res.status(404).json({ error: 'المهارة المطلوبة غير موجودة.' });
    }
    return res.json({ detail, accessLevel: access.level });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل تفاصيل عمق المهارة.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/questions/bank-depth/skills/:skillId/generate
questionsRouter.post(
  '/bank-depth/skills/:skillId/generate',
  batchGenerateLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const skillId = Number(req.params.skillId);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'توليد دفعات بنك الأسئلة مخصص للمعلمين والمشرفين الأكاديميين وإدارة المنصة فقط.',
      });
    }

    const parsed = generateBatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'حجم الدفعة المطلوب غير صالح (1–8).',
      });
    }

    try {
      const result = await generateStagedSkillBatch({
        skillId,
        batchSize: parsed.data.batchSize,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'تعذّر توليد الدفعة المكمّلة للمهارة.';
      return res.status(400).json({ error: message });
    }
  }
);

// POST /api/questions/bank-depth/skills/:skillId/audit
questionsRouter.post(
  '/bank-depth/skills/:skillId/audit',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const skillId = Number(req.params.skillId);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const access = await resolveQuestionBankAccess(req);
    if (access.level !== 'full' && access.level !== 'review') {
      return res.status(403).json({
        error: 'تدقيق جودة أسئلة المهارة مخصص للمشرف الأكاديمي ومدير المنصة فقط.',
      });
    }

    try {
      const audit = await auditSkillQuestionsQa(skillId);
      return res.json({ audit });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تنفيذ التدقيق الآلي للمهارة.';
      return res.status(500).json({ error: message });
    }
  }
);

// POST /api/questions/bank-depth/approve
questionsRouter.post(
  '/bank-depth/approve',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const access = await resolveQuestionBankAccess(req);
    if (access.level !== 'full' && access.level !== 'review') {
      return res.status(403).json({
        error: 'اعتماد الدفعات ونشرها مخصص للمشرف الأكاديمي ومدير المنصة فقط.',
      });
    }

    const parsed = bulkApproveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الاعتماد الجماعي غير صالحة.',
      });
    }

    try {
      const result = await bulkApproveBankDepthQuestions({
        approveAll: parsed.data.approveAll,
        unitId: parsed.data.unitId,
        skillId: parsed.data.skillId,
        batchId: parsed.data.batchId,
        questionIds: parsed.data.questionIds,
        onlyQaPassed: parsed.data.approveAll ? true : parsed.data.onlyQaPassed,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'تعذّر اعتماد ونشر الدفعة المحددة.';
      return res.status(500).json({ error: message });
    }
  }
);

// GET /api/questions/:id
questionsRouter.get('/:id', requireAuth, async (req: AuthRequest, res) => {
  const questionId = Number(req.params.id);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return res.status(400).json({ error: 'معرّف السؤال غير صالح.' });
  }

  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'لا تملك صلاحية عرض تفاصيل الأسئلة ومفاتيح التصحيح.',
      });
    }

    const question = await getQuestionById(questionId, access.level === 'author');
    if (!question) {
      return res.status(404).json({ error: 'السؤال المطلوب غير موجود أو غير منشور بعد.' });
    }
    return res.json({ question });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل تفاصيل السؤال.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/questions (Platform Super Admin, Academic Supervisor, or Teacher; always starts pending_review + draft)
questionsRouter.post(
  '/',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'إضافة الأسئلة إلى البنك مخصصة للمعلمين والمشرفين الأكاديميين وإدارة المنصة فقط.',
      });
    }

    const parsed = createQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات السؤال غير مكتملة أو غير صالحة.',
      });
    }

    try {
      const created = await createQuestion({
        skillId: parsed.data.skillId,
        questionText: parsed.data.questionText,
        questionType: parsed.data.questionType as QuestionType,
        difficultyLevel: parsed.data.difficultyLevel,
        answerKeyJson: parsed.data.answerKeyJson,
        explanation: parsed.data.explanation,
        rationaleCorrect: parsed.data.rationaleCorrect,
        commonWrongReasons: parsed.data.commonWrongReasons,
        expectedErrorType: (parsed.data.expectedErrorType as ErrorType | null | undefined) ?? null,
        hints: parsed.data.hints,
        expectedTimeSec: parsed.data.expectedTimeSec,
        gradeBand: parsed.data.gradeBand as GradeBand,
        rubricJson: (parsed.data.rubricJson as Record<string, unknown> | null | undefined) ?? null,
        aiGenerated: parsed.data.aiGenerated,
        options: parsed.data.options,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({ question: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء السؤال الجديد.';
      return res.status(400).json({ error: message });
    }
  }
);

// PATCH /api/questions/:id (Platform Super Admin OR Academic Supervisor)
questionsRouter.patch(
  '/:id',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const access = await resolveQuestionBankAccess(req);
    if (access.level !== 'full' && access.level !== 'review') {
      return res.status(403).json({
        error: 'تعديل الأسئلة مخصص لمدير المنصة والمشرف الأكاديمي فقط.',
      });
    }

    const questionId = Number(req.params.id);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.' });
    }

    const parsed = updateQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات تحديث السؤال غير صالحة.',
      });
    }

    try {
      const updated = await updateQuestion({
        questionId,
        questionText: parsed.data.questionText,
        difficultyLevel: parsed.data.difficultyLevel,
        answerKeyJson: parsed.data.answerKeyJson,
        explanation: parsed.data.explanation,
        rationaleCorrect: parsed.data.rationaleCorrect,
        commonWrongReasons: parsed.data.commonWrongReasons,
        expectedErrorType: parsed.data.expectedErrorType as ErrorType | null | undefined,
        hints: parsed.data.hints,
        expectedTimeSec: parsed.data.expectedTimeSec,
        gradeBand: parsed.data.gradeBand as GradeBand | undefined,
        rubricJson: parsed.data.rubricJson as Record<string, unknown> | null | undefined,
        options: parsed.data.options,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'السؤال غير موجود.' });
      }
      return res.json({ question: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث السؤال.';
      return res.status(500).json({ error: message });
    }
  }
);

// PATCH /api/questions/:id/review (Platform Super Admin OR Academic Supervisor — enforces Human Approval Gate)
questionsRouter.patch(
  '/:id/review',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const questionId = Number(req.params.id);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.' });
    }

    const access = await resolveQuestionBankAccess(req);
    if (access.level !== 'full' && access.level !== 'review') {
      return res.status(403).json({
        error: 'اعتماد الأسئلة ونشرها مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const parsed = reviewQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات المراجعة غير صالحة.',
      });
    }

    try {
      const updated = await reviewAndPublishQuestion({
        questionId,
        reviewStatus: parsed.data.reviewStatus as QuestionReviewStatus | undefined,
        publishStatus: parsed.data.publishStatus as QuestionPublishStatus | undefined,
        actorUserId: req.authUser!.id,
        actorRole: access.actorRole,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'السؤال غير موجود.' });
      }
      return res.json({ question: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث حالة مراجعة السؤال.';
      const isGateError = message.includes('لا يمكن نشر') || message.includes('لا يجوز نشر');
      return res.status(isGateError ? 400 : 500).json({ error: message });
    }
  }
);

// POST /api/questions/:id/test-grade (Live deterministic server-side grading simulator for reviewers/teachers)
questionsRouter.post(
  '/:id/test-grade',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const questionId = Number(req.params.id);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.' });
    }

    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'لا تملك صلاحية اختبار التصحيح في بنك الأسئلة.',
      });
    }

    const parsed = testGradeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'صيغة الإجابة المرسلة للتجربة غير صالحة.' });
    }

    try {
      const question = await getQuestionById(questionId, access.level === 'author');
      if (!question) {
        return res.status(404).json({ error: 'السؤال غير موجود أو غير متاح لدورك.' });
      }

      const evaluation = evaluateStudentResponse({
        questionType: question.questionType as QuestionType,
        answerKey: question.answerKeyJson,
        options: question.options,
        expectedErrorType: question.expectedErrorType,
        rubric: (question.rubricJson as QuestionRubric | null) ?? null,
        submittedAnswer: parsed.data.submittedAnswer,
      });

      return res.json({ evaluation });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تنفيذ اختبار التصحيح.';
      return res.status(500).json({ error: message });
    }
  }
);

export { questionsRouter };
