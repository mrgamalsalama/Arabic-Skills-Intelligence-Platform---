import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classrooms,
  diagnosticAssessments,
  enrollments,
  masteryCertificates,
  organizations,
  questions,
  remediationPlans,
  skillPrerequisites,
  skills,
  studentResponses,
  students,
  studentSkillMastery,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import type { UserRole } from '../shared/rbac.ts';
import {
  canViewParentChild,
  computeDomainReportSummaries,
  computeParentHomeSupportTips,
  computeRemediationEffectiveness,
  matchesGradeBand,
  type GradeBandFilter,
} from '../shared/reportsAnalytics.ts';
import type {
  ExecutiveClassroomMetricDto,
  ExecutiveReportDto,
  ParentChildAssignmentDto,
  ParentChildSkillSnapshotDto,
  ParentChildSummaryDto,
  ParentPortalDashboardDto,
  TeacherErrorPatternStatDto,
} from '../shared/types.ts';

function toNumber(val: string | number | null | undefined, fallback = 0): number {
  if (val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export async function getParentPortalDashboard(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<ParentPortalDashboardDto> {
  const allowedRoles: UserRole[] = [
    'parent',
    'platform_super_admin',
    'organization_admin',
    'academic_supervisor',
    'teacher',
  ];
  if (!allowedRoles.includes(params.actorRole)) {
    throw new Error('هذه البوابة مخصصة لأولياء الأمور فقط.');
  }

  try {
    const [orgRow] = await withDbRetry(() =>
      db
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.organizationId))
        .limit(1)
    );

    if (!orgRow) {
      throw new Error('المؤسسة غير موجودة.');
    }

    const isAdminPreview = params.actorRole !== 'parent';

    // For teacher preview: strictly scope to students enrolled in that teacher's own classrooms!
    let teacherAllowedStudentIds: number[] | null = null;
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
      if (teacherRow) {
        const ownClassStudents = await withDbRetry(() =>
          db
            .select({ studentId: enrollments.studentId })
            .from(enrollments)
            .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
            .where(
              and(
                eq(enrollments.organizationId, params.organizationId),
                eq(classrooms.teacherId, teacherRow.id),
                eq(enrollments.status, 'active')
              )
            )
        );
        teacherAllowedStudentIds = Array.from(new Set(ownClassStudents.map((r) => r.studentId)));
      } else {
        teacherAllowedStudentIds = [];
      }
    }

    if (teacherAllowedStudentIds && teacherAllowedStudentIds.length === 0) {
      return {
        organizationId: orgRow.id,
        organizationName: orgRow.name,
        isAdminPreview,
        children: [],
      };
    }

    const studentWhere =
      params.actorRole === 'parent'
        ? and(
            eq(students.organizationId, params.organizationId),
            eq(students.guardianUserId, params.actorUserId)
          )
        : teacherAllowedStudentIds
        ? and(
            eq(students.organizationId, params.organizationId),
            inArray(students.id, teacherAllowedStudentIds)
          )
        : eq(students.organizationId, params.organizationId);

    const rawStudentRows = await withDbRetry(() =>
      db
        .select({
          student: students,
          studentUser: users,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id))
        .where(studentWhere)
        .orderBy(students.gradeLevel, users.fullName)
    );

    // Double-check per-student guardian authorization invariant for real parents
    const authorizedStudents =
      params.actorRole === 'parent'
        ? rawStudentRows.filter((row) =>
            canViewParentChild({
              actorRole: params.actorRole,
              actorUserId: params.actorUserId,
              studentGuardianUserId: row.student.guardianUserId,
            })
          )
        : rawStudentRows;

    if (authorizedStudents.length === 0) {
      return {
        organizationId: orgRow.id,
        organizationName: orgRow.name,
        isAdminPreview,
        children: [],
      };
    }

    const studentIds = authorizedStudents.map((r) => r.student.id);
    const guardianIds = Array.from(
      new Set(
        authorizedStudents
          .map((r) => r.student.guardianUserId)
          .filter((id): id is number => id !== null)
      )
    );

    const [
      guardianRows,
      enrollmentRows,
      masteryRows,
      prereqRows,
      remediationRows,
      submissionRows,
      certRows,
      diagRows,
    ] = await withDbRetry(() =>
      Promise.all([
        guardianIds.length > 0
          ? db
              .select({ id: users.id, fullName: users.fullName })
              .from(users)
              .where(inArray(users.id, guardianIds))
          : Promise.resolve([]),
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
          ),
        db
          .select({
            mastery: studentSkillMastery,
            skill: skills,
            subjectNameAr: subjects.nameAr,
          })
          .from(studentSkillMastery)
          .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
          .innerJoin(subjects, eq(skills.subjectId, subjects.id))
          .where(
            and(
              eq(studentSkillMastery.organizationId, params.organizationId),
              inArray(studentSkillMastery.studentId, studentIds)
            )
          )
          .orderBy(desc(studentSkillMastery.updatedAt)),
        db
          .select({
            skillId: skillPrerequisites.skillId,
            prerequisiteTitle: skills.title,
          })
          .from(skillPrerequisites)
          .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
          .where(eq(skillPrerequisites.strength, 'required')),
        db
          .select()
          .from(remediationPlans)
          .where(
            and(
              eq(remediationPlans.organizationId, params.organizationId),
              inArray(remediationPlans.studentId, studentIds)
            )
          )
          .orderBy(desc(remediationPlans.createdAt)),
        db
          .select({
            submission: assignmentSubmissions,
            assignment: assignments,
            skillTitle: skills.title,
            classroomName: classrooms.name,
            teacherName: users.fullName,
          })
          .from(assignmentSubmissions)
          .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
          .innerJoin(skills, eq(assignments.skillId, skills.id))
          .innerJoin(classrooms, eq(assignments.classroomId, classrooms.id))
          .innerJoin(teachers, eq(assignments.teacherId, teachers.id))
          .innerJoin(users, eq(teachers.userId, users.id))
          .where(
            and(
              eq(assignmentSubmissions.organizationId, params.organizationId),
              inArray(assignmentSubmissions.studentId, studentIds),
              eq(assignments.status, 'active')
            )
          )
          .orderBy(desc(assignments.createdAt)),
        db
          .select()
          .from(masteryCertificates)
          .where(
            and(
              eq(masteryCertificates.organizationId, params.organizationId),
              inArray(masteryCertificates.studentId, studentIds),
              isNull(masteryCertificates.revokedAt)
            )
          )
          .orderBy(desc(masteryCertificates.issuedAt)),
        db
          .select()
          .from(diagnosticAssessments)
          .where(
            and(
              eq(diagnosticAssessments.organizationId, params.organizationId),
              inArray(diagnosticAssessments.studentId, studentIds),
              eq(diagnosticAssessments.status, 'completed')
            )
          )
          .orderBy(desc(diagnosticAssessments.completedAt), desc(diagnosticAssessments.id)),
      ])
    );

    const guardianNameById = new Map(guardianRows.map((g) => [g.id, g.fullName]));
    const prereqTitleBySkillId = new Map<number, string>();
    for (const p of prereqRows) {
      if (!prereqTitleBySkillId.has(p.skillId)) {
        prereqTitleBySkillId.set(p.skillId, p.prerequisiteTitle);
      }
    }

    const nowMs = Date.now();

    const children: ParentChildSummaryDto[] = authorizedStudents.map(({ student, studentUser }) => {
      const childClassrooms = enrollmentRows
        .filter((e) => e.studentId === student.id)
        .map((e) => e.classroomName);

      const childMastery = masteryRows.filter((m) => m.mastery.studentId === student.id);
      const childRemediations = remediationRows.filter(
        (r) =>
          r.studentId === student.id && (r.status === 'active' || r.status === 'in_progress')
      );
      const childSubmissions = submissionRows.filter((s) => s.submission.studentId === student.id);

      const snapshots: ParentChildSkillSnapshotDto[] = childMastery.map(
        ({ mastery, skill, subjectNameAr }) => ({
          skillId: skill.id,
          skillCode: skill.skillCode,
          skillTitle: skill.title,
          subjectNameAr,
          masteryScore: Math.round(toNumber(mastery.masteryScore)),
          attemptsCount: mastery.attemptsCount,
          verificationStatus:
            mastery.verificationStatus as ParentChildSkillSnapshotDto['verificationStatus'],
          verifiedAt: mastery.verifiedAt ? mastery.verifiedAt.toISOString() : null,
          lastPracticeAt: mastery.lastPracticeAt ? mastery.lastPracticeAt.toISOString() : null,
          prerequisiteSkillTitle: prereqTitleBySkillId.get(skill.id) ?? null,
        })
      );

      const verifiedSkills = snapshots.filter((s) => s.verificationStatus === 'verified');
      const supportNeededSkills = snapshots.filter(
        (s) => s.verificationStatus === 'foundation_needed'
      );
      const inProgressSkills = snapshots.filter(
        (s) => s.verificationStatus === 'candidate' || s.verificationStatus === 'in_progress'
      );

      const totalAttempts = childMastery.reduce((acc, m) => acc + m.mastery.attemptsCount, 0);
      const totalCorrect = childMastery.reduce((acc, m) => acc + m.mastery.correctCount, 0);
      const overallAccuracy =
        totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;

      const avgMasteryScore =
        snapshots.length > 0
          ? Math.round(snapshots.reduce((acc, s) => acc + s.masteryScore, 0) / snapshots.length)
          : 0;

      const assignmentItems: ParentChildAssignmentDto[] = childSubmissions.map(
        ({ submission, assignment, skillTitle, classroomName, teacherName }) => {
          const isCompleted =
            submission.status === 'submitted' || submission.status === 'reviewed';
          const isOverdue =
            !isCompleted &&
            assignment.dueAt !== null &&
            assignment.dueAt.getTime() < nowMs;
          return {
            assignmentId: assignment.id,
            title: assignment.title,
            skillTitle,
            classroomName,
            teacherName,
            targetMasteryScore: assignment.targetMasteryScore,
            dueAt: assignment.dueAt ? assignment.dueAt.toISOString() : null,
            submissionStatus: submission.status as ParentChildAssignmentDto['submissionStatus'],
            achievedScore:
              submission.achievedScore !== null ? Math.round(toNumber(submission.achievedScore)) : null,
            isOverdue,
          };
        }
      );

      const completedAssignmentsCount = assignmentItems.filter(
        (a) => a.submissionStatus === 'submitted' || a.submissionStatus === 'reviewed'
      ).length;
      const pendingAssignmentsCount = assignmentItems.length - completedAssignmentsCount;
      const overdueAssignmentsCount = assignmentItems.filter((a) => a.isOverdue).length;

      const lastActivityDates = snapshots
        .map((s) => s.lastPracticeAt)
        .filter((d): d is string => d !== null)
        .sort()
        .reverse();

      const homeSupportTips = computeParentHomeSupportTips({
        studentName: studentUser.fullName,
        verifiedCount: verifiedSkills.length,
        foundationSkills: supportNeededSkills.map((s) => ({
          title: s.skillTitle,
          subjectNameAr: s.subjectNameAr,
          prerequisiteTitle: s.prerequisiteSkillTitle,
        })),
        activeRemediationErrors: childRemediations.map((r) => r.triggerErrorType),
        pendingAssignmentsCount,
        overdueAssignmentsCount,
        totalAttempts,
      });

      const childCerts = certRows
        .filter((c) => c.studentId === student.id)
        .map((c) => ({
          certificateCode: c.certificateCode,
          unitTitle: c.unitTitle,
          masteryScore: c.masteryScore,
          issuedAt: c.issuedAt.toISOString(),
        }));

      const latestDiagRow = diagRows.find((d) => d.studentId === student.id);
      const diagGap = latestDiagRow?.gapMapJson as
        | {
            strengths?: unknown[];
            gaps?: unknown[];
            summaryAr?: string;
          }
        | null
        | undefined;

      return {
        studentId: student.id,
        fullName: studentUser.fullName,
        gradeLevel: student.gradeLevel,
        classroomNames: childClassrooms,
        guardianName: student.guardianUserId
          ? guardianNameById.get(student.guardianUserId) ?? null
          : null,
        summary: {
          verifiedCount: verifiedSkills.length,
          candidateCount: snapshots.filter((s) => s.verificationStatus === 'candidate').length,
          inProgressCount: snapshots.filter((s) => s.verificationStatus === 'in_progress').length,
          foundationNeededCount: supportNeededSkills.length,
          averageMasteryScore: avgMasteryScore,
          totalAttempts,
          overallAccuracy,
          completedAssignmentsCount,
          pendingAssignmentsCount,
          overdueAssignmentsCount,
          activeRemediationCount: childRemediations.length,
        },
        verifiedSkills,
        supportNeededSkills,
        inProgressSkills,
        assignments: assignmentItems,
        homeSupportTips,
        lastActivityAt: lastActivityDates[0] ?? null,
        certificates: childCerts,
        latestDiagnostic: latestDiagRow
          ? {
              overallScore: latestDiagRow.overallScore,
              strengthsCount: Array.isArray(diagGap?.strengths) ? diagGap.strengths.length : 0,
              gapsCount: Array.isArray(diagGap?.gaps) ? diagGap.gaps.length : 0,
              summaryAr: typeof diagGap?.summaryAr === 'string' ? diagGap.summaryAr : '',
              completedAt: (latestDiagRow.completedAt ?? latestDiagRow.startedAt).toISOString(),
            }
          : null,
      };
    });

    return {
      organizationId: orgRow.id,
      organizationName: orgRow.name,
      isAdminPreview,
      children,
    };
  } catch (error) {
    console.error('Failed to build parent portal dashboard:', error);
    if (error instanceof Error && error.message.includes('مخصصة لأولياء الأمور')) {
      throw error;
    }
    throw new Error('تعذّر تحميل بيانات بوابة ولي الأمر.', { cause: error });
  }
}

export async function getExecutiveReport(params: {
  organizationId: number;
  gradeBand: GradeBandFilter;
}): Promise<ExecutiveReportDto> {
  try {
    const [orgRow] = await withDbRetry(() =>
      db
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.organizationId))
        .limit(1)
    );

    if (!orgRow) {
      throw new Error('المؤسسة غير موجودة.');
    }

    const [
      subjectRows,
      publishedSkillRows,
      orgStudents,
      teacherCountRows,
      orgClassrooms,
      orgEnrollments,
      orgMasteryRows,
      orgRemediationRows,
      orgAssignmentRows,
      orgSubmissionRows,
      orgResponseRows,
      questionQualityRows,
    ] = await withDbRetry(() =>
      Promise.all([
        db.select().from(subjects).where(eq(subjects.isActive, true)).orderBy(subjects.sortOrder),
        db
          .select({ id: skills.id, subjectId: skills.subjectId })
          .from(skills)
          .where(eq(skills.publishStatus, 'published')),
        db.select().from(students).where(eq(students.organizationId, params.organizationId)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(teachers)
          .where(eq(teachers.organizationId, params.organizationId)),
        db
          .select({
            classroom: classrooms,
            teacherName: users.fullName,
          })
          .from(classrooms)
          .leftJoin(teachers, eq(classrooms.teacherId, teachers.id))
          .leftJoin(users, eq(teachers.userId, users.id))
          .where(eq(classrooms.organizationId, params.organizationId))
          .orderBy(classrooms.gradeLevel, classrooms.name),
        db
          .select()
          .from(enrollments)
          .where(
            and(
              eq(enrollments.organizationId, params.organizationId),
              eq(enrollments.status, 'active')
            )
          ),
        db
          .select({
            mastery: studentSkillMastery,
            subjectId: skills.subjectId,
          })
          .from(studentSkillMastery)
          .innerJoin(skills, eq(studentSkillMastery.skillId, skills.id))
          .where(eq(studentSkillMastery.organizationId, params.organizationId)),
        db
          .select()
          .from(remediationPlans)
          .where(eq(remediationPlans.organizationId, params.organizationId)),
        db
          .select()
          .from(assignments)
          .where(eq(assignments.organizationId, params.organizationId)),
        db
          .select()
          .from(assignmentSubmissions)
          .where(eq(assignmentSubmissions.organizationId, params.organizationId)),
        db
          .select({
            studentId: studentResponses.studentId,
            isCorrect: studentResponses.isCorrect,
            errorType: studentResponses.errorType,
          })
          .from(studentResponses)
          .where(eq(studentResponses.organizationId, params.organizationId)),
        db
          .select({
            reviewStatus: questions.reviewStatus,
            publishStatus: questions.publishStatus,
          })
          .from(questions)
          .where(
            or(
              isNull(questions.organizationId),
              eq(questions.organizationId, params.organizationId)
            )
          ),
      ])
    );

    const filteredStudents = orgStudents.filter((s) =>
      matchesGradeBand(s.gradeLevel, params.gradeBand)
    );
    const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));

    const filteredClassrooms = orgClassrooms.filter((c) =>
      matchesGradeBand(c.classroom.gradeLevel, params.gradeBand)
    );
    const filteredClassroomIds = new Set(filteredClassrooms.map((c) => c.classroom.id));

    const filteredMastery = orgMasteryRows.filter((m) =>
      filteredStudentIds.has(m.mastery.studentId)
    );
    const filteredRemediations = orgRemediationRows.filter((r) =>
      filteredStudentIds.has(r.studentId)
    );
    const filteredResponses = orgResponseRows.filter((r) =>
      filteredStudentIds.has(r.studentId)
    );
    const filteredAssignments = orgAssignmentRows.filter((a) =>
      filteredClassroomIds.has(a.classroomId)
    );
    const filteredAssignmentIds = new Set(filteredAssignments.map((a) => a.id));
    const filteredSubmissions = orgSubmissionRows.filter(
      (s) => filteredAssignmentIds.has(s.assignmentId) && filteredStudentIds.has(s.studentId)
    );

    // 1. Domain metrics
    const publishedCountBySubject = new Map<number, number>();
    for (const sk of publishedSkillRows) {
      publishedCountBySubject.set(sk.subjectId, (publishedCountBySubject.get(sk.subjectId) ?? 0) + 1);
    }

    const domains = computeDomainReportSummaries(
      subjectRows.map((s) => ({
        id: s.id,
        code: s.code,
        nameAr: s.nameAr,
        publishedSkillsCount: publishedCountBySubject.get(s.id) ?? 0,
      })),
      filteredMastery.map((m) => ({
        subjectId: m.subjectId,
        studentId: m.mastery.studentId,
        masteryScore: toNumber(m.mastery.masteryScore),
        verificationStatus: m.mastery.verificationStatus,
      }))
    );

    // 2. Mastery lookup by student+skill for remediation current score
    const masteryByStudentSkill = new Map<string, number>();
    for (const m of filteredMastery) {
      masteryByStudentSkill.set(
        `${m.mastery.studentId}:${m.mastery.skillId}`,
        toNumber(m.mastery.masteryScore)
      );
    }

    const remediationImpact = computeRemediationEffectiveness(
      filteredRemediations.map((r) => ({
        status: r.status,
        preScore: r.preScore !== null ? toNumber(r.preScore) : null,
        postScore: r.postScore !== null ? toNumber(r.postScore) : null,
        currentMasteryScore: masteryByStudentSkill.get(`${r.studentId}:${r.skillId}`) ?? 0,
      }))
    );

    // 3. Classroom comparison matrix
    const classroomMetrics: ExecutiveClassroomMetricDto[] = filteredClassrooms.map(
      ({ classroom, teacherName }) => {
        const enrolledIds = new Set(
          orgEnrollments
            .filter(
              (e) => e.classroomId === classroom.id && filteredStudentIds.has(e.studentId)
            )
            .map((e) => e.studentId)
        );

        const cMastery = filteredMastery.filter((m) => enrolledIds.has(m.mastery.studentId));
        const practicedStudents = new Set(cMastery.map((m) => m.mastery.studentId));
        const avgMastery =
          cMastery.length > 0
            ? Math.round(
                cMastery.reduce((sum, m) => sum + toNumber(m.mastery.masteryScore), 0) /
                  cMastery.length
              )
            : 0;
        const verifiedSkillsCount = cMastery.filter(
          (m) => m.mastery.verificationStatus === 'verified'
        ).length;
        const foundationNeededCount = cMastery.filter(
          (m) => m.mastery.verificationStatus === 'foundation_needed'
        ).length;

        const cAssignments = filteredAssignments.filter(
          (a) => a.classroomId === classroom.id && a.status === 'active'
        );
        const cAssignmentIds = new Set(cAssignments.map((a) => a.id));
        const cSubmissions = filteredSubmissions.filter((s) => cAssignmentIds.has(s.assignmentId));
        const cCompletedSubs = cSubmissions.filter(
          (s) => s.status === 'submitted' || s.status === 'reviewed'
        ).length;
        const assignmentCompletionRate =
          cSubmissions.length > 0 ? Math.round((cCompletedSubs / cSubmissions.length) * 100) : 0;

        const activeRemediationCount = filteredRemediations.filter(
          (r) =>
            enrolledIds.has(r.studentId) &&
            (r.status === 'active' || r.status === 'in_progress')
        ).length;

        return {
          classroomId: classroom.id,
          classroomName: classroom.name,
          gradeLevel: classroom.gradeLevel,
          academicYear: classroom.academicYear,
          teacherName: teacherName ?? null,
          studentCount: enrolledIds.size,
          practicedStudentsCount: practicedStudents.size,
          averageMasteryScore: avgMastery,
          verifiedSkillsCount,
          foundationNeededCount,
          activeAssignmentsCount: cAssignments.length,
          assignmentCompletionRate,
          activeRemediationCount,
        };
      }
    );

    // 4. Top recurring Arabic error patterns
    const errorCounts = new Map<string, { occurrences: number; students: Set<number> }>();
    let correctResponsesCount = 0;
    for (const resp of filteredResponses) {
      if (resp.isCorrect) {
        correctResponsesCount += 1;
      } else if (resp.errorType) {
        let entry = errorCounts.get(resp.errorType);
        if (!entry) {
          entry = { occurrences: 0, students: new Set<number>() };
          errorCounts.set(resp.errorType, entry);
        }
        entry.occurrences += 1;
        entry.students.add(resp.studentId);
      }
    }

    const topErrorPatterns: TeacherErrorPatternStatDto[] = Array.from(errorCounts.entries())
      .map(([errorType, stats]) => ({
        errorType,
        occurrences: stats.occurrences,
        affectedStudentsCount: stats.students.size,
      }))
      .sort((a, b) => b.occurrences - a.occurrences);

    // 5. Overall KPIs
    const activeStudentsSet = new Set(filteredMastery.map((m) => m.mastery.studentId));
    const overallAvgMastery =
      filteredMastery.length > 0
        ? Math.round(
            filteredMastery.reduce((s, m) => s + toNumber(m.mastery.masteryScore), 0) /
              filteredMastery.length
          )
        : 0;
    const totalVerifiedSkills = filteredMastery.filter(
      (m) => m.mastery.verificationStatus === 'verified'
    ).length;
    const totalFoundationNeeded = filteredMastery.filter(
      (m) => m.mastery.verificationStatus === 'foundation_needed'
    ).length;
    const completedSubsAll = filteredSubmissions.filter(
      (s) => s.status === 'submitted' || s.status === 'reviewed'
    ).length;
    const overallAssignmentCompletionRate =
      filteredSubmissions.length > 0
        ? Math.round((completedSubsAll / filteredSubmissions.length) * 100)
        : 0;
    const overallAccuracyRate =
      filteredResponses.length > 0
        ? Math.round((correctResponsesCount / filteredResponses.length) * 100)
        : 0;

    // 6. Question Bank Quality
    const publishedApprovedCount = questionQualityRows.filter(
      (q) => q.reviewStatus === 'approved' && q.publishStatus === 'published'
    ).length;
    const pendingReviewCount = questionQualityRows.filter(
      (q) => q.reviewStatus === 'pending_review'
    ).length;
    const needsRevisionCount = questionQualityRows.filter(
      (q) => q.reviewStatus === 'needs_revision'
    ).length;

    return {
      organizationId: orgRow.id,
      organizationName: orgRow.name,
      schoolCode: orgRow.schoolCode,
      gradeBand: params.gradeBand,
      generatedAt: new Date().toISOString(),
      kpis: {
        totalStudents: filteredStudents.length,
        activeStudents: activeStudentsSet.size,
        totalClassrooms: filteredClassrooms.length,
        totalTeachers: teacherCountRows[0]?.count ?? 0,
        averageMasteryScore: overallAvgMastery,
        totalVerifiedSkills,
        totalFoundationNeeded,
        assignmentCompletionRate: overallAssignmentCompletionRate,
        totalResponsesLogged: filteredResponses.length,
        overallAccuracyRate,
      },
      domains,
      classrooms: classroomMetrics,
      remediationImpact,
      topErrorPatterns,
      questionBankQuality: {
        totalQuestions: questionQualityRows.length,
        publishedApprovedCount,
        pendingReviewCount,
        needsRevisionCount,
      },
    };
  } catch (error) {
    console.error('Failed to generate executive report:', error);
    throw new Error('تعذّر تحميل التقرير المؤسسي والأكاديمي.', { cause: error });
  }
}
