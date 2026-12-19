import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, KeyRound, Search, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  DELEGATABLE_PERMISSION_CATALOG,
  ORG_ROLES,
  ROLE_METADATA,
  canDelegatePermissionsTo,
  getGrantablePermissionsForTarget,
  type OrgRole,
  type Permission,
} from '../../shared/rbac.ts';
import type { OrgMemberDto } from '../../shared/types.ts';
import { BulkMembersImportModal } from '../members/BulkMembersImportModal.tsx';

export function MembersView() {
  const { activeOrgId, activeOrgName, activeRole, hasEffectiveActivePermission } = useAuth();
  const [members, setMembers] = useState<OrgMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [roleFilter, setRoleFilter] = useState<OrgRole | 'all'>('all');
  const [query, setQuery] = useState('');

  // Invite form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('teacher');
  const [gradeLevel, setGradeLevel] = useState(4);
  const [specialization, setSpecialization] = useState('اللغة العربية');
  const [submitting, setSubmitting] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  // Hierarchical Permission Delegation Modal State
  const [delegatingMember, setDelegatingMember] = useState<OrgMemberDto | null>(null);
  const [selectedDelegations, setSelectedDelegations] = useState<Permission[]>([]);
  const [savingDelegations, setSavingDelegations] = useState(false);

  const canManage = hasEffectiveActivePermission('org:manage_members');
  const canDelegateAny =
    activeRole === 'platform_super_admin' ||
    activeRole === 'organization_admin' ||
    activeRole === 'academic_supervisor';

  const fetchMembers = useCallback(async () => {
    if (!activeOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listMembers(activeOrgId);
      setMembers(data.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل قائمة الأعضاء.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId]);

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiClient.addMember(activeOrgId, {
        fullName,
        email,
        role,
        gradeLevel: role === 'student' ? gradeLevel : undefined,
        specialization: role === 'teacher' ? specialization : undefined,
      });
      setFullName('');
      setEmail('');
      await fetchMembers();
      setFeedback({
        type: 'success',
        text: 'تم تسجيل العضو وربطه بالمؤسسة وتفعيل صلاحياته في قاعدة البيانات.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إضافة العضو.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberId: number, nextRole: OrgRole) => {
    if (!activeOrgId) return;
    setFeedback(null);
    try {
      await apiClient.updateMember(activeOrgId, memberId, { role: nextRole });
      await fetchMembers();
      setFeedback({ type: 'success', text: 'تم تحديث دور العضو وتسجيل التغيير في سجل الأحداث.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث الدور.',
      });
    }
  };

  const handleGuardianChange = async (studentId: number, guardianUserId: number | null) => {
    if (!activeOrgId) return;
    setFeedback(null);
    try {
      await apiClient.assignStudentGuardian(activeOrgId, studentId, guardianUserId);
      await fetchMembers();
      setFeedback({
        type: 'success',
        text: guardianUserId
          ? 'تم ربط الطالب بولي الأمر بنجاح وتحديث صلاحيات بوابة ولي الأمر.'
          : 'تم فك ارتباط ولي الأمر عن الطالب بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث ربط ولي الأمر.',
      });
    }
  };

  const openDelegationModal = (member: OrgMemberDto) => {
    const allowed = new Set<string>(getGrantablePermissionsForTarget(activeRole, member.role));
    const current = (member.delegatedPermissions ?? []).filter((p): p is Permission =>
      allowed.has(p)
    );
    setDelegatingMember(member);
    setSelectedDelegations(current);
  };

  const toggleDelegationPermission = (perm: Permission) => {
    setSelectedDelegations((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSaveDelegations = async () => {
    if (!activeOrgId || !delegatingMember) return;
    setSavingDelegations(true);
    setFeedback(null);
    try {
      await apiClient.updateMemberDelegations(
        activeOrgId,
        delegatingMember.memberId,
        selectedDelegations
      );
      await fetchMembers();
      setFeedback({
        type: 'success',
        text: `تم تحديث الصلاحيات الإضافية الممنوحة لـ «${delegatingMember.fullName}» وتوثيقها في سجل الأحداث.`,
      });
      setDelegatingMember(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ الصلاحيات الإضافية.',
      });
    } finally {
      setSavingDelegations(false);
    }
  };

  const parentMembers = useMemo(
    () => members.filter((m) => m.role === 'parent' && m.status !== 'suspended'),
    [members]
  );

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          m.fullName.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, roleFilter, query]);

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى إنشاء مؤسسة أو اختيارها أولًا لإدارة المعلمين والطلاب.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">{activeOrgName}</p>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            إدارة المستخدمين والأدوار (RBAC)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            إضافة المعلمين والطلاب والمشرفين وأولياء الأمور فرديًا أو دفعة واحدة عبر شيت Excel ضمن نطاق المؤسسة النشطة.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setBulkModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>استيراد جماعي (Excel / CSV)</span>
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

      {canDelegateAny && (
        <div className="p-4 rounded-xl bg-teal-50/60 border border-teal-200/80 text-xs text-slate-700 leading-relaxed">
          <strong className="text-[#0F5C5C]">منح الصلاحيات الهرمي:</strong>{' '}
          {activeRole === 'academic_supervisor'
            ? 'بصفتك مشرفًا أكاديميًا، يمكنك منح المعلمين صلاحيات تربوية إضافية (مثل النشر المباشر للوحدات، مراجعة بنك الأسئلة، أو عرض التقارير) من زر «منح صلاحيات» بجانب كل معلم.'
            : 'بصفتك مدير المؤسسة، يمكنك منح المشرفين الأكاديميين والمعلمين صلاحيات تشغيلية وتربوية إضافية مرنة من زر «منح صلاحيات» بجانب كل عضو.'}
        </div>
      )}

      {canManage && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <UserPlus className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              إضافة أو دعوة مستخدم جديد للمؤسسة
            </h2>
          </div>

          <form onSubmit={handleAddMember} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="m-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                الاسم الكامل
              </label>
              <input
                id="m-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="مثال: أ. سارة الأحمد"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div>
              <label htmlFor="m-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                البريد الإلكتروني (حساب Google)
              </label>
              <input
                id="m-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@school.edu"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white text-left"
                dir="ltr"
              />
            </div>

            <div>
              <label htmlFor="m-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                الدور الوظيفي
              </label>
              <select
                id="m-role"
                value={role}
                onChange={(e) => setRole(e.target.value as OrgRole)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {ORG_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_METADATA[r].labelAr}
                  </option>
                ))}
              </select>
            </div>

            {role === 'student' ? (
              <div>
                <label htmlFor="m-grade" className="block text-xs font-medium text-slate-700 mb-1.5">
                  الصف الدراسي (١–١٢)
                </label>
                <select
                  id="m-grade"
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                    <option key={g} value={g}>
                      الصف {g}
                    </option>
                  ))}
                </select>
              </div>
            ) : role === 'teacher' ? (
              <div>
                <label htmlFor="m-spec" className="block text-xs font-medium text-slate-700 mb-1.5">
                  التخصص
                </label>
                <input
                  id="m-spec"
                  type="text"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
            ) : (
              <div className="flex items-end">
                <span className="text-xs text-slate-500 pb-2.5">
                  يُفعَّل الحساب تلقائيًا عند أول دخول بالبريد.
                </span>
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'جاري الإضافة...' : 'إضافة العضو للمؤسسة'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Directory Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:px-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              أعضاء المؤسسة ({filteredMembers.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث بالاسم أو البريد..."
                className="pr-9 pl-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-52"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              <button
                type="button"
                onClick={() => setRoleFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  roleFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                الكل
              </button>
              {ORG_ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    roleFilter === r
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ROLE_METADATA[r].shortAr}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل قائمة الأعضاء...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            لا يوجد أعضاء يطابقون معايير البحث الحالية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-medium">الاسم</th>
                  <th className="px-6 py-3 font-medium">البريد الإلكتروني</th>
                  <th className="px-6 py-3 font-medium">الدور</th>
                  <th className="px-6 py-3 font-medium">التفاصيل والصلاحيات الإضافية</th>
                  <th className="px-6 py-3 font-medium">الحالة</th>
                  {canDelegateAny && <th className="px-6 py-3 font-medium">تفويض الصلاحيات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((member) => {
                  const canDelegateToThisMember = canDelegatePermissionsTo(activeRole, member.role);
                  const activeDelegatedCount = member.delegatedPermissions?.length ?? 0;

                  return (
                    <tr key={member.memberId} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-medium text-slate-900">{member.fullName}</td>
                      <td className="px-6 py-3.5 font-mono text-xs text-slate-600">
                        {member.email}
                      </td>
                      <td className="px-6 py-3.5">
                        {canManage ? (
                          <select
                            aria-label={`تغيير دور ${member.fullName}`}
                            value={member.role}
                            onChange={(e) =>
                              void handleRoleChange(member.memberId, e.target.value as OrgRole)
                            }
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            {ORG_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_METADATA[r].labelAr}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-700">
                            {ROLE_METADATA[member.role].labelAr}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600 tabular-nums">
                        <div className="space-y-1">
                          {member.role === 'student' ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                {member.gradeLevel ? `الصف ${member.gradeLevel}` : 'طالب'}
                              </span>
                              {member.studentId && canManage ? (
                                <select
                                  aria-label={`ولي أمر الطالب ${member.fullName}`}
                                  value={member.guardianUserId ?? ''}
                                  onChange={(e) =>
                                    void handleGuardianChange(
                                      member.studentId!,
                                      e.target.value ? Number(e.target.value) : null
                                    )
                                  }
                                  className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white text-slate-700 max-w-[180px]"
                                >
                                  <option value="">
                                    {parentMembers.length > 0
                                      ? 'بدون ولي أمر مرتبط'
                                      : 'أضف ولي أمر أولًا'}
                                  </option>
                                  {parentMembers.map((parent) => (
                                    <option key={parent.userId} value={parent.userId}>
                                      ولي الأمر: {parent.fullName}
                                    </option>
                                  ))}
                                </select>
                              ) : member.guardianName ? (
                                <span className="text-slate-500">
                                  · ولي الأمر: {member.guardianName}
                                </span>
                              ) : null}
                            </div>
                          ) : member.role === 'teacher' && member.specialization ? (
                            <div>{member.specialization}</div>
                          ) : activeDelegatedCount === 0 ? (
                            <div>—</div>
                          ) : null}

                          {activeDelegatedCount > 0 && (
                            <div className="text-[11px] font-medium text-[#0F5C5C]">
                              +{activeDelegatedCount} صلاحية إضافية:{' '}
                              {(member.delegatedPermissions ?? [])
                                .map((p) => DELEGATABLE_PERMISSION_CATALOG[p]?.labelAr ?? p)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-xs">
                        <span
                          className={
                            member.status === 'active'
                              ? 'text-emerald-700 font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {member.status === 'active'
                            ? 'نشط'
                            : member.status === 'invited'
                            ? 'بانتظار الدخول الأول'
                            : 'موقوف'}
                        </span>
                      </td>
                      {canDelegateAny && (
                        <td className="px-6 py-3.5 text-xs">
                          {canDelegateToThisMember ? (
                            <button
                              type="button"
                              onClick={() => openDelegationModal(member)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-[#0F5C5C] bg-teal-50/70 hover:bg-teal-100 border border-teal-200/80 rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>منح صلاحيات</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Hierarchical Permission Delegation Modal */}
      {delegatingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delegate-modal-title"
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="delegate-modal-title"
                  className="font-display text-base font-bold text-slate-900"
                >
                  منح صلاحيات إضافية — {delegatingMember.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  الدور الأساسي: {ROLE_METADATA[delegatingMember.role].labelAr}
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setDelegatingMember(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3 max-h-[65vh] overflow-y-auto">
              <p className="text-xs text-slate-600 leading-relaxed">
                حدّد الصلاحيات الإضافية التي ترغب في تفويضها لهذا العضو داخل المؤسسة. يُسجّل كل تعديل
                تلقائيًا في سجل الأحداث الأمني.
              </p>

              <div className="space-y-2.5 pt-1">
                {getGrantablePermissionsForTarget(activeRole, delegatingMember.role).map((perm) => {
                  const meta = DELEGATABLE_PERMISSION_CATALOG[perm];
                  if (!meta) return null;
                  const checked = selectedDelegations.includes(perm);
                  return (
                    <label
                      key={perm}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-teal-50/50 border-[#0F5C5C]/60'
                          : 'bg-[#F7F9FA] border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDelegationPermission(perm)}
                        className="mt-1 accent-[#0F5C5C]"
                      />
                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-slate-900">{meta.labelAr}</div>
                        <div className="text-xs text-slate-600 leading-relaxed">
                          {meta.descriptionAr}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3 bg-[#F7F9FA]">
              <button
                type="button"
                onClick={() => setDelegatingMember(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={savingDelegations}
                onClick={() => void handleSaveDelegations()}
                className="px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {savingDelegations ? 'جاري الحفظ...' : 'حفظ الصلاحيات الممنوحة'}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkModalOpen && activeOrgId && (
        <BulkMembersImportModal
          organizationId={activeOrgId}
          organizationName={activeOrgName ?? 'المؤسسة النشطة'}
          onClose={() => setBulkModalOpen(false)}
          onImported={() => {
            void fetchMembers();
            setFeedback({
              type: 'success',
              text: 'تم تحديث قائمة أعضاء المؤسسة بعد تنفيذ الاستيراد الجماعي.',
            });
          }}
        />
      )}
    </div>
  );
}
