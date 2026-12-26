import { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  resolveVerifiedOrgContext,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { recordAuditLog } from '../repositories/auditRepository.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  createCustomReadingPassage,
  createCustomWritingPrompt,
  listReadingPassagesForUser,
  listWritingPromptsForUser,
  listWritingSubmissionsForStudent,
  listWritingSubmissionsForTeacherReview,
  retryAiRubricForSubmission,
  reviewWritingSubmissionAsTeacher,
  submitReadingComprehensionAttempt,
  submitStudentWritingDraft,
} from '../repositories/stage2Repository.ts';
import { mapGeminiErrorToArabic } from '../shared/aiTutor.ts';

const stage2Router = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });
const aiGradingLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 15 });

const STAFF_ROLES = new Set([
  'teacher',
  'academic_supervisor',
  'organization_admin',
  'platform_super_admin',
]);

async function resolveActorRole(
  req: AuthRequest,
  organizationId: number | null
): Promise<string> {
  if (req.authUser!.platformRole === 'platform_super_admin') {
    return 'platform_super_admin';
  }
  if (!organizationId) return 'student';
  const membership = await getUserOrgMembership(req.authUser!.id, organizationId);
  return membership?.role ?? 'student';
}

function parseOptionalOrgId(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '' || raw === 'null') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// =============================================================================
// 1. ARABIC WRITING STUDIO & TEACHER APPROVAL ROUTES
// =============================================================================

const createWritingPromptSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(5, 'عنوان المهمة الكتابية قصير جدًا.').max(180),
  genre: z.enum(['informative', 'persuasive', 'descriptive', 'narrative', 'functional']),
  genreLabelAr: z.string().trim().min(2).max(80),
  gradeBand: z.string().trim().min(1).max(20).default('4-6'),
  difficultyLevel: z.number().int().min(1).max(3).default(2),
  targetSkillCode: z.string().trim().min(2).max(40).default('WR-01'),
  instructions: z.string().trim().min(15, 'يرجى كتابة تعليمات واضحة للمهمة.').max(1500),
  scaffold: z
    .array(
      z.object({
        slotTitleAr: z.string().trim().min(2).max(100),
        hintAr: z.string().trim().min(2).max(300),
        starterAr: z.string().trim().max(300).default(''),
      })
    )
    .max(6)
    .default([]),
  minWords: z.number().int().min(15).max(500).default(45),
  maxWords: z.number().int().min(40).max(1000).default(180),
});

const submitWritingSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  promptId: z.number().int().positive(),
  draftText: z
    .string()
    .trim()
    .min(30, 'النص قصير جدًا؛ يرجى كتابة فقرة مكتملة قبل التسليم.')
    .max(6000, 'تجاوز النص الحد الأقصى المسموح به (6000 حرف).'),
});

const teacherReviewSchema = z.object({
  organizationId: z.number().int().positive(),
  criteriaScores: z.object({
    ideas_relevance: z.number().int().min(0).max(20),
    organization_cohesion: z.number().int().min(0).max(20),
    grammar_accuracy: z.number().int().min(0).max(20),
    spelling_punctuation: z.number().int().min(0).max(20),
    vocabulary_style: z.number().int().min(0).max(20),
  }),
  teacherFeedbackAr: z
    .string()
    .trim()
    .min(3, 'يرجى إضافة ملاحظة تربوية موجزة للطالب قبل الاعتماد.')
    .max(1500),
  decision: z.enum(['approved', 'needs_revision']),
});

stage2Router.get('/writing/prompts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
    if (!orgRes.ok) {
      return res.status(orgRes.status).json({ error: orgRes.error });
    }
    const prompts = await listWritingPromptsForUser({
      organizationId: orgRes.context.organizationId,
      studentId: req.authUser!.id,
    });
    return res.json({
      prompts,
      canManagePrompts: STAFF_ROLES.has(orgRes.context.role),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل مهام ورشة الكتابة.';
    return res.status(500).json({ error: message });
  }
});

stage2Router.post(
  '/writing/prompts',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = createWritingPromptSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات المهمة الكتابية غير صالحة.',
      });
    }

    const organizationId = parsed.data.organizationId ?? null;
    try {
      const actorRole = await resolveActorRole(req, organizationId);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'إضافة مهام الكتابة متاحة فقط للمعلم والمشرف الأكاديمي ومدير المدرسة.',
        });
      }

      const created = await createCustomWritingPrompt({
        ...parsed.data,
        organizationId,
        createdByUserId: req.authUser!.id,
      });

      void recordAuditLog({
        organizationId,
        actorUserId: req.authUser!.id,
        actorRole,
        action: 'stage2.writing_prompt.created',
        resourceType: 'writing_prompts',
        resourceId: String(created.id),
        metadataJson: { promptCode: created.promptCode, title: created.title },
        ipAddress: extractClientIp(req),
      });

      return res.status(201).json({ prompt: created });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر إنشاء المهمة الكتابية.';
      return res.status(400).json({ error: message });
    }
  }
);

stage2Router.post(
  '/writing/submissions',
  aiGradingLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = submitWritingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات النص المكتوب غير صالحة.',
      });
    }

    try {
      const submission = await submitStudentWritingDraft({
        organizationId: parsed.data.organizationId ?? null,
        studentId: req.authUser!.id,
        promptId: parsed.data.promptId,
        draftText: parsed.data.draftText,
      });
      return res.status(201).json({ submission });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تسليم النص الكتابي وتقييمه.';
      return res.status(400).json({ error: message });
    }
  }
);

stage2Router.post(
  '/writing/submissions/:submissionId/retry-ai',
  aiGradingLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const submissionId = Number(req.params.submissionId);
    if (!Number.isInteger(submissionId) || submissionId <= 0) {
      return res.status(400).json({ error: 'معرّف المسودة غير صالح.' });
    }
    try {
      const orgRes = await resolveVerifiedOrgContext(req, req.body?.organizationId);
      if (!orgRes.ok) {
        return res.status(orgRes.status).json({ error: orgRes.error });
      }
      const result = await retryAiRubricForSubmission({
        submissionId,
        studentId: req.authUser!.id,
        isStaff: STAFF_ROLES.has(orgRes.context.role),
        organizationId: orgRes.context.organizationId,
      });
      return res.json(result);
    } catch (err) {
      const mapped = mapGeminiErrorToArabic(err);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

stage2Router.get('/writing/submissions/mine', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
    if (!orgRes.ok) {
      return res.status(orgRes.status).json({ error: orgRes.error });
    }
    const submissions = await listWritingSubmissionsForStudent({
      organizationId: orgRes.context.organizationId,
      studentId: req.authUser!.id,
      limit: 25,
    });
    return res.json({ submissions });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل سجل كتاباتك.';
    return res.status(500).json({ error: message });
  }
});

stage2Router.get('/writing/submissions/review-queue', requireAuth, async (req: AuthRequest, res) => {
  const organizationId = parseOptionalOrgId(req.query.organizationId);
  if (!organizationId) {
    return res.status(400).json({ error: 'يرجى تحديد مؤسسة نشطة لاستعراض مسودات الطلاب.' });
  }

  const rawStatus = String(req.query.status ?? 'all');
  const statusFilter =
    rawStatus === 'pending_teacher_review' ||
    rawStatus === 'approved' ||
    rawStatus === 'needs_revision'
      ? rawStatus
      : 'all';

  try {
    const actorRole = await resolveActorRole(req, organizationId);
    if (!STAFF_ROLES.has(actorRole)) {
      return res.status(403).json({
        error: 'قائمة مراجعة واعتماد كتابات الطلاب مخصصة للمعلمين والمشرفين والمديرين فقط.',
      });
    }

    const submissions = await listWritingSubmissionsForTeacherReview({
      organizationId,
      statusFilter,
    });
    return res.json({ submissions });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل قائمة مراجعة الكتابة.';
    return res.status(500).json({ error: message });
  }
});

stage2Router.patch(
  '/writing/submissions/:submissionId/review',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const submissionId = Number(req.params.submissionId);
    if (!Number.isInteger(submissionId) || submissionId <= 0) {
      return res.status(400).json({ error: 'معرّف المسودة الكتابية غير صالح.' });
    }

    const parsed = teacherReviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات اعتماد الدرجة غير صالحة.',
      });
    }

    try {
      const actorRole = await resolveActorRole(req, parsed.data.organizationId);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'اعتماد درجات الكتابة متاح فقط للمعلم والمشرف الأكاديمي ومدير المدرسة.',
        });
      }

      const review = await reviewWritingSubmissionAsTeacher({
        submissionId,
        organizationId: parsed.data.organizationId,
        reviewerUserId: req.authUser!.id,
        criteriaScores: parsed.data.criteriaScores,
        teacherFeedbackAr: parsed.data.teacherFeedbackAr,
        decision: parsed.data.decision,
      });

      void recordAuditLog({
        organizationId: parsed.data.organizationId,
        actorUserId: req.authUser!.id,
        actorRole,
        action:
          parsed.data.decision === 'approved'
            ? 'stage2.writing_submission.approved'
            : 'stage2.writing_submission.returned_for_revision',
        resourceType: 'writing_submissions',
        resourceId: String(submissionId),
        metadataJson: {
          finalApprovedScore: review.finalApprovedScore,
          decision: review.status,
        },
        ipAddress: extractClientIp(req),
      });

      return res.json({ review });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر حفظ مراجعة المعلم.';
      return res.status(400).json({ error: message });
    }
  }
);

// =============================================================================
// 2. INTERACTIVE READING & PROGRESSIVE TASHKEEL LAB ROUTES
// =============================================================================

const submitReadingSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  tashkeelMode: z.enum(['full', 'partial', 'none']).default('full'),
  readingSeconds: z.number().int().min(5).max(3600).default(45),
  submittedMcqAnswers: z.record(z.string(), z.string()).default({}),
  submittedEvidenceByQuestion: z.record(z.string(), z.array(z.string()).max(6)).default({}),
});

const createReadingPassageSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(4).max(160),
  categoryAr: z.string().trim().min(2).max(80).default('نص قرائي'),
  gradeBand: z.string().trim().min(1).max(20).default('4-6'),
  difficultyLevel: z.number().int().min(1).max(3).default(2),
  targetSkillCode: z.string().trim().min(2).max(40).default('RD-01'),
  sentences: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(20),
        vocalizedText: z.string().trim().min(5).max(800),
      })
    )
    .min(2)
    .max(15),
  glossary: z
    .array(
      z.object({
        term: z.string().trim().min(1).max(80),
        meaningAr: z.string().trim().min(2).max(300),
        rootAr: z.string().trim().max(30).optional(),
        exampleAr: z.string().trim().max(250).optional(),
      })
    )
    .max(20)
    .default([]),
  questions: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(20),
        kind: z.enum(['literal', 'inferential', 'evidence_highlight']),
        prompt: z.string().trim().min(5).max(400),
        options: z
          .array(
            z.object({
              key: z.string().trim().min(1).max(10),
              text: z.string().trim().min(1).max(250),
            })
          )
          .optional(),
        correctKey: z.string().trim().max(10).optional(),
        expectedSentenceIds: z.array(z.string().trim().min(1).max(20)).max(4).optional(),
        explanation: z.string().trim().min(3).max(500),
      })
    )
    .min(1)
    .max(8),
});

stage2Router.get('/reading/passages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
    if (!orgRes.ok) {
      return res.status(orgRes.status).json({ error: orgRes.error });
    }
    const passages = await listReadingPassagesForUser({
      organizationId: orgRes.context.organizationId,
      studentId: req.authUser!.id,
    });
    return res.json({
      passages,
      canManagePassages: STAFF_ROLES.has(orgRes.context.role),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل نصوص قارئ الفهم القرائي.';
    return res.status(500).json({ error: message });
  }
});

stage2Router.post(
  '/reading/passages',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = createReadingPassageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات النص القرائي غير صالحة.',
      });
    }

    const organizationId = parsed.data.organizationId ?? null;
    try {
      const actorRole = await resolveActorRole(req, organizationId);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'إضافة نصوص الفهم القرائي متاحة فقط للمعلم والمشرف الأكاديمي ومدير المدرسة.',
        });
      }

      const created = await createCustomReadingPassage({
        ...parsed.data,
        organizationId,
        createdByUserId: req.authUser!.id,
      });

      return res.status(201).json({ passage: created });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر إضافة النص القرائي.';
      return res.status(400).json({ error: message });
    }
  }
);

stage2Router.post(
  '/reading/passages/:passageId/submit',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const passageId = Number(req.params.passageId);
    if (!Number.isInteger(passageId) || passageId <= 0) {
      return res.status(400).json({ error: 'معرّف النص القرائي غير صالح.' });
    }

    const parsed = submitReadingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات إجابة القراءة غير صالحة.',
      });
    }

    try {
      const result = await submitReadingComprehensionAttempt({
        organizationId: parsed.data.organizationId ?? null,
        studentId: req.authUser!.id,
        passageId,
        tashkeelMode: parsed.data.tashkeelMode,
        readingSeconds: parsed.data.readingSeconds,
        submittedMcqAnswers: parsed.data.submittedMcqAnswers,
        submittedEvidenceByQuestion: parsed.data.submittedEvidenceByQuestion,
      });
      return res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تصحيح محاولة القراءة.';
      return res.status(400).json({ error: message });
    }
  }
);

export { stage2Router };
