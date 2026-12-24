import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  getNotificationsFeedForUser,
  markNotificationsRead,
} from '../repositories/notificationsRepository.ts';
import { isValidUserRole, type UserRole } from '../shared/rbac.ts';

const notificationsRouter = Router();
const notifMutationLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  maxRequestsPerIp: 2_000,
});

async function resolveEffectiveNotificationRole(
  req: AuthRequest,
  organizationId: number | null,
  requestedRoleRaw: string | undefined
): Promise<{ ok: true; role: UserRole } | { ok: false; status: number; error: string }> {
  const user = req.authUser!;

  if (user.platformRole === 'platform_super_admin') {
    const requested = requestedRoleRaw && isValidUserRole(requestedRoleRaw)
      ? requestedRoleRaw
      : 'platform_super_admin';
    return { ok: true, role: requested };
  }

  if (organizationId === null) {
    return { ok: true, role: 'student' };
  }

  const membership = await getUserOrgMembership(user.id, organizationId);
  if (!membership || membership.status !== 'active') {
    return { ok: false, status: 403, error: 'ليست لديك عضوية نشطة ضمن هذه المؤسسة.' };
  }

  // Only super admin can preview another role's feed; org members strictly see their own role
  return { ok: true, role: membership.role as UserRole };
}

notificationsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  const rawOrgId = req.query.organizationId;
  const organizationId =
    rawOrgId && rawOrgId !== 'null' && rawOrgId !== '' ? Number(rawOrgId) : null;

  if (organizationId !== null && (!Number.isInteger(organizationId) || organizationId <= 0)) {
    return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
  }

  const requestedRole = typeof req.query.role === 'string' ? req.query.role : undefined;

  try {
    const authz = await resolveEffectiveNotificationRole(req, organizationId, requestedRole);
    if (!authz.ok) {
      return res.status(authz.status).json({ error: authz.error });
    }

    const feed = await getNotificationsFeedForUser({
      userId: req.authUser!.id,
      organizationId,
      effectiveRole: authz.role,
    });
    return res.json(feed);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل مركز الإشعارات.';
    return res.status(500).json({ error: message });
  }
});

const markReadSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  notificationKeys: z.array(z.string().trim().min(1).max(160)).min(1).max(50),
});

notificationsRouter.post('/read', requireAuth, notifMutationLimiter, async (req: AuthRequest, res) => {
  const parsed = markReadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات تحديد الإشعارات كمقروءة غير صالحة.' });
  }

  try {
    const result = await markNotificationsRead({
      userId: req.authUser!.id,
      organizationId: parsed.data.organizationId ?? null,
      notificationKeys: parsed.data.notificationKeys,
    });
    return res.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحديث حالة الإشعارات.';
    return res.status(500).json({ error: message });
  }
});

export { notificationsRouter };
