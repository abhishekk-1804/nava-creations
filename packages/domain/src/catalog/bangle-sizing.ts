export const CANONICAL_INDIAN_BANGLE_SIZES = [
  '2.2',
  '2.4',
  '2.6',
  '2.8',
  '2.10',
  '2.12',
  '2.14',
] as const;

export type CanonicalIndianBangleSize = (typeof CANONICAL_INDIAN_BANGLE_SIZES)[number];

export interface IndianBangleReferenceSpec {
  size: CanonicalIndianBangleSize;
  innerDiameterMm: number;
  diameterInches: string;
  innerCircumferenceMm: number;
  fitTag: string;
  notes: string;
}

export const INDIAN_BANGLE_SIZE_REFERENCE: readonly IndianBangleReferenceSpec[] = [
  {
    size: '2.2',
    innerDiameterMm: 54.0,
    diameterInches: '2 2/16" (2.125 in)',
    innerCircumferenceMm: 169.6,
    fitTag: 'Extra Small / Petite Wrist',
    notes: 'Ideal for very slender wrists and young adults. Snug, elegant fit without excessive slippage.',
  },
  {
    size: '2.4',
    innerDiameterMm: 57.2,
    diameterInches: '2 4/16" (2.25 in)',
    innerCircumferenceMm: 179.6,
    fitTag: 'Small Wrist',
    notes: 'Common slender fit. Slides smoothly over folded hands up to ~18.0 cm knuckle circumference.',
  },
  {
    size: '2.6',
    innerDiameterMm: 60.3,
    diameterInches: '2 6/16" (2.375 in)',
    innerCircumferenceMm: 189.5,
    fitTag: 'Medium / Most Common Bridal Fit',
    notes: 'Most widely ordered bridal chuda size. Comfortable daily and ceremonial clearance.',
  },
  {
    size: '2.8',
    innerDiameterMm: 63.5,
    diameterInches: '2 8/16" (2.50 in)',
    innerCircumferenceMm: 199.5,
    fitTag: 'Large Wrist',
    notes: 'Comfortable relaxed fit for fuller hands or layering over embroidered sleeves.',
  },
  {
    size: '2.10',
    innerDiameterMm: 66.7,
    diameterInches: '2 10/16" (2.625 in)',
    innerCircumferenceMm: 209.5,
    fitTag: 'Extra Large / Broad Hand',
    notes: 'Ample clearance over broader knuckles without straining Kundan settings.',
  },
  {
    size: '2.12',
    innerDiameterMm: 69.9,
    diameterInches: '2 12/16" (2.75 in)',
    innerCircumferenceMm: 219.6,
    fitTag: 'Double Extra Large Fit',
    notes: 'Generous inner diameter (69.9 mm) for comfortable ceremonial bridal stacking.',
  },
  {
    size: '2.14',
    innerDiameterMm: 73.0,
    diameterInches: '2 14/16" (2.875 in)',
    innerCircumferenceMm: 229.3,
    fitTag: 'Triple Extra Large / Custom Fit',
    notes: 'Spacious sizing (73.0 mm) crafted for effortless clearance over wider hands.',
  },
] as const;

export type BangleMeasurementMethod = 'EXISTING_BANGLE' | 'FOLDED_HAND';
export type BangleFitPreference = 'SNUG' | 'COMFORTABLE' | 'LOOSE';

/**
 * Normalizes a bangle size string strictly as text without decimal float coercion,
 * preserving "2.10" distinctly from "2.1".
 */
export function normalizeIndianBangleSize(rawSize?: string | null): CanonicalIndianBangleSize | null {
  const clean = String(rawSize ?? '')
    .trim()
    .replace(/^size\s+/i, '');
  if (!clean) return null;
  const matched = CANONICAL_INDIAN_BANGLE_SIZES.find((s) => s === clean);
  return matched || null;
}

export function getBangleReferenceSpec(rawSize?: string | null): IndianBangleReferenceSpec | null {
  const normalized = normalizeIndianBangleSize(rawSize);
  if (!normalized) return null;
  return INDIAN_BANGLE_SIZE_REFERENCE.find((item) => item.size === normalized) || null;
}

export interface VariantMatchCandidate {
  id: string;
  size?: string | null;
  availableStock?: number | null;
  isActive?: boolean | null;
}

export interface SavedBangleSizeMatchResult<T extends VariantMatchCandidate> {
  status: 'EXACT_AVAILABLE' | 'OUT_OF_STOCK' | 'UNAVAILABLE_FOR_PRODUCT';
  matchedVariant: T | null;
  requestedSize: string;
  warningMessage: string | null;
}

/**
 * Matches a saved customer bangle size profile strictly against a product's variants.
 * Never silently swaps to another size when the saved size is missing or out of stock.
 */
export function matchVariantBySavedBangleSize<T extends VariantMatchCandidate>(
  variants: readonly T[],
  savedBangleSize: string
): SavedBangleSizeMatchResult<T> {
  const normalizedRequested = normalizeIndianBangleSize(savedBangleSize) || savedBangleSize.trim();
  const exactVariant =
    variants.find((v) => {
      if (v.isActive === false) return false;
      const vNorm = normalizeIndianBangleSize(v.size) || String(v.size || '').trim();
      return vNorm === normalizedRequested;
    }) || null;

  if (!exactVariant) {
    return {
      status: 'UNAVAILABLE_FOR_PRODUCT',
      matchedVariant: null,
      requestedSize: normalizedRequested,
      warningMessage: `Size ${normalizedRequested} is not offered on this piece. Please pick another available size manually or ask our Bengaluru studio for bespoke sizing.`,
    };
  }

  const stock = exactVariant.availableStock ?? 0;
  if (stock <= 0) {
    return {
      status: 'OUT_OF_STOCK',
      matchedVariant: exactVariant,
      requestedSize: normalizedRequested,
      warningMessage: `Your saved size (${normalizedRequested}) is currently out of stock on this piece. Please select another size manually or save to Wishlist.`,
    };
  }

  return {
    status: 'EXACT_AVAILABLE',
    matchedVariant: exactVariant,
    requestedSize: normalizedRequested,
    warningMessage: null,
  };
}
