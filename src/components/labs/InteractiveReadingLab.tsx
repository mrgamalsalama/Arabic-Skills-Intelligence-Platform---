import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Highlighter,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  apiClient,
  type ReadingAttemptResultClientDto,
  type ReadingPassageClientDto,
} from '../../lib/apiClient.ts';
import {
  applyTashkeelMode,
  tokenizeSentenceForGlossary,
  type ReadingGlossaryEntry,
  type TashkeelDisplayMode,
} from '../../shared/arabicReading.ts';

interface InteractiveReadingLabProps {
  organizationId: number | null;
  onLaunchSkillPractice?: (skillId: number, sessionType: 'practice' | 'remediation') => void;
}

const TASHKEEL_MODES: Array<{
  mode: TashkeelDisplayMode;
  labelAr: string;
  helperAr: string;
}> = [
  { mode: 'full', labelAr: 'تشكيل كامل', helperAr: 'للقراءة التأسيسية والضبط الكامل' },
  { mode: 'partial', labelAr: 'تشكيل جزئي', helperAr: 'إعراب أواخر الكلمات والشدّة فقط' },
  { mode: 'none', labelAr: 'بدون تشكيل', helperAr: 'للطلاقة القرائية المتقدمة' },
];

export function InteractiveReadingLab({
  organizationId,
  onLaunchSkillPractice,
}: InteractiveReadingLabProps) {
  const [passages, setPassages] = useState<ReadingPassageClientDto[]>([]);
  const [selectedPassageId, setSelectedPassageId] = useState<number | null>(null);
  const [tashkeelMode, setTashkeelMode] = useState<TashkeelDisplayMode>('full');
  const [largeText, setLargeText] = useState(false);

  const [selectedGlossaryEntry, setSelectedGlossaryEntry] = useState<ReadingGlossaryEntry | null>(
    null
  );
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});
  const [evidenceAnswers, setEvidenceAnswers] = useState<Record<string, string[]>>({});
  const [activeEvidenceQuestionId, setActiveEvidenceQuestionId] = useState<string | null>(null);

  const [result, setResult] = useState<ReadingAttemptResultClientDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reading timer (seconds spent on current passage)
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const timerRef = useRef<number | null>(null);

  const loadPassages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listReadingPassages(organizationId);
      setPassages(res.passages);
      setSelectedPassageId((prev) =>
        prev && res.passages.some((p) => p.id === prev) ? prev : res.passages[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل نصوص قارئ الفهم القرائي.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadPassages();
  }, [loadPassages]);

  const activePassage = useMemo(
    () => passages.find((p) => p.id === selectedPassageId) ?? passages[0] ?? null,
    [passages, selectedPassageId]
  );

  // Reset attempt state & restart timer when changing passage
  useEffect(() => {
    if (!activePassage) return;
    setMcqAnswers({});
    setEvidenceAnswers({});
    setSelectedGlossaryEntry(null);
    setResult(null);
    setElapsedSeconds(0);

    const firstEvidenceQ = activePassage.questions.find((q) => q.kind === 'evidence_highlight');
    setActiveEvidenceQuestionId(firstEvidenceQ?.id ?? null);

    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [activePassage?.id]);

  // Stop timer once submitted
  useEffect(() => {
    if (result && timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [result]);

  const toggleSentenceEvidence = (sentenceId: string) => {
    if (result || !activeEvidenceQuestionId) return;
    setEvidenceAnswers((prev) => {
      const current = prev[activeEvidenceQuestionId] ?? [];
      const exists = current.includes(sentenceId);
      const next = exists
        ? current.filter((id) => id !== sentenceId)
        : [...current, sentenceId];
      return {
        ...prev,
        [activeEvidenceQuestionId]: next,
      };
    });
  };

  const handleSubmit = async () => {
    if (!activePassage) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.submitReadingAttempt(activePassage.id, {
        organizationId,
        tashkeelMode,
        readingSeconds: Math.max(10, elapsedSeconds),
        submittedMcqAnswers: mcqAnswers,
        submittedEvidenceByQuestion: evidenceAnswers,
      });
      setResult(res);
      const refreshed = await apiClient.listReadingPassages(organizationId);
      setPassages(refreshed.passages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تصحيح إجابات الفهم القرائي.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setMcqAnswers({});
    setEvidenceAnswers({});
    setResult(null);
    setElapsedSeconds(0);
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
  };

  // Compute expected evidence sentences after submission so the reader highlights them clearly
  const expectedEvidenceIdsAfterSubmit = useMemo(() => {
    if (!result) return new Set<string>();
    const ids = new Set<string>();
    for (const qr of result.evaluation.questionResults) {
      if (qr.kind === 'evidence_highlight' && Array.isArray(qr.expectedAnswer)) {
        for (const sid of qr.expectedAnswer) ids.add(sid);
      }
    }
    return ids;
  }, [result]);

  if (loading) {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="lg:col-span-5 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  const allQuestionsAnswered = activePassage
    ? activePassage.questions.every((q) =>
        q.kind === 'evidence_highlight'
          ? (evidenceAnswers[q.id]?.length ?? 0) > 0
          : Boolean(mcqAnswers[q.id])
      )
    : false;

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-5">
      {/* Passage Selector Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C]">
            قارئ الفهم القرائي التفاعلي · التشكيل التدريجي · المعجم السياقي · تظليل الدليل النصي
          </p>
          <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
            اختر نصًا قرائيًا وتدرّج في إزالة التشكيل بثقة
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {passages.map((p) => {
            const selected = activePassage?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPassageId(p.id)}
                className={`p-3 rounded-xl border text-right transition-colors cursor-pointer space-y-1 ${
                  selected
                    ? 'bg-teal-50/60 border-[#0F5C5C]'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {p.categoryAr} · صفوف {p.gradeBand}
                </p>
                <p className="text-xs font-bold text-slate-900 line-clamp-2">
                  {applyTashkeelMode(p.title, tashkeelMode)}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {p.wordCount} كلمة
                  {p.bestAccuracy !== null ? ` · أفضل دقة ${p.bestAccuracy}%` : ''}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs"
        >
          {error}
        </div>
      )}

      {/* Two-Zone Studio: ~62% Interactive Vocalized Reader + ~38% Glossary & Comprehension Questions */}
      {activePassage && (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* MAIN ZONE: Progressive Tashkeel Reader (7 cols) */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            {/* Reader Toolbar: Progressive Tashkeel Control + Font Size + Timer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div
                role="group"
                aria-label="مستوى التشكيل التدريجي"
                className="inline-flex items-center gap-1 p-1 bg-[#F7F9FA] border border-slate-200 rounded-lg"
              >
                {TASHKEEL_MODES.map((m) => (
                  <button
                    key={m.mode}
                    type="button"
                    onClick={() => setTashkeelMode(m.mode)}
                    title={m.helperAr}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      tashkeelMode === m.mode
                        ? 'bg-[#0F5C5C] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.labelAr}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                <button
                  type="button"
                  onClick={() => setLargeText((v) => !v)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {largeText ? 'حجم الخط: كبير' : 'حجم الخط: قياسي'}
                </button>
                <span className="inline-flex items-center gap-1 font-mono text-slate-700">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>{formatDuration(elapsedSeconds)}</span>
                </span>
              </div>
            </div>

            {/* Title & Active Highlight Mode Banner */}
            <div className="space-y-2">
              <h3 className="font-display text-xl font-bold text-slate-900">
                {applyTashkeelMode(activePassage.title, tashkeelMode)}
              </h3>
              <p className="text-xs text-slate-500">
                انقر على أي مفردة مسطّرة بخط متقطّع لعرض معناها السياقي وجذرها.
                {activeEvidenceQuestionId && !result
                  ? ' كما يمكنك النقر على زر التظليل بجوار أي جملة لتحديدها كدليل نصي.'
                  : ''}
              </p>
            </div>

            {/* Sentences Canvas */}
            <div className="space-y-3">
              {activePassage.sentences.map((sentence, idx) => {
                const renderedText = applyTashkeelMode(sentence.vocalizedText, tashkeelMode);
                const tokens = tokenizeSentenceForGlossary(renderedText, activePassage.glossary);
                const isSelectedEvidence = activeEvidenceQuestionId
                  ? (evidenceAnswers[activeEvidenceQuestionId] ?? []).includes(sentence.id)
                  : false;
                const isExpectedEvidence = expectedEvidenceIdsAfterSubmit.has(sentence.id);

                let boxClass = 'bg-[#F7F9FA]/60 border-slate-200';
                if (result && isExpectedEvidence) {
                  boxClass = 'bg-emerald-50/80 border-emerald-400';
                } else if (isSelectedEvidence) {
                  boxClass = 'bg-amber-50/90 border-amber-400';
                }

                return (
                  <div
                    key={sentence.id}
                    className={`p-3.5 rounded-xl border transition-colors ${boxClass}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p
                        dir="rtl"
                        className={`text-slate-900 flex-1 ${
                          largeText ? 'text-xl leading-[2.3]' : 'text-base sm:text-lg leading-[2.15]'
                        }`}
                      >
                        <span className="font-mono text-xs text-slate-400 ml-2 select-none">
                          [{idx + 1}]
                        </span>
                        {tokens.map((tok, tIdx) =>
                          tok.glossaryEntry ? (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={() => setSelectedGlossaryEntry(tok.glossaryEntry)}
                              className="inline underline decoration-dotted decoration-[#0F5C5C] underline-offset-4 text-[#0F5C5C] hover:bg-teal-50 rounded px-0.5 cursor-pointer"
                            >
                              {tok.text}
                            </button>
                          ) : (
                            <span key={tIdx}>{tok.text}</span>
                          )
                        )}
                      </p>

                      {activeEvidenceQuestionId && !result && (
                        <button
                          type="button"
                          onClick={() => toggleSentenceEvidence(sentence.id)}
                          aria-pressed={isSelectedEvidence}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            isSelectedEvidence
                              ? 'bg-[#B45309] border-[#B45309] text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:border-[#B45309] hover:text-[#B45309]'
                          }`}
                        >
                          <Highlighter className="w-3.5 h-3.5" />
                          <span>{isSelectedEvidence ? 'دليل مظلّل' : 'ظلّل كدليل'}</span>
                        </button>
                      )}

                      {result && isExpectedEvidence && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857] shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>الدليل الصحيح</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SIDE DECK: Contextual Glossary + Comprehension & Evidence Questions (5 cols) */}
          <aside className="lg:col-span-5 space-y-4">
            {/* Contextual Glossary Card */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F5C5C] flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4" />
                  <span>المعجم السياقي الفوري</span>
                </p>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {activePassage.glossary.length} مفردة مشروحة
                </span>
              </div>

              {selectedGlossaryEntry ? (
                <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-base font-bold text-slate-900">
                      {selectedGlossaryEntry.term}
                    </p>
                    {selectedGlossaryEntry.rootAr && (
                      <span className="text-xs font-mono text-[#0F5C5C]">
                        الجذر: ({selectedGlossaryEntry.rootAr})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 leading-6">
                    {selectedGlossaryEntry.meaningAr}
                  </p>
                  {selectedGlossaryEntry.exampleAr && (
                    <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                      مثال: {selectedGlossaryEntry.exampleAr}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-6">
                  اضغط على أي كلمة مسطّرة باللون التركوازي داخل النص لعرض معناها وجذرها اللغوي فورًا.
                </p>
              )}
            </section>

            {/* Comprehension & Evidence Questions */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  أسئلة الفهم القرائي وتظليل الدليل
                </h3>
                {result && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C5C] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                )}
              </div>

              {/* Post-Submit Summary */}
              {result && (
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 tabular-nums">
                    <div>
                      <p className="text-xs text-slate-500">نتيجة الفهم القرائي</p>
                      <p className="font-mono text-2xl font-bold text-[#0F5C5C]">
                        {result.evaluation.accuracyPercent}%
                      </p>
                    </div>
                    <div className="text-left">
                      <p className="text-xs text-slate-500">سرعة القراءة</p>
                      <p className="font-mono text-base font-bold text-slate-900">
                        {result.evaluation.readingWpm} كلمة/دقيقة
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 tabular-nums">
                    أجبت بشكل صحيح عن {result.evaluation.correctCount} من{' '}
                    {result.evaluation.totalQuestions} أسئلة (بوضع التشكيل:{' '}
                    {TASHKEEL_MODES.find((m) => m.mode === result.tashkeelMode)?.labelAr}).
                  </p>
                  {result.recommendedSkillId && onLaunchSkillPractice && (
                    <button
                      type="button"
                      onClick={() =>
                        onLaunchSkillPractice(
                          result.recommendedSkillId!,
                          result.evaluation.accuracyPercent >= 75 ? 'practice' : 'remediation'
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C] hover:underline cursor-pointer"
                    >
                      <span>تدرّب على مهارة: {result.recommendedSkillTitle}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Questions List */}
              <div className="space-y-4">
                {activePassage.questions.map((q, qIdx) => {
                  const qResult = result?.evaluation.questionResults.find(
                    (r) => r.questionId === q.id
                  );
                  const kindLabel =
                    q.kind === 'evidence_highlight'
                      ? 'ظلّل الدليل داخل النص'
                      : q.kind === 'inferential'
                      ? 'فهم استنتاجي'
                      : 'فهم مباشر';

                  const selectedEvidence = evidenceAnswers[q.id] ?? [];

                  return (
                    <div
                      key={q.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-[#F7F9FA]/40 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[#0F5C5C]">
                          سؤال {qIdx + 1} · {kindLabel}
                        </span>
                        {qResult && (
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              qResult.isCorrect ? 'text-[#047857]' : 'text-[#BE123C]'
                            }`}
                          >
                            {qResult.isCorrect ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>إجابة صحيحة</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5" />
                                <span>تحتاج مراجعة</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-6">
                        {q.prompt}
                      </p>

                      {q.kind === 'evidence_highlight' ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-slate-600 tabular-nums">
                              {selectedEvidence.length > 0
                                ? `الجمل المظلّلة: ${selectedEvidence.join('، ')}`
                                : 'لم تُظلّل أي جملة بعد.'}
                            </span>
                            {!result && (
                              <button
                                type="button"
                                onClick={() => setActiveEvidenceQuestionId(q.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                                  activeEvidenceQuestionId === q.id
                                    ? 'bg-[#B45309] text-white'
                                    : 'bg-white border border-slate-300 text-slate-700'
                                }`}
                              >
                                <Highlighter className="w-3 h-3" />
                                <span>
                                  {activeEvidenceQuestionId === q.id
                                    ? 'وضع التظليل مفعّل في النص'
                                    : 'فعّل التظليل لهذا السؤال'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {(q.options ?? []).map((opt) => {
                            const chosen = mcqAnswers[q.id] === opt.key;
                            const isCorrectOpt =
                              result && qResult?.expectedAnswer === opt.key;
                            const isWrongChosen =
                              result && chosen && !qResult?.isCorrect;

                            let optClass =
                              'bg-white border-slate-200 text-slate-800 hover:border-slate-300';
                            if (isCorrectOpt) {
                              optClass = 'bg-emerald-50 border-emerald-400 text-[#047857] font-semibold';
                            } else if (isWrongChosen) {
                              optClass = 'bg-rose-50 border-rose-400 text-[#BE123C]';
                            } else if (chosen) {
                              optClass = 'bg-teal-50 border-[#0F5C5C] text-[#0F5C5C] font-semibold';
                            }

                            return (
                              <button
                                key={opt.key}
                                type="button"
                                disabled={Boolean(result)}
                                onClick={() =>
                                  setMcqAnswers((prev) => ({ ...prev, [q.id]: opt.key }))
                                }
                                className={`w-full px-3 py-2 text-right text-xs rounded-lg border transition-colors cursor-pointer disabled:cursor-default ${optClass}`}
                              >
                                <span className="font-mono ml-2">{opt.key}.</span>
                                {opt.text}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {qResult && (
                        <p className="text-[11px] text-slate-600 leading-5 pt-1.5 border-t border-slate-200">
                          {qResult.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {!result && (
                <button
                  type="button"
                  disabled={submitting || !allQuestionsAnswered}
                  onClick={() => void handleSubmit()}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting ? 'جاري تصحيح إجاباتك...' : 'اعتماد الإجابات وتصحيح الفهم القرائي'}
                </button>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
