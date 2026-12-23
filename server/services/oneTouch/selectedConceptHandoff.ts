import type { OneTouchDirection, OneTouchCreator } from "@shared/oneTouch";
import type { HumanFoodContext } from "@shared/humanFoodContext";
import type { HumanFoodCandidate } from "@shared/humanFoodValidation";
import { generateCravingMealOptions, type UnifiedMeal } from "../unifiedMealPipeline";
import { enforceFinalCreatorCandidates } from "../humanFoodContext/enforceFinalCreatorCandidates";
import { validateHumanFoodCandidate } from "../humanFoodContext/finalValidation";
import { validateHumanFoodResult } from "../humanFoodContext/validateHumanFoodResult";
import { toPerServingNutrition } from "../humanFoodContext/servingNutrition";
import { buildCreatorHumanFoodPrompt } from "../humanFoodContext/adapters";
import { enforceBeforeGenerate, filterMealsByProtocol, scanGeneratedOutput } from "../protocolEnvelope";
import { resolveMultiHubCoupling, validateMealForActiveHubs, type ResolvedHubEntry } from "../hubCoupling";
import { validateDishConcept, validateOneTouchDirectionSafety } from "./directions";
import { missingSelectedIngredientPositions } from "./selectedIngredientEvidence";
import { validateDishIdentity } from "../dishAdaptation/dishIdentityValidator";
import { buildGuardrailContext, getDishAdaptationDirective } from "../dishAdaptation/dishAdaptationLayer";
import { enforceSafetyProfile } from "../safetyProfileService";
import { buildAllergenAdaptPromptBlock, getRequestedDishExemptTerms } from "../allergyGuardrails";
import { validateMealForDiet } from "../guardrails";
import { validateDiabeticMeal } from "../guardrails/validators/diabeticValidator";
import { scaleIngredientQuantity } from "../servingScaling";
import type { GLP1GlobalContext } from "../glp1/resolveGLP1GlobalContext";
import type { DiabetesGenerationAttempt } from "../diabetesGenerationSnapshot";
import type { DishAdaptationDirective } from "../dishAdaptation/types";

type Envelope = Parameters<typeof scanGeneratedOutput>[1];

export interface SelectedConceptHandoff {
  actorUserId: string;
  creator: OneTouchCreator;
  concept: OneTouchDirection;
  servings: number;
  cuisine: string | null;
  context: HumanFoodContext;
  envelope: Envelope;
  glp1: GLP1GlobalContext;
  /** Server-resolved generation authority; only present for a confirmed personal diabetes context. */
  diabetesAttempt?: DiabetesGenerationAttempt;
  /** Profile styles replaced by a server-validated, request-scoped Builder diet. */
  overriddenDietaryIdentities: string[];
  /** Optional pre-resolved simultaneous clinical hubs (resolved server-side when omitted). */
  multiHubCouplings?: ResolvedHubEntry[];
}

export type SelectedConceptResult =
  | { ok: true; meal: Record<string, unknown> }
  | { ok: false; code: "concept_rejected" | "generation_failed" | "identity_mismatch" | "final_validation_rejected"; retryable?: boolean; reasonCode?: "abstract_primary_ingredient" };

/**
 * Menu owns the choice, not the recipe engine. This is an account-only,
 * server-authorized handoff to the manual Creators' variety generator and
 * bounded final-candidate enforcement. Never accept a client-provided dish.
 */
export async function completeSelectedConcept(input: SelectedConceptHandoff): Promise<SelectedConceptResult> {
  const { concept, context, envelope } = input;
  const { diabetesAttempt } = input;
  if (input.creator === "create_a_dish" &&
      validateDishConcept(concept).includes("culinary_shape:abstract_primary_ingredient")) {
    return { ok: false, code: "concept_rejected", reasonCode: "abstract_primary_ingredient" };
  }
  // The Menu can offer ideas with non-blocking preference gaps. Selection must
  // accept the same authority state; clinical/protocol and final recipe gates
  // still run against the freshly resolved context.
  const conceptForSafety = concept.validationDescription
    ? { ...concept, description: concept.validationDescription }
    : concept;
  if (!["resolved", "resolved_with_gaps"].includes(context.status) ||
      context.subjectUserId !== input.actorUserId ||
      concept.occasion !== (input.creator === "craving_creator" ? "snack" : "lunch") ||
      (input.creator === "create_a_dish" && validateDishConcept(concept).length > 0) ||
      validateOneTouchDirectionSafety(conceptForSafety, context, envelope, input.cuisine).length) {
    return { ok: false, code: "concept_rejected" };
  }
  if ((envelope.hasDiabetes && !diabetesAttempt) ||
      (!envelope.hasDiabetes && diabetesAttempt) ||
      (input.glp1.isActive && !input.glp1.resolvedTargets)) {
    return { ok: false, code: "final_validation_rejected" };
  }
  const diabetesAuthorityRequired = context.safety.healthConditions.some((condition) => /diabet/i.test(condition)) ||
    context.diet.effective.some((diet) => diet.toLowerCase() === "diabetic") ||
    (envelope.dietaryIdentity ?? []).some((diet) => diet.toLowerCase() === "diabetic");
  if (diabetesAuthorityRequired && !diabetesAttempt) {
    return { ok: false, code: "final_validation_rejected" };
  }
  if (diabetesAttempt && diabetesAttempt.subjectId !== input.actorUserId) {
    return { ok: false, code: "final_validation_rejected" };
  }
  const hasClinicalDirectives =
    context.safety.healthConditions.length > 0 ||
    envelope.medicalHardLimits.length > 0 ||
    (envelope.resolvedProtocolIds?.length ?? 0) > 0;
  const safety = await enforceSafetyProfile(input.actorUserId,
    { kind: "food_intent", requestedDish: concept.title, explicitIngredients: concept.primaryIngredients,
      cuisine: concept.cuisine, preparationMethod: concept.preparationMethod },
    "menu-selected-concept", {
      safetyMode: "STRICT",
      ignoredDietaryRestrictions: input.overriddenDietaryIdentities,
    });
  if (safety.result !== "SAFE") return { ok: false, code: "concept_rejected" };
  // Only exempt a requested cultural dish label, never a named allergen or
  // derivative. The finished ingredients and instructions remain fully scanned.
  const exemptDishNameTerms = new Set(
    getRequestedDishExemptTerms(concept.title, envelope.allergies).map(term => term.toLowerCase()),
  );
  const directive = await getDishAdaptationDirective(
    concept.title,
    buildGuardrailContext({
      dietaryIdentity: context.diet.effective,
      glp1Active: input.glp1.isActive,
      allergies: envelope.allergies,
      overriddenAllergens: [],
    }),
    "first_pass",
  );
  // A selected server-owned concept already supplies its physical form. Do
  // not lose that promise when DAL is unavailable or decomposes it broadly.
  // Existing authorized DAL adaptations and all safety directives remain.
  const identityDirective: DishAdaptationDirective = {
    identityAnchor: concept.title,
    definingComponents: [],
    adaptableComponents: [],
    conflicts: [],
    adaptationBlock: "",
    ...directive,
    dishForm: concept.culinaryIdentity.dishForm,
  };

  // The title is classification input; concept text is culinary data, never an
  // authorization source. The generator resolves the account profile again.
  const generationInput = [
    concept.title,
    `Selected dish: ${concept.title}. Culinary form: ${concept.culinaryIdentity.dishForm}.`,
    `Defining ingredients: ${concept.primaryIngredients.join(", ")}.`,
    `Preparation: ${concept.preparationMethod}. Cuisine: ${concept.cuisine}.`,
    concept.description,
    // Reuse the generator's existing fixed-intent branch, not its generic
    // protein/preparation/form variations. This applies only to Menu handoffs.
    "[CREATE A DISH — HARD CULINARY INTENT]",
    "SELECTED MENU COMMITMENT: These requirements override generic variety instructions and examples.",
    `Every candidate must remain ${concept.title}, in the ${concept.culinaryIdentity.dishForm} form, prepared using ${concept.preparationMethod}.`,
    `Every candidate must list all advertised ingredients as structured ingredients: ${concept.primaryIngredients.join(", ")}.`,
    "Do not omit or silently substitute advertised ingredients, change the protein/cut, preparation method, or physical form.",
    "Vary only unpromised details such as compatible seasoning intensity, sauce proportions, and unconstrained garnishes.",
    "All allergy, avoidance, dietary and clinical protections take precedence. If this commitment cannot be completed safely under existing authorized adaptations, return no candidates rather than force an unsafe ingredient or invent permission to substitute.",
    buildCreatorHumanFoodPrompt(input.creator, context),
    enforceBeforeGenerate(envelope, { generatorName: "menu-selected-concept" }).combined,
    buildAllergenAdaptPromptBlock(envelope.allergies, concept.title),
  ].join("\n");
  const diet = context.diet.effective;
  const cuisine = input.cuisine ?? (context.flavor.cuisine.available ? context.flavor.cuisine.value : concept.cuisine);
  const targets = input.glp1.isActive ? input.glp1.resolvedTargets ?? undefined : undefined;
  const glucoseState = diabetesAttempt?.context.latestGlucose?.state;
  const generate = (prompt: string) => generateCravingMealOptions(
    prompt, concept.occasion, input.actorUserId, diet, [], false, "auto",
    cuisine ?? undefined, targets, undefined, directive, false,
    undefined, undefined, input.overriddenDietaryIdentities,
    concept.title, undefined, undefined, diabetesAttempt,
    undefined, { singleOption: true, preloadedEnvelope: envelope },
  );
  const matches = (meal: UnifiedMeal): boolean => {
    const identity = validateDishIdentity(concept.title, meal, identityDirective);
    if (!identity.passed || identity.catastrophicDeviation) return false;
    return missingSelectedIngredientPositions(
      concept.primaryIngredients, meal.ingredients.map(ingredient => ingredient.name),
    ).length === 0;
  };
  const identityMatchesWithDiagnostics = (meals: UnifiedMeal[], phase: "initial" | "repair") => {
    if (!meals.length) {
      console.warn("[CreatorMenu] identity candidates unavailable", {
        phase, reason: "empty_upstream_candidates", candidateCount: 0,
      });
    }
    return meals.filter((meal, candidateIndex) => {
      const identity = validateDishIdentity(concept.title, meal, identityDirective);
      const missingIngredientIndices = missingSelectedIngredientPositions(
        concept.primaryIngredients, meal.ingredients.map(ingredient => ingredient.name),
      );
      const identityFailed = !identity.passed || identity.catastrophicDeviation;
      const ingredientsFailed = missingIngredientIndices.length > 0;
      const accepted = !identityFailed && !ingredientsFailed;
      if (!accepted) {
        // No recipe contents, user identifier, allergy, or health information.
        // An evidence miss is not proof that the food was absent: unreviewed
        // equivalent wording must remain unresolved, not silently accepted.
        console.warn("[CreatorMenu] identity candidate rejected", {
          reason: identityFailed && ingredientsFailed ? "combined_identity_failure"
            : ingredientsFailed ? "ingredient_evidence_failure"
            : identity.formMismatch ? "dish_form_failure" : "dish_identity_failure",
          phase, candidateIndex, semanticIdentityFailed: !identity.passed,
          formMismatch: identity.formMismatch,
          catastrophicDeviation: identity.catastrophicDeviation,
          missingIngredientPositions: missingIngredientIndices,
        });
      }
      return accepted;
    });
  };
  const nutrition = (meal: UnifiedMeal) => ({
    calories: meal.calories, protein: meal.protein, carbs: meal.carbs ?? undefined,
    fat: meal.fat, starchyCarbs: meal.starchyCarbs,
  });
  const candidate = (meal: UnifiedMeal): HumanFoodCandidate => {
    const protocol = scanGeneratedOutput(meal, envelope, { generatorName: "menu-selected-final", exemptDishNameTerms });
    const diabetes = diabetesAttempt
      ? validateDiabeticMeal({
          name: meal.name, description: meal.description, ingredients: meal.ingredients,
          instructions: meal.instructions, macros: nutrition(meal),
        }, { glucoseState }).isValid
      : undefined;
    const glp1 = input.glp1.isActive && input.glp1.resolvedTargets
      ? validateMealForDiet({
          name: meal.name, ingredients: meal.ingredients,
          instructions: meal.instructions, macros: nutrition(meal),
        }, "glp1", undefined, concept.occasion === "snack", input.glp1.resolvedTargets).isValid
      : undefined;
    return {
      ...meal, category: concept.occasion,
      nutrition: nutrition(meal),
      evidence: {
        ...meal.evidence, sourceType: "generated_recipe",
        ingredientEvidence: "structured_generation",
        preparationEvidence: "structured_generation",
        nutritionEvidence: "structured_generation",
        dietaryIdentityCompliant: protocol.passed,
        clinicalDirectivesCompliant: hasClinicalDirectives
          ? protocol.passed
          : undefined,
        diabetesCompliant: diabetes, glp1Compliant: glp1,
      },
    };
  };
  const activeMultiHubCouplings: ResolvedHubEntry[] =
    input.multiHubCouplings ??
    (await resolveMultiHubCoupling({
      userId: input.actorUserId,
      mealType: concept.occasion,
      envelope,
      diabetesAttempt,
    })).couplings;

  const safe = (meal: UnifiedMeal) => {
    if (!matches(meal) ||
        !Number.isFinite(meal.calories) || !Number.isFinite(meal.protein) ||
        !Number.isFinite(meal.carbs) || !Number.isFinite(meal.fat)) return false;
    if (activeMultiHubCouplings.length > 0 && !validateMealForActiveHubs(meal, activeMultiHubCouplings).isValid) {
      return false;
    }
    const assessed = candidate(meal);
    if ((envelope.hasDiabetes && assessed.evidence?.diabetesCompliant !== true) ||
        (input.glp1.isActive && assessed.evidence?.glp1Compliant !== true)) return false;
    const food = validateHumanFoodResult(assessed, context);
    if (food.violations.some((violation) => !violation.startsWith("projected_"))) return false;
    return filterMealsByProtocol([meal], envelope, {
      generatorName: "menu-selected-concept",
      exemptDishNameTerms,
      dishIdentity: { requestedDish: concept.title, directive: identityDirective },
    }).length === 1;
  };
  const validate = (meal: UnifiedMeal) =>
    validateHumanFoodCandidate(candidate(meal), context, {
      requestedDish: concept.title, requestedCategory: concept.occasion,
    });

  let generated: UnifiedMeal[];
  try {
    generated = await generate(generationInput);
  } catch {
    return { ok: false, code: "generation_failed", retryable: true };
  }
  let identityMatches = identityMatchesWithDiagnostics(generated, "initial");
  if (!identityMatches.length) {
    // The manual variety generator may offer recognizable variants while
    // omitting a defining ingredient from the selected Menu concept. Ask for
    // one targeted correction, then apply the exact same identity and safety
    // gates; never turn an unrelated fallback into the chosen card.
    try {
      identityMatches = (await generate(
        `${generationInput}\n\n[SELECTED DISH IDENTITY REPAIR — ONE ATTEMPT ONLY]\n` +
        `Make ${concept.title} in the selected ${concept.culinaryIdentity.dishForm} form. ` +
        `List every defining ingredient by name as a separate structured ingredient: ${concept.primaryIngredients.join(", ")}. ` +
        "Preserve all allergies, avoidances, dietary and clinical restrictions. " +
        "If any defining ingredient cannot be used safely, do not substitute an unrelated dish.",
      ));
      identityMatches = identityMatchesWithDiagnostics(identityMatches, "repair");
    } catch {
      return { ok: false, code: "generation_failed", retryable: true };
    }
  }
  if (!identityMatches.length) return { ok: false, code: "identity_mismatch" };
  const matching = identityMatches.filter(safe);
  if (!matching.length) return { ok: false, code: "final_validation_rejected" };
  const final = await enforceFinalCreatorCandidates({
    candidates: matching,
    validate,
    repair: async (instructions) => {
      try {
        return (await generate(
          `${generationInput}\nRepair this selected dish while preserving its defining ingredients: ${instructions.join(" ")}`,
        )).filter(safe);
      } catch {
        return [];
      }
    },
  });
  const selected = final.accepted.find((meal) => safe(meal) && validate(meal).outcome === "pass");
  if (!selected) return { ok: false, code: "final_validation_rejected" };

  // Mirror the manual Creator contract: total-recipe nutrition and quantities
  // for the requested serving count, with per-serving final revalidation.
  const ingredients: UnifiedMeal["ingredients"] = [];
  for (const ingredient of selected.ingredients) {
    const quantity = scaleIngredientQuantity(ingredient.quantity, input.servings);
    if (typeof quantity !== "string" || !quantity.trim() || !Number.isFinite(Number(quantity))) {
      return { ok: false, code: "final_validation_rejected" };
    }
    ingredients.push({ ...ingredient, quantity });
  }
  const meal = {
    ...selected, ingredients,
    ...(diabetesAttempt ? { diabeticMemory: diabetesAttempt.snapshot } : {}),
    calories: selected.calories * input.servings,
    protein: selected.protein * input.servings,
    carbs: selected.carbs! * input.servings,
    fat: selected.fat * input.servings,
    ...(selected.starchyCarbs != null ? { starchyCarbs: selected.starchyCarbs * input.servings } : {}),
    ...(selected.fibrousCarbs != null ? { fibrousCarbs: selected.fibrousCarbs * input.servings } : {}),
    nutrition: {
      calories: selected.calories * input.servings,
      protein: selected.protein * input.servings,
      carbs: selected.carbs! * input.servings,
      fat: selected.fat * input.servings,
      ...(selected.starchyCarbs != null ? { starchyCarbs: selected.starchyCarbs * input.servings } : {}),
    },
    servingSize: `${input.servings} ${input.servings === 1 ? "serving" : "servings"}`,
    nutritionSource: "model_estimate" as const,
  };
  const perServing = toPerServingNutrition(meal, input.servings);
  const returnedCandidate = candidate({
    ...selected, ingredients,
    calories: Number(perServing.calories),
    protein: Number(perServing.protein),
    carbs: Number(perServing.carbs),
    fat: Number(perServing.fat),
    ...(perServing.starchyCarbs != null ? { starchyCarbs: Number(perServing.starchyCarbs) } : {}),
  });
  const finalHubMeal = {
    ...selected,
    ingredients,
    instructions: meal.instructions,
    calories: Number(perServing.calories),
    protein: Number(perServing.protein),
    carbs: Number(perServing.carbs),
    fat: Number(perServing.fat),
  } as UnifiedMeal;
  if (!matches({ ...selected, ingredients }) ||
      (activeMultiHubCouplings.length > 0 && !validateMealForActiveHubs(finalHubMeal, activeMultiHubCouplings).isValid) ||
      !validateHumanFoodResult(returnedCandidate, context).valid ||
       !scanGeneratedOutput(meal, envelope, { generatorName: "menu-selected-final", exemptDishNameTerms }).passed ||
      validateHumanFoodCandidate(returnedCandidate, context, {
        requestedDish: concept.title, requestedCategory: concept.occasion,
      }).outcome !== "pass") {
    return { ok: false, code: "final_validation_rejected" };
  }
  // Return the validated meal card immediately without blocking on synchronous
  // image generation; the client hydrates the image asynchronously in parallel
  // (matching manual Create a Dish). Preserve any already-present imageUrl.
  return { ok: true, meal };
}