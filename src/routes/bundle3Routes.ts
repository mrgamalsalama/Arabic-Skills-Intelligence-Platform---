import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  getLongitudinalWritingPortfolioForUser,
  getOralFluencyOrgOverview,
  getOralFluencyWorkspaceForStudent,
  getParentHomeActivitiesWorkspace,
  submitOralFluencyAttempt,
  upsertParentHomeActivityCheckin,
  verifyTeacherOrGuardianCanViewStudentPortfolio,
} from '../repositories/bundle3Repository.ts';
import type { UserRole } from '../shared/rbac.ts';

const bundle3Router = Router();

const orfSubmitLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  maxRequestsPerIp: 400,
});

const checkinLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  maxRequestsPerIp: 600,
});

async function resolveOrgRole(
  req: AuthRequest,
  organizationId: number
): Promise<UserRole | null> {
  const user = req.authUser!;
  if (user.platformRole === 'platform_super_admin') {
    return 'platform_super_admin';
  }
  const membership = await getUserOrgMembership(user.id, organizationId);
  if (!membership || membership.status !== 'active') return null;
  return membership.role as UserRole;
}

const submitOrfSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  passageCode: z.string().trim().min(3).max(40),
  durationSeconds: z.number().min(5).max(300),
  audioBase64: z.string().min(200, 'التسجيل الصوتي قصير جدًا أو فارغ.').max(6_000_000),
  audioMimeType: z.string().trim().min(5).max(80),
});

const homeCheckinSchema = z.object({
  organizationId: z.number().int().positive(),
  studentId: z.number().int().positive(),
  activityKey: z.string().trim().min(2).max(60),
  activityTitleAr: z.string().trim().min(3).max(160),
  targetSkillTitleAr: z.string().trim().min(2).max(160),
  completed: z.boolean(),
  engagementRating: z.enum(['easy', 'just_right', 'challenging']).nullable().optional(),
  parentNoteAr: z.string().trim().max(400).nullable().optional(),
});

// ============================================================================
// Pillar 1: Oral Reading Fluency (ORF / WCPM)
// ============================================================================

bundle3Router.get('/oral-fluency/catalog', requireAuth, async (req: AuthRequest, res) => {
  const rawOrg = req.query.organizationId;
  const organizationId =
    rawOrg && rawOrg !== 'null' && rawOrg !== '' ? Number(rawOrg) : null;

  if (organizationId !== null && (!Number.isInteger(organizationId) || organizationId <= 0)) {
    return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
  }

  try {
    if (organizationId !== null) {
      const role = await resolveOrgRole(req, organizationId);
      if (!role) {
        return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى هذه المؤسسة.' });
      }
    }

    const workspace = await getOralFluencyWorkspaceForStudent({
      studentUserId: req.authUser!.id,
      organizationId,
    });
    return res.json(workspace);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'تعذّر تحميل مختبر الطلاقة القرائية الشفوية.';
    return res.status(500).json({ error: message });
  }
});

bundle3Router.post(
  '/oral-fluency/submit',
  requireAuth,
  orfSubmitLimiter,
  async (req: AuthRequest, res) => {
    const parsed = submitOrfSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات التسجيل الصوتي غير مكتملة أو غير صالحة.',
      });
    }

    const organizationId = parsed.data.organizationId ?? null;
    try {
      if (organizationId !== null) {
        const role = await resolveOrgRole(req, organizationId);
        if (!role) {
          return res.status(403).json({ error: 'لا تملك صلاحية التسليم ضمن هذه المؤسسة.' });
        }
      }

      const attempt = await submitOralFluencyAttempt({
        studentUserId: req.authUser!.id,
        organizationId,
        passageCode: parsed.data.passageCode,
        durationSeconds: parsed.data.durationSeconds,
        audioBase64: parsed.data.audioBase64,
        audioMimeType: parsed.data.audioMimeType,
      });
      return res.status(201).json({ attempt });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'تعذّر تحليل التسجيل الصوتي للطلاقة القرائية.';
      const status =
        message.includes('GEMINI_API_KEY_MISSING') || message.includes('429') ? 503 : 400;
      return res.status(status).json({
        error: message.includes('GEMINI_API_KEY_MISSING')
          ? 'خدمة التحليل الصوتي غير مفعّلة حاليًا على الخادم.'
          : message,
      });
    }
  }
);

bundle3Router.get('/oral-fluency/org-overview', requireAuth, async (req: AuthRequest, res) => {
  const organizationId = Number(req.query.organizationId);
  if (!Number.isInteger(organizationId) || organizationId <= 0) {
    return res.status(400).json({ error: 'يلزم تحديد معرّف مؤسسة صالح.' });
  }

  try {
    const role = await resolveOrgRole(req, organizationId);
    if (
      !role ||
      (role !== 'platform_super_admin' &&
        role !== 'organization_admin' &&
        role !== 'academic_supervisor' &&
        role !== 'teacher')
    ) {
      return res.status(403).json({
        error: 'استعراض تقارير الطلاقة القرائية للطلاب مخصص للمعلمين وإدارة المدرسة.',
      });
    }

    const overview = await getOralFluencyOrgOverview({
      organizationId,
      actorUserId: req.authUser!.id,
      actorRole: role,
    });
    return res.json({ overview });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'تعذّر تحميل ملخص الطلاقة القرائية.';
    return res.status(500).json({ error: message });
  }
});

// ============================================================================
// Pillar 2: Longitudinal Writing Portfolio
// ============================================================================

bundle3Router.get('/writing-portfolio', requireAuth, async (req: AuthRequest, res) => {
  const rawOrg = req.query.organizationId;
  const organizationId =
    rawOrg && rawOrg !== 'null' && rawOrg !== '' ? Number(rawOrg) : null;
  const rawTargetUserId = req.query.studentUserId;
  const requestedStudentUserId =
    rawTargetUserId && rawTargetUserId !== '' ? Number(rawTargetUserId) : req.authUser!.id;

  if (
    (organizationId !== null && (!Number.isInteger(organizationId) || organizationId <= 0)) ||
    !Number.isInteger(requestedStudentUserId) ||
    requestedStudentUserId <= 0
  ) {
    return res.status(400).json({ error: 'معاملات ملف تطور الكتابة غير صالحة.' });
  }

  try {
    if (requestedStudentUserId !== req.authUser!.id) {
      if (!organizationId) {
        return res.status(400).json({ error: 'يلزم تحديد المؤسسة لاستعراض ملف طالب آخر.' });
      }
      const role = await resolveOrgRole(req, organizationId);
      if (!role) {
        return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى هذه المؤسسة.' });
      }
      const allowed = await verifyTeacherOrGuardianCanViewStudentPortfolio({
        organizationId,
        targetStudentUserId: requestedStudentUserId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!allowed) {
        return res.status(403).json({ error: 'لا تملك صلاحية استعراض ملف الكتابة لهذا الطالب.' });
      }
    }

    const portfolio = await getLongitudinalWritingPortfolioForUser({
      targetStudentUserId: requestedStudentUserId,
      organizationId,
    });
    return res.json({ portfolio });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'تعذّر تحميل ملف تطور الكتابة الممتد.';
    return res.status(500).json({ error: message });
  }
});

// ============================================================================
// Pillar 3: Parent 10-Min Home Micro-Activities
// ============================================================================

bundle3Router.get('/parent/home-activities', requireAuth, async (req: AuthRequest, res) => {
  const organizationId = Number(req.query.organizationId);
  const studentId = Number(req.query.studentId);
  if (
    !Number.isInteger(organizationId) ||
    organizationId <= 0 ||
    !Number.isInteger(studentId) ||
    studentId <= 0
  ) {
    return res.status(400).json({ error: 'معرّف المؤسسة أو الطالب غير صالح.' });
  }

  try {
    const role = await resolveOrgRole(req, organizationId);
    if (!role) {
      return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى هذه المؤسسة.' });
    }

    const workspace = await getParentHomeActivitiesWorkspace({
      organizationId,
      studentId,
      actorUserId: req.authUser!.id,
      actorRole: role,
    });
    if (!workspace) {
      return res.status(403).json({
        error: 'لا تملك صلاحية استعراض الأنشطة المنزلية لهذا الطالب.',
      });
    }
    return res.json({ workspace });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'تعذّر تحميل الأنشطة المنزلية التفاعلية.';
    return res.status(500).json({ error: message });
  }
});

bundle3Router.post(
  '/parent/home-activities/checkin',
  requireAuth,
  checkinLimiter,
  async (req: AuthRequest, res) => {
    const parsed = homeCheckinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات توثيق النشاط المنزلي غير صالحة.',
      });
    }

    try {
      const role = await resolveOrgRole(req, parsed.data.organizationId);
      if (!role) {
        return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى هذه المؤسسة.' });
      }

      const workspace = await upsertParentHomeActivityCheckin({
        organizationId: parsed.data.organizationId,
        studentId: parsed.data.studentId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        activityKey: parsed.data.activityKey,
        activityTitleAr: parsed.data.activityTitleAr,
        targetSkillTitleAr: parsed.data.targetSkillTitleAr,
        completed: parsed.data.completed,
        engagementRating: parsed.data.engagementRating ?? null,
        parentNoteAr: parsed.data.parentNoteAr ?? null,
        ipAddress: extractClientIp(req),
      });

      if (!workspace) {
        return res.status(403).json({
          error: 'لا تملك صلاحية توثيق الأنشطة المنزلية لهذا الطالب.',
        });
      }
      return res.json({ workspace });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'تعذّر حفظ حالة النشاط المنزلي.';
      return res.status(500).json({ error: message });
    }
  }
);

export { bundle3Router };
