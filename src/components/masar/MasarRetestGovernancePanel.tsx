import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_INVALIDATION_CATEGORY_LABELS,
  type MasarAttemptStatus,
  type MasarInvalidationCategory,
  type MasarRetestGovernanceItemDto,
  type MasarRetestGovernanceOverviewDto,
} from '../../shared/masar.ts';

interface MasarRetestGovernancePanelProps {
  organizationId: number;
  onGovernanceChanged?: () => void;
}

type GovernanceSubTab = 'pending' | 'candidates' | 'archive';

const ATTEMPT_STATUS_AR: Record<MasarAttemptStatus, string> = {
  preflight: 'فحص الجاهزية',
  in_progress: 'قيد الأداء',
  suspended: 'معلّق',
  completed: 'مكتمل',
  terminated: 'أُغلق بقرار المراقب',
};

const QUICK_REQUEST_REASONS_AR = [
  'تسرّع وتخمين عشوائي واضح لا يعكس مستوى الطالب الفعلي.',
  'انقطاع الإنترنت أو خلل تقني في الجهاز منع الطالب من الإجابة الطبيعية.',
  'خلل غير مقصود في الكاميرا أو المتصفح تسبّب في إغلاق الجلسة.',
  'مخالفة نزاهة تستدعي إعادة الاختبار تحت إشراف مباشر.',
];

function formatDateTimeAr(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const MasarRetestGovernancePanel: React.FC<MasarRetestGovernancePanelProps> = ({
  organizationId,
  onGovernanceChanged,
}) => {
  const [overview, setOverview] = useState<MasarRetestGovernanceOverviewDto | null>(null);
  const [canAuthorizeRetest, setCanAuthorizeRetest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<GovernanceSubTab>('pending');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin/Supervisor Invalidation Modal
  const [invalidateTarget, setInvalidateTarget] = useState<MasarRetestGovernanceItemDto | null>(null);
  const [invalidateCategory, setInvalidateCategory] =
    useState<MasarInvalidationCategory>('rapid_guessing');
  const [invalidateReasonAr, setInvalidateReasonAr] = useState('');
  const [reopenSessionIfClosed, setReopenSessionIfClosed] = useState(true);
  const [submittingInvalidate, setSubmittingInvalidate] = useState(false);

  // Teacher Re-Test Review Request Modal
  const [requestTarget, setRequestTarget] = useState<MasarRetestGovernanceItemDto | null>(null);
  const [requestNoteAr, setRequestNoteAr] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);

  const loadGovernance = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiClient.getMasarRetestGovernance(organizationId);
        setOverview(res.overview);
        setCanAuthorizeRetest(res.canAuthorizeRetest);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل سجل حوكمة إعادة الاختبار.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [organizationId]
  );

  useEffect(() => {
    void loadGovernance(false);
  }, [loadGovernance]);

  // Auto-select candidates tab on first load if no pending requests exist
  useEffect(() => {
    if (!overview) return;
    if (
      subTab === 'pending' &&
      overview.pendingRequests.length === 0 &&
      overview.flaggedCandidates.length > 0
    ) {
      setSubTab('candidates');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview?.summary.pendingRequestsCount, overview?.summary.flaggedCandidatesCount]);

  const openInvalidateModal = (item: MasarRetestGovernanceItemDto) => {
    const suggestedCategory: MasarInvalidationCategory = item.rapidGuessFlag
      ? 'rapid_guessing'
      : item.status === 'terminated' || item.status === 'suspended' || item.violationCount >= 2
        ? 'integrity_breach'
        : 'technical_outage';
    setInvalidateTarget(item);
    setInvalidateCategory(suggestedCategory);
    setInvalidateReasonAr(
      item.retestRequestNoteAr || MASAR_INVALIDATION_CATEGORY_LABELS[suggestedCategory].defaultReasonAr
    );
    setReopenSessionIfClosed(true);
    setError(null);
  };

  const openRequestModal = (item: MasarRetestGovernanceItemDto) => {
    setRequestTarget(item);
    setRequestNoteAr(
      item.rapidGuessFlag
        ? QUICK_REQUEST_REASONS_AR[0]
        : item.status === 'terminated' || item.status === 'suspended'
          ? QUICK_REQUEST_REASONS_AR[3]
          : ''
    );
    setError(null);
  };

  const handleConfirmInvalidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invalidateTarget) return;
    setSubmittingInvalidate(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.invalidateMasarAttemptAndAuthorizeRetest(
        organizationId,
        invalidateTarget.attemptId,
        {
          category: invalidateCategory,
          reasonAr: invalidateReasonAr.trim() || undefined,
          reopenSessionIfClosed,
        }
      );
      setNotice(
        `تم إلغاء المحاولة رقم (${invalidateTarget.attemptNumber}) للطالب «${invalidateTarget.studentName}» وإتاحة المحاولة رقم (${res.nextAttemptNumber}) فورًا${
          res.sessionReopened ? ' مع إعادة فتح الجلسة تلقائيًا.' : '.'
        }`
      );
      setInvalidateTarget(null);
      await loadGovernance(true);
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ إلغاء المحاولة.');
    } finally {
      setSubmittingInvalidate(false);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestTarget) return;
    if (requestNoteAr.trim().length < 5) {
      setError('يرجى كتابة سبب واضح لا يقل عن 5 أحرف لرفع طلب إعادة الاختبار.');
      return;
    }
    setSubmittingRequest(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.requestMasarAttemptRetest(
        organizationId,
        requestTarget.attemptId,
        requestNoteAr.trim()
      );
      setNotice(
        `تم رفع طلب مراجعة إعادة الاختبار للطالب «${requestTarget.studentName}» إلى إدارة المدرسة والمشرف الأكاديمي.`
      );
      setRequestTarget(null);
      setRequestNoteAr('');
      await loadGovernance(true);
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر رفع طلب المراجعة.');
    } finally {
      setSubmittingRequest(false);
    }
  };

  const visibleItems = useMemo(() => {
    if (!overview) return [];
    const base =
      subTab === 'pending'
        ? overview.pendingRequests
        : subTab === 'candidates'
          ? overview.flaggedCandidates
          : overview.invalidatedArchive;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.studentName.toLowerCase().includes(q) ||
        item.classroomName.toLowerCase().includes(q) ||
        item.sessionTitleAr.toLowerCase().includes(q) ||
        item.windowTitleAr.toLowerCase().includes(q) ||
        (item.retestRequestNoteAr ?? '').toLowerCase().includes(q) ||
        (item.invalidationReasonAr ?? '').toLowerCase().includes(q)
    );
  }, [overview, subTab, searchQuery]);

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        جاري تحميل سجل حوكمة إعادة الاختبار والمحاولات المستبعدة...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Institutional Governance Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <ShieldCheck className="w-4 h-4" />
            <span>
              {canAuthorizeRetest
                ? 'صلاحية الاعتماد الإداري والأكاديمي — إلغاء المحاولات غير الصالحة وإتاحة الإعادة'
                : 'سير عمل طلبات إعادة الاختبار — رفع الملاحظات لإدارة المدرسة والمشرف الأكاديمي'}
            </span>
          </div>
          <h3 className="text-base font-bold text-slate-900">
            حوكمة إعادة اختبار «مسار» واستبعاد المحاولات غير الصالحة
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {canAuthorizeRetest
              ? 'عند إلغاء أي محاولة متأثرة بالتخمين العشوائي أو انقطاع الاتصال أو مخالفة النزاهة، تُحفظ المحاولة الأصلية ولقطات التحقق في الأرشيف التدقيقي، وتُستبعد فورًا من متوسطات المدرسة ومصفوفة النمو وتقرير الطالب، بينما يُتاح للطالب دخول محاولة جديدة نظيفة.'
              : 'بموجب سياسة النزاهة المعتمدة في المدرسة، يرفع المعلم طلب مراجعة موثّقًا لأي محاولة متأثرة بتخمين عشوائي أو عطل تقني، وتتولى إدارة المدرسة أو المشرف الأكاديمي قرار الاستبعاد النهائي وإتاحة إعادة الاختبار.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadGovernance(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-[#F7F9FA] hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          تحديث السجل
        </button>
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 hover:text-red-950"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3 Institutional KPIs */}
      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setSubTab('pending')}
            className={`text-right rounded-xl p-4 border transition-colors ${
              subTab === 'pending'
                ? 'bg-[#0F5C5C]/5 border-[#0F5C5C]'
                : 'bg-white border-slate-200 hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">طلبات إعادة معلّقة</span>
              <ClipboardCheck className="w-4 h-4 text-[#0F5C5C]" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
              {overview.summary.pendingRequestsCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              مرفوعة من المعلمين بانتظار قرار الإدارة
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('candidates')}
            className={`text-right rounded-xl p-4 border transition-colors ${
              subTab === 'candidates'
                ? 'bg-[#0F5C5C]/5 border-[#0F5C5C]'
                : 'bg-white border-slate-200 hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">محاولات مرصودة للمراجعة</span>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-bold text-amber-700 mt-2 tabular-nums">
              {overview.summary.flaggedCandidatesCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              تخمين سريع، تعليق، إنهاء، أو مخالفات نزاهة
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('archive')}
            className={`text-right rounded-xl p-4 border transition-colors ${
              subTab === 'archive'
                ? 'bg-[#0F5C5C]/5 border-[#0F5C5C]'
                : 'bg-white border-slate-200 hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">أرشيف المحاولات الملغاة</span>
              <Archive className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
              {overview.summary.invalidatedArchiveCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              مستبعدة من المتوسطات ومحفوظة للتدقيق فقط
            </div>
          </button>
        </div>
      )}

      {/* Segmented Tabs + Search + Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('pending')}
              className={`px-3.5 py-2 text-xs font-bold rounded-lg border transition-colors tabular-nums ${
                subTab === 'pending'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              الطلبات المعلّقة ({overview?.pendingRequests.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('candidates')}
              className={`px-3.5 py-2 text-xs font-bold rounded-lg border transition-colors tabular-nums ${
                subTab === 'candidates'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              المحاولات المرصودة والصالحة ({overview?.flaggedCandidates.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('archive')}
              className={`px-3.5 py-2 text-xs font-bold rounded-lg border transition-colors tabular-nums ${
                subTab === 'archive'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              أرشيف المحاولات الملغاة ({overview?.invalidatedArchive.length ?? 0})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم الطالب أو الفصل أو الجلسة..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">الطالب والفصل</th>
                <th className="py-3 px-3 font-semibold">الجلسة والمحاولة</th>
                <th className="py-3 px-3 font-semibold">الحالة والموثوقية</th>
                <th className="py-3 px-3 font-semibold">
                  {subTab === 'archive' ? 'تفاصيل قرار الاستبعاد' : 'ملاحظة المراجعة / المؤشرات'}
                </th>
                <th className="py-3 px-4 font-semibold">الإجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                    {subTab === 'pending'
                      ? 'لا توجد طلبات إعادة اختبار معلّقة حاليًا.'
                      : subTab === 'candidates'
                        ? 'لا توجد محاولات مرصودة أو صالحة مطابقة لخيارات البحث.'
                        : 'سجل أرشيف المحاولات الملغاة فارغ حتى الآن.'}
                  </td>
                </tr>
              ) : (
                visibleItems.map((item) => {
                  const isFlagged =
                    item.rapidGuessFlag ||
                    item.status === 'terminated' ||
                    item.status === 'suspended' ||
                    item.violationCount >= 2;
                  const score = item.finalScaleScore ?? item.currentScaleScore;

                  return (
                    <tr
                      key={item.attemptId}
                      className={
                        item.isInvalidated
                          ? 'bg-slate-50/60 text-slate-600'
                          : isFlagged
                            ? 'bg-amber-50/25 hover:bg-amber-50/40'
                            : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-semibold text-slate-900">{item.studentName}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {item.classroomName} · الصف {item.gradeLevel}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="text-xs font-semibold text-slate-800">
                          {item.sessionTitleAr}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {item.windowTitleAr} · المحاولة #{item.attemptNumber} ·{' '}
                          {item.answeredCount} / {item.targetQuestionCount} سؤال
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-2 tabular-nums">
                            <span
                              className={`font-semibold ${
                                item.isInvalidated
                                  ? 'text-red-700'
                                  : item.status === 'completed'
                                    ? 'text-[#0F5C5C]'
                                    : item.status === 'suspended' || item.status === 'terminated'
                                      ? 'text-red-700'
                                      : 'text-slate-700'
                              }`}
                            >
                              {item.isInvalidated
                                ? 'ملغاة ومستبعدة'
                                : ATTEMPT_STATUS_AR[item.status]}
                            </span>
                            {score !== null && (
                              <span className="text-slate-500">
                                · مقياس مسار:{' '}
                                <strong className="text-slate-900">{score}</strong>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                            {item.rapidGuessFlag ? (
                              <span className="text-amber-800 font-semibold inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                اندفاع سريع ({item.rapidGuessCount})
                              </span>
                            ) : (
                              <span className="text-emerald-700 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                زمن استجابة طبيعي
                              </span>
                            )}
                            {item.violationCount > 0 && (
                              <span className="text-red-700 font-medium inline-flex items-center gap-1">
                                <ShieldAlert className="w-3 h-3" />
                                {item.violationCount} مخالفة نزاهة
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top max-w-xs">
                        {item.isInvalidated ? (
                          <div className="space-y-1 text-xs">
                            <div className="font-bold text-red-700">
                              {item.invalidationCategoryLabelAr || 'إلغاء إداري'}
                            </div>
                            <p className="text-slate-600 leading-relaxed text-[11px]">
                              {item.invalidationReasonAr || '—'}
                            </p>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              بواسطة: {item.invalidatedByName || 'الإدارة'} ·{' '}
                              {formatDateTimeAr(item.invalidatedAt)}
                            </div>
                          </div>
                        ) : item.retestRequested ? (
                          <div className="space-y-1 text-xs">
                            <div className="font-bold text-[#0F5C5C]">
                              طلب مراجعة من {item.retestRequestedByName || 'المعلم'}
                            </div>
                            <p className="text-slate-700 leading-relaxed text-[11px]">
                              {item.retestRequestNoteAr}
                            </p>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeAr(item.retestRequestedAt)}
                            </div>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 leading-relaxed">
                            {isFlagged
                              ? 'مرصودة تلقائيًا للمراجعة بسبب مؤشرات النزاهة أو سرعة الاستجابة.'
                              : 'محاولة صالحة وسارية في التقارير، وتخضع للاستثناء الإداري عند الحاجة.'}
                            <div className="text-slate-400 mt-0.5 tabular-nums">
                              {formatDateTimeAr(item.completedAt || item.createdAt)}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        {item.isInvalidated ? (
                          <div className="text-xs text-slate-500">
                            أُتيحت الإعادة (المحاولة #{item.attemptNumber + 1})
                          </div>
                        ) : canAuthorizeRetest ? (
                          <button
                            type="button"
                            onClick={() => openInvalidateModal(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            إلغاء وإتاحة الإعادة
                          </button>
                        ) : item.retestRequested ? (
                          <div className="text-xs font-semibold text-amber-800">
                            بانتظار اعتماد الإدارة
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openRequestModal(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-[#F7F9FA] hover:bg-teal-50 border border-[#0F5C5C]/30 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            رفع طلب مراجعة
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Admin / Academic Supervisor — Invalidate & Authorize Re-Test */}
      {invalidateTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  إلغاء صلاحية المحاولة وإتاحة إعادة الاختبار
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {invalidateTarget.studentName} · {invalidateTarget.classroomName} · المحاولة #
                  {invalidateTarget.attemptNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInvalidateTarget(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmInvalidate} className="p-5 space-y-4">
              {invalidateTarget.retestRequestNoteAr && (
                <div className="p-3 bg-[#F7F9FA] border border-slate-200 rounded-lg text-xs space-y-1">
                  <div className="font-bold text-slate-700">
                    ملاحظة المعلم ({invalidateTarget.retestRequestedByName || 'المراقب'}):
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    {invalidateTarget.retestRequestNoteAr}
                  </p>
                </div>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">تصنيف سبب الاستبعاد</span>
                <select
                  value={invalidateCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as MasarInvalidationCategory;
                    setInvalidateCategory(nextCat);
                    if (!invalidateTarget.retestRequestNoteAr) {
                      setInvalidateReasonAr(
                        MASAR_INVALIDATION_CATEGORY_LABELS[nextCat].defaultReasonAr
                      );
                    }
                  }}
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                >
                  {(
                    Object.keys(MASAR_INVALIDATION_CATEGORY_LABELS) as MasarInvalidationCategory[]
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {MASAR_INVALIDATION_CATEGORY_LABELS[cat].labelAr}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  السبب الموثّق في سجل التدقيق (يظهر للإدارة والمشرف)
                </span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={invalidateReasonAr}
                  onChange={(e) => setInvalidateReasonAr(e.target.value)}
                  placeholder="اكتب توثيق القرار الإداري..."
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C] leading-relaxed"
                />
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reopenSessionIfClosed}
                  onChange={(e) => setReopenSessionIfClosed(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#0F5C5C]"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  إعادة فتح جلسة الاختبار تلقائيًا إن كانت مغلقة حتى يتمكن الطالب من الدخول برمز الجلسة لبدء المحاولة رقم #{invalidateTarget.attemptNumber + 1}.
                </span>
              </label>

              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg text-[11px] text-amber-900 leading-relaxed">
                تبقى المحاولة الملغاة ولقطات الكاميرا وسجل النزاهة محفوظة في الأرشيف التدقيقي، وتُستبعد فورًا من متوسط المدرسة، مصفوفة النمو، المعايرة الإحصائية (IRT)، وتقرير الطالب الرسمي.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={submittingInvalidate}
                  onClick={() => setInvalidateTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                >
                  تراجع
                </button>
                <button
                  type="submit"
                  disabled={submittingInvalidate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-red-700 hover:bg-red-800 disabled:bg-slate-300 text-white rounded-lg transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {submittingInvalidate
                    ? 'جاري التنفيذ...'
                    : `اعتماد الاستبعاد وإتاحة المحاولة #${invalidateTarget.attemptNumber + 1}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Teacher — Submit Re-Test Review Request */}
      {requestTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  رفع طلب مراجعة لإعادة اختبار «مسار»
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {requestTarget.studentName} · {requestTarget.classroomName} ·{' '}
                  {requestTarget.sessionTitleAr}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRequest} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-600">
                  أسباب شائعة (اضغط للاختيار السريع):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_REQUEST_REASONS_AR.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setRequestNoteAr(reason)}
                      className="text-right text-[11px] px-2.5 py-1.5 bg-[#F7F9FA] hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 transition-colors"
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  توضيح سبب طلب إعادة الاختبار (مطلوب)
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  maxLength={400}
                  value={requestNoteAr}
                  onChange={(e) => setRequestNoteAr(e.target.value)}
                  placeholder="اشرح باختصار ما حدث أثناء الجلسة ولماذا توصي بإعادة الاختبار..."
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C] leading-relaxed"
                />
              </label>

              <div className="p-3 bg-[#F7F9FA] border border-slate-200 rounded-lg text-[11px] text-slate-600 leading-relaxed">
                سيظهر طلبك فورًا في لوحة «حوكمة إعادة الاختبار» لدى إدارة المدرسة والمشرف الأكاديمي؛ ولا تُلغى المحاولة الحالية إلا بعد اعتمادهما الرسمي.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={submittingRequest}
                  onClick={() => setRequestTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest || requestNoteAr.trim().length < 5}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingRequest ? 'جاري الرفع...' : 'رفع الطلب للإدارة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
