import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  History,
  Layers,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  apiClient,
  type DifferentiatedGroupingClientDto,
  type InterventionBatchHistoryClientDto,
} from '../../lib/apiClient.ts';
import type {
  InterventionGroupType,
  SuggestedGroupStudent,
  SuggestedInterventionGroup,
} from '../../shared/growthAndExams.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import type { SkillSummaryDto, TeacherClassroomOptionDto } from '../../shared/types.ts';

interface DifferentiatedGroupingPanelProps {
  organizationId: number;
  classrooms: TeacherClassroomOptionDto[];
  defaultClassroomId: number | null;
  skillsCatalog: SkillSummaryDto[];
  canDispatch: boolean;
  onDispatched?: () => void;
}

interface EditableGroupState {
  groupId: string;
  groupNameAr: string;
  groupType: InterventionGroupType;
  targetSkillId: number;
  targetSkillTitle: string;
  unitTitle: string | null;
  dominantErrorType: string;
  instructionsAr: string;
  targetMasteryScore: number;
  students: SuggestedGroupStudent[];
}

const GROUP_TYPE_META: Record<
  InterventionGroupType,
  { labelAr: string; textClass: string; borderClass: string; bgClass: string }
> = {
  remediation: {
    labelAr: 'علاجي مكثف',
    textClass: 'text-[#B45309]',
    borderClass: 'border-amber-200',
    bgClass: 'bg-amber-50/60',
  },
  reinforcement: {
    labelAr: 'تعزيز وتثبيت',
    textClass: 'text-[#0F5C5C]',
    borderClass: 'border-teal-200',
    bgClass: 'bg-teal-50/50',
  },
  enrichment: {
    labelAr: 'إثراء وتميّز',
    textClass: 'text-[#15803D]',
    borderClass: 'border-emerald-200',
    bgClass: 'bg-emerald-50/50',
  },
};

function toEditableGroups(groups: SuggestedInterventionGroup[]): EditableGroupState[] {
  return groups.map((g) => ({
    groupId: g.groupId,
    groupNameAr: g.groupNameAr,
    groupType: g.groupType,
    targetSkillId: g.targetSkillId,
    targetSkillTitle: g.targetSkillTitle,
    unitTitle: g.unitTitle,
    dominantErrorType: g.dominantErrorType,
    instructionsAr: g.recommendedInstructionsAr,
    targetMasteryScore: g.targetMasteryScore,
    students: [...g.students],
  }));
}

export function DifferentiatedGroupingPanel({
  organizationId,
  classrooms,
  defaultClassroomId,
  skillsCatalog,
  canDispatch,
  onDispatched,
}: DifferentiatedGroupingPanelProps) {
  const [classroomId, setClassroomId] = useState<number>(
    defaultClassroomId ?? classrooms[0]?.id ?? 0
  );
  const [data, setData] = useState<DifferentiatedGroupingClientDto | null>(null);
  const [editableGroups, setEditableGroups] = useState<EditableGroupState[]>([]);
  const [recentBatches, setRecentBatches] = useState<InterventionBatchHistoryClientDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Batch dispatch settings
  const [batchTitle, setBatchTitle] = useState('خطة التجميع العلاجي الأسبوعية');
  const [dueAt, setDueAt] = useState('');
  const [createAssignments, setCreateAssignments] = useState(true);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<{
    remediationPlansCreated: number;
    assignmentsCreated: number;
    batchTitle: string;
  } | null>(null);

  useEffect(() => {
    if (defaultClassroomId && defaultClassroomId !== classroomId) {
      setClassroomId(defaultClassroomId);
    } else if (!classroomId && classrooms[0]?.id) {
      setClassroomId(classrooms[0].id);
    }
  }, [defaultClassroomId, classrooms, classroomId]);

  const loadSuggestions = useCallback(async () => {
    if (!classroomId) return;
    setLoading(true);
    setError(null);
    setDispatchSuccess(null);
    try {
      const res = await apiClient.getDifferentiatedGroups(organizationId, classroomId);
      setData(res);
      setEditableGroups(toEditableGroups(res.groups));
      setRecentBatches(res.recentBatches);
      setBatchTitle(`خطة التجميع التفريقي — ${res.classroomName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحليل مجموعات الفصل الدراسي.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, classroomId]);

  useEffect(() => {
    void loadSuggestions();
  }, [loadSuggestions]);

  const handleUpdateGroupField = <K extends keyof EditableGroupState>(
    groupId: string,
    key: K,
    value: EditableGroupState[K]
  ) => {
    setEditableGroups((prev) =>
      prev.map((grp) => {
        if (grp.groupId !== groupId) return grp;
        if (key === 'targetSkillId') {
          const matchedSkill = skillsCatalog.find((s) => s.id === Number(value));
          return {
            ...grp,
            targetSkillId: Number(value),
            targetSkillTitle: matchedSkill?.title ?? grp.targetSkillTitle,
          };
        }
        return { ...grp, [key]: value };
      })
    );
  };

  const handleMoveStudent = (
    studentId: number,
    fromGroupId: string,
    toGroupId: string
  ) => {
    if (fromGroupId === toGroupId) return;
    setEditableGroups((prev) => {
      const source = prev.find((g) => g.groupId === fromGroupId);
      const studentObj = source?.students.find((s) => s.studentId === studentId);
      if (!studentObj) return prev;
      return prev.map((grp) => {
        if (grp.groupId === fromGroupId) {
          return {
            ...grp,
            students: grp.students.filter((s) => s.studentId !== studentId),
          };
        }
        if (grp.groupId === toGroupId) {
          if (grp.students.some((s) => s.studentId === studentId)) return grp;
          return {
            ...grp,
            students: [...grp.students, studentObj],
          };
        }
        return grp;
      });
    });
  };

  const handleRemoveStudent = (groupId: string, studentId: number) => {
    setEditableGroups((prev) =>
      prev.map((grp) =>
        grp.groupId === groupId
          ? { ...grp, students: grp.students.filter((s) => s.studentId !== studentId) }
          : grp
      )
    );
  };

  const handleAddCustomGroup = () => {
    const defaultSkill = skillsCatalog[0];
    if (!defaultSkill) return;
    const newId = `custom-${Date.now()}`;
    setEditableGroups((prev) => [
      ...prev,
      {
        groupId: newId,
        groupNameAr: `مجموعة مخصصة (${prev.length + 1})`,
        groupType: 'reinforcement',
        targetSkillId: defaultSkill.id,
        targetSkillTitle: defaultSkill.title,
        unitTitle: null,
        dominantErrorType: 'rule_application',
        instructionsAr:
          'مراجعة القاعدة النحوية أو الإملائية المستهدفة، ثم حل ٥ تدريبات تطبيقية متدرجة.',
        targetMasteryScore: 85,
        students: [],
      },
    ]);
  };

  const handleDeleteEmptyGroup = (groupId: string) => {
    setEditableGroups((prev) => prev.filter((g) => g.groupId !== groupId));
  };

  const pendingDispatchKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const currentPayloadFingerprint = JSON.stringify({
    classroomId,
    batchTitle: batchTitle.trim(),
    dueAt: dueAt || null,
    createAssignments,
    groups: editableGroups
      .filter((g) => g.students.length > 0)
      .map((g) => ({
        groupNameAr: g.groupNameAr.trim() || 'مجموعة علاجية',
        groupType: g.groupType,
        targetSkillId: g.targetSkillId,
        dominantErrorType: g.dominantErrorType || 'rule_application',
        instructionsAr: g.instructionsAr.trim() || 'تدريب علاجي موجه للمهارة المستهدفة.',
        targetMasteryScore: g.targetMasteryScore,
        studentIds: g.students.map((s) => s.studentId),
      })),
  });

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
    const nonEmptyGroups = editableGroups.filter((g) => g.students.length > 0);
    if (nonEmptyGroups.length === 0) {
      setError('يلزم وجود طالب واحد على الأقل داخل مجموعة قبل الإسناد.');
      return;
    }
    if (batchTitle.trim().length < 3) {
      setError('يرجى إدخال عنوان واضح للدفعة العلاجية (٣ أحرف على الأقل).');
      return;
    }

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
      const res = await apiClient.dispatchDifferentiatedBatch(organizationId, {
        classroomId,
        batchTitle: batchTitle.trim(),
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        createAssignments,
        idempotencyKey,
        groups: nonEmptyGroups.map((g) => ({
          groupNameAr: g.groupNameAr.trim() || 'مجموعة علاجية',
          groupType: g.groupType,
          targetSkillId: g.targetSkillId,
          dominantErrorType: g.dominantErrorType || 'rule_application',
          instructionsAr: g.instructionsAr.trim() || 'تدريب علاجي موجه للمهارة المستهدفة.',
          targetMasteryScore: g.targetMasteryScore,
          studentIds: g.students.map((s) => s.studentId),
        })),
      });
      // Rotate key immediately after a successful dispatch
      pendingDispatchKeyRef.current = null;
      setDispatchSuccess({
        remediationPlansCreated: res.remediationPlansCreated,
        assignmentsCreated: res.assignmentsCreated,
        batchTitle: res.batch.batchTitle,
      });
      setRecentBatches((prev) => [res.batch, ...prev.slice(0, 9)]);
      onDispatched?.();
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      if (status >= 400 && status < 500) {
        pendingDispatchKeyRef.current = null;
      }
      setError(err instanceof Error ? err.message : 'تعذّر إسناد الدفعة العلاجية.');
    } finally {
      setDispatching(false);
    }
  };

  const totalAssignedStudents = editableGroups.reduce((acc, g) => acc + g.students.length, 0);
  const activeGroupsCount = editableGroups.filter((g) => g.students.length > 0).length;

  return (
    <div className="space-y-6">
      {/* Top Studio Header & Classroom Picker */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
              <Layers className="w-4 h-4" />
              <span>التدريس التفريقي الذكي داخل الفصل</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              استوديو التجميع العلاجي حسب الفجوات وأنماط الأخطاء
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              يحلّل النظام أضعف مهارة ونمط الخطأ الغالب لكل طالب في الفصل ويقترح مجموعات متجانسة.
              عدّل نقل الطلاب أو المهارة المستهدفة كما تشاء ثم أسند الخطط والواجبات بنقرة واحدة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="اختيار الفصل للتجميع العلاجي"
              value={classroomId}
              onChange={(e) => setClassroomId(Number(e.target.value))}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg"
            >
              {classrooms.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} · الصف {cls.gradeLevel} ({cls.studentCount} طالب)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadSuggestions()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>إعادة التجميع التلقائي</span>
            </button>

            <button
              type="button"
              onClick={handleAddCustomGroup}
              disabled={skillsCatalog.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F5C5C] bg-white hover:bg-teal-50 border border-[#0F5C5C] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>مجموعة إضافية</span>
            </button>
          </div>
        </div>

        {/* Dispatch Configuration Bar */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              عنوان الدفعة العلاجية
            </label>
            <input
              type="text"
              value={batchTitle}
              onChange={(e) => setBatchTitle(e.target.value)}
              placeholder="مثال: خطة التجميع الأسبوعية — أسبوع ٣"
              className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              موعد الاستحقاق (اختياري)
            </label>
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
            />
          </div>

          <div className="md:col-span-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={createAssignments}
                onChange={(e) => setCreateAssignments(e.target.checked)}
                className="w-4 h-4 accent-[#0F5C5C] rounded"
              />
              <span>إنشاء واجب لكل مجموعة</span>
            </label>

            {canDispatch && (
              <button
                type="button"
                disabled={dispatching || activeGroupsCount === 0}
                onClick={() => void handleDispatch()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {dispatching
                    ? 'جاري الإسناد...'
                    : `إسناد ${activeGroupsCount} مجموعات (${totalAssignedStudents} طالب)`}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>{error}</span>
        </div>
      )}

      {dispatchSuccess && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <div>
            <p className="font-semibold">
              تم إسناد «{dispatchSuccess.batchTitle}» بنجاح لطلاب الفصل.
            </p>
            <p className="text-emerald-800 mt-0.5 tabular-nums">
              خطط علاجية جديدة: {dispatchSuccess.remediationPlansCreated} · واجبات موجهة أُنشئت:{' '}
              {dispatchSuccess.assignmentsCreated}
            </p>
          </div>
        </div>
      )}

      {/* Editable Groups Grid */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-64 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : editableGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <Users className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">
            لا يوجد طلاب مسجّلون في هذا الفصل بعد
          </p>
          <p className="text-xs text-slate-500">
            عند تسكين الطلاب في الفصل سيقوم المحرك بتقسيمهم تلقائيًا إلى مجموعات علاجية وإثرائية.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {editableGroups.map((group) => {
            const meta = GROUP_TYPE_META[group.groupType];
            const errorLabel =
              ERROR_TYPE_LABELS[group.dominantErrorType as ErrorType] ?? 'تطبيق القاعدة';

            return (
              <article
                key={group.groupId}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                {/* Card Header */}
                <div className={`px-4 py-3.5 border-b ${meta.borderClass} ${meta.bgClass} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      <span className={meta.textClass}>{meta.labelAr}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600 tabular-nums">
                        {group.students.length} طلاب
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">النمط الغالب: {errorLabel}</span>
                    </div>
                    {group.students.length === 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteEmptyGroup(group.groupId)}
                        className="p-1 text-slate-400 hover:text-rose-700 rounded cursor-pointer"
                        title="حذف المجموعة الفارغة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={group.groupNameAr}
                      onChange={(e) =>
                        handleUpdateGroupField(group.groupId, 'groupNameAr', e.target.value)
                      }
                      aria-label="اسم المجموعة"
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                    />
                    <select
                      aria-label="نوع المسار"
                      value={group.groupType}
                      onChange={(e) =>
                        handleUpdateGroupField(
                          group.groupId,
                          'groupType',
                          e.target.value as InterventionGroupType
                        )
                      }
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="remediation">علاجي مكثف</option>
                      <option value="reinforcement">تعزيز وتثبيت</option>
                      <option value="enrichment">إثراء وتميّز</option>
                    </select>
                  </div>
                </div>

                {/* Target Skill & Instructions */}
                <div className="p-4 space-y-3 border-b border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        المهارة المستهدفة للمجموعة
                      </label>
                      <select
                        value={group.targetSkillId}
                        onChange={(e) =>
                          handleUpdateGroupField(
                            group.groupId,
                            'targetSkillId',
                            Number(e.target.value)
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg"
                      >
                        {skillsCatalog.map((sk) => (
                          <option key={sk.id} value={sk.id}>
                            {sk.title} ({sk.skillCode})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        هدف الإتقان %
                      </label>
                      <input
                        type="number"
                        min={60}
                        max={100}
                        value={group.targetMasteryScore}
                        onChange={(e) =>
                          handleUpdateGroupField(
                            group.groupId,
                            'targetMasteryScore',
                            Math.min(100, Math.max(60, Number(e.target.value) || 85))
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      توجيهات التدخل العلاجي للمجموعة
                    </label>
                    <textarea
                      rows={2}
                      value={group.instructionsAr}
                      onChange={(e) =>
                        handleUpdateGroupField(group.groupId, 'instructionsAr', e.target.value)
                      }
                      className="w-full px-2.5 py-1.5 text-xs text-slate-800 bg-slate-50/70 border border-slate-200 rounded-lg leading-relaxed focus:bg-white focus:outline-none focus:border-[#0F5C5C]"
                    />
                  </div>
                </div>

                {/* Students List with Live Move Control */}
                <div className="p-4 flex-1 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                    <span>الطلاب داخل المجموعة</span>
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <ArrowLeftRight className="w-3 h-3" />
                      يمكنك نقل أي طالب لمجموعة أخرى
                    </span>
                  </div>

                  {group.students.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-200 rounded-lg">
                      لا يوجد طلاب حاليًا — انقل طالبًا من مجموعة أخرى إلى هنا
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {group.students.map((st) => (
                        <div
                          key={st.studentId}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{st.fullName}</p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              الإتقان الحالي: {st.currentMasteryScore}% · الصف {st.gradeLevel}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {editableGroups.length > 1 && (
                              <select
                                aria-label={`نقل ${st.fullName} إلى مجموعة أخرى`}
                                value={group.groupId}
                                onChange={(e) =>
                                  handleMoveStudent(st.studentId, group.groupId, e.target.value)
                                }
                                className="px-2 py-1 text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-md max-w-[140px]"
                              >
                                {editableGroups.map((targetG) => (
                                  <option key={targetG.groupId} value={targetG.groupId}>
                                    {targetG.groupId === group.groupId
                                      ? 'بقاء هنا'
                                      : `نقل ← ${targetG.groupNameAr}`}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveStudent(group.groupId, st.studentId)}
                              className="p-1 text-slate-400 hover:text-rose-700 rounded cursor-pointer"
                              title="استبعاد من هذه الدفعة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recent Dispatched Intervention Batches Audit */}
      {recentBatches.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <History className="w-4 h-4 text-[#0F5C5C]" />
            <span>سجل الدفعات العلاجية المُسندة مؤخرًا ({data?.classroomName})</span>
          </div>
          <div className="divide-y divide-slate-100">
            {recentBatches.map((batch) => (
              <div
                key={batch.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">{batch.batchTitle}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {batch.groupsCount} مجموعات · {batch.remediationPlansCreated} خطط علاجية ·{' '}
                    {batch.assignmentsCreated} واجبات موجهة ·{' '}
                    {new Date(batch.createdAt).toLocaleDateString('ar-SA')}
                  </p>
                </div>
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-2 gap-y-1">
                  {batch.groupsSummary.map((gs, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-[#C89B3C]" />
                      <span>
                        {gs.groupNameAr} ({gs.studentCount})
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
