/**
 * MPM nutrition code measured against independently calculated reference recipes.
 * `test.failing` marks a known defect: it starts failing once the defect is fixed.
 */
import fs from "node:fs";
import records from "./fixtures/usdaReferenceRecords.json";
import reference from "./fixtures/nutritionReferenceRecipes.json";
import { canonicalComposition, canonicalIngredient } from "../services/canonicalIngredients";
import { reconcileRecipeNutrition } from "../services/recipeNutritionReconciliation";
import { resolveRecipeIngredientGrams } from "../services/recipeIngredientMeasurement";
import {
  calculateIngredientNutrition, calculatePerServingNutrition, sumRecipeNutrition,
} from "../services/recipeNutritionMath";
import { scaleIngredientQuantity } from "../services/servingScaling";

const NUTRIENTS = ["calories", "protein", "carbs", "fat"] as const;
const SYSTEMS = ["us", "metric"] as const;
const all = reference.recipes as any[];
const complete = all.filter(r => r.complete);
const incomplete = all.filter(r => !r.complete);
const RECORDS = records.records as Record<string, any>;
const zero = { calories: 0, protein: 0, carbs: 0, fat: 0 };
const STARCHY = new Set(["rice_white_dry", "rice_white_cooked", "potato", "lentils_dry"]);
const composition = (key: string): any => ({
  fdcId: RECORDS[key]?.fdcId ?? 0, description: RECORDS[key]?.description ?? key,
  dataType: RECORDS[key]?.dataType ?? "SR Legacy", retrievedAt: records.retrieved,
  macrosPer100g: RECORDS[key]?.per100g ?? zero,
  portions: RECORDS[key]?.portions ?? (key === "water" ? [{ amount: 1, grams: 237, measure: "cup" }] : []),
  carbSource: STARCHY.has(key) ? "starchy" : "non_starchy",
  portionForm: key === "egg" ? "large" : undefined,
});
/** MPM's arithmetic using the reference compositions, independent of its catalog. */
const referenceLookup = (recipe: any) => (row: any) => {
  const found = recipe.ingredients.find((i: any) => i.name === row.name);
  return found?.record ? composition(found.record) : null;
};

function mpmRecipe(recipe: any, system: "us" | "metric", servings: number) {
  return {
    ingredients: recipe.ingredients.map((i: any) => {
      const [quantity, unit] = i[system];
      return { name: i.name, quantity: scaleIngredientQuantity(quantity, servings), unit };
    }),
  };
}

/** 4% or 5% of reference; near zero (under 50 kcal or 5 g) uses +/-5 kcal or +/-0.5 g. */
function agrees(nutrient: string, actual: number, expected: number, tolerance: number) {
  const nearZero = nutrient === "calories" ? expected < 50 : expected < 5;
  const allowed = nearZero ? (nutrient === "calories" ? 5 : 0.5) : expected * tolerance;
  return Math.abs(actual - expected) <= allowed + 1e-9;
}

/** One row per recipe, yield and unit system. */
function measure(lookup?: (recipe: any) => any) {
  return complete.flatMap(recipe => reference.yields.flatMap(servings => SYSTEMS.map(system => {
    const result = reconcileRecipeNutrition(mpmRecipe(recipe, system, servings), servings,
      lookup ? { lookup: lookup(recipe) } : {}) as any;
    const check = (tolerance: number) => Object.fromEntries(NUTRIENTS.map(n => [n,
      result.status === "ingredient_based" && agrees(n, result.nutrition[n], recipe.perServing[n], tolerance)]));
    return {
      recipe: recipe.id, servings, system, status: result.status,
      unresolved: result.unresolved ?? [], expected: recipe.perServing,
      actual: result.nutrition ?? null, at4: check(0.04), at5: check(0.05),
    };
  })));
}

describe("nutrition reference recipes", () => {
  const weightErrors = (units: (unit: string) => boolean) => all.flatMap(recipe => recipe.ingredients.flatMap((item: any) =>
    !item.record || item.gramsPerServing === 0 ? [] : SYSTEMS.flatMap(system => {
      const [quantity, unit] = item[system];
      if (!units(unit) || ["medium", "large"].includes(unit)) return []; // size portions: covered by the recipe runs
      const grams = resolveRecipeIngredientGrams(
        { name: item.name, amount: String(quantity), unit }, composition(item.record))?.grams;
      return Math.abs((grams ?? NaN) - item.gramsPerServing) < 0.001 ? [] : [`${item.name}: ${quantity} ${unit}`];
    })));
  const MASS = new Set(["g", "oz"]);

  test("gram and ounce quantities resolve to the reference ingredient weights", () => {
    expect(weightErrors(unit => MASS.has(unit))).toEqual([]);
  });

  test.failing("DEFECT: cup, spoon and millilitre quantities resolve to the reference weights", () => {
    expect([...new Set(weightErrors(unit => !MASS.has(unit)))]).toEqual([]);
  });

  test("ingredient, whole-recipe and per-serving math matches at every yield before rounding", () => {
    for (const recipe of complete) for (const servings of reference.yields) {
      const parts = recipe.ingredients.map((i: any) => i.gramsPerServing > 0
        ? calculateIngredientNutrition(composition(i.record).macrosPer100g, i.gramsPerServing * servings)
        : calculateIngredientNutrition(zero, 1));
      const total = sumRecipeNutrition(parts);
      const each = calculatePerServingNutrition(total, servings);
      for (const n of NUTRIENTS) {
        expect(total[n]).toBeCloseTo(recipe.wholeRecipe[String(servings)][n], 8);
        expect(each[n]).toBeCloseTo(recipe.perServing[n], 8);
      }
    }
  });

  test("ingredient quantities scale linearly to 1, 2, 4, 6, 8 and 12 servings", () => {
    for (const recipe of all) for (const item of recipe.ingredients) for (const system of SYSTEMS) {
      const [quantity] = item[system];
      for (const servings of reference.yields) {
        const scaled = scaleIngredientQuantity(quantity, servings);
        if (typeof quantity === "number") expect(Number(scaled)).toBeCloseTo(quantity * servings, 8);
        else expect(scaled).toBe(quantity);
      }
    }
  });

  test("whenever the engine calculates from reference compositions, its rounded output is correct", () => {
    for (const recipe of complete) for (const servings of reference.yields) for (const system of SYSTEMS) {
      const result = reconcileRecipeNutrition(mpmRecipe(recipe, system, servings), servings,
        { lookup: referenceLookup(recipe) }) as any;
      if (result.status !== "ingredient_based") continue; // measurement gaps are reported above
      for (const n of NUTRIENTS) expect(Math.abs(result.nutrition[n] - recipe.perServing[n])).toBeLessThanOrEqual(0.5 + 1e-6);
    }
  });

  test("catalog values match the fetched USDA records; accuracy is measured and reported", () => {
    for (const recipe of all) for (const item of recipe.ingredients) {
      const entry = canonicalIngredient(item.name);
      if (!entry || !item.record || !RECORDS[item.record]) continue;
      expect(canonicalComposition(entry)!.macrosPer100g).toEqual(RECORDS[item.record].per100g);
    }
    const report = { shipped: measure(), referenceCompositions: measure(referenceLookup) };
    if (process.env.NUTRITION_REPORT) fs.writeFileSync(process.env.NUTRITION_REPORT, JSON.stringify(report, null, 1));
    expect(report.shipped).toHaveLength(complete.length * reference.yields.length * SYSTEMS.length);
  });

  test("raw and cooked states are not interchanged", () => {
    expect(canonicalIngredient("cooked white rice")!.id).toBe("rice_white_cooked");
    expect(canonicalIngredient("dry white rice")!.id).toBe("rice_white_dry");
    expect(canonicalIngredient({ name: "chicken breast", preparationNote: "grilled" })).toBeNull();
    expect(canonicalIngredient("cooked chicken breast")).toBeNull();
  });

  test("a recipe with an unmatched ingredient is never labelled calculated and nothing is invented", () => {
    for (const recipe of incomplete) {
      const result = reconcileRecipeNutrition(mpmRecipe(recipe, "metric", 4), 4, { lookup: referenceLookup(recipe) }) as any;
      expect(result.status).not.toBe("ingredient_based");
      expect(result.unresolved).toEqual(recipe.unresolved);
      expect(result.nutrition).toBeUndefined();
    }
  });

  test.failing("DEFECT: the shipped catalog can calculate every complete reference recipe", () => {
    expect(measure().filter(r => r.status !== "ingredient_based")).toEqual([]);
  });

  test.failing("DEFECT: known ingredient values are kept when another ingredient is unmatched", () => {
    const recipe = incomplete[0];
    const result = reconcileRecipeNutrition(mpmRecipe(recipe, "metric", 1), 1, { lookup: referenceLookup(recipe) }) as any;
    expect(result.knownSubtotal ?? result.nutrition).toBeDefined();
  });

  test.failing("DEFECT: a consistent but wrong AI estimate is not accepted", () => {
    const recipe = incomplete[0];
    const truth = recipe.knownPerServingSubtotal;
    // 40% high, yet calories agree with the macros.
    const guess = { calories: 0, protein: truth.protein * 1.4, carbs: truth.carbs * 1.4, fat: truth.fat * 1.4 };
    guess.calories = 4 * guess.protein + 4 * guess.carbs + 9 * guess.fat;
    const result = reconcileRecipeNutrition({ ...mpmRecipe(recipe, "metric", 1), ...guess }, 1,
      { lookup: referenceLookup(recipe) });
    expect(result.status).not.toBe("model_estimate");
  });

  test.failing("DEFECT: per-serving values times 12 servings stay within 0.5 of the whole recipe", () => {
    for (const recipe of complete) for (const system of SYSTEMS) {
      const result = reconcileRecipeNutrition(mpmRecipe(recipe, system, 12), 12, { lookup: referenceLookup(recipe) }) as any;
      if (result.status !== "ingredient_based") continue;
      for (const n of NUTRIENTS) {
        expect(Math.abs(result.nutrition[n] * 12 - recipe.wholeRecipe["12"][n])).toBeLessThanOrEqual(0.5);
      }
    }
  });
});
