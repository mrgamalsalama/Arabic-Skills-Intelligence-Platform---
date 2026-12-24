// ============================================================================
// Bundle 3 — Pillar 3: Actionable 10-Min Home Micro-Activities for Parents
// Builds concrete, ready-to-run Arabic family activities tailored to the child's
// real skill gaps, Masar ready skills, and grade level — zero teacher expertise needed!
// ============================================================================

export type ParentActivityEngagementRating = 'easy' | 'just_right' | 'challenging';

export interface HomeMicroActivityTemplate {
  activityKey: string;
  domainCode: string;
  domainLabelAr: string;
  titleAr: string;
  durationMinutes: number;
  targetSkillTitleAr: string;
  parentScriptAr: string;
  readyPromptsAr: string[];
  successCueAr: string;
}

export interface ParentHomeMicroActivityDto extends HomeMicroActivityTemplate {
  completed: boolean;
  engagementRating: ParentActivityEngagementRating | null;
  parentNoteAr: string | null;
  completedAt: string | null;
}

export interface ParentHomeActivitiesWorkspaceDto {
  studentId: number;
  studentName: string;
  gradeLevel: number;
  weekKey: string;
  weekLabelAr: string;
  completedThisWeekCount: number;
  totalThisWeekCount: number;
  totalCompletedAllTime: number;
  activeWeeksStreak: number;
  activities: ParentHomeMicroActivityDto[];
}

export function computeIsoWeekKey(date = new Date()): { weekKey: string; weekLabelAr: string } {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const weekKey = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  const weekStart = new Date(date);
  weekStart.setDate(date.getDate() - date.getDay());
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);

  const fmt = (d: Date) =>
    d.toLocaleDateString('ar-SA', { month: 'short', day: 'numeric' });
  return {
    weekKey,
    weekLabelAr: `أسبوع ${fmt(weekStart)} – ${fmt(weekEnd)}`,
  };
}

interface DomainActivityBankItem {
  domainCode: string;
  domainLabelAr: string;
  titleAr: string;
  durationMinutes: number;
  parentScriptAr: string;
  readyPromptsByStage: Record<'early' | 'upper', string[]>;
  successCueAr: string;
}

const DOMAIN_HOME_ACTIVITY_BANK: Record<string, DomainActivityBankItem> = {
  RD: {
    domainCode: 'RD',
    domainLabelAr: 'الفهم القرائي والطلاقة',
    titleAr: 'لعبة «دقيقتان قراءة جهرية وفكرة رئيسة»',
    durationMinutes: 4,
    parentScriptAr:
      'اطلب من ابنك قراءة فقرة قصيرة بصوت واضح لمدة دقيقتين، ثم اسأله: «لو أردتَ وضع عنوان جذاب لهذه الفقرة في 4 كلمات، ماذا ستختار؟ ولماذا؟».',
    readyPromptsByStage: {
      early: [
        '«زارَ سالِمٌ جَدَّهُ فِي المَزرَعَةِ وَساعَدَهُ فِي سَقيِ النَّخيلِ.» — ما العنوان الأنسب؟',
        'استخرجْ من الفقرة كلمة تدلّ على التعاون أو المساعدة.',
        'اقرأ الجملة الأخيرة مرة ثانية مع الوقوف الهادئ عند النقطة.',
      ],
      upper: [
        'اقرأ فقرة من قصة أو مقال علمي قصير لمدة دقيقتين ثم لخّص فكرتها المحورية بجملة واحدة.',
        'ما الدليل الذي ذكره الكاتب لدعم فكرته في النص؟',
        'اختر كلمة جديدة من النص وخمّن معناها من السياق قبل البحث عنها.',
      ],
    },
    successCueAr: 'يقرأ بسلاسة دون تقطيع متكرر ويستطيع صياغة الفكرة الرئيسة بأسلوبه الخاص.',
  },
  SP: {
    domainCode: 'SP',
    domainLabelAr: 'الإملاء والكتابة الصحيحة',
    titleAr: 'تحدّي «٥ كلمات في ٣ دقائق» (الإملاء السريع)',
    durationMinutes: 3,
    parentScriptAr:
      'انطق ٥ كلمات بوضوح وبسرعة هادئة ليكتبها ابنك على ورقة، ثم دعه يكتشف أي خطأ بنفسه قبل أن تصحّحه له مع تشجيع كل كلمة صحيحة.',
    readyPromptsByStage: {
      early: [
        'كلمات للتدريب: مَدرَسَة · شَجَرَة · صَديقٌ · قَرَأَ · يَكتُبُ',
        'اسأله: هل تنتهي كلمة «مَدرَسَة» بتاء مربوطة أم مفتوحة؟ ولماذا؟',
        'أعد كتابة الكلمة التي أخطأ فيها مرة واحدة بخط جميل وواضح.',
      ],
      upper: [
        'كلمات للتدريب: مُؤمِن · بِئر · سَأَلَ · دَعا · هَدى',
        'اسأله عن سبب رسم الهمزة المتوسطة في «بِئر» على ياء (نبرة) وفي «مُؤمِن» على واو.',
        'اطلب منه توظيف كلمتين منها في جملة مفيدة مضبوطة بعلامات الترقيم.',
      ],
    },
    successCueAr: 'يكتب ٤ من ٥ كلمات إملائيًا بشكل صحيح ويشرح سبب الرسم الصحيح بكلمات بسيطة.',
  },
  GR: {
    domainCode: 'GR',
    domainLabelAr: 'النحو والتراكيب',
    titleAr: 'لعبة «مَن قام بالفعل؟» من أحداث اليوم',
    durationMinutes: 3,
    parentScriptAr:
      'كوِّن معه ٣ جمل قصيرة عن مواقف حدثت اليوم في البيت أو المدرسة، واسأله في كل جملة: «ما الفعل؟ ومَن الفاعل؟ وما حركته الأخيرة؟».',
    readyPromptsByStage: {
      early: [
        '«رَتَّبَ الطَّالِبُ حَقيبَتَهُ.» — أين الفعل؟ ومَن الفاعل؟',
        '«سَقَتِ الأُمُّ الأَزهارَ.» — هل الجملة اسمية أم فعلية؟',
        'حوّل الجملة الآتية إلى جملة اسمية: «يَقرَأُ أَحمَدُ القِصَّةَ».',
      ],
      upper: [
        '«أَنجَزَ المُتَفَوِّقونَ المَشروعَ بِإِتقانٍ.» — ما علامة رفع الفاعل هنا ولماذا؟',
        'أدخلْ «إنَّ» ثم «كانَ» على جملة «العِلمُ نافِعٌ» ولاحظْ تغيّر الحركات.',
        'كوِّن جملة تحتوي على مفعول به منصوب بالياء (مثنى أو جمع مذكر سالم).',
      ],
    },
    successCueAr: 'يميّز ركني الجملة بسرعة ويضبط الحركة الإعرابية الأخيرة نطقًا بشكل صحيح.',
  },
  VC: {
    domainCode: 'VC',
    domainLabelAr: 'المفردات والدلالة',
    titleAr: 'تحدّي «المرادف والضد في دقيقة»',
    durationMinutes: 3,
    parentScriptAr:
      'اذكر كلمة فصيحة من حياتنا اليومية، واطلب منه إحضار مرادفها وضدها ثم استخدامها في جملة جديدة من إنشائه.',
    readyPromptsByStage: {
      early: [
        'كلمة «سَعيد»: ما مرادفها (فَرِح)؟ وما ضدها (حَزين)؟',
        'كلمة «شُجاع»: ضَعها في جملة قصيرة من إنشائك.',
        'كلمة «نَظيف»: اذكر ضدها وموقفًا يعبّر عنها.',
      ],
      upper: [
        'كلمة «مُثابِر»: ما مرادفها الدقيق؟ وما ضدها؟',
        'فرّق في المعنى بين: «أَصغى» و«سَمِعَ» في جملتين.',
        'استخدم كلمة «ازدَهَرَ» في جملة تعبّر عن العلم أو الوطن.',
      ],
    },
    successCueAr: 'يقدّم المرادف والضد بدقة ويصوغ جملة فصيحة سليمة المعنى.',
  },
  WR: {
    domainCode: 'WR',
    domainLabelAr: 'التعبير والكتابة',
    titleAr: 'بطاقة «٣ جمل مترابطة بأدوات الربط»',
    durationMinutes: 4,
    parentScriptAr:
      'اطلب منه كتابة ٣ جمل مترابطة عن أجمل موقف مرّ به اليوم باستخدام أداتي ربط مثل (لذلك، ثمّ، بينما، لأنّ) ووضع النقطة والفاصلة.',
    readyPromptsByStage: {
      early: [
        'ابدأ بـ: «اليَومَ تَعَلَّمتُ شَيئًا جَميلًا، حَيثُ...»',
        'استخدم أداة الربط «ثُمَّ» لذكر الحدث الثاني.',
        'اختمْ بجملة تعبّر عن شعورك ولا تنسَ النقطة في النهاية.',
      ],
      upper: [
        'اكتب فقرة من ٤ جمل تُقنع فيها صديقك بقراءة كتاب أعجبك.',
        'وظّف أداتَي ربط مختلفتين مثل «لِذَلِكَ» و«عَلاوَةً عَلَى ذَلِكَ».',
        'راجع الفقرة معًا وتأكّد من خلوّها من التكرار ووجود علامات الترقيم.',
      ],
    },
    successCueAr: 'يكتب فقرة مترابطة متسلسلة الأفكار بعلامات ترقيم واضحة دون تكرار ممل.',
  },
  MO: {
    domainCode: 'MO',
    domainLabelAr: 'الصرف وبنية الكلمة',
    titleAr: 'لعبة «عائلة الجذر الثلاثي»',
    durationMinutes: 3,
    parentScriptAr:
      'اختر جذرًا عربيًا بسيطًا (مثل ك-ت-ب أو ع-ل-م)، وتنافسا في توليد أكبر عدد من الكلمات المشتقة منه خلال دقيقتين!',
    readyPromptsByStage: {
      early: [
        'جذر (كَ تَ بَ): كاتِب · مَكتوب · مَكتَبَة · كِتاب.',
        'جذر (لَ عِ بَ): لاعِب · مَلعَب · لُعبَة.',
        'اختر كلمة من العائلة وضعها في جملة جميلة.',
      ],
      upper: [
        'جذر (عَ لِ مَ): عالِم · مَعلوم · تَعليم · استِعلام · مُعَلِّم.',
        'حدّد اسم الفاعل واسم المفعول من الفعل «فَهِمَ» و«أَنجَزَ».',
        'اذكر الوزن الصرفي لكلمتي: «مَكتوب» (مَفعول) و«كاتِب» (فاعِل).',
      ],
    },
    successCueAr: 'يولّد 4 مشتقات صحيحة من الجذر الواحد ويميّز معناها الدقيق.',
  },
};

export function buildTailoredHomeMicroActivities(params: {
  gradeLevel: number;
  weakestSkills: Array<{ subjectCode: string; skillTitle: string }>;
  masarReadySkillTitles?: string[];
  latestOrfNeedsSupport?: boolean;
}): HomeMicroActivityTemplate[] {
  const stage: 'early' | 'upper' = params.gradeLevel <= 5 ? 'early' : 'upper';
  const chosenDomains: Array<{ domainCode: string; targetSkillTitleAr: string }> = [];
  const usedDomains = new Set<string>();

  if (params.latestOrfNeedsSupport) {
    usedDomains.add('RD');
    chosenDomains.push({
      domainCode: 'RD',
      targetSkillTitleAr: 'الطلاقة القرائية الجهرية والفهم',
    });
  }

  for (const sk of params.weakestSkills) {
    const code = DOMAIN_HOME_ACTIVITY_BANK[sk.subjectCode] ? sk.subjectCode : 'GR';
    if (!usedDomains.has(code)) {
      usedDomains.add(code);
      chosenDomains.push({
        domainCode: code,
        targetSkillTitleAr: sk.skillTitle,
      });
    }
    if (chosenDomains.length >= 3) break;
  }

  const fallbackOrder: Array<{ code: string; fallbackTitle: string }> = [
    { code: 'RD', fallbackTitle: params.masarReadySkillTitles?.[0] ?? 'الفهم القرائي والطلاقة الجهرية' },
    { code: 'SP', fallbackTitle: 'الدقة الإملائية ورسم الهمزات والتاء' },
    { code: 'GR', fallbackTitle: 'ضبط الجملة العربية والإعراب السليم' },
    { code: 'WR', fallbackTitle: 'التعبير الكتابي المترابط' },
  ];

  for (const fb of fallbackOrder) {
    if (chosenDomains.length >= 3) break;
    if (!usedDomains.has(fb.code)) {
      usedDomains.add(fb.code);
      chosenDomains.push({
        domainCode: fb.code,
        targetSkillTitleAr: fb.fallbackTitle,
      });
    }
  }

  return chosenDomains.slice(0, 3).map((entry, idx) => {
    const bank = DOMAIN_HOME_ACTIVITY_BANK[entry.domainCode] ?? DOMAIN_HOME_ACTIVITY_BANK.RD;
    return {
      activityKey: `home_${entry.domainCode.toLowerCase()}_${idx + 1}`,
      domainCode: bank.domainCode,
      domainLabelAr: bank.domainLabelAr,
      titleAr: bank.titleAr,
      durationMinutes: bank.durationMinutes,
      targetSkillTitleAr: entry.targetSkillTitleAr,
      parentScriptAr: bank.parentScriptAr,
      readyPromptsAr: bank.readyPromptsByStage[stage],
      successCueAr: bank.successCueAr,
    };
  });
}
