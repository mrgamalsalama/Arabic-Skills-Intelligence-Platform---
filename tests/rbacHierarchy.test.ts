import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canDelegatePermissionsTo,
  canPreviewRole,
  getAllowedPreviewRoles,
  getGrantablePermissionsForTarget,
  hasEffectivePermission,
  hasPermission,
  sanitizeDelegatedPermissions,
} from '../src/shared/rbac.ts';

describe('RBAC Hierarchy, Unit Authoring & Role Preview Matrix', () => {
  it('enforces unit creation & publishing separation across roles', () => {
    // Student, Parent, and Organization Admin cannot create or publish skill units
    for (const role of ['student', 'parent', 'organization_admin'] as const) {
      assert.equal(hasPermission(role, 'academic:publish_units'), false);
      assert.equal(hasPermission(role, 'teacher:propose_units'), false);
    }

    // Teacher can propose draft units by default, but cannot publish directly without delegation
    assert.equal(hasPermission('teacher', 'teacher:propose_units'), true);
    assert.equal(hasPermission('teacher', 'academic:publish_units'), false);

    // Academic Supervisor and Platform Super Admin can publish units directly
    assert.equal(hasPermission('academic_supervisor', 'academic:publish_units'), true);
    assert.equal(hasPermission('platform_super_admin', 'academic:publish_units'), true);
  });

  it('enforces hierarchical role preview rules for all 6 roles', () => {
    // Platform Super Admin can preview all 6 roles
    assert.deepEqual(getAllowedPreviewRoles('platform_super_admin'), [
      'platform_super_admin',
      'organization_admin',
      'academic_supervisor',
      'teacher',
      'student',
      'parent',
    ]);

    // Organization Admin (مدير المدرسة) can preview Supervisor, Teacher, Student, Parent — never Super Admin
    assert.deepEqual(getAllowedPreviewRoles('organization_admin'), [
      'organization_admin',
      'academic_supervisor',
      'teacher',
      'student',
      'parent',
    ]);
    assert.equal(canPreviewRole('organization_admin', 'platform_super_admin'), false);
    assert.equal(canPreviewRole('organization_admin', 'academic_supervisor'), true);
    assert.equal(canPreviewRole('organization_admin', 'teacher'), true);
    assert.equal(canPreviewRole('organization_admin', 'student'), true);
    assert.equal(canPreviewRole('organization_admin', 'parent'), true);

    // Academic Supervisor (المشرف الأكاديمي) can preview Teacher, Student, Parent — never Admin
    assert.deepEqual(getAllowedPreviewRoles('academic_supervisor'), [
      'academic_supervisor',
      'teacher',
      'student',
      'parent',
    ]);
    assert.equal(canPreviewRole('academic_supervisor', 'organization_admin'), false);
    assert.equal(canPreviewRole('academic_supervisor', 'teacher'), true);
    assert.equal(canPreviewRole('academic_supervisor', 'student'), true);
    assert.equal(canPreviewRole('academic_supervisor', 'parent'), true);

    // Teacher (المعلم) can preview Student and Parent — never Supervisor or Admin
    assert.deepEqual(getAllowedPreviewRoles('teacher'), ['teacher', 'student', 'parent']);
    assert.equal(canPreviewRole('teacher', 'academic_supervisor'), false);
    assert.equal(canPreviewRole('teacher', 'organization_admin'), false);
    assert.equal(canPreviewRole('teacher', 'student'), true);
    assert.equal(canPreviewRole('teacher', 'parent'), true);

    // Student & Parent cannot preview other roles
    assert.deepEqual(getAllowedPreviewRoles('student'), ['student']);
    assert.deepEqual(getAllowedPreviewRoles('parent'), ['parent']);
    assert.equal(canPreviewRole('student', 'teacher'), false);
    assert.equal(canPreviewRole('parent', 'student'), false);
  });

  it('enforces hierarchical permission delegation matrix without privilege escalation', () => {
    // School Admin can delegate to Academic Supervisor and Teacher, but never to Student or Parent
    assert.equal(canDelegatePermissionsTo('organization_admin', 'academic_supervisor'), true);
    assert.equal(canDelegatePermissionsTo('organization_admin', 'teacher'), true);
    assert.equal(canDelegatePermissionsTo('organization_admin', 'student'), false);
    assert.equal(canDelegatePermissionsTo('organization_admin', 'parent'), false);
    assert.equal(canDelegatePermissionsTo('organization_admin', 'organization_admin'), false);

    // Academic Supervisor can delegate to Teacher only
    assert.equal(canDelegatePermissionsTo('academic_supervisor', 'teacher'), true);
    assert.equal(canDelegatePermissionsTo('academic_supervisor', 'academic_supervisor'), false);
    assert.equal(canDelegatePermissionsTo('academic_supervisor', 'organization_admin'), false);
    assert.equal(canDelegatePermissionsTo('academic_supervisor', 'student'), false);

    // Teacher, Student, Parent cannot delegate permissions
    assert.equal(canDelegatePermissionsTo('teacher', 'student'), false);
    assert.equal(canDelegatePermissionsTo('student', 'parent'), false);
    assert.equal(canDelegatePermissionsTo('parent', 'student'), false);

    // Supervisor can grant academic:publish_units to Teacher, NOT org:manage_classrooms
    const supervisorGrantable = getGrantablePermissionsForTarget('academic_supervisor', 'teacher');
    assert.equal(supervisorGrantable.includes('academic:publish_units'), true);
    assert.equal(supervisorGrantable.includes('academic:review_content'), true);
    assert.equal(supervisorGrantable.includes('org:manage_classrooms'), false);
    assert.equal(supervisorGrantable.includes('org:manage_members'), false);
  });

  it('sanitizes delegated permissions and evaluates effective permissions safely', () => {
    // Teacher granted academic:publish_units + attempted escalation platform:manage_organizations
    const sanitized = sanitizeDelegatedPermissions('teacher', [
      'academic:publish_units',
      'academic:review_content',
      'platform:manage_organizations',
      'org:manage_members',
    ]);
    assert.deepEqual(sanitized, ['academic:publish_units', 'academic:review_content']);

    // Effective permissions honor valid delegations and reject escalations
    assert.equal(
      hasEffectivePermission('teacher', 'academic:publish_units', ['academic:publish_units']),
      true
    );
    assert.equal(
      hasEffectivePermission('teacher', 'platform:manage_organizations', [
        'platform:manage_organizations',
      ]),
      false
    );

    // Student & Parent NEVER gain delegated privileges even if tampered in DB
    assert.equal(
      hasEffectivePermission('student', 'academic:publish_units', ['academic:publish_units']),
      false
    );
    assert.equal(
      hasEffectivePermission('parent', 'org:view_reports', ['org:view_reports']),
      false
    );
  });
});
