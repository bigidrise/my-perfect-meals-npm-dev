import {
  INGREDIENT_MEASUREMENT_GUIDANCE,
  buildIngredientMeasurementRepairHint,
} from "../../shared/ingredientMeasurementGuidance";

import {
  validateGeneratedIngredientMeasurements,
} from "../services/calorieEstimator";

describe("Universal culinary measurement correction", () => {
  test.each([
    ["corn tortillas"],
    ["roti"],
    ["naan"],
    ["injera"],
    ["dumplings"],
    ["rice paper wrappers"],
    ["pupusas"],
    ["arepas"],
    ["tortillas de maiz"],
    ["pan bao"],
  ])("supports measured quantities for %s", (name) => {
    const unsupported = [{ name, quantity: "2", unit: "each" }];
    const measured = [{ name, quantity: "60", unit: "g" }];

    expect(validateGeneratedIngredientMeasurements(unsupported)).toBe(false);
    expect(validateGeneratedIngredientMeasurements(measured)).toBe(true);

    const hint = buildIngredientMeasurementRepairHint([`2 each ${name}`]);

    expect(hint).toContain(`2 each ${name}`);
    expect(hint).toContain("realistic equivalent measured quantities");
    expect(hint).toContain("Do not repeat a rejected count or unit");
  });

  test("preserves established culinary counts", () => {
    expect(validateGeneratedIngredientMeasurements([
      { name: "large eggs", quantity: "2", unit: "each" },
      { name: "turkey bacon", quantity: "2", unit: "slices" },
      { name: "garlic", quantity: "2", unit: "cloves" },
    ])).toBe(true);
  });

  test("preserves mandatory safety restrictions", () => {
    for (const protection of [
      "allergy", "dietary", "cultural", "physician", "clinical"
    ]) {
      expect(INGREDIENT_MEASUREMENT_GUIDANCE).toContain(protection);
    }
  });

  test("rejects invalid measured quantities", () => {
    for (const quantity of ["0", "-2", "as needed"]) {
      expect(validateGeneratedIngredientMeasurements([
        { name: "corn tortillas", quantity, unit: "g" },
      ])).toBe(false);
    }
  });
});
