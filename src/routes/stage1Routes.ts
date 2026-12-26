import express, { Router } from 'express';
import { z } from 'zod';
import {
  extractClientIp,
  requireAuth,
  resolveVerifiedOrgContext,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getUserOrgMembership } from '../repositories/organizationsRepository.ts';
import {
  clearCustomAudioForItem,
  createCustomAudioDictationItem,
  getOrGenerateAudioForItem,
  listAdaptiveDiagnosticHistoryForStudent,
  listAudioDictationItemsForUser,
  resolveStudentUserIdFromProfile,
  startAdaptiveDiagnosticSession,
  submitAdaptiveDiagnosticAnswer,
  submitAudioDictationAttempt,
  uploadCustomAudioForItem,
} from '../repositories/stage1Repository.ts';
import { mapGeminiErrorToArabic } from '../shared/aiTutor.ts';

const stage1Router = Router();
const mutationLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });
const ttsLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });
const audioUploadJsonParser = express.json({ limit: '8mb' });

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
  const user = req.authUser!;
  if (user.platformRole === 'platform_super_admin') {
    return 'platform_super_admin';
  }
  if (!organizationId) return 'student';
  const membership = await getUserOrgMembership(user.id, organizationId);
  return membership?.role ?? 'student';
}

function parseOptionalOrgId(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '' || raw === 'null') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// =============================================================================
// 1. ADAPTIVE DIAGNOSTIC & DAG ROOT-CAUSE ROUTES
// =============================================================================

const startAdaptiveSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  subjectCode: z.string().trim().max(12).nullable().optional(),
  maxQuestions: z.number().int().min(5).max(12).optional(),
});

const answerAdaptiveSchema = z.object({
  submittedAnswer: z.record(z.string(), z.unknown()),
});

stage1Router.post(
  '/adaptive-diagnostics/start',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = startAdaptiveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات بدء التشخيص التكيفي غير صالحة.' });
    }

    try {
      const result = await startAdaptiveDiagnosticSession({
        studentId: req.authUser!.id,
        organizationId: parsed.data.organizationId ?? null,
        subjectCodeFilter: parsed.data.subjectCode ?? null,
        maxQuestions: parsed.data.maxQuestions,
      });
      return res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر بدء التشخيص التكيفي.';
      return res.status(400).json({ error: message });
    }
  }
);

stage1Router.post(
  '/adaptive-diagnostics/:sessionId/answer',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'معرّف الجلسة التشخيصية غير صالح.' });
    }

    const parsed = answerAdaptiveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات الإجابة غير صالحة.' });
    }

    try {
      const orgRes = await resolveVerifiedOrgContext(req, req.body?.organizationId);
      if (!orgRes.ok) {
        return res.status(orgRes.status).json({ error: orgRes.error });
      }
      const result = await submitAdaptiveDiagnosticAnswer({
        sessionId,
        organizationId: orgRes.context.organizationId,
        studentId: req.authUser!.id,
        submittedAnswer: parsed.data.submittedAnswer,
      });
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تسجيل إجابة التشخيص التكيفي.';
      return res.status(400).json({ error: message });
    }
  }
);

stage1Router.get(
  '/adaptive-diagnostics/history',
  requireAuth,
  async (req: AuthRequest, res) => {
    const studentProfileIdRaw = req.query.studentProfileId
      ? Number(req.query.studentProfileId)
      : null;

    if (
      studentProfileIdRaw !== null &&
      (!Number.isInteger(studentProfileIdRaw) || studentProfileIdRaw <= 0)
    ) {
      return res.status(400).json({ error: 'معرّف ملف الطالب غير صالح.' });
    }

    try {
      const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
      if (!orgRes.ok) {
        return res.status(orgRes.status).json({ error: orgRes.error });
      }
      const verifiedOrgId = orgRes.context.organizationId;
      const actorRole = orgRes.context.role;
      let targetUserId = req.query.studentId ? Number(req.query.studentId) : req.authUser!.id;

      if (studentProfileIdRaw !== null) {
        if (!STAFF_ROLES.has(actorRole)) {
          return res.status(403).json({
            error: 'لا تملك صلاحية استعراض سجل التشخيص التكيفي لطالب آخر.',
          });
        }
        const resolvedUserId = await resolveStudentUserIdFromProfile({
          studentProfileId: studentProfileIdRaw,
          organizationId: verifiedOrgId,
        });
        if (!resolvedUserId) {
          return res.json({ sessions: [] });
        }
        targetUserId = resolvedUserId;
      } else {
        if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
          return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
        }
        if (targetUserId !== req.authUser!.id) {
          if (!STAFF_ROLES.has(actorRole)) {
            return res.status(403).json({
              error: 'لا تملك صلاحية استعراض سجل التشخيص التكيفي لطالب آخر.',
            });
          }
        }
      }

      const sessions = await listAdaptiveDiagnosticHistoryForStudent({
        organizationId: verifiedOrgId,
        studentId: targetUserId,
      });
      return res.json({ sessions });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تحميل سجل التشخيص التكيفي.';
      return res.status(500).json({ error: message });
    }
  }
);

// =============================================================================
// 2. LISTENING & AUDIO DICTATION STUDIO ROUTES
// =============================================================================

const submitAudioSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  submittedText: z.string().max(4000).optional(),
  submittedAnswers: z.record(z.string(), z.string()).optional(),
  listenCount: z.number().int().min(1).max(30).optional(),
});

const uploadCustomAudioSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  mimeType: z.string().trim().min(5).max(80),
  base64Data: z.string().min(20),
  fileName: z.string().trim().max(120).default('teacher-recording'),
});

const createAudioItemSchema = z.object({
  organizationId: z.number().int().positive().nullable().optional(),
  mode: z.enum(['dictation', 'listening']),
  title: z.string().trim().min(3, 'عنوان التمرين مطلوب').max(140),
  difficultyLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  gradeBand: z.string().trim().max(20).default('4-9'),
  targetSkillCode: z.string().trim().min(3).max(24),
  vocalizedText: z.string().trim().min(10, 'النص العربي المضبوط بالشكل مطلوب').max(2500),
  maxReplays: z.number().int().min(1).max(6).default(3),
  focusRuleAr: z.string().trim().min(5, 'القاعدة المستهدفة مطلوبة').max(400),
  comprehensionQuestions: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(20),
        prompt: z.string().trim().min(4).max(300),
        options: z
          .array(
            z.object({
              key: z.string().trim().min(1).max(4),
              text: z.string().trim().min(1).max(200),
            })
          )
          .min(2)
          .max(5),
        correctKey: z.string().trim().min(1).max(4),
        explanation: z.string().trim().max(300).default(''),
      })
    )
    .max(6)
    .optional(),
});

stage1Router.get('/audio-lab/items', requireAuth, async (req: AuthRequest, res) => {
  const rawMode = String(req.query.mode ?? 'all');
  const mode =
    rawMode === 'dictation' || rawMode === 'listening' ? rawMode : ('all' as const);

  try {
    const orgRes = await resolveVerifiedOrgContext(req, req.query.organizationId);
    if (!orgRes.ok) {
      return res.status(orgRes.status).json({ error: orgRes.error });
    }
    const isStaff = STAFF_ROLES.has(orgRes.context.role);
    const items = await listAudioDictationItemsForUser({
      organizationId: orgRes.context.organizationId,
      studentId: req.authUser!.id,
      mode,
      isStaff,
    });
    return res.json({ items, canManageAudio: isStaff });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذّر تحميل تمارين الاستماع والإملاء.';
    return res.status(500).json({ error: message });
  }
});

stage1Router.get(
  '/audio-lab/items/:itemId/audio',
  ttsLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: 'معرّف التمرين الصوتي غير صالح.' });
    }

    const organizationId = parseOptionalOrgId(req.query.organizationId);
    const wantsRefresh = req.query.refreshTts === '1';

    try {
      let forceRegenerateTts = false;
      if (wantsRefresh) {
        const actorRole = await resolveActorRole(req, organizationId);
        if (!STAFF_ROLES.has(actorRole)) {
          return res.status(403).json({ error: 'إعادة توليد الصوت متاحة للمعلم والمشرف فقط.' });
        }
        forceRegenerateTts = true;
      }

      const audio = await getOrGenerateAudioForItem({
        itemId,
        organizationId,
        forceRegenerateTts,
      });
      return res.json(audio);
    } catch (err) {
      const mapped = mapGeminiErrorToArabic(err);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

stage1Router.post(
  '/audio-lab/items/:itemId/submit',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: 'معرّف التمرين الصوتي غير صالح.' });
    }

    const parsed = submitAudioSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات تسليم التمرين الصوتي غير صالحة.' });
    }

    try {
      const result = await submitAudioDictationAttempt({
        itemId,
        studentId: req.authUser!.id,
        organizationId: parsed.data.organizationId ?? null,
        submittedText: parsed.data.submittedText,
        submittedAnswers: parsed.data.submittedAnswers,
        listenCount: parsed.data.listenCount,
      });
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر تقييم محاولة الإملاء والاستماع.';
      return res.status(400).json({ error: message });
    }
  }
);

stage1Router.post(
  '/audio-lab/items',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const parsed = createAudioItemSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات إنشاء التمرين الصوتي غير مكتملة.',
      });
    }

    try {
      const actorRole = await resolveActorRole(req, parsed.data.organizationId ?? null);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'إضافة تمارين الاستماع والإملاء متاحة للمعلم والمشرف الأكاديمي فقط.',
        });
      }

      const created = await createCustomAudioDictationItem({
        organizationId: parsed.data.organizationId ?? null,
        actorUserId: req.authUser!.id,
        actorRole,
        mode: parsed.data.mode,
        title: parsed.data.title,
        difficultyLevel: parsed.data.difficultyLevel,
        gradeBand: parsed.data.gradeBand,
        targetSkillCode: parsed.data.targetSkillCode,
        vocalizedText: parsed.data.vocalizedText,
        maxReplays: parsed.data.maxReplays,
        focusRuleAr: parsed.data.focusRuleAr,
        comprehensionQuestions: parsed.data.comprehensionQuestions,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ item: created });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر إنشاء التمرين الصوتي.';
      return res.status(400).json({ error: message });
    }
  }
);

stage1Router.post(
  '/audio-lab/items/:itemId/custom-audio',
  mutationLimiter,
  audioUploadJsonParser,
  requireAuth,
  async (req: AuthRequest, res) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: 'معرّف التمرين غير صالح.' });
    }

    const parsed = uploadCustomAudioSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات الملف الصوتي المرفوع غير مكتملة.' });
    }

    try {
      const actorRole = await resolveActorRole(req, parsed.data.organizationId ?? null);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({
          error: 'رفع التسجيلات الصوتية متاح للمعلم والمشرف الأكاديمي فقط.',
        });
      }

      const uploaded = await uploadCustomAudioForItem({
        itemId,
        organizationId: parsed.data.organizationId ?? null,
        actorUserId: req.authUser!.id,
        actorRole,
        mimeType: parsed.data.mimeType,
        base64Data: parsed.data.base64Data,
        fileName: parsed.data.fileName,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json(uploaded);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر رفع التسجيل الصوتي.';
      return res.status(400).json({ error: message });
    }
  }
);

stage1Router.delete(
  '/audio-lab/items/:itemId/custom-audio',
  mutationLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: 'معرّف التمرين غير صالح.' });
    }

    const organizationId = parseOptionalOrgId(req.query.organizationId);
    try {
      const actorRole = await resolveActorRole(req, organizationId);
      if (!STAFF_ROLES.has(actorRole)) {
        return res.status(403).json({ error: 'لا تملك صلاحية حذف التسجيل الصوتي.' });
      }

      const result = await clearCustomAudioForItem({
        itemId,
        organizationId,
        actorUserId: req.authUser!.id,
        actorRole,
        ipAddress: extractClientIp(req),
      });
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذّر حذف التسجيل الصوتي.';
      return res.status(400).json({ error: message });
    }
  }
);

export { stage1Router };
