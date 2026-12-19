import type { OrgRole } from './rbac.ts';
import { sanitizeCsvCell } from './reportsAnalytics.ts';

export const BULK_IMPORT_MAX_ROWS = 500;
export const BULK_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type DuplicateStrategy = 'skip' | 'update';

export interface RawBulkMemberRow {
  rowNumber: number;
  fullName?: string | number | null;
  email?: string | number | null;
  role?: string | number | null;
  gradeLevel?: string | number | null;
  specialization?: string | number | null;
  classroomName?: string | number | null;
  guardianEmail?: string | number | null;
  guardianName?: string | number | null;
}

export interface NormalizedBulkMemberRow {
  rowNumber: number;
  fullName: string;
  email: string;
  role: OrgRole;
  gradeLevel: number | null;
  specialization: string | null;
  classroomName: string | null;
  guardianEmail: string | null;
  guardianName: string | null;
}

export interface BulkValidatedRow {
  rowNumber: number;
  rawEmail: string;
  rawFullName: string;
  rawRole: string;
  normalized: NormalizedBulkMemberRow | null;
  errors: string[];
}

export type BulkPreviewRowStatus =
  | 'ready_create'
  | 'ready_update'
  | 'duplicate_skip'
  | 'quota_blocked'
  | 'invalid';

export interface BulkImportPreviewRowDto {
  rowNumber: number;
  fullName: string;
  email: string;
  role: OrgRole | null;
  gradeLevel: number | null;
  classroomName: string | null;
  guardianEmail: string | null;
  status: BulkPreviewRowStatus;
  messages: string[];
  willCreateClassroom: boolean;
  willCreateGuardian: boolean;
}

export interface BulkImportPreviewSummaryDto {
  totalRows: number;
  readyToCreate: number;
  readyToUpdate: number;
  duplicatesSkipped: number;
  invalidRows: number;
  quotaBlockedRows: number;
  newStudentsNeeded: number;
  newTeachersNeeded: number;
  newClassroomsToCreate: string[];
  newGuardiansToCreate: number;
  seatQuota: {
    subscriptionStatus: string;
    studentsUsed: number;
    studentsLimit: number;
    studentsRemaining: number;
    teachersUsed: number;
    teachersLimit: number;
    teachersRemaining: number;
  };
}

export interface BulkImportResultRowDto {
  rowNumber: number;
  fullName: string;
  email: string;
  role: OrgRole | null;
  outcome: 'created' | 'updated' | 'skipped' | 'failed';
  message: string;
  classroomLinked: string | null;
  guardianLinked: string | null;
}

export interface BulkImportResponseDto {
  dryRun: boolean;
  summary: BulkImportPreviewSummaryDto;
  previewRows: BulkImportPreviewRowDto[];
  commitSummary?: {
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    failedCount: number;
    classroomsCreatedCount: number;
    guardiansCreatedCount: number;
    enrollmentsLinkedCount: number;
  };
  results?: BulkImportResultRowDto[];
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const HEADER_ALIAS_MAP: Record<string, keyof Omit<RawBulkMemberRow, 'rowNumber'>> = {
  // fullName
  'الاسم الكامل': 'fullName',
  'الاسم': 'fullName',
  'اسم العضو': 'fullName',
  'اسم المستخدم': 'fullName',
  'اسم الطالب': 'fullName',
  'اسم المعلم': 'fullName',
  'fullname': 'fullName',
  'full_name': 'fullName',
  'full name': 'fullName',
  'name': 'fullName',

  // email
  'البريد الإلكتروني': 'email',
  'البريد الالكتروني': 'email',
  'البريد': 'email',
  'الايميل': 'email',
  'الإيميل': 'email',
  'بريد جوجل': 'email',
  'email': 'email',
  'e-mail': 'email',
  'google_email': 'email',

  // role
  'الدور': 'role',
  'الدور الوظيفي': 'role',
  'الصفة': 'role',
  'الوظيفة': 'role',
  'role': 'role',
  'type': 'role',

  // gradeLevel
  'الصف الدراسي': 'gradeLevel',
  'الصف': 'gradeLevel',
  'المرحلة': 'gradeLevel',
  'grade': 'gradeLevel',
  'grade_level': 'gradeLevel',
  'gradelevel': 'gradeLevel',
  'grade level': 'gradeLevel',

  // specialization
  'التخصص': 'specialization',
  'المادة': 'specialization',
  'specialization': 'specialization',
  'subject': 'specialization',

  // classroomName
  'الفصل الدراسي': 'classroomName',
  'الفصل': 'classroomName',
  'الشعبة': 'classroomName',
  'اسم الفصل': 'classroomName',
  'classroom': 'classroomName',
  'classroom_name': 'classroomName',
  'class': 'classroomName',
  'section': 'classroomName',

  // guardianEmail
  'بريد ولي الأمر': 'guardianEmail',
  'بريد ولي الامر': 'guardianEmail',
  'إيميل ولي الأمر': 'guardianEmail',
  'ايميل ولي الامر': 'guardianEmail',
  'guardian_email': 'guardianEmail',
  'guardian email': 'guardianEmail',
  'parent_email': 'guardianEmail',
  'parent email': 'guardianEmail',

  // guardianName
  'اسم ولي الأمر': 'guardianName',
  'اسم ولي الامر': 'guardianName',
  'ولي الأمر': 'guardianName',
  'ولي الامر': 'guardianName',
  'guardian_name': 'guardianName',
  'guardian name': 'guardianName',
  'parent_name': 'guardianName',
  'parent name': 'guardianName',
};

function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .replace(/[*()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function mapSpreadsheetHeaderToField(
  header: string
): keyof Omit<RawBulkMemberRow, 'rowNumber'> | null {
  const norm = normalizeHeaderKey(header);
  if (!norm) return null;
  if (norm in HEADER_ALIAS_MAP) {
    return HEADER_ALIAS_MAP[norm];
  }
  // Handle headers with extra parenthetical notes like "البريد الإلكتروني (حساب Google)"
  for (const [alias, field] of Object.entries(HEADER_ALIAS_MAP)) {
    if (norm.startsWith(alias)) {
      return field;
    }
  }
  return null;
}

export function toAsciiDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function parseBulkMemberRole(raw: unknown): OrgRole | null {
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw)
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');

  if (!normalized) return null;

  if (
    normalized === 'student' ||
    normalized === 'طالب' ||
    normalized === 'طالبه' ||
    normalized === 'تلميذ' ||
    normalized === 'تلميذه'
  ) {
    return 'student';
  }

  if (
    normalized === 'teacher' ||
    normalized === 'معلم' ||
    normalized === 'معلمه' ||
    normalized === 'استاذ' ||
    normalized === 'استاذه' ||
    normalized === 'مدرس' ||
    normalized === 'مدرسه'
  ) {
    return 'teacher';
  }

  if (
    normalized === 'parent' ||
    normalized === 'guardian' ||
    normalized === 'ولي امر' ||
    normalized === 'وليه امر' ||
    normalized === 'ولي الامر' ||
    normalized === 'الاب' ||
    normalized === 'الام'
  ) {
    return 'parent';
  }

  if (
    normalized === 'academic_supervisor' ||
    normalized === 'supervisor' ||
    normalized === 'مشرف' ||
    normalized === 'مشرفه' ||
    normalized === 'مشرف اكاديمي' ||
    normalized === 'مشرفه اكاديميه'
  ) {
    return 'academic_supervisor';
  }

  if (
    normalized === 'organization_admin' ||
    normalized === 'admin' ||
    normalized === 'مدير' ||
    normalized === 'مديره' ||
    normalized === 'مدير مدرسه' ||
    normalized === 'مديره مدرسه' ||
    normalized === 'مدير مؤسسه' ||
    normalized === 'مدير المدرسه'
  ) {
    return 'organization_admin';
  }

  return null;
}

const ARABIC_GRADE_WORDS: Array<[string, number]> = [
  ['الثاني عشر', 12],
  ['الحادي عشر', 11],
  ['العاشر', 10],
  ['التاسع', 9],
  ['الثامن', 8],
  ['السابع', 7],
  ['السادس', 6],
  ['الخامس', 5],
  ['الرابع', 4],
  ['الثالث', 3],
  ['الثاني', 2],
  ['الاول', 1],
];

export function parseGradeLevel(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return raw >= 1 && raw <= 12 ? raw : null;
  }
  const str = toAsciiDigits(String(raw)).trim();
  if (!str) return null;

  const digitMatch = str.match(/\b(1[0-2]|[1-9])\b/);
  if (digitMatch) {
    const n = Number(digitMatch[1]);
    return n >= 1 && n <= 12 ? n : null;
  }

  const normalizedAr = str.replace(/[أإآ]/g, 'ا');
  for (const [word, grade] of ARABIC_GRADE_WORDS) {
    if (normalizedAr.includes(word)) {
      return grade;
    }
  }

  return null;
}

function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

export function normalizeAndValidateBulkRows(rawRows: RawBulkMemberRow[]): BulkValidatedRow[] {
  const seenEmails = new Map<string, number>();

  return rawRows.map((row) => {
    const errors: string[] = [];
    const fullName = cleanText(row.fullName);
    const email = cleanText(row.email).toLowerCase();
    const rawRole = cleanText(row.role);
    const parsedRole = parseBulkMemberRole(rawRole);
    const rawGrade = cleanText(row.gradeLevel);
    const parsedGrade = parseGradeLevel(row.gradeLevel);
    const specialization = cleanText(row.specialization) || null;
    const classroomName = cleanText(row.classroomName) || null;
    const guardianEmail = cleanText(row.guardianEmail).toLowerCase() || null;
    const guardianName = cleanText(row.guardianName) || null;

    if (fullName.length < 2) {
      errors.push('الاسم الكامل مطلوب (حرفان على الأقل).');
    } else if (fullName.length > 120) {
      errors.push('الاسم الكامل طويل جدًا (الحد الأقصى ١٢٠ حرفًا).');
    }

    if (!email) {
      errors.push('البريد الإلكتروني مطلوب.');
    } else if (!EMAIL_REGEX.test(email) || email.length > 160) {
      errors.push('صيغة البريد الإلكتروني غير صحيحة.');
    } else if (seenEmails.has(email)) {
      errors.push(`بريد إلكتروني مكرر داخل الملف (سبق وروده في الصف ${seenEmails.get(email)}).`);
    } else {
      seenEmails.set(email, row.rowNumber);
    }

    if (!parsedRole) {
      errors.push(
        rawRole
          ? `الدور "${rawRole}" غير معروف (المسموح: طالب، معلم، ولي أمر، مشرف أكاديمي، مدير مدرسة).`
          : 'الدور الوظيفي مطلوب.'
      );
    }

    let finalGrade: number | null = null;
    if (parsedRole === 'student') {
      if (rawGrade && parsedGrade === null) {
        errors.push(`الصف الدراسي "${rawGrade}" غير صالح (يجب أن يكون من ١ إلى ١٢).`);
      } else {
        finalGrade = parsedGrade ?? 4;
      }
    } else if (parsedRole === 'teacher' && parsedGrade !== null) {
      // Optional grade hint if teacher classroom needs auto-creation
      finalGrade = parsedGrade;
    }

    if (classroomName && classroomName.length > 80) {
      errors.push('اسم الفصل طويل جدًا (الحد الأقصى ٨٠ حرفًا).');
    }

    if (guardianEmail) {
      if (!EMAIL_REGEX.test(guardianEmail) || guardianEmail.length > 160) {
        errors.push('صيغة بريد ولي الأمر غير صحيحة.');
      } else if (guardianEmail === email) {
        errors.push('لا يمكن أن يتطابق بريد ولي الأمر مع بريد الطالب نفسه.');
      }
    }

    const normalized: NormalizedBulkMemberRow | null =
      errors.length === 0 && parsedRole
        ? {
            rowNumber: row.rowNumber,
            fullName,
            email,
            role: parsedRole,
            gradeLevel: finalGrade,
            specialization:
              parsedRole === 'teacher' ? specialization ?? 'اللغة العربية' : null,
            classroomName:
              parsedRole === 'student' || parsedRole === 'teacher' ? classroomName : null,
            guardianEmail: parsedRole === 'student' ? guardianEmail : null,
            guardianName: parsedRole === 'student' && guardianEmail ? guardianName : null,
          }
        : null;

    return {
      rowNumber: row.rowNumber,
      rawEmail: email,
      rawFullName: fullName,
      rawRole,
      normalized,
      errors,
    };
  });
}

export function formatBulkImportIssuesCsv(
  rows: Array<{
    rowNumber: number;
    fullName: string;
    email: string;
    role: string;
    status: string;
    reason: string;
  }>
): string {
  const headers = ['رقم الصف', 'الاسم', 'البريد الإلكتروني', 'الدور', 'الحالة', 'السبب / التفاصيل'];
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) =>
      [r.rowNumber, r.fullName, r.email, r.role, r.status, r.reason]
        .map(sanitizeCsvCell)
        .join(',')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export const BULK_TEMPLATE_SAMPLE_ROWS = [
  {
    'الاسم الكامل': 'يوسف خالد العتيبي',
    'البريد الإلكتروني': 'yousef.student@school.edu',
    'الدور': 'طالب',
    'الصف الدراسي': 4,
    'الفصل الدراسي': 'الرابع أ',
    'بريد ولي الأمر': 'khaled.parent@school.edu',
    'اسم ولي الأمر': 'خالد العتيبي',
    'التخصص': '',
  },
  {
    'الاسم الكامل': 'نورة سعد القحطاني',
    'البريد الإلكتروني': 'noura.student@school.edu',
    'الدور': 'طالب',
    'الصف الدراسي': 4,
    'الفصل الدراسي': 'الرابع أ',
    'بريد ولي الأمر': 'saad.parent@school.edu',
    'اسم ولي الأمر': 'سعد القحطاني',
    'التخصص': '',
  },
  {
    'الاسم الكامل': 'أ. سارة محمد الأحمد',
    'البريد الإلكتروني': 'sara.teacher@school.edu',
    'الدور': 'معلم',
    'الصف الدراسي': 4,
    'الفصل الدراسي': 'الرابع أ',
    'بريد ولي الأمر': '',
    'اسم ولي الأمر': '',
    'التخصص': 'اللغة العربية',
  },
  {
    'الاسم الكامل': 'د. فهد عبدالله الشمري',
    'البريد الإلكتروني': 'fahad.supervisor@school.edu',
    'الدور': 'مشرف أكاديمي',
    'الصف الدراسي': '',
    'الفصل الدراسي': '',
    'بريد ولي الأمر': '',
    'اسم ولي الأمر': '',
    'التخصص': '',
  },
];
