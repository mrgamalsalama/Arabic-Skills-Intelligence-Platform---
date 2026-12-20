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

export type SentenceGrammaticalRole =
  | 'verb'
  | 'subject'
  | 'object'
  | 'prep_phrase'
  | 'mubtada'
  | 'khabar'
  | 'nasikh'
  | 'modifier'
  | 'spelling_target'
  | 'noun_word'
  | 'particle'
  | 'naib_fail'
  | 'morph_target'
  | 'complement'
  | 'follower'
  | 'tamyiz_nida'
  | 'rhetoric_target'
  | 'other';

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
    labelAr: 'جار ومجرور / إضافة',
    shortAr: 'مجرور/إضافة',
    hintAr: 'حرف جر ومجرور أو مضاف إليه',
  },
  {
    role: 'nasikh',
    labelAr: 'ناسخ (كان / إنّ)',
    shortAr: 'ناسخ',
    hintAr: 'فعل أو حرف ناسخ يدخل على الجملة الاسمية',
  },
  {
    role: 'mubtada',
    labelAr: 'مبتدأ / اسم ناسخ',
    shortAr: 'مبتدأ/اسم',
    hintAr: 'المبتدأ أو اسم كان أو اسم إنّ',
  },
  {
    role: 'khabar',
    labelAr: 'خبر',
    shortAr: 'خبر',
    hintAr: 'الخبر المتمّم للمعنى (أو خبر الناسخ)',
  },
  {
    role: 'modifier',
    labelAr: 'نعت / حال',
    shortAr: 'نعت/حال',
    hintAr: 'صفة تابعة للمنعوت أو حال تبيّن الهيئة',
  },
  {
    role: 'spelling_target',
    labelAr: 'كلمة إملائية مستهدفة',
    shortAr: 'موضع إملائي',
    hintAr: 'الكلمة التي تحتوي على القاعدة الإملائية المستهدفة',
  },
  {
    role: 'noun_word',
    labelAr: 'اسم',
    shortAr: 'اسم',
    hintAr: 'كلمة تقبل الجر أو التنوين أو (الـ) التعريف',
  },
  {
    role: 'particle',
    labelAr: 'حرف',
    shortAr: 'حرف',
    hintAr: 'حرف جر أو عطف أو نصب أو جزم أو استفهام',
  },
  {
    role: 'naib_fail',
    labelAr: 'نائب فاعل',
    shortAr: 'نائب فاعل',
    hintAr: 'مرفوع يحلّ محل الفاعل بعد المبني للمجهول',
  },
  {
    role: 'morph_target',
    labelAr: 'كلمة صرفية مستهدفة',
    shortAr: 'موضع صرفي',
    hintAr: 'الكلمة المطلوب وزنها صرفيًا أو تحديد جذرها وزيادتها',
  },
  {
    role: 'complement',
    labelAr: 'مكمّل منصوب',
    shortAr: 'مكمّل منصوب',
    hintAr: 'مفعول مطلق أو مفعول لأجله أو ظرف زمان/مكان',
  },
  {
    role: 'follower',
    labelAr: 'تابع (معطوف / توكيد / بدل)',
    shortAr: 'تابع',
    hintAr: 'يتبع ما قبله في الإعراب رفعًا أو نصبًا أو جرًا',
  },
  {
    role: 'tamyiz_nida',
    labelAr: 'تمييز / منادى / مستثنى',
    shortAr: 'تمييز/نداء/استثناء',
    hintAr: 'اسم يزيل الإبهام أو يُنادى أو يقع بعد أداة استثناء',
  },
  {
    role: 'rhetoric_target',
    labelAr: 'موضع بلاغي',
    shortAr: 'موضع بلاغي',
    hintAr: 'التركيب أو اللفظ الذي يحمل الصورة البيانية أو الأسلوب أو المحسّن البديعي',
  },
];

export type InflectionMarkCode =
  | 'damma'
  | 'alif'
  | 'waw'
  | 'fatha'
  | 'yaa'
  | 'kasra'
  | 'hamza_nabira'
  | 'hamza_waw'
  | 'hamza_alif'
  | 'hamza_satr'
  | 'taa_marbuta'
  | 'taa_maftuha'
  | 'haa_marbuta'
  | 'mudari_damma'
  | 'mudari_fatha'
  | 'mudari_sukun'
  | 'mudari_hadhf_illa'
  | 'mudari_thubut_nun'
  | 'mudari_hadhf_nun'
  | 'hamza_wasl'
  | 'hamza_qata_top'
  | 'hamza_qata_bottom'
  | 'lam_shamsiya'
  | 'lam_qamariya'
  | 'mizan_faala'
  | 'mizan_falala'
  | 'mizan_mazid_one'
  | 'mizan_mazid_two'
  | 'mizan_mazid_three'
  | 'mizan_mahdhuf'
  | 'alif_hamza_letter'
  | 'alif_hamza_satr'
  | 'alif_mamduda'
  | 'alif_maqsura'
  | 'verb_sahih_salim'
  | 'verb_sahih_mahmuz_mudaaf'
  | 'verb_mutal_mithal'
  | 'verb_mutal_ajwaf'
  | 'verb_mutal_naqis'
  | 'mushtaq_fail_3'
  | 'mushtaq_fail_non3'
  | 'mushtaq_mafool_3'
  | 'mushtaq_mafool_non3'
  | 'mushtaq_mubalagha'
  | 'tarqim_hadhf_alif'
  | 'tarqim_ziyada'
  | 'tarqim_semicolon'
  | 'tarqim_colon_quote'
  | 'masdar_qiyasi'
  | 'masdar_sinai'
  | 'ism_zaman_makan'
  | 'ism_ala'
  | 'ism_tafdil'
  | 'bayan_tashbih_baligh'
  | 'bayan_tashbih_mufassal'
  | 'bayan_istiara_makniya'
  | 'bayan_istiara_tasrihiya'
  | 'bayan_kinaya'
  | 'maani_khabar'
  | 'maani_insha_talabi'
  | 'maani_qasr'
  | 'maani_ijaz_itnab'
  | 'badi_tibaq'
  | 'badi_muqabala'
  | 'badi_jinas'
  | 'badi_saja_taqsim';

export type SentenceLabCategory =
  | 'grammar'
  | 'grammar_verb'
  | 'spelling_hamza'
  | 'spelling_taa'
  | 'spelling_wasl'
  | 'spelling_alif'
  | 'spelling_tarqim'
  | 'morphology_mizan'
  | 'morphology_verb_type'
  | 'morphology_mushtaq'
  | 'morphology_masadir'
  | 'rhetoric_bayan'
  | 'rhetoric_maani'
  | 'rhetoric_badi';

export interface InflectionMarkMeta {
  code: InflectionMarkCode;
  category: SentenceLabCategory;
  labelAr: string;
  symbol: string;
  usageAr: string;
}

export const INFLECTION_MARKS: InflectionMarkMeta[] = [
  // Grammar inflection marks
  {
    code: 'damma',
    category: 'grammar',
    labelAr: 'الضمة (ـُ)',
    symbol: 'ـُ',
    usageAr: 'للمفرد وجمع التكسير والمؤنث السالم المرفوع',
  },
  {
    code: 'alif',
    category: 'grammar',
    labelAr: 'الألف (ا)',
    symbol: 'ا',
    usageAr: 'للمثنى المرفوع أو الأسماء الخمسة المنصوبة',
  },
  {
    code: 'waw',
    category: 'grammar',
    labelAr: 'الواو (و)',
    symbol: 'و',
    usageAr: 'لجمع المذكر السالم والأسماء الخمسة المرفوعة',
  },
  {
    code: 'fatha',
    category: 'grammar',
    labelAr: 'الفتحة (ـَ)',
    symbol: 'ـَ',
    usageAr: 'للمفرد وجمع التكسير المنصوب',
  },
  {
    code: 'yaa',
    category: 'grammar',
    labelAr: 'الياء (ي)',
    symbol: 'ي',
    usageAr: 'للمثنى وجمع المذكر السالم المنصوب أو المجرور',
  },
  {
    code: 'kasra',
    category: 'grammar',
    labelAr: 'الكسرة (ـِ)',
    symbol: 'ـِ',
    usageAr: 'للاسم المجرور أو جمع المؤنث السالم المنصوب',
  },
  // Middle Hamza spelling marks
  {
    code: 'hamza_nabira',
    category: 'spelling_hamza',
    labelAr: 'همزة على نبرة (ئـ)',
    symbol: 'ئـ',
    usageAr: 'عند وجود كسرة أو ياء ساكنة قبل الهمزة',
  },
  {
    code: 'hamza_waw',
    category: 'spelling_hamza',
    labelAr: 'همزة على واو (ؤ)',
    symbol: 'ؤ',
    usageAr: 'عندما تكون الضمة أقوى الحركتين بلا كسرة',
  },
  {
    code: 'hamza_alif',
    category: 'spelling_hamza',
    labelAr: 'همزة على ألف (أ)',
    symbol: 'أ',
    usageAr: 'عندما تكون الفتحة أقوى (فتح مع فتح أو سكون صحيح)',
  },
  {
    code: 'hamza_satr',
    category: 'spelling_hamza',
    labelAr: 'همزة على السطر (ء)',
    symbol: 'ء',
    usageAr: 'مفتوحة بعد ألف مد أو واو مد ساكنة',
  },
  // Taa Marbuta / Maftuha / Haa spelling marks
  {
    code: 'taa_marbuta',
    category: 'spelling_taa',
    labelAr: 'تاء مربوطة (ة / ـة)',
    symbol: 'ة',
    usageAr: 'تُنطق هاءً عند الوقف وتاءً عند الوصل في الأسماء',
  },
  {
    code: 'taa_maftuha',
    category: 'spelling_taa',
    labelAr: 'تاء مفتوحة (ت)',
    symbol: 'ت',
    usageAr: 'تُنطق تاءً في الوقف والوصل (الأفعال وجمع المؤنث والثلاثي ساكن الوسط)',
  },
  {
    code: 'haa_marbuta',
    category: 'spelling_taa',
    labelAr: 'هاء مربوطة بلا نقطتين (ه / ـه)',
    symbol: 'ه',
    usageAr: 'تُنطق هاءً في الوقف والوصل معًا (أصلية أو هاء ضمير)',
  },
  // Present-tense verb inflection marks (إعراب المضارع)
  {
    code: 'mudari_damma',
    category: 'grammar_verb',
    labelAr: 'الضمة الظاهرة أو المقدّرة',
    symbol: 'ـُ',
    usageAr: 'للمضارع المرفوع المتجرّد من الناصب والجازم',
  },
  {
    code: 'mudari_fatha',
    category: 'grammar_verb',
    labelAr: 'الفتحة (ـَ)',
    symbol: 'ـَ',
    usageAr: 'للمضارع المنصوب بعد أنْ أو لنْ أو كيْ أو لام التعليل',
  },
  {
    code: 'mudari_sukun',
    category: 'grammar_verb',
    labelAr: 'السكون (ـْ)',
    symbol: 'ـْ',
    usageAr: 'للمضارع الصحيح الآخر المجزوم بعد لمْ أو لا الناهية أو لام الأمر',
  },
  {
    code: 'mudari_hadhf_illa',
    category: 'grammar_verb',
    labelAr: 'حذف حرف العلة',
    symbol: 'حذف',
    usageAr: 'للمضارع المعتل الآخر عند جزمه (لم يدعُ، لا تمشِ، لم يسعَ)',
  },
  {
    code: 'mudari_thubut_nun',
    category: 'grammar_verb',
    labelAr: 'ثبوت النون',
    symbol: 'ـن',
    usageAr: 'لرفع الأفعال الخمسة (يكتبونَ، يكتبانِ، تكتبينَ)',
  },
  {
    code: 'mudari_hadhf_nun',
    category: 'grammar_verb',
    labelAr: 'حذف النون',
    symbol: 'ـوا',
    usageAr: 'لنصب وجزم الأفعال الخمسة (لن يقصروا، لم يختلفا، لا تهملي)',
  },
  // Wasl / Qata / Shamsiya / Qamariya spelling marks
  {
    code: 'hamza_wasl',
    category: 'spelling_wasl',
    labelAr: 'همزة وصل (ا)',
    symbol: 'ا',
    usageAr: 'ألف بلا همزة: أمر الثلاثي، الخماسي والسداسي، الـ، والأسماء السماعية',
  },
  {
    code: 'hamza_qata_top',
    category: 'spelling_wasl',
    labelAr: 'همزة قطع فوق الألف (أ)',
    symbol: 'أ',
    usageAr: 'همزة قطع مفتوحة أو مضمومة (الرباعي، المضارع للمتكلم، الأسماء)',
  },
  {
    code: 'hamza_qata_bottom',
    category: 'spelling_wasl',
    labelAr: 'همزة قطع تحت الألف (إ)',
    symbol: 'إ',
    usageAr: 'همزة قطع مكسورة (مصدر الرباعي مثل إخلاص، والحروف مثل إلى/إنّ)',
  },
  {
    code: 'lam_shamsiya',
    category: 'spelling_wasl',
    labelAr: 'لام شمسية مدغمة',
    symbol: 'الّـ',
    usageAr: 'تُكتب ولا تُنطق ويُشدّد الحرف بعدها (الشَّمس، السَّلام، الطَّريق)',
  },
  {
    code: 'lam_qamariya',
    category: 'spelling_wasl',
    labelAr: 'لام قمرية مظهرة',
    symbol: 'الْـ',
    usageAr: 'تُكتب وتُنطق ساكنة قبل حروف «ابغ حجك وخف عقيمه» (الْجبل، الْقمر)',
  },
  // Morphology Mizan & Mujarrad/Mazid marks
  {
    code: 'mizan_faala',
    category: 'morphology_mizan',
    labelAr: 'مجرد ثلاثي (فَعَلَ / فَعِلَ)',
    symbol: 'فعل',
    usageAr: 'جميع حروف ماضيه الثلاثة أصلية (كتبَ، فهمَ، يكتبونَ ← كتبَ)',
  },
  {
    code: 'mizan_falala',
    category: 'morphology_mizan',
    labelAr: 'مجرد رباعي (فَعْلَلَ)',
    symbol: 'فعلل',
    usageAr: 'أربعة أحرف أصلية لا يُحذف منها شيء (دحرجَ، بعثرَ، زلزلَ)',
  },
  {
    code: 'mizan_mazid_one',
    category: 'morphology_mizan',
    labelAr: 'مزيد بحرف (أَفْعَلَ / فَعَّلَ / فَاعَلَ)',
    symbol: '+١',
    usageAr: 'ثلاثي زيد عليه الهمزة أو التضعيف أو الألف (أكرمَ، حقّقَ، شاركَ)',
  },
  {
    code: 'mizan_mazid_two',
    category: 'morphology_mizan',
    labelAr: 'مزيد بحرفين (انْفَعَلَ / افْتَعَلَ / تَفَعَّلَ)',
    symbol: '+٢',
    usageAr: 'ثلاثي زيد عليه حرفان (انكسرَ، انتصرَ، تقدّمَ، تعاونَ)',
  },
  {
    code: 'mizan_mazid_three',
    category: 'morphology_mizan',
    labelAr: 'مزيد بثلاثة أحرف (اسْتَفْعَلَ)',
    symbol: '+٣',
    usageAr: 'ثلاثي زيد عليه الألف والسين والتاء للطلب غالبًا (استغفرَ، استخرجَ)',
  },
  {
    code: 'mizan_mahdhuf',
    category: 'morphology_mizan',
    labelAr: 'وزن بحذف أصل (فُلْ / عِلْ / عِلَة)',
    symbol: 'حذف',
    usageAr: 'يُحذف من الميزان ما يقابل الحرف الأصلي المحذوف (قُلْ=فُلْ، قِفْ=عِلْ)',
  },
  // End-Hamza & Soft Alif spelling marks (الهمزة المتطرفة والألف اللينة)
  {
    code: 'alif_hamza_letter',
    category: 'spelling_alif',
    labelAr: 'همزة متطرفة على حرف (أ / ؤ / ئ)',
    symbol: 'ئ/ؤ/أ',
    usageAr: 'تُكتب على حرف يناسب حركة ما قبلها (قرأ، لؤلؤ، شاطئ)',
  },
  {
    code: 'alif_hamza_satr',
    category: 'spelling_alif',
    labelAr: 'همزة متطرفة على السطر (ء)',
    symbol: 'ء',
    usageAr: 'تُكتب مفردة على السطر بعد السكون الصحيح أو حروف المد (شيء، هدوء، جزء)',
  },
  {
    code: 'alif_mamduda',
    category: 'spelling_alif',
    labelAr: 'ألف لينة قائمة (ا)',
    symbol: 'ا',
    usageAr: 'للثلاثي ذي الأصل الواوي (دعا، عصا) وفوق الثلاثي المسبوق بياء (هدايا، دنيا)',
  },
  {
    code: 'alif_maqsura',
    category: 'spelling_alif',
    labelAr: 'ألف لينة مقصورة (ى)',
    symbol: 'ى',
    usageAr: 'للثلاثي ذي الأصل اليائي (قضى، فتى) وفوق الثلاثي غير المسبوق بياء (مستشفى، استدعى)',
  },
  // Sound & Weak Verbs marks (الفعل الصحيح والمعتل)
  {
    code: 'verb_sahih_salim',
    category: 'morphology_verb_type',
    labelAr: 'فعل صحيح سالم',
    symbol: 'سالم',
    usageAr: 'ماضيه المجرد خالٍ من حروف العلة والهمز والتضعيف (سَمِعَ، كتبَ)',
  },
  {
    code: 'verb_sahih_mahmuz_mudaaf',
    category: 'morphology_verb_type',
    labelAr: 'فعل صحيح مهموز أو مضعّف',
    symbol: 'مهموز/مضعف',
    usageAr: 'أحد أصوله همزة (سألَ، قرأَ) أو تضعيف أصلي (مدَّ، شدَّ، زلزلَ)',
  },
  {
    code: 'verb_mutal_mithal',
    category: 'morphology_verb_type',
    labelAr: 'فعل معتل مثال',
    symbol: 'مثال',
    usageAr: 'أول حروفه الأصلية حرف علة (وصلَ، وعدَ، يئسَ)',
  },
  {
    code: 'verb_mutal_ajwaf',
    category: 'morphology_verb_type',
    labelAr: 'فعل معتل أجوف',
    symbol: 'أجوف',
    usageAr: 'وسط حروفه الأصلية حرف علة (قالَ، باعَ، صامَ، استعانَ)',
  },
  {
    code: 'verb_mutal_naqis',
    category: 'morphology_verb_type',
    labelAr: 'فعل معتل ناقص',
    symbol: 'ناقص',
    usageAr: 'آخر حروفه الأصلية حرف علة (دعا، سعى، قضى، رضيَ)',
  },
  // Derivatives marks (المشتقات)
  {
    code: 'mushtaq_fail_3',
    category: 'morphology_mushtaq',
    labelAr: 'اسم فاعل من ثلاثي (فَاعِل)',
    symbol: 'فاعل',
    usageAr: 'يدل على من قام بالفعل من ثلاثي (كاتِب، قائل، ساعٍ)',
  },
  {
    code: 'mushtaq_fail_non3',
    category: 'morphology_mushtaq',
    labelAr: 'اسم فاعل من غير ثلاثي (مُـ...ـِـ)',
    symbol: 'مُـ...ـِـ',
    usageAr: 'ميم مضمومة وكسر ما قبل الآخر (مُتقِن، مُجتهِد، مُخلِص)',
  },
  {
    code: 'mushtaq_mafool_3',
    category: 'morphology_mushtaq',
    labelAr: 'اسم مفعول من ثلاثي (مَفْعُول / مَبِيع)',
    symbol: 'مفعول',
    usageAr: 'يدل على من وقع عليه الفعل من ثلاثي (مكتوب، مَصُون، مَبِيع، مَقْضِيّ)',
  },
  {
    code: 'mushtaq_mafool_non3',
    category: 'morphology_mushtaq',
    labelAr: 'اسم مفعول من غير ثلاثي (مُـ...ـَـ)',
    symbol: 'مُـ...ـَـ',
    usageAr: 'ميم مضمومة وفتح ما قبل الآخر (مُكرَم، مُهذَّب، مُستخدَم)',
  },
  {
    code: 'mushtaq_mubalagha',
    category: 'morphology_mushtaq',
    labelAr: 'صيغة مبالغة',
    symbol: 'مبالغة',
    usageAr: 'تدل على كثرة الفعل على أوزان: فعّال، مفعال، فعول، فعيل، فعِل (شكور، حذر، معطاء)',
  },
  // Punctuation, Added & Omitted Letters marks (الحروف الزائدة والمحذوفة والترقيم)
  {
    code: 'tarqim_hadhf_alif',
    category: 'spelling_tarqim',
    labelAr: 'حذف الألف رسمًا لا نطقًا',
    symbol: 'حذف ا',
    usageAr: 'كلمات تُنطق فيها الألف وتُحذف كتابةً (هذا، هذه، ذلك، لكن، الرحمن، إله)',
  },
  {
    code: 'tarqim_ziyada',
    category: 'spelling_tarqim',
    labelAr: 'حرف زائد رسمًا لا نطقًا',
    symbol: 'زيادة',
    usageAr: 'الواو في (أولئك، عمرو، أولو) أو الألف الفارقة بعد واو الجماعة (كتبوا)',
  },
  {
    code: 'tarqim_semicolon',
    category: 'spelling_tarqim',
    labelAr: 'الفاصلة المنقوطة (؛)',
    symbol: '؛',
    usageAr: 'تُوضع بين جملتين إحداهما سبب أو تعليل للأخرى (اجتهدْ؛ لأنَّ النجاحَ...)',
  },
  {
    code: 'tarqim_colon_quote',
    category: 'spelling_tarqim',
    labelAr: 'النقطتان الرأسيتان والتنصيص (: «»)',
    symbol: ': «»',
    usageAr: 'تُوضع النقطتان بعد القول والتفصيل، والتنصيص للنقل الحرفي',
  },
  // Advanced Morphology marks (المصادر والمشتقات المتقدمة)
  {
    code: 'masdar_qiyasi',
    category: 'morphology_masadir',
    labelAr: 'مصدر صريح قياسي',
    symbol: 'مصدر',
    usageAr: 'مصدر رباعي أو خماسي أو سداسي (إتقان، تعليم، اجتهاد، استخراج)',
  },
  {
    code: 'masdar_sinai',
    category: 'morphology_masadir',
    labelAr: 'مصدر صناعي (ـيّة)',
    symbol: 'ـيّة',
    usageAr: 'اسم ينتهي بياء مشدّدة وتاء مربوطة ولا يُعرب نعتًا (الحرية، الإنسانية)',
  },
  {
    code: 'ism_zaman_makan',
    category: 'morphology_masadir',
    labelAr: 'اسم زمان أو مكان',
    symbol: 'مَفْعَل',
    usageAr: 'يدل على زمان الفعل أو مكانه (مَطلَع، مَوعِد، مُلتقى، مُستشفى)',
  },
  {
    code: 'ism_ala',
    category: 'morphology_masadir',
    labelAr: 'اسم آلة',
    symbol: 'آلة',
    usageAr: 'يدل على الأداة المستخدمة في الفعل (مِفتاح، مِسطرة، حاسوب، غسّالة)',
  },
  {
    code: 'ism_tafdil',
    category: 'morphology_masadir',
    labelAr: 'اسم تفضيل (أَفْعَل / فُعْلَى)',
    symbol: 'أَفْعَل',
    usageAr: 'يدل على اشتراك شيئين في صفة وزاد أحدهما (أسمى، أعظم، كبرى)',
  },
  // Rhetoric — Ilm al-Bayan marks (علم البيان)
  {
    code: 'bayan_tashbih_baligh',
    category: 'rhetoric_bayan',
    labelAr: 'تشبيه بليغ',
    symbol: 'بليغ',
    usageAr: 'يذكر المشبّه والمشبّه به فقط مع حذف الأداة ووجه الشبه (العلمُ نورٌ)',
  },
  {
    code: 'bayan_tashbih_mufassal',
    category: 'rhetoric_bayan',
    labelAr: 'تشبيه مفصّل / مجمل',
    symbol: 'تشبيه',
    usageAr: 'تشبيه تُذكر فيه الأداة مثل الكاف أو كأنّ (الجنديُّ كالأسدِ في الشجاعةِ)',
  },
  {
    code: 'bayan_istiara_makniya',
    category: 'rhetoric_bayan',
    labelAr: 'استعارة مكنية',
    symbol: 'مكنية',
    usageAr: 'حُذف فيها المشبّه به ورُمز له بشيء من لوازمه (تبسّمَ الربيعُ)',
  },
  {
    code: 'bayan_istiara_tasrihiya',
    category: 'rhetoric_bayan',
    labelAr: 'استعارة تصريحية',
    symbol: 'تصريحية',
    usageAr: 'صُرّح فيها بلفظ المشبّه به وحُذف المشبّه (عبرَ الأسودُ القناةَ)',
  },
  {
    code: 'bayan_kinaya',
    category: 'rhetoric_bayan',
    labelAr: 'كناية (عن صفة أو موصوف أو نسبة)',
    symbol: 'كناية',
    usageAr: 'لفظ أُريد به لازم معناه مع جواز إرادة المعنى الأصلي (بابُه مفتوحٌ = الكرم)',
  },
  // Rhetoric — Ilm al-Maani marks (علم المعاني)
  {
    code: 'maani_khabar',
    category: 'rhetoric_maani',
    labelAr: 'أسلوب خبري (ابتدائي / طلبي / إنكاري)',
    symbol: 'خبر',
    usageAr: 'قول يحتمل الصدق والكذب لذاته، ويؤكَّد حسب حال المخاطب (إنَّ الصدقَ لمنجٍ)',
  },
  {
    code: 'maani_insha_talabi',
    category: 'rhetoric_maani',
    labelAr: 'أسلوب إنشائي طلبي',
    symbol: 'إنشاء',
    usageAr: 'الأمر والنهي والاستفهام والنداء والتمنّي (هلْ يستوي الذين يعلمون؟)',
  },
  {
    code: 'maani_qasr',
    category: 'rhetoric_maani',
    labelAr: 'أسلوب قصر (تخصيص وتوكيد)',
    symbol: 'قصر',
    usageAr: 'تخصيص أمر بآخر بـ (إنّما) أو النفي والاستثناء أو التقديم (إنّما الأعمالُ بالنيّاتِ)',
  },
  {
    code: 'maani_ijaz_itnab',
    category: 'rhetoric_maani',
    labelAr: 'إيجاز أو إطناب',
    symbol: 'إيجاز/إطناب',
    usageAr: 'أداء المعنى الكثير بألفاظ قليلة (إيجاز) أو زيادة اللفظ لفائدة بلاغية (إطناب)',
  },
  // Rhetoric — Ilm al-Badi marks (علم البديع)
  {
    code: 'badi_tibaq',
    category: 'rhetoric_badi',
    labelAr: 'طباق (إيجاب أو سلب)',
    symbol: 'طباق',
    usageAr: 'الجمع بين لفظين متضادّين في المعنى (السرّ والعلانية، يعلم ولا يعلم)',
  },
  {
    code: 'badi_muqabala',
    category: 'rhetoric_badi',
    labelAr: 'مقابلة',
    symbol: 'مقابلة',
    usageAr: 'الإتيان بمعنيين أو أكثر ثم ما يقابلهما على الترتيب (فليضحكوا قليلًا وليبكوا كثيرًا)',
  },
  {
    code: 'badi_jinas',
    category: 'rhetoric_badi',
    labelAr: 'جناس (تام أو ناقص)',
    symbol: 'جناس',
    usageAr: 'تشابه لفظين في النطق واختلافهما في المعنى (صليتُ المغربَ في المغربِ)',
  },
  {
    code: 'badi_saja_taqsim',
    category: 'rhetoric_badi',
    labelAr: 'سجع أو حسن تقسيم',
    symbol: 'سجع/تقسيم',
    usageAr: 'اتفاق الفواصل في الحرف الأخير في النثر، أو تقسيم البيت الشعري إيقاعيًا',
  },
];

export interface SentenceLabToken {
  index: number;
  text: string;
  role: SentenceGrammaticalRole;
}

export interface SentenceLabExercise {
  code: string;
  unitCode: string;
  unitTitleAr: string;
  labCategory: SentenceLabCategory;
  relevantRoles: SentenceGrammaticalRole[];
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
  // ========== UNIT 1: وحدة الفاعل (SLAB-01 .. SLAB-08) ==========
  {
    code: 'SLAB-01',
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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
    unitCode: 'GR-UNIT-FAIL',
    unitTitleAr: 'وحدة الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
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

  // ========== UNIT 2: وحدة المبتدأ والخبر (SLAB-09 .. SLAB-11) ==========
  {
    code: 'SLAB-09',
    unitCode: 'GR-UNIT-MUBTADA',
    unitTitleAr: 'وحدة المبتدأ والخبر',
    labCategory: 'grammar',
    relevantRoles: ['mubtada', 'khabar', 'prep_phrase'],
    microSkillTag: 'خ-1',
    titleAr: 'ركنا الجملة الاسمية (المبتدأ والخبر المفرد)',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد المبتدأ والخبر والجار والمجرور بالنقر المباشر على الكلمات.',
    promptInflectionAr: 'اختر علامة رفع المبتدأ في كلمة «العلم».',
    sentenceDisplay: 'العلمُ نورٌ في الحياةِ',
    tokens: [
      { index: 0, text: 'العلمُ', role: 'mubtada' },
      { index: 1, text: 'نورٌ', role: 'khabar' },
      { index: 2, text: 'في', role: 'prep_phrase' },
      { index: 3, text: 'الحياةِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'العلم',
      wordMarked: 'العلمُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'مبتدأ مرفوع وعلامة رفعه الضمة الظاهرة لأنه مفرد.',
      explanationAr: '«العلمُ» اسم مرفوع بدأت به الجملة الاسمية، وعلامة رفعه الضمة الظاهرة.',
    },
    ruleSummaryAr: 'الجملة الاسمية تتكون من ركنين أساسيين مرفوعين: المبتدأ الذي نبدأ به الحديث، والخبر الذي يُتمّ الفائدة.',
  },
  {
    code: 'SLAB-10',
    unitCode: 'GR-UNIT-MUBTADA',
    unitTitleAr: 'وحدة المبتدأ والخبر',
    labCategory: 'grammar',
    relevantRoles: ['mubtada', 'khabar', 'prep_phrase'],
    microSkillTag: 'خ-3',
    titleAr: 'رفع المبتدأ والخبر المثنى بالألف',
    difficulty: 'متوسط',
    promptRoleAr: 'لوّن المبتدأ والخبر والجار والمجرور في الجملة الاسمية.',
    promptInflectionAr: 'ما علامة رفع الخبر في كلمة «نشيطان»؟',
    sentenceDisplay: 'العاملانِ نشيطانِ في المصنعِ',
    tokens: [
      { index: 0, text: 'العاملانِ', role: 'mubtada' },
      { index: 1, text: 'نشيطانِ', role: 'khabar' },
      { index: 2, text: 'في', role: 'prep_phrase' },
      { index: 3, text: 'المصنعِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'نشيطـ...',
      wordMarked: 'نشيطانِ',
      correctMark: 'alif',
      grammaticalCaseAr: 'خبر مرفوع وعلامة رفعه الألف لأنه مثنى.',
      explanationAr: '«نشيطانِ» خبر مرفوع بالألف نيابة عن الضمة لأنه مثنى مطابق للمبتدأ.',
    },
    ruleSummaryAr: 'يطابق الخبر المفردُ مبتدأَهُ في العدد والنوع، ويُرفع المثنى بالألف في موضع المبتدأ والخبر.',
  },
  {
    code: 'SLAB-11',
    unitCode: 'GR-UNIT-MUBTADA',
    unitTitleAr: 'وحدة المبتدأ والخبر',
    labCategory: 'grammar',
    relevantRoles: ['mubtada', 'khabar', 'prep_phrase'],
    microSkillTag: 'خ-7',
    titleAr: 'تقدّم الخبر شبه الجملة على المبتدأ النكرة',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'انتبه للتقديم والتأخير! حدّد الخبر شبه الجملة المقدّم والمبتدأ المؤخّر.',
    promptInflectionAr: 'ما علامة رفع المبتدأ المؤخّر «أزهار»؟',
    sentenceDisplay: 'في الحديقةِ أزهارٌ',
    tokens: [
      { index: 0, text: 'في', role: 'khabar' },
      { index: 1, text: 'الحديقةِ', role: 'khabar' },
      { index: 2, text: 'أزهارٌ', role: 'mubtada' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'أزهار',
      wordMarked: 'أزهارٌ',
      correctMark: 'damma',
      grammaticalCaseAr: 'مبتدأ مؤخّر مرفوع وعلامة رفعه الضمة الظاهرة لأنه جمع تكسير.',
      explanationAr: 'تقدّم شبه الجملة «في الحديقةِ» خبرًا، وجاءت النكرة «أزهارٌ» مبتدأً مؤخرًا مرفوعًا بالضمة.',
    },
    ruleSummaryAr: 'إذا بدأت الجملة الاسمية بشبه جملة (جار ومجرور أو ظرف) تلاه اسم نكرة مرفوع، كان شبه الجملة خبرًا مقدمًا والاسم مبتدأً مؤخرًا.',
  },

  // ========== UNIT 3: وحدة المفعول به (SLAB-12 .. SLAB-14) ==========
  {
    code: 'SLAB-12',
    unitCode: 'GR-UNIT-MAFOOL',
    unitTitleAr: 'وحدة المفعول به',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
    microSkillTag: 'م-2',
    titleAr: 'نصب المفعول به جمع المذكر السالم بالياء',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل والمفعول به في الجملة الآتية.',
    promptInflectionAr: 'ما علامة نصب المفعول به «المتفوقين»؟',
    sentenceDisplay: 'كرّمَ المديرُ المتفوقِينَ',
    tokens: [
      { index: 0, text: 'كرّمَ', role: 'verb' },
      { index: 1, text: 'المديرُ', role: 'subject' },
      { index: 2, text: 'المتفوقِينَ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'المتفوقـ...نَ',
      wordMarked: 'المتفوقِينَ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الياء لأنه جمع مذكر سالم.',
      explanationAr: 'وقع التكريم على «المتفوقِينَ»، وجمع المذكر السالم يُنصب بالياء لا بالواو.',
    },
    ruleSummaryAr: 'المفعول به منصوب دائمًا؛ وعلامة نصبه الياء في المثنى وجمع المذكر السالم.',
  },
  {
    code: 'SLAB-13',
    unitCode: 'GR-UNIT-MAFOOL',
    unitTitleAr: 'وحدة المفعول به',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
    microSkillTag: 'م-3',
    titleAr: 'نصب المفعول به جمع المؤنث السالم بالكسرة',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به والجار والمجرور.',
    promptInflectionAr: 'ما علامة نصب المفعول به «الفائزات»؟',
    sentenceDisplay: 'شجّعتِ المعلمةُ الفائزاتِ في المسابقةِ',
    tokens: [
      { index: 0, text: 'شجّعتِ', role: 'verb' },
      { index: 1, text: 'المعلمةُ', role: 'subject' },
      { index: 2, text: 'الفائزاتِ', role: 'object' },
      { index: 3, text: 'في', role: 'prep_phrase' },
      { index: 4, text: 'المسابقةِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'الفائزات',
      wordMarked: 'الفائزاتِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الكسرة نيابةً عن الفتحة لأنه جمع مؤنث سالم.',
      explanationAr: 'جمع المؤنث السالم يُنصب بالكسرة نيابةً عن الفتحة ولا يُضبط بالفتحة أبدًا.',
    },
    ruleSummaryAr: 'جمع المؤنث السالم يُرفع بالضمة ويُنصب ويُجر بالكسرة.',
  },
  {
    code: 'SLAB-14',
    unitCode: 'GR-UNIT-MAFOOL',
    unitTitleAr: 'وحدة المفعول به',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object'],
    microSkillTag: 'م-3',
    titleAr: 'نصب المفعول به من الأسماء الخمسة بالألف',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فكّك أركان الجملة الفعلية: الفعل والفاعل والمفعول به.',
    promptInflectionAr: 'ما علامة نصب المفعول به «أخاك»؟',
    sentenceDisplay: 'ساعدَ الولدُ أخاكَ',
    tokens: [
      { index: 0, text: 'ساعدَ', role: 'verb' },
      { index: 1, text: 'الولدُ', role: 'subject' },
      { index: 2, text: 'أخاكَ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'أخـ...كَ',
      wordMarked: 'أخاكَ',
      correctMark: 'alif',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الألف لأنه من الأسماء الخمسة.',
      explanationAr: 'الأسماء الخمسة تُنصب بالألف؛ لذا نقول «أخاكَ» لا «أخوكَ» ولا «أخيكَ».',
    },
    ruleSummaryAr: 'الأسماء الخمسة (أب، أخ، حم، فو، ذو) تُرفع بالواو وتُنصب بالألف وتُجر بالياء.',
  },

  // ========== UNIT 4: وحدة كان وأخواتها (SLAB-15 .. SLAB-17) ==========
  {
    code: 'SLAB-15',
    unitCode: 'GR-UNIT-KANA',
    unitTitleAr: 'وحدة كان وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar'],
    microSkillTag: 'ك-2',
    titleAr: 'عمل كان وأخواتها (رفع الاسم ونصب الخبر)',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل الناسخ، واسم الناسخ المرفوع، وخبر الناسخ المنصوب.',
    promptInflectionAr: 'اختر علامة نصب خبر «أصبح» في كلمة «معتدلًا».',
    sentenceDisplay: 'أصبحَ الجوُّ معتدلًا',
    tokens: [
      { index: 0, text: 'أصبحَ', role: 'nasikh' },
      { index: 1, text: 'الجوُّ', role: 'mubtada' },
      { index: 2, text: 'معتدلًا', role: 'khabar' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'معتدل',
      wordMarked: 'معتدلًا',
      correctMark: 'fatha',
      grammaticalCaseAr: 'خبر أصبح منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: 'كان وأخواتها ترفع المبتدأ اسمًا لها وتنصب الخبر؛ والمفرد يُنصب بالفتحة.',
    },
    ruleSummaryAr: 'كان وأخواتها أفعال ناسخة تدخل على الجملة الاسمية فترفع الاسم وتنصب الخبر.',
  },
  {
    code: 'SLAB-16',
    unitCode: 'GR-UNIT-KANA',
    unitTitleAr: 'وحدة كان وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar', 'prep_phrase'],
    microSkillTag: 'ك-4',
    titleAr: 'اسم كان بالواو وخبرها بالياء',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل الناسخ واسمه المرفوع وخبره المنصوب والجار والمجرور.',
    promptInflectionAr: 'ما علامة نصب خبر «ظلّ» في كلمة «مخلصين»؟',
    sentenceDisplay: 'ظلّ المعلمونَ مخلصينَ في العملِ',
    tokens: [
      { index: 0, text: 'ظلّ', role: 'nasikh' },
      { index: 1, text: 'المعلمونَ', role: 'mubtada' },
      { index: 2, text: 'مخلصينَ', role: 'khabar' },
      { index: 3, text: 'في', role: 'prep_phrase' },
      { index: 4, text: 'العملِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'مخلصـ...نَ',
      wordMarked: 'مخلصينَ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'خبر ظلّ منصوب وعلامة نصبه الياء لأنه جمع مذكر سالم.',
      explanationAr: 'رُفع اسم ظلّ بالواو (المعلمونَ) ونُصب خبرها بالياء (مخلصينَ).',
    },
    ruleSummaryAr: 'مع جمع المذكر السالم يظهر التضاد بوضوح في جملة كان: الاسم بالواو (مرفوع) والخبر بالياء (منصوب).',
  },
  {
    code: 'SLAB-17',
    unitCode: 'GR-UNIT-KANA',
    unitTitleAr: 'وحدة كان وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar'],
    microSkillTag: 'ك-7',
    titleAr: 'تقدّم خبر كان شبه الجملة على اسمها',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فكّك الجملة بدقة: الفعل الناسخ، وخبره شبه الجملة المقدّم، واسمه المؤخّر.',
    promptInflectionAr: 'ما علامة رفع اسم «كان» المؤخّر «حارس»؟',
    sentenceDisplay: 'كانَ أمامَ البابِ حارسٌ',
    tokens: [
      { index: 0, text: 'كانَ', role: 'nasikh' },
      { index: 1, text: 'أمامَ', role: 'khabar' },
      { index: 2, text: 'البابِ', role: 'khabar' },
      { index: 3, text: 'حارسٌ', role: 'mubtada' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'حارس',
      wordMarked: 'حارسٌ',
      correctMark: 'damma',
      grammaticalCaseAr: 'اسم كان مؤخر مرفوع وعلامة رفعه الضمة الظاهرة.',
      explanationAr: '«أمامَ البابِ» شبه جملة خبر كان مقدم، و«حارسٌ» اسم كان مؤخر مرفوع بالضمة.',
    },
    ruleSummaryAr: 'قد يتقدم خبر كان شبه الجملة على اسمها النكرة المرفوع؛ فانتبه لمعنى الجملة وحركة الرفع.',
  },

  // ========== UNIT 5: وحدة إنّ وأخواتها (SLAB-18 .. SLAB-20) ==========
  {
    code: 'SLAB-18',
    unitCode: 'GR-UNIT-INNA',
    unitTitleAr: 'وحدة إنّ وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar'],
    microSkillTag: 'ن-2',
    titleAr: 'عمل إنّ وأخواتها (نصب الاسم ورفع الخبر)',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الحرف الناسخ، واسم إنّ المنصوب، وخبر إنّ المرفوع.',
    promptInflectionAr: 'اختر علامة نصب اسم «إنّ» في كلمة «الصدق».',
    sentenceDisplay: 'إنّ الصدقَ منجاةٌ',
    tokens: [
      { index: 0, text: 'إنّ', role: 'nasikh' },
      { index: 1, text: 'الصدقَ', role: 'mubtada' },
      { index: 2, text: 'منجاةٌ', role: 'khabar' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الصدق',
      wordMarked: 'الصدقَ',
      correctMark: 'fatha',
      grammaticalCaseAr: 'اسم إنّ منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: 'إنّ وأخواتها تعمل عكس عمل كان: تنصب الاسم (الصدقَ) وترفع الخبر (منجاةٌ).',
    },
    ruleSummaryAr: 'إنّ وأخواتها حروف ناسخة تنصب المبتدأ ويُسمى اسمها، وترفع الخبر ويُسمى خبرها.',
  },
  {
    code: 'SLAB-19',
    unitCode: 'GR-UNIT-INNA',
    unitTitleAr: 'وحدة إنّ وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar', 'prep_phrase'],
    microSkillTag: 'ن-3',
    titleAr: 'اسم إنّ بالياء وخبرها بالواو',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الحرف الناسخ واسمه المنصوب وخبره المرفوع والجار والمجرور.',
    promptInflectionAr: 'ما علامة رفع خبر «إنّ» في كلمة «بارعون»؟',
    sentenceDisplay: 'إنّ المهندسينَ بارعونَ في التصميمِ',
    tokens: [
      { index: 0, text: 'إنّ', role: 'nasikh' },
      { index: 1, text: 'المهندسينَ', role: 'mubtada' },
      { index: 2, text: 'بارعونَ', role: 'khabar' },
      { index: 3, text: 'في', role: 'prep_phrase' },
      { index: 4, text: 'التصميمِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'بارعـ...نَ',
      wordMarked: 'بارعونَ',
      correctMark: 'waw',
      grammaticalCaseAr: 'خبر إنّ مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
      explanationAr: 'نُصب اسم إنّ بالياء (المهندسينَ) ورُفع خبرها بالواو (بارعونَ).',
    },
    ruleSummaryAr: 'في جملة إنّ مع جمع المذكر السالم يُكتب الاسم بالياء (منصوبًا) والخبر بالواو (مرفوعًا).',
  },
  {
    code: 'SLAB-20',
    unitCode: 'GR-UNIT-INNA',
    unitTitleAr: 'وحدة إنّ وأخواتها',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'khabar'],
    microSkillTag: 'ن-7',
    titleAr: 'تقدّم خبر إنّ شبه الجملة على اسمها المنصوب',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'ميّز الحرف الناسخ، وخبره المقدّم، واسمه المؤخّر المنصوب.',
    promptInflectionAr: 'ما علامة نصب اسم «إنّ» المؤخّر «نجاة»؟',
    sentenceDisplay: 'إنّ في الصدقِ نجاةً',
    tokens: [
      { index: 0, text: 'إنّ', role: 'nasikh' },
      { index: 1, text: 'في', role: 'khabar' },
      { index: 2, text: 'الصدقِ', role: 'khabar' },
      { index: 3, text: 'نجاةً', role: 'mubtada' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'نجاة',
      wordMarked: 'نجاةً',
      correctMark: 'fatha',
      grammaticalCaseAr: 'اسم إنّ مؤخر منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: '«في الصدقِ» شبه جملة خبر إنّ مقدم، و«نجاةً» اسم إنّ مؤخر منصوب بالفتحة.',
    },
    ruleSummaryAr: 'عندما يلي «إنّ» جار ومجرور ثم اسم نكرة منصوب، يكون الجار والمجرور خبرًا مقدمًا والاسم المنصوب اسم إنّ مؤخرًا.',
  },

  // ========== UNIT 6: وحدة المجرور والإضافة (SLAB-21 .. SLAB-23) ==========
  {
    code: 'SLAB-21',
    unitCode: 'GR-UNIT-MAJRUR',
    unitTitleAr: 'وحدة المجرور والإضافة',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'prep_phrase'],
    microSkillTag: 'ج-3',
    titleAr: 'الجر بالياء في جمع المذكر السالم',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل وشبه الجملة (حرف الجر والاسم المجرور).',
    promptInflectionAr: 'ما علامة جرّ الاسم المجرور «المتفوقين» بعد «على»؟',
    sentenceDisplay: 'أثنى المديرُ على المتفوقِينَ',
    tokens: [
      { index: 0, text: 'أثنى', role: 'verb' },
      { index: 1, text: 'المديرُ', role: 'subject' },
      { index: 2, text: 'على', role: 'prep_phrase' },
      { index: 3, text: 'المتفوقِينَ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'المتفوقـ...نَ',
      wordMarked: 'المتفوقِينَ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'اسم مجرور بحرف الجر «على» وعلامة جرّه الياء لأنه جمع مذكر سالم.',
      explanationAr: 'جمع المذكر السالم يُجر بالياء بعد حروف الجر؛ فنكتب «على المتفوقِينَ».',
    },
    ruleSummaryAr: 'يُجر المثنى وجمع المذكر السالم والأسماء الخمسة بالياء نيابةً عن الكسرة.',
  },
  {
    code: 'SLAB-22',
    unitCode: 'GR-UNIT-MAJRUR',
    unitTitleAr: 'وحدة المجرور والإضافة',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'prep_phrase'],
    microSkillTag: 'ج-4',
    titleAr: 'تركيب الإضافة (المضاف والمضاف إليه)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به (المضاف) ثم المضاف إليه المجرور.',
    promptInflectionAr: 'اضبط آخر المضاف إليه «المدرسة» بالعلامة الصحيحة.',
    sentenceDisplay: 'فتحَ الحارسُ بابَ المدرسةِ',
    tokens: [
      { index: 0, text: 'فتحَ', role: 'verb' },
      { index: 1, text: 'الحارسُ', role: 'subject' },
      { index: 2, text: 'بابَ', role: 'object' },
      { index: 3, text: 'المدرسةِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'المدرسة',
      wordMarked: 'المدرسةِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'مضاف إليه مجرور وعلامة جرّه الكسرة الظاهرة.',
      explanationAr: '«بابَ» مضاف (مفعول به منصوب)، و«المدرسةِ» مضاف إليه مجرور بالكسرة.',
    },
    ruleSummaryAr: 'المضاف يُعرب حسب موقعه في الجملة بلا تنوين، أما المضاف إليه فمجرور دائمًا.',
  },
  {
    code: 'SLAB-23',
    unitCode: 'GR-UNIT-MAJRUR',
    unitTitleAr: 'وحدة المجرور والإضافة',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'prep_phrase'],
    microSkillTag: 'ج-6',
    titleAr: 'المضاف إليه بعد الظرف والجر بالياء',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الفعل والفاعل وتركيب الظرف والمضاف إليه.',
    promptInflectionAr: 'ما علامة جرّ المضاف إليه «الشجرتين» بعد الظرف «بين»؟',
    sentenceDisplay: 'جلسَ المسافرُ بينَ الشجرتَينِ',
    tokens: [
      { index: 0, text: 'جلسَ', role: 'verb' },
      { index: 1, text: 'المسافرُ', role: 'subject' },
      { index: 2, text: 'بينَ', role: 'prep_phrase' },
      { index: 3, text: 'الشجرتَينِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'الشجرتـ...نِ',
      wordMarked: 'الشجرتَينِ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'مضاف إليه مجرور وعلامة جرّه الياء لأنه مثنى.',
      explanationAr: 'ما بعد الظرف «بينَ» يُعرب مضافًا إليه، والمثنى يُجر بالياء.',
    },
    ruleSummaryAr: 'الاسم الواقع بعد الظروف غير المنوّنة (بينَ، فوقَ، تحتَ، أمامَ) يُعرب مضافًا إليه مجرورًا.',
  },

  // ========== UNIT 7: وحدة النعت والحال (SLAB-24 .. SLAB-26) ==========
  {
    code: 'SLAB-24',
    unitCode: 'GR-UNIT-NAAT-HAL',
    unitTitleAr: 'وحدة النعت والحال',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'modifier'],
    microSkillTag: 'ص-2',
    titleAr: 'النعت المفرد ومطابقته للمنعوت',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل والمفعول به (المنعوت) ثم النعت.',
    promptInflectionAr: 'اختر علامة نصب النعت «المفيد» التابع لـ «الكتابَ».',
    sentenceDisplay: 'قرأَ الطالبُ الكتابَ المفيدَ',
    tokens: [
      { index: 0, text: 'قرأَ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'subject' },
      { index: 2, text: 'الكتابَ', role: 'object' },
      { index: 3, text: 'المفيدَ', role: 'modifier' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'المفيد',
      wordMarked: 'المفيدَ',
      correctMark: 'fatha',
      grammaticalCaseAr: 'نعت منصوب وعلامة نصبه الفتحة الظاهرة لأنه يتبع المنعوت «الكتابَ».',
      explanationAr: 'النعت يتبع منعوته في الإعراب والتعريف؛ ولأن «الكتابَ» منصوب بالفتحة نُصب النعت بالفتحة.',
    },
    ruleSummaryAr: 'النعت المفرد يطابق منعوته في أربعة أمور: الإعراب، والتعريف أو التنكير، والنوع، والعدد.',
  },
  {
    code: 'SLAB-25',
    unitCode: 'GR-UNIT-NAAT-HAL',
    unitTitleAr: 'وحدة النعت والحال',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'modifier', 'prep_phrase'],
    microSkillTag: 'ص-5',
    titleAr: 'الحال المفردة المنصوبة بالياء',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل (صاحب الحال المعرفة) والجار والمجرور ثم الحال.',
    promptInflectionAr: 'ما علامة نصب الحال «فرحين»؟',
    sentenceDisplay: 'رجعَ اللاعبونَ من المباراةِ فرحِينَ',
    tokens: [
      { index: 0, text: 'رجعَ', role: 'verb' },
      { index: 1, text: 'اللاعبونَ', role: 'subject' },
      { index: 2, text: 'من', role: 'prep_phrase' },
      { index: 3, text: 'المباراةِ', role: 'prep_phrase' },
      { index: 4, text: 'فرحِينَ', role: 'modifier' },
    ],
    inflectionTarget: {
      tokenIndex: 4,
      wordUnmarked: 'فرحـ...نَ',
      wordMarked: 'فرحِينَ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'حال منصوبة وعلامة نصبها الياء لأنها جمع مذكر سالم.',
      explanationAr: 'الحال نكرة منصوبة دائمًا حتى لو كان صاحبها (اللاعبونَ) فاعلًا مرفوعًا بالواو.',
    },
    ruleSummaryAr: 'الحال المفردة نكرة منصوبة تبيّن هيئة صاحبها المعرفة، ونسأل عنها بـ (كيفَ؟).',
  },
  {
    code: 'SLAB-26',
    unitCode: 'GR-UNIT-NAAT-HAL',
    unitTitleAr: 'وحدة النعت والحال',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'modifier'],
    microSkillTag: 'ص-7',
    titleAr: 'التمييز الدقيق بين الحال (نكرة منصوبة) والنعت',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فكّك الجملة بتلوين الفعل والفاعل المعرفة ثم الحال النكرة المنصوبة.',
    promptInflectionAr: 'ما علامة نصب الحال «منصتات» لجمع المؤنث السالم؟',
    sentenceDisplay: 'استمعتِ الطالباتُ منصتاتٍ',
    tokens: [
      { index: 0, text: 'استمعتِ', role: 'verb' },
      { index: 1, text: 'الطالباتُ', role: 'subject' },
      { index: 2, text: 'منصتاتٍ', role: 'modifier' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'منصتات',
      wordMarked: 'منصتاتٍ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'حال منصوبة وعلامة نصبها الكسرة نيابةً عن الفتحة لأنها جمع مؤنث سالم.',
      explanationAr: '«الطالباتُ» معرفة مرفوعة و«منصتاتٍ» نكرة منصوبة بالكسرة تبيّن هيئتهن وقت الاستماع.',
    },
    ruleSummaryAr: 'الفرق الحاسم: النعت يطابق المنعوت في التعريف والإعراب، أما الحال فنكرة منصوبة دائمًا وصاحبها معرفة.',
  },

  // ========== UNIT 8: وحدة الهمزة المتوسطة (SLAB-27 .. SLAB-29) ==========
  {
    code: 'SLAB-27',
    unitCode: 'SP-UNIT-HAMZA',
    unitTitleAr: 'وحدة الهمزة المتوسطة',
    labCategory: 'spelling_hamza',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'هـ-2',
    titleAr: 'رسم الهمزة المتوسطة على نبرة (غلبة الكسرة)',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر لتحديد الكلمة التي تشتمل على همزة متوسطة في الجملة.',
    promptInflectionAr: 'اختر الرسم الإملائي الصحيح للهمزة المتوسطة في «سُـ...ـلَ».',
    sentenceDisplay: 'سُئِلَ الطالبُ عن الدرسِ',
    tokens: [
      { index: 0, text: 'سُئِلَ', role: 'spelling_target' },
      { index: 1, text: 'الطالبُ', role: 'other' },
      { index: 2, text: 'عن', role: 'other' },
      { index: 3, text: 'الدرسِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'سُـ...ـلَ',
      wordMarked: 'سُئِلَ',
      correctMark: 'hamza_nabira',
      grammaticalCaseAr: 'همزة متوسطة مكسورة وما قبلها مضموم، والكسرة أقوى من الضمة.',
      explanationAr: 'الكسرة هي أقوى الحركات في سلّم الهمزة المتوسطة، لذا تغلب الضمة وتُرسم الهمزة على نبرة (ئـ).',
    },
    ruleSummaryAr: 'تُكتب الهمزة المتوسطة على نبرة (ئـ) متى وُجدت كسرة في حركتها أو حركة ما قبلها، أو سبقتها ياء ساكنة.',
  },
  {
    code: 'SLAB-28',
    unitCode: 'SP-UNIT-HAMZA',
    unitTitleAr: 'وحدة الهمزة المتوسطة',
    labCategory: 'spelling_hamza',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'هـ-3',
    titleAr: 'رسم الهمزة المتوسطة على واو (غلبة الضمة)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الكلمة التي تحتوي على همزة متوسطة داخل الجملة.',
    promptInflectionAr: 'اختر الرسم الصحيح للهمزة المتوسطة في كلمة «التفا...ل».',
    sentenceDisplay: 'التفاؤلُ يصنعُ النجاحَ',
    tokens: [
      { index: 0, text: 'التفاؤلُ', role: 'spelling_target' },
      { index: 1, text: 'يصنعُ', role: 'other' },
      { index: 2, text: 'النجاحَ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'التفا...لُ',
      wordMarked: 'التفاؤلُ',
      correctMark: 'hamza_waw',
      grammaticalCaseAr: 'همزة متوسطة مضمومة بعد ألف مدّ ساكنة، والضمة أقوى من السكون.',
      explanationAr: 'لأن الهمزة مضمومة وما قبلها ساكن ولا توجد كسرة، تُكتب على واو (ؤ): «التفاؤلُ».',
    },
    ruleSummaryAr: 'تُكتب الهمزة المتوسطة على واو (ؤ) حين تكون الضمة أقوى الحركتين دون وجود كسرة.',
  },
  {
    code: 'SLAB-29',
    unitCode: 'SP-UNIT-HAMZA',
    unitTitleAr: 'وحدة الهمزة المتوسطة',
    labCategory: 'spelling_hamza',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'هـ-5',
    titleAr: 'الهمزة المتوسطة المفتوحة بعد ألف مدّ (على السطر)',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الكلمة التي تشتمل على الهمزة المتوسطة المفردة على السطر.',
    promptInflectionAr: 'اختر الرسم الصحيح للهمزة المتوسطة في كلمة «القرا...ةُ».',
    sentenceDisplay: 'القراءةُ تنمّي العقلَ',
    tokens: [
      { index: 0, text: 'القراءةُ', role: 'spelling_target' },
      { index: 1, text: 'تنمّي', role: 'other' },
      { index: 2, text: 'العقلَ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'القرا...ةُ',
      wordMarked: 'القراءةُ',
      correctMark: 'hamza_satr',
      grammaticalCaseAr: 'همزة متوسطة مفتوحة بعد ألف مدّ ساكنة فتُرسم منفردة على السطر.',
      explanationAr: 'تُكتب الهمزة المتوسطة على السطر (ء) إذا جاءت مفتوحة بعد ألف مد أو واو مد ساكنة مثل «قراءة» و«مروءة».',
    },
    ruleSummaryAr: 'الهمزة المتوسطة المفتوحة بعد ألف مد أو واو مد تُرسم منفردة على السطر (ء) منعًا لتوالي الأمثال.',
  },

  // ========== UNIT 9: وحدة التاء المربوطة والمفتوحة والهاء (SLAB-30 .. SLAB-32) ==========
  {
    code: 'SLAB-30',
    unitCode: 'SP-UNIT-TAA',
    unitTitleAr: 'وحدة التاء المربوطة والمفتوحة والهاء',
    labCategory: 'spelling_taa',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ت-2',
    titleAr: 'رسم التاء المربوطة في الأسماء المؤنثة',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الكلمة المختومة بتاء مربوطة في الجملة الآتية.',
    promptInflectionAr: 'اختر الحرف الصحيح لآخر كلمة «المدرسـ...» عند الوصل والوقف.',
    sentenceDisplay: 'المدرسةُ منارةُ العلمِ',
    tokens: [
      { index: 0, text: 'المدرسةُ', role: 'spelling_target' },
      { index: 1, text: 'منارةُ', role: 'spelling_target' },
      { index: 2, text: 'العلمِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'المدرسـ...',
      wordMarked: 'المدرسةُ',
      correctMark: 'taa_marbuta',
      grammaticalCaseAr: 'اسم مفرد مؤنث يُنطق هاءً عند الوقف وتاءً عند الوصل فيُكتب بالتاء المربوطة (ة).',
      explanationAr: 'ننطقها وقفًا «المدرسهْ» ووصلًا «المدرسةُ منارةُ»، لذا تُكتب بتاء مربوطة بنقطتين.',
    },
    ruleSummaryAr: 'التاء المربوطة (ة) تأتي في الأسماء فقط، وتُنطق هاءً عند الوقف وتاءً عند الوصل والحركة.',
  },
  {
    code: 'SLAB-31',
    unitCode: 'SP-UNIT-TAA',
    unitTitleAr: 'وحدة التاء المربوطة والمفتوحة والهاء',
    labCategory: 'spelling_taa',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ت-4',
    titleAr: 'رسم التاء المفتوحة في الفعل وجمع المؤنث السالم',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الكلمتين المختومتين بتاء مفتوحة داخل الجملة.',
    promptInflectionAr: 'اختر الحرف الصحيح لآخر كلمة «الطالبا...» (جمع مؤنث سالم).',
    sentenceDisplay: 'نجحتِ الطالباتُ في الاختبارِ',
    tokens: [
      { index: 0, text: 'نجحتِ', role: 'spelling_target' },
      { index: 1, text: 'الطالباتُ', role: 'spelling_target' },
      { index: 2, text: 'في', role: 'other' },
      { index: 3, text: 'الاختبارِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الطالبا...',
      wordMarked: 'الطالباتُ',
      correctMark: 'taa_maftuha',
      grammaticalCaseAr: 'جمع مؤنث سالم يُنطق تاءً عند الوقف والوصل معًا فيُكتب بالتاء المفتوحة (ت).',
      explanationAr: 'جمع المؤنث السالم وتاء الأفعال (نجحتْ) تُكتب دائمًا بالتاء المفتوحة (ت).',
    },
    ruleSummaryAr: 'التاء المفتوحة (ت) تُنطق تاءً في الوقف والوصل معًا، وتكون في الأفعال وجمع المؤنث السالم والاسم الثلاثي ساكن الوسط.',
  },
  {
    code: 'SLAB-32',
    unitCode: 'SP-UNIT-TAA',
    unitTitleAr: 'وحدة التاء المربوطة والمفتوحة والهاء',
    labCategory: 'spelling_taa',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ت-5',
    titleAr: 'الهاء المربوطة بلا نقطتين (الأصلية وهاء الضمير)',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الكلمتين المختومتين بهاء مربوطة بلا نقطتين في الجملة.',
    promptInflectionAr: 'اختر الحرف الصحيح لآخر كلمة «ميا...» (تُنطق هاءً وقفًا ووصلًا).',
    sentenceDisplay: 'سقى البستانيُّ زرعَهُ بمياهٍ عذبةٍ',
    tokens: [
      { index: 0, text: 'سقى', role: 'other' },
      { index: 1, text: 'البستانيُّ', role: 'other' },
      { index: 2, text: 'زرعَهُ', role: 'spelling_target' },
      { index: 3, text: 'بمياهٍ', role: 'spelling_target' },
      { index: 4, text: 'عذبةٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'بميا...',
      wordMarked: 'بمياهٍ',
      correctMark: 'haa_marbuta',
      grammaticalCaseAr: 'هاء أصلية تُنطق هاءً عند الوقف وعند الوصل معًا فتُكتب بلا نقطتين (ه).',
      explanationAr: 'نقول «مياهْ» وقفًا و«بمياهٍ عذبةٍ» وصلًا بالهاء في الحالتين، ومثلها هاء الضمير في «زرعَهُ».',
    },
    ruleSummaryAr: 'الهاء المربوطة (ه / ـه) لا تُوضع فوقها نقطتان أبدًا لأنها تُنطق هاءً في الوقف والوصل معًا.',
  },
  // ========== BATCH 1 — UNIT GR-1: أقسام الكلمة وعلاماتها (SLAB-33 .. SLAB-35) ==========
  {
    code: 'SLAB-33',
    unitCode: 'GR-UNIT-KALIMA',
    unitTitleAr: 'وحدة أقسام الكلمة وعلاماتها',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'noun_word', 'particle'],
    microSkillTag: 'ق-1',
    titleAr: 'تصنيف الاسم والفعل والحرف في جملة متكاملة',
    difficulty: 'أساسي',
    promptRoleAr: 'صنّف كلمات الجملة إلى: فعل، واسم، وحرف.',
    promptInflectionAr: 'اختر علامة الجر الأصلية المناسبة للاسم المجرور «المكتبة» بعد حرف الجر «في».',
    sentenceDisplay: 'قرأَ الطالبُ كتابًا في المكتبةِ',
    tokens: [
      { index: 0, text: 'قرأَ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'noun_word' },
      { index: 2, text: 'كتابًا', role: 'noun_word' },
      { index: 3, text: 'في', role: 'particle' },
      { index: 4, text: 'المكتبةِ', role: 'noun_word' },
    ],
    inflectionTarget: {
      tokenIndex: 4,
      wordUnmarked: 'المكتبة',
      wordMarked: 'المكتبةِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'اسم مجرور بحرف الجر «في» وعلامة جره الكسرة الظاهرة (والجر من علامات الاسم).',
      explanationAr: 'دخول حرف الجر «في» ووجود (الـ) علامتان صريحتان لاسمية «المكتبةِ»، وعلامة جر المفرد الكسرة.',
    },
    ruleSummaryAr: 'الكلمة ثلاثة أقسام: فعل يدل على حدث وزمن (قرأَ)، واسم يقبل الـ والتنوين والجر (الطالبُ، كتابًا، المكتبةِ)، وحرف رابط (في).',
  },
  {
    code: 'SLAB-34',
    unitCode: 'GR-UNIT-KALIMA',
    unitTitleAr: 'وحدة أقسام الكلمة وعلاماتها',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'noun_word', 'particle'],
    microSkillTag: 'ق-4',
    titleAr: 'التمييز بين الفعل المضارع والمصدر (الاسم)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل المضارع والأسماء والحرف داخل الجملة.',
    promptInflectionAr: 'اضبط آخر الاسم المنصوب «القراءة» الذي يقبل (الـ) التعريف.',
    sentenceDisplay: 'يحبُّ التلميذُ القراءةَ في الصباحِ',
    tokens: [
      { index: 0, text: 'يحبُّ', role: 'verb' },
      { index: 1, text: 'التلميذُ', role: 'noun_word' },
      { index: 2, text: 'القراءةَ', role: 'noun_word' },
      { index: 3, text: 'في', role: 'particle' },
      { index: 4, text: 'الصباحِ', role: 'noun_word' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'القراءة',
      wordMarked: 'القراءةَ',
      correctMark: 'fatha',
      grammaticalCaseAr: 'اسم مصدر يقع مفعولًا به منصوبًا وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: '«القراءةَ» اسم وليست فعلًا لأنها تقبل (الـ) ولا تقترن بزمن، وتُنصب هنا بالفتحة.',
    },
    ruleSummaryAr: 'المصدر مثل «القراءة» اسم يقبل (الـ) والتنوين ولا يقترن بزمن، بينما «يحبُّ» فعل مضارع يقبل (سوف ولم).',
  },
  {
    code: 'SLAB-35',
    unitCode: 'GR-UNIT-KALIMA',
    unitTitleAr: 'وحدة أقسام الكلمة وعلاماتها',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'noun_word', 'particle'],
    microSkillTag: 'ق-7',
    titleAr: 'التمييز السياقي بين الفعل الماضي والاسم والحرف',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'فرّق بين الفعل «عَلَا» والحرف «عَلَى» والأسماء في الجملة.',
    promptInflectionAr: 'اختر علامة رفع الاسم «صوت» في الجملة.',
    sentenceDisplay: 'عَلَا صوتُ الحقِّ عَلَى الباطلِ',
    tokens: [
      { index: 0, text: 'عَلَا', role: 'verb' },
      { index: 1, text: 'صوتُ', role: 'noun_word' },
      { index: 2, text: 'الحقِّ', role: 'noun_word' },
      { index: 3, text: 'عَلَى', role: 'particle' },
      { index: 4, text: 'الباطلِ', role: 'noun_word' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'صوت',
      wordMarked: 'صوتُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'اسم فاعل للفعل «عَلَا» مرفوع وعلامة رفعه الضمة الظاهرة.',
      explanationAr: '«عَلَا» فعل ماضٍ بمعنى ارتفع، و«صوتُ» اسم مرفوع بالضمة، و«عَلَى» حرف جر.',
    },
    ruleSummaryAr: 'السياق والمعنى والتشكيل تميّز الكلمات المتشابهة: «عَلَا» فعل ماضٍ (ارتفع) و«عَلَى» حرف جر.',
  },
  // ========== BATCH 1 — UNIT GR-2: المعرب والمبني وعلامات الإعراب (SLAB-36 .. SLAB-38) ==========
  {
    code: 'SLAB-36',
    unitCode: 'GR-UNIT-IRAB',
    unitTitleAr: 'وحدة المعرب والمبني وعلامات الإعراب',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object'],
    microSkillTag: 'ع-4',
    titleAr: 'علامة النصب الفرعية في المثنى',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل والمفعول به المثنّى في الجملة.',
    promptInflectionAr: 'اختر العلامة الإعرابية الفرعية لنصب المثنى «قصتينِ».',
    sentenceDisplay: 'قرأَ الطالبُ قصتينِ مفيدتينِ',
    tokens: [
      { index: 0, text: 'قرأَ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'subject' },
      { index: 2, text: 'قصتينِ', role: 'object' },
      { index: 3, text: 'مفيدتينِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'قصتـ...ـنِ',
      wordMarked: 'قصتينِ',
      correctMark: 'yaa',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الياء نيابةً عن الفتحة لأنه مثنى.',
      explanationAr: 'المثنى يُعرب بعلامات فرعية: الألف في الرفع، والياء في حالتي النصب والجر.',
    },
    ruleSummaryAr: 'المثنى يُرفع بالألف (قصتانِ) ويُنصب ويُجر بالياء (قصتينِ).',
  },
  {
    code: 'SLAB-37',
    unitCode: 'GR-UNIT-IRAB',
    unitTitleAr: 'وحدة المعرب والمبني وعلامات الإعراب',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object'],
    microSkillTag: 'ع-5',
    titleAr: 'نصب جمع المؤنث السالم بالكسرة نيابة عن الفتحة',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به (جمع المؤنث السالم).',
    promptInflectionAr: 'اختر علامة النصب الفرعية لجمع المؤنث السالم «المتفوقاتِ».',
    sentenceDisplay: 'كرّمتِ المدرسةُ المتفوقاتِ اليومَ',
    tokens: [
      { index: 0, text: 'كرّمتِ', role: 'verb' },
      { index: 1, text: 'المدرسةُ', role: 'subject' },
      { index: 2, text: 'المتفوقاتِ', role: 'object' },
      { index: 3, text: 'اليومَ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'المتفوقات',
      wordMarked: 'المتفوقاتِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الكسرة نيابةً عن الفتحة لأنه جمع مؤنث سالم.',
      explanationAr: 'جمع المؤنث السالم لا يقبل الفتحة في النصب؛ بل تكون الكسرة علامة نصب فرعية له.',
    },
    ruleSummaryAr: 'نصب جمع المؤنث السالم بالكسرة نيابةً عن الفتحة من أشهر العلامات الفرعية في العربية.',
  },
  {
    code: 'SLAB-38',
    unitCode: 'GR-UNIT-IRAB',
    unitTitleAr: 'وحدة المعرب والمبني وعلامات الإعراب',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object'],
    microSkillTag: 'ع-6',
    titleAr: 'إعراب الأسماء الخمسة بالحروف',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به من الأسماء الخمسة.',
    promptInflectionAr: 'اختر علامة نصب «أخاكَ» لأنه من الأسماء الخمسة.',
    sentenceDisplay: 'ساعدَ المعلمُ أخاكَ بإخلاصٍ',
    tokens: [
      { index: 0, text: 'ساعدَ', role: 'verb' },
      { index: 1, text: 'المعلمُ', role: 'subject' },
      { index: 2, text: 'أخاكَ', role: 'object' },
      { index: 3, text: 'بإخلاصٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'أخـ...ـكَ',
      wordMarked: 'أخاكَ',
      correctMark: 'alif',
      grammaticalCaseAr: 'مفعول به منصوب وعلامة نصبه الألف لأنه من الأسماء الخمسة.',
      explanationAr: 'الأسماء الخمسة (أب، أخ، حم، فو، ذو) تُرفع بالواو وتُنصب بالألف وتُجر بالياء.',
    },
    ruleSummaryAr: 'الأسماء الخمسة تُعرب بالحروف: الواو رفعًا، الألف نصبًا، والياء جرًا إذا أُضيفت لغير ياء المتكلم.',
  },
  // ========== BATCH 1 — UNIT GR-9: إعراب الفعل المضارع (SLAB-39 .. SLAB-41) ==========
  {
    code: 'SLAB-39',
    unitCode: 'GR-UNIT-MUDARI',
    unitTitleAr: 'وحدة إعراب الفعل المضارع',
    labCategory: 'grammar_verb',
    relevantRoles: ['particle', 'verb', 'subject'],
    microSkillTag: 'ض-2',
    titleAr: 'نصب الفعل المضارع بعد «لنْ»',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن أداة النصب (الحرف) والفعل المضارع المنصوب والفاعل.',
    promptInflectionAr: 'اختر علامة نصب الفعل المضارع الصحيح «يهملَ» بعد «لنْ».',
    sentenceDisplay: 'لنْ يهملَ المجتهدُ واجبَهُ',
    tokens: [
      { index: 0, text: 'لنْ', role: 'particle' },
      { index: 1, text: 'يهملَ', role: 'verb' },
      { index: 2, text: 'المجتهدُ', role: 'subject' },
      { index: 3, text: 'واجبَهُ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يهمل',
      wordMarked: 'يهملَ',
      correctMark: 'mudari_fatha',
      grammaticalCaseAr: 'فعل مضارع منصوب بـ «لنْ» وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: '«لنْ» أداة نصب تنفي المستقبل، وتنصب المضارع الصحيح الآخر بالفتحة الظاهرة.',
    },
    ruleSummaryAr: 'يُنصب الفعل المضارع الصحيح الآخر بالفتحة الظاهرة بعد أدوات النصب: أنْ، لنْ، كيْ، حتى، لام التعليل.',
  },
  {
    code: 'SLAB-40',
    unitCode: 'GR-UNIT-MUDARI',
    unitTitleAr: 'وحدة إعراب الفعل المضارع',
    labCategory: 'grammar_verb',
    relevantRoles: ['particle', 'verb', 'subject'],
    microSkillTag: 'ض-4',
    titleAr: 'جزم المضارع المعتل الآخر بحذف حرف العلة',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد أداة الجزم والفعل المضارع المجزوم والفاعل.',
    promptInflectionAr: 'اختر علامة جزم الفعل المعتل الآخر «يدعُ» بعد «لمْ».',
    sentenceDisplay: 'لمْ يدعُ الصادقُ إلى السوءِ',
    tokens: [
      { index: 0, text: 'لمْ', role: 'particle' },
      { index: 1, text: 'يدعُ', role: 'verb' },
      { index: 2, text: 'الصادقُ', role: 'subject' },
      { index: 3, text: 'إلى', role: 'other' },
      { index: 4, text: 'السوءِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يدعُ',
      wordMarked: 'لمْ يدعُ (أصله يدعو)',
      correctMark: 'mudari_hadhf_illa',
      grammaticalCaseAr: 'فعل مضارع مجزوم بـ «لمْ» وعلامة جزمه حذف حرف العلة (الواو).',
      explanationAr: 'أصل الفعل «يدعو»، وحُذفت الواو علامةً للجزم وبقيت الضمة فوق العين دليلًا عليها.',
    },
    ruleSummaryAr: 'المضارع المعتل الآخر يُجزم بحذف حرف العلة (لم يدعُ، لا تمشِ، لم يسعَ) وتبقى الحركة المجانسة دليلًا.',
  },
  {
    code: 'SLAB-41',
    unitCode: 'GR-UNIT-MUDARI',
    unitTitleAr: 'وحدة إعراب الفعل المضارع',
    labCategory: 'grammar_verb',
    relevantRoles: ['mubtada', 'particle', 'verb'],
    microSkillTag: 'ض-6',
    titleAr: 'نصب الأفعال الخمسة بحذف النون',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد المبتدأ وأداة النصب والفعل المضارع من الأفعال الخمسة.',
    promptInflectionAr: 'اختر علامة نصب الفعل «يتكاسلوا» بعد «لنْ».',
    sentenceDisplay: 'الطلابُ لنْ يتكاسلوا عن القراءةِ',
    tokens: [
      { index: 0, text: 'الطلابُ', role: 'mubtada' },
      { index: 1, text: 'لنْ', role: 'particle' },
      { index: 2, text: 'يتكاسلوا', role: 'verb' },
      { index: 3, text: 'عن', role: 'other' },
      { index: 4, text: 'القراءةِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'يتكاسلوا',
      wordMarked: 'لنْ يتكاسلوا (حذف النون)',
      correctMark: 'mudari_hadhf_nun',
      grammaticalCaseAr: 'فعل مضارع منصوب بـ «لنْ» وعلامة نصبه حذف النون لأنه من الأفعال الخمسة.',
      explanationAr: 'الأفعال الخمسة تُرفع بثبوت النون (يتكاسلونَ) وتُنصب وتُجزم بحذف النون (لن يتكاسلوا).',
    },
    ruleSummaryAr: 'الأفعال الخمسة تُرفع بثبوت النون، وتُنصب وتُجزم بحذف النون مع رسم الألف الفارقة بعد واو الجماعة.',
  },
  // ========== BATCH 1 — UNIT GR-10: المبني للمجهول ونائب الفاعل (SLAB-42 .. SLAB-44) ==========
  {
    code: 'SLAB-42',
    unitCode: 'GR-UNIT-NAIB',
    unitTitleAr: 'وحدة الفعل المبني للمجهول ونائب الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'naib_fail', 'prep_phrase'],
    microSkillTag: 'ب-1',
    titleAr: 'الماضي المبني للمجهول ونائب الفاعل المفرد',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل المبني للمجهول ونائب الفاعل والجار والمجرور.',
    promptInflectionAr: 'اختر علامة رفع نائب الفاعل «الدرسُ».',
    sentenceDisplay: 'شُرِحَ الدرسُ في الفصلِ',
    tokens: [
      { index: 0, text: 'شُرِحَ', role: 'verb' },
      { index: 1, text: 'الدرسُ', role: 'naib_fail' },
      { index: 2, text: 'في', role: 'prep_phrase' },
      { index: 3, text: 'الفصلِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الدرس',
      wordMarked: 'الدرسُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'نائب فاعل مرفوع وعلامة رفعه الضمة الظاهرة.',
      explanationAr: 'بُني الفعل «شُرِحَ» للمجهول بضم أوله وكسر ما قبل آخره، فحُلّ «الدرسُ» نائب فاعل مرفوعًا بالضمة.',
    },
    ruleSummaryAr: 'الفعل الماضي المبني للمجهول يُضم أوله ويُكسر ما قبل آخره، والاسم المرفوع بعده يُعرب نائب فاعل.',
  },
  {
    code: 'SLAB-43',
    unitCode: 'GR-UNIT-NAIB',
    unitTitleAr: 'وحدة الفعل المبني للمجهول ونائب الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'naib_fail', 'prep_phrase'],
    microSkillTag: 'ب-4',
    titleAr: 'نائب الفاعل جمع المذكر السالم المرفوع بالواو',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل المضارع المبني للمجهول ونائب الفاعل والجار والمجرور.',
    promptInflectionAr: 'اختر علامة رفع نائب الفاعل «المتفوقونَ».',
    sentenceDisplay: 'يُكرَّمُ المتفوقونَ في المحفلِ',
    tokens: [
      { index: 0, text: 'يُكرَّمُ', role: 'verb' },
      { index: 1, text: 'المتفوقونَ', role: 'naib_fail' },
      { index: 2, text: 'في', role: 'prep_phrase' },
      { index: 3, text: 'المحفلِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'المتفوقـ...ـنَ',
      wordMarked: 'المتفوقونَ',
      correctMark: 'waw',
      grammaticalCaseAr: 'نائب فاعل مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
      explanationAr: '«يُكرَّمُ» مضارع مبني للمجهول (ضم الأول وفتح ما قبل الآخر)، و«المتفوقونَ» نائب فاعل مرفوع بالواو.',
    },
    ruleSummaryAr: 'نائب الفاعل يأخذ علامات رفع الفاعل كلها: الضمة للمفرد والجموع، والألف للمثنى، والواو لجمع المذكر السالم.',
  },
  {
    code: 'SLAB-44',
    unitCode: 'GR-UNIT-NAIB',
    unitTitleAr: 'وحدة الفعل المبني للمجهول ونائب الفاعل',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'naib_fail'],
    microSkillTag: 'ب-6',
    titleAr: 'بناء الفعل الأجوف للمجهول مع نائب الفاعل المثنى',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'لوّن الفعل المبني للمجهول ونائب الفاعل المثنّى في الجملة.',
    promptInflectionAr: 'اختر علامة رفع نائب الفاعل المثنّى «الشاهدانِ».',
    sentenceDisplay: 'شُوهِدَ الشاهدانِ أمامَ القاضي',
    tokens: [
      { index: 0, text: 'شُوهِدَ', role: 'verb' },
      { index: 1, text: 'الشاهدانِ', role: 'naib_fail' },
      { index: 2, text: 'أمامَ', role: 'other' },
      { index: 3, text: 'القاضي', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'الشاهد...نِ',
      wordMarked: 'الشاهدانِ',
      correctMark: 'alif',
      grammaticalCaseAr: 'نائب فاعل مرفوع وعلامة رفعه الألف لأنه مثنى.',
      explanationAr: 'عند بناء «شاهَدَ» للمجهول قُلبت ألفه واوًا «شُوهِدَ»، ورُفع المثنى «الشاهدانِ» بالألف نائب فاعل.',
    },
    ruleSummaryAr: 'الفعل على وزن (فاعَلَ) يُبنى للمجهول بقلب ألفه واوًا (شُوهِدَ)، ونائب الفاعل المثنى يُرفع بالألف.',
  },
  // ========== BATCH 1 — UNIT SP-1: همزة الوصل والقطع واللام (SLAB-45 .. SLAB-47) ==========
  {
    code: 'SLAB-45',
    unitCode: 'SP-UNIT-WASL',
    unitTitleAr: 'وحدة همزة الوصل والقطع واللام الشمسية والقمرية',
    labCategory: 'spelling_wasl',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'و-3',
    titleAr: 'همزة الوصل في الفعل السداسي ومصدره',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على الفعل السداسي المبدوء بهمزة وصل داخل الجملة.',
    promptInflectionAr: 'اختر نوع الهمزة الصحيحة في أول الفعل «استقبلَ».',
    sentenceDisplay: 'استقبلَ المديرُ الضيوفَ بترحابٍ',
    tokens: [
      { index: 0, text: 'استقبلَ', role: 'spelling_target' },
      { index: 1, text: 'المديرُ', role: 'other' },
      { index: 2, text: 'الضيوفَ', role: 'other' },
      { index: 3, text: 'بترحابٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: '...ستقبلَ',
      wordMarked: 'استقبلَ',
      correctMark: 'hamza_wasl',
      grammaticalCaseAr: 'همزة وصل (ا) بلا همزة لأنه فعل ماضٍ سداسي.',
      explanationAr: 'ماضي الفعل السداسي وأمره ومصدره (استقبلَ / استقبلْ / استقبال) كلها تبدأ بهمزة وصل (واستقبلَ).',
    },
    ruleSummaryAr: 'أمر الثلاثي، وماضي الخماسي والسداسي وأمرهما ومصدرهما تُكتب دائمًا بهمزة وصل (ا) دون همزة.',
  },
  {
    code: 'SLAB-46',
    unitCode: 'SP-UNIT-WASL',
    unitTitleAr: 'وحدة همزة الوصل والقطع واللام الشمسية والقمرية',
    labCategory: 'spelling_wasl',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'و-5',
    titleAr: 'همزة القطع المكسورة في مصدر الرباعي',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد مصدر الفعل الرباعي المبدوء بهمزة قطع مكسورة.',
    promptInflectionAr: 'اختر رسم الهمزة الصحيح في أول كلمة «إتقانٍ».',
    sentenceDisplay: 'يعملُ المهندسُ بإتقانٍ وجدٍّ',
    tokens: [
      { index: 0, text: 'يعملُ', role: 'other' },
      { index: 1, text: 'المهندسُ', role: 'other' },
      { index: 2, text: 'بإتقانٍ', role: 'spelling_target' },
      { index: 3, text: 'وجدٍّ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'بـ...تقانٍ',
      wordMarked: 'بإتقانٍ',
      correctMark: 'hamza_qata_bottom',
      grammaticalCaseAr: 'همزة قطع تحت الألف (إ) لأنه مصدر رباعي مكسور الهمزة (أتقنَ ← إتقان).',
      explanationAr: 'الفعل الرباعي (ماضيه وأمره ومصدره) همزته قطع دائمًا، وبما أن همزة «إتقان» مكسورة تُرسم تحت الألف (إ).',
    },
    ruleSummaryAr: 'مصدر الرباعي مثل «إتقان، إخلاص، إبداع» همزته همزة قطع مكسورة تُرسم تحت الألف (إ).',
  },
  {
    code: 'SLAB-47',
    unitCode: 'SP-UNIT-WASL',
    unitTitleAr: 'وحدة همزة الوصل والقطع واللام الشمسية والقمرية',
    labCategory: 'spelling_wasl',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'و-6',
    titleAr: 'تمييز اللام القمرية في حرف الجيم',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الكلمة المعرّفة بـ (الـ) والمبدوءة بحرف الجيم في الجملة.',
    promptInflectionAr: 'اختر نوع اللام في كلمة «الجبلِ» وفق عبارة «ابغ حجك وخف عقيمه».',
    sentenceDisplay: 'تسلّقَ المغامرُ قمةَ الجبلِ',
    tokens: [
      { index: 0, text: 'تسلّقَ', role: 'other' },
      { index: 1, text: 'المغامرُ', role: 'other' },
      { index: 2, text: 'قمةَ', role: 'other' },
      { index: 3, text: 'الجبلِ', role: 'spelling_target' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'الجبلِ',
      wordMarked: 'الْجبلِ (لام قمرية)',
      correctMark: 'lam_qamariya',
      grammaticalCaseAr: 'لام قمرية مظهرة وساكنة لأن الجيم من حروف «ابغ حـجـك وخف عقيمه».',
      explanationAr: 'يخطئ بعض المتحدثين بإدغام اللام في الجيم عاميًا، ولكن في العربية الفصحى الجيم حرف قمري تُنطق لامه ساكنة: الْجبل.',
    },
    ruleSummaryAr: 'حروف اللام القمرية الأربعة عشر مجموعة في «ابغ حجك وخف عقيمه» ومنها الجيم، فتُنطق لامه ساكنة واضحة.',
  },
  // ========== BATCH 1 — UNIT MO-1: الميزان الصرفي والمجرد والمزيد (SLAB-48 .. SLAB-50) ==========
  {
    code: 'SLAB-48',
    unitCode: 'MO-UNIT-MIZAN',
    unitTitleAr: 'وحدة الميزان الصرفي والفعل المجرد والمزيد',
    labCategory: 'morphology_mizan',
    relevantRoles: ['morph_target'],
    microSkillTag: 'ز-5',
    titleAr: 'التمييز الصرفي للفعل المجرد الثلاثي المتصل بضمير',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على الفعل المضارع المطلوب تصنيفه صرفيًا (مجرد أم مزيد).',
    promptInflectionAr: 'ردّ الفعل «يفهمونَ» إلى ماضيه المفرد المذكر ثم اختر تصنيفه الصرفي.',
    sentenceDisplay: 'الطلابُ يفهمونَ القاعدةَ بسهولةٍ',
    tokens: [
      { index: 0, text: 'الطلابُ', role: 'other' },
      { index: 1, text: 'يفهمونَ', role: 'morph_target' },
      { index: 2, text: 'القاعدةَ', role: 'other' },
      { index: 3, text: 'بسهولةٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يفهمونَ',
      wordMarked: 'يفهمونَ ← فَهِمَ (مجرد ثلاثي)',
      correctMark: 'mizan_faala',
      grammaticalCaseAr: 'فعل مجرد ثلاثي لأن ماضيه المفرد المذكر «فَهِمَ» (فَعِلَ) خالٍ من الزيادة.',
      explanationAr: 'أحرف المضارعة (الياء) والضمائر (واو الجماعة) لا تُحسب من حروف الزيادة؛ العبرة بالماضي «فَهِمَ».',
    },
    ruleSummaryAr: 'للحكم على الفعل بالتجريد أو الزيادة نردّه دائمًا إلى الماضي المفرد المذكر الغائب (يفهمونَ ← فَهِمَ).',
  },
  {
    code: 'SLAB-49',
    unitCode: 'MO-UNIT-MIZAN',
    unitTitleAr: 'وحدة الميزان الصرفي والفعل المجرد والمزيد',
    labCategory: 'morphology_mizan',
    relevantRoles: ['morph_target'],
    microSkillTag: 'ز-7',
    titleAr: 'الثلاثي المزيد بثلاثة أحرف (وزن اسْتَفْعَلَ)',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على الفعل المزيد بثلاثة أحرف داخل الجملة.',
    promptInflectionAr: 'حدّد نوع الزيادة والوزن الصرفي للفعل «استخرجَ».',
    sentenceDisplay: 'استخرجَ الباحثُ الفكرةَ من النصِّ',
    tokens: [
      { index: 0, text: 'استخرجَ', role: 'morph_target' },
      { index: 1, text: 'الباحثُ', role: 'other' },
      { index: 2, text: 'الفكرةَ', role: 'other' },
      { index: 3, text: 'من', role: 'other' },
      { index: 4, text: 'النصِّ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'استخرجَ',
      wordMarked: 'اسْتَخْرَجَ = اسْتَفْعَلَ (مزيد بثلاثة أحرف)',
      correctMark: 'mizan_mazid_three',
      grammaticalCaseAr: 'ثلاثي مزيد بثلاثة أحرف (الألف والسين والتاء) على الجذر «خَرَجَ».',
      explanationAr: 'الجذر الثلاثي «خرج» يقابل (ف ع ل)، وتُنزل حروف الزيادة (ا س ت) في موضعها ← «اسْتَفْعَلَ».',
    },
    ruleSummaryAr: 'الفعل على وزن «اسْتَفْعَلَ» ثلاثي مزيد بثلاثة أحرف (الألف والسين والتاء) ويفيد الطلب غالبًا.',
  },
  {
    code: 'SLAB-50',
    unitCode: 'MO-UNIT-MIZAN',
    unitTitleAr: 'وحدة الميزان الصرفي والفعل المجرد والمزيد',
    labCategory: 'morphology_mizan',
    relevantRoles: ['morph_target'],
    microSkillTag: 'ز-4',
    titleAr: 'الميزان الصرفي عند حذف حرف أصلي (قِفْ = عِلْ)',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد فعل الأمر الذي حُذف منه حرف أصلي في الجملة.',
    promptInflectionAr: 'اختر التصنيف الصرفي الصحيح لوزن الفعل «قِفْ» (أصله وَقَفَ).',
    sentenceDisplay: 'قِفْ احترامًا لمعلمِكَ الفاضلِ',
    tokens: [
      { index: 0, text: 'قِفْ', role: 'morph_target' },
      { index: 1, text: 'احترامًا', role: 'other' },
      { index: 2, text: 'لمعلمِكَ', role: 'other' },
      { index: 3, text: 'الفاضلِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'قِفْ',
      wordMarked: 'قِفْ = عِلْ (حذف الفاء)',
      correctMark: 'mizan_mahdhuf',
      grammaticalCaseAr: 'وزن بحذف أصل: أصل «قِفْ» هو «وَقَفَ» (فَعَلَ)، حُذفت الواو (الفاء) فصار وزنه «عِلْ».',
      explanationAr: 'ما يُحذف من حروف الكلمة الأصلية يُحذف ما يقابله في الميزان الصرفي؛ لذا «قِفْ» = «عِلْ»، و«قُلْ» = «فُلْ».',
    },
    ruleSummaryAr: 'كل حرف أصلي يُحذف من الكلمة يُحذف ما يقابله من (ف ع ل) في الميزان الصرفي.',
  },

  // ========== UNIT 16 (Batch 2): وحدة المكملات المنصوبة (SLAB-51 .. SLAB-53) ==========
  {
    code: 'SLAB-51',
    unitCode: 'GR-UNIT-MAFAEL',
    unitTitleAr: 'وحدة المكملات المنصوبة (المفعول المطلق، لأجله، والظرف)',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'complement', 'modifier'],
    microSkillTag: 'ظ-2',
    titleAr: 'المفعول المطلق المبيّن للنوع',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الفعل والفاعل والمكمّل المنصوب (المفعول المطلق) والنعت الذي يبيّن نوعه.',
    promptInflectionAr: 'اضبط آخر المفعول المطلق «انتصارًا» بالعلامة الإعرابية الصحيحة.',
    sentenceDisplay: 'انتصرَ الجيشُ انتصارًا عظيمًا',
    tokens: [
      { index: 0, text: 'انتصرَ', role: 'verb' },
      { index: 1, text: 'الجيشُ', role: 'subject' },
      { index: 2, text: 'انتصارًا', role: 'complement' },
      { index: 3, text: 'عظيمًا', role: 'modifier' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'انتصار...',
      wordMarked: 'انتصارًا',
      correctMark: 'fatha',
      grammaticalCaseAr: 'مفعول مطلق مبيّن للنوع منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: '«انتصارًا» مصدر منصوب مأخوذ من لفظ الفعل «انتصرَ» ووُصف بـ«عظيمًا» فهو مفعول مطلق مبيّن للنوع منصوب بالفتحة.',
    },
    ruleSummaryAr: 'المفعول المطلق مصدر منصوب من لفظ فعله؛ وإذا تلاه نعت أو مضاف إليه كان مبيّنًا للنوع.',
  },
  {
    code: 'SLAB-52',
    unitCode: 'GR-UNIT-MAFAEL',
    unitTitleAr: 'وحدة المكملات المنصوبة (المفعول المطلق، لأجله، والظرف)',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'complement', 'prep_phrase'],
    microSkillTag: 'ظ-3',
    titleAr: 'المفعول لأجله المبيّن لسبب وقوع الفعل',
    difficulty: 'متوسط',
    promptRoleAr: 'لوّن الفعل والفاعل والمفعول لأجله (المكمّل المنصوب) والجار والمجرور.',
    promptInflectionAr: 'ما علامة نصب المفعول لأجله «رغبةً» في الجملة؟',
    sentenceDisplay: 'يجتهدُ الطالبُ رغبةً في التفوّقِ',
    tokens: [
      { index: 0, text: 'يجتهدُ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'subject' },
      { index: 2, text: 'رغبةً', role: 'complement' },
      { index: 3, text: 'في', role: 'prep_phrase' },
      { index: 4, text: 'التفوّقِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'رغبة...',
      wordMarked: 'رغبةً',
      correctMark: 'fatha',
      grammaticalCaseAr: 'مفعول لأجله منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: '«رغبةً» مصدر قلبي نكرة يبيّن سبب اجتهاد الطالب (إجابة سؤال: لماذا يجتهد؟) فيُنصب بالفتحة.',
    },
    ruleSummaryAr: 'المفعول لأجله مصدر قلبي منصوب يعلّل سبب وقوع الفعل ويجيب عن سؤال «لماذا؟».',
  },
  {
    code: 'SLAB-53',
    unitCode: 'GR-UNIT-MAFAEL',
    unitTitleAr: 'وحدة المكملات المنصوبة (المفعول المطلق، لأجله، والظرف)',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'complement', 'prep_phrase'],
    microSkillTag: 'ظ-4',
    titleAr: 'ظرف المكان والمضاف إليه بعده',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل وظرف المكان (المكمّل المنصوب) والمضاف إليه بعده.',
    promptInflectionAr: 'اضبط آخر المضاف إليه «الغصن» الواقع بعد ظرف المكان «فوقَ».',
    sentenceDisplay: 'وقفَ العصفورُ فوقَ الغصنِ',
    tokens: [
      { index: 0, text: 'وقفَ', role: 'verb' },
      { index: 1, text: 'العصفورُ', role: 'subject' },
      { index: 2, text: 'فوقَ', role: 'complement' },
      { index: 3, text: 'الغصنِ', role: 'prep_phrase' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'الغصن',
      wordMarked: 'الغصنِ',
      correctMark: 'kasra',
      grammaticalCaseAr: 'مضاف إليه مجرور وعلامة جره الكسرة الظاهرة بعد الظرف «فوقَ».',
      explanationAr: 'الاسم الواقع بعد ظرف المكان أو الزمان غير المنوّن يُعرب مضافًا إليه مجرورًا وعلامة جره الكسرة.',
    },
    ruleSummaryAr: 'الظرف (فوقَ، تحتَ، أمامَ، خلفَ) منصوب بالفتحة على الظرفية، والاسم بعده مضاف إليه مجرور.',
  },

  // ========== UNIT 17 (Batch 2): وحدة التوابع: العطف والتوكيد والبدل (SLAB-54 .. SLAB-56) ==========
  {
    code: 'SLAB-54',
    unitCode: 'GR-UNIT-TAWABI',
    unitTitleAr: 'وحدة التوابع (العطف والتوكيد والبدل)',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'particle', 'follower'],
    microSkillTag: 'بد-1',
    titleAr: 'العطف ورفع الاسم المعطوف بالواو',
    difficulty: 'أساسي',
    promptRoleAr: 'لوّن الفعل والفاعل وحرف العطف ثم التابع (الاسم المعطوف).',
    promptInflectionAr: 'ما علامة رفع الاسم المعطوف «المعلمونَ» عطفًا على الفاعل «المديرُ»؟',
    sentenceDisplay: 'حضرَ المديرُ و المعلمونَ',
    tokens: [
      { index: 0, text: 'حضرَ', role: 'verb' },
      { index: 1, text: 'المديرُ', role: 'subject' },
      { index: 2, text: 'و', role: 'particle' },
      { index: 3, text: 'المعلمونَ', role: 'follower' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'المعلمـ...نَ',
      wordMarked: 'المعلمونَ',
      correctMark: 'waw',
      grammaticalCaseAr: 'اسم معطوف مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
      explanationAr: 'المعطوف يتبع المعطوف عليه في الحكم الإعرابي (الرفع)، وجمع المذكر السالم يُرفع بالواو.',
    },
    ruleSummaryAr: 'يتبع المعطوفُ المعطوفَ عليه في الرفع أو النصب أو الجر، ولكل كلمة علامتها المناسبة لنوعها.',
  },
  {
    code: 'SLAB-55',
    unitCode: 'GR-UNIT-TAWABI',
    unitTitleAr: 'وحدة التوابع (العطف والتوكيد والبدل)',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'object', 'follower'],
    microSkillTag: 'بد-4',
    titleAr: 'التوكيد المعنوي بـ «كليهما» منصوبًا بالياء',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الفعل والفاعل والمفعول به ثم التوكيد المعنوي (التابع).',
    promptInflectionAr: 'ما علامة نصب التوكيد المعنوي «كليهما»؟',
    sentenceDisplay: 'كرّمَ المديرُ الفائزينِ كليهما',
    tokens: [
      { index: 0, text: 'كرّمَ', role: 'verb' },
      { index: 1, text: 'المديرُ', role: 'subject' },
      { index: 2, text: 'الفائزينِ', role: 'object' },
      { index: 3, text: 'كليهما', role: 'follower' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'كلـ...ـهما',
      wordMarked: 'كليهما',
      correctMark: 'yaa',
      grammaticalCaseAr: 'توكيد معنوي منصوب وعلامة نصبه الياء لأنه ملحق بالمثنى.',
      explanationAr: 'المؤكَّد «الفائزينِ» مفعول به منصوب بالياء، فتبعه التوكيد المعنوي «كليهما» منصوبًا بالياء لأنه مضاف إلى ضمير.',
    },
    ruleSummaryAr: '«كلا وكلتا» عند إضافتهما للضمير تُعربان إعراب المثنى: بالألف رفعًا وبالياء نصبًا وجرًا.',
  },
  {
    code: 'SLAB-56',
    unitCode: 'GR-UNIT-TAWABI',
    unitTitleAr: 'وحدة التوابع (العطف والتوكيد والبدل)',
    labCategory: 'grammar',
    relevantRoles: ['nasikh', 'mubtada', 'follower', 'khabar'],
    microSkillTag: 'بد-5',
    titleAr: 'البدل المطابق بعد اللقب مع «كانَ»',
    difficulty: 'متوسط',
    promptRoleAr: 'لوّن الفعل الناسخ، واسم كان (المبدل منه)، والبدل المطابق (التابع)، وخبر كان.',
    promptInflectionAr: 'ما علامة رفع البدل المطابق «عمرُ» بعد اسم كان «الخليفةُ»؟',
    sentenceDisplay: 'كانَ الخليفةُ عمرُ عادلًا',
    tokens: [
      { index: 0, text: 'كانَ', role: 'nasikh' },
      { index: 1, text: 'الخليفةُ', role: 'mubtada' },
      { index: 2, text: 'عمرُ', role: 'follower' },
      { index: 3, text: 'عادلًا', role: 'khabar' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'عمر',
      wordMarked: 'عمرُ',
      correctMark: 'damma',
      grammaticalCaseAr: 'بدل مطابق مرفوع وعلامة رفعه الضمة الظاهرة تبعًا لاسم كان المرفوع.',
      explanationAr: 'العلم الذي يلي اللقب أو الوظيفة يُعرب بدلًا مطابقًا يتبع المبدل منه؛ و«الخليفةُ» اسم كان مرفوع فرفع البدل بالضمة.',
    },
    ruleSummaryAr: 'البدل المطابق هو عين المبدل منه (مثل العلم بعد اللقب) ويتبعه في الإعراب رفعًا ونصبًا وجرًا.',
  },

  // ========== UNIT 18 (Batch 2): وحدة التمييز والنداء والاستثناء (SLAB-57 .. SLAB-59) ==========
  {
    code: 'SLAB-57',
    unitCode: 'GR-UNIT-TAMYIZ',
    unitTitleAr: 'وحدة التمييز والنداء والاستثناء',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'tamyiz_nida'],
    microSkillTag: 'ند-2',
    titleAr: 'التمييز الملحوظ المنصوب بعد أفعال الزيادة',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الفعل والفاعل ثم التمييز الملحوظ الذي يزيل إبهام الجملة.',
    promptInflectionAr: 'اضبط آخر التمييز الملحوظ «علمًا» بالعلامة الإعرابية الصحيحة.',
    sentenceDisplay: 'ازدادَ الطالبُ علمًا',
    tokens: [
      { index: 0, text: 'ازدادَ', role: 'verb' },
      { index: 1, text: 'الطالبُ', role: 'subject' },
      { index: 2, text: 'علمًا', role: 'tamyiz_nida' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'علم...',
      wordMarked: 'علمًا',
      correctMark: 'fatha',
      grammaticalCaseAr: 'تمييز ملحوظ منصوب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: 'النكرة المنصوبة بعد «ازدادَ» تزيل إبهام جهة الزيادة وتُعرب تمييزًا ملحوظًا منصوبًا بالفتحة.',
    },
    ruleSummaryAr: 'التمييز الملحوظ اسم نكرة منصوب دائمًا يكثر بعد اسم التفضيل وأفعال الزيادة والامتلاء (ازداد، طاب، امتلأ).',
  },
  {
    code: 'SLAB-58',
    unitCode: 'GR-UNIT-TAMYIZ',
    unitTitleAr: 'وحدة التمييز والنداء والاستثناء',
    labCategory: 'grammar',
    relevantRoles: ['particle', 'tamyiz_nida', 'prep_phrase', 'verb'],
    microSkillTag: 'ند-4',
    titleAr: 'المنادى المضاف المنصوب بالياء',
    difficulty: 'متوسط',
    promptRoleAr: 'لوّن حرف النداء، والمنادى المضاف، والمضاف إليه، وفعل الأمر.',
    promptInflectionAr: 'ما علامة نصب المنادى المضاف «صانعي» (جمع مذكر سالم حُذفت نونه للإضافة)؟',
    sentenceDisplay: 'يا صانعي المجدِ ثابروا',
    tokens: [
      { index: 0, text: 'يا', role: 'particle' },
      { index: 1, text: 'صانعي', role: 'tamyiz_nida' },
      { index: 2, text: 'المجدِ', role: 'prep_phrase' },
      { index: 3, text: 'ثابروا', role: 'verb' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'صانعـ...',
      wordMarked: 'صانعي',
      correctMark: 'yaa',
      grammaticalCaseAr: 'منادى مضاف منصوب وعلامة نصبه الياء لأنه جمع مذكر سالم وحُذفت النون للإضافة.',
      explanationAr: 'المنادى المضاف معرب منصوب دائمًا، ولأنه جمع مذكر سالم يُنصب بالياء وتُحذف نونه عند الإضافة إلى «المجدِ».',
    },
    ruleSummaryAr: 'المنادى المضاف منصوب دائمًا، وتُحذف منه التنوين ونون المثنى وجمع المذكر السالم للإضافة.',
  },
  {
    code: 'SLAB-59',
    unitCode: 'GR-UNIT-TAMYIZ',
    unitTitleAr: 'وحدة التمييز والنداء والاستثناء',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'subject', 'particle', 'tamyiz_nida'],
    microSkillTag: 'ند-6',
    titleAr: 'المستثنى واجب النصب في الاستثناء التام المثبت',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل والفاعل (المستثنى منه) وأداة الاستثناء «إلا» والمستثنى المنصوب.',
    promptInflectionAr: 'اضبط آخر المستثنى «طالبًا» في هذا الأسلوب التام المثبت.',
    sentenceDisplay: 'حضرَ الطلابُ إلا طالبًا',
    tokens: [
      { index: 0, text: 'حضرَ', role: 'verb' },
      { index: 1, text: 'الطلابُ', role: 'subject' },
      { index: 2, text: 'إلا', role: 'particle' },
      { index: 3, text: 'طالبًا', role: 'tamyiz_nida' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'طالب...',
      wordMarked: 'طالبًا',
      correctMark: 'fatha',
      grammaticalCaseAr: 'مستثنى بإلا واجب النصب وعلامة نصبه الفتحة الظاهرة.',
      explanationAr: 'لأن الكلام تام (المستثنى منه «الطلابُ» مذكور) ومثبت (غير منفي)، يجب نصب ما بعد «إلا» بالفتحة.',
    },
    ruleSummaryAr: 'في الاستثناء التام المثبت يجب نصب ما بعد «إلا»، أما في الناقص المنفي فيُعرب حسب موقعه.',
  },

  // ========== UNIT 19 (Batch 2): وحدة الهمزة المتطرفة والألف اللينة (SLAB-60 .. SLAB-62) ==========
  {
    code: 'SLAB-60',
    unitCode: 'SP-UNIT-ALIF',
    unitTitleAr: 'وحدة الهمزة المتطرفة والألف اللينة في آخر الكلمات',
    labCategory: 'spelling_alif',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ل-1',
    titleAr: 'الهمزة المتطرفة على ياء غير منقوطة بعد الكسرة',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على الكلمة التي تنتهي بهمزة متطرفة داخل الجملة.',
    promptInflectionAr: 'اختر القاعدة الإملائية الصحيحة لرسم الهمزة في كلمة «شاطـ...».',
    sentenceDisplay: 'جلسَ المسافرُ على شاطئِ البحرِ',
    tokens: [
      { index: 0, text: 'جلسَ', role: 'other' },
      { index: 1, text: 'المسافرُ', role: 'other' },
      { index: 2, text: 'على', role: 'other' },
      { index: 3, text: 'شاطئِ', role: 'spelling_target' },
      { index: 4, text: 'البحرِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: 'شاطِـ...',
      wordMarked: 'شاطِئِ (همزة متطرفة على ياء)',
      correctMark: 'alif_hamza_letter',
      grammaticalCaseAr: 'همزة متطرفة مرسومة على ياء غير منقوطة لأن ما قبلها (الطاء) مكسور.',
      explanationAr: 'الهمزة المتطرفة تتبع حركة الحرف السابق لها فقط؛ فالكسرة تناسبها الياء غير المنقوطة: «شاطِئ».',
    },
    ruleSummaryAr: 'الهمزة المتطرفة تُكتب على حرف يناسب حركة ما قبلها فقط: ألف بعد الفتح، واو بعد الضم، ياء بعد الكسر.',
  },
  {
    code: 'SLAB-61',
    unitCode: 'SP-UNIT-ALIF',
    unitTitleAr: 'وحدة الهمزة المتطرفة والألف اللينة في آخر الكلمات',
    labCategory: 'spelling_alif',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ل-2',
    titleAr: 'الهمزة المتطرفة على السطر بعد حرف المد',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الكلمة المنتهية بهمزة متطرفة بعد حرف مد ساكن.',
    promptInflectionAr: 'اختر الرسم الصحيح للهمزة المتطرفة في كلمة «هدو...».',
    sentenceDisplay: 'قرأَ الطالبُ درسهُ في هدوءٍ تامٍّ',
    tokens: [
      { index: 0, text: 'قرأَ', role: 'other' },
      { index: 1, text: 'الطالبُ', role: 'other' },
      { index: 2, text: 'درسهُ', role: 'other' },
      { index: 3, text: 'في', role: 'other' },
      { index: 4, text: 'هدوءٍ', role: 'spelling_target' },
      { index: 5, text: 'تامٍّ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 4,
      wordUnmarked: 'هدو...',
      wordMarked: 'هدوءٍ (همزة على السطر)',
      correctMark: 'alif_hamza_satr',
      grammaticalCaseAr: 'همزة متطرفة مفردة على السطر لأن ما قبلها واو مد ساكنة.',
      explanationAr: 'بعد السكون الصحيح أو حروف المد الساكنة (ا، و، ي) تُكتب الهمزة المتطرفة مفردة على السطر: هدوء، سماء، شيء.',
    },
    ruleSummaryAr: 'الهمزة المتطرفة بعد حرف ساكن أو حرف مد تُرسم دائمًا على السطر (ء).',
  },
  {
    code: 'SLAB-62',
    unitCode: 'SP-UNIT-ALIF',
    unitTitleAr: 'وحدة الهمزة المتطرفة والألف اللينة في آخر الكلمات',
    labCategory: 'spelling_alif',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ل-5',
    titleAr: 'الألف اللينة في الأسماء فوق الثلاثية (مستشفى / هدايا)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الاسم فوق الثلاثي المنتهي بألف لينة داخل الجملة.',
    promptInflectionAr: 'اختر نوع الألف اللينة الصحيحة في كلمة «مستشفـ...».',
    sentenceDisplay: 'زارَ الطبيبُ المرضى في مستشفى المدينةِ',
    tokens: [
      { index: 0, text: 'زارَ', role: 'other' },
      { index: 1, text: 'الطبيبُ', role: 'other' },
      { index: 2, text: 'المرضى', role: 'other' },
      { index: 3, text: 'في', role: 'other' },
      { index: 4, text: 'مستشفى', role: 'spelling_target' },
      { index: 5, text: 'المدينةِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 4,
      wordUnmarked: 'مستشفـ...',
      wordMarked: 'مستشفى (ألف مقصورة ى)',
      correctMark: 'alif_maqsura',
      grammaticalCaseAr: 'ألف لينة مقصورة (ى) لأنه اسم زاد على ثلاثة أحرف ولم تُسبق ألفه بياء.',
      explanationAr: 'في الكلمات العربية فوق الثلاثية تُكتب الألف اللينة مقصورة (ى) دائمًا إلا إذا سُبقت بياء فتُكتب قائمة مثل «هدايا».',
    },
    ruleSummaryAr: 'فوق الثلاثي: ألف مقصورة (ى) ما لم تُسبق بياء؛ فإذا سُبقت بياء كُتبت قائمة (ا) باستثناء العلم «يحيى».',
  },

  // ========== UNIT 20 (Batch 2): وحدة الفعل الصحيح والمعتل وإسناد الأفعال (SLAB-63 .. SLAB-65) ==========
  {
    code: 'SLAB-63',
    unitCode: 'MO-UNIT-SAHIH',
    unitTitleAr: 'وحدة الفعل الصحيح والمعتل وإسناد الأفعال إلى الضمائر',
    labCategory: 'morphology_verb_type',
    relevantRoles: ['morph_target'],
    microSkillTag: 'عل-1',
    titleAr: 'تجريد الفعل المضارع للحكم بصحته (يستمعونَ ← سَمِعَ)',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على الفعل المطلوب تصنيفه صرفيًا بعد ردّه إلى ماضيه المجرد.',
    promptInflectionAr: 'ما نوع الفعل «يستمعونَ» بعد إرجاعه إلى ماضيه المجرد؟',
    sentenceDisplay: 'الطلابُ يستمعونَ إلى شرحِ المعلمِ',
    tokens: [
      { index: 0, text: 'الطلابُ', role: 'other' },
      { index: 1, text: 'يستمعونَ', role: 'morph_target' },
      { index: 2, text: 'إلى', role: 'other' },
      { index: 3, text: 'شرحِ', role: 'other' },
      { index: 4, text: 'المعلمِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يستمعونَ',
      wordMarked: 'يستمعونَ ← سَمِعَ (صحيح سالم)',
      correctMark: 'verb_sahih_salim',
      grammaticalCaseAr: 'فعل صحيح سالم لأن ماضيه المجرد «سَمِعَ» خالٍ من العلة والهمز والتضعيف.',
      explanationAr: 'لا نغترّ بياء المضارعة أو واو الجماعة؛ نجرّد الفعل إلى ماضيه الثلاثي «سَمِعَ» فنجده صحيحًا سالمًا.',
    },
    ruleSummaryAr: 'لتحديد صحة الفعل أو اعتلاله، ردّه دائمًا إلى الماضي المجرد خاليًا من الضمائر والزيادة وحروف المضارعة.',
  },
  {
    code: 'SLAB-64',
    unitCode: 'MO-UNIT-SAHIH',
    unitTitleAr: 'وحدة الفعل الصحيح والمعتل وإسناد الأفعال إلى الضمائر',
    labCategory: 'morphology_verb_type',
    relevantRoles: ['morph_target'],
    microSkillTag: 'عل-3',
    titleAr: 'الفعل المعتل الأجوف بعد تجريده (استعانَ ← عانَ)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الفعل المعتل في الجملة التالية.',
    promptInflectionAr: 'اختر التصنيف الصرفي الصحيح للفعل «استعانَ» (مجرده: عانَ).',
    sentenceDisplay: 'استعانَ الباحثُ بالمراجعِ الموثوقةِ',
    tokens: [
      { index: 0, text: 'استعانَ', role: 'morph_target' },
      { index: 1, text: 'الباحثُ', role: 'other' },
      { index: 2, text: 'بالمراجعِ', role: 'other' },
      { index: 3, text: 'الموثوقةِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'استعانَ',
      wordMarked: 'استعانَ ← عانَ (معتل أجوف)',
      correctMark: 'verb_mutal_ajwaf',
      grammaticalCaseAr: 'فعل معتل أجوف لأن وسط ماضيه المجرد «عانَ» حرف علة.',
      explanationAr: 'بعد حذف حروف الزيادة (ا س ت) نحصل على الجذر «عانَ / عَوَنَ»، وحرف العلة في وسطه فهو أجوف.',
    },
    ruleSummaryAr: 'المعتل المثال أوله علة (وصل)، والأجوف أوسطه علة (قال/استعان)، والناقص آخره علة (دعا/قضى).',
  },
  {
    code: 'SLAB-65',
    unitCode: 'MO-UNIT-SAHIH',
    unitTitleAr: 'وحدة الفعل الصحيح والمعتل وإسناد الأفعال إلى الضمائر',
    labCategory: 'morphology_verb_type',
    relevantRoles: ['morph_target'],
    microSkillTag: 'عل-5',
    titleAr: 'الصحيح المضعّف وفكّ تضعيفه مع نون النسوة',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الفعل الذي فُكّ تضعيفه عند إسناده إلى نون النسوة.',
    promptInflectionAr: 'ما نوع الفعل «يَعْدُدْنَ» (ماضيه المجرد: عَدَّ)؟',
    sentenceDisplay: 'الطالباتُ يَعْدُدْنَ الكتبَ في المكتبةِ',
    tokens: [
      { index: 0, text: 'الطالباتُ', role: 'other' },
      { index: 1, text: 'يَعْدُدْنَ', role: 'morph_target' },
      { index: 2, text: 'الكتبَ', role: 'other' },
      { index: 3, text: 'في', role: 'other' },
      { index: 4, text: 'المكتبةِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يَعْدُدْنَ',
      wordMarked: 'يَعْدُدْنَ ← عَدَّ (صحيح مضعّف)',
      correctMark: 'verb_sahih_mahmuz_mudaaf',
      grammaticalCaseAr: 'فعل صحيح مضعّف ثلاثي (عَدَّ)، فُكّ تضعيفه وجوبًا لإسناده إلى نون النسوة.',
      explanationAr: 'أصل الفعل «عَدَّ» (ع د د) فهو صحيح مضعّف، ومع نون النسوة (ضمير رفع متحرك) يُفكّ التضعيف ← «يَعْدُدْنَ».',
    },
    ruleSummaryAr: 'الصحيح المضعّف يُفكّ تضعيفه عند إسناده إلى تاء الفاعل ونا الفاعلين ونون النسوة.',
  },

  // ========== UNIT 21 (Batch 2): وحدة المشتقات (SLAB-66 .. SLAB-68) ==========
  {
    code: 'SLAB-66',
    unitCode: 'MO-UNIT-MUSHTAQ',
    unitTitleAr: 'وحدة المشتقات (اسم الفاعل والمفعول وصيغ المبالغة)',
    labCategory: 'morphology_mushtaq',
    relevantRoles: ['morph_target'],
    microSkillTag: 'شت-2',
    titleAr: 'اسم الفاعل من غير الثلاثي (مُتقِن)',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد الكلمة المشتقة الدالة على من قام بالفعل في الجملة.',
    promptInflectionAr: 'صنّف المشتق «مُتقِنٌ» من حيث نوعه وفعله (أتقنَ).',
    sentenceDisplay: 'المهندسُ مُتقِنٌ تصميمَ الجسرِ',
    tokens: [
      { index: 0, text: 'المهندسُ', role: 'other' },
      { index: 1, text: 'مُتقِنٌ', role: 'morph_target' },
      { index: 2, text: 'تصميمَ', role: 'other' },
      { index: 3, text: 'الجسرِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'مُتقِنٌ',
      wordMarked: 'مُتقِنٌ (اسم فاعل من غير ثلاثي)',
      correctMark: 'mushtaq_fail_non3',
      grammaticalCaseAr: 'اسم فاعل من الفعل الرباعي «أتقنَ» (ميم مضمومة وكسر ما قبل الآخر).',
      explanationAr: 'نأتي بالمضارع «يُتقِنُ» ثم نبدل ياء المضارعة ميمًا مضمومة مع كسر القاف ← «مُتقِنٌ».',
    },
    ruleSummaryAr: 'اسم الفاعل من غير الثلاثي يبدأ بميم مضمومة مع كسر ما قبل الآخر، واسم المفعول بفتح ما قبل الآخر.',
  },
  {
    code: 'SLAB-67',
    unitCode: 'MO-UNIT-MUSHTAQ',
    unitTitleAr: 'وحدة المشتقات (اسم الفاعل والمفعول وصيغ المبالغة)',
    labCategory: 'morphology_mushtaq',
    relevantRoles: ['morph_target'],
    microSkillTag: 'شت-3',
    titleAr: 'اسم المفعول من الثلاثي الأجوف (مَصُون)',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على اسم المفعول المشتق من الفعل الثلاثي الأجوف في الجملة.',
    promptInflectionAr: 'حدّد التصنيف الصرفي الصحيح لكلمة «مَصُونٌ» (من الفعل صِينَ / صانَ).',
    sentenceDisplay: 'الحقُّ مَصُونٌ بقوةِ العدلِ',
    tokens: [
      { index: 0, text: 'الحقُّ', role: 'other' },
      { index: 1, text: 'مَصُونٌ', role: 'morph_target' },
      { index: 2, text: 'بقوةِ', role: 'other' },
      { index: 3, text: 'العدلِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'مَصُونٌ',
      wordMarked: 'مَصُونٌ (اسم مفعول من ثلاثي أجوف)',
      correctMark: 'mushtaq_mafool_3',
      grammaticalCaseAr: 'اسم مفعول من الثلاثي الأجوف «صانَ / يصونُ» بفتح الميم وحذف واو مفعول.',
      explanationAr: 'لصياغة اسم المفعول من الثلاثي الأجوف نأتي بالمضارع (يصون) ونبدل حرف المضارعة ميمًا مفتوحة ← «مَصُون».',
    },
    ruleSummaryAr: 'اسم المفعول من الثلاثي الأجوف يُصاغ بميم مفتوحة على صورة المضارع: قال←مَقُول، صان←مَصُون، باع←مَبِيع.',
  },
  {
    code: 'SLAB-68',
    unitCode: 'MO-UNIT-MUSHTAQ',
    unitTitleAr: 'وحدة المشتقات (اسم الفاعل والمفعول وصيغ المبالغة)',
    labCategory: 'morphology_mushtaq',
    relevantRoles: ['morph_target'],
    microSkillTag: 'شت-5',
    titleAr: 'صيغة المبالغة القياسية (مِعْطاء / شكور)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد صيغة المبالغة الدالة على كثرة الكرم والعطاء في الجملة.',
    promptInflectionAr: 'اختر التصنيف الصرفي الصحيح لكلمة «مِعطاءٌ» (على وزن مِفْعال).',
    sentenceDisplay: 'المحسنُ مِعطاءٌ للخيرِ في كلِّ حينٍ',
    tokens: [
      { index: 0, text: 'المحسنُ', role: 'other' },
      { index: 1, text: 'مِعطاءٌ', role: 'morph_target' },
      { index: 2, text: 'للخيرِ', role: 'other' },
      { index: 3, text: 'في', role: 'other' },
      { index: 4, text: 'كلِّ', role: 'other' },
      { index: 5, text: 'حينٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'مِعطاءٌ',
      wordMarked: 'مِعطاءٌ (صيغة مبالغة — مِفْعال)',
      correctMark: 'mushtaq_mubalagha',
      grammaticalCaseAr: 'صيغة مبالغة على وزن «مِفْعال» تدل على كثرة العطاء.',
      explanationAr: '«مِعطاءٌ» مشتقة من «أعطى» على وزن «مِفعال» وتدل على صفة كثرة العطاء لا على آلة، فهي صيغة مبالغة.',
    },
    ruleSummaryAr: 'صيغ المبالغة الخمس القياسية هي: فَعّال، مِفْعال، فَعُول، فَعِيل، فَعِل.',
  },

  // ========== UNIT 22: وحدة الأساليب والممنوع من الصرف (SLAB-69 .. SLAB-71) ==========
  {
    code: 'SLAB-69',
    unitCode: 'GR-UNIT-ASALIB',
    unitTitleAr: 'وحدة الأساليب (الشرط والتعجب والمدح والذم) والممنوع من الصرف',
    labCategory: 'grammar_verb',
    relevantRoles: ['particle', 'verb'],
    microSkillTag: 'ش-1',
    titleAr: 'جزم فعل الشرط وجوابه بالسكون',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد أداة الشرط الجازمة وفعل الشرط وجوابه بالنقر المباشر على الكلمات.',
    promptInflectionAr: 'ما علامة جزم فعل الشرط الصحيح الآخر «يجتهد»؟',
    sentenceDisplay: 'مَنْ يجتهدْ ينجحْ',
    tokens: [
      { index: 0, text: 'مَنْ', role: 'particle' },
      { index: 1, text: 'يجتهدْ', role: 'verb' },
      { index: 2, text: 'ينجحْ', role: 'verb' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'يجتهد',
      wordMarked: 'يجتهدْ',
      correctMark: 'mudari_sukun',
      grammaticalCaseAr: 'فعل مضارع مجزوم لأنه فعل الشرط وعلامة جزمه السكون الظاهر.',
      explanationAr: 'أداة الشرط الجازمة «مَنْ» تجزم فعلين: فعل الشرط «يجتهدْ» وجوابه «ينجحْ»، وكلاهما صحيح الآخر فيُجزمان بالسكون.',
    },
    ruleSummaryAr: 'أدوات الشرط الجازمة (إنْ، مَنْ، ما، مهما، متى، أينما) تجزم فعل الشرط وجوابه.',
  },
  {
    code: 'SLAB-70',
    unitCode: 'GR-UNIT-ASALIB',
    unitTitleAr: 'وحدة الأساليب (الشرط والتعجب والمدح والذم) والممنوع من الصرف',
    labCategory: 'grammar_verb',
    relevantRoles: ['particle', 'verb', 'object'],
    microSkillTag: 'ش-1',
    titleAr: 'جزم فعل الشرط المعتل الآخر بحذف حرف العلة',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'لوّن أداة الشرط الجازمة وفعلَي الشرط والجواب والمفعول به في الجملة.',
    promptInflectionAr: 'ما علامة جزم فعل الشرط المعتل الآخر «تسعَ»؟',
    sentenceDisplay: 'إنْ تسعَ للخيرِ تلقَ ثوابَهُ',
    tokens: [
      { index: 0, text: 'إنْ', role: 'particle' },
      { index: 1, text: 'تسعَ', role: 'verb' },
      { index: 2, text: 'للخيرِ', role: 'other' },
      { index: 3, text: 'تلقَ', role: 'verb' },
      { index: 4, text: 'ثوابَهُ', role: 'object' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'تسعـ...',
      wordMarked: 'تسعَ (حذف الألف)',
      correctMark: 'mudari_hadhf_illa',
      grammaticalCaseAr: 'فعل مضارع مجزوم وعلامة جزمه حذف حرف العلة (الألف) والفتحة قبلها دليل عليها.',
      explanationAr: 'الفعل «يسعى» معتل الآخر بالألف، وعند وقوعه فعلَ شرطٍ مجزومًا بـ «إنْ» تُحذف الألف وتبقى الفتحة دليلًا عليها.',
    },
    ruleSummaryAr: 'المضارع المعتل الآخر يُجزم بحذف حرف العلة (الواو أو الألف أو الياء) مع بقاء الحركة المجانسة.',
  },
  {
    code: 'SLAB-71',
    unitCode: 'GR-UNIT-ASALIB',
    unitTitleAr: 'وحدة الأساليب (الشرط والتعجب والمدح والذم) والممنوع من الصرف',
    labCategory: 'grammar',
    relevantRoles: ['verb', 'prep_phrase'],
    microSkillTag: 'ش-7',
    titleAr: 'جرّ الممنوع من الصرف بالفتحة نيابة عن الكسرة',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'حدّد الفعل والجار والمجرور الممنوع من الصرف في الجملة الآتية.',
    promptInflectionAr: 'ما علامة جرّ كلمة «مساجد» (صيغة منتهى الجموع النكرة غير المضافة)؟',
    sentenceDisplay: 'صلّيتُ في مساجدَ كثيرةٍ',
    tokens: [
      { index: 0, text: 'صلّيتُ', role: 'verb' },
      { index: 1, text: 'في', role: 'prep_phrase' },
      { index: 2, text: 'مساجدَ', role: 'prep_phrase' },
      { index: 3, text: 'كثيرةٍ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'مساجد',
      wordMarked: 'مساجدَ',
      correctMark: 'fatha',
      grammaticalCaseAr: 'اسم مجرور بحرف الجر «في» وعلامة جرّه الفتحة نيابةً عن الكسرة لأنه ممنوع من الصرف.',
      explanationAr: '«مساجدَ» صيغة منتهى الجموع جاءت نكرةً غير معرّفة بـ (الـ) وغير مضافة، فتُجر بالفتحة نيابةً عن الكسرة.',
    },
    ruleSummaryAr: 'يُجر الممنوع من الصرف بالفتحة إذا كان مجردًا من (الـ) والإضافة، ويُجر بالكسرة إذا عُرّف بـ (الـ) أو أُضيف.',
  },

  // ========== UNIT 23: وحدة الحروف الزائدة والمحذوفة وعلامات الترقيم (SLAB-72 .. SLAB-74) ==========
  {
    code: 'SLAB-72',
    unitCode: 'SP-UNIT-TARQIM',
    unitTitleAr: 'وحدة الحروف الزائدة والمحذوفة وعلامات الترقيم',
    labCategory: 'spelling_tarqim',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ر-1',
    titleAr: 'حذف الألف كتابةً لا نطقًا في أسماء الإشارة',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على الكلمة التي تُنطق فيها ألفٌ محذوفةٌ من الرسم الإملائي.',
    promptInflectionAr: 'حدّد القاعدة الإملائية الصحيحة في رسم كلمة «هذا».',
    sentenceDisplay: 'هذا الكتابُ مفيدٌ للقارئِ',
    tokens: [
      { index: 0, text: 'هذا', role: 'spelling_target' },
      { index: 1, text: 'الكتابُ', role: 'other' },
      { index: 2, text: 'مفيدٌ', role: 'other' },
      { index: 3, text: 'للقارئِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'هذا',
      wordMarked: 'هذا (حذف ألف ها التنبيه كتابةً)',
      correctMark: 'tarqim_hadhf_alif',
      grammaticalCaseAr: 'اسم إشارة حُذفت الألف بعد الهاء خطًّا مع بقائها نطقًا.',
      explanationAr: 'في كلمات محددة مثل (هذا، هذه، هؤلاء، ذلك، لكن، الرحمن، إله) تُنطق الألف ولا تُرسم في الكتابة.',
    },
    ruleSummaryAr: 'تُحذف الألف كتابةً لا نطقًا في: هذا، هذه، هذان، هؤلاء، ذلك، لكنّ، الرحمن، الله، إله، طه.',
  },
  {
    code: 'SLAB-73',
    unitCode: 'SP-UNIT-TARQIM',
    unitTitleAr: 'وحدة الحروف الزائدة والمحذوفة وعلامات الترقيم',
    labCategory: 'spelling_tarqim',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ر-4',
    titleAr: 'زيادة الواو رسمًا لا نطقًا في «أولئك»',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد الكلمة التي تشتمل على حرفٍ زائدٍ يُكتب ولا يُنطق.',
    promptInflectionAr: 'ما القاعدة الإملائية في رسم الواو في كلمة «أولئكَ»؟',
    sentenceDisplay: 'أولئكَ الطلابُ متفوّقونَ',
    tokens: [
      { index: 0, text: 'أولئكَ', role: 'spelling_target' },
      { index: 1, text: 'الطلابُ', role: 'other' },
      { index: 2, text: 'متفوّقونَ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'أولئكَ',
      wordMarked: 'أولئكَ (واو زائدة كتابةً لا نطقًا)',
      correctMark: 'tarqim_ziyada',
      grammaticalCaseAr: 'حرف الواو في «أولئكَ» زائدٌ في الرسم الإملائي ولا يُنطق.',
      explanationAr: 'تُزاد الواو خطًّا لا لفظًا في كلمات محدودة منها: (أولئك، أولو، أولات، عَمْرو) للتفريق أو الاتباع الإملائي.',
    },
    ruleSummaryAr: 'من الحروف الزائدة رسمًا لا نطقًا: الألف الفارقة بعد واو الجماعة، والواو في (عمرو، أولئك، أولو).',
  },
  {
    code: 'SLAB-74',
    unitCode: 'SP-UNIT-TARQIM',
    unitTitleAr: 'وحدة الحروف الزائدة والمحذوفة وعلامات الترقيم',
    labCategory: 'spelling_tarqim',
    relevantRoles: ['spelling_target'],
    microSkillTag: 'ر-5',
    titleAr: 'الفاصلة المنقوطة بين السبب والنتيجة',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على علامة الترقيم التي تربط بين الجملة وتعليلها.',
    promptInflectionAr: 'اختر علامة الترقيم الصحيحة المناسبة قبل عبارة التعليل «لأنَّ النجاحَ...».',
    sentenceDisplay: 'اجتهدْ في دروسِكَ ؛ لأنَّ النجاحَ ثمرةُ الجدِّ',
    tokens: [
      { index: 0, text: 'اجتهدْ', role: 'other' },
      { index: 1, text: 'في', role: 'other' },
      { index: 2, text: 'دروسِكَ', role: 'other' },
      { index: 3, text: '؛', role: 'spelling_target' },
      { index: 4, text: 'لأنَّ', role: 'other' },
      { index: 5, text: 'النجاحَ', role: 'other' },
      { index: 6, text: 'ثمرةُ', role: 'other' },
      { index: 7, text: 'الجدِّ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 3,
      wordUnmarked: '( علامة الترقيم )',
      wordMarked: '؛ (الفاصلة المنقوطة)',
      correctMark: 'tarqim_semicolon',
      grammaticalCaseAr: 'الفاصلة المنقوطة (؛) تُوضع بين جملتين الثانية سبب أو تعليل للأولى.',
      explanationAr: 'لأن الجملة الثانية مبدوءة بـ «لأنَّ» وتُعلّل الأمر بالاجتهاد، نضع بينهما الفاصلة المنقوطة (؛).',
    },
    ruleSummaryAr: 'تُوضع الفاصلة المنقوطة (؛) بين السبب والنتيجة أو قبل أدوات التعليل مثل (لأنّ، كي، لذلك).',
  },

  // ========== UNIT 24: وحدة المصادر واسما الزمان والمكان واسم الآلة والتفضيل (SLAB-75 .. SLAB-77) ==========
  {
    code: 'SLAB-75',
    unitCode: 'MO-UNIT-MASADIR',
    unitTitleAr: 'وحدة المصادر واسما الزمان والمكان واسم الآلة والتفضيل',
    labCategory: 'morphology_masadir',
    relevantRoles: ['morph_target'],
    microSkillTag: 'صد-1',
    titleAr: 'المصدر الصريح القياسي للفعل الرباعي (إِفْعَال)',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد المصدر الصريح المشتق قياسيًا من الفعل الرباعي «أتقنَ».',
    promptInflectionAr: 'ما التصنيف الصرفي الدقيق لكلمة «الإتقانُ»؟',
    sentenceDisplay: 'الإتقانُ أساسُ النجاحِ في العملِ',
    tokens: [
      { index: 0, text: 'الإتقانُ', role: 'morph_target' },
      { index: 1, text: 'أساسُ', role: 'other' },
      { index: 2, text: 'النجاحِ', role: 'other' },
      { index: 3, text: 'في', role: 'other' },
      { index: 4, text: 'العملِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'الإتقانُ',
      wordMarked: 'الإتقانُ (مصدر رباعي على وزن إِفْعَال)',
      correctMark: 'masdar_qiyasi',
      grammaticalCaseAr: 'مصدر صريح قياسي للفعل الرباعي «أَتْقَنَ» على وزن «إِفْعَال».',
      explanationAr: 'كل فعل رباعي على وزن «أَفْعَلَ» صحيح العين يأتي مصدره قياسيًا على وزن «إِفْعَال» مثل: أتقنَ ← إتقان.',
    },
    ruleSummaryAr: 'مصادر غير الثلاثي قياسية كلّها، ومن أشهر أوزان الرباعي: أَفْعَلَ ← إِفْعَال، فَعَّلَ ← تَفْعِيل.',
  },
  {
    code: 'SLAB-76',
    unitCode: 'MO-UNIT-MASADIR',
    unitTitleAr: 'وحدة المصادر واسما الزمان والمكان واسم الآلة والتفضيل',
    labCategory: 'morphology_masadir',
    relevantRoles: ['morph_target'],
    microSkillTag: 'صد-3',
    titleAr: 'اسم الزمان من الفعل الثلاثي (مَطْلَع)',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على اسم الزمان المشتق من الفعل الثلاثي «طلعَ» في الجملة.',
    promptInflectionAr: 'حدّد التصنيف الصرفي الصحيح لكلمة «مَطلَعُ» في سياق الجملة.',
    sentenceDisplay: 'مَطلَعُ الفجرِ وقتٌ مباركٌ',
    tokens: [
      { index: 0, text: 'مَطلَعُ', role: 'morph_target' },
      { index: 1, text: 'الفجرِ', role: 'other' },
      { index: 2, text: 'وقتٌ', role: 'other' },
      { index: 3, text: 'مباركٌ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'مَطلَعُ',
      wordMarked: 'مَطلَعُ (اسم زمان على وزن مَفْعَل)',
      correctMark: 'ism_zaman_makan',
      grammaticalCaseAr: 'اسم زمان من الثلاثي «طَلَعَ / يَطْلُعُ» مضموم العين في المضارع على وزن «مَفْعَل».',
      explanationAr: 'السياق (الفجرِ وقتٌ) يدل على الزمان، ولأن مضارع «طلعَ» مضموم العين (يطلُع) صيغ على وزن «مَفْعَل».',
    },
    ruleSummaryAr: 'يُصاغ اسما الزمان والمكان من الثلاثي على وزن «مَفْعَل» أو «مَفْعِل»، ويُميّز بينهما من سياق الجملة.',
  },
  {
    code: 'SLAB-77',
    unitCode: 'MO-UNIT-MASADIR',
    unitTitleAr: 'وحدة المصادر واسما الزمان والمكان واسم الآلة والتفضيل',
    labCategory: 'morphology_masadir',
    relevantRoles: ['morph_target'],
    microSkillTag: 'صد-6',
    titleAr: 'اسم التفضيل على وزن (أَفْعَل)',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد اسم التفضيل في الجملة بالنقر المباشر عليه.',
    promptInflectionAr: 'ما التصنيف الصرفي الدقيق لكلمة «أسمى» في الجملة؟',
    sentenceDisplay: 'الصدقُ أسمى فضيلةٍ يتحلّى بها الإنسانُ',
    tokens: [
      { index: 0, text: 'الصدقُ', role: 'other' },
      { index: 1, text: 'أسمى', role: 'morph_target' },
      { index: 2, text: 'فضيلةٍ', role: 'other' },
      { index: 3, text: 'يتحلّى', role: 'other' },
      { index: 4, text: 'بها', role: 'other' },
      { index: 5, text: 'الإنسانُ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'أسمى',
      wordMarked: 'أسمى (اسم تفضيل على وزن أَفْعَل)',
      correctMark: 'ism_tafdil',
      grammaticalCaseAr: 'اسم تفضيل مضاف إلى نكرة يلزم الإفراد والتذكير.',
      explanationAr: '«أسمى» اسم تفضيل مشتق من الفعل الثلاثي «سما» على وزن «أفعل»، ولأنه مضاف إلى نكرة («فضيلةٍ») لزم الإفراد والتذكير.',
    },
    ruleSummaryAr: 'اسم التفضيل يُصاغ على وزن (أَفْعَل) ومؤنثه (فُعْلَى)، ويلزم الإفراد والتذكير إذا كان مجردًا أو مضافًا إلى نكرة.',
  },

  // ========== UNIT 25: وحدة علم البيان (SLAB-78 .. SLAB-80) ==========
  {
    code: 'SLAB-78',
    unitCode: 'RH-UNIT-BAYAN',
    unitTitleAr: 'وحدة علم البيان (التشبيه والاستعارة والكناية)',
    labCategory: 'rhetoric_bayan',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بي-2',
    titleAr: 'التشبيه البليغ بصورة المبتدأ والخبر',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد طرفَي الصورة البيانية (المشبّه والمشبّه به) بالنقر عليهما داخل الجملة.',
    promptInflectionAr: 'ما نوع الصورة البيانية في قولنا «العلمُ نورٌ»؟',
    sentenceDisplay: 'العلمُ نورٌ يهدي العقولَ',
    tokens: [
      { index: 0, text: 'العلمُ', role: 'rhetoric_target' },
      { index: 1, text: 'نورٌ', role: 'rhetoric_target' },
      { index: 2, text: 'يهدي', role: 'other' },
      { index: 3, text: 'العقولَ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 1,
      wordUnmarked: 'العلمُ نورٌ',
      wordMarked: 'العلمُ نورٌ (تشبيه بليغ)',
      correctMark: 'bayan_tashbih_baligh',
      grammaticalCaseAr: 'تشبيه بليغ حُذفت منه أداة التشبيه ووجه الشبه وجاء على صورة المبتدأ والخبر.',
      explanationAr: 'شُبّه «العلمُ» (المشبّه) بـ «نورٌ» (المشبّه به) مباشرةً دون أداة أو وجه شبه؛ لادعاء اتحاد الطرفين، فهذا تشبيه بليغ.',
    },
    ruleSummaryAr: 'التشبيه البليغ يقتصر على ركنين فقط: المشبّه والمشبّه به، وهو أبلغ صور التشبيه المفرد.',
  },
  {
    code: 'SLAB-79',
    unitCode: 'RH-UNIT-BAYAN',
    unitTitleAr: 'وحدة علم البيان (التشبيه والاستعارة والكناية)',
    labCategory: 'rhetoric_bayan',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بي-5',
    titleAr: 'الاستعارة المكنية وسرّ جمالها التشخيص',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على اللفظين اللذين يشكّلان الاستعارة المكنية في الجملة.',
    promptInflectionAr: 'ما نوع الصورة البيانية في قولنا «تبسّمَ الربيعُ»؟',
    sentenceDisplay: 'تبسّمَ الربيعُ في الحقولِ الخضراءِ',
    tokens: [
      { index: 0, text: 'تبسّمَ', role: 'rhetoric_target' },
      { index: 1, text: 'الربيعُ', role: 'rhetoric_target' },
      { index: 2, text: 'في', role: 'other' },
      { index: 3, text: 'الحقولِ', role: 'other' },
      { index: 4, text: 'الخضراءِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'تبسّمَ الربيعُ',
      wordMarked: 'تبسّمَ الربيعُ (استعارة مكنية — تشخيص)',
      correctMark: 'bayan_istiara_makniya',
      grammaticalCaseAr: 'استعارة مكنية شُبّه فيها الربيع بإنسانٍ يبتسم، وحُذف المشبّه به وبقي لازمه «تبسّمَ».',
      explanationAr: 'ذكر المشبّه (الربيع) وحذف المشبّه به (الإنسان) مع الإتيان بشيء من لوازمه (التبسّم) يجعل الصورة استعارةً مكنيةً سر جمالها التشخيص.',
    },
    ruleSummaryAr: 'الاستعارة المكنية يُذكر فيها المشبّه ويُحذف المشبّه به مع قرينة تدل عليه من لوازمه.',
  },
  {
    code: 'SLAB-80',
    unitCode: 'RH-UNIT-BAYAN',
    unitTitleAr: 'وحدة علم البيان (التشبيه والاستعارة والكناية)',
    labCategory: 'rhetoric_bayan',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بي-6',
    titleAr: 'الكناية عن صفة الكرم',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد التركيب الكنائي الذي يدلّ بلوازمه على صفة الكرم.',
    promptInflectionAr: 'ما اللون البياني في قولنا «بابُهُ مفتوحٌ»؟',
    sentenceDisplay: 'فلانٌ بابُهُ مفتوحٌ للضيوفِ دائمًا',
    tokens: [
      { index: 0, text: 'فلانٌ', role: 'other' },
      { index: 1, text: 'بابُهُ', role: 'rhetoric_target' },
      { index: 2, text: 'مفتوحٌ', role: 'rhetoric_target' },
      { index: 3, text: 'للضيوفِ', role: 'other' },
      { index: 4, text: 'دائمًا', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'بابُهُ مفتوحٌ',
      wordMarked: 'بابُهُ مفتوحٌ (كناية عن صفة الكرم)',
      correctMark: 'bayan_kinaya',
      grammaticalCaseAr: 'كناية عن صفة الكرم وحسن الضيافة مع جواز إرادة المعنى الحقيقي.',
      explanationAr: 'العبارة تصح على حقيقتها لكنها تُشير إلى لازمها وهو الكرم، والفرق الجوهري عن الاستعارة عدم وجود قرينة تمنع المعنى الأصلي.',
    },
    ruleSummaryAr: 'الكناية تعبير أُريد به لازم معناه مع جواز إرادة المعنى الحقيقي، وسر جمالها الإتيان بالمعنى مصحوبًا بالدليل.',
  },

  // ========== UNIT 26: وحدة علم المعاني (SLAB-81 .. SLAB-83) ==========
  {
    code: 'SLAB-81',
    unitCode: 'RH-UNIT-MAANI',
    unitTitleAr: 'وحدة علم المعاني (الخبر والإنشاء والقصر والإيجاز)',
    labCategory: 'rhetoric_maani',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'مع-1',
    titleAr: 'الأسلوب الخبري الإنكاري (المؤكَّد بأداتين)',
    difficulty: 'أساسي',
    promptRoleAr: 'حدّد موضعَي التوكيد (إنَّ واللام المزحلقة) في الجملة الخبرية الآتية.',
    promptInflectionAr: 'ما نوع الأسلوب البلاغي في قولنا «إنَّ الصدقَ لَمُنجٍ لصاحبِهِ»؟',
    sentenceDisplay: 'إنَّ الصدقَ لَمُنجٍ لصاحبِهِ',
    tokens: [
      { index: 0, text: 'إنَّ', role: 'rhetoric_target' },
      { index: 1, text: 'الصدقَ', role: 'other' },
      { index: 2, text: 'لَمُنجٍ', role: 'rhetoric_target' },
      { index: 3, text: 'لصاحبِهِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'إنَّ ... لَمُنجٍ',
      wordMarked: 'إنَّ الصدقَ لَمُنجٍ (أسلوب خبري إنكاري)',
      correctMark: 'maani_khabar',
      grammaticalCaseAr: 'أسلوب خبري إنكاري مؤكَّد بمؤكدين هما: (إنَّ) واللام المزحلقة في الخبر.',
      explanationAr: 'الجملة تحتمل الصدق والكذب لذاتها فهي خبرية، وقد اجتمع فيها مؤكدان (إنّ + اللام) لمخاطبة المنكِر فتُسمى خبرًا إنكاريًا.',
    },
    ruleSummaryAr: 'أضرب الخبر ثلاثة: ابتدائي (بلا مؤكد)، وطلبي (بمؤكد واحد)، وإنكاري (بمؤكدين فأكثر).',
  },
  {
    code: 'SLAB-82',
    unitCode: 'RH-UNIT-MAANI',
    unitTitleAr: 'وحدة علم المعاني (الخبر والإنشاء والقصر والإيجاز)',
    labCategory: 'rhetoric_maani',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'مع-3',
    titleAr: 'الأسلوب الإنشائي الطلبي (الاستفهام البلاغي للنفي)',
    difficulty: 'متوسط',
    promptRoleAr: 'انقر على أداة الاستفهام التي افتتحت الأسلوب الإنشائي الطلبي.',
    promptInflectionAr: 'حدّد نوع الأسلوب البلاغي في قولنا «هلْ يستوي الذينَ يعلمونَ والذينَ لا يعلمونَ؟».',
    sentenceDisplay: 'هلْ يستوي الذينَ يعلمونَ والذينَ لا يعلمونَ؟',
    tokens: [
      { index: 0, text: 'هلْ', role: 'rhetoric_target' },
      { index: 1, text: 'يستوي', role: 'other' },
      { index: 2, text: 'الذينَ', role: 'other' },
      { index: 3, text: 'يعلمونَ', role: 'other' },
      { index: 4, text: 'والذينَ', role: 'other' },
      { index: 5, text: 'لا', role: 'other' },
      { index: 6, text: 'يعلمونَ؟', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'هلْ',
      wordMarked: 'هلْ يستوي...؟ (إنشائي طلبي — استفهام غرضه النفي)',
      correctMark: 'maani_insha_talabi',
      grammaticalCaseAr: 'أسلوب إنشائي طلبي نوعه استفهام، غرضه البلاغي النفي (أي: لا يستوون).',
      explanationAr: 'الاستفهام من أنواع الإنشاء الطلبي الخمسة، وهنا يصح وضع أداة النفي «لا» مكان «هلْ» فيكون غرضه البلاغي النفي.',
    },
    ruleSummaryAr: 'الإنشاء الطلبي خمسة أنواع: الأمر، النهي، الاستفهام، النداء، التمنّي؛ وتخرج لأغراض بلاغية تُفهم من السياق.',
  },
  {
    code: 'SLAB-83',
    unitCode: 'RH-UNIT-MAANI',
    unitTitleAr: 'وحدة علم المعاني (الخبر والإنشاء والقصر والإيجاز)',
    labCategory: 'rhetoric_maani',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'مع-5',
    titleAr: 'أسلوب القصر بأداة القصر «إنّما»',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد أداة القصر التي تفيد التخصيص والتوكيد في الجملة.',
    promptInflectionAr: 'ما الأسلوب البلاغي الذي تحقّقه «إنّما» في الجملة؟',
    sentenceDisplay: 'إنّما الأعمالُ بالنيّاتِ',
    tokens: [
      { index: 0, text: 'إنّما', role: 'rhetoric_target' },
      { index: 1, text: 'الأعمالُ', role: 'other' },
      { index: 2, text: 'بالنيّاتِ', role: 'other' },
    ],
    inflectionTarget: {
      tokenIndex: 0,
      wordUnmarked: 'إنّما',
      wordMarked: 'إنّما الأعمالُ بالنيّاتِ (أسلوب قصر)',
      correctMark: 'maani_qasr',
      grammaticalCaseAr: 'أسلوب قصر وسيلته «إنّما»، يفيد تخصيص اعتبار الأعمال بنيات أصحابها وتوكيد الحكم.',
      explanationAr: '«إنّما» من أشهر وسائل القصر، وتقصر المبتدأ (الأعمال) على الخبر (بالنيّات) فتفيد التخصيص والتوكيد.',
    },
    ruleSummaryAr: 'من وسائل أسلوب القصر: إنّما، والنفي والاستثناء، وتقديم ما حقّه التأخير، والعطف بـ (لا، بل، لكن).',
  },

  // ========== UNIT 27: وحدة علم البديع (SLAB-84 .. SLAB-86) ==========
  {
    code: 'SLAB-84',
    unitCode: 'RH-UNIT-BADI',
    unitTitleAr: 'وحدة علم البديع (الطباق والمقابلة والجناس والسجع)',
    labCategory: 'rhetoric_badi',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بدع-1',
    titleAr: 'طباق الإيجاب لإبراز المعنى وتوضيحه',
    difficulty: 'أساسي',
    promptRoleAr: 'انقر على اللفظين المتضادّين اللذين يشكّلان الطباق في الجملة.',
    promptInflectionAr: 'ما المحسّن البديعي بين «السرَّ» و«العلانيةَ»؟',
    sentenceDisplay: 'يعلمُ اللهُ السرَّ والعلانيةَ',
    tokens: [
      { index: 0, text: 'يعلمُ', role: 'other' },
      { index: 1, text: 'اللهُ', role: 'other' },
      { index: 2, text: 'السرَّ', role: 'rhetoric_target' },
      { index: 3, text: 'والعلانيةَ', role: 'rhetoric_target' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'السرَّ / العلانيةَ',
      wordMarked: 'السرَّ والعلانيةَ (طباق إيجاب)',
      correctMark: 'badi_tibaq',
      grammaticalCaseAr: 'طباق إيجاب بين لفظين متقابلين في المعنى، أثره توضيح المعنى وتوكيده.',
      explanationAr: 'اجتمع اللفظ «السرّ» وضده «العلانية» في جملة واحدة، فهذا طباق إيجاب (محسّن معنوي).',
    },
    ruleSummaryAr: 'الطباق جمعٌ بين لفظين متضادين (إيجابًا مثل: السر والعلانية، أو سلبًا مثل: يعلم ولا يعلم) لتوضيح المعنى وتوكيده.',
  },
  {
    code: 'SLAB-85',
    unitCode: 'RH-UNIT-BADI',
    unitTitleAr: 'وحدة علم البديع (الطباق والمقابلة والجناس والسجع)',
    labCategory: 'rhetoric_badi',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بدع-2',
    titleAr: 'المقابلة بين معنيين متقابلين على الترتيب',
    difficulty: 'متوسط',
    promptRoleAr: 'حدّد ألفاظ الجملتين المتقابلتين (الأربع كلمات) لإظهار المقابلة.',
    promptInflectionAr: 'ما المحسّن البديعي في قولنا «فليضحكوا قليلًا وليبكوا كثيرًا»؟',
    sentenceDisplay: 'فليضحكوا قليلًا وليبكوا كثيرًا',
    tokens: [
      { index: 0, text: 'فليضحكوا', role: 'rhetoric_target' },
      { index: 1, text: 'قليلًا', role: 'rhetoric_target' },
      { index: 2, text: 'وليبكوا', role: 'rhetoric_target' },
      { index: 3, text: 'كثيرًا', role: 'rhetoric_target' },
    ],
    inflectionTarget: {
      tokenIndex: 2,
      wordUnmarked: 'يضحكوا قليلًا / يبكوا كثيرًا',
      wordMarked: 'فليضحكوا قليلًا وليبكوا كثيرًا (مقابلة)',
      correctMark: 'badi_muqabala',
      grammaticalCaseAr: 'مقابلة بين معنيين (الضحك القليل) وما يقابلهما على الترتيب (البكاء الكثير).',
      explanationAr: 'حين يتقابل معنيان أو أكثر مع ما يضادّهما على الترتيب، نكون أمام «مقابلة» لا مجرد طباق بين كلمتين.',
    },
    ruleSummaryAr: 'المقابلة تكون بين جملتين أو معنيين فأكثر مقابل أضدادهما على الترتيب، وهي أوسع أثرًا من الطباق المفرد.',
  },
  {
    code: 'SLAB-86',
    unitCode: 'RH-UNIT-BADI',
    unitTitleAr: 'وحدة علم البديع (الطباق والمقابلة والجناس والسجع)',
    labCategory: 'rhetoric_badi',
    relevantRoles: ['rhetoric_target'],
    microSkillTag: 'بدع-3',
    titleAr: 'الجناس التام وجرسه الموسيقي',
    difficulty: 'تحدٍّ',
    promptRoleAr: 'انقر على اللفظين المتطابقين في الحروف المختلفين في المعنى.',
    promptInflectionAr: 'ما المحسّن البديعي اللفظي بين «المغربَ» الأولى و«المغربِ» الثانية؟',
    sentenceDisplay: 'صليتُ المغربَ في بلادِ المغربِ',
    tokens: [
      { index: 0, text: 'صليتُ', role: 'other' },
      { index: 1, text: 'المغربَ', role: 'rhetoric_target' },
      { index: 2, text: 'في', role: 'other' },
      { index: 3, text: 'بلادِ', role: 'other' },
      { index: 4, text: 'المغربِ', role: 'rhetoric_target' },
    ],
    inflectionTarget: {
      tokenIndex: 4,
      wordUnmarked: 'المغربَ / المغربِ',
      wordMarked: 'المغربَ … المغربِ (جناس تام)',
      correctMark: 'badi_jinas',
      grammaticalCaseAr: 'جناس تام: اتفق اللفظان في نوع الحروف وعددها وترتيبها وضبطها، واختلفا في المعنى (الصلاة والبلد).',
      explanationAr: '«المغربَ» الأولى بمعنى صلاة المغرب، و«المغربِ» الثانية اسم البلد؛ وتطابقهما لفظًا مع اختلاف المعنى يُحدث جناسًا تامًا يعطي جرسًا موسيقيًا.',
    },
    ruleSummaryAr: 'الجناس التام اتفاق لفظين في النطق واختلافهما في المعنى، وهو محسّن لفظي يُحدث جرسًا موسيقيًا يُطرب الأذن.',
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
