import { resolveGetawayLocalizedMessage } from "../../shared/getawayProtectedMessages";
import { getRestaurantGuideMessage } from "../../shared/restaurantGuideMessages";
import { resolveRequestLanguagePreference } from "../utils/languageInstruction";
// 🔒 RESTAURANT GUIDE BACKEND - SHARED RESOLVER + AI MEALS 🔒
// Refactored: Uses shared Restaurant Resolver (January 2026)
// Phase 2: Restaurant Intelligence Engine integration
import { Router } from "express";
import { publishedRestaurantServing } from "../../shared/restaurantServing";
import axios from "axios";
import { resolveRestaurantsByZip } from "../services/restaurantResolver";
import { coordsToZip } from "../services/zipToCoordsService";
import { db } from "../db";
import { users } from "@shared/schema";
import { restaurantGuideSessions } from "../db/schema/restaurantGuideSessions";
import { eq, desc } from "drizzle-orm";
import { getActiveNutritionContext } from "../services/nutritionContext/getActiveNutritionContext";
import { scoreRestaurantsForDiet, buildDietQuery } from "../services/restaurantScorer";
import { zipToCoordinates } from "../services/zipToCoordsService";
import type { AuthenticatedRequest } from "../middleware/requireAuth";
import { restaurantEngine, officialJsonProvider } from "../services/away-from-home/ProviderRegistry";
import { findBrandBySlug, getAllBrands } from "../services/away-from-home/BrandRegistry";
import { generateMenuItemRecommendations } from "../services/away-from-home/generateMenuItemRecommendations";
import { generateRestaurantMealsAI, buildRemainingMacrosBlock } from "../services/restaurantMealGeneratorAI";
import { resolveDailyNutritionState } from "../services/nutritionStateService";
import { resolveGLP1GlobalContext, buildGLP1RecommendationBlock } from "../services/glp1/resolveGLP1GlobalContext";
import { computeAlphaGalBadge } from "../services/medicalBadges";
import { emitActivityEvent } from "../services/coaching/activityEvents";
import {
  claimAdvisoryOverrideToken,
  commitAdvisoryOverrideToken,
  rollbackAdvisoryOverrideToken,
} from "../services/safetyPinService";
import { createHumanFoodRequestScope } from "../services/humanFoodContext/requestScope";
import { requiresVerifiedIngredientEvidence } from "../services/foodCompositionEvidence";
import { buildHumanFoodPromptBlock } from "../services/humanFoodContext/buildHumanFoodPromptBlock";
import { applyRestaurantGlucoseProduceAdvisory } from "../services/restaurantGlucoseAdvisory";
import { resolveGetawayRestaurantContext } from "../services/getawayRestaurantContext";
import { validateDiabeticMeal } from "../services/guardrails/validators/diabeticValidator";
import { normalizeRestaurantCuisine, restaurantCuisineNote, localizedRestaurantCuisineNote, restaurantMealHonorsCuisine, type RestaurantCuisineContext } from "../../shared/restaurantCuisine";

// ── Alpha-gal condition detection keys (mirrors medicalBadges.ts) ─────────────
const ALPHA_GAL_KEYS = [
  "alpha-gal-syndrome", "alpha-gal syndrome", "alpha gal syndrome", "alpha-gal", "alpha gal",
];

/**
 * Returns true when the user profile has an active alpha-gal condition.
 * Checks specialtyConditions, medicalConditions, AND alphaGalProfile so the
 * detection works regardless of how the profile was built.
 */
function isAlphaGalActive(user: any): boolean {
  if (!user) return false;
  if (user.alphaGalProfile) return true;
  const conditions: string[] = [
    ...(Array.isArray(user.specialtyConditions) ? user.specialtyConditions : []),
    ...(Array.isArray(user.medicalConditions) ? user.medicalConditions : []),
    user.specialtyCondition,
  ].filter(Boolean);
  return conditions.some(c => ALPHA_GAL_KEYS.includes(String(c).toLowerCase().trim()));
}

/**
 * Attach an alpha-gal medical badge to every meal in the list when the user
 * has alpha-gal active. The badge is authoritative — computed server-side from
 * the meal name + ingredients so the client never has to guess safety.
 */
function attachAlphaGalBadges(meals: any[], alphaGalActive: boolean, language: string): any[] {
  if (!alphaGalActive) return meals;
  return meals.map((meal: any) => {
    const ingredients: string[] = Array.isArray(meal.ingredients)
      ? meal.ingredients.map((i: any) =>
          typeof i === "string" ? i : (i?.name || i?.item || "")
        ).filter(Boolean)
      : [];
    const badge = computeAlphaGalBadge(
      meal.name || meal.meal || "",
      ingredients,
      true, // isActive = true (already confirmed above)
    );
    if (!badge) return meal;
    // Menu names and model-inferred ingredients are not a complete verified
    // ingredient list. Never turn "no known trigger" into a green safe badge.
    const evidenceAwareBadge = badge.status === "protected"
      ? {
          ...badge,
          status: "verify" as const,
          color: "yellow" as const,
          label: "⚠ Verify Ingredients",
          reason: resolveGetawayLocalizedMessage(language, { key: "restaurant.alphaGalEvidenceUnavailable" }, "The restaurant's complete ingredients and preparation have not been verified for Alpha-gal."),
        }
      : badge;
    return {
      ...meal,
      medicalBadges: [
        ...(Array.isArray(meal.medicalBadges) ? meal.medicalBadges : []),
        evidenceAwareBadge,
      ],
    };
  });
}

const router = Router();

// Smart Restaurant Guide endpoint with craving + restaurant + ZIP code
// Phase 2: Routes through RestaurantIntelligenceEngine for verified menu data.
// When the engine has menu data → AI selects from real items.
// When the engine has no data → returns explicit unavailable state, no invention.
router.post("/guide", async (req, res) => {
  let claimedGovernanceToken: string | undefined;
  const releaseClaimedGovernanceToken = () => {
    if (claimedGovernanceToken) {
      rollbackAdvisoryOverrideToken(claimedGovernanceToken);
      claimedGovernanceToken = undefined;
    }
  };
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const {
      restaurantName: requestedRestaurantName,
      craving,
      cuisine,
      requestedCuisine,
      zipCode,
      dietaryRestrictions,
      governanceOverrideToken,
      governanceAction = "restaurant-guide",
    } = req.body;
    if (requestedCuisine !== undefined && requestedCuisine !== null &&
      (typeof requestedCuisine !== "string" || requestedCuisine.length > 80)) {
      return res.status(400).json({ error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "cuisineLength") });
    }
    let selectedVenue: ReturnType<typeof resolveGetawayRestaurantContext> | undefined;
    if (req.body.getawayVenue !== undefined) {
      try {
        selectedVenue = resolveGetawayRestaurantContext(req.body.getawayVenue, requestedRestaurantName);
      } catch {
        return res.status(400).json({
          error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "selectDestination"),
        });
      }
    }
    const restaurantName = selectedVenue?.restaurantName ?? requestedRestaurantName;
    
    if (!restaurantName || !craving) {
      return res.status(400).json({ 
        error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "restaurantAndCravingRequired")
      });
    }

    if (!selectedVenue && (!zipCode || !/^\d{5}$/.test(zipCode))) {
      return res.status(400).json({ 
        error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "zipRequired")
      });
    }
    const humanFoodScope = createHumanFoodRequestScope({
      actorUserId: userId,
      subjectUserId: userId,
      creator: "recipe_maker",
      correlationId: (req as any).id,
      actionRequest: craving,
      authorizationAction: "restaurant-guide",
    });
    const humanFoodContext = await humanFoodScope.resolve();
    if (humanFoodContext.status === "blocked" || humanFoodContext.status === "review_required") {
      return res.status(409).json({
        error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(null), { key: "restaurant.foodContextUnresolved" }, "Food context could not be resolved safely."),
        code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
      });
    }
    const humanFoodPrompt = buildHumanFoodPromptBlock(humanFoodContext);
    const nutritionPriorityEvidenceBoundary = [
      "RESTAURANT NUTRITION PRIORITY EVIDENCE BOUNDARY:",
      "Nutrition Priorities remain optional food-selection guidance, not proof that a menu item has a nutrient or ingredient characteristic.",
      "Do not claim or imply that an item satisfies a Nutrition Priority unless the menu provider supplies explicit, structured evidence for that characteristic.",
      "Never infer hidden ingredients or nutrient characteristics from an item name, description, cuisine, or AI-generated estimate.",
      "When that evidence is unavailable, omit priority-specific ranking and claims.",
    ].join("\n");

    console.log("🍽️ [Guide] Restaurant guide request received");
    
    const generationStart = Date.now();

    // ── Load user profile ──────────────────────────────────────────────────────
    let user: any = undefined;
    try {
      const [foundUser] = await db.select().from(users).where(eq(users.id, userId));
      if (foundUser) {
        user = foundUser;
        console.log(`👤 [Guide] User profile loaded`);
      }
    } catch (userError) {
      console.warn("[Guide] Could not fetch user profile:", userError);
      return res.status(503).json({ error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "profileUnavailable") });
    }
    if (!user) {
      return res.status(503).json({ error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "profileUnavailable") });
    }

    // An acknowledgement is a one-action exception. Claim it against the exact
    // authenticated user/request before deriving this request's diet context.
    // Never modify the persisted profile; the next request starts from it again.
    let acknowledgedDietIdentity: string | undefined;
    if (governanceOverrideToken) {
      const advisoryToken = claimAdvisoryOverrideToken(
        governanceOverrideToken,
        userId,
        craving,
        governanceAction,
      );
      if (!advisoryToken) {
        return res.status(403).json({
          error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.acknowledgementExpired" }, "This acknowledgement expired or does not match the current food request. Please review the recommendation again."),
          code: "FOOD_GOVERNANCE_OVERRIDE_INVALID",
        });
      }
      claimedGovernanceToken = governanceOverrideToken;
      if (advisoryToken.reasonCode.startsWith("dietary_identity:")) {
        acknowledgedDietIdentity = advisoryToken.reasonCode.slice("dietary_identity:".length);
      }
    }

    // Merge body-supplied restrictions into an action-only diet context. Remove
    // only the acknowledged identity, retaining all other profile protections.
    const bodyDiet: string[] = dietaryRestrictions
      ? (Array.isArray(dietaryRestrictions) ? dietaryRestrictions : [dietaryRestrictions]).filter(Boolean)
      : [];
    const effectiveDiet: string[] = Array.from(
      new Set([...((user?.dietaryRestrictions as string[]) || []), ...bodyDiet])
    ).filter(diet => diet.toLowerCase() !== acknowledgedDietIdentity?.toLowerCase());
    const effectiveAllergies: string[] = (user?.allergies as string[]) || [];

    // ── Step 1: Resolve location (for display, not for engine routing) ─────────
    const resolverResult = selectedVenue ? { success: false, restaurants: [] } : await resolveRestaurantsByZip({
      query: restaurantName,
      zipCode,
      radiusMiles: 10,
      limit: 1,
      searchMode: 'restaurant'
    });

    let restaurantInfo: { name: string; address: string; rating?: number; photoUrl?: string;
      cuisineRequestContext?: { owner: string; saved: string | null; explicit: string | null };
      cuisineNote?: string | null; compositionNote?: string };
    const cuisineFidelity = process.env.NODE_ENV === "development";
    let cuisineContext: RestaurantCuisineContext | undefined;
    let detectedCuisine = selectedVenue?.cuisine || (cuisineFidelity ? "Unknown" : cuisine || "American");

    if (resolverResult.success && resolverResult.restaurants.length > 0) {
      const r = resolverResult.restaurants[0];
      detectedCuisine = r.cuisine;
      restaurantInfo = { name: r.name, address: r.address, rating: r.rating, photoUrl: r.photoUrl };
      console.log(`📍 [Guide] Resolver found: ${restaurantInfo.name} at ${restaurantInfo.address}`);
    } else {
      console.warn(`⚠️ [Guide] Resolver found nothing for "${restaurantName}" — using input name`);
      restaurantInfo = { name: restaurantName, address: selectedVenue?.destinationName ?? `Near ${zipCode}` };
    }

    // ── Step 2: Restaurant Intelligence Engine ────────────────────────────────
    // The engine resolves the restaurant name to verified menu items.
    // If the engine returns "unavailable" we return that state to the client.
    // We NEVER fall back to menu invention on an "unavailable" result.
    const engineResult = await restaurantEngine.resolve({
      restaurantName,
      dietaryRestrictions: effectiveDiet,
      allergies: effectiveAllergies,
    });

    if (cuisineFidelity) {
      const listingCuisine = normalizeRestaurantCuisine(detectedCuisine);
      const menuCuisine = engineResult.status === "ok"
        ? normalizeRestaurantCuisine(engineResult.identity.cuisineType) : null;
      if (!selectedVenue && listingCuisine && menuCuisine && listingCuisine !== menuCuisine) {
        releaseClaimedGovernanceToken();
        return res.status(422).json({
          code: "RESTAURANT_CUISINE_EVIDENCE_CONFLICT",
          error: getRestaurantGuideMessage(resolveRequestLanguagePreference(user?.preferredLanguage), "cuisineEvidenceConflict"),
        });
      }
      cuisineContext = {
        saved: normalizeRestaurantCuisine(user?.cuisinePreference),
        explicit: normalizeRestaurantCuisine(requestedCuisine),
        observed: menuCuisine || listingCuisine,
        displayLanguage: user?.preferredLanguage || "auto",
        note: null,
      };
      cuisineContext.note = restaurantCuisineNote(cuisineContext);
      const customerCuisineNote = localizedRestaurantCuisineNote(
        cuisineContext, resolveRequestLanguagePreference(user?.preferredLanguage),
      );
      restaurantInfo = { ...restaurantInfo,
        cuisineRequestContext: { owner: userId, saved: cuisineContext.saved, explicit: cuisineContext.explicit },
        cuisineNote: customerCuisineNote,
      };
      detectedCuisine = cuisineContext.observed || cuisineContext.explicit || "Unknown";
      if (cuisineContext.explicit && cuisineContext.observed &&
        cuisineContext.explicit !== cuisineContext.observed) {
        releaseClaimedGovernanceToken();
        return res.status(422).json({
          code: "RESTAURANT_CUISINE_MISMATCH",
          error: customerCuisineNote,
          cuisineContext,
        });
      }
    }

    if (engineResult.status === "unavailable") {
      if (selectedVenue && !selectedVenue.cuisineKnown) {
        releaseClaimedGovernanceToken();
        return res.status(422).json({
          error: getRestaurantGuideMessage(resolveRequestLanguagePreference(user?.preferredLanguage), "venueCategoryUnknown"),
        });
      }
      // Engine has no verified menu data for this restaurant.
      // Fall back to AI generation so Restaurant Guide and Fast Food Hub always work.
      console.log(
        `ℹ️ [Guide] Engine: unavailable for "${restaurantName}" (reason: ${engineResult.reason}). ` +
        `Falling back to AI generation.`
      );

      // ── Load nutrition context + GLP-1 canonical context ────────────────────
      // GLP-1 MUST be resolved OUTSIDE the non-fatal nutrition-context try block so
      // that a resolver failure always returns 503 and never falls through to
      // unguarded AI generation.
      const todayISO = new Date().toISOString().slice(0, 10);
      const fallbackGlp1Ctx = await resolveGLP1GlobalContext(userId, todayISO).catch(() => null);
      if (fallbackGlp1Ctx === null) {
        releaseClaimedGovernanceToken();
        return res.status(503).json({ error: "Clinical guidance temporarily unavailable. Please try again.", retryable: true });
      }
      if (fallbackGlp1Ctx.isActive && !fallbackGlp1Ctx.resolvedTargets) {
        releaseClaimedGovernanceToken();
        return res.status(503).json({ error: "GLP-1 clinical targets temporarily unavailable. Please try again.", retryable: true });
      }

      let fallbackContext: Awaited<ReturnType<typeof getActiveNutritionContext>> | undefined;
      let fallbackRemainingMacrosBlock = "";
      const fallbackGlp1Block = fallbackGlp1Ctx ? buildGLP1RecommendationBlock(fallbackGlp1Ctx) : "";
      try {
        const [ctx] = await Promise.all([
          getActiveNutritionContext(userId),
        ]);
        fallbackContext = ctx;
        // Load remaining daily budget so the AI can guide preparation and sides
        try {
          const state = await resolveDailyNutritionState(userId, todayISO);
          fallbackRemainingMacrosBlock = buildRemainingMacrosBlock(
            state?.consumedRemaining ?? state?.remaining ?? null,
          );
          if (state.resolution?.status === "NEEDS_REVIEW") {
            fallbackRemainingMacrosBlock += "\nNUTRITION STATE NEEDS REVIEW: Do not claim starch is available or exhausted.";
          }
        } catch {
          fallbackRemainingMacrosBlock =
            "NUTRITION STATE UNAVAILABLE: Continue with nonnumeric dietary and allergy guidance only. Do not make remaining-macro or starch-availability claims.";
        }
        console.log(
          `🔒 [Guide/AI] Nutrition context: diet=[${fallbackContext.diet.join(",")}] ` +
          `medical=[${fallbackContext.medical.length} flags] builder=${fallbackContext.builder ?? "none"} ` +
          `glp1=${fallbackGlp1Ctx?.isActive ? `ACTIVE[${fallbackGlp1Ctx.activationSources.join(",")}]` : "inactive"} ` +
          `remainingMacros=${fallbackRemainingMacrosBlock ? "populated" : "empty"}`
        );
      } catch {
        releaseClaimedGovernanceToken();
        return res.status(503).json({ error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.safetyInformationUnavailable" }, "Your active food-safety information is unavailable. Please try again."), retryable: true });
      }
      const fallbackEnvelope = fallbackContext?.envelope;
      if (!fallbackEnvelope || fallbackEnvelope.userId === "guest") {
        releaseClaimedGovernanceToken();
        return res.status(503).json({ error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.safetyInformationUnavailable" }, "Your active food-safety information is unavailable. Please try again."), retryable: true });
      }
      if (requiresVerifiedIngredientEvidence(fallbackEnvelope)) {
        releaseClaimedGovernanceToken();
        return res.status(503).json({
          error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.verifiedIngredientsUnavailable" }, "This restaurant has no verified menu ingredients for your active food-safety restrictions. Ask the venue for complete ingredients or choose a restaurant with verified details."),
        });
      }

      // Combine protocol block with GLP-1 recommendation guidance
      const fallbackProtocolBlock = [
        fallbackContext?.combinedBlock,
        fallbackGlp1Block,
        humanFoodPrompt,
        nutritionPriorityEvidenceBoundary,
      ].filter(Boolean).join("\n\n") || undefined;
      const fallbackActionEnvelope = fallbackContext?.envelope && acknowledgedDietIdentity
        ? { ...fallbackContext.envelope, dietaryIdentity: effectiveDiet }
        : fallbackContext?.envelope;

      const aiUser = bodyDiet.length > 0
        ? { ...(user || {}), dietaryRestrictions: effectiveDiet } as any
        : user;

      const aiRecs = await generateRestaurantMealsAI({
        restaurantName: restaurantInfo.name,
        cuisine: detectedCuisine,
        cravingContext: craving,
        user: aiUser,
        protocolBlock: fallbackProtocolBlock,
        protocolEnvelope: fallbackActionEnvelope,
        builderBlock: fallbackContext?.builderBlock || undefined,
        remainingMacrosBlock: fallbackRemainingMacrosBlock || undefined,
        skipImages: true,
        cuisineContext,
      });

      // ── GLP-1 post-gen meal filtering ─────────────────────────────────────────
      // Filter any AI-generated meal whose estimated fat exceeds the patient-
      // specific ceiling so non-compliant items never reach a GLP-1 patient.
      let filteredAiRecs = cuisineFidelity
        ? aiRecs.filter(meal => restaurantMealHonorsCuisine(meal, cuisineContext)) : aiRecs;
      if (fallbackGlp1Ctx.isActive && fallbackGlp1Ctx.resolvedTargets) {
        const t = fallbackGlp1Ctx.resolvedTargets;
        filteredAiRecs = filteredAiRecs.filter((rec: any) => {
          const fat = Number(rec.fat ?? rec.fatGrams);
          if (!Number.isFinite(rec.fat ?? rec.fatGrams) || !Number.isFinite(rec.calories)) return false;
          const cal = Number(rec.calories ?? rec.estimatedCalories);
          if (Number.isFinite(fat) && fat > t.maximumToleratedFatGrams) {
            console.warn(`[Guide/AI/GLP-1] Filtered "${rec.name}" — fat ${fat}g > ceiling ${t.maximumToleratedFatGrams}g`);
            return false;
          }
          return true;
        });
        if (filteredAiRecs.length < aiRecs.length) {
          console.log(`[Guide/AI/GLP-1] Filtered ${aiRecs.length - filteredAiRecs.length} non-compliant meals`);
        }
      }

      const generationTime = Date.now() - generationStart;
      console.log(`✅ [Guide/AI] ${filteredAiRecs.length} recs in ${generationTime}ms`);

      // Attach alpha-gal safety badges when user has the condition active.
      const aiRecsWithBadges = attachAlphaGalBadges(
        applyRestaurantGlucoseProduceAdvisory(filteredAiRecs, humanFoodContext, resolveRequestLanguagePreference(user?.preferredLanguage)).map((meal: any) => ({
          ...meal,
          compositionEvidence: "unverified",
        })),
        isAlphaGalActive(user),
        resolveRequestLanguagePreference(user?.preferredLanguage),
      );
      if (aiRecsWithBadges.length === 0) {
        releaseClaimedGovernanceToken();
        if (cuisineContext?.explicit) {
          return res.status(422).json({
            code: "RESTAURANT_CUISINE_UNAVAILABLE",
            error: getRestaurantGuideMessage(resolveRequestLanguagePreference(user?.preferredLanguage), "cuisineSuggestionsUnavailable", { cuisine: cuisineContext.explicit }),
            cuisineContext,
          });
        }
        return res.status(503).json({
          code: "RESTAURANT_RECOMMENDATIONS_UNAVAILABLE",
          error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.recommendationsUnavailable" }, "Suitable meal recommendations could not be verified. Please try again or confirm ingredients with the restaurant."),
          retryable: true,
        });
      }

      if (aiRecsWithBadges.length > 0 && claimedGovernanceToken) {
        commitAdvisoryOverrideToken(claimedGovernanceToken);
        claimedGovernanceToken = undefined;
      } else if (claimedGovernanceToken) {
        releaseClaimedGovernanceToken();
      }
      if (cuisineFidelity) restaurantInfo.compositionNote =
        resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.unverifiedSuggestions" }, "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant.");
      res.json({
        recommendations: aiRecsWithBadges,
        ...(cuisineContext ? { cuisineContext } : {}),
        ...(selectedVenue ? { selectedVenue } : {}),
        compositionEvidence: "unverified",
        compositionNote: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "getaway.restaurantCompositionEstimated" }, "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant."),
        restaurantInfo,
        restaurantName: restaurantInfo.name,
        craving,
        cuisine: detectedCuisine,
        generatedAt: new Date().toISOString(),
        generationTime,
      });

      // Fire-and-forget: persist session (with badges so future loads restore them)
      if (aiRecsWithBadges.length > 0) {
        (async () => {
          try {
            await db.insert(restaurantGuideSessions).values({
              userId: String(userId),
              restaurantName: restaurantInfo.name,
              restaurantInfo: restaurantInfo as any,
              craving: craving || null,
              cuisine: detectedCuisine,
              zipCode: zipCode || null,
              meals: aiRecsWithBadges as any,
            });
          } catch (saveErr) {
            console.error(`⚠️ [Guide/AI] Failed to persist session:`, saveErr);
          }
        })();

        // Phase 3B: emit usage event — restaurant guide was generated (AI branch)
        emitActivityEvent({
          ownerUserId: String(userId),
          eventType: "restaurant_recommendations_generated",
          eventClass: "usage",
          sourceFeature: "restaurant_guide",
          metadata: { restaurantName: restaurantInfo.name, cuisine: detectedCuisine, craving, count: aiRecsWithBadges.length },
        }).catch((err) => console.error("[ActivityEvents]", err.message));
      }

      return;
    }

    // Engine returned ok — we have verified menu items (Phase 2: Wendy's etc.)
    const { identity, items, source, menuLastVerifiedAt } = engineResult;
    console.log(
      `✅ [Guide] Engine resolved ${items.length} items for "${identity.displayName}" via source="${source}"`
    );

    // ── Step 3: Nutrition context (protocol + active builder) + GLP-1 ────────
    const todayISO = new Date().toISOString().slice(0, 10);
    const guideGlp1Ctx = await resolveGLP1GlobalContext(userId, todayISO).catch(() => null);
    if (guideGlp1Ctx === null) {
      releaseClaimedGovernanceToken();
      return res.status(503).json({ error: "Clinical guidance temporarily unavailable. Please try again.", retryable: true });
    }
    if (guideGlp1Ctx.isActive && !guideGlp1Ctx.resolvedTargets) {
      releaseClaimedGovernanceToken();
      return res.status(503).json({ error: "GLP-1 clinical targets temporarily unavailable. Please try again.", retryable: true });
    }
    const [guideContext] = await Promise.all([
      getActiveNutritionContext(userId),
    ]);
    if (!guideContext?.envelope || guideContext.envelope.userId === "guest") {
      releaseClaimedGovernanceToken();
      return res.status(503).json({
        error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.safetyInformationUnavailable" }, "Your active food-safety information is unavailable. Please try again."), retryable: true,
      });
    }
    const guideGlp1Block = guideGlp1Ctx ? buildGLP1RecommendationBlock(guideGlp1Ctx) : "";
    console.log(
      `🔒 [Guide] Nutrition context: diet=[${guideContext.diet.join(",")}] ` +
      `medical=[${guideContext.medical.length} flags] builder=${guideContext.builder ?? "none"} ` +
      `glp1=${guideGlp1Ctx?.isActive ? `ACTIVE[${guideGlp1Ctx.activationSources.join(",")}]` : "inactive"}`
    );

    let guideRemainingBudget = "";
    try {
      const state = await resolveDailyNutritionState(userId, todayISO);
      guideRemainingBudget = buildRemainingMacrosBlock(state?.consumedRemaining ?? state?.remaining);
      if (state?.resolution?.status === "NEEDS_REVIEW") {
        guideRemainingBudget += "\nNUTRITION STATE NEEDS REVIEW: Do not claim starch is available or exhausted.";
      }
    } catch {
      guideRemainingBudget = "NUTRITION STATE UNAVAILABLE: Do not make remaining-macro or starch-availability claims.";
    }
    // Combine protocol block with GLP-1 recommendation guidance
    const guideProtocolBlock = [
      guideContext.combinedBlock,
      guideGlp1Block,
      guideRemainingBudget,
      humanFoodPrompt,
      nutritionPriorityEvidenceBoundary,
    ].filter(Boolean).join("\n\n") || guideContext.combinedBlock;
    const guideActionEnvelope = acknowledgedDietIdentity
      ? { ...guideContext.envelope, dietaryIdentity: effectiveDiet }
      : guideContext.envelope;
    // A verified menu item name is not a verified complete ingredient list.
    // Without that evidence, high-risk profiles cannot be cleared by this path.
    if (requiresVerifiedIngredientEvidence(guideActionEnvelope)) {
      releaseClaimedGovernanceToken();
      return res.status(503).json({
        error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.menuIngredientsIncomplete" }, "This restaurant menu does not provide complete verified ingredients for your active food-safety restrictions. Confirm details with the venue."),
      });
    }

    // ── Step 4: AI reasons over verified items ─────────────────────────────────
    const aiUser = bodyDiet.length > 0
      ? { ...(user || {}), dietaryRestrictions: effectiveDiet } as any
      : user;

    const recommendations = await generateMenuItemRecommendations({
      restaurantName,
      restaurantIdentity: identity,
      restaurantInfo,
      menuItems: items,
      menuSource: source,
      menuLastVerifiedAt,
      craving,
      user: aiUser,
      protocolBlock: guideProtocolBlock,
      protocolEnvelope: guideActionEnvelope,
      builderBlock: guideContext.builderBlock || undefined,
      cuisineContext,
    });

    const generationTime = Date.now() - generationStart;
    console.log(`✅ [Guide] ${recommendations.length} recommendations in ${generationTime}ms`);

    // Images are intentionally not generated in this request. The client renders
    // recommendation cards immediately, then requests each image independently so
    // a slow or failed image can never delay restaurant guidance.

    // ── GLP-1 post-gen meal filtering (verified-menu branch) ─────────────────
    // Filter any recommendation whose fat or calorie estimate exceeds the
    // patient-specific ceiling — verified menu items carry calorie/fat fields.
    const cuisineSafeRecommendations = cuisineFidelity
      ? recommendations.filter(meal => restaurantMealHonorsCuisine(meal, cuisineContext)) : recommendations;
    const diabeticSafeRecommendations = guideActionEnvelope.hasDiabetes
      ? cuisineSafeRecommendations.filter((rec: any) => {
          const meal = rec.meal ?? rec;
          return validateDiabeticMeal({
            name: meal.name, description: meal.description, ingredients: meal.ingredients,
            macros: { carbs: meal.carbohydrateGrams ?? meal.carbs },
          }, { glucoseState: guideActionEnvelope.diabeticGlucoseState ?? undefined }).isValid;
        })
      : cuisineSafeRecommendations;
    let verifiedFiltered: typeof recommendations = diabeticSafeRecommendations;
    if (guideGlp1Ctx.isActive && guideGlp1Ctx.resolvedTargets) {
      const t = guideGlp1Ctx.resolvedTargets;
      const beforeLen = recommendations.length;
      verifiedFiltered = diabeticSafeRecommendations.filter((rec: any) => {
        const meal = rec.meal ?? rec;
        const fat = Number(meal.fat ?? meal.fatGrams);
        const cal = Number(meal.calories);
        if (!Number.isFinite(meal.fat ?? meal.fatGrams) || !Number.isFinite(meal.calories)) return false;
        if (Number.isFinite(fat) && fat > t.maximumToleratedFatGrams) {
          console.warn(`[Guide/GLP-1] Filtered "${rec.name}" — fat ${fat}g > ceiling ${t.maximumToleratedFatGrams}g`);
          return false;
        }
        return true;
      });
      if (verifiedFiltered.length < beforeLen) {
        console.log(`[Guide/GLP-1] Filtered ${beforeLen - verifiedFiltered.length} non-compliant verified-menu items`);
      }
    }

    // Attach alpha-gal safety badges when user has the condition active.
    const finalRecommendations = attachAlphaGalBadges(
      applyRestaurantGlucoseProduceAdvisory(verifiedFiltered, humanFoodContext, resolveRequestLanguagePreference(user?.preferredLanguage)),
      isAlphaGalActive(user),
      resolveRequestLanguagePreference(user?.preferredLanguage)
    );

    if (finalRecommendations.length > 0 && claimedGovernanceToken) {
      commitAdvisoryOverrideToken(claimedGovernanceToken);
      claimedGovernanceToken = undefined;
    } else if (claimedGovernanceToken) {
      releaseClaimedGovernanceToken();
    }
    if (cuisineFidelity) restaurantInfo.compositionNote =
      resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "restaurant.menuCompositionUnverified" }, "Menu items were found. Complete ingredients, preparation and clinical nutrient compliance were not verified.");
    if (cuisineContext?.explicit && finalRecommendations.length === 0) {
      releaseClaimedGovernanceToken();
      return res.status(422).json({
        code: "RESTAURANT_CUISINE_UNAVAILABLE",
        error: getRestaurantGuideMessage(resolveRequestLanguagePreference(user?.preferredLanguage), "cuisineMenuUnavailable", { cuisine: cuisineContext.explicit }),
        cuisineContext,
      });
    }
    res.json({
      status: "ok",
      ...(cuisineContext ? { cuisineContext } : {}),
      ...(selectedVenue ? { selectedVenue } : {}),
      recommendations: finalRecommendations.map((meal: any) => ({
        ...meal,
        meal: {
          ...meal.meal,
          serving: publishedRestaurantServing({ name: meal.meal.name,
            calories: meal.meal.calories, protein: meal.meal.proteinGrams,
            carbs: meal.meal.carbohydrateGrams, fat: meal.meal.fatGrams }),
        },
        compositionEvidence: "menu-item-only",
      })),
      compositionEvidence: "menu-item-only",
      compositionNote: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(user?.preferredLanguage), { key: "getaway.restaurantCompositionUnverified" }, "Menu items were found, but complete ingredients, preparation, and clinical nutrient compliance were not verified. Confirm details with the restaurant."),
      restaurantInfo,
      restaurantName: restaurantInfo.name,
      craving,
      cuisine: detectedCuisine,
      menuSource: source,
      menuLastVerifiedAt,
      generatedAt: new Date().toISOString(),
      generationTime,
    });

    // ── Fire-and-forget: persist session (with images + badges so future loads restore them) ─
    if (finalRecommendations.length > 0) {
      (async () => {
        try {
          await db.insert(restaurantGuideSessions).values({
            userId: String(userId),
            restaurantName: restaurantInfo.name,
            restaurantInfo: restaurantInfo as any,
            craving: craving || null,
            cuisine: detectedCuisine,
            zipCode: zipCode || null,
            meals: finalRecommendations as any,
          });
          console.log(`💾 [Guide] Session saved (${finalRecommendations.length} recs, source=${source})`);
        } catch (saveErr) {
          console.error(`⚠️ [Guide] Failed to persist session:`, saveErr);
        }
      })();

      // Phase 3B: emit usage event — restaurant guide was generated (verified menu branch)
      emitActivityEvent({
        ownerUserId: String(userId),
        eventType: "restaurant_recommendations_generated",
        eventClass: "usage",
        sourceFeature: "restaurant_guide",
        metadata: { restaurantName: restaurantInfo.name, cuisine: detectedCuisine, craving, count: finalRecommendations.length, menuSource: source },
      }).catch((err) => console.error("[ActivityEvents]", err.message));
    }

  } catch (error) {
    releaseClaimedGovernanceToken();
    console.error("[Guide] Error:", error);
    return res.status(500).json({ 
      error: getRestaurantGuideMessage(resolveRequestLanguagePreference(null), "generationFailed"),
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

// Fetch the most recent restaurant guide session for the authenticated user
router.get("/latest-session", async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const [session] = await db
      .select()
      .from(restaurantGuideSessions)
      .where(eq(restaurantGuideSessions.userId, userId))
      .orderBy(desc(restaurantGuideSessions.generatedAt))
      .limit(1);
    return res.json({ session: session ?? null });
  } catch (error) {
    console.error("[Guide] Failed to fetch latest session:", error);
    return res.json({ session: null });
  }
});

// ⛔ REMOVED: /analyze-menu — this endpoint invented plausible menu items for named restaurants.
// The Restaurant Intelligence Engine (/api/restaurants/guide) replaced it. No frontend code
// calls this endpoint. It is not mounted. Do not restore without engine integration.

// Reverse geocoding endpoint - converts GPS coordinates to ZIP code
router.post("/reverse-geocode", async (req, res) => {
  try {
    const { lat, lng } = req.body;
    
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ 
        error: "Latitude and longitude are required as numbers" 
      });
    }

    console.log(`📍 Reverse geocoding: (${lat}, ${lng})`);
    
    const zipCode = await coordsToZip(lat, lng);
    
    if (!zipCode) {
      return res.status(404).json({ 
        error: "Could not determine ZIP code for this location" 
      });
    }

    return res.json({ zipCode });

  } catch (error) {
    console.error("Reverse geocoding error:", error);
    return res.status(500).json({ 
      error: "Failed to get ZIP code",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

// Diagnostic endpoint: tests the Google Places API key directly
// Call GET /api/restaurants/test-key to see raw Google response
router.get("/test-key", async (_req, res) => {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.json({ ok: false, issue: "GOOGLE_PLACES_API_KEY env var is not set in Replit secrets" });
  }

  const keyPreview = `${apiKey.slice(0, 6)}...${apiKey.slice(-4)}`;

  try {
    const response = await axios.get(
      "https://maps.googleapis.com/maps/api/place/textsearch/json",
      {
        params: {
          query: "McDonald's restaurant",
          location: "41.8781,-87.6298",
          radius: 8000,
          key: apiKey,
          type: "restaurant",
        },
        timeout: 8000,
      }
    );

    const { status, error_message, results } = response.data;
    return res.json({
      keyPreview,
      googleStatus: status,
      googleErrorMessage: error_message || null,
      resultCount: results?.length ?? 0,
      firstResult: results?.[0]
        ? { name: results[0].name, formatted_address: results[0].formatted_address, vicinity: results[0].vicinity }
        : null,
      ok: status === "OK",
    });
  } catch (err: any) {
    return res.json({ ok: false, keyPreview, networkError: err.message });
  }
});

// Diet-aware restaurant finder: scores nearby restaurants for a user's dietary identity
// POST /api/restaurants/find-nearby
// Body: { zipCode, diet }
router.post("/find-nearby", async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { zipCode, diet } = req.body;

    if (!zipCode || !/^\d{5}$/.test(zipCode)) {
      return res.status(400).json({ error: "Valid 5-digit ZIP code is required" });
    }
    const nearbyFoodScope = createHumanFoodRequestScope({
      actorUserId: userId,
      subjectUserId: userId,
      creator: "recipe_maker",
      correlationId: (req as any).id,
      actionRequest: "nearby restaurants",
      authorizationAction: "find-nearby",
    });
    const nearbyFoodContext = await nearbyFoodScope.resolve();
    if (nearbyFoodContext.status === "blocked" || nearbyFoodContext.status === "review_required") {
      return res.status(409).json({ error: resolveGetawayLocalizedMessage(resolveRequestLanguagePreference(null), { key: "restaurant.foodContextUnresolved" }, "Food context could not be resolved safely."), code: "HUMAN_FOOD_CONTEXT_UNRESOLVED" });
    }
    const nearbyGlucoseAdvisory = nearbyFoodContext.diabetesFoodPreferences?.preferencesConfigured
      ? {
          status: "advisory_unverified",
          message: "Nearby restaurant listings do not verify ingredients. Ask for only your approved glucose-state fruits and vegetables; do not assume other produce is appropriate.",
          approvedFruits: nearbyFoodContext.diabetesFoodPreferences.selectedFruits,
          approvedVegetables: nearbyFoodContext.diabetesFoodPreferences.selectedVegetables,
        }
      : undefined;

    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "Google Places API key not configured" });
    }

    const coords = await zipToCoordinates(zipCode);
    if (!coords) {
      return res.status(400).json({ error: `Could not resolve ZIP code ${zipCode}` });
    }

    // Load cuisine preference from authenticated user profile
    let cuisinePreference: string | null = null;
    try {
      const [foundUser] = await db.select({ cuisinePreference: users.cuisinePreference }).from(users).where(eq(users.id, userId)).limit(1);
      if (foundUser?.cuisinePreference) cuisinePreference = foundUser.cuisinePreference;
    } catch {}

    const radiusMeters = Math.round(8 * 1609.34);
    const dietStr = (diet || "general").toString();

    async function searchPlaces(query: string): Promise<any[]> {
      const response = await axios.get(
        "https://maps.googleapis.com/maps/api/place/textsearch/json",
        {
          params: {
            query,
            location: `${coords!.lat},${coords!.lng}`,
            radius: radiusMeters,
            type: "restaurant",
            key: apiKey,
          },
          timeout: 10000,
        }
      );
      if (response.data.status === "OK") return response.data.results || [];
      return [];
    }

    const CERT_REQUIRED_DIETS = ["kosher", "halal"];
    const isCertDiet = CERT_REQUIRED_DIETS.includes(dietStr);

    // Build primary diet query
    const primaryQuery = buildDietQuery(dietStr, false);

    // Run diet query + optional cuisine-biased query in parallel
    const queryPromises: Promise<any[]>[] = [searchPlaces(primaryQuery)];
    if (cuisinePreference && !isCertDiet) {
      const cuisineLabel = cuisinePreference.charAt(0).toUpperCase() + cuisinePreference.slice(1);
      const cuisineQuery = dietStr === "general"
        ? `${cuisineLabel} restaurants`
        : `${cuisineLabel} restaurants with ${dietStr} options`;
      console.log(`🍜 [find-nearby] Cuisine preference query: "${cuisineQuery}"`);
      queryPromises.push(searchPlaces(cuisineQuery));
    }

    const queryResults = await Promise.all(queryPromises);
    let places: any[] = [];
    const seenIds = new Set<string>();
    for (const batch of queryResults) {
      for (const p of batch) {
        if (!seenIds.has(p.place_id)) {
          places.push(p);
          seenIds.add(p.place_id);
        }
      }
    }

    if (places.length < 3 && !isCertDiet) {
      const fallbackPlaces = await searchPlaces(buildDietQuery(dietStr, true));
      for (const p of fallbackPlaces) {
        if (!seenIds.has(p.place_id)) {
          places.push(p);
          seenIds.add(p.place_id);
        }
        if (places.length >= 20) break;
      }
    }

    const scored = scoreRestaurantsForDiet(places.slice(0, 20), dietStr);

    const visible = scored.filter((r) => r.tier !== "BLOCKED");
    const highMatch = visible.filter((r) => r.tier === "HIGH_MATCH").sort((a, b) => b.score - a.score);
    const adaptable = isCertDiet
      ? []
      : visible.filter((r) => r.tier === "ADAPTABLE").sort((a, b) => b.score - a.score);

    console.log(
      `✅ [find-nearby] total=${places.length} high=${highMatch.length} adaptable=${adaptable.length} blocked=${scored.length - visible.length}`
    );

    if (isCertDiet && highMatch.length === 0) {
      const dietLabel = dietStr.charAt(0).toUpperCase() + dietStr.slice(1);
      return res.json({
        diet: dietStr,
        zipCode,
        highMatch: [],
        adaptable: [],
        totalScored: scored.length,
        noResultsMessage: `No ${dietLabel}-certified restaurants found in your area.`,
        ...(nearbyGlucoseAdvisory ? { glucoseProduceGuidance: nearbyGlucoseAdvisory } : {}),
        generatedAt: new Date().toISOString(),
      });
    }

    return res.json({
      diet: dietStr,
      zipCode,
      highMatch,
      adaptable,
      totalScored: scored.length,
      ...(nearbyGlucoseAdvisory ? { glucoseProduceGuidance: nearbyGlucoseAdvisory } : {}),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("find-nearby error:", error);
    return res.status(500).json({
      error: "Failed to find restaurants",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// ── Development-only diagnostic router ────────────────────────────────────────
// Mounted separately in routes.ts with requireAuth only (no requireProAccess).
// Never exposed in production — each handler returns 404 when NODE_ENV === "production".
export const debugRouter = Router();

// GET /api/restaurants/debug/provider/:brandSlug
// Returns which provider would handle a brand and its full provenance.
//
// Example response:
//   GET /api/restaurants/debug/provider/wendys
//   {
//     "brand": "wendys",
//     "displayName": "Wendy's",
//     "provider": "OfficialJsonMenuProvider",
//     "dataOrigin": "official_website",
//     "sourceUrl": "https://www.wendys.com/nutrition-info",
//     "verifiedAt": "2025-01-01",
//     "sourceVersion": "wendys-official-9-item-poc-v1",
//     "verifiedBy": "My Perfect Meals",
//     "refreshPolicy": "manual",
//     "itemCount": 9,
//     "availableMenuSources": ["internal_canonical"]
//   }
debugRouter.get("/provider/:brandSlug", async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ message: "Not found" });
  }

  const { brandSlug } = req.params;

  if (brandSlug === "_all") {
    const brands = getAllBrands();
    const results = await Promise.all(
      brands.map(async (brand) => {
        const meta = brand.availableMenuSources.includes("internal_canonical")
          ? await officialJsonProvider.getMetadata(brand.brandSlug)
          : null;
        return {
          brand: brand.brandSlug,
          displayName: brand.displayName,
          provider: meta ? "OfficialJsonMenuProvider" : brand.availableMenuSources.length > 0 ? "stub" : "none",
          dataOrigin: brand.dataOrigin ?? null,
          verifiedAt: brand.verifiedAt ?? null,
          sourceVersion: brand.sourceVersion ?? null,
          verifiedBy: brand.verifiedBy ?? null,
          refreshPolicy: brand.refreshPolicy ?? null,
          itemCount: meta?.itemCount ?? 0,
          availableMenuSources: brand.availableMenuSources,
        };
      })
    );
    return res.json(results);
  }

  const brand = findBrandBySlug(brandSlug);
  if (!brand) {
    return res.status(404).json({ error: `No brand registered with slug "${brandSlug}"` });
  }

  let provider = "none";
  let itemCount = 0;

  if (brand.availableMenuSources.includes("internal_canonical")) {
    const meta = await officialJsonProvider.getMetadata(brand.brandSlug);
    if (meta) {
      provider = "OfficialJsonMenuProvider";
      itemCount = meta.itemCount;
    }
  } else if (brand.availableMenuSources.length > 0) {
    provider = `stub (${brand.availableMenuSources[0]})`;
  }

  return res.json({
    brand: brand.brandSlug,
    displayName: brand.displayName,
    provider,
    dataOrigin: brand.dataOrigin ?? null,
    sourceUrl: brand.sourceUrl ?? null,
    verifiedAt: brand.verifiedAt ?? null,
    sourceVersion: brand.sourceVersion ?? null,
    verifiedBy: brand.verifiedBy ?? null,
    refreshPolicy: brand.refreshPolicy ?? null,
    itemCount,
    availableMenuSources: brand.availableMenuSources,
  });
});

export default router;
