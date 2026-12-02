import { applyGroceryCoachShoppingQuantities, groceryCoachQuantityIssues } from "../groceryCoachShoppingQuantities";
import { selectionForRecipe, prepareShoppingSelection } from "@shared/mealShoppingSelection";
import { makeIngredientMetadata } from "@shared/shoppingIngredientMetadata";
import { consumerEnglish, consumerSpanish } from "../../i18n/consumerJourney";

const recipe = () => ({
  id: "synthetic-lasagna", name: "Lasagna", servings: 3,
  ingredients: [
    { name: "tomatoes", amount: "2", unit: "cup" },
    { name: "fresh basil", amount: "to taste", unit: "" },
  ],
  nutrition: { calories: 900, protein: 60 },
});

test("identifies the actual incomplete ingredient without confusing it with servings", () => {
  expect(groceryCoachQuantityIssues(recipe())).toEqual([
    { index: 1, name: "fresh basil", original: "to taste", unit: "" },
  ]);
});

test("requires explicit quantities and never repairs or mutates the saved recipe automatically", () => {
  const original = recipe(), snapshot = JSON.stringify(original);
  expect(selectionForRecipe(original, "grocery-coach").selection).toBeUndefined();
  const reviewed = applyGroceryCoachShoppingQuantities(original, [{ quantity: "0.25", unit: "cup" }]);
  expect(JSON.stringify(original)).toBe(snapshot);
  expect(reviewed.ingredients[0]).toBe(original.ingredients[0]);
  expect(reviewed.nutrition).toBe(original.nutrition);
  expect(reviewed.servings).toBe(3);
  const { selection } = selectionForRecipe(reviewed, "grocery-coach");
  expect(selection).toBeDefined();
  expect(prepareShoppingSelection(selection!)).toMatchObject([
    { name: "tomatoes", quantity: 2, unit: "cup" },
    { name: "fresh basil", quantity: .25, unit: "cup" },
  ]);
});

test.each(["", "0", "-1", "to taste", "1/2", "1-2", "Infinity", "100000001"])(
  "rejects an unresolved or unsafe confirmation: %s", quantity => {
    expect(() => applyGroceryCoachShoppingQuantities(recipe(), [{ quantity, unit: "cup" }])).toThrow();
  },
);

test("does not assume a missing ingredient name or silently omit an unresolved row", () => {
  const bad = recipe();
  bad.ingredients.push({ name: "", amount: "to taste", unit: "" });
  expect(groceryCoachQuantityIssues(bad)).toEqual([]);
  expect(() => applyGroceryCoachShoppingQuantities(bad, [])).toThrow();
});

test("keeps canonical evidence rather than translated presentation", () => {
  const original = recipe();
  const translated = { ...original, ingredients: [{ name: "albahaca", amount: "al gusto", unit: "" }],
    shoppingCanonicalIngredients: original.ingredients };
  expect(groceryCoachQuantityIssues(translated)[0].name).toBe("fresh basil");
  const reviewed = applyGroceryCoachShoppingQuantities(translated, [{ quantity: ".5", unit: "tsp" }]);
  expect(reviewed.ingredients.map((i: any) => i.name)).toEqual(["tomatoes", "fresh basil"]);
});

test("historical unknown yield is not manufactured during quantity recovery", () => {
  const original: any = recipe();
  delete original.servings;
  const reviewed = applyGroceryCoachShoppingQuantities(original, [{ quantity: "1", unit: "tbsp" }]);
  const { selection } = selectionForRecipe(reviewed, "grocery-coach", { asListed: true });
  expect(selection?.quantityBasis).toBe("as_listed");
  expect(reviewed.servings).toBeUndefined();
});

test("valid fractional quantities do not need review", () => {
  expect(groceryCoachQuantityIssues({ ingredients: ["½ cup rice", { name: "oil", amount: "1 1/2", unit: "tsp" }] })).toEqual([]);
});

test("quantity confirmation preserves evidence requirements and replaces only the shopping contribution", () => {
  const original = recipe();
  const metadata = makeIngredientMetadata({ name: "fresh basil", quantity: "to taste", unit: "" });
  metadata.ingredient.requirements.push({ value: "organic", origin: "explicit_request" });
  (original.ingredients[1] as any).ingredientMetadata = metadata;
  const reviewed = applyGroceryCoachShoppingQuantities(original, [{ quantity: "1", unit: "tbsp" }]);
  const corrected = reviewed.ingredients[1].ingredientMetadata;
  expect(corrected.ingredient).toEqual(metadata.ingredient);
  expect(corrected.contributions[0]).toMatchObject({ quantity: 1, unit: "tbsp" });
  expect(corrected.contributions[0].originalText).toContain("to taste");
  expect(metadata.contributions[0].quantity).toBe("to taste");
});

test("new review copy has English and Spanish entries with matching interpolation", () => {
  for (const key of [
    "Review ingredient amounts for Shopping", "Review ingredient amounts for Shopping.",
    "This saved recipe has an unclear ingredient amount. Confirm only the amounts below for the full recipe. Nothing is added until you confirm.",
    "Saved amount: {{amount}}", "Amount for {{ingredient}}", "Unit for {{ingredient}}",
    "These amounts apply only to Shopping. Your saved recipe, servings and nutrition stay unchanged.",
    "Confirm and add to Shopping", "Enter a positive amount and unit for each ingredient.", "Amount", "Unit", "Not specified",
  ]) {
    expect(consumerEnglish[key]).toBe(key);
    expect(consumerSpanish[key]).toBeTruthy();
    expect(consumerSpanish[key]).not.toBe(key);
    expect(consumerSpanish[key].match(/\{\{\w+\}\}/g) || []).toEqual(key.match(/\{\{\w+\}\}/g) || []);
  }
});
