import { containsFoodRecognitionTerm } from "@shared/bilingualFoodRecognition";
// server/services/safetyProfileService.ts
// SAFETY INTELLIGENCE LAYER: Pre-generation enforcement for allergies and dietary restrictions
// This module sits ABOVE every meal generator and provides deterministic blocking

import { db } from "../db";
import { users } from "../../shared/schema";
import { eq } from "drizzle-orm";
import { canonicalAllergenKey, hasPreparedDishComponent, extractActiveInstructionText, ALLERGEN_EXPANSION, RESTRICTION_EXPANSION, ADAPTABLE_DISH_NAME_TERMS, classifyAllergyConflict, hasAffirmativeFoodTerm, AllergyConflict, foodMeaningDietaryText, getBilingualAllergenTerms } from "./allergyGuardrails";
import { SafetyMode, claimOverrideToken, commitOverrideToken, rollbackOverrideToken, logSafetyOverride } from "./safetyPinService";
import { maskPlantNamedRequest, maskFoodIntentDietaryCompounds } from "@shared/semanticDietaryIngredients";

export interface SafetyOptions {
  safetyMode?: SafetyMode;
  overrideToken?: string;
  /** Selected server-owned concept only: defer hypothetical dish/cuisine associations
   * until a real recipe exists. Explicit allergen/avoidance/diet checks still run. */
  deferAmbiguousDishCheck?: boolean;
  /** Express request correlation ID — stored in the audit row to trace the override back to the generation request */
  correlationId?: string;
  /** Trusted request-scoped advisory overrides already authorized by the server. */
  ignoredAvoidances?: string[];
  /** Trusted request-scoped dietary identities already authorized by the server. */
  ignoredDietaryRestrictions?: string[];
}

/** A request for a food is not evidence of the ingredients in its eventual recipe. */
export interface FoodSafetyIntent {
  kind: "food_intent";
  requestedDish: string;
  explicitIngredients?: readonly string[];
  cuisine?: string;
  preparationMethod?: string;
}

export interface GeneratedRecipeSafetyInput {
  kind: "generated_recipe";
  requestedDish: string;
  explicitIngredients: readonly string[];
  preparationText?: string;
}

export type SafetyInput = string | FoodSafetyIntent | GeneratedRecipeSafetyInput;

export function foodSafetyIntent(requestedDish: string, explicitIngredients?: readonly string[]): FoodSafetyIntent {
  return { kind: "food_intent", requestedDish, explicitIngredients };
}

function safetyInputText(input: SafetyInput): string {
  return typeof input === "string"
    ? input
    : [input.requestedDish, ...(input.explicitIngredients ?? []),
       ...(input.kind === "generated_recipe" ? [input.preparationText ?? ""] : [])].filter(Boolean).join(" ");
}

function safetyEvidenceText(input: SafetyInput): string {
  if (typeof input === "string") return input;
  // Dish/cuisine/method associations are not ingredient evidence. A dish
  // request can still explicitly name an allergen ("shrimp gumbo").
  return [input.kind === "food_intent" ? input.requestedDish : "",
    ...(input.explicitIngredients ?? []),
    ...(input.kind === "generated_recipe"
      ? [extractActiveInstructionText(input.preparationText ?? "")]
      : []),
  ].filter(Boolean).join("\n");
}

function ingredientTermBank(profile: SafetyProfile, input: SafetyInput): Set<string> {
  const bank = buildAllergyTermBank(profile);
  if (typeof input !== "string") {
    // Existing taxonomy identifies pure dish labels. They are not allergen
    // ingredients even when an older expansion table lists them alongside one.
    for (const term of ADAPTABLE_DISH_NAME_TERMS) bank.delete(normalize(term));
  }
  return bank;
}

function matchedAllergyEvidence(input: SafetyInput, profile: SafetyProfile): string[] {
  const ingredientTerms = ingredientTermBank(profile, input);
  const generatedRecipe =
    typeof input !== "string" && input.kind === "generated_recipe";
  const matches = findMatchedTerms(
    safetyEvidenceText(input), ingredientTerms, generatedRecipe);
  if (typeof input === "string") return matches;
  // In an actual ingredient list, a prepared dish/base is an unverified
  // compound ingredient, not merely the name of the dish being requested.
  const explicitTermBank = buildAllergyTermBank(profile);
  const explicitMatches = (input.explicitIngredients ?? []).flatMap(
    ingredient => findMatchedTerms(
      ingredient, explicitTermBank, generatedRecipe),
  );
  const preparedComponentMatches = input.kind === "generated_recipe"
    ? Array.from(buildAllergyTermBank(profile)).filter(term =>
        hasPreparedDishComponent(input.preparationText ?? "", term) ||
        (input.explicitIngredients ?? []).some(ingredient =>
          hasPreparedDishComponent(ingredient, term)))
    : [];

  return Array.from(new Set([
    ...matches,
    ...explicitMatches,
    ...preparedComponentMatches,
  ]));
}

export type SafetyResult = "SAFE" | "AMBIGUOUS" | "BLOCKED" | "DIET_ADAPT" | "ADVISORY";

export interface SafetyAssessment {
  result: SafetyResult;
  blockedTerms: string[];
  blockedCategories: string[];
  ambiguousTerms: string[];
  message: string;
  suggestion?: string;
  diet?: string;
  /** The specific allergen the user was authenticated to override, if any.
   *  Only present when result === "SAFE" and an override token was consumed.
   *  All other allergy/protocol rules remain fully active for this request. */
  overriddenAllergen?: string;
  /** Request correlation ID echoed back from the audit row so callers can log it at the point of use */
  correlationId?: string;
  /**
   * Conflict classification for BLOCKED allergy results.
   * conflict_adaptable  — allergen is incidental; a safe version can be made.
   * conflict_identity_collapse — allergen IS the dish; adaptation changes its identity.
   * Only present when result === "BLOCKED" and the block is allergy-driven.
   */
  allergyConflict?: AllergyConflict;
  reasonCode?: string;
  enforcementLevel?: "advisory" | "hard_block";
  overrideAllowed?: boolean;
  requestedFood?: string;
  recommendedAlternative?: string;
}

export interface SafetyProfile {
  userId: string;
  allergies: string[];
  dietaryRestrictions: string[];
  healthConditions: string[];
  avoidIngredients: string[];
  lastUpdatedSource?: string;
}

const AMBIGUOUS_DISHES: Record<string, { allergens: string[]; warningText: string; safeAlternative: string }> = {
  "jambalaya": {
    allergens: ["shellfish"],
    warningText: "Jambalaya often includes shrimp or shellfish.",
    safeAlternative: "chicken and andouille jambalaya with no shellfish"
  },
  "paella": {
    allergens: ["shellfish", "fish"],
    warningText: "Traditional paella typically contains shellfish and fish.",
    safeAlternative: "chicken and chorizo paella without seafood"
  },
  "seafood": {
    allergens: ["shellfish", "fish"],
    warningText: "Seafood dishes contain fish or shellfish.",
    safeAlternative: "a specific non-seafood protein like chicken or tofu"
  },
  "stir fry": {
    allergens: ["soy", "peanuts", "shellfish"],
    warningText: "Stir fry often uses soy sauce, peanut oil, or shrimp.",
    safeAlternative: "coconut aminos-based stir fry with safe proteins"
  },
  "thai": {
    allergens: ["peanuts", "fish", "shellfish", "soy"],
    warningText: "Thai cuisine commonly uses peanuts, fish sauce, and shrimp.",
    safeAlternative: "specify peanut-free and fish-sauce-free options"
  },
  "pad thai": {
    allergens: ["peanuts", "fish", "shellfish", "eggs"],
    warningText: "Traditional pad thai contains peanuts, fish sauce, and often shrimp.",
    safeAlternative: "chicken pad thai without peanuts and with coconut aminos"
  },
  "fried rice": {
    allergens: ["eggs", "soy", "shellfish"],
    warningText: "Fried rice typically contains eggs and soy sauce.",
    safeAlternative: "egg-free fried rice with coconut aminos"
  },
  "curry": {
    allergens: ["dairy", "tree nuts", "peanuts"],
    warningText: "Many curries contain cream, yogurt, or nut-based sauces.",
    safeAlternative: "coconut milk-based curry without nuts"
  },
  "massaman": {
    allergens: ["peanuts", "tree nuts"],
    warningText: "Massaman curry traditionally includes peanuts.",
    safeAlternative: "massaman-style curry without peanuts"
  },
  "satay": {
    allergens: ["peanuts"],
    warningText: "Satay sauce is made with peanuts.",
    safeAlternative: "grilled skewers with sunflower seed sauce"
  },
  "noodles": {
    allergens: ["gluten", "wheat", "eggs", "soy"],
    warningText: "Most noodles contain wheat/gluten and dishes often use soy sauce.",
    safeAlternative: "rice noodles with coconut aminos"
  },
  "ramen": {
    allergens: ["gluten", "wheat", "eggs", "soy"],
    warningText: "Ramen noodles are wheat-based and broth often contains soy.",
    safeAlternative: "rice noodle soup with tamari or coconut aminos"
  },
  "sushi": {
    allergens: ["fish", "shellfish", "soy", "sesame"],
    warningText: "Sushi typically contains raw fish and is served with soy sauce.",
    safeAlternative: "vegetable sushi rolls with coconut aminos"
  },
  "gumbo": {
    allergens: ["shellfish"],
    warningText: "Gumbo often includes shrimp or crab.",
    safeAlternative: "chicken and sausage gumbo without seafood"
  },
  "bisque": {
    allergens: ["shellfish", "dairy"],
    warningText: "Bisque is typically made with shellfish and cream.",
    safeAlternative: "tomato-based soup without shellfish"
  },
  "chowder": {
    allergens: ["shellfish", "dairy", "fish"],
    warningText: "Chowder typically contains clams or fish and cream.",
    safeAlternative: "corn chowder with coconut milk"
  },
  "ceviche": {
    allergens: ["fish", "shellfish"],
    warningText: "Ceviche is made with raw fish or shellfish.",
    safeAlternative: "hearts of palm ceviche or mango salsa"
  },
  "tempura": {
    allergens: ["gluten", "wheat", "eggs", "shellfish"],
    warningText: "Tempura batter contains wheat and often includes shrimp.",
    safeAlternative: "vegetable tempura with rice flour batter"
  },
  "dan dan": {
    allergens: ["peanuts", "soy", "gluten"],
    warningText: "Dan dan noodles contain peanut sauce and wheat noodles.",
    safeAlternative: "rice noodles with sunflower seed sauce"
  },
  "kung pao": {
    allergens: ["peanuts", "soy"],
    warningText: "Kung pao dishes are made with peanuts.",
    safeAlternative: "kung pao-style with cashews (if safe) or no nuts"
  },
  "laksa": {
    allergens: ["shellfish", "fish", "peanuts"],
    warningText: "Laksa often contains shrimp paste and peanuts.",
    safeAlternative: "chicken laksa without shrimp paste"
  },
  "pho": {
    allergens: ["fish", "soy"],
    warningText: "Pho may contain fish sauce and is served with soy-based condiments.",
    safeAlternative: "vegetable pho with coconut aminos"
  },
  "baklava": {
    allergens: ["tree nuts", "gluten", "wheat"],
    warningText: "Baklava is made with phyllo dough and tree nuts.",
    safeAlternative: "a nut-free, gluten-free dessert"
  },
  "tiramisu": {
    allergens: ["dairy", "eggs", "gluten"],
    warningText: "Tiramisu contains mascarpone cheese, eggs, and ladyfingers.",
    safeAlternative: "vegan tiramisu with cashew cream"
  },
  "cheesecake": {
    allergens: ["dairy", "eggs", "gluten"],
    warningText: "Cheesecake contains cream cheese, eggs, and graham cracker crust.",
    safeAlternative: "vegan cheesecake with nut-free crust"
  }
};

function normalize(s: string): string {
  return s.trim().toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(/['']/g, '')
    .replace(/\s+/g, ' ');
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function loadSafetyProfile(userId: string): Promise<SafetyProfile | null> {
  try {
    const [user] = await db.select({
      id: users.id,
      allergies: users.allergies,
      dietaryRestrictions: users.dietaryRestrictions,
      healthConditions: users.healthConditions,
      dislikedFoods: users.dislikedFoods,
      avoidedFoods: users.avoidedFoods,
    }).from(users).where(eq(users.id, userId));

    if (!user) {
      console.warn("[SafetyGuard] PROFILE_NOT_FOUND");
      return null;
    }

    return {
      userId,
      allergies: user.allergies || [],
      dietaryRestrictions: user.dietaryRestrictions || [],
      healthConditions: user.healthConditions || [],
      avoidIngredients: [
        ...(user.dislikedFoods || []),
        ...(user.avoidedFoods || [])
      ],
    };
  } catch (error) {
    console.error("[SafetyGuard] PROFILE_LOAD_FAILED");
    return null;
  }
}

function buildAllergyTermBank(profile: SafetyProfile): Set<string> {
  const terms = new Set<string>();

  // ALLERGIES ONLY — avoidances are prompt-level preferences, not hard safety blocks
  for (const allergy of profile.allergies) {
    const key = normalize(allergy);
    const expanded = ALLERGEN_EXPANSION[canonicalAllergenKey(key)];
    if (expanded) {
      getBilingualAllergenTerms(key).forEach(term => terms.add(normalize(term)));
    } else {
      // Fallback: split by spaces — handles merged entries like "Dairy shellfish"
      // stored as a single string (e.g. user typed without comma separators)
      const words = key.split(/\s+/).filter(Boolean);
      let anyWordMatched = false;
      for (const word of words) {
        const wordExpanded = ALLERGEN_EXPANSION[canonicalAllergenKey(word)];
        if (wordExpanded) {
          getBilingualAllergenTerms(word).forEach(term => terms.add(normalize(term)));
          anyWordMatched = true;
        }
      }
      if (!anyWordMatched) {
        // Last resort: store the whole key so at least an exact phrase match still works
        getBilingualAllergenTerms(key).forEach(term => terms.add(normalize(term)));
      }
    }
  }

  return terms;
}

function buildDietTermBank(profile: SafetyProfile): Set<string> {
  const terms = new Set<string>();

  for (const restriction of profile.dietaryRestrictions) {
    const key = normalize(restriction);
    const expanded = RESTRICTION_EXPANSION[key];
    if (expanded) {
      expanded.forEach(term => terms.add(normalize(term)));
    }
  }

  return terms;
}

function normalizeAvoidanceEntries(values: string[]): string[] {
  return values
    .flatMap(value => value.split(","))
    .map(normalize)
    .filter(Boolean);
}

export function buildActiveTermBank(profile: SafetyProfile): Set<string> {
  const allergyTerms = buildAllergyTermBank(profile);
  const dietTerms = buildDietTermBank(profile);
  return new Set([...allergyTerms, ...dietTerms]);
}

function findMatchedTerms(
  text: string,
  termBank: Set<string>,
  directEvidence = false,
): string[] {
  const matchTerm = directEvidence
    ? containsFoodRecognitionTerm
    : hasAffirmativeFoodTerm;
  const normalizedText = normalize(text);
  const semanticIntentText = maskFoodIntentDietaryCompounds(normalizedText);

  const matches: string[] = [];
  const termsArray = Array.from(termBank);
  
  for (const term of termsArray) {
    if (!term) continue;
    


    const isBareMilk   = (term === "milk");
    const isBareButter = (term === "butter");
    const isBareCream = (term === "cream");
    const isBareCheese = (term === "cheese");
    const isDishConcept = (term === "ice cream");

    let textToScan: string;
    let origToScan: string;

    if (isBareMilk || isBareButter || isBareCream || isBareCheese || isDishConcept) {
      textToScan = semanticIntentText;
      origToScan = semanticIntentText;
    } else {
      textToScan = normalizedText;
      origToScan = text.toLowerCase();
    }
    
    if (matchTerm(textToScan, term) ||
        matchTerm(origToScan, term)) {
      matches.push(term);
    }
  }
  
  return Array.from(new Set(matches));
}

function findDietMatchedTerms(text: string, profile: SafetyProfile, isRequest: boolean): string[] {
  const plantRules = ["vegan", "vegetarian", "pescatarian", "halal", "kosher", "kosher-halal"];
  return Array.from(new Set(profile.dietaryRestrictions.flatMap(restriction =>
    findMatchedTerms(
      foodMeaningDietaryText(
        isRequest && plantRules.includes(normalize(restriction)) ? maskPlantNamedRequest(text) : text,
        restriction,
      ),
      buildDietTermBank({ ...profile, dietaryRestrictions: [restriction] }),
    ),
  )));
}

function findMatchedCategories(terms: string[], profile: SafetyProfile): string[] {
  const categories: string[] = [];
  
  for (const allergyCategory of profile.allergies) {
    const key = normalize(allergyCategory);

    // Collect all expansion lists for this stored allergy value
    // (handles merged entries like "Dairy shellfish" → try "dairy" + "shellfish" separately)
    const expansions: string[][] = [];
    const direct = ALLERGEN_EXPANSION[canonicalAllergenKey(key)];
    if (direct) {
      expansions.push(getBilingualAllergenTerms(key));
    } else {
      for (const word of key.split(/\s+/).filter(Boolean)) {
        const wordExpanded = ALLERGEN_EXPANSION[canonicalAllergenKey(word)];
        if (wordExpanded) expansions.push(getBilingualAllergenTerms(word));
      }
    }

    if (expansions.length === 0) {
      expansions.push(getBilingualAllergenTerms(key));
    }

    for (const expanded of expansions) {
      const expandedNormalized = expanded.map(e => normalize(e));
      for (const term of terms) {
        if (expandedNormalized.includes(normalize(term))) {
          if (!categories.includes(allergyCategory)) {
            categories.push(allergyCategory);
          }
          break;
        }
      }
    }
  }
  
  return categories;
}

function checkAmbiguousDishes(text: string, profile: SafetyProfile): { dish: string; info: typeof AMBIGUOUS_DISHES[string] }[] {
  const normalizedText = normalize(text);
  const ambiguous: { dish: string; info: typeof AMBIGUOUS_DISHES[string] }[] = [];
  
  const userAllergensArray = profile.allergies.map(a => normalize(a));
  
  for (const [dish, info] of Object.entries(AMBIGUOUS_DISHES)) {
    const pattern = new RegExp(`\\b${escapeRegex(dish)}\\b`, 'i');
    if (pattern.test(normalizedText)) {
      const hasRelevantAllergy = info.allergens.some(allergen => {
        const normalizedAllergen = normalize(allergen);
        for (const userAllergen of userAllergensArray) {
          if (normalizedAllergen === userAllergen || 
              normalizedAllergen.includes(userAllergen) || 
              userAllergen.includes(normalizedAllergen)) {
            return true;
          }
        }
        return false;
      });
      
      if (hasRelevantAllergy) {
        ambiguous.push({ dish, info });
      }
    }
  }
  
  return ambiguous;
}

export function getSafeSubstitute(blockedTerm: string): string {
  const substitutes: Record<string, string> = {
    shrimp: "chicken or tofu",
    crab: "jackfruit or hearts of palm",
    lobster: "mushrooms or cauliflower",
    scallop: "king oyster mushrooms",
    fish: "chicken or tempeh",
    salmon: "marinated tofu or jackfruit",
    tuna: "chickpeas",
    egg: "flax egg or silken tofu",
    eggs: "flax eggs or silken tofu",
    milk: "oat milk or coconut milk",
    cheese: "nutritional yeast or vegan cheese",
    butter: "coconut oil or vegan butter",
    cream: "coconut cream",
    yogurt: "coconut yogurt",
    peanut: "sunflower seed butter",
    peanuts: "sunflower seeds",
    "peanut butter": "sunflower seed butter",
    almond: "pumpkin seeds",
    walnut: "sunflower seeds",
    "tree nuts": "seeds (sunflower, pumpkin)",
    beef: "portobello mushrooms or seitan",
    pork: "jackfruit or tempeh",
    chicken: "tofu or seitan",
    gluten: "rice flour or almond flour",
    wheat: "rice or quinoa",
    soy: "coconut aminos",
    "soy sauce": "coconut aminos"
  };
  
  const key = blockedTerm.toLowerCase();
  return substitutes[key] || "a suitable alternative";
}

export async function enforceSafetyProfile(
  userId: string,
  input: SafetyInput,
  builderId: string,
  options?: SafetyOptions
): Promise<SafetyAssessment> {
  const userText = safetyInputText(input);
  const evidenceText = safetyEvidenceText(input);
  const safetyMode = options?.safetyMode || "STRICT";
  const overrideToken = options?.overrideToken;
  const correlationId = options?.correlationId;
  const ignoredAvoidances = new Set(
    ((options as SafetyOptions & { ignoredAvoidances?: string[] })?.ignoredAvoidances ?? []).map(normalize),
  );
  const ignoredDietaryRestrictions = new Set(
    (options?.ignoredDietaryRestrictions ?? []).map(normalize),
  );
  
  const profile = await loadSafetyProfile(userId);
  
  if (!profile) {
    return {
      result: "SAFE",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: [],
      message: "No safety profile found - proceeding with caution"
    };
  }
  
  if (profile.allergies.length === 0 && profile.dietaryRestrictions.length === 0 && profile.avoidIngredients.length === 0) {
    return {
      result: "SAFE",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: [],
      message: "No allergies or restrictions configured"
    };
  }

  // === PATH 1: ALLERGY CHECK — hard block for medical safety ===
  // Pure dish labels in the expansion bank (for example "gumbo") are not
  // evidence that the selected recipe contains the associated allergen.
  // Keep every explicit ingredient/derivative match, including "shrimp gumbo".
  const allergyMatches = matchedAllergyEvidence(input, profile)
    .filter(term => !options?.deferAmbiguousDishCheck || !ADAPTABLE_DISH_NAME_TERMS.has(term));
  const allergyCategories = findMatchedCategories(allergyMatches, profile);

  if (allergyMatches.length > 0) {
    // Check for authenticated override with valid one-time token
    if (safetyMode === "CUSTOM_AUTHENTICATED" && overrideToken) {
      // Atomically claim the token — moves it to reserved so any concurrent
      // request with the same token is rejected before the audit insert begins.
      const tokenData = claimOverrideToken(overrideToken, userId);

      if (tokenData) {
        // Audit insert must succeed before the override is authorized.
        // On success, commit (permanently delete). On failure, roll back so
        // the token is restored and the user can retry without re-entering PIN.
        try {
          await logSafetyOverride(userId, userText, tokenData.allergen, builderId, undefined, correlationId);
          commitOverrideToken(overrideToken);
        } catch (auditErr) {
          rollbackOverrideToken(overrideToken);
          console.error(`[SafetyGuard] AUDIT_INSERT_FAILED; requestId=${correlationId ?? "unavailable"}`);
          throw auditErr;
        }
        console.log(`[SafetyGuard] Authenticated override used; requestId=${correlationId ?? "unavailable"}`);
        return {
          result: "SAFE",
          blockedTerms: [],
          blockedCategories: [],
          ambiguousTerms: [],
          message: "Allergen override authorized with Safety PIN - proceeding with user consent",
          overriddenAllergen: tokenData.allergen,
          correlationId,
        };
      } else {
        console.log(`[SafetyGuard] Invalid or expired override token; requestId=${correlationId ?? "unavailable"}`);
      }
    }

    const primaryTerm = allergyMatches[0];
    const primaryCategory = allergyCategories[0] || "your allergy profile";
    const substitute = getSafeSubstitute(primaryTerm);

    await logSafetyBlock(userId, builderId, allergyMatches, allergyCategories, userText);

    return {
      result: "BLOCKED",
      blockedTerms: allergyMatches,
      blockedCategories: allergyCategories,
      ambiguousTerms: [],
      message: `🚨 Safety Alert: Your request includes "${primaryTerm}" which conflicts with ${primaryCategory}. For your safety, this meal cannot be generated.`,
      suggestion: `Try requesting with ${substitute} instead.`,
      allergyConflict: classifyAllergyConflict(userText, allergyMatches, allergyCategories) ?? undefined,
      reasonCode: `allergy:${normalize(primaryTerm)}`,
      enforcementLevel: "hard_block",
      overrideAllowed: false,
      requestedFood: primaryTerm,
    };
  }

  // === PATH 2: USER AVOIDANCE CHECK — advisory, explicit acknowledgement allowed ===
  // This is intentionally below allergy enforcement. Acknowledging an avoidance can
  // never suppress an allergy, clinical rule, or dietary identity requirement.
  const avoidanceMatches = normalizeAvoidanceEntries(profile.avoidIngredients)
    .filter(term => !ignoredAvoidances.has(term))
    .filter(term => findMatchedTerms(evidenceText, new Set([term])).length > 0);
  if (avoidanceMatches.length > 0) {
    const requestedFood = avoidanceMatches[0];
    return {
      result: "ADVISORY",
      blockedTerms: avoidanceMatches,
      blockedCategories: ["saved food avoidance"],
      ambiguousTerms: [],
      reasonCode: `avoidance:${requestedFood}`,
      enforcementLevel: "advisory",
      overrideAllowed: true,
      requestedFood,
      message: `You asked to avoid ${requestedFood}, so Chef recommends choosing a different food.`,
      suggestion: `Choose another protein or continue anyway to make ${requestedFood} for this request.`,
      recommendedAlternative: "Choose another protein or ingredient that fits your saved preferences.",
    };
  }

  // A selected Menu concept is not a recipe. Its explicit ingredients are checked
  // above, while possible ingredients inferred from a dish name are constrained
  // during generation and checked against the finished recipe.
  const ambiguousDishes = typeof input !== "string" || options?.deferAmbiguousDishCheck
    ? [] : checkAmbiguousDishes(userText, profile);

  if (ambiguousDishes.length > 0) {
    if (safetyMode === "CUSTOM_AUTHENTICATED" && overrideToken) {
      // Atomically claim the token — moves it to reserved so any concurrent
      // request with the same token is rejected before the audit insert begins.
      const tokenData = claimOverrideToken(overrideToken, userId);

      if (tokenData) {
        // On success, commit (permanently delete). On failure, roll back so
        // the token is restored and the user can retry without re-entering PIN.
        try {
          await logSafetyOverride(userId, userText, tokenData.allergen, builderId, undefined, correlationId);
          commitOverrideToken(overrideToken);
        } catch (auditErr) {
          rollbackOverrideToken(overrideToken);
          console.error(`[SafetyGuard] AMBIGUOUS_AUDIT_INSERT_FAILED; requestId=${correlationId ?? "unavailable"}`);
          throw auditErr;
        }
        console.log(`[SafetyGuard] Authenticated ambiguous-dish override used; requestId=${correlationId ?? "unavailable"}`);
        return {
          result: "SAFE",
          blockedTerms: [],
          blockedCategories: [],
          ambiguousTerms: [],
          message: "Ambiguous dish override authorized with Safety PIN - proceeding with user consent",
          overriddenAllergen: tokenData.allergen,
          correlationId,
        };
      } else {
        console.log(`[SafetyGuard] Invalid or expired ambiguous-dish override token; requestId=${correlationId ?? "unavailable"}`);
      }
    }

    const firstDish = ambiguousDishes[0];
    return {
      result: "AMBIGUOUS",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: ambiguousDishes.map(d => d.dish),
      message: `⚠️ Caution: ${firstDish.info.warningText} Based on your allergy profile, please specify a safer version.`,
      suggestion: `Try requesting: "${firstDish.info.safeAlternative}"`
    };
  }

  // === PATH 4: DIETARY IDENTITY CHECK — advisory, explicit choice required ===
  if (profile.dietaryRestrictions.length > 0) {
    const activeDietaryRestrictions = profile.dietaryRestrictions
      .map(normalize)
      .filter(diet => !ignoredDietaryRestrictions.has(diet));
    const dietMatches = findDietMatchedTerms(evidenceText, {
      ...profile, dietaryRestrictions: activeDietaryRestrictions,
    }, typeof input === "string" || input.kind !== "generated_recipe");

    if (dietMatches.length > 0) {
      const primaryDiet = activeDietaryRestrictions[0];
      if (!primaryDiet) {
        return {
          result: "SAFE",
          blockedTerms: [],
          blockedCategories: [],
          ambiguousTerms: [],
          message: "Acknowledged dietary preference override applies to this request only",
        };
      }
      const requestedFood = dietMatches[0];
      return {
        result: "ADVISORY",
        blockedTerms: dietMatches,
        blockedCategories: ["dietary identity"],
        ambiguousTerms: [],
        reasonCode: `dietary_identity:${primaryDiet}`,
        enforcementLevel: "advisory",
        overrideAllowed: true,
        requestedFood,
        message: `Your Nutrition Life Plan is currently set to ${primaryDiet}, and ${requestedFood} does not match that dietary preference.`,
        suggestion: `Chef can create a ${primaryDiet}-friendly alternative, or you may consciously continue with ${requestedFood}.`,
        recommendedAlternative: `Create a ${primaryDiet}-friendly version that preserves the character of the requested dish.`,
      };
    }
  }

  return {
    result: "SAFE",
    blockedTerms: [],
    blockedCategories: [],
    ambiguousTerms: [],
    message: "Request passed safety check"
  };
}

export function enforceSafetyProfileSync(
  profile: SafetyProfile,
  input: SafetyInput
): SafetyAssessment {
  const userText = safetyInputText(input);
  const evidenceText = safetyEvidenceText(input);
  if (profile.allergies.length === 0 && profile.dietaryRestrictions.length === 0 && profile.avoidIngredients.length === 0) {
    return {
      result: "SAFE",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: [],
      message: "No allergies or restrictions configured"
    };
  }

  // === PATH 1: ALLERGY CHECK — hard block for medical safety ===
  const allergyMatches = matchedAllergyEvidence(input, profile);
  const allergyCategories = findMatchedCategories(allergyMatches, profile);

  if (allergyMatches.length > 0) {
    const primaryTerm = allergyMatches[0];
    const primaryCategory = allergyCategories[0] || "your allergy profile";
    const substitute = getSafeSubstitute(primaryTerm);

    return {
      result: "BLOCKED",
      blockedTerms: allergyMatches,
      blockedCategories: allergyCategories,
      ambiguousTerms: [],
      message: `🚨 Safety Alert: Your request includes "${primaryTerm}" which conflicts with ${primaryCategory}. For your safety, this meal cannot be generated.`,
      suggestion: `Try requesting with ${substitute} instead.`,
      allergyConflict: classifyAllergyConflict(userText, allergyMatches, allergyCategories) ?? undefined,
    };
  }

  // === PATH 2: AMBIGUOUS DISH CHECK — allergy-only ===
  const ambiguousDishes = typeof input === "string" ? checkAmbiguousDishes(userText, profile) : [];

  if (ambiguousDishes.length > 0) {
    const firstDish = ambiguousDishes[0];
    return {
      result: "AMBIGUOUS",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: ambiguousDishes.map(d => d.dish),
      message: `⚠️ Caution: ${firstDish.info.warningText} Based on your allergy profile, please specify a safer version.`,
      suggestion: `Try requesting: "${firstDish.info.safeAlternative}"`
    };
  }

  // === PATH 3: DIET CHECK — soft adaptation, AI handles generation ===
  if (profile.dietaryRestrictions.length > 0) {
    const dietMatches = findDietMatchedTerms(evidenceText, profile, typeof input === "string" || input.kind !== "generated_recipe");

    if (dietMatches.length > 0) {
      const primaryDiet = profile.dietaryRestrictions[0];
      return {
        result: "DIET_ADAPT",
        diet: primaryDiet,
        blockedTerms: dietMatches,
        blockedCategories: [],
        ambiguousTerms: [],
        message: `Your request conflicts with your ${primaryDiet} diet`,
        suggestion: `Chef can create a ${primaryDiet}-friendly version for you.`
      };
    }
  }

  return {
    result: "SAFE",
    blockedTerms: [],
    blockedCategories: [],
    ambiguousTerms: [],
    message: "Request passed safety check"
  };
}

export function validateGeneratedMeal(
  meal: { name?: string; ingredients?: Array<{name: string} | string>; instructions?: string[]; description?: string },
  profile: SafetyProfile
): SafetyAssessment {
  return enforceSafetyProfileSync(profile, {
    kind: "generated_recipe",
    requestedDish: meal.name ?? "",
    explicitIngredients: (meal.ingredients ?? []).map(ing => typeof ing === "string" ? ing : ing.name),
    preparationText: [
      meal.description ?? "",
      ...(meal.instructions ?? []),
    ].filter(Boolean).join("\n"),
  });
}

async function logSafetyBlock(
  userId: string,
  builderId: string,
  matchedTerms: string[],
  matchedCategories: string[],
  requestText: string
): Promise<void> {
  const timestamp = new Date().toISOString();
  const truncatedRequest = requestText.length > 200 ? requestText.substring(0, 200) + "..." : requestText;
  
  console.log(
    `🚫 [SAFETY BLOCK] ${timestamp}\n` +
    `   User: ${userId}\n` +
    `   Builder: ${builderId}\n` +
    `   Terms: ${matchedTerms.join(", ")}\n` +
    `   Categories: ${matchedCategories.join(", ")}\n` +
    `   Request: "${truncatedRequest}"`
  );
}

export function extractSafetyProfileFromUser(user: any): SafetyProfile {
  return {
    userId: user?.id || "unknown",
    allergies: user?.allergies || [],
    dietaryRestrictions: user?.dietaryRestrictions || [],
    healthConditions: user?.healthConditions || [],
    avoidIngredients: [
      ...(user?.dislikedFoods || []),
      ...(user?.avoidedFoods || [])
    ],
  };
}
