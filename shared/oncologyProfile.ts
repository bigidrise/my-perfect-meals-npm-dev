/**
 * Canonical oncology profile contract.
 *
 * Patient-reported information is not a verified diagnosis,
 * clinical prescription, or authorization for treatment.
 * Existing records remain compatible without migration.
 */

export const ONCOLOGY_LEGACY_SYMPTOMS = [
  "low_appetite",
  "nausea",
  "mouth_sensitivity",
  "fatigue_low_prep",
  "gi_sensitivity",
] as const;

export type OncologyLegacySymptom =
  typeof ONCOLOGY_LEGACY_SYMPTOMS[number];

export const ONCOLOGY_CANCER_LOCATIONS = [
  "breast",
  "prostate",
  "colorectal",
  "lung",
  "pancreatic",
  "liver",
  "stomach",
  "esophageal",
  "head_neck",
  "blood_lymphatic",
  "brain_central_nervous_system",
  "kidney",
  "bladder",
  "gynecologic",
  "skin",
  "other",
  "unknown",
] as const;

export const ONCOLOGY_DISEASE_STATUSES = [
  "newly_diagnosed",
  "active_disease",
  "remission",
  "no_evidence_of_disease",
  "unknown",
] as const;

export const ONCOLOGY_TREATMENT_STATUSES = [
  "not_started",
  "ongoing",
  "completed",
  "paused",
  "no_current_treatment",
  "unknown",
] as const;

export const ONCOLOGY_TREATMENT_MODALITIES = [
  "chemotherapy",
  "radiation",
  "immunotherapy",
  "hormone_therapy",
  "targeted_therapy",
  "surgery",
  "stem_cell_transplant",
  "other",
] as const;

export const ONCOLOGY_REPORTED_SYMPTOMS = [
  ...ONCOLOGY_LEGACY_SYMPTOMS,
  "vomiting",
  "dry_mouth",
  "mouth_sores",
  "taste_changes",
  "swallowing_difficulty",
  "diarrhea",
  "constipation",
  "early_satiety",
] as const;

export const ONCOLOGY_NUTRITION_CONCERNS = [
  "unintended_weight_loss",
  "reduced_food_intake",
  "difficulty_maintaining_weight",
  "reported_muscle_loss",
] as const;

export const ONCOLOGY_HYDRATION_CONCERNS = [
  "reduced_fluid_intake",
  "difficulty_retaining_fluids",
  "reported_fluid_losses",
] as const;

export const ONCOLOGY_IMMUNE_STATUSES = [
  "reported_immunosuppression",
  "no_reported_immunosuppression",
  "unknown",
] as const;

export interface OncologyPatientReportedProfile {
  cancerLocations?: Array<
    typeof ONCOLOGY_CANCER_LOCATIONS[number]
  >;
  diseaseStatus?:
    typeof ONCOLOGY_DISEASE_STATUSES[number];
  treatmentStatus?:
    typeof ONCOLOGY_TREATMENT_STATUSES[number];
  treatmentModalities?: Array<
    typeof ONCOLOGY_TREATMENT_MODALITIES[number]
  >;
  reportedSymptoms?: Array<
    typeof ONCOLOGY_REPORTED_SYMPTOMS[number]
  >;
  nutritionConcerns?: Array<
    typeof ONCOLOGY_NUTRITION_CONCERNS[number]
  >;
  hydrationConcerns?: Array<
    typeof ONCOLOGY_HYDRATION_CONCERNS[number]
  >;
  immuneStatus?:
    typeof ONCOLOGY_IMMUNE_STATUSES[number];
}

export interface OncologySupportContext {
  enabled: boolean;
  symptoms: OncologyLegacySymptom[];
  emphasis: {
    highProteinNutrientDensity: boolean;
  };
  source: "physician" | "self";
  updatedBy: string | null;
  updatedAt: string | null;
  profileVersion?: 2;
  patientReported?: OncologyPatientReportedProfile;
}

export interface StoredOncologySupportContext
  extends OncologySupportContext {
  locked: boolean;
  ownerName: string | null;
}
