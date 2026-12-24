import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MASAR_AUDIO_MAX_PLAYS,
  MASAR_INVALIDATION_CATEGORY_LABELS,
  MASAR_PASSAGE_COGNITIVE_LABELS,
  MASAR_PASSAGE_FRAMEWORK_LABELS,
  MASAR_PRESCRIPTION_TIER_META,
  MASAR_SCALE_MAX,
  MASAR_SCALE_MIN,
  MASAR_STAGE_BLUEPRINTS,
  buildMasarQuestionAudioMeta,
  calibrateQuestionMasarScale,
  classifyMasarAchievementBand,
  computeEmpiricalMasarItemCalibration,
  computeMasarGoalProjection,
  computeMasarPercentile,
  countMasarArabicWords,
  getGradeNorm,
  getMasarEffectiveDomainWeights,
  getMasarGradeEnvelope,
  getMasarStageBlueprint,
  getMasarStageKey,
  isMasarQuestionAudioEligible,
  mapSubjectToMasarDomain,
  masarRaschProbability,
  orderMasarDomainsByBlueprintDeficit,
  sanitizeMasarArabicSpeechText,
  updateMasarAbilityEstimate,
} from '../src/shared/masar.ts';

test('Masar Vertical Scale Norms: strictly monotonic across Grades 1-12 and Fall -> Winter -> Spring', () => {
  for (let grade = 1; grade <= 12; grade += 1) {
    const fall = getGradeNorm(grade, 'fall');
    const winter = getGradeNorm(grade, 'winter');
    const spring = getGradeNorm(grade, 'spring');

    assert.ok(fall.termMean >= MASAR_SCALE_MIN && spring.termMean <= MASAR_SCALE_MAX);
    assert.ok(
      fall.termMean < winter.termMean && winter.termMean < spring.termMean,
      `Grade ${grade} seasonal norms must increase from fall to spring`
    );

    if (grade > 1) {
      const prevFall = getGradeNorm(grade - 1, 'fall');
      assert.ok(
        fall.termMean > prevFall.termMean,
        `Grade ${grade} fall mean must exceed Grade ${grade - 1}`
      );
    }
  }
});

test('Masar Developmental Guardrails: enforce strict age-appropriateness across grades', () => {
  const grade2Env = getMasarGradeEnvelope(2, 175);
  assert.deepEqual(grade2Env.hardAllowedGradeBands, ['1-3']);
  assert.ok(grade2Env.excludedSubjectCodes.includes('RH'));
  assert.ok(grade2Env.excludedSubjectCodes.includes('MO'));
  assert.equal(grade2Env.allowUpwardStretch, false);

  const grade4Env = getMasarGradeEnvelope(4, 196);
  assert.deepEqual(grade4Env.hardAllowedGradeBands, ['1-3', '4-6']);
  assert.ok(!grade4Env.hardAllowedGradeBands.includes('7-9'));
  assert.ok(!grade4Env.hardAllowedGradeBands.includes('10-12'));

  // Gifted grade 3 student exceeding spring norm + 10 unlocks safe +1 stretch
  const grade3Spring = getGradeNorm(3, 'spring').termMean;
  const grade3Stretched = getMasarGradeEnvelope(3, grade3Spring + 12);
  assert.equal(grade3Stretched.allowUpwardStretch, true);
  assert.ok(grade3Stretched.hardAllowedGradeBands.includes('4-6'));
});

test('Masar IRT / Rasch CAT Engine: updates theta accurately, bounds within 140..260, and shrinks SEM', () => {
  assert.ok(Math.abs(masarRaschProbability(200, 200) - 0.5) < 0.0001);
  assert.ok(masarRaschProbability(214, 200) > 0.7);
  assert.ok(masarRaschProbability(186, 200) < 0.3);

  const afterRight = updateMasarAbilityEstimate({
    currentScale: 195,
    itemScale: 200,
    isCorrect: true,
    answeredCountAfter: 1,
    isRapidGuess: false,
  });
  assert.ok(afterRight.nextScale > 195, 'Correct answer should increase theta estimate');

  const afterWrong = updateMasarAbilityEstimate({
    currentScale: 195,
    itemScale: 190,
    isCorrect: false,
    answeredCountAfter: 1,
    isRapidGuess: false,
  });
  assert.ok(afterWrong.nextScale < 195, 'Wrong answer should decrease theta estimate');

  // SEM shrinks monotonically with answered item count
  const sem1 = updateMasarAbilityEstimate({
    currentScale: 200,
    itemScale: 200,
    isCorrect: true,
    answeredCountAfter: 2,
    isRapidGuess: false,
  }).nextSemTenths;
  const sem20 = updateMasarAbilityEstimate({
    currentScale: 200,
    itemScale: 200,
    isCorrect: true,
    answeredCountAfter: 20,
    isRapidGuess: false,
  }).nextSemTenths;
  assert.ok(sem20 < sem1, 'Standard error of measurement must decrease as items accumulate');

  // Hard bounds
  const upperClamp = updateMasarAbilityEstimate({
    currentScale: MASAR_SCALE_MAX,
    itemScale: MASAR_SCALE_MAX,
    isCorrect: true,
    answeredCountAfter: 1,
    isRapidGuess: false,
  });
  assert.equal(upperClamp.nextScale, MASAR_SCALE_MAX);

  const lowerClamp = updateMasarAbilityEstimate({
    currentScale: MASAR_SCALE_MIN,
    itemScale: MASAR_SCALE_MIN,
    isCorrect: false,
    answeredCountAfter: 1,
    isRapidGuess: false,
  });
  assert.equal(lowerClamp.nextScale, MASAR_SCALE_MIN);
});

test('Masar Percentiles, Achievement Bands, and Heuristic Calibration behave consistently', () => {
  const grade6Norm = getGradeNorm(6, 'winter');
  const medianPct = computeMasarPercentile(grade6Norm.termMean, 6, 'winter');
  assert.ok(medianPct >= 48 && medianPct <= 52, 'Mean score should map near the 50th percentile');

  const highPct = computeMasarPercentile(grade6Norm.termMean + 25, 6, 'winter');
  assert.ok(highPct >= 85);
  assert.equal(classifyMasarAchievementBand(highPct).code, 'high');
  assert.equal(classifyMasarAchievementBand(15).code, 'low');

  const easyItem = calibrateQuestionMasarScale({
    gradeBand: '1-3',
    difficultyLevel: 1,
    questionType: 'mcq',
    skillMinGrade: 1,
    skillMaxGrade: 2,
  });
  const hardItem = calibrateQuestionMasarScale({
    gradeBand: '10-12',
    difficultyLevel: 5,
    questionType: 'error_spotting',
    skillMinGrade: 10,
    skillMaxGrade: 12,
  });
  assert.ok(easyItem >= MASAR_SCALE_MIN && hardItem <= MASAR_SCALE_MAX);
  assert.ok(hardItem - easyItem >= 45, 'High school evaluative item must calibrate well above grade 1 recall item');
});

test('Masar Stage Blueprints & Domain Deficit Ordering balance test composition accurately', () => {
  assert.equal(getMasarStageKey(2), '1-3');
  assert.equal(getMasarStageKey(5), '4-6');
  assert.equal(getMasarStageKey(8), '7-9');
  assert.equal(getMasarStageKey(11), '10-12');
  assert.equal(Object.keys(MASAR_STAGE_BLUEPRINTS).length, 4);

  const earlyBp = getMasarStageBlueprint(2);
  const weights = getMasarEffectiveDomainWeights(2, 'comprehensive');
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(totalWeight - 1) <= 0.01, 'Normalized comprehensive domain weights must sum to ~1.0');
  assert.ok(earlyBp.weights.reading > 0);
  assert.equal(mapSubjectToMasarDomain('RD'), 'reading');
  assert.equal(mapSubjectToMasarDomain('LC'), 'writing_comm');
  assert.equal(mapSubjectToMasarDomain('GR'), 'structures');

  // If reading already has 10 items and structures has 0, structures should be prioritized first
  const ordered = orderMasarDomainsByBlueprintDeficit({
    gradeLevel: 6,
    mode: 'comprehensive',
    targetQuestionCount: 24,
    domainCounts: {
      reading: 10,
      vocabulary: 4,
      structures: 0,
      writing_comm: 3,
    },
  });
  assert.equal(ordered[0], 'structures');
});

test('Masar Empirical Item Recalibration: estimates item difficulty shift and discrimination accurately', () => {
  // Strong students get it right, weak students get it wrong -> positive discrimination
  const observations = [
    ...Array.from({ length: 12 }, () => ({ theta: 220, isCorrect: true })),
    ...Array.from({ length: 12 }, () => ({ theta: 185, isCorrect: false })),
  ];
  const cal = computeEmpiricalMasarItemCalibration({
    heuristicScale: 202,
    observations,
  });
  assert.equal(cal.exposureCount, 24);
  assert.equal(cal.pValuePct, 50);
  assert.ok(cal.discriminationIndex > 40, 'Good item must show strong positive discrimination');
  assert.ok(cal.empiricalScale >= 190 && cal.empiricalScale <= 215);

  const empty = computeEmpiricalMasarItemCalibration({ heuristicScale: 195, observations: [] });
  assert.equal(empty.calibrationStatus, 'heuristic_only');
  assert.equal(empty.effectiveScale, 195);
});

test('Masar Stage A & B Contracts: Invalidation categories, Prescription tiers, and Goal Projection', () => {
  assert.ok(MASAR_INVALIDATION_CATEGORY_LABELS.rapid_guessing.labelAr.length > 5);
  assert.ok(MASAR_INVALIDATION_CATEGORY_LABELS.technical_outage.labelAr.length > 5);
  assert.equal(Object.keys(MASAR_PRESCRIPTION_TIER_META).length, 4);

  const fallGoal = computeMasarGoalProjection({
    gradeLevel: 5,
    sourceTerm: 'fall',
    baselineScore: 192,
  });
  assert.ok(fallGoal.projectedGain >= 4);
  assert.ok(fallGoal.ambitiousTargetScore > fallGoal.projectedTargetScore);
  assert.equal(fallGoal.projectedTargetScore, 192 + fallGoal.projectedGain);

  const winterGoal = computeMasarGoalProjection({
    gradeLevel: 5,
    sourceTerm: 'winter',
    baselineScore: 198,
  });
  assert.ok(
    winterGoal.projectedGain < fallGoal.projectedGain,
    'Mid-year winter projection should be smaller than full-year fall projection'
  );
});

test('Masar Stage C Arabic Audio Read-Aloud: Listening (all grades) & Early Grades (1-3), strictly capped at 2 plays', () => {
  assert.equal(MASAR_AUDIO_MAX_PLAYS, 2);

  // Early grade (Grade 2) gets audio even on Grammar (GR)
  assert.deepEqual(isMasarQuestionAudioEligible({ subjectCode: 'GR', gradeLevel: 2 }), {
    enabled: true,
    reason: 'early_grade_support',
  });

  // Grade 8 does NOT get audio on Grammar (GR)
  assert.deepEqual(isMasarQuestionAudioEligible({ subjectCode: 'GR', gradeLevel: 8 }), {
    enabled: false,
    reason: null,
  });

  // Grade 10 DOES get audio on Listening Comprehension (LC)
  assert.deepEqual(isMasarQuestionAudioEligible({ subjectCode: 'LC', gradeLevel: 10 }), {
    enabled: true,
    reason: 'listening_item',
  });

  // Speech sanitizer turns blanks/punctuation cleanly for Arabic TTS
  const clean = sanitizeMasarArabicSpeechText('أكمل الجملة: ذهب الطالب ___ المدرسة...');
  assert.ok(clean.includes('فراغ'));
  assert.ok(!clean.includes('___'));

  // Remaining plays clamps cleanly at 0 when playCount >= 2
  const metaFresh = buildMasarQuestionAudioMeta({
    subjectCode: 'RD',
    gradeLevel: 2,
    questionText: 'ما الفكرة الرئيسة في النص؟',
    questionType: 'mcq',
    options: [
      { optionKey: 'A', optionText: 'حب القراءة' },
      { optionKey: 'B', optionText: 'السفر البعيد' },
    ],
    playCount: 0,
  });
  assert.equal(metaFresh.enabled, true);
  assert.equal(metaFresh.remainingPlays, 2);
  assert.ok(metaFresh.speechTextAr.includes('حب القراءة'), 'Early grades read options aloud');

  const metaExhausted = buildMasarQuestionAudioMeta({
    subjectCode: 'LC',
    gradeLevel: 9,
    questionText: 'استمع إلى الفقرة ثم أجب.',
    questionType: 'mcq',
    options: [{ optionKey: 'A', optionText: 'خيار أ' }],
    playCount: 2,
  });
  assert.equal(metaExhausted.enabled, true);
  assert.equal(metaExhausted.remainingPlays, 0);
});

test('Masar Stage D Extended Reading Passages: Arabic word counter & PIRLS/PISA metadata integrity', () => {
  assert.equal(countMasarArabicWords('قَرَأَ الطَّالِبُ الكِتَابَ فِي المَكْتَبَةِ صَبَاحًا.'), 6);
  assert.equal(countMasarArabicWords('   '), 0);
  assert.ok(MASAR_PASSAGE_FRAMEWORK_LABELS.PIRLS.includes('PIRLS'));
  assert.ok(MASAR_PASSAGE_FRAMEWORK_LABELS.PISA.includes('PISA'));
  assert.ok(MASAR_PASSAGE_COGNITIVE_LABELS.inferential.labelAr.length > 0);
  assert.ok(MASAR_PASSAGE_COGNITIVE_LABELS.critical_eval.labelAr.length > 0);
});
