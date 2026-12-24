import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAdminElevation,
  requireAdminElevationIfSuperAdmin,
  requireAuth,
  requirePermission,
  requirePlatformAdmin,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { pool } from '../db/index.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listAuditLogsForOrg, recordAuditLog } from '../repositories/auditRepository.ts';
import {
  getOnboardingProgress,
  updateOnboardingProgress,
} from '../repositories/onboardingRepository.ts';
import {
  addOrInviteOrganizationMember,
  createClassroomForOrg,
  createOrganizationWithAdmin,
  deleteOrganizationAsPlatformAdmin,
  enrollStudentInClassroom,
  getOrganizationOverview,
  getUserOrgMembership,
  listAllOrganizations,
  listClassroomsForOrg,
  listOrganizationMembers,
  listUserMemberships,
  updateOrganizationMemberDelegations,
  updateOrganizationMemberRole,
  updateOrganizationSettings,
} from '../repositories/organizationsRepository.ts';
import { processBulkMemberImport } from '../repositories/bulkImportRepository.ts';
import { BULK_IMPORT_MAX_ROWS } from '../shared/bulkImport.ts';
import { listActiveSubjects } from '../repositories/subjectsRepository.ts';
import { practiceRouter } from './practiceRoutes.ts';
import { questionsRouter } from './questionsRoutes.ts';
import { skillsRouter } from './skillsRoutes.ts';
import { teacherRouter } from './teacherRoutes.ts';
import { reportsRouter } from './reportsRoutes.ts';
import { phase8Router } from './phase8Routes.ts';
import { aiRouter } from './aiRoutes.ts';
import {
  adminSecurityRouter,
  buildAdminSecurityStatus,
} from './adminSecurityRoutes.ts';
import { unitsRouter } from './unitsRoutes.ts';
import { competitiveRouter } from './competitiveRoutes.ts';
import { growthAndExamsRouter } from './growthAndExamsRoutes.ts';
import { stage1Router } from './stage1Routes.ts';
import { stage2Router } from './stage2Routes.ts';
import { stage3Router } from './stage3Routes.ts';
import { masarOrgRouter, masarSuperAdminRouter } from './masarRoutes.ts';
import { notificationsRouter } from './notificationsRoutes.ts';
import { bundle3Router } from './bundle3Routes.ts';
import {
  ALL_ROLES,
  ORG_ROLES,
  hasEffectivePermission,
  isValidUserRole,
  type UserRole,
} from '../shared/rbac.ts';

const apiRouter = Router();

const generalLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 180,
  maxRequestsPerIp: 4_500,
});
const mutationLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 50,
  maxRequestsPerIp: 1_500,
});

apiRouter.use(generalLimiter);
apiRouter.use('/skills', skillsRouter);
apiRouter.use('/questions', questionsRouter);
apiRouter.use('/practice', practiceRouter);
apiRouter.use('/ai', aiRouter);
apiRouter.use('/admin-security', adminSecurityRouter);
apiRouter.use('/units', unitsRouter);
apiRouter.use('/mastery-suite', competitiveRouter);
apiRouter.use('/stage1', stage1Router);
apiRouter.use('/stage2', stage2Router);
apiRouter.use('/stage3', stage3Router);
apiRouter.use('/masar/super-admin', masarSuperAdminRouter);
apiRouter.use('/organizations/:orgId', teacherRouter);
apiRouter.use('/organizations/:orgId', reportsRouter);
apiRouter.use('/organizations/:orgId', growthAndExamsRouter);
apiRouter.use('/organizations/:orgId/masar', masarOrgRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/bundle3', bundle3Router);
apiRouter.use(phase8Router);

apiRouter.get('/health', async (_req, res) => {
  const startedAt = Date.now();
  try {
    await pool.query('SELECT 1');
    const latencyMs = Date.now() - startedAt;
    return res.status(200).json({
      status: 'ok',
      service: 'arabic-skills-intelligence-platform',
      database: 'connected',
      latencyMs,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return res.status(503).json({
      status: 'degraded',
      service: 'arabic-skills-intelligence-platform',
      database: 'disconnected',
      timestamp: new Date().toISOString(),
    });
  }
});

// Validation schemas
const createOrgSchema = z.object({
  name: z.string().trim().min(3, 'اسم المؤسسة يجب أن يكون 3 أحرف على الأقل').max(120),
  city: z.string().trim().max(80).optional().nullable(),
  stageSummary: z.string().trim().max(40).optional().nullable(),
  status: z.enum(['active', 'trial', 'suspended']).optional(),
  planCode: z.enum(['school_pilot', 'school_standard', 'school_enterprise']).optional(),
  billingCycle: z.enum(['monthly', 'annual']).optional(),
  seatLimitStudents: z.number().int().min(10).max(50000).optional(),
  seatLimitTeachers: z.number().int().min(1).max(5000).optional(),
  durationDays: z.number().int().min(1).max(3650).nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  adminEmail: z.string().trim().email('بريد مدير المدرسة غير صالح').max(160).nullable().optional(),
  adminFullName: z.string().trim().max(120).nullable().optional(),
});

const updateOrgSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  city: z.string().trim().max(80).optional().nullable(),
  stageSummary: z.string().trim().max(40).optional().nullable(),
  status: z.enum(['active', 'trial', 'suspended']).optional(),
  planCode: z.enum(['school_pilot', 'school_standard', 'school_enterprise']).optional(),
  subscriptionStatus: z.enum(['trial', 'active', 'past_due', 'cancelled']).optional(),
  billingCycle: z.enum(['monthly', 'annual']).optional(),
  seatLimitStudents: z.number().int().min(10).max(50000).optional(),
  seatLimitTeachers: z.number().int().min(1).max(5000).optional(),
  startsAt: z.string().trim().nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  extendDays: z.number().int().min(1).max(3650).optional(),
});

const deleteOrgSchema = z.object({
  confirmText: z.string().trim().min(1, 'يرجى إدخال رمز المدرسة أو اسمها لتأكيد الحذف النهائي.'),
});

const addMemberSchema = z.object({
  email: z.string().trim().email('صيغة البريد الإلكتروني غير صحيحة').max(160),
  fullName: z.string().trim().min(2, 'الاسم الكامل مطلوب').max(120),
  role: z.enum(ORG_ROLES as [string, ...string[]]),
  gradeLevel: z.number().int().min(1).max(12).optional(),
  specialization: z.string().trim().max(100).optional(),
});

const updateMemberSchema = z.object({
  role: z.enum(ORG_ROLES as [string, ...string[]]).optional(),
  status: z.enum(['active', 'invited', 'suspended']).optional(),
});

const updateMemberDelegationsSchema = z.object({
  delegatedPermissions: z.array(z.string().trim().min(3).max(64)).max(20),
});

const bulkImportMembersSchema = z.object({
  dryRun: z.boolean().default(true),
  duplicateStrategy: z.enum(['skip', 'update']).default('skip'),
  autoCreateClassrooms: z.boolean().default(true),
  academicYear: z.string().trim().min(4).max(30).optional(),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().min(1).max(10000),
        fullName: z.union([z.string(), z.number(), z.null()]).optional(),
        email: z.union([z.string(), z.number(), z.null()]).optional(),
        role: z.union([z.string(), z.number(), z.null()]).optional(),
        gradeLevel: z.union([z.string(), z.number(), z.null()]).optional(),
        specialization: z.union([z.string(), z.number(), z.null()]).optional(),
        classroomName: z.union([z.string(), z.number(), z.null()]).optional(),
        guardianEmail: z.union([z.string(), z.number(), z.null()]).optional(),
        guardianName: z.union([z.string(), z.number(), z.null()]).optional(),
      })
    )
    .min(1, 'الملف لا يحتوي على أي صفوف للاستيراد.')
    .max(BULK_IMPORT_MAX_ROWS, `الحد الأقصى للاستيراد في الدفعة الواحدة هو ${BULK_IMPORT_MAX_ROWS} صف.`),
});

const createClassroomSchema = z.object({
  name: z.string().trim().min(2, 'اسم الفصل مطلوب').max(80),
  gradeLevel: z.number().int().min(1).max(12),
  academicYear: z.string().trim().min(4).max(30).default('1447-1448'),
  teacherId: z.number().int().positive().optional().nullable(),
});

const enrollStudentSchema = z.object({
  studentId: z.number().int().positive(),
});

const updateOnboardingSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  role: z.enum(ALL_ROLES as [string, ...string[]]),
  lastStep: z.number().int().min(0).max(50).optional(),
  completed: z.boolean().optional(),
  skipped: z.boolean().optional(),
  reset: z.boolean().optional(),
});

// 1. Authenticated user profile & memberships
apiRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const memberships = await listUserMemberships(user.id);
    const adminSecurity =
      user.platformRole === 'platform_super_admin'
        ? await buildAdminSecurityStatus(req)
        : null;
    const allOrganizations =
      user.platformRole === 'platform_super_admin' && adminSecurity?.unlocked
        ? await listAllOrganizations()
        : [];

    res.json({
      user,
      memberships,
      allOrganizations,
      adminSecurity,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل بيانات الجلسة.';
    res.status(500).json({ error: message });
  }
});

// 2. Central 8 Arabic Language Domains
apiRouter.get('/subjects', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const subjects = await listActiveSubjects();
    res.json({ subjects });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل المجالات.';
    res.status(500).json({ error: message });
  }
});

// 3. Organizations (Multi-Tenant management)
apiRouter.get(
  '/organizations',
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      if (user.platformRole === 'platform_super_admin') {
        const organizations = await listAllOrganizations();
        return res.json({ organizations });
      }
      const memberships = await listUserMemberships(user.id);
      return res.json({
        organizations: memberships.map((m) => ({
          id: m.organizationId,
          name: m.organizationName,
          slug: m.organizationSlug,
          schoolCode: m.schoolCode,
          city: null,
          stageSummary: '1-12',
          status: m.status,
          planCode: m.planCode,
          seatLimitStudents: 250,
          seatLimitTeachers: 25,
          createdAt: new Date().toISOString(),
        })),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل المؤسسات.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.post(
  '/organizations',
  mutationLimiter,
  requireAuth,
  requirePlatformAdmin,
  requireAdminElevation,
  async (req: AuthRequest, res) => {
    const parsed = createOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات المؤسسة غير مكتملة أو غير صالحة.',
      });
    }

    try {
      const created = await createOrganizationWithAdmin({
        ...parsed.data,
        creatorUserId: req.authUser!.id,
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ organization: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء المؤسسة.';
      return res.status(500).json({ error: message });
    }
  }
);

// 4. Tenant-Isolated Organization Overview
apiRouter.get(
  '/organizations/:orgId/overview',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    try {
      const overview = await getOrganizationOverview(req.tenant!.organizationId);
      if (!overview) {
        return res.status(404).json({ error: 'المؤسسة غير موجودة.' });
      }

      // Apply least-privilege: hide audit logs from roles without audit permission
      const canSeeAudit = hasEffectivePermission(
        req.tenant!.role,
        'org:view_audit_logs',
        req.tenant!.delegatedPermissions
      );
      return res.json({
        ...overview,
        recentAuditLogs: canSeeAudit ? overview.recentAuditLogs : [],
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل بيانات المؤسسة.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.patch(
  '/organizations/:orgId',
  mutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  requireTenantAccess,
  requirePermission('org:manage_settings'),
  async (req: AuthRequest, res) => {
    const parsed = updateOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'البيانات المدخلة غير صالحة.',
      });
    }

    try {
      const isPlatformSuperAdmin = req.authUser!.platformRole === 'platform_super_admin';
      const updated = await updateOrganizationSettings({
        organizationId: req.tenant!.organizationId,
        ...parsed.data,
        isPlatformSuperAdmin,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ organization: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث المؤسسة.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.delete(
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

    const parsed = deleteOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'يرجى تأكيد حذف المؤسسة أولًا.',
      });
    }

    try {
      const deleted = await deleteOrganizationAsPlatformAdmin({
        organizationId: orgId,
        confirmText: parsed.data.confirmText,
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.platformRole,
        ipAddress: extractClientIp(req),
      });
      return res.json({ deleted });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('ORG_NOT_FOUND:')) {
        return res.status(404).json({ error: error.message.replace('ORG_NOT_FOUND:', '') });
      }
      if (error instanceof Error && error.message.startsWith('CONFIRM_MISMATCH:')) {
        return res.status(400).json({ error: error.message.replace('CONFIRM_MISMATCH:', '') });
      }
      const message = error instanceof Error ? error.message : 'تعذّر حذف المؤسسة.';
      return res.status(500).json({ error: message });
    }
  }
);

// 5. Organization Members (RBAC & User Distribution)
apiRouter.get(
  '/organizations/:orgId/members',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    const delegated = req.tenant!.delegatedPermissions;
    if (
      !hasEffectivePermission(role, 'org:manage_members', delegated) &&
      !hasEffectivePermission(role, 'academic:view_all_classrooms', delegated)
    ) {
      return res.status(403).json({ error: 'لا تملك صلاحية عرض قائمة أعضاء المؤسسة.' });
    }

    try {
      const members = await listOrganizationMembers(req.tenant!.organizationId);
      return res.json({ members });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل الأعضاء.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.post(
  '/organizations/:orgId/members',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_members'),
  async (req: AuthRequest, res) => {
    const parsed = addMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات العضو غير صالحة.',
      });
    }

    try {
      const member = await addOrInviteOrganizationMember({
        organizationId: req.tenant!.organizationId,
        email: parsed.data.email,
        fullName: parsed.data.fullName,
        role: parsed.data.role as (typeof ORG_ROLES)[number],
        gradeLevel: parsed.data.gradeLevel,
        specialization: parsed.data.specialization,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ member });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('SEAT_QUOTA_EXCEEDED:')) {
        return res.status(409).json({
          error: error.message.replace('SEAT_QUOTA_EXCEEDED:', ''),
        });
      }
      const message = error instanceof Error ? error.message : 'تعذّر إضافة العضو.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.post(
  '/organizations/:orgId/members/bulk-import',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_members'),
  async (req: AuthRequest, res) => {
    const parsed = bulkImportMembersSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الاستيراد الجماعي غير صالحة.',
      });
    }

    try {
      const result = await processBulkMemberImport({
        organizationId: req.tenant!.organizationId,
        rows: parsed.data.rows,
        dryRun: parsed.data.dryRun,
        duplicateStrategy: parsed.data.duplicateStrategy,
        autoCreateClassrooms: parsed.data.autoCreateClassrooms,
        academicYear: parsed.data.academicYear,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(parsed.data.dryRun ? 200 : 201).json(result);
    } catch (error: unknown) {
      console.error('Bulk member import failed:', error);
      const message =
        error instanceof Error ? error.message : 'تعذّر تنفيذ الاستيراد الجماعي للأعضاء.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.patch(
  '/organizations/:orgId/members/:memberId',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_members'),
  async (req: AuthRequest, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'معرّف العضو غير صالح.' });
    }

    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات التحديث غير صالحة.' });
    }

    try {
      const updated = await updateOrganizationMemberRole({
        organizationId: req.tenant!.organizationId,
        memberId,
        role: parsed.data.role as (typeof ORG_ROLES)[number] | undefined,
        status: parsed.data.status,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });

      if (!updated) {
        return res.status(404).json({ error: 'العضو غير موجود ضمن هذه المؤسسة.' });
      }
      return res.json({ member: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث بيانات العضو.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.patch(
  '/organizations/:orgId/members/:memberId/delegations',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'معرّف العضو غير صالح.' });
    }

    const actorRole = req.tenant!.role;
    if (
      actorRole !== 'platform_super_admin' &&
      actorRole !== 'organization_admin' &&
      actorRole !== 'academic_supervisor'
    ) {
      return res.status(403).json({
        error: 'منح الصلاحيات الإضافية متاح فقط لمدير المنصة ومدير المدرسة والمشرف الأكاديمي.',
      });
    }

    const parsed = updateMemberDelegationsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات الصلاحيات الإضافية غير صالحة.' });
    }

    try {
      const updated = await updateOrganizationMemberDelegations({
        organizationId: req.tenant!.organizationId,
        memberId,
        requestedPermissions: parsed.data.delegatedPermissions,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });
      return res.json({ delegation: updated });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('MEMBER_NOT_FOUND:')) {
        return res.status(404).json({ error: error.message.replace('MEMBER_NOT_FOUND:', '') });
      }
      if (error instanceof Error && error.message.startsWith('DELEGATION_FORBIDDEN:')) {
        return res.status(403).json({ error: error.message.replace('DELEGATION_FORBIDDEN:', '') });
      }
      const message = error instanceof Error ? error.message : 'تعذّر تحديث الصلاحيات الإضافية.';
      return res.status(500).json({ error: message });
    }
  }
);

// 6. Classrooms & Enrollments (Strict Tenant & Teacher-Scope Isolation)
apiRouter.get(
  '/organizations/:orgId/classrooms',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    const delegated = req.tenant!.delegatedPermissions;
    const canViewAll = hasEffectivePermission(role, 'academic:view_all_classrooms', delegated);
    const canViewOwn = hasEffectivePermission(role, 'teacher:view_own_classrooms', delegated);

    if (!canViewAll && !canViewOwn) {
      return res.status(403).json({ error: 'لا تملك صلاحية استعراض فصول المؤسسة.' });
    }

    try {
      const classrooms = await listClassroomsForOrg({
        organizationId: req.tenant!.organizationId,
        onlyForTeacherUserId: canViewAll ? undefined : req.authUser!.id,
      });
      return res.json({ classrooms });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل الفصول.';
      return res.status(500).json({ error: message });
    }
  }
);

apiRouter.post(
  '/organizations/:orgId/classrooms',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_classrooms'),
  async (req: AuthRequest, res) => {
    const parsed = createClassroomSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الفصل غير صالحة.',
      });
    }

    try {
      const classroom = await createClassroomForOrg({
        organizationId: req.tenant!.organizationId,
        ...parsed.data,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ classroom });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء الفصل.';
      return res.status(400).json({ error: message });
    }
  }
);

apiRouter.post(
  '/organizations/:orgId/classrooms/:classroomId/enroll',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  requirePermission('org:manage_classrooms'),
  async (req: AuthRequest, res) => {
    const classroomId = Number(req.params.classroomId);
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }

    const parsed = enrollStudentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
    }

    try {
      const enrollment = await enrollStudentInClassroom({
        organizationId: req.tenant!.organizationId,
        classroomId,
        studentId: parsed.data.studentId,
        actorUserId: req.authUser!.id,
        actorRole: req.tenant!.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ enrollment });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تسكين الطالب في الفصل.';
      return res.status(400).json({ error: message });
    }
  }
);

// 7. Audit Logs (Tenant-scoped)
apiRouter.get(
  '/organizations/:orgId/audit-logs',
  requireAuth,
  requireTenantAccess,
  requirePermission('org:view_audit_logs'),
  async (req: AuthRequest, res) => {
    try {
      const logs = await listAuditLogsForOrg(req.tenant!.organizationId, 30);
      return res.json({ logs });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل سجل الأحداث.';
      return res.status(500).json({ error: message });
    }
  }
);

// 8. First-Time Interactive Onboarding Guide Progress (Persisted in PostgreSQL)
async function resolveAuthorizedOnboardingScope(
  req: AuthRequest,
  organizationId: number | null,
  requestedRole: UserRole
): Promise<{ ok: boolean; error?: string }> {
  const user = req.authUser!;
  if (user.platformRole === 'platform_super_admin') {
    return { ok: true };
  }

  if (requestedRole === 'platform_super_admin') {
    return { ok: false, error: 'دور غير مصرح به لهذا الحساب.' };
  }

  if (organizationId === null) {
    return { ok: false, error: 'يلزم تحديد مؤسسة صالحة لهذا الدور.' };
  }

  const membership = await getUserOrgMembership(user.id, organizationId);
  if (!membership || membership.role !== requestedRole) {
    return { ok: false, error: 'الدور المطلوب لا يطابق صلاحيتك في هذه المؤسسة.' };
  }

  return { ok: true };
}

apiRouter.get('/onboarding', requireAuth, async (req: AuthRequest, res) => {
  const rawRole = String(req.query.role ?? '');
  if (!isValidUserRole(rawRole)) {
    return res.status(400).json({ error: 'الدور المحدد غير صالح.' });
  }

  const rawOrgId = req.query.organizationId;
  const organizationId =
    rawOrgId && rawOrgId !== 'null' && rawOrgId !== '' ? Number(rawOrgId) : null;

  if (organizationId !== null && (!Number.isInteger(organizationId) || organizationId <= 0)) {
    return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
  }

  try {
    const authz = await resolveAuthorizedOnboardingScope(req, organizationId, rawRole);
    if (!authz.ok) {
      return res.status(403).json({ error: authz.error });
    }

    const progress = await getOnboardingProgress({
      userId: req.authUser!.id,
      organizationId,
      userRole: rawRole,
    });
    return res.json({ progress });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل حالة الدليل التفاعلي.';
    return res.status(500).json({ error: message });
  }
});

apiRouter.put('/onboarding', mutationLimiter, requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateOnboardingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات تحديث الدليل غير صالحة.' });
  }

  const organizationId = parsed.data.organizationId ?? null;
  const role = parsed.data.role as UserRole;

  try {
    const authz = await resolveAuthorizedOnboardingScope(req, organizationId, role);
    if (!authz.ok) {
      return res.status(403).json({ error: authz.error });
    }

    const progress = await updateOnboardingProgress({
      userId: req.authUser!.id,
      organizationId,
      userRole: role,
      lastStep: parsed.data.lastStep,
      completed: parsed.data.completed,
      skipped: parsed.data.skipped,
      reset: parsed.data.reset,
    });

    if (parsed.data.completed || parsed.data.skipped || parsed.data.reset) {
      void recordAuditLog({
        organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        action: parsed.data.reset
          ? 'onboarding.restarted'
          : parsed.data.completed
          ? 'onboarding.completed'
          : 'onboarding.skipped',
        resourceType: 'user_onboarding_progress',
        resourceId: String(req.authUser!.id),
        metadataJson: { role, lastStep: progress.onboardingLastStep },
        ipAddress: extractClientIp(req),
      });
    }

    return res.json({ progress });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر حفظ حالة الدليل التفاعلي.';
    return res.status(500).json({ error: message });
  }
});

export { apiRouter };
