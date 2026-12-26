// ============================================================================
// Bundle 3 — Pillar 1: Oral Reading Fluency (ORF / WCPM) Engine & Library
// Pure deterministic Arabic word alignment, WCPM calculation, and stage norms
// ============================================================================

export type OralFluencyGradeBand = '1-3' | '4-6' | '7-9' | '10-12';
export type OralFluencyBenchmarkStatus = 'above_benchmark' | 'on_benchmark' | 'needs_support';

export interface OralFluencyWordToken {
  targetWord: string;
  spokenWord: string | null;
  status: 'correct' | 'substituted' | 'omitted';
}

export interface OralFluencyPassageDef {
  passageCode: string;
  titleAr: string;
  gradeBand: OralFluencyGradeBand;
  stageLabelAr: string;
  genreAr: string;
  benchmarkWcpm: number;
  targetSeconds: number;
  vocalizedTextAr: string;
  wordCount: number;
}

export interface OralFluencyEvaluationResult {
  wordCount: number;
  wordsCorrect: number;
  omittedCount: number;
  substitutedCount: number;
  wcpm: number;
  accuracyPct: number;
  benchmarkWcpm: number;
  benchmarkStatus: OralFluencyBenchmarkStatus;
  benchmarkLabelAr: string;
  alignment: OralFluencyWordToken[];
  feedbackAr: string;
}

export interface OralFluencyAttemptDto {
  id: number;
  passageCode: string;
  passageTitleAr: string;
  gradeBand: OralFluencyGradeBand;
  wordCount: number;
  durationSeconds: number;
  wordsCorrect: number;
  omittedCount: number;
  substitutedCount: number;
  wcpm: number;
  accuracyPct: number;
  benchmarkWcpm: number;
  benchmarkStatus: OralFluencyBenchmarkStatus;
  benchmarkLabelAr: string;
  transcriptText: string;
  alignment: OralFluencyWordToken[];
  feedbackAr: string;
  transcriptionMode: string;
  createdAt: string;
}

export interface OralFluencyStudentOverviewRowDto {
  attemptId: number;
  studentUserId: number;
  studentName: string;
  gradeLevel: number | null;
  passageTitleAr: string;
  gradeBand: OralFluencyGradeBand;
  wcpm: number;
  accuracyPct: number;
  benchmarkStatus: OralFluencyBenchmarkStatus;
  createdAt: string;
}

export const ORF_STAGE_BENCHMARKS: Record<
  OralFluencyGradeBand,
  { labelAr: string; benchmarkWcpm: number; stretchWcpm: number }
> = {
  '1-3': {
    labelAr: 'الصفوف الأولية (١ – ٣)',
    benchmarkWcpm: 55,
    stretchWcpm: 75,
  },
  '4-6': {
    labelAr: 'الصفوف العليا الابتدائية (٤ – ٦)',
    benchmarkWcpm: 85,
    stretchWcpm: 110,
  },
  '7-9': {
    labelAr: 'المرحلة المتوسطة (٧ – ٩)',
    benchmarkWcpm: 115,
    stretchWcpm: 140,
  },
  '10-12': {
    labelAr: 'المرحلة الثانوية (١٠ – ١٢)',
    benchmarkWcpm: 135,
    stretchWcpm: 165,
  },
};

export const ORF_BENCHMARK_DISCLAIMER_AR =
  'معايير الطلاقة القرائية (WCPM) المعروضة هي معايير تأسيسية أولية قابلة للمعايرة الميدانية وفق خصائص النصوص المشكّلة وبيانات المدارس الفعلية.';

export const ORF_BENCHMARK_STATUS_META: Record<
  OralFluencyBenchmarkStatus,
  { labelAr: string; toneClass: string }
> = {
  above_benchmark: {
    labelAr: 'طلاقة متفوّقة (أعلى من المعيار)',
    toneClass: 'text-emerald-700',
  },
  on_benchmark: {
    labelAr: 'ضمن المعيار المرحلي للطلاقة',
    toneClass: 'text-[#0F5C5C]',
  },
  needs_support: {
    labelAr: 'يحتاج تدريبًا إضافيًا على الطلاقة',
    toneClass: 'text-amber-800',
  },
};

const RAW_ORF_PASSAGES: Array<Omit<OralFluencyPassageDef, 'wordCount'>> = [
  {
    passageCode: 'ORF-13-01',
    titleAr: 'حَديقَةُ المَدرَسَةِ الصَّغيرَةُ',
    gradeBand: '1-3',
    stageLabelAr: 'الصفوف ١–٣',
    genreAr: 'نص قصصي تأسيسي',
    benchmarkWcpm: 55,
    targetSeconds: 60,
    vocalizedTextAr:
      'فِي صَباحِ يَومٍ جَميلٍ ذَهَبَ طارِقٌ وَأُختُهُ نُورَةُ إِلَى حَديقَةِ المَدرَسَةِ الصَّغيرَةِ. غَرَسَ طارِقٌ شَتْلَةَ رَيْحانٍ بِجانِبِ السُّورِ، وَسَقَتْ نُورَةُ الزُّهورَ بِالماءِ العَذبِ. فَرِحَ المُعَلِّمُ بِتَعاوُنِهِما، وَقالَ لَهُما: إِنَّ العِنايَةَ بِالنَّباتِ تَجعَلُ مَدرَسَتَنا جَميلَةً وَتَمنَحُنا هَواءً نَقِيًّا كُلَّ يَومٍ.',
  },
  {
    passageCode: 'ORF-13-02',
    titleAr: 'العُصفورُ الصَّادِقُ',
    gradeBand: '1-3',
    stageLabelAr: 'الصفوف ١–٣',
    genreAr: 'حكاية قيمية',
    benchmarkWcpm: 55,
    targetSeconds: 60,
    vocalizedTextAr:
      'طارَ عُصفورٌ صَغيرٌ فَوقَ حَقلِ القَمحِ يَبحَثُ عَن طَعامٍ لِفِراخِهِ. وَجَدَ حَبَّاتٍ ذَهَبِيَّةً تَحتَ شَجَرَةِ التّينِ، فَحَمَلَها بِمِنقارِهِ وَعادَ مُسرِعًا إِلَى العُشِّ الدَّافِئِ. زَقزَقَتِ الفِراخُ بِسُرورٍ وَشَكَرَتْ أُمَّها عَلَى تَعَبِها وَعَطائِها اليَومِيِّ الكَبيرِ.',
  },
  {
    passageCode: 'ORF-46-01',
    titleAr: 'رِحلَةُ قَطرَةِ الماءِ',
    gradeBand: '4-6',
    stageLabelAr: 'الصفوف ٤–٦',
    genreAr: 'نص معلوماتي علمي',
    benchmarkWcpm: 85,
    targetSeconds: 60,
    vocalizedTextAr:
      'تَبدَأُ رِحلَةُ قَطرَةِ الماءِ حِينَ تَسطَعُ أَشِعَّةُ الشَّمسِ الدَّافِئَةُ عَلَى سَطحِ البَحرِ، فَتَتَبَخَّرُ وَتَصعَدُ خَفيفَةً إِلَى طَبَقاتِ الجَوِّ العُليا. هُناكَ تَلتَقي بِآلافِ القَطَراتِ الصَّغيرَةِ فَتُشَكِّلُ سَحابَةً بَيضاءَ تَسوقُها الرِّياحُ نَحوَ الجِبالِ وَالسُّهولِ. وَعِندَما تَبرُدُ السَّحابَةُ يَهطِلُ المَطَرُ العَذبُ لِيَسقِيَ الأَرضَ العَطشى وَيَملَأَ الأَودِيَةَ وَالآبارَ، ثُمَّ يَعودُ جُزءٌ مِنهُ إِلَى البَحرِ فِي دَورَةٍ مُتَجَدِّدَةٍ لا تَتَوَقَّفُ.',
  },
  {
    passageCode: 'ORF-46-02',
    titleAr: 'النَّحلَةُ المُجتَهِدَةُ وَمَملَكَةُ العَسَلِ',
    gradeBand: '4-6',
    stageLabelAr: 'الصفوف ٤–٦',
    genreAr: 'نص علمي وصفي',
    benchmarkWcpm: 85,
    targetSeconds: 60,
    vocalizedTextAr:
      'تَعمَلُ النَّحلَةُ فِي خَلِيَّتِها بِنِظامٍ دَقيقٍ يُثيرُ دَهشَةَ العُلَماءِ؛ فَكُلُّ نَحلَةٍ تَعرِفُ وَظيفَتَها مُنذُ الصَّباحِ الباكِرِ. بَعضُها يَخرُجُ إِلَى البَساتينِ لِجَمعِ رَحيقِ الأَزهارِ، وَبَعضُها يَحرُسُ المَدخَلَ، وَبَعضُها الآخَرُ يَصنَعُ العُيونَ الشَّمعِيَّةَ السُّداسِيَّةَ بِإِتقانٍ عَجيبٍ. وَبِفَضلِ هَذا العَمَلِ الجَماعِيِّ المُتَناغِمِ يَتَكَوَّنُ العَسَلُ الصَّافِي الَّذي يَحمِلُ فِيهِ الشِّفاءَ وَالغِذاءَ لِلإِنسانِ.',
  },
  {
    passageCode: 'ORF-79-01',
    titleAr: 'بَيتُ الحِكمَةِ وَجُسورُ المَعرِفَةِ',
    gradeBand: '7-9',
    stageLabelAr: 'الصفوف ٧–٩',
    genreAr: 'نص تاريخي حضاري',
    benchmarkWcpm: 115,
    targetSeconds: 60,
    vocalizedTextAr:
      'لَم يَكُن بَيتُ الحِكمَةِ فِي بَغدادَ مُجَرَّدَ مَكتَبَةٍ تَضُمُّ رُفوفًا مِنَ المَخطوطاتِ، بَل كانَ مَركَزًا عِلمِيًّا حَيًّا يَلتَقي فِيهِ العُلَماءُ وَالمُتَرجِمونَ مِن مُختَلِفِ الأَقطارِ لِلبَحثِ وَالمُناظَرَةِ وَالتَّجريبِ. فَقَد نَقَلوا عُلومَ الفَلَكِ وَالرِّياضِيَّاتِ وَالطِّبِّ إِلَى اللُّغَةِ العَرَبِيَّةِ، ثُمَّ أَضافوا إِلَيها اكتِشافاتٍ أَصيلَةً أَسَّسَتْ لِلمَنهَجِ التَّجريبِيِّ الحَديثِ. وَهَكَذا تَعَلَّمَ العالَمُ أَنَّ الحَضاراتِ تَزدَهِرُ حِينَ تَفتَحُ أَبوابَها لِلعِلمِ وَالحِوارِ البَنَّاءِ وَتَحفَظُ لِلمَعرِفَةِ قِيمَتَها الإِنسانِيَّةَ.',
  },
  {
    passageCode: 'ORF-79-02',
    titleAr: 'الطَّاقَةُ الشَّمسِيَّةُ وَمُستَقبَلُ المُدُنِ',
    gradeBand: '7-9',
    stageLabelAr: 'الصفوف ٧–٩',
    genreAr: 'نص علمي معاصر',
    benchmarkWcpm: 115,
    targetSeconds: 60,
    vocalizedTextAr:
      'تَتَّجِهُ المُدُنُ الحَديثَةُ اليَومَ إِلَى تَحويلِ أَسطُحِ المَبانِي وَالمَساحاتِ الصَّحراوِيَّةِ الشَّاسِعَةِ إِلَى مَحَطَّاتٍ تَوليدِيَّةٍ نَظيفَةٍ تَستَثمِرُ ضَوءَ الشَّمسِ المُتَواصِلَ. فَالخَلايا الكَهرُوضَوئِيَّةُ المُتَطَوِّرَةُ تَحوِّلُ الإِشعاعَ الشَّمسِيَّ مُباشَرَةً إِلَى طاقَةٍ كَهرَبائِيَّةٍ تُقَلِّلُ الانبِعاثاتِ الضَّارَّةَ وَتَحفَظُ المَوارِدَ الطَّبيعِيَّةَ لِلأَجيالِ القادِمَةِ. وَكُلَّما تَقَدَّمَتْ تِقنِيَّاتُ تَخزينِ الطَّاقَةِ، غَدَتِ البِيئَةُ الحَضَرِيَّةُ أَكثَرَ استِدامَةً وَصِحَّةً وَأَقَلَّ كُلفَةً عَلَى المُجتَمَعِ.',
  },
  {
    passageCode: 'ORF-1012-01',
    titleAr: 'اللُّغَةُ العَرَبِيَّةُ وَالاشتِقاقُ الإِبداعِيُّ',
    gradeBand: '10-12',
    stageLabelAr: 'الصفوف ١٠–١٢',
    genreAr: 'مقال فكري لغوي',
    benchmarkWcpm: 135,
    targetSeconds: 60,
    vocalizedTextAr:
      'تَمتازُ اللُّغَةُ العَرَبِيَّةُ بِبُنيَةٍ صَرفِيَّةٍ فائِقَةِ المُرونَةِ، تَستَندُ إِلَى نِظامِ الجُذورِ الثُّلاثِيَّةِ وَالأَوزانِ القِياسِيَّةِ الَّتي تُتيحُ تَوليدَ عَشَراتِ المُفرَداتِ الدَّقيقَةِ مِن جَذرٍ واحِدٍ. وَبِهَذِهِ القُدرَةِ الاشتِقاقِيَّةِ استَطاعَتِ العَرَبِيَّةُ عَبرَ العُصورِ أَن تَستَوعِبَ مُستَجَدَّاتِ العُلومِ وَالفَلسَفَةِ وَالتِّقنِيَّةِ دُونَ أَن تَفقِدَ أَصالَتَها أَو تَماسُكَها النَّحوِيَّ. وَإِتقانُ القِراءَةِ الجَهرِيَّةِ السَّليمَةِ بِضَبطِ أَواخِرِ الكَلِماتِ وَمُراعاةِ الوَقفِ وَالوَصلِ يَكشِفُ عَن جَمالِ إِيقاعِها وَدِقَّةِ دَلالاتِها لَدَى المُتَلَقِّي.',
  },
  {
    passageCode: 'ORF-1012-02',
    titleAr: 'التَّفكيرُ النَّاقِدُ فِي عَصرِ تَدَفُّقِ المَعلوماتِ',
    gradeBand: '10-12',
    stageLabelAr: 'الصفوف ١٠–١٢',
    genreAr: 'مقال تحليلي',
    benchmarkWcpm: 135,
    targetSeconds: 60,
    vocalizedTextAr:
      'يَعيشُ الإِنسانُ المُعاصِرُ وَسَطَ طوفانٍ يَومِيٍّ مِنَ الأَخبارِ وَالمَقاطِعِ وَالتَّحليلاتِ، الأَمرُ الَّذي يَجعَلُ القِراءَةَ الواعيَةَ مَهارَةً بَقائِيَّةً لا تَرَفًا أَكادِيمِيًّا. فَالقارِئُ النَّاقِدُ لا يَكتَفي بِتَلَقِّي العَناوينِ السَّريعَةِ، بَل يَفحَصُ مَصدَرَ المَعلومَةِ، وَيُمَيِّزُ بَينَ الحَقيقَةِ المُوَثَّقَةِ وَالرَّأْيِ الشَّخصِيِّ، وَيَستَقصي الأَدِلَّةَ قَبلَ إِصدارِ الأَحكامِ. وَبِذَلِكَ تَتحَوَّلُ القِراءَةُ المُتقَنَةُ إِلَى أَداةٍ راسِخَةٍ لِصِناعَةِ القَرارِ الرَّشيدِ وَبِناءِ الوَعيِ المُجتَمَعِيِّ المُتَوازِنِ.',
  },
];

export function tokenizeArabicWords(text: string): string[] {
  return text
    .replace(/[،؛؟.!,:"'«»()[\]{}\-–—]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

export const ORAL_FLUENCY_PASSAGES: OralFluencyPassageDef[] = RAW_ORF_PASSAGES.map((p) => ({
  ...p,
  wordCount: tokenizeArabicWords(p.vocalizedTextAr).length,
}));

export function getOralFluencyPassageByCode(code: string): OralFluencyPassageDef | undefined {
  return ORAL_FLUENCY_PASSAGES.find((p) => p.passageCode === code);
}

/**
 * Normalizes Arabic tokens for fair Oral Reading Fluency comparison
 * (removes Tashkeel/Tatweel and unifies common STT orthographic variants like أ/إ/آ -> ا, ة -> ه, ى -> ي).
 */
export function normalizeArabicWordForOrf(word: string): string {
  return word
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u063A\u0641-\u064A0-9]/g, '')
    .trim();
}

function normalizedCharSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const maxLen = Math.max(m, n);
  return maxLen === 0 ? 1 : 1 - dp[m][n] / maxLen;
}

/**
 * Deterministic Arabic Oral Reading Fluency (WCPM) evaluator using dynamic programming alignment.
 * Computes exact wordsCorrect, omissions, substitutions, WCPM, accuracyPct, and stage-benchmarked feedback.
 */
export function evaluateArabicOralReading(params: {
  targetText: string;
  transcriptText: string;
  durationSeconds: number;
  gradeBand: OralFluencyGradeBand;
}): OralFluencyEvaluationResult {
  const targetRaw = tokenizeArabicWords(params.targetText);
  const spokenRaw = tokenizeArabicWords(params.transcriptText);
  const targetNorm = targetRaw.map(normalizeArabicWordForOrf);
  const spokenNorm = spokenRaw.map(normalizeArabicWordForOrf);

  const m = targetNorm.length;
  const n = spokenNorm.length;

  // Needleman-Wunsch / Levenshtein alignment between target words and spoken words
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const bt: Array<Array<'match' | 'sub' | 'omit' | 'ins'>> = Array.from({ length: m + 1 }, () =>
    new Array<'match' | 'sub' | 'omit' | 'ins'>(n + 1).fill('omit')
  );

  for (let i = 1; i <= m; i += 1) {
    dp[i][0] = i;
    bt[i][0] = 'omit';
  }
  for (let j = 1; j <= n; j += 1) {
    dp[0][j] = j;
    bt[0][j] = 'ins';
  }

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const sim = normalizedCharSimilarity(targetNorm[i - 1], spokenNorm[j - 1]);
      const isMatch = sim >= 0.85;
      const diagCost = dp[i - 1][j - 1] + (isMatch ? 0 : 1);
      const omitCost = dp[i - 1][j] + 1;
      const insCost = dp[i][j - 1] + 1;

      if (diagCost <= omitCost && diagCost <= insCost) {
        dp[i][j] = diagCost;
        bt[i][j] = isMatch ? 'match' : 'sub';
      } else if (omitCost <= insCost) {
        dp[i][j] = omitCost;
        bt[i][j] = 'omit';
      } else {
        dp[i][j] = insCost;
        bt[i][j] = 'ins';
      }
    }
  }

  const alignmentReversed: OralFluencyWordToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && (bt[i][j] === 'match' || bt[i][j] === 'sub')) {
      alignmentReversed.push({
        targetWord: targetRaw[i - 1],
        spokenWord: spokenRaw[j - 1],
        status: bt[i][j] === 'match' ? 'correct' : 'substituted',
      });
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || bt[i][j] === 'omit')) {
      alignmentReversed.push({
        targetWord: targetRaw[i - 1],
        spokenWord: null,
        status: 'omitted',
      });
      i -= 1;
    } else {
      // Extra inserted spoken word — skip in target alignment
      j -= 1;
    }
  }

  const alignment = alignmentReversed.reverse();
  const wordsCorrect = alignment.filter((t) => t.status === 'correct').length;
  const substitutedCount = alignment.filter((t) => t.status === 'substituted').length;
  const omittedCount = alignment.filter((t) => t.status === 'omitted').length;

  const safeDurationSec = Math.max(5, Math.min(300, Math.round(params.durationSeconds)));
  const minutes = safeDurationSec / 60;
  const wcpm = Math.round(wordsCorrect / minutes);
  const accuracyPct = m > 0 ? Math.round((wordsCorrect / m) * 100) : 0;

  const stageNorm = ORF_STAGE_BENCHMARKS[params.gradeBand] ?? ORF_STAGE_BENCHMARKS['4-6'];
  let benchmarkStatus: OralFluencyBenchmarkStatus;
  if (wcpm >= stageNorm.stretchWcpm && accuracyPct >= 92) {
    benchmarkStatus = 'above_benchmark';
  } else if (wcpm >= Math.round(stageNorm.benchmarkWcpm * 0.85) && accuracyPct >= 82) {
    benchmarkStatus = 'on_benchmark';
  } else {
    benchmarkStatus = 'needs_support';
  }

  let feedbackAr: string;
  if (benchmarkStatus === 'above_benchmark') {
    feedbackAr = `قراءة جهرية رائعة بطلاقة عالية (${wcpm} كلمة صحيحة/دقيقة) ودقة ${accuracyPct}٪! أنت تتجاوز المعيار المرحلي بثبات واضح.`;
  } else if (benchmarkStatus === 'on_benchmark') {
    feedbackAr = `أداء متوازن ضمن المعيار المرحلي (${wcpm} كلمة صحيحة/دقيقة بدقة ${accuracyPct}٪). راجع الكلمات المظلّلة لرفع السلاسة والإيقاع القرائي أكثر.`;
  } else if (accuracyPct < 75) {
    feedbackAr = `حققت ${wcpm} كلمة صحيحة/دقيقة بدقة ${accuracyPct}٪. نوصي بقراءة النص بهدوء مع تتبّع الحركات أولًا ثم إعادة التسجيل لرفع الدقة قبل السرعة.`;
  } else {
    feedbackAr = `دقتك القرائية جيدة (${accuracyPct}٪) وسرعتك ${wcpm} كلمة/دقيقة مقابل المعيار المرحلي (${stageNorm.benchmarkWcpm}). تكرار قراءة الفقرة بصوت واضح مرتين سيرفع طلاقتك بسرعة.`;
  }

  return {
    wordCount: m,
    wordsCorrect,
    omittedCount,
    substitutedCount,
    wcpm,
    accuracyPct,
    benchmarkWcpm: stageNorm.benchmarkWcpm,
    benchmarkStatus,
    benchmarkLabelAr: ORF_BENCHMARK_STATUS_META[benchmarkStatus].labelAr,
    alignment,
    feedbackAr,
  };
}
