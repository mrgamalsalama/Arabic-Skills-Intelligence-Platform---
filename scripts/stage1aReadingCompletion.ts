import { eq } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import {
  auditLogs,
  questionOptions,
  questionProductionBatches,
  questions,
  skills,
} from '../src/db/schema.ts';
import { evaluateStudentResponse } from '../src/shared/grading.ts';
import { runArabicQuestionQaGate, TARGET_QUESTIONS_PER_SKILL } from '../src/shared/questionBankQa.ts';
import type { ErrorType, GradeBand, QuestionType } from '../src/shared/questions.ts';

interface ScholarQuestionDef {
  skillCode: 'RD-U0-03' | 'RD-U0-04' | 'RD-U0-06' | 'RD-U0-08';
  questionType: QuestionType;
  difficultyLevel: 1 | 2 | 3 | 4;
  gradeBand: GradeBand;
  questionText: string;
  answerKeyJson: Record<string, unknown>;
  explanation: string;
  rationaleCorrect: string;
  expectedErrorType: ErrorType;
  hints: string[];
  expectedTimeSec: number;
  options?: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    distractorErrorType?: ErrorType | null;
    feedbackText: string;
  }>;
}

const RD_UNIT_FOUND0_COMPLETION: ScholarQuestionDef[] = [
  // =========================================================================
  // RD-U0-03: قراءة الحرف المشدد وفك تضعيفه صوتيًا (+15 -> exact 25/25)
  // Needed: 7 mcq, 2 true_false, 2 fill_blank, 2 error_spotting, 2 classification
  // =========================================================================
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'أَيُّ كَلِمَةٍ مِنَ الْكَلِمَاتِ الْآتِيَةِ تَحْتَوِي عَلَى حَرْفٍ مُشَدَّدٍ مَفْتُوحٍ؟',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'في كلمة «دَرَّاجَة» جاءت الراء مشددة بالفتح (رّ = رْ + رَ)، بينما بقية الكلمات خالية من الشدة.',
    rationaleCorrect: 'أحسنت! الراء في «دَرَّاجَة» مشددة مفتوحة.',
    expectedErrorType: 'discrimination_error',
    hints: ['انظر إلى علامة الشدة (ّ) وفوقها الفتحة على أحد الحروف.'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'A', optionText: 'دَرَّاجَة', isCorrect: true, feedbackText: 'صحيح! الراء عليها شدة مع فتحة.' },
      { optionKey: 'B', optionText: 'مَدْرَسَة', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'كلمة «مَدْرَسَة» فيها سكون فقط ولا يوجد بها حرف مشدد.' },
      { optionKey: 'C', optionText: 'قَلَمٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'حروف «قَلَمٌ» متحركة بحركات قصيرة دون تشديد.' },
      { optionKey: 'D', optionText: 'كِتَابٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'كلمة «كِتَابٌ» فيها مد بالألف وليس فيها شدة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'عِنْدَ فَكِّ تَضْعِيفِ حَرْفِ التَّاءِ فِي كَلِمَةِ «سِتَّة»، يَتَكَوَّنُ الْحَرْفُ الْمُشَدَّدُ مِنْ:',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'الحرف المشدد يتكون دائمًا من حرفين متماثلين: الأول ساكن والثاني متحرك بحركة الشدة؛ لذا التاء المشددة بالفتح تُفكّ إلى (تْ + تَ).',
    rationaleCorrect: 'إجابة دقيقة! الشدة تضعيف لحرف ساكن يليه حرف متحرك.',
    expectedErrorType: 'concept_misunderstanding',
    hints: ['تذكّر أن الحرف الأول بعد فك الشدة يكون ساكنًا دائمًا.'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'A', optionText: 'تَاءٍ مَفْتُوحَةٍ ثُمَّ تَاءٍ سَاكِنَةٍ', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'الترتيب معكوس؛ الساكن يأتي أولًا قبل المتحرك.' },
      { optionKey: 'B', optionText: 'تَاءٍ سَاكِنَةٍ ثُمَّ تَاءٍ مَفْتُوحَةٍ', isCorrect: true, feedbackText: 'أحسنت! تّ = تْ + تَ.' },
      { optionKey: 'C', optionText: 'تَاءَيْنِ سَاكِنَتَيْنِ مَعًا', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'لا يجتمع حرفان ساكنان في فك التشديد.' },
      { optionKey: 'D', optionText: 'تَاءٍ مَضْمُومَةٍ ثُمَّ تَاءٍ مَكْسُورَةٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'حركة الشدة في «سِتَّة» هي الفتحة وليس الضمة أو الكسرة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'أَيُّ كَلِمَةٍ مِمَّا يَأْتِي يَظْهَرُ فِيهَا حَرْفٌ مُشَدَّدٌ مَضْمُومٌ؟',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'كلمة «أُحِبُّ» تنتهي بباء مشددة بالضم (بُّ = بْ + بُ)، أما بقية الكلمات فحرفها المشدد مفتوح أو مكسور.',
    rationaleCorrect: 'ممتاز! الباء في «أُحِبُّ» مشددة مضمومة.',
    expectedErrorType: 'discrimination_error',
    hints: ['ابحث عن علامة الشدة وفوقها ضمة (ُّ).'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'A', optionText: 'مُعَلِّمٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'اللام في «مُعَلِّمٌ» مشددة مكسورة لا مضمومة.' },
      { optionKey: 'B', optionText: 'فَلَّاحٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'اللام في «فَلَّاحٌ» مشددة مفتوحة لا مضمومة.' },
      { optionKey: 'C', optionText: 'أُحِبُّ', isCorrect: true, feedbackText: 'صحيح! الباء عليها شدة مع ضمة.' },
      { optionKey: 'D', optionText: 'شَبَّاكٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الباء في «شَبَّاكٌ» مشددة مفتوحة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'كَمْ عَدَدُ الْمَقَاطِعِ الصَّوْتِيَّةِ لِكَلِمَةِ «تُفَّاح» بَعْدَ فَكِّ تَضْعِيفِ الْفَاءِ؟',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'تُحلَّل «تُفَّاح» صوتيًا إلى ثلاثة مقاطع: (تُفْ / فَا / حٌ) لأن الفاء الأولى الساكنة تتصل بالتاء، والثانية مع ألف المد، ثم الحاء.',
    rationaleCorrect: 'رائع! التحليل الصوتي هو: تُفْ / فَا / حٌ (ثلاثة مقاطع).',
    expectedErrorType: 'rule_application',
    hints: ['فُكَّ الفاء إلى (فْ + فَ) ثم اجمع الساكن مع ما قبله والمد مع الممدود.'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'مَقْطَعَانِ صَوْتِيَّانِ', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'نسيت احتساب مقطع الحرف الأخير المستقل.' },
      { optionKey: 'B', optionText: 'ثَلَاثَةُ مَقَاطِعَ صَوْتِيَّةٍ', isCorrect: true, feedbackText: 'صحيح! (تُفْ / فَا / حٌ).' },
      { optionKey: 'C', optionText: 'أَرْبَعَةُ مَقَاطِعَ صَوْتِيَّةٍ', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'لا يُفصل حرف المد (الألف) عن الحرف الممدود (الفاء).' },
      { optionKey: 'D', optionText: 'خَمْسَةُ مَقَاطِعَ صَوْتِيَّةٍ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'السكون والمد لا يشكلان مقاطع مستقلة بمفردهما.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'مَا الْكَلِمَةُ الَّتِي تَضُمُّ حَرْفَيْنِ مُشَدَّدَيْنِ فِي وَقْتٍ وَاحِدٍ؟',
    answerKeyJson: { correctOptionKey: 'D' },
    explanation: 'في كلمة «السُّكَّر» وردت السين مشددة بعد اللام الشمسية، كما وردت الكاف مشددة بالفتح؛ ففيها حرفان مشددان.',
    rationaleCorrect: 'ملاحظة صوتية دقيقة! السين والكاف كلتاهما مشددة.',
    expectedErrorType: 'discrimination_error',
    hints: ['انتبه للشدة بعد اللام الشمسية مع وجود شدة أخرى في وسط الكلمة.'],
    expectedTimeSec: 50,
    options: [
      { optionKey: 'A', optionText: 'الْقِطَّةُ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'اللام هنا قمرية، فلا توجد إلا شدة واحدة على الطاء.' },
      { optionKey: 'B', optionText: 'مُهَذَّبٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'فيها حرف واحد مشدد فقط هو الذال.' },
      { optionKey: 'C', optionText: 'النَّافِذَةُ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'فيها شدة واحدة فقط على النون بعد اللام الشمسية.' },
      { optionKey: 'D', optionText: 'السُّكَّرُ', isCorrect: true, feedbackText: 'صحيح! السين مشددة والكاف مشددة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'كَيْفَ يَتَغَيَّرُ الْمَعْنَى عِنْدَ تَشْدِيدِ الرَّاءِ فِي فِعْلِ «دَرَسَ» لِيُصْبِحَ «دَرَّسَ»؟',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'الفعل «دَرَسَ» يدل على أن الطالب يتعلّم بنفسه، أما «دَرَّسَ» بتشديد الراء فيدل على تعليم الآخرين وتدريسهم.',
    rationaleCorrect: 'أحسنت! الشدة تغيّر النطق والمعنى معًا بدقة.',
    expectedErrorType: 'inference_error',
    hints: ['قارن بين: «دَرَسَ الطَّالِبُ» و«دَرَّسَ الْمُعَلِّمُ».'],
    expectedTimeSec: 50,
    options: [
      { optionKey: 'A', optionText: 'يَتَحَوَّلُ مِنْ تَعَلُّمِ الشَّخْصِ إِلَى تَعْلِيمِ غَيْرِهِ', isCorrect: true, feedbackText: 'دقيق! التشديد هنا يفيد التعدية وتعليم الآخرين.' },
      { optionKey: 'B', optionText: 'يَبْقَى الْمَعْنَى مُتَطَابِقًا دُونَ أَيِّ تَغْيِيرٍ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'إهمال الشدة في القراءة يغيّر معنى الكلمة العربية.' },
      { optionKey: 'C', optionText: 'يَدُلُّ عَلَى نِسْيَانِ الدَّرْسِ وَتَرْكِهِ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'التشديد هنا يفيد التعليم لا النسيان.' },
      { optionKey: 'D', optionText: 'يُصْبِحُ اسْمًا يَدُلُّ عَلَى الْمَكَانِ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'كلا اللفظين فعل ماضٍ وليس اسم مكان.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'mcq',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'أَيُّ كَلِمَةٍ مِنَ الْكَلِمَاتِ الْآتِيَةِ يَقَعُ حَرْفُهَا الْمُشَدَّدُ مَتْبُوعًا بِمَدٍّ بِالْيَاءِ فِي الْمَقْطَعِ نَفْسِهِ؟',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'في «بِطِّيخ» تُفكّ الطاء إلى (طْ + طِ) ثم تتصل الطاء المكسورة بالياء المدية في مقطع واحد (طِي)؛ فالتحليل: بِطْ / طِي / خٌ.',
    rationaleCorrect: 'تحليل صوتي متقدم ومتقن! (بِطْ / طِي / خٌ).',
    expectedErrorType: 'rule_application',
    hints: ['ابحث عن حرف مشدد مكسور يليه حرف ياء مدية ساكنة.'],
    expectedTimeSec: 55,
    options: [
      { optionKey: 'A', optionText: 'طَبَّاخٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الباء المشددة هنا يتبعها مد بالألف لا بالياء.' },
      { optionKey: 'B', optionText: 'صَبُّورَةٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الباء المشددة هنا يتبعها مد بالواو لا بالياء.' },
      { optionKey: 'C', optionText: 'بِطِّيخٌ', isCorrect: true, feedbackText: 'ممتاز! الطاء المشددة المكسورة متبوعة بمد بالياء.' },
      { optionKey: 'D', optionText: 'مُقَصٌّ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الصاد المشددة جاءت في آخر الكلمة دون حرف مد بعدها.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'true_false',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'فِي التَّحْلِيلِ الصَّوْتِيِّ لِكَلِمَةِ «خَيَّاط»، يَنْتَمِي الْحَرْفُ السَّاكِنُ مِنْ فَكِّ الشَّدَّةِ إِلَى الْمَقْطَعِ الْأَوَّلِ مَعَ الْخَاءِ.',
    answerKeyJson: { correctOptionKey: 'true' },
    explanation: 'نعم؛ عند فك الياء المشددة إلى (يْ + يَ) يتصل الحرف الساكن بالخاء التي قبله ليشكّلا مقطعًا ساكنًا (خَيْ / يَا / طٌ).',
    rationaleCorrect: 'صواب! الحرف الساكن يتصل دائمًا بالحرف المتحرك قبله.',
    expectedErrorType: 'rule_application',
    hints: ['تذكّر قاعدة المقطع الساكن: الساكن مع ما قبله.'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'true', optionText: 'صواب', isCorrect: true, feedbackText: 'أحسنت! التحليل الصحيح هو: خَيْ / يَا / طٌ.' },
      { optionKey: 'false', optionText: 'خطأ', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'بل العبارة صحيحة لأن الياء الساكنة تتحد مع الخاء المفتوحة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'true_false',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'يُمْكِنُ أَنْ يَأْتِيَ الْحَرْفُ الْمُشَدَّدُ فِي بِدَايَةِ الْكَلِمَةِ الْعَرَبِيَّةِ أَوَّلَ حَرْفٍ فِيهَا.',
    answerKeyJson: { correctOptionKey: 'false' },
    explanation: 'خطأ؛ لأن الحرف المشدد يبدأ بسكون، والعربية لا تبدأ بساكن أبدًا، لذا يقع الحرف المشدد في وسط الكلمة أو آخرها.',
    rationaleCorrect: 'إجابة ذكية! العربية لا تبدأ بحرف ساكن ولا بحرف مشدد.',
    expectedErrorType: 'concept_misunderstanding',
    hints: ['تذكّر أن الحرف المشدد أوله ساكن، فهل نبدأ الكلام بساكن؟'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'true', optionText: 'صواب', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'لا يمكن نطق حرف مشدد في أول الكلمة لأن أوله ساكن.' },
      { optionKey: 'false', optionText: 'خطأ', isCorrect: true, feedbackText: 'ممتاز! الحرف المشدد لا يقع أول حرف في الكلمة العربية.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'fill_blank',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'أَكْمِلْ فَكَّ تَضْعِيفِ حَرْفِ النُّونِ فِي كَلِمَةِ «جَنَّة» بِكِتَابَةِ الْحَرْفِ السَّاكِنِ مَعَ الْجِيمِ: (....... / نَ / ة).',
    answerKeyJson: { acceptedAnswers: ['جَنْ', 'جن'], strictOrthography: false },
    explanation: 'تُفكّ النون المشددة إلى نون ساكنة ونون مفتوحة، فتتصل النون الساكنة بالجيم لتكوّن المقطع الأول «جَنْ».',
    rationaleCorrect: 'أحسنت! المقطع الأول هو «جَنْ».',
    expectedErrorType: 'rule_application',
    hints: ['اجمع حرف الجيم مع النون الساكنة الأولى.'],
    expectedTimeSec: 40,
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'fill_blank',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'اكْتُبِ الْكَلِمَةَ النَّاتِجَةَ عَنْ دَمْجِ الْمَقَاطِعِ الصَّوْتِيَّةِ الْآتِيَةِ فِي كَلِمَةٍ وَاحِدَةٍ: (مُعَلْ + لِ + مٌ) = .......',
    answerKeyJson: { acceptedAnswers: ['مُعَلِّمٌ', 'مُعَلِّم', 'معلم'], strictOrthography: false },
    explanation: 'عند التقاء لام ساكنة بلام مكسورة (لْ + لِ) تُدغمان في حرف واحد مشدد مكسور، فنكتب «مُعَلِّمٌ».',
    rationaleCorrect: 'ممتاز! دمج اللامين أنتج كلمة «مُعَلِّمٌ».',
    expectedErrorType: 'rule_application',
    hints: ['ادمج اللام الساكنة مع اللام المكسورة في حرف مشدد واحد.'],
    expectedTimeSec: 45,
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'error_spotting',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'حَدِّدِ الْخِيَارَ الَّذِي وَقَعَ فِيهِ خَطَأٌ عِنْدَ تَحْدِيدِ الْحَرْفِ الْمُشَدَّدِ فِي الْكَلِمَةِ:',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'في كلمة «مَخَدَّة» الحرف المشدد هو الدال لا الميم، بينما باقي الخيارات حدّدت الحرف المشدد بدقة.',
    rationaleCorrect: 'صحيح! الحرف المشدد في «مَخَدَّة» هو الدال.',
    expectedErrorType: 'discrimination_error',
    hints: ['انطق كل كلمة ببطء وانتبه للحرف الذي تضغط عليه بصوتك.'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'الْحَرْفُ الْمُشَدَّدُ فِي «دُبٌّ» هُوَ الْبَاءُ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذا صحيح؛ المطلوب اختيار العبارة الخاطئة.' },
      { optionKey: 'B', optionText: 'الْحَرْفُ الْمُشَدَّدُ فِي «أُمِّي» هُوَ الْمِيمُ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذا صحيح؛ الميم مشددة في «أُمِّي».' },
      { optionKey: 'C', optionText: 'الْحَرْفُ الْمُشَدَّدُ فِي «مَخَدَّة» هُوَ الْمِيمُ', isCorrect: true, feedbackText: 'أحسنت اكتشاف الخطأ! الحرف المشدد هو الدال وليس الميم.' },
      { optionKey: 'D', optionText: 'الْحَرْفُ الْمُشَدَّدُ فِي «قِصَّة» هُوَ الصَّادُ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذا صحيح؛ الصاد هي الحرف المشدد.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'error_spotting',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'أَيُّ دَمْجٍ لِلْمَقَاطِعِ الصَّوْتِيَّةِ الْآتِيَةِ فِيهِ خَطَأٌ بِتَرْكِ التَّشْدِيدِ؟',
    answerKeyJson: { correctOptionKey: 'D' },
    explanation: 'دمج (قُبْ + بَ + عَ + ة) يجب أن يُكتب بتشديد الباء «قُبَّعَة» لا بتكرار حرفي باء منفصلين «قُبْبَعَة».',
    rationaleCorrect: 'دقة إملائية وصوتية ممتازة! الحرفان المتماثلان يُدمجان بشدة.',
    expectedErrorType: 'orthographic_linguistic_error',
    hints: ['ابحث عن الكلمة التي كُتب فيها الحرف المكرر مرتين بدل وضع الشدة.'],
    expectedTimeSec: 50,
    options: [
      { optionKey: 'A', optionText: 'سَبْ + بُو + رَ + ة = سَبُّورَة', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذا الدمج صحيح تمامًا.' },
      { optionKey: 'B', optionText: 'فُرْ + شَا + ة = فُرْشَاة', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذا الدمج سليم ولا يوجد فيه تشديد.' },
      { optionKey: 'C', optionText: 'شَمْ + مَا + مٌ = شَمَّامٌ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'تم دمج الميمين بشدة بشكل صحيح.' },
      { optionKey: 'D', optionText: 'قُبْ + بَ + عَ + ة = قُبْبَعَة', isCorrect: true, feedbackText: 'أحسنت! الصواب كتابتها «قُبَّعَة» بباء مشددة.' },
    ],
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'classification',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'صَنِّفِ الْكَلِمَاتِ الْآتِيَةَ بِحَسَبِ حَرَكَةِ الْحَرْفِ الْمُشَدَّدِ فِيهَا (مَفْتُوحٌ أَمْ مَكْسُورٌ):',
    answerKeyJson: {
      categories: [
        { key: 'fatha', label: 'حرف مشدد مفتوح (ـَّ)' },
        { key: 'kasra', label: 'حرف مشدد مكسور (ـِّ)' },
      ],
      items: [
        { key: 'i1', text: 'سَيَّارَة' },
        { key: 'i2', text: 'مُدَرِّب' },
        { key: 'i3', text: 'بَطَّة' },
        { key: 'i4', text: 'يُغَرِّدُ' },
      ],
      correctCategories: {
        i1: 'fatha',
        i2: 'kasra',
        i3: 'fatha',
        i4: 'kasra',
      },
    },
    explanation: 'في «سَيَّارَة» و«بَطَّة» الشدة مع الفتحة، أما في «مُدَرِّب» و«يُغَرِّدُ» فالشدة مع الكسرة.',
    rationaleCorrect: 'تصنيف متقن لحركات الحرف المشدد!',
    expectedErrorType: 'discrimination_error',
    hints: ['انظر إلى مكان الحركة: فوق الشدة فتحة، وتحتها كسرة.'],
    expectedTimeSec: 50,
  },
  {
    skillCode: 'RD-U0-03',
    questionType: 'classification',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'صَنِّفِ الْكَلِمَاتِ الْآتِيَةَ بِحَسَبِ مَوْقِعِ الْحَرْفِ الْمُشَدَّدِ (فِي وَسَطِ الْكَلِمَةِ أَمْ فِي آخِرِهَا):',
    answerKeyJson: {
      categories: [
        { key: 'mid', label: 'مشدد في وسط الكلمة' },
        { key: 'end', label: 'مشدد في آخر الكلمة' },
      ],
      items: [
        { key: 'i1', text: 'مُحَمَّد' },
        { key: 'i2', text: 'عُشٌّ' },
        { key: 'i3', text: 'مُثَلَّث' },
        { key: 'i4', text: 'حَقٌّ' },
      ],
      correctCategories: {
        i1: 'mid',
        i2: 'end',
        i3: 'mid',
        i4: 'end',
      },
    },
    explanation: 'تقع الشدة في الوسط في «مُحَمَّد» و«مُثَلَّث»، وتقع على الحرف الأخير في «عُشٌّ» و«حَقٌّ».',
    rationaleCorrect: 'أحسنت التمييز بين موقع التشديد في الوسط والآخر!',
    expectedErrorType: 'discrimination_error',
    hints: ['حدّد الحرف الذي يحمل الشدة ثم لاحظ موضعه في الكلمة.'],
    expectedTimeSec: 50,
  },

  // =========================================================================
  // RD-U0-04: قراءة التنوين بأنواعه الثلاثة نطقًا سليمًا (+15 -> exact 25/25)
  // Needed: 7 mcq, 2 true_false, 2 fill_blank, 2 error_spotting, 2 classification
  // =========================================================================
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'أَيُّ كَلِمَةٍ مِنَ الْكَلِمَاتِ الْآتِيَةِ تَنْتَهِي بِتَنْوِينِ الْفَتْحِ؟',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'كلمة «بَابًا» تنتهي بفتحتين على الباء تليهما ألف تنوين الفتح، أما بقية الكلمات ففيها تنوين ضم أو كسر أو لا تنوين فيها.',
    rationaleCorrect: 'صحيح! «بَابًا» منوّنة بتنوين الفتح.',
    expectedErrorType: 'discrimination_error',
    hints: ['ابحث عن الفتحتين (ً) فوق الحرف الأخير قبل الألف.'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'A', optionText: 'كِتَابٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'كلمة «كِتَابٌ» منوّنة بتنوين الضم.' },
      { optionKey: 'B', optionText: 'بَابًا', isCorrect: true, feedbackText: 'ممتاز! الفتحتان والألف تدلان على تنوين الفتح.' },
      { optionKey: 'C', optionText: 'قَلَمٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'كلمة «قَلَمٍ» منوّنة بتنوين الكسر.' },
      { optionKey: 'D', optionText: 'الْبَيْتُ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'الكلمة المعرّفة بـ «ال» لا تُنوَّن.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'مَا الصَّوْتُ الَّذِي نَسْمَعُهُ فِي آخِرِ كَلِمَةِ «عُصْفُورٍ» عِنْدَ وَصْلِهَا بِمَا بَعْدَهَا فِي الْقِرَاءَةِ؟',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'التنوين نون ساكنة زائدة تُنطق ولا تُكتب؛ لذا نسمع في آخر «عُصْفُورٍ» صوت كسرة تليها نون ساكنة عند الوصل.',
    rationaleCorrect: 'أحسنت! التنوين يُنطق نونًا ساكنة ولا يُكتب نونًا.',
    expectedErrorType: 'concept_misunderstanding',
    hints: ['انطق «عُصْفُورٍ صَغِيرٍ» بصوت مسموع ولاحظ الصوت في آخر الكلمة الأولى.'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'A', optionText: 'كَسْرَةٌ تَلِيهَا نُونٌ سَاكِنَةٌ فِي النُّطْقِ', isCorrect: true, feedbackText: 'إجابة دقيقة! هكذا يُنطق تنوين الكسر.' },
      { optionKey: 'B', optionText: 'مَدٌّ طَوِيلٌ بِالْيَاءِ فِي آخِرِ الْكَلِمَةِ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'تنوين الكسر ليس مدًا بالياء بل نون ساكنة منطوقة.' },
      { optionKey: 'C', optionText: 'ضَمَّةٌ خَفِيفَةٌ دُونَ أَيِّ صَوْتِ نُونٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الحركة هنا كسرتان لا ضمة.' },
      { optionKey: 'D', optionText: 'سُكُونٌ تَامٌّ عَلَى حَرْفِ الرَّاءِ دَائِمًا', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'السكون يكون عند الوقف فقط، أما عند الوصل فيُنطق التنوين.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'أَيُّ جُمْلَةٍ مِمَّا يَأْتِي تَشْتَمِلُ عَلَى كَلِمَتَيْنِ كِلْتَاهُمَا مُنَوَّنَةٌ بِتَنْوِينِ الضَّمِّ؟',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'في جملة «هَذَا جَبَلٌ شَاهِقٌ» جاءت كلتا الكلمتين «جَبَلٌ» و«شَاهِقٌ» منوّنتين بتنوين الضم.',
    rationaleCorrect: 'أحسنت! كلتا الكلمتين تحملان ضمتين في آخرهما.',
    expectedErrorType: 'discrimination_error',
    hints: ['تأمل آخر الكلمتين في كل جملة وابحث عن الضمتين (ٌ).'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'A', optionText: 'رَأَيْتُ نَهْرًا وَاسِعًا', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'التنوين في هذه الجملة هو تنوين الفتح.' },
      { optionKey: 'B', optionText: 'مَرَرْتُ بِبُسْتَانٍ جَمِيلٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'التنوين في هذه الجملة هو تنوين الكسر.' },
      { optionKey: 'C', optionText: 'هَذَا جَبَلٌ شَاهِقٌ', isCorrect: true, feedbackText: 'صحيح! «جَبَلٌ» و«شَاهِقٌ» منوّنتان بتنوين الضم.' },
      { optionKey: 'D', optionText: 'الْجَبَلُ شَاهِقُ الْقِمَّةِ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'لا يوجد تنوين في هذه الجملة.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'لِمَاذَا لَا نَزِيدُ أَلِفًا فِي آخِرِ كَلِمَةِ «زَهْرَةً» عِنْدَ تَنْوِينِهَا بِالْفَتْحِ؟',
    answerKeyJson: { correctOptionKey: 'D' },
    explanation: 'الاسم المختوم بتاء مربوطة مثل «زَهْرَةً» لا تُزاد بعده ألف عند تنوين الفتح، وتوضع الفتحتان مباشرة فوق التاء المربوطة.',
    rationaleCorrect: 'قاعدة قرائية وإملائية متقنة! التاء المربوطة لا تتبعها ألف تنوين.',
    expectedErrorType: 'rule_application',
    hints: ['انظر إلى الحرف الأخير في كلمة «زَهْرَة».'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'لِأَنَّهَا كَلِمَةٌ تَبْدَأُ بِحَرْفِ الزَّايِ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'بداية الكلمة لا علاقة لها بزيادة ألف التنوين.' },
      { optionKey: 'B', optionText: 'لِأَنَّهَا لَا تَقْبَلُ التَّنْوِينَ أَبَدًا', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'بل تقبل التنوين، ولكن دون زيادة ألف بعدها.' },
      { optionKey: 'C', optionText: 'لِأَنَّهَا فِعْلٌ مَاضٍ مَبْنِيٌّ عَلَى الْفَتْحِ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: '«زَهْرَة» اسم وليست فعلًا.' },
      { optionKey: 'D', optionText: 'لِأَنَّهَا تَنْتَهِي بِتَاءٍ مَرْبُوطَةٍ', isCorrect: true, feedbackText: 'صحيح! لا تُزاد الألف بعد التاء المربوطة.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'كَيْفَ نَقِفُ قِرَائِيًّا عَلَى كَلِمَةِ «صَبَاحًا» فِي نِهَايَةِ الْجُمْلَةِ: «أَذْهَبُ إِلَى الْمَدْرَسَةِ صَبَاحًا»؟',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'عند الوقف على الاسم المنوّن بتنوين الفتح (ما لم يكن مختومًا بتاء مربوطة) يُبدل التنوين ألفًا مدية فننطق «صَبَاحَا».',
    rationaleCorrect: 'أحسنت! الوقف على تنوين الفتح يكون بألف مدية (مد العِوض).',
    expectedErrorType: 'rule_application',
    hints: ['جرّب قراءة الجملة والتوقف تمامًا عند كلمة «صَبَاحًا».'],
    expectedTimeSec: 50,
    options: [
      { optionKey: 'A', optionText: 'نَقِفُ عَلَيْهَا بِأَلِفٍ مَدِّيَّةٍ: صَبَاحَا', isCorrect: true, feedbackText: 'إجابة فصيحة! يُوقف على تنوين الفتح بألف ممدودة.' },
      { optionKey: 'B', optionText: 'نَنْطِقُ نُونًا سَاكِنَةً قَوِيَّةً عِنْدَ الْوَقْفِ', isCorrect: false, distractorErrorType: 'rule_application', feedbackText: 'لا يُنطق صوت النون عند الوقف على التنوين في الفصحى.' },
      { optionKey: 'C', optionText: 'نَحْذِفُ الْحَاءَ وَالْأَلِفَ مَعًا', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'الحاء حرف أصلي في الكلمة لا يُحذف.' },
      { optionKey: 'D', optionText: 'نَقِفُ عَلَيْهَا بِضَمَّةٍ ظَاهِرَةٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'العرب لا تقف على متحرك.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'فِي أَيِّ جُمْلَةٍ جَاءَتْ كَلِمَةُ «شَجَرَة» مُنَوَّنَةً بِتَنْوِينِ الْكَسْرِ؟',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'في جملة «جَلَسْنَا تَحْتَ شَجَرَةٍ وَارِفَةٍ» جاءت «شَجَرَةٍ» مكسورة منوّنة بتنوين الكسر لأنها مضاف إليه.',
    rationaleCorrect: 'رائع! «شَجَرَةٍ» تنتهي بكسرتين تحت التاء المربوطة.',
    expectedErrorType: 'discrimination_error',
    hints: ['ابحث عن الكسرتين (ٍ) تحت التاء المربوطة.'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'غَرَسَ أَخِي شَجَرَةً مُثْمِرَةً', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'التنوين هنا تنوين فتح.' },
      { optionKey: 'B', optionText: 'جَلَسْنَا تَحْتَ شَجَرَةٍ وَارِفَةٍ', isCorrect: true, feedbackText: 'صحيح! «شَجَرَةٍ» منوّنة بتنوين الكسر.' },
      { optionKey: 'C', optionText: 'تِلْكَ شَجَرَةٌ عَالِيَةٌ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'التنوين هنا تنوين ضم.' },
      { optionKey: 'D', optionText: 'سَقَيْتُ الشَّجَرَةَ الْكَبِيرَةَ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'الكلمة هنا معرّفة بـ «ال» فلا تنوّن.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'mcq',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'مَا الْفَرْقُ الصَّوْتِيُّ بَيْنَ النُّونِ فِي «لَبَنٌ» وَالنُّونِ الْمَنْطُوقَةِ فِي التَّنْوِينِ عِنْدَ الْوَقْفِ عَلَى الْكَلِمَةِ؟',
    answerKeyJson: { correctOptionKey: 'D' },
    explanation: 'النون في «لَبَن» حرف أصلي يثبت في النطق والكتابة حتى عند الوقف (لَبَنْ)، أما نون التنوين فزائدة تسقط عند الوقف.',
    rationaleCorrect: 'تمييز لغوي رفيع بين النون الأصلية والتنوين!',
    expectedErrorType: 'discrimination_error',
    hints: ['جرّب أن تقف بالسكون على «لَبَن» ثم على «قَلَمٌ» وقارن بينهما.'],
    expectedTimeSec: 55,
    options: [
      { optionKey: 'A', optionText: 'تَسْقُطُ النُّونُ الْأَصْلِيَّةُ عِنْدَ الْوَقْفِ وَيَبْقَى التَّنْوِينُ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'العكس هو الصحيح تمامًا.' },
      { optionKey: 'B', optionText: 'لَا يُوجَدُ أَيُّ فَرْقٍ بَيْنَهُمَا فِي النُّطْقِ أَوِ الْكِتَابَةِ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'هناك فرق واضح في الثبوت عند الوقف وفي الكتابة.' },
      { optionKey: 'C', optionText: 'التَّنْوِينُ يُكْتَبُ نُونًا فِي آخِرِ جَمِيعِ الْأَسْمَاءِ', isCorrect: false, distractorErrorType: 'orthographic_linguistic_error', feedbackText: 'التنوين يُرسم حركتين متماثلتين ولا يُكتب نونًا.' },
      { optionKey: 'D', optionText: 'تَثْبُتُ النُّونُ الْأَصْلِيَّةُ وَقْفًا وَيَسْقُطُ صَوْتُ التَّنْوِينِ', isCorrect: true, feedbackText: 'إجابة ممتازة! النون الأصلية لا تُحذف عند الوقف.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'true_false',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'يَدْخُلُ التَّنْوِينُ عَلَى الْأَسْمَاءِ النَّكِرَةِ وَلَا يَدْخُلُ عَلَى الْأَفْعَالِ مِثْلَ «يَكْتُبُ».',
    answerKeyJson: { correctOptionKey: 'true' },
    explanation: 'صواب؛ التنوين من علامات الأسماء الخاصة بها، فلا يُنوَّن الفعل ولا الحرف.',
    rationaleCorrect: 'صحيح! التنوين علامة مميزة للأسماء.',
    expectedErrorType: 'concept_misunderstanding',
    hints: ['هل نقول «يَكْتُبٌ» أم «كِتَابٌ»؟'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'true', optionText: 'صواب', isCorrect: true, feedbackText: 'أحسنت! التنوين يختص بالأسماء فقط.' },
      { optionKey: 'false', optionText: 'خطأ', isCorrect: false, distractorErrorType: 'concept_misunderstanding', feedbackText: 'الأفعال لا تُنوَّن أبدًا في اللغة العربية.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'true_false',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'عِنْدَ تَنْوِينِ كَلِمَةِ «مَاء» بِتَنْوِينِ الْفَتْحِ، نَكْتُبُهَا «مَاءً» دُونَ زِيَادَةِ أَلِفٍ بَعْدَ الْهَمْزَةِ.',
    answerKeyJson: { correctOptionKey: 'true' },
    explanation: 'نعم؛ لأن الهمزة المتطرفة في «ماء» مسبوقة بألف، فلا تُزاد ألف أخرى بعد الهمزة حتى لا تقع الهمزة بين ألفين.',
    rationaleCorrect: 'إجابة دقيقة! تُكتب «مَاءً» و«سَمَاءً» دون ألف بعد الهمزة.',
    expectedErrorType: 'orthographic_linguistic_error',
    hints: ['لاحظ الألف الموجودة قبل الهمزة في كلمة «ماء».'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'true', optionText: 'صواب', isCorrect: true, feedbackText: 'صحيح تمامًا! لا نضع ألفًا بعد همزة مسبوقة بألف.' },
      { optionKey: 'false', optionText: 'خطأ', isCorrect: false, distractorErrorType: 'orthographic_linguistic_error', feedbackText: 'كتابة «ماءًا» خطأ إملائي شائع؛ الصواب «مَاءً».' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'fill_blank',
    difficultyLevel: 1,
    gradeBand: '1-3',
    questionText: 'أَكْمِلِ الْجُمْلَةَ بِكَلِمَةِ «وَرْدَة» مُنَوَّنَةً بِتَنْوِينِ الضَّمِّ: «فِي الْحَدِيقَةِ ....... جَمِيلَةٌ».',
    answerKeyJson: { acceptedAnswers: ['وَرْدَةٌ', 'وردةٌ', 'وردة'], strictOrthography: false },
    explanation: 'تُكتب كلمة «وَرْدَةٌ» بضمتين فوق التاء المربوطة للدلالة على تنوين الضم.',
    rationaleCorrect: 'أحسنت! «وَرْدَةٌ» منوّنة بتنوين الضم.',
    expectedErrorType: 'rule_application',
    hints: ['ضع ضمتين فوق التاء المربوطة في كلمة «وردة».'],
    expectedTimeSec: 35,
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'fill_blank',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'أَكْمِلِ الْجُمْلَةَ بِكَلِمَةِ «هَوَاء» مُنَوَّنَةً بِتَنْوِينِ الْفَتْحِ كِتَابَةً سَلِيمَةً: «اسْتَنْشَقْتُ ....... نَقِيًّا».',
    answerKeyJson: { acceptedAnswers: ['هَوَاءً', 'هواءً', 'هواء'], strictOrthography: true },
    explanation: 'الهمزة المتطرفة المسبوقة بألف في «هَوَاءً» لا تتبعها ألف تنوين، وتُوضع الفتحتان فوق الهمزة مباشرة.',
    rationaleCorrect: 'ممتاز! رسم دقيق لكلمة «هَوَاءً».',
    expectedErrorType: 'orthographic_linguistic_error',
    hints: ['انتبه لوجود ألف قبل الهمزة، فلا تزد ألفًا بعدها.'],
    expectedTimeSec: 45,
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'error_spotting',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'أَيُّ كَلِمَةٍ مِنَ الْكَلِمَاتِ الْآتِيَةِ كُتِبَ فِيهَا التَّنْوِينُ بِطَرِيقَةٍ خَاطِئَةٍ؟',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'كلمة «شُكْرَن» كُتبت بنون ظاهرة خطأً؛ والصواب كتابتها بتنوين الفتح «شُكْرًا».',
    rationaleCorrect: 'صحيح! التنوين لا يُكتب نونًا في آخر الكلمة.',
    expectedErrorType: 'orthographic_linguistic_error',
    hints: ['ابحث عن الكلمة التي حُوِّل فيها التنوين إلى حرف نون.'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'A', optionText: 'عَفْوًا', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: '«عَفْوًا» مكتوبة بتنوين فتح صحيح.' },
      { optionKey: 'B', optionText: 'صَبَاحًا', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: '«صَبَاحًا» مكتوبة بشكل سليم.' },
      { optionKey: 'C', optionText: 'شُكْرَن', isCorrect: true, feedbackText: 'أحسنت! الصواب «شُكْرًا» لا «شُكْرَن».' },
      { optionKey: 'D', optionText: 'دَائِمًا', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: '«دَائِمًا» مكتوبة بشكل صحيح.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'error_spotting',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'اخْتَرِ الْجُمْلَةَ الَّتِي تَحْتَوِي عَلَى خَطَأٍ فِي تَنْوِينِ الْكَلِمَةِ:',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'في الجملة الأولى «الْقَمَرٌ مُنِيرٌ» اجتمعت «ال» التعريف مع التنوين في كلمة واحدة، وهذا لا يجوز؛ والصواب «الْقَمَرُ مُنِيرٌ».',
    rationaleCorrect: 'دقة ملحوظة! لا يجتمع التعريف بـ «ال» والتنوين في كلمة واحدة.',
    expectedErrorType: 'rule_application',
    hints: ['تفقّد الكلمات المعرّفة بـ «ال» هل وُضع عليها تنوين؟'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'الْقَمَرٌ مُنِيرٌ فِي السَّمَاءِ', isCorrect: true, feedbackText: 'أحسنت اكتشاف الخطأ! الصواب «الْقَمَرُ» بضمة واحدة.' },
      { optionKey: 'B', optionText: 'قَرَأْتُ كِتَابًا نَافِعًا', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'هذه الجملة سليمة تمامًا.' },
      { optionKey: 'C', optionText: 'سَلَّمْتُ عَلَى ضَيْفٍ كَرِيمٍ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'التنوين بالكسر هنا صحيح تمامًا.' },
      { optionKey: 'D', optionText: 'هَذَا بَيْتٌ نَظِيفٌ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'التنوين بالضم هنا سليم تمامًا.' },
    ],
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'classification',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'صَنِّفِ الْكَلِمَاتِ الْآتِيَةَ إِلَى كَلِمَاتٍ تَزِيدُ فِيهَا أَلِفُ التَّنْوِينِ وَأُخْرَى لَا تَزِيدُ فِيهَا الْأَلِفُ عِنْدَ تَنْوِينِ الْفَتْحِ:',
    answerKeyJson: {
      categories: [
        { key: 'with_alif', label: 'تُزاد ألف تنوين الفتح' },
        { key: 'no_alif', label: 'لا تُزاد ألف تنوين الفتح' },
      ],
      items: [
        { key: 'i1', text: 'قَلَم' },
        { key: 'i2', text: 'مَدْرَسَة' },
        { key: 'i3', text: 'سَمَاء' },
        { key: 'i4', text: 'عِلْم' },
      ],
      correctCategories: {
        i1: 'with_alif',
        i2: 'no_alif',
        i3: 'no_alif',
        i4: 'with_alif',
      },
    },
    explanation: 'نكتب «قَلَمًا» و«عِلْمًا» بزيادة الألف، بينما نكتب «مَدْرَسَةً» و«سَمَاءً» دون ألف لأن آخرهما تاء مربوطة أو همزة قبلها ألف.',
    rationaleCorrect: 'تصنيف دقيق لمواضع ألف تنوين الفتح!',
    expectedErrorType: 'rule_application',
    hints: ['انتبه للتاء المربوطة والهمزة المسبوقة بألف.'],
    expectedTimeSec: 50,
  },
  {
    skillCode: 'RD-U0-04',
    questionType: 'classification',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'صَنِّفِ الْكَلِمَاتِ الْآتِيَةَ إِلَى كَلِمَاتٍ آخِرُهَا «نُونٌ أَصْلِيَّةٌ» وَكَلِمَاتٍ آخِرُهَا «تَنْوِينٌ»:',
    answerKeyJson: {
      categories: [
        { key: 'nun', label: 'نون أصلية في الكلمة' },
        { key: 'tanwin', label: 'تنوين في آخر الكلمة' },
      ],
      items: [
        { key: 'i1', text: 'عَيْن' },
        { key: 'i2', text: 'نُورًا' },
        { key: 'i3', text: 'بُسْتَان' },
        { key: 'i4', text: 'صَدِيقٌ' },
      ],
      correctCategories: {
        i1: 'nun',
        i2: 'tanwin',
        i3: 'nun',
        i4: 'tanwin',
      },
    },
    explanation: 'في «عَيْن» و«بُسْتَان» النون حرف أصلي من بنية الكلمة، أما «نُورًا» و«صَدِيقٌ» ففي آخرهما تنوين زائد.',
    rationaleCorrect: 'أحسنت التمييز الدقيق بين النون الأصلية والتنوين!',
    expectedErrorType: 'discrimination_error',
    hints: ['احذف صوت النون في ذهنك؛ إن بقي المعنى سليمًا فهو تنوين.'],
    expectedTimeSec: 50,
  },

  // =========================================================================
  // RD-U0-06: فهم معنى الجملة القصيرة والربط بالسياق (+6 -> exact 25/25)
  // Needed: 4 mcq, 1 true_false, 1 classification
  // =========================================================================
  {
    skillCode: 'RD-U0-06',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'اقْرَأِ الْجُمْلَةَ: «أَطْفَأَ حَسَنٌ الْمِصْبَاحَ وَتَغَطَّى بِلِحَافِهِ الدَّافِئِ». مَاذَا يَسْتَعِدُّ حَسَنٌ لِفِعْلِهِ؟',
    answerKeyJson: { correctOptionKey: 'A' },
    explanation: 'إطفاء المصباح والتغطّي باللحاف الدافئ قرائن سياقية واضحة تدل على الاستعداد للنوم.',
    rationaleCorrect: 'أحسنت الربط بين تفاصيل الجملة ومعناها!',
    expectedErrorType: 'inference_error',
    hints: ['متى نطفئ المصباح ونتغطّى باللحاف؟'],
    expectedTimeSec: 40,
    options: [
      { optionKey: 'A', optionText: 'الِاسْتِعْدَادُ لِلنَّوْمِ', isCorrect: true, feedbackText: 'صحيح! إطفاء النور والتغطي باللحاف يدلان على النوم.' },
      { optionKey: 'B', optionText: 'الذَّهَابُ إِلَى مَلْعَبِ الْكُرَةِ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'الذهاب للملعب لا يتفق مع إطفاء المصباح والتغطي.' },
      { optionKey: 'C', optionText: 'إِعْدَادُ طَعَامِ الْغَدَاءِ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'لا توجد أي قرينة تدل على الطبخ أو الغداء.' },
      { optionKey: 'D', optionText: 'تَنْظِيفُ حَدِيقَةِ الْمَنْزِلِ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'المشهد داخل غرفة النوم وليس في الحديقة.' },
    ],
  },
  {
    skillCode: 'RD-U0-06',
    questionType: 'mcq',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'اقْرَأِ الْجُمْلَةَ: «رَسَمَتْ مَرْيَمُ سُحُبًا رَمَادِيَّةً وَأَشْجَارًا تَمِيلُ يَمِينًا وَيَسَارًا». مَا حَالَةُ الطَّقْسِ فِي لَوْحَةِ مَرْيَمَ؟',
    answerKeyJson: { correctOptionKey: 'C' },
    explanation: 'السحب الرمادية وميلان الأشجار يمينًا ويسارًا يدلان على طقس غائم وعاصف بالرياح.',
    rationaleCorrect: 'استنتاج ذكي من وصف المشهد في الجملة!',
    expectedErrorType: 'inference_error',
    hints: ['ما الذي يجعل الأشجار تميل وتظهر السحب الرمادية؟'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'طَقْسٌ حَارٌّ وَمُشْمِسٌ تَمَامًا', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'السحب الرمادية لا تتفق مع سماء صافية مشمسة.' },
      { optionKey: 'B', optionText: 'لَيْلٌ هَادِئٌ بِلَا هَوَاءٍ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'ميلان الأشجار يدل على حركة الرياح لا السكون.' },
      { optionKey: 'C', optionText: 'طَقْسٌ غَائِمٌ وَعَاصِفٌ بِالرِّيَاحِ', isCorrect: true, feedbackText: 'ممتاز! السحب الرمادية والرياح تفسّران المشهد.' },
      { optionKey: 'D', optionText: 'مَوْسِمُ جَفَافٍ شَدِيدٍ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'السحب الكثيفة تشير إلى الغيوم والمطر المحتمل.' },
    ],
  },
  {
    skillCode: 'RD-U0-06',
    questionType: 'mcq',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'اقْرَأِ الْجُمْلَةَ: «أَعَادَ زِيَادٌ الْمِحْفَظَةَ الَّتِي وَجَدَهَا فِي السَّاحَةِ إِلَى مُدِيرِ الْمَدْرَسَةِ». مَا الصِّفَةُ الَّتِي يَتَّصِفُ بِهَا زِيَادٌ؟',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'إعادة الأمانات والمفقودات إلى أصحابها أو إلى إدارة المدرسة سلوك واضح يدل على صفة الأمانة.',
    rationaleCorrect: 'أحسنت! إعادة المفقودات دليل صادق على الأمانة.',
    expectedErrorType: 'inference_error',
    hints: ['ماذا نسمّي الشخص الذي يحافظ على ممتلكات غيره ويعيدها إليهم؟'],
    expectedTimeSec: 45,
    options: [
      { optionKey: 'A', optionText: 'الْكَسَلُ وَالْإِهْمَالُ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'تصرف زياد إيجابي ونشيط وليس فيه كسل.' },
      { optionKey: 'B', optionText: 'الْأَمَانَةُ وَحُبُّ الْخَيْرِ', isCorrect: true, feedbackText: 'صحيح! ردّ المفقودات من أعظم صور الأمانة.' },
      { optionKey: 'C', optionText: 'الْغَضَبُ وَالتَّسَرُّعُ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'الجملة لا تحمل أي دلالة على الغضب.' },
      { optionKey: 'D', optionText: 'الْخَوْفُ وَالتَّرَدُّدُ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'زياد بادر بثقة إلى تسليم المحفظة للإدارة.' },
    ],
  },
  {
    skillCode: 'RD-U0-06',
    questionType: 'mcq',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'اقْرَأِ الْجُمْلَةَ: «رَغْمَ تَعَبِهَا الشَّدِيدِ، وَاصَلَتْ فَاطِمَةُ التَّدْرِيبَ حَتَّى أَتْقَنَتِ الْقَصِيدَةَ». مَا الْمَعْنَى الْأَدَقُّ الَّذِي تُعَبِّرُ عَنْهُ الْجُمْلَةُ؟',
    answerKeyJson: { correctOptionKey: 'D' },
    explanation: 'الاستمرار في التدريب رغم التعب حتى بلوغ الإتقان يعكس المثابرة والإصرار على النجاح.',
    rationaleCorrect: 'فهم عميق للمعنى الضمني للجملة!',
    expectedErrorType: 'inference_error',
    hints: ['انتبه لكلمتي «رغم تعبها» و«حتى أتقنت».'],
    expectedTimeSec: 50,
    options: [
      { optionKey: 'A', optionText: 'تَوَقَّفَتْ فَاطِمَةُ عَنِ التَّدْرِيبِ لِشُعُورِهَا بِالتَّعَبِ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'الجملة ذكرت أنها «واصلت» التدريب ولم تتوقف.' },
      { optionKey: 'B', optionText: 'الْقَصِيدَةُ كَانَتْ قَصِيرَةً وَلَمْ تَحْتَجْ جُهْدًا', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'تعبها الشديد يدل على أنها بذلت جهدًا كبيرًا.' },
      { optionKey: 'C', optionText: 'نَسِيَتْ فَاطِمَةُ أَبْيَاتَ الْقَصِيدَةِ فِي النِّهَايَةِ', isCorrect: false, distractorErrorType: 'prompt_reading_error', feedbackText: 'الجملة تؤكد أنها أتقنت القصيدة.' },
      { optionKey: 'D', optionText: 'الْمُثَابَرَةُ وَالْإِصْرَارُ يَقُودَانِ إِلَى الْإِتْقَانِ', isCorrect: true, feedbackText: 'أحسنت! هذا هو المغزى الدقيق للجملة.' },
    ],
  },
  {
    skillCode: 'RD-U0-06',
    questionType: 'true_false',
    difficultyLevel: 2,
    gradeBand: '1-3',
    questionText: 'تَدُلُّ جُمْلَةُ: «ابْتَسَمَ السَّائِقُ وَأَوْقَفَ الْحَافِلَةَ عِنْدَ مَمَرِّ الْمُشَاةِ» عَلَى احْتِرَامِ السَّائِقِ لِقَوَاعِدِ الْمُرُورِ.',
    answerKeyJson: { correctOptionKey: 'true' },
    explanation: 'نعم؛ التوقف عند ممر المشاة للسماح للناس بالعبور بأمان سلوك يدل على الالتزام بقواعد المرور واحترام الآخرين.',
    rationaleCorrect: 'صواب! التوقف عند ممر المشاة دليل على الوعي المروري.',
    expectedErrorType: 'inference_error',
    hints: ['هل التوقف عند ممر المشاة سلوك مروري صحيح؟'],
    expectedTimeSec: 35,
    options: [
      { optionKey: 'true', optionText: 'صواب', isCorrect: true, feedbackText: 'أحسنت! السلوك المذكور يعكس احترام قواعد المرور.' },
      { optionKey: 'false', optionText: 'خطأ', isCorrect: false, distractorErrorType: 'inference_error', feedbackText: 'التوقف للمشاة التزام سليم بقواعد السلامة.' },
    ],
  },
  {
    skillCode: 'RD-U0-06',
    questionType: 'classification',
    difficultyLevel: 3,
    gradeBand: '1-3',
    questionText: 'صَنِّفِ الْجُمَلَ الْآتِيَةَ بِحَسَبِ الشُّعُورِ الَّذِي تَدُلُّ عَلَيْهِ (فَرَحٌ وَسُرُورٌ أَمْ حُزْنٌ وَأَسَفٌ):',
    answerKeyJson: {
      categories: [
        { key: 'joy', label: 'فرح وسرور' },
        { key: 'sad', label: 'حزن وأسف' },
      ],
      items: [
        { key: 'i1', text: 'قَفَزَ سَالِمٌ مُبْتَهِجًا عِنْدَمَا سَمِعَ نَتِيجَةَ تَفَوُّقِهِ.' },
        { key: 'i2', text: 'ذَرَفَتْ رِيمُ دَمْعَةً لِضَيَاعِ عُصْفُورِهَا الصَّغِيرِ.' },
        { key: 'i3', text: 'صَفَّقَ الْجَمِيعُ وَعَلَتِ الضَّحِكَاتُ فِي الْحَفْلِ.' },
        { key: 'i4', text: 'أَطْرَقَ بِلَالٌ بِرَأْسِهِ مُتَأَسِّفًا عَلَى كَسْرِ الْمِزْهَرِيَّةِ.' },
      ],
      correctCategories: {
        i1: 'joy',
        i2: 'sad',
        i3: 'joy',
        i4: 'sad',
      },
    },
    explanation: 'الكلمات «مبتهجًا، تفوّقه، صفّق، الضحكات» تدل على الفرح، بينما «ذرفت دمعة، ضياع، أطرق متأسفًا» تدل على الحزن والأسف.',
    rationaleCorrect: 'تصنيف سياقي ممتاز لدلالات المشاعر!',
    expectedErrorType: 'inference_error',
    hints: ['انتبه للألفاظ الدالة على الفرح مقابل الألفاظ الدالة على الأسف.'],
    expectedTimeSec: 55,
  },

  // =========================================================================
  // RD-U0-08: اختبار إتقان وحدة التأسيس القرائي المبكر والطلاقة (+1 -> exact 25/25)
  // NOTE: Unit Mastery Exam -> hints MUST be []!
  // =========================================================================
  {
    skillCode: 'RD-U0-08',
    questionType: 'mcq',
    difficultyLevel: 4,
    gradeBand: '1-3',
    questionText: 'اقْرَأِ الْجُمْلَةَ الْآتِيَةَ بِدِقَّةٍ: «تَوَقَّفَ الصَّيَّادُ عِنْدَ الشَّاطِئِ؛ لِيَجْمَعَ الشِّبَاكَ الْمُمْتَلِئَةَ سَمَكًا». أَيُّ عِبَارَةٍ تَصِفُ الظَّوَاهِرَ الْقِرَائِيَّةَ فِي الْجُمْلَةِ وَصْفًا صَحِيحًا؟',
    answerKeyJson: { correctOptionKey: 'B' },
    explanation: 'في الجملة كلمات بها لام شمسية (الصَّيَّاد، الشَّاطِئ، الشِّبَاك)، ومقطع ساكن وحرف مشدد (تَوَقَّفَ، الصَّيَّاد)، وتنوين فتح (سَمَكًا)، وفاصلة منقوطة لبيان السبب.',
    rationaleCorrect: 'إتقان شامل لمهارات الوحدة القرائية في سياق واحد!',
    expectedErrorType: 'discrimination_error',
    hints: [],
    expectedTimeSec: 65,
    options: [
      { optionKey: 'A', optionText: 'تَخْلُو الْجُمْلَةُ مِنَ اللَّامِ الشَّمْسِيَّةِ وَتَضُمُّ تَنْوِينَ ضَمٍّ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'في الجملة ثلاث كلمات باللام الشمسية، والتنوين فيها تنوين فتح.' },
      { optionKey: 'B', optionText: 'تَجْمَعُ بَيْنَ اللَّامِ الشَّمْسِيَّةِ وَالتَّشْدِيدِ وَتَنْوِينِ الْفَتْحِ وَالْفَاصِلَةِ الْمَنْقُوطَةِ', isCorrect: true, feedbackText: 'إجابة شاملة ودقيقة تستوعب جميع مهارات الوحدة!' },
      { optionKey: 'C', optionText: 'جَمِيعُ كَلِمَاتِ الْجُمْلَةِ تَبْدَأُ بِاللَّامِ الْقَمَرِيَّةِ فَقَطْ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'الصياد والشاطئ والشباك تبدأ بلام شمسية لا قمرية.' },
      { optionKey: 'D', optionText: 'لَا يُوجَدُ فِي الْجُمْلَةِ أَيُّ حَرْفِ مَدٍّ أَوْ حَرْفٍ مُشَدَّدٍ', isCorrect: false, distractorErrorType: 'discrimination_error', feedbackText: 'في الجملة مدود بالألف (الصياد، الشاطئ، الشباك) وحروف مشددة.' },
    ],
  },
];

async function main() {
  const skillRows = await db
    .select()
    .from(skills)
    .where(eq(skills.unitId, 41));

  const skillByCode = new Map(skillRows.map((s) => [s.skillCode, s]));

  // Group definitions by skillCode
  const grouped = new Map<string, ScholarQuestionDef[]>();
  for (const def of RD_UNIT_FOUND0_COMPLETION) {
    const arr = grouped.get(def.skillCode) ?? [];
    arr.push(def);
    grouped.set(def.skillCode, arr);
  }

  let totalInserted = 0;
  let totalQaPassed = 0;

  for (const [skillCode, defs] of grouped.entries()) {
    const skill = skillByCode.get(skillCode);
    if (!skill) throw new Error(`Skill not found: ${skillCode}`);

    const existingRows = await db
      .select({
        questionText: questions.questionText,
        reviewStatus: questions.reviewStatus,
        publishStatus: questions.publishStatus,
      })
      .from(questions)
      .where(eq(questions.skillId, skill.id));

    const activeCount = existingRows.filter(
      (r) =>
        (r.reviewStatus === 'approved' && r.publishStatus === 'published') ||
        r.reviewStatus === 'pending_review' ||
        r.reviewStatus === 'needs_revision'
    ).length;

    if (activeCount >= TARGET_QUESTIONS_PER_SKILL) {
      console.log(`• ${skillCode}: already at ${activeCount}/25, skipping.`);
      continue;
    }

    const existingTexts = existingRows.map((r) => r.questionText);

    const [batch] = await db
      .insert(questionProductionBatches)
      .values({
        unitId: skill.unitId,
        skillId: skill.id,
        stageCode: 'stage_1_reading_spelling',
        targetPerSkill: TARGET_QUESTIONS_PER_SKILL,
        requestedCount: defs.length,
        generatedCount: 0,
        qaPassedCount: 0,
        duplicateRejectedCount: 0,
        approvedCount: 0,
        status: 'generating',
        modelName: 'arabic-scholar-curated-v1',
        createdByUserId: 1,
      })
      .returning();

    let created = 0;
    let passed = 0;

    for (const def of defs) {
      const qaReport = runArabicQuestionQaGate(
        {
          questionText: def.questionText,
          questionType: def.questionType,
          difficultyLevel: def.difficultyLevel,
          answerKeyJson: def.answerKeyJson,
          explanation: def.explanation,
          rationaleCorrect: def.rationaleCorrect,
          expectedErrorType: def.expectedErrorType,
          hintsJson: def.hints,
          gradeBand: def.gradeBand,
          options: def.options,
        },
        {
          existingQuestionTexts: existingTexts,
          isUnitMasteryExam: skill.isUnitMasteryExam,
          expectedGradeBands: ['1-3'],
        }
      );

      if (!qaReport.passed) {
        throw new Error(
          `QA FAILED on ${skillCode}: "${def.questionText}" -> ${qaReport.blockingIssues.join(' | ')}`
        );
      }

      // Also verify deterministic grading engine accepts the canonical answer!
      if (def.questionType === 'mcq' || def.questionType === 'true_false' || def.questionType === 'error_spotting') {
        const g = evaluateStudentResponse({
          questionType: def.questionType,
          answerKey: def.answerKeyJson,
          options: def.options,
          submittedAnswer: { selectedOptionKey: def.answerKeyJson.correctOptionKey },
        });
        if (!g.isCorrect) throw new Error(`Grading check failed on ${skillCode}: ${def.questionText}`);
      } else if (def.questionType === 'fill_blank') {
        const firstAns = (def.answerKeyJson.acceptedAnswers as string[])[0];
        const g = evaluateStudentResponse({
          questionType: 'fill_blank',
          answerKey: def.answerKeyJson,
          submittedAnswer: { text: firstAns },
        });
        if (!g.isCorrect) throw new Error(`Grading check failed on fill_blank ${skillCode}`);
      } else if (def.questionType === 'classification') {
        const g = evaluateStudentResponse({
          questionType: 'classification',
          answerKey: def.answerKeyJson,
          submittedAnswer: { classifications: def.answerKeyJson.correctCategories },
        });
        if (!g.isCorrect) throw new Error(`Grading check failed on classification ${skillCode}`);
      }

      const [inserted] = await db
        .insert(questions)
        .values({
          skillId: skill.id,
          questionText: def.questionText,
          questionType: def.questionType,
          difficultyLevel: def.difficultyLevel,
          answerKeyJson: def.answerKeyJson,
          explanation: def.explanation,
          rationaleCorrect: def.rationaleCorrect,
          commonWrongReasonsJson: [],
          expectedErrorType: def.expectedErrorType,
          hintsJson: def.hints,
          expectedTimeSec: def.expectedTimeSec,
          gradeBand: def.gradeBand,
          rubricJson: null,
          aiGenerated: false,
          reviewStatus: 'pending_review',
          publishStatus: 'draft',
          fingerprintHash: qaReport.fingerprintHash,
          qaReportJson: qaReport as unknown as Record<string, unknown>,
          productionBatchId: batch.id,
          reviewedByUserId: null,
        })
        .returning();

      if (def.options && def.options.length > 0) {
        await db.insert(questionOptions).values(
          def.options.map((o, idx) => ({
            questionId: inserted.id,
            optionKey: o.optionKey,
            optionText: o.optionText,
            isCorrect: o.isCorrect,
            distractorErrorType: o.distractorErrorType ?? null,
            feedbackText: o.feedbackText,
            sortOrder: idx + 1,
          }))
        );
      }

      existingTexts.push(def.questionText);
      created += 1;
      passed += 1;
      totalInserted += 1;
      totalQaPassed += 1;
    }

    await db
      .update(questionProductionBatches)
      .set({
        generatedCount: created,
        qaPassedCount: passed,
        status: 'ready_for_review',
        updatedAt: new Date(),
      })
      .where(eq(questionProductionBatches.id, batch.id));

    await db.insert(auditLogs).values({
      organizationId: null,
      actorUserId: 1,
      actorRole: 'platform_super_admin',
      action: 'question_bank.staged_batch_generated',
      resourceType: 'question_production_batch',
      resourceId: String(batch.id),
      metadataJson: { skillCode, created, passed, source: 'stage1a_reading_completion' },
    });

    console.log(`✓ ${skillCode}: inserted ${created} scholar-verified questions (${passed}/${created} QA-pass)`);
  }

  console.log(`[DONE] RD-UNIT-FOUND0 completion: +${totalInserted} inserted, ${totalQaPassed} QA-pass`);
}

main()
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
