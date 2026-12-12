import { normalizeMealPlanNutrition } from "@shared/mealPlanNutritionTransfer";
import { WeekBoardResponseSchema, createEmptyWeekStructure } from "@shared/schema/weeklyBoard";

describe("WeeklyBoard schema ↔ normalizeMealPlanNutrition contract", () => {
  const buildBoardResponseWithMeal = (meal: Record<string, unknown>) => {
    const empty = createEmptyWeekStructure("2026-12-07");
    empty.week.days!["2026-12-11"].breakfast.push(meal as any);
    return empty;
  };

  test("accepts restaurant/saved meals whose starchyCarbs and fibrousCarbs are null", () => {
    const normalized = normalizeMealPlanNutrition({
      name: "Salmón a la Parrilla con Pasta Primavera",
      calories: 560,
      protein: 42,
      carbs: 48,
      fat: 20,
    });

    expect(normalized.nutrition.starchyCarbs).toBeNull();
    expect(normalized.nutrition.fibrousCarbs).toBeNull();

    const mealOnBoard = {
      id: "meal-1",
      title: "Salmón a la Parrilla con Pasta Primavera",
      name: "Salmón a la Parrilla con Pasta Primavera",
      ...normalized,
      ...normalized.nutrition,
    };

    const parsed = WeekBoardResponseSchema.parse(buildBoardResponseWithMeal(mealOnBoard));
    const saved = parsed.week.days!["2026-12-11"].breakfast[0];
    expect(saved.nutrition?.calories).toBe(560);
    expect(saved.nutrition?.starchyCarbs).toBeNull();
    expect(saved.nutrition?.fibrousCarbs).toBeNull();
    expect(saved.starchyCarbs).toBeNull();
    expect(saved.fibrousCarbs).toBeNull();
  });

  test("accepts meals with unresolved (null) core macros without inventing zeros", () => {
    const normalized = normalizeMealPlanNutrition({
      name: "Unresolved Grocery Item",
      nutrition: {
        calories: null,
        protein: null,
        carbs: null,
        fat: null,
        starchyCarbs: null,
        fibrousCarbs: null,
      },
    });

    const mealOnBoard = {
      id: "meal-2",
      title: "Unresolved Grocery Item",
      name: "Unresolved Grocery Item",
      ...normalized,
      ...normalized.nutrition,
    };

    const parsed = WeekBoardResponseSchema.parse(buildBoardResponseWithMeal(mealOnBoard));
    const saved = parsed.week.days!["2026-12-11"].breakfast[0];
    expect(saved.nutrition?.calories).toBeNull();
    expect(saved.nutrition?.protein).toBeNull();
    expect(saved.nutrition?.carbs).toBeNull();
    expect(saved.nutrition?.fat).toBeNull();
  });

  test("preserves explicit zero carb values distinct from null", () => {
    const normalized = normalizeMealPlanNutrition({
      name: "Grilled Salmon",
      calories: 420,
      protein: 44,
      carbs: 0,
      fat: 26,
      starchyCarbs: 0,
      fibrousCarbs: 0,
    });

    const mealOnBoard = {
      id: "meal-3",
      title: "Grilled Salmon",
      name: "Grilled Salmon",
      ...normalized,
      ...normalized.nutrition,
    };

    const parsed = WeekBoardResponseSchema.parse(buildBoardResponseWithMeal(mealOnBoard));
    const saved = parsed.week.days!["2026-12-11"].breakfast[0];
    expect(saved.nutrition?.starchyCarbs).toBe(0);
    expect(saved.nutrition?.fibrousCarbs).toBe(0);
  });
});
