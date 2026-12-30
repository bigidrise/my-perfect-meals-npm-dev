/** @jest-environment jsdom */
import { sendMealsToShopping, sendToShoppingList } from "@/lib/shoppingListApi";
import { apiRequest } from "@/lib/apiRequest";
import { normalizeIngredients, parseIngredientString } from "@/utils/ingredientParser";
import { recipeShoppingQuantity } from "@/lib/groceryCoachPackagedIngredients";
import { consumerSpanish } from "@/i18n/consumerJourney";
import { readShoppingQuantity, prepareShoppingRecipeIngredient } from "@shared/shoppingRecipeIngredient";
import { normalizeIngredient } from "@shared/ingredientNormalizer";
import { classifyShoppingAmount, shoppingRequestRow, storedShoppingAmount } from "@shared/shoppingAmount";
import { prepareShoppingSelection } from "@shared/mealShoppingSelection";

jest.mock("@/lib/apiRequest", () => ({ apiRequest: jest.fn(async () => ({ ok: true })) }));
jest.mock("@/lib/shoppingMetadataGate", () => ({ shoppingMetadataEnabled: false }));
const request = apiRequest as jest.Mock;
const sent = () => JSON.parse(request.mock.calls.at(-1)![1].body).items;
const scope = { type: "adhoc" as const, key: "inbox" };
beforeEach(() => { request.mockClear(); jest.spyOn(console, "log").mockImplementation(() => {}); });

test.each([
  [.5, .5], ["1/2", .5], ["½", .5], ["3/4", .75], ["0,5", .5], ["1,25", 1.25], ["1 1/2", 1.5], ["1½", 1.5],
  ["⅔", 2 / 3], ["⅕", .2], ["2e2", 200], ["200g", 200], ["200 g", 200], ["1 cup chopped", 1], ["1 (14 oz) can", 1],
  ["2 large", 2], ["½ taza", .5], ["2 cucharadas", 2], ["3 dientes", 3],
])("reads %p as %p", (input, expected) => expect(readShoppingQuantity(input)).toBeCloseTo(expected as number, 9));

test.each([
  undefined, null, "", "to taste", "al gusto", "abc", "2 abc", "1,000", "2-3", "2 to 3 cups", "2 a 3 tazas",
  "1 cup + 2 tbsp", "1 1/0", "1/0", "1/2/3", -1, "-2 cups", Number.NaN, Number.POSITIVE_INFINITY,
])("leaves %p unresolved", input => expect(readShoppingQuantity(input)).toBeUndefined());

test("recipe lines keep their amounts and never gain one", () => {
  expect(parseIngredientString("2 chicken breasts")).toEqual({ name: "chicken breasts", qty: 2, unit: undefined });
  expect(parseIngredientString("0,5 kg potatoes")).toEqual({ name: "potatoes", qty: .5, unit: "kg" });
  for (const line of ["salt to taste", "2 to 3 cups milk", "2-3 cups flour", "1 1/0 cup rice"]) {
    expect(prepareShoppingRecipeIngredient(line).qty).toBeUndefined();
  }
  expect(normalizeIngredients([{ name: "salt" }])[0].qty).toBeUndefined();
});

test("recipe extraction keeps physical amounts, applies servings once and leaves the recipe alone", async () => {
  const meal = { id: "m1", name: "Bowl", servings: 4, nutrition: { calories: 500 }, ingredients: [
    { name: "ground beef", quantity: "1/2", unit: "lb" }, { name: "milk", quantity: "3/4", unit: "cup" },
    { name: "rice", amount: "0,5", unit: "cup" }, { name: "oats", amount: "1 ⅓", unit: "cup" },
    { name: "chicken", amountOz: 6 }, "200g spinach",
  ] };
  const before = JSON.stringify(meal);
  await sendMealsToShopping([meal], { scope, multiplier: 2, sourceBuilder: "weekly" });
  expect(sent().map((i: any) => [i.name, i.quantity, i.unit])).toEqual([
    ["ground beef", 1, "lb"], ["milk", 1.5, "cup"], ["rice", 1, "cup"],
    ["oats", expect.closeTo(8 / 3, 9), "cup"], ["chicken", 12, "oz"], ["spinach", 400, "g"],
  ]);
  expect(sent()[0].source).toBe("weekly");
  expect(JSON.stringify(meal)).toBe(before);
});

test("a missing or invalid amount sends nothing at all", async () => {
  await expect(sendMealsToShopping([{ ingredients: [
    { name: "rice", quantity: 1, unit: "cup" }, { name: "salt" },
  ] }], { scope })).rejects.toThrow("Review ingredient names and quantities");
  for (const quantity of [0, -1, Number.POSITIVE_INFINITY, "abc", "2 to 3"]) {
    await expect(sendToShoppingList([{ name: "rice", quantity: 1 }, { name: "beans", quantity }]))
      .rejects.toThrow("Review ingredient names and quantities");
  }
  await expect(sendToShoppingList([{ name: "rice" }], { sourceBuilder: "weekly" })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  expect(consumerSpanish["Review ingredient names and quantities before adding to Shopping."]).toMatch(/^Revisa/);
});

test("an intentional manual entry without an amount is a count of one", async () => {
  await sendToShoppingList([{ name: "Paper towels" }]);
  expect(sent()[0].quantity).toBe(1);
});

test("Grocery Coach amounts accept fractions and decimal commas but not ranges", () => {
  expect(recipeShoppingQuantity("1/2")).toBe(.5);
  expect(recipeShoppingQuantity("0,5")).toBe(.5);
  expect(recipeShoppingQuantity("2-3")).toBeNull();
  expect(recipeShoppingQuantity("0")).toBeNull();
});

test("cooked food is never merged into its raw ingredient", () => {
  for (const [cooked, raw] of [["cooked quinoa", "quinoa"], ["rice, cooked", "rice"],
    ["cooked chicken breast", "chicken breast"], ["grilled chicken breast", "chicken breast"],
    ["arroz cocido", "arroz"]]) {
    expect(normalizeIngredient(cooked)).not.toBe(normalizeIngredient(raw));
  }
});

test("an unreadable saved amount is never shown or counted as one", () => {
  for (const saved of ["", "to taste", "0", "abc", null]) expect(storedShoppingAmount(saved)).toBeNull();
  expect(storedShoppingAmount("1/2")).toBe(.5);
  expect(classifyShoppingAmount("to taste")).toEqual({ quantity: 0, reviewText: "to taste" });
  for (const invalid of [0, -1, "0", "-2", "1/0", "Infinity", NaN, {}]) expect(classifyShoppingAmount(invalid)).toBeNull();
  expect(shoppingRequestRow({ quantity: 0, quantityReview: "2 to 3" })).toEqual({ quantity: "2 to 3", quantityReview: true });
});

test("a saved recipe keeps to-taste pepper for review only when review is allowed", () => {
  const selection = { selectionId: "s", recipeName: "Synthetic", source: "saved", subjectKind: "human" as const,
    quantityBasis: "as_listed" as const, ingredients: [
      { name: "chicken", quantity: 1, unit: "lb" }, { name: "black pepper", quantity: "to taste" }] };
  expect(() => prepareShoppingSelection(selection)).toThrow();
  expect(prepareShoppingSelection(selection, { allowReview: true }).map(i => [i.name, i.quantity, i.quantityReview]))
    .toEqual([["chicken", 1, undefined], ["black pepper", 0, "to taste"]]);
});
