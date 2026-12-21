import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Eye,
  GitFork,
  RotateCcw,
  Sparkles,
  Trees,
} from 'lucide-react';
import {
  apiClient,
  type MorphologyCatalogResponseDto,
  type MorphologyExerciseClientDto,
  type MorphologySubmitResponseDto,
} from '../../lib/apiClient.ts';
import { SAALTUMUNIHA_LETTERS } from '../../shared/arabicMorphology.ts';

interface ArabicMorphologyLabProps {
  organizationId: number | null;
  onLaunchSkillPractice?: (skillId: number, sessionType: 'practice' | 'remediation') => void;
}

const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = {
  1: 'المستوى ١ · مزيد بحرف أو حرفين',
  2: 'المستوى ٢ · مصادر وأفعال مزيدة',
  3: 'المستوى ٣ · السداسي والاشتقاق المتقدم',
};

export function ArabicMorphologyLab({
  organizationId,
  onLaunchSkillPractice,
}: ArabicMorphologyLabProps) {
  const [catalog, setCatalog] = useState<MorphologyCatalogResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'challenge' | 'explorer'>('challenge');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [selectedRootKey, setSelectedRootKey] = useState<string>('كتب');

  // Challenge form state
  const [rootSlots, setRootSlots] = useState<[string, string, string]>(['', '', '']);
  const [selectedPattern, setSelectedPattern] = useState<string>('');
  const [selectedExtraLetters, setSelectedExtraLetters] = useState<string[]>([]);
  const [showMeaningHint, setShowMeaningHint] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<MorphologySubmitResponseDto | null>(null);

  const slotRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listMorphologyExercises();
      setCatalog(data);
      setSelectedExerciseId((prev) => {
        if (prev && data.exercises.some((e) => e.id === prev)) return prev;
        const firstUnsolved = data.exercises.find((e) => !e.solved);
        return firstUnsolved?.id ?? data.exercises[0]?.id ?? null;
      });
      if (data.rootFamilies.length > 0) {
        setSelectedRootKey((prev) =>
          data.rootFamilies.some((f) => f.rootKey === prev)
            ? prev
            : data.rootFamilies[0].rootKey
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل مختبر الجذور والميزان الصرفي.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const filteredExercises = useMemo(() => {
    if (!catalog) return [];
    if (difficultyFilter === 'all') return catalog.exercises;
    return catalog.exercises.filter((e) => e.difficultyLevel === difficultyFilter);
  }, [catalog, difficultyFilter]);

  const activeExercise: MorphologyExerciseClientDto | null = useMemo(() => {
    if (!catalog) return null;
    return (
      catalog.exercises.find((e) => e.id === selectedExerciseId) ??
      filteredExercises[0] ??
      catalog.exercises[0] ??
      null
    );
  }, [catalog, selectedExerciseId, filteredExercises]);

  const resetExerciseInputs = useCallback(() => {
    setRootSlots(['', '', '']);
    setSelectedPattern('');
    setSelectedExtraLetters([]);
    setShowMeaningHint(false);
    setSubmitError(null);
    setResult(null);
  }, []);

  const handleSelectExercise = (id: string) => {
    setSelectedExerciseId(id);
    resetExerciseInputs();
  };

  const handleSlotChange = (index: 0 | 1 | 2, rawValue: string) => {
    const cleaned = rawValue.replace(/[^\u0621-\u064A]/g, '');
    if (cleaned.length >= 3 && index === 0) {
      // Allow pasting a 3-letter Arabic root directly into the first box
      const chars = Array.from(cleaned);
      setRootSlots([chars[0] ?? '', chars[1] ?? '', chars[2] ?? '']);
      slotRefs[2].current?.focus();
      return;
    }
    const char = Array.from(cleaned).slice(-1)[0] ?? '';
    setRootSlots((prev) => {
      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
      next[index] = char;
      return next;
    });
    if (char && index < 2) {
      slotRefs[index + 1].current?.focus();
    }
  };

  const handleSlotKeyDown = (index: 0 | 1 | 2, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !rootSlots[index] && index > 0) {
      slotRefs[index - 1].current?.focus();
    }
  };

  const toggleExtraLetter = (letter: string) => {
    setSelectedExtraLetters((prev) =>
      prev.includes(letter) ? prev.filter((l) => l !== letter) : [...prev, letter]
    );
  };

  const handleSubmit = async () => {
    if (!activeExercise) return;
    const joinedRoot = rootSlots.join('').trim();
    if (joinedRoot.length < 3) {
      setSubmitError('يرجى إدخال أحرف الجذر الثلاثي الثلاثة (ف - ع - ل) قبل التصحيح.');
      return;
    }
    if (!selectedPattern) {
      setSubmitError('يرجى اختيار الميزان الصرفي المناسب للكلمة.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiClient.submitMorphologyAttempt(activeExercise.id, {
        organizationId,
        submittedRoot: joinedRoot,
        submittedPattern: selectedPattern,
        submittedExtraLetters: selectedExtraLetters,
      });
      setResult(res);
      // Refresh catalog stats quietly so sidebar checkmarks & solved counts stay accurate
      const updatedCatalog = await apiClient.listMorphologyExercises();
      setCatalog(updatedCatalog);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'تعذّر تصحيح المحاولة الصرفية.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextExercise = () => {
    if (!catalog || !activeExercise) return;
    const list = filteredExercises.length > 0 ? filteredExercises : catalog.exercises;
    const currentIdx = list.findIndex((e) => e.id === activeExercise.id);
    const nextItem = list[(currentIdx + 1) % list.length];
    if (nextItem) {
      handleSelectExercise(nextItem.id);
    }
  };

  const activeExplorerFamily = useMemo(() => {
    if (!catalog) return null;
    return (
      catalog.rootFamilies.find((f) => f.rootKey === selectedRootKey) ??
      catalog.rootFamilies[0] ??
      null
    );
  }, [catalog, selectedRootKey]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-16 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 h-96 bg-white border border-slate-200 rounded-2xl animate-pulse" />
          <div className="lg:col-span-4 h-96 bg-white border border-slate-200 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !catalog) {
    return (
      <div
        role="alert"
        className="p-6 bg-white border border-amber-200 rounded-xl text-center space-y-3"
      >
        <AlertCircle className="w-7 h-7 text-[#B45309] mx-auto" />
        <p className="text-sm font-medium text-slate-800">
          {error ?? 'تعذّر تحميل بيانات مختبر الجذور الصرفي.'}
        </p>
        <button
          type="button"
          onClick={() => void loadCatalog()}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Lab Top Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitFork className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              مختبر الجذور والميزان الصرفي التفاعلي
            </h2>
          </div>
          <p className="text-xs text-slate-600 mt-1 tabular-nums">
            أُتقِنت{' '}
            <strong className="text-[#15803D]">{catalog.summary.solvedCount}</strong> /{' '}
            {catalog.summary.totalExercises} كلمة · متوسط الدرجة:{' '}
            <strong className="text-slate-900">{catalog.summary.averageBestScore}%</strong> · ٦
            جذور ثلاثية وشجرات مشتقات
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#F7F9FA] border border-slate-200 rounded-lg self-start md:self-auto">
          <button
            type="button"
            onClick={() => setMode('challenge')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'challenge'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>تحدّي التفكيك الصرفي</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('explorer')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'explorer'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Trees className="w-3.5 h-3.5" />
            <span>مستكشف شجرة المشتقات</span>
          </button>
        </div>
      </div>

      {mode === 'explorer' ? (
        /* MODE 2: FREE ROOT DERIVATIVE FAMILY EXPLORER */
        <section className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900">
                اختر جذرًا ثلاثيًا لاستكشاف شبكة مشتقاته في اللغة العربية
              </h3>
              <span className="text-xs text-slate-500">
                كل جذر ثلاثي (ف - ع - ل) يولّد أسماء فاعل ومفعول ومكان ومصادر وأفعالًا مزيدة
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {catalog.rootFamilies.map((fam) => {
                const isSelected = fam.rootKey === activeExplorerFamily?.rootKey;
                return (
                  <button
                    key={fam.rootKey}
                    type="button"
                    onClick={() => setSelectedRootKey(fam.rootKey)}
                    className={`p-3 rounded-xl border text-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                        : 'bg-[#F7F9FA] border-slate-200 text-slate-800 hover:border-[#0F5C5C]'
                    }`}
                  >
                    <div className="font-display text-lg font-bold tracking-wider">
                      {fam.rootDisplay}
                    </div>
                    <div
                      className={`text-[11px] mt-1 tabular-nums ${
                        isSelected ? 'text-teal-100' : 'text-slate-500'
                      }`}
                    >
                      أُتقِن {fam.solvedWordsCount} / {fam.totalWordsCount}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeExplorerFamily && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
              {/* Root Trunk Node */}
              <div className="flex flex-col items-center text-center space-y-2">
                <span className="text-xs font-medium text-[#0F5C5C]">
                  الجذر الثلاثي الأصل · يقابل (ف - ع - ل)
                </span>
                <div className="px-8 py-4 rounded-2xl bg-[#0F5C5C] text-white font-display text-3xl font-bold tracking-widest">
                  {activeExplorerFamily.rootDisplay}
                </div>
                <div className="w-px h-6 bg-slate-300" aria-hidden="true" />
              </div>

              {/* 5 Derivative Branches */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                {activeExplorerFamily.derivatives.map((node) => (
                  <div
                    key={node.word}
                    className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 flex flex-col justify-between space-y-2.5"
                  >
                    <div className="space-y-1">
                      <div className="font-display text-2xl font-bold text-slate-900">
                        {node.word}
                      </div>
                      <div className="text-xs font-semibold text-[#0F5C5C]">
                        الوزن: {node.patternAr}
                      </div>
                      <div className="text-[11px] font-medium text-[#B45309]">
                        {node.roleAr}
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-200">
                      {node.meaningAr}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* MODE 1: INTERACTIVE MORPHOLOGICAL DECONSTRUCTION STUDIO (65/35) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Primary Workspace Canvas (65% -> 8 cols) */}
          <div className="lg:col-span-8 space-y-5">
            {activeExercise && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
                {/* Word Stage Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-[#0F5C5C]">
                      {DIFFICULTY_LABELS[activeExercise.difficultyLevel]}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span>رمز التمرين: {activeExercise.id}</span>
                    {activeExercise.solved && (
                      <>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>متقَن</span>
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMeaningHint((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{showMeaningHint ? 'إخفاء السياق والمعنى' : 'إظهار المعنى في السياق'}</span>
                  </button>
                </div>

                {/* Central Focused Word Stage */}
                <div className="bg-[#F7F9FA] border border-slate-200 rounded-2xl px-6 py-7 text-center space-y-3">
                  <p className="text-xs text-slate-500">
                    حلّل الكلمة التالية إلى جذرها الثلاثي، وميزانها الصرفي، وحروف الزيادة فيها
                  </p>
                  <div className="font-display text-4xl sm:text-5xl font-bold text-slate-900 leading-relaxed">
                    {activeExercise.vocalizedWord}
                  </div>
                  <p className="text-sm text-slate-700 leading-8 max-w-xl mx-auto">
                    «{activeExercise.exampleSentenceAr}»
                  </p>
                  {showMeaningHint && (
                    <div className="pt-2 text-xs text-[#0F5C5C] font-medium">
                      المعنى: {activeExercise.meaningAr} · النوع: {activeExercise.derivationTypeAr}
                    </div>
                  )}
                </div>

                {/* Step 1: 3-Slot Root Extractor (ف - ع - ل) */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label className="text-sm font-bold text-slate-900">
                      ١. استخرج الجذر الثلاثي (الأحرف الأصلية الثلاثة)
                    </label>
                    <span className="text-[11px] text-slate-500">٤٠ نقطة</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 max-w-md">
                    {(['ف الكلمة', 'ع الكلمة', 'ل الكلمة'] as const).map((slotLabel, idx) => {
                      const slotIndex = idx as 0 | 1 | 2;
                      return (
                        <div key={slotLabel} className="space-y-1 text-center">
                          <input
                            ref={slotRefs[slotIndex]}
                            type="text"
                            inputMode="text"
                            dir="rtl"
                            maxLength={3}
                            aria-label={`حرف الجذر ${slotLabel}`}
                            value={rootSlots[slotIndex]}
                            onChange={(e) => handleSlotChange(slotIndex, e.target.value)}
                            onKeyDown={(e) => handleSlotKeyDown(slotIndex, e)}
                            placeholder="ـ"
                            className="w-full h-14 text-center font-display text-2xl font-bold text-slate-900 bg-white border-2 border-slate-300 focus:border-[#0F5C5C] focus:outline-none rounded-xl transition-colors"
                          />
                          <div className="text-[11px] font-medium text-slate-500">{slotLabel}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: Morphological Pattern Selection */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      ٢. اختر الميزان الصرفي الدقيق للكلمة
                    </span>
                    <span className="text-[11px] text-slate-500">٤٠ نقطة</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {activeExercise.patternOptions.map((pat) => {
                      const isPicked = selectedPattern === pat;
                      return (
                        <button
                          key={pat}
                          type="button"
                          onClick={() => setSelectedPattern(pat)}
                          className={`py-3 px-3 rounded-xl border font-display text-lg font-bold transition-colors cursor-pointer ${
                            isPicked
                              ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                              : 'bg-white border-slate-300 text-slate-800 hover:border-[#0F5C5C] hover:bg-teal-50/40'
                          }`}
                        >
                          {pat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 3: Augmentation Letters (سألتمونيها) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      ٣. حدّد حروف الزيادة المضافة إلى الجذر (من حروف «سألتمونيها»)
                    </span>
                    <div className="flex items-center gap-3 text-[11px]">
                      <span className="text-slate-500">٢٠ نقطة</span>
                      <button
                        type="button"
                        onClick={() => setSelectedExtraLetters([])}
                        className="text-[#0F5C5C] font-semibold hover:underline cursor-pointer"
                      >
                        مسح (كلمة مجردة)
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SAALTUMUNIHA_LETTERS.map((letter) => {
                      const active = selectedExtraLetters.includes(letter);
                      return (
                        <button
                          key={letter}
                          type="button"
                          onClick={() => toggleExtraLetter(letter)}
                          aria-pressed={active}
                          className={`w-11 h-11 rounded-xl border font-display text-lg font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#B45309] border-[#B45309] text-white'
                              : 'bg-white border-slate-300 text-slate-800 hover:border-[#B45309]'
                          }`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-500">
                    الحروف المختارة حاليًا:{' '}
                    <strong className="text-slate-800">
                      {selectedExtraLetters.length > 0
                        ? selectedExtraLetters.join(' ، ')
                        : 'لا توجد حروف زيادة مختارة'}
                    </strong>
                  </p>
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium"
                  >
                    {submitError}
                  </div>
                )}

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmit()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{submitting ? 'جاري التحقق...' : 'تصحيح التحليل الصرفي'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={resetExerciseInputs}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextExercise}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0F5C5C] hover:bg-teal-50 rounded-lg cursor-pointer"
                  >
                    <span>الكلمة التالية</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </section>
            )}

            {/* Instant Morphological Anatomy & Unlocked Root Family Tree */}
            {result && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    {result.evaluation.scorePercent === 100 ? (
                      <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0" />
                    ) : (
                      <AlertCircle className="w-6 h-6 text-[#B45309] shrink-0" />
                    )}
                    <div>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {result.evaluation.scorePercent === 100
                          ? `إتقان صرفي كامل لكلمة «${result.vocalizedWord}»`
                          : `نتيجة التحليل الصرفي لكلمة «${result.vocalizedWord}»`}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        الجذر الصحيح: <strong>({result.evaluation.expectedRootDisplay})</strong> ·
                        الوزن: <strong>{result.evaluation.expectedPattern}</strong> ·{' '}
                        {result.derivationTypeAr}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`font-display text-2xl font-bold tabular-nums ${
                      result.evaluation.scorePercent === 100
                        ? 'text-[#15803D]'
                        : result.evaluation.scorePercent >= 60
                        ? 'text-[#B45309]'
                        : 'text-[#BE123C]'
                    }`}
                  >
                    {result.evaluation.scorePercent}%
                  </div>
                </div>

                {/* Letter-by-Letter Anatomy Strip */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-700">
                    التشريح الصرفي لحروف الكلمة (حروف الجذر مقابل حروف الزيادة)
                  </h4>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {result.evaluation.morphologicalBreakdown.map((cell, idx) => (
                      <div
                        key={`${cell.letter}-${idx}`}
                        className={`min-w-[60px] px-3 py-2.5 rounded-xl border text-center ${
                          cell.isRootLetter
                            ? 'bg-teal-50/70 border-[#0F5C5C]/40'
                            : 'bg-amber-50/80 border-amber-300'
                        }`}
                      >
                        <div className="font-display text-2xl font-bold text-slate-900">
                          {cell.letter}
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-1 ${
                            cell.isRootLetter ? 'text-[#0F5C5C]' : 'text-[#B45309]'
                          }`}
                        >
                          {cell.isRootLetter ? `أصلي (${cell.scaleSlotAr})` : 'حرف زائد'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3-Dimension Feedback */}
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {result.evaluation.feedbackItemsAr.map((fb) => (
                    <div
                      key={fb.dimensionAr}
                      className="p-3.5 bg-white flex items-start gap-2.5 text-xs"
                    >
                      {fb.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-bold text-slate-900">{fb.dimensionAr}: </span>
                        <span className="text-slate-700 leading-relaxed">{fb.messageAr}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Unlocked Root Family Tree */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Trees className="w-4 h-4 text-[#0F5C5C]" />
                      <span>
                        شجرة مشتقات الجذر ({result.evaluation.expectedRootDisplay})
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      ٥ مشتقات مترابطة المعنى
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    {result.rootFamily.map((node) => (
                      <div
                        key={node.word}
                        className="p-3 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-1"
                      >
                        <div className="font-display text-lg font-bold text-slate-900">
                          {node.word}
                        </div>
                        <div className="text-[11px] font-semibold text-[#0F5C5C]">
                          {node.patternAr}
                        </div>
                        <div className="text-[11px] text-slate-500">{node.roleAr}</div>
                        <p className="text-[11px] text-slate-600 leading-relaxed pt-1">
                          {node.meaningAr}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {result.evaluation.scorePercent < 100 &&
                  result.recommendedSkillId &&
                  onLaunchSkillPractice && (
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-slate-600">
                        لتعزيز هذه القاعدة الصرفية، يمكنك التدرب مباشرة على مهارة «
                        {result.recommendedSkillTitle}».
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchSkillPractice(result.recommendedSkillId!, 'practice')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>تدريب مهاري داعم</span>
                      </button>
                    </div>
                  )}
              </section>
            )}
          </div>

          {/* Side Exercise Deck & Scale Reference (35% -> 4 cols) */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Compact Scale Legend */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="font-display text-sm font-bold text-slate-900">
                قاعدة الميزان الصرفي السريعة
              </h3>
              <ul className="text-xs text-slate-600 space-y-1.5 leading-relaxed">
                <li>
                  • تقابل أحرف الجذر الثلاثي الأصلي حروف الميزان:{' '}
                  <strong className="text-[#0F5C5C]">ف - ع - ل</strong> بالترتيب.
                </li>
                <li>
                  • حروف الزيادة العشرة مجموعة في كلمة:{' '}
                  <strong className="text-[#B45309]">سألتمونيها</strong>، وتنزل في الميزان كما هي.
                </li>
                <li>
                  • مثال: <strong>مَكْتُوب</strong> ← الجذر (ك - ت - ب) + الزيادة (م، و) ={' '}
                  <strong>مَفْعُول</strong>.
                </li>
              </ul>
            </div>

            {/* Word List Selector */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    تمارين الكلمات ({filteredExercises.length})
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {catalog.summary.solvedCount} / {catalog.summary.totalExercises}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { key: 'all', label: 'الكل' },
                      { key: 1, label: 'م ١' },
                      { key: 2, label: 'م ٢' },
                      { key: 3, label: 'م ٣' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={String(opt.key)}
                      type="button"
                      onClick={() => setDifficultyFilter(opt.key)}
                      className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                        difficultyFilter === opt.key
                          ? 'bg-[#0F5C5C] text-white'
                          : 'bg-[#F7F9FA] text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
                {filteredExercises.map((ex) => {
                  const isCurrent = ex.id === activeExercise?.id;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => handleSelectExercise(ex.id)}
                      className={`w-full px-4 py-3 text-right flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isCurrent ? 'bg-teal-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-display text-base font-bold text-slate-900">
                          {ex.vocalizedWord}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          المستوى {ex.difficultyLevel} · {ex.derivationTypeAr}
                        </div>
                      </div>

                      <div className="shrink-0 text-left tabular-nums">
                        {ex.solved ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>100%</span>
                          </span>
                        ) : ex.bestScore !== null ? (
                          <span className="text-xs font-semibold text-[#B45309]">
                            {ex.bestScore}%
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">جديد</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
