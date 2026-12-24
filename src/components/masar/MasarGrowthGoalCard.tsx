import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpLeft,
  BookOpen,
  CheckCircle2,
  Flag,
  HeartHandshake,
  Save,
  Sparkles,
  Target,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { MASAR_SCALE_MAX, type MasarStudentGoalDto } from '../../shared/masar.ts';

interface MasarGrowthGoalCardProps {
  organizationId: number;
  attemptId: number;
  viewerRole: 'student' | 'parent' | 'staff';
  initialGoal?: MasarStudentGoalDto | null;
  onStartPracticeSkill?: (skillId: number) => void;
  onGoalSaved?: (goal: MasarStudentGoalDto) => void;
}

function formatArabicDate(iso: string | null): string {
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

export const MasarGrowthGoalCard: React.FC<MasarGrowthGoalCardProps> = ({
  organizationId,
  attemptId,
  viewerRole,
  initialGoal = null,
  onStartPracticeSkill,
  onGoalSaved,
}) => {
  const [goal, setGoal] = useState<MasarStudentGoalDto | null>(initialGoal);
  const [loading, setLoading] = useState(!initialGoal);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable draft fields (role-scoped)
  const [targetScoreDraft, setTargetScoreDraft] = useState<number>(
    initialGoal?.chosenTargetScore ?? 200
  );
  const [studentNoteDraft, setStudentNoteDraft] = useState<string>(
    initialGoal?.studentCommitmentNoteAr ?? ''
  );
  const [parentNoteDraft, setParentNoteDraft] = useState<string>(
    initialGoal?.parentCommitmentNoteAr ?? ''
  );
  const [teacherNoteDraft, setTeacherNoteDraft] = useState<string>(
    initialGoal?.teacherGuidanceNoteAr ?? ''
  );

  const syncDraftsFromGoal = useCallback((g: MasarStudentGoalDto) => {
    setTargetScoreDraft(g.chosenTargetScore);
    setStudentNoteDraft(g.studentCommitmentNoteAr ?? '');
    setParentNoteDraft(g.parentCommitmentNoteAr ?? '');
    setTeacherNoteDraft(g.teacherGuidanceNoteAr ?? '');
  }, []);

  useEffect(() => {
    if (initialGoal && initialGoal.sourceAttemptId === attemptId) {
      setGoal(initialGoal);
      syncDraftsFromGoal(initialGoal);
      setLoading(false);
    }
  }, [attemptId, initialGoal, syncDraftsFromGoal]);

  const loadGoal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMasarStudentGoal(organizationId, attemptId);
      setGoal(res.goal);
      syncDraftsFromGoal(res.goal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بطاقة الهدف والنمو.');
    } finally {
      setLoading(false);
    }
  }, [attemptId, organizationId, syncDraftsFromGoal]);

  useEffect(() => {
    if (!initialGoal || initialGoal.sourceAttemptId !== attemptId) {
      void loadGoal();
    }
  }, [attemptId, initialGoal, loadGoal]);

  const handleSaveStudentCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveMasarStudentGoal(organizationId, attemptId, {
        chosenTargetScore: targetScoreDraft,
        studentCommitmentNoteAr: studentNoteDraft.trim() || null,
        confirmStudentCommitment: true,
      });
      setGoal(res.goal);
      syncDraftsFromGoal(res.goal);
      setNotice('تم حفظ هدفك الشخصي وتأكيد تعهّدك بالخطة بنجاح.');
      onGoalSaved?.(res.goal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ تعهّد الطالب.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveParentCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveMasarStudentGoal(organizationId, attemptId, {
        parentCommitmentNoteAr: parentNoteDraft.trim() || null,
        confirmParentCommitment: true,
      });
      setGoal(res.goal);
      syncDraftsFromGoal(res.goal);
      setNotice('تم توقيع تعهّد الدعم المنزلي بنجاح وسيظهر في التقرير الرسمي للطالب.');
      onGoalSaved?.(res.goal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ تعهّد ولي الأمر.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStaffGuidance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveMasarStudentGoal(organizationId, attemptId, {
        chosenTargetScore: targetScoreDraft,
        teacherGuidanceNoteAr: teacherNoteDraft.trim() || null,
      });
      setGoal(res.goal);
      syncDraftsFromGoal(res.goal);
      setNotice('تم حفظ الهدف المعتمد والتوجيه التربوي للخطة.');
      onGoalSaved?.(res.goal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ التوجيه التربوي.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !goal) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
        جاري تجهيز بطاقة الهدف والنمو الفردي...
      </div>
    );
  }

  if (!goal) {
    return null;
  }

  const minSelectableTarget = Math.min(MASAR_SCALE_MAX, goal.baselineScore + 1);
  const projectedGain = goal.projectedTargetScore - goal.baselineScore;
  const ambitiousGain = goal.ambitiousTargetScore - goal.baselineScore;
  const chosenGain = goal.chosenTargetScore - goal.baselineScore;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <Target className="w-4 h-4" />
            <span>بطاقة الهدف والنمو الفردي والتعهّد التربوي</span>
          </div>
          <h4 className="text-base font-bold text-slate-900">
            خطة التقدّم نحو {goal.targetTermLabelAr} — {goal.studentName}
          </h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            تنطلق من درجة «مسار» الحالية وتحدّد هدفًا واقعيًا أو طموحًا ومهارات محددة للعمل عليها بشراكة بين الطالب والأسرة والمدرسة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1 font-semibold px-2.5 py-1 rounded-lg border ${
              goal.studentCommittedAt
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-[#F7F9FA] text-slate-600 border-slate-200'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{goal.studentCommittedAt ? 'تعهّد الطالب موثّق' : 'بانتظار تعهّد الطالب'}</span>
          </span>
          <span
            className={`inline-flex items-center gap-1 font-semibold px-2.5 py-1 rounded-lg border ${
              goal.parentCommittedAt
                ? 'bg-teal-50 text-[#0F5C5C] border-teal-200'
                : 'bg-[#F7F9FA] text-slate-600 border-slate-200'
            }`}
          >
            <HeartHandshake className="w-3.5 h-3.5" />
            <span>{goal.parentCommittedAt ? 'تعهّد ولي الأمر موقّع' : 'بانتظار توقيع ولي الأمر'}</span>
          </span>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700"
        >
          {error}
        </div>
      )}

      {/* Visual Growth Track: Baseline -> Projected -> Ambitious -> Chosen */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500">درجة البداية ({goal.windowTitleAr})</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
              {goal.baselineScore}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              معيار نهاية الصف: {goal.gradeNormTargetMean}
            </div>
          </div>

          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500">الهدف المتوقع معياريًا</div>
            <div className="flex items-baseline gap-1.5 mt-1 tabular-nums">
              <span className="text-2xl font-extrabold text-slate-900">
                {goal.projectedTargetScore}
              </span>
              <span className="text-xs font-bold text-[#0F5C5C]">+{projectedGain}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              نمو سنوي متوازن للصف {goal.gradeLevel}
            </div>
          </div>

          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500">الهدف الطموح (التفوّق)</div>
            <div className="flex items-baseline gap-1.5 mt-1 tabular-nums">
              <span className="text-2xl font-extrabold text-emerald-800">
                {goal.ambitiousTargetScore}
              </span>
              <span className="text-xs font-bold text-emerald-700">+{ambitiousGain}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              للتقدّم المتسارع فوق وتيرة الصف
            </div>
          </div>

          <div className="bg-teal-50/60 border border-teal-200 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-[#0F5C5C] flex items-center gap-1">
              <Flag className="w-3.5 h-3.5" />
              <span>الهدف المعتمد في الخطة</span>
            </div>
            <div className="flex items-baseline gap-1.5 mt-1 tabular-nums">
              <span className="text-2xl font-extrabold text-[#0F5C5C]">
                {goal.chosenTargetScore}
              </span>
              <span className="text-xs font-bold text-[#0F5C5C]">+{chosenGain}</span>
            </div>
            <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
              التقدّم المحقق حتى الآن: {goal.progressTowardGoalPct}%
            </div>
          </div>
        </div>

        {/* Horizontal Progress Meter */}
        <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              مسار التقدّم نحو الهدف المعتمد ({goal.baselineScore} ← {goal.chosenTargetScore})
            </span>
            <span className="font-bold text-[#0F5C5C] tabular-nums">
              {goal.achievedGainSoFar > 0
                ? `تحقّق +${goal.achievedGainSoFar} نقطة (${goal.progressTowardGoalPct}%)`
                : `الدرجة الحالية ${goal.latestScore} · مطلوب +${chosenGain} نقطة`}
            </span>
          </div>
          <div className="h-2.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F5C5C] rounded-full transition-all duration-300"
              style={{ width: `${Math.max(goal.progressTowardGoalPct, 4)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Actionable Focus Skills */}
      {goal.focusSkills.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#0F5C5C]" />
            <span>المهارات الأربع إلى الست التي سأعمل عليها لتحقيق الهدف:</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {goal.focusSkills.map((sk) => (
              <div
                key={sk.skillId}
                className="border border-slate-200 rounded-lg px-3.5 py-2.5 bg-white flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{sk.skillTitle}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {sk.domainLabelAr} ·{' '}
                    {sk.priority === 'remediate'
                      ? 'أولوية تأسيس'
                      : sk.priority === 'enrich'
                        ? 'تحدٍّ إثرائي'
                        : 'جاهز للتقوية'}
                  </div>
                </div>
                {viewerRole === 'student' && onStartPracticeSkill && (
                  <button
                    type="button"
                    onClick={() => onStartPracticeSkill(sk.skillId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-[#0F5C5C] hover:bg-teal-50 border border-teal-200 rounded-lg shrink-0 transition-colors"
                  >
                    <BookOpen className="w-3 h-3" />
                    <span>تدرّب</span>
                    <ArrowUpLeft className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Commitment & Guidance Area (Role-Aware) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
        {/* Student Commitment Box */}
        {viewerRole === 'student' ? (
          <form
            onSubmit={handleSaveStudentCommitment}
            className="border border-teal-200/90 bg-teal-50/30 rounded-xl p-4 space-y-3"
          >
            <div className="text-xs font-bold text-[#0F5C5C]">
              اختيار هدفي الشخصي وتأكيد التعهّد
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTargetScoreDraft(goal.projectedTargetScore)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border tabular-nums transition-colors ${
                  targetScoreDraft === goal.projectedTargetScore
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                الهدف المتوقع ({goal.projectedTargetScore})
              </button>
              <button
                type="button"
                onClick={() => setTargetScoreDraft(goal.ambitiousTargetScore)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border tabular-nums transition-colors ${
                  targetScoreDraft === goal.ambitiousTargetScore
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                الهدف الطموح ({goal.ambitiousTargetScore})
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span>أو خصّص:</span>
                <input
                  type="number"
                  min={minSelectableTarget}
                  max={MASAR_SCALE_MAX}
                  value={targetScoreDraft}
                  onChange={(e) =>
                    setTargetScoreDraft(
                      Math.max(
                        minSelectableTarget,
                        Math.min(MASAR_SCALE_MAX, Number(e.target.value) || minSelectableTarget)
                      )
                    )
                  }
                  className="w-20 px-2 py-1 text-xs font-bold bg-white border border-slate-200 rounded-lg tabular-nums text-center"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700">
                تعهّدي الشخصي وملاحظتي للخطة (اختياري)
              </span>
              <textarea
                rows={2}
                maxLength={400}
                value={studentNoteDraft}
                onChange={(e) => setStudentNoteDraft(e.target.value)}
                placeholder="مثال: سأتدرّب 15 دقيقة يوميًا على مهارات الفهم القرائي والإملاء للوصول إلى هدفي."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C] resize-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {goal.studentCommittedAt ? (
                <span className="text-[11px] text-emerald-700 font-semibold">
                  مؤكّد بتاريخ {formatArabicDate(goal.studentCommittedAt)}
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  يظهر تعهّدك لولي الأمر وفي تقرير A4 الرسمي
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? 'جاري الحفظ...'
                    : goal.studentCommittedAt
                      ? 'تحديث هدفي وتعهّدي'
                      : 'أؤكّد تعهّدي بالخطة'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          <div className="border border-slate-200 bg-[#F7F9FA] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">تعهّد الطالب بالخطة</span>
              <span className="text-[11px] font-semibold text-slate-600">
                {goal.studentCommittedAt
                  ? `مؤكّد في ${formatArabicDate(goal.studentCommittedAt)}`
                  : 'لم يوقّع الطالب بعد'}
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              {goal.studentCommitmentNoteAr ||
                (goal.studentCommittedAt
                  ? 'أكّد الطالب التزامه بالعمل على المهارات المحددة للوصول إلى هدفه المعتمد.'
                  : 'سيظهر نص تعهّد الطالب هنا فور تأكيده للخطة من حسابه.')}
            </p>
          </div>
        )}

        {/* Parent Commitment Box OR Staff Guidance Box */}
        {viewerRole === 'parent' ? (
          <form
            onSubmit={handleSaveParentCommitment}
            className="border border-teal-200/90 bg-teal-50/30 rounded-xl p-4 space-y-3"
          >
            <div className="text-xs font-bold text-[#0F5C5C] flex items-center gap-1.5">
              <HeartHandshake className="w-4 h-4" />
              <span>توقيع تعهّد الدعم المنزلي من ولي الأمر</span>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700">
                رسالة تشجيع وخطة المتابعة المنزلية (اختياري)
              </span>
              <textarea
                rows={2}
                maxLength={400}
                value={parentNoteDraft}
                onChange={(e) => setParentNoteDraft(e.target.value)}
                placeholder="مثال: سنخصّص 10 دقائق مساءً للقراءة الهادئة ومتابعة مهارات مسار معًا."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C] resize-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {goal.parentCommittedAt ? (
                <span className="text-[11px] text-emerald-700 font-semibold">
                  موقّع بتاريخ {formatArabicDate(goal.parentCommittedAt)}
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  يظهر توقيعك في بطاقة الطالب وتقرير A4 الرسمي
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? 'جاري التوقيع...'
                    : goal.parentCommittedAt
                      ? 'تحديث تعهّد الدعم المنزلي'
                      : 'توقيع تعهّد الدعم المنزلي'}
                </span>
              </button>
            </div>
          </form>
        ) : viewerRole === 'staff' ? (
          <form
            onSubmit={handleSaveStaffGuidance}
            className="border border-slate-200 bg-[#F7F9FA] rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">
                توجيه المعلم / المشرف الأكاديمي
              </span>
              {goal.parentCommittedAt && (
                <span className="text-[11px] text-[#0F5C5C] font-semibold">
                  تعهّد ولي الأمر موقّع ({formatArabicDate(goal.parentCommittedAt)})
                </span>
              )}
            </div>

            {goal.parentCommitmentNoteAr && (
              <div className="p-2.5 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-700">
                <span className="font-bold text-slate-900">ملاحظة ولي الأمر: </span>
                {goal.parentCommitmentNoteAr}
              </div>
            )}

            <textarea
              rows={2}
              maxLength={450}
              value={teacherNoteDraft}
              onChange={(e) => setTeacherNoteDraft(e.target.value)}
              placeholder="اكتب توصية تربوية مختصرة للطالب وولي الأمر لدعم هذه الخطة..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C] resize-none"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'جاري الحفظ...' : 'حفظ التوجيه التربوي'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="border border-slate-200 bg-[#F7F9FA] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">دعم ولي الأمر وتوجيه المعلم</span>
              <span className="text-[11px] font-semibold text-slate-600">
                {goal.parentCommittedAt
                  ? `وقّع ولي الأمر في ${formatArabicDate(goal.parentCommittedAt)}`
                  : 'بانتظار توقيع ولي الأمر'}
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              {goal.parentCommitmentNoteAr ||
                (goal.parentCommittedAt
                  ? `وقّع ولي الأمر (${goal.parentCommittedByName ?? 'ولي الأمر'}) تعهّد الدعم المنزلي لهذه الخطة.`
                  : 'عند دخول ولي الأمر إلى بوابته وتوقيع تعهّد الدعم المنزلي سيظهر تشجيعه هنا.')}
            </p>
            {goal.teacherGuidanceNoteAr && (
              <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-700">
                <span className="font-bold text-[#0F5C5C]">
                  توجيه {goal.teacherUpdatedByName ?? 'المعلم'}:{' '}
                </span>
                {goal.teacherGuidanceNoteAr}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Show teacher guidance note cleanly to Parent if set */}
      {viewerRole === 'parent' && goal.teacherGuidanceNoteAr && (
        <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200 text-xs text-slate-700 leading-relaxed">
          <span className="font-bold text-[#0F5C5C]">
            توجيه {goal.teacherUpdatedByName ?? 'معلم اللغة العربية'}:{' '}
          </span>
          {goal.teacherGuidanceNoteAr}
        </div>
      )}
    </section>
  );
};
