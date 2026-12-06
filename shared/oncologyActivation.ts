/**
 * Resolves oncology nutrition activation independently of medical history.
 * Does not grant clinical authority or remove medical safety restrictions.
 * Identical behavior across all runtimes.
 */

export interface OncologyActivationInput {
  oncologySupportContext?: {
    enabled?: boolean;
    source?: string;
    locked?: boolean;
  } | null;
  specialtyConditions?: readonly string[] | null;
  specialtyCondition?: string | null;
  healthConditions?: readonly string[] | null;
  medicalConditions?: readonly string[] | null;
}

export interface OncologyActivationState {
  active: boolean;
  medicalHistoryPresent: boolean;
  authority: "physician" | "self" | "review_required" | "none";
  activationSource: "explicit_context" | "legacy_condition" | "none";
}

function containsOncology(values: readonly string[]): boolean {
  return values.some(value =>
    ["oncology-support", "oncology", "cancer"].includes(
      value.trim().toLowerCase(),
    ),
  );
}

export function resolveOncologyActivation(
  profile: OncologyActivationInput,
): OncologyActivationState {
  const context = profile.oncologySupportContext;
  const medicalHistoryPresent = containsOncology([
    ...(profile.healthConditions ?? []),
    ...(profile.medicalConditions ?? []),
  ]);

  const legacyCondition = containsOncology([
    ...(profile.specialtyConditions ?? []),
    ...(profile.specialtyCondition ? [profile.specialtyCondition] : []),
  ]) || medicalHistoryPresent;

  if (context) {
    const authority =
      context.source === "physician" ? "physician" :
      context.locked ? "review_required" :
      context.source === "self" ? "self" :
      "review_required";

    return {
      active: typeof context.enabled === "boolean"
        ? context.enabled
        : legacyCondition,
      medicalHistoryPresent,
      authority,
      activationSource: typeof context.enabled === "boolean"
        ? "explicit_context"
        : legacyCondition ? "legacy_condition" : "none",
    };
  }

  return {
    active: legacyCondition,
    medicalHistoryPresent,
    authority: legacyCondition ? "review_required" : "none",
    activationSource: legacyCondition ? "legacy_condition" : "none",
  };
}
