import { Router } from 'express';
import { z } from 'zod';
import {
  ADMIN_PIN_MAX_FAILED_ATTEMPTS,
  getEnvOverrideAdminPin,
  isValidAdminPinFormat,
  issueAdminElevationToken,
  verifyAdminElevationToken,
} from '../lib/adminSecurity.ts';
import {
  extractClientIp,
  requireAdminElevation,
  requireAuth,
  requirePlatformAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  getAdminSecurityRecord,
  revokeAdminElevationSessions,
  setupInitialAdminPin,
  updateAdminPin,
  verifyAdminPinWithLockout,
} from '../repositories/adminSecurityRepository.ts';
import { recordAuditLog } from '../repositories/auditRepository.ts';

const adminSecurityRouter = Router();

// Strict rate limit for PIN verification/setup/change to deter brute-force attempts
const pinAttemptLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 15,
  scope: 'ip_strict',
});

const pinSchema = z.object({
  pin: z
    .string()
    .trim()
    .refine((v) => isValidAdminPinFormat(v), {
      message: 'يجب أن يتكوّن رمز الأمان من ٦ إلى ١٢ رقمًا فقط.',
    }),
});

const changePinSchema = z
  .object({
    currentPin: z
      .string()
      .trim()
      .refine((v) => isValidAdminPinFormat(v), {
        message: 'رمز الأمان الحالي غير صالح.',
      }),
    newPin: z
      .string()
      .trim()
      .refine((v) => isValidAdminPinFormat(v), {
        message: 'يجب أن يتكوّن رمز الأمان الجديد من ٦ إلى ١٢ رقمًا فقط.',
      }),
  })
  .refine((data) => data.currentPin !== data.newPin, {
    message: 'يجب أن يختلف رمز الأمان الجديد عن الرمز الحالي.',
  });

export async function buildAdminSecurityStatus(req: AuthRequest) {
  const user = req.authUser!;
  const envPin = getEnvOverrideAdminPin();
  const record = await getAdminSecurityRecord(user.email);
  const now = Date.now();
  const locked = Boolean(record?.lockedUntil && record.lockedUntil.getTime() > now);
  const pinConfigured = Boolean(envPin || record);

  const rawToken = req.header('x-admin-elevation-token');
  const verification = verifyAdminElevationToken(rawToken, {
    userId: user.id,
    uid: user.uid,
    email: user.email,
    revokedBeforeMs: record?.sessionRevokedBefore?.getTime() ?? null,
    nowMs: now,
  });

  return {
    pinConfigured,
    managedByEnv: Boolean(envPin),
    unlocked: verification.valid,
    expiresAt: verification.valid ? new Date(verification.expiresAt).toISOString() : null,
    locked,
    lockedUntil: locked && record?.lockedUntil ? record.lockedUntil.toISOString() : null,
    failedAttempts: record?.failedAttempts ?? 0,
    maxAttempts: ADMIN_PIN_MAX_FAILED_ATTEMPTS,
    ownerEmail: user.email,
  };
}

adminSecurityRouter.get('/status', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res) => {
  try {
    const status = await buildAdminSecurityStatus(req);
    return res.json(status);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر قراءة حالة أمان البوابة.';
    return res.status(500).json({ error: message });
  }
});

adminSecurityRouter.post(
  '/setup-pin',
  pinAttemptLimiter,
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
    const user = req.authUser!;
    if (getEnvOverrideAdminPin()) {
      return res.status(409).json({
        error: 'رمز الأمان مُدار مسبقًا عبر إعدادات الخادم (Secrets).',
      });
    }

    const parsed = pinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'صيغة رمز الأمان غير صالحة.',
      });
    }

    try {
      const result = await setupInitialAdminPin(parsed.data.pin, user.email);
      if (!result.created) {
        return res.status(409).json({
          error: 'تم تعيين رمز الأمان مسبقًا. استخدم شاشة التحقق لتسجيل الدخول.',
        });
      }

      const issued = issueAdminElevationToken({
        userId: user.id,
        uid: user.uid,
        email: user.email,
      });

      await recordAuditLog({
        organizationId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'admin_portal.pin_initialized',
        resourceType: 'platform_security',
        metadataJson: { email: user.email },
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({
        token: issued.token,
        expiresAt: new Date(issued.expiresAt).toISOString(),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر حفظ رمز الأمان.';
      return res.status(500).json({ error: message });
    }
  }
);

adminSecurityRouter.post(
  '/verify-pin',
  pinAttemptLimiter,
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
    const user = req.authUser!;
    const parsed = pinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'صيغة رمز الأمان غير صالحة.',
      });
    }

    try {
      const result = await verifyAdminPinWithLockout(parsed.data.pin, user.email);

      if (result.needsSetup) {
        return res.status(409).json({
          error: 'لم يتم تعيين رمز أمان بعد. يرجى إنشاء رمز الأمان أولًا.',
          needsSetup: true,
        });
      }

      if (result.locked) {
        await recordAuditLog({
          organizationId: null,
          actorUserId: user.id,
          actorRole: user.platformRole,
          action: 'admin_portal.pin_locked',
          resourceType: 'platform_security',
          metadataJson: { lockedUntil: result.lockedUntil },
          ipAddress: extractClientIp(req),
        });
        return res.status(429).json({
          error: 'تم قفل التحقق مؤقتًا لمدة ١٥ دقيقة بعد عدة محاولات غير صحيحة.',
          locked: true,
          lockedUntil: result.lockedUntil ?? null,
          remainingAttempts: 0,
        });
      }

      if (!result.ok) {
        await recordAuditLog({
          organizationId: null,
          actorUserId: user.id,
          actorRole: user.platformRole,
          action: 'admin_portal.pin_failed',
          resourceType: 'platform_security',
          metadataJson: { remainingAttempts: result.remainingAttempts },
          ipAddress: extractClientIp(req),
        });
        return res.status(401).json({
          error:
            typeof result.remainingAttempts === 'number' && result.remainingAttempts > 0
              ? `رمز الأمان غير صحيح. المتبقي ${result.remainingAttempts} محاولات قبل القفل المؤقت.`
              : 'رمز الأمان غير صحيح.',
          remainingAttempts: result.remainingAttempts ?? 0,
        });
      }

      const issued = issueAdminElevationToken({
        userId: user.id,
        uid: user.uid,
        email: user.email,
      });

      await recordAuditLog({
        organizationId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'admin_portal.pin_verified',
        resourceType: 'platform_security',
        metadataJson: { expiresAt: new Date(issued.expiresAt).toISOString() },
        ipAddress: extractClientIp(req),
      });

      return res.json({
        token: issued.token,
        expiresAt: new Date(issued.expiresAt).toISOString(),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر التحقق من رمز الأمان.';
      return res.status(500).json({ error: message });
    }
  }
);

adminSecurityRouter.post(
  '/change-pin',
  pinAttemptLimiter,
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    const user = req.authUser!;
    if (getEnvOverrideAdminPin()) {
      return res.status(400).json({
        error:
          'رمز الأمان مُدار حاليًا عبر متغير البيئة PLATFORM_ADMIN_PIN في إعدادات الخادم؛ لتغييره يرجى تحديثه من هناك.',
      });
    }

    const parsed = changePinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات تغيير الرمز غير صالحة.',
      });
    }

    try {
      const check = await verifyAdminPinWithLockout(parsed.data.currentPin, user.email);
      if (check.locked) {
        return res.status(429).json({
          error: 'تم قفل التحقق مؤقتًا لمدة ١٥ دقيقة بعد عدة محاولات غير صحيحة.',
          locked: true,
          lockedUntil: check.lockedUntil ?? null,
        });
      }
      if (!check.ok) {
        await recordAuditLog({
          organizationId: null,
          actorUserId: user.id,
          actorRole: user.platformRole,
          action: 'admin_portal.pin_change_failed',
          resourceType: 'platform_security',
          ipAddress: extractClientIp(req),
        });
        return res.status(401).json({ error: 'رمز الأمان الحالي غير صحيح.' });
      }

      await updateAdminPin(parsed.data.newPin, user.email);

      const issued = issueAdminElevationToken({
        userId: user.id,
        uid: user.uid,
        email: user.email,
      });

      await recordAuditLog({
        organizationId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'admin_portal.pin_changed',
        resourceType: 'platform_security',
        ipAddress: extractClientIp(req),
      });

      return res.json({
        token: issued.token,
        expiresAt: new Date(issued.expiresAt).toISOString(),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث رمز الأمان.';
      return res.status(500).json({ error: message });
    }
  }
);

adminSecurityRouter.post(
  '/lock',
  requireAuth,
  requirePlatformAdmin,
  async (req: AuthRequest, res) => {
    const user = req.authUser!;
    try {
      await revokeAdminElevationSessions(user.email);
      await recordAuditLog({
        organizationId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'admin_portal.locked',
        resourceType: 'platform_security',
        ipAddress: extractClientIp(req),
      });
      return res.json({ locked: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر قفل جلسة الإدارة.';
      return res.status(500).json({ error: message });
    }
  }
);

export { adminSecurityRouter };
