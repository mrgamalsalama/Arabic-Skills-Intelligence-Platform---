import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Compass,
  GitBranch,
  Play,
  RotateCcw,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  apiClient,
  type AdaptiveDiagnosticHistoryItemClientDto,
  type AdaptiveDiagnosticStartClientDto,
} from '../../lib/apiClient.ts';
import type { AdaptiveDiagnosticReportDto, AdaptiveProbeReason } from '../../shared/adaptiveDiagnostic.ts';
import type { SessionType } from '../../shared/mastery.ts';

interface AdaptiveDiagnosticPanelProps {
  organizationId?: number | null;
  subjects: Array<{ code: string; nameAr: string }>;
  onStartRecommendedSkill: (skillId: number, sessionType: SessionType) => void;
  onRefreshOverview?: () => void;
}

const PROBE_LABELS: Record<AdaptiveProbeReason, { labelAr: string; descAr: string; toneClass: string }> = {
  initial: {
    labelAr: 'نقطة القياس الأولية',
    descAr: 'يبدأ المحرّك من مهارة محورية لقياس مستواك الحالي.',
    toneClass: 'text-[#0F5C5C]',
  },
  escalate: {
    labelAr: 'تصعيد المستوى التكيفي',
    descAr: 'إجابتك السابقة صحيحة، فانتقل المحرّك لمهارة أعلى أو صعوبة أعمق.',
    toneClass: 'text-[#15803D]',
  },
  root_cause_backtrack: {
    labelAr: 'تتبع عكسي لاكتشاف الفجوة الجذرية',
    descAr: 'يفحص المحرّك المتطلب السابق المباشر للتحقق من جذر التعثر.',
    toneClass: 'text-[#B45309]',
  },
  breadth: {
    labelAr: 'توسيع التغطية عبر المجالات',
    descAr: 'ينتقل المحرّك لفرع آخر لاستكمال خريطة التمكن.',
    toneClass: 'text-[#0369A1]',
  },
};

export function AdaptiveDiagnosticPanel({
  organizationId,
  subjects,
  onStartRecommendedSkill,
  onRefreshOverview,
}: AdaptiveDiagnosticPanelProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [questionCount, setQuestionCount] = useState<number>(8);

  const [activeSession, setActiveSession] = useState<AdaptiveDiagnosticStartClientDto | null>(null);
  const [selectedOption, setSelectedOption] = useState<string>('');
  const [fillText, setFillText] = useState<string>('');
  const [lastFeedback, setLastFeedback] = useState<{
    isCorrect: boolean;
    feedbackAr: string;
    explanation: string;
    skillTitle: string;
  } | null>(null);

  const [latestReport, setLatestReport] = useState<AdaptiveDiagnosticReportDto | null>(null);
  const [history, setHistory] = useState<AdaptiveDiagnosticHistoryItemClientDto[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await apiClient.getAdaptiveDiagnosticHistory({ organizationId });
      setHistory(res.sessions);
      if (res.sessions[0]?.report) {
        setLatestReport((prev) => prev ?? res.sessions[0].report);
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingHistory(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleStart = async () => {
    setStarting(true);
    setError(null);
    setLastFeedback(null);
    setSelectedOption('');
    setFillText('');
    try {
      const res = await apiClient.startAdaptiveDiagnostic({
        organizationId,
        subjectCode: selectedSubject === 'all' ? null : selectedSubject,
        maxQuestions: questionCount,
      });
      setActiveSession(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر بدء التشخيص التكيفي.');
    } finally {
      setStarting(false);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!activeSession || submitting) return;
    const q = activeSession.question;
    const payload: Record<string, unknown> =
      q.questionType === 'fill_blank'
        ? { text: fillText.trim() }
        : { selectedOptionKey: selectedOption };

    if (
      (q.questionType === 'fill_blank' && !fillText.trim()) ||
      (q.questionType !== 'fill_blank' && !selectedOption)
    ) {
      setError('يرجى اختيار أو كتابة إجابتك أولًا.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.answerAdaptiveDiagnostic(activeSession.sessionId, payload);
      setLastFeedback(res.lastEvaluation);
      setSelectedOption('');
      setFillText('');

      if (res.completed && res.report) {
        setLatestReport(res.report);
        setActiveSession(null);
        void loadHistory();
        onRefreshOverview?.();
      } else if (res.nextStep) {
        setActiveSession({
          ...activeSession,
          stepNumber: res.nextStep.stepNumber,
          maxQuestions: res.nextStep.maxQuestions,
          probeReason: res.nextStep.probeReason,
          depth: res.nextStep.depth,
          currentSkill: res.nextStep.currentSkill,
          question: res.nextStep.question,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تسجيل إجابتك.');
    } finally {
      setSubmitting(false);
    }
  };

  // === ACTIVE ADAPTIVE DIAGNOSTIC RUN ===
  if (activeSession) {
    const q = activeSession.question;
    const probeMeta = PROBE_LABELS[activeSession.probeReason];
    const progressPct = Math.round(((activeSession.stepNumber - 1) / activeSession.maxQuestions) * 100);

    return (
      <div className="space-y-4">
        {/* Progress & Adaptive State Strip */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  سؤال {activeSession.stepNumber} من {activeSession.maxQuestions}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeSession.currentSkill.subjectNameAr}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#0F5C5C]">{activeSession.currentSkill.skillCode}</span>
              </div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {activeSession.currentSkill.title}
              </h3>
            </div>

            <div className={`flex items-center gap-1.5 text-xs font-semibold ${probeMeta.toneClass}`}>
              {activeSession.probeReason === 'root_cause_backtrack' ? (
                <GitBranch className="w-4 h-4 shrink-0" />
              ) : (
                <TrendingUp className="w-4 h-4 shrink-0" />
              )}
              <span>{probeMeta.labelAr}</span>
            </div>
          </div>

          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F5C5C] transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>

          <p className="text-xs text-slate-500">{probeMeta.descAr}</p>
        </section>

        {/* Previous Step Feedback */}
        {lastFeedback && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
              lastFeedback.isCorrect
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                : 'bg-amber-50/80 border-amber-200 text-amber-950'
            }`}
          >
            {lastFeedback.isCorrect ? (
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                السؤال السابق ({lastFeedback.skillTitle}): {lastFeedback.feedbackAr}
              </div>
              {lastFeedback.explanation && (
                <p className="text-slate-700 leading-relaxed">{lastFeedback.explanation}</p>
              )}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
            {error}
          </div>
        )}

        {/* Question Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>مستوى الصعوبة: {q.difficultyLevel} / 4</span>
            <span>اختبار تكيفي بلا تلميحات لقياس الدقة الفعلية</span>
          </div>

          <p className="text-base sm:text-lg font-semibold text-slate-900 leading-loose">
            {q.questionText}
          </p>

          {q.questionType === 'fill_blank' ? (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600">
                اكتب الإجابة العربية الصحيحة:
              </label>
              <input
                type="text"
                value={fillText}
                onChange={(e) => setFillText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSubmitAnswer();
                }}
                placeholder="اكتب إجابتك هنا..."
                className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl focus:border-[#0F5C5C] outline-none"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5">
              {q.options.map((opt) => {
                const isSelected = selectedOption === opt.optionKey;
                return (
                  <button
                    key={opt.optionKey}
                    type="button"
                    onClick={() => setSelectedOption(opt.optionKey)}
                    className={`w-full text-right px-4 py-3.5 rounded-xl border text-sm transition-colors flex items-center gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/80 border-[#0F5C5C] text-slate-900 font-semibold'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                        isSelected
                          ? 'bg-[#0F5C5C] text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {opt.optionKey}
                    </span>
                    <span className="leading-relaxed">{opt.optionText}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              إنهاء الجلسة
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitAnswer()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
            >
              <span>
                {submitting
                  ? 'جاري التحليل...'
                  : activeSession.stepNumber >= activeSession.maxQuestions
                  ? 'عرض خريطة الفجوة الجذرية'
                  : 'اعتماد الإجابة والانتقال'}
              </span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>
    );
  }

  // === SETUP & LATEST ROOT-CAUSE REPORT ===
  return (
    <div className="space-y-5">
      {/* Start Adaptive Diagnostic Launcher */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
              <GitBranch className="w-4 h-4" />
              <span>التشخيص التكيفي المربوط بشجرة المتطلبات</span>
            </div>
            <h3 className="font-display text-lg font-bold text-slate-900">
              اكتشف «الفجوة الجذرية» واختصر طريق الإتقان
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              يتكيّف الاختبار تلقائيًا مع كل إجابة؛ وعند التعثر في مهارة متقدمة يرجع المحرّك خطوة للخلف على شجرة المتطلبات السابقة ليحدد السبب التأسيسي الحقيقي ويصمّم لك خطة علاجية مرتّبة.
            </p>
          </div>

          <button
            type="button"
            disabled={starting}
            onClick={() => void handleStart()}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            <span>{starting ? 'جاري التجهيز...' : 'ابدأ التشخيص التكيفي'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              نطاق المجالات العربية
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            >
              <option value="all">تشخيص شامل عبر جميع المجالات الثمانية</option>
              {subjects.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.nameAr} ({s.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              عدد الأسئلة التكيفية
            </label>
            <div className="flex items-center gap-2">
              {[6, 8, 10].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setQuestionCount(cnt)}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer tabular-nums ${
                    questionCount === cnt
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cnt} أسئلة
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
            {error}
          </div>
        )}
      </section>

      {/* Latest Root-Cause Diagnostic Report */}
      {latestReport && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs text-slate-500">نتيجة أحدث تشخيص تكيفي جذري</p>
              <h4 className="font-display text-base font-bold text-slate-900 mt-0.5">
                خريطة الفجوات الجذرية والمسار العلاجي المقترح
              </h4>
            </div>
            <div className="flex items-center gap-4 text-xs tabular-nums">
              <div className="text-center">
                <div className="font-mono text-lg font-bold text-[#0F5C5C]">
                  {latestReport.overallAccuracyPercent}%
                </div>
                <div className="text-slate-500">دقة التشخيص</div>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div className="text-center">
                <div className="font-mono text-lg font-bold text-slate-900">
                  {latestReport.correctCount}/{latestReport.totalQuestions}
                </div>
                <div className="text-slate-500">إجابات صحيحة</div>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div className="text-center">
                <div className="font-mono text-lg font-bold text-[#B45309]">
                  {latestReport.rootCauseGaps.length}
                </div>
                <div className="text-slate-500">فجوات مرصودة</div>
              </div>
            </div>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">{latestReport.summaryAr}</p>

          {/* Root-Cause Chains */}
          {latestReport.rootCauseGaps.length > 0 && (
            <div className="space-y-3">
              <h5 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                <span>تحليل سلاسل المتطلبات والفجوات الجذرية</span>
              </h5>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {latestReport.rootCauseGaps.map((gap) => (
                  <div
                    key={`${gap.rootSkillId}-${gap.targetSkillId}`}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          gap.severity === 'critical' ? 'text-[#BE123C]' : 'text-[#B45309]'
                        }`}
                      >
                        {gap.severity === 'critical' ? 'فجوة جذرية في متطلب سابق' : 'فجوة تطبيقية مباشرة'}
                      </span>
                      <span className="text-slate-500">{gap.subjectNameAr}</span>
                    </div>

                    {/* Visual RTL Prerequisite Chain */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {gap.chainTitles.map((title, idx) => (
                        <span key={`${gap.rootSkillId}-${idx}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={`font-semibold ${
                              idx === 0 ? 'text-[#0F5C5C]' : 'text-slate-700'
                            }`}
                          >
                            {idx === 0 ? `الجذر: ${title}` : title}
                          </span>
                          {idx < gap.chainTitles.length - 1 && (
                            <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </span>
                      ))}
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{gap.rationaleAr}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ordered Prerequisite-First Remediation Plan */}
          {latestReport.remediationPlan.length > 0 && (
            <div className="space-y-3 pt-2">
              <h5 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Target className="w-4 h-4 text-[#0F5C5C]" />
                <span>المسار العلاجي الجذري المرتّب (ابدأ بالخطوة ١)</span>
              </h5>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                {latestReport.remediationPlan.map((step) => (
                  <div
                    key={step.skillId}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#0F5C5C]">
                          {step.order}.
                        </span>
                        <span className="font-semibold text-slate-900">{step.skillTitle}</span>
                        <span className="font-mono text-slate-400">{step.skillCode}</span>
                        {step.isRootCause && (
                          <span className="text-[#BE123C] font-semibold">· مهارة جذرية</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 pr-5">{step.reasonAr}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onStartRecommendedSkill(
                          step.skillId,
                          step.sessionType === 'remediation' ? 'remediation' : 'practice'
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                        step.isRootCause
                          ? 'bg-[#B45309] hover:bg-amber-800'
                          : 'bg-[#0F5C5C] hover:bg-[#0B4747]'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{step.isRootCause ? 'عالج الجذر الآن' : 'ابدأ التدريب'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* History List */}
      {!loadingHistory && history.length > 1 && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-slate-500" />
              <span>سجل جلسات التشخيص التكيفي السابقة ({history.length})</span>
            </h4>
          </div>
          <div className="divide-y divide-slate-100">
            {history.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="text-slate-700 tabular-nums">
                  <span className="font-semibold text-slate-900">
                    {item.subjectCodeFilter ? `مجال ${item.subjectCodeFilter}` : 'تشخيص شامل'}
                  </span>
                  {' · '}
                  <span>الدقة {item.overallAccuracyPercent}%</span>
                  {' · '}
                  <span>{item.rootGapsCount} فجوات</span>
                </div>
                {item.report && (
                  <button
                    type="button"
                    onClick={() => setLatestReport(item.report)}
                    className="inline-flex items-center gap-1 text-[#0F5C5C] font-semibold hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>عرض التقرير</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
