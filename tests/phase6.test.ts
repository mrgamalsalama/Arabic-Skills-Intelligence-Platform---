import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPermission } from '../src/shared/rbac.ts';
import {
  canViewParentChild,
  computeDomainReportSummaries,
  computeParentHomeSupportTips,
  computeRemediationEffectiveness,
  formatExecutiveReportCsv,
  matchesGradeBand,
  sanitizeCsvCell,
} from '../src/shared/reportsAnalytics.ts';
import type { ExecutiveReportDto } from '../src/shared/types.ts';

test('Phase 6 RBAC: Guardian-student isolation strictly blocks non-linked parents and other roles', () => {
  // Linked parent can view their own child
  assert.equal(
    canViewParentChild({
      actorRole: 'parent',
      actorUserId: 42,
      studentGuardianUserId: 42,
    }),
    true
  );

  // Unlinked parent or different parent MUST be denied
  assert.equal(
    canViewParentChild({
      actorRole: 'parent',
      actorUserId: 42,
      studentGuardianUserId: 99,
    }),
    false
  );
  assert.equal(
    canViewParentChild({
      actorRole: 'parent',
      actorUserId: 42,
      studentGuardianUserId: null,
    }),
    false
  );

  // Platform super admin can preview parent portal
  assert.equal(
    canViewParentChild({
      actorRole: 'platform_super_admin',
      actorUserId: 1,
      studentGuardianUserId: null,
    }),
    true
  );

  // Other roles cannot access parent portal child records
  assert.equal(
    canViewParentChild({ actorRole: 'teacher', actorUserId: 10, studentGuardianUserId: 10 }),
    false
  );
  assert.equal(
    canViewParentChild({ actorRole: 'student', actorUserId: 11, studentGuardianUserId: 11 }),
    false
  );

  // Executive reports permission restricted to academic_supervisor, organization_admin, platform_super_admin
  assert.equal(hasPermission('academic_supervisor', 'org:view_reports'), true);
  assert.equal(hasPermission('organization_admin', 'org:view_reports'), true);
  assert.equal(hasPermission('platform_super_admin', 'org:view_reports'), true);
  assert.equal(hasPermission('teacher', 'org:view_reports'), false);
  assert.equal(hasPermission('student', 'org:view_reports'), false);
  assert.equal(hasPermission('parent', 'org:view_reports'), false);
});

test('Phase 6 Parent Home Support Tips: generates encouraging non-punitive Arabic guidance', () => {
  const tips = computeParentHomeSupportTips({
    studentName: 'أحمد العتيبي',
    verifiedCount: 3,
    foundationSkills: [
      {
        title: 'إعراب الفاعل المرفوع',
        subjectNameAr: 'النحو التطبيقي',
        prerequisiteTitle: 'أركان الجملة الفعلية',
      },
    ],
    activeRemediationErrors: ['rule_application', 'orthographic_linguistic_error'],
    pendingAssignmentsCount: 2,
    overdueAssignmentsCount: 1,
    totalAttempts: 18,
  });

  assert.ok(tips.length >= 2 && tips.length <= 4);
  assert.ok(tips[0].includes('أحمد العتيبي'));
  assert.ok(tips.some((t) => t.includes('أركان الجملة الفعلية')));
  // Verify encouraging non-punitive language
  for (const tip of tips) {
    assert.equal(tip.includes('فاشل'), false);
    assert.equal(tip.includes('راسب'), false);
  }
});

test('Phase 6 Remediation Effectiveness: accurately calculates pre/post mastery delta and completion rate', () => {
  const metrics = computeRemediationEffectiveness([
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: true,
      preScore: 45,
      postScore: 85,
    },
    {
      status: 'completed',
      closureType: 'remediation_completed',
      hasCompletedRemediationSession: true,
      preScore: 55,
      postScore: 75,
    },
    { status: 'active', preScore: 50, postScore: null },
    { status: 'dismissed', closureType: 'dismissed_by_staff', preScore: null, postScore: null },
  ]);

  assert.equal(metrics.totalPlans, 4);
  assert.equal(metrics.completedPlans, 2);
  assert.equal(metrics.activePlans, 1);
  assert.equal(metrics.dismissedPlans, 1);
  // 2 completed out of 3 actionable (non-dismissed) = 67%
  assert.equal(metrics.completionRate, 67);
  // Evaluated completed remediation plans only (active plan excluded from impact averages):
  assert.equal(metrics.evaluatedRemediationPlansCount, 2);
  // Pre scores of P_gain: 45, 55 => avg 50
  assert.equal(metrics.averagePreScore, 50);
  // Post scores of P_rem: 85, 75 => avg 80
  assert.equal(metrics.averagePostScore, 80);
  // Deltas of P_gain: +40, +20 => avg +30
  assert.equal(metrics.averageMasteryGain, 30);
  assert.equal(metrics.improvedPlansCount, 2);
});

test('Phase 6 Domain Report Summaries & Grade Band Filter: aggregates 8-domain metrics accurately', () => {
  assert.equal(matchesGradeBand(2, '1-3'), true);
  assert.equal(matchesGradeBand(5, '1-3'), false);
  assert.equal(matchesGradeBand(5, '4-6'), true);
  assert.equal(matchesGradeBand(8, '7-9'), true);
  assert.equal(matchesGradeBand(11, '10-12'), true);
  assert.equal(matchesGradeBand(12, 'all'), true);

  const summaries = computeDomainReportSummaries(
    [
      { id: 1, code: 'GR', nameAr: 'النحو التطبيقي', publishedSkillsCount: 5 },
      { id: 2, code: 'SP', nameAr: 'الإملاء والترقيم', publishedSkillsCount: 3 },
    ],
    [
      { subjectId: 1, studentId: 101, masteryScore: 90, verificationStatus: 'verified' },
      { subjectId: 1, studentId: 102, masteryScore: 50, verificationStatus: 'foundation_needed' },
      { subjectId: 1, studentId: 101, masteryScore: 70, verificationStatus: 'candidate' },
    ]
  );

  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].subjectCode, 'GR');
  assert.equal(summaries[0].practicedStudentsCount, 2);
  assert.equal(summaries[0].verifiedCount, 1);
  assert.equal(summaries[0].foundationNeededCount, 1);
  assert.equal(summaries[0].candidateCount, 1);
  assert.equal(summaries[0].averageMasteryScore, 70);

  // Unpracticed domain stays cleanly at 0
  assert.equal(summaries[1].subjectCode, 'SP');
  assert.equal(summaries[1].practicedStudentsCount, 0);
  assert.equal(summaries[1].averageMasteryScore, 0);
});

test('Phase 6 CSV Export: neutralizes formula injection payloads and preserves Arabic headers', () => {
  assert.equal(sanitizeCsvCell('=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(sanitizeCsvCell('+cmd|"/c calc"!A0'), `"'+"cmd|""/c calc""!A0"`.replace('+"', '+'));
  assert.equal(sanitizeCsvCell('-2+3'), "'-2+3");
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('مدرسة البيان, الرياض'), '"مدرسة البيان, الرياض"');

  const sampleReport: ExecutiveReportDto = {
    organizationId: 1,
    organizationName: '=مدرسة البيان',
    schoolCode: 'SCH-1001',
    gradeBand: '4-6',
    generatedAt: '2026-12-08T10:00:00.000Z',
    kpis: {
      totalStudents: 20,
      activeStudents: 15,
      totalClassrooms: 2,
      totalTeachers: 2,
      averageMasteryScore: 81,
      totalVerifiedSkills: 18,
      totalFoundationNeeded: 4,
      assignmentCompletionRate: 75,
      totalResponsesLogged: 120,
      overallAccuracyRate: 84,
    },
    domains: [
      {
        subjectId: 1,
        subjectCode: 'GR',
        subjectNameAr: 'النحو التطبيقي',
        publishedSkillsCount: 4,
        practicedStudentsCount: 15,
        masteryRecordsCount: 25,
        verifiedCount: 10,
        candidateCount: 5,
        inProgressCount: 7,
        foundationNeededCount: 3,
        averageMasteryScore: 82,
      },
    ],
    classrooms: [
      {
        classroomId: 10,
        classroomName: 'الرابع أ',
        gradeLevel: 4,
        academicYear: '1447-1448',
        teacherName: 'أ. خالد',
        studentCount: 12,
        practicedStudentsCount: 10,
        averageMasteryScore: 84,
        verifiedSkillsCount: 11,
        foundationNeededCount: 2,
        activeAssignmentsCount: 2,
        assignmentCompletionRate: 80,
        activeRemediationCount: 1,
      },
    ],
    remediationImpact: {
      totalPlans: 3,
      activePlans: 1,
      completedPlans: 2,
      dismissedPlans: 0,
      completionRate: 67,
      evaluatedRemediationPlansCount: 2,
      remediationCompletedMissingPostScoreCount: 0,
      remediationCompletedWithoutSessionCount: 0,
      independentVerificationOnlyCount: 0,
      manualTeacherCompletedCount: 0,
      legacyUnclassifiedCompletedCount: 0,
      remediationGainSampleCount: 2,
      verifiedAfterRemediationCount: 0,
      verificationGainSampleCount: 0,
      averagePreScore: 48,
      averagePostScore: 79,
      averageMasteryGain: 31,
      averageVerificationScore: null,
      averageVerificationGain: null,
      improvedPlansCount: 2,
    },
    topErrorPatterns: [],
    questionBankQuality: {
      totalQuestions: 42,
      publishedApprovedCount: 39,
      pendingReviewCount: 3,
      needsRevisionCount: 0,
    },
  };

  const csv = formatExecutiveReportCsv(sampleReport);
  assert.ok(csv.includes("'=مدرسة البيان"));
  assert.ok(csv.includes('النحو التطبيقي'));
  assert.ok(csv.includes('الرابع أ'));
});
