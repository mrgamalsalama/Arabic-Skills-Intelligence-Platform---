import React from 'react';
import { Printer, X } from 'lucide-react';
import {
  MASAR_SCALE_MAX,
  MASAR_SCALE_MIN,
  MASAR_TERM_LABELS,
  type MasarAnalyticsDto,
  type MasarOrgPlatformComparisonDto,
  type MasarPrintableStudentReportDto,
} from '../../shared/masar.ts';

function scaleWidthPct(score: number): number {
  return Math.max(
    4,
    Math.min(100, Math.round(((score - MASAR_SCALE_MIN) / (MASAR_SCALE_MAX - MASAR_SCALE_MIN)) * 100))
  );
}

function formatDateArabic(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

// ============================================================================
// 1. Official A4 Student / Parent Masar Growth Certificate & Action Plan
// ============================================================================

interface MasarStudentA4ReportModalProps {
  report: MasarPrintableStudentReportDto;
  onClose: () => void;
}

export const MasarStudentA4ReportModal: React.FC<MasarStudentA4ReportModalProps> = ({
  report,
  onClose,
}) => {
  const { attempt } = report;
  const score = attempt.finalScaleScore ?? attempt.currentScaleScore;
  const diffFromNorm = score - report.gradeNormMean;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 md:p-6 flex items-start justify-center">
      <div className="w-full max-w-[210mm] space-y-3">
        {/* Top Action Bar (Hidden in Print) */}
        <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm font-bold text-slate-900">
            معاينة تقرير «مسار» الرسمي للطباعة (A4) — {report.studentName}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
            >
              <Printer className="w-4 h-4" />
              طباعة / حفظ بصيغة PDF (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <article className="print-sheet-target bg-white border border-slate-200 rounded-xl p-6 md:p-10 text-slate-900 space-y-6">
          {/* Official Masthead */}
          <header className="border-b-2 border-[#0F5C5C] pb-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[#0F5C5C]">
                منصة المهارات العربية الذكية · نظام اختبارات «مسار» للنمو التكيفي
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                تقرير النمو التكيفي الفردي — لولي الأمر والطالب
              </h1>
              <div className="text-xs text-slate-600">
                {report.organizationName}
                {report.city ? ` · ${report.city}` : ''} · رمز المدرسة:{' '}
                <span className="font-mono">{report.schoolCode}</span>
              </div>
            </div>
            <div className="text-left text-xs text-slate-600 space-y-1 shrink-0">
              <div>
                المرجع: <span className="font-mono font-bold">MSR-{attempt.id}</span>
              </div>
              <div>تاريخ الإصدار: {formatDateArabic(report.generatedAt)}</div>
              <div>العام الدراسي: {attempt.academicYear}</div>
            </div>
          </header>

          {/* Student Identity Grid */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F7F9FA] border border-slate-200 rounded-xl p-4 text-xs">
            <div>
              <div className="text-slate-500">اسم الطالب</div>
              <div className="font-bold text-slate-900 text-sm mt-0.5">{report.studentName}</div>
            </div>
            <div>
              <div className="text-slate-500">الصف والفصل</div>
              <div className="font-bold text-slate-900 mt-0.5">
                الصف {report.gradeLevel} · {report.classroomName}
              </div>
            </div>
            <div>
              <div className="text-slate-500">نافذة القياس</div>
              <div className="font-bold text-slate-900 mt-0.5">{attempt.windowTitleAr}</div>
            </div>
            <div>
              <div className="text-slate-500">المعلم المراقب</div>
              <div className="font-bold text-slate-900 mt-0.5">{report.teacherName}</div>
            </div>
          </section>

          {/* Core Scale Metrics */}
          <section className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">درجة مقياس مسار (140–260)</div>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-3xl font-extrabold text-[#0F5C5C] tabular-nums">{score}</span>
                <span className="text-xs text-slate-500 tabular-nums">± {attempt.sem}</span>
              </div>
              <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                معيار الصف: {report.gradeNormMean} (
                {diffFromNorm >= 0 ? `+${diffFromNorm}` : diffFromNorm} نقطة)
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">الرتبة المئينية</div>
              <div className="text-3xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {attempt.percentileRank !== null ? `${attempt.percentileRank}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                {attempt.achievementBandLabelAr || 'ضمن المقياس المعياري'}
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">النمو المحقق / المستهدف</div>
              <div className="text-3xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {attempt.observedGrowth !== null
                  ? `${attempt.observedGrowth >= 0 ? '+' : ''}${attempt.observedGrowth}`
                  : `+${report.expectedAnnualGrowth}`}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                {attempt.observedGrowth !== null
                  ? `الهدف السنوي: +${report.expectedAnnualGrowth} نقطة`
                  : 'الهدف المتوقع لنهاية العام'}
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">توثيق الجلسة والنزاهة</div>
              <div className="text-sm font-bold text-slate-900 mt-2">
                {attempt.violationCount === 0 && !attempt.rapidGuessFlag
                  ? 'جلسة موثوقة ومنضبطة'
                  : 'توجد ملاحظات متابعة'}
              </div>
              <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                {attempt.answeredCount} سؤالًا · تنبيهات الرادار: {attempt.violationCount}
              </div>
            </div>
          </section>

          {/* 4-Domain Table */}
          <section className="print-avoid-break space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              تفصيل الأداء التكيفي عبر المجالات اللغوية
            </h2>
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">المجال اللغوي</th>
                    <th className="py-2.5 px-3 font-semibold">درجة مسار</th>
                    <th className="py-2.5 px-3 font-semibold">التمثيل على المقياس (140–260)</th>
                    <th className="py-2.5 px-4 font-semibold">الأسئلة المجاب عنها</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attempt.domainScores.map((ds) => (
                    <tr key={ds.domainCode}>
                      <td className="py-2.5 px-4 font-bold text-slate-900">{ds.labelAr}</td>
                      <td className="py-2.5 px-3 font-extrabold text-[#0F5C5C] tabular-nums">
                        {ds.score}
                      </td>
                      <td className="py-2.5 px-3 w-48">
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0F5C5C] rounded-full"
                            style={{ width: `${scaleWidthPct(ds.score)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 tabular-nums">
                        {ds.correct} صحيحة من {ds.answered}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Longitudinal Growth Table */}
          {report.longitudinalHistory.length > 0 && (
            <section className="print-avoid-break space-y-2.5">
              <h2 className="text-sm font-bold text-slate-900">
                سجل النمو الطولي عبر النوافذ الموسمية
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {report.longitudinalHistory.slice(-6).map((item, idx, arr) => {
                  const prev = idx > 0 ? arr[idx - 1] : null;
                  const delta = prev ? item.finalScaleScore - prev.finalScaleScore : null;
                  return (
                    <div
                      key={item.attemptId}
                      className="border border-slate-200 rounded-lg p-3 bg-[#F7F9FA] text-xs"
                    >
                      <div className="text-slate-500">{item.windowTitleAr}</div>
                      <div className="flex items-baseline justify-between mt-1">
                        <span className="text-lg font-extrabold text-[#0F5C5C] tabular-nums">
                          {item.finalScaleScore}
                        </span>
                        {delta !== null && (
                          <span
                            className={`font-bold tabular-nums ${
                              delta >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {delta >= 0 ? `+${delta}` : delta} نقطة
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {MASAR_TERM_LABELS[item.term]} · المئينية {item.percentileRank ?? '—'}%
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Ready-to-Learn Home & School Action Plan */}
          <section className="print-avoid-break space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              خطة «المهارات الجاهزة للتعلّم الآن» للدعم المدرسي والمنزلي
            </h2>
            {attempt.readySkills.length === 0 ? (
              <div className="text-xs text-slate-500 border border-slate-200 rounded-xl p-4">
                لا توجد مهارات علاجية معلّقة لهذا الاختبار.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 font-semibold">المهارة المستهدفة</th>
                      <th className="py-2 px-3 font-semibold">المجال</th>
                      <th className="py-2 px-3 font-semibold">الأولوية</th>
                      <th className="py-2 px-3 font-semibold">التوجيه التربوي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attempt.readySkills.map((sk) => (
                      <tr key={sk.skillId}>
                        <td className="py-2 px-3 font-bold text-slate-900">{sk.skillTitle}</td>
                        <td className="py-2 px-3 text-slate-600">{sk.domainLabelAr}</td>
                        <td className="py-2 px-3 font-semibold text-[#0F5C5C]">
                          {sk.priority === 'remediate'
                            ? 'علاجي عاجل'
                            : sk.priority === 'ready_now'
                              ? 'جاهز للتعلّم'
                              : 'إثراء متقدم'}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{sk.reasonAr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Stage B: Individual Growth Goal & Educational Partnership Commitment */}
          {report.goalPlan && (
            <section className="print-avoid-break border border-slate-200 rounded-xl p-4 bg-[#F7F9FA] space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-[#0F5C5C]">
                  بطاقة الهدف والنمو الفردي وتعهّد الشراكة التربوية
                </h2>
                <span className="text-[11px] text-slate-600">
                  المستهدف نحو: <strong>{report.goalPlan.targetTermLabelAr}</strong>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">درجة البداية</div>
                  <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {report.goalPlan.baselineScore}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">الهدف المتوقع</div>
                  <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {report.goalPlan.projectedTargetScore}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">الهدف الطموح</div>
                  <div className="text-lg font-extrabold text-emerald-800 tabular-nums mt-0.5">
                    {report.goalPlan.ambitiousTargetScore}
                  </div>
                </div>
                <div className="bg-teal-50/70 border border-teal-200 rounded-lg p-2.5">
                  <div className="text-[11px] font-semibold text-[#0F5C5C]">الهدف المعتمد</div>
                  <div className="text-lg font-extrabold text-[#0F5C5C] tabular-nums mt-0.5">
                    {report.goalPlan.chosenTargetScore}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">تعهّد الطالب بالخطة</span>
                    <span className="text-[11px] text-slate-600">
                      {report.goalPlan.studentCommittedAt
                        ? `موثّق في ${formatDateArabic(report.goalPlan.studentCommittedAt)}`
                        : 'بانتظار التوقيع'}
                    </span>
                  </div>
                  <div className="text-slate-700 leading-relaxed">
                    {report.goalPlan.studentCommitmentNoteAr ||
                      (report.goalPlan.studentCommittedAt
                        ? 'أكّد الطالب التزامه بالتدريب المنتظم على المهارات المستهدفة.'
                        : 'توقيع الطالب عند استلام التقرير: ........................')}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">تعهّد ولي الأمر بالدعم المنزلي</span>
                    <span className="text-[11px] text-slate-600">
                      {report.goalPlan.parentCommittedAt
                        ? `موقّع في ${formatDateArabic(report.goalPlan.parentCommittedAt)}`
                        : 'بانتظار التوقيع'}
                    </span>
                  </div>
                  <div className="text-slate-700 leading-relaxed">
                    {report.goalPlan.parentCommitmentNoteAr ||
                      (report.goalPlan.parentCommittedAt
                        ? `وقّع ${report.goalPlan.parentCommittedByName ?? 'ولي الأمر'} تعهّد المتابعة المنزلية.`
                        : 'توقيع ولي الأمر عند استلام التقرير: ........................')}
                  </div>
                </div>
              </div>

              {report.goalPlan.teacherGuidanceNoteAr && (
                <div className="bg-white border border-slate-200 rounded-lg p-2.5 text-slate-700">
                  <span className="font-bold text-[#0F5C5C]">
                    توجيه {report.goalPlan.teacherUpdatedByName ?? report.teacherName}:{' '}
                  </span>
                  {report.goalPlan.teacherGuidanceNoteAr}
                </div>
              )}
            </section>
          )}

          {/* Official Footer & Signatures */}
          <footer className="print-avoid-break pt-5 border-t border-slate-200 grid grid-cols-3 gap-4 text-xs text-slate-600">
            <div>
              <div className="font-semibold text-slate-800">معلم اللغة العربية</div>
              <div className="mt-6 border-t border-dashed border-slate-300 pt-1">
                {report.teacherName}
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-800">اعتماد إدارة المدرسة</div>
              <div className="mt-6 border-t border-dashed border-slate-300 pt-1">
                {report.organizationName}
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-800">ملاحظة ولي الأمر</div>
              <div className="mt-6 border-t border-dashed border-slate-300 pt-1">
                {report.goalPlan?.parentCommittedAt
                  ? `تم توقيع التعهّد إلكترونيًا (${report.goalPlan.parentCommittedByName ?? 'ولي الأمر'})`
                  : 'يمكن متابعة التدريب مباشرة عبر المنصة'}
              </div>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Official A4 School / Classroom Executive Masar Report
// ============================================================================

interface MasarSchoolA4ReportModalProps {
  organizationName: string;
  schoolCode?: string;
  scopeLabelAr: string;
  analytics: MasarAnalyticsDto;
  comparison?: MasarOrgPlatformComparisonDto | null;
  onClose: () => void;
}

export const MasarSchoolA4ReportModal: React.FC<MasarSchoolA4ReportModalProps> = ({
  organizationName,
  schoolCode,
  scopeLabelAr,
  analytics,
  comparison,
  onClose,
}) => {
  const quadrantCounts = {
    high_ach_high_growth: analytics.quadrantPoints.filter((p) => p.quadrant === 'high_ach_high_growth')
      .length,
    low_ach_high_growth: analytics.quadrantPoints.filter((p) => p.quadrant === 'low_ach_high_growth')
      .length,
    high_ach_low_growth: analytics.quadrantPoints.filter((p) => p.quadrant === 'high_ach_low_growth')
      .length,
    low_ach_low_growth: analytics.quadrantPoints.filter((p) => p.quadrant === 'low_ach_low_growth')
      .length,
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 md:p-6 flex items-start justify-center">
      <div className="w-full max-w-[210mm] space-y-3">
        <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm font-bold text-slate-900">
            معاينة التقرير التنفيذي للمدرسة (A4) — {organizationName}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
            >
              <Printer className="w-4 h-4" />
              طباعة / حفظ بصيغة PDF (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <article className="print-sheet-target bg-white border border-slate-200 rounded-xl p-6 md:p-10 text-slate-900 space-y-6">
          <header className="border-b-2 border-[#0F5C5C] pb-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[#0F5C5C]">
                التقرير التنفيذي لاختبارات «مسار» للنمو التكيفي (140 – 260)
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {organizationName}
              </h1>
              <div className="text-xs text-slate-600">
                نطاق التقرير: {scopeLabelAr}
                {schoolCode ? ` · رمز المدرسة: ${schoolCode}` : ''}
              </div>
            </div>
            <div className="text-left text-xs text-slate-600 shrink-0">
              <div>تاريخ التقرير: {formatDateArabic(new Date().toISOString())}</div>
              <div className="tabular-nums mt-0.5">
                الاختبارات المكتملة: {analytics.summary.totalCompletedAttempts}
              </div>
            </div>
          </header>

          {/* Executive KPI Strip */}
          <section className="print-avoid-break grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="border border-slate-200 rounded-xl p-3.5 bg-[#F7F9FA]">
              <div className="text-slate-500">متوسط مقياس مسار</div>
              <div className="text-2xl font-extrabold text-[#0F5C5C] mt-1 tabular-nums">
                {analytics.summary.averageScaleScore}
              </div>
            </div>
            <div className="border border-slate-200 rounded-xl p-3.5 bg-[#F7F9FA]">
              <div className="text-slate-500">متوسط المئينية</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {analytics.summary.averagePercentile}%
              </div>
            </div>
            <div className="border border-slate-200 rounded-xl p-3.5 bg-[#F7F9FA]">
              <div className="text-slate-500">متوسط النمو الموسمي</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {analytics.summary.averageGrowth !== null
                  ? `${analytics.summary.averageGrowth >= 0 ? '+' : ''}${analytics.summary.averageGrowth}`
                  : 'قياس أول'}
              </div>
            </div>
            <div className="border border-slate-200 rounded-xl p-3.5 bg-[#F7F9FA]">
              <div className="text-slate-500">معدل الاندفاع السريع</div>
              <div className="text-2xl font-extrabold text-amber-800 mt-1 tabular-nums">
                {analytics.summary.rapidGuessRatePercent}%
              </div>
            </div>
            <div className="border border-slate-200 rounded-xl p-3.5 bg-[#F7F9FA]">
              <div className="text-slate-500">تنبيهات الرادار</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {analytics.summary.totalIntegrityAlerts}
              </div>
            </div>
          </section>

          {/* Anonymous Platform Benchmark Summary if available */}
          {comparison && comparison.platformAverageScore > 0 && (
            <section className="print-avoid-break border border-teal-200 bg-teal-50/40 rounded-xl p-4 text-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-[#0F5C5C]">
                  المقارنة المعيارية مع متوسط شبكة المدارس المشاركة ({comparison.participatingSchoolsCount} مدرسة)
                </div>
                <div className="text-slate-600 mt-0.5 tabular-nums">
                  متوسط المدرسة: <strong>{comparison.schoolAverageScore}</strong> مقابل متوسط الشبكة:{' '}
                  <strong>{comparison.platformAverageScore}</strong>
                </div>
              </div>
              <div
                className={`text-base font-extrabold tabular-nums ${
                  comparison.scoreDeltaVsPlatform >= 0 ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {comparison.scoreDeltaVsPlatform >= 0
                  ? `+${comparison.scoreDeltaVsPlatform}`
                  : comparison.scoreDeltaVsPlatform}{' '}
                نقطة عن متوسط الشبكة
              </div>
            </section>
          )}

          {/* 4-Domain & Quadrant Summary */}
          <section className="print-avoid-break grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h2 className="text-xs font-bold text-slate-900">متوسط المجالات اللغوية الأربعة</h2>
              {analytics.domainAverages.map((d) => (
                <div key={d.domainCode} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-700 font-medium">{d.labelAr}</span>
                    <span className="font-bold text-[#0F5C5C] tabular-nums">
                      {d.averageScore || '—'}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0F5C5C] rounded-full"
                      style={{ width: d.averageScore ? `${scaleWidthPct(d.averageScore)}%` : '0%' }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h2 className="text-xs font-bold text-slate-900">
                توزيع الطلاب على مصفوفة التحصيل مقابل النمو
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-800 font-bold">تحصيل مرتفع + نمو مرتفع</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {quadrantCounts.high_ach_high_growth}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200">
                  <div className="text-[#0F5C5C] font-bold">مسار تعافٍ ونمو متسارع</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {quadrantCounts.low_ach_high_growth}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <div className="text-amber-800 font-bold">تحصيل مرتفع + نمو هادئ</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {quadrantCounts.high_ach_low_growth}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                  <div className="text-red-700 font-bold">أولوية تدخل عاجل</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {quadrantCounts.low_ach_low_growth}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Student Breakdown Table */}
          <section className="space-y-2">
            <h2 className="text-xs font-bold text-slate-900">
              ملخص نتائج الطلاب ({analytics.quadrantPoints.length} طالبًا)
            </h2>
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">الطالب</th>
                    <th className="py-2 px-3 font-semibold">الفصل</th>
                    <th className="py-2 px-3 font-semibold">درجة مسار</th>
                    <th className="py-2 px-3 font-semibold">المئينية</th>
                    <th className="py-2 px-3 font-semibold">النمو</th>
                    <th className="py-2 px-3 font-semibold">النزاهة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.quadrantPoints.map((pt) => (
                    <tr key={pt.studentUserId}>
                      <td className="py-2 px-3 font-bold text-slate-900">{pt.studentName}</td>
                      <td className="py-2 px-3 text-slate-600">
                        {pt.classroomName} (صف {pt.gradeLevel})
                      </td>
                      <td className="py-2 px-3 font-bold text-[#0F5C5C] tabular-nums">
                        {pt.latestScore}
                      </td>
                      <td className="py-2 px-3 tabular-nums">{pt.percentile}%</td>
                      <td className="py-2 px-3 tabular-nums">
                        {pt.growthDelta !== null
                          ? `${pt.growthDelta >= 0 ? '+' : ''}${pt.growthDelta}`
                          : 'أول قياس'}
                      </td>
                      <td className="py-2 px-3">
                        {pt.violationCount === 0 && !pt.rapidGuessFlag
                          ? 'سليم'
                          : `${pt.violationCount} تنبيه`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <footer className="print-avoid-break pt-5 border-t border-slate-200 grid grid-cols-2 gap-6 text-xs text-slate-600">
            <div>
              <div className="font-semibold text-slate-800">المشرف الأكاديمي للغة العربية</div>
              <div className="mt-6 border-t border-dashed border-slate-300 pt-1">التوقيع والتاريخ</div>
            </div>
            <div>
              <div className="font-semibold text-slate-800">قائد / مدير المدرسة</div>
              <div className="mt-6 border-t border-dashed border-slate-300 pt-1">{organizationName}</div>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
};
