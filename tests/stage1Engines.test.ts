import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRootCauseDiagnosticReport,
  pickNextAdaptiveStep,
  type AdaptiveAnswerHistoryEntry,
  type AdaptivePrerequisiteEdge,
  type AdaptiveSkillNode,
} from '../src/shared/adaptiveDiagnostic.ts';
import {
  classifyArabicWordMismatch,
  evaluateArabicDictation,
  validateAudioUploadPayload,
} from '../src/shared/arabicDictation.ts';

const SAMPLE_SKILLS: AdaptiveSkillNode[] = [
  { id: 1, skillCode: 'GR-MUB-01', title: 'تحديد المبتدأ والخبر', subjectCode: 'GR', subjectNameAr: 'النحو', minGrade: 4, maxGrade: 9 },
  { id: 2, skillCode: 'GR-INA-01', title: 'دخول إنّ وأخواتها على الجملة الاسمية', subjectCode: 'GR', subjectNameAr: 'النحو', minGrade: 5, maxGrade: 9 },
  { id: 3, skillCode: 'GR-INA-02', title: 'إعراب اسم إنّ وخبرها', subjectCode: 'GR', subjectNameAr: 'النحو', minGrade: 5, maxGrade: 9 },
  { id: 4, skillCode: 'SP-WQ-01', title: 'همزة الوصل والقطع', subjectCode: 'SP', subjectNameAr: 'الإملاء', minGrade: 4, maxGrade: 9 },
];

const SAMPLE_EDGES: AdaptivePrerequisiteEdge[] = [
  { skillId: 2, prerequisiteSkillId: 1, strength: 'required' },
  { skillId: 3, prerequisiteSkillId: 2, strength: 'required' },
];

test('Stage 1 Adaptive Diagnostic: backtracks along DAG prerequisites on incorrect answer and isolates root cause', () => {
  const available = new Set([1, 2, 3, 4]);

  // Step 1: initial pick chooses a skill that has prerequisites
  const step1 = pickNextAdaptiveStep({
    allSkills: SAMPLE_SKILLS,
    edges: SAMPLE_EDGES,
    availableSkillIds: available,
    history: [],
    pendingBacktrackQueue: [],
  });
  assert.equal(step1.shouldFinish, false);
  assert.equal(step1.nextSkillId, 2);
  assert.equal(step1.probeReason, 'initial');

  // Student fails skill 2 -> engine must backtrack to prerequisite skill 1
  const historyAfterFail1: AdaptiveAnswerHistoryEntry[] = [
    {
      stepNumber: 1,
      questionId: 101,
      skillId: 2,
      skillCode: 'GR-INA-01',
      skillTitle: 'دخول إنّ وأخواتها على الجملة الاسمية',
      subjectCode: 'GR',
      difficultyLevel: 2,
      isCorrect: false,
      probeReason: 'initial',
      triggeredBySkillId: null,
      depth: 0,
    },
  ];

  const step2 = pickNextAdaptiveStep({
    allSkills: SAMPLE_SKILLS,
    edges: SAMPLE_EDGES,
    availableSkillIds: available,
    history: historyAfterFail1,
    pendingBacktrackQueue: step1.updatedQueue,
  });
  assert.equal(step2.shouldFinish, false);
  assert.equal(step2.nextSkillId, 1);
  assert.equal(step2.probeReason, 'root_cause_backtrack');
  assert.equal(step2.triggeredBySkillId, 2);
  assert.equal(step2.depth, 1);

  // Student also fails prerequisite skill 1 -> report identifies skill 1 as critical root cause for skill 2
  const fullHistory: AdaptiveAnswerHistoryEntry[] = [
    ...historyAfterFail1,
    {
      stepNumber: 2,
      questionId: 102,
      skillId: 1,
      skillCode: 'GR-MUB-01',
      skillTitle: 'تحديد المبتدأ والخبر',
      subjectCode: 'GR',
      difficultyLevel: 2,
      isCorrect: false,
      probeReason: 'root_cause_backtrack',
      triggeredBySkillId: 2,
      depth: 1,
    },
    {
      stepNumber: 3,
      questionId: 103,
      skillId: 4,
      skillCode: 'SP-WQ-01',
      skillTitle: 'همزة الوصل والقطع',
      subjectCode: 'SP',
      difficultyLevel: 1,
      isCorrect: true,
      probeReason: 'breadth',
      triggeredBySkillId: null,
      depth: 0,
    },
  ];

  const report = computeRootCauseDiagnosticReport({
    allSkills: SAMPLE_SKILLS,
    edges: SAMPLE_EDGES,
    history: fullHistory,
  });

  assert.equal(report.totalQuestions, 3);
  assert.equal(report.correctCount, 1);
  assert.equal(report.rootCauseGaps.length, 1);
  assert.equal(report.rootCauseGaps[0].rootSkillCode, 'GR-MUB-01');
  assert.equal(report.rootCauseGaps[0].targetSkillCode, 'GR-INA-01');
  assert.equal(report.rootCauseGaps[0].severity, 'critical');
  assert.deepEqual(report.rootCauseGaps[0].chainCodes, ['GR-MUB-01', 'GR-INA-01']);
  // Remediation plan puts root prerequisite BEFORE dependent target
  assert.equal(report.remediationPlan[0].skillCode, 'GR-MUB-01');
  assert.equal(report.remediationPlan[0].isRootCause, true);
  assert.equal(report.remediationPlan[1].skillCode, 'GR-INA-01');
});

test('Stage 1 Adaptive Diagnostic: escalates to dependent skill when student answers correctly', () => {
  const available = new Set([1, 2, 3, 4]);
  const history: AdaptiveAnswerHistoryEntry[] = [
    {
      stepNumber: 1,
      questionId: 201,
      skillId: 2,
      skillCode: 'GR-INA-01',
      skillTitle: 'دخول إنّ وأخواتها على الجملة الاسمية',
      subjectCode: 'GR',
      difficultyLevel: 2,
      isCorrect: true,
      probeReason: 'initial',
      triggeredBySkillId: null,
      depth: 0,
    },
  ];

  const next = pickNextAdaptiveStep({
    allSkills: SAMPLE_SKILLS,
    edges: SAMPLE_EDGES,
    availableSkillIds: available,
    history,
    pendingBacktrackQueue: [],
  });

  assert.equal(next.shouldFinish, false);
  assert.equal(next.nextSkillId, 3);
  assert.equal(next.probeReason, 'escalate');
  assert.equal(next.targetDifficulty, 3);
});

test('Stage 1 Arabic Orthographic Classifier: detects hamza, taa marbuta, alif layyina, and tanween accurately', () => {
  assert.equal(classifyArabicWordMismatch('أَكْرَمَ', 'اكرم'), 'hamza_wasl_qata');
  assert.equal(classifyArabicWordMismatch('اسْتَخْرَجَ', 'إستخرج'), 'hamza_wasl_qata');
  assert.equal(classifyArabicWordMismatch('الْمَدْرَسَةُ', 'المدرسه'), 'taa_marbuta_haa');
  assert.equal(classifyArabicWordMismatch('مَضَى', 'مضا'), 'alif_layyina');
  assert.equal(classifyArabicWordMismatch('شَاطِئُ', 'شاطي'), 'hamza_medial_final');
  assert.equal(classifyArabicWordMismatch('كِتَابًا', 'كتابن'), 'tanween_noon');
  // Exact word without diacritics is accepted cleanly
  assert.equal(classifyArabicWordMismatch('الْمَدْرَسَةُ', 'المدرسة'), null);
});

test('Stage 1 Arabic Dictation Evaluation: aligns sentences, calculates accuracy, and groups rule feedback', () => {
  const target = 'أَكْرَمَ الطَّالِبُ الضَّيْفَ فِي الْمَدْرَسَةِ وَمَضَى كِتَابًا.';
  const student = 'اكرم الطالب الضيف في المدرسه ومضا كتابن';

  const result = evaluateArabicDictation(target, student);
  assert.equal(result.totalExpectedWords, 7);
  assert.equal(result.matchedWordsCount, 3); // الطالب، الضيف، في
  assert.equal(result.accuracyPercent, 43);

  const categories = new Set(result.errorSummary.map((e) => e.category));
  assert.ok(categories.has('hamza_wasl_qata'));
  assert.ok(categories.has('taa_marbuta_haa'));
  assert.ok(categories.has('alif_layyina'));
  assert.ok(categories.has('tanween_noon'));

  const perfect = evaluateArabicDictation('كتب الطالب الدرس الجميل', 'كتب الطالب الدرس الجميل');
  assert.equal(perfect.accuracyPercent, 100);
  assert.equal(perfect.errorSummary.length, 0);
});

test('Stage 1 Audio Upload Security Validator: allows valid WAV/MP3 and blocks spoofed or oversized files', () => {
  // Valid minimal WAV header (RIFF....WAVE)
  const wavBuf = Buffer.alloc(64);
  wavBuf.write('RIFF', 0, 'ascii');
  wavBuf.write('WAVE', 8, 'ascii');
  const validWav = validateAudioUploadPayload({
    mimeType: 'audio/wav',
    base64Data: wavBuf.toString('base64'),
  });
  assert.equal(validWav.ok, true);

  // Spoofed executable/HTML disguised as audio/mpeg
  const fakePayload = Buffer.from('<script>alert(1)</script>hello world').toString('base64');
  const spoofed = validateAudioUploadPayload({
    mimeType: 'audio/mpeg',
    base64Data: fakePayload,
  });
  assert.equal(spoofed.ok, false);

  // Disallowed MIME type
  const badMime = validateAudioUploadPayload({
    mimeType: 'text/html',
    base64Data: wavBuf.toString('base64'),
  });
  assert.equal(badMime.ok, false);
});
