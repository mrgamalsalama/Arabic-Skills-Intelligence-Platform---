import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeArabicWritingMetrics,
  computeFinalWritingScore,
  validateAndNormalizeRubricEvaluation,
} from '../src/shared/arabicWriting.ts';
import {
  applyTashkeelMode,
  evaluateReadingAttempt,
  stripAllTashkeel,
  tokenizeSentenceForGlossary,
  type ReadingQuestionDefinition,
} from '../src/shared/arabicReading.ts';

test('Stage 2 Arabic Writing Analyzer: detects connectors, punctuation, lexical diversity, and orthographic flags', () => {
  const sample =
    'القراءةُ مفتاحُ المعرفة، بالإضافة إلى أنها توسّع مدارك الإنسان. لذلك يحرص الطلاب على المطالعة يوميًا؛ غير أن بعضهم يغفل عن التلخيص. لاكن المداومة تصنع الفرق في النهاية.';

  const metrics = analyzeArabicWritingMetrics(sample, { minWords: 15, maxWords: 100 });

  assert.ok(metrics.wordCount >= 22);
  assert.equal(metrics.wordCountStatus, 'on_target');
  assert.ok(metrics.connectorsCount >= 3, 'Should detect at least 3 Arabic discourse connectors');
  assert.equal(metrics.hasTerminalPunctuation, true);
  assert.equal(metrics.hasCommas, true);
  assert.ok(metrics.lexicalDiversityPercent >= 70);
  assert.ok(
    metrics.orthographicFlags.some((f) => f.foundToken === 'لاكن'),
    'Should flag common misspelling لاكن'
  );
});

test('Stage 2 Writing Rubric Validator: clamps scores cleanly and computes authoritative total', () => {
  const normalized = validateAndNormalizeRubricEvaluation({
    criteria: [
      { key: 'ideas_relevance', score: 25, commentAr: 'فكرة ممتازة' },
      { key: 'organization_cohesion', score: 17, commentAr: 'ترابط واضح' },
      { key: 'grammar_accuracy', score: -4, commentAr: 'راجع الإعراب' },
      { key: 'spelling_punctuation', score: 16, commentAr: 'ترقيم جيد' },
      { key: 'vocabulary_style', score: 18, commentAr: 'مفردات فصيحة' },
    ],
    overallSummaryAr: 'نص متماسك بوجه عام.',
    strengthsAr: ['وضوح الفكرة'],
    improvementTipsAr: ['انتبه لعلامات الإعراب'],
    nextSkillRecommendationAr: 'مهارة بناء الجملة الفعلية',
  });

  assert.equal(normalized.criteria.length, 5);
  assert.equal(normalized.criteria[0].score, 20, 'Should clamp score above 20 to 20');
  assert.equal(normalized.criteria[2].score, 0, 'Should clamp negative score to 0');
  assert.equal(normalized.totalScore, 71);

  const finalBand = computeFinalWritingScore({
    ideas_relevance: 18,
    organization_cohesion: 18,
    grammar_accuracy: 17,
    spelling_punctuation: 17,
    vocabulary_style: 18,
  });
  assert.equal(finalBand.totalScore, 88);
  assert.equal(finalBand.tone, 'emerald');
});

test('Stage 2 Progressive Tashkeel Engine: preserves full, smart partial case-endings + shadda, and strips none', () => {
  const vocalized = 'كَتَبَ الطَّالِبُ الدَّرْسَ بِإِتْقَانٍ.';

  assert.equal(applyTashkeelMode(vocalized, 'full'), vocalized);

  const none = applyTashkeelMode(vocalized, 'none');
  assert.equal(none, 'كتب الطالب الدرس بإتقان.');
  assert.equal(stripAllTashkeel(vocalized), none);

  const partial = applyTashkeelMode(vocalized, 'partial');
  // Final-letter case endings must remain intact
  assert.ok(partial.includes('كتبَ'), `Expected final fatha on كتبَ, got: ${partial}`);
  assert.ok(partial.includes('الطّالبُ'), `Expected shadda + final damma on الطّالبُ, got: ${partial}`);
  assert.ok(partial.includes('بإتقانٍ'), `Expected final tanween on بإتقانٍ, got: ${partial}`);
  // Internal medial vowels (like kasra under ب or fatha on ت) should be stripped
  assert.ok(!partial.includes('كَتَ'), `Internal medial vowels should be stripped, got: ${partial}`);
});

test('Stage 2 Contextual Glossary Tokenizer: matches vocabulary terms across full, partial, and unvocalized text', () => {
  const glossary = [
    { term: 'مَدارِك', meaningAr: 'قدرات الفهم والإدراك العقلي.', rootAr: 'د ر ك' },
    { term: 'المُطالَعَة', meaningAr: 'القراءة المتأنية لاكتساب المعرفة.', rootAr: 'ط ل ع' },
  ];

  const sentenceFull = 'تُوَسِّعُ المُطَالَعَةُ مَدَارِكَ الطَّالِبِ.';
  const sentenceNone = applyTashkeelMode(sentenceFull, 'none');

  const tokensFull = tokenizeSentenceForGlossary(sentenceFull, glossary);
  const tokensNone = tokenizeSentenceForGlossary(sentenceNone, glossary);

  assert.ok(
    tokensFull.some((t) => t.glossaryEntry?.term === 'مَدارِك'),
    'Should match glossary term in fully vocalized text'
  );
  assert.ok(
    tokensNone.some((t) => t.glossaryEntry?.term === 'مَدارِك'),
    'Should match glossary term in unvocalized text'
  );
  assert.ok(
    tokensNone.some((t) => t.glossaryEntry?.term === 'المُطالَعَة'),
    'Should match definite glossary term in unvocalized text'
  );
});

test('Stage 2 Reading Comprehension & Evidence Highlighting Evaluator: grades MCQ and text evidence accurately', () => {
  const questions: ReadingQuestionDefinition[] = [
    {
      id: 'q1',
      kind: 'literal',
      prompt: 'ما الفكرة الرئيسة في النص؟',
      options: [
        { key: 'A', text: 'أهمية القراءة' },
        { key: 'B', text: 'تاريخ السفن' },
      ],
      correctKey: 'A',
      explanation: 'النص يتحدث عن أثر القراءة في بناء الوعي.',
    },
    {
      id: 'q2',
      kind: 'evidence_highlight',
      prompt: 'ظلّل الجملة التي تثبت أثر القراءة في تنمية التفكير النقدي.',
      expectedSentenceIds: ['S2'],
      explanation: 'الجملة الثانية تذكر صراحة تنمية التفكير النقدي.',
    },
  ];

  const perfect = evaluateReadingAttempt({
    questions,
    submittedMcqAnswers: { q1: 'A' },
    submittedEvidenceByQuestion: { q2: ['S2'] },
    passageWordCount: 120,
    readingSeconds: 60,
  });

  assert.equal(perfect.accuracyPercent, 100);
  assert.equal(perfect.correctCount, 2);
  assert.equal(perfect.readingWpm, 120);

  const overSelected = evaluateReadingAttempt({
    questions,
    submittedMcqAnswers: { q1: 'A' },
    submittedEvidenceByQuestion: { q2: ['S1', 'S2', 'S3'] },
    passageWordCount: 120,
    readingSeconds: 60,
  });
  assert.equal(overSelected.accuracyPercent, 50, 'Selecting unrelated extra sentences should not pass evidence check');
});
