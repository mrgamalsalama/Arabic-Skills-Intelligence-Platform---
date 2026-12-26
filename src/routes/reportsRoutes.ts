import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  requirePermission,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { assignStudentGuardian } from '../repositories/organizationsRepository.ts';
import {
  getExecutiveReport,
  getParentPortalDashboard,
  getStudentHolisticImpactProfile,
} from '../repositories/reportsRepository.ts';
import type { GradeBandFilter } from '../shared/reportsAnalytics.ts';

const reportsRouter = Router({ mergeParams: true });
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });

const assignGuardianSchema = z.object({
  guardianUserId: z.number().int().positive().nullable(),
});

const gradeBandSchema = z.enum(['all', '1-3', '4-6', '7-9', '10-12']).default('all');

// 1. Guardian-to-Student Linking (Organization Admin & Platform Super Admin only)
reportsRouter.patch(
  '/students/:studentId/guardian',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_members'),
  async (req: AuthRequest, res) => {
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
    }

    const parsed = assignGuardianSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات ربط ولي الأمر غير صالحة.' });
    }

    try {
      const result = await assignStudentGuardian({
        organizationId: req.tenant!.organizationId,
        studentId,
        guardianUserId: parsed.data.guardianUserId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ link: result });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث ربط ولي الأمر.';
      const status =
        message.includes('نطاق هذه المؤسسة') || message.includes('ولي الأمر المحدد') ? 400 : 500;
      return res.status(status).json({ error: message });
    }
  }
);

// 2. Parent Portal Dashboard (Linked children for `parent`, or tenant-scoped preview for leadership & teachers)
reportsRouter.get(
  '/parent/dashboard',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    const allowedPreviewRoles = new Set([
      'parent',
      'platform_super_admin',
      'organization_admin',
      'academic_supervisor',
      'teacher',
    ]);
    if (!allowedPreviewRoles.has(role)) {
      return res.status(403).json({
        error: 'بوابة ولي الأمر مخصصة لأولياء الأمور لمتابعة أبنائهم المرتبطين بحساباتهم فقط.',
      });
    }

    try {
      const dashboard = await getParentPortalDashboard({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      return res.json({ dashboard });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل بيانات بوابة ولي الأمر.';
      return res.status(500).json({ error: message });
    }
  }
);

// 3. Academic Supervisor & School Admin Executive Reports (`org:view_reports`)
reportsRouter.get(
  '/reports/executive',
  requireAuth,
  requireTenantAccess,
  requirePermission('org:view_reports'),
  async (req: AuthRequest, res) => {
    const rawBand = typeof req.query.gradeBand === 'string' ? req.query.gradeBand : 'all';
    const parsedBand = gradeBandSchema.safeParse(rawBand);
    if (!parsedBand.success) {
      return res.status(400).json({ error: 'معامل المرحلة الدراسية غير صالح.' });
    }

    try {
      const report = await getExecutiveReport({
        organizationId: req.tenant!.organizationId,
        gradeBand: parsedBand.data as GradeBandFilter,
      });
      return res.json({ report });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل التقرير المؤسسي.';
      return res.status(500).json({ error: message });
    }
  }
);

// 4. Student Holistic Impact Profile (Oral Fluency WCPM + Writing Portfolio + Unified Intervention Impact Cards)
reportsRouter.get(
  '/students/:studentId/holistic-impact',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
    }

    try {
      const impact = await getStudentHolisticImpactProfile({
        organizationId: req.tenant!.organizationId,
        studentId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });

      if (!impact) {
        return res.status(403).json({
          error: 'تعذّر الوصول لملف الطالب أو أن الطالب غير مرتبط بنطاق صلاحياتك داخل هذه المؤسسة.',
        });
      }

      return res.json({ impact });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'تعذّر تحميل ملف أثر التدخل والطلاقة والكتابة.';
      return res.status(500).json({ error: message });
    }
  }
);

export { reportsRouter };
