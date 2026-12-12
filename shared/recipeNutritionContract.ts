/**
 * Shared ingredient-based recipe nutrition contract.
 *
 * Dietary fiber is independent of MPM carbohydrate-source allocation.
 * Unknown nutrient values must never be represented as known zero.
 * Composition evidence does not establish clinical or dietary compliance.
 */

export const RECIPE_NUTRIENT_KEYS = [
  "calories",
  "protein",
  "carbs",
  "fat",
  "fiber",
  "starchyCarbs",
  "fibrousCarbs",
  "otherCarbs",
  "unclassifiedCarbs",
  "sugar",
  "addedSugar",
  "saturatedFat",
  "sodium",
  "potassium",
  "phosphorus",
  "cholesterol",
] as const;

export type RecipeNutrientKey =
  typeof RECIPE_NUTRIENT_KEYS[number];

export type RecipeNutrientValues =
  Record<RecipeNutrientKey, number | null>;

export const RECIPE_NUTRIENT_UNITS = {
  calories: "kcal",
  protein: "g",
  carbs: "g",
  fat: "g",
  fiber: "g",
  starchyCarbs: "g",
  fibrousCarbs: "g",
  otherCarbs: "g",
  unclassifiedCarbs: "g",
  sugar: "g",
  addedSugar: "g",
  saturatedFat: "g",
  sodium: "mg",
  potassium: "mg",
  phosphorus: "mg",
  cholesterol: "mg",
} as const satisfies Record<RecipeNutrientKey, string>;

export type RecipeNutritionStatus =
  | "calculated"
  | "incomplete"
  | "unavailable";

export interface RecipeNutritionIssue {
  ingredientIndex?: number;
  nutrient?: RecipeNutrientKey;
  code:
    | "invalid_recipe"
    | "invalid_yield"
    | "unresolved_identity"
    | "unresolved_quantity"
    | "unresolved_preparation"
    | "missing_nutrient"
    | "unresolved_carb_source"
    | "source_unavailable"
    | "inconsistent_evidence";
}

export interface RecipeIngredientNutritionEvidence {
  ingredientIndex: number;
  ingredientName: string;
  quantity: number;
  unit: string;
  grams: number;
  source: "USDA FoodData Central";
  sourceRecordId: string;
  sourceDescription: string;
  retrievedAt: string;
  conversion: string;
  nutrition: RecipeNutrientValues;
}

export interface CalculatedRecipeNutrition {
  contractVersion: 1;
  status: RecipeNutritionStatus;
  servings: number;
  recipeNutrition: RecipeNutrientValues;
  perServingNutrition: RecipeNutrientValues;
  ingredientEvidence: RecipeIngredientNutritionEvidence[];
  issues: RecipeNutritionIssue[];
}
