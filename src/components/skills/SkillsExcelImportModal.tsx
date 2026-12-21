import { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  SKILL_EXCEL_COLUMNS,
  SKILL_IMPORT_MAX_ROWS,
  mapSpreadsheetRowToSkillImport,
  type RawSkillImportRow,
} from '../../shared/skillsGraph.ts';
import type { SkillBulkImportResponseDto } from '../../shared/types.ts';

interface SkillsExcelImportModalProps {
  canDirectPublish: boolean;
  onClose: () => void;
  onImported: () => void;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function SkillsExcelImportModal({
  canDirectPublish,
  onClose,
  onImported,
}: SkillsExcelImportModalProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<RawSkillImportRow[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<'skip' | 'update'>('skip');
  const [preview, setPreview] = useState<SkillBulkImportResponseDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadTemplate = () => {
    const sampleRow1: Record<string, string> = {};
    const sampleRow2: Record<string, string> = {};

    for (const col of SKILL_EXCEL_COLUMNS) {
      sampleRow1[col.headerAr] = col.sample;
    }
    sampleRow2['رمز المجال'] = 'RD';
    sampleRow2['رمز المهارة'] = 'RD-09-02';
    sampleRow2['اسم المهارة'] = 'استنتاج المعنى الضمني من سياق النص';
    sampleRow2['الوصف'] = 'يستنتج المتعلم الدلالات غير المصرح بها استنادًا إلى القرائن السياقية.';
    sampleRow2['الصف الأدنى'] = '5';
    sampleRow2['الصف الأعلى'] = '8';
    sampleRow2['المستوى المعرفي'] = 'analysis';
    sampleRow2['المسار'] = 'micro_skills';
    sampleRow2['مستوى النحو'] = '';
    sampleRow2['أهداف التعلم'] = 'ربط القرائن السياقية بالمعنى المقصود | تعليل الاستنتاج من النص';
    sampleRow2['الأخطاء الشائعة'] = 'الاكتفاء بالمعنى الحرفي دون مراعاة السياق';
    sampleRow2['شرح القاعدة'] = 'المعنى الضمني يُفهم من تضافر الألفاظ والموقف السياقي داخل النص.';
    sampleRow2['المتطلبات السابقة'] = 'RD-09-01';

    const worksheet = XLSX.utils.json_to_sheet([sampleRow1, sampleRow2]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'خريطة_المهارات');

    const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'قالب_استيراد_المهارات_العربية.xlsx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setError(null);
    setPreview(null);
    setParsedRows([]);
    setFileName(null);

    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError('حجم الملف يتجاوز الحد المسموح (٥ ميجابايت).');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setError('الملف لا يحتوي على أي ورقة عمل صالحة.');
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });

      if (rawObjects.length === 0) {
        setError('ورقة العمل فارغة ولا تحتوي على صفوف مهارات.');
        return;
      }

      if (rawObjects.length > SKILL_IMPORT_MAX_ROWS) {
        setError(
          `يحتوي الملف على ${rawObjects.length} صفًا، والحد الأقصى للدفعة الواحدة هو ${SKILL_IMPORT_MAX_ROWS} مهارة.`
        );
        return;
      }

      const mapped = rawObjects.map((obj, idx) => mapSpreadsheetRowToSkillImport(obj, idx + 2));
      setParsedRows(mapped);
      setFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر قراءة ملف إكسل. تأكد من سلامة الصيغة.');
    }
  };

  const handleDryRunPreview = async () => {
    if (parsedRows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.bulkImportSkills({
        rows: parsedRows,
        dryRun: true,
        duplicateStrategy,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر فحص ملف المهارات.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommitImport = async () => {
    if (parsedRows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.bulkImportSkills({
        rows: parsedRows,
        dryRun: false,
        duplicateStrategy,
      });
      setPreview(res);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ الاستيراد.');
    } finally {
      setBusy(false);
    }
  };

  const actionableCount = preview
    ? preview.summary.readyToCreate + preview.summary.readyToUpdate
    : 0;
  const isCompleted = Boolean(preview && !preview.dryRun);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skills-excel-import-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[#F7F9FA] border border-slate-200 text-[#0F5C5C]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="skills-excel-import-title"
                className="font-display text-lg font-bold text-slate-900"
              >
                استيراد مهارات عربية من ملف إكسل (Excel / CSV)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {canDirectPublish
                  ? 'يتم التحقق من الرموز ونطاق الصفوف وخلو شجرة المتطلبات من الحلقات قبل الحفظ.'
                  : 'تُضاف المهارات المستوردة من المشرف الأكاديمي بحالة «قيد المراجعة التربوية».'}
              </p>
            </div>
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Template & Upload */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                ١. تحميل القالب العربي القياسي
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                يحتوي القالب على الأعمدة المعتمدة (رمز المجال، رمز المهارة، الاسم، الوصف، الصفوف،
                المستوى المعرفي، والمتطلبات السابقة مفصولة بـ <code className="font-mono">|</code>).
              </p>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل قالب إكسل (.xlsx)</span>
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                ٢. رفع ملف المهارات وخيار التكرار
              </div>
              <label className="flex items-center justify-center gap-2 px-4 py-3 text-xs font-medium text-slate-700 bg-white border border-dashed border-slate-300 hover:border-[#0F5C5C] rounded-lg cursor-pointer">
                <Upload className="w-4 h-4 text-[#0F5C5C]" />
                <span>
                  {fileName
                    ? `${fileName} (${parsedRows.length} صف)`
                    : 'اختر ملف .xlsx أو .csv (حتى ٢٠٠ مهارة)'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
              </label>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">عند وجود رمز مهارة مكرر:</span>
                <select
                  aria-label="سياسة التعامل مع الرموز المكررة"
                  value={duplicateStrategy}
                  onChange={(e) => {
                    setDuplicateStrategy(e.target.value as 'skip' | 'update');
                    setPreview(null);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="skip">تخطي المهارة الموجودة</option>
                  <option value="update">تحديث بيانات المهارة</option>
                </select>
              </div>
            </div>
          </div>

          {/* Dry Run Preview / Result Summary */}
          {preview && (
            <div className="space-y-4">
              {isCompleted && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="tabular-nums">
                    اكتمل الاستيراد بنجاح: تمت إضافة <strong>{preview.summary.createdCount}</strong>{' '}
                    مهارة، وتحديث <strong>{preview.summary.updatedCount}</strong> مهارة، وربط{' '}
                    <strong>{preview.summary.prerequisitesLinkedCount}</strong> متطلب سابق في الشجرة.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500">جاهزة للإضافة</div>
                  <div className="font-display text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                    {preview.summary.readyToCreate}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500">جاهزة للتحديث</div>
                  <div className="font-display text-xl font-bold text-[#0369A1] tabular-nums mt-0.5">
                    {preview.summary.readyToUpdate}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500">متخطّاة (مكررة)</div>
                  <div className="font-display text-xl font-bold text-slate-600 tabular-nums mt-0.5">
                    {preview.summary.duplicatesSkipped}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500">أخطاء / حلقات دائرية</div>
                  <div className="font-display text-xl font-bold text-amber-700 tabular-nums mt-0.5">
                    {preview.summary.invalidRows}
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-medium">الصف</th>
                        <th className="px-3 py-2 font-medium">الرمز</th>
                        <th className="px-3 py-2 font-medium">اسم المهارة</th>
                        <th className="px-3 py-2 font-medium">الحالة</th>
                        <th className="px-3 py-2 font-medium">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.rows.map((row) => {
                        const statusText =
                          row.status === 'ready_create'
                            ? 'جديدة'
                            : row.status === 'ready_update'
                              ? 'تحديث'
                              : row.status === 'duplicate_skip'
                                ? 'تخطي'
                                : 'غير صالحة';
                        const statusClass =
                          row.status === 'ready_create'
                            ? 'text-emerald-700'
                            : row.status === 'ready_update'
                              ? 'text-[#0369A1]'
                              : row.status === 'duplicate_skip'
                                ? 'text-slate-500'
                                : 'text-amber-700';

                        return (
                          <tr key={`${row.rowNumber}-${row.skillCode}`}>
                            <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">
                              {row.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-[#0F5C5C]">
                              {row.skillCode || '—'}
                            </td>
                            <td className="px-3 py-2 text-slate-800">{row.title || '—'}</td>
                            <td className={`px-3 py-2 font-semibold whitespace-nowrap ${statusClass}`}>
                              {statusText}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {row.errors.length > 0
                                ? row.errors.join(' · ')
                                : row.warnings.length > 0
                                  ? row.warnings.join(' · ')
                                  : 'جاهزة للتنفيذ'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            {isCompleted ? 'إغلاق' : 'إلغاء'}
          </button>

          <div className="flex items-center gap-2">
            {!isCompleted && (
              <button
                type="button"
                disabled={busy || parsedRows.length === 0}
                onClick={() => void handleDryRunPreview()}
                className="px-4 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 disabled:opacity-45 rounded-lg cursor-pointer"
              >
                {busy ? 'جاري الفحص...' : 'فحص ومعاينة الملف'}
              </button>
            )}

            {preview && preview.dryRun && actionableCount > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCommitImport()}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-45 rounded-lg cursor-pointer"
              >
                {busy
                  ? 'جاري الاستيراد...'
                  : `تأكيد استيراد (${actionableCount}) مهارة صالحة`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
