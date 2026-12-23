import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ClipboardCheck,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../shared/questions.ts';
import type {
  BankDepthOverviewDto,
  BankDepthQuestionReviewItemDto,
  QuestionDto,
  SkillBankDepthDetailDto,
} from '../../shared/types.ts';

interface QuestionBankDepthStudioProps {
  canReview: boolean;
  canAuthor: boolean;
  refreshSignal?: number;
  onOpenQuestionDetail: (question: QuestionDto) => void;
  onBankMutated: (notice: string) => void;
}

const MATRIX_TYPE_ORDER: Array<
  'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification'
> = ['mcq', 'true_false', 'fill_blank', 'error_spotting', 'classification'];

const MATRIX_TYPE_AR: Record<
  'mcq' | 'true_false' | 'fill_blank' | 'error_spotting' | 'classification',
  string
> = {
  mcq: 'اختيار من متعدد',
  true_false: 'صح وخطأ',
  fill_blank: 'إكمال الفراغ',
  error_spotting: 'تحديد موضع الخطأ',
  classification: 'تصنيف وترتيب',
};

const DIFFICULTY_AR: Record<1 | 2 | 3 | 4, string> = {
  1: 'المستوى ١ (تأسيسي)',
  2: 'المستوى ٢ (تطبيقي)',
  3: 'المستوى ٣ (تحليلي)',
  4: 'المستوى ٤ (إثرائي)',
};

type QueueFilter = 'all_pending' | 'qa_passed' | 'needs_fix' | 'approved';

export function QuestionBankDepthStudio({
  canReview,
  canAuthor,
  refreshSignal = 0,
  onOpenQuestionDetail,
  onBankMutated,
}: QuestionBankDepthStudioProps) {
  const [overview, setOverview] = useState<BankDepthOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [selectedStageCode, setSelectedStageCode] = useState<string>('stage_1_reading_spelling');
  const [unitSearch, setUnitSearch] = useState('');
  const [expandedUnitIds, setExpandedUnitIds] = useState<Set<number>>(new Set());
  const [selectedSkillId, setSelectedSkillId] = useState<number | null>(null);

  const [skillDetail, setSkillDetail] = useState<SkillBankDepthDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [batchSize, setBatchSize] = useState<number>(6);
  const [generating, setGenerating] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [approvingUnitId, setApprovingUnitId] = useState<number | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);

  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all_pending');
  const [expandedQaIds, setExpandedQaIds] = useState<Set<number>>(new Set());
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const res = await apiClient.getBankDepthOverview();
      setOverview(res.overview);

      // Auto-select first unit & skill in Stage 1 on initial load
      if (!selectedSkillId && res.overview.units.length > 0) {
        const stageUnits = res.overview.units.filter((u) => u.stageCode === selectedStageCode);
        const firstUnit = stageUnits[0] ?? res.overview.units[0];
        if (firstUnit) {
          setExpandedUnitIds(new Set([firstUnit.unitId]));
          if (firstUnit.skills.length > 0) {
            setSelectedSkillId(firstUnit.skills[0].skillId);
          }
        }
      }
    } catch (err) {
      setOverviewError(
        err instanceof Error ? err.message : 'تعذّر تحميل بيانات استوديو عمق بنك الأسئلة.'
      );
    } finally {
      setLoadingOverview(false);
    }
  }, [selectedSkillId, selectedStageCode]);

  const loadSkillDetail = useCallback(async (skillId: number, size: number) => {
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const res = await apiClient.getSkillBankDepthDetail(skillId, size);
      setSkillDetail(res.detail);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'تعذّر تحميل تفاصيل مصفوفة المهارة.');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, refreshSignal]);

  useEffect(() => {
    if (selectedSkillId) {
      void loadSkillDetail(selectedSkillId, batchSize);
    }
  }, [selectedSkillId, batchSize, loadSkillDetail, refreshSignal]);

  const stageUnits = useMemo(() => {
    if (!overview) return [];
    const q = unitSearch.trim().toLowerCase();
    return overview.units
      .filter((u) => u.stageCode === selectedStageCode)
      .filter((u) => {
        if (!q) return true;
        return (
          u.title.toLowerCase().includes(q) ||
          u.unitCode.toLowerCase().includes(q) ||
          u.skills.some(
            (s) => s.title.toLowerCase().includes(q) || s.skillCode.toLowerCase().includes(q)
          )
        );
      });
  }, [overview, selectedStageCode, unitSearch]);

  const handleSelectStage = (stageCode: string) => {
    setSelectedStageCode(stageCode);
    setActionBanner(null);
    if (!overview) return;
    const unitsInStage = overview.units.filter((u) => u.stageCode === stageCode);
    if (unitsInStage.length > 0) {
      setExpandedUnitIds(new Set([unitsInStage[0].unitId]));
      if (unitsInStage[0].skills.length > 0) {
        setSelectedSkillId(unitsInStage[0].skills[0].skillId);
      }
    }
  };

  const toggleUnitExpanded = (unitId: number) => {
    setExpandedUnitIds((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const toggleQaExpanded = (questionId: number) => {
    setExpandedQaIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  const handleGenerateBatch = async () => {
    if (!selectedSkillId || generating) return;
    setGenerating(true);
    setActionBanner(null);
    try {
      const res = await apiClient.generateStagedSkillBatch(selectedSkillId, batchSize);
      setSkillDetail(res.detail);
      setQueueFilter('all_pending');
      const dupPart =
        res.duplicateRejectedCount > 0
          ? ` · واستُبعد (${res.duplicateRejectedCount}) لارتفاع التشابه`
          : '';
      const msg = `تم إنتاج (${res.createdCount}) أسئلة جديدة للمهارة (اجتاز منها الفحص الآلي ${res.qaPassedCount}${dupPart}) وحُفظت بانتظار المراجعة التحريرية.`;
      setActionBanner({ tone: 'success', message: msg });
      onBankMutated(msg);
      await loadOverview();
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر توليد الدفعة المكمّلة لهذه المهارة.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleAuditSkill = async () => {
    if (!selectedSkillId || auditing) return;
    setAuditing(true);
    setActionBanner(null);
    try {
      const res = await apiClient.auditSkillQuestionsQa(selectedSkillId);
      const msg = `اكتمل الفحص الآلي لـ (${res.audit.auditedCount}) أسئلة: اجتاز (${res.audit.passedCount}) بمتوسط جودة ${res.audit.averageScore}%، ويحتاج تنقيحًا (${res.audit.flaggedCount}).`;
      setActionBanner({ tone: 'success', message: msg });
      await Promise.all([loadSkillDetail(selectedSkillId, batchSize), loadOverview()]);
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر تنفيذ التدقيق الآلي للمهارة.',
      });
    } finally {
      setAuditing(false);
    }
  };

  const handleBulkApproveQaPassed = async () => {
    if (!selectedSkillId || bulkApproving || !canReview) return;
    setBulkApproving(true);
    setActionBanner(null);
    try {
      const res = await apiClient.bulkApproveBankDepthQuestions({
        skillId: selectedSkillId,
        onlyQaPassed: true,
      });
      if (res.approvedCount === 0) {
        setActionBanner({
          tone: 'error',
          message: 'لا توجد مسودات مجتازة للفحص الآلي جاهزة للاعتماد في هذه المهارة حاليًا.',
        });
      } else {
        const msg = `تم اعتماد ونشر (${res.approvedCount}) أسئلة مجتازة للفحص الآلي في البنك المعتمد.`;
        setActionBanner({ tone: 'success', message: msg });
        onBankMutated(msg);
        await Promise.all([loadSkillDetail(selectedSkillId, batchSize), loadOverview()]);
      }
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر الاعتماد الجماعي للدفعة.',
      });
    } finally {
      setBulkApproving(false);
    }
  };

  const handleBulkApproveUnit = async (unitId: number, unitTitle: string) => {
    if (approvingUnitId !== null || !canReview) return;
    setApprovingUnitId(unitId);
    setActionBanner(null);
    try {
      const res = await apiClient.bulkApproveBankDepthQuestions({
        unitId,
        onlyQaPassed: true,
      });
      if (res.approvedCount === 0) {
        setActionBanner({
          tone: 'error',
          message: 'لا توجد مسودات مجتازة للفحص الآلي جاهزة للاعتماد في هذه الوحدة حاليًا.',
        });
      } else {
        const msg = `تم اعتماد ونشر (${res.approvedCount}) سؤالًا مجتازًا للفحص الآلي ضمن «${unitTitle}» في البنك المعتمد.`;
        setActionBanner({ tone: 'success', message: msg });
        onBankMutated(msg);
        await Promise.all([
          loadOverview(),
          selectedSkillId ? loadSkillDetail(selectedSkillId, batchSize) : Promise.resolve(),
        ]);
      }
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر الاعتماد الجماعي لأسئلة الوحدة.',
      });
    } finally {
      setApprovingUnitId(null);
    }
  };

  const handleBulkApproveAll = async () => {
    if (approvingAll || !canReview) return;
    setApprovingAll(true);
    setConfirmApproveAll(false);
    setActionBanner(null);
    try {
      const res = await apiClient.bulkApproveBankDepthQuestions({
        approveAll: true,
        onlyQaPassed: true,
      });
      if (res.approvedCount === 0) {
        setActionBanner({
          tone: 'error',
          message: 'لا توجد مسودات مجتازة للفحص الآلي بانتظار الاعتماد حاليًا.',
        });
      } else {
        const skippedNote =
          res.skippedCount > 0
            ? ` (وتم تخطي ${res.skippedCount.toLocaleString('ar-EG')} سؤالًا غير مجتاز للفحص الآلي).`
            : '.';
        const msg = `تم اعتماد ونشر (${res.approvedCount.toLocaleString('ar-EG')}) سؤالًا مجتازًا للفحص الآلي عبر جميع الوحدات دفعة واحدة${skippedNote}`;
        setActionBanner({ tone: 'success', message: msg });
        onBankMutated(msg);
        await Promise.all([
          loadOverview(),
          selectedSkillId ? loadSkillDetail(selectedSkillId, batchSize) : Promise.resolve(),
        ]);
      }
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر الاعتماد الجماعي لجميع الأسئلة.',
      });
    } finally {
      setApprovingAll(false);
    }
  };

  const handleReviewSingle = async (
    questionId: number,
    action: 'approve_publish' | 'needs_revision' | 'reject'
  ) => {
    if (!selectedSkillId || !canReview) return;
    setReviewingId(questionId);
    setActionBanner(null);
    try {
      if (action === 'approve_publish') {
        await apiClient.reviewQuestion(questionId, {
          reviewStatus: 'approved',
          publishStatus: 'published',
        });
        onBankMutated('تم اعتماد السؤال ونشره في البنك المعتمد.');
      } else if (action === 'needs_revision') {
        await apiClient.reviewQuestion(questionId, {
          reviewStatus: 'needs_revision',
          publishStatus: 'draft',
        });
      } else {
        await apiClient.reviewQuestion(questionId, {
          reviewStatus: 'rejected',
          publishStatus: 'archived',
        });
      }
      await Promise.all([loadSkillDetail(selectedSkillId, batchSize), loadOverview()]);
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر تحديث حالة مراجعة السؤال.',
      });
    } finally {
      setReviewingId(null);
    }
  };

  const handleOpenInDrawer = async (questionId: number) => {
    setOpeningId(questionId);
    try {
      const res = await apiClient.getQuestionDetail(questionId);
      onOpenQuestionDetail(res.question);
    } catch (err) {
      setActionBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذّر فتح تفاصيل السؤال.',
      });
    } finally {
      setOpeningId(null);
    }
  };

  const qaPassedPendingCount = useMemo(() => {
    if (!skillDetail) return 0;
    return skillDetail.pendingQuestions.filter((q) => q.qaReport.passed).length;
  }, [skillDetail]);

  const activeUnitSummary = useMemo(() => {
    if (!overview || !skillDetail?.skill.unitId) return null;
    return overview.units.find((u) => u.unitId === skillDetail.skill.unitId) ?? null;
  }, [overview, skillDetail]);

  const displayedQueueItems: BankDepthQuestionReviewItemDto[] = useMemo(() => {
    if (!skillDetail) return [];
    if (queueFilter === 'approved') return skillDetail.approvedQuestions;
    if (queueFilter === 'qa_passed') {
      return skillDetail.pendingQuestions.filter((q) => q.qaReport.passed);
    }
    if (queueFilter === 'needs_fix') {
      return skillDetail.pendingQuestions.filter((q) => !q.qaReport.passed);
    }
    return skillDetail.pendingQuestions;
  }, [skillDetail, queueFilter]);

  const upcomingSlotSummary = useMemo(() => {
    if (!skillDetail) return [];
    const counts = new Map<string, number>();
    for (const s of skillDetail.matrix.nextBatchSlots) {
      counts.set(s.questionType, (counts.get(s.questionType) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([type, count]) => ({
      type: type as keyof typeof MATRIX_TYPE_AR,
      count,
    }));
  }, [skillDetail]);

  if (loadingOverview && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-[#0F5C5C] mx-auto mb-2" />
        جارٍ تحميل خريطة عمق بنك الأسئلة (٥٠ وحدة · ٤٠٠ مهارة مصغّرة)...
      </div>
    );
  }

  if (overviewError && !overview) {
    return (
      <div className="bg-white border border-rose-200 rounded-xl p-6 text-sm text-rose-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{overviewError}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-rose-300 rounded-lg hover:bg-rose-50 cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  if (!overview) return null;

  return (
    <div className="space-y-5">
      {/* Top Progress Strip + 5-Stage Roadmap */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="text-xs font-medium text-[#0F5C5C]">
              خطة تعميق بنك الأسئلة · ٢٥ سؤالًا فريدًا لكل مهارة مصغّرة · ٥ مراحل تنفيذية
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              استوديو الإنتاج المرحلي والفحص اللغوي الآلي
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
            <div>
              المعتمد:{' '}
              <strong className="text-slate-900 font-semibold">
                {overview.totals.totalApprovedQuestions.toLocaleString('ar-EG')}
              </strong>{' '}
              / {overview.totals.totalTargetQuestions.toLocaleString('ar-EG')}
            </div>
            <span className="text-slate-300">·</span>
            <div>
              قيد المراجعة:{' '}
              <strong className="text-amber-700 font-semibold">
                {overview.totals.totalPendingQuestions.toLocaleString('ar-EG')}
              </strong>
            </div>
            <span className="text-slate-300">·</span>
            <div>
              نسبة الإنجاز:{' '}
              <strong className="text-[#0F5C5C] font-semibold">
                {overview.totals.completionPercent}%
              </strong>
            </div>
            {canReview && overview.totals.totalPendingQuestions > 0 && !confirmApproveAll && (
              <button
                type="button"
                disabled={approvingAll}
                onClick={() => setConfirmApproveAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {approvingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>
                  {approvingAll
                    ? 'جارٍ اعتماد ونشر الكل...'
                    : `اعتماد ونشر الكل (${overview.totals.totalPendingQuestions.toLocaleString('ar-EG')})`}
                </span>
              </button>
            )}
            {canReview && confirmApproveAll && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="text-xs font-medium text-emerald-900">
                  تأكيد نشر جميع المجتازة للفحص الآلي؟
                </span>
                <button
                  type="button"
                  disabled={approvingAll}
                  onClick={() => void handleBulkApproveAll()}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer"
                >
                  تأكيد
                </button>
                <button
                  type="button"
                  disabled={approvingAll}
                  onClick={() => setConfirmApproveAll(false)}
                  className="px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                void loadOverview();
                if (selectedSkillId) void loadSkillDetail(selectedSkillId, batchSize);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {/* 5-Stage Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5">
          {overview.stages.map((stage) => {
            const active = stage.code === selectedStageCode;
            return (
              <button
                key={stage.code}
                type="button"
                onClick={() => handleSelectStage(stage.code)}
                className={`text-right p-3 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F5C5C]/[0.06] border-[#0F5C5C] text-slate-900'
                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className={active ? 'text-[#0F5C5C]' : 'text-slate-800'}>
                    {stage.titleAr}
                  </span>
                  <span className="tabular-nums text-[11px] font-medium text-slate-500">
                    {stage.completionPercent}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {stage.unitCount} وحدة · {stage.skillCount} مهارة · {stage.approvedCount}/
                  {stage.targetCount}
                  {stage.pendingCount > 0 ? ` · +${stage.pendingCount} للمراجعة` : ''}
                </div>
                <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${active ? 'bg-[#0F5C5C]' : 'bg-slate-400'}`}
                    style={{ width: `${Math.max(stage.completionPercent, stage.approvedCount > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Action Feedback Banner */}
      {actionBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            actionBanner.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionBanner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span>{actionBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="font-medium hover:underline shrink-0 cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Two-Zone Editorial Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Right Zone (33%): Units & Micro-Skills Depth Navigator */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                وحدات ومهارات المرحلة ({stageUnits.length})
              </span>
              <span className="text-slate-500 tabular-nums">الهدف: ٢٥ / مهارة</span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="ابحث باسم الوحدة أو المهارة أو الرمز..."
                className="w-full pr-8 pl-3 py-2 text-xs bg-[#FAFAF8] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
              />
            </div>
          </div>

          <div className="max-h-[680px] overflow-y-auto divide-y divide-slate-100">
            {stageUnits.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                لا توجد وحدات مطابقة لبحثك ضمن هذه المرحلة.
              </div>
            ) : (
              stageUnits.map((unit) => {
                const isExpanded = expandedUnitIds.has(unit.unitId) || unitSearch.trim().length > 0;
                return (
                  <div key={unit.unitId}>
                    <button
                      type="button"
                      onClick={() => toggleUnitExpanded(unit.unitId)}
                      className="w-full text-right px-3.5 py-3 hover:bg-slate-50 transition-colors flex items-start justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {unit.subjectNameAr} · الصفوف {unit.minGrade}–{unit.maxGrade}
                        </div>
                        <div className="text-xs font-semibold text-slate-900 mt-0.5 truncate">
                          {unit.title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                          معتمد {unit.approvedCount} / {unit.targetCount}
                          {unit.pendingCount > 0 && (
                            <span className="text-amber-700 font-medium">
                              {' '}
                              · +{unit.pendingCount} للمراجعة
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 pt-1">
                        <span className="text-[11px] font-semibold text-[#0F5C5C] tabular-nums">
                          {unit.completionPercent}%
                        </span>
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronLeft className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="bg-[#FAFAF8] border-t border-slate-100 divide-y divide-slate-100">
                        {canReview && unit.qaPassedPendingCount > 0 && (
                          <div className="px-3.5 py-2.5 bg-emerald-50/70 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-emerald-950 tabular-nums">
                              جاهز للاعتماد في الوحدة: {unit.qaPassedPendingCount} سؤالًا
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleBulkApproveUnit(unit.unitId, unit.title)}
                              disabled={approvingUnitId !== null}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              {approvingUnitId === unit.unitId ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ClipboardCheck className="w-3 h-3" />
                              )}
                              <span>اعتماد الوحدة</span>
                            </button>
                          </div>
                        )}
                        {unit.skills.map((sk) => {
                          const isSelected = sk.skillId === selectedSkillId;
                          return (
                            <button
                              key={sk.skillId}
                              type="button"
                              onClick={() => {
                                setSelectedSkillId(sk.skillId);
                                setActionBanner(null);
                              }}
                              className={`w-full text-right px-4 py-2.5 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-teal-50/90 border-r-2 border-r-[#0F5C5C]'
                                  : 'hover:bg-white'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-mono text-slate-500">
                                  {sk.skillCode}
                                </span>
                                <span className="text-[11px] tabular-nums font-medium text-slate-700">
                                  {sk.approvedCount}/{sk.targetCount}
                                  {sk.pendingCount > 0 && (
                                    <span className="text-amber-700"> (+{sk.pendingCount})</span>
                                  )}
                                </span>
                              </div>
                              <div
                                className={`text-xs mt-0.5 leading-snug ${
                                  isSelected ? 'font-semibold text-[#0F5C5C]' : 'text-slate-800'
                                }`}
                              >
                                {sk.title}
                              </div>
                              <div className="mt-1.5 h-1 bg-slate-200/80 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#0F5C5C]"
                                  style={{ width: `${sk.completionPercent}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Left Zone (67%): 25-Question Psychometric Matrix + Staged Generator + QA Review Queue */}
        <div className="lg:col-span-8 space-y-4">
          {loadingDetail && !skillDetail ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-[#0F5C5C] mx-auto mb-2" />
              جارٍ تحليل مصفوفة المهارة وفحص الأسئلة...
            </div>
          ) : detailError ? (
            <div className="bg-white border border-rose-200 rounded-xl p-6 text-sm text-rose-800">
              {detailError}
            </div>
          ) : !skillDetail ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              اختر مهارة مصغّرة من القائمة الجانبية لاستعراض مصفوفة الـ ٢٥ سؤالًا وتوليد الدفعات المكمّلة.
            </div>
          ) : (
            <>
              {/* Skill Header + 25-Question Psychometric Matrix */}
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <div className="text-xs text-slate-500">
                      {skillDetail.skill.subjectNameAr} · {skillDetail.skill.unitTitle ?? 'وحدة مهارية'} ·{' '}
                      <span className="font-mono text-slate-700">{skillDetail.skill.skillCode}</span> ·
                      الصفوف {skillDetail.skill.minGrade}–{skillDetail.skill.maxGrade}
                      {skillDetail.skill.isUnitMasteryExam ? ' · اختبار إتقان وحدة (بلا تلميحات)' : ''}
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900 mt-1">
                      {skillDetail.skill.title}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">{skillDetail.skill.description}</p>
                  </div>

                  {canReview && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeUnitSummary && activeUnitSummary.qaPassedPendingCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleBulkApproveUnit(
                              activeUnitSummary.unitId,
                              activeUnitSummary.title
                            )
                          }
                          disabled={approvingUnitId !== null}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {approvingUnitId === activeUnitSummary.unitId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ClipboardCheck className="w-3.5 h-3.5" />
                          )}
                          <span>
                            اعتماد ونشر مجتازات الوحدة كاملة ({activeUnitSummary.qaPassedPendingCount})
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleAuditSkill()}
                        disabled={auditing}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-60 cursor-pointer"
                      >
                        {auditing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-[#0F5C5C]" />
                        )}
                        <span>تدقيق أسئلة المهارة آليًا</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Matrix Breakdown: 5 Objective Types + 4 Difficulty Tiers */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-lg p-3.5 bg-[#FAFAF8]">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800 mb-2.5">
                      <span>توزيع الأنماط الخمسة (الهدف: ٢٥)</span>
                      <span className="tabular-nums text-[#0F5C5C]">
                        معتمد {skillDetail.matrix.currentApprovedCount} · قيد المراجعة{' '}
                        {skillDetail.matrix.currentPendingCount}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {MATRIX_TYPE_ORDER.map((t) => {
                        const row = skillDetail.matrix.byType[t];
                        const pct = Math.min(100, Math.round((row.current / row.target) * 100));
                        return (
                          <div key={t} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-slate-700">{MATRIX_TYPE_AR[t]}</span>
                              <span className="tabular-nums text-slate-600">
                                <strong className="text-slate-900">{row.current}</strong> / {row.target}
                                {row.missing > 0 ? (
                                  <span className="text-amber-700"> (ناقص {row.missing})</span>
                                ) : (
                                  <span className="text-emerald-700"> (مكتمل)</span>
                                )}
                              </span>
                            </div>
                            <div className="h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${row.missing === 0 ? 'bg-emerald-600' : 'bg-[#0F5C5C]'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg p-3.5 bg-[#FAFAF8] flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-800 mb-2.5">
                        <span>تدرّج مستويات الصعوبة (١–٤)</span>
                        <span className="tabular-nums text-slate-500">
                          المتبقي للهدف: {skillDetail.matrix.remainingToTarget}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {([1, 2, 3, 4] as const).map((d) => {
                          const row = skillDetail.matrix.byDifficulty[d];
                          const pct = Math.min(100, Math.round((row.current / row.target) * 100));
                          return (
                            <div key={d} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-700">{DIFFICULTY_AR[d]}</span>
                                <span className="tabular-nums text-slate-600">
                                  <strong className="text-slate-900">{row.current}</strong> /{' '}
                                  {row.target}
                                </span>
                              </div>
                              <div className="h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#0F5C5C]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200 text-[11px] text-slate-600">
                      <Layers className="w-3.5 h-3.5 text-[#0F5C5C] inline ml-1" />
                      السحب الذكي للطلبة يمنع تكرار أي سؤال عبر الجلسات حتى استنفاد رصيد المهارة كاملًا.
                    </div>
                  </div>
                </div>

                {/* Staged Batch Generator Bar */}
                {canAuthor && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-900">
                        توليد دفعة مرحلية مكمّلة (فحص آلي من ١٢ معيارًا + منع التكرار الدلالي)
                      </div>
                      {upcomingSlotSummary.length > 0 ? (
                        <div className="text-[11px] text-slate-600">
                          ستُنتج الدفعة القادمة:{' '}
                          {upcomingSlotSummary
                            .map((s) => `${s.count} ${MATRIX_TYPE_AR[s.type]}`)
                            .join(' · ')}{' '}
                          — وتُحفظ كمسودات بانتظار اعتمادك قبل النشر.
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-700 font-medium">
                          استوفت هذه المهارة كامل مصفوفة الـ ٢٥ سؤالًا (بين المعتمدة والمسودات قيد المراجعة).
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={batchSize}
                        onChange={(e) => setBatchSize(Number(e.target.value))}
                        disabled={generating}
                        aria-label="حجم الدفعة"
                        className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-[#0F5C5C]"
                      >
                        <option value={4}>دفعة ٤ أسئلة</option>
                        <option value={6}>دفعة ٦ أسئلة (موصى به)</option>
                        <option value={8}>دفعة ٨ أسئلة</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => void handleGenerateBatch()}
                        disabled={generating || skillDetail.matrix.nextBatchSlots.length === 0}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {generating ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>جارٍ الصياغة والفحص الآلي...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>توليد الدفعة المكمّلة</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Editorial QA Review Queue */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {[
                      {
                        id: 'all_pending' as const,
                        label: `قيد المراجعة (${skillDetail.pendingQuestions.length})`,
                      },
                      {
                        id: 'qa_passed' as const,
                        label: `اجتاز الفحص الآلي (${qaPassedPendingCount})`,
                      },
                      {
                        id: 'needs_fix' as const,
                        label: `يحتاج تنقيحًا (${skillDetail.pendingQuestions.length - qaPassedPendingCount})`,
                      },
                      {
                        id: 'approved' as const,
                        label: `المعتمدة والمنشورة (${skillDetail.approvedQuestions.length})`,
                      },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setQueueFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                          queueFilter === tab.id
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {canReview && qaPassedPendingCount > 0 && queueFilter !== 'approved' && (
                    <button
                      type="button"
                      onClick={() => void handleBulkApproveQaPassed()}
                      disabled={bulkApproving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      {bulkApproving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ClipboardCheck className="w-3.5 h-3.5" />
                      )}
                      <span>اعتماد ونشر المجتازة للفحص ({qaPassedPendingCount})</span>
                    </button>
                  )}
                </div>

                {displayedQueueItems.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    {queueFilter === 'approved'
                      ? 'لا توجد أسئلة معتمدة ومنشورة في هذه المهارة بعد.'
                      : 'لا توجد مسودات في هذا التبويب حاليًا. يمكنك توليد دفعة جديدة مكمّلة للمصفوفة أعلاه.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {displayedQueueItems.map((item) => {
                      const typeLabel =
                        QUESTION_TYPE_LABELS[item.questionType as QuestionType]?.labelAr ??
                        item.questionType;
                      const qaOpen = expandedQaIds.has(item.id);
                      const simPct = Math.round((item.qaReport.maxSimilarity ?? 0) * 100);
                      const isPending =
                        item.reviewStatus === 'pending_review' ||
                        item.reviewStatus === 'needs_revision';

                      return (
                        <article key={item.id} className="p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5 text-slate-600 tabular-nums">
                              <span className="font-semibold text-slate-900">{typeLabel}</span>
                              <span>·</span>
                              <span>المستوى {item.difficultyLevel}</span>
                              <span>·</span>
                              <span>المرحلة {item.gradeBand}</span>
                              <span>·</span>
                              <span
                                className={
                                  item.qaReport.passed
                                    ? 'text-emerald-700 font-semibold'
                                    : 'text-rose-700 font-semibold'
                                }
                              >
                                جودة آلية: {item.qaReport.score}/100 (
                                {item.qaReport.passed ? 'اجتاز ١٢ معيارًا' : 'ملاحظات مانعة'})
                              </span>
                              <span>·</span>
                              <span className={simPct >= 55 ? 'text-amber-700' : 'text-slate-500'}>
                                التشابه: {simPct}%
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => toggleQaExpanded(item.id)}
                                className="text-[11px] font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                              >
                                {qaOpen ? 'إخفاء تقرير الفحص' : 'تقرير الفحص (١٢ معيارًا)'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleOpenInDrawer(item.id)}
                                disabled={openingId === item.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>معاينة وتعديل</span>
                              </button>
                            </div>
                          </div>

                          {/* Question Stem */}
                          <p className="text-sm font-medium text-slate-900 leading-relaxed">
                            {item.questionText}
                          </p>

                          {/* Options / Fill-blank / Classification Preview */}
                          {item.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {item.options.map((opt) => (
                                <div
                                  key={opt.optionKey}
                                  className={`px-2.5 py-1.5 rounded-md border ${
                                    opt.isCorrect
                                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950 font-medium'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className="font-mono ml-1.5 text-slate-500">
                                    ({opt.optionKey})
                                  </span>
                                  <span>{opt.optionText}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {item.questionType === 'fill_blank' &&
                            Array.isArray(item.answerKeyJson?.acceptedAnswers) && (
                              <div className="text-xs bg-emerald-50/60 border border-emerald-200 rounded-md px-3 py-1.5 text-emerald-950">
                                الإجابات المقبولة:{' '}
                                {(item.answerKeyJson.acceptedAnswers as string[]).join(' · ')}
                              </div>
                            )}

                          {item.questionType === 'classification' &&
                            Array.isArray(item.answerKeyJson?.categories) && (
                              <div className="text-xs bg-slate-50 border border-slate-200 rounded-md px-3 py-2 space-y-1 text-slate-700">
                                <div>
                                  <strong className="text-slate-900">الفئات:</strong>{' '}
                                  {(
                                    item.answerKeyJson.categories as Array<{
                                      key: string;
                                      label: string;
                                    }>
                                  )
                                    .map((c) => c.label)
                                    .join(' · ')}
                                </div>
                                {Array.isArray(item.answerKeyJson.items) && (
                                  <div>
                                    <strong className="text-slate-900">العناصر:</strong>{' '}
                                    {(
                                      item.answerKeyJson.items as Array<{
                                        key: string;
                                        text: string;
                                      }>
                                    )
                                      .map((it) => it.text)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                            )}

                          <div className="text-xs text-slate-600 bg-[#FAFAF8] border border-slate-100 rounded-md px-3 py-2">
                            <strong className="text-slate-800">التفسير التربوي:</strong>{' '}
                            {item.explanation}
                          </div>

                          {/* Blocking issues or warnings */}
                          {(item.qaReport.blockingIssues.length > 0 ||
                            item.qaReport.warnings.length > 0) && (
                            <div className="space-y-1 text-xs">
                              {item.qaReport.blockingIssues.map((issue, idx) => (
                                <div
                                  key={`b-${idx}`}
                                  className="flex items-center gap-1.5 text-rose-800 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5"
                                >
                                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{issue}</span>
                                </div>
                              ))}
                              {item.qaReport.warnings.map((warn, idx) => (
                                <div
                                  key={`w-${idx}`}
                                  className="flex items-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{warn}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Expandable 12-Rule Checklist */}
                          {qaOpen && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px]">
                              {item.qaReport.checks.map((chk) => (
                                <div
                                  key={chk.ruleId}
                                  className="p-2 rounded-md border border-slate-200 bg-white flex items-start gap-2"
                                >
                                  {chk.status === 'pass' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                  ) : chk.status === 'warning' ? (
                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                                  )}
                                  <div>
                                    <div className="font-semibold text-slate-800">{chk.labelAr}</div>
                                    <div className="text-slate-500">{chk.detailAr}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Per-item Reviewer Action Bar */}
                          {canReview && isPending && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => void handleReviewSingle(item.id, 'approve_publish')}
                                disabled={reviewingId === item.id || !item.qaReport.passed}
                                title={
                                  !item.qaReport.passed
                                    ? 'يرجى معالجة الملاحظات المانعة عبر «معاينة وتعديل» أولًا'
                                    : undefined
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-45 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>اعتماد ونشر</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleReviewSingle(item.id, 'needs_revision')}
                                disabled={reviewingId === item.id}
                                className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md disabled:opacity-45 cursor-pointer"
                              >
                                يحتاج تعديلًا
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleReviewSingle(item.id, 'reject')}
                                disabled={reviewingId === item.id}
                                className="px-3 py-1.5 text-xs font-medium text-rose-800 bg-white border border-rose-200 hover:bg-rose-50 rounded-md disabled:opacity-45 cursor-pointer"
                              >
                                رفض وأرشفة
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
