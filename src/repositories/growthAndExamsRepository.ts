import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classrooms,
  enrollments,
  examBlueprints,
  interventionBatches,
  masarReadingPassageItems,
  masarReadingPassages,
  organizations,
  questionOptions,
  questions,
  remediationPlans,
  skills,
  skillUnits,
  spacedRepetitionReviews,
  sentenceLabAttempts,
  studentResponses,
  students,
  studentSkillMastery,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import { recordAuditLog } from './auditRepository.ts';
import { ensureDefaultSkillUnitsSeeded } from './skillUnitsSeed.ts';
import { ensureBuiltInMasarPassagesSeeded } from './masarPassagesRepository.ts';
import {
  assembleExamFromBlueprint,
  buildDifferentiatedGroups,
  buildParentWeeklyDigest,
  computeWeeklyChallengeRankings,
  mapCognitiveLevelToBucket,
  type BlueprintUnitRow,
  type CognitiveDistributionInput,
  type ExamQuestionCandidate,
  type ParentWeeklyDigestDto,
  type StudentGapSignalInput,
  type SuggestedInterventionGroup,
  type WeeklyChallengeResult,
  type WeeklyStudentActivityInput,
} from '../shared/growthAndExams.ts';
import type { UserRole } from '../shared/rbac.ts';
import {
  assertMandatoryIdempotencyKey,
  assertValidPlanType,
  computeDispatchRequestFingerprint,
  IdempotencyConflictError,
  LEGACY_OPEN_REMEDIATION_STATUSES,
  parseValidatedScore,
} from '../shared/remediationValidation.ts';
import { resolvePrimaryPrerequisiteSkillId } from './studentIdentity.ts';
import { auditLogs } from '../db/schema.ts';

function toNum(v: string | number | null | undefined, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function verifyClassroomAccess(params: {
  organizationId: number;
  classroomId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<{ id: number; name: string; gradeLevel: number; teacherId: number | null }> {
  const [cls] = await withDbRetry(() =>
    db
      .select({
        id: classrooms.id,
        name: classrooms.name,
        gradeLevel: classrooms.gradeLevel,
        teacherId: classrooms.teacherId,
      })
      .from(classrooms)
      .where(
        and(
          eq(classrooms.id, params.classroomId),
          eq(classrooms.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );

  if (!cls) {
    throw new Error('الفصل الدراسي غير موجود في هذه المؤسسة.');
  }

  if (params.actorRole === 'teacher') {
    const [teacherRow] = await withDbRetry(() =>
      db
        .select({ id: teachers.id })
        .from(teachers)
        .where(
          and(
            eq(teachers.organizationId, params.organizationId),
            eq(teachers.userId, params.actorUserId)
          )
        )
        .limit(1)
    );
    if (!teacherRow || cls.teacherId !== teacherRow.id) {
      throw new Error('غير مصرح لك بإدارة هذا الفصل الدراسي.');
    }
  }

  return cls;
}

async function resolveTeacherIdForActor(params: {
  organizationId: number;
  actorUserId: number;
  fallbackTeacherId?: number | null;
}): Promise<number | null> {
  const [ownTeacher] = await withDbRetry(() =>
    db
      .select({ id: teachers.id })
      .from(teachers)
      .where(
        and(
          eq(teachers.organizationId, params.organizationId),
          eq(teachers.userId, params.actorUserId)
        )
      )
      .limit(1)
  );
  if (ownTeacher) return ownTeacher.id;
  if (params.fallbackTeacherId) return params.fallbackTeacherId;

  const [anyTeacher] = await withDbRetry(() =>
    db
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.organizationId, params.organizationId))
      .limit(1)
  );
  return anyTeacher?.id ?? null;
}

// ============================================================
// 1. DIFFERENTIATED REMEDIATION GROUPING STUDIO
// ============================================================

export interface InterventionBatchHistoryDto {
  id: number;
  classroomId: number;
  batchTitle: string;
  groupsCount: number;
  remediationPlansCreated: number;
  assignmentsCreated: number;
  createdAt: string;
  groupsSummary: Array<{
    groupNameAr: string;
    groupType: string;
    targetSkillTitle: string;
    studentCount: number;
  }>;
}

export interface DifferentiatedGroupingResponseDto {
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  totalStudents: number;
  groups: SuggestedInterventionGroup[];
  recentBatches: InterventionBatchHistoryDto[];
}

export async function getDifferentiatedGroupingSuggestions(params: {
  organizationId: number;
  classroomId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<DifferentiatedGroupingResponseDto> {
  await ensureDefaultSkillUnitsSeeded();
  const cls = await verifyClassroomAccess(params);

  const enrolledRows = await withDbRetry(() =>
    db
      .select({
        studentId: students.id,
        fullName: users.fullName,
        gradeLevel: students.gradeLevel,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(enrollments.organizationId, params.organizationId),
          eq(enrollments.classroomId, cls.id),
          eq(enrollments.status, 'active')
        )
      )
  );

  const studentIds = enrolledRows.map((r) => r.studentId);

  const [masteryRows, errorRows, remRows, publishedSkills, recentBatchRows] = await Promise.all([
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: studentSkillMastery.studentId,
              skillId: studentSkillMastery.skillId,
              masteryScore: studentSkillMastery.masteryScore,
              verificationStatus: studentSkillMastery.verificationStatus,
              skillCode: skills.skillCode,
              skillTitle: skills.title,
              unitTitle: skillUnits.title,
            })
            .from(studentSkillMastery)
            .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
            .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
            .where(
              and(
                eq(studentSkillMastery.organizationId, params.organizationId),
                inArray(studentSkillMastery.studentId, studentIds)
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: studentResponses.studentId,
              skillId: studentResponses.skillId,
              errorType: studentResponses.errorType,
            })
            .from(studentResponses)
            .where(
              and(
                eq(studentResponses.organizationId, params.organizationId),
                inArray(studentResponses.studentId, studentIds),
                eq(studentResponses.isCorrect, false)
              )
            )
            .orderBy(desc(studentResponses.createdAt))
            .limit(400)
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: remediationPlans.studentId,
              status: remediationPlans.status,
            })
            .from(remediationPlans)
            .where(
              and(
                eq(remediationPlans.organizationId, params.organizationId),
                inArray(remediationPlans.studentId, studentIds),
                inArray(remediationPlans.status, [...LEGACY_OPEN_REMEDIATION_STATUSES])
              )
            )
        )
      : Promise.resolve([]),
    withDbRetry(() =>
      db
        .select({
          skillId: skills.id,
          skillCode: skills.skillCode,
          skillTitle: skills.title,
          unitTitle: skillUnits.title,
          sortOrder: skillUnits.sortOrder,
          unitOrder: skills.unitOrder,
        })
        .from(skills)
        .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
        .where(eq(skills.publishStatus, 'published'))
        .orderBy(skillUnits.sortOrder, skills.unitOrder)
        .limit(60)
    ),
    withDbRetry(() =>
      db
        .select()
        .from(interventionBatches)
        .where(
          and(
            eq(interventionBatches.organizationId, params.organizationId),
            eq(interventionBatches.classroomId, cls.id)
          )
        )
        .orderBy(desc(interventionBatches.createdAt))
        .limit(10)
    ),
  ]);

  // Dominant error per (studentId, skillId)
  const dominantErrorByPair = new Map<string, string>();
  const pairCounts = new Map<string, Map<string, number>>();
  for (const er of errorRows) {
    if (!er.errorType) continue;
    const key = `${er.studentId}:${er.skillId}`;
    let m = pairCounts.get(key);
    if (!m) {
      m = new Map<string, number>();
      pairCounts.set(key, m);
    }
    m.set(er.errorType, (m.get(er.errorType) ?? 0) + 1);
  }
  for (const [key, m] of pairCounts.entries()) {
    let bestErr = 'rule_application';
    let bestCnt = -1;
    for (const [e, c] of m.entries()) {
      if (c > bestCnt) {
        bestCnt = c;
        bestErr = e;
      }
    }
    dominantErrorByPair.set(key, bestErr);
  }

  const activeRemCountByStudent = new Map<number, number>();
  for (const r of remRows) {
    activeRemCountByStudent.set(r.studentId, (activeRemCountByStudent.get(r.studentId) ?? 0) + 1);
  }

  const signals: StudentGapSignalInput[] = enrolledRows.map((st) => {
    const stMasteries = masteryRows.filter((m) => m.studentId === st.studentId);
    const avg =
      stMasteries.length > 0
        ? Math.round(
            stMasteries.reduce((acc, m) => acc + toNum(m.masteryScore), 0) / stMasteries.length
          )
        : 0;

    const unverifiedOrLow = stMasteries
      .filter((m) => m.verificationStatus !== 'verified' || toNum(m.masteryScore) < 80)
      .sort((a, b) => toNum(a.masteryScore) - toNum(b.masteryScore));

    const weakest = unverifiedOrLow[0] ?? null;

    return {
      studentId: st.studentId,
      fullName: st.fullName,
      gradeLevel: st.gradeLevel,
      averageMasteryScore: avg,
      weakestSkill: weakest
        ? {
            skillId: weakest.skillId,
            skillCode: weakest.skillCode,
            skillTitle: weakest.skillTitle,
            unitTitle: weakest.unitTitle ?? null,
            masteryScore: toNum(weakest.masteryScore),
            dominantErrorType:
              dominantErrorByPair.get(`${st.studentId}:${weakest.skillId}`) ?? null,
          }
        : null,
      activeRemediationCount: activeRemCountByStudent.get(st.studentId) ?? 0,
    };
  });

  const fallbackRemediationSkill = publishedSkills[0]
    ? {
        skillId: publishedSkills[0].skillId,
        skillCode: publishedSkills[0].skillCode,
        skillTitle: publishedSkills[0].skillTitle,
        unitTitle: publishedSkills[0].unitTitle ?? null,
      }
    : null;

  const lastSkill = publishedSkills[publishedSkills.length - 1] ?? publishedSkills[0] ?? null;
  const fallbackEnrichmentSkill = lastSkill
    ? {
        skillId: lastSkill.skillId,
        skillCode: lastSkill.skillCode,
        skillTitle: lastSkill.skillTitle,
        unitTitle: lastSkill.unitTitle ?? null,
      }
    : null;

  const groups = buildDifferentiatedGroups({
    students: signals,
    fallbackRemediationSkill,
    fallbackEnrichmentSkill,
  });

  const recentBatches: InterventionBatchHistoryDto[] = recentBatchRows.map((b) => {
    const rawGroups = Array.isArray(b.groupsSummaryJson) ? b.groupsSummaryJson : [];
    return {
      id: b.id,
      classroomId: b.classroomId,
      batchTitle: b.batchTitle,
      groupsCount: rawGroups.length,
      remediationPlansCreated: b.remediationPlansCreated,
      assignmentsCreated: b.assignmentsCreated,
      createdAt: b.createdAt.toISOString(),
      groupsSummary: rawGroups.map((g) => ({
        groupNameAr: String(g.groupNameAr ?? ''),
        groupType: String(g.groupType ?? 'remediation'),
        targetSkillTitle: String(g.targetSkillTitle ?? ''),
        studentCount: Number(g.studentCount ?? 0),
      })),
    };
  });

  return {
    classroomId: cls.id,
    classroomName: cls.name,
    gradeLevel: cls.gradeLevel,
    totalStudents: enrolledRows.length,
    groups,
    recentBatches,
  };
}

export async function dispatchDifferentiatedInterventionBatch(params: {
  organizationId: number;
  classroomId: number;
  batchTitle: string;
  dueAt: Date | null;
  createAssignments: boolean;
  idempotencyKey: string;
  groups: Array<{
    groupNameAr: string;
    groupType: 'remediation' | 'reinforcement' | 'enrichment';
    targetSkillId: number;
    dominantErrorType: string;
    instructionsAr: string;
    targetMasteryScore: number;
    studentIds: number[];
  }>;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress: string | null;
}): Promise<{
  batch: InterventionBatchHistoryDto;
  remediationPlansCreated: number;
  assignmentsCreated: number;
  idempotentReplay: boolean;
}> {
  const normalizedKey = assertMandatoryIdempotencyKey(params.idempotencyKey);

  const cls = await verifyClassroomAccess({
    organizationId: params.organizationId,
    classroomId: params.classroomId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
  });

  // Security check: validate all studentIds belong to this classroom in this organization
  const enrolledRows = await withDbRetry(() =>
    db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.organizationId, params.organizationId),
          eq(enrollments.classroomId, cls.id),
          eq(enrollments.status, 'active')
        )
      )
  );
  const validStudentSet = new Set(enrolledRows.map((r) => r.studentId));

  const skillIds = Array.from(new Set(params.groups.map((g) => g.targetSkillId)));
  const skillRows =
    skillIds.length > 0
      ? await withDbRetry(() =>
          db
            .select({ id: skills.id, title: skills.title })
            .from(skills)
            .where(inArray(skills.id, skillIds))
        )
      : [];
  const skillTitleById = new Map(skillRows.map((s) => [s.id, s.title]));

  const teacherId = await resolveTeacherIdForActor({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    fallbackTeacherId: cls.teacherId,
  });

  const normalizedGroupsForFingerprint = params.groups.map((g) => ({
    groupNameAr: g.groupNameAr.trim(),
    groupType: assertValidPlanType(g.groupType),
    targetSkillId: g.targetSkillId,
    dominantErrorType: g.dominantErrorType || 'rule_application',
    instructionsAr: g.instructionsAr.trim(),
    targetMasteryScore: g.targetMasteryScore,
    studentIds: Array.from(new Set(g.studentIds)).sort((a, b) => a - b),
  }));

  const requestFingerprint = computeDispatchRequestFingerprint({
    organizationId: params.organizationId,
    classroomId: cls.id,
    batchTitle: params.batchTitle.trim(),
    dueAt: params.dueAt ? params.dueAt.toISOString() : null,
    createAssignments: params.createAssignments,
    groups: normalizedGroupsForFingerprint,
  });

  // Pre-resolve primary prerequisite per target skill outside transaction
  const primaryPrereqBySkill = new Map<number, number | null>();
  for (const sid of skillIds) {
    primaryPrereqBySkill.set(sid, await resolvePrimaryPrerequisiteSkillId(sid));
  }

  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`intervention:${params.organizationId}:${cls.id}`}))`
    );

    const [existingBatch] = await tx
      .select()
      .from(interventionBatches)
      .where(
        and(
          eq(interventionBatches.organizationId, params.organizationId),
          eq(interventionBatches.dispatchIdempotencyKey, normalizedKey)
        )
      )
      .limit(1);

    if (existingBatch) {
      if (
        existingBatch.dispatchRequestFingerprint &&
        existingBatch.dispatchRequestFingerprint !== requestFingerprint
      ) {
        throw new IdempotencyConflictError();
      }

      const rawSummary = Array.isArray(existingBatch.groupsSummaryJson)
        ? (existingBatch.groupsSummaryJson as Array<Record<string, unknown>>)
        : [];
      return {
        batch: {
          id: existingBatch.id,
          classroomId: existingBatch.classroomId,
          batchTitle: existingBatch.batchTitle,
          groupsCount: rawSummary.length,
          remediationPlansCreated: existingBatch.remediationPlansCreated,
          assignmentsCreated: existingBatch.assignmentsCreated,
          createdAt: existingBatch.createdAt.toISOString(),
          groupsSummary: rawSummary.map((g) => ({
            groupNameAr: String(g.groupNameAr ?? ''),
            groupType: String(g.groupType ?? 'remediation'),
            targetSkillTitle: String(g.targetSkillTitle ?? ''),
            studentCount: Number(g.studentCount ?? 0),
          })),
        },
        remediationPlansCreated: existingBatch.remediationPlansCreated,
        assignmentsCreated: existingBatch.assignmentsCreated,
        idempotentReplay: true,
      };
    }

    const now = new Date();
    const [insertedBatch] = await tx
      .insert(interventionBatches)
      .values({
        organizationId: params.organizationId,
        classroomId: cls.id,
        createdByUserId: params.actorUserId,
        batchTitle: params.batchTitle,
        dispatchIdempotencyKey: normalizedKey,
        dispatchRequestFingerprint: requestFingerprint,
        groupsSummaryJson: [],
        remediationPlansCreated: 0,
        assignmentsCreated: 0,
      })
      .returning();

    let remediationPlansCreated = 0;
    let assignmentsCreated = 0;
    const groupsSummary: Array<Record<string, unknown>> = [];

    for (let idx = 0; idx < params.groups.length; idx++) {
      const grp = params.groups[idx];
      const planType = assertValidPlanType(grp.groupType);
      const cleanStudentIds = Array.from(
        new Set(grp.studentIds.filter((sid) => validStudentSet.has(sid)))
      );
      if (cleanStudentIds.length === 0) continue;
      const skillTitle = skillTitleById.get(grp.targetSkillId);
      if (!skillTitle) continue;

      const prereqSkillId = primaryPrereqBySkill.get(grp.targetSkillId) ?? null;

      // 1. Atomically create plans per (org, student, skill, planType) linked to this batch
      for (const sid of cleanStudentIds) {
        const [masteryRow] = await tx
          .select({
            masteryScore: studentSkillMastery.masteryScore,
            attemptsCount: studentSkillMastery.attemptsCount,
          })
          .from(studentSkillMastery)
          .where(
            and(
              eq(studentSkillMastery.organizationId, params.organizationId),
              eq(studentSkillMastery.studentId, sid),
              eq(studentSkillMastery.skillId, grp.targetSkillId)
            )
          )
          .limit(1);

        const hasPriorAttempts = Boolean(masteryRow && masteryRow.attemptsCount > 0);
        const validatedPreScore = hasPriorAttempts
          ? parseValidatedScore(masteryRow!.masteryScore, 'preScore')
          : null;

        const insertedPlans = await tx
          .insert(remediationPlans)
          .values({
            organizationId: params.organizationId,
            studentId: sid,
            skillId: grp.targetSkillId,
            planType,
            interventionBatchId: insertedBatch.id,
            prerequisiteSkillId: prereqSkillId,
            triggerErrorType: grp.dominantErrorType || 'rule_application',
            assignedByUserId: params.actorUserId,
            status: 'active',
            interventionNotes: `[${grp.groupNameAr}] ${grp.instructionsAr}`,
            preScore: validatedPreScore,
            preScoreSource: validatedPreScore !== null ? 'prior_mastery' : 'none',
            preScoreLockedAt: validatedPreScore !== null ? now : null,
            closureType: null,
            closureReason: null,
          })
          .onConflictDoNothing()
          .returning({ id: remediationPlans.id });

        remediationPlansCreated += insertedPlans.length;
      }

      // 2. Optionally create targeted group assignment + submissions strictly for this group's students
      if (params.createAssignments && teacherId) {
        const assignmentIdempotencyKey = `${normalizedKey}:g${idx}:${grp.targetSkillId}`;
        const insertedAssignments = await tx
          .insert(assignments)
          .values({
            organizationId: params.organizationId,
            classroomId: cls.id,
            teacherId,
            skillId: grp.targetSkillId,
            title: `${grp.groupNameAr} — ${params.batchTitle}`.slice(0, 140),
            instructions: grp.instructionsAr,
            targetMasteryScore: grp.targetMasteryScore,
            dueAt: params.dueAt,
            status: 'active',
            dispatchIdempotencyKey: assignmentIdempotencyKey,
            dispatchRequestFingerprint: requestFingerprint,
          })
          .onConflictDoNothing()
          .returning({ id: assignments.id });

        const insertedAssignment = insertedAssignments[0];
        if (insertedAssignment) {
          assignmentsCreated += 1;
          await tx
            .insert(assignmentSubmissions)
            .values(
              cleanStudentIds.map((sid) => ({
                organizationId: params.organizationId,
                assignmentId: insertedAssignment.id,
                studentId: sid,
                status: 'not_started',
              }))
            )
            .onConflictDoNothing();
        }
      }

      groupsSummary.push({
        groupNameAr: grp.groupNameAr,
        groupType: planType,
        targetSkillId: grp.targetSkillId,
        targetSkillTitle: skillTitle,
        studentCount: cleanStudentIds.length,
      });
    }

    const [updatedBatch] = await tx
      .update(interventionBatches)
      .set({
        groupsSummaryJson: groupsSummary,
        remediationPlansCreated,
        assignmentsCreated,
      })
      .where(eq(interventionBatches.id, insertedBatch.id))
      .returning();

    await tx.insert(auditLogs).values({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'intervention_batch.dispatched',
      resourceType: 'intervention_batches',
      resourceId: String(updatedBatch.id),
      metadataJson: {
        classroomId: cls.id,
        idempotencyKey: normalizedKey,
        groupsCount: groupsSummary.length,
        remediationPlansCreated,
        assignmentsCreated,
      },
      ipAddress: params.ipAddress,
    });

    return {
      batch: {
        id: updatedBatch.id,
        classroomId: updatedBatch.classroomId,
        batchTitle: updatedBatch.batchTitle,
        groupsCount: groupsSummary.length,
        remediationPlansCreated,
        assignmentsCreated,
        createdAt: updatedBatch.createdAt.toISOString(),
        groupsSummary: groupsSummary.map((g) => ({
          groupNameAr: String(g.groupNameAr ?? ''),
          groupType: String(g.groupType ?? 'remediation'),
          targetSkillTitle: String(g.targetSkillTitle ?? ''),
          studentCount: Number(g.studentCount ?? 0),
        })),
      },
      remediationPlansCreated,
      assignmentsCreated,
      idempotentReplay: false,
    };
  });
}

// ============================================================
// 2. TABLE-OF-SPECIFICATIONS EXAM BLUEPRINT GENERATOR
// ============================================================

export interface ExamBlueprintQuestionDto {
  id: number;
  orderIndex: number;
  unitCode: string;
  unitTitle: string;
  subjectCode: string;
  skillId: number;
  skillTitle: string;
  microSkillTag: string | null;
  cognitiveLevel: string;
  cognitiveBucket: 'recall_comprehension' | 'application' | 'analysis';
  difficultyLevel: number;
  questionType: string;
  questionText: string;
  options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
  }>;
  correctAnswerDisplayAr: string;
  explanation: string;
  marks: number;
}

export interface ExamBlueprintPassageDto {
  id: number;
  titleAr: string;
  stageKey: string;
  frameworkTag: string;
  genreAr: string;
  passageTextAr: string;
  wordCount: number;
  questionIds: number[];
}

export interface ExamCatalogPassageOptionDto {
  id: number;
  titleAr: string;
  stageKey: string;
  frameworkTag: string;
  genreAr: string;
  wordCount: number;
  questionsCount: number;
}

export interface ExamBlueprintSummaryDto {
  id: number;
  title: string;
  gradeLabel: string;
  classroomId: number | null;
  totalQuestions: number;
  totalMarks: number;
  unitCodes: string[];
  passageIds: number[];
  cognitiveDistribution: CognitiveDistributionInput;
  assignedAssignmentId: number | null;
  createdAt: string;
}

export interface ExamBlueprintDetailDto extends ExamBlueprintSummaryDto {
  organizationName: string;
  blueprintRows: BlueprintUnitRow[];
  passages: ExamBlueprintPassageDto[];
  questions: ExamBlueprintQuestionDto[];
}

export interface ExamCatalogUnitOptionDto {
  unitCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
  sortOrder: number;
  questionsCount: number;
}

export async function listExamBlueprintsAndUnits(params: {
  organizationId: number;
  classroomId?: number | null;
}): Promise<{
  units: ExamCatalogUnitOptionDto[];
  passages: ExamCatalogPassageOptionDto[];
  blueprints: ExamBlueprintSummaryDto[];
}> {
  await Promise.all([
    ensureDefaultSkillUnitsSeeded(),
    ensureBuiltInMasarPassagesSeeded(),
  ]);

  const [unitRows, qCountRows, standaloneDomainRows, passageRows, passageItemCounts, blueprintRows] =
    await Promise.all([
      withDbRetry(() =>
        db
          .select({
            id: skillUnits.id,
            unitCode: skillUnits.unitCode,
            title: skillUnits.title,
            subjectCode: subjects.code,
            subjectNameAr: subjects.nameAr,
            sortOrder: skillUnits.sortOrder,
          })
          .from(skillUnits)
          .innerJoin(subjects, eq(skillUnits.subjectId, subjects.id))
          .where(eq(skillUnits.publishStatus, 'published'))
          .orderBy(skillUnits.sortOrder)
      ),
      withDbRetry(() =>
        db
          .select({
            unitId: skills.unitId,
            cnt: sql<number>`count(*)::int`,
          })
          .from(questions)
          .innerJoin(skills, eq(questions.skillId, skills.id))
          .where(
            and(eq(questions.publishStatus, 'published'), eq(questions.reviewStatus, 'approved'))
          )
          .groupBy(skills.unitId)
      ),
      // Also surface approved questions in any of the 8 Arabic domains whose skills have no unit_id
      withDbRetry(() =>
        db
          .select({
            subjectCode: subjects.code,
            subjectNameAr: subjects.nameAr,
            sortOrder: subjects.sortOrder,
            cnt: sql<number>`count(*)::int`,
          })
          .from(questions)
          .innerJoin(skills, eq(questions.skillId, skills.id))
          .innerJoin(subjects, eq(skills.subjectId, subjects.id))
          .where(
            and(
              isNull(skills.unitId),
              eq(questions.publishStatus, 'published'),
              eq(questions.reviewStatus, 'approved')
            )
          )
          .groupBy(subjects.code, subjects.nameAr, subjects.sortOrder)
      ),
      withDbRetry(() =>
        db
          .select({
            id: masarReadingPassages.id,
            titleAr: masarReadingPassages.titleAr,
            stageKey: masarReadingPassages.gradeBand,
            frameworkTag: masarReadingPassages.frameworkTag,
            genreAr: masarReadingPassages.genreAr,
            wordCount: masarReadingPassages.wordCount,
          })
          .from(masarReadingPassages)
          .where(
            and(
              eq(masarReadingPassages.isPublished, true),
              or(
                isNull(masarReadingPassages.organizationId),
                eq(masarReadingPassages.organizationId, params.organizationId)
              )
            )
          )
          .orderBy(asc(masarReadingPassages.gradeBand), asc(masarReadingPassages.id))
      ),
      withDbRetry(() =>
        db
          .select({
            passageId: masarReadingPassageItems.passageId,
            cnt: sql<number>`count(*)::int`,
          })
          .from(masarReadingPassageItems)
          .groupBy(masarReadingPassageItems.passageId)
      ),
      withDbRetry(() =>
        db
          .select()
          .from(examBlueprints)
          .where(
            params.classroomId
              ? and(
                  eq(examBlueprints.organizationId, params.organizationId),
                  eq(examBlueprints.classroomId, params.classroomId)
                )
              : eq(examBlueprints.organizationId, params.organizationId)
          )
          .orderBy(desc(examBlueprints.createdAt))
          .limit(20)
      ),
    ]);

  const countByUnitId = new Map<number, number>();
  for (const r of qCountRows) {
    if (r.unitId) countByUnitId.set(r.unitId, Number(r.cnt));
  }

  const passageCountMap = new Map<number, number>();
  for (const r of passageItemCounts) {
    passageCountMap.set(r.passageId, Number(r.cnt));
  }

  const units: ExamCatalogUnitOptionDto[] = unitRows
    .map((u) => ({
      unitCode: u.unitCode,
      title: u.title,
      subjectCode: u.subjectCode,
      subjectNameAr: u.subjectNameAr,
      sortOrder: u.sortOrder,
      questionsCount: countByUnitId.get(u.id) ?? 0,
    }))
    .filter((u) => u.questionsCount > 0);

  for (const dom of standaloneDomainRows) {
    const cnt = Number(dom.cnt);
    if (cnt <= 0) continue;
    units.push({
      unitCode: `DOMAIN-${dom.subjectCode}`,
      title: `مهارات ${dom.subjectNameAr} (عام)`,
      subjectCode: dom.subjectCode,
      subjectNameAr: dom.subjectNameAr,
      sortOrder: 900 + dom.sortOrder,
      questionsCount: cnt,
    });
  }

  const passages: ExamCatalogPassageOptionDto[] = passageRows
    .map((p) => ({
      id: p.id,
      titleAr: p.titleAr,
      stageKey: p.stageKey,
      frameworkTag: p.frameworkTag,
      genreAr: p.genreAr,
      wordCount: p.wordCount,
      questionsCount: passageCountMap.get(p.id) ?? 0,
    }))
    .filter((p) => p.questionsCount > 0);

  return {
    units,
    passages,
    blueprints: blueprintRows.map((bp) => ({
      id: bp.id,
      title: bp.title,
      gradeLabel: bp.gradeLabel,
      classroomId: bp.classroomId,
      totalQuestions: bp.totalQuestions,
      totalMarks: bp.totalMarks,
      unitCodes: bp.unitCodesJson ?? [],
      passageIds: bp.passageIdsJson ?? [],
      cognitiveDistribution: bp.cognitiveDistributionJson,
      assignedAssignmentId: bp.assignedAssignmentId,
      createdAt: bp.createdAt.toISOString(),
    })),
  };
}

async function hydrateBlueprintDetail(
  bpRow: typeof examBlueprints.$inferSelect
): Promise<ExamBlueprintDetailDto> {
  const [orgRow] = await withDbRetry(() =>
    db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, bpRow.organizationId))
      .limit(1)
  );

  const qIds = bpRow.questionIdsJson ?? [];
  const qRows =
    qIds.length > 0
      ? await withDbRetry(() =>
          db
            .select({
              id: questions.id,
              skillId: questions.skillId,
              questionText: questions.questionText,
              questionType: questions.questionType,
              difficultyLevel: questions.difficultyLevel,
              answerKeyJson: questions.answerKeyJson,
              explanation: questions.explanation,
              skillTitle: skills.title,
              microSkillTag: skills.microSkillTag,
              cognitiveLevel: skills.cognitiveLevel,
              unitCode: skillUnits.unitCode,
              unitTitle: skillUnits.title,
              subjectCode: subjects.code,
            })
            .from(questions)
            .innerJoin(skills, eq(questions.skillId, skills.id))
            .innerJoin(subjects, eq(skills.subjectId, subjects.id))
            .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
            .where(inArray(questions.id, qIds))
        )
      : [];

  const optRows =
    qIds.length > 0
      ? await withDbRetry(() =>
          db
            .select()
            .from(questionOptions)
            .where(inArray(questionOptions.questionId, qIds))
            .orderBy(questionOptions.sortOrder)
        )
      : [];

  const optsByQ = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const arr = optsByQ.get(o.questionId) ?? [];
    arr.push(o);
    optsByQ.set(o.questionId, arr);
  }

  const qById = new Map(qRows.map((r) => [r.id, r]));
  const marksPerQ =
    bpRow.totalQuestions > 0 ? Math.max(1, Math.round(bpRow.totalMarks / bpRow.totalQuestions)) : 1;

  const hydratedQuestions: ExamBlueprintQuestionDto[] = [];
  qIds.forEach((qid, idx) => {
    const q = qById.get(qid);
    if (!q) return;
    const opts = (optsByQ.get(qid) ?? []).map((o) => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      isCorrect: o.isCorrect,
    }));

    const correctOpt = opts.find((o) => o.isCorrect);
    let correctAnswerDisplayAr = correctOpt
      ? `${correctOpt.optionKey}) ${correctOpt.optionText}`
      : '';
    if (!correctAnswerDisplayAr && q.answerKeyJson) {
      const accepted = q.answerKeyJson.acceptedAnswers;
      if (Array.isArray(accepted) && accepted.length > 0) {
        correctAnswerDisplayAr = String(accepted[0]);
      } else if (q.answerKeyJson.correctOptionKey) {
        correctAnswerDisplayAr = String(q.answerKeyJson.correctOptionKey);
      }
    }

    hydratedQuestions.push({
      id: q.id,
      orderIndex: idx + 1,
      unitCode: q.unitCode ?? 'GENERAL',
      unitTitle: q.unitTitle ?? 'مهارات عامة',
      subjectCode: q.subjectCode,
      skillId: q.skillId,
      skillTitle: q.skillTitle,
      microSkillTag: q.microSkillTag,
      cognitiveLevel: q.cognitiveLevel,
      cognitiveBucket: mapCognitiveLevelToBucket(q.cognitiveLevel),
      difficultyLevel: q.difficultyLevel,
      questionType: q.questionType,
      questionText: q.questionText,
      options: opts,
      correctAnswerDisplayAr,
      explanation: q.explanation,
      marks: marksPerQ,
    });
  });

  const blueprintRows = (Array.isArray(bpRow.blueprintTableJson)
    ? bpRow.blueprintTableJson
    : []) as unknown as BlueprintUnitRow[];

  const passageIds = Array.isArray(bpRow.passageIdsJson) ? bpRow.passageIdsJson : [];
  let hydratedPassages: ExamBlueprintPassageDto[] = [];
  if (passageIds.length > 0) {
    const [pRows, pItems] = await Promise.all([
      withDbRetry(() =>
        db
          .select()
          .from(masarReadingPassages)
          .where(inArray(masarReadingPassages.id, passageIds))
      ),
      withDbRetry(() =>
        db
          .select({
            passageId: masarReadingPassageItems.passageId,
            questionId: masarReadingPassageItems.questionId,
            itemOrder: masarReadingPassageItems.itemOrder,
          })
          .from(masarReadingPassageItems)
          .where(inArray(masarReadingPassageItems.passageId, passageIds))
          .orderBy(asc(masarReadingPassageItems.itemOrder))
      ),
    ]);
    const qSet = new Set(qIds);
    const pById = new Map(pRows.map((p) => [p.id, p]));
    hydratedPassages = passageIds
      .map((pid) => {
        const p = pById.get(pid);
        if (!p) return null;
        const linkedQIds = pItems
          .filter((item) => item.passageId === pid && qSet.has(item.questionId))
          .map((item) => item.questionId);
        return {
          id: p.id,
          titleAr: p.titleAr,
          stageKey: p.gradeBand,
          frameworkTag: p.frameworkTag,
          genreAr: p.genreAr,
          passageTextAr: p.passageTextAr,
          wordCount: p.wordCount,
          questionIds: linkedQIds,
        };
      })
      .filter((x): x is ExamBlueprintPassageDto => x !== null);
  }

  return {
    id: bpRow.id,
    organizationName: orgRow?.name ?? 'منصة المهارات العربية',
    title: bpRow.title,
    gradeLabel: bpRow.gradeLabel,
    classroomId: bpRow.classroomId,
    totalQuestions: bpRow.totalQuestions,
    totalMarks: bpRow.totalMarks,
    unitCodes: bpRow.unitCodesJson ?? [],
    passageIds,
    cognitiveDistribution: bpRow.cognitiveDistributionJson,
    assignedAssignmentId: bpRow.assignedAssignmentId,
    createdAt: bpRow.createdAt.toISOString(),
    blueprintRows,
    passages: hydratedPassages,
    questions: hydratedQuestions,
  };
}

export async function getExamBlueprintDetail(params: {
  organizationId: number;
  blueprintId: number;
}): Promise<ExamBlueprintDetailDto | null> {
  const [bpRow] = await withDbRetry(() =>
    db
      .select()
      .from(examBlueprints)
      .where(
        and(
          eq(examBlueprints.id, params.blueprintId),
          eq(examBlueprints.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );
  if (!bpRow) return null;
  return hydrateBlueprintDetail(bpRow);
}

export async function generateAndSaveExamBlueprint(params: {
  organizationId: number;
  classroomId: number | null;
  title: string;
  gradeLabel: string;
  unitCodes: string[];
  passageIds?: number[];
  totalQuestions: number;
  marksPerQuestion: number;
  cognitiveDistribution: CognitiveDistributionInput;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress: string | null;
}): Promise<ExamBlueprintDetailDto> {
  await Promise.all([
    ensureDefaultSkillUnitsSeeded(),
    ensureBuiltInMasarPassagesSeeded(),
  ]);

  if (params.classroomId) {
    await verifyClassroomAccess({
      organizationId: params.organizationId,
      classroomId: params.classroomId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
    });
  }

  const requestedPassageIds = Array.from(new Set(params.passageIds ?? [])).slice(0, 2);

  // 1. Collect bound Extended Reading Passage questions (if selected)
  const passageQuestionIds: number[] = [];
  const passageBlueprintRows: BlueprintUnitRow[] = [];
  const validPassageIds: number[] = [];

  if (requestedPassageIds.length > 0) {
    const [pRows, pItems] = await Promise.all([
      withDbRetry(() =>
        db
          .select()
          .from(masarReadingPassages)
          .where(
            and(
              inArray(masarReadingPassages.id, requestedPassageIds),
              eq(masarReadingPassages.isPublished, true),
              or(
                isNull(masarReadingPassages.organizationId),
                eq(masarReadingPassages.organizationId, params.organizationId)
              )
            )
          )
      ),
      withDbRetry(() =>
        db
          .select({
            passageId: masarReadingPassageItems.passageId,
            questionId: masarReadingPassageItems.questionId,
            cognitiveLevel: masarReadingPassageItems.cognitiveLevel,
            itemOrder: masarReadingPassageItems.itemOrder,
          })
          .from(masarReadingPassageItems)
          .where(inArray(masarReadingPassageItems.passageId, requestedPassageIds))
          .orderBy(asc(masarReadingPassageItems.itemOrder))
      ),
    ]);

    for (const p of pRows) {
      const items = pItems.filter((it) => it.passageId === p.id);
      if (items.length === 0) continue;
      validPassageIds.push(p.id);
      let recallCount = 0;
      let applicationCount = 0;
      let analysisCount = 0;
      for (const it of items) {
        passageQuestionIds.push(it.questionId);
        if (it.cognitiveLevel === 'literal') recallCount += 1;
        else if (it.cognitiveLevel === 'vocabulary_context') applicationCount += 1;
        else analysisCount += 1;
      }
      passageBlueprintRows.push({
        unitCode: `PASSAGE-${p.id}`,
        unitTitle: `نص الفهم القرائي: ${p.titleAr}`,
        subjectCode: 'RD',
        weightPct: 0,
        recallCount,
        applicationCount,
        analysisCount,
        totalQuestions: items.length,
        totalMarks: items.length * params.marksPerQuestion,
      });
    }
  }

  // 2. Collect candidate questions from both standard skill_units AND DOMAIN-<CODE> standalone domain pools
  const standardUnitCodes = params.unitCodes.filter((c) => !c.startsWith('DOMAIN-'));
  const domainSubjectCodes = params.unitCodes
    .filter((c) => c.startsWith('DOMAIN-'))
    .map((c) => c.slice('DOMAIN-'.length));

  const candidates: ExamQuestionCandidate[] = [];
  const passageQSet = new Set(passageQuestionIds);

  if (standardUnitCodes.length > 0) {
    const unitCandidateRows = await withDbRetry(() =>
      db
        .select({
          id: questions.id,
          unitCode: skillUnits.unitCode,
          unitTitle: skillUnits.title,
          subjectCode: subjects.code,
          skillId: skills.id,
          skillTitle: skills.title,
          microSkillTag: skills.microSkillTag,
          cognitiveLevel: skills.cognitiveLevel,
          difficultyLevel: questions.difficultyLevel,
          questionType: questions.questionType,
          questionText: questions.questionText,
        })
        .from(questions)
        .innerJoin(skills, eq(questions.skillId, skills.id))
        .innerJoin(skillUnits, eq(skills.unitId, skillUnits.id))
        .innerJoin(subjects, eq(skillUnits.subjectId, subjects.id))
        .where(
          and(
            inArray(skillUnits.unitCode, standardUnitCodes),
            eq(questions.publishStatus, 'published'),
            eq(questions.reviewStatus, 'approved')
          )
        )
    );
    for (const r of unitCandidateRows) {
      if (passageQSet.has(r.id)) continue;
      candidates.push({
        id: r.id,
        unitCode: r.unitCode,
        unitTitle: r.unitTitle,
        subjectCode: r.subjectCode,
        skillId: r.skillId,
        skillTitle: r.skillTitle,
        microSkillTag: r.microSkillTag,
        cognitiveLevel: r.cognitiveLevel,
        difficultyLevel: r.difficultyLevel,
        questionType: r.questionType,
        questionText: r.questionText,
      });
    }
  }

  if (domainSubjectCodes.length > 0) {
    const domainCandidateRows = await withDbRetry(() =>
      db
        .select({
          id: questions.id,
          subjectCode: subjects.code,
          subjectNameAr: subjects.nameAr,
          skillId: skills.id,
          skillTitle: skills.title,
          microSkillTag: skills.microSkillTag,
          cognitiveLevel: skills.cognitiveLevel,
          difficultyLevel: questions.difficultyLevel,
          questionType: questions.questionType,
          questionText: questions.questionText,
        })
        .from(questions)
        .innerJoin(skills, eq(questions.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(
          and(
            isNull(skills.unitId),
            inArray(subjects.code, domainSubjectCodes),
            eq(questions.publishStatus, 'published'),
            eq(questions.reviewStatus, 'approved')
          )
        )
    );
    for (const r of domainCandidateRows) {
      if (passageQSet.has(r.id)) continue;
      candidates.push({
        id: r.id,
        unitCode: `DOMAIN-${r.subjectCode}`,
        unitTitle: `مهارات ${r.subjectNameAr} (عام)`,
        subjectCode: r.subjectCode,
        skillId: r.skillId,
        skillTitle: r.skillTitle,
        microSkillTag: r.microSkillTag,
        cognitiveLevel: r.cognitiveLevel,
        difficultyLevel: r.difficultyLevel,
        questionType: r.questionType,
        questionText: r.questionText,
      });
    }
  }

  const remainingQuota = Math.max(0, params.totalQuestions - passageQuestionIds.length);
  const assembled =
    remainingQuota > 0 && candidates.length > 0 && params.unitCodes.length > 0
      ? assembleExamFromBlueprint({
          selectedUnitCodes: params.unitCodes,
          questionPool: candidates,
          totalQuestions: remainingQuota,
          marksPerQuestion: params.marksPerQuestion,
          cognitiveDistribution: params.cognitiveDistribution,
          seedOffset: Math.floor(Date.now() / 1000) % 13,
        })
      : {
          selectedQuestionIds: [],
          blueprintRows: [],
          summary: {
            totalQuestions: 0,
            totalMarks: 0,
            actualRecallCount: 0,
            actualApplicationCount: 0,
            actualAnalysisCount: 0,
            requestedCount: remainingQuota,
          },
        };

  const finalQuestionIds = [...passageQuestionIds, ...assembled.selectedQuestionIds];
  if (finalQuestionIds.length === 0) {
    throw new Error('لا توجد أسئلة معتمدة كافية في الوحدات أو النصوص المختارة.');
  }

  const finalTotalQuestions = finalQuestionIds.length;
  const finalTotalMarks = finalTotalQuestions * params.marksPerQuestion;
  const combinedBlueprintRows: BlueprintUnitRow[] = [
    ...passageBlueprintRows,
    ...assembled.blueprintRows,
  ].map((row) => ({
    ...row,
    weightPct:
      finalTotalQuestions > 0 ? Math.round((row.totalQuestions / finalTotalQuestions) * 100) : 0,
  }));

  const [inserted] = await withDbRetry(() =>
    db
      .insert(examBlueprints)
      .values({
        organizationId: params.organizationId,
        classroomId: params.classroomId,
        createdByUserId: params.actorUserId,
        title: params.title,
        gradeLabel: params.gradeLabel,
        totalQuestions: finalTotalQuestions,
        totalMarks: finalTotalMarks,
        unitCodesJson: params.unitCodes,
        passageIdsJson: validPassageIds,
        cognitiveDistributionJson: params.cognitiveDistribution,
        blueprintTableJson: combinedBlueprintRows as unknown as Record<string, unknown>[],
        questionIdsJson: finalQuestionIds,
      })
      .returning()
  );

  void recordAuditLog({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'exam_blueprint.generated',
    resourceType: 'exam_blueprints',
    resourceId: String(inserted.id),
    metadataJson: {
      title: params.title,
      unitCodes: params.unitCodes,
      passageIds: validPassageIds,
      totalQuestions: finalTotalQuestions,
    },
    ipAddress: params.ipAddress,
  });

  return hydrateBlueprintDetail(inserted);
}

export async function swapExamBlueprintQuestion(params: {
  organizationId: number;
  blueprintId: number;
  replaceQuestionId: number;
}): Promise<ExamBlueprintDetailDto> {
  const [bpRow] = await withDbRetry(() =>
    db
      .select()
      .from(examBlueprints)
      .where(
        and(
          eq(examBlueprints.id, params.blueprintId),
          eq(examBlueprints.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );
  if (!bpRow) {
    throw new Error('الاختبار غير موجود في هذه المؤسسة.');
  }

  const currentIds = bpRow.questionIdsJson ?? [];
  const targetIdx = currentIds.indexOf(params.replaceQuestionId);
  if (targetIdx < 0) {
    throw new Error('السؤال المحدد غير موجود داخل هذا الاختبار.');
  }

  const [origQ] = await withDbRetry(() =>
    db
      .select({
        skillId: questions.skillId,
        unitId: skills.unitId,
        cognitiveLevel: skills.cognitiveLevel,
      })
      .from(questions)
      .innerJoin(skills, eq(questions.skillId, skills.id))
      .where(eq(questions.id, params.replaceQuestionId))
      .limit(1)
  );

  if (!origQ) {
    throw new Error('تعذّر العثور على بيانات السؤال الأصلي.');
  }

  // Try another question in same skill first, then same unit
  const sameUnitCandidates = origQ.unitId
    ? await withDbRetry(() =>
        db
          .select({
            id: questions.id,
            skillId: questions.skillId,
            cognitiveLevel: skills.cognitiveLevel,
          })
          .from(questions)
          .innerJoin(skills, eq(questions.skillId, skills.id))
          .where(
            and(
              eq(skills.unitId, origQ.unitId!),
              eq(questions.publishStatus, 'published'),
              eq(questions.reviewStatus, 'approved')
            )
          )
      )
    : [];

  const usedSet = new Set(currentIds);
  const unused = sameUnitCandidates.filter((c) => !usedSet.has(c.id));
  const origBucket = mapCognitiveLevelToBucket(origQ.cognitiveLevel);

  const replacement =
    unused.find((c) => c.skillId === origQ.skillId) ??
    unused.find((c) => mapCognitiveLevelToBucket(c.cognitiveLevel) === origBucket) ??
    unused[0];

  if (!replacement) {
    throw new Error('لا يوجد سؤال بديل غير مستخدم حاليًا داخل نفس الوحدة.');
  }

  const nextIds = [...currentIds];
  nextIds[targetIdx] = replacement.id;

  const [updated] = await withDbRetry(() =>
    db
      .update(examBlueprints)
      .set({
        questionIdsJson: nextIds,
        updatedAt: new Date(),
      })
      .where(eq(examBlueprints.id, bpRow.id))
      .returning()
  );

  return hydrateBlueprintDetail(updated);
}

export async function assignExamBlueprintDigitally(params: {
  organizationId: number;
  blueprintId: number;
  classroomId: number;
  dueAt: Date | null;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress: string | null;
}): Promise<{ assignmentId: number; blueprint: ExamBlueprintDetailDto }> {
  const cls = await verifyClassroomAccess({
    organizationId: params.organizationId,
    classroomId: params.classroomId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
  });

  const [bpRow] = await withDbRetry(() =>
    db
      .select()
      .from(examBlueprints)
      .where(
        and(
          eq(examBlueprints.id, params.blueprintId),
          eq(examBlueprints.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );
  if (!bpRow) {
    throw new Error('الاختبار غير موجود.');
  }

  const teacherId = await resolveTeacherIdForActor({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    fallbackTeacherId: cls.teacherId,
  });
  if (!teacherId) {
    throw new Error('يلزم وجود ملف معلم نشط في المؤسسة لإسناد الواجب الإلكتروني.');
  }

  // Pick the capstone/mastery skill of the first selected unit (or first question's skill)
  const firstUnitCode = bpRow.unitCodesJson?.[0];
  let targetSkillId: number | null = null;

  if (firstUnitCode) {
    const [capstone] = await withDbRetry(() =>
      db
        .select({ id: skills.id })
        .from(skills)
        .innerJoin(skillUnits, eq(skills.unitId, skillUnits.id))
        .where(
          and(
            eq(skillUnits.unitCode, firstUnitCode),
            eq(skills.isUnitMasteryExam, true)
          )
        )
        .limit(1)
    );
    targetSkillId = capstone?.id ?? null;
  }

  if (!targetSkillId && bpRow.questionIdsJson.length > 0) {
    const [firstQ] = await withDbRetry(() =>
      db
        .select({ skillId: questions.skillId })
        .from(questions)
        .where(eq(questions.id, bpRow.questionIdsJson[0]))
        .limit(1)
    );
    targetSkillId = firstQ?.skillId ?? null;
  }

  if (!targetSkillId) {
    throw new Error('تعذّر تحديد المهارة المرتبطة بالاختبار لإسناده إلكترونيًا.');
  }

  const blueprintRows = (Array.isArray(bpRow.blueprintTableJson)
    ? bpRow.blueprintTableJson
    : []) as unknown as BlueprintUnitRow[];
  const unitNames = blueprintRows.map((r) => r.unitTitle).join('، ');

  const [insertedAssignment] = await withDbRetry(() =>
    db
      .insert(assignments)
      .values({
        organizationId: params.organizationId,
        classroomId: cls.id,
        teacherId,
        skillId: targetSkillId!,
        title: `اختبار إلكتروني: ${bpRow.title}`.slice(0, 140),
        instructions: `اختبار قياس إتقان مبني على جدول المواصفات (${bpRow.totalQuestions} سؤالًا / ${bpRow.totalMarks} درجة) يشمل: ${unitNames}.`,
        targetMasteryScore: 80,
        dueAt: params.dueAt,
        status: 'active',
      })
      .returning({ id: assignments.id })
  );

  // Create submission rows for all active classroom students
  const enrolledRows = await withDbRetry(() =>
    db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.organizationId, params.organizationId),
          eq(enrollments.classroomId, cls.id),
          eq(enrollments.status, 'active')
        )
      )
  );

  if (enrolledRows.length > 0) {
    await withDbRetry(() =>
      db
        .insert(assignmentSubmissions)
        .values(
          enrolledRows.map((e) => ({
            organizationId: params.organizationId,
            assignmentId: insertedAssignment.id,
            studentId: e.studentId,
            status: 'not_started',
          }))
        )
        .onConflictDoNothing()
    );
  }

  const [updatedBp] = await withDbRetry(() =>
    db
      .update(examBlueprints)
      .set({
        classroomId: cls.id,
        assignedAssignmentId: insertedAssignment.id,
        updatedAt: new Date(),
      })
      .where(eq(examBlueprints.id, bpRow.id))
      .returning()
  );

  void recordAuditLog({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'exam_blueprint.assigned_digitally',
    resourceType: 'exam_blueprints',
    resourceId: String(bpRow.id),
    metadataJson: {
      classroomId: cls.id,
      assignmentId: insertedAssignment.id,
      studentsCount: enrolledRows.length,
    },
    ipAddress: params.ipAddress,
  });

  return {
    assignmentId: insertedAssignment.id,
    blueprint: await hydrateBlueprintDetail(updatedBp),
  };
}

// ============================================================
// 3. WEEKLY MASTERY CHALLENGE (FAIR 3-CATEGORY LEADERBOARD)
// ============================================================

export interface WeeklyChallengeApiResponseDto {
  organizationId: number;
  organizationName: string;
  scope: 'school' | 'classroom';
  classroomId: number | null;
  classroomName: string | null;
  weekLabelAr: string;
  challenge: WeeklyChallengeResult;
}

export async function getWeeklyMasteryChallenge(params: {
  organizationId: number;
  scope: 'school' | 'classroom';
  classroomId?: number | null;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<WeeklyChallengeApiResponseDto> {
  const [orgRow] = await withDbRetry(() =>
    db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .limit(1)
  );

  // Resolve current user's student profile if any
  const [myStudentRow] = await withDbRetry(() =>
    db
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.organizationId, params.organizationId),
          eq(students.userId, params.actorUserId)
        )
      )
      .limit(1)
  );
  const currentStudentId = myStudentRow?.id ?? null;

  let resolvedClassroomId = params.classroomId ?? null;
  let resolvedClassroomName: string | null = null;

  if (params.scope === 'classroom' && !resolvedClassroomId && currentStudentId) {
    const [myEnr] = await withDbRetry(() =>
      db
        .select({
          classroomId: enrollments.classroomId,
          classroomName: classrooms.name,
        })
        .from(enrollments)
        .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
        .where(
          and(
            eq(enrollments.organizationId, params.organizationId),
            eq(enrollments.studentId, currentStudentId),
            eq(enrollments.status, 'active')
          )
        )
        .limit(1)
    );
    if (myEnr) {
      resolvedClassroomId = myEnr.classroomId;
      resolvedClassroomName = myEnr.classroomName;
    }
  } else if (resolvedClassroomId) {
    const [cls] = await withDbRetry(() =>
      db
        .select({ id: classrooms.id, name: classrooms.name })
        .from(classrooms)
        .where(
          and(
            eq(classrooms.id, resolvedClassroomId!),
            eq(classrooms.organizationId, params.organizationId)
          )
        )
        .limit(1)
    );
    resolvedClassroomName = cls?.name ?? null;
  }

  // Fetch tenant-isolated students (zero emails or sensitive PII selected)
  const studentRows =
    params.scope === 'classroom' && resolvedClassroomId
      ? await withDbRetry(() =>
          db
            .select({
              studentId: students.id,
              fullName: users.fullName,
              gradeLevel: students.gradeLevel,
              classroomName: classrooms.name,
            })
            .from(enrollments)
            .innerJoin(students, eq(enrollments.studentId, students.id))
            .innerJoin(users, eq(students.userId, users.id))
            .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
            .where(
              and(
                eq(enrollments.organizationId, params.organizationId),
                eq(enrollments.classroomId, resolvedClassroomId!),
                eq(enrollments.status, 'active')
              )
            )
            .limit(120)
        )
      : await withDbRetry(() =>
          db
            .select({
              studentId: students.id,
              fullName: users.fullName,
              gradeLevel: students.gradeLevel,
            })
            .from(students)
            .innerJoin(users, eq(students.userId, users.id))
            .where(eq(students.organizationId, params.organizationId))
            .limit(120)
        );

  const studentIds = studentRows.map((s) => s.studentId);
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

  const [
    classMapRows,
    thisWeekRespRows,
    prevWeekRespRows,
    verifiedMasteryRows,
    labRows,
    spacedRows,
  ] = await Promise.all([
    studentIds.length > 0 && params.scope === 'school'
      ? withDbRetry(() =>
          db
            .select({
              studentId: enrollments.studentId,
              classroomName: classrooms.name,
            })
            .from(enrollments)
            .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
            .where(
              and(
                eq(enrollments.organizationId, params.organizationId),
                inArray(enrollments.studentId, studentIds),
                eq(enrollments.status, 'active')
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: studentResponses.studentId,
              isCorrect: studentResponses.isCorrect,
              createdAt: studentResponses.createdAt,
            })
            .from(studentResponses)
            .where(
              and(
                eq(studentResponses.organizationId, params.organizationId),
                inArray(studentResponses.studentId, studentIds),
                gte(studentResponses.createdAt, sevenDaysAgo)
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: studentResponses.studentId,
              isCorrect: studentResponses.isCorrect,
            })
            .from(studentResponses)
            .where(
              and(
                eq(studentResponses.organizationId, params.organizationId),
                inArray(studentResponses.studentId, studentIds),
                gte(studentResponses.createdAt, fourteenDaysAgo),
                lt(studentResponses.createdAt, sevenDaysAgo)
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: studentSkillMastery.studentId,
              verifiedAt: studentSkillMastery.verifiedAt,
            })
            .from(studentSkillMastery)
            .where(
              and(
                eq(studentSkillMastery.organizationId, params.organizationId),
                inArray(studentSkillMastery.studentId, studentIds),
                eq(studentSkillMastery.verificationStatus, 'verified'),
                gte(studentSkillMastery.verifiedAt, fourteenDaysAgo)
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: sentenceLabAttempts.studentId,
              exerciseCode: sentenceLabAttempts.exerciseCode,
              mode: sentenceLabAttempts.mode,
              createdAt: sentenceLabAttempts.createdAt,
            })
            .from(sentenceLabAttempts)
            .where(
              and(
                eq(sentenceLabAttempts.organizationId, params.organizationId),
                inArray(sentenceLabAttempts.studentId, studentIds),
                eq(sentenceLabAttempts.isCorrect, true),
                gte(sentenceLabAttempts.createdAt, sevenDaysAgo)
              )
            )
        )
      : Promise.resolve([]),
    studentIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              studentId: spacedRepetitionReviews.studentId,
              lastReviewedAt: spacedRepetitionReviews.lastReviewedAt,
              consecutivePasses: spacedRepetitionReviews.consecutivePasses,
            })
            .from(spacedRepetitionReviews)
            .where(
              and(
                eq(spacedRepetitionReviews.organizationId, params.organizationId),
                inArray(spacedRepetitionReviews.studentId, studentIds),
                gte(spacedRepetitionReviews.lastReviewedAt, sevenDaysAgo)
              )
            )
        )
      : Promise.resolve([]),
  ]);

  const classByStudent = new Map<number, string>();
  for (const r of classMapRows) {
    if (!classByStudent.has(r.studentId)) classByStudent.set(r.studentId, r.classroomName);
  }

  const activityInputs: WeeklyStudentActivityInput[] = studentRows.map((st) => {
    const twResp = thisWeekRespRows.filter((r) => r.studentId === st.studentId);
    const pwResp = prevWeekRespRows.filter((r) => r.studentId === st.studentId);

    const activeDayKeys = new Set<string>();
    for (const r of twResp) {
      activeDayKeys.add(r.createdAt.toISOString().slice(0, 10));
    }

    const stLabs = labRows.filter((l) => l.studentId === st.studentId);
    const uniqueLabSolved = new Set<string>();
    for (const l of stLabs) {
      uniqueLabSolved.add(`${l.exerciseCode}:${l.mode}`);
      activeDayKeys.add(l.createdAt.toISOString().slice(0, 10));
    }

    const stSpaced = spacedRows.filter(
      (sr) => sr.studentId === st.studentId && sr.consecutivePasses > 0
    );
    for (const sr of stSpaced) {
      if (sr.lastReviewedAt) {
        activeDayKeys.add(sr.lastReviewedAt.toISOString().slice(0, 10));
      }
    }

    const twVerified = verifiedMasteryRows.filter(
      (m) => m.studentId === st.studentId && m.verifiedAt && m.verifiedAt >= sevenDaysAgo
    ).length;
    const pwVerified = verifiedMasteryRows.filter(
      (m) => m.studentId === st.studentId && m.verifiedAt && m.verifiedAt < sevenDaysAgo
    ).length;

    const pwAcc =
      pwResp.length > 0
        ? Math.round((pwResp.filter((r) => r.isCorrect).length / pwResp.length) * 100)
        : null;

    return {
      studentId: st.studentId,
      displayName: st.fullName,
      gradeLevel: st.gradeLevel,
      classroomName:
        'classroomName' in st && typeof st.classroomName === 'string'
          ? st.classroomName
          : classByStudent.get(st.studentId) ?? null,
      thisWeekResponses: twResp.length,
      thisWeekCorrect: twResp.filter((r) => r.isCorrect).length,
      thisWeekVerifiedSkills: twVerified,
      thisWeekLabSolved: uniqueLabSolved.size,
      thisWeekSpacedReviewsPassed: stSpaced.length,
      thisWeekActiveDays: activeDayKeys.size,
      prevWeekAccuracyPct: pwAcc,
      prevWeekVerifiedSkills: pwVerified,
    };
  });

  const challenge = computeWeeklyChallengeRankings({
    students: activityInputs,
    currentStudentId,
    limitPerCategory: 10,
  });

  const fmt = (d: Date) => d.toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' });
  const weekLabelAr = `${fmt(sevenDaysAgo)} – ${fmt(now)}`;

  return {
    organizationId: params.organizationId,
    organizationName: orgRow?.name ?? 'المدرسة',
    scope: params.scope,
    classroomId: resolvedClassroomId,
    classroomName: resolvedClassroomName,
    weekLabelAr,
    challenge,
  };
}

// ============================================================
// 4. PARENT WEEKLY DIGEST & 10-MINUTE HOME PLAN
// ============================================================

export interface ParentWeeklyDigestResponseDto {
  studentId: number;
  studentName: string;
  gradeLevel: number;
  organizationName: string;
  digest: ParentWeeklyDigestDto;
}

export async function getParentWeeklyDigest(params: {
  organizationId: number;
  studentId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<ParentWeeklyDigestResponseDto> {
  const allowedRoles: UserRole[] = [
    'parent',
    'platform_super_admin',
    'organization_admin',
    'academic_supervisor',
    'teacher',
  ];
  if (!allowedRoles.includes(params.actorRole)) {
    throw new Error('غير مصرح لك بعرض ملخص ولي الأمر الأسبوعي.');
  }

  const [studentRow] = await withDbRetry(() =>
    db
      .select({
        id: students.id,
        gradeLevel: students.gradeLevel,
        guardianUserId: students.guardianUserId,
        fullName: users.fullName,
        organizationName: organizations.name,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .innerJoin(organizations, eq(students.organizationId, organizations.id))
      .where(
        and(
          eq(students.id, params.studentId),
          eq(students.organizationId, params.organizationId)
        )
      )
      .limit(1)
  );

  if (!studentRow) {
    throw new Error('ملف الطالب غير موجود في هذه المؤسسة.');
  }

  // Strict guardian-student isolation
  if (params.actorRole === 'parent' && studentRow.guardianUserId !== params.actorUserId) {
    throw new Error('غير مصرح لك بالاطلاع على تقارير هذا الطالب.');
  }

  // Strict teacher-classroom isolation
  if (params.actorRole === 'teacher') {
    const [teacherRow] = await withDbRetry(() =>
      db
        .select({ id: teachers.id })
        .from(teachers)
        .where(
          and(
            eq(teachers.organizationId, params.organizationId),
            eq(teachers.userId, params.actorUserId)
          )
        )
        .limit(1)
    );
    if (!teacherRow) {
      throw new Error('غير مصرح لك بعرض بيانات هذا الطالب.');
    }
    const [enr] = await withDbRetry(() =>
      db
        .select({ id: enrollments.id })
        .from(enrollments)
        .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
        .where(
          and(
            eq(enrollments.organizationId, params.organizationId),
            eq(enrollments.studentId, studentRow.id),
            eq(classrooms.teacherId, teacherRow.id),
            eq(enrollments.status, 'active')
          )
        )
        .limit(1)
    );
    if (!enr) {
      throw new Error('هذا الطالب غير مسجل في فصولك الدراسية.');
    }
  }

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

  const [twResp, lwResp, masteryRows, labRows, spacedRows, recentErrs] = await Promise.all([
    withDbRetry(() =>
      db
        .select({
          isCorrect: studentResponses.isCorrect,
          createdAt: studentResponses.createdAt,
        })
        .from(studentResponses)
        .where(
          and(
            eq(studentResponses.organizationId, params.organizationId),
            eq(studentResponses.studentId, studentRow.id),
            gte(studentResponses.createdAt, sevenDaysAgo)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({ isCorrect: studentResponses.isCorrect })
        .from(studentResponses)
        .where(
          and(
            eq(studentResponses.organizationId, params.organizationId),
            eq(studentResponses.studentId, studentRow.id),
            gte(studentResponses.createdAt, fourteenDaysAgo),
            lt(studentResponses.createdAt, sevenDaysAgo)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          skillId: studentSkillMastery.skillId,
          masteryScore: studentSkillMastery.masteryScore,
          verificationStatus: studentSkillMastery.verificationStatus,
          verifiedAt: studentSkillMastery.verifiedAt,
          skillTitle: skills.title,
          unitTitle: skillUnits.title,
          subjectCode: subjects.code,
        })
        .from(studentSkillMastery)
        .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .leftJoin(skillUnits, eq(skills.unitId, skillUnits.id))
        .where(
          and(
            eq(studentSkillMastery.organizationId, params.organizationId),
            eq(studentSkillMastery.studentId, studentRow.id)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          exerciseCode: sentenceLabAttempts.exerciseCode,
          mode: sentenceLabAttempts.mode,
          createdAt: sentenceLabAttempts.createdAt,
        })
        .from(sentenceLabAttempts)
        .where(
          and(
            eq(sentenceLabAttempts.organizationId, params.organizationId),
            eq(sentenceLabAttempts.studentId, studentRow.id),
            eq(sentenceLabAttempts.isCorrect, true),
            gte(sentenceLabAttempts.createdAt, sevenDaysAgo)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          dueAt: spacedRepetitionReviews.dueAt,
          lastReviewedAt: spacedRepetitionReviews.lastReviewedAt,
          consecutivePasses: spacedRepetitionReviews.consecutivePasses,
          status: spacedRepetitionReviews.status,
        })
        .from(spacedRepetitionReviews)
        .where(
          and(
            eq(spacedRepetitionReviews.organizationId, params.organizationId),
            eq(spacedRepetitionReviews.studentId, studentRow.id)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          skillId: studentResponses.skillId,
          errorType: studentResponses.errorType,
        })
        .from(studentResponses)
        .where(
          and(
            eq(studentResponses.organizationId, params.organizationId),
            eq(studentResponses.studentId, studentRow.id),
            eq(studentResponses.isCorrect, false)
          )
        )
        .orderBy(desc(studentResponses.createdAt))
        .limit(40)
    ),
  ]);

  const activeDayKeys = new Set<string>();
  for (const r of twResp) activeDayKeys.add(r.createdAt.toISOString().slice(0, 10));
  const uniqueLabSolved = new Set<string>();
  for (const l of labRows) {
    uniqueLabSolved.add(`${l.exerciseCode}:${l.mode}`);
    activeDayKeys.add(l.createdAt.toISOString().slice(0, 10));
  }

  const thisWeekSpacedPassed = spacedRows.filter(
    (s) => s.lastReviewedAt && s.lastReviewedAt >= sevenDaysAgo && s.consecutivePasses > 0
  ).length;
  const upcomingDueReviewsCount = spacedRows.filter(
    (s) => s.status !== 'completed' && s.dueAt <= new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
  ).length;

  const thisWeekVerifiedTitles = masteryRows
    .filter((m) => m.verificationStatus === 'verified' && m.verifiedAt && m.verifiedAt >= sevenDaysAgo)
    .map((m) => m.skillTitle);

  const priorityRow =
    masteryRows
      .filter((m) => m.verificationStatus !== 'verified' || toNum(m.masteryScore) < 80)
      .sort((a, b) => toNum(a.masteryScore) - toNum(b.masteryScore))[0] ?? null;

  const dominantErrorType = priorityRow
    ? recentErrs.find((e) => e.skillId === priorityRow.skillId && e.errorType)?.errorType ?? null
    : null;

  const thisWeekAccuracyPct =
    twResp.length > 0
      ? Math.round((twResp.filter((r) => r.isCorrect).length / twResp.length) * 100)
      : 0;
  const lastWeekAccuracyPct =
    lwResp.length > 0
      ? Math.round((lwResp.filter((r) => r.isCorrect).length / lwResp.length) * 100)
      : 0;

  const digest = buildParentWeeklyDigest(
    {
      studentName: studentRow.fullName,
      gradeLevel: studentRow.gradeLevel,
      thisWeekAnswered: twResp.length,
      lastWeekAnswered: lwResp.length,
      thisWeekAccuracyPct,
      lastWeekAccuracyPct,
      thisWeekVerifiedTitles,
      thisWeekSpacedReviewsPassed: thisWeekSpacedPassed,
      thisWeekLabSolved: uniqueLabSolved.size,
      activeDaysThisWeek: activeDayKeys.size,
      priorityGap: priorityRow
        ? {
            skillTitle: priorityRow.skillTitle,
            unitTitle: priorityRow.unitTitle ?? null,
            subjectCode: priorityRow.subjectCode,
            masteryScore: toNum(priorityRow.masteryScore),
            dominantErrorType,
          }
        : null,
      upcomingDueReviewsCount,
    },
    now
  );

  return {
    studentId: studentRow.id,
    studentName: studentRow.fullName,
    gradeLevel: studentRow.gradeLevel,
    organizationName: studentRow.organizationName,
    digest,
  };
}
