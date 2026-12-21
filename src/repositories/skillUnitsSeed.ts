import { and, eq, inArray } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  questionOptions,
  questions,
  skillPrerequisites,
  skills,
  skillUnits,
  subjects,
} from '../db/schema.ts';
import {
  IRAB_UNIT,
  KALIMA_UNIT,
  MUDARI_UNIT,
  NAIB_FAIL_UNIT,
} from './unitsData/batch1GrammarUnits.ts';
import {
  MIZAN_SARFI_UNIT,
  WASL_QATA_UNIT,
} from './unitsData/batch1SpellingMorphUnits.ts';
import {
  MAFAEL_UNIT,
  TAMYIZ_NIDA_UNIT,
  TAWABI_UNIT,
} from './unitsData/batch2GrammarUnits.ts';
import {
  ALIF_HAMZA_END_UNIT,
  MUSHTAQAT_UNIT,
  SAHIH_MUTAL_UNIT,
} from './unitsData/batch2SpellingMorphUnits.ts';
import {
  ASALIB_SARF_UNIT,
  MASADIR_MUSHTAQ_ADV_UNIT,
  TARQIM_HADHF_UNIT,
} from './unitsData/batch3CoreUnits.ts';
import {
  RH_BADI_UNIT,
  RH_BAYAN_UNIT,
  RH_MAANI_UNIT,
} from './unitsData/batch3RhetoricUnits.ts';
import {
  LC_ACT1_UNIT,
  LC_ANAL2_UNIT,
} from './unitsData/batch4ListeningUnits.ts';
import {
  RD_COMP1_UNIT,
  RD_CRIT2_UNIT,
} from './unitsData/batch4ReadingUnits.ts';
import {
  VC_ROOT2_UNIT,
  VC_SEM1_UNIT,
} from './unitsData/batch4VocabUnits.ts';
import {
  WR_FUNC2_UNIT,
  WR_PARA1_UNIT,
} from './unitsData/batch4WritingUnits.ts';
import {
  GR_JUMAL_UNIT,
  GR_TAQDIRI_UNIT,
} from './unitsData/batch5GrammarB.ts';
import {
  LC_DEBATE4_UNIT,
  LC_SPEAK3_UNIT,
} from './unitsData/batch5ListeningUnits.ts';
import {
  RD_FOUND0_UNIT,
  RD_INFO3_UNIT,
  RD_LIT4_UNIT,
} from './unitsData/batch5ReadingUnits.ts';
import {
  GR_ADAD_UNIT,
  GR_MABNIYAT_UNIT,
  SP_TANWIN_UNIT,
} from './unitsData/batch5SpellingGrammarA.ts';
import {
  VC_DICT3_UNIT,
  VC_FIG4_UNIT,
} from './unitsData/batch5VocabUnits.ts';
import {
  WR_ACAD4_UNIT,
  WR_NARR3_UNIT,
  WR_SENT0_UNIT,
} from './unitsData/batch5WritingUnits.ts';
import {
  AL_MAFOOL_UNIT,
  AL_MUBTADA_UNIT,
  KANA_UNIT,
} from './unitsData/grammarUnitsA.ts';
import {
  INNA_UNIT,
  MAJRUR_UNIT,
  NAAT_HAL_UNIT,
} from './unitsData/grammarUnitsB.ts';
import { HAMZA_UNIT, TAA_HAA_UNIT } from './unitsData/spellingUnits.ts';
import type { SeedMicroSkill, SeedUnitDefinition } from './unitsData/types.ts';

export const AL_FAIL_UNIT_CODE = 'GR-UNIT-FAIL';

const AL_FAIL_MICRO_SKILLS: readonly SeedMicroSkill[] = [
  {
    skillCode: 'GR-FA-01',
    microSkillTag: 'ف-1',
    unitOrder: 1,
    title: 'أحدد الفاعل',
    description: 'أفهم معنى الفاعل وأتعرّفه في الجملة الفعلية.',
    cognitiveLevel: 'comprehension',
    isUnitMasteryExam: false,
    explanationContent:
      'الفاعل هو من قام بالفعل أو اتصف به، ويأتي بعد فعل مبني للمعلوم، ونسأل عنه عادةً بـ (مَن؟) للعاقل أو (ما؟) لغير العاقل.',
    learningObjectives: [
      'التمييز بين الفعل والفاعل في الجملة الفعلية.',
      'استخراج من قام بالفعل باستخدام السؤال الدلالي (مَن؟ / ما؟).',
    ],
    commonErrors: ['الخلط بين الفعل والفاعل', 'اختيار أول كلمة في الجملة تلقائيًا'],
    questions: [
      {
        questionText: 'في الجملة: «قرأَ الطالبُ القصةَ باهتمامٍ»، مَنِ الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: '«الطالبُ» هو من قام بفعل القراءة، لذا فهو الفاعل.',
        rationaleCorrect: 'أحسنت! سألنا: من قرأ القصة؟ فكانت الإجابة «الطالبُ».',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: [
          'ابحث أولًا عن الفعل في الجملة: «قرأَ».',
          'اسأل نفسك: مَن الذي قام بالقراءة؟',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'قرأَ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«قرأَ» هو الفعل (الحدث)، وليس الشخص الذي قام به.',
          },
          {
            optionKey: 'B',
            optionText: 'الطالبُ',
            isCorrect: true,
            feedbackText: 'صحيح! «الطالبُ» هو من قام بفعل القراءة.',
          },
          {
            optionKey: 'C',
            optionText: 'القصةَ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«القصةَ» وقع عليها فعل القراءة فهي مفعول به، وليست الفاعل.',
          },
          {
            optionKey: 'D',
            optionText: 'باهتمامٍ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«باهتمامٍ» جار ومجرور يصف كيفية القراءة، وليس من قام بالفعل.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «انكسرَ الزجاجُ فجأةً»، ما الكلمة التي تمثّل الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'الفاعل قد يكون من اتصف بالفعل حتى لو لم يقم به بإرادته؛ فالزجاجُ اتصف بالانكسار.',
        rationaleCorrect: 'ممتاز! الفاعل هو من قام بالفعل أو اتصف به، وهنا «الزجاجُ» اتصف بالانكسار.',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: [
          'تذكّر أن الفاعل يشمل من قام بالفعل أو من اتصف به.',
          'ما الشيء الذي وقع عليه وصف الانكسار بعد الفعل «انكسرَ»؟',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'انكسرَ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«انكسرَ» فعل ماضٍ وليس فاعلًا.',
          },
          {
            optionKey: 'B',
            optionText: 'الزجاجُ',
            isCorrect: true,
            feedbackText: 'صحيح! «الزجاجُ» فاعل مرفوع لأنه اتصف بالفعل.',
          },
          {
            optionKey: 'C',
            optionText: 'فجأةً',
            isCorrect: false,
            distractorErrorType: 'prompt_reading_error',
            feedbackText: '«فجأةً» تدل على حال/طريقة الحدوث لا على الفاعل.',
          },
          {
            optionKey: 'D',
            optionText: 'لا يوجد فاعل في الجملة',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'كل فعل مبني للمعلوم يحتاج إلى فاعل، وهو هنا «الزجاجُ».',
          },
        ],
      },
      {
        questionText: 'في الجملة: «تفتّحت الأزهارُ في الربيعِ»، الفاعل هو كلمة «الربيعِ».',
        questionType: 'true_false',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'false' },
        explanation: 'العبارة خاطئة؛ لأن «الأزهارُ» هي التي تفتّحت فهي الفاعل، أما «في الربيعِ» فجار ومجرور.',
        rationaleCorrect: 'صحيح! الفاعل هو «الأزهارُ» وليس «الربيعِ».',
        expectedErrorType: 'discrimination_error',
        hintsJson: ['اسأل نفسك: ما الذي تفتّح؟ الأزهار أم الربيع؟'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'true',
            optionText: 'عبارة صحيحة',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الربيعِ» اسم مجرور بحرف الجر «في»، والذي تفتّح هو «الأزهارُ».',
          },
          {
            optionKey: 'false',
            optionText: 'عبارة خاطئة',
            isCorrect: true,
            feedbackText: 'أحسنت! الفاعل هو «الأزهارُ» لأنها التي اتصفت بالتفتح.',
          },
        ],
      },
      {
        questionText: 'اكتب كلمة الفاعل فقط من الجملة التالية: «أشرقت الشمسُ صباحًا».',
        questionType: 'fill_blank',
        difficultyLevel: 2,
        answerKeyJson: {
          acceptedAnswers: ['الشمس', 'الشمسُ', 'شمس'],
          strictOrthography: false,
        },
        explanation: '«الشمسُ» هي الفاعل لأنها التي أشرقت بعد الفعل «أشرقت».',
        rationaleCorrect: 'إجابة دقيقة! «الشمسُ» هي الفاعل.',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: ['الفعل هو «أشرقت»، فما الذي أشرق؟'],
        gradeBand: '4-6',
      },
    ],
  },
  {
    skillCode: 'GR-FA-02',
    microSkillTag: 'ف-2',
    unitOrder: 2,
    title: 'الفاعل اسم ظاهر',
    description: 'أحدد الفاعل عندما يكون اسمًا مكتوبًا ظاهرًا في الجملة.',
    cognitiveLevel: 'application',
    isUnitMasteryExam: false,
    explanationContent:
      'يكون الفاعل اسمًا ظاهرًا حين يُذكر صراحةً بعد الفعل بصفته اسمًا (مفردًا أو مثنّى أو جمعًا) وليس ضميرًا.',
    learningObjectives: [
      'تمييز الفاعل الاسم الظاهر عن الفاعل الضمير.',
      'استخراج الفاعل الاسم الظاهر بصوره المختلفة (مفرد، مثنى، جمع).',
    ],
    commonErrors: ['الخلط بين الجملة التي فاعلها ظاهر والتي فاعلها ضمير'],
    questions: [
      {
        questionText: 'أيّ الجمل التالية جاء فيها الفاعل اسمًا ظاهرًا؟',
        questionType: 'mcq',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: 'في «نجحَ المجتهدونَ» جاء الفاعل «المجتهدونَ» اسمًا ظاهرًا صريحًا بعد الفعل.',
        rationaleCorrect: 'ممتاز! «المجتهدونَ» اسم ظاهر مكتوب صراحةً بعد الفعل.',
        expectedErrorType: 'discrimination_error',
        hintsJson: [
          'استبعد الجمل التي اتصل بالفعل فيها ضمير أو استتر فيها الفاعل.',
          'ابحث عن اسم صريح يظهر مكتوبًا بعد الفعل مباشرةً.',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'كتبتُ الدرسَ بخطٍّ جميلٍ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هنا الفاعل تاء الفاعل (ضمير متصل)، وليس اسمًا ظاهرًا.',
          },
          {
            optionKey: 'B',
            optionText: 'اقرأْ بصوتٍ واضحٍ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هنا الفاعل ضمير مستتر تقديره (أنتَ).',
          },
          {
            optionKey: 'C',
            optionText: 'نجحَ المجتهدونَ في المسابقةِ',
            isCorrect: true,
            feedbackText: 'صحيح! «المجتهدونَ» فاعل جاء اسمًا ظاهرًا.',
          },
          {
            optionKey: 'D',
            optionText: 'الطلابُ اجتهدوا في المذاكرةِ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«الطلابُ» مبتدأ قبل الفعل، أما فاعل «اجتهدوا» فهو واو الجماعة (ضمير متصل).',
          },
        ],
      },
      {
        questionText: 'في الجملة: «تعاونَ الصديقانِ على الخيرِ»، ما نوع الفاعل وما هو؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'A' },
        explanation: '«الصديقانِ» اسم ظاهر مثنّى يدل على من قام بفعل التعاون.',
        rationaleCorrect: 'أحسنت! «الصديقانِ» اسم ظاهر (مثنّى).',
        expectedErrorType: 'rule_application',
        hintsJson: ['هل «الصديقانِ» ضمير أم اسم مثنّى مكتوب صراحةً؟'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'اسم ظاهر: الصديقانِ',
            isCorrect: true,
            feedbackText: 'إجابة صحيحة! «الصديقانِ» اسم ظاهر مثنّى.',
          },
          {
            optionKey: 'B',
            optionText: 'ضمير متصل: ألف الاثنين',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'الألف في «الصديقانِ» علامة رفع المثنى وليست ضميرًا متصلًا بالفعل.',
          },
          {
            optionKey: 'C',
            optionText: 'ضمير مستتر تقديره هما',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفاعل مذكور صراحةً في الجملة، فلا يكون مستترًا.',
          },
          {
            optionKey: 'D',
            optionText: 'اسم ظاهر: الخيرِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الخيرِ» اسم مجرور بحرف الجر «على».',
          },
        ],
      },
      {
        questionText: 'في الجملة: «سافرتِ المعلماتُ إلى المؤتمرِ»، تاء «سافرتِ» هي الفاعل.',
        questionType: 'true_false',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'false' },
        explanation: 'التاء في «سافرتِ» هي تاء التأنيث الساكنة (حرف لا محل له من الإعراب)، والفاعل هو الاسم الظاهر «المعلماتُ».',
        rationaleCorrect: 'دقيق جدًا! تاء التأنيث ليست فاعلًا، بل الفاعل هو الاسم الظاهر «المعلماتُ».',
        expectedErrorType: 'discrimination_error',
        hintsJson: ['فرّق بين تاء التأنيث (حرف يدل على أن الفاعل مؤنث) وبين تاء الفاعل المتحركة.'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'true',
            optionText: 'عبارة صحيحة',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'تاء التأنيث حرف يدل على تأنيث الفاعل فقط، والفاعل الحقيقي هو «المعلماتُ».',
          },
          {
            optionKey: 'false',
            optionText: 'عبارة خاطئة',
            isCorrect: true,
            feedbackText: 'صحيح! الفاعل هو الاسم الظاهر «المعلماتُ».',
          },
        ],
      },
      {
        questionText: 'اكتب الفاعل الاسم الظاهر في الجملة: «شرحَ المعلمُ القاعدةَ بوضوحٍ».',
        questionType: 'fill_blank',
        difficultyLevel: 1,
        answerKeyJson: {
          acceptedAnswers: ['المعلم', 'المعلمُ', 'معلم'],
          strictOrthography: false,
        },
        explanation: '«المعلمُ» هو الاسم الظاهر الذي قام بفعل الشرح.',
        rationaleCorrect: 'ممتاز! «المعلمُ» اسم ظاهر فاعل.',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: ['اسأل: مَن الذي شرح القاعدة؟'],
        gradeBand: '4-6',
      },
    ],
  },
  {
    skillCode: 'GR-FA-03',
    microSkillTag: 'ف-3',
    unitOrder: 3,
    title: 'الفاعل مرفوع',
    description: 'أختار صورة الفاعل المرفوع وأميز علامة رفعه (الضمة، الألف، الواو).',
    cognitiveLevel: 'application',
    isUnitMasteryExam: false,
    explanationContent:
      'الفاعل مرفوع دائمًا: يُرفع بالضمة إذا كان مفردًا أو جمع تكسير أو جمع مؤنث سالمًا، وبالألف إذا كان مثنى، وبالواو إذا كان جمع مذكر سالمًا أو من الأسماء الخمسة.',
    learningObjectives: [
      'تطبيق حكم رفع الفاعل في المفرد والمثنى والجموع.',
      'ضبط علامة الرفع المناسبة حسب نوع الاسم.',
    ],
    commonErrors: ['استخدام الياء بدل الألف أو الواو في المثنى وجمع المذكر السالم', 'نصب الفاعل بالفتحة'],
    questions: [
      {
        questionText: 'اختر الجملة المضبوطة نحويًا من حيث علامة رفع الفاعل:',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'الفاعل جمع مذكر سالم، وعلامة رفع جمع المذكر السالم هي الواو: «المتسابقونَ».',
        rationaleCorrect: 'أحسنت! «المتسابقونَ» فاعل مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
        expectedErrorType: 'rule_application',
        hintsJson: [
          'انظر إلى نوع الفاعل: هل هو جمع مذكر سالم؟',
          'بماذا يُرفع جمع المذكر السالم؟ بالواو أم بالياء؟',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'وصلَ المتسابقينَ إلى خطِّ النهايةِ',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الياء علامة نصب وجر في جمع المذكر السالم، أما الفاعل فيُرفع بالواو.',
          },
          {
            optionKey: 'B',
            optionText: 'وصلَ المتسابقونَ إلى خطِّ النهايةِ',
            isCorrect: true,
            feedbackText: 'صحيح! «المتسابقونَ» مرفوع بالواو لأنه جمع مذكر سالم.',
          },
          {
            optionKey: 'C',
            optionText: 'وصلَ المتسابقَ إلى خطِّ النهايةِ',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الفتحة علامة نصب، بينما الفاعل المفرد يُرفع بالضمة.',
          },
          {
            optionKey: 'D',
            optionText: 'وصلَ المتسابقينِ إلى خطِّ النهايةِ',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'المثنى يُرفع بالألف («المتسابقانِ») لا بالياء.',
          },
        ],
      },
      {
        questionText: 'اكتشف الخطأ النحوي في الجملة: «أنجزَ المهندسينِ المشروعَ في موعدهِ».',
        questionType: 'error_spotting',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: '«المهندسينِ» فاعل مثنّى حقه الرفع بالألف، والصواب: «المهندسانِ».',
        rationaleCorrect: 'ممتاز! الصواب «المهندسانِ» لأن المثنى يُرفع بالألف.',
        expectedErrorType: 'rule_application',
        hintsJson: ['الفاعل مثنّى؛ تذكّر أن علامة رفع المثنى هي الألف.'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'أنجزَ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفعل «أنجزَ» سليم نحويًا ومبني على الفتح.',
          },
          {
            optionKey: 'B',
            optionText: 'المهندسينِ (الصواب: المهندسانِ)',
            isCorrect: true,
            feedbackText: 'أحسنت! الفاعل المثنى يُرفع بالألف لا بالياء.',
          },
          {
            optionKey: 'C',
            optionText: 'المشروعَ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«المشروعَ» مفعول به منصوب بالفتحة وهو صحيح.',
          },
          {
            optionKey: 'D',
            optionText: 'موعدهِ',
            isCorrect: false,
            distractorErrorType: 'prompt_reading_error',
            feedbackText: '«موعدهِ» اسم مجرور بالكسرة وهو صحيح.',
          },
        ],
      },
      {
        questionText: 'ما علامة رفع الفاعل في الجملة: «أبدعتِ الطالباتُ في الإلقاءِ»؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'A' },
        explanation: '«الطالباتُ» جمع مؤنث سالم، وجمع المؤنث السالم يُرفع بالضمة الظاهرة.',
        rationaleCorrect: 'صحيح! جمع المؤنث السالم يُرفع بالضمة.',
        expectedErrorType: 'rule_application',
        hintsJson: ['ما نوع كلمة «الطالباتُ»؟ وما علامة رفع هذا الجمع؟'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'الضمة الظاهرة',
            isCorrect: true,
            feedbackText: 'ممتاز! جمع المؤنث السالم يُرفع بالضمة.',
          },
          {
            optionKey: 'B',
            optionText: 'الألف',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الألف علامة رفع المثنى، وليست لجمع المؤنث السالم.',
          },
          {
            optionKey: 'C',
            optionText: 'الواو',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الواو لجمع المذكر السالم والأسماء الخمسة.',
          },
          {
            optionKey: 'D',
            optionText: 'الكسرة',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الكسرة علامة نصب وجر لجمع المؤنث السالم، أما الرفع فبالضمة.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «حضرَ أبوكَ الحفلَ»، علامة رفع الفاعل «أبوكَ» هي:',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: '«أبوكَ» من الأسماء الخمسة المضافة إلى غير ياء المتكلم، فيُرفع بالواو.',
        rationaleCorrect: 'رائع! الأسماء الخمسة تُرفع بالواو.',
        expectedErrorType: 'rule_application',
        hintsJson: ['هل «أبوكَ» من الأسماء الخمسة؟ تذكّر علامة رفعها.'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'الضمة',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الأسماء الخمسة تُرفع بعلامة فرعية هي الواو لا الضمة.',
          },
          {
            optionKey: 'B',
            optionText: 'الألف',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الألف علامة نصب الأسماء الخمسة لا رفعها.',
          },
          {
            optionKey: 'C',
            optionText: 'الواو',
            isCorrect: true,
            feedbackText: 'صحيح! «أبوكَ» فاعل مرفوع بالواو لأنه من الأسماء الخمسة.',
          },
          {
            optionKey: 'D',
            optionText: 'الفتحة',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الفتحة علامة نصب، والفاعل مرفوع دائمًا.',
          },
        ],
      },
    ],
  },
  {
    skillCode: 'GR-FA-04',
    microSkillTag: 'ف-4',
    unitOrder: 4,
    title: 'الفاعل ضمير متصل',
    description: 'أتعرّف الفاعل عندما يكون ضميرًا متصلًا بالفعل (تاء الفاعل، نا، واو الجماعة، ألف الاثنين، نون النسوة، ياء المخاطبة).',
    cognitiveLevel: 'application',
    isUnitMasteryExam: false,
    explanationContent:
      'ضمائر الرفع المتصلة التي تأتي فاعلًا هي: تاء الفاعل، و(نا) الفاعلين، وألف الاثنين، وواو الجماعة، ونون النسوة، وياء المخاطبة؛ وتُعرب ضميرًا متصلًا مبنيًا في محل رفع فاعل.',
    learningObjectives: [
      'استخراج ضمير الرفع المتصل الواقع فاعلًا.',
      'التمييز بين ضمائر الرفع المتصلة وتاء التأنيث أو ضمائر النصب.',
    ],
    commonErrors: ['الخلط بين تاء الفاعل وتاء التأنيث الساكنة', 'الخلط بين هاء الغائب/كاف الخطاب وضمائر الرفع'],
    questions: [
      {
        questionText: 'في الجملة: «حفظنا القصيدةَ كاملةً»، ما الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'الضمير المتصل «نا» (نا الفاعلين) في «حفظنا» هو الذي يدل على من قام بالحفظ.',
        rationaleCorrect: 'أحسنت! «نا» ضمير متصل مبني في محل رفع فاعل.',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: ['انظر إلى آخر الفعل «حفظنا»: ما الضمير المتصل به؟'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'القصيدةَ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«القصيدةَ» مفعول به منصوب، وليست من قام بالحفظ.',
          },
          {
            optionKey: 'B',
            optionText: 'الضمير المتصل (نا الفاعلين)',
            isCorrect: true,
            feedbackText: 'صحيح! «نا» في «حفظنا» ضمير متصل في محل رفع فاعل.',
          },
          {
            optionKey: 'C',
            optionText: 'ضمير مستتر تقديره نحن',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'الضمير هنا ظاهر متصل بالفعل («نا») وليس مستترًا.',
          },
          {
            optionKey: 'D',
            optionText: 'كاملةً',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«كاملةً» حال منصوبة وليست فاعلًا.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «الطالباتُ شاركنَ في المعرضِ»، ما الفاعل في الفعل «شاركنَ»؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: '«الطالباتُ» مبتدأ، أما فاعل الفعل «شاركنَ» فهو الضمير المتصل «نون النسوة».',
        rationaleCorrect: 'ممتاز! نون النسوة ضمير متصل مبني في محل رفع فاعل.',
        expectedErrorType: 'discrimination_error',
        hintsJson: [
          'تذكّر أن الفاعل لا يتقدّم على فعله.',
          'ما الحرف المتصل بآخر الفعل «شاركنَ»؟',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'الطالباتُ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: '«الطالباتُ» وقعت في بداية الجملة فهي مبتدأ، والفاعل يأتي بعد الفعل.',
          },
          {
            optionKey: 'B',
            optionText: 'المعرضِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«المعرضِ» اسم مجرور بحرف الجر «في».',
          },
          {
            optionKey: 'C',
            optionText: 'نون النسوة في «شاركنَ»',
            isCorrect: true,
            feedbackText: 'صحيح! نون النسوة ضمير متصل مبني في محل رفع فاعل.',
          },
          {
            optionKey: 'D',
            optionText: 'ضمير مستتر تقديره هنّ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'نون النسوة ضمير ظاهر متصل بالفعل وليست مستترة.',
          },
        ],
      },
      {
        questionText: 'أيّ فعل من الأفعال التالية يتصل به ضمير رفع في محل رفع فاعل؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'D' },
        explanation: 'ياء المخاطبة في «تكتبينَ» من ضمائر الرفع المتصلة (فاعل)، بينما التاء في «كتبتْ» للتأنيث، والهاء في «أكرمهُ» والكاف في «ساعدكَ» ضمائر نصب (مفعول به).',
        rationaleCorrect: 'دقيق جدًا! ياء المخاطبة في «تكتبينَ» ضمير رفع متصل في محل رفع فاعل.',
        expectedErrorType: 'discrimination_error',
        hintsJson: ['استبعد تاء التأنيث الساكنة، واستبعد ضمائر النصب (الهاء والكاف).'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'كتبتْ (بتاء التأنيث الساكنة)',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'تاء التأنيث الساكنة حرف لا محل له من الإعراب وليست ضميرًا.',
          },
          {
            optionKey: 'B',
            optionText: 'أكرمهُ (هاء الغائب)',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هاء الغائب إذا اتصلت بالفعل تكون مفعولًا به لا فاعلًا.',
          },
          {
            optionKey: 'C',
            optionText: 'ساعدكَ (كاف الخطاب)',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'كاف الخطاب مع الفعل ضمير نصب في محل نصب مفعول به.',
          },
          {
            optionKey: 'D',
            optionText: 'تكتبينَ (ياء المخاطبة)',
            isCorrect: true,
            feedbackText: 'أحسنت! ياء المخاطبة ضمير متصل مبني في محل رفع فاعل.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «العمالُ أتقنوا عملهم»، الفاعل هو واو الجماعة المتصلة بالفعل «أتقنوا».',
        questionType: 'true_false',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'true' },
        explanation: 'نعم، واو الجماعة ضمير متصل مبني في محل رفع فاعل، أما «العمالُ» فمبتدأ.',
        rationaleCorrect: 'صحيح! واو الجماعة هي الفاعل.',
        expectedErrorType: 'concept_misunderstanding',
        hintsJson: ['انظر إلى الضمير المتصل بآخر الفعل «أتقنوا».'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'true',
            optionText: 'عبارة صحيحة',
            isCorrect: true,
            feedbackText: 'أحسنت! واو الجماعة ضمير متصل في محل رفع فاعل.',
          },
          {
            optionKey: 'false',
            optionText: 'عبارة خاطئة',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'العبارة صحيحة؛ لأن «العمالُ» مبتدأ، وواو الجماعة في «أتقنوا» هي الفاعل.',
          },
        ],
      },
    ],
  },
  {
    skillCode: 'GR-FA-05',
    microSkillTag: 'ف-5',
    unitOrder: 5,
    title: 'الفاعل ضمير مستتر',
    description: 'أستدلّ على الفاعل غير المكتوب (المستتر) من صيغة الفعل والسياق.',
    cognitiveLevel: 'analysis',
    isUnitMasteryExam: false,
    explanationContent:
      'الفاعل الضمير المستتر لا يظهر له لفظ في الجملة، بل يُفهم من صيغة الفعل والسياق، وتقديره: (أنا، نحن، أنتَ، هو، هي).',
    learningObjectives: [
      'تمييز الجملة التي يستتر فيها الفاعل.',
      'تقدير الضمير المستتر بدقة حسب صيغة الفعل والسياق.',
    ],
    commonErrors: ['الظن بأن المبتدأ السابق للفعل هو الفاعل', 'الخطأ في تقدير الضمير المستتر'],
    questions: [
      {
        questionText: 'في الجملة: «احرصْ على وقتكَ»، ما تقدير الفاعل المستتر؟',
        questionType: 'mcq',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'فعل الأمر للمفرد المذكر «احرصْ» فاعله ضمير مستتر وجوبًا تقديره (أنتَ).',
        rationaleCorrect: 'أحسنت! فاعل فعل الأمر للمفرد المذكر مستتر وجوبًا تقديره (أنتَ).',
        expectedErrorType: 'rule_application',
        hintsJson: ['الفعل «احرصْ» فعل أمر موجّه لمفرد مذكر؛ مَن المخاطَب؟'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'هو',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'فعل الأمر موجّه لمخاطَب حاضر، وليس لغائب.',
          },
          {
            optionKey: 'B',
            optionText: 'أنتَ',
            isCorrect: true,
            feedbackText: 'صحيح! الفاعل ضمير مستتر وجوبًا تقديره (أنتَ).',
          },
          {
            optionKey: 'C',
            optionText: 'أنا',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'المتحدث يأمر مخاطَبًا ولا يأمر نفسه هنا.',
          },
          {
            optionKey: 'D',
            optionText: 'الكاف في وقتكَ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'الكاف متصلة بالاسم «وقت» فهي مضاف إليه وليست فاعلًا.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «نحبُّ القراءةَ النافعةَ»، ما تقدير الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 1,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: 'الفعل المضارع المبدوء بالنون الدالة على الجماعة «نحبُّ» فاعله ضمير مستتر وجوبًا تقديره (نحن).',
        rationaleCorrect: 'ممتاز! الفاعل ضمير مستتر تقديره (نحن).',
        expectedErrorType: 'rule_application',
        hintsJson: ['انظر إلى حرف المضارعة في بداية «نحبُّ» (النون).'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'القراءةَ (اسم ظاهر)',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«القراءةَ» وقع عليها فعل الحب فهي مفعول به.',
          },
          {
            optionKey: 'B',
            optionText: 'ضمير مستتر تقديره أنا',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: '(أنا) تكون مع المضارع المبدوء بالهمزة مثل «أحبُّ».',
          },
          {
            optionKey: 'C',
            optionText: 'ضمير مستتر تقديره نحن',
            isCorrect: true,
            feedbackText: 'صحيح! الفاعل مستتر وجوبًا تقديره (نحن).',
          },
          {
            optionKey: 'D',
            optionText: 'ضمير مستتر تقديره هم',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'النون في «نحبُّ» تدل على المتكلمين (نحن) لا الغائبين.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «الطالبةُ تفوّقتْ في الاختبارِ»، ما نوع فاعل الفعل «تفوّقتْ» وما تقديره؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: '«الطالبةُ» مبتدأ، والتاء في «تفوّقتْ» للتأنيث لا للفاعلية، لذا فالفاعل ضمير مستتر جوازًا تقديره (هي) يعود على الطالبة.',
        rationaleCorrect: 'تحليل نحوي رائع! الفاعل مستتر جوازًا تقديره (هي).',
        expectedErrorType: 'inference_error',
        hintsJson: [
          '«الطالبةُ» سبقت الفعل فهي مبتدأ وليست فاعلًا.',
          'التاء في «تفوّقتْ» تاء تأنيث ساكنة؛ إذن أين الفاعل؟',
        ],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'اسم ظاهر: الطالبةُ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفاعل لا يتقدم على فعله؛ «الطالبةُ» مبتدأ مرفوع.',
          },
          {
            optionKey: 'B',
            optionText: 'ضمير مستتر تقديره (هي)',
            isCorrect: true,
            feedbackText: 'صحيح! الفاعل ضمير مستتر تقديره (هي) يعود على الطالبة.',
          },
          {
            optionKey: 'C',
            optionText: 'ضمير متصل: تاء التأنيث',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'تاء التأنيث الساكنة حرف وليست ضميرًا.',
          },
          {
            optionKey: 'D',
            optionText: 'اسم ظاهر: الاختبارِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الاختبارِ» اسم مجرور بحرف الجر «في».',
          },
        ],
      },
      {
        questionText: 'اكتب الضمير المستتر المناسب (كلمة واحدة) لتقدير فاعل الجملة: «أكتبُ واجبي بانتظامٍ».',
        questionType: 'fill_blank',
        difficultyLevel: 2,
        answerKeyJson: {
          acceptedAnswers: ['أنا', 'انا'],
          strictOrthography: false,
        },
        explanation: 'الفعل المضارع المبدوء بهمزة المتكلم «أكتبُ» فاعله ضمير مستتر وجوبًا تقديره «أنا».',
        rationaleCorrect: 'أحسنت! التقدير هو «أنا».',
        expectedErrorType: 'rule_application',
        hintsJson: ['المضارع «أكتبُ» يبدأ بهمزة المتكلم المفرد.'],
        gradeBand: '4-6',
      },
    ],
  },
  {
    skillCode: 'GR-FA-06',
    microSkillTag: 'ف-6',
    unitOrder: 6,
    title: 'أميز الفاعل من المفعول به',
    description: 'أفرّق بدقة بين من أُسند إليه الفعل (الفاعل) وما وقع عليه أثر الفعل (المفعول به).',
    cognitiveLevel: 'analysis',
    isUnitMasteryExam: false,
    explanationContent:
      'الفاعل هو من قام بالفعل وحكمه الرفع، أما المفعول به فهو من وقع عليه الفعل وحكمه النصب؛ وقد يتقدم المفعول به على الفاعل، فنعتمد على المعنى وعلامة الإعراب لا على الترتيب فقط.',
    learningObjectives: [
      'التمييز الدلالي والإعرابي بين الفاعل والمفعول به.',
      'تجنّب الاعتماد الأعمى على الترتيب السطحي للكلمات.',
    ],
    commonErrors: ['افتراض أن الاسم الأول بعد الفعل دائمًا هو الفاعل', 'إغفال علامات الرفع والنصب'],
    questions: [
      {
        questionText: 'في الجملة: «أكلَ التفاحةَ الطفلُ الصغيرُ»، مَنِ الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'بالنظر إلى المعنى وعلامة الرفع (الضمة)، «الطفلُ» هو من قام بالأكل فهو الفاعل، بينما «التفاحةَ» مفعول به مقدّم منصوب بالفتحة.',
        rationaleCorrect: 'أحسنت! لم تنخدع بتقديم المفعول به، فالفاعل هو «الطفلُ».',
        expectedErrorType: 'discrimination_error',
        hintsJson: [
          'هل التفاحة هي التي أكلت أم الطفل؟',
          'انظر إلى حركة آخر الكلمتين: «التفاحةَ» بالفتحة و«الطفلُ» بالضمة.',
        ],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'التفاحةَ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«التفاحةَ» مفعول به مقدم وقع عليها الأكل وعلامتها الفتحة.',
          },
          {
            optionKey: 'B',
            optionText: 'الطفلُ',
            isCorrect: true,
            feedbackText: 'صحيح! «الطفلُ» هو الفاعل المرفوع بالضمة.',
          },
          {
            optionKey: 'C',
            optionText: 'الصغيرُ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الصغيرُ» نعت (صفة) للطفل وليس الفاعل نفسه.',
          },
          {
            optionKey: 'D',
            optionText: 'ضمير مستتر',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفاعل اسم ظاهر متأخر وهو «الطفلُ».',
          },
        ],
      },
      {
        questionText: 'في الجملة: «كافأَ المعلمَ المديرُ»، مَنِ الذي قدّم المكافأة (الفاعل)؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: 'علامة الإعراب تحسم المعنى هنا: «المديرُ» مرفوع بالضمة فهو الفاعل (الذي كافأ)، و«المعلمَ» منصوب بالفتحة فهو المفعول به (المُكافَأ).',
        rationaleCorrect: 'ممتاز جدًا! علامة الرفع في «المديرُ» حسمت أنه الفاعل.',
        expectedErrorType: 'rule_application',
        hintsJson: ['راقب الحركة على آخر كل اسم: الفاعل مرفوع بالضمة، والمفعول به منصوب بالفتحة.'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'المعلمَ',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: '«المعلمَ» منصوب بالفتحة، إذن هو المفعول به لا الفاعل.',
          },
          {
            optionKey: 'B',
            optionText: 'المديرُ',
            isCorrect: true,
            feedbackText: 'صحيح! «المديرُ» مرفوع بالضمة فهو الفاعل الذي قدّم المكافأة.',
          },
          {
            optionKey: 'C',
            optionText: 'كلاهما فاعل',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'أحدهما فاعل مرفوع والآخر مفعول به منصوب.',
          },
          {
            optionKey: 'D',
            optionText: 'لا يمكن التمييز بينهما',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'الحركات الإعرابية (الضمة والفتحة) تميّز الفاعل من المفعول به بوضوح تام.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «أسعدني نجاحُك»، الضمير المتصل «الياء» في «أسعدني» هو الفاعل.',
        questionType: 'true_false',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'false' },
        explanation: 'ياء المتكلم في «أسعدني» مفعول به (وقع عليّ الإسعاد)، أما الفاعل الذي سبّب السعادة فهو «نجاحُك».',
        rationaleCorrect: 'دقة عالية! «نجاحُك» هو الفاعل، وياء المتكلم مفعول به.',
        expectedErrorType: 'discrimination_error',
        hintsJson: ['اسأل نفسك: ما الشيء الذي سبّب السعادة؟ النجاح أم أنا؟'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'true',
            optionText: 'عبارة صحيحة',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'ياء المتكلم هنا مفعول به مقدم، والذي أحدث السعادة هو «نجاحُك» (الفاعل).',
          },
          {
            optionKey: 'false',
            optionText: 'عبارة خاطئة',
            isCorrect: true,
            feedbackText: 'أحسنت! الفاعل هو «نجاحُك»، وياء المتكلم مفعول به.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «شكرَ المؤمنينَ الإمامُ»، ما إعراب كلمة «المؤمنينَ»؟',
        questionType: 'mcq',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: '«المؤمنينَ» بالياء (علامة نصب جمع المذكر السالم) فهي مفعول به مقدم، بينما «الإمامُ» مرفوع بالضمة فهو الفاعل.',
        rationaleCorrect: 'ممتاز! الياء في «المؤمنينَ» تدل على أنه مفعول به منصوب.',
        expectedErrorType: 'rule_application',
        hintsJson: ['انتبه إلى الياء في «المؤمنينَ» والضمة في «الإمامُ».'],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'A',
            optionText: 'فاعل مرفوع',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'لو كان فاعلًا لقيل «المؤمنونَ» بالواو.',
          },
          {
            optionKey: 'B',
            optionText: 'مفعول به منصوب وعلامة نصبه الياء',
            isCorrect: true,
            feedbackText: 'صحيح! «المؤمنينَ» مفعول به مقدم منصوب بالياء.',
          },
          {
            optionKey: 'C',
            optionText: 'مبتدأ مؤخر',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'هذه جملة فعلية تبدأ بالفعل «شكرَ».',
          },
          {
            optionKey: 'D',
            optionText: 'اسم مجرور',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'لم يسبقه حرف جر.',
          },
        ],
      },
    ],
  },
  {
    skillCode: 'GR-FA-07',
    microSkillTag: 'ف-7',
    unitOrder: 7,
    title: 'تحديات الفاعل وتغيّر ترتيب الجملة',
    description: 'أحدد الفاعل بدقة مهما تغيّر ترتيب العناصر أو فصل بينه وبين الفعل جار ومجرور أو مشتتات.',
    cognitiveLevel: 'analysis',
    isUnitMasteryExam: false,
    explanationContent:
      'في التراكيب المركبة قد يفصل بين الفعل والفاعل جار ومجرور أو ظرف أو مفعول به، كما قد يتقدم الاسم المضاف أو المشتت، فيُكشف الفاعل بردّ الجملة إلى معناها الأصلي وتدقيق علامة الرفع.',
    learningObjectives: [
      'استخراج الفاعل عند وجود فواصل (جار ومجرور أو ظرف أو مفعول به مقدم).',
      'تمييز الفاعل في الجمل الطويلة الغنية بالمشتتات.',
    ],
    commonErrors: ['اختيار الاسم المجرور الواقع بعد الفعل مباشرةً كفاعل', 'اختيار المضاف إليه بدل المضاف الفاعل'],
    questions: [
      {
        questionText: 'في الجملة: «وقفَ في ساحةِ المدرسةِ صباحًا مديرُ التعليمِ»، ما الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: 'فُصل بين الفعل «وقفَ» والفاعل بالجار والمجرور «في ساحةِ المدرسةِ» والظرف «صباحًا»، والفاعل الحقيقي هو «مديرُ» (والتعليمِ مضاف إليه).',
        rationaleCorrect: 'ممتاز! لم تشتّتك الفواصل، فالفاعل هو «مديرُ».',
        expectedErrorType: 'discrimination_error',
        hintsJson: [
          'تجاوز الجار والمجرور «في ساحةِ المدرسةِ» والظرف «صباحًا».',
          'اسأل: مَن الذي وقف؟ ثم فرّق بين المضاف والمضاف إليه.',
        ],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'ساحةِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«ساحةِ» اسم مجرور بحرف الجر «في».',
          },
          {
            optionKey: 'B',
            optionText: 'المدرسةِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«المدرسةِ» مضاف إليه مجرور.',
          },
          {
            optionKey: 'C',
            optionText: 'مديرُ',
            isCorrect: true,
            feedbackText: 'صحيح! «مديرُ» فاعل مؤخر مرفوع وعلامة رفعه الضمة.',
          },
          {
            optionKey: 'D',
            optionText: 'التعليمِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«التعليمِ» مضاف إليه مجرور، أما الفاعل فهو «مديرُ».',
          },
        ],
      },
      {
        questionText: 'في الجملة: «أعجبَ الحاضرينَ في القاعةِ إلقاءُ الشاعرِ المبدعِ»، ما الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: '«الحاضرينَ» مفعول به مقدم منصوب بالياء، والذي أوقع الإعجاب هو «إلقاءُ» (فاعل مرفوع بالضمة).',
        rationaleCorrect: 'قراءة نحوية متقنة! «إلقاءُ» هو الفاعل المرفوع.',
        expectedErrorType: 'inference_error',
        hintsJson: ['ما الشيء الذي تسبّب في إعجاب الحاضرين؟'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'الحاضرينَ',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: '«الحاضرينَ» منصوب بالياء، فهو مفعول به مقدم.',
          },
          {
            optionKey: 'B',
            optionText: 'القاعةِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«القاعةِ» اسم مجرور بحرف الجر «في».',
          },
          {
            optionKey: 'C',
            optionText: 'إلقاءُ',
            isCorrect: true,
            feedbackText: 'صحيح! «إلقاءُ» فاعل مرفوع وعلامة رفعه الضمة.',
          },
          {
            optionKey: 'D',
            optionText: 'الشاعرِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الشاعرِ» مضاف إليه مجرور بالكسرة.',
          },
        ],
      },
      {
        questionText: 'في قوله تعالى: «إِنَّمَا يَخْشَى اللَّهَ مِنْ عِبَادِهِ الْعُلَمَاءُ»، ما الفاعل؟',
        questionType: 'mcq',
        difficultyLevel: 4,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: 'لفظ الجلالة «اللَّهَ» منصوب على التعظيم (مفعول به مقدم)، و«الْعُلَمَاءُ» مرفوع بالضمة فهو الفاعل المؤخر.',
        rationaleCorrect: 'أحسنت! «الْعُلَمَاءُ» فاعل مؤخر مرفوع بالضمة.',
        expectedErrorType: 'rule_application',
        hintsJson: ['تأمّل علامة النصب في «اللَّهَ» وعلامة الرفع في «الْعُلَمَاءُ».'],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'لفظ الجلالة «اللَّهَ»',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'لفظ الجلالة منصوب بالفتحة فهو مفعول به مقدم.',
          },
          {
            optionKey: 'B',
            optionText: 'عِبَادِهِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«عِبَادِهِ» اسم مجرور بحرف الجر «مِنْ».',
          },
          {
            optionKey: 'C',
            optionText: 'الْعُلَمَاءُ',
            isCorrect: true,
            feedbackText: 'صحيح! «الْعُلَمَاءُ» فاعل مؤخر مرفوع بالضمة الظاهرة.',
          },
          {
            optionKey: 'D',
            optionText: 'ضمير مستتر',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفاعل اسم ظاهر مؤخر هو «الْعُلَمَاءُ».',
          },
        ],
      },
      {
        questionText: 'في الجملة: «ما فازَ بالجائزةِ الكبرى إلا المجتهدانِ»، اكتب كلمة الفاعل فقط.',
        questionType: 'fill_blank',
        difficultyLevel: 3,
        answerKeyJson: {
          acceptedAnswers: ['المجتهدان', 'المجتهدانِ'],
          strictOrthography: false,
        },
        explanation: 'في الاستثناء المفرّغ نحذف «ما» و«إلا» لتستقيم الجملة: «فازَ المجتهدانِ بالجائزةِ»، فـ«المجتهدانِ» فاعل مرفوع بالألف.',
        rationaleCorrect: 'إجابة ممتازة! «المجتهدانِ» فاعل مرفوع بالألف لأنه مثنى.',
        expectedErrorType: 'inference_error',
        hintsJson: ['احذف النفي «ما» وأداة الاستثناء «إلا» واقرأ الجملة، مَنِ الذي فاز؟'],
        gradeBand: '7-9',
      },
    ],
  },
  {
    skillCode: 'GR-FA-08',
    microSkillTag: 'ف-8',
    unitOrder: 8,
    title: 'اختبار إتقان وحدة الفاعل',
    description: 'اختبار مختلط شامل لا يحدد لك نوع المهارة مسبقًا لقياس الإتقان الحقيقي لوحدة الفاعل كاملة.',
    cognitiveLevel: 'evaluation',
    isUnitMasteryExam: true,
    explanationContent:
      'يجمع اختبار إتقان وحدة الفاعل أسئلة متنوعة من جميع المهارات المصغرة (ف-١ إلى ف-٧) دون تلميحات، للتأكد من قدرتك المستقلة على تمييز الفاعل وضبطه في كل السياقات.',
    learningObjectives: [
      'إثبات الإتقان المستقل لجميع صور الفاعل وعلامات رفعه وتحديات الترتيب بلا تلميحات.',
    ],
    commonErrors: ['الاعتماد على نمط واحد متكرر في الأسئلة'],
    questions: [
      {
        questionText: 'في الجملة: «نصحَ أبنائي المعلمونَ المخلصونَ»، ما الفاعل وما علامة رفعه؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'B' },
        explanation: '«أبنائي» مفعول به مقدم، و«المعلمونَ» فاعل مؤخر مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم.',
        rationaleCorrect: 'أحسنت! «المعلمونَ» فاعل مرفوع بالواو.',
        expectedErrorType: 'discrimination_error',
        hintsJson: [],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'أبنائي — مرفوع بالضمة المقدرة',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«أبنائي» هم من وقع عليهم النصح (مفعول به مقدم).',
          },
          {
            optionKey: 'B',
            optionText: 'المعلمونَ — مرفوع بالواو',
            isCorrect: true,
            feedbackText: 'صحيح! «المعلمونَ» فاعل مؤخر مرفوع بالواو لأنه جمع مذكر سالم.',
          },
          {
            optionKey: 'C',
            optionText: 'المخلصونَ — مرفوع بالواو',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«المخلصونَ» نعت مرفوع للمعلمين وليس الفاعل نفسه.',
          },
          {
            optionKey: 'D',
            optionText: 'ضمير مستتر تقديره هو',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفاعل اسم ظاهر مؤخر وهو «المعلمونَ».',
          },
        ],
      },
      {
        questionText: 'أيّ الجمل التالية فاعلها ضمير مستتر؟',
        questionType: 'mcq',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: 'في «المتفوقُ يُتقنُ عملَه» فاعل «يُتقنُ» ضمير مستتر جوازًا تقديره (هو)، أما باقي الجمل ففاعلها ظاهر أو ضمير متصل.',
        rationaleCorrect: 'تحليل دقيق! الفاعل في «يُتقنُ» ضمير مستتر تقديره (هو).',
        expectedErrorType: 'discrimination_error',
        hintsJson: [],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'شاركنا في خدمةِ المجتمعِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هنا الفاعل ضمير متصل (نا الفاعلين).',
          },
          {
            optionKey: 'B',
            optionText: 'أثمرَ البستانُ فاكهةً طيبةً',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هنا الفاعل اسم ظاهر (البستانُ).',
          },
          {
            optionKey: 'C',
            optionText: 'المتفوقُ يُتقنُ عملَهُ دائمًا',
            isCorrect: true,
            feedbackText: 'صحيح! «المتفوقُ» مبتدأ وفاعل «يُتقنُ» ضمير مستتر تقديره (هو).',
          },
          {
            optionKey: 'D',
            optionText: 'فازَ المتسابقانِ بالجائزةِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: 'هنا الفاعل اسم ظاهر مثنى (المتسابقانِ).',
          },
        ],
      },
      {
        questionText: 'اكتشف الخطأ النحوي في الجملة: «تقدّمَ في المسابقةِ أخيكَ الأكبرُ».',
        questionType: 'error_spotting',
        difficultyLevel: 3,
        answerKeyJson: { correctOptionKey: 'C' },
        explanation: '«أخيكَ» فاعل مؤخر من الأسماء الخمسة وحقه الرفع بالواو، فالصواب «أخوكَ».',
        rationaleCorrect: 'ممتاز! الأسماء الخمسة تُرفع بالواو فتُكتب «أخوكَ».',
        expectedErrorType: 'rule_application',
        hintsJson: [],
        gradeBand: '7-9',
        options: [
          {
            optionKey: 'A',
            optionText: 'تقدّمَ',
            isCorrect: false,
            distractorErrorType: 'concept_misunderstanding',
            feedbackText: 'الفعل «تقدّمَ» صحيح.',
          },
          {
            optionKey: 'B',
            optionText: 'المسابقةِ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«المسابقةِ» اسم مجرور صحيح.',
          },
          {
            optionKey: 'C',
            optionText: 'أخيكَ (الصواب: أخوكَ)',
            isCorrect: true,
            feedbackText: 'صحيح! «أخوكَ» فاعل مؤخر مرفوع بالواو لأنه من الأسماء الخمسة.',
          },
          {
            optionKey: 'D',
            optionText: 'الأكبرُ',
            isCorrect: false,
            distractorErrorType: 'discrimination_error',
            feedbackText: '«الأكبرُ» نعت مرفوع صحيح.',
          },
        ],
      },
      {
        questionText: 'في الجملة: «تستشيرُ الطبيباتُ الخبراءَ قبلَ القرارِ»، الفاعل مرفوع بالضمة وهو كلمة «الطبيباتُ».',
        questionType: 'true_false',
        difficultyLevel: 2,
        answerKeyJson: { correctOptionKey: 'true' },
        explanation: '«الطبيباتُ» جمع مؤنث سالم وقع فاعلًا فيُرفع بالضمة، بينما «الخبراءَ» مفعول به منصوب.',
        rationaleCorrect: 'صحيح! «الطبيباتُ» فاعل مرفوع بالضمة.',
        expectedErrorType: 'rule_application',
        hintsJson: [],
        gradeBand: '4-6',
        options: [
          {
            optionKey: 'true',
            optionText: 'عبارة صحيحة',
            isCorrect: true,
            feedbackText: 'أحسنت! إجابة دقيقة.',
          },
          {
            optionKey: 'false',
            optionText: 'عبارة خاطئة',
            isCorrect: false,
            distractorErrorType: 'rule_application',
            feedbackText: 'العبارة صحيحة؛ فالطبيباتُ هنّ من يستشرنَ، وجمع المؤنث السالم يُرفع بالضمة.',
          },
        ],
      },
    ],
  },
];

export const AL_FAIL_UNIT: SeedUnitDefinition = {
  subjectCode: 'GR',
  unitCode: AL_FAIL_UNIT_CODE,
  title: 'وحدة الفاعل',
  subtitle: 'ثماني مهارات من التعرّف الأولي إلى اختبار الإتقان',
  description:
    'مسار نحوي تفاعلي متدرّج يقسّم باب الفاعل إلى سبع مهارات مصغّرة متسلسلة تنتهي باختبار إتقان مختلط ومستقل بلا تلميحات.',
  trackType: 'graded_grammar',
  grammarTier: 'intermediate',
  minGrade: 4,
  maxGrade: 9,
  sortOrder: 4,
  microSkills: AL_FAIL_MICRO_SKILLS,
};

export const ALL_DEFAULT_SKILL_UNITS: readonly SeedUnitDefinition[] = [
  // سلم النحو المتدرج (GR: 1..19 — تأسيسي، متوسط، متقدم للثانوية)
  KALIMA_UNIT,
  IRAB_UNIT,
  AL_MUBTADA_UNIT,
  AL_FAIL_UNIT,
  AL_MAFOOL_UNIT,
  KANA_UNIT,
  INNA_UNIT,
  MAJRUR_UNIT,
  MUDARI_UNIT,
  NAIB_FAIL_UNIT,
  MAFAEL_UNIT,
  NAAT_HAL_UNIT,
  TAWABI_UNIT,
  TAMYIZ_NIDA_UNIT,
  ASALIB_SARF_UNIT,
  GR_MABNIYAT_UNIT,
  GR_ADAD_UNIT,
  GR_JUMAL_UNIT,
  GR_TAQDIRI_UNIT,
  // سلم الإملاء والرسم (SP: 100..105)
  SP_TANWIN_UNIT,
  WASL_QATA_UNIT,
  TAA_HAA_UNIT,
  HAMZA_UNIT,
  ALIF_HAMZA_END_UNIT,
  TARQIM_HADHF_UNIT,
  // سلم الصرف والبنية (MO: 201..204)
  MIZAN_SARFI_UNIT,
  SAHIH_MUTAL_UNIT,
  MUSHTAQAT_UNIT,
  MASADIR_MUSHTAQ_ADV_UNIT,
  // سلم البلاغة والتذوق الأدبي (RH: 301..303)
  RH_BAYAN_UNIT,
  RH_MAANI_UNIT,
  RH_BADI_UNIT,
  // سلم القراءة والفهم القرائي (RD: 400..404 — الصفوف 1–12)
  RD_FOUND0_UNIT,
  RD_COMP1_UNIT,
  RD_CRIT2_UNIT,
  RD_INFO3_UNIT,
  RD_LIT4_UNIT,
  // سلم المفردات والثروة اللغوية (VC: 501..504 — الصفوف 1–12)
  VC_SEM1_UNIT,
  VC_ROOT2_UNIT,
  VC_DICT3_UNIT,
  VC_FIG4_UNIT,
  // سلم الكتابة والتعبير (WR: 600..604 — الصفوف 1–12)
  WR_SENT0_UNIT,
  WR_PARA1_UNIT,
  WR_FUNC2_UNIT,
  WR_NARR3_UNIT,
  WR_ACAD4_UNIT,
  // سلم الاستماع والتحدث والتواصل الشفهي (LC: 701..704 — الصفوف 1–12)
  LC_ACT1_UNIT,
  LC_ANAL2_UNIT,
  LC_SPEAK3_UNIT,
  LC_DEBATE4_UNIT,
];

export const CROSS_UNIT_PREREQUISITE_LINKS: readonly {
  prerequisiteCode: string;
  skillCode: string;
  strength: 'required' | 'recommended';
}[] = [
  // القراءة والفهم (RD)
  { prerequisiteCode: 'RD-U0-08', skillCode: 'RD-U1-01', strength: 'required' },
  { prerequisiteCode: 'RD-U1-08', skillCode: 'RD-U2-01', strength: 'required' },
  { prerequisiteCode: 'RD-U2-08', skillCode: 'RD-U3-01', strength: 'recommended' },
  { prerequisiteCode: 'RD-U3-08', skillCode: 'RD-U4-01', strength: 'recommended' },
  // المفردات والثروة اللغوية (VC)
  { prerequisiteCode: 'VC-U1-08', skillCode: 'VC-U2-01', strength: 'required' },
  { prerequisiteCode: 'VC-U2-08', skillCode: 'VC-U3-01', strength: 'required' },
  { prerequisiteCode: 'VC-U3-08', skillCode: 'VC-U4-01', strength: 'recommended' },
  // الكتابة والتعبير (WR)
  { prerequisiteCode: 'WR-U0-08', skillCode: 'WR-U1-01', strength: 'required' },
  { prerequisiteCode: 'WR-U1-08', skillCode: 'WR-U2-01', strength: 'required' },
  { prerequisiteCode: 'WR-U1-08', skillCode: 'WR-U3-01', strength: 'recommended' },
  { prerequisiteCode: 'WR-U2-08', skillCode: 'WR-U4-01', strength: 'required' },
  // الاستماع والتحدث والمناظرة (LC)
  { prerequisiteCode: 'LC-U1-08', skillCode: 'LC-U2-01', strength: 'required' },
  { prerequisiteCode: 'LC-U2-08', skillCode: 'LC-U3-01', strength: 'recommended' },
  { prerequisiteCode: 'LC-U3-08', skillCode: 'LC-U4-01', strength: 'required' },
  // الإملاء والنحو (SP & GR)
  { prerequisiteCode: 'SP-TN-08', skillCode: 'SP-TH-01', strength: 'recommended' },
  { prerequisiteCode: 'GR-KL-08', skillCode: 'GR-MN-01', strength: 'recommended' },
  { prerequisiteCode: 'GR-MN-08', skillCode: 'GR-FA-01', strength: 'recommended' },
  { prerequisiteCode: 'GR-TM-08', skillCode: 'GR-AD-01', strength: 'recommended' },
  { prerequisiteCode: 'GR-AS-08', skillCode: 'GR-JM-01', strength: 'recommended' },
  { prerequisiteCode: 'GR-IR-08', skillCode: 'GR-TQ-01', strength: 'recommended' },
  // روابط بينية بين المجالات اللغوية
  { prerequisiteCode: 'VC-U1-03', skillCode: 'RD-U1-05', strength: 'recommended' },
  { prerequisiteCode: 'RD-U1-08', skillCode: 'WR-U1-01', strength: 'recommended' },
];

let seedPromise: Promise<void> | null = null;

async function seedSingleUnit(
  unitDef: SeedUnitDefinition,
  subjectId: number
): Promise<void> {
  // 1. Ensure unit exists
  const existingUnits = await withDbRetry(() =>
    db
      .select()
      .from(skillUnits)
      .where(eq(skillUnits.unitCode, unitDef.unitCode))
      .limit(1)
  );

  let unitId = existingUnits[0]?.id;
  if (unitId && existingUnits[0]) {
    const existing = existingUnits[0];
    if (
      existing.sortOrder !== unitDef.sortOrder ||
      existing.grammarTier !== unitDef.grammarTier ||
      existing.trackType !== unitDef.trackType
    ) {
      await withDbRetry(() =>
        db
          .update(skillUnits)
          .set({
            sortOrder: unitDef.sortOrder,
            grammarTier: unitDef.grammarTier,
            trackType: unitDef.trackType,
            updatedAt: new Date(),
          })
          .where(eq(skillUnits.id, unitId!))
      );
    }
  } else if (!unitId) {
    const [insertedUnit] = await withDbRetry(() =>
      db
        .insert(skillUnits)
        .values({
          subjectId,
          unitCode: unitDef.unitCode,
          title: unitDef.title,
          subtitle: unitDef.subtitle,
          description: unitDef.description,
          trackType: unitDef.trackType,
          grammarTier: unitDef.grammarTier,
          minGrade: unitDef.minGrade,
          maxGrade: unitDef.maxGrade,
          sortOrder: unitDef.sortOrder,
          publishStatus: 'published',
        })
        .onConflictDoNothing({ target: skillUnits.unitCode })
        .returning({ id: skillUnits.id })
    );

    if (insertedUnit) {
      unitId = insertedUnit.id;
    } else {
      const [refetched] = await withDbRetry(() =>
        db
          .select({ id: skillUnits.id })
          .from(skillUnits)
          .where(eq(skillUnits.unitCode, unitDef.unitCode))
          .limit(1)
      );
      unitId = refetched?.id;
    }
  }

  if (!unitId) return;

  // 2. Ensure all micro-skills + their questions exist
  const skillIdsByOrder = new Map<number, number>();

  for (const ms of unitDef.microSkills) {
    const existingSkillRows = await withDbRetry(() =>
      db.select().from(skills).where(eq(skills.skillCode, ms.skillCode)).limit(1)
    );

    let skillId = existingSkillRows[0]?.id;
    if (!skillId) {
      const [insertedSkill] = await withDbRetry(() =>
        db
          .insert(skills)
          .values({
            subjectId,
            unitId,
            unitOrder: ms.unitOrder,
            microSkillTag: ms.microSkillTag,
            isUnitMasteryExam: ms.isUnitMasteryExam,
            skillCode: ms.skillCode,
            title: ms.title,
            description: ms.description,
            learningObjectivesJson: ms.learningObjectives,
            minGrade: unitDef.minGrade,
            maxGrade: unitDef.maxGrade,
            cognitiveLevel: ms.cognitiveLevel,
            difficultyLevelsJson: ms.isUnitMasteryExam ? [2, 3, 4] : [1, 2, 3],
            masteryCriteriaJson: {
              minMasteryScore: 80,
              minAttempts: ms.isUnitMasteryExam
                ? Math.max(4, ms.questions.length)
                : Math.min(4, Math.max(3, ms.questions.length)),
              minQuestionTypes: 1,
              verificationRequired: true,
            },
            commonErrorsJson: ms.commonErrors,
            explanationContent: ms.explanationContent,
            trackType: unitDef.trackType,
            grammarTier: unitDef.grammarTier,
            publishStatus: 'published',
          })
          .onConflictDoNothing({ target: skills.skillCode })
          .returning({ id: skills.id })
      );

      if (insertedSkill) {
        skillId = insertedSkill.id;
      } else {
        const [refetchedSkill] = await withDbRetry(() =>
          db
            .select({ id: skills.id })
            .from(skills)
            .where(eq(skills.skillCode, ms.skillCode))
            .limit(1)
        );
        skillId = refetchedSkill?.id;
      }
    } else if (existingSkillRows[0].unitId !== unitId) {
      await withDbRetry(() =>
        db
          .update(skills)
          .set({
            unitId,
            unitOrder: ms.unitOrder,
            microSkillTag: ms.microSkillTag,
            isUnitMasteryExam: ms.isUnitMasteryExam,
            updatedAt: new Date(),
          })
          .where(eq(skills.id, skillId!))
      );
    }

    if (!skillId) continue;
    skillIdsByOrder.set(ms.unitOrder, skillId);

    // Seed approved & published questions if this micro-skill has none yet
    const existingQuestions = await withDbRetry(() =>
      db
        .select({ id: questions.id })
        .from(questions)
        .where(and(eq(questions.skillId, skillId!), eq(questions.publishStatus, 'published')))
        .limit(1)
    );

    if (existingQuestions.length === 0) {
      for (const q of ms.questions) {
        const [insertedQ] = await withDbRetry(() =>
          db
            .insert(questions)
            .values({
              skillId,
              organizationId: null,
              questionText: q.questionText,
              questionType: q.questionType,
              difficultyLevel: q.difficultyLevel,
              answerKeyJson: q.answerKeyJson,
              explanation: q.explanation,
              rationaleCorrect: q.rationaleCorrect,
              commonWrongReasonsJson: [],
              expectedErrorType: q.expectedErrorType,
              hintsJson: q.hintsJson,
              expectedTimeSec: 45,
              gradeBand: q.gradeBand,
              aiGenerated: false,
              reviewStatus: 'approved',
              publishStatus: 'published',
            })
            .returning({ id: questions.id })
        );

        if (insertedQ && q.options && q.options.length > 0) {
          await withDbRetry(() =>
            db.insert(questionOptions).values(
              q.options!.map((opt, idx) => ({
                questionId: insertedQ.id,
                optionKey: opt.optionKey,
                optionText: opt.optionText,
                isCorrect: opt.isCorrect,
                distractorErrorType: opt.distractorErrorType ?? null,
                feedbackText: opt.feedbackText ?? null,
                sortOrder: idx + 1,
              }))
            )
          );
        }
      }
    }
  }

  // 3. Link sequential prerequisites (1 -> 2 -> ... -> N)
  for (let order = 2; order <= unitDef.microSkills.length; order += 1) {
    const prevId = skillIdsByOrder.get(order - 1);
    const currId = skillIdsByOrder.get(order);
    if (prevId && currId) {
      await withDbRetry(() =>
        db
          .insert(skillPrerequisites)
          .values({
            skillId: currId,
            prerequisiteSkillId: prevId,
            strength: order === unitDef.microSkills.length ? 'required' : 'recommended',
          })
          .onConflictDoNothing()
      );
    }
  }
}

export async function ensureDefaultSkillUnitsSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const subjectRows = await withDbRetry(() => db.select().from(subjects));
      const subjectIdByCode = new Map<string, number>();
      for (const row of subjectRows) {
        subjectIdByCode.set(row.code, row.id);
      }

      for (const unitDef of ALL_DEFAULT_SKILL_UNITS) {
        const subjectId = subjectIdByCode.get(unitDef.subjectCode);
        if (!subjectId) continue;
        await seedSingleUnit(unitDef, subjectId);
      }

      // Seed inter-unit & cross-domain prerequisite chains idempotently
      const linkedCodes = Array.from(
        new Set(
          CROSS_UNIT_PREREQUISITE_LINKS.flatMap((link) => [
            link.prerequisiteCode,
            link.skillCode,
          ])
        )
      );
      if (linkedCodes.length > 0) {
        const linkedSkills = await withDbRetry(() =>
          db
            .select({ id: skills.id, skillCode: skills.skillCode })
            .from(skills)
            .where(inArray(skills.skillCode, linkedCodes))
        );
        const skillIdByCode = new Map<string, number>();
        for (const row of linkedSkills) {
          skillIdByCode.set(row.skillCode, row.id);
        }

        for (const link of CROSS_UNIT_PREREQUISITE_LINKS) {
          const prereqId = skillIdByCode.get(link.prerequisiteCode);
          const targetId = skillIdByCode.get(link.skillCode);
          if (prereqId && targetId && prereqId !== targetId) {
            await withDbRetry(() =>
              db
                .insert(skillPrerequisites)
                .values({
                  skillId: targetId,
                  prerequisiteSkillId: prereqId,
                  strength: link.strength,
                })
                .onConflictDoNothing()
            );
          }
        }
      }
    } catch (error) {
      seedPromise = null;
      console.error('Failed to ensure default skill units seeded:', error);
    }
  })();

  return seedPromise;
}
