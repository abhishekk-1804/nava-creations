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

export function buildBulkTiersFromSettings(settings?: {
  bulkMinQty?: number;
  bulkTier1DiscountPct?: number;
  bulkTier2MinQty?: number;
  bulkTier2DiscountPct?: number;
  bulkTier3MinQty?: number;
  bulkTier3DiscountPct?: number;
}): BulkPriceTier[] {
  const t1Min = settings?.bulkMinQty ?? 10;
  const t1Pct = settings?.bulkTier1DiscountPct ?? 10;
  const t2Min = Math.max(t1Min + 1, settings?.bulkTier2MinQty ?? 25);
  const t2Pct = settings?.bulkTier2DiscountPct ?? 15;
  const t3Min = Math.max(t2Min + 1, settings?.bulkTier3MinQty ?? 50);
  const t3Pct = settings?.bulkTier3DiscountPct ?? 20;

  return [
    {
      minQty: t1Min,
      maxQty: t2Min - 1,
      discountPct: t1Pct,
      label: `${t1Min}–${t2Min - 1} sets (${t1Pct}% off)`,
    },
    {
      minQty: t2Min,
      maxQty: t3Min - 1,
      discountPct: t2Pct,
      label: `${t2Min}–${t3Min - 1} sets (${t2Pct}% off)`,
    },
    {
      minQty: t3Min,
      maxQty: null,
      discountPct: t3Pct,
      label: `${t3Min}+ sets (${t3Pct}% off)`,
    },
  ];
}

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstin(gstin?: string | null): boolean {
  if (!gstin) return true;
  const clean = gstin.trim().toUpperCase();
  if (!clean) return true;
  return GSTIN_REGEX.test(clean);
}

export function getBulkDiscountPctForQuantity(
  quantity: number,
  tiers: BulkPriceTier[] = DEFAULT_BULK_PRICE_TIERS
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const sorted = [...tiers].sort((a, b) => b.minQty - a.minQty);
  const matched = sorted.find((t) => quantity >= t.minQty);
  return matched ? matched.discountPct : 0;
}

export function calculateBulkTierForLine(
  unitPricePaise: number,
  quantity: number,
  tiers: BulkPriceTier[] = DEFAULT_BULK_PRICE_TIERS
) {
  const discountPct = getBulkDiscountPctForQuantity(quantity, tiers);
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
  const tier = tiers.find(
    (t) => quantity >= t.minQty && (t.maxQty === null || quantity <= t.maxQty)
  );

  return {
    discountPct,
    effectiveUnitPaise,
    savingsPaise,
    tierLabel: tier?.label ?? null,
  };
}
