import { and, asc, desc, eq, type SQL } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  aiFeedback,
  auditLogs,
  organizations,
  questions,
  skills,
  skillUnits,
  students,
  subjects,
  users,
} from '../db/schema.ts';
import { generateGeminiJson, generateGeminiText } from '../lib/geminiServer.ts';
import {
  AI_QUESTION_DRAFT_JSON_SCHEMA,
  AI_TUTOR_MODEL,
  buildQuestionDraftPrompt,
  buildStudentTutorPrompt,
  buildTeacherSummaryPrompt,
  canUseAiTutorInSession,
  validateAndNormalizeAiQuestionDraft,
  type AiDraftQuestionType,
  type AiFeedbackType,
} from '../shared/aiTutor.ts';
import type { SessionType } from '../shared/mastery.ts';
import type { UserRole } from '../shared/rbac.ts';
import type {
  AiFeedbackItemDto,
  AiFeedbackListResponseDto,
  AiQuestionDraftResponseDto,
  AiStudentExplainResponseDto,
  AiTeacherSummaryResponseDto,
} from '../shared/types.ts';
import { createQuestion } from './questionsRepository.ts';
import { getTeacherDashboard } from './teacherRepository.ts';

function isOrgWideAuditRole(role: UserRole): boolean {
  return (
    role === 'platform_super_admin' ||
    role === 'organization_admin' ||
    role === 'academic_supervisor'
  );
}

async function hydrateFeedbackById(id: number): Promise<AiFeedbackItemDto> {
  const [row] = await withDbRetry(() =>
    db
      .select({
        fb: aiFeedback,
        userName: users.fullName,
        skillCode: skills.skillCode,
        skillTitle: skills.title,
      })
      .from(aiFeedback)
      .leftJoin(users, eq(aiFeedback.userId, users.id))
      .leftJoin(skills, eq(aiFeedback.skillId, skills.id))
      .where(eq(aiFeedback.id, id))
      .limit(1)
  );

  if (!row) {
    throw new Error('تعذّر استرجاع سجل استجابة المرشد الذكي.');
  }

  return {
    id: row.fb.id,
    organizationId: row.fb.organizationId,
    userId: row.fb.userId,
    userName: row.userName ?? null,
    studentId: row.fb.studentId,
    skillId: row.fb.skillId,
    skillCode: row.skillCode ?? null,
    skillTitle: row.skillTitle ?? null,
    questionId: row.fb.questionId,
    feedbackType: row.fb.feedbackType as AiFeedbackType,
    responseText: row.fb.responseText,
    modelName: row.fb.modelName,
    qualityRating: row.fb.qualityRating,
    reportedIssue: row.fb.reportedIssue,
    createdAt: row.fb.createdAt.toISOString(),
  };
}

/**
 * Capability A: Student Rule Simplification, Hint, or Error Explanation
 * - Never permitted during independent `verification` sessions
 * - Never reveals raw answer keys
 * - Never alters grading or mastery status
 */
export async function generateStudentAiGuidance(input: {
  organizationId: number | null;
  actorUserId: number;
  actorRole: UserRole;
  skillId: number;
  questionId?: number | null;
  sessionType?: SessionType | null;
  feedbackType: 'hint' | 'explanation' | 'rule_simplification';
  errorType?: string | null;
  studentQuestion?: string | null;
  ipAddress?: string | null;
}): Promise<AiStudentExplainResponseDto> {
  if (!canUseAiTutorInSession(input.sessionType)) {
    throw new Error(
      'المرشد الذكي غير متاح أثناء اختبار التحقق المستقل لضمان نزاهة إثبات الإتقان.'
    );
  }

  const [skillRow] = await withDbRetry(() =>
    db
      .select({
        skill: skills,
        subjectNameAr: subjects.nameAr,
      })
      .from(skills)
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .where(eq(skills.id, input.skillId))
      .limit(1)
  );

  if (!skillRow) {
    throw new Error('المهارة المطلوبة غير موجودة.');
  }

  let questionText: string | null = null;
  if (input.questionId) {
    const [qRow] = await withDbRetry(() =>
      db
        .select({
          id: questions.id,
          questionText: questions.questionText,
          skillId: questions.skillId,
        })
        .from(questions)
        .where(eq(questions.id, input.questionId!))
        .limit(1)
    );
    if (qRow && qRow.skillId === input.skillId) {
      // Strictly pass only the stem text — NEVER answerKeyJson!
      questionText = qRow.questionText;
    }
  }

  let studentId: number | null = null;
  if (input.organizationId) {
    const [studentRow] = await withDbRetry(() =>
      db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.organizationId, input.organizationId!),
            eq(students.userId, input.actorUserId)
          )
        )
        .limit(1)
    );
    studentId = studentRow?.id ?? null;
  }

  const { systemInstruction, prompt } = buildStudentTutorPrompt({
    skillCode: skillRow.skill.skillCode,
    skillTitle: skillRow.skill.title,
    skillDescription: skillRow.skill.description,
    subjectNameAr: skillRow.subjectNameAr,
    explanationContent: skillRow.skill.explanationContent,
    commonErrors: skillRow.skill.commonErrorsJson ?? [],
    minGrade: skillRow.skill.minGrade,
    maxGrade: skillRow.skill.maxGrade,
    feedbackType: input.feedbackType,
    questionText,
    errorType: input.errorType,
    studentQuestion: input.studentQuestion,
  });

  const { text, modelName } = await generateGeminiText({
    prompt,
    systemInstruction,
    thinkingLevel: 'low',
  });

  let effectiveOrgId = input.organizationId;
  if (effectiveOrgId === null) {
    const [firstOrg] = await withDbRetry(() =>
      db.select({ id: organizations.id }).from(organizations).orderBy(asc(organizations.id)).limit(1)
    );
    effectiveOrgId = firstOrg?.id ?? null;
  }

  if (effectiveOrgId === null) {
    return {
      feedback: {
        id: 0,
        organizationId: null,
        userId: input.actorUserId,
        userName: null,
        studentId,
        skillId: input.skillId,
        skillCode: skillRow.skill.skillCode,
        skillTitle: skillRow.skill.title,
        questionId: input.questionId ?? null,
        feedbackType: input.feedbackType,
        responseText: text,
        modelName,
        qualityRating: null,
        reportedIssue: null,
        createdAt: new Date().toISOString(),
      },
    };
  }

  const [inserted] = await db
    .insert(aiFeedback)
    .values({
      organizationId: effectiveOrgId,
      userId: input.actorUserId,
      studentId,
      skillId: input.skillId,
      questionId: input.questionId ?? null,
      feedbackType: input.feedbackType,
      responseText: text,
      modelName,
      qualityRating: null,
      reportedIssue: null,
    })
    .returning({ id: aiFeedback.id });

  const feedback = await hydrateFeedbackById(inserted.id);
  return { feedback };
}

/**
 * Capability B: Teacher Classroom Diagnostic Summary
 * - Strictly scoped via `getTeacherDashboard` (teachers only see their own classrooms)
 */
export async function generateTeacherClassroomAiSummary(input: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  classroomId: number;
  ipAddress?: string | null;
}): Promise<AiTeacherSummaryResponseDto> {
  const dashboard = await getTeacherDashboard({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    classroomId: input.classroomId,
  });

  const classroom = dashboard.classrooms.find((c) => c.id === input.classroomId);
  if (!classroom) {
    throw new Error('الفصل المطلوب غير موجود أو لا يقع ضمن الفصول المصرح لك بها.');
  }

  const { systemInstruction, prompt } = buildTeacherSummaryPrompt({
    classroomName: classroom.name,
    gradeLevel: classroom.gradeLevel,
    studentsCount: dashboard.summary.studentsCount,
    studentsNeedingIntervention: dashboard.summary.studentsNeedingIntervention,
    averageMasteryScore: dashboard.summary.averageMasteryScore,
    verifiedSkillsTotal: dashboard.summary.verifiedSkillsTotal,
    activeRemediationPlansCount: dashboard.summary.activeRemediationPlansCount,
    topSkillGaps: dashboard.skillGaps.slice(0, 5).map((g) => ({
      skillCode: g.skillCode,
      skillTitle: g.skillTitle,
      averageMasteryScore: g.averageMasteryScore,
      foundationNeededCount: g.foundationNeededCount,
      dominantErrorType: g.dominantErrorType,
    })),
    topErrorPatterns: dashboard.errorPatterns.slice(0, 4),
  });

  const { text, modelName } = await generateGeminiText({
    prompt,
    systemInstruction,
    thinkingLevel: 'low',
  });

  const [inserted] = await db
    .insert(aiFeedback)
    .values({
      organizationId: input.organizationId,
      userId: input.actorUserId,
      studentId: null,
      skillId: dashboard.skillGaps[0]?.skillId ?? null,
      questionId: null,
      feedbackType: 'teacher_summary',
      responseText: text,
      modelName,
      qualityRating: null,
      reportedIssue: null,
    })
    .returning({ id: aiFeedback.id });

  await db.insert(auditLogs).values({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'ai.teacher_summary.generated',
    resourceType: 'classroom',
    resourceId: String(classroom.id),
    metadataJson: {
      classroomName: classroom.name,
      feedbackId: inserted.id,
      modelName,
    },
    ipAddress: input.ipAddress ?? null,
  });

  const feedback = await hydrateFeedbackById(inserted.id);
  return {
    classroomId: classroom.id,
    classroomName: classroom.name,
    feedback,
  };
}

/**
 * Capability C: AI Question Draft Generator with Mandatory Human Review Gate
 * - Strictly saves as `aiGenerated: true`, `reviewStatus: 'pending_review'`, `publishStatus: 'draft'`
 * - Supports targeting either a specific skillId OR a skill unit (distributing across its micro-skills)
 */
export async function generateAiQuestionDraft(input: {
  skillId?: number | null;
  unitId?: number | null;
  questionType: AiDraftQuestionType;
  difficultyLevel: number;
  gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
  count?: number;
  topicHint?: string | null;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<AiQuestionDraftResponseDto> {
  const targetCount = Math.min(3, Math.max(1, Math.round(input.count ?? 1)));

  let unitTitle: string | null = null;
  let targetSkillRows: Array<{
    skill: typeof skills.$inferSelect;
    subjectNameAr: string;
  }> = [];

  if (input.skillId) {
    const [skillRow] = await withDbRetry(() =>
      db
        .select({
          skill: skills,
          subjectNameAr: subjects.nameAr,
        })
        .from(skills)
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(eq(skills.id, input.skillId!))
        .limit(1)
    );
    if (!skillRow) {
      throw new Error('المهارة المحددة لتوليد السؤال غير موجودة.');
    }
    targetSkillRows = [skillRow];
  } else if (input.unitId) {
    const unitSkills = await withDbRetry(() =>
      db
        .select({
          skill: skills,
          subjectNameAr: subjects.nameAr,
        })
        .from(skills)
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(eq(skills.unitId, input.unitId!))
        .orderBy(skills.unitOrder, skills.id)
    );
    if (unitSkills.length === 0) {
      throw new Error('الوحدة المحددة لا تحتوي على مهارات مرتبطة لتوليد الأسئلة.');
    }
    const regularSkills = unitSkills.filter((r) => !r.skill.isUnitMasteryExam);
    targetSkillRows = regularSkills.length > 0 ? regularSkills : unitSkills;
    const [unitRow] = await withDbRetry(() =>
      db
        .select({ title: skillUnits.title })
        .from(skillUnits)
        .where(eq(skillUnits.id, input.unitId!))
        .limit(1)
    );
    unitTitle = unitRow?.title ?? null;
  } else {
    throw new Error('يرجى تحديد مهارة أو وحدة دراسية لتوليد مسودة السؤال.');
  }

  const createdQuestions = [];
  let lastModelName: string = AI_TUTOR_MODEL;

  for (let idx = 0; idx < targetCount; idx += 1) {
    const skillRow = targetSkillRows[idx % targetSkillRows.length];
    const variationHint =
      targetCount > 1
        ? [
            input.topicHint?.trim() || '',
            `هذا السؤال رقم ${idx + 1} من ${targetCount}؛ احرص على تنويع المثال والجملة عن الأسئلة الأخرى.`,
          ]
            .filter(Boolean)
            .join(' ')
        : input.topicHint?.trim() || null;

    const { systemInstruction, prompt } = buildQuestionDraftPrompt({
      skillCode: skillRow.skill.skillCode,
      skillTitle: skillRow.skill.title,
      skillDescription: skillRow.skill.description,
      subjectNameAr: skillRow.subjectNameAr,
      unitTitle,
      topicHint: variationHint,
      explanationContent: skillRow.skill.explanationContent,
      questionType: input.questionType,
      difficultyLevel: input.difficultyLevel,
      gradeBand: input.gradeBand,
    });

    const { data, modelName } = await generateGeminiJson<unknown>({
      prompt,
      systemInstruction,
      schema: AI_QUESTION_DRAFT_JSON_SCHEMA as unknown as Record<string, unknown>,
    });
    lastModelName = modelName;

    const normalized = validateAndNormalizeAiQuestionDraft(data, {
      questionType: input.questionType,
      difficultyLevel: input.difficultyLevel,
      gradeBand: input.gradeBand,
    });

    const createdQuestion = await createQuestion({
      skillId: skillRow.skill.id,
      questionText: normalized.questionText,
      questionType: normalized.questionType,
      difficultyLevel: normalized.difficultyLevel,
      answerKeyJson: normalized.answerKeyJson,
      explanation: normalized.explanation,
      rationaleCorrect: normalized.rationaleCorrect,
      commonWrongReasons: normalized.commonWrongReasons,
      expectedErrorType: normalized.expectedErrorType,
      hints: normalized.hints,
      expectedTimeSec: normalized.expectedTimeSec,
      gradeBand: normalized.gradeBand,
      rubricJson: null,
      aiGenerated: true,
      options: normalized.options,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      ipAddress: input.ipAddress ?? null,
    });

    await db.insert(auditLogs).values({
      organizationId: null,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: 'ai.question_draft.generated',
      resourceType: 'question',
      resourceId: String(createdQuestion.id),
      metadataJson: {
        skillCode: skillRow.skill.skillCode,
        unitId: input.unitId ?? skillRow.skill.unitId ?? null,
        questionType: input.questionType,
        difficultyLevel: input.difficultyLevel,
        gradeBand: input.gradeBand,
        modelName,
        reviewStatus: createdQuestion.reviewStatus,
        publishStatus: createdQuestion.publishStatus,
      },
      ipAddress: input.ipAddress ?? null,
    });

    createdQuestions.push(createdQuestion);
  }

  return {
    question: createdQuestions[0],
    questions: createdQuestions,
    modelName: lastModelName,
  };
}

/**
 * Capability D1: List AI Feedback History & Quality Metrics
 * - Students and teachers only see their own interactions
 * - Academic Supervisors, Org Admins, and Platform Super Admins see org-wide history
 */
export async function listAiFeedbackHistory(input: {
  organizationId: number | null;
  actorUserId: number;
  actorRole: UserRole;
  feedbackType?: AiFeedbackType | 'all';
  limit?: number;
}): Promise<AiFeedbackListResponseDto> {
  const canSeeOrgWide = isOrgWideAuditRole(input.actorRole) && input.organizationId !== null;
  const conditions: SQL[] = [];

  if (canSeeOrgWide) {
    conditions.push(eq(aiFeedback.organizationId, input.organizationId!));
  } else {
    conditions.push(eq(aiFeedback.userId, input.actorUserId));
    if (input.organizationId !== null) {
      conditions.push(eq(aiFeedback.organizationId, input.organizationId));
    }
  }

  if (input.feedbackType && input.feedbackType !== 'all') {
    conditions.push(eq(aiFeedback.feedbackType, input.feedbackType));
  }

  const rows = await withDbRetry(() =>
    db
      .select({
        fb: aiFeedback,
        userName: users.fullName,
        skillCode: skills.skillCode,
        skillTitle: skills.title,
      })
      .from(aiFeedback)
      .leftJoin(users, eq(aiFeedback.userId, users.id))
      .leftJoin(skills, eq(aiFeedback.skillId, skills.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(aiFeedback.createdAt))
      .limit(input.limit ?? 40)
  );

  const items: AiFeedbackItemDto[] = rows.map((row) => ({
    id: row.fb.id,
    organizationId: row.fb.organizationId,
    userId: row.fb.userId,
    userName: row.userName ?? null,
    studentId: row.fb.studentId,
    skillId: row.fb.skillId,
    skillCode: row.skillCode ?? null,
    skillTitle: row.skillTitle ?? null,
    questionId: row.fb.questionId,
    feedbackType: row.fb.feedbackType as AiFeedbackType,
    responseText: row.fb.responseText,
    modelName: row.fb.modelName,
    qualityRating: row.fb.qualityRating,
    reportedIssue: row.fb.reportedIssue,
    createdAt: row.fb.createdAt.toISOString(),
  }));

  const rated = items.filter((i) => typeof i.qualityRating === 'number');
  const averageRating =
    rated.length > 0
      ? Number(
          (
            rated.reduce((sum, item) => sum + (item.qualityRating ?? 0), 0) / rated.length
          ).toFixed(1)
        )
      : null;

  const byType = {
    rule_simplification: 0,
    explanation: 0,
    hint: 0,
    teacher_summary: 0,
  };
  for (const item of items) {
    if (item.feedbackType in byType) {
      byType[item.feedbackType] += 1;
    }
  }

  return {
    scope: canSeeOrgWide ? 'organization' : 'personal',
    summary: {
      totalInteractions: items.length,
      ratedCount: rated.length,
      averageRating,
      reportedIssuesCount: items.filter((i) => Boolean(i.reportedIssue?.trim())).length,
      byType,
    },
    items,
  };
}

/**
 * Capability D2: Rate AI Response Quality & Report Pedagogical/Linguistic Issue
 */
export async function rateAiFeedbackItem(input: {
  feedbackId: number;
  organizationId: number | null;
  actorUserId: number;
  actorRole: UserRole;
  qualityRating: number;
  reportedIssue?: string | null;
}): Promise<AiFeedbackItemDto> {
  const [existing] = await withDbRetry(() =>
    db.select().from(aiFeedback).where(eq(aiFeedback.id, input.feedbackId)).limit(1)
  );

  if (!existing) {
    throw new Error('سجل الاستجابة الذكية غير موجود.');
  }

  const isOwner = existing.userId === input.actorUserId;
  const isSameOrgAdmin =
    isOrgWideAuditRole(input.actorRole) &&
    (input.actorRole === 'platform_super_admin' ||
      (existing.organizationId !== null && existing.organizationId === input.organizationId));

  if (!isOwner && !isSameOrgAdmin) {
    throw new Error('لا تملك صلاحية تقييم أو مراجعة هذه الاستجابة.');
  }

  const cleanedIssue = input.reportedIssue?.trim() || null;

  await db
    .update(aiFeedback)
    .set({
      qualityRating: input.qualityRating,
      reportedIssue: cleanedIssue,
    })
    .where(eq(aiFeedback.id, input.feedbackId));

  return hydrateFeedbackById(input.feedbackId);
}
