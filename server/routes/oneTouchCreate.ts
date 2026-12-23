import { Router } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { requireAuth } from "../middleware/requireAuth";
import { oneTouchRequestSchema, type OneTouchRequest, type OneTouchConcept } from "@shared/oneTouch";
import { generateOneTouchDirections, validateDishConcept, validateOneTouchDirectionSafety } from "../services/oneTouch/directions";
import { resolveMultiHubCoupling } from "../services/hubCoupling";
import { appendOneTouchHistory, readOneTouchHistory, saveOneTouchConceptSet, refreshOneTouchConceptAuthority } from "../services/oneTouch/history";
import type { MenuRecipeCard } from "../services/oneTouch/menuRecipeCompletion";
import { completeSelectedConcept, type SelectedConceptResult } from "../services/oneTouch/selectedConceptHandoff";
import { createHumanFoodRequestScope } from "../services/humanFoodContext/requestScope";
import { buildCreatorHumanFoodPrompt } from "../services/humanFoodContext/adapters";
import { enforceBeforeGenerate, loadUserProtocolEnvelope } from "../services/protocolEnvelope";
import { withOneTouchDiet } from "../services/oneTouch/dietAuthority";
import { mutableProfileStyles } from "../services/oneTouch/dietAuthority";
import { buildDietPromptBlock } from "../services/allergyGuardrails";
import { buildGLP1RecommendationBlock, resolveGLP1GlobalContext } from "../services/glp1/resolveGLP1GlobalContext";
import { oneTouchContextFingerprint, oneTouchChangedAuthorityBranches } from "../services/oneTouch/contextFingerprint";
import { directionToFingerprint } from "@shared/oneTouch";

// Server authority for both experimental Creator Menus. Production stays off
// unless explicitly enabled; a client build flag alone cannot open this route.
export function isCreatorMenuEnabled(
  environment: { NODE_ENV?: string; CREATOR_MENU_ENABLED?: string } = {
    NODE_ENV: process.env.NODE_ENV,
    CREATOR_MENU_ENABLED: process.env.CREATOR_MENU_ENABLED,
  },
): boolean {
  return environment.NODE_ENV === "development" ||
    (environment.NODE_ENV === "production" && environment.CREATOR_MENU_ENABLED === "true");
}

export const ONE_TOUCH_CREATE_ENABLED = isCreatorMenuEnabled();

const allowedDiets = new Set(["vegan", "vegetarian", "pescatarian", "keto", "paleo", "gluten-free", "kosher", "halal", "carnivore"]);
const allowedCuisines = new Set(["american", "soul food", "mexican", "italian", "indian", "chinese", "japanese", "mediterranean", "thai", "korean", "middle eastern", "greek", "french", "caribbean", "vietnamese", "ethiopian"]);

function explicitValue(value: { mode: string; value?: string }): string | undefined {
  return value.mode === "explicit" ? value.value : undefined;
}

function safeCompletionReason(code: Extract<SelectedConceptResult, { ok: false }>["code"]): string {
  switch (code) {
    case "concept_rejected":
    case "generation_failed":
    case "identity_mismatch":
    case "final_validation_rejected":
      return code;
    default:
      // Never reveal a person's diet, allergy, diabetes, GLP-1, or clinical
      // status through an operational log, even when the failure code names it.
      return "protected_food_or_authority_rejected";
  }
}

function toCreatorCard(card: MenuRecipeCard) {
  return {
    ...card,
    id: `menu-${randomUUID()}`,
    calories: card.nutrition.calories,
    protein: card.nutrition.protein,
    carbs: card.nutrition.carbs,
    fat: card.nutrition.fat,
    starchyCarbs: card.nutrition.starchyCarbs,
    reasoning: "",
    medicalBadges: [],
  };
}

function stop(status: number, code: string, error: string): never {
  throw Object.assign(new Error(error), { oneTouchStop: true, status, code });
}

function requestOverrides(request: OneTouchRequest) {
  const cuisineOverride = explicitValue({ ...request.cuisine, mode: request.cuisine.mode })?.trim().toLowerCase();
  const dietOverride = explicitValue({ ...request.eatingStyle, mode: request.eatingStyle.mode })?.trim().toLowerCase();
  if ((cuisineOverride && !allowedCuisines.has(cuisineOverride)) ||
      (dietOverride && !allowedDiets.has(dietOverride))) return null;
  return { cuisineOverride, dietOverride };
}

async function resolveOneTouchAuthority(userId: string, request: OneTouchRequest, correlationId?: string) {
  const overrides = requestOverrides(request);
  if (!overrides) stop(400, "ONE_TOUCH_INVALID_REQUEST", "Choose a listed cuisine and dietary preference.");
  const scope = createHumanFoodRequestScope({
    actorUserId: userId,
    subjectUserId: userId,
    creator: request.creator,
    correlationId,
    dietOverride: overrides.dietOverride ?? null,
    cuisine: overrides.cuisineOverride ?? null,
  });
  const context = await scope.resolve();
  if (context.status === "review_required" || context.status === "blocked") {
    stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", context.notices[0] || "Your food context needs review.");
  }
  let profileEnvelope = await loadUserProtocolEnvelope(userId, undefined, {
    includeDailyNutritionState: false,
    skipDiabetesGlucose: true,
  });
  if (!profileEnvelope) stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your food protections could not be resolved.");
  let diabetesAttempt: import("../services/diabetesGenerationSnapshot").DiabetesGenerationAttempt | undefined;
  if (profileEnvelope.hasDiabetes) {
    try {
      const { resolveDiabetesGenerationAttempt } = await import("../services/diabetesGenerationSnapshot");
      diabetesAttempt = await resolveDiabetesGenerationAttempt(userId);
      const frozenProfileEnvelope = await loadUserProtocolEnvelope(userId, undefined, { diabetesAttempt });
      if (!frozenProfileEnvelope?.hasDiabetes) {
        stop(503, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your diabetic meal context could not be resolved.");
      }
      profileEnvelope = frozenProfileEnvelope;
    } catch (error) {
      if ((error as any)?.oneTouchStop) throw error;
      stop(503, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your diabetic meal context could not be resolved.");
    }
  }
  const envelope = withOneTouchDiet(profileEnvelope, overrides.dietOverride);
  const glp1 = await resolveGLP1GlobalContext(
    userId, new Date().toISOString().slice(0, 10),
    request.creator === "craving_creator" ? "snack" : "lunch",
  );
  if (glp1.isActive && !glp1.resolvedTargets) stop(503, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your current GLP-1 targets could not be verified.");
  if (profileEnvelope.glp1DailyTolerance?.shouldEscalate) stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your current GLP-1 symptoms need a safety check-in first.");
  const contextFingerprint = oneTouchContextFingerprint(request, context, envelope, glp1);
  return { scope, context, envelope, profileEnvelope, diabetesAttempt, glp1, contextFingerprint, ...overrides };
}

export default function createOneTouchRouter() {
  const router = Router();
  router.post("/context-fingerprint", requireAuth, async (req, res) => {
    if (!ONE_TOUCH_CREATE_ENABLED) return res.status(503).json({ code: "ONE_TOUCH_NOT_AVAILABLE" });
    const parsed = oneTouchRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST" });
    try {
      const authority = await resolveOneTouchAuthority(String((req as any).authUser.id), parsed.data, (req as any).id);
      return res.json({ contextFingerprint: authority.contextFingerprint });
    } catch (error: any) {
      return res.status(error?.oneTouchStop ? error.status : 503).json({
        code: error?.oneTouchStop ? error.code : "ONE_TOUCH_CONTEXT_UNRESOLVED",
        error: error?.oneTouchStop ? error.message : "Your current food protections could not be verified.",
      });
    }
  });
  router.post("/restore", requireAuth, async (req, res) => {
    if (!ONE_TOUCH_CREATE_ENABLED) return res.status(503).json({ code: "ONE_TOUCH_NOT_AVAILABLE" });
    const parsed = oneTouchRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST" });
    res.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
    try {
      const userId = String((req as any).authUser.id);
      const authority = await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
      const stored = (await readOneTouchHistory(userId)).workingSets?.[parsed.data.creator];
      // Preserve the existing Craving Creator restoration contract unchanged.
      if (parsed.data.creator === "craving_creator") {
        const valid = stored?.contextFingerprint === authority.contextFingerprint &&
          JSON.stringify(stored.request) === JSON.stringify(parsed.data);
        return res.json({ concepts: valid ? stored.concepts : [], contextFingerprint: authority.contextFingerprint });
      }
      if (!stored || !isDeepStrictEqual(stored.request, parsed.data)) {
        return res.json({
          concepts: [], code: stored ? "ONE_TOUCH_REQUEST_CHANGED" : "ONE_TOUCH_SET_UNAVAILABLE",
          error: stored
            ? "The saved Menu settings do not match this request. Your saved ideas have not been cleared."
            : "Your saved Menu could not be found. Retrying will not create replacement ideas.",
        });
      }
      if (stored.contextFingerprint !== authority.contextFingerprint) {
        // A changed marker invalidates the old authorization, not the ideas.
        // Re-authorize the exact server-owned DISH concepts using the same
        // concept-stage checks as generation. Final recipes still undergo the
        // full current-context completion checks in /choose.
        const requiredCuisine = parsed.data.cuisine.mode === "surprise" ? null :
          authority.context.flavor.cuisine.available ? authority.context.flavor.cuisine.value : null;
        const safe = parsed.data.creator === "create_a_dish" && stored.concepts.every(concept => {
          const conceptForSafety = concept.validationDescription
            ? { ...concept, description: concept.validationDescription }
            : concept;
          return validateDishConcept(concept).length === 0 &&
            validateOneTouchDirectionSafety(conceptForSafety, authority.context, authority.envelope, requiredCuisine).length === 0;
        });
        if (!safe) {
          return res.json({
            concepts: [], code: "ONE_TOUCH_REVALIDATION_REQUIRED",
            error: "These saved ideas could not pass your current food checks. They have not been removed or replaced.",
          });
        }
        const current = await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
        if (current.contextFingerprint !== authority.contextFingerprint) {
          stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your food context changed during the saved-idea check. Your ideas are still saved; retry to check again.");
        }
        const refreshed = await refreshOneTouchConceptAuthority(
          userId, parsed.data.creator, stored, current.contextFingerprint,
        );
        if (!refreshed) {
          stop(409, "ONE_TOUCH_SET_CHANGED", "Your saved Menu changed during restoration. Retry to load the current choices.");
        }
        console.info("[CreatorMenu] restored revalidated ideas", { creator: parsed.data.creator, count: stored.concepts.length });
      }
      return res.json({ concepts: stored.concepts, contextFingerprint: authority.contextFingerprint });
    } catch (error: any) {
      return res.status(error?.oneTouchStop ? error.status : 503).json({
        code: error?.oneTouchStop ? error.code : "ONE_TOUCH_CONTEXT_UNRESOLVED",
        error: error?.oneTouchStop ? error.message : "Your food protections could not be verified.",
      });
    }
  });
  router.post("/choose", requireAuth, async (req, res) => {
    if (!ONE_TOUCH_CREATE_ENABLED) return res.status(503).json({ code: "ONE_TOUCH_NOT_AVAILABLE" });
    const parsed = z.object({
      request: oneTouchRequestSchema,
      conceptId: z.string().uuid(),
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST", error: "Choose a valid Menu idea." });
    const { conceptId, request } = parsed.data;
    const userId = String((req as any).authUser.id);
    try {
      const authority = await resolveOneTouchAuthority(userId, request, (req as any).id);
      const stored = (await readOneTouchHistory(userId)).workingSets?.[request.creator];
      if (!stored || stored.contextFingerprint !== authority.contextFingerprint ||
          !isDeepStrictEqual(stored.request, request)) {
        stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", request.creator === "create_a_dish"
          ? "Your Menu ideas need another check. Retry your saved choices before choosing again."
          : "Your Menu ideas are no longer current. Please generate new ideas.");
      }
      const selected = stored.concepts.find((concept) => concept.id === conceptId);
      if (!selected) stop(404, "ONE_TOUCH_INVALID_SELECTION", "That Menu idea is not in your current choices.");
      const overrides = requestOverrides(request)!;
      const { id: _conceptId, ...approvedConcept } = selected;
      const result = await completeSelectedConcept({
        actorUserId: userId,
        creator: request.creator,
        concept: approvedConcept,
        servings: request.servings,
        cuisine: overrides.cuisineOverride ?? (request.cuisine.mode === "surprise" ? selected.cuisine : null),
        context: authority.context,
        envelope: authority.envelope,
        diabetesAttempt: authority.diabetesAttempt,
        glp1: authority.glp1,
        overriddenDietaryIdentities: overrides.dietOverride
          ? mutableProfileStyles(authority.profileEnvelope)
          : [],
      });
      if (result.ok === false) {
        const status = result.retryable ? 502 : 422;
        // Log only a privacy-safe category and status. The client still gets
        // the same general message, never private authority or food details.
        console.warn("[CreatorMenu] Choose completion rejected", {
          creator: request.creator, reason: safeCompletionReason(result.code), retryable: result.retryable, status,
        });
        stop(status, "ONE_TOUCH_RECIPE_REJECTED",
          result.reasonCode === "abstract_primary_ingredient"
            ? "This Menu idea's ingredients can no longer be verified. Please generate new ideas."
            : "We couldn't safely complete this selected idea. Please choose another or try again.");
      }
      // A concurrent Try 3 More or preference change cannot authorize an old choice.
      const latest = await resolveOneTouchAuthority(userId, request, (req as any).id);
      const currentSet = (await readOneTouchHistory(userId)).workingSets?.[request.creator];
      if (latest.contextFingerprint !== authority.contextFingerprint ||
          currentSet?.contextFingerprint !== authority.contextFingerprint ||
          !currentSet.concepts.some((concept) => concept.id === conceptId)) {
        stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your Menu choices changed while the recipe was being made.");
      }
      await appendOneTouchHistory(userId, request.creator, [{ ...directionToFingerprint(selected), creator: request.creator }]);
      return res.json({ meal: result.meal });
    } catch (error: any) {
      console.error("[OneTouch] Selection could not complete:", error?.code ?? error?.message);
      return res.status(error?.oneTouchStop ? error.status : 503).json({
        code: error?.oneTouchStop ? error.code : "ONE_TOUCH_CONTEXT_UNRESOLVED",
        error: error?.oneTouchStop ? error.message : "Your current food protections could not be verified.",
      });
    }
  });
  router.post("/", requireAuth, async (req, res) => {
    if (!ONE_TOUCH_CREATE_ENABLED) {
      return res.status(503).json({
        code: "ONE_TOUCH_NOT_AVAILABLE",
        error: "Creator Menus are not available right now.",
        retryable: true,
      });
    }
    const parsed = oneTouchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST", error: "Invalid Creator Menu request." });
    }
    const { creator, cuisine } = parsed.data;
    const overrides = requestOverrides(parsed.data);
    if (!overrides) {
      return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST", error: "Choose a listed cuisine and dietary preference." });
    }
    const userId = String((req as any).authUser.id);
    try {
      const { scope, context, envelope, glp1, contextFingerprint } =
        await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
      const requiredCuisine = cuisine.mode === "surprise"
        ? null
        : context.flavor.cuisine.available ? context.flavor.cuisine.value : null;
      const priorHistory = await readOneTouchHistory(userId);
      const generatedFingerprints = [
        ...priorHistory[creator],
        ...(priorHistory.ideaHistory?.[creator] ?? []),
        ...(priorHistory.workingSets?.[creator]?.concepts ?? []).map(directionToFingerprint),
      ];
      const userContext = [
        buildCreatorHumanFoodPrompt(creator, context, scope.executionState),
        buildDietPromptBlock(context.diet.effective),
        enforceBeforeGenerate(envelope, { generatorName: "one-touch-directions" }).combined,
        buildGLP1RecommendationBlock(glp1),
      ];
      const conceptMultiHub = await resolveMultiHubCoupling({
        userId,
        mealType: creator === "craving_creator" ? "snack" : "lunch",
        envelope,
      });
      const result = await generateOneTouchDirections({
          // Snack is a broad culinary occasion; clinical GLP-1 authority still
          // uses the existing lunch slot, explicitly supplied at completion.
          occasion: creator === "craving_creator" ? "snack" : "lunch",
          menuShape: creator === "craving_creator" ? "craving" : "dish",
          cravingType: parsed.data.cravingType ?? "surprise",
          cravingFeel: parsed.data.cravingFeel ?? "surprise",
          targetCount: 3,
          history: generatedFingerprints,
          humanFoodContext: context,
          userProtocolEnvelope: envelope,
          multiHubCouplings: conceptMultiHub.couplings,
          multiHubPromptFragment: conceptMultiHub.combinedPromptFragment,
          requiredCuisine,
          validate: () => [],
          userContext,
        });
      const currentAuthority = await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
      if (currentAuthority.contextFingerprint !== contextFingerprint) {
        if (process.env.NODE_ENV === "development") {
          console.warn("[CreatorMenu] Authority changed during completion (field names only):",
            oneTouchChangedAuthorityBranches(
              { request: parsed.data, context, envelope, glp1 },
              { request: parsed.data, context: currentAuthority.context, envelope: currentAuthority.envelope, glp1: currentAuthority.glp1 },
            ));
        }
        stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your food protections changed while these ideas were being created. Please try again.");
      }
      const concepts: OneTouchConcept[] = result.directions.map((direction) => ({ ...direction, id: randomUUID() }));
      await saveOneTouchConceptSet(userId, creator, {
        request: parsed.data, contextFingerprint, concepts,
      });
      await scope.completeAuthorization();
      console.info("[CreatorMenu] concepts", {
        shape: creator === "craving_creator" ? "craving" : "dish",
        count: concepts.length,
        attempts: result.attemptsCompleted,
      });
      return res.json({
        intentType: "one_touch_delegated",
        concepts,
        contextFingerprint,
      });
    } catch (error: any) {
      console.error("[OneTouch] Request could not complete:", error);
      const technicalFailure = ["CONCEPT_TECHNICAL_COMPLETION_FAILED", "CONCEPT_PROVIDER_INCOMPLETE"].includes(error?.code);
      return res.status(error?.oneTouchStop ? error.status : technicalFailure || error?.status === 502 ? 502 : 422).json({
        code: error?.oneTouchStop ? error.code
          : error?.code === "ONE_TOUCH_AUTHORITY_COMPLETION_FAILED" ? "ONE_TOUCH_DIRECTION_COMPLETION_FAILED"
          : technicalFailure ? "ONE_TOUCH_PROVIDER_INCOMPLETE"
          : error?.code === "ONE_TOUCH_PROVIDER_INCOMPLETE" ? error.code
          : "ONE_TOUCH_DIRECTION_COMPLETION_FAILED",
        error: error?.oneTouchStop ? error.message
          : technicalFailure ? "We couldn't finish creating three ideas this time. Please try again."
          : "We couldn't safely create three ideas. Please try again.",
      });
    }
  });
  router.post("/craving-meals", requireAuth, async (req, res) => {
    if (!ONE_TOUCH_CREATE_ENABLED) {
      return res.status(503).json({
        code: "ONE_TOUCH_NOT_AVAILABLE",
        error: "Creator Menus are not available right now.",
        retryable: true,
      });
    }
    const parsed = oneTouchRequestSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.creator !== "craving_creator") {
      return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST", error: "Invalid Craving Menu request." });
    }
    const { cuisine } = parsed.data;
    const overrides = requestOverrides(parsed.data);
    if (!overrides) {
      return res.status(400).json({ code: "ONE_TOUCH_INVALID_REQUEST", error: "Choose a listed cuisine and dietary preference." });
    }
    const userId = String((req as any).authUser.id);
    try {
      const authority = await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
      const { scope, context, envelope, profileEnvelope, diabetesAttempt, glp1, contextFingerprint } = authority;
      const requiredCuisine = cuisine.mode === "surprise"
        ? null
        : context.flavor.cuisine.available ? context.flavor.cuisine.value : null;
      const priorHistory = await readOneTouchHistory(userId);
      const generatedFingerprints = [
        ...priorHistory.craving_creator,
        ...(priorHistory.ideaHistory?.craving_creator ?? []),
        ...(priorHistory.workingSets?.craving_creator?.concepts ?? []).map(directionToFingerprint),
      ];
      const userContext = [
        buildCreatorHumanFoodPrompt("craving_creator", context, scope.executionState),
        buildDietPromptBlock(context.diet.effective),
        enforceBeforeGenerate(envelope, { generatorName: "one-touch-directions" }).combined,
        buildGLP1RecommendationBlock(glp1),
      ];
      const cravingConceptMultiHub = await resolveMultiHubCoupling({
        userId,
        mealType: "snack",
        envelope,
      });
      const directionsResult = await generateOneTouchDirections({
        occasion: "snack",
        menuShape: "craving",
        cravingType: parsed.data.cravingType ?? "surprise",
        cravingFeel: parsed.data.cravingFeel ?? "surprise",
        targetCount: 3,
        history: generatedFingerprints,
        humanFoodContext: context,
        userProtocolEnvelope: envelope,
        multiHubCouplings: cravingConceptMultiHub.couplings,
        multiHubPromptFragment: cravingConceptMultiHub.combinedPromptFragment,
        requiredCuisine,
        validate: () => [],
        userContext,
      });
      const concepts: OneTouchConcept[] = directionsResult.directions.map((direction) => ({ ...direction, id: randomUUID() }));
      const overriddenDietaryIdentities = overrides.dietOverride
        ? mutableProfileStyles(profileEnvelope)
        : [];
      const completionResults = await Promise.all(
        concepts.map(async (concept) => {
          const { id: _conceptId, ...approvedConcept } = concept;
          const result = await completeSelectedConcept({
            actorUserId: userId,
            creator: "craving_creator",
            concept: approvedConcept,
            servings: parsed.data.servings,
            cuisine: overrides.cuisineOverride ?? (cuisine.mode === "surprise" ? concept.cuisine : null),
            context,
            envelope,
            diabetesAttempt,
            glp1,
            overriddenDietaryIdentities,
          });
          if (result.ok === false) {
            console.warn("[CreatorMenu] Craving batch concept rejected", {
              reason: safeCompletionReason(result.code),
              retryable: result.retryable,
            });
            return null;
          }
          const completedMeal = result.meal as Record<string, any>;
          return {
            concept,
            meal: {
              ...completedMeal,
              id: typeof completedMeal.id === "string" && completedMeal.id ? completedMeal.id : `menu-${randomUUID()}`,
              servings: parsed.data.servings,
            } as Record<string, any>,
          };
        }),
      );
      const completedPairs = completionResults.filter(
        (pair): pair is NonNullable<typeof pair> => pair !== null,
      );
      if (completedPairs.length === 0) {
        stop(422, "ONE_TOUCH_RECIPE_REJECTED", "We couldn't safely create recipes for these craving ideas. Please try again.");
      }
      // Pre-generate images concurrently for all verified meals so picking any
      // choice displays both the recipe and its image immediately.
      const imagedMeals = await (async () => {
        try {
          const { generateMealImageUnified } = await import("../services/mealImageGenerator");
          return await Promise.all(
            completedPairs.map(async ({ meal }) => {
              if (meal.imageUrl) return meal;
              const ingNames = (Array.isArray(meal.ingredients) ? meal.ingredients : [])
                .map((i: any) => (typeof i === "string" ? i : i?.name || i?.item || ""))
                .filter(Boolean);
              try {
                const imageUrl = await generateMealImageUnified(String(meal.name || ""), ingNames, "meal");
                return imageUrl ? { ...meal, imageUrl } : meal;
              } catch {
                return meal;
              }
            }),
          );
        } catch {
          return completedPairs.map(({ meal }) => meal);
        }
      })();
      const currentAuthority = await resolveOneTouchAuthority(userId, parsed.data, (req as any).id);
      if (currentAuthority.contextFingerprint !== contextFingerprint) {
        if (process.env.NODE_ENV === "development") {
          console.warn("[CreatorMenu] Authority changed during craving batch completion (field names only):",
            oneTouchChangedAuthorityBranches(
              { request: parsed.data, context, envelope, glp1 },
              { request: parsed.data, context: currentAuthority.context, envelope: currentAuthority.envelope, glp1: currentAuthority.glp1 },
            ));
        }
        stop(409, "ONE_TOUCH_CONTEXT_UNRESOLVED", "Your food protections changed while these meals were being created. Please try again.");
      }
      await appendOneTouchHistory(
        userId,
        "craving_creator",
        completedPairs.map(({ concept }) => ({ ...directionToFingerprint(concept), creator: "craving_creator" })),
      );
      await scope.completeAuthorization();
      console.info("[CreatorMenu] craving batch meals", {
        count: imagedMeals.length,
        attempts: directionsResult.attemptsCompleted,
      });
      return res.json({
        intentType: "one_touch_delegated",
        meals: imagedMeals,
        contextFingerprint,
      });
    } catch (error: any) {
      console.error("[OneTouch] Craving batch could not complete:", error?.code ?? error?.message);
      const technicalFailure = ["CONCEPT_TECHNICAL_COMPLETION_FAILED", "CONCEPT_PROVIDER_INCOMPLETE"].includes(error?.code);
      return res.status(error?.oneTouchStop ? error.status : technicalFailure || error?.status === 502 ? 502 : 422).json({
        code: error?.oneTouchStop ? error.code
          : error?.code === "ONE_TOUCH_AUTHORITY_COMPLETION_FAILED" ? "ONE_TOUCH_DIRECTION_COMPLETION_FAILED"
          : technicalFailure ? "ONE_TOUCH_PROVIDER_INCOMPLETE"
          : error?.code === "ONE_TOUCH_PROVIDER_INCOMPLETE" ? error.code
          : "ONE_TOUCH_DIRECTION_COMPLETION_FAILED",
        error: error?.oneTouchStop ? error.message
          : technicalFailure ? "We couldn't finish creating three craving meals this time. Please try again."
          : "We couldn't safely create craving meals right now. Please try again.",
      });
    }
  });
  return router;
}