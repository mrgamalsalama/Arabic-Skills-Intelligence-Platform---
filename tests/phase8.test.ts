import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAddSeatForRole,
  computeGradedGrammarProgression,
  computeSeatUtilization,
  computeTrackRoadmapSummary,
  formatCommercialSubscriptionsCsv,
} from '../src/shared/commercialTracks.ts';
import { hasPermission } from '../src/shared/rbac.ts';
import type { OrganizationSubscriptionDetailDto, TrackSkillNodeDto } from '../src/shared/types.ts';

test('Phase 8 Seat Utilization: classifies healthy, warning (>=80%), and exceeded (>=100%) accurately', () => {
  const healthy = computeSeatUtilization(50, 250);
  assert.equal(healthy.percent, 20);
  assert.equal(healthy.remaining, 200);
  assert.equal(healthy.status, 'healthy');

  const warning = computeSeatUtilization(210, 250);
  assert.equal(warning.percent, 84);
  assert.equal(warning.remaining, 40);
  assert.equal(warning.status, 'warning');

  const exceeded = computeSeatUtilization(250, 250);
  assert.equal(exceeded.percent, 100);
  assert.equal(exceeded.remaining, 0);
  assert.equal(exceeded.status, 'exceeded');
});

test('Phase 8 Seat Quota Governance: enforces student & teacher limits and blocks cancelled subscriptions', () => {
  // Student seat full -> blocked
  const studentFull = canAddSeatForRole({
    role: 'student',
    isNewSeatForRole: true,
    currentStudents: 250,
    seatLimitStudents: 250,
    currentTeachers: 5,
    seatLimitTeachers: 25,
    subscriptionStatus: 'active',
  });
  assert.equal(studentFull.allowed, false);
  assert.ok(studentFull.reason?.includes('مقاعد الطلاب'));

  // Updating existing student does NOT trigger seat cap
  const existingStudent = canAddSeatForRole({
    role: 'student',
    isNewSeatForRole: false,
    currentStudents: 250,
    seatLimitStudents: 250,
    currentTeachers: 5,
    seatLimitTeachers: 25,
    subscriptionStatus: 'active',
  });
  assert.equal(existingStudent.allowed, true);

  // Teacher seat full -> blocked
  const teacherFull = canAddSeatForRole({
    role: 'teacher',
    isNewSeatForRole: true,
    currentStudents: 10,
    seatLimitStudents: 250,
    currentTeachers: 25,
    seatLimitTeachers: 25,
    subscriptionStatus: 'active',
  });
  assert.equal(teacherFull.allowed, false);
  assert.ok(teacherFull.reason?.includes('مقاعد المعلمين'));

  // Cancelled subscription blocks new seats immediately
  const cancelled = canAddSeatForRole({
    role: 'student',
    isNewSeatForRole: true,
    currentStudents: 1,
    seatLimitStudents: 250,
    currentTeachers: 1,
    seatLimitTeachers: 25,
    subscriptionStatus: 'cancelled',
  });
  assert.equal(cancelled.allowed, false);

  // Only platform_super_admin holds platform:manage_subscriptions
  assert.equal(hasPermission('platform_super_admin', 'platform:manage_subscriptions'), true);
  assert.equal(hasPermission('organization_admin', 'platform:manage_subscriptions'), false);
  assert.equal(hasPermission('academic_supervisor', 'platform:manage_subscriptions'), false);
  assert.equal(hasPermission('teacher', 'platform:manage_subscriptions'), false);
});

test('Phase 8 Graded Grammar 3-Tier Ladder & Track Roadmap: orders tiers and computes unlock recommendations', () => {
  const sampleNodes: TrackSkillNodeDto[] = [
    {
      skillId: 1,
      skillCode: 'GR-01-01',
      title: 'أركان الجملة الاسمية',
      description: 'تمييز المبتدأ والخبر',
      subjectCode: 'GR',
      subjectNameAr: 'النحو التطبيقي',
      minGrade: 3,
      maxGrade: 5,
      trackType: 'graded_grammar',
      grammarTier: 'foundational',
      cognitiveLevel: 'comprehension',
      publishedQuestionCount: 3,
      prerequisites: [],
      masteryScore: 90,
      attemptsCount: 6,
      verificationStatus: 'verified',
    },
    {
      skillId: 2,
      skillCode: 'GR-02-01',
      title: 'إنَّ وأخواتها',
      description: 'تطبيق النواسخ الحرفية',
      subjectCode: 'GR',
      subjectNameAr: 'النحو التطبيقي',
      minGrade: 6,
      maxGrade: 8,
      trackType: 'graded_grammar',
      grammarTier: 'intermediate',
      cognitiveLevel: 'application',
      publishedQuestionCount: 3,
      prerequisites: [{ id: 1, skillCode: 'GR-01-01', title: 'أركان الجملة الاسمية' }],
      masteryScore: 40,
      attemptsCount: 3,
      verificationStatus: 'foundation_needed',
    },
    {
      skillId: 3,
      skillCode: 'GR-03-01',
      title: 'الممنوع من الصرف',
      description: 'تحليل علل المنع من الصرف',
      subjectCode: 'GR',
      subjectNameAr: 'النحو التطبيقي',
      minGrade: 10,
      maxGrade: 12,
      trackType: 'graded_grammar',
      grammarTier: 'advanced',
      cognitiveLevel: 'analysis',
      publishedQuestionCount: 2,
      prerequisites: [],
      masteryScore: 0,
      attemptsCount: 0,
      verificationStatus: 'unverified',
    },
    {
      skillId: 4,
      skillCode: 'RH-01-01',
      title: 'التشبيه وأركانه',
      description: 'تمييز أركان التشبيه',
      subjectCode: 'RH',
      subjectNameAr: 'البلاغة والتذوق الأدبي',
      minGrade: 8,
      maxGrade: 12,
      trackType: 'linguistic_foundations',
      grammarTier: null,
      cognitiveLevel: 'analysis',
      publishedQuestionCount: 2,
      prerequisites: [],
      masteryScore: 75,
      attemptsCount: 4,
      verificationStatus: 'candidate',
    },
  ];

  const tiers = computeGradedGrammarProgression(
    sampleNodes.filter((n) => n.trackType === 'graded_grammar')
  );
  assert.equal(tiers.length, 3);
  assert.equal(tiers[0].tier, 'foundational');
  assert.equal(tiers[0].completionPercent, 100);
  assert.equal(tiers[0].isRecommendedUnlocked, true);

  // Intermediate is unlocked because foundational is 100% verified
  assert.equal(tiers[1].tier, 'intermediate');
  assert.equal(tiers[1].isRecommendedUnlocked, true);

  // Advanced stays guided as not yet recommended because intermediate is at 40%
  assert.equal(tiers[2].tier, 'advanced');
  assert.equal(tiers[2].isRecommendedUnlocked, false);

  // Roadmap summary returns all 3 tracks and prioritizes foundation_needed skill in graded_grammar
  const roadmap = computeTrackRoadmapSummary(sampleNodes);
  assert.equal(roadmap.length, 3);
  const grammarTrack = roadmap.find((t) => t.trackType === 'graded_grammar')!;
  assert.equal(grammarTrack.totalSkills, 3);
  assert.equal(grammarTrack.recommendedSkillId, 2);

  const foundationsTrack = roadmap.find((t) => t.trackType === 'linguistic_foundations')!;
  assert.equal(foundationsTrack.totalSkills, 1);
  assert.equal(foundationsTrack.recommendedSkillId, 4);
});

test('Phase 8 Commercial CSV Export: neutralizes formula injection payloads', () => {
  const sample: OrganizationSubscriptionDetailDto[] = [
    {
      subscriptionId: 1,
      organizationId: 1,
      organizationName: '=مدارس النخبة',
      schoolCode: 'SCH-9001',
      city: 'الرياض',
      orgStatus: 'active',
      planCode: 'school_standard',
      status: 'active',
      billingCycle: 'annual',
      startsAt: '2026-01-01T00:00:00.000Z',
      endsAt: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
      studentSeats: computeSeatUtilization(120, 800),
      teacherSeats: computeSeatUtilization(14, 60),
      classroomsCount: 8,
      totalMembersCount: 140,
    },
  ];

  const csv = formatCommercialSubscriptionsCsv(sample);
  assert.ok(csv.includes("'=مدارس النخبة"));
  assert.ok(csv.includes('SCH-9001'));
  assert.ok(csv.includes('24000'));
});
