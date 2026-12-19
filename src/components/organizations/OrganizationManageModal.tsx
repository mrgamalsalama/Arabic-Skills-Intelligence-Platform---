import { useState } from 'react';
import { CalendarClock, CheckCircle2, Settings2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  SUBSCRIPTION_PLAN_MAP,
  type SubscriptionPlanCode,
  type SubscriptionStatus,
} from '../../shared/commercialTracks.ts';
import {
  computeSubscriptionDurationMeta,
  type OrganizationStatus,
} from '../../shared/organizationManagement.ts';
import type { OrganizationSummaryDto } from '../../shared/types.ts';

interface OrganizationManageModalProps {
  organization: OrganizationSummaryDto;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function OrganizationManageModal({
  organization,
  onClose,
  onSaved,
}: OrganizationManageModalProps) {
  const [name, setName] = useState(organization.name);
  const [city, setCity] = useState(organization.city ?? '');
  const [stageSummary, setStageSummary] = useState(organization.stageSummary ?? '1-12');
  const [status, setStatus] = useState<OrganizationStatus>(
    (organization.status as OrganizationStatus) || 'active'
  );

  const [planCode, setPlanCode] = useState<SubscriptionPlanCode>(
    (organization.planCode as SubscriptionPlanCode) || 'school_pilot'
  );
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>(
    (organization.subscriptionStatus as SubscriptionStatus) || 'active'
  );
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(
    organization.billingCycle === 'monthly' ? 'monthly' : 'annual'
  );
  const [seatLimitStudents, setSeatLimitStudents] = useState(organization.seatLimitStudents);
  const [seatLimitTeachers, setSeatLimitTeachers] = useState(organization.seatLimitTeachers);
  const [startsAt, setStartsAt] = useState(toDateInputValue(organization.startsAt));
  const [endsAt, setEndsAt] = useState(toDateInputValue(organization.endsAt));

  const [saving, setSaving] = useState(false);
  const [extending, setExtending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const durationMeta = computeSubscriptionDurationMeta(endsAt ? `${endsAt}T23:59:59Z` : null);

  const handlePlanChange = (nextPlan: SubscriptionPlanCode) => {
    setPlanCode(nextPlan);
    const preset = SUBSCRIPTION_PLAN_MAP[nextPlan];
    if (preset) {
      setSeatLimitStudents(preset.defaultStudentSeats);
      setSeatLimitTeachers(preset.defaultTeacherSeats);
    }
  };

  const handleQuickExtend = async (days: number) => {
    setExtending(true);
    setError(null);
    try {
      const res = await apiClient.updateOrganization(organization.id, {
        extendDays: days,
        subscriptionStatus: subscriptionStatus === 'cancelled' ? 'active' : subscriptionStatus,
      });
      setEndsAt(toDateInputValue(res.organization.endsAt));
      onSaved(`تم تمديد اشتراك "${organization.name}" بمقدار ${days} يومًا بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تمديد المدة.');
    } finally {
      setExtending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.updateOrganization(organization.id, {
        name: name.trim(),
        city: city.trim() || null,
        stageSummary,
        status,
        planCode,
        subscriptionStatus,
        billingCycle,
        seatLimitStudents,
        seatLimitTeachers,
        startsAt: startsAt ? `${startsAt}T00:00:00Z` : undefined,
        endsAt: endsAt ? `${endsAt}T23:59:59Z` : null,
      });
      onSaved(`تم حفظ التعديلات الكاملة لمؤسسة "${name.trim()}" بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ التعديلات.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-[#0F5C5C] flex items-center justify-center">
              <Settings2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                التحكم الكامل في المؤسسة: {organization.name}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {organization.schoolCode} · الأعضاء: {organization.membersCount ?? 0} · الفصول:{' '}
                {organization.classroomsCount ?? 0}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6 flex-1">
          {error && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              {error}
            </div>
          )}

          {/* Section 1: Core Organization Info */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[#0F5C5C]">١. البيانات الأساسية وحالة التشغيل</h3>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="mng-name" className="block text-xs font-medium text-slate-700 mb-1">
                  اسم المدرسة / المؤسسة
                </label>
                <input
                  id="mng-name"
                  type="text"
                  required
                  minLength={3}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="mng-city" className="block text-xs font-medium text-slate-700 mb-1">
                  المدينة
                </label>
                <input
                  id="mng-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="mng-stage" className="block text-xs font-medium text-slate-700 mb-1">
                  نطاق الصفوف
                </label>
                <select
                  id="mng-stage"
                  value={stageSummary}
                  onChange={(e) => setStageSummary(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="1-12">جميع المراحل (١–١٢)</option>
                  <option value="1-6">المرحلة الابتدائية (١–٦)</option>
                  <option value="7-9">المرحلة المتوسطة (٧–٩)</option>
                  <option value="10-12">المرحلة الثانوية (١٠–١٢)</option>
                </select>
              </div>

              <div>
                <label htmlFor="mng-status" className="block text-xs font-medium text-slate-700 mb-1">
                  حالة المؤسسة
                </label>
                <select
                  id="mng-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as OrganizationStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">نشطة (وصول كامل)</option>
                  <option value="trial">تجريبية (Trial)</option>
                  <option value="suspended">موقوفة مؤقتًا (تجميد وصول المدرسة)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Subscription Duration & Quick Extensions */}
          <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <CalendarClock className="w-4 h-4 text-[#0F5C5C]" />
                <span>٢. مدة الاشتراك والتمديد السريع</span>
              </div>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  durationMeta.state === 'expired' || durationMeta.state === 'expiring_soon'
                    ? 'text-[#B45309]'
                    : durationMeta.state === 'healthy'
                    ? 'text-[#15803D]'
                    : 'text-[#0369A1]'
                }`}
              >
                {durationMeta.labelAr}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mng-starts" className="block text-xs font-medium text-slate-700 mb-1">
                  تاريخ بدء الاشتراك
                </label>
                <input
                  id="mng-starts"
                  type="date"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="mng-ends" className="block text-xs font-medium text-slate-700 mb-1">
                  تاريخ انتهاء الاشتراك (فارغ = مفتوح)
                </label>
                <input
                  id="mng-ends"
                  type="date"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-500">تمديد فوري بنقرة واحدة (يُحفظ مباشرة):</div>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { days: 30, label: '+ ٣٠ يومًا' },
                  { days: 90, label: '+ ٩٠ يومًا' },
                  { days: 180, label: '+ ٦ أشهر' },
                  { days: 365, label: '+ سنة كاملة' },
                ].map((btn) => (
                  <button
                    key={btn.days}
                    type="button"
                    disabled={extending || saving}
                    onClick={() => void handleQuickExtend(btn.days)}
                    className="px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:border-[#0F5C5C] hover:bg-teal-50 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {btn.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setEndsAt('')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  مدة مفتوحة
                </button>
              </div>
            </div>
          </div>

          {/* Section 3: Plan & Seat Quotas */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[#0F5C5C]">٣. الباقة التجارية وحدود المقاعد</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="mng-plan" className="block text-xs font-medium text-slate-700 mb-1">
                  الباقة
                </label>
                <select
                  id="mng-plan"
                  value={planCode}
                  onChange={(e) => handlePlanChange(e.target.value as SubscriptionPlanCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="school_pilot">باقة تجريبية (Pilot)</option>
                  <option value="school_standard">باقة قياسية (Standard)</option>
                  <option value="school_enterprise">باقة مؤسسية (Enterprise)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="mng-sub-status"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  حالة الاشتراك
                </label>
                <select
                  id="mng-sub-status"
                  value={subscriptionStatus}
                  onChange={(e) => setSubscriptionStatus(e.target.value as SubscriptionStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">نشط</option>
                  <option value="trial">فترة تجريبية</option>
                  <option value="past_due">متأخر السداد</option>
                  <option value="cancelled">ملغى (يمنع إضافة مقاعد)</option>
                </select>
              </div>

              <div>
                <label htmlFor="mng-cycle" className="block text-xs font-medium text-slate-700 mb-1">
                  دورة الفوترة
                </label>
                <select
                  id="mng-cycle"
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'annual')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="annual">سنوي</option>
                  <option value="monthly">شهري</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="mng-seat-s"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  حد مقاعد الطلاب (المستخدم: {organization.studentsCount ?? 0})
                </label>
                <input
                  id="mng-seat-s"
                  type="number"
                  min={10}
                  max={50000}
                  value={seatLimitStudents}
                  onChange={(e) => setSeatLimitStudents(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="mng-seat-t"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  حد مقاعد المعلمين (المستخدم: {organization.teachersCount ?? 0})
                </label>
                <input
                  id="mng-seat-t"
                  type="number"
                  min={1}
                  max={5000}
                  value={seatLimitTeachers}
                  onChange={(e) => setSeatLimitTeachers(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving || extending}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع التعديلات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
