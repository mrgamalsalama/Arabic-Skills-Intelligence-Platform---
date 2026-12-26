import type { ErrorType, QuestionType } from './questions.ts';
import type { SkillMasteryCriteria } from './types.ts';

export type MasteryStatus =
  | 'unverified'
  | 'foundation_needed'
  | 'in_progress'
  | 'candidate'
  | 'verified';

export type SessionType = 'practice' | 'remediation' | 'verification' | 'enrichment';

export const MASTERY_STATUS_LABELS: Record<
  MasteryStatus,
  { labelAr: string; shortAr: string; tone: 'neutral' | 'amber' | 'azure' | 'teal' | 'emerald' }
> = {
  unverified: {
    labelAr: 'لم يبدأ التدريب بعد',
    shortAr: 'جديدة',
    tone: 'neutral',
  },
  foundation_needed: {
    labelAr: 'تحتاج إلى تأسيس ومراجعة',
    shortAr: 'تحتاج تأسيسًا',
    tone: 'amber',
  },
  in_progress: {
    labelAr: 'قيد التعلم والتدريب',
    shortAr: 'قيد التعلم',
    tone: 'azure',
  },
  candidate: {
    labelAr: 'مرشّح لاختبار التحقق المستقل',
    shortAr: 'مرشّح للإتقان',
    tone: 'teal',
  },
  verified: {
    labelAr: 'إتقان متحقّق باختبار مستقل',
    shortAr: 'متقنة بتحقق',
    tone: 'emerald',
  },
};

export const SESSION_TYPE_LABELS: Record<SessionType, { labelAr: string; descriptionAr: string }> =
  {
    practice: {
      labelAr: 'تدريب تكيفي',
      descriptionAr: 'تتدرج صعوبة الأسئلة تلقائيًا حسب إجاباتك مع تلميحات متدرجة وتفسير فوري.',
    },
    remediation: {
      labelAr: 'جلسة تأسيس وعلاج',
      descriptionAr: 'تدريب موجه بأسئلة متدرجة لمعالجة أنماط الأخطاء وتثبيت القاعدة.',
    },
    verification: {
      labelAr: 'اختبار التحقق المستقل',
      descriptionAr: 'اختبار مستقل بلا تلميحات لإثبات ثبات الإتقان الفعلي للمهارة.',
    },
    enrichment: {
      labelAr: 'تحدٍّ إثرائي متقدم',
      descriptionAr: 'أسئلة تطبيقية وتحليلية عالية المستوى لتعميق الملكة اللغوية.',
    },
  };

export interface AdaptiveResponseSignal {
  isCorrect: boolean;
  scoreAwarded: number; // 0..100
  difficultyLevel: number; // 1..5
  questionType: QuestionType | string;
  hintsUsedCount: number;
  errorType: ErrorType | string | null;
  sessionType: SessionType | string;
  responseTimeMs?: number | null;
  expectedTimeSec?: number | null;
  sessionId?: number | string | null;
  createdAt?: Date | string | null;
}

/**
 * Calibrated confidence-level parameters (Bundle 2):
 * Prevents overstating mastery confidence from a single sitting.
 *
 * Raw score (0..100) = round(
 *   0.30 * min(1, attempts / minAttempts)
 * + 0.20 * min(1, distinctQuestionTypes / minQuestionTypes)
 * + 0.15 * unassistedCorrectRate (correct && hintsUsedCount === 0)
 * + 0.20 * min(1, distinctSessions / 2)
 * + 0.15 * temporalSpreadFactor (0 if <4h or unknown, 0.5 if >=4h, 1.0 if >=24h)
 * ) * 100
 *
 * Caps (when independent verification has NOT yet been passed):
 * - Single session (distinctSessions <= 1): capped at 75%
 * - Multiple sessions within <24 hours: capped at 85%
 * - >= 2 sessions spanning >= 24 hours OR passing independent verification: eligible up to 100%
 */
export const CONFIDENCE_LEVEL_CALIBRATION = {
  SINGLE_SESSION_CAP: 75,
  SAME_DAY_MULTI_SESSION_CAP: 85,
  MIN_SESSIONS_FOR_FULL_SPREAD: 2,
  PARTIAL_TEMPORAL_SPREAD_HOURS: 4,
  FULL_TEMPORAL_SPREAD_HOURS: 24,
  VERIFICATION_PASS_BOOST: 15,
  WEIGHTS: {
    attemptCoverage: 0.3,
    diversityCoverage: 0.2,
    unassistedRate: 0.15,
    sessionSpread: 0.2,
    temporalSpread: 0.15,
  },
} as const;

export interface AdaptiveDifficultyResult {
  nextDifficulty: number;
  direction: 'up' | 'down' | 'same';
  reasonAr: string;
}

/**
 * Adaptive Learning Engine: dynamically adjusts next question difficulty (1..5)
 * based on recent session accuracy, hint reliance, and session mode.
 */
export function computeNextDifficulty(params: {
  currentDifficulty: number;
  sessionType: SessionType;
  recentSessionResponses: AdaptiveResponseSignal[];
}): AdaptiveDifficultyResult {
  const { currentDifficulty, sessionType, recentSessionResponses } = params;
  const clamp = (v: number) => Math.max(1, Math.min(5, v));

  if (recentSessionResponses.length === 0) {
    if (sessionType === 'remediation') {
      return {
        nextDifficulty: 1,
        direction: 'same',
        reasonAr: 'تبدأ الجلسة العلاجية بالمستوى التأسيسي لبناء الثقة وتثبيت المفهوم.',
      };
    }
    if (sessionType === 'verification') {
      return {
        nextDifficulty: 3,
        direction: 'same',
        reasonAr: 'يبدأ اختبار التحقق المستقل بمستوى تطبيقي متوازن لقياس الإتقان الحقيقي.',
      };
    }
    if (sessionType === 'enrichment') {
      return {
        nextDifficulty: 4,
        direction: 'same',
        reasonAr: 'يبدأ المسار الإثرائي بمستوى تحليلي متقدم.',
      };
    }
    return {
      nextDifficulty: clamp(currentDifficulty),
      direction: 'same',
      reasonAr: 'تبدأ الجلسة التدريبية بالمستوى المتوازن المناسب لمسارك.',
    };
  }

  const last = recentSessionResponses[recentSessionResponses.length - 1];
  const prev =
    recentSessionResponses.length >= 2
      ? recentSessionResponses[recentSessionResponses.length - 2]
      : null;

  // In verification mode, step gently within levels 2..4 to verify broad mastery
  if (sessionType === 'verification') {
    if (last.isCorrect && currentDifficulty < 4) {
      return {
        nextDifficulty: clamp(currentDifficulty + 1),
        direction: 'up',
        reasonAr: 'إجابة دقيقة في التحقق؛ ينتقل الاختبار لسؤال أعمق للتثبت من ثبات المهارة.',
      };
    }
    return {
      nextDifficulty: clamp(currentDifficulty),
      direction: 'same',
      reasonAr: 'متابعة التحقق من ثبات الإتقان عبر نمط سؤال آخر.',
    };
  }

  // Two consecutive unassisted correct answers -> step UP
  if (last.isCorrect && last.hintsUsedCount === 0 && prev && prev.isCorrect && prev.hintsUsedCount === 0) {
    const next = clamp(currentDifficulty + 1);
    if (next > currentDifficulty) {
      return {
        nextDifficulty: next,
        direction: 'up',
        reasonAr: 'أحسنت! إجابتان متتاليتان صحيحتان بلا تلميحات، فارتفع مستوى التحدي تدريجيًا.',
      };
    }
  }

  // Single fast & clean correct answer at difficulty 1 -> step up to 2
  if (last.isCorrect && last.hintsUsedCount === 0 && currentDifficulty === 1 && sessionType === 'practice') {
    return {
      nextDifficulty: 2,
      direction: 'up',
      reasonAr: 'بداية موفّقة في المستوى التأسيسي؛ ننتقل الآن لمستوى تطبيقي أعلى.',
    };
  }

  // Two consecutive wrong answers OR wrong answer even after >= 2 hints -> step DOWN
  if (!last.isCorrect && ((prev && !prev.isCorrect) || last.hintsUsedCount >= 2)) {
    const next = clamp(currentDifficulty - 1);
    if (next < currentDifficulty) {
      return {
        nextDifficulty: next,
        direction: 'down',
        reasonAr: 'تم تخفيف مستوى الصعوبة مؤقتًا لتثبيت القاعدة الأساسية بخطوات هادئة.',
      };
    }
  }

  return {
    nextDifficulty: clamp(currentDifficulty),
    direction: 'same',
    reasonAr: last.isCorrect
      ? 'أداء مستقر؛ نواصل التدريب على نفس المستوى لتعزيز التمكن.'
      : 'لا بأس بالخطأ؛ ستتدرب على سؤال مماثل لترسيخ القاعدة بوضوح.',
  };
}

export interface ErrorDiagnosisResult {
  shouldTriggerRemediation: boolean;
  dominantErrorType: ErrorType | null;
  errorCounts: Record<string, number>;
  recommendPrerequisiteReview: boolean;
  guidanceAr: string | null;
}

/**
 * Error Diagnosis Engine: detects recurring patterns across the 7 pedagogical error types
 * and decides when to trigger a non-punitive targeted remediation plan.
 */
export function diagnoseErrorPattern(params: {
  recentResponses: AdaptiveResponseSignal[];
  hasPrerequisiteSkill: boolean;
}): ErrorDiagnosisResult {
  const window = params.recentResponses.slice(-5);
  const errorCounts: Record<string, number> = {};
  let wrongCount = 0;
  let lowDifficultyWrongCount = 0;

  for (const r of window) {
    if (!r.isCorrect) {
      wrongCount += 1;
      if (r.difficultyLevel <= 2) lowDifficultyWrongCount += 1;
      const key = r.errorType || 'concept_misunderstanding';
      errorCounts[key] = (errorCounts[key] ?? 0) + 1;
    }
  }

  let dominantErrorType: ErrorType | null = null;
  let maxErr = 0;
  for (const [k, count] of Object.entries(errorCounts)) {
    if (count > maxErr) {
      maxErr = count;
      dominantErrorType = k as ErrorType;
    }
  }

  const shouldTriggerRemediation = wrongCount >= 2 && (maxErr >= 2 || wrongCount >= 3);
  const recommendPrerequisiteReview =
    params.hasPrerequisiteSkill &&
    (dominantErrorType === 'prerequisite_gap' || lowDifficultyWrongCount >= 2);

  let guidanceAr: string | null = null;
  if (shouldTriggerRemediation) {
    guidanceAr = recommendPrerequisiteReview
      ? 'نلاحظ تكرر الخطأ في الجوانب التأسيسية؛ يُنصح بمراجعة المهارة السابقة سريعًا ثم العودة لإتقان هذه المهارة بثقة.'
      : 'رصد النظام نمط خطأ متكرر يمكن تجاوزه بسهولة عبر جلسة تأسيسية قصيرة وموجهة.';
  }

  return {
    shouldTriggerRemediation,
    dominantErrorType,
    errorCounts,
    recommendPrerequisiteReview,
    guidanceAr,
  };
}

export interface MasteryMetricsResult {
  masteryScore: number; // 0..100
  confidenceLevel: number; // 0..100
  attemptsCount: number;
  correctCount: number;
  distinctQuestionTypes: number;
  verificationStatus: MasteryStatus;
  verifiedNow: boolean;
  nextReviewDays: number;
}

/**
 * Verified Mastery Engine:
 * - Mastery is NEVER granted from raw percentage alone.
 * - Weights recency, difficulty, and hint independence.
 * - Requires independent verification pass when `verificationRequired` is true.
 */
export function calculateSkillMasteryMetrics(params: {
  responses: AdaptiveResponseSignal[];
  criteria: SkillMasteryCriteria;
  previousStatus?: MasteryStatus;
  verificationSessionPassed?: boolean;
}): MasteryMetricsResult {
  const { responses, criteria, previousStatus = 'unverified', verificationSessionPassed = false } =
    params;

  const attemptsCount = responses.length;
  if (attemptsCount === 0) {
    return {
      masteryScore: 0,
      confidenceLevel: 0,
      attemptsCount: 0,
      correctCount: 0,
      distinctQuestionTypes: 0,
      verificationStatus: 'unverified',
      verifiedNow: false,
      nextReviewDays: 1,
    };
  }

  const correctCount = responses.filter((r) => r.isCorrect).length;
  const distinctTypes = new Set(responses.map((r) => r.questionType));
  const distinctQuestionTypes = distinctTypes.size;

  // Recency-weighted & difficulty-weighted mastery score (last 12 responses matter most)
  const recent = responses.slice(-12);
  let weightedEarned = 0;
  let weightedTotal = 0;

  recent.forEach((r, idx) => {
    const recencyWeight = 1 + (idx / Math.max(1, recent.length - 1)) * 0.8; // 1.0 -> 1.8
    const difficultyWeight = 0.85 + r.difficultyLevel * 0.1; // 0.95 -> 1.35
    const weight = recencyWeight * difficultyWeight;

    // Using hints reduces mastery credit to ensure genuine independent mastery
    const hintFactor = r.hintsUsedCount === 0 ? 1 : r.hintsUsedCount === 1 ? 0.8 : 0.65;
    const effectiveScore = Math.max(0, Math.min(100, r.scoreAwarded)) * hintFactor;

    weightedEarned += effectiveScore * weight;
    weightedTotal += 100 * weight;
  });

  const masteryScore =
    weightedTotal > 0 ? Math.round((weightedEarned / weightedTotal) * 100) : 0;

  // Calibrated Confidence Level:
  // Combines attempt depth (30%), question-type diversity (20%), unassisted correctness (15%),
  // multi-session spread (20%), and temporal separation >= 4h/24h (15%), with strict
  // anti-inflation caps (<= 75% from a single session, <= 85% within < 24h without verification).
  const attemptCoverage = Math.min(1, attemptsCount / Math.max(1, criteria.minAttempts));
  const diversityCoverage = Math.min(
    1,
    distinctQuestionTypes / Math.max(1, criteria.minQuestionTypes)
  );
  const unassistedRate =
    recent.filter((r) => r.isCorrect && r.hintsUsedCount === 0).length /
    Math.max(1, recent.length);

  const explicitSessionIds = new Set<string>();
  for (const r of responses) {
    if (r.sessionId !== undefined && r.sessionId !== null && String(r.sessionId).trim() !== '') {
      explicitSessionIds.add(String(r.sessionId));
    }
  }
  const distinctSessionTypes = new Set(
    responses.map((r) => String(r.sessionType || 'practice')).filter(Boolean)
  );
  const distinctSessionsCount =
    explicitSessionIds.size > 0
      ? explicitSessionIds.size
      : distinctSessionTypes.size > 1
      ? distinctSessionTypes.size
      : 1;

  const sessionSpread = Math.min(
    1,
    distinctSessionsCount / CONFIDENCE_LEVEL_CALIBRATION.MIN_SESSIONS_FOR_FULL_SPREAD
  );

  const timestampsMs = responses
    .map((r) => {
      if (!r.createdAt) return null;
      const ms = r.createdAt instanceof Date ? r.createdAt.getTime() : Date.parse(r.createdAt);
      return Number.isFinite(ms) ? ms : null;
    })
    .filter((ms): ms is number => ms !== null);

  let spanHours = 0;
  if (timestampsMs.length >= 2) {
    const minTs = Math.min(...timestampsMs);
    const maxTs = Math.max(...timestampsMs);
    spanHours = Math.max(0, (maxTs - minTs) / 3_600_000);
  }

  const temporalSpread =
    spanHours >= CONFIDENCE_LEVEL_CALIBRATION.FULL_TEMPORAL_SPREAD_HOURS
      ? 1
      : spanHours >= CONFIDENCE_LEVEL_CALIBRATION.PARTIAL_TEMPORAL_SPREAD_HOURS
      ? 0.5
      : 0;

  const w = CONFIDENCE_LEVEL_CALIBRATION.WEIGHTS;
  const rawConfidence = Math.round(
    (attemptCoverage * w.attemptCoverage +
      diversityCoverage * w.diversityCoverage +
      unassistedRate * w.unassistedRate +
      sessionSpread * w.sessionSpread +
      temporalSpread * w.temporalSpread) *
      100
  );

  let confidenceLevel: number;
  if (verificationSessionPassed) {
    confidenceLevel = Math.min(
      100,
      rawConfidence + CONFIDENCE_LEVEL_CALIBRATION.VERIFICATION_PASS_BOOST
    );
  } else if (distinctSessionsCount <= 1) {
    confidenceLevel = Math.min(CONFIDENCE_LEVEL_CALIBRATION.SINGLE_SESSION_CAP, rawConfidence);
  } else if (spanHours < CONFIDENCE_LEVEL_CALIBRATION.FULL_TEMPORAL_SPREAD_HOURS) {
    confidenceLevel = Math.min(
      CONFIDENCE_LEVEL_CALIBRATION.SAME_DAY_MULTI_SESSION_CAP,
      rawConfidence
    );
  } else {
    confidenceLevel = Math.min(100, rawConfidence);
  }

  // Determine mastery status
  let verificationStatus: MasteryStatus = 'in_progress';
  let verifiedNow = false;

  const meetsCandidateCriteria =
    masteryScore >= criteria.minMasteryScore &&
    attemptsCount >= criteria.minAttempts &&
    distinctQuestionTypes >= Math.min(criteria.minQuestionTypes, 2) &&
    confidenceLevel >= 65;

  if (verificationSessionPassed) {
    verificationStatus = 'verified';
    verifiedNow = previousStatus !== 'verified';
  } else if (previousStatus === 'verified' && masteryScore >= 75) {
    verificationStatus = 'verified';
  } else if (meetsCandidateCriteria) {
    verificationStatus = criteria.verificationRequired ? 'candidate' : 'verified';
    verifiedNow = !criteria.verificationRequired && previousStatus !== 'verified';
  } else if (attemptsCount >= 2 && masteryScore < 50) {
    verificationStatus = 'foundation_needed';
  } else {
    verificationStatus = 'in_progress';
  }

  // Align verified initial review cadence with SPACED_REPETITION_STAGES [3, 10, 30, 60]
  const nextReviewDays =
    verificationStatus === 'verified'
      ? 3
      : verificationStatus === 'candidate'
      ? 1
      : verificationStatus === 'foundation_needed'
      ? 1
      : 3;

  return {
    masteryScore,
    confidenceLevel,
    attemptsCount,
    correctCount,
    distinctQuestionTypes,
    verificationStatus,
    verifiedNow,
    nextReviewDays,
  };
}

/**
 * Evaluates whether an independent verification session proves verified mastery.
 * Requires >= 80% average score, at least 3 questions (or all available when bank has fewer),
 * and zero hints used.
 */
export function evaluateVerificationSessionPass(params: {
  sessionResponses: AdaptiveResponseSignal[];
  targetQuestionCount: number;
}): { passed: boolean; averageScore: number; reasonAr: string } {
  const { sessionResponses, targetQuestionCount } = params;
  const requiredCount = Math.max(1, Math.min(3, targetQuestionCount));
  if (sessionResponses.length < requiredCount) {
    return {
      passed: false,
      averageScore: 0,
      reasonAr: 'لم يكتمل الحد الأدنى لأسئلة اختبار التحقق المستقل بعد.',
    };
  }

  const usedHints = sessionResponses.some((r) => r.hintsUsedCount > 0);
  const averageScore = Math.round(
    sessionResponses.reduce((sum, r) => sum + r.scoreAwarded, 0) / sessionResponses.length
  );

  if (usedHints) {
    return {
      passed: false,
      averageScore,
      reasonAr: 'يشترط اختبار التحقق المستقل إتمام الحل دون استخدام تلميحات.',
    };
  }

  if (averageScore >= 80) {
    return {
      passed: true,
      averageScore,
      reasonAr: `تهانينا! أثبتَّ إتقانًا مستقلًا للمهارة بنسبة ${averageScore}% دون تلميحات.`,
    };
  }

  return {
    passed: false,
    averageScore,
    reasonAr: `حققتَ ${averageScore}% في التحقق المستقل (الحد المطلوب ٨٠٪). راجع النقاط التي أخطأت فيها ثم أعد المحاولة بثقة.`,
  };
}

export interface StudentSafeQuestionPayload {
  id: number;
  skillId: number;
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  expectedTimeSec: number;
  gradeBand: string;
  totalHintsCount: number;
  hintsAllowed: boolean;
  options: Array<{ optionKey: string; optionText: string }>;
  strictOrthography?: boolean;
  matching?: {
    leftItems: Array<{ key: string; text: string }>;
    rightItems: Array<{ key: string; text: string }>;
  };
  classification?: {
    categories: Array<{ key: string; label: string }>;
    items: Array<{ key: string; text: string }>;
  };
  rubricSummary?: {
    passingScore: number;
    requiresHumanReview: boolean;
    criteriaNames: string[];
  };
}

/**
 * Security invariant: strips ALL answer keys, isCorrect flags, distractor error keys,
 * explanations, and hints text before transmitting a question to the student browser!
 */
export function sanitizeQuestionForStudent(params: {
  id: number;
  skillId: number;
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  expectedTimeSec: number;
  gradeBand: string;
  hints: string[];
  answerKeyJson: Record<string, unknown>;
  rubricJson?: Record<string, unknown> | null;
  options: Array<{ optionKey: string; optionText: string; sortOrder: number }>;
  hintsAllowed: boolean;
}): StudentSafeQuestionPayload {
  const {
    id,
    skillId,
    questionText,
    questionType,
    difficultyLevel,
    expectedTimeSec,
    gradeBand,
    hints,
    answerKeyJson,
    rubricJson,
    options,
    hintsAllowed,
  } = params;

  const safeOptions = options
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((o) => ({ optionKey: o.optionKey, optionText: o.optionText }));

  const payload: StudentSafeQuestionPayload = {
    id,
    skillId,
    questionText,
    questionType,
    difficultyLevel,
    expectedTimeSec,
    gradeBand,
    totalHintsCount: hintsAllowed ? hints.length : 0,
    hintsAllowed,
    options: safeOptions,
  };

  if (questionType === 'fill_blank') {
    payload.strictOrthography = Boolean(answerKeyJson.strictOrthography);
  }

  if (questionType === 'matching') {
    payload.matching = {
      leftItems: Array.isArray(answerKeyJson.leftItems)
        ? (answerKeyJson.leftItems as Array<{ key: string; text: string }>)
        : [],
      rightItems: Array.isArray(answerKeyJson.rightItems)
        ? (answerKeyJson.rightItems as Array<{ key: string; text: string }>)
        : [],
    };
  }

  if (questionType === 'classification') {
    payload.classification = {
      categories: Array.isArray(answerKeyJson.categories)
        ? (answerKeyJson.categories as Array<{ key: string; label: string }>)
        : [],
      items: Array.isArray(answerKeyJson.items)
        ? (answerKeyJson.items as Array<{ key: string; text: string }>)
        : [],
    };
  }

  if (
    (questionType === 'short_answer' ||
      questionType === 'text_analysis' ||
      questionType === 'free_writing') &&
    rubricJson
  ) {
    const rawCriteria = Array.isArray(rubricJson.criteria)
      ? (rubricJson.criteria as Array<{ name?: string }>)
      : [];
    payload.rubricSummary = {
      passingScore: Number(rubricJson.passingScore ?? 70),
      requiresHumanReview:
        questionType === 'free_writing' || Boolean(rubricJson.requiresHumanReview),
      criteriaNames: rawCriteria.map((c) => String(c.name ?? '')).filter(Boolean),
    };
  }

  return payload;
}
