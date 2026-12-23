import { z } from "zod";

export const personalFitAssessmentSchema = z.object({
  version: z.literal("personal-fit.v1"),
  grade: z.enum(["A", "B", "C", "D"]).nullable(),
  status: z.enum(["assessed", "needs_information"]),
  reasonCode: z.enum(["confirmed_conflict", "supported_fit", "current_profile",
    "original_product", "ingredients", "allergy_review", "clinical_review", "nutrition", "medication_review", "supported_assessment"]),
  reason: z.string().max(2000),
  requirements: z.array(z.object({
    category: z.string().max(120), term: z.string().max(300), reason: z.string().max(1000),
  })).max(24),
  nutrientFocus: z.array(z.string().max(40)).max(9),
  medicationCoverage: z.literal("established_profile_rules_only"),
});
export type PersonalFitAssessment = z.infer<typeof personalFitAssessmentSchema>;

/** A missing version remains a historical nutrition grade, never a new personal-fit score. */
export function parsePersonalFitAssessment(value: unknown): PersonalFitAssessment | undefined {
  const parsed = personalFitAssessmentSchema.safeParse(value);
  if (!parsed.success) return;
  const assessment = parsed.data;
  if ((assessment.status === "assessed") !== (assessment.grade !== null)) return;
  if (assessment.grade === "D" &&
      (assessment.reasonCode !== "confirmed_conflict" || !assessment.requirements.length)) return;
  if (assessment.grade && assessment.grade !== "D" && assessment.reasonCode !== "supported_fit") return;
  if (!assessment.grade && ["confirmed_conflict", "supported_fit"].includes(assessment.reasonCode)) return;
  return assessment;
}

export interface PersonalFitComparison {
  version: "personal-fit.v1";
  status: "supported_improvement" | "same_requirements" | "improvement_not_established";
  /** Measurements are retained in existing verified nutritionalBenefits, not duplicated here. */
  nutrients: string[];
}
