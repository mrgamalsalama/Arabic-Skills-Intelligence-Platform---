// ============================================================================
// Masar Adaptive Growth Assessment (140-260 Longitudinal Arabic Scale)
// Shared Types, Calibration Engine, Grade Norms & Proctoring Contracts
// ============================================================================

export type MasarTestMode = 'comprehensive' | 'reading' | 'grammar_spelling';
export type MasarTerm = 'fall' | 'winter' | 'spring';
export type MasarWindowStatus = 'active' | 'scheduled' | 'closed';
export type MasarSessionStatus = 'open' | 'paused' | 'closed';
export type MasarAttemptStatus =
  | 'preflight'
  | 'in_progress'
  | 'suspended'
  | 'completed'
  | 'terminated';

export type MasarDomainCode = 'reading' | 'vocabulary' | 'structures' | 'writing_comm';

export type MasarIntegrityEventType =
  | 'tab_switch'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'camera_lost'
  | 'camera_covered'
  | 'screenshot_shortcut'
  | 'copy_paste_attempt'
  | 'devtools_attempt'
  | 'rapid_guessing_alert'
  | 'auto_suspended'
  | 'teacher_resumed'
  | 'teacher_terminated'
  | 'retest_requested'
  | 'attempt_invalidated';

export type MasarInvalidationCategory =
  | 'rapid_guessing'
  | 'technical_outage'
  | 'camera_issue'
  | 'integrity_breach'
  | 'admin_override';

export const MASAR_INVALIDATION_CATEGORY_LABELS: Record<
  MasarInvalidationCategory,
  { labelAr: string; defaultReasonAr: string }
> = {
  rapid_guessing: {
    labelAr: 'تخمين عشوائي سريع مؤكد',
    defaultReasonAr: 'أُلغيت المحاولة لثبوت الاندفاع العشوائي السريع في الإجابات بما يؤثر في صدق القياس.',
  },
  technical_outage: {
    labelAr: 'انقطاع اتصال أو عطل تقني',
    defaultReasonAr: 'أُلغيت المحاولة بسبب عطل تقني أو انقطاع شبكة غير مقصود أثناء الجلسة وتُتاح الإعادة.',
  },
  camera_issue: {
    labelAr: 'خلل كاميرا أو بيئة غير مناسبة',
    defaultReasonAr: 'أُلغيت المحاولة بسبب تعذّر التحقق المستقر عبر الكاميرا خلال الاختبار.',
  },
  integrity_breach: {
    labelAr: 'مخالفة نزاهة تستدعي الإعادة بإشراف',
    defaultReasonAr: 'أُلغيت المحاولة لتجاوز ضوابط النزاهة وتُعاد تحت إشراف مباشر من المعلم.',
  },
  admin_override: {
    labelAr: 'قرار إداري / إشرافي معتمد',
    defaultReasonAr: 'أُلغيت المحاولة بقرار موثّق من إدارة المدرسة أو المشرف الأكاديمي لإتاحة إعادة القياس.',
  },
};

export const MASAR_SCALE_MIN = 140;
export const MASAR_SCALE_MAX = 260;
export const MASAR_RAPID_GUESS_THRESHOLD_MS = 3800; // < 3.8s triggers rapid-guessing detection

export const MASAR_TERM_LABELS: Record<MasarTerm, string> = {
  fall: 'الخريف (بداية العام)',
  winter: 'الشتاء (منتصف العام)',
  spring: 'الربيع (نهاية العام)',
};

export const MASAR_TEST_MODE_META: Record<
  MasarTestMode,
  {
    code: MasarTestMode;
    labelAr: string;
    shortAr: string;
    descriptionAr: string;
    domains: MasarDomainCode[];
    recommendedQuestionCount: number;
  }
> = {
  comprehensive: {
    code: 'comprehensive',
    labelAr: 'الاختبار الشامل للغة العربية (4 مجالات)',
    shortAr: 'شامل (4 مجالات)',
    descriptionAr:
      'يقيس النمو المتوازن في القراءة والفهم، والثروة اللغوية، والتراكيب والأساليب، والكتابة والإملاء والتواصل.',
    domains: ['reading', 'vocabulary', 'structures', 'writing_comm'],
    recommendedQuestionCount: 36,
  },
  reading: {
    code: 'reading',
    labelAr: 'اختبار مسار التخصصي — القراءة والمفردات',
    shortAr: 'القراءة والمفردات',
    descriptionAr:
      'قياس تكيفي معمّق لمهارات الفهم القرائي والتحليل النصي والثروة اللغوية والدلالة.',
    domains: ['reading', 'vocabulary'],
    recommendedQuestionCount: 28,
  },
  grammar_spelling: {
    code: 'grammar_spelling',
    labelAr: 'اختبار مسار التخصصي — التراكيب والإملاء',
    shortAr: 'التراكيب والإملاء',
    descriptionAr:
      'قياس تكيفي معمّق لمهارات النحو والصرف والبلاغة وقواعد الرسم الإملائي والكتابة.',
    domains: ['structures', 'writing_comm'],
    recommendedQuestionCount: 28,
  },
};

export const MASAR_DOMAIN_META: Record<
  MasarDomainCode,
  {
    code: MasarDomainCode;
    labelAr: string;
    subjectCodes: string[];
  }
> = {
  reading: {
    code: 'reading',
    labelAr: 'القراءة والفهم والاستيعاب',
    subjectCodes: ['RD'],
  },
  vocabulary: {
    code: 'vocabulary',
    labelAr: 'الثروة اللغوية والدلالة',
    subjectCodes: ['VC'],
  },
  structures: {
    code: 'structures',
    labelAr: 'التراكيب والأساليب اللغوية',
    subjectCodes: ['GR', 'MO', 'RH'],
  },
  writing_comm: {
    code: 'writing_comm',
    labelAr: 'الكتابة والإملاء والتواصل',
    subjectCodes: ['SP', 'WR', 'LC'],
  },
};

export const MASAR_OBJECTIVE_TYPES = [
  'mcq',
  'true_false',
  'fill_blank',
  'error_spotting',
  'classification',
] as const;

export const MASAR_INTEGRITY_EVENT_LABELS: Record<
  MasarIntegrityEventType,
  { labelAr: string; severity: 'info' | 'warning' | 'critical'; countsAsViolation: boolean }
> = {
  tab_switch: {
    labelAr: 'تبديل التبويب أو الانتقال لتطبيق آخر',
    severity: 'critical',
    countsAsViolation: true,
  },
  window_blur: {
    labelAr: 'فقدان التركيز عن نافذة الاختبار',
    severity: 'warning',
    countsAsViolation: true,
  },
  fullscreen_exit: {
    labelAr: 'الخروج من وضع ملء الشاشة الإلزامي',
    severity: 'critical',
    countsAsViolation: true,
  },
  camera_lost: {
    labelAr: 'انقطاع أو إيقاف بث الكاميرا أثناء الاختبار',
    severity: 'critical',
    countsAsViolation: true,
  },
  camera_covered: {
    labelAr: 'تغطية عدسة الكاميرا أو إعتام الصورة بالكامل',
    severity: 'warning',
    countsAsViolation: true,
  },
  screenshot_shortcut: {
    labelAr: 'محاولة استخدام اختصار تصوير الشاشة أو الطباعة',
    severity: 'critical',
    countsAsViolation: true,
  },
  copy_paste_attempt: {
    labelAr: 'محاولة نسخ أو لصق أو فتح القائمة المختصرة',
    severity: 'warning',
    countsAsViolation: true,
  },
  devtools_attempt: {
    labelAr: 'محاولة فتح أدوات المطور أو فحص الصفحة',
    severity: 'critical',
    countsAsViolation: true,
  },
  rapid_guessing_alert: {
    labelAr: 'رصد نمط اندفاع عشوائي سريع في الإجابات',
    severity: 'warning',
    countsAsViolation: false,
  },
  auto_suspended: {
    labelAr: 'تعليق تلقائي للجلسة لتجاوز حد الإنذارات',
    severity: 'critical',
    countsAsViolation: false,
  },
  teacher_resumed: {
    labelAr: 'فك التعليق والسماح بالاستئناف بواسطة المعلم',
    severity: 'info',
    countsAsViolation: false,
  },
  teacher_terminated: {
    labelAr: 'إنهاء المحاولة وإغلاقها بواسطة المعلم',
    severity: 'critical',
    countsAsViolation: false,
  },
  retest_requested: {
    labelAr: 'طلب مراجعة لإعادة الاختبار مرفوع للإدارة',
    severity: 'warning',
    countsAsViolation: false,
  },
  attempt_invalidated: {
    labelAr: 'إلغاء صلاحية المحاولة وإتاحة إعادة الاختبار بقرار إداري',
    severity: 'critical',
    countsAsViolation: false,
  },
};

// Longitudinal Grade Norms (Grades 1..12) on the 140..260 Masar scale
// Modeled cleanly after NWEA MAP vertical scale progression
export const MASAR_GRADE_NORMS: Record<
  number,
  { fallMean: number; winterMean: number; springMean: number; expectedAnnualGrowth: number; sd: number }
> = {
  1: { fallMean: 152, winterMean: 158, springMean: 164, expectedAnnualGrowth: 12, sd: 12 },
  2: { fallMean: 164, winterMean: 170, springMean: 176, expectedAnnualGrowth: 12, sd: 13 },
  3: { fallMean: 175, winterMean: 180, springMean: 185, expectedAnnualGrowth: 10, sd: 13 },
  4: { fallMean: 185, winterMean: 189, springMean: 194, expectedAnnualGrowth: 9, sd: 14 },
  5: { fallMean: 194, winterMean: 198, springMean: 202, expectedAnnualGrowth: 8, sd: 14 },
  6: { fallMean: 202, winterMean: 205, springMean: 209, expectedAnnualGrowth: 7, sd: 14 },
  7: { fallMean: 209, winterMean: 212, springMean: 215, expectedAnnualGrowth: 6, sd: 15 },
  8: { fallMean: 215, winterMean: 218, springMean: 221, expectedAnnualGrowth: 6, sd: 15 },
  9: { fallMean: 221, winterMean: 223, springMean: 226, expectedAnnualGrowth: 5, sd: 15 },
  10: { fallMean: 226, winterMean: 228, springMean: 231, expectedAnnualGrowth: 5, sd: 15 },
  11: { fallMean: 231, winterMean: 233, springMean: 235, expectedAnnualGrowth: 4, sd: 15 },
  12: { fallMean: 235, winterMean: 237, springMean: 240, expectedAnnualGrowth: 4, sd: 15 },
};

export const MASAR_NORMS_DISCLAIMER_AR =
  'المعايير الصفّية ومعدلات النمو المتوقعة في مقياس «مسار» (١٤٠–٢٦٠) هي معايير تأسيسية أولية قابلة للمعايرة الميدانية المستمرة مع تراكم بيانات التطبيق الفعلي.';

export function getGradeNorm(gradeLevel: number, term: MasarTerm = 'fall') {
  const clamped = Math.max(1, Math.min(12, Math.round(gradeLevel || 4)));
  const norm = MASAR_GRADE_NORMS[clamped];
  const mean =
    term === 'spring' ? norm.springMean : term === 'winter' ? norm.winterMean : norm.fallMean;
  return { ...norm, gradeLevel: clamped, termMean: mean };
}

export function mapSubjectToMasarDomain(subjectCode: string): MasarDomainCode {
  const upper = subjectCode.toUpperCase();
  if (upper === 'RD') return 'reading';
  if (upper === 'VC') return 'vocabulary';
  if (upper === 'GR' || upper === 'MO' || upper === 'RH') return 'structures';
  return 'writing_comm';
}

export const MASAR_GRADE_LABELS_AR: Record<number, string> = {
  1: 'الأول الابتدائي',
  2: 'الثاني الابتدائي',
  3: 'الثالث الابتدائي',
  4: 'الرابع الابتدائي',
  5: 'الخامس الابتدائي',
  6: 'السادس الابتدائي',
  7: 'الأول المتوسط (السابع)',
  8: 'الثاني المتوسط (الثامن)',
  9: 'الثالث المتوسط (التاسع)',
  10: 'الأول الثانوي (العاشر)',
  11: 'الثاني الثانوي (الحادي عشر)',
  12: 'الثالث الثانوي (الثاني عشر)',
};

export function formatMasarGradeAr(gradeLevel: number): string {
  const g = Math.max(1, Math.min(12, Math.round(gradeLevel || 4)));
  return `الصف ${MASAR_GRADE_LABELS_AR[g] ?? g}`;
}

export interface MasarGradeEnvelope {
  gradeLevel: number;
  /** Primary developmental bands that strictly match the student's age stage */
  primaryGradeBands: string[];
  /** Absolute maximum set of grade bands allowed even under adaptive stretch */
  hardAllowedGradeBands: string[];
  /** Preferred max skill.min_grade for Tier 1 (strict age match) */
  strictMaxSkillMinGrade: number;
  /** Hard ceiling on skill.min_grade (never exceeded) */
  hardMaxSkillMinGrade: number;
  /** Preferred min skill.max_grade so questions remain relevant to student's stage */
  minSkillMaxGrade: number;
  /** Soft upper preference for skill.max_grade (penalizes wide secondary-reaching skills for elementary students) */
  preferredMaxSkillMaxGrade: number;
  /** Subject codes excluded for this age stage (e.g. Rhetoric RH for elementary) */
  excludedSubjectCodes: string[];
  /** Soft prompt character length target for age-appropriate readability */
  preferredMaxPromptChars: number;
  /** Whether student is genuinely excelling well above grade spring norm to unlock +1 grade stretch */
  allowUpwardStretch: boolean;
}

/**
 * Developmental Age-Appropriateness Guardrail (MAP-style Content Envelope):
 * Guarantees that adaptive difficulty adjustments NEVER jump into developmentally
 * inappropriate age stages (e.g., Grade 4 never receives Middle/High School items).
 */
export function getMasarGradeEnvelope(
  gradeLevel: number,
  currentTheta: number
): MasarGradeEnvelope {
  const g = Math.max(1, Math.min(12, Math.round(gradeLevel || 4)));
  const norm = MASAR_GRADE_NORMS[g];
  // Only allow +1 grade skill stretch when student's estimated ability clearly exceeds spring norm + 10
  const allowUpwardStretch = currentTheta >= norm.springMean + 10;

  if (g <= 2) {
    return {
      gradeLevel: g,
      primaryGradeBands: ['1-3'],
      hardAllowedGradeBands: ['1-3'],
      strictMaxSkillMinGrade: g,
      hardMaxSkillMinGrade: g + 1,
      minSkillMaxGrade: g,
      preferredMaxSkillMaxGrade: 5,
      excludedSubjectCodes: ['RH', 'MO'],
      preferredMaxPromptChars: 210,
      allowUpwardStretch: false,
    };
  }

  if (g === 3) {
    return {
      gradeLevel: 3,
      primaryGradeBands: ['1-3'],
      hardAllowedGradeBands: allowUpwardStretch ? ['1-3', '4-6'] : ['1-3'],
      strictMaxSkillMinGrade: 3,
      hardMaxSkillMinGrade: allowUpwardStretch ? 4 : 3,
      minSkillMaxGrade: 3,
      preferredMaxSkillMaxGrade: 6,
      excludedSubjectCodes: ['RH', 'MO'],
      preferredMaxPromptChars: 250,
      allowUpwardStretch,
    };
  }

  if (g === 4) {
    // Grade 4 is the entry year of the 4-6 band: include 1-3 for warm-up/lower floor
    // and 4-6 strictly capped at minGrade <= 4 (NEVER 7-9 or 10-12!)
    return {
      gradeLevel: 4,
      primaryGradeBands: currentTheta <= 186 ? ['1-3', '4-6'] : ['4-6', '1-3'],
      hardAllowedGradeBands: ['1-3', '4-6'],
      strictMaxSkillMinGrade: 4,
      hardMaxSkillMinGrade: allowUpwardStretch ? 5 : 4,
      minSkillMaxGrade: 3,
      preferredMaxSkillMaxGrade: 7,
      excludedSubjectCodes: ['RH', 'MO'],
      preferredMaxPromptChars: 290,
      allowUpwardStretch,
    };
  }

  if (g === 5) {
    return {
      gradeLevel: 5,
      primaryGradeBands: ['4-6'],
      hardAllowedGradeBands: ['1-3', '4-6'],
      strictMaxSkillMinGrade: 5,
      hardMaxSkillMinGrade: allowUpwardStretch ? 6 : 5,
      minSkillMaxGrade: 4,
      preferredMaxSkillMaxGrade: 8,
      excludedSubjectCodes: ['RH'],
      preferredMaxPromptChars: 340,
      allowUpwardStretch,
    };
  }

  if (g === 6) {
    return {
      gradeLevel: 6,
      primaryGradeBands: ['4-6'],
      hardAllowedGradeBands: allowUpwardStretch ? ['4-6', '7-9'] : ['1-3', '4-6'],
      strictMaxSkillMinGrade: 6,
      hardMaxSkillMinGrade: allowUpwardStretch ? 7 : 6,
      minSkillMaxGrade: 5,
      preferredMaxSkillMaxGrade: 9,
      excludedSubjectCodes: allowUpwardStretch ? [] : ['RH'],
      preferredMaxPromptChars: 390,
      allowUpwardStretch,
    };
  }

  if (g <= 8) {
    return {
      gradeLevel: g,
      primaryGradeBands: ['7-9'],
      hardAllowedGradeBands: ['4-6', '7-9'],
      strictMaxSkillMinGrade: g,
      hardMaxSkillMinGrade: allowUpwardStretch ? g + 1 : g,
      minSkillMaxGrade: g,
      preferredMaxSkillMaxGrade: 11,
      excludedSubjectCodes: [],
      preferredMaxPromptChars: 520,
      allowUpwardStretch,
    };
  }

  if (g === 9) {
    return {
      gradeLevel: 9,
      primaryGradeBands: ['7-9'],
      hardAllowedGradeBands: allowUpwardStretch ? ['4-6', '7-9', '10-12'] : ['4-6', '7-9'],
      strictMaxSkillMinGrade: 9,
      hardMaxSkillMinGrade: allowUpwardStretch ? 10 : 9,
      minSkillMaxGrade: 8,
      preferredMaxSkillMaxGrade: 12,
      excludedSubjectCodes: [],
      preferredMaxPromptChars: 600,
      allowUpwardStretch,
    };
  }

  // Grades 10-12 (High School)
  return {
    gradeLevel: g,
    primaryGradeBands: ['10-12'],
    hardAllowedGradeBands: ['7-9', '10-12'],
    strictMaxSkillMinGrade: g,
    hardMaxSkillMinGrade: 12,
    minSkillMaxGrade: Math.max(8, g - 2),
    preferredMaxSkillMaxGrade: 12,
    excludedSubjectCodes: [],
    preferredMaxPromptChars: 900,
    allowUpwardStretch,
  };
}

/**
 * Deterministic initial IRT item difficulty calibration on the 140..260 Masar scale
 * computed from (gradeBand x skillMinGrade/skillMaxGrade x difficultyLevel 1..4 x questionType).
 */
export function calibrateQuestionMasarScale(params: {
  gradeBand: string;
  difficultyLevel: number;
  questionType: string;
  skillMinGrade?: number | null;
  skillMaxGrade?: number | null;
}): number {
  const bandBase: Record<string, number> = {
    '1-3': 164,
    '4-6': 192,
    '7-9': 216,
    '10-12': 236,
  };
  const bandMidGrade: Record<string, number> = {
    '1-3': 2,
    '4-6': 5,
    '7-9': 8,
    '10-12': 11,
  };
  const base = bandBase[params.gradeBand] ?? 192;
  const diff = Math.max(1, Math.min(5, Math.round(params.difficultyLevel || 2)));
  // Level 1: -10, Level 2: -2, Level 3: +6, Level 4: +14, Level 5: +18
  const diffOffset = (diff - 2) * 8 - 2;
  const typeOffsetMap: Record<string, number> = {
    true_false: -4,
    mcq: 0,
    classification: 2,
    fill_blank: 4,
    error_spotting: 5,
  };
  const typeOffset = typeOffsetMap[params.questionType] ?? 0;

  // Fine-tune within the 3-grade band using the skill's actual developmental span
  let skillGradeOffset = 0;
  if (
    typeof params.skillMinGrade === 'number' &&
    typeof params.skillMaxGrade === 'number'
  ) {
    const mid = bandMidGrade[params.gradeBand] ?? 5;
    const clampedSkillCenter = Math.max(
      1,
      Math.min(12, params.skillMinGrade * 0.6 + params.skillMaxGrade * 0.4)
    );
    // Each grade step inside a band shifts heuristic scale by ~3 points (clamped -9..+9)
    skillGradeOffset = Math.max(-9, Math.min(9, Math.round((clampedSkillCenter - mid) * 3)));
  }

  return Math.max(
    MASAR_SCALE_MIN,
    Math.min(MASAR_SCALE_MAX, Math.round(base + diffOffset + typeOffset + skillGradeOffset))
  );
}

/**
 * Composite pedagogical fit distance (lower is better) for selecting the optimal
 * age-appropriate CAT item for a student at `gradeLevel` and `targetTheta`.
 */
export function scoreMasarCandidateFit(params: {
  calibratedScale: number;
  targetTheta: number;
  studentGrade: number;
  itemOrder: number;
  gradeBand: string;
  difficultyLevel: number;
  questionType: string;
  skillMinGrade: number;
  skillMaxGrade: number;
  promptLength: number;
  envelope: MasarGradeEnvelope;
  isFlaggedLowDisc: boolean;
}): number {
  let penalty = Math.abs(params.calibratedScale - params.targetTheta);

  // 1. Strong preference for primary developmental grade band
  if (!params.envelope.primaryGradeBands.includes(params.gradeBand)) {
    penalty += 14;
  }

  // 2. Penalize skills introduced above the student's grade
  if (params.skillMinGrade > params.studentGrade) {
    penalty += (params.skillMinGrade - params.studentGrade) * 18;
  }

  // 3. For elementary students (Grades 1..6), strongly prefer skills whose curriculum span
  // is centered near the student's age rather than broad secondary-reaching skills (e.g. 4..10)
  if (params.studentGrade <= 6) {
    if (params.skillMaxGrade > params.envelope.preferredMaxSkillMaxGrade) {
      penalty += (params.skillMaxGrade - params.envelope.preferredMaxSkillMaxGrade) * 4;
    }
    const skillMid = (params.skillMinGrade + params.skillMaxGrade) / 2;
    const midOvershoot = Math.max(0, skillMid - (params.studentGrade + 1));
    penalty += midOvershoot * 3.5;

    // Gentle readability preference for concise, child-friendly Arabic stems
    if (params.promptLength > params.envelope.preferredMaxPromptChars) {
      const extraChars = params.promptLength - params.envelope.preferredMaxPromptChars;
      penalty += Math.min(18, Math.round(extraChars / 22));
    }

    // For Grades 1..4, avoid hardest difficulty level 3-4 unless student already proved high ability
    const norm = MASAR_GRADE_NORMS[params.studentGrade];
    if (params.studentGrade <= 4 && params.difficultyLevel >= 3 && params.targetTheta < norm.springMean + 6) {
      penalty += (params.difficultyLevel - 2) * 10;
    }
  }

  // 4. Warm-up anchoring on first 3 items: prefer crisp MCQ / True-False at difficulty 1-2
  if (params.itemOrder <= 3) {
    if (params.difficultyLevel >= 3) penalty += 12;
    if (params.questionType === 'classification' || params.questionType === 'error_spotting') {
      penalty += 6;
    }
  }

  // 5. Deprioritize items flagged empirically for low discrimination
  if (params.isFlaggedLowDisc) {
    penalty += 25;
  }

  return Number(penalty.toFixed(2));
}

/**
 * Logistic 1PL (Rasch) probability of a correct response on the 140..260 scale.
 * Scale factor 14 maps 1 logit ~= 14 Masar points.
 */
export function masarRaschProbability(thetaScale: number, itemScale: number): number {
  const logit = (thetaScale - itemScale) / 14;
  return 1 / (1 + Math.exp(-logit));
}

/**
 * Updates student Masar scale score (140..260) & SEM (in tenths) after an answered item.
 * Uses adaptive Bayesian-damped Fisher-information update (stable on early items, converges cleanly).
 */
export function updateMasarAbilityEstimate(params: {
  currentScale: number;
  itemScale: number;
  isCorrect: boolean;
  answeredCountAfter: number;
  isRapidGuess: boolean;
}): { nextScale: number; nextSemTenths: number } {
  const p = masarRaschProbability(params.currentScale, params.itemScale);
  const residual = (params.isCorrect ? 1 : 0) - p;
  // Adaptive step size: larger on first 8 items to bracket student level fast, finer later for precision
  const baseStep =
    params.answeredCountAfter <= 6
      ? 14
      : params.answeredCountAfter <= 15
        ? 9.5
        : params.answeredCountAfter <= 25
          ? 6.5
          : 4.5;
  // Dampen downward swings slightly if marked as rapid guess? No—standard MAP still scores rapid guesses
  // as answered items while flagging the effort metric transparently.
  const delta = residual * baseStep;
  const nextScale = Math.max(
    MASAR_SCALE_MIN,
    Math.min(MASAR_SCALE_MAX, Math.round(params.currentScale + delta))
  );

  // Fisher info approximation -> SEM shrinks smoothly from ~14.0 down to ~2.8
  const approxSem = Math.max(2.6, Math.min(14.0, 16.5 / Math.sqrt(params.answeredCountAfter + 1.2)));
  const nextSemTenths = Math.round(approxSem * 10);

  return { nextScale, nextSemTenths };
}

/**
 * Normal CDF approximation for grade-level Percentile Rank (1..99).
 */
export function computeMasarPercentile(score: number, gradeLevel: number, term: MasarTerm = 'fall'): number {
  const norm = getGradeNorm(gradeLevel, term);
  const z = (score - norm.termMean) / Math.max(6, norm.sd);
  // Abramowitz & Stegun erf approximation
  const sign = z < 0 ? -1 : 1;
  const absX = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-absX * absX);
  const cdf = 0.5 * (1 + sign * y);
  return Math.max(1, Math.min(99, Math.round(cdf * 100)));
}

export function classifyMasarAchievementBand(percentile: number): {
  code: 'high' | 'above_avg' | 'average' | 'low_avg' | 'low';
  labelAr: string;
} {
  if (percentile >= 81) return { code: 'high', labelAr: 'متفوّق (الشريحة العليا)' };
  if (percentile >= 61) return { code: 'above_avg', labelAr: 'فوق المتوسط' };
  if (percentile >= 41) return { code: 'average', labelAr: 'ضمن المتوسط المعياري' };
  if (percentile >= 21) return { code: 'low_avg', labelAr: 'دون المتوسط — يحتاج تعزيزًا' };
  return { code: 'low', labelAr: 'تأسيسي — أولوية تدخل عاجل' };
}

// ============================================================================
// DTO Contracts (Shared between Express API & React UI)
// ============================================================================

export interface MasarOrgConfigDto {
  organizationId: number;
  organizationName: string;
  schoolCode: string;
  platformEnabled: boolean;
  schoolEnabled: boolean;
  effectiveEnabled: boolean;
  defaultQuestionCount: number;
  defaultTestMode: MasarTestMode;
  violationWarningLimit: number;
  requireCamera: boolean;
  snapshotIntervalSec: number;
  requireFullscreen: boolean;
  snapshotRetentionDays: number;
  lastSnapshotPurgeAt: string | null;
  platformUpdatedAt: string | null;
  schoolUpdatedAt: string | null;
}

export interface MasarSnapshotRetentionSummaryDto {
  organizationId: number;
  retentionDays: number;
  totalSnapshots: number;
  expiredSnapshots: number;
  lastPurgedAt: string | null;
}

export type MasarLiveRadarEventType =
  | 'connected'
  | 'student_joined'
  | 'preflight_completed'
  | 'answer_submitted'
  | 'integrity_event'
  | 'proctor_decision'
  | 'session_status_changed'
  | 'retest_updated';

export interface MasarLiveRadarEventDto {
  sessionId: number;
  organizationId: number;
  type: MasarLiveRadarEventType;
  attemptId: number | null;
  studentUserId: number | null;
  timestamp: string;
}

export interface MasarSuperAdminOrgRowDto extends MasarOrgConfigDto {
  orgStatus: string;
  city: string | null;
  activeWindowsCount: number;
  sessionsCount: number;
  completedAttemptsCount: number;
}

export interface MasarWindowDto {
  id: number;
  organizationId: number;
  academicYear: string;
  term: MasarTerm;
  termLabelAr: string;
  titleAr: string;
  status: MasarWindowStatus;
  startsAt: string | null;
  endsAt: string | null;
  sessionsCount: number;
  completedAttemptsCount: number;
}

export interface MasarProctorSessionDto {
  id: number;
  organizationId: number;
  windowId: number;
  windowTitleAr: string;
  windowTerm: MasarTerm;
  academicYear: string;
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  teacherUserId: number;
  teacherName: string;
  titleAr: string;
  testMode: MasarTestMode;
  testModeLabelAr: string;
  targetQuestionCount: number;
  passcodeDisplay?: string; // Stripped for students!
  status: MasarSessionStatus;
  requireCamera: boolean;
  requireFullscreen: boolean;
  violationWarningLimit: number;
  snapshotIntervalSec: number;
  openedAt: string;
  closedAt: string | null;
  enrolledCount: number;
  activeCount: number;
  suspendedCount: number;
  completedCount: number;
}

export interface MasarSnapshotDto {
  id: number;
  triggerType: 'entry' | 'periodic' | 'violation';
  imageDataUrl: string;
  brightnessScore: number;
  isDarkFrame: boolean;
  capturedAt: string;
}

export interface MasarIntegrityEventDto {
  id: number;
  attemptId: number;
  studentName: string;
  eventType: MasarIntegrityEventType;
  eventLabelAr: string;
  severity: 'info' | 'warning' | 'critical';
  detailAr: string;
  actionTaken: 'logged' | 'warned' | 'suspended' | 'resumed' | 'terminated';
  createdAt: string;
}

export interface MasarLiveStudentRadarDto {
  attemptId: number | null;
  studentUserId: number;
  studentName: string;
  studentEmail: string;
  gradeLevel: number;
  status: 'not_joined' | MasarAttemptStatus;
  answeredCount: number;
  targetQuestionCount: number;
  currentScaleScore: number | null;
  finalScaleScore: number | null;
  violationCount: number;
  suspendCount: number;
  rapidGuessCount: number;
  rapidGuessFlag: boolean;
  cameraVerified: boolean;
  cameraActive: boolean;
  fullscreenActive: boolean;
  suspendedReasonAr: string | null;
  attemptNumber: number;
  isInvalidated: boolean;
  retestRequested: boolean;
  retestRequestNoteAr: string | null;
  lastHeartbeatAt: string | null;
  latestSnapshot: MasarSnapshotDto | null;
  recentEvents: MasarIntegrityEventDto[];
}

export interface MasarLiveSessionDetailDto {
  session: MasarProctorSessionDto;
  students: MasarLiveStudentRadarDto[];
  recentEvents: MasarIntegrityEventDto[];
}

export const MASAR_AUDIO_MAX_PLAYS = 2;

export type MasarQuestionAudioReason = 'listening_item' | 'early_grade_support';

export interface MasarQuestionAudioMetaDto {
  enabled: boolean;
  reason: MasarQuestionAudioReason | null;
  labelAr: string;
  helperNoteAr: string;
  playCount: number;
  maxPlays: number;
  remainingPlays: number;
  speechTextAr: string;
  speechRate: number;
}

export type MasarPassageFrameworkTag = 'PIRLS' | 'PISA' | 'NAFS';

export type MasarPassageCognitiveLevel =
  | 'literal'
  | 'inferential'
  | 'vocabulary_context'
  | 'critical_eval';

export interface MasarServedPassageContextDto {
  passageId: number;
  passageCode: string;
  titleAr: string;
  gradeBand: MasarStageKey;
  frameworkTag: MasarPassageFrameworkTag;
  genreAr: string;
  passageTextAr: string;
  wordCount: number;
  bundleIndex: number;
  bundleTotal: number;
  cognitiveLevel: MasarPassageCognitiveLevel;
  cognitiveLevelLabelAr: string;
}

export interface MasarServedQuestionDto {
  attemptItemId: number;
  itemOrder: number;
  totalQuestions: number;
  domainCode: MasarDomainCode;
  domainLabelAr: string;
  subjectCode?: string;
  questionId: number;
  questionType: 'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification';
  questionText: string;
  options: Array<{ optionKey: string; optionText: string }>;
  classificationMeta?: {
    categories: Array<{ key: string; label: string }>;
    items: Array<{ key: string; text: string }>;
  };
  audio?: MasarQuestionAudioMetaDto;
  passage?: MasarServedPassageContextDto;
}

export interface MasarAttemptSummaryDto {
  id: number;
  sessionId: number;
  sessionTitleAr: string;
  windowId: number;
  windowTitleAr: string;
  academicYear: string;
  term: MasarTerm;
  testMode: MasarTestMode;
  testModeLabelAr: string;
  gradeLevel: number;
  status: MasarAttemptStatus;
  targetQuestionCount: number;
  answeredCount: number;
  correctCount: number;
  currentScaleScore: number;
  finalScaleScore: number | null;
  sem: number;
  percentileRank: number | null;
  achievementBandLabelAr: string | null;
  projectedGrowth: number | null;
  observedGrowth: number | null;
  rapidGuessCount: number;
  rapidGuessFlag: boolean;
  violationCount: number;
  suspendCount: number;
  suspendedReasonAr: string | null;
  requireCamera: boolean;
  requireFullscreen: boolean;
  violationWarningLimit: number;
  snapshotIntervalSec: number;
  domainScores: Array<{
    domainCode: MasarDomainCode;
    labelAr: string;
    score: number;
    answered: number;
    correct: number;
  }>;
  readySkills: Array<{
    skillId: number;
    skillCode: string;
    skillTitle: string;
    domainCode: string;
    domainLabelAr: string;
    priority: 'remediate' | 'ready_now' | 'enrich';
    reasonAr: string;
  }>;
  attemptNumber: number;
  isInvalidated: boolean;
  invalidationCategory: MasarInvalidationCategory | null;
  invalidationReasonAr: string | null;
  retestRequested: boolean;
  retestRequestNoteAr: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface MasarRetestGovernanceItemDto {
  attemptId: number;
  attemptNumber: number;
  sessionId: number;
  sessionTitleAr: string;
  sessionStatus: MasarSessionStatus;
  windowTitleAr: string;
  classroomId: number;
  classroomName: string;
  studentUserId: number;
  studentName: string;
  studentEmail: string;
  gradeLevel: number;
  status: MasarAttemptStatus;
  answeredCount: number;
  targetQuestionCount: number;
  finalScaleScore: number | null;
  currentScaleScore: number;
  rapidGuessCount: number;
  rapidGuessFlag: boolean;
  violationCount: number;
  suspendCount: number;
  isInvalidated: boolean;
  invalidationCategory: MasarInvalidationCategory | null;
  invalidationCategoryLabelAr: string | null;
  invalidationReasonAr: string | null;
  invalidatedByName: string | null;
  invalidatedAt: string | null;
  retestRequested: boolean;
  retestRequestedByName: string | null;
  retestRequestNoteAr: string | null;
  retestRequestedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface MasarRetestGovernanceOverviewDto {
  summary: {
    pendingRequestsCount: number;
    flaggedCandidatesCount: number;
    invalidatedArchiveCount: number;
  };
  pendingRequests: MasarRetestGovernanceItemDto[];
  flaggedCandidates: MasarRetestGovernanceItemDto[];
  invalidatedArchive: MasarRetestGovernanceItemDto[];
}

export interface MasarStudentJoinResponseDto {
  attempt: MasarAttemptSummaryDto;
  currentQuestion: MasarServedQuestionDto | null;
}

export interface MasarAnalyticsDto {
  organizationId: number;
  summary: {
    totalCompletedAttempts: number;
    averageScaleScore: number;
    averagePercentile: number;
    averageGrowth: number | null;
    rapidGuessRatePercent: number;
    totalIntegrityAlerts: number;
  };
  termTrend: Array<{
    windowId: number;
    titleAr: string;
    term: MasarTerm;
    academicYear: string;
    completedCount: number;
    averageScore: number;
  }>;
  domainAverages: Array<{
    domainCode: MasarDomainCode;
    labelAr: string;
    averageScore: number;
    sampleCount: number;
  }>;
  quadrantPoints: Array<{
    studentUserId: number;
    studentName: string;
    classroomName: string;
    gradeLevel: number;
    latestScore: number;
    percentile: number;
    growthDelta: number | null;
    expectedGrowth: number;
    quadrant:
      | 'high_ach_high_growth'
      | 'low_ach_high_growth'
      | 'high_ach_low_growth'
      | 'low_ach_low_growth';
    rapidGuessFlag: boolean;
    violationCount: number;
  }>;
}

// ============================================================================
// Phase 2: Empirical Bayesian-Rasch IRT Recalibration, School Benchmarks & A4 Reports
// ============================================================================

export type MasarCalibrationStatus =
  | 'heuristic_only'
  | 'preliminary'
  | 'calibrated'
  | 'flagged_drift'
  | 'flagged_low_disc';

export const MASAR_CALIBRATION_STATUS_META: Record<
  MasarCalibrationStatus,
  { labelAr: string; descriptionAr: string }
> = {
  heuristic_only: {
    labelAr: 'معايرة ابتدائية',
    descriptionAr: 'أقل من 5 استجابات فعلية — يعتمد على المعايرة التربوية الأولية.',
  },
  preliminary: {
    labelAr: 'معايرة أولية (قيد التراكم)',
    descriptionAr: 'بين 5 و19 استجابة — دمج تدريجي بين المعايرة الأولية والبيانات الفعلية.',
  },
  calibrated: {
    labelAr: 'معاير إحصائيًا بدقة',
    descriptionAr: '20+ استجابة فعلية بمؤشر تمييز سليم وانضباط صعوبة موثوق.',
  },
  flagged_drift: {
    labelAr: 'انحراف صعوبة ملحوظ',
    descriptionAr: 'الصعوبة الفعلية تنحرف بأكثر من 14 نقطة عن التصنيف الابتدائي — يُنصح بمراجعته.',
  },
  flagged_low_disc: {
    labelAr: 'تمييز ضعيف (مراجعة مطلوبة)',
    descriptionAr: 'مؤشر التمييز منخفض أو سالب — قد يحتاج صياغة أو مراجعة مفتاح الإجابة.',
  },
};

/**
 * Bayesian MAP-Rasch 1PL item difficulty estimator on the 140..260 Masar scale.
 * Combines accumulated student responses (thetaBefore, isCorrect) with a gentle
 * Gaussian prior centered on the heuristic scale so small samples stay stable.
 */
export function computeEmpiricalMasarItemCalibration(params: {
  heuristicScale: number;
  observations: Array<{ theta: number; isCorrect: boolean }>;
}): {
  heuristicScale: number;
  empiricalScale: number;
  effectiveScale: number;
  exposureCount: number;
  correctCount: number;
  pValuePct: number;
  meanThetaCorrect: number | null;
  meanThetaIncorrect: number | null;
  discriminationIndex: number;
  driftPoints: number;
  calibrationStatus: MasarCalibrationStatus;
} {
  const n = params.observations.length;
  const hScale = Math.max(MASAR_SCALE_MIN, Math.min(MASAR_SCALE_MAX, Math.round(params.heuristicScale)));

  if (n === 0) {
    return {
      heuristicScale: hScale,
      empiricalScale: hScale,
      effectiveScale: hScale,
      exposureCount: 0,
      correctCount: 0,
      pValuePct: 50,
      meanThetaCorrect: null,
      meanThetaIncorrect: null,
      discriminationIndex: 0,
      driftPoints: 0,
      calibrationStatus: 'heuristic_only',
    };
  }

  let correctCount = 0;
  let sumThetaCorrect = 0;
  let sumThetaIncorrect = 0;

  for (const obs of params.observations) {
    if (obs.isCorrect) {
      correctCount += 1;
      sumThetaCorrect += obs.theta;
    } else {
      sumThetaIncorrect += obs.theta;
    }
  }

  const incorrectCount = n - correctCount;
  const pValuePct = Math.round((correctCount / n) * 100);
  const meanThetaCorrect = correctCount > 0 ? Math.round(sumThetaCorrect / correctCount) : null;
  const meanThetaIncorrect = incorrectCount > 0 ? Math.round(sumThetaIncorrect / incorrectCount) : null;

  // Point-biserial proxy in hundredths (-100..+100)
  const discriminationIndex =
    meanThetaCorrect !== null && meanThetaIncorrect !== null
      ? Math.max(-100, Math.min(100, Math.round(((meanThetaCorrect - meanThetaIncorrect) / 25) * 100)))
      : 0;

  // Newton-Raphson MAP estimation for Rasch difficulty b (scale factor S = 14)
  // Prior: b ~ N(hScale, priorSd^2 = 18^2)
  const S = 14;
  const priorVar = 18 * 18;
  let b = hScale;
  for (let iter = 0; iter < 8; iter += 1) {
    let grad = -(b - hScale) / priorVar;
    let hess = -1 / priorVar;

    for (const obs of params.observations) {
      const p = masarRaschProbability(obs.theta, b);
      // d/db [y ln p + (1-y) ln(1-p)] = (p - y) / S
      grad += (p - (obs.isCorrect ? 1 : 0)) / S;
      hess -= (p * (1 - p)) / (S * S);
    }

    if (Math.abs(hess) < 1e-8) break;
    const step = grad / hess; // hess < 0 -> subtract step moves toward max
    const nextB = Math.max(MASAR_SCALE_MIN, Math.min(MASAR_SCALE_MAX, b - step));
    if (Math.abs(nextB - b) < 0.05) {
      b = nextB;
      break;
    }
    b = nextB;
  }

  const empiricalScale = Math.max(MASAR_SCALE_MIN, Math.min(MASAR_SCALE_MAX, Math.round(b)));
  const credibilityWeight = Math.min(1, n / 30);
  const effectiveScale = Math.max(
    MASAR_SCALE_MIN,
    Math.min(MASAR_SCALE_MAX, Math.round(hScale * (1 - credibilityWeight) + empiricalScale * credibilityWeight))
  );
  const driftPoints = empiricalScale - hScale;

  let calibrationStatus: MasarCalibrationStatus = 'heuristic_only';
  if (n < 5) {
    calibrationStatus = 'heuristic_only';
  } else if (n >= 20 && meanThetaCorrect !== null && meanThetaIncorrect !== null && discriminationIndex < 5) {
    calibrationStatus = 'flagged_low_disc';
  } else if (n >= 10 && Math.abs(driftPoints) >= 14) {
    calibrationStatus = 'flagged_drift';
  } else if (n >= 20) {
    calibrationStatus = 'calibrated';
  } else {
    calibrationStatus = 'preliminary';
  }

  return {
    heuristicScale: hScale,
    empiricalScale,
    effectiveScale,
    exposureCount: n,
    correctCount,
    pValuePct,
    meanThetaCorrect,
    meanThetaIncorrect,
    discriminationIndex,
    driftPoints,
    calibrationStatus,
  };
}

export interface MasarItemCalibrationRowDto {
  questionId: number;
  questionPreview: string;
  questionType: string;
  gradeBand: string;
  difficultyLevel: number;
  domainCode: MasarDomainCode;
  domainLabelAr: string;
  skillTitle: string;
  heuristicScale: number;
  empiricalScale: number;
  effectiveScale: number;
  exposureCount: number;
  correctCount: number;
  pValuePct: number;
  discriminationIndex: number;
  driftPoints: number;
  calibrationStatus: MasarCalibrationStatus;
  calibrationStatusLabelAr: string;
  lastCalibratedAt: string;
}

export interface MasarCalibrationOverviewDto {
  summary: {
    totalObjectiveBankQuestions: number;
    trackedItemsCount: number;
    calibratedItemsCount: number;
    preliminaryItemsCount: number;
    flaggedDriftCount: number;
    flaggedLowDiscCount: number;
    totalValidResponses: number;
    avgAbsDriftPoints: number;
    lastBatchRunAt: string | null;
  };
  items: MasarItemCalibrationRowDto[];
}

export interface MasarSchoolBenchmarkRowDto {
  organizationId: number;
  organizationName: string;
  schoolCode: string;
  city: string | null;
  platformEnabled: boolean;
  schoolEnabled: boolean;
  completedAttempts: number;
  distinctStudents: number;
  averageScaleScore: number;
  averagePercentile: number;
  averageGrowth: number | null;
  rapidGuessRatePercent: number;
  avgViolationsPerAttempt: number;
  domainAverages: Record<MasarDomainCode, number>;
  rankOrder: number;
}

export interface MasarCrossSchoolBenchmarkDto {
  termFilter: MasarTerm | 'all';
  platformSummary: {
    participatingSchoolsCount: number;
    totalCompletedAttempts: number;
    platformAverageScaleScore: number;
    platformAveragePercentile: number;
    platformAverageGrowth: number | null;
    platformRapidGuessRatePercent: number;
    platformDomainAverages: Record<MasarDomainCode, number>;
  };
  schools: MasarSchoolBenchmarkRowDto[];
}

export interface MasarOrgPlatformComparisonDto {
  organizationId: number;
  organizationName: string;
  termFilter: MasarTerm | 'all';
  schoolCompletedAttempts: number;
  schoolAverageScore: number;
  platformAverageScore: number;
  scoreDeltaVsPlatform: number;
  schoolAveragePercentile: number;
  platformAveragePercentile: number;
  schoolAverageGrowth: number | null;
  platformAverageGrowth: number | null;
  participatingSchoolsCount: number;
  domainComparison: Array<{
    domainCode: MasarDomainCode;
    labelAr: string;
    schoolScore: number;
    platformScore: number;
    delta: number;
  }>;
}

export interface MasarParentChildReportDto {
  studentProfileId: number;
  studentUserId: number;
  studentName: string;
  gradeLevel: number;
  classroomName: string | null;
  latestCompletedAttempt: MasarAttemptSummaryDto | null;
  latestGoalPlan?: MasarStudentGoalDto | null;
  completedHistory: MasarAttemptSummaryDto[];
}

export interface MasarPrintableStudentReportDto {
  generatedAt: string;
  organizationName: string;
  schoolCode: string;
  city: string | null;
  studentName: string;
  studentEmail: string;
  gradeLevel: number;
  classroomName: string;
  teacherName: string;
  gradeNormMean: number;
  expectedAnnualGrowth: number;
  attempt: MasarAttemptSummaryDto;
  goalPlan?: MasarStudentGoalDto | null;
  longitudinalHistory: Array<{
    attemptId: number;
    windowTitleAr: string;
    term: MasarTerm;
    academicYear: string;
    finalScaleScore: number;
    percentileRank: number | null;
    completedAt: string | null;
  }>;
}

// ============================================================================
// International Assessment Standards & Stage-Specific Developmental Blueprints
// (Aligned with AERA/APA/NCME, NWEA MAP Growth, PIRLS, PISA & Arabic Frameworks)
// ============================================================================

export type MasarStageKey = '1-3' | '4-6' | '7-9' | '10-12';

export interface MasarStageBlueprint {
  stageKey: MasarStageKey;
  labelAr: string;
  gradesRangeAr: string;
  referenceFrameworkAr: string;
  linguisticFocusAr: string;
  wordCountTargetAr: string;
  tashkeelPolicyAr: string;
  curriculumScopeAr: string;
  weights: Record<MasarDomainCode, number>;
}

export const MASAR_STAGE_BLUEPRINTS: Record<MasarStageKey, MasarStageBlueprint> = {
  '1-3': {
    stageKey: '1-3',
    labelAr: 'الطفولة المبكرة (التأسيس)',
    gradesRangeAr: 'الصفوف 1 – 3 الابتدائية',
    referenceFrameworkAr: 'مواءمة PIRLS التأسيسية + مقياس النمو الرأسي (140–195)',
    linguisticFocusAr: 'الوعي الصوتي، الطلاقة القرائية، المعنى الصريح، الجملة المفيدة، والإملاء الوظيفي الأساسي.',
    wordCountTargetAr: '10 – 25 كلمة في النص القصير',
    tashkeelPolicyAr: 'تشكيل كامل واضح للجمل والكلمات المفتاحية',
    curriculumScopeAr: 'قراءة وكتابة وإملاء ومبادئ أقسام الكلمة فقط (استبعاد البلاغة والصرف المتقدم)',
    weights: {
      reading: 0.45,
      vocabulary: 0.20,
      structures: 0.10,
      writing_comm: 0.25,
    },
  },
  '4-6': {
    stageKey: '4-6',
    labelAr: 'المرحلة الابتدائية العليا',
    gradesRangeAr: 'الصفوف 4 – 6 الابتدائية',
    referenceFrameworkAr: 'مواءمة PIRLS + نافس الابتدائية + مقياس النمو (175–220)',
    linguisticFocusAr: 'الفهم الصريح والضمني، الترادف والتضاد والسياق، أركان الجملة الاسمية والفعلية، وقواعد الإملاء المنظم.',
    wordCountTargetAr: '25 – 60 كلمة للفقرة القصيرة',
    tashkeelPolicyAr: 'تشكيل وظيفي لأواخر الكلمات والمواضع المؤثرة في المعنى',
    curriculumScopeAr: 'نحو وظيفي وإملاء وفهم وثروة لغوية (استبعاد البلاغة في الرابع والخامس)',
    weights: {
      reading: 0.35,
      vocabulary: 0.25,
      structures: 0.20,
      writing_comm: 0.20,
    },
  },
  '7-9': {
    stageKey: '7-9',
    labelAr: 'المرحلة المتوسطة',
    gradesRangeAr: 'الصفوف 7 – 9 المتوسطة',
    referenceFrameworkAr: 'مواءمة PISA المبكرة + نافس المتوسطة + مقياس النمو (200–240)',
    linguisticFocusAr: 'التمييز بين الحقيقة والرأي، الجذور والاشتقاق، التراكيب المتممة والمنصوبات، والكتابة التفسيرية والإقناعية.',
    wordCountTargetAr: '60 – 140 كلمة للنصوص التحليلية',
    tashkeelPolicyAr: 'ضبط نحوي وإعرابي دقيق لمواضع القياس واللبس',
    curriculumScopeAr: 'نحو + صرف + مدخل بلاغي + تحليل نصوص معلوماتية وأدبية',
    weights: {
      reading: 0.30,
      vocabulary: 0.20,
      structures: 0.30,
      writing_comm: 0.20,
    },
  },
  '10-12': {
    stageKey: '10-12',
    labelAr: 'المرحلة الثانوية',
    gradesRangeAr: 'الصفوف 10 – 12 الثانوية',
    referenceFrameworkAr: 'مواءمة PISA الكاملة + إطارات الكفاءة اللغوية العليا (220–260)',
    linguisticFocusAr: 'تقويم الحجج والنصوص المتعددة، الأساليب البلاغية والتذوق الأدبي، النحو والصرف المتقدم، والكتابة المهنية النقدية.',
    wordCountTargetAr: '100 – 220 كلمة للنصوص المركّبة والمقارنات',
    tashkeelPolicyAr: 'ضبط الإعراب والبنية الصرفية والشواهد الأدبية بدقة',
    curriculumScopeAr: 'جميع الفروع متكاملة بما فيها البلاغة (المعاني والبيان والبديع) والنحو والصرف المتقدم',
    weights: {
      reading: 0.30,
      vocabulary: 0.15,
      structures: 0.35,
      writing_comm: 0.20,
    },
  },
};

export function getMasarStageKey(gradeLevel: number): MasarStageKey {
  const g = Math.max(1, Math.min(12, Math.round(gradeLevel || 4)));
  if (g <= 3) return '1-3';
  if (g <= 6) return '4-6';
  if (g <= 9) return '7-9';
  return '10-12';
}

export function getMasarStageBlueprint(gradeLevel: number): MasarStageBlueprint {
  return MASAR_STAGE_BLUEPRINTS[getMasarStageKey(gradeLevel)];
}

/**
 * Computes normalized domain weights for a given grade level and test mode.
 * For specialized modes (reading / grammar_spelling), re-normalizes stage weights
 * strictly over the active domains in that mode.
 */
export function getMasarEffectiveDomainWeights(
  gradeLevel: number,
  mode: MasarTestMode
): Record<MasarDomainCode, number> {
  const blueprint = getMasarStageBlueprint(gradeLevel);
  const modeMeta = MASAR_TEST_MODE_META[mode] ?? MASAR_TEST_MODE_META.comprehensive;
  const active = modeMeta.domains;

  let weightSum = 0;
  for (const dc of active) {
    weightSum += blueprint.weights[dc] ?? 0;
  }

  const normalized: Record<MasarDomainCode, number> = {
    reading: 0,
    vocabulary: 0,
    structures: 0,
    writing_comm: 0,
  };

  for (const dc of active) {
    normalized[dc] = weightSum > 0 ? (blueprint.weights[dc] ?? 0) / weightSum : 1 / active.length;
  }

  return normalized;
}

/**
 * Selects active domains ordered by highest positive blueprint deficit so the CAT
 * test achieves the exact stage-specific developmental proportions by completion.
 */
export function orderMasarDomainsByBlueprintDeficit(params: {
  gradeLevel: number;
  mode: MasarTestMode;
  targetQuestionCount: number;
  domainCounts: Partial<Record<MasarDomainCode, number>>;
}): MasarDomainCode[] {
  const modeMeta = MASAR_TEST_MODE_META[params.mode] ?? MASAR_TEST_MODE_META.comprehensive;
  const weights = getMasarEffectiveDomainWeights(params.gradeLevel, params.mode);
  const totalTarget = Math.max(1, params.targetQuestionCount);

  return [...modeMeta.domains].sort((a, b) => {
    const targetA = Math.max(1, weights[a] * totalTarget);
    const targetB = Math.max(1, weights[b] * totalTarget);
    const countA = params.domainCounts[a] ?? 0;
    const countB = params.domainCounts[b] ?? 0;

    // Relative remaining blueprint deficit (higher deficit goes first)
    const deficitRatioA = (targetA - countA) / targetA;
    const deficitRatioB = (targetB - countB) / targetB;
    if (Math.abs(deficitRatioB - deficitRatioA) > 0.001) {
      return deficitRatioB - deficitRatioA;
    }
    // Tie-break: higher priority stage weight first, then lower raw count
    if (Math.abs(weights[b] - weights[a]) > 0.001) {
      return weights[b] - weights[a];
    }
    return countA - countB;
  });
}

export const MASAR_PSYCHOMETRIC_STANDARDS: Array<{
  id: string;
  standardAr: string;
  internationalRef: string;
  benchmarkAr: string;
  pedagogicalMeaningAr: string;
}> = [
  {
    id: 'vertical_scale',
    standardAr: 'المقياس الرأسي المتساوي الفترات',
    internationalRef: 'NWEA MAP / Rasch 1PL',
    benchmarkAr: '140 – 260 نقطة متصلة (الصفوف 1–12)',
    pedagogicalMeaningAr: 'زيادة 10 نقاط في الصف الرابع تكافئ قياسيًا زيادة 10 نقاط في الصف التاسع، مما يتيح تتبع النمو لسنوات.',
  },
  {
    id: 'sem',
    standardAr: 'خطأ القياس المعياري (SEM)',
    internationalRef: 'AERA / APA / NCME',
    benchmarkAr: '≤ 3.5 نقطة (المثالي ≤ 3.0)',
    pedagogicalMeaningAr: 'يضمن دقة موقع الطالب الحقيقي على المقياس ويضبط هامش الثقة الإحصائي في الشهادة الرسمية.',
  },
  {
    id: 'discrimination',
    standardAr: 'معامل التمييز الإحصائي (Discrimination)',
    internationalRef: 'IRT / CTT Standards',
    benchmarkAr: '≥ +0.20 (تنبيه مراجعة تحت +0.15)',
    pedagogicalMeaningAr: 'يثبت أن السؤال يميّز بدقة بين الطالب المتمكّن وغير المتمكّن ويستبعد تلقائيًا الأسئلة ضعيفة التمييز.',
  },
  {
    id: 'item_drift',
    standardAr: 'انحراف الصعوبة التجريبية (Item Drift)',
    internationalRef: 'MAP-Rasch Calibration',
    benchmarkAr: '≤ ±10 نقاط بين التقديري والتجريبي',
    pedagogicalMeaningAr: 'يكشف تلقائيًا أي سؤال أظهر أداء الطلاب أنه أصعب أو أسهل من تصنيفه الأصلي ويعيد معايرته.',
  },
  {
    id: 'rapid_guessing',
    standardAr: 'معيار الجهد الجاد (Effort Monitoring)',
    internationalRef: 'NWEA Rapid-Guessing',
    benchmarkAr: 'تخمين سريع (< 3.8 ث) أقل من 15%',
    pedagogicalMeaningAr: 'يمنع تشويه نتيجة الطالب أو متوسط الفصل بسبب النقر العشوائي ويستبعد التخمين من معايرة البنك.',
  },
];

export const MASAR_QUINTILE_RUBRIC: Array<{
  rank: number;
  bandKey: string;
  labelAr: string;
  percentileRangeAr: string;
  toneClass: string;
  descriptorAr: string;
  actionAr: string;
}> = [
  {
    rank: 1,
    bandKey: 'advanced',
    labelAr: 'متفوّق / متقدّم جدًا',
    percentileRangeAr: '81% – 99%',
    toneClass: 'text-emerald-700',
    descriptorAr: 'يتجاوز نواتج صفّه بكفاءة عالية، ويحلّل النصوص والأساليب اللغوية باستقلالية.',
    actionAr: 'مسار إثرائي متقدم، ونصوص قرائية أعمق، وتحديات تفكير ناقد وإبداع لغوي.',
  },
  {
    rank: 2,
    bandKey: 'high_avg',
    labelAr: 'فوق المتوسط (متمكّن)',
    percentileRangeAr: '61% – 80%',
    toneClass: 'text-[#0F5C5C]',
    descriptorAr: 'يتقن مهارات صفّه بثبات ويبدأ استيعاب مهارات التوسّع نحو الصف التالي.',
    actionAr: 'تعزيز المهارات العليا وتوسيع التحدي التكيفي التدريجي دون قفز مفاجئ.',
  },
  {
    rank: 3,
    bandKey: 'avg',
    labelAr: 'ضمن المتوسط (مُحقِّق للمعيار)',
    percentileRangeAr: '41% – 60%',
    toneClass: 'text-sky-700',
    descriptorAr: 'يحقّق توقعات صفّه الدراسي في معظم المجالات مع فرص تحسين محددة.',
    actionAr: 'تدريب موجّه على «مهارات الاستعداد الآن» لرفع مستوى الإتقان والثقة.',
  },
  {
    rank: 4,
    bandKey: 'low_avg',
    labelAr: 'دون المتوسط (يحتاج دعمًا)',
    percentileRangeAr: '21% – 40%',
    toneClass: 'text-amber-700',
    descriptorAr: 'يواجه فجوات في مهارات سابقة تعوق استيعاب جزء من نواتج الصف الحالي.',
    actionAr: 'خطة دعم مركّزة قصيرة المدى تستهدف 3–4 مهارات تأسيسية أسبوعيًا.',
  },
  {
    rank: 5,
    bandKey: 'foundational',
    labelAr: 'دعم تأسيسي عاجل',
    percentileRangeAr: '1% – 20%',
    toneClass: 'text-red-700',
    descriptorAr: 'فجوات جوهرية في التأسيس القرائي أو اللغوي تستدعي تدخلًا فرديًا مبكرًا.',
    actionAr: 'خطة علاجية فردية + تواصل مباشر مع ولي الأمر + متابعة أسبوعية موثّقة.',
  },
];

export const MASAR_QUADRANT_MATRIX: Array<{
  key: 'high_ach_high_growth' | 'low_ach_high_growth' | 'high_ach_low_growth' | 'low_ach_low_growth';
  titleAr: string;
  subtitleAr: string;
  interpretationAr: string;
  schoolActionAr: string;
}> = [
  {
    key: 'high_ach_high_growth',
    titleAr: 'تحصيل مرتفع + نمو مرتفع',
    subtitleAr: 'المربع الذهبي للتميز المستدام',
    interpretationAr: 'الطالب متفوق مقارنةً بأقرانه ويحقق قفزات نمو متواصلة تفوق المتوقع.',
    schoolActionAr: 'الاستمرار في التحدي الإثرائي والمشاريع القرائية والأدبية المتقدمة.',
  },
  {
    key: 'low_ach_high_growth',
    titleAr: 'تحصيل منخفض + نمو مرتفع',
    subtitleAr: 'مؤشر إيجابي لردم الفجوة',
    interpretationAr: 'الطالب ما زال دون متوسط صفّه لكنه ينمو بسرعة عالية؛ التدخل العلاجي ينجح فعليًا.',
    schoolActionAr: 'تعزيز الخطة العلاجية الحالية وتكريم الطالب على تقدمه الواضح.',
  },
  {
    key: 'high_ach_low_growth',
    titleAr: 'تحصيل مرتفع + نمو منخفض',
    subtitleAr: 'تنبيه تباطؤ للمتفوقين',
    interpretationAr: 'الطالب متفوق أصلًا لكن نموه هذا الفصل أقل من المتوقع لغياب التحدي الكافي.',
    schoolActionAr: 'توفير أنشطة إثرائية أعمق ومسارات تحدٍ متقدمة تمنع الملل الدراسي.',
  },
  {
    key: 'low_ach_low_growth',
    titleAr: 'تحصيل منخفض + نمو منخفض',
    subtitleAr: 'أولوية التدخل الأكاديمي العاجل',
    interpretationAr: 'يحتاج الطالب إلى مراجعة جذرية لخطة الدعم والتدخل التأسيسي المباشر.',
    schoolActionAr: 'اجتماع المعلم والمشرف وولي الأمر لتفعيل خطة علاجية فردية مكثّفة.',
  },
];

export const MASAR_ITEM_QUALITY_STANDARDS: Array<{
  num: string;
  titleAr: string;
  detailAr: string;
}> = [
  {
    num: '01',
    titleAr: 'الملاءمة النمائية والعمرية (Readability & Age Envelope)',
    detailAr: 'التزام صارم بسقف الصف الدراسي وطول النص وكثافة المفردات، مع منع تسلل مهارات المراحل الأعلى للصفوف الابتدائية.',
  },
  {
    num: '02',
    titleAr: 'السلامة اللغوية والضبط بالشكل',
    detailAr: 'ضبط أواخر الكلمات والمواضع المؤثرة في المعنى والإعراب ضبطًا سليمًا، وخلوّ النص من الأخطاء الإملائية والركاكة.',
  },
  {
    num: '03',
    titleAr: 'الهدف القياسي الأحادي (Single-Target Validity)',
    detailAr: 'كل سؤال يقيس مهارة واحدة محددة بوضوح، فلا يُخفِق طالب في سؤال فهم قرائي بسبب مصطلح نحوي لم يُقصد قياسه.',
  },
  {
    num: '04',
    titleAr: 'جودة المشتتات التشخيصية (Diagnostic Distractors)',
    detailAr: 'خيارات خاطئة متكافئة الطول والبنية تعكس أخطاءً لغوية حقيقية شائعة لدى الطلاب دون خداع لفظي أو سذاجة.',
  },
  {
    num: '05',
    titleAr: 'الحياد الثقافي والإنصاف (Fairness)',
    detailAr: 'سياقات عربية أصيلة وواضحة تخلو من التحيز الجغرافي أو الاجتماعي أو التخصصي غير المألوف للطلاب.',
  },
  {
    num: '06',
    titleAr: 'توازن المستويات المعرفية (Bloom / PIRLS / PISA)',
    detailAr: 'توزيع متوازن عبر 30% تذكّر وفهم صريح، و45% تطبيق واستنتاج سياقي، و25% تحليل واكتشاف خطأ وتقويم.',
  },
];

export const MASAR_COGNITIVE_BALANCE: Array<{
  levelAr: string;
  sharePct: number;
  examplesAr: string;
}> = [
  {
    levelAr: 'الفهم الصريح والتعرّف المباشر',
    sharePct: 30,
    examplesAr: 'استخراج معلومة واضحة، تمييز نوع الكلمة أو القاعدة الإملائية المباشرة.',
  },
  {
    levelAr: 'التطبيق والاستنتاج السياقي',
    sharePct: 45,
    examplesAr: 'استنتاج المعنى الضمني، اختيار المرادف الأنسب للسياق، توظيف القاعدة النحوية.',
  },
  {
    levelAr: 'التحليل والتقويم واكتشاف الخطأ',
    sharePct: 25,
    examplesAr: 'تصويب الأخطاء النحوية والإملائية، التمييز بين الحقيقة والرأي، تقويم الحجة والأسلوب.',
  },
];

export const MASAR_PROCTORING_STANDARDS: Array<{
  titleAr: string;
  detailAr: string;
}> = [
  {
    titleAr: 'التكافؤ والوقت غير الضاغط',
    detailAr: 'دخول موحّد برمز الجلسة من المعلم ووقت مرن يقيس القدرة الحقيقية لا السرعة، مع رصد التخمين السريع فقط.',
  },
  {
    titleAr: 'الإنذار المتدرّج والمراجعة البشرية',
    detailAr: 'تنبيهات واضحة قبل التعليق التلقائي، وحق المعلم في التحقق وإعادة فتح الجلسة عند الأعذار التقنية.',
  },
  {
    titleAr: 'حوكمة الكاميرا والخصوصية',
    detailAr: 'تُحفظ لقطات التحقق الدورية بصلاحية مقصورة على معلم الفصل وإدارة المدرسة فقط ضمن عزل كامل لبيانات كل مؤسسة.',
  },
];

// ============================================================================
// Stage B: Auto-Prescription Differentiated Groups & Individual Growth Goal Cards
// ============================================================================

export type MasarPrescriptionTier =
  | 'urgent_foundation'
  | 'targeted_mastery'
  | 'advanced_reinforcement'
  | 'enrichment_excellence';

export const MASAR_PRESCRIPTION_TIER_META: Record<
  MasarPrescriptionTier,
  {
    tier: MasarPrescriptionTier;
    titleAr: string;
    shortAr: string;
    criteriaAr: string;
    pedagogicalActionAr: string;
    defaultTargetMastery: number;
    defaultCreateRemediation: boolean;
    defaultInstructionsAr: string;
  }
> = {
  urgent_foundation: {
    tier: 'urgent_foundation',
    titleAr: 'مجموعة الدعم التأسيسي العاجل',
    shortAr: 'دعم تأسيسي عاجل',
    criteriaAr: 'الرتبة المئينية دون 25% أو في ربع «تحصيل دون المتوسط + نمو منخفض»',
    pedagogicalActionAr: 'بناء الأساس اللغوي عبر تدريب موجّه وتغذية راجعة فورية وخطة علاجية متابعة.',
    defaultTargetMastery: 75,
    defaultCreateRemediation: true,
    defaultInstructionsAr:
      'واجب تأسيسي موجّه من نتائج اختبار «مسار»: أجب بهدوء واستفد من التلميحات المفسّرة لترسيخ القاعدة اللغوية خطوة بخطوة.',
  },
  targeted_mastery: {
    tier: 'targeted_mastery',
    titleAr: 'مجموعة الإتقان المستهدف',
    shortAr: 'إتقان مستهدف',
    criteriaAr: 'الرتبة المئينية 25% – 50% أو في مسار التعافي «تحصيل دون المتوسط + نمو مرتفع»',
    pedagogicalActionAr: 'إغلاق الفجوات المهارية الأقرب للوصول إلى المتوسط المعياري للصف وتجاوزه.',
    defaultTargetMastery: 80,
    defaultCreateRemediation: true,
    defaultInstructionsAr:
      'واجب إتقان مستهدف من نتائج «مسار»: ركّز على التطبيق السياقي الدقيق للوصول إلى نسبة الإتقان المطلوبة.',
  },
  advanced_reinforcement: {
    tier: 'advanced_reinforcement',
    titleAr: 'مجموعة التعزيز المتقدم',
    shortAr: 'تعزيز متقدم',
    criteriaAr: 'الرتبة المئينية 51% – 79% أو في ربع «تحصيل مرتفع + نمو هادئ»',
    pedagogicalActionAr: 'تعميق التحليل اللغوي والسرعة المتقنة لتنشيط وتيرة النمو الموسمي.',
    defaultTargetMastery: 85,
    defaultCreateRemediation: false,
    defaultInstructionsAr:
      'واجب تعزيز متقدم من نتائج «مسار»: تحقّق من دقة تحليلك في النصوص والتراكيب لرفع وتيرة نموك هذا الفصل.',
  },
  enrichment_excellence: {
    tier: 'enrichment_excellence',
    titleAr: 'مجموعة الإثراء والتفوّق',
    shortAr: 'إثراء وتفوّق',
    criteriaAr: 'الرتبة المئينية 80% فأعلى أو في ربع «تحصيل مرتفع + نمو مرتفع»',
    pedagogicalActionAr: 'تحديات لغوية إثرائية ومهارات تحليلية وتقويمية عليا تحافظ على التفوّق.',
    defaultTargetMastery: 90,
    defaultCreateRemediation: false,
    defaultInstructionsAr:
      'تحدٍّ إثرائي مخصص للمتفوّقين في اختبار «مسار»: استثمر تميزك في إتقان المهارات التحليلية العليا بثبات.',
  },
};

export interface MasarPrescriptionSkillOptionDto {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  domainCode: string;
  domainLabelAr: string;
  priority: 'remediate' | 'ready_now' | 'enrich';
  matchedStudentsCount: number;
}

export interface MasarPrescriptionStudentDto {
  studentUserId: number;
  studentProfileId: number;
  studentName: string;
  latestScore: number;
  percentile: number;
  growthDelta: number | null;
  weakestDomainLabelAr: string;
  attemptId: number;
}

export interface MasarPrescriptionGroupDto {
  tier: MasarPrescriptionTier;
  titleAr: string;
  shortAr: string;
  criteriaAr: string;
  pedagogicalActionAr: string;
  defaultTargetMastery: number;
  defaultCreateRemediation: boolean;
  defaultInstructionsAr: string;
  students: MasarPrescriptionStudentDto[];
  recommendedSkills: MasarPrescriptionSkillOptionDto[];
  defaultSkillId: number | null;
}

export interface MasarPrescriptionDispatchHistoryDto {
  assignmentId: number;
  title: string;
  skillTitle: string;
  targetMasteryScore: number;
  targetedStudentsCount: number;
  completedStudentsCount: number;
  dueAt: string | null;
  createdAt: string;
}

export interface MasarClassroomPrescriptionPlanDto {
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  windowId: number | null;
  windowTitleAr: string;
  assessedStudentsCount: number;
  totalEnrolledStudentsCount: number;
  groups: MasarPrescriptionGroupDto[];
  recentMasarAssignments: MasarPrescriptionDispatchHistoryDto[];
}

export interface MasarStudentGoalFocusSkillDto {
  skillId: number;
  skillTitle: string;
  domainLabelAr: string;
  priority: 'remediate' | 'ready_now' | 'enrich';
}

export interface MasarStudentGoalDto {
  id: number | null;
  organizationId: number;
  studentUserId: number;
  studentName: string;
  gradeLevel: number;
  sourceAttemptId: number;
  windowId: number;
  windowTitleAr: string;
  academicYear: string;
  sourceTerm: MasarTerm;
  targetTerm: 'winter' | 'spring';
  targetTermLabelAr: string;
  baselineScore: number;
  latestScore: number;
  achievedGainSoFar: number;
  projectedTargetScore: number;
  ambitiousTargetScore: number;
  chosenTargetScore: number;
  gradeNormTargetMean: number;
  progressTowardGoalPct: number;
  focusSkills: MasarStudentGoalFocusSkillDto[];
  studentCommitmentNoteAr: string | null;
  studentCommittedAt: string | null;
  parentCommitmentNoteAr: string | null;
  parentCommittedByName: string | null;
  parentCommittedAt: string | null;
  teacherGuidanceNoteAr: string | null;
  teacherUpdatedByName: string | null;
  isPersisted: boolean;
  updatedAt: string | null;
}

/**
 * Pure deterministic pedagogical projection for an individual student's Masar Growth Goal Card.
 */
export function computeMasarGoalProjection(params: {
  gradeLevel: number;
  sourceTerm: MasarTerm;
  baselineScore: number;
  projectedAnnualGrowth?: number | null;
}): {
  targetTerm: 'winter' | 'spring';
  targetTermLabelAr: string;
  projectedGain: number;
  ambitiousGain: number;
  projectedTargetScore: number;
  ambitiousTargetScore: number;
  gradeNormTargetMean: number;
} {
  const norm = getGradeNorm(params.gradeLevel, params.sourceTerm);
  const annualGrowth = Math.max(4, params.projectedAnnualGrowth ?? norm.expectedAnnualGrowth);

  // If baseline is Fall -> project toward Spring (full year growth) or Winter (half);
  // standard institutional goal card targets the next major milestone (Spring for Fall/Winter, next grade Spring if already Spring)
  const targetTerm: 'winter' | 'spring' = params.sourceTerm === 'fall' ? 'spring' : 'spring';
  const targetTermLabelAr =
    params.sourceTerm === 'fall'
      ? 'الربيع (نهاية العام الدراسي)'
      : params.sourceTerm === 'winter'
        ? 'الربيع (ختام العام الدراسي)'
        : 'القياس الموسمي القادم';

  const projectedGain =
    params.sourceTerm === 'winter' ? Math.max(3, Math.round(annualGrowth * 0.55)) : annualGrowth;
  const ambitiousGain = Math.max(projectedGain + 3, Math.round(projectedGain * 1.45));

  const projectedTargetScore = Math.min(MASAR_SCALE_MAX, params.baselineScore + projectedGain);
  const ambitiousTargetScore = Math.min(MASAR_SCALE_MAX, params.baselineScore + ambitiousGain);

  return {
    targetTerm,
    targetTermLabelAr,
    projectedGain,
    ambitiousGain,
    projectedTargetScore,
    ambitiousTargetScore,
    gradeNormTargetMean: norm.springMean,
  };
}

// ============================================================================
// Stage C: Interactive Arabic Audio Read-Aloud (Listening LC & Early Grades 1-3)
// ============================================================================

const MASAR_OPTION_KEY_SPEECH_AR: Record<string, string> = {
  A: 'أ',
  B: 'ب',
  C: 'ج',
  D: 'د',
  E: 'هـ',
  TRUE: 'صواب',
  FALSE: 'خطأ',
};

export function sanitizeMasarArabicSpeechText(raw: string): string {
  return raw
    .replace(/_{2,}/g, ' فراغ ')
    .replace(/\.{3,}|…/g, '، ')
    .replace(/\(\s*\)/g, ' فراغ ')
    .replace(/[*#`~<>]/g, ' ')
    .replace(/\r?\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isMasarQuestionAudioEligible(params: {
  subjectCode: string;
  gradeLevel: number;
}): { enabled: boolean; reason: MasarQuestionAudioReason | null } {
  const upperSubject = (params.subjectCode || '').trim().toUpperCase();
  if (upperSubject === 'LC') {
    return { enabled: true, reason: 'listening_item' };
  }
  const safeGrade = Math.max(1, Math.min(12, Math.round(params.gradeLevel || 4)));
  if (safeGrade <= 3) {
    return { enabled: true, reason: 'early_grade_support' };
  }
  return { enabled: false, reason: null };
}

/**
 * Builds the deterministic Arabic read-aloud metadata for a Masar question.
 * Enabled automatically for Listening Comprehension (LC) items across all grades (1-12)
 * and for ALL items served to Early Grades students (Grades 1-3), capped at 2 listens.
 */
export function buildMasarQuestionAudioMeta(params: {
  subjectCode: string;
  gradeLevel: number;
  questionText: string;
  questionType: string;
  options?: Array<{ optionKey: string; optionText: string }>;
  classificationMeta?: {
    categories: Array<{ key: string; label: string }>;
    items: Array<{ key: string; text: string }>;
  };
  playCount: number;
}): MasarQuestionAudioMetaDto {
  const eligibility = isMasarQuestionAudioEligible({
    subjectCode: params.subjectCode,
    gradeLevel: params.gradeLevel,
  });

  const safePlayCount = Math.max(0, Math.floor(params.playCount || 0));
  const remainingPlays = Math.max(0, MASAR_AUDIO_MAX_PLAYS - safePlayCount);
  const safeGrade = Math.max(1, Math.min(12, Math.round(params.gradeLevel || 4)));

  if (!eligibility.enabled || !eligibility.reason) {
    return {
      enabled: false,
      reason: null,
      labelAr: '',
      helperNoteAr: '',
      playCount: safePlayCount,
      maxPlays: MASAR_AUDIO_MAX_PLAYS,
      remainingPlays,
      speechTextAr: '',
      speechRate: 0.95,
    };
  }

  const speechParts: string[] = [];
  const cleanedStem = sanitizeMasarArabicSpeechText(params.questionText);
  if (cleanedStem) {
    speechParts.push(cleanedStem);
  }

  // For Early Grades (1-3), also read answer options aloud to support emerging readers
  if (safeGrade <= 3) {
    if (
      (params.questionType === 'mcq' ||
        params.questionType === 'true_false' ||
        params.questionType === 'error_spotting') &&
      Array.isArray(params.options) &&
      params.options.length > 0
    ) {
      const spokenOptions = params.options
        .map((opt) => {
          const spokenKey =
            MASAR_OPTION_KEY_SPEECH_AR[opt.optionKey.trim().toUpperCase()] ?? opt.optionKey;
          const cleanOpt = sanitizeMasarArabicSpeechText(opt.optionText);
          return `الخيار ${spokenKey}: ${cleanOpt}`;
        })
        .join('. ');
      if (spokenOptions) {
        speechParts.push(`الخيارات المتاحة: ${spokenOptions}.`);
      }
    } else if (
      params.questionType === 'classification' &&
      params.classificationMeta &&
      params.classificationMeta.items.length > 0
    ) {
      const cats = params.classificationMeta.categories.map((c) => c.label).join('، أو ');
      const items = params.classificationMeta.items.map((i) => i.text).join('، و');
      speechParts.push(`صنّف الكلمات الآتية: ${items}، إلى الفئات: ${cats}.`);
    }
  }

  const speechRate = safeGrade <= 2 ? 0.84 : safeGrade === 3 ? 0.9 : 0.95;

  const isListening = eligibility.reason === 'listening_item';
  return {
    enabled: true,
    reason: eligibility.reason,
    labelAr: isListening
      ? 'قراءة صوتية لسؤال الفهم السماعي'
      : 'القراءة الصوتية المساندة للصفوف الأولية (1–3)',
    helperNoteAr: isListening
      ? 'استمع جيدًا لنص السؤال؛ يُسمح بالتشغيل مرتين كحد أقصى لكل سؤال وفق معايير القياس.'
      : 'قراءة عربية مساندة لنص السؤال وخياراته بحد أقصى مرتين لكل سؤال.',
    playCount: safePlayCount,
    maxPlays: MASAR_AUDIO_MAX_PLAYS,
    remainingPlays,
    speechTextAr: speechParts.join('. '),
    speechRate,
  };
}

// ============================================================================
// Stage D: Extended Reading Passages (PIRLS / PISA / NAFS Testlet Bundles)
// ============================================================================

export const MASAR_PASSAGE_COGNITIVE_LABELS: Record<
  MasarPassageCognitiveLevel,
  { labelAr: string; shortAr: string }
> = {
  literal: {
    labelAr: 'الفهم الصريح واستخراج المعلومة المباشرة',
    shortAr: 'فهم صريح',
  },
  inferential: {
    labelAr: 'الاستنتاج والربط الضمني بين الأفكار',
    shortAr: 'فهم استنتاجي',
  },
  vocabulary_context: {
    labelAr: 'دلالة المفردات والتراكيب في السياق',
    shortAr: 'مفردات وسياق',
  },
  critical_eval: {
    labelAr: 'التحليل النقدي وتقويم الحجج والأساليب',
    shortAr: 'تقويم ونقد',
  },
};

export const MASAR_PASSAGE_FRAMEWORK_LABELS: Record<MasarPassageFrameworkTag, string> = {
  PIRLS: 'PIRLS — القراءة التأسيسية',
  PISA: 'PISA — التحليل القرائي المتقدم',
  NAFS: 'نافس — المعيار الوطني للقراءة',
};

export interface MasarPassageQuestionAdminDto {
  id?: number;
  questionId?: number;
  itemOrder: number;
  cognitiveLevel: MasarPassageCognitiveLevel;
  cognitiveLevelLabelAr?: string;
  calibratedScale: number;
  questionText: string;
  options: Array<{ optionKey: string; optionText: string }>;
  correctOptionKey: string;
  explanationAr?: string;
}

export interface MasarReadingPassageAdminDto {
  id: number;
  organizationId: number | null;
  scope: 'platform_library' | 'school_custom';
  canEdit: boolean;
  passageCode: string;
  titleAr: string;
  gradeBand: MasarStageKey;
  frameworkTag: MasarPassageFrameworkTag;
  genreAr: string;
  passageTextAr: string;
  wordCount: number;
  calibratedScale: number;
  isPublished: boolean;
  isSystemSeeded: boolean;
  questions: MasarPassageQuestionAdminDto[];
  updatedAt: string;
}

export function countMasarArabicWords(text: string): number {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 0;
  return cleaned.split(' ').filter((tok) => /[\u0600-\u06FFa-zA-Z0-9]/.test(tok)).length;
}





