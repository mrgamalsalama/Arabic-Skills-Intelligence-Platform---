import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  requirePlatformAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listUserMemberships } from '../repositories/organizationsRepository.ts';
import {
  createQuestion,
  getQuestionById,
  getQuestionsSummary,
  listQuestions,
  reviewAndPublishQuestion,
  updateQuestion,
} from '../repositories/questionsRepository.ts';
import { evaluateStudentResponse, type QuestionRubric } from '../shared/grading.ts';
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

type QuestionBankAccessLevel = 'full' | 'review' | 'read_published' | 'none';

/**
 * Enforces strict server-side Answer Key Isolation:
 * - platform_super_admin: full authoring, editing, review, publishing
 * - academic_supervisor: read all + human review/approval/publishing gate
 * - teacher: read ONLY approved & published questions (never drafts/unapproved)
 * - student / parent / unauthorized: HTTP 403 Forbidden (answer keys are NEVER exposed)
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
    return { level: 'read_published', actorRole: 'teacher' };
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

// GET /api/questions/summary
questionsRouter.get('/summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'بنك الأسئلة ومفاتيح التصحيح مخصصة للمعلمين والمشرفين وإدارة المنصة فقط.',
      });
    }

    const summary = await getQuestionsSummary(access.level === 'read_published');
    return res.json({ summary, accessLevel: access.level });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل ملخص بنك الأسئلة.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/questions
questionsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const access = await resolveQuestionBankAccess(req);
    if (access.level === 'none') {
      return res.status(403).json({
        error: 'لا تملك صلاحية استعراض بنك الأسئلة أو مفاتيح الإجابة.',
      });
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
      skillId: rawSkillId,
      questionType: typeof req.query.type === 'string' ? req.query.type : undefined,
      difficultyLevel: rawDifficulty,
      reviewStatus: typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus : undefined,
      publishStatus:
        typeof req.query.publishStatus === 'string' ? req.query.publishStatus : undefined,
      gradeBand: typeof req.query.gradeBand === 'string' ? req.query.gradeBand : undefined,
      aiGenerated,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      onlyApprovedPublished: access.level === 'read_published',
    });

    return res.json({ questions, accessLevel: access.level });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل بنك الأسئلة.';
    return res.status(500).json({ error: message });
  }
});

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

    const question = await getQuestionById(questionId, access.level === 'read_published');
    if (!question) {
      return res.status(404).json({ error: 'السؤال المطلوب غير موجود أو غير منشور بعد.' });
    }
    return res.json({ question });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل تفاصيل السؤال.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/questions (Platform Super Admin only; always starts pending_review + draft)
questionsRouter.post(
  '/',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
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
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({ question: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء السؤال الجديد.';
      return res.status(400).json({ error: message });
    }
  }
);

// PATCH /api/questions/:id (Platform Super Admin only)
questionsRouter.patch(
  '/:id',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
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
        actorRole: req.authUser!.platformRole,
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
      const question = await getQuestionById(questionId, access.level === 'read_published');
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
