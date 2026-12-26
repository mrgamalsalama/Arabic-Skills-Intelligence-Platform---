import type { NextFunction, Request, Response } from 'express';
import { isTransientDbError } from '../db/index.ts';
import {
  isPlatformOwnerEmail,
  verifyAdminElevationToken,
} from '../lib/adminSecurity.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getAdminSecurityRecord } from '../repositories/adminSecurityRepository.ts';
import { recordAuditLog } from '../repositories/auditRepository.ts';
import {
  getOrganizationStatusById,
  getUserOrgMembership,
  listUserMemberships,
} from '../repositories/organizationsRepository.ts';
import { syncAuthenticatedUser } from '../repositories/usersRepository.ts';
import {
  hasEffectivePermission,
  sanitizeDelegatedPermissions,
  type Permission,
  type UserRole,
} from '../shared/rbac.ts';
import type { UserProfileDto } from '../shared/types.ts';

export interface TenantContext {
  organizationId: number;
  role: UserRole;
  memberId: number | null;
  delegatedPermissions: Permission[];
}

export interface AuthRequest extends Request {
  authUser?: UserProfileDto;
  tenant?: TenantContext;
}

export function extractClientIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? null;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'يلزم تسجيل الدخول للوصول إلى هذا المورد.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'رمز الجلسة غير صالح.' });
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Authentication token verification failed:', error);
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة أو أن رمز الدخول غير صالح.' });
  }

  if (!decoded.email) {
    return res.status(401).json({ error: 'حساب المصادقة لا يتضمن بريدًا إلكترونيًا صالحًا.' });
  }

  try {
    const user = await syncAuthenticatedUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: decoded.name || decoded.email.split('@')[0],
      avatarUrl: decoded.picture ?? null,
    });

    if (user.status === 'disabled') {
      return res.status(403).json({ error: 'تم تعطيل هذا الحساب. يرجى التواصل مع إدارة المؤسسة.' });
    }

    req.authUser = user;
    return next();
  } catch (error) {
    console.error('User profile synchronization failed:', error);
    if (isTransientDbError(error)) {
      return res.status(503).json({
        error: 'جاري إعادة الاتصال بقاعدة البيانات، يرجى المحاولة بعد لحظات.',
      });
    }
    return res.status(500).json({ error: 'تعذّر مزامنة بيانات الحساب. يرجى المحاولة مجددًا.' });
  }
}

export function requirePlatformAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (
    !req.authUser ||
    req.authUser.platformRole !== 'platform_super_admin' ||
    !isPlatformOwnerEmail(req.authUser.email)
  ) {
    if (req.authUser) {
      void recordAuditLog({
        actorUserId: req.authUser.id,
        actorRole: req.authUser.platformRole,
        action: 'rbac.platform_admin_denied',
        resourceType: 'platform',
        metadataJson: { path: req.originalUrl, method: req.method },
        ipAddress: extractClientIp(req),
      });
    }
    return res.status(403).json({ error: 'هذه الصلاحية مخصصة حصريًا لمدير المنصة العام.' });
  }
  return next();
}

export async function requireAdminElevation(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (
    !req.authUser ||
    req.authUser.platformRole !== 'platform_super_admin' ||
    !isPlatformOwnerEmail(req.authUser.email)
  ) {
    return res.status(403).json({ error: 'هذه الصلاحية مخصصة حصريًا لمدير المنصة العام.' });
  }

  const rawToken = req.header('x-admin-elevation-token');
  try {
    const securityRecord = await getAdminSecurityRecord(req.authUser.email);
    const verification = verifyAdminElevationToken(rawToken, {
      userId: req.authUser.id,
      uid: req.authUser.uid,
      email: req.authUser.email,
      revokedBeforeMs: securityRecord?.sessionRevokedBefore?.getTime() ?? null,
    });

    if (!verification.valid) {
      return res.status(403).json({
        error: 'يتطلب هذا الإجراء تفعيل جلسة مدير المنصة عبر رمز الأمان الشخصي (PIN).',
        code: 'ADMIN_PIN_REQUIRED',
      });
    }

    return next();
  } catch (error) {
    console.error('Admin elevation verification error:', error);
    if (isTransientDbError(error)) {
      return res.status(503).json({
        error: 'جاري إعادة الاتصال بقاعدة البيانات، يرجى المحاولة بعد لحظات.',
      });
    }
    return res.status(500).json({ error: 'تعذّر التحقق من جلسة الأمان الإدارية.' });
  }
}

export function requireAdminElevationIfSuperAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (
    req.authUser &&
    req.authUser.platformRole === 'platform_super_admin' &&
    isPlatformOwnerEmail(req.authUser.email)
  ) {
    return void requireAdminElevation(req, res, next);
  }
  return next();
}

export async function requireTenantAccess(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'يلزم تسجيل الدخول أولًا.' });
  }

  const rawOrgId = req.params.orgId;
  const orgId = Number(rawOrgId);
  if (!Number.isInteger(orgId) || orgId <= 0) {
    return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
  }

  try {
    const membership = await getUserOrgMembership(req.authUser.id, orgId);

    if (req.authUser.platformRole === 'platform_super_admin') {
      req.tenant = {
        organizationId: orgId,
        role: 'platform_super_admin',
        memberId: membership?.id ?? null,
        delegatedPermissions: [],
      };
      return next();
    }

    if (!membership) {
      void recordAuditLog({
        organizationId: orgId,
        actorUserId: req.authUser.id,
        actorRole: 'unauthorized',
        action: 'tenant.access_denied',
        resourceType: 'organization',
        resourceId: String(orgId),
        metadataJson: { path: req.originalUrl, method: req.method },
        ipAddress: extractClientIp(req),
      });
      return res.status(403).json({
        error: 'غير مصرح لك بالوصول إلى بيانات هذه المؤسسة.',
      });
    }

    const orgRecord = await getOrganizationStatusById(orgId);
    if (!orgRecord) {
      return res.status(404).json({ error: 'المؤسسة المطلوبة غير موجودة.' });
    }
    if (orgRecord.status === 'suspended') {
      return res.status(403).json({
        error: 'تم إيقاف هذه المؤسسة مؤقتًا من قِبل إدارة المنصة. يرجى التواصل مع الدعم الفني.',
      });
    }

    const memberRole = membership.role as UserRole;
    req.tenant = {
      organizationId: orgId,
      role: memberRole,
      memberId: membership.id,
      delegatedPermissions: sanitizeDelegatedPermissions(
        memberRole,
        membership.delegatedPermissionsJson ?? []
      ),
    };
    return next();
  } catch (error) {
    console.error('Tenant access verification error:', error);
    if (isTransientDbError(error)) {
      return res.status(503).json({
        error: 'جاري إعادة الاتصال بقاعدة البيانات، يرجى المحاولة بعد لحظات.',
      });
    }
    return res.status(500).json({ error: 'تعذّر التحقق من صلاحيات المؤسسة.' });
  }
}

export function requirePermission(permission: Permission) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role: UserRole | undefined =
      req.tenant?.role ??
      (req.authUser?.platformRole === 'platform_super_admin'
        ? 'platform_super_admin'
        : undefined);

    if (
      !role ||
      !hasEffectivePermission(role, permission, req.tenant?.delegatedPermissions ?? [])
    ) {
      if (req.authUser) {
        void recordAuditLog({
          organizationId: req.tenant?.organizationId ?? null,
          actorUserId: req.authUser.id,
          actorRole: role ?? 'none',
          action: 'rbac.permission_denied',
          resourceType: 'permission',
          resourceId: permission,
          metadataJson: { path: req.originalUrl, method: req.method },
          ipAddress: extractClientIp(req),
        });
      }
      return res.status(403).json({
        error: 'لا تملك الصلاحية المطلوبة لتنفيذ هذا الإجراء.',
      });
    }

    return next();
  };
}

export type VerifiedOrgContextResult =
  | { ok: true; context: TenantContext }
  | { ok: false; status: number; error: string };

/**
 * Resolves and verifies the active organization context strictly on the server:
 * - Never trusts a client-supplied organizationId without verifying active membership.
 * - If no selector is supplied and the user belongs to exactly 1 active org, resolves it.
 * - If the user belongs to 0 or multiple orgs without a valid verified selection, rejects.
 * - Never falls back to an unscoped (null) organization query.
 */
export async function resolveVerifiedOrgContext(
  req: AuthRequest,
  rawRequestedOrgId?: unknown
): Promise<VerifiedOrgContextResult> {
  if (!req.authUser) {
    return { ok: false, status: 401, error: 'يلزم تسجيل الدخول أولًا.' };
  }

  const candidate =
    rawRequestedOrgId !== undefined
      ? rawRequestedOrgId
      : req.query?.organizationId ??
        (req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>).organizationId
          : undefined);

  const hasExplicitSelector =
    candidate !== undefined &&
    candidate !== null &&
    candidate !== '' &&
    candidate !== 'null';

  let targetOrgId: number | null = null;
  if (hasExplicitSelector) {
    const parsed = Number(candidate);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return { ok: false, status: 400, error: 'معرّف المؤسسة غير صالح.' };
    }
    targetOrgId = parsed;
  }

  if (targetOrgId === null) {
    const memberships = await listUserMemberships(req.authUser.id);
    const activeMemberships = memberships.filter((m) => m.status === 'active');
    if (activeMemberships.length === 1) {
      targetOrgId = activeMemberships[0].organizationId;
    } else if (activeMemberships.length === 0) {
      return {
        ok: false,
        status: 403,
        error: 'يلزم الانتماء إلى مؤسسة نشطة موثّقة لتنفيذ هذا الطلب.',
      };
    } else {
      return {
        ok: false,
        status: 400,
        error: 'لديك عضوية في أكثر من مؤسسة؛ يرجى تحديد المؤسسة النشطة لتنفيذ الطلب.',
      };
    }
  }

  const membership = await getUserOrgMembership(req.authUser.id, targetOrgId);

  if (req.authUser.platformRole === 'platform_super_admin') {
    const orgRecord = await getOrganizationStatusById(targetOrgId);
    if (!orgRecord) {
      return { ok: false, status: 404, error: 'المؤسسة المطلوبة غير موجودة.' };
    }
    const ctx: TenantContext = {
      organizationId: targetOrgId,
      role: 'platform_super_admin',
      memberId: membership?.id ?? null,
      delegatedPermissions: [],
    };
    req.tenant = ctx;
    return { ok: true, context: ctx };
  }

  if (!membership || membership.status !== 'active') {
    void recordAuditLog({
      organizationId: targetOrgId,
      actorUserId: req.authUser.id,
      actorRole: 'unauthorized',
      action: 'tenant.access_denied',
      resourceType: 'organization',
      resourceId: String(targetOrgId),
      metadataJson: { path: req.originalUrl, method: req.method },
      ipAddress: extractClientIp(req),
    });
    return {
      ok: false,
      status: 403,
      error: 'غير مصرح لك بالوصول إلى بيانات هذه المؤسسة.',
    };
  }

  const orgRecord = await getOrganizationStatusById(targetOrgId);
  if (!orgRecord) {
    return { ok: false, status: 404, error: 'المؤسسة المطلوبة غير موجودة.' };
  }
  if (orgRecord.status === 'suspended') {
    return {
      ok: false,
      status: 403,
      error: 'تم إيقاف هذه المؤسسة مؤقتًا من قِبل إدارة المنصة.',
    };
  }

  const memberRole = membership.role as UserRole;
  const ctx: TenantContext = {
    organizationId: targetOrgId,
    role: memberRole,
    memberId: membership.id,
    delegatedPermissions: sanitizeDelegatedPermissions(
      memberRole,
      membership.delegatedPermissionsJson ?? []
    ),
  };
  req.tenant = ctx;
  return { ok: true, context: ctx };
}
