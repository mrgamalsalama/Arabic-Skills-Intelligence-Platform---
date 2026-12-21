export interface RootDerivativeNode {
  word: string;
  patternAr: string;
  roleAr: string;
  meaningAr: string;
}

export interface MorphologyExerciseItem {
  id: string;
  vocalizedWord: string;
  plainWord: string;
  rootLetters: [string, string, string];
  patternAr: string;
  patternOptions: string[];
  derivationTypeAr: string;
  extraLetters: string[]; // Letters from سألتمونيها added beyond the 3 root letters (empty if مجرد)
  meaningAr: string;
  exampleSentenceAr: string;
  difficultyLevel: 1 | 2 | 3;
  targetSkillCode: string;
  rootFamily: RootDerivativeNode[];
}

export interface MorphologyEvaluationResult {
  scorePercent: number;
  isRootCorrect: boolean;
  isPatternCorrect: boolean;
  isExtraLettersCorrect: boolean;
  expectedRootDisplay: string;
  expectedPattern: string;
  expectedExtraLetters: string[];
  feedbackItemsAr: Array<{
    dimensionAr: string;
    isCorrect: boolean;
    messageAr: string;
  }>;
  morphologicalBreakdown: Array<{
    letter: string;
    isRootLetter: boolean;
    scaleSlotAr: 'ف' | 'ع' | 'ل' | 'زائد';
  }>;
}

export const SAALTUMUNIHA_LETTERS = ['س', 'أ', 'ل', 'ت', 'م', 'و', 'ن', 'ي', 'ه', 'ا', 'ة'] as const;

const DIACRITICS_REGEX = /[\u064B-\u065F\u0670]/g;

export function normalizeArabicMorphText(input: string): string {
  return input
    .replace(DIACRITICS_REGEX, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/\s+/g, '')
    .trim();
}

export function normalizeRootInput(raw: string | string[]): string {
  const joined = Array.isArray(raw) ? raw.join('') : raw;
  return normalizeArabicMorphText(joined).replace(/[^\u0621-\u064A]/g, '');
}

const ROOT_FAMILIES: Record<string, RootDerivativeNode[]> = {
  كتب: [
    { word: 'كَاتِب', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'مَن يقوم بالكتابة' },
    { word: 'مَكْتُوب', patternAr: 'مَفْعُول', roleAr: 'اسم مفعول', meaningAr: 'الشيء الذي كُتب' },
    { word: 'مَكْتَبَة', patternAr: 'مَفْعَلَة', roleAr: 'اسم مكان', meaningAr: 'موضع حفظ الكتب والمطالعة' },
    { word: 'كِتَابَة', patternAr: 'فِعَالَة', roleAr: 'مصدر', meaningAr: 'حرفة التدوين والتعبير بالخط' },
    { word: 'اسْتَكْتَبَ', patternAr: 'اسْتَفْعَلَ', roleAr: 'فعل مزيد بالطلب', meaningAr: 'طلب من غيره أن يكتب' },
  ],
  علم: [
    { word: 'عَالِم', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'ذو العلم والمعرفة الواسعة' },
    { word: 'مَعْلُوم', patternAr: 'مَفْعُول', roleAr: 'اسم مفعول', meaningAr: 'ما عُرف وتحقّق ثبوته' },
    { word: 'مُعَلِّم', patternAr: 'مُفَعِّل', roleAr: 'اسم فاعل من مزيد', meaningAr: 'مَن ينقل العلم ويُدرّسه' },
    { word: 'تَعْلِيم', patternAr: 'تَفْعِيل', roleAr: 'مصدر رباعي', meaningAr: 'عملية إيصال المعرفة للطلاب' },
    { word: 'اسْتَعْلَمَ', patternAr: 'اسْتَفْعَلَ', roleAr: 'فعل مزيد بثلاثة', meaningAr: 'طلب العلم والخبر عن أمر ما' },
  ],
  قرأ: [
    { word: 'قَارِئ', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'مَن يتلو النص ويفهمه' },
    { word: 'مَقْرُوء', patternAr: 'مَفْعُول', roleAr: 'اسم مفعول', meaningAr: 'النص الذي يُقرأ بوضوح' },
    { word: 'قِرَاءَة', patternAr: 'فِعَالَة', roleAr: 'مصدر', meaningAr: 'إدراك المعاني من الحروف المكتوبة' },
    { word: 'مِقْرَأَة', patternAr: 'مِفْعَلَة', roleAr: 'اسم مكان/آلة', meaningAr: 'مكان الاجتماع للتلاوة والقراءة' },
    { word: 'اسْتَقْرَأَ', patternAr: 'اسْتَفْعَلَ', roleAr: 'فعل مزيد بثلاثة', meaningAr: 'تتبّع الجزئيات للوصول إلى قاعدة عامة' },
  ],
  عمل: [
    { word: 'عَامِل', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'مَن يؤدي عملًا ومهنة' },
    { word: 'مَعْمَل', patternAr: 'مَفْعَل', roleAr: 'اسم مكان', meaningAr: 'موضع إجراء التجارب والصناعة' },
    { word: 'تَعَامُل', patternAr: 'تَفَاعُل', roleAr: 'مصدر خماسي', meaningAr: 'التبادل والتواصل بين طرفين' },
    { word: 'اسْتَعْمَلَ', patternAr: 'اسْتَفْعَلَ', roleAr: 'فعل مزيد بثلاثة', meaningAr: 'استخدم الشيء وانتفع به' },
    { word: 'مُسْتَعْمَل', patternAr: 'مُسْتَفْعَل', roleAr: 'اسم مفعول من سداسي', meaningAr: 'ما سَبَق استخدامه' },
  ],
  فهم: [
    { word: 'فَاهِم', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'مَن أدرك المعنى بوضوح' },
    { word: 'مَفْهُوم', patternAr: 'مَفْعُول', roleAr: 'اسم مفعول', meaningAr: 'الفكرة الواضحة المدرَكة' },
    { word: 'تَفَاهُم', patternAr: 'تَفَاعُل', roleAr: 'مصدر خماسي', meaningAr: 'اتفاق الطرفين على فهم مشترك' },
    { word: 'اسْتَفْهَمَ', patternAr: 'اسْتَفْعَلَ', roleAr: 'فعل مزيد بثلاثة', meaningAr: 'سأل وطلب الفهم والإيضاح' },
    { word: 'اسْتِفْهَام', patternAr: 'اسْتِفْعَال', roleAr: 'مصدر سداسي', meaningAr: 'أسلوب السؤال لطلب المعرفة' },
  ],
  نصر: [
    { word: 'نَاصِر', patternAr: 'فَاعِل', roleAr: 'اسم فاعل', meaningAr: 'المعين والمؤيّد للحق' },
    { word: 'مَنْصُور', patternAr: 'مَفْعُول', roleAr: 'اسم مفعول', meaningAr: 'مَن حاز التأييد والغلبة' },
    { word: 'انْتَصَرَ', patternAr: 'افْتَعَلَ', roleAr: 'فعل مزيد بحرفين', meaningAr: 'حقّق الفوز والظفر' },
    { word: 'انْتِصَار', patternAr: 'افْتِعَال', roleAr: 'مصدر خماسي', meaningAr: 'تحقق الغلبة والنجاح' },
    { word: 'مُنْتَصِر', patternAr: 'مُفْتَعِل', roleAr: 'اسم فاعل من خماسي', meaningAr: 'الفائز والمتغلّب على الصعاب' },
  ],
};

export const ARABIC_MORPHOLOGY_CATALOG: MorphologyExerciseItem[] = [
  {
    id: 'MORPH-01',
    vocalizedWord: 'كَاتِب',
    plainWord: 'كاتب',
    rootLetters: ['ك', 'ت', 'ب'],
    patternAr: 'فَاعِل',
    patternOptions: ['فَاعِل', 'مَفْعُول', 'مَفْعَل', 'فَعِيل'],
    derivationTypeAr: 'اسم فاعل',
    extraLetters: ['ا'],
    meaningAr: 'مَن يمارس الكتابة والتأليف.',
    exampleSentenceAr: 'أبدعَ الكاتبُ في صياغةِ القصةِ العربيةِ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['كتب'],
  },
  {
    id: 'MORPH-02',
    vocalizedWord: 'مَكْتُوب',
    plainWord: 'مكتوب',
    rootLetters: ['ك', 'ت', 'ب'],
    patternAr: 'مَفْعُول',
    patternOptions: ['فَاعِل', 'مَفْعُول', 'مَفْعَلَة', 'فِعَال'],
    derivationTypeAr: 'اسم مفعول',
    extraLetters: ['م', 'و'],
    meaningAr: 'النص أو الرسالة التي تمّت كتابتها.',
    exampleSentenceAr: 'قرأتُ النصَّ المكتوبَ بخطٍّ واضحٍ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['كتب'],
  },
  {
    id: 'MORPH-03',
    vocalizedWord: 'مَكْتَبَة',
    plainWord: 'مكتبة',
    rootLetters: ['ك', 'ت', 'ب'],
    patternAr: 'مَفْعَلَة',
    patternOptions: ['مَفْعَلَة', 'مَفْعُول', 'فَاعِلَة', 'تَفْعِيل'],
    derivationTypeAr: 'اسم مكان',
    extraLetters: ['م', 'ة'],
    meaningAr: 'المكان المخصص لحفظ الكتب والمطالعة.',
    exampleSentenceAr: 'تزخرُ مكتبةُ المدرسةِ بالمعاجمِ العربيةِ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['كتب'],
  },
  {
    id: 'MORPH-04',
    vocalizedWord: 'مَعْلُوم',
    plainWord: 'معلوم',
    rootLetters: ['ع', 'ل', 'م'],
    patternAr: 'مَفْعُول',
    patternOptions: ['مَفْعُول', 'فَاعِل', 'مُفَعِّل', 'فَعُول'],
    derivationTypeAr: 'اسم مفعول',
    extraLetters: ['م', 'و'],
    meaningAr: 'الأمر المعروف الواضح الذي لا يُجهل.',
    exampleSentenceAr: 'أصبحَ موعدُ المسابقةِ معلومًا للجميعِ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['علم'],
  },
  {
    id: 'MORPH-05',
    vocalizedWord: 'مَعْمَل',
    plainWord: 'معمل',
    rootLetters: ['ع', 'م', 'ل'],
    patternAr: 'مَفْعَل',
    patternOptions: ['مَفْعَل', 'فَاعِل', 'مَفْعُول', 'افْتَعَلَ'],
    derivationTypeAr: 'اسم مكان',
    extraLetters: ['م'],
    meaningAr: 'موضع إجراء التجارب العلمية أو الصناعة.',
    exampleSentenceAr: 'أجرى الطلابُ التجربةَ داخلَ معملِ العلومِ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['عمل'],
  },
  {
    id: 'MORPH-06',
    vocalizedWord: 'مَفْهُوم',
    plainWord: 'مفهوم',
    rootLetters: ['ف', 'ه', 'م'],
    patternAr: 'مَفْعُول',
    patternOptions: ['مَفْعُول', 'فَعِيل', 'تَفَاعُل', 'فَاعِل'],
    derivationTypeAr: 'اسم مفعول',
    extraLetters: ['م', 'و'],
    meaningAr: 'المعنى أو التصوّر العقلي الواضح.',
    exampleSentenceAr: 'شرحَ المعلمُ مفهومَ الترابطِ النصيِّ بأمثلةٍ.',
    difficultyLevel: 1,
    targetSkillCode: 'MO-01',
    rootFamily: ROOT_FAMILIES['فهم'],
  },
  {
    id: 'MORPH-07',
    vocalizedWord: 'تَعْلِيم',
    plainWord: 'تعليم',
    rootLetters: ['ع', 'ل', 'م'],
    patternAr: 'تَفْعِيل',
    patternOptions: ['تَفْعِيل', 'مَفْعُول', 'تَفَاعُل', 'اسْتِفْعَال'],
    derivationTypeAr: 'مصدر رباعي',
    extraLetters: ['ت', 'ي'],
    meaningAr: 'نقل المعارف والمهارات للطلاب بأسلوب منهجي.',
    exampleSentenceAr: 'يُسهمُ التعليمُ المبتكرُ في بناءِ الأجيالِ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['علم'],
  },
  {
    id: 'MORPH-08',
    vocalizedWord: 'تَعَامُل',
    plainWord: 'تعامل',
    rootLetters: ['ع', 'م', 'ل'],
    patternAr: 'تَفَاعُل',
    patternOptions: ['تَفَاعُل', 'تَفْعِيل', 'مَفْعَل', 'افْتِعَال'],
    derivationTypeAr: 'مصدر خماسي',
    extraLetters: ['ت', 'ا'],
    meaningAr: 'الأخذ والعطاء والتواصل المتبادل بين الناس.',
    exampleSentenceAr: 'يقومُ التعاملُ الراقي على الاحترامِ والإنصاتِ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['عمل'],
  },
  {
    id: 'MORPH-09',
    vocalizedWord: 'انْتَصَرَ',
    plainWord: 'انتصر',
    rootLetters: ['ن', 'ص', 'ر'],
    patternAr: 'افْتَعَلَ',
    patternOptions: ['افْتَعَلَ', 'انْفَعَلَ', 'اسْتَفْعَلَ', 'تَفَاعَلَ'],
    derivationTypeAr: 'فعل مزيد بحرفين',
    extraLetters: ['ا', 'ت'],
    meaningAr: 'حقق الفوز والظفر على التحديات.',
    exampleSentenceAr: 'انتصرَ الحقُّ بفضلِ ثباتِ أهلهِ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['نصر'],
  },
  {
    id: 'MORPH-10',
    vocalizedWord: 'تَفَاهُم',
    plainWord: 'تفاهم',
    rootLetters: ['ف', 'ه', 'م'],
    patternAr: 'تَفَاعُل',
    patternOptions: ['تَفَاعُل', 'اسْتِفْعَال', 'مَفْعُول', 'تَفْعِيل'],
    derivationTypeAr: 'مصدر خماسي',
    extraLetters: ['ت', 'ا'],
    meaningAr: 'الوصول إلى فهم متبادل واتفاق في الحوار.',
    exampleSentenceAr: 'يسودُ التفاهمُ حين نصغي لبعضنا بعنايةٍ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['فهم'],
  },
  {
    id: 'MORPH-11',
    vocalizedWord: 'قِرَاءَة',
    plainWord: 'قراءة',
    rootLetters: ['ق', 'ر', 'أ'],
    patternAr: 'فِعَالَة',
    patternOptions: ['فِعَالَة', 'فَاعِلَة', 'مَفْعَلَة', 'فَعُول'],
    derivationTypeAr: 'مصدر ثلاثي',
    extraLetters: ['ا', 'ة'],
    meaningAr: 'مطالعة النصوص المكتوبة وفهم مقاصدها.',
    exampleSentenceAr: 'القراءةُ الواعيةُ تغذّي العقلَ والوجدانَ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['قرأ'],
  },
  {
    id: 'MORPH-12',
    vocalizedWord: 'انْتِصَار',
    plainWord: 'انتصار',
    rootLetters: ['ن', 'ص', 'ر'],
    patternAr: 'افْتِعَال',
    patternOptions: ['افْتِعَال', 'انْفِعَال', 'اسْتِفْعَال', 'تَفْعِيل'],
    derivationTypeAr: 'مصدر خماسي',
    extraLetters: ['ا', 'ت'],
    meaningAr: 'الفوز والنجاح بعد جهدٍ ومثابرة.',
    exampleSentenceAr: 'احتفلَ الفريقُ بتحقيقِ انتصارٍ مستحقٍّ.',
    difficultyLevel: 2,
    targetSkillCode: 'MO-02',
    rootFamily: ROOT_FAMILIES['نصر'],
  },
  {
    id: 'MORPH-13',
    vocalizedWord: 'اسْتَعْمَلَ',
    plainWord: 'استعمل',
    rootLetters: ['ع', 'م', 'ل'],
    patternAr: 'اسْتَفْعَلَ',
    patternOptions: ['اسْتَفْعَلَ', 'افْتَعَلَ', 'انْفَعَلَ', 'تَفَعَّلَ'],
    derivationTypeAr: 'فعل مزيد بثلاثة أحرف',
    extraLetters: ['ا', 'س', 'ت'],
    meaningAr: 'استخدم الشيء ووظّفه في غرض مفيد.',
    exampleSentenceAr: 'استعملَ الباحثُ المعاجمَ القديمةَ في دراستهِ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['عمل'],
  },
  {
    id: 'MORPH-14',
    vocalizedWord: 'اسْتِفْهَام',
    plainWord: 'استفهام',
    rootLetters: ['ف', 'ه', 'م'],
    patternAr: 'اسْتِفْعَال',
    patternOptions: ['اسْتِفْعَال', 'افْتِعَال', 'تَفْعِيل', 'مُسْتَفْعَل'],
    derivationTypeAr: 'مصدر سداسي',
    extraLetters: ['ا', 'س', 'ت'],
    meaningAr: 'طلب الفهم والعلم عن شيء مجهول عبر السؤال.',
    exampleSentenceAr: 'نضعُ علامةَ الاستفهامِ في نهايةِ الجملةِ السؤاليةِ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['فهم'],
  },
  {
    id: 'MORPH-15',
    vocalizedWord: 'اسْتَكْتَبَ',
    plainWord: 'استكتب',
    rootLetters: ['ك', 'ت', 'ب'],
    patternAr: 'اسْتَفْعَلَ',
    patternOptions: ['اسْتَفْعَلَ', 'افْتَعَلَ', 'مُسْتَفْعِل', 'تَفَاعَلَ'],
    derivationTypeAr: 'فعل مزيد بثلاثة أحرف (للطلب)',
    extraLetters: ['ا', 'س', 'ت'],
    meaningAr: 'طلب من كاتب أن يكتب له نصًا أو رسالة.',
    exampleSentenceAr: 'استكتبَ القاضي كاتبَ الديوانِ لتوثيقِ العقدِ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['كتب'],
  },
  {
    id: 'MORPH-16',
    vocalizedWord: 'مُنْتَصِر',
    plainWord: 'منتصر',
    rootLetters: ['ن', 'ص', 'ر'],
    patternAr: 'مُفْتَعِل',
    patternOptions: ['مُفْتَعِل', 'مُسْتَفْعِل', 'مُنْفَعِل', 'مُفَاعِل'],
    derivationTypeAr: 'اسم فاعل من فعل خماسي',
    extraLetters: ['م', 'ت'],
    meaningAr: 'الفائز المتغلب على التحدي.',
    exampleSentenceAr: 'عادَ المتسابقُ منتصرًا بعد تدريباتٍ مكثفةٍ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['نصر'],
  },
  {
    id: 'MORPH-17',
    vocalizedWord: 'اسْتَقْرَأَ',
    plainWord: 'استقرأ',
    rootLetters: ['ق', 'ر', 'أ'],
    patternAr: 'اسْتَفْعَلَ',
    patternOptions: ['اسْتَفْعَلَ', 'افْتَعَلَ', 'تَفَعَّلَ', 'أَفْعَلَ'],
    derivationTypeAr: 'فعل مزيد بثلاثة أحرف',
    extraLetters: ['ا', 'س', 'ت'],
    meaningAr: 'تتبّع الأمثلة الجزئية لاستخلاص قاعدة عامة.',
    exampleSentenceAr: 'استقرأَ النحاةُ شواهدَ العربِ لصياغةِ القواعدِ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['قرأ'],
  },
  {
    id: 'MORPH-18',
    vocalizedWord: 'مُسْتَعْمَل',
    plainWord: 'مستعمل',
    rootLetters: ['ع', 'م', 'ل'],
    patternAr: 'مُسْتَفْعَل',
    patternOptions: ['مُسْتَفْعَل', 'مُفْتَعَل', 'مَفْعُول', 'مُفَاعَل'],
    derivationTypeAr: 'اسم مفعول من فعل سداسي',
    extraLetters: ['م', 'س', 'ت'],
    meaningAr: 'الشيء الذي سَبَق استعماله وتوظيفه.',
    exampleSentenceAr: 'أعدنا تدويرَ الورقِ المستعملِ حفاظًا على البيئةِ.',
    difficultyLevel: 3,
    targetSkillCode: 'MO-03',
    rootFamily: ROOT_FAMILIES['عمل'],
  },
];

/**
 * Aligns each letter of the plain Arabic word with its triliteral root slots (ف، ع، ل)
 * vs augmentation letters (زائد) so learners see the exact morphological anatomy.
 */
export function buildMorphologicalLetterBreakdown(
  plainWord: string,
  rootLetters: [string, string, string]
): MorphologyEvaluationResult['morphologicalBreakdown'] {
  const letters = Array.from(normalizeArabicMorphText(plainWord));
  const normRoot = rootLetters.map((r) => normalizeArabicMorphText(r));
  const slots: Array<'ف' | 'ع' | 'ل'> = ['ف', 'ع', 'ل'];

  let rootPtr = 0;
  return letters.map((ch) => {
    if (rootPtr < 3 && ch === normRoot[rootPtr]) {
      const slot = slots[rootPtr];
      rootPtr += 1;
      return {
        letter: ch,
        isRootLetter: true,
        scaleSlotAr: slot,
      };
    }
    return {
      letter: ch,
      isRootLetter: false,
      scaleSlotAr: 'زائد',
    };
  });
}

/**
 * Deterministic Arabic Morphology Evaluator grading:
 * 1) Root extraction (40 pts)
 * 2) Morphological pattern / الميزان الصرفي (40 pts)
 * 3) Extra augmentation letters / حروف الزيادة (20 pts)
 */
export function evaluateMorphologyAttempt(input: {
  exercise: MorphologyExerciseItem;
  submittedRoot: string;
  submittedPattern: string;
  submittedExtraLetters: string[];
}): MorphologyEvaluationResult {
  const expectedRootNorm = normalizeRootInput(input.exercise.rootLetters);
  const submittedRootNorm = normalizeRootInput(input.submittedRoot);
  const isRootCorrect = submittedRootNorm === expectedRootNorm;

  const expectedPatternNorm = normalizeArabicMorphText(input.exercise.patternAr);
  const submittedPatternNorm = normalizeArabicMorphText(input.submittedPattern);
  const isPatternCorrect = submittedPatternNorm === expectedPatternNorm;

  const expectedExtraSet = new Set(
    input.exercise.extraLetters.map((l) => normalizeArabicMorphText(l)).filter(Boolean)
  );
  const submittedExtraSet = new Set(
    input.submittedExtraLetters.map((l) => normalizeArabicMorphText(l)).filter(Boolean)
  );

  const isExtraLettersCorrect =
    expectedExtraSet.size === submittedExtraSet.size &&
    [...expectedExtraSet].every((l) => submittedExtraSet.has(l));

  const scorePercent =
    (isRootCorrect ? 40 : 0) + (isPatternCorrect ? 40 : 0) + (isExtraLettersCorrect ? 20 : 0);

  const expectedRootDisplay = input.exercise.rootLetters.join(' - ');

  const feedbackItemsAr: MorphologyEvaluationResult['feedbackItemsAr'] = [
    {
      dimensionAr: 'الجذر الثلاثي',
      isCorrect: isRootCorrect,
      messageAr: isRootCorrect
        ? `أحسنت! الجذر الصحيح للكلمة هو (${expectedRootDisplay}).`
        : `الجذر الصحيح للكلمة هو (${expectedRootDisplay}) بعد تجريدها من حروف الزيادة.`,
    },
    {
      dimensionAr: 'الميزان الصرفي',
      isCorrect: isPatternCorrect,
      messageAr: isPatternCorrect
        ? `ممتاز! وزن «${input.exercise.vocalizedWord}» هو (${input.exercise.patternAr}) — ${input.exercise.derivationTypeAr}.`
        : `الوزن الصحيح هو (${input.exercise.patternAr})، حيث تقابل أحرف الجذر (ف - ع - ل) وتنزل حروف الزيادة كما هي.`,
    },
    {
      dimensionAr: 'حروف الزيادة (سألتمونيها)',
      isCorrect: isExtraLettersCorrect,
      messageAr: isExtraLettersCorrect
        ? `تمييز دقيق لحروف الزيادة: ${
            input.exercise.extraLetters.length > 0
              ? input.exercise.extraLetters.join('، ')
              : 'كلمة مجردة بدون زيادة'
          }.`
        : `حروف الزيادة في «${input.exercise.vocalizedWord}» هي: ${
            input.exercise.extraLetters.length > 0
              ? input.exercise.extraLetters.join('، ')
              : 'لا توجد حروف زيادة'
          }.`,
    },
  ];

  return {
    scorePercent,
    isRootCorrect,
    isPatternCorrect,
    isExtraLettersCorrect,
    expectedRootDisplay,
    expectedPattern: input.exercise.patternAr,
    expectedExtraLetters: input.exercise.extraLetters,
    feedbackItemsAr,
    morphologicalBreakdown: buildMorphologicalLetterBreakdown(
      input.exercise.plainWord,
      input.exercise.rootLetters
    ),
  };
}
