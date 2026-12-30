import { resolveMeasurementSystem } from "@shared/units";
// --- server/routes/dessert-creator.ts ---
// Dessert Creator Route - RESTRUCTURED (December 9, 2025)
// New 5-field structure: Category, Flavor Family, Specific Dessert, Serving Size, Dietary

import { Router } from "express";
import { getMeasurementPromptBlock, MeasurementSystem } from "../../shared/units";
import OpenAI from "openai";
import { computeMedicalBadges, computeAlphaGalBadge } from "../services/medicalBadges";
import { normalizeIngredients } from "../services/ingredientNormalizer";
import { validateGeneratedIngredientMeasurements, normalizeGeneratedIngredientRows } from "../services/calorieEstimator";
import { enforceGeneratedMeasurementValidation } from "../services/humanFoodContext/generatedMeasurementValidation";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import { enforceSafetyProfile } from "../services/safetyProfileService";
import { buildPalateSection, PalatePreferences, buildStrictModeBlock, buildSweetenerAllowlistBlock, resolveSweetenerAllowlist } from "../services/promptBuilder";
import { loadGenerationProtocolEnvelope, enforceBeforeGenerate, scanGeneratedOutput, buildGuestEnvelope, buildMealComplianceBundle } from "../services/protocolEnvelope";
import { derivePreferenceProfile, buildBehavioralMemoryPromptSection } from "../services/behavioralMemoryService";
import { getPrimaryDiet } from "../services/allergyGuardrails";
import { buildChefAdaptationBlock } from "../utils/chefAdaptationBlock";
import { resolveCreatorSystemForUser } from "../services/creatorSystems/resolveCreatorSystemForUser";
import { applyCreatorTransformation } from "../services/creatorSystems/applyCreatorTransformation";
import { emitActivityEvent } from "../services/coaching/activityEvents";
import { generateMealImageUnified } from "../services/mealImageGenerator";
import { getDishAdaptationDirective, buildGuardrailContext } from "../services/dishAdaptation/dishAdaptationLayer";
import { validateDishIdentity } from "../services/dishAdaptation/dishIdentityValidator";
import { RECIPE_PREPARATION_GUIDANCE, validateRecipePreparation } from "../services/recipePreparationValidator";
import type { DishAdaptationDirective } from "../services/dishAdaptation/types";
import { getAuthUserId } from "../utils/getAuthUserId";
import type { HumanFoodFinalValidationResult } from "../../shared/humanFoodValidation";
import type { HumanFoodRequestScope } from "../services/humanFoodContext/requestScope";
import { DESSERT_CATEGORY_LABELS } from "@shared/foodIdentity";
import { applyBatchNutritionReconciliation, unverifiedNutritionMessage } from "../services/recipeNutritionReconciliation";
import { normalizeDessertRecipeNutrition, dessertNutritionDiscrepancies, DessertNutritionError } from "../services/dessertNutrition";
import { resolveDessertYield } from "@shared/dessertYields";
import { randomUUID } from "node:crypto";
import { fillFinalCreateDishChoices } from "../services/createDish/finalChoices";
import { dessertChoiceSignature } from "../services/dessertChoiceEvidence";
import { hasCulinaryEvidence } from "../services/craving/recipeEvidence";
import { DESSERT_CHOICE_MESSAGES } from "@shared/dessertChoiceMessages";

let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!_openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is required");
    }
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _openai;
}

const dessertCreatorRouter = Router();

const CATEGORY_LABELS = DESSERT_CATEGORY_LABELS;

const FLAVOR_LABELS: Record<string, string> = {
  apple: "Apple",
  strawberry: "Strawberry",
  blueberry: "Blueberry",
  "lemon-lime": "Lemon / Lime",
  peach: "Peach",
  cherry: "Cherry",
  mango: "Mango",
  chocolate: "Chocolate",
  vanilla: "Vanilla",
  "peanut-butter": "Peanut Butter",
  "cinnamon-spice": "Cinnamon / Spice",
  coffee: "Coffee",
  caramel: "Caramel",
};

const CAKE_STYLE_LABELS: Record<string, string> = {
  classic: "Classic Frosted",
  "semi-naked": "Semi-Naked (Light Frosting)",
  naked: "Naked Cake (Minimal Frosting)",
};

const CAKE_TYPE_LABELS: Record<string, string> = {
  "wedding-cake": "Wedding Cake",
  "birthday-cake": "Birthday Cake",
  "celebration-cake": "Celebration Cake",
};

const isDev = process.env.NODE_ENV === "development";

dessertCreatorRouter.post("/", async (req, res) => {
  if (isDev) console.log("[DESSERT] POST request received");
  let humanFoodRequestScope: HumanFoodRequestScope | undefined;
  try {
    const userId = getAuthUserId(req);
    const {
      dessertCategory,
      flavorFamily,
      specificDessert,
      servingSize,
      cakeStyle,
      cakeType,
      dietaryPreferences,
      dietOverride,           // builder hub diet override — replaces profile primary diet
      safetyMode,
      overrideToken,
      skipPalate,
      strictMode,
      customDessertDescription,
      dietAdaptOverride,
      userDietOverride,
      advisoryOverrideToken,
      governanceOverrideToken,
      actionRequest: _actionRequest,
      authorizationAction: _authorizationAction,
      choiceCount,
    } = req.body ?? {};

    const hasCustomDescription = !!(customDessertDescription && typeof customDessertDescription === 'string' && customDessertDescription.trim().length > 0);

    if (!hasCustomDescription && !dessertCategory) {
      return res.status(400).json({ error: "Dessert category is required" });
    }

    if (!hasCustomDescription && !flavorFamily) {
      return res.status(400).json({ error: "Flavor family is required" });
    }

    const { createHumanFoodRequestScope } = await import("../services/humanFoodContext/requestScope");
    const { buildCreatorHumanFoodPrompt, validateCreatorHumanFoodResult } = await import("../services/humanFoodContext/adapters");
    const { resolveRequestDietOverride } = await import("../services/humanFoodContext/requestDiet");
    // The client-provided action request is intentionally not trusted as the
    // binding value. Derive it from this execution's inputs so a token cannot
    // be replayed for a different dessert.
    const canonicalActionRequest = hasCustomDescription
      ? customDessertDescription.trim()
      : [dessertCategory, flavorFamily, specificDessert].filter(Boolean).join(" ").trim();
    const canonicalAdvisoryToken = typeof advisoryOverrideToken === "string"
      ? advisoryOverrideToken
      : typeof governanceOverrideToken === "string"
        ? governanceOverrideToken
        : null;
    humanFoodRequestScope = createHumanFoodRequestScope({
      actorUserId: userId,
      subjectUserId: userId,
      creator: "dessert_creator",
      correlationId: (req as any).id,
      dietOverride: resolveRequestDietOverride(dietOverride, dietaryPreferences),
      cuisine: typeof req.body.cultureOverride === "string" ? req.body.cultureOverride : null,
      cuisineIntensity: typeof req.body.cuisineIntensity === "string" ? req.body.cuisineIntensity : null,
      actionRequest: canonicalActionRequest,
      authorizationAction: "dessert_creator",
      advisoryOverrideToken: canonicalAdvisoryToken,
    });
    const humanFoodContext = await humanFoodRequestScope.resolve();
    const humanFoodExecutionState = humanFoodRequestScope.executionState;
    if (humanFoodContext.status === "review_required" || humanFoodContext.status === "blocked") {
      return res.status(409).json({
        code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
        status: humanFoodContext.status,
        message: humanFoodContext.notices[0] || "Required food context could not be resolved safely.",
      });
    }
    const humanFoodPrompt = buildCreatorHumanFoodPrompt("dessert_creator", humanFoodContext);
    const { resolveGLP1GlobalContext } = await import("../services/glp1/resolveGLP1GlobalContext");
    const dessertGlp1Context = await resolveGLP1GlobalContext(
      userId,
      new Date().toISOString().split("T")[0],
      "snack",
    );
    if (dessertGlp1Context.isActive && !dessertGlp1Context.resolvedTargets) {
      return res.status(503).json({
        code: "GLP1_CONTEXT_UNAVAILABLE",
        message: "GLP-1 dessert targets could not be resolved safely.",
      });
    }
    const dessertGlp1Targets = dessertGlp1Context.resolvedTargets;

    // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
    let dietAdapted = false;
    let dietNotice = "";
    // Allergen-specific override for this request only. All other allergies remain enforced.
    let _overriddenDessertAllergens: string[] = [];
    if (userId) {
      const inputText = [specificDessert, flavorFamily, dessertCategory].filter(Boolean).join(' ');
      const safetyCheck = await enforceSafetyProfile(userId, {
        kind: "food_intent", requestedDish: [specificDessert, flavorFamily].filter(Boolean).join(" "),
        cuisine: dessertCategory,
      }, "dessert-creator", {
        safetyMode: safetyMode || "STRICT",
        overrideToken: overrideToken,
        correlationId: (req as any).id
      });
      if (safetyCheck.result === "BLOCKED") {
        console.log(`[DESSERT] Request blocked by safety policy; requestId=${(req as any).id ?? "unavailable"}`);
        return res.status(400).json({
          success: false,
          error: safetyCheck.message,
          safetyBlocked: true,
          blockedTerms: safetyCheck.blockedTerms,
          suggestion: safetyCheck.suggestion
        });
      }
      if (safetyCheck.result === "AMBIGUOUS") {
        return res.status(400).json({
          success: false,
          error: safetyCheck.message,
          safetyAmbiguous: true,
          ambiguousTerms: safetyCheck.ambiguousTerms,
          suggestion: safetyCheck.suggestion
        });
      }
      if (safetyCheck.result === "DIET_ADAPT") {
        dietAdapted = true;
        dietNotice = safetyCheck.message;
      }
      if (safetyCheck.overriddenAllergen) {
        _overriddenDessertAllergens = [safetyCheck.overriddenAllergen];
        console.log(`[DESSERT] Request-scoped safety override applied; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    // ── Load protocol envelope (drives all dietary enforcement) ───────────────
    const dessertEnvelope = (userId && userId !== "1")
      ? await loadGenerationProtocolEnvelope(userId)
      : buildGuestEnvelope();

    // Apply per-request culture override if provided (overrides saved cuisine profile for this generation only)
    const cultureOverride = req.body?.cultureOverride?.trim() || null;
    if (cultureOverride) {
      dessertEnvelope.cuisinePreference = cultureOverride;
      dessertEnvelope.cuisineIntensity =
        humanFoodContext.flavor.cuisineIntensity.value as any
        ?? dessertEnvelope.cuisineIntensity
        ?? "balanced";
    }

    const dessertProtocolBlock = enforceBeforeGenerate(dessertEnvelope, {
      generatorName: 'dessert_creator',
    }).combined;

    // 🎨 PALATE PREFERENCES: Load flavor preferences for seasoning/flavor guidance
    let palateGuidance = "\nFLAVOR STYLE: Use light, neutral flavoring suitable for serving to guests or family.";
    let sweetenerGuidance = "";
    let userDietaryRestrictions: string[] = [];
    let dessertMeasurementSystem: MeasurementSystem = "imperial";
    if (userId && userId !== "1") {
      try {
        const [user] = await db.select({
          palateSpiceTolerance: users.palateSpiceTolerance,
          palateSeasoningIntensity: users.palateSeasoningIntensity,
          palateFlavorStyle: users.palateFlavorStyle,
          flavorPreference: users.flavorPreference,
          heatPreference: users.heatPreference,
          medicalConditions: users.medicalConditions,
          dietaryRestrictions: users.dietaryRestrictions,
          measurementSystem: users.measurementSystem,
          countryCode: users.countryCode,
          preferredSweeteners: users.preferredSweeteners,
          avoidSweeteners: users.avoidSweeteners,
          sweetenerPreferences: users.sweetenerPreferences,
        }).from(users).where(eq(users.id, userId)).limit(1);
        
        if (user) {
          userDietaryRestrictions = (user.dietaryRestrictions as string[]) || [];
          dessertMeasurementSystem = resolveMeasurementSystem(user.measurementSystem, user.countryCode);
          if (!skipPalate && (user.flavorPreference || user.heatPreference || user.palateSpiceTolerance || user.palateSeasoningIntensity || user.palateFlavorStyle)) {
            const palatePrefs: PalatePreferences = {
              palateSpiceTolerance: user.palateSpiceTolerance as PalatePreferences['palateSpiceTolerance'],
              palateSeasoningIntensity: user.palateSeasoningIntensity as PalatePreferences['palateSeasoningIntensity'],
              palateFlavorStyle: user.palateFlavorStyle as PalatePreferences['palateFlavorStyle'],
              flavorPreference: user.flavorPreference,
              heatPreference: user.heatPreference,
              medicalConditions: (user.medicalConditions as string[]) || [],
            };
            palateGuidance = `\nFLAVOR PREFERENCES: ${buildPalateSection(palatePrefs)}`;
            console.log(`[DESSERT] Palate preferences loaded; requestId=${(req as any).id ?? "unavailable"}`);
          }
          // Sweetener allowlist — always enforced regardless of skipPalate
          // resolveSweetenerAllowlist falls back to sweetenerPreferences column
          // for users who haven't re-saved since the bridge was deployed
          const { preferred, avoidAll } = resolveSweetenerAllowlist(
            (user.preferredSweeteners as string[]) || [],
            (user.avoidSweeteners as string[]) || [],
            (user.sweetenerPreferences as string[]) || []
          );
          const block = buildSweetenerAllowlistBlock(preferred, avoidAll);
          if (block) {
            sweetenerGuidance = `\n${block}`;
            console.log(`[DESSERT] Sweetener policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
          }
        }
      } catch (err) {
        console.warn(`[DESSERT] PROFILE_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    } else if (skipPalate) {
      console.log(`[DESSERT] Neutral flavor policy applied; requestId=${(req as any).id ?? "unavailable"}`);
    }

    const serving = resolveDessertYield(servingSize, dessertCategory, cakeType === "wedding-cake");
    if (!serving) return res.status(400).json({ error: "Choose a valid recipe yield for this dessert." });
    const categoryLabel = CATEGORY_LABELS[dessertCategory] || dessertCategory;
    const flavorLabel = FLAVOR_LABELS[flavorFamily] || flavorFamily;
    const cakeStyleLabel = cakeStyle ? CAKE_STYLE_LABELS[cakeStyle] || cakeStyle : null;
    const cakeTypeLabel = cakeType ? CAKE_TYPE_LABELS[cakeType] || cakeType : null;
    // ── Builder diet override — REPLACES profile primary diet for this generation ──
    // Precedence: explicit dietOverride > dietaryPreferences (form picker) > profile diet.
    // Hard restrictions (allergies, medical, specialty, religious) remain enforced
    // through the protocol envelope regardless of this override.
    const { resolveEffectiveDiet } = await import("../services/resolveEffectiveDiet");
    const _effectiveDiet = resolveEffectiveDiet(dietOverride, userDietaryRestrictions);
    const dietaryRules = _effectiveDiet.length > 0
      ? _effectiveDiet.map((d: string) => d.replace(/-/g, " ")).join(", ")
      : Array.isArray(dietaryPreferences) && dietaryPreferences.length > 0
        ? dietaryPreferences.map((d: string) => d.replace(/-/g, " ")).join(", ")
        : "none specified";
    if (dietOverride) {
      console.log(`[DESSERT] Diet override applied; requestId=${(req as any).id ?? "unavailable"}`);
    }

    const isWeddingCake = cakeType === "wedding-cake";
    const isNakedCake = cakeStyle === "naked" || cakeStyle === "semi-naked";
    const isCelebrationCake = isWeddingCake || cakeType === "celebration-cake" || cakeType === "birthday-cake";

    const cakeRulesBlock = dessertCategory === "cake" ? `
🎂 CAKE-SPECIFIC RULES:
- Cake Style: ${cakeStyleLabel || "Classic Frosted"}
- Cake Type: ${cakeTypeLabel || "Standard cake"}
${isNakedCake ? `
NAKED/SEMI-NAKED CAKE REQUIREMENTS:
- Reduce frosting volume significantly (naked = minimal, semi-naked = thin layer showing cake layers)
- Favor lighter fillings: fresh fruit, mascarpone, whipped yogurt-cream, lemon curd, fresh berries
- Emphasize the cake layers themselves - they should be the star
- Use drip glazes or fresh fruit decoration instead of heavy buttercream
- The aesthetic is rustic, elegant, and naturally beautiful
` : ""}
${isWeddingCake ? `
WEDDING CAKE REQUIREMENTS:
- This is for a CELEBRATION - present it elegantly without "diet language"
- Guest count: ${serving.count} guests
- Recommended tiers: ${serving.tiers || 3} tiers
- Focus on sophistication: subtle flavors, elegant presentation
- Include a "perSliceNutrition" object with per-slice values (assume 1 oz slice)
- Nutrition should be realistic for celebration portions
- Fillings should complement the occasion: champagne, elderflower, rose, lavender work well
- Avoid anything that sounds "healthy" or "diet" - this is a wedding!
- Include "tiers" field in response indicating recommended tier count
${isNakedCake && serving.count > 100 ? `
⚠️ NAKED CAKE STRUCTURAL WARNING:
- For ${serving.count}+ guests with naked style, recommend SEMI-NAKED instead of fully naked
- Naked cakes at this scale need structural support
- Use sturdier sponge recipes and consider dowel support between tiers
- Include this structural guidance in the instructions
` : ""}
` : ""}
${isCelebrationCake && !isWeddingCake ? `
CELEBRATION CAKE REQUIREMENTS:
- This is for a special occasion - make it feel special
- Include a "perSliceNutrition" object with per-slice values
- Balance indulgence with quality ingredients
` : ""}
` : "";

    const dessertIdentifier = hasCustomDescription
      ? customDessertDescription.trim()
      : (specificDessert || `${flavorFamily} ${dessertCategory}`);

    // ── Dish Adaptation Layer (Phase 5) ──────────────────────────────────────
    // For named desserts, anchor identity and cross-reference active guardrails
    // so "cheesecake + diabetic" adapts the cheesecake rather than replacing it.
    // Only runs when the user has requested a specific named dessert.
    let _dessertDishDirective: DishAdaptationDirective | null = null;
    const _dessertIsNamed = !!(specificDessert?.trim() || hasCustomDescription);
    if (_dessertIsNamed) {
      try {
        const _dessertGuardrailCtx = buildGuardrailContext({
          dietaryIdentity: [
            ...dessertEnvelope.dietaryIdentity,
            ...userDietaryRestrictions,
          ],
          allergies: dessertEnvelope.allergies,
          overriddenAllergens:
            _overriddenDessertAllergens.length > 0 ? _overriddenDessertAllergens : undefined,
        });
        _dessertDishDirective = await getDishAdaptationDirective(
          dessertIdentifier,
          _dessertGuardrailCtx,
          "first_pass",
        );
        if (_dessertDishDirective) {
          console.log(`[DESSERT] Dish adaptation policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (dalErr) {
        console.warn(`[DESSERT] DISH_ADAPTATION_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    const chefAdaptBlock = dietAdaptOverride === true
      ? `\n${buildChefAdaptationBlock(getPrimaryDiet(userDietaryRestrictions))}\n`
      : "";

    const softOverrideBlock = userDietOverride === true
      ? `\n[USER DIET SOFT OVERRIDE: The user has explicitly chosen to create this dessert despite their dietary preference. You MUST create the specifically requested dessert. Keep the serving size realistic. Do NOT add additional non-compliant ingredients beyond what is inherent to this dessert type.]\n`
      : "";

    // ── Behavioral memory: soft preference hints ──────────────────────────────
    let dessertBehavioralMemorySection = "";
    if (userId && userId !== "1") {
      try {
        const behavioralProfile = await derivePreferenceProfile(userId);
        if (behavioralProfile) {
          dessertBehavioralMemorySection = buildBehavioralMemoryPromptSection(behavioralProfile, {
            activeConstraints: dessertEnvelope ?? null,
          });
          console.log(`[DESSERT] Behavioral preferences loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (err) {
        console.warn(`[DESSERT] BEHAVIORAL_PROFILE_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    const prompt = `
You are a master pastry chef + nutrition expert inside the My Perfect Meals system.
Generate a FULL structured dessert recipe.
${dessertProtocolBlock ? `\n${dessertProtocolBlock}\n` : ""}${_dessertDishDirective ? `\n${_dessertDishDirective.adaptationBlock}\n` : ""}${sweetenerGuidance}${dessertBehavioralMemorySection ? `\n${dessertBehavioralMemorySection}\n` : ""}${chefAdaptBlock}${softOverrideBlock}${strictMode === true ? `\n${buildStrictModeBlock(dessertIdentifier)}\n` : ""}
${humanFoodPrompt}

Return JSON ONLY, following this exact schema:

{
  "name": "",
  "category": "${dessertCategory || "dessert"}",
  "description": "",
  "ingredients": [
    {
      "name": "",
      "amount": "",
      "unit": ""
    }
  ],
  "instructions": "",
  "nutrition": {
    "calories": 0,
    "protein": 0,
    "carbs": 0,
    "starchyCarbs": 0,
    "fat": 0
  },
  "perServingNutrition": {
    "calories": 0, "protein": 0, "carbs": 0, "starchyCarbs": 0, "fat": 0
  },
  "servings": ${serving.count},
  ${dessertCategory === "cake" ? `"perSliceNutrition": {
    "calories": 0,
    "protein": 0,
    "carbs": 0,
    "starchyCarbs": 0,
    "fat": 0,
    "sliceSize": "1 oz"
  },
  "totalSlices": 0,${isWeddingCake ? `
  "tiers": ${serving.tiers || 3},` : ""}` : ""}
  "servingSize": "${serving.label}",
  "reasoning": "",
  "imageUrl": ""
}

CRITERIA:
${hasCustomDescription ? `- PRIMARY DESCRIPTION (highest priority): "${customDessertDescription.trim()}" — use this as the creative direction for the recipe. Create exactly what is described.
- Dessert CATEGORY (supplementary): "${categoryLabel || "derived from description"}"
- Flavor FAMILY (supplementary): "${flavorLabel || "derived from description"}"` : `- Dessert CATEGORY: "${categoryLabel}" (this defines the structure - pie, cake, cookies, etc.)
- Flavor FAMILY: "${flavorLabel}" (this defines the main taste direction)
- Specific dessert requested: "${specificDessert || "Create your own unique version"}"`}
- Dietary requirements: "${dietaryRules}"
- Number of servings: ${serving.count}
- Complete recipe yield: ${serving.label}. Ingredients and pan dimensions must make this entire dessert, not one eating portion.
- Return exact measured amounts, preferably grams for every ingredient (including zest, spices, salt and eggs). Do not use ranges, pinches, or "to taste". Display units are converted afterwards.
- nutrition is the estimated TOTAL for these complete recipe ingredients and this entire yield. Include every nutrient field as a finite nonnegative number. Do not multiply an already whole-recipe estimate by the serving count.
- perServingNutrition is derived by the server from those totals divided by ${serving.count}; it is not a second independent estimate.
${cakeRulesBlock}
GENERATION RULES:
1. If a specific dessert is named (e.g., "key lime pie"), create a HEALTHY version of that exact dessert.
2. If no specific dessert is named, CREATE a unique dessert using the category + flavor combination.
3. Instructions must be step-by-step baking/cooking directions.
4. Nutrition must be realistic and scaled for the total serving count (${serving.count} servings).
5. Reasoning explains why this dessert fits the flavor profile + dietary needs.
6. imageUrl should be a short descriptive image prompt (no quotes).
7. Apply all dietary requirements strictly (e.g., if "gluten-free" is specified, use NO gluten ingredients).
${dessertCategory === "cake" ? `8. For CAKES: Include "perSliceNutrition" with nutrition per 1 oz slice, and "totalSlices" with the number of slices.` : ""}
${palateGuidance}

${getMeasurementPromptBlock((dessertMeasurementSystem) as MeasurementSystem)}
- DO NOT include macro/nutrition data in ingredient rows - macros go in the nutrition object only
`;

    // Resolve request authority once. Every candidate and repair uses the same
    // person, overrides, full-recipe yield and authorization reservation.
    const dessertCreatorSystem =
      userId && userId !== "1" ? await resolveCreatorSystemForUser(userId) : null;
    let userConditions: string[] = [];
    if (userId && userId !== "1") {
      const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      userConditions = Array.isArray(dbUser?.healthConditions) ? dbUser.healthConditions : [];
    }
    type DessertResponse = { status: number; body: any };
    let firstFailure: DessertResponse | undefined;
    let nutritionRejected = false;
    const failure = (status: number, body: any): DessertResponse => ({ status, body });
    const generateDessert = async (candidatePrompt: string, signal?: AbortSignal) => {
      candidatePrompt += `\n\n${RECIPE_PREPARATION_GUIDANCE}`;
    const completion = await getOpenAI().chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: candidatePrompt }],
      response_format: { type: "json_object" },
    }, { signal });
    return JSON.parse(completion.choices[0]?.message?.content || "{}");
    };
    const validateDessert = async (rawMeal: any, signal?: AbortSignal): Promise<DessertResponse> => {
    let meal = rawMeal;
    if (meal && Array.isArray(meal.ingredients)) {
      meal.ingredients = normalizeGeneratedIngredientRows(meal.ingredients);
    }
    let originalMeasurementsValid =
      validateGeneratedIngredientMeasurements(meal?.ingredients);

    // Settle whole-recipe nutrition against ingredients before any protocol or
    // clinical gate. A nutrition rejection is never replaced by another AI request.
    const nutritionCheck = originalMeasurementsValid && meal?.servings === serving.count
      ? applyBatchNutritionReconciliation(meal, serving.count) : null;
    if (nutritionCheck && !nutritionCheck.ok) {
      nutritionRejected = true;
      return failure(422, {
        error: "Failed to verify dessert",
        message: unverifiedNutritionMessage(nutritionCheck.unresolved, req.body?.preferredLanguage),
        code: "DESSERT_NUTRITION_UNVERIFIED",
        retryable: true,
      });
    }

    // ── Post-gen protocol scan ──────────────────────────────────────────────
    const dessertScan = scanGeneratedOutput(meal, dessertEnvelope, {
      generatorName: 'dessert_creator',
      skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
      overriddenAllergens: _overriddenDessertAllergens.length > 0 ? _overriddenDessertAllergens : undefined,
    });
    if (!dessertScan.passed) {
        console.log(`[DESSERT] Generated result rejected by protocol; requestId=${(req as any).id ?? "unavailable"}`);
      return failure(400, {
        error: "PROTOCOL_VIOLATION",
        message: dessertScan.message,
        retryable: true,
      });
    }

    // ── Dish Identity Validator (Phase 5) ─────────────────────────────────────
    // Only runs for named desserts. A catastrophic deviation (completely wrong
    // culinary result) is surfaced as an explicit error — never silent fallback.
    if (_dessertIsNamed && meal) {
      try {
        const identityResult = validateDishIdentity(dessertIdentifier, meal, _dessertDishDirective);
        if (identityResult.catastrophicDeviation) {
          console.error(`[DESSERT] DISH_IDENTITY_REJECTED; requestId=${(req as any).id ?? "unavailable"}`);
          const conflictSummary = (_dessertDishDirective?.conflicts ?? [])
            .map(c => `${c.component} (${c.guardrail})`)
            .join(", ");
          return failure(400, {
            error: "DISH_IDENTITY_FAILURE",
            dishIdentityFailure: true,
            message:
              `We couldn't make "${dessertIdentifier}" within your current constraints` +
              (conflictSummary ? ` — conflicts: ${conflictSummary}` : "") +
              `. Rather than serve you a different dessert, we're being upfront: try adjusting your request or your safety settings.`,
            conflicts: _dessertDishDirective?.conflicts ?? [],
            retryable: true,
          });
        }
        console.log(`[DESSERT] Dish identity validated; requestId=${(req as any).id ?? "unavailable"}`);
      } catch (e) {
        console.warn(`[DESSERT] DISH_IDENTITY_VALIDATION_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
        return failure(422, { code: "DISH_IDENTITY_FAILURE", message: DESSERT_CHOICE_MESSAGES.identity, retryable: true });
      }
    }

    // Keep the full recipe and normalize its estimates before display conversion.
    const originalIngredients = Array.isArray(meal.ingredients) ? meal.ingredients.map((row: any) => ({ ...row })) : [];
    const nutritionDiscrepancies = dessertNutritionDiscrepancies(meal, serving.count);
    if (nutritionDiscrepancies.length) {
      console.warn("[DESSERT] Nutrition discrepancy", {
        requestId: (req as any).id,
        fields: nutritionDiscrepancies,
      });
    }
    meal = normalizeDessertRecipeNutrition({
      ...meal, ingredients: originalIngredients, recipeIngredientQuantities: originalIngredients,
    }, serving.count);
    const normalizedIngredients = normalizeIngredients(originalIngredients);
    meal.ingredients = normalizedIngredients;
    if (dessertCategory === "cake") {
      meal.totalSlices = serving.count;
      meal.perSliceNutrition = { ...meal.perServingNutrition, sliceSize: "1 slice" };
    }

    // Creator System 2-pass transformation — applied after all safety checks and normalization.
    if (userId && userId !== "1") {
      meal = await applyCreatorTransformation(meal, dessertCreatorSystem!, "dessert");
    }
    // Transformations may change totals; derive portions again without scaling
    // the whole-recipe totals or ingredient quantities a second time.
    meal = normalizeDessertRecipeNutrition(meal, serving.count);
    if (dessertCategory === "cake") {
      meal.totalSlices = serving.count;
      meal.perSliceNutrition = { ...meal.perServingNutrition, sliceSize: "1 slice" };
    }

    // Universal final gate: validate the exact transformed dessert, permit one
    // same-context repair, then validate the exact object returned to the client.
    const { validateHumanFoodCandidate } = await import("../services/humanFoodContext/finalValidation");
    const { enforceFinalCreatorCandidates } = await import(
      "../services/humanFoodContext/enforceFinalCreatorCandidates"
    );
    const { validateMealForDiet: validateDessertForGlp1 } = await import("../services/guardrails");
    const { validateDiabeticMeal } = await import("../services/guardrails/validators/diabeticValidator");
    const requestedDessert = _dessertIsNamed ? dessertIdentifier : undefined;
    const requestedCategory = String(dessertCategory || "dessert").toLowerCase();
    const toFinalDessertCandidate = (candidate: any) => {
      const text = [
        candidate?.name,
        candidate?.description,
        ...(candidate?.ingredients ?? []).map((item: any) =>
          typeof item === "string" ? item : item?.name ?? item?.item ?? "",
        ),
        ...(Array.isArray(candidate?.instructions)
          ? candidate.instructions
          : [candidate?.instructions ?? ""]),
      ].join(" ").toLowerCase();
      const evidenced = (field: { available: boolean; value: string | null }) =>
        field.available && field.value && text.includes(field.value.toLowerCase())
          ? field.value
          : undefined;
      const protocolProof = scanGeneratedOutput(candidate, dessertEnvelope, {
        generatorName: "dessert_creator_final_evidence",
        skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
        overriddenAllergens: _overriddenDessertAllergens.length
          ? _overriddenDessertAllergens
          : undefined,
      });
      // Clinical meal checks apply to one eating portion, not the entire pan.
      // The unchanged final gate separately verifies totals, portions and exact yield.
      const personalNutrition = candidate?.perServingNutrition ?? {};
      const glp1Proof = dessertGlp1Targets
        ? validateDessertForGlp1({
            name: String(candidate?.name ?? ""),
            ingredients: (candidate?.ingredients ?? []).map((item: any) => ({
              name: String(typeof item === "string" ? item : item?.name ?? item?.item ?? ""),
            })),
            macros: {
              calories: Number(personalNutrition.calories),
              protein: Number(personalNutrition.protein),
              carbs: Number(personalNutrition.carbs),
              fat: Number(personalNutrition.fat),
            },
          }, null, undefined, true, dessertGlp1Targets).isValid
        : undefined;
      const diabetesActive = humanFoodContext.safety.healthConditions.some((condition) =>
        condition.toLowerCase().includes("diabet"),
      );
      const diabetesProof = diabetesActive
        ? validateDiabeticMeal({
            name: String(candidate?.name ?? ""),
            ingredients: candidate?.ingredients ?? [],
            macros: {
              calories: Number(personalNutrition.calories),
              protein: Number(personalNutrition.protein),
              carbs: Number(personalNutrition.carbs),
              fat: Number(personalNutrition.fat),
            },
          } as any).isValid
        : undefined;
      return {
        ...candidate,
        category: candidate?.category,
        nutrition: {
          calories: Number(personalNutrition.calories),
          protein: Number(personalNutrition.protein),
          carbs: Number(personalNutrition.carbs),
          fat: Number(personalNutrition.fat),
          starchyCarbs: Number(personalNutrition.starchyCarbs),
        },
        evidence: {
          sourceType: "generated_recipe" as const,
          ingredientEvidence: "structured_generation" as const,
          preparationEvidence: "structured_generation" as const,
          nutritionEvidence: "structured_generation" as const,
          dietaryIdentityCompliant: protocolProof.passed,
          clinicalDirectivesCompliant: undefined,
          glp1Compliant: glp1Proof,
          diabetesCompliant: diabetesProof,
          cuisine: evidenced(humanFoodContext.flavor.cuisine),
          cuisineIntensity: evidenced(humanFoodContext.flavor.cuisineIntensity),
          heat: evidenced(humanFoodContext.flavor.heat),
          seasoningIntensity: evidenced(humanFoodContext.flavor.seasoningIntensity),
          broadFlavor: evidenced(humanFoodContext.flavor.broadFlavor),
          flavorStyle: evidenced(humanFoodContext.flavor.flavorStyle),
        },
      };
    };
    const validateFinalDessertBase = (candidate: any): HumanFoodFinalValidationResult => {
      const result = validateHumanFoodCandidate(toFinalDessertCandidate(candidate), humanFoodContext, {
        requestedDish: requestedDessert,
        requestedCategory,
        dishDirective: _dessertDishDirective,
        executionState: humanFoodExecutionState,
      });
      const nutrition = candidate?.nutrition ?? {};
      const perServing = candidate?.perServingNutrition ?? {};
      const nutritionKeys = ["calories", "protein", "carbs", "fat", "starchyCarbs"];
      const finiteNutrition = [...nutritionKeys.map((key) => nutrition[key]), ...nutritionKeys.map((key) => perServing[key])]
        .every((value) => typeof value === "number" && Number.isFinite(value));
      const scalingMatches = finiteNutrition &&
        candidate?.servings === serving.count &&
        nutritionKeys.every((key) =>
          Math.abs(nutrition[key] - perServing[key] * serving.count) <= 1,
        );
      const categoryMatches =
        String(candidate?.category ?? "").toLowerCase() === requestedCategory;
      const servingMatches = candidate?.servingSize === serving.label;
      const preparation = validateRecipePreparation(candidate, { strictIngredientForms: true });
      const recipeComplete = hasCulinaryEvidence(candidate) && preparation.isValid;
      const preparationHint = preparation.errors.length
        ? `Correct ingredient-form/preparation inconsistencies without relabeling quantities or nutrition: ${preparation.errors.join("; ")}`
        : "Return the complete baking or preparation instructions for the entire requested dessert yield.";
      if (finiteNutrition && scalingMatches && categoryMatches && servingMatches && recipeComplete) return result;
      const preserveOutcome: HumanFoodFinalValidationResult["outcome"] =
        result.outcome === "blocked" || result.outcome === "review_required"
          ? result.outcome
          : "repairable";
      return {
        ...result,
        outcome: preserveOutcome,
        findings: [
          ...result.findings,
          ...(!recipeComplete ? [{
            dimension: "dish_identity" as const, outcome: "repairable" as const,
            code: "final_recipe_incomplete", message: DESSERT_CHOICE_MESSAGES.incomplete,
            assurance: "structured_evidence" as const, repairHint: preparationHint,
          }] : []),
          ...(!finiteNutrition || !scalingMatches ? [{
            dimension: "nutrition" as const, outcome: "repairable" as const,
            code: "final_nutrition_invalid", message: "Final nutrition must contain finite, correctly scaled total and per-serving values.",
            assurance: "structured_evidence" as const, repairHint: "Return numeric total and per-serving nutrition that multiply to the requested serving count.",
          }] : []),
          ...(!categoryMatches ? [{
            dimension: "dish_identity" as const, outcome: "repairable" as const,
            code: "final_category_mismatch", message: "Final dessert category changed.",
            assurance: "structured_evidence" as const, repairHint: `Keep category "${requestedCategory}".`,
          }] : []),
          ...(!servingMatches ? [{
            dimension: "nutrition" as const, outcome: "repairable" as const,
            code: "final_serving_mismatch", message: "Final serving size changed.",
            assurance: "structured_evidence" as const, repairHint: `Keep servingSize "${serving.label}" and scale nutrition to it.`,
          }] : []),
        ],
        repairInstructions: preserveOutcome === "repairable" ? [
          ...result.repairInstructions,
          ...(!recipeComplete ? [preparationHint] : []),
          ...(!finiteNutrition || !scalingMatches ? ["Return numeric total and per-serving nutrition that multiply to the requested serving count."] : []),
          ...(!categoryMatches ? [`Keep category "${requestedCategory}".`] : []),
          ...(!servingMatches ? [`Keep servingSize "${serving.label}" and scale nutrition to it.`] : []),
        ] : [],
      };
    };
    const validateFinalDessert = (candidate: any): HumanFoodFinalValidationResult =>
      enforceGeneratedMeasurementValidation(
        validateFinalDessertBase(candidate),
        candidate?.ingredients,
        originalMeasurementsValid,
      );

    const finalDessertEnforcement = await enforceFinalCreatorCandidates({
      candidates: [meal],
      validate: validateFinalDessert,
      repair: async (repairInstructions) => {
        let repaired = await generateDessert(
              `${prompt}\n\nRepair this rejected dessert without changing the requested dessert identity, ` +
              `serving count, cuisine, flavor, sweetness, or texture.\n` +
              `${JSON.stringify(meal)}\n\n${repairInstructions.join("\n")}`,
          signal,
        );
        if (repaired && Array.isArray(repaired.ingredients)) {
          repaired.ingredients = normalizeGeneratedIngredientRows(repaired.ingredients);
        }
        originalMeasurementsValid =
          validateGeneratedIngredientMeasurements(repaired?.ingredients);
        if (!originalMeasurementsValid) return [];
        if (dessertCreatorSystem) {
          repaired = await applyCreatorTransformation(repaired, dessertCreatorSystem, "dessert");
        }
        // Repaired ingredients need the same ingredient-based nutrition check.
        if (repaired?.servings === serving.count &&
            !applyBatchNutritionReconciliation(repaired, serving.count).ok) return [];
        const repairedOriginalIngredients = Array.isArray(repaired.ingredients)
          ? repaired.ingredients.map((row: any) => ({ ...row })) : [];
        repaired = normalizeDessertRecipeNutrition({
          ...repaired, ingredients: repairedOriginalIngredients, recipeIngredientQuantities: repairedOriginalIngredients,
        },
          serving.count);
        repaired.ingredients = normalizeIngredients(repairedOriginalIngredients);
        if (dessertCategory === "cake") {
          repaired.totalSlices = serving.count;
          repaired.perSliceNutrition = { ...repaired.perServingNutrition, sliceSize: "1 slice" };
        }
        return [repaired];
      },
    });
    if (finalDessertEnforcement.accepted.length === 0) {
      const validations = finalDessertEnforcement.validations.map(({ result }) => result);
      const reviewRequired = validations.some(({ outcome }) => outcome === "review_required");
      return failure(reviewRequired ? 409 : 422, {
        code: reviewRequired
          ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
          : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
        status: reviewRequired ? "review_required" : "blocked",
        message: "No dessert passed universal final validation.",
        retryable: false,
        findings: validations.flatMap(({ findings }) => findings),
        authoritativeContextFingerprint: humanFoodContext.internalFingerprint,
      });
    }
    meal = finalDessertEnforcement.accepted[0];
    if (validateFinalDessert(meal).outcome !== "pass") {
      return failure(422, {
        code: "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
        message: "The final dessert response did not pass universal validation.",
        retryable: false,
      });
    }

    // Repair/transformation output must pass the original protocol and dish
    // checks too, not just a copied compliance label.
    const finalProtocol = scanGeneratedOutput(meal, dessertEnvelope, {
      generatorName: "dessert_creator_final",
      skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
      overriddenAllergens: _overriddenDessertAllergens.length ? _overriddenDessertAllergens : undefined,
    });
    if (!finalProtocol.passed || (_dessertIsNamed &&
        validateDishIdentity(dessertIdentifier, meal, _dessertDishDirective).catastrophicDeviation)) {
      return failure(422, { code: "HUMAN_FOOD_FINAL_VALIDATION_FAILED", message: DESSERT_CHOICE_MESSAGES.finalChecks, retryable: true });
    }
    const ingredientNames = meal.ingredients.map((row: any) => String(row.name ?? row.item ?? "").toLowerCase());
    // Preserve the existing legacy badge adapter. These display badges are
    // not the request's clinical authority or a substitute for final checks.
    const constraints: any = {
      lowGlycemicMode: dietaryPreferences?.includes("low-sugar") || false,
      conditions: userConditions,
    };
    const medicalBadges = computeMedicalBadges(constraints, ingredientNames);
    const alphaGalBadge = computeAlphaGalBadge(`${meal.name || ""} ${meal.description || ""}`, ingredientNames, userConditions);
    const { complianceSection: dessertCompliance, dietClassification: dessertDietClass } =
      buildMealComplianceBundle(meal, dessertEnvelope, { isChefAdapted: dietAdapted });
    if (typeof meal?.name !== "string" || !meal.name.trim()) {
      throw new Error("Final dessert output is empty");
    }
    return { status: 200, body: {
      ...meal,
      imageUrl: null,
      medicalBadges,
      ...(alphaGalBadge && { alphaGalBadge }),
      ...(dietAdapted && { dietAdapted: true, dietNotice }),
      complianceSection: dessertCompliance,
      dietClassification: dessertDietClass,
      meta: {
        dessertCategory,
        flavorFamily,
        specificDessert,
        servingSize,
        cakeStyle: dessertCategory === "cake" ? cakeStyle : undefined,
        cakeType: dessertCategory === "cake" ? cakeType : undefined,
        dietaryPreferences,
      },
    } };
    };

    // This is the existing Craving/Create a Dish coordinator, with Dessert's
    // generator and complete Dessert release path as its callbacks.
    const releaseDesserts = async (candidates: any[], signal?: AbortSignal) => {
      const accepted: any[] = [];
      for (const candidate of candidates) {
        if (signal?.aborted) break;
        try {
          const result = await validateDessert(candidate, signal);
          if (result.status === 200) accepted.push(result.body);
          else firstFailure ??= result;
        } catch (error: any) {
          if (error instanceof DessertNutritionError &&
              error.fields.some(field => field.startsWith("nutrition."))) nutritionRejected = true;
          firstFailure ??= failure(error instanceof DessertNutritionError ? 422 : 500, {
            error: "Failed to verify dessert",
            ...(error instanceof DessertNutritionError ? { code: error.code } : {}),
          });
        }
      }
      return accepted;
    };
    const threeChoiceMode = choiceCount === 3;
    let choices: any[];
    if (threeChoiceMode) {
      const result = await fillFinalCreateDishChoices({
        initial: [], initialCandidates: [], maxRefillCalls: 4,
        signature: dessertChoiceSignature,
        deadlineAt: Date.now() + 100_000,
        // Three planned recipes. The spare call never replaces a nutrition rejection.
        generate: async (call, excludedNames, signal) => call > 3 && nutritionRejected ? [] : [await generateDessert(
          `${prompt}\n\nDESSERT CHOICE ATTEMPT ${call}:\n` +
          `Create one complete recipe, preserving every requested dessert, flavor, texture, sweetness, ` +
          `cake style, pan size and batch yield above. Where the request permits, vary meaningful base ` +
          `ingredients or preparation, not merely names, garnishes or quantities. Never switch to an ` +
          `unrelated dessert or relax any safety rule to supply variety.\n` +
          `Do not repeat these previously attempted recipes: ${JSON.stringify(excludedNames)}.`,
          signal,
        )],
        validate: releaseDesserts,
      });
      choices = result.choices.map((meal) => ({ ...meal, id: `dessert-choice-${randomUUID()}` }));
    } else {
      // Retain the legacy single-recipe API for older clients and saved results.
      choices = await releaseDesserts([await generateDessert(prompt)]);
    }
    if (!choices.length) {
      const rejected = firstFailure ?? failure(422, {
        code: "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
        message: DESSERT_CHOICE_MESSAGES.budget,
        retryable: true,
      });
      return res.status(rejected.status).json(rejected.body);
    }
    // Only distinct, fully validated recipes get images, using their final
    // ingredients (including any repair), never a discarded candidate's image.
    await Promise.all(choices.map(async (meal) => {
      try {
        meal.imageUrl = await generateMealImageUnified(meal.name,
          meal.ingredients.map((row: any) => String(row.name ?? row.item ?? "").toLowerCase()), "dessert");
      } catch {
        meal.imageUrl = null;
      }
    }));
    await humanFoodRequestScope.completeAuthorization();
    if (userId && userId !== "1") {
      emitActivityEvent({
        ownerUserId: String(userId), eventType: "dessert_generated",
        eventClass: "usage", sourceFeature: "dessert_creator",
        metadata: { dessertCategory, flavorFamily, specificDessert },
      }).catch((err) => console.error("[ActivityEvents]", err.message));
    }
    return res.json(threeChoiceMode ? {
      choices, requestedChoiceCount: 3,
      ...(choices.length < 3 ? {
        choiceNotice: `Only ${choices.length} distinct dessert${choices.length === 1 ? "" : "s"} passed the recipe, dietary, safety and serving checks within this request's generation budget. Only validated recipes are shown.`,
      } : {}),
    } : choices[0]);
  } catch (err: any) {
    if (err instanceof DessertNutritionError) {
      console.warn("[DESSERT] Recipe nutrition invalid", {
        requestId: (req as any).id,
        fields: err.fields,
      });
    }
    console.error("Dessert Creator Error:", err);
    const status = Number.isInteger(err?.status) ? err.status : 500;
    return res.status(status).json({
      error: status === 500 ? "Failed to create dessert" : err.message,
      ...(err?.code ? { code: err.code } : {}),
    });
  } finally {
    await humanFoodRequestScope?.releaseAuthorization();
  }
});

export default dessertCreatorRouter;
