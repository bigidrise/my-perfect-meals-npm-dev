/**
 * Ingredient-based reconciliation of generated recipe nutrition.
 *
 * Runs on a fresh candidate BEFORE allergy, dietary and clinical validation.
 * - Complete USDA evidence: nutrition is calculated from the ingredients.
 * - Incomplete evidence: the model estimate is kept only if its macros agree
 *   with its calories and it is not far below what the known ingredients supply.
 * - Otherwise the candidate is inconsistent; callers regenerate or drop it.
 * Unknown values are never invented.
 */
import {
  hasUsdaIngredientRule,
  lookupUsdaIngredient,
  type IngredientComposition,
} from "./productDiscovery/usdaIngredientAdapter";
import { resolveRecipeIngredientGrams } from "./recipeIngredientMeasurement";
import { classifyCarbohydrateSource } from "../../shared/carbSourcePolicy";
import { isDeepFryingBathOil, type PlausibilityContext } from "./calorieEstimator";

type Lookup = (name: string) => Promise<IngredientComposition | null>;

export interface ReconciledNutrition {
  calories: number; protein: number; carbs: number; fat: number;
  starchyCarbs: number; fibrousCarbs: number;
}

export type NutritionReconciliation =
  | { status: "ingredient_based"; nutrition: ReconciledNutrition }
  | { status: "model_estimate" }
  | { status: "inconsistent"; reasons: string[] };

export interface ReconciliationOptions {
  context?: PlausibilityContext;
  lookup?: Lookup;
  deadlineMs?: number;
}

const ALCOHOL = /\b(wine|beer|rum|vodka|whiske?y|bourbon|brandy|liqueur|tequila|sake|mirin)\b/i;

function number(value: unknown): number | null {
  const n = typeof value === "number" ? value
    : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** "raw chicken breast", "chicken breast (raw)" and "chicken breast, raw" are one identity. */
function identity(name: string): string {
  return name.replace(/\(\s*raw\s*\)|,\s*raw\b|^\s*raw\s+/gi, "").trim();
}

/**
 * Calories versus 4/4/9 energy. The tolerance covers fiber, specific energy
 * factors and rounding, so calories are checked and never overwritten by this sum.
 */
export function macroEnergyIssue(
  n: { calories: number; protein: number; carbs: number; fat: number },
  mayContainAlcohol = false,
): string | null {
  const energy = 4 * n.protein + 4 * n.carbs + 9 * n.fat;
  if (energy - n.calories > Math.max(40, energy * 0.15) ||
      (!mayContainAlcohol && n.calories - energy > Math.max(50, n.calories * 0.2))) {
    return `${Math.round(n.calories)} kcal does not agree with protein, carbs and fat (about ${Math.round(energy)} kcal)`;
  }
  return null;
}

export async function reconcileRecipeNutrition(
  recipe: any,
  ingredientServings: number,
  options: ReconciliationOptions = {},
): Promise<NutritionReconciliation> {
  const read = (key: string) => number(recipe?.[key] ?? recipe?.nutrition?.[key]);
  const starchy = read("starchyCarbs");
  const fibrous = read("fibrousCarbs");
  const reported = {
    calories: read("calories"),
    protein: read("protein"),
    carbs: read("carbs") ?? (starchy !== null && fibrous !== null ? starchy + fibrous : null),
    fat: read("fat"),
  };
  const rows: any[] = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  const lookup = options.lookup ?? lookupUsdaIngredient;

  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(resolve, options.deadlineMs ?? 4000, null);
  });
  const evidence = await Promise.all(rows.map(async row => {
    const name = identity(String(row?.name ?? ""));
    if (!hasUsdaIngredientRule(name)) return null;
    const source = await Promise.race([lookup(name).catch(() => null), deadline]);
    if (!source) return null;
    const grams = resolveRecipeIngredientGrams({
      name,
      amount: String(row.quantity ?? row.amount ?? ""),
      unit: String(row.unit ?? ""),
    }, source)?.grams;
    return grams ? { row, name, source, grams } : null;
  }));
  clearTimeout(timer);

  // Frying-bath absorption cannot be derived from the weight of the oil.
  const fried = evidence.some(e => e && isDeepFryingBathOil(e.row, e.grams, options.context));
  const known = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  let starchyTotal = 0;
  let complete = rows.length > 0 && !fried;
  for (const item of evidence) {
    if (!item) { complete = false; continue; }
    for (const key of Object.keys(known) as Array<keyof typeof known>) {
      const per100 = number(item.source.macrosPer100g[key]);
      if (per100 === null) { complete = false; continue; }
      const amount = per100 * item.grams / 100;
      known[key] += amount;
      if (key !== "carbs" || amount === 0) continue;
      const { category } = classifyCarbohydrateSource(item.name);
      if (category === "starchy_concentrated" || item.source.carbSource === "starchy") starchyTotal += amount;
      else if (item.source.carbSource === "unknown") complete = false;
    }
  }

  const servings = Number.isInteger(ingredientServings) && ingredientServings > 0 ? ingredientServings : 1;
  if (complete && known.calories > 0) {
    const round = (value: number) => Math.round(value / servings);
    const carbs = round(known.carbs);
    const starchyCarbs = Math.min(carbs, round(starchyTotal));
    return {
      status: "ingredient_based",
      nutrition: {
        calories: round(known.calories), protein: round(known.protein), carbs,
        fat: round(known.fat), starchyCarbs, fibrousCarbs: carbs - starchyCarbs,
      },
    };
  }

  const missing = (Object.keys(reported) as Array<keyof typeof reported>)
    .filter(key => reported[key] === null);
  if (missing.length) return { status: "inconsistent", reasons: [`missing ${missing.join(", ")}`] };

  const values = reported as { calories: number; protein: number; carbs: number; fat: number };
  const reasons: string[] = [];
  const energyIssue = macroEnergyIssue(values,
    rows.some(row => ALCOHOL.test(String(row?.name ?? ""))));
  if (energyIssue) reasons.push(energyIssue);
  if (!fried) {
    const slack = { calories: 50, protein: 5, carbs: 8, fat: 4 };
    for (const key of Object.keys(slack) as Array<keyof typeof slack>) {
      const floor = known[key] / servings;
      if (values[key] < floor * 0.75 - slack[key]) {
        reasons.push(`${key} ${Math.round(values[key])} is below the ${Math.round(floor)} supplied by the measured ingredients alone`);
      }
    }
  }
  return reasons.length ? { status: "inconsistent", reasons } : { status: "model_estimate" };
}

/** Writes ingredient-based values onto the candidate; returns a repair hint if inconsistent. */
export async function applyNutritionReconciliation(
  recipe: any,
  ingredientServings: number,
  options: ReconciliationOptions = {},
): Promise<{ ok: true; recalculated: boolean } | { ok: false; hint: string }> {
  const result = await reconcileRecipeNutrition(recipe, ingredientServings, options);
  if (result.status === "inconsistent") {
    return {
      ok: false,
      hint: `NUTRITION MISMATCH: ${result.reasons.join("; ")}. Recalculate calories, protein, carbs, ` +
        "starchyCarbs, fibrousCarbs and fat per serving from the final ingredient quantities. " +
        "Preserve the requested dish and all active dietary and clinical protections.",
    };
  }
  if (result.status === "ingredient_based") {
    Object.assign(recipe, result.nutrition);
    if (recipe.nutrition) recipe.nutrition = { ...recipe.nutrition, ...result.nutrition };
  }
  return { ok: true, recalculated: result.status === "ingredient_based" };
}
