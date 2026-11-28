import type { CouponDto } from '@nava/domain';

export type CouponComputedStatus = 'ACTIVE' | 'SCHEDULED' | 'EXHAUSTED' | 'EXPIRED' | 'DISABLED';

export function computeCouponDisplayStatus(
  coupon: Pick<CouponDto, 'isActive' | 'usageLimit' | 'usageCount' | 'validFrom' | 'validUntil'>,
  now = new Date()
): CouponComputedStatus {
  if (!coupon.isActive) return 'DISABLED';
  if (
    coupon.usageLimit !== undefined &&
    coupon.usageLimit !== null &&
    coupon.usageCount >= coupon.usageLimit
  ) {
    return 'EXHAUSTED';
  }
  const nowMs = now.getTime();
  if (coupon.validUntil && new Date(coupon.validUntil).getTime() < nowMs) {
    return 'EXPIRED';
  }
  if (coupon.validFrom && new Date(coupon.validFrom).getTime() > nowMs) {
    return 'SCHEDULED';
  }
  return 'ACTIVE';
}

export const COUPON_STATUS_LABELS: Record<CouponComputedStatus, string> = {
  ACTIVE: 'Active',
  SCHEDULED: 'Scheduled',
  EXHAUSTED: 'Exhausted',
  EXPIRED: 'Expired',
  DISABLED: 'Disabled',
};
