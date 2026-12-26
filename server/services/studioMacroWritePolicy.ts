type MacroWrite = {
  calories?: unknown;
  protein_g?: unknown;
  carbs_g?: unknown;
  fat_g?: unknown;
  starchyCarbs_g?: unknown;
  fibrousCarbs_g?: unknown;
};

/**
 * Validate personal macro targets before persistence.
 * Legacy callers may omit both carbohydrate split fields.
 * Explicit zero values are valid and must not be treated as missing.
 */
export function isValidPersonalMacroWrite(input: MacroWrite): boolean {
  const {
    calories, protein_g, carbs_g, fat_g,
    starchyCarbs_g, fibrousCarbs_g,
  } = input;

  const validInteger = (value: unknown): value is number =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 2147483647;

  if (!validInteger(calories) || calories <= 0 ||
      !validInteger(protein_g) ||
      !validInteger(carbs_g) ||
      !validInteger(fat_g)) {
    return false;
  }

  const starchMissing = starchyCarbs_g == null;
  const fibrousMissing = fibrousCarbs_g == null;

  if (starchMissing && fibrousMissing) return true;
  if (starchMissing || fibrousMissing) return false;

  return validInteger(starchyCarbs_g) &&
    validInteger(fibrousCarbs_g) &&
    starchyCarbs_g + fibrousCarbs_g === carbs_g;
}

/** Reject incomplete or internally inconsistent professional target writes. */
export function isCompleteStudioMacroWrite(input: MacroWrite): boolean {
  const {
    calories, protein_g, carbs_g, fat_g, starchyCarbs_g, fibrousCarbs_g,
  } = input;

  if (![calories, protein_g, carbs_g, fat_g, starchyCarbs_g, fibrousCarbs_g]
    .every(value => typeof value === "number" &&
      Number.isFinite(value) && value >= 0)) {
    return false;
  }

  return (calories as number) > 0 &&
    Math.abs(
      (starchyCarbs_g as number) +
      (fibrousCarbs_g as number) -
      (carbs_g as number)
    ) <= 0.000001;
}

type MacroPreferences = {
  cutIntensity?: unknown;
  cutStyle?: unknown;
  cycleMode?: unknown;
  cycleDayType?: unknown;
  mealsPerDay?: unknown;
};

/** A Studio macro write must not replace independently managed preferences. */
export function macroPreferenceWrite(
  isProfessionalSave: boolean,
  input: MacroPreferences,
) {
  if (isProfessionalSave) return {};

  return {
    macroCutIntensity: typeof input.cutIntensity === "string" ? input.cutIntensity : "standard",
    macroCutStyle: typeof input.cutStyle === "string" ? input.cutStyle : null,
    macroCycleMode: typeof input.cycleMode === "string" ? input.cycleMode : "none",
    macroCycleDayType: typeof input.cycleDayType === "string" ? input.cycleDayType : null,
    macroMealsPerDay: typeof input.mealsPerDay === "number" ? input.mealsPerDay : null,
  };
}
