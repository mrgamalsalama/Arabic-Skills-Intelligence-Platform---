import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireTenantAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  getSchoolDiagnosticReadinessSummary,
  getSentenceLabOverview,
  getStudentLatestDiagnostics,
  issueUnitMasteryCertificateIfEligible,
  listStudentCertificatesAndUnits,
  listStudentSpacedReviews,
  startDiagnosticPlacement,
  startQuickSpacedReviewQuiz,
  submitDiagnosticPlacement,
  submitSentenceLabAttempt,
  submitSpacedReviewQuiz,
  verifyCertificateByCode,
} from '../repositories/competitiveRepository.ts';
import {
  listAllOrganizations,
  listUserMemberships,
} from '../repositories/organizationsRepository.ts';
import { ensureStudentProfileForOrg } from '../repositories/practiceRepository.ts';
import { canAccessOrganization, hasEffectivePermission } from '../shared/rbac.ts';

const competitiveRouter = Router();
const suiteLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 90 });

async function resolveStudentSuiteContext(
  req: AuthRequest,
  requestedOrgId?: number
): Promise<
  | { ok: true; organizationId: number; studentId: number; actorRole: string }
  | { ok: false; status: number; error: string }
> {
  const user = req.authUser!;
  const isSuperAdmin = user.platformRole === 'platform_super_admin';
  const memberships = await listUserMemberships(user.id);

  let organizationId = requestedOrgId;
  if (!organizationId) {
    if (memberships.length > 0) {
      organizationId = memberships[0].organizationId;
    } else if (isSuperAdmin) {
      const orgs = await listAllOrganizations();
      organizationId = orgs[0]?.id;
    }
  }

  if (!organizationId) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى تحديد مدرسة نشطة أولًا للوصول إلى أدوات الإتقان المتقدمة.',
    };
  }

  if (
    !canAccessOrganization({
      platformRole: user.platformRole,
      memberships,
      targetOrganizationId: organizationId,
    })
  ) {
    return {
      ok: false,
      status: 403,
      error: 'لا تملك صلاحية الوصول إلى بيانات هذه المؤسسة.',
    };
  }

  const membership = memberships.find((m) => m.organizationId === organizationId);
  if (!isSuperAdmin && membership?.role === 'parent') {
    return {
      ok: false,
      status: 403,
      error: 'هذه المساحة مخصصة لتدريب الطلاب؛ يمكنك التحقق من الشهادات مباشرة.',
    };
  }

  const studentProfile = await ensureStudentProfileForOrg({
    organizationId,
    userId: user.id,
    isPlatformSuperAdmin: isSuperAdmin,
  });

  return {
    ok: true,
    organizationId,
    studentId: studentProfile.studentId,
    actorRole: isSuperAdmin ? 'platform_super_admin' : membership?.role ?? 'student',
  };
}

// ============================================================
// PUBLIC / AUTHENTICATED CERTIFICATE VERIFICATION (Zero PII)
// ============================================================

competitiveRouter.get('/certificates/verify/:code', suiteLimiter, async (req, res) => {
  try {
    const code = String(req.params.code ?? '');
    const result = await verifyCertificateByCode(code);
    return res.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر التحقق من رمز الشهادة.';
    return res.status(500).json({ error: message });
  }
});

// ============================================================
// COMBINED STUDENT MASTERY SUITE OVERVIEW
// ============================================================

competitiveRouter.get('/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawOrgId = req.query.organizationId ? Number(req.query.organizationId) : undefined;
    if (rawOrgId !== undefined && (!Number.isInteger(rawOrgId) || rawOrgId <= 0)) {
      return res.status(400).json({ error: 'معرّف المؤسسة غير صالح.' });
    }

    const ctx = await resolveStudentSuiteContext(req, rawOrgId);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const [diagnostics, spacedRepetition, certificatesData, sentenceLab] = await Promise.all([
      getStudentLatestDiagnostics({ organizationId: ctx.organizationId, studentId: ctx.studentId }),
      listStudentSpacedReviews({ organizationId: ctx.organizationId, studentId: ctx.studentId }),
      listStudentCertificatesAndUnits({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
      }),
      getSentenceLabOverview({ organizationId: ctx.organizationId, studentId: ctx.studentId }),
    ]);

    return res.json({
      organizationId: ctx.organizationId,
      studentId: ctx.studentId,
      diagnostics,
      spacedRepetition,
      certificates: certificatesData.certificates,
      unitCertificates: certificatesData.unitProgress,
      sentenceLab,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر تحميل أدوات الإتقان المتقدمة.';
    return res.status(500).json({ error: message });
  }
});

// ============================================================
// 1. 5-MINUTE DIAGNOSTIC PLACEMENT
// ============================================================

const startDiagSchema = z.object({
  organizationId: z.number().int().positive().optional(),
});

const submitDiagSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  elapsedSec: z.number().int().min(1).max(600).default(120),
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        submittedAnswer: z.record(z.string(), z.unknown()),
      })
    )
    .max(20),
});

competitiveRouter.post('/diagnostic/start', suiteLimiter, requireAuth, async (req: AuthRequest, res) => {
  const parsed = startDiagSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات بدء الاختبار التشخيصي غير صالحة.' });
  }

  try {
    const ctx = await resolveStudentSuiteContext(req, parsed.data.organizationId);
    if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

    const started = await startDiagnosticPlacement({
      organizationId: ctx.organizationId,
      studentId: ctx.studentId,
    });
    return res.status(201).json(started);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'تعذّر بدء الاختبار التشخيصي.';
    return res.status(400).json({ error: message });
  }
});

competitiveRouter.post(
  '/diagnostic/:diagnosticId/submit',
  suiteLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const diagnosticId = Number(req.params.diagnosticId);
    if (!Number.isInteger(diagnosticId) || diagnosticId <= 0) {
      return res.status(400).json({ error: 'معرّف الاختبار التشخيصي غير صالح.' });
    }

    const parsed = submitDiagSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات إرسال الاختبار التشخيصي غير صالحة.' });
    }

    try {
      const ctx = await resolveStudentSuiteContext(req, parsed.data.organizationId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

      const result = await submitDiagnosticPlacement({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        diagnosticId,
        elapsedSec: parsed.data.elapsedSec,
        answers: parsed.data.answers,
      });

      return res.json({ diagnostic: result });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تصحيح الاختبار التشخيصي.';
      return res.status(400).json({ error: message });
    }
  }
);

// School-level First-Week Diagnostic Report (for Admins / Supervisors / Teachers)
competitiveRouter.get(
  '/diagnostic/school-summary/:orgId',
  requireAuth,
  requireTenantAccess,
  async (req: AuthRequest, res) => {
    const role = req.tenant!.role;
    const delegated = req.tenant!.delegatedPermissions;
    const allowed =
      hasEffectivePermission(role, 'org:view_reports', delegated) ||
      hasEffectivePermission(role, 'academic:view_all_classrooms', delegated) ||
      hasEffectivePermission(role, 'teacher:view_own_classrooms', delegated);

    if (!allowed) {
      return res.status(403).json({ error: 'لا تملك صلاحية عرض تقرير التشخيص المدرسي.' });
    }

    try {
      const summary = await getSchoolDiagnosticReadinessSummary(req.tenant!.organizationId);
      return res.json({ summary });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تحميل تقرير التشخيص المدرسي.';
      return res.status(500).json({ error: message });
    }
  }
);

// ============================================================
// 2. SMART SPACED REPETITION (3 -> 10 -> 30 -> 60 DAYS)
// ============================================================

competitiveRouter.post(
  '/spaced-repetition/:reviewId/start',
  suiteLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const reviewId = Number(req.params.reviewId);
    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      return res.status(400).json({ error: 'معرّف المراجعة غير صالح.' });
    }

    const rawOrgId = req.body?.organizationId ? Number(req.body.organizationId) : undefined;
    try {
      const ctx = await resolveStudentSuiteContext(req, rawOrgId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

      const quiz = await startQuickSpacedReviewQuiz({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        reviewId,
      });
      return res.json(quiz);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر بدء المراجعة السريعة.';
      return res.status(400).json({ error: message });
    }
  }
);

const submitReviewSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        submittedAnswer: z.record(z.string(), z.unknown()),
      })
    )
    .min(1)
    .max(10),
});

competitiveRouter.post(
  '/spaced-repetition/:reviewId/submit',
  suiteLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const reviewId = Number(req.params.reviewId);
    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      return res.status(400).json({ error: 'معرّف المراجعة غير صالح.' });
    }

    const parsed = submitReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات إجابات المراجعة غير صالحة.' });
    }

    try {
      const ctx = await resolveStudentSuiteContext(req, parsed.data.organizationId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

      const result = await submitSpacedReviewQuiz({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        reviewId,
        answers: parsed.data.answers,
      });
      return res.json({ result });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر حفظ نتيجة المراجعة.';
      return res.status(400).json({ error: message });
    }
  }
);

// ============================================================
// 3. VERIFIED MASTERY CERTIFICATES (CLAIM ELIGIBLE UNIT)
// ============================================================

const claimCertSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  unitId: z.number().int().positive(),
});

competitiveRouter.post(
  '/certificates/claim',
  suiteLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = claimCertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات طلب الشهادة غير صالحة.' });
    }

    try {
      const ctx = await resolveStudentSuiteContext(req, parsed.data.organizationId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

      const certificate = await issueUnitMasteryCertificateIfEligible({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        unitId: parsed.data.unitId,
      });

      if (!certificate) {
        return res.status(400).json({
          error: 'لم تُستوفَ شروط إصدار الشهادة بعد؛ اجتز اختبار إتقان الوحدة أو أتقن جميع مهاراتها المصغّرة.',
        });
      }

      return res.status(201).json({ certificate });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر إصدار الشهادة.';
      return res.status(500).json({ error: message });
    }
  }
);

// ============================================================
// 4. INTERACTIVE ARABIC VISUAL SENTENCE LAB
// ============================================================

const sentenceLabSubmitSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  exerciseCode: z.string().trim().min(3).max(24),
  mode: z.enum(['role_tagging', 'inflection_marking']),
  selectedRolesByIndex: z
    .record(
      z.string(),
      z.enum([
        'verb',
        'subject',
        'object',
        'prep_phrase',
        'mubtada',
        'khabar',
        'nasikh',
        'modifier',
        'spelling_target',
        'noun_word',
        'particle',
        'naib_fail',
        'morph_target',
        'complement',
        'follower',
        'tamyiz_nida',
        'rhetoric_target',
        'other',
      ])
    )
    .optional(),
  selectedMark: z
    .enum([
      'damma',
      'alif',
      'waw',
      'fatha',
      'yaa',
      'kasra',
      'hamza_nabira',
      'hamza_waw',
      'hamza_alif',
      'hamza_satr',
      'taa_marbuta',
      'taa_maftuha',
      'haa_marbuta',
      'mudari_damma',
      'mudari_fatha',
      'mudari_sukun',
      'mudari_hadhf_illa',
      'mudari_thubut_nun',
      'mudari_hadhf_nun',
      'hamza_wasl',
      'hamza_qata_top',
      'hamza_qata_bottom',
      'lam_shamsiya',
      'lam_qamariya',
      'mizan_faala',
      'mizan_falala',
      'mizan_mazid_one',
      'mizan_mazid_two',
      'mizan_mazid_three',
      'mizan_mahdhuf',
      'alif_hamza_letter',
      'alif_hamza_satr',
      'alif_mamduda',
      'alif_maqsura',
      'verb_sahih_salim',
      'verb_sahih_mahmuz_mudaaf',
      'verb_mutal_mithal',
      'verb_mutal_ajwaf',
      'verb_mutal_naqis',
      'mushtaq_fail_3',
      'mushtaq_fail_non3',
      'mushtaq_mafool_3',
      'mushtaq_mafool_non3',
      'mushtaq_mubalagha',
      'tarqim_hadhf_alif',
      'tarqim_ziyada',
      'tarqim_semicolon',
      'tarqim_colon_quote',
      'masdar_qiyasi',
      'masdar_sinai',
      'ism_zaman_makan',
      'ism_ala',
      'ism_tafdil',
      'bayan_tashbih_baligh',
      'bayan_tashbih_mufassal',
      'bayan_istiara_makniya',
      'bayan_istiara_tasrihiya',
      'bayan_kinaya',
      'maani_khabar',
      'maani_insha_talabi',
      'maani_qasr',
      'maani_ijaz_itnab',
      'badi_tibaq',
      'badi_muqabala',
      'badi_jinas',
      'badi_saja_taqsim',
    ])
    .optional(),
});

competitiveRouter.post(
  '/sentence-lab/submit',
  suiteLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = sentenceLabSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات التحقق من الجملة غير صالحة.' });
    }

    try {
      const ctx = await resolveStudentSuiteContext(req, parsed.data.organizationId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });

      const result = await submitSentenceLabAttempt({
        organizationId: ctx.organizationId,
        studentId: ctx.studentId,
        exerciseCode: parsed.data.exerciseCode,
        mode: parsed.data.mode,
        selectedRolesByIndex: parsed.data.selectedRolesByIndex,
        selectedMark: parsed.data.selectedMark,
      });

      return res.json(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'تعذّر تصحيح تمرين مختبر الإعراب.';
      return res.status(400).json({ error: message });
    }
  }
);

export { competitiveRouter };
