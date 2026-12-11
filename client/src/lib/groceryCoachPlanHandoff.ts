import { normalizeMealPlanNutrition } from "@shared/mealPlanNutritionTransfer";
import type { GroceryCoachCarbReview } from "@shared/groceryCoachCarbReview";

/** Board nutrition is one eating portion; cooking quantities remain a full recipe. */
export function groceryCoachPlanHandoff(meal: any) {
  const normalized = normalizeMealPlanNutrition(meal);
  const carbohydrateReview: GroceryCoachCarbReview = meal.carbohydrateReview ?? {
    version: 1, status: "unresolved", reason: "historical_breakdown_not_verified",
  };
  return {
    groceryCoachNutritionHandoff: true,
    sourceType: "grocery-coach",
    ...normalized,
    carbohydrateReview,
  };
}
