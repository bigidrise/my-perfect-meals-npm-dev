import { requireClinicalAccess } from "../middleware/requireClinicalAccess";
import { checkPersonalAffiliateCommercialEligibility } from "../services/personalAffiliateEligibility";
import { getChefStudioCapacity } from "@shared/chefStudioCapacity";
import { createHash as chefRecipeHash } from "node:crypto";
import { chefSignatureItems } from "@shared/schema";
import {
  buildChefRecipeSource,
  buildChefAuthoredRecipeSource,
} from "@shared/chefRecipeSource";
import {
  chefAuthoredRecipeSchema,
  chefRecipeExtractionInputSchema,
  chefCatalogRecipeInputSchema,
} from "@shared/chefAuthoredRecipe";
import { extractChefRecipe } from "../services/chefRecipeExtraction";
import OpenAI from "openai";
import { buildChefAuthoredMealWithEvidence } from "../services/chefAuthoredRecipe";
import { generateMealImageUnified } from "../services/mealImageGenerator";
import { processMealImageForSave } from "../services/imageLifecycle";
import { requireEssentialAccess } from "../middleware/requireEssentialAccess";
import { or } from "drizzle-orm";
import { chefLaunchAudienceSchema } from "@shared/chefLaunchEligibility";
import { creatorOnboardingSubmissions } from "../db/schema/creatorOnboardingSubmissions";
// server/routes/creator.ts
// Self-serve creator onboarding + studio endpoints
//
// POST /api/creator/onboard  — intake form → creator row + config → activate
// GET  /api/creator/me       — returns current user's creator profile

import type { Express } from "express";
import { db } from "../db";
import { users, creators, creatorSystemConfigs, creatorMeals } from "@shared/schema";
import { eq, desc, and, sql } from "drizzle-orm";
import { savedMeals } from "../db/schema/savedMeals";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { mapQuestionnaireToSystemConfig, type OnboardingAnswers } from "../services/creatorSystems/mapQuestionnaireToSystemConfig";
import { z } from "zod";

const onboardSchema = z.object({
  requestedProgram: z.enum(["launch", "custom-build"]).default("custom-build"),
  launchAudience: chefLaunchAudienceSchema.optional(),
  name: z.string().min(2).max(80),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9_-]+$/, "Slug must be lowercase letters, numbers, hyphens, or underscores"),
  type: z.enum(["chef", "baker", "nutrition_coach", "performance_coach", "physician"]),
  supports: z.array(z.enum(["Meals", "Desserts", "Beverages"])).min(1),
  techniques: z.array(z.string()),
  flavors: z.array(z.string()),
  ingredients: z.array(z.string()),
  namingPattern: z.enum(["technique-first", "flavor-first"]),
  includeSauce: z.boolean(),
  highHeat: z.boolean(),
  sauceBuild: z.boolean(),
  layering: z.boolean(),
  tone: z.enum(["chef", "coaching", "clinical"]),
  forbiddenWords: z.array(z.string()).optional(),
});

export function registerCreatorRoutes(app: Express) {

  // POST /api/creator/onboard
  // Takes intake form answers → creates creator + config → activates them
  app.post("/api/creator/onboard", requireAuth, async (req: any, res) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.authUser.id;

    try {
      const parsed = onboardSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid intake form", details: parsed.error.flatten() });
      }
      if (parsed.data.requestedProgram === "launch" &&
          !parsed.data.launchAudience) {
        return res.status(400).json({
          error: "Launch applicants must provide qualifying audience information.",
          code: "CHEF_LAUNCH_AUDIENCE_REQUIRED",
        });
      }

      const answers = parsed.data as OnboardingAnswers;

      // Check if user already has a creator record
      const [existing] = await db
        .select({ id: creators.id, status: creators.status })
        .from(creators)
        .where(eq(creators.userId, userId))
        .limit(1);

      if (existing) {
        return res.status(409).json({ error: "Creator account already exists", creatorId: existing.id });
      }

      // Check slug uniqueness
      const [slugConflict] = await db
        .select({ id: creators.id })
        .from(creators)
        .where(eq(creators.slug, answers.slug))
        .limit(1);

      if (slugConflict) {
        return res.status(409).json({ error: "That studio name is already taken. Please choose a different one." });
      }

      // Build config from answers (deterministic — no AI)
      const config = mapQuestionnaireToSystemConfig(answers);


      // Record the application atomically. Founder approval remains mandatory.
      const creator = await db.transaction(async (tx) => {
        const [created] = await tx.insert(creators).values({
          userId,
          slug: answers.slug,
          displayName: answers.name,
          type: answers.type,
          creatorCategory:
            answers.type === "chef" || answers.type === "baker"
              ? "chef_kitchen"
              : "standard_creator",
          status: "intake_submitted",
          tier: "self_serve",
          isActive: false,
        }).returning();

        await tx.insert(creatorSystemConfigs).values({
          creatorId: created.id,
          configJson: config as any,
          version: 1,
        });

        await tx.insert(creatorOnboardingSubmissions).values({
          creatorId: created.id,
          answersJson: parsed.data,
          source: "in_app",
        });

        return created;
      });

      console.log(`[Creator] New application received: "${answers.name}" (slug: ${answers.slug}) for userId: ${userId}`);

      return res.status(201).json({
        success: true,
        creatorId: creator.id,
        slug: creator.slug,
        displayName: creator.displayName,
        message: "Your application has been received. We'll be in touch within 2–3 business days.",
      });

    } catch (err: any) {
      console.error("[Creator] Onboard error:", err);
      return res.status(500).json({ error: "Failed to create studio" });
    }
  });


  // Resolve Dashboard access using existing server-side account associations.
  app.get("/api/creator/studio-access", requireAuth, async (req: any, res) => {
    const userId = (req as AuthenticatedRequest).authUser.id;

    try {
      const [account] = await db
        .select({ activeSystem: users.activeSystem })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      const [own] = await db.select()
        .from(creators)
        .where(eq(creators.userId, userId))
        .limit(1);

      const culinary = (c: {
        type: string;
        creatorCategory: string;
      }) =>
        c.creatorCategory === "chef_kitchen" ||
        c.type === "chef" ||
        c.type === "baker";

      const owner = own?.isActive && culinary(own)
        ? { slug: own.slug, name: own.displayName }
        : null;

      let kitchen: { slug: string; name: string } | null = null;

      if (account?.activeSystem && account.activeSystem !== "default") {
        const [linked] = await db
          .select()
          .from(creators)
          .where(and(
            eq(creators.slug, account.activeSystem),
            eq(creators.isActive, true),
            eq(creators.isVisible, true)
          ))
          .limit(1);

        if (linked && culinary(linked)) {
          kitchen = { slug: linked.slug, name: linked.displayName };
        }
      }

      if (!kitchen && own?.isActive && own.isVisible && culinary(own)) {
        kitchen = { slug: own.slug, name: own.displayName };
      }

      return res.json({ owner, kitchen });
    } catch (err) {
      console.error("[Creator] Studio access error:", err);
      return res.status(500).json({ error: "Unable to check studio access" });
    }
  });


  // Public marketing identity for an approved, visible culinary studio.
  // Never return owner account information or private catalog content.
  app.get("/api/creator/kitchen-invite/:slug", async (req, res) => {
    const slug = z.string().min(2).max(80)
      .regex(/^[a-z0-9_-]+$/).safeParse(req.params.slug);

    if (!slug.success) {
      return res.status(404).json({ error: "Kitchen not found" });
    }

    try {
      const [kitchen] = await db
        .select({
          slug: creators.slug,
          displayName: creators.displayName,
          bio: creators.bio,
        })
        .from(creators)
        .innerJoin(
          creatorSystemConfigs,
          eq(creatorSystemConfigs.creatorId, creators.id)
        )
        .where(and(
          eq(creators.slug, slug.data),
          eq(creators.isActive, true),
          eq(creators.isVisible, true),
          or(
            eq(creators.creatorCategory, "chef_kitchen"),
            eq(creators.type, "chef"),
            eq(creators.type, "baker")
          )
        ))
        .limit(1);

      if (!kitchen) {
        return res.status(404).json({ error: "Kitchen not found" });
      }

      res.set("Cache-Control", "no-store");
      return res.json({ kitchen });
    } catch (error) {
      console.error("[ChefInvite] Preview failed", error);
      return res.status(500).json({ error: "Unable to load kitchen" });
    }
  });

  // Explicitly join an approved kitchen using the existing account association.
  app.post(
    "/api/creator/kitchen-invite/:slug/join",
    requireAuth,
    requireClinicalAccess,
    async (req: any, res) => {
      const userId = (req as AuthenticatedRequest).authUser.id;

      const slug = z.string().min(2).max(80)
        .regex(/^[a-z0-9_-]+$/).safeParse(req.params.slug);

      const body = z.object({
        confirm: z.literal(true),
      }).strict().safeParse(req.body);

      if (!slug.success || !body.success) {
        return res.status(400).json({
          error: "Invalid kitchen confirmation"
        });
      }

      try {
        const result = await db.transaction(async tx => {
          const [kitchen] = await tx
            .select({
              id: creators.id,
              slug: creators.slug,
              displayName: creators.displayName,
            })
            .from(creators)
            .where(and(
              eq(creators.slug, slug.data),
              eq(creators.isActive, true),
              eq(creators.isVisible, true),
              or(
                eq(creators.creatorCategory, "chef_kitchen"),
                eq(creators.type, "chef"),
                eq(creators.type, "baker")
              )
            ))
            .limit(1)
            .for("update");

          if (!kitchen) {
            return { status: 404, code: "KITCHEN_UNAVAILABLE" };
          }

          const [config] = await tx
            .select({
              creatorId: creatorSystemConfigs.creatorId,
            })
            .from(creatorSystemConfigs)
            .where(eq(
              creatorSystemConfigs.creatorId,
              kitchen.id
            ))
            .limit(1);

          if (!config) {
            return { status: 404, code: "KITCHEN_UNAVAILABLE" };
          }

          const [account] = await tx
            .select({
              activeSystem: users.activeSystem,
              onboardingCompletedAt: users.onboardingCompletedAt,
            })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
            .for("update");

          if (!account) {
            return { status: 404, code: "ACCOUNT_NOT_FOUND" };
          }

          if (!account.onboardingCompletedAt) {
            return {
              status: 409,
              code: "NUTRITION_ONBOARDING_REQUIRED"
            };
          }

          if (account.activeSystem &&
              account.activeSystem !== "default" &&
              account.activeSystem !== kitchen.slug) {
            return {
              status: 409,
              code: "EXISTING_SYSTEM_ASSOCIATION"
            };
          }

          if (account.activeSystem !== kitchen.slug) {
            await tx.update(users)
              .set({ activeSystem: kitchen.slug })
              .where(eq(users.id, userId));
          }

          return {
            status: 200,
            kitchen: {
              slug: kitchen.slug,
              displayName: kitchen.displayName,
            }
          };
        });

        return res.status(result.status).json(result);
      } catch (error) {
        console.error("[ChefInvite] Join failed", error);
        return res.status(500).json({
          code: "KITCHEN_JOIN_FAILED"
        });
      }
    }
  );


  // Read-only Chef Studio commercial setup status.
  // This is not affiliate activation authorization.
  // No Stripe or Rewardful requests occur here.

  app.get(
    "/api/creator/rewardful/status",
    requireAuth,
    async (req: any, res) => {
      const userId =
        (req as AuthenticatedRequest).authUser.id;

      try {
        const [chef] = await db
          .select()
          .from(creators)
          .where(eq(creators.userId, userId))
          .limit(1);

        if (!chef?.isActive || !(
          chef.creatorCategory === "chef_kitchen" ||
          chef.type === "chef" ||
          chef.type === "baker"
        )) {
          return res.status(403).json({
            status: "approvalRequired"
          });
        }

        const eligibility =
          await checkPersonalAffiliateCommercialEligibility(
            userId,
            {
              includeAcademy: false,
              verifyLiveStripe: false
            }
          );

        const subscription = eligibility.subscription;

        if (
          !subscription.eligible ||
          subscription.tier !== "clinical"
        ) {
          return res.json({
            status: "membershipRequired"
          });
        }

        const campaign =
          process.env.REWARDFUL_CHEF_CAMPAIGN_ID?.trim();

        const standardCampaign =
          process.env.REWARDFUL_CAMPAIGN_ID?.trim();

        if (
          !campaign ||
          campaign === standardCampaign
        ) {
          return res.json({
            status: "campaignPending"
          });
        }

        return res.json({
          status: "verificationPending"
        });

      } catch (error) {
        console.error(
          "[ChefRewardful] Setup status unavailable"
        );

        return res.status(500).json({
          status: "unavailable"
        });
      }
    }
  );

  // GET /api/creator/me
  // Returns the current user's creator profile + catalog summary
  app.get("/api/creator/me", requireAuth, async (req: any, res) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.authUser.id;

    try {
      const [creator] = await db
        .select()
        .from(creators)
        .where(eq(creators.userId, userId))
        .limit(1);

      if (!creator) {
        return res.status(404).json({ error: "No creator profile found" });
      }

      const meals = await db
        .select({
          id: creatorMeals.id,
          title: creatorMeals.title,
          description: creatorMeals.description,
          isPublished: creatorMeals.isPublished,
          createdAt: creatorMeals.createdAt,
        })
        .from(creatorMeals)
        .where(eq(creatorMeals.creatorId, creator.id))
        .orderBy(desc(creatorMeals.createdAt))
        .limit(50);

      // Favorites already in this kitchen, drafted or published.
      const kitchenRows = await db
        .select({ savedMealId: sql<string | null>`${creatorMeals.mealJson}->>'savedMealId'` })
        .from(creatorMeals)
        .where(eq(creatorMeals.creatorId, creator.id));

      return res.json({
        kitchenSavedMealIds: kitchenRows.flatMap(row => row.savedMealId ? [row.savedMealId] : []),
        id: creator.id,
        userId: creator.userId,
        slug: creator.slug,
        displayName: creator.displayName,
        bio: creator.bio,
        type: creator.type,
        creatorCategory: creator.creatorCategory,
        isVisible: creator.isVisible,
        status: creator.status,
        tier: creator.tier,
        studioLevel: creator.studioLevel,
        isActive: creator.isActive,
        activatedAt: creator.activatedAt,
        catalogMeals: meals,
      });

    } catch (err: any) {
      console.error("[Creator] /me error:", err);
      return res.status(500).json({ error: "Failed to fetch creator profile" });
    }
  });



  // Extract a private culinary draft without consumer personalization.
  app.post("/api/creator/recipes/extract",
    requireAuth, requireEssentialAccess, async (req: any, res) => {
      const userId = (req as AuthenticatedRequest).authUser.id;

      const parsed = chefRecipeExtractionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ code: "INVALID_RECIPE_INPUT" });
      }

      try {
        const [creator] = await db.select().from(creators)
          .where(eq(creators.userId, userId)).limit(1);

        if (!creator?.isActive || !(creator.creatorCategory === "chef_kitchen" ||
            creator.type === "chef" || creator.type === "baker")) {
          return res.status(403).json({ code: "ACTIVE_CHEF_REQUIRED" });
        }

        if (!process.env.OPENAI_API_KEY) {
          return res.status(503).json({ code: "RECIPE_EXTRACTION_UNAVAILABLE" });
        }

        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        const draft = await extractChefRecipe(openai, parsed.data);

        return res.json({ draft });
      } catch {
        return res.status(502).json({ code: "RECIPE_EXTRACTION_FAILED" });
      }
    });

  // Save a chef's own recipe to Favorites exactly as written.
  app.post("/api/creator/recipes", requireAuth, requireEssentialAccess, async (req: any, res) => {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const parsed = chefAuthoredRecipeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: "INVALID_RECIPE" });
    }

    try {
      const [creator] = await db.select().from(creators)
        .where(eq(creators.userId, userId))
        .limit(1);
      if (!creator?.isActive || !(creator.creatorCategory === "chef_kitchen" ||
          creator.type === "chef" || creator.type === "baker")) {
        return res.status(403).json({ code: "ACTIVE_CHEF_REQUIRED" });
      }

      const { meal, perServing, unmatched } = await buildChefAuthoredMealWithEvidence(parsed.data);
      // The same recipe saved twice stays one favorite.
      const signatureHash = chefRecipeHash("sha256")
        .update(JSON.stringify(parsed.data))
        .digest("hex");
      const [existing] = await db.select({ id: savedMeals.id }).from(savedMeals)
        .where(and(eq(savedMeals.userId, userId), eq(savedMeals.signatureHash, signatureHash)))
        .limit(1);
      let imageUrl: string | null = null;
      let mediaAssetId: string | null = null;

      if (!existing) {
        try {
          let imageFailed = false;
          const generated = await generateMealImageUnified(
            parsed.data.title,
            parsed.data.ingredients.map(row => row.name),
            "meal", undefined, undefined,
            { onFailure: () => { imageFailed = true; } }
          );

          if (!imageFailed && generated && !generated.startsWith("data:")) {
            const processed = await processMealImageForSave(
              generated, parsed.data.title
            );
            imageUrl = processed.imageUrl;
            mediaAssetId = processed.mediaAssetId;
          }
        } catch {
          // A failed image must not lose a chef's recipe.
        }
      }

      const [row] = existing ? [existing] : await db.insert(savedMeals).values({
        userId,
        title: parsed.data.title,
        sourceType: "recipe-maker",
        signatureHash,
        mealData: { ...meal, imageUrl },
        mediaAssetId,
      }).returning({ id: savedMeals.id });

      return res.status(existing ? 200 : 201).json({ savedMealId: row.id, perServing, unmatched });
    } catch (err) {
      console.error("[ChefRecipe] Save failed", err);
      return res.status(500).json({ code: "RECIPE_SAVE_FAILED" });
    }
  });


  // Store original recipe text directly in the chef's catalog.
  app.post("/api/creator/catalog/add-recipe",
    requireAuth, requireEssentialAccess, async (req: any, res) => {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const parsed = chefCatalogRecipeInputSchema.safeParse(req.body);

      if (!parsed.success) {
        return res.status(400).json({ code: "INVALID_RECIPE" });
      }

      try {
        const result = await db.transaction(async tx => {
          const [creator] = await tx.select()
            .from(creators)
            .where(eq(creators.userId, userId))
            .limit(1)
            .for("update");

          if (!creator?.isActive || !(
            creator.creatorCategory === "chef_kitchen" ||
            creator.type === "chef" ||
            creator.type === "baker"
          )) {
            return null;
          }

          const mealJson = {
            kind: "chef-authored-recipe",
            recipe: parsed.data,
          };

          const fields = {
            id: creatorMeals.id,
            title: creatorMeals.title,
            description: creatorMeals.description,
            isPublished: creatorMeals.isPublished,
            createdAt: creatorMeals.createdAt,
          };

          const [existing] = await tx.select(fields)
            .from(creatorMeals)
            .where(and(
              eq(creatorMeals.creatorId, creator.id),
              sql`${creatorMeals.mealJson}->>'kind' = 'chef-authored-recipe'`,
              sql`${creatorMeals.mealJson}->'recipe' = ${JSON.stringify(parsed.data)}::jsonb`
            ))
            .limit(1);

          if (existing) {
            return { entry: existing, created: false };
          }

          const [entry] = await tx.insert(creatorMeals)
            .values({
              creatorId: creator.id,
              creatorSystemId: creator.slug,
              title: parsed.data.title,
              description: null,
              mealJson,
              isPublished: false,
            })
            .returning(fields);

          return { entry, created: true };
        });

        if (!result) {
          return res.status(403).json({
            code: "ACTIVE_CHEF_REQUIRED",
          });
        }

        return res.status(result.created ? 201 : 200)
          .json(result.entry);

      } catch (err) {
        console.error("[Creator] Direct recipe save failed", err);
        return res.status(500).json({
          code: "RECIPE_SAVE_FAILED",
        });
      }
    }
  );


  // Create a private catalog draft referencing an existing favorite.
  app.post("/api/creator/catalog/draft-from-saved", requireAuth, async (req: any, res) => {
    const userId = (req as AuthenticatedRequest).authUser.id;

    const parsed = z.object({
      savedMealId: z.string().uuid(),
    }).strict().safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid saved meal" });
    }

    const { savedMealId } = parsed.data;

    try {
      const result = await db.transaction(async (tx) => {
        const [creator] = await tx
          .select({
            id: creators.id,
            slug: creators.slug,
            isActive: creators.isActive,
          })
          .from(creators)
          .where(eq(creators.userId, userId))
          .for("update");

        if (!creator?.isActive) {
          return { status: 403, body: { error: "Active creator required" } };
        }

        const [meal] = await tx
          .select({ id: savedMeals.id, title: savedMeals.title })
          .from(savedMeals)
          .where(and(
            eq(savedMeals.id, savedMealId),
            eq(savedMeals.userId, userId),
          ))
          .limit(1);

        if (!meal) {
          return { status: 404, body: { error: "Saved meal not found" } };
        }

        const [existing] = await tx
          .select({ id: creatorMeals.id })
          .from(creatorMeals)
          .where(and(
            eq(creatorMeals.creatorId, creator.id),
            sql`${creatorMeals.mealJson}->>'savedMealId' = ${savedMealId}`,
          ))
          .limit(1);

        if (existing) {
          return {
            status: 200,
            body: { success: true, catalogMealId: existing.id },
          };
        }

        const [draft] = await tx.insert(creatorMeals).values({
          creatorId: creator.id,
          creatorSystemId: creator.slug,
          title: meal.title,
          description: null,
          mealJson: {
            kind: "saved-meal-reference",
            savedMealId,
          },
          isPublished: false,
        }).returning({ id: creatorMeals.id });

        return {
          status: 201,
          body: { success: true, catalogMealId: draft.id },
        };
      });

      return res.status(result.status).json(result.body);

    } catch (err) {
      console.error("[Creator] Private draft error:", err);
      return res.status(500).json({ error: "Unable to create draft" });
    }
  });


  // Update only the authenticated creator's permitted branding fields.
  app.patch("/api/creator/profile", requireAuth, async (req: any, res) => {
    const userId = (req as AuthenticatedRequest).authUser.id;

    const parsed = z.object({
      displayName: z.string().trim().min(2).max(80),
      bio: z.string().trim().max(600),
    }).strict().safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid branding fields" });
    }

    try {
      const [updated] = await db.update(creators)
        .set({
          displayName: parsed.data.displayName,
          bio: parsed.data.bio || null,
          updatedAt: new Date(),
        })
        .where(and(
          eq(creators.userId, userId),
          eq(creators.isActive, true)
        ))
        .returning({
          displayName: creators.displayName,
          bio: creators.bio,
        });

      if (!updated) {
        return res.status(403).json({ error: "Active creator required" });
      }

      return res.json(updated);
    } catch (err) {
      console.error("[Creator] Branding update error:", err);
      return res.status(500).json({ error: "Unable to update branding" });
    }
  });


  // Review and publish an existing, owner-controlled Favorite draft.
  app.post(
    "/api/creator/catalog/:draftId/review",
    requireAuth,
    async (req: any, res) => {
      const userId = (req as AuthenticatedRequest).authUser.id;

      const draftId = z.string().uuid()
        .safeParse(req.params.draftId);

      const request = z.discriminatedUnion("action", [
        z.object({
          action: z.literal("preview"),
        }).strict(),
        z.object({
          action: z.literal("publish"),
          fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
          confirmOwnership: z.literal(true),
        }).strict(),
      ]).safeParse(req.body);

      if (!draftId.success || !request.success) {
        return res.status(400).json({
          code: "INVALID_RECIPE_REVIEW"
        });
      }

      const action = request.data;

      try {
        const result = await db.transaction(async tx => {
          const [creator] = await tx.select()
            .from(creators)
            .where(and(
              eq(creators.userId, userId),
              eq(creators.isActive, true),
              or(
                eq(creators.creatorCategory, "chef_kitchen"),
                eq(creators.type, "chef"),
                eq(creators.type, "baker")
              )
            ))
            .limit(1)
            .for("update");

          if (!creator) {
            return {
              status: 403,
              code: "ACTIVE_CHEF_REQUIRED"
            };
          }

          const [draft] = await tx.select()
            .from(creatorMeals)
            .where(and(
              eq(creatorMeals.id, draftId.data),
              eq(creatorMeals.creatorId, creator.id)
            ))
            .limit(1)
            .for("update");

          if (!draft || draft.isPublished) {
            return {
              status: 404,
              code: "PRIVATE_DRAFT_NOT_FOUND"
            };
          }

          const direct = z.object({
            kind: z.literal("chef-authored-recipe"),
            recipe: chefCatalogRecipeInputSchema,
          }).strict().safeParse(draft.mealJson);

          let source;
          let publishedReference: Record<string, unknown>;

          if (direct.success) {
            publishedReference = direct.data;

            source = buildChefAuthoredRecipeSource(
              direct.data.recipe
            );
          } else {
            const reference = z.object({
              kind: z.literal("saved-meal-reference"),
              savedMealId: z.string().uuid(),
            }).safeParse(draft.mealJson);

            if (!reference.success) {
              return {
                status: 422,
                code: "RECIPE_REVIEW_REQUIRED"
              };
            }

            publishedReference = reference.data;

            const [favorite] = await tx
              .select({
                title: savedMeals.title,
                mealData: savedMeals.mealData,
              })
              .from(savedMeals)
              .where(and(
                eq(savedMeals.id, reference.data.savedMealId),
                eq(savedMeals.userId, userId)
              ))
              .limit(1)
              .for("update");

            if (!favorite) {
              return {
                status: 404,
                code: "SOURCE_FAVORITE_NOT_FOUND"
              };
            }


            try {
              source = buildChefRecipeSource(
                favorite.title,
                favorite.mealData
              );
            } catch {
              return {
                status: 422,
                code: "RECIPE_REVIEW_REQUIRED"
              };
            }
          }

          const fingerprint = chefRecipeHash("sha256")
            .update(JSON.stringify(source))
            .digest("hex");

          if (action.action === "preview") {
            return {
              status: 200,
              source,
              fingerprint,
            };
          }

          if (!creator.isVisible) {
            return {
              status: 403,
              code: "KITCHEN_NOT_VISIBLE"
            };
          }

          if (action.fingerprint !== fingerprint) {
            return {
              status: 409,
              code: "RECIPE_CHANGED_REVIEW_AGAIN"
            };
          }

          // Initial launch catalog capacity. Existing custom-build
          // and admin-created kitchens retain their current behavior.
          const [application] = await tx
            .select({
              answers: creatorOnboardingSubmissions.answersJson,
            })
            .from(creatorOnboardingSubmissions)
            .where(eq(
              creatorOnboardingSubmissions.creatorId,
              creator.id
            ))
            .orderBy(desc(
              creatorOnboardingSubmissions.submittedAt
            ))
            .limit(1);

          const launch = (
            application?.answers as {
              requestedProgram?: string
            } | undefined
          )?.requestedProgram === "launch";

          if (launch) {
            const [count] = await tx
              .select({ total: sql<number>`count(*)::int` })
              .from(chefSignatureItems)
              .where(and(
                eq(chefSignatureItems.creatorId, creator.id),
                eq(chefSignatureItems.isPublished, true)
              ));

            if (Number(count?.total ?? 0) >=
                getChefStudioCapacity(creator.studioLevel).publishedEntries) {
              return {
                status: 409,
                code: "CHEF_CATALOG_CAPACITY_REACHED"
              };
            }
          }

          const now = new Date();

          // Publish only the approved culinary snapshot.
          // Do not copy personal data, clinical fields or private IDs.
          const [published] = await tx
            .insert(chefSignatureItems)
            .values({
              creatorId: creator.id,
              kind: "recipe",
              title: source.title,
              recipeJson: source,
              ingredients: Array.from(new Set(
                source.recipes.flatMap(recipe =>
                  recipe.ingredients.map(ingredient =>
                    typeof ingredient === "string"
                      ? ingredient
                      : ingredient.item
                  )
                )
              )),
              mediaUrl: source.recipes[0]?.imageUrl ?? null,
              isPublished: true,
              publishedAt: now,
            })
            .returning({ id: chefSignatureItems.id });

          await tx.update(creatorMeals)
            .set({
              isPublished: true,
              mealJson: {
                ...publishedReference,
                publishedItemId: published.id,
              },
            })
            .where(and(
              eq(creatorMeals.id, draft.id),
              eq(creatorMeals.creatorId, creator.id)
            ));

          return {
            status: 201,
            publishedItemId: published.id,
          };
        });

        res.set("Cache-Control", "no-store");
        return res.status(result.status).json(result);

      } catch (error) {
        console.error("[ChefCatalog] Publication failed", error);

        return res.status(500).json({
          code: "RECIPE_PUBLICATION_FAILED"
        });
      }
    }
  );

  // POST /api/creator/catalog/save
  // Saves a generated meal to the creator's signature catalog
  app.post("/api/creator/catalog/save", requireAuth, async (req: any, res) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.authUser.id;

    try {
      const [creator] = await db
        .select({ id: creators.id, slug: creators.slug, isActive: creators.isActive })
        .from(creators)
        .where(eq(creators.userId, userId))
        .limit(1);

      if (!creator || !creator.isActive) {
        return res.status(403).json({ error: "Active creator account required" });
      }

      const { meal } = req.body;
      if (!meal || typeof meal !== "object") {
        return res.status(400).json({ error: "meal object required" });
      }

      const title = meal.name || meal.title || "Untitled Meal";
      const description = meal.description || null;

      const [saved] = await db
        .insert(creatorMeals)
        .values({
          creatorId: creator.id,
          creatorSystemId: creator.slug,
          title,
          description,
          mealJson: meal,
          isPublished: true,
        })
        .returning({ id: creatorMeals.id });

      return res.status(201).json({ success: true, catalogMealId: saved.id, title });

    } catch (err: any) {
      console.error("[Creator] Catalog save error:", err);
      return res.status(500).json({ error: "Failed to save to catalog" });
    }
  });
}
