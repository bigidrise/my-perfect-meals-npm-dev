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
import { canonicalComposition, canonicalIngredient } from "./canonicalIngredients";
import type { IngredientComposition } from "./productDiscovery/usdaIngredientAdapter";
import { recipeIngredientQuantity, resolveRecipeIngredientGrams } from "./recipeIngredientMeasurement";
import { classifyCarbohydrateSource } from "../../shared/carbSourcePolicy";
import { ingredientMeasurementUnit } from "../../shared/ingredientMeasurements";
import { isDeepFryingBathOil, type PlausibilityContext } from "./calorieEstimator";

type Lookup = (row: any) => IngredientComposition | null;

const defaultLookup: Lookup = row => {
  const entry = canonicalIngredient(row);
  return entry ? canonicalComposition(entry) : null;
};

// One shape, not a union: the server build runs without strictNullChecks, where
// `!ok` cannot narrow a union.
export interface NutritionCheck {
  ok: boolean;
  recalculated?: boolean;
  hint?: string;
  reasons?: string[];
  unresolved?: string[];
}

export function unverifiedNutritionMessage(unresolved: string[] | undefined, language?: unknown): string {
  const spanish = /^es(?:-|$)/i.test(String(language ?? ""));
  const names = unresolved?.join(", ");
  return spanish
    ? `No pudimos verificar la información nutricional de esta receta con sus ingredientes.${names ? ` Faltan datos para: ${names}.` : ""} Inténtalo de nuevo.`
    : `We couldn't verify this recipe's nutrition against its ingredients.${names ? ` No nutrition data for: ${names}.` : ""} Please try again.`;
}

/** Grams from mass, USDA volume portions, or USDA's own size/clove portions. */
function ingredientGrams(row: any, source: IngredientComposition): number | null {
  const amount = String(row.quantity ?? row.amount ?? "");
  const unit = String(row.unit ?? "");
  const preparation = `${row.preparation ?? ""} ${row.preparationNote ?? ""} ${row.notes ?? ""} ${row.prepNote ?? ""}`;
  const direct = resolveRecipeIngredientGrams({ name: String(row.name ?? ""), amount, unit, preparation }, source)?.grams;
  if (direct) return direct;
  let size = ingredientMeasurementUnit(unit).replace(/s$/, "");
  // "2 each large eggs": the egg's USDA size portion, stated in the name.
  if (source.portionForm === "large" && ["each", "whole", "egg"].includes(size)) {
    size = String(row.name ?? "").match(/\b(small|medium|jumbo)\b/i) ? "" : "large";
  }
  if (!["large", "medium", "small", "clove"].includes(size)) return null;
  const portion = source.portions.find(p =>
    p.measure.toLowerCase().replace(/^potato /, "").match(/^[a-z]+/)?.[0] === size);
  const count = portion ? resolveRecipeIngredientGrams(
    { name: "", amount, unit: "g" }, source)?.grams : null;
  return portion && count ? count * portion.grams / portion.amount : null;
}

export interface ReconciledNutrition {
  calories: number; protein: number; carbs: number; fat: number;
  starchyCarbs: number; fibrousCarbs: number;
}

/** What the numbers rest on: calculated, supported estimate, or not verified. */
export type NutritionState = "calculated" | "estimated" | "incomplete";

type Macros = { calories: number; protein: number; carbs: number; fat: number };

/** Unrounded ingredient calculation for the whole recipe and one serving. */
export interface PreciseNutrition {
  servings: number;
  recipe: ReconciledNutrition;
  perServing: ReconciledNutrition;
}

/** What the matched ingredients supply. A lower bound, never a complete total. */
export interface KnownNutrition {
  servings: number;
  recipe: Macros;
  perServing: Macros;
  unresolved: string[];
}

export type NutritionReconciliation =
  | { status: "ingredient_based"; nutritionState: "calculated"; nutrition: ReconciledNutrition; precise: PreciseNutrition }
  | { status: "model_estimate"; nutritionState: "estimated" | "incomplete"; known: KnownNutrition; unresolved?: string[] }
  | { status: "inconsistent"; nutritionState: "incomplete"; known: KnownNutrition; reasons: string[]; unresolved?: string[] };

// Upper limits used only to judge an estimate, never to produce a value:
// no food is denser than this, or supplies more than 9 kcal or 1 g of a macro per gram.
const MAX_GRAMS_PER_ML = 1.5;
const MAX_UNKNOWN_CALORIE_SHARE = 0.25;

/** The most an unmatched ingredient could weigh, or null when its amount gives no limit. */
function maximumGrams(row: any): number | null {
  const amount = String(row?.quantity ?? row?.amount ?? "");
  const unit = ingredientMeasurementUnit(String(row?.unit ?? "")).toLowerCase().replace(/(ch|sh)es$/, "$1").replace(/s$/, "");
  const count = recipeIngredientQuantity(amount);
  if (count === null) return null;
  if (unit === "pinch" || unit === "dash") return count;
  const mass: Record<string, number> = { g: 1, gram: 1, kg: 1000, kilogram: 1000, mg: 0.001, oz: 28.349523125, ounce: 28.349523125, lb: 453.59237, pound: 453.59237 };
  if (mass[unit]) return count * mass[unit];
  const ml: Record<string, number> = { ml: 1, milliliter: 1, millilitre: 1, l: 1000, liter: 1000, litre: 1000,
    tsp: 4.92892159375, teaspoon: 4.92892159375, tbsp: 14.78676478125, tablespoon: 14.78676478125, cup: 236.5882365, "fl oz": 29.5735295625 };
  return ml[unit] ? count * ml[unit] * MAX_GRAMS_PER_ML : null;
}

/** An estimate is supported only if the unmatched ingredients could physically explain it. */
function estimateSupported(values: Macros, known: Macros, unmatched: any[], servings: number): boolean {
  if (!unmatched.length || !(known.calories > 0)) return false;
  let grams = 0;
  for (const row of unmatched) {
    const max = maximumGrams(row);
    if (max === null) return false;
    grams += max / servings;
  }
  if (grams * 9 > values.calories * MAX_UNKNOWN_CALORIE_SHARE) return false;
  return (Object.keys(known) as Array<keyof Macros>).every(key => {
    const slack = Math.max(values[key] * 0.05, key === "calories" ? 10 : 2);
    return values[key] >= known[key] - slack &&
      values[key] <= known[key] + grams * (key === "calories" ? 9 : 1) + slack;
  });
}

export interface ReconciliationOptions {
  context?: PlausibilityContext;
  lookup?: Lookup;
}

const ALCOHOL = /\b(wine|beer|rum|vodka|gin|whiske?y|bourbon|brandy|liqueur|tequila|sake|mirin|champagne|prosecco|vermouth|vino|cerveza|ron|licor)\b/i;

const LOW_ENERGY_CARB = /(erythritol|eritritol|allulose|alulosa|xylitol|xilitol|maltitol|sorbitol|isomalt|monk ?fruit|fruta del monje|stevia|sweetener|endulzante|edulcorante|sugar[- ]free|sin az[uú]car|psyllium|psilio|inulin|inulina|glucomannan|glucomanano|konjac)/i;

function number(value: unknown): number | null {
  const n = typeof value === "number" ? value
    : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Calories versus 4/4/9 energy. The tolerance covers fiber, specific energy
 * factors and rounding, so calories are checked and never overwritten by this sum.
 */
export function macroEnergyIssue(
  n: { calories: number; protein: number; carbs: number; fat: number },
  mayContainAlcohol = false,
  mayContainLowEnergyCarbs = false,
): string | null {
  const energy = 4 * n.protein + 4 * n.carbs + 9 * n.fat;
  // Sugar alcohols, allulose and added fiber are carbohydrate that supplies far less than 4 kcal/g.
  const minimum = mayContainLowEnergyCarbs ? energy - 4 * n.carbs : energy;
  if (minimum - n.calories > Math.max(40, energy * 0.15) ||
      (!mayContainAlcohol && n.calories - energy > Math.max(50, n.calories * 0.2))) {
    return `${Math.round(n.calories)} kcal does not agree with protein, carbs and fat (about ${Math.round(energy)} kcal)`;
  }
  return null;
}

export function ingredientAwareEnergyIssue(
  n: { calories: number; protein: number; carbs: number; fat: number },
  ingredientNames: string[],
): string | null {
  return macroEnergyIssue(n,
    ingredientNames.some(name => ALCOHOL.test(name)),
    ingredientNames.some(name => LOW_ENERGY_CARB.test(name)));
}

export function reconcileRecipeNutrition(
  recipe: any,
  ingredientServings: number,
  options: ReconciliationOptions = {},
): NutritionReconciliation {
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
  const lookup = options.lookup ?? defaultLookup;

  const evidence = rows.map(row => {
    const source = lookup(row);
    if (!source) return null;
    const name = String(row?.name ?? "");
    // Water and salt carry no macros, so "to taste" does not block a calculation.
    const noMacros = Object.values(source.macrosPer100g).every(value => value === 0);
    const grams = ingredientGrams(row, source) ?? (noMacros ? 0 : null);
    return grams === null ? null : { row, name, source, grams };
  });

  // Frying-bath absorption cannot be derived from the weight of the oil.
  const fried = evidence.some(e => e && isDeepFryingBathOil(e.row, e.grams, options.context));
  const known = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  let starchyTotal = 0;
  let complete = rows.length > 0 && !fried;
  // Rows whose contribution is not known: unmatched, unweighed or frying oil.
  const unmatched = rows.filter((_, index) => !evidence[index]);
  for (let item of evidence) {
    if (item && fried && isDeepFryingBathOil(item.row, item.grams, options.context)) {
      unmatched.push({ quantity: item.grams, unit: "g" });
      item = null;
    }
    if (!item) { complete = false; continue; }
    for (const key of Object.keys(known) as Array<keyof typeof known>) {
      const per100 = number(item.source.macrosPer100g[key]);
      if (per100 === null) { complete = false; continue; }
      const amount = per100 * item.grams / 100;
      known[key] += amount;
      if (key !== "carbs" || amount === 0) continue;
      const { category } = classifyCarbohydrateSource(item.source.description);
      if (item.source.carbSource === "starchy" ||
          (item.source.carbSource === "unknown" && category === "starchy_concentrated")) starchyTotal += amount;
      else if (item.source.carbSource === "unknown" && category !== "starchy_concentrated") complete = false;
    }
  }

  const servings = Number.isInteger(ingredientServings) && ingredientServings > 0 ? ingredientServings : 1;
  if (complete && known.calories > 0) {
    const split = (totals: Macros, starch: number): ReconciledNutrition => ({
      ...totals, starchyCarbs: Math.min(totals.carbs, starch),
      fibrousCarbs: Math.max(0, totals.carbs - starch),
    });
    const perServing = split({ calories: known.calories / servings, protein: known.protein / servings,
      carbs: known.carbs / servings, fat: known.fat / servings }, starchyTotal / servings);
    // Screen values are rounded once, from the unrounded per-serving result.
    const carbs = Math.round(perServing.carbs);
    const starchyCarbs = Math.min(carbs, Math.round(perServing.starchyCarbs));
    return {
      status: "ingredient_based",
      nutritionState: "calculated",
      nutrition: {
        calories: Math.round(perServing.calories), protein: Math.round(perServing.protein), carbs,
        fat: Math.round(perServing.fat), starchyCarbs, fibrousCarbs: carbs - starchyCarbs,
      },
      precise: { servings, recipe: split({ ...known }, starchyTotal), perServing },
    };
  }

  // Ingredients with no usable USDA composition or weight.
  const names = rows.filter((_, index) => !evidence[index]).map(row => String(row?.name ?? row?.item ?? "")).filter(Boolean);
  const unresolved = names.length ? { unresolved: names } : {};
  const knownNutrition: KnownNutrition = {
    servings, recipe: { ...known },
    perServing: { calories: known.calories / servings, protein: known.protein / servings,
      carbs: known.carbs / servings, fat: known.fat / servings },
    unresolved: names,
  };
  const incomplete = { nutritionState: "incomplete" as const, known: knownNutrition };

  const missing = (Object.keys(reported) as Array<keyof typeof reported>)
    .filter(key => reported[key] === null);
  if (missing.length) return { status: "inconsistent", ...incomplete, reasons: [`missing ${missing.join(", ")}`], ...unresolved };

  const values = reported as { calories: number; protein: number; carbs: number; fat: number };
  const reasons: string[] = [];
  const energyIssue = ingredientAwareEnergyIssue(values,
    rows.map(row => String(row?.name ?? row?.item ?? "")));
  if (energyIssue) reasons.push(energyIssue);
  // Starchy and fibrous are parts of total carbohydrate, so they cannot exceed it.
  // A smaller sum is allowed: some carbohydrate may remain unclassified.
  const split = starchy !== null && fibrous !== null ? starchy + fibrous : null;
  if (split !== null && split > values.carbs + Math.max(3, values.carbs * 0.1)) {
    reasons.push(`starchy plus fibrous carbs (${Math.round(split)} g) exceed total carbs (${Math.round(values.carbs)} g)`);
  }
  if (!fried) {
    const slack = { calories: 50, protein: 5, carbs: 8, fat: 4 };
    for (const key of Object.keys(slack) as Array<keyof typeof slack>) {
      const floor = known[key] / servings;
      if (values[key] < floor * 0.75 - slack[key]) {
        reasons.push(`${key} ${Math.round(values[key])} is below the ${Math.round(floor)} supplied by the measured ingredients alone`);
      }
    }
  }
  if (reasons.length) return { status: "inconsistent", ...incomplete, reasons, ...unresolved };
  const supported = estimateSupported(values, knownNutrition.perServing, unmatched, servings);
  return { status: "model_estimate", ...incomplete, nutritionState: supported ? "estimated" : "incomplete", ...unresolved };
}

/** The evidence fields to copy whenever a meal is rebuilt field by field. */
export function nutritionEvidenceFields(source: any) {
  return {
    ...(source?.nutritionPrecise ? { nutritionPrecise: source.nutritionPrecise } : {}),
    ...(source?.nutritionKnown ? { nutritionKnown: source.nutritionKnown } : {}),
  };
}

/** Records on the recipe what its numbers rest on. Neither label is a clinical clearance. */
function recordNutritionEvidence(recipe: any, result: NutritionReconciliation): void {
  delete recipe.nutritionPrecise;
  delete recipe.nutritionKnown;
  if (result.status === "ingredient_based") {
    recipe.nutritionVerification = "ingredient_reconciled";
    recipe.nutritionPrecise = result.precise;
  } else {
    recipe.nutritionVerification = result.nutritionState === "estimated"
      ? "consistency_checked_estimate" : "incomplete";
    recipe.nutritionKnown = result.known;
  }
}

/**
 * Replaces the numbers only when every ingredient has USDA evidence; otherwise
 * the recipe is left untouched for the caller's existing checks. For paths that
 * did not reconcile before, so it never rejects a meal.
 */
export function applyIngredientNutritionWhenComplete(recipe: any, ingredientServings = 1): boolean {
  const result = reconcileRecipeNutrition(recipe, ingredientServings);
  if (result.status !== "ingredient_based") return false;
  Object.assign(recipe, result.nutrition);
  recordNutritionEvidence(recipe, result);
  return true;
}

const NUTRIENTS = ["calories", "protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs"] as const;

const hundredths = (values: any) => Object.fromEntries(NUTRIENTS.map(key =>
  [key, Math.round(Number(values[key]) * 100) / 100]));

/** Yield and derived per-serving values for nutrition that is a whole-recipe total. */
export function recipeTotalServingFields(totals: any, servings: number) {
  // Divide the unrounded calculation when there is one, not the screen values.
  const source = totals.nutritionPrecise?.recipe ?? totals;
  const perServingNutrition = Object.fromEntries(NUTRIENTS.map(key =>
    [key, Math.round(Number(source[key]) / servings * 100) / 100])) as Record<typeof NUTRIENTS[number], number>;
  return {
    // A recipe total keeps the precision its per-serving values are divided from.
    ...(totals.nutritionPrecise?.recipe ? hundredths(source) : {}),
    servings, recipeYield: servings, shoppingRecipeYield: servings,
    nutritionBasis: "recipe-total" as const, shoppingQuantityBasis: "recipe_total" as const,
    servingSize: servings > 1 ? `${servings} servings` : "1 serving",
    perServingNutrition,
  };
}

/**
 * For recipes whose `nutrition` is the whole batch (desserts and beverages):
 * reconciles totals and re-derives `perServingNutrition` from them.
 */
export function applyBatchNutritionReconciliation(
  recipe: any,
  servings: number,
  options: ReconciliationOptions = {},
): NutritionCheck {
  if (!recipe || typeof recipe !== "object") return { ok: false, hint: "NUTRITION MISMATCH: no recipe returned." };
  const totals: any = { ...recipe.nutrition, ingredients: recipe.ingredients };
  const result = applyNutritionReconciliation(totals, 1, options);
  if (!result.ok) return result;
  const { ingredients: _ingredients, nutritionVerification, nutritionPrecise, nutritionKnown, ...nutrition } = totals;
  const yielded = Math.max(1, servings);
  const perYield = (values: any) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value) / yielded]));
  recipe.nutritionVerification = nutritionVerification;
  delete recipe.nutritionPrecise;
  delete recipe.nutritionKnown;
  if (nutritionPrecise) recipe.nutritionPrecise = { servings: yielded, recipe: nutritionPrecise.recipe, perServing: perYield(nutritionPrecise.recipe) };
  if (nutritionKnown) recipe.nutritionKnown = { ...nutritionKnown, servings: yielded, perServing: perYield(nutritionKnown.recipe) };
  // A rounding overshoot within tolerance is corrected, not sent back to the model.
  if (recipe.nutrition && Number(recipe.nutrition.starchyCarbs) > Number(recipe.nutrition.carbs)) {
    recipe.nutrition.starchyCarbs = Number(recipe.nutrition.carbs);
  }
  if (result.recalculated) {
    recipe.nutrition = { ...nutrition, ...hundredths(nutritionPrecise.recipe) };
    recipe.perServingNutrition = Object.fromEntries(["calories", "protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs"]
      .map(key => [key, Math.round(nutritionPrecise.recipe[key] / yielded * 100) / 100]));
  }
  return { ok: true };
}

/**
 * For a modified meal with `nutrition`. Only a declared recipe total says which
 * quantity the numbers describe; otherwise check the macros against calories alone.
 */
export function applyRefinedMealNutrition(
  meal: any,
  recipeTotal: boolean,
): NutritionCheck {
  const n = meal?.nutrition;
  if (!n) return { ok: true }; // Existing clinical gates decide whether absent numbers are acceptable.
  delete meal.nutritionVerification;
  delete meal.nutritionPrecise;
  delete meal.nutritionKnown;
  if (recipeTotal) {
    delete meal.perServingNutrition;
    return applyBatchNutritionReconciliation(meal, Number(meal.servings) || 1);
  }
  const values = {
    calories: number(n.calories), protein: number(n.protein),
    carbs: number(n.carbs), fat: number(n.fat),
  };
  if (Object.values(values).some(value => value === null)) return { ok: true };
  const issue = ingredientAwareEnergyIssue(values as Record<keyof typeof values, number>,
    (meal.ingredients ?? []).map((row: any) => String(row?.name ?? row ?? "")));
  if (issue) return { ok: false, hint: `NUTRITION MISMATCH: ${issue}. Recalculate the nutrition from the final ingredients.` };
  meal.nutritionVerification = "consistency_checked_estimate";
  return { ok: true };
}

/**
 * A preview shows the recipe without any nutrition. It is allowed only when no
 * active restriction needs a nutrient value and no recipe target was requested.
 * The caller's client must also declare that it can display a preview.
 */
export function recipePreviewPermitted(input: {
  accepted: boolean;
  envelope: any;
  numericClinicalAuthority: boolean;
  requestedTargets?: boolean;
}): boolean {
  const e = input.envelope;
  return input.accepted === true && !!e && !input.numericClinicalAuthority && !input.requestedTargets &&
    !e.hasDiabetes && !e.specialty && !e.glp1DailyTolerance &&
    (e.medicalHardLimits ?? []).length === 0 && (e.resolvedProtocolIds ?? []).length === 0;
}

const NUTRITION_FIELDS = ["calories", "protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs", "totalCarbs",
  "nutrition", "perServingNutrition", "macros", "nutritionBasis", "complianceSection", "protocolTags"];

/** Removes every unsupported number so it can be neither shown nor logged. */
export function asRecipePreview<T extends object>(meal: T): T {
  const preview: any = { ...meal, recipePreview: true, nutritionVerification: "unavailable", medicalBadges: [] };
  for (const field of NUTRITION_FIELDS) delete preview[field];
  return preview;
}

/** Writes ingredient-based values onto the candidate; returns a repair hint if inconsistent. */
export function applyNutritionReconciliation(
  recipe: any,
  ingredientServings: number,
  options: ReconciliationOptions = {},
): NutritionCheck {
  const result = reconcileRecipeNutrition(recipe, ingredientServings, options);
  if (result.status === "inconsistent") {
    return {
      ok: false,
      reasons: result.reasons,
      ...(result.unresolved ? { unresolved: result.unresolved } : {}),
      hint: `NUTRITION MISMATCH: ${result.reasons.join("; ")}. Recalculate calories, protein, carbs, ` +
        "starchyCarbs, fibrousCarbs and fat per serving from the final ingredient quantities. " +
        "Preserve the requested dish and all active dietary and clinical protections.",
    };
  }
  recordNutritionEvidence(recipe, result);
  if (result.status === "ingredient_based") {
    Object.assign(recipe, result.nutrition);
    if (recipe.nutrition) recipe.nutrition = { ...recipe.nutrition, ...result.nutrition };
  }
  return { ok: true, recalculated: result.status === "ingredient_based" };
}
