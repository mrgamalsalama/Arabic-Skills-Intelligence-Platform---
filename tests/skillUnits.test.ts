import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeUnitMasteryProgress,
  pickRecommendedUnitMicroSkillId,
} from '../src/shared/skillUnits.ts';

test('Skill Units: computes overall mastery percentage, verified counts, and exam verification accurately', () => {
  const empty = computeUnitMasteryProgress([]);
  assert.equal(empty.overallMasteryPercent, 0);
  assert.equal(empty.totalMicroSkillsCount, 0);
  assert.equal(empty.examVerified, false);

  const partial = computeUnitMasteryProgress([
    { masteryScore: 100, verificationStatus: 'verified', isUnitMasteryExam: false },
    { masteryScore: 80, verificationStatus: 'candidate', isUnitMasteryExam: false },
    { masteryScore: 40, verificationStatus: 'in_progress', isUnitMasteryExam: false },
    { masteryScore: 0, verificationStatus: 'unverified', isUnitMasteryExam: true },
  ]);
  assert.equal(partial.overallMasteryPercent, 55);
  assert.equal(partial.completedMicroSkillsCount, 1);
  assert.equal(partial.totalMicroSkillsCount, 4);
  assert.equal(partial.examVerified, false);

  const completed = computeUnitMasteryProgress([
    { masteryScore: 95, verificationStatus: 'verified', isUnitMasteryExam: false },
    { masteryScore: 90, verificationStatus: 'verified', isUnitMasteryExam: true },
  ]);
  assert.equal(completed.overallMasteryPercent, 93);
  assert.equal(completed.completedMicroSkillsCount, 2);
  assert.equal(completed.examVerified, true);
});

test('Skill Units: recommends first unverified micro-skill in order, then unit mastery exam', () => {
  const nextRegular = pickRecommendedUnitMicroSkillId([
    { skillId: 103, unitOrder: 3, verificationStatus: 'unverified', isUnitMasteryExam: false },
    { skillId: 101, unitOrder: 1, verificationStatus: 'verified', isUnitMasteryExam: false },
    { skillId: 102, unitOrder: 2, verificationStatus: 'in_progress', isUnitMasteryExam: false },
    { skillId: 108, unitOrder: 8, verificationStatus: 'unverified', isUnitMasteryExam: true },
  ]);
  assert.equal(nextRegular, 102);

  const nextExam = pickRecommendedUnitMicroSkillId([
    { skillId: 101, unitOrder: 1, verificationStatus: 'verified', isUnitMasteryExam: false },
    { skillId: 102, unitOrder: 2, verificationStatus: 'verified', isUnitMasteryExam: false },
    { skillId: 108, unitOrder: 8, verificationStatus: 'unverified', isUnitMasteryExam: true },
  ]);
  assert.equal(nextExam, 108);

  const allDone = pickRecommendedUnitMicroSkillId([
    { skillId: 101, unitOrder: 1, verificationStatus: 'verified', isUnitMasteryExam: false },
    { skillId: 108, unitOrder: 8, verificationStatus: 'verified', isUnitMasteryExam: true },
  ]);
  assert.equal(allDone, null);
});
