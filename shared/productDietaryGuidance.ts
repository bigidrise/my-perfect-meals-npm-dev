import type {
  ApprovedProductEvidenceSource,
} from "./productCandidateContract";

export type ProductDietaryIdentity =
  | "vegan"
  | "vegetarian"
  | "pescatarian";

export type ProductDietaryGuidanceStatus =
  | "appears_compatible"
  | "incompatible"
  | "insufficient_information";

export interface ProductDietaryEvidence {
  factId: string;
  source: ApprovedProductEvidenceSource;
  sourceRecordId: string;
  statement: string;
  completeness: "complete" | "partial" | "unknown";
  observedAt: string;
}

export interface ProductDietaryGuidance {
  productKey: string;
  dietaryIdentity: ProductDietaryIdentity;
  status: ProductDietaryGuidanceStatus;
  evidence: readonly ProductDietaryEvidence[];
}

/**
 * Informational dietary guidance only.
 * Does not establish allergy clearance, clinical suitability,
 * certification, current-package verification or purchasing eligibility.
 */
