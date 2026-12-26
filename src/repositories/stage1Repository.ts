import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  adaptiveDiagnosticSessions,
  audioDictationAttempts,
  audioDictationItems,
  questionOptions,
  questions,
  skillPrerequisites,
  skills,
  students,
  studentSkillMastery,
  subjects,
} from '../db/schema.ts';
import { generateArabicSpeechWav } from '../lib/geminiServer.ts';
import {
  assertValidOrganizationId,
  resolveStudentIdentityByProfileId,
} from './studentIdentity.ts';
import {
  computeRootCauseDiagnosticReport,
  pickNextAdaptiveStep,
  type AdaptiveAnswerHistoryEntry,
  type AdaptiveBacktrackQueueItem,
  type AdaptiveDiagnosticReportDto,
  type AdaptivePrerequisiteEdge,
  type AdaptiveProbeReason,
  type AdaptiveSkillNode,
} from '../shared/adaptiveDiagnostic.ts';
import {
  evaluateArabicDictation,
  validateAudioUploadPayload,
  type ArabicDictationEvaluation,
} from '../shared/arabicDictation.ts';
import { evaluateStudentResponse } from '../shared/grading.ts';
import {
  sanitizeQuestionForStudent,
  type StudentSafeQuestionPayload,
} from '../shared/mastery.ts';
import type { QuestionType } from '../shared/questions.ts';
import { ensureDefaultAudioDictationSeeded } from './audioDictationSeed.ts';
import { recordAuditLog } from './auditRepository.ts';

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text.trim()).digest('hex');
}

// =============================================================================
// 1. ADAPTIVE DIAGNOSTIC & DAG ROOT-CAUSE ENGINE
// =============================================================================

async function loadSkillsGraphForAdaptive() {
  const [skillRows, edgeRows, publishedQuestionRows] = await Promise.all([
    withDbRetry(() =>
      db
        .select({
          id: skills.id,
          skillCode: skills.skillCode,
          title: skills.title,
          minGrade: skills.minGrade,
          maxGrade: skills.maxGrade,
          subjectCode: subjects.code,
          subjectNameAr: subjects.nameAr,
        })
        .from(skills)
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(eq(skills.publishStatus, 'published'))
        .orderBy(asc(skills.skillCode))
    ),
    withDbRetry(() =>
      db
        .select({
          skillId: skillPrerequisites.skillId,
          prerequisiteSkillId: skillPrerequisites.prerequisiteSkillId,
          strength: skillPrerequisites.strength,
        })
        .from(skillPrerequisites)
    ),
    withDbRetry(() =>
      db
        .select({
          id: questions.id,
          skillId: questions.skillId,
          difficultyLevel: questions.difficultyLevel,
          questionType: questions.questionType,
        })
        .from(questions)
        .where(
          and(
            eq(questions.publishStatus, 'published'),
            eq(questions.reviewStatus, 'approved'),
            inArray(questions.questionType, ['mcq', 'true_false', 'error_spotting', 'fill_blank'])
          )
        )
    ),
  ]);

  const allSkills: AdaptiveSkillNode[] = skillRows.map((r) => ({
    id: r.id,
    skillCode: r.skillCode,
    title: r.title,
    subjectCode: r.subjectCode,
    subjectNameAr: r.subjectNameAr,
    minGrade: r.minGrade,
    maxGrade: r.maxGrade,
  }));

  const edges: AdaptivePrerequisiteEdge[] = edgeRows.map((e) => ({
    skillId: e.skillId,
    prerequisiteSkillId: e.prerequisiteSkillId,
    strength: e.strength === 'required' ? 'required' : 'recommended',
  }));

  const questionsBySkill = new Map<
    number,
    Array<{ id: number; difficultyLevel: number; questionType: string }>
  >();
  for (const q of publishedQuestionRows) {
    const list = questionsBySkill.get(q.skillId) ?? [];
    list.push({ id: q.id, difficultyLevel: q.difficultyLevel, questionType: q.questionType });
    questionsBySkill.set(q.skillId, list);
  }

  return {
    allSkills,
    edges,
    questionsBySkill,
    availableSkillIds: new Set<number>(questionsBySkill.keys()),
  };
}

async function fetchSafeQuestionPayload(questionId: number): Promise<StudentSafeQuestionPayload | null> {
  const [qRow] = await withDbRetry(() =>
    db.select().from(questions).where(eq(questions.id, questionId)).limit(1)
  );
  if (!qRow) return null;

  const optRows = await withDbRetry(() =>
    db
      .select()
      .from(questionOptions)
      .where(eq(questionOptions.questionId, qRow.id))
      .orderBy(asc(questionOptions.sortOrder))
  );

  return sanitizeQuestionForStudent({
    id: qRow.id,
    skillId: qRow.skillId,
    questionText: qRow.questionText,
    questionType: qRow.questionType as QuestionType,
    difficultyLevel: qRow.difficultyLevel,
    expectedTimeSec: qRow.expectedTimeSec,
    gradeBand: qRow.gradeBand,
    hints: [],
    answerKeyJson: (qRow.answerKeyJson as Record<string, unknown>) ?? {},
    rubricJson: (qRow.rubricJson as Record<string, unknown> | null) ?? null,
    options: optRows.map((o) => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      sortOrder: o.sortOrder,
    })),
    hintsAllowed: false,
  });
}

function selectBestQuestionForSkill(
  pool: Array<{ id: number; difficultyLevel: number; questionType: string }>,
  targetDifficulty: number,
  usedQuestionIds: ReadonlySet<number>
): number | null {
  const candidates = pool.filter((q) => !usedQuestionIds.has(q.id));
  const list = candidates.length > 0 ? candidates : pool;
  if (list.length === 0) return null;
  const sorted = list.slice().sort((a, b) => {
    const diffA = Math.abs(a.difficultyLevel - targetDifficulty);
    const diffB = Math.abs(b.difficultyLevel - targetDifficulty);
    if (diffA !== diffB) return diffA - diffB;
    return a.id - b.id;
  });
  return sorted[0].id;
}

export async function startAdaptiveDiagnosticSession(input: {
  studentId: number;
  organizationId: number | null;
  subjectCodeFilter?: string | null;
  maxQuestions?: number;
}) {
  const { allSkills, edges, questionsBySkill, availableSkillIds } =
    await loadSkillsGraphForAdaptive();

  const maxQuestions = Math.max(5, Math.min(12, input.maxQuestions ?? 8));
  const normalizedSubject =
    input.subjectCodeFilter && input.subjectCodeFilter !== 'all'
      ? input.subjectCodeFilter.trim().toUpperCase()
      : null;

  const firstDecision = pickNextAdaptiveStep({
    allSkills,
    edges,
    availableSkillIds,
    history: [],
    pendingBacktrackQueue: [],
    maxQuestions,
    subjectCodeFilter: normalizedSubject,
  });

  if (firstDecision.shouldFinish || !firstDecision.nextSkillId) {
    throw new Error('لا توجد أسئلة معتمدة كافية في هذا المجال لبدء التشخيص التكيفي.');
  }

  const skillPool = questionsBySkill.get(firstDecision.nextSkillId) ?? [];
  const chosenQuestionId = selectBestQuestionForSkill(
    skillPool,
    firstDecision.targetDifficulty,
    new Set()
  );
  if (!chosenQuestionId) {
    throw new Error('تعذّر اختيار سؤال تشخيصي مناسب للمهارة المختارة.');
  }

  const skillMeta = allSkills.find((s) => s.id === firstDecision.nextSkillId)!;
  const safeQuestion = await fetchSafeQuestionPayload(chosenQuestionId);
  if (!safeQuestion) {
    throw new Error('تعذّر تحميل السؤال التشخيصي.');
  }

  const [created] = await withDbRetry(() =>
    db
      .insert(adaptiveDiagnosticSessions)
      .values({
        organizationId: input.organizationId,
        studentId: input.studentId,
        subjectCodeFilter: normalizedSubject,
        maxQuestions,
        status: 'in_progress',
        currentQuestionId: chosenQuestionId,
        currentSkillId: firstDecision.nextSkillId,
        currentProbeReason: firstDecision.probeReason,
        currentTriggeredBySkillId: firstDecision.triggeredBySkillId,
        currentDepth: firstDecision.depth,
        pendingQueueJson: firstDecision.updatedQueue,
        historyJson: [],
      })
      .returning()
  );

  return {
    sessionId: created.id,
    status: created.status as 'in_progress' | 'completed',
    subjectCodeFilter: created.subjectCodeFilter,
    maxQuestions: created.maxQuestions,
    stepNumber: 1,
    currentSkill: {
      id: skillMeta.id,
      skillCode: skillMeta.skillCode,
      title: skillMeta.title,
      subjectCode: skillMeta.subjectCode,
      subjectNameAr: skillMeta.subjectNameAr,
    },
    probeReason: firstDecision.probeReason,
    depth: firstDecision.depth,
    question: safeQuestion,
  };
}

export async function submitAdaptiveDiagnosticAnswer(input: {
  sessionId: number;
  organizationId: number;
  studentId: number;
  submittedAnswer: Record<string, unknown>;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'التشخيص التكيفي');
  const [session] = await withDbRetry(() =>
    db
      .select()
      .from(adaptiveDiagnosticSessions)
      .where(
        and(
          eq(adaptiveDiagnosticSessions.id, input.sessionId),
          eq(adaptiveDiagnosticSessions.organizationId, orgId),
          eq(adaptiveDiagnosticSessions.studentId, input.studentId)
        )
      )
      .limit(1)
  );

  if (!session) {
    throw new Error('جلسة التشخيص التكيفي غير موجودة.');
  }
  if (session.status === 'completed') {
    throw new Error('تم إتمام جلسة التشخيص التكيفي مسبقًا.');
  }
  if (!session.currentQuestionId || !session.currentSkillId) {
    throw new Error('حالة الجلسة التشخيصية غير مكتملة.');
  }

  const [qRow] = await withDbRetry(() =>
    db.select().from(questions).where(eq(questions.id, session.currentQuestionId!)).limit(1)
  );
  if (!qRow) {
    throw new Error('السؤال الحالي غير موجود.');
  }

  const optRows = await withDbRetry(() =>
    db
      .select()
      .from(questionOptions)
      .where(eq(questionOptions.questionId, qRow.id))
      .orderBy(asc(questionOptions.sortOrder))
  );

  const evaluation = evaluateStudentResponse({
    questionType: qRow.questionType as QuestionType,
    answerKey: (qRow.answerKeyJson as Record<string, unknown>) ?? {},
    options: optRows.map((o) => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      isCorrect: o.isCorrect,
      distractorErrorType: o.distractorErrorType,
      feedbackText: o.feedbackText,
    })),
    expectedErrorType: qRow.expectedErrorType,
    rubric: (qRow.rubricJson as Record<string, unknown> | null) as never,
    submittedAnswer: input.submittedAnswer,
  });

  const { allSkills, edges, questionsBySkill, availableSkillIds } =
    await loadSkillsGraphForAdaptive();

  const skillMeta = allSkills.find((s) => s.id === session.currentSkillId);
  const existingHistory = (session.historyJson ?? []) as unknown as AdaptiveAnswerHistoryEntry[];
  const stepNumber = existingHistory.length + 1;

  const newEntry: AdaptiveAnswerHistoryEntry = {
    stepNumber,
    questionId: qRow.id,
    skillId: session.currentSkillId,
    skillCode: skillMeta?.skillCode ?? `SK-${session.currentSkillId}`,
    skillTitle: skillMeta?.title ?? 'مهارة عربية',
    subjectCode: skillMeta?.subjectCode ?? 'GR',
    difficultyLevel: qRow.difficultyLevel,
    isCorrect: evaluation.isCorrect,
    probeReason: session.currentProbeReason as AdaptiveProbeReason,
    triggeredBySkillId: session.currentTriggeredBySkillId ?? null,
    depth: session.currentDepth,
  };

  const updatedHistory = [...existingHistory, newEntry];
  const existingQueue = (session.pendingQueueJson ?? []) as AdaptiveBacktrackQueueItem[];

  const nextDecision = pickNextAdaptiveStep({
    allSkills,
    edges,
    availableSkillIds,
    history: updatedHistory,
    pendingBacktrackQueue: existingQueue,
    maxQuestions: session.maxQuestions,
    subjectCodeFilter: session.subjectCodeFilter,
  });

  const usedQuestionIds = new Set(updatedHistory.map((h) => h.questionId));
  let nextQuestionId: number | null = null;
  let nextSafeQuestion: StudentSafeQuestionPayload | null = null;
  let nextSkillMeta: AdaptiveSkillNode | null = null;

  if (!nextDecision.shouldFinish && nextDecision.nextSkillId) {
    const pool = questionsBySkill.get(nextDecision.nextSkillId) ?? [];
    nextQuestionId = selectBestQuestionForSkill(pool, nextDecision.targetDifficulty, usedQuestionIds);
    if (nextQuestionId) {
      nextSafeQuestion = await fetchSafeQuestionPayload(nextQuestionId);
      nextSkillMeta = allSkills.find((s) => s.id === nextDecision.nextSkillId) ?? null;
    }
  }

  const isCompleted = !nextSafeQuestion || !nextSkillMeta;

  if (isCompleted) {
    const report = computeRootCauseDiagnosticReport({
      allSkills,
      edges,
      history: updatedHistory,
    });

    await withDbRetry(() =>
      db
        .update(adaptiveDiagnosticSessions)
        .set({
          status: 'completed',
          currentQuestionId: null,
          currentSkillId: null,
          pendingQueueJson: [],
          historyJson: updatedHistory as unknown as Record<string, unknown>[],
          reportJson: report as unknown as Record<string, unknown>,
          overallAccuracyPercent: report.overallAccuracyPercent,
          rootGapsCount: report.rootCauseGaps.length,
          completedAt: new Date(),
        })
        .where(eq(adaptiveDiagnosticSessions.id, session.id))
    );

    // Sync diagnostic evidence gently into student_skill_mastery for newly discovered gaps
    if (session.organizationId) {
      const [studentProfile] = await withDbRetry(() =>
        db
          .select({ id: students.id })
          .from(students)
          .where(
            and(
              eq(students.userId, input.studentId),
              eq(students.organizationId, session.organizationId!)
            )
          )
          .limit(1)
      );
      if (studentProfile) {
        for (const gap of report.rootCauseGaps) {
          const [existingMastery] = await withDbRetry(() =>
            db
              .select({ id: studentSkillMastery.id })
              .from(studentSkillMastery)
              .where(
                and(
                  eq(studentSkillMastery.organizationId, session.organizationId!),
                  eq(studentSkillMastery.studentId, studentProfile.id),
                  eq(studentSkillMastery.skillId, gap.rootSkillId)
                )
              )
              .limit(1)
          );
          if (!existingMastery) {
            await withDbRetry(() =>
              db.insert(studentSkillMastery).values({
                organizationId: session.organizationId!,
                studentId: studentProfile.id,
                skillId: gap.rootSkillId,
                masteryScore: '35.00',
                confidenceLevel: '40.00',
                attemptsCount: 1,
                correctCount: 0,
                verificationStatus: 'foundation_needed',
                lastPracticeAt: new Date(),
              })
            );
          }
        }
      }
    }

    return {
      completed: true,
      lastEvaluation: {
        isCorrect: evaluation.isCorrect,
        feedbackAr: evaluation.feedbackAr,
        explanation: qRow.explanation,
        skillTitle: newEntry.skillTitle,
        probeReason: newEntry.probeReason,
      },
      report,
    };
  }

  await withDbRetry(() =>
    db
      .update(adaptiveDiagnosticSessions)
      .set({
        currentQuestionId: nextQuestionId,
        currentSkillId: nextSkillMeta!.id,
        currentProbeReason: nextDecision.probeReason,
        currentTriggeredBySkillId: nextDecision.triggeredBySkillId,
        currentDepth: nextDecision.depth,
        pendingQueueJson: nextDecision.updatedQueue,
        historyJson: updatedHistory as unknown as Record<string, unknown>[],
      })
      .where(eq(adaptiveDiagnosticSessions.id, session.id))
  );

  return {
    completed: false,
    lastEvaluation: {
      isCorrect: evaluation.isCorrect,
      feedbackAr: evaluation.feedbackAr,
      explanation: qRow.explanation,
      skillTitle: newEntry.skillTitle,
      probeReason: newEntry.probeReason,
    },
    nextStep: {
      stepNumber: updatedHistory.length + 1,
      maxQuestions: session.maxQuestions,
      probeReason: nextDecision.probeReason,
      depth: nextDecision.depth,
      currentSkill: {
        id: nextSkillMeta!.id,
        skillCode: nextSkillMeta!.skillCode,
        title: nextSkillMeta!.title,
        subjectCode: nextSkillMeta!.subjectCode,
        subjectNameAr: nextSkillMeta!.subjectNameAr,
      },
      question: nextSafeQuestion,
    },
  };
}

export async function resolveStudentUserIdFromProfile(input: {
  studentProfileId: number;
  organizationId: number;
}): Promise<number | null> {
  const identity = await resolveStudentIdentityByProfileId({
    organizationId: input.organizationId,
    studentProfileId: input.studentProfileId,
  });
  return identity?.studentUserId ?? null;
}

export async function listAdaptiveDiagnosticHistoryForStudent(input: {
  organizationId: number;
  studentId: number;
  limit?: number;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'سجل التشخيص التكيفي');
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(adaptiveDiagnosticSessions)
      .where(
        and(
          eq(adaptiveDiagnosticSessions.organizationId, orgId),
          eq(adaptiveDiagnosticSessions.studentId, input.studentId),
          eq(adaptiveDiagnosticSessions.status, 'completed')
        )
      )
      .orderBy(desc(adaptiveDiagnosticSessions.completedAt))
      .limit(input.limit ?? 8)
  );

  return rows.map((r) => ({
    id: r.id,
    subjectCodeFilter: r.subjectCodeFilter,
    overallAccuracyPercent: r.overallAccuracyPercent ?? 0,
    rootGapsCount: r.rootGapsCount,
    completedAt: r.completedAt?.toISOString() ?? r.startedAt.toISOString(),
    report: (r.reportJson ?? null) as AdaptiveDiagnosticReportDto | null,
  }));
}

// =============================================================================
// 2. LISTENING & AUDIO DICTATION STUDIO (HYBRID TTS + TEACHER RECORDINGS)
// =============================================================================

export async function listAudioDictationItemsForUser(input: {
  organizationId: number;
  studentId: number;
  mode?: 'dictation' | 'listening' | 'all';
  isStaff: boolean;
}) {
  const orgId = assertValidOrganizationId(input.organizationId, 'مختبر الإملاء الصوتي');
  await ensureDefaultAudioDictationSeeded();

  const scopeFilter = or(
    isNull(audioDictationItems.organizationId),
    eq(audioDictationItems.organizationId, orgId)
  );

  const conditions = [eq(audioDictationItems.isActive, true), scopeFilter];
  if (input.mode && input.mode !== 'all') {
    conditions.push(eq(audioDictationItems.mode, input.mode));
  }

  const [itemRows, attemptRows, skillRows] = await Promise.all([
    withDbRetry(() =>
      db
        .select({
          id: audioDictationItems.id,
          organizationId: audioDictationItems.organizationId,
          itemCode: audioDictationItems.itemCode,
          mode: audioDictationItems.mode,
          title: audioDictationItems.title,
          difficultyLevel: audioDictationItems.difficultyLevel,
          gradeBand: audioDictationItems.gradeBand,
          targetSkillCode: audioDictationItems.targetSkillCode,
          vocalizedText: audioDictationItems.vocalizedText,
          maxReplays: audioDictationItems.maxReplays,
          focusRuleAr: audioDictationItems.focusRuleAr,
          comprehensionQuestionsJson: audioDictationItems.comprehensionQuestionsJson,
          hasCustomAudio: audioDictationItems.customAudioMimeType,
          customAudioFileName: audioDictationItems.customAudioFileName,
          hasCachedTts: audioDictationItems.ttsTextHash,
          sortOrder: audioDictationItems.sortOrder,
        })
        .from(audioDictationItems)
        .where(and(...conditions))
        .orderBy(asc(audioDictationItems.sortOrder), asc(audioDictationItems.id))
    ),
    withDbRetry(() =>
      db
        .select({
          itemId: audioDictationAttempts.itemId,
          accuracyPercent: audioDictationAttempts.accuracyPercent,
          createdAt: audioDictationAttempts.createdAt,
        })
        .from(audioDictationAttempts)
        .where(
          and(
            eq(audioDictationAttempts.organizationId, orgId),
            eq(audioDictationAttempts.studentId, input.studentId)
          )
        )
        .orderBy(desc(audioDictationAttempts.createdAt))
    ),
    withDbRetry(() =>
      db.select({ id: skills.id, skillCode: skills.skillCode, title: skills.title }).from(skills)
    ),
  ]);

  const skillByCode = new Map<string, { id: number; title: string }>();
  for (const s of skillRows) {
    skillByCode.set(s.skillCode, { id: s.id, title: s.title });
  }

  const bestAttemptByItem = new Map<
    number,
    { bestAccuracy: number; attemptsCount: number; lastAttemptAt: string }
  >();
  for (const a of attemptRows) {
    const existing = bestAttemptByItem.get(a.itemId);
    if (!existing) {
      bestAttemptByItem.set(a.itemId, {
        bestAccuracy: a.accuracyPercent,
        attemptsCount: 1,
        lastAttemptAt: a.createdAt.toISOString(),
      });
    } else {
      existing.attemptsCount += 1;
      if (a.accuracyPercent > existing.bestAccuracy) {
        existing.bestAccuracy = a.accuracyPercent;
      }
    }
  }

  return itemRows.map((row) => {
    const skillInfo = skillByCode.get(row.targetSkillCode);
    const stats = bestAttemptByItem.get(row.id);
    const safeQuestions = (row.comprehensionQuestionsJson ?? []).map((q) => ({
      id: q.id,
      prompt: q.prompt,
      options: q.options,
    }));

    return {
      id: row.id,
      itemCode: row.itemCode,
      mode: row.mode as 'dictation' | 'listening',
      title: row.title,
      difficultyLevel: row.difficultyLevel,
      gradeBand: row.gradeBand,
      targetSkillCode: row.targetSkillCode,
      targetSkillId: skillInfo?.id ?? null,
      targetSkillTitle: skillInfo?.title ?? row.targetSkillCode,
      // Security: never leak dictation answer text to students before submission
      vocalizedTextPreview: input.isStaff ? row.vocalizedText : null,
      maxReplays: row.maxReplays,
      focusRuleAr: row.focusRuleAr,
      comprehensionQuestions: safeQuestions,
      audioSource: row.hasCustomAudio
        ? ('teacher_recording' as const)
        : row.hasCachedTts
        ? ('tts_cached' as const)
        : ('tts_on_demand' as const),
      customAudioFileName: row.customAudioFileName ?? null,
      bestAccuracy: stats?.bestAccuracy ?? null,
      attemptsCount: stats?.attemptsCount ?? 0,
    };
  });
}

export async function getOrGenerateAudioForItem(input: {
  itemId: number;
  organizationId: number | null;
  forceRegenerateTts?: boolean;
}) {
  const [item] = await withDbRetry(() =>
    db
      .select()
      .from(audioDictationItems)
      .where(and(eq(audioDictationItems.id, input.itemId), eq(audioDictationItems.isActive, true)))
      .limit(1)
  );

  if (!item) {
    throw new Error('تمرين الاستماع أو الإملاء غير موجود.');
  }
  if (item.organizationId !== null && item.organizationId !== input.organizationId) {
    throw new Error('لا تملك صلاحية الوصول إلى هذا التمرين الصوتي.');
  }

  // Priority 1: Teacher's custom uploaded recording (unless staff explicitly requests TTS refresh)
  if (!input.forceRegenerateTts && item.customAudioBase64 && item.customAudioMimeType) {
    return {
      source: 'teacher_recording' as const,
      mimeType: item.customAudioMimeType,
      base64Data: item.customAudioBase64,
      fileName: item.customAudioFileName ?? 'teacher-audio',
    };
  }

  // Priority 2: Cached Gemini Arabic TTS WAV matching current vocalizedText hash
  const currentHash = sha256Text(item.vocalizedText);
  if (
    !input.forceRegenerateTts &&
    item.ttsAudioBase64 &&
    item.ttsTextHash === currentHash
  ) {
    return {
      source: 'tts_cached' as const,
      mimeType: item.ttsAudioMimeType || 'audio/wav',
      base64Data: item.ttsAudioBase64,
      fileName: `${item.itemCode}.wav`,
    };
  }

  // Priority 3: Generate fresh Modern Standard Arabic speech via Gemini 3.8 Flash Lite TTS & cache in DB
  const generated = await generateArabicSpeechWav(item.vocalizedText);

  await withDbRetry(() =>
    db
      .update(audioDictationItems)
      .set({
        ttsAudioBase64: generated.base64Wav,
        ttsAudioMimeType: generated.mimeType,
        ttsTextHash: currentHash,
        updatedAt: new Date(),
      })
      .where(eq(audioDictationItems.id, item.id))
  );

  return {
    source: 'tts_generated' as const,
    mimeType: generated.mimeType,
    base64Data: generated.base64Wav,
    fileName: `${item.itemCode}.wav`,
  };
}

export async function uploadCustomAudioForItem(input: {
  itemId: number;
  organizationId: number | null;
  actorUserId: number;
  actorRole: string;
  mimeType: string;
  base64Data: string;
  fileName: string;
  ipAddress?: string | null;
}) {
  const validation = validateAudioUploadPayload({
    mimeType: input.mimeType,
    base64Data: input.base64Data,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const [item] = await withDbRetry(() =>
    db
      .select({ id: audioDictationItems.id, organizationId: audioDictationItems.organizationId, itemCode: audioDictationItems.itemCode })
      .from(audioDictationItems)
      .where(eq(audioDictationItems.id, input.itemId))
      .limit(1)
  );
  if (!item) {
    throw new Error('تمرين الاستماع غير موجود.');
  }
  if (item.organizationId !== null && item.organizationId !== input.organizationId) {
    throw new Error('لا تملك صلاحية تعديل هذا التمرين الصوتي.');
  }

  const cleanedBase64 = input.base64Data.replace(/^data:[^;]+;base64,/i, '').trim();
  const safeFileName = input.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, '').slice(0, 80) || 'teacher-audio';

  await withDbRetry(() =>
    db
      .update(audioDictationItems)
      .set({
        customAudioBase64: cleanedBase64,
        customAudioMimeType: validation.normalizedMimeType,
        customAudioFileName: safeFileName,
        customAudioUploadedBy: input.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(audioDictationItems.id, item.id))
  );

  await recordAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'audio_lab.custom_audio_uploaded',
    resourceType: 'audio_dictation_items',
    resourceId: String(item.id),
    metadataJson: {
      itemCode: item.itemCode,
      mimeType: validation.normalizedMimeType,
      byteSize: validation.byteSize,
    },
    ipAddress: input.ipAddress ?? null,
  });

  return {
    itemId: item.id,
    mimeType: validation.normalizedMimeType,
    fileName: safeFileName,
    byteSize: validation.byteSize,
  };
}

export async function clearCustomAudioForItem(input: {
  itemId: number;
  organizationId: number | null;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}) {
  const [item] = await withDbRetry(() =>
    db
      .select({ id: audioDictationItems.id, organizationId: audioDictationItems.organizationId, itemCode: audioDictationItems.itemCode })
      .from(audioDictationItems)
      .where(eq(audioDictationItems.id, input.itemId))
      .limit(1)
  );
  if (!item) {
    throw new Error('تمرين الاستماع غير موجود.');
  }
  if (item.organizationId !== null && item.organizationId !== input.organizationId) {
    throw new Error('لا تملك صلاحية تعديل هذا التمرين.');
  }

  await withDbRetry(() =>
    db
      .update(audioDictationItems)
      .set({
        customAudioBase64: null,
        customAudioMimeType: null,
        customAudioFileName: null,
        customAudioUploadedBy: null,
        updatedAt: new Date(),
      })
      .where(eq(audioDictationItems.id, item.id))
  );

  await recordAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'audio_lab.custom_audio_cleared',
    resourceType: 'audio_dictation_items',
    resourceId: String(item.id),
    metadataJson: { itemCode: item.itemCode },
    ipAddress: input.ipAddress ?? null,
  });

  return { cleared: true };
}

export async function createCustomAudioDictationItem(input: {
  organizationId: number | null;
  actorUserId: number;
  actorRole: string;
  mode: 'dictation' | 'listening';
  title: string;
  difficultyLevel: 1 | 2 | 3;
  gradeBand: string;
  targetSkillCode: string;
  vocalizedText: string;
  maxReplays: number;
  focusRuleAr: string;
  comprehensionQuestions?: Array<{
    id: string;
    prompt: string;
    options: Array<{ key: string; text: string }>;
    correctKey: string;
    explanation: string;
  }>;
  ipAddress?: string | null;
}) {
  const itemCode = `${input.mode === 'dictation' ? 'DICT' : 'LIST'}-ORG-${Date.now().toString(36).toUpperCase()}`;

  const [created] = await withDbRetry(() =>
    db
      .insert(audioDictationItems)
      .values({
        organizationId: input.organizationId,
        itemCode,
        mode: input.mode,
        title: input.title.trim(),
        difficultyLevel: input.difficultyLevel,
        gradeBand: input.gradeBand.trim() || '4-9',
        targetSkillCode: input.targetSkillCode.trim().toUpperCase(),
        vocalizedText: input.vocalizedText.trim(),
        maxReplays: Math.max(1, Math.min(6, input.maxReplays)),
        focusRuleAr: input.focusRuleAr.trim(),
        comprehensionQuestionsJson: input.comprehensionQuestions ?? [],
        createdByUserId: input.actorUserId,
        sortOrder: 500,
        isActive: true,
      })
      .returning()
  );

  await recordAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'audio_lab.item_created',
    resourceType: 'audio_dictation_items',
    resourceId: String(created.id),
    metadataJson: { itemCode: created.itemCode, mode: created.mode, title: created.title },
    ipAddress: input.ipAddress ?? null,
  });

  return created;
}

export async function submitAudioDictationAttempt(input: {
  itemId: number;
  studentId: number;
  organizationId: number | null;
  submittedText?: string;
  submittedAnswers?: Record<string, string>;
  listenCount?: number;
}) {
  const [item] = await withDbRetry(() =>
    db
      .select()
      .from(audioDictationItems)
      .where(and(eq(audioDictationItems.id, input.itemId), eq(audioDictationItems.isActive, true)))
      .limit(1)
  );

  if (!item) {
    throw new Error('تمرين الاستماع أو الإملاء غير موجود.');
  }

  const allSkillRows = await withDbRetry(() =>
    db.select({ id: skills.id, skillCode: skills.skillCode, title: skills.title }).from(skills)
  );
  const skillByCode = new Map<string, { id: number; title: string }>();
  for (const s of allSkillRows) {
    skillByCode.set(s.skillCode, { id: s.id, title: s.title });
  }

  const safeListenCount = Math.max(1, Math.min(20, Math.round(input.listenCount ?? 1)));

  if (item.mode === 'dictation') {
    const rawStudentText = (input.submittedText ?? '').trim();
    if (!rawStudentText) {
      throw new Error('يرجى كتابة النص الذي استمعت إليه قبل التسليم.');
    }

    const evaluation: ArabicDictationEvaluation = evaluateArabicDictation(
      item.vocalizedText,
      rawStudentText
    );

    const enrichedErrorSummary = evaluation.errorSummary.map((err) => {
      const targetSkill = skillByCode.get(err.recommendedSkillCode);
      return {
        ...err,
        recommendedSkillId: targetSkill?.id ?? null,
        recommendedSkillTitle: targetSkill?.title ?? err.labelAr,
      };
    });

    await withDbRetry(() =>
      db.insert(audioDictationAttempts).values({
        organizationId: input.organizationId,
        studentId: input.studentId,
        itemId: item.id,
        mode: 'dictation',
        submittedText: rawStudentText,
        submittedAnswersJson: {},
        accuracyPercent: evaluation.accuracyPercent,
        listenCount: safeListenCount,
        errorSummaryJson: enrichedErrorSummary as unknown as Record<string, unknown>[],
      })
    );

    // Sync mastery signal into student_mastery for the primary target skill
    const primarySkill = skillByCode.get(item.targetSkillCode);
    if (primarySkill) {
      await syncAudioMasterySignal({
        studentId: input.studentId,
        organizationId: input.organizationId,
        skillId: primarySkill.id,
        accuracyPercent: evaluation.accuracyPercent,
        lastErrorType: evaluation.errorSummary.length > 0 ? 'orthographic_linguistic_error' : null,
      });
    }

    return {
      mode: 'dictation' as const,
      accuracyPercent: evaluation.accuracyPercent,
      matchedWordsCount: evaluation.matchedWordsCount,
      totalExpectedWords: evaluation.totalExpectedWords,
      vocalizedText: item.vocalizedText,
      focusRuleAr: item.focusRuleAr,
      encouragingFeedbackAr: evaluation.encouragingFeedbackAr,
      tokens: evaluation.tokens,
      errorSummary: enrichedErrorSummary,
    };
  }

  // Listening comprehension grading
  const questionsList = item.comprehensionQuestionsJson ?? [];
  const answers = input.submittedAnswers ?? {};
  let correctCount = 0;

  const questionResults = questionsList.map((q) => {
    const selectedKey = String(answers[q.id] ?? '').trim();
    const isCorrect = selectedKey === q.correctKey;
    if (isCorrect) correctCount += 1;
    return {
      id: q.id,
      prompt: q.prompt,
      selectedKey,
      correctKey: q.correctKey,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const accuracyPercent =
    questionsList.length > 0 ? Math.round((correctCount / questionsList.length) * 100) : 100;

  await withDbRetry(() =>
    db.insert(audioDictationAttempts).values({
      organizationId: input.organizationId,
      studentId: input.studentId,
      itemId: item.id,
      mode: 'listening',
      submittedText: null,
      submittedAnswersJson: answers,
      accuracyPercent,
      listenCount: safeListenCount,
      errorSummaryJson: [],
    })
  );

  const primarySkill = skillByCode.get(item.targetSkillCode);
  if (primarySkill) {
    await syncAudioMasterySignal({
      studentId: input.studentId,
      organizationId: input.organizationId,
      skillId: primarySkill.id,
      accuracyPercent,
      lastErrorType: accuracyPercent < 80 ? 'inference_error' : null,
    });
  }

  return {
    mode: 'listening' as const,
    accuracyPercent,
    correctCount,
    totalQuestions: questionsList.length,
    vocalizedText: item.vocalizedText,
    focusRuleAr: item.focusRuleAr,
    questionResults,
    recommendedSkillId: primarySkill?.id ?? null,
    recommendedSkillTitle: primarySkill?.title ?? item.targetSkillCode,
  };
}

async function syncAudioMasterySignal(input: {
  studentId: number;
  organizationId: number | null;
  skillId: number;
  accuracyPercent: number;
  lastErrorType: string | null;
}) {
  if (!input.organizationId) return;

  const [studentProfile] = await withDbRetry(() =>
    db
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.userId, input.studentId),
          eq(students.organizationId, input.organizationId!)
        )
      )
      .limit(1)
  );
  if (!studentProfile) return;

  const [existing] = await withDbRetry(() =>
    db
      .select()
      .from(studentSkillMastery)
      .where(
        and(
          eq(studentSkillMastery.organizationId, input.organizationId!),
          eq(studentSkillMastery.studentId, studentProfile.id),
          eq(studentSkillMastery.skillId, input.skillId)
        )
      )
      .limit(1)
  );

  const isSuccess = input.accuracyPercent >= 80;

  if (!existing) {
    await withDbRetry(() =>
      db.insert(studentSkillMastery).values({
        organizationId: input.organizationId!,
        studentId: studentProfile.id,
        skillId: input.skillId,
        masteryScore: input.accuracyPercent.toFixed(2),
        confidenceLevel: (isSuccess ? 55 : 40).toFixed(2),
        attemptsCount: 1,
        correctCount: isSuccess ? 1 : 0,
        verificationStatus: isSuccess ? 'in_progress' : 'foundation_needed',
        lastPracticeAt: new Date(),
      })
    );
    return;
  }

  const currentScore = Number(existing.masteryScore ?? 0);
  const nextScore = Math.round(currentScore * 0.65 + input.accuracyPercent * 0.35);
  await withDbRetry(() =>
    db
      .update(studentSkillMastery)
      .set({
        masteryScore: nextScore.toFixed(2),
        attemptsCount: existing.attemptsCount + 1,
        correctCount: existing.correctCount + (isSuccess ? 1 : 0),
        lastPracticeAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(studentSkillMastery.id, existing.id))
  );
}
