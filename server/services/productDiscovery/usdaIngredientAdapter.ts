import { USDA_NUTRIENT_FIELDS } from "./usdaBrandedAdapter";
import { CANONICAL_INGREDIENTS, normalizeIngredientName } from "../canonicalIngredients";
import type { RecipeNutrientValues } from "../../../shared/recipeNutritionContract";

const ADDITIONAL_INGREDIENT_NUTRIENTS = {
  1079: { key: "fiber", unit: "g" },
  2000: { key: "sugar", unit: "g" },
  1235: { key: "addedSugar", unit: "g" },
  1258: { key: "saturatedFat", unit: "g" },
  1093: { key: "sodium", unit: "mg" },
  1092: { key: "potassium", unit: "mg" },
  1091: { key: "phosphorus", unit: "mg" },
  1253: { key: "cholesterol", unit: "mg" },
} as const;

type AdditionalIngredientNutrient =
  typeof ADDITIONAL_INGREDIENT_NUTRIENTS[keyof typeof ADDITIONAL_INGREDIENT_NUTRIENTS]["key"];

export type IngredientMacros = Record<"calories" | "protein" | "carbs" | "fat", number | null>;
export interface IngredientComposition {
  fdcId: number;
  description: string;
  dataType: string;
  retrievedAt: string;
  macrosPer100g: IngredientMacros;
  nutrientsPer100g?: Partial<RecipeNutrientValues>;
  portions: { amount: number; grams: number; measure: string }[];
  /** Food-source allocation, not measured chemical starch or a daily allocation proof. */
  carbSource: "starchy" | "non_starchy" | "unknown";
  portionForm?: string;
}
interface IngredientRule {
  names: string[];
  description: string;
  carbSource: IngredientComposition["carbSource"];
  portionForm?: string;
}
// Identities are shared with recipe reconciliation; numbers always come from USDA.
const RULES: IngredientRule[] = CANONICAL_INGREDIENTS.map(entry => ({
  names: [...entry.en, ...entry.es], description: entry.usda,
  carbSource: entry.carbSource, portionForm: entry.portionForm,
}));
const norm = normalizeIngredientName;
const cache = new Map<string, { expires: number; value: IngredientComposition | null }>();
const inFlight = new Map<string, Promise<IngredientComposition | null>>();
let sourceUnavailableUntil = 0;
const targetName = (id: number) => {
  const field = USDA_NUTRIENT_FIELDS[id]?.target;
  return field?.replace("_kcal_per_100g", "").replace("_g_per_100g", "");
};
export function parseUsdaIngredient(food: any, carbSource: IngredientComposition["carbSource"] = "unknown"): IngredientComposition {
  if (!Number.isInteger(food?.fdcId) || !["SR Legacy", "Foundation"].includes(food?.dataType)) {
    throw new Error("Unsupported USDA ingredient record");
  }
  const macros: IngredientMacros = { calories: null, protein: null, carbs: null, fat: null };
  for (const row of food.foodNutrients ?? []) {
    const id = row.nutrient?.id;
    const key = targetName(id) as keyof IngredientMacros;
    const value = row.amount;
    const expected = USDA_NUTRIENT_FIELDS[id]?.unit;
    if (key in macros && String(row.nutrient?.unitName).toLowerCase() === expected &&
        typeof value === "number" && Number.isFinite(value) && value >= 0) macros[key] = value;
  }
  // Foundation may supply energy under an explicitly identified Atwater energy nutrient.
  if (macros.calories === null) {
    const energy = (food.foodNutrients ?? []).find((row: any) =>
      [2048, 2047].includes(row.nutrient?.id) &&
      String(row.nutrient?.unitName).toLowerCase() === "kcal" &&
      typeof row.amount === "number" && Number.isFinite(row.amount) && row.amount >= 0);
    if (energy) macros.calories = energy.amount;
  }
  const additional: Record<AdditionalIngredientNutrient, number | null> = {
    fiber: null,
    sugar: null,
    addedSugar: null,
    saturatedFat: null,
    sodium: null,
    potassium: null,
    phosphorus: null,
    cholesterol: null,
  };

  const conflicting = new Set<AdditionalIngredientNutrient>();

  for (const row of food.foodNutrients ?? []) {
    const id = row.nutrient?.id;
    const mapping = ADDITIONAL_INGREDIENT_NUTRIENTS[
      id as keyof typeof ADDITIONAL_INGREDIENT_NUTRIENTS
    ];

    if (!mapping) continue;

    const value = row.amount;

    if (String(row.nutrient?.unitName).toLowerCase() !== mapping.unit ||
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0) continue;

    if (conflicting.has(mapping.key)) continue;

    const previous = additional[mapping.key];

    if (previous !== null && previous !== value) {
      additional[mapping.key] = null;
      conflicting.add(mapping.key);
    } else {
      additional[mapping.key] = value;
    }
  }

  return {
    nutrientsPer100g: { ...macros, ...additional },
    fdcId: food.fdcId, description: String(food.description), dataType: food.dataType,
    retrievedAt: new Date().toISOString(), macrosPer100g: macros, carbSource,
    portions: (food.foodPortions ?? []).flatMap((row: any) => {
      const measure = row.modifier || row.measureUnit?.name;
      return typeof row.amount === "number" && row.amount > 0 &&
        typeof row.gramWeight === "number" && row.gramWeight > 0 && typeof measure === "string"
        ? [{ amount: row.amount, grams: row.gramWeight, measure }] : [];
    }),
  };
}
/**
 * Reuse available ingredient evidence without external requests.
 * Missing or expired evidence remains unavailable.
 */
export function lookupCachedUsdaIngredient(name: string): IngredientComposition | null {
  const key = norm(name);
  const rule = RULES.find(rule => rule.names.some(alias => norm(alias) === key));
  const cacheKey = norm(rule?.description ?? name);
  const previous = cache.get(cacheKey);

  if (!previous || previous.expires <= Date.now() || !previous.value) {
    return null;
  }

  return { ...previous.value, portionForm: rule?.portionForm };
}

export async function lookupUsdaIngredient(name: string, fetcher: typeof fetch = fetch): Promise<IngredientComposition | null> {
  const key = norm(name);
  const rule = RULES.find(rule => rule.names.some(alias => norm(alias) === key));
  const description = rule?.description ?? name;
  const cacheKey = norm(description);
  const previous = cache.get(cacheKey);
  if (previous && previous.expires > Date.now()) return previous.value ? { ...previous.value, portionForm: rule?.portionForm } : null;
  const pending = inFlight.get(cacheKey);
  if (pending) {
    const value = await pending;
    return value ? { ...value, portionForm: rule?.portionForm } : null;
  }
  if (sourceUnavailableUntil > Date.now()) throw new Error("USDA source temporarily unavailable");
  const request = (async () => {
    // The existing public demo credential supports Development exploration only.
    // No credential is exposed in the meal response or logged.
    const apiKey = process.env.USDA_FDC_API_KEY || process.env.USDA_API_KEY || "DEMO_KEY";
    const search = new URL("https://api.nal.usda.gov/fdc/v1/foods/search");
    search.searchParams.set("api_key", apiKey);
    // The search syntax rejects parentheses and apostrophes; matching below stays exact.
    search.searchParams.set("query", description.replace(/\(.*?\)/g, " ").replace(/['"]/g, " ").trim());
    search.searchParams.set("dataType", "SR Legacy,Foundation");
    search.searchParams.set("pageSize", "20");
    const response = await fetcher(search, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("USDA source unavailable");
    const result = await response.json() as any;
    const match = (result.foods ?? []).find((food: any) =>
      norm(food.description ?? "") === norm(description) &&
      ["SR Legacy", "Foundation"].includes(food.dataType));
    let value: IngredientComposition | null = null;
    if (match) {
      const detailUrl = `https://api.nal.usda.gov/fdc/v1/food/${match.fdcId}?api_key=${encodeURIComponent(apiKey)}`;
      const detail = await fetcher(detailUrl, { signal: AbortSignal.timeout(10000) });
      if (!detail.ok) throw new Error("USDA source unavailable");
      const food = await detail.json();
      value = parseUsdaIngredient(food, rule?.carbSource);
      if (value.fdcId !== match.fdcId || norm(value.description) !== norm(description)) {
        throw new Error("USDA ingredient identity mismatch");
      }
    }
    cache.set(cacheKey, { expires: Date.now() + (value ? 86400000 : 60000), value });
    return value;
  })();
  inFlight.set(cacheKey, request);
  try {
    const value = await request;
    return value ? { ...value, portionForm: rule?.portionForm } : null;
  } catch {
    // Bound failed-source retry traffic across users and recipes; preserve valid cached evidence.
    sourceUnavailableUntil = Date.now() + 60000;
    throw new Error("USDA source unavailable");
  } finally { inFlight.delete(cacheKey); }
}
