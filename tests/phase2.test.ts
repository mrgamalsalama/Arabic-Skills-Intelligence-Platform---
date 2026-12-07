import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidGradeRange,
  isValidSkillCode,
  wouldCreatePrerequisiteCycle,
  type PrerequisiteEdge,
} from '../src/shared/skills.ts';
import { hasPermission } from '../src/shared/rbac.ts';

test('Skills Map: validates canonical Arabic domain skill codes (RD..LC)', () => {
  assert.equal(isValidSkillCode('RD-01-02'), true);
  assert.equal(isValidSkillCode('VC-02-01'), true);
  assert.equal(isValidSkillCode('GR-03-01'), true);
  assert.equal(isValidSkillCode('MO-01-01'), true);
  assert.equal(isValidSkillCode('SP-02-01'), true);
  assert.equal(isValidSkillCode('WR-03-01'), true);
  assert.equal(isValidSkillCode('RH-02-01'), true);
  assert.equal(isValidSkillCode('LC-01-01'), true);

  // Invalid domain prefix or format
  assert.equal(isValidSkillCode('XX-01-01'), false);
  assert.equal(isValidSkillCode('RD-1-02'), false);
  assert.equal(isValidSkillCode('RD0102'), false);
  assert.equal(isValidSkillCode(''), false);
});

test('Skills Map: enforces valid multi-grade spans (1..12, min <= max)', () => {
  assert.equal(isValidGradeRange(1, 12), true);
  assert.equal(isValidGradeRange(4, 4), true);
  assert.equal(isValidGradeRange(3, 9), true);

  assert.equal(isValidGradeRange(0, 6), false);
  assert.equal(isValidGradeRange(5, 13), false);
  assert.equal(isValidGradeRange(8, 5), false);
  assert.equal(isValidGradeRange(2.5, 6), false);
});

test('Prerequisite DAG: prevents direct self-loops and transitive cycles while allowing diamond DAGs', () => {
  // Existing graph: 2 -> 1, 3 -> 2, 4 -> 2, 5 -> 3, 5 -> 4 (valid diamond DAG)
  const edges: PrerequisiteEdge[] = [
    { skillId: 2, prerequisiteSkillId: 1 },
    { skillId: 3, prerequisiteSkillId: 2 },
    { skillId: 4, prerequisiteSkillId: 2 },
    { skillId: 5, prerequisiteSkillId: 3 },
    { skillId: 5, prerequisiteSkillId: 4 },
  ];

  // Self-loop must be rejected
  assert.equal(wouldCreatePrerequisiteCycle(2, 2, edges), true);

  // Direct 2-node cycle (1 requires 2 while 2 requires 1) must be rejected
  assert.equal(wouldCreatePrerequisiteCycle(1, 2, edges), true);

  // Deep transitive cycle (1 requires 5 -> 5 requires 3 -> 3 requires 2 -> 2 requires 1) must be rejected
  assert.equal(wouldCreatePrerequisiteCycle(1, 5, edges), true);

  // Adding another valid dependency in a diamond (5 requires 1) must be allowed
  assert.equal(wouldCreatePrerequisiteCycle(5, 1, edges), false);

  // Adding an edge to an unrelated node (6 requires 5) must be allowed
  assert.equal(wouldCreatePrerequisiteCycle(6, 5, edges), false);
});

test('Skills Map RBAC: restricts central content editing to Platform Super Admin and review to Supervisor/Admin', () => {
  assert.equal(hasPermission('platform_super_admin', 'platform:manage_central_content'), true);
  assert.equal(hasPermission('organization_admin', 'platform:manage_central_content'), false);
  assert.equal(hasPermission('academic_supervisor', 'platform:manage_central_content'), false);
  assert.equal(hasPermission('teacher', 'platform:manage_central_content'), false);
  assert.equal(hasPermission('student', 'platform:manage_central_content'), false);

  // Review workflow permission
  assert.equal(hasPermission('platform_super_admin', 'academic:review_content'), true);
  assert.equal(hasPermission('academic_supervisor', 'academic:review_content'), true);
  assert.equal(hasPermission('teacher', 'academic:review_content'), false);
  assert.equal(hasPermission('student', 'academic:review_content'), false);
});
