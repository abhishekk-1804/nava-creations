import {
  INDIAN_BANGLE_SIZE_REFERENCE,
  type IndianBangleReferenceSpec,
} from '@nava/domain';

export interface BangleSizeDetails {
  size: string;
  diameterMm: number;
  diameterInches: string;
  circumferenceMm: number;
  fitTag: string;
  notes: string;
}

export const BANGLE_SIZES: BangleSizeDetails[] = INDIAN_BANGLE_SIZE_REFERENCE.map(
  (spec: IndianBangleReferenceSpec) => ({
    size: spec.size,
    diameterMm: spec.innerDiameterMm,
    diameterInches: spec.diameterInches,
    circumferenceMm: spec.innerCircumferenceMm,
    fitTag: spec.fitTag,
    notes: spec.notes,
  })
);
