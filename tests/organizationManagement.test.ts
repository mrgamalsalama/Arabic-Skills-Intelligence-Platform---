import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeExtendedEndDate,
  computeSubscriptionDurationMeta,
  matchesOrganizationDeleteConfirmation,
} from '../src/shared/organizationManagement.ts';

test('Organization Management: classifies open, healthy, expiring_soon, and expired subscription durations', () => {
  const now = new Date('2026-06-01T12:00:00Z');

  const open = computeSubscriptionDurationMeta(null, now);
  assert.equal(open.state, 'open');
  assert.equal(open.daysRemaining, null);

  const healthy = computeSubscriptionDurationMeta('2026-08-01T12:00:00Z', now);
  assert.equal(healthy.state, 'healthy');
  assert.ok((healthy.daysRemaining ?? 0) > 30);

  const expiringSoon = computeSubscriptionDurationMeta('2026-06-10T12:00:00Z', now);
  assert.equal(expiringSoon.state, 'expiring_soon');
  assert.equal(expiringSoon.daysRemaining, 9);

  const expired = computeSubscriptionDurationMeta('2026-05-20T12:00:00Z', now);
  assert.equal(expired.state, 'expired');
  assert.ok((expired.daysRemaining ?? 0) < 0);
});

test('Organization Management: extends future subscriptions from current endsAt and expired/open from now', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  const futureEnd = new Date('2026-07-01T00:00:00Z');
  const pastEnd = new Date('2026-05-01T00:00:00Z');

  // Extending a future end date by 30 days adds onto July 1 -> July 31
  const fromFuture = computeExtendedEndDate(futureEnd, 30, now);
  assert.equal(fromFuture.toISOString().slice(0, 10), '2026-07-31');

  // Extending an expired subscription by 30 days starts fresh from now (June 1 -> July 1)
  const fromPast = computeExtendedEndDate(pastEnd, 30, now);
  assert.equal(fromPast.toISOString().slice(0, 10), '2026-07-01');

  // Extending an open-ended subscription sets duration from now
  const fromOpen = computeExtendedEndDate(null, 90, now);
  assert.equal(fromOpen.toISOString().slice(0, 10), '2026-08-30');
});

test('Organization Management: delete confirmation strictly requires exact schoolCode or exact Arabic name', () => {
  const target = { schoolCode: 'SCH-4821', name: 'مدرسة الفصاحة النموذجية' };

  assert.equal(matchesOrganizationDeleteConfirmation('SCH-4821', target), true);
  assert.equal(matchesOrganizationDeleteConfirmation(' sch-4821 ', target), true);
  assert.equal(matchesOrganizationDeleteConfirmation('مدرسة الفصاحة النموذجية', target), true);

  assert.equal(matchesOrganizationDeleteConfirmation('', target), false);
  assert.equal(matchesOrganizationDeleteConfirmation('SCH-0000', target), false);
  assert.equal(matchesOrganizationDeleteConfirmation('الفصاحة', target), false);
});
