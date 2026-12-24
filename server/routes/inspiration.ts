import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { requireActiveAccess } from "../middleware/requireActiveAccess";
import { db } from "../db";
import { savedMeals as savedMealsTable } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import crypto from "crypto";
import OpenAI from "openai";
import { loadUserProtocolEnvelope } from "../services/protocolEnvelope";
import { computeNdeSummary } from "./inspiration-nde-helper";
import { computeAlphaGalBadge } from "../services/medicalBadges";
import { processMealImageForSave } from "../services/imageLifecycle";
import { generateMealImageUnified } from "../services/mealImageGenerator";
import { resolveRecipeMakerIntent, recipeMakerFailure, RecipeMakerIntentError } from "../services/recipeMakerIntent";
import { stableShoppingJson } from "../../shared/mealShoppingSelection";

const router = Router();

const INTERNAL_API_BASE =
  process.env.INTERNAL_API_BASE || "http://127.0.0.1:5000";

function mealSignature(
  title: string,
  sourceType: string,
  macros?: { calories?: number; protein?: number; carbs?: number; fat?: number },
  recipe?: any,
): string {
  const raw = `${title.trim().toLowerCase()}|${sourceType}|${macros?.calories ?? 0}|${macros?.protein ?? 0}|${macros?.carbs ?? 0}|${macros?.fat ?? 0}`;
  // A previous Favorite with the same name/macros may have different ingredients
  // or missing yield. Never return it in place of this complete recipe snapshot.
  const snapshot = stableShoppingJson({
    ingredients: recipe?.ingredients, instructions: recipe?.instructions,
    servings: recipe?.servings, recipeYield: recipe?.recipeYield,
    shoppingRecipeYield: recipe?.shoppingRecipeYield, nutritionBasis: recipe?.nutritionBasis,
  });
  return crypto.createHash("sha256").update(`${raw}|${snapshot}`).digest("hex").slice(0, 64);
}

function buildEnrichedCravingInput(
  baseDescription: string,
  opts: {
    healthMode: string;
    proteinPriority: string;
    prepStyle: string;
  }
): string {
  let input = baseDescription;

  if (opts.healthMode === "healthier") {
    input = `Healthier version of: ${input}`;
  } else if (opts.healthMode === "authentic") {
    input = `${input} [Keep this authentic — preserve traditional ingredients and preparation style, do not over-healthify]`;
  }

  if (opts.proteinPriority === "high") {
    input += " [Boost protein significantly — aim for high-protein ingredient choices]";
  } else if (opts.proteinPriority === "athlete") {
    input += " [Athlete performance optimized — maximize protein, support recovery and energy]";
  }

  if (opts.prepStyle === "easy") {
    input += " [Simplify ingredients and prep — use commonly available items, minimize active cooking time]";
  }

  return input;
}

// ── POST /api/inspiration/capture ────────────────────────────────────────────
// Extracts a meal idea from any input (image, voice, text), enriches it with
// the user's chosen options, then generates via the unified craving-creator
// pipeline. Does NOT auto-save — returns meal data for preview workspace.
router.post(
  "/inspiration/capture",
  requireAuth,
  requireActiveAccess,
  async (req: any, res) => {
    try {
      const userId = req.authUser?.id || req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const {
        inputType,
        content,
        imageBase64,
        servings = 2,
        cuisineOverride,
        healthMode = "balanced",
        proteinPriority = "standard",
        prepStyle = "any",
        excludedOptionNames,
        governanceDecision,
        governanceOverrideToken,
        advisoryInput,
        resolvedTargetMealType,
        resolvedGenerationMode,
      } = req.body;

      const normalizedGovernanceDecision =
        governanceDecision === "accept_alternative" ? "accept_alternative" : undefined;
      const normalizedGovernanceOverrideToken =
        typeof governanceOverrideToken === "string" && governanceOverrideToken.trim()
          ? governanceOverrideToken.trim()
          : undefined;
      const validResolvedTargetMealType =
        typeof resolvedTargetMealType === "string" &&
        ["breakfast", "lunch", "dinner", "snack"].includes(resolvedTargetMealType)
          ? resolvedTargetMealType
          : undefined;
      const validResolvedGenerationMode =
        resolvedGenerationMode === "meal" || resolvedGenerationMode === "recipe"
          ? resolvedGenerationMode
          : undefined;
      const isGovernanceRetry =
        Boolean(normalizedGovernanceDecision || normalizedGovernanceOverrideToken) &&
        typeof advisoryInput === "string" &&
        advisoryInput.trim().length > 0 &&
        Boolean(validResolvedTargetMealType) &&
        Boolean(validResolvedGenerationMode);

      if (!isGovernanceRetry && (!inputType || (!content && !imageBase64))) {
        return res
          .status(400)
          .json({ error: "inputType and content or imageBase64 required" });
      }

      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({ error: "AI service not configured" });
      }

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // Step 1 — Extract meal description from input (or reuse the exact canonical
      // advisory input on a single-recipe governance decision retry so Photo,
      // Camera, and From Scratch all match the server-issued override token).
      let mealDescription = "";
      let categorizedInput = "";
      let targetMealType = validResolvedTargetMealType || "dinner";
      let generationMode: "meal" | "recipe" = validResolvedGenerationMode || "meal";
      let foodCategory: "breakfast" | "lunch" | "dinner" | "snack" | "dessert" | "unknown" =
        generationMode === "recipe"
          ? "dessert"
          : (targetMealType as "breakfast" | "lunch" | "dinner" | "snack");

      const validatedServings = Math.max(
        1,
        Math.min(10, parseInt(String(servings)) || 2)
      );
      const recipeCustomization = {
        servings: validatedServings, healthMode, proteinPriority, prepStyle,
        cuisineOverride: typeof cuisineOverride === "string" ? cuisineOverride.trim() : "",
      };

      if (isGovernanceRetry) {
        categorizedInput = advisoryInput.trim();
        mealDescription = (typeof content === "string" && content.trim())
          ? content.trim()
          : categorizedInput;
      } else {
        if ((inputType === "camera" || inputType === "upload") && imageBase64) {
          const visionResponse = await openai.chat.completions.create({
            model: "gpt-4o",
            messages: [
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: "Extract the meal idea from this image. Identify the dish name, visible ingredients, cooking style, cuisine, and any sauces or sides. Return a plain-text description of the meal as a meal idea — not a formal recipe. Do not include specific nutritional numbers.",
                  },
                  {
                    type: "image_url",
                    image_url: { url: imageBase64, detail: "low" },
                  },
                ],
              },
            ],
            max_tokens: 400,
          });
          mealDescription =
            visionResponse.choices[0]?.message?.content?.trim() ||
            content ||
            "";
        } else {
          mealDescription = (content || "").trim();
        }

        if (!mealDescription) {
          return res.status(400).json({
            error:
              "Could not extract a meal idea from your input. Please try again.",
          });
        }

        // Step 2 — Enrich the description with the user's chosen options
        const enrichedInput = buildEnrichedCravingInput(mealDescription, {
          healthMode: String(healthMode),
          proteinPriority: String(proteinPriority),
          prepStyle: String(prepStyle),
        });
        const recipeIntent = await resolveRecipeMakerIntent(openai, mealDescription);
        categorizedInput = `${recipeIntent.dishName}\n${enrichedInput}\n[Recipe Maker culinary occasion: ${recipeIntent.foodCategory}. Preserve this dish and format; adapt ingredients and portions only within all active food protections. Respect explicitly requested preparation methods. When homemade components are requested, include their individual ingredients, measurements, and complete preparation steps; do not silently replace them with purchased components. Respect shortcuts when the customer explicitly requests them. When culinary fusion is explicitly requested, combine the requested culinary traditions coherently while retaining the recognizable identity of the dish. When adapting a supplied recipe, retain its characteristic ingredients and cooking techniques where compatible with all applicable food protections. Do not present inferred recipe details as facts from the original source. Explain meaningful substitutions required by applicable food protections in the recipe description.]`;
        targetMealType = recipeIntent.targetMealType;
        generationMode = recipeIntent.generationMode;
        foodCategory = recipeIntent.foodCategory;
      }

      // Step 3 — Generate via the unified craving-creator pipeline
      // No logic duplication: we call the same endpoint that powers the full app.
      const authHeaders: Record<string, string> = {};
      const authToken = req.headers["x-auth-token"];
      if (authToken) authHeaders["x-auth-token"] = String(authToken);
      if (req.headers.cookie)
        authHeaders["cookie"] = req.headers.cookie as string;
      // The outer request already passed the shared CSRF middleware. Its
      // authenticated loopback must pass the same origin and session-token
      // checks instead of relying on the forwarded cookie alone.
      const origin = req.get("origin");
      if (origin) {
        authHeaders["origin"] = origin;
      } else {
        // Native/API clients can arrive without an Origin; the outer request
        // was accepted with its API marker (or an explicit bearer credential).
        authHeaders["x-requested-with"] = "XMLHttpRequest";
      }
      if (req.session?.csrfToken) {
        authHeaders["x-csrf-token"] = req.session.csrfToken;
      }

      const cravingRes = await fetch(
        `${INTERNAL_API_BASE}/api/meals/craving-creator`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({
            cravingInput: categorizedInput,
            targetMealType,
            servings: validatedServings,
            strictMode: healthMode === "healthier",
            generationMode,
            acceptsRecipePreview: req.body?.acceptsRecipePreview === true,
            ...(normalizedGovernanceDecision
              ? { governanceDecision: normalizedGovernanceDecision }
              : {}),
            ...(normalizedGovernanceOverrideToken
              ? { governanceOverrideToken: normalizedGovernanceOverrideToken }
              : {}),
            ...(cuisineOverride && typeof cuisineOverride === "string" && cuisineOverride.trim()
              ? { cultureOverride: cuisineOverride.trim() }
              : {}),
            ...(Array.isArray(excludedOptionNames) && excludedOptionNames.length > 0
              ? {
                  excludeMeals: excludedOptionNames
                    .filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)
                    .slice(0, 9),  // up to 3 rounds × 3 cards
                }
              : {}),
          }),
        }
      );

      if (!cravingRes.ok) {
        const errData = await cravingRes.json().catch(() => ({}));
        // Forward Food Governance advisory decisions (one-action choice) intact
        // so Recipe Maker can show the shared two-choice prompt across Photo,
        // Camera, and From Scratch instead of collapsing into a hard rejection.
        if (
          cravingRes.status === 409 &&
          errData?.code === "FOOD_GOVERNANCE_DECISION_REQUIRED"
        ) {
          return res.status(409).json({
            ...errData,
            advisoryAction: "craving_creator",
            advisoryInput: categorizedInput,
            resolvedTargetMealType: targetMealType,
            resolvedGenerationMode: generationMode,
            extractedDescription: mealDescription,
          });
        }
        const failure = recipeMakerFailure(errData, cravingRes.status);
        console.error("[inspiration] generation rejected:", {
          status: cravingRes.status,
          reasonCode: failure.reasonCode,
          reasonCodes: failure.reasonCodes,
        });
        return res.status(cravingRes.status).json(failure);
      }

      const cravingData: any = await cravingRes.json();
      const rawMeals: any[] = cravingData.meals ||
        (cravingData.meal ? [cravingData.meal] : cravingData.options || []);
      const allMeals = rawMeals.slice(0, 3);

      if (allMeals.length === 0) {
        // craving-creator returned 200 with no meals — this happens when the
        // BGL/protocol gate correctly eliminated every generated option.  It is
        // not a crash.  Surface it as a typed constraint_conflict so the client
        // can show a "no compliant options" message and leave existing cards intact.
        return res.status(422).json({
          error: "We created additional versions of this recipe, but none met today's nutrition requirements.",
          reasonCode: "constraint_conflict",
          suggestedActions: [],
        });
      }

      // Step 4 — Generate meal images server-side in parallel for every option,
      // including rerolls, so every returned card has the same media contract.
      const imageResults = await Promise.allSettled(
        allMeals.map(async (meal: any) => {
          const mealTitle = (meal.name || "My Personalized Meal").trim();
          const ingredientNames: string[] = ((meal.ingredients ?? []) as any[])
            .map((i: any) => i.name || i.item || "")
            .filter(Boolean);
          try {
            return await generateMealImageUnified(mealTitle, ingredientNames, "meal");
          } catch {
            return null;
          }
        })
      );

      // Build options array — each option gets its imageUrl and inspiration metadata
      const mealOptions: any[] = allMeals.map((meal: any, i: number) => {
        const mealTitle = (meal.name || "My Personalized Meal").trim();
        const imageUrl =
          imageResults[i]?.status === "fulfilled"
            ? (imageResults[i] as PromiseFulfilledResult<string | null>).value
            : null;
        return {
          ...meal,
          title: mealTitle,
          // Preserve the yield actually submitted to generation, even when the
          // generated response omits its optional servings field.
          servings: validatedServings,
          recipeYield: validatedServings,
          shoppingRecipeYield: validatedServings,
          nutritionBasis: "recipe-total",
          shoppingQuantityBasis: "recipe_total",
          imageUrl,
          _inspiration: {
            inputType,
            originalDescription: mealDescription,
            capturedAt: new Date().toISOString(),
            customization: recipeCustomization,
          },
        };
      });

      // First option is the primary mealData (backward compat for clients that read result.mealData)
      const mealData = mealOptions[0];
      const title = mealData.title;

      // ── Nutrition Decision Engine (NDE) summary ──────────────────────────
      // Surface which constraints *actually governed* this generation so the
      // client can show an honest "Adapted for today" banner.
      //
      // wasAdapted is true only when a clinical or dietary constraint was
      // actively injected into the generation prompt AND — for starch-only
      // flags — the generated meals' actual carb values confirm restriction.
      // It is never based solely on profile state flags.
      let ndeSummary: import("./inspiration-nde-helper").NdeSummary | null = null;

      try {
        const envelope = await loadUserProtocolEnvelope(String(userId));
        if (!envelope) throw new Error("envelope unavailable");

        ndeSummary = computeNdeSummary(envelope, allMeals);

        // Alpha-gal badge — server-evaluated per option so the client never
        // independently decides what is or isn't safe for this condition.
        const agCtx = (envelope as any).alphaGalContext;
        if (agCtx?.active) {
          for (const option of mealOptions) {
            const ingText = ((option.ingredients ?? []) as any[])
              .map((i: any) => (i.name || i.item || "").toLowerCase())
              .join(" ");
            const fullText = `${option.name || option.title || ""} ${option.description || ""} ${ingText}`;
            option.alphaGalBadge = computeAlphaGalBadge(fullText, ingText.split(/\s+/), true);
          }
        }
      } catch {
        // Non-blocking — ndeSummary stays null
      }

      return res.json({
        success: true,
        title,
        mealData,            // first option — backward compat for clients reading result.mealData
        options: mealOptions, // all personalized options for the 3-card selector
        extractedDescription: mealDescription,
        foodCategory,
        recipeCustomization,
        ...(ndeSummary && { ndeSummary }),
      });
    } catch (error: any) {
      if (error instanceof RecipeMakerIntentError) {
        return res.status(error.status).json({ error: error.message, reasonCode: error.code });
      }
      console.error("[inspiration] capture error:", error);
      res.status(500).json({
        error: "Failed to create your personalized meal. Please try again.",
      });
    }
  }
);

// ── POST /api/inspiration/save ────────────────────────────────────────────────
// Saves a confirmed meal to Favorites under "My Inspirations".
// Called only after the user reviews and approves in the preview workspace.
router.post(
  "/inspiration/save",
  requireAuth,
  requireActiveAccess,
  async (req: any, res) => {
    try {
      const userId = req.authUser?.id || req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { mealData } = req.body;
      if (!mealData)
        return res.status(400).json({ error: "mealData required" });
      if (mealData.recipePreview)
        return res.status(422).json({ error: "A recipe preview without verified nutrition can't be saved." });

      const title = (
        mealData.title ||
        mealData.name ||
        "My Personalized Meal"
      ).trim();
      const macros = mealData.nutrition || {};
      const hash = mealSignature(title, "my-inspiration", macros, mealData);

      const existing = await db
        .select()
        .from(savedMealsTable)
        .where(
          and(
            eq(savedMealsTable.userId, String(userId)),
            eq(savedMealsTable.signatureHash, hash)
          )
        )
        .limit(1);

      // Enforce the permanent-image rule: never persist an ephemeral OpenAI URL.
      // processMealImageForSave uploads to Object Storage and returns a /public-objects/
      // URL, or null if upload fails. Either way, a temporary CDN URL is never stored.
      //
      // Guard: strip base64 data URIs before the lifecycle gate — client-side
      // localStorage may cache meals with raw base64 before the permanent URL is
      // available.  Passing base64 to processMealImageForSave triggers a
      // lifecycle_violation ERROR log.  Null it out here so the meal saves with
      // no image rather than producing a false-alarm error.
      const rawImageUrl: string | null = mealData?.imageUrl ?? null;
      const sanitisedImageUrl: string | null =
        rawImageUrl?.startsWith("data:") ? null : rawImageUrl;
      if (rawImageUrl && !sanitisedImageUrl) {
        console.warn(
          `[inspiration/save] Stripped base64 imageUrl from client payload for "${title}" — client sent stale localStorage data`,
        );
      }
      let permanentImageUrl: string | null = sanitisedImageUrl;
      if (sanitisedImageUrl) {
        const { imageUrl: processed } = await processMealImageForSave(sanitisedImageUrl, title);
        permanentImageUrl = processed;
      }
      const safeMealData =
        permanentImageUrl !== rawImageUrl
          ? { ...mealData, imageUrl: permanentImageUrl }
          : mealData;

      let savedId: string;
      if (existing.length > 0) {
        savedId = existing[0].id;
      } else {
        const [row] = await db
          .insert(savedMealsTable)
          .values({
            userId: String(userId),
            title,
            sourceType: "my-inspiration",
            signatureHash: hash,
            mealData: safeMealData,
          })
          .returning();
        savedId = row.id;
      }

      return res.json({ success: true, id: savedId, title });
    } catch (error: any) {
      console.error("[inspiration] save error:", error);
      res
        .status(500)
        .json({ error: "Failed to save meal. Please try again." });
    }
  }
);

export default router;
