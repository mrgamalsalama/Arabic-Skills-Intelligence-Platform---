// ============================================================================
// Bundle 3 — Pillar 2: Longitudinal Writing Portfolio Analytics Engine
// Computes multi-submission growth deltas, 5-criterion trajectories, and before/after pairs
// ============================================================================

import { WRITING_RUBRIC_CRITERIA } from './arabicWriting.ts';

export interface WritingPortfolioSubmissionInput {
  id: number;
  promptTitle: string;
  genreLabelAr: string;
  draftText: string;
  wordCount: number;
  lexicalDiversityPct: number;
  status: 'pending_teacher_review' | 'approved' | 'needs_revision';
  effectiveScore: number; // teacherApprovedScore ?? aiPreliminaryScore
  criteriaScores: Record<string, number>; // 5 rubric dimensions (each / 20)
  teacherFeedbackAr: string | null;
  createdAt: string;
}

export interface WritingCriterionTrajectoryDto {
  key: string;
  labelAr: string;
  maxScore: number;
  firstScore: number;
  latestScore: number;
  averageScore: number;
  delta: number;
}

export interface WritingPortfolioTimelinePointDto {
  submissionId: number;
  index: number;
  promptTitle: string;
  genreLabelAr: string;
  dateIso: string;
  score: number;
  wordCount: number;
  lexicalDiversityPct: number;
  status: 'pending_teacher_review' | 'approved' | 'needs_revision';
}

export interface LongitudinalWritingPortfolioDto {
  studentName: string;
  gradeLevel: number | null;
  totalSubmissions: number;
  approvedSubmissionsCount: number;
  firstScore: number | null;
  latestScore: number | null;
  scoreGrowthDelta: number | null;
  averageScore: number | null;
  wordCountGrowthDelta: number | null;
  strongestCriterionAr: string | null;
  primaryGrowthAreaAr: string | null;
  summaryHeadlineAr: string;
  timeline: WritingPortfolioTimelinePointDto[];
  criterionTrajectories: WritingCriterionTrajectoryDto[];
  comparisonPair: {
    first: WritingPortfolioSubmissionInput;
    latest: WritingPortfolioSubmissionInput;
  } | null;
}

export function buildLongitudinalWritingPortfolio(params: {
  studentName: string;
  gradeLevel: number | null;
  submissions: WritingPortfolioSubmissionInput[];
}): LongitudinalWritingPortfolioDto {
  const sorted = [...params.submissions].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  if (sorted.length === 0) {
    return {
      studentName: params.studentName,
      gradeLevel: params.gradeLevel,
      totalSubmissions: 0,
      approvedSubmissionsCount: 0,
      firstScore: null,
      latestScore: null,
      scoreGrowthDelta: null,
      averageScore: null,
      wordCountGrowthDelta: null,
      strongestCriterionAr: null,
      primaryGrowthAreaAr: null,
      summaryHeadlineAr: 'ابدأ بأول نص في ورشة الكتابة ليتكوّن ملف تطور الكتابة الممتد تلقائيًا.',
      timeline: [],
      criterionTrajectories: [],
      comparisonPair: null,
    };
  }

  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const approvedCount = sorted.filter((s) => s.status === 'approved').length;
  const avgScore = Math.round(
    sorted.reduce((sum, s) => sum + s.effectiveScore, 0) / sorted.length
  );
  const scoreGrowthDelta = sorted.length >= 2 ? latest.effectiveScore - first.effectiveScore : 0;
  const wordCountGrowthDelta = sorted.length >= 2 ? latest.wordCount - first.wordCount : 0;

  const timeline: WritingPortfolioTimelinePointDto[] = sorted.map((s, idx) => ({
    submissionId: s.id,
    index: idx + 1,
    promptTitle: s.promptTitle,
    genreLabelAr: s.genreLabelAr,
    dateIso: s.createdAt,
    score: s.effectiveScore,
    wordCount: s.wordCount,
    lexicalDiversityPct: s.lexicalDiversityPct,
    status: s.status,
  }));

  const criterionTrajectories: WritingCriterionTrajectoryDto[] = WRITING_RUBRIC_CRITERIA.map(
    (crit) => {
      const firstScore = Number(first.criteriaScores[crit.key] ?? 0);
      const latestScore = Number(latest.criteriaScores[crit.key] ?? 0);
      const avg = Math.round(
        (sorted.reduce((sum, s) => sum + Number(s.criteriaScores[crit.key] ?? 0), 0) /
          sorted.length) *
          10
      ) / 10;
      return {
        key: crit.key,
        labelAr: crit.titleAr,
        maxScore: crit.maxScore,
        firstScore,
        latestScore,
        averageScore: avg,
        delta: Math.round((latestScore - firstScore) * 10) / 10,
      };
    }
  );

  const byLatestDesc = [...criterionTrajectories].sort((a, b) => b.latestScore - a.latestScore);
  const strongest = byLatestDesc[0] ?? null;
  const weakest = byLatestDesc[byLatestDesc.length - 1] ?? null;

  let summaryHeadlineAr: string;
  if (sorted.length === 1) {
    summaryHeadlineAr = `تم توثيق أول عمل كتابي بدرجة ${latest.effectiveScore}/100 — كتابة نصّ ثانٍ ستفعّل منحنى النمو والمقارنة التطورية.`;
  } else if (scoreGrowthDelta >= 8) {
    summaryHeadlineAr = `تطوّر كتابي لافت بمقدار +${scoreGrowthDelta} نقطة عبر ${sorted.length} نصوص، مع تميّز واضح في «${strongest?.labelAr ?? 'التعبير'}».`;
  } else if (scoreGrowthDelta >= 0) {
    summaryHeadlineAr = `تقدّم مستقر (+${scoreGrowthDelta} نقطة) عبر ${sorted.length} نصوص؛ التركيز القادم على «${weakest?.labelAr ?? 'التنظيم'}» سيرفع الدرجة بسرعة.`;
  } else {
    summaryHeadlineAr = `متوسط الأداء ${avgScore}/100 عبر ${sorted.length} نصوص؛ نوصي بمراجعة «${weakest?.labelAr ?? 'اللغة والإملاء'}» ومقارنة النص الأحدث بأفضل مسودة سابقة.`;
  }

  return {
    studentName: params.studentName,
    gradeLevel: params.gradeLevel,
    totalSubmissions: sorted.length,
    approvedSubmissionsCount: approvedCount,
    firstScore: first.effectiveScore,
    latestScore: latest.effectiveScore,
    scoreGrowthDelta,
    averageScore: avgScore,
    wordCountGrowthDelta,
    strongestCriterionAr: strongest?.labelAr ?? null,
    primaryGrowthAreaAr: weakest?.labelAr ?? null,
    summaryHeadlineAr,
    timeline,
    criterionTrajectories,
    comparisonPair: sorted.length >= 2 ? { first, latest } : null,
  };
}
