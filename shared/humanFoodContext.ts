import type { DailyNutritionState } from "./dailyNutritionPrescription";
import type { FoodEnjoymentItem } from "./foodsIEnjoy";
import type { FoodInclusionPriorityId } from "./nutritionPriorities";

export const HUMAN_FOOD_CONTEXT_VERSION = "human-food-context.v1" as const;

export type HumanFoodCreator =
  | "weekly_meal_plan"
  | "grocery_coach"
  | "fridge_rescue"
  | "buffet"
  | "meal_refinement"
  | "recipe_maker"
  | "create_a_dish"
  | "craving_creator"
  | "dessert_creator"
  | "beverage_creator"
  | "sushi_creator"
  | "my_perfect_beginning"
  | "my_perfect_menu";

export type FoodExecutionContext = "standalone" | "meal_planning";

/** Entry-point defaults, never inferred from a person's profile or targets. */
export const FOOD_EXECUTION_CONTEXT: Record<HumanFoodCreator, FoodExecutionContext> = {
  weekly_meal_plan: "meal_planning",
  my_perfect_menu: "meal_planning",
  my_perfect_beginning: "meal_planning",
  meal_refinement: "meal_planning",
  grocery_coach: "standalone",
  fridge_rescue: "standalone",
  buffet: "standalone",
  recipe_maker: "standalone",
  create_a_dish: "standalone",
  craving_creator: "standalone",
  dessert_creator: "standalone",
  beverage_creator: "standalone",
  sushi_creator: "standalone",
};

export type HumanFoodResolutionStatus =
  | "resolved"
  | "resolved_with_gaps"
  | "review_required"
  | "blocked";

export type PreferenceSource =
  | "request"
  | "current_profile"
  | "legacy_profile"
  | "clinical_cap"
  | "unavailable";

export interface ResolvedFoodPreference<T = string> {
  value: T | null;
  source: PreferenceSource;
  available: boolean;
  adapted?: boolean;
  note?: string;
}

export interface HumanFoodDietContext {
  stored: string[];
  effective: string[];
  source: "request" | "profile" | "unavailable";
  requestOverride: string | null;
  adaptationOutcome: "not_needed" | "request_override_applied" | "unavailable";
}

export interface HumanFoodFlavorContext {
  heat: ResolvedFoodPreference;
  seasoningIntensity: ResolvedFoodPreference;
  broadFlavor: ResolvedFoodPreference;
  flavorStyle: ResolvedFoodPreference;
  cuisine: ResolvedFoodPreference;
  cuisineIntensity: ResolvedFoodPreference;
  spiceComplexity: ResolvedFoodPreference;
}

export interface HumanFoodSafetyContext {
  /** Explicit subject-owned optional support, never inferred from old profile data. */
  personalAntiInflammatorySupport?: boolean;

  /** Effective nutritional authority from the selected builder or explicit personal support. */
  antiInflammatoryAuthorityActive?: boolean;
  allergies: string[];
  avoidedFoods: string[];
  dislikedFoods: string[];
  healthConditions: string[];
  /** Server-resolved current authority; legacy condition text is history, not proof. */
  glp1MealAuthorityActive?: boolean;
}

/**
 * A server-claimed, request-scoped exception. This is deliberately a rule
 * reference rather than a general purpose "override": only the listed rule
 * and matched term may be waived during this one execution.
 */
export type HumanFoodAuthorizationDimension = "dietary_identity" | "avoidance";

export interface HumanFoodAuthorizationWaiver {
  dimension: HumanFoodAuthorizationDimension;
  ruleCode: string;
  matchedTerm: string;
}

export interface HumanFoodAuthorization {
  status: "none" | "authorized";
  action: string | null;
  /**
   * Opaque server reservation identifier. It is not a client authorization;
   * completion or release must be performed by the server request scope.
   */
  reservationId: string | null;
  waivers: HumanFoodAuthorizationWaiver[];
}

export interface HumanFoodBehaviorContext {
  preferredCuisines: string[];
  preferredProteins: string[];
  preferredMethods: string[];
  softAvoidances: string[];
  profileVersion: string | null;
}

export interface HumanFoodEnjoymentContext {
  explicit: FoodEnjoymentItem[];
  legacyLikes: string[];
}

export interface HumanFoodSweetenerContext {
  preferred: string[];
  avoided: string[];
}

export interface HumanFoodNutritionPrioritiesContext {
  selectedPriorityIds: FoodInclusionPriorityId[];
  registryVersion: "nutrition-priorities.v1";
}

export interface DiabetesFoodPreferenceContext {
  state: "LOW" | "IN_RANGE" | "HIGH" | "STALE" | "NONE";
  preferenceBand: "LOW" | "IN_RANGE" | "HIGH" | null;
  valueMgdl: number | null;
  context: "FASTED" | "PRE_MEAL" | "POST_MEAL_1H" | "POST_MEAL_2H" | "RANDOM" | null;
  source: "LOG" | "SETTINGS" | null;
  ageMinutes: number | null;
  criticalLow: boolean;
  criticalHigh: boolean;
  preferencesConfigured: boolean;
  selectedFruits: string[];
  selectedVegetables: string[];
  safetyOverride: {
    active: boolean;
    reason: "HYPOGLYCEMIA_TREATMENT" | null;
    allowedProduce: string[];
  };
}

/** Compatibility options; ordinary daily goals are now guidance for all creators.
 * Never a waiver of medical, explicit-request, or starchy-carbohydrate rules. */
export interface HumanFoodMacroGoalOptions {
  /** @deprecated Ordinary fat is guidance by default across all creators. */
  ordinaryFatAsGuidance?: boolean;
}

export interface HumanFoodContext {
  version: typeof HUMAN_FOOD_CONTEXT_VERSION;
  status: HumanFoodResolutionStatus;
  creator: HumanFoodCreator;
  /** Daily numbers are optional planning guidance, never generation permission. */
  executionContext?: FoodExecutionContext;
  actorUserId: string;
  subjectUserId: string;
  generationChainId: string;
  correlationId: string;
  resolvedAt: string;
  expiresAt: string;
  diet: HumanFoodDietContext;
  flavor: HumanFoodFlavorContext;
  safety: HumanFoodSafetyContext;
  authorization: HumanFoodAuthorization;
  nutrition: DailyNutritionState | null;
  behavior: HumanFoodBehaviorContext | null;
  foodsIEnjoy: HumanFoodEnjoymentContext;
  nutritionPriorities?: HumanFoodNutritionPrioritiesContext;
  sweeteners: HumanFoodSweetenerContext;
  diabetesFoodPreferences: DiabetesFoodPreferenceContext | null;
  gaps: string[];
  notices: string[];
  blockedReasons: string[];
  internalFingerprint: string;
}
