import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CalendarDays,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Printer,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { apiClient, type ParentWeeklyDigestApiClientDto } from '../../lib/apiClient.ts';

interface ParentWeeklyDigestCardProps {
  organizationId: number;
  studentId: number;
}

export function ParentWeeklyDigestCard({
  organizationId,
  studentId,
}: ParentWeeklyDigestCardProps) {
  const [data, setData] = useState<ParentWeeklyDigestApiClientDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});

  const loadDigest = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCheckedSteps({});
    try {
      const res = await apiClient.getParentWeeklyDigest(organizationId, studentId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بطاقة التقدّم الأسبوعية.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, studentId]);

  useEffect(() => {
    void loadDigest();
  }, [loadDigest]);

  const toggleStep = (stepNumber: number) => {
    setCheckedSteps((prev) => ({ ...prev, [stepNumber]: !prev[stepNumber] }));
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse">
        <div className="h-5 w-52 bg-slate-100 rounded" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 bg-slate-50 rounded-lg" />
          ))}
        </div>
        <div className="h-32 bg-slate-50 rounded-lg" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900">
        {error ?? 'تعذّر عرض البطاقة الأسبوعية حاليًا.'}
      </div>
    );
  }

  const { digest } = data;
  const completedStepsCount = Object.values(checkedSteps).filter(Boolean).length;

  return (
    <section className="print-sheet-target bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header Strip */}
      <div className="p-5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <CalendarDays className="w-4 h-4" />
            <span>بطاقة التقدّم الأسبوعية وخطة الدعم المنزلي</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600 tabular-nums">{digest.weekRangeLabelAr}</span>
          </div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            {digest.headlineAr}
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            {digest.encouragementNoteAr}
          </p>
          <p className="hidden print:block text-[11px] text-slate-500 pt-1">
            {data.organizationName} · الطالب: {data.studentName} · الصف {data.gradeLevel}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>طباعة البطاقة الأسبوعية (A4 / PDF)</span>
        </button>
      </div>

      <div className="p-5 space-y-6">
        {/* Weekly Metrics Comparison (This Week vs Last Week) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
            <div className="text-[11px] text-slate-500">تمارين هذا الأسبوع</div>
            <div className="font-display text-2xl font-bold text-slate-900 mt-1">
              {digest.metrics.thisWeekAnswered}
            </div>
            <div
              className={`mt-1 inline-flex items-center gap-1 text-[11px] font-medium ${
                digest.metrics.answeredDelta >= 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {digest.metrics.answeredDelta >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              <span>
                {digest.metrics.answeredDelta >= 0
                  ? `+${digest.metrics.answeredDelta}`
                  : digest.metrics.answeredDelta}{' '}
                عن الأسبوع الماضي
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
            <div className="text-[11px] text-slate-500">دقة الإجابات الأسبوعية</div>
            <div className="font-display text-2xl font-bold text-[#0F5C5C] mt-1">
              {digest.metrics.thisWeekAccuracyPct}%
            </div>
            <div
              className={`mt-1 text-[11px] font-medium ${
                digest.metrics.accuracyDeltaPct >= 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {digest.metrics.accuracyDeltaPct >= 0
                ? `+${digest.metrics.accuracyDeltaPct}% تحسّنًا`
                : `${digest.metrics.accuracyDeltaPct}% مقارنة بالماضي`}
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
            <div className="text-[11px] text-slate-500">مهارات أُتقنت هذا الأسبوع</div>
            <div className="font-display text-2xl font-bold text-[#15803D] mt-1">
              {digest.metrics.thisWeekVerifiedCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              أيام التدريب النشطة: {digest.metrics.activeDaysThisWeek} من ٧
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
            <div className="text-[11px] text-slate-500">تثبيت الذاكرة والمختبر</div>
            <div className="font-display text-2xl font-bold text-slate-900 mt-1">
              {digest.metrics.thisWeekSpacedReviewsPassed + digest.metrics.thisWeekLabSolved}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              مراجعات مستحقة قريبًا: {digest.metrics.upcomingDueReviewsCount}
            </div>
          </div>
        </div>

        {/* Highlights + Priority Focus Area */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <Award className="w-4 h-4 text-[#15803D]" />
              <span>إنجازات الإتقان هذا الأسبوع</span>
            </div>
            {digest.masteredThisWeekTitles.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-emerald-950">
                {digest.masteredThisWeekTitles.map((skillTitle, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                    <span>{skillTitle}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-emerald-900/90 leading-relaxed">
                يواصل {data.studentName} بناء إتقانه؛ إتمام اختبار التحقق المستقل للمهارة الحالية
                سيضيفها فورًا إلى سجل الإنجازات الموثّقة.
              </p>
            )}
          </div>

          <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <Target className="w-4 h-4 text-[#B45309]" />
              <span>أولوية الدعم المنزلي الهادئ هذا الأسبوع</span>
            </div>
            <p className="text-sm font-bold text-slate-900">{digest.focusAreaTitleAr}</p>
            {digest.focusUnitTitleAr && (
              <p className="text-[11px] text-slate-600">ضمن وحدة: {digest.focusUnitTitleAr}</p>
            )}
            <p className="text-xs text-amber-950/90 leading-relaxed">
              تُركّز الخطة المنزلية أدناه على تحويل هذه المهارة إلى ممارسة ممتعة لمدة ١٠ دقائق فقط.
            </p>
          </div>
        </div>

        {/* 10-Minute Tailored Home Support Plan (3 + 4 + 3 min) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HeartHandshake className="w-4 h-4 text-[#0F5C5C]" />
              <h4 className="font-display text-sm sm:text-base font-bold text-slate-900">
                خطة الدعم المنزلي المقترحة (١٠ دقائق فقط)
              </h4>
            </div>
            <span className="no-print text-xs text-slate-500 tabular-nums">
              أُنجز مع الابن: {completedStepsCount} / {digest.tenMinutePlan.length} خطوات
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {digest.tenMinutePlan.map((step) => {
              const isDone = Boolean(checkedSteps[step.stepNumber]);
              return (
                <div
                  key={step.stepNumber}
                  className={`print-avoid-break p-4 rounded-xl border flex flex-col justify-between gap-3 transition-colors ${
                    isDone
                      ? 'bg-emerald-50/40 border-emerald-300'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0F5C5C] tabular-nums">
                        الخطوة {step.stepNumber}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 tabular-nums">
                        <Clock className="w-3 h-3 text-[#C89B3C]" />
                        <span>{step.durationMinutes} دقائق</span>
                      </span>
                    </div>

                    <h5 className="font-display text-sm font-bold text-slate-900">
                      {step.titleAr}
                    </h5>
                    <p className="text-xs text-slate-700 leading-relaxed">{step.activityAr}</p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200/80 space-y-2.5">
                    <div className="flex items-start gap-1.5 text-[11px] text-slate-600 leading-relaxed">
                      <Sparkles className="w-3.5 h-3.5 text-[#C89B3C] shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-slate-800">نصيحة لولي الأمر:</strong>{' '}
                        {step.parentTipAr}
                      </span>
                    </div>

                    <label className="no-print inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isDone}
                        onChange={() => toggleStep(step.stepNumber)}
                        className="w-4 h-4 accent-[#0F5C5C] rounded"
                      />
                      <span>{isDone ? 'تم تنفيذ الخطوة مع الابن' : 'تحديد كمُنجزة'}</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
