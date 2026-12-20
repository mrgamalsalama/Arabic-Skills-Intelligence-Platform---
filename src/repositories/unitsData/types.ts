import type { ErrorType, QuestionType } from '../../shared/questions.ts';
import type { CognitiveLevel, GrammarTier, TrackType } from '../../shared/skills.ts';

export interface SeedOption {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType?: ErrorType | null;
  feedbackText?: string | null;
}

export interface SeedQuestion {
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string;
  expectedErrorType: ErrorType;
  hintsJson: string[];
  gradeBand: '1-3' | '4-6' | '7-9' | '10-12';
  options?: SeedOption[];
}

export interface SeedMicroSkill {
  skillCode: string;
  microSkillTag: string;
  unitOrder: number;
  title: string;
  description: string;
  cognitiveLevel: CognitiveLevel;
  isUnitMasteryExam: boolean;
  explanationContent: string;
  learningObjectives: string[];
  commonErrors: string[];
  questions: SeedQuestion[];
}

export interface SeedUnitDefinition {
  subjectCode: string; // e.g., 'GR' | 'SP'
  unitCode: string;
  title: string;
  subtitle: string;
  description: string;
  trackType: TrackType;
  grammarTier: GrammarTier | null;
  minGrade: number;
  maxGrade: number;
  sortOrder: number;
  microSkills: readonly SeedMicroSkill[];
}

/**
 * Concise, type-safe helper for building high-quality Arabic MCQ questions
 * with full distractor error diagnosis and encouraging feedback.
 */
export function mcq(params: {
  q: string;
  diff?: number;
  band?: '1-3' | '4-6' | '7-9' | '10-12';
  err?: ErrorType;
  exp: string;
  ok: string;
  hints: [string, string];
  correct: 'A' | 'B' | 'C' | 'D';
  opts: [
    [string, string, (ErrorType | null)?],
    [string, string, (ErrorType | null)?],
    [string, string, (ErrorType | null)?],
    [string, string, (ErrorType | null)?],
  ];
}): SeedQuestion {
  const keys = ['A', 'B', 'C', 'D'] as const;
  return {
    questionText: params.q,
    questionType: 'mcq',
    difficultyLevel: params.diff ?? 1,
    answerKeyJson: { correctOptionKey: params.correct },
    explanation: params.exp,
    rationaleCorrect: params.ok,
    expectedErrorType: params.err ?? 'rule_application',
    hintsJson: params.hints,
    gradeBand: params.band ?? '4-6',
    options: keys.map((key, idx) => {
      const [text, fb, distractorErr] = params.opts[idx];
      const isCorrect = key === params.correct;
      return {
        optionKey: key,
        optionText: text,
        isCorrect,
        distractorErrorType: isCorrect ? null : distractorErr ?? params.err ?? 'rule_application',
        feedbackText: fb,
      };
    }),
  };
}

/**
 * Concise helper for Arabic True/False diagnostic questions.
 */
export function tf(params: {
  q: string;
  isTrue: boolean;
  diff?: number;
  band?: '1-3' | '4-6' | '7-9' | '10-12';
  err?: ErrorType;
  exp: string;
  ok: string;
  wrongFb: string;
  hints: [string, string];
}): SeedQuestion {
  const correctKey = params.isTrue ? 'true' : 'false';
  return {
    questionText: params.q,
    questionType: 'true_false',
    difficultyLevel: params.diff ?? 2,
    answerKeyJson: { correctOptionKey: correctKey },
    explanation: params.exp,
    rationaleCorrect: params.ok,
    expectedErrorType: params.err ?? 'rule_application',
    hintsJson: params.hints,
    gradeBand: params.band ?? '4-6',
    options: [
      {
        optionKey: 'true',
        optionText: 'عبارة صحيحة',
        isCorrect: params.isTrue,
        distractorErrorType: params.isTrue ? null : params.err ?? 'rule_application',
        feedbackText: params.isTrue ? params.ok : params.wrongFb,
      },
      {
        optionKey: 'false',
        optionText: 'عبارة خاطئة',
        isCorrect: !params.isTrue,
        distractorErrorType: !params.isTrue ? null : params.err ?? 'rule_application',
        feedbackText: !params.isTrue ? params.ok : params.wrongFb,
      },
    ],
  };
}
