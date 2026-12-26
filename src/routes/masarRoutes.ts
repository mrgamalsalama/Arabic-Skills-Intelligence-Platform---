import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  classrooms,
  masarAttempts,
  masarProctorSessions,
  teachers,
} from '../db/schema.ts';
import {
  extractClientIp,
  requireAdminElevation,
  requireAdminElevationIfSuperAdmin,
  requireAuth,
  requirePlatformAdmin,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  assertMandatoryIdempotencyKey,
  DomainValidationError,
} from '../shared/remediationValidation.ts';
import {
  applyProctorDecisionOnAttempt,
  completeMasarPreflightAndStart,
  consumeMasarItemAudioPlay,
  createMasarProctorSession,
  getLiveMasarSessionRadar,
  getMasarOrgConfig,
  getMasarRetestGovernanceOverview,
  getMasarSnapshotRetentionSummary,
  getOrganizationMasarAnalytics,
  getStudentMasarHistory,
  invalidateMasarAttemptAndAuthorizeRetest,
  joinMasarSessionWithPasscode,
  listAllMasarOrgConfigsForSuperAdmin,
  listMasarSessionsForOrg,
  listMasarWindows,
  listOpenMasarSessionsForStudent,
  listSnapshotsForAttempt,
  purgeExpiredMasarSnapshots,
  recordMasarHeartbeat,
  recordMasarIntegrityEvent,
  requestMasarAttemptRetest,
  setPlatformMasarEnabled,
  submitMasarAnswer,
  updateMasarSessionPasscode,
  updateMasarSessionStatus,
  updateSchoolMasarConfig,
  upsertMasarWindow,
} from '../repositories/masarRepository.ts';
import { masarLiveBus } from '../lib/masarLiveBus.ts';
import {
  getCrossSchoolMasarBenchmarks,
  getMasarCalibrationOverview,
  getParentMasarReportsForGuardian,
  getSchoolVsPlatformBenchmark,
  getStudentPrintableMasarReport,
  recalibrateMasarItemBank,
} from '../repositories/masarPhase2Repository.ts';
import {
  dispatchMasarPrescriptionGroups,
  getClassroomMasarPrescriptionPlan,
  getMasarStudentGoalForAttempt,
  upsertMasarStudentGoal,
} from '../repositories/masarStageBRepository.ts';
import {
  cloneMasarReadingPassageToSchool,
  createMasarReadingPassage,
  deleteMasarReadingPassage,
  listMasarReadingPassages,
  updateMasarReadingPassage,
} from '../repositories/masarPassagesRepository.ts';
import type {
  MasarCalibrationStatus,
  MasarDomainCode,
  MasarIntegrityEventType,
  MasarInvalidationCategory,
  MasarPassageCognitiveLevel,
  MasarPassageFrameworkTag,
  MasarPrescriptionTier,
  MasarSessionStatus,
  MasarStageKey,
  MasarTerm,
  MasarTestMode,
  MasarWindowStatus,
} from '../shared/masar.ts';
import type { UserRole } from '../shared/rbac.ts';

const masarSuperAdminRouter = Router();
const masarOrgRouter = Router({ mergeParams: true });

const mutationLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 80,
  maxRequestsPerIp: 3_000,
});
const passcodeJoinLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 15,
  maxRequestsPerIp: 500,
});

function isSchoolGovernanceRole(role: UserRole): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'academic_supervisor'
  );
}

function isProctorRole(role: UserRole): boolean {
  return isSchoolGovernanceRole(role) || role === 'teacher';
}

async function verifyTeacherOwnsClassroomOrAdmin(params: {
  organizationId: number;
  classroomId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<boolean> {
  if (isSchoolGovernanceRole(params.actorRole)) return true;
  if (params.actorRole !== 'teacher') return false;

  const [teacherRow] = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(
      and(
        eq(teachers.organizationId, params.organizationId),
        eq(teachers.userId, params.actorUserId)
      )
    )
    .limit(1);

  if (!teacherRow) return false;

  const [cls] = await db
    .select({ id: classrooms.id, teacherId: classrooms.teacherId })
    .from(classrooms)
    .where(
      and(
        eq(classrooms.id, params.classroomId),
        eq(classrooms.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!cls) return false;
  return cls.teacherId === null || cls.teacherId === teacherRow.id;
}

async function verifyTeacherOwnsSessionOrAdmin(params: {
  organizationId: number;
  sessionId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<boolean> {
  if (isSchoolGovernanceRole(params.actorRole)) return true;
  if (params.actorRole !== 'teacher') return false;

  const [session] = await db
    .select({ teacherUserId: masarProctorSessions.teacherUserId })
    .from(masarProctorSessions)
    .where(
      and(
        eq(masarProctorSessions.id, params.sessionId),
        eq(masarProctorSessions.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!session) return false;
  return session.teacherUserId === params.actorUserId;
}

async function verifyTeacherOwnsAttemptSessionOrAdmin(params: {
  organizationId: number;
  attemptId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<boolean> {
  if (isSchoolGovernanceRole(params.actorRole)) return true;
  if (params.actorRole !== 'teacher') return false;

  const [row] = await db
    .select({ teacherUserId: masarProctorSessions.teacherUserId })
    .from(masarAttempts)
    .innerJoin(masarProctorSessions, eq(masarProctorSessions.id, masarAttempts.sessionId))
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!row) return false;
  return row.teacherUserId === params.actorUserId;
}

function sendKnownMasarError(res: Parameters<Parameters<typeof masarOrgRouter.get>[1]>[1], error: unknown) {
  if (error instanceof DomainValidationError) {
    return res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
    });
  }
  const raw = error instanceof Error ? error.message : 'حدث خطأ غير متوقع في نظام اختبارات مسار.';
  const prefixed: Array<[string, number]> = [
    ['PLATFORM_LOCKED:', 403],
    ['SCHOOL_LOCKED:', 403],
    ['MASAR_DISABLED:', 403],
    ['NOT_ENROLLED:', 403],
    ['INVALID_PASSCODE:', 401],
    ['ATTEMPT_SUSPENDED:', 423],
    ['SESSION_CLOSED:', 409],
    ['SESSION_NOT_FOUND:', 404],
    ['NOT_FOUND:', 404],
    ['ALREADY_INVALIDATED:', 409],
    ['ATTEMPT_INVALIDATED:', 409],
    ['AUDIO_LIMIT_REACHED:', 409],
    ['AUDIO_NOT_ALLOWED:', 403],
    ['FORBIDDEN:', 403],
  ];
  for (const [prefix, status] of prefixed) {
    if (raw.startsWith(prefix)) {
      return res.status(status).json({
        error: raw.slice(prefix.length),
        code: prefix.slice(0, -1),
      });
    }
  }
  return res.status(400).json({ error: raw });
}

// ============================================================================
// Validation Schemas
// ============================================================================

const platformToggleSchema = z.object({
  enabled: z.boolean(),
});

const updateSchoolConfigSchema = z.object({
  schoolEnabled: z.boolean().optional(),
  defaultQuestionCount: z.number().int().min(12).max(44).optional(),
  defaultTestMode: z.enum(['comprehensive', 'reading', 'grammar_spelling']).optional(),
  violationWarningLimit: z.number().int().min(1).max(5).optional(),
  requireCamera: z.boolean().optional(),
  snapshotIntervalSec: z.number().int().min(15).max(180).optional(),
  requireFullscreen: z.boolean().optional(),
  snapshotRetentionDays: z.number().int().min(7).max(365).optional(),
});

const upsertWindowSchema = z.object({
  academicYear: z.string().trim().min(4, 'يرجى تحديد العام الدراسي.').max(24),
  term: z.enum(['fall', 'winter', 'spring']),
  titleAr: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'scheduled', 'closed']).default('active'),
});

const createSessionSchema = z.object({
  windowId: z.number().int().positive('يرجى اختيار نافذة القياس.'),
  classroomId: z.number().int().positive('يرجى اختيار الفصل الدراسي.'),
  titleAr: z.string().trim().max(140).optional(),
  testMode: z.enum(['comprehensive', 'reading', 'grammar_spelling']).optional(),
  targetQuestionCount: z.number().int().min(12).max(44).optional(),
  customPasscode: z.string().trim().max(24).optional(),
});

const updatePasscodeSchema = z.object({
  customPasscode: z.string().trim().min(4).max(24).optional(),
  rotateRandom: z.boolean().optional(),
});

const updateSessionStatusSchema = z.object({
  status: z.enum(['open', 'paused', 'closed']),
});

const proctorDecisionSchema = z.object({
  action: z.enum(['resume', 'terminate']),
  noteAr: z.string().trim().max(300).optional(),
});

const studentJoinSchema = z.object({
  passcode: z.string().trim().min(3, 'يرجى إدخال كلمة مرور الجلسة.').max(32),
  previewMode: z.boolean().optional(),
});

const preflightSchema = z.object({
  cameraVerified: z.boolean(),
  fullscreenActive: z.boolean(),
  consentAccepted: z.boolean(),
  entrySnapshotDataUrl: z.string().max(95_000).optional(),
  brightnessScore: z.number().min(0).max(255).optional(),
});

const submitAnswerSchema = z.object({
  attemptItemId: z.number().int().positive(),
  submittedAnswer: z.record(z.string(), z.unknown()),
  responseTimeMs: z.number().int().min(100).max(600_000),
});

const integrityEventSchema = z.object({
  eventType: z.enum([
    'tab_switch',
    'window_blur',
    'fullscreen_exit',
    'camera_lost',
    'camera_covered',
    'screenshot_shortcut',
    'copy_paste_attempt',
    'devtools_attempt',
  ]),
  detailAr: z.string().trim().max(300).optional(),
  snapshotDataUrl: z.string().max(95_000).optional(),
  brightnessScore: z.number().min(0).max(255).optional(),
});

const heartbeatSchema = z.object({
  cameraActive: z.boolean(),
  fullscreenActive: z.boolean(),
  snapshotDataUrl: z.string().max(95_000).optional(),
  triggerType: z.enum(['entry', 'periodic', 'violation']).optional(),
  brightnessScore: z.number().min(0).max(255).optional(),
  isDarkFrame: z.boolean().optional(),
});

const retestRequestSchema = z.object({
  noteAr: z
    .string()
    .trim()
    .min(5, 'يرجى توضيح سبب طلب إعادة الاختبار في 5 أحرف على الأقل.')
    .max(400, 'الملاحظة طويلة جدًا (الحد الأقصى 400 حرف).'),
});

const invalidateRetestSchema = z.object({
  category: z.enum([
    'rapid_guessing',
    'technical_outage',
    'camera_issue',
    'integrity_breach',
    'admin_override',
  ]),
  reasonAr: z.string().trim().max(500, 'السبب يجب ألا يتجاوز 500 حرف.').optional(),
  reopenSessionIfClosed: z.boolean().optional(),
});

const dispatchPrescriptionGroupsSchema = z.object({
  classroomId: z.number().int().positive('يرجى تحديد الفصل الدراسي.'),
  dueAt: z.string().trim().max(64).nullable().optional(),
  createRemediationPlans: z.boolean().default(true),
  idempotencyKey: z.string().trim().optional(),
  groups: z
    .array(
      z.object({
        tier: z.enum([
          'urgent_foundation',
          'targeted_mastery',
          'advanced_reinforcement',
          'enrichment_excellence',
        ]),
        skillId: z.number().int().positive('يرجى اختيار المهارة المستهدفة للمجموعة.'),
        studentUserIds: z
          .array(z.number().int().positive())
          .min(1, 'يجب أن تحتوي كل مجموعة محددة على طالب واحد على الأقل.')
          .max(120),
        targetMasteryScore: z.number().int().min(60).max(100),
        title: z.string().trim().max(160).optional(),
        instructions: z.string().trim().max(600).optional(),
        includeRemediation: z.boolean().optional(),
      })
    )
    .min(1, 'يرجى تحديد مجموعة واحدة على الأقل للإرسال.')
    .max(4),
});

const upsertStudentGoalSchema = z.object({
  chosenTargetScore: z.number().int().min(141).max(260).optional(),
  studentCommitmentNoteAr: z.string().trim().max(400).nullable().optional(),
  confirmStudentCommitment: z.boolean().optional(),
  parentCommitmentNoteAr: z.string().trim().max(400).nullable().optional(),
  confirmParentCommitment: z.boolean().optional(),
  teacherGuidanceNoteAr: z.string().trim().max(450).nullable().optional(),
});

// ============================================================================
// 1. Platform Super Admin Governance Routes (/api/masar/super-admin/...)
// ============================================================================

masarSuperAdminRouter.get(
  '/organizations',
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (_req: AuthRequest, res) => {
    try {
      const organizations = await listAllMasarOrgConfigsForSuperAdmin();
      return res.json({ organizations });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarSuperAdminRouter.patch(
  '/organizations/:orgId',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    const orgId = Number(req.params.orgId);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    const parsed = platformToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'قيمة التفعيل غير صالحة.' });
    }

    try {
      const config = await setPlatformMasarEnabled({
        organizationId: orgId,
        enabled: parsed.data.enabled,
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });
      return res.json({ config });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Phase 2: Cross-School / Multi-Branch Benchmarking (Platform Super Admin)
masarSuperAdminRouter.get(
  '/benchmarks',
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    const rawTerm = String(req.query.term ?? 'all');
    const termFilter: MasarTerm | 'all' =
      rawTerm === 'fall' || rawTerm === 'winter' || rawTerm === 'spring' ? rawTerm : 'all';

    try {
      const benchmarks = await getCrossSchoolMasarBenchmarks(termFilter);
      return res.json({ benchmarks });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Phase 2: Empirical IRT Item Calibration Overview & Batch Recalibration (Platform Super Admin)
masarSuperAdminRouter.get(
  '/calibrations',
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    const rawStatus = String(req.query.status ?? 'all');
    const allowedStatuses = new Set([
      'all',
      'heuristic_only',
      'preliminary',
      'calibrated',
      'flagged_drift',
      'flagged_low_disc',
    ]);
    const statusFilter = (
      allowedStatuses.has(rawStatus) ? rawStatus : 'all'
    ) as MasarCalibrationStatus | 'all';

    const rawDomain = String(req.query.domain ?? 'all');
    const allowedDomains = new Set(['all', 'reading', 'vocabulary', 'structures', 'writing_comm']);
    const domainFilter = (
      allowedDomains.has(rawDomain) ? rawDomain : 'all'
    ) as MasarDomainCode | 'all';

    const limit = req.query.limit ? Number(req.query.limit) : 80;

    try {
      const overview = await getMasarCalibrationOverview({
        statusFilter,
        domainFilter,
        limit: Number.isFinite(limit) ? limit : 80,
      });
      return res.json({ overview });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarSuperAdminRouter.post(
  '/calibrations/recalibrate',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    try {
      const result = await recalibrateMasarItemBank({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });
      return res.json({ result });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// 2. Organization-Scoped Routes (/api/organizations/:orgId/masar/...)
// ============================================================================

masarOrgRouter.get('/config', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
  try {
    const config = await getMasarOrgConfig(req.tenant!.organizationId);
    if (!config) {
      return res.status(404).json({ error: 'المؤسسة غير موجودة.' });
    }
    return res.json({ config });
  } catch (error: unknown) {
    return sendKnownMasarError(res, error);
  }
});

masarOrgRouter.patch(
  '/config',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'تفعيل وضبط سياسات اختبارات «مسار» مخصص لإدارة المدرسة أو المشرف الأكاديمي.',
      });
    }

    const parsed = updateSchoolConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إعدادات مسار غير صالحة.',
      });
    }

    try {
      const config = await updateSchoolMasarConfig({
        organizationId: req.tenant!.organizationId,
        ...parsed.data,
        defaultTestMode: parsed.data.defaultTestMode as MasarTestMode | undefined,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ config });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.get(
  '/snapshots/retention',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'عرض سياسة الاحتفاظ بلقطات الكاميرا مخصص لإدارة المدرسة والمشرف الأكاديمي.',
      });
    }
    try {
      const summary = await getMasarSnapshotRetentionSummary(req.tenant!.organizationId);
      return res.json({ summary });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/snapshots/purge-expired',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (role !== 'platform_super_admin' && role !== 'organization_admin') {
      return res.status(403).json({
        error: 'تنظيف وحذف لقطات التحقق المنتهية الصلاحية مخصص لمدير المدرسة أو مدير المنصة فقط.',
      });
    }
    try {
      const result = await purgeExpiredMasarSnapshots({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.get('/windows', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
  try {
    const windows = await listMasarWindows(req.tenant!.organizationId);
    return res.json({ windows });
  } catch (error: unknown) {
    return sendKnownMasarError(res, error);
  }
});

masarOrgRouter.post(
  '/windows',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'إنشاء وتعديل نوافذ القياس الموسمية مخصص لإدارة المدرسة أو المشرف الأكاديمي.',
      });
    }

    const parsed = upsertWindowSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات نافذة القياس غير صالحة.',
      });
    }

    try {
      const windowItem = await upsertMasarWindow({
        organizationId: req.tenant!.organizationId,
        academicYear: parsed.data.academicYear,
        term: parsed.data.term as MasarTerm,
        titleAr: parsed.data.titleAr,
        status: parsed.data.status as MasarWindowStatus,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ window: windowItem });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Teacher & School Admin Proctor Sessions
masarOrgRouter.get('/sessions', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
  const role = req.tenant!.role;
  if (!isProctorRole(role)) {
    return res.status(403).json({ error: 'لا تملك صلاحية استعراض جلسات المراقبة.' });
  }

  try {
    const sessions = await listMasarSessionsForOrg({
      organizationId: req.tenant!.organizationId,
      onlyTeacherUserId: role === 'teacher' ? req.authUser!.id : undefined,
      includePasscode: true,
    });
    return res.json({ sessions });
  } catch (error: unknown) {
    return sendKnownMasarError(res, error);
  }
});

masarOrgRouter.post(
  '/sessions',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'فتح جلسات اختبارات مسار متاح للمعلمين وإدارة المدرسة فقط.',
      });
    }

    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات جلسة الاختبار غير صالحة.',
      });
    }

    try {
      const ownsClass = await verifyTeacherOwnsClassroomOrAdmin({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!ownsClass) {
        return res.status(403).json({
          error: 'يمكنك فتح جلسات الاختبار للفصول المسندة إليك فقط.',
        });
      }

      const session = await createMasarProctorSession({
        organizationId: req.tenant!.organizationId,
        windowId: parsed.data.windowId,
        classroomId: parsed.data.classroomId,
        titleAr: parsed.data.titleAr,
        testMode: parsed.data.testMode as MasarTestMode | undefined,
        targetQuestionCount: parsed.data.targetQuestionCount,
        customPasscode: parsed.data.customPasscode,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ session });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.patch(
  '/sessions/:sessionId/passcode',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعديل كلمة مرور الجلسة.' });
    }

    const parsed = updatePasscodeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'كلمة المرور يجب أن تتكون من 4 إلى 24 رمزًا.',
      });
    }

    try {
      const owns = await verifyTeacherOwnsSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        sessionId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية تعديل هذه الجلسة.' });
      }

      const session = await updateMasarSessionPasscode({
        organizationId: req.tenant!.organizationId,
        sessionId,
        customPasscode: parsed.data.customPasscode,
        rotateRandom: parsed.data.rotateRandom,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ session });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.patch(
  '/sessions/:sessionId/status',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'لا تملك صلاحية تغيير حالة الجلسة.' });
    }

    const parsed = updateSessionStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'حالة الجلسة المطلوبة غير صالحة.' });
    }

    try {
      const owns = await verifyTeacherOwnsSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        sessionId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية التحكم بهذه الجلسة.' });
      }

      const session = await updateMasarSessionStatus({
        organizationId: req.tenant!.organizationId,
        sessionId,
        status: parsed.data.status as MasarSessionStatus,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ session });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.get(
  '/sessions/:sessionId/live',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'رادار المراقبة المباشرة متاح للمعلمين وإدارة المدرسة فقط.' });
    }

    try {
      const owns = await verifyTeacherOwnsSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        sessionId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية مراقبة هذه الجلسة.' });
      }

      const detail = await getLiveMasarSessionRadar({
        organizationId: req.tenant!.organizationId,
        sessionId,
      });
      if (!detail) {
        return res.status(404).json({ error: 'جلسة الاختبار غير موجودة.' });
      }
      return res.json(detail);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Real-time Server-Sent Events (SSE) push stream for Masar Live Radar
masarOrgRouter.get(
  '/sessions/:sessionId/stream',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'البث اللحظي لرادار المراقبة متاح للمعلمين وإدارة المدرسة فقط.' });
    }

    try {
      const owns = await verifyTeacherOwnsSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        sessionId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية مراقبة هذه الجلسة.' });
      }

      const organizationId = req.tenant!.organizationId;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const sendEvent = (payload: Record<string, unknown>) => {
        if (res.writableEnded) return;
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      sendEvent({
        sessionId,
        organizationId,
        type: 'connected',
        attemptId: null,
        studentUserId: null,
        timestamp: new Date().toISOString(),
      });

      const unsubscribe = masarLiveBus.subscribe(sessionId, (event) => {
        if (event.organizationId !== organizationId) return;
        sendEvent(event as unknown as Record<string, unknown>);
      });

      const heartbeatTimer = setInterval(() => {
        if (res.writableEnded) return;
        res.write(': ping\n\n');
      }, 25_000);

      req.on('close', () => {
        clearInterval(heartbeatTimer);
        unsubscribe();
        if (!res.writableEnded) {
          res.end();
        }
      });
      return;
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.get(
  '/attempts/:attemptId/snapshots',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'عرض لقطات التحقق متاح للمعلمين وإدارة المدرسة فقط.' });
    }

    try {
      const owns = await verifyTeacherOwnsAttemptSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        attemptId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية استعراض لقطات هذه المحاولة.' });
      }

      const snapshots = await listSnapshotsForAttempt({
        organizationId: req.tenant!.organizationId,
        attemptId,
      });
      return res.json({ snapshots });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/decision',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({ error: 'اتخاذ قرارات فك التعليق أو الإنهاء مخصص للمراقب فقط.' });
    }

    const parsed = proctorDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'الإجراء المطلوب غير صالح.' });
    }

    try {
      const owns = await verifyTeacherOwnsAttemptSessionOrAdmin({
        organizationId: req.tenant!.organizationId,
        attemptId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!owns) {
        return res.status(403).json({ error: 'لا تملك صلاحية التحكم بمحاولة هذا الطالب.' });
      }

      const result = await applyProctorDecisionOnAttempt({
        organizationId: req.tenant!.organizationId,
        attemptId,
        action: parsed.data.action,
        noteAr: parsed.data.noteAr,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// 3. Student Exam Entry, Preflight, CAT Answering, Radar Events & Heartbeat
// ============================================================================

masarOrgRouter.get(
  '/student/sessions',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const allowPreview =
      req.query.preview === '1' && isProctorRole(req.tenant!.role);

    try {
      const [openData, history] = await Promise.all([
        listOpenMasarSessionsForStudent({
          organizationId: req.tenant!.organizationId,
          studentUserId: req.authUser!.id,
          isPreviewRole: allowPreview,
        }),
        getStudentMasarHistory({
          organizationId: req.tenant!.organizationId,
          studentUserId: req.authUser!.id,
        }),
      ]);
      return res.json({
        sessions: openData.sessions,
        myAttemptsBySession: openData.myAttemptsBySession,
        history,
      });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/sessions/:sessionId/join',
  requireAuth,
  passcodeJoinLimiter,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة غير صالح.' });
    }

    const parsed = studentJoinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'يرجى إدخال كلمة مرور الجلسة بشكل صحيح.',
      });
    }

    const allowPreview = Boolean(parsed.data.previewMode) && isProctorRole(req.tenant!.role);

    try {
      const joined = await joinMasarSessionWithPasscode({
        organizationId: req.tenant!.organizationId,
        sessionId,
        studentUserId: req.authUser!.id,
        passcode: parsed.data.passcode,
        isPreviewRole: allowPreview,
      });
      return res.json(joined);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/preflight',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const parsed = preflightSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات فحص الجاهزية قبل الاختبار غير صالحة.' });
    }

    try {
      const started = await completeMasarPreflightAndStart({
        organizationId: req.tenant!.organizationId,
        attemptId,
        studentUserId: req.authUser!.id,
        cameraVerified: parsed.data.cameraVerified,
        fullscreenActive: parsed.data.fullscreenActive,
        consentAccepted: parsed.data.consentAccepted,
        entrySnapshotDataUrl: parsed.data.entrySnapshotDataUrl,
        brightnessScore: parsed.data.brightnessScore,
      });
      return res.json(started);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/answer',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const parsed = submitAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'صيغة الإجابة المرسلة غير صالحة.' });
    }

    try {
      const result = await submitMasarAnswer({
        organizationId: req.tenant!.organizationId,
        attemptId,
        studentUserId: req.authUser!.id,
        attemptItemId: parsed.data.attemptItemId,
        submittedAnswer: parsed.data.submittedAnswer,
        responseTimeMs: parsed.data.responseTimeMs,
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Stage C: Server-Enforced Audio Play Counter (max 2 plays per eligible question)
masarOrgRouter.post(
  '/attempts/:attemptId/items/:attemptItemId/audio-play',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    const attemptItemId = Number(req.params.attemptItemId);
    if (
      !Number.isInteger(attemptId) ||
      attemptId <= 0 ||
      !Number.isInteger(attemptItemId) ||
      attemptItemId <= 0
    ) {
      return res.status(400).json({ error: 'معرّف المحاولة أو السؤال غير صالح.' });
    }

    try {
      const result = await consumeMasarItemAudioPlay({
        organizationId: req.tenant!.organizationId,
        attemptId,
        attemptItemId,
        studentUserId: req.authUser!.id,
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/integrity',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const parsed = integrityEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات حدث النزاهة غير صالحة.' });
    }

    try {
      const outcome = await recordMasarIntegrityEvent({
        organizationId: req.tenant!.organizationId,
        attemptId,
        studentUserId: req.authUser!.id,
        eventType: parsed.data.eventType as MasarIntegrityEventType,
        detailAr: parsed.data.detailAr,
        snapshotDataUrl: parsed.data.snapshotDataUrl,
        brightnessScore: parsed.data.brightnessScore,
      });
      return res.json(outcome);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/heartbeat',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const parsed = heartbeatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات نبضة الاتصال غير صالحة.' });
    }

    try {
      const outcome = await recordMasarHeartbeat({
        organizationId: req.tenant!.organizationId,
        attemptId,
        studentUserId: req.authUser!.id,
        cameraActive: parsed.data.cameraActive,
        fullscreenActive: parsed.data.fullscreenActive,
        snapshotDataUrl: parsed.data.snapshotDataUrl,
        triggerType: parsed.data.triggerType,
        brightnessScore: parsed.data.brightnessScore,
        isDarkFrame: parsed.data.isDarkFrame,
      });
      return res.json(outcome);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// 4. Growth & Achievement Analytics (/api/organizations/:orgId/masar/analytics)
// ============================================================================

masarOrgRouter.get(
  '/analytics',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'تحليلات النمو الرباعية متاحة للمعلمين والمشرفين وإدارة المدرسة فقط.',
      });
    }

    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : undefined;
    const windowId = req.query.windowId ? Number(req.query.windowId) : undefined;
    if (classroomId !== undefined && (!Number.isInteger(classroomId) || classroomId <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }
    if (windowId !== undefined && (!Number.isInteger(windowId) || windowId <= 0)) {
      return res.status(400).json({ error: 'معرّف النافذة غير صالح.' });
    }

    try {
      if (classroomId !== undefined) {
        const ownsClass = await verifyTeacherOwnsClassroomOrAdmin({
          organizationId: req.tenant!.organizationId,
          classroomId,
          actorUserId: req.authUser!.id,
          actorRole: role,
        });
        if (!ownsClass) {
          return res.status(403).json({ error: 'لا تملك صلاحية استعراض تحليلات هذا الفصل.' });
        }
      }

      const analytics = await getOrganizationMasarAnalytics({
        organizationId: req.tenant!.organizationId,
        classroomId,
        windowId,
      });
      return res.json({ analytics });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Phase 2: Anonymized School-vs-Platform Benchmark Comparison (School Admin / Supervisor / Teacher)
masarOrgRouter.get(
  '/benchmark-comparison',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isProctorRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'مقارنة أداء المدرسة بالمتوسط المعياري للمنصة متاحة للكادر التعليمي والإداري فقط.',
      });
    }

    const rawTerm = String(req.query.term ?? 'all');
    const termFilter: MasarTerm | 'all' =
      rawTerm === 'fall' || rawTerm === 'winter' || rawTerm === 'spring' ? rawTerm : 'all';

    try {
      const comparison = await getSchoolVsPlatformBenchmark({
        organizationId: req.tenant!.organizationId,
        termFilter,
      });
      return res.json({ comparison });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Phase 2: Parent Portal Masar Longitudinal Reports (Strictly Guardian-Scoped)
masarOrgRouter.get(
  '/parent/reports',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    const canViewParent = role === 'parent' || isSchoolGovernanceRole(role);
    if (!canViewParent) {
      return res.status(403).json({
        error: 'هذه الواجهة مخصصة لولي الأمر أو لمعاينة إدارة المؤسسة.',
      });
    }

    try {
      const report = await getParentMasarReportsForGuardian({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        isAdminPreview: role !== 'parent',
      });
      return res.json(report);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// Phase 2: Official A4 Printable Student Growth Report (Self, Verified Guardian, or Org Staff)
masarOrgRouter.get(
  '/attempts/:attemptId/printable-report',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    try {
      const report = await getStudentPrintableMasarReport({
        organizationId: req.tenant!.organizationId,
        attemptId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });
      return res.json({ report });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// 5. Stage A: Re-Test Governance & Soft Invalidation
//    - Overview & Teacher Review Requests: Proctors (teacher scoped to own classrooms)
//    - Final Invalidation & Re-Test Authorization: STRICTLY School Admin & Academic Supervisor
// ============================================================================

masarOrgRouter.get(
  '/retest-governance',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'لوحة حوكمة إعادة الاختبار متاحة لإدارة المدرسة والمشرف الأكاديمي والمعلمين فقط.',
      });
    }

    try {
      const overview = await getMasarRetestGovernanceOverview({
        organizationId: req.tenant!.organizationId,
        onlyTeacherUserId: role === 'teacher' ? req.authUser!.id : undefined,
      });
      return res.json({
        overview,
        canAuthorizeRetest: isSchoolGovernanceRole(role),
      });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/request-retest',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'رفع طلبات مراجعة إعادة الاختبار متاح للمعلمين وإدارة المدرسة فقط.',
      });
    }

    const parsed = retestRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'يرجى كتابة سبب واضح لطلب إعادة الاختبار.',
      });
    }

    try {
      const result = await requestMasarAttemptRetest({
        organizationId: req.tenant!.organizationId,
        attemptId,
        noteAr: parsed.data.noteAr,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/attempts/:attemptId/invalidate-retest',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const role = req.tenant!.role;
    // Strict Governance Policy: ONLY School Admin, Academic Supervisor, or Platform Super Admin
    if (!isSchoolGovernanceRole(role)) {
      return res.status(403).json({
        error:
          'إلغاء صلاحية المحاولة وإتاحة إعادة اختبار «مسار» صلاحية حصرية لإدارة المدرسة والمشرف الأكاديمي فقط. يمكنك رفع طلب مراجعة للإدارة بدلًا من ذلك.',
      });
    }

    const parsed = invalidateRetestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إلغاء المحاولة غير صالحة.',
      });
    }

    try {
      const result = await invalidateMasarAttemptAndAuthorizeRetest({
        organizationId: req.tenant!.organizationId,
        attemptId,
        category: parsed.data.category as MasarInvalidationCategory,
        reasonAr: parsed.data.reasonAr,
        reopenSessionIfClosed: parsed.data.reopenSessionIfClosed ?? true,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// 6. Stage B: Auto-Prescription Differentiated Groups & Individual Growth Goals
// ============================================================================

masarOrgRouter.get(
  '/prescription-groups',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'توليد المجموعات المتمايزة متاح للمعلمين والمشرفين وإدارة المدرسة فقط.',
      });
    }

    const classroomId = Number(req.query.classroomId);
    const windowId = req.query.windowId ? Number(req.query.windowId) : undefined;
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return res.status(400).json({ error: 'يرجى اختيار فصل دراسي صالح لعرض المجموعات المتمايزة.' });
    }
    if (windowId !== undefined && (!Number.isInteger(windowId) || windowId <= 0)) {
      return res.status(400).json({ error: 'معرّف نافذة القياس غير صالح.' });
    }

    try {
      const ownsClass = await verifyTeacherOwnsClassroomOrAdmin({
        organizationId: req.tenant!.organizationId,
        classroomId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!ownsClass) {
        return res.status(403).json({
          error: 'يمكنك عرض المجموعات المتمايزة للفصول المسندة إليك فقط.',
        });
      }

      const plan = await getClassroomMasarPrescriptionPlan({
        organizationId: req.tenant!.organizationId,
        classroomId,
        windowId,
      });
      return res.json({ plan });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/prescription-groups/dispatch',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!isProctorRole(role)) {
      return res.status(403).json({
        error: 'إرسال الواجبات المتمايزة متاح للمعلمين والمشرفين وإدارة المدرسة فقط.',
      });
    }

    const parsed = dispatchPrescriptionGroupsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إرسال المجموعات المتمايزة غير صالحة.',
      });
    }

    try {
      const ownsClass = await verifyTeacherOwnsClassroomOrAdmin({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      if (!ownsClass) {
        return res.status(403).json({
          error: 'يمكنك إرسال الواجبات المتمايزة للفصول المسندة إليك فقط.',
        });
      }

      const headerKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : typeof req.headers['x-idempotency-key'] === 'string'
            ? req.headers['x-idempotency-key']
            : undefined;
      const idempotencyKey = assertMandatoryIdempotencyKey(
        parsed.data.idempotencyKey ?? headerKey
      );

      const result = await dispatchMasarPrescriptionGroups({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId,
        dueAt: parsed.data.dueAt,
        createRemediationPlans: parsed.data.createRemediationPlans,
        idempotencyKey,
        groups: parsed.data.groups.map((g) => ({
          ...g,
          tier: g.tier as MasarPrescriptionTier,
        })),
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({ result });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.get(
  '/attempts/:attemptId/goal',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    try {
      const goal = await getMasarStudentGoalForAttempt({
        organizationId: req.tenant!.organizationId,
        attemptId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
      });
      return res.json({ goal });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.put(
  '/attempts/:attemptId/goal',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      return res.status(400).json({ error: 'معرّف المحاولة غير صالح.' });
    }

    const parsed = upsertStudentGoalSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات بطاقة الهدف والنمو غير صالحة.',
      });
    }

    try {
      const goal = await upsertMasarStudentGoal({
        organizationId: req.tenant!.organizationId,
        attemptId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        chosenTargetScore: parsed.data.chosenTargetScore,
        studentCommitmentNoteAr: parsed.data.studentCommitmentNoteAr,
        confirmStudentCommitment: parsed.data.confirmStudentCommitment,
        parentCommitmentNoteAr: parsed.data.parentCommitmentNoteAr,
        confirmParentCommitment: parsed.data.confirmParentCommitment,
        teacherGuidanceNoteAr: parsed.data.teacherGuidanceNoteAr,
        ipAddress: extractClientIp(req),
      });
      return res.json({ goal });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

// ============================================================================
// Stage D: Extended Reading Passages Library & Admin Editor (PIRLS / PISA)
// ============================================================================

const passageQuestionWriteSchema = z
  .object({
    questionId: z.number().int().positive().optional(),
    cognitiveLevel: z.enum(['literal', 'inferential', 'vocabulary_context', 'critical_eval']),
    calibratedScale: z.number().int().min(140).max(260),
    questionText: z
      .string()
      .trim()
      .min(5, 'يجب كتابة نص السؤال (5 أحرف على الأقل).')
      .max(500, 'نص السؤال طويل جدًا.'),
    options: z
      .array(
        z.object({
          optionKey: z.enum(['A', 'B', 'C', 'D']),
          optionText: z.string().trim().min(1, 'لا يمكن ترك نص الخيار فارغًا.').max(250),
        })
      )
      .min(3, 'يجب توفير 3 خيارات على الأقل لكل سؤال.')
      .max(4, 'الحد الأقصى 4 خيارات لكل سؤال.'),
    correctOptionKey: z.enum(['A', 'B', 'C', 'D']),
    explanationAr: z.string().trim().max(400).optional(),
  })
  .refine((q) => q.options.some((o) => o.optionKey === q.correctOptionKey), {
    message: 'يجب أن يطابق مفتاح الإجابة الصحيحة أحد الخيارات المتاحة.',
  });

const passageWriteSchema = z.object({
  titleAr: z.string().trim().min(3, 'يرجى إدخال عنوان واضح للنص.').max(160),
  gradeBand: z.enum(['1-3', '4-6', '7-9', '10-12']),
  frameworkTag: z.enum(['PIRLS', 'PISA', 'NAFS']).default('PIRLS'),
  genreAr: z.string().trim().min(2, 'يرجى تحديد نوع النص.').max(60).default('نص قرائي'),
  passageTextAr: z
    .string()
    .trim()
    .min(25, 'نص الفهم القرائي قصير جدًا (25 حرفًا على الأقل).')
    .max(4500, 'نص الفهم القرائي يتجاوز الحد الأقصى المسموح.'),
  calibratedScale: z.number().int().min(140).max(260),
  isPublished: z.boolean().default(true),
  isGlobalLibrary: z.boolean().optional(),
  questions: z
    .array(passageQuestionWriteSchema)
    .min(2, 'تتطلب حزمة الفهم القرائي سؤالين على الأقل.')
    .max(5, 'الحد الأقصى 5 أسئلة لكل نص قرائي.'),
});

masarOrgRouter.get(
  '/passages',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'إدارة مكتبة نصوص الفهم القرائي مخصصة لإدارة المدرسة والمشرف الأكاديمي فقط.',
      });
    }

    const rawBand = String(req.query.gradeBand ?? 'all');
    const gradeBand: MasarStageKey | 'all' =
      rawBand === '1-3' || rawBand === '4-6' || rawBand === '7-9' || rawBand === '10-12'
        ? rawBand
        : 'all';

    const rawFramework = String(req.query.frameworkTag ?? 'all');
    const frameworkTag: MasarPassageFrameworkTag | 'all' =
      rawFramework === 'PIRLS' || rawFramework === 'PISA' || rawFramework === 'NAFS'
        ? rawFramework
        : 'all';

    try {
      const passages = await listMasarReadingPassages({
        organizationId: req.tenant!.organizationId,
        actorRole: req.tenant!.role,
        gradeBand,
        frameworkTag,
      });
      return res.json({
        passages,
        canCreateGlobal: req.tenant!.role === 'platform_super_admin',
      });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/passages',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'إضافة نصوص الفهم القرائي مخصصة لإدارة المدرسة والمشرف الأكاديمي فقط.',
      });
    }

    const parsed = passageWriteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات نص الفهم القرائي غير صالحة.',
      });
    }

    try {
      const passage = await createMasarReadingPassage({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
        input: {
          ...parsed.data,
          gradeBand: parsed.data.gradeBand as MasarStageKey,
          frameworkTag: parsed.data.frameworkTag as MasarPassageFrameworkTag,
          questions: parsed.data.questions.map((q) => ({
            ...q,
            cognitiveLevel: q.cognitiveLevel as MasarPassageCognitiveLevel,
          })),
        },
      });
      return res.status(201).json({ passage });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.patch(
  '/passages/:passageId',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'تعديل نصوص الفهم القرائي مخصص لإدارة المدرسة والمشرف الأكاديمي فقط.',
      });
    }

    const passageId = Number(req.params.passageId);
    if (!Number.isInteger(passageId) || passageId <= 0) {
      return res.status(400).json({ error: 'معرّف النص القرائي غير صالح.' });
    }

    const parsed = passageWriteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات تعديل النص القرائي غير صالحة.',
      });
    }

    try {
      const passage = await updateMasarReadingPassage({
        organizationId: req.tenant!.organizationId,
        passageId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
        input: {
          ...parsed.data,
          gradeBand: parsed.data.gradeBand as MasarStageKey,
          frameworkTag: parsed.data.frameworkTag as MasarPassageFrameworkTag,
          questions: parsed.data.questions.map((q) => ({
            ...q,
            cognitiveLevel: q.cognitiveLevel as MasarPassageCognitiveLevel,
          })),
        },
      });
      return res.json({ passage });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.post(
  '/passages/:passageId/clone',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'نسخ النصوص القرائية وتخصيصها مخصص لإدارة المدرسة والمشرف الأكاديمي فقط.',
      });
    }

    const passageId = Number(req.params.passageId);
    if (!Number.isInteger(passageId) || passageId <= 0) {
      return res.status(400).json({ error: 'معرّف النص المصدر غير صالح.' });
    }

    try {
      const passage = await cloneMasarReadingPassageToSchool({
        organizationId: req.tenant!.organizationId,
        sourcePassageId: passageId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ passage });
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

masarOrgRouter.delete(
  '/passages/:passageId',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    if (!isSchoolGovernanceRole(req.tenant!.role)) {
      return res.status(403).json({
        error: 'حذف أو أرشفة نصوص الفهم القرائي مخصص لإدارة المدرسة والمشرف الأكاديمي فقط.',
      });
    }

    const passageId = Number(req.params.passageId);
    if (!Number.isInteger(passageId) || passageId <= 0) {
      return res.status(400).json({ error: 'معرّف النص القرائي غير صالح.' });
    }

    try {
      const result = await deleteMasarReadingPassage({
        organizationId: req.tenant!.organizationId,
        passageId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (error: unknown) {
      return sendKnownMasarError(res, error);
    }
  }
);

export { masarSuperAdminRouter, masarOrgRouter };

