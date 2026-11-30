import { positiveRecipeYield, resolveRecipeYield } from "./recipeServingContract";

/** Restore chosen options, not transient defaults, after reopening Recipe Maker. */
export function recipeMakerCustomization(result: any) {
  const stored = result?.recipeCustomization ?? result?.options?.[0]?._inspiration?.customization
    ?? result?.mealData?._inspiration?.customization ?? {};
  return {
    servings: positiveRecipeYield(stored.servings)
      ?? resolveRecipeYield(result?.options?.[0] ?? result?.mealData),
    healthMode: ["authentic", "balanced", "healthier"].includes(stored.healthMode) ? stored.healthMode : undefined,
    proteinPriority: ["standard", "high", "athlete"].includes(stored.proteinPriority) ? stored.proteinPriority : undefined,
    prepStyle: ["any", "easy"].includes(stored.prepStyle) ? stored.prepStyle : undefined,
    cuisineOverride: typeof stored.cuisineOverride === "string" ? stored.cuisineOverride : undefined,
  };
}
