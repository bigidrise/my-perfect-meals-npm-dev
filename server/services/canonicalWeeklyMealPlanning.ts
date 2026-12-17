import { weeklyMealPlanningServiceA } from "./weeklyMealPlanningServiceA";
import { enforceWeeklyCaps, meetsVariety } from "./rulesEngine";
import { getUserTimezone } from "./nutritionDayService";
import { resolveHumanFoodContext } from "./humanFoodContext/resolveHumanFoodContext";
import { validateHumanFoodCandidate } from "./humanFoodContext/finalValidation";
import { createHumanFoodRequestExecutionState } from "./humanFoodContext/requestExecutionState";
import { validateMealForDiet } from "./guardrails";
import { loadUserProtocolEnvelope, scanGeneratedOutput } from "./protocolEnvelope";
import {
  ProtocolConflictError,
  resolveMultiHubCoupling,
  validateMealForActiveHubs,
  type ResolvedMultiHubCoupling,
} from "./hubCoupling";
import type { UnifiedMeal } from "./unifiedMealPipeline";

export class WeeklyMealGenerationError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 422) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function loadWeeklyProtocolEnvelope(userId: string) {
  const envelope = await loadUserProtocolEnvelope(userId);
  if (!envelope) {
    throw new WeeklyMealGenerationError(
      "PROTOCOL_ENVELOPE_UNRESOLVED",
      "The nutrition subject's protocol could not be resolved; no weekly meals were served.",
    );
  }
  return envelope;
}

function assertWeeklyMealProtocolSafe(
  meal: any,
  envelope: Awaited<ReturnType<typeof loadWeeklyProtocolEnvelope>>,
  dateISO: string,
  multiHub?: ResolvedMultiHubCoupling | null,
) {
  const ingredients = meal?.ingredients;
  const ingredientNames = Array.isArray(ingredients)
    ? ingredients.map((ingredient: any) =>
      typeof ingredient === "string" ? ingredient.trim() : String(ingredient?.name ?? ingredient?.item ?? "").trim(),
    )
    : [];
  // The template fallback may use generic descriptions rather than ingredient
  // evidence. Such entries cannot establish protocol safety and must not pass.
  const hasIngredientEvidence = ingredientNames.length > 0 && ingredientNames.every((name: string) =>
    name.length > 0 && !/^(fresh seasonal ingredients|premium .+|ingredients as needed|assorted ingredients)$/i.test(name),
  );
  // Do not turn incomplete legacy templates into a new global outage for
  // unrestricted users. When an active food constraint depends on ingredients,
  // however, an unspecified template cannot establish compliance.
  const needsIngredientEvidence = Boolean(
    envelope.dietaryIdentity.some((diet) =>
      !["balanced", "general-nutrition", "standard"].includes(diet.toLowerCase().replace(/[_\s]+/g, "-"))) ||
    envelope.allergies.length ||
    envelope.avoidances.length ||
    // A condition classified as "medical" does not by itself supply an
    // ingredient-level prohibition. Cardiac/renal/liver guidance must not
    // turn a legacy placeholder into a hard safety failure.
    envelope.hasDiabetes ||
    envelope.alphaGalContext?.active ||
    (envelope.pregnancySupportContext?.active &&
      envelope.pregnancySupportContext.stage.startsWith("trimester-")) ||
    envelope.thyroidSupport
  );
  if (!hasIngredientEvidence && needsIngredientEvidence) {
    throw new WeeklyMealGenerationError(
      "PROTOCOL_INGREDIENT_EVIDENCE_MISSING",
      `Meal for ${dateISO} has no usable ingredient evidence for protocol validation; no plan was served.`,
    );
  }
  const result = scanGeneratedOutput({
    name: meal.name,
    description: meal.description,
    ingredients,
    instructions: meal.steps ?? meal.instructions,
    preparationEvidence: "unknown",
  }, envelope, { generatorName: "weekly_meal_plan" });
  if (!result.passed) {
    throw new WeeklyMealGenerationError(
      "PROTOCOL_MEAL_REJECTED",
      `Meal for ${dateISO} failed protocol validation: ${result.message || "protocol conflict detected"}.`,
    );
  }

  // Per-meal simultaneous multi-hub validation: daily averages must never
  // conceal a violation of an individual meal's mandatory clinical limits.
  if (multiHub && multiHub.couplings.length > 0) {
    const normalizedForHub = {
      id: String(meal?.id ?? "weekly-meal"),
      name: String(meal?.name ?? ""),
      description: String(meal?.description ?? ""),
      ingredients: Array.isArray(ingredients)
        ? ingredients.map((ing: any) =>
            typeof ing === "string"
              ? { name: ing, quantity: "", unit: "" }
              : { name: String(ing?.name ?? ing?.item ?? ""), quantity: String(ing?.quantity ?? ing?.amount ?? ""), unit: String(ing?.unit ?? "") },
          )
        : [],
      instructions: Array.isArray(meal?.steps ?? meal?.instructions) ? (meal.steps ?? meal.instructions) : [],
      calories: Number(meal?.calories ?? meal?.nutrition?.calories ?? Number.NaN),
      protein: Number(meal?.protein ?? meal?.nutrition?.protein ?? meal?.nutrition?.protein_g ?? Number.NaN),
      carbs: Number(meal?.carbs ?? meal?.nutrition?.carbs ?? meal?.nutrition?.carbs_g ?? Number.NaN),
      fat: Number(meal?.fat ?? meal?.nutrition?.fat ?? meal?.nutrition?.fat_g ?? Number.NaN),
      servings: 1,
    } as unknown as UnifiedMeal;

    const hubValidation = validateMealForActiveHubs(normalizedForHub, multiHub.couplings);
    if (!hubValidation.isValid) {
      throw new WeeklyMealGenerationError(
        "MULTI_HUB_MEAL_REJECTED",
        `Meal for ${dateISO} failed active clinical hub validation: ${hubValidation.violations.map((v) => `[${v.hubType}] ${v.message}`).join("; ")}.`,
      );
    }
  }
}

async function resolveWeeklyMultiHub(
  userId: string,
  envelope: Awaited<ReturnType<typeof loadWeeklyProtocolEnvelope>>,
): Promise<ResolvedMultiHubCoupling | null> {
  try {
    return await resolveMultiHubCoupling({
      userId,
      mealType: "lunch",
      envelope,
    });
  } catch (err) {
    if (err instanceof ProtocolConflictError) {
      throw new WeeklyMealGenerationError("CONFLICTING_MANDATORY_PROTOCOLS", err.message, 422);
    }
    if (envelope.hasDiabetes || envelope.medicalHardLimits.some((m) => /diabet|glp[\s_-]?1|anti[\s_-]?inflammatory/i.test(m))) {
      throw new WeeklyMealGenerationError(
        "MULTI_HUB_VALIDATION_UNAVAILABLE",
        "Active clinical hub guardrails could not be verified for weekly meal planning.",
        503,
      );
    }
    return null;
  }
}

function weeklySelectionPolicy(
  envelope: Awaited<ReturnType<typeof loadWeeklyProtocolEnvelope>>,
  dateISO: string,
) {
  const active = [...envelope.medicalOptimization, ...envelope.medicalHardLimits]
    .map((value) => value.toLowerCase().replace(/[_\s]+/g, "-"));
  const selectedBuilder = envelope.selectedMealBuilder?.toLowerCase().replace(/[_\s]+/g, "-");
  const guidanceTags = new Set([
    "cardiac-health", "heart-disease", "heart-failure", "renal", "kidney-disease",
    "liver-support", "liver-disease", "thyroid-support", "menopause", "perimenopause",
    "hormone-optimization", "metabolic-recovery", "oncology", "anti-inflammatory",
  ]);
  const optimizationTags = [...new Set([
    ...active.filter((value) => guidanceTags.has(value)),
    ...(active.includes("anti-inflammatory") || selectedBuilder === "anti-inflammatory" ? ["anti-inflammatory"] : []),
    ...(selectedBuilder === "glp1" ||
      active.some((value) => value === "glp-1" || value === "glp1") ||
      envelope.conditionGuidanceBlocks?.some((block) => block.includes("GLP-1 NUTRITION SUPPORT — PERSONAL CHOICE"))
      ? ["glp-1", "glp1"] : []),
  ])];
  return {
    optimizationTags,
    templateEligibility: (template: any) => {
      try {
        assertWeeklyMealProtocolSafe(template, envelope, dateISO);
        return true;
      } catch (error) {
        if (error instanceof WeeklyMealGenerationError) return false;
        throw error;
      }
    },
  };
}

export interface CanonicalWeeklyGenerationInput {
  userId: string;
  weeks?: number;
  mealsPerDay?: number;
  snacksPerDay?: number;
  targets?: { calories: number; protein: number; carbs?: number; fats?: number };
  dietOverride?: string;
  correlationId?: string;
  startDateISO?: string;
}

export interface CanonicalDayRegenerationInput {
  userId: string;
  existingPlan: any;
  dayIndex: number;
  targets?: CanonicalWeeklyGenerationInput["targets"];
  dietOverride?: string;
  correlationId?: string;
}

export interface CanonicalMealRerollInput extends CanonicalDayRegenerationInput {
  mealIndex: number;
  excludeItemId?: string;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

function localToday(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

/** Sunday is day 0 in the persisted meal-board convention. */
function sundayFor(dateISO: string): string {
  const date = new Date(`${dateISO}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return iso(date);
}

function addDays(dateISO: string, days: number): string {
  const date = new Date(`${dateISO}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return iso(date);
}

function candidateFrom(meal: any, context?: any) {
  const candidate: any = {
    name: meal.name,
    description: meal.description,
    category: meal.type ?? meal.mealType,
    ingredients: meal.ingredients,
    instructions: meal.steps ?? meal.instructions,
    nutrition: {
      calories: Number(meal.calories ?? meal.nutrition?.calories),
      protein: Number(meal.protein ?? meal.nutrition?.protein_g ?? meal.nutrition?.protein),
      carbs: Number(meal.carbs ?? meal.nutrition?.carbs_g ?? meal.nutrition?.carbs),
      fat: Number(meal.fat ?? meal.nutrition?.fat_g ?? meal.nutrition?.fat),
      starchyCarbs: Number(meal.starchyCarbs ?? 0),
    },
    // This describes the generated recipe's supplied structure; it does not
    // assert clinical or dietary compliance, which the validator must decide.
    evidence: {
      sourceType: "generated_recipe" as const,
      ingredientEvidence: "structured_generation" as const,
      preparationEvidence: "structured_generation" as const,
      nutritionEvidence: "structured_generation" as const,
      cuisine: meal.cuisine,
      dietaryIdentityCompliant: undefined,
    },
  };
  const conditions = (context?.safety?.healthConditions ?? []).map((v: any) => String(v).toLowerCase());
  const guardrailMeal = {
    name: String(meal.name ?? ""),
    ingredients: (meal.ingredients ?? []).map((i: any) => ({
      name: String(typeof i === "string" ? i : i.name ?? i.item ?? ""),
      quantity: String(i.quantity ?? i.amount ?? ""), unit: i.unit,
    })),
    instructions: meal.steps ?? meal.instructions,
    macros: candidate.nutrition,
  };
  const effectiveDiets = (context?.diet?.effective ?? [])
    .map((diet: unknown) => String(diet).trim())
    .filter(Boolean);
  if (effectiveDiets.length > 0) {
    try {
      const validatorDietByIdentity: Record<string, string> = {
        balanced: "general-nutrition",
        "general-nutrition": "general-nutrition",
        vegan: "vegan",
        vegetarian: "vegetarian",
        pescatarian: "pescatarian",
        carnivore: "carnivore",
        diabetic: "diabetic",
        glp1: "glp1",
        "anti-inflammatory": "anti-inflammatory",
        "liver-support": "liver-support",
        "kidney-disease": "kidney-disease",
        "heart-failure": "heart-failure",
        "liver-disease": "liver-disease",
        beachbody: "beachbody",
        performance: "performance",
      };
      const validatorDiets = effectiveDiets.map(
        (diet: string) =>
          validatorDietByIdentity[
            diet.toLowerCase().replace(/[_\s]+/g, "-")
          ],
      );
      candidate.evidence.dietaryIdentityCompliant = validatorDiets.some(
        (diet: string | undefined) => !diet,
      )
        ? undefined
        : validatorDiets.every((diet: string) =>
          validateMealForDiet(
            guardrailMeal,
            diet as any,
            undefined,
            meal.type === "snack",
          ).isValid,
        );
    } catch {
      // Unknown/failed validation remains uncertain and therefore fail-closed.
      candidate.evidence.dietaryIdentityCompliant = undefined;
    }
  }
  try {
    if (conditions.some((v: string) => v.includes("diabet"))) {
      candidate.evidence.diabetesCompliant = validateMealForDiet(guardrailMeal, "diabetic", undefined, meal.type === "snack").isValid;
    }
    if (conditions.some((v: string) => v.includes("glp 1") || v.includes("semaglutide") || v.includes("tirzepatide"))) {
      candidate.evidence.glp1Compliant = validateMealForDiet(guardrailMeal, "glp1", undefined, meal.type === "snack").isValid;
    }
  } catch {
    // A validator failure is deliberately represented as non-compliance.
    if (conditions.some((v: string) => v.includes("diabet"))) candidate.evidence.diabetesCompliant = false;
    if (conditions.some((v: string) => v.includes("glp 1") || v.includes("semaglutide") || v.includes("tirzepatide"))) candidate.evidence.glp1Compliant = false;
  }
  return candidate;
}

async function generateCanonicalDay(input: {
  userId: string; dateISO: string; dayIndex: number; mealsPerDay?: number;
  snacksPerDay?: number; targets?: CanonicalWeeklyGenerationInput["targets"];
  dietOverride?: string; correlationId?: string; excludeItemId?: string;
  context?: Awaited<ReturnType<typeof resolveHumanFoodContext>>;
  executionState?: ReturnType<typeof createHumanFoodRequestExecutionState>;
  protocolEnvelope?: Awaited<ReturnType<typeof loadWeeklyProtocolEnvelope>>;
}) {
  const protocolEnvelope = input.protocolEnvelope ?? await loadWeeklyProtocolEnvelope(input.userId);
  const context = input.context ?? await resolveHumanFoodContext({
    actorUserId: input.userId, subjectUserId: input.userId, creator: "weekly_meal_plan",
    dateISO: input.dateISO, excludeItemId: input.excludeItemId,
    dietOverride: input.dietOverride, correlationId: input.correlationId,
  });
  if (context.status === "blocked" || context.status === "review_required") {
    throw new WeeklyMealGenerationError("HUMAN_FOOD_CONTEXT_UNRESOLVED", `Food context for ${input.dateISO} is ${context.status}.`);
  }
  const source = await weeklyMealPlanningServiceA.generate({
    weeks: 1, mealsPerDay: input.mealsPerDay ?? 3, snacksPerDay: input.snacksPerDay ?? 0,
    targets: input.targets ?? (
      input.dietOverride === "diabetic" && context.nutrition
        ? {
            calories: context.nutrition.prescription.caloriesTarget,
            protein: context.nutrition.prescription.proteinTarget,
            carbs: context.nutrition.prescription.carbsTarget,
            fats: context.nutrition.prescription.fatTarget,
          }
        : { calories: 2000, protein: 140 }
    ),
    diet: context.diet.effective[0] ?? "balanced",
    medicalFlags: context.safety.healthConditions, userAllergens: context.safety.allergies,
    preferredFoods: context.foodsIEnjoy?.explicit.map((item) => item.displayLabel) ?? [],
    ...weeklySelectionPolicy(protocolEnvelope, input.dateISO),
  } as any);
  const meals = source.plan?.[0]?.days?.[input.dayIndex]?.meals;
  if (!Array.isArray(meals) || !meals.length) throw new WeeklyMealGenerationError("CANDIDATE_DAY_INCOMPLETE", `No meals generated for ${input.dateISO}.`);
  const execution = input.executionState ?? createHumanFoodRequestExecutionState();
  const weeklyMultiHub = await resolveWeeklyMultiHub(input.userId, protocolEnvelope);
  const validated = meals.map((meal: any) => {
    assertWeeklyMealProtocolSafe(meal, protocolEnvelope, input.dateISO, weeklyMultiHub);
    const validation = validateHumanFoodCandidate(candidateFrom(meal, context), context, { executionState: execution });
    if (validation.outcome !== "pass") {
      throw new WeeklyMealGenerationError(validation.outcome === "repairable" ? "CANDIDATE_REPAIR_REQUIRED" : "CANDIDATE_REJECTED",
        `Candidate for ${input.dateISO} failed final validation: ${validation.findings.map(f => f.code).join(", ")}.`);
    }
    return { ...meal, humanFoodValidation: validation };
  });
  return { day: { day: input.dayIndex, date: input.dateISO, meals: validated }, context, source };
}

/**
 * The sole weekly generator boundary. Candidate sources are deliberately kept
 * candidate-only: no source output is returned or persisted before this
 * service resolves a date-specific context and attaches final validation.
 */
export async function generateCanonicalWeeklyMealPlan(input: CanonicalWeeklyGenerationInput) {
  const weeks = Math.max(1, Math.min(4, input.weeks ?? 1));
  const mealsPerDay = Math.max(1, Math.min(3, input.mealsPerDay ?? 3));
  const snacksPerDay = Math.max(0, Math.min(3, input.snacksPerDay ?? 0));
  const targets = input.targets ?? { calories: 2000, protein: 140 };
  const timezone = await getUserTimezone(input.userId);
  const protocolEnvelope = await loadWeeklyProtocolEnvelope(input.userId);
  const startDate = input.startDateISO ? sundayFor(input.startDateISO) : sundayFor(localToday(timezone));
  const dates = Array.from({ length: weeks * 7 }, (_, index) => addDays(startDate, index));

  const contexts = await Promise.all(dates.map(async (dateISO) => {
    const context = await resolveHumanFoodContext({
      actorUserId: input.userId,
      subjectUserId: input.userId,
      creator: "weekly_meal_plan",
      dateISO,
      correlationId: input.correlationId,
      dietOverride: input.dietOverride,
    });
    if (context.status === "blocked" || context.status === "review_required") {
      throw new WeeklyMealGenerationError(
        "HUMAN_FOOD_CONTEXT_UNRESOLVED",
        `Food context for ${dateISO} is ${context.status}; no plan was generated.`,
      );
    }
    return context;
  }));

  const source = await weeklyMealPlanningServiceA.generate({
    weeks, mealsPerDay, snacksPerDay, targets,
    diet: contexts[0].diet.effective[0] ?? "balanced",
    medicalFlags: contexts[0].safety.healthConditions,
    userAllergens: contexts[0].safety.allergies,
    preferredFoods: contexts[0].foodsIEnjoy?.explicit.map((item) => item.displayLabel) ?? [],
    ...weeklySelectionPolicy(protocolEnvelope, dates[0]),
  } as any);
  const sourceWeeks = Array.isArray(source.plan) ? source.plan : (source.plan as any)?.weeks;
  if (!Array.isArray(sourceWeeks) || sourceWeeks.length !== weeks) {
    throw new WeeklyMealGenerationError("CANDIDATE_WEEK_INCOMPLETE", "Candidate source did not produce every requested week.");
  }

  const execution = createHumanFoodRequestExecutionState();
  const weeklyMultiHub = await resolveWeeklyMultiHub(input.userId, protocolEnvelope);
  const normalizedWeeks = sourceWeeks.map((week: any, weekIndex: number) => {
    if (!Array.isArray(week.days) || week.days.length !== 7) {
      throw new WeeklyMealGenerationError("CANDIDATE_WEEK_INCOMPLETE", "Candidate source did not produce seven days.");
    }
    const days = week.days.map((day: any, dayIndex: number) => {
      const context = contexts[weekIndex * 7 + dayIndex];
      if (!Array.isArray(day.meals) || !day.meals.length) {
        throw new WeeklyMealGenerationError("CANDIDATE_DAY_INCOMPLETE", `No meals generated for ${dates[weekIndex * 7 + dayIndex]}.`);
      }
      const meals = day.meals.map((meal: any) => {
        assertWeeklyMealProtocolSafe(meal, protocolEnvelope, dates[weekIndex * 7 + dayIndex], weeklyMultiHub);
        const validation = validateHumanFoodCandidate(candidateFrom(meal, context), context, { executionState: execution });
        if (validation.outcome !== "pass") {
          // A repair needs a materially different candidate source. Legacy
          // sources cannot safely transform/relabel this candidate, so fail
          // closed rather than persisting a purported repair.
          throw new WeeklyMealGenerationError(
            validation.outcome === "repairable" ? "CANDIDATE_REPAIR_REQUIRED" : "CANDIDATE_REJECTED",
            `Candidate for ${dates[weekIndex * 7 + dayIndex]} failed final validation: ${validation.findings.map(f => f.code).join(", ")}.`,
          );
        }
        return { ...meal, humanFoodValidation: validation };
      });
      return { ...day, day: dayIndex, date: dates[weekIndex * 7 + dayIndex], meals };
    });
    const mealGroups = days.map((day: any) => day.meals);
    const caps = enforceWeeklyCaps(mealGroups);
    const variety = meetsVariety(mealGroups);
    if (!caps.withinCaps || !variety.ok) {
      throw new WeeklyMealGenerationError("WEEK_VARIETY_OR_CAPS_FAILED", "Candidate week failed final variety or cap validation.");
    }
    return { ...week, week: weekIndex + 1, days };
  });

  return {
    plan: { weeks: normalizedWeeks, weekStartDate: startDate, timezone },
    meta: {
      ...source.meta,
      canonicalGenerator: "weekly-human-food.v2f",
      validationStatus: "pass",
      contextFingerprints: contexts.map(context => context.internalFingerprint),
      dates,
    },
  };
}

function canonicalDays(plan: any): any[] {
  const days = plan?.weeks?.[0]?.days ?? plan?.days;
  if (!Array.isArray(days) || days.length !== 7) {
    throw new WeeklyMealGenerationError("EXISTING_WEEK_INVALID", "The existing week cannot be safely regenerated.");
  }
  return days;
}

/** Replaces one day only; all other day objects retain their original identity. */
export async function regenerateCanonicalWeeklyDay(input: CanonicalDayRegenerationInput) {
  const oldDays = canonicalDays(input.existingPlan);
  if (!Number.isInteger(input.dayIndex) || input.dayIndex < 0 || input.dayIndex > 6) {
    throw new WeeklyMealGenerationError("DAY_INDEX_INVALID", "dayIndex must identify Sunday through Saturday.", 400);
  }
  const dateISO = oldDays[input.dayIndex]?.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO ?? "")) throw new WeeklyMealGenerationError("MEAL_DATE_UNRESOLVED", "The requested day has no user-local date.");
  const protocolEnvelope = await loadWeeklyProtocolEnvelope(input.userId);
  const generated = await generateCanonicalDay({
    userId: input.userId, dateISO, dayIndex: input.dayIndex,
    mealsPerDay: oldDays[input.dayIndex].meals?.length, targets: input.targets,
    dietOverride: input.dietOverride, correlationId: input.correlationId,
    protocolEnvelope,
  });
  const days = oldDays.slice();
  days[input.dayIndex] = generated.day;
  const plan = input.existingPlan?.weeks
    ? { ...input.existingPlan, weeks: [{ ...input.existingPlan.weeks[0], days }, ...input.existingPlan.weeks.slice(1)] }
    : { ...input.existingPlan, days };
  return { plan, meta: { operation: "day_regeneration", dayIndex: input.dayIndex, contextFingerprint: generated.context.internalFingerprint } };
}

/**
 * Replaces exactly one slot. The old reservation is excluded when resolving
 * the replacement date so planned allocation is not double counted.
 */
export async function rerollCanonicalWeeklyMeal(input: CanonicalMealRerollInput) {
  const oldDays = canonicalDays(input.existingPlan);
  const oldDay = oldDays[input.dayIndex];
  if (!oldDay || !Array.isArray(oldDay.meals) || !oldDay.meals[input.mealIndex]) {
    throw new WeeklyMealGenerationError("MEAL_SLOT_INVALID", "The requested meal slot does not exist.", 400);
  }
  const dateISO = oldDay.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO ?? "")) {
    throw new WeeklyMealGenerationError("MEAL_DATE_UNRESOLVED", "The requested meal has no user-local date.");
  }
  const context = await resolveHumanFoodContext({
    actorUserId: input.userId, subjectUserId: input.userId, creator: "weekly_meal_plan",
    dateISO, excludeItemId: input.excludeItemId ?? oldDay.meals[input.mealIndex].id,
    dietOverride: input.dietOverride, correlationId: input.correlationId,
  });
  if (context.status === "blocked" || context.status === "review_required") {
    throw new WeeklyMealGenerationError("HUMAN_FOOD_CONTEXT_UNRESOLVED", `Food context for ${dateISO} is ${context.status}.`);
  }
  const protocolEnvelope = await loadWeeklyProtocolEnvelope(input.userId);
  const oldSignature = `${oldDay.meals[input.mealIndex].name}|${JSON.stringify(oldDay.meals[input.mealIndex].ingredients ?? [])}`;
  const executionState = createHumanFoodRequestExecutionState();
  let replacement: any;
  let validation: any;
  // Exactly two source candidates at most. The immutable context and request
  // execution state are intentionally reused for both attempts.
  for (let attempt = 0; attempt < 2; attempt++) {
    const source = await weeklyMealPlanningServiceA.generate({
      weeks: 1, mealsPerDay: Math.max(3, oldDay.meals.length), snacksPerDay: 0,
      targets: input.targets ?? { calories: 2000, protein: 140 },
      diet: context.diet.effective[0] ?? "balanced",
      medicalFlags: context.safety.healthConditions, userAllergens: context.safety.allergies,
      preferredFoods: context.foodsIEnjoy?.explicit.map((item) => item.displayLabel) ?? [],
      ...weeklySelectionPolicy(protocolEnvelope, dateISO),
    } as any);
    const candidate = source.plan?.[0]?.days?.[input.dayIndex]?.meals?.[input.mealIndex];
    if (!candidate) throw new WeeklyMealGenerationError("REROLL_CANDIDATE_MISSING", "No replacement candidate was generated.");
    assertWeeklyMealProtocolSafe(candidate, protocolEnvelope, dateISO);
    const duplicate = oldSignature === `${candidate.name}|${JSON.stringify(candidate.ingredients ?? [])}`;
    const result = duplicate ? null : validateHumanFoodCandidate(candidateFrom(candidate, context), context, { executionState });
    if (!duplicate && result?.outcome === "pass") { replacement = candidate; validation = result; break; }
    // blocked/review-required are terminal; only duplicate/repairable gets one alternate.
    if (!duplicate && result && result.outcome !== "repairable") {
      throw new WeeklyMealGenerationError("CANDIDATE_REJECTED", `Replacement failed final validation: ${result.findings.map(f => f.code).join(", ")}.`);
    }
    if (attempt === 1) {
      throw new WeeklyMealGenerationError(duplicate ? "REROLL_NOT_MATERIALLY_DIFFERENT" : "CANDIDATE_REPAIR_REQUIRED",
        duplicate ? "Candidate source repeated the existing meal." : "Alternate replacement requires repair.");
    }
  }
  const meals = oldDay.meals.slice();
  meals[input.mealIndex] = { ...replacement, humanFoodValidation: validation };
  const days = oldDays.slice();
  days[input.dayIndex] = { ...oldDay, meals };
  const plan = input.existingPlan?.weeks
    ? { ...input.existingPlan, weeks: [{ ...input.existingPlan.weeks[0], days }, ...input.existingPlan.weeks.slice(1)] }
    : { ...input.existingPlan, days };
  return { plan, meta: { operation: "meal_reroll", dayIndex: input.dayIndex, mealIndex: input.mealIndex, contextFingerprint: context.internalFingerprint } };
}