/** @jest-environment node */
import {
  buildChefAuthoredMeal,
  buildChefAuthoredMealWithEvidence,
} from "../services/chefAuthoredRecipe";
import { chefAuthoredRecipeSchema, perServingIngredientLine } from "../../shared/chefAuthoredRecipe";
import { buildChefRecipeSource } from "../../shared/chefRecipeSource";
import { selectionForRecipe, prepareShoppingSelection } from "../../shared/mealShoppingSelection";

const input = (servings: number) => chefAuthoredRecipeSchema.parse({
  title: "Lemon chicken", servings,
  ingredients: [
    { quantity: "12", unit: "oz", name: "chicken breast" },
    { quantity: "1 1/2", unit: "tbsp", name: "olive oil" },
  ],
  instructions: ["Season.", "Bake."],
});

describe.each([1, 2, 4, 6])("chef recipe yielding %i", servings => {
  const { meal, perServing } = buildChefAuthoredMeal(input(servings));

  it("keeps the authored text and yield, and divides nutrition once", () => {
    expect(meal.ingredients[1]).toEqual({ name: "olive oil", quantity: "1 1/2", unit: "tbsp" });
    expect(meal.instructions).toEqual(["Season.", "Bake."]);
    expect(meal.servings).toBe(servings);
    const source = buildChefRecipeSource("Lemon chicken", meal).recipes[0];
    expect(source.servings).toBe(servings);
    expect(source.nutritionPerServing!.protein * servings).toBeCloseTo((meal as any).protein, 0);
    expect(source.nutritionPerServing!.protein).toBeCloseTo(perServing!.protein, 0);
  });

  it("scales shopping amounts once from the whole-recipe quantities", () => {
    const pick = (shoppingServings?: number) => prepareShoppingSelection(
      selectionForRecipe({ ...meal, id: "r1" }, "favorites", { shoppingServings }).selection!);
    const grams = 12 * 28.349523125;
    const ounces = (list: ReturnType<typeof pick>) => list[0].unit === "oz" ? list[0].quantity * 28.349523125 : list[0].quantity;
    expect(ounces(pick())).toBeCloseTo(grams, 3);
    expect(ounces(pick(1))).toBeCloseTo(grams / servings, 3);
  });

  it("sends one serving to generation", () => {
    expect(perServingIngredientLine({ item: "chicken breast", amount: 12, unit: "oz" }, servings))
      .toBe(`${Math.round(12000 / servings) / 1000} oz chicken breast`);
  });
});

it("omits nutrition rather than guessing, and never invents amounts", () => {
  const result = buildChefAuthoredMeal(chefAuthoredRecipeSchema.parse({
    title: "Secret", servings: 2, instructions: ["Mix."],
    ingredients: [{ quantity: "1", unit: "cup", name: "house spice blend" }],
  }));
  expect(result.perServing).toBeNull();
  expect(result.unmatched).toEqual(["house spice blend"]);
  expect((result.meal as any).calories).toBeUndefined();
  expect(perServingIngredientLine("1 1/2 cups flour", 2)).toBe("0.75 cups flour");
  expect(perServingIngredientLine("salt to taste", 4)).toBe("salt to taste (amount for the whole recipe)");
  expect(perServingIngredientLine("2-3 cloves garlic", 4)).toBe("2-3 cloves garlic (amount for the whole recipe)");
});


test("uses additional ingredient evidence without rewriting a recipe", async () => {
  const recipe = chefAuthoredRecipeSchema.parse({
    title: "Signature recipe",
    servings: 4,
    ingredients: [
      { name: "custom test ingredient", quantity: "100", unit: "g" },
    ],
    instructions: ["Prepare as directed."],
  });

  const lookup = jest.fn().mockResolvedValue({
    fdcId: 123,
    description: "custom test ingredient",
    dataType: "Foundation",
    retrievedAt: "2027-01-01",
    macrosPer100g: {
      calories: 100, protein: 10, carbs: 6, fat: 4,
    },
    portions: [],
    carbSource: "non_starchy",
  });

  const result = await buildChefAuthoredMealWithEvidence(
    recipe, lookup, true
  );

  expect(lookup).toHaveBeenCalledTimes(1);
  expect(result.meal.ingredients[0].quantity).toBe("100");
  expect(result.meal.servings).toBe(4);
  expect(result.perServing?.calories).toBeCloseTo(25);
  expect(result.perServing?.protein).toBeCloseTo(2.5);
});

test("unavailable ingredient evidence remains unknown", async () => {
  const recipe = chefAuthoredRecipeSchema.parse({
    title: "Signature recipe",
    servings: 4,
    ingredients: [
      { name: "unmatched test ingredient", quantity: "100", unit: "g" },
    ],
    instructions: ["Prepare."],
  });

  const lookup = jest.fn().mockResolvedValue(null);

  const result = await buildChefAuthoredMealWithEvidence(
    recipe, lookup, false
  );

  expect(lookup).not.toHaveBeenCalled();
  expect(result.perServing).toBeNull();
});
