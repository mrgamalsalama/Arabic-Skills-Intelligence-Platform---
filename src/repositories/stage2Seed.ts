import { count } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import { readingPassages, writingPrompts } from '../db/schema.ts';
import { stripAllTashkeel } from '../shared/arabicReading.ts';

export interface WritingPromptSeedItem {
  promptCode: string;
  title: string;
  genre: 'informative' | 'persuasive' | 'descriptive' | 'narrative' | 'functional';
  genreLabelAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  instructions: string;
  scaffoldJson: Array<{ slotTitleAr: string; hintAr: string; starterAr: string }>;
  minWords: number;
  maxWords: number;
  sortOrder: number;
}

export interface ReadingPassageSeedItem {
  passageCode: string;
  title: string;
  categoryAr: string;
  gradeBand: string;
  difficultyLevel: number;
  targetSkillCode: string;
  sentencesJson: Array<{ id: string; vocalizedText: string }>;
  glossaryJson: Array<{ term: string; meaningAr: string; rootAr?: string; exampleAr?: string }>;
  questionsJson: Array<{
    id: string;
    kind: 'literal' | 'inferential' | 'evidence_highlight';
    prompt: string;
    options?: Array<{ key: string; text: string }>;
    correctKey?: string;
    expectedSentenceIds?: string[];
    explanation: string;
  }>;
  sortOrder: number;
}

export const DEFAULT_WRITING_PROMPTS_SEED: WritingPromptSeedItem[] = [
  {
    promptCode: 'WR-LAB-01',
    title: 'فقرة منظّمة: أثر القراءة اليومية في توسيع المعرفة',
    genre: 'informative',
    genreLabelAr: 'نص معلوماتي',
    gradeBand: '4-6',
    difficultyLevel: 1,
    targetSkillCode: 'WR-01',
    instructions:
      'اكتب فقرة متماسكة تبيّن فيها كيف تسهم القراءة اليومية لمدة خمس عشرة دقيقة في تنمية اللغة وتوسيع المدارك، مع الاستعانة بمثال واقعي وأداة ربط واحدة على الأقل.',
    scaffoldJson: [
      {
        slotTitleAr: '١. الجملة المفتاحية',
        hintAr: 'قدّم الفكرة الرئيسة للفقرة بوضوح وإيجاز.',
        starterAr: 'تُعدّ القراءة اليومية من أعظم العادات التي تبني عقل الإنسان؛ لأنها...',
      },
      {
        slotTitleAr: '٢. الأفكار الداعمة والمثال',
        hintAr: 'اشرح فائدتين ملموستين مستعملًا أداة ربط (بالإضافة إلى / لذلك).',
        starterAr: 'بالإضافة إلى ذلك، تساعد المطالعة المستمرة على إثراء المفردات، فعلى سبيل المثال...',
      },
      {
        slotTitleAr: '٣. الجملة الختامية',
        hintAr: 'اختم بخلاصة تشجع على المواظبة على القراءة.',
        starterAr: 'وفي الختام، فإن تخصيص دقائق معدودة للكتاب كل يوم يصنع فرقًا عظيمًا في...',
      },
    ],
    minWords: 45,
    maxWords: 140,
    sortOrder: 10,
  },
  {
    promptCode: 'WR-LAB-02',
    title: 'كتابة وصفية: مكتبة مدرستي في صباحٍ هادئ',
    genre: 'descriptive',
    genreLabelAr: 'نص وصفي',
    gradeBand: '4-6',
    difficultyLevel: 1,
    targetSkillCode: 'WR-02',
    instructions:
      'صف مشهد مكتبة مدرستك أو ركن القراءة في بيتك وصفًا حيًا يوظف الحواس (البصر والسمع)، مع استخدام النعوت المناسبة وعلامات الترقيم بدقة.',
    scaffoldJson: [
      {
        slotTitleAr: '١. المشهد العام للمكان',
        hintAr: 'حدّد المكان والانطباع الأول عند دخوله.',
        starterAr: 'ما إن تخطو قدماي داخل المكتبة حتى يغمرني هدوء لطيف يبعث على التأمل...',
      },
      {
        slotTitleAr: '٢. التفاصيل الحسية الدقيقة',
        hintAr: 'صف الأرفف وألوان الكتب والضوء وأصوات تقليب الصفحات.',
        starterAr: 'تصطفّ الكتب المتنوعة على الأرفف الخشبية بانتظام، بينما تتسلل أشعة الشمس...',
      },
      {
        slotTitleAr: '٣. الشعور والختام',
        hintAr: 'عبّر عن أثَر المكان في نفسك.',
        starterAr: 'ولذلك أجد في هذا المكان ملاذًا محبّبًا يجمع بين المتعة والمعرفة.',
      },
    ],
    minWords: 50,
    maxWords: 150,
    sortOrder: 20,
  },
  {
    promptCode: 'WR-LAB-03',
    title: 'فقرة إقناعية: لماذا نحتاج إلى تنظيم وقت استخدام الشاشات؟',
    genre: 'persuasive',
    genreLabelAr: 'نص إقناعي',
    gradeBand: '7-9',
    difficultyLevel: 2,
    targetSkillCode: 'WR-03',
    instructions:
      'اكتب فقرة إقناعية تدافع فيها عن أهمية وضع جدول متوازن لاستخدام الأجهزة الذكية، مع تقديم حجتين منطقيتين، ومناقشة رأي مقابل بأداة استدراك (غير أن / على الرغم من).',
    scaffoldJson: [
      {
        slotTitleAr: '١. عرض الموقف (الأطروحة)',
        hintAr: 'أعلن رأيك بوضوح دون تردد.',
        starterAr: 'أرى أن تنظيم وقت استخدام الشاشات الرقمية أصبح ضرورة تربوية وصحية لا غنى عنها...',
      },
      {
        slotTitleAr: '٢. الحجج والأدلة الداعمة',
        hintAr: 'قدّم سببين مقنعين (النوم، التركيز، أو العلاقات الأسرية).',
        starterAr: 'فأولًا، يؤدي الإفراط في متابعة الشاشات إلى إجهاد العين وتشتت الانتباه؛ وثانيًا...',
      },
      {
        slotTitleAr: '٣. الاستدراك والختام الإقناعي',
        hintAr: 'اعترف بفائدة التقنية ثم أكّد أهمية التوازن.',
        starterAr: 'وعلى الرغم من الفوائد التعليمية الكبيرة للتقنية، غير أن الاعتدال في استخدامها يظل...',
      },
    ],
    minWords: 65,
    maxWords: 180,
    sortOrder: 30,
  },
  {
    promptCode: 'WR-LAB-04',
    title: 'نص سردي قصير: موقفٌ تعلّمتُ منه قيمة الأمانة',
    genre: 'narrative',
    genreLabelAr: 'نص سردي',
    gradeBand: '4-9',
    difficultyLevel: 2,
    targetSkillCode: 'WR-02',
    instructions:
      'اسرد موقفًا واقعيًا أو متخيّلًا يبرز قيمة الأمانة، مراعيًا تسلسل الأحداث (البداية، العقبة أو الموقف، الحل والعبرة) مع سلامة الأفعال الماضية وأدوات الربط الزمنية.',
    scaffoldJson: [
      {
        slotTitleAr: '١. البداية والزمان والمكان',
        hintAr: 'مهّد للقصة بذكر الزمان والمكان والشخصيات.',
        starterAr: 'في ظهيرة يومٍ مشمس أثناء عودتي من المدرسة، لفت انتباهي...',
      },
      {
        slotTitleAr: '٢. تصاعد الحدث والموقف',
        hintAr: 'اذكر التحدي الذي واجهك والقرار الذي اتخذته.',
        starterAr: 'ترددتُ للحظة، ثم تذكرتُ أن الأمانة خُلقٌ كريم لا يتجزأ، فبادرتُ إلى...',
      },
      {
        slotTitleAr: '٣. الحل والعبرة',
        hintAr: 'اختم بنتيجة الموقف والدرس المستفاد.',
        starterAr: 'وهكذا أدركتُ أن الصدق والأمانة يورثان الطمأنينة واحترام الناس.',
      },
    ],
    minWords: 60,
    maxWords: 180,
    sortOrder: 40,
  },
  {
    promptCode: 'WR-LAB-05',
    title: 'كتابة وظيفية: رسالة اقتراح إلى إدارة المدرسة لإطلاق نادٍ للغة العربية',
    genre: 'functional',
    genreLabelAr: 'كتابة وظيفية',
    gradeBand: '7-12',
    difficultyLevel: 3,
    targetSkillCode: 'WR-04',
    instructions:
      'اكتب رسالة رسمية مهذّبة وموجزة إلى مدير المدرسة تقترح فيها إنشاء نادٍ أسبوعي للفصاحة والإلقاء، موضّحًا أهداف النادي وأنشطته المقترحة، مع الالتزام بعناصر الرسالة الرسمية.',
    scaffoldJson: [
      {
        slotTitleAr: '١. التحية والغرض من الرسالة',
        hintAr: 'ابدأ بتحية رسمية وقدّم مقترحك مباشرة.',
        starterAr: 'سعادة مدير المدرسة المحترم، السلام عليكم ورحمة الله وبركاته. أرفع لسعادتكم مقترحًا...',
      },
      {
        slotTitleAr: '٢. الأهداف والأنشطة المقترحة',
        hintAr: 'اذكر نشاطين عمليين مثل المناظرة الطلابية وورشة الخط العربي.',
        starterAr: 'يهدف هذا النادي إلى تعزيز الثقة بالتحدث بالفصحى، وذلك من خلال...',
      },
      {
        slotTitleAr: '٣. الخاتمة الرسمية',
        hintAr: 'اشكر الإدارة واختم بعبارة احترام مناسبة.',
        starterAr: 'شاكرًا لكم كريم اهتمامكم ودعمكم الدائم للأنشطة الثقافية، وتقبلوا فائق التقدير.',
      },
    ],
    minWords: 65,
    maxWords: 200,
    sortOrder: 50,
  },
  {
    promptCode: 'WR-LAB-06',
    title: 'مقال تحليلي مصغّر: اللغة العربية وهوية المستقبل الرقمي',
    genre: 'persuasive',
    genreLabelAr: 'مقال تحليلي',
    gradeBand: '10-12',
    difficultyLevel: 3,
    targetSkillCode: 'WR-04',
    instructions:
      'اكتب مقالًا مكثّفًا من فقرتين تناقش فيه دور الشباب في إثراء المحتوى العربي الرقمي عالي الجودة، موظفًا أسلوب المقارنة والتعليل ومفردات فصيحة دقيقة.',
    scaffoldJson: [
      {
        slotTitleAr: '١. الفقرة الأولى: الواقع والتحدي',
        hintAr: 'بيّن مكانة اللغة العربية والتفاوت بين عدد الناطقين بها وحجم محتواها الرقمي.',
        starterAr: 'تمتلك اللغة العربية إرثًا علميًا وأدبيًا عريقًا، غير أن حضورها في الفضاء الرقمي...',
      },
      {
        slotTitleAr: '٢. الفقرة الثانية: الحلول ودور الجيل الجديد',
        hintAr: 'اقترح مبادرات عملية للطلاب وصنّاع المعرفة مع خاتمة قوية.',
        starterAr: 'ومن ثمّ، تقع على عاتق الشباب مسؤولية تحويل هذه الفجوة إلى فرصة عبر...',
      },
    ],
    minWords: 85,
    maxWords: 240,
    sortOrder: 60,
  },
];

export const DEFAULT_READING_PASSAGES_SEED: ReadingPassageSeedItem[] = [
  {
    passageCode: 'RD-LAB-01',
    title: 'بَيْتُ الحِكْمَةِ فِي بَغْدَادَ',
    categoryAr: 'نص تاريخي معرفي',
    gradeBand: '4-6',
    difficultyLevel: 1,
    targetSkillCode: 'RD-01',
    sentencesJson: [
      {
        id: 'S1',
        vocalizedText: 'أُسِّسَ بَيْتُ الحِكْمَةِ فِي بَغْدَادَ لِيَكُونَ مَنَارَةً عِلْمِيَّةً تَجْمَعُ العُلَمَاءَ وَالمُتَرْجِمِينَ مِنْ مُخْتَلِفِ البُلْدَانِ.',
      },
      {
        id: 'S2',
        vocalizedText: 'كَانَتْ مَكْتَبَتُهُ الكُبْرَى تَزْخَرُ بِآلَافِ المَخْطُوطَاتِ فِي الطِّبِّ وَالفَلَكِ وَالرِّيَاضِيَّاتِ وَالأَدَبِ.',
      },
      {
        id: 'S3',
        vocalizedText: 'لَمْ يَقْتَصِرْ دَوْرُ البَاحِثِينَ فِيهِ عَلَى نَقْلِ العُلُومِ القَدِيمَةِ فَحَسْبُ، بَلِ ابْتَكَرُوا مَنَاهِجَ تَجْرِيبِيَّةً جَدِيدَةً.',
      },
      {
        id: 'S4',
        vocalizedText: 'وَفِي أَرْوِقَتِهِ تَأَلَّقَ الخُوَارِزْمِيُّ الَّذِي وَضَعَ أُسُسَ عِلْمِ الجَبْرِ وَأَسْهَمَ فِي تَطْوِيرِ الحِسَابِ.',
      },
      {
        id: 'S5',
        vocalizedText: 'وَبِفَضْلِ هَذَا التَّعَاوُنِ المَعْرِفِيِّ أَصْبَحَتِ اللُّغَةُ العَرَبِيَّةُ لُغَةَ العِلْمِ الأُولَى لِقُرُونٍ طَوِيلَةٍ.',
      },
    ],
    glossaryJson: [
      {
        term: 'مَنَارَة',
        meaningAr: 'موضع الهداية والإشعاع العلمي والفكري.',
        rootAr: 'ن و ر',
        exampleAr: 'كانت الجامعة منارةً للباحثين.',
      },
      {
        term: 'تَزْخَرُ',
        meaningAr: 'تمتلئ وتفيض بالكثير من الكنوز أو الكتب.',
        rootAr: 'ز خ ر',
        exampleAr: 'تزخر المكتبة بالمراجع النادرة.',
      },
      {
        term: 'المَخْطُوطَات',
        meaningAr: 'الكتب والوثائق المكتوبة بخط اليد قبل ظهور الطباعة.',
        rootAr: 'خ ط ط',
      },
      {
        term: 'أَرْوِقَتِهِ',
        meaningAr: 'ممراته وقاعاته الواسعة (مفردها: رِواق).',
        rootAr: 'ر و ق',
      },
      {
        term: 'ابْتَكَرُوا',
        meaningAr: 'اخترعوا وأنشؤوا أشياء جديدة لم يُسبقوا إليها.',
        rootAr: 'ب ك ر',
      },
    ],
    questionsJson: [
      {
        id: 'q1',
        kind: 'literal',
        prompt: 'مَن العالِم الذي ورد ذكره في النص بوصفه واضع أسس علم الجبر؟',
        options: [
          { key: 'A', text: 'ابن بطوطة' },
          { key: 'B', text: 'الخوارزمي' },
          { key: 'C', text: 'المتنبي' },
          { key: 'D', text: 'ابن خلدون' },
        ],
        correctKey: 'B',
        explanation: 'ورد في الجملة الرابعة صراحة أن الخوارزمي وضع أسس علم الجبر وأسهم في تطوير الحساب.',
      },
      {
        id: 'q2',
        kind: 'evidence_highlight',
        prompt: 'ظلّل الجملة داخل النص التي تُثبت أن باحثي بيت الحكمة لم يكتفوا بالترجمة وحدها بل قدّموا إبداعًا علميًا جديدًا.',
        expectedSentenceIds: ['S3'],
        explanation: 'الجملة الثالثة (S3) توضّح أن دورهم لم يقتصر على نقل العلوم بل ابتكروا مناهج تجريبية جديدة.',
      },
      {
        id: 'q3',
        kind: 'inferential',
        prompt: 'ماذا نستنتج من وصف بيت الحكمة بأنه يجمع العلماء من مختلف البلدان؟',
        options: [
          { key: 'A', text: 'أن الانفتاح والتعاون العلمي يسهمان في ازدهار الحضارة.' },
          { key: 'B', text: 'أن الكتب كانت تُقرأ بلغة واحدة فقط دون ترجمة.' },
          { key: 'C', text: 'أن الدراسة كانت مقتصرة على علم الأدب وحده.' },
          { key: 'D', text: 'أن المكتبة لم تكن مفتوحة للباحثين.' },
        ],
        correctKey: 'A',
        explanation: 'جمع العلماء والمترجمين من ثقافات متعددة يعكس قيمة الانفتاح والتكامل المعرفي في نهضة العلوم.',
      },
    ],
    sortOrder: 10,
  },
  {
    passageCode: 'RD-LAB-02',
    title: 'ذَكَاءُ النَّحْلِ فِي هَنْدَسَةِ الخَلِيَّةِ',
    categoryAr: 'نص علمي مبسّط',
    gradeBand: '4-6',
    difficultyLevel: 1,
    targetSkillCode: 'RD-02',
    sentencesJson: [
      {
        id: 'S1',
        vocalizedText: 'يَبْنِي النَّحْلُ بُيُوتَهُ الشَّمْعِيَّةَ عَلَى هَيْئَةِ أَشْكَالٍ سُدَاسِيَّةٍ مُتَلَاصِقَةٍ بِدِقَّةٍ تُدْهِشُ المُهَنْدِسِينَ.',
      },
      {
        id: 'S2',
        vocalizedText: 'وَقَدْ أَثْبَتَ عُلَمَاءُ الرِّيَاضِيَّاتِ أَنَّ الشَّكْلَ السُّدَاسِيَّ يَسْتَوْعِبُ أَكْبَرَ كَمِّيَّةٍ مِنَ العَسَلِ بِأَقَلِّ قَدْرٍ مُمْكِنٍ مِنَ الشَّمْعِ.',
      },
      {
        id: 'S3',
        vocalizedText: 'كَمَا أَنَّ هَذَا التَّصْمِيمَ المُتَرَاصَّ يَمْنَعُ وُجُودَ فَرَاغَاتٍ مُهْدَرَةٍ بَيْنَ الحُجُرَاتِ الصَّغِيرَةِ.',
      },
      {
        id: 'S4',
        vocalizedText: 'وَعِنْدَمَا تَعْثُرُ نَحْلَةٌ كَشَّافَةٌ عَلَى حَقْلِ أَزْهَارٍ، تَعُودُ إِلَى الخَلِيَّةِ وَتُؤَدِّي حَرَكَةً دَائِرِيَّةً مُنَظَّمَةً تُرْشِدُ بِهَا زَمِيلَاتِهَا.',
      },
      {
        id: 'S5',
        vocalizedText: 'إِنَّ التَّأَمُّلَ فِي عَالَمِ النَّحْلِ يُعَلِّمُنَا قِيمَةَ الإِتْقَانِ وَالتَّنْظِيمِ وَالعَمَلِ الجَمَاعِيِّ.',
      },
    ],
    glossaryJson: [
      {
        term: 'مُتَلَاصِقَة',
        meaningAr: 'متصلة بعضها ببعض دون فواصل فارغة.',
        rootAr: 'ل ص ق',
      },
      {
        term: 'يَسْتَوْعِبُ',
        meaningAr: 'يتّسع للشيء ويحتويه بالكامل.',
        rootAr: 'و ع ب',
      },
      {
        term: 'مُهْدَرَة',
        meaningAr: 'ضائعة لا يُنتفع بها.',
        rootAr: 'ه د ر',
      },
      {
        term: 'كَشَّافَة',
        meaningAr: 'التي تبحث وتستطلع أماكن الرحيق قبل غيرها.',
        rootAr: 'ك ش ف',
      },
    ],
    questionsJson: [
      {
        id: 'q1',
        kind: 'evidence_highlight',
        prompt: 'ظلّل الجملة التي تُقدّم الدليل الرياضي على كفاءة الشكل السداسي في توفير الشمع.',
        expectedSentenceIds: ['S2'],
        explanation: 'الجملة الثانية (S2) تشرح إثبات علماء الرياضيات أن الشكل السداسي يخزّن أكبر كمية عسل بأقل قدر من الشمع.',
      },
      {
        id: 'q2',
        kind: 'literal',
        prompt: 'كيف تُخبر النحلة الكشّافة زميلاتها بموقع حقل الأزهار؟',
        options: [
          { key: 'A', text: 'عبر إصدار صوت مرتفع جدًا.' },
          { key: 'B', text: 'بتأدية حركة دائرية منظّمة داخل الخلية.' },
          { key: 'C', text: 'بترك قطرات من الشمع في الطريق.' },
          { key: 'D', text: 'بالانتظار حتى المساء.' },
        ],
        correctKey: 'B',
        explanation: 'ذكرت الجملة الرابعة أنها تؤدي حركة دائرية منظمة ترشد بها زميلاتها.',
      },
      {
        id: 'q3',
        kind: 'inferential',
        prompt: 'لماذا يهتم المهندسون بدراسة تصميم خلية النحل؟',
        options: [
          { key: 'A', text: 'للاستلهام منه في بناء هياكل قوية وموفّرة للمواد والمساحة.' },
          { key: 'B', text: 'لأن الشمع أقوى من الحديد في بناء الأبراج.' },
          { key: 'C', text: 'لأن الشكل السداسي يترك فراغات واسعة بين الجدران.' },
          { key: 'D', text: 'لإبعاد الحشرات عن الحدائق.' },
        ],
        correctKey: 'A',
        explanation: 'كفاءة استغلال المساحة وتقليل المواد مع المتانة تجعل البنية السداسية نموذجًا هندسيًا يُحتذى به.',
      },
    ],
    sortOrder: 20,
  },
  {
    passageCode: 'RD-LAB-03',
    title: 'فَنُّ الإِصْغَاءِ قَبْلَ الكَلَامِ',
    categoryAr: 'نص فكري وتربوي',
    gradeBand: '7-9',
    difficultyLevel: 2,
    targetSkillCode: 'RD-03',
    sentencesJson: [
      {
        id: 'S1',
        vocalizedText: 'يَظُنُّ كَثِيرٌ مِنَ النَّاسِ أَنَّ البَلَاغَةَ تَكْمُنُ فِي كَثْرَةِ الحَدِيثِ وَسُرْعَةِ الرَّدِّ، غَيْرَ أَنَّ الحُكَمَاءَ يُؤَكِّدُونَ أَنَّ حُسْنَ الإِصْغَاءِ نِصْفُ الفَصَاحَةِ.',
      },
      {
        id: 'S2',
        vocalizedText: 'فَالمُسْتَمِعُ اليَقِظُ لَا يَكْتَفِي بِسَمَاعِ الأَلْفَاظِ السَّطْحِيَّةِ، بَلْ يَتَأَمَّلُ مَقَاصِدَ المُتَحَدِّثِ وَنَبْرَتَهُ وَمَا بَيْنَ السُّطُورِ.',
      },
      {
        id: 'S3',
        vocalizedText: 'وَحِينَ نُقَاطِعُ الآخَرِينَ قَبْلَ إِتْمَامِ أَفْكَارِهِمْ، نَفْقِدُ فُرْصَةَ الفَهْمِ الدَّقِيقِ وَنَزْرَعُ سُوءَ التَّفَاهُمِ فِي الحِوَارِ.',
      },
      {
        id: 'S4',
        vocalizedText: 'أَمَّا الإِنْصَاتُ المُتَأَنِّي فَيَمْنَحُ المُحَاوِرَ شُعُورًا بِالتَّقْدِيرِ، وَيُمَكِّنُنَا مِنْ صِيَاغَةِ إِجَابَةٍ رَزِينَةٍ تَمَسُّ جَوْهَرَ المَوْضُوعِ.',
      },
      {
        id: 'S5',
        vocalizedText: 'لِذَلِكَ تُعَدُّ مَهَارَةُ الإِصْغَاءِ العَمِيقِ جِسْرًا مَتِينًا لِبِنَاءِ عَلَاقَاتٍ إِنْسَانِيَّةٍ نَاجِحَةٍ وَحِوَارٍ مُثْمِرٍ.',
      },
    ],
    glossaryJson: [
      {
        term: 'تَكْمُنُ',
        meaningAr: 'تستقر وتختفي في باطن الشيء.',
        rootAr: 'ك م ن',
      },
      {
        term: 'الإِصْغَاء',
        meaningAr: 'الاستماع بانتباه وتركيز كامل للفهم.',
        rootAr: 'ص غ ي',
      },
      {
        term: 'مَقَاصِد',
        meaningAr: 'الأهداف والغايات التي يريدها المتحدث.',
        rootAr: 'ق ص د',
      },
      {
        term: 'رَزِينَة',
        meaningAr: 'متّزنة وهادئة قائمة على الحكمة والتأمل.',
        rootAr: 'ر ز ن',
      },
      {
        term: 'جَوْهَر',
        meaningAr: 'أصل الشيء ولبّه الأساسي.',
        rootAr: 'ج ه ر',
      },
    ],
    questionsJson: [
      {
        id: 'q1',
        kind: 'literal',
        prompt: 'ما الاعتقاد الخاطئ الذي صحّحه الكاتب في مستهل النص؟',
        options: [
          { key: 'A', text: 'أن البلاغة تعني كثرة الكلام وسرعة الرد.' },
          { key: 'B', text: 'أن الحوار المثمر يحتاج إلى صوت مرتفع.' },
          { key: 'C', text: 'أن القراءة أهم من الاستماع.' },
          { key: 'D', text: 'أن الحكماء يفضلون الصمت التام.' },
        ],
        correctKey: 'A',
        explanation: 'أشارت الجملة الأولى إلى أن كثيرًا من الناس يظنون البلاغة في كثرة الحديث وسرعة الرد، بينما يؤكد الحكماء قيمة حسن الإصغاء.',
      },
      {
        id: 'q2',
        kind: 'evidence_highlight',
        prompt: 'ظلّل الجملة التي تبيّن الأثر السلبي لمقاطعة المتحدث قبل أن يكمل فكرته.',
        expectedSentenceIds: ['S3'],
        explanation: 'الجملة الثالثة (S3) توضح أن المقاطعة تُفقدنا الفهم الدقيق وتزرع سوء التفاهم.',
      },
      {
        id: 'q3',
        kind: 'inferential',
        prompt: 'ما المقصود بعبارة «وما بين السطور» في الجملة الثانية؟',
        options: [
          { key: 'A', text: 'المعاني الضمنية والمشاعر غير المصرح بها لفظيًا.' },
          { key: 'B', text: 'المسافات البيضاء المطبوعة في الصفحات.' },
          { key: 'C', text: 'الأخطاء الإملائية في الكتابة.' },
          { key: 'D', text: 'ترقيم الفقرات في الكتب.' },
        ],
        correctKey: 'A',
        explanation: 'تعبير «ما بين السطور» يدل على فهم الدلالات الخفية ومقاصد المتحدث خلف كلماته المباشرة.',
      },
    ],
    sortOrder: 30,
  },
  {
    passageCode: 'RD-LAB-04',
    title: 'الطَّاقَةُ الشَّمْسِيَّةُ وَمُسْتَقْبَلُ المُدُنِ المُسْتَدَامَةِ',
    categoryAr: 'نص علمي بيئي',
    gradeBand: '7-12',
    difficultyLevel: 2,
    targetSkillCode: 'RD-04',
    sentencesJson: [
      {
        id: 'S1',
        vocalizedText: 'تَتَّجِهُ المُدُنُ الحَدِيثَةُ نَحْوَ الطَّاقَةِ المُتَجَدِّدَةِ لِتَقْلِيلِ الِاعْتِمَادِ عَلَى الوَقُودِ الأُحْفُورِيِّ وَالحَدِّ مِنَ الِانْبِعَاثَاتِ الكَرْبُونِيَّةِ.',
      },
      {
        id: 'S2',
        vocalizedText: 'وَتَحْظَى المِنْطَقَةُ العَرَبِيَّةُ بِمِيزَةٍ جُغْرَافِيَّةٍ فَرِيدَةٍ، إِذْ تَسْطَعُ فِيهَا الشَّمْسُ أَكْثَرَ مِنْ ثَلَاثِمِائَةِ يَوْمٍ فِي السَّنَةِ.',
      },
      {
        id: 'S3',
        vocalizedText: 'غَيْرَ أَنَّ تَحَدِّيَ تَخْزِينِ الطَّاقَةِ لَيْلًا وَتَرَاكُمَ الغُبَارِ عَلَى الأَلْوَاحِ دَفَعَ البَاحِثِينَ إِلَى تَطْوِيرِ بَطَّارِيَّاتٍ أَكْثَرَ كَفَاءَةً وَطِلَاءَاتٍ ذَاتِيَّةِ التَّنْظِيفِ.',
      },
      {
        id: 'S4',
        vocalizedText: 'وَعِنْدَ دَمْجِ هَذِهِ التِّقْنِيَّاتِ فِي تَصْمِيمِ المَبَانِي الذَّكِيَّةِ، يُمْكِنُ لِلْمَنْزِلِ الوَاحِدِ أَنْ يُنْتِجَ حَاجَتَهُ مِنَ الكَهْرَبَاءِ وَيُصَدِّرَ الفَائِضَ إِلَى الشَّبَكَةِ العَامَّةِ.',
      },
      {
        id: 'S5',
        vocalizedText: 'وَبِذَلِكَ تَتَحَوَّلُ الطَّاقَةُ النَّظِيفَةُ مِنْ مُجَرَّدِ خِيَارٍ بِيئِيٍّ إِلَى رَكِيزَةٍ اقْتِصَادِيَّةٍ تَصْنَعُ وَظَائِفَ مُسْتَقْبَلِيَّةً وَاعِدَةً.',
      },
    ],
    glossaryJson: [
      {
        term: 'المُتَجَدِّدَةِ',
        meaningAr: 'التي تتجدد طبيعيًا ولا تنفد بالاستهلاك كالشمس والرياح.',
        rootAr: 'ج د د',
      },
      {
        term: 'الِانْبِعَاثَاتِ',
        meaningAr: 'الغازات المتصاعدة في الهواء نتيجة احتراق الوقود.',
        rootAr: 'ب ع ث',
      },
      {
        term: 'الفَائِضَ',
        meaningAr: 'الكمية الزائدة عن الحاجة الأساسية.',
        rootAr: 'ف ي ض',
      },
      {
        term: 'رَكِيزَة',
        meaningAr: 'دعامة وأساس متين يقوم عليه البناء أو الاقتصاد.',
        rootAr: 'ر ك ز',
      },
    ],
    questionsJson: [
      {
        id: 'q1',
        kind: 'evidence_highlight',
        prompt: 'ظلّل الجملة التي تذكر التحديات التقنية التي واجهت الطاقة الشمسية والحلول التي ابتكرها الباحثون لها.',
        expectedSentenceIds: ['S3'],
        explanation: 'الجملة الثالثة (S3) تحدد مشكلتي التخزين الليلي وتراكم الغبار وتذكر حلولهما التقنية.',
      },
      {
        id: 'q2',
        kind: 'literal',
        prompt: 'كم يومًا تقريبًا تسطع الشمس سنويًا في المنطقة العربية وفق النص؟',
        options: [
          { key: 'A', text: 'أقل من مائة يوم' },
          { key: 'B', text: 'مئتا يوم بالضبط' },
          { key: 'C', text: 'أكثر من ثلاثمائة يوم' },
          { key: 'D', text: 'خمسون يومًا فقط' },
        ],
        correctKey: 'C',
        explanation: 'ذكرت الجملة الثانية أن الشمس تسطع أكثر من ثلاثمائة يوم في السنة.',
      },
      {
        id: 'q3',
        kind: 'inferential',
        prompt: 'كيف يغيّر المبنى الذكي دور الأسرة من «مستهلك» إلى «منتِج» للطاقة؟',
        options: [
          { key: 'A', text: 'بإنتاج حاجته من الكهرباء وتصدير الفائض إلى الشبكة العامة.' },
          { key: 'B', text: 'بإطفاء جميع الأجهزة الكهربائية طوال اليوم.' },
          { key: 'C', text: 'ببناء محطة وقود أحفوري داخل المنزل.' },
          { key: 'D', text: 'بالاستغناء التام عن البطاريات.' },
        ],
        correctKey: 'A',
        explanation: 'أوضحت الجملة الرابعة إمكانية توليد احتياج المنزل وتصدير الفائض للشبكة العامة.',
      },
    ],
    sortOrder: 40,
  },
  {
    passageCode: 'RD-LAB-05',
    title: 'عَبْقَرِيَّةُ اللُّغَةِ العَرَبِيَّةِ فِي الِاشْتِقَاقِ',
    categoryAr: 'نص لغوي نقدي',
    gradeBand: '10-12',
    difficultyLevel: 3,
    targetSkillCode: 'RD-05',
    sentencesJson: [
      {
        id: 'S1',
        vocalizedText: 'تَتَمَيَّزُ اللُّغَةُ العَرَبِيَّةُ بِنِظَامِ الِاشْتِقَاقِ الجَذْرِيِّ الَّذِي يُتِيحُ تَوْلِيدَ عَشَرَاتِ المُفْرَدَاتِ المُتَرَابِطَةِ مِنْ جَذْرٍ ثُلَاثِيٍّ وَاحِدٍ.',
      },
      {
        id: 'S2',
        vocalizedText: 'فَمِنَ الجَذْرِ (ك ت ب) نَصُوغُ الكَاتِبَ وَالمَكْتُوبَ وَالمَكْتَبَةَ وَالكِتَابَةَ وَالِاسْتِكْتَابَ بِانْسِيَابِيَّةٍ دَلَالِيَّةٍ بَدِيعَةٍ.',
      },
      {
        id: 'S3',
        vocalizedText: 'وَيَمْنَحُ هَذَا البِنَاءُ الصَّرْفِيُّ المُحْكَمُ القَارِئَ قُدْرَةً فَرِيدَةً عَلَى تَخْمِينِ مَعَانِي الكَلِمَاتِ الجَدِيدَةِ حَتَّى قَبْلَ الرُّجُوعِ إِلَى المُعْجَمِ.',
      },
      {
        id: 'S4',
        vocalizedText: 'كَمَا يُسَاعِدُ المَجَامِعَ اللُّغَوِيَّةَ عَلَى تَعْرِيبِ المُصْطَلَحَاتِ العِلْمِيَّةِ المُعَاصِرَةِ دُونَ أَنْ تَفْقِدَ اللُّغَةُ أَصَالَتَهَا وَمُوسِيقَاهَا.',
      },
      {
        id: 'S5',
        vocalizedText: 'إِنَّ إِدْرَاكَ هَذِهِ المَرُونَةِ العَبْقَرِيَّةِ يَجْعَلُ تَعَلُّمَ الصَّرْفِ رِحْلَةً ذِهْنِيَّةً مُمْتِعَةً لَا مُجَرَّدَ حِفْظٍ جَافٍّ لِلْأَوْزَانِ.',
      },
    ],
    glossaryJson: [
      {
        term: 'الِاشْتِقَاقِ',
        meaningAr: 'توليد كلمة جديدة من أصل جذري مع تناسب في المعنى واللفظ.',
        rootAr: 'ش ق ق',
      },
      {
        term: 'دَلَالِيَّةٍ',
        meaningAr: 'متعلقة بالمعنى وما يشير إليه اللفظ.',
        rootAr: 'د ل ل',
      },
      {
        term: 'المُحْكَمُ',
        meaningAr: 'المتقن المتماسك الذي لا خلل في بنائه.',
        rootAr: 'ح ك م',
      },
      {
        term: 'تَعْرِيبِ',
        meaningAr: 'صياغة المصطلح الأجنبي بألفاظ وأوزان عربية سليمة.',
        rootAr: 'ع ر ب',
      },
    ],
    questionsJson: [
      {
        id: 'q1',
        kind: 'evidence_highlight',
        prompt: 'ظلّل الجملة التي تشرح الفائدة المباشرة لنظام الاشتقاق بالنسبة للقارئ عند مصادفة كلمة جديدة.',
        expectedSentenceIds: ['S3'],
        explanation: 'الجملة الثالثة (S3) تبيّن أن البناء الصرفي يمنح القارئ قدرة على تخمين معاني الكلمات الجديدة قبل الرجوع للمعجم.',
      },
      {
        id: 'q2',
        kind: 'inferential',
        prompt: 'كيف تردّ هذه الفقرة على مَن يظن أن العربية عاجزة عن مواكبة المصطلحات العلمية الحديثة؟',
        options: [
          { key: 'A', text: 'أن نظام الاشتقاق يمكّن المجامع اللغوية من توليد مصطلحات علمية أصيلة.' },
          { key: 'B', text: 'أن العربية تتوقف عن إضافة أي مفردات جديدة.' },
          { key: 'C', text: 'أن الصرف يعتمد على الحفظ الآلي فقط.' },
          { key: 'D', text: 'أن الجذر الثلاثي لا ينتج إلا كلمة واحدة.' },
        ],
        correctKey: 'A',
        explanation: 'تؤكد الجملة الرابعة قدرة الاشتقاق على تعريب المصطلحات الحديثة مع حفظ أصالة اللغة.',
      },
      {
        id: 'q3',
        kind: 'literal',
        prompt: 'ما الجذر الثلاثي الذي ضربه الكاتب مثالًا على التوليد الصرفي؟',
        options: [
          { key: 'A', text: 'ع ل م' },
          { key: 'B', text: 'ك ت ب' },
          { key: 'C', text: 'ق ر أ' },
          { key: 'D', text: 'س م ع' },
        ],
        correctKey: 'B',
        explanation: 'ضرب الكاتب مثال الجذر (ك ت ب) في الجملة الثانية.',
      },
    ],
    sortOrder: 50,
  },
];

export async function ensureStage2CatalogSeeded(): Promise<{
  promptsCount: number;
  passagesCount: number;
}> {
  const [promptCountRow] = await withDbRetry(() =>
    db.select({ value: count() }).from(writingPrompts)
  );
  let promptsCount = Number(promptCountRow?.value ?? 0);

  if (promptsCount === 0) {
    for (const item of DEFAULT_WRITING_PROMPTS_SEED) {
      await withDbRetry(() =>
        db
          .insert(writingPrompts)
          .values({
            promptCode: item.promptCode,
            organizationId: null,
            title: item.title,
            genre: item.genre,
            genreLabelAr: item.genreLabelAr,
            gradeBand: item.gradeBand,
            difficultyLevel: item.difficultyLevel,
            targetSkillCode: item.targetSkillCode,
            instructions: item.instructions,
            scaffoldJson: item.scaffoldJson,
            minWords: item.minWords,
            maxWords: item.maxWords,
            sortOrder: item.sortOrder,
            isActive: true,
          })
          .onConflictDoNothing()
      );
    }
    const [afterPrompts] = await withDbRetry(() =>
      db.select({ value: count() }).from(writingPrompts)
    );
    promptsCount = Number(afterPrompts?.value ?? 0);
  }

  const [passageCountRow] = await withDbRetry(() =>
    db.select({ value: count() }).from(readingPassages)
  );
  let passagesCount = Number(passageCountRow?.value ?? 0);

  if (passagesCount === 0) {
    for (const p of DEFAULT_READING_PASSAGES_SEED) {
      const fullPlain = p.sentencesJson
        .map((s) => stripAllTashkeel(s.vocalizedText))
        .join(' ');
      const wordCount = fullPlain
        .replace(/[.,،؛:!؟()«»"'\-—]/g, ' ')
        .split(/\s+/)
        .filter(Boolean).length;

      await withDbRetry(() =>
        db
          .insert(readingPassages)
          .values({
            passageCode: p.passageCode,
            organizationId: null,
            title: p.title,
            categoryAr: p.categoryAr,
            gradeBand: p.gradeBand,
            difficultyLevel: p.difficultyLevel,
            targetSkillCode: p.targetSkillCode,
            sentencesJson: p.sentencesJson,
            glossaryJson: p.glossaryJson,
            questionsJson: p.questionsJson,
            wordCount,
            sortOrder: p.sortOrder,
            isActive: true,
          })
          .onConflictDoNothing()
      );
    }
    const [afterPassages] = await withDbRetry(() =>
      db.select({ value: count() }).from(readingPassages)
    );
    passagesCount = Number(afterPassages?.value ?? 0);
  }

  return { promptsCount, passagesCount };
}
