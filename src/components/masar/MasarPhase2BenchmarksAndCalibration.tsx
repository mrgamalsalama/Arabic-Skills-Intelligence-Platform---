import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_CALIBRATION_STATUS_META,
  MASAR_DOMAIN_META,
  MASAR_TERM_LABELS,
  type MasarCalibrationOverviewDto,
  type MasarCalibrationStatus,
  type MasarCrossSchoolBenchmarkDto,
  type MasarDomainCode,
  type MasarOrgPlatformComparisonDto,
  type MasarTerm,
} from '../../shared/masar.ts';

// ============================================================================
// 1. Anonymized School-vs-Platform Comparison Strip (for School Admin / Teacher)
// ============================================================================

interface MasarSchoolComparisonBannerProps {
  comparison: MasarOrgPlatformComparisonDto | null;
}

export const MasarSchoolComparisonBanner: React.FC<MasarSchoolComparisonBannerProps> = ({
  comparison,
}) => {
  if (!comparison || comparison.platformAverageScore === 0) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="text-xs font-semibold text-[#0F5C5C] flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4" />
            مقارنة معيارية مجهولة الهوية مع متوسط شبكة المدارس ({comparison.participatingSchoolsCount}{' '}
            مدرسة مشاركة)
          </div>
          <h4 className="font-bold text-slate-900 text-sm mt-0.5">
            موقع {comparison.organizationName} مقارنة بمتوسط المنصة العام
          </h4>
        </div>

        <div className="flex items-center gap-4 text-xs tabular-nums">
          <div>
            <span className="text-slate-500">متوسط مدرستك: </span>
            <strong className="text-[#0F5C5C] text-base">{comparison.schoolAverageScore || '—'}</strong>
          </div>
          <span className="text-slate-300">|</span>
          <div>
            <span className="text-slate-500">متوسط الشبكة: </span>
            <strong className="text-slate-800 text-base">{comparison.platformAverageScore}</strong>
          </div>
          {comparison.schoolAverageScore > 0 && (
            <>
              <span className="text-slate-300">|</span>
              <span
                className={`font-bold ${
                  comparison.scoreDeltaVsPlatform >= 0 ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {comparison.scoreDeltaVsPlatform >= 0
                  ? `+${comparison.scoreDeltaVsPlatform}`
                  : comparison.scoreDeltaVsPlatform}{' '}
                نقطة
              </span>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {comparison.domainComparison.map((d) => (
          <div
            key={d.domainCode}
            className="bg-[#F7F9FA] border border-slate-200 rounded-lg p-3 text-xs space-y-1"
          >
            <div className="font-semibold text-slate-800">{d.labelAr}</div>
            <div className="flex items-baseline justify-between tabular-nums">
              <span className="text-slate-600">
                مدرستك: <strong className="text-[#0F5C5C]">{d.schoolScore || '—'}</strong>
              </span>
              <span className="text-slate-500">الشبكة: {d.platformScore || '—'}</span>
            </div>
            {d.schoolScore > 0 && d.platformScore > 0 && (
              <div
                className={`text-[11px] font-bold tabular-nums ${
                  d.delta >= 0 ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                الفارق: {d.delta >= 0 ? `+${d.delta}` : d.delta} نقطة
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// 2. Super Admin Cross-School / Multi-Branch Benchmarking Panel
// ============================================================================

export const MasarCrossSchoolBenchmarkPanel: React.FC = () => {
  const [termFilter, setTermFilter] = useState<MasarTerm | 'all'>('all');
  const [data, setData] = useState<MasarCrossSchoolBenchmarkDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBenchmarks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMasarCrossSchoolBenchmarks(termFilter);
      setData(res.benchmarks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل مقارنات المدارس والفروع.');
    } finally {
      setLoading(false);
    }
  }, [termFilter]);

  useEffect(() => {
    void loadBenchmarks();
  }, [loadBenchmarks]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'الترتيب',
      'المدرسة',
      'الرمز',
      'المدينة',
      'الاختبارات المكتملة',
      'الطلاب',
      'متوسط مسار',
      'متوسط المئينية %',
      'متوسط النمو',
      'القراءة',
      'المفردات',
      'التراكيب',
      'الكتابة والإملاء',
      'الاندفاع السريع %',
      'معدل التنبيهات',
    ];
    const rows = data.schools.map((s) => [
      s.rankOrder || '-',
      `"${s.organizationName.replace(/"/g, '""')}"`,
      s.schoolCode,
      `"${(s.city ?? '').replace(/"/g, '""')}"`,
      s.completedAttempts,
      s.distinctStudents,
      s.averageScaleScore,
      s.averagePercentile,
      s.averageGrowth ?? '',
      s.domainAverages.reading,
      s.domainAverages.vocabulary,
      s.domainAverages.structures,
      s.domainAverages.writing_comm,
      s.rapidGuessRatePercent,
      s.avgViolationsPerAttempt,
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `masar-schools-benchmark-${termFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#0F5C5C]" />
            مقارنة أداء الفروع والمدارس المشتركة على مقياس «مسار»
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            تحليل معياري موحّد يرتب المدارس المشاركة حسب متوسط النمو والتحصيل عبر المجالات الأربعة وجودة النزاهة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value as MasarTerm | 'all')}
            className="px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
          >
            <option value="all">جميع المواسم (تراكمي)</option>
            <option value="fall">{MASAR_TERM_LABELS.fall}</option>
            <option value="winter">{MASAR_TERM_LABELS.winter}</option>
            <option value="spring">{MASAR_TERM_LABELS.spring}</option>
          </select>

          <button
            type="button"
            onClick={() => void loadBenchmarks()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            تحديث
          </button>

          {data && data.schools.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              تصدير CSV
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          جاري تجميع مؤشرات المقارنة عبر جميع المدارس المشتركة...
        </div>
      ) : data ? (
        <>
          {/* Platform Grand Averages */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">المدارس ذات الاختبارات المكتملة</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data.platformSummary.participatingSchoolsCount} / {data.schools.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي الاختبارات المكتملة</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data.platformSummary.totalCompletedAttempts}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">المتوسط العام لمقياس مسار</div>
              <div className="text-2xl font-bold text-[#0F5C5C] mt-1 tabular-nums">
                {data.platformSummary.platformAverageScaleScore || '—'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">متوسط النمو الموسمي بالشبكة</div>
              <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {data.platformSummary.platformAverageGrowth !== null
                  ? `${data.platformSummary.platformAverageGrowth >= 0 ? '+' : ''}${data.platformSummary.platformAverageGrowth}`
                  : 'قياس أول'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">معدل الاندفاع السريع العام</div>
              <div className="text-2xl font-bold text-amber-800 mt-1 tabular-nums">
                {data.platformSummary.platformRapidGuessRatePercent}%
              </div>
            </div>
          </div>

          {/* Schools Comparison Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-3 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">المدرسة / الفرع</th>
                    <th className="py-3 px-3 font-semibold">المكتملة (طلاب)</th>
                    <th className="py-3 px-3 font-semibold">متوسط مسار</th>
                    <th className="py-3 px-3 font-semibold">المئينية</th>
                    <th className="py-3 px-3 font-semibold">النمو</th>
                    <th className="py-3 px-3 font-semibold">القراءة · المفردات · التراكيب · الكتابة</th>
                    <th className="py-3 px-4 font-semibold">النزاهة والاندفاع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.schools.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                        لا توجد مؤسسات مسجلة بعد.
                      </td>
                    </tr>
                  ) : (
                    data.schools.map((s) => (
                      <tr key={s.organizationId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3 font-bold text-slate-500 tabular-nums">
                          {s.rankOrder > 0 ? s.rankOrder : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{s.organizationName}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{s.schoolCode}</span>
                            {s.city ? ` · ${s.city}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs tabular-nums">
                          <strong>{s.completedAttempts}</strong>{' '}
                          <span className="text-slate-500">({s.distinctStudents} طالب)</span>
                        </td>
                        <td className="py-3 px-3 font-extrabold text-[#0F5C5C] tabular-nums">
                          {s.averageScaleScore || '—'}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold tabular-nums">
                          {s.completedAttempts > 0 ? `${s.averagePercentile}%` : '—'}
                        </td>
                        <td className="py-3 px-3 text-xs font-bold tabular-nums">
                          {s.averageGrowth !== null ? (
                            <span
                              className={s.averageGrowth >= 0 ? 'text-emerald-700' : 'text-red-700'}
                            >
                              {s.averageGrowth >= 0 ? `+${s.averageGrowth}` : s.averageGrowth}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 tabular-nums">
                          {s.completedAttempts > 0 ? (
                            <span>
                              {s.domainAverages.reading || '—'} · {s.domainAverages.vocabulary || '—'}{' '}
                              · {s.domainAverages.structures || '—'} ·{' '}
                              {s.domainAverages.writing_comm || '—'}
                            </span>
                          ) : (
                            <span className="text-slate-400">لا توجد بيانات</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">
                          {s.completedAttempts > 0 ? (
                            <span className="text-slate-700">
                              اندفاع {s.rapidGuessRatePercent}% · تنبيهات {s.avgViolationsPerAttempt}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

// ============================================================================
// 3. Super Admin Empirical Bayesian-Rasch IRT Item Calibration Studio
// ============================================================================

export const MasarCalibrationStudioPanel: React.FC = () => {
  const [statusFilter, setStatusFilter] = useState<MasarCalibrationStatus | 'all'>('all');
  const [domainFilter, setDomainFilter] = useState<MasarDomainCode | 'all'>('all');
  const [overview, setOverview] = useState<MasarCalibrationOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [recalibrating, setRecalibrating] = useState(false);
  const [runNotice, setRunNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCalibration = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMasarCalibrationOverview({
        status: statusFilter,
        domain: domainFilter,
        limit: 100,
      });
      setOverview(res.overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المعايرة الإحصائية.');
    } finally {
      setLoading(false);
    }
  }, [domainFilter, statusFilter]);

  useEffect(() => {
    void loadCalibration();
  }, [loadCalibration]);

  const handleRunRecalibration = async () => {
    setRecalibrating(true);
    setRunNotice(null);
    setError(null);
    try {
      const res = await apiClient.recalibrateMasarItemBank();
      const r = res.result;
      setRunNotice(
        `اكتملت إعادة المعايرة الإحصائية بنجاح: عُولج ${r.processedQuestions} سؤالًا من ${r.totalValidResponses} استجابة موثوقة (${r.newlyCalibratedCount} معاير بدقة · ${r.flaggedDriftCount} انحراف صعوبة · ${r.flaggedLowDiscCount} تمييز ضعيف). يعتمد المحرك التكيفي الآن على الدرجات الفعّالة المحدّثة تلقائيًا.`
      );
      await loadCalibration();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تشغيل إعادة المعايرة الإحصائية.');
    } finally {
      setRecalibrating(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Trigger Button */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0F5C5C]" />
            استوديو إعادة المعايرة الإحصائية لصعوبة الأسئلة (Bayesian MAP-Rasch IRT)
          </h3>
          <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
            يحلّل الاستجابات الفعلية للطلاب (بعد استبعاد الاندفاع السريع) لإعادة تقدير صعوبة كل سؤال على مقياس 140–260، ويكتشف الأسئلة المنحرفة أو ذات التمييز الضعيف، ويغذّي المحرك التكيفي بالصعوبة الفعّالة تلقائيًا.
          </p>
        </div>

        <button
          type="button"
          disabled={recalibrating}
          onClick={() => void handleRunRecalibration()}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-xl transition-colors shrink-0"
        >
          <Activity className="w-4 h-4" />
          <span>
            {recalibrating
              ? 'جاري تشغيل نموذج Rasch وإعادة المعايرة...'
              : 'تشغيل إعادة المعايرة الإحصائية الآن'}
          </span>
        </button>
      </div>

      {runNotice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold">
          {runNotice}
        </div>
      )}
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold">
          {error}
        </div>
      )}

      {overview && (
        <>
          {/* Calibration Coverage KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">بنك مسار الموضوعي</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {overview.summary.totalObjectiveBankQuestions.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">أسئلة لديها بيانات فعلية</div>
              <div className="text-2xl font-bold text-[#0F5C5C] mt-1 tabular-nums">
                {overview.summary.trackedItemsCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">معايرة إحصائيًا بدقة</div>
              <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {overview.summary.calibratedItemsCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">استجابات صالحة محللة</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {overview.summary.totalValidResponses}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">انحراف صعوبة ملحوظ</div>
              <div
                className={`text-2xl font-bold mt-1 tabular-nums ${
                  overview.summary.flaggedDriftCount > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {overview.summary.flaggedDriftCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">تمييز ضعيف (للمراجعة)</div>
              <div
                className={`text-2xl font-bold mt-1 tabular-nums ${
                  overview.summary.flaggedLowDiscCount > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {overview.summary.flaggedLowDiscCount}
              </div>
            </div>
          </div>

          {/* Filters + Calibrated Items Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <SlidersHorizontal className="w-4 h-4 text-[#0F5C5C]" />
                <span>جدول معايرة البنود التجريبية ({overview.items.length})</span>
                {overview.summary.lastBatchRunAt && (
                  <span className="font-normal text-slate-500">
                    · آخر تشغيل:{' '}
                    {new Date(overview.summary.lastBatchRunAt).toLocaleString('ar-SA')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as MasarCalibrationStatus | 'all')
                  }
                  className="px-3 py-1.5 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                >
                  <option value="all">كل حالات المعايرة</option>
                  {(Object.keys(MASAR_CALIBRATION_STATUS_META) as MasarCalibrationStatus[]).map(
                    (st) => (
                      <option key={st} value={st}>
                        {MASAR_CALIBRATION_STATUS_META[st].labelAr}
                      </option>
                    )
                  )}
                </select>

                <select
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value as MasarDomainCode | 'all')}
                  className="px-3 py-1.5 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                >
                  <option value="all">كل المجالات الأربعة</option>
                  {(Object.keys(MASAR_DOMAIN_META) as MasarDomainCode[]).map((dc) => (
                    <option key={dc} value={dc}>
                      {MASAR_DOMAIN_META[dc].labelAr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">جاري تحميل البنود...</div>
            ) : overview.items.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="text-sm font-bold text-slate-800">
                  لا توجد بنود معايرة تجريبية مطابقة بعد
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  يعمل محرك مسار التكيفي حاليًا بالمعايرة الأولية الحتمية لكامل بنك الـ{' '}
                  {overview.summary.totalObjectiveBankQuestions.toLocaleString('en-US')} سؤالًا. فور تراكم إجابات الطلاب في جلسات «مسار»، اضغط «تشغيل إعادة المعايرة الإحصائية الآن» لتحديث صعوبة البنود تجريبيًا.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-semibold">السؤال والمهارة</th>
                      <th className="py-3 px-3 font-semibold">المجال والشريحة</th>
                      <th className="py-3 px-3 font-semibold">الاستجابات (p%)</th>
                      <th className="py-3 px-3 font-semibold">ابتدائي ← فعلي ← فعّال</th>
                      <th className="py-3 px-3 font-semibold">الانحراف / التمييز</th>
                      <th className="py-3 px-4 font-semibold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.items.map((it) => (
                      <tr key={it.questionId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 max-w-sm">
                          <div className="font-semibold text-slate-900 line-clamp-2">
                            {it.questionPreview}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            #{it.questionId} · {it.skillTitle}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          <div>{it.domainLabelAr}</div>
                          <div className="text-[11px] text-slate-400">
                            صفوف {it.gradeBand} · مستوى {it.difficultyLevel}
                          </div>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <div className="font-bold text-slate-900">{it.exposureCount} استجابة</div>
                          <div className="text-[11px] text-slate-500">الدقة: {it.pValuePct}%</div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          <span className="text-slate-500">{it.heuristicScale}</span>
                          <span className="mx-1 text-slate-300">←</span>
                          <span className="text-slate-800">{it.empiricalScale}</span>
                          <span className="mx-1 text-slate-300">←</span>
                          <strong className="text-[#0F5C5C] text-sm">{it.effectiveScale}</strong>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <div
                            className={`font-bold ${
                              Math.abs(it.driftPoints) >= 14 ? 'text-amber-700' : 'text-slate-700'
                            }`}
                          >
                            انحراف: {it.driftPoints >= 0 ? `+${it.driftPoints}` : it.driftPoints}
                          </div>
                          <div
                            className={`text-[11px] ${
                              it.discriminationIndex < 5 ? 'text-red-700 font-bold' : 'text-slate-500'
                            }`}
                          >
                            تمييز: {(it.discriminationIndex / 100).toFixed(2)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              it.calibrationStatus === 'calibrated'
                                ? 'text-emerald-700'
                                : it.calibrationStatus === 'flagged_low_disc'
                                  ? 'text-red-700'
                                  : it.calibrationStatus === 'flagged_drift'
                                    ? 'text-amber-800'
                                    : 'text-slate-600'
                            }`}
                          >
                            {it.calibrationStatus === 'calibrated' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : it.calibrationStatus === 'flagged_low_disc' ||
                              it.calibrationStatus === 'flagged_drift' ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : null}
                            <span>{it.calibrationStatusLabelAr}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
