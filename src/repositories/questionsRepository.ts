import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  questionOptions,
  questions,
  skills,
  subjects,
  users,
} from '../db/schema.ts';
import {
  canPublishQuestion,
  type ErrorType,
  type GradeBand,
  type QuestionPublishStatus,
  type QuestionReviewStatus,
  type QuestionType,
} from '../shared/questions.ts';
import type {
  QuestionDto,
  QuestionOptionDto,
  QuestionsSummaryDto,
} from '../shared/types.ts';

export interface QuestionOptionWriteInput {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType?: string | null;
  feedbackText?: string | null;
  sortOrder?: number;
}

export interface ListQuestionsFilters {
  subjectCode?: string;
  unitId?: number;
  skillId?: number;
  questionType?: string;
  difficultyLevel?: number;
  reviewStatus?: string;
  publishStatus?: string;
  gradeBand?: string;
  aiGenerated?: boolean;
  q?: string;
  onlyApprovedPublished: boolean;
}

async function hydrateOptions(
  questionIds: number[]
): Promise<Map<number, QuestionOptionDto[]>> {
  const map = new Map<number, QuestionOptionDto[]>();
  if (questionIds.length === 0) return map;

  const optionRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, questionIds))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  for (const opt of optionRows) {
    const dto: QuestionOptionDto = {
      id: opt.id,
      optionKey: opt.optionKey,
      optionText: opt.optionText,
      isCorrect: opt.isCorrect,
      distractorErrorType: opt.distractorErrorType,
      feedbackText: opt.feedbackText,
      sortOrder: opt.sortOrder,
    };
    const arr = map.get(opt.questionId);
    if (arr) arr.push(dto);
    else map.set(opt.questionId, [dto]);
  }
  return map;
}

export async function listQuestions(filters: ListQuestionsFilters): Promise<QuestionDto[]> {
  try {
    const conditions = [];

    if (filters.onlyApprovedPublished) {
      conditions.push(eq(questions.reviewStatus, 'approved'));
      conditions.push(eq(questions.publishStatus, 'published'));
    } else {
      if (filters.reviewStatus && filters.reviewStatus !== 'all') {
        conditions.push(eq(questions.reviewStatus, filters.reviewStatus));
      }
      if (filters.publishStatus && filters.publishStatus !== 'all') {
        conditions.push(eq(questions.publishStatus, filters.publishStatus));
      }
    }

    if (filters.subjectCode && filters.subjectCode !== 'all') {
      conditions.push(eq(subjects.code, filters.subjectCode.toUpperCase()));
    }
    if (filters.unitId !== undefined) {
      conditions.push(eq(skills.unitId, filters.unitId));
    }
    if (filters.skillId !== undefined) {
      conditions.push(eq(questions.skillId, filters.skillId));
    }
    if (filters.questionType && filters.questionType !== 'all') {
      conditions.push(eq(questions.questionType, filters.questionType));
    }
    if (filters.difficultyLevel !== undefined) {
      conditions.push(eq(questions.difficultyLevel, filters.difficultyLevel));
    }
    if (filters.gradeBand && filters.gradeBand !== 'all') {
      conditions.push(eq(questions.gradeBand, filters.gradeBand));
    }
    if (filters.aiGenerated !== undefined) {
      conditions.push(eq(questions.aiGenerated, filters.aiGenerated));
    }
    if (filters.q && filters.q.trim().length > 0) {
      const pattern = `%${filters.q.trim()}%`;
      conditions.push(
        or(
          ilike(questions.questionText, pattern),
          ilike(skills.skillCode, pattern),
          ilike(skills.title, pattern)
        )
      );
    }

    const rows = await db
      .select({
        question: questions,
        skill: skills,
        subject: subjects,
        reviewerName: users.fullName,
      })
      .from(questions)
      .innerJoin(skills, eq(questions.skillId, skills.id))
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .leftJoin(users, eq(questions.reviewedByUserId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(questions.updatedAt), desc(questions.id))
      .limit(200);

    const optionsMap = await hydrateOptions(rows.map((r) => r.question.id));

    return rows.map(({ question, skill, subject, reviewerName }) => ({
      id: question.id,
      skillId: question.skillId,
      unitId: skill.unitId ?? null,
      skillCode: skill.skillCode,
      skillTitle: skill.title,
      subjectCode: subject.code,
      subjectNameAr: subject.nameAr,
      organizationId: question.organizationId,
      questionText: question.questionText,
      questionType: question.questionType,
      difficultyLevel: question.difficultyLevel,
      answerKeyJson: question.answerKeyJson ?? {},
      explanation: question.explanation,
      rationaleCorrect: question.rationaleCorrect,
      commonWrongReasons: question.commonWrongReasonsJson ?? [],
      expectedErrorType: question.expectedErrorType,
      hints: question.hintsJson ?? [],
      expectedTimeSec: question.expectedTimeSec,
      gradeBand: question.gradeBand,
      rubricJson: question.rubricJson ?? null,
      aiGenerated: question.aiGenerated,
      reviewStatus: question.reviewStatus,
      reviewedByUserId: question.reviewedByUserId,
      reviewedByName: reviewerName ?? null,
      publishStatus: question.publishStatus,
      version: question.version,
      options: optionsMap.get(question.id) ?? [],
      createdAt: question.createdAt.toISOString(),
      updatedAt: question.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list questions:', error);
    throw new Error('تعذّر تحميل بنك الأسئلة.', { cause: error });
  }
}

export async function getQuestionById(
  questionId: number,
  onlyApprovedPublished: boolean
): Promise<QuestionDto | null> {
  try {
    const rows = await db
      .select({
        question: questions,
        skill: skills,
        subject: subjects,
        reviewerName: users.fullName,
      })
      .from(questions)
      .innerJoin(skills, eq(questions.skillId, skills.id))
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .leftJoin(users, eq(questions.reviewedByUserId, users.id))
      .where(eq(questions.id, questionId))
      .limit(1);

    if (!rows[0]) return null;
    const { question, skill, subject, reviewerName } = rows[0];

    if (
      onlyApprovedPublished &&
      (question.reviewStatus !== 'approved' || question.publishStatus !== 'published')
    ) {
      return null;
    }

    const optionsMap = await hydrateOptions([question.id]);

    return {
      id: question.id,
      skillId: question.skillId,
      skillCode: skill.skillCode,
      skillTitle: skill.title,
      subjectCode: subject.code,
      subjectNameAr: subject.nameAr,
      organizationId: question.organizationId,
      questionText: question.questionText,
      questionType: question.questionType,
      difficultyLevel: question.difficultyLevel,
      answerKeyJson: question.answerKeyJson ?? {},
      explanation: question.explanation,
      rationaleCorrect: question.rationaleCorrect,
      commonWrongReasons: question.commonWrongReasonsJson ?? [],
      expectedErrorType: question.expectedErrorType,
      hints: question.hintsJson ?? [],
      expectedTimeSec: question.expectedTimeSec,
      gradeBand: question.gradeBand,
      rubricJson: question.rubricJson ?? null,
      aiGenerated: question.aiGenerated,
      reviewStatus: question.reviewStatus,
      reviewedByUserId: question.reviewedByUserId,
      reviewedByName: reviewerName ?? null,
      publishStatus: question.publishStatus,
      version: question.version,
      options: optionsMap.get(question.id) ?? [],
      createdAt: question.createdAt.toISOString(),
      updatedAt: question.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to get question detail:', error);
    throw new Error('تعذّر تحميل تفاصيل السؤال.', { cause: error });
  }
}

export async function getQuestionsSummary(
  onlyApprovedPublished: boolean
): Promise<QuestionsSummaryDto> {
  try {
    const baseFilter = onlyApprovedPublished
      ? and(eq(questions.reviewStatus, 'approved'), eq(questions.publishStatus, 'published'))
      : undefined;

    const [allRows, byTypeRows, bySubjectRows] = await Promise.all([
      db
        .select({
          reviewStatus: questions.reviewStatus,
          publishStatus: questions.publishStatus,
          aiGenerated: questions.aiGenerated,
        })
        .from(questions)
        .where(baseFilter),
      db
        .select({
          questionType: questions.questionType,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .where(baseFilter)
        .groupBy(questions.questionType),
      db
        .select({
          subjectCode: subjects.code,
          subjectNameAr: subjects.nameAr,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .innerJoin(skills, eq(questions.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(baseFilter)
        .groupBy(subjects.code, subjects.nameAr, subjects.sortOrder)
        .orderBy(asc(subjects.sortOrder)),
    ]);

    return {
      totals: {
        total: allRows.length,
        publishedAndApproved: allRows.filter(
          (r) => r.reviewStatus === 'approved' && r.publishStatus === 'published'
        ).length,
        pendingReview: allRows.filter((r) => r.reviewStatus === 'pending_review').length,
        needsRevision: allRows.filter((r) => r.reviewStatus === 'needs_revision').length,
        aiPendingReview: allRows.filter(
          (r) => r.aiGenerated && r.reviewStatus !== 'approved'
        ).length,
      },
      byType: byTypeRows,
      bySubject: bySubjectRows,
    };
  } catch (error) {
    console.error('Failed to summarize question bank:', error);
    throw new Error('تعذّر تحميل إحصاءات بنك الأسئلة.', { cause: error });
  }
}

export interface CreateQuestionInput {
  skillId: number;
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect?: string | null;
  commonWrongReasons: string[];
  expectedErrorType?: ErrorType | null;
  hints: string[];
  expectedTimeSec: number;
  gradeBand: GradeBand;
  rubricJson?: Record<string, unknown> | null;
  aiGenerated: boolean;
  options: QuestionOptionWriteInput[];
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}

export async function createQuestion(input: CreateQuestionInput): Promise<QuestionDto> {
  try {
    const createdId = await db.transaction(async (tx) => {
      const [skill] = await tx
        .select({ id: skills.id, skillCode: skills.skillCode })
        .from(skills)
        .where(eq(skills.id, input.skillId))
        .limit(1);

      if (!skill) {
        throw new Error('المهارة المرتبطة بالسؤال غير موجودة.');
      }

      // Mandatory editorial safety rule: every newly created question starts pending_review + draft
      // (especially AI-generated questions which MUST NEVER auto-publish!)
      const [inserted] = await tx
        .insert(questions)
        .values({
          skillId: input.skillId,
          organizationId: null,
          questionText: input.questionText.trim(),
          questionType: input.questionType,
          difficultyLevel: input.difficultyLevel,
          answerKeyJson: input.answerKeyJson,
          explanation: input.explanation.trim(),
          rationaleCorrect: input.rationaleCorrect?.trim() || null,
          commonWrongReasonsJson: input.commonWrongReasons,
          expectedErrorType: input.expectedErrorType ?? null,
          hintsJson: input.hints,
          expectedTimeSec: input.expectedTimeSec,
          gradeBand: input.gradeBand,
          rubricJson: input.rubricJson ?? null,
          aiGenerated: input.aiGenerated,
          reviewStatus: 'pending_review',
          reviewedByUserId: null,
          publishStatus: 'draft',
          version: 1,
        })
        .returning();

      if (input.options.length > 0) {
        await tx.insert(questionOptions).values(
          input.options.map((opt, idx) => ({
            questionId: inserted.id,
            optionKey: opt.optionKey.trim(),
            optionText: opt.optionText.trim(),
            isCorrect: opt.isCorrect,
            distractorErrorType: opt.isCorrect ? null : opt.distractorErrorType ?? null,
            feedbackText: opt.feedbackText?.trim() || null,
            sortOrder: opt.sortOrder ?? idx + 1,
          }))
        );
      }

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: 'question.created',
        resourceType: 'question',
        resourceId: String(inserted.id),
        metadataJson: {
          skillCode: skill.skillCode,
          questionType: inserted.questionType,
          aiGenerated: inserted.aiGenerated,
        },
        ipAddress: input.ipAddress ?? null,
      });

      return inserted.id;
    });

    const full = await getQuestionById(createdId, false);
    if (!full) throw new Error('تعذّر استرجاع السؤال بعد إنشائه.');
    return full;
  } catch (error) {
    console.error('Failed to create question:', error);
    if (error instanceof Error && error.message.includes('المهارة المرتبطة')) {
      throw error;
    }
    throw new Error('تعذّر إنشاء السؤال الجديد.', { cause: error });
  }
}

export interface BulkCreateQtiQuestionItem {
  skillId: number;
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect?: string | null;
  commonWrongReasons: string[];
  expectedErrorType?: ErrorType | null;
  hints: string[];
  expectedTimeSec: number;
  gradeBand: GradeBand;
  rubricJson?: Record<string, unknown> | null;
  options: QuestionOptionWriteInput[];
}

export async function bulkCreateQtiQuestions(input: {
  items: BulkCreateQtiQuestionItem[];
  fileName: string;
  targetMode: 'skill' | 'unit';
  unitId: number | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<QuestionDto[]> {
  if (input.items.length === 0) return [];

  try {
    const createdIds = await db.transaction(async (tx) => {
      const ids: number[] = [];
      const uniqueSkillIds = Array.from(new Set(input.items.map((item) => item.skillId)));

      const existingSkills = await tx
        .select({ id: skills.id })
        .from(skills)
        .where(inArray(skills.id, uniqueSkillIds));
      const validSkillSet = new Set(existingSkills.map((s) => s.id));

      for (const item of input.items) {
        if (!validSkillSet.has(item.skillId)) {
          throw new Error('إحدى المهارات المرتبطة بالاستيراد غير موجودة.');
        }

        const [inserted] = await tx
          .insert(questions)
          .values({
            skillId: item.skillId,
            organizationId: null,
            questionText: item.questionText.trim(),
            questionType: item.questionType,
            difficultyLevel: item.difficultyLevel,
            answerKeyJson: item.answerKeyJson,
            explanation: item.explanation.trim(),
            rationaleCorrect: item.rationaleCorrect?.trim() || null,
            commonWrongReasonsJson: item.commonWrongReasons,
            expectedErrorType: item.expectedErrorType ?? null,
            hintsJson: item.hints,
            expectedTimeSec: item.expectedTimeSec,
            gradeBand: item.gradeBand,
            rubricJson: item.rubricJson ?? null,
            aiGenerated: false,
            reviewStatus: 'pending_review',
            reviewedByUserId: null,
            publishStatus: 'draft',
            version: 1,
          })
          .returning({ id: questions.id });

        if (item.options.length > 0) {
          await tx.insert(questionOptions).values(
            item.options.map((opt, idx) => ({
              questionId: inserted.id,
              optionKey: opt.optionKey.trim(),
              optionText: opt.optionText.trim(),
              isCorrect: opt.isCorrect,
              distractorErrorType: opt.isCorrect ? null : opt.distractorErrorType ?? null,
              feedbackText: opt.feedbackText?.trim() || null,
              sortOrder: opt.sortOrder ?? idx + 1,
            }))
          );
        }

        ids.push(inserted.id);
      }

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: 'question.qti_imported',
        resourceType: 'question',
        resourceId: ids.length > 0 ? String(ids[0]) : null,
        metadataJson: {
          fileName: input.fileName,
          importedCount: ids.length,
          targetMode: input.targetMode,
          unitId: input.unitId,
          skillIds: uniqueSkillIds,
        },
        ipAddress: input.ipAddress ?? null,
      });

      return ids;
    });

    const createdQuestions: QuestionDto[] = [];
    for (const id of createdIds) {
      const dto = await getQuestionById(id, false);
      if (dto) createdQuestions.push(dto);
    }
    return createdQuestions;
  } catch (error) {
    console.error('Failed to bulk import QTI questions:', error);
    if (error instanceof Error && error.message.includes('المهارات المرتبطة')) {
      throw error;
    }
    throw new Error('تعذّر حفظ أسئلة QTI المستوردة في بنك الأسئلة.', { cause: error });
  }
}

export interface UpdateQuestionInput {
  questionId: number;
  questionText?: string;
  difficultyLevel?: number;
  answerKeyJson?: Record<string, unknown>;
  explanation?: string;
  rationaleCorrect?: string | null;
  commonWrongReasons?: string[];
  expectedErrorType?: ErrorType | null;
  hints?: string[];
  expectedTimeSec?: number;
  gradeBand?: GradeBand;
  rubricJson?: Record<string, unknown> | null;
  options?: QuestionOptionWriteInput[];
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}

export async function updateQuestion(input: UpdateQuestionInput): Promise<QuestionDto | null> {
  try {
    const updatedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(questions)
        .where(eq(questions.id, input.questionId))
        .limit(1);

      if (!existing) return null;

      const nextVersion =
        existing.publishStatus === 'published' ? existing.version + 1 : existing.version;

      await tx
        .update(questions)
        .set({
          questionText:
            input.questionText !== undefined ? input.questionText.trim() : existing.questionText,
          difficultyLevel: input.difficultyLevel ?? existing.difficultyLevel,
          answerKeyJson: input.answerKeyJson ?? existing.answerKeyJson,
          explanation:
            input.explanation !== undefined ? input.explanation.trim() : existing.explanation,
          rationaleCorrect:
            input.rationaleCorrect !== undefined
              ? input.rationaleCorrect?.trim() || null
              : existing.rationaleCorrect,
          commonWrongReasonsJson: input.commonWrongReasons ?? existing.commonWrongReasonsJson,
          expectedErrorType:
            input.expectedErrorType !== undefined
              ? input.expectedErrorType
              : existing.expectedErrorType,
          hintsJson: input.hints ?? existing.hintsJson,
          expectedTimeSec: input.expectedTimeSec ?? existing.expectedTimeSec,
          gradeBand: input.gradeBand ?? existing.gradeBand,
          rubricJson: input.rubricJson !== undefined ? input.rubricJson : existing.rubricJson,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, existing.id));

      if (input.options) {
        await tx.delete(questionOptions).where(eq(questionOptions.questionId, existing.id));
        if (input.options.length > 0) {
          await tx.insert(questionOptions).values(
            input.options.map((opt, idx) => ({
              questionId: existing.id,
              optionKey: opt.optionKey.trim(),
              optionText: opt.optionText.trim(),
              isCorrect: opt.isCorrect,
              distractorErrorType: opt.isCorrect ? null : opt.distractorErrorType ?? null,
              feedbackText: opt.feedbackText?.trim() || null,
              sortOrder: opt.sortOrder ?? idx + 1,
            }))
          );
        }
      }

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: 'question.updated',
        resourceType: 'question',
        resourceId: String(existing.id),
        metadataJson: { previousVersion: existing.version, nextVersion },
        ipAddress: input.ipAddress ?? null,
      });

      return existing.id;
    });

    if (updatedId === null) return null;
    return await getQuestionById(updatedId, false);
  } catch (error) {
    console.error('Failed to update question:', error);
    throw new Error('تعذّر تحديث السؤال.', { cause: error });
  }
}

export async function reviewAndPublishQuestion(params: {
  questionId: number;
  reviewStatus?: QuestionReviewStatus;
  publishStatus?: QuestionPublishStatus;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<QuestionDto | null> {
  try {
    const updatedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(questions)
        .where(eq(questions.id, params.questionId))
        .limit(1);

      if (!existing) return null;

      const nextReviewStatus = params.reviewStatus ?? existing.reviewStatus;
      const nextReviewerId =
        params.reviewStatus !== undefined ? params.actorUserId : existing.reviewedByUserId;

      // If review status moved away from approved, automatically unpublish to draft
      let nextPublishStatus = params.publishStatus ?? existing.publishStatus;
      if (nextReviewStatus !== 'approved' && nextPublishStatus === 'published') {
        if (params.publishStatus === 'published') {
          const check = canPublishQuestion({
            reviewStatus: nextReviewStatus,
            aiGenerated: existing.aiGenerated,
            reviewedByUserId: nextReviewerId,
          });
          throw new Error(check.reason || 'لا يمكن نشر سؤال قبل اعتماده بشريًا.');
        }
        nextPublishStatus = 'draft';
      }

      if (nextPublishStatus === 'published') {
        const gate = canPublishQuestion({
          reviewStatus: nextReviewStatus,
          aiGenerated: existing.aiGenerated,
          reviewedByUserId: nextReviewerId,
        });
        if (!gate.allowed) {
          throw new Error(gate.reason || 'لا يمكن نشر السؤال قبل اعتماده.');
        }
      }

      await tx
        .update(questions)
        .set({
          reviewStatus: nextReviewStatus,
          reviewedByUserId: nextReviewerId,
          publishStatus: nextPublishStatus,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, existing.id));

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'question.reviewed',
        resourceType: 'question',
        resourceId: String(existing.id),
        metadataJson: {
          fromReview: existing.reviewStatus,
          toReview: nextReviewStatus,
          fromPublish: existing.publishStatus,
          toPublish: nextPublishStatus,
          aiGenerated: existing.aiGenerated,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return existing.id;
    });

    if (updatedId === null) return null;
    return await getQuestionById(updatedId, false);
  } catch (error) {
    console.error('Failed to review/publish question:', error);
    if (
      error instanceof Error &&
      (error.message.includes('لا يمكن نشر') || error.message.includes('لا يجوز نشر'))
    ) {
      throw error;
    }
    throw new Error('تعذّر تحديث حالة مراجعة السؤال.', { cause: error });
  }
}
