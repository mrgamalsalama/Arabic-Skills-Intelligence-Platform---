import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { ERROR_TYPE_LABELS, ERROR_TYPES, type ErrorType } from '../../shared/questions.ts';
import type {
  SkillSummaryDto,
  TeacherRemediationPlanDto,
  TeacherStudentProgressRowDto,
} from '../../shared/types.ts';

interface RemediationModalProps {
  organizationId: number;
  students: TeacherStudentProgressRowDto[];
  skills: SkillSummaryDto[];
  defaultStudentId?: number | null;
  defaultSkillId?: number | null;
  onClose: () => void;
  onCreated: (plan: TeacherRemediationPlanDto) => void;
}

export function RemediationModal({
  organizationId,
  students,
  skills,
  defaultStudentId,
  defaultSkillId,
  onClose,
  onCreated,
}: RemediationModalProps) {
  const publishedSkills = skills.filter((s) => s.publishStatus === 'published');

  const [studentId, setStudentId] = useState<number>(defaultStudentId ?? students[0]?.studentId ?? 0);
  const [skillId, setSkillId] = useState<number>(defaultSkillId ?? publishedSkills[0]?.id ?? 0);
  const [prerequisiteSkillId, setPrerequisiteSkillId] = useState<string>('');
  const [triggerErrorType, setTriggerErrorType] = useState<ErrorType>('rule_application');
  const [interventionNotes, setInterventionNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, submitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !skillId) {
      setError('يرجى اختيار الطالب والمهارة المستهدفة.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.createRemediationPlan(organizationId, {
        studentId,
        skillId,
        prerequisiteSkillId: prerequisiteSkillId ? Number(prerequisiteSkillId) : null,
        triggerErrorType,
        interventionNotes: interventionNotes.trim() || null,
      });
      onCreated(res.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء الخطة العلاجية.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remediation-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2
              id="remediation-modal-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              إنشاء خطة علاجية وتأسيسية موجهة
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              تظهر الخطة للطالب بلغة مشجعة داخل مساحة التدريب وتوجّهه للمهارة السابقة عند الحاجة.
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
                htmlFor="rem-student"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                الطالب المستهدف
              </label>
              <select
                id="rem-student"
                required
                value={studentId}
                onChange={(e) => setStudentId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {students.map((st) => (
                  <option key={st.studentId} value={st.studentId}>
                    {st.fullName} ({st.classroomName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rem-error-type"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                نمط الخطأ المشخّص
              </label>
              <select
                id="rem-error-type"
                value={triggerErrorType}
                onChange={(e) => setTriggerErrorType(e.target.value as ErrorType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {ERROR_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {ERROR_TYPE_LABELS[et]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="rem-skill"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                المهارة التي تحتاج إلى دعم
              </label>
              <select
                id="rem-skill"
                required
                value={skillId}
                onChange={(e) => setSkillId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {publishedSkills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.skillCode} — {sk.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rem-prereq"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                المهارة السابقة المقترحة (اختياري)
              </label>
              <select
                id="rem-prereq"
                value={prerequisiteSkillId}
                onChange={(e) => setPrerequisiteSkillId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">بدون مهارة سابقة</option>
                {publishedSkills
                  .filter((sk) => sk.id !== skillId)
                  .map((sk) => (
                    <option key={sk.id} value={sk.id}>
                      {sk.skillCode} — {sk.title}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="rem-notes"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              توجيهات التدخل العلاجي (تظهر للطالب بلغة مشجعة)
            </label>
            <textarea
              id="rem-notes"
              rows={3}
              maxLength={1000}
              value={interventionNotes}
              onChange={(e) => setInterventionNotes(e.target.value)}
              placeholder="مثال: راجع المهارة الأساسية أولًا ثم أجب عن 4 تدريبات قصيرة بتدرّج هادئ."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg resize-none"
            />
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
              disabled={submitting || students.length === 0}
              className="px-5 py-2 text-sm font-medium text-white bg-[#B45309] hover:bg-amber-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {submitting ? 'جاري الحفظ...' : 'اعتماد الخطة العلاجية'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
}
