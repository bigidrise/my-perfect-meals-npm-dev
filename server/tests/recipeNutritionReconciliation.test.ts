import { normalizeAndCheckMealIngredients } from "../services/mealCompletionPipeline";
import { projectChefMealBoardNutrition } from "../../client/src/lib/chefMealBoardHandoff";
import { normalizeMealPlanNutrition } from "../../shared/mealPlanNutritionTransfer";
import { boardNutrition, hasNutrient, canLogNutrition, knownSubtotals, maskUnknownNutrition } from "../../shared/knownNutrition";
import { deriveCarbs } from "../utils/carbClassifier";
import { applyRefinedMealNutrition, applyBatchNutritionReconciliation, applyNutritionReconciliation, reconcileRecipeNutrition, applyIngredientNutritionWhenComplete, recipeTotalServingFields } from "../services/recipeNutritionReconciliation";
import { formatCreatorRecipe } from "../services/formatCreatorRecipe";
import { mealMacroSnapshot } from "../../client/src/lib/mealMacroSnapshot";
import { selectionForRecipe } from "../../shared/mealShoppingSelection";
import { parseMeasurementNumber } from "../../shared/units";
import { CANONICAL_INGREDIENTS, canonicalComposition, canonicalIngredient, normalizeIngredientName } from "../services/canonicalIngredients";
import { parseUsdaIngredient } from "../services/productDiscovery/usdaIngredientAdapter";

// Per-100 g values and portions as published by USDA FoodData Central.
const food = (calories: number, protein: number, carbs: number, fat: number,
  carbSource: "starchy" | "non_starchy" = "non_starchy",
  portions: { amount: number; grams: number; measure: string }[] = [], portionForm?: string) => ({
  ...parseUsdaIngredient({ fdcId: 1, dataType: "SR Legacy", description: "x", foodNutrients: [] }, carbSource),
  macrosPer100g: { calories, protein, carbs, fat }, portions, portionForm,
});
const table: Record<string, any> = {
  "chicken breast": food(120, 22.5, 0, 2.62),
  "all-purpose flour": food(364, 10.33, 76.31, 0.98, "starchy", [{ amount: 1, grams: 125, measure: "cup" }]),
  "instant yeast": food(325, 40.44, 41.22, 7.61, "non_starchy", [{ amount: 1, grams: 4, measure: "tsp" }]),
  "water": food(0, 0, 0, 0, "non_starchy", [{ amount: 1, grams: 237, measure: "cup" }]),
  "olive oil": food(884, 0, 0, 100, "non_starchy", [{ amount: 1, grams: 13.5, measure: "tbsp" }]),
  "salt": food(0, 0, 0, 0, "non_starchy", [{ amount: 1, grams: 6, measure: "tsp" }]),
  "tomato sauce": food(24, 1.2, 5.31, 0.3, "non_starchy", [{ amount: 1, grams: 245, measure: "cup" }]),
  "low-fat mozzarella": food(298, 23.7, 4.44, 20.4, "non_starchy", [{ amount: 1, grams: 86.2, measure: "cup" }]),
  "oregano": food(265, 9, 68.92, 4.28, "non_starchy", [{ amount: 1, grams: 1, measure: "tsp, leaves" }], "leaves"),
};
const lookup = (row: any) => table[String(row.name).replace(/^raw /, "")] ?? null;
const row = (name: string, quantity: string, unit: string) => ({ name, quantity, unit });
const pizza = () => ({
  calories: 400, protein: 68, carbs: 38, starchyCarbs: 34, fibrousCarbs: 4, fat: 8,
  ingredients: [
    row("raw chicken breast", "10", "oz"), row("all-purpose flour", "2", "cup"),
    row("instant yeast", "2", "tsp"), row("water", "2/3", "cup"), row("olive oil", "2", "tbsp"),
    row("salt", "1/2", "tsp"), row("tomato sauce", "1/2", "cup"),
    row("low-fat mozzarella", "1/2", "cup"), row("oregano", "1", "tsp"),
  ],
});

describe("recipe nutrition reconciliation", () => {
  it("calculates the reported pizza per serving from all of its ingredients", () => {
    const recipe = pizza();
    expect(applyNutritionReconciliation(recipe, 2, { lookup })).toEqual({ ok: true, recalculated: true });
    expect(recipe).toMatchObject({ calories: 838, protein: 52, carbs: 102, fat: 23 });
    expect(recipe.starchyCarbs + recipe.fibrousCarbs).toBe(recipe.carbs);
  });

  it("rejects the same numbers when evidence is incomplete, without changing them", async () => {
    const recipe = pizza();
    recipe.ingredients.push(row("mystery seasoning", "1", "tsp"));
    const result = await reconcileRecipeNutrition(recipe, 2, { lookup });
    expect(result.status).toBe("inconsistent");
    expect(recipe.calories).toBe(400);
  });

  it("rejects macro and calorie disagreement with no ingredient evidence", async () => {
    const result = await reconcileRecipeNutrition(
      { calories: 400, protein: 68, carbs: 38, fat: 8, ingredients: [row("seitan", "4", "oz")] }, 1, { lookup });
    expect(result.status).toBe("inconsistent");
  });

  it("keeps a consistent estimate, including normal fiber and rounding differences", async () => {
    const result = await reconcileRecipeNutrition(
      { calories: 350, protein: 18, carbs: 55, fat: 8, ingredients: [row("lentils", "1", "cup")] }, 1, { lookup });
    expect(result.status).toBe("model_estimate");
  });

  it("labels what the numbers rest on", () => {
    const reconciled: any = pizza();
    applyNutritionReconciliation(reconciled, 2);
    expect(reconciled.nutritionVerification).toBe("ingredient_reconciled");
    const estimate: any = { calories: 350, protein: 18, carbs: 55, fat: 8, ingredients: [row("lentils", "1", "cup")] };
    applyNutritionReconciliation(estimate, 1);
    // Nothing about an entirely unmatched recipe supports its numbers.
    expect(estimate.nutritionVerification).toBe("incomplete");
  });
});

describe("shared English and Spanish ingredient identities", () => {
  const spanish = () => [
    row("pechuga de pollo cruda", "10", "onzas"), row("harina de trigo", "2", "tazas"),
    row("levadura instantánea", "2", "cucharaditas"), row("agua", "2/3", "taza"),
    row("aceite de oliva", "2", "cucharadas"), row("sal", "1/2", "cucharadita"),
    row("salsa de tomate", "1/2", "taza"), row("queso mozzarella bajo en grasa", "1/2", "taza"),
    row("orégano seco", "1", "cucharadita"),
  ];

  it("calculates the same pizza from either language using the bundled USDA records", () => {
    const english = reconcileRecipeNutrition(pizza(), 2);
    const translated = reconcileRecipeNutrition({ ...pizza(), ingredients: spanish() }, 2);
    expect(english.status).toBe("ingredient_based");
    expect(translated).toEqual(english);
  });

  it("has a USDA record for every identity and no name claimed twice", () => {
    const owners = new Map<string, string>();
    for (const entry of CANONICAL_INGREDIENTS) {
      expect(canonicalComposition(entry)).not.toBeNull();
      for (const name of [...entry.en, ...entry.es]) {
        const key = normalizeIngredientName(name);
        expect(owners.get(key) ?? entry.id).toBe(entry.id);
        owners.set(key, entry.id);
      }
    }
  });

  it("does not apply a raw composition to a cooked or canned food", () => {
    expect(canonicalIngredient({ name: "chicken breast", notes: "cooked and shredded" })).toBeNull();
    expect(canonicalIngredient({ name: "pechuga de pollo", preparationNote: "asada" })).toBeNull();
    expect(canonicalIngredient("cooked chicken breast")).toBeNull();
    expect(canonicalIngredient("arroz blanco cocido")?.id).toBe("rice_white_cooked");
    expect(canonicalIngredient("rice")).toBeNull();
  });

  it("uses USDA size and clove portions for counted items", () => {
    const result = reconcileRecipeNutrition({
      ingredients: [row("large eggs", "2", "each"), row("garlic", "2", "cloves"), row("onion", "1", "medium")],
    }, 1);
    expect(result.status).toBe("ingredient_based");
  });

  it("does not need a measured amount for salt or water", () => {
    const recipe = { ingredients: [row("all-purpose flour", "1", "cup"), row("salt", "to taste", ""), row("water", "", "")] };
    expect(reconcileRecipeNutrition(recipe, 1).status).toBe("ingredient_based");
  });

  it("keeps quantities and nutrition consistent through saving, shopping and macro logging", () => {
    const recipe: any = { id: "pizza-1", name: "Pizza", ...pizza(), ingredients: pizza().ingredients.map((r: any) => ({ ...r })) };
    applyNutritionReconciliation(recipe, 2);
    const perServing = { calories: recipe.calories, protein: recipe.protein, carbs: recipe.carbs, fat: recipe.fat };
    // Craving/Create a Dish release shape for twice the generated yield.
    recipe.ingredients = recipe.ingredients.map((r: any) => ({ ...r, quantity: String(parseMeasurementNumber(r.quantity)! / 2) }));
    const released = { ...recipe, ...formatCreatorRecipe(recipe, 4) };
    const saved = JSON.parse(JSON.stringify(released));
    expect(saved.nutritionVerification).toBe("ingredient_reconciled");
    // Totals now come from the unrounded serving, so allow the screen rounding.
    const released4 = mealMacroSnapshot(saved) as any;
    expect(released4.servings).toBe(4);
    for (const [key, value] of Object.entries(perServing)) expect(Math.abs(released4[key] - value)).toBeLessThanOrEqual(0.5);
    const shopping = selectionForRecipe(saved, "craving_creator").selection!;
    expect(shopping).toMatchObject({ recipeYield: 4, quantityBasis: "recipe_total" });
    const again = reconcileRecipeNutrition(saved, 4);
    expect(again.status).toBe("ingredient_based");
    if (again.status === "ingredient_based") {
      expect(Math.abs(again.nutrition.calories - perServing.calories)).toBeLessThanOrEqual(5);
    }
  });

  it("reconciles batch totals and derives each serving from them", () => {
    const dessert: any = {
      nutrition: { calories: 100, protein: 1, carbs: 10, fat: 1 },
      ingredients: [{ name: "all-purpose flour", amount: "1", unit: "cup" }],
    };
    expect(applyBatchNutritionReconciliation(dessert, 5)).toEqual({ ok: true });
    expect(dessert.nutrition.calories).toBe(455);
    expect(dessert.perServingNutrition.calories).toBe(91);
  });
});

describe("low-energy carbohydrates and refined meals", () => {
  const sugarFree = () => ({ calories: 150, protein: 4, carbs: 40, fat: 6 });

  it("allows sugar alcohols to supply less energy without relaxing ordinary recipes", () => {
    const sweetened: any = { ...sugarFree(), ingredients: [row("erythritol", "40", "g")] };
    expect(applyNutritionReconciliation(sweetened, 1).ok).toBe(true);
    const ordinary: any = { ...sugarFree(), ingredients: [row("rice syrup", "40", "g")] };
    expect(applyNutritionReconciliation(ordinary, 1).ok).toBe(false);
  });

  it("recalculates a refined recipe total from its final ingredients", () => {
    const meal: any = {
      servings: 2, nutrition: { calories: 100, protein: 1, carbs: 1, fat: 1 },
      ingredients: [row("olive oil", "2", "tbsp")], nutritionVerification: "stale",
    };
    expect(applyRefinedMealNutrition(meal, true)).toEqual({ ok: true });
    expect(meal.nutrition.fat).toBeGreaterThan(25);
    expect(meal.perServingNutrition.fat).toBeCloseTo(meal.nutrition.fat / 2);
    expect(meal.nutritionVerification).toBe("ingredient_reconciled");
  });

  it("does not guess the basis of an undeclared refined meal", () => {
    const meal: any = { nutrition: { calories: 450, protein: 35, carbs: 40, fat: 14 }, ingredients: [row("olive oil", "1", "cup")] };
    expect(applyRefinedMealNutrition(meal, false)).toEqual({ ok: true });
    expect(meal.nutrition.calories).toBe(450);
    expect(meal.nutritionVerification).toBe("consistency_checked_estimate");
    meal.nutrition.calories = 100;
    expect(applyRefinedMealNutrition(meal, false).ok).toBe(false);
  });
});

describe("recorded recipe fixtures", () => {
  const rows = (list: string[][]) => list.map(([quantity, unit, name]) => ({ quantity, unit, name }));
  const frittata = rows([["3", "large", "eggs"], ["2", "cups", "fresh spinach"], ["1", "cup", "cherry tomatoes"],
    ["1/4", "cup", "onion"], ["1", "clove", "garlic"], ["1", "tbsp", "olive oil"]]);

  it("calculates the frittata from every ingredient, weighing cherry tomatoes as cherry tomatoes", () => {
    expect(reconcileRecipeNutrition({ calories: 1, protein: 1, carbs: 1, fat: 1, ingredients: frittata }, 1)).toMatchObject({
      status: "ingredient_based",
      nutrition: { calories: 395, protein: 22, carbs: 14, fat: 28, starchyCarbs: 0, fibrousCarbs: 14 },
    });
  });

  const eggs = rows([["3", "large", "eggs"], ["1/4", "cup", "plain nonfat Greek yogurt"],
    ["1", "tsp", "mustard powder"], ["1", "tsp", "lemon juice"], ["1/2", "tsp", "paprika"]]);

  it("replaces a low AI estimate for the deviled eggs with every ingredient's USDA value", () => {
    expect(reconcileRecipeNutrition({ calories: 219, protein: 19, carbs: 5, fat: 14, ingredients: eggs }, 1)).toMatchObject({
      status: "ingredient_based",
      nutrition: { calories: 266, protein: 26, carbs: 5, fat: 15, starchyCarbs: 0, fibrousCarbs: 5 },
    });
  });

  it("names the ingredient it has no data for instead of inventing a value", () => {
    expect(reconcileRecipeNutrition({ calories: 100, protein: 1, carbs: 1, fat: 1,
      ingredients: rows([["1", "tsp", "dragon salt blend"]]) }, 1)).toMatchObject({ unresolved: ["dragon salt blend"] });
  });

  it("does not count plain dairy sugar as starch when a split has to be estimated", () => {
    expect(deriveCarbs(eggs, 5)).toMatchObject({ starchyCarbs: 0, fibrousCarbs: 5 });
    expect(deriveCarbs(rows([["1", "cup", "greek yogurt"], ["1", "tbsp", "honey"]]), 20).starchyCarbs).toBeGreaterThan(0);
    expect(deriveCarbs(rows([["1", "cup", "cooked rice"], ["1", "cup", "milk"]]), 40).starchyCarbs).toBe(40);
  });

  it("replaces numbers only when every ingredient is known, and never rejects", () => {
    const known: any = { calories: 219, protein: 19, carbs: 5, fat: 14, ingredients: eggs };
    expect(applyIngredientNutritionWhenComplete(known)).toBe(true);
    expect(known).toMatchObject({ calories: 266, protein: 26, nutritionVerification: "ingredient_reconciled" });
    const unknown: any = { calories: 100, ingredients: rows([["1", "tsp", "dragon salt blend"]]) };
    expect(applyIngredientNutritionWhenComplete(unknown)).toBe(false);
    expect(unknown).toEqual({ calories: 100, ingredients: unknown.ingredients });
  });

  it("corrects a rounding overshoot of starch in a batch without another request", () => {
    const batch: any = { ingredients: rows([["1", "tsp", "dragon salt blend"]]),
      nutrition: { calories: 400, protein: 10, carbs: 50, fat: 18, starchyCarbs: 52, fibrousCarbs: 0 } };
    expect(applyBatchNutritionReconciliation(batch, 2).ok).toBe(true);
    expect(batch.nutrition.starchyCarbs).toBe(50);
  });
});

describe("serving and measurement integrity", () => {
  const one = (factor: number) => [["3", "large", "eggs"], ["1", "tbsp", "olive oil"]]
    .map(([quantity, unit, name]) => ({ quantity: String(Number(quantity) * factor), unit, name }));
  const single = (reconcileRecipeNutrition({ ingredients: one(1) }, 1) as any).nutrition;

  it.each([1, 2, 4])("keeps %s-serving totals and one-serving values apart through save, plan and shopping", servings => {
    const meal: any = { id: "fixture", name: "Fried eggs", ingredients: one(servings) };
    expect(applyIngredientNutritionWhenComplete(meal)).toBe(true);
    Object.assign(meal, recipeTotalServingFields(meal, servings));
    // Rounded once per recipe, so allow half a unit per serving.
    expect(Math.abs(meal.calories - single.calories * servings)).toBeLessThanOrEqual(servings / 2);
    expect(Math.abs(meal.perServingNutrition.calories - single.calories)).toBeLessThanOrEqual(0.5);

    const saved = JSON.parse(JSON.stringify(meal)); // Favorites store the card as is.
    expect(mealMacroSnapshot(saved).calories).toBeCloseTo(meal.perServingNutrition.calories, 1);
    expect(normalizeMealPlanNutrition(saved).nutrition.calories).toBeCloseTo(meal.perServingNutrition.calories, 0);
    expect(selectionForRecipe(saved, "fridge-rescue").selection).toMatchObject({ recipeYield: servings });
  });

  it("gives the same nutrition for ounces, pounds, grams and kilograms, and never equates weight with protein", () => {
    const results = [["8", "oz"], ["0.5", "lb"], ["226.8", "g"], ["0.2268", "kg"]].map(([quantity, unit]) =>
      (reconcileRecipeNutrition({ ingredients: [{ quantity, unit, name: "chicken breast" }] }, 1) as any).nutrition);
    for (const result of results) expect(result).toEqual(results[0]);
    expect(results[0].protein).toBeGreaterThan(30);
    expect(results[0].protein).toBeLessThan(70);
  });

  it("does not treat a cooked ingredient as the raw one", () => {
    expect(canonicalIngredient({ name: "chicken breast", notes: "cooked" })).toBeNull();
    expect(canonicalIngredient({ name: "chicken breast", notes: "raw" })).not.toBeNull();
  });

  it("rejects one-serving numbers reported for a four-serving recipe", () => {
    const ingredients = [...one(4), { quantity: "1", unit: "tsp", name: "dragon salt blend" }];
    expect(reconcileRecipeNutrition({ calories: 340, protein: 19, carbs: 1, fat: 28, ingredients }, 1).status)
      .toBe("inconsistent");
  });

  it("keeps unknown board nutrition separate from a recorded zero", () => {
    expect(boardNutrition({ calories: 0, protein: "12", carbs: "" })).toEqual({ calories: 0, protein: 12, carbs: null, fat: null });
    expect(hasNutrient({ nutrition: { fat: 0 } }, "fat")).toBe(true);
    expect(hasNutrient({ nutrition: { fat: null } }, "fat")).toBe(false);
  });
});

describe("unknown nutrition in totals and displays", () => {
  const known = { nutrition: { calories: 300, protein: 20, carbs: 30, fat: 10 } };
  const partial = { nutrition: { calories: 100, protein: null, carbs: 0 }, fat: 2 };

  it("keeps the known subtotal and names the incomplete totals", () => {
    expect(knownSubtotals([known, partial])).toEqual({
      calories: 400, protein: 20, carbs: 30, fat: 12, uncertainFields: ["protein"],
    });
    expect(knownSubtotals([known]).uncertainFields).toEqual([]);
    expect(knownSubtotals([{}]).uncertainFields).toEqual(
      expect.arrayContaining(["calories", "protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs"]));
  });

  it("blanks only unrecorded values and blocks logging an incomplete meal", () => {
    expect(maskUnknownNutrition(partial, { calories: 100, protein: 0, carbs: 0, fat: 2 }))
      .toEqual({ calories: 100, protein: null, carbs: 0, fat: 2 });
    expect(canLogNutrition(partial)).toBe(false);
    expect(canLogNutrition(known)).toBe(true);
  });
});



describe("oversized shrimp recipe regression", () => {
  const recipe = {
    calories: 840,
    protein: 62,
    carbs: 12,
    fat: 64,
    ingredients: [
      { name: "shrimp", quantity: "2", unit: "lb" },
      { name: "coconut milk", quantity: "2", unit: "cups" },
      { name: "red curry paste", quantity: "4", unit: "tbsp" },
      { name: "coconut oil", quantity: "2", unit: "tbsp" },
      { name: "basil", quantity: "2", unit: "cups" },
      { name: "lime juice", quantity: "2", unit: "tbsp" },
      { name: "salt", quantity: "2", unit: "tsp" },
    ],
  };

  it("rejects the excessive single-serving ingredient portion", () => {
    const check = normalizeAndCheckMealIngredients(
      recipe.ingredients,
      1,
      "Spicy Coconut Curry Shrimp",
    );

    expect(check.sanityValid).toBe(false);
  });

  it("rejects contradictory ingredient-based nutrition", () => {
    expect(reconcileRecipeNutrition(recipe, 1).status)
      .toBe("inconsistent");
  });

  it("preserves recipe yield and unknown carbohydrate values", () => {
    const meal = projectChefMealBoardNutrition({
      servings: 4,
      nutritionBasis: "per-serving",
      nutrition: {
        calories: 420,
        carbs: 20,
        starchyCarbs: null,
        fibrousCarbs: 0,
      },
    });

    expect(meal.servings).toBe(4);
    expect(meal.nutritionBasis).toBe("per-serving");
    expect(meal.nutrition.starchyCarbs).toBeNull();
    expect(meal.nutrition.fibrousCarbs).toBe(0);
  });
});
