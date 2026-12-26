import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  resolveVerifiedOrgContext,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { recordAuditLog } from '../repositories/auditRepository.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  listMorphologyCatalogForStudent,
  submitMorphologyLabAttempt,
  syncAndListEarlyWarningAlerts,
  updateEarlyWarningAlertStatus,
} from '../repositories/stage3Repository.ts';

const stage3Router = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 45 });

const STAFF_ROLES = new Set([
  'teacher',
  'academic_supervisor',
  'organization_admin',
  'platform_super_admin',
]);

async function resolveActorRole(
  req: AuthRequest,
  organizationId: number | null
): Promise<string> {
  if (req.authUser!.platformRole === 'platform_super_admin') {
    return 'platform_super_admin';
  }
  if (!organizationId) return 'student';
  const membership = await getUserOrgMembership(req.authUser!.id, organizationId);
  return membership?.role ?? 'student';
}

function parseOptionalInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '' || raw === 'null') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// =============================================================================
// 1. ARABIC MORPHOLOGY & ROOT EXPLORER LAB ROUTES
// =============================================================================

const submitMorphologySchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  submittedRoot: z.string().trim().min(2, 'يرجى إدخال أحرف الجذر الثلاثي.').max(12),
  submittedPattern: z.string().trim().min(2, 'يرجى اختيار الميزان الصرفي للكلمة.').max(40),
  submittedExtraLetters: z.array(z.string().trim().min(1).max(2)).max(6).default([]),
});

stage3Router.get('/morphology/exercises', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
    if (!orgRes.ok) {
      return res.status(orgRes.status).json({ error: orgRes.error });
    }
    const data = await listMorphologyCatalogForStudent({
      organizationId: orgRes.context.organizationId,
      studentId: req.authUser!.id,
    });
    return res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل تمارين مختبر الجذور والميزان الصرفي.';
    return res.status(500).json({ error: message });
  }
});

stage3Router.post(
  '/morphology/exercises/:exerciseId/submit',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const exerciseId = String(req.params.exerciseId ?? '').trim();
    if (!/^MORPH-\d{2}$/.test(exerciseId)) {
      return res.status(400).json({ error: 'معرّف التمرين الصرفي غير صالح.' });
    }

    const parsed = submitMorphologySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات التحليل الصرفي غير مكتملة.',
      });
    }

    try {
      const result = await submitMorphologyLabAttempt({
        organizationId: parsed.data.organizationId ?? null,
        studentId: req.authUser!.id,
        exerciseId,
        submittedRoot: parsed.data.submittedRoot,
        submittedPattern: parsed.data.submittedPattern,
        submittedExtraLetters: parsed.data.submittedExtraLetters,
      });
      return res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تصحيح المحاولة الصرفية.';
      return res.status(400).json({ error: message });
    }
  }
);

// =============================================================================
// 2. TEACHER & SUPERVISOR EARLY WARNING RADAR ROUTES
// =============================================================================

const updateAlertSchema = z.object({
  organizationId: z.number().int().positive(),
  status: z.enum(['open', 'acknowledged', 'resolved']),
  resolutionNoteAr: z.string().trim().max(500).optional(),
});

stage3Router.get('/early-warnings', requireAuth, async (req: AuthRequest, res) => {
  const organizationId = parseOptionalInt(req.query.organizationId);
  if (!organizationId) {
    return res.status(400).json({ error: 'يرجى تحديد مؤسسة نشطة لاستعراض رادار الإنذار المبكر.' });
  }

  const classroomId = parseOptionalInt(req.query.classroomId);
  const rawStatus = String(req.query.status ?? 'open');
  const statusFilter =
    rawStatus === 'all' ||
    rawStatus === 'open' ||
    rawStatus === 'acknowledged' ||
    rawStatus === 'resolved'
      ? rawStatus
      : 'open';

  try {
    const actorRole = await resolveActorRole(req, organizationId);
    if (!STAFF_ROLES.has(actorRole)) {
      return res.status(403).json({
        error: 'رادار الإنذار المبكر مخصص للمعلم والمشرف الأكاديمي ومدير المدرسة فقط.',
      });
    }

    const result = await syncAndListEarlyWarningAlerts({
      organizationId,
      actorUserId: req.authUser!.id,
      actorRole,
      classroomId,
      statusFilter,
    });
    return res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تشغيل رادار الإنذار المبكر.';
    const statusCode = message.includes('صلاحية') ? 403 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

stage3Router.patch(
  '/early-warnings/:alertId',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const alertId = Number(req.params.alertId);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ error: 'معرّف التنبيه غير صالح.' });
    }

    const parsed = updateAlertSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات تحديث حالة التنبيه غير صالحة.',
      });
    }

    try {
      const actorRole = await resolveActorRole(req, parsed.data.organizationId);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'تحديث حالة التنبيهات متاح فقط للمعلم والمشرف الأكاديمي ومدير المدرسة.',
        });
      }

      const updated = await updateEarlyWarningAlertStatus({
        organizationId: parsed.data.organizationId,
        alertId,
        actorUserId: req.authUser!.id,
        actorRole,
        status: parsed.data.status,
        resolutionNoteAr: parsed.data.resolutionNoteAr,
      });

      void recordAuditLog({
        organizationId: parsed.data.organizationId,
        actorUserId: req.authUser!.id,
        actorRole,
        action: `stage3.early_warning.${updated.status}`,
        resourceType: 'early_warning_alerts',
        resourceId: String(alertId),
        metadataJson: {
          status: updated.status,
          hasNote: Boolean(updated.resolutionNoteAr),
        },
        ipAddress: extractClientIp(req),
      });

      return res.json({ alert: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تحديث حالة التنبيه.';
      const statusCode = message.includes('صلاحية') ? 403 : 400;
      return res.status(statusCode).json({ error: message });
    }
  }
);

export { stage3Router };
