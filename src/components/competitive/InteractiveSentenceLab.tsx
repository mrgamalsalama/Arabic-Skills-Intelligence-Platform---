import { useEffect, useMemo, useState } from 'react';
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
import type {
  InflectionMarkCode,
  SentenceGrammaticalRole,
} from '../../shared/competitiveFeatures.ts';

interface InteractiveSentenceLabProps {
  organizationId?: number | null;
  sentenceLab: MasterySuiteOverviewDto['sentenceLab'];
  onRefreshOverview: () => void;
}

const ROLE_STYLES: Record<
  SentenceGrammaticalRole,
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
    labelAr: 'جار ومجرور / إضافة',
  },
  nasikh: {
    card: 'bg-rose-50 border-rose-400 text-rose-950',
    text: 'text-rose-700',
    labelAr: 'ناسخ',
  },
  mubtada: {
    card: 'bg-teal-50 border-teal-500 text-teal-950',
    text: 'text-teal-700',
    labelAr: 'مبتدأ / اسم ناسخ',
  },
  khabar: {
    card: 'bg-indigo-50 border-indigo-400 text-indigo-950',
    text: 'text-indigo-700',
    labelAr: 'خبر',
  },
  modifier: {
    card: 'bg-orange-50 border-orange-400 text-orange-950',
    text: 'text-orange-700',
    labelAr: 'نعت / حال',
  },
  spelling_target: {
    card: 'bg-emerald-50 border-emerald-500 text-emerald-950',
    text: 'text-emerald-700',
    labelAr: 'كلمة إملائية مستهدفة',
  },
  noun_word: {
    card: 'bg-teal-50 border-teal-500 text-teal-950',
    text: 'text-teal-700',
    labelAr: 'اسم',
  },
  particle: {
    card: 'bg-violet-50 border-violet-400 text-violet-950',
    text: 'text-violet-700',
    labelAr: 'حرف',
  },
  naib_fail: {
    card: 'bg-emerald-50 border-emerald-500 text-emerald-950',
    text: 'text-emerald-700',
    labelAr: 'نائب فاعل',
  },
  morph_target: {
    card: 'bg-indigo-50 border-indigo-500 text-indigo-950',
    text: 'text-indigo-700',
    labelAr: 'كلمة صرفية مستهدفة',
  },
  complement: {
    card: 'bg-amber-50 border-amber-500 text-amber-950',
    text: 'text-amber-800',
    labelAr: 'مكمّل منصوب',
  },
  follower: {
    card: 'bg-indigo-50 border-indigo-500 text-indigo-950',
    text: 'text-indigo-700',
    labelAr: 'تابع',
  },
  tamyiz_nida: {
    card: 'bg-rose-50 border-rose-400 text-rose-950',
    text: 'text-rose-700',
    labelAr: 'تمييز / منادى / مستثنى',
  },
  rhetoric_target: {
    card: 'bg-purple-50 border-purple-500 text-purple-950',
    text: 'text-purple-700',
    labelAr: 'موضع بلاغي',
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
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [selectedCode, setSelectedCode] = useState<string>(
    sentenceLab.exercises[0]?.code ?? 'SLAB-01'
  );
  const [labMode, setLabMode] = useState<'role_tagging' | 'inflection_marking'>('role_tagging');
  const [activeBrush, setActiveBrush] = useState<SentenceGrammaticalRole>('subject');
  const [tokenRoles, setTokenRoles] = useState<Record<number, SentenceGrammaticalRole>>({});
  const [selectedMark, setSelectedMark] = useState<InflectionMarkCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<SentenceLabSubmitResponseDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unitGroups = useMemo(() => {
    const map = new Map<
      string,
      { unitCode: string; unitTitleAr: string; total: number; solvedBoth: number }
    >();
    for (const ex of sentenceLab.exercises) {
      const done = ex.roleTaggingSolved && ex.inflectionSolved ? 1 : 0;
      const existing = map.get(ex.unitCode);
      if (existing) {
        existing.total += 1;
        existing.solvedBoth += done;
      } else {
        map.set(ex.unitCode, {
          unitCode: ex.unitCode,
          unitTitleAr: ex.unitTitleAr,
          total: 1,
          solvedBoth: done,
        });
      }
    }
    return Array.from(map.values());
  }, [sentenceLab.exercises]);

  const filteredExercises = useMemo(() => {
    if (unitFilter === 'all') return sentenceLab.exercises;
    return sentenceLab.exercises.filter((ex) => ex.unitCode === unitFilter);
  }, [sentenceLab.exercises, unitFilter]);

  const selectedFilteredIdx = useMemo(() => {
    const idx = filteredExercises.findIndex((ex) => ex.code === selectedCode);
    return idx >= 0 ? idx : 0;
  }, [filteredExercises, selectedCode]);

  const exercise = filteredExercises[selectedFilteredIdx] ?? sentenceLab.exercises[0];

  // Ensure activeBrush stays valid for the currently selected exercise
  useEffect(() => {
    if (!exercise) return;
    if (!exercise.relevantRoles.includes(activeBrush)) {
      setActiveBrush(exercise.relevantRoles[0] ?? 'subject');
    }
  }, [exercise, activeBrush]);

  const visibleRolePalette = useMemo(() => {
    if (!exercise) return sentenceLab.rolePalette;
    return sentenceLab.rolePalette.filter((item) => exercise.relevantRoles.includes(item.role));
  }, [sentenceLab.rolePalette, exercise]);

  const visibleMarks = useMemo(() => {
    if (!exercise) return sentenceLab.inflectionMarks;
    return sentenceLab.inflectionMarks.filter((m) => m.category === exercise.labCategory);
  }, [sentenceLab.inflectionMarks, exercise]);

  const isSpellingExercise = exercise
    ? exercise.labCategory === 'spelling_hamza' ||
      exercise.labCategory === 'spelling_taa' ||
      exercise.labCategory === 'spelling_wasl' ||
      exercise.labCategory === 'spelling_alif' ||
      exercise.labCategory === 'spelling_tarqim'
    : false;
  const isMorphologyExercise = exercise
    ? exercise.labCategory === 'morphology_mizan' ||
      exercise.labCategory === 'morphology_verb_type' ||
      exercise.labCategory === 'morphology_mushtaq' ||
      exercise.labCategory === 'morphology_masadir'
    : false;
  const isRhetoricExercise = exercise
    ? exercise.labCategory === 'rhetoric_bayan' ||
      exercise.labCategory === 'rhetoric_maani' ||
      exercise.labCategory === 'rhetoric_badi'
    : false;

  const handleSelectUnitFilter = (nextUnitCode: string) => {
    setUnitFilter(nextUnitCode);
    const nextList =
      nextUnitCode === 'all'
        ? sentenceLab.exercises
        : sentenceLab.exercises.filter((ex) => ex.unitCode === nextUnitCode);
    const first = nextList[0];
    if (first) {
      setSelectedCode(first.code);
      setActiveBrush(first.relevantRoles[0] ?? 'subject');
    }
    setTokenRoles({});
    setSelectedMark(null);
    setFeedback(null);
    setError(null);
  };

  const handleSelectExercise = (code: string) => {
    const target = sentenceLab.exercises.find((ex) => ex.code === code);
    setSelectedCode(code);
    if (target) {
      setActiveBrush(target.relevantRoles[0] ?? 'subject');
    }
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
        const payloadRoles: Record<string, SentenceGrammaticalRole> = {};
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
          setError(
            isSpellingExercise
              ? 'اختر الرسم الإملائي أو علامة الترقيم الصحيحة أولًا.'
              : isMorphologyExercise
              ? 'اختر الوزن أو التصنيف الصرفي الصحيح للكلمة المظلّلة أولًا.'
              : isRhetoricExercise
              ? 'اختر الصورة أو الأسلوب أو المحسّن البلاغي الصحيح أولًا.'
              : 'اختر العلامة الإعرابية المناسبة للكلمة المظلّلة أولًا.'
          );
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

  const nextExerciseInList = filteredExercises[selectedFilteredIdx + 1] ?? null;

  return (
    <div className="space-y-5">
      {/* Header & Overall Mastery Telemetry */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#0F5C5C] tabular-nums">
            مختبر الإعراب والإملاء والصرف والبلاغة التفاعلي · يشمل {unitGroups.length} وحدة منهجية (
            {sentenceLab.totalExercises} تمرينًا)
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            تفكيك الجملة العربية وضبط علاماتها الإعرابية والإملائية والصرفية والبلاغية مباشرةً
          </h2>
          <p className="text-sm text-slate-600">
            اختر الوحدة التدريبية ثم لوّن الوظائف النحوية أو حدّد المواضع الإملائية والصرفية
            والبلاغية مباشرةً داخل الجملة، وانتقل إلى ضبط العلامة أو الرسم أو اللون البلاغي الدقيق.
          </p>
        </div>

        <div className="flex items-center gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
          <div>
            <div className="text-xs text-slate-500">تفكيك وتحديد الجمل</div>
            <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums">
              {sentenceLab.roleSolvedCount} / {sentenceLab.totalExercises}
            </div>
          </div>
          <div className="w-px h-8 bg-slate-200" />
          <div>
            <div className="text-xs text-slate-500">ضبط العلامة والرسم</div>
            <div className="font-display text-xl font-bold text-[#15803D] tabular-nums">
              {sentenceLab.inflectionSolvedCount} / {sentenceLab.totalExercises}
            </div>
          </div>
        </div>
      </section>

      {/* Unit Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => handleSelectUnitFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer tabular-nums ${
            unitFilter === 'all'
              ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          جميع الوحدات ({sentenceLab.exercises.length})
        </button>

        {unitGroups.map((ug) => {
          const isActive = unitFilter === ug.unitCode;
          return (
            <button
              key={ug.unitCode}
              type="button"
              onClick={() => handleSelectUnitFilter(ug.unitCode)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer tabular-nums ${
                isActive
                  ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {ug.unitTitleAr} ({ug.solvedBoth}/{ug.total})
            </button>
          );
        })}
      </div>

      {/* 2-Zone Sandbox Layout: Exercise Rail + Interactive Stage */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Right Rail (RTL): Sentence Curriculum Selector */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between px-2 pb-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-slate-700 tabular-nums">
              جمل المختبر ({filteredExercises.length} جملة)
            </span>
            <Layers className="w-4 h-4 text-[#0F5C5C]" />
          </div>

          <div className="space-y-1.5 max-h-[500px] overflow-y-auto">
            {filteredExercises.map((ex) => {
              const isActive = ex.code === exercise.code;
              const bothDone = ex.roleTaggingSolved && ex.inflectionSolved;
              return (
                <button
                  key={ex.code}
                  type="button"
                  onClick={() => handleSelectExercise(ex.code)}
                  className={`w-full text-right p-3 rounded-lg border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0F5C5C]/5 border-[#0F5C5C]'
                      : 'bg-white border-slate-200/80 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                    <span className="truncate">
                      {ex.microSkillTag} · {ex.unitTitleAr} · {ex.difficulty}
                    </span>
                    {bothDone ? (
                      <span className="text-[#15803D] font-semibold shrink-0">مكتمل ✓</span>
                    ) : ex.roleTaggingSolved || ex.inflectionSolved ? (
                      <span className="text-[#0369A1] font-medium shrink-0">نصف مكتمل</span>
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
                {exercise.unitTitleAr} · {exercise.microSkillTag} · {exercise.difficulty}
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
                {isSpellingExercise
                  ? '١. تحديد الموضع الإملائي'
                  : isMorphologyExercise
                  ? '١. تحديد الكلمة الصرفية'
                  : isRhetoricExercise
                  ? '١. تحديد الموضع البلاغي'
                  : '١. تفكيك وتلوين الجملة'}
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
                {isSpellingExercise
                  ? '٢. اختيار الرسم والترقيم الصحيح'
                  : isMorphologyExercise
                  ? '٢. اختيار الوزن والتصنيف الصرفي'
                  : isRhetoricExercise
                  ? '٢. تحديد اللون والأسلوب البلاغي'
                  : '٢. ضبط العلامة الإعرابية'}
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
              {/* Contextual Role Brush Selector */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-500 block">
                  {isSpellingExercise || isMorphologyExercise || isRhetoricExercise
                    ? 'انقر مباشرةً على الكلمات المستهدفة داخل الجملة لتمييزها:'
                    : '١) اختر الوظيفة النحوية، ثم ٢) انقر على الكلمة داخل الجملة:'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {visibleRolePalette.map((item) => {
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
            /* MODE 2: INFLECTION OR SPELLING MARKING */
            <div className="space-y-6">
              {/* Sentence Display with Highlighted Target Word */}
              <div className="p-6 sm:p-8 rounded-2xl bg-[#F7F9FA] border border-slate-200 flex flex-wrap items-center justify-center gap-3">
                {exercise.tokens.map((tok) => {
                  const isTarget = tok.index === exercise.inflectionTarget.tokenIndex;
                  const markMeta = selectedMark
                    ? visibleMarks.find((m) => m.code === selectedMark)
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
                            ? `الاختيار: ${markMeta.labelAr}`
                            : isSpellingExercise
                            ? 'اختر الرسم الإملائي أو الترقيم الصحيح من الأسفل'
                            : isMorphologyExercise
                            ? 'اختر التصنيف والوزن الصرفي من الأسفل'
                            : isRhetoricExercise
                            ? 'اختر الصورة أو الأسلوب البلاغي من الأسفل'
                            : 'اختر العلامة الإعرابية من الأسفل'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Contextual Mark Palette (Grammar OR Hamza OR Taa/Haa) */}
              <div
                className={`grid gap-3 ${
                  visibleMarks.length <= 4
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                {visibleMarks.map((mark) => {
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
            <div
              role="alert"
              className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm"
            >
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
                <span>
                  {submitting
                    ? 'جاري التحقق...'
                    : isSpellingExercise
                    ? 'تحقق من الرسم الإملائي'
                    : isMorphologyExercise
                    ? 'تحقق من التحليل الصرفي'
                    : isRhetoricExercise
                    ? 'تحقق من التحليل البلاغي'
                    : 'تحقق من الإعراب'}
                </span>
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
                      ? isSpellingExercise
                        ? 'أحسنت! تحديد ورسم إملائي دقيق ١٠٠٪'
                        : isMorphologyExercise
                        ? 'أحسنت! تحليل ووزن صرفي دقيق ١٠٠٪'
                        : isRhetoricExercise
                        ? 'أحسنت! تذوق وتحليل بلاغي دقيق ١٠٠٪'
                        : 'أحسنت! إعراب وتفكيك دقيق ١٠٠٪'
                      : `دقّتك ${feedback.evaluation.scoreAwarded}% — راجع القاعدة اللغوية أدناه`}
                  </span>
                </div>

                {feedback.evaluation.isCorrect && nextExerciseInList && (
                  <button
                    type="button"
                    onClick={() => handleSelectExercise(nextExerciseInList.code)}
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
                    {isSpellingExercise
                      ? 'الرسم الصحيح:'
                      : isMorphologyExercise
                      ? 'التصنيف الصرفي الصحيح:'
                      : isRhetoricExercise
                      ? 'التحليل البلاغي الصحيح:'
                      : 'الضبط الصحيح:'}{' '}
                    {feedback.evaluation.wordMarked} — {feedback.evaluation.grammaticalCaseAr}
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
