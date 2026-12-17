import {
  validateGeneratedIngredientMeasurements,
  checkIngredientSanity,
  estimateCaloriesFromIngredients,
} from "../services/calorieEstimator";
import { normalizeIngredients } from "../services/ingredientNormalizer";

describe("Whole ingredient measurement integrity", () => {
  test.each([
    ["eggplant", "1", "whole"],
    ["eggplant", "1", "medium"],
    ["onion", "1", "medium"],
    ["tomato", "1", "medium"],
    ["large onion", "1", "whole"],
    ["cardamom pods", "2", "pods"],
    ["whole cloves", "2", "cloves"],
    ["cinnamon stick", "1", "stick"],
    ["bay leaves", "2", "leaves"],
    ["berenjena", "1", "mediana"],
    ["cebolla", "1", "entera"],
    ["tomate", "1", "mediano"],
    ["cardamomo", "2", "vainas"],
    ["clavos de olor", "2", "clavos"],
    ["canela", "1", "rama"],
    ["laurel", "2", "hojas"],
  ])("accepts and preserves %s (%s %s)", (name, quantity, unit) => {
    const ingredients = [{ name, quantity, unit }];

    expect(validateGeneratedIngredientMeasurements(ingredients)).toBe(true);
    expect(checkIngredientSanity([{ ingredients }], 1)).toBe(true);

    const calories = estimateCaloriesFromIngredients(ingredients);
    expect(Number.isFinite(calories)).toBe(true);
    expect(calories).toBeGreaterThan(0);

    const normalized = normalizeIngredients(ingredients);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].amount).toBe(quantity);
    expect(validateGeneratedIngredientMeasurements(normalized)).toBe(true);

    expect(estimateCaloriesFromIngredients(normalized))
      .toBeCloseTo(calories, 5);
  });

  test.each([
    ["chicken breast", "piece"],
    ["cheddar cheese", "piece"],
    ["olive oil", "dash"],
    ["rice", "whole"],
    ["peanuts", "each"],
    ["sugar", "handful"],
    ["cardamom powder", "pods"],
    ["cinnamon powder", "stick"],
    ["eggplant parmesan", "whole"],
    ["onion powder", "medium"],
    ["tomato sauce", "whole"],
    ["chicken with tomato", "whole"],
  ])("rejects unsupported count measurements: %s (%s)", (name, unit) => {
    expect(validateGeneratedIngredientMeasurements([
      { name, quantity: "1", unit },
    ])).toBe(false);
  });

  test("preserves the difference between small and large produce", () => {
    const small = [{ name: "onion", quantity: "1", unit: "small" }];
    const large = [{ name: "onion", quantity: "1", unit: "large" }];

    expect(estimateCaloriesFromIngredients(small)).toBeGreaterThan(0);
    expect(estimateCaloriesFromIngredients(large))
      .toBeGreaterThan(estimateCaloriesFromIngredients(small));
  });

  test("rejects implausible whole produce quantities", () => {
    expect(checkIngredientSanity([{
      ingredients: [
        { name: "eggplant", quantity: "20", unit: "whole" },
      ],
    }], 1)).toBe(false);
  });
});
