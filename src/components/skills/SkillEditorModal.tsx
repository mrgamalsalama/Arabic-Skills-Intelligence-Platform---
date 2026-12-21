import { useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  COGNITIVE_LEVELS,
  COGNITIVE_LEVEL_LABELS,
  DIFFICULTY_LABELS,
  GRAMMAR_TIERS,
  GRAMMAR_TIER_LABELS,
  PUBLISH_STATUSES,
  PUBLISH_STATUS_LABELS,
  TRACK_LABELS,
  TRACK_TYPES,
  type CognitiveLevel,
  type GrammarTier,
  type PublishStatus,
  type TrackType,
} from '../../shared/skills.ts';
import type { SkillDetailDto, SubjectDto } from '../../shared/types.ts';

interface SkillEditorModalProps {
  subjects: SubjectDto[];
  existingSkill?: SkillDetailDto | null;
  canDirectPublish?: boolean;
  onClose: () => void;
  onSaved: (skill: SkillDetailDto) => void;
}

export function SkillEditorModal({
  subjects,
  existingSkill,
  canDirectPublish = true,
  onClose,
  onSaved,
}: SkillEditorModalProps) {
  const isEditing = Boolean(existingSkill);

  const [subjectCode, setSubjectCode] = useState(existingSkill?.subjectCode ?? 'RD');
  const [skillCode, setSkillCode] = useState(existingSkill?.skillCode ?? 'RD-02-02');
  const [title, setTitle] = useState(existingSkill?.title ?? '');
  const [description, setDescription] = useState(existingSkill?.description ?? '');
  const [minGrade, setMinGrade] = useState(existingSkill?.minGrade ?? 3);
  const [maxGrade, setMaxGrade] = useState(existingSkill?.maxGrade ?? 6);
  const [cognitiveLevel, setCognitiveLevel] = useState<CognitiveLevel>(
    (existingSkill?.cognitiveLevel as CognitiveLevel) ?? 'comprehension'
  );
  const [difficultyLevels, setDifficultyLevels] = useState<number[]>(
    existingSkill?.difficultyLevels ?? [1, 2, 3]
  );
  const [trackType, setTrackType] = useState<TrackType>(
    (existingSkill?.trackType as TrackType) ?? 'micro_skills'
  );
  const [grammarTier, setGrammarTier] = useState<GrammarTier>(
    (existingSkill?.grammarTier as GrammarTier) ?? 'foundational'
  );
  const [publishStatus, setPublishStatus] = useState<PublishStatus>(
    (existingSkill?.publishStatus as PublishStatus) ?? (canDirectPublish ? 'draft' : 'in_review')
  );
  const [objectivesText, setObjectivesText] = useState(
    existingSkill?.learningObjectives.join('\n') ?? ''
  );
  const [errorsText, setErrorsText] = useState(
    existingSkill?.commonErrors.join('\n') ?? ''
  );
  const [explanationContent, setExplanationContent] = useState(
    existingSkill?.explanationContent ?? ''
  );
  const [minMasteryScore, setMinMasteryScore] = useState(
    existingSkill?.masteryCriteria.minMasteryScore ?? 85
  );
  const [minAttempts, setMinAttempts] = useState(
    existingSkill?.masteryCriteria.minAttempts ?? 6
  );
  const [minQuestionTypes, setMinQuestionTypes] = useState(
    existingSkill?.masteryCriteria.minQuestionTypes ?? 2
  );
  const [verificationRequired, setVerificationRequired] = useState(
    existingSkill?.masteryCriteria.verificationRequired ?? true
  );
  const [bumpVersion, setBumpVersion] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDifficulty = (level: number) => {
    setDifficultyLevels((prev) => {
      if (prev.includes(level)) {
        return prev.length > 1 ? prev.filter((l) => l !== level) : prev;
      }
      return [...prev, level].sort((a, b) => a - b);
    });
  };

  const handleSubjectChange = (nextCode: string) => {
    setSubjectCode(nextCode);
    if (!isEditing) {
      const suffix = skillCode.includes('-') ? skillCode.slice(skillCode.indexOf('-')) : '-01-01';
      setSkillCode(`${nextCode}${suffix}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const learningObjectives = objectivesText
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const commonErrors = errorsText
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    const masteryCriteria = {
      minMasteryScore,
      minAttempts,
      minQuestionTypes,
      verificationRequired,
    };

    try {
      if (isEditing && existingSkill) {
        const res = await apiClient.updateSkill(existingSkill.id, {
          title,
          description,
          learningObjectives,
          minGrade,
          maxGrade,
          cognitiveLevel,
          difficultyLevels,
          masteryCriteria,
          commonErrors,
          explanationContent: explanationContent || null,
          trackType,
          grammarTier: trackType === 'graded_grammar' ? grammarTier : null,
          bumpVersion,
        });
        onSaved(res.skill);
      } else {
        const res = await apiClient.createSkill({
          subjectCode,
          skillCode: skillCode.trim().toUpperCase(),
          title,
          description,
          learningObjectives,
          minGrade,
          maxGrade,
          cognitiveLevel,
          difficultyLevels,
          masteryCriteria,
          commonErrors,
          explanationContent: explanationContent || null,
          trackType,
          grammarTier: trackType === 'graded_grammar' ? grammarTier : null,
          publishStatus,
        });
        onSaved(res.skill);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ بيانات المهارة.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skill-editor-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="skill-editor-title" className="font-display text-lg font-bold text-slate-900">
              {isEditing
                ? `تعديل المهارة (${existingSkill?.skillCode})`
                : 'إضافة مهارة عربية جديدة'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              المهارة هي وحدة التعلم الأساسية وقابلة للظهور عبر عدة صفوف ومستويات صعوبة.
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق النافذة"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm"
            >
              {error}
            </div>
          )}

          {/* Section 1: Identity & Taxonomy */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sk-subject" className="block text-xs font-medium text-slate-700 mb-1.5">
                المجال اللغوي
              </label>
              <select
                id="sk-subject"
                disabled={isEditing}
                value={subjectCode}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sk-code" className="block text-xs font-medium text-slate-700 mb-1.5">
                رمز المهارة (مثال: RD-01-03)
              </label>
              <input
                id="sk-code"
                type="text"
                required
                disabled={isEditing}
                dir="ltr"
                value={skillCode}
                onChange={(e) => setSkillCode(e.target.value.toUpperCase())}
                placeholder="RD-01-03"
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white text-left disabled:bg-slate-50"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sk-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                اسم المهارة
              </label>
              <input
                id="sk-title"
                type="text"
                required
                minLength={4}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: التمييز بين الحقيقة والرأي في النص المعلوماتي"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sk-desc" className="block text-xs font-medium text-slate-700 mb-1.5">
                الوصف التربوي الدقيق
              </label>
              <textarea
                id="sk-desc"
                rows={2}
                required
                minLength={10}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="صف بدقة ما يُقاس لدى الطالب عند التدرب على هذه المهارة..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {/* Section 2: Grades, Cognitive Level & Tracks */}
          <div className="pt-5 border-t border-slate-200 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="sk-min-g" className="block text-xs font-medium text-slate-700 mb-1.5">
                من الصف
              </label>
              <select
                id="sk-min-g"
                value={minGrade}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setMinGrade(val);
                  if (val > maxGrade) setMaxGrade(val);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                  <option key={g} value={g}>
                    الصف {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sk-max-g" className="block text-xs font-medium text-slate-700 mb-1.5">
                إلى الصف
              </label>
              <select
                id="sk-max-g"
                value={maxGrade}
                onChange={(e) => setMaxGrade(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1)
                  .filter((g) => g >= minGrade)
                  .map((g) => (
                    <option key={g} value={g}>
                      الصف {g}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor="sk-cog" className="block text-xs font-medium text-slate-700 mb-1.5">
                المستوى المعرفي
              </label>
              <select
                id="sk-cog"
                value={cognitiveLevel}
                onChange={(e) => setCognitiveLevel(e.target.value as CognitiveLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {COGNITIVE_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {COGNITIVE_LEVEL_LABELS[lvl]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sk-track" className="block text-xs font-medium text-slate-700 mb-1.5">
                المسار المرتبط
              </label>
              <select
                id="sk-track"
                value={trackType}
                onChange={(e) => setTrackType(e.target.value as TrackType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {TRACK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TRACK_LABELS[t].shortAr}
                  </option>
                ))}
              </select>
            </div>

            {trackType === 'graded_grammar' && (
              <div className="sm:col-span-2">
                <label htmlFor="sk-gtier" className="block text-xs font-medium text-slate-700 mb-1.5">
                  مستوى مسار النحو المتدرج
                </label>
                <select
                  id="sk-gtier"
                  value={grammarTier}
                  onChange={(e) => setGrammarTier(e.target.value as GrammarTier)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {GRAMMAR_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {GRAMMAR_TIER_LABELS[tier]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!isEditing && (
              <div className="sm:col-span-2">
                <label htmlFor="sk-status" className="block text-xs font-medium text-slate-700 mb-1.5">
                  حالة النشر الأولية
                </label>
                <select
                  id="sk-status"
                  value={publishStatus}
                  onChange={(e) => setPublishStatus(e.target.value as PublishStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {(canDirectPublish
                    ? PUBLISH_STATUSES
                    : (['in_review', 'draft'] as readonly PublishStatus[])
                  ).map((st) => (
                    <option key={st} value={st}>
                      {PUBLISH_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                {!canDirectPublish && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    تُرفع المهارة المقترحة للمراجعة التربوية قبل اعتمادها النهائي.
                  </p>
                )}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4">
              <span className="block text-xs font-medium text-slate-700 mb-2">
                مستويات الصعوبة المدعومة للمهارة
              </span>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map((lvl) => {
                  const selected = difficultyLevels.includes(lvl);
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => toggleDifficulty(lvl)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {lvl} · {DIFFICULTY_LABELS[lvl]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Section 3: Mastery Criteria */}
          <div className="pt-5 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-900 mb-3">
              معايير الإتقان (قيم أولية قابلة للضبط التربوي)
            </h3>
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="sk-mscore" className="block text-xs text-slate-600 mb-1">
                  حد الترشيح للإتقان (%)
                </label>
                <input
                  id="sk-mscore"
                  type="number"
                  min={50}
                  max={100}
                  value={minMasteryScore}
                  onChange={(e) => setMinMasteryScore(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="sk-matt" className="block text-xs text-slate-600 mb-1">
                  الحد الأدنى للمحاولات
                </label>
                <input
                  id="sk-matt"
                  type="number"
                  min={3}
                  max={50}
                  value={minAttempts}
                  onChange={(e) => setMinAttempts(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="sk-mtypes" className="block text-xs text-slate-600 mb-1">
                  تنوع أنماط الأسئلة
                </label>
                <input
                  id="sk-mtypes"
                  type="number"
                  min={1}
                  max={10}
                  value={minQuestionTypes}
                  onChange={(e) => setMinQuestionTypes(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={verificationRequired}
                onChange={(e) => setVerificationRequired(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>اشتراط اختبار تحقق مستقل لمنح حالة «الإتقان المتحقق»</span>
            </label>
          </div>

          {/* Section 4: Pedagogical Content */}
          <div className="pt-5 border-t border-slate-200 grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sk-obj" className="block text-xs font-medium text-slate-700 mb-1.5">
                الأهداف التعليمية (هدف واحد في كل سطر)
              </label>
              <textarea
                id="sk-obj"
                rows={3}
                value={objectivesText}
                onChange={(e) => setObjectivesText(e.target.value)}
                placeholder={'تمييز الفكرة المحورية\nالربط بين العنوان والفقرة'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div>
              <label htmlFor="sk-err" className="block text-xs font-medium text-slate-700 mb-1.5">
                الأخطاء الشائعة لدى الطلاب (خطأ في كل سطر)
              </label>
              <textarea
                id="sk-err"
                rows={3}
                value={errorsText}
                onChange={(e) => setErrorsText(e.target.value)}
                placeholder={'الخلط بين الفكرة العامة والتفصيل الجزئي'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sk-exp" className="block text-xs font-medium text-slate-700 mb-1.5">
                المحتوى التوضيحي المختصر (للطالب والمعلم)
              </label>
              <textarea
                id="sk-exp"
                rows={3}
                value={explanationContent}
                onChange={(e) => setExplanationContent(e.target.value)}
                placeholder="شرح موجز وواضح للقاعدة أو الاستراتيجية اللغوية..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {isEditing && existingSkill && (
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>الإصدار الحالي: v{existingSkill.version}</span>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bumpVersion}
                  onChange={(e) => setBumpVersion(e.target.checked)}
                />
                <span>ترقية رقم الإصدار تلقائيًا عند الحفظ</span>
              </label>
            </div>
          )}

          {/* Footer Actions */}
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
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : isEditing ? 'حفظ التعديلات' : 'إنشاء المهارة'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
