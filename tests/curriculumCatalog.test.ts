import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IRAB_UNIT,
  KALIMA_UNIT,
  MUDARI_UNIT,
  NAIB_FAIL_UNIT,
} from '../src/repositories/unitsData/batch1GrammarUnits.ts';
import {
  MIZAN_SARFI_UNIT,
  WASL_QATA_UNIT,
} from '../src/repositories/unitsData/batch1SpellingMorphUnits.ts';
import {
  MAFAEL_UNIT,
  TAMYIZ_NIDA_UNIT,
  TAWABI_UNIT,
} from '../src/repositories/unitsData/batch2GrammarUnits.ts';
import {
  ALIF_HAMZA_END_UNIT,
  MUSHTAQAT_UNIT,
  SAHIH_MUTAL_UNIT,
} from '../src/repositories/unitsData/batch2SpellingMorphUnits.ts';
import {
  ASALIB_SARF_UNIT,
  MASADIR_MUSHTAQ_ADV_UNIT,
  TARQIM_HADHF_UNIT,
} from '../src/repositories/unitsData/batch3CoreUnits.ts';
import {
  RH_BADI_UNIT,
  RH_BAYAN_UNIT,
  RH_MAANI_UNIT,
} from '../src/repositories/unitsData/batch3RhetoricUnits.ts';
import {
  LC_ACT1_UNIT,
  LC_ANAL2_UNIT,
} from '../src/repositories/unitsData/batch4ListeningUnits.ts';
import {
  RD_COMP1_UNIT,
  RD_CRIT2_UNIT,
} from '../src/repositories/unitsData/batch4ReadingUnits.ts';
import {
  VC_ROOT2_UNIT,
  VC_SEM1_UNIT,
} from '../src/repositories/unitsData/batch4VocabUnits.ts';
import {
  WR_FUNC2_UNIT,
  WR_PARA1_UNIT,
} from '../src/repositories/unitsData/batch4WritingUnits.ts';
import {
  AL_MAFOOL_UNIT,
  AL_MUBTADA_UNIT,
  KANA_UNIT,
} from '../src/repositories/unitsData/grammarUnitsA.ts';
import {
  INNA_UNIT,
  MAJRUR_UNIT,
  NAAT_HAL_UNIT,
} from '../src/repositories/unitsData/grammarUnitsB.ts';
import {
  HAMZA_UNIT,
  TAA_HAA_UNIT,
} from '../src/repositories/unitsData/spellingUnits.ts';
import {
  INFLECTION_MARKS,
  SENTENCE_LAB_EXERCISES,
  SENTENCE_ROLE_PALETTE,
  evaluateSentenceLabInflection,
  evaluateSentenceLabRoleTagging,
  type SentenceGrammaticalRole,
} from '../src/shared/competitiveFeatures.ts';
import {
  applySequentialUnitGating,
  isStaffRoleBypassingUnitLocks,
} from '../src/shared/skillUnits.ts';

const VALID_ERROR_TYPES = new Set([
  'concept_misunderstanding',
  'rule_application',
  'discrimination_error',
  'inference_error',
  'prompt_reading_error',
  'orthographic_linguistic_error',
  'prerequisite_gap',
]);

const TWENTY_SIX_CATALOG_UNITS = [
  KALIMA_UNIT,
  IRAB_UNIT,
  AL_MUBTADA_UNIT,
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
  WASL_QATA_UNIT,
  TAA_HAA_UNIT,
  HAMZA_UNIT,
  ALIF_HAMZA_END_UNIT,
  TARQIM_HADHF_UNIT,
  MIZAN_SARFI_UNIT,
  SAHIH_MUTAL_UNIT,
  MUSHTAQAT_UNIT,
  MASADIR_MUSHTAQ_ADV_UNIT,
  RH_BAYAN_UNIT,
  RH_MAANI_UNIT,
  RH_BADI_UNIT,
];

test('Full 27-unit curriculum catalog (26 data-module units + AL_FAIL = 27 units) has 208 valid micro-skills & canonical ordering across GR, SP, MO, RH', () => {
  assert.equal(TWENTY_SIX_CATALOG_UNITS.length, 26);

  const unitCodes = new Set<string>(['GR-UNIT-FAIL']);
  const skillCodes = new Set<string>();
  let totalMicroSkills = 0;
  let totalQuestions = 0;

  for (const unit of TWENTY_SIX_CATALOG_UNITS) {
    assert.ok(!unitCodes.has(unit.unitCode), `Duplicate unitCode: ${unit.unitCode}`);
    unitCodes.add(unit.unitCode);
    assert.ok(
      ['GR', 'SP', 'MO', 'RH'].includes(unit.subjectCode),
      `Unexpected subjectCode: ${unit.subjectCode}`
    );
    assert.equal(
      unit.microSkills.length,
      8,
      `Unit ${unit.unitCode} must have exactly 8 micro-skills`
    );

    const exams = unit.microSkills.filter((ms) => ms.isUnitMasteryExam);
    assert.equal(exams.length, 1, `Unit ${unit.unitCode} must have exactly 1 Mastery Exam`);
    assert.equal(exams[0].unitOrder, 8, `Mastery Exam in ${unit.unitCode} must be unitOrder 8`);

    unit.microSkills.forEach((ms, idx) => {
      totalMicroSkills += 1;
      assert.equal(ms.unitOrder, idx + 1, `Sequential unitOrder broken in ${ms.skillCode}`);
      assert.ok(!skillCodes.has(ms.skillCode), `Duplicate skillCode: ${ms.skillCode}`);
      skillCodes.add(ms.skillCode);
      assert.ok(ms.microSkillTag.trim().length > 0);
      assert.ok(ms.explanationContent.trim().length > 20);
      assert.ok(ms.questions.length >= 3, `${ms.skillCode} must have at least 3 questions`);

      for (const q of ms.questions) {
        totalQuestions += 1;
        assert.ok(q.questionText.trim().length > 10);
        assert.ok(
          VALID_ERROR_TYPES.has(q.expectedErrorType),
          `Invalid errorType in ${ms.skillCode}: ${q.expectedErrorType}`
        );
        assert.ok(q.hintsJson.length >= 2, `Missing hints in ${ms.skillCode}`);
        assert.ok(q.options && q.options.length >= 2, `Missing options in ${ms.skillCode}`);

        const correctKey = String(q.answerKeyJson.correctOptionKey);
        const correctOpts = q.options.filter((o) => o.isCorrect);
        assert.equal(
          correctOpts.length,
          1,
          `Question must have exactly 1 correct option in ${ms.skillCode}`
        );
        assert.equal(
          correctOpts[0].optionKey,
          correctKey,
          `answerKeyJson mismatch in ${ms.skillCode}`
        );

        for (const opt of q.options) {
          if (!opt.isCorrect && opt.distractorErrorType) {
            assert.ok(
              VALID_ERROR_TYPES.has(opt.distractorErrorType),
              `Invalid distractorErrorType in ${ms.skillCode}: ${opt.distractorErrorType}`
            );
          }
        }
      }
    });
  }

  // Verify canonical sortOrder ladder across domains
  assert.equal(KALIMA_UNIT.sortOrder, 1);
  assert.equal(IRAB_UNIT.sortOrder, 2);
  assert.equal(AL_MUBTADA_UNIT.sortOrder, 3);
  assert.equal(AL_MAFOOL_UNIT.sortOrder, 5);
  assert.equal(KANA_UNIT.sortOrder, 6);
  assert.equal(INNA_UNIT.sortOrder, 7);
  assert.equal(MAJRUR_UNIT.sortOrder, 8);
  assert.equal(MUDARI_UNIT.sortOrder, 9);
  assert.equal(NAIB_FAIL_UNIT.sortOrder, 10);
  assert.equal(MAFAEL_UNIT.sortOrder, 11);
  assert.equal(NAAT_HAL_UNIT.sortOrder, 12);
  assert.equal(TAWABI_UNIT.sortOrder, 13);
  assert.equal(TAMYIZ_NIDA_UNIT.sortOrder, 14);
  assert.equal(ASALIB_SARF_UNIT.sortOrder, 15);
  assert.equal(WASL_QATA_UNIT.sortOrder, 101);
  assert.equal(TAA_HAA_UNIT.sortOrder, 102);
  assert.equal(HAMZA_UNIT.sortOrder, 103);
  assert.equal(ALIF_HAMZA_END_UNIT.sortOrder, 104);
  assert.equal(TARQIM_HADHF_UNIT.sortOrder, 105);
  assert.equal(MIZAN_SARFI_UNIT.sortOrder, 201);
  assert.equal(SAHIH_MUTAL_UNIT.sortOrder, 202);
  assert.equal(MUSHTAQAT_UNIT.sortOrder, 203);
  assert.equal(MASADIR_MUSHTAQ_ADV_UNIT.sortOrder, 204);
  assert.equal(RH_BAYAN_UNIT.sortOrder, 301);
  assert.equal(RH_MAANI_UNIT.sortOrder, 302);
  assert.equal(RH_BADI_UNIT.sortOrder, 303);

  assert.equal(totalMicroSkills, 208);
  assert.ok(
    totalQuestions >= 640,
    `Expected >= 640 diagnostic questions across 26 units, got ${totalQuestions}`
  );
});

test('Batch 4 Arabic expansion catalog (8 units across RD, VC, WR, LC) has 64 valid micro-skills and 192+ verified questions', () => {
  const BATCH4_UNITS = [
    RD_COMP1_UNIT,
    RD_CRIT2_UNIT,
    VC_SEM1_UNIT,
    VC_ROOT2_UNIT,
    WR_PARA1_UNIT,
    WR_FUNC2_UNIT,
    LC_ACT1_UNIT,
    LC_ANAL2_UNIT,
  ];

  assert.equal(BATCH4_UNITS.length, 8);

  const unitCodes = new Set<string>();
  const skillCodes = new Set<string>();
  const subjectCounts = new Map<string, number>();
  let totalMicroSkills = 0;
  let totalQuestions = 0;

  for (const unit of BATCH4_UNITS) {
    assert.ok(!unitCodes.has(unit.unitCode), `Duplicate unitCode: ${unit.unitCode}`);
    unitCodes.add(unit.unitCode);
    assert.ok(
      ['RD', 'VC', 'WR', 'LC'].includes(unit.subjectCode),
      `Unexpected Batch 4 subjectCode: ${unit.subjectCode}`
    );
    subjectCounts.set(unit.subjectCode, (subjectCounts.get(unit.subjectCode) ?? 0) + 1);
    assert.equal(unit.microSkills.length, 8, `Unit ${unit.unitCode} must have exactly 8 micro-skills`);

    const exams = unit.microSkills.filter((ms) => ms.isUnitMasteryExam);
    assert.equal(exams.length, 1, `Unit ${unit.unitCode} must have exactly 1 Mastery Exam`);
    assert.equal(exams[0].unitOrder, 8, `Mastery Exam in ${unit.unitCode} must be unitOrder 8`);

    unit.microSkills.forEach((ms, idx) => {
      totalMicroSkills += 1;
      assert.equal(ms.unitOrder, idx + 1, `Sequential unitOrder broken in ${ms.skillCode}`);
      assert.ok(!skillCodes.has(ms.skillCode), `Duplicate skillCode: ${ms.skillCode}`);
      skillCodes.add(ms.skillCode);
      assert.ok(ms.microSkillTag.trim().length > 0);
      assert.ok(ms.explanationContent.trim().length > 20);
      assert.ok(ms.questions.length >= 3, `${ms.skillCode} must have at least 3 questions`);

      for (const q of ms.questions) {
        totalQuestions += 1;
        assert.ok(q.questionText.trim().length > 10);
        assert.ok(
          VALID_ERROR_TYPES.has(q.expectedErrorType),
          `Invalid errorType in ${ms.skillCode}: ${q.expectedErrorType}`
        );
        assert.ok(q.hintsJson.length >= 2, `Missing hints in ${ms.skillCode}`);
        assert.ok(q.options && q.options.length >= 2, `Missing options in ${ms.skillCode}`);

        const correctKey = String(q.answerKeyJson.correctOptionKey);
        const correctOpts = q.options.filter((o) => o.isCorrect);
        assert.equal(
          correctOpts.length,
          1,
          `Question must have exactly 1 correct option in ${ms.skillCode}`
        );
        assert.equal(
          correctOpts[0].optionKey,
          correctKey,
          `answerKeyJson mismatch in ${ms.skillCode}`
        );

        for (const opt of q.options) {
          if (!opt.isCorrect && opt.distractorErrorType) {
            assert.ok(
              VALID_ERROR_TYPES.has(opt.distractorErrorType),
              `Invalid distractorErrorType in ${ms.skillCode}: ${opt.distractorErrorType}`
            );
          }
        }
      }
    });
  }

  assert.equal(subjectCounts.get('RD'), 2);
  assert.equal(subjectCounts.get('VC'), 2);
  assert.equal(subjectCounts.get('WR'), 2);
  assert.equal(subjectCounts.get('LC'), 2);
  assert.equal(RD_COMP1_UNIT.sortOrder, 401);
  assert.equal(RD_CRIT2_UNIT.sortOrder, 402);
  assert.equal(VC_SEM1_UNIT.sortOrder, 501);
  assert.equal(VC_ROOT2_UNIT.sortOrder, 502);
  assert.equal(WR_PARA1_UNIT.sortOrder, 601);
  assert.equal(WR_FUNC2_UNIT.sortOrder, 602);
  assert.equal(LC_ACT1_UNIT.sortOrder, 701);
  assert.equal(LC_ANAL2_UNIT.sortOrder, 702);
  assert.equal(totalMicroSkills, 64);
  assert.ok(totalQuestions >= 192, `Expected >= 192 questions across 8 units, got ${totalQuestions}`);
});

test('Interactive Visual Sentence Lab covers all 27 curriculum units with 86 valid exercises', () => {
  assert.equal(SENTENCE_LAB_EXERCISES.length, 86);

  const expectedUnitCodes = new Set([
    'GR-UNIT-KALIMA',
    'GR-UNIT-IRAB',
    'GR-UNIT-MUBTADA',
    'GR-UNIT-FAIL',
    'GR-UNIT-MAFOOL',
    'GR-UNIT-KANA',
    'GR-UNIT-INNA',
    'GR-UNIT-MAJRUR',
    'GR-UNIT-MUDARI',
    'GR-UNIT-NAIB',
    'GR-UNIT-MAFAEL',
    'GR-UNIT-NAAT-HAL',
    'GR-UNIT-TAWABI',
    'GR-UNIT-TAMYIZ',
    'GR-UNIT-ASALIB',
    'SP-UNIT-WASL',
    'SP-UNIT-TAA',
    'SP-UNIT-HAMZA',
    'SP-UNIT-ALIF',
    'SP-UNIT-TARQIM',
    'MO-UNIT-MIZAN',
    'MO-UNIT-SAHIH',
    'MO-UNIT-MUSHTAQ',
    'MO-UNIT-MASADIR',
    'RH-UNIT-BAYAN',
    'RH-UNIT-MAANI',
    'RH-UNIT-BADI',
  ]);

  const seenUnits = new Set<string>();
  const seenCodes = new Set<string>();
  const paletteRoles = new Set(SENTENCE_ROLE_PALETTE.map((r) => r.role));
  const markByCode = new Map(INFLECTION_MARKS.map((m) => [m.code, m]));

  for (const ex of SENTENCE_LAB_EXERCISES) {
    assert.ok(!seenCodes.has(ex.code), `Duplicate exercise code: ${ex.code}`);
    seenCodes.add(ex.code);
    seenUnits.add(ex.unitCode);

    for (const r of ex.relevantRoles) {
      assert.ok(paletteRoles.has(r), `Role ${r} missing from SENTENCE_ROLE_PALETTE in ${ex.code}`);
    }

    const perfectRoles: Record<number, SentenceGrammaticalRole> = {};
    for (const tok of ex.tokens) {
      if (tok.role !== 'other') {
        assert.ok(
          ex.relevantRoles.includes(tok.role),
          `Token role ${tok.role} not in relevantRoles for ${ex.code}`
        );
        perfectRoles[tok.index] = tok.role;
      }
    }

    const roleEval = evaluateSentenceLabRoleTagging(ex.code, perfectRoles);
    assert.equal(roleEval.isCorrect, true, `Perfect role tagging failed for ${ex.code}`);
    assert.equal(roleEval.scoreAwarded, 100);

    const markMeta = markByCode.get(ex.inflectionTarget.correctMark);
    assert.ok(markMeta, `Unknown mark ${ex.inflectionTarget.correctMark} in ${ex.code}`);
    assert.equal(
      markMeta.category,
      ex.labCategory,
      `Mark category mismatch in ${ex.code}: ${markMeta.category} vs ${ex.labCategory}`
    );
    assert.ok(
      ex.inflectionTarget.tokenIndex >= 0 && ex.inflectionTarget.tokenIndex < ex.tokens.length,
      `Invalid tokenIndex in ${ex.code}`
    );

    const markEval = evaluateSentenceLabInflection(ex.code, ex.inflectionTarget.correctMark);
    assert.equal(markEval.isCorrect, true, `Correct mark evaluation failed for ${ex.code}`);
    assert.equal(markEval.scoreAwarded, 100);
  }

  assert.deepEqual(seenUnits, expectedUnitCodes);
});

test('Strict Sequential Unit Gating enforces domain-scoped unlocking, diagnostic exemption, and educator bypass', () => {
  const sampleUnits = [
    {
      id: 1,
      subjectCode: 'GR',
      title: 'وحدة أقسام الكلمة',
      sortOrder: 1,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 2,
      totalMicroSkillsCount: 8,
    },
    {
      id: 2,
      subjectCode: 'GR',
      title: 'وحدة المعرب والمبني',
      sortOrder: 2,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
    {
      id: 3,
      subjectCode: 'GR',
      title: 'وحدة المبتدأ والخبر',
      sortOrder: 3,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
    {
      id: 10,
      subjectCode: 'SP',
      title: 'وحدة همزة الوصل والقطع',
      sortOrder: 101,
      publishStatus: 'published' as const,
      examVerified: true,
      completedMicroSkillsCount: 8,
      totalMicroSkillsCount: 8,
    },
    {
      id: 11,
      subjectCode: 'SP',
      title: 'وحدة التاء المربوطة',
      sortOrder: 102,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
    {
      id: 20,
      subjectCode: 'MO',
      title: 'وحدة الميزان الصرفي',
      sortOrder: 201,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
    {
      id: 30,
      subjectCode: 'RH',
      title: 'وحدة علم البيان',
      sortOrder: 301,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
    {
      id: 31,
      subjectCode: 'RH',
      title: 'وحدة علم المعاني',
      sortOrder: 302,
      publishStatus: 'published' as const,
      examVerified: false,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 8,
    },
  ];

  // 1. Student progression without diagnostic exemption
  const studentGated = applySequentialUnitGating(sampleUnits, {
    bypassLocksForStaff: isStaffRoleBypassingUnitLocks('student'),
  });

  // GR: unit 1 open, unit 2 & 3 locked
  assert.equal(studentGated[0].isLocked, false);
  assert.equal(studentGated[0].sequenceIndexInSubject, 1);
  assert.equal(studentGated[1].isLocked, true);
  assert.equal(studentGated[1].unlockRequirementUnitId, 1);
  assert.equal(studentGated[1].unlockRequirementUnitTitle, 'وحدة أقسام الكلمة');
  assert.equal(studentGated[2].isLocked, true);
  assert.equal(studentGated[2].unlockRequirementUnitId, 2);

  // SP: unit 1 mastered (examVerified) -> unit 2 automatically unlocked independently of GR!
  assert.equal(studentGated[3].isLocked, false);
  assert.equal(studentGated[3].isMastered, true);
  assert.equal(studentGated[4].isLocked, false);
  assert.equal(studentGated[4].sequenceIndexInSubject, 2);

  // MO: unit 1 unlocked independently of GR & SP!
  assert.equal(studentGated[5].isLocked, false);
  assert.equal(studentGated[5].sequenceIndexInSubject, 1);

  // RH: unit 1 unlocked independently of GR, SP, MO; unit 2 locked until RH-1 mastered!
  assert.equal(studentGated[6].isLocked, false);
  assert.equal(studentGated[6].sequenceIndexInSubject, 1);
  assert.equal(studentGated[7].isLocked, true);
  assert.equal(studentGated[7].unlockRequirementUnitId, 30);

  // 2. Diagnostic placement exemption on unit 1 unlocks unit 2 for student
  const diagGated = applySequentialUnitGating(sampleUnits, {
    bypassLocksForStaff: false,
    diagnosticMasteredUnitIds: new Set([1]),
  });
  assert.equal(diagGated[0].isMastered, true);
  assert.equal(diagGated[1].isLocked, false);
  assert.equal(diagGated[2].isLocked, true);

  // 3. Staff bypass unlocks all units while flagging staffBypassUnlocked
  assert.equal(isStaffRoleBypassingUnitLocks('teacher'), true);
  assert.equal(isStaffRoleBypassingUnitLocks('academic_supervisor'), true);
  assert.equal(isStaffRoleBypassingUnitLocks('organization_admin'), true);
  assert.equal(isStaffRoleBypassingUnitLocks('platform_super_admin'), true);
  assert.equal(isStaffRoleBypassingUnitLocks('student'), false);

  const staffGated = applySequentialUnitGating(sampleUnits, {
    bypassLocksForStaff: isStaffRoleBypassingUnitLocks('teacher'),
  });
  assert.equal(staffGated.every((u) => !u.isLocked), true);
  assert.equal(staffGated[1].staffBypassUnlocked, true);
});
