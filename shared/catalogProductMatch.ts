import type {
  ProductNutritionalBenefit,
  ProductNutritionalObservation,
} from "./productNutritionalBenefits";
import type { ShoppingProductReference } from "./shoppingProductSelection";

/**
 * Structured catalog identity and supporting evidence.
 * Catalog retrieval is not medical or allergy safety clearance.
 * Assessment information must be treated as historical when persisted.
 */
export interface CatalogProductEvidence {
  dietaryGuidance?: import("./productDietaryGuidance").ProductDietaryGuidance[];
  productKey: string;
  name: string;
  brand: string;
  barcode: string | null;
  ingredients: string | null;
  serving: string | null;
  catalogDate: string | null;
  source: string;
  sourceRecordId: string;
  evidenceStatus: "eligible" | "needs_verification";
  recommendationStatus: "profile_matched_pick" | "review";
  verificationMessage: string;
  needsProfileReview?: boolean;
  policyUnresolved?: boolean;
  nutrition?: readonly { statement: string; source: string }[];
  allergenInformation?: readonly { statement: string; source: string }[];
  variant?: string;
  packageSize?: string;
  shoppingReference?: ShoppingProductReference;
  shoppingDisplay?: "selectable" | "label_review" | "hidden";
  shoppingCaution?: string;
  mandatorySafetyUnresolved?: boolean;
  category?: string;
  nutritionalBenefits?: ProductNutritionalBenefit[];
  nutritionalObservations?: ProductNutritionalObservation[];
}
