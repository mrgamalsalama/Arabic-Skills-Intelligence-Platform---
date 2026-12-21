import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARABIC_MORPHOLOGY_CATALOG,
  buildMorphologicalLetterBreakdown,
  evaluateMorphologyAttempt,
} from '../src/shared/arabicMorphology.ts';
import {
  evaluateEarlyWarningSignals,
  type StudentTelemetryInput,
} from '../src/shared/earlyWarning.ts';

test('Stage 3 Arabic Morphology Engine: grades root, pattern, and augmentation letters accurately', () => {
  const ex = ARABIC_MORPHOLOGY_CATALOG.find((e) => e.id === 'MORPH-13'); // استعمل -> ع م ل / استفعل / ا س ت
  assert.ok(ex, 'MORPH-13 should exist in morphology catalog');

  const perfect = evaluateMorphologyAttempt({
    exercise: ex,
    submittedRoot: 'ع م ل',
    submittedPattern: 'استفعل',
    submittedExtraLetters: ['ا', 'س', 'ت'],
  });
  assert.equal(perfect.scorePercent, 100);
  assert.equal(perfect.isRootCorrect, true);
  assert.equal(perfect.isPatternCorrect, true);
  assert.equal(perfect.isExtraLettersCorrect, true);

  const partial = evaluateMorphologyAttempt({
    exercise: ex,
    submittedRoot: 'عمل',
    submittedPattern: 'افتعل',
    submittedExtraLetters: ['ا', 'ت'],
  });
  assert.equal(partial.scorePercent, 40);
  assert.equal(partial.isRootCorrect, true);
  assert.equal(partial.isPatternCorrect, false);
  assert.equal(partial.isExtraLettersCorrect, false);
});

test('Stage 3 Morphological Letter Breakdown: maps root slots (ف ع ل) and extra letters cleanly', () => {
  const breakdown = buildMorphologicalLetterBreakdown('مكتوب', ['ك', 'ت', 'ب']);
  assert.equal(breakdown.length, 5);
  assert.equal(breakdown[0].scaleSlotAr, 'زائد'); // م
  assert.equal(breakdown[1].scaleSlotAr, 'ف'); // ك
  assert.equal(breakdown[2].scaleSlotAr, 'ع'); // ت
  assert.equal(breakdown[3].scaleSlotAr, 'زائد'); // و
  assert.equal(breakdown[4].scaleSlotAr, 'ل'); // ب
});

test('Stage 3 Early Warning Radar: triggers repeated error, inactivity, low foundation, and slow struggle alerts deterministically', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const twelveDaysAgo = new Date('2026-12-08T12:00:00Z');
  const yesterday = new Date('2026-12-19T12:00:00Z');

  const students: StudentTelemetryInput[] = [
    {
      studentProfileId: 101,
      studentUserId: 201,
      studentName: 'خالد المنصور',
      classroomId: 10,
      classroomName: 'الصف السادس أ',
      gradeLevel: 6,
      averageMasteryScore: 44,
      foundationNeededCount: 2,
      lowestMasterySkillId: 55,
      lowestMasterySkillTitle: 'الهمزة المتوسطة',
      totalAttempts: 8,
      overallAccuracyPercent: 48,
      lastActivityAt: twelveDaysAgo,
      avgResponseTimeMs: 85_000,
      repeatedErrors: [
        {
          errorType: 'hamza_error',
          occurrences: 5,
          topSkillId: 55,
          topSkillTitle: 'الهمزة المتوسطة',
        },
      ],
    },
    {
      studentProfileId: 102,
      studentUserId: 202,
      studentName: 'سارة العتيبي',
      classroomId: 10,
      classroomName: 'الصف السادس أ',
      gradeLevel: 6,
      averageMasteryScore: 91,
      foundationNeededCount: 0,
      lowestMasterySkillId: 56,
      lowestMasterySkillTitle: 'المبتدأ والخبر',
      totalAttempts: 12,
      overallAccuracyPercent: 92,
      lastActivityAt: yesterday,
      avgResponseTimeMs: 22_000,
      repeatedErrors: [],
    },
  ];

  const alerts = evaluateEarlyWarningSignals({
    students,
    classroomMedianResponseMs: 25_000,
    now,
  });

  // High-performing student should trigger ZERO alerts
  assert.equal(
    alerts.filter((a) => a.studentProfileId === 102).length,
    0,
    'On-track student should have zero early warning alerts'
  );

  // Struggling student should trigger all 4 deterministic alert categories
  const khalidAlerts = alerts.filter((a) => a.studentProfileId === 101);
  assert.equal(khalidAlerts.length, 4);
  assert.ok(khalidAlerts.some((a) => a.alertType === 'repeated_error_pattern' && a.severity === 'critical'));
  assert.ok(khalidAlerts.some((a) => a.alertType === 'inactivity_drop'));
  assert.ok(khalidAlerts.some((a) => a.alertType === 'mastery_low_foundation' && a.severity === 'critical'));
  assert.ok(khalidAlerts.some((a) => a.alertType === 'slow_response_struggle'));
  assert.equal(khalidAlerts[0].severity, 'critical', 'Critical alerts should sort first');
});
