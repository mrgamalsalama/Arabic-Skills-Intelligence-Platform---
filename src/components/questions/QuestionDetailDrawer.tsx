import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Edit3,
  FlaskConical,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type { GradeEvaluationResult, QuestionRubric } from '../../shared/grading.ts';
import {
  ERROR_TYPE_LABELS,
  GRADE_BAND_LABELS,
  QUESTION_PUBLISH_LABELS,
  QUESTION_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  type ErrorType,
  type GradeBand,
  type QuestionPublishStatus,
  type QuestionReviewStatus,
  type QuestionType,
} from '../../shared/questions.ts';
import type { QuestionDto } from '../../shared/types.ts';

interface QuestionDetailDrawerProps {
  question: QuestionDto;
  canEdit: boolean;
  canReview: boolean;
  onClose: () => void;
  onEdit: (question: QuestionDto) => void;
  onUpdated: (question: QuestionDto) => void;
}

export function QuestionDetailDrawer({
  question,
  canEdit,
  canReview,
  onClose,
  onEdit,
  onUpdated,
}: QuestionDetailDrawerProps) {
  const qType = question.questionType as QuestionType;
  const [busy, setBusy] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Interactive Live Server Grading Tester state
  const [selectedOptionKey, setSelectedOptionKey] = useState('');
  const [textAnswer, setTextAnswer] = useState('');
  const [orderedKeys, setOrderedKeys] = useState<string[]>([]);
  const [matchingAnswer, setMatchingAnswer] = useState<Record<string, string>>({});
  const [classAnswer, setClassAnswer] = useState<Record<string, string>>({});
  const [gradingBusy, setGradingBusy] = useState(false);
  const [gradeResult, setGradeResult] = useState<GradeEvaluationResult | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedOptionKey('');
    setTextAnswer('');
    setOrderedKeys(question.options.map((o) => o.optionKey));
    setMatchingAnswer({});
    setClassAnswer({});
    setGradeResult(null);
    setGradeError(null);
    setStatusFeedback(null);
  }, [question.id, question.options]);

  const handleReviewAction = async (payload: {
    reviewStatus?: QuestionReviewStatus;
    publishStatus?: QuestionPublishStatus;
  }) => {
    setBusy(true);
    setStatusFeedback(null);
    try {
      const res = await apiClient.reviewQuestion(question.id, payload);
      onUpdated(res.question);
      setStatusFeedback({
        type: 'success',
        text: `تم تحديث حالة السؤال: ${
          REVIEW_STATUS_LABELS[res.question.reviewStatus as QuestionReviewStatus] ??
          res.question.reviewStatus
        } · ${
          QUESTION_PUBLISH_LABELS[res.question.publishStatus as QuestionPublishStatus] ??
          res.question.publishStatus
        }`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث حالة السؤال.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setGradingBusy(true);
    setGradeError(null);
    try {
      let submittedAnswer: Record<string, unknown> = {};
      if (qType === 'mcq' || qType === 'true_false' || qType === 'error_spotting') {
        submittedAnswer = { selectedOptionKey };
      } else if (
        qType === 'fill_blank' ||
        qType === 'short_answer' ||
        qType === 'text_analysis' ||
        qType === 'free_writing'
      ) {
        submittedAnswer = { text: textAnswer };
      } else if (qType === 'ordering') {
        submittedAnswer = { orderedKeys };
      } else if (qType === 'matching') {
        submittedAnswer = { pairs: matchingAnswer };
      } else if (qType === 'classification') {
        submittedAnswer = { classifications: classAnswer };
      }

      const res = await apiClient.testGradeQuestion(question.id, submittedAnswer);
      setGradeResult(res.evaluation);
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : 'تعذّر اختبار التصحيح.');
    } finally {
      setGradingBusy(false);
    }
  };

  const moveOrderItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= orderedKeys.length) return;
    setOrderedKeys((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const reviewTone =
    question.reviewStatus === 'approved'
      ? 'text-emerald-700'
      : question.reviewStatus === 'pending_review'
      ? 'text-[#0369A1]'
      : 'text-amber-700';

  const rubric = question.rubricJson as QuestionRubric | null;
  const matchingLeft = Array.isArray(question.answerKeyJson?.leftItems)
    ? (question.answerKeyJson.leftItems as Array<{ key: string; text: string }>)
    : [];
  const matchingRight = Array.isArray(question.answerKeyJson?.rightItems)
    ? (question.answerKeyJson.rightItems as Array<{ key: string; text: string }>)
    : [];
  const matchingCorrect =
    question.answerKeyJson?.correctPairs &&
    typeof question.answerKeyJson.correctPairs === 'object'
      ? (question.answerKeyJson.correctPairs as Record<string, string>)
      : {};

  const classCategories = Array.isArray(question.answerKeyJson?.categories)
    ? (question.answerKeyJson.categories as Array<{ key: string; label: string }>)
    : [];
  const classItems = Array.isArray(question.answerKeyJson?.items)
    ? (question.answerKeyJson.items as Array<{ key: string; text: string }>)
    : [];
  const classCorrect =
    question.answerKeyJson?.correctCategories &&
    typeof question.answerKeyJson.correctCategories === 'object'
      ? (question.answerKeyJson.correctCategories as Record<string, string>)
      : {};

  const optionMap = new Map(question.options.map((o) => [o.optionKey, o.optionText]));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-drawer-title"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-2xl bg-white h-full border-r border-slate-200 shadow-2xl flex flex-col">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
              <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                #{question.id} · {question.skillCode}
              </span>
              <span aria-hidden="true">·</span>
              <span>{QUESTION_TYPE_LABELS[qType]?.labelAr ?? question.questionType}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${reviewTone}`}>
                {REVIEW_STATUS_LABELS[question.reviewStatus as QuestionReviewStatus] ??
                  question.reviewStatus}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">v{question.version}</span>
            </div>
            <h2
              id="question-drawer-title"
              className="font-display text-lg font-bold text-slate-900 leading-snug"
            >
              {question.skillTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(question)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>تعديل</span>
              </button>
            )}
            <button
              type="button"
              aria-label="إغلاق تفاصيل السؤال"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {statusFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-xs ${
                statusFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {statusFeedback.text}
            </div>
          )}

          {/* AI Generated Safeguard Banner */}
          {question.aiGenerated && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
              <Sparkles className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">سؤال مولَّد بمساعدة الذكاء الاصطناعي</div>
                <p className="mt-0.5 text-amber-900/90 leading-relaxed">
                  يمنع النظام نشر أي سؤال مولَّد بالذكاء الاصطناعي تلقائيًا؛ يلزم مراجعته واعتماده
                  بشريًا من مشرف أكاديمي أو مدير المنصة أولًا.
                </p>
              </div>
            </div>
          )}

          {/* Human Review & Publish Gate Bar */}
          {canReview && (
            <section className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0F5C5C]" />
                  <span className="text-xs font-semibold text-slate-900">
                    بوابة المراجعة التربوية والنشر
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">
                  الحالة:{' '}
                  <strong className="text-slate-900">
                    {QUESTION_PUBLISH_LABELS[question.publishStatus as QuestionPublishStatus] ??
                      question.publishStatus}
                  </strong>
                  {question.reviewedByName ? ` · المراجع: ${question.reviewedByName}` : ''}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleReviewAction({
                      reviewStatus: 'approved',
                      publishStatus: 'published',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  اعتماد بشري ونشر في البنك
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleReviewAction({
                      reviewStatus: 'approved',
                      publishStatus: 'draft',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  اعتماد كمسودة
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleReviewAction({
                      reviewStatus: 'needs_revision',
                      publishStatus: 'draft',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-white border border-amber-300 hover:bg-amber-50 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  إرجاع للتعديل
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleReviewAction({
                      reviewStatus: 'rejected',
                      publishStatus: 'archived',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  رفض وأرشفة
                </button>
              </div>
            </section>
          )}

          {/* Question Stem & Metadata */}
          <section className="space-y-4">
            <div className="p-4 rounded-xl bg-white border border-slate-200">
              <div className="text-[11px] font-medium text-slate-400 mb-1.5">نص السؤال</div>
              <p className="text-base font-medium text-slate-900 leading-relaxed whitespace-pre-wrap">
                {question.questionText}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">المجال</div>
                <div className="font-semibold text-slate-900">{question.subjectNameAr}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">الصعوبة</div>
                <div className="font-semibold text-slate-900 tabular-nums">
                  المستوى {question.difficultyLevel} / ٥
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">الفئة الصفية</div>
                <div className="font-semibold text-slate-900">
                  {GRADE_BAND_LABELS[question.gradeBand as GradeBand] ?? question.gradeBand}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>الزمن المتوقع</span>
                </div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {question.expectedTimeSec} ثانية
                </div>
              </div>
            </div>
          </section>

          {/* Approved Answer Key & Distractor Diagnostics */}
          <section className="pt-5 border-t border-slate-200 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
              <span>مفتاح الإجابة المعتمد وتشخيص المشتِّتات</span>
            </h3>

            {(qType === 'mcq' || qType === 'true_false' || qType === 'error_spotting') && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {question.options.map((opt) => (
                  <div
                    key={opt.id}
                    className={`p-3 text-xs flex items-start justify-between gap-3 ${
                      opt.isCorrect ? 'bg-emerald-50/60' : 'bg-white'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[#0F5C5C]">
                          {opt.optionKey}
                        </span>
                        <span className="font-medium text-slate-900">{opt.optionText}</span>
                        {opt.isCorrect && (
                          <span className="text-[11px] font-semibold text-emerald-700">
                            · الإجابة الصحيحة
                          </span>
                        )}
                      </div>
                      {opt.feedbackText && (
                        <p className="text-slate-600 pr-6">{opt.feedbackText}</p>
                      )}
                    </div>
                    {!opt.isCorrect && opt.distractorErrorType && (
                      <span className="text-[11px] font-medium text-[#B45309] shrink-0">
                        {ERROR_TYPE_LABELS[opt.distractorErrorType as ErrorType] ??
                          opt.distractorErrorType}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {qType === 'fill_blank' && (
              <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs space-y-1.5">
                <div>
                  <span className="text-slate-500">الإجابات المقبولة: </span>
                  <strong className="text-emerald-800">
                    {Array.isArray(question.answerKeyJson?.acceptedAnswers)
                      ? question.answerKeyJson.acceptedAnswers.map(String).join(' ، ')
                      : '—'}
                  </strong>
                </div>
                <div className="text-slate-600">
                  نمط المطابقة الإملائية:{' '}
                  <strong>
                    {question.answerKeyJson?.strictOrthography
                      ? 'صارم (يميز بدقة بين الهمزات والتاء المربوطة والهاء)'
                      : 'مرن (يتسامح مع التشكيل البسيط وتوحيد الألف)'}
                  </strong>
                </div>
              </div>
            )}

            {qType === 'ordering' && (
              <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs space-y-1.5">
                <div className="text-slate-500 mb-1">الترتيب الصحيح المعتمد:</div>
                <ol className="list-decimal pr-5 space-y-1 text-slate-900 font-medium">
                  {(Array.isArray(question.answerKeyJson?.correctOrder)
                    ? question.answerKeyJson.correctOrder.map(String)
                    : []
                  ).map((k) => (
                    <li key={k}>{optionMap.get(k) ?? k}</li>
                  ))}
                </ol>
              </div>
            )}

            {qType === 'matching' && (
              <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs space-y-1.5">
                {matchingLeft.map((l) => {
                  const targetKey = matchingCorrect[l.key];
                  const rightItem = matchingRight.find((r) => r.key === targetKey);
                  return (
                    <div key={l.key} className="flex items-center gap-2 text-slate-800">
                      <span className="font-medium">{l.text}</span>
                      <span className="text-slate-400">←</span>
                      <span className="font-semibold text-emerald-800">
                        {rightItem?.text ?? targetKey}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {qType === 'classification' && (
              <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs space-y-1.5">
                {classItems.map((it) => {
                  const catKey = classCorrect[it.key];
                  const cat = classCategories.find((c) => c.key === catKey);
                  return (
                    <div key={it.key} className="flex items-center gap-2 text-slate-800">
                      <span className="font-medium">{it.text}</span>
                      <span className="text-slate-400">←</span>
                      <span className="font-semibold text-emerald-800">
                        {cat?.label ?? catKey}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {(qType === 'short_answer' || qType === 'text_analysis' || qType === 'free_writing') && (
              <div className="space-y-3 text-xs">
                {Boolean(question.answerKeyJson?.modelAnswer) && (
                  <div className="p-3.5 rounded-lg bg-emerald-50/60 border border-emerald-200 text-slate-800 leading-relaxed">
                    <div className="font-semibold text-emerald-900 mb-1">الإجابة النموذجية:</div>
                    {String(question.answerKeyJson.modelAnswer)}
                  </div>
                )}
                {rubric && rubric.criteria?.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2 bg-[#F7F9FA] border-b border-slate-200 flex items-center justify-between">
                      <span className="font-semibold text-slate-800">معايير التصحيح (Rubric)</span>
                      <span className="text-slate-500 tabular-nums">
                        الاجتياز: {rubric.passingScore}% ·{' '}
                        {rubric.requiresHumanReview ? 'يتطلب مراجعة بشرية' : 'تقييم معياري مباشر'}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {rubric.criteria.map((cr, idx) => (
                        <div key={idx} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                          <div>
                            <div className="font-medium text-slate-900">{cr.name}</div>
                            <div className="text-slate-500 mt-0.5">{cr.description}</div>
                          </div>
                          <span className="font-mono font-semibold text-[#0F5C5C] shrink-0 tabular-nums">
                            {cr.maxPoints} نقطة
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Explanation, Rationale, Hints & Common Wrong Reasons */}
          <section className="pt-5 border-t border-slate-200 space-y-4 text-xs">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-1.5">
                التفسير التوضيحي والقاعدة
              </h3>
              <p className="text-slate-700 leading-relaxed">{question.explanation}</p>
              {question.rationaleCorrect && (
                <p className="text-slate-500 mt-1.5 leading-relaxed">
                  <strong>القاعدة المرجعية:</strong> {question.rationaleCorrect}
                </p>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="font-semibold text-slate-900 mb-1.5 flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 text-[#0369A1]" />
                  <span>التلميحات المتدرجة ({question.hints.length})</span>
                </div>
                {question.hints.length === 0 ? (
                  <p className="text-slate-400">لا توجد تلميحات مسجلة.</p>
                ) : (
                  <ol className="list-decimal pr-4 space-y-1 text-slate-700">
                    {question.hints.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ol>
                )}
              </div>

              <div>
                <div className="font-semibold text-slate-900 mb-1.5 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>أسباب الخطأ الشائعة</span>
                </div>
                {question.commonWrongReasons.length === 0 ? (
                  <p className="text-slate-400">لا توجد أسباب مسجلة.</p>
                ) : (
                  <ul className="list-disc pr-4 space-y-1 text-slate-700">
                    {question.commonWrongReasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Interactive Live Server Grading Tester */}
          <section className="pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <FlaskConical className="w-4 h-4 text-[#0369A1]" />
                <span>تجربة محرّك التصحيح التلقائي وتشخيص الأخطاء</span>
              </h3>
              <span className="text-[11px] text-slate-500">يُنفّذ مباشرة على الخادم</span>
            </div>

            <form
              onSubmit={handleTestGrade}
              className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3 text-xs"
            >
              {(qType === 'mcq' || qType === 'true_false' || qType === 'error_spotting') && (
                <div className="space-y-1.5">
                  {question.options.map((opt) => (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        selectedOptionKey === opt.optionKey
                          ? 'bg-teal-50/70 border-[#0F5C5C] text-slate-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="test-grade-opt"
                        value={opt.optionKey}
                        checked={selectedOptionKey === opt.optionKey}
                        onChange={() => setSelectedOptionKey(opt.optionKey)}
                      />
                      <span className="font-mono font-semibold text-[#0F5C5C]">
                        {opt.optionKey}
                      </span>
                      <span>{opt.optionText}</span>
                    </label>
                  ))}
                </div>
              )}

              {qType === 'fill_blank' && (
                <input
                  type="text"
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  placeholder="اكتب إجابة تجريبية لاختبار المطابقة الإملائية..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              )}

              {qType === 'ordering' && (
                <div className="space-y-1.5">
                  {orderedKeys.map((key, idx) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 p-2 bg-white border border-slate-200 rounded-lg"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-400">{idx + 1}.</span>
                        <span className="text-slate-900">{optionMap.get(key) ?? key}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveOrderItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          aria-label="تحريك لأعلى"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveOrderItem(idx, 1)}
                          disabled={idx === orderedKeys.length - 1}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          aria-label="تحريك لأسفل"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {qType === 'matching' && (
                <div className="space-y-2">
                  {matchingLeft.map((left) => (
                    <div key={left.key} className="grid grid-cols-2 gap-2 items-center">
                      <span className="font-medium text-slate-900">{left.text}</span>
                      <select
                        value={matchingAnswer[left.key] ?? ''}
                        onChange={(e) =>
                          setMatchingAnswer((prev) => ({ ...prev, [left.key]: e.target.value }))
                        }
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">— اختر المقابل —</option>
                        {matchingRight.map((right) => (
                          <option key={right.key} value={right.key}>
                            {right.text}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {qType === 'classification' && (
                <div className="space-y-2">
                  {classItems.map((it) => (
                    <div key={it.key} className="grid grid-cols-2 gap-2 items-center">
                      <span className="font-medium text-slate-900">{it.text}</span>
                      <select
                        value={classAnswer[it.key] ?? ''}
                        onChange={(e) =>
                          setClassAnswer((prev) => ({ ...prev, [it.key]: e.target.value }))
                        }
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">— اختر الفئة —</option>
                        {classCategories.map((cat) => (
                          <option key={cat.key} value={cat.key}>
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {(qType === 'short_answer' ||
                qType === 'text_analysis' ||
                qType === 'free_writing') && (
                <textarea
                  rows={3}
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  placeholder="اكتب إجابة تجريبية لاختبار تقييم الـ Rubric..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              )}

              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={gradingBusy}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0369A1] hover:bg-sky-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {gradingBusy ? 'جاري التحقق...' : 'تشغيل اختبار التصحيح'}
                </button>
              </div>

              {gradeError && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  {gradeError}
                </div>
              )}

              {gradeResult && (
                <div
                  className={`p-3.5 rounded-lg border space-y-2 ${
                    gradeResult.isCorrect
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : gradeResult.requiresHumanReview
                      ? 'bg-sky-50 border-sky-200 text-sky-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>
                      {gradeResult.isCorrect
                        ? 'نتيجة التصحيح: إجابة صحيحة'
                        : gradeResult.requiresHumanReview
                        ? 'مُحوَّلة للمراجعة البشرية'
                        : 'نتيجة التصحيح: تحتاج مراجعة'}
                    </span>
                    <span className="font-mono tabular-nums">{gradeResult.scoreAwarded}%</span>
                  </div>
                  <p className="leading-relaxed">{gradeResult.feedbackAr}</p>
                  {gradeResult.detectedErrorType && (
                    <div className="text-[11px] font-medium">
                      التشخيص التلقائي للخطأ:{' '}
                      <span className="underline">
                        {ERROR_TYPE_LABELS[gradeResult.detectedErrorType] ??
                          gradeResult.detectedErrorType}
                      </span>
                    </div>
                  )}
                  {gradeResult.rubricBreakdown && gradeResult.rubricBreakdown.length > 0 && (
                    <div className="pt-2 border-t border-current/15 space-y-1">
                      {gradeResult.rubricBreakdown.map((item, i) => (
                        <div key={i} className="flex items-center justify-between text-[11px]">
                          <span>{item.criterionName}</span>
                          <span className="font-mono tabular-nums">
                            {item.pointsAwarded} / {item.maxPoints}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          </section>
        </div>
      </aside>
    </div>
  );
}
