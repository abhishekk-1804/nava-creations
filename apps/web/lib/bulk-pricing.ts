export interface BulkPriceTier {
  minQty: number;
  maxQty: number | null;
  discountPct: number;
  label: string;
}

export const DEFAULT_BULK_PRICE_TIERS: BulkPriceTier[] = [
  { minQty: 10, maxQty: 24, discountPct: 10, label: '10–24 sets (10% off)' },
  { minQty: 25, maxQty: 49, discountPct: 15, label: '25–49 sets (15% off)' },
  { minQty: 50, maxQty: null, discountPct: 20, label: '50+ sets (20% off)' },
];

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstin(gstin?: string | null): boolean {
  if (!gstin) return true;
  const clean = gstin.trim().toUpperCase();
  if (!clean) return true;
  return GSTIN_REGEX.test(clean);
}

export function getBulkDiscountPctForQuantity(quantity: number): number {
  if (!Number.isFinite(quantity) || quantity < 10) return 0;
  if (quantity >= 50) return 20;
  if (quantity >= 25) return 15;
  return 10;
}

export function calculateBulkTierForLine(unitPricePaise: number, quantity: number) {
  const discountPct = getBulkDiscountPctForQuantity(quantity);
  if (discountPct <= 0) {
    return {
      discountPct: 0,
      effectiveUnitPaise: unitPricePaise,
      savingsPaise: 0,
      tierLabel: null as string | null,
    };
  }
  const savingsPerUnit = Math.floor((unitPricePaise * discountPct) / 100);
  const effectiveUnitPaise = Math.max(0, unitPricePaise - savingsPerUnit);
  const savingsPaise = savingsPerUnit * quantity;
  const tier = DEFAULT_BULK_PRICE_TIERS.find(
    (t) => quantity >= t.minQty && (t.maxQty === null || quantity <= t.maxQty)
  );

  return {
    discountPct,
    effectiveUnitPaise,
    savingsPaise,
    tierLabel: tier?.label ?? null,
  };
}
