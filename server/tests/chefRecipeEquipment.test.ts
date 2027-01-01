/** @jest-environment node */

import { chefAuthoredRecipeSchema } from "../../shared/chefAuthoredRecipe";
import { buildChefAuthoredMeal } from "../services/chefAuthoredRecipe";
import { buildChefRecipeSource } from "../../shared/chefRecipeSource";
import { resolveCookingEquipment } from "../../client/src/components/copilot/scripts/kitchenStudioScripts";

const equipment = [
  "Cast iron skillet",
  "Kitchen tongs",
  "Meat thermometer",
];

test("preserves chef equipment in saved and published recipes", () => {
  const recipe = chefAuthoredRecipeSchema.parse({
    title: "Signature Chicken",
    servings: 4,
    ingredients: [
      { name: "chicken breast", quantity: "24", unit: "oz" },
    ],
    instructions: ["Cook in the skillet."],
    equipment,
  });

  const { meal } = buildChefAuthoredMeal(recipe);
  expect(meal.equipment).toEqual(equipment);

  const source = buildChefRecipeSource(recipe.title, meal);

  expect(source.recipes[0].equipment).toEqual(equipment);

  expect(resolveCookingEquipment(
    source.recipes[0].instructions,
    source.recipes[0].equipment,
  )).toEqual(equipment);
});

test("chef equipment takes precedence over inferred equipment", () => {
  expect(resolveCookingEquipment(
    ["Bake the chicken."],
    ["Dutch oven"],
  )).toEqual(["Dutch oven"]);
});

test("older recipes still receive equipment suggestions", () => {
  expect(resolveCookingEquipment(
    ["Bake the chicken."],
  )).toContain("Oven");
});

test("empty equipment uses automatic suggestions", () => {
  expect(resolveCookingEquipment(
    ["Bake the chicken."],
    [],
  )).toContain("Oven");
});

test("lemon juice alone does not require a juicer", () => {
  expect(resolveCookingEquipment(
    ["Combine olive oil and lemon juice."],
  )).not.toContain("Citrus juicer");
});

test("squeezing lemons suggests a citrus juicer", () => {
  expect(resolveCookingEquipment(
    ["Squeeze the lemon into a bowl."],
  )).toContain("Citrus juicer");
});

test("invalid equipment falls back safely", () => {
  expect(resolveCookingEquipment(
    ["Bake the chicken."],
    [null],
  )).toContain("Oven");
});
