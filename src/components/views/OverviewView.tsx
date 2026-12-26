import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  CalendarClock,
  GraduationCap,
  HeartHandshake,
  Layers,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient, type MasterySuiteOverviewDto } from '../../lib/apiClient.ts';
import { ROLE_METADATA } from '../../shared/rbac.ts';
import type { OrganizationOverviewDto, PracticeDashboardDto } from '../../shared/types.ts';

export type NavSection =
  | 'overview'
  | 'teacher'
  | 'practice'
  | 'masar'
  | 'ai_tutor'
  | 'tracks'
  | 'parent'
  | 'reports'
  | 'skills'
  | 'questions'
  | 'organizations'
  | 'subscriptions'
  | 'members'
  | 'classrooms'
  | 'audit';

interface OverviewViewProps {
  onNavigate: (section: NavSection, subjectCode?: string) => void;
  onOpenOnboarding: () => void;
}

export function OverviewView({ onNavigate, onOpenOnboarding }: OverviewViewProps) {
  const {
    profile,
    activeOrgId,
    activeOrgName,
    activeRole,
    hasEffectiveActivePermission,
    allOrganizations,
    subjects,
    refreshSession,
  } = useAuth();
  const [overview, setOverview] = useState<OrganizationOverviewDto | null>(null);
  const [studentDashboard, setStudentDashboard] = useState<PracticeDashboardDto | null>(null);
  const [masterySuite, setMasterySuite] = useState<MasterySuiteOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick pilot school bootstrap form when super admin has zero schools yet
  const [pilotName, setPilotName] = useState('');
  const [pilotCity, setPilotCity] = useState('');
  const [creatingPilot, setCreatingPilot] = useState(false);
  const [pilotError, setPilotError] = useState<string | null>(null);

  const isSuperAdmin = activeRole === 'platform_super_admin';
  const isStudentView = activeRole === 'student';
  const isParentView = activeRole === 'parent';
  const showSchoolAdminKpis = !isStudentView && !isParentView;
  const canAccessSkillsMap = !isStudentView && !isParentView;
  const canAccessAiTutor =
    activeRole === 'student' ||
    activeRole === 'teacher' ||
    activeRole === 'academic_supervisor' ||
    activeRole === 'platform_super_admin';

  useEffect(() => {
    if (activeOrgId === null) {
      setOverview(null);
      setStudentDashboard(null);
      setMasterySuite(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    if (isStudentView) {
      Promise.all([
        apiClient.getPracticeDashboard(activeOrgId),
        apiClient.getMasterySuiteOverview(activeOrgId).catch(() => null),
      ])
        .then(([dash, suite]) => {
          if (!cancelled) {
            setStudentDashboard(dash.dashboard);
            setMasterySuite(suite);
            setOverview(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'تعذّر تحميل ملخص تقدمك الشخصي.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (isParentView) {
      setOverview(null);
      setStudentDashboard(null);
      setMasterySuite(null);
      setLoading(false);
    } else {
      apiClient
        .getOrganizationOverview(activeOrgId)
        .then((data) => {
          if (!cancelled) setOverview(data);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المؤسسة.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [activeOrgId, isStudentView, isParentView]);

  const handleCreateFirstSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pilotName.trim()) return;
    setCreatingPilot(true);
    setPilotError(null);
    try {
      await apiClient.createOrganization({
        name: pilotName.trim(),
        city: pilotCity.trim() || undefined,
        stageSummary: '1-12',
        planCode: 'school_pilot',
      });
      setPilotName('');
      setPilotCity('');
      await refreshSession();
    } catch (err) {
      setPilotError(err instanceof Error ? err.message : 'تعذّر إنشاء المدرسة.');
    } finally {
      setCreatingPilot(false);
    }
  };

  const roleInfo = ROLE_METADATA[activeRole];

  return (
    <div className="space-y-8" data-tour-id="main-dashboard">
      {/* Page Title & Contextual Orientation */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {roleInfo.labelAr}
            {overview
              ? ` · ${overview.organization.name} (${overview.organization.schoolCode})`
              : activeOrgName
              ? ` · ${activeOrgName}`
              : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {roleInfo.workspaceTitleAr}
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">{roleInfo.descriptionAr}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenOnboarding}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            دليل الاستخدام التفاعلي
          </button>
          {hasEffectiveActivePermission('org:manage_members') && activeOrgId !== null && (
            <button
              type="button"
              onClick={() => onNavigate('members')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              إدارة المعلمين والطلاب
            </button>
          )}
          {isStudentView && activeOrgId !== null && (
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              بدء التدريب التكيفي
            </button>
          )}
          {isParentView && activeOrgId !== null && (
            <button
              type="button"
              onClick={() => onNavigate('parent')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              فتح بوابة ولي الأمر
            </button>
          )}
        </div>
      </div>

      {/* Empty Tenant State: First-run School Setup */}
      {activeOrgId === null && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          {isSuperAdmin ? (
            <div className="max-w-xl">
              <div className="flex items-center gap-2.5 text-[#0F5C5C] mb-3">
                <Building2 className="w-5 h-5" />
                <h2 className="font-display text-lg font-bold text-slate-900">
                  ابدأ بإنشاء أول مدرسة تجريبية في المنصة
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed mb-6">
                بصفتك مدير المنصة العام، يمكنك إنشاء المدرسة الأولى الآن لتفعيل عزل البيانات، وإضافة
                المعلمين والطلاب، وتجهيز الفصول الدراسية على قاعدة بيانات PostgreSQL الفعلية.
              </p>

              {pilotError && (
                <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                  {pilotError}
                </div>
              )}

              <form onSubmit={handleCreateFirstSchool} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="pilot-school-name"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      اسم المدرسة أو المؤسسة
                    </label>
                    <input
                      id="pilot-school-name"
                      type="text"
                      required
                      minLength={3}
                      value={pilotName}
                      onChange={(e) => setPilotName(e.target.value)}
                      placeholder="مثال: مدارس البيان الأهلية"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#0F5C5C]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pilot-school-city"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      المدينة (اختياري)
                    </label>
                    <input
                      id="pilot-school-city"
                      type="text"
                      value={pilotCity}
                      onChange={(e) => setPilotCity(e.target.value)}
                      placeholder="مثال: الرياض"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#0F5C5C]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={creatingPilot}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {creatingPilot ? 'جاري الإنشاء...' : 'إنشاء المدرسة وبدء التشغيل'}
                </button>
              </form>
            </div>
          ) : (
            <div className="max-w-lg">
              <h2 className="font-display text-lg font-bold text-slate-900 mb-2">
                حسابك بانتظار الربط بمدرسة
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                تم تسجيل دخولك بنجاح بحساب <span className="font-mono text-slate-800">{profile?.email}</span>.
                يرجى التواصل مع مدير مدرستك لإضافتك إلى المدرسة وتحديد دورك (معلم، طالب، مشرف، أو
                ولي أمر)، وستظهر مساحتك التعليمية هنا تلقائيًا فور إضافتك.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {/* Student Personal Learning KPI Strip (zero school admin stats) */}
      {activeOrgId !== null && isStudentView && (
        <section data-tour-id="kpi-strip">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              ملخص تقدّمك الشخصي وإتقانك اللغوي
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>المهارات المتقنة</span>
                  <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                </div>
                <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
                  {studentDashboard?.summary.verifiedCount ?? 0}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  قيد التدريب: {studentDashboard?.summary.inProgressCount ?? 0} · جاهز للتحقق:{' '}
                  {studentDashboard?.summary.candidateCount ?? 0}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>الدقة العامة</span>
                  <Target className="w-4 h-4 text-[#0369A1]" />
                </div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {studentDashboard?.summary.overallAccuracy ?? 0}%
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  إجمالي المحاولات: {studentDashboard?.summary.totalAttempts ?? 0}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>المراجعات المتباعدة</span>
                  <CalendarClock className="w-4 h-4 text-[#B45309]" />
                </div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {masterySuite?.spacedRepetition.dueNowCount ?? 0}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  مستحقة الآن · مجدولة: {masterySuite?.spacedRepetition.scheduledCount ?? 0}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>الشهادات ومختبر الإعراب</span>
                  <Award className="w-4 h-4 text-[#0F5C5C]" />
                </div>
                <div className="font-display text-2xl font-bold text-[#0F5C5C] tabular-nums">
                  {masterySuite?.certificates.length ?? 0}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  شهادة موثّقة · مختبر الإعراب: {masterySuite?.sentenceLab.roleSolvedCount ?? 0}/
                  {masterySuite?.sentenceLab.totalExercises ?? 8}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Parent Portal Dedicated Entry Strip (zero school admin stats) */}
      {activeOrgId !== null && isParentView && (
        <section
          data-tour-id="kpi-strip"
          className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5"
        >
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-[#0F5C5C]">
              <HeartHandshake className="w-4 h-4" />
              <span className="text-xs font-semibold">مساحة متابعة الأسرة الآمنة</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              تابع تقدّم أبنائك وشهادات إتقانهم وخريطة الفجوات اللغوية في مكان واحد
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              تتيح لك بوابة ولي الأمر الاطلاع الفوري على المهارات المتقنة بتحقق مستقل، ونتيجة الاختبار
              التشخيصي الأولي، والشهادات الموثّقة برمز التحقق، وتوصيات الدعم المنزلي والواجبات.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('parent')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
          >
            <span>الدخول إلى بوابة ولي الأمر</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </section>
      )}

      {/* Live Tenant KPI Strip (Administrative / Academic Staff Only) */}
      {activeOrgId !== null && showSchoolAdminKpis && (
        <section data-tour-id="kpi-strip">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              المؤشرات التأسيسية للمؤسسة النشطة
            </h2>
            {isSuperAdmin && (
              <span className="text-xs text-slate-500 tabular-nums">
                إجمالي المؤسسات في المنصة: {allOrganizations.length}
              </span>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
                />
              ))}
            </div>
          ) : overview ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>إجمالي الأعضاء</span>
                  <Users className="w-4 h-4 text-[#0F5C5C]" />
                </div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {overview.counts.totalMembers}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  معلمون: {overview.counts.teachers} · طلاب: {overview.counts.students}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>الفصول الدراسية</span>
                  <GraduationCap className="w-4 h-4 text-[#0369A1]" />
                </div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {overview.counts.classrooms}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  التسكينات النشطة: {overview.counts.enrollments}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>مكملو دليل الاستخدام</span>
                  <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                </div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {overview.counts.onboardingCompletedCount}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  محفوظ في قاعدة البيانات لكل دور
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                  <span>الباقة وسعة الطلاب</span>
                  <Building2 className="w-4 h-4 text-slate-600" />
                </div>
                <div className="font-display text-xl font-bold text-slate-900">
                  {overview.organization.planCode === 'school_pilot'
                    ? 'تجريبية'
                    : overview.organization.planCode === 'school_standard'
                    ? 'قياسية'
                    : 'مؤسسية'}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  الحد الأقصى: {overview.organization.seatLimitStudents} طالب
                </div>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Role-Specific Quick Workspace Actions & AI Tutor Readiness */}
      <section className="grid lg:grid-cols-12 gap-6" data-tour-id="role-actions-section">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            المهام المتاحة لدورك حاليًا
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            جميع الإجراءات التالية مرتبطة مباشرةً بخادم الصلاحيات وقاعدة بيانات PostgreSQL
          </p>

          <div className="divide-y divide-slate-100">
            {(hasEffectiveActivePermission('teacher:view_own_classrooms') ||
              hasEffectiveActivePermission('academic:view_all_classrooms')) &&
              activeOrgId !== null && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      لوحة المعلم، ومتابعة الفصول، والواجبات المهارية
                    </div>
                    <div className="text-xs text-slate-500">
                      مصفوفة إتقان الفصل، تشخيص أنماط الأخطاء، إسناد الواجبات المهارية، وإدارة الخطط العلاجية.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('teacher')}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>فتح لوحة المعلم</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

            {hasEffectiveActivePermission('org:view_reports') && activeOrgId !== null && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    التقارير المؤسسية وتحليلات الإشراف الأكاديمي
                  </div>
                  <div className="text-xs text-slate-500">
                    تحليل المجالات اللغوية الثمانية، تقرير التشخيص الأولي، مقارنة الفصول، وتصدير
                    التقارير بصيغة CSV.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>فتح التقارير</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {(activeRole === 'platform_super_admin' ||
              activeRole === 'academic_supervisor' ||
              activeRole === 'teacher' ||
              hasEffectiveActivePermission('academic:review_content')) && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    بنك الأسئلة والمراجعة التربوية
                  </div>
                  <div className="text-xs text-slate-500">
                    استعراض الأسئلة المصنّفة بالمهارات، بوابة الاعتماد البشري، وتجربة محرّك التصحيح.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('questions')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>فتح بنك الأسئلة</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {hasEffectiveActivePermission('platform:manage_organizations') && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    إدارة المؤسسات والمدارس والاشتراكات
                  </div>
                  <div className="text-xs text-slate-500">
                    إنشاء مدارس جديدة، ضبط حدود المقاعد، والتنقل المعزول بين المؤسسات.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('organizations')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>فتح الإدارة</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {(hasEffectiveActivePermission('platform:manage_subscriptions') ||
              hasEffectiveActivePermission('org:manage_settings')) && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    الاشتراكات والباقات وسعة المقاعد
                  </div>
                  <div className="text-xs text-slate-500">
                    متابعة إشغال مقاعد الطلاب والمعلمين، إدارة حدود الباقات التجارية، وتصدير الملخص
                    التجاري.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('subscriptions')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>إدارة الاشتراكات</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {(hasEffectiveActivePermission('org:manage_members') ||
              activeRole === 'academic_supervisor') &&
              activeOrgId !== null && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      إدارة الأعضاء ومنح الصلاحيات (RBAC)
                    </div>
                    <div className="text-xs text-slate-500">
                      {hasEffectiveActivePermission('org:manage_members')
                        ? 'دعوة المعلمين، الطلاب، المشرفين الأكاديميين، وأولياء الأمور ومنح الصلاحيات الإضافية.'
                        : 'استعراض أعضاء المدرسة ومنح صلاحيات تربوية إضافية للمعلمين.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('members')}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>فتح الأعضاء والصلاحيات</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

            {(hasEffectiveActivePermission('org:manage_classrooms') ||
              hasEffectiveActivePermission('teacher:view_own_classrooms') ||
              hasEffectiveActivePermission('academic:view_all_classrooms')) &&
              activeOrgId !== null && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      الفصول الدراسية وتوزيع الطلاب
                    </div>
                    <div className="text-xs text-slate-500">
                      عرض الفصول المصرح لك بها، إسناد المعلمين، وتسكين الطلاب ضمن نفس المؤسسة فقط.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('classrooms')}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>عرض الفصول</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

            {hasEffectiveActivePermission('org:view_audit_logs') && activeOrgId !== null && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    سجل الأحداث والمراجعة الأمنية
                  </div>
                  <div className="text-xs text-slate-500">
                    متابعة تغييرات الصلاحيات، عمليات الإنشاء، ومحاولات الوصول المعزولة.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('audit')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>استعراض السجل</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeRole === 'platform_super_admin' && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    مساحة التدريب التكيفي وقياس الإتقان
                  </div>
                  <div className="text-xs text-slate-500">
                    تجربة جلسات التدريب التكيفي، تشخيص الأخطاء، واختبار التحقق المستقل من الإتقان.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('practice')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>فتح التدريب</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeRole === 'student' && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    ابدأ تدريبك التكيفي واختبار التحقق من الإتقان
                  </div>
                  <div className="text-xs text-slate-500">
                    تدرّب على مهاراتك اللغوية بصعوبة متدرجة، وراجع التفسير الفوري، وأثبت إتقانك باختبار مستقل.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('practice')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>ابدأ التدريب الآن</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {(activeRole === 'parent' || activeRole === 'platform_super_admin') &&
              activeOrgId !== null && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      بوابة ولي الأمر ومتابعة إتقان الأبناء
                    </div>
                    <div className="text-xs text-slate-500">
                      استعراض المهارات المتقنة بتحقق مستقل، توصيات الدعم المنزلي، وحالة الواجبات
                      المدرسية بلغة مشجّعة ومطمئنة.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('parent')}
                    className={
                      activeRole === 'parent'
                        ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg whitespace-nowrap shrink-0 cursor-pointer'
                        : 'inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C5C] hover:text-[#0B4747] whitespace-nowrap shrink-0 cursor-pointer'
                    }
                  >
                    <span>فتح بوابة ولي الأمر</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              )}
          </div>
        </div>

        {/* Visual Color Taxonomy + AI Tutor & Tracks Orientation */}
        <div
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
          data-tour-id="ai-tutor-entry"
        >
          <div>
            <div className="flex items-center gap-2 text-[#0F5C5C] mb-2">
              <Sparkles className="w-4 h-4" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                الهوية البصرية لمساحات التعلم والمرشد الذكي
              </h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              تميّز المنصة بصريًا بين ست حالات تعليمية بلغة مشجعة لا تُشعر الطالب بالفشل عند الخطأ،
              مع تخصيص دور المرشد الذكي (Gemini) للتفسير والتوجيه دون التدخل في مفتاح التصحيح أو
              قرار الإتقان.
            </p>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {[
                { label: 'التعلّم والشرح', color: 'bg-[#0F5C5C]', desc: 'المفاهيم والقواعد' },
                { label: 'التدريب التكيفي', color: 'bg-[#0369A1]', desc: 'التمارين المتدرجة' },
                { label: 'الإتقان المتحقق', color: 'bg-[#15803D]', desc: 'ثبات الأداء والتحقق' },
                { label: 'التأسيس والعلاج', color: 'bg-[#B45309]', desc: 'دعم المهارات السابقة' },
                { label: 'التقارير والقياس', color: 'bg-slate-700', desc: 'الثقة والأداء' },
                { label: 'إدارة المحتوى', color: 'bg-slate-500', desc: 'المراجعة والاعتماد' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80"
                >
                  <span className={`w-2.5 h-2.5 rounded-sm mt-1 shrink-0 ${item.color}`} />
                  <div>
                    <div className="font-semibold text-slate-800">{item.label}</div>
                    <div className="text-slate-500">{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>المرشد الذكي التربوي (معالجة آمنة عبر الخادم)</span>
            {canAccessAiTutor ? (
              <button
                type="button"
                onClick={() => onNavigate('ai_tutor')}
                className="inline-flex items-center gap-1 font-medium text-[#0F5C5C] hover:text-[#0B4747] cursor-pointer"
              >
                <span>فتح المرشد الذكي</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="text-[#15803D] font-medium">مفعّل لمساحة الطالب والمعلم</span>
            )}
          </div>
        </div>
      </section>

      {/* 8 Core Arabic Domains from PostgreSQL (Staff / Curriculum Roles Only) */}
      {canAccessSkillsMap && (
        <section
          className="bg-white border border-slate-200 rounded-xl p-6"
          data-tour-id="skills-map-section"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#0F5C5C]" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                المجالات الأساسية الثمانية لخريطة المهارات العربية
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('skills', 'all')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C5C] hover:text-[#0B4747] cursor-pointer"
            >
              <span>فتح خريطة المهارات الكاملة ({subjects.length} مجالات)</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {subjects.map((subject) => (
              <button
                key={subject.code}
                type="button"
                onClick={() => onNavigate('skills', subject.code)}
                className="p-4 rounded-lg bg-[#F7F9FA] hover:bg-teal-50/40 border border-slate-200/90 hover:border-teal-300 flex flex-col justify-between text-right transition-colors cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-display font-semibold text-sm text-slate-900">
                      {subject.nameAr}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#0F5C5C] tabular-nums">
                      {subject.code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{subject.description}</p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-200/70 text-[11px] font-medium text-[#0F5C5C] flex items-center justify-between">
                  <span>استعراض مهارات المجال</span>
                  <ArrowLeft className="w-3 h-3" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Three Integrated Educational Tracks */}
      <section
        className="bg-white border border-slate-200 rounded-xl p-6"
        data-tour-id="tracks-section"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              المسارات التعليمية الثلاثة المرتبطة بخريطة المهارات
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tracks', 'graded_grammar')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C5C] hover:text-[#0B4747] cursor-pointer"
          >
            <span>استعراض جميع المسارات</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid md:grid-cols-3 gap-4 text-sm">
          <button
            type="button"
            onClick={() => onNavigate('tracks', 'micro_skills')}
            className="p-4 rounded-lg bg-[#F7F9FA] hover:bg-teal-50/40 border border-slate-200/80 hover:border-teal-300 text-right flex flex-col justify-between transition-colors cursor-pointer"
          >
            <div>
              <div className="font-display font-semibold text-slate-900 mb-1">
                1. مسار المهارات المصغرة والتدريب المستمر
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                تدريب تكيفي دقيق على مهارات قابلة للقياس مع تحقق مستقل من الإتقان وتوجيه علاجي
                للمهارات السابقة.
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-200/70 text-[11px] font-medium text-[#0F5C5C] flex items-center justify-between">
              <span>فتح المسار</span>
              <ArrowLeft className="w-3 h-3" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('tracks', 'linguistic_foundations')}
            className="p-4 rounded-lg bg-[#F7F9FA] hover:bg-teal-50/40 border border-slate-200/80 hover:border-teal-300 text-right flex flex-col justify-between transition-colors cursor-pointer"
          >
            <div>
              <div className="font-display font-semibold text-slate-900 mb-1">
                2. بناء الملكات اللغوية (شبيهات المتون)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                مقررات منظمة بأسلوب شبيهات المتون ذات طبيعة تأسيسية وتراكمية محكمة البناء والتدرج،
                مرتبطة برموز المهارات دون الخلط معها.
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-200/70 text-[11px] font-medium text-[#0F5C5C] flex items-center justify-between">
              <span>فتح المسار</span>
              <ArrowLeft className="w-3 h-3" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('tracks', 'graded_grammar')}
            className="p-4 rounded-lg bg-[#F7F9FA] hover:bg-teal-50/40 border border-slate-200/80 hover:border-teal-300 text-right flex flex-col justify-between transition-colors cursor-pointer"
          >
            <div>
              <div className="font-display font-semibold text-slate-900 mb-1">
                3. النحو المتدرّج (3 مستويات: تأسيسي، متوسط، متقدم)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                بناء نحوي متدرّج عبر 3 مستويات منضبطة: تأسيسي، متوسط، متقدم، قابل للربط
                بالمتطلبات السابقة.
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-200/70 text-[11px] font-medium text-[#0F5C5C] flex items-center justify-between">
              <span>فتح المستويات الثلاثة</span>
              <ArrowLeft className="w-3 h-3" />
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
