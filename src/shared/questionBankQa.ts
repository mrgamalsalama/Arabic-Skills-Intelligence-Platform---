import { ERROR_TYPES, GRADE_BANDS, QUESTION_TYPES, type ErrorType, type GradeBand, type QuestionType } from './questions.ts';

/**
 * محرك الجودة اللغوية والتربوية ومنع التكرار لمصفوفة الـ 25 سؤالًا لكل مهارة مصغّرة.
 * (Pure deterministic engine — shared across server routes, batch production, UI, and tests.)
 */

export const TARGET_QUESTIONS_PER_SKILL = 25;

export type BankProductionStageCode =
  | 'stage_1_reading_spelling'
  | 'stage_2_grammar_core'
  | 'stage_3_grammar_adv_morph'
  | 'stage_4_writing_vocab'
  | 'stage_5_listening_rhetoric';

export interface BankProductionStageMeta {
  code: BankProductionStageCode;
  order: number;
  titleAr: string;
  subtitleAr: string;
  subjectCodes: readonly string[];
  /** Optional explicit unitCodes filter if a subject spans multiple stages (like GR) */
  unitCodes?: readonly string[];
}

export const BANK_PRODUCTION_STAGES: readonly BankProductionStageMeta[] = [
  {
    code: 'stage_1_reading_spelling',
    order: 1,
    titleAr: 'المرحلة ١: التأسيس القرائي والإملائي',
    subtitleAr: 'وحدات القراءة والفهم (5) والإملاء والرسم الكتابي (6) للصفوف 1–12',
    subjectCodes: ['RD', 'SP'],
  },
  {
    code: 'stage_2_grammar_core',
    order: 2,
    titleAr: 'المرحلة ٢: النحو التأسيسي والمتوسط',
    subtitleAr: 'الكلمة، الإعراب، المبنيات، المبتدأ، الفاعل، المفعول، كان وإنّ، المجرورات، والمضارع',
    subjectCodes: ['GR'],
    unitCodes: [
      'GR-UNIT-KALIMA',
      'GR-UNIT-IRAB',
      'GR-UNIT-MUBTADA',
      'GR-UNIT-FAIL',
      'GR-UNIT-MAFOOL',
      'GR-UNIT-KANA',
      'GR-UNIT-INNA',
      'GR-UNIT-MAJRUR',
      'GR-UNIT-MUDARI',
      'GR-UNIT-MABNIYAT',
    ],
  },
  {
    code: 'stage_3_grammar_adv_morph',
    order: 3,
    titleAr: 'المرحلة ٣: النحو المتقدم والصرف',
    subtitleAr: 'نائب الفاعل، المفاعيل، النعت والحال، التوابع، التمييز، الأساليب، العدد، الجمل، التقديري + الصرف (4)',
    subjectCodes: ['GR', 'MO'],
    unitCodes: [
      'GR-UNIT-NAIB',
      'GR-UNIT-MAFAEL',
      'GR-UNIT-NAAT-HAL',
      'GR-UNIT-TAWABI',
      'GR-UNIT-TAMYIZ',
      'GR-UNIT-ASALIB',
      'GR-UNIT-ADAD',
      'GR-UNIT-JUMAL',
      'GR-UNIT-TAQDIRI',
      'MO-UNIT-MIZAN',
      'MO-UNIT-SAHIH',
      'MO-UNIT-MUSHTAQ',
      'MO-UNIT-MASADIR',
    ],
  },
  {
    code: 'stage_4_writing_vocab',
    order: 4,
    titleAr: 'المرحلة ٤: الكتابة والتعبير والمفردات',
    subtitleAr: 'وحدات الكتابة والتعبير (5) ووحدات المفردات والدلالة والمعاجم (4)',
    subjectCodes: ['WR', 'VC'],
  },
  {
    code: 'stage_5_listening_rhetoric',
    order: 5,
    titleAr: 'المرحلة ٥: الاستماع والتحدث والبلاغة',
    subtitleAr: 'وحدات الاستماع والإلقاء والمناظرة (4) ووحدات البيان والمعاني والبديع (3)',
    subjectCodes: ['LC', 'RH'],
  },
];

export function resolveProductionStageForUnit(
  subjectCode: string,
  unitCode: string
): BankProductionStageCode {
  for (const stage of BANK_PRODUCTION_STAGES) {
    if (stage.unitCodes && stage.unitCodes.includes(unitCode)) {
      return stage.code;
    }
  }
  for (const stage of BANK_PRODUCTION_STAGES) {
    if (!stage.unitCodes && stage.subjectCodes.includes(subjectCode)) {
      return stage.code;
    }
  }
  return 'stage_3_grammar_adv_morph';
}

/**
 * المصفوفة القياسية لتوزيع الـ 25 سؤالًا على 5 أنماط موضوعية و4 مستويات صعوبة:
 *  - mcq: 10
 *  - true_false: 4
 *  - fill_blank: 4
 *  - error_spotting: 4
 *  - classification (or ordering): 3
 *  المجموع = 25 سؤالًا
 *  مستويات الصعوبة: مستوى 1 (6)، مستوى 2 (8)، مستوى 3 (7)، مستوى 4 (4) = 25
 */
export type MatrixQuestionType =
  | 'mcq'
  | 'true_false'
  | 'fill_blank'
  | 'error_spotting'
  | 'classification';

export const MATRIX_TYPE_TARGETS: Readonly<Record<MatrixQuestionType, number>> = {
  mcq: 10,
  true_false: 4,
  fill_blank: 4,
  error_spotting: 4,
  classification: 3,
};

export const MATRIX_DIFFICULTY_TARGETS: Readonly<Record<1 | 2 | 3 | 4, number>> = {
  1: 6,
  2: 8,
  3: 7,
  4: 4,
};

export interface PlannedQuestionSlot {
  questionType: MatrixQuestionType;
  difficultyLevel: 1 | 2 | 3 | 4;
}

export interface SkillMatrixGapReport {
  targetTotal: number;
  currentApprovedCount: number;
  currentPendingCount: number;
  remainingToTarget: number;
  completionPercent: number;
  byType: Record<MatrixQuestionType, { current: number; target: number; missing: number }>;
  byDifficulty: Record<1 | 2 | 3 | 4, { current: number; target: number; missing: number }>;
  nextBatchSlots: PlannedQuestionSlot[];
}

export function normalizeMatrixType(qType: string): MatrixQuestionType {
  if (qType === 'true_false') return 'true_false';
  if (qType === 'fill_blank') return 'fill_blank';
  if (qType === 'error_spotting') return 'error_spotting';
  if (qType === 'classification' || qType === 'ordering' || qType === 'matching') {
    return 'classification';
  }
  return 'mcq';
}

/**
 * Calculates exact missing slots to bring a skill cleanly to the 25-question matrix
 * and proposes the next batch of slots (up to `batchSize`, default 6) balanced by type & difficulty.
 */
export function computeSkillMatrixGap(
  existingQuestions: readonly {
    questionType: string;
    difficultyLevel: number;
    reviewStatus: string;
    publishStatus: string;
  }[],
  options?: { batchSize?: number; targetTotal?: number }
): SkillMatrixGapReport {
  const targetTotal = options?.targetTotal ?? TARGET_QUESTIONS_PER_SKILL;
  const batchSize = Math.max(1, Math.min(options?.batchSize ?? 6, 12));

  const approvedPublished = existingQuestions.filter(
    (q) => q.reviewStatus === 'approved' && q.publishStatus === 'published'
  );
  const pendingReview = existingQuestions.filter(
    (q) => q.reviewStatus === 'pending_review' || q.reviewStatus === 'needs_revision'
  );
  // Count both approved and pending drafts toward avoiding duplicate slot planning
  const activePool = [...approvedPublished, ...pendingReview];

  const typeCounts: Record<MatrixQuestionType, number> = {
    mcq: 0,
    true_false: 0,
    fill_blank: 0,
    error_spotting: 0,
    classification: 0,
  };
  const diffCounts: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const q of activePool) {
    const t = normalizeMatrixType(q.questionType);
    typeCounts[t] += 1;
    const d = Math.max(1, Math.min(4, Math.round(q.difficultyLevel || 2))) as 1 | 2 | 3 | 4;
    diffCounts[d] += 1;
  }

  const byType = {
    mcq: {
      current: typeCounts.mcq,
      target: MATRIX_TYPE_TARGETS.mcq,
      missing: Math.max(0, MATRIX_TYPE_TARGETS.mcq - typeCounts.mcq),
    },
    true_false: {
      current: typeCounts.true_false,
      target: MATRIX_TYPE_TARGETS.true_false,
      missing: Math.max(0, MATRIX_TYPE_TARGETS.true_false - typeCounts.true_false),
    },
    fill_blank: {
      current: typeCounts.fill_blank,
      target: MATRIX_TYPE_TARGETS.fill_blank,
      missing: Math.max(0, MATRIX_TYPE_TARGETS.fill_blank - typeCounts.fill_blank),
    },
    error_spotting: {
      current: typeCounts.error_spotting,
      target: MATRIX_TYPE_TARGETS.error_spotting,
      missing: Math.max(0, MATRIX_TYPE_TARGETS.error_spotting - typeCounts.error_spotting),
    },
    classification: {
      current: typeCounts.classification,
      target: MATRIX_TYPE_TARGETS.classification,
      missing: Math.max(0, MATRIX_TYPE_TARGETS.classification - typeCounts.classification),
    },
  };

  const byDifficulty = {
    1: {
      current: diffCounts[1],
      target: MATRIX_DIFFICULTY_TARGETS[1],
      missing: Math.max(0, MATRIX_DIFFICULTY_TARGETS[1] - diffCounts[1]),
    },
    2: {
      current: diffCounts[2],
      target: MATRIX_DIFFICULTY_TARGETS[2],
      missing: Math.max(0, MATRIX_DIFFICULTY_TARGETS[2] - diffCounts[2]),
    },
    3: {
      current: diffCounts[3],
      target: MATRIX_DIFFICULTY_TARGETS[3],
      missing: Math.max(0, MATRIX_DIFFICULTY_TARGETS[3] - diffCounts[3]),
    },
    4: {
      current: diffCounts[4],
      target: MATRIX_DIFFICULTY_TARGETS[4],
      missing: Math.max(0, MATRIX_DIFFICULTY_TARGETS[4] - diffCounts[4]),
    },
  };

  const remainingToTarget = Math.max(0, targetTotal - approvedPublished.length);
  const remainingUnplanned = Math.max(0, targetTotal - activePool.length);
  const completionPercent = Math.min(
    100,
    Math.round((approvedPublished.length / Math.max(1, targetTotal)) * 100)
  );

  // Build ordered missing queues for types and difficulties
  const missingTypes: MatrixQuestionType[] = [];
  const typeOrder: MatrixQuestionType[] = [
    'mcq',
    'fill_blank',
    'error_spotting',
    'true_false',
    'classification',
  ];
  const tempTypeMissing = { ...byType };
  let guard = 0;
  while (missingTypes.length < remainingUnplanned && guard < 100) {
    guard += 1;
    let added = false;
    for (const t of typeOrder) {
      if (tempTypeMissing[t].missing > 0 && missingTypes.length < remainingUnplanned) {
        missingTypes.push(t);
        tempTypeMissing[t] = {
          ...tempTypeMissing[t],
          missing: tempTypeMissing[t].missing - 1,
        };
        added = true;
      }
    }
    if (!added) {
      missingTypes.push('mcq');
    }
  }

  const missingDiffs: (1 | 2 | 3 | 4)[] = [];
  const diffOrder: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
  const tempDiffMissing = { ...byDifficulty };
  guard = 0;
  while (missingDiffs.length < missingTypes.length && guard < 100) {
    guard += 1;
    let added = false;
    for (const d of diffOrder) {
      if (tempDiffMissing[d].missing > 0 && missingDiffs.length < missingTypes.length) {
        missingDiffs.push(d);
        tempDiffMissing[d] = {
          ...tempDiffMissing[d],
          missing: tempDiffMissing[d].missing - 1,
        };
        added = true;
      }
    }
    if (!added) {
      missingDiffs.push(2);
    }
  }

  const nextBatchSlots: PlannedQuestionSlot[] = [];
  const take = Math.min(batchSize, missingTypes.length);
  for (let i = 0; i < take; i += 1) {
    nextBatchSlots.push({
      questionType: missingTypes[i],
      difficultyLevel: missingDiffs[i] ?? 2,
    });
  }

  return {
    targetTotal,
    currentApprovedCount: approvedPublished.length,
    currentPendingCount: pendingReview.length,
    remainingToTarget,
    completionPercent,
    byType,
    byDifficulty,
    nextBatchSlots,
  };
}

// -----------------------------------------------------------------------------
// Arabic Text Normalization, Deterministic Fingerprinting & Jaccard Similarity
// -----------------------------------------------------------------------------

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const NON_WORD_REGEX = /[^\u0621-\u063A\u0641-\u064A0-9a-zA-Z\s]/g;

export function normalizeArabicForFingerprint(text: string): string {
  return (text || '')
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(NON_WORD_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Deterministic 64-bit FNV-1a hex fingerprint (isomorphic across Node & Browser)
 */
export function computeArabicQuestionFingerprint(questionText: string): string {
  const normalized = normalizeArabicForFingerprint(questionText);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `aqf_${part1}${part2}`;
}

function buildArabicShingles(text: string): Set<string> {
  const tokens = normalizeArabicForFingerprint(text)
    .split(' ')
    .filter((t) => t.length >= 2);
  const shingles = new Set<string>();
  for (const tok of tokens) {
    shingles.add(tok);
  }
  for (let i = 0; i < tokens.length - 1; i += 1) {
    shingles.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return shingles;
}

export function computeArabicSimilarity(textA: string, textB: string): number {
  const normA = normalizeArabicForFingerprint(textA);
  const normB = normalizeArabicForFingerprint(textB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = buildArabicShingles(normA);
  const setB = buildArabicShingles(normB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(3)) : 0;
}

// -----------------------------------------------------------------------------
// 12-Rule Deterministic Arabic Pedagogical & Linguistic QA Gate
// -----------------------------------------------------------------------------

export interface QaCandidateOption {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType?: string | null;
  feedbackText?: string | null;
}

export interface QaCandidateQuestion {
  questionText: string;
  questionType: QuestionType | string;
  difficultyLevel: number;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect?: string | null;
  expectedErrorType?: string | null;
  hintsJson?: string[] | null;
  gradeBand?: string | null;
  options?: QaCandidateOption[];
}

export interface QaRuleCheckResult {
  ruleId: string;
  labelAr: string;
  status: 'pass' | 'warning' | 'fail';
  detailAr: string;
}

export interface QuestionQaReport {
  passed: boolean;
  score: number; // 0..100
  fingerprintHash: string;
  maxSimilarity: number;
  closestExistingText?: string | null;
  blockingIssues: string[];
  warnings: string[];
  checks: QaRuleCheckResult[];
}

const VALID_ERROR_SET = new Set<string>(ERROR_TYPES);
const VALID_GRADE_BAND_SET = new Set<string>(GRADE_BANDS);
const VALID_QTYPE_SET = new Set<string>(QUESTION_TYPES);

const CONFUSING_DOUBLE_NEGATION_REGEX =
  /(ليس\s+غير|لا\s+يخلو\s+من\s+عدم|ليس\s+بغير|غير\s+صحيح\s+أنه\s+لا)/;
const CODE_OR_FOREIGN_LEAK_REGEX =
  /(```|<script|<\/?div|undefined|null\b|\bTODO\b|\bFIXME\b|[a-zA-Z]{6,})/;

export function runArabicQuestionQaGate(
  candidate: QaCandidateQuestion,
  context: {
    existingQuestionTexts: readonly string[];
    isUnitMasteryExam?: boolean;
    expectedGradeBands?: readonly GradeBand[];
    similarityThreshold?: number;
  }
): QuestionQaReport {
  const threshold = context.similarityThreshold ?? 0.75;
  const checks: QaRuleCheckResult[] = [];
  const blockingIssues: string[] = [];
  const warnings: string[] = [];

  const qText = (candidate.questionText ?? '').trim();
  const explanation = (candidate.explanation ?? '').trim();
  const rationale = (candidate.rationaleCorrect ?? '').trim();
  const fingerprintHash = computeArabicQuestionFingerprint(qText);
  const options = candidate.options ?? [];
  const hints = (candidate.hintsJson ?? []).map((h) => h.trim()).filter(Boolean);

  // Rule 1: Structural completeness (stem, explanation, rationale)
  const arabicCharCount = (qText.match(/[\u0600-\u06FF]/g) ?? []).length;
  const rule1Pass = arabicCharCount >= 12 && explanation.length >= 10;
  checks.push({
    ruleId: 'R01_STRUCTURAL',
    labelAr: 'اكتمال نص السؤال والتفسير العلمي',
    status: rule1Pass ? 'pass' : 'fail',
    detailAr: rule1Pass
      ? 'نص السؤال والتفسير مستوفيان للحد الأدنى اللغوي.'
      : 'نص السؤال أو التفسير العلمي قصير جدًا أو غير مكتمل.',
  });
  if (!rule1Pass) blockingIssues.push('نص السؤال أو التفسير العلمي قصير جدًا.');
  if (!rationale) {
    warnings.push('يُفضّل إضافة تبرير تشجيعي مختصر للإجابة الصحيحة.');
  }

  // Rule 2: Valid question type & difficulty range (1..4)
  const rule2Pass =
    VALID_QTYPE_SET.has(candidate.questionType) &&
    Number.isInteger(candidate.difficultyLevel) &&
    candidate.difficultyLevel >= 1 &&
    candidate.difficultyLevel <= 4;
  checks.push({
    ruleId: 'R02_TYPE_DIFF',
    labelAr: 'سلامة نمط السؤال ومستوى الصعوبة',
    status: rule2Pass ? 'pass' : 'fail',
    detailAr: rule2Pass
      ? `نمط معتمد (${candidate.questionType}) ومستوى صعوبة (${candidate.difficultyLevel}).`
      : 'نمط السؤال أو مستوى الصعوبة خارج النطاق المعتمد (1–4).',
  });
  if (!rule2Pass) blockingIssues.push('نمط السؤال أو مستوى الصعوبة غير صالح.');

  // Rule 3: Answer key & option structure integrity per questionType
  let rule3Pass = true;
  let rule3Detail = 'مفتاح الإجابة وبنية الخيارات متطابقان تمامًا.';
  const ak = candidate.answerKeyJson ?? {};

  if (
    candidate.questionType === 'mcq' ||
    candidate.questionType === 'true_false' ||
    candidate.questionType === 'error_spotting'
  ) {
    const minOpts = candidate.questionType === 'true_false' ? 2 : 3;
    const correctOpts = options.filter((o) => o.isCorrect);
    const keyFromAk = String(ak.correctOptionKey ?? ak.correctSegmentKey ?? '');
    const distinctTexts = new Set(
      options.map((o) => o.optionText.trim().replace(/\u0640/g, '').replace(/\s+/g, ' '))
    );

    if (options.length < minOpts) {
      rule3Pass = false;
      rule3Detail = `عدد الخيارات (${options.length}) أقل من الحد الأدنى المطلوب (${minOpts}).`;
    } else if (correctOpts.length !== 1) {
      rule3Pass = false;
      rule3Detail = `يجب وجود خيار صحيح واحد بالضبط (الموجود: ${correctOpts.length}).`;
    } else if (!keyFromAk || correctOpts[0].optionKey !== keyFromAk) {
      rule3Pass = false;
      rule3Detail = 'عدم تطابق مفتاح الإجابة (answerKeyJson) مع الخيار الصحيح.';
    } else if (distinctTexts.size !== options.length) {
      rule3Pass = false;
      rule3Detail = 'توجد خيارات مكررة متطابقة نصيًا داخل السؤال نفسه.';
    }
  } else if (candidate.questionType === 'fill_blank') {
    const accepted = Array.isArray(ak.acceptedAnswers)
      ? ak.acceptedAnswers.filter((a) => typeof a === 'string' && a.trim().length > 0)
      : [];
    if (accepted.length === 0) {
      rule3Pass = false;
      rule3Detail = 'سؤال إكمال الفراغ يفتقر إلى قائمة الإجابات المقبولة (acceptedAnswers).';
    }
  } else if (candidate.questionType === 'classification') {
    const categories = Array.isArray(ak.categories) ? ak.categories : [];
    const items = Array.isArray(ak.items) ? ak.items : [];
    const correctMap =
      ak.correctCategories && typeof ak.correctCategories === 'object'
        ? (ak.correctCategories as Record<string, string>)
        : null;

    // Support canonical format: categories: [{key, label}], items: [{key, text}], correctCategories: {itemKey: catKey}
    const catKeys = new Set(
      categories
        .map((c) => (typeof c === 'string' ? c : String((c as Record<string, unknown>)?.key ?? '')))
        .filter(Boolean)
    );
    const hasCanonical =
      categories.length >= 2 &&
      items.length >= 2 &&
      correctMap !== null &&
      items.every((it) => {
        if (!it || typeof it !== 'object') return false;
        const rec = it as Record<string, unknown>;
        const itemKey = String(rec.key ?? '');
        const itemText = String(rec.text ?? '').trim();
        return Boolean(itemKey && itemText && catKeys.has(String(correctMap[itemKey] ?? '')));
      });

    // Also allow simplified legacy format: categories: string[], items: [{text, category}]
    const hasLegacy =
      categories.length >= 2 &&
      items.length >= 2 &&
      items.every(
        (it) =>
          it &&
          typeof it === 'object' &&
          typeof (it as Record<string, unknown>).text === 'string' &&
          catKeys.has(String((it as Record<string, unknown>).category ?? ''))
      );

    if (!hasCanonical && !hasLegacy) {
      rule3Pass = false;
      rule3Detail =
        'سؤال التصنيف يتطلب فئتين وعنصرين على الأقل مع ربط كل عنصر بفئته الصحيحة في correctCategories.';
    }
  } else if (candidate.questionType === 'ordering') {
    const correctOrder = Array.isArray(ak.correctOrder) ? ak.correctOrder : [];
    if (correctOrder.length < 3) {
      rule3Pass = false;
      rule3Detail = 'سؤال الترتيب يتطلب 3 عناصر مرتبة على الأقل في correctOrder.';
    }
  }

  checks.push({
    ruleId: 'R03_ANSWER_KEY',
    labelAr: 'تطابق مفتاح الإجابة وبنية النمط',
    status: rule3Pass ? 'pass' : 'fail',
    detailAr: rule3Detail,
  });
  if (!rule3Pass) blockingIssues.push(rule3Detail);

  // Rule 4: Distractor diagnostic completeness (for option-based types)
  let rule4Status: 'pass' | 'warning' | 'fail' = 'pass';
  let rule4Detail = 'جميع المشتّتات تحمل نوع خطأ تشخيصي وتغذية راجعة تفسيرية.';
  if (options.length > 0) {
    const distractors = options.filter((o) => !o.isCorrect);
    const missingErr = distractors.filter(
      (d) => !d.distractorErrorType || !VALID_ERROR_SET.has(d.distractorErrorType)
    );
    const missingFb = distractors.filter((d) => !(d.feedbackText ?? '').trim());
    if (missingErr.length > 0) {
      rule4Status = 'fail';
      rule4Detail = `يوجد (${missingErr.length}) مشتّت دون نوع خطأ تشخيصي معتمد.`;
      blockingIssues.push(rule4Detail);
    } else if (missingFb.length > 0) {
      rule4Status = 'warning';
      rule4Detail = `يوجد (${missingFb.length}) مشتّت بلا تغذية راجعة مخصصة للطالب.`;
      warnings.push(rule4Detail);
    }
  }
  checks.push({
    ruleId: 'R04_DISTRACTORS',
    labelAr: 'تشخيص المشتّتات والتغذية الراجعة',
    status: rule4Status,
    detailAr: rule4Detail,
  });

  // Rule 5: Valid expectedErrorType
  const rule5Pass =
    Boolean(candidate.expectedErrorType) &&
    VALID_ERROR_SET.has(String(candidate.expectedErrorType));
  checks.push({
    ruleId: 'R05_ERROR_TYPE',
    labelAr: 'تصنيف نوع الخطأ المتوقع',
    status: rule5Pass ? 'pass' : 'fail',
    detailAr: rule5Pass
      ? `نوع خطأ معتمد (${candidate.expectedErrorType}).`
      : 'يجب تحديد expectedErrorType ضمن التصنيفات السبعة المعتمدة.',
  });
  if (!rule5Pass) blockingIssues.push('نوع الخطأ المتوقع غير معتمد.');

  // Rule 6: Hint hygiene (no answer leakage; empty hints on mastery exams)
  let rule6Status: 'pass' | 'warning' | 'fail' = 'pass';
  let rule6Detail = 'التلميحات مضبوطة ولا تكشف الإجابة حرفيًا.';
  if (context.isUnitMasteryExam && hints.length > 0) {
    rule6Status = 'fail';
    rule6Detail = 'أسئلة اختبار إتقان الوحدة (المهارة 8) يجب أن تكون بلا تلميحات.';
    blockingIssues.push(rule6Detail);
  } else if (hints.length > 0 && options.length > 0) {
    const correctOpt = options.find((o) => o.isCorrect);
    const normCorrect = correctOpt ? normalizeArabicForFingerprint(correctOpt.optionText) : '';
    if (
      normCorrect.length >= 8 &&
      hints.some((h) => normalizeArabicForFingerprint(h).includes(normCorrect))
    ) {
      rule6Status = 'warning';
      rule6Detail = 'أحد التلميحات يحتوي حرفيًا على نص الإجابة الصحيحة؛ يُنصح بصياغته إرشاديًا.';
      warnings.push(rule6Detail);
    }
  }
  checks.push({
    ruleId: 'R06_HINT_HYGIENE',
    labelAr: 'انضباط التلميحات ومنع كشف الإجابة',
    status: rule6Status,
    detailAr: rule6Detail,
  });

  // Rule 7: Anti-duplication (exact fingerprint + Jaccard similarity against existing bank)
  let maxSimilarity = 0;
  let closestExistingText: string | null = null;
  for (const existing of context.existingQuestionTexts) {
    const existingFp = computeArabicQuestionFingerprint(existing);
    if (existingFp === fingerprintHash) {
      maxSimilarity = 1;
      closestExistingText = existing;
      break;
    }
    const sim = computeArabicSimilarity(qText, existing);
    if (sim > maxSimilarity) {
      maxSimilarity = sim;
      closestExistingText = existing;
    }
  }
  const rule7Pass = maxSimilarity < threshold;
  checks.push({
    ruleId: 'R07_ANTI_DUPLICATION',
    labelAr: 'بصمة السؤال ومنع التكرار الدلالي',
    status: rule7Pass ? (maxSimilarity >= 0.55 ? 'warning' : 'pass') : 'fail',
    detailAr: rule7Pass
      ? `سؤال فريد (أعلى تشابه ${Math.round(maxSimilarity * 100)}%).`
      : `تطابق أو تشابه مرتفع جدًا (${Math.round(maxSimilarity * 100)}%) مع سؤال موجود مسبقًا.`,
  });
  if (!rule7Pass) {
    blockingIssues.push(`تكرار أو تشابه مرتفع (${Math.round(maxSimilarity * 100)}%) مع سؤال قائم.`);
  } else if (maxSimilarity >= 0.55) {
    warnings.push(`تشابه جزئي ملحوظ (${Math.round(maxSimilarity * 100)}%)؛ يُستحسن مراجعة التنوع.`);
  }

  // Rule 8: Option length balance (anti-cueing psychometric rule for MCQ)
  let rule8Status: 'pass' | 'warning' = 'pass';
  let rule8Detail = 'أطوال الخيارات متوازنة ولا تلمّح للإجابة.';
  if (candidate.questionType === 'mcq' && options.length >= 3) {
    const correctOpt = options.find((o) => o.isCorrect);
    const wrongLengths = options.filter((o) => !o.isCorrect).map((o) => o.optionText.trim().length);
    const avgWrong =
      wrongLengths.length > 0
        ? wrongLengths.reduce((a, b) => a + b, 0) / wrongLengths.length
        : 0;
    if (correctOpt && avgWrong > 0 && correctOpt.optionText.trim().length > avgWrong * 2.1 + 12) {
      rule8Status = 'warning';
      rule8Detail = 'الخيار الصحيح أطول بشكل لافت من المشتّتات؛ يُنصح بموازنة أطوال الخيارات.';
      warnings.push(rule8Detail);
    }
  }
  checks.push({
    ruleId: 'R08_OPTION_BALANCE',
    labelAr: 'توازن أطوال الخيارات (منع التلميح الشكلي)',
    status: rule8Status,
    detailAr: rule8Detail,
  });

  // Rule 9: Grade band alignment
  const gb = String(candidate.gradeBand ?? '4-6');
  const rule9Valid = VALID_GRADE_BAND_SET.has(gb);
  const rule9MatchesUnit =
    !context.expectedGradeBands ||
    context.expectedGradeBands.length === 0 ||
    context.expectedGradeBands.includes(gb as GradeBand);
  checks.push({
    ruleId: 'R09_GRADE_BAND',
    labelAr: 'ملاءمة المرحلة الدراسية',
    status: !rule9Valid ? 'fail' : rule9MatchesUnit ? 'pass' : 'warning',
    detailAr: !rule9Valid
      ? 'المرحلة الدراسية (gradeBand) غير صالحة.'
      : rule9MatchesUnit
      ? `المرحلة الدراسية (${gb}) متوافقة مع نطاق الوحدة.`
      : `المرحلة (${gb}) تقع خارج النطاق المعتاد للوحدة.`,
  });
  if (!rule9Valid) blockingIssues.push('المرحلة الدراسية غير صالحة.');
  else if (!rule9MatchesUnit) warnings.push('المرحلة الدراسية تحتاج مطابقة مع صفوف الوحدة.');

  // Rule 10: Clean Arabic script (no leaked code / Latin junk / HTML tags)
  const combinedText = `${qText} ${explanation} ${options.map((o) => o.optionText).join(' ')}`;
  const hasLeak = CODE_OR_FOREIGN_LEAK_REGEX.test(combinedText);
  checks.push({
    ruleId: 'R10_ARABIC_PURITY',
    labelAr: 'نقاء النص العربي وخلوّه من الشوائب البرمجية',
    status: hasLeak ? 'fail' : 'pass',
    detailAr: hasLeak
      ? 'رُصدت شوائب برمجية أو حروف أجنبية مقحمة داخل نص السؤال أو الخيارات.'
      : 'النص عربي نقي وخالٍ من الشوائب التقنية.',
  });
  if (hasLeak) blockingIssues.push('رُصدت شوائب تقنية أو كلمات أجنبية غير مناسبة في النص.');

  // Rule 11: Avoid confusing double negation
  const hasDoubleNeg = CONFUSING_DOUBLE_NEGATION_REGEX.test(qText);
  checks.push({
    ruleId: 'R11_CLARITY_NO_DOUBLE_NEG',
    labelAr: 'وضوح الصياغة وتجنب النفي المزدوج',
    status: hasDoubleNeg ? 'warning' : 'pass',
    detailAr: hasDoubleNeg
      ? 'يحتوي السؤال على تركيب نفي مزدوج قد يربك الطالب؛ يُنصح بإعادة صياغته.'
      : 'الصياغة مباشرة وواضحة بلا نفي مزدوج مربك.',
  });
  if (hasDoubleNeg) warnings.push('يُنصح بتبسيط صياغة النفي المزدوج في نص السؤال.');

  // Rule 12: Non-trivial explanation (not just copying the stem verbatim)
  const expSim = computeArabicSimilarity(qText, explanation);
  const rule12Status: 'pass' | 'warning' = expSim > 0.85 ? 'warning' : 'pass';
  checks.push({
    ruleId: 'R12_EXPLANATION_DEPTH',
    labelAr: 'قيمة التفسير التربوي بعد الإجابة',
    status: rule12Status,
    detailAr:
      rule12Status === 'pass'
        ? 'التفسير يضيف تعليلًا علميًا واضحًا غير مكرر لنص السؤال.'
        : 'التفسير يكرر نص السؤال شبه حرفيًا دون تعليل القاعدة.',
  });
  if (rule12Status === 'warning') warnings.push('التفسير قريب جدًا من نص السؤال؛ يُفضّل تعميق التعليل.');

  const passed = blockingIssues.length === 0;
  const score = Math.max(
    0,
    Math.min(100, 100 - blockingIssues.length * 25 - warnings.length * 6)
  );

  return {
    passed,
    score,
    fingerprintHash,
    maxSimilarity,
    closestExistingText,
    blockingIssues,
    warnings,
    checks,
  };
}

/**
 * Pure cross-session non-repeating adaptive question selector.
 * Priority tiers:
 *  1) Questions NOT answered in current session AND NEVER seen in prior sessions
 *     (closest to targetDifficulty, prioritizing uncovered micro-skills on mixed exams)
 *  2) If all 25 questions have been cycled across past sessions:
 *     prioritize questions the student previously missed, then least-recently-seen,
 *     still excluding questions already asked in the current session.
 */
export interface AdaptivePoolCandidate {
  id: number;
  skillId: number;
  difficultyLevel: number;
}

export interface StudentQuestionHistoryEntry {
  questionId: number;
  seenCount: number;
  lastSeenAtMs: number;
  lastWasCorrect: boolean;
}

export function pickNonRepeatingAdaptiveQuestion<T extends AdaptivePoolCandidate>(params: {
  pool: readonly T[];
  excludeInCurrentSessionIds: readonly number[];
  historyByQuestionId: ReadonlyMap<number, StudentQuestionHistoryEntry>;
  targetDifficulty: number;
  isMultiSkillExam?: boolean;
  coveredSkillIds?: readonly number[];
}): T | null {
  const excludeSet = new Set(params.excludeInCurrentSessionIds);
  const available = params.pool.filter((q) => !excludeSet.has(q.id));
  if (available.length === 0) return null;

  const coveredSet = new Set(params.coveredSkillIds ?? []);
  const neverSeen = available.filter((q) => !params.historyByQuestionId.has(q.id));

  if (neverSeen.length > 0) {
    const sorted = [...neverSeen].sort((a, b) => {
      if (params.isMultiSkillExam) {
        const aCov = coveredSet.has(a.skillId) ? 1 : 0;
        const bCov = coveredSet.has(b.skillId) ? 1 : 0;
        if (aCov !== bCov) return aCov - bCov;
      }
      const diffA = Math.abs(a.difficultyLevel - params.targetDifficulty);
      const diffB = Math.abs(b.difficultyLevel - params.targetDifficulty);
      if (diffA !== diffB) return diffA - diffB;
      return a.id - b.id;
    });
    return sorted[0];
  }

  // All questions in bank have been seen previously — recycle smartly:
  // previously missed first, then fewest times seen, then oldest seen, then closest difficulty
  const recycled = [...available].sort((a, b) => {
    if (params.isMultiSkillExam) {
      const aCov = coveredSet.has(a.skillId) ? 1 : 0;
      const bCov = coveredSet.has(b.skillId) ? 1 : 0;
      if (aCov !== bCov) return aCov - bCov;
    }
    const histA = params.historyByQuestionId.get(a.id);
    const histB = params.historyByQuestionId.get(b.id);

    const missedA = histA && !histA.lastWasCorrect ? 0 : 1;
    const missedB = histB && !histB.lastWasCorrect ? 0 : 1;
    if (missedA !== missedB) return missedA - missedB;

    const countA = histA?.seenCount ?? 0;
    const countB = histB?.seenCount ?? 0;
    if (countA !== countB) return countA - countB;

    const timeA = histA?.lastSeenAtMs ?? 0;
    const timeB = histB?.lastSeenAtMs ?? 0;
    if (timeA !== timeB) return timeA - timeB;

    const diffA = Math.abs(a.difficultyLevel - params.targetDifficulty);
    const diffB = Math.abs(b.difficultyLevel - params.targetDifficulty);
    if (diffA !== diffB) return diffA - diffB;

    return a.id - b.id;
  });

  return recycled[0];
}
