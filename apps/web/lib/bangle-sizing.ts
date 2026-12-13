export interface BangleSizeDetails {
  size: string;
  diameterMm: number;
  diameterInches: string;
  circumferenceMm: number;
  fitTag: string;
  notes: string;
}

export const BANGLE_SIZES: BangleSizeDetails[] = [
  {
    size: '2.2',
    diameterMm: 54.0,
    diameterInches: '2 2/16" (2.125 in)',
    circumferenceMm: 169.6,
    fitTag: 'Extra Small / Petite Wrist',
    notes: 'Ideal for very slender wrists and young adults. Snug, elegant fit without excessive slippage.',
  },
  {
    size: '2.4',
    diameterMm: 57.2,
    diameterInches: '2 4/16" (2.25 in)',
    circumferenceMm: 179.6,
    fitTag: 'Small Wrist',
    notes: 'Common slender fit. Slides smoothly over hands measuring up to 18 cm around knuckles.',
  },
  {
    size: '2.6',
    diameterMm: 60.3,
    diameterInches: '2 6/16" (2.375 in)',
    circumferenceMm: 189.5,
    fitTag: 'Medium / Most Common Bridal Fit',
    notes: 'The gold standard in South Indian & North Indian bridal chudas. Fits ~70% of brides comfortably.',
  },
  {
    size: '2.8',
    diameterMm: 63.5,
    diameterInches: '2 8/16" (2.50 in)',
    circumferenceMm: 199.5,
    fitTag: 'Large Wrist',
    notes: 'Comfortable relaxed fit for fuller wrists or when layering over embroidered silk sleeves.',
  },
  {
    size: '2.10',
    diameterMm: 66.7,
    diameterInches: '2 10/16" (2.625 in)',
    circumferenceMm: 209.5,
    fitTag: 'Extra Large / Broad Wrist',
    notes: 'Provides ample clearance over wider knuckles with zero pinching or strain on stone settings.',
  },
  {
    size: '2.12',
    diameterMm: 69.9,
    diameterInches: '2 12/16" (2.75 in)',
    circumferenceMm: 219.6,
    fitTag: 'Double Extra Large Fit',
    notes: 'Generous fit engineered for wider hands and comfortable bridal stacking without wrist strain.',
  },
  {
    size: '2.14',
    diameterMm: 73.0,
    diameterInches: '2 14/16" (2.875 in)',
    circumferenceMm: 229.3,
    fitTag: 'Triple Extra Large / Custom Fit',
    notes: 'Spacious sizing for full ceremonial hand clearance; approximately 73.0 mm inner diameter.',
  },
];
