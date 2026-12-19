import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  downloadMembersExcelTemplate,
  parseMembersSpreadsheetFile,
  type ParsedSpreadsheetResult,
} from '../../lib/excelMembers.ts';
import {
  BULK_IMPORT_MAX_ROWS,
  formatBulkImportIssuesCsv,
  type BulkImportResponseDto,
  type BulkPreviewRowStatus,
  type DuplicateStrategy,
} from '../../shared/bulkImport.ts';
import { ROLE_METADATA } from '../../shared/rbac.ts';

interface BulkMembersImportModalProps {
  organizationId: number;
  organizationName: string;
  onClose: () => void;
  onImported: () => void;
}

type PreviewFilter = 'all' | 'ready' | 'duplicate' | 'issues';

const STATUS_LABELS: Record<BulkPreviewRowStatus, { label: string; className: string }> = {
  ready_create: { label: 'جاهز للإضافة', className: 'text-[#15803D] font-semibold' },
  ready_update: { label: 'جاهز للتحديث', className: 'text-[#0369A1] font-semibold' },
  duplicate_skip: { label: 'مكرر (تخطّي)', className: 'text-slate-500 font-medium' },
  quota_blocked: { label: 'يتجاوز حد المقاعد', className: 'text-[#B45309] font-semibold' },
  invalid: { label: 'يحتاج تصحيح', className: 'text-[#B45309] font-semibold' },
};

export function BulkMembersImportModal({
  organizationId,
  organizationName,
  onClose,
  onImported,
}: BulkMembersImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Parsed spreadsheet state
  const [parsedFile, setParsedFile] = useState<ParsedSpreadsheetResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Import configuration options
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
  const [autoCreateClassrooms, setAutoCreateClassrooms] = useState(true);
  const [academicYear, setAcademicYear] = useState('1447-1448');

  // Server dry-run & commit state
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<BulkImportResponseDto | null>(null);
  const [commitData, setCommitData] = useState<BulkImportResponseDto | null>(null);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');

  const runDryRunPreview = useCallback(
    async (
      fileData: ParsedSpreadsheetResult,
      strategy: DuplicateStrategy,
      autoCls: boolean,
      year: string
    ) => {
      setPreviewing(true);
      setServerError(null);
      try {
        const res = await apiClient.bulkImportMembers(organizationId, {
          rows: fileData.rows,
          dryRun: true,
          duplicateStrategy: strategy,
          autoCreateClassrooms: autoCls,
          academicYear: year,
        });
        setPreviewData(res);
      } catch (err) {
        setServerError(
          err instanceof Error ? err.message : 'تعذّر فحص الملف على الخادم.'
        );
      } finally {
        setPreviewing(false);
      }
    },
    [organizationId]
  );

  // Re-run dry-run preview whenever options change on an uploaded file
  useEffect(() => {
    if (parsedFile && !commitData) {
      void runDryRunPreview(parsedFile, duplicateStrategy, autoCreateClassrooms, academicYear);
    }
  }, [parsedFile, duplicateStrategy, autoCreateClassrooms, academicYear, commitData, runDryRunPreview]);

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    setServerError(null);
    setCommitData(null);
    setPreviewData(null);
    try {
      const parsed = await parseMembersSpreadsheetFile(file);
      setParsedFile(parsed);
    } catch (err) {
      setParsedFile(null);
      setParseError(err instanceof Error ? err.message : 'تعذّر قراءة ملف Excel.');
    }
  };

  const handleCommitImport = async () => {
    if (!parsedFile || !previewData) return;
    setCommitting(true);
    setServerError(null);
    try {
      const res = await apiClient.bulkImportMembers(organizationId, {
        rows: parsedFile.rows,
        dryRun: false,
        duplicateStrategy,
        autoCreateClassrooms,
        academicYear,
      });
      setCommitData(res);
      onImported();
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'تعذّر تنفيذ الاستيراد الجماعي.'
      );
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadIssuesCsv = () => {
    const issueRows: Array<{
      rowNumber: number;
      fullName: string;
      email: string;
      role: string;
      status: string;
      reason: string;
    }> = [];

    if (commitData?.results) {
      for (const r of commitData.results) {
        if (r.outcome === 'failed' || r.outcome === 'skipped') {
          issueRows.push({
            rowNumber: r.rowNumber,
            fullName: r.fullName,
            email: r.email,
            role: r.role ? ROLE_METADATA[r.role].labelAr : '—',
            status: r.outcome === 'failed' ? 'لم يُستورد' : 'تم التخطّي',
            reason: r.message,
          });
        }
      }
    } else if (previewData) {
      for (const r of previewData.previewRows) {
        if (r.status === 'invalid' || r.status === 'quota_blocked' || r.status === 'duplicate_skip') {
          issueRows.push({
            rowNumber: r.rowNumber,
            fullName: r.fullName,
            email: r.email,
            role: r.role ? ROLE_METADATA[r.role].labelAr : '—',
            status: STATUS_LABELS[r.status].label,
            reason: r.messages.join(' · '),
          });
        }
      }
    }

    if (issueRows.length === 0) return;

    const csv = formatBulkImportIssuesCsv(issueRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'تقرير-ملاحظات-الاستيراد.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredPreviewRows = useMemo(() => {
    if (!previewData) return [];
    return previewData.previewRows.filter((row) => {
      if (previewFilter === 'ready') {
        return row.status === 'ready_create' || row.status === 'ready_update';
      }
      if (previewFilter === 'duplicate') {
        return row.status === 'duplicate_skip';
      }
      if (previewFilter === 'issues') {
        return row.status === 'invalid' || row.status === 'quota_blocked';
      }
      return true;
    });
  }, [previewData, previewFilter]);

  const readyTotal =
    (previewData?.summary.readyToCreate ?? 0) + (previewData?.summary.readyToUpdate ?? 0);
  const issuesTotal =
    (previewData?.summary.invalidRows ?? 0) + (previewData?.summary.quotaBlockedRows ?? 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-[#0F5C5C] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                الاستيراد الجماعي لأعضاء المدرسة (Excel / CSV)
              </h2>
              <p className="text-xs text-slate-500">
                {organizationName} · معاينة وفحص المقاعد والربط التلقائي للفصول وأولياء الأمور قبل الحفظ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* STEP 3: Final Commit Report */}
          {commitData?.commitSummary ? (
            <div className="space-y-5">
              <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-base font-bold text-emerald-950">
                    اكتمل تنفيذ الاستيراد الجماعي بنجاح
                  </h3>
                  <p className="text-xs text-emerald-900 mt-1 leading-relaxed">
                    تم حفظ التغييرات وتوثيق العملية في سجل الأحداث. سيتم تفعيل حساب كل عضو تلقائيًا
                    بمجرد تسجيل دخوله الأول بحساب Google الخاص به.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500 mb-1">تمت إضافتهم</div>
                  <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
                    {commitData.commitSummary.createdCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500 mb-1">تم تحديثهم</div>
                  <div className="font-display text-2xl font-bold text-[#0369A1] tabular-nums">
                    {commitData.commitSummary.updatedCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500 mb-1">تم تخطّيهم (مكرر)</div>
                  <div className="font-display text-2xl font-bold text-slate-700 tabular-nums">
                    {commitData.commitSummary.skippedCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-slate-500 mb-1">لم يُستورد (ملاحظات)</div>
                  <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
                    {commitData.commitSummary.failedCount}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center gap-4 tabular-nums">
                <span>
                  فصول جديدة أُنشئت تلقائيًا:{' '}
                  <strong className="text-slate-900">
                    {commitData.commitSummary.classroomsCreatedCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  طلاب تم تسكينهم في فصولهم:{' '}
                  <strong className="text-slate-900">
                    {commitData.commitSummary.enrollmentsLinkedCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  حسابات أولياء أمور أُنشئت تلقائيًا:{' '}
                  <strong className="text-slate-900">
                    {commitData.commitSummary.guardiansCreatedCount}
                  </strong>
                </span>
              </div>

              {commitData.results && commitData.results.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">الصف</th>
                          <th className="px-4 py-2.5 font-medium">الاسم</th>
                          <th className="px-4 py-2.5 font-medium">البريد الإلكتروني</th>
                          <th className="px-4 py-2.5 font-medium">النتيجة</th>
                          <th className="px-4 py-2.5 font-medium">التفاصيل والربط</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {commitData.results.map((r) => (
                          <tr key={`${r.rowNumber}-${r.email}`}>
                            <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">
                              {r.rowNumber}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{r.fullName}</td>
                            <td className="px-4 py-2.5 font-mono text-slate-600">{r.email}</td>
                            <td className="px-4 py-2.5">
                              <span
                                className={
                                  r.outcome === 'created'
                                    ? 'text-[#15803D] font-semibold'
                                    : r.outcome === 'updated'
                                    ? 'text-[#0369A1] font-semibold'
                                    : r.outcome === 'skipped'
                                    ? 'text-slate-500 font-medium'
                                    : 'text-[#B45309] font-semibold'
                                }
                              >
                                {r.outcome === 'created'
                                  ? 'تمت الإضافة'
                                  : r.outcome === 'updated'
                                  ? 'تم التحديث'
                                  : r.outcome === 'skipped'
                                  ? 'تم التخطّي'
                                  : 'لم يُستورد'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-slate-600">
                              {r.message}
                              {r.classroomLinked ? ` · الفصل: ${r.classroomLinked}` : ''}
                              {r.guardianLinked ? ` · ولي الأمر: ${r.guardianLinked}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* STEP 1: Template Download & File Upload */}
              <div className="grid lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 bg-[#F7F9FA] border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-900">
                    ١. حمّل قالب Excel القياسي
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    يحتوي القالب على الأعمدة العربية المطلوبة وأمثلة جاهزة للطلاب والمعلمين والمشرفين،
                    بما في ذلك عمودا <strong>الفصل الدراسي</strong> و<strong>بريد ولي الأمر</strong>{' '}
                    للربط التلقائي.
                  </p>
                  <button
                    type="button"
                    onClick={downloadMembersExcelTemplate}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>تحميل نموذج Excel جاهز (.xlsx)</span>
                  </button>
                </div>

                <div className="lg:col-span-7 bg-white border border-dashed border-slate-300 rounded-xl p-5 flex flex-col justify-center items-center text-center space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      void handleFilePicked(file);
                      e.target.value = '';
                    }}
                  />
                  <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#0F5C5C] flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {parsedFile
                        ? `الملف المحدد: ${parsedFile.fileName} (${parsedFile.rows.length} صف)`
                        : '٢. ارفع ملف أعضاء المدرسة (.xlsx / .xls / .csv)'}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      الحد الأقصى {BULK_IMPORT_MAX_ROWS} صفًا للدفعة الواحدة · بحد أقصى ٥ ميجابايت
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{parsedFile ? 'اختيار ملف آخر' : 'اختيار ملف Excel أو CSV'}</span>
                  </button>
                </div>
              </div>

              {/* Smart Import Options */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 grid sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label
                    htmlFor="dup-strategy"
                    className="block font-medium text-slate-700 mb-1.5"
                  >
                    عند وجود بريد مسجل مسبقًا
                  </label>
                  <select
                    id="dup-strategy"
                    value={duplicateStrategy}
                    onChange={(e) => setDuplicateStrategy(e.target.value as DuplicateStrategy)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800"
                  >
                    <option value="skip">تخطّي العضو المكرر (موصى به)</option>
                    <option value="update">تحديث دوره وفصله وولي أمره</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="import-academic-year"
                    className="block font-medium text-slate-700 mb-1.5"
                  >
                    العام الدراسي للفصول الجديدة
                  </label>
                  <input
                    id="import-academic-year"
                    type="text"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800"
                  />
                </div>

                <div className="flex items-end">
                  <label className="flex items-start gap-2.5 cursor-pointer pb-1.5">
                    <input
                      type="checkbox"
                      checked={autoCreateClassrooms}
                      onChange={(e) => setAutoCreateClassrooms(e.target.checked)}
                      className="mt-0.5 accent-[#0F5C5C]"
                    />
                    <span className="text-slate-700 leading-relaxed">
                      إنشاء الفصول غير الموجودة تلقائيًا وتسكين الطلاب بها
                    </span>
                  </label>
                </div>
              </div>

              {parseError && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {serverError && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <span>{serverError}</span>
                </div>
              )}

              {/* STEP 2: Live Dry-Run Preview */}
              {previewing && (
                <div className="p-8 text-center text-xs text-slate-600 bg-[#F7F9FA] border border-slate-200 rounded-xl flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#0F5C5C]" />
                  <span>جاري فحص الصفوف والتحقق من التكرار وحدود مقاعد الباقة...</span>
                </div>
              )}

              {previewData && !previewing && (
                <div className="space-y-4">
                  {/* Summary Metrics */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                      <div className="text-slate-500 mb-1">جاهز للاستيراد</div>
                      <div className="font-display text-xl font-bold text-[#15803D] tabular-nums">
                        {readyTotal}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        إضافة: {previewData.summary.readyToCreate} · تحديث:{' '}
                        {previewData.summary.readyToUpdate}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                      <div className="text-slate-500 mb-1">الربط التلقائي</div>
                      <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums">
                        {previewData.summary.newClassroomsToCreate.length} فصل ·{' '}
                        {previewData.summary.newGuardiansToCreate} ولي أمر
                      </div>
                      <div className="text-[11px] text-slate-500">سيتم إنشاؤها وربطها تلقائيًا</div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                      <div className="text-slate-500 mb-1">مقاعد الباقة بعد الاستيراد</div>
                      <div className="font-semibold text-slate-900 tabular-nums mt-1">
                        الطلاب:{' '}
                        {previewData.summary.seatQuota.studentsUsed +
                          previewData.summary.newStudentsNeeded}{' '}
                        / {previewData.summary.seatQuota.studentsLimit}
                      </div>
                      <div className="text-[11px] text-slate-600 tabular-nums mt-0.5">
                        المعلمون:{' '}
                        {previewData.summary.seatQuota.teachersUsed +
                          previewData.summary.newTeachersNeeded}{' '}
                        / {previewData.summary.seatQuota.teachersLimit}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                      <div className="text-slate-500 mb-1">مكرر / يحتاج تصحيح</div>
                      <div className="font-display text-xl font-bold text-[#B45309] tabular-nums">
                        {issuesTotal}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        تخطّي مكرر: {previewData.summary.duplicatesSkipped} · مقاعد محجوبة:{' '}
                        {previewData.summary.quotaBlockedRows}
                      </div>
                    </div>
                  </div>

                  {/* Preview Table Filter */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ['all', `الكل (${previewData.summary.totalRows})`],
                          ['ready', `جاهز (${readyTotal})`],
                          ['duplicate', `مكرر (${previewData.summary.duplicatesSkipped})`],
                          ['issues', `أخطاء ومقاعد (${issuesTotal})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setPreviewFilter(key)}
                          className={`px-3 py-1.5 rounded-lg border cursor-pointer ${
                            previewFilter === key
                              ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {(issuesTotal > 0 || previewData.summary.duplicatesSkipped > 0) && (
                      <button
                        type="button"
                        onClick={handleDownloadIssuesCsv}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تحميل تقرير الملاحظات (CSV)</span>
                      </button>
                    )}
                  </div>

                  {/* Preview Rows Table */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-72">
                      <table className="w-full text-xs text-right">
                        <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200 sticky top-0">
                          <tr>
                            <th className="px-3.5 py-2.5 font-medium">صف</th>
                            <th className="px-3.5 py-2.5 font-medium">الاسم</th>
                            <th className="px-3.5 py-2.5 font-medium">البريد الإلكتروني</th>
                            <th className="px-3.5 py-2.5 font-medium">الدور والصف</th>
                            <th className="px-3.5 py-2.5 font-medium">الفصل / ولي الأمر</th>
                            <th className="px-3.5 py-2.5 font-medium">الحالة والملاحظات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredPreviewRows.map((row) => {
                            const st = STATUS_LABELS[row.status];
                            return (
                              <tr key={`${row.rowNumber}-${row.email}`}>
                                <td className="px-3.5 py-2.5 font-mono text-slate-500 tabular-nums">
                                  {row.rowNumber}
                                </td>
                                <td className="px-3.5 py-2.5 font-medium text-slate-900">
                                  {row.fullName}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-slate-600">
                                  {row.email}
                                </td>
                                <td className="px-3.5 py-2.5 text-slate-700">
                                  {row.role ? ROLE_METADATA[row.role].shortAr : '—'}
                                  {row.gradeLevel ? ` · الصف ${row.gradeLevel}` : ''}
                                </td>
                                <td className="px-3.5 py-2.5 text-slate-600">
                                  {row.classroomName || '—'}
                                  {row.guardianEmail ? ` · ${row.guardianEmail}` : ''}
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <div className={st.className}>{st.label}</div>
                                  {row.messages.length > 0 && (
                                    <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                                      {row.messages.join(' · ')}
                                    </div>
                                  )}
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
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-[#F7F9FA] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {commitData?.commitSummary ? (
            <>
              {(commitData.commitSummary.failedCount > 0 ||
                commitData.commitSummary.skippedCount > 0) ? (
                <button
                  type="button"
                  onClick={handleDownloadIssuesCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل تقرير الصفوف المتخطّاة/الفاشلة (CSV)</span>
                </button>
              ) : (
                <span className="text-xs text-[#15803D] font-medium">
                  تمت معالجة جميع الصفوف بنجاح تام.
                </span>
              )}

              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                إغلاق والعودة لقائمة الأعضاء
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-slate-500">
                لن يتم حفظ أي بيانات في قاعدة البيانات حتى تضغط على زر اعتماد الاستيراد.
              </span>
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
                  disabled={committing || previewing || !previewData || readyTotal === 0}
                  onClick={() => void handleCommitImport()}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {committing
                      ? 'جاري تنفيذ الاستيراد وحفظ الأعضاء...'
                      : `اعتماد وتنفيذ الاستيراد (${readyTotal} عضو)`}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
