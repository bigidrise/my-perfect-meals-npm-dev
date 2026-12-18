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

import { lookupCachedUsdaIngredient } from "./productDiscovery/usdaIngredientAdapter";
import { resolveRecipeIngredientGrams } from "./recipeIngredientMeasurement";
import { classifyCarbohydrateSource } from "../../shared/carbSourcePolicy";
import {
  calculateIngredientNutrition,
  sumRecipeNutrition,
  calculatePerServingNutrition,
} from "./recipeNutritionMath";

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
 * - Never scales reported macros from calorie ratios alone.
 */
export function recalculateNutritionIfImplausible(
  ingredients: SanityIngredient[],
  nutrition: MutableMealNutrition,
  servings: number = 1,
  context?: PlausibilityContext,
  forceRecalculation: boolean = false,
): NutritionRecalculationOutcome {
  const initial = evaluateNutritionPlausibility(
    ingredients,
    nutrition.calories,
    servings,
    context,
  );

  if (initial.plausible && !forceRecalculation) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  // Cooking-medium absorption cannot be inferred from bath oil weight.
  if (initial.hasCookingMediumOil || !Number.isInteger(servings) || servings < 1) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  const entries = [];

  for (const row of ingredients) {
    const name = String(row.name ?? "");
    const source = lookupCachedUsdaIngredient(name);

    if (!source) {
      return { recalculated: false, plausibility: initial, nutrition };
    }

    const conversion = resolveRecipeIngredientGrams({
      name,
      amount: String(row.quantity ?? row.amount ?? ""),
      unit: String(row.unit ?? ""),
    }, source);

    if (!conversion) {
      return { recalculated: false, plausibility: initial, nutrition };
    }

    const composition = {
      ...source.nutrientsPer100g,
      ...source.macrosPer100g,
    };

    const classification = classifyCarbohydrateSource(name);
    const carbs = composition.carbs;

    if (typeof carbs === "number" && Number.isFinite(carbs) && carbs >= 0) {
      if (carbs === 0) {
        composition.starchyCarbs = 0;
        composition.fibrousCarbs = 0;
      } else if (!classification.requiresExplicitEvidence) {
        if (classification.category === "starchy_concentrated") {
          composition.starchyCarbs = carbs;
          composition.fibrousCarbs = 0;
        } else if (classification.category === "non_starchy_fibrous") {
          composition.starchyCarbs = 0;
          composition.fibrousCarbs = carbs;
        } else if (
          classification.category === "dairy_source" ||
          classification.category === "whole_plant_fat"
        ) {
          composition.starchyCarbs = 0;
          composition.fibrousCarbs = 0;
        }
      }
    }

    entries.push(calculateIngredientNutrition(
      composition, conversion.grams,
    ));
  }

  const totals = calculatePerServingNutrition(
    sumRecipeNutrition(entries),
    servings,
  );

  const { calories, protein, carbs, fat, starchyCarbs, fibrousCarbs } = totals;

  if (
    calories === null || protein === null || carbs === null ||
    fat === null || starchyCarbs === null || fibrousCarbs === null ||
    calories <= 0 || starchyCarbs + fibrousCarbs > carbs + 0.01
  ) {
    return { recalculated: false, plausibility: initial, nutrition };
  }

  const updated: MutableMealNutrition = {
    calories,
    protein,
    carbs: nutrition.carbs === null ? null : carbs,
    fat,
    starchyCarbs,
    fibrousCarbs,
  };

  const rechecked = evaluateNutritionPlausibility(
    ingredients, updated.calories, servings, context,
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
      summaryEn: "Recalculated estimated nutrition using available ingredient composition and recipe quantities.",
      summaryEs: "Se recalculó la nutrición estimada utilizando la composición disponible y las cantidades de los ingredientes.",
    },
  };
}
