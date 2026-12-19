import * as XLSX from 'xlsx';
import {
  BULK_IMPORT_MAX_FILE_BYTES,
  BULK_IMPORT_MAX_ROWS,
  BULK_TEMPLATE_SAMPLE_ROWS,
  mapSpreadsheetHeaderToField,
  type RawBulkMemberRow,
} from '../shared/bulkImport.ts';

export interface ParsedSpreadsheetResult {
  fileName: string;
  sheetName: string;
  rows: RawBulkMemberRow[];
  recognizedColumns: string[];
  unrecognizedColumns: string[];
}

export async function parseMembersSpreadsheetFile(file: File): Promise<ParsedSpreadsheetResult> {
  if (file.size > BULK_IMPORT_MAX_FILE_BYTES) {
    throw new Error('حجم الملف يتجاوز الحد الأقصى المسموح به (٥ ميجابايت).');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    throw new Error('صيغة الملف غير مدعومة. يرجى رفع ملف Excel (.xlsx / .xls) أو CSV.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', codepage: 65001 });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('الملف لا يحتوي على أي ورقة عمل.');
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error('الملف لا يحتوي على صفوف بيانات أسفل صف العناوين.');
  }

  const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? '').trim());
  const columnFieldMap = new Map<number, keyof Omit<RawBulkMemberRow, 'rowNumber'>>();
  const recognizedColumns: string[] = [];
  const unrecognizedColumns: string[] = [];

  headerRow.forEach((headerText, idx) => {
    if (!headerText) return;
    const mapped = mapSpreadsheetHeaderToField(headerText);
    if (mapped) {
      columnFieldMap.set(idx, mapped);
      recognizedColumns.push(headerText);
    } else {
      unrecognizedColumns.push(headerText);
    }
  });

  const mappedValues = new Set(columnFieldMap.values());
  if (!mappedValues.has('email') || !mappedValues.has('fullName')) {
    throw new Error(
      'تعذّر التعرف على الأعمدة الأساسية (الاسم الكامل، البريد الإلكتروني). يُنصح بتحميل نموذج Excel الجاهز واستخدام نفس العناوين.'
    );
  }

  const rows: RawBulkMemberRow[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const rawCells = matrix[r] ?? [];
    const hasAnyValue = rawCells.some((c) => String(c ?? '').trim().length > 0);
    if (!hasAnyValue) continue;

    const entry: RawBulkMemberRow = { rowNumber: r + 1 };
    columnFieldMap.forEach((field, colIdx) => {
      const val = rawCells[colIdx];
      entry[field] = val === undefined || val === null ? '' : (val as string | number);
    });
    rows.push(entry);
  }

  if (rows.length === 0) {
    throw new Error('لا توجد صفوف بيانات صالحة للقراءة داخل الملف.');
  }

  if (rows.length > BULK_IMPORT_MAX_ROWS) {
    throw new Error(
      `يحتوي الملف على ${rows.length} صفًا، والحد الأقصى للدفعة الواحدة هو ${BULK_IMPORT_MAX_ROWS} صفًا. يرجى تقسيم الملف إلى دفعتين.`
    );
  }

  return {
    fileName: file.name,
    sheetName: firstSheetName,
    rows,
    recognizedColumns,
    unrecognizedColumns,
  };
}

export function downloadMembersExcelTemplate(): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Members template with Arabic headers & examples
  const wsMembers = XLSX.utils.json_to_sheet(BULK_TEMPLATE_SAMPLE_ROWS);
  wsMembers['!cols'] = [
    { wch: 26 }, // الاسم الكامل
    { wch: 30 }, // البريد الإلكتروني
    { wch: 18 }, // الدور
    { wch: 14 }, // الصف الدراسي
    { wch: 18 }, // الفصل الدراسي
    { wch: 30 }, // بريد ولي الأمر
    { wch: 24 }, // اسم ولي الأمر
    { wch: 20 }, // التخصص
  ];
  // Enable RTL worksheet view in Excel
  (wsMembers as unknown as Record<string, unknown>)['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsMembers, 'أعضاء المدرسة');

  // Sheet 2: Quick Arabic filling instructions
  const guideRows = [
    { العمود: 'الاسم الكامل', مطلوب: 'نعم', الوصف: 'الاسم الثلاثي أو الكامل للعضو.' },
    {
      العمود: 'البريد الإلكتروني',
      مطلوب: 'نعم',
      الوصف: 'حساب Google الذي سيسجل به العضو دخوله للمنصة.',
    },
    {
      العمود: 'الدور',
      مطلوب: 'نعم',
      الوصف: 'القيم المسموحة: طالب · معلم · ولي أمر · مشرف أكاديمي · مدير مدرسة',
    },
    {
      العمود: 'الصف الدراسي',
      مطلوب: 'للطلاب (١–١٢)',
      الوصف: 'رقم الصف من 1 إلى 12 (يُترك فارغًا لغير الطلاب).',
    },
    {
      العمود: 'الفصل الدراسي',
      مطلوب: 'اختياري',
      الوصف: 'مثال: الرابع أ — يتم تسكين الطالب فيه أو إسناد المعلم إليه تلقائيًا.',
    },
    {
      العمود: 'بريد ولي الأمر',
      مطلوب: 'اختياري (للطلاب)',
      الوصف: 'عند كتابته في صف الطالب يُنشأ حساب ولي الأمر ويُربط بابنه تلقائيًا.',
    },
    {
      العمود: 'اسم ولي الأمر',
      مطلوب: 'اختياري',
      الوصف: 'الاسم الظاهر لولي الأمر عند إنشائه تلقائيًا.',
    },
    {
      العمود: 'التخصص',
      مطلوب: 'اختياري (للمعلمين)',
      الوصف: 'الافتراضي: اللغة العربية.',
    },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 22 }, { wch: 18 }, { wch: 58 }];
  (wsGuide as unknown as Record<string, unknown>)['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'دليل التعبئة');

  XLSX.writeFile(wb, 'نموذج-استيراد-أعضاء-المدرسة.xlsx');
}
