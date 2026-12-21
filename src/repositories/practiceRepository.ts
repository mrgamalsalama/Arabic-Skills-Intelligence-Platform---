import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  auditLogs,
  classrooms,
  enrollments,
  learningSessions,
  organizationMembers,
  questionOptions,
  questions,
  remediationPlans,
  skillPrerequisites,
  skills,
  studentResponses,
  studentSkillMastery,
  students,
  subjects,
  teachers,
  users,
} from '../db/schema.ts';
import { evaluateStudentResponse, type QuestionRubric } from '../shared/grading.ts';
import {
  calculateSkillMasteryMetrics,
  computeNextDifficulty,
  diagnoseErrorPattern,
  evaluateVerificationSessionPass,
  sanitizeQuestionForStudent,
  type AdaptiveResponseSignal,
  type MasteryStatus,
  type SessionType,
  type StudentSafeQuestionPayload,
} from '../shared/mastery.ts';
import type { QuestionType } from '../shared/questions.ts';
import {
  pickNonRepeatingAdaptiveQuestion,
  type StudentQuestionHistoryEntry,
} from '../shared/questionBankQa.ts';
import {
  checkSkillUnitSequentialAccess,
  getUnitSkillPoolForExam,
} from './skillUnitsRepository.ts';
import { ensureDefaultSkillUnitsSeeded } from './skillUnitsSeed.ts';
import {
  issueUnitMasteryCertificateIfEligible,
  scheduleSpacedRepetitionForMastery,
} from './competitiveRepository.ts';
import {
  computeAssignmentSubmissionUpdate,
  type AssignmentStatus,
  type SubmissionStatus,
} from '../shared/teacherAnalytics.ts';
import type {
  PracticeDashboardDto,
  PracticeSessionStateDto,
  PracticeSubmitResultDto,
  RecentLearningSessionDto,
  RemediationPlanDto,
  SkillMasteryCriteria,
  StudentAssignmentItemDto,
  StudentSkillMasteryItemDto,
} from '../shared/types.ts';

function normalizeCriteria(raw: Record<string, unknown> | null | undefined): SkillMasteryCriteria {
  return {
    minMasteryScore: Number(raw?.minMasteryScore ?? 85),
    minAttempts: Number(raw?.minAttempts ?? 4),
    minQuestionTypes: Number(raw?.minQuestionTypes ?? 2),
    verificationRequired: raw?.verificationRequired !== false,
  };
}

/**
 * Ensures a tenant-scoped `students` profile row exists for an authorized student
 * (or platform_super_admin previewing/testing the live adaptive learning engine).
 */
export async function ensureStudentProfileForOrg(params: {
  organizationId: number;
  userId: number;
  isPlatformSuperAdmin: boolean;
}): Promise<{ studentId: number; gradeLevel: number }> {
  const { organizationId, userId, isPlatformSuperAdmin } = params;

  const [existing] = await db
    .select({ id: students.id, gradeLevel: students.gradeLevel })
    .from(students)
    .where(and(eq(students.organizationId, organizationId), eq(students.userId, userId)))
    .limit(1);

  if (existing) {
    return { studentId: existing.id, gradeLevel: existing.gradeLevel };
  }

  let [member] = await db
    .select({ id: organizationMembers.id, role: organizationMembers.role, status: organizationMembers.status })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId)
      )
    )
    .limit(1);

  if (!member) {
    if (!isPlatformSuperAdmin) {
      throw new Error('لا توجد عضوية فعالة لك داخل هذه المؤسسة.');
    }
    await db
      .insert(organizationMembers)
      .values({
        organizationId,
        userId,
        role: 'organization_admin',
        status: 'active',
      })
      .onConflictDoNothing();

    [member] = await db
      .select({ id: organizationMembers.id, role: organizationMembers.role, status: organizationMembers.status })
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, userId)
        )
      )
      .limit(1);
  }

  if (!member) {
    throw new Error('تعذّر تجهيز ملف المتدرب داخل المؤسسة.');
  }

  await db
    .insert(students)
    .values({
      organizationId,
      userId,
      memberId: member.id,
      gradeLevel: 6,
      primaryTrack: 'micro_skills',
    })
    .onConflictDoNothing();

  const [created] = await db
    .select({ id: students.id, gradeLevel: students.gradeLevel })
    .from(students)
    .where(and(eq(students.organizationId, organizationId), eq(students.userId, userId)))
    .limit(1);

  if (!created) {
    throw new Error('تعذّر إنشاء ملف الطالب التدريبي.');
  }

  return { studentId: created.id, gradeLevel: created.gradeLevel };
}

async function selectAdaptiveQuestionForSession(params: {
  organizationId?: number;
  studentId?: number;
  skillId: number;
  skillIdsPool?: number[];
  coveredSkillIds?: number[];
  targetDifficulty: number;
  excludeQuestionIds: number[];
  hintsAllowed: boolean;
}): Promise<StudentSafeQuestionPayload | null> {
  const {
    organizationId,
    studentId,
    skillId,
    skillIdsPool,
    coveredSkillIds = [],
    targetDifficulty,
    excludeQuestionIds,
    hintsAllowed,
  } = params;

  const isMultiSkillExam = Array.isArray(skillIdsPool) && skillIdsPool.length > 1;
  const targetSkillIds = isMultiSkillExam ? skillIdsPool : [skillId];
  const skillFilter = isMultiSkillExam
    ? inArray(questions.skillId, targetSkillIds)
    : eq(questions.skillId, skillId);

  const pool = await db
    .select()
    .from(questions)
    .where(
      and(
        skillFilter,
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    )
    .orderBy(asc(questions.difficultyLevel), asc(questions.id));

  if (pool.length === 0) return null;

  // Cross-session non-repeating history: load all prior responses by this student on questions in this pool
  const historyByQuestionId = new Map<number, StudentQuestionHistoryEntry>();
  if (organizationId && studentId) {
    const poolIds = pool.map((q) => q.id);
    const priorRows = await db
      .select({
        questionId: studentResponses.questionId,
        isCorrect: studentResponses.isCorrect,
        createdAt: studentResponses.createdAt,
      })
      .from(studentResponses)
      .where(
        and(
          eq(studentResponses.organizationId, organizationId),
          eq(studentResponses.studentId, studentId),
          inArray(studentResponses.questionId, poolIds)
        )
      )
      .orderBy(asc(studentResponses.createdAt), asc(studentResponses.id));

    for (const row of priorRows) {
      const prev = historyByQuestionId.get(row.questionId);
      const seenMs = row.createdAt ? new Date(row.createdAt).getTime() : 0;
      historyByQuestionId.set(row.questionId, {
        questionId: row.questionId,
        seenCount: (prev?.seenCount ?? 0) + 1,
        lastSeenAtMs: Math.max(prev?.lastSeenAtMs ?? 0, seenMs),
        lastWasCorrect: Boolean(row.isCorrect),
      });
    }
  }

  const chosen = pickNonRepeatingAdaptiveQuestion({
    pool,
    excludeInCurrentSessionIds: excludeQuestionIds,
    historyByQuestionId,
    targetDifficulty,
    isMultiSkillExam,
    coveredSkillIds,
  });

  if (!chosen) return null;

  const opts = await db
    .select({
      optionKey: questionOptions.optionKey,
      optionText: questionOptions.optionText,
      sortOrder: questionOptions.sortOrder,
    })
    .from(questionOptions)
    .where(eq(questionOptions.questionId, chosen.id))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  return sanitizeQuestionForStudent({
    id: chosen.id,
    skillId: chosen.skillId,
    questionText: chosen.questionText,
    questionType: chosen.questionType as QuestionType,
    difficultyLevel: chosen.difficultyLevel,
    expectedTimeSec: chosen.expectedTimeSec,
    gradeBand: chosen.gradeBand,
    hints: chosen.hintsJson ?? [],
    answerKeyJson: chosen.answerKeyJson ?? {},
    rubricJson: chosen.rubricJson ?? null,
    options: opts,
    hintsAllowed,
  });
}

export async function getStudentPracticeDashboard(params: {
  organizationId: number;
  studentId: number;
}): Promise<PracticeDashboardDto> {
  const { organizationId, studentId } = params;
  await ensureDefaultSkillUnitsSeeded();

  try {
    const [publishedSkills, questionCounts, prereqLinks, masteryRows, remRows, sessionRows] =
      await Promise.all([
        db
          .select({
            skill: skills,
            subject: subjects,
          })
          .from(skills)
          .innerJoin(subjects, eq(skills.subjectId, subjects.id))
          .where(eq(skills.publishStatus, 'published'))
          .orderBy(asc(subjects.sortOrder), asc(skills.skillCode)),

        db
          .select({
            skillId: questions.skillId,
            count: sql<number>`count(*)::int`,
          })
          .from(questions)
          .where(
            and(
              eq(questions.reviewStatus, 'approved'),
              eq(questions.publishStatus, 'published')
            )
          )
          .groupBy(questions.skillId),

        db
          .select({
            skillId: skillPrerequisites.skillId,
            prereqId: skills.id,
            prereqCode: skills.skillCode,
            prereqTitle: skills.title,
          })
          .from(skillPrerequisites)
          .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
          .orderBy(asc(skillPrerequisites.id)),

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
          .select({
            plan: remediationPlans,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
          })
          .from(remediationPlans)
          .innerJoin(skills, eq(remediationPlans.skillId, skills.id))
          .where(
            and(
              eq(remediationPlans.organizationId, organizationId),
              eq(remediationPlans.studentId, studentId),
              inArray(remediationPlans.status, ['active', 'in_progress'])
            )
          )
          .orderBy(desc(remediationPlans.createdAt))
          .limit(10),

        db
          .select({
            session: learningSessions,
            skillCode: skills.skillCode,
            skillTitle: skills.title,
          })
          .from(learningSessions)
          .innerJoin(skills, eq(learningSessions.skillId, skills.id))
          .where(
            and(
              eq(learningSessions.organizationId, organizationId),
              eq(learningSessions.studentId, studentId)
            )
          )
          .orderBy(desc(learningSessions.startedAt))
          .limit(8),
      ]);

    // Phase 5: Load active/closed assignments for the student's enrolled classrooms
    const studentEnrollments = await withDbRetry(() =>
      db
        .select({ classroomId: enrollments.classroomId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.organizationId, organizationId),
            eq(enrollments.studentId, studentId),
            eq(enrollments.status, 'active')
          )
        )
    );
    const enrolledClassroomIds = studentEnrollments.map((e) => e.classroomId);
    let studentAssignments: StudentAssignmentItemDto[] = [];

    if (enrolledClassroomIds.length > 0) {
      const classroomAssignRows = await withDbRetry(() =>
        db
          .select({
            assignment: assignments,
            classroomName: classrooms.name,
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
          .where(
            and(
              eq(assignments.organizationId, organizationId),
              inArray(assignments.classroomId, enrolledClassroomIds),
              inArray(assignments.status, ['active', 'closed'])
            )
          )
          .orderBy(desc(assignments.createdAt))
      );

      if (classroomAssignRows.length > 0) {
        const aIds = classroomAssignRows.map((r) => r.assignment.id);
        await db
          .insert(assignmentSubmissions)
          .values(
            aIds.map((assignmentId) => ({
              organizationId,
              assignmentId,
              studentId,
              status: 'not_started',
            }))
          )
          .onConflictDoNothing();

        const subRows = await db
          .select()
          .from(assignmentSubmissions)
          .where(
            and(
              eq(assignmentSubmissions.organizationId, organizationId),
              eq(assignmentSubmissions.studentId, studentId),
              inArray(assignmentSubmissions.assignmentId, aIds)
            )
          );
        const subMap = new Map(subRows.map((s) => [s.assignmentId, s]));
        const nowMs = Date.now();

        studentAssignments = classroomAssignRows.map((r) => {
          const sub = subMap.get(r.assignment.id);
          const subStatus = (sub?.status as SubmissionStatus) ?? 'not_started';
          const isOverdue = Boolean(
            r.assignment.status === 'active' &&
              r.assignment.dueAt &&
              r.assignment.dueAt.getTime() < nowMs &&
              subStatus !== 'submitted' &&
              subStatus !== 'reviewed'
          );

          return {
            assignmentId: r.assignment.id,
            submissionId: sub?.id ?? 0,
            classroomId: r.assignment.classroomId,
            classroomName: r.classroomName,
            teacherName: r.teacherName,
            skillId: r.assignment.skillId,
            skillCode: r.skillCode,
            skillTitle: r.skillTitle,
            subjectNameAr: r.subjectNameAr,
            title: r.assignment.title,
            instructions: r.assignment.instructions,
            targetMasteryScore: r.assignment.targetMasteryScore,
            dueAt: r.assignment.dueAt ? r.assignment.dueAt.toISOString() : null,
            assignmentStatus: r.assignment.status as AssignmentStatus,
            submissionStatus: subStatus,
            achievedScore: sub?.achievedScore ? Math.round(Number(sub.achievedScore)) : null,
            submittedAt: sub?.submittedAt ? sub.submittedAt.toISOString() : null,
            isOverdue,
          };
        });
      }
    }

    const qCountMap = new Map(questionCounts.map((r) => [r.skillId, r.count]));
    const masteryMap = new Map(masteryRows.map((m) => [m.skillId, m]));
    const skillLookup = new Map(publishedSkills.map((s) => [s.skill.id, s.skill]));

    const firstPrereqMap = new Map<number, { id: number; skillCode: string; title: string }>();
    for (const p of prereqLinks) {
      if (!firstPrereqMap.has(p.skillId)) {
        firstPrereqMap.set(p.skillId, {
          id: p.prereqId,
          skillCode: p.prereqCode,
          title: p.prereqTitle,
        });
      }
    }

    const skillItems: StudentSkillMasteryItemDto[] = publishedSkills.map(({ skill, subject }) => {
      const m = masteryMap.get(skill.id);
      return {
        skillId: skill.id,
        skillCode: skill.skillCode,
        title: skill.title,
        description: skill.description,
        subjectCode: subject.code,
        subjectNameAr: subject.nameAr,
        minGrade: skill.minGrade,
        maxGrade: skill.maxGrade,
        publishedQuestionCount: qCountMap.get(skill.id) ?? 0,
        masteryScore: m ? Math.round(Number(m.masteryScore)) : 0,
        confidenceLevel: m ? Math.round(Number(m.confidenceLevel)) : 0,
        attemptsCount: m?.attemptsCount ?? 0,
        correctCount: m?.correctCount ?? 0,
        verificationStatus: (m?.verificationStatus as MasteryStatus) ?? 'unverified',
        verifiedAt: m?.verifiedAt ? m.verifiedAt.toISOString() : null,
        lastPracticeAt: m?.lastPracticeAt ? m.lastPracticeAt.toISOString() : null,
        nextReviewAt: m?.nextReviewAt ? m.nextReviewAt.toISOString() : null,
        prerequisiteSkill: firstPrereqMap.get(skill.id) ?? null,
      };
    });

    // Sort skills so actionable/richly populated ones appear first cleanly
    skillItems.sort((a, b) => b.publishedQuestionCount - a.publishedQuestionCount);

    const remediationDtos: RemediationPlanDto[] = remRows.map(({ plan, skillCode, skillTitle }) => {
      const preSkill = plan.prerequisiteSkillId ? skillLookup.get(plan.prerequisiteSkillId) : null;
      return {
        id: plan.id,
        skillId: plan.skillId,
        skillCode,
        skillTitle,
        prerequisiteSkillId: plan.prerequisiteSkillId,
        prerequisiteSkillCode: preSkill?.skillCode ?? null,
        prerequisiteSkillTitle: preSkill?.title ?? null,
        triggerErrorType: plan.triggerErrorType,
        status: plan.status,
        interventionNotes: plan.interventionNotes,
        preScore: plan.preScore ? Math.round(Number(plan.preScore)) : null,
        postScore: plan.postScore ? Math.round(Number(plan.postScore)) : null,
        createdAt: plan.createdAt.toISOString(),
      };
    });

    const recentSessions: RecentLearningSessionDto[] = sessionRows.map(
      ({ session, skillCode, skillTitle }) => {
        const sJson = session.summaryJson ?? {};
        return {
          id: session.id,
          skillId: session.skillId,
          skillCode,
          skillTitle,
          sessionType: session.sessionType as SessionType,
          status: session.status,
          currentDifficulty: session.currentDifficulty,
          answeredCount: Number(sJson.answeredCount ?? 0),
          correctCount: Number(sJson.correctCount ?? 0),
          averageScore: Number(sJson.averageScore ?? 0),
          verificationPassed:
            typeof sJson.verificationPassed === 'boolean' ? sJson.verificationPassed : undefined,
          startedAt: session.startedAt.toISOString(),
          completedAt: session.completedAt ? session.completedAt.toISOString() : null,
        };
      }
    );

    const verifiedCount = skillItems.filter((s) => s.verificationStatus === 'verified').length;
    const candidateCount = skillItems.filter((s) => s.verificationStatus === 'candidate').length;
    const inProgressCount = skillItems.filter((s) => s.verificationStatus === 'in_progress').length;
    const foundationNeededCount = skillItems.filter(
      (s) => s.verificationStatus === 'foundation_needed'
    ).length;
    const totalAttempts = skillItems.reduce((sum, s) => sum + s.attemptsCount, 0);
    const totalCorrect = skillItems.reduce((sum, s) => sum + s.correctCount, 0);
    const overallAccuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;

    // Next recommended action priority:
    // 1. Active remediation plan (prerequisite or skill itself)
    // 2. Candidate skill ready for independent verification test
    // 3. In-progress skill with published questions
    // 4. Flagship unverified skill with richest adaptive question pool
    let recommendedAction: PracticeDashboardDto['recommendedAction'] = null;
    if (remediationDtos.length > 0) {
      const rem = remediationDtos[0];
      const targetId =
        rem.prerequisiteSkillId && (qCountMap.get(rem.prerequisiteSkillId) ?? 0) > 0
          ? rem.prerequisiteSkillId
          : rem.skillId;
      const targetSkill = skillItems.find((s) => s.skillId === targetId);
      if (targetSkill && targetSkill.publishedQuestionCount > 0) {
        recommendedAction = {
          skillId: targetSkill.skillId,
          skillCode: targetSkill.skillCode,
          skillTitle: targetSkill.title,
          sessionType: 'remediation',
          reasonAr:
            rem.interventionNotes ||
            'خطة تأسيس علاجية موجهة لمعالجة الأخطاء المتكررة وبناء الثقة في القاعدة.',
        };
      }
    }
    if (!recommendedAction) {
      const candidate = skillItems.find(
        (s) => s.verificationStatus === 'candidate' && s.publishedQuestionCount >= 1
      );
      if (candidate) {
        recommendedAction = {
          skillId: candidate.skillId,
          skillCode: candidate.skillCode,
          skillTitle: candidate.title,
          sessionType: 'verification',
          reasonAr: `بلغت درجة إتقانك ${candidate.masteryScore}%! حان وقت اختبار التحقق المستقل لإثبات الإتقان رسميًا.`,
        };
      }
    }
    if (!recommendedAction) {
      const pendingAssignment = studentAssignments.find(
        (a) =>
          a.assignmentStatus === 'active' &&
          a.submissionStatus !== 'submitted' &&
          a.submissionStatus !== 'reviewed' &&
          (qCountMap.get(a.skillId) ?? 0) > 0
      );
      if (pendingAssignment) {
        recommendedAction = {
          skillId: pendingAssignment.skillId,
          skillCode: pendingAssignment.skillCode,
          skillTitle: pendingAssignment.skillTitle,
          sessionType: 'practice',
          reasonAr: `لديك واجب مهاري نشط من المعلم «${pendingAssignment.teacherName}»: ${pendingAssignment.title} (الهدف ${pendingAssignment.targetMasteryScore}%).`,
        };
      }
    }
    if (!recommendedAction) {
      const nextSkill =
        skillItems.find(
          (s) => s.verificationStatus === 'in_progress' && s.publishedQuestionCount >= 1
        ) ??
        skillItems.find(
          (s) => s.verificationStatus === 'unverified' && s.publishedQuestionCount >= 3
        ) ??
        skillItems.find((s) => s.publishedQuestionCount >= 1);

      if (nextSkill) {
        recommendedAction = {
          skillId: nextSkill.skillId,
          skillCode: nextSkill.skillCode,
          skillTitle: nextSkill.title,
          sessionType: 'practice',
          reasonAr:
            nextSkill.attemptsCount > 0
              ? 'استكمل تدريبك التكيفي على هذه المهارة للوصول إلى مرحلة التحقق المستقل.'
              : 'مهارة تأسيسية جاهزة بمجموعة أسئلة متدرجة الصعوبة لتجربة المحرّك التكيفي.',
        };
      }
    }

    return {
      studentId,
      organizationId,
      summary: {
        verifiedCount,
        candidateCount,
        inProgressCount,
        foundationNeededCount,
        totalPublishedSkills: skillItems.length,
        totalAttempts,
        overallAccuracy,
        activeRemediationCount: remediationDtos.length,
      },
      recommendedAction,
      skills: skillItems,
      remediationPlans: remediationDtos,
      recentSessions,
      studentAssignments,
    };
  } catch (error) {
    console.error('Failed to load student practice dashboard:', error);
    throw new Error('تعذّر تحميل مساحة التدريب التكيفي.', { cause: error });
  }
}

export class UnitLockedError extends Error {
  readonly statusCode = 403;
  readonly requiredUnitId: number | null;
  readonly requiredUnitTitle: string | null;

  constructor(
    message: string,
    requiredUnitId: number | null = null,
    requiredUnitTitle: string | null = null
  ) {
    super(message);
    this.name = 'UnitLockedError';
    this.requiredUnitId = requiredUnitId;
    this.requiredUnitTitle = requiredUnitTitle;
  }
}

export async function startLearningSession(params: {
  organizationId: number;
  studentId: number;
  skillId: number;
  sessionType: SessionType;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<{
  session: PracticeSessionStateDto;
  currentQuestion: StudentSafeQuestionPayload;
  mastery: {
    masteryScore: number;
    confidenceLevel: number;
    attemptsCount: number;
    correctCount: number;
    verificationStatus: MasteryStatus;
  };
}> {
  const { organizationId, studentId, skillId, sessionType, actorUserId, actorRole, ipAddress } =
    params;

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
    throw new Error('المهارة المطلوبة غير موجودة أو غير منشورة للتدريب بعد.');
  }

  const sequentialAccess = await checkSkillUnitSequentialAccess({
    organizationId,
    actorUserId,
    actorRole,
    skillId,
  });
  if (!sequentialAccess.unlocked) {
    throw new UnitLockedError(
      sequentialAccess.reasonAr,
      sequentialAccess.requiredUnitId,
      sequentialAccess.requiredUnitTitle
    );
  }

  const isUnitMasteryExam = Boolean(skillRow.skill.isUnitMasteryExam && skillRow.skill.unitId);
  const effectiveSessionType: SessionType = isUnitMasteryExam ? 'verification' : sessionType;
  const skillIdsPool =
    isUnitMasteryExam && skillRow.skill.unitId
      ? await getUnitSkillPoolForExam(skillRow.skill.unitId)
      : [skillId];

  const availablePool = await db
    .select({ id: questions.id })
    .from(questions)
    .where(
      and(
        skillIdsPool.length > 1
          ? inArray(questions.skillId, skillIdsPool)
          : eq(questions.skillId, skillId),
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    );

  if (availablePool.length === 0) {
    throw new Error('لا توجد أسئلة معتمدة ومنشورة لهذه المهارة في بنك الأسئلة حاليًا.');
  }

  const [existingMastery] = await db
    .select()
    .from(studentSkillMastery)
    .where(
      and(
        eq(studentSkillMastery.organizationId, organizationId),
        eq(studentSkillMastery.studentId, studentId),
        eq(studentSkillMastery.skillId, skillId)
      )
    )
    .limit(1);

  const startingDifficulty =
    effectiveSessionType === 'remediation'
      ? 1
      : effectiveSessionType === 'verification'
      ? 3
      : effectiveSessionType === 'enrichment'
      ? 4
      : existingMastery && Number(existingMastery.masteryScore) >= 75
      ? 3
      : 2;

  const targetQuestionCount = isUnitMasteryExam
    ? Math.min(8, availablePool.length)
    : effectiveSessionType === 'verification'
    ? Math.min(4, availablePool.length)
    : Math.min(5, availablePool.length);

  const hintsAllowed = effectiveSessionType !== 'verification';

  const firstQuestion = await selectAdaptiveQuestionForSession({
    organizationId,
    studentId,
    skillId,
    skillIdsPool: isUnitMasteryExam ? skillIdsPool : undefined,
    coveredSkillIds: [],
    targetDifficulty: startingDifficulty,
    excludeQuestionIds: [],
    hintsAllowed,
  });

  if (!firstQuestion) {
    throw new Error('تعذّر اختيار السؤال الأول للجلسة.');
  }

  const [inserted] = await db
    .insert(learningSessions)
    .values({
      organizationId,
      studentId,
      skillId,
      sessionType: effectiveSessionType,
      status: 'active',
      currentDifficulty: firstQuestion.difficultyLevel,
      summaryJson: {
        answeredCount: 0,
        correctCount: 0,
        averageScore: 0,
        targetQuestionCount,
        isUnitMasteryExam,
      },
    })
    .returning();

  await db.insert(auditLogs).values({
    organizationId,
    actorUserId,
    actorRole,
    action: 'practice.session_started',
    resourceType: 'learning_session',
    resourceId: String(inserted.id),
    metadataJson: {
      skillCode: skillRow.skill.skillCode,
      sessionType: effectiveSessionType,
      targetQuestionCount,
      isUnitMasteryExam,
    },
    ipAddress: ipAddress ?? null,
  });

  return {
    session: {
      id: inserted.id,
      organizationId: inserted.organizationId,
      studentId: inserted.studentId,
      skillId: inserted.skillId,
      skillCode: skillRow.skill.skillCode,
      skillTitle: skillRow.skill.title,
      subjectNameAr: skillRow.subjectNameAr,
      sessionType: effectiveSessionType,
      status: 'active',
      currentDifficulty: inserted.currentDifficulty,
      answeredCount: 0,
      correctCount: 0,
      targetQuestionCount,
      averageScore: 0,
      startedAt: inserted.startedAt.toISOString(),
      completedAt: null,
    },
    currentQuestion: firstQuestion,
    mastery: {
      masteryScore: existingMastery ? Math.round(Number(existingMastery.masteryScore)) : 0,
      confidenceLevel: existingMastery ? Math.round(Number(existingMastery.confidenceLevel)) : 0,
      attemptsCount: existingMastery?.attemptsCount ?? 0,
      correctCount: existingMastery?.correctCount ?? 0,
      verificationStatus: (existingMastery?.verificationStatus as MasteryStatus) ?? 'unverified',
    },
  };
}

export async function getProgressiveHintForSession(params: {
  organizationId: number;
  studentId: number;
  sessionId: number;
  questionId: number;
  hintIndex: number;
}): Promise<{ hintText: string; hintIndex: number; totalHintsCount: number }> {
  const { organizationId, studentId, sessionId, questionId, hintIndex } = params;

  const [session] = await db
    .select()
    .from(learningSessions)
    .where(
      and(
        eq(learningSessions.id, sessionId),
        eq(learningSessions.organizationId, organizationId),
        eq(learningSessions.studentId, studentId)
      )
    )
    .limit(1);

  if (!session || session.status !== 'active') {
    throw new Error('جلسة التدريب غير نشطة أو غير مصرح بها.');
  }

  if (session.sessionType === 'verification') {
    throw new Error('التلميحات غير متاحة أثناء اختبار التحقق المستقل من الإتقان.');
  }

  const [q] = await db
    .select({
      id: questions.id,
      skillId: questions.skillId,
      hintsJson: questions.hintsJson,
    })
    .from(questions)
    .where(
      and(
        eq(questions.id, questionId),
        eq(questions.skillId, session.skillId),
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    )
    .limit(1);

  if (!q) {
    throw new Error('السؤال غير مرتبط بهذه الجلسة.');
  }

  const hints = q.hintsJson ?? [];
  if (hintIndex < 0 || hintIndex >= hints.length) {
    throw new Error('لا تتوفر تلميحات إضافية لهذا السؤال.');
  }

  return {
    hintText: hints[hintIndex],
    hintIndex,
    totalHintsCount: hints.length,
  };
}

export async function submitSessionAnswer(params: {
  organizationId: number;
  studentId: number;
  sessionId: number;
  questionId: number;
  idempotencyKey: string;
  submittedAnswer: Record<string, unknown>;
  hintsUsedCount: number;
  responseTimeMs?: number | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<PracticeSubmitResultDto> {
  const {
    organizationId,
    studentId,
    sessionId,
    questionId,
    idempotencyKey,
    submittedAnswer,
    hintsUsedCount,
    responseTimeMs,
    actorUserId,
    actorRole,
    ipAddress,
  } = params;

  // 1. Validate session ownership & active status
  const [sessionRow] = await db
    .select({
      session: learningSessions,
      skill: skills,
      subjectNameAr: subjects.nameAr,
    })
    .from(learningSessions)
    .innerJoin(skills, eq(learningSessions.skillId, skills.id))
    .innerJoin(subjects, eq(skills.subjectId, subjects.id))
    .where(
      and(
        eq(learningSessions.id, sessionId),
        eq(learningSessions.organizationId, organizationId),
        eq(learningSessions.studentId, studentId)
      )
    )
    .limit(1);

  if (!sessionRow) {
    throw new Error('جلسة التدريب غير موجودة أو لا تنتمي إلى حسابك.');
  }

  const { session, skill, subjectNameAr } = sessionRow;
  const sessionType = session.sessionType as SessionType;
  const hintsAllowed = sessionType !== 'verification';
  const effectiveHintsCount = hintsAllowed ? Math.max(0, hintsUsedCount) : 0;

  // 2. Load question + options from DB (single source of truth for grading)
  const isUnitMasteryExam = Boolean(skill.isUnitMasteryExam && skill.unitId);
  const unitSkillPool =
    isUnitMasteryExam && skill.unitId ? await getUnitSkillPoolForExam(skill.unitId) : [session.skillId];

  const [q] = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.id, questionId),
        unitSkillPool.length > 1
          ? inArray(questions.skillId, unitSkillPool)
          : eq(questions.skillId, session.skillId),
        eq(questions.reviewStatus, 'approved'),
        eq(questions.publishStatus, 'published')
      )
    )
    .limit(1);

  if (!q) {
    throw new Error('السؤال غير موجود ضمن هذه المهارة.');
  }

  const qOpts = await db
    .select()
    .from(questionOptions)
    .where(eq(questionOptions.questionId, q.id))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  // 3. Deterministic server-side grading
  const evaluation = evaluateStudentResponse({
    questionType: q.questionType as QuestionType,
    answerKey: q.answerKeyJson ?? {},
    options: qOpts,
    expectedErrorType: q.expectedErrorType,
    rubric: (q.rubricJson as QuestionRubric | null) ?? null,
    submittedAnswer,
  });

  // 4. Idempotent response persistence
  const [existingIdempotent] = await db
    .select()
    .from(studentResponses)
    .where(eq(studentResponses.idempotencyKey, idempotencyKey))
    .limit(1);

  if (!existingIdempotent) {
    if (session.status !== 'active') {
      throw new Error('تم إنهاء هذه الجلسة بالفعل ولا يمكن إرسال إجابات جديدة إليها.');
    }

    await db.insert(studentResponses).values({
      organizationId,
      sessionId: session.id,
      studentId,
      skillId: skill.id,
      questionId: q.id,
      idempotencyKey,
      submittedAnswerJson: submittedAnswer,
      isCorrect: evaluation.isCorrect,
      scoreAwarded: String(evaluation.scoreAwarded),
      errorType: evaluation.detectedErrorType,
      hintsUsedCount: effectiveHintsCount,
      responseTimeMs: responseTimeMs ?? null,
    });
  }

  // 5. Load all responses for this session and for this student+skill
  const [sessionRespRows, allSkillRespRows, prereqRows, existingMasteryRows] = await Promise.all([
    db
      .select({
        resp: studentResponses,
        questionSkillId: questions.skillId,
        difficultyLevel: questions.difficultyLevel,
        questionType: questions.questionType,
        expectedTimeSec: questions.expectedTimeSec,
      })
      .from(studentResponses)
      .innerJoin(questions, eq(studentResponses.questionId, questions.id))
      .where(eq(studentResponses.sessionId, session.id))
      .orderBy(asc(studentResponses.createdAt), asc(studentResponses.id)),

    db
      .select({
        resp: studentResponses,
        difficultyLevel: questions.difficultyLevel,
        questionType: questions.questionType,
        expectedTimeSec: questions.expectedTimeSec,
        sType: learningSessions.sessionType,
      })
      .from(studentResponses)
      .innerJoin(questions, eq(studentResponses.questionId, questions.id))
      .innerJoin(learningSessions, eq(studentResponses.sessionId, learningSessions.id))
      .where(
        and(
          eq(studentResponses.organizationId, organizationId),
          eq(studentResponses.studentId, studentId),
          eq(studentResponses.skillId, skill.id)
        )
      )
      .orderBy(asc(studentResponses.createdAt), asc(studentResponses.id)),

    db
      .select({
        id: skills.id,
        skillCode: skills.skillCode,
        title: skills.title,
      })
      .from(skillPrerequisites)
      .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
      .where(eq(skillPrerequisites.skillId, skill.id))
      .orderBy(asc(skillPrerequisites.id))
      .limit(1),

    db
      .select()
      .from(studentSkillMastery)
      .where(
        and(
          eq(studentSkillMastery.organizationId, organizationId),
          eq(studentSkillMastery.studentId, studentId),
          eq(studentSkillMastery.skillId, skill.id)
        )
      )
      .limit(1),
  ]);

  const sessionSignals: AdaptiveResponseSignal[] = sessionRespRows.map((r) => ({
    isCorrect: r.resp.isCorrect,
    scoreAwarded: Number(r.resp.scoreAwarded),
    difficultyLevel: r.difficultyLevel,
    questionType: r.questionType,
    hintsUsedCount: r.resp.hintsUsedCount,
    errorType: r.resp.errorType,
    sessionType,
    responseTimeMs: r.resp.responseTimeMs,
    expectedTimeSec: r.expectedTimeSec,
  }));

  const allSkillSignals: AdaptiveResponseSignal[] = allSkillRespRows.map((r) => ({
    isCorrect: r.resp.isCorrect,
    scoreAwarded: Number(r.resp.scoreAwarded),
    difficultyLevel: r.difficultyLevel,
    questionType: r.questionType,
    hintsUsedCount: r.resp.hintsUsedCount,
    errorType: r.resp.errorType,
    sessionType: r.sType,
    responseTimeMs: r.resp.responseTimeMs,
    expectedTimeSec: r.expectedTimeSec,
  }));

  const answeredQuestionIds = sessionRespRows.map((r) => r.resp.questionId);
  const answeredCount = sessionRespRows.length;
  const sessionCorrectCount = sessionRespRows.filter((r) => r.resp.isCorrect).length;
  const sessionAvgScore =
    answeredCount > 0
      ? Math.round(
          sessionRespRows.reduce((sum, r) => sum + Number(r.resp.scoreAwarded), 0) / answeredCount
        )
      : 0;

  const targetQuestionCount = Number(session.summaryJson?.targetQuestionCount ?? 4);

  // 6. Adaptive Difficulty adjustment
  const adaptiveStep = computeNextDifficulty({
    currentDifficulty: session.currentDifficulty,
    sessionType,
    recentSessionResponses: sessionSignals,
  });

  // 7. Determine next unseen question or session completion
  let nextQuestion: StudentSafeQuestionPayload | null = null;
  if (answeredCount < targetQuestionCount) {
    const coveredSkillIds = sessionRespRows.map((r) => r.questionSkillId);
    nextQuestion = await selectAdaptiveQuestionForSession({
      organizationId,
      studentId,
      skillId: skill.id,
      skillIdsPool: isUnitMasteryExam ? unitSkillPool : undefined,
      coveredSkillIds,
      targetDifficulty: adaptiveStep.nextDifficulty,
      excludeQuestionIds: answeredQuestionIds,
      hintsAllowed,
    });
  }

  const isCompleted = nextQuestion === null;
  let verificationPassed: boolean | undefined;
  let verificationSummaryAr: string | undefined;

  if (isCompleted && sessionType === 'verification') {
    const vCheck = evaluateVerificationSessionPass({
      sessionResponses: sessionSignals,
      targetQuestionCount,
    });
    verificationPassed = vCheck.passed;
    verificationSummaryAr = vCheck.reasonAr;
  }

  // 8. Recompute Verified Mastery state & persist in student_skill_mastery
  const prevMastery = existingMasteryRows[0] ?? null;
  const criteria = normalizeCriteria(skill.masteryCriteriaJson);
  const masteryMetrics = calculateSkillMasteryMetrics({
    responses: allSkillSignals,
    criteria,
    previousStatus: (prevMastery?.verificationStatus as MasteryStatus) ?? 'unverified',
    verificationSessionPassed: verificationPassed === true,
  });

  const now = new Date();
  const nextReviewDate = new Date(now.getTime() + masteryMetrics.nextReviewDays * 86_400_000);
  const verifiedAtVal =
    masteryMetrics.verificationStatus === 'verified'
      ? prevMastery?.verifiedAt ?? now
      : prevMastery?.verifiedAt ?? null;

  await db
    .insert(studentSkillMastery)
    .values({
      organizationId,
      studentId,
      skillId: skill.id,
      masteryScore: String(masteryMetrics.masteryScore),
      confidenceLevel: String(masteryMetrics.confidenceLevel),
      attemptsCount: masteryMetrics.attemptsCount,
      correctCount: masteryMetrics.correctCount,
      verificationStatus: masteryMetrics.verificationStatus,
      verifiedAt: verifiedAtVal,
      lastPracticeAt: now,
      nextReviewAt: nextReviewDate,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        studentSkillMastery.organizationId,
        studentSkillMastery.studentId,
        studentSkillMastery.skillId,
      ],
      set: {
        masteryScore: String(masteryMetrics.masteryScore),
        confidenceLevel: String(masteryMetrics.confidenceLevel),
        attemptsCount: masteryMetrics.attemptsCount,
        correctCount: masteryMetrics.correctCount,
        verificationStatus: masteryMetrics.verificationStatus,
        verifiedAt: verifiedAtVal,
        lastPracticeAt: now,
        nextReviewAt: nextReviewDate,
        updatedAt: now,
      },
    });

  // 9. Error Diagnosis & Targeted Remediation Plan Trigger
  const primaryPrereq = prereqRows[0] ?? null;
  const diagnosis = diagnoseErrorPattern({
    recentResponses: allSkillSignals,
    hasPrerequisiteSkill: primaryPrereq !== null,
  });

  let remediationTriggered: PracticeSubmitResultDto['remediationTriggered'] = null;

  // Complete existing active remediation plans if student achieved strong mastery in remediation or verification
  if (
    isCompleted &&
    (sessionType === 'remediation' || verificationPassed === true) &&
    sessionAvgScore >= 75
  ) {
    await db
      .update(remediationPlans)
      .set({
        status: 'completed',
        postScore: String(masteryMetrics.masteryScore),
        completedAt: now,
      })
      .where(
        and(
          eq(remediationPlans.organizationId, organizationId),
          eq(remediationPlans.studentId, studentId),
          eq(remediationPlans.skillId, skill.id),
          inArray(remediationPlans.status, ['active', 'in_progress'])
        )
      );
  } else if (
    !evaluation.isCorrect &&
    diagnosis.shouldTriggerRemediation &&
    diagnosis.dominantErrorType
  ) {
    // Check if an active remediation plan already exists for this skill
    const [existingPlan] = await db
      .select()
      .from(remediationPlans)
      .where(
        and(
          eq(remediationPlans.organizationId, organizationId),
          eq(remediationPlans.studentId, studentId),
          eq(remediationPlans.skillId, skill.id),
          inArray(remediationPlans.status, ['active', 'in_progress'])
        )
      )
      .limit(1);

    const linkedPrereqId =
      diagnosis.recommendPrerequisiteReview && primaryPrereq ? primaryPrereq.id : null;

    if (existingPlan) {
      await db
        .update(remediationPlans)
        .set({
          triggerErrorType: diagnosis.dominantErrorType,
          prerequisiteSkillId: linkedPrereqId ?? existingPlan.prerequisiteSkillId,
          interventionNotes: diagnosis.guidanceAr ?? existingPlan.interventionNotes,
        })
        .where(eq(remediationPlans.id, existingPlan.id));

      remediationTriggered = {
        id: existingPlan.id,
        triggerErrorType: diagnosis.dominantErrorType,
        guidanceAr:
          diagnosis.guidanceAr ||
          'تم تحديث خطتك العلاجية الموجهة لدعم هذه المهارة بخطوات ميسرة.',
        prerequisiteSkill: linkedPrereqId && primaryPrereq ? primaryPrereq : null,
      };
    } else {
      const [insertedPlan] = await db
        .insert(remediationPlans)
        .values({
          organizationId,
          studentId,
          skillId: skill.id,
          prerequisiteSkillId: linkedPrereqId,
          triggerErrorType: diagnosis.dominantErrorType,
          status: 'active',
          interventionNotes: diagnosis.guidanceAr,
          preScore: String(masteryMetrics.masteryScore),
        })
        .returning();

      remediationTriggered = {
        id: insertedPlan.id,
        triggerErrorType: insertedPlan.triggerErrorType,
        guidanceAr:
          diagnosis.guidanceAr ||
          'أنشأ النظام خطة تأسيسية قصيرة لمعالجة هذا النمط من الأخطاء بسهولة.',
        prerequisiteSkill: linkedPrereqId && primaryPrereq ? primaryPrereq : null,
      };
    }
  }

  // 10. Update learning_sessions record
  const nextStatus = isCompleted ? 'completed' : 'active';
  const summaryJson: Record<string, unknown> = {
    answeredCount,
    correctCount: sessionCorrectCount,
    averageScore: sessionAvgScore,
    targetQuestionCount,
    ...(verificationPassed !== undefined ? { verificationPassed } : {}),
    ...(verificationSummaryAr ? { verificationSummaryAr } : {}),
  };

  await db
    .update(learningSessions)
    .set({
      status: nextStatus,
      currentDifficulty: nextQuestion ? nextQuestion.difficultyLevel : adaptiveStep.nextDifficulty,
      summaryJson,
      completedAt: isCompleted ? now : null,
    })
    .where(eq(learningSessions.id, session.id));

  // 10b. Phase 5: Automatically synchronize any active classroom assignments matching this skill
  const studentClassroomRows = await db
    .select({ classroomId: enrollments.classroomId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.organizationId, organizationId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, 'active')
      )
    );

  if (studentClassroomRows.length > 0) {
    const matchingAssignments = await db
      .select({
        id: assignments.id,
        targetMasteryScore: assignments.targetMasteryScore,
      })
      .from(assignments)
      .where(
        and(
          eq(assignments.organizationId, organizationId),
          eq(assignments.skillId, skill.id),
          eq(assignments.status, 'active'),
          inArray(
            assignments.classroomId,
            studentClassroomRows.map((c) => c.classroomId)
          )
        )
      );

    for (const assign of matchingAssignments) {
      const [existingSub] = await db
        .select()
        .from(assignmentSubmissions)
        .where(
          and(
            eq(assignmentSubmissions.assignmentId, assign.id),
            eq(assignmentSubmissions.studentId, studentId)
          )
        )
        .limit(1);

      const syncResult = computeAssignmentSubmissionUpdate({
        currentStatus: (existingSub?.status as SubmissionStatus) ?? 'not_started',
        previousBestScore: existingSub?.achievedScore ? Number(existingSub.achievedScore) : null,
        targetMasteryScore: assign.targetMasteryScore,
        sessionAverageScore: sessionAvgScore,
        skillMasteryScore: masteryMetrics.masteryScore,
        sessionCompleted: isCompleted,
      });

      await db
        .insert(assignmentSubmissions)
        .values({
          organizationId,
          assignmentId: assign.id,
          studentId,
          sessionId: session.id,
          status: syncResult.nextStatus,
          achievedScore: String(syncResult.achievedScore),
          submittedAt: syncResult.shouldStampSubmittedAt ? now : null,
        })
        .onConflictDoUpdate({
          target: [assignmentSubmissions.assignmentId, assignmentSubmissions.studentId],
          set: {
            sessionId: session.id,
            status: syncResult.nextStatus,
            achievedScore: String(syncResult.achievedScore),
            ...(syncResult.shouldStampSubmittedAt ? { submittedAt: now } : {}),
          },
        });
    }
  }

  if (masteryMetrics.verificationStatus === 'verified') {
    try {
      await scheduleSpacedRepetitionForMastery({
        organizationId,
        studentId,
        skillId: skill.id,
        unitId: skill.unitId ?? null,
      });
      if (skill.unitId) {
        await issueUnitMasteryCertificateIfEligible({
          organizationId,
          studentId,
          unitId: skill.unitId,
          masteryScoreOverride: Math.round(masteryMetrics.masteryScore),
        });
      }
    } catch (hookError) {
      console.error('Competitive suite post-mastery hook error:', hookError);
    }
  }

  if (isCompleted) {
    await db.insert(auditLogs).values({
      organizationId,
      actorUserId,
      actorRole,
      action:
        sessionType === 'verification'
          ? 'practice.verification_completed'
          : 'practice.session_completed',
      resourceType: 'learning_session',
      resourceId: String(session.id),
      metadataJson: {
        skillCode: skill.skillCode,
        sessionType,
        answeredCount,
        averageScore: sessionAvgScore,
        verificationStatus: masteryMetrics.verificationStatus,
        verificationPassed,
      },
      ipAddress: ipAddress ?? null,
    });
  }

  return {
    evaluation: {
      isCorrect: evaluation.isCorrect,
      scoreAwarded: evaluation.scoreAwarded,
      detectedErrorType: evaluation.detectedErrorType,
      feedbackAr: evaluation.feedbackAr,
      explanation: q.explanation,
      rationaleCorrect: q.rationaleCorrect,
      requiresHumanReview: evaluation.requiresHumanReview,
      rubricBreakdown: evaluation.rubricBreakdown,
    },
    adaptiveStep: {
      previousDifficulty: session.currentDifficulty,
      nextDifficulty: adaptiveStep.nextDifficulty,
      direction: adaptiveStep.direction,
      reasonAr: adaptiveStep.reasonAr,
    },
    mastery: {
      masteryScore: masteryMetrics.masteryScore,
      confidenceLevel: masteryMetrics.confidenceLevel,
      attemptsCount: masteryMetrics.attemptsCount,
      correctCount: masteryMetrics.correctCount,
      verificationStatus: masteryMetrics.verificationStatus,
      verifiedNow: masteryMetrics.verifiedNow,
    },
    remediationTriggered,
    session: {
      id: session.id,
      organizationId: session.organizationId,
      studentId: session.studentId,
      skillId: session.skillId,
      skillCode: skill.skillCode,
      skillTitle: skill.title,
      subjectNameAr,
      sessionType,
      status: nextStatus,
      currentDifficulty: nextQuestion ? nextQuestion.difficultyLevel : adaptiveStep.nextDifficulty,
      answeredCount,
      correctCount: sessionCorrectCount,
      targetQuestionCount,
      averageScore: sessionAvgScore,
      verificationPassed,
      verificationSummaryAr,
      startedAt: session.startedAt.toISOString(),
      completedAt: isCompleted ? now.toISOString() : null,
    },
    nextQuestion,
  };
}

export async function completeSessionEarly(params: {
  organizationId: number;
  studentId: number;
  sessionId: number;
}): Promise<void> {
  const { organizationId, studentId, sessionId } = params;
  await db
    .update(learningSessions)
    .set({
      status: 'completed',
      completedAt: new Date(),
    })
    .where(
      and(
        eq(learningSessions.id, sessionId),
        eq(learningSessions.organizationId, organizationId),
        eq(learningSessions.studentId, studentId),
        eq(learningSessions.status, 'active')
      )
    );
}
