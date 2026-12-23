/**
 * Canonical Meal and Ingredient types for the My Perfect Meals board/UI layer.
 *
 * All board-facing components and pages should import from here.
 * Files that need the engine-API response shape (protein_g / carbs_g / fat_g)
 * keep their own types in their respective modules.
 */
import type { DiabeticMemoryContext } from "@/lib/diabeticMemory";

export interface DietClassification {
  kosherCategory?: "meat" | "dairy" | "pareve";
  halalFlags?: {
    alcoholFree: boolean;
    porkFree: boolean;
  };
  veganFlags?: {
    plantBased: boolean;
  };
}

export type Ingredient = {
  item: string;
  amount: number;
  unit: string;
  notes?: string;
};

export type Meal = {
  groceryCoachNutritionHandoff?: boolean;
  carbohydrateReview?: import("@shared/groceryCoachCarbReview").GroceryCoachCarbReview;
  id: string;
  /** Saved-meal UUID — present when the meal was added to the board from Favorites */
  savedMealId?: string;
  title?: string;
  name?: string;
  description?: string;
  servings?: number;
  /** Whether nutrition represents one serving or the full recipe. */
  nutritionBasis?: "per-serving" | "recipe-total";
  /** Original full-recipe yield, independent of the planned portion. */
  recipeServings?: number;
  /** Portion represented in the meal plan. */
  consumedServings?: number;
  ingredients?: any[];
  instructions?: any[] | string;
  nutrition?: {
    calories?: number | null;
    protein?: number | null;
    carbs?: number | null;
    fat?: number | null;
    starchyCarbs?: number | null;
    fibrousCarbs?: number | null;
  };
  orderIndex?: number;
  entryType?: "quick" | "recipe";
  brand?: string;
  servingDesc?: string;
  includeInShoppingList?: boolean;
  badges?: string[];
  imageUrl?: string;
  cookingTime?: string;
  difficulty?: string;
  medicalBadges?: any[];
  starchyCarbs?: number | null;
  fibrousCarbs?: number | null;
  dietClassification?: DietClassification | null;
  builderType?: string;
  diabeticMemory?: DiabeticMemoryContext;
  appliedProtocol?: {
    track: "competition" | "athletic";
    competitionType?: string;
    competitionTypeLabel?: string;
    currentPhase?: string;
    currentPhaseLabel?: string;
    weeksOut?: number;
    category?: string;
    trainingType?: string;
    trainingFrequency?: string;
    primaryGoal?: string;
    trainingPhase?: string;
  } | null;
};
