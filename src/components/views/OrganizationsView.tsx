import { useState } from 'react';
import { Building2, Check, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import type { OrganizationSummaryDto } from '../../shared/types.ts';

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

  // Create new organization form (platform_super_admin)
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [stageSummary, setStageSummary] = useState('1-12');
  const [planCode, setPlanCode] = useState<'school_pilot' | 'school_standard' | 'school_enterprise'>(
    'school_pilot'
  );
  const [seatLimitStudents, setSeatLimitStudents] = useState(250);
  const [seatLimitTeachers, setSeatLimitTeachers] = useState(25);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Edit active organization settings
  const activeOrg: OrganizationSummaryDto | undefined = allOrganizations.find(
    (o) => o.id === activeOrgId
  );
  const [editName, setEditName] = useState(activeOrg?.name ?? '');
  const [editCity, setEditCity] = useState(activeOrg?.city ?? '');
  const [savingSettings, setSavingSettings] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiClient.createOrganization({
        name,
        city: city || undefined,
        stageSummary,
        planCode,
        seatLimitStudents,
        seatLimitTeachers,
      });
      setName('');
      setCity('');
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

  const handleSaveSettings = async (e: React.FormEvent) => {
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

  const displayOrgs: Array<{
    id: number;
    name: string;
    schoolCode: string;
    city: string | null;
    planCode: string;
    status: string;
    seatLimitStudents?: number;
  }> = isSuperAdmin
    ? allOrganizations
    : memberships.map((m) => ({
        id: m.organizationId,
        name: m.organizationName,
        schoolCode: m.schoolCode,
        city: null,
        planCode: m.planCode,
        status: m.status,
      }));

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-slate-200">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {isSuperAdmin ? 'إدارة المؤسسات والمدارس' : 'إعدادات المؤسسة'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          كل مؤسسة معزولة بالكامل في قاعدة البيانات برقمها التعريفي المستقل (`organization_id`)
          واشتراكها الخاص.
        </p>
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

      {isSuperAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Plus className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              إنشاء مؤسسة تعليمية جديدة
            </h2>
          </div>

          <form onSubmit={handleCreate} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="org-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                اسم المدرسة / المؤسسة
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
                placeholder="الرياض / جدة / عمّان..."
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
                <option value="1-12">جميع المراحل (1–12)</option>
                <option value="1-6">المرحلة الابتدائية (1–6)</option>
                <option value="7-9">المرحلة المتوسطة (7–9)</option>
                <option value="10-12">المرحلة الثانوية (10–12)</option>
              </select>
            </div>

            <div>
              <label htmlFor="org-plan" className="block text-xs font-medium text-slate-700 mb-1.5">
                باقة الاشتراك
              </label>
              <select
                id="org-plan"
                value={planCode}
                onChange={(e) =>
                  setPlanCode(
                    e.target.value as 'school_pilot' | 'school_standard' | 'school_enterprise'
                  )
                }
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="school_pilot">باقة تجريبية (Pilot)</option>
                <option value="school_standard">باقة قياسية (Standard)</option>
                <option value="school_enterprise">باقة مؤسسية (Enterprise)</option>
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

            <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'جاري الإنشاء...' : 'إنشاء المؤسسة'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Organizations Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              المؤسسات المسجلة ({displayOrgs.length})
            </h2>
          </div>
        </div>

        {displayOrgs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            لا توجد مؤسسات مسجلة بعد. استخدم النموذج أعلاه لإنشاء أول مدرسة تجريبية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-medium">اسم المؤسسة</th>
                  <th className="px-6 py-3 font-medium">الرمز</th>
                  <th className="px-6 py-3 font-medium">الباقة</th>
                  <th className="px-6 py-3 font-medium">الحالة</th>
                  <th className="px-6 py-3 font-medium">نطاق العمل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayOrgs.map((org) => {
                  const isActive = org.id === activeOrgId;
                  return (
                    <tr key={org.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {org.name}
                        {org.city && <span className="text-xs text-slate-500 mr-2">· {org.city}</span>}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                        {org.schoolCode}
                      </td>
                      <td className="px-6 py-3.5 text-slate-600">
                        {org.planCode === 'school_pilot'
                          ? 'تجريبية'
                          : org.planCode === 'school_standard'
                          ? 'قياسية'
                          : 'مؤسسية'}
                      </td>
                      <td className="px-6 py-3.5 text-emerald-700 text-xs font-medium">
                        {org.status === 'active' ? 'نشطة' : org.status}
                      </td>
                      <td className="px-6 py-3.5">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C5C]">
                            <Check className="w-3.5 h-3.5" />
                            المؤسسة النشطة حاليًا
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveOrgId(org.id);
                              setEditName(org.name);
                              setEditCity(org.city ?? '');
                            }}
                            className="text-xs font-medium text-[#0369A1] hover:underline cursor-pointer"
                          >
                            التبديل إلى هذه المؤسسة
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Active Organization Settings */}
      {activeOrg && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-4">
            تحديث بيانات المؤسسة النشطة: {activeOrg.name}
          </h2>
          <form onSubmit={handleSaveSettings} className="grid sm:grid-cols-2 gap-4 max-w-2xl">
            <div>
              <label htmlFor="edit-org-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                اسم المؤسسة
              </label>
              <input
                id="edit-org-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder={activeOrg.name}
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
                placeholder={activeOrg.city ?? 'أدخل المدينة'}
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
      )}
    </div>
  );
}
