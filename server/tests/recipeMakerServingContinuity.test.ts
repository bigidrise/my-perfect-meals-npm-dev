import { formatCreatorRecipe } from "../services/formatCreatorRecipe";
import { mealMacroSnapshot } from "../../client/src/lib/mealMacroSnapshot";
import { recipeMakerCustomization } from "../../shared/recipeMakerCustomization";
import { selectionForRecipe, prepareShoppingSelection, shoppingTransferSchema } from "../../shared/mealShoppingSelection";
import { parseMeasurementNumber } from "../../shared/units";

const recipe = {
  id: "servings-fixture", name: "Chicken and rice",
  ingredients: [{ name: "chicken", quantity: "2", unit: "oz" },
    { name: "rice", quantity: "½", unit: "cup" }],
  instructions: ["Cook thoroughly."],
  calories: 400, protein: 30, carbs: 40, fat: 13, starchyCarbs: 30, fibrousCarbs: 10,
};

test.each([1, 2, 3, 4, 6])("%s requested servings remain recipe totals through serialization, macros and Shopping", count => {
  const formatted = { ...recipe, ...formatCreatorRecipe(recipe, count) };
  const restored = JSON.parse(JSON.stringify(formatted));
  expect(restored).toMatchObject({
    servings: count, recipeYield: count, shoppingRecipeYield: count,
    nutritionBasis: "recipe-total", shoppingQuantityBasis: "recipe_total",
    nutrition: { calories: 400 * count, protein: 30 * count },
  });
  expect(Number(restored.ingredients[0].quantity)).toBe(2 * count);
  expect(parseMeasurementNumber(restored.ingredients[1].quantity)).toBe(0.5 * count);
  expect(mealMacroSnapshot(restored)).toMatchObject({ calories: 400, protein: 30, servings: count });
  const selection = selectionForRecipe(restored, "my-inspiration").selection!;
  const transfer = shoppingTransferSchema.parse({ selections: [selection] });
  expect(prepareShoppingSelection(transfer.selections[0])[0].quantity).toBe(2 * count);
  expect(recipe.ingredients[0].quantity).toBe("2");
});

test("old Recipe Maker shopping yield is sufficient for per-serving macro display", () => {
  expect(mealMacroSnapshot({ shoppingRecipeYield: 3, nutrition: { calories: 1200 } }))
    .toMatchObject({ calories: 400, servings: 3 });
});
test("Grocery Coach per-serving handoffs are never divided a second time", () => {
  expect(mealMacroSnapshot({ servings: 1, recipeServings: 3, nutritionBasis: "per-serving",
    nutrition: { calories: 400, protein: 30 } })).toMatchObject({ calories: 400, protein: 30, servings: 3 });
});
test("restored results preserve every choice for Try 3 More", () => {
  const settings = { servings: 6, healthMode: "authentic", proteinPriority: "athlete",
    prepStyle: "easy", cuisineOverride: "Mexican" };
  const persisted = JSON.parse(JSON.stringify({ recipeCustomization: settings }));
  expect(recipeMakerCustomization(persisted)).toEqual(settings);
  expect(recipeMakerCustomization({ options: [{ _inspiration: { customization: settings } }] })).toEqual(settings);
});
test("older results restore known yield but never manufacture unknown servings", () => {
  expect(recipeMakerCustomization({ mealData: { shoppingRecipeYield: 4 } }).servings).toBe(4);
  expect(recipeMakerCustomization({ mealData: {} }).servings).toBeUndefined();
});
test("whole listed legacy recipe is valid without claiming a serving count", () => {
  const old = { ...recipe, nutrition: { calories: 400 } };
  const selection = selectionForRecipe(old, "grocery-coach", { asListed: true }).selection!;
  expect(selection.quantityBasis).toBe("as_listed");
  expect(selection.recipeYield).toBeUndefined();
  expect(prepareShoppingSelection(selection)[1].quantity).toBe(0.5);
  expect(shoppingTransferSchema.safeParse({ selections: [selection] }).success).toBe(true);
});
test.each([
  { shoppingServings: 3 },
  { shoppingQuantityBasis: "per_serving" },
  { servings: 0 },
])("missing yield never permits ambiguous scaling: %j", extras => {
  expect(selectionForRecipe({ ...recipe, ...extras }, "grocery-coach", { asListed: true }).selection).toBeUndefined();
});
test("as-listed transfers reject made-up scaling fields and unquantified ingredients", () => {
  const selection = selectionForRecipe(recipe, "grocery-coach", { asListed: true }).selection!;
  expect(shoppingTransferSchema.safeParse({ selections: [{ ...selection, shoppingServings: 3 }] }).success).toBe(false);
  expect(selectionForRecipe({ ...recipe, ingredients: [{ name: "salt", quantity: "to taste" }] },
    "grocery-coach", { asListed: true }).selection).toBeUndefined();
  expect(selectionForRecipe({ ...recipe, ingredients: [] }, "grocery-coach", { asListed: true }).selection).toBeUndefined();
});
