import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Award,
  BarChart3,
  BookOpen,
  Compass,
  Printer,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  MASAR_NORMS_DISCLAIMER_AR,
  MASAR_SCALE_MAX,
  MASAR_SCALE_MIN,
  MASAR_TERM_LABELS,
  type MasarAnalyticsDto,
  type MasarAttemptSummaryDto,
  type MasarOrgPlatformComparisonDto,
  type MasarWindowDto,
} from '../../shared/masar.ts';
import type { ClassroomDto } from '../../shared/types.ts';
import { MasarSchoolComparisonBanner } from './MasarPhase2BenchmarksAndCalibration.tsx';
import { MasarGrowthGoalCard } from './MasarGrowthGoalCard.tsx';
import { MasarPrescriptionGroupsPanel } from './MasarPrescriptionGroupsPanel.tsx';

function scalePercent(score: number): number {
  return Math.max(
    4,
    Math.min(100, Math.round(((score - MASAR_SCALE_MIN) / (MASAR_SCALE_MAX - MASAR_SCALE_MIN)) * 100))
  );
}

// ============================================================================
// 1. Student Masar Growth Profile & "Ready to Learn Now" Card
// ============================================================================

interface MasarStudentReportCardProps {
  organizationId?: number;
  attempt: MasarAttemptSummaryDto;
  history?: MasarAttemptSummaryDto[];
  onStartPracticeSkill?: (skillId: number) => void;
  onPrintStudentReport?: (attemptId: number) => void;
  printingReport?: boolean;
}

export const MasarStudentReportCard: React.FC<MasarStudentReportCardProps> = ({
  organizationId,
  attempt,
  history = [],
  onStartPracticeSkill,
  onPrintStudentReport,
  printingReport = false,
}) => {
  const score = attempt.finalScaleScore ?? attempt.currentScaleScore;
  const completedHistory = useMemo(
    () =>
      history
        .filter((h) => h.status === 'completed' && h.finalScaleScore !== null)
        .slice()
        .reverse(),
    [history]
  );

  const priorityLabel = (p: 'remediate' | 'ready_now' | 'enrich') => {
    if (p === 'remediate') {
      return { text: 'أولوية علاجية فورية', cls: 'text-red-700 bg-red-50 border-red-200' };
    }
    if (p === 'ready_now') {
      return { text: 'جاهز للتعلّم الآن', cls: 'text-[#0F5C5C] bg-teal-50 border-teal-200' };
    }
    return { text: 'توسّع وإثراء متقدم', cls: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
  };

  return (
    <div className="space-y-5">
      {/* Main Longitudinal Scale Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500">
              {attempt.windowTitleAr} · {attempt.testModeLabelAr} · الصف {attempt.gradeLevel}
            </div>
            <h3 className="text-xl font-bold text-slate-900">تقرير النمو التكيفي — مقياس مسار</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {attempt.achievementBandLabelAr && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0F5C5C]/10 text-[#0F5C5C] text-xs font-bold">
                <Award className="w-4 h-4" />
                <span>{attempt.achievementBandLabelAr}</span>
              </div>
            )}
            {onPrintStudentReport && attempt.status === 'completed' && (
              <button
                type="button"
                disabled={printingReport}
                onClick={() => onPrintStudentReport(attempt.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{printingReport ? 'جاري التجهيز...' : 'طباعة تقرير A4 رسمي'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">درجة مقياس مسار (140 – 260)</div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-3xl font-extrabold text-[#0F5C5C] tabular-nums">{score}</span>
              <span className="text-xs text-slate-500 tabular-nums">± {attempt.sem}</span>
            </div>
            <div className="h-1.5 bg-slate-200 rounded-full mt-3 overflow-hidden">
              <div
                className="h-full bg-[#0F5C5C] rounded-full"
                style={{ width: `${scalePercent(score)}%` }}
              />
            </div>
          </div>

          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">الرتبة المئينية للصف</div>
            <div className="text-3xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {attempt.percentileRank !== null ? `${attempt.percentileRank}%` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5">
              مقارنة بالمعيار المرحلي للصف {attempt.gradeLevel}
            </div>
          </div>

          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">النمو الملحوظ / المتوقع</div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span
                className={`text-3xl font-extrabold tabular-nums ${
                  attempt.observedGrowth !== null
                    ? attempt.observedGrowth >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                    : 'text-slate-900'
                }`}
              >
                {attempt.observedGrowth !== null
                  ? `${attempt.observedGrowth >= 0 ? '+' : ''}${attempt.observedGrowth}`
                  : `+${attempt.projectedGrowth ?? 8}`}
              </span>
              <span className="text-xs text-slate-500">نقطة</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5">
              {attempt.observedGrowth !== null
                ? `مقارنة بآخر قياس (المستهدف السنوي +${attempt.projectedGrowth ?? 8})`
                : 'هدف النمو السنوي المتوقع لهذا الصف'}
            </div>
          </div>

          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">جودة المحاولة والنزاهة</div>
            <div className="mt-1.5 flex items-center gap-1.5 text-sm font-bold">
              {attempt.rapidGuessFlag || attempt.violationCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-amber-800">توجد ملاحظات سلوكية</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">محاولة موثوقة ومنضبطة</span>
                </>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums">
              أُجيب {attempt.answeredCount} سؤالًا · تنبيهات الرادار: {attempt.violationCount}
              {attempt.rapidGuessFlag ? ` · اندفاع سريع (${attempt.rapidGuessCount})` : ''}
            </div>
          </div>
        </div>

        {/* 4-Domain Score Breakdown */}
        <div className="space-y-3 pt-2">
          <h4 className="text-sm font-bold text-slate-900">التوزيع التكيفي عبر المجالات اللغوية</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {attempt.domainScores.map((ds) => (
              <div key={ds.domainCode} className="border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">{ds.labelAr}</span>
                  <span className="text-base font-bold text-[#0F5C5C] tabular-nums">{ds.score}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F5C5C] rounded-full transition-all"
                    style={{ width: `${scalePercent(ds.score)}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {ds.answered} أسئلة تكيّفية · {ds.correct} إجابة صحيحة
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
            {MASAR_NORMS_DISCLAIMER_AR}
          </p>
        </div>
      </div>

      {/* Stage B: Student Individual Growth Goal & Commitment Card */}
      {organizationId && attempt.status === 'completed' && !attempt.isInvalidated && (
        <MasarGrowthGoalCard
          organizationId={organizationId}
          attemptId={attempt.id}
          viewerRole="student"
          onStartPracticeSkill={onStartPracticeSkill}
        />
      )}

      {/* Longitudinal Growth Timeline (if >= 2 completed attempts) */}
      {completedHistory.length >= 2 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0F5C5C]" />
            <h4 className="text-sm font-bold text-slate-900">مسار النمو الطولي عبر النوافذ الموسمية</h4>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {completedHistory.slice(-6).map((item, idx, arr) => {
              const prev = idx > 0 ? arr[idx - 1] : null;
              const delta =
                prev && item.finalScaleScore !== null && prev.finalScaleScore !== null
                  ? item.finalScaleScore - prev.finalScaleScore
                  : null;
              return (
                <div
                  key={item.id}
                  className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-3.5 space-y-1.5"
                >
                  <div className="text-xs text-slate-500">{item.windowTitleAr}</div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-[#0F5C5C] tabular-nums">
                      {item.finalScaleScore}
                    </span>
                    {delta !== null && (
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          delta >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {delta >= 0 ? `+${delta}` : delta} نقطة
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    المئينية: {item.percentileRank ?? '—'}%
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ready to Learn Now Skills -> Direct Launch to Adaptive Practice */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#0F5C5C]" />
              المهارات الجاهزة للتعلّم الآن (خطة التطوير الفوري)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              استخرجها محرك مسار التكيفي مباشرة من أدائك في هذا الاختبار؛ انقر للانتقال للتدريب فورًا.
            </p>
          </div>
        </div>

        {attempt.readySkills.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            تظهر المهارات الموصى بها فور إتمام جميع أسئلة اختبار مسار.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {attempt.readySkills.map((sk) => {
              const pInfo = priorityLabel(sk.priority);
              return (
                <div
                  key={sk.skillId}
                  className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">{sk.domainLabelAr}</span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${pInfo.cls}`}
                      >
                        {pInfo.text}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-sm">{sk.skillTitle}</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{sk.reasonAr}</p>
                  </div>

                  {onStartPracticeSkill && (
                    <button
                      type="button"
                      onClick={() => onStartPracticeSkill(sk.skillId)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>ابدأ التدريب التكيفي على هذه المهارة</span>
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. Teacher & School Admin Growth Analytics + Achievement vs Growth Quadrant
// ============================================================================

interface MasarOrgAnalyticsSectionProps {
  organizationId?: number;
  analytics: MasarAnalyticsDto | null;
  comparison?: MasarOrgPlatformComparisonDto | null;
  loading: boolean;
  classrooms: ClassroomDto[];
  windows: MasarWindowDto[];
  selectedClassroomId: number | null;
  selectedWindowId: number | null;
  onChangeClassroom: (id: number | null) => void;
  onChangeWindow: (id: number | null) => void;
  onPrintSchoolReport?: () => void;
}

const QUADRANT_META = {
  high_ach_high_growth: {
    titleAr: 'تحصيل مرتفع + نمو مرتفع',
    subtitleAr: 'متفوقون ينمون بوتيرة متسارعة — مرشحون لمسارات الإثراء المتقدمة',
    boxClass: 'bg-emerald-50/70 border-emerald-200',
    titleClass: 'text-emerald-800',
  },
  low_ach_high_growth: {
    titleAr: 'تحصيل دون المتوسط + نمو مرتفع',
    subtitleAr: 'مسار تعافٍ ناجح — يستجيبون بقوة للتدخل العلاجي ويقتربون من المعيار',
    boxClass: 'bg-teal-50/70 border-teal-200',
    titleClass: 'text-[#0F5C5C]',
  },
  high_ach_low_growth: {
    titleAr: 'تحصيل مرتفع + نمو هادئ',
    subtitleAr: 'ثبات عند مستوى جيد — يحتاجون تحديات تحليلية أعمق لتنشيط النمو',
    boxClass: 'bg-amber-50/70 border-amber-200',
    titleClass: 'text-amber-800',
  },
  low_ach_low_growth: {
    titleAr: 'تحصيل دون المتوسط + نمو منخفض',
    subtitleAr: 'أولوية تدخل تربوي عاجل — خطط علاجية مركزة ومتابعة أسبوعية',
    boxClass: 'bg-red-50/70 border-red-200',
    titleClass: 'text-red-700',
  },
} as const;

export const MasarOrgAnalyticsSection: React.FC<MasarOrgAnalyticsSectionProps> = ({
  organizationId,
  analytics,
  comparison = null,
  loading,
  classrooms,
  windows,
  selectedClassroomId,
  selectedWindowId,
  onChangeClassroom,
  onChangeWindow,
  onPrintSchoolReport,
}) => {
  const [quadrantFilter, setQuadrantFilter] = useState<string>('all');

  const quadrantCounts = useMemo(() => {
    const counts = {
      high_ach_high_growth: 0,
      low_ach_high_growth: 0,
      high_ach_low_growth: 0,
      low_ach_low_growth: 0,
    };
    for (const pt of analytics?.quadrantPoints ?? []) {
      counts[pt.quadrant] += 1;
    }
    return counts;
  }, [analytics]);

  const filteredPoints = useMemo(() => {
    if (!analytics) return [];
    if (quadrantFilter === 'all') return analytics.quadrantPoints;
    return analytics.quadrantPoints.filter((p) => p.quadrant === quadrantFilter);
  }, [analytics, quadrantFilter]);

  return (
    <div className="space-y-5">
      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#0F5C5C]" />
          <h3 className="font-bold text-slate-900 text-sm">
            تقارير النمو ومصفوفة التحصيل مقابل النمو (Achievement vs. Growth)
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedWindowId ?? ''}
            onChange={(e) => onChangeWindow(e.target.value ? Number(e.target.value) : null)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="">جميع النوافذ الموسمية</option>
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.titleAr}
              </option>
            ))}
          </select>

          <select
            value={selectedClassroomId ?? ''}
            onChange={(e) => onChangeClassroom(e.target.value ? Number(e.target.value) : null)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="">جميع الفصول</option>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (الصف {c.gradeLevel})
              </option>
            ))}
          </select>

          {onPrintSchoolReport && analytics && analytics.summary.totalCompletedAttempts > 0 && (
            <button
              type="button"
              onClick={onPrintSchoolReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>تقرير المدرسة للطباعة (A4)</span>
            </button>
          )}
        </div>
      </div>

      {/* Phase 2: Anonymous School-vs-Platform Network Benchmark */}
      <MasarSchoolComparisonBanner comparison={comparison} />

      {loading && !analytics ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          جاري إعداد تحليلات النمو التكيفي...
        </div>
      ) : !analytics || analytics.summary.totalCompletedAttempts === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <div className="text-sm font-bold text-slate-800">
            لا توجد محاولات «مسار» مكتملة ضمن هذا النطاق بعد
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            فور إنهاء الطلاب أول جلسة اختبار مسار، ستظهر هنا متوسطات مقياس مسار (140–260)، ومتوسطات المجالات الأربعة، ومصفوفة الأرباع التربوية تلقائيًا.
          </p>
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الاختبارات المكتملة</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {analytics.summary.totalCompletedAttempts}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">متوسط مقياس مسار</div>
              <div className="text-2xl font-bold text-[#0F5C5C] mt-1 tabular-nums">
                {analytics.summary.averageScaleScore}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">متوسط الرتبة المئينية</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {analytics.summary.averagePercentile}%
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">متوسط النمو الموسمي</div>
              <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {analytics.summary.averageGrowth !== null
                  ? `${analytics.summary.averageGrowth >= 0 ? '+' : ''}${analytics.summary.averageGrowth}`
                  : 'قياس أول'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">معدل الاندفاع السريع / التنبيهات</div>
              <div className="text-lg font-bold text-amber-800 mt-1 tabular-nums">
                {analytics.summary.rapidGuessRatePercent}% · {analytics.summary.totalIntegrityAlerts} تنبيه
              </div>
            </div>
          </div>

          {/* Domain Averages & Seasonal Term Trend */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <h4 className="font-bold text-slate-900 text-sm">متوسط المجالات اللغوية الأربعة</h4>
              <div className="space-y-3">
                {analytics.domainAverages.map((d) => (
                  <div key={d.domainCode} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{d.labelAr}</span>
                      <span className="font-bold text-[#0F5C5C] tabular-nums">
                        {d.averageScore || '—'}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0F5C5C] rounded-full"
                        style={{ width: d.averageScore ? `${scalePercent(d.averageScore)}%` : '0%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <h4 className="font-bold text-slate-900 text-sm">تطور الأداء عبر النوافذ الموسمية</h4>
              <div className="space-y-3">
                {analytics.termTrend.map((t) => (
                  <div
                    key={t.windowId}
                    className="flex items-center justify-between border border-slate-100 bg-[#F7F9FA] rounded-lg px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{t.titleAr}</div>
                      <div className="text-slate-500 mt-0.5">
                        {MASAR_TERM_LABELS[t.term]} · {t.completedCount} طالب مكتمل
                      </div>
                    </div>
                    <div className="text-lg font-bold text-[#0F5C5C] tabular-nums">
                      {t.averageScore}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 4-Quadrant Achievement vs Growth Matrix */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  مصفوفة الأرباع التربوية (التحصيل مقابل النمو)
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  انقر على أي ربع لتصفية قائمة الطلاب واتخاذ قرارات التدخل أو الإثراء بدقة.
                </p>
              </div>
              {quadrantFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setQuadrantFilter('all')}
                  className="text-xs font-semibold text-[#0F5C5C] hover:underline"
                >
                  عرض جميع الطلاب ({analytics.quadrantPoints.length})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(Object.keys(QUADRANT_META) as Array<keyof typeof QUADRANT_META>).map((qKey) => {
                const meta = QUADRANT_META[qKey];
                const isSelected = quadrantFilter === qKey;
                return (
                  <button
                    key={qKey}
                    type="button"
                    onClick={() => setQuadrantFilter(isSelected ? 'all' : qKey)}
                    className={`text-right p-4 rounded-xl border transition-all ${meta.boxClass} ${
                      isSelected ? 'ring-2 ring-[#0F5C5C]' : 'hover:opacity-95'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-sm font-bold ${meta.titleClass}`}>{meta.titleAr}</span>
                      <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                        {quadrantCounts[qKey]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{meta.subtitleAr}</p>
                  </button>
                );
              })}
            </div>

            {/* Students Detail Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-right text-sm">
                <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">الطالب</th>
                    <th className="py-2.5 px-3 font-semibold">الفصل والصف</th>
                    <th className="py-2.5 px-3 font-semibold">درجة مسار</th>
                    <th className="py-2.5 px-3 font-semibold">المئينية</th>
                    <th className="py-2.5 px-3 font-semibold">النمو المحقق / المستهدف</th>
                    <th className="py-2.5 px-4 font-semibold">مؤشر النزاهة والجهد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPoints.map((pt) => (
                    <tr key={pt.studentUserId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{pt.studentName}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {pt.classroomName} · الصف {pt.gradeLevel}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-[#0F5C5C] tabular-nums">
                        {pt.latestScore}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold text-slate-800 tabular-nums">
                        {pt.percentile}%
                      </td>
                      <td className="py-2.5 px-3 text-xs tabular-nums">
                        {pt.growthDelta !== null ? (
                          <span
                            className={`font-bold ${
                              pt.growthDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {pt.growthDelta >= 0 ? `+${pt.growthDelta}` : pt.growthDelta}
                          </span>
                        ) : (
                          <span className="text-slate-400">قياس أول</span>
                        )}{' '}
                        <span className="text-slate-400">/ +{pt.expectedGrowth}</span>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        {pt.rapidGuessFlag || pt.violationCount > 0 ? (
                          <span className="text-amber-800 font-medium">
                            {pt.violationCount > 0 ? `${pt.violationCount} تنبيه` : ''}
                            {pt.violationCount > 0 && pt.rapidGuessFlag ? ' · ' : ''}
                            {pt.rapidGuessFlag ? 'اندفاع سريع' : ''}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">سجل موثوق</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Stage B: Auto-Prescription Differentiated Groups & 1-Click Dispatch */}
          {organizationId && (
            <MasarPrescriptionGroupsPanel
              organizationId={organizationId}
              classrooms={classrooms}
              selectedClassroomId={selectedClassroomId}
              selectedWindowId={selectedWindowId}
              onSelectClassroom={(id) => onChangeClassroom(id)}
            />
          )}
        </>
      )}
    </div>
  );
};
