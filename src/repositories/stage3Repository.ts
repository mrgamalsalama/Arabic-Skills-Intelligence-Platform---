import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  audioDictationAttempts,
  classrooms,
  earlyWarningAlerts,
  enrollments,
  morphologyLabAttempts,
  oralFluencyAttempts,
  skills,
  studentResponses,
  studentSkillMastery,
  students,
  teachers,
  users,
  writingPrompts,
  writingSubmissions,
} from '../db/schema.ts';
import {
  ARABIC_MORPHOLOGY_CATALOG,
  evaluateMorphologyAttempt,
  type RootDerivativeNode,
} from '../shared/arabicMorphology.ts';
import { WRITING_RUBRIC_CRITERIA } from '../shared/arabicWriting.ts';
import {
  evaluateEarlyWarningSignals,
  type EarlyWarningAlertType,
  type EarlyWarningSeverity,
  type StudentDictationDeficitSignal,
  type StudentOralFluencySignal,
  type StudentTelemetryInput,
  type StudentWritingDeficitSignal,
} from '../shared/earlyWarning.ts';
import { assertValidOrganizationId } from './studentIdentity.ts';

async function syncMorphologySkillMastery(input: {
  userId: number;
  organizationId: number | null;
  targetSkillCode: string;
  scorePercent: number;
}) {
  if (!input.organizationId) return null;

  const [studentProfile] = await withDbRetry(() =>
    db
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.userId, input.userId),
          eq(students.organizationId, input.organizationId!)
        )
      )
      .limit(1)
  );
  if (!studentProfile) return null;

  // Try exact skillCode first, then fall back to any Morphology (MO-) or Vocabulary (VC-) skill
  let [skillRow] = await withDbRetry(() =>
    db
      .select({ id: skills.id, title: skills.title })
      .from(skills)
      .where(eq(skills.skillCode, input.targetSkillCode))
      .limit(1)
  );

  if (!skillRow) {
    [skillRow] = await withDbRetry(() =>
      db
        .select({ id: skills.id, title: skills.title })
        .from(skills)
        .where(sql`${skills.skillCode} LIKE 'MO-%' OR ${skills.skillCode} LIKE 'VC-%'`)
        .limit(1)
    );
  }
  if (!skillRow) return null;

  const [existing] = await withDbRetry(() =>
    db
      .select()
      .from(studentSkillMastery)
      .where(
        and(
          eq(studentSkillMastery.organizationId, input.organizationId!),
          eq(studentSkillMastery.studentId, studentProfile.id),
          eq(studentSkillMastery.skillId, skillRow.id)
        )
      )
      .limit(1)
  );

  const clamped = Math.max(0, Math.min(100, Math.round(input.scorePercent)));
  const isPass = clamped >= 80;

  if (existing) {
    const prevScore = Number(existing.masteryScore ?? 0);
    const blended = Math.min(100, Math.max(0, Math.round(prevScore * 0.6 + clamped * 0.4)));
    const nextStatus =
      existing.verificationStatus === 'verified'
        ? 'verified'
        : blended >= 80
        ? 'candidate'
        : 'in_progress';

    await withDbRetry(() =>
      db
        .update(studentSkillMastery)
        .set({
          masteryScore: blended.toFixed(2),
          attemptsCount: existing.attemptsCount + 1,
          correctCount: existing.correctCount + (isPass ? 1 : 0),
          verificationStatus: nextStatus,
          lastPracticeAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(studentSkillMastery.id, existing.id))
    );
  } else {
    await withDbRetry(() =>
      db.insert(studentSkillMastery).values({
        organizationId: input.organizationId!,
        studentId: studentProfile.id,
        skillId: skillRow.id,
        masteryScore: clamped.toFixed(2),
        confidenceLevel: (isPass ? 55 : 40).toFixed(2),
        attemptsCount: 1,
        correctCount: isPass ? 1 : 0,
        verificationStatus: clamped >= 80 ? 'candidate' : 'in_progress',
        lastPracticeAt: new Date(),
      })
    );
  }

  return skillRow;
}

// =============================================================================
// 1. ARABIC MORPHOLOGY & ROOT EXPLORER LAB
// =============================================================================

export async function listMorphologyCatalogForStudent(input: {
  organizationId: number;
  studentId: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'مختبر الجذور والصرف');
  const attempts = await withDbRetry(() =>
    db
      .select()
      .from(morphologyLabAttempts)
      .where(
        and(
          eq(morphologyLabAttempts.organizationId, orgId),
          eq(morphologyLabAttempts.studentId, input.studentId)
        )
      )
      .orderBy(desc(morphologyLabAttempts.createdAt))
      .limit(120)
  );

  const statsByExercise = new Map<
    string,
    { bestScore: number; attemptsCount: number; lastAttemptAt: string }
  >();

  for (const a of attempts) {
    const prev = statsByExercise.get(a.exerciseId);
    if (!prev) {
      statsByExercise.set(a.exerciseId, {
        bestScore: a.scorePercent,
        attemptsCount: 1,
        lastAttemptAt: a.createdAt.toISOString(),
      });
    } else {
      statsByExercise.set(a.exerciseId, {
        bestScore: Math.max(prev.bestScore, a.scorePercent),
        attemptsCount: prev.attemptsCount + 1,
        lastAttemptAt: prev.lastAttemptAt,
      });
    }
  }

  const exercises = ARABIC_MORPHOLOGY_CATALOG.map((item) => {
    const stats = statsByExercise.get(item.id) ?? null;
    const solved = (stats?.bestScore ?? 0) === 100;
    return {
      id: item.id,
      vocalizedWord: item.vocalizedWord,
      plainWord: item.plainWord,
      patternOptions: item.patternOptions,
      derivationTypeAr: item.derivationTypeAr,
      meaningAr: item.meaningAr,
      exampleSentenceAr: item.exampleSentenceAr,
      difficultyLevel: item.difficultyLevel,
      targetSkillCode: item.targetSkillCode,
      bestScore: stats?.bestScore ?? null,
      attemptsCount: stats?.attemptsCount ?? 0,
      solved,
      // Only expose full root family & key inside the exercise item once solved
      unlockedRootDisplay: solved ? item.rootLetters.join(' - ') : null,
      unlockedPattern: solved ? item.patternAr : null,
      unlockedRootFamily: solved ? item.rootFamily : null,
    };
  });

  // Build unique triliteral root families for the free Root Family Explorer mode
  const familyMap = new Map<
    string,
    {
      rootKey: string;
      rootDisplay: string;
      derivatives: RootDerivativeNode[];
      solvedWordsCount: number;
      totalWordsCount: number;
    }
  >();

  for (const item of ARABIC_MORPHOLOGY_CATALOG) {
    const rootKey = item.rootLetters.join('');
    const isSolved = (statsByExercise.get(item.id)?.bestScore ?? 0) === 100;
    const existing = familyMap.get(rootKey);
    if (!existing) {
      familyMap.set(rootKey, {
        rootKey,
        rootDisplay: item.rootLetters.join(' - '),
        derivatives: item.rootFamily,
        solvedWordsCount: isSolved ? 1 : 0,
        totalWordsCount: 1,
      });
    } else {
      existing.totalWordsCount += 1;
      if (isSolved) existing.solvedWordsCount += 1;
    }
  }

  const solvedCount = exercises.filter((e) => e.solved).length;
  const attemptedItems = exercises.filter((e) => e.bestScore !== null);
  const averageBestScore =
    attemptedItems.length > 0
      ? Math.round(
          attemptedItems.reduce((acc, item) => acc + (item.bestScore ?? 0), 0) /
            attemptedItems.length
        )
      : 0;

  return {
    exercises,
    rootFamilies: Array.from(familyMap.values()),
    summary: {
      totalExercises: exercises.length,
      solvedCount,
      attemptedCount: attemptedItems.length,
      averageBestScore,
    },
  };
}

export async function submitMorphologyLabAttempt(input: {
  organizationId: number | null;
  studentId: number;
  exerciseId: string;
  submittedRoot: string;
  submittedPattern: string;
  submittedExtraLetters: string[];
}) {
  const exercise = ARABIC_MORPHOLOGY_CATALOG.find((item) => item.id === input.exerciseId);
  if (!exercise) {
    throw new Error('التمرين الصرفي المطلوب غير موجود.');
  }

  const evaluation = evaluateMorphologyAttempt({
    exercise,
    submittedRoot: input.submittedRoot,
    submittedPattern: input.submittedPattern,
    submittedExtraLetters: input.submittedExtraLetters,
  });

  const [saved] = await withDbRetry(() =>
    db
      .insert(morphologyLabAttempts)
      .values({
        organizationId: input.organizationId,
        studentId: input.studentId,
        exerciseId: exercise.id,
        submittedRoot: input.submittedRoot.trim(),
        submittedPattern: input.submittedPattern.trim(),
        submittedExtraLettersJson: input.submittedExtraLetters,
        isRootCorrect: evaluation.isRootCorrect,
        isPatternCorrect: evaluation.isPatternCorrect,
        isExtraLettersCorrect: evaluation.isExtraLettersCorrect,
        scorePercent: evaluation.scorePercent,
      })
      .returning()
  );

  const syncedSkill = await syncMorphologySkillMastery({
    userId: input.studentId,
    organizationId: input.organizationId,
    targetSkillCode: exercise.targetSkillCode,
    scorePercent: evaluation.scorePercent,
  });

  return {
    attemptId: saved.id,
    exerciseId: exercise.id,
    vocalizedWord: exercise.vocalizedWord,
    derivationTypeAr: exercise.derivationTypeAr,
    meaningAr: exercise.meaningAr,
    exampleSentenceAr: exercise.exampleSentenceAr,
    evaluation,
    rootFamily: exercise.rootFamily,
    recommendedSkillId: syncedSkill?.id ?? null,
    recommendedSkillTitle: syncedSkill?.title ?? 'الصرف والاشتقاق والميزان الصرفي',
  };
}

// =============================================================================
// 2. TEACHER & SUPERVISOR EARLY WARNING RADAR
// =============================================================================

async function resolveAllowedClassroomIds(input: {
  organizationId: number;
  actorUserId: number;
  actorRole: string;
}): Promise<number[]> {
  if (input.actorRole === 'teacher') {
    const [teacherProfile] = await withDbRetry(() =>
      db
        .select({ id: teachers.id })
        .from(teachers)
        .where(
          and(
            eq(teachers.organizationId, input.organizationId),
            eq(teachers.userId, input.actorUserId)
          )
        )
        .limit(1)
    );
    if (!teacherProfile) return [];

    const ownRooms = await withDbRetry(() =>
      db
        .select({ id: classrooms.id })
        .from(classrooms)
        .where(
          and(
            eq(classrooms.organizationId, input.organizationId),
            eq(classrooms.teacherId, teacherProfile.id),
            eq(classrooms.status, 'active')
          )
        )
    );
    return ownRooms.map((r) => r.id);
  }

  const orgRooms = await withDbRetry(() =>
    db
      .select({ id: classrooms.id })
      .from(classrooms)
      .where(
        and(eq(classrooms.organizationId, input.organizationId), eq(classrooms.status, 'active'))
      )
  );
  return orgRooms.map((r) => r.id);
}

export async function syncAndListEarlyWarningAlerts(input: {
  organizationId: number;
  actorUserId: number;
  actorRole: string;
  classroomId?: number | null;
  statusFilter?: 'all' | 'open' | 'acknowledged' | 'resolved';
}) {
  const allowedClassroomIds = await resolveAllowedClassroomIds({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
  });

  if (allowedClassroomIds.length === 0) {
    return {
      alerts: [],
      summary: {
        openCount: 0,
        acknowledgedCount: 0,
        resolvedCount: 0,
        criticalOpenCount: 0,
        highOpenCount: 0,
        mediumOpenCount: 0,
      },
      scannedStudentsCount: 0,
    };
  }

  let scopedClassroomIds = allowedClassroomIds;
  if (input.classroomId) {
    if (!allowedClassroomIds.includes(input.classroomId)) {
      throw new Error('لا تملك صلاحية عرض تنبيهات هذا الفصل.');
    }
    scopedClassroomIds = [input.classroomId];
  }

  // 1. Fetch active student enrollments in scoped classrooms
  const enrolledRows = await withDbRetry(() =>
    db
      .select({
        classroomId: enrollments.classroomId,
        classroomName: classrooms.name,
        studentProfileId: students.id,
        studentUserId: students.userId,
        studentName: users.fullName,
        gradeLevel: students.gradeLevel,
      })
      .from(enrollments)
      .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(enrollments.organizationId, input.organizationId),
          eq(enrollments.status, 'active'),
          inArray(enrollments.classroomId, scopedClassroomIds)
        )
      )
  );

  // Deduplicate by studentProfileId (keep first classroom if enrolled in multiple)
  const studentMap = new Map<number, (typeof enrolledRows)[number]>();
  for (const row of enrolledRows) {
    if (!studentMap.has(row.studentProfileId)) {
      studentMap.set(row.studentProfileId, row);
    }
  }

  const studentProfileIds = Array.from(studentMap.keys());
  const studentUserIds = Array.from(
    new Set(Array.from(studentMap.values()).map((row) => row.studentUserId))
  );

  if (studentProfileIds.length > 0) {
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);

    const [
      masteryRows,
      responseRows,
      orfRows,
      writingRows,
      dictationRows,
      fallbackDomainSkills,
    ] = await Promise.all([
      withDbRetry(() =>
        db
          .select({
            studentId: studentSkillMastery.studentId,
            skillId: studentSkillMastery.skillId,
            skillTitle: skills.title,
            masteryScore: studentSkillMastery.masteryScore,
            attemptsCount: studentSkillMastery.attemptsCount,
            correctCount: studentSkillMastery.correctCount,
            verificationStatus: studentSkillMastery.verificationStatus,
            lastPracticeAt: studentSkillMastery.lastPracticeAt,
          })
          .from(studentSkillMastery)
          .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
          .where(
            and(
              eq(studentSkillMastery.organizationId, input.organizationId),
              inArray(studentSkillMastery.studentId, studentProfileIds)
            )
          )
      ),
      withDbRetry(() =>
        db
          .select({
            studentId: studentResponses.studentId,
            skillId: studentResponses.skillId,
            skillTitle: skills.title,
            isCorrect: studentResponses.isCorrect,
            errorType: studentResponses.errorType,
            responseTimeMs: studentResponses.responseTimeMs,
            createdAt: studentResponses.createdAt,
          })
          .from(studentResponses)
          .innerJoin(skills, eq(studentResponses.skillId, skills.id))
          .where(
            and(
              eq(studentResponses.organizationId, input.organizationId),
              inArray(studentResponses.studentId, studentProfileIds),
              gte(studentResponses.createdAt, sixtyDaysAgo)
            )
          )
          .orderBy(desc(studentResponses.createdAt))
          .limit(3000)
      ),
      withDbRetry(() =>
        db
          .select({
            studentUserId: oralFluencyAttempts.studentUserId,
            passageTitleAr: oralFluencyAttempts.passageTitleAr,
            wcpm: oralFluencyAttempts.wcpm,
            benchmarkWcpm: oralFluencyAttempts.benchmarkWcpm,
            accuracyPct: oralFluencyAttempts.accuracyPct,
            benchmarkStatus: oralFluencyAttempts.benchmarkStatus,
            createdAt: oralFluencyAttempts.createdAt,
          })
          .from(oralFluencyAttempts)
          .where(
            and(
              eq(oralFluencyAttempts.organizationId, input.organizationId),
              inArray(oralFluencyAttempts.studentUserId, studentUserIds),
              gte(oralFluencyAttempts.createdAt, sixtyDaysAgo)
            )
          )
          .orderBy(desc(oralFluencyAttempts.createdAt))
          .limit(1000)
      ),
      withDbRetry(() =>
        db
          .select({
            id: writingSubmissions.id,
            studentUserId: writingSubmissions.studentId,
            promptTitleAr: writingPrompts.title,
            targetSkillCode: writingPrompts.targetSkillCode,
            status: writingSubmissions.status,
            aiPreliminaryScore: writingSubmissions.aiPreliminaryScore,
            finalApprovedScore: writingSubmissions.finalApprovedScore,
            teacherRubricScoresJson: writingSubmissions.teacherRubricScoresJson,
            aiRubricJson: writingSubmissions.aiRubricJson,
            createdAt: writingSubmissions.createdAt,
          })
          .from(writingSubmissions)
          .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
          .where(
            and(
              eq(writingSubmissions.organizationId, input.organizationId),
              inArray(writingSubmissions.studentId, studentUserIds),
              gte(writingSubmissions.createdAt, sixtyDaysAgo)
            )
          )
          .orderBy(desc(writingSubmissions.createdAt))
          .limit(1000)
      ),
      withDbRetry(() =>
        db
          .select({
            studentUserId: audioDictationAttempts.studentId,
            accuracyPercent: audioDictationAttempts.accuracyPercent,
            errorSummaryJson: audioDictationAttempts.errorSummaryJson,
            createdAt: audioDictationAttempts.createdAt,
          })
          .from(audioDictationAttempts)
          .where(
            and(
              eq(audioDictationAttempts.organizationId, input.organizationId),
              inArray(audioDictationAttempts.studentId, studentUserIds),
              eq(audioDictationAttempts.mode, 'dictation'),
              gte(audioDictationAttempts.createdAt, sixtyDaysAgo)
            )
          )
          .orderBy(desc(audioDictationAttempts.createdAt))
          .limit(1000)
      ),
      withDbRetry(() =>
        db
          .select({
            id: skills.id,
            skillCode: skills.skillCode,
            title: skills.title,
          })
          .from(skills)
          .where(
            sql`${skills.skillCode} LIKE 'RD-%' OR ${skills.skillCode} LIKE 'WR-%' OR ${skills.skillCode} LIKE 'SP-%'`
          )
          .limit(30)
      ),
    ]);

    const fallbackReadingSkill =
      fallbackDomainSkills.find((s) => s.skillCode.startsWith('RD-')) ?? null;
    const fallbackWritingSkill =
      fallbackDomainSkills.find((s) => s.skillCode.startsWith('WR-')) ?? null;
    const fallbackSpellingSkill =
      fallbackDomainSkills.find((s) => s.skillCode.startsWith('SP-')) ?? null;
    const domainSkillByCode = new Map(fallbackDomainSkills.map((s) => [s.skillCode, s]));

    // Group telemetry by studentProfileId / studentUserId
    const masteryByStudent = new Map<number, typeof masteryRows>();
    for (const m of masteryRows) {
      const arr = masteryByStudent.get(m.studentId) ?? [];
      arr.push(m);
      masteryByStudent.set(m.studentId, arr);
    }

    const responsesByStudent = new Map<number, typeof responseRows>();
    for (const r of responseRows) {
      const arr = responsesByStudent.get(r.studentId) ?? [];
      arr.push(r);
      responsesByStudent.set(r.studentId, arr);
    }

    const orfByUser = new Map<number, typeof orfRows>();
    for (const o of orfRows) {
      const arr = orfByUser.get(o.studentUserId) ?? [];
      arr.push(o);
      orfByUser.set(o.studentUserId, arr);
    }

    const writingByUser = new Map<number, typeof writingRows>();
    for (const w of writingRows) {
      const arr = writingByUser.get(w.studentUserId) ?? [];
      arr.push(w);
      writingByUser.set(w.studentUserId, arr);
    }

    const dictationByUser = new Map<number, typeof dictationRows>();
    for (const d of dictationRows) {
      const arr = dictationByUser.get(d.studentUserId) ?? [];
      arr.push(d);
      dictationByUser.set(d.studentUserId, arr);
    }

    const telemetryList: StudentTelemetryInput[] = studentProfileIds.map((spId) => {
      const info = studentMap.get(spId)!;
      const mList = masteryByStudent.get(spId) ?? [];
      const rList = responsesByStudent.get(spId) ?? [];
      const uOrf = orfByUser.get(info.studentUserId) ?? [];
      const uWriting = writingByUser.get(info.studentUserId) ?? [];
      const uDictation = dictationByUser.get(info.studentUserId) ?? [];

      const practicedMastery = mList.filter((m) => m.attemptsCount > 0);
      const averageMasteryScore =
        practicedMastery.length > 0
          ? practicedMastery.reduce((sum, m) => sum + Number(m.masteryScore ?? 0), 0) /
            practicedMastery.length
          : 0;

      const foundationNeededCount = mList.filter(
        (m) => m.verificationStatus === 'foundation_needed'
      ).length;

      const lowestSkill =
        [...practicedMastery].sort(
          (a, b) => Number(a.masteryScore ?? 0) - Number(b.masteryScore ?? 0)
        )[0] ?? null;

      const totalRespAttempts = rList.length;
      const totalMasteryAttempts = mList.reduce((sum, m) => sum + m.attemptsCount, 0);
      const totalAttempts = Math.max(totalRespAttempts, totalMasteryAttempts);

      const correctResp = rList.filter((r) => r.isCorrect).length;
      const correctMastery = mList.reduce((sum, m) => sum + m.correctCount, 0);
      const overallAccuracyPercent =
        totalRespAttempts > 0
          ? Math.round((correctResp / totalRespAttempts) * 100)
          : totalMasteryAttempts > 0
          ? Math.round((correctMastery / totalMasteryAttempts) * 100)
          : 0;

      let lastActivityAt: Date | null = null;
      const touchActivity = (dt: Date | null | undefined) => {
        if (dt && (!lastActivityAt || dt > lastActivityAt)) {
          lastActivityAt = dt;
        }
      };
      for (const m of mList) touchActivity(m.lastPracticeAt);
      touchActivity(rList[0]?.createdAt);
      touchActivity(uOrf[0]?.createdAt);
      touchActivity(uWriting[0]?.createdAt);
      touchActivity(uDictation[0]?.createdAt);

      const validTimes = rList
        .map((r) => r.responseTimeMs)
        .filter((ms): ms is number => typeof ms === 'number' && ms > 0 && ms <= 600_000);
      const avgResponseTimeMs =
        validTimes.length > 0
          ? Math.round(validTimes.reduce((s, v) => s + v, 0) / validTimes.length)
          : null;

      const errMap = new Map<
        string,
        { occurrences: number; skillCounts: Map<number, { count: number; title: string }> }
      >();

      for (const r of rList) {
        if (!r.isCorrect && r.errorType) {
          const entry = errMap.get(r.errorType) ?? {
            occurrences: 0,
            skillCounts: new Map(),
          };
          entry.occurrences += 1;
          const prevSk = entry.skillCounts.get(r.skillId);
          entry.skillCounts.set(r.skillId, {
            count: (prevSk?.count ?? 0) + 1,
            title: r.skillTitle,
          });
          errMap.set(r.errorType, entry);
        }
      }

      const repeatedErrors = Array.from(errMap.entries()).map(([errorType, data]) => {
        let topSkillId: number | null = null;
        let topSkillTitle: string | null = null;
        let maxCount = 0;
        for (const [skId, skVal] of data.skillCounts.entries()) {
          if (skVal.count > maxCount) {
            maxCount = skVal.count;
            topSkillId = skId;
            topSkillTitle = skVal.title;
          }
        }
        return {
          errorType,
          occurrences: data.occurrences,
          topSkillId,
          topSkillTitle,
        };
      });

      // Signal 5: Oral Reading Fluency (WCPM)
      let oralFluency: StudentOralFluencySignal | null = null;
      if (uOrf.length > 0) {
        const latestOrf = uOrf[0];
        oralFluency = {
          latestWcpm: latestOrf.wcpm,
          benchmarkWcpm: latestOrf.benchmarkWcpm,
          accuracyPct: latestOrf.accuracyPct,
          benchmarkStatus: latestOrf.benchmarkStatus,
          attemptsCount: uOrf.length,
          passageTitleAr: latestOrf.passageTitleAr,
          recommendedSkillId: fallbackReadingSkill?.id ?? lowestSkill?.skillId ?? null,
          recommendedSkillTitle:
            fallbackReadingSkill?.title ?? lowestSkill?.skillTitle ?? 'الطلاقة القرائية والفهم',
        };
      }

      // Signal 6: Writing Rubric Deficit
      let writingDeficit: StudentWritingDeficitSignal | null = null;
      if (uWriting.length > 0) {
        const latestW = uWriting[0];
        const effectiveScore = latestW.finalApprovedScore ?? latestW.aiPreliminaryScore ?? 0;
        const criteriaMap: Record<string, number> = {};
        if (
          latestW.teacherRubricScoresJson &&
          Object.keys(latestW.teacherRubricScoresJson).length > 0
        ) {
          for (const [k, v] of Object.entries(latestW.teacherRubricScoresJson)) {
            if (typeof v === 'number') criteriaMap[k] = v;
          }
        } else {
          const aiObj = latestW.aiRubricJson as {
            criteria?: Array<{ key?: string; score?: number }>;
          } | null;
          if (aiObj && Array.isArray(aiObj.criteria)) {
            for (const c of aiObj.criteria) {
              if (typeof c.key === 'string' && typeof c.score === 'number') {
                criteriaMap[c.key] = c.score;
              }
            }
          }
        }

        let weakestKey: string | null = null;
        let weakestLabelAr: string | null = null;
        let weakestScore: number | null = null;
        let weakestMax = 20;

        for (const crit of WRITING_RUBRIC_CRITERIA) {
          if (typeof criteriaMap[crit.key] === 'number') {
            const val = criteriaMap[crit.key];
            if (weakestScore === null || val < weakestScore) {
              weakestScore = val;
              weakestKey = crit.key;
              weakestLabelAr = crit.titleAr;
              weakestMax = crit.maxScore;
            }
          }
        }

        const needsRevisionCount = uWriting.filter((w) => w.status === 'needs_revision').length;
        const matchedWritingSkill = latestW.targetSkillCode
          ? domainSkillByCode.get(latestW.targetSkillCode) ?? null
          : null;
        writingDeficit = {
          latestSubmissionId: latestW.id,
          promptTitleAr: latestW.promptTitleAr,
          effectiveScore,
          status: latestW.status,
          weakestCriterionKey: weakestKey,
          weakestCriterionLabelAr: weakestLabelAr,
          weakestCriterionScore: weakestScore,
          weakestCriterionMax: weakestMax,
          needsRevisionCount,
          recommendedSkillId:
            matchedWritingSkill?.id ?? fallbackWritingSkill?.id ?? lowestSkill?.skillId ?? null,
          recommendedSkillTitle:
            matchedWritingSkill?.title ??
            fallbackWritingSkill?.title ??
            lowestSkill?.skillTitle ??
            'الكتابة والتعبير المنظم',
        };
      }

      // Signal 7: Audio Dictation Deficit
      let dictationDeficit: StudentDictationDeficitSignal | null = null;
      if (uDictation.length > 0) {
        const latestD = uDictation[0];
        const avgAcc = Math.round(
          uDictation.reduce((sum, d) => sum + d.accuracyPercent, 0) / uDictation.length
        );
        const catStats = new Map<
          string,
          { count: number; labelAr: string; skillId: number | null; skillTitle: string | null }
        >();
        for (const d of uDictation) {
          const items = Array.isArray(d.errorSummaryJson) ? d.errorSummaryJson : [];
          for (const rawItem of items) {
            const item = rawItem as Record<string, unknown>;
            const cat = String(item.category ?? item.errorCategory ?? item.errorType ?? '');
            const cnt = Number(item.count ?? 0);
            if (!cat || cnt <= 0) continue;
            const prev = catStats.get(cat);
            catStats.set(cat, {
              count: (prev?.count ?? 0) + cnt,
              labelAr: String(item.labelAr ?? prev?.labelAr ?? cat),
              skillId:
                typeof item.recommendedSkillId === 'number'
                  ? item.recommendedSkillId
                  : (prev?.skillId ?? null),
              skillTitle:
                typeof item.recommendedSkillTitle === 'string'
                  ? item.recommendedSkillTitle
                  : (prev?.skillTitle ?? null),
            });
          }
        }

        let dominantCat: string | null = null;
        let dominantLabelAr: string | null = null;
        let dominantCount = 0;
        let dominantSkillId: number | null = null;
        let dominantSkillTitle: string | null = null;

        for (const [cat, stat] of catStats.entries()) {
          if (stat.count > dominantCount) {
            dominantCount = stat.count;
            dominantCat = cat;
            dominantLabelAr = stat.labelAr;
            dominantSkillId = stat.skillId;
            dominantSkillTitle = stat.skillTitle;
          }
        }

        dictationDeficit = {
          attemptsCount: uDictation.length,
          averageAccuracyPct: avgAcc,
          latestAccuracyPct: latestD.accuracyPercent,
          dominantErrorCategory: dominantCat,
          dominantErrorLabelAr: dominantLabelAr,
          dominantErrorCount: dominantCount,
          recommendedSkillId:
            dominantSkillId ?? fallbackSpellingSkill?.id ?? lowestSkill?.skillId ?? null,
          recommendedSkillTitle:
            dominantSkillTitle ?? fallbackSpellingSkill?.title ?? lowestSkill?.skillTitle ?? 'الإملاء والرسم الصحيح',
        };
      }

      return {
        studentProfileId: spId,
        studentUserId: info.studentUserId,
        studentName: info.studentName,
        classroomId: info.classroomId,
        classroomName: info.classroomName,
        gradeLevel: info.gradeLevel,
        averageMasteryScore,
        foundationNeededCount,
        lowestMasterySkillId: lowestSkill?.skillId ?? null,
        lowestMasterySkillTitle: lowestSkill?.skillTitle ?? null,
        totalAttempts,
        overallAccuracyPercent,
        lastActivityAt,
        avgResponseTimeMs,
        repeatedErrors,
        oralFluency,
        writingDeficit,
        dictationDeficit,
      };
    });

    const computedAlerts = evaluateEarlyWarningSignals({ students: telemetryList });

    // Load currently open alerts for scanned students so we never insert duplicate open alerts
    // for the same (organizationId, studentProfileId, alertType) even if a sub-key changed
    const existingOpenAlerts = await withDbRetry(() =>
      db
        .select({
          id: earlyWarningAlerts.id,
          studentProfileId: earlyWarningAlerts.studentProfileId,
          alertType: earlyWarningAlerts.alertType,
          alertKey: earlyWarningAlerts.alertKey,
        })
        .from(earlyWarningAlerts)
        .where(
          and(
            eq(earlyWarningAlerts.organizationId, input.organizationId),
            inArray(earlyWarningAlerts.studentProfileId, studentProfileIds),
            eq(earlyWarningAlerts.status, 'open')
          )
        )
    );
    const openByStudentAndType = new Map<string, { id: number; alertKey: string }>();
    for (const row of existingOpenAlerts) {
      openByStudentAndType.set(`${row.studentProfileId}:${row.alertType}`, {
        id: row.id,
        alertKey: row.alertKey,
      });
    }

    // Upsert live alerts while preventing duplicate open alerts for the same student + cause
    for (const alert of computedAlerts) {
      const causeKey = `${alert.studentProfileId}:${alert.alertType}`;
      const existingOpen = openByStudentAndType.get(causeKey);

      if (existingOpen && existingOpen.alertKey !== alert.alertKey) {
        // Update the existing open alert for the same student & cause instead of creating a duplicate
        await withDbRetry(() =>
          db
            .update(earlyWarningAlerts)
            .set({
              classroomId: alert.classroomId,
              severity: alert.severity,
              titleAr: alert.titleAr,
              evidenceSummaryAr: alert.evidenceSummaryAr,
              recommendedActionAr: alert.recommendedActionAr,
              recommendedSkillId: alert.recommendedSkillId,
              metricsJson: alert.metrics,
              lastDetectedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(earlyWarningAlerts.id, existingOpen.id))
        );
        continue;
      }

      await withDbRetry(() =>
        db
          .insert(earlyWarningAlerts)
          .values({
            organizationId: input.organizationId,
            classroomId: alert.classroomId,
            studentProfileId: alert.studentProfileId,
            alertKey: alert.alertKey,
            alertType: alert.alertType,
            severity: alert.severity,
            status: 'open',
            titleAr: alert.titleAr,
            evidenceSummaryAr: alert.evidenceSummaryAr,
            recommendedActionAr: alert.recommendedActionAr,
            recommendedSkillId: alert.recommendedSkillId,
            metricsJson: alert.metrics,
            lastDetectedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [earlyWarningAlerts.organizationId, earlyWarningAlerts.alertKey],
            set: {
              classroomId: alert.classroomId,
              severity: alert.severity,
              titleAr: alert.titleAr,
              evidenceSummaryAr: alert.evidenceSummaryAr,
              recommendedActionAr: alert.recommendedActionAr,
              recommendedSkillId: alert.recommendedSkillId,
              metricsJson: alert.metrics,
              lastDetectedAt: new Date(),
              updatedAt: new Date(),
            },
          })
      );
    }
  }

  // 2. Query persisted alerts strictly within organization & scoped classrooms
  const allScopedAlerts = await withDbRetry(() =>
    db
      .select({
        alert: earlyWarningAlerts,
        studentName: users.fullName,
        studentUserId: students.userId,
        gradeLevel: students.gradeLevel,
        classroomName: classrooms.name,
        recommendedSkillTitle: skills.title,
      })
      .from(earlyWarningAlerts)
      .innerJoin(students, eq(earlyWarningAlerts.studentProfileId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .leftJoin(classrooms, eq(earlyWarningAlerts.classroomId, classrooms.id))
      .leftJoin(skills, eq(earlyWarningAlerts.recommendedSkillId, skills.id))
      .where(
        and(
          eq(earlyWarningAlerts.organizationId, input.organizationId),
          inArray(earlyWarningAlerts.classroomId, scopedClassroomIds)
        )
      )
      .orderBy(desc(earlyWarningAlerts.lastDetectedAt))
      .limit(120)
  );

  const summary = {
    openCount: 0,
    acknowledgedCount: 0,
    resolvedCount: 0,
    criticalOpenCount: 0,
    highOpenCount: 0,
    mediumOpenCount: 0,
  };

  for (const row of allScopedAlerts) {
    if (row.alert.status === 'open') {
      summary.openCount += 1;
      if (row.alert.severity === 'critical') summary.criticalOpenCount += 1;
      else if (row.alert.severity === 'high') summary.highOpenCount += 1;
      else summary.mediumOpenCount += 1;
    } else if (row.alert.status === 'acknowledged') {
      summary.acknowledgedCount += 1;
    } else if (row.alert.status === 'resolved') {
      summary.resolvedCount += 1;
    }
  }

  const statusFilter = input.statusFilter ?? 'open';
  const severityRank: Record<string, number> = { critical: 0, high: 1, medium: 2 };

  const filtered = allScopedAlerts
    .filter((row) => (statusFilter === 'all' ? true : row.alert.status === statusFilter))
    .sort((a, b) => {
      const rankDiff =
        (severityRank[a.alert.severity] ?? 3) - (severityRank[b.alert.severity] ?? 3);
      if (rankDiff !== 0) return rankDiff;
      return b.alert.lastDetectedAt.getTime() - a.alert.lastDetectedAt.getTime();
    })
    .map((row) => ({
      id: row.alert.id,
      alertKey: row.alert.alertKey,
      alertType: row.alert.alertType as EarlyWarningAlertType,
      severity: row.alert.severity as EarlyWarningSeverity,
      status: row.alert.status as 'open' | 'acknowledged' | 'resolved',
      classroomId: row.alert.classroomId,
      classroomName: row.classroomName ?? 'فصل دراسي',
      studentProfileId: row.alert.studentProfileId,
      studentUserId: row.studentUserId,
      studentName: row.studentName,
      gradeLevel: row.gradeLevel,
      titleAr: row.alert.titleAr,
      evidenceSummaryAr: row.alert.evidenceSummaryAr,
      recommendedActionAr: row.alert.recommendedActionAr,
      recommendedSkillId: row.alert.recommendedSkillId,
      recommendedSkillTitle: row.recommendedSkillTitle ?? null,
      metrics: (row.alert.metricsJson ?? {}) as Record<string, number | string>,
      resolutionNoteAr: row.alert.resolutionNoteAr,
      resolvedAt: row.alert.resolvedAt?.toISOString() ?? null,
      lastDetectedAt: row.alert.lastDetectedAt.toISOString(),
    }));

  return {
    alerts: filtered,
    summary,
    scannedStudentsCount: studentProfileIds.length,
  };
}

export async function updateEarlyWarningAlertStatus(input: {
  organizationId: number;
  alertId: number;
  actorUserId: number;
  actorRole: string;
  status: 'open' | 'acknowledged' | 'resolved';
  resolutionNoteAr?: string;
}) {
  const [existing] = await withDbRetry(() =>
    db
      .select()
      .from(earlyWarningAlerts)
      .where(
        and(
          eq(earlyWarningAlerts.id, input.alertId),
          eq(earlyWarningAlerts.organizationId, input.organizationId)
        )
      )
      .limit(1)
  );

  if (!existing) {
    throw new Error('التنبيه غير موجود ضمن هذه المؤسسة.');
  }

  if (input.actorRole === 'teacher') {
    const allowedClassroomIds = await resolveAllowedClassroomIds({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
    });
    if (!existing.classroomId || !allowedClassroomIds.includes(existing.classroomId)) {
      throw new Error('لا تملك صلاحية تحديث تنبيهات طلاب خارج فصولك المسندة.');
    }
  }

  const now = new Date();
  const trimmedNote = input.resolutionNoteAr?.trim() || null;

  const [updated] = await withDbRetry(() =>
    db
      .update(earlyWarningAlerts)
      .set({
        status: input.status,
        resolutionNoteAr: trimmedNote ?? existing.resolutionNoteAr,
        resolvedByUserId: input.status === 'open' ? null : input.actorUserId,
        resolvedAt: input.status === 'resolved' ? now : null,
        updatedAt: now,
      })
      .where(eq(earlyWarningAlerts.id, existing.id))
      .returning()
  );

  return {
    id: updated.id,
    status: updated.status as 'open' | 'acknowledged' | 'resolved',
    resolutionNoteAr: updated.resolutionNoteAr,
    resolvedAt: updated.resolvedAt?.toISOString() ?? null,
  };
}
