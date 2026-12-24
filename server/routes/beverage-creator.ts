import { resolveMeasurementSystem } from "@shared/units";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import { getMeasurementPromptBlock, MeasurementSystem } from "../../shared/units";
import { computeMedicalBadges, computeAlphaGalBadge } from "../services/medicalBadges";
import { normalizeIngredients } from "../services/ingredientNormalizer";
import { validateGeneratedIngredientMeasurements } from "../services/calorieEstimator";
import { applyBatchNutritionReconciliation } from "../services/recipeNutritionReconciliation";
import { enforceGeneratedMeasurementValidation } from "../services/humanFoodContext/generatedMeasurementValidation";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import { enforceSafetyProfile } from "../services/safetyProfileService";
import { buildPalateSection, PalatePreferences } from "../services/promptBuilder";
import { resolveDietCategoryStrategy, type DietCategoryStrategy } from "../services/allergyGuardrails";
import { scanGeneratedOutput, buildMealComplianceBundle } from "../services/protocolEnvelope";
import { getActiveNutritionContext, type BuilderKey } from "../services/nutritionContext/getActiveNutritionContext";
import { type UserProtocolEnvelope } from "../services/protocolEnvelope";
import { derivePreferenceProfile, buildBehavioralMemoryPromptSection } from "../services/behavioralMemoryService";
import { resolveCreatorSystemForUser } from "../services/creatorSystems/resolveCreatorSystemForUser";
import { applyCreatorTransformation } from "../services/creatorSystems/applyCreatorTransformation";
import { generateMealImageUnified } from "../services/mealImageGenerator";
import { emitActivityEvent } from "../services/coaching/activityEvents";
import {
  buildBeveragePromptBlocks,
  containsAlcoholContent,
  validateBeverageOutput,
  attemptBeverageAutoFix,
} from "../services/guardrails/beverageMedicalRules";
import { buildAcePromptBlock } from "../services/ace/buildAcePromptBlock";
import { resolveGLP1GlobalContext } from "../services/glp1/resolveGLP1GlobalContext";
import { getLanguageInstruction } from "../utils/languageInstruction";
import { getDishAdaptationDirective, buildGuardrailContext } from "../services/dishAdaptation/dishAdaptationLayer";
import { validateDishIdentity } from "../services/dishAdaptation/dishIdentityValidator";
import type { DishAdaptationDirective } from "../services/dishAdaptation/types";
import {
  BEVERAGE_DIET_FIT_EXPLANATION_INSTRUCTION,
  ensureBeverageDietTitle,
} from "../services/beverageTitle";
import {
  buildBeverageAlternativePrompt,
  getBeverageRejectionKind,
  getKnownBeverageProtocolName,
  shouldOfferBeverageAlternatives,
  type BeverageProtocolRejection,
} from "../services/beverageAlternativeSupport";
import { verifyHydrationHandoff } from "../services/hydration/hydrationHandoffService";
import { resolveHydrationDay } from "../services/hydration/hydrationDay";
import { getCurrentLiquidNutritionProtocol } from "../services/hydration/liquidNutritionProtocolService";
import {
  buildHydrationConsideredForYou,
  buildLiquidNutritionPromptBlock,
  validateLiquidNutritionOutput,
} from "../services/hydration/hydrationContextService";
import { getAuthUserId } from "../utils/getAuthUserId";
import type {
  HumanFoodFinalValidationResult,
  HumanFoodValidationFinding,
} from "../../shared/humanFoodValidation";
import type { HumanFoodRequestScope } from "../services/humanFoodContext/requestScope";
import { oncologyBeverageCategoryRules, oncologyBeverageViolations, withOncologyBeverageProof } from "../services/guardrails/prompt/oncologyRecommendationContext";

const scanBeverageOutput: typeof scanGeneratedOutput = (meal, envelope, options) =>
  withOncologyBeverageProof(scanGeneratedOutput(meal, envelope, options), meal, envelope);

// ─────────────────────────────────────────────────────────────────────────────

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

const beverageCreatorRouter = Router();

const SERVING_MULTIPLIERS: Record<string, { count: number; label: string }> = {
  single: { count: 1, label: "1 drink" },
  two: { count: 2, label: "2 drinks" },
  pitcher: { count: 5, label: "Pitcher (4–6 drinks)" },
  party: { count: 10, label: "Party Batch (8–12 drinks)" },
};

const CATEGORY_LABELS: Record<string, string> = {
  cocktail: "Cocktail",
  "dive-bar": "Dive Bar",
  mocktail: "Mocktail",
  smoothie: "Smoothie",
  "protein-shake": "Protein Shake",
  milkshake: "Milkshake",
  coffee: "Coffee Drink",
  tea: "Tea Drink",
  frozen: "Frozen Drink",
  hydration: "Hydration Drink",
};

const ATHLETE_CATEGORY_POLICY: Record<string, string> = {
  "clear-protein-drink": "protein-shake",
  "electrolyte-drink": "hydration",
  "creatine-drink": "hydration",
  "pre-workout-style-drink": "hydration",
  "recovery-shake": "protein-shake",
  "meal-replacement-shake": "protein-shake",
  "coffee-green-tea-performance": "coffee",
  "frozen-performance-drink": "frozen",
};

const FLAVOR_LABELS: Record<string, string> = {
  citrus: "Citrus",
  berry: "Berry",
  tropical: "Tropical",
  chocolate: "Chocolate",
  vanilla: "Vanilla",
  coffee: "Coffee",
  caramel: "Caramel",
  herbal: "Herbal",
  spicy: "Spicy",
};

const isDev = process.env.NODE_ENV === "development";

// Beverage-only duplicate protection. Different names or garnish amounts do
// not turn the same drink into another choice; preparation can distinguish it.
function isDistinctBeverageChoice(candidate: any, previous: any[]): boolean {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const identity = (drink: any) => {
    const ingredients = new Set<string>((drink.ingredients ?? [])
      .map((item: any) => normalize(String(typeof item === "string" ? item : item?.name ?? "")))
      .filter((name: string) => name &&
        !/^(water|ice|ice cubes|cold water|filtered water)$|\bgarnish\b|\b(wedge|twist|sprig)s?\b/.test(name)));
    const instructions = Array.isArray(drink.instructions)
      ? drink.instructions.join(" ") : String(drink.instructions ?? "");
    // Incidental "stir before serving" cannot distinguish two shaken drinks.
    const method = /\bblend\w*/i.test(instructions) ? "blended"
      : /\bfreez\w*/i.test(instructions) ? "frozen"
      : /\b(brew|steep)\w*/i.test(instructions) ? "brewed"
      : /\b(simmer|boil)\w*/i.test(instructions) ? "heated"
      : "mixed";
    return { ingredients, method };
  };
  const current = identity(candidate);
  if (!current.ingredients.size) return previous.length === 0;
  return previous.every((drink) => {
    if (normalize(drink.name) === normalize(candidate.name)) return false;
    const other = identity(drink);
    const overlap = [...current.ingredients].filter((name) => other.ingredients.has(name)).length;
    const union = new Set([...current.ingredients, ...other.ingredients]).size;
    return !union || overlap / union < 0.8 || current.method !== other.method;
  });
}

// ── Classify free-text description into a beverage category ──────────────────
// Used when hasCustomDesc is true so the prompt gets the same category-specific
// rules as the dropdown path. Never guesses food — defaults to "frozen" for
// blended drinks and "cocktail" as a last resort.
function classifyBeverageIntent(text: string): string | null {
  const t = text.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  if (/\b(clear protein|proteina transparente)\b/.test(t)) return "clear-protein-drink";
  if (/\b(meal replacement|sustituto de comida)\b/.test(t)) return "meal-replacement-shake";
  if (/\b(protein[- ]shake|batido de proteina|mass gainer)\b/.test(t)) return "protein-shake";
  if (/\b(recovery shake|batido de recuperacion|post[- ]workout shake)\b/.test(t)) return "recovery-shake";
  if (/\b(milkshake|milk shake|ice cream shake|malteada)\b/.test(t)) return "milkshake";
  if (/\b(smoothie|smoothies|acai|licuado|banana shake)\b/.test(t)) return "smoothie";
  if (/\b(mocktails?|coctel sin alcohol|virgin (?:mojito|margarita|daiquiri|pina colada|cocktail))\b/.test(t)) return "mocktail";
  if (/\b(dive[- ]bar|neighborhood bar|bar drink)\b/.test(t)) return "dive-bar";
  if (/\b(margarita|daiquiri|mojito|martini|sangria|cosmo|cosmopolitan|whiskey sour|negroni|spritz|mimosa|bloody mary|pina colada|rum|ron|vodka|gin|ginebra|tequila|whiskey|whisky|bourbon|wine|vino|beer|cerveza|champagne|cocktail|coctel)\b/.test(t.replace(/\b(?:ginger beer|root beer|cerveza de jengibre)\b/g, ""))) return /\b(alcohol[- ]free|non[- ]alcoholic|no alcohol|sin alcohol|zero[- ]proof)\b/.test(t) ? "mocktail" : "cocktail";
  if (/\b(matcha|chai|green tea|black tea|herbal tea|iced tea|tea|te verde|te negro)\b/.test(t)) return "tea";
  if (/\b(latte|espresso|cold brew|americano|cappuccino|macchiato|frappuccino|coffee|cafe)\b/.test(t)) return "coffee";
  if (/\b(creatine|creatina)\b/.test(t)) return "creatine-drink";
  if (/\b(pre[- ]workout|preentreno)\b/.test(t)) return "pre-workout-style-drink";
  if (/\b(ginger beer|root beer|cerveza de jengibre|lemonade|juice|agua fresca|electrolytes?|hydration|sports drink|kombucha|infused water|electrolitos|hidratacion|limonada|jugo)\b/.test(t)) return "hydration";
  if (/\b(frozen|slushie|slush|frappe|blended|icee|granizado)\b/.test(t)) return "frozen";
  return null;
}

beverageCreatorRouter.post("/", async (req, res) => {
  if (isDev) console.log("[BEVERAGE] POST request received");
  let humanFoodRequestScope: HumanFoodRequestScope | undefined;
  try {
    // Only the two beverage pages explicitly opt in. All other callers keep
    // the existing response shape, retry policy, and single-result behavior.
    const threeChoiceMode = req.body?.choiceCount === 3;
    const userId = getAuthUserId(req);
    const {
      beverageCategory,
      flavorFamily,
      specificDrink,
      customBeverageDescription,
      athletePerformanceGoal,
      servingSize,
      dietaryPreferences,
      safetyMode,
      overrideToken,
      skipPalate,
      dietAdaptOverride,
      userDietOverride,
      dietOverride,          // builder hub diet override — replaces profile primary diet
      cultureOverride: _cultureOverride,
      cuisineOverride: _cuisineOverride,
      hydrationHandoff,
      advisoryOverrideToken,
      governanceOverrideToken,
      actionRequest: _actionRequest,
      authorizationAction: _authorizationAction,
    } = req.body ?? {};

    let trustedHydrationHandoff: ReturnType<typeof verifyHydrationHandoff> | null = null;
    if (hydrationHandoff) {
      try {
        trustedHydrationHandoff = verifyHydrationHandoff({
          token: String(hydrationHandoff),
          userId,
        });
      } catch (error) {
        const code = error instanceof Error ? error.message : "";
        const status = code === "HYDRATION_HANDOFF_WRONG_ACCOUNT"
          ? 403
          : code === "HYDRATION_HANDOFF_EXPIRED"
            ? 410
            : 400;
        return res.status(status).json({
          error: code === "HYDRATION_HANDOFF_EXPIRED"
            ? "This Hydration handoff has expired. Return to My Perfect Hydration Center to start again."
            : "This Hydration handoff is not valid for the current account.",
        });
      }
    }

    // Accept either key name — some clients send cuisineOverride, others cultureOverride
    const cultureOverride: string | undefined = (_cultureOverride || _cuisineOverride) ?? undefined;

    const hasCustomDesc = typeof customBeverageDescription === "string" && customBeverageDescription.trim().length > 0;

    if (!hasCustomDesc && !beverageCategory) {
      return res.status(400).json({ error: "Beverage category is required" });
    }

    if (!hasCustomDesc && !flavorFamily) {
      return res.status(400).json({ error: "Flavor family is required" });
    }

    const { createHumanFoodRequestScope } = await import("../services/humanFoodContext/requestScope");
    const { buildCreatorHumanFoodPrompt, validateCreatorHumanFoodResult } = await import("../services/humanFoodContext/adapters");
    const { resolveRequestDietOverride } = await import("../services/humanFoodContext/requestDiet");
    // Bind acknowledgement to the route's actual request, never a body field
    // that could describe a different drink.
    const canonicalActionRequest = hasCustomDesc
      ? customBeverageDescription.trim()
      : [beverageCategory, flavorFamily, specificDrink].filter(Boolean).join(" ").trim();
    const canonicalAdvisoryToken = typeof advisoryOverrideToken === "string"
      ? advisoryOverrideToken
      : typeof governanceOverrideToken === "string"
        ? governanceOverrideToken
        : null;
    humanFoodRequestScope = createHumanFoodRequestScope({
      actorUserId: userId,
      subjectUserId: userId,
      creator: "beverage_creator",
      correlationId: (req as any).id,
      dietOverride: resolveRequestDietOverride(dietOverride, dietaryPreferences),
      cuisine: typeof cultureOverride === "string" ? cultureOverride : null,
      cuisineIntensity: typeof req.body.cuisineIntensity === "string" ? req.body.cuisineIntensity : null,
      actionRequest: canonicalActionRequest,
      authorizationAction: "beverage_creator",
      advisoryOverrideToken: canonicalAdvisoryToken,
    });
    const humanFoodContext = await humanFoodRequestScope.resolve();
    const humanFoodExecutionState = humanFoodRequestScope.executionState;
    const {
      recordRejectedHumanFoodCandidate,
      buildRejectedCandidatePrompt,
    } = await import("../services/humanFoodContext/requestExecutionState");
    if (humanFoodContext.status === "review_required" || humanFoodContext.status === "blocked") {
      return res.status(409).json({
        code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
        status: humanFoodContext.status,
        message: humanFoodContext.notices[0] || "Required food context could not be resolved safely.",
      });
    }
    const humanFoodPrompt = buildCreatorHumanFoodPrompt("beverage_creator", humanFoodContext);

    let dietAdapted = false;
    let dietNotice = "";
    // Allergen-specific override for this request only. All other allergies remain enforced.
    let _overriddenBeverageAllergens: string[] = [];
    if (userId) {
      const inputText = [customBeverageDescription, specificDrink, flavorFamily, beverageCategory].filter(Boolean).join(' ');
      const safetyCheck = await enforceSafetyProfile(userId, {
        kind: "food_intent", requestedDish: [customBeverageDescription, specificDrink, flavorFamily].filter(Boolean).join(" "),
        cuisine: beverageCategory,
      }, "beverage-creator", {
        safetyMode: safetyMode || "STRICT",
        overrideToken: overrideToken,
        correlationId: (req as any).id
      });
      if (safetyCheck.result === "BLOCKED") {
        console.log(`[BEVERAGE] Request blocked by safety policy; requestId=${(req as any).id ?? "unavailable"}`);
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
        _overriddenBeverageAllergens = [safetyCheck.overriddenAllergen];
        console.log(`[BEVERAGE] Request-scoped safety override applied; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    // ── Load unified nutrition context (protocol + active builder) ────────────
    const beverageContext = await getActiveNutritionContext(userId);
    const beverageEnvelope = beverageContext.envelope;
    const beverageProtocolBlock = beverageContext.combinedBlock;
    console.log(`[BEVERAGE] Nutrition policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
    const hydrationDay = await resolveHydrationDay({ subjectUserId: userId });
    const activeLiquidProtocol = await getCurrentLiquidNutritionProtocol({
      userId,
      localDate: hydrationDay.localDate,
    });
    if (activeLiquidProtocol?.status === "active" && !activeLiquidProtocol.handoffAllowed) {
      return res.status(409).json({
        error: "LIQUID_NUTRITION_VERIFICATION_REQUIRED",
        message:
          "Your active Liquid Nutrition instructions must be professionally verified and complete before Beverage Creator can safely use them.",
        consideredForYou: buildHydrationConsideredForYou({
          envelope: beverageEnvelope,
          builder: beverageContext.builder,
          liquidProtocol: activeLiquidProtocol,
        }),
      });
    }
    const liquidNutritionBlock = buildLiquidNutritionPromptBlock(activeLiquidProtocol);
    const hydrationHandoffBlock = trustedHydrationHandoff
      ? `\nVERIFIED HYDRATION HUB HANDOFF (${trustedHydrationHandoff.door}):\n${trustedHydrationHandoff.description}\nRe-resolve and enforce all current saved constraints; the handoff is intent only.\n`
      : "";

    let palateGuidance = "\nFLAVOR STYLE: Use light, neutral flavoring suitable for serving to guests or family.";
    let dietCategoryStrategy: DietCategoryStrategy = {
      conflictLevel: 'none',
      effectiveCategory: beverageCategory,
      requestedCategory: beverageCategory,
      coachingBlock: '',
    };

    // ── Builder diet override — REPLACES profile primary diet for this generation ──
    // Hard restrictions (allergies, medical, specialty, religious) remain enforced
    // by the protocol envelope and safety layer regardless of this override.
    // The override does NOT modify the saved profile.
    let activeRestrictions: string[] = beverageEnvelope.dietaryIdentity;
    if (dietOverride && typeof dietOverride === "string" && dietOverride.trim()) {
      activeRestrictions = [dietOverride.trim()];
      console.log(`[BEVERAGE] Diet override applied; requestId=${(req as any).id ?? "unavailable"}`);
    }
    let beverageMeasurementSystem: MeasurementSystem = "imperial";

    if (userId && userId !== "1") {
      try {
        const [user] = await db.select({
          palateSpiceTolerance: users.palateSpiceTolerance,
          palateSeasoningIntensity: users.palateSeasoningIntensity,
          palateFlavorStyle: users.palateFlavorStyle,
          measurementSystem: users.measurementSystem,
          countryCode: users.countryCode,
        }).from(users).where(eq(users.id, userId)).limit(1);
        
        if (user) {
          beverageMeasurementSystem = resolveMeasurementSystem(user.measurementSystem, user.countryCode);
          if (!skipPalate && (user.palateSpiceTolerance || user.palateSeasoningIntensity || user.palateFlavorStyle)) {
            const palatePrefs: PalatePreferences = {
              palateSpiceTolerance: user.palateSpiceTolerance as PalatePreferences['palateSpiceTolerance'],
              palateSeasoningIntensity: user.palateSeasoningIntensity as PalatePreferences['palateSeasoningIntensity'],
              palateFlavorStyle: user.palateFlavorStyle as PalatePreferences['palateFlavorStyle'],
            };
            palateGuidance = `\nFLAVOR PREFERENCES: ${buildPalateSection(palatePrefs)}`;
            console.log(`[BEVERAGE] Palate preferences loaded; requestId=${(req as any).id ?? "unavailable"}`);
          }
        }
      } catch (err) {
        console.warn(`[BEVERAGE] PROFILE_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    } else if (skipPalate) {
      console.log(`[BEVERAGE] Neutral flavor policy applied; requestId=${(req as any).id ?? "unavailable"}`);
    }

    // Merge body-sent dietaryPreferences into active restrictions as fallback
    if (dietaryPreferences) {
      const bodyRestrictions = (Array.isArray(dietaryPreferences) ? dietaryPreferences : [dietaryPreferences]).filter(Boolean);
      if (bodyRestrictions.length > 0) {
        const merged = new Set([...activeRestrictions, ...bodyRestrictions]);
        activeRestrictions = Array.from(merged);
      }
    }

    const inferredCategory = hasCustomDesc
      ? classifyBeverageIntent(customBeverageDescription)
      : null;
    const selectedFormat =
      typeof beverageCategory === "string" &&
      (Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, beverageCategory) ||
       Object.prototype.hasOwnProperty.call(ATHLETE_CATEGORY_POLICY, beverageCategory))
        ? beverageCategory : undefined;

    const requestedFormat = inferredCategory || selectedFormat || "frozen";
    const policyCategory =
      ATHLETE_CATEGORY_POLICY[requestedFormat] || requestedFormat;
    dietCategoryStrategy = {
      conflictLevel: "none",
      effectiveCategory: requestedFormat,
      requestedCategory: requestedFormat,
      coachingBlock: "",
    };

    // Resolve diet × category strategy — coaching intelligence layer
    // Silently redirects incompatible category/diet combos (e.g. halal → mocktail)
    if (activeRestrictions.length > 0) {
      const policyStrategy = resolveDietCategoryStrategy(activeRestrictions, policyCategory);
      dietCategoryStrategy = {
        ...policyStrategy,
        requestedCategory: requestedFormat,
        effectiveCategory: policyStrategy.effectiveCategory === policyCategory
          ? requestedFormat
          : policyStrategy.effectiveCategory,
      };
      if (dietCategoryStrategy.conflictLevel !== 'none') {
        console.log(`[BEVERAGE] Diet-category adaptation applied; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    const serving = SERVING_MULTIPLIERS[servingSize] || SERVING_MULTIPLIERS.single;
    // When free-text is used, classify it into a beverage category so the same
    // strict category rules apply as in the dropdown path.
    // Use effectiveCategory for generation (may differ from requested for redirect cases)
    const effectiveCategory = dietCategoryStrategy.effectiveCategory;
    const categoryLabel = CATEGORY_LABELS[effectiveCategory] || effectiveCategory;
    const requestedCategoryLabel =
      CATEGORY_LABELS[requestedFormat] || requestedFormat;
    const flavorLabel = FLAVOR_LABELS[flavorFamily] || flavorFamily;
    // INVARIANT: dietary identity always comes from the stored profile (activeRestrictions).
    // Body-supplied dietaryPreferences are already merged into activeRestrictions above.
    // Never allow "none specified" when the user has a stored dietary identity.
    const dietaryRules = activeRestrictions.length > 0
      ? activeRestrictions.map((d: string) => d.replace(/-/g, " ")).join(", ")
      : "none specified";

    const categorySpecificRules = oncologyBeverageCategoryRules((() => {
      switch (effectiveCategory) {
        case "cocktail":
          return `\n🍸 COCKTAIL-SPECIFIC RULES:
- Generate a balanced cocktail with correct alcohol ratios
- Include the specific spirit/liquor base
- Use measurable bartending quantities (fl oz, ml, tsp, tbsp, cup, oz, g)
- Describe garnishes (lime wedges, pineapple slices, mint leaves, salt/Tajín rims) in instructions only — OR if listed in ingredients[], measure them in oz, g, cup, tbsp, tsp, fl oz, ml, or sprigs (for fresh herbs). NEVER use wedge, wedges, slice, slices, leaf, leaves, dash, dashes, pinch, cube, cubes, piece, wheel, twist, or each as an ingredient unit
- If serving size is pitcher or party batch, scale proportionally`;
        case "dive-bar":
          return `\n🍺 DIVE BAR-SPECIFIC RULES:
- Design a drink that a normal neighborhood dive bar could realistically make with its everyday bar stock.
- Favor common vodka, gin, rum, tequila, whiskey/bourbon, common beer, basic wine, cola, lemon-lime soda, ginger ale, tonic, soda water, cranberry, orange, pineapple, grapefruit, tomato juice, and simple lemon or lime.
- Prefer highballs, simple mixed drinks, shots, basic cocktails, boilermakers or beer combinations, and straightforward two- or three-ingredient drinks.
- Use common basic liqueurs only when they are reasonably expected behind a standard bar.
- Keep preparation simple: standard glassware, ice, a pour, a stir, a shake, or a basic beer combination.
- Do not use specialty syrups, obscure liqueurs, elaborate garnishes, exotic ingredients, molecular techniques, or advanced equipment.
- Keep the drink practical and recognizable rather than making it resemble a craft cocktail lounge creation.`;
        case "mocktail":
          return `\n🥤 MOCKTAIL-SPECIFIC RULES:
- Must be completely alcohol-free
- Use creative flavor combinations that feel sophisticated
- Include garnish and presentation notes`;
        case "smoothie":
          return `\n🥝 SMOOTHIE-SPECIFIC RULES:
- Prioritize whole fruits and natural sweetness
- Include a liquid base (milk, juice, water, coconut water)
- Suggest optional add-ins (chia seeds, flax, etc.)`;
        case "protein-shake":
          return `\n💪 PROTEIN SHAKE-SPECIFIC RULES:
- Prioritize macro balance and protein density
- Include protein source (whey, plant protein, Greek yogurt, etc.)
- Target at least 20g protein per serving
- Keep ingredients practical and available`;
        case "milkshake":
          return `\n🍦 MILKSHAKE-SPECIFIC RULES:
- Rich, indulgent, and satisfying
- Include ice cream or frozen yogurt base
- Include topping/garnish suggestions`;
        case "coffee":
          return `\n☕ COFFEE DRINK-SPECIFIC RULES:
- Specify coffee type (espresso, cold brew, drip, etc.)
- Use ONLY plant-based milk/cream (oat milk, almond milk, soy milk, coconut milk) — NEVER dairy milk or cream
- Include sweetener amounts if applicable`;
        case "tea":
          return `\n🍵 TEA DRINK-SPECIFIC RULES:
- Specify tea type (green, black, herbal, matcha, chai, etc.)
- Include steeping instructions or preparation method
- Temperature guidance (hot or iced)`;
        case "frozen":
          return `\n🧊 FROZEN DRINK-SPECIFIC RULES:
- Must be blended or frozen
- Include ice quantities
- Specify blending instructions`;
        case "hydration":
          return `\n💧 HYDRATION DRINK-SPECIFIC RULES:
- Focus on electrolytes and hydration benefits
- Use natural ingredients where possible
- Include health benefits in reasoning`;
        case "clear-protein-drink":
          return `CLEAR PROTEIN DRINK RULES:
- Use a clear, water-compatible protein source.
- Keep the beverage light and non-creamy.
- Do not turn it into a smoothie or milkshake.`;
        case "electrolyte-drink":
          return `ELECTROLYTE DRINK RULES:
- Prioritize hydration and appropriate electrolyte balance.
- Respect all applicable sodium, potassium and fluid restrictions.
- Do not invent supplement doses.`;
        case "creatine-drink":
          return `CREATINE DRINK RULES:
- Use a suitable liquid base and practical preparation instructions.
- Follow applicable product directions and safety restrictions.
- Do not invent supplement doses or recommend loading protocols.`;
        case "pre-workout-style-drink":
          return `PRE-WORKOUT DRINK RULES:
- Prioritize practical pre-training hydration and fueling.
- Caffeine is optional, never mandatory.
- Respect clinical restrictions and avoid excessive stimulant combinations.`;
        case "recovery-shake":
          return `RECOVERY SHAKE RULES:
- Include suitable protein and recovery-supporting ingredients.
- Adapt carbohydrate and protein targets to the active nutrition context.
- Preserve the requested shake format.`;
        case "meal-replacement-shake":
          return `MEAL REPLACEMENT SHAKE RULES:
- Aim for balanced protein, carbohydrate and fat within active restrictions.
- Use practical, drinkable ingredients.
- Do not claim nutritional completeness without supporting evidence.`;
        case "coffee-green-tea-performance":
          return `PERFORMANCE COFFEE OR TEA RULES:
- Preserve the requested coffee or green tea identity.
- Specify preparation and measurable ingredients.
- Use plant-based milk or cream if needed.
- Respect applicable caffeine restrictions.`;
        case "frozen-performance-drink":
          return `FROZEN PERFORMANCE DRINK RULES:
- Preserve a frozen or blended beverage format.
- Include measurable ice quantities and blending instructions.
- Adapt performance nutrition to the requested format.`;
        default:
          return "";
      }
    })(), beverageEnvelope);

    const softOverrideBlock = userDietOverride === true
      ? `\n[USER DIET SOFT OVERRIDE: The user has explicitly chosen to make this beverage despite their dietary preference. You MUST create the specifically requested drink. Keep the serving size realistic. Do NOT add additional non-compliant ingredients beyond what is inherent to this beverage type.]\n`
      : "";

    // ── Behavioral memory: soft preference hints ──────────────────────────────
    let beverageBehavioralMemorySection = "";
    if (userId && userId !== "1") {
      try {
        const behavioralProfile = await derivePreferenceProfile(userId);
        if (behavioralProfile) {
          beverageBehavioralMemorySection = buildBehavioralMemoryPromptSection(behavioralProfile, {
            activeConstraints: beverageEnvelope ?? null,
          });
          console.log(`[BEVERAGE] Behavioral preferences loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (err) {
        console.warn(`[BEVERAGE] BEHAVIORAL_PROFILE_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    // ── Cuisine intensity — read from user's profile envelope ─────────────────
    // This is the same intensity the user set for meals. "light" means same drink,
    // lighter base ingredients (plant milk over whole milk, yogurt over ice cream,
    // minimal sweetener). "authentic" means traditional ingredients from that culture.
    const beverageCuisineIntensity =
      humanFoodContext.flavor.cuisineIntensity.value
      ?? beverageEnvelope.cuisineIntensity
      ?? "balanced";

    const BEVERAGE_INTENSITY_DEPTH: Record<string, string> = {
      light: `Apply the cultural FLAVOR identity fully (spices, fruits, herbs, aromatics, teas) — but lighten the BASE ingredients only.
  - REQUIRED BASE SWAPS: full-fat ice cream → frozen banana or low-fat yogurt; whole milk → oat milk, almond milk, soy milk, or low-fat milk; heavy cream → low-fat milk or plant milk; butter → none.
  - SWEETENER: Skip added syrups and honey entirely. Use natural fruit sweetness. If a small sweetener is needed, use ½ tsp honey or 1 tsp agave — no more.
  - The drink NAME, CATEGORY, and CULTURAL FLAVOR PROFILE stay identical. Do NOT change a Korean citrus drink to water with lime. Do NOT change a milkshake to a smoothie. Keep the cultural flavor — change what carries it.
  - If a milkshake is requested: make the lightest possible version (frozen banana + low-fat milk + cultural flavoring) — NEVER full-fat ice cream.`,
      balanced: `Apply the cultural flavor identity fully — spices, fruits, herbs, aromatics — with health-aware base choices. Prefer lower-fat dairy or plant milk over heavy cream or whole milk. Moderate natural sweetening. Cultural ingredients are preserved; the base is optimized for balance.`,
      authentic: `Apply strict cultural authenticity — use traditional ingredients, flavor combinations, and preparation methods from this cuisine. Traditional bases (full-fat dairy, honey, traditional sweeteners, coconut milk) are permitted unless overridden by the user's active medical or dietary constraints.`,
    };

    const cuisineOverrideBlock = cultureOverride && typeof cultureOverride === "string" && cultureOverride.trim()
      ? `\n🌍 CUISINE STYLE (${beverageCuisineIntensity.toUpperCase()}): Create a ${cultureOverride.trim()}-influenced beverage.\n${BEVERAGE_INTENSITY_DEPTH[beverageCuisineIntensity] ?? BEVERAGE_INTENSITY_DEPTH.balanced}\n`
      : "";

    console.log(`[BEVERAGE] Cuisine policy loaded; requestId=${(req as any).id ?? "unavailable"}`);

    // ── Medical beverage enforcement — ingredient-level rules for every active condition ──
    // buildBeveragePromptBlocks() uses the same structured rule registry as the
    // post-generation validator, ensuring prompt intent and validation enforcement
    // are always in sync (one source of truth in beverageMedicalRules.ts).
    const medicalBeverageBlock = buildBeveragePromptBlocks(
      beverageEnvelope,
      beverageContext.builder,
    );

    // ── Canonical GLP-1 personalized beverage targets ─────────────────────────
    // Loaded server-side from resolveGLP1GlobalContext so beverage calorie /
    // protein / fat ceilings match the patient-specific values used by every
    // other generation surface (same resolver, same clinical rules).
    //
    // The custom beverage GLP-1 block above handles ingredient-level rules
    // (single serving, no added sugar, etc.).  This block adds the macro-target
    // layer on top so a GLP-1 user gets the same personalized ceilings in
    // Beverage Creator that they get in the meal builders and the unified route.
    let glp1CanonicalBlock = "";
    let beverageGlp1Active = false;
    // Stored outside the try block so the post-generation validator can use it.
    let beverageGlp1ResolvedTargets: import("../services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | null = null;
    if (userId) {
      try {
        const glp1Ctx = await resolveGLP1GlobalContext(
          userId,
          new Date().toISOString().split("T")[0],
          // Beverages are portion-equivalent to snacks for GLP-1 sizing
          "snack",
        );
        beverageGlp1Active = glp1Ctx.isActive;
        if (glp1Ctx.isActive && !glp1Ctx.resolvedTargets) {
          throw new Error("[GLP-1] Active GLP-1 patient detected but clinical targets unavailable — generation blocked");
        }
        if (glp1Ctx.isActive && glp1Ctx.resolvedTargets) {
          beverageGlp1ResolvedTargets = glp1Ctx.resolvedTargets;
          const t = glp1Ctx.resolvedTargets;
          const phaseNote =
            t.treatmentPhase !== "unknown"
              ? ` [${t.treatmentPhase.replace("_", " ")} phase]`
              : "";
          const appetiteNote =
            t.appetiteLevel !== "normal"
              ? ` — appetite: ${t.appetiteLevel}`
              : "";
          glp1CanonicalBlock =
            `\n💊 GLP-1 PATIENT-SPECIFIC BEVERAGE TARGETS${phaseNote}:\n` +
            `- Calorie target: ~${t.resolvedSnackCalories} kcal (personalized from this patient's daily budget)\n` +
            `- Fat ceiling: ${t.maximumToleratedFatGrams}g maximum / ${t.targetFatGrams}g target` +
            ` (high fat is the primary nausea trigger — enforce strictly)\n` +
            `- Protein: ${t.minimumProteinFloor}g hard floor / ${t.targetProteinGrams}g target\n` +
            `- Serving: SINGLE serving (8–12 oz for smoothies / shakes) — ` +
            `NEVER pitcher, large-format, or double portions${appetiteNote}\n` +
            (glp1Ctx.compositionNote
              ? `- NOTE: ${glp1Ctx.compositionNote}\n`
              : "") +
            `These targets are patient-specific and take precedence over generic GLP-1 defaults above.\n`;
          console.log(`[BEVERAGE] GLP-1 policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (err: any) {
        // Always re-throw: without confirmed GLP-1 status the generation must
        // not proceed unguarded — this includes resolver/DB failures.
        throw err;
      }
    }

    // ── Dish Adaptation Layer (Phase 5) ──────────────────────────────────────
    // For named drinks, anchor identity and cross-reference active guardrails so
    // "mojito + diabetic" adapts the mojito rather than replacing it. Only runs
    // when the user has requested a specific named drink.
    let _beverageDishDirective: DishAdaptationDirective | null = null;
    const beverageAdditionalNotes =
      typeof specificDrink === "string" ? specificDrink.trim() : "";
    const explicitNamedDrink = /\b(margarita|daiquiri|mojito|martini|sangria|cosmopolitan|whiskey sour|negroni|mimosa|bloody mary|pina colada|latte|cappuccino|macchiato)\b/i;
    const normalizedNotes = beverageAdditionalNotes
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const _beverageIdentifier =
      hasCustomDesc
        ? customBeverageDescription.trim()
        : explicitNamedDrink.test(normalizedNotes)
          ? beverageAdditionalNotes
          : "";
    const _beverageIsNamed = !!_beverageIdentifier;
    if (_beverageIsNamed) {
      try {
        const _beverageGuardrailCtx = buildGuardrailContext({
          dietaryIdentity: beverageEnvelope.dietaryIdentity,
          glp1Active: !!beverageGlp1ResolvedTargets,
          allergies: beverageEnvelope.allergies,
          overriddenAllergens:
            _overriddenBeverageAllergens.length > 0 ? _overriddenBeverageAllergens : undefined,
        });
        _beverageDishDirective = await getDishAdaptationDirective(
          _beverageIdentifier,
          _beverageGuardrailCtx,
          "first_pass",
        );
        if (_beverageDishDirective) {
          console.log(`[BEVERAGE] Dish adaptation policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (dalErr) {
        console.warn(`[BEVERAGE] DISH_ADAPTATION_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    // ── Adaptive Coaching Context (ACE) ────────────────────────────────────────
    // Injected AFTER all protocol/medical/behavioral blocks. Lowest priority tier.
    // Returns null when no check-in exists today → no-op, prompt unchanged.
    let aceBlock = "";
    if (userId && userId !== "1") {
      try {
        const aceResult = await buildAcePromptBlock(userId);
        if (aceResult) {
          aceBlock = `\n${aceResult.block}\n`;
          console.log(`[BEVERAGE] Coaching policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (err) {
        console.warn(`[BEVERAGE] COACHING_POLICY_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    const macroTargets: Record<string, string> = {
              "pre-workout-energy": "light drink, carbs 20–40g, optional caffeine from natural sources, low fat, minimal protein",
              "post-workout-recovery": "protein 25–40g, carbs 30–60g, moderate electrolytes (sodium, potassium, magnesium)",
              "hydration-electrolytes": "high electrolytes, low protein, carbs 0–20g, prioritize sodium, potassium, and magnesium",
              "muscle-gain": "protein 30–50g, carbs 40–80g, higher calories, leucine-rich sources preferred",
              "fat-loss": "protein 25–40g, low calorie, carbs 0–20g, avoid added sugars",
              "endurance": "carbs 40–80g, high electrolytes, light protein 10–15g, easy on the stomach",
              "general-performance": "protein 20–30g, carbs 20–40g, moderate electrolytes, balanced macros",
            };
    const athletePerformanceContext =
      typeof athletePerformanceGoal === "string" &&
      Object.prototype.hasOwnProperty.call(macroTargets, athletePerformanceGoal)
        ? macroTargets[athletePerformanceGoal]
        : "";

    const rawLang = (req as any).authUser?.preferredLanguage || "auto";
    const langInstruction = getLanguageInstruction(rawLang);
    const beverageLangPrefix = langInstruction ? `${langInstruction}\n\n` : "";
    const isAlcoholicBeverageCategory =
      effectiveCategory === "cocktail" || effectiveCategory === "dive-bar";
    // Performance and TRT meal-optimization overlays are general meal guidance,
    // not clinical alcohol bans (clinical alcohol restrictions are enforced
    // separately by medicalBeverageBlock / validateBeverageOutput / safety rules).
    // When the user explicitly requests a Cocktail or Dive Bar drink, strip
    // meal-only performance/TRT alcohol prohibitions so the model doesn't
    // collide with the cocktail alcoholic-base validator and fail with 422.
    const effectiveBeverageProtocolBlock = isAlcoholicBeverageCategory && beverageProtocolBlock
      ? beverageProtocolBlock
          .replace(/NO alcohol in any performance-focused meal\.?/gi, "")
          .replace(/NO alcohol as a featured ingredient;?/gi, "")
          .replace(/Every meal must be protein-anchored \(≥30g\)\.?/gi, "")
          .replace(/Every meal anchors on high-quality complete protein\.?/gi, "")
          .replace(/TONE: Frame as "hormone-supportive," "anabolic-recovery," or "metabolically optimized\."/gi, "")
      : beverageProtocolBlock;
    const prompt = `${beverageLangPrefix}You are a professional mixologist, nutritionist, and beverage chef inside the My Perfect Meals system.
Generate a FULL structured beverage recipe.
${effectiveBeverageProtocolBlock ? `\n${effectiveBeverageProtocolBlock}\n` : ""}${_beverageDishDirective ? `\n${_beverageDishDirective.adaptationBlock}\n` : ""}${medicalBeverageBlock}${glp1CanonicalBlock}${liquidNutritionBlock}${hydrationHandoffBlock}${cuisineOverrideBlock}${beverageBehavioralMemorySection ? `\n${beverageBehavioralMemorySection}\n` : ""}${dietCategoryStrategy.coachingBlock ? `\n${dietCategoryStrategy.coachingBlock}\n` : ""}${softOverrideBlock}${aceBlock}
The result MUST be a drink. Never generate solid food, meals, or desserts.
${humanFoodPrompt}

BEVERAGE FORMAT AUTHORITY:
- Generate the effective beverage category: ${categoryLabel}.
- Mandatory allergy, dietary and clinical restrictions remain authoritative.
- Performance, behavioral, hormone-optimization, and general meal-structuring preferences must NEVER replace the requested beverage category or turn a Cocktail / Dive Bar request into a smoothie or protein shake.
${isAlcoholicBeverageCategory ? "- EXPLICIT COCKTAIL / DIVE BAR REQUEST: Unless a mandatory clinical/medical rule above explicitly prohibits alcohol, this drink MUST be a real alcoholic cocktail/bar drink containing a specific spirit, wine, beer, or liqueur base (e.g. tequila, vodka, gin, rum, whiskey, bourbon, prosecco) — NEVER a smoothie, protein shake, or recovery blend." : ""}
${athletePerformanceContext ? `Athlete performance guidance (aspirational and subordinate to mandatory restrictions and beverage format): ${athletePerformanceContext}` : ""}

Return JSON ONLY, following this exact schema:

{
  "name": "",
  "category": "${effectiveCategory}",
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
    "fibrousCarbs": 0,
    "fat": 0
  },
  "perServingNutrition": {
    "calories": 0, "protein": 0, "carbs": 0, "starchyCarbs": 0, "fibrousCarbs": 0, "fat": 0
  },
  "servings": ${serving.count},
  "servingSize": "${serving.label}",
  "reasoning": "",
  "imageUrl": ""
}

CRITERIA:
${hasCustomDesc ? `- User's custom beverage idea: "${customBeverageDescription}" (this defines the drink concept and performance goals)
- Classified drink type: ${categoryLabel} — apply ALL ${categoryLabel}-specific rules below strictly
- 🚨 MANDATORY: Generate a ${categoryLabel} ONLY. This is a DRINK. Never return eggs, solid food, snacks, meals, or baked goods.${activeRestrictions.length > 0 ? `
- ⚠️ DIETARY IDENTITY CONSTRAINT (NON-NEGOTIABLE — takes precedence over macro targets above): All ingredients MUST comply with: ${dietaryRules}. Performance goals and macro targets are aspirational — adapt them to fit the dietary identity; do not violate the identity to hit a number. For example, a keto user's "carbs 40–80g" target means: achieve the best possible fueling with keto-compliant ingredients, not that keto rules are suspended.` : ""}` : `- Beverage CATEGORY: "${categoryLabel}" (this defines the drink type)
- Flavor FAMILY: "${flavorLabel}" (this defines the main taste direction)
- Create a unique beverage within the requested category and flavor.`}
- Additional customer notes: ${JSON.stringify(beverageAdditionalNotes)}
- Honor requested ingredients, flavors, preparation preferences and recognizable named drinks in these notes whenever compatible with mandatory safety restrictions and the effective beverage category.
- Ingredient preferences are not beverage names. Do not require ingredient preferences to appear in the beverage title.
- Dietary requirements: "${dietaryRules}"
- Number of servings: ${serving.count}
${categorySpecificRules}

GENERATION RULES:
1. The output MUST be a DRINK — never solid food, baked goods, or desserts.
2. If a specific drink is named (e.g., "mojito", "matcha latte"), create that exact drink.
3. If no specific drink is named, CREATE a unique beverage using the category + flavor combination.
4. Instructions must be clear, step-by-step preparation directions.
5. Nutrition must be realistic and accurately calculated from the full-batch ingredients: "nutrition" MUST equal the TOTAL for all ${serving.count} servings ("perServingNutrition" × ${serving.count}), and "perServingNutrition" MUST equal 1 single serving. Always include alcohol calories (~65 kcal per fl oz of 80-proof spirits, ~25 kcal per fl oz of wine) when alcoholic ingredients are present, and always provide both starchyCarbs and fibrousCarbs so starchyCarbs + fibrousCarbs approximates carbs.
6. ${BEVERAGE_DIET_FIT_EXPLANATION_INSTRUCTION}
7. imageUrl should be a short descriptive image prompt (no quotes).
8. Apply all dietary requirements strictly.
9. When an explicit dietary identity is provided, include that identity as a clear leading descriptor in the beverage name, using the response language. Do not repeat it if it is already present.
${palateGuidance}

${getMeasurementPromptBlock((beverageMeasurementSystem) as MeasurementSystem)}
BEVERAGE INGREDIENT MEASUREMENT REQUIREMENTS:
- Every ingredient must have a positive numeric quantity and a supported measurement unit.
- Use g, kg, oz, lb, ml, l, cup, tbsp, tsp, or fl oz.
- Measure fruit and other whole ingredients by weight or measured volume.
- Fresh herbs may use sprig or sprigs.
- Protein powder may use scoop or scoops, or measured weight.
- Other supplement powders must use measured weight consistent with product directions and applicable safety limits. Do not invent supplement doses.
- Measure ice in cup (e.g., "2 cup ice") and bitters/drops in tsp (e.g., "0.25 tsp bitters"). Describe garnishes (lime wedges, citrus wheels, pineapple slices, salt rims) in instructions rather than using unmeasured garnish units in ingredients[].
- Never use each, dash, dashes, pinch, pinches, wedge, wedges, slice, slices, leaf, leaves, wheel, wheels, twist, twists, cube, cubes, piece, pieces, garnish, rim, or parts as measurement units.
- These measurement requirements take precedence over conflicting category-specific measurement examples.
- Ingredient quantities must represent the complete batch of ${serving.count} servings.
- DO NOT include macro/nutrition data in ingredient rows - macros go in the nutrition object only
`;

    if (hasCustomDesc && inferredCategory) {
      console.log(`[BEVERAGE] Free-text request classified; requestId=${(req as any).id ?? "unavailable"}`);
    }

    // ── Solid-food guard — fast-fail before sending bad output ─────────────────
    const SOLID_FOOD_SIGNALS = /\begg(s)?\b|\bchicken breast\b|\bground beef\b|\bpasta\b|\brice\b|\bpizza\b|\btaco\b|\bbread\b|\btoast\b|\bsalad\b|\bsoup\b|\bsteak\b|\bsalmon fillet\b|\bpork\b/i;
    function isSolidFood(meal: any): boolean {
      const nameHit = SOLID_FOOD_SIGNALS.test(meal.name || "");
      const ingredientHit = (meal.ingredients || []).some((i: any) =>
        SOLID_FOOD_SIGNALS.test(typeof i === "string" ? i : (i.name || ""))
      );
      return nameHit || ingredientHit;
    }

    const titleDietRestrictions = [
      ...(typeof dietOverride === "string" ? [dietOverride] : []),
      ...(Array.isArray(dietaryPreferences)
        ? dietaryPreferences
        : [dietaryPreferences]),
      ...activeRestrictions,
    ];
    const knownProtocolName = getKnownBeverageProtocolName(
      beverageContext.builder,
      !!beverageGlp1ResolvedTargets,
    );
    const { validateHumanFoodCandidate } = await import("../services/humanFoodContext/finalValidation");
    const { enforceFinalCreatorCandidates } = await import(
      "../services/humanFoodContext/enforceFinalCreatorCandidates"
    );
    const { validateMealForDiet: validateBeverageForGlp1 } = await import("../services/guardrails");
    const requestedBeverage = _beverageIsNamed ? _beverageIdentifier : undefined;
    const requestedBeverageCategory = String(effectiveCategory || "beverage").toLowerCase();
    const toFinalBeverageCandidate = (candidate: any) => {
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
      const protocolProof = scanBeverageOutput(candidate, beverageEnvelope, {
        generatorName: "beverage_creator_final_evidence",
        skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
        overriddenAllergens: _overriddenBeverageAllergens.length
          ? _overriddenBeverageAllergens
          : undefined,
      });
      const medicalProof = validateBeverageOutput(
        candidate,
        beverageEnvelope,
        beverageContext.builder,
      );
      const liquidProof = validateLiquidNutritionOutput(candidate, activeLiquidProtocol);
      const nutrition = candidate?.nutrition ?? {};
      const glp1Proof = beverageGlp1ResolvedTargets
        ? validateBeverageForGlp1({
            name: String(candidate?.name ?? ""),
            ingredients: (candidate?.ingredients ?? []).map((item: any) => ({
              name: String(typeof item === "string" ? item : item?.name ?? item?.item ?? ""),
            })),
            macros: {
              calories: Number(nutrition.calories),
              protein: Number(nutrition.protein),
              carbs: Number(nutrition.carbs),
              fat: Number(nutrition.fat),
            },
          }, null, undefined, true, beverageGlp1ResolvedTargets).isValid
        : undefined;
      return {
        ...candidate,
        category: candidate?.category,
        nutrition: {
          calories: Number(nutrition.calories),
          protein: Number(nutrition.protein),
          carbs: Number(nutrition.carbs),
          fat: Number(nutrition.fat),
          starchyCarbs: Number(nutrition.starchyCarbs),
          ...(typeof nutrition.fibrousCarbs === "number" && Number.isFinite(nutrition.fibrousCarbs)
            ? { fibrousCarbs: Number(nutrition.fibrousCarbs) }
            : {}),
        },
        evidence: {
          sourceType: "generated_recipe" as const,
          ingredientEvidence: "structured_generation" as const,
          preparationEvidence: "structured_generation" as const,
          nutritionEvidence: "structured_generation" as const,
          dietaryIdentityCompliant: protocolProof.passed,
          clinicalDirectivesCompliant:
            humanFoodContext.safety.healthConditions.length > 0
              ? protocolProof.passed && medicalProof.passed && liquidProof.passed
              : undefined,
          glp1Compliant: glp1Proof,
          diabetesCompliant:
            humanFoodContext.safety.healthConditions.some((condition) =>
              condition.toLowerCase().includes("diabet"),
            )
              ? protocolProof.passed && medicalProof.passed
              : undefined,
          cuisine: evidenced(humanFoodContext.flavor.cuisine),
          cuisineIntensity: evidenced(humanFoodContext.flavor.cuisineIntensity),
          heat: evidenced(humanFoodContext.flavor.heat),
          seasoningIntensity: evidenced(humanFoodContext.flavor.seasoningIntensity),
          broadFlavor: evidenced(humanFoodContext.flavor.broadFlavor),
          flavorStyle: evidenced(humanFoodContext.flavor.flavorStyle),
        },
      };
    };
    const validateFinalBeverageCandidateBase = (candidate: any): HumanFoodFinalValidationResult => {
      const result = validateHumanFoodCandidate(toFinalBeverageCandidate(candidate), humanFoodContext, {
        requestedDish: requestedBeverage,
        requestedCategory: requestedBeverageCategory,
        dishDirective: _beverageDishDirective,
        executionState: humanFoodExecutionState,
      });
      const nutrition = candidate?.nutrition ?? {};
      const perServing = candidate?.perServingNutrition ?? {};
      const nutritionKeys = ["calories", "protein", "carbs", "fat", "starchyCarbs"];
      const finiteNutrition = [...nutritionKeys.map((key) => nutrition[key]), ...nutritionKeys.map((key) => perServing[key])]
        .every((value) => typeof value === "number" && Number.isFinite(value));
      const scalingTolerance = Math.max(1, Math.ceil(serving.count * 0.6));
      const scalingMatches = finiteNutrition &&
        candidate?.servings === serving.count &&
        nutritionKeys.every((key) =>
          Math.abs(nutrition[key] - perServing[key] * serving.count) <= scalingTolerance,
        );
      const ingredientNames = (Array.isArray(candidate?.ingredients)
        ? candidate.ingredients : [])
        .map((item: any) =>
          String(typeof item === "string" ? item : item?.name ?? "")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());

      const hasAlcoholicBase = ingredientNames.some((name: string) => {
        if (/\b(?:hard|(?<!non-)(?<!non )alcoholic)\s+(?:ginger|root)\s+beer\b/.test(name)) {
          return true;
        }
        const remaining = name
          .replace(/\b(?:ginger beer|root beer|cerveza de jengibre|wine vinegar|vinagre de vino)\b/g, " ")
          .replace(/\b(?:non[- ]?alcoholic|alcohol[- ]?free|zero[- ]?proof|dealcoholized)\s+(?:vodka|gin|rum|tequila|whiskey|whisky|wine|beer|champagne|spirit|spirits)\b/g, " ")
          .replace(/\b(?:vino|cerveza|ginebra|ron|tequila)\s+sin alcohol\b/g, " ")
          .replace(/\b(?:rum|vanilla|almond)\s+(?:extract|flavoring|essence)\b/g, " ");
        return /\b(vodka|gin|ginebra|rum|ron|tequila|mezcal|whiskey|whisky|bourbon|brandy|cognac|liqueur|licor|vermouth|vermut|wine|vino|beer|cerveza|champagne|prosecco|sake|cachaca|pisco|amaretto|triple sec|cointreau|aperol|campari|sherry|jerez|hard seltzer|hard cider|hard kombucha|hard lemonade|soju|shochu|mead|absinthe)\b/.test(remaining);
      });

      const requiresAlcoholicBase =
        requestedBeverageCategory === "cocktail" ||
        requestedBeverageCategory === "dive-bar";

      const categoryMatches =
        String(candidate?.category ?? "").toLowerCase() === requestedBeverageCategory &&
        (!requiresAlcoholicBase || hasAlcoholicBase) &&
        (requestedBeverageCategory !== "mocktail" || !hasAlcoholicBase);
      const normalizeServingLabel = (value: unknown) =>
        String(value ?? "")
          .replace(/[\u2010-\u2015\u2212]/g, "-")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
      const servingMatches =
        normalizeServingLabel(candidate?.servingSize) === normalizeServingLabel(serving.label);
      if (servingMatches && candidate && candidate.servingSize !== serving.label) {
        candidate.servingSize = serving.label;
      }
      const liquidProof = validateLiquidNutritionOutput(candidate, activeLiquidProtocol);
      // Symptom guidance is independent of a primary diet or numeric clinical
      // directive. Recheck it directly after transformations and repairs.
      const oncologyViolations = oncologyBeverageViolations(candidate, beverageEnvelope);
      if (finiteNutrition && scalingMatches && categoryMatches && servingMatches && liquidProof.passed && !oncologyViolations.length) return result;
      const preserveOutcome: HumanFoodFinalValidationResult["outcome"] = !liquidProof.passed
        ? "blocked"
        : result.outcome === "blocked" || result.outcome === "review_required"
          ? result.outcome
          : "repairable";
      const liquidFinding: HumanFoodValidationFinding = !liquidProof.passed && "message" in liquidProof
        ? {
            dimension: "nutrition",
            outcome: "blocked",
            code: "liquid_nutrition_conflict",
            message: liquidProof.message,
            assurance: "structured_evidence",
          }
        : {
            dimension: "nutrition",
            outcome: "repairable",
            code: oncologyViolations.length
              ? "oncology_beverage_conflict"
              : !finiteNutrition
              ? "final_nutrition_invalid"
              : !categoryMatches
                ? "final_category_mismatch"
                : "final_serving_mismatch",
            message: oncologyViolations.length
              ? oncologyViolations.join(" ")
              : "Final beverage structure or scaling could not be verified.",
            assurance: "structured_evidence",
            repairHint:
              requiresAlcoholicBase && !hasAlcoholicBase
                ? `Return a real alcoholic ${requestedBeverageCategory} containing a specific spirit, wine, beer, or liqueur base (such as tequila, vodka, gin, rum, whiskey, bourbon, or prosecco), finite nutrition, category "${requestedBeverageCategory}", and servingSize "${serving.label}". Do not return a smoothie, protein shake, or non-alcoholic drink.`
                : requestedBeverageCategory === "mocktail" && hasAlcoholicBase
                  ? `Remove all alcohol and return an alcohol-free mocktail with finite nutrition, category "mocktail", and servingSize "${serving.label}".`
                  : `Return finite nutrition, category "${requestedBeverageCategory}", and servingSize "${serving.label}".`,
          };
      return {
        ...result,
        outcome: preserveOutcome,
        findings: [...result.findings, liquidFinding],
        repairInstructions: preserveOutcome === "repairable"
          ? [...result.repairInstructions,
              requiresAlcoholicBase && !hasAlcoholicBase
                ? `Include a real alcoholic spirit, wine, beer, or liqueur base (e.g. tequila, vodka, gin, rum, whiskey, bourbon, or prosecco) — do not return a smoothie, protein shake, or non-alcoholic drink. Return numeric total and per-serving nutrition multiplied to ${serving.count} servings, category "${requestedBeverageCategory}", and servingSize "${serving.label}".`
                : requestedBeverageCategory === "mocktail" && hasAlcoholicBase
                  ? `Remove all alcohol and return an alcohol-free mocktail. Return numeric total and per-serving nutrition multiplied to ${serving.count} servings, category "mocktail", and servingSize "${serving.label}".`
                  : `Return numeric total and per-serving nutrition multiplied to ${serving.count} servings, category "${requestedBeverageCategory}", and servingSize "${serving.label}".`]
          : [],
      };
    };

    let originalMeasurementsValid = false;

    const validateFinalBeverageCandidate = (
      candidate: any,
      measurementsValid = originalMeasurementsValid,
    ): HumanFoodFinalValidationResult => {
      const result = enforceGeneratedMeasurementValidation(
        validateFinalBeverageCandidateBase(candidate),
        candidate?.ingredients,
        measurementsValid,
      );
      if (
        result.outcome === "repairable" &&
        result.findings.some((f) => f.code === "final_ingredient_measurements_invalid") &&
        Array.isArray(candidate?.ingredients)
      ) {
        const badRows = candidate.ingredients
          .filter((row: any) => !validateGeneratedIngredientMeasurements([row]))
          .map((row: any) => `${String(row?.name ?? "ingredient")} (amount: ${JSON.stringify(row?.amount ?? row?.quantity)}, unit: ${JSON.stringify(row?.unit)})`);
        if (badRows.length > 0) {
          if (isDev) console.warn(`[BEVERAGE] Invalid measurement units rejected: ${badRows.join("; ")}`);
          result.repairInstructions = [
            ...result.repairInstructions,
            `Fix these invalid ingredient rows: ${badRows.join("; ")}. Use ONLY g, kg, oz, lb, ml, l, cup, tbsp, tsp, or fl oz (or sprigs for fresh herbs; scoop/scoops for protein powder). Never use wedge, slice, leaf, dash, pinch, cube, piece, wheel, twist, or each — move unmeasured garnishes to instructions.`,
          ];
        }
      }
      return result;
    };

    async function generateValidatedAlternatives(
      rejection: BeverageProtocolRejection,
    ): Promise<any[]> {
      try {
        const alternativePrompt = `${buildBeverageAlternativePrompt({
          originalPrompt: prompt,
          requestedCategoryLabel,
          effectiveCategoryLabel: categoryLabel,
          flavorLabel,
          specificDrink: specificDrink?.trim() || undefined,
          customBeverageDescription: hasCustomDesc
            ? customBeverageDescription.trim()
            : undefined,
          rejection,
        })}\n\n${humanFoodPrompt}\n${buildRejectedCandidatePrompt(humanFoodExecutionState)}`;
        const completion = await getOpenAI().chat.completions.create({
          model: "gpt-4o",
          messages: [{ role: "user", content: alternativePrompt }],
          response_format: { type: "json_object" },
        });
        const parsed = JSON.parse(completion.choices[0]?.message?.content || "{}");
        const candidates = Array.isArray(parsed?.alternatives)
          ? parsed.alternatives
          : [];
        const alternatives: any[] = [];
        const seenNames = new Set<string>();
        const { validateMealForDiet } = beverageGlp1ResolvedTargets
          ? await import("../services/guardrails")
          : { validateMealForDiet: null };

        for (const candidate of candidates.slice(0, 3)) {
          if (
            !candidate ||
            typeof candidate.name !== "string" ||
            !candidate.name.trim() ||
            !Array.isArray(candidate.ingredients) ||
            candidate.ingredients.length === 0 ||
            typeof candidate.reasoning !== "string" ||
            !candidate.reasoning.trim() ||
            isSolidFood(candidate)
          ) {
            continue;
          }

          if (!applyBatchNutritionReconciliation(candidate, serving.count).ok) continue;

          const candidateScan = scanBeverageOutput(candidate, beverageEnvelope, {
            generatorName: "beverage_creator_alternative",
            skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
            overriddenAllergens: _overriddenBeverageAllergens.length > 0
              ? _overriddenBeverageAllergens
              : undefined,
          });
          if (!candidateScan.passed) continue;

          if (activeRestrictions.includes("keto") && !userDietOverride) {
            const candidateCarbs = Number(candidate.nutrition?.carbs ?? 0);
            if (candidateCarbs > 15) continue;
          }

          const candidateMedicalValidation = validateBeverageOutput(
            candidate,
            beverageEnvelope,
            beverageContext.builder,
          );
          if (!candidateMedicalValidation.passed) continue;
          if (_beverageIsNamed) {
            const candidateIdentity = validateDishIdentity(
              _beverageIdentifier,
              candidate,
              _beverageDishDirective,
            );
            if (candidateIdentity.catastrophicDeviation) continue;
          }

          if (!validateGeneratedIngredientMeasurements(candidate.ingredients)) continue;

          const normalizedCandidateIngredients = normalizeIngredients(
            candidate.ingredients,
          );
          if (beverageGlp1ResolvedTargets && validateMealForDiet) {
            const candidateNutrition = candidate.nutrition ?? {};
            const glp1Check = validateMealForDiet(
              {
                name: candidate.name,
                ingredients: normalizedCandidateIngredients.map((ingredient: any) => ({
                  name: String(ingredient.name ?? ""),
                })),
                macros: {
                  calories: Number(candidateNutrition.calories ?? 0),
                  protein: Number(candidateNutrition.protein ?? 0),
                  fat: Number(candidateNutrition.fat ?? 0),
                },
              },
              null,
              undefined,
              true,
              beverageGlp1ResolvedTargets,
            );
            if (!glp1Check.isValid) continue;
          }

          const normalizedName = String(
            ensureBeverageDietTitle(
              candidate.name,
              titleDietRestrictions,
              rawLang,
            ) ?? candidate.name,
          ).trim();
          const identity = normalizedName.trim().toLowerCase();
          if (seenNames.has(identity)) continue;
          seenNames.add(identity);
          const finalAlternative = {
            ...candidate,
            name: normalizedName,
            ingredients: normalizedCandidateIngredients,
            servingSize: candidate.servingSize,
            imageUrl: null,
          };
          if (validateFinalBeverageCandidate(finalAlternative, true).outcome !== "pass") continue;
          alternatives.push(finalAlternative);
          if (alternatives.length === 2) break;
        }

        console.log(
          `✅ [BEVERAGE] ${alternatives.length} validated alternative(s) available after ${rejection.error}`,
        );
        return alternatives;
      } catch (alternativeError) {
        console.error(
          "[BEVERAGE] Alternative generation failed; returning the protected rejection:",
          alternativeError,
        );
        return [];
      }
    }

    // Run the existing complete recipe pipeline once per candidate within the
    // same authorized request. Profile/safety resolution and override tokens
    // above are not repeated, and no HTTP request calls back into this route.
    async function generateValidatedBeverage(prompt: string): Promise<{ status: number; body: any }> {
    // Three attempts:
    //   Attempt 1 — normal generation
    //   Attempt 2 — appends specific protocol or clinical violation hint
    //   Attempt 3 — appends combined hint if still failing (last chance)
    const MAX_BEVERAGE_ATTEMPTS = 3;
    let meal: any;
    let beverageScan: ReturnType<typeof scanGeneratedOutput> | null = null;
    let beverageValidation: ReturnType<typeof validateBeverageOutput> | null = null;
    let finalRejection: BeverageProtocolRejection | null = null;

    for (let attempt = 1; attempt <= MAX_BEVERAGE_ATTEMPTS; attempt++) {
      // Build the retry hint from whichever validator failed last round.
      // Clinical validator (beverage-specific ingredient bans) takes priority
      // because its hints are more specific and corrective than the generic scan.
      let retryHint = "";
      if (attempt > 1) {
        if (beverageValidation && !beverageValidation.passed) {
          retryHint = beverageValidation.retryHint;
        } else if (beverageScan && !beverageScan.passed) {
          retryHint =
            `\n\nPREVIOUS ATTEMPT VIOLATION — fix this before generating:\n` +
            `${beverageScan.message}\n` +
            `Ensure every ingredient and the drink name are fully compliant with the dietary rules above.`;
        }
        retryHint += `\n\n${buildRejectedCandidatePrompt(humanFoodExecutionState)}`;
      }

      if (isDev) console.log(`[BEVERAGE] Calling OpenAI GPT-4o (attempt ${attempt})...`);
      const completion = await getOpenAI().chat.completions.create({
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt + retryHint }],
        response_format: { type: "json_object" },
      });
      if (isDev) console.log("[BEVERAGE] OpenAI response received");

      try {
        const rawText = completion.choices[0]?.message?.content || "{}";
        meal = JSON.parse(rawText);
        if (isDev) console.log("[BEVERAGE] Generated response parsed");
      } catch (parseErr) {
        console.error("Beverage Creator JSON parse error:", parseErr);
        return { status: 500, body: { error: "AI returned invalid JSON for beverage" } };
      }

      // ── Layer 1: Solid-food fast-fail guard ───────────────────────────────
      if (isSolidFood(meal)) {
        recordRejectedHumanFoodCandidate(humanFoodExecutionState, meal);
        console.warn(`[BEVERAGE] Generated non-beverage result rejected; requestId=${(req as any).id ?? "unavailable"}`);
        if (attempt >= MAX_BEVERAGE_ATTEMPTS) {
          return { status: 400, body: {
            error: "INVALID_BEVERAGE",
            message: "The generator produced food instead of a drink. Please try again or use the dropdown.",
            retryable: true,
          } };
        }
        beverageScan = { passed: false, message: `Output was food ("${meal.name}"), not a beverage. You MUST generate a ${categoryLabel} drink.` } as any;
        beverageValidation = null;
        continue;
      }

      // Settle nutrition against ingredients before any protocol or clinical gate.
      const nutritionCheck = applyBatchNutritionReconciliation(meal, serving.count);
      if (!nutritionCheck.ok) {
        recordRejectedHumanFoodCandidate(humanFoodExecutionState, meal);
        if (attempt >= MAX_BEVERAGE_ATTEMPTS) {
          return { status: 422, body: {
            error: "BEVERAGE_NUTRITION_INCONSISTENT",
            message: "We couldn't verify the nutrition for this drink. Please try again.",
            retryable: true,
          } };
        }
        beverageScan = { passed: false, message: nutritionCheck.hint } as any;
        beverageValidation = null;
        continue;
      }

      // ── Layer 2: Post-gen protocol scan (dietary restriction compliance) ──
      beverageScan = scanBeverageOutput(meal, beverageEnvelope, {
        generatorName: 'beverage_creator',
        skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
        overriddenAllergens: _overriddenBeverageAllergens.length > 0 ? _overriddenBeverageAllergens : undefined,
      });

      // ── Layer 2b: Keto carb-total gate ────────────────────────────────────
      // Ingredient-name scanning alone cannot catch a drink where every ingredient
      // is individually "allowed" but the total carbs are non-keto. After the
      // ingredient scan passes, verify the generated nutrition total.
      // Threshold: 15g carbs per serving — lenient enough for berries + coconut
      // but catches real violations like a 60g carb "keto" athletic drink.
      if (beverageScan?.passed && activeRestrictions.includes("keto") && !userDietOverride) {
        const generatedCarbs = Number(meal.nutrition?.carbs ?? 0);
        const KETO_BEVERAGE_CARB_CEILING = 15;
        if (generatedCarbs > KETO_BEVERAGE_CARB_CEILING) {
          const carbMsg = `Generated beverage has ${generatedCarbs}g carbs — exceeds the keto limit of ${KETO_BEVERAGE_CARB_CEILING}g per serving. Regenerate using lower-carb ingredients (avoid high-sugar fruit, coconut water in large amounts, sweetened bases).`;
          console.log(`[BEVERAGE] Generated result rejected by nutrition policy; requestId=${(req as any).id ?? "unavailable"}`);
          beverageScan = { passed: false, message: carbMsg, violations: [], instructionViolations: [] } as any;
        }
      }

      if (!beverageScan?.passed) {
        recordRejectedHumanFoodCandidate(humanFoodExecutionState, meal);
        const failedScan = beverageScan ?? {
          passed: false,
          message: "The generated beverage could not be verified against your nutrition settings.",
        };
        console.log(`[BEVERAGE] Generated result rejected by protocol; requestId=${(req as any).id ?? "unavailable"}`);
        beverageValidation = null;
        if (attempt >= MAX_BEVERAGE_ATTEMPTS) {
          finalRejection = {
            error: "PROTOCOL_VIOLATION",
            message: failedScan.message,
            retryable: true,
            rejectionKind: getBeverageRejectionKind(
              containsAlcoholContent(meal)
                ? [{ isAlcohol: true }]
                : undefined,
              "protocol",
            ),
            protocolName: knownProtocolName,
            violations: Array.isArray((failedScan as any).violations)
              ? (failedScan as any).violations.map((violation: any) =>
                  String(violation?.message ?? violation?.term ?? violation),
                )
              : undefined,
          };
          break;
        }
        continue;
      }

      // ── Layer 3: Clinical medical validator (ingredient-level hard bans) ──
      // Runs only when the protocol scan passes. Checks the generated ingredient
      // list against the structured ban registry in beverageMedicalRules.ts.
      // This is the system-controlled enforcement gate — not AI guidance.
      beverageValidation = validateBeverageOutput(
        meal,
        beverageEnvelope,
        beverageContext.builder,
      );

      if (!beverageValidation.passed) {
        recordRejectedHumanFoodCandidate(humanFoodExecutionState, meal);
        console.warn(`[BEVERAGE] Generated result rejected by clinical policy; requestId=${(req as any).id ?? "unavailable"}`);

        // ── Auto-fix: surgical ingredient swap before burning an OpenAI retry ──
        // Only fires for simple non-alcohol violations with a known safe swap.
        // If the fix resolves all violations the loop breaks immediately —
        // zero extra latency, zero extra token cost.
        const autoFix = attemptBeverageAutoFix(meal, beverageValidation.violations);
        if (autoFix) {
          const fixedValidation = validateBeverageOutput(meal, beverageEnvelope, beverageContext.builder);
          if (fixedValidation.passed) {
            console.log(`[BEVERAGE] Generated result adjusted to satisfy policy; requestId=${(req as any).id ?? "unavailable"}`);
            beverageValidation = fixedValidation;
            break;
          }
          console.log(`⚠️ [BEVERAGE] Auto-fix applied but re-validation still failed — falling through to retry`);
        }

        if (attempt >= MAX_BEVERAGE_ATTEMPTS) {
          finalRejection = {
            error: "CLINICAL_VIOLATION",
            message:
              `This beverage cannot be generated safely for your health profile. ` +
              `Violations: ${beverageValidation.violations.map(v => v.rule).join("; ")}`,
            retryable: true,
            rejectionKind: getBeverageRejectionKind(
              beverageValidation.violations,
              "clinical",
            ),
            protocolName: knownProtocolName,
            violations: beverageValidation.violations.map((violation) => violation.rule),
          };
          break;
        }
        continue;
      }

      const humanFoodValidation = validateCreatorHumanFoodResult(
        "beverage_creator",
        meal,
        humanFoodContext,
      );
      if (!humanFoodValidation.valid) {
        recordRejectedHumanFoodCandidate(humanFoodExecutionState, meal);
        beverageScan = {
          passed: false,
          message: `Human Food Context validation failed: ${humanFoodValidation.violations.join(", ")}`,
        } as any;
        beverageValidation = null;
        if (attempt >= MAX_BEVERAGE_ATTEMPTS) {
          finalRejection = {
            error: "PROTOCOL_VIOLATION",
            message: "The beverage could not be verified against today's nutrition requirements.",
            retryable: true,
            rejectionKind: getBeverageRejectionKind(undefined, "protocol"),
            protocolName: knownProtocolName,
          };
          break;
        }
        continue;
      }

      // All three layers passed — output is clean
      break;
    }

    if (finalRejection) {
      if (threeChoiceMode || !shouldOfferBeverageAlternatives(process.env.NODE_ENV)) {
        return { status: 400, body: {
          error: finalRejection.error,
          message: finalRejection.message,
          ...(finalRejection.violations && { violations: finalRejection.violations }),
          retryable: true,
        } };
      }
      const alternatives = await generateValidatedAlternatives(finalRejection);
      return { status: 400, body: {
        ...finalRejection,
        alternatives,
      } };
    }

    // ── Dish Identity Validator (Phase 5) ─────────────────────────────────────
    // Only runs for named drinks. A catastrophic deviation (completely wrong
    // culinary result) is surfaced as an explicit error — never silent fallback.
    if (_beverageIsNamed && meal) {
      try {
        const identityResult = validateDishIdentity(_beverageIdentifier, meal, _beverageDishDirective);
        if (identityResult.catastrophicDeviation) {
          console.error(`[BEVERAGE] DISH_IDENTITY_REJECTED; requestId=${(req as any).id ?? "unavailable"}`);
          const conflictSummary = (_beverageDishDirective?.conflicts ?? [])
            .map(c => `${c.component} (${c.guardrail})`)
            .join(", ");
          return { status: 400, body: {
            error: "DISH_IDENTITY_FAILURE",
            dishIdentityFailure: true,
            message:
              `We couldn't make "${_beverageIdentifier}" within your current constraints` +
              (conflictSummary ? ` — conflicts: ${conflictSummary}` : "") +
              `. Rather than serve you a different drink, we're being upfront: try adjusting your request or your safety settings.`,
            conflicts: _beverageDishDirective?.conflicts ?? [],
            retryable: true,
          } };
        }
        console.log(`[BEVERAGE] Dish identity validated; requestId=${(req as any).id ?? "unavailable"}`);
      } catch (e) {
        console.warn(`[BEVERAGE] DISH_IDENTITY_VALIDATION_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    originalMeasurementsValid =
      validateGeneratedIngredientMeasurements(meal?.ingredients);

    const normalizedIngredients = normalizeIngredients(meal.ingredients || []);
    meal.ingredients = normalizedIngredients;
    const liquidValidation = validateLiquidNutritionOutput(meal, activeLiquidProtocol);
    if (liquidValidation.passed === false) {
      return { status: 400, body: {
        error: "LIQUID_NUTRITION_CONFLICT",
        message: liquidValidation.message,
        retryable: true,
      } };
    }

    const ingredientNames = normalizedIngredients.map((i: any) =>
      String(i.name ?? "").toLowerCase()
    );

    // ── GLP-1 post-generation macro validation ─────────────────────────────
    // Validates the final beverage against the patient's resolved fat ceiling,
    // calorie target, and protein floor. Prompt-level guidance alone is not
    // sufficient for clinical enforcement.
    // NOTE: the OpenAI response schema puts macros under meal.nutrition.* —
    // reading from meal.* directly always yields 0 because GPT puts them nested.
    if (beverageGlp1ResolvedTargets) {
      const { validateMealForDiet: _bevValidate } = await import("../services/guardrails");
      const mealNutrition = meal.nutrition ?? {};
      const bevGlp1Check = _bevValidate(
        {
          name: String(meal.name ?? ""),
          ingredients: normalizedIngredients.map((i: any) => ({ name: String(i.name ?? "") })),
          macros: {
            calories: Number(mealNutrition.calories ?? 0),
            protein: Number(mealNutrition.protein ?? 0),
            fat: Number(mealNutrition.fat ?? 0),
          },
        },
        null,
        undefined,
        true, // beverages are snack-equivalent for GLP-1 sizing
        beverageGlp1ResolvedTargets,
      );
      if (!bevGlp1Check.isValid) {
        console.error(`[BEVERAGE] Generated result rejected by GLP-1 policy; requestId=${(req as any).id ?? "unavailable"}`);
        const finalGlp1Rejection: BeverageProtocolRejection = {
          error: "PROTOCOL_VIOLATION",
          message: `Generated beverage exceeds GLP-1 clinical limits: ${bevGlp1Check.violations[0]}. Please try again.`,
          violations: bevGlp1Check.violations,
          retryable: true,
          rejectionKind: getBeverageRejectionKind(undefined, "macro"),
          protocolName: "GLP-1",
        };
        if (threeChoiceMode || !shouldOfferBeverageAlternatives(process.env.NODE_ENV)) {
          return { status: 400, body: {
            error: finalGlp1Rejection.error,
            message: finalGlp1Rejection.message,
            violations: finalGlp1Rejection.violations,
            retryable: true,
          } };
        }
        const alternatives = await generateValidatedAlternatives(finalGlp1Rejection);
        return { status: 400, body: {
          ...finalGlp1Rejection,
          alternatives,
        } };
      }
      console.log(`[BEVERAGE] Generated result passed GLP-1 policy; requestId=${(req as any).id ?? "unavailable"}`);
    }

    let userConditions: string[] = [];
    if (userId && userId !== "1") {
      try {
        const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (dbUser?.healthConditions && Array.isArray(dbUser.healthConditions)) {
          userConditions = dbUser.healthConditions;
          console.log(`[BEVERAGE] Medical policy loaded; requestId=${(req as any).id ?? "unavailable"}`);
        }
      } catch (err) {
        console.warn(`[BEVERAGE] MEDICAL_POLICY_LOAD_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
      }
    }

    const constraints: any = {
      lowGlycemicMode: dietaryPreferences?.includes("low-sugar") || false,
      conditions: userConditions,
    };

    let medicalBadges = computeMedicalBadges(constraints, ingredientNames);
    let alphaGalBadge = computeAlphaGalBadge(
      `${(meal as any).name || ""} ${(meal as any).description || ""}`,
      ingredientNames,
      userConditions
    );

    let imageUrl: string | null = null;

    // Creator System 2-pass transformation — applied after all safety checks and normalization.
    const beverageCreatorSystem =
      userId && userId !== "1" ? await resolveCreatorSystemForUser(userId) : null;
    if (userId && userId !== "1") {
      meal = await applyCreatorTransformation(meal, beverageCreatorSystem!, "beverage");
    }

    // Final response-only title guard. Explicit request values take precedence
    // over profile context so an override/selection is the identity shown.
    meal.name = ensureBeverageDietTitle(meal.name, titleDietRestrictions, rawLang);

    const finalBeverageEnforcement = await enforceFinalCreatorCandidates({
      candidates: [meal],
      validate: validateFinalBeverageCandidate,
      repair: async (repairInstructions) => {
        const repairCompletion = await getOpenAI().chat.completions.create({
          model: "gpt-4o",
          messages: [{
            role: "user",
            content:
              `${prompt}\n\nRepair this rejected beverage without changing the requested drink identity, ` +
              `category, serving count, cuisine, flavor, sweetness, or texture.\n` +
              `${JSON.stringify(meal)}\n\n${repairInstructions.join("\n")}`,
          }],
          response_format: { type: "json_object" },
        });
        let repaired = JSON.parse(repairCompletion.choices[0]?.message?.content || "{}");
        originalMeasurementsValid =
          validateGeneratedIngredientMeasurements(repaired?.ingredients);
        if (!originalMeasurementsValid) return [];
        if (!applyBatchNutritionReconciliation(repaired, serving.count).ok) return [];

        repaired.ingredients = normalizeIngredients(repaired.ingredients || []);
        const repairedMedical = validateBeverageOutput(
          repaired,
          beverageEnvelope,
          beverageContext.builder,
        );
        if (!repairedMedical.passed) {
          attemptBeverageAutoFix(repaired, repairedMedical.violations);
        }
        if (beverageCreatorSystem) {
          repaired = await applyCreatorTransformation(repaired, beverageCreatorSystem, "beverage");
        }
        repaired.name = ensureBeverageDietTitle(repaired.name, titleDietRestrictions, rawLang);
        return [repaired];
      },
    });
    if (finalBeverageEnforcement.accepted.length === 0) {
      const validations = finalBeverageEnforcement.validations.map(({ result }) => result);
      const reviewRequired = validations.some(({ outcome }) => outcome === "review_required");
      return { status: reviewRequired ? 409 : 422, body: {
        code: reviewRequired
          ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
          : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
        status: reviewRequired ? "review_required" : "blocked",
        message: "No beverage passed universal final validation.",
        retryable: false,
        findings: validations.flatMap(({ findings }) => findings),
        authoritativeContextFingerprint: humanFoodContext.internalFingerprint,
      } };
    }
    meal = finalBeverageEnforcement.accepted[0];
    if (validateFinalBeverageCandidate(meal).outcome !== "pass") {
      return { status: 422, body: {
        code: "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
        message: "The final beverage response did not pass universal validation.",
        retryable: false,
      } };
    }

    // Use only the final accepted recipe for metadata and images.
    const finalIngredientNames = (meal.ingredients ?? []).map((item: any) =>
      String(typeof item === "string" ? item : item.name ?? "").toLowerCase());

    medicalBadges = computeMedicalBadges(constraints, finalIngredientNames);
    alphaGalBadge = computeAlphaGalBadge(
      `${meal.name || ""} ${meal.description || ""}`,
      finalIngredientNames,
      userConditions,
    );

    // Batch images remain deferred until distinct-choice acceptance.
    if (!threeChoiceMode) {
      try {
        imageUrl = await generateMealImageUnified(
          meal.name, finalIngredientNames, "beverage",
        );
      } catch (imgErr) {
        console.warn("[BEVERAGE] Image generation failed:", imgErr);
      }
    }

    if (isDev) console.log("[BEVERAGE] Sending response (image handled client-side)...");

    const { complianceSection: bevCompliance, dietClassification: bevDietClass } =
      buildMealComplianceBundle(meal, beverageEnvelope, { isChefAdapted: dietAdapted });
    if (typeof meal?.name !== "string" || !meal.name.trim()) {
      throw new Error("Final beverage output is empty");
    }
    return { status: 200, body: {
      ...meal,
      imageUrl,
      medicalBadges,
      ...(alphaGalBadge && { alphaGalBadge }),
      ...(dietAdapted && { dietAdapted: true, dietNotice }),
      complianceSection: bevCompliance,
      dietClassification: bevDietClass,
      consideredForYou: buildHydrationConsideredForYou({
        envelope: beverageEnvelope,
        builder: beverageContext.builder,
        liquidProtocol: activeLiquidProtocol,
        glp1Active: beverageGlp1Active,
      }),
      ...(dietCategoryStrategy.conflictLevel !== 'none' && {
        dietCategoryConflict: dietCategoryStrategy.conflictLevel,
        requestedCategory: dietCategoryStrategy.requestedCategory,
        effectiveCategory: dietCategoryStrategy.effectiveCategory,
      }),
      meta: {
        beverageCategory,
        flavorFamily,
        specificDrink,
        servingSize,
        dietaryPreferences,
      },
    } };
    }

    let response: { status: number; body: any };
    if (!threeChoiceMode) {
      response = await generateValidatedBeverage(prompt);
    } else {
      const choices: any[] = [];
      let firstFailure: { status: number; body: any } | undefined;
      // Three bounded candidate slots; each retains the original maximum
      // three generation attempts plus the original final repair allowance.
      for (let slot = 0; slot < 3; slot++) {
        const varietyPrompt =
          `\n\nBEVERAGE CHOICE ${slot + 1} OF UP TO 3:\n` +
          `Create one complete beverage using the unchanged recipe schema and serving count above. ` +
          `Stay within the requested drink identity, format, flavor, performance goal, and every safety rule. ` +
          `When the request allows it, vary meaningful base ingredients or preparation, not just names, garnishes, or quantities. ` +
          `Never switch to an unrelated drink to create variety.\n` +
          (choices.length ? `Already accepted choices (do not repeat): ${JSON.stringify(choices.map((choice) => ({
            name: choice.name, ingredients: choice.ingredients, instructions: choice.instructions,
          })))}\n` : "") +
          buildRejectedCandidatePrompt(humanFoodExecutionState);
        let candidate: { status: number; body: any };
        try {
          candidate = await generateValidatedBeverage(prompt + varietyPrompt);
        } catch (error) {
          // A failed candidate must not discard another fully validated recipe.
          // Authorization completion still runs once, after the entire batch.
          console.warn(`[BEVERAGE] CHOICE_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
          candidate = { status: 500, body: { error: "Failed to create beverage" } };
        }
        if (candidate.status !== 200) {
          firstFailure ??= candidate;
          continue;
        }
        if (!isDistinctBeverageChoice(candidate.body, choices)) continue;
        const choice = { ...candidate.body, id: `beverage-choice-${randomUUID()}` };
        try {
          choice.imageUrl = await generateMealImageUnified(
            choice.name,
            (choice.ingredients ?? []).map((item: any) =>
              String(typeof item === "string" ? item : item.name ?? "").toLowerCase()),
            "beverage",
          );
        } catch {
          choice.imageUrl = null;
        }
        choices.push(choice);
      }
      response = choices.length
        ? { status: 200, body: {
            choices,
            requestedChoiceCount: 3,
            ...(choices.length < 3 && {
              choiceNotice: `Only ${choices.length} distinct beverage${choices.length === 1 ? "" : "s"} passed the existing checks for this request.`,
            }),
          } }
        : firstFailure ?? { status: 422, body: {
            code: "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
            message: "No beverage passed universal final validation.",
            retryable: false,
          } };
    }
    if (response.status === 200) {
      await humanFoodRequestScope.completeAuthorization();
      if (userId && userId !== "1") {
        emitActivityEvent({
          ownerUserId: String(userId),
          eventType: "beverage_generated",
          eventClass: "usage",
          sourceFeature: "beverage_creator",
          metadata: { beverageCategory, flavorFamily, specificDrink },
        }).catch((err) => console.error("[ActivityEvents]", err.message));
      }
    }
    return res.status(response.status).json(response.body);
  } catch (err: any) {
    console.error(`[BEVERAGE] REQUEST_FAILED; requestId=${(req as any).id ?? "unavailable"}`);
    const status = Number.isInteger(err?.status) ? err.status : 500;
    return res.status(status).json({
      error: status === 500 ? "Failed to create beverage" : err.message,
      ...(err?.code ? { code: err.code } : {}),
    });
  } finally {
    await humanFoodRequestScope?.releaseAuthorization();
  }
});

export default beverageCreatorRouter;
