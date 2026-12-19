import { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Check,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  SUBSCRIPTION_PLAN_MAP,
  type SubscriptionPlanCode,
} from '../../shared/commercialTracks.ts';
import {
  ORGANIZATION_STATUS_LABELS,
  computeSubscriptionDurationMeta,
  type OrganizationStatus,
} from '../../shared/organizationManagement.ts';
import type { OrganizationSummaryDto } from '../../shared/types.ts';
import { OrganizationDeleteModal } from '../organizations/OrganizationDeleteModal.tsx';
import { OrganizationManageModal } from '../organizations/OrganizationManageModal.tsx';

type OrgFilterTab = 'all' | 'active' | 'trial' | 'suspended' | 'expiring';

export function OrganizationsView() {
  const {
    profile,
    allOrganizations,
    memberships,
    activeOrgId,
    setActiveOrgId,
    refreshSession,
  } = useAuth();

  const isSuperAdmin = profile?.platformRole === 'platform_super_admin';

  // Create form toggle (open automatically when 0 schools exist)
  const [showCreateForm, setShowCreateForm] = useState(allOrganizations.length === 0);

  // Create new organization form (platform_super_admin)
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [stageSummary, setStageSummary] = useState('1-12');
  const [initialStatus, setInitialStatus] = useState<'active' | 'trial'>('active');
  const [planCode, setPlanCode] = useState<SubscriptionPlanCode>('school_pilot');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [seatLimitStudents, setSeatLimitStudents] = useState(250);
  const [seatLimitTeachers, setSeatLimitTeachers] = useState(25);
  const [durationPreset, setDurationPreset] = useState<string>('365');
  const [customEndsAt, setCustomEndsAt] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Filters & interactive modals
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrgFilterTab>('all');
  const [managingOrg, setManagingOrg] = useState<OrganizationSummaryDto | null>(null);
  const [deletingOrg, setDeletingOrg] = useState<OrganizationSummaryDto | null>(null);
  const [busyToggleOrgId, setBusyToggleOrgId] = useState<number | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // School Admin (non-super-admin) basic settings form
  const activeOrg: OrganizationSummaryDto | undefined = allOrganizations.find(
    (o) => o.id === activeOrgId
  );
  const activeMembership = memberships.find((m) => m.organizationId === activeOrgId);
  const [editName, setEditName] = useState(activeOrg?.name ?? activeMembership?.organizationName ?? '');
  const [editCity, setEditCity] = useState(activeOrg?.city ?? '');
  const [savingSettings, setSavingSettings] = useState(false);

  const handlePlanPresetChange = (nextPlan: SubscriptionPlanCode) => {
    setPlanCode(nextPlan);
    const preset = SUBSCRIPTION_PLAN_MAP[nextPlan];
    if (preset) {
      setSeatLimitStudents(preset.defaultStudentSeats);
      setSeatLimitTeachers(preset.defaultTeacherSeats);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const durationDays =
        durationPreset === 'open' || durationPreset === 'custom'
          ? null
          : Number(durationPreset);
      const endsAt =
        durationPreset === 'custom' && customEndsAt ? `${customEndsAt}T23:59:59Z` : null;

      const res = await apiClient.createOrganization({
        name,
        city: city || undefined,
        stageSummary,
        status: initialStatus,
        planCode,
        billingCycle,
        seatLimitStudents,
        seatLimitTeachers,
        durationDays,
        endsAt,
        adminEmail: adminEmail.trim() || null,
        adminFullName: adminFullName.trim() || null,
      });
      setName('');
      setCity('');
      setAdminEmail('');
      setAdminFullName('');
      setCustomEndsAt('');
      setShowCreateForm(false);
      await refreshSession();
      setActiveOrgId(res.organization.id);
      setFeedback({
        type: 'success',
        text: `تم إنشاء المؤسسة "${res.organization.name}" برمز ${res.organization.schoolCode} بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إنشاء المؤسسة.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickToggleStatus = async (org: OrganizationSummaryDto) => {
    const nextStatus: OrganizationStatus = org.status === 'suspended' ? 'active' : 'suspended';
    setBusyToggleOrgId(org.id);
    setFeedback(null);
    try {
      await apiClient.updateOrganization(org.id, { status: nextStatus });
      await refreshSession();
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'suspended'
            ? `تم إيقاف مؤسسة "${org.name}" مؤقتًا وتجميد وصول مستخدميها.`
            : `تم إعادة تفعيل مؤسسة "${org.name}" بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تغيير حالة المؤسسة.',
      });
    } finally {
      setBusyToggleOrgId(null);
    }
  };

  const handleSaveSchoolSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId) return;
    setSavingSettings(true);
    setFeedback(null);
    try {
      await apiClient.updateOrganization(activeOrgId, {
        name: editName.trim() || undefined,
        city: editCity.trim() || null,
      });
      await refreshSession();
      setFeedback({ type: 'success', text: 'تم حفظ إعدادات المؤسسة بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث الإعدادات.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  // Super Admin KPIs & filtered list
  const superAdminStats = useMemo(() => {
    let active = 0;
    let trial = 0;
    let suspended = 0;
    let expiringOrExpired = 0;

    for (const org of allOrganizations) {
      if (org.status === 'suspended') suspended += 1;
      else if (org.status === 'trial') trial += 1;
      else active += 1;

      const dur = computeSubscriptionDurationMeta(org.endsAt);
      if (dur.state === 'expiring_soon' || dur.state === 'expired') {
        expiringOrExpired += 1;
      }
    }
    return {
      total: allOrganizations.length,
      active,
      trial,
      suspended,
      expiringOrExpired,
    };
  }, [allOrganizations]);

  const filteredSuperOrgs = useMemo(() => {
    return allOrganizations.filter((org) => {
      const dur = computeSubscriptionDurationMeta(org.endsAt);
      if (statusFilter === 'active' && org.status !== 'active') return false;
      if (statusFilter === 'trial' && org.status !== 'trial') return false;
      if (statusFilter === 'suspended' && org.status !== 'suspended') return false;
      if (
        statusFilter === 'expiring' &&
        dur.state !== 'expiring_soon' &&
        dur.state !== 'expired'
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          org.name.toLowerCase().includes(q) ||
          org.schoolCode.toLowerCase().includes(q) ||
          (org.city ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allOrganizations, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {isSuperAdmin
              ? 'مركز التحكم الشامل لمدير المنصة العام · إضافة وتعديل وتمديد وإيقاف وحذف المؤسسات'
              : 'إعدادات المؤسسة التعليمية'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {isSuperAdmin ? 'إدارة المؤسسات والمدارس' : 'إعدادات المؤسسة'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            كل مؤسسة معزولة بالكامل في قاعدة البيانات ببياناتها واشتراكها ومدتها وحدود مقاعدها الخاصة.
          </p>
        </div>

        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreateForm ? 'إخفاء نموذج الإضافة' : 'إضافة مؤسسة جديدة'}</span>
          </button>
        )}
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

      {/* Platform Super Admin KPI Strip */}
      {isSuperAdmin && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500 mb-1">إجمالي المؤسسات</div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {superAdminStats.total}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              نشطة: {superAdminStats.active} · تجريبية: {superAdminStats.trial}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500 mb-1">المؤسسات النشطة</div>
            <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
              {superAdminStats.active}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">تعمل بصلاحيات كاملة</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500 mb-1">موقوفة مؤقتًا</div>
            <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
              {superAdminStats.suspended}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">الوصول مجمّد للمستخدمين</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500 mb-1">قريبة الانتهاء / منتهية</div>
            <div className="font-display text-2xl font-bold text-[#0369A1] tabular-nums">
              {superAdminStats.expiringOrExpired}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">خلال ١٤ يومًا أو أقل</div>
          </div>
        </section>
      )}

      {/* Create Organization Form (Platform Super Admin) */}
      {isSuperAdmin && showCreateForm && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              إنشاء مؤسسة تعليمية جديدة مع تحديد المدة والباقة
            </h2>
          </div>

          <form onSubmit={handleCreate} className="space-y-5">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="org-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  اسم المدرسة / المؤسسة *
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  minLength={3}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: أكاديمية الفصاحة النموذجية"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="org-city" className="block text-xs font-medium text-slate-700 mb-1.5">
                  المدينة
                </label>
                <input
                  id="org-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="الرياض / القاهرة / جدة..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="org-stage" className="block text-xs font-medium text-slate-700 mb-1.5">
                  نطاق الصفوف
                </label>
                <select
                  id="org-stage"
                  value={stageSummary}
                  onChange={(e) => setStageSummary(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="1-12">جميع المراحل (١–١٢)</option>
                  <option value="1-6">المرحلة الابتدائية (١–٦)</option>
                  <option value="7-9">المرحلة المتوسطة (٧–٩)</option>
                  <option value="10-12">المرحلة الثانوية (١٠–١٢)</option>
                </select>
              </div>

              <div>
                <label htmlFor="org-plan" className="block text-xs font-medium text-slate-700 mb-1.5">
                  باقة الاشتراك
                </label>
                <select
                  id="org-plan"
                  value={planCode}
                  onChange={(e) => handlePlanPresetChange(e.target.value as SubscriptionPlanCode)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="school_pilot">باقة تجريبية (Pilot)</option>
                  <option value="school_standard">باقة قياسية (Standard)</option>
                  <option value="school_enterprise">باقة مؤسسية (Enterprise)</option>
                </select>
              </div>

              <div>
                <label htmlFor="org-status-init" className="block text-xs font-medium text-slate-700 mb-1.5">
                  حالة التشغيل الأولية
                </label>
                <select
                  id="org-status-init"
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as 'active' | 'trial')}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">نشطة</option>
                  <option value="trial">تجريبية (Trial)</option>
                </select>
              </div>

              <div>
                <label htmlFor="org-duration" className="block text-xs font-medium text-slate-700 mb-1.5">
                  مدة الاشتراك
                </label>
                <select
                  id="org-duration"
                  value={durationPreset}
                  onChange={(e) => setDurationPreset(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="30">٣٠ يومًا (فترة تجريبية)</option>
                  <option value="90">٩٠ يومًا (فصل دراسي)</option>
                  <option value="180">١٨٠ يومًا (٦ أشهر)</option>
                  <option value="365">٣٦٥ يومًا (عام كامل)</option>
                  <option value="open">مدة مفتوحة (بدون انتهاء)</option>
                  <option value="custom">تحديد تاريخ انتهاء مخصص</option>
                </select>
              </div>

              {durationPreset === 'custom' && (
                <div>
                  <label htmlFor="org-custom-end" className="block text-xs font-medium text-slate-700 mb-1.5">
                    تاريخ انتهاء الاشتراك
                  </label>
                  <input
                    id="org-custom-end"
                    type="date"
                    required
                    value={customEndsAt}
                    onChange={(e) => setCustomEndsAt(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                  />
                </div>
              )}

              <div>
                <label htmlFor="org-cycle" className="block text-xs font-medium text-slate-700 mb-1.5">
                  دورة الفوترة
                </label>
                <select
                  id="org-cycle"
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'annual')}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="annual">سنوي</option>
                  <option value="monthly">شهري</option>
                </select>
              </div>

              <div>
                <label htmlFor="org-seats-s" className="block text-xs font-medium text-slate-700 mb-1.5">
                  حد مقاعد الطلاب
                </label>
                <input
                  id="org-seats-s"
                  type="number"
                  min={10}
                  max={50000}
                  value={seatLimitStudents}
                  onChange={(e) => setSeatLimitStudents(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="org-seats-t" className="block text-xs font-medium text-slate-700 mb-1.5">
                  حد مقاعد المعلمين
                </label>
                <input
                  id="org-seats-t"
                  type="number"
                  min={1}
                  max={5000}
                  value={seatLimitTeachers}
                  onChange={(e) => setSeatLimitTeachers(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>
            </div>

            {/* Optional Initial School Principal Invitation */}
            <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="org-admin-email" className="block text-xs font-medium text-slate-700 mb-1">
                  بريد مدير المدرسة (اختياري — يُدعى تلقائيًا عند الإنشاء)
                </label>
                <input
                  id="org-admin-email"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="principal@school.edu"
                  dir="ltr"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white text-left"
                />
              </div>
              <div>
                <label htmlFor="org-admin-name" className="block text-xs font-medium text-slate-700 mb-1">
                  اسم مدير المدرسة (اختياري)
                </label>
                <input
                  id="org-admin-name"
                  type="text"
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="مثال: أ. خالد المنصور"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'جاري الإنشاء...' : 'إنشاء المؤسسة الآن'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Organizations Directory Table */}
      {isSuperAdmin ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:px-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0F5C5C]" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                المؤسسات المسجلة ({filteredSuperOrgs.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الرمز أو المدينة..."
                  className="pr-9 pl-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-56"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {(
                  [
                    ['all', 'الكل'],
                    ['active', 'نشطة'],
                    ['trial', 'تجريبية'],
                    ['suspended', 'موقوفة'],
                    ['expiring', 'قريبة الانتهاء'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      statusFilter === key
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredSuperOrgs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              لا توجد مؤسسات تطابق معايير البحث الحالية.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 font-medium">المؤسسة والرمز</th>
                    <th className="px-4 py-3 font-medium">الباقة والمقاعد</th>
                    <th className="px-4 py-3 font-medium">الحالة والمدة</th>
                    <th className="px-5 py-3 font-medium">التحكم والإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuperOrgs.map((org) => {
                    const isActive = org.id === activeOrgId;
                    const orgStatusInfo =
                      ORGANIZATION_STATUS_LABELS[(org.status as OrganizationStatus) ?? 'active'] ??
                      ORGANIZATION_STATUS_LABELS.active;
                    const dur = computeSubscriptionDurationMeta(org.endsAt);

                    return (
                      <tr key={org.id} className="hover:bg-slate-50/70 align-top">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                            <span>{org.name}</span>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F5C5C]">
                                <Check className="w-3.5 h-3.5" />
                                <span>نشطة حاليًا</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            <span className="font-mono">{org.schoolCode}</span>
                            {org.city ? ` · ${org.city}` : ''}
                            {org.stageSummary ? ` · الصفوف ${org.stageSummary}` : ''}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs text-slate-700 tabular-nums">
                          <div className="font-medium text-slate-900">
                            {org.planCode === 'school_pilot'
                              ? 'تجريبية (Pilot)'
                              : org.planCode === 'school_standard'
                              ? 'قياسية (Standard)'
                              : 'مؤسسية (Enterprise)'}
                            {' · '}
                            {org.billingCycle === 'monthly' ? 'شهري' : 'سنوي'}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            الطلاب: {org.studentsCount ?? 0}/{org.seatLimitStudents} · المعلمون:{' '}
                            {org.teachersCount ?? 0}/{org.seatLimitTeachers} · فصول:{' '}
                            {org.classroomsCount ?? 0}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs">
                          <div className={`font-semibold ${orgStatusInfo.className}`}>
                            {orgStatusInfo.labelAr}
                          </div>
                          <div
                            className={`mt-0.5 flex items-center gap-1 tabular-nums ${
                              dur.state === 'expired' || dur.state === 'expiring_soon'
                                ? 'text-[#B45309] font-medium'
                                : 'text-slate-500'
                            }`}
                          >
                            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                            <span>{dur.labelAr}</span>
                          </div>
                          {org.endsAt && (
                            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                              ينتهي: {new Date(org.endsAt).toLocaleDateString('ar-SA')}
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => setActiveOrgId(org.id)}
                                className="px-2.5 py-1.5 font-medium text-[#0369A1] bg-sky-50/70 hover:bg-sky-100 rounded-md cursor-pointer"
                              >
                                تبديل
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setManagingOrg(org)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-[#0F5C5C] bg-teal-50/70 hover:bg-teal-100 rounded-md cursor-pointer"
                            >
                              <Settings2 className="w-3.5 h-3.5" />
                              <span>تعديل والمدة</span>
                            </button>

                            <button
                              type="button"
                              disabled={busyToggleOrgId === org.id}
                              onClick={() => void handleQuickToggleStatus(org)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-medium rounded-md cursor-pointer disabled:opacity-50 ${
                                org.status === 'suspended'
                                  ? 'text-[#15803D] bg-emerald-50 hover:bg-emerald-100'
                                  : 'text-[#B45309] bg-amber-50 hover:bg-amber-100'
                              }`}
                            >
                              {org.status === 'suspended' ? (
                                <>
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  <span>تفعيل</span>
                                </>
                              ) : (
                                <>
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  <span>إيقاف مؤقت</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingOrg(org)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-red-700 bg-red-50/70 hover:bg-red-100 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* School Admin View: Basic Organization Settings Only */
        activeMembership && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              تحديث بيانات المؤسسة: {activeMembership.organizationName} ({activeMembership.schoolCode})
            </h2>
            <form onSubmit={handleSaveSchoolSettings} className="grid sm:grid-cols-2 gap-4 max-w-2xl">
              <div>
                <label htmlFor="edit-org-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  اسم المؤسسة
                </label>
                <input
                  id="edit-org-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder={activeMembership.organizationName}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label htmlFor="edit-org-city" className="block text-xs font-medium text-slate-700 mb-1.5">
                  المدينة
                </label>
                <input
                  id="edit-org-city"
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  placeholder="أدخل المدينة"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {savingSettings ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </section>
        )
      )}

      {/* Full Organization Manage & Duration Modal */}
      {isSuperAdmin && managingOrg && (
        <OrganizationManageModal
          organization={managingOrg}
          onClose={() => setManagingOrg(null)}
          onSaved={async (msg) => {
            setManagingOrg(null);
            await refreshSession();
            setFeedback({ type: 'success', text: msg });
          }}
        />
      )}

      {/* Safe Irreversible Delete Confirmation Modal */}
      {isSuperAdmin && deletingOrg && (
        <OrganizationDeleteModal
          organization={deletingOrg}
          onClose={() => setDeletingOrg(null)}
          onDeleted={async (deleted) => {
            setDeletingOrg(null);
            await refreshSession();
            if (activeOrgId === deleted.deletedId) {
              const remaining = allOrganizations.filter((o) => o.id !== deleted.deletedId);
              setActiveOrgId(remaining[0]?.id ?? null);
            }
            setFeedback({
              type: 'success',
              text: `تم حذف مؤسسة "${deleted.name}" (${deleted.schoolCode}) نهائيًا وتوثيق الحذف في سجل الأحداث.`,
            });
          }}
        />
      )}
    </div>
  );
}
