import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  History,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  AI_DRAFT_QUESTION_TYPES,
  AI_FEEDBACK_TYPE_LABELS,
  type AiDraftQuestionType,
  type AiFeedbackType,
} from '../../shared/aiTutor.ts';
import {
  GRADE_BANDS,
  GRADE_BAND_LABELS,
  QUESTION_TYPE_LABELS,
  type GradeBand,
  type QuestionType,
} from '../../shared/questions.ts';
import { hasPermission } from '../../shared/rbac.ts';
import type {
  AiFeedbackItemDto,
  AiFeedbackListResponseDto,
  ClassroomDto,
  QuestionDto,
  SkillSummaryDto,
} from '../../shared/types.ts';
import { AiFeedbackRatingBar } from '../ai/AiFeedbackRatingBar.tsx';
import type { NavSection } from './OverviewView.tsx';

type AiTab = 'tutor' | 'teacher_summary' | 'draft_generator' | 'history';

interface AiTutorViewProps {
  onNavigate?: (section: NavSection) => void;
}

export function AiTutorView({ onNavigate }: AiTutorViewProps) {
  const { activeOrgId, activeRole } = useAuth();

  const canTeacherSummary =
    hasPermission(activeRole, 'teacher:view_own_classrooms') ||
    hasPermission(activeRole, 'academic:view_all_classrooms');

  const canGenerateDrafts =
    hasPermission(activeRole, 'platform:manage_central_content') ||
    hasPermission(activeRole, 'academic:review_content');

  const [activeTab, setActiveTab] = useState<AiTab>('tutor');

  // Shared reference data
  const [skills, setSkills] = useState<SkillSummaryDto[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomDto[]>([]);
  const [metaLoading, setMetaLoading] = useState(true);

  // Tab 1: Student / Linguistic Tutor state
  const [selectedSkillId, setSelectedSkillId] = useState<number | ''>('');
  const [tutorMode, setTutorMode] = useState<'rule_simplification' | 'explanation' | 'hint'>(
    'rule_simplification'
  );
  const [studentQuestion, setStudentQuestion] = useState('');
  const [tutorBusy, setTutorBusy] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [tutorResult, setTutorResult] = useState<AiFeedbackItemDto | null>(null);

  // Tab 2: Teacher Classroom Diagnostic Summary state
  const [selectedClassroomId, setSelectedClassroomId] = useState<number | ''>('');
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<{
    classroomName: string;
    feedback: AiFeedbackItemDto;
  } | null>(null);

  // Tab 3: AI Question Draft Generator state
  const [draftSkillId, setDraftSkillId] = useState<number | ''>('');
  const [draftType, setDraftType] = useState<AiDraftQuestionType>('mcq');
  const [draftDifficulty, setDraftDifficulty] = useState<number>(2);
  const [draftGradeBand, setDraftGradeBand] = useState<GradeBand>('4-6');
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [generatedDraft, setGeneratedDraft] = useState<QuestionDto | null>(null);

  // Tab 4: History & Quality Metrics state
  const [historyData, setHistoryData] = useState<AiFeedbackListResponseDto | null>(null);
  const [historyFilter, setHistoryFilter] = useState<string>('all');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadReferenceMeta = useCallback(async () => {
    setMetaLoading(true);
    try {
      const skillsRes = await apiClient.listSkills({ status: 'published' });
      setSkills(skillsRes.skills);
      if (skillsRes.skills.length > 0) {
        setSelectedSkillId((prev) => (prev === '' ? skillsRes.skills[0].id : prev));
        setDraftSkillId((prev) => (prev === '' ? skillsRes.skills[0].id : prev));
      }

      if (canTeacherSummary && activeOrgId !== null) {
        try {
          const clsRes = await apiClient.listClassrooms(activeOrgId);
          setClassrooms(clsRes.classrooms);
          if (clsRes.classrooms.length > 0) {
            setSelectedClassroomId((prev) => (prev === '' ? clsRes.classrooms[0].id : prev));
          }
        } catch {
          setClassrooms([]);
        }
      } else {
        setClassrooms([]);
      }
    } finally {
      setMetaLoading(false);
    }
  }, [activeOrgId, canTeacherSummary]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await apiClient.listAiFeedback({
        organizationId: activeOrgId,
        feedbackType: historyFilter,
      });
      setHistoryData(res);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'تعذّر تحميل سجل المرشد الذكي.');
    } finally {
      setHistoryLoading(false);
    }
  }, [activeOrgId, historyFilter]);

  useEffect(() => {
    void loadReferenceMeta();
  }, [loadReferenceMeta]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleRequestTutorGuidance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSkillId) return;

    setTutorBusy(true);
    setTutorError(null);
    try {
      const res = await apiClient.requestStudentAiExplanation({
        organizationId: activeOrgId,
        skillId: Number(selectedSkillId),
        feedbackType: tutorMode,
        studentQuestion: studentQuestion.trim() || null,
      });
      setTutorResult(res.feedback);
      void loadHistory();
    } catch (err) {
      setTutorError(
        err instanceof Error ? err.message : 'تعذّر الاتصال بالمرشد الذكي حاليًا.'
      );
    } finally {
      setTutorBusy(false);
    }
  };

  const handleGenerateClassroomSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId || !selectedClassroomId) return;

    setSummaryBusy(true);
    setSummaryError(null);
    try {
      const res = await apiClient.generateTeacherClassroomSummary({
        organizationId: activeOrgId,
        classroomId: Number(selectedClassroomId),
      });
      setSummaryResult({
        classroomName: res.classroomName,
        feedback: res.feedback,
      });
      void loadHistory();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'تعذّر توليد ملخص الفصل الذكي.');
    } finally {
      setSummaryBusy(false);
    }
  };

  const handleGenerateQuestionDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftSkillId) return;

    setDraftBusy(true);
    setDraftError(null);
    setGeneratedDraft(null);
    try {
      const res = await apiClient.generateAiQuestionDraft({
        organizationId: activeOrgId,
        skillId: Number(draftSkillId),
        questionType: draftType,
        difficultyLevel: draftDifficulty,
        gradeBand: draftGradeBand,
      });
      setGeneratedDraft(res.question);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'تعذّر توليد مسودة السؤال.');
    } finally {
      setDraftBusy(false);
    }
  };

  const handleFeedbackUpdated = (updated: AiFeedbackItemDto) => {
    if (tutorResult && tutorResult.id === updated.id) {
      setTutorResult(updated);
    }
    if (summaryResult && summaryResult.feedback.id === updated.id) {
      setSummaryResult({ ...summaryResult, feedback: updated });
    }
    setHistoryData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
          }
        : prev
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            المرشد الذكي التربوي · معالجة آمنة عبر الخادم ومفصولة تمامًا عن محرك التصحيح والإتقان
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            المرشد الذكي التربوي للغة العربية
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            تبسيط القواعد اللغوية وتفسير الأخطاء بأسلوب مشجع، وتلخيص فجوات الفصول للمعلمين، وتوليد
            مسودات أسئلة تخضع إلزاميًا لبوابة المراجعة والاعتماد البشري قبل النشر.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600 space-y-1 shrink-0">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-[#15803D]" />
            <span>ضمانات الحوكمة التربوية</span>
          </div>
          <p>لا يغيّر الدرجات · معطّل في اختبار التحقق · كل مسودة تنتظر المراجعة البشرية</p>
        </div>
      </div>

      {/* Role-Aware Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('tutor')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
            activeTab === 'tutor'
              ? 'bg-[#0F5C5C] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>المرشد اللغوي وتبسيط القواعد</span>
        </button>

        {canTeacherSummary && (
          <button
            type="button"
            onClick={() => setActiveTab('teacher_summary')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'teacher_summary'
                ? 'bg-[#0F5C5C] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>ملخص توصيات الفصل للمعلم</span>
          </button>
        )}

        {canGenerateDrafts && (
          <button
            type="button"
            onClick={() => setActiveTab('draft_generator')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'draft_generator'
                ? 'bg-[#0F5C5C] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FileCheck2 className="w-4 h-4" />
            <span>توليد مسودة سؤال للمراجعة</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-[#0F5C5C] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <History className="w-4 h-4" />
          <span>
            سجل الجودة والتقييم ({historyData?.summary.totalInteractions ?? 0})
          </span>
        </button>
      </div>

      {/* TAB 1: Student Linguistic Tutor & Rule Simplification */}
      {activeTab === 'tutor' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRequestTutorGuidance}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                اختر المهارة ونوع الإرشاد
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                يبني المرشد الشرح مباشرة على قاعدة المهارة المعتمدة ومستوى الصف الدراسي.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-skill-select" className="block text-xs font-medium text-slate-700">
                المهارة اللغوية
              </label>
              <select
                id="ai-skill-select"
                value={selectedSkillId}
                disabled={metaLoading}
                onChange={(e) => setSelectedSkillId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {skills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.skillCode} — {sk.title} ({sk.subjectNameAr})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">نوع المساعدة المطلوبة</span>
              <div className="grid gap-2">
                {(['rule_simplification', 'explanation', 'hint'] as const).map((mode) => {
                  const info = AI_FEEDBACK_TYPE_LABELS[mode];
                  const active = tutorMode === mode;
                  return (
                    <label
                      key={mode}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                        active
                          ? 'bg-teal-50/70 border-[#0F5C5C]'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="tutor-mode"
                        checked={active}
                        onChange={() => setTutorMode(mode)}
                        className="mt-1"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{info.labelAr}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {info.descriptionAr}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ai-student-question"
                className="block text-xs font-medium text-slate-700"
              >
                سؤال أو نقطة تود تبسيطها (اختياري)
              </label>
              <textarea
                id="ai-student-question"
                rows={3}
                maxLength={400}
                value={studentQuestion}
                onChange={(e) => setStudentQuestion(e.target.value)}
                placeholder="مثال: متى أكتب الهمزة المتوسطة على واو ومتى أكتبها على نبرة؟"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>

            {tutorError && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
                {tutorError}
              </div>
            )}

            <button
              type="submit"
              disabled={tutorBusy || !selectedSkillId}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{tutorBusy ? 'جاري صياغة الإرشاد اللغوي...' : 'احصل على إرشاد المرشد الذكي'}</span>
            </button>
          </form>

          {/* Response Display Panel */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between min-h-[380px]">
            {tutorResult ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs font-medium text-[#0F5C5C]">
                      {AI_FEEDBACK_TYPE_LABELS[tutorResult.feedbackType]?.labelAr}
                      {tutorResult.skillCode ? ` · ${tutorResult.skillCode}` : ''}
                    </p>
                    <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                      {tutorResult.skillTitle ?? 'إرشاد لغوي مخصّص'}
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    مسجّل في سجل الجودة التربوية
                  </span>
                </div>

                <div className="text-sm text-slate-800 leading-8 whitespace-pre-wrap">
                  {tutorResult.responseText}
                </div>

                <AiFeedbackRatingBar
                  feedback={tutorResult}
                  organizationId={activeOrgId}
                  onUpdated={handleFeedbackUpdated}
                />
              </div>
            ) : (
              <div className="my-auto text-center space-y-3 py-10">
                <div className="w-12 h-12 rounded-xl bg-teal-50 text-[#0F5C5C] flex items-center justify-center mx-auto">
                  <Lightbulb className="w-6 h-6" />
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  المرشد اللغوي جاهز لمساندتك
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  اختر أي مهارة من خريطة اللغة العربية لطلب تبسيط القاعدة مع أمثلة مشروحة، أو اطرح
                  سؤالاً حول نقطة لغوية غامضة لتحصل على تفسير واضح ومشجع.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Teacher Classroom Diagnostic Summary */}
      {activeTab === 'teacher_summary' && canTeacherSummary && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenerateClassroomSummary}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                تلخيص فجوات الفصل وتوصيات التدخل
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                يقرأ الخادم مؤشرات الإتقان الفعلية، والمهارات المتعثرة، وأنماط الأخطاء المتكررة في
                الفصل المحدد لصياغة خطة تدريسية مختصرة للحصة القادمة.
              </p>
            </div>

            {activeOrgId === null ? (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                يرجى اختيار مؤسسة نشطة من الشريط العلوي لاستعراض الفصول المتاحة.
              </div>
            ) : classrooms.length === 0 ? (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                لا توجد فصول دراسية متاحة ضمن نطاق صلاحياتك في هذه المؤسسة حاليًا.
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-classroom-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  الفصل الدراسي
                </label>
                <select
                  id="ai-classroom-select"
                  value={selectedClassroomId}
                  onChange={(e) =>
                    setSelectedClassroomId(e.target.value ? Number(e.target.value) : '')
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {classrooms.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} · الصف {cls.gradeLevel} ({cls.studentCount} طالب)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {summaryError && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                {summaryError}
              </div>
            )}

            <button
              type="submit"
              disabled={summaryBusy || !activeOrgId || !selectedClassroomId}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{summaryBusy ? 'جاري تحليل مؤشرات الفصل...' : 'توليد ملخص توصيات الفصل'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between min-h-[340px]">
            {summaryResult ? (
              <div>
                <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs font-medium text-[#0F5C5C]">ملخص تشخيصي للمعلم</p>
                    <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                      فصل {summaryResult.classroomName}
                    </h3>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('teacher')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                    >
                      <span>فتح لوحة المعلم</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="text-sm text-slate-800 leading-8 whitespace-pre-wrap">
                  {summaryResult.feedback.responseText}
                </div>

                <AiFeedbackRatingBar
                  feedback={summaryResult.feedback}
                  organizationId={activeOrgId}
                  onUpdated={handleFeedbackUpdated}
                />
              </div>
            ) : (
              <div className="my-auto text-center space-y-3 py-10">
                <div className="w-12 h-12 rounded-xl bg-teal-50 text-[#0F5C5C] flex items-center justify-center mx-auto">
                  <ClipboardList className="w-6 h-6" />
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  قراءة تربوية فورية لبيانات فصلك
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  اختر الفصل واضغط لتوليد ملخص موجز يحدد أبرز المهارات التي تحتاج تدخلاً جماعيًا
                  وثلاث خطوات عملية قابلة للتنفيذ في الحصة القادمة.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: AI Question Draft Generator with Mandatory Human Review Gate */}
      {activeTab === 'draft_generator' && canGenerateDrafts && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenerateQuestionDraft}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                توليد مسودة سؤال جديدة
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                تُحفظ كل مسودة مولّدة تلقائيًا بحالة <strong>بانتظار المراجعة البشرية</strong> ولا
                تظهر للطلاب أبدًا إلا بعد اعتمادها يدويًا من بنك الأسئلة.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="draft-skill" className="block text-xs font-medium text-slate-700">
                المهارة المستهدفة
              </label>
              <select
                id="draft-skill"
                value={draftSkillId}
                onChange={(e) => setDraftSkillId(e.target.value ? Number(e.target.value) : '')}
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
                <label htmlFor="draft-type" className="block text-xs font-medium text-slate-700">
                  نوع السؤال
                </label>
                <select
                  id="draft-type"
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as AiDraftQuestionType)}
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
                <label
                  htmlFor="draft-grade-band"
                  className="block text-xs font-medium text-slate-700"
                >
                  الفئة الصفية
                </label>
                <select
                  id="draft-grade-band"
                  value={draftGradeBand}
                  onChange={(e) => setDraftGradeBand(e.target.value as GradeBand)}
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
              <label htmlFor="draft-diff" className="block text-xs font-medium text-slate-700">
                مستوى الصعوبة: <strong className="tabular-nums">{draftDifficulty} / ٥</strong>
              </label>
              <input
                id="draft-diff"
                type="range"
                min={1}
                max={5}
                value={draftDifficulty}
                onChange={(e) => setDraftDifficulty(Number(e.target.value))}
                className="w-full accent-[#0F5C5C]"
              />
            </div>

            {draftError && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                {draftError}
              </div>
            )}

            <button
              type="submit"
              disabled={draftBusy || !draftSkillId}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {draftBusy
                  ? 'جاري تأليف مسودة السؤال وتدقيق بنيتها...'
                  : 'توليد وحفظ المسودة في قائمة المراجعة'}
              </span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[360px] flex flex-col justify-between">
            {generatedDraft ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#B45309] font-medium">
                      <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                      <span>تم الحفظ في بنك الأسئلة · بانتظار المراجعة البشرية · مسودة</span>
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                      {generatedDraft.skillCode} — {generatedDraft.skillTitle}
                    </h3>
                  </div>

                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('questions')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                    >
                      <span>فتح في بنك الأسئلة للاعتماد</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
                  <p className="font-display text-base font-semibold text-slate-900 leading-relaxed">
                    {generatedDraft.questionText}
                  </p>

                  {generatedDraft.options.length > 0 && (
                    <div className="space-y-1.5">
                      {generatedDraft.options.map((opt) => (
                        <div
                          key={opt.optionKey}
                          className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                            opt.isCorrect
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-950 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <span>
                            <span className="font-mono ml-2">{opt.optionKey}.</span>
                            {opt.optionText}
                          </span>
                          <span>{opt.isCorrect ? 'الإجابة الصحيحة' : 'مشتِّت'}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {generatedDraft.questionType === 'fill_blank' && (
                    <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                      <strong>الإجابات المقبولة: </strong>
                      {Array.isArray(generatedDraft.answerKeyJson.acceptedAnswers)
                        ? (generatedDraft.answerKeyJson.acceptedAnswers as string[]).join(' · ')
                        : '—'}
                    </div>
                  )}

                  <div className="text-xs text-slate-700 pt-2 border-t border-slate-200 space-y-1">
                    <div>
                      <strong>التفسير التربوي: </strong>
                      {generatedDraft.explanation}
                    </div>
                    {generatedDraft.hints.length > 0 && (
                      <div>
                        <strong>التلميحات المتدرجة: </strong>
                        {generatedDraft.hints.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="my-auto text-center space-y-3 py-10">
                <div className="w-12 h-12 rounded-xl bg-teal-50 text-[#0F5C5C] flex items-center justify-center mx-auto">
                  <BookOpen className="w-6 h-6" />
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  مسودات أسئلة مضبوطة ببوابة الاعتماد البشري
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  يقترح الذكاء الاصطناعي صياغة عربية فصيحة مع المشتِّتات وتشخيص الخطأ والتلميحات، ثم
                  يضعها مباشرة في طابور المراجعة لتدقيقها وتعديلها قبل أي نشر للطلاب.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: AI Feedback History & Quality Governance */}
      {activeTab === 'history' && (
        <div className="space-y-5">
          {historyData && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500 mb-1">إجمالي الاستجابات المسجلة</div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {historyData.summary.totalInteractions}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {historyData.scope === 'organization' ? 'على مستوى المؤسسة' : 'استجاباتك الشخصية'}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500 mb-1">متوسط جودة الإرشاد</div>
                <div className="font-display text-2xl font-bold text-[#0F5C5C] tabular-nums flex items-center gap-1.5">
                  <span>{historyData.summary.averageRating ?? '—'}</span>
                  {historyData.summary.averageRating !== null && (
                    <Star className="w-4 h-4 text-[#B45309] fill-current" />
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  من {historyData.summary.ratedCount} تقييم
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500 mb-1">ملاحظات لغوية مُبلَّغ عنها</div>
                <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
                  {historyData.summary.reportedIssuesCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">لمراجعة المشرف الأكاديمي</div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500 mb-1">ملخصات الفصول للمعلمين</div>
                <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {historyData.summary.byType.teacher_summary}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  تبسيط وتفسير:{' '}
                  {historyData.summary.byType.rule_simplification +
                    historyData.summary.byType.explanation +
                    historyData.summary.byType.hint}
                </div>
              </div>
            </div>
          )}

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(
                [
                  ['all', 'الكل'],
                  ['rule_simplification', 'تبسيط القاعدة'],
                  ['explanation', 'تفسير الخطأ'],
                  ['hint', 'تلميح موجّه'],
                  ['teacher_summary', 'ملخص الفصل'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setHistoryFilter(val)}
                  className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    historyFilter === val
                      ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {historyError && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              {historyError}
            </div>
          )}

          {historyLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              جاري تحميل سجل المرشد الذكي...
            </div>
          ) : !historyData || historyData.items.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              لا توجد استجابات مسجلة بعد في هذا التصنيف.
            </div>
          ) : (
            <div className="space-y-3">
              {historyData.items.map((item) => (
                <article
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#0F5C5C]">
                        {AI_FEEDBACK_TYPE_LABELS[item.feedbackType as AiFeedbackType]?.labelAr ??
                          item.feedbackType}
                      </span>
                      {item.skillCode && (
                        <>
                          <span>·</span>
                          <span className="text-slate-800">
                            {item.skillCode} — {item.skillTitle}
                          </span>
                        </>
                      )}
                      {item.userName && historyData.scope === 'organization' && (
                        <>
                          <span>·</span>
                          <span>{item.userName}</span>
                        </>
                      )}
                    </div>
                    <span className="tabular-nums">
                      {new Date(item.createdAt).toLocaleString('ar-SA', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>

                  <p className="text-sm text-slate-800 leading-7 whitespace-pre-wrap">
                    {item.responseText}
                  </p>

                  {item.reportedIssue && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                      <strong>ملاحظة مُبلَّغ عنها: </strong>
                      {item.reportedIssue}
                    </div>
                  )}

                  <AiFeedbackRatingBar
                    feedback={item}
                    organizationId={activeOrgId}
                    onUpdated={handleFeedbackUpdated}
                  />
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
