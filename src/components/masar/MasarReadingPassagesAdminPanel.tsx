import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_PASSAGE_COGNITIVE_LABELS,
  MASAR_PASSAGE_FRAMEWORK_LABELS,
  MASAR_STAGE_BLUEPRINTS,
  countMasarArabicWords,
  type MasarPassageCognitiveLevel,
  type MasarPassageFrameworkTag,
  type MasarReadingPassageAdminDto,
  type MasarStageKey,
} from '../../shared/masar.ts';

interface MasarReadingPassagesAdminPanelProps {
  organizationId: number;
}

interface EditableQuestionDraft {
  questionId?: number;
  cognitiveLevel: MasarPassageCognitiveLevel;
  calibratedScale: number;
  questionText: string;
  options: Array<{ optionKey: 'A' | 'B' | 'C' | 'D'; optionText: string }>;
  correctOptionKey: 'A' | 'B' | 'C' | 'D';
  explanationAr: string;
}

interface EditablePassageForm {
  editingId: number | null;
  titleAr: string;
  gradeBand: MasarStageKey;
  frameworkTag: MasarPassageFrameworkTag;
  genreAr: string;
  passageTextAr: string;
  calibratedScale: number;
  isPublished: boolean;
  isGlobalLibrary: boolean;
  questions: EditableQuestionDraft[];
}

const OPTION_AR_LABELS: Record<'A' | 'B' | 'C' | 'D', string> = {
  A: 'أ',
  B: 'ب',
  C: 'ج',
  D: 'د',
};

const BAND_DEFAULT_SCALE: Record<MasarStageKey, number> = {
  '1-3': 166,
  '4-6': 194,
  '7-9': 216,
  '10-12': 236,
};

const BAND_DEFAULT_FRAMEWORK: Record<MasarStageKey, MasarPassageFrameworkTag> = {
  '1-3': 'PIRLS',
  '4-6': 'PIRLS',
  '7-9': 'PISA',
  '10-12': 'PISA',
};

function createBlankQuestion(
  cognitiveLevel: MasarPassageCognitiveLevel,
  calibratedScale: number
): EditableQuestionDraft {
  return {
    cognitiveLevel,
    calibratedScale,
    questionText: '',
    options: [
      { optionKey: 'A', optionText: '' },
      { optionKey: 'B', optionText: '' },
      { optionKey: 'C', optionText: '' },
      { optionKey: 'D', optionText: '' },
    ],
    correctOptionKey: 'A',
    explanationAr: '',
  };
}

function createEmptyForm(band: MasarStageKey = '4-6'): EditablePassageForm {
  const baseScale = BAND_DEFAULT_SCALE[band];
  return {
    editingId: null,
    titleAr: '',
    gradeBand: band,
    frameworkTag: BAND_DEFAULT_FRAMEWORK[band],
    genreAr: band === '1-3' ? 'قصة قصيرة' : band === '4-6' ? 'نص معلوماتي' : 'مقال تحليلي',
    passageTextAr: '',
    calibratedScale: baseScale,
    isPublished: true,
    isGlobalLibrary: false,
    questions: [
      createBlankQuestion('literal', Math.max(140, baseScale - 4)),
      createBlankQuestion('vocabulary_context', baseScale),
      createBlankQuestion('inferential', Math.min(260, baseScale + 6)),
    ],
  };
}

function toEditableForm(p: MasarReadingPassageAdminDto): EditablePassageForm {
  const keys: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  return {
    editingId: p.id,
    titleAr: p.titleAr,
    gradeBand: p.gradeBand,
    frameworkTag: p.frameworkTag,
    genreAr: p.genreAr,
    passageTextAr: p.passageTextAr,
    calibratedScale: p.calibratedScale,
    isPublished: p.isPublished,
    isGlobalLibrary: p.scope === 'platform_library',
    questions: p.questions.map((q) => {
      const normalizedOpts = keys.map((k) => {
        const found = q.options.find((o) => o.optionKey.toUpperCase() === k);
        return { optionKey: k, optionText: found?.optionText ?? '' };
      });
      const validCorrect = keys.includes(q.correctOptionKey as 'A' | 'B' | 'C' | 'D')
        ? (q.correctOptionKey as 'A' | 'B' | 'C' | 'D')
        : 'A';
      return {
        questionId: q.questionId,
        cognitiveLevel: q.cognitiveLevel,
        calibratedScale: q.calibratedScale,
        questionText: q.questionText,
        options: normalizedOpts,
        correctOptionKey: validCorrect,
        explanationAr: q.explanationAr ?? '',
      };
    }),
  };
}

export const MasarReadingPassagesAdminPanel: React.FC<MasarReadingPassagesAdminPanelProps> = ({
  organizationId,
}) => {
  const [passages, setPassages] = useState<MasarReadingPassageAdminDto[]>([]);
  const [canCreateGlobal, setCanCreateGlobal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [bandFilter, setBandFilter] = useState<MasarStageKey | 'all'>('all');
  const [frameworkFilter, setFrameworkFilter] = useState<MasarPassageFrameworkTag | 'all'>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Editor state
  const [editorForm, setEditorForm] = useState<EditablePassageForm | null>(null);
  const [showSplitPreview, setShowSplitPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cloningId, setCloningId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadPassages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listMasarReadingPassages(organizationId, {
        gradeBand: bandFilter,
        frameworkTag: frameworkFilter,
      });
      setPassages(res.passages);
      setCanCreateGlobal(res.canCreateGlobal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل مكتبة نصوص الفهم القرائي.');
    } finally {
      setLoading(false);
    }
  }, [bandFilter, frameworkFilter, organizationId]);

  useEffect(() => {
    void loadPassages();
  }, [loadPassages]);

  const stats = useMemo(() => {
    const total = passages.length;
    const published = passages.filter((p) => p.isPublished).length;
    const custom = passages.filter((p) => p.scope === 'school_custom').length;
    const totalQuestions = passages.reduce((sum, p) => sum + p.questions.length, 0);
    return { total, published, custom, totalQuestions };
  }, [passages]);

  const handleOpenNew = () => {
    setNotice(null);
    setError(null);
    setShowSplitPreview(false);
    const defaultBand = bandFilter === 'all' ? '4-6' : bandFilter;
    setEditorForm(createEmptyForm(defaultBand));
  };

  const handleOpenEdit = (passage: MasarReadingPassageAdminDto) => {
    setNotice(null);
    setError(null);
    setShowSplitPreview(false);
    setEditorForm(toEditableForm(passage));
  };

  const handleClone = async (passageId: number) => {
    setCloningId(passageId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.cloneMasarReadingPassage(organizationId, passageId);
      setNotice('تم نسخ النص إلى مكتبة مدرستك كمسودة قابلة للتخصيص والتعديل الفوري.');
      await loadPassages();
      setEditorForm(toEditableForm(res.passage));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر نسخ النص.');
    } finally {
      setCloningId(null);
    }
  };

  const handleDelete = async (passageId: number) => {
    setDeletingId(passageId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.deleteMasarReadingPassage(organizationId, passageId);
      setNotice(res.messageAr);
      setConfirmDeleteId(null);
      if (editorForm?.editingId === passageId) {
        setEditorForm(null);
      }
      await loadPassages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف أو أرشفة النص.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorForm || saving) return;
    setError(null);
    setNotice(null);

    const payloadQuestions = editorForm.questions.map((q) => ({
      questionId: q.questionId,
      cognitiveLevel: q.cognitiveLevel,
      calibratedScale: Number(q.calibratedScale) || editorForm.calibratedScale,
      questionText: q.questionText.trim(),
      options: q.options
        .filter((o) => o.optionText.trim().length > 0)
        .map((o) => ({ optionKey: o.optionKey, optionText: o.optionText.trim() })),
      correctOptionKey: q.correctOptionKey,
      explanationAr: q.explanationAr.trim() || undefined,
    }));

    for (let i = 0; i < payloadQuestions.length; i += 1) {
      const q = payloadQuestions[i];
      if (q.questionText.length < 5) {
        setError(`يرجى استكمال صياغة السؤال رقم ${i + 1}.`);
        return;
      }
      if (q.options.length < 3) {
        setError(`يجب توفير 3 خيارات مكتملة على الأقل للسؤال رقم ${i + 1}.`);
        return;
      }
      if (!q.options.some((o) => o.optionKey === q.correctOptionKey)) {
        setError(`الإجابة الصحيحة المحددة للسؤال رقم ${i + 1} غير متوفرة ضمن الخيارات المكتملة.`);
        return;
      }
    }

    setSaving(true);
    try {
      if (editorForm.editingId) {
        await apiClient.updateMasarReadingPassage(organizationId, editorForm.editingId, {
          titleAr: editorForm.titleAr.trim(),
          gradeBand: editorForm.gradeBand,
          frameworkTag: editorForm.frameworkTag,
          genreAr: editorForm.genreAr.trim(),
          passageTextAr: editorForm.passageTextAr.trim(),
          calibratedScale: Number(editorForm.calibratedScale),
          isPublished: editorForm.isPublished,
          questions: payloadQuestions,
        });
        setNotice('تم تحديث نص الفهم القرائي وحزمة أسئلته بنجاح.');
      } else {
        await apiClient.createMasarReadingPassage(organizationId, {
          titleAr: editorForm.titleAr.trim(),
          gradeBand: editorForm.gradeBand,
          frameworkTag: editorForm.frameworkTag,
          genreAr: editorForm.genreAr.trim(),
          passageTextAr: editorForm.passageTextAr.trim(),
          calibratedScale: Number(editorForm.calibratedScale),
          isPublished: editorForm.isPublished,
          isGlobalLibrary: canCreateGlobal ? editorForm.isGlobalLibrary : false,
          questions: payloadQuestions.map(({ questionId: _ignored, ...rest }) => rest),
        });
        setNotice('تم حفظ النص القرائي الجديد وإدراجه ضمن مكتبة «مسار» بنجاح.');
      }
      setEditorForm(null);
      await loadPassages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ النص القرائي.');
    } finally {
      setSaving(false);
    }
  };

  const updateQuestionField = <K extends keyof EditableQuestionDraft>(
    idx: number,
    key: K,
    value: EditableQuestionDraft[K]
  ) => {
    setEditorForm((prev) => {
      if (!prev) return prev;
      const nextQuestions = [...prev.questions];
      nextQuestions[idx] = { ...nextQuestions[idx], [key]: value };
      return { ...prev, questions: nextQuestions };
    });
  };

  const updateQuestionOption = (qIdx: number, optKey: 'A' | 'B' | 'C' | 'D', text: string) => {
    setEditorForm((prev) => {
      if (!prev) return prev;
      const nextQuestions = [...prev.questions];
      const q = nextQuestions[qIdx];
      nextQuestions[qIdx] = {
        ...q,
        options: q.options.map((o) => (o.optionKey === optKey ? { ...o, optionText: text } : o)),
      };
      return { ...prev, questions: nextQuestions };
    });
  };

  const editorWordCount = editorForm ? countMasarArabicWords(editorForm.passageTextAr) : 0;

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-lg font-bold text-slate-900">
            مكتبة نصوص الفهم القرائي الممتدة (PIRLS / PISA) ومحرر الإدارة
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            نصوص عربية مضبوطة بالشكل لكل مرحلة عمرية تُستدعى تلقائيًا كحزم قرائية متعددة الأسئلة داخل
            اختبار «مسار» بشاشة مقسّمة. يمكن للإدارة والمشرف الأكاديمي إضافة نصوص جديدة أو نسخ وتخصيص
            أي نص من المكتبة المركزية.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500 tabular-nums">
            <span>إجمالي النصوص: {stats.total}</span>
            <span aria-hidden="true">·</span>
            <span>منشورة في الاختبارات: {stats.published}</span>
            <span aria-hidden="true">·</span>
            <span>مخصصة للمدرسة: {stats.custom}</span>
            <span aria-hidden="true">·</span>
            <span>مجموع أسئلة الحزم: {stats.totalQuestions} سؤالًا</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة نص قرائي جديد</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-900"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold">
          {error}
        </div>
      )}

      {/* Full Passage & Question Bundle Editor */}
      {editorForm && (
        <form
          onSubmit={(e) => void handleSaveEditor(e)}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editorForm.editingId
                  ? 'تعديل نص الفهم القرائي وحزمة الأسئلة'
                  : 'إنشاء نص فهم قرائي ممتد جديد'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {MASAR_STAGE_BLUEPRINTS[editorForm.gradeBand].tashkeelPolicyAr} · المدى الموصى به:{' '}
                {MASAR_STAGE_BLUEPRINTS[editorForm.gradeBand].wordCountTargetAr}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSplitPreview((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  showSplitPreview
                    ? 'bg-teal-50 border-[#0F5C5C] text-[#0F5C5C]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showSplitPreview ? 'العودة للتحرير' : 'معاينة الشاشة المقسّمة'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorForm(null)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
              >
                إلغاء
              </button>
            </div>
          </div>

          {showSplitPreview ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#F7F9FA] p-5 rounded-xl border border-slate-200">
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <span>{editorForm.frameworkTag}</span>
                  <span aria-hidden="true">·</span>
                  <span>{editorForm.genreAr || 'نص قرائي'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{editorWordCount} كلمة</span>
                </div>
                <h4 className="text-lg font-bold text-slate-900">
                  {editorForm.titleAr || 'عنوان النص القرائي'}
                </h4>
                <div className="text-base text-slate-800 leading-9 whitespace-pre-line">
                  {editorForm.passageTextAr || 'سيظهر النص العربي المضبوط بالشكل هنا...'}
                </div>
              </div>

              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="text-xs text-[#0F5C5C] font-semibold tabular-nums">
                  معاينة السؤال 1 من {editorForm.questions.length} على هذا النص ·{' '}
                  {
                    MASAR_PASSAGE_COGNITIVE_LABELS[editorForm.questions[0]?.cognitiveLevel ?? 'literal']
                      .shortAr
                  }
                </div>
                <div className="text-base font-bold text-slate-900 leading-relaxed">
                  {editorForm.questions[0]?.questionText || 'صياغة السؤال الأول...'}
                </div>
                <div className="space-y-2">
                  {(editorForm.questions[0]?.options ?? []).map((opt) => (
                    <div
                      key={opt.optionKey}
                      className={`p-3 rounded-lg border text-sm flex items-center gap-2.5 ${
                        editorForm.questions[0]?.correctOptionKey === opt.optionKey
                          ? 'border-emerald-300 bg-emerald-50/60 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-[#F7F9FA] text-slate-700'
                      }`}
                    >
                      <span className="w-6 h-6 rounded border border-slate-300 bg-white text-xs font-bold flex items-center justify-center shrink-0">
                        {OPTION_AR_LABELS[opt.optionKey]}
                      </span>
                      <span>{opt.optionText || 'نص الخيار...'}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Metadata Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="lg:col-span-2 space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">عنوان النص</label>
                  <input
                    type="text"
                    required
                    value={editorForm.titleAr}
                    onChange={(e) =>
                      setEditorForm((prev) => (prev ? { ...prev, titleAr: e.target.value } : prev))
                    }
                    placeholder="مثال: مَكْتَبَةُ القَرْيَةِ المُتَنَقِّلَةُ"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    المرحلة العمرية
                  </label>
                  <select
                    value={editorForm.gradeBand}
                    onChange={(e) => {
                      const nextBand = e.target.value as MasarStageKey;
                      setEditorForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              gradeBand: nextBand,
                              calibratedScale: prev.editingId
                                ? prev.calibratedScale
                                : BAND_DEFAULT_SCALE[nextBand],
                              frameworkTag: prev.editingId
                                ? prev.frameworkTag
                                : BAND_DEFAULT_FRAMEWORK[nextBand],
                            }
                          : prev
                      );
                    }}
                    className="w-full px-3 py-2.5 text-sm bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                  >
                    <option value="1-3">الصفوف 1–3 (الطفولة المبكرة)</option>
                    <option value="4-6">الصفوف 4–6 (الابتدائية العليا)</option>
                    <option value="7-9">الصفوف 7–9 (المرحلة المتوسطة)</option>
                    <option value="10-12">الصفوف 10–12 (المرحلة الثانوية)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    الإطار المعياري
                  </label>
                  <select
                    value={editorForm.frameworkTag}
                    onChange={(e) =>
                      setEditorForm((prev) =>
                        prev
                          ? { ...prev, frameworkTag: e.target.value as MasarPassageFrameworkTag }
                          : prev
                      )
                    }
                    className="w-full px-3 py-2.5 text-sm bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                  >
                    <option value="PIRLS">PIRLS</option>
                    <option value="PISA">PISA</option>
                    <option value="NAFS">نافس (NAFS)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">نوع النص</label>
                  <input
                    type="text"
                    required
                    value={editorForm.genreAr}
                    onChange={(e) =>
                      setEditorForm((prev) => (prev ? { ...prev, genreAr: e.target.value } : prev))
                    }
                    placeholder="قصة قصيرة / نص معلوماتي / مقال نقدي"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    الصعوبة المعيارية (140–260)
                  </label>
                  <input
                    type="number"
                    min={140}
                    max={260}
                    required
                    value={editorForm.calibratedScale}
                    onChange={(e) =>
                      setEditorForm((prev) =>
                        prev ? { ...prev, calibratedScale: Number(e.target.value) } : prev
                      )
                    }
                    className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                  />
                </div>

                <div className="lg:col-span-2 flex flex-wrap items-center gap-5 pt-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editorForm.isPublished}
                      onChange={(e) =>
                        setEditorForm((prev) =>
                          prev ? { ...prev, isPublished: e.target.checked } : prev
                        )
                      }
                      className="w-4 h-4 accent-[#0F5C5C] rounded"
                    />
                    <span>منشور ومتاح تلقائيًا في اختبارات «مسار»</span>
                  </label>

                  {canCreateGlobal && !editorForm.editingId && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editorForm.isGlobalLibrary}
                        onChange={(e) =>
                          setEditorForm((prev) =>
                            prev ? { ...prev, isGlobalLibrary: e.target.checked } : prev
                          )
                        }
                        className="w-4 h-4 accent-[#0F5C5C] rounded"
                      />
                      <span>إضافة إلى المكتبة المركزية لكل المدارس</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Passage Text */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    النص العربي المضبوط بالشكل
                  </label>
                  <span className="text-xs text-slate-500 tabular-nums">
                    عدد الكلمات الحالي: {editorWordCount} كلمة
                  </span>
                </div>
                <textarea
                  required
                  rows={5}
                  value={editorForm.passageTextAr}
                  onChange={(e) =>
                    setEditorForm((prev) =>
                      prev ? { ...prev, passageTextAr: e.target.value } : prev
                    )
                  }
                  placeholder="أدخل النص القرائي مقسّمًا إلى فقرات واضحة ومضبوطًا بالشكل بما يلائم المرحلة العمرية..."
                  className="w-full px-4 py-3 text-base leading-8 bg-[#F7F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                />
              </div>

              {/* Progressive Questions Builder */}
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      حزمة الأسئلة المتدرجة على النص (2 – 5 أسئلة)
                    </h4>
                    <p className="text-xs text-slate-500">
                      يُقدَّم النص للطالب متتابعًا وفق هذا الترتيب المعرفي (صريح ← مفردات ← استنتاج ←
                      تقويم).
                    </p>
                  </div>
                  {editorForm.questions.length < 5 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditorForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                questions: [
                                  ...prev.questions,
                                  createBlankQuestion(
                                    'critical_eval',
                                    Math.min(260, prev.calibratedScale + 6)
                                  ),
                                ],
                              }
                            : prev
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة سؤال للحزمة</span>
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  {editorForm.questions.map((q, qIdx) => (
                    <div
                      key={qIdx}
                      className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                          السؤال {qIdx + 1} من {editorForm.questions.length}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={q.cognitiveLevel}
                            onChange={(e) =>
                              updateQuestionField(
                                qIdx,
                                'cognitiveLevel',
                                e.target.value as MasarPassageCognitiveLevel
                              )
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                          >
                            <option value="literal">فهم صريح</option>
                            <option value="vocabulary_context">مفردات وسياق</option>
                            <option value="inferential">فهم استنتاجي</option>
                            <option value="critical_eval">تقويم ونقد</option>
                          </select>

                          <input
                            type="number"
                            min={140}
                            max={260}
                            value={q.calibratedScale}
                            onChange={(e) =>
                              updateQuestionField(qIdx, 'calibratedScale', Number(e.target.value))
                            }
                            aria-label="مقياس صعوبة السؤال"
                            className="w-20 px-2.5 py-1.5 text-xs tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                          />

                          {editorForm.questions.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditorForm((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        questions: prev.questions.filter((_, i) => i !== qIdx),
                                      }
                                    : prev
                                )
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg"
                              title="حذف السؤال"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        type="text"
                        required
                        value={q.questionText}
                        onChange={(e) => updateQuestionField(qIdx, 'questionText', e.target.value)}
                        placeholder="اكتب صياغة السؤال بوضوح..."
                        className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                      />

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {q.options.map((opt) => {
                          const isCorrect = q.correctOptionKey === opt.optionKey;
                          return (
                            <div
                              key={opt.optionKey}
                              className={`flex items-center gap-2 p-2 rounded-lg border bg-white ${
                                isCorrect ? 'border-emerald-400' : 'border-slate-200'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`correct-q-${qIdx}`}
                                checked={isCorrect}
                                onChange={() =>
                                  updateQuestionField(qIdx, 'correctOptionKey', opt.optionKey)
                                }
                                className="w-4 h-4 accent-[#0F5C5C] shrink-0"
                                title="تحديد كإجابة صحيحة"
                              />
                              <span className="text-xs font-bold text-slate-600 w-4 shrink-0">
                                {OPTION_AR_LABELS[opt.optionKey]}
                              </span>
                              <input
                                type="text"
                                value={opt.optionText}
                                onChange={(e) =>
                                  updateQuestionOption(qIdx, opt.optionKey, e.target.value)
                                }
                                placeholder={`نص الخيار ${OPTION_AR_LABELS[opt.optionKey]}...`}
                                className="flex-1 text-xs bg-transparent focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        value={q.explanationAr}
                        onChange={(e) => updateQuestionField(qIdx, 'explanationAr', e.target.value)}
                        placeholder="تعليل تربوي موجز للإجابة الصحيحة (اختياري — يُحفظ للإدارة فقط)"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditorForm(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-xl transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ النص وحزمة الأسئلة'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Stage & Framework Segmented Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
          {(
            [
              ['all', 'جميع المراحل'],
              ['1-3', 'الصفوف 1–3'],
              ['4-6', 'الصفوف 4–6'],
              ['7-9', 'الصفوف 7–9'],
              ['10-12', 'الصفوف 10–12'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setBandFilter(val)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                bandFilter === val
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          {(
            [
              ['all', 'كل الأطر'],
              ['PIRLS', 'PIRLS'],
              ['PISA', 'PISA'],
              ['NAFS', 'نافس'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFrameworkFilter(val)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                frameworkFilter === val
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Passages List */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
          جاري تحميل مكتبة نصوص الفهم القرائي...
        </div>
      ) : passages.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-bold text-slate-900">لا توجد نصوص مطابقة للتصفية الحالية</div>
          <p className="text-xs text-slate-500">
            يمكنك تغيير المرحلة العمرية أو إضافة نص قرائي جديد مخصص لمدرستك.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {passages.map((p) => {
            const isExpanded = expandedId === p.id;
            return (
              <div
                key={p.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                      <span className="font-semibold text-[#0F5C5C]">الصفوف {p.gradeBand}</span>
                      <span aria-hidden="true">·</span>
                      <span>{MASAR_PASSAGE_FRAMEWORK_LABELS[p.frameworkTag] ?? p.frameworkTag}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.genreAr}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.wordCount} كلمة</span>
                      <span aria-hidden="true">·</span>
                      <span>مقياس {p.calibratedScale}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.questions.length} أسئلة</span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900">{p.titleAr}</h3>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={
                          p.isPublished
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {p.isPublished ? 'منشور في الاختبارات' : 'مسودة غير منشورة'}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">
                        {p.scope === 'platform_library'
                          ? 'المكتبة المركزية المدمجة'
                          : 'نص مخصص للمدرسة'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : p.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-lg"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isExpanded ? 'إخفاء الأسئلة' : 'استعراض الأسئلة'}</span>
                    </button>

                    {p.canEdit ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(p)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </button>

                        {confirmDeleteId === p.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === p.id}
                              onClick={() => void handleDelete(p.id)}
                              className="px-2.5 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg"
                            >
                              {deletingId === p.id ? 'جاري التنفيذ...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={cloningId === p.id}
                        onClick={() => void handleClone(p.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>
                          {cloningId === p.id ? 'جاري النسخ...' : 'نسخ وتخصيص للمدرسة'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Passage Text Preview */}
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-100 text-sm text-slate-800 leading-8 whitespace-pre-line">
                  {p.passageTextAr}
                </div>

                {/* Expandable Questions List */}
                {isExpanded && (
                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <div className="text-xs font-bold text-slate-700">
                      حزمة الأسئلة المرتبطة بهذا النص ({p.questions.length} أسئلة متتابعة):
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {p.questions.map((q) => (
                        <div
                          key={q.questionId ?? q.itemOrder}
                          className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                            <span className="font-semibold text-[#0F5C5C]">
                              س{q.itemOrder} ·{' '}
                              {MASAR_PASSAGE_COGNITIVE_LABELS[q.cognitiveLevel]?.shortAr ??
                                q.cognitiveLevel}
                            </span>
                            <span>مقياس {q.calibratedScale}</span>
                          </div>
                          <div className="text-xs font-bold text-slate-900 leading-relaxed">
                            {q.questionText}
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-600">
                            {q.options.map((o) => {
                              const isCorrect = o.optionKey === q.correctOptionKey;
                              return (
                                <li
                                  key={o.optionKey}
                                  className={`flex items-start gap-1.5 ${
                                    isCorrect ? 'text-emerald-700 font-bold' : ''
                                  }`}
                                >
                                  {isCorrect && (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  )}
                                  <span>
                                    {OPTION_AR_LABELS[o.optionKey as 'A' | 'B' | 'C' | 'D'] ??
                                      o.optionKey}
                                    ) {o.optionText}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
