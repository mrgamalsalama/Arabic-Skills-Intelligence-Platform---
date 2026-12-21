export type WritingCriterionKey =
  | 'ideas_relevance'
  | 'organization_cohesion'
  | 'grammar_accuracy'
  | 'spelling_punctuation'
  | 'vocabulary_style';

export interface WritingRubricCriterionMeta {
  key: WritingCriterionKey;
  titleAr: string;
  descriptionAr: string;
  maxScore: number;
}

export const WRITING_RUBRIC_CRITERIA: readonly WritingRubricCriterionMeta[] = [
  {
    key: 'ideas_relevance',
    titleAr: 'وضوح الفكرة واستيفاء الموضوع',
    descriptionAr: 'ترابط الأفكار بالموضوع المطلوب وتقديم أمثلة أو حجج واضحة ومقنعة.',
    maxScore: 20,
  },
  {
    key: 'organization_cohesion',
    titleAr: 'التنظيم والترابط النصي',
    descriptionAr: 'تدرّج الفقرة (جملة مفتاحية، تفاصيل داعمة، خاتمة) وحسن توظيف أدوات الربط.',
    maxScore: 20,
  },
  {
    key: 'grammar_accuracy',
    titleAr: 'السلامة النحوية',
    descriptionAr: 'صحة بناء الجمل الاسمية والفعلية والمطابقة واستعمال النواسخ والضمائر.',
    maxScore: 20,
  },
  {
    key: 'spelling_punctuation',
    titleAr: 'الدقة الإملائية وعلامات الترقيم',
    descriptionAr: 'سلامة الهمزات والتاء المربوطة والألف اللينة وتوظيف الفاصلة والنقطة وعلامات الترقيم.',
    maxScore: 20,
  },
  {
    key: 'vocabulary_style',
    titleAr: 'ثراء المفردات وجمال الأسلوب',
    descriptionAr: 'تنوع الألفاظ الفصيحة والابتعاد عن التكرار والركاكة مع سلامة التعبير.',
    maxScore: 20,
  },
] as const;

export type WritingCriterionScores = Record<WritingCriterionKey, number>;

export interface WritingRubricCriterionFeedback {
  key: WritingCriterionKey;
  score: number;
  maxScore: number;
  commentAr: string;
}

export interface WritingRubricEvaluation {
  criteria: WritingRubricCriterionFeedback[];
  totalScore: number;
  overallSummaryAr: string;
  strengthsAr: string[];
  improvementTipsAr: string[];
  nextSkillRecommendationAr: string;
}

export interface WritingConnectorGroup {
  categoryAr: string;
  found: string[];
}

export interface WritingOrthographicFlag {
  foundToken: string;
  suggestionAr: string;
  ruleAr: string;
}

export interface WritingLocalMetrics {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  uniqueWordCount: number;
  lexicalDiversityPercent: number;
  connectorsCount: number;
  connectorGroups: WritingConnectorGroup[];
  punctuationMarksCount: number;
  hasTerminalPunctuation: boolean;
  hasCommas: boolean;
  wordCountStatus: 'too_short' | 'on_target' | 'above_target';
  orthographicFlags: WritingOrthographicFlag[];
  readinessNotesAr: string[];
}

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

function normalizeForLexicalMatch(text: string): string {
  return text
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

const CONNECTOR_CATEGORIES: Array<{
  categoryAr: string;
  phrases: string[];
}> = [
  {
    categoryAr: 'أدوات الإضافة والتوكيد',
    phrases: [
      'بالإضافة إلى',
      'إضافة إلى',
      'علاوة على ذلك',
      'فضلًا عن',
      'فضلا عن',
      'كما أن',
      'كذلك',
      'أيضًا',
      'ايضا',
      'لا سيما',
    ],
  },
  {
    categoryAr: 'أدوات التعليل والنتيجة',
    phrases: [
      'لأن',
      'بسبب',
      'لذلك',
      'ومن ثم',
      'وبالتالي',
      'نتيجة لذلك',
      'مما يؤدي إلى',
      'كي',
      'لكي',
      'إذ إن',
    ],
  },
  {
    categoryAr: 'أدوات الاستدراك والمقارنة',
    phrases: [
      'غير أن',
      'إلا أن',
      'لكن',
      'ولكن',
      'بينما',
      'في المقابل',
      'على الرغم من',
      'رغم أن',
      'من ناحية أخرى',
    ],
  },
  {
    categoryAr: 'أدوات الترتيب والختام',
    phrases: [
      'أولًا',
      'اولا',
      'ثانيًا',
      'ثانيا',
      'ثالثًا',
      'أخيرًا',
      'اخيرا',
      'ختامًا',
      'ختاما',
      'في الختام',
      'خلاصة القول',
      'في النهاية',
    ],
  },
];

const COMMON_ORTHOGRAPHIC_RULES: Array<{
  pattern: RegExp;
  suggestionAr: string;
  ruleAr: string;
}> = [
  {
    pattern: /(?:^|\s)(انشاء\s+الله|إنشاء\s+الله)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'إن شاء الله',
    ruleAr: 'فصل «إن» الشرطية عن الفعل «شاء» (وليست كلمة «إنشاء» بمعنى البناء).',
  },
  {
    pattern: /(?:^|\s)(لاكن|ولاكن)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'لكن / ولكن',
    ruleAr: 'الألف في «لكن» تُنطق ولا تُكتب.',
  },
  {
    pattern: /(?:^|\s)(هاذا|هاذه|هاؤلاء)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'هذا / هذه / هؤلاء',
    ruleAr: 'حذف الألف بعد هاء التنبيه في أسماء الإشارة.',
  },
  {
    pattern: /(?:^|\s)(ذالك|كذالك)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'ذلك / كذلك',
    ruleAr: 'حذف الألف في اسم الإشارة «ذلك» رغم نطقها.',
  },
  {
    pattern: /(?:^|\s)(الذى|التى|فى|الى)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'الذي / التي / في / إلى',
    ruleAr: 'التمييز بين الياء المنقوطة (ي) والألف المقصورة (ى) وهمزة القطع في «إلى».',
  },
  {
    pattern: /(?:^|\s)(مسؤل|مسؤال)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'مسؤول',
    ruleAr: 'كتابة الهمزة المتوسطة المضمومة بعد ساكن على واو متبوعة بواو المد.',
  },
  {
    pattern: /(?:^|\s)(شئ)(?=$|[\s،.؛:!؟])/g,
    suggestionAr: 'شيء',
    ruleAr: 'الهمزة المتطرفة بعد حرف ساكن (الياء) تُكتب على السطر.',
  },
  {
    pattern: /(?:^|\s)(لأنه|لأنها|ان|إن)\s+(?=[أ-ي])|\b(انما|انسان|اكثر)\b/g,
    suggestionAr: 'إنما / إنسان / أكثر',
    ruleAr: 'إثبات همزة القطع فوق الألف أو تحتها في الكلمات المبدوءة بهمزة قطع.',
  },
];

/**
 * Deterministic Arabic linguistic analyzer for student writing drafts.
 * Runs instantly (< 3ms) with zero network dependency and 100% testability.
 */
export function analyzeArabicWritingMetrics(
  rawText: string,
  bounds: { minWords?: number; maxWords?: number } = {}
): WritingLocalMetrics {
  const minWords = bounds.minWords ?? 45;
  const maxWords = bounds.maxWords ?? 180;
  const trimmed = rawText.trim();

  const paragraphs = trimmed
    ? trimmed
        .split(/\n\s*\n+|\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  const tokens = trimmed
    ? trimmed
        .replace(/[.,،؛:!؟()«»"'\-—\[\]{}]/g, ' ')
        .split(/\s+/)
        .filter((w) => /[\u0600-\u06FFa-zA-Z0-9]/.test(w))
    : [];

  const wordCount = tokens.length;

  const sentences = trimmed
    ? trimmed
        .split(/[.!؟\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 4)
    : [];
  const sentenceCount = Math.max(wordCount > 0 ? 1 : 0, sentences.length);

  const uniqueNormalized = new Set(
    tokens
      .map((t) => normalizeForLexicalMatch(t))
      .filter((t) => t.length >= 2)
  );
  const uniqueWordCount = uniqueNormalized.size;
  const lexicalDiversityPercent =
    wordCount > 0 ? Math.min(100, Math.round((uniqueWordCount / wordCount) * 100)) : 0;

  // Detect Arabic discourse/cohesion connectors
  const strippedForPhrases = trimmed.replace(ARABIC_DIACRITICS_REGEX, '');
  const connectorGroups: WritingConnectorGroup[] = [];
  let connectorsCount = 0;

  for (const cat of CONNECTOR_CATEGORIES) {
    const found: string[] = [];
    for (const phrase of cat.phrases) {
      const normalizedPhrase = phrase.replace(ARABIC_DIACRITICS_REGEX, '');
      const escaped = normalizedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[\\s،.؛:!؟])${escaped}(?=$|[\\s،.؛:!؟])`, 'g');
      if (regex.test(strippedForPhrases) && !found.includes(phrase)) {
        found.push(phrase);
      }
    }
    if (found.length > 0) {
      connectorGroups.push({ categoryAr: cat.categoryAr, found });
      connectorsCount += found.length;
    }
  }

  // Punctuation detection
  const punctuationMatches = trimmed.match(/[.,،؛:!؟]/g) ?? [];
  const punctuationMarksCount = punctuationMatches.length;
  const hasTerminalPunctuation = /[.!؟]/.test(trimmed);
  const hasCommas = /[،,]/.test(trimmed);

  // Common Arabic orthographic flags
  const orthographicFlags: WritingOrthographicFlag[] = [];
  const seenFound = new Set<string>();
  for (const rule of COMMON_ORTHOGRAPHIC_RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(trimmed)) !== null) {
      const token = (match[1] ?? match[2] ?? match[0] ?? '').trim();
      if (!token || token === 'لأنه' || token === 'لأنها' || token === 'إن' || token === 'ان') {
        continue;
      }
      if (!seenFound.has(token)) {
        seenFound.add(token);
        orthographicFlags.push({
          foundToken: token,
          suggestionAr: rule.suggestionAr,
          ruleAr: rule.ruleAr,
        });
      }
      if (orthographicFlags.length >= 6) break;
    }
    if (orthographicFlags.length >= 6) break;
  }

  const wordCountStatus: WritingLocalMetrics['wordCountStatus'] =
    wordCount < minWords ? 'too_short' : wordCount > maxWords ? 'above_target' : 'on_target';

  const readinessNotesAr: string[] = [];
  if (wordCount === 0) {
    readinessNotesAr.push('ابدأ بكتابة جملة مفتاحية واضحة تعبّر عن الفكرة الرئيسة.');
  } else if (wordCount < minWords) {
    readinessNotesAr.push(
      `عدد الكلمات الحالي (${wordCount}) أقل من الحد المقترح (${minWords} كلمة)؛ أضف مثالًا أو تفصيلًا داعمًا.`
    );
  } else if (wordCount > maxWords) {
    readinessNotesAr.push(
      `النص أطول قليلًا من النطاق المقترح (${maxWords} كلمة)؛ راجع إمكانية التكثيف وإزالة التكرار.`
    );
  } else {
    readinessNotesAr.push(`طول النص مناسب جدًا للنطاق المستهدف (${minWords}–${maxWords} كلمة).`);
  }

  if (wordCount >= 20 && connectorsCount === 0) {
    readinessNotesAr.push(
      'يُنصح بتوظيف أدوات ربط عربية مثل: (علاوة على ذلك، لذلك، غير أن، وفي الختام) لتعزيز الترابط النصي.'
    );
  }
  if (wordCount >= 18 && !hasTerminalPunctuation) {
    readinessNotesAr.push('تأكّد من إنهاء الجمل بعلامات الترقيم المناسبة (النقطة أو علامة الاستفهام).');
  }
  if (orthographicFlags.length > 0) {
    readinessNotesAr.push(
      `رُصدت ${orthographicFlags.length} ملاحظة إملائية شائعة يُستحسن مراجعتها قبل التسليم.`
    );
  }

  return {
    wordCount,
    sentenceCount,
    paragraphCount: paragraphs.length,
    uniqueWordCount,
    lexicalDiversityPercent,
    connectorsCount,
    connectorGroups,
    punctuationMarksCount,
    hasTerminalPunctuation,
    hasCommas,
    wordCountStatus,
    orthographicFlags,
    readinessNotesAr,
  };
}

export function computeFinalWritingScore(scores: WritingCriterionScores): {
  totalScore: number;
  bandAr: string;
  tone: 'emerald' | 'teal' | 'amber' | 'rose';
} {
  let total = 0;
  for (const c of WRITING_RUBRIC_CRITERIA) {
    const val = Number(scores[c.key] ?? 0);
    const clamped = Number.isFinite(val) ? Math.max(0, Math.min(c.maxScore, Math.round(val))) : 0;
    total += clamped;
  }

  if (total >= 85) {
    return { totalScore: total, bandAr: 'أداء كتابي متميز', tone: 'emerald' };
  }
  if (total >= 70) {
    return { totalScore: total, bandAr: 'أداء كتابي جيد جدًا', tone: 'teal' };
  }
  if (total >= 50) {
    return { totalScore: total, bandAr: 'أداء قيد التطور', tone: 'amber' };
  }
  return { totalScore: total, bandAr: 'يحتاج إلى دعم وتوجيه كتابي', tone: 'rose' };
}

export function validateAndNormalizeRubricEvaluation(raw: unknown): WritingRubricEvaluation {
  if (!raw || typeof raw !== 'object') {
    throw new Error('استجابة التقييم الأولي غير صالحة.');
  }
  const obj = raw as Record<string, unknown>;
  const rawCriteria = Array.isArray(obj.criteria) ? obj.criteria : [];

  const byKey = new Map<string, { score: number; commentAr: string }>();
  for (const item of rawCriteria) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.key ?? '').trim();
    const num = Number(rec.score);
    const commentAr = String(rec.commentAr ?? '').trim();
    if (key) {
      byKey.set(key, {
        score: Number.isFinite(num) ? Math.max(0, Math.min(20, Math.round(num))) : 10,
        commentAr: commentAr || 'تقييم أولي بانتظار مراجعة المعلم.',
      });
    }
  }

  const criteria: WritingRubricCriterionFeedback[] = WRITING_RUBRIC_CRITERIA.map((meta) => {
    const found = byKey.get(meta.key);
    return {
      key: meta.key,
      score: found ? found.score : 10,
      maxScore: meta.maxScore,
      commentAr: found?.commentAr || 'تقييم أولي بانتظار مراجعة المعلم.',
    };
  });

  const totalScore = criteria.reduce((acc, c) => acc + c.score, 0);

  const strengthsAr = Array.isArray(obj.strengthsAr)
    ? obj.strengthsAr
        .map((s) => String(s ?? '').trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const improvementTipsAr = Array.isArray(obj.improvementTipsAr)
    ? obj.improvementTipsAr
        .map((s) => String(s ?? '').trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const overallSummaryAr =
    String(obj.overallSummaryAr ?? '').trim() ||
    'تم إعداد التقييم الأولي للفقرة وفق المعايير العربية الخمسة بانتظار اعتماد المعلم.';

  const nextSkillRecommendationAr =
    String(obj.nextSkillRecommendationAr ?? '').trim() ||
    'تدريب على الترابط النصي واستعمال أدوات الربط وعلامات الترقيم.';

  return {
    criteria,
    totalScore,
    overallSummaryAr,
    strengthsAr: strengthsAr.length > 0 ? strengthsAr : ['محاولة جادة في التعبير عن الفكرة المطلوبة.'],
    improvementTipsAr:
      improvementTipsAr.length > 0
        ? improvementTipsAr
        : ['راجع علامات الترقيم وأدوات الربط بين الجمل لزيادة وضوح النص.'],
    nextSkillRecommendationAr,
  };
}

export const WRITING_RUBRIC_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            enum: [
              'ideas_relevance',
              'organization_cohesion',
              'grammar_accuracy',
              'spelling_punctuation',
              'vocabulary_style',
            ],
          },
          score: { type: 'integer' },
          commentAr: { type: 'string' },
        },
        required: ['key', 'score', 'commentAr'],
      },
    },
    overallSummaryAr: { type: 'string' },
    strengthsAr: {
      type: 'array',
      items: { type: 'string' },
    },
    improvementTipsAr: {
      type: 'array',
      items: { type: 'string' },
    },
    nextSkillRecommendationAr: { type: 'string' },
  },
  required: [
    'criteria',
    'overallSummaryAr',
    'strengthsAr',
    'improvementTipsAr',
    'nextSkillRecommendationAr',
  ],
};

export function buildWritingRubricPrompt(input: {
  promptTitle: string;
  promptInstructions: string;
  genreLabelAr: string;
  gradeBand: string;
  minWords: number;
  maxWords: number;
  studentText: string;
  localMetrics: WritingLocalMetrics;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction = [
    'أنت خبير تربوي ومصحّح متخصص في تدريس الكتابة والتعبير باللغة العربية الفصحى.',
    'مهمتك تقديم تقييم أولي منصف ومشجع لكتابة الطالب وفق ٥ معايير محددة، كل معيار من 0 إلى 20 درجة (المجموع 100).',
    'قواعد صارمة:',
    '1. لا تُعِد كتابة الفقرة بالكامل نيابة عن الطالب؛ بل قدّم توجيهات تحسين محددة وأمثلة قصيرة فقط.',
    '2. قيّم بواقعية تربوية تناسب المرحلة الدراسية المحددة.',
    '3. التزم حرفيًا بمفاتيح المعايير الخمسة: ideas_relevance, organization_cohesion, grammar_accuracy, spelling_punctuation, vocabulary_style.',
    '4. اكتب جميع الملاحظات بلغة عربية فصحى سلسة ومباشرة ومشجعة.',
  ].join('\n');

  const prompt = [
    `عنوان المهمة الكتابية: ${input.promptTitle}`,
    `النوع الكتابي: ${input.genreLabelAr} · المرحلة: ${input.gradeBand}`,
    `تعليمات المهمة: ${input.promptInstructions}`,
    `النطاق المستهدف لعدد الكلمات: ${input.minWords} إلى ${input.maxWords} كلمة.`,
    `مؤشرات التحليل اللغوي الآلي: عدد الكلمات=${input.localMetrics.wordCount}، عدد الجمل=${input.localMetrics.sentenceCount}، أدوات الربط المرصودة=${input.localMetrics.connectorsCount}، علامات الترقيم=${input.localMetrics.punctuationMarksCount}، تنوّع المفردات=${input.localMetrics.lexicalDiversityPercent}%.`,
    '--- نص الطالب ---',
    input.studentText,
    '--- نهاية نص الطالب ---',
    'أخرج النتيجة بصيغة JSON مطابقة للمخطط فقط.',
  ].join('\n');

  return { systemInstruction, prompt };
}
