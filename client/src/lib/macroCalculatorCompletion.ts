/**
 * Pure completion helper for MacroCalculator onboarding handoff.
 * Ensures a user who has already persisted macro targets to the database
 * is never bounced back to step 1 ("entry") solely because `?from=onboarding`
 * is still present in the URL.
 */
export function hasPersistedServerMacroTargets(user: {
  dailyCalorieTarget?: number | null;
  dailyProteinTarget?: number | null;
} | null | undefined): boolean {
  const calories = Number(user?.dailyCalorieTarget);
  const protein = Number(user?.dailyProteinTarget);
  return Number.isFinite(calories) && calories > 0 && Number.isFinite(protein) && protein > 0;
}

export function shouldTreatMacroSetupAsExisting(input: {
  hasSavedLocalSettings: boolean;
  isFromOnboarding: boolean;
  setupGuideEnabled: boolean;
  savedMacroSetupComplete: boolean | null;
  user: {
    dailyCalorieTarget?: number | null;
    dailyProteinTarget?: number | null;
  } | null | undefined;
}): boolean {
  const serverTargetsSaved = hasPersistedServerMacroTargets(input.user);
  if (serverTargetsSaved && (!input.setupGuideEnabled || input.savedMacroSetupComplete !== false)) {
    return true;
  }
  return (
    input.hasSavedLocalSettings &&
    !input.isFromOnboarding &&
    (!input.setupGuideEnabled || input.savedMacroSetupComplete === true)
  );
}
