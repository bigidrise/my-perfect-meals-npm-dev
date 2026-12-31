/**
 * calorieEstimator.ts
 *
 * Pure, dependency-free utility functions extracted from unifiedMealPipeline.ts.
 * They are kept here so they can be unit-tested without importing the entire
 * pipeline (which has many heavyweight side-effect imports).
 *
 * These functions act as a *plausibility gate* — they are intentionally
 * approximate and catch order-of-magnitude errors, not rounding differences.
 */

import { canonicalComposition, canonicalIngredient } from "./canonicalIngredients";
import { parseMeasurementNumber } from "../../shared/units";
import {
  approximateEggGrams, approximateWholeIngredientGrams, EGG_COUNT_UNITS, freshEggPart,
  ingredientMeasurementName, ingredientMeasurementUnit, hasEggSize, isProteinPowder,
} from "../../shared/ingredientMeasurements";
import { formatGroundMeatLeanRatio } from "../../shared/ingredientSpecificationStandard";

// ─────────────────────────────────────────────────────────────────────────────
// estimateCaloriesFromIngredients
// ─────────────────────────────────────────────────────────────────────────────

export interface PlausibilityContext {
  instructions?: string[];
  description?: string;
}

export interface NutritionPlausibilityResult {
  plausible: boolean;
  reportedPerServing: number;
  estimatedPerServing: number;
  baseFoodPerServing: number;
  cookingMediumPerServing: number;
  ratio: number;
  direction: "ok" | "under-reported" | "over-reported";
  hasCookingMediumOil: boolean;
}

export const NUTRITION_PLAUSIBILITY_LOW = 0.35;
export const NUTRITION_PLAUSIBILITY_HIGH = 2.5;

const DEEP_FRY_BATH_EXPLICIT_MIN_GRAMS = 100; // ~0.46 cup when ingredient explicitly states "for deep frying"
const DEEP_FRY_BATH_INFERRED_MIN_GRAMS = 200; // ~0.92 cup when inferred from deep-fry instructions

const COOKING_OIL_PATTERN = /\b(oil|vegetable oil|canola oil|peanut oil|sunflower oil|corn oil|avocado oil|olive oil|coconut oil|ghee|shortening|lard|aceite|manteca)\b/i;
const FINISHING_OR_FLAVOR_OIL_PATTERN = /\b(extra[- ]?virgin|sesame oil|toasted sesame|chili oil|truffle oil|walnut oil|flaxseed oil|hemp oil|pumpkin seed oil|aceite de s[eé]samo|aceite de oliva virgen extra)\b/i;
const DEEP_FRY_EXPLICIT_PATTERN = /\b(deep[- ]?fry(?:ing)?|deep[- ]?fried|for\s+frying|frying\s+oil|submerge\s+in\s+hot\s+oil|fre[ií]r\s+en\s+aceite\s+abundante|fre[ií]r\s+por\s+inmersi[oó]n|para\s+fre[ií]r)\b/i;
const NON_BATH_USE_PATTERN = /\b(shallow[- ]?fry(?:ing)?|pan[- ]?fry(?:ing)?|saut[eé](?:ing)?|stir[- ]?fry(?:ing)?|sauce|dressing|vinaigrette|marinade|aioli|mayo|pesto|drizzle|finish(?:ing)?|toss(?:ed)?|whisk(?:ed)?|batter|dough|roast(?:ing)?|bake|baking|curry|tadka|tempering|saltear|salsa|aderezo|rociar)\b/i;

function ingredientText(ingredient: SanityIngredient): string {
  return [ingredient.name, ingredient.notes, ingredient.preparationNote]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");
}

function isExplicitFryingBathIngredient(ingredient: SanityIngredient, grams: number): boolean {
  if (!Number.isFinite(grams) || grams < DEEP_FRY_BATH_EXPLICIT_MIN_GRAMS) return false;
  const text = ingredientText(ingredient);
  if (!COOKING_OIL_PATTERN.test(text)) return false;
  if (NON_BATH_USE_PATTERN.test(text) || FINISHING_OR_FLAVOR_OIL_PATTERN.test(text)) return false;
  return DEEP_FRY_EXPLICIT_PATTERN.test(text);
}

/**
 * Identifies an individual oil ingredient used as an immersion deep-frying
 * cooking medium rather than oil incorporated into sauces, batters, sautéing,
 * shallow-frying, or drizzled onto finished food.
 */
export function isDeepFryingBathOil(
  ingredient: SanityIngredient,
  grams: number,
  context?: PlausibilityContext,
): boolean {
  if (isExplicitFryingBathIngredient(ingredient, grams)) return true;
  if (!Number.isFinite(grams) || grams < DEEP_FRY_BATH_INFERRED_MIN_GRAMS) return false;
  const ingText = ingredientText(ingredient);
  if (!COOKING_OIL_PATTERN.test(ingText)) return false;
  if (NON_BATH_USE_PATTERN.test(ingText) || FINISHING_OR_FLAVOR_OIL_PATTERN.test(ingText)) return false;

  const instructionText = Array.isArray(context?.instructions)
    ? context!.instructions.join(" ")
    : "";
  const combinedContext = `${instructionText} ${context?.description || ""}`;
  if (!DEEP_FRY_EXPLICIT_PATTERN.test(combinedContext)) return false;

  if (/\b(shallow[- ]?fry|pan[- ]?fry)\b/i.test(instructionText) && !/\bdeep[- ]?fry/i.test(instructionText)) {
    return false;
  }

  return true;
}

/**
 * Water and ready-to-use broth are mostly water. Without this, "chicken broth"
 * matched "chicken" and was counted as meat, failing ordinary soups.
 */
function thinLiquidKcalPer100g(name: string): number | null {
  const n = name.toLowerCase().trim();
  if (/^(?:(?:filtered|cold|warm|hot|boiling|tap)\s+)*(?:water|agua)$/.test(n)) return 0;
  if (!/\b(?:broth|stock|caldo)\b/.test(n)) return null;
  // Concentrates are dense, and "chicken poached in broth" is still chicken.
  if (/\b(?:bouillon|cubes?|powder|concentrate[d]?|paste|base|condensed|granules|for|in|with|en|para|con)\b/.test(n)) return null;
  return 15;
}

function estimateIngredientKcal(ing: SanityIngredient): { grams: number; kcal: number } | null {
  if (!ing || typeof ing.name !== "string" || !ing.name.trim()) return null;
  if (typeof ing.unit !== "string" || !ing.unit.trim()) return null;
  const qty = resolveIngredientQuantity(ing);
  if (qty === null) return null;

  const toGrams = (q: number, unit: string, name: string): number | null => {
    const u = unit.toLowerCase().trim();
    const n = ingredientMeasurementName(name);
    if (u === 'cup' || u === 'cups') {
      if (thinLiquidKcalPer100g(name) !== null) return q * 240;
      if (n.includes('flour') && !n.includes('almond')) return q * 125;
      if (n.includes('almond flour') || n.includes('almond meal')) return q * 96;
      if (n.includes('sugar') || n.includes('sweetener')) return q * 200;
      if (n.includes('oil') || n.includes('butter') || n.includes('ghee') || n.includes('shortening')) return q * 218;
      if (n.includes('cream') || n.includes('milk') || n.includes('water') || n.includes('juice')) return q * 240;
      return q * 150;
    }
    if (u === 'tbsp' || u === 'tablespoon' || u === 'tablespoons') return q * 14;
    if (u === 'tsp' || u === 'teaspoon' || u === 'teaspoons') return q * 5;
    if (u === 'oz' || u === 'ounce' || u === 'ounces') return q * 28;
    if (u === 'lb' || u === 'pound' || u === 'pounds') return q * 454;
    if (u === 'g' || u === 'gram' || u === 'grams') return q;
    if (u === 'kg') return q * 1000;
    if (u === 'ml' || u === 'milliliter' || u === 'milliliters') return q;
    if (u === 'l') return q * 1000;
    if (u === 'fl oz') return q * 29.5735295625;
    return null;
  };

  const kcalPer100g = (name: string): number => {
    const n = name.toLowerCase();
    const thinLiquid = thinLiquidKcalPer100g(name);
    if (thinLiquid !== null) return thinLiquid;
    if (/\b(oil|coconut oil|vegetable oil|olive oil|avocado oil|canola)\b/.test(n)) return 884;
    if (/\b(butter|ghee|shortening|lard|margarine)\b/.test(n)) return 720;
    if (/\b(almond flour|almond meal)\b/.test(n)) return 580;
    if (/\b(coconut flour)\b/.test(n)) return 440;
    if (/\b(flour|all.purpose|whole.wheat|wheat flour)\b/.test(n)) return 360;
    if (/\b(sugar|brown sugar|cane sugar|coconut sugar)\b/.test(n)) return 400;
    if (/\b(honey|maple syrup|agave)\b/.test(n)) return 300;
    if (/\b(heavy cream|whipping cream)\b/.test(n)) return 345;
    if (/\b(coconut cream)\b/.test(n)) return 230;
    if (/\b(coconut milk)\b/.test(n)) return 150;
    if (/\b(cream cheese)\b/.test(n)) return 350;
    if (/\b(cheese|cheddar|parmesan|mozzarella|feta|gouda)\b/.test(n)) return 380;
    if (/\b(chocolate|cocoa butter|cacao)\b/.test(n) && !/powder/.test(n)) return 550;
    if (/\b(cocoa powder|cacao powder)\b/.test(n)) return 230;
    if (/\b(peanut butter|almond butter|nut butter|tahini)\b/.test(n)) return 590;
    if (/\b(almond|cashew|walnut|pecan|macadamia|pistachio|pine nut)\b/.test(n)) return 600;
    if (/\b(oat|oats|rolled oat|granola)\b/.test(n)) return 380;
    if (/\b(rice|quinoa|couscous)\b/.test(n)) return 130;
    if (/\b(pasta|noodle|spaghetti|penne|fettuccine)\b/.test(n)) return 140;
    if (/\b(bread|tortilla|cracker|pita)\b/.test(n)) return 265;
    if (/\b(potato|sweet potato|yam)\b/.test(n)) return 85;
    if (/\b(chicken|turkey|beef|pork|lamb|fish|salmon|tuna|shrimp|cod)\b/.test(n)) return 165;
    const egg = freshEggPart(n);
    if (egg) return egg === "white" ? 52 : egg === "yolk" ? 322 : 155;
    if (/\b(milk|yogurt|kefir|buttermilk)\b/.test(n)) return 60;
    if (/\b(fruit|apple|banana|mango|berry|strawberry|blueberry|raspberry|cherry)\b/.test(n)) return 55;
    if (/\b(avocado)\b/.test(n)) return 160;
    if (/\b(bean|lentil|chickpea|legume)\b/.test(n)) return 110;
    if (/\b(tofu|tempeh)\b/.test(n)) return 120;
    if (/\b(vegetable|broccoli|spinach|kale|carrot|onion|pepper|tomato|zucchini|mushroom|cucumber|lettuce|celery|cauliflower|asparagus)\b/.test(n)) return 25;
    return 80;
  };

  const grams = approximateEggGrams(ing.name, String(qty), ing.unit || '') ??
    approximateWholeIngredientGrams(ing.name, qty, ing.unit) ??
    toGrams(qty, ingredientMeasurementUnit(ing.unit || ''), ing.name);
  if (grams === null || !Number.isFinite(grams) || grams <= 0) return null;
  return { grams, kcal: (grams / 100) * kcalPer100g(ing.name) };
}

/** Rough per-serving calorie estimate from ingredient list.
 *  Used ONLY as a plausibility gate — not as a nutrition calculator.
 *  Catches catastrophic AI-reported vs. ingredient-implied calorie mismatches.
 *  Accuracy is intentionally approximate; tolerances are loose enough to allow
 *  cooking-loss variance while catching order-of-magnitude failures. */
export function estimateCaloriesFromIngredients(
  ingredients: SanityIngredient[],
  servings: number = 1
): number {
  if (!Number.isInteger(servings) || servings <= 0) return 0;
  let totalKcal = 0;
  for (const ing of ingredients) {
    const est = estimateIngredientKcal(ing);
    if (!est) return 0;
    totalKcal += est.kcal;
  }
  return Number.isFinite(totalKcal) ? totalKcal / servings : 0;
}

/**
 * Evaluates reported per-serving calories against ingredient-implied energy.
 *
 * For standard cooking (sautéing, shallow-frying, sauces, dressings, finishing
 * oil, baking, grilling), 100% of every ingredient is counted in the denominator
 * with the exact [0.35, 2.5] plausibility ratio bounds.
 *
 * When a recipe explicitly includes an immersion deep-frying oil bath (≥100g),
 * consumed energy physically lies between the non-bath edible ingredients
 * (plus retained frying oil — never excluding frying oil or assuming an
 * unsupported absorption percentage) and the total pot energy. The exact same
 * [0.35, 2.5] plausibility bounds are applied to that physical interval.
 */
export function evaluateNutritionPlausibility(
  ingredients: SanityIngredient[],
  reportedPerServing: number,
  servings: number = 1,
  context?: PlausibilityContext,
): NutritionPlausibilityResult {
  if (!Number.isInteger(servings) || servings <= 0 || ingredients.length === 0) {
    return {
      plausible: true,
      reportedPerServing,
      estimatedPerServing: 0,
      baseFoodPerServing: 0,
      cookingMediumPerServing: 0,
      ratio: 1,
      direction: "ok",
      hasCookingMediumOil: false,
    };
  }

  const estimatedRows: Array<{ ing: SanityIngredient; grams: number; kcal: number }> = [];
  for (const ing of ingredients) {
    const est = estimateIngredientKcal(ing);
    if (!est) {
      return {
        plausible: true,
        reportedPerServing,
        estimatedPerServing: 0,
        baseFoodPerServing: 0,
        cookingMediumPerServing: 0,
        ratio: 1,
        direction: "ok",
        hasCookingMediumOil: false,
      };
    }
    estimatedRows.push({ ing, grams: est.grams, kcal: est.kcal });
  }

  // Classify frying-medium oil strictly per individual ingredient so other oils
  // in the same recipe (e.g. curry/sauce/finishing oil) stay 100% in baseFood.
  const explicitBathIndices = new Set<number>();
  estimatedRows.forEach((row, idx) => {
    if (isExplicitFryingBathIngredient(row.ing, row.grams)) {
      explicitBathIndices.add(idx);
    }
  });
  let inferredBathIndex = -1;
  if (explicitBathIndices.size === 0) {
    let largestGrams = 0;
    estimatedRows.forEach((row, idx) => {
      if (isDeepFryingBathOil(row.ing, row.grams, context) && row.grams > largestGrams) {
        largestGrams = row.grams;
        inferredBathIndex = idx;
      }
    });
  }

  let baseFoodTotal = 0;
  let cookingMediumTotal = 0;
  estimatedRows.forEach((row, idx) => {
    const isBath = explicitBathIndices.has(idx) || idx === inferredBathIndex;
    if (isBath) {
      cookingMediumTotal += row.kcal;
    } else {
      baseFoodTotal += row.kcal;
    }
  });

  const baseFoodPerServing = baseFoodTotal / servings;
  const cookingMediumPerServing = cookingMediumTotal / servings;
  const totalPerServing = baseFoodPerServing + cookingMediumPerServing;
  const hasCookingMediumOil = cookingMediumPerServing > 0;

  if (!hasCookingMediumOil) {
    const ratio = totalPerServing > 0 ? reportedPerServing / totalPerServing : 1;
    const plausible = ratio >= NUTRITION_PLAUSIBILITY_LOW && ratio <= NUTRITION_PLAUSIBILITY_HIGH;
    const direction = plausible ? "ok" : (ratio < NUTRITION_PLAUSIBILITY_LOW ? "under-reported" : "over-reported");
    return {
      plausible,
      reportedPerServing,
      estimatedPerServing: totalPerServing,
      baseFoodPerServing,
      cookingMediumPerServing: 0,
      ratio,
      direction,
      hasCookingMediumOil: false,
    };
  }

  // Deep-frying cooking medium present:
  // Consumed calories must neither catastrophically under-report the edible
  // food (ratio against baseFoodPerServing < 0.35) nor exceed total pot energy
  // (baseFood + bath oil). Because deep-frying retains oil, when baseFood > 0
  // reported calories below 0.35 * baseFood fail; reported calories above
  // totalPerServing also fail.
  const lowerRatio = baseFoodPerServing > 0 ? reportedPerServing / baseFoodPerServing : 1;
  const upperRatio = totalPerServing > 0 ? reportedPerServing / totalPerServing : 1;
  const underReported = baseFoodPerServing > 0 && lowerRatio < NUTRITION_PLAUSIBILITY_LOW;
  const overReported = totalPerServing > 0 && upperRatio > 1.0 && lowerRatio > NUTRITION_PLAUSIBILITY_HIGH;
  const plausible = !underReported && !overReported;
  const direction = underReported ? "under-reported" : overReported ? "over-reported" : "ok";

  return {
    plausible,
    reportedPerServing,
    estimatedPerServing: totalPerServing,
    baseFoodPerServing,
    cookingMediumPerServing,
    ratio: underReported ? lowerRatio : upperRatio,
    direction,
    hasCookingMediumOil: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// checkIngredientSanity
// ─────────────────────────────────────────────────────────────────────────────

export interface SanityIngredient {
  name: string;
  quantity?: string | number;
  amount?: string | number;
  unit: string;
  notes?: string;
  preparationNote?: string;
}

export interface SanityOption {
  name?: string;
  ingredients?: SanityIngredient[];
}

// Accept either supported measurement field without concealing conflicts.
function resolveIngredientQuantity(ingredient: SanityIngredient): number | null {
  const values = [ingredient.amount, ingredient.quantity]
    .filter(value => value !== undefined && value !== null);

  if (values.length === 0) return null;

  const parsed = values.map(value =>
    typeof value === "string" || typeof value === "number"
      ? parseMeasurementNumber(value)
      : null
  );

  if (parsed.some(value =>
    value === null || !Number.isFinite(value) || value <= 0
  )) return null;

  const quantity = parsed[0]!;
  if (parsed.some(value => value !== quantity)) return null;

  return quantity;
}

const GENERATED_MEASURED_UNITS = new Set([
  "g", "kg", "oz", "lb", "ml", "l",
  "cup", "tbsp", "tsp", "fl oz",
]);

/**
 * Deterministic pre-validation normalizer for newly generated ingredient rows.
 * Resolves ordinary correctable formatting gaps without regenerating the meal:
 * - Unsized fresh egg counts (e.g. "2 each eggs" → "2 each large eggs", USDA 50g large reference)
 * - Preserves explicit sizes, quantities, and non-egg rows unchanged; never invents missing quantities.
 */
export function normalizeGeneratedIngredientRows<T>(input: T): T {
  if (!Array.isArray(input)) return input;
  return input.map(row => {
    if (!row || typeof row !== "object") return row;
    const rawName = (row as Record<string, unknown>).name;
    const rawUnit = (row as Record<string, unknown>).unit;
    if (typeof rawName !== "string" || !rawName.trim() || typeof rawUnit !== "string" || !rawUnit.trim()) {
      return row;
    }
    // "cup slices" is a cup of sliced food: the form belongs to the name.
    const shaped = rawUnit.trim().toLowerCase()
      .match(/^(cups?|tbsp|tsp|tablespoons?|teaspoons?),?\s+(slices|sliced|chunks|chopped|diced|halves|pieces|cubes|mashed|pureed)$/);
    const unit = ingredientMeasurementUnit(shaped ? shaped[1] : rawUnit);
    let nextName = formatGroundMeatLeanRatio(rawName);
    if (shaped && !new RegExp(`\\b(?:${shaped[2]}|slice[ds]?)\\b`, "i").test(nextName)) {
      // Mashed and pureed weigh differently, so they stay part of the food's identity.
      nextName = /^(?:mashed|pureed)$/.test(shaped[2]) ? `${shaped[2]} ${nextName.trim()}` : `${nextName.trim()} ${shaped[2]}`;
    }
    if (freshEggPart(nextName) !== null && EGG_COUNT_UNITS.has(unit) && !hasEggSize(nextName, unit)) {
      const trimmed = nextName.trim();
      const isSpanish = /\b(huevos?|claras? de huevo|yemas? de huevo)\b/i.test(
        trimmed.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
      );
      nextName = isSpanish
        ? `${trimmed} grandes`
        : `large ${trimmed}`;
    }
    if (shaped) return { ...row, name: nextName, unit };
    return nextName !== rawName ? { ...row, name: nextName } : row;
  }) as unknown as T;
}

/** Strict measurement boundary for newly generated recipes. */
export function validateGeneratedIngredientMeasurements(input: unknown): boolean {
  if (!Array.isArray(input) || input.length === 0) return false;

  return input.every(row => {
    if (!row || typeof row !== "object") return false;
    if (typeof row.name !== "string" || !row.name.trim()) return false;
    if (typeof row.unit !== "string" || !row.unit.trim()) return false;

    const quantity = resolveIngredientQuantity(row);
    if (quantity === null) return false;

    const unit = ingredientMeasurementUnit(row.unit);
    const name = ingredientMeasurementName(row.name);

    if (unit === "scoop" || unit === "scoops") {
      return isProteinPowder(row.name);
    }

    if (GENERATED_MEASURED_UNITS.has(unit)) return true;

    if (freshEggPart(row.name) && EGG_COUNT_UNITS.has(unit)) {
      return hasEggSize(row.name, unit);
    }

    if (approximateWholeIngredientGrams(row.name, quantity, unit) !== null) {
      return true;
    }

    // "1 medium banana" is a real count only when USDA weighs that size of that food.
    if (unit === "small" || unit === "medium" || unit === "large") {
      const entry = canonicalIngredient(row);
      const source = entry ? canonicalComposition(entry) : null;
      if (source?.portions.some(portion => portion.measure.toLowerCase().startsWith(`${unit} `))) return true;
    }

    if (unit === "sprig" || unit === "sprigs") {
      return /\b(rosemary|thyme|oregano|sage|parsley|cilantro|dill|mint|basil|tarragon|marjoram|romero|tomillo|perejil|albahaca)\b/.test(name);
    }

    return false;
  });
}

function eggCountEquivalent(ingredient: SanityIngredient): number | null {
  const quantity = resolveIngredientQuantity(ingredient);
  if (quantity === null || quantity <= 0) return null;
  const unit = ingredientMeasurementUnit(ingredient.unit || "");
  const name = ingredientMeasurementName(ingredient.name);
  // Concentrated or formulated products cannot safely use fresh-egg conversions.
  if (/\b(powder|powdered|dried|substitute|replacer|mix)\b/.test(name)) return null;
  if (EGG_COUNT_UNITS.has(unit)) {
    return quantity;
  }
  const gramsPerEgg = /\bwhites?\b/.test(name) ? 33 : /\byolks?\b/.test(name) ? 17 : 50;
  const grams = approximateEggGrams(name, String(quantity), unit);
  return grams === null ? null : grams / gramsPerEgg;
}

/** Dish-class-aware ingredient quantity sanity check.
 *  Returns false when any single ingredient quantity is unrealistic for the
 *  given dish class (baked, confection, or standard) and serving count.
 *  Intended to catch catastrophic AI output — not to enforce culinary precision. */

const PROTEIN_PORTION_FAMILIES = [
  /\b(shrimps?|prawns?|camarones?|gambas?)\b/i,
  /\b(chicken|pollo|turkey|pavo)\b/i,
  /\b(beef|steak|res|bistec|sirloin|ribeye)\b/i,
  /\b(pork|cerdo|lamb|cordero)\b/i,
  /\b(salmon|salmón|tilapia|cod|bacalao|tuna|atún|halibut|trout|trucha|fish fillet)\b/i,
];

function physicalMassOz(quantity: number, unit: string): number | null {
  switch (ingredientMeasurementUnit(unit)) {
    case "oz": return quantity;
    case "lb": return quantity * 16;
    case "g": return quantity / 28.349523125;
    case "kg": return quantity * 1000 / 28.349523125;
    default: return null;
  }
}

/**
 * Catch gross generated portions, not ordinary portion variation.
 * This is not a clinical ceiling or a recommended serving size.
 */
export function isUnrequestedProteinPortionOutlier(
  name: string,
  quantity: number,
  unit: string,
  servings: number,
  description: string,
): boolean {
  if (/\b(broth|stock|bouillon|sauce|paste|powder|bones?|bone-in|shell-on|caldo|salsa|huesos?|con hueso|con cáscara)\b/i.test(name)) {
    return false;
  }

  const family = PROTEIN_PORTION_FAMILIES.find(pattern => pattern.test(name));
  if (!family) return false;

  const ounces = physicalMassOz(quantity, unit);

  if (ounces === null || ounces / servings <= 16) return false;

  // Honor a matching explicitly requested physical quantity.
  // Existing clinical and safety validation still applies.
  const explicitWeights = description.matchAll(
    /(\d+(?:\.\d+)?)\s*(ounces?|oz|pounds?|lbs?|kilograms?|kg|grams?|g|onzas?|libras?|kilogramos?|gramos?)\b\s*(?:of\s+|de\s+)?([^,.;\n]{1,60})/gi
  );

  for (const match of explicitWeights) {
    if (!family.test(match[3])) continue;

    const requested = physicalMassOz(Number(match[1]), match[2]);

    if (requested !== null &&
        Math.abs(requested - ounces) < 0.05) {
      return false;
    }
  }

  return true;
}

export function checkIngredientSanity(
  options: SanityOption[],
  servings: number = 1,
  description?: string
): boolean {
  const s = Math.max(1, servings);

  // Dish-class detection — calibrates thresholds to realistic culinary ratios
  const desc = (description || '').toLowerCase();
  const isDeepFried = /\b(deep[- ]fried|bhature|tempura|fritters?|pakoras?|samosas?|churros?|donuts?|doughnuts?)\b/.test(desc);
  const isBaked = !isDeepFried && /\b(cake|cookie|cookies|bread|loaf|muffin|muffins|brownie|brownies|pastry|cupcake|cupcakes|scone|scones|biscuit|biscuits|pancake|pancakes|waffle|waffles|tart|pie|danish|croissant)\b/.test(desc);
  const isConfection = /\b(truffle|fudge|candy|caramel|toffee|praline|nougat)\b/.test(desc);
  const isBakedOrConfection = isBaked || isConfection;

  for (const opt of options) {
    for (const ing of (opt.ingredients || [])) {
      const name = ingredientMeasurementName(ing.name || '');
      if (typeof ing.unit !== "string" || !ing.unit.trim()) return false;
      const unit = ingredientMeasurementUnit(ing.unit);
      const measuredUnits = new Set([
        "g", "kg", "oz", "lb", "ml", "l",
        "cup", "tbsp", "tsp", "fl oz",
        "scoop", "scoops", "clove", "cloves", "sprig", "sprigs", "whole",
      ]);
      const countedEgg = freshEggPart(ing.name || "") !== null &&
        EGG_COUNT_UNITS.has(unit);
      const countQuantity = resolveIngredientQuantity(ing);
      if (countQuantity === null) return false;
      const wholeGrams = approximateWholeIngredientGrams(
        ing.name, countQuantity, unit
      );
      if (!measuredUnits.has(unit) && !countedEgg && wholeGrams === null) return false;
      if (unit === "whole" && !countedEgg && wholeGrams === null) return false;
      if (wholeGrams !== null && wholeGrams > 2000 * s) return false;
      // Reject missing, malformed, nonfinite and nonpositive quantities
      // before applying existing culinary sanity thresholds.
      const qty = resolveIngredientQuantity(ing);
      if (qty === null) return false;
      if (isUnrequestedProteinPortionOutlier(
        ing.name || "", qty, unit, s, description || ""
      )) return false;
      if (/\beggs?\b/.test(name) && !/\b(noodles?|eggplant)\b/.test(name)) {
        const eggCount = eggCountEquivalent(ing);
        if (eggCount === null || eggCount > Math.max(6, 4 * s)) return false;
      }
      const isCup = unit === 'cup' || unit === 'cups';

      // Flour — baked goods: ≤1.5 cups/serving; standard: ≤4 cups/serving
      if (name.includes('flour') && isCup) {
        const flourLimit = isBakedOrConfection ? Math.max(1.5, 1.5 * s) : Math.max(8, 4 * s);
        if (qty > flourLimit) {
          return false;
        }
      }

      // Added fats in cups — baked: ≤0.5 cup total (≤0.25/serving); deep-fried: ≤2 cups; standard: ≤1 cup total
      const isFat = /\b(oil|butter|coconut oil|ghee|shortening|lard|margarine)\b/.test(name);
      if (isFat && isCup) {
        const fatLimit = isDeepFried
          ? Math.max(2.0, 0.5 * s)
          : isBakedOrConfection
            ? Math.max(0.5, 0.25 * s)
            : Math.max(1.0, 0.5 * s);
        if (qty > fatLimit) {
          return false;
        }
      }

      // Added sugars in cups — ≤0.25 cup/serving regardless of dish class
      const isSugar = /\b(sugar|coconut sugar|brown sugar|cane sugar)\b/.test(name);
      if (isSugar && isCup) {
        const sugarLimit = Math.max(0.5, 0.25 * s);
        if (qty > sugarLimit) {
          return false;
        }
      }

      // Heavy liquids in cups (coconut cream, heavy cream) — ≤0.5 cup/serving
      const isHeavyLiquid = /\b(coconut cream|heavy cream|condensed milk|evaporated milk)\b/.test(name);
      if (isHeavyLiquid && isCup) {
        const liquidLimit = Math.max(1.0, 0.5 * s);
        if (qty > liquidLimit) {
          return false;
        }
      }
    }
  }
  return true;
}
