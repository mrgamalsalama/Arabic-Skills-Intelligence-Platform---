import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAdminElevationIfSuperAdmin,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  listAllOrganizations,
  listUserMemberships,
} from '../repositories/organizationsRepository.ts';
import {
  approveAndPublishSkillUnit,
  createSkillUnitWithMicroSkills,
  listSkillUnitsWithProgress,
} from '../repositories/skillUnitsRepository.ts';
import {
  canAccessOrganization,
  hasEffectivePermission,
  type UserRole,
} from '../shared/rbac.ts';

const unitsRouter = Router();
const unitMutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });

const createUnitSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  subjectCode: z.string().trim().min(2).max(10).default('GR'),
  unitCode: z
    .string()
    .trim()
    .min(3, 'رمز الوحدة يجب أن يكون ٣ أحرف على الأقل.')
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'رمز الوحدة يقبل حروفًا إنجليزية وأرقامًا وشرطة فقط.'),
  title: z.string().trim().min(3, 'عنوان الوحدة مطلوب.').max(120),
  subtitle: z.string().trim().min(3, 'الوصف المختصر مطلوب.').max(180),
  description: z.string().trim().min(5, 'وصف الوحدة مطلوب.').max(500),
  trackType: z
    .enum(['micro_skills', 'linguistic_foundations', 'graded_grammar'])
    .default('graded_grammar'),
  grammarTier: z.enum(['foundational', 'intermediate', 'advanced']).nullable().optional(),
  minGrade: z.number().int().min(1).max(12).default(4),
  maxGrade: z.number().int().min(1).max(12).default(9),
  microSkills: z
    .array(
      z.object({
        microSkillTag: z.string().trim().min(1).max(16),
        title: z.string().trim().min(2).max(120),
        description: z.string().trim().min(4).max(260),
        isUnitMasteryExam: z.boolean().optional(),
      })
    )
    .min(2, 'يجب إضافة مهارتين مصغّرتين على الأقل داخل الوحدة.')
    .max(16, 'الحد الأقصى هو ١٦ مهارة مصغّرة داخل الوحدة الواحدة.'),
});

async function resolveActorUnitRole(
  req: AuthRequest,
  requestedOrgId?: number
): Promise<{ role: UserRole; delegatedPermissions: string[] }> {
  const user = req.authUser!;
  if (user.platformRole === 'platform_super_admin') {
    return { role: 'platform_super_admin', delegatedPermissions: [] };
  }

  const memberships = await listUserMemberships(user.id);
  const activeMemberships = memberships.filter((m) => m.status === 'active');

  if (requestedOrgId) {
    const matched = activeMemberships.find((m) => m.organizationId === requestedOrgId);
    if (matched) {
      return {
        role: matched.role,
        delegatedPermissions: matched.delegatedPermissions ?? [],
      };
    }
  }

  // Fallback to highest academic privilege among active memberships
  const supervisor = activeMemberships.find((m) => m.role === 'academic_supervisor');
  if (supervisor) {
    return {
      role: 'academic_supervisor',
      delegatedPermissions: supervisor.delegatedPermissions ?? [],
    };
  }
  const teacher = activeMemberships.find((m) => m.role === 'teacher');
  if (teacher) {
    return {
      role: 'teacher',
      delegatedPermissions: teacher.delegatedPermissions ?? [],
    };
  }
  const first = activeMemberships[0];
  return {
    role: first?.role ?? 'student',
    delegatedPermissions: first?.delegatedPermissions ?? [],
  };
}

// GET /api/units?organizationId=&subjectCode=&trackType=&includeDrafts=
unitsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const isSuperAdmin = user.platformRole === 'platform_super_admin';
    const rawOrgId = req.query.organizationId ? Number(req.query.organizationId) : null;
    if (rawOrgId !== null && (!Number.isInteger(rawOrgId) || rawOrgId <= 0)) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    const memberships = await listUserMemberships(user.id);
    let organizationId: number | null = rawOrgId;

    if (organizationId !== null) {
      const allowed = canAccessOrganization({
        platformRole: user.platformRole,
        memberships,
        targetOrganizationId: organizationId,
      });
      if (!allowed) {
        return res.status(403).json({ error: 'لا تملك صلاحية عرض تقدم هذه المؤسسة.' });
      }
    } else if (memberships.length > 0) {
      organizationId = memberships[0].organizationId;
    } else if (isSuperAdmin) {
      const orgs = await listAllOrganizations();
      organizationId = orgs[0]?.id ?? null;
    }

    const actor = await resolveActorUnitRole(req, organizationId ?? undefined);
    const wantsDrafts = String(req.query.includeDrafts ?? '') === 'true';
    const canSeeDrafts =
      hasEffectivePermission(actor.role, 'academic:publish_units', actor.delegatedPermissions) ||
      hasEffectivePermission(actor.role, 'teacher:propose_units', actor.delegatedPermissions);

    const subjectCode =
      typeof req.query.subjectCode === 'string' ? req.query.subjectCode : undefined;
    const trackType =
      typeof req.query.trackType === 'string' ? req.query.trackType : undefined;

    const units = await listSkillUnitsWithProgress({
      organizationId,
      actorUserId: user.id,
      actorRole: actor.role,
      subjectCode,
      trackType,
      includeDrafts: wantsDrafts && canSeeDrafts,
    });

    return res.json({ units });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل الوحدات المهارية.';
    return res.status(500).json({ error: message });
  }
});

// POST /api/units (Platform Super Admin, Academic Supervisor -> published; Teacher -> draft unless delegated academic:publish_units)
unitsRouter.post(
  '/',
  unitMutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  async (req: AuthRequest, res) => {
    const parsed = createUnitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات الوحدة المهارية غير مكتملة.',
      });
    }

    if (parsed.data.minGrade > parsed.data.maxGrade) {
      return res.status(400).json({ error: 'الصف الأدنى يجب أن يكون أقل من أو يساوي الصف الأعلى.' });
    }

    try {
      const actor = await resolveActorUnitRole(req, parsed.data.organizationId);
      const canPublishDirect = hasEffectivePermission(
        actor.role,
        'academic:publish_units',
        actor.delegatedPermissions
      );
      const canProposeDraft = hasEffectivePermission(
        actor.role,
        'teacher:propose_units',
        actor.delegatedPermissions
      );

      if (!canPublishDirect && !canProposeDraft) {
        return res.status(403).json({
          error: 'إنشاء الوحدات المهارية مخصّص للمعلم والمشرف الأكاديمي ومدير المنصة فقط.',
        });
      }

      const created = await createSkillUnitWithMicroSkills({
        subjectCode: parsed.data.subjectCode,
        unitCode: parsed.data.unitCode,
        title: parsed.data.title,
        subtitle: parsed.data.subtitle,
        description: parsed.data.description,
        trackType: parsed.data.trackType,
        grammarTier: parsed.data.grammarTier,
        minGrade: parsed.data.minGrade,
        maxGrade: parsed.data.maxGrade,
        microSkills: parsed.data.microSkills,
        publishStatus: canPublishDirect ? 'published' : 'draft',
        actorUserId: req.authUser!.id,
        actorRole: actor.role,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ unit: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إنشاء الوحدة المهارية.';
      return res.status(400).json({ error: message });
    }
  }
);

// PATCH /api/units/:unitId/publish (Approve & publish a teacher-proposed draft unit)
unitsRouter.patch(
  '/:unitId/publish',
  unitMutationLimiter,
  requireAuth,
  requireAdminElevationIfSuperAdmin,
  async (req: AuthRequest, res) => {
    const unitId = Number(req.params.unitId);
    if (!Number.isInteger(unitId) || unitId <= 0) {
      return res.status(400).json({ error: 'معرّف الوحدة غير صالح.' });
    }

    const rawOrgId = req.body?.organizationId ? Number(req.body.organizationId) : undefined;
    try {
      const actor = await resolveActorUnitRole(req, rawOrgId);
      const canPublish = hasEffectivePermission(
        actor.role,
        'academic:publish_units',
        actor.delegatedPermissions
      );

      if (!canPublish) {
        return res.status(403).json({
          error: 'اعتماد ونشر الوحدات المهارية مخصّص للمشرف الأكاديمي ومدير المنصة.',
        });
      }

      const published = await approveAndPublishSkillUnit({
        unitId,
        actorUserId: req.authUser!.id,
        actorRole: actor.role,
        ipAddress: extractClientIp(req),
      });
      return res.json({ unit: published });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر اعتماد ونشر الوحدة.';
      return res.status(400).json({ error: message });
    }
  }
);

export { unitsRouter };
