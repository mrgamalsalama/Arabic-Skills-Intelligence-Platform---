import { useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type {
  AssignmentSummaryDto,
  SkillSummaryDto,
  TeacherClassroomOptionDto,
} from '../../shared/types.ts';

interface AssignmentComposerModalProps {
  organizationId: number;
  classrooms: TeacherClassroomOptionDto[];
  skills: SkillSummaryDto[];
  defaultClassroomId?: number | null;
  defaultSkillId?: number | null;
  onClose: () => void;
  onCreated: (assignment: AssignmentSummaryDto) => void;
}

export function AssignmentComposerModal({
  organizationId,
  classrooms,
  skills,
  defaultClassroomId,
  defaultSkillId,
  onClose,
  onCreated,
}: AssignmentComposerModalProps) {
  const publishedSkills = skills.filter((s) => s.publishStatus === 'published');
  const initialSkill =
    publishedSkills.find((s) => s.id === defaultSkillId) ?? publishedSkills[0] ?? null;

  const [classroomId, setClassroomId] = useState<number>(
    defaultClassroomId ?? classrooms[0]?.id ?? 0
  );
  const [skillId, setSkillId] = useState<number>(initialSkill?.id ?? 0);
  const [title, setTitle] = useState<string>(
    initialSkill ? `تدريب مهاري: ${initialSkill.title}` : ''
  );
  const [instructions, setInstructions] = useState<string>('');
  const [targetMasteryScore, setTargetMasteryScore] = useState<number>(85);
  const [dueDate, setDueDate] = useState<string>('');
  const [status, setStatus] = useState<'active' | 'draft'>('active');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSkillChange = (nextId: number) => {
    setSkillId(nextId);
    const chosen = publishedSkills.find((s) => s.id === nextId);
    if (chosen && (!title.trim() || title.startsWith('تدريب مهاري:'))) {
      setTitle(`تدريب مهاري: ${chosen.title}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classroomId || !skillId || !title.trim()) {
      setError('يرجى اختيار الفصل والمهارة وكتابة عنوان الواجب.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.createAssignment(organizationId, {
        classroomId,
        skillId,
        title: title.trim(),
        instructions: instructions.trim() || null,
        targetMasteryScore,
        dueAt: dueDate ? new Date(`${dueDate}T23:59:00`).toISOString() : null,
        status,
      });
      onCreated(res.assignment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء الواجب المهاري.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              إنشاء واجب مهاري جديد للفصل
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يُربط الواجب بمهارة عربية محددة ويتزامن تلقائيًا مع تدريب الطالب وإتقانه.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="assign-classroom"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                الفصل الدراسي المستهدف
              </label>
              <select
                id="assign-classroom"
                required
                value={classroomId}
                onChange={(e) => setClassroomId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (الصف {c.gradeLevel} · {c.studentCount} طالب)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="assign-skill"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                المهارة اللغوية المستهدفة
              </label>
              <select
                id="assign-skill"
                required
                value={skillId}
                onChange={(e) => handleSkillChange(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {publishedSkills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.skillCode} — {sk.title} ({sk.questionCount} أسئلة)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="assign-title"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              عنوان الواجب
            </label>
            <input
              id="assign-title"
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: إتقان التمييز بين التاء المربوطة والهاء"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label
              htmlFor="assign-instructions"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              توجيهات المعلم للطلاب (اختياري)
            </label>
            <textarea
              id="assign-instructions"
              rows={3}
              maxLength={1000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="اكتب إرشادًا تربويًا واضحًا قبل بدء التدريب التكيفي..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg resize-none"
            />
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="assign-target"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                نسبة الإتقان المستهدفة (%)
              </label>
              <input
                id="assign-target"
                type="number"
                min={50}
                max={100}
                step={5}
                value={targetMasteryScore}
                onChange={(e) => setTargetMasteryScore(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="assign-due"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                تاريخ الاستحقاق (اختياري)
              </label>
              <input
                id="assign-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="assign-status"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                حالة النشر
              </label>
              <select
                id="assign-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'draft')}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="active">نشط للطلاب فورًا</option>
                <option value="draft">حفظ كمسودة</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || classrooms.length === 0 || publishedSkills.length === 0}
              className="px-5 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {submitting ? 'جاري الحفظ...' : 'نشر الواجب المهاري'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
