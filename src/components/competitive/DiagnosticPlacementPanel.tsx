import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Compass,
  Play,
  RotateCcw,
  Target,
} from 'lucide-react';
import {
  apiClient,
  type DiagnosticRecordClientDto,
  type DiagnosticStartResponseDto,
} from '../../lib/apiClient.ts';
import type { SessionType } from '../../shared/mastery.ts';

interface DiagnosticPlacementPanelProps {
  organizationId?: number | null;
  diagnostics: DiagnosticRecordClientDto[];
  onRefreshOverview: () => void;
  onStartRecommendedSkill: (skillId: number, sessionType: SessionType) => void;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function DiagnosticPlacementPanel({
  organizationId,
  diagnostics,
  onRefreshOverview,
  onStartRecommendedSkill,
}: DiagnosticPlacementPanelProps) {
  const [activeRun, setActiveRun] = useState<DiagnosticStartResponseDto | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<number, Record<string, unknown>>>({});
  const [remainingSec, setRemainingSec] = useState(300);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<DiagnosticRecordClientDto | null>(
    diagnostics[0] ?? null
  );

  useEffect(() => {
    if (!activeRun && diagnostics[0]) {
      setLatestResult(diagnostics[0]);
    }
  }, [diagnostics, activeRun]);

  const handleSubmitDiagnostic = useCallback(
    async (run: DiagnosticStartResponseDto, currentAnswers: Record<number, Record<string, unknown>>, remSec: number) => {
      if (submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const elapsedSec = Math.max(1, run.durationLimitSec - remSec);
        const answers = run.questions
          .filter((q) => currentAnswers[q.id] !== undefined)
          .map((q) => ({
            questionId: q.id,
            submittedAnswer: currentAnswers[q.id],
          }));

        const res = await apiClient.submitDiagnosticPlacement(run.diagnosticId, {
          organizationId,
          elapsedSec,
          answers,
        });
        setLatestResult(res.diagnostic);
        setActiveRun(null);
        onRefreshOverview();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر إرسال الاختبار التشخيصي.');
      } finally {
        setSubmitting(false);
      }
    },
    [organizationId, onRefreshOverview, submitting]
  );

  // Live 5-minute countdown timer
  useEffect(() => {
    if (!activeRun || submitting) return;
    const interval = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          void handleSubmitDiagnostic(activeRun, answersMap, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeRun, answersMap, handleSubmitDiagnostic, submitting]);

  const handleStart = async () => {
    setStarting(true);
    setError(null);
    try {
      const started = await apiClient.startDiagnosticPlacement(organizationId);
      setActiveRun(started);
      setCurrentIdx(0);
      setAnswersMap({});
      setRemainingSec(started.durationLimitSec);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر بدء الاختبار التشخيصي.');
    } finally {
      setStarting(false);
    }
  };

  // ============================================================
  // ACTIVE 5-MINUTE DIAGNOSTIC RUNNER
  // ============================================================
  if (activeRun) {
    const q = activeRun.questions[currentIdx];
    const total = activeRun.questions.length;
    const answeredCount = Object.keys(answersMap).length;
    const currentAnswer = q ? answersMap[q.id] : undefined;
    const selectedOptionKey =
      typeof currentAnswer?.selectedOptionKey === 'string'
        ? currentAnswer.selectedOptionKey
        : null;
    const selectedBoolean =
      typeof currentAnswer?.value === 'boolean' ? currentAnswer.value : null;
    const textValue = typeof currentAnswer?.text === 'string' ? currentAnswer.text : '';

    return (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-[#0F5C5C]">
              الاختبار التشخيصي الأولي السريع · بدون تلميحات
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              السؤال {currentIdx + 1} من {total}
              {q?.microSkillTag ? ` · ${q.microSkillTag}: ${q.skillTitle}` : q ? ` · ${q.skillTitle}` : ''}
            </h2>
          </div>

          <div className="flex items-center gap-4">
            <div
              className={`flex items-center gap-1.5 text-sm font-semibold tabular-nums ${
                remainingSec <= 60 ? 'text-rose-700' : 'text-slate-800'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{formatTimer(remainingSec)}</span>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              أُجيب عن {answeredCount} / {total}
            </span>
          </div>
        </div>

        {/* Clean Progress Bar */}
        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0F5C5C] transition-all duration-300"
            style={{ width: `${Math.round(((currentIdx + 1) / total) * 100)}%` }}
          />
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
            {error}
          </div>
        )}

        {q && (
          <div className="space-y-4">
            <p className="text-lg font-medium text-slate-900 leading-relaxed">
              {q.questionText}
            </p>

            {/* MCQ Options */}
            {q.options && q.options.length > 0 ? (
              <div className="grid sm:grid-cols-2 gap-3">
                {q.options.map((opt) => {
                  const isSelected = selectedOptionKey === opt.optionKey;
                  return (
                    <button
                      key={opt.optionKey}
                      type="button"
                      onClick={() =>
                        setAnswersMap((prev) => ({
                          ...prev,
                          [q.id]: { selectedOptionKey: opt.optionKey },
                        }))
                      }
                      className={`text-right p-4 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F5C5C]/5 border-[#0F5C5C] text-slate-900 font-semibold'
                          : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                      }`}
                    >
                      <span className="text-xs font-mono text-[#0F5C5C] ml-2">
                        {opt.optionKey}.
                      </span>
                      <span className="text-sm">{opt.optionText}</span>
                    </button>
                  );
                })}
              </div>
            ) : q.questionType === 'true_false' ? (
              <div className="grid grid-cols-2 gap-3 max-w-md">
                {[
                  { val: true, label: 'صواب' },
                  { val: false, label: 'خطأ' },
                ].map((opt) => (
                  <button
                    key={String(opt.val)}
                    type="button"
                    onClick={() =>
                      setAnswersMap((prev) => ({
                        ...prev,
                        [q.id]: { value: opt.val },
                      }))
                    }
                    className={`p-4 rounded-xl border text-center font-semibold cursor-pointer ${
                      selectedBoolean === opt.val
                        ? 'bg-[#0F5C5C]/5 border-[#0F5C5C] text-[#0F5C5C]'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <div>
                <input
                  type="text"
                  value={textValue}
                  onChange={(e) =>
                    setAnswersMap((prev) => ({
                      ...prev,
                      [q.id]: { text: e.target.value },
                    }))
                  }
                  placeholder="اكتب إجابتك هنا..."
                  className="w-full max-w-lg px-4 py-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F5C5C]"
                />
              </div>
            )}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              السابق
            </button>
            <button
              type="button"
              onClick={() => setActiveRun(null)}
              className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              إلغاء الجلسة
            </button>
          </div>

          <div className="flex items-center gap-2">
            {currentIdx < total - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(total - 1, i + 1))}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                <span>السؤال التالي</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitDiagnostic(activeRun, answersMap, remainingSec)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'جاري رسم خريطة الفجوات...' : 'إنهاء ورسم خريطة الفجوات'}</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  // ============================================================
  // DIAGNOSTIC OVERVIEW + PERSONAL GAP MAP
  // ============================================================
  const gapMap = latestResult?.gapMap ?? null;

  return (
    <div className="space-y-6">
      {/* Intro & Launch Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#0F5C5C]">
            تشخيص تكيفي سريع · المدة ٥ دقائق · ٨ أسئلة تغطي المهارات المصغّرة
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            الاختبار التشخيصي الأولي وخريطة الفجوات اللغوية الشخصية
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            في خمس دقائق فقط يحدّد النظام نقاط قوتك والفجوات النحوية الدقيقة (مثل الفاعل الظاهر
            مقابل الضمير المستتر وتقديم المفعول به)، ويبني لك مسار تدريب مخصّصًا فورًا مع تزويد
            مدرستك بتقرير جاهز للأسبوع الدراسي الأول.
          </p>
        </div>

        <button
          type="button"
          disabled={starting}
          onClick={() => void handleStart()}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-xl shrink-0 cursor-pointer transition-colors"
        >
          {latestResult ? <RotateCcw className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          <span>
            {starting
              ? 'جاري تجهيز الأسئلة...'
              : latestResult
              ? 'إعادة الاختبار التشخيصي (٥ دقائق)'
              : 'ابدأ الاختبار التشخيصي الآن'}
          </span>
        </button>
      </section>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          {error}
        </div>
      )}

      {gapMap && latestResult ? (
        <div className="space-y-6">
          {/* Summary Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">نتيجة التشخيص العام</span>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {gapMap.overallScore}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {gapMap.correctCount} من {gapMap.totalQuestions} إجابات صحيحة
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">نقاط القوة المتقنة</span>
              <div className="font-display text-2xl font-bold text-[#15803D] mt-1 tabular-nums">
                {gapMap.strengths.length}
              </div>
              <div className="text-xs text-emerald-700 mt-0.5">دقة ٨٠٪ فأكثر</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">فجوات تحتاج تقوية</span>
              <div className="font-display text-2xl font-bold text-[#B45309] mt-1 tabular-nums">
                {gapMap.gaps.length}
              </div>
              <div className="text-xs text-amber-700 mt-0.5">أُدرجت في المسار المخصّص</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">الزمن المستغرق</span>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {formatTimer(latestResult.elapsedSec)}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {latestResult.completedAt
                  ? new Date(latestResult.completedAt).toLocaleDateString('ar-SA')
                  : 'مكتمل'}
              </div>
            </div>
          </section>

          {/* Personal Linguistic Gap Map */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  خريطة الفجوات اللغوية الشخصية
                </h3>
                <p className="text-sm text-slate-600 mt-1">{gapMap.summaryAr}</p>
              </div>

              {gapMap.recommendedSkillIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onStartRecommendedSkill(
                      gapMap.recommendedSkillIds[0],
                      gapMap.gaps.length > 0 ? 'remediation' : 'practice'
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg shrink-0 cursor-pointer"
                >
                  <Compass className="w-4 h-4" />
                  <span>ابدأ خطتك المخصصة الآن</span>
                </button>
              )}
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {gapMap.skillBreakdown.map((sk) => {
                const isStrength = sk.band === 'strength';
                const isGap = sk.band === 'gap';
                return (
                  <div
                    key={sk.skillId}
                    className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 flex items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        {isStrength ? (
                          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                        ) : isGap ? (
                          <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
                        ) : (
                          <Target className="w-4 h-4 text-[#0369A1] shrink-0" />
                        )}
                        <span
                          className={
                            isStrength
                              ? 'text-[#15803D]'
                              : isGap
                              ? 'text-[#B45309]'
                              : 'text-[#0369A1]'
                          }
                        >
                          {isStrength ? 'نقطة قوة' : isGap ? 'فجوة ذات أولوية' : 'قيد التثبيت'}
                        </span>
                        {sk.microSkillTag && (
                          <span className="text-slate-500">· {sk.microSkillTag}</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {sk.skillTitle}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        الدقة: {sk.accuracyPct}% ({sk.correct}/{sk.attempted})
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onStartRecommendedSkill(sk.skillId, isGap ? 'remediation' : 'practice')
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-white border border-slate-300 hover:border-[#0F5C5C] rounded-lg shrink-0 cursor-pointer"
                    >
                      {isGap ? 'عالج الفجوة' : 'تدرّب'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <Compass className="w-8 h-8 text-[#0F5C5C] mx-auto" />
          <h3 className="font-display text-base font-bold text-slate-900">
            لم تجرِ الاختبار التشخيصي الأولي بعد
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            اضغط «ابدأ الاختبار التشخيصي الآن» للحصول على خريطة فجوات لغوية دقيقة ومسار تدريبي
            مخصّص خلال ٥ دقائق.
          </p>
        </section>
      )}
    </div>
  );
}
