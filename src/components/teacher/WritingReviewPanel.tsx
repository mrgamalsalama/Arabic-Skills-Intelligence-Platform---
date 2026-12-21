import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, FilePenLine, RotateCcw } from 'lucide-react';
import {
  apiClient,
  type TeacherWritingReviewItemClientDto,
} from '../../lib/apiClient.ts';
import {
  WRITING_RUBRIC_CRITERIA,
  computeFinalWritingScore,
  type WritingCriterionKey,
  type WritingCriterionScores,
} from '../../shared/arabicWriting.ts';

interface WritingReviewPanelProps {
  organizationId: number;
}

const DEFAULT_SCORES: WritingCriterionScores = {
  ideas_relevance: 14,
  organization_cohesion: 14,
  grammar_accuracy: 14,
  spelling_punctuation: 14,
  vocabulary_style: 14,
};

export function WritingReviewPanel({ organizationId }: WritingReviewPanelProps) {
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_teacher_review' | 'approved' | 'needs_revision'
  >('pending_teacher_review');
  const [items, setItems] = useState<TeacherWritingReviewItemClientDto[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [scores, setScores] = useState<WritingCriterionScores>(DEFAULT_SCORES);
  const [teacherFeedback, setTeacherFeedback] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listWritingReviewQueue(organizationId, statusFilter);
      setItems(res.submissions);
      setSelectedId((prev) =>
        prev && res.submissions.some((s) => s.id === prev)
          ? prev
          : res.submissions[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل قائمة مراجعة كتابات الطلاب.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, statusFilter]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const selectedItem = useMemo(
    () => items.find((s) => s.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );

  // Sync editor sliders whenever teacher selects a submission
  useEffect(() => {
    if (!selectedItem) return;
    setSuccessMsg(null);
    const nextScores: WritingCriterionScores = { ...DEFAULT_SCORES };
    for (const c of WRITING_RUBRIC_CRITERIA) {
      const fromTeacher = selectedItem.teacherRubricScores?.[c.key];
      const fromAi = selectedItem.aiRubric?.criteria.find((x) => x.key === c.key)?.score;
      nextScores[c.key] =
        typeof fromTeacher === 'number'
          ? fromTeacher
          : typeof fromAi === 'number'
          ? fromAi
          : 14;
    }
    setScores(nextScores);
    setTeacherFeedback(
      selectedItem.teacherFeedbackAr ??
        selectedItem.aiRubric?.overallSummaryAr ??
        ''
    );
  }, [selectedItem?.id]);

  const liveFinal = useMemo(() => computeFinalWritingScore(scores), [scores]);

  const handleSaveReview = async (decision: 'approved' | 'needs_revision') => {
    if (!selectedItem) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.reviewWritingSubmission(selectedItem.id, {
        organizationId,
        criteriaScores: scores,
        teacherFeedbackAr: teacherFeedback.trim(),
        decision,
      });
      setSuccessMsg(
        decision === 'approved'
          ? `تم اعتماد الدرجة النهائية (${res.review.finalApprovedScore}/100) وتحديث ملف إتقان الطالب.`
          : 'تمت إعادة المسودة إلى الطالب مع ملاحظاتك التربوية للتحسين.'
      );
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ قرار المراجعة.');
    } finally {
      setSaving(false);
    }
  };

  const updateCriterion = (key: WritingCriterionKey, value: number) => {
    setScores((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(20, Math.round(value))),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            مراجعة واعتماد فقرات ورشة الكتابة بالمعايير الخمسة
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            راجع التقييم الأولي لكل طالب، عدّل درجات المعايير الخمسة عند الحاجة، واعتمد الدرجة النهائية.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
          {[
            { id: 'pending_teacher_review' as const, label: 'بانتظار الاعتماد' },
            { id: 'approved' as const, label: 'معتمدة' },
            { id: 'needs_revision' as const, label: 'أُعيدت للتحسين' },
            { id: 'all' as const, label: 'الكل' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#047857] font-semibold">
          {successMsg}
        </div>
      )}

      {loading ? (
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <FilePenLine className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            لا توجد مسودات كتابية ضمن هذا التصنيف حاليًا
          </p>
          <p className="text-xs text-slate-500">
            عندما يسلّم الطلاب فقراتهم في ورشة الكتابة داخل مركز المختبرات العربية ستظهر هنا فورًا للمراجعة والاعتماد.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Submissions Queue List (4 cols) */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {items.map((item) => {
              const active = selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full p-4 text-right transition-colors cursor-pointer space-y-1.5 ${
                    active ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {item.studentName}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#0F5C5C] tabular-nums shrink-0">
                      {item.finalApprovedScore ?? item.aiPreliminaryScore ?? '—'}/100
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-1">{item.promptTitle}</p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                    <span>
                      {item.status === 'approved'
                        ? 'معتمدة'
                        : item.status === 'needs_revision'
                        ? 'أُعيدت للتحسين'
                        : 'بانتظار مراجعتك'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{item.wordCount} كلمة</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Review Desk (8 cols) */}
          {selectedItem && (
            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">
                    الطالب: <strong className="text-slate-800">{selectedItem.studentName}</strong> ·{' '}
                    {selectedItem.genreLabelAr} · {selectedItem.wordCount} كلمة
                  </p>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                    {selectedItem.promptTitle}
                  </h3>
                </div>
                <div className="text-left tabular-nums">
                  <p className="text-[11px] text-slate-500">الدرجة النهائية المقترحة للاعتماد</p>
                  <p className="font-mono text-2xl font-bold text-[#0F5C5C]">
                    {liveFinal.totalScore}/100
                  </p>
                  <p className="text-[11px] text-slate-600">{liveFinal.bandAr}</p>
                </div>
              </div>

              {/* Student Draft */}
              <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-2">
                <p className="text-xs font-bold text-slate-700">نص الطالب</p>
                <p
                  dir="rtl"
                  className="text-sm sm:text-base text-slate-900 leading-[2] whitespace-pre-wrap"
                >
                  {selectedItem.draftText}
                </p>
                <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-4 text-[11px] text-slate-600 tabular-nums">
                  <span>تنوع المفردات: {selectedItem.localMetrics?.lexicalDiversityPercent ?? 0}%</span>
                  <span>أدوات الربط: {selectedItem.localMetrics?.connectorsCount ?? 0}</span>
                  <span>علامات الترقيم: {selectedItem.localMetrics?.punctuationMarksCount ?? 0}</span>
                  <span>
                    تنبيهات إملائية: {selectedItem.localMetrics?.orthographicFlags?.length ?? 0}
                  </span>
                </div>
              </div>

              {/* Editable 5-Criterion Rubric Sliders */}
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-900">
                  درجات المعايير الخمسة (قابلة للتعديل قبل الاعتماد النهائي)
                </p>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {WRITING_RUBRIC_CRITERIA.map((meta) => {
                    const aiComment = selectedItem.aiRubric?.criteria.find(
                      (c) => c.key === meta.key
                    )?.commentAr;
                    const aiScore = selectedItem.aiRubric?.criteria.find(
                      (c) => c.key === meta.key
                    )?.score;

                    return (
                      <div key={meta.key} className="p-3.5 bg-white space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-slate-900">{meta.titleAr}</p>
                            {aiComment && (
                              <p className="text-[11px] text-slate-500 mt-0.5">{aiComment}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            {typeof aiScore === 'number' && (
                              <span className="text-[11px] text-slate-400">
                                أولي: {aiScore}/20
                              </span>
                            )}
                            <input
                              type="number"
                              min={0}
                              max={20}
                              aria-label={`درجة معيار ${meta.titleAr}`}
                              value={scores[meta.key]}
                              onChange={(e) => updateCriterion(meta.key, Number(e.target.value))}
                              className="w-16 px-2 py-1 text-center font-mono text-xs font-bold text-[#0F5C5C] border border-slate-300 rounded-md"
                            />
                            <span className="text-xs text-slate-500">/ 20</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={20}
                          value={scores[meta.key]}
                          onChange={(e) => updateCriterion(meta.key, Number(e.target.value))}
                          className="w-full accent-[#0F5C5C] cursor-pointer"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Teacher Pedagogical Feedback */}
              <div className="space-y-1.5">
                <label
                  htmlFor="teacher-writing-feedback"
                  className="block text-xs font-bold text-slate-900"
                >
                  ملاحظة المعلم التربوية للطالب
                </label>
                <textarea
                  id="teacher-writing-feedback"
                  dir="rtl"
                  rows={3}
                  value={teacherFeedback}
                  onChange={(e) => setTeacherFeedback(e.target.value)}
                  placeholder="أضف تشجيعًا وتوجيهًا عمليًا محددًا للطالب..."
                  className="w-full p-3 text-sm leading-7 bg-white border border-slate-300 rounded-xl focus:border-[#0F5C5C] outline-none"
                />
              </div>

              {/* Approval Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving || teacherFeedback.trim().length < 3}
                  onClick={() => void handleSaveReview('needs_revision')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#B45309] bg-white border border-amber-300 hover:bg-amber-50 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة للطالب للتحسين</span>
                </button>
                <button
                  type="button"
                  disabled={saving || teacherFeedback.trim().length < 3}
                  onClick={() => void handleSaveReview('approved')}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {saving ? 'جاري الاعتماد...' : `اعتماد الدرجة النهائية (${liveFinal.totalScore}/100)`}
                  </span>
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
