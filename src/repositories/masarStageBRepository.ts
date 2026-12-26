import { and, asc, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  auditLogs,
  classrooms,
  enrollments,
  interventionBatches,
  masarAttempts,
  masarProctorSessions,
  masarStudentGoals,
  masarWindows,
  organizationMembers,
  remediationPlans,
  skills,
  students,
  studentSkillMastery,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import {
  assertMandatoryIdempotencyKey,
  computeDispatchRequestFingerprint,
  IdempotencyConflictError,
  parseValidatedScore,
  type RemediationPlanType,
} from '../shared/remediationValidation.ts';
import { resolvePrimaryPrerequisiteSkillId } from './studentIdentity.ts';
import {
  MASAR_DOMAIN_META,
  MASAR_PRESCRIPTION_TIER_META,
  MASAR_SCALE_MAX,
  MASAR_SCALE_MIN,
  computeMasarGoalProjection,
  computeMasarPercentile,
  getGradeNorm,
  mapSubjectToMasarDomain,
  type MasarClassroomPrescriptionPlanDto,
  type MasarDomainCode,
  type MasarPrescriptionDispatchHistoryDto,
  type MasarPrescriptionGroupDto,
  type MasarPrescriptionSkillOptionDto,
  type MasarPrescriptionStudentDto,
  type MasarPrescriptionTier,
  type MasarStudentGoalDto,
  type MasarStudentGoalFocusSkillDto,
  type MasarTerm,
} from '../shared/masar.ts';

const PRESCRIPTION_TIERS_ORDERED: MasarPrescriptionTier[] = [
  'urgent_foundation',
  'targeted_mastery',
  'advanced_reinforcement',
  'enrichment_excellence',
];

function isGovernanceRole(role: string): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'academic_supervisor'
  );
}

function isStaffRole(role: string): boolean {
  return isGovernanceRole(role) || role === 'teacher';
}

function extractWeakestDomainLabel(
  domainScoresJson: Record<string, { score: number; answered: number; correct: number; labelAr: string }> | null | undefined
): string {
  const entries = Object.entries(domainScoresJson ?? {}).filter(
    ([, v]) => v && typeof v.answered === 'number' && v.answered > 0
  );
  if (entries.length === 0) {
    return MASAR_DOMAIN_META.reading.labelAr;
  }
  entries.sort((a, b) => a[1].score - b[1].score);
  const [code, val] = entries[0];
  return (
    val.labelAr ||
    MASAR_DOMAIN_META[code as MasarDomainCode]?.labelAr ||
    MASAR_DOMAIN_META.reading.labelAr
  );
}

function classifyPrescriptionTier(params: {
  percentile: number;
  growthDelta: number | null;
  expectedGrowth: number;
}): MasarPrescriptionTier {
  const { percentile, growthDelta, expectedGrowth } = params;
  const lowGrowth = growthDelta !== null && growthDelta < expectedGrowth;

  if (percentile < 25 || (percentile < 50 && lowGrowth)) {
    return 'urgent_foundation';
  }
  if (percentile <= 50) {
    return 'targeted_mastery';
  }
  if (percentile >= 80 && (growthDelta === null || growthDelta >= Math.round(expectedGrowth * 0.75))) {
    return 'enrichment_excellence';
  }
  return 'advanced_reinforcement';
}

// ============================================================================
// Pillar B1: Auto-Prescription Differentiated Groups & 1-Click Dispatch
// ============================================================================

export async function getClassroomMasarPrescriptionPlan(params: {
  organizationId: number;
  classroomId: number;
  windowId?: number;
}): Promise<MasarClassroomPrescriptionPlanDto> {
  const [cls] = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      gradeLevel: classrooms.gradeLevel,
    })
    .from(classrooms)
    .where(
      and(
        eq(classrooms.id, params.classroomId),
        eq(classrooms.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!cls) {
    throw new Error('NOT_FOUND:الفصل الدراسي المطلوب غير موجود ضمن هذه المؤسسة.');
  }

  let windowTitleAr = 'أحدث قياس معتمد لكل طالب';
  if (params.windowId) {
    const [win] = await db
      .select({ id: masarWindows.id, titleAr: masarWindows.titleAr })
      .from(masarWindows)
      .where(
        and(
          eq(masarWindows.id, params.windowId),
          eq(masarWindows.organizationId, params.organizationId)
        )
      )
      .limit(1);

    if (!win) {
      throw new Error('NOT_FOUND:نافذة القياس المحددة غير موجودة في هذه المؤسسة.');
    }
    windowTitleAr = win.titleAr;
  }

  // Load active students enrolled in this classroom
  const enrolledRows = await db
    .select({
      studentProfileId: students.id,
      studentUserId: students.userId,
      studentName: users.fullName,
      gradeLevel: students.gradeLevel,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(users, eq(users.id, students.userId))
    .where(
      and(
        eq(enrollments.organizationId, params.organizationId),
        eq(enrollments.classroomId, cls.id),
        eq(enrollments.status, 'active')
      )
    )
    .orderBy(asc(users.fullName));

  const studentUserIds = enrolledRows.map((r) => r.studentUserId);

  // Load grade-appropriate published skills as fallback & enrichment selector options
  const [gradeSkills, validAttempts, recentAssignmentRows] = await Promise.all([
    db
      .select({
        id: skills.id,
        skillCode: skills.skillCode,
        title: skills.title,
        minGrade: skills.minGrade,
        maxGrade: skills.maxGrade,
        subjectCode: subjects.code,
      })
      .from(skills)
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .where(
        and(
          eq(skills.publishStatus, 'published'),
          lte(skills.minGrade, cls.gradeLevel),
          gte(skills.maxGrade, cls.gradeLevel)
        )
      )
      .orderBy(asc(skills.minGrade), asc(skills.id))
      .limit(24),
    studentUserIds.length > 0
      ? db
          .select({
            attempt: masarAttempts,
            windowTerm: masarWindows.term,
            windowTitleAr: masarWindows.titleAr,
          })
          .from(masarAttempts)
          .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
          .where(
            and(
              eq(masarAttempts.organizationId, params.organizationId),
              inArray(masarAttempts.studentUserId, studentUserIds),
              eq(masarAttempts.status, 'completed'),
              eq(masarAttempts.isInvalidated, false)
            )
          )
          .orderBy(asc(masarAttempts.completedAt), asc(masarAttempts.id))
      : Promise.resolve([]),
    db
      .select({
        assignmentId: assignments.id,
        title: assignments.title,
        skillTitle: skills.title,
        targetMasteryScore: assignments.targetMasteryScore,
        dueAt: assignments.dueAt,
        createdAt: assignments.createdAt,
      })
      .from(assignments)
      .innerJoin(skills, eq(skills.id, assignments.skillId))
      .where(
        and(
          eq(assignments.organizationId, params.organizationId),
          eq(assignments.classroomId, cls.id),
          like(assignments.title, '[مسار]%')
        )
      )
      .orderBy(desc(assignments.createdAt))
      .limit(10),
  ]);

  // Group all valid completed attempts by studentUserId chronologically
  const attemptsByStudent = new Map<
    number,
    Array<{
      attempt: typeof masarAttempts.$inferSelect;
      windowTerm: MasarTerm;
      windowTitleAr: string;
    }>
  >();

  for (const row of validAttempts) {
    const arr = attemptsByStudent.get(row.attempt.studentUserId) ?? [];
    arr.push({
      attempt: row.attempt,
      windowTerm: (row.windowTerm as MasarTerm) ?? 'fall',
      windowTitleAr: row.windowTitleAr,
    });
    attemptsByStudent.set(row.attempt.studentUserId, arr);
  }

  // Bucket students into the 4 tiers & aggregate readySkillsJson counts per tier
  const studentsByTier = new Map<MasarPrescriptionTier, MasarPrescriptionStudentDto[]>();
  const skillAggByTier = new Map<
    MasarPrescriptionTier,
    Map<
      number,
      {
        skillId: number;
        skillCode: string;
        skillTitle: string;
        domainCode: string;
        domainLabelAr: string;
        priority: 'remediate' | 'ready_now' | 'enrich';
        matchedStudents: Set<number>;
      }
    >
  >();

  for (const tier of PRESCRIPTION_TIERS_ORDERED) {
    studentsByTier.set(tier, []);
    skillAggByTier.set(tier, new Map());
  }

  let assessedStudentsCount = 0;

  for (const student of enrolledRows) {
    const history = attemptsByStudent.get(student.studentUserId) ?? [];
    if (history.length === 0) continue;

    // Pick target attempt (latest in requested window, or latest overall)
    let targetIdx = -1;
    if (params.windowId) {
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i].attempt.windowId === params.windowId) {
          targetIdx = i;
          break;
        }
      }
    } else {
      targetIdx = history.length - 1;
    }

    if (targetIdx < 0) continue;

    assessedStudentsCount += 1;
    const current = history[targetIdx];
    const prev = targetIdx > 0 ? history[targetIdx - 1] : null;

    const latestScore = current.attempt.finalScaleScore ?? current.attempt.currentScaleScore;
    const percentile =
      current.attempt.percentileRank ??
      computeMasarPercentile(latestScore, current.attempt.gradeLevel, current.windowTerm);
    const prevScore = prev ? prev.attempt.finalScaleScore ?? prev.attempt.currentScaleScore : null;
    const growthDelta = prevScore !== null ? latestScore - prevScore : null;
    const expectedGrowth =
      current.attempt.projectedGrowth ??
      getGradeNorm(current.attempt.gradeLevel, current.windowTerm).expectedAnnualGrowth;

    const tier = classifyPrescriptionTier({
      percentile,
      growthDelta,
      expectedGrowth,
    });

    const weakestDomainLabelAr = extractWeakestDomainLabel(current.attempt.domainScoresJson);

    studentsByTier.get(tier)!.push({
      studentUserId: student.studentUserId,
      studentProfileId: student.studentProfileId,
      studentName: student.studentName,
      latestScore,
      percentile,
      growthDelta,
      weakestDomainLabelAr,
      attemptId: current.attempt.id,
    });

    // Aggregate recommended skills from this attempt's readySkillsJson
    const tierSkillsMap = skillAggByTier.get(tier)!;
    for (const sk of current.attempt.readySkillsJson ?? []) {
      const existing = tierSkillsMap.get(sk.skillId);
      if (existing) {
        existing.matchedStudents.add(student.studentUserId);
      } else {
        tierSkillsMap.set(sk.skillId, {
          skillId: sk.skillId,
          skillCode: sk.skillCode,
          skillTitle: sk.skillTitle,
          domainCode: sk.domainCode,
          domainLabelAr: sk.domainLabelAr,
          priority: sk.priority,
          matchedStudents: new Set([student.studentUserId]),
        });
      }
    }
  }

  // Fallback curriculum options mapped to DTO format
  const fallbackSkillOptions: MasarPrescriptionSkillOptionDto[] = gradeSkills.map((s) => {
    const dc = mapSubjectToMasarDomain(s.subjectCode);
    return {
      skillId: s.id,
      skillCode: s.skillCode,
      skillTitle: s.title,
      domainCode: dc,
      domainLabelAr: MASAR_DOMAIN_META[dc].labelAr,
      priority: 'ready_now',
      matchedStudentsCount: 0,
    };
  });

  // Assemble the 4 tier DTOs
  const groups: MasarPrescriptionGroupDto[] = PRESCRIPTION_TIERS_ORDERED.map((tier) => {
    const meta = MASAR_PRESCRIPTION_TIER_META[tier];
    const groupStudents = (studentsByTier.get(tier) ?? []).sort(
      (a, b) => a.latestScore - b.latestScore
    );

    const priorityRank = (p: 'remediate' | 'ready_now' | 'enrich'): number => {
      if (tier === 'urgent_foundation' || tier === 'targeted_mastery') {
        return p === 'remediate' ? 3 : p === 'ready_now' ? 2 : 1;
      }
      if (tier === 'enrichment_excellence') {
        return p === 'enrich' ? 3 : p === 'ready_now' ? 2 : 1;
      }
      return p === 'ready_now' ? 3 : p === 'enrich' ? 2 : 1;
    };

    const matchedList: MasarPrescriptionSkillOptionDto[] = Array.from(
      skillAggByTier.get(tier)!.values()
    )
      .map((s) => ({
        skillId: s.skillId,
        skillCode: s.skillCode,
        skillTitle: s.skillTitle,
        domainCode: s.domainCode,
        domainLabelAr: s.domainLabelAr,
        priority: s.priority,
        matchedStudentsCount: s.matchedStudents.size,
      }))
      .sort(
        (a, b) =>
          b.matchedStudentsCount - a.matchedStudentsCount ||
          priorityRank(b.priority) - priorityRank(a.priority) ||
          a.skillId - b.skillId
      );

    // Append grade-appropriate fallback skills (deduplicated) so teacher always has rich choices
    const seenSkillIds = new Set(matchedList.map((m) => m.skillId));
    const combinedSkills: MasarPrescriptionSkillOptionDto[] = [...matchedList];
    for (const fb of fallbackSkillOptions) {
      if (combinedSkills.length >= 10) break;
      if (!seenSkillIds.has(fb.skillId)) {
        seenSkillIds.add(fb.skillId);
        combinedSkills.push({
          ...fb,
          priority:
            tier === 'urgent_foundation'
              ? 'remediate'
              : tier === 'enrichment_excellence'
                ? 'enrich'
                : 'ready_now',
        });
      }
    }

    return {
      tier,
      titleAr: meta.titleAr,
      shortAr: meta.shortAr,
      criteriaAr: meta.criteriaAr,
      pedagogicalActionAr: meta.pedagogicalActionAr,
      defaultTargetMastery: meta.defaultTargetMastery,
      defaultCreateRemediation: meta.defaultCreateRemediation,
      defaultInstructionsAr: meta.defaultInstructionsAr,
      students: groupStudents,
      recommendedSkills: combinedSkills,
      defaultSkillId: combinedSkills[0]?.skillId ?? null,
    };
  });

  // Fetch completion stats for recent Masar-dispatched assignments
  const assignmentIds = recentAssignmentRows.map((a) => a.assignmentId);
  const submissionStats =
    assignmentIds.length > 0
      ? await db
          .select({
            assignmentId: assignmentSubmissions.assignmentId,
            targetedCount: sql<number>`count(*)::int`,
            completedCount: sql<number>`count(*) filter (where ${assignmentSubmissions.status} in ('submitted', 'reviewed'))::int`,
          })
          .from(assignmentSubmissions)
          .where(
            and(
              eq(assignmentSubmissions.organizationId, params.organizationId),
              inArray(assignmentSubmissions.assignmentId, assignmentIds)
            )
          )
          .groupBy(assignmentSubmissions.assignmentId)
      : [];

  const statsMap = new Map(submissionStats.map((s) => [s.assignmentId, s]));
  const recentMasarAssignments: MasarPrescriptionDispatchHistoryDto[] = recentAssignmentRows.map(
    (a) => {
      const st = statsMap.get(a.assignmentId);
      return {
        assignmentId: a.assignmentId,
        title: a.title,
        skillTitle: a.skillTitle,
        targetMasteryScore: a.targetMasteryScore,
        targetedStudentsCount: st?.targetedCount ?? 0,
        completedStudentsCount: st?.completedCount ?? 0,
        dueAt: a.dueAt ? a.dueAt.toISOString() : null,
        createdAt: a.createdAt.toISOString(),
      };
    }
  );

  return {
    classroomId: cls.id,
    classroomName: cls.name,
    gradeLevel: cls.gradeLevel,
    windowId: params.windowId ?? null,
    windowTitleAr,
    assessedStudentsCount,
    totalEnrolledStudentsCount: enrolledRows.length,
    groups,
    recentMasarAssignments,
  };
}

async function resolveTeacherProfileIdForDispatch(params: {
  organizationId: number;
  classroomTeacherId: number | null;
  actorUserId: number;
}): Promise<number> {
  if (params.classroomTeacherId) {
    return params.classroomTeacherId;
  }

  // 1. Check if actor already has a teachers row in this org
  const [actorTeacher] = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(
      and(
        eq(teachers.organizationId, params.organizationId),
        eq(teachers.userId, params.actorUserId)
      )
    )
    .limit(1);

  if (actorTeacher) return actorTeacher.id;

  // 2. Check if there is any teacher in this org
  const [anyOrgTeacher] = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(eq(teachers.organizationId, params.organizationId))
    .orderBy(asc(teachers.id))
    .limit(1);

  if (anyOrgTeacher) return anyOrgTeacher.id;

  // 3. Auto-create a teacher profile for the acting org member if membership exists
  const [member] = await db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, params.organizationId),
        eq(organizationMembers.userId, params.actorUserId)
      )
    )
    .limit(1);

  if (member) {
    const [created] = await db
      .insert(teachers)
      .values({
        organizationId: params.organizationId,
        userId: params.actorUserId,
        memberId: member.id,
        specialization: 'اللغة العربية — إشراف مسار',
      })
      .returning({ id: teachers.id });

    if (created) return created.id;
  }

  throw new Error(
    'تعذّر العثور على ملف معلم في المؤسسة لربط الواجب به. يرجى تعيين معلم للفصل الدراسي أولًا.'
  );
}

function mapMasarTierToPlanType(tier: MasarPrescriptionTier): RemediationPlanType {
  if (tier === 'enrichment_excellence') return 'enrichment';
  if (tier === 'advanced_reinforcement') return 'reinforcement';
  return 'remediation';
}

export async function dispatchMasarPrescriptionGroups(params: {
  organizationId: number;
  classroomId: number;
  dueAt?: string | null;
  createRemediationPlans: boolean;
  idempotencyKey: string;
  groups: Array<{
    tier: MasarPrescriptionTier;
    skillId: number;
    studentUserIds: number[];
    targetMasteryScore: number;
    title?: string;
    instructions?: string;
    includeRemediation?: boolean;
  }>;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{
  assignmentsCreated: number;
  submissionsCreated: number;
  remediationPlansCreated: number;
  idempotentReplay: boolean;
  dispatchedGroups: Array<{
    tier: MasarPrescriptionTier;
    assignmentId: number;
    title: string;
    skillTitle: string;
    studentsCount: number;
    remediationCreatedCount: number;
  }>;
}> {
  const normalizedKey = assertMandatoryIdempotencyKey(params.idempotencyKey);

  if (params.groups.length === 0) {
    throw new Error('يرجى تحديد مجموعة واحدة على الأقل قبل إرسال الواجبات.');
  }

  const [cls] = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      teacherId: classrooms.teacherId,
    })
    .from(classrooms)
    .where(
      and(
        eq(classrooms.id, params.classroomId),
        eq(classrooms.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!cls) {
    throw new Error('NOT_FOUND:الفصل الدراسي غير موجود ضمن هذه المؤسسة.');
  }

  const teacherProfileId = await resolveTeacherProfileIdForDispatch({
    organizationId: params.organizationId,
    classroomTeacherId: cls.teacherId,
    actorUserId: params.actorUserId,
  });

  // Validate skills
  const skillIds = Array.from(new Set(params.groups.map((g) => g.skillId)));
  const skillRows = await db
    .select({ id: skills.id, title: skills.title, skillCode: skills.skillCode })
    .from(skills)
    .where(inArray(skills.id, skillIds));
  const skillMap = new Map(skillRows.map((s) => [s.id, s]));

  // Validate students belong to this organization & classroom
  const allRequestedStudentUserIds = Array.from(
    new Set(params.groups.flatMap((g) => g.studentUserIds))
  );
  if (allRequestedStudentUserIds.length === 0) {
    throw new Error('لا يوجد طلاب محددون في المجموعات المختارة.');
  }

  const orgStudentRows = await db
    .select({
      studentProfileId: students.id,
      studentUserId: students.userId,
    })
    .from(students)
    .innerJoin(enrollments, eq(enrollments.studentId, students.id))
    .where(
      and(
        eq(students.organizationId, params.organizationId),
        eq(enrollments.classroomId, cls.id),
        eq(enrollments.status, 'active'),
        inArray(students.userId, allRequestedStudentUserIds)
      )
    );

  const userToProfileMap = new Map(
    orgStudentRows.map((r) => [r.studentUserId, r.studentProfileId])
  );

  // Parse due date (default +7 days from now)
  let parsedDueAt: Date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  if (params.dueAt) {
    const d = new Date(params.dueAt);
    if (!Number.isNaN(d.getTime())) {
      parsedDueAt = d;
    }
  }

  const requestFingerprint = computeDispatchRequestFingerprint({
    organizationId: params.organizationId,
    classroomId: cls.id,
    dueAt: params.dueAt ?? null,
    createRemediationPlans: params.createRemediationPlans,
    groups: params.groups.map((g) => ({
      tier: g.tier,
      skillId: g.skillId,
      studentUserIds: Array.from(new Set(g.studentUserIds)).sort((a, b) => a - b),
      targetMasteryScore: g.targetMasteryScore,
      title: g.title?.trim() ?? null,
      instructions: g.instructions?.trim() ?? null,
      includeRemediation: g.includeRemediation ?? null,
    })),
  });

  const primaryPrereqBySkill = new Map<number, number | null>();
  for (const sid of skillIds) {
    primaryPrereqBySkill.set(sid, await resolvePrimaryPrerequisiteSkillId(sid));
  }

  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`masar_intervention:${params.organizationId}:${cls.id}`}))`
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

      const rawGroups = Array.isArray(existingBatch.groupsSummaryJson)
        ? (existingBatch.groupsSummaryJson as Array<Record<string, unknown>>)
        : [];
      const replayedGroups = rawGroups.map((g) => ({
        tier: String(g.tier ?? 'targeted_mastery') as MasarPrescriptionTier,
        assignmentId: Number(g.assignmentId ?? 0),
        title: String(g.title ?? ''),
        skillTitle: String(g.skillTitle ?? ''),
        studentsCount: Number(g.studentsCount ?? 0),
        remediationCreatedCount: Number(g.remediationCreatedCount ?? 0),
      }));
      const replayedSubmissions = replayedGroups.reduce((sum, g) => sum + g.studentsCount, 0);

      return {
        assignmentsCreated: existingBatch.assignmentsCreated,
        submissionsCreated: replayedSubmissions,
        remediationPlansCreated: existingBatch.remediationPlansCreated,
        idempotentReplay: true,
        dispatchedGroups: replayedGroups,
      };
    }

    const now = new Date();
    const [insertedBatch] = await tx
      .insert(interventionBatches)
      .values({
        organizationId: params.organizationId,
        classroomId: cls.id,
        createdByUserId: params.actorUserId,
        batchTitle: `حزمة واجبات مسار المتمايزة — ${cls.name}`,
        dispatchIdempotencyKey: normalizedKey,
        dispatchRequestFingerprint: requestFingerprint,
        groupsSummaryJson: [],
        remediationPlansCreated: 0,
        assignmentsCreated: 0,
      })
      .returning();

    let assignmentsCreated = 0;
    let submissionsCreated = 0;
    let remediationPlansCreated = 0;
    const dispatchedGroups: Array<{
      tier: MasarPrescriptionTier;
      assignmentId: number;
      title: string;
      skillTitle: string;
      studentsCount: number;
      remediationCreatedCount: number;
    }> = [];

    for (let idx = 0; idx < params.groups.length; idx++) {
      const group = params.groups[idx];
      const skill = skillMap.get(group.skillId);
      if (!skill) {
        throw new Error(`المهارة المختارة للمجموعة (${group.tier}) غير موجودة.`);
      }

      const validProfileIds = Array.from(
        new Set(
          group.studentUserIds
            .map((uid) => userToProfileMap.get(uid))
            .filter((id): id is number => typeof id === 'number')
        )
      );
      if (validProfileIds.length === 0) continue;

      const meta = MASAR_PRESCRIPTION_TIER_META[group.tier];
      const cleanTargetMastery = Math.max(60, Math.min(100, Math.round(group.targetMasteryScore)));
      const rawTitle = group.title?.trim();
      const finalTitle = rawTitle
        ? rawTitle.startsWith('[مسار]')
          ? rawTitle
          : `[مسار] ${rawTitle}`
        : `[مسار] ${meta.shortAr} — ${skill.title}`;
      const finalInstructions =
        group.instructions?.trim() || meta.defaultInstructionsAr;

      const assignIdempotencyKey = `${normalizedKey}:m${idx}:${group.tier}:${skill.id}`;
      const insertedAssignments = await tx
        .insert(assignments)
        .values({
          organizationId: params.organizationId,
          classroomId: cls.id,
          teacherId: teacherProfileId,
          skillId: skill.id,
          title: finalTitle,
          instructions: finalInstructions,
          targetMasteryScore: cleanTargetMastery,
          dueAt: parsedDueAt,
          status: 'active',
          dispatchIdempotencyKey: assignIdempotencyKey,
          dispatchRequestFingerprint: requestFingerprint,
        })
        .onConflictDoNothing()
        .returning({ id: assignments.id });

      const createdAssignment = insertedAssignments[0];
      if (!createdAssignment) continue;
      assignmentsCreated += 1;

      // Insert group-targeted assignment submissions ONLY for this group's students
      const submissionRows = validProfileIds.map((studentId) => ({
        organizationId: params.organizationId,
        assignmentId: createdAssignment.id,
        studentId,
        status: 'not_started',
      }));

      const insertedSubs = await tx
        .insert(assignmentSubmissions)
        .values(submissionRows)
        .onConflictDoNothing()
        .returning({ id: assignmentSubmissions.id });

      submissionsCreated += insertedSubs.length;

      let groupRemediationCount = 0;
      const shouldCreateRem =
        params.createRemediationPlans &&
        (group.includeRemediation ?? meta.defaultCreateRemediation);

      if (shouldCreateRem) {
        const planType = mapMasarTierToPlanType(group.tier);
        const prereqId = primaryPrereqBySkill.get(skill.id) ?? null;

        const masteryRows = await tx
          .select({
            studentId: studentSkillMastery.studentId,
            masteryScore: studentSkillMastery.masteryScore,
            attemptsCount: studentSkillMastery.attemptsCount,
          })
          .from(studentSkillMastery)
          .where(
            and(
              eq(studentSkillMastery.organizationId, params.organizationId),
              eq(studentSkillMastery.skillId, skill.id),
              inArray(studentSkillMastery.studentId, validProfileIds)
            )
          );
        const masteryByStudent = new Map(masteryRows.map((m) => [m.studentId, m]));

        const insertedRem = await tx
          .insert(remediationPlans)
          .values(
            validProfileIds.map((studentId) => {
              const m = masteryByStudent.get(studentId);
              const hasPriorAttempts = Boolean(m && m.attemptsCount > 0);
              const validatedPreScore = hasPriorAttempts
                ? parseValidatedScore(m!.masteryScore, 'preScore')
                : null;
              return {
                organizationId: params.organizationId,
                studentId,
                skillId: skill.id,
                planType,
                interventionBatchId: insertedBatch.id,
                prerequisiteSkillId: prereqId,
                triggerErrorType: 'masar_growth_gap',
                assignedByUserId: params.actorUserId,
                status: 'active',
                interventionNotes: `خطة تدخل تلقائية من مجموعات «مسار» (${meta.titleAr}) — الهدف: إتقان ${cleanTargetMastery}%.`,
                preScore: validatedPreScore,
                preScoreSource: validatedPreScore !== null ? 'prior_mastery' : 'none',
                preScoreLockedAt: validatedPreScore !== null ? now : null,
                closureType: null,
                closureReason: null,
              };
            })
          )
          .onConflictDoNothing()
          .returning({ id: remediationPlans.id });

        groupRemediationCount = insertedRem.length;
        remediationPlansCreated += insertedRem.length;
      }

      dispatchedGroups.push({
        tier: group.tier,
        assignmentId: createdAssignment.id,
        title: finalTitle,
        skillTitle: skill.title,
        studentsCount: validProfileIds.length,
        remediationCreatedCount: groupRemediationCount,
      });
    }

    if (dispatchedGroups.length === 0) {
      throw new Error('لم يتم العثور على طلاب مسجلين فعليًا في الفصل ضمن المجموعات المختارة.');
    }

    await tx
      .update(interventionBatches)
      .set({
        groupsSummaryJson: dispatchedGroups.map((g) => ({
          tier: g.tier,
          assignmentId: g.assignmentId,
          title: g.title,
          skillTitle: g.skillTitle,
          studentsCount: g.studentsCount,
          remediationCreatedCount: g.remediationCreatedCount,
        })),
        remediationPlansCreated,
        assignmentsCreated,
      })
      .where(eq(interventionBatches.id, insertedBatch.id));

    await tx.insert(auditLogs).values({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'masar.prescription_groups_dispatched',
      resourceType: 'classroom',
      resourceId: String(cls.id),
      metadataJson: {
        batchId: insertedBatch.id,
        idempotencyKey: normalizedKey,
        classroomName: cls.name,
        assignmentsCreated,
        submissionsCreated,
        remediationPlansCreated,
        groups: dispatchedGroups.map((g) => ({
          tier: g.tier,
          assignmentId: g.assignmentId,
          studentsCount: g.studentsCount,
        })),
      },
      ipAddress: params.ipAddress ?? null,
    });

    return {
      assignmentsCreated,
      submissionsCreated,
      remediationPlansCreated,
      idempotentReplay: false,
      dispatchedGroups,
    };
  });
}

// ============================================================================
// Pillar B2: Student & Parent Individual Growth Goal & Commitment Card
// ============================================================================

async function loadAuthorizedAttemptForGoal(params: {
  organizationId: number;
  attemptId: number;
  actorUserId: number;
  actorRole: string;
}) {
  const [row] = await db
    .select({
      attempt: masarAttempts,
      studentName: users.fullName,
      windowTitleAr: masarWindows.titleAr,
      windowTerm: masarWindows.term,
      academicYear: masarWindows.academicYear,
      sessionTeacherUserId: masarProctorSessions.teacherUserId,
      sessionClassroomId: masarProctorSessions.classroomId,
    })
    .from(masarAttempts)
    .innerJoin(users, eq(users.id, masarAttempts.studentUserId))
    .innerJoin(masarWindows, eq(masarWindows.id, masarAttempts.windowId))
    .innerJoin(masarProctorSessions, eq(masarProctorSessions.id, masarAttempts.sessionId))
    .where(
      and(
        eq(masarAttempts.id, params.attemptId),
        eq(masarAttempts.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!row) {
    throw new Error('NOT_FOUND:محاولة اختبار «مسار» غير موجودة ضمن هذه المؤسسة.');
  }
  if (row.attempt.isInvalidated) {
    throw new Error(
      'ATTEMPT_INVALIDATED:هذه المحاولة ملغاة لإعادة الاختبار ولا تُبنى عليها بطاقة هدف نمو.'
    );
  }
  if (row.attempt.status !== 'completed') {
    throw new Error('تُتاح بطاقة الهدف والنمو بعد اكتمال محاولة الاختبار فقط.');
  }

  let authorizedAs: 'student' | 'parent' | 'staff' | null = null;

  if (isGovernanceRole(params.actorRole)) {
    authorizedAs = 'staff';
  } else if (params.actorRole === 'teacher') {
    // Verify teacher owns the session or classroom
    if (row.sessionTeacherUserId === params.actorUserId) {
      authorizedAs = 'staff';
    } else {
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
          .where(eq(classrooms.id, row.sessionClassroomId))
          .limit(1);
        if (cls && (cls.teacherId === null || cls.teacherId === teacherRow.id)) {
          authorizedAs = 'staff';
        }
      }
    }
  } else if (row.attempt.studentUserId === params.actorUserId) {
    authorizedAs = 'student';
  } else if (params.actorRole === 'parent') {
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
    if (guardianLink) {
      authorizedAs = 'parent';
    }
  }

  if (!authorizedAs) {
    throw new Error('FORBIDDEN:لا تملك صلاحية الاطلاع على بطاقة الهدف لهذا الطالب.');
  }

  return { row, authorizedAs };
}

async function buildGoalDtoFromAttempt(params: {
  organizationId: number;
  row: Awaited<ReturnType<typeof loadAuthorizedAttemptForGoal>>['row'];
}): Promise<MasarStudentGoalDto> {
  const { attempt } = params.row;
  const sourceTerm = (params.row.windowTerm as MasarTerm) ?? 'fall';

  const [[existingGoal], validStudentAttempts] = await Promise.all([
    db
      .select()
      .from(masarStudentGoals)
      .where(
        and(
          eq(masarStudentGoals.organizationId, params.organizationId),
          eq(masarStudentGoals.studentUserId, attempt.studentUserId),
          eq(masarStudentGoals.sourceAttemptId, attempt.id)
        )
      )
      .limit(1),
    db
      .select({
        id: masarAttempts.id,
        finalScaleScore: masarAttempts.finalScaleScore,
        currentScaleScore: masarAttempts.currentScaleScore,
        completedAt: masarAttempts.completedAt,
      })
      .from(masarAttempts)
      .where(
        and(
          eq(masarAttempts.organizationId, params.organizationId),
          eq(masarAttempts.studentUserId, attempt.studentUserId),
          eq(masarAttempts.status, 'completed'),
          eq(masarAttempts.isInvalidated, false)
        )
      )
      .orderBy(desc(masarAttempts.completedAt), desc(masarAttempts.id))
      .limit(10),
  ]);

  const baselineScore =
    existingGoal?.baselineScore ??
    attempt.finalScaleScore ??
    attempt.currentScaleScore;

  const latestValid = validStudentAttempts[0];
  const latestScore = latestValid
    ? (latestValid.finalScaleScore ?? latestValid.currentScaleScore)
    : baselineScore;

  const projection = computeMasarGoalProjection({
    gradeLevel: attempt.gradeLevel,
    sourceTerm,
    baselineScore,
    projectedAnnualGrowth: attempt.projectedGrowth,
  });

  const projectedTargetScore =
    existingGoal?.projectedTargetScore ?? projection.projectedTargetScore;
  const ambitiousTargetScore =
    existingGoal?.ambitiousTargetScore ?? projection.ambitiousTargetScore;
  const chosenTargetScore =
    existingGoal?.chosenTargetScore ?? projection.projectedTargetScore;

  const achievedGainSoFar = latestScore - baselineScore;
  const neededGain = Math.max(1, chosenTargetScore - baselineScore);
  const progressTowardGoalPct =
    achievedGainSoFar <= 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((achievedGainSoFar / neededGain) * 100)));

  // Build focus skills (persisted -> readySkillsJson -> grade-appropriate fallback)
  let focusSkills: MasarStudentGoalFocusSkillDto[] =
    existingGoal && existingGoal.focusSkillsJson.length > 0
      ? existingGoal.focusSkillsJson
      : (attempt.readySkillsJson ?? []).slice(0, 6).map((sk) => ({
          skillId: sk.skillId,
          skillTitle: sk.skillTitle,
          domainLabelAr: sk.domainLabelAr,
          priority: sk.priority,
        }));

  if (focusSkills.length === 0) {
    const fallbackSkills = await db
      .select({
        id: skills.id,
        title: skills.title,
        subjectCode: subjects.code,
      })
      .from(skills)
      .innerJoin(subjects, eq(subjects.id, skills.subjectId))
      .where(
        and(
          eq(skills.publishStatus, 'published'),
          lte(skills.minGrade, attempt.gradeLevel),
          gte(skills.maxGrade, attempt.gradeLevel)
        )
      )
      .orderBy(asc(skills.minGrade), asc(skills.id))
      .limit(4);

    focusSkills = fallbackSkills.map((sk) => {
      const dc = mapSubjectToMasarDomain(sk.subjectCode);
      return {
        skillId: sk.id,
        skillTitle: sk.title,
        domainLabelAr: MASAR_DOMAIN_META[dc].labelAr,
        priority: 'ready_now',
      };
    });
  }

  // Resolve actor names for parent commitment & teacher guidance if set
  const actorIdsToLoad = [
    existingGoal?.parentCommittedByUserId,
    existingGoal?.teacherUpdatedByUserId,
  ].filter((id): id is number => typeof id === 'number');

  const actorNameMap = new Map<number, string>();
  if (actorIdsToLoad.length > 0) {
    const actorRows = await db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, actorIdsToLoad));
    for (const a of actorRows) {
      actorNameMap.set(a.id, a.fullName);
    }
  }

  return {
    id: existingGoal?.id ?? null,
    organizationId: params.organizationId,
    studentUserId: attempt.studentUserId,
    studentName: params.row.studentName,
    gradeLevel: attempt.gradeLevel,
    sourceAttemptId: attempt.id,
    windowId: attempt.windowId,
    windowTitleAr: params.row.windowTitleAr,
    academicYear: existingGoal?.academicYear ?? params.row.academicYear,
    sourceTerm,
    targetTerm: (existingGoal?.targetTerm as 'winter' | 'spring') ?? projection.targetTerm,
    targetTermLabelAr: projection.targetTermLabelAr,
    baselineScore,
    latestScore,
    achievedGainSoFar,
    projectedTargetScore,
    ambitiousTargetScore,
    chosenTargetScore,
    gradeNormTargetMean: projection.gradeNormTargetMean,
    progressTowardGoalPct,
    focusSkills,
    studentCommitmentNoteAr: existingGoal?.studentCommitmentNoteAr ?? null,
    studentCommittedAt: existingGoal?.studentCommittedAt
      ? existingGoal.studentCommittedAt.toISOString()
      : null,
    parentCommitmentNoteAr: existingGoal?.parentCommitmentNoteAr ?? null,
    parentCommittedByName: existingGoal?.parentCommittedByUserId
      ? (actorNameMap.get(existingGoal.parentCommittedByUserId) ?? 'ولي الأمر')
      : null,
    parentCommittedAt: existingGoal?.parentCommittedAt
      ? existingGoal.parentCommittedAt.toISOString()
      : null,
    teacherGuidanceNoteAr: existingGoal?.teacherGuidanceNoteAr ?? null,
    teacherUpdatedByName: existingGoal?.teacherUpdatedByUserId
      ? (actorNameMap.get(existingGoal.teacherUpdatedByUserId) ?? 'المعلم / المشرف')
      : null,
    isPersisted: Boolean(existingGoal),
    updatedAt: existingGoal?.updatedAt ? existingGoal.updatedAt.toISOString() : null,
  };
}

export async function getMasarStudentGoalForAttempt(params: {
  organizationId: number;
  attemptId: number;
  actorUserId: number;
  actorRole: string;
}): Promise<MasarStudentGoalDto> {
  const { row } = await loadAuthorizedAttemptForGoal(params);
  return buildGoalDtoFromAttempt({
    organizationId: params.organizationId,
    row,
  });
}

export async function upsertMasarStudentGoal(params: {
  organizationId: number;
  attemptId: number;
  actorUserId: number;
  actorRole: string;
  chosenTargetScore?: number;
  studentCommitmentNoteAr?: string | null;
  confirmStudentCommitment?: boolean;
  parentCommitmentNoteAr?: string | null;
  confirmParentCommitment?: boolean;
  teacherGuidanceNoteAr?: string | null;
  ipAddress?: string | null;
}): Promise<MasarStudentGoalDto> {
  const { row, authorizedAs } = await loadAuthorizedAttemptForGoal({
    organizationId: params.organizationId,
    attemptId: params.attemptId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
  });

  const currentDto = await buildGoalDtoFromAttempt({
    organizationId: params.organizationId,
    row,
  });

  const [existing] = await db
    .select()
    .from(masarStudentGoals)
    .where(
      and(
        eq(masarStudentGoals.organizationId, params.organizationId),
        eq(masarStudentGoals.studentUserId, row.attempt.studentUserId),
        eq(masarStudentGoals.sourceAttemptId, row.attempt.id)
      )
    )
    .limit(1);

  const now = new Date();
  let nextChosenTargetScore = existing?.chosenTargetScore ?? currentDto.chosenTargetScore;
  let nextStudentNote = existing?.studentCommitmentNoteAr ?? null;
  let nextStudentCommittedAt = existing?.studentCommittedAt ?? null;
  let nextParentNote = existing?.parentCommitmentNoteAr ?? null;
  let nextParentCommittedBy = existing?.parentCommittedByUserId ?? null;
  let nextParentCommittedAt = existing?.parentCommittedAt ?? null;
  let nextTeacherNote = existing?.teacherGuidanceNoteAr ?? null;
  let nextTeacherUpdatedBy = existing?.teacherUpdatedByUserId ?? null;

  const updatedFields: string[] = [];

  // Strict Role-Scoped Field Enforcement
  if (authorizedAs === 'student') {
    if (
      params.parentCommitmentNoteAr !== undefined ||
      params.confirmParentCommitment !== undefined ||
      params.teacherGuidanceNoteAr !== undefined
    ) {
      throw new Error('FORBIDDEN:لا يمكن للطالب تعديل توقيع ولي الأمر أو ملاحظة المعلم.');
    }

    if (typeof params.chosenTargetScore === 'number') {
      const minTarget = Math.min(MASAR_SCALE_MAX, currentDto.baselineScore + 1);
      nextChosenTargetScore = Math.max(
        minTarget,
        Math.min(MASAR_SCALE_MAX, Math.round(params.chosenTargetScore))
      );
      updatedFields.push('chosenTargetScore');
    }
    if (params.studentCommitmentNoteAr !== undefined) {
      const cleaned = params.studentCommitmentNoteAr?.trim() ?? '';
      nextStudentNote = cleaned.length > 0 ? cleaned.slice(0, 400) : null;
      updatedFields.push('studentCommitmentNoteAr');
    }
    if (params.confirmStudentCommitment === true) {
      nextStudentCommittedAt = now;
      updatedFields.push('studentCommittedAt');
    }
  } else if (authorizedAs === 'parent') {
    if (
      params.chosenTargetScore !== undefined ||
      params.studentCommitmentNoteAr !== undefined ||
      params.confirmStudentCommitment !== undefined ||
      params.teacherGuidanceNoteAr !== undefined
    ) {
      throw new Error('FORBIDDEN:يملك ولي الأمر صلاحية توقيع تعهّد الدعم المنزلي وملاحظته فقط.');
    }

    if (params.parentCommitmentNoteAr !== undefined) {
      const cleaned = params.parentCommitmentNoteAr?.trim() ?? '';
      nextParentNote = cleaned.length > 0 ? cleaned.slice(0, 400) : null;
      updatedFields.push('parentCommitmentNoteAr');
    }
    if (params.confirmParentCommitment === true) {
      nextParentCommittedBy = params.actorUserId;
      nextParentCommittedAt = now;
      updatedFields.push('parentCommittedAt');
    }
  } else if (authorizedAs === 'staff') {
    if (
      params.studentCommitmentNoteAr !== undefined ||
      params.confirmStudentCommitment !== undefined ||
      params.parentCommitmentNoteAr !== undefined ||
      params.confirmParentCommitment !== undefined
    ) {
      throw new Error(
        'FORBIDDEN:توقيع تعهّد الطالب وولي الأمر خاص بحساباتهما الشخصية؛ يمكنك إضافة توجيه المعلم أو تعديل الهدف المعتمد.'
      );
    }

    if (typeof params.chosenTargetScore === 'number') {
      const minTarget = Math.max(MASAR_SCALE_MIN, Math.min(MASAR_SCALE_MAX, currentDto.baselineScore + 1));
      nextChosenTargetScore = Math.max(
        minTarget,
        Math.min(MASAR_SCALE_MAX, Math.round(params.chosenTargetScore))
      );
      updatedFields.push('chosenTargetScore');
    }
    if (params.teacherGuidanceNoteAr !== undefined) {
      const cleaned = params.teacherGuidanceNoteAr?.trim() ?? '';
      nextTeacherNote = cleaned.length > 0 ? cleaned.slice(0, 450) : null;
      nextTeacherUpdatedBy = params.actorUserId;
      updatedFields.push('teacherGuidanceNoteAr');
    }
  }

  if (updatedFields.length === 0) {
    return currentDto;
  }

  await db
    .insert(masarStudentGoals)
    .values({
      organizationId: params.organizationId,
      studentUserId: row.attempt.studentUserId,
      sourceAttemptId: row.attempt.id,
      windowId: row.attempt.windowId,
      academicYear: currentDto.academicYear,
      baselineScore: currentDto.baselineScore,
      projectedTargetScore: currentDto.projectedTargetScore,
      ambitiousTargetScore: currentDto.ambitiousTargetScore,
      chosenTargetScore: nextChosenTargetScore,
      targetTerm: currentDto.targetTerm,
      focusSkillsJson: currentDto.focusSkills,
      studentCommitmentNoteAr: nextStudentNote,
      studentCommittedAt: nextStudentCommittedAt,
      parentCommitmentNoteAr: nextParentNote,
      parentCommittedByUserId: nextParentCommittedBy,
      parentCommittedAt: nextParentCommittedAt,
      teacherGuidanceNoteAr: nextTeacherNote,
      teacherUpdatedByUserId: nextTeacherUpdatedBy,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        masarStudentGoals.organizationId,
        masarStudentGoals.studentUserId,
        masarStudentGoals.sourceAttemptId,
      ],
      set: {
        chosenTargetScore: nextChosenTargetScore,
        focusSkillsJson: currentDto.focusSkills,
        studentCommitmentNoteAr: nextStudentNote,
        studentCommittedAt: nextStudentCommittedAt,
        parentCommitmentNoteAr: nextParentNote,
        parentCommittedByUserId: nextParentCommittedBy,
        parentCommittedAt: nextParentCommittedAt,
        teacherGuidanceNoteAr: nextTeacherNote,
        teacherUpdatedByUserId: nextTeacherUpdatedBy,
        updatedAt: now,
      },
    });

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.student_goal_updated',
    resourceType: 'masar_student_goal',
    resourceId: String(row.attempt.id),
    metadataJson: {
      studentUserId: row.attempt.studentUserId,
      authorizedAs,
      updatedFields,
      chosenTargetScore: nextChosenTargetScore,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return buildGoalDtoFromAttempt({
    organizationId: params.organizationId,
    row,
  });
}

// Re-export helper for external RBAC check if needed
export { isStaffRole };
