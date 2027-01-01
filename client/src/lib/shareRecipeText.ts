import { resolveRecipeYield } from "@shared/recipeServingContract";
import type { MealShareRecipeDetails } from "@shared/mealShareRecipeDetails";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import { ingredientLine } from "@/lib/ingredientDisplay";
import { mealMacroSnapshot } from "@/lib/mealMacroSnapshot";
import { isIncompleteNutrition, knownNutrient } from "@shared/knownNutrition";

export type ShareLabels = Record<
  "calories" | "protein" | "carbs" | "starchyCarbs" | "fibrousCarbs" | "fat" |
  "nutrition" | "ingredients" | "instructions" | "link", string
> & { servings: (total: number) => string };

const FIELDS = ["calories", "protein", "carbs", "starchyCarbs", "fibrousCarbs", "fat"] as const;

/**
 * Per-serving values, matching the meal card. Unrecorded or unverified values
 * are left out rather than shared as zero.
 */
export function shareNutrition(recipe: any, source?: any) {
  const meal = { ...recipe, ...source, nutrition: source?.nutrition ?? source?.macros ?? recipe?.nutrition };
  const values: Partial<Record<(typeof FIELDS)[number], number>> = {};
  const servings = resolveRecipeYield(meal);
  if (isIncompleteNutrition(meal)) return { values, servings };
  const snapshot = mealMacroSnapshot(meal);
  for (const key of FIELDS) {
    const split = key === "starchyCarbs" || key === "fibrousCarbs";
    const recorded = knownNutrient(meal.nutrition?.[key] ?? meal[key]) !== null;
    const value = knownNutrient(snapshot[key]);
    if ((split || recorded) && value !== null) values[key] = Math.round(value);
  }
  return { values, servings };
}

export function buildShareText(input: {
  recipe: any; source?: any; url?: string | null; labels: ShareLabels;
  measurementSystem: any; language?: string; plainRecipe?: boolean;
}) {
  const { recipe, source, url, labels, measurementSystem, language } = input;
  const { values, servings } = shareNutrition(recipe, source);
  const nutrition = FIELDS.flatMap(key => values[key] === undefined ? []
    : [`• ${labels[key]}: ${values[key]}${key === "calories" ? "" : " g"}`]);
  const ingredients = (recipe.ingredients ?? []).map((item: any) =>
    `• ${typeof item === "string" ? item : ingredientLine(item, measurementSystem, language ?? "en")}`);
  const steps = normalizeInstructions(recipe.instructions)
    .map((step, i) => `${i + 1}. ${step.trim()}`);
  return [
    `🍽️ ${recipe.name || "My Perfect Meal"}`,
    recipe.description || "",
    servings ? labels.servings(servings) : "",
    !input.plainRecipe && nutrition.length ? [labels.nutrition, ...nutrition].join("\n") : "",
    ingredients.length ? [labels.ingredients, ...ingredients].join("\n") : "",
    steps.length ? [labels.instructions, ...steps].join("\n") : "",
    !input.plainRecipe && url ? `${labels.link} ${url}` : "",
    input.plainRecipe ? "" : "My Perfect Meals",
  ].filter(Boolean).join("\n\n");
}


/** Publish culinary details only, not the underlying personal meal record. */
export function projectSharedRecipeDetails(
  recipe: any,
  source: any,
  measurementSystem: any,
  language = "en",
): MealShareRecipeDetails {
  const { values, servings } = shareNutrition(recipe, source);

  return {
    version: 1,
    servings,
    ingredients: (recipe.ingredients ?? [])
      .map((item: any) =>
        typeof item === "string"
          ? item.trim()
          : ingredientLine(item, measurementSystem, language).trim()
      )
      .filter(Boolean),
    instructions: normalizeInstructions(recipe.instructions)
      .map(step => step.trim())
      .filter(Boolean),
    starchyCarbs: values.starchyCarbs,
    fibrousCarbs: values.fibrousCarbs,
  };
}
