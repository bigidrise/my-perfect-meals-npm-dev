/** Resolves nutritional program authority without creating a medical diagnosis. */
export function resolveAntiInflammatoryAuthority(input: {
  selectedMealBuilder?: string | null;
  personalSupport?: boolean;
  householdSubject?: boolean;
}) {
  const builderActive = !input.householdSubject &&
    ["anti_inflammatory", "anti-inflammatory"].includes(input.selectedMealBuilder ?? "");
  const personalSupportActive = !input.householdSubject && input.personalSupport === true;
  return {
    builderActive,
    personalSupportActive,
    active: builderActive || personalSupportActive,
  };
}
