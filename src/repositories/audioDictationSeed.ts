import { db, withDbRetry } from '../db/index.ts';
import { audioDictationItems } from '../db/schema.ts';

export interface SeedAudioExercise {
  itemCode: string;
  mode: 'dictation' | 'listening';
  title: string;
  difficultyLevel: 1 | 2 | 3;
  gradeBand: string;
  targetSkillCode: string;
  vocalizedText: string;
  maxReplays: number;
  focusRuleAr: string;
  sortOrder: number;
  comprehensionQuestionsJson?: Array<{
    id: string;
    prompt: string;
    options: Array<{ key: string; text: string }>;
    correctKey: string;
    explanation: string;
  }>;
}

export const DEFAULT_AUDIO_DICTATION_EXERCISES: readonly SeedAudioExercise[] = [
  // === Dictation Exercises (8 graded Arabic spelling sentences) ===
  {
    itemCode: 'DICT-SP-01',
    mode: 'dictation',
    title: 'همزة الوصل والقطع في الأفعال والأسماء',
    difficultyLevel: 1,
    gradeBand: '4-6',
    targetSkillCode: 'SP-WQ-01',
    vocalizedText: 'أَكْرَمَ الإِنْسَانُ ضَيْفَهُ وَاسْتَقْبَلَهُ بِابْتِسَامَةٍ صَادِقَةٍ.',
    maxReplays: 4,
    focusRuleAr: 'التمييز بين همزة القطع (أَكْرَمَ، الإِنْسَانُ) وهمزة الوصل في الفعل السداسي ومصدره (اسْتَقْبَلَهُ، ابْتِسَامَة).',
    sortOrder: 1,
  },
  {
    itemCode: 'DICT-SP-02',
    mode: 'dictation',
    title: 'التاء المربوطة والهاء في نهاية الكلمة',
    difficultyLevel: 1,
    gradeBand: '4-6',
    targetSkillCode: 'SP-TH-01',
    vocalizedText: 'حَدِيقَةُ الْمَدْرَسَةِ وَاسِعَةٌ وَمِيَاهُ نَافُورَتِهَا نَقِيَّةٌ.',
    maxReplays: 4,
    focusRuleAr: 'التفريق بين التاء المربوطة التي تُنطق تاءً عند الوصل (حَدِيقَةُ، الْمَدْرَسَةِ، وَاسِعَةٌ، نَقِيَّةٌ) والهاء الأصلية (مِيَاهُ).',
    sortOrder: 2,
  },
  {
    itemCode: 'DICT-SP-03',
    mode: 'dictation',
    title: 'الألف اللينة المقصورة والممدودة',
    difficultyLevel: 1,
    gradeBand: '4-6',
    targetSkillCode: 'SP-AL-01',
    vocalizedText: 'مَضَى الرَّاعِي إِلَى الْمَرْعَى وَدَعَا اللَّهَ أَنْ يَرْضَى عَنْهُ.',
    maxReplays: 4,
    focusRuleAr: 'كتابة الألف اللينة مقصورةً إذا كان أصلها ياءً (مَضَى، الْمَرْعَى، يَرْضَى) وممدودةً إذا كان أصلها واوًا (دَعَا).',
    sortOrder: 3,
  },
  {
    itemCode: 'DICT-SP-04',
    mode: 'dictation',
    title: 'الهمزة المتوسطة على الألف والواو والياء',
    difficultyLevel: 2,
    gradeBand: '5-8',
    targetSkillCode: 'SP-HM-01',
    vocalizedText: 'سَأَلَ الطَّالِبُ الْمُؤَدَّبُ أُسْتَاذَهُ عَنْ مَسْأَلَةٍ فِي الْقِرَاءَةِ.',
    maxReplays: 3,
    focusRuleAr: 'ضبط كرسي الهمزة المتوسطة بمقارنة حركتها وحركة ما قبلها (سَأَلَ، الْمُؤَدَّبُ، مَسْأَلَةٍ، الْقِرَاءَةِ).',
    sortOrder: 4,
  },
  {
    itemCode: 'DICT-SP-05',
    mode: 'dictation',
    title: 'الهمزة المتطرفة بعد الحركات والسكون',
    difficultyLevel: 2,
    gradeBand: '5-8',
    targetSkillCode: 'SP-HM-01',
    vocalizedText: 'يَجْلِسُ القَارِئُ عَلَى الشَّاطِئِ فِي هُدُوءٍ وَسَمَاءٍ صَافِيَةٍ.',
    maxReplays: 3,
    focusRuleAr: 'الهمزة المتطرفة تُكتب بحسب حركة الحرف الذي قبلها فقط: على ياء بعد كسرة (القَارِئُ، الشَّاطِئِ) وعلى السطر بعد ساكن (هُدُوءٍ، سَمَاءٍ).',
    sortOrder: 5,
  },
  {
    itemCode: 'DICT-SP-06',
    mode: 'dictation',
    title: 'التنوين بالفتح والفرق بينه وبين النون',
    difficultyLevel: 2,
    gradeBand: '4-8',
    targetSkillCode: 'SP-TR-01',
    vocalizedText: 'قَرَأْتُ كِتَابًا مُفِيدًا وَرَأَيْتُ سَمَاءً صَافِيَةً وَمَدْرَسَةً جَمِيلَةً.',
    maxReplays: 3,
    focusRuleAr: 'إثبات ألف تنوين الفتح (كِتَابًا، مُفِيدًا) وحذفها بعد التاء المربوطة والهمزة المسبوقة بألف (سَمَاءً، مَدْرَسَةً) دون كتابة نون.',
    sortOrder: 6,
  },
  {
    itemCode: 'DICT-SP-07',
    mode: 'dictation',
    title: 'إملاء متقدم: الهمزات المتداخلة والألف اللينة',
    difficultyLevel: 3,
    gradeBand: '7-12',
    targetSkillCode: 'SP-HM-01',
    vocalizedText: 'اسْتَعَدَّ الْعُلَمَاءُ لِإِنْشَاءِ مَكْتَبَةٍ تُضِيءُ طَرِيقَ النَّاشِئَةِ وَتَرْقَى بِالْوَعْيِ.',
    maxReplays: 3,
    focusRuleAr: 'دمج مهارات همزة الوصل والقطع والهمزة المتوسطة على نبرة والهمزة المتطرفة والألف المقصورة في جملة واحدة.',
    sortOrder: 7,
  },
  {
    itemCode: 'DICT-SP-08',
    mode: 'dictation',
    title: 'إملاء متقدم: التاءات والتنوين والربط الصحيح',
    difficultyLevel: 3,
    gradeBand: '7-12',
    targetSkillCode: 'SP-TH-01',
    vocalizedText: 'أَثْمَرَتْ جُهُودُ الْمُعَلِّمَاتِ نَهْضَةً عِلْمِيَّةً وَمَوَاهِبَ مُتَمَيِّزَةً فِي كُلِّ قَاعَةٍ.',
    maxReplays: 3,
    focusRuleAr: 'التمييز الدقيق بين التاء المفتوحة في الفعل وجمع المؤنث السالم (أَثْمَرَتْ، الْمُعَلِّمَاتِ) والتاء المربوطة في الأسماء.',
    sortOrder: 8,
  },

  // === Listening Comprehension Passages (4 progressive Arabic audio passages) ===
  {
    itemCode: 'LIST-LC-01',
    mode: 'listening',
    title: 'استماع نشط: مكتبة المدرسة المتنقلة',
    difficultyLevel: 1,
    gradeBand: '4-6',
    targetSkillCode: 'LC-U1-01',
    vocalizedText:
      'أَطْلَقَتْ مَدْرَسَةُ النُّورِ مَشْرُوعَ الْمَكْتَبَةِ الْمُتَنَقِّلَةِ فِي سَاحَةِ الْمَدْرَسَةِ كُلَّ يَوْمِ ثُلَاثَاءَ. تَضُمُّ الْعَرَبَةُ الصَّغِيرَةُ مِائَتَيْ كِتَابٍ فِي الْقِصَصِ وَالْعُلُومِ وَالتَّارِيخِ، وَيَسْتَطِيعُ كُلُّ طَالِبٍ اسْتِعَارَةَ كِتَابٍ وَاحِدٍ لِمُدَّةِ أُسْبُوعٍ كَامِلٍ، ثُمَّ يُشَارِكُ زُمَلَاءَهُ أَجْمَلَ فِكْرَةٍ قَرَأَهَا.',
    maxReplays: 3,
    focusRuleAr: 'التقاط التفاصيل المباشرة (الزمان، العدد، مدة الاستعارة) والفكرة الرئيسة من نص مسموع.',
    sortOrder: 101,
    comprehensionQuestionsJson: [
      {
        id: 'q1',
        prompt: 'فِي أَيِّ يَوْمٍ تَخْرُجُ الْمَكْتَبَةُ الْمُتَنَقِّلَةُ إِلَى سَاحَةِ الْمَدْرَسَةِ؟',
        options: [
          { key: 'A', text: 'يَوْمَ الأَحَدِ' },
          { key: 'B', text: 'يَوْمَ الثُّلَاثَاءِ' },
          { key: 'C', text: 'يَوْمَ الْخَمِيسِ' },
        ],
        correctKey: 'B',
        explanation: 'ذُكر في النص المسموع أن المشروع يخرج كل يوم ثلاثاء.',
      },
      {
        id: 'q2',
        prompt: 'مَاذَا يَفْعَلُ الطَّالِبُ بَعْدَ قِرَاءَةِ الْكِتَابِ الْمُسْتَعَارِ؟',
        options: [
          { key: 'A', text: 'يَحْتَفِظُ بِهِ طِيلَةَ الْفَصْلِ الدِّرَاسِيِّ' },
          { key: 'B', text: 'يُشَارِكُ زُمَلَاءَهُ أَجْمَلَ فِكْرَةٍ قَرَأَهَا' },
          { key: 'C', text: 'يَشْتَرِي نُسْخَةً جَدِيدَةً لِلْمَكْتَبَةِ' },
        ],
        correctKey: 'B',
        explanation: 'يُعيد الطالب الكتاب بعد أسبوع ويشارك زملاءه أجمل فكرة قرأها.',
      },
    ],
  },
  {
    itemCode: 'LIST-LC-02',
    mode: 'listening',
    title: 'استماع تحليلي: أسرار النخلة العربية',
    difficultyLevel: 2,
    gradeBand: '5-8',
    targetSkillCode: 'LC-U1-04',
    vocalizedText:
      'تُعَدُّ النَّخْلَةُ رَمْزًا لِلْعَطَاءِ وَالصَّبْرِ فِي الْبِيئَةِ الْعَرَبِيَّةِ؛ فَهِيَ تَتَحَمَّلُ حَرَارَةَ الصَّيْفِ الشَّدِيدَةَ وَنُدْرَةَ الْمِيَاهِ بِفَضْلِ جُذُورِهَا الْعَمِيقَةِ. وَلَا تَقْتَصِرُ فَائِدَتُهَا عَلَى التَّمْرِ الْغَنِيِّ بِالطَّاقَةِ، بَلْ اسْتَفَادَ الإِنْسَانُ قَدِيمًا مِنْ سَعَفِهَا فِي صِنَاعَةِ السِّلَالِ وَالْحُصُرِ، وَمِنْ جُذُوعِهَا فِي بِنَاءِ الأَسْقُفِ.',
    maxReplays: 3,
    focusRuleAr: 'الربط بين السبب والنتيجة واستنتاج القيمة الثقافية والاقتصادية من النص المسموع.',
    sortOrder: 102,
    comprehensionQuestionsJson: [
      {
        id: 'q1',
        prompt: 'مَا السَّبَبُ الَّذِي يُمَكِّنُ النَّخْلَةَ مِنْ تَحَمُّلِ نُدْرَةِ الْمِيَاهِ كَمَا وَرَدَ فِي النَّصِّ؟',
        options: [
          { key: 'A', text: 'قِصَرُ جِذْعِهَا وَسَمَاكَةُ أَوْرَاقِهَا' },
          { key: 'B', text: 'عُمْقُ جُذُورِهَا فِي الأَرْضِ' },
          { key: 'C', text: 'زِرَاعَتُهَا قُرْبَ الأَنْهَارِ فَقَطْ' },
        ],
        correctKey: 'B',
        explanation: 'أوضح النص المسموع أن النخلة تتحمل ندرة المياه بفضل جذورها العميقة.',
      },
      {
        id: 'q2',
        prompt: 'فِيمَ اسْتَخْدَمَ الإِنْسَانُ قَدِيمًا سَعَفَ النَّخْلِ؟',
        options: [
          { key: 'A', text: 'فِي صِنَاعَةِ السِّلَالِ وَالْحُصُرِ' },
          { key: 'B', text: 'فِي بِنَاءِ السُّفُنِ الْكَبِيرَةِ' },
          { key: 'C', text: 'فِي تَحْلِيَةِ مِيَاهِ الآبَارِ' },
        ],
        correctKey: 'A',
        explanation: 'استُخدم السعف في السلال والحصر، بينما استُخدمت الجذوع في بناء الأسقف.',
      },
    ],
  },
  {
    itemCode: 'LIST-LC-03',
    mode: 'listening',
    title: 'استماع نقدي: التمييز بين الحقيقة والرأي في الإعلانات',
    difficultyLevel: 2,
    gradeBand: '6-9',
    targetSkillCode: 'LC-U2-02',
    vocalizedText:
      'عِنْدَمَا نَسْتَمِعُ إِلَى إِعْلَانٍ عَنْ جِهَازٍ تَعْلِيمِيٍّ جَدِيدٍ، نَسْمَعُ عِبَارَتَيْنِ مُخْتَلِفَتَيْنِ: الأُولَى تَقُولُ إِنَّ وَزْنَ الْجِهَازِ أَرْبَعُمِائَةِ غِرَامٍ وَشَاشَتُهُ تَعْمَلُ بِاللَّمْسِ، وَالثَّانِيَةُ تَقُولُ إِنَّهُ أَرْوَعُ اخْتِرَاعٍ سَيَجْعَلُ الطَّالِبَ عَبْقَرِيًّا فِي أُسْبُوعٍ. الْمُسْتَمِعُ الْوَاعِي يُمَيِّزُ بَيْنَ الْمَعْلُومَةِ الْقَابِلَةِ لِلْقِيَاسِ وَبَيْنَ الرَّأْيِ التَّرْوِيجِيِّ الْمُبَالَغِ فِيهِ.',
    maxReplays: 3,
    focusRuleAr: 'التمييز السماعي بين الحقائق القابلة للتحقق والآراء الترويجية المبالغ فيها.',
    sortOrder: 103,
    comprehensionQuestionsJson: [
      {
        id: 'q1',
        prompt: 'أَيُّ الْعِبَارَتَيْنِ فِي النَّصِّ الْمَسْمُوعِ تُمَثِّلُ حَقِيقَةً قَابِلَةً لِلْقِيَاسِ؟',
        options: [
          { key: 'A', text: 'إِنَّهُ أَرْوَعُ اخْتِرَاعٍ فِي الْعَالَمِ' },
          { key: 'B', text: 'وَزْنُ الْجِهَازِ أَرْبَعُمِائَةِ غِرَامٍ وَشَاشَتُهُ بِاللَّمْسِ' },
          { key: 'C', text: 'سَيَجْعَلُ الطَّالِبَ عَبْقَرِيًّا فِي أُسْبُوعٍ' },
        ],
        correctKey: 'B',
        explanation: 'الوزن ومواصفة الشاشة حقائق يمكن قياسها والتحقق منها موضوعيًا.',
      },
      {
        id: 'q2',
        prompt: 'مَا الصِّفَةُ الَّتِي وَصَفَ بِهَا النَّصُّ الْمُسْتَمِعَ الْقَادِرَ عَلَى التَّمْيِيزِ بَيْنَ الْعِبَارَتَيْنِ؟',
        options: [
          { key: 'A', text: 'الْمُسْتَمِعُ الْوَاعِي' },
          { key: 'B', text: 'الْمُسْتَمِعُ السَّرِيعُ' },
          { key: 'C', text: 'الْمُسْتَمِعُ الصَّامِتُ' },
        ],
        correctKey: 'A',
        explanation: 'سمّى النص المستمع الناقد بـ «المستمع الواعي».',
      },
    ],
  },
  {
    itemCode: 'LIST-LC-04',
    mode: 'listening',
    title: 'استماع متقدم: آداب الحوار والإنصات البناء',
    difficultyLevel: 3,
    gradeBand: '7-12',
    targetSkillCode: 'LC-U2-05',
    vocalizedText:
      'لَا يَعْنِي الإِنْصَاتُ الْجَيِّدُ مُجَرَّدَ السُّكُوتِ رَيْثَمَا يَنْتَهِي الْمُتَحَدِّثُ لِتَرُدَّ عَلَيْهِ؛ بَلْ هُوَ حُضُورٌ ذِهْنِيٌّ كَامِلٌ يَهْدِفُ إِلَى فَهْمِ وِجْهَةِ نَظَرِ الآخَرِ وَتَلْخِيصِ مَقْصِدِهِ قَبْلَ تَقْدِيمِ الرَّأْيِ الْمُغَايِرِ. وَمِنْ أَبْرَزِ عَائِقَاتِ الإِنْصَاتِ التَّسَرُّعُ فِي إِصْدَارِ الأَحْكَامِ وَمُقَاطَعَةُ الْمُتَحَدِّثِ قَبْلَ اسْتِكْمَالِ فِكْرَتِهِ.',
    maxReplays: 2,
    focusRuleAr: 'استخلاص المفاهيم الضمنية ومقارنة السلوك الإيجابي ومعوّقات الإنصات في خطاب فكري.',
    sortOrder: 104,
    comprehensionQuestionsJson: [
      {
        id: 'q1',
        prompt: 'كَيْفَ عَرَّفَ النَّصُّ الإِنْصَاتَ الْجَيِّدَ؟',
        options: [
          { key: 'A', text: 'مُجَرَّدُ السُّكُوتِ انْتِظَارًا لِدَوْرِ الْكَلَامِ' },
          { key: 'B', text: 'حُضُورٌ ذِهْنِيٌّ كَامِلٌ لِفَهْمِ وِجْهَةِ نَظَرِ الآخَرِ قَبْلَ الرَّدِّ' },
          { key: 'C', text: 'تَدْوِينُ كُلِّ كَلِمَةٍ حَرْفِيًّا دُونَ تَفْكِيرٍ' },
        ],
        correctKey: 'B',
        explanation: 'نفى النص أن يكون الإنصات مجرد سكوت، وعرّفه بأنه حضور ذهني كامل للفهم والتلخيص قبل الرد.',
      },
      {
        id: 'q2',
        prompt: 'أَيٌّ مِمَّا يَلِي يُعَدُّ مِنْ عَائِقَاتِ الإِنْصَاتِ وَفْقَ النَّصِّ؟',
        options: [
          { key: 'A', text: 'تَلْخِيصُ مَقْصِدِ الْمُتَحَدِّثِ' },
          { key: 'B', text: 'التَّسَرُّعُ فِي إِصْدَارِ الأَحْكَامِ وَالْمُقَاطَعَةُ' },
          { key: 'C', text: 'طَرْحُ سُؤَالٍ تَوْضِيحِيٍّ بَعْدَ انْتِهَاءِ الْحَدِيثِ' },
        ],
        correctKey: 'B',
        explanation: 'أشار النص صراحة إلى أن التسرع في إصدار الأحكام ومقاطعة المتحدث من أبرز عوائق الإنصات.',
      },
    ],
  },
];

let audioSeedPromise: Promise<void> | null = null;

export async function ensureDefaultAudioDictationSeeded(): Promise<void> {
  if (audioSeedPromise) return audioSeedPromise;
  audioSeedPromise = (async () => {
    try {
      for (const item of DEFAULT_AUDIO_DICTATION_EXERCISES) {
        await withDbRetry(() =>
          db
            .insert(audioDictationItems)
            .values({
              organizationId: null,
              itemCode: item.itemCode,
              mode: item.mode,
              title: item.title,
              difficultyLevel: item.difficultyLevel,
              gradeBand: item.gradeBand,
              targetSkillCode: item.targetSkillCode,
              vocalizedText: item.vocalizedText,
              maxReplays: item.maxReplays,
              focusRuleAr: item.focusRuleAr,
              comprehensionQuestionsJson: item.comprehensionQuestionsJson ?? [],
              sortOrder: item.sortOrder,
              isActive: true,
            })
            .onConflictDoNothing({ target: audioDictationItems.itemCode })
        );
      }
    } catch (err) {
      audioSeedPromise = null;
      console.error('Failed to seed default audio dictation items:', err);
    }
  })();
  return audioSeedPromise;
}
