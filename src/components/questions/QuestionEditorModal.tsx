import { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  ERROR_TYPES,
  ERROR_TYPE_LABELS,
  GRADE_BANDS,
  GRADE_BAND_LABELS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  type ErrorType,
  type GradeBand,
  type QuestionType,
} from '../../shared/questions.ts';
import type { SkillUnitDto } from '../../shared/skillUnits.ts';
import type { QuestionDto, SkillSummaryDto } from '../../shared/types.ts';

interface QuestionEditorModalProps {
  units?: SkillUnitDto[];
  skills: SkillSummaryDto[];
  existingQuestion: QuestionDto | null;
  defaultUnitId?: number;
  defaultSkillId?: number;
  onClose: () => void;
  onSaved: (question: QuestionDto) => void;
}

interface OptionDraft {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType: string;
  feedbackText: string;
}

interface MatchingPairDraft {
  leftKey: string;
  leftText: string;
  rightKey: string;
  rightText: string;
}

interface ClassificationItemDraft {
  itemKey: string;
  text: string;
  categoryKey: string;
}

interface RubricCriterionDraft {
  name: string;
  description: string;
  maxPoints: number;
  keywordsText: string;
}

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

function buildInitialOptions(q: QuestionDto | null, type: QuestionType): OptionDraft[] {
  if (q && q.options.length > 0) {
    return q.options.map((o) => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      isCorrect: o.isCorrect,
      distractorErrorType: o.distractorErrorType ?? '',
      feedbackText: o.feedbackText ?? '',
    }));
  }
  if (type === 'true_false') {
    return [
      { optionKey: 'TRUE', optionText: 'صحيحة', isCorrect: true, distractorErrorType: '', feedbackText: '' },
      { optionKey: 'FALSE', optionText: 'خاطئة', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: '' },
    ];
  }
  if (type === 'ordering') {
    return [
      { optionKey: '1', optionText: '', isCorrect: false, distractorErrorType: '', feedbackText: '' },
      { optionKey: '2', optionText: '', isCorrect: false, distractorErrorType: '', feedbackText: '' },
      { optionKey: '3', optionText: '', isCorrect: false, distractorErrorType: '', feedbackText: '' },
    ];
  }
  return [
    { optionKey: 'A', optionText: '', isCorrect: true, distractorErrorType: '', feedbackText: '' },
    { optionKey: 'B', optionText: '', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: '' },
    { optionKey: 'C', optionText: '', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: '' },
    { optionKey: 'D', optionText: '', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: '' },
  ];
}

export function QuestionEditorModal({
  units = [],
  skills,
  existingQuestion,
  defaultUnitId,
  defaultSkillId,
  onClose,
  onSaved,
}: QuestionEditorModalProps) {
  const isEditing = existingQuestion !== null;
  const initialType = (existingQuestion?.questionType as QuestionType) ?? 'mcq';

  const initialUnitId =
    existingQuestion?.unitId ??
    defaultUnitId ??
    (defaultSkillId ? skills.find((s) => s.id === defaultSkillId)?.unitId ?? 0 : 0);

  const [selectedUnitId, setSelectedUnitId] = useState<number>(initialUnitId ?? 0);

  const visibleSkills = useMemo(() => {
    if (!selectedUnitId || isEditing) return skills;
    const filtered = skills.filter((s) => s.unitId === selectedUnitId);
    return filtered.length > 0 ? filtered : skills;
  }, [skills, selectedUnitId, isEditing]);

  const [skillId, setSkillId] = useState<number>(
    existingQuestion?.skillId ??
      defaultSkillId ??
      (initialUnitId
        ? skills.find((s) => s.unitId === initialUnitId)?.id ?? skills[0]?.id ?? 0
        : skills[0]?.id ?? 0)
  );
  const [questionType, setQuestionType] = useState<QuestionType>(initialType);
  const [questionText, setQuestionText] = useState(existingQuestion?.questionText ?? '');
  const [difficultyLevel, setDifficultyLevel] = useState<number>(
    existingQuestion?.difficultyLevel ?? 2
  );
  const [gradeBand, setGradeBand] = useState<GradeBand>(
    (existingQuestion?.gradeBand as GradeBand) ?? '4-6'
  );
  const [expectedTimeSec, setExpectedTimeSec] = useState<number>(
    existingQuestion?.expectedTimeSec ?? 45
  );
  const [expectedErrorType, setExpectedErrorType] = useState<string>(
    existingQuestion?.expectedErrorType ?? 'concept_misunderstanding'
  );
  const [explanation, setExplanation] = useState(existingQuestion?.explanation ?? '');
  const [rationaleCorrect, setRationaleCorrect] = useState(
    existingQuestion?.rationaleCorrect ?? ''
  );
  const [hintsText, setHintsText] = useState((existingQuestion?.hints ?? []).join('\n'));
  const [wrongReasonsText, setWrongReasonsText] = useState(
    (existingQuestion?.commonWrongReasons ?? []).join('\n')
  );
  const [aiGenerated, setAiGenerated] = useState<boolean>(
    existingQuestion?.aiGenerated ?? false
  );

  // Type-specific state
  const [options, setOptions] = useState<OptionDraft[]>(() =>
    buildInitialOptions(existingQuestion, initialType)
  );

  // fill_blank
  const [acceptedAnswersText, setAcceptedAnswersText] = useState<string>(() => {
    const raw = existingQuestion?.answerKeyJson?.acceptedAnswers;
    return Array.isArray(raw) ? raw.map(String).join('\n') : '';
  });
  const [strictOrthography, setStrictOrthography] = useState<boolean>(() =>
    Boolean(existingQuestion?.answerKeyJson?.strictOrthography)
  );

  // matching
  const [matchingPairs, setMatchingPairs] = useState<MatchingPairDraft[]>(() => {
    const ak = existingQuestion?.answerKeyJson;
    if (
      ak &&
      Array.isArray(ak.leftItems) &&
      Array.isArray(ak.rightItems) &&
      ak.correctPairs &&
      typeof ak.correctPairs === 'object'
    ) {
      const rightMap = new Map(
        (ak.rightItems as Array<{ key: string; text: string }>).map((r) => [r.key, r.text])
      );
      const cp = ak.correctPairs as Record<string, string>;
      return (ak.leftItems as Array<{ key: string; text: string }>).map((l, idx) => {
        const rk = cp[l.key] ?? `R${idx + 1}`;
        return {
          leftKey: l.key,
          leftText: l.text,
          rightKey: rk,
          rightText: rightMap.get(rk) ?? '',
        };
      });
    }
    return [
      { leftKey: 'L1', leftText: '', rightKey: 'R1', rightText: '' },
      { leftKey: 'L2', leftText: '', rightKey: 'R2', rightText: '' },
      { leftKey: 'L3', leftText: '', rightKey: 'R3', rightText: '' },
    ];
  });

  // classification
  const [classCategories, setClassCategories] = useState<Array<{ key: string; label: string }>>(
    () => {
      const ak = existingQuestion?.answerKeyJson;
      if (ak && Array.isArray(ak.categories)) {
        return ak.categories as Array<{ key: string; label: string }>;
      }
      return [
        { key: 'C1', label: 'الفئة الأولى' },
        { key: 'C2', label: 'الفئة الثانية' },
      ];
    }
  );
  const [classItems, setClassItems] = useState<ClassificationItemDraft[]>(() => {
    const ak = existingQuestion?.answerKeyJson;
    if (ak && Array.isArray(ak.items) && ak.correctCategories && typeof ak.correctCategories === 'object') {
      const cc = ak.correctCategories as Record<string, string>;
      return (ak.items as Array<{ key: string; text: string }>).map((it) => ({
        itemKey: it.key,
        text: it.text,
        categoryKey: cc[it.key] ?? 'C1',
      }));
    }
    return [
      { itemKey: 'I1', text: '', categoryKey: 'C1' },
      { itemKey: 'I2', text: '', categoryKey: 'C2' },
    ];
  });

  // open-ended + rubric
  const [modelAnswer, setModelAnswer] = useState<string>(() =>
    String(existingQuestion?.answerKeyJson?.modelAnswer ?? '')
  );
  const [passingScore, setPassingScore] = useState<number>(() =>
    Number(existingQuestion?.rubricJson?.passingScore ?? 70)
  );
  const [requiresHumanReview, setRequiresHumanReview] = useState<boolean>(() =>
    existingQuestion?.rubricJson
      ? Boolean(existingQuestion.rubricJson.requiresHumanReview)
      : initialType === 'free_writing'
  );
  const [rubricCriteria, setRubricCriteria] = useState<RubricCriterionDraft[]>(() => {
    const raw = existingQuestion?.rubricJson?.criteria;
    if (Array.isArray(raw) && raw.length > 0) {
      return (raw as Array<{ name: string; description: string; maxPoints: number; keywords?: string[] }>).map(
        (c) => ({
          name: c.name,
          description: c.description,
          maxPoints: c.maxPoints,
          keywordsText: (c.keywords ?? []).join('، '),
        })
      );
    }
    return [
      { name: 'صحة الفكرة والمضمون اللغوي', description: 'استيفاء المطلوب بدقة لغوية', maxPoints: 50, keywordsText: '' },
      { name: 'توظيف القاعدة وسلامة التعبير', description: 'سلامة التركيب والإملاء والتدليل', maxPoints: 50, keywordsText: '' },
    ];
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOptionType =
    questionType === 'mcq' || questionType === 'true_false' || questionType === 'error_spotting';
  const isOpenEnded =
    questionType === 'short_answer' ||
    questionType === 'text_analysis' ||
    questionType === 'free_writing';

  const handleTypeChange = (nextType: QuestionType) => {
    setQuestionType(nextType);
    if (nextType === 'true_false') {
      setOptions(buildInitialOptions(null, 'true_false'));
    } else if (nextType === 'ordering') {
      setOptions(buildInitialOptions(null, 'ordering'));
    } else if (nextType === 'mcq' || nextType === 'error_spotting') {
      if (options.length < 3 || options[0]?.optionKey === 'TRUE' || options[0]?.optionKey === '1') {
        setOptions(buildInitialOptions(null, nextType));
      }
    }
    if (nextType === 'free_writing') {
      setRequiresHumanReview(true);
    }
  };

  const totalRubricPoints = useMemo(
    () => rubricCriteria.reduce((acc, c) => acc + (Number(c.maxPoints) || 0), 0),
    [rubricCriteria]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!skillId) {
      setError('يرجى اختيار المهارة المرتبطة بالسؤال.');
      return;
    }

    let answerKeyJson: Record<string, unknown> = {};
    let optionsPayload: Array<{
      optionKey: string;
      optionText: string;
      isCorrect: boolean;
      distractorErrorType?: string | null;
      feedbackText?: string | null;
      sortOrder?: number;
    }> = [];
    let rubricPayload: Record<string, unknown> | null = null;

    if (isOptionType) {
      const cleaned = options.filter((o) => o.optionText.trim().length > 0);
      if (cleaned.length < 2) {
        setError('يرجى إدخال خيارين على الأقل.');
        return;
      }
      const correctOpt = cleaned.find((o) => o.isCorrect);
      if (!correctOpt) {
        setError('يرجى تحديد الإجابة الصحيحة من بين الخيارات.');
        return;
      }
      answerKeyJson = { correctOptionKey: correctOpt.optionKey };
      optionsPayload = cleaned.map((o, idx) => ({
        optionKey: o.optionKey,
        optionText: o.optionText.trim(),
        isCorrect: o.isCorrect,
        distractorErrorType: o.isCorrect ? null : o.distractorErrorType || null,
        feedbackText: o.feedbackText.trim() || null,
        sortOrder: idx + 1,
      }));
    } else if (questionType === 'fill_blank') {
      const accepted = acceptedAnswersText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (accepted.length === 0) {
        setError('يرجى كتابة إجابة معتمدة واحدة على الأقل لإكمال الفراغ.');
        return;
      }
      answerKeyJson = {
        acceptedAnswers: accepted,
        strictOrthography,
      };
    } else if (questionType === 'ordering') {
      const cleaned = options.filter((o) => o.optionText.trim().length > 0);
      if (cleaned.length < 2) {
        setError('يرجى إدخال عنصرين على الأقل للترتيب.');
        return;
      }
      answerKeyJson = { correctOrder: cleaned.map((o) => o.optionKey) };
      optionsPayload = cleaned.map((o, idx) => ({
        optionKey: o.optionKey,
        optionText: o.optionText.trim(),
        isCorrect: false,
        sortOrder: idx + 1,
      }));
    } else if (questionType === 'matching') {
      const cleaned = matchingPairs.filter(
        (p) => p.leftText.trim().length > 0 && p.rightText.trim().length > 0
      );
      if (cleaned.length < 2) {
        setError('يرجى إدخال زوجين على الأقل لسؤال التوصيل.');
        return;
      }
      const correctPairs: Record<string, string> = {};
      for (const p of cleaned) {
        correctPairs[p.leftKey] = p.rightKey;
      }
      answerKeyJson = {
        leftItems: cleaned.map((p) => ({ key: p.leftKey, text: p.leftText.trim() })),
        rightItems: cleaned.map((p) => ({ key: p.rightKey, text: p.rightText.trim() })),
        correctPairs,
      };
    } else if (questionType === 'classification') {
      const cleanedCats = classCategories.filter((c) => c.label.trim().length > 0);
      const cleanedItems = classItems.filter((i) => i.text.trim().length > 0);
      if (cleanedCats.length < 2 || cleanedItems.length < 2) {
        setError('يلزم وجود فئتين وعنصرين على الأقل لسؤال التصنيف.');
        return;
      }
      const correctCategories: Record<string, string> = {};
      for (const it of cleanedItems) {
        correctCategories[it.itemKey] = it.categoryKey;
      }
      answerKeyJson = {
        categories: cleanedCats.map((c) => ({ key: c.key, label: c.label.trim() })),
        items: cleanedItems.map((i) => ({ key: i.itemKey, text: i.text.trim() })),
        correctCategories,
      };
    } else if (isOpenEnded) {
      const cleanedCriteria = rubricCriteria
        .filter((c) => c.name.trim().length > 0)
        .map((c) => ({
          name: c.name.trim(),
          description: c.description.trim() || c.name.trim(),
          maxPoints: Math.max(1, Number(c.maxPoints) || 10),
          keywords: c.keywordsText
            .split(/[،,\n]/)
            .map((k) => k.trim())
            .filter(Boolean),
        }));
      if (cleanedCriteria.length === 0) {
        setError('يرجى تحديد معيار واحد على الأقل في جدول معايير التصحيح (Rubric).');
        return;
      }
      answerKeyJson = { modelAnswer: modelAnswer.trim() };
      rubricPayload = {
        maxScore: cleanedCriteria.reduce((acc, c) => acc + c.maxPoints, 0),
        passingScore,
        requiresHumanReview: questionType === 'free_writing' ? true : requiresHumanReview,
        criteria: cleanedCriteria,
      };
    }

    const hints = hintsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const commonWrongReasons = wrongReasonsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      if (isEditing && existingQuestion) {
        const res = await apiClient.updateQuestion(existingQuestion.id, {
          questionText,
          difficultyLevel,
          answerKeyJson,
          explanation,
          rationaleCorrect: rationaleCorrect.trim() || null,
          commonWrongReasons,
          expectedErrorType: (expectedErrorType as ErrorType) || null,
          hints,
          expectedTimeSec,
          gradeBand,
          rubricJson: rubricPayload,
          options: optionsPayload,
        });
        onSaved(res.question);
      } else {
        const res = await apiClient.createQuestion({
          skillId,
          questionText,
          questionType,
          difficultyLevel,
          answerKeyJson,
          explanation,
          rationaleCorrect: rationaleCorrect.trim() || null,
          commonWrongReasons,
          expectedErrorType: (expectedErrorType as ErrorType) || null,
          hints,
          expectedTimeSec,
          gradeBand,
          rubricJson: rubricPayload,
          aiGenerated,
          options: optionsPayload,
        });
        onSaved(res.question);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ السؤال.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-editor-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="question-editor-title" className="font-display text-lg font-bold text-slate-900">
              {isEditing ? `تعديل السؤال #${existingQuestion.id}` : 'إضافة سؤال جديد إلى بنك الأسئلة'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isEditing
                ? 'سيتم تحديث نسخة السؤال تلقائيًا في حال كان منشورًا.'
                : 'يُحفظ كل سؤال جديد بحالة «بانتظار المراجعة البشرية» ومسودة لحين اعتماده تربويًا.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق النافذة"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {error && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
              {error}
            </div>
          )}

          {/* Core Classification Row */}
          {!isEditing && units.length > 0 && (
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                الوحدة الدراسية (لتصفية مهارات الوحدة)
              </label>
              <select
                value={selectedUnitId}
                onChange={(e) => {
                  const nextUnitId = Number(e.target.value);
                  setSelectedUnitId(nextUnitId);
                  if (nextUnitId > 0) {
                    const firstInUnit = skills.find((s) => s.unitId === nextUnitId);
                    if (firstInUnit) setSkillId(firstInUnit.id);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value={0}>جميع المهارات (عرض شامل بدون تقييد بوحدة)</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.subjectNameAr} — {u.title} ({u.totalMicroSkillsCount} مهارات)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">المهارة المرتبطة *</label>
              <select
                required
                disabled={isEditing}
                value={skillId}
                onChange={(e) => setSkillId(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {visibleSkills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.microSkillTag ? `${sk.microSkillTag} · ` : ''}
                    {sk.skillCode} — {sk.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">نوع السؤال *</label>
              <select
                required
                disabled={isEditing}
                value={questionType}
                onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t].labelAr}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {QUESTION_TYPE_LABELS[questionType].hintAr}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">مستوى الصعوبة (١–٥)</label>
              <select
                value={difficultyLevel}
                onChange={(e) => setDifficultyLevel(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    مستوى {lvl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">الفئة الصفية</label>
              <select
                value={gradeBand}
                onChange={(e) => setGradeBand(e.target.value as GradeBand)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {GRADE_BANDS.map((gb) => (
                  <option key={gb} value={gb}>
                    {GRADE_BAND_LABELS[gb]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">الوقت المتوقع (ثانية)</label>
              <input
                type="number"
                min={10}
                max={900}
                value={expectedTimeSec}
                onChange={(e) => setExpectedTimeSec(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">الخطأ المتوقع</label>
              <select
                value={expectedErrorType}
                onChange={(e) => setExpectedErrorType(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {ERROR_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {ERROR_TYPE_LABELS[et]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Question Stem */}
          <div>
            <label className="block font-medium text-slate-700 mb-1.5">نص السؤال *</label>
            <textarea
              required
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="اكتب نص السؤال بوضوح وبالتشكيل اللازم عند الحاجة..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg leading-relaxed"
            />
          </div>

          {/* Type-specific Answer Key Builder */}
          <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
            <div className="font-semibold text-slate-900">
              مفتاح الإجابة المعتمد ({QUESTION_TYPE_LABELS[questionType].labelAr})
            </div>

            {/* MCQ / True-False / Error Spotting */}
            {isOptionType && (
              <div className="space-y-2.5">
                {options.map((opt, idx) => (
                  <div
                    key={opt.optionKey}
                    className="p-3 bg-white border border-slate-200 rounded-lg space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correct-option"
                        checked={opt.isCorrect}
                        onChange={() =>
                          setOptions((prev) =>
                            prev.map((item, i) => ({ ...item, isCorrect: i === idx }))
                          )
                        }
                        aria-label={`تحديد الخيار ${opt.optionKey} كإجابة صحيحة`}
                      />
                      <span className="font-mono font-semibold text-[#0F5C5C] w-10">
                        {opt.optionKey}
                      </span>
                      <input
                        type="text"
                        required
                        value={opt.optionText}
                        onChange={(e) =>
                          setOptions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, optionText: e.target.value } : item
                            )
                          )
                        }
                        placeholder="نص الخيار..."
                        className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md"
                      />
                      {questionType !== 'true_false' && options.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOptions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-slate-400 hover:text-amber-700 cursor-pointer"
                          aria-label="حذف الخيار"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2 pr-6">
                      {!opt.isCorrect && (
                        <select
                          value={opt.distractorErrorType}
                          onChange={(e) =>
                            setOptions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, distractorErrorType: e.target.value } : item
                              )
                            )
                          }
                          className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                        >
                          <option value="">نوع الخطأ المرتبط بهذا المشتِّت...</option>
                          {ERROR_TYPES.map((et) => (
                            <option key={et} value={et}>
                              {ERROR_TYPE_LABELS[et]}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={opt.feedbackText}
                        onChange={(e) =>
                          setOptions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, feedbackText: e.target.value } : item
                            )
                          )
                        }
                        placeholder={
                          opt.isCorrect
                            ? 'تعليق تعزيزي عند اختيار الإجابة الصحيحة...'
                            : 'تغذية راجعة تشخيصية عند اختيار هذا المشتِّت...'
                        }
                        className={`px-2.5 py-1.5 border border-slate-300 rounded-md ${
                          opt.isCorrect ? 'sm:col-span-2' : ''
                        }`}
                      />
                    </div>
                  </div>
                ))}

                {questionType !== 'true_false' && options.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      setOptions((prev) => [
                        ...prev,
                        {
                          optionKey: OPTION_KEYS[prev.length] ?? String(prev.length + 1),
                          optionText: '',
                          isCorrect: false,
                          distractorErrorType: 'concept_misunderstanding',
                          feedbackText: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1.5 text-[#0F5C5C] font-medium hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة خيار جديد</span>
                  </button>
                )}
              </div>
            )}

            {/* Fill Blank */}
            {questionType === 'fill_blank' && (
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    الإجابات المقبولة (إجابة في كل سطر) *
                  </label>
                  <textarea
                    rows={3}
                    value={acceptedAnswersText}
                    onChange={(e) => setAcceptedAnswersText(e.target.value)}
                    placeholder="سؤال&#10;سُؤال"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={strictOrthography}
                    onChange={(e) => setStrictOrthography(e.target.checked)}
                  />
                  <span>
                    تفعيل الصرامة الإملائية (التفريق الصارم بين الهمزات أ/إ/آ/ا والتاء المربوطة/الهاء — مناسب لمهارات الإملاء)
                  </span>
                </label>
              </div>
            )}

            {/* Ordering */}
            {questionType === 'ordering' && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">
                  أدخل العناصر بالترتيب الصحيح من الأعلى إلى الأسفل:
                </p>
                {options.map((opt, idx) => (
                  <div key={opt.optionKey} className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-500 w-6 text-center">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={opt.optionText}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, optionText: e.target.value } : item
                          )
                        )
                      }
                      placeholder={`العنصر رقم ${idx + 1} في الترتيب الصحيح...`}
                      className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-amber-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setOptions((prev) => [
                      ...prev,
                      {
                        optionKey: String(prev.length + 1),
                        optionText: '',
                        isCorrect: false,
                        distractorErrorType: '',
                        feedbackText: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 text-[#0F5C5C] font-medium hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة عنصر ترتيب</span>
                </button>
              </div>
            )}

            {/* Matching */}
            {questionType === 'matching' && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">
                  أدخل كل عنصر في العمود الأول وما يطابقه تمامًا في العمود الثاني:
                </p>
                {matchingPairs.map((pair, idx) => (
                  <div key={pair.leftKey} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={pair.leftText}
                      onChange={(e) =>
                        setMatchingPairs((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, leftText: e.target.value } : p))
                        )
                      }
                      placeholder={`العمود الأول (${idx + 1})`}
                      className="col-span-5 px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                    />
                    <span className="col-span-1 text-center text-slate-400">↔</span>
                    <input
                      type="text"
                      value={pair.rightText}
                      onChange={(e) =>
                        setMatchingPairs((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, rightText: e.target.value } : p))
                        )
                      }
                      placeholder={`المقابل الصحيح (${idx + 1})`}
                      className="col-span-5 px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                    />
                    {matchingPairs.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setMatchingPairs((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 p-1 text-slate-400 hover:text-amber-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setMatchingPairs((prev) => [
                      ...prev,
                      {
                        leftKey: `L${prev.length + 1}`,
                        leftText: '',
                        rightKey: `R${prev.length + 1}`,
                        rightText: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 text-[#0F5C5C] font-medium hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة زوج توصيل</span>
                </button>
              </div>
            )}

            {/* Classification */}
            {questionType === 'classification' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="font-medium text-slate-700">الفئات:</div>
                  <div className="flex flex-wrap gap-2">
                    {classCategories.map((cat, idx) => (
                      <input
                        key={cat.key}
                        type="text"
                        value={cat.label}
                        onChange={(e) =>
                          setClassCategories((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, label: e.target.value } : c))
                          )
                        }
                        placeholder={`فئة ${idx + 1}`}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white w-40"
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setClassCategories((prev) => [
                          ...prev,
                          { key: `C${prev.length + 1}`, label: '' },
                        ])
                      }
                      className="px-2.5 py-1.5 text-[#0F5C5C] border border-dashed border-[#0F5C5C]/40 rounded-md cursor-pointer"
                    >
                      + فئة
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="font-medium text-slate-700">العناصر وتصنيفها الصحيح:</div>
                  {classItems.map((it, idx) => (
                    <div key={it.itemKey} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={it.text}
                        onChange={(e) =>
                          setClassItems((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, text: e.target.value } : item
                            )
                          )
                        }
                        placeholder="الكلمة أو المثال..."
                        className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                      />
                      <select
                        value={it.categoryKey}
                        onChange={(e) =>
                          setClassItems((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, categoryKey: e.target.value } : item
                            )
                          )
                        }
                        className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                      >
                        {classCategories.map((cat) => (
                          <option key={cat.key} value={cat.key}>
                            {cat.label || cat.key}
                          </option>
                        ))}
                      </select>
                      {classItems.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setClassItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-amber-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setClassItems((prev) => [
                        ...prev,
                        {
                          itemKey: `I${prev.length + 1}`,
                          text: '',
                          categoryKey: classCategories[0]?.key ?? 'C1',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1.5 text-[#0F5C5C] font-medium hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة عنصر للتصنيف</span>
                  </button>
                </div>
              </div>
            )}

            {/* Open-ended Rubric Builder */}
            {isOpenEnded && (
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    الإجابة النموذجية المرجعية
                  </label>
                  <textarea
                    rows={2}
                    value={modelAnswer}
                    onChange={(e) => setModelAnswer(e.target.value)}
                    placeholder="الإجابة النموذجية التي يسترشد بها المصحّح..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={questionType === 'free_writing' ? true : requiresHumanReview}
                      disabled={questionType === 'free_writing'}
                      onChange={(e) => setRequiresHumanReview(e.target.checked)}
                    />
                    <span>إلزامية المراجعة البشرية للاعتماد النهائي</span>
                  </label>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-slate-600">درجة الاجتياز (%):</span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={passingScore}
                      onChange={(e) => setPassingScore(Number(e.target.value))}
                      className="w-16 px-2 py-1 border border-slate-300 rounded-md bg-white"
                    />
                    <span className="text-slate-500">مجموع النقاط: {totalRubricPoints}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-medium text-slate-700">معايير التصحيح (Rubric):</div>
                  {rubricCriteria.map((cr, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-white border border-slate-200 rounded-lg space-y-2"
                    >
                      <div className="grid sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={cr.name}
                          onChange={(e) =>
                            setRubricCriteria((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                            )
                          }
                          placeholder="اسم المعيار"
                          className="sm:col-span-5 px-2.5 py-1.5 border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={cr.description}
                          onChange={(e) =>
                            setRubricCriteria((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, description: e.target.value } : c
                              )
                            )
                          }
                          placeholder="وصف تحقق المعيار"
                          className="sm:col-span-5 px-2.5 py-1.5 border border-slate-300 rounded-md"
                        />
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={cr.maxPoints}
                          onChange={(e) =>
                            setRubricCriteria((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, maxPoints: Number(e.target.value) } : c
                              )
                            )
                          }
                          className="sm:col-span-2 px-2 py-1.5 border border-slate-300 rounded-md tabular-nums"
                        />
                      </div>
                      <input
                        type="text"
                        value={cr.keywordsText}
                        onChange={(e) =>
                          setRubricCriteria((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, keywordsText: e.target.value } : c
                            )
                          )
                        }
                        placeholder="كلمات مفتاحية استرشادية مفصولة بفاصلة (مثال: مكنية، إنسان، محذوف)"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRubricCriteria((prev) => [
                        ...prev,
                        { name: '', description: '', maxPoints: 25, keywordsText: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1.5 text-[#0F5C5C] font-medium hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة معيار تصحيح</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Pedagogical Explanation & Diagnostics */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                التفسير التوضيحي للإجابة *
              </label>
              <textarea
                required
                rows={3}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="اشرح القاعدة أو الدليل النصي الذي يثبت صحة الإجابة..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                تبرير الإجابة الصحيحة (القاعدة التربوية)
              </label>
              <textarea
                rows={3}
                value={rationaleCorrect}
                onChange={(e) => setRationaleCorrect(e.target.value)}
                placeholder="القاعدة العامة التي ينبغي أن يرسخها الطالب..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                التلميحات المتدرجة (تلميح في كل سطر)
              </label>
              <textarea
                rows={3}
                value={hintsText}
                onChange={(e) => setHintsText(e.target.value)}
                placeholder="تلميح أول بسيط&#10;تلميح ثانٍ يقرّب من القاعدة"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                أسباب الخطأ الشائعة (سبب في كل سطر)
              </label>
              <textarea
                rows={3}
                value={wrongReasonsText}
                onChange={(e) => setWrongReasonsText(e.target.value)}
                placeholder="الخلط بين النعت والخبر&#10;إغفال علامة النصب الفرعية"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {!isEditing && (
            <label className="flex items-center gap-2 p-3 rounded-lg bg-[#F7F9FA] border border-slate-200 text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={aiGenerated}
                onChange={(e) => setAiGenerated(e.target.checked)}
              />
              <span>
                توسيم هذا السؤال كسؤال مولّد بمساعدة الذكاء الاصطناعي (يخضع لبوابة الاعتماد البشري الإلزامية قبل النشر)
              </span>
            </label>
          )}

          {/* Footer Buttons */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {submitting ? 'جاري الحفظ...' : isEditing ? 'حفظ التعديلات' : 'حفظ وإرسال للمراجعة'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
