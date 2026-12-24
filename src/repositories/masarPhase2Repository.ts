import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  enrollments,
  masarAttemptItems,
  masarAttempts,
  masarItemCalibrations,
  masarOrgConfigs,
  masarProctorSessions,
  masarWindows,
  organizations,
  questions,
  skills,
  students,
  subjects,
  users,
} from '../db/schema.ts';
import {
  MASAR_CALIBRATION_STATUS_META,
  MASAR_DOMAIN_META,
  MASAR_OBJECTIVE_TYPES,
  calibrateQuestionMasarScale,
  computeEmpiricalMasarItemCalibration,
  getGradeNorm,
  mapSubjectToMasarDomain,
  type MasarAttemptSummaryDto,
  type MasarCalibrationOverviewDto,
  type MasarCalibrationStatus,
  type MasarCrossSchoolBenchmarkDto,
  type MasarDomainCode,
  type MasarItemCalibrationRowDto,
  type MasarOrgPlatformComparisonDto,
  type MasarParentChildReportDto,
  type MasarPrintableStudentReportDto,
  type MasarSchoolBenchmarkRowDto,
  type MasarTerm,
} from '../shared/masar.ts';
import { getStudentMasarHistory } from './masarRepository.ts';
import { getMasarStudentGoalForAttempt } from './masarStageBRepository.ts';

// ============================================================================
// 1. Empirical Rasch 1PL IRT Item Recalibration Engine
// ============================================================================

export async function recalibrateMasarItemBank(params: {
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{
  processedQuestions: number;
  newlyCalibratedCount: number;
  preliminaryCount: number;
  flaggedDriftCount: number;
  flaggedLowDiscCount: number;
  totalValidResponses: number;
  avgAbsDriftPoints: number;
  executedAt: string;
}> {
  // Gather all non-rapid-guess answered items across all attempts
  const itemRows = await db
    .select({
      questionId: masarAttemptItems.questionId,
      thetaBefore: masarAttemptItems.thetaBefore,
      isCorrect: masarAttemptItems.isCorrect,
      gradeBand: questions.gradeBand,
      difficultyLevel: questions.difficultyLevel,
      questionType: questions.questionType,
      skillMinGrade: skills.minGrade,
      skillMaxGrade: skills.maxGrade,
    })
    .from(masarAttemptItems)
    .innerJoin(masarAttempts, eq(masarAttempts.id, masarAttemptItems.attemptId))
    .innerJoin(questions, eq(questions.id, masarAttemptItems.questionId))
    .innerJoin(skills, eq(skills.id, questions.skillId))
    .where(
      and(
        eq(masarAttempts.isInvalidated, false),
        isNotNull(masarAttemptItems.answeredAt),
        isNotNull(masarAttemptItems.isCorrect),
        eq(masarAttemptItems.isRapidGuess, false)
      )
    );

  const grouped = new Map<
    number,
    {
      heuristicScale: number;
      observations: Array<{ theta: number; isCorrect: boolean }>;
    }
  >();

  for (const row of itemRows) {
    let bucket = grouped.get(row.questionId);
    if (!bucket) {
      bucket = {
        heuristicScale: calibrateQuestionMasarScale({
          gradeBand: row.gradeBand,
          difficultyLevel: row.difficultyLevel,
          questionType: row.questionType,
          skillMinGrade: row.skillMinGrade,
          skillMaxGrade: row.skillMaxGrade,
        }),
        observations: [],
      };
      grouped.set(row.questionId, bucket);
    }
    bucket.observations.push({
      theta: row.thetaBefore,
      isCorrect: Boolean(row.isCorrect),
    });
  }

  const now = new Date();
  let newlyCalibratedCount = 0;
  let preliminaryCount = 0;
  let flaggedDriftCount = 0;
  let flaggedLowDiscCount = 0;
  let absDriftSum = 0;

  const entries = Array.from(grouped.entries());
  // Upsert in batches of 100 for speed & safety
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    const values = chunk.map(([questionId, data]) => {
      const cal = computeEmpiricalMasarItemCalibration({
        heuristicScale: data.heuristicScale,
        observations: data.observations,
      });
      if (cal.calibrationStatus === 'calibrated') newlyCalibratedCount += 1;
      else if (cal.calibrationStatus === 'preliminary') preliminaryCount += 1;
      else if (cal.calibrationStatus === 'flagged_drift') flaggedDriftCount += 1;
      else if (cal.calibrationStatus === 'flagged_low_disc') flaggedLowDiscCount += 1;
      absDriftSum += Math.abs(cal.driftPoints);

      return {
        questionId,
        heuristicScale: cal.heuristicScale,
        empiricalScale: cal.empiricalScale,
        effectiveScale: cal.effectiveScale,
        exposureCount: cal.exposureCount,
        correctCount: cal.correctCount,
        pValuePct: cal.pValuePct,
        meanThetaCorrect: cal.meanThetaCorrect,
        meanThetaIncorrect: cal.meanThetaIncorrect,
        discriminationIndex: cal.discriminationIndex,
        driftPoints: cal.driftPoints,
        calibrationStatus: cal.calibrationStatus,
        lastCalibratedAt: now,
        updatedAt: now,
      };
    });

    if (values.length > 0) {
      await db
        .insert(masarItemCalibrations)
        .values(values)
        .onConflictDoUpdate({
          target: masarItemCalibrations.questionId,
          set: {
            heuristicScale: sql`excluded.heuristic_scale`,
            empiricalScale: sql`excluded.empirical_scale`,
            effectiveScale: sql`excluded.effective_scale`,
            exposureCount: sql`excluded.exposure_count`,
            correctCount: sql`excluded.correct_count`,
            pValuePct: sql`excluded.p_value_pct`,
            meanThetaCorrect: sql`excluded.mean_theta_correct`,
            meanThetaIncorrect: sql`excluded.mean_theta_incorrect`,
            discriminationIndex: sql`excluded.discrimination_index`,
            driftPoints: sql`excluded.drift_points`,
            calibrationStatus: sql`excluded.calibration_status`,
            lastCalibratedAt: now,
            updatedAt: now,
          },
        });
    }
  }

  await db.insert(auditLogs).values({
    organizationId: null,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.item_bank_recalibrated',
    resourceType: 'masar_item_calibrations',
    resourceId: 'global',
    metadataJson: {
      processedQuestions: entries.length,
      newlyCalibratedCount,
      flaggedDriftCount,
      flaggedLowDiscCount,
      totalValidResponses: itemRows.length,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    processedQuestions: entries.length,
    newlyCalibratedCount,
    preliminaryCount,
    flaggedDriftCount,
    flaggedLowDiscCount,
    totalValidResponses: itemRows.length,
    avgAbsDriftPoints:
      entries.length > 0 ? Number((absDriftSum / entries.length).toFixed(1)) : 0,
    executedAt: now.toISOString(),
  };
}

export async function getMasarCalibrationOverview(params?: {
  statusFilter?: MasarCalibrationStatus | 'all';
  domainFilter?: MasarDomainCode | 'all';
  limit?: number;
}): Promise<MasarCalibrationOverviewDto> {
  const [bankCountRow, calRows] = await Promise.all([
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(questions)
      .where(
        and(
          eq(questions.reviewStatus, 'approved'),
          eq(questions.publishStatus, 'published'),
          inArray(questions.questionType, [...MASAR_OBJECTIVE_TYPES])
        )
      ),
    db
      .select({
        cal: masarItemCalibrations,
        questionText: questions.questionText,
        questionType: questions.questionType,
        gradeBand: questions.gradeBand,
        difficultyLevel: questions.difficultyLevel,
        skillTitle: skills.title,
        subjectCode: subjects.code,
      })
      .from(masarItemCalibrations)
      .innerJoin(questions, eq(questions.id, masarItemCalibrations.questionId))
      .innerJoin(skills, eq(skills.id, questions.skillId))
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .orderBy(desc(masarItemCalibrations.exposureCount), desc(masarItemCalibrations.lastCalibratedAt)),
  ]);

  let calibratedItemsCount = 0;
  let preliminaryItemsCount = 0;
  let flaggedDriftCount = 0;
  let flaggedLowDiscCount = 0;
  let totalValidResponses = 0;
  let absDriftSum = 0;
  let latestRun: Date | null = null;

  const allMapped: MasarItemCalibrationRowDto[] = calRows.map((r) => {
    const st = r.cal.calibrationStatus as MasarCalibrationStatus;
    if (st === 'calibrated') calibratedItemsCount += 1;
    else if (st === 'preliminary') preliminaryItemsCount += 1;
    else if (st === 'flagged_drift') flaggedDriftCount += 1;
    else if (st === 'flagged_low_disc') flaggedLowDiscCount += 1;
    totalValidResponses += r.cal.exposureCount;
    absDriftSum += Math.abs(r.cal.driftPoints);
    if (!latestRun || r.cal.lastCalibratedAt > latestRun) {
      latestRun = r.cal.lastCalibratedAt;
    }

    const dc = mapSubjectToMasarDomain(r.subjectCode);
    const cleanText = r.questionText.replace(/\s+/g, ' ').trim();
    return {
      questionId: r.cal.questionId,
      questionPreview: cleanText.length > 110 ? `${cleanText.slice(0, 108)}...` : cleanText,
      questionType: r.questionType,
      gradeBand: r.gradeBand,
      difficultyLevel: r.difficultyLevel,
      domainCode: dc,
      domainLabelAr: MASAR_DOMAIN_META[dc].labelAr,
      skillTitle: r.skillTitle,
      heuristicScale: r.cal.heuristicScale,
      empiricalScale: r.cal.empiricalScale,
      effectiveScale: r.cal.effectiveScale,
      exposureCount: r.cal.exposureCount,
      correctCount: r.cal.correctCount,
      pValuePct: r.cal.pValuePct,
      discriminationIndex: r.cal.discriminationIndex,
      driftPoints: r.cal.driftPoints,
      calibrationStatus: st,
      calibrationStatusLabelAr: MASAR_CALIBRATION_STATUS_META[st]?.labelAr ?? st,
      lastCalibratedAt: r.cal.lastCalibratedAt.toISOString(),
    };
  });

  const filtered = allMapped.filter((it) => {
    if (params?.statusFilter && params.statusFilter !== 'all' && it.calibrationStatus !== params.statusFilter) {
      return false;
    }
    if (params?.domainFilter && params.domainFilter !== 'all' && it.domainCode !== params.domainFilter) {
      return false;
    }
    return true;
  });

  const maxRows = Math.max(10, Math.min(200, params?.limit ?? 80));

  return {
    summary: {
      totalObjectiveBankQuestions: bankCountRow[0]?.cnt ?? 0,
      trackedItemsCount: allMapped.length,
      calibratedItemsCount,
      preliminaryItemsCount,
      flaggedDriftCount,
      flaggedLowDiscCount,
      totalValidResponses,
      avgAbsDriftPoints:
        allMapped.length > 0 ? Number((absDriftSum / allMapped.length).toFixed(1)) : 0,
      lastBatchRunAt: latestRun ? (latestRun as Date).toISOString() : null,
    },
    items: filtered.slice(0, maxRows),
  };
}

// ============================================================================
// 2. Cross-School / Multi-Branch Benchmarking (Super Admin + Anonymized School View)
// ============================================================================

async function computeAllSchoolsMasarAggregates(termFilter: MasarTerm | 'all') {
  const [orgRows, cfgRows, attemptRows] = await Promise.all([
    db
      .select({
        id: organizations.id,
        name: organizations.name,
        schoolCode: organizations.schoolCode,
        city: organizations.city,
      })
      .from(organizations)
      .orderBy(asc(organizations.id)),
    db.select().from(masarOrgConfigs),
    db
      .select({
        attempt: masarAttempts,
        windowTerm: masarWindows.term,
      })
      .from(masarAttempts)
      .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
      .where(
        and(
          eq(masarAttempts.status, 'completed'),
          eq(masarAttempts.isInvalidated, false)
        )
      )
      .orderBy(asc(masarAttempts.completedAt)),
  ]);

  const cfgMap = new Map(cfgRows.map((c) => [c.organizationId, c]));
  const filteredAttempts =
    termFilter === 'all'
      ? attemptRows
      : attemptRows.filter((r) => r.windowTerm === termFilter);

  const byOrg = new Map<number, Array<typeof masarAttempts.$inferSelect>>();
  for (const row of filteredAttempts) {
    const arr = byOrg.get(row.attempt.organizationId) ?? [];
    arr.push(row.attempt);
    byOrg.set(row.attempt.organizationId, arr);
  }

  // Also compute longitudinal growth per (org, student) across ALL completed attempts
  const allByOrgStudent = new Map<string, number[]>();
  for (const row of attemptRows) {
    const key = `${row.attempt.organizationId}:${row.attempt.studentUserId}`;
    const arr = allByOrgStudent.get(key) ?? [];
    arr.push(row.attempt.finalScaleScore ?? row.attempt.currentScaleScore);
    allByOrgStudent.set(key, arr);
  }

  const orgGrowthMap = new Map<number, { sum: number; count: number }>();
  for (const [key, scores] of allByOrgStudent.entries()) {
    if (scores.length < 2) continue;
    const orgId = Number(key.split(':')[0]);
    const delta = scores[scores.length - 1] - scores[scores.length - 2];
    const g = orgGrowthMap.get(orgId) ?? { sum: 0, count: 0 };
    g.sum += delta;
    g.count += 1;
    orgGrowthMap.set(orgId, g);
  }

  let platScoreSum = 0;
  let platPctSum = 0;
  let platAttempts = 0;
  let platRapidCount = 0;
  let platGrowthSum = 0;
  let platGrowthCount = 0;
  const platDomains: Record<MasarDomainCode, { sum: number; count: number }> = {
    reading: { sum: 0, count: 0 },
    vocabulary: { sum: 0, count: 0 },
    structures: { sum: 0, count: 0 },
    writing_comm: { sum: 0, count: 0 },
  };

  const schoolRows: MasarSchoolBenchmarkRowDto[] = orgRows.map((org) => {
    const cfg = cfgMap.get(org.id);
    const list = byOrg.get(org.id) ?? [];
    const distinctStudents = new Set(list.map((a) => a.studentUserId)).size;

    let scoreSum = 0;
    let pctSum = 0;
    let rapidCount = 0;
    let violationSum = 0;
    const domAgg: Record<MasarDomainCode, { sum: number; count: number }> = {
      reading: { sum: 0, count: 0 },
      vocabulary: { sum: 0, count: 0 },
      structures: { sum: 0, count: 0 },
      writing_comm: { sum: 0, count: 0 },
    };

    for (const a of list) {
      const sc = a.finalScaleScore ?? a.currentScaleScore;
      const pct = a.percentileRank ?? 50;
      scoreSum += sc;
      pctSum += pct;
      if (a.rapidGuessFlag) rapidCount += 1;
      violationSum += a.violationCount;

      platScoreSum += sc;
      platPctSum += pct;
      platAttempts += 1;
      if (a.rapidGuessFlag) platRapidCount += 1;

      const ds = a.domainScoresJson ?? {};
      for (const dc of ['reading', 'vocabulary', 'structures', 'writing_comm'] as MasarDomainCode[]) {
        if (ds[dc] && ds[dc].answered > 0) {
          domAgg[dc].sum += ds[dc].score;
          domAgg[dc].count += 1;
          platDomains[dc].sum += ds[dc].score;
          platDomains[dc].count += 1;
        }
      }
    }

    const g = orgGrowthMap.get(org.id);
    const avgGrowth = g && g.count > 0 ? Number((g.sum / g.count).toFixed(1)) : null;
    if (g && g.count > 0) {
      platGrowthSum += g.sum;
      platGrowthCount += g.count;
    }

    return {
      organizationId: org.id,
      organizationName: org.name,
      schoolCode: org.schoolCode,
      city: org.city,
      platformEnabled: cfg?.platformEnabled ?? false,
      schoolEnabled: cfg?.schoolEnabled ?? false,
      completedAttempts: list.length,
      distinctStudents,
      averageScaleScore: list.length > 0 ? Math.round(scoreSum / list.length) : 0,
      averagePercentile: list.length > 0 ? Math.round(pctSum / list.length) : 0,
      averageGrowth: avgGrowth,
      rapidGuessRatePercent: list.length > 0 ? Math.round((rapidCount / list.length) * 100) : 0,
      avgViolationsPerAttempt:
        list.length > 0 ? Number((violationSum / list.length).toFixed(2)) : 0,
      domainAverages: {
        reading: domAgg.reading.count > 0 ? Math.round(domAgg.reading.sum / domAgg.reading.count) : 0,
        vocabulary:
          domAgg.vocabulary.count > 0 ? Math.round(domAgg.vocabulary.sum / domAgg.vocabulary.count) : 0,
        structures:
          domAgg.structures.count > 0 ? Math.round(domAgg.structures.sum / domAgg.structures.count) : 0,
        writing_comm:
          domAgg.writing_comm.count > 0
            ? Math.round(domAgg.writing_comm.sum / domAgg.writing_comm.count)
            : 0,
      },
      rankOrder: 0,
    };
  });

  // Sort participating schools by averageScaleScore desc, then completedAttempts desc
  schoolRows.sort(
    (a, b) =>
      b.averageScaleScore - a.averageScaleScore ||
      b.completedAttempts - a.completedAttempts ||
      a.organizationId - b.organizationId
  );
  schoolRows.forEach((row, idx) => {
    row.rankOrder = row.completedAttempts > 0 ? idx + 1 : 0;
  });

  const participatingSchoolsCount = schoolRows.filter((s) => s.completedAttempts > 0).length;

  return {
    termFilter,
    platformSummary: {
      participatingSchoolsCount,
      totalCompletedAttempts: platAttempts,
      platformAverageScaleScore: platAttempts > 0 ? Math.round(platScoreSum / platAttempts) : 0,
      platformAveragePercentile: platAttempts > 0 ? Math.round(platPctSum / platAttempts) : 0,
      platformAverageGrowth:
        platGrowthCount > 0 ? Number((platGrowthSum / platGrowthCount).toFixed(1)) : null,
      platformRapidGuessRatePercent:
        platAttempts > 0 ? Math.round((platRapidCount / platAttempts) * 100) : 0,
      platformDomainAverages: {
        reading:
          platDomains.reading.count > 0
            ? Math.round(platDomains.reading.sum / platDomains.reading.count)
            : 0,
        vocabulary:
          platDomains.vocabulary.count > 0
            ? Math.round(platDomains.vocabulary.sum / platDomains.vocabulary.count)
            : 0,
        structures:
          platDomains.structures.count > 0
            ? Math.round(platDomains.structures.sum / platDomains.structures.count)
            : 0,
        writing_comm:
          platDomains.writing_comm.count > 0
            ? Math.round(platDomains.writing_comm.sum / platDomains.writing_comm.count)
            : 0,
      },
    },
    schools: schoolRows,
  };
}

export async function getCrossSchoolMasarBenchmarks(
  termFilter: MasarTerm | 'all' = 'all'
): Promise<MasarCrossSchoolBenchmarkDto> {
  return computeAllSchoolsMasarAggregates(termFilter);
}

export async function getSchoolVsPlatformBenchmark(params: {
  organizationId: number;
  termFilter?: MasarTerm | 'all';
}): Promise<MasarOrgPlatformComparisonDto | null> {
  const agg = await computeAllSchoolsMasarAggregates(params.termFilter ?? 'all');
  const mySchool = agg.schools.find((s) => s.organizationId === params.organizationId);
  if (!mySchool) return null;

  const domainComparison = (
    ['reading', 'vocabulary', 'structures', 'writing_comm'] as MasarDomainCode[]
  ).map((dc) => {
    const schoolScore = mySchool.domainAverages[dc];
    const platformScore = agg.platformSummary.platformDomainAverages[dc];
    return {
      domainCode: dc,
      labelAr: MASAR_DOMAIN_META[dc].labelAr,
      schoolScore,
      platformScore,
      delta: schoolScore > 0 && platformScore > 0 ? schoolScore - platformScore : 0,
    };
  });

  return {
    organizationId: mySchool.organizationId,
    organizationName: mySchool.organizationName,
    termFilter: agg.termFilter,
    schoolCompletedAttempts: mySchool.completedAttempts,
    schoolAverageScore: mySchool.averageScaleScore,
    platformAverageScore: agg.platformSummary.platformAverageScaleScore,
    scoreDeltaVsPlatform:
      mySchool.averageScaleScore > 0 && agg.platformSummary.platformAverageScaleScore > 0
        ? mySchool.averageScaleScore - agg.platformSummary.platformAverageScaleScore
        : 0,
    schoolAveragePercentile: mySchool.averagePercentile,
    platformAveragePercentile: agg.platformSummary.platformAveragePercentile,
    schoolAverageGrowth: mySchool.averageGrowth,
    platformAverageGrowth: agg.platformSummary.platformAverageGrowth,
    participatingSchoolsCount: agg.platformSummary.participatingSchoolsCount,
    domainComparison,
  };
}

// ============================================================================
// 3. Parent Portal Masar Reports & Official A4 Printable Certificate Payloads
// ============================================================================

export async function getParentMasarReportsForGuardian(params: {
  organizationId: number;
  actorUserId: number;
  isAdminPreview: boolean;
}): Promise<{
  organizationName: string;
  schoolCode: string;
  city: string | null;
  children: MasarParentChildReportDto[];
}> {
  const [org] = await db
    .select({
      name: organizations.name,
      schoolCode: organizations.schoolCode,
      city: organizations.city,
    })
    .from(organizations)
    .where(eq(organizations.id, params.organizationId))
    .limit(1);

  if (!org) {
    throw new Error('المؤسسة غير موجودة.');
  }

  const studentQueryConditions = [eq(students.organizationId, params.organizationId)];
  if (!params.isAdminPreview) {
    studentQueryConditions.push(eq(students.guardianUserId, params.actorUserId));
  }

  const childRows = await db
    .select({
      studentProfileId: students.id,
      studentUserId: students.userId,
      gradeLevel: students.gradeLevel,
      studentName: users.fullName,
    })
    .from(students)
    .innerJoin(users, eq(users.id, students.userId))
    .where(and(...studentQueryConditions))
    .orderBy(asc(users.fullName))
    .limit(params.isAdminPreview ? 25 : 15);

  if (childRows.length === 0) {
    return {
      organizationName: org.name,
      schoolCode: org.schoolCode,
      city: org.city,
      children: [],
    };
  }

  const profileIds = childRows.map((c) => c.studentProfileId);
  const enrollRows = await db
    .select({
      studentId: enrollments.studentId,
      classroomName: classrooms.name,
    })
    .from(enrollments)
    .innerJoin(classrooms, eq(classrooms.id, enrollments.classroomId))
    .where(inArray(enrollments.studentId, profileIds));

  const clsByProfile = new Map(enrollRows.map((e) => [e.studentId, e.classroomName]));

  const children: MasarParentChildReportDto[] = [];
  for (const child of childRows) {
    const history = await getStudentMasarHistory({
      organizationId: params.organizationId,
      studentUserId: child.studentUserId,
    });
    const completedHistory = history.filter((h) => h.status === 'completed');
    const latestCompletedAttempt = completedHistory[0] ?? null;
    let latestGoalPlan = null;
    if (latestCompletedAttempt) {
      try {
        latestGoalPlan = await getMasarStudentGoalForAttempt({
          organizationId: params.organizationId,
          attemptId: latestCompletedAttempt.id,
          actorUserId: params.actorUserId,
          actorRole: params.isAdminPreview ? 'organization_admin' : 'parent',
        });
      } catch {
        latestGoalPlan = null;
      }
    }
    children.push({
      studentProfileId: child.studentProfileId,
      studentUserId: child.studentUserId,
      studentName: child.studentName,
      gradeLevel: child.gradeLevel,
      classroomName: clsByProfile.get(child.studentProfileId) ?? null,
      latestCompletedAttempt,
      latestGoalPlan,
      completedHistory,
    });
  }

  return {
    organizationName: org.name,
    schoolCode: org.schoolCode,
    city: org.city,
    children,
  };
}

export async function getStudentPrintableMasarReport(params: {
  organizationId: number;
  attemptId: number;
  actorUserId: number;
  actorRole: string;
}): Promise<MasarPrintableStudentReportDto> {
  const [row] = await db
    .select({
      attempt: masarAttempts,
      studentName: users.fullName,
      studentEmail: users.email,
      orgName: organizations.name,
      schoolCode: organizations.schoolCode,
      city: organizations.city,
      classroomName: classrooms.name,
      teacherUserId: masarProctorSessions.teacherUserId,
      windowTerm: masarWindows.term,
    })
    .from(masarAttempts)
    .innerJoin(users, eq(users.id, masarAttempts.studentUserId))
    .innerJoin(organizations, eq(organizations.id, masarAttempts.organizationId))
    .innerJoin(masarProctorSessions, eq(masarProctorSessions.id, masarAttempts.sessionId))
    .innerJoin(classrooms, eq(classrooms.id, masarProctorSessions.classroomId))
    .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!row) {
    throw new Error('تقرير الاختبار المطلوب غير موجود ضمن هذه المؤسسة.');
  }
  if (row.attempt.isInvalidated) {
    throw new Error(
      'ATTEMPT_INVALIDATED:تم إلغاء صلاحية هذه المحاولة لإعادة الاختبار ولا يُصدر لها تقرير رسمي.'
    );
  }

  // Strict authorization invariant
  const isStaff =
    params.actorRole === 'platform_super_admin' ||
    params.actorRole === 'organization_admin' ||
    params.actorRole === 'academic_supervisor' ||
    params.actorRole === 'teacher';

  if (!isStaff) {
    const isSelf = row.attempt.studentUserId === params.actorUserId;
    if (!isSelf) {
      // Must be verified guardian of this student
      const [guardianLink] = await db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.organizationId, params.organizationId),
            eq(students.userId, row.attempt.studentUserId),
            eq(students.guardianUserId, params.actorUserId)
          )
        )
        .limit(1);

      if (!guardianLink) {
        throw new Error('FORBIDDEN:لا تملك صلاحية طباعة تقرير هذا الطالب.');
      }
    }
  }

  const [[teacherRow], fullHistory] = await Promise.all([
    db
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, row.teacherUserId))
      .limit(1),
    getStudentMasarHistory({
      organizationId: params.organizationId,
      studentUserId: row.attempt.studentUserId,
    }),
  ]);

  const targetSummary: MasarAttemptSummaryDto | undefined = fullHistory.find(
    (h) => h.id === row.attempt.id
  );
  if (!targetSummary) {
    throw new Error('تعذّر بناء ملخص التقرير المطلوب.');
  }

  const norm = getGradeNorm(row.attempt.gradeLevel, (row.windowTerm as MasarTerm) ?? 'fall');
  const longitudinalHistory = fullHistory
    .filter((h) => h.status === 'completed' && h.finalScaleScore !== null)
    .slice()
    .reverse()
    .map((h) => ({
      attemptId: h.id,
      windowTitleAr: h.windowTitleAr,
      term: h.term,
      academicYear: h.academicYear,
      finalScaleScore: h.finalScaleScore!,
      percentileRank: h.percentileRank,
      completedAt: h.completedAt,
    }));

  let goalPlan = null;
  if (row.attempt.status === 'completed' && !row.attempt.isInvalidated) {
    try {
      goalPlan = await getMasarStudentGoalForAttempt({
        organizationId: params.organizationId,
        attemptId: row.attempt.id,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
      });
    } catch {
      goalPlan = null;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    organizationName: row.orgName,
    schoolCode: row.schoolCode,
    city: row.city,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    gradeLevel: row.attempt.gradeLevel,
    classroomName: row.classroomName,
    teacherName: teacherRow?.fullName ?? 'المعلم المراقب',
    gradeNormMean: norm.termMean,
    expectedAnnualGrowth: norm.expectedAnnualGrowth,
    attempt: targetSummary,
    goalPlan,
    longitudinalHistory,
  };
}
