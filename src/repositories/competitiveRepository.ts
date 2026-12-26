import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  diagnosticAssessments,
  masteryCertificates,
  organizations,
  questionOptions,
  questions,
  remediationPlans,
  skills,
  skillUnits,
  sentenceLabAttempts,
  spacedRepetitionReviews,
  students,
  studentSkillMastery,
  users,
} from '../db/schema.ts';
import {
  buildDiagnosticGapMap,
  classifyReviewDueStatus,
  computeNextSpacedReview,
  DIAGNOSTIC_DURATION_SEC,
  evaluateSentenceLabInflection,
  evaluateSentenceLabRoleTagging,
  generateCertificateCode,
  getIntervalDaysForStage,
  INFLECTION_MARKS,
  isEligibleForUnitCertificate,
  SENTENCE_LAB_EXERCISES,
  SENTENCE_ROLE_PALETTE,
  type DiagnosticGapMap,
  type DiagnosticSkillAnswerInput,
  type InflectionMarkCode,
  type SentenceGrammaticalRole,
  type SentenceLabCategory,
} from '../shared/competitiveFeatures.ts';
import { evaluateStudentResponse, type QuestionRubric } from '../shared/grading.ts';
import { sanitizeQuestionForStudent, type StudentSafeQuestionPayload } from '../shared/mastery.ts';
import type { QuestionType } from '../shared/questions.ts';
import { ensureDefaultSkillUnitsSeeded } from './skillUnitsSeed.ts';
import { parseValidatedScore } from '../shared/remediationValidation.ts';
import { resolvePrimaryPrerequisiteSkillId } from './studentIdentity.ts';

// ============================================================
// 1. 5-MINUTE DIAGNOSTIC PLACEMENT & PERSONAL GAP MAP
// ============================================================

export interface DiagnosticQuestionDto extends StudentSafeQuestionPayload {
  skillCode: string;
  skillTitle: string;
  microSkillTag: string | null;
  unitTitle: string | null;
}

export interface DiagnosticStartResult {
  diagnosticId: number;
  durationLimitSec: number;
  startedAt: string;
  questions: DiagnosticQuestionDto[];
}

export interface DiagnosticRecordDto {
  id: number;
  status: string;
  durationLimitSec: number;
  elapsedSec: number;
  totalQuestions: number;
  correctCount: number;
  overallScore: number;
  gapMap: DiagnosticGapMap | null;
  startedAt: string;
  completedAt: string | null;
}

export async function startDiagnosticPlacement(params: {
  organizationId: number;
  studentId: number;
}): Promise<DiagnosticStartResult> {
  await ensureDefaultSkillUnitsSeeded();
  const { organizationId, studentId } = params;

  // Pick up to 8 approved/published MCQ/boolean questions spanning ordered micro-skills (ف-1..ف-7) first
  const skillRows = await db
    .select({
      skill: skills,
      unitTitle: skillUnits.title,
    })
    .from(skills)
    .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
    .where(eq(skills.publishStatus, 'published'))
    .orderBy(asc(skills.unitId), asc(skills.unitOrder), asc(skills.id));

  // Exclude unit mastery exam itself from diagnostic items so each micro-skill is probed cleanly
  const candidateSkills = skillRows.filter((r) => !r.skill.isUnitMasteryExam);
  const candidateSkillIds = candidateSkills.map((r) => r.skill.id);

  if (candidateSkillIds.length === 0) {
    throw new Error('لا توجد مهارات منشورة كافية لبدء الاختبار التشخيصي.');
  }

  const allApprovedQuestions = await db
    .select()
    .from(questions)
    .where(
      and(
        inArray(questions.skillId, candidateSkillIds),
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    )
    .orderBy(asc(questions.difficultyLevel), asc(questions.id));

  const questionsBySkill = new Map<number, typeof allApprovedQuestions>();
  for (const q of allApprovedQuestions) {
    const arr = questionsBySkill.get(q.skillId) ?? [];
    arr.push(q);
    questionsBySkill.set(q.skillId, arr);
  }

  // Prioritize skills belonging to a structured unit (e.g. وحدة الفاعل ف-1..ف-7) first, then others
  const prioritizedSkills = [
    ...candidateSkills.filter((r) => r.skill.unitId !== null),
    ...candidateSkills.filter((r) => r.skill.unitId === null),
  ];

  const chosenQuestions: Array<{
    q: (typeof allApprovedQuestions)[number];
    skillCode: string;
    skillTitle: string;
    microSkillTag: string | null;
    unitTitle: string | null;
  }> = [];

  // Pass 1: 1 representative question (prefer MCQ/boolean for fast 5-minute diagnostic) per skill, up to 8 skills
  for (const item of prioritizedSkills) {
    if (chosenQuestions.length >= 8) break;
    const pool = questionsBySkill.get(item.skill.id);
    if (!pool || pool.length === 0) continue;

    const preferred =
      pool.find((q) => q.questionType === 'mcq' || q.questionType === 'true_false') ?? pool[0];
    chosenQuestions.push({
      q: preferred,
      skillCode: item.skill.skillCode,
      skillTitle: item.skill.title,
      microSkillTag: item.skill.microSkillTag ?? null,
      unitTitle: item.unitTitle ?? null,
    });
  }

  // Pass 2: if fewer than 7 questions found, add a 2nd question from skills with multiple items
  if (chosenQuestions.length < 7) {
    const usedIds = new Set(chosenQuestions.map((c) => c.q.id));
    for (const item of prioritizedSkills) {
      if (chosenQuestions.length >= 8) break;
      const pool = questionsBySkill.get(item.skill.id) ?? [];
      const extra = pool.find(
        (q) => !usedIds.has(q.id) && (q.questionType === 'mcq' || q.questionType === 'true_false')
      );
      if (extra) {
        usedIds.add(extra.id);
        chosenQuestions.push({
          q: extra,
          skillCode: item.skill.skillCode,
          skillTitle: item.skill.title,
          microSkillTag: item.skill.microSkillTag ?? null,
          unitTitle: item.unitTitle ?? null,
        });
      }
    }
  }

  if (chosenQuestions.length === 0) {
    throw new Error('لا توجد أسئلة معتمدة كافية لبدء الاختبار التشخيصي.');
  }

  const chosenIds = chosenQuestions.map((c) => c.q.id);
  const allOptions = await db
    .select({
      questionId: questionOptions.questionId,
      optionKey: questionOptions.optionKey,
      optionText: questionOptions.optionText,
      sortOrder: questionOptions.sortOrder,
    })
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, chosenIds))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  const optionsMap = new Map<number, typeof allOptions>();
  for (const opt of allOptions) {
    const arr = optionsMap.get(opt.questionId) ?? [];
    arr.push(opt);
    optionsMap.set(opt.questionId, arr);
  }

  const safeQuestions: DiagnosticQuestionDto[] = chosenQuestions.map((item) => {
    const safe = sanitizeQuestionForStudent({
      id: item.q.id,
      skillId: item.q.skillId,
      questionText: item.q.questionText,
      questionType: item.q.questionType as QuestionType,
      difficultyLevel: item.q.difficultyLevel,
      expectedTimeSec: item.q.expectedTimeSec,
      gradeBand: item.q.gradeBand,
      hints: [],
      answerKeyJson: item.q.answerKeyJson ?? {},
      rubricJson: item.q.rubricJson ?? null,
      options: optionsMap.get(item.q.id) ?? [],
      hintsAllowed: false,
    });
    return {
      ...safe,
      skillCode: item.skillCode,
      skillTitle: item.skillTitle,
      microSkillTag: item.microSkillTag,
      unitTitle: item.unitTitle,
    };
  });

  const [created] = await db
    .insert(diagnosticAssessments)
    .values({
      organizationId,
      studentId,
      status: 'in_progress',
      durationLimitSec: DIAGNOSTIC_DURATION_SEC,
      totalQuestions: safeQuestions.length,
      questionIdsJson: chosenIds,
    })
    .returning();

  return {
    diagnosticId: created.id,
    durationLimitSec: created.durationLimitSec,
    startedAt: created.startedAt.toISOString(),
    questions: safeQuestions,
  };
}

export async function submitDiagnosticPlacement(params: {
  organizationId: number;
  studentId: number;
  diagnosticId: number;
  elapsedSec: number;
  answers: Array<{
    questionId: number;
    submittedAnswer: Record<string, unknown>;
  }>;
}): Promise<DiagnosticRecordDto> {
  const { organizationId, studentId, diagnosticId, elapsedSec, answers } = params;

  const [diag] = await db
    .select()
    .from(diagnosticAssessments)
    .where(
      and(
        eq(diagnosticAssessments.id, diagnosticId),
        eq(diagnosticAssessments.organizationId, organizationId),
        eq(diagnosticAssessments.studentId, studentId)
      )
    )
    .limit(1);

  if (!diag) {
    throw new Error('جلسة الاختبار التشخيصي غير موجودة.');
  }

  const questionIds = Array.isArray(diag.questionIdsJson) ? diag.questionIdsJson : [];
  if (questionIds.length === 0) {
    throw new Error('لا توجد أسئلة مرتبطة بهذا الاختبار التشخيصي.');
  }

  const [qRows, optRows] = await Promise.all([
    db
      .select({
        q: questions,
        skill: skills,
        unitTitle: skillUnits.title,
      })
      .from(questions)
      .innerJoin(skills, eq(questions.skillId, skills.id))
      .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
      .where(inArray(questions.id, questionIds)),
    db
      .select()
      .from(questionOptions)
      .where(inArray(questionOptions.questionId, questionIds))
      .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id)),
  ]);

  const optByQ = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const arr = optByQ.get(o.questionId) ?? [];
    arr.push(o);
    optByQ.set(o.questionId, arr);
  }

  const answerMap = new Map<number, Record<string, unknown>>();
  for (const a of answers) {
    answerMap.set(a.questionId, a.submittedAnswer);
  }

  const gradedInputs: DiagnosticSkillAnswerInput[] = [];

  for (const qId of questionIds) {
    const row = qRows.find((r) => r.q.id === qId);
    if (!row) continue;

    const submitted = answerMap.get(qId);
    let isCorrect = false;

    if (submitted) {
      const evaluation = evaluateStudentResponse({
        questionType: row.q.questionType as QuestionType,
        answerKey: row.q.answerKeyJson ?? {},
        options: optByQ.get(qId) ?? [],
        expectedErrorType: row.q.expectedErrorType,
        rubric: (row.q.rubricJson as QuestionRubric | null) ?? null,
        submittedAnswer: submitted,
      });
      isCorrect = evaluation.isCorrect;
    }

    gradedInputs.push({
      skillId: row.skill.id,
      skillCode: row.skill.skillCode,
      skillTitle: row.skill.title,
      microSkillTag: row.skill.microSkillTag ?? null,
      unitId: row.skill.unitId ?? null,
      unitTitle: row.unitTitle ?? null,
      isCorrect,
    });
  }

  const gapMap = buildDiagnosticGapMap(gradedInputs);
  const safeElapsed = Math.max(1, Math.min(DIAGNOSTIC_DURATION_SEC, Math.round(elapsedSec)));
  const now = new Date();

  const [updated] = await db
    .update(diagnosticAssessments)
    .set({
      status: 'completed',
      elapsedSec: safeElapsed,
      totalQuestions: gapMap.totalQuestions,
      correctCount: gapMap.correctCount,
      overallScore: gapMap.overallScore,
      gapMapJson: gapMap as unknown as Record<string, unknown>,
      completedAt: now,
    })
    .where(eq(diagnosticAssessments.id, diag.id))
    .returning();

  // Auto-seed custom remediation plans for top 2 detected gaps (atomic deduplication, active status, locked preScore)
  for (const gapSkill of gapMap.gaps.slice(0, 2)) {
    const primaryPrereqId = await resolvePrimaryPrerequisiteSkillId(gapSkill.skillId);
    const validatedPreScore = parseValidatedScore(gapSkill.accuracyPct, 'preScore');

    const insertedPlans = await db
      .insert(remediationPlans)
      .values({
        organizationId,
        studentId,
        skillId: gapSkill.skillId,
        planType: 'remediation',
        prerequisiteSkillId: primaryPrereqId,
        triggerErrorType: 'diagnostic_gap',
        status: 'active',
        interventionNotes: `تم رصد فجوة في «${gapSkill.skillTitle}» خلال الاختبار التشخيصي الأولي (٥ دقائق) — أُضيفت تلقائيًا إلى مسارك المخصّص.`,
        preScore: validatedPreScore,
        preScoreSource: validatedPreScore !== null ? 'diagnostic_placement' : 'none',
        preScoreLockedAt: validatedPreScore !== null ? now : null,
        closureType: null,
        closureReason: null,
      })
      .onConflictDoNothing()
      .returning({ id: remediationPlans.id });

    if (insertedPlans.length > 0) {
      await db.insert(auditLogs).values({
        organizationId,
        actorUserId: null,
        actorRole: 'system',
        action: 'remediation.diagnostic_auto_created',
        resourceType: 'remediation_plan',
        resourceId: String(insertedPlans[0].id),
        metadataJson: {
          diagnosticId: updated.id,
          studentId,
          skillId: gapSkill.skillId,
          prerequisiteSkillId: primaryPrereqId,
          preScore: validatedPreScore,
          planType: 'remediation',
          status: 'active',
        },
      });
    }
  }

  return {
    id: updated.id,
    status: updated.status,
    durationLimitSec: updated.durationLimitSec,
    elapsedSec: updated.elapsedSec,
    totalQuestions: updated.totalQuestions,
    correctCount: updated.correctCount,
    overallScore: updated.overallScore,
    gapMap,
    startedAt: updated.startedAt.toISOString(),
    completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
  };
}

export async function getStudentLatestDiagnostics(params: {
  organizationId: number;
  studentId: number;
}): Promise<DiagnosticRecordDto[]> {
  const rows = await db
    .select()
    .from(diagnosticAssessments)
    .where(
      and(
        eq(diagnosticAssessments.organizationId, params.organizationId),
        eq(diagnosticAssessments.studentId, params.studentId),
        eq(diagnosticAssessments.status, 'completed')
      )
    )
    .orderBy(desc(diagnosticAssessments.completedAt), desc(diagnosticAssessments.id))
    .limit(5);

  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    durationLimitSec: r.durationLimitSec,
    elapsedSec: r.elapsedSec,
    totalQuestions: r.totalQuestions,
    correctCount: r.correctCount,
    overallScore: r.overallScore,
    gapMap: (r.gapMapJson as unknown as DiagnosticGapMap | null) ?? null,
    startedAt: r.startedAt.toISOString(),
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
  }));
}

export interface SchoolDiagnosticReadinessDto {
  organizationId: number;
  totalStudentsInOrg: number;
  assessedStudentsCount: number;
  completionRatePct: number;
  averageScore: number;
  topSchoolGaps: Array<{
    skillId: number;
    skillTitle: string;
    microSkillTag: string | null;
    studentsWithGap: number;
    avgAccuracyPct: number;
  }>;
  recentAssessments: Array<{
    studentName: string;
    overallScore: number;
    gapsCount: number;
    strengthsCount: number;
    completedAt: string;
  }>;
}

export async function getSchoolDiagnosticReadinessSummary(
  organizationId: number
): Promise<SchoolDiagnosticReadinessDto> {
  const [studentCountRow, completedRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(students)
      .where(eq(students.organizationId, organizationId)),
    db
      .select({
        diag: diagnosticAssessments,
        studentName: users.fullName,
      })
      .from(diagnosticAssessments)
      .innerJoin(students, eq(diagnosticAssessments.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(diagnosticAssessments.organizationId, organizationId),
          eq(diagnosticAssessments.status, 'completed')
        )
      )
      .orderBy(desc(diagnosticAssessments.completedAt), desc(diagnosticAssessments.id)),
  ]);

  const totalStudentsInOrg = studentCountRow[0]?.count ?? 0;

  // Keep latest completed diagnostic per student
  const latestByStudent = new Map<number, (typeof completedRows)[number]>();
  for (const row of completedRows) {
    if (!latestByStudent.has(row.diag.studentId)) {
      latestByStudent.set(row.diag.studentId, row);
    }
  }

  const latestList = Array.from(latestByStudent.values());
  const assessedStudentsCount = latestList.length;
  const completionRatePct =
    totalStudentsInOrg > 0
      ? Math.min(100, Math.round((assessedStudentsCount / totalStudentsInOrg) * 100))
      : 0;
  const averageScore =
    assessedStudentsCount > 0
      ? Math.round(
          latestList.reduce((acc, item) => acc + item.diag.overallScore, 0) / assessedStudentsCount
        )
      : 0;

  const gapAgg = new Map<
    number,
    {
      skillId: number;
      skillTitle: string;
      microSkillTag: string | null;
      studentsWithGap: number;
      accuracySum: number;
      samples: number;
    }
  >();

  for (const item of latestList) {
    const gm = item.diag.gapMapJson as unknown as DiagnosticGapMap | null;
    if (!gm || !Array.isArray(gm.skillBreakdown)) continue;
    for (const sk of gm.skillBreakdown) {
      const existing = gapAgg.get(sk.skillId) ?? {
        skillId: sk.skillId,
        skillTitle: sk.skillTitle,
        microSkillTag: sk.microSkillTag ?? null,
        studentsWithGap: 0,
        accuracySum: 0,
        samples: 0,
      };
      existing.samples += 1;
      existing.accuracySum += sk.accuracyPct;
      if (sk.band === 'gap') existing.studentsWithGap += 1;
      gapAgg.set(sk.skillId, existing);
    }
  }

  const topSchoolGaps = Array.from(gapAgg.values())
    .map((g) => ({
      skillId: g.skillId,
      skillTitle: g.skillTitle,
      microSkillTag: g.microSkillTag,
      studentsWithGap: g.studentsWithGap,
      avgAccuracyPct: g.samples > 0 ? Math.round(g.accuracySum / g.samples) : 0,
    }))
    .sort((a, b) => b.studentsWithGap - a.studentsWithGap || a.avgAccuracyPct - b.avgAccuracyPct)
    .slice(0, 6);

  const recentAssessments = latestList.slice(0, 8).map((item) => {
    const gm = item.diag.gapMapJson as unknown as DiagnosticGapMap | null;
    return {
      studentName: item.studentName,
      overallScore: item.diag.overallScore,
      gapsCount: gm?.gaps?.length ?? 0,
      strengthsCount: gm?.strengths?.length ?? 0,
      completedAt: (item.diag.completedAt ?? item.diag.startedAt).toISOString(),
    };
  });

  return {
    organizationId,
    totalStudentsInOrg,
    assessedStudentsCount,
    completionRatePct,
    averageScore,
    topSchoolGaps,
    recentAssessments,
  };
}

// ============================================================
// 2. SMART SPACED REPETITION (3 -> 10 -> 30 -> 60 DAYS)
// ============================================================

export async function scheduleSpacedRepetitionForMastery(params: {
  organizationId: number;
  studentId: number;
  skillId: number;
  unitId?: number | null;
}): Promise<void> {
  const { organizationId, studentId, skillId, unitId = null } = params;
  const now = new Date();
  const stage1Days = getIntervalDaysForStage(1); // 3 days
  const firstDueAt = new Date(now.getTime() + stage1Days * 24 * 60 * 60 * 1000);

  const [existing] = await db
    .select()
    .from(spacedRepetitionReviews)
    .where(
      and(
        eq(spacedRepetitionReviews.organizationId, organizationId),
        eq(spacedRepetitionReviews.studentId, studentId),
        eq(spacedRepetitionReviews.skillId, skillId)
      )
    )
    .limit(1);

  if (!existing) {
    await db.insert(spacedRepetitionReviews).values({
      organizationId,
      studentId,
      skillId,
      unitId,
      intervalStage: 1,
      intervalDays: stage1Days,
      dueAt: firstDueAt,
      retentionScore: 100,
      consecutivePasses: 0,
      status: 'scheduled',
      updatedAt: now,
    });
  }
}

export interface SpacedReviewItemDto {
  id: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  microSkillTag: string | null;
  unitTitle: string | null;
  intervalStage: number;
  intervalDays: number;
  dueAt: string;
  lastReviewedAt: string | null;
  retentionScore: number;
  consecutivePasses: number;
  status: string;
  dueState: 'due_now' | 'due_soon' | 'scheduled' | 'mastered_long_term';
  daysRemaining: number;
}

export interface SpacedRepetitionOverviewDto {
  dueNowCount: number;
  dueSoonCount: number;
  scheduledCount: number;
  masteredLongTermCount: number;
  reviews: SpacedReviewItemDto[];
}

export async function listStudentSpacedReviews(params: {
  organizationId: number;
  studentId: number;
}): Promise<SpacedRepetitionOverviewDto> {
  const { organizationId, studentId } = params;

  // Auto-backfill any verified skills that don't yet have a spaced review entry
  const verifiedSkills = await db
    .select({
      skillId: studentSkillMastery.skillId,
      unitId: skills.unitId,
    })
    .from(studentSkillMastery)
    .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
    .where(
      and(
        eq(studentSkillMastery.organizationId, organizationId),
        eq(studentSkillMastery.studentId, studentId),
        eq(studentSkillMastery.verificationStatus, 'verified')
      )
    );

  for (const vs of verifiedSkills) {
    await scheduleSpacedRepetitionForMastery({
      organizationId,
      studentId,
      skillId: vs.skillId,
      unitId: vs.unitId,
    });
  }

  const rows = await db
    .select({
      review: spacedRepetitionReviews,
      skillCode: skills.skillCode,
      skillTitle: skills.title,
      microSkillTag: skills.microSkillTag,
      unitTitle: skillUnits.title,
    })
    .from(spacedRepetitionReviews)
    .innerJoin(skills, eq(spacedRepetitionReviews.skillId, skills.id))
    .leftJoin(skillUnits, eq(spacedRepetitionReviews.unitId, skillUnits.id))
    .where(
      and(
        eq(spacedRepetitionReviews.organizationId, organizationId),
        eq(spacedRepetitionReviews.studentId, studentId)
      )
    )
    .orderBy(asc(spacedRepetitionReviews.dueAt), asc(spacedRepetitionReviews.id));

  const now = new Date();
  let dueNowCount = 0;
  let dueSoonCount = 0;
  let scheduledCount = 0;
  let masteredLongTermCount = 0;

  const reviews: SpacedReviewItemDto[] = rows.map((r) => {
    const { state, daysRemaining } = classifyReviewDueStatus(
      r.review.dueAt,
      r.review.status,
      now
    );
    if (state === 'due_now') dueNowCount += 1;
    else if (state === 'due_soon') dueSoonCount += 1;
    else if (state === 'mastered_long_term') masteredLongTermCount += 1;
    else scheduledCount += 1;

    return {
      id: r.review.id,
      skillId: r.review.skillId,
      skillCode: r.skillCode,
      skillTitle: r.skillTitle,
      microSkillTag: r.microSkillTag ?? null,
      unitTitle: r.unitTitle ?? null,
      intervalStage: r.review.intervalStage,
      intervalDays: r.review.intervalDays,
      dueAt: r.review.dueAt.toISOString(),
      lastReviewedAt: r.review.lastReviewedAt ? r.review.lastReviewedAt.toISOString() : null,
      retentionScore: r.review.retentionScore,
      consecutivePasses: r.review.consecutivePasses,
      status: r.review.status,
      dueState: state,
      daysRemaining,
    };
  });

  return {
    dueNowCount,
    dueSoonCount,
    scheduledCount,
    masteredLongTermCount,
    reviews,
  };
}

export async function startQuickSpacedReviewQuiz(params: {
  organizationId: number;
  studentId: number;
  reviewId: number;
}): Promise<{
  reviewId: number;
  skillId: number;
  skillTitle: string;
  intervalStage: number;
  intervalDays: number;
  questions: StudentSafeQuestionPayload[];
}> {
  const { organizationId, studentId, reviewId } = params;

  const [row] = await db
    .select({
      review: spacedRepetitionReviews,
      skillTitle: skills.title,
    })
    .from(spacedRepetitionReviews)
    .innerJoin(skills, eq(spacedRepetitionReviews.skillId, skills.id))
    .where(
      and(
        eq(spacedRepetitionReviews.id, reviewId),
        eq(spacedRepetitionReviews.organizationId, organizationId),
        eq(spacedRepetitionReviews.studentId, studentId)
      )
    )
    .limit(1);

  if (!row) {
    throw new Error('سجل المراجعة المتباعدة غير موجود.');
  }

  const qRows = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.skillId, row.review.skillId),
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    )
    .orderBy(asc(questions.difficultyLevel), asc(questions.id))
    .limit(3);

  if (qRows.length === 0) {
    throw new Error('لا توجد أسئلة معتمدة كافية لمراجعة هذه المهارة حاليًا.');
  }

  const qIds = qRows.map((q) => q.id);
  const optRows = await db
    .select({
      questionId: questionOptions.questionId,
      optionKey: questionOptions.optionKey,
      optionText: questionOptions.optionText,
      sortOrder: questionOptions.sortOrder,
    })
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, qIds))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  const optMap = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const arr = optMap.get(o.questionId) ?? [];
    arr.push(o);
    optMap.set(o.questionId, arr);
  }

  const safeQuestions = qRows.map((q) =>
    sanitizeQuestionForStudent({
      id: q.id,
      skillId: q.skillId,
      questionText: q.questionText,
      questionType: q.questionType as QuestionType,
      difficultyLevel: q.difficultyLevel,
      expectedTimeSec: q.expectedTimeSec,
      gradeBand: q.gradeBand,
      hints: [],
      answerKeyJson: q.answerKeyJson ?? {},
      rubricJson: q.rubricJson ?? null,
      options: optMap.get(q.id) ?? [],
      hintsAllowed: false,
    })
  );

  return {
    reviewId: row.review.id,
    skillId: row.review.skillId,
    skillTitle: row.skillTitle,
    intervalStage: row.review.intervalStage,
    intervalDays: row.review.intervalDays,
    questions: safeQuestions,
  };
}

export async function submitSpacedReviewQuiz(params: {
  organizationId: number;
  studentId: number;
  reviewId: number;
  answers: Array<{
    questionId: number;
    submittedAnswer: Record<string, unknown>;
  }>;
}): Promise<{
  passed: boolean;
  scorePct: number;
  correctCount: number;
  totalCount: number;
  nextStage: number;
  nextIntervalDays: number;
  nextDueAt: string;
  retentionScore: number;
  status: string;
  messageAr: string;
}> {
  const { organizationId, studentId, reviewId, answers } = params;

  const [review] = await db
    .select()
    .from(spacedRepetitionReviews)
    .where(
      and(
        eq(spacedRepetitionReviews.id, reviewId),
        eq(spacedRepetitionReviews.organizationId, organizationId),
        eq(spacedRepetitionReviews.studentId, studentId)
      )
    )
    .limit(1);

  if (!review) {
    throw new Error('سجل المراجعة غير موجود.');
  }

  const qIds = answers.map((a) => a.questionId);
  if (qIds.length === 0) {
    throw new Error('يرجى الإجابة عن أسئلة المراجعة أولًا.');
  }

  const [qRows, optRows] = await Promise.all([
    db
      .select()
      .from(questions)
      .where(and(eq(questions.skillId, review.skillId), inArray(questions.id, qIds))),
    db
      .select()
      .from(questionOptions)
      .where(inArray(questionOptions.questionId, qIds))
      .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id)),
  ]);

  const optMap = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const arr = optMap.get(o.questionId) ?? [];
    arr.push(o);
    optMap.set(o.questionId, arr);
  }

  let correctCount = 0;
  let totalCount = 0;
  for (const ans of answers) {
    const q = qRows.find((r) => r.id === ans.questionId);
    if (!q) continue;
    totalCount += 1;
    const evaluation = evaluateStudentResponse({
      questionType: q.questionType as QuestionType,
      answerKey: q.answerKeyJson ?? {},
      options: optMap.get(q.id) ?? [],
      expectedErrorType: q.expectedErrorType,
      rubric: (q.rubricJson as QuestionRubric | null) ?? null,
      submittedAnswer: ans.submittedAnswer,
    });
    if (evaluation.isCorrect) correctCount += 1;
  }

  const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const passed = scorePct >= 67;
  const now = new Date();

  const next = computeNextSpacedReview({
    currentStage: review.intervalStage,
    consecutivePasses: review.consecutivePasses,
    retentionScore: review.retentionScore,
    passed,
    now,
  });

  await db
    .update(spacedRepetitionReviews)
    .set({
      intervalStage: next.nextStage,
      intervalDays: next.nextIntervalDays,
      dueAt: next.nextDueAt,
      lastReviewedAt: now,
      retentionScore: next.nextRetentionScore,
      consecutivePasses: next.nextConsecutivePasses,
      status: next.status,
      updatedAt: now,
    })
    .where(eq(spacedRepetitionReviews.id, review.id));

  const messageAr = passed
    ? next.status === 'completed'
      ? 'ممتاز! ثبتت القاعدة اللغوية في ذاكرتك طويلة المدى بنجاح.'
      : `رائع! تم تأكيد ثبات القاعدة وانتقلت للمرحلة التالية (مراجعة بعد ${next.nextIntervalDays} يومًا).`
    : 'تحتاج القاعدة إلى تثبيت سريع؛ أُعيدت جدولة المراجعة بعد 3 أيام لضمان عدم النسيان.';

  return {
    passed,
    scorePct,
    correctCount,
    totalCount,
    nextStage: next.nextStage,
    nextIntervalDays: next.nextIntervalDays,
    nextDueAt: next.nextDueAt.toISOString(),
    retentionScore: next.nextRetentionScore,
    status: next.status,
    messageAr,
  };
}

// ============================================================
// 3. VERIFIED UNIT MASTERY CERTIFICATES
// ============================================================

export interface MasteryCertificateDto {
  id: number;
  certificateCode: string;
  unitId: number;
  recipientName: string;
  organizationName: string;
  unitTitle: string;
  masteryScore: number;
  verifiedSkillsCount: number;
  totalSkillsCount: number;
  issuedAt: string;
  isValid: boolean;
}

export interface UnitCertificateProgressDto {
  unitId: number;
  unitCode: string;
  unitTitle: string;
  verifiedCount: number;
  totalCount: number;
  examVerified: boolean;
  isEligible: boolean;
  certificate: MasteryCertificateDto | null;
}

export async function issueUnitMasteryCertificateIfEligible(params: {
  organizationId: number;
  studentId: number;
  unitId: number;
  masteryScoreOverride?: number;
}): Promise<MasteryCertificateDto | null> {
  const { organizationId, studentId, unitId, masteryScoreOverride } = params;

  // Check if already issued
  const [existing] = await db
    .select()
    .from(masteryCertificates)
    .where(
      and(
        eq(masteryCertificates.organizationId, organizationId),
        eq(masteryCertificates.studentId, studentId),
        eq(masteryCertificates.unitId, unitId)
      )
    )
    .limit(1);

  if (existing) {
    return {
      id: existing.id,
      certificateCode: existing.certificateCode,
      unitId: existing.unitId,
      recipientName: existing.recipientName,
      organizationName: existing.organizationName,
      unitTitle: existing.unitTitle,
      masteryScore: existing.masteryScore,
      verifiedSkillsCount: existing.verifiedSkillsCount,
      totalSkillsCount: existing.totalSkillsCount,
      issuedAt: existing.issuedAt.toISOString(),
      isValid: existing.revokedAt === null,
    };
  }

  const [unitRow, unitSkills, studentRow, orgRow] = await Promise.all([
    db.select().from(skillUnits).where(eq(skillUnits.id, unitId)).limit(1),
    db
      .select({ id: skills.id, isUnitMasteryExam: skills.isUnitMasteryExam })
      .from(skills)
      .where(eq(skills.unitId, unitId)),
    db
      .select({ fullName: users.fullName })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .where(and(eq(students.id, studentId), eq(students.organizationId, organizationId)))
      .limit(1),
    db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, organizationId)).limit(1),
  ]);

  const unit = unitRow[0];
  if (!unit || unitSkills.length === 0) return null;

  const skillIds = unitSkills.map((s) => s.id);
  const masteryRows = await db
    .select()
    .from(studentSkillMastery)
    .where(
      and(
        eq(studentSkillMastery.organizationId, organizationId),
        eq(studentSkillMastery.studentId, studentId),
        inArray(studentSkillMastery.skillId, skillIds)
      )
    );

  const masteryMap = new Map(masteryRows.map((m) => [m.skillId, m]));
  const verifiedSkillsCount = unitSkills.filter(
    (s) => masteryMap.get(s.id)?.verificationStatus === 'verified'
  ).length;
  const examSkill = unitSkills.find((s) => s.isUnitMasteryExam);
  const examVerified = examSkill
    ? masteryMap.get(examSkill.id)?.verificationStatus === 'verified'
    : false;

  const eligible = isEligibleForUnitCertificate({
    examVerified,
    verifiedMicroSkillsCount: verifiedSkillsCount,
    totalMicroSkillsCount: unitSkills.length,
  });

  if (!eligible) return null;

  const scores = masteryRows.map((m) => Math.round(Number(m.masteryScore))).filter((n) => n > 0);
  const computedAvg =
    scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 95;
  const finalScore = Math.max(85, Math.min(100, masteryScoreOverride ?? computedAvg));

  // Generate collision-safe unique code
  let code = generateCertificateCode();
  for (let i = 0; i < 5; i += 1) {
    const [collision] = await db
      .select({ id: masteryCertificates.id })
      .from(masteryCertificates)
      .where(eq(masteryCertificates.certificateCode, code))
      .limit(1);
    if (!collision) break;
    code = generateCertificateCode();
  }

  const [inserted] = await db
    .insert(masteryCertificates)
    .values({
      organizationId,
      studentId,
      unitId,
      certificateCode: code,
      recipientName: studentRow[0]?.fullName ?? 'طالب متميّز',
      organizationName: orgRow[0]?.name ?? 'منصة المهارات العربية',
      unitTitle: unit.title,
      masteryScore: finalScore,
      verifiedSkillsCount: Math.max(verifiedSkillsCount, examVerified ? unitSkills.length : verifiedSkillsCount),
      totalSkillsCount: unitSkills.length,
    })
    .returning();

  return {
    id: inserted.id,
    certificateCode: inserted.certificateCode,
    unitId: inserted.unitId,
    recipientName: inserted.recipientName,
    organizationName: inserted.organizationName,
    unitTitle: inserted.unitTitle,
    masteryScore: inserted.masteryScore,
    verifiedSkillsCount: inserted.verifiedSkillsCount,
    totalSkillsCount: inserted.totalSkillsCount,
    issuedAt: inserted.issuedAt.toISOString(),
    isValid: inserted.revokedAt === null,
  };
}

export async function listStudentCertificatesAndUnits(params: {
  organizationId: number;
  studentId: number;
}): Promise<{
  certificates: MasteryCertificateDto[];
  unitProgress: UnitCertificateProgressDto[];
}> {
  await ensureDefaultSkillUnitsSeeded();
  const { organizationId, studentId } = params;

  const [unitsRows, skillsRows, masteryRows, certRows] = await Promise.all([
    db.select().from(skillUnits).orderBy(asc(skillUnits.sortOrder), asc(skillUnits.id)),
    db
      .select({
        id: skills.id,
        unitId: skills.unitId,
        isUnitMasteryExam: skills.isUnitMasteryExam,
      })
      .from(skills)
      .where(eq(skills.publishStatus, 'published')),
    db
      .select()
      .from(studentSkillMastery)
      .where(
        and(
          eq(studentSkillMastery.organizationId, organizationId),
          eq(studentSkillMastery.studentId, studentId)
        )
      ),
    db
      .select()
      .from(masteryCertificates)
      .where(
        and(
          eq(masteryCertificates.organizationId, organizationId),
          eq(masteryCertificates.studentId, studentId)
        )
      )
      .orderBy(desc(masteryCertificates.issuedAt)),
  ]);

  const masteryMap = new Map(masteryRows.map((m) => [m.skillId, m]));
  const certByUnit = new Map<number, MasteryCertificateDto>();

  const certificates: MasteryCertificateDto[] = certRows.map((c) => {
    const dto: MasteryCertificateDto = {
      id: c.id,
      certificateCode: c.certificateCode,
      unitId: c.unitId,
      recipientName: c.recipientName,
      organizationName: c.organizationName,
      unitTitle: c.unitTitle,
      masteryScore: c.masteryScore,
      verifiedSkillsCount: c.verifiedSkillsCount,
      totalSkillsCount: c.totalSkillsCount,
      issuedAt: c.issuedAt.toISOString(),
      isValid: c.revokedAt === null,
    };
    certByUnit.set(c.unitId, dto);
    return dto;
  });

  const unitProgress: UnitCertificateProgressDto[] = unitsRows.map((u) => {
    const uSkills = skillsRows.filter((s) => s.unitId === u.id);
    const verifiedCount = uSkills.filter(
      (s) => masteryMap.get(s.id)?.verificationStatus === 'verified'
    ).length;
    const examSkill = uSkills.find((s) => s.isUnitMasteryExam);
    const examVerified = examSkill
      ? masteryMap.get(examSkill.id)?.verificationStatus === 'verified'
      : false;
    const isEligible = isEligibleForUnitCertificate({
      examVerified,
      verifiedMicroSkillsCount: verifiedCount,
      totalMicroSkillsCount: uSkills.length,
    });

    return {
      unitId: u.id,
      unitCode: u.unitCode,
      unitTitle: u.title,
      verifiedCount,
      totalCount: uSkills.length,
      examVerified,
      isEligible,
      certificate: certByUnit.get(u.id) ?? null,
    };
  });

  return { certificates, unitProgress };
}

export async function verifyCertificateByCode(rawCode: string): Promise<{
  found: boolean;
  certificate?: {
    certificateCode: string;
    recipientName: string;
    organizationName: string;
    unitTitle: string;
    masteryScore: number;
    verifiedSkillsCount: number;
    totalSkillsCount: number;
    issuedAt: string;
    isValid: boolean;
  };
}> {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized || normalized.length < 6 || normalized.length > 32) {
    return { found: false };
  }

  const [cert] = await db
    .select({
      certificateCode: masteryCertificates.certificateCode,
      recipientName: masteryCertificates.recipientName,
      organizationName: masteryCertificates.organizationName,
      unitTitle: masteryCertificates.unitTitle,
      masteryScore: masteryCertificates.masteryScore,
      verifiedSkillsCount: masteryCertificates.verifiedSkillsCount,
      totalSkillsCount: masteryCertificates.totalSkillsCount,
      issuedAt: masteryCertificates.issuedAt,
      revokedAt: masteryCertificates.revokedAt,
    })
    .from(masteryCertificates)
    .where(eq(masteryCertificates.certificateCode, normalized))
    .limit(1);

  if (!cert) return { found: false };

  // Strict PII boundary: zero emails, user IDs, or student IDs exposed
  return {
    found: true,
    certificate: {
      certificateCode: cert.certificateCode,
      recipientName: cert.recipientName,
      organizationName: cert.organizationName,
      unitTitle: cert.unitTitle,
      masteryScore: cert.masteryScore,
      verifiedSkillsCount: cert.verifiedSkillsCount,
      totalSkillsCount: cert.totalSkillsCount,
      issuedAt: cert.issuedAt.toISOString(),
      isValid: cert.revokedAt === null,
    },
  };
}

// ============================================================
// 4. INTERACTIVE ARABIC VISUAL SENTENCE PARSING & INFLECTION LAB
// ============================================================

export interface SentenceLabSafeExerciseDto {
  code: string;
  unitCode: string;
  unitTitleAr: string;
  labCategory: SentenceLabCategory;
  relevantRoles: SentenceGrammaticalRole[];
  microSkillTag: string;
  titleAr: string;
  difficulty: 'أساسي' | 'متوسط' | 'تحدٍّ';
  promptRoleAr: string;
  promptInflectionAr: string;
  sentenceDisplay: string;
  tokens: Array<{ index: number; text: string }>;
  inflectionTarget: {
    tokenIndex: number;
    wordUnmarked: string;
  };
  roleTaggingSolved: boolean;
  inflectionSolved: boolean;
  bestRoleScore: number;
  bestInflectionScore: number;
}

export async function getSentenceLabOverview(params: {
  organizationId: number;
  studentId: number;
}): Promise<{
  totalExercises: number;
  roleSolvedCount: number;
  inflectionSolvedCount: number;
  rolePalette: typeof SENTENCE_ROLE_PALETTE;
  inflectionMarks: typeof INFLECTION_MARKS;
  exercises: SentenceLabSafeExerciseDto[];
}> {
  const attempts = await db
    .select()
    .from(sentenceLabAttempts)
    .where(
      and(
        eq(sentenceLabAttempts.organizationId, params.organizationId),
        eq(sentenceLabAttempts.studentId, params.studentId)
      )
    );

  const statsMap = new Map<
    string,
    { roleSolved: boolean; inflectionSolved: boolean; bestRole: number; bestInflection: number }
  >();

  for (const a of attempts) {
    const cur = statsMap.get(a.exerciseCode) ?? {
      roleSolved: false,
      inflectionSolved: false,
      bestRole: 0,
      bestInflection: 0,
    };
    if (a.mode === 'role_tagging') {
      if (a.isCorrect) cur.roleSolved = true;
      cur.bestRole = Math.max(cur.bestRole, a.scoreAwarded);
    } else if (a.mode === 'inflection_marking') {
      if (a.isCorrect) cur.inflectionSolved = true;
      cur.bestInflection = Math.max(cur.bestInflection, a.scoreAwarded);
    }
    statsMap.set(a.exerciseCode, cur);
  }

  let roleSolvedCount = 0;
  let inflectionSolvedCount = 0;

  // Strip answer keys (roles & correctMark) before sending to student client
  const exercises: SentenceLabSafeExerciseDto[] = SENTENCE_LAB_EXERCISES.map((ex) => {
    const st = statsMap.get(ex.code);
    const roleTaggingSolved = st?.roleSolved ?? false;
    const inflectionSolved = st?.inflectionSolved ?? false;
    if (roleTaggingSolved) roleSolvedCount += 1;
    if (inflectionSolved) inflectionSolvedCount += 1;

    return {
      code: ex.code,
      unitCode: ex.unitCode,
      unitTitleAr: ex.unitTitleAr,
      labCategory: ex.labCategory,
      relevantRoles: ex.relevantRoles,
      microSkillTag: ex.microSkillTag,
      titleAr: ex.titleAr,
      difficulty: ex.difficulty,
      promptRoleAr: ex.promptRoleAr,
      promptInflectionAr: ex.promptInflectionAr,
      sentenceDisplay: ex.sentenceDisplay,
      tokens: ex.tokens.map((t) => ({ index: t.index, text: t.text })),
      inflectionTarget: {
        tokenIndex: ex.inflectionTarget.tokenIndex,
        wordUnmarked: ex.inflectionTarget.wordUnmarked,
      },
      roleTaggingSolved,
      inflectionSolved,
      bestRoleScore: st?.bestRole ?? 0,
      bestInflectionScore: st?.bestInflection ?? 0,
    };
  });

  return {
    totalExercises: exercises.length,
    roleSolvedCount,
    inflectionSolvedCount,
    rolePalette: SENTENCE_ROLE_PALETTE,
    inflectionMarks: INFLECTION_MARKS,
    exercises,
  };
}

export async function submitSentenceLabAttempt(params: {
  organizationId: number;
  studentId: number;
  exerciseCode: string;
  mode: 'role_tagging' | 'inflection_marking';
  selectedRolesByIndex?: Record<string, SentenceGrammaticalRole>;
  selectedMark?: InflectionMarkCode;
}) {
  const { organizationId, studentId, exerciseCode, mode, selectedRolesByIndex, selectedMark } =
    params;

  if (mode === 'role_tagging') {
    const normalizedMap: Record<number, SentenceGrammaticalRole> = {};
    for (const [k, v] of Object.entries(selectedRolesByIndex ?? {})) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0) {
        normalizedMap[idx] = v;
      }
    }

    const evaluation = evaluateSentenceLabRoleTagging(exerciseCode, normalizedMap);
    await db.insert(sentenceLabAttempts).values({
      organizationId,
      studentId,
      exerciseCode,
      mode: 'role_tagging',
      isCorrect: evaluation.isCorrect,
      scoreAwarded: evaluation.scoreAwarded,
      submittedJson: { selectedRolesByIndex: normalizedMap },
    });

    return { mode: 'role_tagging' as const, evaluation };
  }

  if (!selectedMark) {
    throw new Error('يرجى اختيار العلامة الإعرابية أولًا.');
  }

  const evaluation = evaluateSentenceLabInflection(exerciseCode, selectedMark);
  await db.insert(sentenceLabAttempts).values({
    organizationId,
    studentId,
    exerciseCode,
    mode: 'inflection_marking',
    isCorrect: evaluation.isCorrect,
    scoreAwarded: evaluation.scoreAwarded,
    submittedJson: { selectedMark },
  });

  return { mode: 'inflection_marking' as const, evaluation };
}
