import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listUserMemberships } from '../repositories/organizationsRepository.ts';
import {
  addSkillPrerequisite,
  bulkImportSkills,
  createSkill,
  getSkillById,
  getSkillsDomainSummary,
  getSkillsGraphData,
  listSkills,
  removeSkillPrerequisite,
  updateSkill,
  updateSkillPublishStatus,
} from '../repositories/skillsRepository.ts';
import {
  COGNITIVE_LEVELS,
  GRAMMAR_TIERS,
  PUBLISH_STATUSES,
  SKILL_CODE_REGEX,
  TRACK_TYPES,
  isValidGradeRange,
  type CognitiveLevel,
  type GrammarTier,
  type PublishStatus,
  type TrackType,
} from '../shared/skills.ts';
import { SKILL_IMPORT_MAX_ROWS } from '../shared/skillsGraph.ts';

const skillsRouter = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });

const masteryCriteriaSchema = z.object({
  minMasteryScore: z.number().int().min(50).max(100).default(85),
  minAttempts: z.number().int().min(3).max(50).default(6),
  minQuestionTypes: z.number().int().min(1).max(10).default(2),
  verificationRequired: z.boolean().default(true),
});

const createSkillSchema = z
  .object({
    subjectCode: z.enum(['RD', 'VC', 'GR', 'MO', 'SP', 'WR', 'RH', 'LC']),
    skillCode: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => SKILL_CODE_REGEX.test(v), {
        message: 'رمز المهارة يجب أن يكون بالصيغة مثل RD-01-02 أو GR-FA-01.',
      }),
    title: z.string().trim().min(4, 'اسم المهارة يجب أن يكون ٤ أحرف على الأقل').max(140),
    description: z.string().trim().min(10, 'وصف المهارة مطلوب').max(600),
    learningObjectives: z.array(z.string().trim().min(2).max(200)).default([]),
    minGrade: z.number().int().min(1).max(12),
    maxGrade: z.number().int().min(1).max(12),
    cognitiveLevel: z.enum(COGNITIVE_LEVELS as [string, ...string[]]),
    difficultyLevels: z
      .array(z.number().int().min(1).max(5))
      .min(1, 'اختر مستوى صعوبة واحدًا على الأقل'),
    masteryCriteria: masteryCriteriaSchema.default({
      minMasteryScore: 85,
      minAttempts: 6,
      minQuestionTypes: 2,
      verificationRequired: true,
    }),
    commonErrors: z.array(z.string().trim().min(2).max(200)).default([]),
    explanationContent: z.string().trim().max(2000).optional().nullable(),
    trackType: z.enum(TRACK_TYPES as [string, ...string[]]).default('micro_skills'),
    grammarTier: z.enum(GRAMMAR_TIERS as [string, ...string[]]).optional().nullable(),
    publishStatus: z.enum(PUBLISH_STATUSES as [string, ...string[]]).default('draft'),
    prerequisiteSkillIds: z.array(z.number().int().positive()).optional(),
  })
  .refine((data) => isValidGradeRange(data.minGrade, data.maxGrade), {
    message: 'نطاق الصفوف غير صالح: يجب أن يكون الصف الأدنى أصغر من أو يساوي الصف الأعلى (١–١٢).',
  });

const updateSkillSchema = z
  .object({
    title: z.string().trim().min(4).max(140).optional(),
    description: z.string().trim().min(10).max(600).optional(),
    learningObjectives: z.array(z.string().trim().min(2).max(200)).optional(),
    minGrade: z.number().int().min(1).max(12).optional(),
    maxGrade: z.number().int().min(1).max(12).optional(),
    cognitiveLevel: z.enum(COGNITIVE_LEVELS as [string, ...string[]]).optional(),
    difficultyLevels: z.array(z.number().int().min(1).max(5)).min(1).optional(),
    masteryCriteria: masteryCriteriaSchema.optional(),
    commonErrors: z.array(z.string().trim().min(2).max(200)).optional(),
    explanationContent: z.string().trim().max(2000).optional().nullable(),
    trackType: z.enum(TRACK_TYPES as [string, ...string[]]).optional(),
    grammarTier: z.enum(GRAMMAR_TIERS as [string, ...string[]]).optional().nullable(),
    bumpVersion: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.minGrade === undefined ||
      data.maxGrade === undefined ||
      isValidGradeRange(data.minGrade, data.maxGrade),
    {
      message: 'نطاق الصفوف غير صالح.',
    }
  );

const updateStatusSchema = z.object({
  publishStatus: z.enum(PUBLISH_STATUSES as [string, ...string[]]),
});

const addPrerequisiteSchema = z.object({
  prerequisiteSkillId: z.number().int().positive(),
  strength: z.enum(['required', 'recommended']).default('required'),
});

const rawImportCellSchema = z.union([z.string().max(4000), z.number(), z.null()]).optional();

const bulkImportSkillsSchema = z.object({
  dryRun: z.boolean().default(true),
  duplicateStrategy: z.enum(['skip', 'update']).default('skip'),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().positive().optional(),
        subjectCode: rawImportCellSchema,
        skillCode: rawImportCellSchema,
        title: rawImportCellSchema,
        description: rawImportCellSchema,
        minGrade: rawImportCellSchema,
        maxGrade: rawImportCellSchema,
        cognitiveLevel: rawImportCellSchema,
        trackType: rawImportCellSchema,
        grammarTier: rawImportCellSchema,
        learningObjectives: rawImportCellSchema,
        commonErrors: rawImportCellSchema,
        explanationContent: rawImportCellSchema,
        prerequisiteCodes: rawImportCellSchema,
      })
    )
    .min(1, 'يجب أن يحتوي ملف الاستيراد على صف واحد على الأقل.')
    .max(SKILL_IMPORT_MAX_ROWS, `الحد الأقصى للاستيراد في الدفعة الواحدة هو ${SKILL_IMPORT_MAX_ROWS} مهارة.`),
});

type SkillAuthorRole = 'platform_super_admin' | 'academic_supervisor' | null;

async function resolveSkillAuthorRole(req: AuthRequest): Promise<SkillAuthorRole> {
  const user = req.authUser;
  if (!user) return null;
  if (user.platformRole === 'platform_super_admin') return 'platform_super_admin';
  const memberships = await listUserMemberships(user.id);
  const isActiveSupervisor = memberships.some(
    (m) => m.status === 'active' && m.role === 'academic_supervisor'
  );
  return isActiveSupervisor ? 'academic_supervisor' : null;
}

async function canReviewCentralSkills(req: AuthRequest): Promise<boolean> {
  return (await resolveSkillAuthorRole(req)) !== null;
}

// GET /api/skills/summary
skillsRouter.get('/summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    const includeUnpublished = await canReviewCentralSkills(req);
    const summary = await getSkillsDomainSummary(includeUnpublished);
    res.json({ summary });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل ملخص المهارات.';
    res.status(500).json({ error: message });
  }
});

// GET /api/skills/graph
skillsRouter.get('/graph', requireAuth, async (req: AuthRequest, res) => {
  try {
    const includeUnpublished = await canReviewCentralSkills(req);
    const graph = await getSkillsGraphData(includeUnpublished);
    res.json(graph);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل بيانات الشجرة التفاعلية.';
    res.status(500).json({ error: message });
  }
});

// POST /api/skills/bulk-import (Platform Super Admin OR Academic Supervisor)
skillsRouter.post(
  '/bulk-import',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'استيراد المهارات الجماعي مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const parsed = bulkImportSkillsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات ملف الاستيراد غير صالحة.',
      });
    }

    try {
      // Academic supervisors propose skills into review workflow; Platform Super Admin publishes/drafts
      const defaultPublishStatus: PublishStatus =
        actorRole === 'platform_super_admin' ? 'published' : 'in_review';

      const result = await bulkImportSkills({
        rows: parsed.data.rows,
        dryRun: parsed.data.dryRun,
        duplicateStrategy: parsed.data.duplicateStrategy,
        defaultPublishStatus,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });

      return res.status(parsed.data.dryRun ? 200 : 201).json(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر استيراد المهارات.';
      return res.status(500).json({ error: message });
    }
  }
);

// GET /api/skills
skillsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const includeUnpublished = await canReviewCentralSkills(req);
    const rawGrade = req.query.grade ? Number(req.query.grade) : undefined;
    if (
      rawGrade !== undefined &&
      (!Number.isInteger(rawGrade) || rawGrade < 1 || rawGrade > 12)
    ) {
      return res.status(400).json({ error: 'رقم الصف يجب أن يكون بين ١ و ١٢.' });
    }

    const skills = await listSkills({
      subjectCode: typeof req.query.subject === 'string' ? req.query.subject : undefined,
      grade: rawGrade,
      trackType: typeof req.query.track === 'string' ? req.query.track : undefined,
      grammarTier: typeof req.query.grammarTier === 'string' ? req.query.grammarTier : undefined,
      publishStatus: typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      includeUnpublished,
    });

    return res.json({ skills });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل خريطة المهارات.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/skills/:id
skillsRouter.get('/:id', requireAuth, async (req: AuthRequest, res) => {
  const skillId = Number(req.params.id);
  if (!Number.isInteger(skillId) || skillId <= 0) {
    return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
  }

  try {
    const includeUnpublished = await canReviewCentralSkills(req);
    const skill = await getSkillById(skillId, includeUnpublished);
    if (!skill) {
      return res.status(404).json({ error: 'المهارة المطلوبة غير موجودة.' });
    }
    return res.json({ skill });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل تفاصيل المهارة.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/skills (Platform Super Admin OR Academic Supervisor proposal)
skillsRouter.post(
  '/',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'إضافة المهارات مخصصة لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const parsed = createSkillSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات المهارة غير صالحة.',
      });
    }

    // Ensure skillCode prefix matches selected subjectCode
    if (!parsed.data.skillCode.startsWith(`${parsed.data.subjectCode}-`)) {
      return res.status(400).json({
        error: `يجب أن يبدأ رمز المهارة برمز المجال المختار (${parsed.data.subjectCode}-).`,
      });
    }

    // Academic supervisors create proposals in draft or in_review (cannot directly publish without review)
    const effectivePublishStatus: PublishStatus =
      actorRole === 'platform_super_admin'
        ? (parsed.data.publishStatus as PublishStatus)
        : parsed.data.publishStatus === 'draft'
          ? 'draft'
          : 'in_review';

    try {
      const skill = await createSkill({
        subjectCode: parsed.data.subjectCode,
        skillCode: parsed.data.skillCode,
        title: parsed.data.title,
        description: parsed.data.description,
        learningObjectives: parsed.data.learningObjectives,
        minGrade: parsed.data.minGrade,
        maxGrade: parsed.data.maxGrade,
        cognitiveLevel: parsed.data.cognitiveLevel as CognitiveLevel,
        difficultyLevels: Array.from(new Set(parsed.data.difficultyLevels)).sort((a, b) => a - b),
        masteryCriteria: parsed.data.masteryCriteria,
        commonErrors: parsed.data.commonErrors,
        explanationContent: parsed.data.explanationContent,
        trackType: parsed.data.trackType as TrackType,
        grammarTier: (parsed.data.grammarTier as GrammarTier | null | undefined) ?? null,
        publishStatus: effectivePublishStatus,
        prerequisiteSkillIds: parsed.data.prerequisiteSkillIds,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({ skill });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء المهارة.';
      return res.status(400).json({ error: message });
    }
  }
);

// PATCH /api/skills/:id (Platform Super Admin OR Academic Supervisor)
skillsRouter.patch(
  '/:id',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'تعديل المهارات مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const skillId = Number(req.params.id);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const parsed = updateSkillSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات التحديث غير صالحة.',
      });
    }

    try {
      const updated = await updateSkill({
        skillId,
        title: parsed.data.title,
        description: parsed.data.description,
        learningObjectives: parsed.data.learningObjectives,
        minGrade: parsed.data.minGrade,
        maxGrade: parsed.data.maxGrade,
        cognitiveLevel: parsed.data.cognitiveLevel as CognitiveLevel | undefined,
        difficultyLevels: parsed.data.difficultyLevels
          ? Array.from(new Set(parsed.data.difficultyLevels)).sort((a, b) => a - b)
          : undefined,
        masteryCriteria: parsed.data.masteryCriteria,
        commonErrors: parsed.data.commonErrors,
        explanationContent: parsed.data.explanationContent,
        trackType: parsed.data.trackType as TrackType | undefined,
        grammarTier: parsed.data.grammarTier as GrammarTier | null | undefined,
        bumpVersion: parsed.data.bumpVersion,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'المهارة غير موجودة.' });
      }
      return res.json({ skill: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث المهارة.';
      return res.status(500).json({ error: message });
    }
  }
);

// PATCH /api/skills/:id/status (Platform Super Admin OR Academic Supervisor review)
skillsRouter.patch(
  '/:id/status',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const skillId = Number(req.params.id);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'تحديث حالة المراجعة والنشر مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'حالة النشر المطلوبة غير صالحة.' });
    }

    try {
      const updated = await updateSkillPublishStatus({
        skillId,
        publishStatus: parsed.data.publishStatus as PublishStatus,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'المهارة غير موجودة.' });
      }
      return res.json({ skill: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث حالة النشر.';
      return res.status(500).json({ error: message });
    }
  }
);

// POST /api/skills/:id/prerequisites (Platform Super Admin OR Academic Supervisor, enforces DAG)
skillsRouter.post(
  '/:id/prerequisites',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'ربط المتطلبات السابقة مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const skillId = Number(req.params.id);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'معرّف المهارة غير صالح.' });
    }

    const parsed = addPrerequisiteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات المهارة السابقة غير صالحة.' });
    }

    try {
      const updated = await addSkillPrerequisite({
        skillId,
        prerequisiteSkillId: parsed.data.prerequisiteSkillId,
        strength: parsed.data.strength,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'إحدى المهارتين غير موجودة.' });
      }
      return res.status(201).json({ skill: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر ربط المهارة السابقة.';
      return res.status(400).json({ error: message });
    }
  }
);

// DELETE /api/skills/:id/prerequisites/:prereqId (Platform Super Admin OR Academic Supervisor)
skillsRouter.delete(
  '/:id/prerequisites/:prereqId',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const actorRole = await resolveSkillAuthorRole(req);
    if (!actorRole) {
      return res.status(403).json({
        error: 'فك ارتباط المتطلبات السابقة مخصص لمدير المنصة أو المشرف الأكاديمي فقط.',
      });
    }

    const skillId = Number(req.params.id);
    const prereqId = Number(req.params.prereqId);
    if (
      !Number.isInteger(skillId) ||
      skillId <= 0 ||
      !Number.isInteger(prereqId) ||
      prereqId <= 0
    ) {
      return res.status(400).json({ error: 'معرّفات المهارات غير صالحة.' });
    }

    try {
      const updated = await removeSkillPrerequisite({
        skillId,
        prerequisiteSkillId: prereqId,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });
      if (!updated) {
        return res.status(404).json({ error: 'المهارة غير موجودة.' });
      }
      return res.json({ skill: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إزالة المهارة السابقة.';
      return res.status(500).json({ error: message });
    }
  }
);

export { skillsRouter };
