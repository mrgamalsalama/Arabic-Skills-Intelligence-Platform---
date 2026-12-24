import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORAL_FLUENCY_PASSAGES,
  ORF_STAGE_BENCHMARKS,
  evaluateArabicOralReading,
  normalizeArabicWordForOrf,
} from '../src/shared/oralFluency.ts';
import {
  buildLongitudinalWritingPortfolio,
  type WritingPortfolioSubmissionInput,
} from '../src/shared/writingPortfolio.ts';
import {
  buildTailoredHomeMicroActivities,
  computeIsoWeekKey,
} from '../src/shared/parentHomeActivities.ts';

// ============================================================================
// Pillar 1: Oral Reading Fluency (ORF / WCPM)
// ============================================================================

test('ORF passage library covers all 4 grade bands with vocalized passages and word counts', () => {
  assert.equal(ORAL_FLUENCY_PASSAGES.length, 8);
  const bands = new Set(ORAL_FLUENCY_PASSAGES.map((p) => p.gradeBand));
  assert.deepEqual([...bands].sort(), ['1-3', '10-12', '4-6', '7-9']);
  for (const passage of ORAL_FLUENCY_PASSAGES) {
    assert.ok(passage.wordCount >= 30, `Passage ${passage.passageCode} should have >= 30 words`);
    assert.equal(passage.benchmarkWcpm, ORF_STAGE_BENCHMARKS[passage.gradeBand].benchmarkWcpm);
  }
});

test('normalizeArabicWordForOrf strips diacritics and normalizes hamza/taa-marbuta/alif-maqsura fairly', () => {
  assert.equal(normalizeArabicWordForOrf('المَدرَسَةِ'), normalizeArabicWordForOrf('المدرسه'));
  assert.equal(normalizeArabicWordForOrf('إِلَى'), normalizeArabicWordForOrf('الي'));
  assert.equal(normalizeArabicWordForOrf('أَشِعَّةُ'), normalizeArabicWordForOrf('اشعه'));
});

test('evaluateArabicOralReading computes exact WCPM, 100% accuracy, and above_benchmark for fluent unvocalized transcript', () => {
  const passage = ORAL_FLUENCY_PASSAGES.find((p) => p.passageCode === 'ORF-13-01');
  assert.ok(passage);

  // Strip diacritics to simulate clean STT output
  const unvocalizedTranscript = passage.vocalizedTextAr.replace(
    /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g,
    ''
  );

  // 30 seconds -> double the word count per minute (> 75 stretchWcpm for 1-3)
  const result = evaluateArabicOralReading({
    targetText: passage.vocalizedTextAr,
    transcriptText: unvocalizedTranscript,
    durationSeconds: 30,
    gradeBand: '1-3',
  });

  assert.equal(result.wordCount, passage.wordCount);
  assert.equal(result.wordsCorrect, passage.wordCount);
  assert.equal(result.omittedCount, 0);
  assert.equal(result.substitutedCount, 0);
  assert.equal(result.accuracyPct, 100);
  assert.equal(result.wcpm, Math.round(passage.wordCount / 0.5));
  assert.equal(result.benchmarkStatus, 'above_benchmark');
});

test('evaluateArabicOralReading detects substitutions and omissions and classifies needs_support accurately', () => {
  const result = evaluateArabicOralReading({
    targetText: 'ذَهَبَ طارِقٌ إِلَى المَدرَسَةِ صَباحًا مَعَ أُختِهِ نُورَةَ',
    transcriptText: 'ذهب خالد الى المدرسه مع نوره',
    durationSeconds: 60,
    gradeBand: '4-6',
  });

  assert.equal(result.wordCount, 8);
  assert.equal(result.wordsCorrect, 5);
  assert.equal(result.substitutedCount, 1); // طارق -> خالد
  assert.equal(result.omittedCount, 2); // صباحا, أخته
  assert.equal(result.accuracyPct, 63);
  assert.equal(result.wcpm, 5);
  assert.equal(result.benchmarkStatus, 'needs_support');

  const subTok = result.alignment.find((t) => t.status === 'substituted');
  assert.ok(subTok);
  assert.equal(subTok.spokenWord, 'خالد');
});

// ============================================================================
// Pillar 2: Longitudinal Writing Portfolio
// ============================================================================

test('buildLongitudinalWritingPortfolio handles empty submissions cleanly', () => {
  const portfolio = buildLongitudinalWritingPortfolio({
    studentName: 'سارة العتيبي',
    gradeLevel: 6,
    submissions: [],
  });

  assert.equal(portfolio.totalSubmissions, 0);
  assert.equal(portfolio.latestScore, null);
  assert.equal(portfolio.scoreGrowthDelta, null);
  assert.equal(portfolio.comparisonPair, null);
  assert.equal(portfolio.timeline.length, 0);
});

test('buildLongitudinalWritingPortfolio sorts chronologically, computes growth deltas, 5-criterion trajectories, and before/after pair', () => {
  const submissions: WritingPortfolioSubmissionInput[] = [
    // Deliberately out of order to verify chronological sorting
    {
      id: 202,
      promptTitle: 'رسالة إقناعية حول القراءة اليومية',
      genreLabelAr: 'نص إقناعي',
      draftText: 'القراءة نافذة المعرفة، لذلك أنصح زملائي بتخصيص عشر دقائق يوميًا للقراءة الهادفة.',
      wordCount: 92,
      lexicalDiversityPct: 78,
      status: 'approved',
      effectiveScore: 88,
      criteriaScores: {
        ideas_relevance: 19,
        organization_cohesion: 18,
        grammar_accuracy: 17,
        spelling_punctuation: 16,
        vocabulary_style: 18,
      },
      teacherFeedbackAr: 'تطوّر ممتاز في توظيف أدوات الربط وتنظيم الفقرة.',
      createdAt: '2026-03-15T10:00:00.000Z',
    },
    {
      id: 101,
      promptTitle: 'وصف حديقة الحي',
      genreLabelAr: 'نص وصفي',
      draftText: 'الحديقة جميلة وفيها أشجار كثيرة وأزهار ملونة.',
      wordCount: 54,
      lexicalDiversityPct: 62,
      status: 'approved',
      effectiveScore: 71,
      criteriaScores: {
        ideas_relevance: 15,
        organization_cohesion: 13,
        grammar_accuracy: 15,
        spelling_punctuation: 14,
        vocabulary_style: 14,
      },
      teacherFeedbackAr: 'بداية جيدة، استخدم أدوات ربط أكثر.',
      createdAt: '2026-01-20T09:00:00.000Z',
    },
  ];

  const portfolio = buildLongitudinalWritingPortfolio({
    studentName: 'عمر الشهري',
    gradeLevel: 7,
    submissions,
  });

  assert.equal(portfolio.totalSubmissions, 2);
  assert.equal(portfolio.approvedSubmissionsCount, 2);
  assert.equal(portfolio.firstScore, 71);
  assert.equal(portfolio.latestScore, 88);
  assert.equal(portfolio.scoreGrowthDelta, 17);
  assert.equal(portfolio.wordCountGrowthDelta, 38);
  assert.equal(portfolio.averageScore, 80);
  assert.equal(portfolio.timeline[0].submissionId, 101);
  assert.equal(portfolio.timeline[1].submissionId, 202);
  assert.equal(portfolio.criterionTrajectories.length, 5);

  const orgCrit = portfolio.criterionTrajectories.find((c) => c.key === 'organization_cohesion');
  assert.ok(orgCrit);
  assert.equal(orgCrit.firstScore, 13);
  assert.equal(orgCrit.latestScore, 18);
  assert.equal(orgCrit.delta, 5);

  assert.equal(portfolio.strongestCriterionAr, 'وضوح الفكرة واستيفاء الموضوع');
  assert.equal(portfolio.primaryGrowthAreaAr, 'الدقة الإملائية وعلامات الترقيم');
  assert.ok(portfolio.comparisonPair);
  assert.equal(portfolio.comparisonPair.first.id, 101);
  assert.equal(portfolio.comparisonPair.latest.id, 202);
});

// ============================================================================
// Pillar 3: Parent Actionable 10-Min Home Micro-Activities
// ============================================================================

test('computeIsoWeekKey produces valid ISO week key and Arabic week label', () => {
  const { weekKey, weekLabelAr } = computeIsoWeekKey(new Date('2026-03-18T12:00:00.000Z'));
  assert.match(weekKey, /^\d{4}-W\d{2}$/);
  assert.ok(weekLabelAr.startsWith('أسبوع '));
});

test('buildTailoredHomeMicroActivities prioritizes ORF support and weakest skills without duplicating domains', () => {
  const activities = buildTailoredHomeMicroActivities({
    gradeLevel: 3,
    weakestSkills: [
      { subjectCode: 'SP', skillTitle: 'التاء المربوطة والمفتوحة' },
      { subjectCode: 'SP', skillTitle: 'الهمزة المتوسطة' }, // duplicate domain should be skipped
      { subjectCode: 'GR', skillTitle: 'الجملة الاسمية والفعلية' },
    ],
    latestOrfNeedsSupport: true,
  });

  assert.equal(activities.length, 3);
  assert.deepEqual(
    activities.map((a) => a.domainCode),
    ['RD', 'SP', 'GR']
  );
  // Early-stage (grade 3) prompt should contain elementary spelling words
  assert.ok(activities[1].readyPromptsAr[0].includes('مَدرَسَة'));
});

test('buildTailoredHomeMicroActivities adapts ready prompts for upper grades and fills 3 fallback activities when gaps are empty', () => {
  const activities = buildTailoredHomeMicroActivities({
    gradeLevel: 9,
    weakestSkills: [],
    masarReadySkillTitles: ['تحليل الحجج والأدلة في النصوص المعلوماتية'],
    latestOrfNeedsSupport: false,
  });

  assert.equal(activities.length, 3);
  assert.equal(activities[0].domainCode, 'RD');
  assert.equal(activities[0].targetSkillTitleAr, 'تحليل الحجج والأدلة في النصوص المعلوماتية');
  // Upper-stage (grade 9) spelling prompt should contain advanced hamza words
  assert.ok(activities[1].readyPromptsAr[0].includes('مُؤمِن'));
});
