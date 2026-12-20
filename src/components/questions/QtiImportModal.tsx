import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Layers,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  GRADE_BANDS,
  GRADE_BAND_LABELS,
  QUESTION_TYPE_LABELS,
  type GradeBand,
  type QuestionType,
} from '../../shared/questions.ts';
import type { SkillUnitDto } from '../../shared/skillUnits.ts';
import type { QtiImportResponseDto, SkillSummaryDto } from '../../shared/types.ts';

interface QtiImportModalProps {
  units: SkillUnitDto[];
  skills: SkillSummaryDto[];
  defaultUnitId?: number;
  defaultSkillId?: number;
  onClose: () => void;
  onImported: (result: QtiImportResponseDto) => void;
}

const MAX_CLIENT_ZIP_BYTES = 4 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف من جهازك.'));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('صيغة قراءة الملف غير متوقعة.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function QtiImportModal({
  units,
  skills,
  defaultUnitId,
  defaultSkillId,
  onClose,
  onImported,
}: QtiImportModalProps) {
  const initialMode: 'unit' | 'skill' =
    defaultUnitId && !defaultSkillId ? 'unit' : units.length > 0 && !defaultSkillId ? 'unit' : 'skill';

  const [targetMode, setTargetMode] = useState<'unit' | 'skill'>(initialMode);
  const [unitId, setUnitId] = useState<number>(defaultUnitId ?? units[0]?.id ?? 0);
  const [distributionMode, setDistributionMode] = useState<'round_robin_unit' | 'single_skill'>(
    'round_robin_unit'
  );
  const [unitMicroSkillId, setUnitMicroSkillId] = useState<number>(0);
  const [skillId, setSkillId] = useState<number>(defaultSkillId ?? skills[0]?.id ?? 0);
  const [difficultyLevel, setDifficultyLevel] = useState<number>(2);
  const [gradeBand, setGradeBand] = useState<GradeBand>('4-6');

  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSizeBytes, setFileSizeBytes] = useState<number>(0);
  const [zipBase64, setZipBase64] = useState<string | null>(null);

  const [preview, setPreview] = useState<QtiImportResponseDto | null>(null);
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set());

  const [busyPreview, setBusyPreview] = useState(false);
  const [busyImport, setBusyImport] = useState(false);
  const [busySample, setBusySample] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === unitId) ?? null,
    [units, unitId]
  );

  const unitMicroSkills = useMemo(() => {
    if (!selectedUnit) return [];
    return selectedUnit.microSkills;
  }, [selectedUnit]);

  const effectiveUnitMicroSkillId =
    unitMicroSkillId && unitMicroSkills.some((m) => m.skillId === unitMicroSkillId)
      ? unitMicroSkillId
      : unitMicroSkills[0]?.skillId ?? 0;

  const handleFileChange = async (file: File | null) => {
    setError(null);
    setPreview(null);
    setSelectedIndexes(new Set());

    if (!file) {
      setFileName(null);
      setFileSizeBytes(0);
      setZipBase64(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('يرجى اختيار ملف مضغوط بصيغة (.zip) يطابق معيار IMS QTI v2.1.');
      return;
    }

    if (file.size === 0 || file.size > MAX_CLIENT_ZIP_BYTES) {
      setError('حجم ملف QTI يجب أن يكون أقل من ٤ ميجابايت.');
      return;
    }

    try {
      const base64 = await readFileAsBase64(file);
      setFileName(file.name);
      setFileSizeBytes(file.size);
      setZipBase64(base64);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر قراءة ملف ZIP.');
    }
  };

  const handleDownloadSample = async () => {
    setBusySample(true);
    setError(null);
    try {
      const activeSkill = skills.find((s) => s.id === skillId);
      const blob = await apiClient.downloadQtiSampleZip({
        unitTitle: targetMode === 'unit' ? selectedUnit?.title : undefined,
        skillTitle: targetMode === 'skill' ? activeSkill?.title : undefined,
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'arabic-qti-v21-sample.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل حزمة QTI النموذجية.');
    } finally {
      setBusySample(false);
    }
  };

  const buildPayload = (dryRun: boolean) => ({
    zipBase64: zipBase64!,
    fileName: fileName ?? 'qti-package.zip',
    targetMode,
    unitId: targetMode === 'unit' ? unitId : null,
    skillId:
      targetMode === 'skill'
        ? skillId
        : distributionMode === 'single_skill'
        ? effectiveUnitMicroSkillId || null
        : null,
    distributionMode: targetMode === 'unit' ? distributionMode : ('single_skill' as const),
    difficultyLevel,
    gradeBand,
    dryRun,
    selectedIndexes: dryRun ? undefined : Array.from(selectedIndexes),
  });

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zipBase64) {
      setError('يرجى رفع ملف حزمة QTI v2.1 بصيغة (.zip) أولاً.');
      return;
    }
    if (targetMode === 'unit' && !unitId) {
      setError('يرجى اختيار الوحدة الدراسية المستهدفة.');
      return;
    }
    if (targetMode === 'skill' && !skillId) {
      setError('يرجى اختيار المهارة المستهدفة.');
      return;
    }

    setBusyPreview(true);
    setError(null);
    try {
      const res = await apiClient.importQtiQuestions(buildPayload(true));
      setPreview(res);
      setSelectedIndexes(new Set(res.items.map((item) => item.index)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر فحص ملف QTI v2.1.');
    } finally {
      setBusyPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!zipBase64 || selectedIndexes.size === 0) {
      setError('يرجى تحديد سؤال واحد على الأقل للاستيراد.');
      return;
    }

    setBusyImport(true);
    setError(null);
    try {
      const res = await apiClient.importQtiQuestions(buildPayload(false));
      onImported(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر استيراد الأسئلة إلى البنك.');
    } finally {
      setBusyImport(false);
    }
  };

  const toggleIndex = (idx: number) => {
    setSelectedIndexes((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleAll = () => {
    if (!preview) return;
    if (selectedIndexes.size === preview.items.length) {
      setSelectedIndexes(new Set());
    } else {
      setSelectedIndexes(new Set(preview.items.map((i) => i.index)));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qti-import-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F5C5C] flex items-center justify-center shrink-0">
              <FileArchive className="w-5 h-5" />
            </div>
            <div>
              <h2 id="qti-import-modal-title" className="font-display text-base font-bold text-slate-900">
                استيراد أسئلة بصيغة QTI v2.1 (.zip)
              </h2>
              <p className="text-xs text-slate-500">
                يدعم حزم IMS QTI v2.1 (اختيار من متعدد، صح وخطأ، إكمال فراغ، توصيل، ترتيب، إجابة قصيرة)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Governance notice */}
          <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-2 flex-1 min-w-[240px]">
              <ShieldCheck className="w-4 h-4 text-[#0F5C5C] shrink-0 mt-0.5" />
              <span>
                تُفحص ملفات XML بأمان كامل وتُحفظ الأسئلة المستوردة بحالة{' '}
                <strong>بانتظار المراجعة البشرية</strong> كمسودة حتى يعتمدها المشرف الأكاديمي قبل النشر للطلاب.
              </span>
            </div>
            <button
              type="button"
              onClick={handleDownloadSample}
              disabled={busySample}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-white border border-teal-300 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{busySample ? 'جاري التجهيز...' : 'تحميل حزمة نموذجية (.zip)'}</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Configuration & Upload */}
          {!preview ? (
            <form onSubmit={handlePreview} className="space-y-4">
              {/* Target mode selector */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  أين تريد إضافة الأسئلة المستوردة؟
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTargetMode('unit')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                      targetMode === 'unit'
                        ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>وحدة دراسية كاملة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode('skill')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                      targetMode === 'skill'
                        ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>مهارة لغوية محددة</span>
                  </button>
                </div>
              </div>

              {targetMode === 'unit' ? (
                <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="space-y-1.5">
                    <label htmlFor="qti-unit-select" className="block text-xs font-medium text-slate-700">
                      الوحدة الدراسية
                    </label>
                    <select
                      id="qti-unit-select"
                      value={unitId}
                      onChange={(e) => {
                        setUnitId(Number(e.target.value));
                        setUnitMicroSkillId(0);
                      }}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.subjectNameAr} — {u.title} ({u.totalMicroSkillsCount} مهارات)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="qti-unit-dist" className="block text-xs font-medium text-slate-700">
                      توزيع الأسئلة داخل الوحدة
                    </label>
                    <select
                      id="qti-unit-dist"
                      value={distributionMode}
                      onChange={(e) =>
                        setDistributionMode(e.target.value as 'round_robin_unit' | 'single_skill')
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="round_robin_unit">توزيع تلقائي متوازن على مهارات الوحدة</option>
                      <option value="single_skill">إسناد جميع الأسئلة لمهارة فرعية واحدة بالوحدة</option>
                    </select>
                  </div>

                  {distributionMode === 'single_skill' && unitMicroSkills.length > 0 && (
                    <div className="sm:col-span-2 space-y-1.5">
                      <label htmlFor="qti-unit-micro" className="block text-xs font-medium text-slate-700">
                        المهارة الفرعية داخل الوحدة
                      </label>
                      <select
                        id="qti-unit-micro"
                        value={effectiveUnitMicroSkillId}
                        onChange={(e) => setUnitMicroSkillId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        {unitMicroSkills.map((ms) => (
                          <option key={ms.skillId} value={ms.skillId}>
                            {ms.microSkillTag} · {ms.title} ({ms.skillCode})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="qti-skill-select" className="block text-xs font-medium text-slate-700">
                    المهارة اللغوية المستهدفة
                  </label>
                  <select
                    id="qti-skill-select"
                    value={skillId}
                    onChange={(e) => setSkillId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {skills.map((sk) => (
                      <option key={sk.id} value={sk.id}>
                        {sk.skillCode} — {sk.title} ({sk.subjectNameAr})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Defaults row */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="qti-grade-band" className="block text-xs font-medium text-slate-700">
                    الفئة الصفية الافتراضية
                  </label>
                  <select
                    id="qti-grade-band"
                    value={gradeBand}
                    onChange={(e) => setGradeBand(e.target.value as GradeBand)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {GRADE_BANDS.map((gb) => (
                      <option key={gb} value={gb}>
                        {GRADE_BAND_LABELS[gb]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="qti-diff" className="block text-xs font-medium text-slate-700">
                    مستوى الصعوبة الافتراضي: <strong className="tabular-nums">{difficultyLevel} / ٥</strong>
                  </label>
                  <input
                    id="qti-diff"
                    type="range"
                    min={1}
                    max={5}
                    value={difficultyLevel}
                    onChange={(e) => setDifficultyLevel(Number(e.target.value))}
                    className="w-full accent-[#0F5C5C] mt-2"
                  />
                </div>
              </div>

              {/* File Upload Zone */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  ملف حزمة الأسئلة (QTI v2.1 .zip)
                </label>
                <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-slate-300 hover:border-[#0F5C5C] rounded-xl bg-slate-50/70 hover:bg-teal-50/30 transition-colors cursor-pointer text-center">
                  <Upload className="w-7 h-7 text-[#0F5C5C]" />
                  {fileName ? (
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900">{fileName}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {(fileSizeBytes / 1024).toFixed(1)} كيلوبايت · جاهز للفحص والمعاينة
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-slate-800">
                        اضغط لاختيار ملف حزمة QTI v2.1 (.zip)
                      </p>
                      <p className="text-xs text-slate-500">
                        الحد الأقصى ٤ ميجابايت · حتى ٨٠ سؤالاً في الدفعة الواحدة
                      </p>
                    </div>
                  )}
                  <input
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busyPreview || !zipBase64}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <FileArchive className="w-3.5 h-3.5" />
                  <span>{busyPreview ? 'جاري فحص ملف QTI...' : 'فحص ومعاينة الأسئلة'}</span>
                </button>
              </div>
            </form>
          ) : (
            /* Step 2: Preview & Confirm */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900">
                    {preview.manifestTitle || fileName || 'حزمة QTI v2.1'}
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    تم العثور على <strong>{preview.items.length}</strong> سؤال صالح للاستيراد من أصل{' '}
                    {preview.totalXmlFilesScanned} ملف QTI
                    {preview.errors.length > 0 && ` · ${preview.errors.length} أخطاء تم تجاوزها`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    {selectedIndexes.size === preview.items.length
                      ? 'إلغاء تحديد الكل'
                      : 'تحديد الكل'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    تغيير الملف أو الوجهة
                  </button>
                </div>
              </div>

              {preview.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900 space-y-1">
                  {preview.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {preview.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
                  <div className="font-semibold">ملفات لم يتم استيرادها:</div>
                  {preview.errors.map((err, i) => (
                    <div key={i}>
                      • <span className="font-mono">{err.fileName}</span>: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {preview.items.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {preview.items.map((item) => {
                      const checked = selectedIndexes.has(item.index);
                      return (
                        <label
                          key={item.index}
                          className={`flex items-start gap-3 p-3.5 text-xs cursor-pointer transition-colors ${
                            checked ? 'bg-white' : 'bg-slate-50/70 opacity-60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleIndex(item.index)}
                            className="mt-1 accent-[#0F5C5C]"
                          />
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              <span className="font-semibold text-[#0F5C5C]">
                                {QUESTION_TYPE_LABELS[item.questionType as QuestionType]?.labelAr ??
                                  item.questionType}
                              </span>
                              <span>·</span>
                              <span className="font-mono">{item.targetSkillCode}</span>
                              <span className="truncate">{item.targetSkillTitle}</span>
                              {item.optionsCount > 0 && (
                                <span className="tabular-nums">({item.optionsCount} خيارات)</span>
                              )}
                            </div>
                            <div className="text-sm font-medium text-slate-900 leading-relaxed line-clamp-2">
                              {item.questionText}
                            </div>
                            {item.warnings.length > 0 && (
                              <div className="text-[11px] text-amber-800">
                                تنبيه: {item.warnings.join(' · ')}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 flex items-center justify-between gap-3 border-t border-slate-200">
                <div className="text-xs text-slate-600 tabular-nums">
                  المحدد للاستيراد: <strong>{selectedIndexes.size}</strong> سؤال
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={busyImport || selectedIndexes.size === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {busyImport
                        ? 'جاري الاستيراد...'
                        : `استيراد (${selectedIndexes.size}) إلى بنك الأسئلة`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
