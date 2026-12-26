import { validateIngredientSpecifications } from "../../../shared/ingredientSpecificationStandard";
import { resolveRequestLanguagePreference } from "../../utils/languageInstruction";
import { currentGLP1AuthorityEnabled } from "../glp1/currentMealAuthority";
import { optionalAntiInflammatoryViolations } from "../healthProtocols/antiInflammatorySupportValidation";
import type { HumanFoodContext, HumanFoodMacroGoalOptions } from "../../../shared/humanFoodContext";
import {
  HUMAN_FOOD_VALIDATOR_VERSION,
  type HumanFoodCandidate,
  type HumanFoodFinalValidationResult,
  type HumanFoodRequirementKey,
  type HumanFoodRequirementProof,
  type HumanFoodValidationFinding,
  type HumanFoodValidationOutcome,
} from "../../../shared/humanFoodValidation";
import { validateDishIdentity } from "../dishAdaptation/dishIdentityValidator";
import type { DishAdaptationDirective } from "../dishAdaptation/types";
import {
  buildForbiddenTermsFromAllergens,
  canonicalAllergenKey,
  getRequestedDishExemptTerms,
  scanMealsForAllergenViolations,
} from "../allergyGuardrails";
import { evaluateWholeFoodCandidate } from "../wholeFoodStandard";
import { assessLowCarbRecipeCompatibility, type ContextualSourceDecision } from "../foodAdaptation/lowCarbPolicy";
import { assessLowCarbRecipeRelease } from "../oneTouch/lowCarbRecipeRelease";
import { validateGlycemicProduce } from "../glycemicProduceValidator";
import {
  maskNonAnimalDietaryCompounds,
  maskPlantAnalogues,
  structuredIngredientText,
} from "@shared/semanticDietaryIngredients";
import {
  buildHumanFoodRepairInstructions,
  humanFoodCandidateSignature,
  recordRejectedHumanFoodCandidate,
  type HumanFoodRequestExecutionState,
} from "./requestExecutionState";

export interface HumanFoodFinalValidationOptions extends HumanFoodMacroGoalOptions {
  /** Internal integration option for generated recipes. */
  enforceIngredientSpecifications?: boolean;
  preferredLanguage?: string | null;
  requestedDish?: string;
  requestedCategory?: string;
  dishDirective?: DishAdaptationDirective | null;
  executionState?: HumanFoodRequestExecutionState;
  practicalWholeFoodAlternativeAvailable?: boolean;
  /** Menu-only opt-in. Legacy callers retain their existing evidence interpretation. */
  evidenceMode?: "legacy" | "exact";
  /** Request-scoped Menu evidence for this exact returned recipe, never a client claim. */
  contextualSourceDecisions?: readonly ContextualSourceDecision[];
  /** Server-only generic Menu contract. Never supplies positive Low Carb proof. */
  genericRecipeLowCarbRelease?: boolean;
}

const OUTCOME_RANK: Record<HumanFoodValidationOutcome, number> = {
  pass: 0,
  repairable: 1,
  review_required: 2,
  blocked: 3,
};

const DIET_BLOCKS: Record<string, string[]> = {
  vegan: ["beef", "pork", "chicken", "turkey", "fish", "shrimp", "shellfish", "egg", "milk", "cheese", "butter", "cream", "honey"],
  vegetarian: ["beef", "pork", "chicken", "turkey", "fish", "shrimp", "shellfish"],
  pescatarian: ["beef", "pork", "chicken", "turkey"],
  "dairy free": ["milk", "cheese", "butter", "cream", "ghee", "whey", "casein"],
  "gluten free": ["wheat", "barley", "rye", "malt", "regular soy sauce"],
};

const DIETS_REQUIRING_STRUCTURED_EVIDENCE = new Set([
  "balanced",
  "keto",
  "low carb",
  "low fat",
  "mediterranean",
  "paleo",
  "carnivore",
  // Canonical meal-builder protocols. These are supported only when the
  // generator supplies positive structured evidence from its protocol scan.
  "anti inflammatory",
  "oncology support",
  "liver support",
  "kidney disease",
  "heart failure",
  "liver disease",
  "diabetic",
  "glp1",
  "beachbody",
  "performance",
  "general nutrition",
  "procare",
]);

const UNRESTRICTED_DIETARY_IDENTITIES = new Set(["omnivore"]);

function normalize(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/[_-]/g, " ").replace(/\s+/g, " ").trim();
}

const STRICT_DIET_SOURCES: Record<string, HumanFoodRequirementProof["source"]> = {
  vegan: "ingredient_classifier",
  vegetarian: "ingredient_classifier",
  pescatarian: "ingredient_classifier",
  carnivore: "ingredient_classifier",
  "low carb": "program_rule_pack",
  diabetic: "diabetes_authority",
  glp1: "glp1_authority",
};

function exactEvidenceResult(
  evidence: HumanFoodCandidate["evidence"],
  key: HumanFoodRequirementKey,
  expectedSource: HumanFoodRequirementProof["source"] | undefined,
): "pass" | "fail" | "review_required" {
  const proof = evidence?.requirementEvidence?.[key];
  // A keyed claim is not sufficient if its producer lacks authority for that
  // requirement. Unsupported identities stay unsupported even if a caller
  // supplies a purported PASS from a prompt or unrelated protocol scan.
  if (!proof || !expectedSource || proof.source !== expectedSource) return "review_required";
  if (expectedSource === "ingredient_classifier" && proof.nutritionBasis !== "not_applicable") {
    return "review_required";
  }
  if (expectedSource === "diabetes_authority" || expectedSource === "glp1_authority") {
    if (proof.nutritionBasis !== "model_estimate" && proof.nutritionBasis !== "verified") {
      return "review_required";
    }
  }
  return proof.status;
}

function addExactEvidenceFinding(
  findings: HumanFoodValidationFinding[],
  key: HumanFoodRequirementKey,
  label: string,
  dimension: "dietary_identity" | "clinical",
  status: "pass" | "fail" | "review_required",
): void {
  if (status === "pass") return;
  add(findings, {
    dimension,
    outcome: status === "fail" ? "blocked" : "review_required",
    code: status === "fail" ? `requirement_noncompliant:${key}` : `requirement_evidence_required:${key}`,
    message: `${label} requires evidence from its own authoritative check.`,
    assurance: "structured_evidence",
  });
}

function candidateText(candidate: HumanFoodCandidate): string {
  const ingredients = candidate.ingredients ?? [];
  const instructions = Array.isArray(candidate.instructions)
    ? candidate.instructions
    : [candidate.instructions ?? ""];
  return normalize([
    candidate.name,
    candidate.description,
    ...ingredients.flatMap((item) =>
      typeof item === "string" ? [item] : [item.name, item.item].filter(Boolean),
    ),
    ...instructions,
    ...(candidate.ingredientLabel ?? []),
  ].join(" | "));
}

function hasTerm(text: string, term: string): boolean {
  const normalized = normalize(term);
  if (normalized.length < 3) return false;
  return new RegExp(`(^|[^a-z0-9])${normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(text);
}

function hasExactAuthorization(
  context: HumanFoodContext,
  dimension: "dietary_identity" | "avoidance",
  ruleCode: string,
  matchedTerm: string,
): boolean {
  const normalizedRule = normalize(ruleCode);
  const normalizedTerm = normalize(matchedTerm);
  return context.authorization?.status === "authorized" &&
    context.authorization.waivers.some((waiver) =>
      waiver.dimension === dimension &&
      normalize(waiver.ruleCode) === normalizedRule &&
      normalize(waiver.matchedTerm) === normalizedTerm,
    );
}

function hasAuthorizedDietaryRequest(
  context: HumanFoodContext,
  ruleCode: string,
  candidateText: string,
): boolean {
  const normalizedRule = normalize(ruleCode);
  return context.authorization?.status === "authorized" &&
    context.authorization.waivers.some((waiver) =>
      waiver.dimension === "dietary_identity" &&
      normalize(waiver.ruleCode) === normalizedRule &&
      hasTerm(candidateText, waiver.matchedTerm),
    );
}

function add(
  findings: HumanFoodValidationFinding[],
  finding: HumanFoodValidationFinding,
): void {
  if (!findings.some((item) => item.code === finding.code)) findings.push(finding);
}

function preferenceMismatch(
  findings: HumanFoodValidationFinding[],
  dimension: "cuisine" | "flavor",
  code: string,
  expected: { available: boolean; value: string | null; source?: string },
  actual: string | undefined,
  label: string,
): void {
  if (!expected.available || !expected.value) return;
  // Profile culinary values personalize generation but are not requirements
  // for this individual dish. Only explicit current-request authority may
  // reject a candidate or produce a bounded-repair instruction.
  if (expected.source !== "request") return;
  if (!actual) {
    add(findings, {
      dimension,
      outcome: "review_required",
      code: `${code}_evidence_missing`,
      message: `${label} alignment cannot be verified from structured evidence.`,
      assurance: "structured_evidence",
    });
  } else if (normalize(actual) !== normalize(expected.value)) {
    add(findings, {
      dimension,
      outcome: "repairable",
      code: `${code}_mismatch`,
      message: `${label} does not match the authoritative request.`,
      assurance: "structured_evidence",
      repairHint: `Keep ${label.toLowerCase()} aligned to "${expected.value}".`,
    });
  }
}

export function validateHumanFoodCandidate(
  candidate: HumanFoodCandidate,
  context: HumanFoodContext,
  options: HumanFoodFinalValidationOptions = {},
): HumanFoodFinalValidationResult {
  const findings: HumanFoodValidationFinding[] = [];
  const text = candidateText(candidate);
  const evidence = candidate.evidence ?? {};

  if (
    options.enforceIngredientSpecifications &&
    evidence.sourceType === "generated_recipe"
  ) {
    const language =
      resolveRequestLanguagePreference(options.preferredLanguage) === "es"
        ? "es" : "en";

    const ingredients = (candidate.ingredients ?? []).map((item) =>
      typeof item === "string"
        ? { name: item }
        : {
            name: item.name?.trim() || item.item || "",
            quantity: item.quantity,
            amount: item.amount,
            unit: item.unit,
            notes: item.notes,
            preparationNote: item.preparationNote,
          }
    );

    for (const finding of validateIngredientSpecifications(ingredients, {
      sourceType: "generated_recipe",
      pediatric: context.creator === "my_perfect_beginning",
      language,
    })) {
      add(findings, {
        dimension: "nutrition",
        outcome: "repairable",
        code: `ingredient_specification:${finding.code}`,
        message: finding.repairHint,
        assurance: "deterministic",
        matchedTerms: [finding.ingredientName],
        repairHint: finding.repairHint,
      });
    }
  }


  if (!candidate.ingredients?.length) {
    add(findings, {
      dimension: "provenance", outcome: "review_required", code: "ingredients_missing",
      message: "Ingredients are required for final validation.", assurance: "structured_evidence",
    });
  }
  // Ingredient-level safety scanners consume top-level names. A compound
  // recipe must expose every component there as well; otherwise a hidden
  // allergen or avoidance could escape the normal safety checks.
  const topLevelNames = new Set((candidate.ingredients ?? [])
    .map((item) => normalize(typeof item === "string" ? item : item.name ?? item.item))
    .filter(Boolean));
  if ((candidate.ingredients ?? []).some((item) =>
    typeof item !== "string" && item.components?.some((component) =>
      !component.name || !topLevelNames.has(normalize(component.name)) ||
      Boolean((component as { components?: unknown }).components)
    )
  )) {
    add(findings, {
      dimension: "provenance", outcome: "blocked", code: "compound_ingredients_not_exposed",
      message: "Every compound ingredient component must be listed separately for food safety checks.",
      assurance: "structured_evidence",
    });
  }

  for (const message of optionalAntiInflammatoryViolations(candidate, (context.safety.antiInflammatoryAuthorityActive ?? context.safety.personalAntiInflammatorySupport) === true)) {
    add(findings, {
      dimension: "whole_food", outcome: "repairable", code: "anti_inflammatory_support",
      message, assurance: "deterministic",
    });
  }

  for (const allergy of context.safety.allergies) {
    const canonicalAllergy = canonicalAllergenKey(allergy);
    const exemptTerms = new Set<string>(
      getRequestedDishExemptTerms(options.requestedDish ?? "", [canonicalAllergy])
        .map((term) => term.toLowerCase()),
    );
    const scanCandidate = {
      ...candidate,
      ingredients: (candidate.ingredients ?? []).flatMap((ingredient) =>
        typeof ingredient === "string"
          ? [ingredient]
          : [ingredient.name, ingredient.item].filter((value): value is string => Boolean(value)),
      ),
    };
    const scan = scanMealsForAllergenViolations([scanCandidate], [canonicalAllergy], exemptTerms);
    if (scan.unsafe.length > 0) add(findings, {
      dimension: "allergy", outcome: "blocked", code: `allergy:${normalize(allergy)}`,
      message: `The candidate contains a confirmed allergy or intolerance conflict: ${allergy}.`,
      assurance: "deterministic", matchedTerms: Array.from(scan.violations),
    });
  }
  for (const avoided of context.safety.avoidedFoods) {
    if (
      hasTerm(text, avoided) &&
      !hasExactAuthorization(context, "avoidance", `avoidance:${normalize(avoided)}`, avoided)
    ) add(findings, {
      dimension: "avoidance", outcome: "repairable", code: `avoidance:${normalize(avoided)}`,
      message: `The candidate contains an avoided food: ${avoided}.`, assurance: "deterministic",
      repairHint: `Replace ${avoided} without changing the requested dish or cuisine.`,
    });
  }
  for (const disliked of context.safety.dislikedFoods) {
    if (hasTerm(text, disliked)) add(findings, {
      dimension: "avoidance", outcome: "repairable", code: `dislike:${normalize(disliked)}`,
      message: `The candidate contains a disliked food: ${disliked}.`, assurance: "deterministic",
      repairHint: `Replace ${disliked} with a flavor-compatible ingredient.`,
    });
  }

  if (context.diabetesFoodPreferences) {
    const glucosePreferences = context.diabetesFoodPreferences;
    const ingredients = (candidate.ingredients ?? []).flatMap((ingredient) =>
      typeof ingredient === "string"
        ? [ingredient]
        : [ingredient.name, ingredient.item].filter((value): value is string => Boolean(value)),
    );
    const produceValidation = validateGlycemicProduce({
      ingredients,
      activePreferences: [
        ...glucosePreferences.selectedFruits,
        ...glucosePreferences.selectedVegetables,
      ],
      preferencesConfigured: glucosePreferences.preferencesConfigured,
      glucoseState: glucosePreferences.state,
      safeLowGlucoseOverrides: glucosePreferences.safetyOverride.active
        ? glucosePreferences.safetyOverride.allowedProduce
        : [],
    });
    for (const violation of produceValidation.violations) {
      add(findings, {
        dimension: "glucose_food_preference",
        outcome: "repairable",
        code: `glucose_produce_not_allowed:${normalize(violation.canonical)}`,
        message: `${violation.canonical} is not in the user's active ${glucosePreferences.preferenceBand ?? glucosePreferences.state} glucose food allowlist.`,
        assurance: "deterministic",
        matchedTerms: [violation.ingredient],
        repairHint: `Remove ${violation.canonical} or replace it with an explicitly allowed fruit or vegetable without changing the requested dish or cuisine.`,
      });
    }
  }

  for (const diet of context.diet.effective) {
    const key = normalize(diet);
    const compoundDietText = maskNonAnimalDietaryCompounds(
      normalize(structuredIngredientText(candidate.ingredients, candidate.ingredientLabel)),
    );
    const deterministicDietText = ["vegan", "vegetarian", "pescatarian"].includes(key)
      ? maskPlantAnalogues(compoundDietText, key)
      : compoundDietText;
    const requiresStructuredEvidence = DIETS_REQUIRING_STRUCTURED_EVIDENCE.has(key);
    const dietaryRequestAuthorized = hasAuthorizedDietaryRequest(
      context,
      `dietary_identity:${key}`,
      text,
    );
    const matched = (DIET_BLOCKS[key] ?? []).filter((term) =>
      hasTerm(deterministicDietText, term) &&
      !dietaryRequestAuthorized,
    );
    if (matched.length) add(findings, {
      dimension: "dietary_identity", outcome: "blocked", code: `dietary_identity:${key}`,
      message: `The candidate conflicts with the effective ${diet} identity.`,
      assurance: "deterministic", matchedTerms: matched,
    });
    if (options.evidenceMode === "exact" && !UNRESTRICTED_DIETARY_IDENTITIES.has(key)) {
      const requirementKey = `dietary_identity:${key}` as const;
      const lowCarbSource = key === "low carb"
        ? assessLowCarbRecipeCompatibility(candidate, context, options.contextualSourceDecisions)
        : null;
      const suppliedProof = exactEvidenceResult(evidence, requirementKey, STRICT_DIET_SOURCES[key]);
      const genericRecipeUncertainty = key === "low carb" &&
        options.genericRecipeLowCarbRelease === true &&
        evidence.sourceType === "generated_recipe" &&
        suppliedProof !== "fail" &&
        assessLowCarbRecipeRelease(candidate, context, options.contextualSourceDecisions) === "no_known_conflict";
      if (!genericRecipeUncertainty) {
        addExactEvidenceFinding(
          findings, requirementKey, String(diet), "dietary_identity",
          lowCarbSource?.status === "adaptation_required" ? "fail"
            : lowCarbSource?.status === "review_required" ? "review_required"
            : suppliedProof,
        );
      }
    } else if (requiresStructuredEvidence) {
      if (evidence.dietaryIdentityCompliant !== true) {
        add(findings, {
          dimension: "dietary_identity",
          outcome: "review_required",
          code: `dietary_identity_evidence_required:${key}`,
          message: `${diet} compatibility requires structured composition evidence that this contract cannot infer from ingredient terms alone.`,
          assurance: "structured_evidence",
        });
      }
    } else if (
      !DIET_BLOCKS[key] &&
      key !== "halal" &&
      key !== "kosher" &&
      !UNRESTRICTED_DIETARY_IDENTITIES.has(key)
    ) {
      add(findings, {
        dimension: "dietary_identity",
        outcome: "review_required",
        code: `dietary_identity_unsupported:${key}`,
        message: `The effective ${diet} identity has no deterministic validator and cannot be treated as passing.`,
        assurance: "cannot_guarantee",
      });
    }
    if ((key === "halal" || key === "kosher") &&
        evidence[`${key}Certification` as "halalCertification" | "kosherCertification"] !== "verified") {
      add(findings, {
        dimension: "provenance", outcome: "review_required", code: `${key}_certification_unverified`,
        message: `${diet} certification or preparation provenance cannot be guaranteed.`,
        assurance: "cannot_guarantee",
      });
    }
  }

  const nutrition = candidate.nutrition;
  if (context.nutrition || context.executionContext) {
    if (evidence.nutritionEvidence === "unknown") add(findings, {
      dimension: "nutrition", outcome: "review_required", code: "nutrition_evidence_unknown",
      message: "Canonical nutrition limits cannot be checked against unknown nutrition evidence.",
      assurance: "structured_evidence",
    });
    for (const macro of ["calories", "carbs", "fat"] as const) {
      if (nutrition?.[macro] == null || !Number.isFinite(nutrition[macro]) || nutrition[macro]! < 0) add(findings, {
        dimension: "nutrition",
        outcome: "review_required",
        code: `verified_${macro}_missing`,
        message: `Canonical nutrition validation requires ${macro} data.`,
        assurance: "structured_evidence",
      });
    }
  }
  // Ordinary daily goals never establish a clinical limit.
  // Daily starch overages belong to planning/tracking, not final release gates.

  const conditions = context.safety.healthConditions.map(normalize);
  const glp1Active = currentGLP1AuthorityEnabled()
    ? context.safety.glp1MealAuthorityActive === true
    : conditions.some((condition) =>
        condition.includes("glp 1") || condition.includes("semaglutide") ||
        condition.includes("tirzepatide") || (options.evidenceMode === "exact" && condition.includes("glp1")));
  const diabetesActive = conditions.some((condition) => condition.includes("diabet"));
  const otherClinicalDirectives = conditions.filter((condition) =>
    !condition.includes("glp 1") &&
    !(options.evidenceMode === "exact" && condition.includes("glp1")) &&
    !condition.includes("semaglutide") &&
    !condition.includes("tirzepatide") &&
    !condition.includes("diabet"),
  );
  if (otherClinicalDirectives.length > 0) {
    if (options.evidenceMode === "exact") {
      for (const directive of otherClinicalDirectives) {
        const requirementKey = `clinical:${directive}` as const;
        addExactEvidenceFinding(findings, requirementKey, directive, "clinical",
          exactEvidenceResult(evidence, requirementKey, undefined));
      }
    } else if (evidence.clinicalDirectivesCompliant === false) add(findings, {
      dimension: "clinical", outcome: "blocked", code: "clinical_directive_noncompliant",
      message: "Structured clinical evidence marks the candidate noncompliant with an active directive.",
      assurance: "structured_evidence",
    });
    else if (evidence.clinicalDirectivesCompliant !== true) add(findings, {
      dimension: "clinical", outcome: "review_required", code: "clinical_directive_evidence_missing",
      message: "Active clinical directives cannot be guaranteed without structured evidence.",
      assurance: "structured_evidence",
    });
  }
  if (glp1Active) {
    if (options.evidenceMode === "exact") {
      addExactEvidenceFinding(findings, "clinical:glp1", "GLP-1", "clinical",
        exactEvidenceResult(evidence, "clinical:glp1", "glp1_authority"));
    } else if (evidence.glp1Compliant === false) add(findings, {
      dimension: "clinical", outcome: "blocked", code: "glp1_noncompliant",
      message: "Structured clinical evidence marks the candidate GLP-1 noncompliant.",
      assurance: "structured_evidence",
    });
    else if (evidence.glp1Compliant !== true) add(findings, {
      dimension: "clinical", outcome: "review_required", code: "glp1_evidence_missing",
      message: "GLP-1 tolerance and portion compliance cannot be guaranteed without structured evidence.",
      assurance: "structured_evidence",
    });
  }
  if (diabetesActive) {
    if (options.evidenceMode === "exact") {
      addExactEvidenceFinding(findings, "clinical:diabetes", "Diabetes", "clinical",
        exactEvidenceResult(evidence, "clinical:diabetes", "diabetes_authority"));
    } else if (evidence.diabetesCompliant === false) add(findings, {
      dimension: "clinical", outcome: "blocked", code: "diabetes_noncompliant",
      message: "Structured clinical evidence marks the candidate diabetes-noncompliant.",
      assurance: "structured_evidence",
    });
    else if (evidence.diabetesCompliant !== true) add(findings, {
      dimension: "clinical", outcome: "review_required", code: "diabetes_evidence_missing",
      message: "Diabetes compliance cannot be guaranteed without structured evidence.",
      assurance: "structured_evidence",
    });
  }

  const wholeFood = evaluateWholeFoodCandidate({
    ...candidate,
    preparationEvidence:
      evidence.preparationEvidence === "verified"
        ? "verified"
        : evidence.preparationEvidence === "unknown"
          ? "unknown"
          : undefined,
  }, {
    recommendationSurface: "human_food_final_validation",
    practicalAlternativeAvailable: options.practicalWholeFoodAlternativeAvailable,
  });
  const hasStructuredGeneratedComposition =
    evidence.sourceType === "generated_recipe" &&
    evidence.ingredientEvidence === "structured_generation" &&
    evidence.preparationEvidence === "structured_generation";
  if (wholeFood.classification === "uncertain" && !hasStructuredGeneratedComposition) add(findings, {
    dimension: "whole_food", outcome: "review_required", code: "whole_food_evidence_insufficient",
    message: wholeFood.reason, assurance: "structured_evidence",
  });
  else if (wholeFood.shouldSubstitute) add(findings, {
    dimension: "whole_food", outcome: "repairable", code: wholeFood.reasonCode.toLowerCase(),
    message: wholeFood.reason, assurance: "deterministic",
    repairHint: "Use the strongest practical whole-food substitute while preserving the dish.",
  });

  preferenceMismatch(findings, "cuisine", "cuisine", context.flavor.cuisine, evidence.cuisine, "Cuisine");
  preferenceMismatch(findings, "cuisine", "cuisine_intensity", context.flavor.cuisineIntensity, evidence.cuisineIntensity, "Cuisine intensity");
  preferenceMismatch(findings, "flavor", "heat", context.flavor.heat, evidence.heat, "Heat");
  preferenceMismatch(findings, "flavor", "seasoning_intensity", context.flavor.seasoningIntensity, evidence.seasoningIntensity, "Seasoning intensity");
  preferenceMismatch(findings, "flavor", "broad_flavor", context.flavor.broadFlavor, evidence.broadFlavor, "Broad flavor");
  preferenceMismatch(findings, "flavor", "flavor_style", context.flavor.flavorStyle, evidence.flavorStyle, "Flavor style");

  if (options.requestedDish) {
    const identity = validateDishIdentity(options.requestedDish, candidate, options.dishDirective);
    if (identity.catastrophicDeviation || evidence.dishIdentityPreserved === false) add(findings, {
      dimension: "dish_identity", outcome: "blocked", code: "dish_identity_lost",
      message: `The result is not recognizably "${options.requestedDish}".`,
      assurance: "deterministic",
    });
  }
  if (options.requestedCategory && normalize(candidate.category) !== normalize(options.requestedCategory)) add(findings, {
    dimension: "food_category", outcome: "blocked", code: "food_category_changed",
    message: `The result changed the requested ${options.requestedCategory} category.`,
    assurance: "deterministic",
  });

  if ((evidence.sourceType === "restaurant" || evidence.sourceType === "branded_product") &&
      (evidence.ingredientEvidence !== "verified" || evidence.preparationEvidence !== "verified")) {
    add(findings, {
      dimension: "provenance", outcome: "review_required", code: "commercial_food_facts_unverified",
      message: "Restaurant preparation or branded-product facts cannot be guaranteed from unverified evidence.",
      assurance: "cannot_guarantee",
    });
  }

  const outcome = findings.reduce<HumanFoodValidationOutcome>(
    (current, finding) => OUTCOME_RANK[finding.outcome] > OUTCOME_RANK[current] ? finding.outcome : current,
    "pass",
  );
  if (outcome === "repairable" && options.executionState) {
    recordRejectedHumanFoodCandidate(options.executionState, candidate);
  }
  const repairInstructions = outcome === "repairable" && options.executionState
    ? buildHumanFoodRepairInstructions({
        state: options.executionState,
        contextFingerprint: context.internalFingerprint,
        repairHints: findings.flatMap((finding) => finding.repairHint ? [finding.repairHint] : []),
      })
    : [];
  return {
    validatorVersion: HUMAN_FOOD_VALIDATOR_VERSION,
    outcome,
    findings,
    authoritativeContextFingerprint: context.internalFingerprint,
    candidateSignature: humanFoodCandidateSignature(candidate),
    repairInstructions,
  };
}