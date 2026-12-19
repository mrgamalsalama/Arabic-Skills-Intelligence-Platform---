import { useState } from 'react';
import { ShieldCheck, Sparkles, X } from 'lucide-react';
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
import type { QuestionDto, SkillSummaryDto } from '../../shared/types.ts';

interface AiQuestionDraftModalProps {
  organizationId: number | null;
  skills: SkillSummaryDto[];
  defaultSkillId?: number;
  onClose: () => void;
  onGenerated: (question: QuestionDto) => void;
}

export function AiQuestionDraftModal({
  organizationId,
  skills,
  defaultSkillId,
  onClose,
  onGenerated,
}: AiQuestionDraftModalProps) {
  const [skillId, setSkillId] = useState<number>(defaultSkillId ?? skills[0]?.id ?? 0);
  const [questionType, setQuestionType] = useState<AiDraftQuestionType>('mcq');
  const [difficultyLevel, setDifficultyLevel] = useState<number>(2);
  const [gradeBand, setGradeBand] = useState<GradeBand>('4-6');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillId) {
      setError('يرجى اختيار المهارة أولاً.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.generateAiQuestionDraft({
        organizationId,
        skillId,
        questionType,
        difficultyLevel,
        gradeBand,
      });
      onGenerated(res.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد مسودة السؤال.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2 text-[#0F5C5C]">
            <Sparkles className="w-4 h-4" />
            <h2 className="font-display text-base font-bold text-slate-900">
              توليد مسودة سؤال بالذكاء الاصطناعي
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F5C5C] shrink-0 mt-0.5" />
            <span>
              تُحفظ المسودة المولّدة إلزاميًا بحالة <strong>بانتظار المراجعة البشرية</strong> كمسودة
              غير منشورة، ولا تظهر لأي طالب إلا بعد مراجعتها واعتمادها يدويًا.
            </span>
          </div>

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

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="modal-draft-type" className="block text-xs font-medium text-slate-700">
                نوع السؤال
              </label>
              <select
                id="modal-draft-type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as AiDraftQuestionType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {GRADE_BANDS.map((gb) => (
                  <option key={gb} value={gb}>
                    {GRADE_BAND_LABELS[gb]}
                  </option>
                ))}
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
              disabled={busy || !skillId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{busy ? 'جاري التوليد والتدقيق...' : 'توليد وحفظ كمسودة للمراجعة'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
