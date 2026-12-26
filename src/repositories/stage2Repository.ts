import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  readingAnnotationAttempts,
  readingPassages,
  skills,
  studentSkillMastery,
  students,
  users,
  writingPrompts,
  writingSubmissions,
} from '../db/schema.ts';
import { generateGeminiJson } from '../lib/geminiServer.ts';
import { mapGeminiErrorToArabic } from '../shared/aiTutor.ts';
import {
  evaluateReadingAttempt,
  stripAllTashkeel,
  type ReadingGlossaryEntry,
  type ReadingQuestionDefinition,
  type ReadingSentenceItem,
  type StudentSafeReadingQuestion,
  type TashkeelDisplayMode,
} from '../shared/arabicReading.ts';
import {
  WRITING_RUBRIC_CRITERIA,
  WRITING_RUBRIC_JSON_SCHEMA,
  analyzeArabicWritingMetrics,
  buildWritingRubricPrompt,
  computeFinalWritingScore,
  validateAndNormalizeRubricEvaluation,
  type WritingCriterionScores,
  type WritingLocalMetrics,
  type WritingRubricEvaluation,
} from '../shared/arabicWriting.ts';
import { ensureStage2CatalogSeeded } from './stage2Seed.ts';
import { assertValidOrganizationId } from './studentIdentity.ts';

async function syncSkillMasteryEvidence(input: {
  userId: number;
  organizationId: number | null;
  targetSkillCode: string;
  scorePercent: number;
}) {
  if (!input.organizationId) return;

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
  if (!studentProfile) return;

  const [skillRow] = await withDbRetry(() =>
    db
      .select({ id: skills.id })
      .from(skills)
      .where(eq(skills.skillCode, input.targetSkillCode))
      .limit(1)
  );
  if (!skillRow) return;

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
  const isPass = clamped >= 75;

  if (existing) {
    const prevScore = Number(existing.masteryScore ?? 0);
    const blended = Math.min(100, Math.max(0, Math.round(prevScore * 0.55 + clamped * 0.45)));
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
}

// =============================================================================
// 1. ARABIC WRITING STUDIO & 5-CRITERION RUBRIC + TEACHER APPROVAL
// =============================================================================

export async function listWritingPromptsForUser(input: {
  organizationId: number;
  studentId: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'ورشة الكتابة');
  await ensureStage2CatalogSeeded();

  const scopeFilter = or(
    isNull(writingPrompts.organizationId),
    eq(writingPrompts.organizationId, orgId)
  );

  const prompts = await withDbRetry(() =>
    db
      .select()
      .from(writingPrompts)
      .where(and(eq(writingPrompts.isActive, true), scopeFilter))
      .orderBy(asc(writingPrompts.sortOrder), asc(writingPrompts.id))
  );

  const mySubs = await withDbRetry(() =>
    db
      .select()
      .from(writingSubmissions)
      .where(
        and(
          eq(writingSubmissions.organizationId, orgId),
          eq(writingSubmissions.studentId, input.studentId)
        )
      )
      .orderBy(desc(writingSubmissions.createdAt))
      .limit(50)
  );

  const latestByPrompt = new Map<number, (typeof mySubs)[number]>();
  for (const s of mySubs) {
    if (!latestByPrompt.has(s.promptId)) {
      latestByPrompt.set(s.promptId, s);
    }
  }

  return prompts.map((p) => {
    const latest = latestByPrompt.get(p.id) ?? null;
    return {
      id: p.id,
      promptCode: p.promptCode,
      title: p.title,
      genre: p.genre,
      genreLabelAr: p.genreLabelAr,
      gradeBand: p.gradeBand,
      difficultyLevel: p.difficultyLevel,
      targetSkillCode: p.targetSkillCode,
      instructions: p.instructions,
      scaffold: p.scaffoldJson ?? [],
      minWords: p.minWords,
      maxWords: p.maxWords,
      isCustomOrgPrompt: p.organizationId !== null,
      latestSubmission: latest
        ? {
            id: latest.id,
            status: latest.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
            aiPreliminaryScore: latest.aiPreliminaryScore,
            finalApprovedScore: latest.finalApprovedScore,
            createdAt: latest.createdAt.toISOString(),
          }
        : null,
    };
  });
}

export async function createCustomWritingPrompt(input: {
  organizationId: number | null;
  createdByUserId: number;
  title: string;
  genre: 'informative' | 'persuasive' | 'descriptive' | 'narrative' | 'functional';
  genreLabelAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  instructions: string;
  scaffold: Array<{ slotTitleAr: string; hintAr: string; starterAr: string }>;
  minWords: number;
  maxWords: number;
}) {
  const promptCode = `WR-ORG-${Date.now().toString(36).toUpperCase()}`;
  const [created] = await withDbRetry(() =>
    db
      .insert(writingPrompts)
      .values({
        promptCode,
        organizationId: input.organizationId,
        title: input.title,
        genre: input.genre,
        genreLabelAr: input.genreLabelAr,
        gradeBand: input.gradeBand,
        difficultyLevel: input.difficultyLevel,
        targetSkillCode: input.targetSkillCode,
        instructions: input.instructions,
        scaffoldJson: input.scaffold,
        minWords: input.minWords,
        maxWords: input.maxWords,
        createdByUserId: input.createdByUserId,
        sortOrder: 200,
        isActive: true,
      })
      .returning()
  );

  return {
    id: created.id,
    promptCode: created.promptCode,
    title: created.title,
  };
}

export async function submitStudentWritingDraft(input: {
  organizationId: number | null;
  studentId: number;
  promptId: number;
  draftText: string;
}) {
  const [prompt] = await withDbRetry(() =>
    db
      .select()
      .from(writingPrompts)
      .where(and(eq(writingPrompts.id, input.promptId), eq(writingPrompts.isActive, true)))
      .limit(1)
  );

  if (!prompt) {
    throw new Error('المهمة الكتابية غير موجودة أو غير مفعّلة.');
  }
  if (
    prompt.organizationId !== null &&
    input.organizationId !== null &&
    prompt.organizationId !== input.organizationId
  ) {
    throw new Error('لا تملك صلاحية الوصول إلى هذه المهمة الكتابية.');
  }

  const localMetrics = analyzeArabicWritingMetrics(input.draftText, {
    minWords: prompt.minWords,
    maxWords: prompt.maxWords,
  });

  if (localMetrics.wordCount < 10) {
    throw new Error('النص قصير جدًا؛ يرجى كتابة ١٠ كلمات على الأقل قبل طلب التقييم الأولي.');
  }

  let aiRubric: WritingRubricEvaluation | null = null;
  let aiStatus: 'completed' | 'unavailable' = 'completed';
  let aiErrorAr: string | null = null;

  try {
    const promptPayload = buildWritingRubricPrompt({
      promptTitle: prompt.title,
      promptInstructions: prompt.instructions,
      genreLabelAr: prompt.genreLabelAr,
      gradeBand: prompt.gradeBand,
      minWords: prompt.minWords,
      maxWords: prompt.maxWords,
      studentText: input.draftText,
      localMetrics,
    });

    const { data } = await generateGeminiJson<unknown>({
      prompt: promptPayload.prompt,
      systemInstruction: promptPayload.systemInstruction,
      schema: WRITING_RUBRIC_JSON_SCHEMA,
    });

    aiRubric = validateAndNormalizeRubricEvaluation(data);
  } catch (err) {
    aiStatus = 'unavailable';
    const mapped = mapGeminiErrorToArabic(err);
    aiErrorAr = mapped.message;
  }

  const [saved] = await withDbRetry(() =>
    db
      .insert(writingSubmissions)
      .values({
        organizationId: input.organizationId,
        studentId: input.studentId,
        promptId: prompt.id,
        draftText: input.draftText,
        wordCount: localMetrics.wordCount,
        localMetricsJson: localMetrics as unknown as Record<string, unknown>,
        aiRubricJson: aiRubric ? (aiRubric as unknown as Record<string, unknown>) : null,
        aiPreliminaryScore: aiRubric ? aiRubric.totalScore : null,
        aiStatus,
        aiErrorAr,
        status: 'pending_teacher_review',
      })
      .returning()
  );

  return {
    id: saved.id,
    promptId: prompt.id,
    promptTitle: prompt.title,
    targetSkillCode: prompt.targetSkillCode,
    draftText: saved.draftText,
    wordCount: saved.wordCount,
    localMetrics,
    aiRubric,
    aiPreliminaryScore: saved.aiPreliminaryScore,
    aiStatus,
    aiErrorAr,
    status: saved.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
    teacherRubricScores: null as WritingCriterionScores | null,
    finalApprovedScore: null as number | null,
    teacherFeedbackAr: null as string | null,
    createdAt: saved.createdAt.toISOString(),
  };
}

export async function retryAiRubricForSubmission(input: {
  submissionId: number;
  studentId: number;
  isStaff: boolean;
  organizationId: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'إعادة تقييم المسودة الكتابية');
  const [sub] = await withDbRetry(() =>
    db
      .select()
      .from(writingSubmissions)
      .where(
        and(
          eq(writingSubmissions.id, input.submissionId),
          eq(writingSubmissions.organizationId, orgId)
        )
      )
      .limit(1)
  );
  if (!sub) {
    throw new Error('المسودة الكتابية غير موجودة ضمن هذه المؤسسة.');
  }
  if (!input.isStaff && sub.studentId !== input.studentId) {
    throw new Error('لا تملك صلاحية إعادة تقييم هذه المسودة.');
  }

  const [prompt] = await withDbRetry(() =>
    db.select().from(writingPrompts).where(eq(writingPrompts.id, sub.promptId)).limit(1)
  );
  if (!prompt) {
    throw new Error('المهمة الكتابية المرتبطة غير موجودة.');
  }

  const localMetrics = analyzeArabicWritingMetrics(sub.draftText, {
    minWords: prompt.minWords,
    maxWords: prompt.maxWords,
  });

  const promptPayload = buildWritingRubricPrompt({
    promptTitle: prompt.title,
    promptInstructions: prompt.instructions,
    genreLabelAr: prompt.genreLabelAr,
    gradeBand: prompt.gradeBand,
    minWords: prompt.minWords,
    maxWords: prompt.maxWords,
    studentText: sub.draftText,
    localMetrics,
  });

  const { data } = await generateGeminiJson<unknown>({
    prompt: promptPayload.prompt,
    systemInstruction: promptPayload.systemInstruction,
    schema: WRITING_RUBRIC_JSON_SCHEMA,
  });

  const aiRubric = validateAndNormalizeRubricEvaluation(data);

  await withDbRetry(() =>
    db
      .update(writingSubmissions)
      .set({
        aiRubricJson: aiRubric as unknown as Record<string, unknown>,
        aiPreliminaryScore: aiRubric.totalScore,
        aiStatus: 'completed',
        aiErrorAr: null,
        updatedAt: new Date(),
      })
      .where(eq(writingSubmissions.id, sub.id))
  );

  return {
    submissionId: sub.id,
    aiRubric,
    aiPreliminaryScore: aiRubric.totalScore,
  };
}

export async function listWritingSubmissionsForStudent(input: {
  organizationId: number;
  studentId: number;
  limit?: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'سجل مسودات الكتابة');
  const rows = await withDbRetry(() =>
    db
      .select({
        submission: writingSubmissions,
        promptTitle: writingPrompts.title,
        genreLabelAr: writingPrompts.genreLabelAr,
        targetSkillCode: writingPrompts.targetSkillCode,
        reviewerName: users.fullName,
      })
      .from(writingSubmissions)
      .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
      .leftJoin(users, eq(writingSubmissions.reviewedByUserId, users.id))
      .where(
        and(
          eq(writingSubmissions.organizationId, orgId),
          eq(writingSubmissions.studentId, input.studentId)
        )
      )
      .orderBy(desc(writingSubmissions.createdAt))
      .limit(input.limit ?? 20)
  );

  return rows.map((r) => ({
    id: r.submission.id,
    promptId: r.submission.promptId,
    promptTitle: r.promptTitle,
    genreLabelAr: r.genreLabelAr,
    targetSkillCode: r.targetSkillCode,
    draftText: r.submission.draftText,
    wordCount: r.submission.wordCount,
    localMetrics: r.submission.localMetricsJson as unknown as WritingLocalMetrics,
    aiRubric: (r.submission.aiRubricJson ?? null) as unknown as WritingRubricEvaluation | null,
    aiPreliminaryScore: r.submission.aiPreliminaryScore,
    aiStatus: r.submission.aiStatus as 'completed' | 'unavailable',
    aiErrorAr: r.submission.aiErrorAr,
    status: r.submission.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
    teacherRubricScores: (r.submission.teacherRubricScoresJson ??
      null) as WritingCriterionScores | null,
    finalApprovedScore: r.submission.finalApprovedScore,
    teacherFeedbackAr: r.submission.teacherFeedbackAr,
    reviewerName: r.reviewerName ?? null,
    reviewedAt: r.submission.reviewedAt?.toISOString() ?? null,
    createdAt: r.submission.createdAt.toISOString(),
  }));
}

export async function listWritingSubmissionsForTeacherReview(input: {
  organizationId: number;
  statusFilter?: 'all' | 'pending_teacher_review' | 'approved' | 'needs_revision';
}) {
  const conditions = [eq(writingSubmissions.organizationId, input.organizationId)];
  if (input.statusFilter && input.statusFilter !== 'all') {
    conditions.push(eq(writingSubmissions.status, input.statusFilter));
  }

  const rows = await withDbRetry(() =>
    db
      .select({
        submission: writingSubmissions,
        promptTitle: writingPrompts.title,
        genreLabelAr: writingPrompts.genreLabelAr,
        targetSkillCode: writingPrompts.targetSkillCode,
        studentName: users.fullName,
        studentEmail: users.email,
      })
      .from(writingSubmissions)
      .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
      .innerJoin(users, eq(writingSubmissions.studentId, users.id))
      .where(and(...conditions))
      .orderBy(desc(writingSubmissions.createdAt))
      .limit(60)
  );

  return rows.map((r) => ({
    id: r.submission.id,
    promptId: r.submission.promptId,
    promptTitle: r.promptTitle,
    genreLabelAr: r.genreLabelAr,
    targetSkillCode: r.targetSkillCode,
    studentId: r.submission.studentId,
    studentName: r.studentName,
    studentEmail: r.studentEmail,
    draftText: r.submission.draftText,
    wordCount: r.submission.wordCount,
    localMetrics: r.submission.localMetricsJson as unknown as WritingLocalMetrics,
    aiRubric: (r.submission.aiRubricJson ?? null) as unknown as WritingRubricEvaluation | null,
    aiPreliminaryScore: r.submission.aiPreliminaryScore,
    aiStatus: r.submission.aiStatus as 'completed' | 'unavailable',
    aiErrorAr: r.submission.aiErrorAr,
    status: r.submission.status as 'pending_teacher_review' | 'approved' | 'needs_revision',
    teacherRubricScores: (r.submission.teacherRubricScoresJson ??
      null) as WritingCriterionScores | null,
    finalApprovedScore: r.submission.finalApprovedScore,
    teacherFeedbackAr: r.submission.teacherFeedbackAr,
    reviewedAt: r.submission.reviewedAt?.toISOString() ?? null,
    createdAt: r.submission.createdAt.toISOString(),
  }));
}

export async function reviewWritingSubmissionAsTeacher(input: {
  submissionId: number;
  organizationId: number;
  reviewerUserId: number;
  criteriaScores: WritingCriterionScores;
  teacherFeedbackAr: string;
  decision: 'approved' | 'needs_revision';
}) {
  const [existing] = await withDbRetry(() =>
    db
      .select({
        sub: writingSubmissions,
        targetSkillCode: writingPrompts.targetSkillCode,
      })
      .from(writingSubmissions)
      .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
      .where(
        and(
          eq(writingSubmissions.id, input.submissionId),
          eq(writingSubmissions.organizationId, input.organizationId)
        )
      )
      .limit(1)
  );

  if (!existing) {
    throw new Error('المسودة غير موجودة ضمن هذه المؤسسة.');
  }

  const normalizedScores: WritingCriterionScores = {
    ideas_relevance: 0,
    organization_cohesion: 0,
    grammar_accuracy: 0,
    spelling_punctuation: 0,
    vocabulary_style: 0,
  };
  for (const c of WRITING_RUBRIC_CRITERIA) {
    const val = Number(input.criteriaScores[c.key] ?? 0);
    normalizedScores[c.key] = Math.max(0, Math.min(c.maxScore, Math.round(val)));
  }

  const computed = computeFinalWritingScore(normalizedScores);

  await withDbRetry(() =>
    db
      .update(writingSubmissions)
      .set({
        status: input.decision,
        teacherRubricScoresJson: normalizedScores,
        finalApprovedScore: computed.totalScore,
        teacherFeedbackAr: input.teacherFeedbackAr.trim(),
        reviewedByUserId: input.reviewerUserId,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(writingSubmissions.id, input.submissionId))
  );

  // When teacher approves, sync the authoritative final writing grade into student_skill_mastery
  if (input.decision === 'approved') {
    await syncSkillMasteryEvidence({
      userId: existing.sub.studentId,
      organizationId: existing.sub.organizationId,
      targetSkillCode: existing.targetSkillCode,
      scorePercent: computed.totalScore,
    });
  }

  return {
    submissionId: input.submissionId,
    status: input.decision,
    teacherRubricScores: normalizedScores,
    finalApprovedScore: computed.totalScore,
    bandAr: computed.bandAr,
    teacherFeedbackAr: input.teacherFeedbackAr.trim(),
    reviewedAt: new Date().toISOString(),
  };
}

// =============================================================================
// 2. INTERACTIVE READING & PROGRESSIVE TASHKEEL LAB
// =============================================================================

export async function listReadingPassagesForUser(input: {
  organizationId: number;
  studentId: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'مختبر القراءة التفاعلية');
  await ensureStage2CatalogSeeded();

  const scopeFilter = or(
    isNull(readingPassages.organizationId),
    eq(readingPassages.organizationId, orgId)
  );

  const passages = await withDbRetry(() =>
    db
      .select()
      .from(readingPassages)
      .where(and(eq(readingPassages.isActive, true), scopeFilter))
      .orderBy(asc(readingPassages.sortOrder), asc(readingPassages.id))
  );

  const myAttempts = await withDbRetry(() =>
    db
      .select()
      .from(readingAnnotationAttempts)
      .where(
        and(
          eq(readingAnnotationAttempts.organizationId, orgId),
          eq(readingAnnotationAttempts.studentId, input.studentId)
        )
      )
      .orderBy(desc(readingAnnotationAttempts.createdAt))
      .limit(50)
  );

  const bestByPassage = new Map<
    number,
    { bestAccuracy: number; attemptsCount: number; lastWpm: number }
  >();
  for (const a of myAttempts) {
    const prev = bestByPassage.get(a.passageId);
    if (!prev) {
      bestByPassage.set(a.passageId, {
        bestAccuracy: a.accuracyPercent,
        attemptsCount: 1,
        lastWpm: a.readingWpm,
      });
    } else {
      bestByPassage.set(a.passageId, {
        bestAccuracy: Math.max(prev.bestAccuracy, a.accuracyPercent),
        attemptsCount: prev.attemptsCount + 1,
        lastWpm: prev.lastWpm,
      });
    }
  }

  return passages.map((p) => {
    // Strip answer keys & expected evidence sentence IDs before returning to student!
    const safeQuestions: StudentSafeReadingQuestion[] = (p.questionsJson ?? []).map((q) => ({
      id: q.id,
      kind: q.kind,
      prompt: q.prompt,
      options: q.options,
    }));

    const stats = bestByPassage.get(p.id) ?? null;

    return {
      id: p.id,
      passageCode: p.passageCode,
      title: p.title,
      categoryAr: p.categoryAr,
      gradeBand: p.gradeBand,
      difficultyLevel: p.difficultyLevel,
      targetSkillCode: p.targetSkillCode,
      wordCount: p.wordCount,
      sentences: (p.sentencesJson ?? []) as ReadingSentenceItem[],
      glossary: (p.glossaryJson ?? []) as ReadingGlossaryEntry[],
      questions: safeQuestions,
      bestAccuracy: stats?.bestAccuracy ?? null,
      attemptsCount: stats?.attemptsCount ?? 0,
      lastWpm: stats?.lastWpm ?? null,
    };
  });
}

export async function createCustomReadingPassage(input: {
  organizationId: number | null;
  createdByUserId: number;
  title: string;
  categoryAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  sentences: ReadingSentenceItem[];
  glossary: ReadingGlossaryEntry[];
  questions: ReadingQuestionDefinition[];
}) {
  const passageCode = `RD-ORG-${Date.now().toString(36).toUpperCase()}`;
  const fullPlain = input.sentences.map((s) => stripAllTashkeel(s.vocalizedText)).join(' ');
  const wordCount = fullPlain
    .replace(/[.,،؛:!؟()«»"'\-—]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;

  const [created] = await withDbRetry(() =>
    db
      .insert(readingPassages)
      .values({
        passageCode,
        organizationId: input.organizationId,
        title: input.title,
        categoryAr: input.categoryAr,
        gradeBand: input.gradeBand,
        difficultyLevel: input.difficultyLevel,
        targetSkillCode: input.targetSkillCode,
        sentencesJson: input.sentences,
        glossaryJson: input.glossary,
        questionsJson: input.questions,
        wordCount,
        createdByUserId: input.createdByUserId,
        sortOrder: 200,
        isActive: true,
      })
      .returning()
  );

  return {
    id: created.id,
    passageCode: created.passageCode,
    title: created.title,
  };
}

export async function submitReadingComprehensionAttempt(input: {
  organizationId: number | null;
  studentId: number;
  passageId: number;
  tashkeelMode: TashkeelDisplayMode;
  readingSeconds: number;
  submittedMcqAnswers: Record<string, string>;
  submittedEvidenceByQuestion: Record<string, string[]>;
}) {
  const [passage] = await withDbRetry(() =>
    db
      .select()
      .from(readingPassages)
      .where(and(eq(readingPassages.id, input.passageId), eq(readingPassages.isActive, true)))
      .limit(1)
  );

  if (!passage) {
    throw new Error('النص القرائي غير موجود أو غير مفعّل.');
  }
  if (
    passage.organizationId !== null &&
    input.organizationId !== null &&
    passage.organizationId !== input.organizationId
  ) {
    throw new Error('لا تملك صلاحية الوصول إلى هذا النص القرائي.');
  }

  const evaluation = evaluateReadingAttempt({
    questions: (passage.questionsJson ?? []) as ReadingQuestionDefinition[],
    submittedMcqAnswers: input.submittedMcqAnswers,
    submittedEvidenceByQuestion: input.submittedEvidenceByQuestion,
    passageWordCount: passage.wordCount,
    readingSeconds: input.readingSeconds,
  });

  const [saved] = await withDbRetry(() =>
    db
      .insert(readingAnnotationAttempts)
      .values({
        organizationId: input.organizationId,
        studentId: input.studentId,
        passageId: passage.id,
        tashkeelMode: input.tashkeelMode,
        readingSeconds: Math.max(5, Math.min(3600, Math.round(input.readingSeconds))),
        readingWpm: evaluation.readingWpm,
        submittedMcqJson: input.submittedMcqAnswers,
        submittedEvidenceJson: input.submittedEvidenceByQuestion,
        accuracyPercent: evaluation.accuracyPercent,
        correctCount: evaluation.correctCount,
        totalQuestions: evaluation.totalQuestions,
        resultsJson: evaluation.questionResults as unknown as Record<string, unknown>[],
      })
      .returning()
  );

  await syncSkillMasteryEvidence({
    userId: input.studentId,
    organizationId: input.organizationId,
    targetSkillCode: passage.targetSkillCode,
    scorePercent: evaluation.accuracyPercent,
  });

  const [recommendedSkill] = await withDbRetry(() =>
    db
      .select({ id: skills.id, title: skills.title })
      .from(skills)
      .where(eq(skills.skillCode, passage.targetSkillCode))
      .limit(1)
  );

  return {
    attemptId: saved.id,
    passageId: passage.id,
    tashkeelMode: input.tashkeelMode,
    evaluation,
    recommendedSkillId: recommendedSkill?.id ?? null,
    recommendedSkillTitle: recommendedSkill?.title ?? 'مهارات الفهم القرائي',
  };
}
