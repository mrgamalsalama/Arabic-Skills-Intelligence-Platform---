import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classrooms,
  diagnosticAssessments,
  enrollments,
  interventionBatches,
  learningSessions,
  masteryCertificates,
  oralFluencyAttempts,
  organizations,
  parentHomeActivityLogs,
  questions,
  remediationPlans,
  skillPrerequisites,
  skills,
  spacedRepetitionReviews,
  studentResponses,
  students,
  studentSkillMastery,
  subjects,
  teachers,
  users,
  writingPrompts,
  writingSubmissions,
} from '../db/schema.ts';
import type { UserRole } from '../shared/rbac.ts';
import {
  LEGACY_OPEN_REMEDIATION_STATUSES,
  type ReadableRemediationStatus,
  type RemediationClosureType,
  type RemediationPlanType,
} from '../shared/remediationValidation.ts';
import {
  canViewParentChild,
  computeDomainReportSummaries,
  computeParentHomeSupportTips,
  computeRemediationEffectiveness,
  matchesGradeBand,
  type GradeBandFilter,
} from '../shared/reportsAnalytics.ts';
import {
  ORF_BENCHMARK_DISCLAIMER_AR,
  ORF_BENCHMARK_STATUS_META,
  ORF_STAGE_BENCHMARKS,
  type OralFluencyAttemptDto,
  type OralFluencyBenchmarkStatus,
  type OralFluencyGradeBand,
} from '../shared/oralFluency.ts';
import {
  buildLongitudinalWritingPortfolio,
  type WritingPortfolioSubmissionInput,
} from '../shared/writingPortfolio.ts';
import { computeIsoWeekKey } from '../shared/parentHomeActivities.ts';
import { SPACED_REPETITION_STAGES } from '../shared/competitiveFeatures.ts';
import {
  assertValidOrganizationId,
  resolveStudentIdentityByProfileId,
} from './studentIdentity.ts';
import type {
  ExecutiveClassroomMetricDto,
  ExecutiveReportDto,
  IndividualInterventionImpactCardDto,
  ParentChildAssignmentDto,
  ParentChildSkillSnapshotDto,
  ParentChildSummaryDto,
  ParentPortalDashboardDto,
  StudentHolisticImpactDto,
  StudentHomeActivityLogSummaryDto,
  StudentSpacedReviewItemDto,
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
            id: skillPrerequisites.id,
            skillId: skillPrerequisites.skillId,
            strength: skillPrerequisites.strength,
            prerequisiteSkillId: skillPrerequisites.prerequisiteSkillId,
            prerequisiteTitle: skills.title,
          })
          .from(skillPrerequisites)
          .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
          .orderBy(
            sql`CASE WHEN ${skillPrerequisites.strength} = 'required' THEN 0 ELSE 1 END`,
            asc(skillPrerequisites.id)
          ),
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

    // Priority 2 & 3: skill_prerequisites ordered with `required` first, then `recommended`
    const prereqTitleBySkillId = new Map<number, string>();
    for (const p of prereqRows) {
      if (!prereqTitleBySkillId.has(p.skillId)) {
        prereqTitleBySkillId.set(p.skillId, p.prerequisiteTitle);
      }
    }

    // Priority 1: open remediation_plans.prerequisite_skill_id titles
    const planPrereqSkillIds = Array.from(
      new Set(
        remediationRows
          .filter(
            (r) =>
              (LEGACY_OPEN_REMEDIATION_STATUSES as readonly string[]).includes(r.status) &&
              r.prerequisiteSkillId !== null
          )
          .map((r) => r.prerequisiteSkillId!)
      )
    );
    const planPrereqSkillRows =
      planPrereqSkillIds.length > 0
        ? await withDbRetry(() =>
            db
              .select({ id: skills.id, title: skills.title })
              .from(skills)
              .where(inArray(skills.id, planPrereqSkillIds))
          )
        : [];
    const skillTitleById = new Map(planPrereqSkillRows.map((s) => [s.id, s.title]));

    const nowMs = Date.now();

    const children: ParentChildSummaryDto[] = authorizedStudents.map(({ student, studentUser }) => {
      const childClassrooms = enrollmentRows
        .filter((e) => e.studentId === student.id)
        .map((e) => e.classroomName);

      const childMastery = masteryRows.filter((m) => m.mastery.studentId === student.id);
      const childRemediations = remediationRows.filter(
        (r) =>
          r.studentId === student.id &&
          (LEGACY_OPEN_REMEDIATION_STATUSES as readonly string[]).includes(r.status)
      );
      const childOpenPlanPrereqBySkillId = new Map<number, string>();
      for (const rem of childRemediations) {
        if (rem.prerequisiteSkillId && !childOpenPlanPrereqBySkillId.has(rem.skillId)) {
          const title = skillTitleById.get(rem.prerequisiteSkillId);
          if (title) {
            childOpenPlanPrereqBySkillId.set(rem.skillId, title);
          }
        }
      }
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
          prerequisiteSkillTitle:
            childOpenPlanPrereqBySkillId.get(skill.id) ??
            prereqTitleBySkillId.get(skill.id) ??
            null,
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
      orgCompletedRemediationSessions,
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
          .select({
            remediationPlanId: learningSessions.remediationPlanId,
          })
          .from(learningSessions)
          .where(
            and(
              eq(learningSessions.organizationId, params.organizationId),
              eq(learningSessions.sessionType, 'remediation'),
              eq(learningSessions.status, 'completed'),
              isNotNull(learningSessions.remediationPlanId)
            )
          ),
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

    // 2. Remediation effectiveness with strict linked completed-session proof & MECE classification
    const completedRemediationSessionPlanIds = new Set<number>(
      orgCompletedRemediationSessions
        .map((s) => s.remediationPlanId)
        .filter((id): id is number => id !== null)
    );

    const remediationImpact = computeRemediationEffectiveness(
      filteredRemediations.map((r) => ({
        status: r.status,
        closureType: r.closureType,
        preScore: r.preScore !== null ? toNumber(r.preScore) : null,
        postScore: r.postScore !== null ? toNumber(r.postScore) : null,
        verificationScore: r.verificationScore !== null ? toNumber(r.verificationScore) : null,
        hasCompletedRemediationSession: completedRemediationSessionPlanIds.has(r.id),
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
            (LEGACY_OPEN_REMEDIATION_STATUSES as readonly string[]).includes(r.status)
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

const CLOSURE_TYPE_LABELS_AR: Record<string, string> = {
  remediation_completed: 'مكتمل بجلسة علاجية وقياس بعدي',
  remediation_and_verified: 'مكتمل علاجًا + تحقق إتقان مستقل',
  independent_verification_only: 'تحقق إتقان مستقل (دون جلسة علاجية)',
  manual_teacher_completed: 'إغلاق يدوي من المعلم (مستقل عن متوسط أثر العلاج)',
  dismissed_by_staff: 'مُلغاة من قبل المعلم/الإشراف',
};

function extractRubricScoresForPortfolio(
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

export async function getStudentHolisticImpactProfile(params: {
  organizationId: number;
  studentId: number;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<StudentHolisticImpactDto | null> {
  const orgId = assertValidOrganizationId(
    params.organizationId,
    'ملف الأثر التربوي الشمولي للطالب'
  );
  const identity = await resolveStudentIdentityByProfileId({
    organizationId: orgId,
    studentProfileId: params.studentId,
  });

  if (!identity) {
    return null;
  }

  // Strict server-side authorization within organization:
  // - Governance roles (platform_super_admin, organization_admin, academic_supervisor) have full org-wide access.
  // - Regular teacher is strictly isolated to students actively enrolled in their assigned classrooms in the same org.
  // - Parent is limited to their linked child; student is limited to themselves.
  const isGovernance =
    params.actorRole === 'platform_super_admin' ||
    params.actorRole === 'organization_admin' ||
    params.actorRole === 'academic_supervisor';

  let authorized = isGovernance;
  if (!authorized && params.actorRole === 'parent') {
    authorized = identity.guardianUserId === params.actorUserId;
  } else if (!authorized && params.actorRole === 'student') {
    authorized = identity.studentUserId === params.actorUserId;
  } else if (!authorized && params.actorRole === 'teacher') {
    const [teacherEnrollment] = await withDbRetry(() =>
      db
        .select({ id: enrollments.id })
        .from(enrollments)
        .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
        .innerJoin(teachers, eq(classrooms.teacherId, teachers.id))
        .where(
          and(
            eq(enrollments.organizationId, orgId),
            eq(enrollments.studentId, identity.studentProfileId),
            eq(enrollments.status, 'active'),
            eq(classrooms.organizationId, orgId),
            eq(teachers.organizationId, orgId),
            eq(teachers.userId, params.actorUserId)
          )
        )
        .limit(1)
    );
    authorized = Boolean(teacherEnrollment);
  }

  if (!authorized) {
    return null;
  }

  const studentProfileId = identity.studentProfileId;
  const studentUserId = identity.studentUserId;
  const { weekKey: currentWeekKey } = computeIsoWeekKey(new Date());

  const [
    profileMetaRows,
    orgMetaRows,
    classroomRows,
    orfRows,
    writingRows,
    planRows,
    masteryRows,
    sessionRows,
    assignmentSubRows,
    spacedRows,
    homeLogRows,
  ] = await Promise.all([
    withDbRetry(() =>
      db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, studentUserId))
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select({ classroomName: classrooms.name })
        .from(enrollments)
        .innerJoin(classrooms, eq(enrollments.classroomId, classrooms.id))
        .where(
          and(
            eq(enrollments.organizationId, orgId),
            eq(enrollments.studentId, studentProfileId),
            eq(enrollments.status, 'active')
          )
        )
        .limit(1)
    ),
    withDbRetry(() =>
      db
        .select()
        .from(oralFluencyAttempts)
        .where(
          and(
            eq(oralFluencyAttempts.organizationId, params.organizationId),
            eq(oralFluencyAttempts.studentUserId, studentUserId)
          )
        )
        .orderBy(desc(oralFluencyAttempts.createdAt))
        .limit(20)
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
            eq(writingSubmissions.organizationId, params.organizationId),
            eq(writingSubmissions.studentId, studentUserId)
          )
        )
        .orderBy(asc(writingSubmissions.createdAt))
        .limit(30)
    ),
    withDbRetry(() =>
      db
        .select({
          plan: remediationPlans,
          skillCode: skills.skillCode,
          skillTitle: skills.title,
          subjectNameAr: subjects.nameAr,
          batchTitle: interventionBatches.batchTitle,
          batchCreatedAt: interventionBatches.createdAt,
        })
        .from(remediationPlans)
        .innerJoin(skills, eq(remediationPlans.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .leftJoin(
          interventionBatches,
          and(
            eq(remediationPlans.interventionBatchId, interventionBatches.id),
            eq(interventionBatches.organizationId, params.organizationId)
          )
        )
        .where(
          and(
            eq(remediationPlans.organizationId, params.organizationId),
            eq(remediationPlans.studentId, studentProfileId)
          )
        )
        .orderBy(desc(remediationPlans.createdAt))
        .limit(25)
    ),
    withDbRetry(() =>
      db
        .select({
          skillId: studentSkillMastery.skillId,
          masteryScore: studentSkillMastery.masteryScore,
          confidenceLevel: studentSkillMastery.confidenceLevel,
          verificationStatus: studentSkillMastery.verificationStatus,
        })
        .from(studentSkillMastery)
        .where(
          and(
            eq(studentSkillMastery.organizationId, params.organizationId),
            eq(studentSkillMastery.studentId, studentProfileId)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          id: learningSessions.id,
          skillId: learningSessions.skillId,
          remediationPlanId: learningSessions.remediationPlanId,
          sessionType: learningSessions.sessionType,
          status: learningSessions.status,
        })
        .from(learningSessions)
        .where(
          and(
            eq(learningSessions.organizationId, params.organizationId),
            eq(learningSessions.studentId, studentProfileId)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          assignmentId: assignments.id,
          skillId: assignments.skillId,
          status: assignmentSubmissions.status,
        })
        .from(assignmentSubmissions)
        .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
        .where(
          and(
            eq(assignments.organizationId, params.organizationId),
            eq(assignmentSubmissions.studentId, studentProfileId)
          )
        )
    ),
    withDbRetry(() =>
      db
        .select({
          review: spacedRepetitionReviews,
          skillCode: skills.skillCode,
          skillTitle: skills.title,
        })
        .from(spacedRepetitionReviews)
        .innerJoin(skills, eq(spacedRepetitionReviews.skillId, skills.id))
        .where(
          and(
            eq(spacedRepetitionReviews.organizationId, params.organizationId),
            eq(spacedRepetitionReviews.studentId, studentProfileId)
          )
        )
        .orderBy(asc(spacedRepetitionReviews.dueAt))
    ),
    withDbRetry(() =>
      db
        .select()
        .from(parentHomeActivityLogs)
        .where(
          and(
            eq(parentHomeActivityLogs.organizationId, params.organizationId),
            eq(parentHomeActivityLogs.studentId, studentProfileId),
            eq(parentHomeActivityLogs.completed, true)
          )
        )
        .orderBy(desc(parentHomeActivityLogs.completedAt), desc(parentHomeActivityLogs.updatedAt))
        .limit(30)
    ),
  ]);

  // Resolve prerequisite skills referenced by plans (or primary required prerequisite from graph)
  const planPrereqIds = Array.from(
    new Set(
      planRows
        .map((p) => p.plan.prerequisiteSkillId)
        .filter((id): id is number => typeof id === 'number')
    )
  );
  const planSkillIds = Array.from(new Set(planRows.map((p) => p.plan.skillId)));

  const [explicitPrereqRows, graphPrereqRows] = await Promise.all([
    planPrereqIds.length > 0
      ? withDbRetry(() =>
          db
            .select({ id: skills.id, skillCode: skills.skillCode, title: skills.title })
            .from(skills)
            .where(inArray(skills.id, planPrereqIds))
        )
      : Promise.resolve([]),
    planSkillIds.length > 0
      ? withDbRetry(() =>
          db
            .select({
              skillId: skillPrerequisites.skillId,
              prereqId: skills.id,
              skillCode: skills.skillCode,
              title: skills.title,
            })
            .from(skillPrerequisites)
            .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
            .where(inArray(skillPrerequisites.skillId, planSkillIds))
        )
      : Promise.resolve([]),
  ]);

  const prereqById = new Map(explicitPrereqRows.map((r) => [r.id, r]));
  const graphPrereqBySkillId = new Map<number, { id: number; skillCode: string; title: string }>();
  for (const row of graphPrereqRows) {
    if (!graphPrereqBySkillId.has(row.skillId)) {
      graphPrereqBySkillId.set(row.skillId, {
        id: row.prereqId,
        skillCode: row.skillCode,
        title: row.title,
      });
    }
  }

  // 1. Oral Fluency Summary
  const grade = identity.gradeLevel ?? 5;
  const recommendedGradeBand: OralFluencyGradeBand =
    grade <= 3 ? '1-3' : grade <= 6 ? '4-6' : grade <= 9 ? '7-9' : '10-12';
  const stageNorm = ORF_STAGE_BENCHMARKS[recommendedGradeBand];

  const mappedOrfAttempts: OralFluencyAttemptDto[] = orfRows.map((row) => {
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
  });

  const latestOrf = mappedOrfAttempts[0] ?? null;
  const earliestOrf =
    mappedOrfAttempts.length >= 2 ? mappedOrfAttempts[mappedOrfAttempts.length - 1] : null;
  const bestWcpm =
    mappedOrfAttempts.length > 0 ? Math.max(...mappedOrfAttempts.map((a) => a.wcpm)) : null;

  // 2. Longitudinal Writing Portfolio (with first-vs-latest comparisonPair)
  const writingInputs: WritingPortfolioSubmissionInput[] = writingRows.map((row) => {
    const sub = row.submission;
    const localMetrics = (sub.localMetricsJson ?? {}) as { lexicalDiversityPct?: number };
    return {
      id: sub.id,
      promptTitle: row.promptTitle,
      genreLabelAr: row.genreLabelAr,
      draftText: sub.draftText,
      wordCount: sub.wordCount,
      lexicalDiversityPct: Number(localMetrics.lexicalDiversityPct ?? 0),
      status: sub.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
      effectiveScore: sub.finalApprovedScore ?? sub.aiPreliminaryScore ?? 0,
      criteriaScores: extractRubricScoresForPortfolio(sub),
      teacherFeedbackAr: sub.teacherFeedbackAr ?? null,
      createdAt: sub.createdAt.toISOString(),
    };
  });

  const writingPortfolio = buildLongitudinalWritingPortfolio({
    studentName: identity.fullName,
    gradeLevel: identity.gradeLevel,
    submissions: writingInputs,
  });

  // 3. Spaced Repetition Schedule
  const spacedRepetitionSchedule: StudentSpacedReviewItemDto[] = spacedRows.map((r) => ({
    id: r.review.id,
    skillId: r.review.skillId,
    skillCode: r.skillCode,
    skillTitle: r.skillTitle,
    intervalStage: r.review.intervalStage,
    intervalDays: r.review.intervalDays,
    dueAt: r.review.dueAt.toISOString(),
    lastReviewedAt: r.review.lastReviewedAt?.toISOString() ?? null,
    retentionScore: r.review.retentionScore,
    consecutivePasses: r.review.consecutivePasses,
    status: r.review.status,
  }));
  const spacedBySkillId = new Map(spacedRepetitionSchedule.map((sr) => [sr.skillId, sr]));

  // 4. Parent Home Activity Logs
  const allHomeLogs: StudentHomeActivityLogSummaryDto[] = homeLogRows.map((log) => ({
    id: log.id,
    weekKey: log.weekKey,
    activityTitleAr: log.activityTitleAr,
    targetSkillTitleAr: log.targetSkillTitleAr,
    engagementRating: log.engagementRating ?? null,
    parentNoteAr: log.parentNoteAr ?? null,
    completedAt: (log.completedAt ?? log.updatedAt).toISOString(),
  }));

  // 5. Mastery lookup + Unified Individual Intervention Impact Cards
  const masteryBySkillId = new Map(masteryRows.map((m) => [m.skillId, m]));

  const interventionCards: IndividualInterventionImpactCardDto[] = planRows.map((row) => {
    const p = row.plan;
    const mastery = masteryBySkillId.get(p.skillId);
    const prereq =
      (p.prerequisiteSkillId ? prereqById.get(p.prerequisiteSkillId) : null) ??
      graphPrereqBySkillId.get(p.skillId) ??
      null;

    const linkedSessions = sessionRows.filter(
      (s) => s.remediationPlanId === p.id || (s.skillId === p.skillId && s.sessionType === 'remediation')
    );
    const completedRemediationSessionsCount = linkedSessions.filter(
      (s) => s.status === 'completed'
    ).length;

    const relatedAssignments = assignmentSubRows.filter((a) => a.skillId === p.skillId);
    const completedAssignmentsCount = relatedAssignments.filter(
      (a) => a.status === 'submitted' || a.status === 'reviewed'
    ).length;

    const normalizedSkillTitle = row.skillTitle.trim();
    const matchedLogs = allHomeLogs.filter(
      (log) =>
        log.targetSkillTitleAr.includes(normalizedSkillTitle) ||
        normalizedSkillTitle.includes(log.targetSkillTitleAr.trim()) ||
        log.targetSkillTitleAr.includes(row.subjectNameAr)
    );

    const preScore = p.preScore !== null ? toNumber(p.preScore) : null;
    const postScore = p.postScore !== null ? toNumber(p.postScore) : null;
    const verificationScore = p.verificationScore !== null ? toNumber(p.verificationScore) : null;
    const remediationGain =
      preScore !== null && postScore !== null ? Math.round((postScore - preScore) * 10) / 10 : null;
    const verificationGain =
      preScore !== null && verificationScore !== null
        ? Math.round((verificationScore - preScore) * 10) / 10
        : null;

    const closureType = (p.closureType as RemediationClosureType | null) ?? null;
    const closureLabelAr = closureType
      ? CLOSURE_TYPE_LABELS_AR[closureType] ?? closureType
      : p.status === 'completed'
      ? 'مكتملة'
      : p.status === 'dismissed'
      ? 'مُلغاة'
      : 'قيد التنفيذ والمتابعة';

    return {
      planId: p.id,
      planType: p.planType as RemediationPlanType,
      status: p.status as ReadableRemediationStatus,
      createdAt: p.createdAt.toISOString(),
      completedAt: p.completedAt?.toISOString() ?? null,
      skill: {
        id: p.skillId,
        skillCode: row.skillCode,
        title: row.skillTitle,
        subjectNameAr: row.subjectNameAr,
        currentMasteryScore: mastery ? Math.round(toNumber(mastery.masteryScore)) : null,
        currentConfidenceLevel: mastery ? Math.round(toNumber(mastery.confidenceLevel)) : null,
        verificationStatus: mastery?.verificationStatus ?? null,
      },
      prerequisiteSkill: prereq
        ? { id: prereq.id, skillCode: prereq.skillCode, title: prereq.title }
        : null,
      triggerErrorType: p.triggerErrorType,
      interventionNotes: p.interventionNotes ?? null,
      schoolIntervention: {
        batchId: p.interventionBatchId ?? null,
        batchTitle: row.batchTitle ?? null,
        batchCreatedAt: row.batchCreatedAt?.toISOString() ?? null,
        linkedSessionsCount: linkedSessions.length,
        completedRemediationSessionsCount,
        relatedAssignmentsCount: relatedAssignments.length,
        completedAssignmentsCount,
      },
      homeActivities: {
        matchedCount: matchedLogs.length,
        totalStudentCompletedCount: allHomeLogs.length,
        recentMatchedLogs: (matchedLogs.length > 0 ? matchedLogs : allHomeLogs).slice(0, 4),
      },
      measurement: {
        preScore,
        preScoreSource: p.preScoreSource ?? null,
        postScore,
        remediationGain,
        verificationScore,
        verificationGain,
        verifiedAt: p.verifiedAt?.toISOString() ?? null,
        closureType,
        closureLabelAr,
        closureReason: p.closureReason ?? null,
      },
      spacedRepetition: {
        review: spacedBySkillId.get(p.skillId) ?? null,
        scheduleLadderDays: SPACED_REPETITION_STAGES,
      },
    };
  });

  return {
    student: {
      id: studentProfileId,
      userId: studentUserId,
      fullName: identity.fullName,
      email: profileMetaRows[0]?.email ?? '',
      gradeLevel: identity.gradeLevel,
      classroomName: classroomRows[0]?.classroomName ?? null,
      organizationId: orgId,
      organizationName: orgMetaRows[0]?.name ?? '',
      generatedAt: new Date().toISOString(),
    },
    oralFluency: {
      totalAttempts: mappedOrfAttempts.length,
      latestWcpm: latestOrf?.wcpm ?? null,
      bestWcpm,
      wcpmGrowthDelta:
        latestOrf && earliestOrf ? latestOrf.wcpm - earliestOrf.wcpm : null,
      latestAccuracyPct: latestOrf?.accuracyPct ?? null,
      recommendedGradeBand,
      stageLabelAr: stageNorm.labelAr,
      stageBenchmarkWcpm: stageNorm.benchmarkWcpm,
      benchmarkStatus: latestOrf?.benchmarkStatus ?? null,
      benchmarkLabelAr: latestOrf?.benchmarkLabelAr ?? null,
      disclaimerAr: ORF_BENCHMARK_DISCLAIMER_AR,
      recentAttempts: mappedOrfAttempts.slice(0, 6),
    },
    writingPortfolio,
    interventionCards,
    spacedRepetitionSchedule,
    homeActivitiesSummary: {
      totalCompletedCount: allHomeLogs.length,
      currentWeekCompletedCount: allHomeLogs.filter((l) => l.weekKey === currentWeekKey).length,
      recentLogs: allHomeLogs.slice(0, 8),
    },
  };
}

