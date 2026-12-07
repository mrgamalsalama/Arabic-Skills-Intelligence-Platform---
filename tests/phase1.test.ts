import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_ROLES,
  ROLE_METADATA,
  canAccessOrganization,
  hasPermission,
  isValidOrgRole,
  isValidUserRole,
} from '../src/shared/rbac.ts';
import { ONBOARDING_TOURS } from '../src/components/onboarding/onboardingConfig.ts';
import { createRateLimiter } from '../src/middleware/rateLimit.ts';

test('RBAC: enforces least-privilege permissions across all 6 roles', () => {
  // Platform Super Admin
  assert.equal(hasPermission('platform_super_admin', 'platform:manage_organizations'), true);
  assert.equal(hasPermission('platform_super_admin', 'org:manage_members'), true);

  // Organization Admin cannot manage other organizations globally
  assert.equal(hasPermission('organization_admin', 'platform:manage_organizations'), false);
  assert.equal(hasPermission('organization_admin', 'org:manage_members'), true);
  assert.equal(hasPermission('organization_admin', 'org:manage_classrooms'), true);
  assert.equal(hasPermission('organization_admin', 'org:view_audit_logs'), true);

  // Academic Supervisor can review & view classrooms, cannot mutate members/settings
  assert.equal(hasPermission('academic_supervisor', 'academic:review_content'), true);
  assert.equal(hasPermission('academic_supervisor', 'academic:view_all_classrooms'), true);
  assert.equal(hasPermission('academic_supervisor', 'org:manage_members'), false);
  assert.equal(hasPermission('academic_supervisor', 'org:manage_settings'), false);

  // Teacher is restricted to own classrooms & assignments
  assert.equal(hasPermission('teacher', 'teacher:view_own_classrooms'), true);
  assert.equal(hasPermission('teacher', 'teacher:manage_assignments'), true);
  assert.equal(hasPermission('teacher', 'academic:view_all_classrooms'), false);
  assert.equal(hasPermission('teacher', 'org:manage_members'), false);
  assert.equal(hasPermission('teacher', 'org:view_audit_logs'), false);

  // Student is strictly isolated to own learning & progress
  assert.equal(hasPermission('student', 'student:practice_skills'), true);
  assert.equal(hasPermission('student', 'student:view_own_progress'), true);
  assert.equal(hasPermission('student', 'teacher:view_own_classrooms'), false);
  assert.equal(hasPermission('student', 'org:manage_members'), false);

  // Parent is strictly limited to children progress
  assert.equal(hasPermission('parent', 'parent:view_children_progress'), true);
  assert.equal(hasPermission('parent', 'student:practice_skills'), false);
  assert.equal(hasPermission('parent', 'org:view_audit_logs'), false);
});

test('Multi-Tenant Isolation: blocks cross-organization access and suspended memberships', () => {
  const teacherMemberships = [
    { organizationId: 101, status: 'active' },
    { organizationId: 202, status: 'suspended' },
  ];

  assert.equal(
    canAccessOrganization({
      platformRole: 'standard',
      memberships: teacherMemberships,
      targetOrganizationId: 101,
    }),
    true
  );

  // Cross-tenant attempt to another school must be blocked
  assert.equal(
    canAccessOrganization({
      platformRole: 'standard',
      memberships: teacherMemberships,
      targetOrganizationId: 303,
    }),
    false
  );

  // Suspended membership must be blocked
  assert.equal(
    canAccessOrganization({
      platformRole: 'standard',
      memberships: teacherMemberships,
      targetOrganizationId: 202,
    }),
    false
  );

  // Super admin can manage explicit tenant context
  assert.equal(
    canAccessOrganization({
      platformRole: 'platform_super_admin',
      memberships: [],
      targetOrganizationId: 303,
    }),
    true
  );
});

test('Role validators reject invalid role strings', () => {
  assert.equal(isValidUserRole('teacher'), true);
  assert.equal(isValidUserRole('platform_super_admin'), true);
  assert.equal(isValidUserRole('root'), false);

  assert.equal(isValidOrgRole('student'), true);
  assert.equal(isValidOrgRole('platform_super_admin'), false);
});

test('First-Time Interactive Onboarding: every role has distinct Arabic steps with DOM targets', () => {
  for (const role of ALL_ROLES) {
    assert.ok(ROLE_METADATA[role].labelAr.length > 0, `Missing Arabic label for ${role}`);
    const tour = ONBOARDING_TOURS[role];
    assert.ok(Array.isArray(tour) && tour.length >= 4, `Role ${role} should have >= 4 steps`);

    const ids = new Set<string>();
    for (const step of tour) {
      assert.ok(!ids.has(step.id), `Duplicate step id ${step.id}`);
      ids.add(step.id);
      assert.ok(step.title.trim().length > 0);
      assert.ok(step.description.trim().length > 0);
      assert.ok(step.practicalExample.trim().length > 0);
      assert.ok(step.targetTourId, `Step ${step.id} must anchor to a DOM targetTourId`);
    }
  }

  // Student guide uses encouraging tone and never labels the student as failing
  const studentCopy = ONBOARDING_TOURS.student.map((s) => `${s.title} ${s.description}`).join(' ');
  assert.equal(studentCopy.includes('فاشل'), false);
});

test('Rate Limiter: allows up to limit then blocks with HTTP 429', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
  let passed = 0;
  let blockedStatus = 0;
  let retryHeader = '';

  const mockReq = {
    headers: { 'x-forwarded-for': '203.0.113.10' },
    socket: { remoteAddress: '203.0.113.10' },
    baseUrl: '/api',
  } as unknown as Parameters<typeof limiter>[0];

  const mockRes = {
    setHeader(name: string, val: string) {
      if (name === 'Retry-After') retryHeader = val;
    },
    status(code: number) {
      blockedStatus = code;
      return { json: () => undefined };
    },
  } as unknown as Parameters<typeof limiter>[1];

  limiter(mockReq, mockRes, () => {
    passed += 1;
  });
  limiter(mockReq, mockRes, () => {
    passed += 1;
  });
  limiter(mockReq, mockRes, () => {
    passed += 1;
  });

  assert.equal(passed, 2);
  assert.equal(blockedStatus, 429);
  assert.ok(Number(retryHeader) >= 1);
});
