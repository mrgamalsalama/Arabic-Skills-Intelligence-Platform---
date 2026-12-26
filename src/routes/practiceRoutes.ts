import { Router } from 'express';
import { z } from 'zod';
import { extractClientIp, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  listAllOrganizations,
  listUserMemberships,
} from '../repositories/organizationsRepository.ts';
import {
  completeSessionEarly,
  ensureStudentProfileForOrg,
  getProgressiveHintForSession,
  getStudentPracticeDashboard,
  startLearningSession,
  submitSessionAnswer,
  UnitLockedError,
} from '../repositories/practiceRepository.ts';
import type { SessionType } from '../shared/mastery.ts';
import { DomainValidationError } from '../shared/remediationValidation.ts';
import { canAccessOrganization } from '../shared/rbac.ts';

const practiceRouter = Router();
const practiceLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 80 });

const startSessionSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  skillId: z.number().int().positive('يجب تحديد المهارة المطلوبة للتدريب.'),
  sessionType: z.enum(['practice', 'remediation', 'verification', 'enrichment']).default('practice'),
  remediationPlanId: z.number().int().positive().nullable().optional(),
});

const hintSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  questionId: z.number().int().positive(),
  hintIndex: z.number().int().min(0).max(10),
});

const submitAnswerSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  questionId: z.number().int().positive(),
  idempotencyKey: z.string().trim().min(6).max(120),
  submittedAnswer: z.record(z.string(), z.unknown()),
  hintsUsedCount: z.number().int().min(0).max(10).default(0),
  responseTimeMs: z.number().int().min(0).max(3_600_000).optional().nullable(),
});

async function resolvePracticeContext(
  req: AuthRequest,
  requestedOrgId?: number
): Promise<{
  ok: true;
  organizationId: number;
  studentId: number;
  actorRole: string;
} | { ok: false; status: number; error: string }> {
  const user = req.authUser!;
  const isSuperAdmin = user.platformRole === 'platform_super_admin';
  const memberships = await listUserMemberships(user.id);

  let organizationId = requestedOrgId;
  if (!organizationId) {
    if (memberships.length > 0) {
      organizationId = memberships[0].organizationId;
    } else if (isSuperAdmin) {
      const orgs = await listAllOrganizations();
      organizationId = orgs[0]?.id;
    }
  }

  if (!organizationId) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى إنشاء مؤسسة أو الانضمام إلى مدرسة أولًا لتفعيل مساحة التدريب التكيفي.',
    };
  }

  if (
    !canAccessOrganization({
      platformRole: user.platformRole,
      memberships,
      targetOrganizationId: organizationId,
    })
  ) {
    return {
      ok: false,
      status: 403,
      error: 'لا تملك صلاحية الوصول إلى بيانات التدريب في هذه المؤسسة.',
    };
  }

  const membership = memberships.find((m) => m.organizationId === organizationId);
  if (!isSuperAdmin && membership?.role === 'parent') {
    return {
      ok: false,
      status: 403,
      error: 'مساحة التدريب التكيفي مخصصة للطلاب؛ يمكنك متابعة التقدم من بوابة ولي الأمر.',
    };
  }

  const studentProfile = await ensureStudentProfileForOrg({
    organizationId,
    userId: user.id,
    isPlatformSuperAdmin: isSuperAdmin,
  });

  return {
    ok: true,
    organizationId,
    studentId: studentProfile.studentId,
    actorRole: isSuperAdmin ? 'platform_super_admin' : membership?.role ?? 'student',
  };
}

// GET /api/practice/dashboard?organizationId=...
practiceRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawOrgId = req.query.organizationId ? Number(req.query.organizationId) : undefined;
    if (rawOrgId !== undefined && (!Number.isInteger(rawOrgId) || rawOrgId <= 0)) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    const ctx = await resolvePracticeContext(req, rawOrgId);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const dashboard = await getStudentPracticeDashboard({
      organizationId: ctx.organizationId,
      studentId: ctx.studentId,
    });
    return res.json({ dashboard });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل مساحة التدريب.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/practice/sessions (Start adaptive practice / remediation / independent verification)
practiceRouter.post('/sessions', practiceLimiter, requireAuth, async (req: AuthRequest, res) => {
  const parsed = startSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات بدء الجلسة غير صالحة.',
    });
  }

  try {
    const ctx = await resolvePracticeContext(req, parsed.data.organizationId);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const started = await startLearningSession({
      organizationId: ctx.organizationId,
      studentId: ctx.studentId,
      skillId: parsed.data.skillId,
      sessionType: parsed.data.sessionType as SessionType,
      remediationPlanId: parsed.data.remediationPlanId ?? null,
      actorUserId: req.authUser!.id,
      actorRole: ctx.actorRole,
      ipAddress: extractClientIp(req),
    });

    return res.status(201).json(started);
  } catch (error: unknown) {
    if (error instanceof UnitLockedError) {
      return res.status(403).json({
        error: error.message,
        code: 'UNIT_LOCKED',
        requiredUnitId: error.requiredUnitId,
        requiredUnitTitle: error.requiredUnitTitle,
      });
    }
    if (error instanceof DomainValidationError) {
      return res.status(error.statusCode).json({
        error: error.message,
        code: error.code,
      });
    }
    const message = error instanceof Error ? error.message : 'تعذّر بدء جلسة التدريب.';
    return res.status(400).json({ error: message });
  }
});

// POST /api/practice/sessions/:sessionId/hint (Progressive hint on demand — blocked in verification)
practiceRouter.post(
  '/sessions/:sessionId/hint',
  practiceLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const parsed = hintSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات طلب التلميح غير صالحة.' });
    }

    try {
      const ctx = await resolvePracticeContext(req, parsed.data.organizationId);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ error: ctx.error });
      }

      const hint = await getProgressiveHintForSession({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        sessionId,
        questionId: parsed.data.questionId,
        hintIndex: parsed.data.hintIndex,
      });

      return res.json(hint);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر جلب التلميح.';
      return res.status(400).json({ error: message });
    }
  }
);

// POST /api/practice/sessions/:sessionId/submit (Idempotent server-side grading + mastery + remediation)
practiceRouter.post(
  '/sessions/:sessionId/submit',
  practiceLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const parsed = submitAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إرسال الإجابة غير صالحة.',
      });
    }

    try {
      const ctx = await resolvePracticeContext(req, parsed.data.organizationId);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ error: ctx.error });
      }

      const result = await submitSessionAnswer({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        sessionId,
        questionId: parsed.data.questionId,
        idempotencyKey: parsed.data.idempotencyKey,
        submittedAnswer: parsed.data.submittedAnswer,
        hintsUsedCount: parsed.data.hintsUsedCount,
        responseTimeMs: parsed.data.responseTimeMs,
        actorUserId: req.authUser!.id,
        actorRole: ctx.actorRole,
        ipAddress: extractClientIp(req),
      });

      return res.json(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تصحيح الإجابة.';
      return res.status(400).json({ error: message });
    }
  }
);

// POST /api/practice/sessions/:sessionId/complete
practiceRouter.post(
  '/sessions/:sessionId/complete',
  practiceLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const rawOrgId = req.body?.organizationId ? Number(req.body.organizationId) : undefined;
    try {
      const ctx = await resolvePracticeContext(req, rawOrgId);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ error: ctx.error });
      }

      await completeSessionEarly({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        sessionId,
      });

      return res.json({ completed: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنهاء الجلسة.';
      return res.status(500).json({ error: message });
    }
  }
);

export { practiceRouter };
