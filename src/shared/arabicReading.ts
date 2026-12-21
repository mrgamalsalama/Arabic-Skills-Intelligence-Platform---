export type TashkeelDisplayMode = 'full' | 'partial' | 'none';

export interface ReadingGlossaryEntry {
  term: string;
  meaningAr: string;
  rootAr?: string;
  exampleAr?: string;
}

export interface ReadingSentenceItem {
  id: string; // e.g. "S1", "S2"
  vocalizedText: string;
}

export type ReadingQuestionKind = 'literal' | 'inferential' | 'evidence_highlight';

export interface ReadingQuestionDefinition {
  id: string;
  kind: ReadingQuestionKind;
  prompt: string;
  // For 'literal' and 'inferential' MCQ questions:
  options?: Array<{ key: string; text: string }>;
  correctKey?: string;
  // For 'evidence_highlight' ("ظلّل الدليل داخل النص") questions:
  expectedSentenceIds?: string[];
  explanation: string;
}

export interface StudentSafeReadingQuestion {
  id: string;
  kind: ReadingQuestionKind;
  prompt: string;
  options?: Array<{ key: string; text: string }>;
}

export interface GlossaryToken {
  text: string;
  glossaryEntry: ReadingGlossaryEntry | null;
}

export interface ReadingEvaluationResult {
  accuracyPercent: number;
  correctCount: number;
  totalQuestions: number;
  readingWpm: number;
  questionResults: Array<{
    questionId: string;
    kind: ReadingQuestionKind;
    prompt: string;
    isCorrect: boolean;
    submittedAnswer: string | string[];
    expectedAnswer: string | string[];
    explanation: string;
  }>;
}

const ALL_DIACRITICS_REGEX = /[\u064B-\u065F\u0670]/g;
const ARABIC_LETTER_REGEX = /[\u0621-\u063A\u0641-\u064A]/;
const DIACRITIC_CHAR_REGEX = /[\u064B-\u065F\u0670]/;
const SHADDA_OR_TANWEEN_REGEX = /[\u064B\u064C\u064D\u0651]/;

export function stripAllTashkeel(text: string): string {
  return text.replace(ALL_DIACRITICS_REGEX, '');
}

/**
 * Normalizes an Arabic word for contextual glossary matching regardless of
 * whether the reader is currently viewing full, partial, or unvocalized text.
 */
export function normalizeArabicLookupTerm(word: string): string {
  return stripAllTashkeel(word)
    .replace(/[^\u0621-\u064A]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/^ال(?=.{3,})/, '')
    .trim();
}

/**
 * Progressive Arabic Tashkeel Engine:
 * - 'full': keeps all classical Arabic diacritics intact.
 * - 'partial': keeps grammatical case endings (الإعراب) on the LAST Arabic letter of each word,
 *   plus shadda (ّ) and tanween (ً ٌ ٍ) wherever they occur, while stripping internal medial
 *   harakat (fatha/damma/kasra/sukun) to train progressive reading fluency.
 * - 'none': strips all diacritical marks completely.
 */
export function applyTashkeelMode(vocalizedText: string, mode: TashkeelDisplayMode): string {
  if (mode === 'full') return vocalizedText;
  if (mode === 'none') return stripAllTashkeel(vocalizedText);

  // Partial vocalization word-by-word preserving whitespace & punctuation
  return vocalizedText.replace(/[\u0621-\u065F\u0670]+/g, (word) => {
    const chars = Array.from(word);
    let lastLetterIdx = -1;
    for (let i = chars.length - 1; i >= 0; i -= 1) {
      if (ARABIC_LETTER_REGEX.test(chars[i])) {
        lastLetterIdx = i;
        break;
      }
    }
    if (lastLetterIdx === -1) return word;

    const out: string[] = [];
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (!DIACRITIC_CHAR_REGEX.test(ch)) {
        out.push(ch);
        continue;
      }
      // Keep ALL diacritics attached after the final letter of the word (علامة الإعراب)
      if (i > lastLetterIdx) {
        out.push(ch);
        continue;
      }
      // Keep shadda & tanween inside the word because they disambiguate morphology/meaning
      if (SHADDA_OR_TANWEEN_REGEX.test(ch)) {
        out.push(ch);
      }
    }
    return out.join('');
  });
}

/**
 * Splits a rendered Arabic sentence into display tokens and attaches matching
 * contextual glossary entries so students can tap any highlighted vocabulary word.
 */
export function tokenizeSentenceForGlossary(
  renderedSentence: string,
  glossary: ReadingGlossaryEntry[]
): GlossaryToken[] {
  const lookup = new Map<string, ReadingGlossaryEntry>();
  for (const entry of glossary) {
    const exactKey = stripAllTashkeel(entry.term).replace(/[^\u0621-\u064A]/g, '');
    if (exactKey) lookup.set(exactKey, entry);
    const normKey = normalizeArabicLookupTerm(entry.term);
    if (normKey && !lookup.has(normKey)) {
      lookup.set(normKey, entry);
    }
  }

  // Split keeping whitespace and punctuation tokens intact
  const parts = renderedSentence.split(/(\s+|[.,،؛:!؟()«»"'\-—])/g).filter((p) => p.length > 0);
  return parts.map((part) => {
    const cleaned = stripAllTashkeel(part).replace(/[^\u0621-\u064A]/g, '');
    if (!cleaned) {
      return { text: part, glossaryEntry: null };
    }
    const direct = lookup.get(cleaned) ?? lookup.get(normalizeArabicLookupTerm(part)) ?? null;
    if (direct) {
      return { text: part, glossaryEntry: direct };
    }
    // Check common single-letter Arabic prefixes (و، ف، ب، ل، ك)
    if (cleaned.length >= 4 && /^[وفبلك]/.test(cleaned)) {
      const withoutPrefix = cleaned.slice(1);
      const prefixedMatch =
        lookup.get(withoutPrefix) ?? lookup.get(normalizeArabicLookupTerm(withoutPrefix)) ?? null;
      if (prefixedMatch) {
        return { text: part, glossaryEntry: prefixedMatch };
      }
    }
    return { text: part, glossaryEntry: null };
  });
}

/**
 * Deterministic grading engine for Interactive Reading Comprehension +
 * "ظلّل الدليل داخل النص" (Evidence Highlighting).
 */
export function evaluateReadingAttempt(input: {
  questions: ReadingQuestionDefinition[];
  submittedMcqAnswers: Record<string, string>;
  submittedEvidenceByQuestion: Record<string, string[]>;
  passageWordCount: number;
  readingSeconds: number;
}): ReadingEvaluationResult {
  let correctCount = 0;
  const questionResults: ReadingEvaluationResult['questionResults'] = [];

  for (const q of input.questions) {
    if (q.kind === 'evidence_highlight') {
      const expected = [...new Set(q.expectedSentenceIds ?? [])].sort();
      const submitted = [...new Set(input.submittedEvidenceByQuestion[q.id] ?? [])].sort();
      // Exact match OR student highlighted every expected evidence sentence without over-selecting > expected+1
      const allExpectedSelected =
        expected.length > 0 && expected.every((id) => submitted.includes(id));
      const noExcessNoise = submitted.length === expected.length;
      const isCorrect = allExpectedSelected && noExcessNoise;
      if (isCorrect) correctCount += 1;

      questionResults.push({
        questionId: q.id,
        kind: q.kind,
        prompt: q.prompt,
        isCorrect,
        submittedAnswer: submitted,
        expectedAnswer: expected,
        explanation: q.explanation,
      });
    } else {
      const submittedKey = String(input.submittedMcqAnswers[q.id] ?? '').trim();
      const expectedKey = String(q.correctKey ?? '').trim();
      const isCorrect = Boolean(submittedKey) && submittedKey === expectedKey;
      if (isCorrect) correctCount += 1;

      questionResults.push({
        questionId: q.id,
        kind: q.kind,
        prompt: q.prompt,
        isCorrect,
        submittedAnswer: submittedKey,
        expectedAnswer: expectedKey,
        explanation: q.explanation,
      });
    }
  }

  const totalQuestions = input.questions.length;
  const accuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const clampedSeconds = Math.max(10, Math.min(3600, Math.round(input.readingSeconds || 30)));
  const readingWpm = Math.max(
    1,
    Math.round((Math.max(1, input.passageWordCount) / clampedSeconds) * 60)
  );

  return {
    accuracyPercent,
    correctCount,
    totalQuestions,
    readingWpm,
    questionResults,
  };
}
