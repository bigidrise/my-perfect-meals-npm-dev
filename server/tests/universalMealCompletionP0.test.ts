import { oneTouchHistorySchema, oneTouchDirectionSchema } from "@shared/oneTouch";
import {
  normalizeGeneratedIngredientRows,
  validateGeneratedIngredientMeasurements,
  checkIngredientSanity,
  estimateCaloriesFromIngredients,
} from "../services/calorieEstimator";

describe("P0 Hotfix 1 — My Perfect Menu / One-Touch validationDescription contract", () => {
  const sampleConceptWithValidationDescription = {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Herb-Roasted Turkey & Sweet Potato Skillet",
    description: "Savory herb-roasted turkey breast with caramelized sweet potatoes and sautéed greens.",
    validationDescription:
      "Savory herb-roasted turkey breast with caramelized sweet potatoes, sautéed collard greens, garlic, and smoked paprika served warm in a single cast-iron skillet for balanced everyday nutrition.",
    primaryIngredients: ["turkey breast", "sweet potato", "collard greens"],
    primaryProtein: "turkey breast",
    produceItems: ["sweet potato", "collard greens"],
    cuisine: "soul food",
    dietaryEvidence: ["shellfish-free"],
    preparationMethod: "skillet roasted",
    signature: "turkey-sweet-potato-skillet-soul-food",
    culinaryIdentity: {
      dishForm: "skillet",
      preparationStyle: "skillet roasted",
      primaryProteinBase: "turkey breast",
      majorStarchBase: "sweet potato",
      flavorFamily: "savory",
      cuisineEvidence: "soul food",
      definingComponents: ["turkey breast", "sweet potato", "collard greens"],
    },
    occasion: "lunch" as const,
  };

  test("oneTouchDirectionSchema preserves optional validationDescription while rejecting unknown keys", () => {
    const { id: _id, ...direction } = sampleConceptWithValidationDescription;
    const valid = oneTouchDirectionSchema.safeParse(direction);
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.validationDescription).toBe(direction.validationDescription);
    }

    const unknown = oneTouchDirectionSchema.safeParse({ ...direction, unexpectedExtraKey: "nope" });
    expect(unknown.success).toBe(false);
  });

  test("oneTouchHistorySchema round-trips saved workingSets containing validationDescription without discarding the menu", () => {
    const stored = {
      version: 1 as const,
      create_a_dish: [],
      craving_creator: [],
      workingSets: {
        create_a_dish: {
          request: {
            creator: "create_a_dish" as const,
            servings: 1,
            cuisine: { mode: "explicit" as const, value: "soul food" },
            eatingStyle: { mode: "profile" as const },
          },
          contextFingerprint: "A".repeat(43),
          concepts: [
            sampleConceptWithValidationDescription,
            { ...sampleConceptWithValidationDescription, id: "22222222-2222-4222-8222-222222222222" },
            { ...sampleConceptWithValidationDescription, id: "33333333-3333-4333-8333-333333333333" },
          ],
        },
      },
    };

    const parsed = oneTouchHistorySchema.safeParse(stored);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.workingSets?.create_a_dish?.concepts).toHaveLength(3);
      expect(parsed.data.workingSets?.create_a_dish?.concepts[1].validationDescription)
        .toBe(sampleConceptWithValidationDescription.validationDescription);
    }
  });
});

describe("P0 Hotfix 2 — Deterministic ingredient measurement normalization & reference portions", () => {
  test("normalizes unsized fresh eggs (EN & ES) without altering explicitly sized eggs", () => {
    const raw = [
      { name: "eggs", quantity: "2", unit: "each" },
      { name: "huevos", quantity: "2", unit: "unidad" },
      { name: "medium eggs", quantity: "2", unit: "each" },
      { name: "turkey bacon", quantity: "2", unit: "slices" },
    ];
    const normalized = normalizeGeneratedIngredientRows(raw);
    expect(normalized[0].name).toBe("large eggs");
    expect(normalized[1].name).toBe("huevos grandes");
    expect(normalized[2].name).toBe("medium eggs");
    expect(normalized[3].name).toBe("turkey bacon");

    expect(validateGeneratedIngredientMeasurements(normalized)).toBe(true);
    expect(checkIngredientSanity([{ ingredients: normalized }], 1, "breakfast")).toBe(true);
    expect(estimateCaloriesFromIngredients(normalized, 1)).toBeGreaterThan(200);
  });

  test.each([
    ["turkey bacon", "2", "slices"],
    ["tocino de pavo", "2", "rebanadas"],
    ["whole wheat bread", "2", "slices"],
    ["pan integral", "2", "rebanadas"],
    ["cheddar cheese", "1", "slice"],
    ["deli turkey breast", "3", "slices"],
    ["turkey sausage", "2", "links"],
    ["english muffin", "1", "each"],
    ["olive oil", "1", "tbsp."],
  ])("accepts ordinary culinary portion %s (%s %s) with positive reference calories", (name, quantity, unit) => {
    const ingredients = normalizeGeneratedIngredientRows([{ name, quantity, unit }]);
    expect(validateGeneratedIngredientMeasurements(ingredients)).toBe(true);
    expect(checkIngredientSanity([{ ingredients }], 1)).toBe(true);
    expect(estimateCaloriesFromIngredients(ingredients, 1)).toBeGreaterThan(0);
  });

  test("continues to reject vague units and catastrophic physical quantities", () => {
    expect(validateGeneratedIngredientMeasurements(
      normalizeGeneratedIngredientRows([{ name: "cheddar cheese", quantity: "1", unit: "piece" }]),
    )).toBe(false);
    expect(validateGeneratedIngredientMeasurements(
      normalizeGeneratedIngredientRows([{ name: "olive oil", quantity: "1", unit: "dash" }]),
    )).toBe(false);
    expect(checkIngredientSanity([{
      ingredients: normalizeGeneratedIngredientRows([{ name: "eggs", quantity: "20", unit: "each" }]),
    }], 1, "breakfast")).toBe(false);
    expect(checkIngredientSanity([{
      ingredients: normalizeGeneratedIngredientRows([{ name: "olive oil", quantity: "2", unit: "cup" }]),
    }], 1, "cake")).toBe(false);
  });
});
