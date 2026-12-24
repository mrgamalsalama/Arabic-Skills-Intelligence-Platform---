import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FilePenLine,
  Plus,
  RefreshCw,
  Send,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  apiClient,
  type WritingPromptClientDto,
  type WritingSubmissionClientDto,
} from '../../lib/apiClient.ts';
import {
  WRITING_RUBRIC_CRITERIA,
  analyzeArabicWritingMetrics,
} from '../../shared/arabicWriting.ts';
import { LongitudinalWritingPortfolioPanel } from './LongitudinalWritingPortfolioPanel.tsx';

interface ArabicWritingStudioProps {
  organizationId: number | null;
}

const SUBMISSION_STATUS_META: Record<
  'pending_teacher_review' | 'approved' | 'needs_revision',
  { labelAr: string; toneClass: string }
> = {
  pending_teacher_review: {
    labelAr: 'تقييم أولي · بانتظار اعتماد المعلم',
    toneClass: 'text-[#B45309]',
  },
  approved: {
    labelAr: 'معتمدة من المعلم',
    toneClass: 'text-[#047857]',
  },
  needs_revision: {
    labelAr: 'أعادها المعلم للتحسين',
    toneClass: 'text-[#BE123C]',
  },
};

export function ArabicWritingStudio({ organizationId }: ArabicWritingStudioProps) {
  const [prompts, setPrompts] = useState<WritingPromptClientDto[]>([]);
  const [canManagePrompts, setCanManagePrompts] = useState(false);
  const [mySubmissions, setMySubmissions] = useState<WritingSubmissionClientDto[]>([]);
  const [selectedPromptId, setSelectedPromptId] = useState<number | null>(null);
  const [draftText, setDraftText] = useState('');
  const [showScaffold, setShowScaffold] = useState(true);
  const [activeResult, setActiveResult] = useState<WritingSubmissionClientDto | null>(null);
  const [studioMode, setStudioMode] = useState<'compose' | 'portfolio'>('compose');
  const [portfolioRefreshKey, setPortfolioRefreshKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [retryingAi, setRetryingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Staff custom prompt composer
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newGenre, setNewGenre] = useState<
    'informative' | 'persuasive' | 'descriptive' | 'narrative' | 'functional'
  >('informative');
  const [newGradeBand, setNewGradeBand] = useState('4-6');
  const [newInstructions, setNewInstructions] = useState('');
  const [newMinWords, setNewMinWords] = useState(45);
  const [newMaxWords, setNewMaxWords] = useState(160);
  const [creatingPrompt, setCreatingPrompt] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [promptsRes, subsRes] = await Promise.all([
        apiClient.listWritingPrompts(organizationId),
        apiClient.listMyWritingSubmissions(),
      ]);
      setPrompts(promptsRes.prompts);
      setCanManagePrompts(promptsRes.canManagePrompts);
      setMySubmissions(subsRes.submissions);
      setSelectedPromptId((prev) =>
        prev && promptsRes.prompts.some((p) => p.id === prev)
          ? prev
          : promptsRes.prompts[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل ورشة الكتابة والتعبير.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activePrompt = useMemo(
    () => prompts.find((p) => p.id === selectedPromptId) ?? prompts[0] ?? null,
    [prompts, selectedPromptId]
  );

  // Live zero-latency deterministic Arabic linguistic analysis while typing
  const liveMetrics = useMemo(
    () =>
      analyzeArabicWritingMetrics(draftText, {
        minWords: activePrompt?.minWords ?? 45,
        maxWords: activePrompt?.maxWords ?? 180,
      }),
    [draftText, activePrompt]
  );

  const handleInsertStarter = (starter: string) => {
    const clean = starter.trim();
    if (!clean) return;
    setDraftText((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return `${clean} `;
      return `${trimmed}\n${clean} `;
    });
  };

  const handleSubmitDraft = async () => {
    if (!activePrompt) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.submitWritingDraft({
        organizationId,
        promptId: activePrompt.id,
        draftText,
      });
      setActiveResult(res.submission);
      setMySubmissions((prev) => [res.submission, ...prev.filter((s) => s.id !== res.submission.id)]);
      setPortfolioRefreshKey((k) => k + 1);
      // Refresh prompts so latest submission status updates cleanly
      const promptsRes = await apiClient.listWritingPrompts(organizationId);
      setPrompts(promptsRes.prompts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تسليم النص وتقييمه.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAi = async (submissionId: number) => {
    setRetryingAi(true);
    setError(null);
    try {
      const res = await apiClient.retryWritingAiRubric(submissionId, organizationId);
      setActiveResult((prev) =>
        prev && prev.id === submissionId
          ? {
              ...prev,
              aiRubric: res.aiRubric,
              aiPreliminaryScore: res.aiPreliminaryScore,
              aiStatus: 'completed',
              aiErrorAr: null,
            }
          : prev
      );
      setMySubmissions((prev) =>
        prev.map((s) =>
          s.id === submissionId
            ? {
                ...s,
                aiRubric: res.aiRubric,
                aiPreliminaryScore: res.aiPreliminaryScore,
                aiStatus: 'completed',
                aiErrorAr: null,
              }
            : s
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إعادة التقييم الأولي حاليًا.');
    } finally {
      setRetryingAi(false);
    }
  };

  const handleCreateCustomPrompt = async () => {
    if (!newTitle.trim() || !newInstructions.trim()) return;
    const genreMap: Record<typeof newGenre, string> = {
      informative: 'نص معلوماتي',
      persuasive: 'نص إقناعي',
      descriptive: 'نص وصفي',
      narrative: 'نص سردي',
      functional: 'كتابة وظيفية',
    };
    setCreatingPrompt(true);
    setError(null);
    try {
      const res = await apiClient.createWritingPrompt({
        organizationId,
        title: newTitle.trim(),
        genre: newGenre,
        genreLabelAr: genreMap[newGenre],
        gradeBand: newGradeBand,
        difficultyLevel: 2,
        targetSkillCode: 'WR-01',
        instructions: newInstructions.trim(),
        scaffold: [
          {
            slotTitleAr: '١. الجملة المفتاحية',
            hintAr: 'اعرض الفكرة الرئيسة في سطرين واضحين.',
            starterAr: '',
          },
          {
            slotTitleAr: '٢. التفاصيل والأمثلة',
            hintAr: 'ادعم فكرتك بمثالين واستعمل أدوات ربط مناسبة.',
            starterAr: '',
          },
          {
            slotTitleAr: '٣. الخاتمة',
            hintAr: 'لخّص فكرتك بوضوح وإيجاز.',
            starterAr: '',
          },
        ],
        minWords: newMinWords,
        maxWords: newMaxWords,
      });
      setShowCreateModal(false);
      setNewTitle('');
      setNewInstructions('');
      await loadData();
      setSelectedPromptId(res.prompt.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء المهمة الكتابية.');
    } finally {
      setCreatingPrompt(false);
    }
  };

  if (loading) {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="lg:col-span-4 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Studio Mode Switch: Compose vs Longitudinal Writing Portfolio */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
          <button
            type="button"
            onClick={() => setStudioMode('compose')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              studioMode === 'compose'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <FilePenLine className="w-3.5 h-3.5" />
            <span>ورشة الكتابة والتعبير</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('portfolio')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              studioMode === 'portfolio'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>
              ملف تطور الكتابة الممتد
              {mySubmissions.length > 0 ? ` (${mySubmissions.length})` : ''}
            </span>
          </button>
        </div>
      </div>

      {studioMode === 'portfolio' ? (
        <LongitudinalWritingPortfolioPanel
          organizationId={organizationId}
          refreshKey={portfolioRefreshKey}
        />
      ) : (
        <>
          {/* Prompt Selector Header */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#0F5C5C]">
              ورشة الكتابة والتعبير بالمعايير · تقييم أولي فوري واعتماد المعلم
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              اختر مهمة كتابية لبناء فقرة عربية متماسكة
            </h2>
          </div>

          {canManagePrompts && (
            <button
              type="button"
              onClick={() => setShowCreateModal((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة مهمة كتابية للمدرسة</span>
            </button>
          )}
        </div>

        {/* Staff Custom Prompt Creator */}
        {showCreateModal && canManagePrompts && (
          <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">إنشاء مهمة كتابية مخصّصة للمدرسة</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                aria-label="إغلاق نموذج إضافة مهمة كتابية"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="عنوان المهمة الكتابية..."
                className="sm:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <select
                value={newGenre}
                onChange={(e) => setNewGenre(e.target.value as typeof newGenre)}
                aria-label="نوع النص الكتابي"
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="informative">نص معلوماتي</option>
                <option value="persuasive">نص إقناعي</option>
                <option value="descriptive">نص وصفي</option>
                <option value="narrative">نص سردي</option>
                <option value="functional">كتابة وظيفية</option>
              </select>
            </div>
            <textarea
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              rows={2}
              placeholder="اكتب تعليمات المهمة ومعايير المطلوب من الطالب..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <label className="flex items-center gap-1.5">
                  <span>الصفوف:</span>
                  <input
                    type="text"
                    value={newGradeBand}
                    onChange={(e) => setNewGradeBand(e.target.value)}
                    className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>أقل عدد كلمات:</span>
                  <input
                    type="number"
                    min={15}
                    max={400}
                    value={newMinWords}
                    onChange={(e) => setNewMinWords(Number(e.target.value))}
                    className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>أقصى عدد كلمات:</span>
                  <input
                    type="number"
                    min={40}
                    max={800}
                    value={newMaxWords}
                    onChange={(e) => setNewMaxWords(Number(e.target.value))}
                    className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md tabular-nums"
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={creatingPrompt || newTitle.trim().length < 5 || newInstructions.trim().length < 15}
                onClick={() => void handleCreateCustomPrompt()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {creatingPrompt ? 'جاري الحفظ...' : 'حفظ المهمة وإتاحتها للطلاب'}
              </button>
            </div>
          </div>
        )}

        {/* Horizontal Prompt Cards */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {prompts.map((p) => {
            const selected = activePrompt?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPromptId(p.id);
                  setActiveResult(null);
                  setError(null);
                }}
                className={`p-3.5 rounded-xl border text-right transition-colors cursor-pointer space-y-1.5 ${
                  selected
                    ? 'bg-teal-50/60 border-[#0F5C5C]'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 tabular-nums">
                  <span>
                    {p.genreLabelAr} · الصفوف {p.gradeBand}
                  </span>
                  <span>
                    {p.minWords}–{p.maxWords} كلمة
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900 line-clamp-2">{p.title}</p>
                {p.latestSubmission && (
                  <p
                    className={`text-[11px] font-medium tabular-nums ${
                      SUBMISSION_STATUS_META[p.latestSubmission.status].toneClass
                    }`}
                  >
                    {p.latestSubmission.status === 'approved' &&
                    p.latestSubmission.finalApprovedScore !== null
                      ? `الدرجة المعتمدة: ${p.latestSubmission.finalApprovedScore}/100`
                      : p.latestSubmission.aiPreliminaryScore !== null
                      ? `أولي: ${p.latestSubmission.aiPreliminaryScore}/100 · ${
                          SUBMISSION_STATUS_META[p.latestSubmission.status].labelAr
                        }`
                      : SUBMISSION_STATUS_META[p.latestSubmission.status].labelAr}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed"
        >
          {error}
        </div>
      )}

      {/* Two-Zone Studio: 65% Writing Desk + 35% Live Linguistic Analyzer & Rubric */}
      {activePrompt && (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* MAIN ZONE (65% = 8 cols) */}
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="space-y-1.5 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                <span>
                  {activePrompt.genreLabelAr} · مهارة {activePrompt.targetSkillCode} · النطاق
                  المستهدف: {activePrompt.minWords}–{activePrompt.maxWords} كلمة
                </span>
                <button
                  type="button"
                  onClick={() => setShowScaffold((v) => !v)}
                  className="font-semibold text-[#0F5C5C] hover:underline cursor-pointer"
                >
                  {showScaffold ? 'إخفاء قالب البناء' : 'إظهار قالب بناء الفقرة'}
                </button>
              </div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                {activePrompt.title}
              </h3>
              <p className="text-sm text-slate-700 leading-7">{activePrompt.instructions}</p>
            </div>

            {/* Interactive Paragraph Scaffolding Guide */}
            {showScaffold && activePrompt.scaffold.length > 0 && (
              <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
                <p className="text-xs font-bold text-slate-800">
                  قالب بناء الفقرة (انقر على أي بداية لإدراجها في مساحة الكتابة)
                </p>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {activePrompt.scaffold.map((slot, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg bg-white border border-slate-200 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#0F5C5C]">{slot.slotTitleAr}</p>
                        <p className="text-[11px] text-slate-600 leading-5">{slot.hintAr}</p>
                      </div>
                      {slot.starterAr && (
                        <button
                          type="button"
                          onClick={() => handleInsertStarter(slot.starterAr)}
                          className="text-right text-[11px] font-medium text-slate-700 hover:text-[#0F5C5C] pt-1.5 border-t border-slate-100 cursor-pointer"
                        >
                          + إدراج البداية المقترحة
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Arabic Editor Area */}
            <div className="space-y-2">
              <label
                htmlFor="writing-studio-editor"
                className="block text-xs font-semibold text-slate-700"
              >
                مساحة كتابة الفقرة العربية
              </label>
              <textarea
                id="writing-studio-editor"
                dir="rtl"
                rows={10}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="اكتب فقرتك هنا بلغة عربية فصحى، وراعِ توظيف أدوات الربط وعلامات الترقيم..."
                className="w-full p-4 text-base leading-[2] text-slate-900 bg-white border border-slate-300 focus:border-[#0F5C5C] focus:ring-2 focus:ring-[#0F5C5C]/15 rounded-xl outline-none resize-y"
              />
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs text-slate-600 tabular-nums">
                الكلمات:{' '}
                <strong
                  className={
                    liveMetrics.wordCountStatus === 'on_target'
                      ? 'text-[#047857]'
                      : liveMetrics.wordCountStatus === 'too_short'
                      ? 'text-[#B45309]'
                      : 'text-slate-900'
                  }
                >
                  {liveMetrics.wordCount}
                </strong>{' '}
                / {activePrompt.minWords}–{activePrompt.maxWords} · الجمل:{' '}
                <strong>{liveMetrics.sentenceCount}</strong> · أدوات الربط:{' '}
                <strong>{liveMetrics.connectorsCount}</strong>
              </div>

              <div className="flex items-center gap-2">
                {draftText.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftText('');
                      setActiveResult(null);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    مسح المسودة
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting || liveMetrics.wordCount < 10}
                  onClick={() => void handleSubmitDraft()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? 'جاري تحليل الفقرة وتقييمها...'
                      : 'تسليم وطلب التقييم الأولي بالمعايير'}
                  </span>
                </button>
              </div>
            </div>

            {/* Active Evaluation Report (appears right below editor after submission) */}
            {activeResult && (
              <div className="pt-5 border-t border-slate-200 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p
                      className={`text-xs font-semibold ${
                        SUBMISSION_STATUS_META[activeResult.status].toneClass
                      }`}
                    >
                      {SUBMISSION_STATUS_META[activeResult.status].labelAr}
                    </p>
                    <h4 className="font-display text-base font-bold text-slate-900 mt-0.5">
                      تقرير التقييم وفق المعايير العربية الخمسة
                    </h4>
                  </div>

                  <div className="text-left tabular-nums">
                    {activeResult.status === 'approved' &&
                    activeResult.finalApprovedScore !== null ? (
                      <div>
                        <p className="text-[11px] text-slate-500">الدرجة المعتمدة من المعلم</p>
                        <p className="font-mono text-2xl font-bold text-[#047857]">
                          {activeResult.finalApprovedScore}/100
                        </p>
                      </div>
                    ) : activeResult.aiPreliminaryScore !== null ? (
                      <div>
                        <p className="text-[11px] text-slate-500">التقدير الأولي (قبل اعتماد المعلم)</p>
                        <p className="font-mono text-2xl font-bold text-[#0F5C5C]">
                          {activeResult.aiPreliminaryScore}/100
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Teacher Approved Note (if reviewed) */}
                {activeResult.teacherFeedbackAr && (
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                    <p className="text-xs font-bold text-[#047857] flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        ملاحظة المعلم
                        {activeResult.reviewerName ? ` (${activeResult.reviewerName})` : ''}
                      </span>
                    </p>
                    <p className="text-sm text-slate-800 leading-7">
                      {activeResult.teacherFeedbackAr}
                    </p>
                  </div>
                )}

                {/* Honest AI Unavailable Notice with Retry */}
                {activeResult.aiStatus === 'unavailable' && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 text-xs text-amber-950">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                        <span>تعذّر إتمام التقييم الأولي الذكي حاليًا — وتم حفظ مسودتك للمعلم</span>
                      </p>
                      <p>{activeResult.aiErrorAr}</p>
                    </div>
                    <button
                      type="button"
                      disabled={retryingAi}
                      onClick={() => void handleRetryAi(activeResult.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${retryingAi ? 'animate-spin' : ''}`} />
                      <span>إعادة محاولة التقييم الأولي</span>
                    </button>
                  </div>
                )}

                {/* 5-Criterion Rubric Table */}
                {activeResult.aiRubric && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-700 leading-7">
                      {activeResult.aiRubric.overallSummaryAr}
                    </p>

                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {WRITING_RUBRIC_CRITERIA.map((meta) => {
                        const aiItem = activeResult.aiRubric?.criteria.find(
                          (c) => c.key === meta.key
                        );
                        const teacherScore = activeResult.teacherRubricScores?.[meta.key];
                        const displayedScore =
                          teacherScore !== undefined ? teacherScore : aiItem?.score ?? 0;
                        const pct = Math.round((displayedScore / meta.maxScore) * 100);

                        return (
                          <div key={meta.key} className="p-3.5 bg-white space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {meta.titleAr}
                              </span>
                              <span className="font-mono text-xs font-bold text-[#0F5C5C] tabular-nums">
                                {displayedScore} / {meta.maxScore}
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#0F5C5C] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {aiItem?.commentAr && (
                              <p className="text-xs text-slate-600 leading-6">
                                {aiItem.commentAr}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-2">
                        <p className="text-xs font-bold text-[#047857]">نقاط القوة في كتابتك</p>
                        <ul className="space-y-1.5 text-xs text-slate-700 leading-6 list-disc pr-4">
                          {activeResult.aiRubric.strengthsAr.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-2">
                        <p className="text-xs font-bold text-[#B45309]">توجيهات للتحسين (دون إعادة كتابة)</p>
                        <ul className="space-y-1.5 text-xs text-slate-700 leading-6 list-disc pr-4">
                          {activeResult.aiRubric.improvementTipsAr.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SIDE DECK (35% = 4 cols): Live Deterministic Arabic Coach + Submission History */}
          <aside className="lg:col-span-4 space-y-4">
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <p className="text-xs font-medium text-[#0F5C5C]">المحلّل اللغوي الفوري</p>
                <h3 className="font-display text-sm font-bold text-slate-900 mt-0.5">
                  مؤشرات الترابط والإملاء أثناء الكتابة
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <p className="text-[11px] text-slate-500">تنوع المفردات</p>
                  <p className="font-mono text-lg font-bold text-slate-900 mt-0.5">
                    {liveMetrics.lexicalDiversityPercent}%
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <p className="text-[11px] text-slate-500">أدوات الربط</p>
                  <p className="font-mono text-lg font-bold text-[#0F5C5C] mt-0.5">
                    {liveMetrics.connectorsCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <p className="text-[11px] text-slate-500">علامات الترقيم</p>
                  <p className="font-mono text-lg font-bold text-slate-900 mt-0.5">
                    {liveMetrics.punctuationMarksCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <p className="text-[11px] text-slate-500">ملاحظات إملائية</p>
                  <p
                    className={`font-mono text-lg font-bold mt-0.5 ${
                      liveMetrics.orthographicFlags.length > 0
                        ? 'text-[#BE123C]'
                        : 'text-[#047857]'
                    }`}
                  >
                    {liveMetrics.orthographicFlags.length}
                  </p>
                </div>
              </div>

              {/* Detected Arabic Connectors */}
              {liveMetrics.connectorGroups.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-800">أدوات الربط الموظّفة في نصّك</p>
                  <div className="space-y-1.5">
                    {liveMetrics.connectorGroups.map((g) => (
                      <p key={g.categoryAr} className="text-xs text-slate-600 leading-6">
                        <strong className="text-slate-800">{g.categoryAr}:</strong>{' '}
                        {g.found.join(' · ')}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Orthographic Alerts */}
              {liveMetrics.orthographicFlags.length > 0 && (
                <div className="p-3.5 rounded-lg bg-rose-50/70 border border-rose-200 space-y-2">
                  <p className="text-xs font-bold text-[#BE123C]">تنبيهات إملائية شائعة للمراجعة</p>
                  {liveMetrics.orthographicFlags.map((flag, i) => (
                    <div key={i} className="text-xs text-slate-800 space-y-0.5">
                      <p>
                        <span className="line-through text-[#BE123C]">{flag.foundToken}</span> ←{' '}
                        <strong className="text-[#047857]">{flag.suggestionAr}</strong>
                      </p>
                      <p className="text-[11px] text-slate-600">{flag.ruleAr}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Readiness Tips */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-800">إرشادات الجاهزية</p>
                <ul className="space-y-1 text-xs text-slate-600 leading-6">
                  {liveMetrics.readinessNotesAr.map((note, idx) => (
                    <li key={idx}>• {note}</li>
                  ))}
                </ul>
              </div>
            </section>

            {/* Student Past Submissions */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  سجل كتاباتي ({mySubmissions.length})
                </h3>
                <FilePenLine className="w-4 h-4 text-slate-400" />
              </div>

              {mySubmissions.length === 0 ? (
                <p className="text-xs text-slate-500 leading-6">
                  لم تُرسل أي فقرة بعد. اكتب مسودتك الأولى لتظهر هنا مع حالة اعتماد المعلم.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {mySubmissions.slice(0, 6).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setSelectedPromptId(sub.promptId);
                        setDraftText(sub.draftText);
                        setActiveResult(sub);
                      }}
                      className="w-full py-2.5 text-right hover:bg-slate-50 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {sub.promptTitle}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#0F5C5C] tabular-nums shrink-0">
                          {sub.finalApprovedScore ?? sub.aiPreliminaryScore ?? '—'}/100
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={SUBMISSION_STATUS_META[sub.status].toneClass}>
                          {SUBMISSION_STATUS_META[sub.status].labelAr}
                        </span>
                        <span className="text-slate-400 flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" />
                          <span>{sub.wordCount} كلمة</span>
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}
        </>
      )}
    </div>
  );
}
