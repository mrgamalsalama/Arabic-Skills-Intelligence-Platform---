import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIDENCE_LEVEL_CALIBRATION,
  calculateSkillMasteryMetrics,
  type AdaptiveResponseSignal,
} from '../src/shared/mastery.ts';
import {
  ALERT_TYPE_LABELS,
  evaluateEarlyWarningSignals,
  type StudentTelemetryInput,
} from '../src/shared/earlyWarning.ts';
import { SPACED_REPETITION_STAGES } from '../src/shared/competitiveFeatures.ts';
import { ORF_BENCHMARK_DISCLAIMER_AR } from '../src/shared/oralFluency.ts';
import { MASAR_NORMS_DISCLAIMER_AR } from '../src/shared/masar.ts';
import {
  formatArabicClassroomsCount,
  formatArabicStudentsCount,
} from '../src/shared/teacherAnalytics.ts';
import { TRACK_LABELS } from '../src/shared/skills.ts';

const STANDARD_CRITERIA = {
  minMasteryScore: 85,
  minAttempts: 4,
  minQuestionTypes: 2,
  verificationRequired: true,
};

function makeSignal(overrides: Partial<AdaptiveResponseSignal> = {}): AdaptiveResponseSignal {
  return {
    isCorrect: true,
    scoreAwarded: 100,
    difficultyLevel: 2,
    questionType: 'mcq',
    hintsUsedCount: 0,
    errorType: null,
    sessionType: 'practice',
    sessionId: 101,
    createdAt: new Date('2026-12-20T10:00:00Z'),
    ...overrides,
  };
}

test('Bundle 2 (B2-4): confidenceLevel CANNOT exceed 75% from a single session even with 100% unassisted score across diverse types', () => {
  const singleSessionResponses: AdaptiveResponseSignal[] = [
    makeSignal({ questionType: 'mcq', sessionId: 1, createdAt: '2026-12-20T10:00:00Z' }),
    makeSignal({ questionType: 'fill_blank', sessionId: 1, createdAt: '2026-12-20T10:02:00Z' }),
    makeSignal({ questionType: 'error_spotting', sessionId: 1, createdAt: '2026-12-20T10:04:00Z' }),
    makeSignal({ questionType: 'true_false', sessionId: 1, createdAt: '2026-12-20T10:06:00Z' }),
    makeSignal({ questionType: 'classification', sessionId: 1, createdAt: '2026-12-20T10:08:00Z' }),
    makeSignal({ questionType: 'mcq', sessionId: 1, createdAt: '2026-12-20T10:10:00Z' }),
  ];

  const metrics = calculateSkillMasteryMetrics({
    responses: singleSessionResponses,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });

  assert.equal(metrics.masteryScore, 100);
  assert.ok(
    metrics.confidenceLevel <= CONFIDENCE_LEVEL_CALIBRATION.SINGLE_SESSION_CAP,
    `Expected single-session confidence <= 75, got ${metrics.confidenceLevel}`
  );
  assert.equal(metrics.confidenceLevel, 75);
});

test('Bundle 2 (B2-4): confidenceLevel caps at 85% for multiple sessions within < 24h, and exceeds 85% only with >= 24h temporal spread or verification pass', () => {
  const sameDayMultiSession: AdaptiveResponseSignal[] = [
    makeSignal({ questionType: 'mcq', sessionId: 10, createdAt: '2026-12-20T08:00:00Z' }),
    makeSignal({ questionType: 'fill_blank', sessionId: 10, createdAt: '2026-12-20T08:05:00Z' }),
    makeSignal({ questionType: 'error_spotting', sessionId: 11, createdAt: '2026-12-20T14:00:00Z' }),
    makeSignal({ questionType: 'true_false', sessionId: 11, createdAt: '2026-12-20T14:05:00Z' }),
    makeSignal({ questionType: 'mcq', sessionId: 11, createdAt: '2026-12-20T14:10:00Z' }),
  ];

  const sameDayMetrics = calculateSkillMasteryMetrics({
    responses: sameDayMultiSession,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });

  assert.ok(sameDayMetrics.confidenceLevel > 75);
  assert.ok(
    sameDayMetrics.confidenceLevel <= CONFIDENCE_LEVEL_CALIBRATION.SAME_DAY_MULTI_SESSION_CAP,
    `Expected same-day multi-session confidence <= 85, got ${sameDayMetrics.confidenceLevel}`
  );

  // Now spread across >= 24 hours with 2 sessions
  const multiDayResponses: AdaptiveResponseSignal[] = [
    makeSignal({ questionType: 'mcq', sessionId: 20, createdAt: '2026-12-18T08:00:00Z' }),
    makeSignal({ questionType: 'fill_blank', sessionId: 20, createdAt: '2026-12-18T08:05:00Z' }),
    makeSignal({ questionType: 'error_spotting', sessionId: 21, createdAt: '2026-12-20T10:00:00Z' }),
    makeSignal({ questionType: 'true_false', sessionId: 21, createdAt: '2026-12-20T10:05:00Z' }),
    makeSignal({ questionType: 'classification', sessionId: 21, createdAt: '2026-12-20T10:10:00Z' }),
  ];

  const multiDayMetrics = calculateSkillMasteryMetrics({
    responses: multiDayResponses,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });

  assert.ok(
    multiDayMetrics.confidenceLevel > 85 && multiDayMetrics.confidenceLevel <= 100,
    `Expected >=24h multi-session confidence > 85, got ${multiDayMetrics.confidenceLevel}`
  );

  // Passing independent verification lifts confidence and schedules 3-day spaced repetition
  const verifiedMetrics = calculateSkillMasteryMetrics({
    responses: sameDayMultiSession,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'candidate',
    verificationSessionPassed: true,
  });
  assert.ok(verifiedMetrics.confidenceLevel >= 95);
  assert.equal(verifiedMetrics.nextReviewDays, SPACED_REPETITION_STAGES[0]);
  assert.equal(verifiedMetrics.nextReviewDays, 3);
});

test('Bundle 2 (B2-2): Early Warning Radar detects low oral fluency (WCPM), writing rubric deficits, and audio dictation deficits with stable deduplicated keys', () => {
  const baseStudent: StudentTelemetryInput = {
    studentProfileId: 501,
    studentUserId: 901,
    studentName: 'سالم التجريبي',
    classroomId: 12,
    classroomName: 'الصف الخامس أ',
    gradeLevel: 5,
    averageMasteryScore: 82,
    foundationNeededCount: 0,
    lowestMasterySkillId: 10,
    lowestMasterySkillTitle: 'الهمزة المتوسطة',
    totalAttempts: 6,
    overallAccuracyPercent: 84,
    lastActivityAt: new Date(),
    avgResponseTimeMs: 14_000,
    repeatedErrors: [],
    oralFluency: {
      latestWcpm: 48,
      benchmarkWcpm: 85,
      accuracyPct: 68,
      benchmarkStatus: 'needs_support',
      attemptsCount: 2,
      passageTitleAr: 'رحلة قطرة الماء',
      recommendedSkillId: 15,
      recommendedSkillTitle: 'الطلاقة القرائية',
    },
    writingDeficit: {
      latestSubmissionId: 77,
      promptTitleAr: 'وصف حديقة المدرسة',
      effectiveScore: 48,
      status: 'needs_revision',
      weakestCriterionKey: 'language_spelling',
      weakestCriterionLabelAr: 'السلامة اللغوية والإملائية',
      weakestCriterionScore: 8,
      weakestCriterionMax: 20,
      needsRevisionCount: 2,
      recommendedSkillId: 22,
      recommendedSkillTitle: 'الكتابة الوظيفية',
    },
    dictationDeficit: {
      attemptsCount: 2,
      averageAccuracyPct: 62,
      latestAccuracyPct: 54,
      dominantErrorCategory: 'hamza',
      dominantErrorLabelAr: 'الهمزات',
      dominantErrorCount: 4,
      recommendedSkillId: 33,
      recommendedSkillTitle: 'الهمزة المتوسطة',
    },
  };

  // Passing duplicate student entries should still yield only ONE alert per (student, cause)
  const alerts = evaluateEarlyWarningSignals({
    students: [baseStudent, { ...baseStudent }],
  });

  const types = alerts.map((a) => a.alertType);
  assert.ok(types.includes('low_oral_fluency'));
  assert.ok(types.includes('writing_rubric_deficit'));
  assert.ok(types.includes('audio_dictation_deficit'));

  assert.equal(alerts.filter((a) => a.alertType === 'low_oral_fluency').length, 1);
  assert.equal(alerts.filter((a) => a.alertType === 'writing_rubric_deficit').length, 1);
  assert.equal(alerts.filter((a) => a.alertType === 'audio_dictation_deficit').length, 1);

  const orfAlert = alerts.find((a) => a.alertType === 'low_oral_fluency')!;
  assert.equal(orfAlert.alertKey, 'student:501:low_oral_fluency');
  assert.equal(orfAlert.severity, 'critical');

  const writingAlert = alerts.find((a) => a.alertType === 'writing_rubric_deficit')!;
  assert.equal(writingAlert.alertKey, 'student:501:writing_rubric_deficit');
  assert.equal(writingAlert.severity, 'critical');

  const dictationAlert = alerts.find((a) => a.alertType === 'audio_dictation_deficit')!;
  assert.equal(dictationAlert.alertKey, 'student:501:audio_dictation_deficit');
  assert.equal(dictationAlert.severity, 'critical');

  assert.ok(ALERT_TYPE_LABELS.low_oral_fluency.length > 0);
  assert.ok(ALERT_TYPE_LABELS.writing_rubric_deficit.length > 0);
  assert.ok(ALERT_TYPE_LABELS.audio_dictation_deficit.length > 0);

  // Healthy student must trigger ZERO alerts
  const healthyAlerts = evaluateEarlyWarningSignals({
    students: [
      {
        ...baseStudent,
        studentProfileId: 502,
        oralFluency: {
          latestWcpm: 98,
          benchmarkWcpm: 85,
          accuracyPct: 95,
          benchmarkStatus: 'on_benchmark',
          attemptsCount: 2,
          passageTitleAr: 'رحلة قطرة الماء',
        },
        writingDeficit: {
          latestSubmissionId: 78,
          promptTitleAr: 'وصف حديقة المدرسة',
          effectiveScore: 86,
          status: 'approved',
          weakestCriterionKey: 'organization',
          weakestCriterionLabelAr: 'التنظيم',
          weakestCriterionScore: 16,
          weakestCriterionMax: 20,
          needsRevisionCount: 0,
        },
        dictationDeficit: {
          attemptsCount: 2,
          averageAccuracyPct: 92,
          latestAccuracyPct: 95,
          dominantErrorCategory: null,
          dominantErrorLabelAr: null,
          dominantErrorCount: 0,
        },
      },
    ],
  });
  assert.equal(healthyAlerts.length, 0);
});

test('Bundle 2 (B2-6): Spaced repetition stages are 3/10/30/60 days and norm disclaimers explicitly state foundational calibration status', () => {
  assert.deepEqual([...SPACED_REPETITION_STAGES], [3, 10, 30, 60]);
  assert.ok(ORF_BENCHMARK_DISCLAIMER_AR.includes('معايير تأسيسية أولية قابلة للمعايرة الميدانية'));
  assert.ok(MASAR_NORMS_DISCLAIMER_AR.includes('معايير تأسيسية أولية قابلة للمعايرة الميدانية'));
});

test('Final Polish (Item 3): confidenceLevel unassisted 15% weight credits ONLY correct unassisted answers (wrong unassisted answers never inflate confidence)', () => {
  const wrongUnassisted: AdaptiveResponseSignal[] = [
    makeSignal({ isCorrect: false, scoreAwarded: 0, hintsUsedCount: 0, questionType: 'mcq', sessionId: 30, createdAt: '2026-12-18T08:00:00Z' }),
    makeSignal({ isCorrect: false, scoreAwarded: 0, hintsUsedCount: 0, questionType: 'fill_blank', sessionId: 30, createdAt: '2026-12-18T08:05:00Z' }),
    makeSignal({ isCorrect: false, scoreAwarded: 0, hintsUsedCount: 0, questionType: 'error_spotting', sessionId: 31, createdAt: '2026-12-20T10:00:00Z' }),
    makeSignal({ isCorrect: false, scoreAwarded: 0, hintsUsedCount: 0, questionType: 'true_false', sessionId: 31, createdAt: '2026-12-20T10:05:00Z' }),
  ];

  const correctUnassisted: AdaptiveResponseSignal[] = wrongUnassisted.map((r) => ({
    ...r,
    isCorrect: true,
    scoreAwarded: 100,
  }));

  const wrongMetrics = calculateSkillMasteryMetrics({
    responses: wrongUnassisted,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });

  const correctMetrics = calculateSkillMasteryMetrics({
    responses: correctUnassisted,
    criteria: STANDARD_CRITERIA,
    previousStatus: 'in_progress',
    verificationSessionPassed: false,
  });

  // Correct unassisted gets full 15% weight -> 100; wrong unassisted gets 0% of the 15% weight -> 85
  assert.equal(correctMetrics.confidenceLevel, 100);
  assert.equal(wrongMetrics.confidenceLevel, 85);
  assert.equal(correctMetrics.confidenceLevel - wrongMetrics.confidenceLevel, 15);
});

test('Final Polish (Items 6 & 8): Arabic count grammar helpers and Rawafed track labels match specification', () => {
  assert.equal(formatArabicStudentsCount(0), 'لا يوجد طلاب مسكَّنون بعد');
  assert.equal(formatArabicStudentsCount(1), 'طالب واحد');
  assert.equal(formatArabicStudentsCount(2), 'طالبان');
  assert.equal(formatArabicStudentsCount(5), '5 طلاب');
  assert.equal(formatArabicStudentsCount(12), '12 طالبًا');

  assert.equal(formatArabicClassroomsCount(0), 'لا توجد فصول');
  assert.equal(formatArabicClassroomsCount(1), 'فصل واحد');
  assert.equal(formatArabicClassroomsCount(2), 'فصلان');
  assert.equal(formatArabicClassroomsCount(4), '4 فصول');
  assert.equal(formatArabicClassroomsCount(11), '11 فصلًا');

  assert.equal(
    TRACK_LABELS.linguistic_foundations.labelAr,
    'بناء الملكات اللغوية (شبيهات المتون)'
  );
  assert.equal(
    TRACK_LABELS.graded_grammar.labelAr,
    'النحو المتدرّج (3 مستويات: تأسيسي، متوسط، متقدم)'
  );
});
