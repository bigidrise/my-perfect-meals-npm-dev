/**
 * Universal Meal Completion Pipeline (P1 — Correction-First Stage)
 *
 * Implements the shared deterministic correction stages:
 *   Normalize → Complete → Adapt → Recalculate
 *
 * Design invariants:
 * - Reuses existing calorieEstimator and dietarySubstitution infrastructure.
 * - Never creates a competing protocol authority or bypasses mandatory
 *   allergy, physician, clinical, dietary, or catastrophic-sanity checks.
 * - Never invents missing nutritional data (null/undefined stays null/undefined).
 * - Reference portion weights are honest estimates, never certified exact values.
 */

import {
  normalizeGeneratedIngredientRows,
  validateGeneratedIngredientMeasurements,
  checkIngredientSanity,
  evaluateNutritionPlausibility,
  type SanityIngredient,
  type PlausibilityContext,
  type NutritionPlausibilityResult,
} from "./calorieEstimator";
import type { IngredientSpecificationFinding, IngredientSpecFindingCode } from "../../shared/ingredientSpecificationStandard";

export type MealCompletionCorrectionType =
  | "measurement_normalized"
  | "nutrition_recalculated"
  | "dietary_substitution"
  | "specification_advisory";

export interface MealCompletionCorrection {
  type: MealCompletionCorrectionType;
  summaryEn: string;
  summaryEs: string;
}

export interface MutableMealNutrition {
  calories: number;
  protein: number;
  carbs: number | null;
  starchyCarbs: number;
  fibrousCarbs: number;
  fat: number;
}

export interface NutritionRecalculationOutcome {
  recalculated: boolean;
  plausibility: NutritionPlausibilityResult;
  nutrition: MutableMealNutrition;
  correction?: MealCompletionCorrection;
}

/**
 * Specification codes that represent noncritical wording qualifiers rather than
 * contradictory ingredient forms or unmeasured cooking oils.
 */
const BLOCKING_SPEC_CODES = new Set<IngredientSpecFindingCode>([
  "ingredient_form_conflict",
  "oil_measurement_missing",
  "ground_meat_ratio_invalid",
]);

export function splitSpecificationFindings(findings: IngredientSpecificationFinding[]): {
  blocking: IngredientSpecificationFinding[];
  advisory: IngredientSpecificationFinding[];
} {
  const blocking: IngredientSpecificationFinding[] = [];
  const advisory: IngredientSpecificationFinding[] = [];
  for (const finding of findings) {
    if (BLOCKING_SPEC_CODES.has(finding.code)) {
      blocking.push(finding);
    } else {
      advisory.push(finding);
    }
  }
  return { blocking, advisory };
}

/**
 * Stage 1 & 2: Normalize ordinary culinary formatting and validate measurements
 * separately from physical quantity sanity so formatting gaps are never
 * misclassified as unsafe quantities.
 */
export function normalizeAndCheckMealIngredients<T extends SanityIngredient>(
  rawIngredients: T[] | undefined | null,
  servings: number,
  description?: string,
): {
  ingredients: T[];
  normalizedCount: number;
  measurementsValid: boolean;
  sanityValid: boolean;
  offendingRows: string[];
  correction?: MealCompletionCorrection;
} {
  if (!Array.isArray(rawIngredients)) {
    return {
      ingredients: [],
      normalizedCount: 0,
      measurementsValid: false,
      sanityValid: false,
      offendingRows: [],
    };
  }

  const normalized = normalizeGeneratedIngredientRows(rawIngredients);
  let normalizedCount = 0;
  for (let i = 0; i < normalized.length; i++) {
    if (normalized[i]?.name !== rawIngredients[i]?.name) {
      normalizedCount += 1;
    }
  }

  const measurementsValid = validateGeneratedIngredientMeasurements(normalized);
  const sanityValid = measurementsValid
    ? checkIngredientSanity([{ ingredients: normalized }], servings, description)
    : false;

  const offendingRows = !measurementsValid
    ? normalized
        .filter(row => !validateGeneratedIngredientMeasurements([row]))
        .slice(0, 6)
        .map(row => `${String(row?.quantity ?? row?.amount ?? "?")} ${String(row?.unit ?? "?")} ${String(row?.name ?? "?")}`)
    : [];

  const correction: MealCompletionCorrection | undefined = normalizedCount > 0
    ? {
        type: "measurement_normalized",
        summaryEn: `Standardized ${normalizedCount} ingredient measurement(s) using standard culinary reference sizes.`,
        summaryEs: `Se estandarizaron ${normalizedCount} medida(s) de ingredientes con tamaños culinarios de referencia.`,
      }
    : undefined;

  return {
    ingredients: normalized,
    normalizedCount,
    measurementsValid,
    sanityValid,
    offendingRows,
    correction,
  };
}

/**
 * Stage 3: Recalculate implausible LLM-reported nutrition deterministically
 * from normalized ingredient weights rather than discarding and regenerating
 * an otherwise valid meal.
 *
 * Preserves Macro Truth Contract:
 * - Never invents missing/null carbs as zero.
 * - Only recalculates when every ingredient resolves to a defensible positive
 *   reference calorie estimate (`estimatedPerServing > 0`).
 * - Scales reported macros proportionally to the ingredient-implied energy so
 *   macro composition remains faithful to the recipe.
 */
export function recalculateNutritionIfImplausible(
  ingredients: SanityIngredient[],
  nutrition: MutableMealNutrition,
  servings: number = 1,
  context?: PlausibilityContext,
): NutritionRecalculationOutcome {
  const initial = evaluateNutritionPlausibility(
    ingredients,
    nutrition.calories,
    servings,
    context,
  );

  if (initial.plausible) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  const targetCalories = Math.round(
    initial.hasCookingMediumOil && initial.baseFoodPerServing > 0
      ? initial.baseFoodPerServing
      : initial.estimatedPerServing,
  );

  if (!Number.isFinite(targetCalories) || targetCalories <= 0) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  const scale =
    Number.isFinite(nutrition.calories) && nutrition.calories > 0
      ? targetCalories / nutrition.calories
      : 1;

  const scaleMacro = (value: number): number =>
    Number.isFinite(value) && value >= 0 ? Math.max(0, Math.round(value * scale)) : value;

  const updated: MutableMealNutrition = {
    calories: targetCalories,
    protein: scaleMacro(nutrition.protein),
    carbs: nutrition.carbs === null ? null : scaleMacro(nutrition.carbs),
    starchyCarbs: scaleMacro(nutrition.starchyCarbs),
    fibrousCarbs: scaleMacro(nutrition.fibrousCarbs),
    fat: scaleMacro(nutrition.fat),
  };

  const rechecked = evaluateNutritionPlausibility(
    ingredients,
    updated.calories,
    servings,
    context,
  );

  if (!rechecked.plausible) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  return {
    recalculated: true,
    plausibility: rechecked,
    nutrition: updated,
    correction: {
      type: "nutrition_recalculated",
      summaryEn: `Recalculated estimated nutrition (~${targetCalories} kcal/serving) from recipe ingredient weights.`,
      summaryEs: `Se recalculó la nutrición estimada (~${targetCalories} kcal/porción) según el peso de los ingredientes.`,
    },
  };
}
