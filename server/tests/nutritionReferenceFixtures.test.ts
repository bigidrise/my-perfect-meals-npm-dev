/**
 * MPM nutrition code measured against independently calculated reference recipes.
 * `test.failing` marks a known defect: it starts failing once the defect is fixed.
 */
import fs from "node:fs";
import records from "./fixtures/usdaReferenceRecords.json";
import reference from "./fixtures/nutritionReferenceRecipes.json";
import { canonicalComposition, canonicalIngredient } from "../services/canonicalIngredients";
import { applyNutritionReconciliation, reconcileRecipeNutrition } from "../services/recipeNutritionReconciliation";
import { resolveRecipeIngredientGrams } from "../services/recipeIngredientMeasurement";
import {
  calculateIngredientNutrition, calculatePerServingNutrition, sumRecipeNutrition,
} from "../services/recipeNutritionMath";
import { scaleIngredientQuantity } from "../services/servingScaling";
import { canLogNutrition, knownSubtotals, maskUnknownNutrition, preciseNutrient } from "../../shared/knownNutrition";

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
  // The catalog's declared cup form, matching the reference recipes ("chopped onion").
  portionForm: key === "egg" ? "large" : key === "onion" ? "chopped" : undefined,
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
    const precise = (tolerance: number) => Object.fromEntries(NUTRIENTS.map(n => [n,
      !!result.precise && agrees(n, result.precise.perServing[n], recipe.perServing[n], tolerance)]));
    // What the screen shows: grams to one decimal, calories whole.
    const shown = (tolerance: number) => Object.fromEntries(NUTRIENTS.map(n => {
      const value = result.precise?.perServing[n];
      return [n, value !== undefined && agrees(n, n === "calories" ? Math.round(value) : Math.round(value * 10) / 10,
        recipe.perServing[n], tolerance)];
    }));
    const whole = (tolerance: number) => Object.fromEntries(NUTRIENTS.map(n => [n, !!result.precise &&
      agrees(n, result.precise.recipe[n], recipe.wholeRecipe[String(servings)][n], tolerance)]));
    return {
      recipe: recipe.id, servings, system, status: result.status,
      unresolved: result.unresolved ?? [], expected: recipe.perServing,
      actual: result.nutrition ?? null, at4: check(0.04), at5: check(0.05),
      precise4: precise(0.04), precise5: precise(0.05),
      oneDecimal4: shown(0.04), oneDecimal5: shown(0.05),
      whole4: whole(0.04), whole5: whole(0.05),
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

  test("cup, spoon and millilitre quantities resolve to the reference weights", () => {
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

  test("the shipped catalog can calculate every complete reference recipe", () => {
    expect(measure().filter(r => r.status !== "ingredient_based")).toEqual([]);
  });

  test("known ingredient values are kept when another ingredient is unmatched", () => {
    const recipe = incomplete[0];
    const result = reconcileRecipeNutrition(mpmRecipe(recipe, "metric", 1), 1, { lookup: referenceLookup(recipe) }) as any;
    for (const n of NUTRIENTS) expect(result.known.perServing[n]).toBeCloseTo(recipe.knownPerServingSubtotal[n], 4);
    expect(result.known.unresolved).toEqual(recipe.unresolved);
  });

  test("a consistent but unsupported AI estimate is marked incomplete", () => {
    const recipe = incomplete[0];
    const truth = recipe.knownPerServingSubtotal;
    // 40% high, yet calories agree with the macros.
    const guess = { calories: 0, protein: truth.protein * 1.4, carbs: truth.carbs * 1.4, fat: truth.fat * 1.4 };
    guess.calories = 4 * guess.protein + 4 * guess.carbs + 9 * guess.fat;
    const result = reconcileRecipeNutrition({ ...mpmRecipe(recipe, "metric", 1), ...guess }, 1,
      { lookup: referenceLookup(recipe) });
    expect(result.nutritionState).toBe("incomplete");
  });

  test("unrounded per-serving values times the yield equal the whole recipe", () => {
    for (const recipe of complete) for (const servings of reference.yields) for (const system of SYSTEMS) {
      const result = reconcileRecipeNutrition(mpmRecipe(recipe, system, servings), servings, { lookup: referenceLookup(recipe) }) as any;
      expect(result.precise.servings).toBe(servings);
      for (const n of NUTRIENTS) {
        expect(result.precise.perServing[n] * servings).toBeCloseTo(recipe.wholeRecipe[String(servings)][n], 3);
        expect(result.precise.recipe[n]).toBeCloseTo(recipe.wholeRecipe[String(servings)][n], 3);
      }
    }
  });

  test("an unmatched ingredient without estimate evidence is incomplete even when figures look right", () => {
    const recipe = incomplete[0]; // 2 g of garam masala
    const truth = recipe.knownPerServingSubtotal;
    const result = reconcileRecipeNutrition({ ...mpmRecipe(recipe, "metric", 1), ...truth }, 1,
      { lookup: referenceLookup(recipe) }) as any;
    expect(result).toMatchObject({ status: "model_estimate", nutritionState: "incomplete" });
  });

  test("incomplete nutrition keeps its label and subtotal and cannot be logged", () => {
    const recipe = incomplete[0];
    const meal: any = { ...mpmRecipe(recipe, "metric", 1), calories: 600, protein: 60, carbs: 30, fat: 26.7 };
    expect(applyNutritionReconciliation(meal, 1, { lookup: referenceLookup(recipe) }).ok).toBe(true);
    expect(meal.nutritionVerification).toBe("incomplete");
    expect(meal.nutritionKnown.perServing.calories).toBeCloseTo(recipe.knownPerServingSubtotal.calories, 4);
    expect(canLogNutrition(meal)).toBe(false);
    expect(knownSubtotals([meal]).uncertainFields).toContain("calories");
    expect(Object.values(maskUnknownNutrition(meal, { calories: 600, protein: 60, carbs: 30, fat: 26.7 })))
      .toEqual([null, null, null, null, null, null].slice(0, 6));
    // Day totals take the matched subtotal, never the unverified figure.
    expect(knownSubtotals([meal]).calories).toBeCloseTo(recipe.knownPerServingSubtotal.calories, 0);
  });

  test("a cup weight that depends on an unstated preparation is refused, not guessed", () => {
    const source = (portions: [string, number][]): any => ({
      portions: portions.map(([measure, grams]) => ({ amount: 1, measure, grams })) });
    const grams = (portions: [string, number][], preparation = "") => resolveRecipeIngredientGrams(
      { name: "food", amount: "1", unit: "cup", preparation }, source(portions))?.grams ?? null;
    const cut: [string, number][] = [["cup, chopped", 160], ["cup, sliced", 115]];
    expect(grams(cut)).toBeNull();
    expect(grams(cut, "sliced")).toBe(115);
    expect(grams([["cup packed", 220], ["cup unpacked", 145]])).toBeNull();
    expect(grams([["cup, whipped", 120]])).toBeNull();
    expect(grams([["cup, whipped", 120], ["cup, fluid (yields 2 cups whipped)", 238]])).toBe(238);
  });

  test("unrounded values feed calculations only while they still match the card", () => {
    const meal = { nutritionPrecise: { perServing: { fat: 9.46 }, recipe: { fat: 37.84 } } };
    expect(preciseNutrient(meal, "fat", 9)).toBe(9.46);
    expect(preciseNutrient(meal, "fat", 38)).toBe(37.84);
    expect(preciseNutrient(meal, "fat", 14)).toBe(14); // edited card: old calculation ignored
  });
});
