import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessClassroomAnalytics,
  classifyStudentAttentionLevel,
  computeAssignmentSubmissionUpdate,
  computeClassroomSkillSummaries,
} from '../src/shared/teacherAnalytics.ts';

test('Phase 5: classifyStudentAttentionLevel prioritizes constructive intervention signals accurately', () => {
  // Active remediation plan always requires intervention
  assert.equal(
    classifyStudentAttentionLevel({
      attemptsCount: 10,
      averageMasteryScore: 82,
      foundationNeededCount: 0,
      activeRemediationCount: 1,
      overdueAssignmentsCount: 0,
    }),
    'needs_intervention'
  );

  // Foundation needed skill triggers intervention
  assert.equal(
    classifyStudentAttentionLevel({
      attemptsCount: 4,
      averageMasteryScore: 65,
      foundationNeededCount: 1,
      activeRemediationCount: 0,
      overdueAssignmentsCount: 0,
    }),
    'needs_intervention'
  );

  // Mid-range mastery or overdue homework -> watch
  assert.equal(
    classifyStudentAttentionLevel({
      attemptsCount: 6,
      averageMasteryScore: 68,
      foundationNeededCount: 0,
      activeRemediationCount: 0,
      overdueAssignmentsCount: 0,
    }),
    'watch'
  );

  // High mastery with no active remediation or overdue tasks -> on_track
  assert.equal(
    classifyStudentAttentionLevel({
      attemptsCount: 8,
      averageMasteryScore: 86,
      foundationNeededCount: 0,
      activeRemediationCount: 0,
      overdueAssignmentsCount: 0,
    }),
    'on_track'
  );

  // Zero attempts and no overdue tasks -> not_started
  assert.equal(
    classifyStudentAttentionLevel({
      attemptsCount: 0,
      averageMasteryScore: 0,
      foundationNeededCount: 0,
      activeRemediationCount: 0,
      overdueAssignmentsCount: 0,
    }),
    'not_started'
  );
});

test('Phase 5: computeClassroomSkillSummaries surfaces struggling skills and dominant Arabic error patterns first', () => {
  const summaries = computeClassroomSkillSummaries({
    totalEnrolledStudents: 3,
    records: [
      {
        studentId: 1,
        skillId: 10,
        skillCode: 'GR-01-02',
        skillTitle: 'التمييز بين الجملة الاسمية والفعلية',
        subjectCode: 'GR',
        subjectNameAr: 'النحو',
        masteryScore: 92,
        verificationStatus: 'verified',
        attemptsCount: 6,
      },
      {
        studentId: 2,
        skillId: 10,
        skillCode: 'GR-01-02',
        skillTitle: 'التمييز بين الجملة الاسمية والفعلية',
        subjectCode: 'GR',
        subjectNameAr: 'النحو',
        masteryScore: 88,
        verificationStatus: 'verified',
        attemptsCount: 5,
      },
      {
        studentId: 1,
        skillId: 20,
        skillCode: 'SP-02-01',
        skillTitle: 'التاء المربوطة والهاء',
        subjectCode: 'SP',
        subjectNameAr: 'الإملاء',
        masteryScore: 45,
        verificationStatus: 'foundation_needed',
        attemptsCount: 5,
      },
      {
        studentId: 2,
        skillId: 20,
        skillCode: 'SP-02-01',
        skillTitle: 'التاء المربوطة والهاء',
        subjectCode: 'SP',
        subjectNameAr: 'الإملاء',
        masteryScore: 60,
        verificationStatus: 'in_progress',
        attemptsCount: 4,
      },
    ],
    errors: [
      { skillId: 20, errorType: 'orthographic_linguistic_error' },
      { skillId: 20, errorType: 'orthographic_linguistic_error' },
      { skillId: 20, errorType: 'prompt_reading_error' },
    ],
  });

  assert.equal(summaries.length, 2);
  // Struggling skill SP-02-01 must appear first
  assert.equal(summaries[0].skillCode, 'SP-02-01');
  assert.equal(summaries[0].needsGroupIntervention, true);
  assert.equal(summaries[0].foundationNeededCount, 1);
  assert.equal(summaries[0].averageMasteryScore, 53);
  assert.equal(summaries[0].dominantErrorType, 'orthographic_linguistic_error');

  // Mastered skill GR-01-02 appears second
  assert.equal(summaries[1].skillCode, 'GR-01-02');
  assert.equal(summaries[1].needsGroupIntervention, false);
  assert.equal(summaries[1].verifiedCount, 2);
  assert.equal(summaries[1].averageMasteryScore, 90);
});

test('Phase 5: computeAssignmentSubmissionUpdate syncs progress and protects reviewed submissions from downgrade', () => {
  // Below target -> in_progress
  const step1 = computeAssignmentSubmissionUpdate({
    currentStatus: 'not_started',
    previousBestScore: null,
    targetMasteryScore: 85,
    sessionAverageScore: 70,
    skillMasteryScore: 68,
    sessionCompleted: false,
  });
  assert.equal(step1.nextStatus, 'in_progress');
  assert.equal(step1.achievedScore, 68);
  assert.equal(step1.shouldStampSubmittedAt, false);

  // Reaches target -> submitted + stamp submittedAt
  const step2 = computeAssignmentSubmissionUpdate({
    currentStatus: 'in_progress',
    previousBestScore: 68,
    targetMasteryScore: 85,
    sessionAverageScore: 90,
    skillMasteryScore: 86,
    sessionCompleted: true,
  });
  assert.equal(step2.nextStatus, 'submitted');
  assert.equal(step2.achievedScore, 90);
  assert.equal(step2.shouldStampSubmittedAt, true);

  // Already reviewed -> NEVER downgraded even if later score is lower
  const step3 = computeAssignmentSubmissionUpdate({
    currentStatus: 'reviewed',
    previousBestScore: 90,
    targetMasteryScore: 85,
    sessionAverageScore: 60,
    skillMasteryScore: 75,
    sessionCompleted: true,
  });
  assert.equal(step3.nextStatus, 'reviewed');
  assert.equal(step3.achievedScore, 90);
  assert.equal(step3.shouldStampSubmittedAt, false);
});

test('Phase 5 RBAC: enforces strict classroom ownership for teachers and denies students/parents', () => {
  // Teacher owns classroom 12 -> allowed
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'teacher',
      actorTeacherId: 12,
      classroomTeacherId: 12,
    }),
    true
  );

  // Teacher does NOT own classroom 15 -> blocked
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'teacher',
      actorTeacherId: 12,
      classroomTeacherId: 15,
    }),
    false
  );

  // Teacher cannot access unassigned classroom
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'teacher',
      actorTeacherId: 12,
      classroomTeacherId: null,
    }),
    false
  );

  // Academic supervisor, org admin, and platform super admin have org-wide visibility
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'academic_supervisor',
      actorTeacherId: null,
      classroomTeacherId: 15,
    }),
    true
  );
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'organization_admin',
      actorTeacherId: null,
      classroomTeacherId: null,
    }),
    true
  );
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'platform_super_admin',
      actorTeacherId: null,
      classroomTeacherId: null,
    }),
    true
  );

  // Students and parents are strictly blocked
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'student',
      actorTeacherId: null,
      classroomTeacherId: 12,
    }),
    false
  );
  assert.equal(
    canAccessClassroomAnalytics({
      role: 'parent',
      actorTeacherId: null,
      classroomTeacherId: 12,
    }),
    false
  );
});
