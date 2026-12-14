import { describe, expect, it } from 'vitest';
import {
  CANONICAL_INDIAN_BANGLE_SIZES,
  INDIAN_BANGLE_SIZE_REFERENCE,
  normalizeIndianBangleSize,
  getBangleReferenceSpec,
  matchVariantBySavedBangleSize,
} from '../src/catalog/bangle-sizing.js';

describe('Canonical Indian Bangle Sizing & Saved Profile Matcher', () => {
  it('preserves 2.10 strictly as "2.10" without decimal float coercion to 2.1', () => {
    expect(CANONICAL_INDIAN_BANGLE_SIZES).toEqual([
      '2.2',
      '2.4',
      '2.6',
      '2.8',
      '2.10',
      '2.12',
      '2.14',
    ]);
    expect(normalizeIndianBangleSize('2.10')).toBe('2.10');
    expect(normalizeIndianBangleSize('Size 2.10')).toBe('2.10');
    expect(normalizeIndianBangleSize('2.1')).toBeNull();
    expect(getBangleReferenceSpec('2.10')?.innerDiameterMm).toBe(66.7);
    expect(getBangleReferenceSpec('2.14')?.innerDiameterMm).toBe(73.0);
    expect(INDIAN_BANGLE_SIZE_REFERENCE).toHaveLength(7);
  });

  it('matches available product variant strictly by saved size without silent swap', () => {
    const variants = [
      { id: 'v24', size: '2.4', availableStock: 4, isActive: true },
      { id: 'v26', size: '2.6', availableStock: 0, isActive: true },
      { id: 'v210', size: '2.10', availableStock: 3, isActive: true },
    ];

    const exact = matchVariantBySavedBangleSize(variants, '2.10');
    expect(exact.status).toBe('EXACT_AVAILABLE');
    expect(exact.matchedVariant?.id).toBe('v210');
    expect(exact.warningMessage).toBeNull();

    const oos = matchVariantBySavedBangleSize(variants, '2.6');
    expect(oos.status).toBe('OUT_OF_STOCK');
    expect(oos.matchedVariant?.id).toBe('v26');
    expect(oos.warningMessage).toContain('out of stock');

    const unavailable = matchVariantBySavedBangleSize(variants, '2.12');
    expect(unavailable.status).toBe('UNAVAILABLE_FOR_PRODUCT');
    expect(unavailable.matchedVariant).toBeNull();
    expect(unavailable.warningMessage).toContain('not offered');
  });
});
