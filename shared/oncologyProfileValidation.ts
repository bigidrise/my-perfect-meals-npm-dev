import { z } from "zod";

import {
  ONCOLOGY_CANCER_LOCATIONS,
  ONCOLOGY_DISEASE_STATUSES,
  ONCOLOGY_TREATMENT_STATUSES,
  ONCOLOGY_TREATMENT_MODALITIES,
  ONCOLOGY_REPORTED_SYMPTOMS,
  ONCOLOGY_NUTRITION_CONCERNS,
  ONCOLOGY_HYDRATION_CONCERNS,
  ONCOLOGY_IMMUNE_STATUSES,
  type OncologyPatientReportedProfile,
} from "./oncologyProfile";

export const ONCOLOGY_PROFILE_ERROR_CODE =
  "invalid_oncology_profile" as const;

export const oncologyPatientReportedProfileSchema = z.object({
  cancerLocations: z.array(
    z.enum(ONCOLOGY_CANCER_LOCATIONS)
  ).max(ONCOLOGY_CANCER_LOCATIONS.length)
    .transform(values => [...new Set(values)])
    .optional(),

  diseaseStatus: z.enum(
    ONCOLOGY_DISEASE_STATUSES
  ).optional(),

  treatmentStatus: z.enum(
    ONCOLOGY_TREATMENT_STATUSES
  ).optional(),

  treatmentModalities: z.array(
    z.enum(ONCOLOGY_TREATMENT_MODALITIES)
  ).max(ONCOLOGY_TREATMENT_MODALITIES.length)
    .transform(values => [...new Set(values)])
    .optional(),

  reportedSymptoms: z.array(
    z.enum(ONCOLOGY_REPORTED_SYMPTOMS)
  ).max(ONCOLOGY_REPORTED_SYMPTOMS.length)
    .transform(values => [...new Set(values)])
    .optional(),

  nutritionConcerns: z.array(
    z.enum(ONCOLOGY_NUTRITION_CONCERNS)
  ).max(ONCOLOGY_NUTRITION_CONCERNS.length)
    .transform(values => [...new Set(values)])
    .optional(),

  hydrationConcerns: z.array(
    z.enum(ONCOLOGY_HYDRATION_CONCERNS)
  ).max(ONCOLOGY_HYDRATION_CONCERNS.length)
    .transform(values => [...new Set(values)])
    .optional(),

  immuneStatus: z.enum(
    ONCOLOGY_IMMUNE_STATUSES
  ).optional(),
}).strict();

export type OncologyProfileValidationResult =
  | {
      ok: true;
      profile: OncologyPatientReportedProfile;
    }
  | {
      ok: false;
      code: typeof ONCOLOGY_PROFILE_ERROR_CODE;
    };

export function validateOncologyPatientReportedProfile(
  input: unknown,
): OncologyProfileValidationResult {
  const result =
    oncologyPatientReportedProfileSchema.safeParse(input);

  if (!result.success) {
    return {
      ok: false,
      code: ONCOLOGY_PROFILE_ERROR_CODE,
    };
  }

  return {
    ok: true,
    profile: result.data,
  };
}
