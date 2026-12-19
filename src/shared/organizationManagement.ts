export type OrganizationStatus = 'active' | 'trial' | 'suspended';

export const ORGANIZATION_STATUS_LABELS: Record<
  OrganizationStatus,
  { labelAr: string; className: string }
> = {
  active: { labelAr: 'نشطة', className: 'text-[#15803D]' },
  trial: { labelAr: 'تجريبية', className: 'text-[#0369A1]' },
  suspended: { labelAr: 'موقوفة مؤقتًا', className: 'text-[#B45309]' },
};

export interface SubscriptionDurationMeta {
  daysRemaining: number | null; // null means open-ended (no endsAt)
  state: 'open' | 'healthy' | 'expiring_soon' | 'expired';
  labelAr: string;
}

/**
 * Computes remaining subscription duration relative to `now`.
 * - open: endsAt is null
 * - expired: daysRemaining < 0
 * - expiring_soon: 0 <= daysRemaining <= 14
 * - healthy: daysRemaining > 14
 */
export function computeSubscriptionDurationMeta(
  endsAt: string | Date | null | undefined,
  now: Date = new Date()
): SubscriptionDurationMeta {
  if (!endsAt) {
    return {
      daysRemaining: null,
      state: 'open',
      labelAr: 'مدة مفتوحة',
    };
  }

  const endDate = endsAt instanceof Date ? endsAt : new Date(endsAt);
  if (Number.isNaN(endDate.getTime())) {
    return {
      daysRemaining: null,
      state: 'open',
      labelAr: 'مدة مفتوحة',
    };
  }

  const diffMs = endDate.getTime() - now.getTime();
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return {
      daysRemaining,
      state: 'expired',
      labelAr: `منتهية منذ ${Math.abs(daysRemaining)} يوم`,
    };
  }

  if (daysRemaining === 0) {
    return {
      daysRemaining: 0,
      state: 'expiring_soon',
      labelAr: 'تنتهي اليوم',
    };
  }

  if (daysRemaining <= 14) {
    return {
      daysRemaining,
      state: 'expiring_soon',
      labelAr: `متبقي ${daysRemaining} يوم`,
    };
  }

  return {
    daysRemaining,
    state: 'healthy',
    labelAr: `متبقي ${daysRemaining} يوم`,
  };
}

/**
 * Extends a subscription by `addDays`.
 * If current `endsAt` is in the future, extends from `endsAt`.
 * If `endsAt` is null or already expired, extends from `now`.
 */
export function computeExtendedEndDate(
  currentEndsAt: string | Date | null | undefined,
  addDays: number,
  now: Date = new Date()
): Date {
  const safeDays = Math.max(1, Math.min(3650, Math.round(addDays)));
  let base = now;

  if (currentEndsAt) {
    const parsed = currentEndsAt instanceof Date ? currentEndsAt : new Date(currentEndsAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > now.getTime()) {
      base = parsed;
    }
  }

  return new Date(base.getTime() + safeDays * 24 * 60 * 60 * 1000);
}

/**
 * Validates that the typed confirmation string matches either the exact schoolCode
 * (case-insensitive) or the exact organization name before irreversible deletion.
 */
export function matchesOrganizationDeleteConfirmation(
  typedInput: string,
  target: { schoolCode: string; name: string }
): boolean {
  const cleaned = typedInput.trim();
  if (!cleaned) return false;
  return (
    cleaned.toUpperCase() === target.schoolCode.trim().toUpperCase() ||
    cleaned === target.name.trim()
  );
}
