import crypto from 'crypto';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  masarAttemptItems,
  masarAttempts,
  masarReadingPassageItems,
  masarReadingPassages,
  questionOptions,
  questions,
  skills,
  subjects,
} from '../db/schema.ts';
import {
  MASAR_PASSAGE_COGNITIVE_LABELS,
  MASAR_SCALE_MAX,
  MASAR_SCALE_MIN,
  countMasarArabicWords,
  type MasarDomainCode,
  type MasarGradeEnvelope,
  type MasarPassageCognitiveLevel,
  type MasarPassageFrameworkTag,
  type MasarPassageQuestionAdminDto,
  type MasarReadingPassageAdminDto,
  type MasarServedPassageContextDto,
  type MasarStageKey,
} from '../shared/masar.ts';
import type { UserRole } from '../shared/rbac.ts';

// ============================================================================
// Built-In Curated Vowelized Arabic Reading Library (Grades 1-3 to 10-12)
// Aligned with PIRLS (Elementary) & PISA (Middle/High) + NAFS Arabic Standards
// ============================================================================

interface BuiltInPassageSeed {
  passageCode: string;
  titleAr: string;
  gradeBand: MasarStageKey;
  frameworkTag: MasarPassageFrameworkTag;
  genreAr: string;
  calibratedScale: number;
  passageTextAr: string;
  questions: Array<{
    cognitiveLevel: MasarPassageCognitiveLevel;
    calibratedScale: number;
    questionText: string;
    options: Array<{ optionKey: string; optionText: string }>;
    correctOptionKey: string;
    explanationAr: string;
  }>;
}

const BUILT_IN_MASAR_PASSAGES: BuiltInPassageSeed[] = [
  // -------------------- Stage 1: Grades 1-3 (Full Tashkeel, PIRLS Foundation) --------------------
  {
    passageCode: 'MSR-P-13-01',
    titleAr: 'حَدِيقَةُ المَدْرَسَةِ الجَمِيلَةُ',
    gradeBand: '1-3',
    frameworkTag: 'PIRLS',
    genreAr: 'قِصَّةٌ قَصِيرَةٌ',
    calibratedScale: 164,
    passageTextAr:
      'فِي صَبَاحِ يَوْمٍ مُشْمِسٍ، خَرَجَ سَالِمٌ وَأَصْدِقَاؤُهُ إِلَى حَدِيقَةِ المَدْرَسَةِ.\n' +
      'غَرَسَ سَالِمٌ شَتْلَةَ يَاسَمِينٍ بَيْضَاءَ، وَسَقَاهَا بِالمَاءِ العَذْبِ.\n' +
      'فَرِحَتِ المُعَلِّمَةُ بِتَعَاوُنِ التَّلَامِيذِ وَقَالَتْ: «النَّبَاتَاتُ تَجْعَلُ مَدْرَسَتَنَا أَجْمَلَ وَأَنْقَى».',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 158,
        questionText: 'مَاذَا غَرَسَ سَالِمٌ فِي حَدِيقَةِ المَدْرَسَةِ؟',
        options: [
          { optionKey: 'A', optionText: 'شَتْلَةَ يَاسَمِينٍ بَيْضَاءَ' },
          { optionKey: 'B', optionText: 'شَجَرَةَ تُفَّاحٍ كَبِيرَةً' },
          { optionKey: 'C', optionText: 'زَهْرَةَ عَبَّادِ الشَّمْسِ' },
          { optionKey: 'D', optionText: 'نَخْلَةً صَغِيرَةً' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'ذُكر صراحةً في النص أن سالمًا غرس شتلة ياسمين بيضاء.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 164,
        questionText: 'مَا مَعْنَى كَلِمَةِ «غَرَسَ» فِي النَّصِّ؟',
        options: [
          { optionKey: 'A', optionText: 'قَطَعَ' },
          { optionKey: 'B', optionText: 'زَرَعَ' },
          { optionKey: 'C', optionText: 'رَسَمَ' },
          { optionKey: 'D', optionText: 'نَسِيَ' },
        ],
        correctOptionKey: 'B',
        explanationAr: 'غرس الشتلة في الأرض تعني زرعها وثبّتها فيها.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 170,
        questionText: 'لِمَاذَا فَرِحَتِ المُعَلِّمَةُ بِالتَّلَامِيذِ؟',
        options: [
          { optionKey: 'A', optionText: 'لِأَنَّهُمْ تَعَاوَنُوا فِي العِنَايَةِ بِحَدِيقَةِ المَدْرَسَةِ' },
          { optionKey: 'B', optionText: 'لِأَنَّ اليَوْمَ كَانَ عُطْلَةً رَسْمِيَّةً' },
          { optionKey: 'C', optionText: 'لِأَنَّهُمْ أَنْهَوْا لُعْبَةَ كُرَةِ القَدَمِ' },
          { optionKey: 'D', optionText: 'لِأَنَّ المَطَرَ نَزَلَ بِغَزَارَةٍ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أثنت المعلمة على تعاون التلاميذ في زراعة الحديقة وتجميل المدرسة.',
      },
    ],
  },
  {
    passageCode: 'MSR-P-13-02',
    titleAr: 'النَّحْلَةُ النَّشِيطَةُ',
    gradeBand: '1-3',
    frameworkTag: 'PIRLS',
    genreAr: 'نَصٌّ مَعْلُومَاتِيٌّ مُبَسَّطٌ',
    calibratedScale: 172,
    passageTextAr:
      'تَسْتَيْقِظُ النَّحْلَةُ النَّشِيطَةُ بَاكِرًا كُلَّ صَبَاحٍ، وَتَطِيرُ بَيْنَ الأَزْهَارِ المُلَوَّنَةِ.\n' +
      'تَجْمَعُ النَّحْلَةُ الرَّحِيقَ الحُلْوَ، ثُمَّ تَعُودُ إِلَى خَلِيَّتِهَا المُنَظَّمَةِ لِتَصْنَعَ العَسَلَ المُفِيدَ.\n' +
      'يَتَعَلَّمُ الإِنْسَانُ مِنَ النَّحْلِ قِيمَةَ النِّظَامِ وَالعَمَلِ الجَمَاعِيِّ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 166,
        questionText: 'مَاذَا تَجْمَعُ النَّحْلَةُ مِنَ الأَزْهَارِ؟',
        options: [
          { optionKey: 'A', optionText: 'الأَوْرَاقَ الجَافَّةَ' },
          { optionKey: 'B', optionText: 'الرَّحِيقَ الحُلْوَ' },
          { optionKey: 'C', optionText: 'قَطَرَاتِ المَطَرِ' },
          { optionKey: 'D', optionText: 'حَبَّاتِ الرَّمْلِ' },
        ],
        correctOptionKey: 'B',
        explanationAr: 'ورد في النص أن النحلة تجمع الرحيق الحلو من الأزهار.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 173,
        questionText: 'مَا القِيمَةُ الَّتِي يَدْعُونَا النَّصُّ إِلَى تَعَلُّمِهَا مِنَ النَّحْلِ؟',
        options: [
          { optionKey: 'A', optionText: 'النِّظَامُ وَالتَّعَاوُنُ فِي العَمَلِ' },
          { optionKey: 'B', optionText: 'السَّهَرُ حَتَّى مُنْتَصَفِ اللَّيْلِ' },
          { optionKey: 'C', optionText: 'اللَّعِبُ دُونَ تَوَقُّفٍ' },
          { optionKey: 'D', optionText: 'العَمَلُ الفَرْدِيُّ بَعِيدًا عَنِ الآخَرِينَ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'يختم النص بالتأكيد على قيمة النظام والعمل الجماعي.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 178,
        questionText: 'كَلِمَةُ «خَلِيَّتِهَا» فِي النَّصِّ تَدُلُّ عَلَى:',
        options: [
          { optionKey: 'A', optionText: 'بَيْتِ النَّحْلِ الَّذِي يَعِيشُ وَيَصْنَعُ فِيهِ العَسَلَ' },
          { optionKey: 'B', optionText: 'حَدِيقَةِ الزُّهُورِ الكَبِيرَةِ' },
          { optionKey: 'C', optionText: 'غُصْنِ الشَّجَرَةِ العَالِي' },
          { optionKey: 'D', optionText: 'إِنَاءِ المَاءِ البَارِدِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'الخلية هي المسكن المنظّم الذي تعود إليه النحلة لصناعة العسل.',
      },
    ],
  },

  // -------------------- Stage 2: Grades 4-6 (Functional Tashkeel, PIRLS / NAFS) --------------------
  {
    passageCode: 'MSR-P-46-01',
    titleAr: 'مَكْتَبَةُ القَرْيَةِ المُتَنَقِّلَةُ',
    gradeBand: '4-6',
    frameworkTag: 'PIRLS',
    genreAr: 'قِصَّةٌ تَرْبَوِيَّةٌ',
    calibratedScale: 190,
    passageTextAr:
      'لَمْ يَكُنْ فِي قَرْيَةِ «عُمَرَ» مَكْتَبَةٌ عَامَّةٌ، فَكَانَ الأَطْفَالُ يَشْتَاقُونَ إِلَى قِرَاءَةِ القِصَصِ وَالمَوْسُوعَاتِ العِلْمِيَّةِ.\n' +
      'ذَاتَ مَسَاءٍ، اقْتَرَحَ الأُسْتَاذُ «رَاشِدٌ» فِكْرَةً مُبْتَكَرَةً؛ إِذْ حَوَّلَ حَافِلَةً صَغِيرَةً قَدِيمَةً إِلَى مَكْتَبَةٍ مُتَنَقِّلَةٍ تَزُورُ أَحْيَاءَ القَرْيَةِ كُلَّ خَمِيسٍ.\n' +
      'سَاهَمَ الأَهَالِي بِالتَّبَرُّعِ بِالكُتُبِ، وَسَاعَدَ الطُّلَّابُ فِي تَصْنِيفِهَا عَلَى الرُّفُوفِ. وَبَعْدَ شَهْرَيْنِ فَقَطْ، أَصْبَحَ يَوْمُ الخَمِيسِ أَجْمَلَ أَيَّامِ الأُسْبُوعِ لَدَى أَطْفَالِ القَرْيَةِ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 185,
        questionText: 'كَيْفَ عَالَجَ الأُسْتَاذُ رَاشِدٌ غِيَابَ المَكْتَبَةِ العَامَّةِ فِي القَرْيَةِ؟',
        options: [
          { optionKey: 'A', optionText: 'حَوَّلَ حَافِلَةً قَدِيمَةً إِلَى مَكْتَبَةٍ مُتَنَقِّلَةٍ تَزُورُ الأَحْيَاءَ' },
          { optionKey: 'B', optionText: 'طَلَبَ مِنَ الطُّلَّابِ السَّفَرَ إِلَى المَدِينَةِ كُلَّ يَوْمٍ' },
          { optionKey: 'C', optionText: 'أَغْلَقَ المَدْرَسَةَ لِفَتْرَةٍ مُؤَقَّتَةٍ' },
          { optionKey: 'D', optionText: 'وَزَّعَ أَجْهِزَةَ تِلْفَازٍ عَلَى الأُسَرِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'ذكر النص أن الأستاذ راشد حوّل حافلة صغيرة قديمة إلى مكتبة متنقلة.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 191,
        questionText: 'مَا المَعْنَى الأَدَقُّ لِكَلِمَةِ «تَصْنِيفِهَا» فِي سِيَاقِ النَّصِّ؟',
        options: [
          { optionKey: 'A', optionText: 'تَغْلِيفُهَا بِالوَرَقِ المُلَوَّنِ' },
          { optionKey: 'B', optionText: 'تَرْتِيبُهَا فِي مَجْمُوعَاتٍ مُنَظَّمَةٍ حَسَبَ مَوْضُوعِهَا' },
          { optionKey: 'C', optionText: 'نَقْلُهَا إِلَى قَرْيَةٍ أُخْرَى' },
          { optionKey: 'D', optionText: 'بَيْعُهَا فِي السُّوقِ الأُسْبُوعِيِّ' },
        ],
        correctOptionKey: 'B',
        explanationAr: 'تصنيف الكتب على الرفوف يعني تنظيمها وترتيبها وفق فئات وموضوعات محددة.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 196,
        questionText: 'مَا الَّذِي يُفْسِّرُ نَجَاحَ مَشْرُوعِ المَكْتَبَةِ المُتَنَقِّلَةِ خِلَالَ شَهْرَيْنِ فَقَطْ؟',
        options: [
          { optionKey: 'A', optionText: 'تَكَاتُفُ المُعَلِّمِ وَالأَهَالِي وَالطُّلَّابِ وَشَغَفُ الأَطْفَالِ بِالقِرَاءَةِ' },
          { optionKey: 'B', optionText: 'إِلْزَامُ الأَطْفَالِ بِشِرَاءِ الكُتُبِ بِأَسْعَارٍ مُرْتَفِعَةٍ' },
          { optionKey: 'C', optionText: 'وُجُودُ عَشَرَاتِ المَكْتَبَاتِ الأُخْرَى فِي القَرْيَةِ' },
          { optionKey: 'D', optionText: 'عَدَمُ اهْتِمَامِ الطُّلَّابِ بِالأَنْشِطَةِ المَدْرَسِيَّةِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'يبرز النص شراكة المجتمع المحلي (الأستاذ والأهالي والطلاب) مع شغف الأطفال بالقراءة.',
      },
    ],
  },
  {
    passageCode: 'MSR-P-46-02',
    titleAr: 'كَيْفَ تَتَكَيَّفُ الإِبِلُ مَعَ الصَّحْرَاءِ؟',
    gradeBand: '4-6',
    frameworkTag: 'NAFS',
    genreAr: 'نَصٌّ مَعْلُومَاتِيٌّ عِلْمِيٌّ',
    calibratedScale: 198,
    passageTextAr:
      'تُعَدُّ الإِبِلُ مِنْ أَعْجَبِ الكَائِنَاتِ قُدْرَةً عَلَى العَيْشِ فِي البِيئَةِ الصَّحْرَاوِيَّةِ القَاسِيَةِ.\n' +
      'يَظُنُّ بَعْضُ النَّاسِ أَنَّ سَنَامَ الجَمَلِ مَخْزَنٌ لِلْمَاءِ، وَالحَقِيقَةُ العِلْمِيَّةُ أَنَّهُ يَحْتَوِي عَلَى دُهُونٍ يَسْتَمِدُّ مِنْهَا الجَمَلُ الطَّاقَةَ عِنْدَ نُدْرَةِ الطَّعَامِ.\n' +
      'كَمَا أَنَّ لِلإِبِلِ أَهْدَابًا طَوِيلَةً كَثِيفَةً تَحْمِي عُيُونَهَا مِنَ الرِّمَالِ المُتَطَايِرَةِ، وَخُفَّيْنِ عَرِيضَيْنِ يَمْنَعَانِ غَوْصَ أَقْدَامِهَا فِي الرِّمَالِ النَّاعِمَةِ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 193,
        questionText: 'مَا المَعْلُومَةُ العِلْمِيَّةُ الصَّحِيحَةُ عَنْ سَنَامِ الجَمَلِ كَمَا وَرَدَتْ فِي النَّصِّ؟',
        options: [
          { optionKey: 'A', optionText: 'يَخْزُنُ دُهُونًا يَسْتَمِدُّ مِنْهَا الطَّاقَةَ عِنْدَ نُدْرَةِ الطَّعَامِ' },
          { optionKey: 'B', optionText: 'يَمْتَلِئُ بِالمَاءِ العَذْبِ طَوَالَ الصَّيْفِ' },
          { optionKey: 'C', optionText: 'يُسَاعِدُ الجَمَلَ عَلَى السِّبَاحَةِ فِي الأَنْهَارِ' },
          { optionKey: 'D', optionText: 'يَحْمِي عُيُونَ الجَمَلِ مِنَ الرِّيَاحِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'يصحّح النص الاعتقاد الشائع ويؤكد أن السنام يحتوي على دهون لإنتاج الطاقة.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 199,
        questionText: 'مَا ضِدُّ كَلِمَةِ «نُدْرَةِ» فِي عِبَارَةِ «عِنْدَ نُدْرَةِ الطَّعَامِ»؟',
        options: [
          { optionKey: 'A', optionText: 'قِلَّةِ' },
          { optionKey: 'B', optionText: 'وَفْرَةِ' },
          { optionKey: 'C', optionText: 'سُرْعَةِ' },
          { optionKey: 'D', optionText: 'بُرُودَةِ' },
        ],
        correctOptionKey: 'B',
        explanationAr: 'الندرة تعني القلة الشديدة، وضدها الوفرة والكثرة.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 204,
        questionText: 'لِمَاذَا بَدَأَ الكَاتِبُ الفِقْرَةَ الثَّانِيَةَ بِذِكْرِ مَا يَظُنُّهُ بَعْضُ النَّاسِ؟',
        options: [
          { optionKey: 'A', optionText: 'لِتَصْحِيحِ اعْتِقَادٍ شَائِعٍ غَيْرِ دَقِيقٍ بِمَعْلُومَةٍ عِلْمِيَّةٍ مَوْثُوقَةٍ' },
          { optionKey: 'B', optionText: 'لِإِثْبَاتِ أَنَّ الإِبِلَ لَا تَحْتَاجُ إِلَى المَاءِ إِطْلَاقًا' },
          { optionKey: 'C', optionText: 'لِلمُقَارَنَةِ بَيْنَ الجَمَلِ وَالأَسَدِ فِي الغَابَةِ' },
          { optionKey: 'D', optionText: 'لِلدَّعْوَةِ إِلَى تَرْكِ الحَيَاةِ فِي الصَّحْرَاءِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'وظّف الكاتب أسلوب عرض الظن الشائع ثم استدراكه بالحقيقة العلمية لترسيخ الفهم.',
      },
    ],
  },

  // -------------------- Stage 3: Grades 7-9 (Grammatical Tashkeel, Early PISA / NAFS) --------------------
  {
    passageCode: 'MSR-P-79-01',
    titleAr: 'المُدُنُ الذَّكِيَّةُ وَتَرْشِيدُ اسْتِهْلَاكِ المِيَاهِ',
    gradeBand: '7-9',
    frameworkTag: 'PISA',
    genreAr: 'مَقَالٌ مَعْلُومَاتِيٌّ تَحْلِيلِيٌّ',
    calibratedScale: 214,
    passageTextAr:
      'تُوَاجِهُ المُدُنُ الحَدِيثَةُ تَحَدِّيًا مُتَزَايِدًا فِي إِدَارَةِ مَوَارِدِ المِيَاهِ العَذْبَةِ نَتِيجَةَ النُّمُوِّ السُّكَّانِيِّ وَالتَّغَيُّرَاتِ المُنَاخِيَّةِ.\n' +
      'وَلِمُوَاجَهَةِ هَذَا التَّحَدِّي، اعْتَمَدَتْ كَثِيرٌ مِنَ المُدُنِ الذَّكِيَّةِ عَلَى شَبَكَاتٍ مِنَ المُسْتَشْعِرَاتِ الرَّقْمِيَّةِ المَزْرُوعَةِ دَاخِلَ أَنَابِيبِ التَّوْزِيعِ؛ فَهِيَ تَرْصُدُ التَّسَرُّبَاتِ الدَّقِيقَةَ فَوْرَ حُدُوثِهَا وَتُرْسِلُ إِشْعَارًا مُبَاشِرًا لِفِرَقِ الصِّيَانَةِ قَبْلَ أَنْ تَتَفَاقَمَ الخَسَائِرُ.\n' +
      'وَغَيْرَ خَافٍ أَنَّ التِّقْنِيَةَ وَحْدَهَا لَا تَكْفِي مَا لَمْ تَقْتَرِنْ بِوَعْيٍ مُجْتَمَعِيٍّ يُحَوِّلُ تَرْشِيدَ المِيَاهِ إِلَى سُلُوكٍ يَوْمِيٍّ مُسْتَدَامٍ دَاخِلَ المَنَازِلِ وَالمَدَارِسِ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 209,
        questionText: 'مَا الوَظِيفَةُ الأَسَاسِيَّةُ لِلْمُسْتَشْعِرَاتِ الرَّقْمِيَّةِ فِي شَبَكَاتِ المِيَاهِ الذَّكِيَّةِ؟',
        options: [
          { optionKey: 'A', optionText: 'رَصْدُ التَّسَرُّبَاتِ الدَّقِيقَةِ فَوْرًا وَإِشْعَارُ فِرَقِ الصِّيَانَةِ مُبَكِّرًا' },
          { optionKey: 'B', optionText: 'زِيَادَةُ ضَغْطِ المِيَاهِ فِي المَنَازِلِ لِتَعْوِيضِ الفَاقِدِ' },
          { optionKey: 'C', optionText: 'اسْتِخْرَاجُ المِيَاهِ الجَوْفِيَّةِ مِنَ الآبَارِ العَمِيقَةِ' },
          { optionKey: 'D', optionText: 'إِلْغَاءُ الحَاجَةِ إِلَى فِرَقِ الصِّيَانَةِ البَشَرِيَّةِ تَمَامًا' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أوضح النص أن المستشعرات ترصد التسربات فور حدوثها وترسل إشعارًا مباشرًا لفرق الصيانة.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 215,
        questionText: 'مَا الدَّلَالَةُ السِّيَاقِيَّةُ لِلْفِعْلِ «تَتَفَاقَمَ» فِي الفِقْرَةِ الثَّانِيَةِ؟',
        options: [
          { optionKey: 'A', optionText: 'تَتَقَلَّصَ وَتَخْتَفِيَ تَدْرِيجِيًّا' },
          { optionKey: 'B', optionText: 'تَشْتَدَّ وَتَزْدَادَ خُطُورَتُهَا وَحَجْمُهَا' },
          { optionKey: 'C', optionText: 'تَتَحَوَّلَ إِلَى مَوَارِدَ جَدِيدَةٍ' },
          { optionKey: 'D', optionText: 'تَتَوَقَّفَ مِنْ تِلْقَاءِ نَفْسِهَا' },
        ],
        correctOptionKey: 'B',
        explanationAr: 'تفاقم الأمر أو الخسائر يعني اشتدّ وعظم ضرره مع مرور الوقت.',
      },
      {
        cognitiveLevel: 'critical_eval',
        calibratedScale: 221,
        questionText: 'أَيُّ العِبَارَاتِ الآتِيَةِ تَعْكِسُ الفِكْرَةَ الحِجَاجِيَّةَ المَرْكَزِيَّةَ الَّتِي خَتَمَ بِهَا الكَاتِبُ مَقَالَهُ؟',
        options: [
          { optionKey: 'A', optionText: 'نَجَاحُ الحُلُولِ التِّقْنِيَّةِ مَرْهُونٌ بِتَكَامُلِهَا مَعَ السُّلُوكِ البَشَرِيِّ الوَاعِي' },
          { optionKey: 'B', optionText: 'الاعْتِمَادُ عَلَى التِّقْنِيَةِ يَجْعَلُ التَّوْعِيَةَ المُجْتَمَعِيَّةَ غَيْرَ ضَرُورِيَّةٍ' },
          { optionKey: 'C', optionText: 'النُّمُوُّ السُّكَّانِيُّ هُوَ السَّبَبُ الوَحِيدُ لِتَسَرُّبِ المِيَاهِ فِي الأَنَابِيبِ' },
          { optionKey: 'D', optionText: 'المُدُنُ الذَّكِيَّةُ لَا تَحْتَاجُ إِلَى خُطَطٍ طَوِيلَةِ المَدَى لِلمِيَاهِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أكّد الكاتب في الخاتمة أن التقنية وحدها لا تكفي دون اقترانها بوعي مجتمعي وسلوك مستدام.',
      },
    ],
  },
  {
    passageCode: 'MSR-P-79-02',
    titleAr: 'بَيْتُ الحِكْمَةِ وَجِسْرُ التَّرْجَمَةِ الحَضَارِيُّ',
    gradeBand: '7-9',
    frameworkTag: 'NAFS',
    genreAr: 'نَصٌّ تَارِيخِيٌّ تَحْلِيلِيٌّ',
    calibratedScale: 220,
    passageTextAr:
      'لَمْ يَكُنْ «بَيْتُ الحِكْمَةِ» فِي بَغْدَادَ مُجَرَّدَ خِزَانَةٍ لِحِفْظِ المَخْطُوطَاتِ، بَلْ كَانَ مُؤَسَّسَةً بَحْثِيَّةً حَيَّةً جَمَعَتِ العُلَمَاءَ وَالمُتَرْجِمِينَ مِنْ ثَقَافَاتٍ مُتَعَدِّدَةٍ.\n' +
      'وَقَدْ تَجَاوَزَتْ حَرَكَةُ التَّرْجَمَةِ فِيهِ النَّقْلَ الحَرْفِيَّ لِلنُّصُوصِ اليُونَانِيَّةِ وَالهِنْدِيَّةِ وَالفَارِسِيَّةِ إِلَى التَّدْقِيقِ العِلْمِيِّ، وَتَصْوِيبِ الأَخْطَاءِ، وَإِضَافَةِ شُرُوحٍ وَمُبْتَكَرَاتٍ أَصِيلَةٍ فِي الرِّيَاضِيَّاتِ وَالطِّبِّ وَالفَلَكِ.\n' +
      'وَبِذَلِكَ أَثْبَتَتِ اللُّغَةُ العَرَبِيَّةُ مَرُونَتَهَا الفَائِقَةَ فِي اسْتِيعَابِ المُصْطَلَحَاتِ العِلْمِيَّةِ وَتَوْلِيدِ مَفَاهِيمَ جَدِيدَةٍ أَثْرَتِ المَعْرِفَةَ الإِنْسَانِيَّةَ لِقُرُونٍ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 215,
        questionText: 'بِمَ تَمَيَّزَ عَمَلُ المُتَرْجِمِينَ وَالعُلَمَاءِ فِي بَيْتِ الحِكْمَةِ عَنِ النَّقْلِ الحَرْفِيِّ؟',
        options: [
          { optionKey: 'A', optionText: 'بِالتَّدْقِيقِ العِلْمِيِّ وَتَصْوِيبِ الأَخْطَاءِ وَإِضَافَةِ ابْتِكَارَاتٍ أَصِيلَةٍ' },
          { optionKey: 'B', optionText: 'بِالاقْتِصَارِ عَلَى نَسْخِ الكُتُبِ الأَدَبِيَّةِ دُونَ غَيْرِهَا' },
          { optionKey: 'C', optionText: 'بِإِخْفَاءِ المَخْطُوطَاتِ عَنِ البَاحِثِينَ وَالطُّلَّابِ' },
          { optionKey: 'D', optionText: 'بِاسْتِبْدَالِ اللُّغَةِ العَرَبِيَّةِ بِلُغَاتٍ أُخْرَى فِي التَّأْلِيفِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'يبيّن النص أن الحركة تجاوزت النقل الحرفي إلى التدقيق والتصويب والإضافة الابتكارية.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 221,
        questionText: 'مَا الدَّلِيلُ الَّذِي يُمْكِنُ اسْتِنْتَاجُهُ مِنَ النَّصِّ حَوْلَ قُدْرَةِ اللُّغَةِ العَرَبِيَّةِ العِلْمِيَّةِ؟',
        options: [
          { optionKey: 'A', optionText: 'أَنَّهَا لُغَةٌ حَيَّةٌ قَادِرَةٌ عَلَى الِاشْتِقَاقِ وَتَوْلِيدِ المُصْطَلَحَاتِ الدَّقِيقَةِ' },
          { optionKey: 'B', optionText: 'أَنَّهَا لُغَةٌ تَقْتَصِرُ عَلَى الشِّعْرِ وَالخَطَابَةِ دُونَ العُلُومِ التَّطْبِيقِيَّةِ' },
          { optionKey: 'C', optionText: 'أَنَّهَا لَا تَتَأَثَّرُ بِالتَّوَاصُلِ الحَضَارِيِّ مَعَ الأُمَمِ الأُخْرَى' },
          { optionKey: 'D', optionText: 'أَنَّ التَّرْجَمَةَ تُضْعِفُ الثَّرْوَةَ اللُّغَوِيَّةَ لِلمُتَحَدِّثِينَ بِهَا' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أبرز النص مرونة العربية في استيعاب المصطلحات العلمية وتوليد مفاهيم جديدة.',
      },
      {
        cognitiveLevel: 'critical_eval',
        calibratedScale: 226,
        questionText: 'مَا الوَظِيفَةُ البَلَاغِيَّةُ لِوَرُودِ التَّعْبِيرِ «جِسْرُ التَّرْجَمَةِ الحَضَارِيُّ» فِي العُنْوَانِ؟',
        options: [
          { optionKey: 'A', optionText: 'تَصْوِيرُ التَّرْجَمَةِ وَسِيلَةَ تَوَاصُلٍ وَتَكَامُلٍ تَصِلُ بَيْنَ الحَضَارَاتِ وَتُنَمِّي المَعْرِفَةَ' },
          { optionKey: 'B', optionText: 'الإِشَارَةُ إِلَى جِسْرٍ مِعْمَارِيٍّ بُنِيَ فَوْقَ نَهْرِ دِجْلَةَ فَقَطْ' },
          { optionKey: 'C', optionText: 'التَّأْكِيدُ عَلَى انْعِزَالِ كُلِّ حَضَارَةٍ بِعُلُومِهَا عَنِ الآخَرِينَ' },
          { optionKey: 'D', optionText: 'التَّقْلِيلُ مِنْ أَهَمِّيَّةِ التَّأْلِيفِ الأَصِيلِ مُقَابِلَ النَّسْخِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'استعارة «الجسر» تجسّد دور الترجمة بوصفها همزة وصل معرفية وحضارية مثمرة.',
      },
    ],
  },

  // -------------------- Stage 4: Grades 10-12 (Precision Tashkeel, Full PISA) --------------------
  {
    passageCode: 'MSR-P-1012-01',
    titleAr: 'القِرَاءَةُ العَمِيقَةُ فِي عَصْرِ التَّشَتُّتِ الرَّقْمِيِّ',
    gradeBand: '10-12',
    frameworkTag: 'PISA',
    genreAr: 'مَقَالٌ جَدَلِيٌّ نَقْدِيٌّ',
    calibratedScale: 234,
    passageTextAr:
      'يَرَى كَثِيرٌ مِنَ البَاحِثِينَ فِي عِلْمِ النَّفْسِ المَعْرِفِيِّ أَنَّ الوَفْرَةَ الهَائِلَةَ لِلْمُحْتَوَى الرَّقْمِيِّ السَّرِيعِ أَعَادَتْ تَشْكِيلَ عَادَاتِ القِرَاءَةِ لَدَى الأَجْيَالِ المُعَاصِرَةِ؛ فَقَدْ مَالَ القَارِئُ إِلَى «المَسْحِ البَصَرِيِّ العَابِرِ» بَحْثًا عَنِ الخُلَاصَةِ الفَوْرِيَّةِ، عَلَى حِسَابِ القِرَاءَةِ المُتَأَنِّيَةِ الَّتِي تَتَطَلَّبُ تَفْكِيكَ الحُجَجِ وَتَتَبُّعَ الخُيُوطِ الفِكْرِيَّةِ المُتَشَابِكَةِ.\n' +
      'وَلَا يَعْنِي هَذَا الرَّأْيُ رَفْضَ الوَسَائِطِ الرَّقْمِيَّةِ ذَاتِهَا؛ فَالْمُشْكِلَةُ لَا تَكْمُنُ فِي الشَّاشَةِ بِقَدْرِ مَا تَكْمُنُ فِي «إِيقَاعِ التَّلَقِّي» المَقْرُونِ بِالتَّنْبِيهَاتِ المُتَلَاحِقَةِ وَالانْتِقَالِ القَسْرِيِّ بَيْنَ الرَّوَابِطِ.\n' +
      'لِذَا يُنَادِي التَّرْبَوِيُّونَ بِبِنَاءِ «ثَقَافَةِ القِرَاءَةِ الثُّنَائِيَّةِ»: قِرَاءَةٍ رَقْمِيَّةٍ رَشِيقَةٍ لِاسْتِكْشَافِ المَعْلُومَاتِ السَّرِيعَةِ، تَتَكَامَلُ مَعَ قِرَاءَةٍ عَمِيقَةٍ خَالِيَةٍ مِنَ المُشَتِّتَاتِ تَصُونُ القُدْرَةَ عَلَى التَّفْكِيرِ النَّقْدِيِّ وَالتَّأَمُّلِ الطَّوِيلِ.',
    questions: [
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 230,
        questionText: 'وِفْقًا لِلنَّصِّ، أَيْنَ تَكْمُنُ الإِشْكَالِيَّةُ الحَقِيقِيَّةُ الَّتِي تُضْعِفُ القِرَاءَةَ العَمِيقَةَ؟',
        options: [
          { optionKey: 'A', optionText: 'فِي إِيقَاعِ التَّلَقِّي المُتَقَطِّعِ المَمْلُوءِ بِالتَّنْبِيهَاتِ وَالتَّشَتُّتِ بَيْنَ الرَّوَابِطِ' },
          { optionKey: 'B', optionText: 'فِي وُجُودِ الشَّاشَاتِ الإِلِكْتُرُونِيَّةِ وَحْدَهَا بِصَرْفِ النَّظَرِ عَنْ طَرِيقَةِ اسْتِخْدَامِهَا' },
          { optionKey: 'C', optionText: 'فِي قِلَّةِ الكُتُبِ المَطْبُوعَةِ وَالمَصَادِرِ المَعْرِفِيَّةِ المُتَاحَةِ اليَوْمَ' },
          { optionKey: 'D', optionText: 'فِي انْخِفَاضِ مُسْتَوَى الذَّكَاءِ الفِطْرِيِّ لَدَى الأَجْيَالِ الحَدِيثَةِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'ميّز الكاتب بوضوح بين الوسيط الرقمي ذاته وبين إيقاع التلقي المتقطع المقترن بالمشتتات.',
      },
      {
        cognitiveLevel: 'vocabulary_context',
        calibratedScale: 235,
        questionText: 'مَاذَا يَقْصِدُ الكَاتِبُ بِمُصْطَلَحِ «المَسْحِ البَصَرِيِّ العَابِرِ» فِي الفِقْرَةِ الأُولَى؟',
        options: [
          { optionKey: 'A', optionText: 'القِرَاءَةُ السَّطْحِيَّةُ السَّرِيعَةُ لِالْتِقَاطِ الكَلِمَاتِ المِفْتَاحِيَّةِ دُونَ تَعَمُّقٍ تَحْلِيلِيٍّ' },
          { optionKey: 'B', optionText: 'تَصْوِيرُ الصَّفَحَاتِ الوَرَقِيَّةِ بِالمَاسِحِ الضَّوْئِيِّ لِحِفْظِهَا' },
          { optionKey: 'C', optionText: 'تَدْقِيقُ الأَخْطَاءِ الإِمْلَائِيَّةِ وَالنَّحْوِيَّةِ بِعِنَايَةٍ فَائِقَةٍ' },
          { optionKey: 'D', optionText: 'إِعَادَةُ قِرَاءَةِ النَّصِّ عِدَّةَ مَرَّاتٍ لِفَهْمِ أَبْعَادِهِ الفَلْسَفِيَّةِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'وضع الكاتب المصطلح في مقابلة مباشرة مع القراءة المتأنية وتفكيك الحجج.',
      },
      {
        cognitiveLevel: 'critical_eval',
        calibratedScale: 241,
        questionText: 'كَيْفَ يُمْكِنُ تَوْصِيفُ مَوْقِفِ الكَاتِبِ مِنَ التَّحَوُّلِ الرَّقْمِيِّ فِي القِرَاءَةِ؟',
        options: [
          { optionKey: 'A', optionText: 'مَوْقِفٌ تَكَامُلِيٌّ مُتَوَازِنٌ يَجْمَعُ بَيْنَ كَفَاءَةِ الرَّقْمِيِّ وَعُمْقِ التَّأَمُّلِيِّ' },
          { optionKey: 'B', optionText: 'مَوْقِفٌ رَافِضٌ قَطْعِيًّا لِأَيِّ نَصٍّ يُقْرَأُ عَبْرَ الوَسَائِطِ الإِلِكْتُرُونِيَّةِ' },
          { optionKey: 'C', optionText: 'مَوْقِفٌ مُتَحَمِّسٌ لِإِلْغَاءِ القِرَاءَةِ الطَّوِيلَةِ وَالاكْتِفَاءِ بِالمُلَخَّصَاتِ' },
          { optionKey: 'D', optionText: 'مَوْقِفٌ مُحَايِدٌ لَا يَرَى أَيَّ أَثَرٍ لِلْمُشَتِّتَاتِ فِي التَّفْكِيرِ النَّقْدِيِّ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'دعا الكاتب في الختام إلى «ثقافة القراءة الثنائية» التي توازن بين الاستكشاف السريع والتعمق النقدي.',
      },
    ],
  },
  {
    passageCode: 'MSR-P-1012-02',
    titleAr: 'اللُّغَةُ العَرَبِيَّةُ بَيْنَ الأَصَالَةِ وَالمُصْطَلَحِ العِلْمِيِّ المُعَاصِرِ',
    gradeBand: '10-12',
    frameworkTag: 'PISA',
    genreAr: 'مَقَالٌ لُغَوِيٌّ فِكْرِيٌّ',
    calibratedScale: 242,
    passageTextAr:
      'تَتَمَيَّزُ اللُّغَةُ العَرَبِيَّةُ بِبِنْيَةٍ صَرْفِيَّةٍ اشْتِقَاقِيَّةٍ فَرِيدَةٍ تُمَكِّنُهَا مِنْ تَوْلِيدِ عَشَرَاتِ المُفْرَدَاتِ مِنْ جَذْرٍ ثُلَاثِيٍّ وَاحِدٍ، وَهُوَ مَا يَمْنَحُهَا طَاقَةً ذَاتِيَّةً لِمُوَاكَبَةِ المُسْتَجَدَّاتِ العِلْمِيَّةِ دُونَ أَنْ تَفْقِدَ هُوِيَّتَهَا البِنَائِيَّةَ.\n' +
      'وَيَرَى عُلَمَاءُ المُصْطَلَحِ أَنَّ التَّحَدِّيَ الحَقِيقِيَّ اليَوْمَ لَا يَتَمَثَّلُ فِي عَجْزِ اللُّغَةِ عَنِ التَّعْبِيرِ، بَلْ فِي تَعَدُّدِ الاجْتِهَادَاتِ التَّرْجَمِيَّةِ بَيْنَ المَجَامِعِ وَالمُؤَسَّسَاتِ، مِمَّا يُؤَدِّي أَحْيَانًا إِلَى ظُهُورِ أَكْثَرَ مِنْ مُقَابِلٍ عَرَبِيٍّ لِلْمُصْطَلَحِ الأَجْنَبِيِّ الوَاحِدِ.\n' +
      'وَمِنْ هُنَا تَبْرُزُ أَهَمِّيَّةُ التَّوْحِيدِ المُصْطَلَحِيِّ وَالاسْتِعْمَالِ المَيْدَانِيِّ فِي الجَامِعَاتِ وَمَرَاكِزِ البَحْثِ؛ لِأَنَّ المُصْطَلَحَ لَا يَحْيَا بِقَرَارٍ مُعْجَمِيٍّ فَحَسْبُ، بَلْ بِتَدَاوُلِهِ الحَيِّ بَيْنَ المُتَخَصِّصِينَ وَالمُتَعَلِّمِينَ.',
    questions: [
      {
        cognitiveLevel: 'literal',
        calibratedScale: 236,
        questionText: 'مَا السَّبَبُ الرَّئِيسُ الَّذِي ذَكَرَهُ النَّصُّ لِظُهُورِ أَكْثَرَ مِنْ مُقَابِلٍ عَرَبِيٍّ لِلْمُصْطَلَحِ الوَاحِدِ؟',
        options: [
          { optionKey: 'A', optionText: 'تَعَدُّدُ الاجْتِهَادَاتِ التَّرْجَمِيَّةِ بَيْنَ المَجَامِعِ وَالمُؤَسَّسَاتِ وَغِيَابُ التَّوْحِيدِ' },
          { optionKey: 'B', optionText: 'عَجْزُ البِنْيَةِ الصَّرْفِيَّةِ العَرَبِيَّةِ عَنِ الِاشْتِقَاقِ وَالتَّوْلِيدِ' },
          { optionKey: 'C', optionText: 'قِلَّةُ الجُذُورِ الثُّلَاثِيَّةِ فِي المَعَاجِمِ العَرَبِيَّةِ الكَلَاسِيكِيَّةِ' },
          { optionKey: 'D', optionText: 'رَفْضُ الجَامِعَاتِ اسْتِخْدَامَ أَيِّ مُصْطَلَحٍ عِلْمِيٍّ حَدِيثٍ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أشار النص صراحةً إلى أن تعدد الاجتهادات بين المجامع والمؤسسات هو سبب تعدد المقابلات.',
      },
      {
        cognitiveLevel: 'inferential',
        calibratedScale: 242,
        questionText: 'مَا الشَّرْطُ الجَوْهَرِيُّ لِنَجَاحِ المُصْطَلَحِ العِلْمِيِّ العَرَبِيِّ وَبَقَائِهِ كَمَا يُفْهَمُ مِنَ الخَاتِمَةِ؟',
        options: [
          { optionKey: 'A', optionText: 'اقْتِرَانُ التَّوْحِيدِ المَجْمَعِيِّ بِالتَّدَاوُلِ الفِعْلِيِّ فِي التَّعْلِيمِ وَالبَحْثِ العِلْمِيِّ' },
          { optionKey: 'B', optionText: 'إِدْرَاجُهُ فِي المَعَاجِمِ الوَرَقِيَّةِ دُونَ اسْتِعْمَالِهِ فِي القَاعَاتِ الدِّرَاسِيَّةِ' },
          { optionKey: 'C', optionText: 'تَرْكُ المُصْطَلَحَاتِ الأَجْنَبِيَّةِ كَمَا هِيَ دُونَ تَعْرِيبٍ أَوْ تَرْجَمَةٍ' },
          { optionKey: 'D', optionText: 'تَغْيِيرُ المُصْطَلَحِ كُلَّ عَامٍ لِمُوَاكَبَةِ التَّطَوُّرِ التِّقْنِيِّ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'أكدت الخاتمة أن حياة المصطلح لا تكتمل بالقرار المعجمي وحده بل بالتداول الحي في الجامعات والبحث.',
      },
      {
        cognitiveLevel: 'critical_eval',
        calibratedScale: 248,
        questionText: 'كَيْفَ بَنَى الكَاتِبُ حُجَّتَهُ عَبْرَ فِقَرَاتِ النَّصِّ الثَّلَاثِ؟',
        options: [
          { optionKey: 'A', optionText: 'بَيَانُ الإِمْكَانَةِ الذَّاتِيَّةِ لِلُّغَةِ ← تَشْخِيصُ الإِشْكَالِ التَّنْظِيمِيِّ ← اقْتِرَاحُ الحَلِّ العَمَلِيِّ' },
          { optionKey: 'B', optionText: 'سَرْدُ قِصَّةٍ شَخْصِيَّةٍ ← نَقْدُ اللُّغَاتِ الأَجْنَبِيَّةِ ← الدَّعْوَةُ إِلَى إِغْلَاقِ المَجَامِعِ' },
          { optionKey: 'C', optionText: 'عَرْضُ إِحْصَاءَاتٍ رَقْمِيَّةٍ ← تَفْنِيدُ عِلْمِ الصَّرْفِ ← تَلْخِيصُ تَارِيخِ الشِّعْرِ' },
          { optionKey: 'D', optionText: 'تَعْرِيفُ التَّرْجَمَةِ الحَرْفِيَّةِ ← تَأْيِيدُ تَعَدُّدِ المُصْطَلَحَاتِ ← رَفْضُ التَّوْحِيدِ' },
        ],
        correctOptionKey: 'A',
        explanationAr: 'تدرّج بناء المقال منطقيًا من الإمكانات الصرفية (ف1) إلى تشخيص تعدد الاجتهادات (ف2) فالحل التوحيدي والميداني (ف3).',
      },
    ],
  },
];

// ============================================================================
// Skill Resolver & Idempotent Library Seeder
// ============================================================================

async function resolveReadingSkillIdForBand(gradeBand: MasarStageKey): Promise<number> {
  const bandTargetGrade: Record<MasarStageKey, number> = {
    '1-3': 2,
    '4-6': 5,
    '7-9': 8,
    '10-12': 11,
  };
  const targetGrade = bandTargetGrade[gradeBand] ?? 5;

  const rdSkills = await db
    .select({
      id: skills.id,
      minGrade: skills.minGrade,
      maxGrade: skills.maxGrade,
    })
    .from(skills)
    .innerJoin(subjects, eq(subjects.id, skills.subjectId))
    .where(eq(subjects.code, 'RD'))
    .orderBy(asc(skills.minGrade), asc(skills.id));

  if (rdSkills.length === 0) {
    const [anySkill] = await db.select({ id: skills.id }).from(skills).orderBy(asc(skills.id)).limit(1);
    if (!anySkill) {
      throw new Error('لا توجد مهارات قراءة متاحة في قاعدة البيانات لربط أسئلة النص بها.');
    }
    return anySkill.id;
  }

  // Prefer an RD skill whose developmental span covers targetGrade
  const exact = rdSkills.find((s) => s.minGrade <= targetGrade && s.maxGrade >= targetGrade);
  if (exact) return exact.id;

  // Fallback to closest RD skill by midpoint
  const sorted = [...rdSkills].sort((a, b) => {
    const midA = (a.minGrade + a.maxGrade) / 2;
    const midB = (b.minGrade + b.maxGrade) / 2;
    return Math.abs(midA - targetGrade) - Math.abs(midB - targetGrade);
  });
  return sorted[0].id;
}

function difficultyLevelFromCognitive(level: MasarPassageCognitiveLevel): number {
  if (level === 'literal') return 1;
  if (level === 'vocabulary_context') return 2;
  if (level === 'inferential') return 3;
  return 4;
}

let seedPromise: Promise<void> | null = null;

export async function ensureBuiltInMasarPassagesSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const existing = await db
        .select({ passageCode: masarReadingPassages.passageCode })
        .from(masarReadingPassages)
        .where(eq(masarReadingPassages.isSystemSeeded, true));

      const existingSet = new Set(existing.map((r) => r.passageCode));
      const missing = BUILT_IN_MASAR_PASSAGES.filter((p) => !existingSet.has(p.passageCode));
      if (missing.length === 0) return;

      for (const seed of missing) {
        const skillId = await resolveReadingSkillIdForBand(seed.gradeBand);
        const wordCount = countMasarArabicWords(seed.passageTextAr);

        const [createdPassage] = await db
          .insert(masarReadingPassages)
          .values({
            organizationId: null,
            passageCode: seed.passageCode,
            titleAr: seed.titleAr,
            gradeBand: seed.gradeBand,
            frameworkTag: seed.frameworkTag,
            genreAr: seed.genreAr,
            passageTextAr: seed.passageTextAr,
            wordCount,
            calibratedScale: seed.calibratedScale,
            isPublished: true,
            isSystemSeeded: true,
          })
          .onConflictDoNothing({ target: masarReadingPassages.passageCode })
          .returning();

        if (!createdPassage) continue;

        for (let idx = 0; idx < seed.questions.length; idx += 1) {
          const q = seed.questions[idx];
          const [createdQ] = await db
            .insert(questions)
            .values({
              skillId,
              organizationId: null,
              questionType: 'mcq',
              questionText: q.questionText,
              difficultyLevel: difficultyLevelFromCognitive(q.cognitiveLevel),
              gradeBand: seed.gradeBand,
              explanation: q.explanationAr || 'إجابة مرتبطة بنص الفهم القرائي في مسار.',
              answerKeyJson: {
                correctOptionKey: q.correctOptionKey,
                explanationAr: q.explanationAr,
                passageCode: seed.passageCode,
              },
              reviewStatus: 'approved',
              publishStatus: 'published',
            })
            .returning();

          if (q.options.length > 0) {
            await db.insert(questionOptions).values(
              q.options.map((opt, optIdx) => ({
                questionId: createdQ.id,
                optionKey: opt.optionKey,
                optionText: opt.optionText,
                isCorrect: opt.optionKey === q.correctOptionKey,
                feedbackText: opt.optionKey === q.correctOptionKey ? q.explanationAr : null,
                sortOrder: optIdx + 1,
              }))
            );
          }

          await db.insert(masarReadingPassageItems).values({
            passageId: createdPassage.id,
            questionId: createdQ.id,
            itemOrder: idx + 1,
            cognitiveLevel: q.cognitiveLevel,
            calibratedScale: q.calibratedScale,
          });
        }
      }
    })().catch((err) => {
      // Reset promise on transient error so future calls can retry
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

// ============================================================================
// CAT Engine Integration Helpers (Testlet Sequencing & Isolation)
// ============================================================================

export async function getPassageBoundQuestionIdSet(): Promise<Set<number>> {
  await ensureBuiltInMasarPassagesSeeded();
  const rows = await db
    .select({ questionId: masarReadingPassageItems.questionId })
    .from(masarReadingPassageItems);
  return new Set(rows.map((r) => r.questionId));
}

export async function hydratePassageContextForAttemptItem(params: {
  passageId: number | null;
  questionId: number;
}): Promise<MasarServedPassageContextDto | undefined> {
  if (!params.passageId) return undefined;

  const [[passage], items] = await Promise.all([
    db
      .select()
      .from(masarReadingPassages)
      .where(eq(masarReadingPassages.id, params.passageId))
      .limit(1),
    db
      .select()
      .from(masarReadingPassageItems)
      .where(eq(masarReadingPassageItems.passageId, params.passageId))
      .orderBy(asc(masarReadingPassageItems.itemOrder)),
  ]);

  if (!passage || items.length === 0) return undefined;

  const currentItemIndex = items.findIndex((it) => it.questionId === params.questionId);
  const currentItem = currentItemIndex >= 0 ? items[currentItemIndex] : items[0];
  const cog = (currentItem.cognitiveLevel as MasarPassageCognitiveLevel) || 'literal';

  return {
    passageId: passage.id,
    passageCode: passage.passageCode,
    titleAr: passage.titleAr,
    gradeBand: passage.gradeBand as MasarStageKey,
    frameworkTag: (passage.frameworkTag as MasarPassageFrameworkTag) || 'PIRLS',
    genreAr: passage.genreAr,
    passageTextAr: passage.passageTextAr,
    wordCount: passage.wordCount,
    bundleIndex: currentItemIndex >= 0 ? currentItemIndex + 1 : 1,
    bundleTotal: items.length,
    cognitiveLevel: cog,
    cognitiveLevelLabelAr: MASAR_PASSAGE_COGNITIVE_LABELS[cog]?.labelAr ?? 'فهم قرائي',
  };
}

export interface SelectedPassageTestletItem {
  passageId: number;
  passageItemOrder: number;
  questionId: number;
  skillId: number;
  calibratedScale: number;
  domainCode: MasarDomainCode;
}

/**
 * Selects the next question from an extended PIRLS/PISA reading passage when:
 * 1) The student is mid-way through an active reading passage testlet -> serves the next sequential item.
 * 2) Reading is the next blueprint priority domain, the student completed initial warm-up (>=2 items),
 *    has >=3 slots remaining, and an age-appropriate unseen published passage exists -> starts a new testlet.
 */
export async function selectNextMasarPassageItemForAttempt(params: {
  attemptRow: typeof masarAttempts.$inferSelect;
  existingItems: Array<typeof masarAttemptItems.$inferSelect>;
  seenQuestionIds: Set<number>;
  envelope: MasarGradeEnvelope;
  targetTheta: number;
  orderedDomains: MasarDomainCode[];
}): Promise<SelectedPassageTestletItem | null> {
  await ensureBuiltInMasarPassagesSeeded();

  const { attemptRow, existingItems, seenQuestionIds, envelope, targetTheta, orderedDomains } = params;
  const remainingSlots = attemptRow.targetQuestionCount - existingItems.length;
  if (remainingSlots <= 0) return null;

  // Case 1: Continue an active reading passage testlet seamlessly
  const lastItem = existingItems[existingItems.length - 1];
  if (lastItem?.passageId) {
    const bundleItems = await db
      .select({
        passageId: masarReadingPassageItems.passageId,
        questionId: masarReadingPassageItems.questionId,
        itemOrder: masarReadingPassageItems.itemOrder,
        calibratedScale: masarReadingPassageItems.calibratedScale,
        skillId: questions.skillId,
      })
      .from(masarReadingPassageItems)
      .innerJoin(questions, eq(questions.id, masarReadingPassageItems.questionId))
      .where(eq(masarReadingPassageItems.passageId, lastItem.passageId))
      .orderBy(asc(masarReadingPassageItems.itemOrder));

    const nextUnseenInBundle = bundleItems.find((b) => !seenQuestionIds.has(b.questionId));
    if (nextUnseenInBundle) {
      return {
        passageId: nextUnseenInBundle.passageId,
        passageItemOrder: nextUnseenInBundle.itemOrder,
        questionId: nextUnseenInBundle.questionId,
        skillId: nextUnseenInBundle.skillId,
        calibratedScale: nextUnseenInBundle.calibratedScale,
        domainCode: 'reading',
      };
    }
  }

  // Case 2: Start a new PIRLS / PISA reading passage testlet when Reading is prioritized
  if (orderedDomains[0] !== 'reading') return null;
  const nextOrder = existingItems.length + 1;
  if (nextOrder < 3 || remainingSlots < 3) return null;

  // Limit to at most 2 passages per attempt with spacing so the exam stays dynamic
  const usedPassagesInAttempt = new Set(
    existingItems.map((it) => it.passageId).filter((pid): pid is number => pid !== null)
  );
  if (usedPassagesInAttempt.size >= 2) return null;

  const lastPassageIndex = [...existingItems]
    .map((it, idx) => (it.passageId !== null ? idx : -1))
    .reduce((max, cur) => Math.max(max, cur), -1);
  if (lastPassageIndex >= 0 && existingItems.length - 1 - lastPassageIndex < 4) {
    return null;
  }

  // Query published passages visible to this school (global library + school custom)
  const candidatePassages = await db
    .select()
    .from(masarReadingPassages)
    .where(
      and(
        eq(masarReadingPassages.isPublished, true),
        or(
          isNull(masarReadingPassages.organizationId),
          eq(masarReadingPassages.organizationId, attemptRow.organizationId)
        ),
        inArray(masarReadingPassages.gradeBand, envelope.hardAllowedGradeBands)
      )
    );

  if (candidatePassages.length === 0) return null;

  const candidateIds = candidatePassages.map((p) => p.id);
  const allBundleRows = await db
    .select({
      passageId: masarReadingPassageItems.passageId,
      questionId: masarReadingPassageItems.questionId,
      itemOrder: masarReadingPassageItems.itemOrder,
      calibratedScale: masarReadingPassageItems.calibratedScale,
      skillId: questions.skillId,
    })
    .from(masarReadingPassageItems)
    .innerJoin(questions, eq(questions.id, masarReadingPassageItems.questionId))
    .where(inArray(masarReadingPassageItems.passageId, candidateIds))
    .orderBy(asc(masarReadingPassageItems.itemOrder));

  const itemsByPassage = new Map<number, typeof allBundleRows>();
  for (const row of allBundleRows) {
    const list = itemsByPassage.get(row.passageId) ?? [];
    list.push(row);
    itemsByPassage.set(row.passageId, list);
  }

  // Filter to passages that fit remainingSlots, have >= 2 unseen items, and haven't been partially seen
  const eligiblePassages = candidatePassages
    .map((p) => {
      const items = itemsByPassage.get(p.id) ?? [];
      const unseenItems = items.filter((it) => !seenQuestionIds.has(it.questionId));
      const allUnseen = items.length >= 2 && unseenItems.length === items.length;
      const fitsRemaining = items.length <= remainingSlots;
      const inPrimaryBand = envelope.primaryGradeBands.includes(p.gradeBand);
      // Prefer school-custom passages slightly when equally calibrated, and strongly prefer primary grade band
      const dist =
        Math.abs(p.calibratedScale - targetTheta) +
        (inPrimaryBand ? 0 : 18) +
        (p.organizationId === attemptRow.organizationId ? -2 : 0);
      return { passage: p, items, allUnseen, fitsRemaining, dist };
    })
    .filter((entry) => entry.allUnseen && entry.fitsRemaining)
    .sort((a, b) => a.dist - b.dist);

  if (eligiblePassages.length === 0) return null;

  const chosen = eligiblePassages[0];
  const firstItem = chosen.items[0];
  return {
    passageId: chosen.passage.id,
    passageItemOrder: firstItem.itemOrder,
    questionId: firstItem.questionId,
    skillId: firstItem.skillId,
    calibratedScale: firstItem.calibratedScale,
    domainCode: 'reading',
  };
}

// ============================================================================
// Admin & Academic Supervisor Passage Library CRUD + Clone
// ============================================================================

export interface MasarPassageWriteInput {
  titleAr: string;
  gradeBand: MasarStageKey;
  frameworkTag: MasarPassageFrameworkTag;
  genreAr: string;
  passageTextAr: string;
  calibratedScale: number;
  isPublished: boolean;
  isGlobalLibrary?: boolean;
  questions: Array<{
    questionId?: number;
    cognitiveLevel: MasarPassageCognitiveLevel;
    calibratedScale: number;
    questionText: string;
    options: Array<{ optionKey: string; optionText: string }>;
    correctOptionKey: string;
    explanationAr?: string;
  }>;
}

function canActorEditPassage(params: {
  actorRole: UserRole;
  organizationId: number;
  passageOrgId: number | null;
}): boolean {
  if (params.actorRole === 'platform_super_admin') return true;
  if (params.actorRole === 'organization_admin' || params.actorRole === 'academic_supervisor') {
    return params.passageOrgId !== null && params.passageOrgId === params.organizationId;
  }
  return false;
}

async function hydratePassageAdminDtos(params: {
  passageRows: Array<typeof masarReadingPassages.$inferSelect>;
  actorRole: UserRole;
  organizationId: number;
}): Promise<MasarReadingPassageAdminDto[]> {
  if (params.passageRows.length === 0) return [];

  const passageIds = params.passageRows.map((p) => p.id);
  const itemRows = await db
    .select({
      id: masarReadingPassageItems.id,
      passageId: masarReadingPassageItems.passageId,
      questionId: masarReadingPassageItems.questionId,
      itemOrder: masarReadingPassageItems.itemOrder,
      cognitiveLevel: masarReadingPassageItems.cognitiveLevel,
      calibratedScale: masarReadingPassageItems.calibratedScale,
      questionText: questions.questionText,
      answerKeyJson: questions.answerKeyJson,
    })
    .from(masarReadingPassageItems)
    .innerJoin(questions, eq(questions.id, masarReadingPassageItems.questionId))
    .where(inArray(masarReadingPassageItems.passageId, passageIds))
    .orderBy(asc(masarReadingPassageItems.itemOrder));

  const qIds = itemRows.map((r) => r.questionId);
  const optRows =
    qIds.length > 0
      ? await db
          .select({
            questionId: questionOptions.questionId,
            optionKey: questionOptions.optionKey,
            optionText: questionOptions.optionText,
            isCorrect: questionOptions.isCorrect,
            sortOrder: questionOptions.sortOrder,
          })
          .from(questionOptions)
          .where(inArray(questionOptions.questionId, qIds))
          .orderBy(asc(questionOptions.sortOrder))
      : [];

  const optsByQ = new Map<number, typeof optRows>();
  for (const o of optRows) {
    const list = optsByQ.get(o.questionId) ?? [];
    list.push(o);
    optsByQ.set(o.questionId, list);
  }

  const itemsByPassage = new Map<number, MasarPassageQuestionAdminDto[]>();
  for (const row of itemRows) {
    const opts = optsByQ.get(row.questionId) ?? [];
    const ak = (row.answerKeyJson ?? {}) as { correctOptionKey?: string; explanationAr?: string };
    const correctOpt = opts.find((o) => o.isCorrect);
    const cog = (row.cognitiveLevel as MasarPassageCognitiveLevel) || 'literal';
    const dto: MasarPassageQuestionAdminDto = {
      id: row.id,
      questionId: row.questionId,
      itemOrder: row.itemOrder,
      cognitiveLevel: cog,
      cognitiveLevelLabelAr: MASAR_PASSAGE_COGNITIVE_LABELS[cog]?.shortAr ?? cog,
      calibratedScale: row.calibratedScale,
      questionText: row.questionText,
      options: opts.map((o) => ({ optionKey: o.optionKey, optionText: o.optionText })),
      correctOptionKey: correctOpt?.optionKey ?? ak.correctOptionKey ?? 'A',
      explanationAr: ak.explanationAr ?? '',
    };
    const list = itemsByPassage.get(row.passageId) ?? [];
    list.push(dto);
    itemsByPassage.set(row.passageId, list);
  }

  return params.passageRows.map((p) => ({
    id: p.id,
    organizationId: p.organizationId,
    scope: p.organizationId === null ? 'platform_library' : 'school_custom',
    canEdit: canActorEditPassage({
      actorRole: params.actorRole,
      organizationId: params.organizationId,
      passageOrgId: p.organizationId,
    }),
    passageCode: p.passageCode,
    titleAr: p.titleAr,
    gradeBand: p.gradeBand as MasarStageKey,
    frameworkTag: (p.frameworkTag as MasarPassageFrameworkTag) || 'PIRLS',
    genreAr: p.genreAr,
    passageTextAr: p.passageTextAr,
    wordCount: p.wordCount,
    calibratedScale: p.calibratedScale,
    isPublished: p.isPublished,
    isSystemSeeded: p.isSystemSeeded,
    questions: itemsByPassage.get(p.id) ?? [],
    updatedAt: p.updatedAt.toISOString(),
  }));
}

export async function listMasarReadingPassages(params: {
  organizationId: number;
  actorRole: UserRole;
  gradeBand?: MasarStageKey | 'all';
  frameworkTag?: MasarPassageFrameworkTag | 'all';
}): Promise<MasarReadingPassageAdminDto[]> {
  await ensureBuiltInMasarPassagesSeeded();

  const conditions = [
    or(
      isNull(masarReadingPassages.organizationId),
      eq(masarReadingPassages.organizationId, params.organizationId)
    ),
  ];

  if (params.gradeBand && params.gradeBand !== 'all') {
    conditions.push(eq(masarReadingPassages.gradeBand, params.gradeBand));
  }
  if (params.frameworkTag && params.frameworkTag !== 'all') {
    conditions.push(eq(masarReadingPassages.frameworkTag, params.frameworkTag));
  }

  const rows = await db
    .select()
    .from(masarReadingPassages)
    .where(and(...conditions))
    .orderBy(
      asc(masarReadingPassages.gradeBand),
      desc(masarReadingPassages.organizationId),
      desc(masarReadingPassages.updatedAt)
    );

  return hydratePassageAdminDtos({
    passageRows: rows,
    actorRole: params.actorRole,
    organizationId: params.organizationId,
  });
}

export async function createMasarReadingPassage(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  input: MasarPassageWriteInput;
  ipAddress?: string | null;
}): Promise<MasarReadingPassageAdminDto> {
  await ensureBuiltInMasarPassagesSeeded();

  const targetOrgId =
    params.actorRole === 'platform_super_admin' && params.input.isGlobalLibrary
      ? null
      : params.organizationId;

  const skillId = await resolveReadingSkillIdForBand(params.input.gradeBand);
  const wordCount = countMasarArabicWords(params.input.passageTextAr);
  const clampedScale = Math.max(
    MASAR_SCALE_MIN,
    Math.min(MASAR_SCALE_MAX, Math.round(params.input.calibratedScale))
  );
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const passageCode = `${targetOrgId ? `ORG${targetOrgId}` : 'MSR'}-P-${params.input.gradeBand.replace('-', '')}-${suffix}`;

  const [createdPassage] = await db
    .insert(masarReadingPassages)
    .values({
      organizationId: targetOrgId,
      passageCode,
      titleAr: params.input.titleAr.trim(),
      gradeBand: params.input.gradeBand,
      frameworkTag: params.input.frameworkTag,
      genreAr: params.input.genreAr.trim() || 'نص قرائي',
      passageTextAr: params.input.passageTextAr.trim(),
      wordCount,
      calibratedScale: clampedScale,
      isPublished: params.input.isPublished,
      isSystemSeeded: false,
      createdByUserId: params.actorUserId,
      updatedByUserId: params.actorUserId,
    })
    .returning();

  for (let idx = 0; idx < params.input.questions.length; idx += 1) {
    const q = params.input.questions[idx];
    const qScale = Math.max(
      MASAR_SCALE_MIN,
      Math.min(MASAR_SCALE_MAX, Math.round(q.calibratedScale || clampedScale))
    );
    const [createdQ] = await db
      .insert(questions)
      .values({
        skillId,
        organizationId: targetOrgId,
        questionType: 'mcq',
        questionText: q.questionText.trim(),
        difficultyLevel: difficultyLevelFromCognitive(q.cognitiveLevel),
        gradeBand: params.input.gradeBand,
        explanation:
          (q.explanationAr ?? '').trim() || 'إجابة مرتبطة بنص الفهم القرائي في مسار.',
        answerKeyJson: {
          correctOptionKey: q.correctOptionKey,
          explanationAr: (q.explanationAr ?? '').trim(),
          passageCode,
        },
        reviewStatus: 'approved',
        publishStatus: params.input.isPublished ? 'published' : 'draft',
      })
      .returning();

    await db.insert(questionOptions).values(
      q.options.map((opt, optIdx) => ({
        questionId: createdQ.id,
        optionKey: opt.optionKey.trim().toUpperCase(),
        optionText: opt.optionText.trim(),
        isCorrect: opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase(),
        feedbackText:
          opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase()
            ? (q.explanationAr ?? '').trim() || null
            : null,
        sortOrder: optIdx + 1,
      }))
    );

    await db.insert(masarReadingPassageItems).values({
      passageId: createdPassage.id,
      questionId: createdQ.id,
      itemOrder: idx + 1,
      cognitiveLevel: q.cognitiveLevel,
      calibratedScale: qScale,
    });
  }

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.passage.create',
    resourceType: 'masar_reading_passage',
    resourceId: String(createdPassage.id),
    metadataJson: {
      passageCode,
      gradeBand: params.input.gradeBand,
      frameworkTag: params.input.frameworkTag,
      questionsCount: params.input.questions.length,
      scope: targetOrgId === null ? 'platform_library' : 'school_custom',
    },
    ipAddress: params.ipAddress ?? null,
  });

  const [dto] = await hydratePassageAdminDtos({
    passageRows: [createdPassage],
    actorRole: params.actorRole,
    organizationId: params.organizationId,
  });
  return dto;
}

export async function updateMasarReadingPassage(params: {
  organizationId: number;
  passageId: number;
  actorUserId: number;
  actorRole: UserRole;
  input: MasarPassageWriteInput;
  ipAddress?: string | null;
}): Promise<MasarReadingPassageAdminDto> {
  const [existing] = await db
    .select()
    .from(masarReadingPassages)
    .where(eq(masarReadingPassages.id, params.passageId))
    .limit(1);

  if (!existing) {
    throw new Error('NOT_FOUND:نص الفهم القرائي المطلوب غير موجود.');
  }

  if (
    !canActorEditPassage({
      actorRole: params.actorRole,
      organizationId: params.organizationId,
      passageOrgId: existing.organizationId,
    })
  ) {
    throw new Error(
      'FORBIDDEN:لا يمكن تعديل نصوص المكتبة المركزية مباشرة؛ يمكنك نسخ النص وتخصيصه لمدرستك بنقرة واحدة.'
    );
  }

  const skillId = await resolveReadingSkillIdForBand(params.input.gradeBand);
  const wordCount = countMasarArabicWords(params.input.passageTextAr);
  const clampedScale = Math.max(
    MASAR_SCALE_MIN,
    Math.min(MASAR_SCALE_MAX, Math.round(params.input.calibratedScale))
  );

  const [updatedPassage] = await db
    .update(masarReadingPassages)
    .set({
      titleAr: params.input.titleAr.trim(),
      gradeBand: params.input.gradeBand,
      frameworkTag: params.input.frameworkTag,
      genreAr: params.input.genreAr.trim() || 'نص قرائي',
      passageTextAr: params.input.passageTextAr.trim(),
      wordCount,
      calibratedScale: clampedScale,
      isPublished: params.input.isPublished,
      updatedByUserId: params.actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(masarReadingPassages.id, existing.id))
    .returning();

  const existingItems = await db
    .select()
    .from(masarReadingPassageItems)
    .where(eq(masarReadingPassageItems.passageId, existing.id))
    .orderBy(asc(masarReadingPassageItems.itemOrder));

  const existingByQuestionId = new Map(existingItems.map((it) => [it.questionId, it]));
  const keptQuestionIds = new Set<number>();

  // Clear itemOrder uniqueness collisions temporarily by shifting existing item orders if needed
  if (existingItems.length > 0) {
    for (let i = 0; i < existingItems.length; i += 1) {
      await db
        .update(masarReadingPassageItems)
        .set({ itemOrder: 100 + i })
        .where(eq(masarReadingPassageItems.id, existingItems[i].id));
    }
  }

  for (let idx = 0; idx < params.input.questions.length; idx += 1) {
    const q = params.input.questions[idx];
    const qScale = Math.max(
      MASAR_SCALE_MIN,
      Math.min(MASAR_SCALE_MAX, Math.round(q.calibratedScale || clampedScale))
    );
    const matchedItem = q.questionId ? existingByQuestionId.get(q.questionId) : undefined;

    if (matchedItem) {
      keptQuestionIds.add(matchedItem.questionId);
      await db
        .update(questions)
        .set({
          skillId,
          questionText: q.questionText.trim(),
          difficultyLevel: difficultyLevelFromCognitive(q.cognitiveLevel),
          gradeBand: params.input.gradeBand,
          explanation:
            (q.explanationAr ?? '').trim() || 'إجابة مرتبطة بنص الفهم القرائي في مسار.',
          answerKeyJson: {
            correctOptionKey: q.correctOptionKey,
            explanationAr: (q.explanationAr ?? '').trim(),
            passageCode: existing.passageCode,
          },
          publishStatus: params.input.isPublished ? 'published' : 'draft',
          updatedAt: new Date(),
        })
        .where(eq(questions.id, matchedItem.questionId));

      await db.delete(questionOptions).where(eq(questionOptions.questionId, matchedItem.questionId));
      await db.insert(questionOptions).values(
        q.options.map((opt, optIdx) => ({
          questionId: matchedItem.questionId,
          optionKey: opt.optionKey.trim().toUpperCase(),
          optionText: opt.optionText.trim(),
          isCorrect: opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase(),
          feedbackText:
            opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase()
              ? (q.explanationAr ?? '').trim() || null
              : null,
          sortOrder: optIdx + 1,
        }))
      );

      await db
        .update(masarReadingPassageItems)
        .set({
          itemOrder: idx + 1,
          cognitiveLevel: q.cognitiveLevel,
          calibratedScale: qScale,
        })
        .where(eq(masarReadingPassageItems.id, matchedItem.id));
    } else {
      const [createdQ] = await db
        .insert(questions)
        .values({
          skillId,
          organizationId: existing.organizationId,
          questionType: 'mcq',
          questionText: q.questionText.trim(),
          difficultyLevel: difficultyLevelFromCognitive(q.cognitiveLevel),
          gradeBand: params.input.gradeBand,
          explanation:
            (q.explanationAr ?? '').trim() || 'إجابة مرتبطة بنص الفهم القرائي في مسار.',
          answerKeyJson: {
            correctOptionKey: q.correctOptionKey,
            explanationAr: (q.explanationAr ?? '').trim(),
            passageCode: existing.passageCode,
          },
          reviewStatus: 'approved',
          publishStatus: params.input.isPublished ? 'published' : 'draft',
        })
        .returning();

      keptQuestionIds.add(createdQ.id);

      await db.insert(questionOptions).values(
        q.options.map((opt, optIdx) => ({
          questionId: createdQ.id,
          optionKey: opt.optionKey.trim().toUpperCase(),
          optionText: opt.optionText.trim(),
          isCorrect: opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase(),
          feedbackText:
            opt.optionKey.trim().toUpperCase() === q.correctOptionKey.trim().toUpperCase()
              ? (q.explanationAr ?? '').trim() || null
              : null,
          sortOrder: optIdx + 1,
        }))
      );

      await db.insert(masarReadingPassageItems).values({
        passageId: existing.id,
        questionId: createdQ.id,
        itemOrder: idx + 1,
        cognitiveLevel: q.cognitiveLevel,
        calibratedScale: qScale,
      });
    }
  }

  // Safely unlink removed items (preserving questions already referenced by past student attempts)
  for (const oldItem of existingItems) {
    if (!keptQuestionIds.has(oldItem.questionId)) {
      await db
        .delete(masarReadingPassageItems)
        .where(eq(masarReadingPassageItems.id, oldItem.id));

      const [usedRef] = await db
        .select({ id: masarAttemptItems.id })
        .from(masarAttemptItems)
        .where(eq(masarAttemptItems.questionId, oldItem.questionId))
        .limit(1);

      if (!usedRef) {
        await db.delete(questions).where(eq(questions.id, oldItem.questionId));
      } else {
        await db
          .update(questions)
          .set({ publishStatus: 'archived', updatedAt: new Date() })
          .where(eq(questions.id, oldItem.questionId));
      }
    }
  }

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.passage.update',
    resourceType: 'masar_reading_passage',
    resourceId: String(existing.id),
    metadataJson: {
      passageCode: existing.passageCode,
      gradeBand: params.input.gradeBand,
      isPublished: params.input.isPublished,
      questionsCount: params.input.questions.length,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const [dto] = await hydratePassageAdminDtos({
    passageRows: [updatedPassage],
    actorRole: params.actorRole,
    organizationId: params.organizationId,
  });
  return dto;
}

export async function cloneMasarReadingPassageToSchool(params: {
  organizationId: number;
  sourcePassageId: number;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<MasarReadingPassageAdminDto> {
  const [source] = await db
    .select()
    .from(masarReadingPassages)
    .where(
      and(
        eq(masarReadingPassages.id, params.sourcePassageId),
        or(
          isNull(masarReadingPassages.organizationId),
          eq(masarReadingPassages.organizationId, params.organizationId)
        )
      )
    )
    .limit(1);

  if (!source) {
    throw new Error('NOT_FOUND:النص المصدر غير موجود.');
  }

  const [hydratedSource] = await hydratePassageAdminDtos({
    passageRows: [source],
    actorRole: params.actorRole,
    organizationId: params.organizationId,
  });

  return createMasarReadingPassage({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    ipAddress: params.ipAddress,
    input: {
      titleAr: `${hydratedSource.titleAr} (نسخة المدرسة)`,
      gradeBand: hydratedSource.gradeBand,
      frameworkTag: hydratedSource.frameworkTag,
      genreAr: hydratedSource.genreAr,
      passageTextAr: hydratedSource.passageTextAr,
      calibratedScale: hydratedSource.calibratedScale,
      isPublished: false,
      isGlobalLibrary: false,
      questions: hydratedSource.questions.map((q) => ({
        cognitiveLevel: q.cognitiveLevel,
        calibratedScale: q.calibratedScale,
        questionText: q.questionText,
        options: q.options,
        correctOptionKey: q.correctOptionKey,
        explanationAr: q.explanationAr,
      })),
    },
  });
}

export async function deleteMasarReadingPassage(params: {
  organizationId: number;
  passageId: number;
  actorUserId: number;
  actorRole: UserRole;
  ipAddress?: string | null;
}): Promise<{ mode: 'deleted' | 'archived'; messageAr: string }> {
  const [existing] = await db
    .select()
    .from(masarReadingPassages)
    .where(eq(masarReadingPassages.id, params.passageId))
    .limit(1);

  if (!existing) {
    throw new Error('NOT_FOUND:نص الفهم القرائي غير موجود.');
  }

  if (
    !canActorEditPassage({
      actorRole: params.actorRole,
      organizationId: params.organizationId,
      passageOrgId: existing.organizationId,
    })
  ) {
    throw new Error('FORBIDDEN:لا تملك صلاحية حذف هذا النص.');
  }

  const linkedItems = await db
    .select({ questionId: masarReadingPassageItems.questionId })
    .from(masarReadingPassageItems)
    .where(eq(masarReadingPassageItems.passageId, existing.id));

  const linkedQIds = linkedItems.map((i) => i.questionId);
  const [usedInAttempt] =
    linkedQIds.length > 0
      ? await db
          .select({ id: masarAttemptItems.id })
          .from(masarAttemptItems)
          .where(
            or(
              eq(masarAttemptItems.passageId, existing.id),
              inArray(masarAttemptItems.questionId, linkedQIds)
            )
          )
          .limit(1)
      : [];

  if (usedInAttempt) {
    await db
      .update(masarReadingPassages)
      .set({
        isPublished: false,
        updatedByUserId: params.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(masarReadingPassages.id, existing.id));

    await db.insert(auditLogs).values({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'masar.passage.archive',
      resourceType: 'masar_reading_passage',
      resourceId: String(existing.id),
      metadataJson: { passageCode: existing.passageCode, reason: 'referenced_in_attempts' },
      ipAddress: params.ipAddress ?? null,
    });

    return {
      mode: 'archived',
      messageAr:
        'تم إلغاء نشر النص وأرشفته حفاظًا على سجلات المحاولات السابقة للطلاب دون فقدان البيانات.',
    };
  }

  await db.delete(masarReadingPassages).where(eq(masarReadingPassages.id, existing.id));
  if (linkedQIds.length > 0) {
    await db.delete(questions).where(inArray(questions.id, linkedQIds));
  }

  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'masar.passage.delete',
    resourceType: 'masar_reading_passage',
    resourceId: String(existing.id),
    metadataJson: { passageCode: existing.passageCode },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    mode: 'deleted',
    messageAr: 'تم حذف نص الفهم القرائي وحزمة أسئلته بنجاح.',
  };
}
