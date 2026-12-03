import { scaleIngredientQuantity } from "../services/servingScaling";

describe("Craving Creator ingredient serving scaling", () => {
  it.each([
    ["2", 3, "6"],
    ["1/2", 2, "1"],
    ["1 1/2", 2, "3"],
    ["½", 3, "1.5"],
    ["1½", 2, "3"],
    ["0,5", 3, "1.5"],
  ])("scales %s by %s exactly once", (quantity, servings, expected) => {
    expect(scaleIngredientQuantity(quantity, servings)).toBe(expected);
  });

  it("preserves customary nonnumeric quantities instead of corrupting them", () => {
    expect(scaleIngredientQuantity("to taste", 3)).toBe("to taste");
  });
});