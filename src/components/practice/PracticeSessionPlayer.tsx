import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  CheckCircle2,
  Compass,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { canUseAiTutorInSession } from '../../shared/aiTutor.ts';
import {
  MASTERY_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  type MasteryStatus,
  type SessionType,
  type StudentSafeQuestionPayload,
} from '../../shared/mastery.ts';
import {
  ERROR_TYPE_LABELS,
  QUESTION_TYPE_LABELS,
  type ErrorType,
  type QuestionType,
} from '../../shared/questions.ts';
import type {
  AiFeedbackItemDto,
  PracticeSessionStateDto,
  PracticeSubmitResultDto,
} from '../../shared/types.ts';
import { AiFeedbackRatingBar } from '../ai/AiFeedbackRatingBar.tsx';

interface PracticeSessionPlayerProps {
  organizationId: number;
  initialSession: PracticeSessionStateDto;
  initialQuestion: StudentSafeQuestionPayload;
  initialMastery: {
    masteryScore: number;
    confidenceLevel: number;
    attemptsCount: number;
    correctCount: number;
    verificationStatus: MasteryStatus;
  };
  onExit: () => void;
  onStartAnotherSession: (skillId: number, sessionType: SessionType) => void;
}

export function PracticeSessionPlayer({
  organizationId,
  initialSession,
  initialQuestion,
  initialMastery,
  onExit,
  onStartAnotherSession,
}: PracticeSessionPlayerProps) {
  const [session, setSession] = useState<PracticeSessionStateDto>(initialSession);
  const [question, setQuestion] = useState<StudentSafeQuestionPayload | null>(initialQuestion);
  const [mastery, setMastery] = useState(initialMastery);

  // Answer state across all 10 question types
  const [selectedOptionKey, setSelectedOptionKey] = useState('');
  const [textAnswer, setTextAnswer] = useState('');
  const [orderedKeys, setOrderedKeys] = useState<string[]>(() =>
    initialQuestion.options.map((o) => o.optionKey)
  );
  const [matchingAnswer, setMatchingAnswer] = useState<Record<string, string>>({});
  const [classAnswer, setClassAnswer] = useState<Record<string, string>>({});

  // Progressive hints state
  const [revealedHints, setRevealedHints] = useState<string[]>([]);
  const [hintBusy, setHintBusy] = useState(false);

  // Submission & feedback state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<PracticeSubmitResultDto | null>(null);
  const [pendingNextQuestion, setPendingNextQuestion] =
    useState<StudentSafeQuestionPayload | null>(null);

  // Post-answer AI Tutor guidance (strictly disabled in verification sessions)
  const [aiTutorBusy, setAiTutorBusy] = useState(false);
  const [aiTutorError, setAiTutorError] = useState<string | null>(null);
  const [aiTutorFeedback, setAiTutorFeedback] = useState<AiFeedbackItemDto | null>(null);

  const questionStartRef = useRef<number>(Date.now());
  const idempotencyKeyRef = useRef<string>(
    `s${initialSession.id}-q${initialQuestion.id}-${Date.now()}`
  );

  // Reset answer inputs whenever active question changes
  const prepareForQuestion = (nextQ: StudentSafeQuestionPayload) => {
    setQuestion(nextQ);
    setSelectedOptionKey('');
    setTextAnswer('');
    setOrderedKeys(nextQ.options.map((o) => o.optionKey));
    setMatchingAnswer({});
    setClassAnswer({});
    setRevealedHints([]);
    setLastResult(null);
    setPendingNextQuestion(null);
    setAiTutorFeedback(null);
    setAiTutorError(null);
    setError(null);
    questionStartRef.current = Date.now();
    idempotencyKeyRef.current = `s${session.id}-q${nextQ.id}-${Date.now()}`;
  };

  useEffect(() => {
    setSession(initialSession);
    setMastery(initialMastery);
    prepareForQuestion(initialQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSession.id]);

  const handleRequestHint = async () => {
    if (!question || !question.hintsAllowed) return;
    if (revealedHints.length >= question.totalHintsCount) return;

    setHintBusy(true);
    setError(null);
    try {
      const res = await apiClient.requestPracticeHint(session.id, {
        organizationId,
        questionId: question.id,
        hintIndex: revealedHints.length,
      });
      setRevealedHints((prev) => [...prev, res.hintText]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر جلب التلميح.');
    } finally {
      setHintBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question || lastResult) return;

    const qType = question.questionType;
    let submittedAnswer: Record<string, unknown> = {};

    if (qType === 'mcq' || qType === 'true_false' || qType === 'error_spotting') {
      if (!selectedOptionKey) {
        setError('يرجى اختيار إجابة قبل التحقق.');
        return;
      }
      submittedAnswer = { selectedOptionKey };
    } else if (
      qType === 'fill_blank' ||
      qType === 'short_answer' ||
      qType === 'text_analysis' ||
      qType === 'free_writing'
    ) {
      if (!textAnswer.trim()) {
        setError('يرجى كتابة إجابتك قبل الإرسال.');
        return;
      }
      submittedAnswer = { text: textAnswer };
    } else if (qType === 'ordering') {
      submittedAnswer = { orderedKeys };
    } else if (qType === 'matching') {
      submittedAnswer = { pairs: matchingAnswer };
    } else if (qType === 'classification') {
      submittedAnswer = { classifications: classAnswer };
    }

    setSubmitting(true);
    setError(null);
    try {
      const elapsedMs = Math.max(200, Date.now() - questionStartRef.current);
      const res = await apiClient.submitPracticeAnswer(session.id, {
        organizationId,
        questionId: question.id,
        idempotencyKey: idempotencyKeyRef.current,
        submittedAnswer,
        hintsUsedCount: revealedHints.length,
        responseTimeMs: elapsedMs,
      });

      setLastResult(res);
      setSession(res.session);
      setMastery({
        masteryScore: res.mastery.masteryScore,
        confidenceLevel: res.mastery.confidenceLevel,
        attemptsCount: res.mastery.attemptsCount,
        correctCount: res.mastery.correctCount,
        verificationStatus: res.mastery.verificationStatus,
      });
      setPendingNextQuestion(res.nextQuestion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تصحيح الإجابة.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinueAfterFeedback = () => {
    if (pendingNextQuestion) {
      prepareForQuestion(pendingNextQuestion);
    } else {
      setQuestion(null);
    }
  };

  const handleAskAiTutor = async () => {
    if (!question || !lastResult || !canUseAiTutorInSession(session.sessionType)) return;
    setAiTutorBusy(true);
    setAiTutorError(null);
    try {
      const res = await apiClient.requestStudentAiExplanation({
        organizationId,
        skillId: session.skillId,
        questionId: question.id,
        sessionType: session.sessionType,
        feedbackType: lastResult.evaluation.isCorrect ? 'rule_simplification' : 'explanation',
        errorType: lastResult.evaluation.detectedErrorType,
      });
      setAiTutorFeedback(res.feedback);
    } catch (err) {
      setAiTutorError(
        err instanceof Error ? err.message : 'تعذّر الاتصال بالمرشد الذكي حاليًا.'
      );
    } finally {
      setAiTutorBusy(false);
    }
  };

  const handleEarlyExit = async () => {
    if (session.status === 'active' && session.answeredCount > 0) {
      try {
        await apiClient.completePracticeSession(session.id, organizationId);
      } catch {
        // Non-blocking cleanup
      }
    }
    onExit();
  };

  const moveOrderItem = (idx: number, dir: -1 | 1) => {
    if (lastResult) return;
    const target = idx + dir;
    if (target < 0 || target >= orderedKeys.length) return;
    setOrderedKeys((prev) => {
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  const progressPct = Math.min(
    100,
    Math.round((session.answeredCount / Math.max(1, session.targetQuestionCount)) * 100)
  );
  const modeInfo = SESSION_TYPE_LABELS[session.sessionType];
  const masteryInfo = MASTERY_STATUS_LABELS[mastery.verificationStatus];

  // Completed Summary View
  if (session.status === 'completed' && !question) {
    const passedVerification =
      session.sessionType === 'verification' && session.verificationPassed === true;

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#0F5C5C] mb-1">
                {session.skillCode} · {modeInfo.labelAr}
              </p>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {passedVerification
                  ? 'تهانينا! تحقق إتقان المهارة باختبار مستقل'
                  : 'أحسنت! اكتملت الجلسة التدريبية'}
              </h1>
              <p className="text-sm text-slate-600 mt-1">{session.skillTitle}</p>
            </div>
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                passedVerification
                  ? 'bg-emerald-50 text-[#15803D]'
                  : 'bg-teal-50 text-[#0F5C5C]'
              }`}
            >
              {passedVerification ? (
                <Award className="w-6 h-6" />
              ) : (
                <CheckCircle2 className="w-6 h-6" />
              )}
            </div>
          </div>

          {session.verificationSummaryAr && (
            <div
              className={`p-4 rounded-xl border text-sm leading-relaxed ${
                passedVerification
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              {session.verificationSummaryAr}
            </div>
          )}

          {/* Session & Mastery Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
              <div className="text-slate-500 mb-1">نتيجة الجلسة</div>
              <div className="font-display text-xl font-bold text-slate-900 tabular-nums">
                {session.averageScore}%
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {session.correctCount} من {session.answeredCount} صحيح
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
              <div className="text-slate-500 mb-1">درجة الإتقان الحالية</div>
              <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums">
                {mastery.masteryScore}%
              </div>
              <div className="text-[11px] text-slate-500">موزونة بالصعوبة والحداثة</div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
              <div className="text-slate-500 mb-1">مستوى الثقة</div>
              <div className="font-display text-xl font-bold text-[#0369A1] tabular-nums">
                {mastery.confidenceLevel}%
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                إجمالي المحاولات: {mastery.attemptsCount}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
              <div className="text-slate-500 mb-1">حالة المهارة</div>
              <div
                className={`font-semibold text-sm ${
                  mastery.verificationStatus === 'verified'
                    ? 'text-[#15803D]'
                    : mastery.verificationStatus === 'candidate'
                    ? 'text-[#0F5C5C]'
                    : mastery.verificationStatus === 'foundation_needed'
                    ? 'text-[#B45309]'
                    : 'text-[#0369A1]'
                }`}
              >
                {masteryInfo.shortAr}
              </div>
              <div className="text-[11px] text-slate-500">{masteryInfo.labelAr}</div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى مساحة التدريب</span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              {mastery.verificationStatus === 'candidate' && (
                <button
                  type="button"
                  onClick={() => onStartAnotherSession(session.skillId, 'verification')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-[#15803D] hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>ابدأ اختبار التحقق المستقل الآن</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onStartAnotherSession(session.skillId, 'practice')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                <span>جولة تدريب إضافية</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!question) return null;

  const qType = question.questionType as QuestionType;
  const optionTextMap = new Map(question.options.map((o) => [o.optionKey, o.optionText]));

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Focused Distraction-Free Session Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                {session.skillCode}
              </span>
              <span>·</span>
              <span
                className={`font-medium ${
                  session.sessionType === 'verification'
                    ? 'text-[#15803D]'
                    : session.sessionType === 'remediation'
                    ? 'text-[#B45309]'
                    : 'text-[#0369A1]'
                }`}
              >
                {modeInfo.labelAr}
              </span>
              <span>·</span>
              <span className="tabular-nums">مستوى الصعوبة {question.difficultyLevel} / ٥</span>
            </div>
            <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 mt-0.5 truncate">
              {session.skillTitle}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => void handleEarlyExit()}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
          >
            إنهاء والعودة
          </button>
        </div>

        {/* Clean Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>
              السؤال {Math.min(session.answeredCount + (lastResult ? 0 : 1), session.targetQuestionCount)}{' '}
              من {session.targetQuestionCount}
            </span>
            <span>
              الإتقان الحالي: <strong className="text-slate-800">{mastery.masteryScore}%</strong> ·
              الثقة: <strong className="text-slate-800">{mastery.confidenceLevel}%</strong>
            </span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                session.sessionType === 'verification'
                  ? 'bg-[#15803D]'
                  : session.sessionType === 'remediation'
                  ? 'bg-[#B45309]'
                  : 'bg-[#0F5C5C]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Verification Mode Notice */}
      {session.sessionType === 'verification' && (
        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>
            أنت في <strong>اختبار التحقق المستقل من الإتقان</strong>: التلميحات معطّلة لإثبات تمكنك
            المستقل من المهارة بنسبة ٨٠٪ فأكثر.
          </span>
        </div>
      )}

      {/* Main Question Card */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 space-y-6"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{QUESTION_TYPE_LABELS[qType]?.labelAr ?? qType}</span>
            {qType === 'fill_blank' && question.strictOrthography && (
              <span className="text-[#B45309] font-medium">
                تنبيه إملائي: راعِ رسم الهمزة والتاء المربوطة بدقة
              </span>
            )}
          </div>
          <p className="font-display text-lg sm:text-xl font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
            {question.questionText}
          </p>
        </div>

        {/* Interactive Type-Specific Answer Inputs */}
        {(qType === 'mcq' || qType === 'true_false' || qType === 'error_spotting') && (
          <div className="space-y-2.5">
            {question.options.map((opt) => {
              const selected = selectedOptionKey === opt.optionKey;
              return (
                <label
                  key={opt.optionKey}
                  className={`flex items-center gap-3 p-4 rounded-xl border transition-colors ${
                    lastResult ? 'cursor-default' : 'cursor-pointer'
                  } ${
                    selected
                      ? 'bg-teal-50/70 border-[#0F5C5C] text-slate-900'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <input
                    type="radio"
                    name="student-answer-opt"
                    value={opt.optionKey}
                    disabled={Boolean(lastResult)}
                    checked={selected}
                    onChange={() => setSelectedOptionKey(opt.optionKey)}
                  />
                  <span className="font-mono text-xs font-semibold text-[#0F5C5C] w-7">
                    {opt.optionKey}
                  </span>
                  <span className="text-sm sm:text-base">{opt.optionText}</span>
                </label>
              );
            })}
          </div>
        )}

        {qType === 'fill_blank' && (
          <div>
            <label htmlFor="fill-blank-input" className="block text-xs font-medium text-slate-600 mb-2">
              اكتب إجابتك في الفراغ:
            </label>
            <input
              id="fill-blank-input"
              type="text"
              disabled={Boolean(lastResult)}
              value={textAnswer}
              onChange={(e) => setTextAnswer(e.target.value)}
              placeholder="اكتب الكلمة هنا..."
              className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl bg-white disabled:bg-slate-50"
            />
          </div>
        )}

        {qType === 'ordering' && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              استخدم السهمين لأعلى وأسفل لترتيب العناصر بالترتيب الصحيح:
            </p>
            {orderedKeys.map((key, idx) => (
              <div
                key={key}
                className="flex items-center justify-between gap-3 p-3.5 bg-[#F7F9FA] border border-slate-200 rounded-xl"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs font-semibold text-[#0F5C5C] w-5 text-center">
                    {idx + 1}
                  </span>
                  <span className="text-sm text-slate-900">{optionTextMap.get(key) ?? key}</span>
                </div>
                {!lastResult && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveOrderItem(idx, -1)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      aria-label="تحريك لأعلى"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedKeys.length - 1}
                      onClick={() => moveOrderItem(idx, 1)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      aria-label="تحريك لأسفل"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {qType === 'matching' && question.matching && (
          <div className="space-y-2.5">
            {question.matching.leftItems.map((left) => (
              <div
                key={left.key}
                className="grid sm:grid-cols-2 gap-2.5 items-center p-3 rounded-xl bg-[#F7F9FA] border border-slate-200"
              >
                <span className="text-sm font-semibold text-slate-900">{left.text}</span>
                <select
                  disabled={Boolean(lastResult)}
                  value={matchingAnswer[left.key] ?? ''}
                  onChange={(e) =>
                    setMatchingAnswer((prev) => ({ ...prev, [left.key]: e.target.value }))
                  }
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">— اختر المقابل المناسب —</option>
                  {question.matching!.rightItems.map((right) => (
                    <option key={right.key} value={right.key}>
                      {right.text}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {qType === 'classification' && question.classification && (
          <div className="space-y-2.5">
            {question.classification.items.map((it) => (
              <div
                key={it.key}
                className="grid sm:grid-cols-2 gap-2.5 items-center p-3 rounded-xl bg-[#F7F9FA] border border-slate-200"
              >
                <span className="text-sm font-medium text-slate-900">{it.text}</span>
                <select
                  disabled={Boolean(lastResult)}
                  value={classAnswer[it.key] ?? ''}
                  onChange={(e) =>
                    setClassAnswer((prev) => ({ ...prev, [it.key]: e.target.value }))
                  }
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">— اختر الفئة —</option>
                  {question.classification!.categories.map((cat) => (
                    <option key={cat.key} value={cat.key}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {(qType === 'short_answer' || qType === 'text_analysis' || qType === 'free_writing') && (
          <div className="space-y-2.5">
            {question.rubricSummary && question.rubricSummary.criteriaNames.length > 0 && (
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">معايير التقييم المستهدفة: </span>
                {question.rubricSummary.criteriaNames.join(' · ')}
              </div>
            )}
            <textarea
              rows={qType === 'free_writing' ? 5 : 3}
              disabled={Boolean(lastResult)}
              value={textAnswer}
              onChange={(e) => setTextAnswer(e.target.value)}
              placeholder="اكتب إجابتك بوضوح..."
              className="w-full px-4 py-3 text-sm leading-relaxed border border-slate-300 rounded-xl bg-white disabled:bg-slate-50"
            />
          </div>
        )}

        {/* Progressive Hints Area (Practice / Remediation / Enrichment only) */}
        {question.hintsAllowed && question.totalHintsCount > 0 && !lastResult && (
          <div className="space-y-2">
            {revealedHints.length > 0 && (
              <div className="space-y-2">
                {revealedHints.map((hint, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-sky-50/70 border border-sky-200 text-xs text-sky-950 flex items-start gap-2"
                  >
                    <Lightbulb className="w-4 h-4 text-[#0369A1] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">تلميح {idx + 1}: </span>
                      <span>{hint}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {revealedHints.length < question.totalHintsCount && (
              <button
                type="button"
                disabled={hintBusy}
                onClick={() => void handleRequestHint()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0369A1] hover:underline cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>
                  {hintBusy
                    ? 'جاري تجهيز التلميح...'
                    : `طلب تلميح متدرج (${revealedHints.length}/${question.totalHintsCount})`}
                </span>
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            {error}
          </div>
        )}

        {/* Submit Action (before grading) */}
        {!lastResult && (
          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              {submitting ? 'جاري التحقق من الإجابة...' : 'تحقق من الإجابة'}
            </button>
          </div>
        )}
      </form>

      {/* Post-Submission Pedagogical & Diagnostic Feedback Card (NEVER punitive red!) */}
      {lastResult && (
        <section
          className={`rounded-2xl border p-6 space-y-4 ${
            lastResult.evaluation.isCorrect
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-amber-50/70 border-amber-200'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                className={`font-display text-base font-bold ${
                  lastResult.evaluation.isCorrect ? 'text-emerald-950' : 'text-amber-950'
                }`}
              >
                {lastResult.evaluation.isCorrect
                  ? 'أحسنت! إجابة صحيحة'
                  : lastResult.evaluation.requiresHumanReview
                  ? 'تم استلام إجابتك وتحويلها للمراجعة التربوية'
                  : 'فرصة رائعة للتعلّم وتثبيت القاعدة'}
              </h2>
              <p className="text-sm text-slate-800 mt-1 leading-relaxed">
                {lastResult.evaluation.feedbackAr}
              </p>
            </div>
            <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {lastResult.evaluation.scoreAwarded}%
            </div>
          </div>

          {/* Diagnosed Error Type */}
          {lastResult.evaluation.detectedErrorType && (
            <div className="p-3 rounded-xl bg-white/80 border border-amber-200/80 text-xs text-amber-950">
              <span className="font-semibold">تشخيص سبب التعثر: </span>
              <span>
                {ERROR_TYPE_LABELS[lastResult.evaluation.detectedErrorType as ErrorType] ??
                  lastResult.evaluation.detectedErrorType}
              </span>
            </div>
          )}

          {/* Rubric Breakdown (for open-ended) */}
          {lastResult.evaluation.rubricBreakdown &&
            lastResult.evaluation.rubricBreakdown.length > 0 && (
              <div className="p-3.5 rounded-xl bg-white/80 border border-slate-200 text-xs space-y-1.5">
                <div className="font-semibold text-slate-800">تفصيل معايير التصحيح (Rubric):</div>
                {lastResult.evaluation.rubricBreakdown.map((item, i) => (
                  <div key={i} className="flex items-center justify-between text-slate-700">
                    <span>{item.criterionName}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {item.pointsAwarded} / {item.maxPoints}
                    </span>
                  </div>
                ))}
              </div>
            )}

          {/* Pedagogical Explanation */}
          <div className="p-4 rounded-xl bg-white border border-slate-200/90 text-xs space-y-1.5 leading-relaxed text-slate-700">
            <div>
              <strong className="text-slate-900">التفسير التوضيحي: </strong>
              {lastResult.evaluation.explanation}
            </div>
            {lastResult.evaluation.rationaleCorrect && (
              <div className="text-slate-600">
                <strong className="text-slate-800">القاعدة اللغوية: </strong>
                {lastResult.evaluation.rationaleCorrect}
              </div>
            )}
          </div>

          {/* Adaptive Engine Adjustment Signal */}
          <div className="flex items-center gap-2 text-xs text-slate-700">
            {lastResult.adaptiveStep.direction === 'up' ? (
              <TrendingUp className="w-4 h-4 text-[#15803D] shrink-0" />
            ) : lastResult.adaptiveStep.direction === 'down' ? (
              <TrendingDown className="w-4 h-4 text-[#B45309] shrink-0" />
            ) : (
              <Compass className="w-4 h-4 text-[#0369A1] shrink-0" />
            )}
            <span>{lastResult.adaptiveStep.reasonAr}</span>
          </div>

          {/* Automatic Remediation Plan Notification */}
          {lastResult.remediationTriggered && (
            <div className="p-4 rounded-xl bg-white border border-amber-300 space-y-2 text-xs">
              <div className="font-semibold text-amber-950">
                تم تفعيل خطة تأسيس علاجية موجهة لمساعدتك
              </div>
              <p className="text-slate-700 leading-relaxed">
                {lastResult.remediationTriggered.guidanceAr}
              </p>
              {lastResult.remediationTriggered.prerequisiteSkill && (
                <button
                  type="button"
                  onClick={() =>
                    onStartAnotherSession(
                      lastResult.remediationTriggered!.prerequisiteSkill!.id,
                      'remediation'
                    )
                  }
                  className="inline-flex items-center gap-1.5 font-semibold text-[#B45309] hover:underline cursor-pointer"
                >
                  <span>
                    مراجعة المهارة السابقة:{' '}
                    {lastResult.remediationTriggered.prerequisiteSkill.skillCode} —{' '}
                    {lastResult.remediationTriggered.prerequisiteSkill.title}
                  </span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Optional Server-Side AI Tutor Simplification (Strictly Disabled in Verification Sessions) */}
          {canUseAiTutorInSession(session.sessionType) && (
            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
                  <Sparkles className="w-4 h-4" />
                  <span>المرشد الذكي التربوي (تبسيط إضافي للقاعدة)</span>
                </div>

                {!aiTutorFeedback && (
                  <button
                    type="button"
                    disabled={aiTutorBusy}
                    onClick={() => void handleAskAiTutor()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {aiTutorBusy
                        ? 'جاري تبسيط القاعدة...'
                        : lastResult.evaluation.isCorrect
                        ? 'اطلب أمثلة إضافية لتثبيت القاعدة'
                        : 'اطلب تبسيط السبب من المرشد الذكي'}
                    </span>
                  </button>
                )}
              </div>

              {aiTutorError && (
                <p className="text-xs text-[#B45309] leading-relaxed">{aiTutorError}</p>
              )}

              {aiTutorFeedback && (
                <div>
                  <p className="text-xs text-slate-800 leading-7 whitespace-pre-wrap">
                    {aiTutorFeedback.responseText}
                  </p>
                  <AiFeedbackRatingBar
                    feedback={aiTutorFeedback}
                    organizationId={organizationId}
                    onUpdated={setAiTutorFeedback}
                  />
                </div>
              )}
            </div>
          )}

          {/* Continue Button */}
          <div className="pt-2 flex items-center justify-end">
            <button
              type="button"
              onClick={handleContinueAfterFeedback}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl cursor-pointer"
            >
              <span>
                {pendingNextQuestion ? 'الانتقال إلى السؤال التالي' : 'عرض ملخص الجلسة والإتقان'}
              </span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
