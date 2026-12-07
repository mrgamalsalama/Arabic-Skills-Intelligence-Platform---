import type { ErrorType, QuestionType } from './questions.ts';

export interface QuestionOptionInput {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType?: string | null;
  feedbackText?: string | null;
}

export interface RubricCriterion {
  name: string;
  description: string;
  maxPoints: number;
  keywords?: string[];
}

export interface QuestionRubric {
  maxScore: number;
  passingScore: number;
  requiresHumanReview: boolean;
  criteria: RubricCriterion[];
}

export interface GradeEvaluationResult {
  isCorrect: boolean;
  scoreAwarded: number; // 0..100
  detectedErrorType: ErrorType | null;
  feedbackAr: string;
  requiresHumanReview: boolean;
  rubricBreakdown?: Array<{
    criterionName: string;
    matched: boolean;
    pointsAwarded: number;
    maxPoints: number;
  }>;
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_REGEX = /\u0640/g;

/**
 * Normalizes Arabic text for comparison.
 * When `strictOrthography` is true (e.g. Spelling/Hamza/Ta Marbuta skills),
 * hamza shapes (أ/إ/آ/ا) and (ة/ه) are preserved strictly!
 */
export function normalizeArabicText(
  input: string,
  options: { strictOrthography?: boolean } = {}
): string {
  let text = input
    .trim()
    .replace(TATWEEL_REGEX, '')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/\s+/g, ' ');

  if (!options.strictOrthography) {
    text = text
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');
  }

  return text;
}

/**
 * Deterministic, type-aware grading engine.
 * The approved answerKeyJson is ALWAYS the single source of truth for objective questions.
 * Open-ended questions use structured Rubrics and flag human review when appropriate.
 */
export function evaluateStudentResponse(params: {
  questionType: QuestionType;
  answerKey: Record<string, unknown>;
  options?: QuestionOptionInput[];
  expectedErrorType?: string | null;
  rubric?: QuestionRubric | null;
  submittedAnswer: Record<string, unknown>;
}): GradeEvaluationResult {
  const { questionType, answerKey, options = [], expectedErrorType, rubric, submittedAnswer } =
    params;
  const fallbackError = (expectedErrorType as ErrorType | null) ?? 'concept_misunderstanding';

  switch (questionType) {
    case 'mcq':
    case 'true_false':
    case 'error_spotting': {
      const selectedKey = String(submittedAnswer.selectedOptionKey ?? '').trim();
      const correctKey = String(answerKey.correctOptionKey ?? '').trim();

      if (!selectedKey) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: 'prompt_reading_error',
          feedbackAr: 'يرجى اختيار إجابة قبل إرسال الحل.',
          requiresHumanReview: false,
        };
      }

      const matchedOption = options.find((o) => o.optionKey === selectedKey);
      const isCorrect =
        selectedKey === correctKey || Boolean(matchedOption?.isCorrect && !correctKey);

      if (isCorrect) {
        return {
          isCorrect: true,
          scoreAwarded: 100,
          detectedErrorType: null,
          feedbackAr: matchedOption?.feedbackText || 'إجابة صحيحة! أحسنت تطبيق المهارة بدقة.',
          requiresHumanReview: false,
        };
      }

      const distractorError =
        (matchedOption?.distractorErrorType as ErrorType | null) || fallbackError;
      return {
        isCorrect: false,
        scoreAwarded: 0,
        detectedErrorType: distractorError,
        feedbackAr:
          matchedOption?.feedbackText ||
          'ليست هذه الإجابة الأدق؛ راجع التفسير التوضيحي لتتعرّف سبب الإجابة الصحيحة.',
        requiresHumanReview: false,
      };
    }

    case 'fill_blank': {
      const rawText = String(submittedAnswer.text ?? '');
      const strictOrthography = Boolean(answerKey.strictOrthography);
      const acceptedList = Array.isArray(answerKey.acceptedAnswers)
        ? answerKey.acceptedAnswers.map((v) => String(v))
        : [];

      const normalizedUser = normalizeArabicText(rawText, { strictOrthography });
      if (!normalizedUser) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: 'prompt_reading_error',
          feedbackAr: 'يرجى كتابة الإجابة في الفراغ قبل التحقق.',
          requiresHumanReview: false,
        };
      }

      const exactMatch = acceptedList.some(
        (ans) => normalizeArabicText(ans, { strictOrthography }) === normalizedUser
      );

      if (exactMatch) {
        return {
          isCorrect: true,
          scoreAwarded: 100,
          detectedErrorType: null,
          feedbackAr: 'إجابة دقيقة ومطابقة لمفتاح التصحيح المعتمد.',
          requiresHumanReview: false,
        };
      }

      // Check if it would match leniently when strictOrthography is enabled -> orthographic error!
      if (strictOrthography) {
        const lenientMatch = acceptedList.some(
          (ans) =>
            normalizeArabicText(ans, { strictOrthography: false }) ===
            normalizeArabicText(rawText, { strictOrthography: false })
        );
        if (lenientMatch) {
          return {
            isCorrect: false,
            scoreAwarded: 0,
            detectedErrorType: 'orthographic_linguistic_error',
            feedbackAr:
              'الكلمة قريبة جدًا من الصواب، لكن يوجد خطأ في الرسم الإملائي (مثل الهمزة أو التاء المربوطة).',
            requiresHumanReview: false,
          };
        }
      }

      return {
        isCorrect: false,
        scoreAwarded: 0,
        detectedErrorType: fallbackError,
        feedbackAr: 'إجابتك تختلف عن الإجابة المعتمدة؛ اطّلع على الشرح لتوضيح القاعدة.',
        requiresHumanReview: false,
      };
    }

    case 'ordering': {
      const expectedOrder = Array.isArray(answerKey.correctOrder)
        ? answerKey.correctOrder.map(String)
        : [];
      const userOrder = Array.isArray(submittedAnswer.orderedKeys)
        ? submittedAnswer.orderedKeys.map(String)
        : [];

      if (expectedOrder.length === 0 || userOrder.length !== expectedOrder.length) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: 'prompt_reading_error',
          feedbackAr: 'يرجى ترتيب جميع العناصر المطلوبة.',
          requiresHumanReview: false,
        };
      }

      let matchedPositions = 0;
      for (let i = 0; i < expectedOrder.length; i += 1) {
        if (userOrder[i] === expectedOrder[i]) {
          matchedPositions += 1;
        }
      }

      const isCorrect = matchedPositions === expectedOrder.length;
      const scoreAwarded = Math.round((matchedPositions / expectedOrder.length) * 100);
      return {
        isCorrect,
        scoreAwarded,
        detectedErrorType: isCorrect ? null : fallbackError,
        feedbackAr: isCorrect
          ? 'ترتيب صحيح ومتسلسل بدقة!'
          : `تطابق ${matchedPositions} من أصل ${expectedOrder.length} مواضع في الترتيب. راجع التسلسل المنطقي.`,
        requiresHumanReview: false,
      };
    }

    case 'matching': {
      const correctPairs =
        answerKey.correctPairs && typeof answerKey.correctPairs === 'object'
          ? (answerKey.correctPairs as Record<string, string>)
          : {};
      const userPairs =
        submittedAnswer.pairs && typeof submittedAnswer.pairs === 'object'
          ? (submittedAnswer.pairs as Record<string, string>)
          : {};

      const keys = Object.keys(correctPairs);
      if (keys.length === 0) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: fallbackError,
          feedbackAr: 'مفتاح التوصيل غير مكتمل.',
          requiresHumanReview: false,
        };
      }

      let correctCount = 0;
      for (const k of keys) {
        if (String(userPairs[k] ?? '') === String(correctPairs[k])) {
          correctCount += 1;
        }
      }

      const isCorrect = correctCount === keys.length;
      const scoreAwarded = Math.round((correctCount / keys.length) * 100);
      return {
        isCorrect,
        scoreAwarded,
        detectedErrorType: isCorrect ? null : 'discrimination_error',
        feedbackAr: isCorrect
          ? 'تم توصيل جميع الأزواج بشكل صحيح!'
          : `تم توصيل ${correctCount} من أصل ${keys.length} أزواج بشكل صحيح.`,
        requiresHumanReview: false,
      };
    }

    case 'classification': {
      const correctMap =
        answerKey.correctCategories && typeof answerKey.correctCategories === 'object'
          ? (answerKey.correctCategories as Record<string, string>)
          : {};
      const userMap =
        submittedAnswer.classifications && typeof submittedAnswer.classifications === 'object'
          ? (submittedAnswer.classifications as Record<string, string>)
          : {};

      const items = Object.keys(correctMap);
      if (items.length === 0) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: fallbackError,
          feedbackAr: 'مفتاح التصنيف غير مكتمل.',
          requiresHumanReview: false,
        };
      }

      let correctCount = 0;
      for (const itemKey of items) {
        if (String(userMap[itemKey] ?? '') === String(correctMap[itemKey])) {
          correctCount += 1;
        }
      }

      const isCorrect = correctCount === items.length;
      const scoreAwarded = Math.round((correctCount / items.length) * 100);
      return {
        isCorrect,
        scoreAwarded,
        detectedErrorType: isCorrect ? null : 'discrimination_error',
        feedbackAr: isCorrect
          ? 'تصنيف دقيق لجميع العناصر!'
          : `صنّفت ${correctCount} من أصل ${items.length} عناصر في فئتها الصحيحة.`,
        requiresHumanReview: false,
      };
    }

    case 'short_answer':
    case 'text_analysis':
    case 'free_writing': {
      const text = String(submittedAnswer.text ?? '').trim();
      const normalized = normalizeArabicText(text, { strictOrthography: false });

      if (normalized.length < 3) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: 'prompt_reading_error',
          feedbackAr: 'الإجابة قصيرة جدًا؛ يرجى كتابة إجابة واضحة ومكتملة وفق المعايير.',
          requiresHumanReview: questionType === 'free_writing',
        };
      }

      const criteria = rubric?.criteria ?? [];
      if (criteria.length === 0) {
        return {
          isCorrect: false,
          scoreAwarded: 0,
          detectedErrorType: null,
          feedbackAr: 'تم استلام إجابتك المفتوحة وحفظها للمراجعة وفق معايير المعلم.',
          requiresHumanReview: true,
        };
      }

      let earned = 0;
      let totalMax = 0;
      const rubricBreakdown = criteria.map((criterion) => {
        totalMax += criterion.maxPoints;
        const keywords = criterion.keywords ?? [];
        const matched =
          keywords.length > 0
            ? keywords.some((kw) =>
                normalized.includes(normalizeArabicText(kw, { strictOrthography: false }))
              )
            : normalized.split(' ').length >= 6;
        const pointsAwarded = matched ? criterion.maxPoints : 0;
        earned += pointsAwarded;
        return {
          criterionName: criterion.name,
          matched,
          pointsAwarded,
          maxPoints: criterion.maxPoints,
        };
      });

      const pct = totalMax > 0 ? Math.round((earned / totalMax) * 100) : 0;
      const passingScore = rubric?.passingScore ?? 70;
      const requiresHumanReview =
        questionType === 'free_writing' || Boolean(rubric?.requiresHumanReview);
      const isCorrect = !requiresHumanReview && pct >= passingScore;

      return {
        isCorrect,
        scoreAwarded: pct,
        detectedErrorType: isCorrect || requiresHumanReview ? null : fallbackError,
        feedbackAr: requiresHumanReview
          ? `تقييم أولي وفق معايير الـ Rubric: ${pct}%. هذه الإجابة المفتوحة مُحوَّلة للمراجعة البشرية للاعتماد النهائي.`
          : isCorrect
          ? `إجابة موفّقة استوفت معايير التقييم الأساسية (${pct}%).`
          : `تحقق من استيفاء جميع عناصر الإجابة المطلوبة في معايير التصحيح (${pct}%).`,
        requiresHumanReview,
        rubricBreakdown,
      };
    }
  }
}
