/**
 * Shared required-field readiness & button styling for OnboardingV3.
 * Preserves intentionally optional steps, explicit "None" selections,
 * and existing medical/allergy safeguards across EN/ES and Dev/Prod.
 */
export interface OnboardingStepReadinessInput {
  activeCaseStep: number;
  firstName: string;
  lastName: string;
  medicalConditions: string[];
  oncologyIntroAnswer: "yes" | "no" | "skip" | null;
  oncologySupportIntentChoice: string | null;
  dietaryStyle: string;
  customDietInput: string;
  nutritionPrioritiesLoading: boolean;
  nutritionPrioritiesError: unknown;
  goalType: string;
  flavorPreference: string;
}

export function isOnboardingNextStepReady(input: OnboardingStepReadinessInput): boolean {
  switch (input.activeCaseStep) {
    case 1:
      return Boolean(input.firstName.trim() && input.lastName.trim());
    case 2:
      // Allergies & avoided foods are intentionally optional (or explicit "None")
      return true;
    case 3:
      // Requires at least one medical condition OR explicit "None"
      return input.medicalConditions.length > 0;
    case 4:
      // Intentionally optional ("Skip") when unanswered; requires a path if "yes"
      return !(input.oncologyIntroAnswer === "yes" && !input.oncologySupportIntentChoice);
    case 5:
      if (!input.dietaryStyle) return false;
      if (input.dietaryStyle === "custom" && !input.customDietInput.trim()) return false;
      return true;
    case 6:
      // Intentionally optional once loaded without error
      return !input.nutritionPrioritiesLoading && !input.nutritionPrioritiesError;
    case 7:
      return Boolean(input.goalType);
    case 8:
      return Boolean(input.flavorPreference);
    case 9:
      // Cuisine preference is intentionally optional
      return true;
    case 10:
      // Measurement preferences default to valid "auto" + country
      return true;
    default:
      return true;
  }
}

export function getOnboardingPrimaryButtonClassName(enabled: boolean): string {
  return enabled
    ? "flex-1 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 text-white font-semibold transition-colors"
    : "flex-1 bg-zinc-700 border border-white/15 text-white/60 font-semibold cursor-not-allowed opacity-100 disabled:opacity-100";
}
