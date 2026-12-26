import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpenCheck,
  Download,
  FileCheck2,
  GraduationCap,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient, type SchoolDiagnosticSummaryDto } from '../../lib/apiClient.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import {
  formatExecutiveReportCsv,
  type GradeBandFilter,
} from '../../shared/reportsAnalytics.ts';
import type { ExecutiveReportDto } from '../../shared/types.ts';

const GRADE_BAND_OPTIONS: Array<{ value: GradeBandFilter; label: string }> = [
  { value: 'all', label: 'جميع المراحل (1–12)' },
  { value: '1-3', label: 'الصفوف الأولية (1–3)' },
  { value: '4-6', label: 'الصفوف العليا الابتدائية (4–6)' },
  { value: '7-9', label: 'المرحلة المتوسطة (7–9)' },
  { value: '10-12', label: 'المرحلة الثانوية (10–12)' },
];

export function ExecutiveReportsView() {
  const { activeOrgId, activeOrgName } = useAuth();
  const [gradeBand, setGradeBand] = useState<GradeBandFilter>('all');
  const [report, setReport] = useState<ExecutiveReportDto | null>(null);
  const [diagSummary, setDiagSummary] = useState<SchoolDiagnosticSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!activeOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const [{ report: data }, diagRes] = await Promise.all([
        apiClient.getExecutiveReport(activeOrgId, gradeBand),
        apiClient.getSchoolDiagnosticSummary(activeOrgId).catch(() => null),
      ]);
      setReport(data);
      setDiagSummary(diagRes?.summary ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل التقرير المؤسسي.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, gradeBand]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!report) return;
    const csvContent = formatExecutiveReportCsv(report);
    const bom = '\uFEFF';
    const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `arabic-skills-report-${report.schoolCode}-${report.gradeBand}-${report.generatedAt.slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى اختيار المؤسسة التعليمية أولًا لعرض التقارير والتحليلات التنفيذية.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {report ? `${report.organizationName} (${report.schoolCode})` : activeOrgName} · تقارير
            الإشراف الأكاديمي وإدارة المدرسة
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            التحليلات المؤسسية وإتقان المجالات اللغوية
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            رؤية تنفيذية شاملة لقياس الإتقان المتحقق عبر المجالات الثمانية، ومقارنة الفصول الدراسية،
            وفاعلية الخطط العلاجية، وجودة بنك الأسئلة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            aria-label="تصفية حسب المرحلة الدراسية"
            value={gradeBand}
            onChange={(e) => setGradeBand(e.target.value as GradeBandFilter)}
            className="px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-800"
          >
            {GRADE_BAND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report || loading}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>تصدير التقرير (CSV)</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : report ? (
        <>
          {/* 4-Card Executive KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>الطلاب والنشاط التدريبي</span>
                <Users className="w-4 h-4 text-[#0F5C5C]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {report.kpis.activeStudents} من {report.kpis.totalStudents}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                فصول: {report.kpis.totalClassrooms} · معلمون: {report.kpis.totalTeachers}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>معدل الإتقان المؤسسي</span>
                <BarChart3 className="w-4 h-4 text-[#0369A1]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {report.kpis.averageMasteryScore}%
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                دقة الإجابات: {report.kpis.overallAccuracyRate}% ({report.kpis.totalResponsesLogged}{' '}
                استجابة)
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>المهارات المتحققة مستقلاً</span>
                <Award className="w-4 h-4 text-[#15803D]" />
              </div>
              <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
                {report.kpis.totalVerifiedSkills}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                تحتاج تأسيسًا: {report.kpis.totalFoundationNeeded} · إكمال الواجبات:{' '}
                {report.kpis.assignmentCompletionRate}%
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>أثر الخطط العلاجية</span>
                <TrendingUp className="w-4 h-4 text-[#B45309]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {report.remediationImpact.averageMasteryGain !== null
                  ? `${report.remediationImpact.averageMasteryGain >= 0 ? '+' : ''}${report.remediationImpact.averageMasteryGain}%`
                  : '—'}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                مكتملة: {report.remediationImpact.completedPlans} من{' '}
                {report.remediationImpact.totalPlans} · تحسّن ملحوظ:{' '}
                {report.remediationImpact.improvedPlansCount}
              </div>
            </div>
          </section>

          {/* 8 Arabic Domains Mastery Breakdown */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="w-4 h-4 text-[#0F5C5C]" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  أداء المجالات اللغوية الثمانية
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                متوسط الإتقان وتوزيع حالات التحقق لكل مجال لغوي
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {report.domains.map((domain) => (
                <div
                  key={domain.subjectCode}
                  className="p-4 rounded-lg bg-[#F7F9FA] border border-slate-200/90 flex flex-col justify-between space-y-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-display font-semibold text-sm text-slate-900">
                        {domain.subjectNameAr}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#0F5C5C]">
                        {domain.subjectCode}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between mt-2">
                      <span className="font-display text-xl font-bold text-slate-900 tabular-nums">
                        {domain.averageMasteryScore}%
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {domain.practicedStudentsCount} طالب متدرب
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden mt-2">
                      <div
                        className="h-full bg-[#0F5C5C] rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, domain.averageMasteryScore))}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200/70 text-[11px] text-slate-600 flex items-center justify-between tabular-nums">
                    <span className="text-[#15803D] font-medium">
                      متحقق: {domain.verifiedCount}
                    </span>
                    <span className="text-[#B45309] font-medium">
                      تأسيس: {domain.foundationNeededCount}
                    </span>
                    <span className="text-slate-500">مهارات: {domain.publishedSkillsCount}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Classroom Comparison Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[#0369A1]" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  مقارنة الفصول الدراسية ({report.classrooms.length})
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                بيانات حيّة من سجلات الإتقان والواجبات والخطط العلاجية
              </span>
            </div>

            {report.classrooms.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد فصول دراسية مطابقة للمرحلة المحددة حاليًا.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 font-medium">الفصل والصف</th>
                      <th className="px-6 py-3 font-medium">المعلم</th>
                      <th className="px-6 py-3 font-medium">الطلاب النشطون</th>
                      <th className="px-6 py-3 font-medium">متوسط الإتقان</th>
                      <th className="px-6 py-3 font-medium">إتقان متحقق</th>
                      <th className="px-6 py-3 font-medium">إكمال الواجبات</th>
                      <th className="px-6 py-3 font-medium">خطط علاجية نشطة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {report.classrooms.map((cls) => (
                      <tr key={cls.classroomId} className="hover:bg-slate-50/70">
                        <td className="px-6 py-3.5">
                          <div className="font-medium text-slate-900">{cls.classroomName}</div>
                          <div className="text-xs text-slate-500">
                            الصف {cls.gradeLevel} · {cls.academicYear}
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-700">
                          {cls.teacherName ?? 'غير مسند'}
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-700">
                          {cls.practicedStudentsCount} / {cls.studentCount}
                        </td>
                        <td className="px-6 py-3.5 font-semibold text-slate-900">
                          {cls.averageMasteryScore}%
                        </td>
                        <td className="px-6 py-3.5 text-[#15803D] font-semibold">
                          {cls.verifiedSkillsCount}
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-700">
                          {cls.assignmentCompletionRate}% ({cls.activeAssignmentsCount} واجب)
                        </td>
                        <td className="px-6 py-3.5 text-xs font-medium text-[#B45309]">
                          {cls.activeRemediationCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Bottom Split: Remediation Impact + Recurring Errors & Question Bank Quality */}
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Remediation Effectiveness Tracker */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0F5C5C]" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  فاعلية الخطط العلاجية والتدخلات
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                  <div className="text-slate-500 mb-1">متوسط الإتقان قبل العلاج</div>
                  <div className="font-display text-lg font-bold text-slate-900">
                    {report.remediationImpact.averagePreScore !== null
                      ? `${report.remediationImpact.averagePreScore}%`
                      : '—'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                  <div className="text-slate-500 mb-1">متوسط الإتقان بعد العلاج</div>
                  <div className="font-display text-lg font-bold text-[#15803D]">
                    {report.remediationImpact.averagePostScore !== null
                      ? `${report.remediationImpact.averagePostScore}%`
                      : '—'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                  <div className="text-slate-500 mb-1">نسبة إتمام الخطط</div>
                  <div className="font-display text-lg font-bold text-slate-900">
                    {report.remediationImpact.totalPlans > 0
                      ? `${report.remediationImpact.completionRate}%`
                      : '—'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                  <div className="text-slate-500 mb-1">خطط نشطة قيد المتابعة</div>
                  <div className="font-display text-lg font-bold text-[#B45309]">
                    {report.remediationImpact.activePlans}
                  </div>
                </div>
              </div>

              {/* Question Bank Quality Summary */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-slate-700" />
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    جاهزية وجودة بنك الأسئلة
                  </h3>
                </div>
                <div className="text-xs text-slate-600 space-y-1.5 tabular-nums">
                  <div className="flex items-center justify-between">
                    <span>أسئلة معتمدة ومنشورة للطلاب</span>
                    <span className="font-semibold text-[#15803D]">
                      {report.questionBankQuality.publishedApprovedCount.toLocaleString('en-US')} من{' '}
                      {report.questionBankQuality.totalQuestions.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>بانتظار المراجعة التربوية البشرية</span>
                    <span className="font-semibold text-[#B45309]">
                      {report.questionBankQuality.pendingReviewCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>تحتاج إلى تعديل</span>
                    <span className="font-semibold text-slate-700">
                      {report.questionBankQuality.needsRevisionCount}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Top Recurring Arabic Error Patterns */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  أبرز أنماط الأخطاء اللغوية المتكررة على مستوى المدرسة
                </h2>
                <span className="text-xs text-slate-500">حسب التصنيف التشخيصي الموحّد</span>
              </div>

              {report.topErrorPatterns.length === 0 ? (
                <p className="text-sm text-slate-500 leading-relaxed">
                  لم تُسجَّل أنماط أخطاء كافية بعد ضمن المرحلة المختارة. ستظهر التحليلات هنا تلقائيًا
                  مع بدء جلسات التدريب للطلاب.
                </p>
              ) : (
                <div className="space-y-3">
                  {report.topErrorPatterns.map((pattern) => {
                    const maxOcc = report.topErrorPatterns[0]?.occurrences || 1;
                    const widthPct = Math.round((pattern.occurrences / maxOcc) * 100);
                    const label =
                      ERROR_TYPE_LABELS[pattern.errorType as ErrorType] ?? pattern.errorType;

                    return (
                      <div key={pattern.errorType} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{label}</span>
                          <span className="text-slate-500 tabular-nums">
                            {pattern.occurrences} تكرار · {pattern.affectedStudentsCount} طالب
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#B45309] rounded-full"
                            style={{ width: `${Math.max(8, widthPct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* First-Week School Diagnostic Placement Report */}
          {diagSummary && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#0F5C5C]">
                    تقرير جاهز للأسبوع الدراسي الأول · مبني على الاختبار التشخيصي السريع (5 دقائق)
                  </p>
                  <h2 className="font-display text-base font-bold text-slate-900 mt-0.5">
                    ملخّص التشخيص الأولي وخريطة الفجوات على مستوى المدرسة
                  </h2>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  أتمّ التشخيص: <strong>{diagSummary.assessedStudentsCount}</strong> من{' '}
                  <strong>{diagSummary.totalStudentsInOrg}</strong> طالب (
                  {diagSummary.totalStudentsInOrg > 0 ? `${diagSummary.completionRatePct}%` : '—'}) ·
                  المتوسط العام:{' '}
                  <strong>
                    {diagSummary.assessedStudentsCount > 0 ? `${diagSummary.averageScore}%` : '—'}
                  </strong>
                </div>
              </div>

              {diagSummary.assessedStudentsCount === 0 ? (
                <p className="text-sm text-slate-500">
                  لم يُكمل أي طالب الاختبار التشخيصي الأول بعد؛ فور إكماله من تبويب «التشخيص (5 دقائق)»
                  ستظهر خريطة الفجوات المدرسية هنا تلقائيًا.
                </p>
              ) : (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-3">
                    <h3 className="text-xs font-semibold text-slate-700">
                      أكثر المهارات التي تحتاج تقوية في الأسبوع الأول
                    </h3>
                    <div className="space-y-2.5">
                      {diagSummary.topSchoolGaps.map((g) => (
                        <div
                          key={g.skillId}
                          className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="font-semibold text-slate-900">
                            {g.microSkillTag ? `${g.microSkillTag}: ` : ''}
                            {g.skillTitle}
                          </div>
                          <div className="text-slate-600 tabular-nums shrink-0">
                            متوسط الدقة {g.avgAccuracyPct}% · فجوة لدى {g.studentsWithGap} طالب
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-xs font-semibold text-slate-700">
                      أحدث نتائج الطلاب التشخيصية
                    </h3>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {diagSummary.recentAssessments.map((item, idx) => (
                        <div
                          key={`${item.studentName}-${idx}`}
                          className="p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">{item.studentName}</div>
                            <div className="text-slate-500 tabular-nums">
                              قوة: {item.strengthsCount} · فجوات: {item.gapsCount}
                            </div>
                          </div>
                          <span className="font-display font-bold text-sm text-[#0F5C5C] tabular-nums">
                            {item.overallScore}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
