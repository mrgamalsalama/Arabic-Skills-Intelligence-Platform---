import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  RefreshCw,
  Send,
  Users,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type {
  MasarClassroomPrescriptionPlanDto,
  MasarPrescriptionTier,
} from '../../shared/masar.ts';
import type { ClassroomDto } from '../../shared/types.ts';

interface MasarPrescriptionGroupsPanelProps {
  organizationId: number;
  classrooms: ClassroomDto[];
  selectedClassroomId: number | null;
  selectedWindowId: number | null;
  onSelectClassroom?: (classroomId: number) => void;
}

interface TierDraftState {
  selected: boolean;
  skillId: number;
  targetMasteryScore: number;
  instructions: string;
  includeRemediation: boolean;
  expandedStudents: boolean;
}

const TIER_STYLES: Record<
  MasarPrescriptionTier,
  { border: string; headerBg: string; titleColor: string; accentText: string }
> = {
  urgent_foundation: {
    border: 'border-red-200/90',
    headerBg: 'bg-red-50/50',
    titleColor: 'text-red-800',
    accentText: 'text-red-700',
  },
  targeted_mastery: {
    border: 'border-amber-200/90',
    headerBg: 'bg-amber-50/50',
    titleColor: 'text-amber-900',
    accentText: 'text-amber-800',
  },
  advanced_reinforcement: {
    border: 'border-teal-200/90',
    headerBg: 'bg-teal-50/50',
    titleColor: 'text-[#0F5C5C]',
    accentText: 'text-[#0F5C5C]',
  },
  enrichment_excellence: {
    border: 'border-emerald-200/90',
    headerBg: 'bg-emerald-50/50',
    titleColor: 'text-emerald-900',
    accentText: 'text-emerald-700',
  },
};

function defaultDueDateInputValue(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatArabicShortDate(iso: string | null): string {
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

export const MasarPrescriptionGroupsPanel: React.FC<MasarPrescriptionGroupsPanelProps> = ({
  organizationId,
  classrooms,
  selectedClassroomId,
  selectedWindowId,
  onSelectClassroom,
}) => {
  const [localClassroomId, setLocalClassroomId] = useState<number | null>(
    selectedClassroomId ?? classrooms[0]?.id ?? null
  );

  useEffect(() => {
    if (selectedClassroomId) {
      setLocalClassroomId(selectedClassroomId);
    } else if (!localClassroomId && classrooms.length > 0) {
      setLocalClassroomId(classrooms[0].id);
    }
  }, [classrooms, localClassroomId, selectedClassroomId]);

  const effectiveClassroomId = selectedClassroomId ?? localClassroomId;

  const [plan, setPlan] = useState<MasarClassroomPrescriptionPlanDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<MasarPrescriptionTier, TierDraftState> | null>(null);
  const [dueDate, setDueDate] = useState<string>(() => defaultDueDateInputValue());
  const [createRemediationPlans, setCreateRemediationPlans] = useState(true);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<{
    assignmentsCreated: number;
    submissionsCreated: number;
    remediationPlansCreated: number;
  } | null>(null);

  const loadPlan = useCallback(async () => {
    if (!effectiveClassroomId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMasarPrescriptionGroups(organizationId, {
        classroomId: effectiveClassroomId,
        windowId: selectedWindowId,
      });
      setPlan(res.plan);

      const initialDrafts = {} as Record<MasarPrescriptionTier, TierDraftState>;
      for (const g of res.plan.groups) {
        initialDrafts[g.tier] = {
          selected: g.students.length > 0 && g.defaultSkillId !== null,
          skillId: g.defaultSkillId ?? g.recommendedSkills[0]?.skillId ?? 0,
          targetMasteryScore: g.defaultTargetMastery,
          instructions: g.defaultInstructionsAr,
          includeRemediation: g.defaultCreateRemediation,
          expandedStudents: false,
        };
      }
      setDrafts(initialDrafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد المجموعات المتمايزة لهذا الفصل.');
    } finally {
      setLoading(false);
    }
  }, [effectiveClassroomId, organizationId, selectedWindowId]);

  useEffect(() => {
    setDispatchSuccess(null);
    void loadPlan();
  }, [loadPlan]);

  const selectedSummary = useMemo(() => {
    if (!plan || !drafts) return { groupsCount: 0, studentsCount: 0 };
    let groupsCount = 0;
    let studentsCount = 0;
    for (const g of plan.groups) {
      const d = drafts[g.tier];
      if (d?.selected && g.students.length > 0 && d.skillId > 0) {
        groupsCount += 1;
        studentsCount += g.students.length;
      }
    }
    return { groupsCount, studentsCount };
  }, [drafts, plan]);

  const updateTierDraft = (tier: MasarPrescriptionTier, patch: Partial<TierDraftState>) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [tier]: {
          ...prev[tier],
          ...patch,
        },
      };
    });
  };

  const pendingDispatchKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const currentPayloadFingerprint = useMemo(() => {
    if (!plan || !drafts || !effectiveClassroomId) return '';
    const groupsPayload = plan.groups
      .filter((g) => {
        const d = drafts[g.tier];
        return d?.selected && g.students.length > 0 && d.skillId > 0;
      })
      .map((g) => {
        const d = drafts[g.tier];
        return {
          tier: g.tier,
          skillId: d.skillId,
          studentUserIds: g.students.map((s) => s.studentUserId),
          targetMasteryScore: d.targetMasteryScore,
          instructions: d.instructions,
          includeRemediation: d.includeRemediation,
        };
      });
    return JSON.stringify({
      classroomId: effectiveClassroomId,
      dueDate: dueDate || null,
      createRemediationPlans,
      groups: groupsPayload,
    });
  }, [plan, drafts, effectiveClassroomId, dueDate, createRemediationPlans]);

  // Immediately invalidate cached idempotencyKey whenever any dispatch input changes
  useEffect(() => {
    if (
      pendingDispatchKeyRef.current &&
      pendingDispatchKeyRef.current.fingerprint !== currentPayloadFingerprint
    ) {
      pendingDispatchKeyRef.current = null;
    }
  }, [currentPayloadFingerprint]);

  const handleDispatch = async () => {
    if (!plan || !drafts || !effectiveClassroomId || selectedSummary.groupsCount === 0) return;

    // Reuse key ONLY when retrying the exact same payload after a transient network/server error
    let idempotencyKey: string;
    if (
      pendingDispatchKeyRef.current &&
      pendingDispatchKeyRef.current.fingerprint === currentPayloadFingerprint
    ) {
      idempotencyKey = pendingDispatchKeyRef.current.key;
    } else {
      idempotencyKey = crypto.randomUUID();
      pendingDispatchKeyRef.current = {
        fingerprint: currentPayloadFingerprint,
        key: idempotencyKey,
      };
    }

    setDispatching(true);
    setError(null);
    setDispatchSuccess(null);

    try {
      const groupsPayload = plan.groups
        .filter((g) => {
          const d = drafts[g.tier];
          return d?.selected && g.students.length > 0 && d.skillId > 0;
        })
        .map((g) => {
          const d = drafts[g.tier];
          return {
            tier: g.tier,
            skillId: d.skillId,
            studentUserIds: g.students.map((s) => s.studentUserId),
            targetMasteryScore: d.targetMasteryScore,
            instructions: d.instructions,
            includeRemediation: d.includeRemediation,
          };
        });

      const isoDueAt = dueDate ? new Date(`${dueDate}T20:59:59Z`).toISOString() : null;

      const res = await apiClient.dispatchMasarPrescriptionGroups(organizationId, {
        classroomId: effectiveClassroomId,
        dueAt: isoDueAt,
        createRemediationPlans,
        idempotencyKey,
        groups: groupsPayload,
      });

      // Rotate key immediately after a successful dispatch
      pendingDispatchKeyRef.current = null;
      setDispatchSuccess({
        assignmentsCreated: res.result.assignmentsCreated,
        submissionsCreated: res.result.submissionsCreated,
        remediationPlansCreated: res.result.remediationPlansCreated,
      });
      await loadPlan();
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      if (status >= 400 && status < 500) {
        pendingDispatchKeyRef.current = null;
      }
      setError(err instanceof Error ? err.message : 'تعذّر إرسال الواجبات المتمايزة.');
    } finally {
      setDispatching(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      {/* Header & Classroom Picker */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <Users className="w-4 h-4" />
            <span>الوصفة التربوية التلقائية (Auto-Prescription Grouping)</span>
          </div>
          <h4 className="font-bold text-slate-900 text-base">
            المجموعات المتمايزة وإرسال الواجبات والخطط العلاجية بضغطة واحدة
          </h4>
          <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
            يصنّف المحرك طلاب الفصل تلقائيًا إلى 4 شرائح تربوية استنادًا إلى آخر محاولة «مسار» معتمدة فقط (باستبعاد المحاولات الملغاة)، ويقترح لكل مجموعة المهارة العربية الأنسب لإرسالها مباشرة في الواجبات والخطط العلاجية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {classrooms.length > 0 && (
            <select
              value={effectiveClassroomId ?? ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (!Number.isInteger(nextId) || nextId <= 0) return;
                setLocalClassroomId(nextId);
                onSelectClassroom?.(nextId);
              }}
              className="px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg text-slate-800 font-semibold"
              aria-label="اختيار الفصل الدراسي"
            >
              {classrooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — الصف {c.gradeLevel}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={loading || !effectiveClassroomId}
            onClick={() => void loadPlan()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث التصنيف</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700"
        >
          {error}
        </div>
      )}

      {dispatchSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              تم إرسال {dispatchSuccess.assignmentsCreated} واجبات متمايزة بنجاح إلى{' '}
              {dispatchSuccess.submissionsCreated} طالبًا
              {dispatchSuccess.remediationPlansCreated > 0
                ? `، مع إنشاء ${dispatchSuccess.remediationPlansCreated} خطة علاجية متابعة في ملفاتهم.`
                : '.'}
            </span>
          </div>
          <span className="text-emerald-800 font-medium">
            يظهر كل واجب فورًا في لوحة الطالب وولي الأمر
          </span>
        </div>
      )}

      {classrooms.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          لا توجد فصول دراسية مسجلة في المؤسسة بعد لتوليد المجموعات المتمايزة.
        </div>
      ) : loading && !plan ? (
        <div className="py-10 text-center text-xs text-slate-500">
          جاري تحليل نتائج «مسار» للفصل وبناء المجموعات المتمايزة...
        </div>
      ) : !plan || plan.assessedStudentsCount === 0 ? (
        <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-6 text-center space-y-1.5">
          <div className="text-sm font-bold text-slate-800">
            لم يُكمل طلاب «{plan?.classroomName ?? 'هذا الفصل'}» اختبار مسار بعد
          </div>
          <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
            فور إتمام طالب واحد على الأقل لمحاولة «مسار» معتمدة في هذا الفصل، سيُوزَّع الطلاب تلقائيًا على المجموعات الأربع مع اقتراح المهارات المستهدفة جاهزة للإرسال.
          </p>
        </div>
      ) : (
        <>
          {/* Batch Summary & 1-Click Dispatch Controls */}
          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <div className="tabular-nums">
                <span className="text-slate-500">الفصل: </span>
                <strong className="text-slate-900">
                  {plan.classroomName} (الصف {plan.gradeLevel})
                </strong>
              </div>
              <div className="tabular-nums">
                <span className="text-slate-500">الطلاب المقيسون: </span>
                <strong className="text-[#0F5C5C]">
                  {plan.assessedStudentsCount} / {plan.totalEnrolledStudentsCount}
                </strong>
              </div>
              <label className="inline-flex items-center gap-2">
                <span className="text-slate-600 font-semibold">موعد التسليم:</span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createRemediationPlans}
                  onChange={(e) => setCreateRemediationPlans(e.target.checked)}
                  className="w-4 h-4 accent-[#0F5C5C]"
                />
                <span className="font-semibold text-slate-800">
                  توليد خطط علاجية تلقائية للشرائح العلاجية
                </span>
              </label>
            </div>

            <button
              type="button"
              disabled={dispatching || selectedSummary.groupsCount === 0}
              onClick={() => void handleDispatch()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl transition-colors tabular-nums"
            >
              <Send className="w-4 h-4" />
              <span>
                {dispatching
                  ? 'جاري إرسال الواجبات والخطط...'
                  : `إرسال الواجبات للمجموعات المحددة (${selectedSummary.groupsCount} مجموعة · ${selectedSummary.studentsCount} طالب)`}
              </span>
            </button>
          </div>

          {/* 4 Differentiated Tier Cards */}
          {drafts && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {plan.groups.map((group) => {
                const style = TIER_STYLES[group.tier];
                const draft = drafts[group.tier];
                const hasStudents = group.students.length > 0;
                const visibleStudents = draft.expandedStudents
                  ? group.students
                  : group.students.slice(0, 4);

                return (
                  <div
                    key={group.tier}
                    className={`rounded-xl border overflow-hidden flex flex-col justify-between transition-opacity ${style.border} ${
                      !hasStudents ? 'opacity-70 bg-[#F7F9FA]' : 'bg-white'
                    }`}
                  >
                    {/* Card Header */}
                    <div
                      className={`px-4 py-3.5 border-b border-slate-200/70 flex items-start justify-between gap-3 ${style.headerBg}`}
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!hasStudents}
                          checked={draft.selected && hasStudents}
                          onChange={(e) =>
                            updateTierDraft(group.tier, { selected: e.target.checked })
                          }
                          className="mt-1 w-4 h-4 accent-[#0F5C5C]"
                        />
                        <div>
                          <div className={`text-sm font-bold ${style.titleColor}`}>
                            {group.titleAr}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                            {group.criteriaAr}
                          </div>
                        </div>
                      </label>
                      <div className="text-left shrink-0 tabular-nums">
                        <div className={`text-xl font-extrabold ${style.accentText}`}>
                          {group.students.length}
                        </div>
                        <div className="text-[11px] text-slate-500">طالب</div>
                      </div>
                    </div>

                    {/* Card Body */}
                    {!hasStudents ? (
                      <div className="p-5 text-xs text-slate-500 text-center">
                        لا يوجد طلاب في هذه الشريحة ضمن هذا الفصل حاليًا.
                      </div>
                    ) : (
                      <div className="p-4 space-y-4">
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {group.pedagogicalActionAr}
                        </p>

                        {/* Students Table */}
                        <div className="border border-slate-200/90 rounded-lg overflow-hidden">
                          <div className="divide-y divide-slate-100 text-xs">
                            {visibleStudents.map((st) => (
                              <div
                                key={st.studentUserId}
                                className="px-3 py-2 flex items-center justify-between gap-2 bg-white"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 truncate">
                                    {st.studentName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    أولوية التحسين: {st.weakestDomainLabelAr}
                                  </div>
                                </div>
                                <div className="text-left shrink-0 tabular-nums">
                                  <div className="font-bold text-[#0F5C5C]">{st.latestScore}</div>
                                  <div className="text-[11px] text-slate-500">
                                    المئينية {st.percentile}%
                                    {st.growthDelta !== null
                                      ? ` · ${st.growthDelta >= 0 ? `+${st.growthDelta}` : st.growthDelta}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                          {group.students.length > 4 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateTierDraft(group.tier, {
                                  expandedStudents: !draft.expandedStudents,
                                })
                              }
                              className="w-full py-1.5 px-3 bg-[#F7F9FA] hover:bg-slate-100 border-t border-slate-200 text-[11px] font-semibold text-[#0F5C5C] flex items-center justify-center gap-1"
                            >
                              {draft.expandedStudents ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  <span>إخفاء بقية الطلاب</span>
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  <span>عرض جميع طلاب المجموعة ({group.students.length})</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {/* Prescription Controls */}
                        <div className="space-y-3 pt-1">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-slate-700">
                              المهارة العربية المقترحة للواجب
                            </span>
                            <select
                              value={draft.skillId}
                              onChange={(e) =>
                                updateTierDraft(group.tier, { skillId: Number(e.target.value) })
                              }
                              className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg text-slate-900"
                            >
                              {group.recommendedSkills.map((sk) => (
                                <option key={sk.skillId} value={sk.skillId}>
                                  {sk.skillTitle} — {sk.domainLabelAr}
                                  {sk.matchedStudentsCount > 0
                                    ? ` (موصى بها لـ ${sk.matchedStudentsCount} طالب)`
                                    : ''}
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-slate-700">
                                نسبة الإتقان المستهدفة (%)
                              </span>
                              <input
                                type="number"
                                min={60}
                                max={100}
                                value={draft.targetMasteryScore}
                                onChange={(e) =>
                                  updateTierDraft(group.tier, {
                                    targetMasteryScore: Math.max(
                                      60,
                                      Math.min(100, Number(e.target.value) || 80)
                                    ),
                                  })
                                }
                                className="w-full px-3 py-1.5 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg tabular-nums"
                              />
                            </label>

                            <label className="flex items-center gap-2 pt-4 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.includeRemediation && createRemediationPlans}
                                disabled={!createRemediationPlans}
                                onChange={(e) =>
                                  updateTierDraft(group.tier, {
                                    includeRemediation: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-[#0F5C5C]"
                              />
                              <span className="text-xs font-medium text-slate-700">
                                إرفاق خطة علاجية فردية
                              </span>
                            </label>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-slate-700">
                              توجيه الواجب لطلاب المجموعة
                            </span>
                            <textarea
                              rows={2}
                              value={draft.instructions}
                              onChange={(e) =>
                                updateTierDraft(group.tier, { instructions: e.target.value })
                              }
                              className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg text-slate-800 resize-none focus:outline-none focus:border-[#0F5C5C]"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Dispatched Masar Assignments History */}
          {plan.recentMasarAssignments.length > 0 && (
            <div className="pt-2 space-y-3">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#0F5C5C]" />
                <h5 className="text-xs font-bold text-slate-900">
                  أحدث الواجبات المتمايزة المرسلة من «مسار» لهذا الفصل ({plan.recentMasarAssignments.length})
                </h5>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">عنوان الواجب المتمايز</th>
                      <th className="py-2.5 px-3 font-semibold">المهارة</th>
                      <th className="py-2.5 px-3 font-semibold">الإتقان المستهدف</th>
                      <th className="py-2.5 px-3 font-semibold">إنجاز المجموعة</th>
                      <th className="py-2.5 px-3 font-semibold">موعد التسليم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {plan.recentMasarAssignments.map((item) => (
                      <tr key={item.assignmentId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{item.title}</td>
                        <td className="py-2.5 px-3 text-slate-700">{item.skillTitle}</td>
                        <td className="py-2.5 px-3 font-bold text-[#0F5C5C] tabular-nums">
                          {item.targetMasteryScore}%
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-700">
                          {item.completedStudentsCount} / {item.targetedStudentsCount} طالب
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                          {formatArabicShortDate(item.dueAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
