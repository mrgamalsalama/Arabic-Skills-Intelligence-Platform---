import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BookOpen,
  FileText,
  Printer,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type { LongitudinalWritingPortfolioDto } from '../../shared/writingPortfolio.ts';

interface LongitudinalWritingPortfolioPanelProps {
  organizationId: number | null;
  studentUserId?: number | null;
  refreshKey?: number;
}

function formatDateAr(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

function statusLabelAr(status: 'pending_teacher_review' | 'approved' | 'needs_revision'): string {
  if (status === 'approved') return 'معتمد من المعلم';
  if (status === 'needs_revision') return 'للتحسين';
  return 'تقييم أولي';
}

export function LongitudinalWritingPortfolioPanel({
  organizationId,
  studentUserId = null,
  refreshKey = 0,
}: LongitudinalWritingPortfolioPanelProps) {
  const [portfolio, setPortfolio] = useState<LongitudinalWritingPortfolioDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getWritingPortfolio({
        organizationId,
        studentUserId,
      });
      setPortfolio(res.portfolio);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر تحميل ملف تطور الكتابة الممتد.'
      );
    } finally {
      setLoading(false);
    }
  }, [organizationId, studentUserId]);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio, refreshKey]);

  const handlePrintPortfolio = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 flex items-center justify-between gap-4">
        <div className="flex items-start gap-2.5 text-sm text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadPortfolio()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-800 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  if (!portfolio || portfolio.totalSubmissions === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-200 text-[#0F5C5C] mx-auto flex items-center justify-center">
          <FileText className="w-6 h-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-slate-900">
          ملف تطور الكتابة الممتد جاهز لتوثيق أعمالك
        </h3>
        <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
          {portfolio?.summaryHeadlineAr ??
            'ابدأ بأول نص في ورشة الكتابة ليتكوّن ملف تطور الكتابة الممتد تلقائيًا عبر الفصل الدراسي.'}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Portfolio Header & Print Action */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#0F5C5C]">
              ملف تطور الكتابة الممتد (Longitudinal Writing Portfolio)
              {portfolio.gradeLevel ? ` · الصف ${portfolio.gradeLevel}` : ''}
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900">
              {portfolio.studentName}
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              {portfolio.summaryHeadlineAr}
            </p>
          </div>

          <div className="flex items-center gap-2 print:hidden shrink-0">
            <button
              type="button"
              onClick={() => void loadPortfolio()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPortfolio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0c4a4a] rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة ملف التطور (A4 / PDF)</span>
            </button>
          </div>
        </div>

        {/* 4 Summary KPI Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2 border-t border-slate-100">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>الأعمال الموثّقة</span>
              <BookOpen className="w-4 h-4 text-[#0F5C5C]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
              {portfolio.totalSubmissions}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              معتمد من المعلم: {portfolio.approvedSubmissionsCount}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200">
            <div className="flex items-center justify-between text-xs text-[#0F5C5C]">
              <span>درجة أحدث نص</span>
              <Award className="w-4 h-4" />
            </div>
            <div className="font-display text-2xl font-bold text-[#0F5C5C] tabular-nums mt-1.5">
              {portfolio.latestScore ?? '—'}
              <span className="text-xs font-medium text-slate-500"> / 100</span>
            </div>
            <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
              المتوسط العام: {portfolio.averageScore ?? '—'}/100
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>التطوّر منذ أول نص</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div
              className={`font-display text-2xl font-bold tabular-nums mt-1.5 inline-flex items-center gap-1 ${
                (portfolio.scoreGrowthDelta ?? 0) >= 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {portfolio.scoreGrowthDelta !== null ? (
                <>
                  <span>
                    {portfolio.scoreGrowthDelta >= 0 ? '+' : ''}
                    {portfolio.scoreGrowthDelta}
                  </span>
                  {portfolio.scoreGrowthDelta >= 0 ? (
                    <ArrowUpRight className="w-5 h-5" />
                  ) : (
                    <ArrowDownRight className="w-5 h-5" />
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              تطوّر طول النص:{' '}
              {portfolio.wordCountGrowthDelta !== null
                ? `${portfolio.wordCountGrowthDelta >= 0 ? '+' : ''}${portfolio.wordCountGrowthDelta} كلمة`
                : '—'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>نقطة القوة والأولوية</span>
              <Target className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-xs font-bold text-emerald-800 mt-1.5 truncate">
              قوة: {portfolio.strongestCriterionAr ?? '—'}
            </div>
            <div className="text-xs font-medium text-amber-800 mt-1 truncate">
              أولوية: {portfolio.primaryGrowthAreaAr ?? '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Score Progression Chart Across Submissions */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              مسار تطور الدرجة عبر الفصل الدراسي
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              مقارنة زمنية لجميع النصوص المسجّلة مع عدد الكلمات والتنوّع المعجمي لكل نص
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {portfolio.timeline.length} عمل كتابي مرتّب زمنيًا
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {portfolio.timeline.map((pt) => {
            const barHeightPct = Math.max(12, Math.min(100, pt.score));
            const barColor =
              pt.score >= 85
                ? 'bg-emerald-600'
                : pt.score >= 70
                  ? 'bg-[#0F5C5C]'
                  : 'bg-amber-500';
            return (
              <div
                key={pt.submissionId}
                className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#0F5C5C] tabular-nums">
                    نص #{pt.index}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {formatDateAr(pt.dateIso)}
                  </span>
                </div>

                <div>
                  <div className="text-xs font-bold text-slate-900 line-clamp-1">
                    {pt.promptTitle}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{pt.genreLabelAr}</div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-bold text-slate-900">{pt.score}/100</span>
                    <span className="text-[11px] text-slate-500">{statusLabelAr(pt.status)}</span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${barHeightPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>{pt.wordCount} كلمة</span>
                    <span>تنوّع معجمي {pt.lexicalDiversityPct}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5-Criterion Rubric Evolution */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900">
            تطوّر معايير الكتابة الخمسة (أول نص مقابل أحدث نص)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            يرصد أين تحقّق النمو الأكبر عبر المعايير الخمسة المعتمدة (كل معيار من ٢٠ درجة)
          </p>
        </div>

        <div className="space-y-3">
          {portfolio.criterionTrajectories.map((crit) => {
            const latestPct =
              crit.maxScore > 0 ? Math.min(100, Math.round((crit.latestScore / crit.maxScore) * 100)) : 0;
            const firstPct =
              crit.maxScore > 0 ? Math.min(100, Math.round((crit.firstScore / crit.maxScore) * 100)) : 0;
            const deltaColor =
              crit.delta > 0
                ? 'text-emerald-700'
                : crit.delta < 0
                  ? 'text-amber-700'
                  : 'text-slate-500';

            return (
              <div
                key={crit.key}
                className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{crit.labelAr}</span>
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="text-slate-500">
                      أول نص: <strong className="text-slate-700">{crit.firstScore}</strong>/{crit.maxScore}
                    </span>
                    <span className="text-slate-500">
                      أحدث نص: <strong className="text-[#0F5C5C]">{crit.latestScore}</strong>/{crit.maxScore}
                    </span>
                    <span className="text-slate-500">
                      المتوسط: <strong className="text-slate-700">{crit.averageScore}</strong>
                    </span>
                    <span className={`font-bold ${deltaColor}`}>
                      {crit.delta > 0 ? `+${crit.delta}` : crit.delta}
                    </span>
                  </div>
                </div>

                <div className="relative h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="absolute inset-y-0 right-0 bg-[#0F5C5C] rounded-full transition-all"
                    style={{ width: `${latestPct}%` }}
                  />
                  {portfolio.totalSubmissions >= 2 && (
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60"
                      style={{ right: `${firstPct}%` }}
                      title={`مستوى أول نص: ${crit.firstScore}/${crit.maxScore}`}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Side-by-Side Before vs After Comparison */}
      {portfolio.comparisonPair && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0F5C5C]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                مقارنة «قبل وبعد» — المسودة الأولى مقابل أحدث عمل كتابي
              </h3>
            </div>
            <span className="text-xs text-slate-500">
              شاهد أثر التدريب المستمر على جودة التعبير والربط
            </span>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {/* First Draft */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    نقطة الانطلاق · أول نص موثّق
                  </div>
                  <div className="font-display text-sm font-bold text-slate-900 mt-0.5">
                    {portfolio.comparisonPair.first.promptTitle}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {formatDateAr(portfolio.comparisonPair.first.createdAt)} ·{' '}
                    {portfolio.comparisonPair.first.wordCount} كلمة
                  </div>
                </div>
                <div className="font-display text-lg font-bold text-slate-700 tabular-nums shrink-0">
                  {portfolio.comparisonPair.first.effectiveScore}/100
                </div>
              </div>
              <p className="text-sm text-slate-700 leading-8 whitespace-pre-wrap">
                {portfolio.comparisonPair.first.draftText}
              </p>
            </div>

            {/* Latest Draft */}
            <div className="p-4 rounded-xl bg-teal-50/40 border border-teal-200 space-y-3">
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-teal-200/70">
                <div>
                  <div className="text-[11px] font-semibold text-[#0F5C5C]">
                    الأداء الأحدث · آخر نص موثّق
                  </div>
                  <div className="font-display text-sm font-bold text-slate-900 mt-0.5">
                    {portfolio.comparisonPair.latest.promptTitle}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                    {formatDateAr(portfolio.comparisonPair.latest.createdAt)} ·{' '}
                    {portfolio.comparisonPair.latest.wordCount} كلمة
                  </div>
                </div>
                <div className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums shrink-0">
                  {portfolio.comparisonPair.latest.effectiveScore}/100
                </div>
              </div>
              <p className="text-sm text-slate-800 leading-8 whitespace-pre-wrap">
                {portfolio.comparisonPair.latest.draftText}
              </p>
              {portfolio.comparisonPair.latest.teacherFeedbackAr && (
                <div className="pt-2.5 border-t border-teal-200/70 text-xs text-slate-700">
                  <span className="font-bold text-[#0F5C5C]">ملاحظة المعلم: </span>
                  {portfolio.comparisonPair.latest.teacherFeedbackAr}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
