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
