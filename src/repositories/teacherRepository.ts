import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  auditLogs,
  classrooms,
  enrollments,
  organizationMembers,
  questions,
  remediationPlans,
  skills,
  studentResponses,
  studentSkillMastery,
  students,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import type { MasteryStatus } from '../shared/mastery.ts';
import type { UserRole } from '../shared/rbac.ts';
import {
  canAccessClassroomAnalytics,
  classifyStudentAttentionLevel,
  computeClassroomSkillSummaries,
  type AssignmentStatus,
  type RemediationStatus,
  type SubmissionStatus,
} from '../shared/teacherAnalytics.ts';
import {
  assertValidPlanStatusClosure,
  assertValidPlanType,
  assertWritableRemediationStatus,
  LEGACY_OPEN_REMEDIATION_STATUSES,
  parseValidatedScore,
  type RemediationClosureType,
  type RemediationPlanType,
} from '../shared/remediationValidation.ts';
import { resolvePrimaryPrerequisiteSkillId } from './studentIdentity.ts';
import type {
  AssignmentDetailDto,
  AssignmentSubmissionRowDto,
  AssignmentSummaryDto,
  TeacherClassroomOptionDto,
  TeacherDashboardDto,
  TeacherErrorPatternStatDto,
  TeacherRemediationPlanDto,
  TeacherStudentDetailDto,
  TeacherStudentProgressRowDto,
} from '../shared/types.ts';

async function findTeacherRowForUser(
  organizationId: number,
  userId: number
): Promise<{ id: number } | null> {
  const [row] = await withDbRetry(() =>
    db
      .select({ id: teachers.id })
      .from(teachers)
      .where(and(eq(teachers.organizationId, organizationId), eq(teachers.userId, userId)))
      .limit(1)
  );
  return row ?? null;
}

/**
 * Ensures a valid `teachers.id` exists when an admin/super-admin creates an assignment
 * on a classroom that does not yet have an assigned teacher.
 */
async function resolveAssignmentTeacherId(params: {
  organizationId: number;
  actorUserId: number;
  classroomTeacherId: number | null;
}): Promise<number> {
  if (params.classroomTeacherId) {
    return params.classroomTeacherId;
  }

  const existing = await findTeacherRowForUser(params.organizationId, params.actorUserId);
  if (existing) return existing.id;

  let [member] = await db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, params.organizationId),
        eq(organizationMembers.userId, params.actorUserId)
      )
    )
    .limit(1);

  if (!member) {
    await db
      .insert(organizationMembers)
      .values({
        organizationId: params.organizationId,
        userId: params.actorUserId,
        role: 'organization_admin',
        status: 'active',
      })
      .onConflictDoNothing();

    [member] = await db
      .select({ id: organizationMembers.id })
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, params.organizationId),
          eq(organizationMembers.userId, params.actorUserId)
        )
      )
      .limit(1);
  }

  if (!member) {
    throw new Error('تعذّر تجهيز ملف المعلم لربط الواجب داخل المؤسسة.');
  }

  await db
    .insert(teachers)
    .values({
      organizationId: params.organizationId,
      userId: params.actorUserId,
      memberId: member.id,
      specialization: 'اللغة العربية',
      employeeCode: `TCH-${params.organizationId}-${params.actorUserId}`,
    })
    .onConflictDoNothing();

  const created = await findTeacherRowForUser(params.organizationId, params.actorUserId);
  if (!created) {
    throw new Error('تعذّر إنشاء سجل المعلم للواجب.');
  }
  return created.id;
}

async function getAuthorizedClassrooms(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<{
  scopeMode: 'teacher_own' | 'organization_wide';
  actorTeacherId: number | null;
  classroomsList: Array<{
    id: number;
    name: string;
    gradeLevel: number;
    academicYear: string;
    teacherId: number | null;
    teacherName: string | null;
  }>;
}> {
  const isOrgWide =
    params.actorRole === 'platform_super_admin' ||
    params.actorRole === 'organization_admin' ||
    params.actorRole === 'academic_supervisor';

  const teacherRow = await findTeacherRowForUser(params.organizationId, params.actorUserId);
  const actorTeacherId = teacherRow?.id ?? null;

  if (!isOrgWide && actorTeacherId === null) {
    return {
      scopeMode: 'teacher_own',
      actorTeacherId: null,
      classroomsList: [],
    };
  }

  const whereClause = isOrgWide
    ? eq(classrooms.organizationId, params.organizationId)
    : and(
        eq(classrooms.organizationId, params.organizationId),
        eq(classrooms.teacherId, actorTeacherId!)
      );

  const rows = await withDbRetry(() =>
    db
      .select({
        id: classrooms.id,
        name: classrooms.name,
        gradeLevel: classrooms.gradeLevel,
        academicYear: classrooms.academicYear,
        teacherId: classrooms.teacherId,
        teacherName: users.fullName,
      })
      .from(classrooms)
      .leftJoin(teachers, eq(classrooms.teacherId, teachers.id))
      .leftJoin(users, eq(teachers.userId, users.id))
      .where(whereClause)
      .orderBy(asc(classrooms.gradeLevel), asc(classrooms.name))
  );

  return {
    scopeMode: isOrgWide ? 'organization_wide' : 'teacher_own',
    actorTeacherId,
    classroomsList: rows,
  };
}

export async function getTeacherDashboard(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  classroomId?: number | null;
}): Promise<TeacherDashboardDto> {
  const { organizationId, actorUserId, actorRole, classroomId } = params;

  try {
    const scope = await getAuthorizedClassrooms({
      organizationId,
      actorUserId,
      actorRole,
    });

    const authorizedIds = scope.classroomsList.map((c) => c.id);

    if (classroomId && !authorizedIds.includes(classroomId)) {
      throw new Error('الفصل المطلوب غير موجود أو لا يقع ضمن الفصول المصرح لك بها.');
    }

    const activeClassroomIds = classroomId ? [classroomId] : authorizedIds;

    // Fetch counts for all authorized classrooms
    const [allEnrollCounts, allActiveAssignCounts] =
      authorizedIds.length > 0
        ? await withDbRetry(() =>
            Promise.all([
              db
                .select({
                  classroomId: enrollments.classroomId,
                  count: sql<number>`count(*)::int`,
                })
                .from(enrollments)
                .where(
                  and(
                    eq(enrollments.organizationId, organizationId),
                    eq(enrollments.status, 'active'),
                    inArray(enrollments.classroomId, authorizedIds)
                  )
                )
                .groupBy(enrollments.classroomId),

              db
                .select({
                  classroomId: assignments.classroomId,
                  count: sql<number>`count(*)::int`,
                })
                .from(assignments)
                .where(
                  and(
                    eq(assignments.organizationId, organizationId),
                    eq(assignments.status, 'active'),
                    inArray(assignments.classroomId, authorizedIds)
                  )
                )
                .groupBy(assignments.classroomId),
            ])
          )
        : [[], []];

    const enrollCountMap = new Map(allEnrollCounts.map((e) => [e.classroomId, e.count]));
    const activeAssignCountMap = new Map(
      allActiveAssignCounts.map((a) => [a.classroomId, a.count])
    );

    const classroomOptions: TeacherClassroomOptionDto[] = scope.classroomsList.map((c) => ({
      id: c.id,
      name: c.name,
      gradeLevel: c.gradeLevel,
      academicYear: c.academicYear,
      teacherId: c.teacherId,
      teacherName: c.teacherName ?? null,
      studentCount: enrollCountMap.get(c.id) ?? 0,
      activeAssignmentsCount: activeAssignCountMap.get(c.id) ?? 0,
    }));

    if (activeClassroomIds.length === 0) {
      return {
        organizationId,
        scopeMode: scope.scopeMode,
        selectedClassroomId: classroomId ?? null,
        classrooms: classroomOptions,
        summary: {
          classroomsCount: classroomOptions.length,
          studentsCount: 0,
          studentsNeedingIntervention: 0,
          averageMasteryScore: 0,
          verifiedSkillsTotal: 0,
          activeAssignmentsCount: 0,
          assignmentCompletionRate: 0,
          activeRemediationPlansCount: 0,
        },
        students: [],
        skillGaps: [],
        errorPatterns: [],
      };
    }

    // Load enrolled students inside activeClassroomIds
    const enrolledRows = await withDbRetry(() =>
      db
        .select({
          studentId: students.id,
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          gradeLevel: students.gradeLevel,
          classroomId: classrooms.id,
          classroomName: classrooms.name,
        })
        .from(enrollments)
        .innerJoin(students, eq(enrollments.studentId, students.id))
        .innerJoin(users, eq(students.userId, users.id))
        .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
        .where(
          and(
            eq(enrollments.organizationId, organizationId),
            eq(enrollments.status, 'active'),
            inArray(enrollments.classroomId, activeClassroomIds)
          )
        )
        .orderBy(asc(classrooms.name), asc(users.fullName))
    );

    // Deduplicate students if enrolled in multiple selected classrooms (keep primary row)
    const uniqueStudentIds = Array.from(new Set(enrolledRows.map((r) => r.studentId)));

    const [masteryRows, errorRows, activeRemRows, classroomAssignments] =
      uniqueStudentIds.length > 0
        ? await withDbRetry(() =>
            Promise.all([
              db
                .select({
                  studentId: studentSkillMastery.studentId,
                  skillId: skills.id,
                  skillCode: skills.skillCode,
                  skillTitle: skills.title,
                  subjectCode: subjects.code,
                  subjectNameAr: subjects.nameAr,
                  masteryScore: studentSkillMastery.masteryScore,
                  attemptsCount: studentSkillMastery.attemptsCount,
                  correctCount: studentSkillMastery.correctCount,
                  verificationStatus: studentSkillMastery.verificationStatus,
                  lastPracticeAt: studentSkillMastery.lastPracticeAt,
                })
                .from(studentSkillMastery)
                .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
                .innerJoin(subjects, eq(skills.subjectId, subjects.id))
                .where(
                  and(
                    eq(studentSkillMastery.organizationId, organizationId),
                    inArray(studentSkillMastery.studentId, uniqueStudentIds)
                  )
                ),

              db
                .select({
                  studentId: studentResponses.studentId,
                  skillId: studentResponses.skillId,
                  errorType: studentResponses.errorType,
                })
                .from(studentResponses)
                .where(
                  and(
                    eq(studentResponses.organizationId, organizationId),
                    eq(studentResponses.isCorrect, false),
                    inArray(studentResponses.studentId, uniqueStudentIds)
                  )
                ),

              db
                .select({
                  id: remediationPlans.id,
                  studentId: remediationPlans.studentId,
                })
                .from(remediationPlans)
                .where(
                  and(
                    eq(remediationPlans.organizationId, organizationId),
                    inArray(remediationPlans.studentId, uniqueStudentIds),
                    inArray(remediationPlans.status, [...LEGACY_OPEN_REMEDIATION_STATUSES])
                  )
                ),

              db
                .select({
                  id: assignments.id,
                  status: assignments.status,
                  dueAt: assignments.dueAt,
                })
                .from(assignments)
                .where(
                  and(
                    eq(assignments.organizationId, organizationId),
                    inArray(assignments.classroomId, activeClassroomIds)
                  )
                ),
            ])
          )
        : [[], [], [], []];

    const assignmentIds = classroomAssignments.map((a) => a.id);
    const submissionRows =
      assignmentIds.length > 0 && uniqueStudentIds.length > 0
        ? await withDbRetry(() =>
            db
              .select({
                assignmentId: assignmentSubmissions.assignmentId,
                studentId: assignmentSubmissions.studentId,
                status: assignmentSubmissions.status,
              })
              .from(assignmentSubmissions)
              .where(
                and(
                  eq(assignmentSubmissions.organizationId, organizationId),
                  inArray(assignmentSubmissions.assignmentId, assignmentIds),
                  inArray(assignmentSubmissions.studentId, uniqueStudentIds)
                )
              )
          )
        : [];

    const now = Date.now();
    const assignmentMetaMap = new Map(classroomAssignments.map((a) => [a.id, a]));

    // Group metrics by student
    const masteryByStudent = new Map<number, typeof masteryRows>();
    for (const m of masteryRows) {
      const list = masteryByStudent.get(m.studentId) ?? [];
      list.push(m);
      masteryByStudent.set(m.studentId, list);
    }

    const errorsByStudent = new Map<number, Map<string, number>>();
    const globalErrorMap = new Map<string, { occurrences: number; students: Set<number> }>();
    for (const e of errorRows) {
      if (!e.errorType) continue;
      let sMap = errorsByStudent.get(e.studentId);
      if (!sMap) {
        sMap = new Map<string, number>();
        errorsByStudent.set(e.studentId, sMap);
      }
      sMap.set(e.errorType, (sMap.get(e.errorType) ?? 0) + 1);

      let gEntry = globalErrorMap.get(e.errorType);
      if (!gEntry) {
        gEntry = { occurrences: 0, students: new Set<number>() };
        globalErrorMap.set(e.errorType, gEntry);
      }
      gEntry.occurrences += 1;
      gEntry.students.add(e.studentId);
    }

    const remCountByStudent = new Map<number, number>();
    for (const r of activeRemRows) {
      remCountByStudent.set(r.studentId, (remCountByStudent.get(r.studentId) ?? 0) + 1);
    }

    const overdueByStudent = new Map<number, number>();
    let totalSubs = 0;
    let completedSubs = 0;
    for (const sub of submissionRows) {
      totalSubs += 1;
      if (sub.status === 'submitted' || sub.status === 'reviewed') {
        completedSubs += 1;
      } else {
        const aMeta = assignmentMetaMap.get(sub.assignmentId);
        if (aMeta && aMeta.status === 'active' && aMeta.dueAt && aMeta.dueAt.getTime() < now) {
          overdueByStudent.set(sub.studentId, (overdueByStudent.get(sub.studentId) ?? 0) + 1);
        }
      }
    }

    const seenStudents = new Set<number>();
    const studentProgressRows: TeacherStudentProgressRowDto[] = [];

    for (const row of enrolledRows) {
      if (seenStudents.has(row.studentId)) continue;
      seenStudents.add(row.studentId);

      const sMasteries = masteryByStudent.get(row.studentId) ?? [];
      const practiced = sMasteries.filter((m) => m.attemptsCount > 0);
      const verifiedSkillsCount = sMasteries.filter(
        (m) => m.verificationStatus === 'verified'
      ).length;
      const candidateSkillsCount = sMasteries.filter(
        (m) => m.verificationStatus === 'candidate'
      ).length;
      const foundationNeededCount = sMasteries.filter(
        (m) => m.verificationStatus === 'foundation_needed'
      ).length;

      const totalAttempts = sMasteries.reduce((sum, m) => sum + m.attemptsCount, 0);
      const totalCorrect = sMasteries.reduce((sum, m) => sum + m.correctCount, 0);
      const overallAccuracy =
        totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;
      const averageMasteryScore =
        practiced.length > 0
          ? Math.round(
              practiced.reduce((sum, m) => sum + Number(m.masteryScore), 0) / practiced.length
            )
          : 0;

      let lastPracticeAt: string | null = null;
      for (const m of sMasteries) {
        if (m.lastPracticeAt) {
          const iso = m.lastPracticeAt.toISOString();
          if (!lastPracticeAt || iso > lastPracticeAt) lastPracticeAt = iso;
        }
      }

      let dominantErrorType: string | null = null;
      let maxErr = 0;
      const sErrMap = errorsByStudent.get(row.studentId);
      if (sErrMap) {
        for (const [eType, cnt] of sErrMap.entries()) {
          if (cnt > maxErr) {
            maxErr = cnt;
            dominantErrorType = eType;
          }
        }
      }

      const activeRemediationCount = remCountByStudent.get(row.studentId) ?? 0;
      const overdueAssignmentsCount = overdueByStudent.get(row.studentId) ?? 0;

      const attentionLevel = classifyStudentAttentionLevel({
        attemptsCount: totalAttempts,
        averageMasteryScore,
        foundationNeededCount,
        activeRemediationCount,
        overdueAssignmentsCount,
      });

      studentProgressRows.push({
        studentId: row.studentId,
        userId: row.userId,
        fullName: row.fullName,
        email: row.email,
        gradeLevel: row.gradeLevel,
        classroomId: row.classroomId,
        classroomName: row.classroomName,
        verifiedSkillsCount,
        candidateSkillsCount,
        foundationNeededCount,
        averageMasteryScore,
        totalAttempts,
        overallAccuracy,
        activeRemediationCount,
        overdueAssignmentsCount,
        lastPracticeAt,
        dominantErrorType,
        attentionLevel,
      });
    }

    // Prioritize students needing intervention at the top of the teacher's radar
    const attentionPriority: Record<TeacherStudentProgressRowDto['attentionLevel'], number> = {
      needs_intervention: 0,
      watch: 1,
      on_track: 2,
      not_started: 3,
    };
    studentProgressRows.sort((a, b) => {
      const pDiff = attentionPriority[a.attentionLevel] - attentionPriority[b.attentionLevel];
      if (pDiff !== 0) return pDiff;
      return a.fullName.localeCompare(b.fullName, 'ar');
    });

    const skillGaps = computeClassroomSkillSummaries({
      records: masteryRows.map((m) => ({
        studentId: m.studentId,
        skillId: m.skillId,
        skillCode: m.skillCode,
        skillTitle: m.skillTitle,
        subjectCode: m.subjectCode,
        subjectNameAr: m.subjectNameAr,
        masteryScore: Math.round(Number(m.masteryScore)),
        verificationStatus: m.verificationStatus as MasteryStatus,
        attemptsCount: m.attemptsCount,
      })),
      errors: errorRows
        .filter((e) => Boolean(e.errorType))
        .map((e) => ({ skillId: e.skillId, errorType: e.errorType! })),
      totalEnrolledStudents: uniqueStudentIds.length,
    });

    const errorPatterns: TeacherErrorPatternStatDto[] = Array.from(globalErrorMap.entries())
      .map(([errorType, stats]) => ({
        errorType,
        occurrences: stats.occurrences,
        affectedStudentsCount: stats.students.size,
      }))
      .sort((a, b) => b.occurrences - a.occurrences);

    const studentsWithPractice = studentProgressRows.filter((s) => s.totalAttempts > 0);
    const averageMasteryScore =
      studentsWithPractice.length > 0
        ? Math.round(
            studentsWithPractice.reduce((sum, s) => sum + s.averageMasteryScore, 0) /
              studentsWithPractice.length
          )
        : 0;

    return {
      organizationId,
      scopeMode: scope.scopeMode,
      selectedClassroomId: classroomId ?? null,
      classrooms: classroomOptions,
      summary: {
        classroomsCount: activeClassroomIds.length,
        studentsCount: studentProgressRows.length,
        studentsNeedingIntervention: studentProgressRows.filter(
          (s) => s.attentionLevel === 'needs_intervention'
        ).length,
        averageMasteryScore,
        verifiedSkillsTotal: studentProgressRows.reduce(
          (sum, s) => sum + s.verifiedSkillsCount,
          0
        ),
        activeAssignmentsCount: classroomAssignments.filter((a) => a.status === 'active').length,
        assignmentCompletionRate: totalSubs > 0 ? Math.round((completedSubs / totalSubs) * 100) : 0,
        activeRemediationPlansCount: activeRemRows.length,
      },
      students: studentProgressRows,
      skillGaps,
      errorPatterns,
    };
  } catch (error) {
    console.error('Failed to build teacher dashboard:', error);
    if (error instanceof Error && error.message.includes('الفصل المطلوب')) {
      throw error;
    }
    throw new Error('تعذّر تحميل لوحة متابعة المعلم والفصول.', { cause: error });
  }
}

export async function getTeacherStudentDetail(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  classroomId: number;
  studentId: number;
}): Promise<TeacherStudentDetailDto> {
  const { organizationId, actorUserId, actorRole, classroomId, studentId } = params;

  const [classroom] = await withDbRetry(() =>
    db
      .select()
      .from(classrooms)
      .where(and(eq(classrooms.id, classroomId), eq(classrooms.organizationId, organizationId)))
      .limit(1)
  );

  if (!classroom) {
    throw new Error('الفصل غير موجود ضمن نطاق هذه المؤسسة.');
  }

  const teacherRow = await findTeacherRowForUser(organizationId, actorUserId);
  if (
    !canAccessClassroomAnalytics({
      role: actorRole,
      actorTeacherId: teacherRow?.id ?? null,
      classroomTeacherId: classroom.teacherId,
    })
  ) {
    throw new Error('غير مصرح لك بعرض بيانات طلاب هذا الفصل.');
  }

  const [enrolledStudent] = await withDbRetry(() =>
    db
      .select({
        studentId: students.id,
        fullName: users.fullName,
        email: users.email,
        gradeLevel: students.gradeLevel,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(enrollments.organizationId, organizationId),
          eq(enrollments.classroomId, classroomId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.status, 'active')
        )
      )
      .limit(1)
  );

  if (!enrolledStudent) {
    throw new Error('الطالب غير مسجل في هذا الفصل.');
  }

  const [masteryRows, remRows, studentAssignRows, recentRespRows, allSkillsRows] =
    await withDbRetry(() =>
      Promise.all([
        db
          .select({
            skillId: skills.id,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
            subjectNameAr: subjects.nameAr,
            masteryScore: studentSkillMastery.masteryScore,
            confidenceLevel: studentSkillMastery.confidenceLevel,
            attemptsCount: studentSkillMastery.attemptsCount,
            correctCount: studentSkillMastery.correctCount,
            verificationStatus: studentSkillMastery.verificationStatus,
            verifiedAt: studentSkillMastery.verifiedAt,
            lastPracticeAt: studentSkillMastery.lastPracticeAt,
          })
          .from(studentSkillMastery)
          .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
          .innerJoin(subjects, eq(skills.subjectId, subjects.id))
          .where(
            and(
              eq(studentSkillMastery.organizationId, organizationId),
              eq(studentSkillMastery.studentId, studentId)
            )
          )
          .orderBy(desc(studentSkillMastery.updatedAt)),

        db
          .select({
            plan: remediationPlans,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
            assignedByName: users.fullName,
          })
          .from(remediationPlans)
          .innerJoin(skills, eq(remediationPlans.skillId, skills.id))
          .leftJoin(users, eq(remediationPlans.assignedByUserId, users.id))
          .where(
            and(
              eq(remediationPlans.organizationId, organizationId),
              eq(remediationPlans.studentId, studentId)
            )
          )
          .orderBy(desc(remediationPlans.createdAt)),

        db
          .select({
            assignmentId: assignments.id,
            title: assignments.title,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
            targetMasteryScore: assignments.targetMasteryScore,
            dueAt: assignments.dueAt,
            assignmentStatus: assignments.status,
            submissionStatus: assignmentSubmissions.status,
            achievedScore: assignmentSubmissions.achievedScore,
            submittedAt: assignmentSubmissions.submittedAt,
          })
          .from(assignmentSubmissions)
          .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
          .innerJoin(skills, eq(assignments.skillId, skills.id))
          .where(
            and(
              eq(assignmentSubmissions.organizationId, organizationId),
              eq(assignmentSubmissions.studentId, studentId),
              eq(assignments.classroomId, classroomId)
            )
          )
          .orderBy(desc(assignments.createdAt)),

        db
          .select({
            id: studentResponses.id,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
            questionText: questions.questionText,
            isCorrect: studentResponses.isCorrect,
            scoreAwarded: studentResponses.scoreAwarded,
            errorType: studentResponses.errorType,
            hintsUsedCount: studentResponses.hintsUsedCount,
            createdAt: studentResponses.createdAt,
          })
          .from(studentResponses)
          .innerJoin(skills, eq(studentResponses.skillId, skills.id))
          .innerJoin(questions, eq(studentResponses.questionId, questions.id))
          .where(
            and(
              eq(studentResponses.organizationId, organizationId),
              eq(studentResponses.studentId, studentId)
            )
          )
          .orderBy(desc(studentResponses.createdAt))
          .limit(12),

        db
          .select({ id: skills.id, skillCode: skills.skillCode, title: skills.title })
          .from(skills),
      ])
    );

  const skillLookup = new Map(allSkillsRows.map((s) => [s.id, s]));
  const masteryBySkill = new Map(masteryRows.map((m) => [m.skillId, Math.round(Number(m.masteryScore))]));

  const practiced = masteryRows.filter((m) => m.attemptsCount > 0);
  const totalAttempts = masteryRows.reduce((s, m) => s + m.attemptsCount, 0);
  const totalCorrect = masteryRows.reduce((s, m) => s + m.correctCount, 0);
  const averageMasteryScore =
    practiced.length > 0
      ? Math.round(practiced.reduce((s, m) => s + Number(m.masteryScore), 0) / practiced.length)
      : 0;
  const verifiedSkillsCount = masteryRows.filter((m) => m.verificationStatus === 'verified').length;
  const foundationNeededCount = masteryRows.filter(
    (m) => m.verificationStatus === 'foundation_needed'
  ).length;
  const activeRemediationCount = remRows.filter(
    (r) => r.plan.status === 'active' || r.plan.status === 'in_progress'
  ).length;
  const now = Date.now();
  const overdueAssignmentsCount = studentAssignRows.filter(
    (a) =>
      a.assignmentStatus === 'active' &&
      a.dueAt &&
      a.dueAt.getTime() < now &&
      a.submissionStatus !== 'submitted' &&
      a.submissionStatus !== 'reviewed'
  ).length;

  const attentionLevel = classifyStudentAttentionLevel({
    attemptsCount: totalAttempts,
    averageMasteryScore,
    foundationNeededCount,
    activeRemediationCount,
    overdueAssignmentsCount,
  });

  return {
    student: {
      studentId: enrolledStudent.studentId,
      fullName: enrolledStudent.fullName,
      email: enrolledStudent.email,
      gradeLevel: enrolledStudent.gradeLevel,
      classroomId: classroom.id,
      classroomName: classroom.name,
      attentionLevel,
      averageMasteryScore,
      verifiedSkillsCount,
      totalAttempts,
      overallAccuracy: totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
    },
    masteryRecords: masteryRows.map((m) => ({
      skillId: m.skillId,
      skillCode: m.skillCode,
      skillTitle: m.skillTitle,
      subjectNameAr: m.subjectNameAr,
      masteryScore: Math.round(Number(m.masteryScore)),
      confidenceLevel: Math.round(Number(m.confidenceLevel)),
      attemptsCount: m.attemptsCount,
      correctCount: m.correctCount,
      verificationStatus: m.verificationStatus as MasteryStatus,
      verifiedAt: m.verifiedAt ? m.verifiedAt.toISOString() : null,
      lastPracticeAt: m.lastPracticeAt ? m.lastPracticeAt.toISOString() : null,
    })),
    remediationPlans: remRows.map(({ plan, skillCode, skillTitle, assignedByName }) => {
      const preSkill = plan.prerequisiteSkillId ? skillLookup.get(plan.prerequisiteSkillId) : null;
      return {
        id: plan.id,
        organizationId: plan.organizationId,
        studentId: plan.studentId,
        studentName: enrolledStudent.fullName,
        classroomId: classroom.id,
        classroomName: classroom.name,
        skillId: plan.skillId,
        skillCode,
        skillTitle,
        planType: (plan.planType as RemediationPlanType) ?? 'remediation',
        prerequisiteSkillId: plan.prerequisiteSkillId,
        prerequisiteSkillCode: preSkill?.skillCode ?? null,
        prerequisiteSkillTitle: preSkill?.title ?? null,
        triggerErrorType: plan.triggerErrorType,
        assignedByName: assignedByName ?? 'التشخيص الآلي',
        status: plan.status as RemediationStatus,
        interventionNotes: plan.interventionNotes,
        preScore: plan.preScore !== null ? Math.round(Number(plan.preScore)) : null,
        preScoreSource: plan.preScoreSource ?? null,
        preScoreLockedAt: plan.preScoreLockedAt ? plan.preScoreLockedAt.toISOString() : null,
        postScore: plan.postScore !== null ? Math.round(Number(plan.postScore)) : null,
        verificationScore:
          plan.verificationScore !== null ? Math.round(Number(plan.verificationScore)) : null,
        verifiedAt: plan.verifiedAt ? plan.verifiedAt.toISOString() : null,
        closureType: (plan.closureType as RemediationClosureType | null) ?? null,
        closureReason: plan.closureReason ?? null,
        interventionBatchId: plan.interventionBatchId ?? null,
        currentMasteryScore: masteryBySkill.get(plan.skillId) ?? 0,
        createdAt: plan.createdAt.toISOString(),
        completedAt: plan.completedAt ? plan.completedAt.toISOString() : null,
      };
    }),
    assignments: studentAssignRows.map((a) => ({
      assignmentId: a.assignmentId,
      title: a.title,
      skillCode: a.skillCode,
      skillTitle: a.skillTitle,
      targetMasteryScore: a.targetMasteryScore,
      dueAt: a.dueAt ? a.dueAt.toISOString() : null,
      submissionStatus: a.submissionStatus as SubmissionStatus,
      achievedScore: a.achievedScore ? Math.round(Number(a.achievedScore)) : null,
      submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
    })),
    recentResponses: recentRespRows.map((r) => ({
      id: r.id,
      skillCode: r.skillCode,
      skillTitle: r.skillTitle,
      questionText: r.questionText,
      isCorrect: r.isCorrect,
      scoreAwarded: Math.round(Number(r.scoreAwarded)),
      errorType: r.errorType,
      hintsUsedCount: r.hintsUsedCount,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function listAssignmentsForOrg(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  classroomId?: number;
  status?: string;
}): Promise<AssignmentSummaryDto[]> {
  const { organizationId, actorUserId, actorRole, classroomId, status } = params;
  const scope = await getAuthorizedClassrooms({ organizationId, actorUserId, actorRole });
  const authorizedIds = scope.classroomsList.map((c) => c.id);

  if (authorizedIds.length === 0) return [];
  if (classroomId && !authorizedIds.includes(classroomId)) {
    throw new Error('غير مصرح لك بعرض واجبات هذا الفصل.');
  }

  const targetClassroomIds = classroomId ? [classroomId] : authorizedIds;

  const conditions = [
    eq(assignments.organizationId, organizationId),
    inArray(assignments.classroomId, targetClassroomIds),
  ];
  if (status && status !== 'all') {
    conditions.push(eq(assignments.status, status));
  }

  const rows = await withDbRetry(() =>
    db
      .select({
        assignment: assignments,
        classroomName: classrooms.name,
        gradeLevel: classrooms.gradeLevel,
        teacherName: users.fullName,
        skillCode: skills.skillCode,
        skillTitle: skills.title,
        subjectNameAr: subjects.nameAr,
      })
      .from(assignments)
      .innerJoin(classrooms, eq(assignments.classroomId, classrooms.id))
      .innerJoin(teachers, eq(assignments.teacherId, teachers.id))
      .innerJoin(users, eq(teachers.userId, users.id))
      .innerJoin(skills, eq(assignments.skillId, skills.id))
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .where(and(...conditions))
      .orderBy(desc(assignments.createdAt))
  );

  if (rows.length === 0) return [];

  const aIds = rows.map((r) => r.assignment.id);
  const subRows = await withDbRetry(() =>
    db
      .select({
        assignmentId: assignmentSubmissions.assignmentId,
        status: assignmentSubmissions.status,
        achievedScore: assignmentSubmissions.achievedScore,
      })
      .from(assignmentSubmissions)
      .where(
        and(
          eq(assignmentSubmissions.organizationId, organizationId),
          inArray(assignmentSubmissions.assignmentId, aIds)
        )
      )
  );

  const subsByAssignment = new Map<number, typeof subRows>();
  for (const s of subRows) {
    const list = subsByAssignment.get(s.assignmentId) ?? [];
    list.push(s);
    subsByAssignment.set(s.assignmentId, list);
  }

  return rows.map((r) => {
    const subs = subsByAssignment.get(r.assignment.id) ?? [];
    const notStarted = subs.filter((s) => s.status === 'not_started').length;
    const inProgress = subs.filter((s) => s.status === 'in_progress').length;
    const submitted = subs.filter((s) => s.status === 'submitted').length;
    const reviewed = subs.filter((s) => s.status === 'reviewed').length;
    const scored = subs.filter((s) => s.achievedScore !== null);
    const avgScore =
      scored.length > 0
        ? Math.round(scored.reduce((acc, s) => acc + Number(s.achievedScore), 0) / scored.length)
        : 0;
    const completionRate =
      subs.length > 0 ? Math.round(((submitted + reviewed) / subs.length) * 100) : 0;

    return {
      id: r.assignment.id,
      organizationId: r.assignment.organizationId,
      classroomId: r.assignment.classroomId,
      classroomName: r.classroomName,
      gradeLevel: r.gradeLevel,
      teacherId: r.assignment.teacherId,
      teacherName: r.teacherName,
      skillId: r.assignment.skillId,
      skillCode: r.skillCode,
      skillTitle: r.skillTitle,
      subjectNameAr: r.subjectNameAr,
      title: r.assignment.title,
      instructions: r.assignment.instructions,
      targetMasteryScore: r.assignment.targetMasteryScore,
      dueAt: r.assignment.dueAt ? r.assignment.dueAt.toISOString() : null,
      status: r.assignment.status as AssignmentStatus,
      createdAt: r.assignment.createdAt.toISOString(),
      counts: {
        totalStudents: subs.length,
        notStarted,
        inProgress,
        submitted,
        reviewed,
        completionRate,
        averageScore: avgScore,
      },
    };
  });
}

export async function createSkillAssignment(params: {
  organizationId: number;
  classroomId: number;
  skillId: number;
  title: string;
  instructions?: string | null;
  targetMasteryScore: number;
  dueAt?: Date | null;
  status: AssignmentStatus;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<AssignmentSummaryDto> {
  const { organizationId, classroomId, skillId, actorUserId, actorRole } = params;

  const [classroom] = await db
    .select()
    .from(classrooms)
    .where(and(eq(classrooms.id, classroomId), eq(classrooms.organizationId, organizationId)))
    .limit(1);

  if (!classroom) {
    throw new Error('الفصل المحدد غير موجود ضمن هذه المؤسسة.');
  }

  const actorTeacher = await findTeacherRowForUser(organizationId, actorUserId);
  if (
    !canAccessClassroomAnalytics({
      role: actorRole,
      actorTeacherId: actorTeacher?.id ?? null,
      classroomTeacherId: classroom.teacherId,
    })
  ) {
    throw new Error('غير مصرح لك بإنشاء واجبات لهذا الفصل.');
  }

  const [skillRow] = await db
    .select({
      skill: skills,
      subjectNameAr: subjects.nameAr,
    })
    .from(skills)
    .innerJoin(subjects, eq(skills.subjectId, subjects.id))
    .where(and(eq(skills.id, skillId), eq(skills.publishStatus, 'published')))
    .limit(1);

  if (!skillRow) {
    throw new Error('المهارة المختارة غير منشورة أو غير موجودة.');
  }

  const resolvedTeacherId = await resolveAssignmentTeacherId({
    organizationId,
    actorUserId,
    classroomTeacherId: classroom.teacherId,
  });

  const [teacherUser] = await db
    .select({ fullName: users.fullName })
    .from(teachers)
    .innerJoin(users, eq(teachers.userId, users.id))
    .where(eq(teachers.id, resolvedTeacherId))
    .limit(1);

  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(assignments)
      .values({
        organizationId,
        classroomId,
        teacherId: resolvedTeacherId,
        skillId,
        title: params.title.trim(),
        instructions: params.instructions?.trim() || null,
        targetMasteryScore: params.targetMasteryScore,
        dueAt: params.dueAt ?? null,
        status: params.status,
      })
      .returning();

    const enrolled = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.organizationId, organizationId),
          eq(enrollments.classroomId, classroomId),
          eq(enrollments.status, 'active')
        )
      );

    if (enrolled.length > 0) {
      await tx
        .insert(assignmentSubmissions)
        .values(
          enrolled.map((e) => ({
            organizationId,
            assignmentId: inserted.id,
            studentId: e.studentId,
            status: 'not_started',
          }))
        )
        .onConflictDoNothing();
    }

    await tx.insert(auditLogs).values({
      organizationId,
      actorUserId,
      actorRole,
      action: 'assignment.created',
      resourceType: 'assignment',
      resourceId: String(inserted.id),
      metadataJson: {
        classroomId,
        skillCode: skillRow.skill.skillCode,
        title: inserted.title,
        targetMasteryScore: inserted.targetMasteryScore,
        enrolledCount: enrolled.length,
      },
      ipAddress: params.ipAddress ?? null,
    });

    return { inserted, enrolledCount: enrolled.length };
  });

  return {
    id: created.inserted.id,
    organizationId,
    classroomId,
    classroomName: classroom.name,
    gradeLevel: classroom.gradeLevel,
    teacherId: resolvedTeacherId,
    teacherName: teacherUser?.fullName ?? 'المعلم',
    skillId,
    skillCode: skillRow.skill.skillCode,
    skillTitle: skillRow.skill.title,
    subjectNameAr: skillRow.subjectNameAr,
    title: created.inserted.title,
    instructions: created.inserted.instructions,
    targetMasteryScore: created.inserted.targetMasteryScore,
    dueAt: created.inserted.dueAt ? created.inserted.dueAt.toISOString() : null,
    status: created.inserted.status as AssignmentStatus,
    createdAt: created.inserted.createdAt.toISOString(),
    counts: {
      totalStudents: created.enrolledCount,
      notStarted: created.enrolledCount,
      inProgress: 0,
      submitted: 0,
      reviewed: 0,
      completionRate: 0,
      averageScore: 0,
    },
  };
}

export async function updateSkillAssignment(params: {
  organizationId: number;
  assignmentId: number;
  title?: string;
  instructions?: string | null;
  targetMasteryScore?: number;
  dueAt?: Date | null;
  status?: AssignmentStatus;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<AssignmentSummaryDto> {
  const { organizationId, assignmentId, actorUserId, actorRole } = params;

  const [existing] = await db
    .select({
      assignment: assignments,
      classroomTeacherId: classrooms.teacherId,
    })
    .from(assignments)
    .innerJoin(classrooms, eq(assignments.classroomId, classrooms.id))
    .where(and(eq(assignments.id, assignmentId), eq(assignments.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new Error('الواجب غير موجود ضمن هذه المؤسسة.');
  }

  const actorTeacher = await findTeacherRowForUser(organizationId, actorUserId);
  if (
    !canAccessClassroomAnalytics({
      role: actorRole,
      actorTeacherId: actorTeacher?.id ?? null,
      classroomTeacherId: existing.classroomTeacherId,
    })
  ) {
    throw new Error('غير مصرح لك بتعديل هذا الواجب.');
  }

  const updates: Partial<typeof assignments.$inferInsert> = {};
  if (params.title !== undefined) updates.title = params.title.trim();
  if (params.instructions !== undefined) updates.instructions = params.instructions?.trim() || null;
  if (params.targetMasteryScore !== undefined)
    updates.targetMasteryScore = params.targetMasteryScore;
  if (params.dueAt !== undefined) updates.dueAt = params.dueAt;
  if (params.status !== undefined) updates.status = params.status;

  await db
    .update(assignments)
    .set(updates)
    .where(and(eq(assignments.id, assignmentId), eq(assignments.organizationId, organizationId)));

  await db.insert(auditLogs).values({
    organizationId,
    actorUserId,
    actorRole,
    action: 'assignment.updated',
    resourceType: 'assignment',
    resourceId: String(assignmentId),
    metadataJson: { status: params.status ?? existing.assignment.status },
    ipAddress: params.ipAddress ?? null,
  });

  const all = await listAssignmentsForOrg({
    organizationId,
    actorUserId,
    actorRole,
    classroomId: existing.assignment.classroomId,
  });
  const updated = all.find((a) => a.id === assignmentId);
  if (!updated) {
    throw new Error('تعذّر إعادة تحميل بيانات الواجب بعد التحديث.');
  }
  return updated;
}

export async function getAssignmentDetailWithSubmissions(params: {
  organizationId: number;
  assignmentId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<AssignmentDetailDto> {
  const { organizationId, assignmentId, actorUserId, actorRole } = params;

  const [row] = await withDbRetry(() =>
    db
      .select({
        assignment: assignments,
        classroomTeacherId: classrooms.teacherId,
      })
      .from(assignments)
      .innerJoin(classrooms, eq(assignments.classroomId, classrooms.id))
      .where(and(eq(assignments.id, assignmentId), eq(assignments.organizationId, organizationId)))
      .limit(1)
  );

  if (!row) {
    throw new Error('الواجب غير موجود ضمن هذه المؤسسة.');
  }

  const actorTeacher = await findTeacherRowForUser(organizationId, actorUserId);
  if (
    !canAccessClassroomAnalytics({
      role: actorRole,
      actorTeacherId: actorTeacher?.id ?? null,
      classroomTeacherId: row.classroomTeacherId,
    })
  ) {
    throw new Error('غير مصرح لك بعرض تسليمات هذا الواجب.');
  }

  // Ensure any newly enrolled active students in this classroom have a submission row
  const activeEnrolled = await db
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.organizationId, organizationId),
        eq(enrollments.classroomId, row.assignment.classroomId),
        eq(enrollments.status, 'active')
      )
    );

  if (activeEnrolled.length > 0) {
    await db
      .insert(assignmentSubmissions)
      .values(
        activeEnrolled.map((e) => ({
          organizationId,
          assignmentId,
          studentId: e.studentId,
          status: 'not_started',
        }))
      )
      .onConflictDoNothing();
  }

  const [allSummaries, subRows, masteryRows] = await Promise.all([
    listAssignmentsForOrg({
      organizationId,
      actorUserId,
      actorRole,
      classroomId: row.assignment.classroomId,
    }),

    db
      .select({
        sub: assignmentSubmissions,
        studentName: users.fullName,
        studentEmail: users.email,
      })
      .from(assignmentSubmissions)
      .innerJoin(students, eq(assignmentSubmissions.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(assignmentSubmissions.organizationId, organizationId),
          eq(assignmentSubmissions.assignmentId, assignmentId)
        )
      )
      .orderBy(asc(users.fullName)),

    db
      .select({
        studentId: studentSkillMastery.studentId,
        masteryScore: studentSkillMastery.masteryScore,
        verificationStatus: studentSkillMastery.verificationStatus,
      })
      .from(studentSkillMastery)
      .where(
        and(
          eq(studentSkillMastery.organizationId, organizationId),
          eq(studentSkillMastery.skillId, row.assignment.skillId)
        )
      ),
  ]);

  const assignmentSummary = allSummaries.find((a) => a.id === assignmentId);
  if (!assignmentSummary) {
    throw new Error('تعذّر قراءة ملخص الواجب.');
  }

  const masteryMap = new Map(masteryRows.map((m) => [m.studentId, m]));

  const submissions: AssignmentSubmissionRowDto[] = subRows.map(
    ({ sub, studentName, studentEmail }) => {
      const m = masteryMap.get(sub.studentId);
      return {
        id: sub.id,
        assignmentId: sub.assignmentId,
        studentId: sub.studentId,
        studentName,
        studentEmail,
        status: sub.status as SubmissionStatus,
        achievedScore: sub.achievedScore ? Math.round(Number(sub.achievedScore)) : null,
        currentSkillMasteryScore: m ? Math.round(Number(m.masteryScore)) : 0,
        verificationStatus: (m?.verificationStatus as MasteryStatus) ?? 'unverified',
        submittedAt: sub.submittedAt ? sub.submittedAt.toISOString() : null,
        reviewedAt: sub.reviewedAt ? sub.reviewedAt.toISOString() : null,
      };
    }
  );

  return {
    assignment: assignmentSummary,
    submissions,
  };
}

export async function markSubmissionReviewed(params: {
  organizationId: number;
  assignmentId: number;
  submissionId: number;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<void> {
  const { organizationId, assignmentId, submissionId, actorUserId, actorRole, ipAddress } = params;

  const [row] = await db
    .select({
      classroomTeacherId: classrooms.teacherId,
    })
    .from(assignments)
    .innerJoin(classrooms, eq(assignments.classroomId, classrooms.id))
    .where(and(eq(assignments.id, assignmentId), eq(assignments.organizationId, organizationId)))
    .limit(1);

  if (!row) {
    throw new Error('الواجب غير موجود.');
  }

  const actorTeacher = await findTeacherRowForUser(organizationId, actorUserId);
  if (
    !canAccessClassroomAnalytics({
      role: actorRole,
      actorTeacherId: actorTeacher?.id ?? null,
      classroomTeacherId: row.classroomTeacherId,
    })
  ) {
    throw new Error('غير مصرح لك بمراجعة تسليمات هذا الواجب.');
  }

  const [updated] = await db
    .update(assignmentSubmissions)
    .set({
      status: 'reviewed',
      reviewedAt: new Date(),
    })
    .where(
      and(
        eq(assignmentSubmissions.id, submissionId),
        eq(assignmentSubmissions.assignmentId, assignmentId),
        eq(assignmentSubmissions.organizationId, organizationId)
      )
    )
    .returning();

  if (!updated) {
    throw new Error('سجل التسليم غير موجود.');
  }

  await db.insert(auditLogs).values({
    organizationId,
    actorUserId,
    actorRole,
    action: 'assignment.submission_reviewed',
    resourceType: 'assignment_submission',
    resourceId: String(submissionId),
    metadataJson: { assignmentId, studentId: updated.studentId },
    ipAddress: ipAddress ?? null,
  });
}

export async function listRemediationPlansForOrg(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  classroomId?: number;
  status?: string;
}): Promise<TeacherRemediationPlanDto[]> {
  const { organizationId, actorUserId, actorRole, classroomId, status } = params;
  const scope = await getAuthorizedClassrooms({ organizationId, actorUserId, actorRole });
  const authorizedIds = scope.classroomsList.map((c) => c.id);

  if (classroomId && !authorizedIds.includes(classroomId)) {
    throw new Error('غير مصرح لك بعرض الخطط العلاجية لهذا الفصل.');
  }

  const targetClassroomIds = classroomId ? [classroomId] : authorizedIds;

  // Map each student in authorized classrooms to their classroom
  const enrolledRows =
    targetClassroomIds.length > 0
      ? await withDbRetry(() =>
          db
            .select({
              studentId: enrollments.studentId,
              classroomId: classrooms.id,
              classroomName: classrooms.name,
            })
            .from(enrollments)
            .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
            .where(
              and(
                eq(enrollments.organizationId, organizationId),
                eq(enrollments.status, 'active'),
                inArray(enrollments.classroomId, targetClassroomIds)
              )
            )
        )
      : [];

  const studentClassroomMap = new Map<number, { classroomId: number; classroomName: string }>();
  for (const e of enrolledRows) {
    if (!studentClassroomMap.has(e.studentId)) {
      studentClassroomMap.set(e.studentId, {
        classroomId: e.classroomId,
        classroomName: e.classroomName,
      });
    }
  }

  const allowedStudentIds = Array.from(studentClassroomMap.keys());
  // For teachers or classroom-filtered views, strictly restrict to students in those classrooms
  if ((scope.scopeMode === 'teacher_own' || classroomId) && allowedStudentIds.length === 0) {
    return [];
  }

  const conditions = [eq(remediationPlans.organizationId, organizationId)];
  if (scope.scopeMode === 'teacher_own' || classroomId) {
    conditions.push(inArray(remediationPlans.studentId, allowedStudentIds));
  }
  if (status && status !== 'all') {
    conditions.push(eq(remediationPlans.status, status));
  }

  const [planRows, allSkills, masteryRows] = await withDbRetry(() =>
    Promise.all([
      db
        .select({
          plan: remediationPlans,
          studentName: users.fullName,
          skillCode: skills.skillCode,
          skillTitle: skills.title,
        })
        .from(remediationPlans)
        .innerJoin(students, eq(remediationPlans.studentId, students.id))
        .innerJoin(users, eq(students.userId, users.id))
        .innerJoin(skills, eq(remediationPlans.skillId, skills.id))
        .where(and(...conditions))
        .orderBy(desc(remediationPlans.createdAt)),

      db.select({ id: skills.id, skillCode: skills.skillCode, title: skills.title }).from(skills),

      db
        .select({
          studentId: studentSkillMastery.studentId,
          skillId: studentSkillMastery.skillId,
          masteryScore: studentSkillMastery.masteryScore,
        })
        .from(studentSkillMastery)
        .where(eq(studentSkillMastery.organizationId, organizationId)),
    ])
  );

  // Load assigner names cleanly
  const assignerIds = Array.from(
    new Set(planRows.map((p) => p.plan.assignedByUserId).filter((id): id is number => id !== null))
  );
  const assignerRows =
    assignerIds.length > 0
      ? await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, assignerIds))
      : [];
  const assignerMap = new Map(assignerRows.map((u) => [u.id, u.fullName]));

  const skillLookup = new Map(allSkills.map((s) => [s.id, s]));
  const masteryMap = new Map(
    masteryRows.map((m) => [`${m.studentId}:${m.skillId}`, Math.round(Number(m.masteryScore))])
  );

  return planRows.map(({ plan, studentName, skillCode, skillTitle }) => {
    const preSkill = plan.prerequisiteSkillId ? skillLookup.get(plan.prerequisiteSkillId) : null;
    const cls = studentClassroomMap.get(plan.studentId);
    return {
      id: plan.id,
      organizationId: plan.organizationId,
      studentId: plan.studentId,
      studentName,
      classroomId: cls?.classroomId ?? null,
      classroomName: cls?.classroomName ?? null,
      skillId: plan.skillId,
      skillCode,
      skillTitle,
      planType: (plan.planType as RemediationPlanType) ?? 'remediation',
      prerequisiteSkillId: plan.prerequisiteSkillId,
      prerequisiteSkillCode: preSkill?.skillCode ?? null,
      prerequisiteSkillTitle: preSkill?.title ?? null,
      triggerErrorType: plan.triggerErrorType,
      assignedByName: plan.assignedByUserId
        ? assignerMap.get(plan.assignedByUserId) ?? 'المعلم'
        : 'التشخيص الآلي',
      status: plan.status as RemediationStatus,
      interventionNotes: plan.interventionNotes,
      preScore: plan.preScore !== null ? Math.round(Number(plan.preScore)) : null,
      preScoreSource: plan.preScoreSource ?? null,
      preScoreLockedAt: plan.preScoreLockedAt ? plan.preScoreLockedAt.toISOString() : null,
      postScore: plan.postScore !== null ? Math.round(Number(plan.postScore)) : null,
      verificationScore:
        plan.verificationScore !== null ? Math.round(Number(plan.verificationScore)) : null,
      verifiedAt: plan.verifiedAt ? plan.verifiedAt.toISOString() : null,
      closureType: (plan.closureType as RemediationClosureType | null) ?? null,
      closureReason: plan.closureReason ?? null,
      interventionBatchId: plan.interventionBatchId ?? null,
      currentMasteryScore: masteryMap.get(`${plan.studentId}:${plan.skillId}`) ?? 0,
      createdAt: plan.createdAt.toISOString(),
      completedAt: plan.completedAt ? plan.completedAt.toISOString() : null,
    };
  });
}

export async function createManualRemediationPlan(params: {
  organizationId: number;
  studentId: number;
  skillId: number;
  planType?: RemediationPlanType;
  prerequisiteSkillId?: number | null;
  triggerErrorType: string;
  interventionNotes?: string | null;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<TeacherRemediationPlanDto> {
  const { organizationId, studentId, skillId, prerequisiteSkillId, actorUserId, actorRole } = params;
  const validatedPlanType = assertValidPlanType(params.planType ?? 'remediation');

  // Verify student belongs to this organization
  const [studentRow] = await db
    .select({ id: students.id, fullName: users.fullName })
    .from(students)
    .innerJoin(users, eq(students.userId, users.id))
    .where(and(eq(students.id, studentId), eq(students.organizationId, organizationId)))
    .limit(1);

  if (!studentRow) {
    throw new Error('الطالب غير مسجل في هذه المؤسسة.');
  }

  // If teacher role, verify student is enrolled in one of this teacher's classrooms
  if (actorRole === 'teacher') {
    const scope = await getAuthorizedClassrooms({ organizationId, actorUserId, actorRole });
    const clsIds = scope.classroomsList.map((c) => c.id);
    if (clsIds.length === 0) {
      throw new Error('غير مصرح لك بإنشاء خطة علاجية لهذا الطالب.');
    }
    const [enr] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.organizationId, organizationId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.status, 'active'),
          inArray(enrollments.classroomId, clsIds)
        )
      )
      .limit(1);
    if (!enr) {
      throw new Error('الطالب لا ينتمي إلى أحد فصولك الدراسية.');
    }
  }

  const [skillRow] = await db
    .select({ id: skills.id, skillCode: skills.skillCode, title: skills.title })
    .from(skills)
    .where(eq(skills.id, skillId))
    .limit(1);

  if (!skillRow) {
    throw new Error('المهارة المستهدفة غير موجودة.');
  }

  let validPrereqId: number | null = null;
  if (prerequisiteSkillId && prerequisiteSkillId !== skillId) {
    const [pRow] = await db
      .select({ id: skills.id })
      .from(skills)
      .where(eq(skills.id, prerequisiteSkillId))
      .limit(1);
    if (!pRow) {
      throw new Error('المهارة السابقة المختارة غير موجودة.');
    }
    validPrereqId = pRow.id;
  } else {
    validPrereqId = await resolvePrimaryPrerequisiteSkillId(skillId);
  }

  const [currentMastery] = await db
    .select({
      masteryScore: studentSkillMastery.masteryScore,
      attemptsCount: studentSkillMastery.attemptsCount,
    })
    .from(studentSkillMastery)
    .where(
      and(
        eq(studentSkillMastery.organizationId, organizationId),
        eq(studentSkillMastery.studentId, studentId),
        eq(studentSkillMastery.skillId, skillId)
      )
    )
    .limit(1);

  const hasPriorAttempts = Boolean(currentMastery && currentMastery.attemptsCount > 0);
  const validatedPreScore = hasPriorAttempts
    ? parseValidatedScore(currentMastery!.masteryScore, 'preScore')
    : null;
  const now = new Date();

  const insertedRows = await db
    .insert(remediationPlans)
    .values({
      organizationId,
      studentId,
      skillId,
      planType: validatedPlanType,
      prerequisiteSkillId: validPrereqId,
      triggerErrorType: params.triggerErrorType,
      assignedByUserId: actorUserId,
      status: 'active',
      interventionNotes: params.interventionNotes?.trim() || null,
      preScore: validatedPreScore,
      preScoreSource: validatedPreScore !== null ? 'prior_mastery' : 'none',
      preScoreLockedAt: validatedPreScore !== null ? now : null,
      closureType: null,
      closureReason: null,
    })
    .onConflictDoNothing()
    .returning();

  let targetPlanId: number;
  if (insertedRows.length > 0) {
    targetPlanId = insertedRows[0].id;
    await db.insert(auditLogs).values({
      organizationId,
      actorUserId,
      actorRole,
      action: 'remediation.created',
      resourceType: 'remediation_plan',
      resourceId: String(targetPlanId),
      metadataJson: {
        studentId,
        skillCode: skillRow.skillCode,
        planType: validatedPlanType,
        triggerErrorType: params.triggerErrorType,
        preScore: validatedPreScore,
      },
      ipAddress: params.ipAddress ?? null,
    });
  } else {
    const [existingOpen] = await db
      .select({ id: remediationPlans.id })
      .from(remediationPlans)
      .where(
        and(
          eq(remediationPlans.organizationId, organizationId),
          eq(remediationPlans.studentId, studentId),
          eq(remediationPlans.skillId, skillId),
          eq(remediationPlans.planType, validatedPlanType),
          inArray(remediationPlans.status, [...LEGACY_OPEN_REMEDIATION_STATUSES])
        )
      )
      .limit(1);
    if (!existingOpen) {
      throw new Error('تعذّر إنشاء أو استرجاع الخطة العلاجية المفتوحة.');
    }
    targetPlanId = existingOpen.id;
  }

  const list = await listRemediationPlansForOrg({
    organizationId,
    actorUserId,
    actorRole,
  });
  const found = list.find((p) => p.id === targetPlanId);
  if (!found) {
    throw new Error('تعذّر قراءة الخطة العلاجية بعد إنشائها.');
  }
  return found;
}

export async function updateRemediationPlanStatus(params: {
  organizationId: number;
  planId: number;
  status?: RemediationStatus | string;
  interventionNotes?: string | null;
  closureReason?: string | null;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<TeacherRemediationPlanDto> {
  const { organizationId, planId, actorUserId, actorRole } = params;

  const [existing] = await db
    .select()
    .from(remediationPlans)
    .where(
      and(eq(remediationPlans.id, planId), eq(remediationPlans.organizationId, organizationId))
    )
    .limit(1);

  if (!existing) {
    throw new Error('الخطة العلاجية غير موجودة ضمن هذه المؤسسة.');
  }

  if (actorRole === 'teacher') {
    const scope = await getAuthorizedClassrooms({ organizationId, actorUserId, actorRole });
    const clsIds = scope.classroomsList.map((c) => c.id);
    const [enr] =
      clsIds.length > 0
        ? await db
            .select({ id: enrollments.id })
            .from(enrollments)
            .where(
              and(
                eq(enrollments.organizationId, organizationId),
                eq(enrollments.studentId, existing.studentId),
                eq(enrollments.status, 'active'),
                inArray(enrollments.classroomId, clsIds)
              )
            )
            .limit(1)
        : [];
    if (!enr) {
      throw new Error('غير مصرح لك بتعديل خطة علاجية لطالب خارج فصولك.');
    }
  }

  const updates: Partial<typeof remediationPlans.$inferInsert> = {};
  const now = new Date();
  if (params.status !== undefined) {
    const nextStatus = assertWritableRemediationStatus(params.status);
    updates.status = nextStatus;

    if (nextStatus === 'completed') {
      const closureType: RemediationClosureType = 'manual_teacher_completed';
      const nextPostScore = existing.postScore ?? null;
      const nextVerificationScore = existing.verificationScore ?? null;
      assertValidPlanStatusClosure({
        status: nextStatus,
        closureType,
        postScore: nextPostScore,
        verificationScore: nextVerificationScore,
      });
      updates.closureType = closureType;
      updates.closureReason =
        params.closureReason?.trim() || 'إغلاق يدوي للخطة من قِبل المعلم أو المشرف.';
      updates.completedAt = existing.completedAt ?? now;
    } else if (nextStatus === 'dismissed') {
      const closureType: RemediationClosureType = 'dismissed_by_staff';
      assertValidPlanStatusClosure({
        status: nextStatus,
        closureType,
        postScore: existing.postScore ?? null,
        verificationScore: existing.verificationScore ?? null,
      });
      updates.closureType = closureType;
      updates.closureReason =
        params.closureReason?.trim() || 'تم استبعاد الخطة يدويًا من قِبل الطاقم التربوي.';
    } else {
      // Re-opening to active or in_progress
      assertValidPlanStatusClosure({
        status: nextStatus,
        closureType: null,
        postScore: null,
        verificationScore: null,
      });
      updates.closureType = null;
      updates.closureReason = null;
      updates.postScore = null;
      updates.verificationScore = null;
      updates.completedAt = null;
      updates.verifiedAt = null;
    }
  }
  if (params.interventionNotes !== undefined) {
    updates.interventionNotes = params.interventionNotes?.trim() || null;
  }

  await db
    .update(remediationPlans)
    .set(updates)
    .where(
      and(eq(remediationPlans.id, planId), eq(remediationPlans.organizationId, organizationId))
    );

  await db.insert(auditLogs).values({
    organizationId,
    actorUserId,
    actorRole,
    action: 'remediation.updated',
    resourceType: 'remediation_plan',
    resourceId: String(planId),
    metadataJson: {
      status: updates.status ?? existing.status,
      closureType: updates.closureType !== undefined ? updates.closureType : existing.closureType,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const list = await listRemediationPlansForOrg({
    organizationId,
    actorUserId,
    actorRole,
  });
  const updated = list.find((p) => p.id === planId);
  if (!updated) {
    throw new Error('تعذّر إعادة تحميل الخطة العلاجية.');
  }
  return updated;
}
