import {
  ERROR_TYPE_LABELS,
  ERROR_TYPES,
  QUESTION_TYPE_LABELS,
  type ErrorType,
  type QuestionType,
} from './questions.ts';
import type { SessionType } from './mastery.ts';

export const AI_TUTOR_MODEL = 'gemini-helium' as const;

export const AI_FEEDBACK_TYPES = [
  'hint',
  'explanation',
  'rule_simplification',
  'teacher_summary',
] as const;

export type AiFeedbackType = (typeof AI_FEEDBACK_TYPES)[number];

export const AI_FEEDBACK_TYPE_LABELS: Record<
  AiFeedbackType,
  { labelAr: string; shortAr: string; descriptionAr: string }
> = {
  rule_simplification: {
    labelAr: 'تبسيط القاعدة اللغوية',
    shortAr: 'تبسيط القاعدة',
    descriptionAr: 'شرح مبسّط للقاعدة مع أمثلة عربية قريبة من مستوى الطالب.',
  },
  explanation: {
    labelAr: 'تفسير السبب والخطأ',
    shortAr: 'تفسير الخطأ',
    descriptionAr: 'تحليل سبب التعثر في السؤال وتوضيح الخطوة الصحيحة بأسلوب مشجع.',
  },
  hint: {
    labelAr: 'تلميح تعليمي موجّه',
    shortAr: 'تلميح موجّه',
    descriptionAr: 'إشارة ذكية تقود الطالب نحو التفكير الصحيح دون كشف الإجابة النهائية.',
  },
  teacher_summary: {
    labelAr: 'ملخص توصيات الفصل للمعلم',
    shortAr: 'ملخص الفصل',
    descriptionAr: 'قراءة تربوية موجزة لفجوات الفصل وأنماط الأخطاء وخطة تدخل عملية.',
  },
};

export const AI_DRAFT_QUESTION_TYPES = [
  'mcq',
  'true_false',
  'fill_blank',
  'error_spotting',
] as const;

export type AiDraftQuestionType = (typeof AI_DRAFT_QUESTION_TYPES)[number];

/**
 * Strict invariant: AI Tutor assistance is NEVER permitted during an independent
 * verification session. Students must prove verified mastery independently.
 */
export function canUseAiTutorInSession(sessionType?: SessionType | string | null): boolean {
  if (!sessionType) return true;
  return sessionType !== 'verification';
}

export interface StudentTutorPromptInput {
  skillCode: string;
  skillTitle: string;
  skillDescription: string;
  subjectNameAr: string;
  explanationContent?: string | null;
  commonErrors?: string[];
  minGrade: number;
  maxGrade: number;
  feedbackType: 'hint' | 'explanation' | 'rule_simplification';
  questionText?: string | null;
  errorType?: string | null;
  studentQuestion?: string | null;
}

export function buildStudentTutorPrompt(input: StudentTutorPromptInput): {
  systemInstruction: string;
  prompt: string;
} {
  const gradeLabel =
    input.minGrade === input.maxGrade
      ? `الصف ${input.minGrade}`
      : `الصفوف ${input.minGrade} إلى ${input.maxGrade}`;

  const errorLabel =
    input.errorType && input.errorType in ERROR_TYPE_LABELS
      ? ERROR_TYPE_LABELS[input.errorType as ErrorType]
      : null;

  const modeRules =
    input.feedbackType === 'hint'
      ? [
          'ممنوع تمامًا كشف الإجابة النهائية أو ذكر الحرف/الكلمة الصحيحة مباشرة.',
          'قدّم تلميحًا تدريجيًا قصيرًا يوجّه الطالب إلى القاعدة المفتاحية ليصل للحل بنفسه.',
        ]
      : input.feedbackType === 'explanation'
      ? [
          'اشرح للطالب بهدوء وتشجيع لماذا قد يحدث هذا الخطأ وكيف يتجنبه في المحاولة القادمة.',
          'اربط التفسير مباشرة بالقاعدة اللغوية وبمثال عربي قصير مضبوط.',
        ]
      : [
          'بسّط القاعدة اللغوية في ٣ نقاط واضحة ومناسبة للمرحلة العمرية، ثم أعطِ مثالين عربيين سهلين وتدريبًا ذهنيًا سريعًا.',
        ];

  const systemInstruction = [
    'أنت المرشد الذكي التربوي في منصة المهارات العربية، متخصص في تعليم اللغة العربية للطلاب بأسلوب دافئ ومشجع ومضبوط لغويًا.',
    'قواعد صارمة لا يجوز مخالفتها:',
    '1. اكتب بالعربية الفصحى السهلة والمناسبة للمرحلة الدراسية دون عبارات عقابية أو محبطة.',
    '2. دورك إرشادي وتوضيحي فقط؛ لا تمنح درجات، ولا تغيّر نتيجة تصحيح، ولا تعلن تحقق إتقان مهارة.',
    '3. التزم بالإيجاز والوضوح (بين 80 و180 كلمة تقريبًا) واستخدم فقرات مرتبة ونقاطًا واضحة دون رموز ماركداون معقدة.',
    ...modeRules.map((r, i) => `${i + 4}. ${r}`),
  ].join('\n');

  const parts: string[] = [
    `المجال اللغوي: ${input.subjectNameAr}`,
    `المهارة: ${input.skillTitle} (${input.skillCode})`,
    `الفئة الصفية المستهدفة: ${gradeLabel}`,
    `وصف المهارة: ${input.skillDescription}`,
  ];

  if (input.explanationContent?.trim()) {
    parts.push(`ملخص القاعدة المعتمد في المنهج: ${input.explanationContent.trim()}`);
  }

  if (input.commonErrors && input.commonErrors.length > 0) {
    parts.push(`أخطاء شائعة في هذه المهارة: ${input.commonErrors.slice(0, 3).join('؛ ')}`);
  }

  if (input.questionText?.trim()) {
    parts.push(`نص السؤال الذي يعمل عليه الطالب: "${input.questionText.trim()}"`);
  }

  if (errorLabel) {
    parts.push(`نمط التعثر المشخّص من محرك التصحيح: ${errorLabel}`);
  }

  if (input.studentQuestion?.trim()) {
    parts.push(`استفسار الطالب: "${input.studentQuestion.trim()}"`);
  }

  const taskLine =
    input.feedbackType === 'hint'
      ? 'المطلوب: قدّم تلميحًا ذكيًا وموجّهًا يقود الطالب للتفكير الصحيح دون كشف الإجابة النهائية.'
      : input.feedbackType === 'explanation'
      ? 'المطلوب: فسّر للطالب سبب التعثر المحتمل وبسّط له القاعدة الصحيحة بمثال واضح ومشجع.'
      : 'المطلوب: بسّط القاعدة اللغوية لهذه المهارة بأسلوب شيّق ومرتب مع مثالين واضحين.';

  parts.push(taskLine);

  return {
    systemInstruction,
    prompt: parts.join('\n'),
  };
}

export interface TeacherSummaryPromptInput {
  classroomName: string;
  gradeLevel: number;
  studentsCount: number;
  studentsNeedingIntervention: number;
  averageMasteryScore: number;
  verifiedSkillsTotal: number;
  activeRemediationPlansCount: number;
  topSkillGaps: Array<{
    skillCode: string;
    skillTitle: string;
    averageMasteryScore: number;
    foundationNeededCount: number;
    dominantErrorType: string | null;
  }>;
  topErrorPatterns: Array<{
    errorType: string;
    occurrences: number;
    affectedStudentsCount: number;
  }>;
}

export function buildTeacherSummaryPrompt(input: TeacherSummaryPromptInput): {
  systemInstruction: string;
  prompt: string;
} {
  const systemInstruction = [
    'أنت مستشار تربوي لغوي متخصص في تحليل بيانات إتقان اللغة العربية للمعلمين والمشرفين الأكاديميين.',
    'قدّم ملخصًا عمليًا بالعربية الفصحى الواضحة مقسمًا إلى ٣ أقسام قصيرة واضحة:',
    '1. قراءة سريعة لواقع الفصل.',
    '2. أبرز فجوات المهارات وأنماط الأخطاء التي تحتاج تدخلاً جماعيًا.',
    '3. ثلاث خطوات تدريسية وعلاجية عملية للحصة القادمة.',
    'تجنب الإطالة (120 إلى 220 كلمة)، والتزم بالأرقام المرفقة فقط دون اختلاق بيانات أو أسماء طلاب.',
  ].join('\n');

  const gapsText =
    input.topSkillGaps.length > 0
      ? input.topSkillGaps
          .slice(0, 5)
          .map((g) => {
            const errLabel =
              g.dominantErrorType && g.dominantErrorType in ERROR_TYPE_LABELS
                ? ERROR_TYPE_LABELS[g.dominantErrorType as ErrorType]
                : 'متنوع';
            return `- ${g.skillTitle} (${g.skillCode}): متوسط الإتقان ${g.averageMasteryScore}%، يحتاج تأسيس: ${g.foundationNeededCount} طالب، النمط الغالب: ${errLabel}`;
          })
          .join('\n')
      : '- لا توجد فجوات مهارية مسجلة حتى الآن في هذا الفصل.';

  const errorsText =
    input.topErrorPatterns.length > 0
      ? input.topErrorPatterns
          .slice(0, 4)
          .map((e) => {
            const label =
              e.errorType in ERROR_TYPE_LABELS
                ? ERROR_TYPE_LABELS[e.errorType as ErrorType]
                : e.errorType;
            return `- ${label}: ${e.occurrences} مرة لدى ${e.affectedStudentsCount} طالب`;
          })
          .join('\n')
      : '- لا توجد أنماط أخطاء متكررة مسجلة بعد.';

  const prompt = [
    `الفصل: ${input.classroomName} (الصف ${input.gradeLevel})`,
    `عدد الطلاب: ${input.studentsCount} | طلاب يحتاجون تدخلاً: ${input.studentsNeedingIntervention}`,
    `متوسط الإتقان العام: ${input.averageMasteryScore}% | إجمالي المهارات المتقنة بالتحقق: ${input.verifiedSkillsTotal}`,
    `خطط التأسيس العلاجية النشطة: ${input.activeRemediationPlansCount}`,
    '',
    'أبرز المهارات ذات الفجوة:',
    gapsText,
    '',
    'أكثر أنماط الأخطاء تكرارًا:',
    errorsText,
    '',
    'أعدّ توصية تربوية عملية ومباشرة للمعلم بناءً على هذه المؤشرات.',
  ].join('\n');

  return { systemInstruction, prompt };
}

export const AI_QUESTION_DRAFT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    questionText: { type: 'string' },
    explanation: { type: 'string' },
    rationaleCorrect: { type: 'string' },
    expectedErrorType: { type: 'string', enum: [...ERROR_TYPES] },
    commonWrongReasons: { type: 'array', items: { type: 'string' } },
    hints: { type: 'array', items: { type: 'string' } },
    expectedTimeSec: { type: 'integer' },
    acceptedAnswers: { type: 'array', items: { type: 'string' } },
    strictOrthography: { type: 'boolean' },
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          optionKey: { type: 'string' },
          optionText: { type: 'string' },
          isCorrect: { type: 'boolean' },
          distractorErrorType: { type: 'string', enum: [...ERROR_TYPES] },
          feedbackText: { type: 'string' },
        },
        required: ['optionKey', 'optionText', 'isCorrect', 'feedbackText'],
      },
    },
  },
  required: [
    'questionText',
    'explanation',
    'rationaleCorrect',
    'expectedErrorType',
    'commonWrongReasons',
    'hints',
    'expectedTimeSec',
  ],
} as const;

export interface QuestionDraftPromptInput {
  skillCode: string;
  skillTitle: string;
  skillDescription: string;
  subjectNameAr: string;
  unitTitle?: string | null;
  topicHint?: string | null;
  explanationContent?: string | null;
  questionType: AiDraftQuestionType;
  difficultyLevel: number;
  gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
}

export function buildQuestionDraftPrompt(input: QuestionDraftPromptInput): {
  systemInstruction: string;
  prompt: string;
} {
  const typeLabel = QUESTION_TYPE_LABELS[input.questionType as QuestionType]?.labelAr ?? input.questionType;

  const typeInstructions =
    input.questionType === 'mcq'
      ? 'أنشئ 4 خيارات بمفاتيح A, B, C, D بحيث يكون خيار واحد فقط isCorrect: true وثلاثة مشتتات تربوية واقعية ولكل مشتت distractorErrorType وfeedbackText واضح.'
      : input.questionType === 'true_false'
      ? 'أنشئ خيارين فقط بمفتاحي T ("صواب") و F ("خطأ")، وحدد الصحيح منهما بـ isCorrect: true مع feedbackText توضيحي لكل خيار.'
      : input.questionType === 'error_spotting'
      ? 'اكتب جملة عربية تحتوي خطأ لغويًا واحدًا واضحًا مرتبطًا بالمهارة، وأنشئ 4 خيارات بمفاتيح A, B, C, D تمثل مواضع الكلمات في الجملة، بحيث يكون الخيار الصحيح هو الموضع الذي فيه الخطأ فقط (isCorrect: true).'
      : 'اكتب سؤال إكمال فراغ واضحًا يحتوي على رمز ____ في موضع الفراغ، واترك مصفوفة options فارغة []، وضع في acceptedAnswers الإجابة الصحيحة وأي صيغة مقبولة إن وجدت، وحدد strictOrthography: true إذا كانت المهارة إملائية.';

  const systemInstruction = [
    'أنت خبير تأليف اختبارات اللغة العربية ومعايير القياس التربوي للمراحل 1–12.',
    'أعد JSON صالحًا فقط يطابق المخطط المطلوب دون أي نص إضافي خارجه.',
    'يجب أن تكون الصياغة العربية فصيحة وسليمة تمامًا ومضبوطة بالشكل عند الحاجة اللغوية.',
    'هذه مسودة ستخضع للمراجعة البشرية قبل النشر، لذا احرص على دقة مفتاح الإجابة والتفسير التربوي والتلميحات المتدرجة (تلميحان دون كشف الإجابة).',
  ].join('\n');

  const prompt = [
    `المجال: ${input.subjectNameAr}`,
    input.unitTitle ? `الوحدة الدراسية: ${input.unitTitle}` : '',
    `المهارة: ${input.skillTitle} (${input.skillCode})`,
    `وصف المهارة: ${input.skillDescription}`,
    input.explanationContent ? `القاعدة المرجعية: ${input.explanationContent}` : '',
    input.topicHint?.trim() ? `توجيه إضافي من المعلم/المشرف: ${input.topicHint.trim()}` : '',
    `نوع السؤال المطلوب: ${typeLabel} (${input.questionType})`,
    `مستوى الصعوبة: ${input.difficultyLevel} من 5`,
    `الفئة الصفية: الصفوف ${input.gradeBand}`,
    `تعليمات بناء السؤال: ${typeInstructions}`,
    `أنواع الأخطاء المسموحة حصريًا: ${ERROR_TYPES.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export interface NormalizedAiQuestionDraft {
  questionText: string;
  questionType: AiDraftQuestionType;
  difficultyLevel: number;
  gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string | null;
  commonWrongReasons: string[];
  expectedErrorType: ErrorType;
  hints: string[];
  expectedTimeSec: number;
  options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType: ErrorType | null;
    feedbackText: string | null;
    sortOrder: number;
  }>;
  // Mandatory non-bypassable Human Review Gate flags
  aiGenerated: true;
  reviewStatus: 'pending_review';
  publishStatus: 'draft';
}

function normalizeErrorType(raw: unknown, fallback: ErrorType = 'rule_application'): ErrorType {
  if (typeof raw === 'string' && (ERROR_TYPES as readonly string[]).includes(raw)) {
    return raw as ErrorType;
  }
  return fallback;
}

/**
 * Validates and sanitizes an AI-generated question JSON draft and ALWAYS forces
 * the mandatory Human Review Gate invariants:
 *   aiGenerated: true, reviewStatus: 'pending_review', publishStatus: 'draft'
 */
export function validateAndNormalizeAiQuestionDraft(
  raw: unknown,
  meta: {
    questionType: AiDraftQuestionType;
    difficultyLevel: number;
    gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
  }
): NormalizedAiQuestionDraft {
  if (!raw || typeof raw !== 'object') {
    throw new Error('لم يُعد النموذج صيغة مسودة سؤال صالحة.');
  }
  const obj = raw as Record<string, unknown>;

  const questionText = typeof obj.questionText === 'string' ? obj.questionText.trim() : '';
  const explanation = typeof obj.explanation === 'string' ? obj.explanation.trim() : '';
  const rationaleCorrect =
    typeof obj.rationaleCorrect === 'string' && obj.rationaleCorrect.trim().length > 0
      ? obj.rationaleCorrect.trim()
      : null;

  if (questionText.length < 8) {
    throw new Error('نص السؤال المولّد قصير جدًا أو غير مكتمل.');
  }
  if (explanation.length < 8) {
    throw new Error('التفسير التربوي للسؤال المولّد غير مكتمل.');
  }

  const expectedErrorType = normalizeErrorType(obj.expectedErrorType, 'rule_application');

  const commonWrongReasons = Array.isArray(obj.commonWrongReasons)
    ? obj.commonWrongReasons
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .filter((x) => x.length > 0)
        .slice(0, 5)
    : [];

  const hints = Array.isArray(obj.hints)
    ? obj.hints
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .filter((x) => x.length > 0)
        .slice(0, 3)
    : [];

  const rawTime = Number(obj.expectedTimeSec);
  const expectedTimeSec =
    Number.isFinite(rawTime) && rawTime >= 15 && rawTime <= 300 ? Math.round(rawTime) : 45;

  if (meta.questionType === 'fill_blank') {
    const acceptedAnswers = Array.isArray(obj.acceptedAnswers)
      ? obj.acceptedAnswers
          .map((x) => (typeof x === 'string' ? x.trim() : ''))
          .filter((x) => x.length > 0)
          .slice(0, 6)
      : [];

    if (acceptedAnswers.length === 0) {
      throw new Error('مسودة سؤال إكمال الفراغ لا تحتوي على إجابة صحيحة معتمدة.');
    }

    return {
      questionText,
      questionType: 'fill_blank',
      difficultyLevel: meta.difficultyLevel,
      gradeBand: meta.gradeBand,
      answerKeyJson: {
        acceptedAnswers,
        strictOrthography: Boolean(obj.strictOrthography),
      },
      explanation,
      rationaleCorrect,
      commonWrongReasons,
      expectedErrorType,
      hints,
      expectedTimeSec,
      options: [],
      aiGenerated: true,
      reviewStatus: 'pending_review',
      publishStatus: 'draft',
    };
  }

  // Choice-based types: mcq, true_false, error_spotting
  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const defaultKeys = meta.questionType === 'true_false' ? ['T', 'F'] : ['A', 'B', 'C', 'D'];

  const cleanedOptions = rawOptions
    .slice(0, meta.questionType === 'true_false' ? 2 : 4)
    .map((item, idx) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const optionKey =
        typeof o.optionKey === 'string' && o.optionKey.trim()
          ? o.optionKey.trim().toUpperCase().slice(0, 8)
          : defaultKeys[idx] ?? `O${idx + 1}`;
      const optionText = typeof o.optionText === 'string' ? o.optionText.trim() : '';
      const isCorrect = Boolean(o.isCorrect);
      const feedbackText =
        typeof o.feedbackText === 'string' && o.feedbackText.trim()
          ? o.feedbackText.trim()
          : null;
      return {
        optionKey,
        optionText,
        isCorrect,
        distractorErrorType: isCorrect
          ? null
          : normalizeErrorType(o.distractorErrorType, expectedErrorType),
        feedbackText,
        sortOrder: idx + 1,
      };
    })
    .filter((o) => o.optionText.length > 0);

  const minExpected = meta.questionType === 'true_false' ? 2 : 3;
  if (cleanedOptions.length < minExpected) {
    throw new Error('خيارات السؤال المولّد غير مكتملة.');
  }

  const correctOptions = cleanedOptions.filter((o) => o.isCorrect);
  if (correctOptions.length !== 1) {
    throw new Error('يجب أن تتضمن مسودة السؤال خيارًا صحيحًا واحدًا بالضبط.');
  }

  return {
    questionText,
    questionType: meta.questionType,
    difficultyLevel: meta.difficultyLevel,
    gradeBand: meta.gradeBand,
    answerKeyJson: {
      correctOptionKey: correctOptions[0].optionKey,
    },
    explanation,
    rationaleCorrect,
    commonWrongReasons,
    expectedErrorType,
    hints,
    expectedTimeSec,
    options: cleanedOptions,
    aiGenerated: true,
    reviewStatus: 'pending_review',
    publishStatus: 'draft',
  };
}

/**
 * Honest, actionable Arabic error mapper for server-side Gemini calls.
 * Never fakes responses or masks API issues.
 */
export function mapGeminiErrorToArabic(error: unknown): { status: number; message: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('gemini_api_key_missing')) {
    return {
      status: 503,
      message:
        'مفتاح خدمة المرشد الذكي (GEMINI_API_KEY) غير مهيأ حاليًا على الخادم. يرجى تفعيله من إعدادات البيئة (Settings > Secrets) ثم إعادة المحاولة.',
    };
  }

  if (
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403') ||
    lower.includes('401')
  ) {
    return {
      status: 502,
      message:
        'تعذّر التحقق من صلاحية مفتاح Gemini API على الخادم. يرجى التحقق من المفتاح في إعدادات البيئة (Settings > Secrets).',
    };
  }

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'تم الوصول مؤقتًا للحد الأقصى من طلبات المرشد الذكي. يرجى الانتظار بضع لحظات ثم المحاولة مجددًا.',
    };
  }

  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('timeout')) {
    return {
      status: 503,
      message: 'خدمة المرشد الذكي مزدحمة حاليًا. يرجى إعادة المحاولة بعد ثوانٍ قليلة.',
    };
  }

  return {
    status: 502,
    message:
      rawMessage.length > 0 && /[\u0600-\u06FF]/.test(rawMessage)
        ? rawMessage
        : 'تعذّر الحصول على استجابة من المرشد الذكي حاليًا. يرجى المحاولة مرة أخرى.',
  };
}
