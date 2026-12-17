import {
  loadUserProtocolEnvelope,
  scanGeneratedOutput,
  type UserProtocolEnvelope,
} from "./protocolEnvelope";
import {
  ensureHubsRegistered,
  ProtocolConflictError,
  resolveMultiHubCoupling,
  validateMealForActiveHubs,
  type HubType,
} from "./hubCoupling";
import { validateOncologyMealSafety } from "./guardrails/validators/oncologySupportValidator";
import type { UnifiedMeal } from "./unifiedMealPipeline";

export type ClinicalViolationCode =
  | "DIABETIC_CARB_LIMIT_EXCEEDED"
  | "GLP1_GUARDRAIL_EXCEEDED"
  | "ANTI_INFLAMMATORY_VIOLATION"
  | "PROTOCOL_SAFETY_VIOLATION"
  | "ONCOLOGY_SAFETY_VIOLATION"
  | "CONFLICTING_MANDATORY_PROTOCOLS"
  | "MANDATORY_VALIDATION_UNAVAILABLE";

export class ClinicalRestrictionViolationError extends Error {
  readonly code: ClinicalViolationCode;
  readonly status: number;
  readonly violations: string[];
  readonly retryable: boolean;

  constructor(
    code: ClinicalViolationCode,
    message: string,
    violations: string[] = [],
    status = 422,
    retryable = true,
  ) {
    super(message);
    this.name = "ClinicalRestrictionViolationError";
    this.code = code;
    this.status = status;
    this.violations = violations;
    this.retryable = retryable;
  }
}

export interface LegacyMealCandidate {
  name?: string;
  title?: string;
  description?: string;
  ingredients?: Array<any>;
  instructions?: string | string[];
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  nutrition?: {
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
  };
}

export function isClinicalRestrictionViolationError(
  err: unknown,
): err is ClinicalRestrictionViolationError {
  return err instanceof ClinicalRestrictionViolationError;
}

export function toClinicalViolationResponse(err: ClinicalRestrictionViolationError) {
  return {
    status: err.status === 503 ? "review_required" : "unable_to_generate",
    reasonCode: err.code.toLowerCase(),
    error: err.code,
    message: err.message,
    violations: err.violations,
    retryable: err.retryable,
  };
}

function parseFiniteNonNegative(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

interface NormalizedLegacyMealResult {
  meal: UnifiedMeal;
  hasValidNutrition: {
    calories: boolean;
    protein: boolean;
    carbs: boolean;
    fat: boolean;
  };
}

function normalizeLegacyMeal(candidate: LegacyMealCandidate): NormalizedLegacyMealResult {
  const nutrition = candidate.nutrition ?? {};
  const calories = parseFiniteNonNegative(candidate.calories ?? nutrition.calories);
  const protein = parseFiniteNonNegative(candidate.protein ?? nutrition.protein ?? nutrition.protein_g);
  const carbs = parseFiniteNonNegative(candidate.carbs ?? nutrition.carbs ?? nutrition.carbs_g);
  const fat = parseFiniteNonNegative(candidate.fat ?? nutrition.fat ?? nutrition.fat_g);

  const normalizedIngredients = (candidate.ingredients ?? []).map((ing: any) => {
    if (typeof ing === "string") {
      return { name: ing, quantity: "", unit: "" };
    }
    return {
      name: String(ing?.name ?? ing?.item ?? ing?.ingredient ?? "").trim(),
      quantity: String(ing?.quantity ?? ing?.amount ?? ""),
      unit: String(ing?.unit ?? ""),
      notes: ing?.notes,
    };
  });

  const normalizedInstructions = Array.isArray(candidate.instructions)
    ? candidate.instructions.map(String)
    : typeof candidate.instructions === "string" && candidate.instructions.trim()
      ? [candidate.instructions.trim()]
      : [];

  return {
    meal: {
      id: "legacy-validation",
      name: String(candidate.name ?? candidate.title ?? "Meal"),
      description: String(candidate.description ?? ""),
      ingredients: normalizedIngredients,
      instructions: normalizedInstructions,
      calories: calories ?? Number.NaN,
      protein: protein ?? Number.NaN,
      carbs: carbs ?? Number.NaN,
      fat: fat ?? Number.NaN,
      servings: 1,
    } as unknown as UnifiedMeal,
    hasValidNutrition: {
      calories: calories !== null,
      protein: protein !== null,
      carbs: carbs !== null,
      fat: fat !== null,
    },
  };
}

function isRealUserId(userId?: string | null): userId is string {
  if (!userId) return false;
  const trimmed = String(userId).trim();
  if (!trimmed || trimmed === "1" || trimmed === "00000000-0000-0000-0000-000000000001") {
    return false;
  }
  return !trimmed.startsWith("guest-");
}

function mapHubViolationCode(hubType: HubType): ClinicalViolationCode {
  if (hubType === "diabetic") return "DIABETIC_CARB_LIMIT_EXCEEDED";
  if (hubType === "glp1") return "GLP1_GUARDRAIL_EXCEEDED";
  if (hubType === "anti-inflammatory") return "ANTI_INFLAMMATORY_VIOLATION";
  return "PROTOCOL_SAFETY_VIOLATION";
}

/**
 * Independent final-delivery containment gate for legacy meal routes and
 * fallback generators. Reuses existing ProtocolEnvelope, Hub Coupling, and
 * Oncology safety validators without introducing new clinical thresholds.
 *
 * Fails closed (503) if mandatory protocol resolution is unavailable for an
 * identified user, and rejects (422) any meal violating mandatory safety,
 * dietary identity, oncology, or clinical hub restrictions.
 */
export async function validateLegacyMealDelivery(input: {
  userId?: string | null;
  meal: LegacyMealCandidate;
  surface: string;
  mealType?: "breakfast" | "lunch" | "dinner" | "snack";
  preloadedEnvelope?: UserProtocolEnvelope | null;
  requestedDietType?: string | null;
}): Promise<void> {
  const { userId, meal, surface, mealType = "lunch", preloadedEnvelope, requestedDietType } = input;
  const { meal: normalizedMeal, hasValidNutrition } = normalizeLegacyMeal(meal);

  if (!isRealUserId(userId)) {
    return;
  }

  // 1. Load canonical UserProtocolEnvelope — fail closed if unavailable.
  let envelope: UserProtocolEnvelope | null = preloadedEnvelope ?? null;
  if (!envelope) {
    try {
      envelope = await loadUserProtocolEnvelope(userId);
    } catch (err) {
      console.error(`🚫 [LegacyContainment:${surface}] Failed to load UserProtocolEnvelope:`, err);
      throw new ClinicalRestrictionViolationError(
        "MANDATORY_VALIDATION_UNAVAILABLE",
        "We couldn't verify this meal against your safety and clinical profile. Please try again shortly.",
        ["protocol_envelope_unavailable"],
        503,
        true,
      );
    }
  }

  if (!envelope) {
    throw new ClinicalRestrictionViolationError(
      "MANDATORY_VALIDATION_UNAVAILABLE",
      "We couldn't verify this meal against your safety and clinical profile. Please try again shortly.",
      ["protocol_envelope_missing"],
      503,
      true,
    );
  }

  // 2. Independent ProtocolEnvelope scan (allergies, dietary identity, medical hard limits, avoidances).
  const scan = scanGeneratedOutput(normalizedMeal, envelope, {
    generatorName: surface,
  });
  if (!scan.passed) {
    throw new ClinicalRestrictionViolationError(
      "PROTOCOL_SAFETY_VIOLATION",
      scan.message || "This meal conflicts with your active dietary, allergy, or medical restrictions.",
      [scan.message || "protocol_scan_failed"],
      422,
      true,
    );
  }

  // 3. Oncology hard-blocked ingredient validation when Oncology Support is active.
  const oncologyActive =
    Boolean(envelope.oncologySupportContext?.enabled) ||
    envelope.dietaryIdentity.includes("oncology-support") ||
    envelope.medicalHardLimits.some((c) => /oncology|cancer/i.test(c));
  if (oncologyActive) {
    const oncologyResult = validateOncologyMealSafety(
      {
        name: normalizedMeal.name,
        description: normalizedMeal.description,
        ingredients: normalizedMeal.ingredients,
        instructions: normalizedMeal.instructions,
      },
      envelope.oncologySupportContext?.symptoms ?? [],
    );
    if (!oncologyResult.isValid) {
      throw new ClinicalRestrictionViolationError(
        "ONCOLOGY_SAFETY_VIOLATION",
        "This meal contains an ingredient restricted by your Cancer Support protocol. Please try another option.",
        oncologyResult.violations,
        422,
        true,
      );
    }
  }

  // 4. Multi-hub guardrail validation (simultaneous Diabetic, GLP-1, Anti-Inflammatory, Competition Pro).
  try {
    await ensureHubsRegistered();
    const multiHub = await resolveMultiHubCoupling({
      userId,
      mealType,
      requestedDietType,
      envelope,
    });

    if (multiHub.couplings.length > 0) {
      // Missing or invalid nutrition data must NEVER be interpreted as compliant
      // when any numeric clinical hub guardrail is active.
      const requiresNumericNutrition = multiHub.couplings.some(({ coupling }) => {
        const g = coupling.guardrails;
        return Boolean(
          g?.carbCeiling !== undefined ||
          g?.portionCap !== undefined ||
          g?.proteinFloor !== undefined ||
          g?.fatCeiling !== undefined,
        );
      });

      if (
        requiresNumericNutrition &&
        (!hasValidNutrition.calories || !hasValidNutrition.protein || !hasValidNutrition.carbs || !hasValidNutrition.fat)
      ) {
        throw new ClinicalRestrictionViolationError(
          "MANDATORY_VALIDATION_UNAVAILABLE",
          "This meal is missing verified nutrition values required for your active clinical limits. Please try again.",
          ["missing_or_invalid_nutrition_evidence"],
          503,
          true,
        );
      }

      const hubResult = validateMealForActiveHubs(normalizedMeal, multiHub.couplings);
      if (!hubResult.isValid) {
        const hardViolations = hubResult.violations.filter((v) => v.severity === "hard");
        const firstHub = hardViolations[0]?.hubType ?? multiHub.primaryHubType ?? "diabetic";
        const messages = hardViolations.map((v) => `[${v.hubType}] ${v.message}`);
        throw new ClinicalRestrictionViolationError(
          mapHubViolationCode(firstHub),
          "We couldn't generate a meal within your active clinical nutrition limits. Please try a lighter or lower-carbohydrate option.",
          messages,
          422,
          true,
        );
      }
    }
  } catch (err) {
    if (isClinicalRestrictionViolationError(err)) {
      throw err;
    }
    if (err instanceof ProtocolConflictError) {
      throw new ClinicalRestrictionViolationError(
        "CONFLICTING_MANDATORY_PROTOCOLS",
        err.message,
        err.conflicts.map((c) => c.message),
        422,
        false,
      );
    }
    console.error(`🚫 [LegacyContainment:${surface}] Clinical hub validation unavailable:`, err);
    throw new ClinicalRestrictionViolationError(
      "MANDATORY_VALIDATION_UNAVAILABLE",
      "We couldn't verify this meal against your clinical guardrails. Please try again shortly.",
      ["hub_validation_unavailable"],
      503,
      true,
    );
  }
}

export async function validateLegacyMealPlanDelivery(input: {
  userId?: string | null;
  meals: LegacyMealCandidate[];
  surface: string;
  mealType?: "breakfast" | "lunch" | "dinner" | "snack";
}): Promise<void> {
  if (!isRealUserId(input.userId) || input.meals.length === 0) {
    return;
  }
  let envelope: UserProtocolEnvelope | null = null;
  try {
    envelope = await loadUserProtocolEnvelope(input.userId);
  } catch (err) {
    console.error(`🚫 [LegacyContainment:${input.surface}] Failed to load UserProtocolEnvelope for plan:`, err);
    throw new ClinicalRestrictionViolationError(
      "MANDATORY_VALIDATION_UNAVAILABLE",
      "We couldn't verify this meal plan against your safety and clinical profile. Please try again shortly.",
      ["protocol_envelope_unavailable"],
      503,
      true,
    );
  }
  if (!envelope) {
    throw new ClinicalRestrictionViolationError(
      "MANDATORY_VALIDATION_UNAVAILABLE",
      "We couldn't verify this meal plan against your safety and clinical profile. Please try again shortly.",
      ["protocol_envelope_missing"],
      503,
      true,
    );
  }
  for (const meal of input.meals) {
    await validateLegacyMealDelivery({
      userId: input.userId,
      meal,
      surface: input.surface,
      mealType: input.mealType,
      preloadedEnvelope: envelope,
    });
  }
}
