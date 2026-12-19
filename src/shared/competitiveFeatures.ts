// Pure shared domain engines for the 4 Competitive Advantage Pillars:
// 1. 5-Minute Diagnostic Placement & Personal Gap Map
// 2. Verified Unit Mastery Certificates
// 3. Smart Spaced Repetition (3 -> 10 -> 30 -> 60 days)
// 4. Interactive Arabic Visual Sentence Parsing & Inflection Lab

export const DIAGNOSTIC_DURATION_SEC = 300; // 5 minutes

export interface DiagnosticSkillAnswerInput {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  microSkillTag?: string | null;
  unitId?: number | null;
  unitTitle?: string | null;
  isCorrect: boolean;
}

export interface DiagnosticSkillResult {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  microSkillTag: string | null;
  unitId: number | null;
  unitTitle: string | null;
  attempted: number;
  correct: number;
  accuracyPct: number;
  band: 'strength' | 'developing' | 'gap';
}

export interface DiagnosticGapMap {
  overallScore: number;
  totalQuestions: number;
  correctCount: number;
  strengths: DiagnosticSkillResult[];
  developing: DiagnosticSkillResult[];
  gaps: DiagnosticSkillResult[];
  skillBreakdown: DiagnosticSkillResult[];
  recommendedSkillIds: number[];
  recommendedPathTitles: string[];
  summaryAr: string;
}

export function buildDiagnosticGapMap(
  answers: DiagnosticSkillAnswerInput[]
): DiagnosticGapMap {
  const bySkill = new Map<
    number,
    {
      skillId: number;
      skillCode: string;
      skillTitle: string;
      microSkillTag: string | null;
      unitId: number | null;
      unitTitle: string | null;
      attempted: number;
      correct: number;
    }
  >();

  let totalQuestions = 0;
  let correctCount = 0;

  for (const ans of answers) {
    totalQuestions += 1;
    if (ans.isCorrect) correctCount += 1;
    const existing = bySkill.get(ans.skillId);
    if (existing) {
      existing.attempted += 1;
      if (ans.isCorrect) existing.correct += 1;
    } else {
      bySkill.set(ans.skillId, {
        skillId: ans.skillId,
        skillCode: ans.skillCode,
        skillTitle: ans.skillTitle,
        microSkillTag: ans.microSkillTag ?? null,
        unitId: ans.unitId ?? null,
        unitTitle: ans.unitTitle ?? null,
        attempted: 1,
        correct: ans.isCorrect ? 1 : 0,
      });
    }
  }

  const skillBreakdown: DiagnosticSkillResult[] = Array.from(bySkill.values()).map((item) => {
    const accuracyPct =
      item.attempted > 0 ? Math.round((item.correct / item.attempted) * 100) : 0;
    const band: 'strength' | 'developing' | 'gap' =
      accuracyPct >= 80 ? 'strength' : accuracyPct >= 50 ? 'developing' : 'gap';
    return {
      ...item,
      accuracyPct,
      band,
    };
  });

  const strengths = skillBreakdown.filter((s) => s.band === 'strength');
  const developing = skillBreakdown.filter((s) => s.band === 'developing');
  const gaps = skillBreakdown.filter((s) => s.band === 'gap');

  // Ordered custom remediation path: gaps first, then developing, then strengths if everything is mastered
  const prioritized = [...gaps, ...developing];
  const recommendedList = prioritized.length > 0 ? prioritized : skillBreakdown.slice(0, 3);
  const recommendedSkillIds = recommendedList.map((s) => s.skillId);
  const recommendedPathTitles = recommendedList.map((s) =>
    s.microSkillTag ? `${s.microSkillTag}: ${s.skillTitle}` : s.skillTitle
  );

  const overallScore =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const strengthText =
    strengths.length > 0
      ? `نقاط القوة: ${strengths
          .slice(0, 3)
          .map((s) => s.skillTitle)
          .join('، ')}`
      : 'بحاجة إلى بناء تأسيسي متدرّج في مهارات الوحدة';

  const gapText =
    gaps.length > 0
      ? `فجوات ذات أولوية: ${gaps
          .slice(0, 3)
          .map((s) => s.skillTitle)
          .join('، ')}`
      : developing.length > 0
      ? `مهارات قيد التثبيت: ${developing
          .slice(0, 2)
          .map((s) => s.skillTitle)
          .join('، ')}`
      : 'إتقان متميّز لجميع المهارات المختبرة — جاهز لاختبار إتقان الوحدة مباشرة';

  return {
    overallScore,
    totalQuestions,
    correctCount,
    strengths,
    developing,
    gaps,
    skillBreakdown,
    recommendedSkillIds,
    recommendedPathTitles,
    summaryAr: `${strengthText} · ${gapText}.`,
  };
}

// ============================================================
// 2. SPACED REPETITION ENGINE (3 -> 10 -> 30 -> 60 days)
// ============================================================

export const SPACED_REPETITION_STAGES = [3, 10, 30, 60] as const;

export interface SpacedRepetitionComputation {
  nextStage: number;
  nextIntervalDays: number;
  nextDueAt: Date;
  nextRetentionScore: number;
  nextConsecutivePasses: number;
  status: 'scheduled' | 'completed';
}

export function getIntervalDaysForStage(stage: number): number {
  const clamped = Math.max(1, Math.min(SPACED_REPETITION_STAGES.length, stage));
  return SPACED_REPETITION_STAGES[clamped - 1];
}

export function computeNextSpacedReview(params: {
  currentStage: number;
  consecutivePasses: number;
  retentionScore: number;
  passed: boolean;
  now?: Date;
}): SpacedRepetitionComputation {
  const now = params.now ?? new Date();

  if (!params.passed) {
    // Reset to stage 1 (3 days) so the student reinforces the rule quickly
    const nextIntervalDays = SPACED_REPETITION_STAGES[0];
    const nextDueAt = new Date(now.getTime() + nextIntervalDays * 24 * 60 * 60 * 1000);
    return {
      nextStage: 1,
      nextIntervalDays,
      nextDueAt,
      nextRetentionScore: Math.max(55, Math.min(80, params.retentionScore - 15)),
      nextConsecutivePasses: 0,
      status: 'scheduled',
    };
  }

  const nextConsecutivePasses = params.consecutivePasses + 1;
  const maxStage = SPACED_REPETITION_STAGES.length;
  const nextStage = Math.min(maxStage, params.currentStage + 1);
  const nextIntervalDays = getIntervalDaysForStage(nextStage);
  const nextDueAt = new Date(now.getTime() + nextIntervalDays * 24 * 60 * 60 * 1000);
  const nextRetentionScore = Math.min(100, Math.max(85, params.retentionScore + 5));
  const status: 'scheduled' | 'completed' =
    params.currentStage >= maxStage ? 'completed' : 'scheduled';

  return {
    nextStage,
    nextIntervalDays,
    nextDueAt,
    nextRetentionScore,
    nextConsecutivePasses,
    status,
  };
}

export type ReviewDueClassification = 'due_now' | 'due_soon' | 'scheduled' | 'mastered_long_term';

export function classifyReviewDueStatus(
  dueAt: Date | string,
  status: string,
  now: Date = new Date()
): { state: ReviewDueClassification; daysRemaining: number } {
  if (status === 'completed') {
    return { state: 'mastered_long_term', daysRemaining: 0 };
  }
  const dueDate = typeof dueAt === 'string' ? new Date(dueAt) : dueAt;
  const diffMs = dueDate.getTime() - now.getTime();
  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (diffMs <= 0) {
    return { state: 'due_now', daysRemaining: 0 };
  }
  if (daysRemaining <= 2) {
    return { state: 'due_soon', daysRemaining };
  }
  return { state: 'scheduled', daysRemaining };
}

// ============================================================
// 3. VERIFIED MASTERY CERTIFICATES HELPERS
// ============================================================

const CERT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCertificateCode(): string {
  const part = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += CERT_ALPHABET[Math.floor(Math.random() * CERT_ALPHABET.length)];
    }
    return out;
  };
  return `ASIP-${part(4)}-${part(4)}`;
}

export function isEligibleForUnitCertificate(params: {
  examVerified: boolean;
  verifiedMicroSkillsCount: number;
  totalMicroSkillsCount: number;
}): boolean {
  if (params.examVerified) return true;
  if (params.totalMicroSkillsCount > 0 && params.verifiedMicroSkillsCount >= params.totalMicroSkillsCount) {
    return true;
  }
  return false;
}

// ============================================================
// 4. INTERACTIVE ARABIC VISUAL SENTENCE PARSING & INFLECTION LAB
// ============================================================

export type SentenceGrammaticalRole = 'verb' | 'subject' | 'object' | 'prep_phrase' | 'other';

export interface RolePaletteMeta {
  role: SentenceGrammaticalRole;
  labelAr: string;
  shortAr: string;
  hintAr: string;
}

export const SENTENCE_ROLE_PALETTE: RolePaletteMeta[] = [
  {
    role: 'verb',
    labelAr: 'فعل',
    shortAr: 'فعل',
    hintAr: 'الحدث المرتبط بزمن',
  },
  {
    role: 'subject',
    labelAr: 'فاعل',
    shortAr: 'فاعل',
    hintAr: 'مَن قام بالفعل (مرفوع)',
  },
  {
    role: 'object',
    labelAr: 'مفعول به',
    shortAr: 'مفعول به',
    hintAr: 'ما وقع عليه الفعل (منصوب)',
  },
  {
    role: 'prep_phrase',
    labelAr: 'جار ومجرور',
    shortAr: 'جار/مجرور',
    hintAr: 'حرف جر والاسم المجرور بعده',
  },
];

export type InflectionMarkCode = 'damma' | 'alif' | 'waw' | 'fatha' | 'yaa' | 'kasra';

export interface InflectionMarkMeta {
  code: InflectionMarkCode;
  labelAr: string;
  symbol: string;
  usageAr: string;
}

export const INFLECTION_MARKS: InflectionMarkMeta[] = [
  { code: 'damma', labelAr: 'الضمة (ـُ)', symbol: 'ـُ', usageAr: 'للمفرد وجمع التكسير والمؤنث السالم المرفوع' },
  { code: 'alif', labelAr: 'الألف (ا)', symbol: 'ا', usageAr: 'للمثنى المرفوع' },
  { code: 'waw', labelAr: 'الواو (و)', symbol: 'و', usageAr: 'لجمع المذكر السالم والأسماء الخمسة المرفوعة' },
  { code: 'fatha', labelAr: 'الفتحة (ـَ)', symbol: 'ـَ', usageAr: 'للمفرد وجمع التكسير المنصوب' },
  { code: 'yaa', labelAr: 'الياء (ي)', symbol: 'ي', usageAr: 'للمثنى وجمع المذكر السالم المنصوب أو المجرور' },
  { code: 'kasra', labelAr: 'الكسرة (ـِ)', symbol: 'ـِ', usageAr: 'للاسم المجرور أو جمع المؤنث السالم المنصوب' },
];

export interface SentenceLabToken {
  index: number;
  text: string;
  role: SentenceGrammaticalRole;
}

export interface SentenceLabExercise {
  code: string;
  microSkillTag: string;
  titleAr: string;
  difficulty: 'أساسي' | 'متوسط' | 'تحدٍّ';
  promptRoleAr: string;
  promptInflectionAr: string;
  sentenceDisplay: string;
  tokens: SentenceLabToken[];
  inflectionTarget: {
    tokenIndex: number;
    wordUnmarked: string;
    wordMarked: string;
    correctMark: InflectionMarkCode;
    grammaticalCaseAr: string;
    explanationAr: string;
  };
  ruleSummaryAr: string;
}

export const SENTENCE_LAB_EXERCISES: SentenceLabExercise[] = [
  {
    code: 'SLAB-01',
    microSkillTag: 'ف-1',
    titleAr: 'أركان الجملة الفعلية الأساسية',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به بالنقر المباشر على الكلمات.',
    promptInflectionAr: 'اختر علامة رفع الفاعل الصحيحة لكلمة «الطالب».',
    sentenceDisplay: 'قرأَ الطالبُ القصةَ',
    tokens: [
      { index: 0, text: 'قرأَ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'subject' },
      { index: 2, text: 'القصةَ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الطالب',
      wordMarked: 'الطالبُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'فاعل مرفوع وعلامة رفعه الضمة الظاهرة لأنه مفرد.',
      explanationAr: '«الطالبُ» اسم مفرد قام بفعل القراءة، فيُرفع بالضمة الظاهرة على آخره.',
    },
    ruleSummaryAr: 'الجملة الفعلية تتكون من فعلٍ يدل على الحدث، وفاعلٍ مرفوع قام به، ومفعولٍ به منصوب وقع عليه الفعل.',
  },
  {
    code: 'SLAB-02',
    microSkillTag: 'ف-3',
    titleAr: 'رفع الفاعل المثنى بالألف',
    difficulty: 'أساسي',
    promptRoleAr: 'ميّز الفعل والفاعل والمفعول به في الجملة الآتية.',
    promptInflectionAr: 'اختر علامة رفع الفاعل في كلمة «المهندسان».',
    sentenceDisplay: 'أنجزَ المهندسانِ المشروعَ',
    tokens: [
      { index: 0, text: 'أنجزَ', role: 'verb' },
      { index: 1, text: 'المهندسانِ', role: 'subject' },
      { index: 2, text: 'المشروعَ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'المهندسـ...',
      wordMarked: 'المهندسانِ',
      correctMark: 'alif',
      grammaticalCaseAr: 'فاعل مرفوع وعلامة رفعه الألف لأنه مثنى.',
      explanationAr: 'المثنى يُرفع بالألف نيابةً عن الضمة، لذلك نكتب «المهندسانِ» لا «المهندسين».',
    },
    ruleSummaryAr: 'علامة رفع الفاعل إذا كان مثنى هي الألف، وعلامة نصبه وجرّه هي الياء.',
  },
  {
    code: 'SLAB-03',
    microSkillTag: 'ف-3',
    titleAr: 'رفع جمع المذكر السالم بالواو',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل والجار والمجرور داخل الجملة.',
    promptInflectionAr: 'ما علامة رفع الفاعل في كلمة «المتسابقون»؟',
    sentenceDisplay: 'وصلَ المتسابقونَ إلى النهايةِ',
    tokens: [
      { index: 0, text: 'وصلَ', role: 'verb' },
      { index: 1, text: 'المتسابقونَ', role: 'subject' },
      { index: 2, text: 'إلى', role: 'prep_phrase' },
      { index: 3, text: 'النهايةِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'المتسابقـ...',
      wordMarked: 'المتسابقونَ',
      correctMark: 'waw',
      grammaticalCaseAr: 'فاعل مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
      explanationAr: 'جمع المذكر السالم يُرفع بالواو؛ فـ«المتسابقونَ» فاعل مرفوع بالواو.',
    },
    ruleSummaryAr: 'جمع المذكر السالم يُرفع بالواو في حالة الفاعلية ويُنصب ويُجر بالياء.',
  },
  {
    code: 'SLAB-04',
    microSkillTag: 'ف-6',
    titleAr: 'تقديم المفعول به على الفاعل',
    difficulty: 'متوسط',
    promptRoleAr: 'انتبه للمعنى! حدّد الفعل والمفعول به المقدّم والفاعل المؤخّر.',
    promptInflectionAr: 'اضبط آخر المفعول به المقدّم «التفاحة» بالعلامة الصحيحة.',
    sentenceDisplay: 'أكلَ التفاحةَ الطفلُ',
    tokens: [
      { index: 0, text: 'أكلَ', role: 'verb' },
      { index: 1, text: 'التفاحةَ', role: 'object' },
      { index: 2, text: 'الطفلُ', role: 'subject' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'التفاحة',
      wordMarked: 'التفاحةَ',
      correctMark: 'fatha',
      grammaticalCaseAr: 'مفعول به مقدّم منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: 'الطفلُ هو مَن أكل (فاعل مرفوع)، والتفاحةَ وقع عليها الأكل فهي مفعول به منصوب بالفتحة رغم تقدّمها.',
    },
    ruleSummaryAr: 'العبرة في تحديد الفاعل بالمعنى والإسناد لا بمجرّد الترتيب؛ قد يتقدم المفعول به المنصوب على الفاعل المرفوع.',
  },
  {
    code: 'SLAB-05',
    microSkillTag: 'ف-6',
    titleAr: 'التمييز بالحركة الإعرابية عند تكافؤ المعنى',
    difficulty: 'متوسط',
    promptRoleAr: 'اعتمد على الحركات لتلوين الفعل والمفعول به والفاعل بدقّة.',
    promptInflectionAr: 'ما العلامة الإعرابية للفاعل المؤخّر «المدير»؟',
    sentenceDisplay: 'كافأَ المعلمَ المديرُ',
    tokens: [
      { index: 0, text: 'كافأَ', role: 'verb' },
      { index: 1, text: 'المعلمَ', role: 'object' },
      { index: 2, text: 'المديرُ', role: 'subject' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'المدير',
      wordMarked: 'المديرُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'فاعل مؤخّر مرفوع وعلامة رفعه الضمة الظاهرة.',
      explanationAr: 'النصب على «المعلمَ» يدل على أنه المفعول به، والرفع بالضمة على «المديرُ» يثبت أنه الفاعل.',
    },
    ruleSummaryAr: 'الحركة الإعرابية في العربية تمنع اللبس حين يصح وقوع الفعل من أيّ من الاسمين.',
  },
  {
    code: 'SLAB-06',
    microSkillTag: 'ف-7',
    titleAr: 'تأخّر الفاعل بعد الجار والمجرور',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والجار والمجرور ثم الفاعل المتأخر في الجملة.',
    promptInflectionAr: 'اضبط آخر الاسم المجرور «الساحة» بعد حرف الجر.',
    sentenceDisplay: 'وقفَ في الساحةِ القائدُ',
    tokens: [
      { index: 0, text: 'وقفَ', role: 'verb' },
      { index: 1, text: 'في', role: 'prep_phrase' },
      { index: 2, text: 'الساحةِ', role: 'prep_phrase' },
      { index: 3, text: 'القائدُ', role: 'subject' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'الساحة',
      wordMarked: 'الساحةِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'اسم مجرور بحرف الجر «في» وعلامة جرّه الكسرة الظاهرة.',
      explanationAr: 'ما بعد حرف الجر «في» يكون مجرورًا بالكسرة، ولا يكون فاعلًا أبدًا، والفاعل هنا هو «القائدُ».',
    },
    ruleSummaryAr: 'قد يفصل الجار والمجرور بين الفعل وفاعله؛ فلا تنخدع بقرب الجار والمجرور من الفعل.',
  },
  {
    code: 'SLAB-07',
    microSkillTag: 'ف-3',
    titleAr: 'الفاعل من الأسماء الخمسة',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فكّك الجملة بتلوين الفعل والفاعل والمفعول به.',
    promptInflectionAr: 'ما علامة رفع الفاعل في كلمة «أبوك»؟',
    sentenceDisplay: 'حضرَ أبوكَ الحفلَ',
    tokens: [
      { index: 0, text: 'حضرَ', role: 'verb' },
      { index: 1, text: 'أبوكَ', role: 'subject' },
      { index: 2, text: 'الحفلَ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'أبـ...كَ',
      wordMarked: 'أبوكَ',
      correctMark: 'waw',
      grammaticalCaseAr: 'فاعل مرفوع وعلامة رفعه الواو لأنه من الأسماء الخمسة.',
      explanationAr: '«أبوكَ» من الأسماء الخمسة المضافة إلى غير ياء المتكلم، فيُرفع بالواو.',
    },
    ruleSummaryAr: 'الأسماء الخمسة (أب، أخ، حم، فو، ذو) تُرفع بالواو وتُنصب بالألف وتُجر بالياء.',
  },
  {
    code: 'SLAB-08',
    microSkillTag: 'ف-7',
    titleAr: 'تحدّي تقديم جمع المذكر السالم مفعولًا به',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فكّك الجملة بدقّة: ميّز الفعل والمفعول به المقدّم والفاعل المؤخّر.',
    promptInflectionAr: 'ما علامة نصب المفعول به «الحاضرين» في هذه الجملة؟',
    sentenceDisplay: 'أعجبَ الحاضرينَ إلقاءُ الشاعرِ',
    tokens: [
      { index: 0, text: 'أعجبَ', role: 'verb' },
      { index: 1, text: 'الحاضرينَ', role: 'object' },
      { index: 2, text: 'إلقاءُ', role: 'subject' },
      { index: 3, text: 'الشاعرِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الحاضر...نَ',
      wordMarked: 'الحاضرينَ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'مفعول به مقدّم منصوب وعلامة نصبه الياء لأنه جمع مذكر سالم.',
      explanationAr: '«إلقاءُ» هو الذي أحدث الإعجاب (فاعل مرفوع بالضمة)، أما «الحاضرينَ» فوقع عليهم الإعجاب فنُصب بالياء.',
    },
    ruleSummaryAr: 'مع أفعال التأثير (أعجبَ، سرَّ، أدهشَ) يكون المُسبِّب هو الفاعل المرفوع والمتأثِّر هو المفعول به المنصوب.',
  },
];

export function getSentenceLabExercise(code: string): SentenceLabExercise | undefined {
  return SENTENCE_LAB_EXERCISES.find((ex) => ex.code === code);
}

export interface RoleTaggingEvaluation {
  exerciseCode: string;
  isCorrect: boolean;
  scoreAwarded: number;
  correctTokens: number;
  requiredTokens: number;
  tokenResults: Array<{
    index: number;
    text: string;
    expectedRole: SentenceGrammaticalRole;
    selectedRole: SentenceGrammaticalRole | null;
    matched: boolean;
  }>;
  ruleSummaryAr: string;
}

export function evaluateSentenceLabRoleTagging(
  exerciseCode: string,
  selectedRolesByIndex: Record<number, SentenceGrammaticalRole>
): RoleTaggingEvaluation {
  const exercise = getSentenceLabExercise(exerciseCode);
  if (!exercise) {
    throw new Error('التمرين غير موجود في مختبر الإعراب.');
  }

  let requiredTokens = 0;
  let correctTokens = 0;

  const tokenResults = exercise.tokens.map((tok) => {
    const selectedRole = selectedRolesByIndex[tok.index] ?? null;
    if (tok.role === 'other') {
      return {
        index: tok.index,
        text: tok.text,
        expectedRole: tok.role,
        selectedRole,
        matched: selectedRole === null || selectedRole === 'other',
      };
    }
    requiredTokens += 1;
    const matched = selectedRole === tok.role;
    if (matched) correctTokens += 1;
    return {
      index: tok.index,
      text: tok.text,
      expectedRole: tok.role,
      selectedRole,
      matched,
    };
  });

  const isCorrect = requiredTokens > 0 && correctTokens === requiredTokens;
  const scoreAwarded =
    requiredTokens > 0 ? Math.round((correctTokens / requiredTokens) * 100) : 0;

  return {
    exerciseCode: exercise.code,
    isCorrect,
    scoreAwarded,
    correctTokens,
    requiredTokens,
    tokenResults,
    ruleSummaryAr: exercise.ruleSummaryAr,
  };
}

export interface InflectionEvaluation {
  exerciseCode: string;
  isCorrect: boolean;
  scoreAwarded: number;
  selectedMark: InflectionMarkCode;
  correctMark: InflectionMarkCode;
  wordMarked: string;
  grammaticalCaseAr: string;
  explanationAr: string;
}

export function evaluateSentenceLabInflection(
  exerciseCode: string,
  selectedMark: InflectionMarkCode
): InflectionEvaluation {
  const exercise = getSentenceLabExercise(exerciseCode);
  if (!exercise) {
    throw new Error('التمرين غير موجود في مختبر الإعراب.');
  }
  const isCorrect = selectedMark === exercise.inflectionTarget.correctMark;
  return {
    exerciseCode: exercise.code,
    isCorrect,
    scoreAwarded: isCorrect ? 100 : 0,
    selectedMark,
    correctMark: exercise.inflectionTarget.correctMark,
    wordMarked: exercise.inflectionTarget.wordMarked,
    grammaticalCaseAr: exercise.inflectionTarget.grammaticalCaseAr,
    explanationAr: exercise.inflectionTarget.explanationAr,
  };
}
