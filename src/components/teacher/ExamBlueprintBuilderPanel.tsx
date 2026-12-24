import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Sliders,
} from 'lucide-react';
import {
  apiClient,
  type ExamBlueprintDetailClientDto,
  type ExamBlueprintSummaryClientDto,
  type ExamCatalogPassageOptionClientDto,
  type ExamCatalogUnitOptionClientDto,
} from '../../lib/apiClient.ts';
import type { TeacherClassroomOptionDto } from '../../shared/types.ts';

interface ExamBlueprintBuilderPanelProps {
  organizationId: number;
  classrooms: TeacherClassroomOptionDto[];
  defaultClassroomId: number | null;
  canAssignDigitally: boolean;
  onAssigned?: () => void;
}

type ExamViewTab = 'student_sheet' | 'answer_key' | 'specifications';
type PrintBundleMode = 'student_only' | 'teacher_key_specs' | 'full_pack';

const SUBJECT_ORDER: Array<{ code: string; labelAr: string }> = [
  { code: 'RD', labelAr: 'الفهم القرائي' },
  { code: 'VC', labelAr: 'المفردات والدلالة' },
  { code: 'GR', labelAr: 'النحو والتراكيب' },
  { code: 'MO', labelAr: 'الصرف وبنية الكلمة' },
  { code: 'SP', labelAr: 'الإملاء والخط' },
  { code: 'RH', labelAr: 'البلاغة والتذوّق' },
  { code: 'WR', labelAr: 'التعبير والكتابة' },
  { code: 'LC', labelAr: 'الاستماع والفهم المسموع' },
];

const COGNITIVE_BUCKET_LABEL: Record<
  'recall_comprehension' | 'application' | 'analysis',
  string
> = {
  recall_comprehension: 'تذكّر وفهم',
  application: 'تطبيق',
  analysis: 'تحليل وتمييز',
};

const OPTION_AR_KEYS: Record<string, string> = {
  A: 'أ',
  B: 'ب',
  C: 'ج',
  D: 'د',
};

export function ExamBlueprintBuilderPanel({
  organizationId,
  classrooms,
  defaultClassroomId,
  canAssignDigitally,
  onAssigned,
}: ExamBlueprintBuilderPanelProps) {
  const [units, setUnits] = useState<ExamCatalogUnitOptionClientDto[]>([]);
  const [passages, setPassages] = useState<ExamCatalogPassageOptionClientDto[]>([]);
  const [savedBlueprints, setSavedBlueprints] = useState<ExamBlueprintSummaryClientDto[]>([]);
  const [activeBlueprint, setActiveBlueprint] = useState<ExamBlueprintDetailClientDto | null>(null);

  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingBlueprint, setLoadingBlueprint] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [swappingQuestionId, setSwappingQuestionId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Builder form state
  const [title, setTitle] = useState('اختبار قياس إتقان المهارات اللغوية');
  const [gradeLabel, setGradeLabel] = useState('المرحلة المتوسطة');
  const [selectedUnitCodes, setSelectedUnitCodes] = useState<string[]>([]);
  const [selectedPassageIds, setSelectedPassageIds] = useState<number[]>([]);
  const [totalQuestions, setTotalQuestions] = useState(12);
  const [marksPerQuestion, setMarksPerQuestion] = useState(1);
  const [recallPct, setRecallPct] = useState(30);
  const [applicationPct, setApplicationPct] = useState(40);
  const [analysisPct, setAnalysisPct] = useState(30);

  // Preview, print, and digital assignment state
  const [builderExpanded, setBuilderExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<ExamViewTab>('student_sheet');
  const [printMode, setPrintMode] = useState<PrintBundleMode>('full_pack');
  const [assignClassroomId, setAssignClassroomId] = useState<number>(
    defaultClassroomId ?? classrooms[0]?.id ?? 0
  );
  const [assignDueAt, setAssignDueAt] = useState('');
  const [assigning, setAssigning] = useState(false);

  useEffect(() => {
    if (defaultClassroomId) {
      setAssignClassroomId(defaultClassroomId);
    } else if (!assignClassroomId && classrooms[0]?.id) {
      setAssignClassroomId(classrooms[0].id);
    }
  }, [defaultClassroomId, classrooms, assignClassroomId]);

  const loadCatalogAndArchive = useCallback(async () => {
    setLoadingInit(true);
    setError(null);
    try {
      const res = await apiClient.listExamBlueprints(organizationId);
      setUnits(res.units);
      setPassages(res.passages ?? []);
      setSavedBlueprints(res.blueprints);
      if (res.units.length > 0) {
        setSelectedUnitCodes((prev) =>
          prev.length > 0 ? prev : res.units.slice(0, Math.min(3, res.units.length)).map((u) => u.unitCode)
        );
      }
      if (res.blueprints.length > 0 && !activeBlueprint) {
        const detail = await apiClient.getExamBlueprintDetail(organizationId, res.blueprints[0].id);
        setActiveBlueprint(detail.blueprint);
        setBuilderExpanded(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل وحدات وبنك الاختبارات.');
    } finally {
      setLoadingInit(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadCatalogAndArchive();
  }, [loadCatalogAndArchive]);

  const unitsByDomain = useMemo(() => {
    return SUBJECT_ORDER.map((dom) => ({
      ...dom,
      items: units.filter((u) => u.subjectCode === dom.code),
    })).filter((g) => g.items.length > 0);
  }, [units]);

  const toggleUnitCode = (unitCode: string) => {
    setSelectedUnitCodes((prev) => {
      if (prev.includes(unitCode)) {
        return prev.filter((c) => c !== unitCode);
      }
      if (prev.length >= 12) return prev;
      return [...prev, unitCode];
    });
  };

  const toggleDomainUnits = (domainCode: string) => {
    const domainCodes = units.filter((u) => u.subjectCode === domainCode).map((u) => u.unitCode);
    const allSelected = domainCodes.every((c) => selectedUnitCodes.includes(c));
    if (allSelected) {
      setSelectedUnitCodes((prev) => prev.filter((c) => !domainCodes.includes(c)));
    } else {
      setSelectedUnitCodes((prev) => {
        const merged = Array.from(new Set([...prev, ...domainCodes]));
        return merged.slice(0, 12);
      });
    }
  };

  // Linked cognitive sliders guaranteed to sum to 100
  const handleRecallChange = (val: number) => {
    const clamped = Math.min(80, Math.max(0, val));
    const remaining = 100 - clamped;
    const nextApp = Math.min(remaining, applicationPct);
    const nextAna = remaining - nextApp;
    setRecallPct(clamped);
    setApplicationPct(nextApp);
    setAnalysisPct(nextAna);
  };

  const handleApplicationChange = (val: number) => {
    const maxAllowed = 100 - recallPct;
    const clamped = Math.min(maxAllowed, Math.max(0, val));
    setApplicationPct(clamped);
    setAnalysisPct(100 - recallPct - clamped);
  };

  const applyPreset = (r: number, a: number, n: number) => {
    setRecallPct(r);
    setApplicationPct(a);
    setAnalysisPct(n);
  };

  const togglePassageId = (passageId: number) => {
    setSelectedPassageIds((prev) => {
      if (prev.includes(passageId)) {
        return prev.filter((id) => id !== passageId);
      }
      if (prev.length >= 2) return prev;
      return [...prev, passageId];
    });
  };

  const handleGenerate = async () => {
    if (selectedUnitCodes.length === 0 && selectedPassageIds.length === 0) {
      setError('يرجى اختيار وحدة دراسية أو نص فهم قرائي ممتد واحد على الأقل لتوليد الاختبار.');
      return;
    }
    if (title.trim().length < 3) {
      setError('يرجى كتابة عنوان واضح للاختبار.');
      return;
    }

    setGenerating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.generateExamBlueprint(organizationId, {
        title: title.trim(),
        gradeLabel: gradeLabel.trim() || 'عام',
        classroomId: assignClassroomId || null,
        unitCodes: selectedUnitCodes,
        passageIds: selectedPassageIds,
        totalQuestions,
        marksPerQuestion,
        cognitiveDistribution: {
          recallComprehensionPct: recallPct,
          applicationPct,
          analysisPct,
        },
      });
      setActiveBlueprint(res.blueprint);
      setSavedBlueprints((prev) => [
        {
          id: res.blueprint.id,
          title: res.blueprint.title,
          gradeLabel: res.blueprint.gradeLabel,
          classroomId: res.blueprint.classroomId,
          totalQuestions: res.blueprint.totalQuestions,
          totalMarks: res.blueprint.totalMarks,
          unitCodes: res.blueprint.unitCodes,
          passageIds: res.blueprint.passageIds ?? [],
          cognitiveDistribution: res.blueprint.cognitiveDistribution,
          assignedAssignmentId: res.blueprint.assignedAssignmentId,
          createdAt: res.blueprint.createdAt,
        },
        ...prev.filter((b) => b.id !== res.blueprint.id),
      ]);
      setActiveTab('student_sheet');
      setBuilderExpanded(false);
      setSuccessMsg(
        `تم توليد «${res.blueprint.title}» وفق جدول المواصفات (${res.blueprint.totalQuestions} سؤالًا / ${res.blueprint.totalMarks} درجة).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد الاختبار.');
    } finally {
      setGenerating(false);
    }
  };

  const handleLoadSavedBlueprint = async (blueprintId: number) => {
    setLoadingBlueprint(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.getExamBlueprintDetail(organizationId, blueprintId);
      setActiveBlueprint(res.blueprint);
      setBuilderExpanded(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر فتح نموذج الاختبار.');
    } finally {
      setLoadingBlueprint(false);
    }
  };

  const handleSwapQuestion = async (questionId: number) => {
    if (!activeBlueprint) return;
    setSwappingQuestionId(questionId);
    setError(null);
    try {
      const res = await apiClient.swapExamBlueprintQuestion(
        organizationId,
        activeBlueprint.id,
        questionId
      );
      setActiveBlueprint(res.blueprint);
      setSuccessMsg('تم استبدال السؤال بسؤال بديل معتمد من نفس الوحدة والمستوى المعرفي.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'لا يوجد سؤال بديل متاح حاليًا لهذه الوحدة.');
    } finally {
      setSwappingQuestionId(null);
    }
  };

  const handleAssignDigitally = async () => {
    if (!activeBlueprint || !assignClassroomId) return;
    setAssigning(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.assignExamBlueprintDigitally(organizationId, activeBlueprint.id, {
        classroomId: assignClassroomId,
        dueAt: assignDueAt ? new Date(assignDueAt).toISOString() : null,
      });
      setActiveBlueprint(res.blueprint);
      setSavedBlueprints((prev) =>
        prev.map((b) =>
          b.id === res.blueprint.id
            ? { ...b, assignedAssignmentId: res.assignmentId }
            : b
        )
      );
      setSuccessMsg(
        `تم إسناد الاختبار كواجب إلكتروني للفصل بنجاح (رقم الواجب #${res.assignmentId}).`
      );
      onAssigned?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إسناد الاختبار إلكترونيًا.');
    } finally {
      setAssigning(false);
    }
  };

  const handlePrintExam = () => {
    window.print();
  };

  const totalPoolSelected = units
    .filter((u) => selectedUnitCodes.includes(u.unitCode))
    .reduce((acc, u) => acc + u.questionsCount, 0);

  return (
    <div className="space-y-6">
      {/* Configuration Studio (Collapsible once an exam is ready so preview stays above the fold) */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div
          className={`flex flex-col md:flex-row md:items-center justify-between gap-3 ${
            builderExpanded ? 'pb-4 border-b border-slate-100' : ''
          }`}
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
              <FileSpreadsheet className="w-4 h-4" />
              <span>مولّد الاختبارات المعياري بجدول المواصفات</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              بناء اختبار متوازن للطباعة (A4 / PDF) والإسناد الإلكتروني
            </h2>
            {builderExpanded && (
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                اختر الوحدات المستهدفة من المسار الشامل، وحدّد أوزان المستويات المعرفية، ليجمع النظام
                الاختبار مع نموذج الإجابة وجدول المواصفات تلقائيًا من الأسئلة المعتمدة.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {builderExpanded && (
              <div className="text-xs text-slate-500 tabular-nums">
                الوحدات المختارة: <strong className="text-slate-900">{selectedUnitCodes.length}</strong>{' '}
                · رصيد الأسئلة: <strong className="text-[#0F5C5C]">{totalPoolSelected}</strong>
              </div>
            )}
            {activeBlueprint && (
              <button
                type="button"
                onClick={() => setBuilderExpanded((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  builderExpanded
                    ? 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
                    : 'text-white bg-[#0F5C5C] border-[#0F5C5C] hover:bg-[#0B4747]'
                }`}
              >
                {builderExpanded ? (
                  <>
                    <span>إخفاء نموذج الإعداد</span>
                    <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>إعداد اختبار جديد</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Exam Metadata + Cognitive Distribution */}
        {builderExpanded && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                عنوان الاختبار
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-1">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  الصف / المرحلة
                </label>
                <input
                  type="text"
                  value={gradeLabel}
                  onChange={(e) => setGradeLabel(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  عدد الأسئلة (٥–٣٠)
                </label>
                <input
                  type="number"
                  min={5}
                  max={30}
                  value={totalQuestions}
                  onChange={(e) =>
                    setTotalQuestions(Math.min(30, Math.max(5, Number(e.target.value) || 12)))
                  }
                  className="w-full px-2.5 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  درجة السؤال
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={marksPerQuestion}
                  onChange={(e) =>
                    setMarksPerQuestion(Math.min(5, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full px-2.5 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            {/* Cognitive Sliders */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Sliders className="w-3.5 h-3.5 text-[#0F5C5C]" />
                  <span>توزيع المستويات المعرفية (المجموع ١٠٠٪)</span>
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => applyPreset(30, 40, 30)}
                    className="text-[#0F5C5C] hover:underline cursor-pointer"
                  >
                    متوازن
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => applyPreset(50, 35, 15)}
                    className="text-slate-600 hover:underline cursor-pointer"
                  >
                    تأسيسي
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => applyPreset(20, 35, 45)}
                    className="text-slate-600 hover:underline cursor-pointer"
                  >
                    تميّز
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-700">تذكّر وفهم</span>
                    <span className="font-semibold text-slate-900 tabular-nums">{recallPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={5}
                    value={recallPct}
                    onChange={(e) => handleRecallChange(Number(e.target.value))}
                    className="w-full accent-[#0F5C5C]"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-700">تطبيق عملي</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {applicationPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100 - recallPct}
                    step={5}
                    value={applicationPct}
                    onChange={(e) => handleApplicationChange(Number(e.target.value))}
                    className="w-full accent-[#0F5C5C]"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-700">تحليل وتمييز (محسوب تلقائيًا)</span>
                    <span className="font-semibold text-[#0F5C5C] tabular-nums">
                      {analysisPct}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#C89B3C] transition-all"
                      style={{ width: `${analysisPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Domain-Grouped Unit Picker */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                اختر الوحدات المشمولة في الاختبار (حتى ١٢ وحدة)
              </span>
              <button
                type="button"
                onClick={() => setSelectedUnitCodes([])}
                className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                مسح التحديد
              </button>
            </div>

            {loadingInit ? (
              <div className="h-52 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
            ) : (
              <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {unitsByDomain.map((domain) => (
                  <div key={domain.code} className="p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0F5C5C]">{domain.labelAr}</span>
                      <button
                        type="button"
                        onClick={() => toggleDomainUnits(domain.code)}
                        className="text-[11px] text-slate-500 hover:text-[#0F5C5C] cursor-pointer"
                      >
                        تحديد / إلغاء المجال
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {domain.items.map((u) => {
                        const checked = selectedUnitCodes.includes(u.unitCode);
                        return (
                          <label
                            key={u.unitCode}
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'bg-teal-50/70 border-[#0F5C5C] text-slate-900 font-medium'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleUnitCode(u.unitCode)}
                                className="accent-[#0F5C5C] shrink-0"
                              />
                              <span className="truncate">{u.title}</span>
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                              {u.questionsCount} س
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Optional Extended Reading Passages (PIRLS / PISA / NAFS) */}
            {passages.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    إرفاق نصوص الفهم القرائي الممتدة (PIRLS / PISA / نافس) — اختياري (حتى نصّين)
                  </span>
                  {selectedPassageIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedPassageIds([])}
                      className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      إلغاء النصوص ({selectedPassageIds.length})
                    </button>
                  )}
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-50/60">
                  {passages.map((p) => {
                    const checked = selectedPassageIds.includes(p.id);
                    const disabled = !checked && selectedPassageIds.length >= 2;
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                          checked
                            ? 'bg-teal-50 border-[#0F5C5C] text-slate-900 font-medium cursor-pointer'
                            : disabled
                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => togglePassageId(p.id)}
                            className="accent-[#0F5C5C] shrink-0"
                          />
                          <span className="truncate">{p.titleAr}</span>
                        </span>
                        <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                          {p.frameworkTag} · {p.questionsCount} س
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-500 tabular-nums">
                الدرجة الكلية المتوقعة:{' '}
                <strong className="text-slate-900">{totalQuestions * marksPerQuestion} درجة</strong>
                {selectedPassageIds.length > 0 && (
                  <span className="mr-2 text-[#0F5C5C]">
                    · {selectedPassageIds.length} نص قرائي مرفق
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={
                  generating || (selectedUnitCodes.length === 0 && selectedPassageIds.length === 0)
                }
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <BookOpenCheck className="w-4 h-4" />
                <span>
                  {generating ? 'جاري تجميع الاختبار...' : 'توليد الاختبار وجدول المواصفات'}
                </span>
              </button>
            </div>
          </div>
        </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="no-print flex items-start gap-2.5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="no-print flex items-start gap-2.5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Saved Blueprints Archive Strip */}
      {savedBlueprints.length > 0 && (
        <section className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">
            الاختبارات المحفوظة في أرشيف المدرسة ({savedBlueprints.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {savedBlueprints.map((bp) => {
              const isCurrent = activeBlueprint?.id === bp.id;
              return (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => void handleLoadSavedBlueprint(bp.id)}
                  className={`text-right px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-semibold truncate max-w-[210px]">{bp.title}</div>
                  <div
                    className={`text-[11px] tabular-nums mt-0.5 ${
                      isCurrent ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {bp.totalQuestions} سؤالًا · {bp.totalMarks} درجة
                    {bp.assignedAssignmentId ? ' · مُسند إلكترونيًا' : ''}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Blueprint Workspace + Printable A4 Sheet */}
      {loadingBlueprint ? (
        <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : activeBlueprint ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Interactive Action Toolbar (hidden when printing) */}
          <div className="no-print p-4 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {activeBlueprint.title}
                </h3>
                <p className="text-xs text-slate-600 tabular-nums mt-0.5">
                  {activeBlueprint.organizationName} · {activeBlueprint.gradeLabel} ·{' '}
                  {activeBlueprint.totalQuestions} سؤالًا · {activeBlueprint.totalMarks} درجة
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="نطاق الطباعة PDF"
                  value={printMode}
                  onChange={(e) => setPrintMode(e.target.value as PrintBundleMode)}
                  className="px-2.5 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="full_pack">طباعة الحزمة الكاملة (ورقة + مفتاح + مواصفات)</option>
                  <option value="student_only">طباعة ورقة الطالب فقط (A4)</option>
                  <option value="teacher_key_specs">طباعة نموذج الإجابة وجدول المواصفات</option>
                </select>

                <button
                  type="button"
                  onClick={handlePrintExam}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / حفظ PDF</span>
                </button>
              </div>
            </div>

            {/* Digital Assignment Bar + View Tabs */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <div
                role="tablist"
                aria-label="معاينة مكونات الاختبار"
                className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg self-start"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'student_sheet'}
                  onClick={() => setActiveTab('student_sheet')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    activeTab === 'student_sheet'
                      ? 'bg-[#0F5C5C] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>ورقة الطالب</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'answer_key'}
                  onClick={() => setActiveTab('answer_key')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    activeTab === 'answer_key'
                      ? 'bg-[#0F5C5C] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>نموذج الإجابة والتعليل</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'specifications'}
                  onClick={() => setActiveTab('specifications')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    activeTab === 'specifications'
                      ? 'bg-[#0F5C5C] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>جدول المواصفات وتبديل الأسئلة</span>
                </button>
              </div>

              {canAssignDigitally && classrooms.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="الفصل المستهدف للواجب الإلكتروني"
                    value={assignClassroomId}
                    onChange={(e) => setAssignClassroomId(Number(e.target.value))}
                    className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                  >
                    {classrooms.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.studentCount} طالب)
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label="تاريخ الاستحقاق"
                    value={assignDueAt}
                    onChange={(e) => setAssignDueAt(e.target.value)}
                    className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={assigning || !assignClassroomId}
                    onClick={() => void handleAssignDigitally()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-white hover:bg-teal-50 border border-[#0F5C5C] disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {assigning
                        ? 'جاري الإسناد...'
                        : activeBlueprint.assignedAssignmentId
                        ? 'إعادة إسناد كواجب إلكتروني'
                        : 'إسناد كواجب إلكتروني'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Printable Target Area (.print-sheet-target) */}
          <div className="print-sheet-target p-6 space-y-8 bg-white">
            {/* 1. STUDENT EXAM SHEET */}
            <div
              className={
                activeTab === 'student_sheet'
                  ? 'block'
                  : printMode === 'student_only' || printMode === 'full_pack'
                  ? 'hidden print:block'
                  : 'hidden'
              }
            >
              {/* Official Arabic Exam Header */}
              <div className="border-2 border-slate-800 rounded-lg p-4 mb-6">
                <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-3 mb-3">
                  <div>
                    <p className="text-xs font-bold text-slate-700">
                      {activeBlueprint.organizationName}
                    </p>
                    <h4 className="font-display text-lg font-bold text-slate-950 mt-0.5">
                      {activeBlueprint.title}
                    </h4>
                  </div>
                  <div className="text-left text-xs text-slate-700 space-y-0.5 tabular-nums">
                    <div>الصف / المرحلة: {activeBlueprint.gradeLabel}</div>
                    <div>
                      الدرجة الكلية: <strong>{activeBlueprint.totalMarks}</strong> درجة
                    </div>
                    <div>عدد الأسئلة: {activeBlueprint.totalQuestions}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4 text-xs text-slate-800">
                  <div>اسم الطالب: ........................................</div>
                  <div>الفصل: ........................</div>
                  <div>الدرجة المستحقة: ......... / {activeBlueprint.totalMarks}</div>
                </div>
              </div>

              {(() => {
                const attachedPassages = activeBlueprint.passages ?? [];
                const passageQuestionIdSet = new Set(
                  attachedPassages.flatMap((p) => p.questionIds)
                );
                const questionById = new Map(activeBlueprint.questions.map((q) => [q.id, q]));
                const remainingQuestions = activeBlueprint.questions.filter(
                  (q) => !passageQuestionIdSet.has(q.id)
                );

                const renderQuestionBlock = (q: ExamBlueprintDetailClientDto['questions'][number]) => (
                  <div
                    key={q.id}
                    className="print-avoid-break pb-4 border-b border-slate-200 last:border-b-0 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-slate-900 leading-7">
                        <span className="inline-block ml-1.5 font-bold text-[#0F5C5C] tabular-nums">
                          {q.orderIndex}.
                        </span>
                        {q.questionText}
                      </p>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums shrink-0">
                        ({q.marks} {q.marks === 1 ? 'درجة' : 'درجات'})
                      </span>
                    </div>

                    {q.options.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pr-5 text-xs text-slate-800">
                        {q.options.map((opt) => (
                          <div
                            key={opt.optionKey}
                            className="flex items-start gap-2 py-1 px-2.5 rounded border border-slate-200"
                          >
                            <span className="font-bold text-slate-700">
                              ({OPTION_AR_KEYS[opt.optionKey] ?? opt.optionKey})
                            </span>
                            <span>{opt.optionText}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="pr-5 pt-1 text-xs text-slate-500">
                        الإجابة: ....................................................................................
                      </div>
                    )}
                  </div>
                );

                return (
                  <div className="space-y-6">
                    {attachedPassages.map((passage, pIdx) => {
                      const boundQuestions = passage.questionIds
                        .map((qid) => questionById.get(qid))
                        .filter(
                          (
                            item
                          ): item is ExamBlueprintDetailClientDto['questions'][number] =>
                            Boolean(item)
                        );
                      return (
                        <div key={passage.id} className="space-y-4">
                          <div className="print-avoid-break rounded-xl border-2 border-slate-700 bg-slate-50/70 p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-300 pb-2">
                              <h5 className="font-display text-sm font-bold text-slate-900">
                                نص الفهم القرائي ({pIdx + 1}): {passage.titleAr}
                              </h5>
                              <span className="text-[11px] font-semibold text-[#0F5C5C]">
                                اقرأ النص الآتي بعناية ثم أجب عن الأسئلة التي تليه ({passage.frameworkTag})
                              </span>
                            </div>
                            <p className="text-sm leading-8 text-slate-900 whitespace-pre-line font-medium">
                              {passage.passageTextAr}
                            </p>
                          </div>
                          <div className="space-y-4">
                            {boundQuestions.map((q) => renderQuestionBlock(q))}
                          </div>
                        </div>
                      );
                    })}

                    {remainingQuestions.length > 0 && (
                      <div className="space-y-5">
                        {attachedPassages.length > 0 && (
                          <div className="border-b border-slate-300 pb-1.5 text-xs font-bold text-slate-700">
                            أسئلة المهارات اللغوية والوحدات الدراسية
                          </div>
                        )}
                        {remainingQuestions.map((q) => renderQuestionBlock(q))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* 2. TEACHER ANSWER KEY & EXPLANATIONS */}
            <div
              className={
                activeTab === 'answer_key'
                  ? 'block'
                  : printMode === 'teacher_key_specs' || printMode === 'full_pack'
                  ? `hidden print:block ${printMode === 'full_pack' ? 'print-break-before' : ''}`
                  : 'hidden'
              }
            >
              <div className="border-b-2 border-[#0F5C5C] pb-3 mb-4 flex items-center justify-between">
                <div>
                  <h4 className="font-display text-base font-bold text-slate-900">
                    نموذج الإجابة والتعليل التربوي — {activeBlueprint.title}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    نسخة المعلم والمشرف للتصحيح والمراجعة
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#0F5C5C] tabular-nums">
                  {activeBlueprint.totalQuestions} سؤالًا · {activeBlueprint.totalMarks} درجة
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border border-slate-200">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="p-2.5 border-b border-slate-200 w-10">#</th>
                      <th className="p-2.5 border-b border-slate-200">الوحدة والمهارة</th>
                      <th className="p-2.5 border-b border-slate-200">المستوى المعرفي</th>
                      <th className="p-2.5 border-b border-slate-200">الإجابة النموذجية</th>
                      <th className="p-2.5 border-b border-slate-200">التعليل النحوي / الإملائي</th>
                      <th className="p-2.5 border-b border-slate-200 w-14">الدرجة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeBlueprint.questions.map((q) => (
                      <tr key={q.id} className="print-avoid-break align-top">
                        <td className="p-2.5 font-bold text-slate-900 tabular-nums">
                          {q.orderIndex}
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-slate-900">{q.unitTitle}</div>
                          <div className="text-[11px] text-slate-500">{q.skillTitle}</div>
                        </td>
                        <td className="p-2.5 text-slate-700 whitespace-nowrap">
                          {COGNITIVE_BUCKET_LABEL[q.cognitiveBucket]}
                        </td>
                        <td className="p-2.5 font-semibold text-emerald-800">
                          {q.correctAnswerDisplayAr}
                        </td>
                        <td className="p-2.5 text-slate-600 leading-relaxed">{q.explanation}</td>
                        <td className="p-2.5 font-semibold text-slate-900 tabular-nums">
                          {q.marks}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 3. TABLE OF SPECIFICATIONS + INTERACTIVE QUESTION SWAP */}
            <div
              className={
                activeTab === 'specifications'
                  ? 'block space-y-6'
                  : printMode === 'teacher_key_specs' || printMode === 'full_pack'
                  ? 'hidden print:block print-break-before space-y-6'
                  : 'hidden'
              }
            >
              <div>
                <div className="border-b-2 border-[#0F5C5C] pb-3 mb-4 flex items-center justify-between">
                  <div>
                    <h4 className="font-display text-base font-bold text-slate-900">
                      جدول المواصفات المعرفي — {activeBlueprint.title}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      النسب المستهدفة: تذكّر وفهم{' '}
                      {activeBlueprint.cognitiveDistribution.recallComprehensionPct}% · تطبيق{' '}
                      {activeBlueprint.cognitiveDistribution.applicationPct}% · تحليل وتمييز{' '}
                      {activeBlueprint.cognitiveDistribution.analysisPct}%
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs border border-slate-200 tabular-nums">
                    <thead className="bg-slate-50 text-slate-700">
                      <tr>
                        <th className="p-2.5 border-b border-slate-200">الوحدة الدراسية</th>
                        <th className="p-2.5 border-b border-slate-200">الوزن النسبي</th>
                        <th className="p-2.5 border-b border-slate-200">تذكّر وفهم</th>
                        <th className="p-2.5 border-b border-slate-200">تطبيق</th>
                        <th className="p-2.5 border-b border-slate-200">تحليل وتمييز</th>
                        <th className="p-2.5 border-b border-slate-200">إجمالي الأسئلة</th>
                        <th className="p-2.5 border-b border-slate-200">الدرجات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeBlueprint.blueprintRows.map((row) => (
                        <tr key={row.unitCode}>
                          <td className="p-2.5 font-semibold text-slate-900">{row.unitTitle}</td>
                          <td className="p-2.5 text-slate-700">{row.weightPct}%</td>
                          <td className="p-2.5 text-slate-700">{row.recallCount}</td>
                          <td className="p-2.5 text-slate-700">{row.applicationCount}</td>
                          <td className="p-2.5 text-slate-700">{row.analysisCount}</td>
                          <td className="p-2.5 font-bold text-slate-900">{row.totalQuestions}</td>
                          <td className="p-2.5 font-bold text-[#0F5C5C]">{row.totalMarks}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold text-slate-900">
                      <tr>
                        <td className="p-2.5 border-t border-slate-200">المجموع الكلي</td>
                        <td className="p-2.5 border-t border-slate-200">100%</td>
                        <td className="p-2.5 border-t border-slate-200">
                          {activeBlueprint.blueprintRows.reduce((s, r) => s + r.recallCount, 0)}
                        </td>
                        <td className="p-2.5 border-t border-slate-200">
                          {activeBlueprint.blueprintRows.reduce((s, r) => s + r.applicationCount, 0)}
                        </td>
                        <td className="p-2.5 border-t border-slate-200">
                          {activeBlueprint.blueprintRows.reduce((s, r) => s + r.analysisCount, 0)}
                        </td>
                        <td className="p-2.5 border-t border-slate-200">
                          {activeBlueprint.totalQuestions}
                        </td>
                        <td className="p-2.5 border-t border-slate-200 text-[#0F5C5C]">
                          {activeBlueprint.totalMarks}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Interactive per-question swap list (hidden on print) */}
              <div className="no-print space-y-2.5">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-slate-900">
                    مراجعة الأسئلة واستبدال أي فقرة قبل الطباعة أو الإسناد
                  </h5>
                  <span className="text-[11px] text-slate-500">
                    يحافظ الاستبدال على نفس الوحدة والمستوى المعرفي
                  </span>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {activeBlueprint.questions.map((q) => (
                    <div
                      key={q.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-[11px] text-slate-500">
                          <strong className="text-slate-800">س{q.orderIndex}</strong> · {q.unitTitle}{' '}
                          · {q.skillTitle} ·{' '}
                          <span className="text-[#0F5C5C] font-medium">
                            {COGNITIVE_BUCKET_LABEL[q.cognitiveBucket]}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-900 leading-relaxed">
                          {q.questionText}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={swappingQuestionId === q.id}
                        onClick={() => void handleSwapQuestion(q.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${swappingQuestionId === q.id ? 'animate-spin' : ''}`}
                        />
                        <span>
                          {swappingQuestionId === q.id ? 'جاري التبديل...' : 'استبدال السؤال'}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
