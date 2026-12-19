import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type { GrammarTier, TrackType } from '../../shared/skills.ts';

interface CreateSkillUnitModalProps {
  organizationId: number | null;
  canPublishDirectly: boolean;
  subjects: Array<{ code: string; nameAr: string }>;
  onClose: () => void;
  onCreated: (publishedDirectly: boolean) => void;
}

interface DraftMicroSkill {
  microSkillTag: string;
  title: string;
  description: string;
  isUnitMasteryExam: boolean;
}

export function CreateSkillUnitModal({
  organizationId,
  canPublishDirectly,
  subjects,
  onClose,
  onCreated,
}: CreateSkillUnitModalProps) {
  const [subjectCode, setSubjectCode] = useState('GR');
  const [unitCode, setUnitCode] = useState('GR-UNIT-NEW');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [trackType, setTrackType] = useState<TrackType>('graded_grammar');
  const [grammarTier, setGrammarTier] = useState<GrammarTier>('intermediate');
  const [minGrade, setMinGrade] = useState(4);
  const [maxGrade, setMaxGrade] = useState(9);
  const [microSkills, setMicroSkills] = useState<DraftMicroSkill[]>([
    {
      microSkillTag: 'م-1',
      title: '',
      description: '',
      isUnitMasteryExam: false,
    },
    {
      microSkillTag: 'م-2',
      title: 'اختبار إتقان الوحدة',
      description: 'اختبار مختلط شامل لا يحدد نوع المهارة مسبقًا لقياس الإتقان المستقل.',
      isUnitMasteryExam: true,
    },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddMicro = () => {
    if (microSkills.length >= 16) return;
    const insertIndex = Math.max(0, microSkills.length - 1);
    const nextItem: DraftMicroSkill = {
      microSkillTag: `م-${insertIndex + 1}`,
      title: '',
      description: '',
      isUnitMasteryExam: false,
    };
    const updated = [...microSkills];
    updated.splice(insertIndex, 0, nextItem);
    setMicroSkills(updated);
  };

  const handleRemoveMicro = (idx: number) => {
    if (microSkills.length <= 2) return;
    setMicroSkills(microSkills.filter((_, i) => i !== idx));
  };

  const handleUpdateMicro = (idx: number, patch: Partial<DraftMicroSkill>) => {
    setMicroSkills((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiClient.createSkillUnit({
        organizationId,
        subjectCode,
        unitCode,
        title,
        subtitle,
        description,
        trackType,
        grammarTier: trackType === 'graded_grammar' ? grammarTier : null,
        minGrade,
        maxGrade,
        microSkills,
      });
      onCreated(res.unit.publishStatus === 'published');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء الوحدة المهارية.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-unit-title"
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="create-unit-title" className="font-display text-base font-bold text-slate-900">
            إنشاء وحدة مهارية جديدة بمهاراتها المصغّرة
          </h2>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {!canPublishDirectly && (
            <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-xs">
              ستُحفظ الوحدة الجديدة كـ <strong>مسوّدة بانتظار اعتماد المشرف الأكاديمي</strong> قبل
              إتاحتها للطلاب، ما لم يمنحك المشرف أو مدير المدرسة صلاحية النشر المباشر.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs"
            >
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">المجال اللغوي</label>
              <select
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.nameAr} ({s.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                رمز الوحدة الفريد (إنجليزي)
              </label>
              <input
                type="text"
                dir="ltr"
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value.toUpperCase())}
                placeholder="GR-UNIT-MAFOOL"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                required
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">عنوان الوحدة</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: وحدة المفعول به"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">العنوان الفرعي</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="ست مهارات من التعرّف إلى اختبار الإتقان"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">وصف الوحدة</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="وصف تربوي مختصر لهدف الوحدة وتدرّج مهاراتها المصغّرة..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">المسار</label>
              <select
                value={trackType}
                onChange={(e) => setTrackType(e.target.value as TrackType)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="graded_grammar">النحو المتدرج</option>
                <option value="micro_skills">المهارات الدقيقة</option>
                <option value="linguistic_foundations">بناء الملكات</option>
              </select>
            </div>
            {trackType === 'graded_grammar' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">المستوى</label>
                <select
                  value={grammarTier}
                  onChange={(e) => setGrammarTier(e.target.value as GrammarTier)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="foundational">تأسيسي</option>
                  <option value="intermediate">متوسط</option>
                  <option value="advanced">متقدم</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">من الصف</label>
              <input
                type="number"
                min={1}
                max={12}
                value={minGrade}
                onChange={(e) => setMinGrade(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">إلى الصف</label>
              <input
                type="number"
                min={1}
                max={12}
                value={maxGrade}
                onChange={(e) => setMaxGrade(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          {/* Micro-Skills Builder List */}
          <div className="pt-2 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                المهارات المصغّرة المتسلسلة ({microSkills.length})
              </span>
              <button
                type="button"
                onClick={handleAddMicro}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مهارة مصغّرة</span>
              </button>
            </div>

            <div className="space-y-3">
              {microSkills.map((ms, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={ms.microSkillTag}
                        onChange={(e) => handleUpdateMicro(idx, { microSkillTag: e.target.value })}
                        placeholder="ف-1"
                        className="w-16 px-2 py-1.5 text-xs font-semibold text-center border border-slate-300 rounded-md bg-white"
                        required
                      />
                      <input
                        type="text"
                        value={ms.title}
                        onChange={(e) => handleUpdateMicro(idx, { title: e.target.value })}
                        placeholder="عنوان المهارة المصغّرة"
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        required
                      />
                    </div>
                    {microSkills.length > 2 && (
                      <button
                        type="button"
                        aria-label="حذف المهارة"
                        onClick={() => handleRemoveMicro(idx)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={ms.description}
                    onChange={(e) => handleUpdateMicro(idx, { description: e.target.value })}
                    placeholder="وصف مختصر لما يتقنه الطالب في هذه المهارة المصغّرة"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    required
                  />

                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ms.isUnitMasteryExam}
                      onChange={(e) =>
                        handleUpdateMicro(idx, { isUnitMasteryExam: e.target.checked })
                      }
                    />
                    <span>اختبار إتقان شامل ومختلط للوحدة (يسحب أسئلة من جميع مهارات الوحدة دون تلميحات)</span>
                  </label>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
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
              className="px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submitting
                ? 'جاري الحفظ...'
                : canPublishDirectly
                ? 'اعتماد ونشر الوحدة'
                : 'إرسال الوحدة للاعتماد'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
