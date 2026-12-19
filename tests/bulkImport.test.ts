import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBulkImportIssuesCsv,
  mapSpreadsheetHeaderToField,
  normalizeAndValidateBulkRows,
  parseBulkMemberRole,
  parseGradeLevel,
} from '../src/shared/bulkImport.ts';

test('Bulk Import: maps Arabic and English spreadsheet headers accurately', () => {
  assert.equal(mapSpreadsheetHeaderToField('الاسم الكامل'), 'fullName');
  assert.equal(mapSpreadsheetHeaderToField('البريد الإلكتروني (حساب Google)'), 'email');
  assert.equal(mapSpreadsheetHeaderToField('الدور الوظيفي'), 'role');
  assert.equal(mapSpreadsheetHeaderToField('الصف الدراسي'), 'gradeLevel');
  assert.equal(mapSpreadsheetHeaderToField('الفصل الدراسي'), 'classroomName');
  assert.equal(mapSpreadsheetHeaderToField('بريد ولي الأمر'), 'guardianEmail');
  assert.equal(mapSpreadsheetHeaderToField('guardian_name'), 'guardianName');
  assert.equal(mapSpreadsheetHeaderToField('عمود غير معروف'), null);
});

test('Bulk Import: parses Arabic masculine/feminine and English role labels', () => {
  assert.equal(parseBulkMemberRole('طالب'), 'student');
  assert.equal(parseBulkMemberRole('طالبة'), 'student');
  assert.equal(parseBulkMemberRole('معلمة'), 'teacher');
  assert.equal(parseBulkMemberRole('أستاذ'), 'teacher');
  assert.equal(parseBulkMemberRole('ولي أمر'), 'parent');
  assert.equal(parseBulkMemberRole('مشرف أكاديمي'), 'academic_supervisor');
  assert.equal(parseBulkMemberRole('مدير مدرسة'), 'organization_admin');
  assert.equal(parseBulkMemberRole('platform_super_admin'), null);
});

test('Bulk Import: parses Western digits, Eastern Arabic digits, and Arabic ordinal grade names', () => {
  assert.equal(parseGradeLevel(4), 4);
  assert.equal(parseGradeLevel('٦'), 6);
  assert.equal(parseGradeLevel('الصف ١٢'), 12);
  assert.equal(parseGradeLevel('الصف الرابع'), 4);
  assert.equal(parseGradeLevel('الثاني عشر'), 12);
  assert.equal(parseGradeLevel(15), null);
  assert.equal(parseGradeLevel(0), null);
});

test('Bulk Import: detects in-file duplicate emails, invalid guardian email, and self-guardian conflicts', () => {
  const validated = normalizeAndValidateBulkRows([
    {
      rowNumber: 2,
      fullName: 'يوسف خالد',
      email: 'Yousef@School.Edu',
      role: 'طالب',
      gradeLevel: '٤',
      classroomName: 'الرابع أ',
      guardianEmail: 'khaled@school.edu',
      guardianName: 'خالد العتيبي',
    },
    {
      rowNumber: 3,
      fullName: 'يوسف مكرر',
      email: 'yousef@school.edu',
      role: 'طالب',
      gradeLevel: 4,
    },
    {
      rowNumber: 4,
      fullName: 'طالب بريد ولي أمر خاطئ',
      email: 'student2@school.edu',
      role: 'طالب',
      gradeLevel: 5,
      guardianEmail: 'student2@school.edu',
    },
    {
      rowNumber: 5,
      fullName: 'أ. سارة',
      email: 'sara@school.edu',
      role: 'معلمة',
      classroomName: 'الرابع أ',
    },
  ]);

  // Row 2: Valid student with normalized email, classroom, and guardian
  assert.equal(validated[0].errors.length, 0);
  assert.equal(validated[0].normalized?.email, 'yousef@school.edu');
  assert.equal(validated[0].normalized?.gradeLevel, 4);
  assert.equal(validated[0].normalized?.classroomName, 'الرابع أ');
  assert.equal(validated[0].normalized?.guardianEmail, 'khaled@school.edu');

  // Row 3: Duplicate email within same file
  assert.equal(validated[1].normalized, null);
  assert.match(validated[1].errors.join(' '), /مكرر داخل الملف/);

  // Row 4: Guardian email equals student email
  assert.equal(validated[2].normalized, null);
  assert.match(validated[2].errors.join(' '), /يتطابق بريد ولي الأمر/);

  // Row 5: Valid teacher with default Arabic specialization
  assert.equal(validated[3].errors.length, 0);
  assert.equal(validated[3].normalized?.role, 'teacher');
  assert.equal(validated[3].normalized?.specialization, 'اللغة العربية');
});

test('Bulk Import: CSV issue report neutralizes formula injection payloads', () => {
  const csv = formatBulkImportIssuesCsv([
    {
      rowNumber: 2,
      fullName: '=HYPERLINK("http://evil.test","click")',
      email: 'bad@school.edu',
      role: 'طالب',
      status: 'يحتاج تصحيح',
      reason: '+SUM(A1:A2)',
    },
  ]);

  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /'\+SUM/);
});
