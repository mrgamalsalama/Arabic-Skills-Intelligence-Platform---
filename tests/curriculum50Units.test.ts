import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_DEFAULT_SKILL_UNITS,
  CROSS_UNIT_PREREQUISITE_LINKS,
} from '../src/repositories/skillUnitsSeed.ts';
import { ERROR_TYPES } from '../src/shared/questions.ts';

describe('المنهج العربي الشامل للصفوف 1–12 (50 وحدة / 400 مهارة مصغّرة)', () => {
  it('يضم 50 وحدة منهجية بالضبط و400 مهارة مصغّرة موزعة بتوازن على المجالات الثمانية', () => {
    assert.equal(ALL_DEFAULT_SKILL_UNITS.length, 50);

    const bySubject = new Map<string, number>();
    let totalMicroSkills = 0;

    for (const unit of ALL_DEFAULT_SKILL_UNITS) {
      assert.equal(
        unit.microSkills.length,
        8,
        `الوحدة ${unit.unitCode} يجب أن تضم 8 مهارات مصغّرة`
      );
      totalMicroSkills += unit.microSkills.length;
      bySubject.set(unit.subjectCode, (bySubject.get(unit.subjectCode) ?? 0) + 1);
    }

    assert.equal(totalMicroSkills, 400);
    assert.deepEqual(Object.fromEntries(bySubject), {
      GR: 19,
      SP: 6,
      MO: 4,
      RH: 3,
      RD: 5,
      VC: 4,
      WR: 5,
      LC: 4,
    });
  });

  it('يغطي الصفوف الدراسية كاملة من الصف الأول (1) حتى الثاني عشر (12) بلا أكواد أو ترتيبات مكررة', () => {
    const unitCodes = new Set<string>();
    const sortOrders = new Set<number>();
    const skillCodes = new Set<string>();
    let minGradeSeen = 99;
    let maxGradeSeen = 0;

    for (const unit of ALL_DEFAULT_SKILL_UNITS) {
      assert.ok(!unitCodes.has(unit.unitCode), `كود وحدة مكرر: ${unit.unitCode}`);
      unitCodes.add(unit.unitCode);

      assert.ok(!sortOrders.has(unit.sortOrder), `ترتيب sortOrder مكرر: ${unit.sortOrder}`);
      sortOrders.add(unit.sortOrder);

      assert.ok(unit.minGrade >= 1 && unit.maxGrade <= 12 && unit.minGrade <= unit.maxGrade);
      minGradeSeen = Math.min(minGradeSeen, unit.minGrade);
      maxGradeSeen = Math.max(maxGradeSeen, unit.maxGrade);

      unit.microSkills.forEach((ms, idx) => {
        assert.equal(ms.unitOrder, idx + 1, `ترتيب غير متسلسل في ${ms.skillCode}`);
        assert.equal(
          ms.isUnitMasteryExam,
          idx === 7,
          `اختبار الإتقان يجب أن يكون المهارة الثامنة فقط في ${ms.skillCode}`
        );
        assert.ok(!skillCodes.has(ms.skillCode), `كود مهارة مكرر: ${ms.skillCode}`);
        skillCodes.add(ms.skillCode);
      });
    }

    assert.equal(minGradeSeen, 1);
    assert.equal(maxGradeSeen, 12);
    assert.equal(skillCodes.size, 400);
  });

  it('يتحقق من سلامة كل سؤال وخياراته ونوع الخطأ التشخيصي في جميع الوحدات الخمسين', () => {
    const validErrorTypes = new Set<string>(ERROR_TYPES);

    for (const unit of ALL_DEFAULT_SKILL_UNITS) {
      for (const ms of unit.microSkills) {
        assert.ok(
          ms.questions.length >= 3,
          `المهارة ${ms.skillCode} يجب أن تحتوي على 3 أسئلة على الأقل`
        );

        for (const q of ms.questions) {
          assert.ok(q.questionText.trim().length > 5, `نص سؤال فارغ في ${ms.skillCode}`);
          assert.ok(
            validErrorTypes.has(q.expectedErrorType),
            `نوع خطأ غير صالح ${q.expectedErrorType} في ${ms.skillCode}`
          );

          if (q.options && q.options.length > 0) {
            const correctOptions = q.options.filter((o) => o.isCorrect);
            assert.equal(
              correctOptions.length,
              1,
              `يجب أن يكون هناك خيار صحيح واحد فقط في ${ms.skillCode}: ${q.questionText}`
            );

            const keyFromAnswer = (q.answerKeyJson as { correctOptionKey?: string })
              .correctOptionKey;
            if (keyFromAnswer) {
              assert.equal(
                correctOptions[0].optionKey,
                keyFromAnswer,
                `عدم تطابق answerKeyJson مع الخيار الصحيح في ${ms.skillCode}`
              );
            }

            for (const opt of q.options) {
              if (!opt.isCorrect && opt.distractorErrorType) {
                assert.ok(
                  validErrorTypes.has(opt.distractorErrorType),
                  `distractorErrorType غير صالح ${opt.distractorErrorType} في ${ms.skillCode}`
                );
              }
            }
          }
        }
      }
    }
  });

  it('يشكّل شبكة المتطلبات القبلية (داخل الوحدات وبين الوحدات) رسمًا بيانيًا موجهًا خاليًا من الدورات (DAG)', () => {
    const allSkillCodes = new Set<string>();
    const adjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    for (const unit of ALL_DEFAULT_SKILL_UNITS) {
      for (const ms of unit.microSkills) {
        allSkillCodes.add(ms.skillCode);
        adjacency.set(ms.skillCode, []);
        inDegree.set(ms.skillCode, 0);
      }
      for (let i = 0; i < unit.microSkills.length - 1; i++) {
        const from = unit.microSkills[i].skillCode;
        const to = unit.microSkills[i + 1].skillCode;
        adjacency.get(from)!.push(to);
        inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
      }
    }

    for (const link of CROSS_UNIT_PREREQUISITE_LINKS) {
      assert.ok(
        allSkillCodes.has(link.prerequisiteCode),
        `كود متطلب قبلي غير موجود: ${link.prerequisiteCode}`
      );
      assert.ok(
        allSkillCodes.has(link.skillCode),
        `كود مهارة مستهدفة غير موجود: ${link.skillCode}`
      );
      adjacency.get(link.prerequisiteCode)!.push(link.skillCode);
      inDegree.set(link.skillCode, (inDegree.get(link.skillCode) ?? 0) + 1);
    }

    // Kahn's topological sort algorithm
    const queue: string[] = [];
    for (const [code, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(code);
    }

    let visitedCount = 0;
    while (queue.length > 0) {
      const current = queue.shift()!;
      visitedCount++;
      for (const next of adjacency.get(current) ?? []) {
        const newDeg = (inDegree.get(next) ?? 0) - 1;
        inDegree.set(next, newDeg);
        if (newDeg === 0) queue.push(next);
      }
    }

    assert.equal(
      visitedCount,
      allSkillCodes.size,
      'توجد دورة (Cycle) في شبكة المتطلبات القبلية للمهارات!'
    );
  });
});
