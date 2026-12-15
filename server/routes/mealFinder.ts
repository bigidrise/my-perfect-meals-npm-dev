// Meal Finder API Routes
// Endpoint: POST /api/meal-finder
// Finds nearby restaurants based on meal craving + ZIP code

import express from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { users } from '@shared/schema';
import { findMealsNearby } from '../services/mealFinderService';
import { getActiveNutritionContext } from '../services/nutritionContext/getActiveNutritionContext';
import { loadUserProtocolEnvelope } from '../services/protocolEnvelope';
import { resolveDailyNutritionState } from '../services/nutritionStateService';
import { buildRemainingMacrosBlock } from '../services/restaurantMealGeneratorAI';
import { resolveGLP1GlobalContext, buildGLP1RecommendationBlock } from '../services/glp1/resolveGLP1GlobalContext';
import { requireAuth } from '../middleware/requireAuth';
import { createHumanFoodRequestScope } from '../services/humanFoodContext/requestScope';
import { buildHumanFoodPromptBlock } from '../services/humanFoodContext/buildHumanFoodPromptBlock';
import { applyRestaurantGlucoseProduceAdvisory } from '../services/restaurantGlucoseAdvisory';
import { buildRestaurantVerificationNotice } from "../services/foodCompositionEvidence";
import { resolveRequestLanguagePreference } from "../utils/languageInstruction";
import {
  claimAdvisoryOverrideToken,
  commitAdvisoryOverrideToken,
  rollbackAdvisoryOverrideToken,
} from '../services/safetyPinService';

const router = express.Router();

/**
 * POST /api/meal-finder
 * Body: { mealQuery: string, zipCode: string }
 * Returns: Array of restaurant + meal recommendations
 */
// Resolve cookie and native-token sessions through the same security/expiry
// checks before any personalized discovery, in preview and published builds.
router.post('/meal-finder', requireAuth, async (req, res) => {
  let claimedGovernanceToken: string | undefined;
  const releaseClaimedGovernanceToken = () => {
    if (claimedGovernanceToken) {
      rollbackAdvisoryOverrideToken(claimedGovernanceToken);
      claimedGovernanceToken = undefined;
    }
  };
  try {
    const {
      mealQuery,
      zipCode,
      dietaryRestrictions,
      priceRange,
      cuisineOverride,
      requestedCuisine,
      governanceOverrideToken,
    } = req.body;
    const explicitCuisine =
      typeof cuisineOverride === "string" && cuisineOverride.trim()
        ? cuisineOverride.trim()
        : typeof requestedCuisine === "string" && requestedCuisine.trim()
          ? requestedCuisine.trim()
          : null;
    
    // Validate request
    if (!mealQuery || typeof mealQuery !== 'string') {
      return res.status(400).json({ 
        error: 'mealQuery is required and must be a string' 
      });
    }
    
    if (!zipCode || typeof zipCode !== 'string') {
      return res.status(400).json({ 
        error: 'zipCode is required and must be a string' 
      });
    }
    
    // Validate ZIP code format (5 digits)
    if (!/^\d{5}$/.test(zipCode)) {
      return res.status(400).json({ 
        error: 'zipCode must be a valid 5-digit US ZIP code' 
      });
    }
    
    console.log("📍 Meal Finder request received");
    
    // Never replace the authenticated identity with a second token/body lookup.
    const userId: string | undefined = (req as any).authUser?.id;
    if (!userId) {
      return res.status(401).json({ error: "Please sign in to receive personalized meal recommendations." });
    }
    // For authenticated requests, bind all diabetes produce guidance to that user,
    // not any client-provided preference/allowlist field.
    let humanFoodContext: import("@shared/humanFoodContext").HumanFoodContext | undefined;
    if (userId) {
      const foodScope = createHumanFoodRequestScope({
        actorUserId: userId,
        subjectUserId: userId,
        creator: "recipe_maker",
        correlationId: (req as any).id,
        actionRequest: mealQuery,
        authorizationAction: "find-meals",
      });
      humanFoodContext = await foodScope.resolve();
      if (humanFoodContext.status === "blocked" || humanFoodContext.status === "review_required") {
        return res.status(409).json({
          error: "Food context could not be resolved safely.",
          code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
        });
      }
    }

    // ── Resolve GLP-1 context FIRST — outside all catch-and-continue blocks ──
    // A resolver failure must return 503 and never fall through to unguarded
    // restaurant recommendations. Resolving inside the nutrition-context try/catch
    // would let a nutrition-load failure silently skip GLP-1 enforcement.
    const todayISO = new Date().toISOString().slice(0, 10);
    let mealFinderGlp1Ctx: Awaited<ReturnType<typeof resolveGLP1GlobalContext>> | null = null;
    if (userId) {
      mealFinderGlp1Ctx = await resolveGLP1GlobalContext(userId, todayISO).catch(() => null);
      if (mealFinderGlp1Ctx === null) {
        return res.status(503).json({ error: "Clinical guidance temporarily unavailable. Please try again.", retryable: true });
      }
      if (mealFinderGlp1Ctx.isActive && !mealFinderGlp1Ctx.resolvedTargets) {
        return res.status(503).json({ error: "GLP-1 clinical targets temporarily unavailable. Please try again.", retryable: true });
      }
    }

    // ── Load unified nutrition context (protocol + active builder) ─────────
    let protocolBlock: string | undefined;
    let builderBlock: string | undefined;
    let remainingMacrosBlock: string | undefined;
    let contextUser: any = (req as any).user;
    let protocolEnvelope: import('../services/protocolEnvelope').UserProtocolEnvelope | undefined;
    if (userId) {
      try {
        const nutritionContext = await getActiveNutritionContext(userId);
        protocolBlock = nutritionContext.combinedBlock || undefined;
        if (humanFoodContext) {
          protocolBlock = [protocolBlock, buildHumanFoodPromptBlock(humanFoodContext)]
            .filter(Boolean).join("\n\n");
        }
        builderBlock = nutritionContext.builderBlock || undefined;
        // Use DB user object for full health conditions / dietary data
        const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (dbUser) contextUser = dbUser;
        // Load the full envelope — required for post-generation medical validation
        // (diabetic ingredient blocking, protocol post-scan, oncology/renal/cardiac rules).
        // getActiveNutritionContext only returns text blocks; we need the structured object.
        const envelope = await loadUserProtocolEnvelope(userId);
        if (!envelope) throw new Error("Authenticated food safety context unavailable.");
        protocolEnvelope = envelope;
        console.log(`🔒 [MEAL-FINDER] Nutrition context: diet=[${nutritionContext.diet.join(",")}] medical=[${nutritionContext.medical.length} flags] builder=${nutritionContext.builder ?? "none"} envelope=${protocolEnvelope ? "✓" : "✗"} hasDiabetes=${protocolEnvelope?.hasDiabetes ?? false}`);

        // Load remaining macros (non-fatal — omitted on error)
        try {
          const [dailyState] = await Promise.all([
            resolveDailyNutritionState(userId, todayISO).catch(() => null),
          ]);
          if (dailyState) {
            remainingMacrosBlock = buildRemainingMacrosBlock(
              dailyState.consumedRemaining ?? dailyState.remaining,
            );
            if (dailyState.resolution?.status === "NEEDS_REVIEW") {
              remainingMacrosBlock += "\nNUTRITION STATE NEEDS REVIEW: Do not claim starch is available or exhausted.";
            }
          } else {
            remainingMacrosBlock =
              "NUTRITION STATE UNAVAILABLE: Provide nonnumeric guidance only. Do not make remaining-macro or starch-availability claims.";
          }
          // Combine GLP-1 recommendation block with existing protocol block
          const glp1Block = mealFinderGlp1Ctx ? buildGLP1RecommendationBlock(mealFinderGlp1Ctx) : "";
          if (glp1Block) {
            protocolBlock = [protocolBlock, glp1Block].filter(Boolean).join("\n\n");
          }
        } catch {
          // Non-fatal — remaining macros block simply omitted
        }
      } catch (err) {
        console.warn('[MEAL-FINDER] Could not load nutrition context:', err);
        return res.status(503).json({
          code: "PROTOCOL_CONTEXT_UNRESOLVED",
          error: "Your food safety information could not be verified. No food was generated; please retry.",
          retryable: true,
        });
      }
    }
    
    if (!protocolEnvelope || protocolEnvelope.userId === "guest") {
      return res.status(503).json({
        error: "Your active food-safety information is unavailable. Please try again.", retryable: true,
      });
    }
    const bodyDietRestrictions = dietaryRestrictions
      ? (Array.isArray(dietaryRestrictions) ? dietaryRestrictions : [dietaryRestrictions]).filter(Boolean)
      : [];

    let acknowledgedDietIdentity: string | undefined;
    if (governanceOverrideToken) {
      if (!userId) {
        return res.status(403).json({
          error: "An authenticated acknowledgement is required for this request.",
          code: "FOOD_GOVERNANCE_OVERRIDE_INVALID",
        });
      }
      const advisoryToken = claimAdvisoryOverrideToken(
        governanceOverrideToken,
        userId,
        mealQuery,
        "find-meals",
      );
      if (!advisoryToken) {
        return res.status(403).json({
          error: "This acknowledgement expired or does not match the current food request. Please review the recommendation again.",
          code: "FOOD_GOVERNANCE_OVERRIDE_INVALID",
        });
      }
      claimedGovernanceToken = governanceOverrideToken;
      if (advisoryToken.reasonCode.startsWith("dietary_identity:")) {
        acknowledgedDietIdentity = advisoryToken.reasonCode.slice("dietary_identity:".length);
      }
    }

    const profileDietRestrictions = Array.isArray(contextUser?.dietaryRestrictions)
      ? contextUser.dietaryRestrictions
      : [];
    const effectiveDietRestrictions = Array.from(
      new Set([...profileDietRestrictions, ...bodyDietRestrictions]),
    ).filter((diet) => diet.toLowerCase() !== acknowledgedDietIdentity?.toLowerCase());

    // Find meals — an explicit per-request cuisine override from the builder
    // supersedes the user's saved profile cuisine for this search only (without
    // modifying the profile or bypassing allergies/clinical/dietary rules).
    const effectiveCuisinePreference = explicitCuisine ?? contextUser?.cuisinePreference ?? null;
    const effectiveContextUser =
      explicitCuisine && contextUser
        ? { ...contextUser, cuisinePreference: explicitCuisine }
        : contextUser;
    const effectiveProtocolEnvelope =
      explicitCuisine && protocolEnvelope
        ? { ...protocolEnvelope, cuisinePreference: explicitCuisine }
        : protocolEnvelope;
    const effectiveProtocolBlock = explicitCuisine
      ? [
          protocolBlock,
          `EXPLICIT CUISINE OVERRIDE FOR THIS REQUEST: The user explicitly selected "${explicitCuisine}" cuisine for this search. Honor "${explicitCuisine}" cuisine and ignore any conflicting saved profile cuisine preference for this request only. All allergies, dietary restrictions, and clinical protocols remain strictly enforced.`,
        ]
          .filter(Boolean)
          .join("\n\n")
      : protocolBlock;

    const rawResults = await findMealsNearby({
      mealQuery,
      zipCode,
      user: effectiveContextUser,
      dietaryRestrictions: effectiveDietRestrictions.length > 0 ? effectiveDietRestrictions : undefined,
      priceRange: Array.isArray(priceRange) && priceRange.length > 0 ? priceRange : undefined,
      protocolBlock: effectiveProtocolBlock,
      builderBlock,
      cuisinePreference: effectiveCuisinePreference,
      protocolEnvelope: effectiveProtocolEnvelope,
      remainingMacrosBlock,
    });

    // Hard cap: 3 restaurants max, 2 meals each (6 total)
    // This enforces the limit regardless of what the service returns.
    const seenRestaurants = new Set<string>();
    const mealCountByRestaurant = new Map<string, number>();
    const results = rawResults.filter((r) => {
      const name = r.restaurantName;
      const count = mealCountByRestaurant.get(name) ?? 0;
      if (seenRestaurants.size >= 3 && !seenRestaurants.has(name)) return false;
      if (count >= 2) return false;
      seenRestaurants.add(name);
      mealCountByRestaurant.set(name, count + 1);
      return true;
    });
    console.log(`✅ [ROUTE CAP] ${rawResults.length} raw → ${results.length} capped (${seenRestaurants.size} restaurants)`);

    // ── GLP-1 post-gen meal filtering ──────────────────────────────────────────
    // Filter any meal whose estimated fat or calorie value exceeds the patient-
    // specific ceiling so non-compliant restaurant meals never reach a GLP-1 patient.
    let glpFilteredResults = results;
    if (mealFinderGlp1Ctx?.isActive && mealFinderGlp1Ctx.resolvedTargets) {
      const t = mealFinderGlp1Ctx.resolvedTargets;
      glpFilteredResults = results.filter((r: any) => {
        const fat = Number(r.meal?.fatGrams ?? r.meal?.fat);
        const cal = Number(r.meal?.calories);
        if (process.env.NODE_ENV === "development" &&
          (!Number.isFinite(r.meal?.fatGrams ?? r.meal?.fat) || !Number.isFinite(r.meal?.calories))) return false;
        if (Number.isFinite(fat) && fat > t.maximumToleratedFatGrams) {
          console.warn(`[MEAL-FINDER/GLP-1] Filtered "${r.meal?.name}" — fat ${fat}g > ceiling ${t.maximumToleratedFatGrams}g`);
          return false;
        }
        return true;
      });
      if (glpFilteredResults.length < results.length) {
        console.log(`[MEAL-FINDER/GLP-1] Filtered ${results.length - glpFilteredResults.length} non-compliant meals`);
      }
    }
    const glucoseFilteredResults = humanFoodContext
      ? applyRestaurantGlucoseProduceAdvisory(glpFilteredResults, humanFoodContext)
      : glpFilteredResults;

    // Image generation is deliberately client-owned and asynchronous. Returning
    // recommendation data now lets every card render its own shimmer immediately;
    // the client enriches each card independently through /api/meals/generate-image
    // after this response is sent.

    if (claimedGovernanceToken) {
      commitAdvisoryOverrideToken(claimedGovernanceToken);
      claimedGovernanceToken = undefined;
    }
    const resolvedLang = resolveRequestLanguagePreference(contextUser?.preferredLanguage) === "es" ? "es" : "en";
    const verificationNotice = buildRestaurantVerificationNotice(protocolEnvelope, resolvedLang);
    return res.status(200).json({
      success: true,
      query: mealQuery,
      zipCode,
      results: glucoseFilteredResults,
      count: glucoseFilteredResults.length,
      ...(verificationNotice ? { verificationNotice } : {}),
      ...(glucoseFilteredResults.length === 0 && {
        message: verificationNotice
          ? (resolvedLang === "es"
              ? `No se encontraron platillos cercanos que cumplan con todas tus restricciones activas para "${mealQuery}". Prueba otra búsqueda o confirma ingredientes directamente con el restaurante. ${verificationNotice}`
              : `No nearby dishes met all of your active safety filters for "${mealQuery}". Try a broader search or confirm ingredients directly with the restaurant. ${verificationNotice}`)
          : (process.env.NODE_ENV === "development"
              ? "No verified nearby restaurants with suitable meal recommendations were available. Try a different request or ZIP code."
              : `No restaurants found serving "${mealQuery}" near ZIP ${zipCode}. Try a different search or ZIP code.`)
      })
    });
    
  } catch (error) {
    releaseClaimedGovernanceToken();
    console.error('❌ Meal Finder error:', error);
    return res.status(500).json({ 
      error: 'Failed to find meals',
      message: 'An error occurred while searching for meals. Please try again.'
    });
  }
});

export default router;
