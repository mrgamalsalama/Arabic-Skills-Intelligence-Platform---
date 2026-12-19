import { useState } from 'react';
import {
  CheckCircle2,
  Eraser,
  Layers,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  apiClient,
  type MasterySuiteOverviewDto,
  type SentenceLabSubmitResponseDto,
} from '../../lib/apiClient.ts';

interface InteractiveSentenceLabProps {
  organizationId?: number | null;
  sentenceLab: MasterySuiteOverviewDto['sentenceLab'];
  onRefreshOverview: () => void;
}

type RoleKey = 'verb' | 'subject' | 'object' | 'prep_phrase' | 'other';
type MarkKey = 'damma' | 'alif' | 'waw' | 'fatha' | 'yaa' | 'kasra';

const ROLE_STYLES: Record<
  RoleKey,
  { card: string; text: string; labelAr: string }
> = {
  verb: {
    card: 'bg-sky-50 border-sky-400 text-sky-950',
    text: 'text-sky-700',
    labelAr: 'فعل',
  },
  subject: {
    card: 'bg-emerald-50 border-emerald-500 text-emerald-950',
    text: 'text-emerald-700',
    labelAr: 'فاعل',
  },
  object: {
    card: 'bg-amber-50 border-amber-500 text-amber-950',
    text: 'text-amber-800',
    labelAr: 'مفعول به',
  },
  prep_phrase: {
    card: 'bg-violet-50 border-violet-400 text-violet-950',
    text: 'text-violet-700',
    labelAr: 'جار ومجرور',
  },
  other: {
    card: 'bg-slate-50 border-slate-300 text-slate-800',
    text: 'text-slate-500',
    labelAr: 'عنصر آخر',
  },
};

export function InteractiveSentenceLab({
  organizationId,
  sentenceLab,
  onRefreshOverview,
}: InteractiveSentenceLabProps) {
  const [selectedExIdx, setSelectedExIdx] = useState(0);
  const [labMode, setLabMode] = useState<'role_tagging' | 'inflection_marking'>('role_tagging');
  const [activeBrush, setActiveBrush] = useState<RoleKey>('subject');
  const [tokenRoles, setTokenRoles] = useState<Record<number, RoleKey>>({});
  const [selectedMark, setSelectedMark] = useState<MarkKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<SentenceLabSubmitResponseDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exercise = sentenceLab.exercises[selectedExIdx] ?? sentenceLab.exercises[0];

  const handleSelectExercise = (idx: number) => {
    setSelectedExIdx(idx);
    setTokenRoles({});
    setSelectedMark(null);
    setFeedback(null);
    setError(null);
  };

  const handleSwitchMode = (mode: 'role_tagging' | 'inflection_marking') => {
    setLabMode(mode);
    setFeedback(null);
    setError(null);
  };

  const handleTokenClick = (tokenIndex: number) => {
    if (labMode !== 'role_tagging') return;
    setFeedback(null);
    setTokenRoles((prev) => {
      // Clicking again with same brush toggles it off
      if (prev[tokenIndex] === activeBrush) {
        const next = { ...prev };
        delete next[tokenIndex];
        return next;
      }
      return { ...prev, [tokenIndex]: activeBrush };
    });
  };

  const handleGrade = async () => {
    if (!exercise) return;
    setSubmitting(true);
    setError(null);
    try {
      if (labMode === 'role_tagging') {
        const payloadRoles: Record<string, RoleKey> = {};
        for (const [k, v] of Object.entries(tokenRoles)) {
          payloadRoles[k] = v;
        }
        const res = await apiClient.submitSentenceLabAttempt({
          organizationId,
          exerciseCode: exercise.code,
          mode: 'role_tagging',
          selectedRolesByIndex: payloadRoles,
        });
        setFeedback(res);
      } else {
        if (!selectedMark) {
          setError('اختر العلامة الإعرابية المناسبة للكلمة المظلّلة أولًا.');
          setSubmitting(false);
          return;
        }
        const res = await apiClient.submitSentenceLabAttempt({
          organizationId,
          exerciseCode: exercise.code,
          mode: 'inflection_marking',
          selectedMark,
        });
        setFeedback(res);
      }
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تصحيح المحاولة.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!exercise) return null;

  return (
    <div className="space-y-6">
      {/* Header & Overall Mastery Telemetry */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#0F5C5C]">
            مختبر الإعراب والتفكيك البصري التفاعلي · بديل تطبيقي للاختيار من متعدد
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            تفكيك الجملة العربية وضبط علاماتها الإعرابية مباشرةً
          </h2>
          <p className="text-sm text-slate-600">
            اختر أداة التلوين ثم انقر مباشرةً على الكلمات داخل الجملة لتحديد الفعل والفاعل والمفعول
            به، أو اضبط العلامة الإعرابية الدقيقة لآخر الكلمة.
          </p>
        </div>

        <div className="flex items-center gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
          <div>
            <div className="text-xs text-slate-500">تفكيك الجمل</div>
            <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums">
              {sentenceLab.roleSolvedCount} / {sentenceLab.totalExercises}
            </div>
          </div>
          <div className="w-px h-8 bg-slate-200" />
          <div>
            <div className="text-xs text-slate-500">ضبط العلامة الإعرابية</div>
            <div className="font-display text-xl font-bold text-[#15803D] tabular-nums">
              {sentenceLab.inflectionSolvedCount} / {sentenceLab.totalExercises}
            </div>
          </div>
        </div>
      </section>

      {/* 2-Zone Sandbox Layout: Exercise Rail + Interactive Stage */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Right Rail (RTL): Sentence Curriculum Selector */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between px-2 pb-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-slate-700">جمل المختبر (٨ جمل متدرجة)</span>
            <Layers className="w-4 h-4 text-[#0F5C5C]" />
          </div>

          <div className="space-y-1.5 max-h-[460px] overflow-y-auto">
            {sentenceLab.exercises.map((ex, idx) => {
              const isActive = idx === selectedExIdx;
              const bothDone = ex.roleTaggingSolved && ex.inflectionSolved;
              return (
                <button
                  key={ex.code}
                  type="button"
                  onClick={() => handleSelectExercise(idx)}
                  className={`w-full text-right p-3 rounded-lg border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0F5C5C]/5 border-[#0F5C5C]'
                      : 'bg-white border-slate-200/80 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                    <span>
                      {ex.microSkillTag} · {ex.difficulty}
                    </span>
                    {bothDone ? (
                      <span className="text-[#15803D] font-semibold">مكتمل ✓</span>
                    ) : ex.roleTaggingSolved || ex.inflectionSolved ? (
                      <span className="text-[#0369A1] font-medium">نصف مكتمل</span>
                    ) : null}
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{ex.sentenceDisplay}</div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">{ex.titleAr}</div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Interactive Stage */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs font-medium text-[#0F5C5C]">
                {exercise.microSkillTag} · {exercise.difficulty}
              </p>
              <h3 className="font-display text-lg font-bold text-slate-900">{exercise.titleAr}</h3>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => handleSwitchMode('role_tagging')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  labMode === 'role_tagging'
                    ? 'bg-white text-[#0F5C5C] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ١. تفكيك وتلوين الجملة
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('inflection_marking')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  labMode === 'inflection_marking'
                    ? 'bg-white text-[#0F5C5C] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ٢. ضبط العلامة الإعرابية
              </button>
            </div>
          </div>

          {/* Prompt */}
          <p className="text-sm text-slate-700 font-medium">
            {labMode === 'role_tagging' ? exercise.promptRoleAr : exercise.promptInflectionAr}
          </p>

          {/* MODE 1: ROLE TAGGING */}
          {labMode === 'role_tagging' ? (
            <div className="space-y-6">
              {/* Role Brush Selector (Dual-coded: color + text) */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-500 block">
                  ١) اختر الوظيفة النحوية، ثم ٢) انقر على الكلمة داخل الجملة:
                </span>
                <div className="flex flex-wrap gap-2">
                  {sentenceLab.rolePalette.map((item) => {
                    const st = ROLE_STYLES[item.role];
                    const active = activeBrush === item.role;
                    return (
                      <button
                        key={item.role}
                        type="button"
                        onClick={() => setActiveBrush(item.role)}
                        className={`px-3.5 py-2 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? `${st.card} ring-2 ring-offset-1 ring-[#0F5C5C]`
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{item.labelAr}</span>
                        <span className="text-[11px] font-normal opacity-80 mr-1.5">
                          ({item.hintAr})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Arabic Sentence Canvas */}
              <div className="p-6 sm:p-8 rounded-2xl bg-[#F7F9FA] border border-slate-200 flex flex-wrap items-center justify-center gap-4">
                {exercise.tokens.map((tok) => {
                  const assigned = tokenRoles[tok.index];
                  const st = assigned ? ROLE_STYLES[assigned] : null;
                  const resultToken =
                    feedback?.mode === 'role_tagging'
                      ? feedback.evaluation.tokenResults.find((t) => t.index === tok.index)
                      : null;

                  return (
                    <button
                      key={tok.index}
                      type="button"
                      onClick={() => handleTokenClick(tok.index)}
                      className={`min-w-[104px] px-5 py-4 rounded-xl border-2 text-center transition-all cursor-pointer ${
                        st
                          ? st.card
                          : 'bg-white border-dashed border-slate-300 hover:border-[#0F5C5C] text-slate-900'
                      }`}
                    >
                      <div className="font-display text-2xl font-bold leading-snug">{tok.text}</div>
                      <div
                        className={`text-xs font-semibold mt-1.5 ${
                          st ? st.text : 'text-slate-400'
                        }`}
                      >
                        {st ? st.labelAr : 'انقر للتحديد'}
                      </div>
                      {resultToken && !resultToken.matched && resultToken.expectedRole !== 'other' && (
                        <div className="text-[11px] text-rose-700 font-semibold mt-1">
                          الصواب: {ROLE_STYLES[resultToken.expectedRole].labelAr}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* MODE 2: INFLECTION MARKING */
            <div className="space-y-6">
              {/* Sentence Display with Highlighted Target Word */}
              <div className="p-6 sm:p-8 rounded-2xl bg-[#F7F9FA] border border-slate-200 flex flex-wrap items-center justify-center gap-3">
                {exercise.tokens.map((tok) => {
                  const isTarget = tok.index === exercise.inflectionTarget.tokenIndex;
                  const markMeta = selectedMark
                    ? sentenceLab.inflectionMarks.find((m) => m.code === selectedMark)
                    : null;

                  return (
                    <div
                      key={tok.index}
                      className={`px-4 py-3 rounded-xl border text-center ${
                        isTarget
                          ? 'bg-white border-2 border-[#0F5C5C] text-slate-950'
                          : 'bg-transparent border-transparent text-slate-700'
                      }`}
                    >
                      <div className="font-display text-2xl font-bold">
                        {isTarget ? exercise.inflectionTarget.wordUnmarked : tok.text}
                      </div>
                      {isTarget && (
                        <div className="text-xs font-semibold text-[#0F5C5C] mt-1">
                          {markMeta
                            ? `العلامة المختارة: ${markMeta.labelAr}`
                            : 'اختر العلامة الإعرابية من الأسفل'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Inflection Mark Palette */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {sentenceLab.inflectionMarks.map((mark) => {
                  const isSelected = selectedMark === mark.code;
                  return (
                    <button
                      key={mark.code}
                      type="button"
                      onClick={() => {
                        setSelectedMark(mark.code);
                        setFeedback(null);
                      }}
                      className={`p-3.5 rounded-xl border text-right transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F5C5C]/5 border-[#0F5C5C] text-slate-900'
                          : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-bold">{mark.labelAr}</span>
                        <span className="font-display text-lg font-bold text-[#0F5C5C]">
                          {mark.symbol}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">{mark.usageAr}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
              {error}
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTokenRoles({});
                  setSelectedMark(null);
                  setFeedback(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {labMode === 'role_tagging' ? (
                  <Eraser className="w-3.5 h-3.5" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>مسح الاختيار</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGrade()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{submitting ? 'جاري التحقق...' : 'تحقق من الإعراب'}</span>
              </button>
            </div>
          </div>

          {/* Instant Server-Verified Feedback */}
          {feedback && (
            <div
              className={`p-4 rounded-xl border space-y-2 ${
                feedback.evaluation.isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {feedback.evaluation.isCorrect ? (
                    <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                  ) : (
                    <XCircle className="w-5 h-5 text-[#B45309]" />
                  )}
                  <span>
                    {feedback.evaluation.isCorrect
                      ? 'أحسنت! إعراب وتفكيك دقيق ١٠٠٪'
                      : `دقّتك ${feedback.evaluation.scoreAwarded}% — راجع الملاحظة الإعرابية أدناه`}
                  </span>
                </div>

                {feedback.evaluation.isCorrect && selectedExIdx < sentenceLab.exercises.length - 1 && (
                  <button
                    type="button"
                    onClick={() => handleSelectExercise(selectedExIdx + 1)}
                    className="px-3 py-1 text-xs font-semibold bg-white border border-emerald-300 text-emerald-800 rounded-lg hover:bg-emerald-100 cursor-pointer"
                  >
                    الجملة التالية ←
                  </button>
                )}
              </div>

              {feedback.mode === 'role_tagging' ? (
                <p className="text-sm leading-relaxed">{feedback.evaluation.ruleSummaryAr}</p>
              ) : (
                <div className="text-sm space-y-1">
                  <p className="font-semibold">
                    الضبط الصحيح: {feedback.evaluation.wordMarked} —{' '}
                    {feedback.evaluation.grammaticalCaseAr}
                  </p>
                  <p className="leading-relaxed">{feedback.evaluation.explanationAr}</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
