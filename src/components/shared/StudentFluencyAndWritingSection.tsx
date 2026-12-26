import { useState } from 'react';
import { BookOpenCheck, FileText, Mic, TrendingUp } from 'lucide-react';
import type { StudentHolisticImpactDto } from '../../shared/types.ts';

interface StudentFluencyAndWritingSectionProps {
  impact: StudentHolisticImpactDto;
  compact?: boolean;
}

function formatDateShortAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function StudentFluencyAndWritingSection({
  impact,
  compact = false,
}: StudentFluencyAndWritingSectionProps) {
  const [showFullDrafts, setShowFullDrafts] = useState(false);
  const { oralFluency, writingPortfolio } = impact;

  const statusTone =
    oralFluency.benchmarkStatus === 'above_benchmark'
      ? 'text-[#15803D]'
      : oralFluency.benchmarkStatus === 'on_benchmark'
      ? 'text-[#0F5C5C]'
      : oralFluency.benchmarkStatus === 'needs_support'
      ? 'text-[#B45309]'
      : 'text-slate-500';

  return (
    <div className={compact ? 'space-y-5' : 'grid lg:grid-cols-2 gap-6'}>
      {/* 1. Oral Reading Fluency (WCPM) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C]">
              <Mic className="w-4 h-4" />
              <span>الطلاقة القرائية الجهرية (WCPM)</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {oralFluency.stageLabelAr} · المعيار التأسيسي الأولي:{' '}
              <strong className="text-slate-700 tabular-nums">
                {oralFluency.stageBenchmarkWcpm} كلمة/دقيقة
              </strong>
            </p>
          </div>
          {oralFluency.totalAttempts > 0 && (
            <span className={`text-xs font-semibold ${statusTone} shrink-0`}>
              {oralFluency.benchmarkLabelAr}
            </span>
          )}
        </div>

        {oralFluency.totalAttempts === 0 ? (
          <p className="text-xs text-slate-500 leading-relaxed bg-[#F7F9FA] border border-slate-200/80 rounded-lg p-3.5">
            لم تُسجَّل قراءات جهرية بعد لهذا الطالب داخل المؤسسة. فور إنجاز أول تمرين في مختبر
            الطلاقة القرائية ستظهر سرعة القراءة (WCPM) ودقة النطق هنا تلقائيًا.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-[11px] text-slate-500">أحدث سرعة</div>
                <div className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums mt-0.5">
                  {oralFluency.latestWcpm}{' '}
                  <span className="text-[11px] font-normal text-slate-500">WCPM</span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-[11px] text-slate-500">أعلى سرعة</div>
                <div className="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {oralFluency.bestWcpm}
                  {oralFluency.wcpmGrowthDelta !== null && (
                    <span
                      className={`text-[11px] font-semibold mr-1.5 ${
                        oralFluency.wcpmGrowthDelta >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                      }`}
                    >
                      ({oralFluency.wcpmGrowthDelta >= 0 ? '+' : ''}
                      {oralFluency.wcpmGrowthDelta})
                    </span>
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-[11px] text-slate-500">دقة النطق</div>
                <div className="font-display text-lg font-bold text-[#0369A1] tabular-nums mt-0.5">
                  {oralFluency.latestAccuracyPct}%
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-lg">
              {oralFluency.recentAttempts.slice(0, compact ? 3 : 4).map((att) => (
                <div
                  key={att.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{att.passageTitleAr}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {formatDateShortAr(att.createdAt)} · حذف {att.omittedCount} · إبدال{' '}
                      {att.substitutedCount}
                    </div>
                  </div>
                  <div className="text-left shrink-0 tabular-nums">
                    <div className="font-mono font-bold text-slate-900">{att.wcpm} WCPM</div>
                    <div className="text-[11px] text-slate-500">دقة {att.accuracyPct}%</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <p className="text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
          {oralFluency.disclaimerAr}
        </p>
      </section>

      {/* 2. Longitudinal Writing Portfolio + First vs Latest Draft Comparison */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C]">
              <FileText className="w-4 h-4" />
              <span>ملف التطور الكتابي الممتد</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              إجمالي المسودات: {writingPortfolio.totalSubmissions} · المعتمدة:{' '}
              {writingPortfolio.approvedSubmissionsCount}
            </p>
          </div>
          {writingPortfolio.latestScore !== null && (
            <div className="text-left shrink-0 tabular-nums">
              <div className="font-display text-lg font-bold text-slate-900">
                {writingPortfolio.latestScore}/100
              </div>
              {writingPortfolio.scoreGrowthDelta !== null && writingPortfolio.totalSubmissions >= 2 && (
                <div
                  className={`text-[11px] font-semibold flex items-center justify-end gap-0.5 ${
                    writingPortfolio.scoreGrowthDelta >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                  }`}
                >
                  <TrendingUp className="w-3 h-3" />
                  <span>
                    {writingPortfolio.scoreGrowthDelta >= 0 ? '+' : ''}
                    {writingPortfolio.scoreGrowthDelta} نقطة
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {writingPortfolio.totalSubmissions === 0 ? (
          <p className="text-xs text-slate-500 leading-relaxed bg-[#F7F9FA] border border-slate-200/80 rounded-lg p-3.5">
            {writingPortfolio.summaryHeadlineAr}
          </p>
        ) : (
          <>
            <p className="text-xs text-slate-700 leading-relaxed bg-[#F7F9FA] border border-slate-200/80 rounded-lg p-3">
              {writingPortfolio.summaryHeadlineAr}
            </p>

            {/* 5-Criterion Rubric Trajectory */}
            {writingPortfolio.criterionTrajectories.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                {writingPortfolio.criterionTrajectories.map((crit) => (
                  <div
                    key={crit.key}
                    className="px-2.5 py-2 rounded-lg border border-slate-200/80 bg-white"
                  >
                    <div className="text-slate-600 truncate">{crit.labelAr}</div>
                    <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                      {crit.latestScore}/{crit.maxScore}
                      {writingPortfolio.totalSubmissions >= 2 && (
                        <span
                          className={`mr-1 font-normal ${
                            crit.delta >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                          }`}
                        >
                          ({crit.delta >= 0 ? '+' : ''}
                          {crit.delta})
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* First Draft vs Latest Draft Side-by-Side Comparison */}
            {writingPortfolio.comparisonPair ? (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <BookOpenCheck className="w-3.5 h-3.5 text-[#0F5C5C]" />
                    <span>مقارنة المسودة الأولى مقابل الأحدث</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFullDrafts((v) => !v)}
                    className="text-[11px] font-semibold text-[#0F5C5C] hover:underline cursor-pointer"
                  >
                    {showFullDrafts ? 'عرض مختصر' : 'عرض النص كاملًا'}
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  {/* First Draft */}
                  <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span className="font-semibold text-slate-700">المسودة الأولى</span>
                      <span>
                        {writingPortfolio.comparisonPair.first.effectiveScore}/100 ·{' '}
                        {writingPortfolio.comparisonPair.first.wordCount} كلمة
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {writingPortfolio.comparisonPair.first.promptTitle} ·{' '}
                      {formatDateShortAr(writingPortfolio.comparisonPair.first.createdAt)}
                    </div>
                    <p
                      className={`text-slate-700 leading-relaxed whitespace-pre-line ${
                        showFullDrafts ? '' : 'line-clamp-4'
                      }`}
                    >
                      {writingPortfolio.comparisonPair.first.draftText}
                    </p>
                  </div>

                  {/* Latest Draft */}
                  <div className="p-3 rounded-lg bg-teal-50/35 border border-teal-200/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span className="font-semibold text-[#0F5C5C]">المسودة الأحدث</span>
                      <span className="font-semibold text-[#0F5C5C]">
                        {writingPortfolio.comparisonPair.latest.effectiveScore}/100 ·{' '}
                        {writingPortfolio.comparisonPair.latest.wordCount} كلمة
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {writingPortfolio.comparisonPair.latest.promptTitle} ·{' '}
                      {formatDateShortAr(writingPortfolio.comparisonPair.latest.createdAt)}
                    </div>
                    <p
                      className={`text-slate-800 leading-relaxed whitespace-pre-line ${
                        showFullDrafts ? '' : 'line-clamp-4'
                      }`}
                    >
                      {writingPortfolio.comparisonPair.latest.draftText}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                تتوفر حاليًا مسودة واحدة — عند كتابة مسودة ثانية ستظهر مقارنة المسودة الأولى مقابل
                الأحدث جنبًا إلى جنب تلقائيًا.
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
