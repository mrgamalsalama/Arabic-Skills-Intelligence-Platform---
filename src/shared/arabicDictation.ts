export type OrthographicErrorCategory =
  | 'hamza_wasl_qata'
  | 'hamza_medial_final'
  | 'taa_marbuta_haa'
  | 'alif_layyina'
  | 'tanween_noon'
  | 'spelling_letter_error'
  | 'missing_word'
  | 'extra_word';

export interface OrthographicErrorMeta {
  category: OrthographicErrorCategory;
  labelAr: string;
  tipAr: string;
  recommendedSkillCode: string;
}

export const ORTHOGRAPHIC_ERROR_META: Record<OrthographicErrorCategory, OrthographicErrorMeta> = {
  hamza_wasl_qata: {
    category: 'hamza_wasl_qata',
    labelAr: 'همزة الوصل والقطع',
    tipAr: 'جرّب إدخال حرف «الواو» قبل الكلمة؛ إن نُطقت الهمزة فهي همزة قطع (أ/إ)، وإن اختفت فهي همزة وصل (ا).',
    recommendedSkillCode: 'SP-WQ-01',
  },
  hamza_medial_final: {
    category: 'hamza_medial_final',
    labelAr: 'الهمزة المتوسطة والمتطرفة',
    tipAr: 'وازن بين حركة الهمزة وحركة الحرف الذي قبلها (الكسرة أقوى ثم الضمة ثم الفتحة ثم السكون).',
    recommendedSkillCode: 'SP-HM-01',
  },
  taa_marbuta_haa: {
    category: 'taa_marbuta_haa',
    labelAr: 'التاء المربوطة والمفتوحة والهاء',
    tipAr: 'قِف على الكلمة بالسكون ثم حرّكها؛ التاء المربوطة تُنطق هاءً عند الوقف وتاءً عند الوصل.',
    recommendedSkillCode: 'SP-TH-01',
  },
  alif_layyina: {
    category: 'alif_layyina',
    labelAr: 'الألف اللينة المقصورة والممدودة',
    tipAr: 'ردّ الفعل الثلاثي إلى المضارع أو المصدر؛ فإن انقلبت الألف واوًا كُتبت قائمة (ا)، وإن انقلبت ياءً كُتبت مقصورة (ى).',
    recommendedSkillCode: 'SP-AL-01',
  },
  tanween_noon: {
    category: 'tanween_noon',
    labelAr: 'التنوين والنون الساكنة',
    tipAr: 'التنوين نونٌ تُنطق عند الوصل ولا تُكتب نونًا في آخر الاسم، ويمكن اختبارها بالوقف على الكلمة.',
    recommendedSkillCode: 'SP-TR-01',
  },
  spelling_letter_error: {
    category: 'spelling_letter_error',
    labelAr: 'إبدال أو نقص أو زيادة حرف',
    tipAr: 'أعد الاستماع ببطء (0.75x) وتتبّع مخارج الحروف والمدود الطويلة بدقة.',
    recommendedSkillCode: 'SP-WQ-01',
  },
  missing_word: {
    category: 'missing_word',
    labelAr: 'كلمة ناقصة من النص',
    tipAr: 'راجع الجملة صوتيًا للتأكد من كتابة جميع الكلمات دون تجاوز.',
    recommendedSkillCode: 'LC-U1-01',
  },
  extra_word: {
    category: 'extra_word',
    labelAr: 'كلمة زائدة غير مقروءة',
    tipAr: 'طابق ما كتبتَه مع النص المنطوق للتخلص من التكرار أو الزيادة.',
    recommendedSkillCode: 'LC-U1-01',
  },
};

export interface DictationTokenDiff {
  index: number;
  status: 'matched' | 'misspelled' | 'missing' | 'extra';
  expectedWord: string | null;
  studentWord: string | null;
  errorCategory: OrthographicErrorCategory | null;
  errorLabelAr: string | null;
  tipAr: string | null;
  recommendedSkillCode: string | null;
}

export interface DictationErrorSummaryItem {
  category: OrthographicErrorCategory;
  labelAr: string;
  count: number;
  tipAr: string;
  recommendedSkillCode: string;
  examples: Array<{ expected: string; student: string }>;
}

export interface ArabicDictationEvaluation {
  accuracyPercent: number;
  matchedWordsCount: number;
  totalExpectedWords: number;
  tokens: DictationTokenDiff[];
  errorSummary: DictationErrorSummaryItem[];
  encouragingFeedbackAr: string;
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_TANWEEN_REGEX = /[\u064B\u064C\u064D]/;
const ARABIC_PUNCTUATION_REGEX = /[،؛:.,؟?!«»"'()[\]{}\-–—/\\|]/g;
const INITIAL_HAMZA_CHARS = new Set(['ا', 'أ', 'إ', 'آ']);
const ANY_HAMZA_CHARS = new Set(['أ', 'إ', 'آ', 'ؤ', 'ئ', 'ء']);
const TAA_HAA_CHARS = new Set(['ة', 'ه', 'ت']);
const ALIF_LAYYINA_CHARS = new Set(['ى', 'ا', 'ي']);

export function stripArabicDiacritics(text: string): string {
  return text.replace(ARABIC_DIACRITICS_REGEX, '');
}

export function tokenizeArabicForDictation(text: string): string[] {
  return text
    .replace(ARABIC_PUNCTUATION_REGEX, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function normalizeSoft(word: string): string {
  return stripArabicDiacritics(word)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function charLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Classifies an Arabic orthographic mismatch between an expected vocalized word
 * and the student's written word into a precise Arabic spelling rule category.
 */
export function classifyArabicWordMismatch(
  expectedRaw: string,
  studentRaw: string
): OrthographicErrorCategory | null {
  const expectedBase = stripArabicDiacritics(expectedRaw);
  const studentBase = stripArabicDiacritics(studentRaw);

  // Check if expected had Tanween (e.g., كتابًا / قلمٍ) and student wrote trailing ن (كتابن / قمن)
  const expectedHasTanween = ARABIC_TANWEEN_REGEX.test(expectedRaw);
  if (expectedBase === studentBase) {
    return null; // Exact orthographic match (optional diacritics omitted are accepted)
  }

  if (expectedHasTanween && studentBase.endsWith('ن') && !expectedBase.endsWith('ن')) {
    const withoutNoon = studentBase.slice(0, -1);
    const expectedNoAlif = expectedBase.endsWith('ا')
      ? expectedBase.slice(0, -1)
      : expectedBase;
    if (
      withoutNoon === expectedBase ||
      withoutNoon === expectedNoAlif ||
      charLevenshtein(withoutNoon, expectedNoAlif) <= 1
    ) {
      return 'tanween_noon';
    }
  }

  // Also detect Tanween fath missing trailing Alif (e.g., كتابًا -> كتاب)
  if (
    expectedRaw.includes('\u064B') &&
    expectedBase.endsWith('ا') &&
    studentBase === expectedBase.slice(0, -1)
  ) {
    return 'tanween_noon';
  }

  // 1. Taa Marbuta / Haa / Taa Maftuha at word end
  const expLast = expectedBase.slice(-1);
  const stuLast = studentBase.slice(-1);
  if (
    expLast !== stuLast &&
    TAA_HAA_CHARS.has(expLast) &&
    TAA_HAA_CHARS.has(stuLast) &&
    expectedBase.slice(0, -1) === studentBase.slice(0, -1)
  ) {
    return 'taa_marbuta_haa';
  }

  // 2. Alif Layyina at word end (ى vs ا vs ي)
  if (
    expLast !== stuLast &&
    ALIF_LAYYINA_CHARS.has(expLast) &&
    ALIF_LAYYINA_CHARS.has(stuLast) &&
    expectedBase.slice(0, -1) === studentBase.slice(0, -1)
  ) {
    return 'alif_layyina';
  }

  // 3. Initial Hamza Wasl / Qata (ا vs أ/إ/آ at index 0, or after ال/و/ف/ب/ل)
  const expFirst = expectedBase[0] ?? '';
  const stuFirst = studentBase[0] ?? '';
  if (
    expFirst !== stuFirst &&
    INITIAL_HAMZA_CHARS.has(expFirst) &&
    INITIAL_HAMZA_CHARS.has(stuFirst) &&
    expectedBase.slice(1) === studentBase.slice(1)
  ) {
    return 'hamza_wasl_qata';
  }
  // Check after prefix و/ف/ب/ك/ل (e.g., واستخرج vs وإستخرج)
  if (
    expectedBase.length >= 2 &&
    studentBase.length >= 2 &&
    expectedBase[0] === studentBase[0] &&
    ['و', 'ف', 'ب', 'ك', 'ل'].includes(expectedBase[0]) &&
    expectedBase[1] !== studentBase[1] &&
    INITIAL_HAMZA_CHARS.has(expectedBase[1]) &&
    INITIAL_HAMZA_CHARS.has(studentBase[1]) &&
    expectedBase.slice(2) === studentBase.slice(2)
  ) {
    return 'hamza_wasl_qata';
  }

  // 4. Medial or Final Hamza (any hamza seat confusion inside or at end of word)
  const expHasMedialFinalHamza = Array.from(expectedBase.slice(1)).some((ch) =>
    ANY_HAMZA_CHARS.has(ch)
  );
  const stuHasMedialFinalHamza = Array.from(studentBase.slice(1)).some((ch) =>
    ANY_HAMZA_CHARS.has(ch)
  );
  if (expHasMedialFinalHamza || stuHasMedialFinalHamza) {
    const expNoHamza = expectedBase.replace(/[أإآؤئء]/g, '');
    const stuNoHamza = studentBase.replace(/[أإآؤئء]/g, '');
    if (
      expNoHamza === stuNoHamza ||
      charLevenshtein(expectedBase, studentBase) <= 2
    ) {
      return 'hamza_medial_final';
    }
  }

  // 5. Combined ending or initial checks when multiple small diffs exist
  if (
    expLast !== stuLast &&
    TAA_HAA_CHARS.has(expLast) &&
    TAA_HAA_CHARS.has(stuLast) &&
    charLevenshtein(expectedBase.slice(0, -1), studentBase.slice(0, -1)) <= 1
  ) {
    return 'taa_marbuta_haa';
  }

  return 'spelling_letter_error';
}

function wordSubstitutionCost(expectedRaw: string, studentRaw: string): number {
  const expBase = stripArabicDiacritics(expectedRaw);
  const stuBase = stripArabicDiacritics(studentRaw);
  if (expBase === stuBase) return 0;

  const expSoft = normalizeSoft(expectedRaw);
  const stuSoft = normalizeSoft(studentRaw);
  if (expSoft === stuSoft) return 0.25;

  const dist = charLevenshtein(expSoft, stuSoft);
  const maxLen = Math.max(expSoft.length, stuSoft.length, 1);
  const ratio = dist / maxLen;
  // If words share >= 45% similarity, align as a misspelling rather than delete+insert
  return ratio <= 0.55 ? 0.4 + ratio : 2.2;
}

/**
 * Evaluates a student's Arabic dictation submission against the vocalized target text.
 * Produces word-level aligned diff, Arabic orthographic rule classification,
 * overall accuracy %, and skill recommendations.
 */
export function evaluateArabicDictation(
  expectedText: string,
  studentText: string
): ArabicDictationEvaluation {
  const expectedWords = tokenizeArabicForDictation(expectedText);
  const studentWords = tokenizeArabicForDictation(studentText);

  const m = expectedWords.length;
  const n = studentWords.length;

  // DP alignment matrix
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0)
  );
  const back: Array<Array<'diag' | 'up' | 'left'>> = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 'diag')
  );

  for (let i = 1; i <= m; i += 1) {
    dp[i][0] = i * 1.1;
    back[i][0] = 'up';
  }
  for (let j = 1; j <= n; j += 1) {
    dp[0][j] = j * 1.1;
    back[0][j] = 'left';
  }

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const subCost = dp[i - 1][j - 1] + wordSubstitutionCost(expectedWords[i - 1], studentWords[j - 1]);
      const delCost = dp[i - 1][j] + 1.1;
      const insCost = dp[i][j - 1] + 1.1;

      if (subCost <= delCost && subCost <= insCost) {
        dp[i][j] = subCost;
        back[i][j] = 'diag';
      } else if (delCost <= insCost) {
        dp[i][j] = delCost;
        back[i][j] = 'up';
      } else {
        dp[i][j] = insCost;
        back[i][j] = 'left';
      }
    }
  }

  const reversed: Omit<DictationTokenDiff, 'index'>[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const move = back[i][j];
    if (i > 0 && j > 0 && move === 'diag') {
      const expWord = expectedWords[i - 1];
      const stuWord = studentWords[j - 1];
      const category = classifyArabicWordMismatch(expWord, stuWord);
      if (category === null) {
        reversed.push({
          status: 'matched',
          expectedWord: expWord,
          studentWord: stuWord,
          errorCategory: null,
          errorLabelAr: null,
          tipAr: null,
          recommendedSkillCode: null,
        });
      } else {
        const meta = ORTHOGRAPHIC_ERROR_META[category];
        reversed.push({
          status: 'misspelled',
          expectedWord: expWord,
          studentWord: stuWord,
          errorCategory: category,
          errorLabelAr: meta.labelAr,
          tipAr: meta.tipAr,
          recommendedSkillCode: meta.recommendedSkillCode,
        });
      }
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || move === 'up')) {
      const meta = ORTHOGRAPHIC_ERROR_META.missing_word;
      reversed.push({
        status: 'missing',
        expectedWord: expectedWords[i - 1],
        studentWord: null,
        errorCategory: 'missing_word',
        errorLabelAr: meta.labelAr,
        tipAr: meta.tipAr,
        recommendedSkillCode: meta.recommendedSkillCode,
      });
      i -= 1;
    } else {
      const meta = ORTHOGRAPHIC_ERROR_META.extra_word;
      reversed.push({
        status: 'extra',
        expectedWord: null,
        studentWord: studentWords[j - 1],
        errorCategory: 'extra_word',
        errorLabelAr: meta.labelAr,
        tipAr: meta.tipAr,
        recommendedSkillCode: meta.recommendedSkillCode,
      });
      j -= 1;
    }
  }

  const tokens: DictationTokenDiff[] = reversed.reverse().map((tok, idx) => ({
    index: idx,
    ...tok,
  }));

  const matchedWordsCount = tokens.filter((t) => t.status === 'matched').length;
  const extraCount = tokens.filter((t) => t.status === 'extra').length;
  const denominator = Math.max(1, m + Math.floor(extraCount * 0.5));
  const accuracyPercent =
    m === 0 ? 0 : Math.max(0, Math.min(100, Math.round((matchedWordsCount / denominator) * 100)));

  const summaryMap = new Map<OrthographicErrorCategory, DictationErrorSummaryItem>();
  for (const tok of tokens) {
    if (!tok.errorCategory) continue;
    const meta = ORTHOGRAPHIC_ERROR_META[tok.errorCategory];
    const existing = summaryMap.get(tok.errorCategory) ?? {
      category: tok.errorCategory,
      labelAr: meta.labelAr,
      count: 0,
      tipAr: meta.tipAr,
      recommendedSkillCode: meta.recommendedSkillCode,
      examples: [],
    };
    existing.count += 1;
    if (existing.examples.length < 3) {
      existing.examples.push({
        expected: tok.expectedWord ?? '—',
        student: tok.studentWord ?? '—',
      });
    }
    summaryMap.set(tok.errorCategory, existing);
  }

  const errorSummary = Array.from(summaryMap.values()).sort((a, b) => b.count - a.count);

  let encouragingFeedbackAr = '';
  if (accuracyPercent === 100) {
    encouragingFeedbackAr = 'إملاء متقن بنسبة ١٠٠٪! جميع الكلمات والهمزات والتاءات كُتبت بصورة صحيحة.';
  } else if (accuracyPercent >= 80) {
    encouragingFeedbackAr = `أداء رائع (${accuracyPercent}٪)! بقيت ملاحظات إملائية بسيطة يمكنك إتقانها بمراجعة القواعد الموضحة أدناه.`;
  } else if (accuracyPercent >= 50) {
    encouragingFeedbackAr = `بداية جيدة (${accuracyPercent}٪). راجع الأخطاء المصنّفة وأعد الاستماع بسرعة أبطأ (0.75x) لتثبيت الرسم الإملائي.`;
  } else {
    encouragingFeedbackAr =
      'لا بأس بالتدرّج؛ استمع للنص مرة أخرى بسرعة 0.75x، وركز على كل كلمة على حدة ثم تدرّب على المهارة المقترحة.';
  }

  return {
    accuracyPercent,
    matchedWordsCount,
    totalExpectedWords: m,
    tokens,
    errorSummary,
    encouragingFeedbackAr,
  };
}

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/webm',
  'audio/ogg',
]);

export const MAX_AUDIO_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Validates teacher-uploaded audio payloads using MIME whitelist, byte size limit,
 * and binary magic-byte inspection to prevent spoofed or oversized uploads.
 */
export function validateAudioUploadPayload(input: {
  mimeType: string;
  base64Data: string;
}): { ok: true; normalizedMimeType: string; byteSize: number } | { ok: false; error: string } {
  const mime = input.mimeType.trim().toLowerCase().split(';')[0] ?? '';
  if (!ALLOWED_AUDIO_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      error: 'صيغة الملف الصوتي غير مدعومة. الصيغ المقبولة: MP3 أو WAV أو M4A أو WebM أو OGG.',
    };
  }

  const cleanedBase64 = input.base64Data.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!cleanedBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(cleanedBase64)) {
    return { ok: false, error: 'بيانات الملف الصوتي غير صالحة أو تالفة.' };
  }

  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.length < 16) {
    return { ok: false, error: 'الملف الصوتي صغير جدًا ولا يحتوي على بيانات صوتية صالحة.' };
  }
  if (buffer.length > MAX_AUDIO_UPLOAD_BYTES) {
    return { ok: false, error: 'يتجاوز الملف الصوتي الحد الأقصى المسموح به (5 ميجابايت).' };
  }

  // Magic-byte signature validation
  const isWav =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE';
  const isMp3Id3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
  const isMp3Frame = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  const isOgg = buffer.subarray(0, 4).toString('ascii') === 'OggS';
  const isWebm =
    buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  const isMp4 = buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';

  if (!isWav && !isMp3Id3 && !isMp3Frame && !isOgg && !isWebm && !isMp4) {
    return {
      ok: false,
      error: 'تعذّر التحقق من توقيع الملف الصوتي. يرجى رفع تسجيل صوتي حقيقي بصيغة MP3 أو WAV أو M4A أو WebM أو OGG.',
    };
  }

  const normalizedMimeType =
    mime === 'audio/mp3'
      ? 'audio/mpeg'
      : mime === 'audio/x-wav'
      ? 'audio/wav'
      : mime === 'audio/m4a' || mime === 'audio/x-m4a'
      ? 'audio/mp4'
      : mime;

  return { ok: true, normalizedMimeType, byteSize: buffer.length };
}
