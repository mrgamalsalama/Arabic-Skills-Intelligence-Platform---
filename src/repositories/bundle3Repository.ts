import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  enrollments,
  masarAttempts,
  oralFluencyAttempts,
  parentHomeActivityLogs,
  skills,
  students,
  studentSkillMastery,
  subjects,
  teachers,
  users,
  writingPrompts,
  writingSubmissions,
} from '../db/schema.ts';
import { transcribeArabicReadingAudio } from '../lib/geminiServer.ts';
import { assertValidOrganizationId } from './studentIdentity.ts';
import {
  ORAL_FLUENCY_PASSAGES,
  ORF_BENCHMARK_STATUS_META,
  evaluateArabicOralReading,
  getOralFluencyPassageByCode,
  type OralFluencyAttemptDto,
  type OralFluencyBenchmarkStatus,
  type OralFluencyGradeBand,
  type OralFluencyPassageDef,
  type OralFluencyStudentOverviewRowDto,
} from '../shared/oralFluency.ts';
import {
  buildLongitudinalWritingPortfolio,
  type LongitudinalWritingPortfolioDto,
  type WritingPortfolioSubmissionInput,
} from '../shared/writingPortfolio.ts';
import {
  buildTailoredHomeMicroActivities,
  computeIsoWeekKey,
  type ParentActivityEngagementRating,
  type ParentHomeActivitiesWorkspaceDto,
} from '../shared/parentHomeActivities.ts';
import type { UserRole } from '../shared/rbac.ts';

// ============================================================================
// Pillar 1: Oral Reading Fluency (ORF / WCPM)
// ============================================================================

function mapOralFluencyRow(
  row: typeof oralFluencyAttempts.$inferSelect
): OralFluencyAttemptDto {
  const status = row.benchmarkStatus as OralFluencyBenchmarkStatus;
  return {
    id: row.id,
    passageCode: row.passageCode,
    passageTitleAr: row.passageTitleAr,
    gradeBand: row.gradeBand as OralFluencyGradeBand,
    wordCount: row.wordCount,
    durationSeconds: row.durationSeconds,
    wordsCorrect: row.wordsCorrect,
    omittedCount: row.omittedCount,
    substitutedCount: row.substitutedCount,
    wcpm: row.wcpm,
    accuracyPct: row.accuracyPct,
    benchmarkWcpm: row.benchmarkWcpm,
    benchmarkStatus: status,
    benchmarkLabelAr: ORF_BENCHMARK_STATUS_META[status]?.labelAr ?? row.benchmarkStatus,
    transcriptText: row.transcriptText,
    alignment: row.alignmentJson ?? [],
    feedbackAr: row.feedbackAr,
    transcriptionMode: row.transcriptionMode,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getOralFluencyWorkspaceForStudent(params: {
  studentUserId: number;
  organizationId: number;
}): Promise<{
  passages: OralFluencyPassageDef[];
  attempts: OralFluencyAttemptDto[];
  bestWcpm: number | null;
  latestWcpm: number | null;
  wcpmGrowthDelta: number | null;
  recommendedGradeBand: OralFluencyGradeBand;
}> {
  const orgId = assertValidOrganizationId(params.organizationId, 'مختبر الطلاقة القرائية');
  const [attemptRows, studentProfileRows] = await Promise.all([
    withDbRetry(() =>
      db
        .select()
        .from(oralFluencyAttempts)
        .where(
          and(
            eq(oralFluencyAttempts.organizationId, orgId),
            eq(oralFluencyAttempts.studentUserId, params.studentUserId)
          )
        )
        .orderBy(desc(oralFluencyAttempts.createdAt))
        .limit(20)
    ),
    withDbRetry(() =>
      db
        .select({ gradeLevel: students.gradeLevel })
        .from(students)
        .where(
          and(
            eq(students.organizationId, orgId),
            eq(students.userId, params.studentUserId)
          )
        )
        .limit(1)
    ),
  ]);

  const grade = studentProfileRows[0]?.gradeLevel ?? 5;
  const recommendedGradeBand: OralFluencyGradeBand =
    grade <= 3 ? '1-3' : grade <= 6 ? '4-6' : grade <= 9 ? '7-9' : '10-12';

  const attempts = attemptRows.map(mapOralFluencyRow);
  const bestWcpm = attempts.length > 0 ? Math.max(...attempts.map((a) => a.wcpm)) : null;
  const latestWcpm = attempts[0]?.wcpm ?? null;
  const firstWcpm = attempts.length >= 2 ? attempts[attempts.length - 1].wcpm : null;
  const wcpmGrowthDelta =
    latestWcpm !== null && firstWcpm !== null ? latestWcpm - firstWcpm : null;

  return {
    passages: ORAL_FLUENCY_PASSAGES,
    attempts,
    bestWcpm,
    latestWcpm,
    wcpmGrowthDelta,
    recommendedGradeBand,
  };
}

export async function submitOralFluencyAttempt(params: {
  studentUserId: number;
  organizationId: number | null;
  passageCode: string;
  durationSeconds: number;
  audioBase64: string;
  audioMimeType: string;
}): Promise<OralFluencyAttemptDto> {
  const passage = getOralFluencyPassageByCode(params.passageCode);
  if (!passage) {
    throw new Error('نص الطلاقة القرائية المطلوب غير موجود.');
  }

  // Server-side Arabic audio transcription via Gemini 3.5 Transcribe (v1beta)
  const { transcriptText } = await transcribeArabicReadingAudio({
    base64Audio: params.audioBase64,
    mimeType: params.audioMimeType,
  });

  const evaluation = evaluateArabicOralReading({
    targetText: passage.vocalizedTextAr,
    transcriptText,
    durationSeconds: params.durationSeconds,
    gradeBand: passage.gradeBand,
  });

  const [inserted] = await withDbRetry(() =>
    db
      .insert(oralFluencyAttempts)
      .values({
        organizationId: params.organizationId,
        studentUserId: params.studentUserId,
        passageCode: passage.passageCode,
        passageTitleAr: passage.titleAr,
        gradeBand: passage.gradeBand,
        wordCount: evaluation.wordCount,
        durationSeconds: Math.max(5, Math.min(300, Math.round(params.durationSeconds))),
        wordsCorrect: evaluation.wordsCorrect,
        omittedCount: evaluation.omittedCount,
        substitutedCount: evaluation.substitutedCount,
        wcpm: evaluation.wcpm,
        accuracyPct: evaluation.accuracyPct,
        benchmarkWcpm: evaluation.benchmarkWcpm,
        benchmarkStatus: evaluation.benchmarkStatus,
        transcriptText,
        alignmentJson: evaluation.alignment,
        feedbackAr: evaluation.feedbackAr,
        transcriptionMode: 'gemini_audio',
      })
      .returning()
  );

  return mapOralFluencyRow(inserted);
}

export async function getOralFluencyOrgOverview(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<{
  totalAttempts: number;
  averageWcpm: number;
  averageAccuracyPct: number;
  onOrAboveBenchmarkPct: number;
  recentAttempts: OralFluencyStudentOverviewRowDto[];
}> {
  // Teacher scope restriction: only students enrolled in teacher's classrooms
  let allowedStudentUserIds: number[] | null = null;
  if (params.actorRole === 'teacher') {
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

    if (!teacherRow) {
      return {
        totalAttempts: 0,
        averageWcpm: 0,
        averageAccuracyPct: 0,
        onOrAboveBenchmarkPct: 0,
        recentAttempts: [],
      };
    }

    const teacherClassrooms = await db
      .select({ id: classrooms.id })
      .from(classrooms)
      .where(
        and(
          eq(classrooms.organizationId, params.organizationId),
          eq(classrooms.teacherId, teacherRow.id)
        )
      );

    if (teacherClassrooms.length === 0) {
      return {
        totalAttempts: 0,
        averageWcpm: 0,
        averageAccuracyPct: 0,
        onOrAboveBenchmarkPct: 0,
        recentAttempts: [],
      };
    }

    const enrolled = await db
      .select({ userId: students.userId })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(
        and(
          eq(enrollments.organizationId, params.organizationId),
          eq(students.organizationId, params.organizationId),
          inArray(
            enrollments.classroomId,
            teacherClassrooms.map((c) => c.id)
          )
        )
      );

    allowedStudentUserIds = Array.from(new Set(enrolled.map((e) => e.userId)));
    if (allowedStudentUserIds.length === 0) {
      return {
        totalAttempts: 0,
        averageWcpm: 0,
        averageAccuracyPct: 0,
        onOrAboveBenchmarkPct: 0,
        recentAttempts: [],
      };
    }
  }

  const rows = await withDbRetry(() =>
    db
      .select({
        attempt: oralFluencyAttempts,
        studentName: users.fullName,
        gradeLevel: students.gradeLevel,
      })
      .from(oralFluencyAttempts)
      .innerJoin(users, eq(oralFluencyAttempts.studentUserId, users.id))
      .leftJoin(
        students,
        and(
          eq(students.userId, oralFluencyAttempts.studentUserId),
          eq(students.organizationId, params.organizationId)
        )
      )
      .where(
        allowedStudentUserIds
          ? and(
              eq(oralFluencyAttempts.organizationId, params.organizationId),
              inArray(oralFluencyAttempts.studentUserId, allowedStudentUserIds)
            )
          : eq(oralFluencyAttempts.organizationId, params.organizationId)
      )
      .orderBy(desc(oralFluencyAttempts.createdAt))
      .limit(50)
  );

  const totalAttempts = rows.length;
  const averageWcpm =
    totalAttempts > 0
      ? Math.round(rows.reduce((s, r) => s + r.attempt.wcpm, 0) / totalAttempts)
      : 0;
  const averageAccuracyPct =
    totalAttempts > 0
      ? Math.round(rows.reduce((s, r) => s + r.attempt.accuracyPct, 0) / totalAttempts)
      : 0;
  const onOrAbove = rows.filter(
    (r) =>
      r.attempt.benchmarkStatus === 'on_benchmark' ||
      r.attempt.benchmarkStatus === 'above_benchmark'
  ).length;
  const onOrAboveBenchmarkPct =
    totalAttempts > 0 ? Math.round((onOrAbove / totalAttempts) * 100) : 0;

  return {
    totalAttempts,
    averageWcpm,
    averageAccuracyPct,
    onOrAboveBenchmarkPct,
    recentAttempts: rows.map((r) => ({
      attemptId: r.attempt.id,
      studentUserId: r.attempt.studentUserId,
      studentName: r.studentName,
      gradeLevel: r.gradeLevel ?? null,
      passageTitleAr: r.attempt.passageTitleAr,
      gradeBand: r.attempt.gradeBand as OralFluencyGradeBand,
      wcpm: r.attempt.wcpm,
      accuracyPct: r.attempt.accuracyPct,
      benchmarkStatus: r.attempt.benchmarkStatus as OralFluencyBenchmarkStatus,
      createdAt: r.attempt.createdAt.toISOString(),
    })),
  };
}

// ============================================================================
// Pillar 2: Longitudinal Writing Portfolio
// ============================================================================

function extractCriteriaScoresFromSubmission(
  sub: typeof writingSubmissions.$inferSelect
): Record<string, number> {
  if (sub.teacherRubricScoresJson && Object.keys(sub.teacherRubricScoresJson).length > 0) {
    return sub.teacherRubricScoresJson;
  }
  const aiObj = sub.aiRubricJson as {
    criteria?: Array<{ key?: string; score?: number }>;
  } | null;
  if (aiObj && Array.isArray(aiObj.criteria)) {
    const out: Record<string, number> = {};
    for (const c of aiObj.criteria) {
      if (typeof c.key === 'string' && typeof c.score === 'number') {
        out[c.key] = c.score;
      }
    }
    return out;
  }
  return {};
}

export async function getLongitudinalWritingPortfolioForUser(params: {
  targetStudentUserId: number;
  organizationId: number;
}): Promise<LongitudinalWritingPortfolioDto> {
  const orgId = assertValidOrganizationId(params.organizationId, 'ملف التطور الكتابي');
  const [[userRow], [studentRow], subRows] = await Promise.all([
    withDbRetry(() =>
      db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, params.targetStudentUserId))
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select({ gradeLevel: students.gradeLevel })
        .from(students)
        .where(
          and(
            eq(students.organizationId, orgId),
            eq(students.userId, params.targetStudentUserId)
          )
        )
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select({
          submission: writingSubmissions,
          promptTitle: writingPrompts.title,
          genreLabelAr: writingPrompts.genreLabelAr,
        })
        .from(writingSubmissions)
        .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
        .where(
          and(
            eq(writingSubmissions.organizationId, orgId),
            eq(writingSubmissions.studentId, params.targetStudentUserId)
          )
        )
        .orderBy(asc(writingSubmissions.createdAt))
        .limit(30)
    ),
  ]);

  const inputs: WritingPortfolioSubmissionInput[] = subRows.map((row) => {
    const sub = row.submission;
    const localMetrics = (sub.localMetricsJson ?? {}) as { lexicalDiversityPct?: number };
    const effectiveScore = sub.finalApprovedScore ?? sub.aiPreliminaryScore ?? 0;
    return {
      id: sub.id,
      promptTitle: row.promptTitle,
      genreLabelAr: row.genreLabelAr,
      draftText: sub.draftText,
      wordCount: sub.wordCount,
      lexicalDiversityPct: Number(localMetrics.lexicalDiversityPct ?? 0),
      status: sub.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
      effectiveScore,
      criteriaScores: extractCriteriaScoresFromSubmission(sub),
      teacherFeedbackAr: sub.teacherFeedbackAr ?? null,
      createdAt: sub.createdAt.toISOString(),
    };
  });

  return buildLongitudinalWritingPortfolio({
    studentName: userRow?.fullName ?? 'الطالب',
    gradeLevel: studentRow?.gradeLevel ?? null,
    submissions: inputs,
  });
}

// ============================================================================
// Pillar 3: Parent 10-Min Home Micro-Activities (Personalized + Persisted)
// ============================================================================

export async function verifyGuardianOrGovernanceAccessToStudent(params: {
  organizationId: number;
  studentId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<{
  studentId: number;
  studentUserId: number;
  studentName: string;
  gradeLevel: number;
} | null> {
  const [row] = await withDbRetry(() =>
    db
      .select({
        id: students.id,
        userId: students.userId,
        gradeLevel: students.gradeLevel,
        guardianUserId: students.guardianUserId,
        fullName: users.fullName,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(students.id, params.studentId),
          eq(students.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );

  if (!row) return null;

  const isGovernance =
    params.actorRole === 'platform_super_admin' ||
    params.actorRole === 'organization_admin' ||
    params.actorRole === 'academic_supervisor';

  if (isGovernance || row.guardianUserId === params.actorUserId) {
    return {
      studentId: row.id,
      studentUserId: row.userId,
      studentName: row.fullName,
      gradeLevel: row.gradeLevel,
    };
  }

  return null;
}

export async function getParentHomeActivitiesWorkspace(params: {
  organizationId: number;
  studentId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<ParentHomeActivitiesWorkspaceDto | null> {
  const student = await verifyGuardianOrGovernanceAccessToStudent(params);
  if (!student) return null;

  const { weekKey, weekLabelAr } = computeIsoWeekKey(new Date());

  const [weakSkillRows, masarRows, latestOrfRows, allActivityLogs] = await Promise.all([
    withDbRetry(() =>
      db
        .select({
          subjectCode: subjects.code,
          skillTitle: skills.title,
          masteryScore: studentSkillMastery.masteryScore,
        })
        .from(studentSkillMastery)
        .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(
          and(
            eq(studentSkillMastery.organizationId, params.organizationId),
            eq(studentSkillMastery.studentId, student.studentId)
          )
        )
        .orderBy(asc(studentSkillMastery.masteryScore))
        .limit(8)
    ),
    withDbRetry(() =>
      db
        .select({ readySkillsJson: masarAttempts.readySkillsJson })
        .from(masarAttempts)
        .where(
          and(
            eq(masarAttempts.organizationId, params.organizationId),
            eq(masarAttempts.studentUserId, student.studentUserId),
            eq(masarAttempts.status, 'completed')
          )
        )
        .orderBy(desc(masarAttempts.completedAt))
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select({ benchmarkStatus: oralFluencyAttempts.benchmarkStatus })
        .from(oralFluencyAttempts)
        .where(
          and(
            eq(oralFluencyAttempts.organizationId, params.organizationId),
            eq(oralFluencyAttempts.studentUserId, student.studentUserId)
          )
        )
        .orderBy(desc(oralFluencyAttempts.createdAt))
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select()
        .from(parentHomeActivityLogs)
        .where(
          and(
            eq(parentHomeActivityLogs.organizationId, params.organizationId),
            eq(parentHomeActivityLogs.studentId, student.studentId)
          )
        )
        .orderBy(desc(parentHomeActivityLogs.updatedAt))
        .limit(100)
    ),
  ]);

  const masarReadyTitles = (masarRows[0]?.readySkillsJson ?? [])
    .map((r) => r.skillTitle)
    .filter(Boolean);

  const templates = buildTailoredHomeMicroActivities({
    gradeLevel: student.gradeLevel,
    weakestSkills: weakSkillRows.map((w) => ({
      subjectCode: w.subjectCode,
      skillTitle: w.skillTitle,
    })),
    masarReadySkillTitles: masarReadyTitles,
    latestOrfNeedsSupport: latestOrfRows[0]?.benchmarkStatus === 'needs_support',
  });

  const thisWeekLogsMap = new Map(
    allActivityLogs
      .filter((l) => l.weekKey === weekKey)
      .map((l) => [l.activityKey, l])
  );

  const activities = templates.map((tpl) => {
    const saved = thisWeekLogsMap.get(tpl.activityKey);
    return {
      ...tpl,
      completed: saved?.completed ?? false,
      engagementRating: (saved?.engagementRating as ParentActivityEngagementRating | null) ?? null,
      parentNoteAr: saved?.parentNoteAr ?? null,
      completedAt: saved?.completedAt ? saved.completedAt.toISOString() : null,
    };
  });

  const completedThisWeekCount = activities.filter((a) => a.completed).length;
  const totalCompletedAllTime = allActivityLogs.filter((l) => l.completed).length;
  const activeWeeksSet = new Set(
    allActivityLogs.filter((l) => l.completed).map((l) => l.weekKey)
  );

  return {
    studentId: student.studentId,
    studentName: student.studentName,
    gradeLevel: student.gradeLevel,
    weekKey,
    weekLabelAr,
    completedThisWeekCount,
    totalThisWeekCount: activities.length,
    totalCompletedAllTime,
    activeWeeksStreak: activeWeeksSet.size,
    activities,
  };
}

export async function upsertParentHomeActivityCheckin(params: {
  organizationId: number;
  studentId: number;
  actorUserId: number;
  actorRole: UserRole;
  activityKey: string;
  activityTitleAr: string;
  targetSkillTitleAr: string;
  completed: boolean;
  engagementRating?: ParentActivityEngagementRating | null;
  parentNoteAr?: string | null;
  ipAddress?: string | null;
}): Promise<ParentHomeActivitiesWorkspaceDto | null> {
  const student = await verifyGuardianOrGovernanceAccessToStudent({
    organizationId: params.organizationId,
    studentId: params.studentId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
  });
  if (!student) return null;

  const { weekKey } = computeIsoWeekKey(new Date());
  const now = new Date();
  const cleanNote = params.parentNoteAr?.trim() ? params.parentNoteAr.trim().slice(0, 400) : null;

  await withDbRetry(() =>
    db
      .insert(parentHomeActivityLogs)
      .values({
        organizationId: params.organizationId,
        studentId: student.studentId,
        parentUserId: params.actorUserId,
        weekKey,
        activityKey: params.activityKey,
        activityTitleAr: params.activityTitleAr.slice(0, 160),
        targetSkillTitleAr: params.targetSkillTitleAr.slice(0, 160),
        completed: params.completed,
        engagementRating: params.engagementRating ?? null,
        parentNoteAr: cleanNote,
        completedAt: params.completed ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          parentHomeActivityLogs.studentId,
          parentHomeActivityLogs.weekKey,
          parentHomeActivityLogs.activityKey,
        ],
        set: {
          parentUserId: params.actorUserId,
          completed: params.completed,
          engagementRating: params.engagementRating ?? null,
          parentNoteAr: cleanNote,
          completedAt: params.completed ? now : null,
          updatedAt: now,
        },
      })
  );

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.completed
      ? 'parent.home_activity_completed'
      : 'parent.home_activity_updated',
    resourceType: 'parent_home_activity_log',
    resourceId: `${student.studentId}:${weekKey}:${params.activityKey}`,
    metadataJson: {
      studentId: student.studentId,
      activityKey: params.activityKey,
      completed: params.completed,
      engagementRating: params.engagementRating ?? null,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return getParentHomeActivitiesWorkspace({
    organizationId: params.organizationId,
    studentId: student.studentId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
  });
}

export async function verifyTeacherOrGuardianCanViewStudentPortfolio(params: {
  organizationId: number;
  targetStudentUserId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<boolean> {
  if (params.targetStudentUserId === params.actorUserId) return true;
  if (
    params.actorRole === 'platform_super_admin' ||
    params.actorRole === 'organization_admin' ||
    params.actorRole === 'academic_supervisor'
  ) {
    return true;
  }

  const [studentRow] = await db
    .select({ id: students.id, guardianUserId: students.guardianUserId })
    .from(students)
    .where(
      and(
        eq(students.organizationId, params.organizationId),
        eq(students.userId, params.targetStudentUserId)
      )
    )
    .limit(1);

  if (!studentRow) return false;
  if (params.actorRole === 'parent') {
    return studentRow.guardianUserId === params.actorUserId;
  }

  if (params.actorRole === 'teacher') {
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

    const [match] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(enrollments)
      .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
      .where(
        and(
          eq(enrollments.studentId, studentRow.id),
          eq(classrooms.organizationId, params.organizationId),
          eq(classrooms.teacherId, teacherRow.id)
        )
      );
    return (match?.cnt ?? 0) > 0;
  }

  return false;
}
