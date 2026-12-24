import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  Home,
  MessageSquare,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type {
  ParentActivityEngagementRating,
  ParentHomeActivitiesWorkspaceDto,
  ParentHomeMicroActivityDto,
} from '../../shared/parentHomeActivities.ts';

interface ParentHomeMicroActivitiesCardProps {
  organizationId: number;
  studentId: number;
}

const ENGAGEMENT_OPTIONS: Array<{
  value: ParentActivityEngagementRating;
  labelAr: string;
}> = [
  { value: 'easy', labelAr: 'سهل وممتع' },
  { value: 'just_right', labelAr: 'مناسب تمامًا' },
  { value: 'challenging', labelAr: 'احتاج مساعدة' },
];

export function ParentHomeMicroActivitiesCard({
  organizationId,
  studentId,
}: ParentHomeMicroActivitiesCardProps) {
  const [workspace, setWorkspace] = useState<ParentHomeActivitiesWorkspaceDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [expandedNoteKeys, setExpandedNoteKeys] = useState<Record<string, boolean>>({});

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getParentHomeActivities(organizationId, studentId);
      setWorkspace(res.workspace);
      const nextNotes: Record<string, string> = {};
      for (const act of res.workspace.activities) {
        nextNotes[act.activityKey] = act.parentNoteAr ?? '';
      }
      setDraftNotes(nextNotes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذّر تحميل الأنشطة المنزلية التفاعلية السريعة.'
      );
    } finally {
      setLoading(false);
    }
  }, [organizationId, studentId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const submitCheckin = async (
    activity: ParentHomeMicroActivityDto,
    overrides: {
      completed?: boolean;
      engagementRating?: ParentActivityEngagementRating | null;
      parentNoteAr?: string | null;
    }
  ) => {
    setSavingKey(activity.activityKey);
    setError(null);
    try {
      const res = await apiClient.checkinParentHomeActivity({
        organizationId,
        studentId,
        activityKey: activity.activityKey,
        activityTitleAr: activity.titleAr,
        targetSkillTitleAr: activity.targetSkillTitleAr,
        completed: overrides.completed ?? activity.completed,
        engagementRating:
          overrides.engagementRating !== undefined
            ? overrides.engagementRating
            : activity.engagementRating,
        parentNoteAr:
          overrides.parentNoteAr !== undefined
            ? overrides.parentNoteAr
            : (draftNotes[activity.activityKey]?.trim() || null),
      });
      setWorkspace(res.workspace);
      const nextNotes: Record<string, string> = {};
      for (const act of res.workspace.activities) {
        nextNotes[act.activityKey] = act.parentNoteAr ?? '';
      }
      setDraftNotes(nextNotes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر حفظ حالة النشاط المنزلي.'
      );
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="h-6 w-56 bg-slate-100 rounded animate-pulse" />
        <div className="grid md:grid-cols-3 gap-4">
          <div className="h-56 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-56 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-56 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 flex items-center justify-between gap-3">
        <div className="flex items-start gap-2 text-sm text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-800 bg-white border border-rose-200 rounded-lg cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  if (!workspace) return null;

  const progressPct =
    workspace.totalThisWeekCount > 0
      ? Math.round((workspace.completedThisWeekCount / workspace.totalThisWeekCount) * 100)
      : 0;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      {/* Header + Streak Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C]">
            <Home className="w-4 h-4" />
            <span>الأنشطة المنزلية التفاعلية السريعة (١٠ دقائق في الأسبوع) · {workspace.weekLabelAr}</span>
          </div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            ٣ أنشطة لغوية جاهزة للتطبيق مع {workspace.studentName} دون الحاجة لخبرة تدريسية
          </h3>
          <p className="text-xs text-slate-600">
            مُصمّمة تلقائيًا بناءً على أولويات {workspace.studentName} الحالية في المهارات العربية
            لتعزيز الإتقان في المنزل خلال دقائق معدودة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="px-3.5 py-2 rounded-xl bg-teal-50/70 border border-teal-200 text-center min-w-[92px]">
            <div className="text-[11px] text-[#0F5C5C]">إنجاز الأسبوع</div>
            <div className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums">
              {workspace.completedThisWeekCount} / {workspace.totalThisWeekCount}
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-amber-50/70 border border-amber-200 text-center min-w-[92px]">
            <div className="inline-flex items-center gap-1 text-[11px] text-amber-800">
              <Flame className="w-3.5 h-3.5 text-amber-600" />
              <span>سلسلة الأسابيع</span>
            </div>
            <div className="font-display text-lg font-bold text-amber-900 tabular-nums">
              {workspace.activeWeeksStreak} أسبوع
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-center min-w-[92px]">
            <div className="text-[11px] text-slate-500">إجمالي المنجز</div>
            <div className="font-display text-lg font-bold text-slate-900 tabular-nums">
              {workspace.totalCompletedAllTime}
            </div>
          </div>
        </div>
      </div>

      {/* Weekly Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700">تقدّم خطة الدعم المنزلي لهذا الأسبوع</span>
          <span className="font-bold text-[#0F5C5C] tabular-nums">{progressPct}%</span>
        </div>
        <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0F5C5C] rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-2.5 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3 Concrete Ready-to-Run Activity Cards */}
      <div className="grid lg:grid-cols-3 gap-4">
        {workspace.activities.map((activity, idx) => {
          const isSaving = savingKey === activity.activityKey;
          const noteOpen = Boolean(expandedNoteKeys[activity.activityKey] || activity.parentNoteAr);
          const draftNote = draftNotes[activity.activityKey] ?? '';

          return (
            <article
              key={activity.activityKey}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                activity.completed
                  ? 'bg-emerald-50/40 border-emerald-200'
                  : 'bg-[#FAFBF9] border-slate-200'
              }`}
            >
              <div className="space-y-3">
                {/* Top Row */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-[#0F5C5C]">
                      نشاط {idx + 1} · {activity.domainLabelAr}
                    </div>
                    <h4 className="font-display text-sm font-bold text-slate-900 mt-0.5 leading-snug">
                      {activity.titleAr}
                    </h4>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-2 py-1 shrink-0 tabular-nums">
                    <Clock className="w-3 h-3 text-[#0F5C5C]" />
                    <span>{activity.durationMinutes} د</span>
                  </span>
                </div>

                {/* Target Skill */}
                <div className="text-xs text-slate-700 bg-white border border-slate-200/80 rounded-lg px-3 py-2">
                  <span className="font-semibold text-slate-500">المهارة المستهدفة: </span>
                  <span className="font-bold text-slate-900">{activity.targetSkillTitleAr}</span>
                </div>

                {/* Parent Script */}
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-[#0F5C5C]">كيف تبدأ مع ابنك؟</div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {activity.parentScriptAr}
                  </p>
                </div>

                {/* Ready-to-Use Arabic Prompts */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700">
                    أمثلة وجمل جاهزة للتطبيق المباشر:
                  </div>
                  <ul className="space-y-1.5">
                    {activity.readyPromptsAr.map((promptText, pIdx) => (
                      <li
                        key={pIdx}
                        className="text-xs text-slate-800 bg-white border border-slate-200/80 rounded-lg px-2.5 py-2 leading-relaxed"
                      >
                        {promptText}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Success Cue */}
                <div className="flex items-start gap-1.5 text-[11px] text-emerald-900 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-2.5 py-2 leading-relaxed">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>علامة الإتقان: </strong>
                    {activity.successCueAr}
                  </span>
                </div>
              </div>

              {/* Interactive Parent Check-in Controls */}
              <div className="pt-3 border-t border-slate-200/80 space-y-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    void submitCheckin(activity, {
                      completed: !activity.completed,
                    })
                  }
                  className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    activity.completed
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-[#0F5C5C] hover:bg-[#0c4a4a] text-white'
                  }`}
                >
                  {isSaving ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : activity.completed ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Circle className="w-4 h-4" />
                  )}
                  <span>
                    {activity.completed
                      ? 'تم تنفيذ النشاط بنجاح (اضغط للتعديل)'
                      : 'توثيق تنفيذ النشاط مع ابني'}
                  </span>
                </button>

                {/* 3-Option Engagement Rating */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    كيف كان تفاعل {workspace.studentName} مع النشاط؟
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ENGAGEMENT_OPTIONS.map((opt) => {
                      const active = activity.engagementRating === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            void submitCheckin(activity, {
                              completed: true,
                              engagementRating: active ? null : opt.value,
                            })
                          }
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.labelAr}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Parent Note */}
                {!noteOpen ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedNoteKeys((prev) => ({ ...prev, [activity.activityKey]: true }))
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 hover:text-[#0F5C5C] cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>إضافة ملاحظة قصيرة للمتابعة</span>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={draftNote}
                      onChange={(e) =>
                        setDraftNotes((prev) => ({
                          ...prev,
                          [activity.activityKey]: e.target.value,
                        }))
                      }
                      placeholder="اكتب ملاحظة سريعة حول ما أبدع فيه ابنك أو ما يحتاج تدريبًا إضافيًا..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-[#0F5C5C]"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          void submitCheckin(activity, {
                            parentNoteAr: draftNote.trim() || null,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3 h-3" />
                        <span>حفظ الملاحظة</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
