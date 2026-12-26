import { useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  apiClient,
  type MasterySuiteOverviewDto,
  type SpacedReviewItemClientDto,
  type SpacedReviewQuizDto,
} from '../../lib/apiClient.ts';

interface SpacedRepetitionPanelProps {
  organizationId?: number | null;
  spacedRepetition: MasterySuiteOverviewDto['spacedRepetition'];
  onRefreshOverview: () => void;
}

const STAGE_STEPS = [
  { stage: 1, days: 3, label: 'بعد ٣ أيام' },
  { stage: 2, days: 10, label: 'بعد ١٠ أيام' },
  { stage: 3, days: 30, label: 'بعد ٣٠ يومًا' },
  { stage: 4, days: 60, label: 'بعد ٦٠ يومًا (ثبات طويل)' },
];

export function SpacedRepetitionPanel({
  organizationId,
  spacedRepetition,
  onRefreshOverview,
}: SpacedRepetitionPanelProps) {
  const [activeQuiz, setActiveQuiz] = useState<SpacedReviewQuizDto | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, Record<string, unknown>>>({});
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    skillTitle: string;
    passed: boolean;
    scorePct: number;
    correctCount: number;
    totalCount: number;
    nextIntervalDays: number;
    messageAr: string;
  } | null>(null);

  const handleStartQuickReview = async (review: SpacedReviewItemClientDto) => {
    setLoadingId(review.id);
    setError(null);
    setLastResult(null);
    try {
      const quiz = await apiClient.startSpacedReviewQuiz(review.id, organizationId);
      setActiveQuiz(quiz);
      setQuizAnswers({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر بدء المراجعة السريعة.');
    } finally {
      setLoadingId(null);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    setSubmitting(true);
    setError(null);
    try {
      const answers = activeQuiz.questions
        .filter((q) => quizAnswers[q.id] !== undefined)
        .map((q) => ({ questionId: q.id, submittedAnswer: quizAnswers[q.id] }));

      if (answers.length === 0) {
        setError('يرجى الإجابة عن سؤال واحد على الأقل قبل التسليم.');
        setSubmitting(false);
        return;
      }

      const { result } = await apiClient.submitSpacedReviewQuiz(activeQuiz.reviewId, {
        organizationId,
        answers,
      });

      setLastResult({
        skillTitle: activeQuiz.skillTitle,
        passed: result.passed,
        scorePct: result.scorePct,
        correctCount: result.correctCount,
        totalCount: result.totalCount,
        nextIntervalDays: result.nextIntervalDays,
        messageAr: result.messageAr,
      });
      setActiveQuiz(null);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إرسال إجابات المراجعة.');
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================
  // ACTIVE 3-QUESTION QUICK RETENTION CHECK
  // ============================================================
  if (activeQuiz) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-[#0F5C5C]">
              مراجعة التكرار المتباعد السريعة · المرحلة {activeQuiz.intervalStage} (فاصل{' '}
              {activeQuiz.intervalDays} أيام)
            </p>
            <h3 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              تثبيت القاعدة: {activeQuiz.skillTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setActiveQuiz(null)}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            العودة إلى الجدول
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
            {error}
          </div>
        )}

        <div className="space-y-6">
          {activeQuiz.questions.map((q, idx) => {
            const ans = quizAnswers[q.id];
            const selectedKey = typeof ans?.selectedOptionKey === 'string' ? ans.selectedOptionKey : null;
            const selectedBool = typeof ans?.value === 'boolean' ? ans.value : null;
            const textVal = typeof ans?.text === 'string' ? ans.text : '';

            return (
              <div
                key={q.id}
                className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3"
              >
                <p className="text-sm font-semibold text-slate-900 leading-relaxed">
                  {idx + 1}. {q.questionText}
                </p>

                {q.options && q.options.length > 0 ? (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt) => (
                      <button
                        key={opt.optionKey}
                        type="button"
                        onClick={() =>
                          setQuizAnswers((prev) => ({
                            ...prev,
                            [q.id]: { selectedOptionKey: opt.optionKey },
                          }))
                        }
                        className={`text-right p-3 rounded-lg border text-sm transition-colors cursor-pointer ${
                          selectedKey === opt.optionKey
                            ? 'bg-white border-[#0F5C5C] text-[#0F5C5C] font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span className="font-mono text-xs ml-2">{opt.optionKey}.</span>
                        {opt.optionText}
                      </button>
                    ))}
                  </div>
                ) : q.questionType === 'true_false' ? (
                  <div className="flex gap-3">
                    {[
                      { val: true, label: 'صواب' },
                      { val: false, label: 'خطأ' },
                    ].map((opt) => (
                      <button
                        key={String(opt.val)}
                        type="button"
                        onClick={() =>
                          setQuizAnswers((prev) => ({
                            ...prev,
                            [q.id]: { value: opt.val },
                          }))
                        }
                        className={`px-5 py-2.5 rounded-lg border text-sm font-semibold cursor-pointer ${
                          selectedBool === opt.val
                            ? 'bg-white border-[#0F5C5C] text-[#0F5C5C]'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={textVal}
                    onChange={(e) =>
                      setQuizAnswers((prev) => ({
                        ...prev,
                        [q.id]: { text: e.target.value },
                      }))
                    }
                    placeholder="اكتب إجابتك هنا..."
                    className="w-full max-w-md px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-200">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitQuiz()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'جاري التقييم وتحديث الجدول...' : 'اعتماد نتيجة المراجعة'}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Retention Cadence Explanation */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs font-medium text-[#0F5C5C]">
              منع النسيان وترسيخ القواعد اللغوية · جدولة تلقائية بعد كل مهارة متقنة
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900">
              التكرار المتباعد الذكي (٣ ← ١٠ ← ٣٠ ← ٦٠ يومًا)
            </h2>
            <p className="text-sm text-slate-600">
              بمجرد إتقانك أي مهارة أو وحدة بتحقق مستقل، يجدول النظام تلقائيًا مراجعات خاطفة بعد ٣
              ثم ١٠ ثم ٣٠ ثم ٦٠ يومًا لضمان ثبات القاعدة في الذاكرة طويلة المدى.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
            <div>
              <div className="text-xs text-slate-500">مستحقة الآن</div>
              <div className="font-display text-xl font-bold text-[#B45309] tabular-nums">
                {spacedRepetition.dueNowCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">مجدولة قادمة</div>
              <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums">
                {spacedRepetition.scheduledCount + spacedRepetition.dueSoonCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ذاكرة طويلة</div>
              <div className="font-display text-xl font-bold text-[#15803D] tabular-nums">
                {spacedRepetition.masteredLongTermCount}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Stage Retention Cadence Visual Ladder */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
          {STAGE_STEPS.map((st) => (
            <div key={st.stage} className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
              <div className="text-xs font-medium text-[#0F5C5C] tabular-nums">
                المرحلة {st.stage}
              </div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{st.label}</div>
            </div>
          ))}
        </div>
      </section>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          {error}
        </div>
      )}

      {lastResult && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-start gap-3 ${
            lastResult.passed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              {lastResult.skillTitle} — النتيجة {lastResult.scorePct}% ({lastResult.correctCount}/
              {lastResult.totalCount})
            </p>
            <p className="mt-0.5">{lastResult.messageAr}</p>
          </div>
        </div>
      )}

      {/* Scheduled Reviews List */}
      {spacedRepetition.reviews.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <CalendarClock className="w-8 h-8 text-[#0F5C5C] mx-auto" />
          <h3 className="font-display text-base font-bold text-slate-900">
            جدول المراجعة المتباعدة بانتظار أول مهارة متقنة
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            فور اجتيازك اختبار التحقق المستقل لأي مهارة (مثل مهارات وحدة الفاعل ف-1 إلى ف-8)،
            ستظهر هنا تلقائيًا بخطة مراجعة ذكية بعد ٣ و١٠ و٣٠ و٦٠ يومًا.
          </p>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {spacedRepetition.reviews.map((rev) => {
            const isDue = rev.dueState === 'due_now';
            const isLongTerm = rev.dueState === 'mastered_long_term';
            return (
              <div
                key={rev.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                    {isLongTerm ? (
                      <span className="inline-flex items-center gap-1 text-[#15803D]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        مثبّتة في الذاكرة طويلة المدى
                      </span>
                    ) : isDue ? (
                      <span className="inline-flex items-center gap-1 text-[#B45309]">
                        <Clock className="w-3.5 h-3.5" />
                        مستحقة للمراجعة الآن
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#0F5C5C]">
                        <RefreshCw className="w-3.5 h-3.5" />
                        المرحلة {rev.intervalStage} · بعد {rev.daysRemaining} يومًا
                      </span>
                    )}
                    {rev.microSkillTag && <span className="text-slate-500">· {rev.microSkillTag}</span>}
                    {rev.unitTitle && <span className="text-slate-500">· {rev.unitTitle}</span>}
                  </div>

                  <h3 className="font-display text-base font-bold text-slate-900">
                    {rev.skillTitle}
                  </h3>

                  <p className="text-xs text-slate-500 tabular-nums">
                    مؤشر الثبات: {rev.retentionScore}% · الفاصل الحالي: {rev.intervalDays} يومًا ·
                    موعد المراجعة: {new Date(rev.dueAt).toLocaleDateString('ar-SA')}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loadingId === rev.id}
                  onClick={() => void handleStartQuickReview(rev)}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg shrink-0 cursor-pointer transition-colors ${
                    isDue
                      ? 'bg-[#0F5C5C] hover:bg-[#0B4747] text-white'
                      : 'bg-white border border-slate-300 hover:border-[#0F5C5C] text-slate-800'
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {loadingId === rev.id
                      ? 'جاري التجهيز...'
                      : isDue
                      ? 'ابدأ المراجعة السريعة الآن'
                      : 'مراجعة مبكّرة (٣ أسئلة)'}
                  </span>
                </button>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
