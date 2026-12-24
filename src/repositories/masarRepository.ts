import crypto from 'crypto';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  enrollments,
  masarAttemptItems,
  masarAttempts,
  masarCameraSnapshots,
  masarIntegrityEvents,
  masarItemCalibrations,
  masarOrgConfigs,
  masarProctorSessions,
  masarWindows,
  organizations,
  questionOptions,
  questions,
  skills,
  students,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import { evaluateStudentResponse } from '../shared/grading.ts';
import type { QuestionType } from '../shared/questions.ts';
import {
  MASAR_AUDIO_MAX_PLAYS,
  MASAR_DOMAIN_META,
  MASAR_INTEGRITY_EVENT_LABELS,
  MASAR_INVALIDATION_CATEGORY_LABELS,
  MASAR_OBJECTIVE_TYPES,
  MASAR_RAPID_GUESS_THRESHOLD_MS,
  MASAR_TERM_LABELS,
  MASAR_TEST_MODE_META,
  buildMasarQuestionAudioMeta,
  calibrateQuestionMasarScale,
  classifyMasarAchievementBand,
  computeMasarPercentile,
  getGradeNorm,
  getMasarGradeEnvelope,
  isMasarQuestionAudioEligible,
  mapSubjectToMasarDomain,
  orderMasarDomainsByBlueprintDeficit,
  scoreMasarCandidateFit,
  updateMasarAbilityEstimate,
  type MasarAnalyticsDto,
  type MasarAttemptStatus,
  type MasarAttemptSummaryDto,
  type MasarDomainCode,
  type MasarIntegrityEventDto,
  type MasarIntegrityEventType,
  type MasarInvalidationCategory,
  type MasarLiveSessionDetailDto,
  type MasarLiveStudentRadarDto,
  type MasarOrgConfigDto,
  type MasarProctorSessionDto,
  type MasarQuestionAudioMetaDto,
  type MasarRetestGovernanceItemDto,
  type MasarRetestGovernanceOverviewDto,
  type MasarServedQuestionDto,
  type MasarSessionStatus,
  type MasarSnapshotDto,
  type MasarSnapshotRetentionSummaryDto,
  type MasarStudentJoinResponseDto,
  type MasarSuperAdminOrgRowDto,
  type MasarTerm,
  type MasarTestMode,
  type MasarWindowDto,
  type MasarWindowStatus,
} from '../shared/masar.ts';
import { emitMasarLiveSessionEvent } from '../lib/masarLiveBus.ts';
import {
  getPassageBoundQuestionIdSet,
  hydratePassageContextForAttemptItem,
  selectNextMasarPassageItemForAttempt,
} from './masarPassagesRepository.ts';

// ============================================================================
// Secure Passcode Helpers (scrypt + timing-safe compare)
// ============================================================================

const PASSCODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateSecureSessionPasscode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += PASSCODE_ALPHABET[bytes[i] % PASSCODE_ALPHABET.length];
  }
  return `MSR-${code}`;
}

export function normalizePasscode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function hashSessionPasscode(raw: string): string {
  const normalized = normalizePasscode(raw);
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySessionPasscode(raw: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const normalized = normalizePasscode(raw);
  const actualBuf = crypto.scryptSync(normalized, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

// ============================================================================
// Governance: Platform Super Admin + School Admin Configs
// ============================================================================

async function ensureMasarConfigRow(organizationId: number) {
  const [existing] = await db
    .select()
    .from(masarOrgConfigs)
    .where(eq(masarOrgConfigs.organizationId, organizationId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(masarOrgConfigs)
    .values({
      organizationId,
      platformEnabled: false,
      schoolEnabled: false,
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [reloaded] = await db
    .select()
    .from(masarOrgConfigs)
    .where(eq(masarOrgConfigs.organizationId, organizationId))
    .limit(1);
  return reloaded;
}

export async function getMasarOrgConfig(organizationId: number): Promise<MasarOrgConfigDto | null> {
  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      schoolCode: organizations.schoolCode,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  if (!org) return null;
  const cfg = await ensureMasarConfigRow(organizationId);

  return {
    organizationId: org.id,
    organizationName: org.name,
    schoolCode: org.schoolCode,
    platformEnabled: cfg.platformEnabled,
    schoolEnabled: cfg.schoolEnabled,
    effectiveEnabled: cfg.platformEnabled && cfg.schoolEnabled,
    defaultQuestionCount: cfg.defaultQuestionCount,
    defaultTestMode: cfg.defaultTestMode as MasarTestMode,
    violationWarningLimit: cfg.violationWarningLimit,
    requireCamera: cfg.requireCamera,
    snapshotIntervalSec: cfg.snapshotIntervalSec,
    requireFullscreen: cfg.requireFullscreen,
    snapshotRetentionDays: cfg.snapshotRetentionDays,
    lastSnapshotPurgeAt: cfg.lastSnapshotPurgeAt ? cfg.lastSnapshotPurgeAt.toISOString() : null,
    platformUpdatedAt: cfg.platformUpdatedAt ? cfg.platformUpdatedAt.toISOString() : null,
    schoolUpdatedAt: cfg.schoolUpdatedAt ? cfg.schoolUpdatedAt.toISOString() : null,
  };
}

export async function listAllMasarOrgConfigsForSuperAdmin(): Promise<MasarSuperAdminOrgRowDto[]> {
  const orgRows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      schoolCode: organizations.schoolCode,
      city: organizations.city,
      status: organizations.status,
    })
    .from(organizations)
    .orderBy(asc(organizations.id));

  if (orgRows.length === 0) return [];

  const [configRows, windowCounts, sessionCounts, attemptCounts] = await Promise.all([
    db.select().from(masarOrgConfigs),
    db
      .select({
        organizationId: masarWindows.organizationId,
        cnt: sql<number>`count(*)::int`,
      })
      .from(masarWindows)
      .where(eq(masarWindows.status, 'active'))
      .groupBy(masarWindows.organizationId),
    db
      .select({
        organizationId: masarProctorSessions.organizationId,
        cnt: sql<number>`count(*)::int`,
      })
      .from(masarProctorSessions)
      .groupBy(masarProctorSessions.organizationId),
    db
      .select({
        organizationId: masarAttempts.organizationId,
        cnt: sql<number>`count(*)::int`,
      })
      .from(masarAttempts)
      .where(eq(masarAttempts.status, 'completed'))
      .groupBy(masarAttempts.organizationId),
  ]);

  const cfgMap = new Map(configRows.map((c) => [c.organizationId, c]));
  const winMap = new Map(windowCounts.map((w) => [w.organizationId, w.cnt]));
  const sesMap = new Map(sessionCounts.map((s) => [s.organizationId, s.cnt]));
  const attMap = new Map(attemptCounts.map((a) => [a.organizationId, a.cnt]));

  return orgRows.map((org) => {
    const cfg = cfgMap.get(org.id);
    const platformEnabled = cfg?.platformEnabled ?? false;
    const schoolEnabled = cfg?.schoolEnabled ?? false;
    return {
      organizationId: org.id,
      organizationName: org.name,
      schoolCode: org.schoolCode,
      city: org.city,
      orgStatus: org.status,
      platformEnabled,
      schoolEnabled,
      effectiveEnabled: platformEnabled && schoolEnabled,
      defaultQuestionCount: cfg?.defaultQuestionCount ?? 36,
      defaultTestMode: (cfg?.defaultTestMode as MasarTestMode) ?? 'comprehensive',
      violationWarningLimit: cfg?.violationWarningLimit ?? 2,
      requireCamera: cfg?.requireCamera ?? true,
      snapshotIntervalSec: cfg?.snapshotIntervalSec ?? 45,
      requireFullscreen: cfg?.requireFullscreen ?? true,
      snapshotRetentionDays: cfg?.snapshotRetentionDays ?? 90,
      lastSnapshotPurgeAt: cfg?.lastSnapshotPurgeAt ? cfg.lastSnapshotPurgeAt.toISOString() : null,
      platformUpdatedAt: cfg?.platformUpdatedAt ? cfg.platformUpdatedAt.toISOString() : null,
      schoolUpdatedAt: cfg?.schoolUpdatedAt ? cfg.schoolUpdatedAt.toISOString() : null,
      activeWindowsCount: winMap.get(org.id) ?? 0,
      sessionsCount: sesMap.get(org.id) ?? 0,
      completedAttemptsCount: attMap.get(org.id) ?? 0,
    };
  });
}

export async function setPlatformMasarEnabled(params: {
  organizationId: number;
  enabled: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarOrgConfigDto> {
  await ensureMasarConfigRow(params.organizationId);
  const now = new Date();
  await db
    .update(masarOrgConfigs)
    .set({
      platformEnabled: params.enabled,
      platformUpdatedByUserId: params.actorUserId,
      platformUpdatedAt: now,
      updatedAt: now,
    })
    .where(eq(masarOrgConfigs.organizationId, params.organizationId));

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.enabled ? 'masar.platform_enabled' : 'masar.platform_disabled',
    resourceType: 'masar_org_config',
    resourceId: String(params.organizationId),
    metadataJson: { platformEnabled: params.enabled },
    ipAddress: params.ipAddress ?? null,
  });

  const updated = await getMasarOrgConfig(params.organizationId);
  if (!updated) throw new Error('المؤسسة المطلوبة غير موجودة.');
  return updated;
}

export async function updateSchoolMasarConfig(params: {
  organizationId: number;
  schoolEnabled?: boolean;
  defaultQuestionCount?: number;
  defaultTestMode?: MasarTestMode;
  violationWarningLimit?: number;
  requireCamera?: boolean;
  snapshotIntervalSec?: number;
  requireFullscreen?: boolean;
  snapshotRetentionDays?: number;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarOrgConfigDto> {
  const existing = await ensureMasarConfigRow(params.organizationId);
  if (params.schoolEnabled === true && !existing.platformEnabled) {
    throw new Error(
      'PLATFORM_LOCKED:خاصية اختبارات «مسار» غير مفعّلة لهذه المؤسسة من قِبل مدير المنصة العام بعد.'
    );
  }

  const nextRetentionDays =
    typeof params.snapshotRetentionDays === 'number'
      ? Math.max(7, Math.min(365, Math.round(params.snapshotRetentionDays)))
      : existing.snapshotRetentionDays;

  const now = new Date();
  await db
    .update(masarOrgConfigs)
    .set({
      schoolEnabled: params.schoolEnabled ?? existing.schoolEnabled,
      defaultQuestionCount: params.defaultQuestionCount ?? existing.defaultQuestionCount,
      defaultTestMode: params.defaultTestMode ?? existing.defaultTestMode,
      violationWarningLimit: params.violationWarningLimit ?? existing.violationWarningLimit,
      requireCamera: params.requireCamera ?? existing.requireCamera,
      snapshotIntervalSec: params.snapshotIntervalSec ?? existing.snapshotIntervalSec,
      requireFullscreen: params.requireFullscreen ?? existing.requireFullscreen,
      snapshotRetentionDays: nextRetentionDays,
      schoolUpdatedByUserId: params.actorUserId,
      schoolUpdatedAt: now,
      updatedAt: now,
    })
    .where(eq(masarOrgConfigs.organizationId, params.organizationId));

  // If school just enabled Masar and has no seasonal window yet, seed default active Fall window
  if (params.schoolEnabled === true) {
    const existingWin = await db
      .select({ id: masarWindows.id })
      .from(masarWindows)
      .where(eq(masarWindows.organizationId, params.organizationId))
      .limit(1);
    if (existingWin.length === 0) {
      await db.insert(masarWindows).values({
        organizationId: params.organizationId,
        academicYear: '1447-1448',
        term: 'fall',
        titleAr: 'نافذة الخريف — 1447-1448',
        status: 'active',
        startsAt: now,
        createdByUserId: params.actorUserId,
      });
    }
  }

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.school_config_updated',
    resourceType: 'masar_org_config',
    resourceId: String(params.organizationId),
    metadataJson: {
      schoolEnabled: params.schoolEnabled ?? existing.schoolEnabled,
      defaultQuestionCount: params.defaultQuestionCount ?? existing.defaultQuestionCount,
      violationWarningLimit: params.violationWarningLimit ?? existing.violationWarningLimit,
      requireCamera: params.requireCamera ?? existing.requireCamera,
      snapshotRetentionDays: nextRetentionDays,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const updated = await getMasarOrgConfig(params.organizationId);
  if (!updated) throw new Error('المؤسسة غير موجودة.');
  return updated;
}

// ============================================================================
// Seasonal Testing Windows (Fall / Winter / Spring)
// ============================================================================

export async function listMasarWindows(organizationId: number): Promise<MasarWindowDto[]> {
  const rows = await db
    .select()
    .from(masarWindows)
    .where(eq(masarWindows.organizationId, organizationId))
    .orderBy(desc(masarWindows.academicYear), asc(masarWindows.id));

  if (rows.length === 0) return [];
  const winIds = rows.map((r) => r.id);

  const [sessionCounts, attemptCounts] = await Promise.all([
    db
      .select({ windowId: masarProctorSessions.windowId, cnt: sql<number>`count(*)::int` })
      .from(masarProctorSessions)
      .where(inArray(masarProctorSessions.windowId, winIds))
      .groupBy(masarProctorSessions.windowId),
    db
      .select({ windowId: masarAttempts.windowId, cnt: sql<number>`count(*)::int` })
      .from(masarAttempts)
      .where(
        and(
          inArray(masarAttempts.windowId, winIds),
          eq(masarAttempts.status, 'completed'),
          eq(masarAttempts.isInvalidated, false)
        )
      )
      .groupBy(masarAttempts.windowId),
  ]);

  const sesMap = new Map(sessionCounts.map((s) => [s.windowId, s.cnt]));
  const attMap = new Map(attemptCounts.map((a) => [a.windowId, a.cnt]));

  return rows.map((r) => ({
    id: r.id,
    organizationId: r.organizationId,
    academicYear: r.academicYear,
    term: r.term as MasarTerm,
    termLabelAr: MASAR_TERM_LABELS[r.term as MasarTerm] ?? r.term,
    titleAr: r.titleAr,
    status: r.status as MasarWindowStatus,
    startsAt: r.startsAt ? r.startsAt.toISOString() : null,
    endsAt: r.endsAt ? r.endsAt.toISOString() : null,
    sessionsCount: sesMap.get(r.id) ?? 0,
    completedAttemptsCount: attMap.get(r.id) ?? 0,
  }));
}

export async function upsertMasarWindow(params: {
  organizationId: number;
  academicYear: string;
  term: MasarTerm;
  titleAr?: string;
  status: MasarWindowStatus;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarWindowDto> {
  const cfg = await ensureMasarConfigRow(params.organizationId);
  if (!cfg.platformEnabled) {
    throw new Error('PLATFORM_LOCKED:خاصية «مسار» غير مفعّلة لهذه المؤسسة من مدير المنصة العام.');
  }

  const resolvedTitle =
    params.titleAr?.trim() || `نافذة ${MASAR_TERM_LABELS[params.term]} — ${params.academicYear}`;
  const now = new Date();

  const [existing] = await db
    .select()
    .from(masarWindows)
    .where(
      and(
        eq(masarWindows.organizationId, params.organizationId),
        eq(masarWindows.academicYear, params.academicYear),
        eq(masarWindows.term, params.term)
      )
    )
    .limit(1);

  let rowId: number;
  if (existing) {
    await db
      .update(masarWindows)
      .set({
        titleAr: resolvedTitle,
        status: params.status,
        startsAt: params.status === 'active' && !existing.startsAt ? now : existing.startsAt,
        endsAt: params.status === 'closed' ? now : existing.endsAt,
        updatedAt: now,
      })
      .where(eq(masarWindows.id, existing.id));
    rowId = existing.id;
  } else {
    const [inserted] = await db
      .insert(masarWindows)
      .values({
        organizationId: params.organizationId,
        academicYear: params.academicYear,
        term: params.term,
        titleAr: resolvedTitle,
        status: params.status,
        startsAt: params.status === 'active' ? now : null,
        createdByUserId: params.actorUserId,
      })
      .returning();
    rowId = inserted.id;
  }

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.window_upserted',
    resourceType: 'masar_window',
    resourceId: String(rowId),
    metadataJson: { academicYear: params.academicYear, term: params.term, status: params.status },
    ipAddress: params.ipAddress ?? null,
  });

  const all = await listMasarWindows(params.organizationId);
  const found = all.find((w) => w.id === rowId);
  if (!found) throw new Error('تعذّر تحميل النافذة بعد حفظها.');
  return found;
}

// ============================================================================
// Teacher Proctor Sessions (Create, List, Rotate/Edit Passcode, Open/Close)
// ============================================================================

async function hydrateSessions(
  sessionRows: Array<typeof masarProctorSessions.$inferSelect>,
  includePasscode: boolean
): Promise<MasarProctorSessionDto[]> {
  if (sessionRows.length === 0) return [];
  const winIds = Array.from(new Set(sessionRows.map((s) => s.windowId)));
  const clsIds = Array.from(new Set(sessionRows.map((s) => s.classroomId)));
  const teacherIds = Array.from(new Set(sessionRows.map((s) => s.teacherUserId)));
  const sessionIds = sessionRows.map((s) => s.id);

  const [winRows, clsRows, teacherRows, enrollCounts, attemptRows] = await Promise.all([
    db.select().from(masarWindows).where(inArray(masarWindows.id, winIds)),
    db.select().from(classrooms).where(inArray(classrooms.id, clsIds)),
    db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, teacherIds)),
    db
      .select({ classroomId: enrollments.classroomId, cnt: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(inArray(enrollments.classroomId, clsIds))
      .groupBy(enrollments.classroomId),
    db
      .select({
        sessionId: masarAttempts.sessionId,
        status: masarAttempts.status,
      })
      .from(masarAttempts)
      .where(
        and(
          inArray(masarAttempts.sessionId, sessionIds),
          eq(masarAttempts.isInvalidated, false)
        )
      ),
  ]);

  const winMap = new Map(winRows.map((w) => [w.id, w]));
  const clsMap = new Map(clsRows.map((c) => [c.id, c]));
  const teacherMap = new Map(teacherRows.map((t) => [t.id, t.fullName]));
  const enrollMap = new Map(enrollCounts.map((e) => [e.classroomId, e.cnt]));

  const statsMap = new Map<
    number,
    { active: number; suspended: number; completed: number }
  >();
  for (const a of attemptRows) {
    const st = statsMap.get(a.sessionId) ?? { active: 0, suspended: 0, completed: 0 };
    if (a.status === 'in_progress' || a.status === 'preflight') st.active += 1;
    else if (a.status === 'suspended') st.suspended += 1;
    else if (a.status === 'completed') st.completed += 1;
    statsMap.set(a.sessionId, st);
  }

  return sessionRows.map((s) => {
    const win = winMap.get(s.windowId);
    const cls = clsMap.get(s.classroomId);
    const st = statsMap.get(s.id) ?? { active: 0, suspended: 0, completed: 0 };
    const modeMeta =
      MASAR_TEST_MODE_META[s.testMode as MasarTestMode] ?? MASAR_TEST_MODE_META.comprehensive;

    return {
      id: s.id,
      organizationId: s.organizationId,
      windowId: s.windowId,
      windowTitleAr: win?.titleAr ?? 'نافذة قياس',
      windowTerm: (win?.term as MasarTerm) ?? 'fall',
      academicYear: win?.academicYear ?? '1447-1448',
      classroomId: s.classroomId,
      classroomName: cls?.name ?? 'فصل دراسي',
      gradeLevel: cls?.gradeLevel ?? 4,
      teacherUserId: s.teacherUserId,
      teacherName: teacherMap.get(s.teacherUserId) ?? 'المعلم',
      titleAr: s.titleAr,
      testMode: s.testMode as MasarTestMode,
      testModeLabelAr: modeMeta.shortAr,
      targetQuestionCount: s.targetQuestionCount,
      ...(includePasscode ? { passcodeDisplay: s.passcodeDisplay } : {}),
      status: s.status as MasarSessionStatus,
      requireCamera: s.requireCamera,
      requireFullscreen: s.requireFullscreen,
      violationWarningLimit: s.violationWarningLimit,
      snapshotIntervalSec: s.snapshotIntervalSec,
      openedAt: s.openedAt.toISOString(),
      closedAt: s.closedAt ? s.closedAt.toISOString() : null,
      enrolledCount: enrollMap.get(s.classroomId) ?? 0,
      activeCount: st.active,
      suspendedCount: st.suspended,
      completedCount: st.completed,
    };
  });
}

export async function createMasarProctorSession(params: {
  organizationId: number;
  windowId: number;
  classroomId: number;
  titleAr?: string;
  testMode?: MasarTestMode;
  targetQuestionCount?: number;
  customPasscode?: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarProctorSessionDto> {
  const cfg = await ensureMasarConfigRow(params.organizationId);
  if (!cfg.platformEnabled) {
    throw new Error('PLATFORM_LOCKED:خاصية «مسار» غير مفعّلة لهذه المؤسسة من مدير المنصة العام.');
  }
  if (!cfg.schoolEnabled) {
    throw new Error(
      'SCHOOL_LOCKED:يلزم تفعيل خاصية اختبارات «مسار» من قِبل إدارة المدرسة أولًا قبل فتح جلسة للفصل.'
    );
  }

  const [win] = await db
    .select()
    .from(masarWindows)
    .where(
      and(eq(masarWindows.id, params.windowId), eq(masarWindows.organizationId, params.organizationId))
    )
    .limit(1);
  if (!win) throw new Error('نافذة القياس المحددة غير موجودة في هذه المؤسسة.');
  if (win.status !== 'active') {
    throw new Error('نافذة القياس المحددة مغلقة؛ يرجى اختيار نافذة نشطة.');
  }

  const [cls] = await db
    .select()
    .from(classrooms)
    .where(
      and(
        eq(classrooms.id, params.classroomId),
        eq(classrooms.organizationId, params.organizationId)
      )
    )
    .limit(1);
  if (!cls) throw new Error('الفصل الدراسي المحدد غير موجود ضمن هذه المؤسسة.');

  const resolvedMode = params.testMode ?? (cfg.defaultTestMode as MasarTestMode);
  const resolvedCount = Math.max(
    12,
    Math.min(44, params.targetQuestionCount ?? cfg.defaultQuestionCount)
  );
  const rawPasscode = params.customPasscode?.trim()
    ? normalizePasscode(params.customPasscode)
    : generateSecureSessionPasscode();
  if (rawPasscode.length < 4 || rawPasscode.length > 24) {
    throw new Error('كلمة مرور الجلسة يجب أن تتكون من 4 إلى 24 حرفًا أو رقمًا.');
  }

  const titleAr =
    params.titleAr?.trim() ||
    `جلسة مسار — ${cls.name} (${MASAR_TERM_LABELS[win.term as MasarTerm] ?? win.term})`;

  const [inserted] = await db
    .insert(masarProctorSessions)
    .values({
      organizationId: params.organizationId,
      windowId: win.id,
      classroomId: cls.id,
      teacherUserId: params.actorUserId,
      titleAr,
      testMode: resolvedMode,
      targetQuestionCount: resolvedCount,
      passcodeHash: hashSessionPasscode(rawPasscode),
      passcodeDisplay: rawPasscode,
      status: 'open',
      requireCamera: cfg.requireCamera,
      requireFullscreen: cfg.requireFullscreen,
      violationWarningLimit: cfg.violationWarningLimit,
      snapshotIntervalSec: cfg.snapshotIntervalSec,
    })
    .returning();

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.session_opened',
    resourceType: 'masar_proctor_session',
    resourceId: String(inserted.id),
    metadataJson: {
      classroomId: cls.id,
      windowId: win.id,
      testMode: resolvedMode,
      targetQuestionCount: resolvedCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const hydrated = await hydrateSessions([inserted], true);
  return hydrated[0];
}

export async function listMasarSessionsForOrg(params: {
  organizationId: number;
  onlyTeacherUserId?: number;
  includePasscode: boolean;
}): Promise<MasarProctorSessionDto[]> {
  const conditions = [eq(masarProctorSessions.organizationId, params.organizationId)];
  if (params.onlyTeacherUserId) {
    conditions.push(eq(masarProctorSessions.teacherUserId, params.onlyTeacherUserId));
  }

  const rows = await db
    .select()
    .from(masarProctorSessions)
    .where(and(...conditions))
    .orderBy(desc(masarProctorSessions.openedAt));

  return hydrateSessions(rows, params.includePasscode);
}

export async function listOpenMasarSessionsForStudent(params: {
  organizationId: number;
  studentUserId: number;
  isPreviewRole?: boolean;
}): Promise<{
  sessions: MasarProctorSessionDto[];
  myAttemptsBySession: Record<number, { attemptId: number; status: MasarAttemptStatus; finalScaleScore: number | null }>;
}> {
  const [studentRow] = await db
    .select({ id: students.id })
    .from(students)
    .where(
      and(
        eq(students.organizationId, params.organizationId),
        eq(students.userId, params.studentUserId)
      )
    )
    .limit(1);

  let classroomIds: number[] = [];
  if (studentRow) {
    const enrollRows = await db
      .select({ classroomId: enrollments.classroomId })
      .from(enrollments)
      .where(eq(enrollments.studentId, studentRow.id));
    classroomIds = enrollRows.map((e) => e.classroomId);
  }

  let sessionRows: Array<typeof masarProctorSessions.$inferSelect> = [];
  if (classroomIds.length > 0) {
    sessionRows = await db
      .select()
      .from(masarProctorSessions)
      .where(
        and(
          eq(masarProctorSessions.organizationId, params.organizationId),
          inArray(masarProctorSessions.classroomId, classroomIds),
          inArray(masarProctorSessions.status, ['open', 'paused'])
        )
      )
      .orderBy(desc(masarProctorSessions.openedAt));
  } else if (params.isPreviewRole) {
    // Allow platform/school admin previewing student view to see open sessions in the active org
    sessionRows = await db
      .select()
      .from(masarProctorSessions)
      .where(
        and(
          eq(masarProctorSessions.organizationId, params.organizationId),
          inArray(masarProctorSessions.status, ['open', 'paused'])
        )
      )
      .orderBy(desc(masarProctorSessions.openedAt));
  }

  const hydrated = await hydrateSessions(sessionRows, false);
  const myAttemptRows = await db
    .select({
      id: masarAttempts.id,
      sessionId: masarAttempts.sessionId,
      status: masarAttempts.status,
      finalScaleScore: masarAttempts.finalScaleScore,
      attemptNumber: masarAttempts.attemptNumber,
    })
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId),
        eq(masarAttempts.isInvalidated, false)
      )
    )
    .orderBy(asc(masarAttempts.attemptNumber));

  const myAttemptsBySession: Record<
    number,
    { attemptId: number; status: MasarAttemptStatus; finalScaleScore: number | null }
  > = {};
  for (const a of myAttemptRows) {
    myAttemptsBySession[a.sessionId] = {
      attemptId: a.id,
      status: a.status as MasarAttemptStatus,
      finalScaleScore: a.finalScaleScore,
    };
  }

  return { sessions: hydrated, myAttemptsBySession };
}

export async function updateMasarSessionPasscode(params: {
  organizationId: number;
  sessionId: number;
  customPasscode?: string;
  rotateRandom?: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarProctorSessionDto> {
  const [session] = await db
    .select()
    .from(masarProctorSessions)
    .where(
      and(
        eq(masarProctorSessions.id, params.sessionId),
        eq(masarProctorSessions.organizationId, params.organizationId)
      )
    )
    .limit(1);
  if (!session) throw new Error('جلسة الاختبار غير موجودة.');

  const nextCode =
    params.customPasscode && params.customPasscode.trim().length > 0
      ? normalizePasscode(params.customPasscode)
      : generateSecureSessionPasscode();

  if (nextCode.length < 4 || nextCode.length > 24) {
    throw new Error('كلمة مرور الجلسة يجب أن تتكون من 4 إلى 24 حرفًا أو رقمًا.');
  }

  const now = new Date();
  const [updated] = await db
    .update(masarProctorSessions)
    .set({
      passcodeHash: hashSessionPasscode(nextCode),
      passcodeDisplay: nextCode,
      passcodeUpdatedAt: now,
      updatedAt: now,
    })
    .where(eq(masarProctorSessions.id, session.id))
    .returning();

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.session_passcode_updated',
    resourceType: 'masar_proctor_session',
    resourceId: String(session.id),
    metadataJson: { rotatedRandomly: Boolean(params.rotateRandom) },
    ipAddress: params.ipAddress ?? null,
  });

  const hydrated = await hydrateSessions([updated], true);
  return hydrated[0];
}

export async function updateMasarSessionStatus(params: {
  organizationId: number;
  sessionId: number;
  status: MasarSessionStatus;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<MasarProctorSessionDto> {
  const [session] = await db
    .select()
    .from(masarProctorSessions)
    .where(
      and(
        eq(masarProctorSessions.id, params.sessionId),
        eq(masarProctorSessions.organizationId, params.organizationId)
      )
    )
    .limit(1);
  if (!session) throw new Error('جلسة الاختبار غير موجودة.');

  const now = new Date();
  const [updated] = await db
    .update(masarProctorSessions)
    .set({
      status: params.status,
      closedAt: params.status === 'closed' ? now : null,
      updatedAt: now,
    })
    .where(eq(masarProctorSessions.id, session.id))
    .returning();

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: `masar.session_${params.status}`,
    resourceType: 'masar_proctor_session',
    resourceId: String(session.id),
    metadataJson: { status: params.status },
    ipAddress: params.ipAddress ?? null,
  });

  emitMasarLiveSessionEvent({
    sessionId: session.id,
    organizationId: params.organizationId,
    type: 'session_status_changed',
  });

  if (params.status === 'closed') {
    void purgeExpiredMasarSnapshots({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      ipAddress: params.ipAddress ?? null,
      silentIfZero: true,
    }).catch(() => {});
  }

  const hydrated = await hydrateSessions([updated], true);
  return hydrated[0];
}

// ============================================================================
// Teacher Live Proctoring Radar & Unlock / Terminate Controls
// ============================================================================

export async function getLiveMasarSessionRadar(params: {
  organizationId: number;
  sessionId: number;
}): Promise<MasarLiveSessionDetailDto | null> {
  const [sessionRow] = await db
    .select()
    .from(masarProctorSessions)
    .where(
      and(
        eq(masarProctorSessions.id, params.sessionId),
        eq(masarProctorSessions.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!sessionRow) return null;
  const [hydratedSession] = await hydrateSessions([sessionRow], true);

  const [enrolledRows, attemptRows, eventRows, snapshotRows] = await Promise.all([
    db
      .select({
        studentProfileId: students.id,
        studentUserId: users.id,
        studentName: users.fullName,
        studentEmail: users.email,
        gradeLevel: students.gradeLevel,
      })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .innerJoin(users, eq(users.id, students.userId))
      .where(eq(enrollments.classroomId, sessionRow.classroomId))
      .orderBy(asc(users.fullName)),
    db
      .select({
        attempt: masarAttempts,
        studentName: users.fullName,
        studentEmail: users.email,
      })
      .from(masarAttempts)
      .innerJoin(users, eq(users.id, masarAttempts.studentUserId))
      .where(eq(masarAttempts.sessionId, sessionRow.id))
      .orderBy(desc(masarAttempts.attemptNumber), desc(masarAttempts.id)),
    db
      .select({
        event: masarIntegrityEvents,
        studentName: users.fullName,
      })
      .from(masarIntegrityEvents)
      .innerJoin(users, eq(users.id, masarIntegrityEvents.studentUserId))
      .where(eq(masarIntegrityEvents.sessionId, sessionRow.id))
      .orderBy(desc(masarIntegrityEvents.createdAt))
      .limit(60),
    db
      .select()
      .from(masarCameraSnapshots)
      .where(eq(masarCameraSnapshots.sessionId, sessionRow.id))
      .orderBy(desc(masarCameraSnapshots.capturedAt))
      .limit(120),
  ]);

  const latestSnapByAttempt = new Map<number, MasarSnapshotDto>();
  for (const snap of snapshotRows) {
    if (!latestSnapByAttempt.has(snap.attemptId)) {
      latestSnapByAttempt.set(snap.attemptId, {
        id: snap.id,
        triggerType: snap.triggerType as 'entry' | 'periodic' | 'violation',
        imageDataUrl: snap.imageDataUrl,
        brightnessScore: snap.brightnessScore,
        isDarkFrame: snap.isDarkFrame,
        capturedAt: snap.capturedAt.toISOString(),
      });
    }
  }

  const eventsDto: MasarIntegrityEventDto[] = eventRows.map(({ event, studentName }) => {
    const meta = MASAR_INTEGRITY_EVENT_LABELS[event.eventType as MasarIntegrityEventType];
    return {
      id: event.id,
      attemptId: event.attemptId,
      studentName,
      eventType: event.eventType as MasarIntegrityEventType,
      eventLabelAr: meta?.labelAr ?? event.eventType,
      severity: event.severity as 'info' | 'warning' | 'critical',
      detailAr: event.detailAr,
      actionTaken: event.actionTaken as MasarIntegrityEventDto['actionTaken'],
      createdAt: event.createdAt.toISOString(),
    };
  });

  const eventsByAttempt = new Map<number, MasarIntegrityEventDto[]>();
  for (const ev of eventsDto) {
    const arr = eventsByAttempt.get(ev.attemptId) ?? [];
    if (arr.length < 5) arr.push(ev);
    eventsByAttempt.set(ev.attemptId, arr);
  }

  // Pick each student's latest NON-invalidated attempt first (fallback to latest invalidated if awaiting re-entry)
  const attemptByUser = new Map<number, (typeof attemptRows)[number]>();
  for (const r of attemptRows) {
    const prev = attemptByUser.get(r.attempt.studentUserId);
    if (!prev || (prev.attempt.isInvalidated && !r.attempt.isInvalidated)) {
      attemptByUser.set(r.attempt.studentUserId, r);
    }
  }
  const radarStudents: MasarLiveStudentRadarDto[] = [];
  const seenUsers = new Set<number>();

  for (const en of enrolledRows) {
    seenUsers.add(en.studentUserId);
    const hit = attemptByUser.get(en.studentUserId);
    if (hit && !hit.attempt.isInvalidated) {
      const a = hit.attempt;
      radarStudents.push({
        attemptId: a.id,
        studentUserId: en.studentUserId,
        studentName: en.studentName,
        studentEmail: en.studentEmail,
        gradeLevel: a.gradeLevel,
        status: a.status as MasarAttemptStatus,
        answeredCount: a.answeredCount,
        targetQuestionCount: a.targetQuestionCount,
        currentScaleScore: a.currentScaleScore,
        finalScaleScore: a.finalScaleScore,
        violationCount: a.violationCount,
        suspendCount: a.suspendCount,
        rapidGuessCount: a.rapidGuessCount,
        rapidGuessFlag: a.rapidGuessFlag,
        cameraVerified: a.cameraVerified,
        cameraActive: a.cameraActive,
        fullscreenActive: a.fullscreenActive,
        suspendedReasonAr: a.suspendedReasonAr,
        attemptNumber: a.attemptNumber,
        isInvalidated: a.isInvalidated,
        retestRequested: Boolean(a.retestRequestedAt),
        retestRequestNoteAr: a.retestRequestNoteAr,
        lastHeartbeatAt: a.lastHeartbeatAt ? a.lastHeartbeatAt.toISOString() : null,
        latestSnapshot: latestSnapByAttempt.get(a.id) ?? null,
        recentEvents: eventsByAttempt.get(a.id) ?? [],
      });
    } else {
      radarStudents.push({
        attemptId: null,
        studentUserId: en.studentUserId,
        studentName: en.studentName,
        studentEmail: en.studentEmail,
        gradeLevel: en.gradeLevel,
        status: 'not_joined',
        answeredCount: 0,
        targetQuestionCount: sessionRow.targetQuestionCount,
        currentScaleScore: null,
        finalScaleScore: null,
        violationCount: 0,
        suspendCount: 0,
        rapidGuessCount: 0,
        rapidGuessFlag: false,
        cameraVerified: false,
        cameraActive: false,
        fullscreenActive: false,
        suspendedReasonAr: hit?.attempt.isInvalidated
          ? 'تم إلغاء المحاولة السابقة — بانتظار دخول الطالب لإعادة الاختبار.'
          : null,
        attemptNumber: hit ? hit.attempt.attemptNumber + 1 : 1,
        isInvalidated: false,
        retestRequested: false,
        retestRequestNoteAr: null,
        lastHeartbeatAt: null,
        latestSnapshot: null,
        recentEvents: [],
      });
    }
  }

  // Include any preview/non-enrolled participant who joined via passcode
  for (const [studentUserId, { attempt: a, studentName, studentEmail }] of attemptByUser.entries()) {
    if (seenUsers.has(studentUserId) || a.isInvalidated) continue;
    radarStudents.push({
      attemptId: a.id,
      studentUserId: a.studentUserId,
      studentName,
      studentEmail,
      gradeLevel: a.gradeLevel,
      status: a.status as MasarAttemptStatus,
      answeredCount: a.answeredCount,
      targetQuestionCount: a.targetQuestionCount,
      currentScaleScore: a.currentScaleScore,
      finalScaleScore: a.finalScaleScore,
      violationCount: a.violationCount,
      suspendCount: a.suspendCount,
      rapidGuessCount: a.rapidGuessCount,
      rapidGuessFlag: a.rapidGuessFlag,
      cameraVerified: a.cameraVerified,
      cameraActive: a.cameraActive,
      fullscreenActive: a.fullscreenActive,
      suspendedReasonAr: a.suspendedReasonAr,
      attemptNumber: a.attemptNumber,
      isInvalidated: a.isInvalidated,
      retestRequested: Boolean(a.retestRequestedAt),
      retestRequestNoteAr: a.retestRequestNoteAr,
      lastHeartbeatAt: a.lastHeartbeatAt ? a.lastHeartbeatAt.toISOString() : null,
      latestSnapshot: latestSnapByAttempt.get(a.id) ?? null,
      recentEvents: eventsByAttempt.get(a.id) ?? [],
    });
  }

  // Sort: suspended first (urgent attention), then in_progress, then preflight, then completed, then not_joined
  const orderWeight: Record<string, number> = {
    suspended: 0,
    in_progress: 1,
    preflight: 2,
    completed: 3,
    terminated: 4,
    not_joined: 5,
  };
  radarStudents.sort((a, b) => (orderWeight[a.status] ?? 9) - (orderWeight[b.status] ?? 9));

  return {
    session: hydratedSession,
    students: radarStudents,
    recentEvents: eventsDto.slice(0, 30),
  };
}

export async function listSnapshotsForAttempt(params: {
  organizationId: number;
  attemptId: number;
}): Promise<MasarSnapshotDto[]> {
  const rows = await db
    .select()
    .from(masarCameraSnapshots)
    .where(
      and(
        eq(masarCameraSnapshots.organizationId, params.organizationId),
        eq(masarCameraSnapshots.attemptId, params.attemptId)
      )
    )
    .orderBy(desc(masarCameraSnapshots.capturedAt))
    .limit(12);

  return rows.map((r) => ({
    id: r.id,
    triggerType: r.triggerType as 'entry' | 'periodic' | 'violation',
    imageDataUrl: r.imageDataUrl,
    brightnessScore: r.brightnessScore,
    isDarkFrame: r.isDarkFrame,
    capturedAt: r.capturedAt.toISOString(),
  }));
}

export async function applyProctorDecisionOnAttempt(params: {
  organizationId: number;
  attemptId: number;
  action: 'resume' | 'terminate';
  noteAr?: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{ attemptId: number; status: MasarAttemptStatus }> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!attempt) throw new Error('محاولة الطالب غير موجودة ضمن هذه المؤسسة.');
  if (attempt.status === 'completed') {
    throw new Error('المحاولة مكتملة بالفعل ولا يمكن تعديل حالتها.');
  }

  const now = new Date();
  const nextStatus: MasarAttemptStatus =
    params.action === 'resume' ? 'in_progress' : 'terminated';

  await db
    .update(masarAttempts)
    .set({
      status: nextStatus,
      suspendedReasonAr: params.action === 'resume' ? null : params.noteAr || 'أُغلقت الجلسة بقرار المعلم.',
      resumedByUserId: params.action === 'resume' ? params.actorUserId : attempt.resumedByUserId,
      resumedAt: params.action === 'resume' ? now : attempt.resumedAt,
      completedAt: params.action === 'terminate' ? now : attempt.completedAt,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id));

  await db.insert(masarIntegrityEvents).values({
    organizationId: params.organizationId,
    sessionId: attempt.sessionId,
    attemptId: attempt.id,
    studentUserId: attempt.studentUserId,
    eventType: params.action === 'resume' ? 'teacher_resumed' : 'teacher_terminated',
    severity: params.action === 'resume' ? 'info' : 'critical',
    detailAr:
      params.noteAr?.trim() ||
      (params.action === 'resume'
        ? 'سمح المعلم للطالب باستئناف الاختبار بعد التحقق.'
        : 'أنهى المعلم محاولة الطالب وأغلق الاختبار.'),
    actionTaken: params.action === 'resume' ? 'resumed' : 'terminated',
    actorUserId: params.actorUserId,
  });

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.action === 'resume' ? 'masar.attempt_resumed' : 'masar.attempt_terminated',
    resourceType: 'masar_attempt',
    resourceId: String(attempt.id),
    metadataJson: { studentUserId: attempt.studentUserId, noteAr: params.noteAr ?? null },
    ipAddress: params.ipAddress ?? null,
  });

  emitMasarLiveSessionEvent({
    sessionId: attempt.sessionId,
    organizationId: params.organizationId,
    type: 'proctor_decision',
    attemptId: attempt.id,
    studentUserId: attempt.studentUserId,
  });

  return { attemptId: attempt.id, status: nextStatus };
}

// ============================================================================
// Adaptive CAT Engine: Attempt Summary Builder, Item Selection & Grading
// ============================================================================

async function buildAttemptSummaryDto(
  attemptRow: typeof masarAttempts.$inferSelect
): Promise<MasarAttemptSummaryDto> {
  const [[sessionRow], [winRow], prevCompleted] = await Promise.all([
    db
      .select()
      .from(masarProctorSessions)
      .where(eq(masarProctorSessions.id, attemptRow.sessionId))
      .limit(1),
    db
      .select()
      .from(masarWindows)
      .where(eq(masarWindows.id, attemptRow.windowId))
      .limit(1),
    db
      .select({ finalScaleScore: masarAttempts.finalScaleScore })
      .from(masarAttempts)
      .where(
        and(
          eq(masarAttempts.studentUserId, attemptRow.studentUserId),
          eq(masarAttempts.organizationId, attemptRow.organizationId),
          eq(masarAttempts.status, 'completed'),
          eq(masarAttempts.isInvalidated, false),
          ne(masarAttempts.id, attemptRow.id)
        )
      )
      .orderBy(desc(masarAttempts.completedAt))
      .limit(1),
  ]);

  const mode = (attemptRow.testMode as MasarTestMode) ?? 'comprehensive';
  const modeMeta = MASAR_TEST_MODE_META[mode] ?? MASAR_TEST_MODE_META.comprehensive;
  const domainScoresRaw = attemptRow.domainScoresJson ?? {};
  const domainScores = modeMeta.domains.map((dc) => {
    const entry = domainScoresRaw[dc];
    return {
      domainCode: dc,
      labelAr: entry?.labelAr ?? MASAR_DOMAIN_META[dc].labelAr,
      score: entry?.score ?? attemptRow.currentScaleScore,
      answered: entry?.answered ?? 0,
      correct: entry?.correct ?? 0,
    };
  });

  const prevScore = prevCompleted[0]?.finalScaleScore ?? null;
  const effectiveScore = attemptRow.finalScaleScore ?? attemptRow.currentScaleScore;
  const observedGrowth =
    attemptRow.status === 'completed' && prevScore !== null
      ? effectiveScore - prevScore
      : null;
  const band =
    attemptRow.percentileRank !== null
      ? classifyMasarAchievementBand(attemptRow.percentileRank).labelAr
      : null;

  return {
    id: attemptRow.id,
    sessionId: attemptRow.sessionId,
    sessionTitleAr: sessionRow?.titleAr ?? 'جلسة مسار',
    windowId: attemptRow.windowId,
    windowTitleAr: winRow?.titleAr ?? 'نافذة قياس',
    academicYear: winRow?.academicYear ?? '1447-1448',
    term: (winRow?.term as MasarTerm) ?? 'fall',
    testMode: mode,
    testModeLabelAr: modeMeta.labelAr,
    gradeLevel: attemptRow.gradeLevel,
    status: attemptRow.status as MasarAttemptStatus,
    targetQuestionCount: attemptRow.targetQuestionCount,
    answeredCount: attemptRow.answeredCount,
    correctCount: attemptRow.correctCount,
    currentScaleScore: attemptRow.currentScaleScore,
    finalScaleScore: attemptRow.finalScaleScore,
    sem: Number((attemptRow.semTenths / 10).toFixed(1)),
    percentileRank: attemptRow.percentileRank,
    achievementBandLabelAr: band,
    projectedGrowth: attemptRow.projectedGrowth,
    observedGrowth,
    rapidGuessCount: attemptRow.rapidGuessCount,
    rapidGuessFlag: attemptRow.rapidGuessFlag,
    violationCount: attemptRow.violationCount,
    suspendCount: attemptRow.suspendCount,
    suspendedReasonAr: attemptRow.suspendedReasonAr,
    requireCamera: sessionRow?.requireCamera ?? true,
    requireFullscreen: sessionRow?.requireFullscreen ?? true,
    violationWarningLimit: sessionRow?.violationWarningLimit ?? 2,
    snapshotIntervalSec: sessionRow?.snapshotIntervalSec ?? 45,
    domainScores,
    readySkills: attemptRow.readySkillsJson ?? [],
    attemptNumber: attemptRow.attemptNumber,
    isInvalidated: attemptRow.isInvalidated,
    invalidationCategory: (attemptRow.invalidationCategory as MasarInvalidationCategory | null) ?? null,
    invalidationReasonAr: attemptRow.invalidationReasonAr ?? null,
    retestRequested: Boolean(attemptRow.retestRequestedAt),
    retestRequestNoteAr: attemptRow.retestRequestNoteAr ?? null,
    startedAt: attemptRow.startedAt ? attemptRow.startedAt.toISOString() : null,
    completedAt: attemptRow.completedAt ? attemptRow.completedAt.toISOString() : null,
  };
}

async function hydrateServedQuestion(
  attemptItem: typeof masarAttemptItems.$inferSelect,
  totalQuestions: number,
  gradeLevel: number
): Promise<MasarServedQuestionDto> {
  const [[qRow], optRows, [skillSubjectRow], passageContext] = await Promise.all([
    db.select().from(questions).where(eq(questions.id, attemptItem.questionId)).limit(1),
    db
      .select({
        optionKey: questionOptions.optionKey,
        optionText: questionOptions.optionText,
        sortOrder: questionOptions.sortOrder,
      })
      .from(questionOptions)
      .where(eq(questionOptions.questionId, attemptItem.questionId))
      .orderBy(asc(questionOptions.sortOrder)),
    db
      .select({ subjectCode: subjects.code })
      .from(skills)
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .where(eq(skills.id, attemptItem.skillId))
      .limit(1),
    hydratePassageContextForAttemptItem({
      passageId: attemptItem.passageId ?? null,
      questionId: attemptItem.questionId,
    }),
  ]);

  if (!qRow) throw new Error('تعذّر تحميل نص السؤال المختار من بنك الأسئلة.');

  let classificationMeta:
    | {
        categories: Array<{ key: string; label: string }>;
        items: Array<{ key: string; text: string }>;
      }
    | undefined;

  if (qRow.questionType === 'classification' && qRow.answerKeyJson) {
    const ak = qRow.answerKeyJson as {
      categories?: Array<{ key: string; label: string }>;
      items?: Array<{ key: string; text: string }>;
    };
    if (Array.isArray(ak.categories) && Array.isArray(ak.items)) {
      classificationMeta = {
        categories: ak.categories.map((c) => ({ key: String(c.key), label: String(c.label) })),
        items: ak.items.map((it) => ({ key: String(it.key), text: String(it.text) })),
      };
    }
  }

  const domainCode = attemptItem.domainCode as MasarDomainCode;
  const subjectCode = skillSubjectRow?.subjectCode ?? '';
  const cleanOptions = optRows.map((o) => ({ optionKey: o.optionKey, optionText: o.optionText }));
  const audio = buildMasarQuestionAudioMeta({
    subjectCode,
    gradeLevel,
    questionText: qRow.questionText,
    questionType: qRow.questionType,
    options: cleanOptions,
    classificationMeta,
    playCount: attemptItem.audioPlayCount ?? 0,
  });

  return {
    attemptItemId: attemptItem.id,
    itemOrder: attemptItem.itemOrder,
    totalQuestions,
    domainCode,
    domainLabelAr: MASAR_DOMAIN_META[domainCode]?.labelAr ?? domainCode,
    subjectCode: subjectCode || undefined,
    questionId: qRow.id,
    questionType: qRow.questionType as MasarServedQuestionDto['questionType'],
    questionText: qRow.questionText,
    // Strictly strip isCorrect & feedbackText so answer keys never reach the client!
    options: cleanOptions,
    classificationMeta,
    audio,
    passage: passageContext,
  };
}

async function selectOrGetCurrentMasarQuestion(
  attemptRow: typeof masarAttempts.$inferSelect
): Promise<MasarServedQuestionDto | null> {
  if (attemptRow.status !== 'in_progress') return null;

  // Check if there is already an unanswered item served for this attempt
  const existingItems = await db
    .select()
    .from(masarAttemptItems)
    .where(eq(masarAttemptItems.attemptId, attemptRow.id))
    .orderBy(asc(masarAttemptItems.itemOrder));

  const pendingItem = existingItems.find((it) => it.answeredAt === null);
  if (pendingItem) {
    return hydrateServedQuestion(pendingItem, attemptRow.targetQuestionCount, attemptRow.gradeLevel);
  }

  if (existingItems.length >= attemptRow.targetQuestionCount) {
    return null;
  }

  // Pick the domain with the highest remaining deficit under the stage-specific
  // developmental blueprint (Grades 1-3, 4-6, 7-9, 10-12)
  const mode = (attemptRow.testMode as MasarTestMode) ?? 'comprehensive';
  const modeMeta = MASAR_TEST_MODE_META[mode] ?? MASAR_TEST_MODE_META.comprehensive;
  const studentGrade = Math.max(1, Math.min(12, attemptRow.gradeLevel || 4));
  const domainCounts: Partial<Record<MasarDomainCode, number>> = {};
  for (const dc of modeMeta.domains) domainCounts[dc] = 0;
  for (const it of existingItems) {
    const dc = it.domainCode as MasarDomainCode;
    if (dc in domainCounts) {
      domainCounts[dc] = (domainCounts[dc] ?? 0) + 1;
    }
  }
  const orderedDomains = orderMasarDomainsByBlueprintDeficit({
    gradeLevel: studentGrade,
    mode,
    targetQuestionCount: attemptRow.targetQuestionCount,
    domainCounts,
  });

  // Developmental Age-Appropriateness Envelope (MAP-style Content Guardrail)
  const nextOrder = existingItems.length + 1;
  const envelope = getMasarGradeEnvelope(studentGrade, attemptRow.currentScaleScore);
  const excludedSubjects = new Set(envelope.excludedSubjectCodes);

  // Exclude all questionIds already seen by this student across attempts in this org
  const priorSeenRows = await db
    .select({ questionId: masarAttemptItems.questionId })
    .from(masarAttemptItems)
    .innerJoin(masarAttempts, eq(masarAttempts.id, masarAttemptItems.attemptId))
    .where(
      and(
        eq(masarAttempts.studentUserId, attemptRow.studentUserId),
        eq(masarAttempts.organizationId, attemptRow.organizationId)
      )
    );
  const seenSet = new Set(priorSeenRows.map((r) => r.questionId));
  for (const it of existingItems) seenSet.add(it.questionId);

  // Stage D: PIRLS/PISA Extended Reading Passage Testlet Sequencing
  // Continues an active multi-question reading passage OR launches a new age-appropriate passage
  // when Reading is due, keeping every item calibrated on the 140-260 Rasch scale.
  const gradeNormForTestlet = getGradeNorm(studentGrade, 'fall');
  const rawThetaForTestlet = attemptRow.currentScaleScore;
  const targetThetaForTestlet =
    nextOrder <= 3
      ? Math.max(
          gradeNormForTestlet.fallMean - 10,
          Math.min(gradeNormForTestlet.fallMean + 6, rawThetaForTestlet)
        )
      : rawThetaForTestlet;

  const passagePick = await selectNextMasarPassageItemForAttempt({
    attemptRow,
    existingItems,
    seenQuestionIds: seenSet,
    envelope,
    targetTheta: targetThetaForTestlet,
    orderedDomains,
  });

  if (passagePick) {
    const [createdPassageItem] = await db
      .insert(masarAttemptItems)
      .values({
        attemptId: attemptRow.id,
        questionId: passagePick.questionId,
        skillId: passagePick.skillId,
        domainCode: passagePick.domainCode,
        itemOrder: nextOrder,
        calibratedScale: passagePick.calibratedScale,
        thetaBefore: rawThetaForTestlet,
        passageId: passagePick.passageId,
        passageItemOrder: passagePick.passageItemOrder,
      })
      .returning();

    return hydrateServedQuestion(
      createdPassageItem,
      attemptRow.targetQuestionCount,
      attemptRow.gradeLevel
    );
  }

  // Exclude passage-bound questions from standalone CAT selection so they never appear without their passage
  const passageBoundQuestionIds = await getPassageBoundQuestionIdSet();

  const filterAllowedSubjectCodes = (codes: string[]) =>
    codes.filter((code) => !excludedSubjects.has(code));

  const queryAgeFilteredPool = async (opts: {
    subjectCodes: string[];
    gradeBands: string[];
    maxSkillMinGrade: number;
    minSkillMaxGrade: number;
  }) => {
    if (opts.subjectCodes.length === 0 || opts.gradeBands.length === 0) return [];
    const rows = await db
      .select({
        id: questions.id,
        skillId: questions.skillId,
        questionType: questions.questionType,
        difficultyLevel: questions.difficultyLevel,
        gradeBand: questions.gradeBand,
        promptLength: sql<number>`char_length(${questions.questionText})`.as('prompt_length'),
        skillMinGrade: skills.minGrade,
        skillMaxGrade: skills.maxGrade,
        subjectCode: subjects.code,
      })
      .from(questions)
      .innerJoin(skills, eq(skills.id, questions.skillId))
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .where(
        and(
          eq(questions.reviewStatus, 'approved'),
          eq(questions.publishStatus, 'published'),
          inArray(questions.questionType, [...MASAR_OBJECTIVE_TYPES]),
          inArray(subjects.code, opts.subjectCodes),
          inArray(questions.gradeBand, opts.gradeBands),
          lte(skills.minGrade, opts.maxSkillMinGrade),
          gte(skills.maxGrade, opts.minSkillMaxGrade)
        )
      );
    return rows.filter((c) => !seenSet.has(c.id) && !passageBoundQuestionIds.has(c.id));
  };

  const allModeAllowedSubjects = filterAllowedSubjectCodes(
    modeMeta.domains.flatMap((d) => MASAR_DOMAIN_META[d].subjectCodes)
  );

  // Tier 1 & Tier 2: Walk domains in stage-blueprint priority order to honor exact
  // developmental weights without ever breaking the student's age-appropriate ceiling
  let unseen: Awaited<ReturnType<typeof queryAgeFilteredPool>> = [];
  for (const candidateDomain of orderedDomains) {
    const allowedSubjects = filterAllowedSubjectCodes(
      MASAR_DOMAIN_META[candidateDomain].subjectCodes
    );
    if (allowedSubjects.length === 0) continue;

    // Tier 1: Strict primary developmental band + target domain
    unseen = await queryAgeFilteredPool({
      subjectCodes: allowedSubjects,
      gradeBands: envelope.primaryGradeBands,
      maxSkillMinGrade: envelope.strictMaxSkillMinGrade,
      minSkillMaxGrade: envelope.minSkillMaxGrade,
    });
    if (unseen.length > 0) break;

    // Tier 2: Hard-capped developmental envelope + target domain
    unseen = await queryAgeFilteredPool({
      subjectCodes: allowedSubjects,
      gradeBands: envelope.hardAllowedGradeBands,
      maxSkillMinGrade: envelope.hardMaxSkillMinGrade,
      minSkillMaxGrade: Math.max(1, envelope.minSkillMaxGrade - 1),
    });
    if (unseen.length > 0) break;
  }

  // Tier 3: Keep STRICT age envelope across all allowed mode domains
  if (unseen.length === 0) {
    unseen = await queryAgeFilteredPool({
      subjectCodes: allModeAllowedSubjects,
      gradeBands: envelope.hardAllowedGradeBands,
      maxSkillMinGrade: envelope.hardMaxSkillMinGrade,
      minSkillMaxGrade: 1,
    });
  }

  // Tier 4: Safety net only if student exhausted every unseen item in their age bands
  // Still enforces hard skill.min_grade ceiling (studentGrade + 1)
  if (unseen.length === 0) {
    unseen = await queryAgeFilteredPool({
      subjectCodes: allModeAllowedSubjects.length > 0 ? allModeAllowedSubjects : ['RD', 'WR', 'SP', 'GR'],
      gradeBands: ['1-3', '4-6', '7-9', '10-12'],
      maxSkillMinGrade: Math.min(12, studentGrade + 1),
      minSkillMaxGrade: 1,
    });
  }

  if (unseen.length === 0) {
    return null;
  }

  // Phase 2: Overlay empirically calibrated effectiveScale when available from masar_item_calibrations
  const unseenIds = unseen.map((c) => c.id);
  const empiricalRows =
    unseenIds.length > 0
      ? await db
          .select({
            questionId: masarItemCalibrations.questionId,
            effectiveScale: masarItemCalibrations.effectiveScale,
            calibrationStatus: masarItemCalibrations.calibrationStatus,
          })
          .from(masarItemCalibrations)
          .where(inArray(masarItemCalibrations.questionId, unseenIds))
      : [];
  const empiricalMap = new Map(empiricalRows.map((r) => [r.questionId, r]));

  // Warm-up anchoring on items 1..3: keep initial target close to grade norm so young learners
  // begin with clear, confidence-building grade-level questions before full adaptive divergence
  const gradeNorm = getGradeNorm(studentGrade, 'fall');
  const rawTheta = attemptRow.currentScaleScore;
  const targetTheta =
    nextOrder <= 3
      ? Math.max(gradeNorm.fallMean - 10, Math.min(gradeNorm.fallMean + 6, rawTheta))
      : rawTheta;

  const scored = unseen
    .map((c) => {
      const emp = empiricalMap.get(c.id);
      const calibrated =
        emp?.effectiveScale ??
        calibrateQuestionMasarScale({
          gradeBand: c.gradeBand,
          difficultyLevel: c.difficultyLevel,
          questionType: c.questionType,
          skillMinGrade: c.skillMinGrade,
          skillMaxGrade: c.skillMaxGrade,
        });
      const dist = scoreMasarCandidateFit({
        calibratedScale: calibrated,
        targetTheta,
        studentGrade,
        itemOrder: nextOrder,
        gradeBand: c.gradeBand,
        difficultyLevel: c.difficultyLevel,
        questionType: c.questionType,
        skillMinGrade: c.skillMinGrade,
        skillMaxGrade: c.skillMaxGrade,
        promptLength: Number(c.promptLength ?? 120),
        envelope,
        isFlaggedLowDisc: emp?.calibrationStatus === 'flagged_low_disc',
      });
      return {
        ...c,
        calibrated,
        dist,
      };
    })
    .sort((a, b) => a.dist - b.dist);

  const poolWindow = scored.slice(0, Math.min(6, scored.length));
  const picked = poolWindow[crypto.randomInt(poolWindow.length)];
  const resolvedDomain = mapSubjectToMasarDomain(picked.subjectCode);

  const [createdItem] = await db
    .insert(masarAttemptItems)
    .values({
      attemptId: attemptRow.id,
      questionId: picked.id,
      skillId: picked.skillId,
      domainCode: resolvedDomain,
      itemOrder: nextOrder,
      calibratedScale: picked.calibrated,
      thetaBefore: rawTheta,
    })
    .returning();

  return hydrateServedQuestion(createdItem, attemptRow.targetQuestionCount, attemptRow.gradeLevel);
}

export async function joinMasarSessionWithPasscode(params: {
  organizationId: number;
  sessionId: number;
  studentUserId: number;
  passcode: string;
  isPreviewRole?: boolean;
}): Promise<MasarStudentJoinResponseDto> {
  const cfg = await ensureMasarConfigRow(params.organizationId);
  if (!cfg.platformEnabled || !cfg.schoolEnabled) {
    throw new Error('MASAR_DISABLED:خاصية اختبارات «مسار» غير مفعّلة حاليًا لهذه المدرسة.');
  }

  const [session] = await db
    .select()
    .from(masarProctorSessions)
    .where(
      and(
        eq(masarProctorSessions.id, params.sessionId),
        eq(masarProctorSessions.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!session) throw new Error('SESSION_NOT_FOUND:جلسة الاختبار غير موجودة.');
  if (session.status === 'closed') {
    throw new Error('SESSION_CLOSED:تم إغلاق جلسة الاختبار من قِبل المعلم.');
  }

  // Verify passcode using timing-safe scrypt comparison
  const passcodeValid = verifySessionPasscode(params.passcode, session.passcodeHash);
  if (!passcodeValid) {
    throw new Error('INVALID_PASSCODE:كلمة مرور دخول الجلسة غير صحيحة؛ يرجى التأكد من الرمز المعطى من المعلم.');
  }

  // Check classroom enrollment unless previewing as admin/teacher
  const [studentRow] = await db
    .select()
    .from(students)
    .where(
      and(
        eq(students.organizationId, params.organizationId),
        eq(students.userId, params.studentUserId)
      )
    )
    .limit(1);

  if (studentRow && !params.isPreviewRole) {
    const [enr] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.classroomId, session.classroomId),
          eq(enrollments.studentId, studentRow.id)
        )
      )
      .limit(1);
    if (!enr) {
      throw new Error('NOT_ENROLLED:أنت غير مسجّل في الفصل الدراسي الخاص بهذه الجلسة.');
    }
  }

  // Check existing attempts for this (session, student) ordered by latest attemptNumber
  const priorSessionAttempts = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.sessionId, session.id),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .orderBy(desc(masarAttempts.attemptNumber));

  // Resume active/completed NON-invalidated attempt if present; otherwise open a fresh re-test attempt!
  const activeValidAttempt = priorSessionAttempts.find((a) => !a.isInvalidated);
  const maxAttemptNumber = priorSessionAttempts.reduce(
    (max, a) => Math.max(max, a.attemptNumber),
    0
  );

  let attemptRow = activeValidAttempt;
  if (!attemptRow) {
    const [[win], [cls]] = await Promise.all([
      db.select().from(masarWindows).where(eq(masarWindows.id, session.windowId)).limit(1),
      db.select().from(classrooms).where(eq(classrooms.id, session.classroomId)).limit(1),
    ]);
    // Prioritize the classroom's declared grade level so sessions created for a specific grade
    // (e.g. الرابع الابتدائي) always run on that exact developmental age baseline.
    const gradeLevel = cls?.gradeLevel ?? studentRow?.gradeLevel ?? 4;
    const startNorm = getGradeNorm(gradeLevel, (win?.term as MasarTerm) ?? 'fall');

    const [created] = await db
      .insert(masarAttempts)
      .values({
        organizationId: params.organizationId,
        windowId: session.windowId,
        sessionId: session.id,
        studentUserId: params.studentUserId,
        studentProfileId: studentRow?.id ?? null,
        gradeLevel,
        testMode: session.testMode,
        status: 'preflight',
        attemptNumber: maxAttemptNumber + 1,
        targetQuestionCount: session.targetQuestionCount,
        currentScaleScore: startNorm.termMean,
        semTenths: 140,
        projectedGrowth: startNorm.expectedAnnualGrowth,
      })
      .returning();
    attemptRow = created;
  }

  emitMasarLiveSessionEvent({
    sessionId: session.id,
    organizationId: params.organizationId,
    type: 'student_joined',
    attemptId: attemptRow.id,
    studentUserId: params.studentUserId,
  });

  const currentQuestion =
    attemptRow.status === 'in_progress'
      ? await selectOrGetCurrentMasarQuestion(attemptRow)
      : null;
  const summary = await buildAttemptSummaryDto(attemptRow);
  return { attempt: summary, currentQuestion };
}

export async function completeMasarPreflightAndStart(params: {
  organizationId: number;
  attemptId: number;
  studentUserId: number;
  cameraVerified: boolean;
  fullscreenActive: boolean;
  consentAccepted: boolean;
  entrySnapshotDataUrl?: string;
  brightnessScore?: number;
}): Promise<MasarStudentJoinResponseDto> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .limit(1);

  if (!attempt) throw new Error('محاولة الاختبار غير موجودة.');
  if (attempt.status === 'completed' || attempt.status === 'terminated') {
    throw new Error('هذه المحاولة منتهية بالفعل.');
  }

  const [session] = await db
    .select()
    .from(masarProctorSessions)
    .where(eq(masarProctorSessions.id, attempt.sessionId))
    .limit(1);
  if (!session || session.status === 'closed') {
    throw new Error('جلسة الاختبار مغلقة حاليًا.');
  }

  if (!params.consentAccepted) {
    throw new Error('يلزم الموافقة على ضوابط النزاهة والمراقبة قبل بدء الاختبار.');
  }
  if (session.requireCamera && !params.cameraVerified) {
    throw new Error('يلزم تشغيل الكاميرا والتحقق من عملها قبل بدء اختبار مسار.');
  }

  const now = new Date();
  const nextStatus: MasarAttemptStatus =
    attempt.status === 'suspended' ? 'suspended' : 'in_progress';

  const [updated] = await db
    .update(masarAttempts)
    .set({
      status: nextStatus,
      cameraVerified: params.cameraVerified,
      cameraActive: params.cameraVerified,
      fullscreenActive: params.fullscreenActive,
      consentAcceptedAt: attempt.consentAcceptedAt ?? now,
      startedAt: attempt.startedAt ?? now,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id))
    .returning();

  if (
    params.entrySnapshotDataUrl &&
    params.entrySnapshotDataUrl.startsWith('data:image/jpeg;base64,') &&
    params.entrySnapshotDataUrl.length <= 95_000
  ) {
    const brightness = Math.max(0, Math.min(255, Math.round(params.brightnessScore ?? 120)));
    await db.insert(masarCameraSnapshots).values({
      organizationId: params.organizationId,
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      studentUserId: params.studentUserId,
      triggerType: 'entry',
      imageDataUrl: params.entrySnapshotDataUrl,
      brightnessScore: brightness,
      isDarkFrame: brightness < 18,
    });
  }

  emitMasarLiveSessionEvent({
    sessionId: attempt.sessionId,
    organizationId: params.organizationId,
    type: 'preflight_completed',
    attemptId: attempt.id,
    studentUserId: params.studentUserId,
  });

  const currentQuestion =
    updated.status === 'in_progress' ? await selectOrGetCurrentMasarQuestion(updated) : null;
  const summary = await buildAttemptSummaryDto(updated);
  return { attempt: summary, currentQuestion };
}

export async function submitMasarAnswer(params: {
  organizationId: number;
  attemptId: number;
  studentUserId: number;
  attemptItemId: number;
  submittedAnswer: Record<string, unknown>;
  responseTimeMs: number;
}): Promise<{
  completed: boolean;
  attempt: MasarAttemptSummaryDto;
  nextQuestion: MasarServedQuestionDto | null;
}> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .limit(1);

  if (!attempt) throw new Error('محاولة الاختبار غير موجودة.');
  if (attempt.status === 'suspended') {
    throw new Error('ATTEMPT_SUSPENDED:الجلسة معلّقة مؤقتًا بانتظار موافقة المعلم للاستئناف.');
  }
  if (attempt.status !== 'in_progress') {
    throw new Error('لا يمكن إرسال إجابة لهذه المحاولة في حالتها الحالية.');
  }

  const [item] = await db
    .select()
    .from(masarAttemptItems)
    .where(
      and(
        eq(masarAttemptItems.id, params.attemptItemId),
        eq(masarAttemptItems.attemptId, attempt.id)
      )
    )
    .limit(1);
  if (!item) throw new Error('السؤال المطلوب غير مرتبط بهذه المحاولة.');
  if (item.answeredAt !== null) {
    // Idempotent guard: return next question directly
    const nextQ = await selectOrGetCurrentMasarQuestion(attempt);
    return {
      completed: false,
      attempt: await buildAttemptSummaryDto(attempt),
      nextQuestion: nextQ,
    };
  }

  const [[qRow], optRows] = await Promise.all([
    db.select().from(questions).where(eq(questions.id, item.questionId)).limit(1),
    db
      .select()
      .from(questionOptions)
      .where(eq(questionOptions.questionId, item.questionId))
      .orderBy(asc(questionOptions.sortOrder)),
  ]);
  if (!qRow) throw new Error('السؤال غير موجود في بنك الأسئلة.');

  const grade = evaluateStudentResponse({
    questionType: qRow.questionType as QuestionType,
    answerKey: (qRow.answerKeyJson ?? {}) as Record<string, unknown>,
    options: optRows.map((o) => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      isCorrect: o.isCorrect,
      distractorErrorType: o.distractorErrorType,
      feedbackText: o.feedbackText,
    })),
    expectedErrorType: qRow.expectedErrorType,
    rubric: null,
    submittedAnswer: params.submittedAnswer,
  });

  const safeTimeMs = Math.max(300, Math.min(600_000, Math.round(params.responseTimeMs || 5000)));
  const isRapidGuess = safeTimeMs < MASAR_RAPID_GUESS_THRESHOLD_MS;
  const nextAnsweredCount = attempt.answeredCount + 1;
  const nextCorrectCount = attempt.correctCount + (grade.isCorrect ? 1 : 0);
  const nextRapidGuessCount = attempt.rapidGuessCount + (isRapidGuess ? 1 : 0);

  const { nextScale, nextSemTenths } = updateMasarAbilityEstimate({
    currentScale: attempt.currentScaleScore,
    itemScale: item.calibratedScale,
    isCorrect: grade.isCorrect,
    answeredCountAfter: nextAnsweredCount,
    isRapidGuess,
  });

  const now = new Date();
  await db
    .update(masarAttemptItems)
    .set({
      submittedAnswerJson: params.submittedAnswer,
      isCorrect: grade.isCorrect,
      responseTimeMs: safeTimeMs,
      isRapidGuess,
      thetaAfter: nextScale,
      answeredAt: now,
    })
    .where(eq(masarAttemptItems.id, item.id));

  // Update per-domain running scores
  const dc = item.domainCode as MasarDomainCode;
  const domainScores = { ...(attempt.domainScoresJson ?? {}) };
  const prevDomain = domainScores[dc] ?? {
    score: attempt.currentScaleScore,
    answered: 0,
    correct: 0,
    labelAr: MASAR_DOMAIN_META[dc]?.labelAr ?? dc,
  };
  const nextDomainAnswered = prevDomain.answered + 1;
  const nextDomainCorrect = prevDomain.correct + (grade.isCorrect ? 1 : 0);
  const domainDelta = (grade.isCorrect ? 1 : -1) * Math.max(3, Math.round(10 / Math.sqrt(nextDomainAnswered)));
  domainScores[dc] = {
    score: Math.max(140, Math.min(260, Math.round(prevDomain.score * 0.65 + nextScale * 0.35 + domainDelta))),
    answered: nextDomainAnswered,
    correct: nextDomainCorrect,
    labelAr: MASAR_DOMAIN_META[dc]?.labelAr ?? dc,
  };

  // Rapid guessing alert detection (>= 3 rapid guesses AND >= 15% of answered)
  const shouldFlagRapidGuess =
    nextRapidGuessCount >= 3 && nextRapidGuessCount / Math.max(1, nextAnsweredCount) >= 0.15;
  if (shouldFlagRapidGuess && !attempt.rapidGuessFlag) {
    await db.insert(masarIntegrityEvents).values({
      organizationId: params.organizationId,
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      studentUserId: params.studentUserId,
      eventType: 'rapid_guessing_alert',
      severity: 'warning',
      detailAr: `رُصدت ${nextRapidGuessCount} إجابات سريعة جدًا (أقل من 3.8 ثوانٍ) مما يشير إلى اندفاع عشوائي محتمل.`,
      actionTaken: 'logged',
    });
  }

  const isCompleted = nextAnsweredCount >= attempt.targetQuestionCount;
  let finalScaleScore: number | null = null;
  let percentileRank: number | null = null;
  let readySkillsJson = attempt.readySkillsJson ?? [];

  if (isCompleted) {
    finalScaleScore = nextScale;
    const [win] = await db
      .select({ term: masarWindows.term })
      .from(masarWindows)
      .where(eq(masarWindows.id, attempt.windowId))
      .limit(1);
    percentileRank = computeMasarPercentile(
      finalScaleScore,
      attempt.gradeLevel,
      (win?.term as MasarTerm) ?? 'fall'
    );

    // Build "Ready to Learn Now" skill recommendations from missed & borderline items
    const allAttemptItems = await db
      .select({
        skillId: masarAttemptItems.skillId,
        domainCode: masarAttemptItems.domainCode,
        isCorrect: masarAttemptItems.isCorrect,
        calibratedScale: masarAttemptItems.calibratedScale,
        skillCode: skills.skillCode,
        skillTitle: skills.title,
      })
      .from(masarAttemptItems)
      .innerJoin(skills, eq(skills.id, masarAttemptItems.skillId))
      .where(eq(masarAttemptItems.attemptId, attempt.id));

    const skillAgg = new Map<
      number,
      {
        skillId: number;
        skillCode: string;
        skillTitle: string;
        domainCode: string;
        missed: number;
        correct: number;
        avgScale: number;
      }
    >();
    for (const it of allAttemptItems) {
      const cur = skillAgg.get(it.skillId) ?? {
        skillId: it.skillId,
        skillCode: it.skillCode,
        skillTitle: it.skillTitle,
        domainCode: it.domainCode,
        missed: 0,
        correct: 0,
        avgScale: it.calibratedScale,
      };
      if (it.isCorrect) cur.correct += 1;
      else cur.missed += 1;
      cur.avgScale = Math.round((cur.avgScale + it.calibratedScale) / 2);
      skillAgg.set(it.skillId, cur);
    }

    readySkillsJson = Array.from(skillAgg.values())
      .sort((a, b) => b.missed - a.missed || Math.abs(a.avgScale - finalScaleScore!) - Math.abs(b.avgScale - finalScaleScore!))
      .slice(0, 6)
      .map((s) => {
        const dcItem = s.domainCode as MasarDomainCode;
        const domainLabelAr = MASAR_DOMAIN_META[dcItem]?.labelAr ?? s.domainCode;
        if (s.missed > 0 && s.avgScale <= finalScaleScore!) {
          return {
            skillId: s.skillId,
            skillCode: s.skillCode,
            skillTitle: s.skillTitle,
            domainCode: s.domainCode,
            domainLabelAr,
            priority: 'remediate' as const,
            reasonAr: 'فجوة تأسيسية ظهرت في الاختبار وتحتاج تدريبًا علاجيًا فوريًا.',
          };
        }
        if (s.missed > 0) {
          return {
            skillId: s.skillId,
            skillCode: s.skillCode,
            skillTitle: s.skillTitle,
            domainCode: s.domainCode,
            domainLabelAr,
            priority: 'ready_now' as const,
            reasonAr: 'مهارة في نطاق الاستعداد المباشر للتطوير والارتقاء.',
          };
        }
        return {
          skillId: s.skillId,
          skillCode: s.skillCode,
          skillTitle: s.skillTitle,
          domainCode: s.domainCode,
          domainLabelAr,
          priority: 'enrich' as const,
          reasonAr: 'أداء متميز يؤهل الطالب لمستوى إثرائي أعمق.',
        };
      });
  }

  const [updatedAttempt] = await db
    .update(masarAttempts)
    .set({
      status: isCompleted ? 'completed' : 'in_progress',
      answeredCount: nextAnsweredCount,
      correctCount: nextCorrectCount,
      currentScaleScore: nextScale,
      semTenths: nextSemTenths,
      finalScaleScore,
      percentileRank,
      rapidGuessCount: nextRapidGuessCount,
      rapidGuessFlag: attempt.rapidGuessFlag || shouldFlagRapidGuess,
      domainScoresJson: domainScores,
      readySkillsJson,
      completedAt: isCompleted ? now : null,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id))
    .returning();

  emitMasarLiveSessionEvent({
    sessionId: attempt.sessionId,
    organizationId: params.organizationId,
    type: 'answer_submitted',
    attemptId: attempt.id,
    studentUserId: params.studentUserId,
  });

  const nextQuestion = isCompleted
    ? null
    : await selectOrGetCurrentMasarQuestion(updatedAttempt);
  const summary = await buildAttemptSummaryDto(updatedAttempt);

  return {
    completed: isCompleted,
    attempt: summary,
    nextQuestion,
  };
}

/**
 * Stage C: Server-Enforced Audio Play Counter (Listening LC & Early Grades 1-3).
 * Atomically increments `audio_play_count` ONLY when < MASAR_AUDIO_MAX_PLAYS (2),
 * ensuring page reloads or concurrent requests can never bypass the 2-listen cap.
 */
export async function consumeMasarItemAudioPlay(params: {
  organizationId: number;
  attemptId: number;
  attemptItemId: number;
  studentUserId: number;
}): Promise<{ audio: MasarQuestionAudioMetaDto }> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .limit(1);

  if (!attempt) {
    throw new Error('NOT_FOUND:المحاولة غير موجودة أو لا تنتمي لحسابك.');
  }
  if (attempt.isInvalidated) {
    throw new Error('ATTEMPT_INVALIDATED:تم إلغاء صلاحية هذه المحاولة ولا يمكن متابعة الصوت عليها.');
  }
  if (attempt.status === 'suspended') {
    throw new Error('ATTEMPT_SUSPENDED:محاولة الاختبار معلّقة حاليًا بانتظار إذن المعلم للاستئناف.');
  }
  if (attempt.status !== 'in_progress') {
    throw new Error('AUDIO_NOT_ALLOWED:لا يمكن تشغيل القراءة الصوتية لمحاولة غير نشطة.');
  }

  const [item] = await db
    .select()
    .from(masarAttemptItems)
    .where(
      and(
        eq(masarAttemptItems.id, params.attemptItemId),
        eq(masarAttemptItems.attemptId, attempt.id)
      )
    )
    .limit(1);

  if (!item) {
    throw new Error('NOT_FOUND:السؤال المطلوب غير موجود ضمن هذه المحاولة.');
  }
  if (item.answeredAt !== null) {
    throw new Error('AUDIO_NOT_ALLOWED:تمت الإجابة على هذا السؤال مسبقًا ولا يمكن إعادة تشغيل الصوت له.');
  }

  const [[qRow], optRows, [skillSubjectRow]] = await Promise.all([
    db.select().from(questions).where(eq(questions.id, item.questionId)).limit(1),
    db
      .select({
        optionKey: questionOptions.optionKey,
        optionText: questionOptions.optionText,
        sortOrder: questionOptions.sortOrder,
      })
      .from(questionOptions)
      .where(eq(questionOptions.questionId, item.questionId))
      .orderBy(asc(questionOptions.sortOrder)),
    db
      .select({ subjectCode: subjects.code })
      .from(skills)
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .where(eq(skills.id, item.skillId))
      .limit(1),
  ]);

  if (!qRow) {
    throw new Error('NOT_FOUND:تعذّر تحميل نص السؤال للقراءة الصوتية.');
  }

  const subjectCode = skillSubjectRow?.subjectCode ?? '';
  const eligibility = isMasarQuestionAudioEligible({
    subjectCode,
    gradeLevel: attempt.gradeLevel,
  });

  if (!eligibility.enabled) {
    throw new Error('AUDIO_NOT_ALLOWED:القراءة الصوتية متاحة لأسئلة الاستماع والصفوف الأولية (1–3) فقط.');
  }

  // Atomic conditional increment prevents double-click race conditions from exceeding 2 plays
  const [updatedItem] = await db
    .update(masarAttemptItems)
    .set({
      audioPlayCount: sql`${masarAttemptItems.audioPlayCount} + 1`,
      lastAudioPlayedAt: new Date(),
    })
    .where(
      and(
        eq(masarAttemptItems.id, item.id),
        eq(masarAttemptItems.attemptId, attempt.id),
        isNull(masarAttemptItems.answeredAt),
        lt(masarAttemptItems.audioPlayCount, MASAR_AUDIO_MAX_PLAYS)
      )
    )
    .returning({ audioPlayCount: masarAttemptItems.audioPlayCount });

  if (!updatedItem) {
    throw new Error('AUDIO_LIMIT_REACHED:استُنفِد الحد الأقصى للاستماع لهذا السؤال (مرتان فقط).');
  }

  let classificationMeta:
    | {
        categories: Array<{ key: string; label: string }>;
        items: Array<{ key: string; text: string }>;
      }
    | undefined;

  if (qRow.questionType === 'classification' && qRow.answerKeyJson) {
    const ak = qRow.answerKeyJson as {
      categories?: Array<{ key: string; label: string }>;
      items?: Array<{ key: string; text: string }>;
    };
    if (Array.isArray(ak.categories) && Array.isArray(ak.items)) {
      classificationMeta = {
        categories: ak.categories.map((c) => ({ key: String(c.key), label: String(c.label) })),
        items: ak.items.map((it) => ({ key: String(it.key), text: String(it.text) })),
      };
    }
  }

  const audio = buildMasarQuestionAudioMeta({
    subjectCode,
    gradeLevel: attempt.gradeLevel,
    questionText: qRow.questionText,
    questionType: qRow.questionType,
    options: optRows.map((o) => ({ optionKey: o.optionKey, optionText: o.optionText })),
    classificationMeta,
    playCount: updatedItem.audioPlayCount,
  });

  return { audio };
}

// ============================================================================
// Student Integrity Radar Events & Heartbeat / Camera Snapshots
// ============================================================================

export async function recordMasarIntegrityEvent(params: {
  organizationId: number;
  attemptId: number;
  studentUserId: number;
  eventType: MasarIntegrityEventType;
  detailAr?: string;
  snapshotDataUrl?: string;
  brightnessScore?: number;
}): Promise<{
  violationCount: number;
  warningsRemaining: number;
  suspended: boolean;
  suspendedReasonAr: string | null;
  attemptStatus: MasarAttemptStatus;
}> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .limit(1);

  if (!attempt) throw new Error('محاولة الاختبار غير موجودة.');
  if (attempt.status === 'completed' || attempt.status === 'terminated') {
    return {
      violationCount: attempt.violationCount,
      warningsRemaining: 0,
      suspended: false,
      suspendedReasonAr: attempt.suspendedReasonAr,
      attemptStatus: attempt.status as MasarAttemptStatus,
    };
  }

  const [session] = await db
    .select()
    .from(masarProctorSessions)
    .where(eq(masarProctorSessions.id, attempt.sessionId))
    .limit(1);
  const warningLimit = session?.violationWarningLimit ?? 2;
  const meta = MASAR_INTEGRITY_EVENT_LABELS[params.eventType];
  const countsAsViolation = meta?.countsAsViolation ?? true;
  const detailAr = params.detailAr?.trim() || meta?.labelAr || 'رُصد حدث نزاهة أثناء الاختبار.';

  const nextViolations = countsAsViolation ? attempt.violationCount + 1 : attempt.violationCount;
  // Suspend on violation > warningLimit (e.g., 3rd violation when warningLimit=2), or every subsequent violation after resume
  const shouldSuspend =
    attempt.status === 'in_progress' &&
    countsAsViolation &&
    nextViolations > warningLimit;

  const now = new Date();
  const suspendedReasonAr = shouldSuspend
    ? `تم تعليق الجلسة تلقائيًا بعد رصد ${nextViolations} مخالفات نزاهة (آخرها: ${meta?.labelAr ?? detailAr}). يرجى إبلاغ المعلم للمراجعة والسماح بالاستئناف.`
    : attempt.suspendedReasonAr;

  await db.insert(masarIntegrityEvents).values({
    organizationId: params.organizationId,
    sessionId: attempt.sessionId,
    attemptId: attempt.id,
    studentUserId: params.studentUserId,
    eventType: params.eventType,
    severity: meta?.severity ?? 'warning',
    detailAr,
    actionTaken: shouldSuspend ? 'suspended' : countsAsViolation ? 'warned' : 'logged',
  });

  if (shouldSuspend) {
    await db.insert(masarIntegrityEvents).values({
      organizationId: params.organizationId,
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      studentUserId: params.studentUserId,
      eventType: 'auto_suspended',
      severity: 'critical',
      detailAr: suspendedReasonAr!,
      actionTaken: 'suspended',
    });
  }

  if (
    params.snapshotDataUrl &&
    params.snapshotDataUrl.startsWith('data:image/jpeg;base64,') &&
    params.snapshotDataUrl.length <= 95_000
  ) {
    const brightness = Math.max(0, Math.min(255, Math.round(params.brightnessScore ?? 100)));
    await db.insert(masarCameraSnapshots).values({
      organizationId: params.organizationId,
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      studentUserId: params.studentUserId,
      triggerType: 'violation',
      imageDataUrl: params.snapshotDataUrl,
      brightnessScore: brightness,
      isDarkFrame: brightness < 18,
    });
  }

  const nextStatus: MasarAttemptStatus = shouldSuspend
    ? 'suspended'
    : (attempt.status as MasarAttemptStatus);

  await db
    .update(masarAttempts)
    .set({
      status: nextStatus,
      violationCount: nextViolations,
      suspendCount: shouldSuspend ? attempt.suspendCount + 1 : attempt.suspendCount,
      suspendedReasonAr: shouldSuspend ? suspendedReasonAr : attempt.suspendedReasonAr,
      suspendedAt: shouldSuspend ? now : attempt.suspendedAt,
      cameraActive:
        params.eventType === 'camera_lost' ? false : attempt.cameraActive,
      fullscreenActive:
        params.eventType === 'fullscreen_exit' ? false : attempt.fullscreenActive,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id));

  emitMasarLiveSessionEvent({
    sessionId: attempt.sessionId,
    organizationId: params.organizationId,
    type: 'integrity_event',
    attemptId: attempt.id,
    studentUserId: params.studentUserId,
  });

  return {
    violationCount: nextViolations,
    warningsRemaining: Math.max(0, warningLimit - nextViolations),
    suspended: nextStatus === 'suspended',
    suspendedReasonAr: nextStatus === 'suspended' ? suspendedReasonAr : null,
    attemptStatus: nextStatus,
  };
}

export async function recordMasarHeartbeat(params: {
  organizationId: number;
  attemptId: number;
  studentUserId: number;
  cameraActive: boolean;
  fullscreenActive: boolean;
  snapshotDataUrl?: string;
  triggerType?: 'entry' | 'periodic' | 'violation';
  brightnessScore?: number;
  isDarkFrame?: boolean;
}): Promise<{
  status: MasarAttemptStatus;
  suspendedReasonAr: string | null;
  violationCount: number;
  currentQuestion: MasarServedQuestionDto | null;
}> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId)
      )
    )
    .limit(1);

  if (!attempt) throw new Error('محاولة الاختبار غير موجودة.');

  const now = new Date();
  await db
    .update(masarAttempts)
    .set({
      cameraActive: params.cameraActive,
      fullscreenActive: params.fullscreenActive,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id));

  if (
    params.snapshotDataUrl &&
    params.snapshotDataUrl.startsWith('data:image/jpeg;base64,') &&
    params.snapshotDataUrl.length <= 95_000
  ) {
    const brightness = Math.max(0, Math.min(255, Math.round(params.brightnessScore ?? 120)));
    await db.insert(masarCameraSnapshots).values({
      organizationId: params.organizationId,
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      studentUserId: params.studentUserId,
      triggerType: params.triggerType ?? 'periodic',
      imageDataUrl: params.snapshotDataUrl,
      brightnessScore: brightness,
      isDarkFrame: params.isDarkFrame ?? brightness < 18,
    });

    // Keep latest 12 snapshots per attempt to keep storage lean
    const allSnaps = await db
      .select({ id: masarCameraSnapshots.id })
      .from(masarCameraSnapshots)
      .where(eq(masarCameraSnapshots.attemptId, attempt.id))
      .orderBy(desc(masarCameraSnapshots.capturedAt));
    if (allSnaps.length > 12) {
      const toDelete = allSnaps.slice(12).map((s) => s.id);
      await db
        .delete(masarCameraSnapshots)
        .where(inArray(masarCameraSnapshots.id, toDelete));
    }
  }

  // If teacher just unlocked the student, return currentQuestion so the exam resumes seamlessly!
  const currentQuestion =
    attempt.status === 'in_progress' ? await selectOrGetCurrentMasarQuestion(attempt) : null;

  return {
    status: attempt.status as MasarAttemptStatus,
    suspendedReasonAr: attempt.suspendedReasonAr,
    violationCount: attempt.violationCount,
    currentQuestion,
  };
}

// ============================================================================
// Student Longitudinal History & School/Classroom Quadrant Analytics
// ============================================================================

export async function getStudentMasarHistory(params: {
  organizationId: number;
  studentUserId: number;
}): Promise<MasarAttemptSummaryDto[]> {
  const rows = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.organizationId, params.organizationId),
        eq(masarAttempts.studentUserId, params.studentUserId),
        eq(masarAttempts.isInvalidated, false)
      )
    )
    .orderBy(desc(masarAttempts.createdAt))
    .limit(20);

  const summaries: MasarAttemptSummaryDto[] = [];
  for (const r of rows) {
    summaries.push(await buildAttemptSummaryDto(r));
  }
  return summaries;
}

export async function getOrganizationMasarAnalytics(params: {
  organizationId: number;
  classroomId?: number;
  windowId?: number;
}): Promise<MasarAnalyticsDto> {
  const conditions = [
    eq(masarAttempts.organizationId, params.organizationId),
    eq(masarAttempts.status, 'completed'),
    eq(masarAttempts.isInvalidated, false),
  ];
  if (params.windowId) conditions.push(eq(masarAttempts.windowId, params.windowId));

  const rows = await db
    .select({
      attempt: masarAttempts,
      studentName: users.fullName,
      classroomId: masarProctorSessions.classroomId,
      classroomName: classrooms.name,
      windowTitleAr: masarWindows.titleAr,
      windowTerm: masarWindows.term,
      academicYear: masarWindows.academicYear,
    })
    .from(masarAttempts)
    .innerJoin(users, eq(users.id, masarAttempts.studentUserId))
    .innerJoin(masarProctorSessions, eq(masarProctorSessions.id, masarAttempts.sessionId))
    .innerJoin(classrooms, eq(classrooms.id, masarProctorSessions.classroomId))
    .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
    .where(and(...conditions))
    .orderBy(asc(masarAttempts.completedAt));

  const filtered = params.classroomId
    ? rows.filter((r) => r.classroomId === params.classroomId)
    : rows;

  const totalCompletedAttempts = filtered.length;
  const scoreSum = filtered.reduce(
    (acc, r) => acc + (r.attempt.finalScaleScore ?? r.attempt.currentScaleScore),
    0
  );
  const pctSum = filtered.reduce((acc, r) => acc + (r.attempt.percentileRank ?? 50), 0);
  const rapidFlagged = filtered.filter((r) => r.attempt.rapidGuessFlag).length;
  const totalIntegrityAlerts = filtered.reduce((acc, r) => acc + r.attempt.violationCount, 0);

  // Term trend aggregation
  const termAgg = new Map<
    number,
    {
      windowId: number;
      titleAr: string;
      term: MasarTerm;
      academicYear: string;
      count: number;
      sum: number;
    }
  >();
  // Domain averages aggregation
  const domainAgg = new Map<MasarDomainCode, { sum: number; count: number }>();
  // Per-student timeline for Achievement vs Growth Quadrant
  const byStudent = new Map<
    number,
    Array<{
      studentName: string;
      classroomName: string;
      gradeLevel: number;
      score: number;
      percentile: number;
      expectedGrowth: number;
      rapidGuessFlag: boolean;
      violationCount: number;
    }>
  >();

  for (const r of filtered) {
    const score = r.attempt.finalScaleScore ?? r.attempt.currentScaleScore;
    const t = termAgg.get(r.attempt.windowId) ?? {
      windowId: r.attempt.windowId,
      titleAr: r.windowTitleAr,
      term: r.windowTerm as MasarTerm,
      academicYear: r.academicYear,
      count: 0,
      sum: 0,
    };
    t.count += 1;
    t.sum += score;
    termAgg.set(r.attempt.windowId, t);

    const ds = r.attempt.domainScoresJson ?? {};
    for (const dc of ['reading', 'vocabulary', 'structures', 'writing_comm'] as MasarDomainCode[]) {
      if (ds[dc] && ds[dc].answered > 0) {
        const cur = domainAgg.get(dc) ?? { sum: 0, count: 0 };
        cur.sum += ds[dc].score;
        cur.count += 1;
        domainAgg.set(dc, cur);
      }
    }

    const stArr = byStudent.get(r.attempt.studentUserId) ?? [];
    stArr.push({
      studentName: r.studentName,
      classroomName: r.classroomName,
      gradeLevel: r.attempt.gradeLevel,
      score,
      percentile: r.attempt.percentileRank ?? 50,
      expectedGrowth: r.attempt.projectedGrowth ?? getGradeNorm(r.attempt.gradeLevel).expectedAnnualGrowth,
      rapidGuessFlag: r.attempt.rapidGuessFlag,
      violationCount: r.attempt.violationCount,
    });
    byStudent.set(r.attempt.studentUserId, stArr);
  }

  let growthSum = 0;
  let growthCount = 0;
  const quadrantPoints: MasarAnalyticsDto['quadrantPoints'] = [];

  for (const [studentUserId, timeline] of byStudent.entries()) {
    const latest = timeline[timeline.length - 1];
    const prev = timeline.length >= 2 ? timeline[timeline.length - 2] : null;
    const growthDelta = prev ? latest.score - prev.score : null;
    if (growthDelta !== null) {
      growthSum += growthDelta;
      growthCount += 1;
    }

    const highAch = latest.percentile >= 50;
    const highGrowth =
      growthDelta !== null ? growthDelta >= Math.round(latest.expectedGrowth * 0.5) : highAch;
    const quadrant =
      highAch && highGrowth
        ? 'high_ach_high_growth'
        : !highAch && highGrowth
          ? 'low_ach_high_growth'
          : highAch && !highGrowth
            ? 'high_ach_low_growth'
            : 'low_ach_low_growth';

    quadrantPoints.push({
      studentUserId,
      studentName: latest.studentName,
      classroomName: latest.classroomName,
      gradeLevel: latest.gradeLevel,
      latestScore: latest.score,
      percentile: latest.percentile,
      growthDelta,
      expectedGrowth: latest.expectedGrowth,
      quadrant,
      rapidGuessFlag: latest.rapidGuessFlag,
      violationCount: latest.violationCount,
    });
  }

  return {
    organizationId: params.organizationId,
    summary: {
      totalCompletedAttempts,
      averageScaleScore: totalCompletedAttempts > 0 ? Math.round(scoreSum / totalCompletedAttempts) : 0,
      averagePercentile: totalCompletedAttempts > 0 ? Math.round(pctSum / totalCompletedAttempts) : 0,
      averageGrowth: growthCount > 0 ? Number((growthSum / growthCount).toFixed(1)) : null,
      rapidGuessRatePercent:
        totalCompletedAttempts > 0 ? Math.round((rapidFlagged / totalCompletedAttempts) * 100) : 0,
      totalIntegrityAlerts,
    },
    termTrend: Array.from(termAgg.values()).map((t) => ({
      windowId: t.windowId,
      titleAr: t.titleAr,
      term: t.term,
      academicYear: t.academicYear,
      completedCount: t.count,
      averageScore: Math.round(t.sum / t.count),
    })),
    domainAverages: (['reading', 'vocabulary', 'structures', 'writing_comm'] as MasarDomainCode[]).map(
      (dc) => {
        const d = domainAgg.get(dc);
        return {
          domainCode: dc,
          labelAr: MASAR_DOMAIN_META[dc].labelAr,
          averageScore: d && d.count > 0 ? Math.round(d.sum / d.count) : 0,
          sampleCount: d?.count ?? 0,
        };
      }
    ),
    quadrantPoints,
  };
}

// ============================================================================
// Stage A: Re-Test Governance & Soft Invalidation (School Admin / Supervisor)
// ============================================================================

export async function requestMasarAttemptRetest(params: {
  organizationId: number;
  attemptId: number;
  noteAr: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{ attemptId: number; retestRequestedAt: string }> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!attempt) {
    throw new Error('NOT_FOUND:محاولة الطالب غير موجودة ضمن هذه المؤسسة.');
  }
  if (attempt.isInvalidated) {
    throw new Error('ALREADY_INVALIDATED:تم إلغاء صلاحية هذه المحاولة بالفعل وإتاحة إعادة الاختبار.');
  }

  // If caller is a teacher, enforce ownership of the session or its classroom
  if (params.actorRole === 'teacher') {
    const [sessionRow] = await db
      .select({
        classroomId: masarProctorSessions.classroomId,
        teacherUserId: masarProctorSessions.teacherUserId,
      })
      .from(masarProctorSessions)
      .where(eq(masarProctorSessions.id, attempt.sessionId))
      .limit(1);
    if (!sessionRow) {
      throw new Error('NOT_FOUND:الجلسة المرتبطة بالمحاولة غير موجودة.');
    }

    let owns = sessionRow.teacherUserId === params.actorUserId;
    if (!owns) {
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
      if (teacherRow) {
        const [cls] = await db
          .select({ teacherId: classrooms.teacherId })
          .from(classrooms)
          .where(
            and(
              eq(classrooms.id, sessionRow.classroomId),
              eq(classrooms.organizationId, params.organizationId)
            )
          )
          .limit(1);
        if (cls && cls.teacherId === teacherRow.id) {
          owns = true;
        }
      }
    }

    if (!owns) {
      throw new Error('FORBIDDEN:يمكنك رفع طلبات إعادة الاختبار للفصول المسندة إليك فقط.');
    }
  }

  const cleanNote = params.noteAr.trim();
  const now = new Date();

  await db
    .update(masarAttempts)
    .set({
      retestRequestedByUserId: params.actorUserId,
      retestRequestNoteAr: cleanNote,
      retestRequestedAt: now,
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id));

  await db.insert(masarIntegrityEvents).values({
    organizationId: params.organizationId,
    sessionId: attempt.sessionId,
    attemptId: attempt.id,
    studentUserId: attempt.studentUserId,
    eventType: 'retest_requested',
    severity: 'warning',
    detailAr: `رفع طلب مراجعة لإعادة الاختبار إلى إدارة المدرسة: ${cleanNote}`,
    actionTaken: 'logged',
    actorUserId: params.actorUserId,
  });

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.retest_requested',
    resourceType: 'masar_attempt',
    resourceId: String(attempt.id),
    metadataJson: {
      studentUserId: attempt.studentUserId,
      sessionId: attempt.sessionId,
      noteAr: cleanNote,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return { attemptId: attempt.id, retestRequestedAt: now.toISOString() };
}

export async function invalidateMasarAttemptAndAuthorizeRetest(params: {
  organizationId: number;
  attemptId: number;
  category: MasarInvalidationCategory;
  reasonAr?: string;
  reopenSessionIfClosed?: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{
  attemptId: number;
  sessionId: number;
  nextAttemptNumber: number;
  sessionReopened: boolean;
}> {
  const [attempt] = await db
    .select()
    .from(masarAttempts)
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!attempt) {
    throw new Error('NOT_FOUND:محاولة الطالب غير موجودة ضمن هذه المؤسسة.');
  }
  if (attempt.isInvalidated) {
    throw new Error('ALREADY_INVALIDATED:هذه المحاولة ملغاة بالفعل وأُتيحت إعادة الاختبار للطالب.');
  }

  const categoryMeta =
    MASAR_INVALIDATION_CATEGORY_LABELS[params.category] ??
    MASAR_INVALIDATION_CATEGORY_LABELS.admin_override;
  const resolvedReason = params.reasonAr?.trim() || categoryMeta.defaultReasonAr;
  const now = new Date();

  await db
    .update(masarAttempts)
    .set({
      isInvalidated: true,
      invalidationCategory: params.category,
      invalidationReasonAr: resolvedReason,
      invalidatedByUserId: params.actorUserId,
      invalidatedAt: now,
      status: attempt.status === 'completed' ? 'completed' : 'terminated',
      updatedAt: now,
    })
    .where(eq(masarAttempts.id, attempt.id));

  let sessionReopened = false;
  if (params.reopenSessionIfClosed !== false) {
    const [ses] = await db
      .select({ id: masarProctorSessions.id, status: masarProctorSessions.status })
      .from(masarProctorSessions)
      .where(eq(masarProctorSessions.id, attempt.sessionId))
      .limit(1);
    if (ses && ses.status === 'closed') {
      await db
        .update(masarProctorSessions)
        .set({ status: 'open', closedAt: null, updatedAt: now })
        .where(eq(masarProctorSessions.id, ses.id));
      sessionReopened = true;
    }
  }

  await db.insert(masarIntegrityEvents).values({
    organizationId: params.organizationId,
    sessionId: attempt.sessionId,
    attemptId: attempt.id,
    studentUserId: attempt.studentUserId,
    eventType: 'attempt_invalidated',
    severity: 'critical',
    detailAr: `إلغاء صلاحية المحاولة رقم (${attempt.attemptNumber}) وإتاحة إعادة الاختبار — السبب (${categoryMeta.labelAr}): ${resolvedReason}`,
    actionTaken: 'terminated',
    actorUserId: params.actorUserId,
  });

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.attempt_invalidated_retest_authorized',
    resourceType: 'masar_attempt',
    resourceId: String(attempt.id),
    metadataJson: {
      studentUserId: attempt.studentUserId,
      sessionId: attempt.sessionId,
      attemptNumber: attempt.attemptNumber,
      category: params.category,
      reasonAr: resolvedReason,
      sessionReopened,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    attemptId: attempt.id,
    sessionId: attempt.sessionId,
    nextAttemptNumber: attempt.attemptNumber + 1,
    sessionReopened,
  };
}

export async function getMasarRetestGovernanceOverview(params: {
  organizationId: number;
  onlyTeacherUserId?: number;
}): Promise<MasarRetestGovernanceOverviewDto> {
  let allowedClassroomIds: number[] | null = null;
  if (params.onlyTeacherUserId) {
    const [teacherRow] = await db
      .select({ id: teachers.id })
      .from(teachers)
      .where(
        and(
          eq(teachers.organizationId, params.organizationId),
          eq(teachers.userId, params.onlyTeacherUserId)
        )
      )
      .limit(1);
    if (!teacherRow) {
      return {
        summary: {
          pendingRequestsCount: 0,
          flaggedCandidatesCount: 0,
          invalidatedArchiveCount: 0,
        },
        pendingRequests: [],
        flaggedCandidates: [],
        invalidatedArchive: [],
      };
    }
    const clsRows = await db
      .select({ id: classrooms.id })
      .from(classrooms)
      .where(
        and(
          eq(classrooms.organizationId, params.organizationId),
          eq(classrooms.teacherId, teacherRow.id)
        )
      );
    allowedClassroomIds = clsRows.map((c) => c.id);
    if (allowedClassroomIds.length === 0) {
      return {
        summary: {
          pendingRequestsCount: 0,
          flaggedCandidatesCount: 0,
          invalidatedArchiveCount: 0,
        },
        pendingRequests: [],
        flaggedCandidates: [],
        invalidatedArchive: [],
      };
    }
  }

  const rows = await db
    .select({
      attempt: masarAttempts,
      studentName: users.fullName,
      studentEmail: users.email,
      sessionTitleAr: masarProctorSessions.titleAr,
      sessionStatus: masarProctorSessions.status,
      classroomId: masarProctorSessions.classroomId,
      classroomName: classrooms.name,
      windowTitleAr: masarWindows.titleAr,
    })
    .from(masarAttempts)
    .innerJoin(users, eq(users.id, masarAttempts.studentUserId))
    .innerJoin(masarProctorSessions, eq(masarProctorSessions.id, masarAttempts.sessionId))
    .innerJoin(classrooms, eq(classrooms.id, masarProctorSessions.classroomId))
    .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
    .where(eq(masarAttempts.organizationId, params.organizationId))
    .orderBy(desc(masarAttempts.updatedAt))
    .limit(200);

  const scopedRows = allowedClassroomIds
    ? rows.filter((r) => allowedClassroomIds!.includes(r.classroomId))
    : rows;

  const actorIds = new Set<number>();
  for (const r of scopedRows) {
    if (r.attempt.invalidatedByUserId) actorIds.add(r.attempt.invalidatedByUserId);
    if (r.attempt.retestRequestedByUserId) actorIds.add(r.attempt.retestRequestedByUserId);
  }
  const actorRows =
    actorIds.size > 0
      ? await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, Array.from(actorIds)))
      : [];
  const actorNameMap = new Map(actorRows.map((u) => [u.id, u.fullName]));

  const mapItem = (r: (typeof scopedRows)[number]): MasarRetestGovernanceItemDto => {
    const a = r.attempt;
    const cat = (a.invalidationCategory as MasarInvalidationCategory | null) ?? null;
    return {
      attemptId: a.id,
      attemptNumber: a.attemptNumber,
      sessionId: a.sessionId,
      sessionTitleAr: r.sessionTitleAr,
      sessionStatus: r.sessionStatus as MasarSessionStatus,
      windowTitleAr: r.windowTitleAr,
      classroomId: r.classroomId,
      classroomName: r.classroomName,
      studentUserId: a.studentUserId,
      studentName: r.studentName,
      studentEmail: r.studentEmail,
      gradeLevel: a.gradeLevel,
      status: a.status as MasarAttemptStatus,
      answeredCount: a.answeredCount,
      targetQuestionCount: a.targetQuestionCount,
      finalScaleScore: a.finalScaleScore,
      currentScaleScore: a.currentScaleScore,
      rapidGuessCount: a.rapidGuessCount,
      rapidGuessFlag: a.rapidGuessFlag,
      violationCount: a.violationCount,
      suspendCount: a.suspendCount,
      isInvalidated: a.isInvalidated,
      invalidationCategory: cat,
      invalidationCategoryLabelAr: cat ? MASAR_INVALIDATION_CATEGORY_LABELS[cat]?.labelAr ?? cat : null,
      invalidationReasonAr: a.invalidationReasonAr ?? null,
      invalidatedByName: a.invalidatedByUserId
        ? actorNameMap.get(a.invalidatedByUserId) ?? null
        : null,
      invalidatedAt: a.invalidatedAt ? a.invalidatedAt.toISOString() : null,
      retestRequested: Boolean(a.retestRequestedAt),
      retestRequestedByName: a.retestRequestedByUserId
        ? actorNameMap.get(a.retestRequestedByUserId) ?? null
        : null,
      retestRequestNoteAr: a.retestRequestNoteAr ?? null,
      retestRequestedAt: a.retestRequestedAt ? a.retestRequestedAt.toISOString() : null,
      completedAt: a.completedAt ? a.completedAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    };
  };

  const pendingRequests: MasarRetestGovernanceItemDto[] = [];
  const flaggedCandidates: MasarRetestGovernanceItemDto[] = [];
  const invalidatedArchive: MasarRetestGovernanceItemDto[] = [];

  for (const r of scopedRows) {
    const dto = mapItem(r);
    if (dto.isInvalidated) {
      invalidatedArchive.push(dto);
    } else if (dto.retestRequested) {
      pendingRequests.push(dto);
    } else if (
      dto.rapidGuessFlag ||
      dto.status === 'terminated' ||
      dto.status === 'suspended' ||
      dto.violationCount >= 2 ||
      dto.status === 'completed'
    ) {
      // Prioritize flagged/anomalous attempts first; still include recent valid attempts so Admin can override if needed
      flaggedCandidates.push(dto);
    }
  }

  flaggedCandidates.sort((a, b) => {
    const scoreA =
      (a.rapidGuessFlag ? 10 : 0) +
      (a.status === 'terminated' || a.status === 'suspended' ? 8 : 0) +
      a.violationCount * 2;
    const scoreB =
      (b.rapidGuessFlag ? 10 : 0) +
      (b.status === 'terminated' || b.status === 'suspended' ? 8 : 0) +
      b.violationCount * 2;
    return scoreB - scoreA;
  });

  return {
    summary: {
      pendingRequestsCount: pendingRequests.length,
      flaggedCandidatesCount: flaggedCandidates.filter(
        (c) => c.rapidGuessFlag || c.status === 'terminated' || c.status === 'suspended' || c.violationCount >= 2
      ).length,
      invalidatedArchiveCount: invalidatedArchive.length,
    },
    pendingRequests,
    flaggedCandidates: flaggedCandidates.slice(0, 60),
    invalidatedArchive: invalidatedArchive.slice(0, 60),
  };
}

// ============================================================================
// Camera Snapshot Privacy Retention & Expired Snapshot Purge
// ============================================================================

export async function getMasarSnapshotRetentionSummary(
  organizationId: number
): Promise<MasarSnapshotRetentionSummaryDto> {
  const cfg = await ensureMasarConfigRow(organizationId);
  const retentionDays = Math.max(7, Math.min(365, cfg.snapshotRetentionDays ?? 90));
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);

  const [[totalRow], [expiredRow]] = await Promise.all([
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(masarCameraSnapshots)
      .where(eq(masarCameraSnapshots.organizationId, organizationId)),
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(masarCameraSnapshots)
      .where(
        and(
          eq(masarCameraSnapshots.organizationId, organizationId),
          lt(masarCameraSnapshots.capturedAt, cutoff)
        )
      ),
  ]);

  return {
    organizationId,
    retentionDays,
    totalSnapshots: totalRow?.cnt ?? 0,
    expiredSnapshots: expiredRow?.cnt ?? 0,
    lastPurgedAt: cfg.lastSnapshotPurgeAt ? cfg.lastSnapshotPurgeAt.toISOString() : null,
  };
}

export async function purgeExpiredMasarSnapshots(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
  silentIfZero?: boolean;
}): Promise<{
  deletedCount: number;
  retentionDays: number;
  summary: MasarSnapshotRetentionSummaryDto;
}> {
  const cfg = await ensureMasarConfigRow(params.organizationId);
  const retentionDays = Math.max(7, Math.min(365, cfg.snapshotRetentionDays ?? 90));
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);

  const deletedRows = await db
    .delete(masarCameraSnapshots)
    .where(
      and(
        eq(masarCameraSnapshots.organizationId, params.organizationId),
        lt(masarCameraSnapshots.capturedAt, cutoff)
      )
    )
    .returning({ id: masarCameraSnapshots.id });

  const deletedCount = deletedRows.length;
  const now = new Date();

  if (deletedCount > 0 || !params.silentIfZero) {
    await db
      .update(masarOrgConfigs)
      .set({
        lastSnapshotPurgeAt: now,
        updatedAt: now,
      })
      .where(eq(masarOrgConfigs.organizationId, params.organizationId));

    await db.insert(auditLogs).values({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'masar.snapshots_purged',
      resourceType: 'masar_camera_snapshot',
      resourceId: String(params.organizationId),
      metadataJson: {
        deletedCount,
        retentionDays,
        cutoffIso: cutoff.toISOString(),
      },
      ipAddress: params.ipAddress ?? null,
    });
  }

  const summary = await getMasarSnapshotRetentionSummary(params.organizationId);
  return {
    deletedCount,
    retentionDays,
    summary,
  };
}

