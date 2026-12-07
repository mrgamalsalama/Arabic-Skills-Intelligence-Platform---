import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  GitBranch,
  Link2,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  COGNITIVE_LEVEL_LABELS,
  DIFFICULTY_LABELS,
  GRAMMAR_TIER_LABELS,
  PUBLISH_STATUSES,
  PUBLISH_STATUS_LABELS,
  TRACK_LABELS,
  type CognitiveLevel,
  type GrammarTier,
  type PublishStatus,
  type TrackType,
} from '../../shared/skills.ts';
import type { SkillDetailDto, SkillSummaryDto } from '../../shared/types.ts';

interface SkillDetailDrawerProps {
  skill: SkillDetailDto;
  allSkills: SkillSummaryDto[];
  canEdit: boolean;
  canReview: boolean;
  onClose: () => void;
  onSelectSkill: (skillId: number) => void;
  onEdit: (skill: SkillDetailDto) => void;
  onUpdated: (skill: SkillDetailDto) => void;
  onOpenSkillQuestions?: (skillId: number) => void;
  onStartSkillPractice?: (skillId: number) => void;
}

export function SkillDetailDrawer({
  skill,
  allSkills,
  canEdit,
  canReview,
  onClose,
  onSelectSkill,
  onEdit,
  onUpdated,
  onOpenSkillQuestions,
  onStartSkillPractice,
}: SkillDetailDrawerProps) {
  const [selectedPrereqId, setSelectedPrereqId] = useState('');
  const [prereqStrength, setPrereqStrength] = useState<'required' | 'recommended'>('required');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const existingPrereqIds = new Set(skill.prerequisites.map((p) => p.id));
  const candidatePrereqs = allSkills.filter(
    (s) => s.id !== skill.id && !existingPrereqIds.has(s.id)
  );

  const handleStatusChange = async (nextStatus: PublishStatus) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.updateSkillStatus(skill.id, nextStatus);
      onUpdated(res.skill);
      setFeedback({
        type: 'success',
        text: `تم تحديث حالة المهارة إلى «${PUBLISH_STATUS_LABELS[nextStatus]}».`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث حالة النشر.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddPrerequisite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPrereqId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.addSkillPrerequisite(
        skill.id,
        Number(selectedPrereqId),
        prereqStrength
      );
      setSelectedPrereqId('');
      onUpdated(res.skill);
      setFeedback({ type: 'success', text: 'تم ربط المهارة السابقة والتحقق من خلو الشجرة من الحلقات.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر ربط المهارة السابقة.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePrerequisite = async (prereqId: number) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.removeSkillPrerequisite(skill.id, prereqId);
      onUpdated(res.skill);
      setFeedback({ type: 'success', text: 'تمت إزالة رابط المهارة السابقة.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إزالة المهارة السابقة.',
      });
    } finally {
      setBusy(false);
    }
  };

  const statusColor =
    skill.publishStatus === 'published'
      ? 'text-emerald-700'
      : skill.publishStatus === 'in_review'
      ? 'text-[#0369A1]'
      : 'text-amber-700';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skill-drawer-title"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-2xl bg-white h-full border-r border-slate-200 shadow-2xl flex flex-col">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
              <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                {skill.skillCode}
              </span>
              <span aria-hidden="true">·</span>
              <span>{skill.subjectNameAr}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${statusColor}`}>
                {PUBLISH_STATUS_LABELS[skill.publishStatus as PublishStatus] ?? skill.publishStatus}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">v{skill.version}</span>
            </div>
            <h2
              id="skill-drawer-title"
              className="font-display text-xl font-bold text-slate-900 leading-snug"
            >
              {skill.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onStartSkillPractice && skill.publishStatus === 'published' && skill.questionCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartSkillPractice(skill.id);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                <span>تدرّب الآن</span>
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(skill)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>تعديل</span>
              </button>
            )}
            <button
              type="button"
              aria-label="إغلاق التفاصيل"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-xs ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Editorial Review & Publishing Bar */}
          {canReview && (
            <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  سير المراجعة التربوية وحالة النشر
                </div>
                <div className="text-[11px] text-slate-500">
                  تظهر المهارة للطلاب والمعلمين فقط بعد اعتمادها بحالة «منشورة ومعتمدة».
                </div>
              </div>
              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                {PUBLISH_STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStatusChange(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      skill.publishStatus === st
                        ? 'bg-[#0F5C5C] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {PUBLISH_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Description & Key Metadata */}
          <div className="space-y-4">
            <p className="text-sm text-slate-700 leading-relaxed">{skill.description}</p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">نطاق الصفوف</div>
                <div className="font-semibold text-slate-900 tabular-nums">
                  الصفوف {skill.minGrade}–{skill.maxGrade}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">المستوى المعرفي</div>
                <div className="font-semibold text-slate-900">
                  {COGNITIVE_LEVEL_LABELS[skill.cognitiveLevel as CognitiveLevel] ??
                    skill.cognitiveLevel}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">المسار المرتبط</div>
                <div className="font-semibold text-slate-900">
                  {TRACK_LABELS[skill.trackType as TrackType]?.shortAr ?? skill.trackType}
                  {skill.grammarTier
                    ? ` (${GRAMMAR_TIER_LABELS[skill.grammarTier as GrammarTier] ?? skill.grammarTier})`
                    : ''}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                <div className="text-slate-500 mb-0.5">الأسئلة المرتبطة</div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {skill.questionCount} سؤال
                  </span>
                  {onOpenSkillQuestions && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSkillQuestions(skill.id);
                      }}
                      className="text-[11px] font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                    >
                      عرض الأسئلة
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-800">مستويات الصعوبة:</span>
              {skill.difficultyLevels.map((lvl, idx) => (
                <span key={lvl}>
                  {DIFFICULTY_LABELS[lvl] ?? lvl}
                  {idx < skill.difficultyLevels.length - 1 ? ' · ' : ''}
                </span>
              ))}
            </div>
          </div>

          {/* Explanation Content */}
          {skill.explanationContent && (
            <section className="pt-5 border-t border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-2">
                المحتوى التوضيحي والقاعدة اللغوية
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed bg-[#F7F9FA] border border-slate-200/80 rounded-lg p-4">
                {skill.explanationContent}
              </p>
            </section>
          )}

          {/* Learning Objectives & Common Errors */}
          <section className="pt-5 border-t border-slate-200 grid sm:grid-cols-2 gap-6">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-2.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                <span>الأهداف التعليمية</span>
              </h3>
              {skill.learningObjectives.length === 0 ? (
                <p className="text-xs text-slate-500">لم تُضف أهداف تفصيلية بعد.</p>
              ) : (
                <ul className="space-y-2 text-xs text-slate-700 leading-relaxed list-disc pr-4">
                  {skill.learningObjectives.map((obj, idx) => (
                    <li key={idx}>{obj}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-2.5 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                <span>الأخطاء الشائعة المستهدفة بالتشخيص</span>
              </h3>
              {skill.commonErrors.length === 0 ? (
                <p className="text-xs text-slate-500">لم تُسجل أخطاء شائعة بعد.</p>
              ) : (
                <ul className="space-y-2 text-xs text-slate-700 leading-relaxed list-disc pr-4">
                  {skill.commonErrors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Mastery Criteria */}
          <section className="pt-5 border-t border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900 mb-2">
              معايير قياس الإتقان لهذه المهارة
            </h3>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 tabular-nums">
              <span>
                حد الترشيح: <strong className="text-slate-900">{skill.masteryCriteria.minMasteryScore}%</strong>
              </span>
              <span>
                الحد الأدنى للمحاولات: <strong className="text-slate-900">{skill.masteryCriteria.minAttempts}</strong>
              </span>
              <span>
                تنوع أنماط الأسئلة: <strong className="text-slate-900">{skill.masteryCriteria.minQuestionTypes}</strong>
              </span>
              <span>
                اختبار تحقق مستقل:{' '}
                <strong className="text-emerald-700">
                  {skill.masteryCriteria.verificationRequired ? 'إلزامي' : 'اختياري'}
                </strong>
              </span>
            </div>
          </section>

          {/* Prerequisites & Dependents Graph */}
          <section className="pt-5 border-t border-slate-200 space-y-5">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[#0F5C5C]" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                شجرة المهارات السابقة واللاحقة (Prerequisites Graph)
              </h3>
            </div>

            {/* Incoming Prerequisites */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                المهارات السابقة المطلوبة قبل هذه المهارة ({skill.prerequisites.length})
              </div>
              {skill.prerequisites.length === 0 ? (
                <p className="text-xs text-slate-500">
                  هذه مهارة تأسيسية لا تشترط مهارة سابقة قبلها.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {skill.prerequisites.map((pre) => (
                    <div
                      key={pre.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSkill(pre.id)}
                        className="text-right hover:text-[#0F5C5C] flex items-center gap-2 cursor-pointer min-w-0"
                      >
                        <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums shrink-0">
                          {pre.skillCode}
                        </span>
                        <span className="font-medium text-slate-900 truncate">{pre.title}</span>
                        <span className="text-slate-400 shrink-0">
                          · {pre.strength === 'recommended' ? 'موصى بها' : 'متطلب أساسي'}
                        </span>
                      </button>

                      {canEdit && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`إزالة ${pre.skillCode}`}
                          onClick={() => void handleRemovePrerequisite(pre.id)}
                          className="p-1.5 text-slate-400 hover:text-amber-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Add Prerequisite Form (Platform Super Admin) */}
              {canEdit && (
                <form
                  onSubmit={handleAddPrerequisite}
                  className="pt-2 flex flex-col sm:flex-row gap-2"
                >
                  <select
                    aria-label="اختيار مهارة سابقة"
                    value={selectedPrereqId}
                    onChange={(e) => setSelectedPrereqId(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">— اختر مهارة سابقة لربطها —</option>
                    {candidatePrereqs.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.skillCode} — {cand.title} (الصفوف {cand.minGrade}–{cand.maxGrade})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="قوة المتطلب"
                    value={prereqStrength}
                    onChange={(e) =>
                      setPrereqStrength(e.target.value as 'required' | 'recommended')
                    }
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="required">متطلب أساسي</option>
                    <option value="recommended">موصى بها</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !selectedPrereqId}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>ربط</span>
                  </button>
                </form>
              )}
            </div>

            {/* Outgoing Dependents */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                مهارات لاحقة تعتمد على إتقان هذه المهارة ({skill.dependents.length})
              </div>
              {skill.dependents.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد مهارات لاحقة مرتبطة بها حاليًا.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {skill.dependents.map((dep) => (
                    <button
                      key={dep.id}
                      type="button"
                      onClick={() => onSelectSkill(dep.id)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 cursor-pointer text-right"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-semibold text-[#0369A1] tabular-nums shrink-0">
                          {dep.skillCode}
                        </span>
                        <span className="font-medium text-slate-900 truncate">{dep.title}</span>
                      </div>
                      <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
