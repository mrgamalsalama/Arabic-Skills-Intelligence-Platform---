import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleExamFromBlueprint,
  buildDifferentiatedGroups,
  buildParentWeeklyDigest,
  computeWeeklyChallengeRankings,
  validateCognitiveDistribution,
  type ExamQuestionCandidate,
} from '../src/shared/growthAndExams.ts';

test('Differentiated Grouping Engine clusters students by weakest gap skill and separates enrichment students', () => {
  const groups = buildDifferentiatedGroups({
    students: [
      {
        studentId: 1,
        fullName: 'أحمد سعيد',
        gradeLevel: 6,
        averageMasteryScore: 45,
        weakestSkill: {
          skillId: 101,
          skillCode: 'GR-FA-05',
          skillTitle: 'الفاعل ضمير مستتر',
          unitTitle: 'وحدة الفاعل',
          masteryScore: 40,
          dominantErrorType: 'inference_error',
        },
        activeRemediationCount: 0,
      },
      {
        studentId: 2,
        fullName: 'سارة خالد',
        gradeLevel: 6,
        averageMasteryScore: 55,
        weakestSkill: {
          skillId: 101,
          skillCode: 'GR-FA-05',
          skillTitle: 'الفاعل ضمير مستتر',
          unitTitle: 'وحدة الفاعل',
          masteryScore: 52,
          dominantErrorType: 'inference_error',
        },
        activeRemediationCount: 0,
      },
      {
        studentId: 3,
        fullName: 'عمر ناصر',
        gradeLevel: 6,
        averageMasteryScore: 72,
        weakestSkill: {
          skillId: 202,
          skillCode: 'SP-HM-02',
          skillTitle: 'الهمزة المتوسطة على واو',
          unitTitle: 'وحدة الهمزة المتوسطة',
          masteryScore: 70,
          dominantErrorType: 'orthographic_linguistic_error',
        },
        activeRemediationCount: 0,
      },
      {
        studentId: 4,
        fullName: 'ليلى فهد',
        gradeLevel: 6,
        averageMasteryScore: 95,
        weakestSkill: null,
        activeRemediationCount: 0,
      },
    ],
    fallbackRemediationSkill: {
      skillId: 100,
      skillCode: 'GR-KL-01',
      skillTitle: 'أقسام الكلمة',
      unitTitle: 'وحدة أقسام الكلمة',
    },
    fallbackEnrichmentSkill: {
      skillId: 300,
      skillCode: 'RH-BY-01',
      skillTitle: 'التشبيه البليغ',
      unitTitle: 'وحدة علم البيان',
    },
  });

  assert.equal(groups.length, 3);
  assert.equal(groups[0].groupType, 'remediation');
  assert.equal(groups[0].targetSkillId, 101);
  assert.equal(groups[0].students.length, 2);
  assert.equal(groups[0].dominantErrorType, 'inference_error');

  assert.equal(groups[1].groupType, 'reinforcement');
  assert.equal(groups[1].targetSkillId, 202);
  assert.equal(groups[1].students.length, 1);

  assert.equal(groups[2].groupType, 'enrichment');
  assert.equal(groups[2].targetSkillId, 300);
  assert.equal(groups[2].students[0].studentId, 4);
});

test('Table-of-Specifications Exam Blueprint Engine balances units & cognitive levels without duplicates', () => {
  assert.equal(
    validateCognitiveDistribution({ recallComprehensionPct: 40, applicationPct: 40, analysisPct: 20 }),
    true
  );
  assert.equal(
    validateCognitiveDistribution({ recallComprehensionPct: 50, applicationPct: 40, analysisPct: 20 }),
    false
  );

  const pool: ExamQuestionCandidate[] = [];
  const levels = ['comprehension', 'application', 'analysis'];
  let idCounter = 1;
  for (const unit of [
    { code: 'GR-UNIT-FAIL', title: 'وحدة الفاعل', subj: 'GR' },
    { code: 'SP-UNIT-HAMZA', title: 'وحدة الهمزة المتوسطة', subj: 'SP' },
  ]) {
    for (let s = 1; s <= 6; s += 1) {
      for (const lv of levels) {
        pool.push({
          id: idCounter++,
          unitCode: unit.code,
          unitTitle: unit.title,
          subjectCode: unit.subj,
          skillId: unit.code === 'GR-UNIT-FAIL' ? s : 100 + s,
          skillTitle: `مهارة ${s}`,
          microSkillTag: `م-${s}`,
          cognitiveLevel: lv,
          difficultyLevel: lv === 'analysis' ? 3 : 2,
          questionType: 'mcq',
          questionText: `سؤال تجريبي رقم ${idCounter}`,
        });
      }
    }
  }

  const result = assembleExamFromBlueprint({
    selectedUnitCodes: ['GR-UNIT-FAIL', 'SP-UNIT-HAMZA'],
    questionPool: pool,
    totalQuestions: 10,
    marksPerQuestion: 2,
    cognitiveDistribution: {
      recallComprehensionPct: 40,
      applicationPct: 40,
      analysisPct: 20,
    },
  });

  assert.equal(result.selectedQuestionIds.length, 10);
  assert.equal(new Set(result.selectedQuestionIds).size, 10);
  assert.equal(result.summary.totalMarks, 20);
  assert.equal(result.summary.actualRecallCount, 4);
  assert.equal(result.summary.actualApplicationCount, 4);
  assert.equal(result.summary.actualAnalysisCount, 2);
  assert.equal(result.blueprintRows.length, 2);
  assert.equal(result.blueprintRows[0].totalQuestions, 5);
  assert.equal(result.blueprintRows[1].totalQuestions, 5);
  assert.equal(result.blueprintRows[0].weightPct + result.blueprintRows[1].weightPct, 100);
});

test('Weekly Mastery Challenge Engine ranks 3 fair categories independently and returns personal standing', () => {
  const challenge = computeWeeklyChallengeRankings({
    currentStudentId: 2,
    students: [
      {
        studentId: 1,
        displayName: 'خالد المنصور',
        gradeLevel: 6,
        classroomName: 'السادس أ',
        thisWeekResponses: 12,
        thisWeekCorrect: 12,
        thisWeekVerifiedSkills: 3,
        thisWeekLabSolved: 4,
        thisWeekSpacedReviewsPassed: 1,
        thisWeekActiveDays: 4,
        prevWeekAccuracyPct: 95, // already high -> modest delta
        prevWeekVerifiedSkills: 3,
      },
      {
        studentId: 2,
        displayName: 'يوسف الحربي',
        gradeLevel: 6,
        classroomName: 'السادس أ',
        thisWeekResponses: 10,
        thisWeekCorrect: 9,
        thisWeekVerifiedSkills: 2,
        thisWeekLabSolved: 1,
        thisWeekSpacedReviewsPassed: 0,
        thisWeekActiveDays: 3,
        prevWeekAccuracyPct: 40, // huge +50% jump!
        prevWeekVerifiedSkills: 0,
      },
      {
        studentId: 3,
        displayName: 'نورة القحطاني',
        gradeLevel: 6,
        classroomName: 'السادس أ',
        thisWeekResponses: 8,
        thisWeekCorrect: 7,
        thisWeekVerifiedSkills: 1,
        thisWeekLabSolved: 1,
        thisWeekSpacedReviewsPassed: 4, // retention champion!
        thisWeekActiveDays: 6,
        prevWeekAccuracyPct: 80,
        prevWeekVerifiedSkills: 1,
      },
    ],
  });

  // Fair separation: different students lead each category!
  assert.equal(challenge.mostImproved[0].studentId, 2);
  assert.equal(challenge.topVerifiedMastery[0].studentId, 1);
  assert.equal(challenge.retentionChampions[0].studentId, 3);

  assert.equal(challenge.myStanding.improvementRank, 1);
  assert.equal(challenge.myStanding.nextActionTarget, 'spaced_rep');
  assert.ok(challenge.myStanding.nextStepHintAr.includes('التكرار المتباعد'));
});

test('Parent Weekly Digest Engine generates week-over-week deltas and a 10-minute tailored home plan', () => {
  const digest = buildParentWeeklyDigest(
    {
      studentName: 'يوسف',
      gradeLevel: 5,
      thisWeekAnswered: 18,
      lastWeekAnswered: 10,
      thisWeekAccuracyPct: 84,
      lastWeekAccuracyPct: 72,
      thisWeekVerifiedTitles: ['الفاعل اسم ظاهر', 'الفاعل مرفوع'],
      thisWeekSpacedReviewsPassed: 2,
      thisWeekLabSolved: 3,
      activeDaysThisWeek: 4,
      priorityGap: {
        skillTitle: 'الهمزة المتوسطة على نبرة',
        unitTitle: 'وحدة الهمزة المتوسطة',
        subjectCode: 'SP',
        masteryScore: 55,
        dominantErrorType: 'orthographic_linguistic_error',
      },
      upcomingDueReviewsCount: 1,
    },
    new Date('2026-12-19T12:00:00.000Z')
  );

  assert.equal(digest.metrics.answeredDelta, 8);
  assert.equal(digest.metrics.accuracyDeltaPct, 12);
  assert.equal(digest.metrics.thisWeekVerifiedCount, 2);
  assert.equal(digest.tenMinutePlan.length, 3);
  const totalMinutes = digest.tenMinutePlan.reduce((acc, s) => acc + s.durationMinutes, 0);
  assert.equal(totalMinutes, 10);
  assert.ok(digest.tenMinutePlan[0].titleAr.includes('الهمزة المتوسطة على نبرة'));
});
