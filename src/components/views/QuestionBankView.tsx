import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileArchive,
  FileCheck2,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  GRADE_BANDS,
  GRADE_BAND_LABELS,
  QUESTION_PUBLISH_LABELS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  type GradeBand,
  type QuestionPublishStatus,
  type QuestionReviewStatus,
  type QuestionType,
} from '../../shared/questions.ts';
import type { SkillUnitDto } from '../../shared/skillUnits.ts';
import type {
  QtiImportResponseDto,
  QuestionDto,
  QuestionsSummaryDto,
  SkillSummaryDto,
} from '../../shared/types.ts';
import { QuestionDetailDrawer } from '../questions/QuestionDetailDrawer.tsx';
import { QuestionEditorModal } from '../questions/QuestionEditorModal.tsx';
import { AiQuestionDraftModal } from '../questions/AiQuestionDraftModal.tsx';
import { QtiImportModal } from '../questions/QtiImportModal.tsx';
import { QuestionBankDepthStudio } from '../questions/QuestionBankDepthStudio.tsx';

interface QuestionBankViewProps {
  initialSkillId?: number;
  initialUnitId?: number;
}

type QueueTab = 'all' | 'pending_review' | 'approved_published' | 'needs_revision' | 'ai_generated';
type BankWorkspaceMode = 'browser' | 'depth_studio';

export function QuestionBankView({ initialSkillId, initialUnitId }: QuestionBankViewProps) {
  const { activeOrgId, activeRole, subjects, hasEffectiveActivePermission } = useAuth();

  const canManage = hasEffectiveActivePermission('platform:manage_central_content');
  const canReview = canManage || hasEffectiveActivePermission('academic:review_content');
  const canAuthor = canReview || activeRole === 'teacher';

  // Workspace Mode & Queue filters
  const [workspaceMode, setWorkspaceMode] = useState<BankWorkspaceMode>('browser');
  const [depthRefreshSignal, setDepthRefreshSignal] = useState(0);
  const [queueTab, setQueueTab] = useState<QueueTab>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [unitFilter, setUnitFilter] = useState<string>(
    initialUnitId ? String(initialUnitId) : 'all'
  );
  const [skillFilter, setSkillFilter] = useState<string>(
    initialSkillId ? String(initialSkillId) : 'all'
  );
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [gradeBandFilter, setGradeBandFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Data
  const [summary, setSummary] = useState<QuestionsSummaryDto | null>(null);
  const [units, setUnits] = useState<SkillUnitDto[]>([]);
  const [skills, setSkills] = useState<SkillSummaryDto[]>([]);
  const [questions, setQuestions] = useState<QuestionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  // Drawer & Modals
  const [activeQuestion, setActiveQuestion] = useState<QuestionDto | null>(null);
  const [editorQuestion, setEditorQuestion] = useState<QuestionDto | null | undefined>(undefined);
  const [aiDraftModalOpen, setAiDraftModalOpen] = useState(false);
  const [qtiImportModalOpen, setQtiImportModalOpen] = useState(false);
  const [approvingAll, setApprovingAll] = useState(false);
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);

  useEffect(() => {
    setSkillFilter(initialSkillId ? String(initialSkillId) : 'all');
  }, [initialSkillId]);

  useEffect(() => {
    setUnitFilter(initialUnitId ? String(initialUnitId) : 'all');
  }, [initialUnitId]);

  const loadMeta = useCallback(async () => {
    try {
      const [sumRes, skillsRes, unitsRes] = await Promise.all([
        apiClient.getQuestionsSummary(),
        apiClient.listSkills(),
        apiClient.listSkillUnits({ organizationId: activeOrgId }).catch(() => ({ units: [] })),
      ]);
      setSummary(sumRes.summary);
      setSkills(skillsRes.skills);
      setUnits(unitsRes.units);
    } catch (err) {
      console.error('Failed to load question bank metadata:', err);
    }
  }, [activeOrgId]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let reviewStatus: string | undefined;
      let publishStatus: string | undefined;
      let aiGenerated: boolean | undefined;

      if (canReview) {
        if (queueTab === 'pending_review') reviewStatus = 'pending_review';
        else if (queueTab === 'approved_published') {
          reviewStatus = 'approved';
          publishStatus = 'published';
        } else if (queueTab === 'needs_revision') reviewStatus = 'needs_revision';
        else if (queueTab === 'ai_generated') aiGenerated = true;
      }

      const res = await apiClient.listQuestions({
        subject: subjectFilter,
        unitId: unitFilter === 'all' ? undefined : Number(unitFilter),
        skillId: skillFilter === 'all' ? undefined : Number(skillFilter),
        type: typeFilter,
        difficulty: difficultyFilter === 'all' ? undefined : Number(difficultyFilter),
        gradeBand: gradeBandFilter,
        reviewStatus,
        publishStatus,
        aiGenerated,
        q: searchQuery,
      });
      setQuestions(res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بنك الأسئلة.');
    } finally {
      setLoading(false);
    }
  }, [
    canReview,
    queueTab,
    subjectFilter,
    unitFilter,
    skillFilter,
    typeFilter,
    difficultyFilter,
    gradeBandFilter,
    searchQuery,
  ]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadQuestions();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadQuestions]);

  const filteredSkillOptions = useMemo(() => {
    let list = skills;
    if (subjectFilter !== 'all') {
      list = list.filter((s) => s.subjectCode === subjectFilter);
    }
    if (unitFilter !== 'all') {
      const uid = Number(unitFilter);
      list = list.filter((s) => s.unitId === uid);
    }
    return list;
  }, [skills, subjectFilter, unitFilter]);

  const filteredUnitOptions = useMemo(() => {
    if (subjectFilter === 'all') return units;
    return units.filter((u) => u.subjectCode === subjectFilter);
  }, [units, subjectFilter]);

  const handleQuestionMutated = (updated: QuestionDto, notice?: string) => {
    if (canReview) {
      setActiveQuestion(updated);
    }
    setEditorQuestion(undefined);
    if (notice) {
      setFeedbackNotice(notice);
    } else if (!canReview) {
      setFeedbackNotice(
        `تم حفظ السؤال للمهارة «${updated.skillTitle}» وأُرسل تلقائيًا إلى قائمة المراجعة التربوية للمشرف الأكاديمي قبل النشر.`
      );
    }
    void loadMeta();
    void loadQuestions();
    setDepthRefreshSignal((n) => n + 1);
  };

  const handleAiGenerated = (createdList: QuestionDto[]) => {
    setAiDraftModalOpen(false);
    const first = createdList[0];
    if (canReview) {
      setQueueTab('pending_review');
      if (first) setActiveQuestion(first);
    }
    setFeedbackNotice(
      createdList.length === 1
        ? `تم توليد مسودة سؤال بالذكاء الاصطناعي وحفظها بحالة «بانتظار المراجعة البشرية»${canReview ? ' ويمكنك اعتمادها الآن.' : ' لاعتماد المشرف الأكاديمي.'}`
        : `تم توليد (${createdList.length}) مسودات أسئلة بالذكاء الاصطناعي وحفظها بحالة «بانتظار المراجعة البشرية».`
    );
    void loadMeta();
    void loadQuestions();
  };

  const handleQtiImported = (res: QtiImportResponseDto) => {
    setQtiImportModalOpen(false);
    if (canReview) {
      setQueueTab('pending_review');
      if (res.createdQuestions && res.createdQuestions.length > 0) {
        setActiveQuestion(res.createdQuestions[0]);
      }
    }
    setFeedbackNotice(
      `تم استيراد (${res.importedCount}) سؤالاً بنجاح من حزمة QTI v2.1 وحفظها كمسودات بانتظار المراجعة البشرية قبل النشر.`
    );
    void loadMeta();
    void loadQuestions();
  };

  const handleBulkApproveAllPending = async () => {
    if (!canReview || approvingAll) return;
    setApprovingAll(true);
    setConfirmApproveAll(false);
    setError(null);
    setFeedbackNotice(null);
    try {
      const res = await apiClient.bulkApproveBankDepthQuestions({
        approveAll: true,
        onlyQaPassed: true,
      });
      if (res.approvedCount === 0) {
        setFeedbackNotice(
          'لا توجد مسودات مجتازة للفحص الآلي بانتظار الاعتماد حاليًا.'
        );
      } else {
        const skippedNote =
          res.skippedCount > 0
            ? ` (وتم تخطي ${res.skippedCount} سؤالًا غير مجتاز للفحص الآلي لمراجعته يدويًا).`
            : '.';
        setFeedbackNotice(
          `تم اعتماد ونشر (${res.approvedCount}) سؤالًا مجتازًا للفحص الآلي عبر جميع المهارات دفعة واحدة${skippedNote}`
        );
        await Promise.all([loadMeta(), loadQuestions()]);
        setDepthRefreshSignal((n) => n + 1);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر اعتماد ونشر جميع الأسئلة دفعة واحدة.'
      );
    } finally {
      setApprovingAll(false);
    }
  };

  const resetFilters = () => {
    setQueueTab('all');
    setSubjectFilter('all');
    setUnitFilter('all');
    setSkillFilter('all');
    setTypeFilter('all');
    setDifficultyFilter('all');
    setGradeBandFilter('all');
    setSearchQuery('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            بنك الأسئلة المعياري · ١٠ أنماط أسئلة وتأليف يدوي وذكي واستيراد QTI v2.1
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            بنك الأسئلة والمراجعة التربوية
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            {canReview
              ? 'إضافة ومراجعة الأسئلة للوحدات والمهارات يدويًا أو بالذكاء الاصطناعي أو عبر حزم QTI v2.1، مع بوابة الاعتماد البشري الإلزامية قبل النشر.'
              : 'استعراض الأسئلة المعتمدة وإضافة أسئلة جديدة للوحدات والمهارات يدويًا أو بالذكاء الاصطناعي أو عبر QTI v2.1 لإرسالها للمراجعة التربوية.'}
          </p>
        </div>

        {canAuthor && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEditorQuestion(null)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة سؤال يدويًا</span>
            </button>

            <button
              type="button"
              onClick={() => setAiDraftModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>توليد بالذكاء الاصطناعي</span>
            </button>

            <button
              type="button"
              onClick={() => setQtiImportModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileArchive className="w-4 h-4 text-[#0F5C5C]" />
              <span>استيراد QTI v2.1 (.zip)</span>
            </button>
          </div>
        )}
      </div>

      {/* Confirmation Notice Banner */}
      {feedbackNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedbackNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackNotice(null)}
            className="text-emerald-800 hover:underline font-medium shrink-0 cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Workspace Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-2">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWorkspaceMode('browser')}
            className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              workspaceMode === 'browser'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            مستعرض بنك الأسئلة
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode('depth_studio')}
            className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              workspaceMode === 'depth_studio'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            استوديو عمق البنك (٢٥ سؤالًا / مهارة)
          </button>
        </div>
        <div className="text-xs text-slate-500 px-2">
          {workspaceMode === 'depth_studio'
            ? 'الإنتاج المرحلي المتدرّج · فحص آلي من ١٢ معيارًا · منع التكرار'
            : 'استعراض شامل وتصفية ومراجعة فردية لجميع الأسئلة'}
        </div>
      </div>

      {workspaceMode === 'depth_studio' ? (
        <QuestionBankDepthStudio
          canReview={canReview}
          canAuthor={canAuthor}
          refreshSignal={depthRefreshSignal}
          onOpenQuestionDetail={(q) => setActiveQuestion(q)}
          onBankMutated={(msg) => {
            setFeedbackNotice(msg);
            void loadMeta();
            void loadQuestions();
          }}
        />
      ) : (
        <>
          {/* Live Summary KPI Strip */}
          {summary && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>إجمالي الأسئلة</span>
              <FileCheck2 className="w-4 h-4 text-[#0F5C5C]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.total}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              عبر {summary.byType.length} أنماط أسئلة مختلفة
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>معتمدة ومنشورة</span>
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.publishedAndApproved}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              متاحة للتدريب والاختبارات
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>بانتظار المراجعة البشرية</span>
              <ShieldAlert className="w-4 h-4 text-[#0369A1]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.pendingReview}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              يحتاج تعديل: {summary.totals.needsRevision}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>مولّد بالذكاء بانتظار الاعتماد</span>
              <Sparkles className="w-4 h-4 text-[#B45309]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.aiPendingReview}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              مغلق النشر حتى الاعتماد البشري
            </div>
          </div>
        </section>
      )}

      {/* Segmented Review Queue Tabs (Super Admin & Academic Supervisor) */}
      {canReview && (
        <section
          aria-label="قائمة المراجعة التربوية"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
            {[
              { id: 'all' as QueueTab, label: `الكل (${summary?.totals.total ?? questions.length})` },
              {
                id: 'pending_review' as QueueTab,
                label: `بانتظار المراجعة (${summary?.totals.pendingReview ?? 0})`,
              },
              {
                id: 'approved_published' as QueueTab,
                label: `منشور ومعتمد (${summary?.totals.publishedAndApproved ?? 0})`,
              },
              {
                id: 'needs_revision' as QueueTab,
                label: `يحتاج تعديل (${summary?.totals.needsRevision ?? 0})`,
              },
              {
                id: 'ai_generated' as QueueTab,
                label: `مولّد بالذكاء الاصطناعي (${summary?.totals.aiPendingReview ?? 0})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQueueTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  queueTab === tab.id
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(summary?.totals.pendingReview ?? 0) > 0 && !confirmApproveAll && (
            <button
              type="button"
              disabled={approvingAll}
              onClick={() => setConfirmApproveAll(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-xl shadow-xs cursor-pointer"
            >
              {approvingAll ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>
                {approvingAll
                  ? 'جارٍ اعتماد ونشر الأسئلة...'
                  : `اعتماد ونشر كل المجتازة للفحص (${summary?.totals.pendingReview ?? 0})`}
              </span>
            </button>
          )}

          {confirmApproveAll && (
            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-xs font-medium text-emerald-900">
                تأكيد اعتماد ونشر جميع الأسئلة المجتازة للفحص الآلي دفعة واحدة؟
              </span>
              <button
                type="button"
                disabled={approvingAll}
                onClick={() => void handleBulkApproveAllPending()}
                className="px-3 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer"
              >
                تأكيد النشر
              </button>
              <button
                type="button"
                disabled={approvingAll}
                onClick={() => setConfirmApproveAll(false)}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          )}
        </section>
      )}

      {/* Multi-Dimensional Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في نص السؤال أو رمز المهارة..."
            className="w-full pr-9 pl-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>

        <select
          aria-label="تصفية حسب المجال"
          value={subjectFilter}
          onChange={(e) => {
            setSubjectFilter(e.target.value);
            setUnitFilter('all');
            setSkillFilter('all');
          }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">جميع المجالات (٨)</option>
          {subjects.map((sub) => (
            <option key={sub.code} value={sub.code}>
              {sub.code} — {sub.nameAr}
            </option>
          ))}
        </select>

        {filteredUnitOptions.length > 0 && (
          <select
            aria-label="تصفية حسب الوحدة الدراسية"
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setSkillFilter('all');
            }}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white max-w-[220px]"
          >
            <option value="all">جميع الوحدات ({filteredUnitOptions.length})</option>
            {filteredUnitOptions.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.title} ({u.subjectNameAr})
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="تصفية حسب المهارة"
          value={skillFilter}
          onChange={(e) => setSkillFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white max-w-[220px]"
        >
          <option value="all">جميع المهارات ({filteredSkillOptions.length})</option>
          {filteredSkillOptions.map((sk) => (
            <option key={sk.id} value={String(sk.id)}>
              {sk.microSkillTag ? `${sk.microSkillTag} · ` : ''}
              {sk.skillCode} — {sk.title}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب نوع السؤال"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">كل أنواع الأسئلة (١٠)</option>
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t].labelAr}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب الصعوبة"
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">كل مستويات الصعوبة</option>
          {[1, 2, 3, 4, 5].map((lvl) => (
            <option key={lvl} value={String(lvl)}>
              صعوبة {lvl}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب الفئة الصفية"
          value={gradeBandFilter}
          onChange={(e) => setGradeBandFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">كل الفئات الصفية</option>
          {GRADE_BANDS.map((gb) => (
            <option key={gb} value={gb}>
              {GRADE_BAND_LABELS[gb]}
            </option>
          ))}
        </select>
      </section>

      {/* Questions Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل أسئلة البنك...</div>
        ) : questions.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              لا توجد أسئلة مطابقة لمعايير التصفية الحالية.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer"
            >
              إعادة ضبط جميع المرشحات
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">السؤال والمهارة</th>
                  <th className="px-4 py-3 font-medium">النوع</th>
                  <th className="px-4 py-3 font-medium">الصعوبة والصف</th>
                  <th className="px-4 py-3 font-medium">المصدر</th>
                  <th className="px-5 py-3 font-medium">المراجعة والنشر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {questions.map((q) => {
                  const reviewTone =
                    q.reviewStatus === 'approved'
                      ? 'text-emerald-700'
                      : q.reviewStatus === 'pending_review'
                      ? 'text-[#0369A1]'
                      : 'text-amber-700';

                  return (
                    <tr
                      key={q.id}
                      onClick={() => setActiveQuestion(q)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5 min-w-[300px]">
                        <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
                          <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                            {q.skillCode}
                          </span>
                          <span>·</span>
                          <span className="truncate">{q.skillTitle}</span>
                        </div>
                        <div className="text-sm font-medium text-slate-900 line-clamp-2 leading-relaxed">
                          {q.questionText}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                        <div>
                          {QUESTION_TYPE_LABELS[q.questionType as QuestionType]?.labelAr ??
                            q.questionType}
                        </div>
                        {q.rubricJson && (
                          <div className="text-[11px] text-slate-400">معايير Rubric</div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        <div>مستوى {q.difficultyLevel} / ٥</div>
                        <div className="text-[11px] text-slate-400">
                          {GRADE_BAND_LABELS[q.gradeBand as GradeBand] ?? q.gradeBand}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        {q.aiGenerated ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[#B45309]">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>مولّد ذكيًا</span>
                          </span>
                        ) : (
                          <span className="text-slate-600">تأليف تربوي</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                        <div className={`font-medium ${reviewTone}`}>
                          {REVIEW_STATUS_LABELS[q.reviewStatus as QuestionReviewStatus] ??
                            q.reviewStatus}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {QUESTION_PUBLISH_LABELS[q.publishStatus as QuestionPublishStatus] ??
                            q.publishStatus}{' '}
                          · v{q.version}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}

      {/* Question Detail Drawer with Review Gate + Live Server Grading Tester */}
      {activeQuestion && (
        <QuestionDetailDrawer
          question={activeQuestion}
          canEdit={canReview}
          canReview={canReview}
          onClose={() => setActiveQuestion(null)}
          onEdit={(q) => setEditorQuestion(q)}
          onUpdated={handleQuestionMutated}
        />
      )}

      {/* Question Authoring / Edit Modal (Manual Entry) */}
      {editorQuestion !== undefined && (
        <QuestionEditorModal
          units={units}
          skills={skills}
          existingQuestion={editorQuestion}
          defaultUnitId={unitFilter !== 'all' ? Number(unitFilter) : undefined}
          defaultSkillId={skillFilter !== 'all' ? Number(skillFilter) : undefined}
          onClose={() => setEditorQuestion(undefined)}
          onSaved={(saved) => handleQuestionMutated(saved)}
        />
      )}

      {/* AI Question Draft Generator Modal (Mandatory Human Review Gate) */}
      {aiDraftModalOpen && (
        <AiQuestionDraftModal
          organizationId={activeOrgId}
          units={units}
          skills={skills}
          defaultUnitId={unitFilter !== 'all' ? Number(unitFilter) : undefined}
          defaultSkillId={skillFilter !== 'all' ? Number(skillFilter) : undefined}
          onClose={() => setAiDraftModalOpen(false)}
          onGenerated={handleAiGenerated}
        />
      )}

      {/* IMS QTI v2.1 (.zip) Import Modal */}
      {qtiImportModalOpen && (
        <QtiImportModal
          units={units}
          skills={skills}
          defaultUnitId={unitFilter !== 'all' ? Number(unitFilter) : undefined}
          defaultSkillId={skillFilter !== 'all' ? Number(skillFilter) : undefined}
          onClose={() => setQtiImportModalOpen(false)}
          onImported={handleQtiImported}
        />
      )}
    </div>
  );
}
