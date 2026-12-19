import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CreditCard,
  Download,
  Edit3,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  BILLING_CYCLE_LABELS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PLAN_MAP,
  SUBSCRIPTION_STATUS_LABELS,
  formatCommercialSubscriptionsCsv,
  type BillingCycle,
  type SubscriptionPlanCode,
  type SubscriptionStatus,
} from '../../shared/commercialTracks.ts';
import type {
  OrganizationSubscriptionDetailDto,
  PlatformCommercialSummaryDto,
} from '../../shared/types.ts';

function utilizationBarColor(status: 'healthy' | 'warning' | 'exceeded'): string {
  if (status === 'exceeded') return 'bg-red-600';
  if (status === 'warning') return 'bg-[#B45309]';
  return 'bg-[#0F5C5C]';
}

function utilizationTextColor(status: 'healthy' | 'warning' | 'exceeded'): string {
  if (status === 'exceeded') return 'text-red-700 font-semibold';
  if (status === 'warning') return 'text-[#B45309] font-semibold';
  return 'text-slate-700';
}

export function SubscriptionsView() {
  const { profile, activeOrgId, activeRole, refreshSession } = useAuth();
  const isPlatformAdminView =
    profile?.platformRole === 'platform_super_admin' && activeRole === 'platform_super_admin';

  const [platformOverview, setPlatformOverview] = useState<PlatformCommercialSummaryDto | null>(
    null
  );
  const [orgSub, setOrgSub] = useState<OrganizationSubscriptionDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Super-admin subscription editor state
  const [editingOrg, setEditingOrg] = useState<OrganizationSubscriptionDetailDto | null>(null);
  const [editPlanCode, setEditPlanCode] = useState<SubscriptionPlanCode>('school_pilot');
  const [editStatus, setEditStatus] = useState<SubscriptionStatus>('active');
  const [editBillingCycle, setEditBillingCycle] = useState<BillingCycle>('annual');
  const [editStudentSeats, setEditStudentSeats] = useState(250);
  const [editTeacherSeats, setEditTeacherSeats] = useState(25);
  const [editEndsAt, setEditEndsAt] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (isPlatformAdminView) {
        const { overview } = await apiClient.getPlatformCommercialOverview();
        setPlatformOverview(overview);
        setOrgSub(null);
      } else if (activeOrgId) {
        const { subscription } = await apiClient.getOrganizationSubscription(activeOrgId);
        setOrgSub(subscription);
        setPlatformOverview(null);
      } else {
        setPlatformOverview(null);
        setOrgSub(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات الاشتراكات والمقاعد.');
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdminView, activeOrgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openEditor = (item: OrganizationSubscriptionDetailDto) => {
    setEditingOrg(item);
    setEditPlanCode(item.planCode);
    setEditStatus(item.status);
    setEditBillingCycle(item.billingCycle);
    setEditStudentSeats(item.studentSeats.limit);
    setEditTeacherSeats(item.teacherSeats.limit);
    setEditEndsAt(item.endsAt ? item.endsAt.slice(0, 10) : '');
    setFeedback(null);
  };

  const handleApplyPlanDefaults = (code: SubscriptionPlanCode) => {
    setEditPlanCode(code);
    const spec = SUBSCRIPTION_PLAN_MAP[code];
    if (spec) {
      setEditStudentSeats(spec.defaultStudentSeats);
      setEditTeacherSeats(spec.defaultTeacherSeats);
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrg) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      await apiClient.updateOrganizationSubscription(editingOrg.organizationId, {
        planCode: editPlanCode,
        status: editStatus,
        billingCycle: editBillingCycle,
        seatLimitStudents: editStudentSeats,
        seatLimitTeachers: editTeacherSeats,
        endsAt: editEndsAt.trim() ? editEndsAt.trim() : null,
      });
      setEditingOrg(null);
      await Promise.all([loadData(), refreshSession()]);
      setFeedback({
        type: 'success',
        text: `تم تحديث باقة الاشتراك وحدود المقاعد لمؤسسة «${editingOrg.organizationName}» وتسجيل التغيير في سجل الأحداث.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ تعديلات الاشتراك.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExportCsv = () => {
    if (!platformOverview) return;
    const csv = formatCommercialSubscriptionsCsv(platformOverview.organizations);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `arabic-skills-subscriptions-${platformOverview.generatedAt.slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {isPlatformAdminView
              ? 'الإدارة التجارية للمنصة · الاشتراكات وسعة المقاعد'
              : 'إدارة المدرسة · الباقة وسعة المقاعد'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {isPlatformAdminView
              ? 'إدارة باقات الاشتراك والتوسع التجاري'
              : 'باقة الاشتراك وحدود المقاعد للمؤسسة'}
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            {isPlatformAdminView
              ? 'متابعة إشغال مقاعد الطلاب والمعلمين عبر جميع المؤسسات، تعديل الباقات وحدود السعة، وتصدير الملخص التجاري.'
              : 'استعراض تفاصيل الباقة الحالية ونسبة استهلاك مقاعد الطلاب والمعلمين، ومقارنة الباقات المؤسسية المتاحة.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>

          {isPlatformAdminView && (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!platformOverview || loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>تصدير التقرير التجاري (CSV)</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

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
      ) : isPlatformAdminView && platformOverview ? (
        <>
          {/* Platform-Wide Commercial KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>المؤسسات والاشتراكات</span>
                <Building2 className="w-4 h-4 text-[#0F5C5C]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {platformOverview.totals.organizationsCount}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                نشط: {platformOverview.totals.activeSubscriptionsCount} · تجريبي:{' '}
                {platformOverview.totals.trialSubscriptionsCount}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>إشغال مقاعد الطلاب</span>
                <Users className="w-4 h-4 text-[#0369A1]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {platformOverview.totals.totalStudentsUsed} /{' '}
                {platformOverview.totals.totalStudentsLimit}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                نسبة الإشغال الكلية:{' '}
                {platformOverview.totals.totalStudentsLimit > 0
                  ? Math.round(
                      (platformOverview.totals.totalStudentsUsed /
                        platformOverview.totals.totalStudentsLimit) *
                        100
                    )
                  : 0}
                %
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>إشغال مقاعد المعلمين</span>
                <ShieldCheck className="w-4 h-4 text-[#15803D]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {platformOverview.totals.totalTeachersUsed} /{' '}
                {platformOverview.totals.totalTeachersLimit}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                مؤسسات تقترب من الحد الأقصى: {platformOverview.totals.nearOrOverQuotaOrgsCount}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                <span>القيمة السنوية المرجعية</span>
                <CreditCard className="w-4 h-4 text-[#B45309]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {platformOverview.totals.estimatedAnnualValueSar.toLocaleString('ar-SA')} ر.س
              </div>
              <div className="text-xs text-slate-500 mt-1">
                وفق جدول الباقات التجارية المعتمد
              </div>
            </div>
          </section>

          {/* Organizations Subscriptions Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                اشتراكات المؤسسات وإشغال المقاعد ({platformOverview.organizations.length})
              </h2>
              <span className="text-xs text-slate-500">
                يُطبَّق حد المقاعد تلقائيًا عند إضافة طلاب أو معلمين جدد
              </span>
            </div>

            {platformOverview.organizations.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد مؤسسات مسجلة بعد.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 font-medium">المؤسسة والرمز</th>
                      <th className="px-6 py-3 font-medium">الباقة والحالة</th>
                      <th className="px-6 py-3 font-medium">مقاعد الطلاب</th>
                      <th className="px-6 py-3 font-medium">مقاعد المعلمين</th>
                      <th className="px-6 py-3 font-medium">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {platformOverview.organizations.map((org) => {
                      const plan = SUBSCRIPTION_PLAN_MAP[org.planCode];
                      return (
                        <tr key={org.organizationId} className="hover:bg-slate-50/70">
                          <td className="px-6 py-3.5">
                            <div className="font-semibold text-slate-900">
                              {org.organizationName}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {org.schoolCode}
                              {org.city ? ` · ${org.city}` : ''}
                            </div>
                          </td>

                          <td className="px-6 py-3.5 text-xs">
                            <div className="font-medium text-slate-900">
                              {plan?.nameAr ?? org.planCode}
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              {SUBSCRIPTION_STATUS_LABELS[org.status]} ·{' '}
                              {BILLING_CYCLE_LABELS[org.billingCycle]}
                            </div>
                          </td>

                          <td className="px-6 py-3.5 text-xs min-w-[170px]">
                            <div className="flex items-center justify-between mb-1">
                              <span className={utilizationTextColor(org.studentSeats.status)}>
                                {org.studentSeats.used} / {org.studentSeats.limit}
                              </span>
                              <span className="text-slate-500">{org.studentSeats.percent}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${utilizationBarColor(org.studentSeats.status)}`}
                                style={{ width: `${Math.min(100, org.studentSeats.percent)}%` }}
                              />
                            </div>
                          </td>

                          <td className="px-6 py-3.5 text-xs min-w-[170px]">
                            <div className="flex items-center justify-between mb-1">
                              <span className={utilizationTextColor(org.teacherSeats.status)}>
                                {org.teacherSeats.used} / {org.teacherSeats.limit}
                              </span>
                              <span className="text-slate-500">{org.teacherSeats.percent}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${utilizationBarColor(org.teacherSeats.status)}`}
                                style={{ width: `${Math.min(100, org.teacherSeats.percent)}%` }}
                              />
                            </div>
                          </td>

                          <td className="px-6 py-3.5">
                            <button
                              type="button"
                              onClick={() => openEditor(org)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>تعديل الباقة</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : orgSub ? (
        /* Organization Admin View: Read-Only Subscription & Live Quota Usage */
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500">
                {orgSub.organizationName} · {orgSub.schoolCode}
              </p>
              <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                {SUBSCRIPTION_PLAN_MAP[orgSub.planCode]?.nameAr ?? orgSub.planCode}
              </h2>
            </div>
            <div className="text-xs text-slate-600 tabular-nums">
              الحالة:{' '}
              <strong className="text-[#15803D]">
                {SUBSCRIPTION_STATUS_LABELS[orgSub.status]}
              </strong>{' '}
              · دورة الفوترة: <strong>{BILLING_CYCLE_LABELS[orgSub.billingCycle]}</strong>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6 tabular-nums">
            <div className="p-4 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">سعة مقاعد الطلاب</span>
                <span className={utilizationTextColor(orgSub.studentSeats.status)}>
                  {orgSub.studentSeats.used} من {orgSub.studentSeats.limit} (
                  {orgSub.studentSeats.percent}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${utilizationBarColor(orgSub.studentSeats.status)}`}
                  style={{ width: `${Math.min(100, orgSub.studentSeats.percent)}%` }}
                />
              </div>
              <p className="text-xs text-slate-500">
                المتبقي: {orgSub.studentSeats.remaining} مقعد طالب
              </p>
            </div>

            <div className="p-4 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">سعة مقاعد المعلمين</span>
                <span className={utilizationTextColor(orgSub.teacherSeats.status)}>
                  {orgSub.teacherSeats.used} من {orgSub.teacherSeats.limit} (
                  {orgSub.teacherSeats.percent}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${utilizationBarColor(orgSub.teacherSeats.status)}`}
                  style={{ width: `${Math.min(100, orgSub.teacherSeats.percent)}%` }}
                />
              </div>
              <p className="text-xs text-slate-500">
                المتبقي: {orgSub.teacherSeats.remaining} مقعد معلم
              </p>
            </div>
          </div>

          {(orgSub.studentSeats.status !== 'healthy' ||
            orgSub.teacherSeats.status !== 'healthy') && (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                تقترب المؤسسة من الحد الأقصى للمقاعد المخصصة. يرجى التواصل مع مدير المنصة العام
                لترقية الباقة أو توسيع السعة قبل إضافة دفعات جديدة من الطلاب أو المعلمين.
              </span>
            </div>
          )}
        </section>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
          يرجى اختيار مؤسسة تعليمية أولًا لعرض تفاصيل الباقة وسعة المقاعد.
        </div>
      )}

      {/* Commercial Plans Comparison Matrix (Concrete Limits & Audience) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="mb-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            مقارنة الباقات المؤسسية المتاحة للمدارس
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            باقات واضحة بسعات مقاعد محددة ومسارات تعليمية متكاملة لجميع المراحل (١–١٢)
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isCurrent = orgSub?.planCode === plan.code;
            return (
              <div
                key={plan.code}
                className={`p-5 rounded-xl border flex flex-col justify-between gap-4 ${
                  isCurrent ? 'border-[#0F5C5C] bg-teal-50/30' : 'border-slate-200 bg-[#F7F9FA]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F5C5C]">{plan.nameAr}</span>
                    {isCurrent && <span className="text-[#15803D] font-semibold">باقتك الحالية</span>}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{plan.audienceAr}</p>
                  <div className="pt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
                    {plan.annualReferenceSar === 0
                      ? 'تشغيل تجريبي'
                      : `${plan.annualReferenceSar.toLocaleString('ar-SA')} ر.س / سنويًا`}
                  </div>
                </div>

                <dl className="space-y-2 pt-3 border-t border-slate-200/80 text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-500">سعة الطلاب الافتراضية</dt>
                    <dd className="font-semibold text-slate-900">{plan.defaultStudentSeats} طالب</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-500">سعة المعلمين الافتراضية</dt>
                    <dd className="font-semibold text-slate-900">{plan.defaultTeacherSeats} معلم</dd>
                  </div>
                  <div className="pt-1 text-slate-600">
                    <dt className="text-slate-500 mb-0.5">المسارات المشمولة:</dt>
                    <dd>{plan.includedTracksAr}</dd>
                  </div>
                  <div className="text-slate-600">
                    <dt className="text-slate-500 mb-0.5">التقارير والحوكمة:</dt>
                    <dd>{plan.reportingScopeAr}</dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      </section>

      {/* Super Admin Subscription Editor Modal */}
      {editingOrg && isPlatformAdminView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  تعديل الباقة وحدود المقاعد
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingOrg.organizationName} ({editingOrg.schoolCode})
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setEditingOrg(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSubscription} className="p-6 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="sub-plan"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    الباقة التجارية
                  </label>
                  <select
                    id="sub-plan"
                    value={editPlanCode}
                    onChange={(e) =>
                      handleApplyPlanDefaults(e.target.value as SubscriptionPlanCode)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SUBSCRIPTION_PLANS.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sub-status"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    حالة الاشتراك
                  </label>
                  <select
                    id="sub-status"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as SubscriptionStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="active">نشط</option>
                    <option value="trial">فترة تجريبية</option>
                    <option value="past_due">مستحق التجديد</option>
                    <option value="cancelled">ملغى (إيقاف إضافة المقاعد)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sub-students"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    حد مقاعد الطلاب (المستخدم حاليًا: {editingOrg.studentSeats.used})
                  </label>
                  <input
                    id="sub-students"
                    type="number"
                    required
                    min={10}
                    max={50000}
                    value={editStudentSeats}
                    onChange={(e) => setEditStudentSeats(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sub-teachers"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    حد مقاعد المعلمين (المستخدم حاليًا: {editingOrg.teacherSeats.used})
                  </label>
                  <input
                    id="sub-teachers"
                    type="number"
                    required
                    min={1}
                    max={5000}
                    value={editTeacherSeats}
                    onChange={(e) => setEditTeacherSeats(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sub-cycle"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    دورة الفوترة
                  </label>
                  <select
                    id="sub-cycle"
                    value={editBillingCycle}
                    onChange={(e) => setEditBillingCycle(e.target.value as BillingCycle)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="annual">سنوي</option>
                    <option value="monthly">شهري</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sub-ends"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    تاريخ التجديد / الانتهاء (اختياري)
                  </label>
                  <input
                    id="sub-ends"
                    type="date"
                    value={editEndsAt}
                    onChange={(e) => setEditEndsAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingOrg(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {savingEdit ? 'جاري الحفظ...' : 'حفظ تعديلات الاشتراك'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
