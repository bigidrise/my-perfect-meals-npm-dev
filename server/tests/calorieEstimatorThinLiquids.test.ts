import { evaluateNutritionPlausibility, estimateCaloriesFromIngredients } from "../services/calorieEstimator";

const soup = [
  { name: "boneless skinless chicken breast", quantity: 6, unit: "oz" },
  { name: "unsalted homemade chicken broth", quantity: 5, unit: "cups" },
  { name: "water", quantity: 1, unit: "cup" },
  { name: "carrot", quantity: 0.5, unit: "cup" },
  { name: "celery", quantity: 0.5, unit: "cup" },
];

describe("broth and water in the calorie plausibility check", () => {
  it("accepts an ordinary chicken soup", () => {
    expect(evaluateNutritionPlausibility(soup, 290, 1).plausible).toBe(true);
  });
  it("still rejects a soup that hides oil", () => {
    const rich = [...soup, { name: "olive oil", quantity: 0.5, unit: "cup" }];
    expect(evaluateNutritionPlausibility(rich, 290, 1).plausible).toBe(false);
  });
  it.each(["chicken breast poached in broth", "chicken bouillon powder"])("does not treat %s as thin liquid", name => {
    expect(estimateCaloriesFromIngredients([{ name, quantity: 100, unit: "g" }])).toBe(165);
  });
});
