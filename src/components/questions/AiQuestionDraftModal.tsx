import { useMemo, useState } from 'react';
import { CheckCircle2, Layers, ShieldCheck, Sparkles, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  AI_DRAFT_QUESTION_TYPES,
  type AiDraftQuestionType,
} from '../../shared/aiTutor.ts';
import {
  GRADE_BANDS,
  GRADE_BAND_LABELS,
  QUESTION_TYPE_LABELS,
  type GradeBand,
  type QuestionType,
} from '../../shared/questions.ts';
import type { SkillUnitDto } from '../../shared/skillUnits.ts';
import type { QuestionDto, SkillSummaryDto } from '../../shared/types.ts';

interface AiQuestionDraftModalProps {
  organizationId: number | null;
  units: SkillUnitDto[];
  skills: SkillSummaryDto[];
  defaultUnitId?: number;
  defaultSkillId?: number;
  onClose: () => void;
  onGenerated: (questions: QuestionDto[]) => void;
}

export function AiQuestionDraftModal({
  organizationId,
  units,
  skills,
  defaultUnitId,
  defaultSkillId,
  onClose,
  onGenerated,
}: AiQuestionDraftModalProps) {
  const initialMode: 'unit' | 'skill' =
    defaultUnitId && !defaultSkillId ? 'unit' : 'skill';

  const [targetMode, setTargetMode] = useState<'unit' | 'skill'>(initialMode);
  const [unitId, setUnitId] = useState<number>(defaultUnitId ?? units[0]?.id ?? 0);
  const [unitMicroSkillId, setUnitMicroSkillId] = useState<number>(0); // 0 = distribute across unit
  const [skillId, setSkillId] = useState<number>(defaultSkillId ?? skills[0]?.id ?? 0);
  const [questionType, setQuestionType] = useState<AiDraftQuestionType>('mcq');
  const [difficultyLevel, setDifficultyLevel] = useState<number>(2);
  const [gradeBand, setGradeBand] = useState<GradeBand>('4-6');
  const [count, setCount] = useState<number>(1);
  const [topicHint, setTopicHint] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === unitId) ?? null,
    [units, unitId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetMode === 'skill' && !skillId) {
      setError('يرجى اختيار المهارة أولاً.');
      return;
    }
    if (targetMode === 'unit' && !unitId) {
      setError('يرجى اختيار الوحدة الدراسية أولاً.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.generateAiQuestionDraft({
        organizationId,
        skillId:
          targetMode === 'skill'
            ? skillId
            : unitMicroSkillId > 0
            ? unitMicroSkillId
            : null,
        unitId: targetMode === 'unit' ? unitId : null,
        questionType,
        difficultyLevel,
        gradeBand,
        count,
        topicHint: topicHint.trim() || null,
      });
      const createdList =
        res.questions && res.questions.length > 0 ? res.questions : [res.question];
      onGenerated(createdList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد مسودة السؤال.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-draft-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2 text-[#0F5C5C]">
            <Sparkles className="w-4 h-4" />
            <h2 id="ai-draft-modal-title" className="font-display text-base font-bold text-slate-900">
              توليد أسئلة بالذكاء الاصطناعي
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F5C5C] shrink-0 mt-0.5" />
            <span>
              تُحفظ المسودات المولّدة إلزاميًا بحالة <strong>بانتظار المراجعة البشرية</strong> كمسودة
              غير منشورة، ولا تظهر للطلاب إلا بعد اعتمادها من المشرف الأكاديمي.
            </span>
          </div>

          {/* Target mode toggle: Unit vs Skill */}
          {units.length > 0 && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTargetMode('unit')}
                className={`flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                  targetMode === 'unit'
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>توليد لوحدة دراسية</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('skill')}
                className={`flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                  targetMode === 'skill'
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>توليد لمهارة محددة</span>
              </button>
            </div>
          )}

          {targetMode === 'unit' && units.length > 0 ? (
            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="space-y-1.5">
                <label htmlFor="modal-draft-unit" className="block text-xs font-medium text-slate-700">
                  الوحدة الدراسية
                </label>
                <select
                  id="modal-draft-unit"
                  value={unitId}
                  onChange={(e) => {
                    setUnitId(Number(e.target.value));
                    setUnitMicroSkillId(0);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.subjectNameAr} — {u.title} ({u.totalMicroSkillsCount} مهارات)
                    </option>
                  ))}
                </select>
              </div>

              {selectedUnit && selectedUnit.microSkills.length > 0 && (
                <div className="space-y-1.5">
                  <label htmlFor="modal-draft-unit-skill" className="block text-xs font-medium text-slate-700">
                    المهارة الفرعية داخل الوحدة
                  </label>
                  <select
                    id="modal-draft-unit-skill"
                    value={unitMicroSkillId}
                    onChange={(e) => setUnitMicroSkillId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value={0}>توزيع تلقائي على مهارات الوحدة</option>
                    {selectedUnit.microSkills.map((ms) => (
                      <option key={ms.skillId} value={ms.skillId}>
                        {ms.microSkillTag} · {ms.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="modal-draft-skill" className="block text-xs font-medium text-slate-700">
                المهارة اللغوية
              </label>
              <select
                id="modal-draft-skill"
                value={skillId}
                onChange={(e) => setSkillId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {skills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.skillCode} — {sk.title} ({sk.subjectNameAr})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="modal-draft-type" className="block text-xs font-medium text-slate-700">
                نوع السؤال
              </label>
              <select
                id="modal-draft-type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as AiDraftQuestionType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {AI_DRAFT_QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t as QuestionType]?.labelAr ?? t}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal-draft-band" className="block text-xs font-medium text-slate-700">
                الفئة الصفية
              </label>
              <select
                id="modal-draft-band"
                value={gradeBand}
                onChange={(e) => setGradeBand(e.target.value as GradeBand)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {GRADE_BANDS.map((gb) => (
                  <option key={gb} value={gb}>
                    {GRADE_BAND_LABELS[gb]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal-draft-count" className="block text-xs font-medium text-slate-700">
                عدد المسودات
              </label>
              <select
                id="modal-draft-count"
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value={1}>سؤال واحد (١)</option>
                <option value={2}>سؤالان (٢)</option>
                <option value={3}>ثلاثة أسئلة (٣)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="modal-draft-diff" className="block text-xs font-medium text-slate-700">
              مستوى الصعوبة: <strong className="tabular-nums">{difficultyLevel} / ٥</strong>
            </label>
            <input
              id="modal-draft-diff"
              type="range"
              min={1}
              max={5}
              value={difficultyLevel}
              onChange={(e) => setDifficultyLevel(Number(e.target.value))}
              className="w-full accent-[#0F5C5C]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="modal-draft-hint" className="block text-xs font-medium text-slate-700">
              توجيه إضافي للذكاء الاصطناعي (اختياري)
            </label>
            <input
              id="modal-draft-hint"
              type="text"
              maxLength={300}
              value={topicHint}
              onChange={(e) => setTopicHint(e.target.value)}
              placeholder="مثال: استخدم أمثلة من البيئة المدرسية وركز على علامة رفع المثنى..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy || (targetMode === 'skill' ? !skillId : !unitId)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'جاري التوليد والتدقيق...'
                  : count > 1
                  ? `توليد (${count}) مسودات للمراجعة`
                  : 'توليد وحفظ كمسودة للمراجعة'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
