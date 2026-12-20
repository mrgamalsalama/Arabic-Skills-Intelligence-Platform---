import { Router } from 'express';
import { z } from 'zod';
import { extractClientIp, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  generateAiQuestionDraft,
  generateStudentAiGuidance,
  generateTeacherClassroomAiSummary,
  listAiFeedbackHistory,
  rateAiFeedbackItem,
} from '../repositories/aiTutorRepository.ts';
import {
  getUserOrgMembership,
  listUserMemberships,
} from '../repositories/organizationsRepository.ts';
import {
  AI_DRAFT_QUESTION_TYPES,
  AI_FEEDBACK_TYPES,
  mapGeminiErrorToArabic,
  type AiDraftQuestionType,
  type AiFeedbackType,
} from '../shared/aiTutor.ts';
import { hasEffectivePermission, type UserRole } from '../shared/rbac.ts';

const aiRouter = Router();

// Dedicated stricter rate limit for AI generation routes
const aiGenerationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });

const studentExplainSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  skillId: z.number().int().positive(),
  questionId: z.number().int().positive().nullable().optional(),
  sessionType: z.enum(['practice', 'remediation', 'verification', 'enrichment']).nullable().optional(),
  feedbackType: z.enum(['hint', 'explanation', 'rule_simplification']),
  errorType: z.string().trim().max(60).nullable().optional(),
  studentQuestion: z.string().trim().max(400).nullable().optional(),
});

const teacherSummarySchema = z.object({
  organizationId: z.number().int().positive(),
  classroomId: z.number().int().positive(),
});

const generateDraftSchema = z
  .object({
    skillId: z.number().int().positive().optional().nullable(),
    unitId: z.number().int().positive().optional().nullable(),
    questionType: z.enum(AI_DRAFT_QUESTION_TYPES as unknown as [string, ...string[]]),
    difficultyLevel: z.number().int().min(1).max(5),
    gradeBand: z.enum(['1-3', '4-6', '7-9', '10-12']),
    count: z.number().int().min(1).max(3).default(1),
    topicHint: z.string().trim().max(300).optional().nullable(),
  })
  .refine((data) => Boolean(data.skillId) || Boolean(data.unitId), {
    message: 'يرجى تحديد مهارة أو وحدة دراسية لتوليد الأسئلة.',
  });

const rateFeedbackSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  qualityRating: z.number().int().min(1).max(5),
  reportedIssue: z.string().trim().max(500).nullable().optional(),
});

async function resolveActorRoleInOrg(
  req: AuthRequest,
  organizationId: number | null
): Promise<
  | { ok: true; role: UserRole; delegatedPermissions: string[] }
  | { ok: false; status: number; error: string }
> {
  const user = req.authUser!;
  if (user.platformRole === 'platform_super_admin') {
    return { ok: true, role: 'platform_super_admin', delegatedPermissions: [] };
  }

  if (organizationId === null) {
    return { ok: false, status: 400, error: 'يلزم تحديد المؤسسة لاستخدام المرشد الذكي.' };
  }

  const membership = await getUserOrgMembership(user.id, organizationId);
  if (!membership || membership.status !== 'active') {
    return { ok: false, status: 403, error: 'ليست لديك عضوية نشطة ضمن هذه المؤسسة.' };
  }

  const rawDelegated = Array.isArray(membership.delegatedPermissionsJson)
    ? (membership.delegatedPermissionsJson as string[])
    : [];

  return {
    ok: true,
    role: membership.role as UserRole,
    delegatedPermissions: rawDelegated,
  };
}

// 1. Student Rule Simplification / Error Explanation / Guided Hint
aiRouter.post('/student/explain', aiGenerationLimiter, requireAuth, async (req: AuthRequest, res) => {
  const parsed = studentExplainSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات طلب المرشد الذكي غير صالحة.',
    });
  }

  const orgId = parsed.data.organizationId ?? null;
  const authz = await resolveActorRoleInOrg(req, orgId);
  if (!authz.ok) {
    return res.status(authz.status).json({ error: authz.error });
  }

  if (authz.role === 'parent') {
    return res.status(403).json({
      error: 'المرشد الذكي التفاعلي مخصص للطلاب والمعلمين والمشرفين ضمن مساحات التدريب.',
    });
  }

  try {
    const result = await generateStudentAiGuidance({
      organizationId: orgId,
      actorUserId: req.authUser!.id,
      actorRole: authz.role,
      skillId: parsed.data.skillId,
      questionId: parsed.data.questionId ?? null,
      sessionType: parsed.data.sessionType ?? null,
      feedbackType: parsed.data.feedbackType,
      errorType: parsed.data.errorType ?? null,
      studentQuestion: parsed.data.studentQuestion ?? null,
      ipAddress: extractClientIp(req),
    });
    return res.status(201).json(result);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('اختبار التحقق المستقل')) {
      return res.status(403).json({ error: msg });
    }
    if (msg.includes('المهارة المطلوبة غير موجودة')) {
      return res.status(404).json({ error: msg });
    }
    console.error('AI student explain error:', error);
    const mapped = mapGeminiErrorToArabic(error);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// 2. Teacher Classroom Diagnostic Summary
aiRouter.post(
  '/teacher/classroom-summary',
  aiGenerationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = teacherSummarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات طلب ملخص الفصل غير صالحة.',
      });
    }

    const authz = await resolveActorRoleInOrg(req, parsed.data.organizationId);
    if (!authz.ok) {
      return res.status(authz.status).json({ error: authz.error });
    }

    const canSummarize =
      hasEffectivePermission(authz.role, 'teacher:view_own_classrooms', authz.delegatedPermissions) ||
      hasEffectivePermission(authz.role, 'academic:view_all_classrooms', authz.delegatedPermissions);

    if (!canSummarize) {
      return res.status(403).json({ error: 'لا تملك صلاحية إنشاء ملخص ذكي لبيانات الفصول.' });
    }

    try {
      const result = await generateTeacherClassroomAiSummary({
        organizationId: parsed.data.organizationId,
        actorUserId: req.authUser!.id,
        actorRole: authz.role,
        classroomId: parsed.data.classroomId,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.includes('غير موجود أو لا يقع')) {
        return res.status(403).json({ error: msg });
      }
      console.error('AI teacher classroom summary error:', error);
      const mapped = mapGeminiErrorToArabic(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

// 3. AI Question Draft Generator (Mandatory Human Review Gate -> pending_review + draft)
aiRouter.post(
  '/questions/generate-draft',
  aiGenerationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = generateDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات توليد مسودة السؤال غير صالحة.',
      });
    }

    const user = req.authUser!;
    let effectiveRole: UserRole | null =
      user.platformRole === 'platform_super_admin' ? 'platform_super_admin' : null;
    let effectiveDelegated: string[] = [];

    if (!effectiveRole) {
      const rawOrgId = req.body?.organizationId ? Number(req.body.organizationId) : null;
      if (rawOrgId && Number.isInteger(rawOrgId) && rawOrgId > 0) {
        const membership = await getUserOrgMembership(user.id, rawOrgId);
        if (membership && membership.status === 'active') {
          effectiveRole = membership.role as UserRole;
          effectiveDelegated = Array.isArray(membership.delegatedPermissionsJson)
            ? (membership.delegatedPermissionsJson as string[])
            : [];
        }
      } else {
        const allMemberships = (await listUserMemberships(user.id)).filter(
          (m) => m.status === 'active'
        );
        const prioritized =
          allMemberships.find(
            (m) =>
              m.role === 'academic_supervisor' ||
              (m.delegatedPermissions ?? []).includes('academic:review_content')
          ) ?? allMemberships.find((m) => m.role === 'teacher');
        if (prioritized) {
          effectiveRole = prioritized.role as UserRole;
          effectiveDelegated = prioritized.delegatedPermissions ?? [];
        }
      }
    }

    const canAuthorAiDraft =
      effectiveRole !== null &&
      (effectiveRole === 'teacher' ||
        effectiveRole === 'academic_supervisor' ||
        hasEffectivePermission(effectiveRole, 'platform:manage_central_content', effectiveDelegated) ||
        hasEffectivePermission(effectiveRole, 'academic:review_content', effectiveDelegated));

    if (!canAuthorAiDraft || !effectiveRole) {
      return res.status(403).json({
        error:
          'توليد مسودات الأسئلة بالذكاء الاصطناعي متاح للمعلمين والمشرفين الأكاديميين ومدير المنصة فقط.',
      });
    }

    try {
      const result = await generateAiQuestionDraft({
        skillId: parsed.data.skillId ?? null,
        unitId: parsed.data.unitId ?? null,
        questionType: parsed.data.questionType as AiDraftQuestionType,
        difficultyLevel: parsed.data.difficultyLevel,
        gradeBand: parsed.data.gradeBand,
        count: parsed.data.count,
        topicHint: parsed.data.topicHint ?? null,
        actorUserId: user.id,
        actorRole: effectiveRole,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.includes('غير موجودة') || msg.includes('لا تحتوي على مهارات')) {
        return res.status(404).json({ error: msg });
      }
      console.error('AI question draft generation error:', error);
      const mapped = mapGeminiErrorToArabic(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

// 4. List AI Feedback History & Quality Metrics
aiRouter.get('/feedback', requireAuth, async (req: AuthRequest, res) => {
  const rawOrgId = req.query.organizationId;
  const orgId =
    rawOrgId && rawOrgId !== 'null' && rawOrgId !== '' ? Number(rawOrgId) : null;

  if (orgId !== null && (!Number.isInteger(orgId) || orgId <= 0)) {
    return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
  }

  const rawType = typeof req.query.feedbackType === 'string' ? req.query.feedbackType : 'all';
  const feedbackType: AiFeedbackType | 'all' =
    rawType === 'all' || (AI_FEEDBACK_TYPES as readonly string[]).includes(rawType)
      ? (rawType as AiFeedbackType | 'all')
      : 'all';

  const authz = await resolveActorRoleInOrg(req, orgId);
  if (!authz.ok) {
    return res.status(authz.status).json({ error: authz.error });
  }

  try {
    const result = await listAiFeedbackHistory({
      organizationId: orgId,
      actorUserId: req.authUser!.id,
      actorRole: authz.role,
      feedbackType,
    });
    return res.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل سجل المرشد الذكي.';
    return res.status(500).json({ error: message });
  }
});

// 5. Rate AI Feedback & Report Pedagogical Issue
aiRouter.patch('/feedback/:feedbackId/rate', requireAuth, async (req: AuthRequest, res) => {
  const feedbackId = Number(req.params.feedbackId);
  if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
    return res.status(400).json({ error: 'معرّف سجل الاستجابة غير صالح.' });
  }

  const parsed = rateFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات التقييم غير صالحة.',
    });
  }

  const orgId = parsed.data.organizationId ?? null;
  const authz = await resolveActorRoleInOrg(req, orgId);
  if (!authz.ok) {
    return res.status(authz.status).json({ error: authz.error });
  }

  try {
    const feedback = await rateAiFeedbackItem({
      feedbackId,
      organizationId: orgId,
      actorUserId: req.authUser!.id,
      actorRole: authz.role,
      qualityRating: parsed.data.qualityRating,
      reportedIssue: parsed.data.reportedIssue ?? null,
    });
    return res.json({ feedback });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر حفظ التقييم.';
    const status = message.includes('غير موجود') ? 404 : message.includes('صلاحية') ? 403 : 500;
    return res.status(status).json({ error: message });
  }
});

export { aiRouter };
