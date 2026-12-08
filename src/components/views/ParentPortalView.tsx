import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  HeartHandshake,
  RefreshCw,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import type { ParentChildSummaryDto, ParentPortalDashboardDto } from '../../shared/types.ts';
import type { NavSection } from './OverviewView.tsx';

interface ParentPortalViewProps {
  onNavigate?: (section: NavSection) => void;
}

const SUBMISSION_STATUS_AR: Record<string, string> = {
  not_started: 'لم يبدأ بعد',
  in_progress: 'قيد التنفيذ',
  submitted: 'مُنجز ومُسلَّم',
  reviewed: 'تمت مراجعته من المعلم',
};

function formatDateAr(iso: string | null): string {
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

export function ParentPortalView({ onNavigate }: ParentPortalViewProps) {
  const { activeOrgId, activeOrgName } = useAuth();
  const [dashboard, setDashboard] = useState<ParentPortalDashboardDto | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!activeOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const { dashboard: data } = await apiClient.getParentPortalDashboard(activeOrgId);
      setDashboard(data);
      setSelectedStudentId((prev) => {
        if (prev && data.children.some((c) => c.studentId === prev)) {
          return prev;
        }
        return data.children[0]?.studentId ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات بوابة ولي الأمر.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى اختيار المؤسسة التعليمية أولًا لعرض بوابة ولي الأمر.
      </div>
    );
  }

  const activeChild: ParentChildSummaryDto | null =
    dashboard?.children.find((c) => c.studentId === selectedStudentId) ??
    dashboard?.children[0] ??
    null;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {dashboard?.organizationName ?? activeOrgName}
            {dashboard?.isAdminPreview ? ' · وضع معاينة مدير المنصة' : ' · بوابة ولي الأمر'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            متابعة تقدّم الأبناء وإتقان المهارات العربية
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            ملخص مطمئن وواضح يبرز المهارات التي أتقنها الابن بتحقق مستقل، والمهارات التي تحتاج إلى
            دعم منزلي هادئ، إلى جانب حالة الواجبات المدرسية الحالية.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors self-start md:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث التقرير</span>
        </button>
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
      ) : !dashboard || dashboard.children.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl">
          <div className="flex items-center gap-2.5 text-[#0F5C5C] mb-3">
            <UserCheck className="w-5 h-5" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              {dashboard?.isAdminPreview
                ? 'لا يوجد طلاب مسجلون في هذه المؤسسة بعد'
                : 'لا يوجد أبناء مرتبطون بحسابك حاليًا'}
            </h2>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            {dashboard?.isAdminPreview
              ? 'يمكنك إضافة طلاب وأولياء أمور وربط كل طالب بولي أمره من صفحة الأعضاء والصلاحيات لتظهر بياناتهم هنا فورًا.'
              : 'لحماية خصوصية الطلاب، لا تظهر هنا إلا بيانات الأبناء المرتبطين بحسابك مباشرة. يرجى التواصل مع إدارة المدرسة لربط حسابك بأبنائك من قائمة الأعضاء والصلاحيات.'}
          </p>
          {dashboard?.isAdminPreview && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('members')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
            >
              الانتقال إلى الأعضاء والصلاحيات
            </button>
          )}
        </section>
      ) : (
        <>
          {/* Child Selector Bar */}
          {dashboard.children.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {dashboard.children.map((child) => {
                const isSelected = child.studentId === activeChild?.studentId;
                return (
                  <button
                    key={child.studentId}
                    type="button"
                    onClick={() => setSelectedStudentId(child.studentId)}
                    className={`px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {child.fullName} · الصف {child.gradeLevel}
                  </button>
                );
              })}
            </div>
          )}

          {activeChild && (
            <div className="space-y-6">
              {/* Student Identity Strip */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {activeChild.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    الصف {activeChild.gradeLevel}
                    {activeChild.classroomNames.length > 0
                      ? ` · الفصل: ${activeChild.classroomNames.join('، ')}`
                      : ' · غير مسكّن في فصل بعد'}
                    {activeChild.guardianName ? ` · ولي الأمر: ${activeChild.guardianName}` : ''}
                  </p>
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  آخر نشاط تدريبي: {formatDateAr(activeChild.lastActivityAt)}
                </div>
              </div>

              {/* 4 Encouraging KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>مهارات متقنة بتحقق مستقل</span>
                    <Award className="w-4 h-4 text-[#15803D]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
                    {activeChild.summary.verifiedCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    جاهزة للتحقق: {activeChild.summary.candidateCount} · قيد التقدم:{' '}
                    {activeChild.summary.inProgressCount}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>متوسط الإتقان العام</span>
                    <Sparkles className="w-4 h-4 text-[#0F5C5C]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {activeChild.summary.averageMasteryScore}%
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    دقة الإجابات: {activeChild.summary.overallAccuracy}% ({activeChild.summary.totalAttempts}{' '}
                    محاولة)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>الواجبات المدرسية المنجزة</span>
                    <ClipboardCheck className="w-4 h-4 text-[#0369A1]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {activeChild.summary.completedAssignmentsCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    بانتظار الإكمال: {activeChild.summary.pendingAssignmentsCount}
                    {activeChild.summary.overdueAssignmentsCount > 0
                      ? ` · متأخر: ${activeChild.summary.overdueAssignmentsCount}`
                      : ''}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>مهارات تحتاج دعمًا وتأسيسًا</span>
                    <HeartHandshake className="w-4 h-4 text-[#B45309]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
                    {activeChild.summary.foundationNeededCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    خطط دعم نشطة: {activeChild.summary.activeRemediationCount}
                  </div>
                </div>
              </div>

              {/* Actionable Home Support Guidance */}
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="flex items-center gap-2 mb-3">
                  <HeartHandshake className="w-4 h-4 text-[#0F5C5C]" />
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    توصيات الدعم والتشجيع المنزلي
                  </h3>
                </div>
                <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                  {activeChild.homeSupportTips.map((tip, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80"
                    >
                      <span className="font-display font-bold text-[#0F5C5C] text-xs mt-0.5 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Two-Column Breakdown: Verified Strengths vs Support Needed */}
              <div className="grid lg:grid-cols-2 gap-6">
                {/* Strengths & Verified Skills */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        نقاط القوة والإتقان المتحقق ({activeChild.verifiedSkills.length})
                      </h3>
                    </div>
                  </div>

                  {activeChild.verifiedSkills.length === 0 ? (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      بمجرد إتمام الابن لاختبار التحقق المستقل دون تلميحات في أي مهارة، ستظهر هنا
                      كإنجاز موثّق.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeChild.verifiedSkills.map((sk) => (
                        <div key={sk.skillId} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {sk.skillTitle}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {sk.subjectNameAr} · تم التحقق في {formatDateAr(sk.verifiedAt)}
                            </div>
                          </div>
                          <div className="text-sm font-bold text-[#15803D] tabular-nums shrink-0">
                            {sk.masteryScore}%
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Skills Needing Foundation / Home Support */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#B45309]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        مهارات تحتاج دعمًا وتأسيسًا ({activeChild.supportNeededSkills.length})
                      </h3>
                    </div>
                  </div>

                  {activeChild.supportNeededSkills.length === 0 ? (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      لا توجد مهارات متعثرة حاليًا؛ يسير التقدّم بصورة مطمئنة ومنتظمة.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeChild.supportNeededSkills.map((sk) => (
                        <div key={sk.skillId} className="py-3 space-y-1">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-sm font-semibold text-slate-900">
                              {sk.skillTitle}
                            </div>
                            <div className="text-sm font-semibold text-[#B45309] tabular-nums shrink-0">
                              {sk.masteryScore}%
                            </div>
                          </div>
                          <div className="text-xs text-slate-500">
                            {sk.subjectNameAr}
                            {sk.prerequisiteSkillTitle
                              ? ` · يُنصح بمراجعة المهارة السابقة: ${sk.prerequisiteSkillTitle}`
                              : ' · يُنصح بجلسة تأسيس قصيرة وهادئة'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Active Classroom Assignments */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#0369A1]" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      الواجبات المدرسية الحالية ({activeChild.assignments.length})
                    </h3>
                  </div>
                </div>

                {activeChild.assignments.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    لا توجد واجبات مهارية نشطة مسندة لابنك حاليًا.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">الواجب والمهارة</th>
                          <th className="px-6 py-3 font-medium">الفصل والمعلم</th>
                          <th className="px-6 py-3 font-medium">موعد التسليم</th>
                          <th className="px-6 py-3 font-medium">الحالة والدرجة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeChild.assignments.map((asg) => (
                          <tr key={asg.assignmentId} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3.5">
                              <div className="font-medium text-slate-900">{asg.title}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{asg.skillTitle}</div>
                            </td>
                            <td className="px-6 py-3.5 text-xs text-slate-600">
                              {asg.classroomName} · {asg.teacherName}
                            </td>
                            <td className="px-6 py-3.5 text-xs tabular-nums">
                              <span
                                className={
                                  asg.isOverdue ? 'text-[#B45309] font-semibold' : 'text-slate-600'
                                }
                              >
                                {formatDateAr(asg.dueAt)}
                                {asg.isOverdue ? ' (متأخر)' : ''}
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-xs tabular-nums">
                              <span
                                className={
                                  asg.submissionStatus === 'submitted' ||
                                  asg.submissionStatus === 'reviewed'
                                    ? 'text-[#15803D] font-semibold'
                                    : 'text-slate-700'
                                }
                              >
                                {SUBMISSION_STATUS_AR[asg.submissionStatus] ?? asg.submissionStatus}
                              </span>
                              {asg.achievedScore !== null && (
                                <span className="text-slate-500"> · {asg.achievedScore}%</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* In-Progress Skills */}
              {activeChild.inProgressSkills.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
                    مهارات يتدرّب عليها حاليًا ({activeChild.inProgressSkills.length})
                  </h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {activeChild.inProgressSkills.map((sk) => (
                      <div
                        key={sk.skillId}
                        className="p-4 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-semibold text-slate-900">{sk.skillTitle}</div>
                          <span className="text-xs font-bold text-[#0369A1] tabular-nums">
                            {sk.masteryScore}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0369A1] rounded-full"
                            style={{ width: `${Math.min(100, Math.max(0, sk.masteryScore))}%` }}
                          />
                        </div>
                        <div className="text-xs text-slate-500">
                          {sk.subjectNameAr} ·{' '}
                          {sk.verificationStatus === 'candidate'
                            ? 'جاهز لاختبار التحقق المستقل'
                            : `${sk.attemptsCount} محاولة تدريبية`}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
