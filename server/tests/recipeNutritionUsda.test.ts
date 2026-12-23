import { parseUsdaIngredient } from "../services/productDiscovery/usdaIngredientAdapter";

function nutrient(id: number, unitName: string, amount: number) {
  return { nutrient: { id, unitName }, amount };
}

function food(foodNutrients: ReturnType<typeof nutrient>[]) {
  return {
    fdcId: 123456,
    description: "Synthetic ingredient test fixture",
    dataType: "SR Legacy",
    foodNutrients,
    foodPortions: [],
  };
}

describe("Universal USDA ingredient composition", () => {
  test("extracts all twelve supported composition nutrients", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1008, "kcal", 160),
      nutrient(1003, "g", 2),
      nutrient(1005, "g", 9),
      nutrient(1004, "g", 15),
      nutrient(1079, "g", 6.7),
      nutrient(2000, "g", 0.66),
      nutrient(1235, "g", 0),
      nutrient(1258, "g", 2.13),
      nutrient(1093, "mg", 7),
      nutrient(1092, "mg", 485),
      nutrient(1091, "mg", 52),
      nutrient(1253, "mg", 0),
    ]));

    expect(result.nutrientsPer100g).toEqual({
      calories: 160,
      protein: 2,
      carbs: 9,
      fat: 15,
      fiber: 6.7,
      sugar: 0.66,
      addedSugar: 0,
      saturatedFat: 2.13,
      sodium: 7,
      potassium: 485,
      phosphorus: 52,
      cholesterol: 0,
    });

    expect(result.macrosPer100g).toEqual({
      calories: 160,
      protein: 2,
      carbs: 9,
      fat: 15,
    });
  });

  test("missing composition remains unknown", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1008, "kcal", 100),
    ]));

    expect(result.nutrientsPer100g?.fiber).toBeNull();
    expect(result.nutrientsPer100g?.sodium).toBeNull();
    expect(result.nutrientsPer100g?.potassium).toBeNull();
    expect(result.nutrientsPer100g?.addedSugar).toBeNull();
    expect(result.nutrientsPer100g?.cholesterol).toBeNull();
  });

  test("rejects incorrect nutrient units", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1093, "g", 500),
      nutrient(1079, "mg", 6),
      nutrient(1253, "g", 20),
    ]));

    expect(result.nutrientsPer100g?.sodium).toBeNull();
    expect(result.nutrientsPer100g?.fiber).toBeNull();
    expect(result.nutrientsPer100g?.cholesterol).toBeNull();
  });

  test("rejects invalid nutrient quantities", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1093, "mg", -10),
      nutrient(1092, "mg", Infinity),
      nutrient(1079, "g", NaN),
    ]));

    expect(result.nutrientsPer100g?.sodium).toBeNull();
    expect(result.nutrientsPer100g?.potassium).toBeNull();
    expect(result.nutrientsPer100g?.fiber).toBeNull();
  });

  test("conflicting nutrient records remain unknown", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1093, "mg", 100),
      nutrient(1093, "mg", 200),
      nutrient(1093, "mg", 100),
    ]));

    expect(result.nutrientsPer100g?.sodium).toBeNull();
  });

  test("identical duplicate nutrient records remain valid", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1092, "mg", 250),
      nutrient(1092, "mg", 250),
    ]));

    expect(result.nutrientsPer100g?.potassium).toBe(250);
  });

  test("dietary fiber never creates an MPM carbohydrate split", () => {
    const result = parseUsdaIngredient(food([
      nutrient(1005, "g", 20),
      nutrient(1079, "g", 5),
    ]));

    expect(result.nutrientsPer100g?.fiber).toBe(5);
    expect(result.nutrientsPer100g?.fibrousCarbs).toBeUndefined();
    expect(result.nutrientsPer100g?.starchyCarbs).toBeUndefined();
  });

  test("preserves existing Atwater energy fallback", () => {
    const result = parseUsdaIngredient(food([
      nutrient(2048, "kcal", 175),
    ]));

    expect(result.macrosPer100g.calories).toBe(175);
    expect(result.nutrientsPer100g?.calories).toBe(175);
  });

  test("rejects unsupported composition record types", () => {
    expect(() => parseUsdaIngredient({
      ...food([]),
      dataType: "Branded",
    })).toThrow("Unsupported USDA ingredient record");
  });
});
