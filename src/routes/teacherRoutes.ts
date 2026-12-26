import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  createManualRemediationPlan,
  createSkillAssignment,
  getAssignmentDetailWithSubmissions,
  getTeacherDashboard,
  getTeacherStudentDetail,
  listAssignmentsForOrg,
  listRemediationPlansForOrg,
  markSubmissionReviewed,
  updateRemediationPlanStatus,
  updateSkillAssignment,
} from '../repositories/teacherRepository.ts';
import { ERROR_TYPES } from '../shared/questions.ts';
import {
  ALLOWED_REMEDIATION_PLAN_TYPES,
  DomainValidationError,
} from '../shared/remediationValidation.ts';
import { hasEffectivePermission, type Permission, type UserRole } from '../shared/rbac.ts';

const teacherRouter = Router({ mergeParams: true });
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });

function canViewTeacherWorkspace(role: UserRole, delegated?: readonly Permission[]): boolean {
  return (
    hasEffectivePermission(role, 'teacher:view_own_classrooms', delegated) ||
    hasEffectivePermission(role, 'academic:view_all_classrooms', delegated)
  );
}

function canMutateAssignments(role: UserRole, delegated?: readonly Permission[]): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'teacher' ||
    hasEffectivePermission(role, 'teacher:manage_assignments', delegated)
  );
}

function canManageRemediation(role: UserRole): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'academic_supervisor' ||
    role === 'teacher'
  );
}

const createAssignmentSchema = z.object({
  classroomId: z.number().int().positive('يرجى اختيار الفصل الدراسي.'),
  skillId: z.number().int().positive('يرجى اختيار المهارة المستهدفة.'),
  title: z.string().trim().min(3, 'عنوان الواجب يجب أن يكون 3 أحرف على الأقل.').max(140),
  instructions: z.string().trim().max(1000).optional().nullable(),
  targetMasteryScore: z.number().int().min(50).max(100).default(85),
  dueAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional().nullable(),
  status: z.enum(['draft', 'active']).default('active'),
});

const updateAssignmentSchema = z.object({
  title: z.string().trim().min(3).max(140).optional(),
  instructions: z.string().trim().max(1000).optional().nullable(),
  targetMasteryScore: z.number().int().min(50).max(100).optional(),
  dueAt: z.string().optional().nullable(),
  status: z.enum(['draft', 'active', 'closed']).optional(),
});

const createRemediationSchema = z.object({
  studentId: z.number().int().positive('يرجى اختيار الطالب.'),
  skillId: z.number().int().positive('يرجى اختيار المهارة.'),
  planType: z.enum(ALLOWED_REMEDIATION_PLAN_TYPES).default('remediation'),
  prerequisiteSkillId: z.number().int().positive().optional().nullable(),
  triggerErrorType: z.enum(ERROR_TYPES as [string, ...string[]]),
  interventionNotes: z.string().trim().max(1000).optional().nullable(),
});

const updateRemediationSchema = z.object({
  status: z.enum(['active', 'in_progress', 'completed', 'dismissed']).optional(),
  interventionNotes: z.string().trim().max(1000).optional().nullable(),
  closureReason: z.string().trim().max(500).optional().nullable(),
});

function parseOptionalDate(raw: string | null | undefined): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new Error('صيغة تاريخ الاستحقاق غير صالحة.');
  }
  return d;
}

// 1. GET /api/organizations/:orgId/teacher/dashboard?classroomId=...
teacherRouter.get(
  '/teacher/dashboard',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canViewTeacherWorkspace(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لوحة متابعة المعلم والفصول مخصصة للمعلمين والإشراف فقط.' });
    }

    const rawClassroomId = req.query.classroomId ? Number(req.query.classroomId) : null;
    if (rawClassroomId !== null && (!Number.isInteger(rawClassroomId) || rawClassroomId <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }

    try {
      const dashboard = await getTeacherDashboard({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        classroomId: rawClassroomId,
      });
      return res.json({ dashboard });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل لوحة المعلم.';
      const status = message.includes('غير مصرح') || message.includes('المصرح') ? 403 : 500;
      return res.status(status).json({ error: message });
    }
  }
);

// 2. GET /api/organizations/:orgId/teacher/classrooms/:classroomId/students/:studentId
teacherRouter.get(
  '/teacher/classrooms/:classroomId/students/:studentId',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canViewTeacherWorkspace(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'غير مصرح لك بعرض ملف الطالب التشخيصي.' });
    }

    const classroomId = Number(req.params.classroomId);
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(classroomId) || classroomId <= 0 || !Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ error: 'معرّف الفصل أو الطالب غير صالح.' });
    }

    try {
      const detail = await getTeacherStudentDetail({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        classroomId,
        studentId,
      });
      return res.json({ detail });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل ملف الطالب.';
      const status = message.includes('غير مصرح') ? 403 : message.includes('غير موجود') || message.includes('غير مسجل') ? 404 : 500;
      return res.status(status).json({ error: message });
    }
  }
);

// 3. GET /api/organizations/:orgId/assignments
teacherRouter.get(
  '/assignments',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canViewTeacherWorkspace(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'لا تملك صلاحية استعراض إدارة الواجبات.' });
    }

    const rawClassroomId = req.query.classroomId ? Number(req.query.classroomId) : undefined;
    if (rawClassroomId !== undefined && (!Number.isInteger(rawClassroomId) || rawClassroomId <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    try {
      const list = await listAssignmentsForOrg({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        classroomId: rawClassroomId,
        status,
      });
      return res.json({ assignments: list });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل الواجبات.';
      return res.status(message.includes('غير مصرح') ? 403 : 500).json({ error: message });
    }
  }
);

// 4. POST /api/organizations/:orgId/assignments
teacherRouter.post(
  '/assignments',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canMutateAssignments(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'إنشاء الواجبات المهارية مخصص للمعلمين وإدارة المدرسة.' });
    }

    const parsed = createAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الواجب غير مكتملة أو غير صالحة.',
      });
    }

    try {
      const dueDate = parseOptionalDate(parsed.data.dueAt);
      const created = await createSkillAssignment({
        organizationId: req.tenant!.organizationId,
        classroomId: parsed.data.classroomId,
        skillId: parsed.data.skillId,
        title: parsed.data.title,
        instructions: parsed.data.instructions,
        targetMasteryScore: parsed.data.targetMasteryScore,
        dueAt: dueDate ?? null,
        status: parsed.data.status,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ assignment: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء الواجب المهاري.';
      return res.status(message.includes('غير مصرح') ? 403 : 400).json({ error: message });
    }
  }
);

// 5. PATCH /api/organizations/:orgId/assignments/:assignmentId
teacherRouter.patch(
  '/assignments/:assignmentId',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canMutateAssignments(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'تعديل الواجبات مخصص للمعلمين وإدارة المدرسة.' });
    }

    const assignmentId = Number(req.params.assignmentId);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return res.status(400).json({ error: 'معرّف الواجب غير صالح.' });
    }

    const parsed = updateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات تحديث الواجب غير صالحة.' });
    }

    try {
      const dueDate = parseOptionalDate(parsed.data.dueAt);
      const updated = await updateSkillAssignment({
        organizationId: req.tenant!.organizationId,
        assignmentId,
        title: parsed.data.title,
        instructions: parsed.data.instructions,
        targetMasteryScore: parsed.data.targetMasteryScore,
        dueAt: dueDate,
        status: parsed.data.status,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ assignment: updated });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحديث الواجب.';
      return res.status(message.includes('غير مصرح') ? 403 : 400).json({ error: message });
    }
  }
);

// 6. GET /api/organizations/:orgId/assignments/:assignmentId/submissions
teacherRouter.get(
  '/assignments/:assignmentId/submissions',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canViewTeacherWorkspace(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'غير مصرح لك بعرض تسليمات الواجب.' });
    }

    const assignmentId = Number(req.params.assignmentId);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return res.status(400).json({ error: 'معرّف الواجب غير صالح.' });
    }

    try {
      const detail = await getAssignmentDetailWithSubmissions({
        organizationId: req.tenant!.organizationId,
        assignmentId,
        actorUserId: req.authUser!.id,
        actorRole: role,
      });
      return res.json(detail);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل تسليمات الواجب.';
      return res.status(message.includes('غير مصرح') ? 403 : 404).json({ error: message });
    }
  }
);

// 7. PATCH /api/organizations/:orgId/assignments/:assignmentId/submissions/:submissionId
teacherRouter.patch(
  '/assignments/:assignmentId/submissions/:submissionId',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canMutateAssignments(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'اعتماد مراجعة التسليم مخصص للمعلمين وإدارة المدرسة.' });
    }

    const assignmentId = Number(req.params.assignmentId);
    const submissionId = Number(req.params.submissionId);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0 || !Number.isInteger(submissionId) || submissionId <= 0) {
      return res.status(400).json({ error: 'معرّف الواجب أو التسليم غير صالح.' });
    }

    try {
      await markSubmissionReviewed({
        organizationId: req.tenant!.organizationId,
        assignmentId,
        submissionId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ reviewed: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر اعتماد مراجعة التسليم.';
      return res.status(message.includes('غير مصرح') ? 403 : 400).json({ error: message });
    }
  }
);

// 8. GET /api/organizations/:orgId/remediation
teacherRouter.get(
  '/remediation',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canViewTeacherWorkspace(role, req.tenant!.delegatedPermissions)) {
      return res.status(403).json({ error: 'غير مصرح لك بعرض الخطط العلاجية للفصول.' });
    }

    const rawClassroomId = req.query.classroomId ? Number(req.query.classroomId) : undefined;
    if (rawClassroomId !== undefined && (!Number.isInteger(rawClassroomId) || rawClassroomId <= 0)) {
      return res.status(400).json({ error: 'معرّف الفصل غير صالح.' });
    }
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    try {
      const plans = await listRemediationPlansForOrg({
        organizationId: req.tenant!.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: role,
        classroomId: rawClassroomId,
        status,
      });
      return res.json({ plans });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل الخطط العلاجية.';
      return res.status(message.includes('غير مصرح') ? 403 : 500).json({ error: message });
    }
  }
);

// 9. POST /api/organizations/:orgId/remediation
teacherRouter.post(
  '/remediation',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canManageRemediation(role)) {
      return res.status(403).json({ error: 'إنشاء الخطط العلاجية مخصص للمعلمين والمشرفين.' });
    }

    const parsed = createRemediationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الخطة العلاجية غير صالحة.',
      });
    }

    try {
      const plan = await createManualRemediationPlan({
        organizationId: req.tenant!.organizationId,
        studentId: parsed.data.studentId,
        skillId: parsed.data.skillId,
        planType: parsed.data.planType,
        prerequisiteSkillId: parsed.data.prerequisiteSkillId ?? null,
        triggerErrorType: parsed.data.triggerErrorType,
        interventionNotes: parsed.data.interventionNotes ?? null,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ plan });
    } catch (error: unknown) {
      if (error instanceof DomainValidationError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء الخطة العلاجية.';
      return res.status(message.includes('غير مصرح') || message.includes('لا ينتمي') ? 403 : 400).json({
        error: message,
      });
    }
  }
);

// 10. PATCH /api/organizations/:orgId/remediation/:planId
teacherRouter.patch(
  '/remediation/:planId',
  mutationLimiter,
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    if (!canManageRemediation(role)) {
      return res.status(403).json({ error: 'تحديث الخطط العلاجية مخصص للمعلمين والمشرفين.' });
    }

    const planId = Number(req.params.planId);
    if (!Number.isInteger(planId) || planId <= 0) {
      return res.status(400).json({ error: 'معرّف الخطة العلاجية غير صالح.' });
    }

    const parsed = updateRemediationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات تحديث الخطة العلاجية غير صالحة.',
      });
    }

    try {
      const plan = await updateRemediationPlanStatus({
        organizationId: req.tenant!.organizationId,
        planId,
        status: parsed.data.status,
        interventionNotes: parsed.data.interventionNotes,
        closureReason: parsed.data.closureReason,
        actorUserId: req.authUser!.id,
        actorRole: role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ plan });
    } catch (error: unknown) {
      if (error instanceof DomainValidationError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const message = error instanceof Error ? error.message : 'تعذّر تحديث الخطة العلاجية.';
      return res.status(message.includes('غير مصرح') ? 403 : 400).json({ error: message });
    }
  }
);

export { teacherRouter };
