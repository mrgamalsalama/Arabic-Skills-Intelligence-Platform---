import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  requirePermission,
  requirePlatformAdmin,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  getOrganizationSubscriptionDetail,
  getPlatformCommercialOverview,
  updateOrganizationSubscription,
} from '../repositories/subscriptionsRepository.ts';
import {
  getTracksWorkspace,
  updateStudentPrimaryTrack,
} from '../repositories/tracksRepository.ts';
import type {
  BillingCycle,
  SubscriptionPlanCode,
  SubscriptionStatus,
} from '../shared/commercialTracks.ts';
import type { UserRole } from '../shared/rbac.ts';
import { TRACK_TYPES, type TrackType } from '../shared/skills.ts';

const phase8Router = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });

const updateTrackSchema = z.object({
  organizationId: z.number().int().positive(),
  primaryTrack: z.enum(TRACK_TYPES as [string, ...string[]]),
});

const updateSubscriptionSchema = z.object({
  planCode: z.enum(['school_pilot', 'school_standard', 'school_enterprise']),
  status: z.enum(['trial', 'active', 'past_due', 'cancelled']),
  seatLimitStudents: z.number().int().min(10).max(50000),
  seatLimitTeachers: z.number().int().min(1).max(5000),
  billingCycle: z.enum(['monthly', 'annual']),
  endsAt: z
    .string()
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .nullable()
    .optional(),
});

// 1. Educational Tracks Hub (3 Cumulative Tracks + 3-Tier Graded Grammar)
phase8Router.get('/tracks/overview', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const rawOrgId = req.query.organizationId;
  let resolvedOrgId: number | null = null;
  let resolvedRole: UserRole =
    user.platformRole === 'platform_super_admin' ? 'platform_super_admin' : 'student';

  if (rawOrgId && rawOrgId !== 'null' && rawOrgId !== '') {
    const parsedOrgId = Number(rawOrgId);
    if (!Number.isInteger(parsedOrgId) || parsedOrgId <= 0) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    if (user.platformRole !== 'platform_super_admin') {
      const membership = await getUserOrgMembership(user.id, parsedOrgId);
      if (!membership) {
        return res.status(403).json({ error: 'ليس لديك صلاحية الوصول إلى هذه المؤسسة.' });
      }
      resolvedRole = membership.role as UserRole;
    }
    resolvedOrgId = parsedOrgId;
  }

  try {
    const workspace = await getTracksWorkspace({
      organizationId: resolvedOrgId,
      actorUserId: user.id,
      actorRole: resolvedRole,
    });
    return res.json({ workspace });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل المسارات التعليمية.';
    return res.status(500).json({ error: message });
  }
});

// 2. Update authenticated student's own primary track within their organization
phase8Router.put(
  '/tracks/my-track',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = updateTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات المسار التعليمي غير صالحة.' });
    }

    const user = req.authUser!;
    let resolvedRole: UserRole = 'platform_super_admin';

    if (user.platformRole !== 'platform_super_admin') {
      const membership = await getUserOrgMembership(user.id, parsed.data.organizationId);
      if (!membership) {
        return res.status(403).json({ error: 'ليس لديك عضوية نشطة في هذه المؤسسة.' });
      }
      resolvedRole = membership.role as UserRole;
      if (resolvedRole !== 'student') {
        return res.status(403).json({ error: 'تغيير المسار الشخصي متاح لحساب الطالب فقط.' });
      }
    }

    try {
      const result = await updateStudentPrimaryTrack({
        organizationId: parsed.data.organizationId,
        actorUserId: user.id,
        actorRole: resolvedRole,
        primaryTrack: parsed.data.primaryTrack as TrackType,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث المسار التعليمي.';
      const status = message.includes('متاح للطلاب') || message.includes('غير مسجل') ? 403 : 500;
      return res.status(status).json({ error: message });
    }
  }
);

// 3. Platform-Wide Commercial Subscriptions Overview (Platform Super Admin ONLY)
phase8Router.get(
  '/subscriptions/platform-overview',
  requireAuth,
  requirePlatformAdmin,
  async (_req: AuthRequest, res) => {
    try {
      const overview = await getPlatformCommercialOverview();
      return res.json({ overview });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل التقرير التجاري.';
      return res.status(500).json({ error: message });
    }
  }
);

// 4. Organization Subscription Detail (Organization Admin & Platform Super Admin)
phase8Router.get(
  '/organizations/:orgId/subscription',
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_settings'),
  async (req: AuthRequest, res) => {
    try {
      const subscription = await getOrganizationSubscriptionDetail(req.tenant!.organizationId);
      if (!subscription) {
        return res.status(404).json({ error: 'المؤسسة غير موجودة.' });
      }
      return res.json({ subscription });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل بيانات الاشتراك.';
      return res.status(500).json({ error: message });
    }
  }
);

// 5. Update Organization Subscription & Seat Limits (Platform Super Admin ONLY)
phase8Router.patch(
  '/organizations/:orgId/subscription',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
    const orgId = Number(req.params.orgId);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    const parsed = updateSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الاشتراك أو حدود المقاعد غير صالحة.',
      });
    }

    try {
      const updated = await updateOrganizationSubscription({
        organizationId: orgId,
        planCode: parsed.data.planCode as SubscriptionPlanCode,
        status: parsed.data.status as SubscriptionStatus,
        seatLimitStudents: parsed.data.seatLimitStudents,
        seatLimitTeachers: parsed.data.seatLimitTeachers,
        billingCycle: parsed.data.billingCycle as BillingCycle,
        endsAt: parsed.data.endsAt ?? null,
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });
      return res.json({ subscription: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث الاشتراك.';
      const status = message.includes('غير موجودة') ? 404 : 500;
      return res.status(status).json({ error: message });
    }
  }
);

export { phase8Router };
