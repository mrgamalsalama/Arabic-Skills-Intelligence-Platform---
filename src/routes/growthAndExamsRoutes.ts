import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  assignExamBlueprintDigitally,
  dispatchDifferentiatedInterventionBatch,
  generateAndSaveExamBlueprint,
  getDifferentiatedGroupingSuggestions,
  getExamBlueprintDetail,
  getParentWeeklyDigest,
  getWeeklyMasteryChallenge,
  listExamBlueprintsAndUnits,
  swapExamBlueprintQuestion,
} from '../repositories/growthAndExamsRepository.ts';
import { validateCognitiveDistribution } from '../shared/growthAndExams.ts';
import { hasEffectivePermission, type Permission, type UserRole } from '../shared/rbac.ts';
import {
  assertMandatoryIdempotencyKey,
  DomainValidationError,
} from '../shared/remediationValidation.ts';

const growthAndExamsRouter = Router({ mergeParams: true });
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 45 });

function canUseEducatorTools(role: UserRole, delegated?: readonly Permission[]): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'academic_supervisor' ||
    role === 'teacher' ||
    hasEffectivePermission(role, 'teacher:manage_assignments', delegated)
  );
}

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new Error('صيغة تاريخ الاستحقاق غير صالحة.');
  }
  return d;
}

// ============================================================
// 1. DIFFERENTIATED REMEDIATION GROUPING STUDIO
// ============================================================

growthAndExamsRouter.get(
  '/teacher/differentiated-groups',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'أداة التجميع العلاجي مخصصة للمعلمين والإشراف فقط.' });
    }

    const classroomId = Number(req.query.classroomId);
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return res.status(400).json({ error: 'يرجى تحديد فصل دراسي صالح.' });
    }

    try {
      const data = await getDifferentiatedGroupingSuggestions({
        organizationId: req.tenant!.organizationId,
        classroomId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });
      return res.json(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحليل مجموعات الفصل.';
      const status = message.includes('غير مصرح') ? 403 : 400;
      return res.status(status).json({ error: message });
    }
  }
);

const dispatchBatchSchema = z.object({
  classroomId: z.number().int().positive('يرجى تحديد الفصل الدراسي.'),
  batchTitle: z.string().trim().min(3, 'عنوان الدفعة العلاجية مطلوب.').max(120),
  dueAt: z.string().optional().nullable(),
  createAssignments: z.boolean().default(true),
  idempotencyKey: z.string().trim().optional(),
  groups: z
    .array(
      z.object({
        groupNameAr: z.string().trim().min(2).max(120),
        groupType: z.enum(['remediation', 'reinforcement', 'enrichment']),
        targetSkillId: z.number().int().positive(),
        dominantErrorType: z.string().trim().max(64).default('rule_application'),
        instructionsAr: z.string().trim().min(3).max(800),
        targetMasteryScore: z.number().int().min(60).max(100).default(85),
        studentIds: z.array(z.number().int().positive()).min(1).max(100),
      })
    )
    .min(1, 'يلزم وجود مجموعة واحدة على الأقل للإسناد.')
    .max(10),
});

growthAndExamsRouter.post(
  '/teacher/differentiated-groups/dispatch',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية إسناد الدفعات العلاجية.' });
    }

    const parsed = dispatchBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الدفعة العلاجية غير مكتملة.',
      });
    }

    try {
      const headerKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : typeof req.headers['x-idempotency-key'] === 'string'
            ? req.headers['x-idempotency-key']
            : undefined;
      const idempotencyKey = assertMandatoryIdempotencyKey(
        parsed.data.idempotencyKey ?? headerKey
      );

      const dueAt = parseOptionalDate(parsed.data.dueAt);
      const result = await dispatchDifferentiatedInterventionBatch({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId,
        batchTitle: parsed.data.batchTitle,
        dueAt,
        createAssignments: parsed.data.createAssignments,
        idempotencyKey,
        groups: parsed.data.groups,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error: unknown) {
      if (error instanceof DomainValidationError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const message = error instanceof Error ? error.message : 'تعذّر إسناد الدفعة العلاجية.';
      const status = message.includes('غير مصرح') ? 403 : 400;
      return res.status(status).json({ error: message });
    }
  }
);

// ============================================================
// 2. TABLE-OF-SPECIFICATIONS EXAM BLUEPRINT GENERATOR
// ============================================================

growthAndExamsRouter.get(
  '/exams/blueprints',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'مولّد الاختبارات مخصص للمعلمين والإشراف فقط.' });
    }

    const rawCls = req.query.classroomId ? Number(req.query.classroomId) : null;
    if (rawCls !== null && (!Number.isInteger(rawCls) || rawCls <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }

    try {
      const data = await listExamBlueprintsAndUnits({
        organizationId: req.tenant!.organizationId,
        classroomId: rawCls,
      });
      return res.json(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل سجل الاختبارات.';
      return res.status(500).json({ error: message });
    }
  }
);

growthAndExamsRouter.get(
  '/exams/blueprints/:blueprintId',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية عرض نماذج الاختبارات.' });
    }

    const blueprintId = Number(req.params.blueprintId);
    if (!Number.isInteger(blueprintId) || blueprintId <= 0) {
      return res.status(400).json({ error: 'معرّف الاختبار غير صالح.' });
    }

    try {
      const blueprint = await getExamBlueprintDetail({
        organizationId: req.tenant!.organizationId,
        blueprintId,
      });
      if (!blueprint) {
        return res.status(404).json({ error: 'الاختبار غير موجود.' });
      }
      return res.json({ blueprint });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل تفاصيل الاختبار.';
      return res.status(500).json({ error: message });
    }
  }
);

const generateExamSchema = z
  .object({
    title: z.string().trim().min(3, 'عنوان الاختبار مطلوب (٣ أحرف على الأقل).').max(140),
    gradeLabel: z.string().trim().min(1).max(60).default('عام'),
    classroomId: z.number().int().positive().nullable().optional(),
    unitCodes: z.array(z.string().trim().min(3).max(40)).max(16).default([]),
    passageIds: z.array(z.number().int().positive()).max(2).optional().default([]),
    totalQuestions: z.number().int().min(3).max(30).default(15),
    marksPerQuestion: z.number().int().min(1).max(5).default(1),
    cognitiveDistribution: z.object({
      recallComprehensionPct: z.number().int().min(0).max(100),
      applicationPct: z.number().int().min(0).max(100),
      analysisPct: z.number().int().min(0).max(100),
    }),
  })
  .refine((data) => data.unitCodes.length > 0 || (data.passageIds?.length ?? 0) > 0, {
    message: 'اختر وحدة واحدة أو نص قراءة ممتد واحد على الأقل.',
  });

growthAndExamsRouter.post(
  '/exams/blueprints/generate',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية توليد الاختبارات.' });
    }

    const parsed = generateExamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'إعدادات جدول المواصفات غير صالحة.',
      });
    }

    if (!validateCognitiveDistribution(parsed.data.cognitiveDistribution)) {
      return res.status(400).json({
        error: 'يجب أن يساوي مجموع نسب المستويات المعرفية (تذكّر وفهم + تطبيق + تحليل) ١٠٠٪ بالضبط.',
      });
    }

    try {
      const blueprint = await generateAndSaveExamBlueprint({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId ?? null,
        title: parsed.data.title,
        gradeLabel: parsed.data.gradeLabel,
        unitCodes: parsed.data.unitCodes,
        passageIds: parsed.data.passageIds,
        totalQuestions: parsed.data.totalQuestions,
        marksPerQuestion: parsed.data.marksPerQuestion,
        cognitiveDistribution: parsed.data.cognitiveDistribution,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ blueprint });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر توليد الاختبار.';
      const status = message.includes('غير مصرح') ? 403 : 400;
      return res.status(status).json({ error: message });
    }
  }
);

const swapQuestionSchema = z.object({
  replaceQuestionId: z.number().int().positive(),
});

growthAndExamsRouter.post(
  '/exams/blueprints/:blueprintId/swap-question',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعديل أسئلة الاختبار.' });
    }

    const blueprintId = Number(req.params.blueprintId);
    if (!Number.isInteger(blueprintId) || blueprintId <= 0) {
      return res.status(400).json({ error: 'معرّف الاختبار غير صالح.' });
    }

    const parsed = swapQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.' });
    }

    try {
      const blueprint = await swapExamBlueprintQuestion({
        organizationId: req.tenant!.organizationId,
        blueprintId,
        replaceQuestionId: parsed.data.replaceQuestionId,
      });
      return res.json({ blueprint });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر استبدال السؤال.';
      return res.status(400).json({ error: message });
    }
  }
);

const assignExamSchema = z.object({
  classroomId: z.number().int().positive('يرجى اختيار الفصل الدراسي لإسناد الاختبار.'),
  dueAt: z.string().optional().nullable(),
});

growthAndExamsRouter.post(
  '/exams/blueprints/:blueprintId/assign',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!canUseEducatorTools(req.tenant!.role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية إسناد الاختبار كواجب إلكتروني.' });
    }

    const blueprintId = Number(req.params.blueprintId);
    if (!Number.isInteger(blueprintId) || blueprintId <= 0) {
      return res.status(400).json({ error: 'معرّف الاختبار غير صالح.' });
    }

    const parsed = assignExamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إسناد الاختبار غير صالحة.',
      });
    }

    try {
      const dueAt = parseOptionalDate(parsed.data.dueAt);
      const result = await assignExamBlueprintDigitally({
        organizationId: req.tenant!.organizationId,
        blueprintId,
        classroomId: parsed.data.classroomId,
        dueAt,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إسناد الاختبار الإلكتروني.';
      const status = message.includes('غير مصرح') ? 403 : 400;
      return res.status(status).json({ error: message });
    }
  }
);

// ============================================================
// 3. WEEKLY MASTERY CHALLENGE (FAIR 3-CATEGORY LEADERBOARD)
// ============================================================

growthAndExamsRouter.get(
  '/weekly-challenge',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (req.tenant!.role === 'parent') {
      return res.status(403).json({ error: 'لوحة سباق الإتقان مخصصة للطلاب والمعلمين.' });
    }

    const scope = req.query.scope === 'classroom' ? 'classroom' : 'school';
    const rawCls = req.query.classroomId ? Number(req.query.classroomId) : null;
    if (rawCls !== null && (!Number.isInteger(rawCls) || rawCls <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }

    try {
      const data = await getWeeklyMasteryChallenge({
        organizationId: req.tenant!.organizationId,
        scope,
        classroomId: rawCls,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });
      return res.json(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل سباق الإتقان الأسبوعي.';
      return res.status(500).json({ error: message });
    }
  }
);

// ============================================================
// 4. PARENT 10-MINUTE WEEKLY DIGEST (STRICT GUARDIAN ISOLATION)
// ============================================================

growthAndExamsRouter.get(
  '/parent/weekly-digest/:studentId',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
    }

    try {
      const data = await getParentWeeklyDigest({
        organizationId: req.tenant!.organizationId,
        studentId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });
      return res.json(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل الملخص الأسبوعي.';
      const status = message.includes('غير مصرح') || message.includes('غير مسجل') ? 403 : 400;
      return res.status(status).json({ error: message });
    }
  }
);

export { growthAndExamsRouter };
