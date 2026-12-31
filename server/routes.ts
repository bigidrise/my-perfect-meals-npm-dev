import { developmentTestOnly } from "./middleware/developmentTestOnly";
import { phoneState } from "./services/phoneVerification";
import { isSupportedCountry, SUPPORTED_COUNTRIES } from "@shared/regionalConfig";
import { asRecipePreview } from "./services/recipeNutritionReconciliation";
import { PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE, retainPregnancySupport } from "@shared/pregnancyAvailability";
import fs from "fs";
import { requireLegacyNarration } from "./middleware/legacyNarration";
import { readRecipePackage, savedMealFavoriteKey } from "../shared/recipePackage";
import { buildCravingCategoryPrompt } from "../shared/cravingCategories";
import { resolveCravingSelection } from "./services/craving/categorySelection";
import { ConsumerOncologyError, saveConsumerSpecialtySupport } from "./services/consumerOncologySupport";
import { oncologyDisplayCopy, type OncologyDisplayKey } from "./utils/oncologyDisplayCopy";
import path from "path";
import { fileURLToPath } from "url";
import { validateProfilePayload } from "./guards/profileFieldGuard";
import { computeAlphaGalBadge } from "./services/medicalBadges";
import { resolveDailyNutritionState } from "./services/dailyNutritionState";
import { isValidIanaTimezone } from "./services/nutritionDayService";
import type { Express } from "express";
import { createServer, type Server } from "http";
import { sendEmail } from "./emailService";
import { familyRecipesRouter } from "./routes/familyRecipes";
import { uploadsRouter } from "./routes/uploads";
import { storage } from "./storage";
import { ObjectStorageService, objectStorageClient, StorageUnavailableError, inferContentType } from "./objectStorage";
import { resolveMealImageStorageContext } from "./services/mealImageBucket";
import { processMealImageForSave } from "./services/imageLifecycle";
import { mediaAssets as mediaAssetsTable } from "./db/schema/mediaAssets";
import {
  decideImageDeliveryRecovery,
  publicObjectPathFromUrl,
  savedMealImageUrls,
  publicObjectUrlForKey,
  type DeliveryProbe,
} from "./services/imageDeliveryRecovery";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerCreatorRoutes } from "./routes/creator";
import { requireAuth, AuthenticatedRequest } from "./middleware/requireAuth";
import { findUserByValidAuthToken } from "./services/authTokenService";
import { createApiRateLimit } from "./middleware/rateLimit";
import { getAuthUserId } from "./utils/getAuthUserId";
import { emitActivityEvent } from "./services/coaching/activityEvents";
import { checkDailyQuota, checkAndIncrementQuota, incrementDailyUsage, AiFeature } from "./services/aiQuotaService";
import { requireActiveAccess } from "./middleware/requireActiveAccess";
import { requirePremiumAccess } from "./middleware/requirePremiumAccess";
import { requireEssentialAccess } from "./middleware/requireEssentialAccess";
import storageHealthRouter from "./routes/storageHealth";
import { requireProAccess } from "./middleware/requireProAccess";
import { requireClinicalAccess, requireStrictClinicalAccess } from "./middleware/requireClinicalAccess";
import { requirePhase1Cert } from "./middleware/requirePhase1Cert";
import { requirePhase2Training } from "./middleware/requirePhase2Training";
import { requireProCareAccess } from "./middleware/requireProCareAccess";
import { requireMonetizationAccess } from "./middleware/requireMonetizationAccess";
import { requireMacroProfile } from "./middleware/requireMacroProfile";
import { insertUserSchema, insertMealPlanSchema, insertMealLogSchema, insertMealReminderSchema, insertUserGlycemicSettingsSchema, aiMealPlanArchive, barcodes, mealLogsEnhanced, mealLog, userMealPrefs, insertUserMealPrefsSchema, meals, users, householdProfiles, mealPlans, shoppingListItems, savedMeals as savedMealsTable, creators } from "@shared/schema";
import { getTierForLookupKey, getEntitlementsForTier, canAccessProCareStudio, TRIAL_UNLOCKS_TIER } from "@shared/planFeatures";
import { studioMemberships, studios } from "./db/schema/studio";
import { clientLinks } from "./db/schema/procare";
import { careTeamMember } from "./db/schema/careTeam";
import { retireOncologyPhysicianAuthority } from "../shared/oncologyOwnership";
import { mealImageCache } from "./db/schema/mealImageCache";
import { companionProfileImages } from "./db/schema/companionProfiles";
import { db } from "./db";
import { and, eq, gte, lte, desc, sql, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { reminderService } from "./reminderService";
import { generateMealPlan } from "./ai-service";
import holidayFeastRouter from "./routes/holiday-feast";
import holidayFamilyRecipeRouter from "./routes/holiday-family-recipe";

import { generateCravingMeal, generateWeeklyMeals } from "./services/stableMealGenerator";
import { generateCravingMealWithProfile } from "./services/generators/cravingCreatorWrapped";
import { enforceSafetyProfile, loadSafetyProfile, validateGeneratedMeal } from "./services/safetyProfileService";
import { runEnforcement, toRouteResponse } from "./services/enforcementGateway";
import { scanForHiddenDietaryViolations, AVOIDANCE_EXPANSION, getPrimaryDiet, allergenKeysMatch } from "./services/allergyGuardrails";
import { sanitizeMealName } from "./utils/mealNameSanitizer";
import { buildChefAdaptationBlock } from "./utils/chefAdaptationBlock";
import { loadUserProtocolEnvelope, enforceBeforeGenerate, filterMealsByProtocol, buildGuestEnvelope, scanGeneratedOutput, buildComplianceSection, buildMealComplianceBundle, deriveProcedureRules } from "./services/protocolEnvelope";
import { deriveCompPrepStatus } from "./services/protocol/competitionPrepDateEngine";
import { getActiveNutritionContext } from "./services/nutritionContext/getActiveNutritionContext";
import { getLabDrivenConditions, getPhysicianLockStatus } from "./services/labProtocolOwnership";
import cardiacLabChoiceRouter from "./routes/cardiacLabChoice";
import effectiveClinicalProtocolsRouter from "./routes/effectiveClinicalProtocols";
import { normalizeClinicalProtocols } from "@shared/clinicalProtocolIdentity";
import { 
  hasUserSetPin, 
  setUserPin, 
  changeUserPin, 
  removeUserPin, 
  verifyPinAndIssueOverrideToken,
  createAllergyEditToken,
  validateAllergyEditToken,
  claimAdvisoryOverrideToken,
  commitAdvisoryOverrideToken,
  rollbackAdvisoryOverrideToken,
  logSafetyOverride,
} from "./services/safetyPinService";
// Shopping list import removed - will be implemented per ChatGPT specifications
import avatarChatRouter from "./routes/avatarChat";
import conciergeRouter from "./routes/concierge";
import chefRouter from "./routes/chef";
import cookingChallengesRouter from "./routes/cookingChallenges.routes";
import cookingClassesRouter from "./routes/cookingClasses.routes";

import mealPlanArchiveRouter from "./routes/mealPlanArchive.routes";
import { VoiceCommandParser } from "./voiceCommandParser";
import { VoiceCommandExecutor } from "./voiceCommandExecutor";
import { saveGlycemicSettings, getGlycemicSettings } from './services/glycemicSettingsService';
import multer from 'multer';
import OpenAI from 'openai';
import pushNotificationsRouter from './routes/pushNotifications';
import remindersRouter from './routes/reminders';
import mealPlanReplaceRouter from './routes/meal-plan-replace';
import authSessionRouter from './routes/auth.session';
import professionalOnboardingRouter from "./routes/professionalOnboardingRoutes";
import professionalIdentityReviewRouter from "./routes/professionalIdentityReviewRoutes";
import trialRouter from './routes/trial';
import mfaRoutes from './routes/auth.mfa';
import { requireMfa } from './middleware/requireMfa';
import { MealEngineService } from "./services/mealEngineService";
import { generateCanonicalWeeklyMealPlan, WeeklyMealGenerationError } from "./services/canonicalWeeklyMealPlanning";
import { generateFridgeRescueMeals } from "./services/fridgeRescueGenerator";
import { buildAcePromptBlock } from "./services/ace/buildAcePromptBlock";
import { getBuilderSwitchStatus, attemptBuilderSwitch } from "./services/builderSwitchService";
import { assignBuilder, isValidBuilder, VALID_BUILDERS } from "./services/builderAssignment";
import { fridgeRescueRouter } from "./routes/fridgeRescue";
import inspirationRouter from "./routes/inspiration";
import groceryCoachRouter from "./routes/groceryCoach";
import mealRefinementRouter from "./routes/mealRefinement";
import savedGroceriesRouter from "./routes/savedGroceries";
import { requestedShoppingQuantity, storedShoppingQuantity, shoppingQuantityFailure } from "./services/shopping-list/quantity";
import { shoppingMetadataDevelopment, developmentShoppingPost } from "./services/shopping-list/metadataPersistence";
import { groceryCoachProductMetadata } from "@shared/shoppingIngredientMetadata";
import pregnancyCoachRouter from "./routes/pregnancyCoach";
import coachingEngineRouter from "./routes/coachingEngine";
import performanceNutritionRouter from "./routes/performanceNutrition";
import carbCycleRouter from "./routes/carbCycle";
import nutritionSummaryRouter from "./routes/nutritionSummary";
import therapeuticSetupRouter from "./routes/therapeuticSetup";
import alcoholLogRouter from './routes/alcohol-log';
import vitalsBpRouter from './routes/vitals-bp';
import proteinTargetsRouter from './routes/proteinTargets';
import certificationRouter from './routes/certificationRoutes';
import adminCertRouter from './routes/adminCertRoutes';
import academyRouter from './routes/academyRoutes';
import lmsRouter from './routes/lmsRoutes';
import affiliateRouter, { handleRewardfulWebhook } from './routes/affiliateRoutes';
import mealSharesRouter from './routes/mealSharesRouter';
import partnerRouter from './routes/partnerRoutes';
import promotionRouter from './routes/promotionRoutes';
import whiteLabelRouter from './routes/whiteLabelRoutes';
import { cookingRouter } from './routes/cooking';
import { mealImagesRouter } from './routes/mealImages';
import weekBoardRoutes from './routes/weekBoard';
// Deleted: diabeticHubRouter
// Import routes
import mealPlansRoutes from "./routes/mealPlans";
import mealLogsRoutes from "./routes/mealLogs";
import macroLogsRoutes from "./routes/macroLogs";
import alcoholLogRoutes from "./routes/alcohol-log";
import glucoseLogRoutes from "./routes/glucose-logs";
import biometricsRoutes from "./routes/biometricsRoutes";
// Deleted: glp1ShotsRoutes
import builderPlansRoutes from "./routes/builderPlans";
import careTeamRoutes from "./routes/careTeamRoutes";
import procareRoutes from "./routes/procareRoutes";
import procareTrainingRouter from "./routes/procareTrainingRoutes";
import clinicalInterventionsRouter from "./routes/clinicalInterventions";
import studioRoutes from "./routes/studioRoutes";
import procareInviteRoutes from "./routes/procareInviteRoutes";
import onboardingProgressRoutes from "./routes/onboardingProgress";
import foundersRoutes from "./routes/foundersRoutes";
import physicianReportsRoutes from "./routes/physicianReports";
import mealFinderRouter from "./routes/mealFinder";
import { registerAdminSql } from "./adminSql";
import glp1ShotsRoutes from "./routes/glp1Shots"; // Added import for glp1ShotsRoutes
import glp1Routes from "./routes/glp1"; // GLP-1 profile routes
import bodyCompositionRoutes from "./routes/bodyComposition"; // Body fat tracking
import { diabetesRouter } from "./routes/diabetes"; // Diabetes profile and glucose logging
import stripeCheckoutRouter from "./routes/stripeCheckout";
import studioStripeRouter from "./routes/studioStripeRoutes";
import stripeRouter from "./routes/stripe";
import stripeWebhookRouter from "./routes/stripeWebhook"; // Added import for stripeWebhookRouter
import businessRouter from "./routes/businessRoutes";
import iosVerifyRouter from "./routes/iosVerify";
import lockedDaysRouter from "./routes/lockedDays";
import availabilityRouter from "./routes/availabilityRoutes";
import userPreferencesRouter from "./routes/userPreferences";
import { loadStudioMembership } from "./middleware/studioAccess";
import { isOnboardingAllergyBootstrapAuthorized } from "./services/profileAuthorization";
import foodsIEnjoyRouter, { householdFoodsIEnjoyRouter } from "./routes/foodsIEnjoy";
import nutritionPrioritiesRouter from "./routes/nutritionPriorities";
import myPerfectMenuRouter from "./routes/myPerfectMenu";
import { developmentMenuOccasionEnabled } from "./services/myPerfectMenu/occasionSuitability";
import { menuCompletionMealType } from "@shared/myPerfectMenuCompletion";
import oneTouchCreateRouter from "./routes/oneTouchCreate";

function normalizeFitnessGoal(value?: string | null): string | null {
  switch (value) {
    case "weight_loss": case "muscle_gain": case "maintenance": case "endurance": return value;
    case "loss": return "weight_loss";
    case "maint": return "maintenance";
    default: return value || null;
  }
}

function normalizeActivityLevel(value?: string | null): string | null {
  switch (value) {
    case "sedentary": case "lightly_active": case "moderately_active": case "very_active": case "extremely_active": return value;
    case "moderate": return "moderately_active";
    case "light": return "lightly_active";
    default: return value || null;
  }
}

// Helper function to determine features by subscription plan
function getFeaturesByPlan(plan: string) {
  const features = {
    basic: [
      "ai-meal-creator",
      "meals-for-kids", 
      "craving-creator",
      "biometrics-hub"
    ],
    premium: [
      "ai-meal-creator",
      "meals-for-kids",
      "craving-creator", 
      "restaurant-guide",
      "fridge-rescue",
      "biometrics-hub"
    ],
    ultimate: [
      "ai-meal-creator",
      "meals-for-kids",
      "craving-creator",
      "restaurant-guide", 
      "fridge-rescue",
      "holiday-feast",
      "potluck-planner",
      "biometrics-hub"
    ]
  };

  return features[plan as keyof typeof features] || features.basic;
}

// Duplicate prevention and measurement normalization helpers
function mealSig(m: { name?: string; ingredients?: any[] }) {
  const name = String(m.name ?? "").toLowerCase();
  const ings = (Array.isArray(m.ingredients) ? m.ingredients : [])
    .slice(0, 5)
    .map((i: any) => String(i.name ?? i.ingredient ?? "").toLowerCase().trim())
    .join("|");
  return `${name}::${ings}`;
}

const FRACTIONS: [number, string][] = [
  [0.75, "3/4"], [0.5, "1/2"], [0.33, "1/3"], [0.25, "1/4"], [0.66, "2/3"]
];

function toKitchenFraction(n: number): string {
  if (!isFinite(n)) return "";
  const rounded = Math.round(n * 100) / 100;
  for (const [v, f] of FRACTIONS) if (Math.abs(rounded - v) <= 0.02) return f;
  if (Math.abs(rounded - Math.round(rounded)) <= 0.02) return String(Math.round(rounded));
  return String(rounded);
}

const UNIT_DEFAULTS: Record<string, { unit?: string; piece?: string }> = {
  cucumber: { piece: "medium" },
  lemon: { piece: "medium" },
  lime: { piece: "medium" },
  egg: { piece: "large" },
  onion: { piece: "small" },
  garlic: { unit: "clove" },
  oil: { unit: "tbsp" },
  olive: { unit: "tbsp" },
  salt: { unit: "tsp" },
  pepper: { unit: "tsp" },
  vinegar: { unit: "tbsp" },
  yogurt: { unit: "cup" },
  milk: { unit: "cup" },
  rice: { unit: "cup" },
  pasta: { unit: "oz" },
  cheese: { unit: "oz" },
  chicken: { unit: "oz" },
  beef: { unit: "oz" },
  turkey: { unit: "oz" },
  salmon: { unit: "oz" },
};

function inferUnit(ingName: string): { unit?: string; piece?: string } {
  const key = Object.keys(UNIT_DEFAULTS).find(k => ingName.toLowerCase().includes(k));
  return key ? UNIT_DEFAULTS[key] : {};
}

function normalizeAmountAndUnit(amountRaw: any, nameRaw: any): { amount: string; name: string } {
  let name = String(nameRaw || "").trim();

  // Handle complex objects - extract amount if it's nested
  let amountValue = amountRaw;
  if (typeof amountRaw === 'object' && amountRaw !== null) {
    amountValue = amountRaw.amount || amountRaw.value || amountRaw.quantity || "";
  }

  let amt = String(amountValue || "").trim();

  // Handle ".25" -> "0.25"
  if (/^\.\d+/.test(amt)) amt = "0" + amt;

  // If amount contains only a bare number (or decimal), convert to fraction where helpful
  const numMatch = amt.match(/^(\d+(?:\.\d+)?)$/);
  if (numMatch) {
    const n = parseFloat(numMatch[1]);
    const f = toKitchenFraction(n);
    // choose unit or piece
    const guess = inferUnit(name);
    if (guess.piece) {
      return { amount: `${f} ${guess.piece}`, name };
    }
    if (guess.unit) {
      return { amount: `${f} ${guess.unit}`, name };
    }
    // fallback generic "cup"
    return { amount: `${f} cup`, name };
  }

  // If amount contains a unit word, keep it but fix fractions
  if (/\b(tsp|tbsp|cup|cups|oz|lb|clove|cloves|slice|slices|can|cans|packet|packets|g|kg|ml|l)\b/i.test(amt)) {
    const d = amt.match(/(\d+(?:\.\d+)?)/)?.[1];
    if (d) {
      const n = parseFloat(d);
      if (n > 0 && n < 1) amt = amt.replace(d, toKitchenFraction(n));
    }
    return { amount: amt, name };
  }

  // If amount is words like "one", "two", convert to numeric piece with default piece size
  if (/^(one|two|three|four|five)\b/i.test(amt)) {
    const map: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5" };
    const guess = inferUnit(name);
    const num = map[amt.toLowerCase()] ?? amt;
    return { amount: `${num} ${guess.piece ?? ""}`.trim(), name };
  }

  // If amount is empty or nonsense, force "1 [piece|unit]"
  const guess = inferUnit(name);
  return { amount: `1 ${guess.piece ?? guess.unit ?? "unit"}`, name };
}

function enforceMeasuredIngredients(ings: Array<{ name: string; amount: any }>): Array<{ name: string; amount: string }> {
  return ings.map(i => normalizeAmountAndUnit(i.amount || "", i.name || ""));
}

function hasUnmeasured(ings: Array<{ name: string; amount: string }>): boolean {
  return ings.some(i => !i.amount || /^\d+(\.\d+)?$/.test(i.amount));
}

async function resolveRecommendationProtocolContext(req: any) {
  const userId = typeof req.authUser?.id === "string" ? req.authUser.id : null;
  const envelope = userId
    ? await loadUserProtocolEnvelope(userId)
    : buildGuestEnvelope();
  if (!envelope) {
    throw new Error("Unable to resolve protocol context for recommendation");
  }
  return { userId, envelope };
}

function recommendationText(value: any): string[] {
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(recommendationText);
  if (value && typeof value === "object") return Object.values(value).flatMap(recommendationText);
  return [];
}

function scanRecommendationOutput(output: any, envelope: any, generatorName: string) {
  const text = recommendationText(output);
  return scanGeneratedOutput(
    {
      name: String(output?.name ?? output?.wineName ?? output?.spiritName ?? output?.mealName ?? ""),
      description: text.join("\n"),
      ingredients: text,
      instructions: text,
    },
    envelope,
    { generatorName },
  );
}


export async function registerRoutes(app: Express): Promise<Server> {
  const { demoProfessionalRouter, demoProfessionalAdminRouter } = await import("./routes/demoProfessionalRoutes");
  app.use("/api/demo-professional", demoProfessionalRouter);
  app.use("/api/admin/demo-professional", demoProfessionalAdminRouter);

  const { isDevTestHarnessEnabled } = await import("./services/devTestGuard");
  if (isDevTestHarnessEnabled()) {
    const { devTestHarnessRouter } = await import("./routes/devTestHarnessRoutes");
    app.use("/api/dev-test", devTestHarnessRouter);
    console.log("🧪 [DevTestHarness] Mounted Development-only end-to-end test harness at /api/dev-test");
  }
  console.log("🔧 registerRoutes called - starting route registration");
  app.use("/api/foods-i-enjoy", foodsIEnjoyRouter);
  app.use("/api/nutrition-priorities", nutritionPrioritiesRouter);
  app.use("/api/household", householdFoodsIEnjoyRouter);
  app.use("/api/my-perfect-menu", requireAuth, requireEssentialAccess, myPerfectMenuRouter);
  // Health endpoint for network testing
  app.use("/api/health/storage", storageHealthRouter);
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      timestamp: Date.now(),
      version: "1.0.0",
      environment: process.env.NODE_ENV || "development",
      storageBucketId: process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID || "",
    });
  });

  // Release identity — public, no auth, no DB.
  // Reads the manifest built by update-version.js. Acceptance gate and monitoring use this
  // to confirm git SHA, storage bucket, and environment after every publish.
  app.get("/api/release", (req, res) => {
    try {
      // In dev, the manifest lives in client/public. In production prod.ts also registers
      // this before initializeApp so both paths are covered.
      const candidates = [
        path.resolve(process.cwd(), "client/dist/release-manifest.json"),
        path.resolve(process.cwd(), "client/public/release-manifest.json"),
      ];
      let manifest: Record<string, unknown> = {};
      for (const p of candidates) {
        if (fs.existsSync(p)) { manifest = JSON.parse(fs.readFileSync(p, "utf-8")); break; }
      }
      res.json({ ...manifest, apiOrigin: req.hostname, nodeVersion: process.version });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to read release manifest", detail: e.message });
    }
  });

  // Full infrastructure health — each critical dependency probed independently.
  // Returns 503 if any subsystem is unhealthy. Used by acceptance gate + monitoring.
  app.get("/api/health/full", async (req, res) => {
    const result: Record<string, string> = {};
    let httpStatus = 200;

    result.application = "healthy";

    // Database
    try {
      const { db: dbCheck } = await import("./db");
      const { sql: sqlCheck } = await import("drizzle-orm");
      await dbCheck.execute(sqlCheck`SELECT 1`);
      result.database = "healthy";
    } catch (e: any) {
      result.database = `unhealthy: ${e.message}`;
      httpStatus = 503;
    }

    // Object Storage
    try {
      const storageContext = resolveMealImageStorageContext();
      result.storageBucketId = storageContext.bucketId;
      const { probeStorageCanary } = await import("./objectStorage");
      const probe = await probeStorageCanary(storageContext.bucketId);
      result.objectStorage = probe.ok ? "healthy" : `unhealthy: ${probe.error}`;
      if (!probe.ok) httpStatus = 503;
    } catch (e: any) {
      result.objectStorage = `unhealthy: ${e.message}`;
      result.storageBucketId = "(invalid configuration)";
      httpStatus = 503;
    }

    result.openai = process.env.OPENAI_API_KEY ? "configured" : "missing";
    if (!process.env.OPENAI_API_KEY) httpStatus = 503;
    result.auth = process.env.SESSION_SECRET ? "configured" : "missing";
    if (!process.env.SESSION_SECRET) httpStatus = 503;
    result.timestamp = new Date().toISOString();
    res.status(httpStatus).json(result);
  });

  // Release identity — public, no auth, no DB.
  // Reads the manifest built by update-version.js. Acceptance gate and monitoring use this
  // to confirm git SHA, storage bucket, and environment after every publish.
  app.get("/api/release", (req, res) => {
    try {
      // In dev, the manifest lives in client/public. In production prod.ts also registers
      // this before initializeApp so both paths are covered.
      const candidates = [
        path.resolve(process.cwd(), "client/dist/release-manifest.json"),
        path.resolve(process.cwd(), "client/public/release-manifest.json"),
      ];
      let manifest: Record<string, unknown> = {};
      for (const p of candidates) {
        if (fs.existsSync(p)) { manifest = JSON.parse(fs.readFileSync(p, "utf-8")); break; }
      }
      res.json({ ...manifest, apiOrigin: req.hostname, nodeVersion: process.version });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to read release manifest", detail: e.message });
    }
  });

  // Full infrastructure health — each critical dependency probed independently.
  // Returns 503 if any subsystem is unhealthy. Used by acceptance gate + monitoring.
  app.get("/api/health/full", async (req, res) => {
    const result: Record<string, string> = {};
    let httpStatus = 200;

    result.application = "healthy";

    // Database
    try {
      const { db: dbCheck } = await import("./db");
      const { sql: sqlCheck } = await import("drizzle-orm");
      await dbCheck.execute(sqlCheck`SELECT 1`);
      result.database = "healthy";
    } catch (e: any) {
      result.database = `unhealthy: ${e.message}`;
      httpStatus = 503;
    }

    // Object Storage
    try {
      const storageContext = resolveMealImageStorageContext();
      result.storageBucketId = storageContext.bucketId;
      const { probeStorageCanary } = await import("./objectStorage");
      const probe = await probeStorageCanary(storageContext.bucketId);
      result.objectStorage = probe.ok ? "healthy" : `unhealthy: ${probe.error}`;
      if (!probe.ok) httpStatus = 503;
    } catch (e: any) {
      result.objectStorage = `unhealthy: ${e.message}`;
      result.storageBucketId = "(invalid configuration)";
      httpStatus = 503;
    }

    result.openai = process.env.OPENAI_API_KEY ? "configured" : "missing";
    if (!process.env.OPENAI_API_KEY) httpStatus = 503;
    result.auth = process.env.SESSION_SECRET ? "configured" : "missing";
    if (!process.env.SESSION_SECRET) httpStatus = 503;
    result.timestamp = new Date().toISOString();
    res.status(httpStatus).json(result);
  });

  // Release identity — public, no auth, no DB.
  // Reads the manifest built by update-version.js. Acceptance gate and monitoring use this
  // to confirm git SHA, storage bucket, and environment after every publish.
  app.get("/api/release", (req, res) => {
    try {
      // In dev, the manifest lives in client/public. In production prod.ts also registers
      // this before initializeApp so both paths are covered.
      const candidates = [
        path.resolve(process.cwd(), "client/dist/release-manifest.json"),
        path.resolve(process.cwd(), "client/public/release-manifest.json"),
      ];
      let manifest: Record<string, unknown> = {};
      for (const p of candidates) {
        if (fs.existsSync(p)) { manifest = JSON.parse(fs.readFileSync(p, "utf-8")); break; }
      }
      res.json({ ...manifest, apiOrigin: req.hostname, nodeVersion: process.version });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to read release manifest", detail: e.message });
    }
  });

  // Full infrastructure health — each critical dependency probed independently.
  // Returns 503 if any subsystem is unhealthy. Used by acceptance gate + monitoring.
  // Storage is probed directly via the Replit SDK (no HTTP self-request, no SSRF risk).
  // Error detail is intentionally withheld from the response; check server logs instead.
  app.get("/api/health/full", async (_req, res) => {
    const result: Record<string, string> = {};
    let httpStatus = 200;

    result.application = "healthy";

    // Database — SELECT 1 (connection + basic query)
    try {
      const { db: dbCheck } = await import("./db");
      const { sql: sqlCheck } = await import("drizzle-orm");
      await dbCheck.execute(sqlCheck`SELECT 1`);
      result.database = "healthy";
    } catch {
      // Do not expose raw DB error messages; check server logs for details
      result.database = "unhealthy: database probe failed";
      httpStatus = 503;
    }

    // Object Storage — SDK probe (no HTTP fetch, no SSRF)
    try {
      const storageContext = resolveMealImageStorageContext();
      result.storageBucketId = storageContext.bucketId;
      const { probeStorageCanary } = await import("./objectStorage");
      const probe = await probeStorageCanary(storageContext.bucketId);
      result.objectStorage = probe.ok ? "healthy" : `unhealthy: ${probe.error}`;
      if (!probe.ok) httpStatus = 503;
    } catch (e: any) {
      result.objectStorage = `unhealthy: ${e.message}`;
      result.storageBucketId = "(invalid configuration)";
      httpStatus = 503;
    }

    result.openai = process.env.OPENAI_API_KEY ? "configured" : "missing";
    if (!process.env.OPENAI_API_KEY) httpStatus = 503;
    result.auth = process.env.SESSION_SECRET ? "configured" : "missing";
    if (!process.env.SESSION_SECRET) httpStatus = 503;
    result.timestamp = new Date().toISOString();
    res.status(httpStatus).json(result);
  });

  // AI Health endpoint - Facebook-level stability monitoring
  // Reports: schema status, success/fallback/error rates, required table presence
  // NOTE: Release gates only apply to AI-REQUIRED routes, not deterministic routes
  app.get("/api/health/ai", async (_req, res) => {
    try {
      const { validateRequiredTables } = await import("./services/schemaValidator");
      const { getRecentMetrics } = await import("./services/aiHealthMetrics");
      
      const schemaStatus = await validateRequiredTables();
      const metrics = getRecentMetrics();
      
      // Determine overall status (based only on AI-required routes)
      let status: 'ok' | 'degraded' | 'down' = metrics.status;
      
      // If required tables are missing, override to 'down'
      if (!schemaStatus.allTablesExist) {
        status = 'down';
      }
      
      // Release gates only check AI-required routes, not deterministic routes
      const aiRoutesHaveTraffic = metrics.aiRoutes.totalRequests > 0;
      
      const response = {
        status,
        timestamp: Date.now(),
        schema: {
          allTablesExist: schemaStatus.allTablesExist,
          requiredTables: Object.fromEntries(
            schemaStatus.results.map(r => [r.tableName, r.exists])
          ),
          missingTables: schemaStatus.missingTables,
        },
        metrics: {
          windowMs: metrics.windowMs,
          aiRoutes: metrics.aiRoutes,
          routes: metrics.routes,
        },
        releaseGates: {
          schemaPassing: schemaStatus.allTablesExist,
          // noErrors: only check AI-required routes (deterministic routes excluded)
          noErrors: !metrics.aiRoutes.hasErrors,
          // fallbackRateOk: only check AI-required routes
          // If no AI traffic yet, gate passes (nothing to measure)
          fallbackRateOk: !aiRoutesHaveTraffic || metrics.aiRoutes.fallbackRate <= 0.05,
        },
        routeClassification: {
          note: "Deterministic routes (like Craving Creator) are intentionally excluded from AI health gate",
          aiRequiredRoutes: ['/api/meals/generate', '/api/meals/fridge-rescue'],
          deterministicRoutes: ['/api/meals/craving-creator', '/api/meals/craving-creator-enforced', '/api/meals/ai-creator', '/api/meals/kids'],
        }
      };
      
      // Return 503 if critical issues, 200 otherwise
      const httpStatus = status === 'down' ? 503 : 200;
      res.status(httpStatus).json(response);
    } catch (error: any) {
      console.error("Health check failed:", error);
      res.status(500).json({ 
        status: 'error',
        error: error.message,
        timestamp: Date.now()
      });
    }
  });

  // Advisor integration is deny-by-default; never supply synthetic/live dependencies here.
  // Dynamic import and registration occur only in undeployed Development.
  if (process.env.NODE_ENV === "development" && !process.env.REPLIT_DEPLOYMENT) {
    const { registerPairingAdvisor } = await import("./services/pairingAdvisor/register");
    registerPairingAdvisor(app, {
      getRuntime: () => ({ nodeEnv: process.env.NODE_ENV, deploymentMarker: process.env.REPLIT_DEPLOYMENT }),
      security: { authenticate: requireAuth, activeAccess: requireActiveAccess, proAccess: requireProAccess },
    });
  }

  // Router-group gate: all /api/ai/* routes require auth + active access (PAID_FULL)
  // Note: /api/health/ai is registered ABOVE this middleware so it remains public
  app.use("/api/ai", requireAuth, requireActiveAccess);

  // Lifestyle AI routes (pairings, wine list, reduce drinking)
  const pairingsAIRouter = (await import("./routes/ai-pairings")).default;
  const wineListHelperRouter = (await import("./routes/ai-wine-list-helper")).default;
  const reduceDrinkingPlanRouter = (await import("./routes/reduce-drinking-plan")).default;
  app.use("/api/ai/pairings", pairingsAIRouter);
  app.use("/api/ai/wine-list-helper", wineListHelperRouter);
  app.use("/api/ai/reduce-drinking-plan", reduceDrinkingPlanRouter);

  // Public Object Storage - Serves meal images for Hybrid Meal Engine
  // Reads use @replit/object-storage — the SAME SDK as the write path — so a
  // GCS credential-sidecar failure can no longer break reads while writes work.
  // Status contract: 404 = object missing (non-retryable), 503 = storage error (retryable).
  app.get("/public-objects/*", async (req, res) => {
    const filePath = (req.params as Record<string, string>)[0] || "";
    const startedAt = Date.now();
    let bytes = 0;

    const logAccess = (httpStatus: number, extra?: Record<string, unknown>) => {
      console.log(
        JSON.stringify({
          event: "public_object_access",
          objectPath: filePath,
          httpStatus,
          bytes,
          durationMs: Date.now() - startedAt,
          ...extra,
        }),
      );
    };

    try {
      const objectStorageService = new ObjectStorageService();
      const resolved = await objectStorageService.resolvePublicObjectPath(filePath);
      if (!resolved) {
        logAccess(404);
        return res.status(404).json({ error: "File not found" });
      }

      res.set({
        "Content-Type": inferContentType(resolved.objectName),
        "Cache-Control": "public, max-age=3600",
      });

      const stream = objectStorageService.streamResolvedObject(
        resolved.bucketId,
        resolved.objectName,
      );
      stream.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
      });
      stream.on("error", (err: Error) => {
        logAccess(res.headersSent ? 200 : 503, { streamError: err.message });
        if (!res.headersSent) {
          res.status(503).json({ error: "Storage temporarily unavailable", retryable: true });
        } else {
          res.destroy();
        }
      });
      res.on("finish", () => logAccess(res.statusCode));
      stream.pipe(res);
    } catch (error: any) {
      if (error instanceof StorageUnavailableError) {
        logAccess(503, { error: error.message });
        return res.status(503).json({ error: "Storage temporarily unavailable", retryable: true });
      }
      if (error.message?.includes("PUBLIC_OBJECT_SEARCH_PATHS not set")) {
        logAccess(503, { error: "PUBLIC_OBJECT_SEARCH_PATHS not set" });
        return res.status(503).json({ 
          error: "Object storage not configured",
          hint: "Create a bucket in Object Storage and set PUBLIC_OBJECT_SEARCH_PATHS env var"
        });
      }
      console.error("Error serving public object:", error);
      logAccess(503, { error: error.message });
      return res.status(503).json({ error: "Storage temporarily unavailable", retryable: true });
    }
  });

  // Report a browser-side delivery failure for a permanent meal image.
  //
  // Browser <img> errors do not expose HTTP status. Probe the same Object
  // Storage path server-side so 503s receive one controlled retry while a 404
  // can reuse an existing media variant before the asset is marked unavailable.
  // This endpoint intentionally NEVER generates an image — recovery must not
  // spend on DALL-E while an authoritative stored variant may still exist.
  app.post("/api/media/image-delivery-recovery", requireAuth, async (req, res) => {
    const parsed = z.object({
      imageUrl: z.string().min(1).max(2_048),
      savedMealId: z.string().min(1),
      mediaAssetId: z.string().min(1),
    }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "An owned saved meal image is required" });
    }

    const { imageUrl: failedUrl, savedMealId, mediaAssetId } = parsed.data;
    const failedPath = publicObjectPathFromUrl(failedUrl);
    if (!failedPath) {
      return res.status(400).json({ error: "Only first-party Object Storage URLs can be recovered" });
    }

    // A public Object Storage URL is not authorization. Bind it to the
    // caller's current saved-meal asset before probing, matching the durable
    // regeneration queue's ownership invariant. Delivery checks are read-only.
    const [savedMeal] = await db
      .select({ id: savedMealsTable.id, mediaAssetId: savedMealsTable.mediaAssetId })
      .from(savedMealsTable)
      .where(and(
        eq(savedMealsTable.id, savedMealId),
        eq(savedMealsTable.userId, req.authUser!.id),
      ))
      .limit(1);
    if (!savedMeal || savedMeal.mediaAssetId !== mediaAssetId) {
      return res.status(404).json({ error: "Saved meal image was not found" });
    }

    const [asset] = await db
      .select({
        id: mediaAssetsTable.id,
        thumbnailUrl: mediaAssetsTable.thumbnailUrl,
        displayUrl: mediaAssetsTable.displayUrl,
        originalObjectKey: mediaAssetsTable.originalObjectKey,
      })
      .from(mediaAssetsTable)
      .where(eq(mediaAssetsTable.id, mediaAssetId))
      .limit(1);
    if (!asset || (asset.thumbnailUrl !== failedUrl && asset.displayUrl !== failedUrl)) {
      return res.status(409).json({ error: "Reported URL is not the saved meal's current image" });
    }

    const objectStorage = new ObjectStorageService();
    const probe = async (url: string): Promise<DeliveryProbe> => {
      const objectPath = publicObjectPathFromUrl(url);
      if (!objectPath) return "missing";
      try {
        return (await objectStorage.resolvePublicObjectPath(objectPath)) ? "available" : "missing";
      } catch (error) {
        if (error instanceof StorageUnavailableError) return "unavailable";
        console.error("[image-delivery-recovery] Object Storage probe failed:", error);
        return "unavailable";
      }
    };

    try {
      const failedProbe = await probe(failedUrl);
      if (failedProbe !== "missing") {
        const decision = decideImageDeliveryRecovery({ failedUrl, failedProbe });
        return res.json({ ...decision, retryAfterMs: 1_000 });
      }

      // Historical Favorites saves sometimes wrapped a thumbnail in another
      // asset record. Recover surviving variants only from records sharing this
      // exact owned image URL, never by dish name or a similar recipe.
      const sameImageAssets = await db.select({
        thumbnailUrl: mediaAssetsTable.thumbnailUrl,
        displayUrl: mediaAssetsTable.displayUrl,
        originalObjectKey: mediaAssetsTable.originalObjectKey,
      }).from(mediaAssetsTable).where(and(
        eq(mediaAssetsTable.status, "ready"),
        or(eq(mediaAssetsTable.thumbnailUrl, failedUrl), eq(mediaAssetsTable.displayUrl, failedUrl)),
      )).limit(5);
      const candidates = [...new Set([
        asset.thumbnailUrl,
        asset.displayUrl,
        publicObjectUrlForKey(failedUrl, asset.originalObjectKey),
        ...sameImageAssets.flatMap(related => [
          related.thumbnailUrl, related.displayUrl,
          publicObjectUrlForKey(failedUrl, related.originalObjectKey),
        ]),
      ].filter((url): url is string => Boolean(url && url !== failedUrl)))];

      let alternate: { url: string; probe: DeliveryProbe } | null = null;
      for (const candidate of candidates) {
        const candidateProbe = await probe(candidate);
        alternate = { url: candidate, probe: candidateProbe };
        if (candidateProbe !== "missing") break;
      }

      const decision = decideImageDeliveryRecovery({ failedUrl, failedProbe, alternate });
      // This result belongs to this viewer and runtime only. A temporary miss,
      // another runtime's bucket, or an alternate variant must never rewrite
      // shared lifecycle state or the meal's original image references.

      console.log(JSON.stringify({
        event: "meal_image_delivery_recovery",
        outcome: decision.status,
        reason: decision.status === "unavailable" ? decision.reason : undefined,
        hadAlternate: Boolean(alternate),
      }));
      return res.json({ ...decision, retryAfterMs: decision.status === "retry" ? 1_000 : undefined });
    } catch (error) {
      console.error("[image-delivery-recovery] Failed to evaluate image delivery:", error);
      // A diagnostic endpoint must never turn a broken image into a retry loop.
      return res.status(503).json({ error: "Image recovery check temporarily unavailable", retryable: true });
    }
  });

  // ⚡ PRIORITY ROUTE: Classic Builder - MUST BE FIRST before any middleware
  app.post("/api/meal-plan/generate", requireAuth, async (req, res) => {
    try {
      const body = req.body ?? {};
      const result = await generateCanonicalWeeklyMealPlan({
        userId: getAuthUserId(req),
        weeks: body.weeks,
        mealsPerDay: body.mealsPerDay,
        snacksPerDay: body.snacksPerDay,
        targets: body.targets,
        dietOverride: typeof body.diet === "string" ? body.diet : undefined,
        correlationId: (req as any).id,
      });
      return res.json(result);
    } catch (error) {
      const typed = error instanceof WeeklyMealGenerationError ? error : null;
      return res.status(typed?.status ?? (error as any)?.status ?? 500)
        .json({ error: typed?.code ?? "WEEKLY_MEAL_GENERATION_FAILED" });
    }
  });

  // Load studio membership for all API routes (non-blocking - just attaches membership info to req)
  app.use("/api", loadStudioMembership);

  // Household profiles (Family plan feature)
  const householdRouter = (await import("./routes/household")).default;
  app.use("/api/household", householdRouter);

  // Mount auth session and alcohol log
  app.use("/api/ios", iosVerifyRouter);
  const { billingSafeguardsRouter, initializeBillingSafeguardMonitor } = await import("./routes/billingSafeguards");
  app.use("/api/admin/billing-safety", billingSafeguardsRouter);
  initializeBillingSafeguardMonitor();
  app.use("/api/stripe", stripeCheckoutRouter);
  const { BILLING_CHECKOUT_IMPLEMENTATION_VERSION } = await import("./services/billingSafeguards/runtime");
  const { BILLING_CANCELLATION_IMPLEMENTATION_VERSION } = await import("./services/subscriptionService");
  app.locals.billingSafetyHandlers = {
    checkout: BILLING_CHECKOUT_IMPLEMENTATION_VERSION,
    cancellation: BILLING_CANCELLATION_IMPLEMENTATION_VERSION,
  };
  app.use("/api/stripe/studio", studioStripeRouter);
  app.use("/api/stripe", stripeRouter);

  app.use(authSessionRouter);
  app.use("/api/professional-onboarding", professionalOnboardingRouter);
  app.use("/api/admin/professional-requests", professionalIdentityReviewRouter);
  app.use("/api/auth/mfa", mfaRoutes);
  app.use(alcoholLogRouter);
  app.use('/api/vitals/bp', vitalsBpRouter);
  app.use('/api', proteinTargetsRouter);
  app.use('/api/certifications', certificationRouter);
  app.use('/api/admin/certifications', adminCertRouter);
  app.use('/api/academy', academyRouter);
  app.use('/api/lms', lmsRouter);
  app.use('/api/affiliate', affiliateRouter);
  // Meal sharing — POST /api/meals/share (auth) + GET /api/share/:token (public)
  app.use('/api/meals', mealSharesRouter);
  app.use('/api/share', mealSharesRouter);
  // ProCare invite — GET is public (invite preview), POST requires auth (per-route)
  // Must be mounted BEFORE any app.use("/api", requireAuth, ...) catch-all handlers
  app.use('/api/procare-invite', procareInviteRoutes);
  app.use('/api/partner', partnerRouter);
  app.use('/api/promotions', promotionRouter);
  app.post('/api/webhooks/rewardful', handleRewardfulWebhook);
  app.use('/api/white-label', whiteLabelRouter);
  // Business administration is privileged even for users whose system role is
  // "client"; requireMfa derives active owner/admin authority from the DB.
  app.use('/api/business', requireAuth, requireMfa, businessRouter);

  // Partner Center — referral tools, monthly campaigns, messaging guidelines
  const marketingCenterRouter = (await import('./routes/marketingCenterRoutes')).default;
  app.use('/api/marketing-center', marketingCenterRouter);

  // Dev-only: seed certification / affiliate state without taking the test
  if (process.env.NODE_ENV !== "production") {
    const { default: devSeedRouter } = await import('./routes/devSeedRoutes');
    app.use('/api/dev', devSeedRouter);
    console.log("[Dev] 🧪 Seed routes mounted at /api/dev");
  }
  app.use('/api', cookingRouter);
  app.use('/api', mealImagesRouter);
  // Deleted: diabeticHubRouter route
  app.use('/api', onboardingProgressRoutes);
  app.use('/api', mealFinderRouter);

  // Register admin SQL routes (one-time use)
  registerAdminSql(app);

  app.get("/api/elevenlabs-config", async (req, res) => {
    try {
      const hasKey = !!process.env.ELEVENLABS_API_KEY;
      const voiceId = process.env.ELEVENLABS_VOICE_ID || "ErXwobaYiN019PkySvjV";
      res.json({ 
        hasKey,
        voiceId
      });
    } catch (error) {
      console.error("Error fetching ElevenLabs config:", error);
      res.status(500).json({ error: "Failed to fetch config" });
    }
  });

  // ElevenLabs TTS proxy endpoint - Coach Idrise Voice Clone
  app.post("/api/tts", requireAuth, requireLegacyNarration, async (req, res) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) {
        console.warn("⚠️ ElevenLabs API key not configured");
        return res.status(500).json({ error: "ElevenLabs API key not configured" });
      }

      // Use custom voice ID from environment, fallback to default
      const voiceId = process.env.ELEVENLABS_VOICE_ID || "ErXwobaYiN019PkySvjV";
      const { text } = req.body;
      if (!text) {
        return res.status(400).json({ error: "Text is required" });
      }

      console.log(`🎤 Generating TTS with Coach Idrise voice for: "${text.substring(0, 50)}..."`);
      console.log(`🎤 Using voice ID: ${voiceId}, API key length: ${apiKey.length}`);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream`, {
        method: 'POST',
        headers: {
          'Accept': 'audio/mpeg',
          'Content-Type': 'application/json',
          'xi-api-key': apiKey
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_turbo_v2",
          voice_settings: {
            stability: 0.30,
            similarity_boost: 0.90,
            style: 0.40,
            use_speaker_boost: true
          }
        }),
        signal: controller.signal
      });

      clearTimeout(timeout);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ ElevenLabs API error: ${response.status} - ${errorText}`);
        return res.status(response.status).json({ error: "ElevenLabs TTS generation failed" });
      }

      // Stream the audio response back to client
      res.setHeader('Content-Type', 'audio/mpeg');
      if (response.body) {
        const reader = response.body.getReader();
        const stream = new ReadableStream({
          async start(controller) {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              controller.enqueue(value);
            }
            controller.close();
          }
        });
        // @ts-ignore - Node.js stream compatibility
        for await (const chunk of stream) {
          res.write(chunk);
        }
        res.end();
      }

    } catch (error) {
      console.error("TTS generation error:", error);
      res.status(500).json({ error: "Failed to generate speech" });
    }
  });

  // Holiday Feast Family Recipes endpoint
  app.post("/api/holiday-feast/family-recipes", async (req, res) => {
    try {
      const { holidayCode, name, servings, ingredients, instructions, photo_url } = req.body;

      if (!holidayCode || !name || !servings || !ingredients || !instructions) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      // For now, just log the recipe and return success
      console.log("🍽️ Family Recipe Saved:", {
        holidayCode,
        name,
        servings,
        ingredients,
        instructions,
        photo_url
      });

      res.json({ 
        success: true, 
        message: "Family recipe saved successfully!",
        recipe: { holidayCode, name, servings, ingredients, instructions, photo_url }
      });
    } catch (error) {
      console.error("Error saving family recipe:", error);
      res.status(500).json({ error: "Failed to save family recipe" });
    }
  });

  // Simple inline middleware for backward compatibility
  const normalizeFridgeRescue = (req: any, _res: any, next: any) => {
    if (!req.body?.fridgeItems && Array.isArray(req.body?.ingredients)) {
      req.body.fridgeItems = req.body.ingredients;
      req.body._aliasUsed = "ingredients";
    }
    next();
  };

  // Simple inline feature protection for alpha testing (bypasses all restrictions)
  const requireFeature = (featureKey: string) => (req: any, _res: any, next: any) => {
    // During alpha testing, allow all users
    next();
  };

  // Non-middleware version for use inside route handlers
  const checkFeatureAccess = (_featureKey: string, _req: any): { allowed: boolean; reason?: string } => {
    // During alpha testing, allow all users
    return { allowed: true };
  };

  // 🔒 LOCKED: Deterministic Fridge Rescue Engine - DO NOT MODIFY
  // User confirmed this new system works perfectly - keep it locked!
  app.use("/api", fridgeRescueRouter);
  app.use("/api", inspirationRouter);
  app.use("/api/grocery-coach", requireAuth, requireProAccess, groceryCoachRouter);
  app.use("/api/meal-refinement", requireAuth, requireActiveAccess, mealRefinementRouter);

  // Universal Meal Refinement — stateless freeform endpoint (Grocery Coach + others)
  const { default: refinementRouter } = await import("./routes/refinement");
  app.use("/api/refinement", requireAuth, requireActiveAccess, refinementRouter);
  // Trial status + admin grant (no requireActiveAccess — trial status is needed even on free/expired)
  app.use("/api/trial", trialRouter);
  app.use("/api/saved-groceries", requireAuth, savedGroceriesRouter);
  app.use("/api/pregnancy", requireAuth, requireClinicalAccess, pregnancyCoachRouter);
  app.use("/api/coach", coachingEngineRouter);
  app.use("/api/performance", requireAuth, requireClinicalAccess, performanceNutritionRouter);
  app.use("/api/performance", requireAuth, requireClinicalAccess, carbCycleRouter);
  app.use("/api/nutrition-summary", requireAuth, nutritionSummaryRouter);
  app.use("/api/therapeutic", requireAuth, requireStrictClinicalAccess, therapeuticSetupRouter);

  // REMOVED: Duplicate route moved to top priority position

  // Profile endpoint for alpha testing
  app.get("/api/profile", async (req, res) => {
    // Return demo profile for alpha testing
    res.json({
      id: "00000000-0000-0000-0000-000000000001",
      name: "Demo User",
      email: "demo@example.com",
      preferences: {},
      targets: { calories: 2000, protein: 140 }
    });
  });

  // Simplified users endpoint for Plan Builder
  app.get("/api/users/1", async (req, res) => {
    // Return demo user for alpha testing
    res.json({
      id: 1,
      name: "Demo User",
      email: "demo@example.com",
      preferences: {},
      targets: { calories: 2000, protein: 140 }
    });
  });

  /* 🗑️ OLD: Flaky AI-based generator - REPLACED with deterministic engine
  app.post("/api/fridge-rescue-generator", requireFeature("FRIDGE_RESCUE"), normalizeFridgeRescue, async (req, res) => {
    try {
      console.log("🥕 Fridge Rescue generator route hit - generating 3 meals");

      const { fridgeItems, userId = "demo-user", servings = 4, count = 3, _aliasUsed } = req.body;

      if (!fridgeItems || !Array.isArray(fridgeItems)) {
        return res.status(400).json({ 
          error: "fridgeItems is required and must be an array"
        });
      }

      console.log("[FridgeRescue] using generator, items:", fridgeItems.length, "count:", count);

      // Generate multiple meals with proper macros and amounts
      const meals = await generateFridgeRescueMeals({ fridgeItems, user: { healthConditions: [] } });

      console.log("🎉 Fridge rescue meals generated:", meals.length, "meals");
      res.json({ meals }); // Always return { meals: [...] }
    } catch (error: any) {
      console.error("❌ Fridge rescue error:", error);
      res.status(500).json({ error: error.message || "Failed to generate fridge rescue meals" });
    }
  });
  */

  /* 🗑️ REMOVED: Original fridge rescue generator - replaced by unified pipeline */

  // -- UNIFIED MEAL GENERATION ENDPOINT --
  // Single canonical endpoint for ALL meal generation (AI Meal Creator, AI Premades, Fridge Rescue)
  // Guarantees: consistent response format, fallback images, error handling
  app.post("/api/meals/generate", requireAuth, requireEssentialAccess, async (req, res) => {
    console.log("🔄 Unified meal generation endpoint hit");
    const startTime = Date.now();
    let humanFoodRequestScope: import("./services/humanFoodContext/requestScope").HumanFoodRequestScope | undefined;
    
    try {
      let {
        type = 'craving',
        mealType = 'lunch',
        input,
        userId,
        macroTargets,
        count = 1,
        dietType,
        dietPhase,
        remainingMacros,
        builderMode,
        starchContext,
        diversityContext,
        nutritionStrategy: bodyNutritionStrategy,
        safetyMode,
        overrideToken,
        strictMode,
        skipImage,
        explicitOverride,
        userDietOverride,
        performanceSessionContext,
        generationContext,
        dietOverride,
        servings: reqServings = 1,
        advisoryOverrideToken,
        governanceOverrideToken,
        actionRequest: _actionRequest,
        authorizationAction: _authorizationAction,
        householdProfileId,
        mpmAuthorityToken,
        mpmConceptId,
        mpmGeneration,
      } = req.body;

      // When user chose "Continue Anyway" on the diet guard, inject a soft coaching override
      // so the AI includes the requested ingredient while keeping everything else diet-aligned
      let effectiveInput = userDietOverride === true && input && typeof input === 'string'
        ? `${input} [USER DIET SOFT OVERRIDE: The user has explicitly chosen to include this food despite their dietary preference. You MUST include the specifically requested ingredient exactly as requested. If it is a starchy food (potato, rice, bread, pasta), serve it as a controlled side portion (no more than ½ cup or 4 oz) — not the main base of the meal. Adjust all surrounding ingredients to maintain as much dietary alignment as possible. Do NOT add any additional high-carb or conflicting foods beyond what the user explicitly requested.]`
        : input;
      let effectiveGenerationContext = generationContext;
      let requestedDateISO =
        typeof (starchContext as any)?.dateISO === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test((starchContext as any).dateISO)
          ? (starchContext as any).dateISO
          : undefined;
      // Note: Carb cycle hard constraints are injected via the UserProtocolEnvelope
      // (loadUserProtocolEnvelope → carbCycleContext → enforceBeforeGenerate) — no
      // direct input-string mutation needed here.

      // authUserId is always the authenticated session — the physician when
      // delegating, the regular user otherwise. It is the audit/actor principal.
      const authUserId = String((req as AuthenticatedRequest).authUser.id);

      // ── ProCare physician-for-client delegation (early auth) ─────────────────
      // When a physician sends proClientId in the body, establish the workspace
      // client BEFORE effectiveUserId is set so ALL downstream lookups (allergy
      // enforcement, clinical protocol, profile, and budget) use the client's
      // context — not the physician's. The physician remains the actor principal.
      //
      // Authorization order:
      //   1. Org isolation (assertSameOrg inside verifyPhysicianClientAccess) —
      //      cross-org access throws OrgIsolationError → 403 before any DB read.
      //   2. Care-team relationship — active clientLink OR studio membership.
      //   Unauthorized proClientId returns 403; missing proClientId is a no-op.
      let delegatedClientId: string | undefined;
      {
        const { proClientId: bodyProClientId } = req.body as { proClientId?: string };
        if (bodyProClientId && typeof bodyProClientId === "string") {
          const { verifyPhysicianClientAccess } = await import("./services/procareAccessService");
          const { handleOrgIsolationError } = await import("./lib/orgIsolation");
          try {
            const hasAccess = await verifyPhysicianClientAccess(authUserId, bodyProClientId);
            if (!hasAccess) {
              return res.status(403).json({
                success: false,
                error: "Not authorized to generate meals for this client.",
                source: "access_denied",
              });
            }
            delegatedClientId = bodyProClientId;
          } catch (err) {
            const handled = handleOrgIsolationError(err, res);
            if (!handled) {
              // Not an org-isolation error — fail closed rather than leaving the
              // request unresolved (handleOrgIsolationError returns false and sends
              // no response for unrecognized errors).
              return res.status(503).json({
                success: false,
                error: "Authorization check failed. Please try again.",
                source: "auth_error",
              });
            }
            return;
          }
        }
      }

      // effectiveUserId: the verified workspace client when a physician delegates
      // (access gate checked above via verifyPhysicianClientAccess); otherwise the
      // authenticated session user for ALL builder types.
      // Body userId is NEVER used for profile/protocol/GLP-1 resolution — any
      // caller that submits another user's ID receives a meal generated for the
      // caller's own identity, preventing IDOR on PHI-adjacent health data.
      const effectiveUserId: string = delegatedClientId ?? authUserId;
      let householdSubjectId: string | null = null;
      if (typeof householdProfileId === "string" && householdProfileId) {
        if (delegatedClientId) {
          return res.status(400).json({ success: false, error: "Choose either a client or a household profile, not both." });
        }
        const [owner] = await db
          .select({ activeHouseholdProfileId: users.activeHouseholdProfileId })
          .from(users)
          .where(eq(users.id, authUserId))
          .limit(1);
        const [profile] = await db
          .select({ id: householdProfiles.id })
          .from(householdProfiles)
          .where(and(
            eq(householdProfiles.id, householdProfileId),
            eq(householdProfiles.ownerUserId, authUserId),
          ))
          .limit(1);
        if (!owner || owner.activeHouseholdProfileId !== householdProfileId || !profile) {
          return res.status(403).json({ success: false, error: "That household food profile is not active." });
        }
        householdSubjectId = profile.id;
      }
      let verifiedPerformanceAuthority: import("./services/myPerfectMenu/performanceAuthorityToken").PerformanceAuthorityTokenPayload | null = null;
      if (mpmGeneration === true || mpmAuthorityToken !== undefined || mpmConceptId !== undefined) {
        if (mpmGeneration !== true || typeof mpmConceptId !== "string" || typeof mpmAuthorityToken !== "string") {
          return res.status(400).json({ success: false, error: "Performance menu authority is incomplete." });
        }
        const { verifyPerformanceAuthorityToken } = await import("./services/myPerfectMenu/performanceAuthorityToken");
        verifiedPerformanceAuthority = verifyPerformanceAuthorityToken(mpmAuthorityToken, {
          actorUserId: authUserId,
          subjectUserId: householdSubjectId ?? effectiveUserId,
          conceptId: mpmConceptId,
        });
        if (!verifiedPerformanceAuthority) {
          return res.status(409).json({ success: false, error: "Performance menu authority expired or invalid.", code: "PERFORMANCE_AUTHORITY_INVALID" });
        }
        requestedDateISO = verifiedPerformanceAuthority.destinationDate;
        // MPM Performance generation is entirely token-derived. Ignore caller
        // text and slot so a stale or forged request cannot change the concept
        // or the date-specific Performance context.
        input = [
          verifiedPerformanceAuthority.concept.title,
          verifiedPerformanceAuthority.concept.description,
          verifiedPerformanceAuthority.concept.signature
            ? `Signature: ${verifiedPerformanceAuthority.concept.signature}`
            : "",
          verifiedPerformanceAuthority.concept.primaryIngredients?.length
            ? `Ingredients: ${verifiedPerformanceAuthority.concept.primaryIngredients.join(", ")}`
            : "",
        ].filter(Boolean).join(". ");
        effectiveInput = input;
        effectiveGenerationContext = [
          "My Perfect Menu Performance selection. Preserve the signed dish and cuisine identity.",
          `Signed concept: ${verifiedPerformanceAuthority.concept.title}`,
          ...(developmentMenuOccasionEnabled() ? [
            `Original intended eating occasion: ${verifiedPerformanceAuthority.concept.ideaType}. Destination is placement only, never permission to change this dish.`,
            verifiedPerformanceAuthority.concept.snackType
              ? `Selected snack family: ${verifiedPerformanceAuthority.concept.snackType}. Preserve it; never replace a dessert with a savory meal.`
              : "",
            `Signed food identity: ${JSON.stringify(verifiedPerformanceAuthority.concept.foodIdentity ?? null)}`,
            `Signed culinary structure: ${JSON.stringify(verifiedPerformanceAuthority.concept.culinaryIdentity ?? null)}`,
          ] : []),
          `Destination: ${verifiedPerformanceAuthority.destinationDate} · ${verifiedPerformanceAuthority.mealSlot}`,
        ].join("\n");
        mealType = menuCompletionMealType(
          verifiedPerformanceAuthority.concept.ideaType,
          verifiedPerformanceAuthority.mealSlot,
          developmentMenuOccasionEnabled(),
        );
        dietType = "performance";
        builderMode = "hybrid";
      }
      let humanFoodContext: import("@shared/humanFoodContext").HumanFoodContext | null = null;
      let humanFoodExecutionState: import("./services/humanFoodContext/requestExecutionState").HumanFoodRequestExecutionState | undefined;
      const stage2dHumanFoodTypes = new Set(["create-with-chef", "snack-creator", "premade", "craving"]);
      if (stage2dHumanFoodTypes.has(type)) {
        const { createHumanFoodRequestScope } = await import("./services/humanFoodContext/requestScope");
        const { buildCreatorHumanFoodPrompt } = await import("./services/humanFoodContext/adapters");
        const { resolveRequestDietOverride } = await import("./services/humanFoodContext/requestDiet");
        // Bind acknowledgements to the actual request this endpoint executes;
        // do not trust a body-supplied action label.
        const canonicalActionRequest = typeof input === "string"
          ? input.trim()
          : Array.isArray(input)
            ? input.join(", ").trim()
            : "";
        const canonicalAdvisoryToken = typeof advisoryOverrideToken === "string"
          ? advisoryOverrideToken
          : typeof governanceOverrideToken === "string"
            ? governanceOverrideToken
            : null;
        humanFoodRequestScope = createHumanFoodRequestScope({
          actorUserId: authUserId,
          subjectUserId: householdSubjectId ?? effectiveUserId,
          creator: "recipe_maker",
          executionContext: "meal_planning",
          correlationId: (req as any).id,
          dateISO: requestedDateISO,
          // General Nutrition is routing identity, not permission to replace
          // the subject's saved diet. Explicit food-action overrides still apply.
          dietOverride: resolveRequestDietOverride(dietOverride,
            dietType === "general-nutrition" ? null : dietType),
          cuisine: typeof req.body.cultureOverride === "string" ? req.body.cultureOverride : null,
          cuisineIntensity: typeof req.body.cuisineIntensity === "string" ? req.body.cuisineIntensity : null,
          actionRequest: canonicalActionRequest,
          authorizationAction: "recipe_maker",
          advisoryOverrideToken: canonicalAdvisoryToken,
        });
        humanFoodContext = await humanFoodRequestScope.resolve();
        if (householdSubjectId) {
          // Account-only daily state, glucose logs, and learned behavior belong
          // to the owner account. They must never leak into an explicit household
          // subject. Profile-owned safety, diet, cuisine, palate, and enjoyment
          // remain available through the canonical context.
          humanFoodContext = Object.freeze({
            ...humanFoodContext,
            nutrition: null,
            diabetesFoodPreferences: null,
            behavior: null,
          });
        }
        humanFoodExecutionState = humanFoodRequestScope.executionState;
        if (humanFoodContext.status === "review_required" || humanFoodContext.status === "blocked") {
          return res.status(409).json({
            success: false,
            code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
            status: humanFoodContext.status,
            message: humanFoodContext.notices[0] || "Required food context could not be resolved safely.",
          });
        }
        const contextBlock = buildCreatorHumanFoodPrompt("recipe_maker", humanFoodContext, undefined, {
          ordinaryFatAsGuidance: type === "create-with-chef",
        });
        // `generationContext` was destructured before HFC resolution. Updating only
        // req.body here left the local value stale, so the unified generator never
        // received the canonical block. Keep the local value authoritative because
        // it is what generationRequest passes to Create With Chef and Snack Creator.
        effectiveGenerationContext = [effectiveGenerationContext, contextBlock]
          .filter(Boolean)
          .join("\n\n");
        req.body.generationContext = effectiveGenerationContext;
      }

      // 🚨 ENFORCEMENT GATEWAY: Pre-generation — Tier 1 (allergy) + Tier 2 (religious)
      // Uses effectiveUserId — never the untrusted body userId — so a tampered ID
      // cannot bypass the authenticated user's allergy/religious constraints.
      //
      // Request-scoped allergen override: populated ONLY from the enforcement
      // result after the override token has been validated, one-time claimed,
      // and audited by enforceSafetyProfile inside runEnforcement. Never
      // pre-populated from an unclaimed token — a valid token whose request
      // triggers no allergy conflict is not consumed and must NOT suppress
      // post-generation scanning.
      let _unifiedOverriddenAllergens: string[] = [];
      if (!householdSubjectId && effectiveUserId && input) {
        const inputText = Array.isArray(input) ? input.join(' ') : input;
        const enforcement = await runEnforcement({
          userId: effectiveUserId,
          builderType: type || "create_dish",
          phase: "pre_generation",
          inputText,
          safetyIntent: Array.isArray(input)
            ? { kind: "food_intent", requestedDish: "", explicitIngredients: input }
            : { kind: "food_intent", requestedDish: inputText },
          safetyMode: safetyMode || "STRICT",
          overrideToken,
        });
        const routeResponse = toRouteResponse(enforcement);
        if (routeResponse.blocked || routeResponse.reviewRequired) {
          return res.status(400).json({ source: 'error', ...routeResponse.errorPayload });
        }
        // Sole authorization source: the enforcement result exposes the
        // allergen only after the token was validated, one-time claimed,
        // and audited.
        if (enforcement.overriddenAllergen) {
          _unifiedOverriddenAllergens = [enforcement.overriddenAllergen];
          console.log(`[AllergyOverride] Request-scoped override active on /api/meals/generate \u2014 allergen: ${enforcement.overriddenAllergen}, user: ${effectiveUserId}`);
        }
      }

      if (type === 'fridge-rescue') {
        const authUser = (req as any).user;
        if (!authUser?.id) {
          return res.status(401).json({ success: false, error: "Authentication required for Fridge Rescue", source: 'error' });
        }
        const quotaCheck = await checkAndIncrementQuota(authUser.id, AiFeature.FRIDGE_RESCUE);
        if (!quotaCheck.allowed) {
          return res.status(429).json({
            success: false,
            error: "You've used today's Fridge Rescue. Upgrade to generate unlimited meals anytime.",
            limitCode: quotaCheck.limitCode,
            resetAt: quotaCheck.resetAt,
            remaining: quotaCheck.remaining,
            limit: quotaCheck.limit,
            source: 'error',
          });
        }
      }

      // Validate input
      if (!input) {
        return res.status(400).json({ 
          success: false, 
          error: "input is required (craving text or ingredients array)" 
        });
      }

      // Validate input is array for fridge-rescue/premade
      if ((type === 'fridge-rescue' || type === 'premade') && typeof input === 'string') {
        // Convert comma-separated string to array
        const inputArray = input.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (inputArray.length === 0) {
          return res.status(400).json({
            success: false,
            error: "At least one ingredient is required",
            source: 'error'
          });
        }
      }

      // Import unified pipeline and metrics
      const { generateMealUnified } = await import("./services/unifiedMealPipeline");
      const { recordGeneration } = await import("./services/aiHealthMetrics");

      // Auto-enrich nutritionStrategy from user profile if not explicitly provided
      // Skip entirely when strictMode is on — no veg targets should be injected
      let nutritionStrategy = bodyNutritionStrategy ?? null;
      if (!householdSubjectId && !strictMode && !nutritionStrategy && effectiveUserId && type === 'create-with-chef') {
        try {
          const { db } = await import("./db");
          const { users } = await import("../shared/schema");
          const { eq } = await import("drizzle-orm");
          const [macroUser] = await db.select({
            dailyStarchyCarbsTarget: users.dailyStarchyCarbsTarget,
            dailyFibrousCarbsTarget: users.dailyFibrousCarbsTarget,
            macroCutIntensity: users.macroCutIntensity,
            macroCutStyle: users.macroCutStyle,
            macroCycleMode: users.macroCycleMode,
            macroCycleDayType: users.macroCycleDayType,
            macroMealsPerDay: users.macroMealsPerDay,
            carbCycleState: users.carbCycleState,
          }).from(users).where(eq(users.id, effectiveUserId)).limit(1);
          if (macroUser) {
            // If a starch response protocol is active, override the user's saved starch target
            // with the protocol's allocation. This feeds the carb cycle directly into
            // buildVegetableStrategy() so meal generation enforces the starch limit structurally.
            const rawCcs = macroUser.carbCycleState as any;
            const ccsActive = rawCcs?.phase === "low_carb" || rawCcs?.phase === "refeed";
            const starchyG = ccsActive
              ? (rawCcs.carbTargetG ?? macroUser.dailyStarchyCarbsTarget ?? null)
              : (macroUser.dailyStarchyCarbsTarget ?? null);
            const fibrousG = macroUser.dailyFibrousCarbsTarget ?? null;
            const mpdVal = macroUser.macroMealsPerDay ?? 4;
            // Only inject strategy if the user has saved macro targets
            if (starchyG !== null || fibrousG !== null) {
              const cupsPerMeal = starchyG === 0 ? 6 : starchyG !== null && starchyG < 30 ? 5 : fibrousG !== null && fibrousG > 100 ? 4 : 3;
              nutritionStrategy = {
                cutIntensity: macroUser.macroCutIntensity ?? 'standard',
                cutStyle: macroUser.macroCutStyle ?? undefined,
                cycleMode: macroUser.macroCycleMode ?? 'none',
                cycleDayType: macroUser.macroCycleDayType ?? undefined,
                starchyCarbs_g: starchyG ?? undefined,
                fibrousCarbs_g: fibrousG ?? undefined,
                mealsPerDay: mpdVal,
                vegetableCupsPerMeal: cupsPerMeal,
                vegetableCupsPerDay: mpdVal * cupsPerMeal,
              };
              console.log(`🥦 [VegStrategy] Auto-enriched from profile: starchy=${starchyG}g, fibrous=${fibrousG}g, cups/meal=${cupsPerMeal}`);
            }
          }
        } catch (err) {
          console.warn('[VegStrategy] Could not auto-enrich nutritionStrategy:', err);
        }
      }

      // ── Server-side per-meal budget enforcement ───────────────────────────────
      // Budget is resolved for the AUTHENTICATED user by default. The body
      // userId is deliberately NOT used — it is untrusted.
      //
      // ProCare physician-for-client delegation:
      //   When a physician sends proClientId in the body, the server verifies the
      //   active care-team relationship (clientLink or studio membership) and — if
      //   authorized — resolves the budget against the CLIENT's DailyNutritionState,
      //   not the physician's. Unauthorized proClientId values return HTTP 403.
      //   The proClientId field must come from a trusted UI context; it is still
      //   validated server-side via verifyPhysicianClientAccess before use.
      //
      // Fail-closed contract: if resolution fails for any reason, this handler
      // returns HTTP 503 rather than honoring client-supplied remainingMacros.
      //
      // Create mutable shadow variables so the const-destructured body values
      // can be overridden without a TypeScript "cannot reassign const" error.
      let effectiveRemainingMacros: typeof remainingMacros = remainingMacros;
      let effectiveStarchContext: typeof starchContext = starchContext;
      // Populated inside the budget-resolver try block; consulted by the
      // post-gen clinical ceiling gate below.
      let budgetGenerationContext: string = "standard";

      if (!householdSubjectId) {
        // delegatedClientId is set above when a physician has authorized access to a
        // client. When set, budget resolves against the client's DailyNutritionState.
        const budgetUserId = delegatedClientId ?? authUserId;
        // Prefer the date embedded in the starchContext (builder's active day);
        // fall back to today in UTC when it is absent.
        const budgetDateISO: string = requestedDateISO
          ?? new Date().toISOString().split("T")[0];

        try {
          const { resolveChefBudget } = await import("./services/chefBudgetService");
          const chefBudget = await resolveChefBudget(
            budgetUserId,
            budgetDateISO,
            typeof generationContext === "string" ? generationContext : undefined,
          );

          // Override client-supplied remainingMacros for ALL builder types.
          // Clinical ceilings (diabetic 35g carb cap, GLP-1 fat ceiling) are
          // computed in resolveChefBudget and must apply universally — not just
          // for Create-with-Chef. Trusting client-supplied macros for direct
          // builders would allow them to bypass these clinical constraints.
          effectiveRemainingMacros = chefBudget.remainingMacros;

          // Hoist generation context for post-gen clinical ceiling gate (below).
          // Gating on generationContext (not clinicalNotes) ensures the gate fires
          // even when remaining macros are already below the nominal ceiling and no
          // clamp note was emitted.
          budgetGenerationContext = chefBudget.generationContext;

          // Replace starch fields with server-authoritative values for ALL types.
          // This propagates partial-slot usage (e.g. one of two starch slots already
          // used) and ensures the hard starch gate in generateMealUnified has the
          // correct ceiling to enforce post-generation, regardless of builder type.
          // When slots are exhausted: also set isZeroStarchDay + forceFiberBased to
          // close all bypass paths (client forceStarch:true, starchy description auto-detect).
          effectiveStarchContext = {
            ...(effectiveStarchContext as object ?? {}),
            starchMealsAllowed:          chefBudget.starchMealsRemaining,
            starchyCarbsRemaining:       chefBudget.starchyCarbsRemaining,
            gramsPerRemainingStarchMeal: chefBudget.gramsPerRemainingStarchMeal,
            ...(chefBudget.starchAllowed ? {} : {
              isZeroStarchDay: true,
              forceStarch:     false,
              forceFiberBased: true,
            }),
          };

          console.log(
            `🥗 [BudgetResolver] type=${type} authUserId=${authUserId} date=${budgetDateISO} ` +
            `starch=${chefBudget.starchAllowed} gramsPerMeal=${chefBudget.gramsPerRemainingStarchMeal ?? 'n/a'}`,
          );
        } catch (err) {
          // Daily planning guidance is optional. Never trust client budget values
          // when its source is unavailable; independent safety still resolves below.
          console.warn("[BudgetResolver] Planning guidance unavailable:", err);
          effectiveRemainingMacros = undefined;
          effectiveStarchContext = undefined;
        }
      }

      // ── Server-side GLP-1 canonical context ───────────────────────────────
      // Always resolve GLP-1 from the authenticated user's profile — never from
      // the client-supplied dietType. Activation detected server-side means a
      // GLP-1 patient using any builder gets the same clinical constraints, not
      // just when they select the GLP-1 builder explicitly.
      //
      // Protocol override priority:
      //   procare / beachbody → competition-specific rules take full precedence
      //   performance / anti-inflammatory / etc. → GLP-1 layers on top (override)
      //   null / undefined / 'general-nutrition' → GLP-1 replaces as effectiveDietType
      let serverGlp1Targets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | undefined;
      // effectiveDietType starts as the client-supplied value; may be overridden
      // to 'glp1' when the server detects the user is on GLP-1 medication.
      let effectiveDietType: typeof dietType = dietType;
      if (verifiedPerformanceAuthority) {
        effectiveDietType = "performance";
        builderMode = "hybrid";
      }
      if (!householdSubjectId && effectiveUserId) {
        try {
          const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
          const glp1Ctx = await resolveGLP1GlobalContext(
            effectiveUserId,
            requestedDateISO ?? new Date().toISOString().split("T")[0],
            (mealType === 'breakfast' || mealType === 'lunch' || mealType === 'dinner' || mealType === 'snack')
              ? mealType
              : 'lunch',
          );
          if (glp1Ctx.isActive) {
            serverGlp1Targets = glp1Ctx.resolvedTargets ?? undefined;
            // Override dietType to 'glp1' unless the user is on a clinical protocol
            // (procare) or competition diet (beachbody) whose rules own macro targets.
            // 'diabetic' is intentionally excluded from the override: a diabetic
            // user must keep dietType='diabetic' so the 35g-per-meal carb cap and
            // BGL starch gate remain active. glp1Targets is still passed through
            // to generateMealUnified, so the GLP-1 fat ceiling is enforced via
            // post-gen validateMealForDiet — both constraints apply simultaneously.
            const GLP1_OVERRIDE_BLOCKLIST = new Set(['procare', 'beachbody', 'diabetic']);
            if (!effectiveDietType || !GLP1_OVERRIDE_BLOCKLIST.has(effectiveDietType)) {
              effectiveDietType = 'glp1';
            }
            console.log(
              `💊 [GLP-1] Canonical activation — sources=[${glp1Ctx.activationSources.join(",")}] ` +
              `effectiveDietType=${effectiveDietType}` +
              (serverGlp1Targets
                ? ` [${serverGlp1Targets.resolvedMealCalories}kcal / ` +
                  `${serverGlp1Targets.targetProteinGrams}g prot / ` +
                  `${serverGlp1Targets.maximumToleratedFatGrams}g fat-ceiling ` +
                  `phase:${serverGlp1Targets.treatmentPhase}]`
                : " [baseline targets]"),
            );
          }
        } catch (err) {
          console.warn("[GLP-1] Could not resolve canonical context — falling back:", err);
        }
      }
      if (verifiedPerformanceAuthority) {
        const authority = verifiedPerformanceAuthority.authority;
        effectiveRemainingMacros = {
          calories: authority.nutrition.remaining.calories,
          protein: authority.nutrition.remaining.protein,
          carbs: authority.nutrition.remaining.carbs,
          fat: authority.nutrition.remaining.fat,
        };
        effectiveStarchContext = {
          strategy: "flex",
          dateISO: authority.dateISO,
          starchMealsAllowed: authority.nutrition.remaining.starchMealsRemaining,
          starchyCarbsRemaining: authority.nutrition.remaining.starchyCarbs,
          gramsPerRemainingStarchMeal: authority.nutrition.starch.gramsPerRemainingMeal ?? undefined,
          distributionStrategy: authority.nutrition.starch.distributionStrategy as any,
          isZeroStarchDay: authority.nutrition.starch.isZeroStarchDay,
        };
        // The signed server authority, not the request body, governs the session.
        performanceSessionContext = {
          sessionType: authority.sessionType || "off",
          sessionLabel: authority.sessionLabel || authority.sessionType || "Rest day",
          reasoning: `Server-resolved Performance prescription for ${authority.dateISO} and ${authority.slot}.`,
          starchyCarbs_g: authority.nutrition.targets.starchyCarbs,
          fibrousCarbs_g: authority.nutrition.targets.fibrousCarbs,
        };
      }

      // Numeric glucose provenance is created only for the personal diabetic
      // builder intent, after effectiveUserId has been bound to the verified
      // session or its authorized ProCare patient. Household food-context
      // requests deliberately receive no actor glucose snapshot.
      const diabeticGenerationTypes = new Set(["create-with-chef", "premade", "snack-creator"]);
      let diabetesAttempt: import("./services/diabetesGenerationSnapshot").DiabetesGenerationAttempt | undefined;
      if (
        !householdSubjectId &&
        diabeticGenerationTypes.has(type) &&
        effectiveUserId
      ) {
        try {
          const { loadUserProtocolEnvelope } = await import("./services/protocolEnvelope");
          const diabetesAuthorization = await loadUserProtocolEnvelope(
            effectiveUserId,
            undefined,
            { personalSubject: true },
          );
          if (effectiveDietType === "diabetic" && !diabetesAuthorization?.hasDiabetes) {
            return res.status(403).json({
              success: false,
              error: "Diabetic meal generation is available only for a server-confirmed diabetic profile.",
              source: "diabetes_authorization_error",
            });
          }
          if (diabetesAuthorization?.hasDiabetes) {
            const { resolveDiabetesGenerationAttempt } = await import("./services/diabetesGenerationSnapshot");
            diabetesAttempt = await resolveDiabetesGenerationAttempt(effectiveUserId);
          }
        } catch (error) {
          console.error("[DiabeticGeneration] Failed to resolve the authorized glucose snapshot.");
          return res.status(503).json({
            success: false,
            error: "Your current diabetic meal context could not be verified. No meal was generated; please retry.",
            source: "diabetes_context_error",
          });
        }
      }
      if (effectiveDietType === "diabetic" && !diabetesAttempt && !householdSubjectId) {
        return res.status(403).json({
          success: false,
          error: "Diabetic meal generation is available only for a server-confirmed diabetic profile.",
          source: "diabetes_authorization_error",
        });
      }

      let diabetesProtocolEnvelope: import("./services/protocolEnvelope").UserProtocolEnvelope | undefined;
      if (diabetesAttempt) {
        const { loadUserProtocolEnvelope } = await import("./services/protocolEnvelope");
        diabetesProtocolEnvelope = await loadUserProtocolEnvelope(
          effectiveUserId!,
          undefined,
          { diabetesAttempt, personalSubject: true },
        ) ?? undefined;
        if (!diabetesProtocolEnvelope?.hasDiabetes) {
          return res.status(503).json({
            success: false,
            error: "Your diabetic meal protocol could not be resolved consistently. No meal was generated; please retry.",
            source: "diabetes_context_error",
          });
        }
      }

      let householdProtocolEnvelope: import("./services/protocolEnvelope").UserProtocolEnvelope | undefined;
      if (householdSubjectId) {
        const { loadUserProtocolEnvelope } = await import("./services/protocolEnvelope");
        householdProtocolEnvelope = await loadUserProtocolEnvelope(authUserId, householdSubjectId) ?? undefined;
        if (!householdProtocolEnvelope) {
          return res.status(409).json({
            success: false,
            error: "The active household food profile could not be resolved safely.",
            source: "household_context_error",
          });
        }
      }

      const generationRequest = {
        // Stage 2D callers share context resolution, but Snack Creator keeps its
        // specialized generator. The other legacy types use Create with Chef.
        type:
          type === "snack-creator"
            ? "snack-creator"
            : stage2dHumanFoodTypes.has(type)
              ? "create-with-chef"
              : type,
        mealType,
        input: effectiveInput,
        userId: householdSubjectId ? undefined : effectiveUserId,
        protocolEnvelope: householdProtocolEnvelope ?? diabetesProtocolEnvelope,
        diabetesAttempt,
        // Only this authorized route assigns nutrition-subject scope. Household
        // generation is deliberately detached from the account owner's ID.
        diabetesSubjectScope: householdSubjectId ? ("household" as const) : ("personal" as const),
        // Other legacy creators are mapped onto the Chef implementation above,
        // but this requested-macro handoff belongs only to Create With Chef.
        macroTargets: stage2dHumanFoodTypes.has(type) && type !== "create-with-chef"
          ? undefined
          : macroTargets ?? (type === "create-with-chef" && typeof input === "string"
            ? (await import("./services/requestedMealMacros")).extractRequestedMealMacroTargets(input)
            : undefined),
        count,
        dietType: effectiveDietType,
        dietPhase: dietPhase || undefined,
        remainingMacros: effectiveRemainingMacros || undefined,
        builderMode: builderMode || undefined,
        starchContext: effectiveStarchContext,
        diversityContext: diversityContext || null,
        nutritionStrategy: nutritionStrategy ?? undefined,
        strictMode: strictMode === true,
        skipImage: skipImage === true,
        safetyAlreadyChecked: true,
        explicitOverride: explicitOverride || null,
        performanceSessionContext: performanceSessionContext || undefined,
        generationContext: typeof effectiveGenerationContext === 'string' ? effectiveGenerationContext : undefined,
        glp1Targets: serverGlp1Targets,
        // Server-authoritative clinical context from the budget resolver —
        // activates the clinical adaptation retry path in the generator for
        // profile-confirmed diabetic/GLP-1 users regardless of client dietType.
        clinicalGenerationContext: budgetGenerationContext,
        preferredLanguage: (req as any).authUser?.preferredLanguage,
        correlationId: (req as any).id,
        humanFoodExecutionState,
        chefFoodContext: type === "create-with-chef" ? humanFoodContext ?? undefined : undefined,
        // Temporary diet override — replaces profile diet for one generation.
        // Source priority: explicit dietOverride field > dietType query param.
        // Using dietType as the source means the existing Create a Dish UI (which sends
        // dietType but not dietOverride) automatically benefits from override semantics.
        // Allergies, medical, and procedural rules come from the protocol envelope unchanged.
        dietaryRestrictionsOverride: (() => {
          // Keep the canonical subject diet even if current GLP-1 authority
          // independently changes effectiveDietType. Never turn a Builder name
          // into a replacement for vegan/vegetarian/pescatarian preferences.
          if (dietType === "general-nutrition" && humanFoodContext) {
            return humanFoodContext.diet.effective.length
              ? [...humanFoodContext.diet.effective] : undefined;
          }
          const householdDiet = householdSubjectId
            ? humanFoodContext?.diet.effective.find((value) => typeof value === "string" && value.trim())
            : null;
          const validDietOverride =
            typeof dietOverride === "string" && dietOverride.trim()
              ? dietOverride.trim()
              : null;
          const validEffectiveDietType =
            typeof effectiveDietType === "string" && effectiveDietType.trim()
              ? effectiveDietType
              : null;
          const src = householdDiet ?? validDietOverride ?? validEffectiveDietType;
          if (src) {
            console.log(`🔀 [CHEF] dietaryRestrictionsOverride: ["${src}"] (source: ${dietOverride ? 'dietOverride' : 'dietType'})`);
            return [src];
          }
          return undefined;
        })(),
        servings: Math.max(1, Math.min(10, parseInt(String(reqServings)) || 1)),
        // Allergen(s) authorised by a Safety PIN override. Populated above from the
        // override token before it is consumed by runEnforcement. Causes
        // scanGeneratedOutput to suppress post-gen violations for these allergens
        // (and their derivatives via ALLERGEN_EXPANSION) for this single generation.
        overriddenAllergens: _unifiedOverriddenAllergens.length ? _unifiedOverriddenAllergens : undefined,
        allowRecipePreview: req.body.acceptsRecipePreview === true && type === "create-with-chef" &&
          !householdSubjectId && !req.body.proClientId,
      };
      const result = await generateMealUnified(generationRequest);

      if (result.success && humanFoodContext && !result.chefPersonFedValidated) {
        const { validateHumanFoodResult } = await import("./services/humanFoodContext/validateHumanFoodResult");
        const candidate = result.meal ?? result.meals?.[0];
        const canonicalValidation = validateHumanFoodResult(candidate, humanFoodContext, {
          ordinaryFatAsGuidance: type === "create-with-chef",
        });
        if (!canonicalValidation.valid) {
          console.warn("[UnifiedGeneration] Canonical person-fed validation rejected result", {
            householdSubjectId,
            violations: canonicalValidation.violations,
          });
          return res.status(422).json({
            success: false,
            error: type === "create-with-chef"
              ? (await import("./services/humanFoodContext/chefCandidateValidation"))
                  .describeChefFoodProfileFailure(canonicalValidation.violations, humanFoodContext)
              : "We couldn't create a meal that fits the active food profile. Please try again.",
            source: "human_food_validation",
            violations: canonicalValidation.violations,
          });
        }
      }

      if (!result.success && result.foodProfileViolations?.length) {
        return res.status(422).json({
          ...result,
          code: "FOOD_PROFILE_RECIPE_REJECTED",
          source: "human_food_validation",
        });
      }
      // The pre-image proof is internal, not a client-supplied capability.
      delete result.chefPersonFedValidated;
      const durationMs = Date.now() - startTime;
      recordGeneration('/api/meals/generate', result.source as any, durationMs);

      console.log(`✅ Unified generation complete: source=${result.source}, success=${result.success}`);

      // ── Post-gen clinical ceiling gate ────────────────────────────────────
      // Validates actual generated meal macros against server-resolved clinical
      // ceilings, covering every builder type (snack-creator, craving,
      // fridge-rescue, premade, create-with-chef).
      //
      // Gate context merges budgetGenerationContext (DB-confirmed clinical users)
      // with effectiveDietType (Diabetic Builder users whose DB prescription is
      // not yet flagged "clinical" but who deliberately chose diabetic mode).
      // This mirrors isClinicalAdaptationActive() semantics exactly — both the
      // generator and the gate now agree on what "diabetic active" means.
      //
      // Diabetic carb ceiling: min(remainingMacros.carbs, 35g) — ensures the
      // 35g per-meal hard cap applies even when the budget resolver did not clamp
      // (i.e. when the user's remaining carbs are already above 35g because no
      // clinical ceiling was applied on the budget side for this user).
      //
      // Null / non-finite macro values fail safely for clinical users: unknown
      // nutrition cannot be cleared as safe.
      if (result.success && effectiveRemainingMacros) {
        const { validateClinicalMacros } = await import("./services/clinicalMacroGate");

        // Prefer the DB-confirmed context; fall back to effectiveDietType so
        // Diabetic Builder users are always gated even without a clinical prescription.
        const gateContext: string =
          (budgetGenerationContext && budgetGenerationContext !== "standard")
            ? budgetGenerationContext
            : (effectiveDietType ?? "standard");

        // For diabetic: enforce 35g hard ceiling regardless of remaining budget.
        // computeNextMealBudget only clamps when generationContext === "diabetic"
        // at the DB level; Diabetic Builder users may have a larger remaining carb
        // budget (e.g. 130g) if their prescription isn't DB-flagged as clinical.
        const DIABETIC_HARD_CAB_CAP = 35;
        const isDiabeticGate = gateContext === "diabetic";
        const carbCeiling = DIABETIC_HARD_CAB_CAP;
        // Preserve this independent protocol cap pending clinical review;
        // never tighten it with remaining daily Macro Calculator carbs.
        if (gateContext === "glp1" &&
            (!serverGlp1Targets ||
             !Number.isFinite(serverGlp1Targets.maximumToleratedFatGrams) ||
             serverGlp1Targets.maximumToleratedFatGrams < 0)) {
          return res.status(503).json({
            success: false,
            error: "The active clinical fat restriction could not be resolved safely. Please try again.",
            code: "CLINICAL_FAT_AUTHORITY_UNAVAILABLE",
          });
        }
        const fatCeiling = serverGlp1Targets
          ? serverGlp1Targets.maximumToleratedFatGrams
          : 0; // No GLP-1 authority uses this value; missing active authority fails above.

        const mealsToValidate: any[] = [
          ...(result.meal  ? [result.meal]   : []),
          ...(result.meals ?? []),
        ];

        // ── Filter variety, reject single ───────────────────────────────────
        // For variety generation (result.meals): remove non-compliant options
        // and continue with whatever passes. Only return 422 when every option
        // fails — identical semantics to the GLP-1 post-gen filter path.
        //
        // For single-meal generation (result.meal): a failure means there is
        // nothing compliant to return → 422 immediately.
        const requestedDishRaw =
          typeof effectiveInput === 'string'
            ? effectiveInput.trim()
            : Array.isArray(effectiveInput)
              ? effectiveInput.join(', ').trim()
              : '';
        const dishLabel =
          requestedDishRaw && requestedDishRaw.length <= 60
            ? `"${requestedDishRaw}"`
            : 'this dish';

        if (result.meals && result.meals.length > 0) {
          // Variety path — filter
          const beforeCount = result.meals.length;
          result.meals = result.meals.filter((meal: any) => {
            const gr = validateClinicalMacros(gateContext, carbCeiling, fatCeiling, meal?.carbs, meal?.fat);
            if (gr.passed === false) {
              console.warn(
                `[ClinicalGate] Filtered out "${meal?.name}" — reason=${gr.reason} ` +
                `context=${gateContext} carbCeiling=${carbCeiling} fatCeiling=${fatCeiling} ` +
                `meal.carbs=${meal?.carbs} meal.fat=${meal?.fat}`,
              );
            }
            return gr.passed;
          });
          if (result.meals.length < beforeCount) {
            console.log(
              `[ClinicalGate] ${beforeCount - result.meals.length}/${beforeCount} variety option(s) ` +
              `filtered for context=${gateContext}. ${result.meals.length} remain.`,
            );
          }
          if (result.meals.length === 0) {
            console.error(`[ClinicalGate] All variety options eliminated — context=${gateContext}`);
            return res.status(422).json({
              success: false,
              error:
                `We couldn't adapt ${dishLabel} to fit your clinical nutrition targets for this meal slot. ` +
                `Try a different dish, or adjust the meal timing so more of your daily budget is available.`,
              source:   "clinical_ceiling_violation",
              degraded: true,
              gateReason: `all_${gateContext}_options_eliminated`,
            });
          }
        } else if (result.meal) {
          // Single-meal path — reject on first failure
          const gr = validateClinicalMacros(gateContext, carbCeiling, fatCeiling, result.meal?.carbs, result.meal?.fat);
          if (gr.passed === false) {
            console.error(
              `[ClinicalGate] Rejected: reason=${gr.reason} ` +
              `context=${gateContext} carbCeiling=${carbCeiling} fatCeiling=${fatCeiling}`,
            );
            return res.status(422).json({
              success: false,
              error:
                `We couldn't adapt ${dishLabel} to fit your clinical nutrition targets for this meal slot. ` +
                `Try a different dish, or adjust the meal timing so more of your daily budget is available.`,
              source:   "clinical_ceiling_violation",
              degraded: true,
              gateReason: gr.reason,
            });
          }
        }
      }

      // ── Universal Human Food final gate (Stage 2D) ───────────────────────
      // Every in-scope canonical general-meal candidate converges here after
      // generation, internal retries, substitutions, and fallbacks. A single
      // request-local repair may run with the same immutable context.
      if (humanFoodContext && result.success && (result.meal || result.meals?.length)) {
        const { validateHumanFoodCandidate } = await import("./services/humanFoodContext/finalValidation");
        const { enforceFinalCreatorCandidates } = await import(
          "./services/humanFoodContext/enforceFinalCreatorCandidates"
        );
        const { validateMealForDiet } = await import("./services/guardrails/index");
        const { validateClinicalMacros } = await import("./services/clinicalMacroGate");
        const { getRequestedDishExemptTerms } = await import("./services/allergyGuardrails");
        const finalProtocolEnvelope = householdProtocolEnvelope ?? diabetesProtocolEnvelope ??
          (await loadUserProtocolEnvelope(
            effectiveUserId,
            undefined,
            diabetesAttempt
              ? { diabetesAttempt, personalSubject: !householdSubjectId }
              : householdSubjectId
                ? undefined
                : { personalSubject: true },
          ).catch(() => null)) ?? buildGuestEnvelope();
        const requestedDish =
          typeof effectiveInput === "string" && effectiveInput.trim().length <= 120
            ? effectiveInput.trim()
            : undefined;
        const requestedCategory = String(mealType || "meal").toLowerCase();
        const exemptDishNameTerms = requestedDish
          ? new Set(
              getRequestedDishExemptTerms(requestedDish, finalProtocolEnvelope.allergies)
                .map((term) => term.toLowerCase()),
            )
          : undefined;
        const gateContext =
          budgetGenerationContext && budgetGenerationContext !== "standard"
            ? budgetGenerationContext
            : (effectiveDietType ?? "standard");
        const carbCeiling = effectiveRemainingMacros?.carbs ?? Number.POSITIVE_INFINITY;
        const fatCeiling = type === "create-with-chef" && serverGlp1Targets
          ? serverGlp1Targets.maximumToleratedFatGrams
          : effectiveRemainingMacros?.fat ?? Number.POSITIVE_INFINITY;

        const toHumanFoodCandidate = (meal: any) => {
          const candidateText = [
            meal?.name,
            meal?.description,
            ...(meal?.ingredients ?? []).map((ingredient: any) =>
              typeof ingredient === "string"
                ? ingredient
                : ingredient?.name ?? ingredient?.item ?? "",
            ),
            ...(Array.isArray(meal?.instructions)
              ? meal.instructions
              : [meal?.instructions ?? ""]),
          ].join(" ").toLowerCase();
          const evidencedPreference = (
            field: { value: string | null; available: boolean },
          ): string | undefined => {
            if (!field.available || !field.value) return undefined;
            return candidateText.includes(field.value.toLowerCase())
              ? field.value
              : undefined;
          };
          const protocolProof = scanGeneratedOutput(meal, finalProtocolEnvelope, {
            generatorName: "unified_meal_final_evidence",
            overriddenAllergens: _unifiedOverriddenAllergens.length
              ? _unifiedOverriddenAllergens
              : undefined,
            exemptDishNameTerms,
          });
          const clinicalProof = validateClinicalMacros(
            gateContext,
            carbCeiling,
            fatCeiling,
            meal?.carbs,
            meal?.fat,
          );
          const glp1Proof = serverGlp1Targets
            ? validateMealForDiet({
                ...meal,
                macros: {
                  calories: meal?.calories,
                  protein: meal?.protein,
                  carbs: meal?.carbs,
                  fat: meal?.fat,
                },
              }, null, undefined, requestedCategory === "snack", serverGlp1Targets).isValid
            : undefined;
          return {
            ...meal,
            category: meal?.category ?? requestedCategory,
            nutrition: {
              calories: meal?.calories,
              protein: meal?.protein,
              carbs: meal?.carbs,
              fat: meal?.fat,
              starchyCarbs: meal?.starchyCarbs,
            },
            evidence: {
              sourceType: "generated_recipe" as const,
              ingredientEvidence: "structured_generation" as const,
              preparationEvidence: "structured_generation" as const,
              nutritionEvidence: "structured_generation" as const,
              dietaryIdentityCompliant: protocolProof.passed,
              clinicalDirectivesCompliant:
                humanFoodContext!.safety.healthConditions.length > 0
                  ? protocolProof.passed && clinicalProof.passed
                  : undefined,
              glp1Compliant: glp1Proof,
              diabetesCompliant:
                humanFoodContext!.safety.healthConditions.some((condition) =>
                  condition.toLowerCase().includes("diabet"),
                )
                  ? clinicalProof.passed
                  : undefined,
              cuisine: evidencedPreference(humanFoodContext!.flavor.cuisine),
              cuisineIntensity: evidencedPreference(humanFoodContext!.flavor.cuisineIntensity),
              heat: evidencedPreference(humanFoodContext!.flavor.heat),
              seasoningIntensity: evidencedPreference(humanFoodContext!.flavor.seasoningIntensity),
              broadFlavor: evidencedPreference(humanFoodContext!.flavor.broadFlavor),
              flavorStyle: evidencedPreference(humanFoodContext!.flavor.flavorStyle),
            },
          };
        };
        const validateFinalCandidate = (meal: any) =>
          validateHumanFoodCandidate(toHumanFoodCandidate(meal), humanFoodContext!, {
            requestedDish,
            requestedCategory,
            executionState: humanFoodExecutionState,
            ordinaryFatAsGuidance: type === "create-with-chef",
          });
        const initialCandidates: any[] =
          result.meals?.length ? result.meals : result.meal ? [result.meal] : [];
        const finalEnforcement = await enforceFinalCreatorCandidates({
          candidates: initialCandidates,
          validate: validateFinalCandidate,
          repair: async (repairInstructions) => {
            const repairResult = await generateMealUnified({
              ...generationRequest,
              type: "create-with-chef",
              count: 1,
              input:
                `Repair this exact ${requestedCategory} candidate while preserving its identity:\n` +
                `${JSON.stringify(initialCandidates[0])}\n\n` +
                repairInstructions.join("\n"),
              generationContext: [
                generationRequest.generationContext,
                repairInstructions.join("\n"),
              ].filter(Boolean).join("\n\n"),
              humanFoodExecutionState,
            });
            return repairResult.success
              ? repairResult.meals?.length
                ? repairResult.meals
                : repairResult.meal
                  ? [repairResult.meal]
                  : []
              : [];
          },
        });
        if (finalEnforcement.accepted.length === 0) {
          const validations = finalEnforcement.validations.map(({ result: validation }) => validation);
          const reviewRequired = validations.some((validation) => validation.outcome === "review_required");
          return res.status(reviewRequired ? 409 : 422).json({
            success: false,
            status: reviewRequired ? "review_required" : "blocked",
            code: reviewRequired
              ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
              : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
            retryable: false,
            error: "No generated meal passed universal final validation.",
            findings: validations.flatMap((validation) => validation.findings),
            authoritativeContextFingerprint: humanFoodContext.internalFingerprint,
          });
        }
        const acceptedWithEvidence = finalEnforcement.accepted.map((meal: any) => {
          const validatedCandidate = toHumanFoodCandidate(meal);
          return {
            ...meal,
            category: validatedCandidate.category,
            evidence: validatedCandidate.evidence,
          };
        });
        result.meals = acceptedWithEvidence;
        result.meal = acceptedWithEvidence[0];
      }

      if (type === "create-with-chef" && result.success && result.meal && humanFoodContext) {
        const { buildChefMacroGoalNotice } = await import("./services/humanFoodContext/chefCandidateValidation");
        result.macroGoalNotice = buildChefMacroGoalNotice(
          result.meal,
          humanFoodContext,
          Number((result.meal as any).servings ?? req.body.servings ?? 1),
        );
      }

      // ── Compliance bundle: attach complianceSection + dietClassification ──
      // Every meal leaving the server MUST pass through buildMealComplianceBundle.
      // This matches the exact pattern used in craving-creator and fridge-rescue routes.
      // NOTE: pipeline returns BOTH result.meal and result.meals[0] — patch both so all
      // consumers (hook reads meals[0], other readers use meal) get the classification.
      if (result.success && (result.meal || result.meals?.length)) {
        const envelope = householdProtocolEnvelope ?? diabetesProtocolEnvelope ?? (effectiveUserId
          ? (await loadUserProtocolEnvelope(
              effectiveUserId,
              undefined,
              diabetesAttempt ? { diabetesAttempt } : undefined,
            ).catch(() => null)) ?? buildGuestEnvelope()
          : buildGuestEnvelope());
        if (result.meal) {
          const { complianceSection, dietClassification } = buildMealComplianceBundle(result.meal, envelope);
          result.meal = { ...result.meal, complianceSection, dietClassification } as any;
        }
        if (result.meals?.length) {
          result.meals = result.meals.map((m: any) => {
            const { complianceSection, dietClassification } = buildMealComplianceBundle(m, envelope);
            return { ...m, complianceSection, dietClassification };
          });
        }
      }

      // ── Part 5 — Final Consistency Check ─────────────────────────────────
      // Sanitize meal name(s) to match the user's detected diet before sending.
      // Catches any concept-word mismatches the AI might have slipped through.
      if (result.success && !householdSubjectId) {
        try {
          const [unifiedUserRow] = await db
            .select({ dietaryRestrictions: users.dietaryRestrictions })
            .from(users).where(eq(users.id, effectiveUserId)).limit(1);
          const unifiedDiet = getPrimaryDiet((unifiedUserRow?.dietaryRestrictions as string[]) || []);
          if (unifiedDiet) {
            if (result.meal) {
              const ingNames = ((result.meal.ingredients as any[]) || []).map((ing: any) =>
                typeof ing === "string" ? ing : ing?.name || ""
              );
              const sanitized = sanitizeMealName(result.meal.name, unifiedDiet, ingNames);
              if (sanitized !== result.meal.name) {
                console.log(`✏️ [ConsistencyCheck/unified] "${result.meal.name}" → "${sanitized}" (${unifiedDiet})`);
                result.meal = { ...result.meal, name: sanitized };
              }
            }
            if (result.meals?.length) {
              result.meals = (result.meals as any[]).map((m: any) => {
                const ingNames = (m.ingredients || []).map((ing: any) =>
                  typeof ing === "string" ? ing : ing?.name || ""
                );
                const sanitized = sanitizeMealName(m.name, unifiedDiet, ingNames);
                if (sanitized !== m.name) {
                  console.log(`✏️ [ConsistencyCheck/unified-batch] "${m.name}" → "${sanitized}" (${unifiedDiet})`);
                  return { ...m, name: sanitized };
                }
                return m;
              });
            }
          }
        } catch { }
      }

      // ── Protocol Stamp — attach appliedProtocol so clients can verify protocol was applied ──
      if (result.success && !householdSubjectId) {
        try {
          const [stampRow] = await db
            .select({
              activeProtocolTrack: users.activeProtocolTrack,
              performanceContext: users.performanceContext,
              competitionPrepContext: users.competitionPrepContext,
            })
            .from(users).where(eq(users.id, effectiveUserId)).limit(1);

          if (stampRow) {
            const track = stampRow.activeProtocolTrack as string | null;
            const compCtx = stampRow.competitionPrepContext as any;
            const perfCtx = stampRow.performanceContext as any;
            const compTypeLabels: Record<string, string> = {
              bodybuilding_show: "Bodybuilding Show", mens_physique: "Men's Physique",
              classic_physique: "Classic Physique", figure: "Figure", bikini: "Bikini",
              wellness: "Wellness", powerlifting_meet: "Powerlifting Meet",
              strongman_competition: "Strongman", olympic_weightlifting_meet: "Olympic Weightlifting",
              fight_camp: "Fight Camp", wrestling_season: "Wrestling Season",
              crossfit_competition: "CrossFit Competition", hyrox: "Hyrox",
              marathon: "Marathon", triathlon_race: "Triathlon Race", spartan_race: "Spartan Race",
            };

            let appliedProtocol: Record<string, any> | null = null;

            if (track === "competition" && compCtx?.competitionType && compCtx?.eventDate) {
              const status = deriveCompPrepStatus(compCtx.eventDate, compCtx.competitionType);
              appliedProtocol = {
                track: "competition",
                competitionType: compCtx.competitionType,
                competitionTypeLabel: compTypeLabels[compCtx.competitionType] ?? compCtx.competitionType,
                currentPhase: status.currentPhase,
                currentPhaseLabel: status.currentPhaseLabel,
                weeksOut: status.weeksOut,
                category: status.category,
              };
            } else if (track === "athletic" && perfCtx?.trainingType) {
              appliedProtocol = {
                track: "athletic",
                trainingType: perfCtx.trainingType,
                trainingFrequency: perfCtx.trainingFrequency ?? "3-4",
                primaryGoal: perfCtx.primaryGoal ?? "performance",
                trainingPhase: perfCtx.trainingPhase ?? "in_season",
              };
            }

            if (appliedProtocol) {
              if (result.meal) result.meal = { ...result.meal, appliedProtocol } as any;
              if (result.meals?.length) {
                result.meals = result.meals.map((m: any) => ({ ...m, appliedProtocol }));
              }
            }
          }
        } catch { }
      }

      // ── Unified Image Pipeline: attach permanent imageUrl before responding ──────
      // All five meal builders (General Nutrition, Diabetic, GLP-1, Anti-Inflammatory,
      // Performance) share this endpoint. Returning imageUrl here means the client
      // renders a complete card in one round-trip — the `if (!transformedMeal.imageUrl)`
      // guard in each builder skips the secondary useChefMealImage fetch automatically.
      if (result.success && skipImage !== true) {
        try {
          const { generateMealImageUnified, normalizeMealTypeToSourceType } = await import('./services/mealImageGenerator');
          const sourceType = normalizeMealTypeToSourceType(mealType || 'meal');

          // Single-meal path — builders always use count=1; result.meal and result.meals[0] are the same object
          if (result.meal && !(result.meal as any).imageUrl) {
            const ingNames = (((result.meal as any).ingredients as any[]) || [])
              .map((i: any) => (typeof i === 'string' ? i : i?.name || i?.item || ''))
              .filter(Boolean);
            try {
              const imageUrl = await generateMealImageUnified((result.meal as any).name, ingNames, sourceType);
              if (imageUrl) {
                result.meal = { ...(result.meal as any), imageUrl } as any;
                // Sync into meals array — useCreateWithChefRequest reads data.meals[0]
                if ((result.meals as any)?.length) {
                  result.meals = ((result.meals as any[]) || []).map((m: any, i: number) =>
                    i === 0 ? { ...m, imageUrl } : m
                  );
                }
              }
            } catch { /* image failure non-fatal — meal still usable */ }
          }

          // Batch path (count > 1) — future-proof, not currently used by builders
          if ((result.meals as any)?.length > 1) {
            await Promise.all(
              ((result.meals as any[]) || []).map(async (m: any, idx: number) => {
                if (m.imageUrl) return;
                const ingNames = (m.ingredients || [])
                  .map((i: any) => (typeof i === 'string' ? i : i?.name || i?.item || ''))
                  .filter(Boolean);
                try {
                  const imageUrl = await generateMealImageUnified(m.name, ingNames, sourceType);
                  if (imageUrl) (result.meals as any)[idx] = { ...m, imageUrl };
                } catch { /* image failure non-fatal */ }
              })
            );
          }
        } catch { /* image pipeline failure non-fatal — meal is still usable without image */ }
      }
      // ─────────────────────────────────────────────────────────────────────────────

      if (humanFoodContext && result.success) {
        const { validateHumanFoodCandidate } = await import("./services/humanFoodContext/finalValidation");
        const outgoing = [
          ...(result.meal ? [result.meal] : []),
          ...(result.meals ?? []),
        ];
        const invalid = outgoing
          .map((meal: any) => ({
            meal,
            validation: validateHumanFoodCandidate({
              ...meal,
              category: meal?.category ?? String(mealType || "meal").toLowerCase(),
              nutrition: {
                calories: meal?.calories,
                protein: meal?.protein,
                carbs: meal?.carbs,
                fat: meal?.fat,
                starchyCarbs: meal?.starchyCarbs,
              },
              evidence: {
                ...(meal?.evidence ?? {}),
                sourceType: "generated_recipe",
                ingredientEvidence: "structured_generation",
                preparationEvidence: "structured_generation",
                nutritionEvidence: "structured_generation",
              },
            }, humanFoodContext!, {
              requestedDish: typeof effectiveInput === "string" ? effectiveInput : undefined,
              requestedCategory: String(mealType || "meal").toLowerCase(),
              executionState: humanFoodExecutionState,
            }),
          }))
          .find(({ validation }) => validation.outcome !== "pass");
        if (invalid) {
          const reviewRequired = invalid.validation.outcome === "review_required";
          return res.status(reviewRequired ? 409 : 422).json({
            success: false,
            status: invalid.validation.outcome,
            code: reviewRequired
              ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
              : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
            error: "The generated recipe did not pass final food-context validation.",
            findings: invalid.validation.findings,
          });
        }
      }
      const completedOutput = result.meal ?? result.meals?.find((meal: any) =>
        typeof meal?.name === "string" && meal.name.trim().length > 0,
      );
      if (humanFoodRequestScope && result.success) {
        if (!completedOutput || typeof completedOutput.name !== "string" || !completedOutput.name.trim()) {
          throw new Error("Final recipe-maker output is empty");
        }
        await humanFoodRequestScope.completeAuthorization();
      }
      // The gates above ran on the draft figures; unverified ones never leave.
      if (result.meal?.recipePreview) result.meal = asRecipePreview(result.meal);
      if (result.meals) result.meals = result.meals.map((meal: any) => meal.recipePreview ? asRecipePreview(meal) : meal);
      res.json(result);

    } catch (error: any) {
      console.error("❌ Unified generation error:", error);
      // Record error for metrics
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/generate', 'error', Date.now() - startTime, error.message);
      
      const status = Number.isInteger(error?.status) ? error.status : 500;
      res.status(status).json({
        success: false, 
        error: status === 500 ? (error.message || "Failed to generate meal") : error.message,
        ...(error?.code ? { code: error.code } : {}),
        source: 'error'
      });
    } finally {
      // Failed, rejected, and empty executions restore a reserved
      // acknowledgement. Completed scopes remain idempotently settled.
      await humanFoodRequestScope?.releaseAuthorization();
    }
  });


  app.get("/api/ai-quota/fridge-rescue", requireAuth, async (req, res) => {
    try {
      const userId = getAuthUserId(req);
      const result = await checkDailyQuota(userId, AiFeature.FRIDGE_RESCUE);
      res.json({
        used: result.used,
        limit: result.limit,
        remaining: result.remaining,
        resetAt: result.resetAt,
      });
    } catch (err) {
      console.error("Quota check error:", err);
      res.status(500).json({ error: "Failed to check quota" });
    }
  });

  // Fridge Rescue API Main Route - Generate 3 meals with macros and amounts
  app.post("/api/meals/fridge-rescue", requireAuth, normalizeFridgeRescue, async (req, res) => {
    console.log("[FRIDGE] hit", { contentType: req.headers["content-type"] });
    const startTime = Date.now();
    
    try {
      console.log("🥕 Fridge Rescue route hit - generating 3 meals");

      const userId = getAuthUserId(req);
      const { fridgeItems, servings = 4, count = 3, macroTargets, _aliasUsed, safetyMode, overrideToken, skipPalate, strictMode, dietAdaptOverride, userDietOverride, cultureOverride } = req.body;

      const { createHumanFoodRequestScope } = await import("./services/humanFoodContext/requestScope");
      const { buildHumanFoodPromptBlock } = await import("./services/humanFoodContext/buildHumanFoodPromptBlock");
      const fridgeHumanFoodScope = createHumanFoodRequestScope({
        actorUserId: userId,
        subjectUserId: userId,
        creator: "fridge_rescue",
        correlationId: (req as any).id,
        actionRequest: Array.isArray(fridgeItems) ? fridgeItems.join(", ") : "",
        authorizationAction: "fridge-rescue",
        advisoryOverrideToken: typeof overrideToken === "string" ? overrideToken : null,
      });
      const fridgeHumanFoodContext = await fridgeHumanFoodScope.resolve();
      if (
        fridgeHumanFoodContext.status === "blocked" ||
        fridgeHumanFoodContext.status === "review_required"
      ) {
        return res.status(409).json({
          error: "Food context could not be resolved safely.",
          code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
          retryable: true,
        });
      }
      const fridgeHumanFoodPrompt =
        buildHumanFoodPromptBlock(fridgeHumanFoodContext);

      if (!fridgeItems || !Array.isArray(fridgeItems) || fridgeItems.length === 0) {
        console.error("[FRIDGE] validation error: invalid fridgeItems", fridgeItems);
        return res.status(400).json({ 
          error: "fridgeItems is required and must be a non-empty array"
        });
      }

      const quotaCheck = await checkAndIncrementQuota(userId, AiFeature.FRIDGE_RESCUE);
      if (!quotaCheck.allowed) {
        return res.status(429).json({
          success: false,
          error: "You've used today's Fridge Rescue. Upgrade to generate unlimited meals anytime.",
          limitCode: quotaCheck.limitCode,
          resetAt: quotaCheck.resetAt,
          remaining: quotaCheck.remaining,
          limit: quotaCheck.limit,
        });
      }
      
      // 🚨 ENFORCEMENT GATEWAY: Pre-generation — Tier 1 (allergy) + Tier 2 (religious)
      {
        const ingredientsText = fridgeItems.join(' ');
        const enforcement = await runEnforcement({
          userId,
          builderType: "fridge_rescue",
          phase: "pre_generation",
          inputText: ingredientsText,
          safetyIntent: { kind: "food_intent", requestedDish: "", explicitIngredients: fridgeItems },
          safetyMode: safetyMode || "STRICT",
          overrideToken: safetyMode === "CUSTOM_AUTHENTICATED" ? overrideToken : undefined,
        });
        const routeResponse = toRouteResponse(enforcement);
        if (routeResponse.blocked || routeResponse.reviewRequired) {
          return res.status(400).json(routeResponse.errorPayload);
        }
        
        // Log if override was used
        if (safetyMode === "CUSTOM_AUTHENTICATED" && overrideToken) {
          console.log(`✅ [SAFETY OVERRIDE] Fridge rescue proceeding with authenticated override for user ${userId}`);
        }
      }

      // 🎯 Validate macro targets if provided (all fields optional)
      if (macroTargets) {
        const { protein_g, fibrous_carbs_g, starchy_carbs_g, fat_g } = macroTargets;
        
        // Validate each field only if it exists
        if (protein_g !== undefined && (typeof protein_g !== 'number' || protein_g < 0 || protein_g > 300)) {
          return res.status(400).json({ error: "protein_g must be a number between 0-300" });
        }
        if (fibrous_carbs_g !== undefined && (typeof fibrous_carbs_g !== 'number' || fibrous_carbs_g < 0 || fibrous_carbs_g > 150)) {
          return res.status(400).json({ error: "fibrous_carbs_g must be a number between 0-150" });
        }
        if (starchy_carbs_g !== undefined && (typeof starchy_carbs_g !== 'number' || starchy_carbs_g < 0 || starchy_carbs_g > 300)) {
          return res.status(400).json({ error: "starchy_carbs_g must be a number between 0-300" });
        }
        if (fat_g !== undefined && (typeof fat_g !== 'number' || fat_g < 0 || fat_g > 150)) {
          return res.status(400).json({ error: "fat_g must be a number between 0-150" });
        }
        
        console.log("🎯 Macro targets requested:", macroTargets);
      }

      console.log("[FRIDGE] valid request, items:", fridgeItems.length, "items:", fridgeItems);

      // Fetch user health conditions and palate preferences from database
      let userHealthConditions: string[] = [];
      let palatePrefs: { palateSpiceTolerance?: string; palateSeasoningIntensity?: string; palateFlavorStyle?: string } | undefined = undefined;
      let fridgeDbUser: any = null;
      {
        try {
          const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
          fridgeDbUser = dbUser ?? null;
          if (dbUser?.healthConditions && Array.isArray(dbUser.healthConditions)) {
            userHealthConditions = dbUser.healthConditions;
            console.log("[FRIDGE] User medical profile loaded");
          }
          // Load palate preferences for flavor customization (only if not skipPalate)
          if (!skipPalate && dbUser && (dbUser.palateSpiceTolerance || dbUser.palateSeasoningIntensity || dbUser.palateFlavorStyle)) {
            palatePrefs = {
              palateSpiceTolerance: dbUser.palateSpiceTolerance || undefined,
              palateSeasoningIntensity: dbUser.palateSeasoningIntensity || undefined,
              palateFlavorStyle: dbUser.palateFlavorStyle || undefined,
            };
            console.log("[FRIDGE] Loaded palate preferences for user");
          } else if (skipPalate) {
            console.log("[FRIDGE] Palate preferences skipped - using neutral seasoning for shared meal");
          }
        } catch (err) {
          console.log("[FRIDGE] Could not fetch user data:", err);
        }
      }

      // ── Load unified nutrition context (protocol + active builder) ────────────
      const fridgeNutritionContext = await getActiveNutritionContext(userId);
      const fridgeProtocolEnvelope = fridgeNutritionContext.envelope;

      // 🌍 Apply cuisine override (session-only — does not persist)
      if (cultureOverride && typeof cultureOverride === "string" && cultureOverride.trim()) {
        fridgeProtocolEnvelope.cuisinePreference = cultureOverride.trim();
      }
      console.log(`🔒 [FRIDGE] Nutrition context: diet=[${fridgeNutritionContext.diet.join(",")}] medical=[${fridgeNutritionContext.medical.length} flags] builder=${fridgeNutritionContext.builder ?? "none"}`);

      // ── Oncology smart enhancement layer ──────────────────────────────────────
      // Detect gaps in the user's fridge items and inject mandatory therapeutic
      // additions so every oncology-support meal includes a fiber anchor + boosters.
      let oncologyFridgeBlock: string | undefined;
      const isOncologyRoute = (fridgeProtocolEnvelope.dietaryIdentity ?? []).includes('oncology-support')
        || fridgeNutritionContext.diet.includes('oncology-support')
        || fridgeDbUser?.specialtyCondition === 'oncology-support'
        || ((fridgeDbUser as any)?.specialtyConditions as string[] ?? []).includes('oncology-support');

      if (isOncologyRoute) {
        const fridgeText = fridgeItems.join(' ').toLowerCase();
        const FIBER_ANCHOR_TERMS = ['quinoa','oat','lentil','bean','chickpea','sweet potato','brown rice','barley','farro','bulgur','edamame','pea'];
        const BOOSTER_TERMS = ['garlic','turmeric','ginger','herb','parsley','cilantro','basil','thyme','rosemary','cumin','cinnamon','flax','chia'];
        const hasFiberAnchor = FIBER_ANCHOR_TERMS.some(t => fridgeText.includes(t));
        const hasBooster = BOOSTER_TERMS.some(t => fridgeText.includes(t));
        const additions: string[] = [];
        if (!hasFiberAnchor) {
          additions.push(
            '• FIBER ANCHOR (REQUIRED): Add ½ cup cooked quinoa, lentils, or black beans to every meal. ' +
            'These are standard pantry staples. If quinoa is unavailable, use lentils or chickpeas. ' +
            'Do NOT omit — meals without a fiber anchor fail the oncology quality gate.'
          );
        }
        if (!hasBooster) {
          additions.push(
            '• THERAPEUTIC BOOSTERS (REQUIRED): Add 1–2 minced garlic cloves AND ¼ tsp turmeric to every ' +
            'meal during cooking. Finish with fresh herbs (parsley, basil, or cilantro). ' +
            'These anti-inflammatory compounds are non-negotiable for oncology-support protocol.'
          );
        }
        if (additions.length > 0) {
          oncologyFridgeBlock = [
            '🧬 ONCOLOGY-SUPPORT SMART ENHANCEMENT (MANDATORY — DO NOT IGNORE):',
            'This user is on the Oncology Support medical protocol. You MUST add these therapeutic',
            'ingredients to every meal even if not in the fridge list — they are essential pantry staples:',
            '',
            ...additions,
            '',
            'Build meals around the user\'s listed ingredients FIRST, then layer in the above cohesively.',
            'Every meal MUST include both a fiber anchor and a therapeutic booster to meet clinical standards.',
          ].join('\n');
          console.log(`🧬 [ONCOLOGY FRIDGE ROUTE] Gaps: ${!hasFiberAnchor ? 'NO FIBER ANCHOR ' : ''}${!hasBooster ? 'NO BOOSTER' : ''}. Enhancement injected.`);
        } else {
          console.log(`🧬 [ONCOLOGY FRIDGE ROUTE] Fridge items already cover fiber anchor + booster — no injection needed.`);
        }
      }

      // ── Adaptive Coaching Context (ACE) ────────────────────────────────────────
      // Injected AFTER all protocol/medical/behavioral blocks. Lowest priority tier.
      // Returns null when no check-in exists today → no-op, prompt unchanged.
      let aceFridgeBlock = "";
      if (userId && userId !== "1") {
        try {
          const aceResult = await buildAcePromptBlock(userId);
          if (aceResult) {
            aceFridgeBlock = aceResult.block;
            const { meta } = aceResult;
            console.log(
              `🧠 [ACE/FridgeRescue] enabled | signals=${meta.signalCount} | intervention=${meta.interventionKey ?? "balanced"} | chars=${meta.charCount}`
            );
          }
        } catch (err) {
          console.warn("⚠️ [ACE/FridgeRescue] Could not build coaching block — skipping:", err);
        }
      }

      // ── GLP-1 canonical context ──────────────────────────────────────────────
      // Load personalized GLP-1 targets and inject as a prompt constraint block
      // so Fridge Rescue applies the same food-quality rules as the GLP-1 Builder.
      // The block is appended to builderBlock which the generator injects into its
      // prompt AFTER the protocol enforcement section.
      let glp1FridgeBlock = "";
      let glp1FridgeTargets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | null = null;
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const glp1Ctx = await resolveGLP1GlobalContext(
          userId,
          new Date().toISOString().split("T")[0],
          "lunch", // fridge rescue is meal-type-agnostic; lunch gives balanced defaults
        );
        if (glp1Ctx.isActive) {
          glp1FridgeTargets = glp1Ctx.resolvedTargets;
          const t = glp1FridgeTargets;
          glp1FridgeBlock = [
            "💊 GLP-1 MEDICATION PROTOCOL — MANDATORY CONSTRAINTS (NON-NEGOTIABLE):",
            "This user is on GLP-1 medication (semaglutide/tirzepatide/Ozempic/Wegovy/Mounjaro or similar).",
            "Slower gastric emptying and appetite suppression require strict portion and fat controls.",
            "",
            `• PORTIONS: Keep each meal to ~${t ? t.resolvedMealCalories : 350} kcal per serving.`,
            `• FAT CEILING: Maximum ${t ? t.maximumToleratedFatGrams : 12}g fat. High fat causes nausea — safety rule.`,
            `• PROTEIN FLOOR: Minimum ${t ? t.targetProteinGrams : 15}g protein. Critical for muscle preservation.`,
            "• DIGESTION: Avoid fried food, heavy cream sauces, raw onions, excess fiber, spicy ingredients.",
            "• COOKING: Prefer grilled, baked, steamed, or poached. No deep-frying.",
            "• MOISTURE: Use broth-based or moist preparations. Dry dense foods worsen GLP-1 side effects.",
            ...(glp1Ctx.compositionNote ? [`• PERFORMANCE NOTE: ${glp1Ctx.compositionNote}`] : []),
          ].join("\n");
          console.log(
            `💊 [GLP-1/FridgeRescue] Active — sources=[${glp1Ctx.activationSources.join(",")}]` +
            (t
              ? ` [${t.resolvedMealCalories}kcal / ${t.targetProteinGrams}g prot / ${t.maximumToleratedFatGrams}g fat / phase:${t.treatmentPhase}]`
              : " [baseline targets]"),
          );
        }
      } catch (err) {
        console.warn("⚠️ [GLP-1/FridgeRescue] Could not resolve context — GLP-1 constraints skipped:", err);
      }

      // Combine enhancement with any existing builder block from nutrition context
      const combinedBuilderBlock = [
        fridgeNutritionContext.builderBlock || '',
        oncologyFridgeBlock || '',
        aceFridgeBlock || '',
        glp1FridgeBlock || '',
        fridgeHumanFoodPrompt,
      ].filter(Boolean).join('\n\n') || undefined;

      // Released choice completion. Every batch reuses the exact
      // resolved context and runs the same complete validation chain below.
      const { completeFridgeRescueChoices } = await import("./services/fridgeRescueChoiceCompletion");
      const { resolveRequestLanguagePreference } = await import("./utils/languageInstruction");
      const fridgeLanguage = resolveRequestLanguagePreference(fridgeProtocolEnvelope.preferredLanguage);
      const generateFridgeBatch = async ({ count, excludedMeals }: { count: number; excludedMeals: string[] }) =>
        generateFridgeRescueMeals({
        fridgeItems, 
        user: { healthConditions: userHealthConditions },
        servings,
        macroTargets,
        skipPalate,
        palatePrefs: palatePrefs as any,
        strictMode: strictMode === true,
        protocolEnvelope: fridgeProtocolEnvelope,
        preferredLanguage: fridgeLanguage,
        builderBlock: combinedBuilderBlock,
        count, excludedMeals,
      });
      const validateFridgeBatch = async (
        generatedFridgeMeals: Awaited<ReturnType<typeof generateFridgeRescueMeals>>,
      ) => {
      const { enforceFridgeRescueCuisineCompliance } = await import(
        "./services/fridgeRescueCuisineCompliance"
      );
      const meals = await enforceFridgeRescueCuisineCompliance({
        meals: generatedFridgeMeals,
        cuisine: fridgeProtocolEnvelope.cuisinePreference,
        fridgeItems,
        strictMode: strictMode === true,
      });

      // ── Post-generation protocol scan (ingredient + instruction level) ──────
      const cleanFridgeMeals = filterMealsByProtocol(meals, fridgeProtocolEnvelope, {
        generatorName: "fridge_rescue",
        skipAdaptableConflicts: dietAdaptOverride === true || userDietOverride === true,
      });

      if (cleanFridgeMeals.length < meals.length) {
        console.log(`⚠️ [FRIDGE] Removed ${meals.length - cleanFridgeMeals.length} violating meal(s) — serving ${cleanFridgeMeals.length}`);
      }

      // ── GLP-1 post-generation validation — fail closed ───────────────────
      // Filter out any fridge-rescue meal that fails GLP-1 targets. Do NOT
      // mutate nutrition fields (relabeling macros without changing ingredients
      // is clinically incorrect). Validator errors also exclude the meal so
      // a module-load failure never silently passes a non-compliant result.
      let glp1ValidatedFridgeMeals: typeof cleanFridgeMeals = cleanFridgeMeals;
      if (glp1FridgeTargets !== null) {
        try {
          const { validateMealForDiet: _validateFridgeGlp1 } = await import("./services/guardrails/index");
          const beforeCount = glp1ValidatedFridgeMeals.length;
          glp1ValidatedFridgeMeals = glp1ValidatedFridgeMeals.filter(meal => {
            try {
              const ingList = (meal.ingredients ?? []).map((i: any) => ({
                name: i.name ?? "",
                quantity: i.quantity ?? undefined,
                unit: i.unit ?? undefined,
              }));
              // GLP-1 limits apply to one serving of the recipe.
              const portion: any = (meal as any).perServingNutrition ?? meal;
              const macros = {
                calories: portion.calories,
                protein: portion.protein,
                fat: portion.fat,
                carbs: (portion.starchyCarbs ?? 0) + (portion.fibrousCarbs ?? 0),
              };
              const vr = _validateFridgeGlp1(
                { name: meal.name, ingredients: ingList, macros },
                "glp1", undefined, false,
                glp1FridgeTargets ?? undefined,
              );
              if (!vr.isValid) {
                console.warn(
                  `💊 [GLP-1/FridgeRescue] Excluding "${meal.name}" — GLP-1 violations:`,
                  vr.violations,
                );
              }
              return vr.isValid;
            } catch {
              // Fail closed: per-meal validator error excludes this meal.
              console.warn(`⚠️ [GLP-1/FridgeRescue] Validator error for "${meal.name}" — excluding (fail closed)`);
              return false;
            }
          });
          if (glp1ValidatedFridgeMeals.length < beforeCount) {
            console.log(`💊 [GLP-1/FridgeRescue] ${beforeCount - glp1ValidatedFridgeMeals.length} meal(s) excluded after GLP-1 validation`);
          }
        } catch (err) {
          // Fail closed: module load error — exclude all meals rather than serving
          // unvalidated results to a patient on GLP-1 medication.
          console.warn("⚠️ [GLP-1/FridgeRescue] Validation module error — excluding all meals (fail closed):", err);
          glp1ValidatedFridgeMeals = [];
        }
      }

      const {
        validateFridgeRescueMealsWithHumanFood,
      } = await import(
        "./services/fridgeRescueHumanFoodAdapter"
      );
      const humanFoodValidation = validateFridgeRescueMealsWithHumanFood(
        glp1ValidatedFridgeMeals,
        fridgeHumanFoodContext,
        {
          protocolValidated: true,
          glp1Validated: glp1FridgeTargets !== null,
        },
      );
      const humanFoodValidatedFridgeMeals = humanFoodValidation.accepted;
      for (const rejection of humanFoodValidation.rejected) {
        console.warn(
          `[FRIDGE] Excluding "${rejection.meal.name}" after canonical Human Food validation:`,
          rejection.validation.findings.map((finding) => finding.code),
        );
      }
      const reasonCodes = Array.from(new Set(
        humanFoodValidation.rejected.flatMap(({ validation }) =>
          validation.findings.map((finding) => finding.code as string),
        ),
      ));
      if (meals.length < generatedFridgeMeals.length) reasonCodes.push("CUISINE_CANDIDATES_REJECTED");
      if (cleanFridgeMeals.length < meals.length) reasonCodes.push("PROTOCOL_CANDIDATES_REJECTED");
      if (glp1ValidatedFridgeMeals.length < cleanFridgeMeals.length) reasonCodes.push("GLP1_CANDIDATES_REJECTED");
      return {
        accepted: humanFoodValidatedFridgeMeals,
        reasonCodes,
      };
      };
      const fridgeChoices = await completeFridgeRescueChoices({
        enabled: true,
        language: fridgeLanguage,
        generate: generateFridgeBatch,
        validate: validateFridgeBatch,
      });
      const humanFoodValidatedFridgeMeals = fridgeChoices.meals;

      // Replenish rejected batches, but never release a meal that failed any
      // validator. The bounded collector preserves partial verified results.
      if (humanFoodValidatedFridgeMeals.length === 0) {
        return res.status(422).json({
          error: "NO_VERIFIED_FRIDGE_CHOICES",
          message: fridgeChoices.completion.message,
          reasonCodes: fridgeChoices.completion.reasonCodes,
          completion: fridgeChoices.completion,
          retryable: true,
        });
      }

      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/fridge-rescue', 'ai', Date.now() - startTime);
      console.log("[FRIDGE] verified choices", {
        returnedCount: humanFoodValidatedFridgeMeals.length,
        attempts: fridgeChoices.completion.attempts,
        reasonCodes: fridgeChoices.completion.reasonCodes,
      });
      const fridgeMealsWithCompliance = humanFoodValidatedFridgeMeals.map(meal => {
        const { complianceSection, dietClassification } = buildMealComplianceBundle(
          meal, fridgeProtocolEnvelope
        );
        return { ...meal, complianceSection, dietClassification };
      });

      // ── Unified Image Pipeline ──────────────────────────────────────────────
      // Attach permanent imageUrls to every meal before responding so the client
      // renders complete cards — no shimmer, no second round-trip.
      // Promise.all generates all 3 images in parallel.
      const { generateMealImageUnified: _fridgeGenImg } = await import('./services/mealImageGenerator');
      const mealsForResponse = await Promise.all(
        fridgeMealsWithCompliance.map(async (meal: any) => {
          try {
            const ingredients = (meal.ingredients ?? [])
              .map((i: any) => i.name || i.item || '')
              .filter(Boolean);
            const imageUrl = await _fridgeGenImg(meal.name, ingredients, 'meal');
            const mealText = `${meal.name || ""} ${meal.description || ""} ${ingredients.join(" ")}`;
            const alphaGalBadge = computeAlphaGalBadge(mealText, ingredients, userHealthConditions);
            return { ...meal, imageUrl, ...(alphaGalBadge && { alphaGalBadge }) };
          } catch {
            return meal; // image failure is non-fatal — card still usable
          }
        })
      );
      // ───────────────────────────────────────────────────────────────────────

      res.json({
        meals: mealsForResponse,
        completion: fridgeChoices.completion,
        quota: {
          remaining: quotaCheck.remaining,
          limit: quotaCheck.limit,
          used: quotaCheck.used,
          resetAt: quotaCheck.resetAt,
        },
      });

      // Phase 3B: emit usage event — fridge rescue meals were generated
      if (userId && mealsForResponse.length > 0) {
        emitActivityEvent({
          ownerUserId: String(userId),
          eventType: "fridge_rescue_generated",
          eventClass: "usage",
          sourceFeature: "fridge_rescue",
          metadata: { mealCount: mealsForResponse.length, ingredientCount: Array.isArray(fridgeItems) ? fridgeItems.length : 0 },
        }).catch((err) => console.error("[ActivityEvents]", err.message));
      }
    } catch (error: any) {
      console.error("[FRIDGE] handler error", error);
      // Record error for metrics
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/fridge-rescue', 'error', Date.now() - startTime, error.message);
      
      if (/^FRIDGE_RESCUE_(UNVERIFIED_NUTRITION|INVALID_NUTRITION|INCONSISTENT_CARBS)$/.test(error.message)) {
        return res.status(422).json({
          error: "NO_VERIFIED_FRIDGE_CHOICES",
          message: /^es/i.test(String(req.body?.preferredLanguage ?? ""))
            ? "No pudimos verificar la información nutricional de estas recetas. Inténtalo de nuevo."
            : "We couldn't verify the nutrition for these recipes. Please try again.",
          retryable: true,
        });
      }
      res.status(500).json({ error: error.message || "Failed to generate fridge rescue meals" });
    }
  });

  /* 🗑️ REMOVED: Original fridge rescue route
  app.post("/api/meals/fridge-rescue", requireFeature("FRIDGE_RESCUE"), normalizeFridgeRescue, async (req, res) => {
    try {
      console.log("🥕 Fridge Rescue route hit (legacy path) - generating meal");

      const { fridgeItems, userId, _aliasUsed } = req.body;

      if (!fridgeItems || !Array.isArray(fridgeItems)) {
        return res.status(400).json({ 
          error: "fridgeItems is required and must be an array"
        });
      }

      // Import the generator service
      const { generateFridgeRescueMeals } = await import("./services/fridgeRescueGenerator");

      // Generate the meal
      const generatedMeals = await generateFridgeRescueMeals({ fridgeItems });

      console.log("🎉 Fridge rescue meals generated:", generatedMeals.length, "meals");
      res.json({ meals: generatedMeals });
    } catch (error: any) {
      console.error("❌ Fridge rescue error:", error);
      res.status(500).json({ error: error.message || "Failed to generate fridge rescue meal" });
    }
  });
  */

  // CRITICAL: Register meal plan archive API FIRST to avoid Vite middleware interference
  app.post("/api/meal-plan-archive", requireAuth, async (req, res) => {
    try {
      console.log("🎯 PRIORITY MEAL PLAN ARCHIVE ROUTE HIT!");
      const userId = (req as AuthenticatedRequest).authUser.id;

      // Import database connection
      const { db } = await import("./db");
      const { aiMealPlanArchive } = await import("../shared/schema");

      const mealPlanData = {
        userId,
        title: req.body.title || "AI Generated Meal Plan",
        dietOverride: req.body.dietOverride || null,
        durationDays: req.body.durationDays || 7,
        mealsPerDay: req.body.mealsPerDay || 3,
        snacksPerDay: req.body.snacksPerDay || 0,
        selectedIngredients: req.body.selectedIngredients || [],
        schedule: req.body.schedule || [],
        slots: req.body.slots || [],
        status: req.body.status || "accepted"
      };

      const [newPlan] = await db
        .insert(aiMealPlanArchive)
        .values(mealPlanData)
        .returning();

      console.log("✅ Successfully created meal plan:", newPlan.id);
      res.status(201).json(newPlan);
    } catch (error) {
      console.error("❌ Error creating meal plan:", error);
      res.status(400).json({ 
        error: "Failed to create meal plan",
        details: error instanceof Error ? error.message : String(error)
      });
    }
  });

  // AI Meal Creator endpoints - Use absolute URLs for server-side fetch
  const INTERNAL_API_BASE = process.env.INTERNAL_API_BASE || "http://127.0.0.1:5000";

  // WMC2 Adapter routes for ChatGPT-level meal generation
  app.post("/api/wmc2/generate", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const { wmc2Generate } = await import("./services/wmc2Adapter");
      const result = await wmc2Generate(req.body);
      res.json(result);
    } catch (error) {
      console.error("WMC2 generation failed:", error);
      res.status(500).json({ error: "Meal generation failed" });
    }
  });

  app.post("/api/wmc2/:userId/regenerate", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { wmc2Regenerate } = await import("./services/wmc2Adapter");
      const result = await wmc2Regenerate(authUserId, req.body);
      res.json(result);
    } catch (error) {
      console.error("WMC2 regeneration failed:", error);
      res.status(500).json({ error: "Meal regeneration failed" });
    }
  });

  app.post("/api/ai/generate-meal-plan", requireMacroProfile, async (req, res) => {
    try {
      const { userId, days, schedule, dietaryRestrictions, selectedIngredients, includeImages = true, mode = "ai_varied", constraints = {} } = req.body;

      // ── Canonical user identity ────────────────────────────────────────────
      // requireMacroProfile already enforced req.authUser (returns 401 if absent).
      // Use the authenticated session ID — never the client-supplied body userId —
      // for any security-sensitive operations (GLP-1 resolution, enforcement gate).
      const authUserId: string = (req as any).authUser.id;

      console.log("🎯 AI Meal Creator generating meal plan:", { userId, days, scheduleCount: schedule?.length });

      // ── GLP-1 canonical context ─────────────────────────────────────────────
      // Resolve before generation so we can inject constraints and clamp output.
      // Uses session identity — not the body userId — to prevent IDOR.
      let glp1PlanTargets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | null = null;
      let glp1PlanActive = false;
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const glp1Ctx = await resolveGLP1GlobalContext(
          authUserId,
          new Date().toISOString().split("T")[0],
          "lunch",
        );
        glp1PlanActive = glp1Ctx.isActive;
        glp1PlanTargets = glp1Ctx.resolvedTargets;
        if (glp1PlanActive) {
          const t = glp1PlanTargets;
          console.log(
            `💊 [GLP-1/MealPlan] Active — sources=[${glp1Ctx.activationSources.join(",")}]` +
            (t ? ` [${t.resolvedMealCalories}kcal / ${t.targetProteinGrams}g prot / ${t.maximumToleratedFatGrams}g fat-ceiling]` : " [baseline]"),
          );
        }
      } catch (err) {
        console.warn("⚠️ [GLP-1/MealPlan] Could not resolve context:", err);
      }

      // 🚨 ENFORCEMENT GATEWAY: Pre-generation — Tier 1 (allergy) + Tier 2 (religious)
      // Uses authUserId (session-verified) — not body userId — to enforce for the real caller.
      if (selectedIngredients && selectedIngredients.length > 0) {
        const ingredientsText = selectedIngredients.join(' ');
        const enforcement = await runEnforcement({
          userId: authUserId,
          builderType: "meal_planner",
          phase: "pre_generation",
          inputText: ingredientsText,
          safetyIntent: { kind: "food_intent", requestedDish: "", explicitIngredients: selectedIngredients },
        });
        const routeResponse = toRouteResponse(enforcement);
        if (routeResponse.blocked || routeResponse.reviewRequired) {
          return res.status(400).json(routeResponse.errorPayload);
        }
      }

      if (!schedule || schedule.length === 0) {
        return res.status(400).json({ error: "Schedule is required" });
      }

      // Optimize by generating only first day, then duplicating with variations
      const items = [];
      const dayCount = parseInt(days) || 7;

      console.log(`🚀 Optimized generation: Creating templates for ${schedule.length} meal types`);

      // Defense: dedupe slots in case the client sent dupes
      const slots = [...schedule].sort((a, b) => a.order - b.order);
      const slotSeen = new Set<string>();
      const uniqueSlots = slots.filter(s => {
        const key = `${s.label}|${s.time}`;
        if (slotSeen.has(key)) return false;
        slotSeen.add(key);
        return true;
      });

      const expectedPerDay = uniqueSlots.length;
      const placed = new Set<string>(); // `${dayIndex}|${label}|${time}`

      console.log(`🚀 Generating ${expectedPerDay} unique slot types for ${dayCount} days`);

      // MEALGEN V2: Use centralized onboarding-aware generation if enabled
      if (process.env.MEALGEN_V2 === "true") {
        const { getOnboarding, generateDayV2, onboardingHash } = await import("./services/mealgenV2");

        try {
          const onboarding = await getOnboarding(authUserId);
          const obHash = onboardingHash(onboarding);

          // Handle strict mode constraints
          if (constraints.allow?.length > 0) {
            onboarding.mustInclude = constraints.allow;
          }
          if (constraints.avoid?.length > 0) {
            onboarding.avoid = [...(onboarding.avoid || []), ...constraints.avoid];
          }
          if (constraints.dietFlags) {
            Object.assign(onboarding, constraints.dietFlags);
          }

          // ── GLP-1 pre-generation constraint injection — MEALGEN V2 ──────
          // Inject GLP-1 food-quality rules into the onboarding object so V2
          // generation is constrained at source, not relabeled after the fact.
          // Nutrition clamping (Math.min/max) is intentionally NOT used — it
          // relabels macros without changing ingredients, which is clinically wrong.
          if (glp1PlanActive && glp1PlanTargets) {
            const t = glp1PlanTargets;
            onboarding.avoid = [
              ...(onboarding.avoid || []),
              "fried foods", "deep-fried", "breaded and fried", "cream sauces",
              "heavy cream", "butter sauces", "full-fat dairy", "high-fat dressings",
            ];
            // Surface the GLP-1 calorie + fat ceiling as a diet flag the V2
            // engine can respect in its prompt-building layer.
            // Cast to any: these are extension fields not on the Onboarding type.
            (onboarding as any).glp1Active = true;
            (onboarding as any).glp1CalorieCeiling = t.resolvedMealCalories;
            (onboarding as any).glp1FatCeiling = t.maximumToleratedFatGrams;
            (onboarding as any).glp1ProteinFloor = t.targetProteinGrams;
            console.log(`💊 [GLP-1/MealPlanV2] Injected into onboarding — ceiling: ${t.resolvedMealCalories}kcal / fat ≤${t.maximumToleratedFatGrams}g / prot ≥${t.targetProteinGrams}g`);
          }

          const slots = uniqueSlots.map(slot => ({
            courseStyle: slot.slot === "meal" ? (slot.label as any) : "Snack",
            label: slot.label,
            time: slot.time,
            order: slot.order
          }));

          if (mode === "repeat_one") {
            // Generate one meal and duplicate it
            const { generateMealV2 } = await import("./services/mealgenV2");
            const baseMeal = await generateMealV2({
              userId: authUserId,
              courseStyle: slots[0].courseStyle,
              onboarding,
              includeImage: includeImages
            });

            const items: any[] = [];
            for (let d = 0; d < dayCount; d++) {
              for (const slot of uniqueSlots) {
                items.push({
                  ...baseMeal,
                  dayIndex: d,
                  slot: slot.slot,
                  label: slot.label,
                  time: slot.time,
                  order: slot.order
                });
              }
            }

            // ── GLP-1 post-generation validation — repeat_one ────────────
            // Fail closed: filter out items whose actual nutrition violates
            // GLP-1 targets. Do NOT mutate nutrition fields (that would relabel
            // a non-compliant meal as compliant without changing its ingredients).
            let glp1FilteredItems = items;
            if (glp1PlanActive && glp1PlanTargets) {
              try {
                const { validateMealForDiet } = await import("./services/guardrails/index");
                const t = glp1PlanTargets;
                const before = glp1FilteredItems.length;
                glp1FilteredItems = glp1FilteredItems.filter(item => {
                  // V2 items carry macros at top-level (calories, protein, fats).
                  // item.nutrition is undefined — never read it for V2 output.
                  const kcal = item.calories ?? item.nutrition?.calories;
                  const prot = item.protein ?? item.nutrition?.protein;
                  const fatG = item.fats   ?? item.fat   ?? item.nutrition?.fat;
                  // Missing or non-finite macros cannot be validated — reject for GLP-1 safety.
                  if (!Number.isFinite(kcal) || !Number.isFinite(prot) || !Number.isFinite(fatG)) {
                    console.warn(`💊 [GLP-1/V2/repeat_one] Dropping "${item.name}" — macros missing/non-finite (kcal:${kcal} prot:${prot} fat:${fatG})`);
                    return false;
                  }
                  const ingList = (item.ingredients || []).map((i: any) => ({
                    name: i.item ?? i.name ?? "", quantity: i.amount ? String(i.amount) : undefined, unit: i.unit,
                  }));
                  const vr = validateMealForDiet(
                    { name: item.name, ingredients: ingList, macros: { calories: kcal, protein: prot, fat: fatG } },
                    "glp1", undefined, item.label?.toLowerCase() === "snack", t,
                  );
                  if (!vr.isValid) {
                    console.warn(`💊 [GLP-1/V2/repeat_one] Dropping "${item.name}" — violations:`, vr.violations);
                  }
                  return vr.isValid;
                });
                if (glp1FilteredItems.length < before) {
                  console.warn(`💊 [GLP-1/V2/repeat_one] ${before - glp1FilteredItems.length} non-compliant item(s) removed`);
                }
              } catch (err) {
                // Fail closed: validation module error means we cannot confirm compliance.
                // Return an empty set rather than serving unvalidated meals to a GLP-1 patient.
                console.warn("⚠️ [GLP-1/V2/repeat_one] Validation error — clearing all items (fail closed):", err);
                glp1FilteredItems = [];
              }
            }
            console.log(`🍽️ MEALGEN V2 (repeat_one): Generated ${glp1FilteredItems.length} items`);
            return res.json({ days: dayCount, items: glp1FilteredItems, meta: { onboardingHash: obHash, mode } });
          } else {
            // Generate variety with constraints
            const dayMeals = await generateDayV2({
              userId: authUserId,
              onboarding,
              slots,
              includeImage: includeImages
            });

            const items: any[] = [];
            for (let d = 0; d < dayCount; d++) {
              dayMeals.forEach((meal, i) => {
                const slot = uniqueSlots[i];
                items.push({
                  ...meal,
                  dayIndex: d,
                  slot: slot.slot,
                  label: slot.label,
                  time: slot.time,
                  order: slot.order
                });
              });
            }

            // ── GLP-1 post-generation validation — ai_varied ─────────────
            // Fail closed: filter out non-compliant items. No nutrition mutation.
            let glp1FilteredItems = items;
            if (glp1PlanActive && glp1PlanTargets) {
              try {
                const { validateMealForDiet } = await import("./services/guardrails/index");
                const t = glp1PlanTargets;
                const before = glp1FilteredItems.length;
                glp1FilteredItems = glp1FilteredItems.filter(item => {
                  // V2 items carry macros at top-level (calories, protein, fats).
                  // item.nutrition is undefined — never read it for V2 output.
                  const kcal = item.calories ?? item.nutrition?.calories;
                  const prot = item.protein ?? item.nutrition?.protein;
                  const fatG = item.fats   ?? item.fat   ?? item.nutrition?.fat;
                  // Missing or non-finite macros cannot be validated — reject for GLP-1 safety.
                  if (!Number.isFinite(kcal) || !Number.isFinite(prot) || !Number.isFinite(fatG)) {
                    console.warn(`💊 [GLP-1/V2/ai_varied] Dropping "${item.name}" — macros missing/non-finite (kcal:${kcal} prot:${prot} fat:${fatG})`);
                    return false;
                  }
                  const ingList = (item.ingredients || []).map((i: any) => ({
                    name: i.item ?? i.name ?? "", quantity: i.amount ? String(i.amount) : undefined, unit: i.unit,
                  }));
                  const vr = validateMealForDiet(
                    { name: item.name, ingredients: ingList, macros: { calories: kcal, protein: prot, fat: fatG } },
                    "glp1", undefined, item.label?.toLowerCase() === "snack", t,
                  );
                  if (!vr.isValid) {
                    console.warn(`💊 [GLP-1/V2/ai_varied] Dropping "${item.name}" — violations:`, vr.violations);
                  }
                  return vr.isValid;
                });
                if (glp1FilteredItems.length < before) {
                  console.warn(`💊 [GLP-1/V2/ai_varied] ${before - glp1FilteredItems.length} non-compliant item(s) removed`);
                }
              } catch (err) {
                // Fail closed: validation module error means we cannot confirm compliance.
                // Return an empty set rather than serving unvalidated meals to a GLP-1 patient.
                console.warn("⚠️ [GLP-1/V2/ai_varied] Validation error — clearing all items (fail closed):", err);
                glp1FilteredItems = [];
              }
            }
            console.log(`🍽️ MEALGEN V2: Generated ${glp1FilteredItems.length} items with onboarding compliance`);
            return res.json({ days: dayCount, items: glp1FilteredItems, meta: { onboardingHash: obHash, mode } });
          }
        } catch (error) {
          if (error instanceof Error && error.name === "MealRecipeValidationError") {
            console.error("MEALGEN V2 recipe validation failed:", error);
            return res.status(422).json({
              error: "We couldn't generate a recipe that passed all quality checks. Please try again."
            });
          }

          console.error("MEALGEN V2 failed, falling back to legacy:", error);
          // Fall through to legacy system
        }
      }

      // LEGACY SYSTEM: Get user profile data for personalized meal generation
      // Use authUserId (session-verified) — not body userId — to prevent IDOR.
      const [userProfile] = await db.select().from(users).where(eq(users.id, authUserId)).limit(1);

      // ── GLP-1 canonical context for Weekly Meal Plan ───────────────────────
      // Load patient-specific targets once; inject into every slot's prompt so
      // each generated meal respects GLP-1 volume/fat/protein constraints.
      let weeklyPlanGlp1Active = false;
      let weeklyPlanGlp1Block = "";
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const { applyGuardrails: _planApplyGuardrails } = await import("./services/guardrails");
        // Use authUserId (session-guaranteed by requireMacroProfile) — NEVER body userId.
        // Body userId is untrusted; resolving GLP-1 for it would expose another user's
        // medication status and personalized targets (IDOR on PHI-adjacent data).
        const weeklyGlp1Ctx = await resolveGLP1GlobalContext(
          authUserId,
          new Date().toISOString().split("T")[0],
          "lunch",
        );
        if (weeklyGlp1Ctx.isActive && weeklyGlp1Ctx.resolvedTargets) {
          weeklyPlanGlp1Active = true;
          const _wt = weeklyGlp1Ctx.resolvedTargets;
          // Build the GLP-1 constraint string manually (applyGuardrails returns
          // GuardrailResult, not a string — we only need the prompt text here).
          weeklyPlanGlp1Block = [
            `GLP-1 PROTOCOL: Calories ≤${_wt.resolvedMealCalories}kcal, Fat ≤${_wt.maximumToleratedFatGrams}g, Protein ≥${_wt.targetProteinGrams}g.`,
            `NO fried, cream sauces, heavy butter, or full-fat dairy. Small portions only.`,
          ].join(" ");
          console.log(
            `💊 [WEEKLY PLAN/GLP-1] Personalized targets: ` +
            `${weeklyGlp1Ctx.resolvedTargets.resolvedMealCalories}kcal / ` +
            `${weeklyGlp1Ctx.resolvedTargets.targetProteinGrams}g prot / ` +
            `${weeklyGlp1Ctx.resolvedTargets.maximumToleratedFatGrams}g fat-ceiling ` +
            `[phase: ${weeklyGlp1Ctx.resolvedTargets.treatmentPhase}] ` +
            `[sources: ${weeklyGlp1Ctx.activationSources.join(",")}]`
          );
        }
      } catch (err) {
        console.warn("[WEEKLY PLAN/GLP-1] Could not resolve GLP-1 context — continuing without:", err);
      }

      // Create variety-focused meal generation system
      const varietyPrompts = {
        breakfast: [
          "Traditional egg-based breakfast", "Yogurt and fruit parfait", "Oatmeal with toppings", 
          "Smoothie bowl", "Avocado toast variations", "Pancakes or waffles", "Breakfast burrito", 
          "Chia pudding", "French toast", "Breakfast quinoa bowl"
        ],
        lunch: [
          "Grilled protein with vegetables", "Fresh salad with protein", "Wrap or sandwich", 
          "Soup with bread", "Rice or grain bowl", "Pasta salad", "Stir-fry", 
          "Mediterranean mezze", "Sushi bowl", "Protein-packed soup"
        ],
        dinner: [
          "Roasted chicken with sides", "Fish with vegetables", "Beef stir-fry", 
          "Vegetarian pasta", "Curry with rice", "Grilled protein with quinoa", "Sheet pan meal", 
          "Stuffed vegetables", "Protein bowls", "International cuisine"
        ],
        snack: [
          "Nuts and fruit", "Vegetable sticks with dip", "Protein smoothie", 
          "Cheese and crackers", "Energy balls", "Yogurt with nuts", "Trail mix", 
          "Hummus with vegetables", "Protein bars", "Fresh fruit with nut butter"
        ]
      };

      // Generate template meals with true variety
      const templateMeals = [];
      const seen = new Set<string>();
      const usedPrompts = new Set<string>();

      for (const slot of uniqueSlots) {
        let mealGenerated = false;
        let tries = 0;

        while (!mealGenerated && tries < 6) {
          try {
            // Get variety prompts for this meal type
            const mealType = slot.slot === "meal" ? slot.label.toLowerCase() : "snack";
            const prompts = varietyPrompts[mealType as keyof typeof varietyPrompts] || [];

            // Select a unique prompt that hasn't been used
            let selectedPrompt = prompts[tries % prompts.length];
            let promptKey = `${mealType}-${selectedPrompt}`;

            // If we've used this prompt, modify it
            if (usedPrompts.has(promptKey)) {
              selectedPrompt = `${selectedPrompt} (alternative style)`;
              promptKey = `${mealType}-${selectedPrompt}-${tries}`;
            }
            usedPrompts.add(promptKey);

            // Create personalized prompt based on user profile
            let personalizedPrompt = selectedPrompt;
            if (selectedIngredients?.length > 0) {
              personalizedPrompt += ` featuring ${selectedIngredients.join(', ')}`;
            }
            if (userProfile?.dietaryRestrictions && userProfile.dietaryRestrictions.length > 0) {
              personalizedPrompt += `, ${userProfile.dietaryRestrictions.join(' and ')} friendly`;
            }
            if (userProfile?.allergies && userProfile.allergies.length > 0) {
              personalizedPrompt += `, avoiding ${userProfile.allergies.join(', ')}`;
            }
            if (userProfile?.dislikedFoods && userProfile.dislikedFoods.length > 0) {
              personalizedPrompt += `, without ${userProfile.dislikedFoods.join(', ')}`;
            }

            // Inject GLP-1 guidance when patient overlay is active
            if (weeklyPlanGlp1Active && weeklyPlanGlp1Block) {
              personalizedPrompt += `. ${weeklyPlanGlp1Block}`;
            }

            console.log(`🎯 Generating ${slot.label} with variety prompt: "${personalizedPrompt}"`);

            // Pass authUserId so the craving-creator resolves GLP-1 for the
            // authenticated user — this triggers its pre-generation GLP-1
            // macro-target injection (fat ceiling, protein floor, calorie cap).
            const mealResponse = await fetch(`${INTERNAL_API_BASE}/api/meals/craving-creator`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targetMealType: mealType,
                cravingInput: personalizedPrompt,
                dietaryRestrictions: userProfile?.dietaryRestrictions || [],
                allergies: userProfile?.allergies || [],
                userId: authUserId,
                variation: tries
              })
            });

            if (mealResponse.ok) {
              const { meal } = await mealResponse.json();
              if (meal) {
                // Normalize ingredients for proper measurements
                const { verifyGeneratedIngredients } = await import("./services/generatedIngredientAdapter");
                const verifiedIngredients = verifyGeneratedIngredients(meal.ingredients);

                if (!verifiedIngredients) {
                  console.warn("Weekly plan ingredient measurements failed validation; retrying.");
                  tries++;
                  continue;
                }

                const normalizedIngredients = verifiedIngredients.map(ingredient => ({
                  name: ingredient.name,
                  amount: `${ingredient.quantity} ${ingredient.unit}`
                }));

                const normalizedMeal = {
                  ...meal,
                  ingredients: normalizedIngredients,
                  slot: slot.slot,
                  label: slot.label,
                  time: slot.time,
                  order: slot.order,
                  badges: meal.medicalBadges || []
                };

                // ── GLP-1 fail-closed validation ──────────────────────────
                // Validate the generated meal against GLP-1 targets.
                // Do NOT mutate nutrition fields (that relabels a non-compliant
                // meal without changing its ingredients, which is clinically
                // incorrect). If it fails, retry with a different prompt variant.
                if (glp1PlanActive && glp1PlanTargets) {
                  const t = glp1PlanTargets;
                  try {
                    const { validateMealForDiet } = await import("./services/guardrails/index");
                    const ingList = (normalizedMeal.ingredients || []).map((i: any) => ({
                      name: i.item ?? i.name ?? "",
                      quantity: i.amount ? String(i.amount) : undefined,
                      unit: i.unit ?? undefined,
                    }));
                    const vr = validateMealForDiet(
                      { name: normalizedMeal.name, ingredients: ingList, macros: normalizedMeal.nutrition },
                      "glp1", undefined, mealType === "snack", t,
                    );
                    if (!vr.isValid) {
                      console.warn(
                        `💊 [WEEKLY PLAN/GLP-1] "${normalizedMeal.name}" fails validation — retrying (try ${tries + 1}):`,
                        vr.violations,
                      );
                      tries++;
                      continue; // retry with next prompt variant
                    }
                  } catch (err) {
                    // Validation module failed to load — fail closed: do not accept the meal.
                    console.warn("⚠️ [WEEKLY PLAN/GLP-1] Validation error — rejecting meal (fail closed):", err);
                    tries++;
                    continue;
                  }
                }

                // Check for duplicates using improved signature
                const sig = mealSig(normalizedMeal);
                if (!seen.has(sig)) {
                  seen.add(sig);

                  // Check if ingredients still need fixing
                  if (hasUnmeasured(normalizedMeal.ingredients)) {
                    console.warn(`⚠️ Meal "${normalizedMeal.name}" has unmeasured ingredients, retrying...`);
                    tries++;
                    continue;
                  }

                  templateMeals.push(normalizedMeal);
                  mealGenerated = true;
                  console.log(`✅ Generated unique meal: ${normalizedMeal.name} for ${slot.label}`);
                } else {
                  console.log(`🔄 Duplicate detected for ${slot.label}, trying different style`);
                  tries++;
                }
              }
            } else {
              console.warn(`Failed to generate meal for ${slot.label}, attempt ${tries + 1}`);
              tries++;
            }
          } catch (mealError) {
            console.error(`Error generating meal for ${slot.label}, attempt ${tries + 1}:`, mealError);
            tries++;
          }
        }

        if (!mealGenerated) {
          console.error(`❌ Failed to generate unique meal for ${slot.label} after ${tries} attempts`);
        }
      }

      // Duplicate templates across all days with proper duplicate prevention
      for (let dayIndex = 0; dayIndex < dayCount; dayIndex++) {
        let countToday = 0;

        for (const template of templateMeals) {
          if (countToday >= expectedPerDay) break; // Cap per day

          const key = `${dayIndex}|${template.label}|${template.time}`;
          if (placed.has(key)) continue; // No dupes

          items.push({
            ...template,
            dayIndex,
            // Add slight variation to name for different days
            name: dayIndex === 0 ? template.name : `${template.name} (Day ${dayIndex + 1} Variation)`
          });

          placed.add(key);
          countToday++;
        }
      }

      console.log(`🍽️ WMC2 returning ${items.length} items (expected ${dayCount * expectedPerDay})`);
      res.json({ 
        days: dayCount, 
        items,
        totalMeals: items.length
      });

    } catch (error: any) {
      console.error("❌ AI meal plan generation error:", error);
      res.status(500).json({ error: "Failed to generate meal plan", details: error.message });
    }
  });

  app.post("/api/ai/regenerate-meal", requireMacroProfile, async (req, res) => {
    try {
      const { slot, label, time, dayIndex, dietaryRestrictions, selectedIngredients } = req.body;

      // requireMacroProfile guarantees req.authUser — use session identity only.
      const authRegenUserId: string = (req as any).authUser.id;

      console.log("🔄 Regenerating meal:", { label, dayIndex });

      // ── GLP-1 canonical context — regenerate-meal ─────────────────────────
      // The internal loopback to /api/meals/craving-creator has no session cookie,
      // so serverAuthUserId inside that handler resolves to undefined and GLP-1 is
      // never applied. Resolve GLP-1 here using authRegenUserId (session-guaranteed),
      // inject the constraint block into cravingInput, and independently validate
      // the returned meal — fail closed on non-compliance.
      let regenGlp1Targets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | null = null;
      let regenGlp1Block = "";
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const regenGlp1Ctx = await resolveGLP1GlobalContext(
          authRegenUserId,
          new Date().toISOString().split("T")[0],
          (slot === "meal" ? label?.toLowerCase() : "snack") as "breakfast" | "lunch" | "dinner" | "snack",
        );
        if (regenGlp1Ctx.isActive && regenGlp1Ctx.resolvedTargets) {
          regenGlp1Targets = regenGlp1Ctx.resolvedTargets;
          const t = regenGlp1Targets;
          regenGlp1Block = ` GLP-1 PROTOCOL: Calories ≤${t.resolvedMealCalories}kcal, Fat ≤${t.maximumToleratedFatGrams}g, Protein ≥${t.targetProteinGrams}g. NO fried, cream sauces, heavy butter, full-fat dairy. Small portions only.`;
          console.log(`💊 [GLP-1/RegenMeal] Active — injecting constraint into prompt [${t.resolvedMealCalories}kcal / ≤${t.maximumToleratedFatGrams}g fat / ≥${t.targetProteinGrams}g prot]`);
        }
      } catch (err) {
        console.warn("⚠️ [GLP-1/RegenMeal] Could not resolve context — regenerating without GLP-1 constraints:", err);
      }

      const mealType = slot === "meal" ? label.toLowerCase() : "snack";
      const baseCravingInput = selectedIngredients?.length > 0
        ? `Different ${label} with ${selectedIngredients.join(', ')}`
        : `Different healthy ${label}`;
      const cravingInput = `${baseCravingInput}${regenGlp1Block}`;

      // Retry up to 3 times so a non-compliant first attempt doesn't surface to the user.
      let updatedMeal: any = null;
      const maxRetries = regenGlp1Targets ? 3 : 1;
      for (let attempt = 0; attempt < maxRetries; attempt++) {
        const mealResponse = await fetch(`${INTERNAL_API_BASE}/api/meals/craving-creator`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetMealType: mealType,
            cravingInput: attempt === 0 ? cravingInput : `${cravingInput} variation ${attempt + 1}`,
            dietaryRestrictions: [dietaryRestrictions].filter(Boolean),
            userId: authRegenUserId,
          })
        });

        if (!mealResponse.ok) {
          const errorText = await mealResponse.text();
          throw new Error(`Craving creator failed: ${mealResponse.status} ${errorText}`);
        }

        const { meal } = await mealResponse.json();
        if (!meal) throw new Error("No meal returned from craving creator");

        // ── GLP-1 post-generation fail-closed validation ───────────────────
        if (regenGlp1Targets) {
          try {
            const { validateMealForDiet: _regenValidate } = await import("./services/guardrails/index");
            const ingList = (meal.ingredients || []).map((i: any) => ({
              name: i.item ?? i.name ?? "", quantity: i.amount ? String(i.amount) : undefined, unit: i.unit,
            }));
            const vr = _regenValidate(
              { name: meal.name, ingredients: ingList, macros: meal.nutrition ?? { calories: meal.calories, protein: meal.protein, fat: meal.fat } },
              "glp1", undefined, mealType === "snack", regenGlp1Targets,
            );
            if (!vr.isValid) {
              console.warn(`💊 [GLP-1/RegenMeal] Attempt ${attempt + 1} fails validation — violations:`, vr.violations);
              if (attempt < maxRetries - 1) continue; // retry
              // Final attempt still non-compliant — return error rather than a bad meal
              return res.status(422).json({
                error: "GLP-1_COMPLIANCE_FAILED",
                message: "Could not generate a compliant meal within retry budget. Please try a different craving.",
              });
            }
          } catch (err) {
            // Fail closed: validator error — reject the meal
            console.warn("⚠️ [GLP-1/RegenMeal] Validation error — rejecting meal (fail closed):", err);
            if (attempt < maxRetries - 1) continue;
            return res.status(422).json({ error: "GLP-1_VALIDATION_ERROR", message: "Could not validate the regenerated meal." });
          }
        }

        const { verifyGeneratedIngredients } = await import("./services/generatedIngredientAdapter");

        if (!verifyGeneratedIngredients(meal.ingredients)) {
          console.warn("Regenerated meal ingredient measurements failed validation.");
          if (attempt < maxRetries - 1) continue;

          return res.status(422).json({
            error: "INGREDIENT_SANITY_RETRY_EXHAUSTED",
            code: "INGREDIENT_SANITY_RETRY_EXHAUSTED",
            message: "We could not verify the ingredient measurements. Please try again."
          });
        }

        updatedMeal = { ...meal, dayIndex, slot, label, time, badges: meal.medicalBadges || [] };
        break;
      }

      if (!updatedMeal) throw new Error("All regeneration attempts failed");
      console.log(`✅ Regenerated meal: ${updatedMeal.name}`);
      res.json(updatedMeal);

    } catch (error: any) {
      console.error("❌ Meal regeneration error:", error);
      res.status(500).json({ error: "Failed to regenerate meal", details: error.message });
    }
  });

  // Weekly plan routes (maintained for compatibility)


  // Voice Processing API
  app.post("/api/voice/process", requireAuth, requireActiveAccess, async (req, res) => {
    try {
      const { transcript } = req.body;

      if (!transcript || typeof transcript !== 'string') {
        return res.status(400).json({ 
          error: "Transcript is required and must be a string" 
        });
      }

      const parser = new VoiceCommandParser();
      const executor = new VoiceCommandExecutor();

      // Parse the voice command with OpenAI
      const parsedResponse = await parser.parseCommand(transcript, '1'); // TODO: Get real user ID

      // Execute any backend processing needed
      const finalResponse = await executor.executeCommand(parsedResponse, '1');

      console.log('🎤 Voice command processed:', { transcript, response: finalResponse });

      res.json(finalResponse);
    } catch (error) {
      console.error('Voice API error:', error);
      res.status(500).json({
        action: "error",
        speech: "I'm having trouble processing your request. Please try again."
      });
    }
  });
  // Avatar Chat Routes
  app.use("/api", avatarChatRouter);
  app.use("/api", conciergeRouter);
  app.use("/api", chefRouter);
  app.use("/api/cooking-challenges", requireAuth, requireActiveAccess, cookingChallengesRouter);
  app.use("/api/cooking-classes", requireAuth, requireActiveAccess, cookingClassesRouter);

  // Week Board routes (simplified meal board)
  weekBoardRoutes(app);

  // Enhanced Meal Logs API for macro tracking
  app.post("/api/meal-logs-enhanced", requireAuth, async (req, res) => {
    try {
      const { eq } = await import("drizzle-orm");
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const mealData = { ...req.body, userId: authUserId };

      // Insert into enhanced meal logs table
      const [insertedLog] = await db
        .insert(mealLogsEnhanced)
        .values(mealData)
        .returning();

      console.log("✅ Enhanced meal logged successfully:", insertedLog.id);
      res.json(insertedLog);
    } catch (error: any) {
      console.error("❌ Failed to log enhanced meal:", error);
      res.status(500).json({ error: "Failed to log meal" });
    }
  });

  // Community Routes
  const communityRouter = (await import("./routes/community")).default;
  app.use("/api/community", communityRouter);

  // Recipe Gallery Routes
  const recipeGalleryRouter = (await import("./routes/recipeGallery")).default;
  app.use("/api/recipe-gallery", recipeGalleryRouter);

  // Biometrics Routes — canonical mount in server/index.ts
  // Manual Macros Routes — canonical mount in server/index.ts
  // Alcohol Routes — canonical mount in server/index.ts

  // Meal plan replacement route
  app.use(mealPlanReplaceRouter);

  // Push Notification Routes
  app.use("/api/push", pushNotificationsRouter);

  // Reminder System v2 — canonical cross-platform meal reminders
  app.use("/api/user/reminders", remindersRouter);

  // Enhanced Shopping List endpoint with scope support
  app.post("/api/shopping-list", requireAuth, requireEssentialAccess, async (req: any, res) => {
    try {
      const authUser = req.authUser;
      const userId = authUser?.id;
      if (!userId) {
        return res.status(401).json({ 
          ok: false, 
          message: "Not authenticated. Please sign in." 
        });
      }

      if (shoppingMetadataDevelopment()) return await developmentShoppingPost(req, res, db, userId);

      const { 
        items = [], 
        scope = { type: "adhoc", key: "inbox" }, 
        strategy = "append", 
        multiplier = 1,
        sourceBuilder 
      } = req.body;

      console.log("🛒 Shopping list:", { userId, itemsCount: items.length, scope, strategy, multiplier, sourceBuilder });

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ 
          ok: false, 
          message: "No items provided" 
        });
      }

      // Validate all Coach associations before a possible replace-scope write.
      const coachMetadata = items.map((item: any) =>
        groceryCoachProductMetadata(item.ingredientMetadata, item.name || item.item || ""));
      // And every quantity, so a bad one can neither delete nor half-write a list.
      requestedShoppingQuantity({ quantity: multiplier });
      const quantities = items.map((item: any) => storedShoppingQuantity(item, sourceBuilder, Number(multiplier)));

      // Handle strategy
      if (strategy === "replace_scope") {
        // Delete all existing items for this scope
        await db.delete(shoppingListItems)
          .where(and(
            eq(shoppingListItems.userId, userId),
            eq(shoppingListItems.scopeType, scope.type),
            eq(shoppingListItems.scopeKey, scope.key)
          ));
      }

      // Prepare items for insertion
      const itemsToInsert = items.map((item: any, index: number) => ({
        userId,
        name: item.name || item.item,
        quantity: quantities[index],
        unit: item.unit || "",
        category: item.category || "",
        scopeType: scope.type,
        scopeKey: scope.key,
        sourceBuilder,
        checked: false,
        ...(coachMetadata[index] ? { ingredientMetadata: coachMetadata[index] } : {}),
      }));

      // Insert items — return the inserted rows so the client can assign serverIds
      let insertedItems: any[] = [];
      if (itemsToInsert.length > 0) {
        insertedItems = await db.insert(shoppingListItems).values(itemsToInsert).returning();
      }

      res.status(201).json({ 
        ok: true,
        success: true, 
        itemsAdded: itemsToInsert.length,
        items: insertedItems,
        scope,
        strategy 
      });

      // Phase 3B: emit engagement event — items added to shopping list
      if (userId && insertedItems.length > 0) {
        emitActivityEvent({
          ownerUserId: String(userId),
          eventType: "shopping_item_added",
          eventClass: "engagement",
          sourceFeature: "shopping_list",
          metadata: { itemCount: insertedItems.length, sourceBuilder: sourceBuilder ?? null, scopeType: scope.type },
        }).catch((err) => console.error("[ActivityEvents]", err.message));
      }
    } catch (error) {
      if (shoppingQuantityFailure(error, req, res)) return;
      if (error instanceof z.ZodError) {
        return res.status(400).json({ ok: false, message: "Invalid Grocery Coach product association" });
      }
      console.error("❌ Shopping list error:", error);
      res.status(500).json({ 
        ok: false, 
        message: "Failed to add to shopping list",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });

  // Holiday Feast Routes
  app.use("/api/holiday-feast", requireAuth, requireActiveAccess, holidayFamilyRecipeRouter);

  // Alcohol logs endpoint now handled by alcoholLogRouter

  // Family Recipe routes
  app.use("/api", familyRecipesRouter);

  // Upload routes
  app.use("/api", uploadsRouter);

  // Object Storage routes (presigned URL uploads)
  registerObjectStorageRoutes(app);

  // Creator Studio routes
  registerCreatorRoutes(app);

  // Profile photo update endpoint - supports both session and token auth
  app.put("/api/users/profile-photo", async (req, res) => {
    try {
      // Support both session-based auth (mobile) and token-based auth
      let userId = (req.session as any)?.userId as string | undefined;
      
      // Fall back to token auth if no session
      if (!userId) {
        const token = req.headers["x-auth-token"] as string;
        if (token) {
          const user = await findUserByValidAuthToken(token);
          userId = user?.id;
        }
      }
      
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { profilePhotoUrl } = req.body;
      if (!profilePhotoUrl || typeof profilePhotoUrl !== "string") {
        return res.status(400).json({ error: "profilePhotoUrl is required" });
      }

      await db.update(users).set({ profilePhotoUrl }).where(eq(users.id, userId));

      res.json({ success: true, profilePhotoUrl });
    } catch (error) {
      console.error("Failed to update profile photo:", error);
      res.status(500).json({ error: "Failed to update profile photo" });
    }
  });

  // DIRECT Holiday Feast route for debugging
  app.post("/api/meals/holiday-feast", async (req, res) => {
    console.log("🎯 DIRECT Holiday Feast route HIT!");
    try {
      const { userId, familyRecipe, cuisineType } = req.body;
      
      // 🚨 ENFORCEMENT GATEWAY: Pre-generation — Tier 1 (allergy) + Tier 2 (religious)
      if (userId) {
        const inputText = [familyRecipe, cuisineType].filter(Boolean).join(' ');
        if (inputText) {
          const enforcement = await runEnforcement({
            userId,
            builderType: "holiday_feast",
            phase: "pre_generation",
            inputText,
          });
          const routeResponse = toRouteResponse(enforcement);
          if (routeResponse.blocked || routeResponse.reviewRequired) {
            return res.status(400).json(routeResponse.errorPayload);
          }
        }
      }
      
      const { generateHolidayFeast } = await import("./services/holidayFeastService");
      const result = await generateHolidayFeast({
        occasion: req.body.occasion || "Christmas",
        servings: req.body.servings || 6,
        counts: req.body.counts || { appetizers: 1, mainDishes: 1, sideDishes: 1, desserts: 1 },
        dietaryRestrictions: req.body.dietaryRestrictions || [],
        cuisineType: req.body.cuisineType,
        budgetLevel: req.body.budgetLevel || "moderate",
        familyRecipe: req.body.familyRecipe,
      });

      // 🚨 POST-GENERATION VALIDATION: Filter unsafe feast items
      if (userId && (result.feast?.length > 0 || result.recipes?.length > 0)) {
        const { loadSafetyProfile, validateGeneratedMeal: validateMeal } = await import('./services/safetyProfileService');
        const profile = await loadSafetyProfile(userId);
        if (profile) {
          // Filter feast items
          const safeFeast = (result.feast || []).filter((item: any) => {
            const mealForValidation = {
              name: item.name || '',
              description: item.description || '',
              ingredients: item.ingredients || [],
              instructions: Array.isArray(item.instructions) ? item.instructions : []
            };
            const validation = validateMeal(mealForValidation, profile);
            if (validation.result === 'BLOCKED') {
              console.log(`🚫 [POST-GENERATION] Filtered feast item "${item.name}" for user ${userId}`);
              return false;
            }
            return true;
          });
          
          // Filter recipes
          const safeRecipes = (result.recipes || []).filter((item: any) => {
            const mealForValidation = {
              name: item.name || '',
              description: item.description || '',
              ingredients: item.ingredients || [],
              instructions: Array.isArray(item.instructions) ? item.instructions : []
            };
            const validation = validateMeal(mealForValidation, profile);
            if (validation.result === 'BLOCKED') {
              console.log(`🚫 [POST-GENERATION] Filtered recipe "${item.name}" for user ${userId}`);
              return false;
            }
            return true;
          });
          
          result.feast = safeFeast;
          result.recipes = safeRecipes;
        }
      }

      res.json({
        holiday: req.body.occasion,
        servings: req.body.servings,
        feast: result.feast || [],
        recipes: result.recipes || [],
        colorTheme: result.colorTheme,
      });
    } catch (error: any) {
      console.error("❌ Holiday feast error:", error);
      res.status(500).json({ error: "Generation failed" });
    }
  });

  // My Progress Routes
  const myProgressRouter = (await import("./routes/myProgress.js")).default;
  app.use("/api/progress", myProgressRouter);

  // Food Log API - Log meals as eaten
  app.post("/api/meal-logs", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const parsed = insertMealLogSchema.parse({ ...req.body, userId: authUserId });
      const mealLog = await storage.createMealLog(parsed);
      res.json(mealLog);
    } catch (error) {
      console.error("Failed to create meal log:", error);
      res.status(500).json({ error: "Failed to log meal" });
    }
  });

  // Get meal logs with infinite query support - used by MealJournalPage
  app.get("/api/meal-logs", requireAuth, async (req, res) => {
    try {
      const { userId, from, to, limit = "50", cursor } = req.query;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!userId) {
        return res.status(400).json({ error: "userId is required" });
      }
      if (String(userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // Convert date strings to Date objects if provided
      const startDate = from ? new Date(from as string) : undefined;
      const endDate = to ? new Date(to as string) : undefined;

      // Get meals with date filtering
      let meals = await storage.getMealLogs(authUserId, startDate, endDate);

      // Apply cursor-based pagination
      const pageSize = parseInt(limit as string);
      let startIndex = 0;

      if (cursor) {
        // Find the index of the item with this cursor
        startIndex = meals.findIndex(meal => meal.id === cursor);
        if (startIndex === -1) startIndex = 0;
        else startIndex++; // Start after the cursor item
      }

      const items = meals.slice(startIndex, startIndex + pageSize);
      const nextCursor = items.length === pageSize && startIndex + pageSize < meals.length 
        ? items[items.length - 1].id 
        : undefined;

      res.json({ items, nextCursor });
    } catch (error) {
      console.error("Failed to get meal logs:", error);
      res.status(500).json({ error: "Failed to get meal logs" });
    }
  });

  // Medical Personalization API - Get personalized meal plan based on user's medical profile
  // 🚨 SAFETY: This endpoint uses template-based generation (not AI) with user.allergies passed to profile
  app.post("/api/weekly-meal-plan/:userId/regenerate", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const userId = authUserId;
      const { mealsPerDay = 3, snacksPerDay = 1, duration = 7 } = req.body;

      // Get user data directly
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Build medical profile from user data - allergies enforced in MedicalPersonalizationService
      const userMedicalProfile = {
        medicalConditions: user.healthConditions || [],
        foodAllergies: user.allergies || [],  // 🚨 SAFETY: Allergies from single source of truth
        dietaryRestrictions: user.dietaryRestrictions || [],
        primaryGoal: user.fitnessGoal || 'weight_loss',
        activityLevel: user.activityLevel || 'moderate',
        customConditions: {}
      };

      // Generate medically personalized meal plan (template-based, respects foodAllergies)
      const { MedicalPersonalizationService } = await import("./medicalPersonalizationService.js");
      const personalizedMealPlan = await MedicalPersonalizationService.generateWeeklyMealPlan(
        userMedicalProfile,
        mealsPerDay,
        snacksPerDay,
        duration
      );

      res.json({ 
        success: true, 
        mealPlan: personalizedMealPlan,
        message: "Meal plan regenerated with medical personalization"
      });
    } catch (error: any) {
      console.error("Error regenerating personalized meal plan:", error);
      res.status(500).json({ error: "Failed to regenerate meal plan", details: error.message });
    }
  });
  // User routes
  app.post("/api/users", (_req, res) => {
    return res.status(410).json({
      code: "LEGACY_USER_CREATION_RETIRED",
      error: "Accounts must be created through the authenticated signup flow.",
    });
  });

  app.get("/api/users/:id", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.id !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const [user] = await db.select().from(users).where(eq(users.id, authUserId)).limit(1);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(user);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  const GENERIC_USER_PROFILE_FIELDS = new Set([
    "firstName",
    "lastName",
    "nickname",
    "age",
    "height",
    "weight",
    "activityLevel",
    "bodyType",
    "birthday",
    "fitnessGoal",
    "dietaryRestrictions",
    "healthConditions",
    "allergies",
    "dislikedFoods",
    "likedFoods",
    "avoidedFoods",
    "preferredSweeteners",
    "avoidSweeteners",
    "timezone",
  ]);

  app.patch("/api/users/:id", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (req.params.id !== authReq.authUser.id) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
      const updates = Object.fromEntries(
        Object.entries(body).filter(([key]) => GENERIC_USER_PROFILE_FIELDS.has(key)),
      );
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          code: "NO_EDITABLE_PROFILE_FIELDS",
          error: "No editable profile fields were provided.",
        });
      }
      const [user] = await db.update(users).set(updates).where(eq(users.id, req.params.id)).returning();
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(user);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // User badges endpoint
  app.get("/api/users/:id/badges", async (req, res) => {
    res.json([]); // Return empty array for now
  });

  // User streak endpoint  
  app.get("/api/users/:id/streak", async (req, res) => {
    res.json({ current: 0, longest: 0 }); // Return zero streak for now
  });

  // User subscription routes
  app.get("/api/users/:id/subscription", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.id !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const [user] = await db.select().from(users).where(eq(users.id, authUserId)).limit(1);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const subscription = {
        plan: user.subscriptionPlan || "basic",
        status: user.subscriptionStatus || "active",
        expiresAt: user.subscriptionExpiresAt,
        features: getFeaturesByPlan(user.subscriptionPlan || "basic")
      };

      res.json(subscription);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/users/:id/subscription", requireAuth, async (req: any, res) => {
    const authReq = req as AuthenticatedRequest;
    if (req.params.id !== authReq.authUser.id) {
      return res.status(403).json({ error: "Forbidden" });
    }
    return res.status(410).json({
      code: "SUBSCRIPTION_MUTATION_RETIRED",
      error: "Subscriptions can only be changed through a verified billing provider.",
    });
  });

  // User preferences routes (notification settings only)
  app.get("/api/users/:id/preferences", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (req.params.id !== authReq.authUser.id) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const [user] = await db.select().from(users).where(eq(users.id, req.params.id)).limit(1);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json({
        notifications: {
          enabled: !!user.notificationsEnabled,
          defaultLeadTimeMinutes: user.notificationDefaultLeadTimeMin ?? 30,
        },
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.put("/api/users/:id/preferences", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (req.params.id !== authReq.authUser.id) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const body = req.body?.notifications || {};
      const allowedUpdate: any = {};
      if (typeof body.enabled === "boolean") allowedUpdate.notificationsEnabled = body.enabled;
      if (typeof body.defaultLeadTimeMinutes === "number") allowedUpdate.notificationDefaultLeadTimeMin = body.defaultLeadTimeMinutes;
      const [user] = await db.update(users).set(allowedUpdate).where(eq(users.id, req.params.id)).returning();
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json({ ok: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // User profile endpoint for AuthContext refresh
  // Uses x-auth-token header for secure authentication
  app.get("/api/user/profile", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      // sponsoredByBusinessId is known from middleware before any DB calls
      const sponsoredByBusinessId = authReq.authUser.sponsoredByBusinessId ?? null;

      // --- 15 s in-process cache ---
      // The dashboard polls this endpoint on every page load.  A short TTL
      // keeps data fresh while eliminating the 660 ms sequential-query cost
      // for the overwhelming majority of requests.
      const { getOrSet: profileGetOrSet, invalidatePrefix: profileInvalidate } =
        await import("./services/queryCache");
      // sponsoredByBusinessId is runtime-computed by middleware on every request
      // (not stored in DB), so it is NOT included in the cached payload.
      const cacheKey = `profile:${userId}`;
      const PROFILE_TTL_MS = 15_000;

      const cached = await profileGetOrSet(cacheKey, PROFILE_TTL_MS, async () => {
        // ------------------------------------------------------------------
        // Run all independent queries IN PARALLEL.
        // Only studios depends on a result from studioMemberships, so that
        // one stays sequential.  Everything else fans out simultaneously,
        // reducing total wall-clock time from ~660 ms → ~120 ms (one round
        // trip instead of six).
        // ------------------------------------------------------------------
        const [
          [user],
          [membership],
          [creatorRow],
          labDrivenConditions,
          physicianLocked,
          activeClientAccessResult,
          recentlyRemovedFromBusinessResult,
        ] = await Promise.all([
          db.select().from(users).where(eq(users.id, userId)).limit(1),
          db.select().from(studioMemberships).where(eq(studioMemberships.clientUserId, userId)),
          db.select({ isActive: creators.isActive, displayName: creators.displayName })
            .from(creators)
            .where(eq(creators.userId, userId))
            .limit(1),
          getLabDrivenConditions(userId),
          getPhysicianLockStatus(userId),
          // Active client invitation
          (async () => {
            try {
              const { businesses: biz, businessInvitations: bi } = await import("./db/schema/business");
              const [inv] = await db
                .select({
                  programName: bi.programName,
                  businessName: biz.name,
                  inviterName: users.username,
                  trialDays: bi.trialDays,
                  acceptedAt: bi.acceptedAt,
                })
                .from(bi)
                .innerJoin(biz, eq(biz.id, bi.businessId))
                .leftJoin(users, eq(users.id, bi.invitedByUserId))
                .where(and(eq(bi.acceptedByUserId, userId), eq(bi.invitationType, "client"), eq(bi.status, "accepted")))
                .orderBy(desc(bi.acceptedAt))
                .limit(1);
              if (!inv?.acceptedAt) return null;
              return {
                programName: inv.programName ?? null,
                businessName: inv.businessName,
                inviterName: inv.inviterName ?? null,
                trialDays: inv.trialDays ?? null,
                acceptedAt: inv.acceptedAt.toISOString(),
              };
            } catch (_) { return null; }
          })(),
          // Recently removed from business — skip if currently sponsored
          (async () => {
            if (sponsoredByBusinessId) return null;
            try {
              const { businesses: biz, businessMembers: bm } = await import("./db/schema/business");
              const [removed] = await db
                .select({ businessId: biz.id, businessName: biz.name, removedAt: bm.removedAt })
                .from(bm)
                .innerJoin(biz, eq(biz.id, bm.businessId))
                .where(and(eq(bm.userId, userId), eq(bm.status, "removed"), isNull(bm.noticeDismissedAt)))
                .orderBy(desc(bm.removedAt))
                .limit(1);
              if (removed?.removedAt) {
                return {
                  businessId: removed.businessId,
                  businessName: removed.businessName,
                  removedAt: removed.removedAt.toISOString(),
                };
              }
            } catch (_) {}
            return null;
          })(),
        ]);

        if (!user) return null; // signals 404 to caller

        // studios depends on membership — one extra round-trip only when the
        // user is a studio member (most regular users skip this entirely).
        let studioMembershipData = null;
        if (membership) {
          const [studio] = await db
            .select()
            .from(studios)
            .where(eq(studios.id, membership.studioId));

          studioMembershipData = {
            studioId: membership.studioId,
            studioName: studio?.name || null,
            studioType: studio?.type || null,
            membershipId: membership.id,
            ownerUserId: studio?.ownerUserId || null,
            status: membership.status,
            // Authoritative source: users.activeBoard (client-owned).
            // studioMemberships.assignedBuilder is a follower cache — never read here.
            assignedBuilder: user.activeBoard ?? null,
          };
        }

        const isCreator = creatorRow?.isActive === true;

        // Compute entitlements from planLookupKey so every subscriber gets the
        // correct feature gates without needing the DB column populated manually.
        const tier = getTierForLookupKey(user.planLookupKey);
        const tierEntitlements: string[] = getEntitlementsForTier(tier);
        const dbEntitlements: string[] = (user.entitlements as string[]) || [];
        const mergedEntitlements = [...new Set([...tierEntitlements, ...dbEntitlements])];
        if (process.env.BILLING_ENFORCED !== "true") {
          mergedEntitlements.push("FULL_ACCESS");
        }

        return {
          user,
          studioMembershipData,
          isCreator,
          creatorDisplayName: creatorRow?.displayName || null,
          mergedEntitlements,
          labDrivenConditions,
          physicianLocked,
          activeClientAccess: activeClientAccessResult,
          recentlyRemovedFromBusiness: recentlyRemovedFromBusinessResult,
        };
      });

      if (cached === null) {
        return res.status(404).json({ error: "User not found" });
      }

      const {
        user,
        studioMembershipData,
        isCreator,
        creatorDisplayName,
        mergedEntitlements,
        labDrivenConditions,
        physicianLocked,
        activeClientAccess,
        recentlyRemovedFromBusiness,
      } = cached as any;

      res.json({
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName || null,
        nickname: user.nickname || null,
        timezone: user.timezone || null,
        timezoneUpdatedAt: user.timezoneUpdatedAt?.toISOString?.() ?? null,
        professionalRole: user.professionalRole || null,
        professionalCategory: user.professionalCategory || null,
        credentialType: user.credentialType || null,
        credentialBody: user.credentialBody || null,
        credentialNumber: user.credentialNumber || null,
        credentialYear: user.credentialYear || null,
        attestationText: user.attestationText || null,
        procareEntryPath: user.procareEntryPath || null,
        attestedAt: user.attestedAt?.toISOString() || null,
        entitlements: authReq.authUser.entitlements,
        // Fresh server-resolved personal grant, never persisted as a paid plan.
        personalClinicalReconciliationEndsAt:
          authReq.authUser.personalClinicalReconciliationEndsAt ?? null,
        // ── Explicit server-side entitlement flags ─────────────────────────
        // Use the same effective plan and policy as requireProCareAccess.
        // Never trust a stale DB entitlement here: it can make the UI claim
        // Studio access while the route correctly returns 403.
        proCareEligible: canAccessProCareStudio({
          billingEnforced: process.env.BILLING_ENFORCED === "true",
          accessTier: authReq.authUser.accessTier,
          planLookupKey: authReq.authUser.planLookupKey,
          sponsoredByBusinessId: authReq.authUser.sponsoredByBusinessId,
          sponsoredProCareAccess: authReq.authUser.sponsoredProCareAccess,
           pilotProCareAccess: authReq.authUser.pilotProCareAccess,
          isInternalAccount:
            authReq.authUser.isFounder ||
            authReq.authUser.isSandbox ||
            authReq.authUser.isTester,
        }),
        proCareAccessSource: authReq.authUser.pilotProCareAccess
          ? "pilot_procare"
          : authReq.authUser.sponsoredProCareAccess
            ? "business_sponsored"
            : canAccessProCareStudio({
                billingEnforced: process.env.BILLING_ENFORCED === "true",
                accessTier: authReq.authUser.accessTier,
                planLookupKey: authReq.authUser.planLookupKey,
                isInternalAccount:
                  authReq.authUser.isFounder ||
                  authReq.authUser.isSandbox ||
                  authReq.authUser.isTester,
              })
              ? (
                  authReq.authUser.isFounder ||
                  authReq.authUser.isSandbox ||
                  authReq.authUser.isTester
                    ? "internal"
                    : "paid_procare"
                )
              : null,
        pilotProCareEndsAt: authReq.authUser.pilotProCareEndsAt?.toISOString() ?? null,
        pilotFullAccess: authReq.authUser.pilotFullAccess,
        pilotProgramName: authReq.authUser.pilotProgramName,
        pilotFullAccessEndsAt: authReq.authUser.pilotFullAccessEndsAt?.toISOString() ?? null,
        monetizationEligible: (() => {
          if (process.env.BILLING_ENFORCED !== "true") return true;
          if (authReq.authUser.accessTier !== "PAID_FULL") return false;
          if (!user.planLookupKey) return true;
          const t = getTierForLookupKey(user.planLookupKey);
          return t === "premium" || t === "ultimate";
        })(),
        planLookupKey: user.planLookupKey,
        personalPlanLookupKey: user.personalPlanLookupKey ?? null,
        personalSubscriptionStatus: user.personalSubscriptionStatus ?? null,
        selectedMealBuilder: user.selectedMealBuilder,
        isTester: user.isTester || false,
        isSandbox: user.isSandbox || false,
        accessTier: authReq.authUser.accessTier,
        profilePhotoUrl: user.profilePhotoUrl || null,
        role: user.role || "client",
        isProCare: user.isProCare || false,
        procareTrainingCompleted: user.procareTrainingCompleted || false,
        phase2GateEnabled: process.env.PHASE2_GATE_ENABLED === "true",
        activeBoard: user.activeBoard || null,
        builderSwitchUnlimited: user.builderSwitchUnlimited || false,
        onboardingCompletedAt: user.onboardingCompletedAt?.toISOString() || null,
        age: user.age || null,
        height: user.height || null,
        weight: user.weight || null,
        activityLevel: normalizeActivityLevel(user.activityLevel),
        fitnessGoal: normalizeFitnessGoal(user.fitnessGoal),
        allergies: user.allergies || [],
        dietaryRestrictions: user.dietaryRestrictions || [],
        healthConditions: user.healthConditions || [],
        dislikedFoods: user.dislikedFoods || [],
        avoidedFoods: user.avoidedFoods || [],
        likedFoods: user.likedFoods || [],
        studioMembership: studioMembershipData,
        medicalConditions: user.medicalConditions || [],
        preferredBuilder: user.preferredBuilder || null,
        flavorPreference: user.flavorPreference || null,
        heatPreference: user.heatPreference || null,
        sweetenerPreferences: user.sweetenerPreferences || [],
        palateSpiceTolerance: user.palateSpiceTolerance || null,
        palateSeasoningIntensity: user.palateSeasoningIntensity || null,
        palateFlavorStyle: user.palateFlavorStyle || null,
        hasAllergyPin: !!user.safetyPinHash,
        fontSizePreference: user.fontSizePreference || "standard",
        defaultStarchMealsPerDay: user.defaultStarchMealsPerDay ?? null,
        starchDistributionStrategy: user.starchDistributionStrategy ?? null,
        clinicalContextResponse: user.clinicalContextResponse ?? null,
        clinicalContextCategories: (user.clinicalContextCategories as string[]) ?? [],
        dailyCalorieTarget: user.dailyCalorieTarget ?? null,
        dailyProteinTarget: user.dailyProteinTarget ?? null,
        dailyCarbsTarget: user.dailyCarbsTarget ?? null,
        dailyStarchyCarbsTarget: user.dailyStarchyCarbsTarget ?? null,
        dailyFibrousCarbsTarget: user.dailyFibrousCarbsTarget ?? null,
        dailyFatTarget: user.dailyFatTarget ?? null,
        goalType: user.goalType ?? null,
        goalTarget: user.goalTarget ?? null,
        goalTimelineWeeks: user.goalTimelineWeeks ?? null,
        goalStartDate: user.goalStartDate?.toISOString() ?? null,
        availabilityStatus: (user as any).availabilityStatus ?? null,
        backAt: (user as any).backAt?.toISOString?.() ?? (user as any).backAt ?? null,
        oncologySupportIntent: user.oncologySupportIntent ?? null,
        specialtyCondition: user.specialtyCondition ?? null,
        specialtyConditions: normalizeClinicalProtocols([
          ...(user.specialtyConditions ?? []), ...(user.specialtyCondition ? [user.specialtyCondition] : []),
        ]),
        thyroidType: (user as any).thyroidType ?? null,
        thyroidMedication: user.thyroidMedication ?? null,
        oncologySupportContext: user.oncologySupportContext ?? null,
        labDrivenConditions,
        physicianLocked,
        activeSystem: user.activeSystem || null,
        isCreator,
        creatorDisplayName,
        cuisinePreference: user.cuisinePreference || null,
        cuisineIntensity: user.cuisineIntensity || null,
        isAdmin: user.isAdmin || false,
        measurementSystem: (user as any).measurementSystem || "auto",
        countryCode: (user as any).countryCode || "US",
        preferredLanguage: (user as any).preferredLanguage || "auto",
        pregnancyStage: (user as any).pregnancyStage ?? null,
        pregnancyDueDate: (user as any).pregnancyDueDate ?? null,
        pregnancySupportContext: (user as any).pregnancySupportContext ?? null,
        performanceContext: (user as any).performanceContext ?? null,
        competitionPrepContext: (user as any).competitionPrepContext ?? null,
        activeProtocolTrack: (user as any).activeProtocolTrack ?? null,
        weeklyTrainingSchedule: (user as any).weeklyTrainingSchedule ?? null,
        performanceProtocolConfig: (user as any).performanceProtocolConfig ?? null,
        performanceModeEnabled: (user as any).performanceModeEnabled ?? false,
        alphaGalProfile: (user as any).alphaGalProfile ?? null,
        trialEndsAt: user.trialEndsAt?.toISOString() ?? null,
        trialStartedAt: (user as any).trialStartedAt?.toISOString?.() ?? (user as any).trialStartedAt ?? null,
        trialSource: (user as any).trialSource ?? null,
        trialAccessType: (user as any).trialAccessType ?? null,
        isTrialActive: !!(user.trialEndsAt && !user.planLookupKey && user.trialEndsAt > new Date()),
        daysRemaining: (() => {
          if (!user.trialEndsAt || user.planLookupKey) return 0;
          const ms = user.trialEndsAt.getTime() - Date.now();
          return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
        })(),
        trialTier: (user.trialEndsAt && !user.planLookupKey && user.trialEndsAt > new Date())
          ? TRIAL_UNLOCKS_TIER : null,
        // Business sponsorship — from middleware (not cached), always fresh
        sponsoredByBusinessId,
        sponsoredByBusinessName: authReq.authUser.sponsoredByBusinessName ?? null,
        activeClientAccess,
        recentlyRemovedFromBusiness,
      });
    } catch (error: any) {
      console.error("Error fetching user profile:", error);
      res.status(500).json({ error: "Failed to fetch user profile" });
    }
  });

  // PATCH /api/user/preferences — saves measurement system and country code preferences
  app.patch("/api/user/preferences", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const ALLOWED_SYSTEMS = ["auto", "imperial", "metric"];

      const { measurementSystem, countryCode, preferredLanguage } = req.body;

      const updates: Record<string, any> = {};
      if (measurementSystem !== undefined) {
        if (!ALLOWED_SYSTEMS.includes(measurementSystem)) {
          return res.status(400).json({ error: "Invalid measurementSystem. Must be 'auto', 'imperial' or 'metric'." });
        }
        updates.measurementSystem = measurementSystem;
      }
      if (countryCode !== undefined) {
        if (!isSupportedCountry(countryCode)) {
          return res.status(400).json({ error: `Invalid countryCode. Supported countries: ${SUPPORTED_COUNTRIES.join(", ")}.` });
        }
        updates.countryCode = countryCode;
      }
      if (preferredLanguage !== undefined) {
        const ALLOWED_LANGS = ["auto","en","es","fr","de","it","pt","zh","ja","ko","ar","hi","ru","vi","tl"];
        if (!ALLOWED_LANGS.includes(preferredLanguage)) {
          return res.status(400).json({ error: "Invalid preferredLanguage." });
        }
        updates.preferredLanguage = preferredLanguage;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid fields to update." });
      }

      await db.update(users).set(updates).where(eq(users.id, userId));
      const { invalidatePrefix } = await import("./services/queryCache");
      invalidatePrefix(`profile:${userId}`);
      console.log(`[Preferences] User ${userId} updated: ${JSON.stringify(updates)}`);
      res.json({ success: true, ...updates });
    } catch (error: any) {
      console.error("Error updating user preferences:", error);
      res.status(500).json({ error: "Failed to update preferences" });
    }
  });

  // PATCH /api/user/specialty-condition
  app.use("/api/user", cardiacLabChoiceRouter());
  app.use("/api/clinical-protocols", effectiveClinicalProtocolsRouter());

  // PATCH /api/user/specialty-condition
  // Saves the user's self-selected specialty health protocol(s).
  // Accepts: { condition: string } (single, backward-compat) OR { conditions: string[] } (multi)
  // Allowed values: 'renal' | 'cardiac' | 'liver-disease' | 'liver-support' | 'oncology-support' | 'thyroid-support' | 'hormone-optimization'
  //
  // THREE-TIER HIERARCHY ENFORCEMENT:
  //   Tier 1 — Physician lock:  reject if active studio membership with assigned builder
  //   Tier 2 — Lab value lock:  reject if the change would REMOVE a lab-driven condition
  //   Tier 3 — Self-select:     allowed only when Tiers 1 and 2 are not in play
  app.patch("/api/user/specialty-condition", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      let { condition, conditions, oncologySupport, oncologyEnabled } = req.body;
      if (oncologyEnabled !== undefined && typeof oncologyEnabled !== "boolean") {
        return res.status(400).json({
          error: "invalid_oncology_selection",
          message: oncologyDisplayCopy(
            "invalid_oncology_selection",
            authReq.authUser.preferredLanguage,
          ),
        });
      }
      if (Array.isArray(conditions)) conditions = normalizeClinicalProtocols(conditions);
      if (typeof condition === "string") condition = normalizeClinicalProtocols([condition])[0];
      if (!PREGNANCY_CUSTOMER_AVAILABLE) {
        const [stored] = await db.select({
          conditions: users.specialtyConditions,
          primary: users.specialtyCondition,
        }).from(users).where(eq(users.id, userId)).limit(1);
        const current = Array.from(new Set([...(stored?.conditions ?? []), ...(stored?.primary ? [stored.primary] : [])]));
        const requested = conditions === undefined ? (condition ? [condition] : []) : conditions;
        if (Array.isArray(requested)) {
          try {
            const retained = retainPregnancySupport(requested, current);
            if (conditions !== undefined || current.includes("pregnancy-support")) conditions = retained;
          } catch {
            return res.status(403).json({ code: "pregnancy_coming_soon", error: PREGNANCY_PAUSE_MESSAGE });
          }
        }
      }
      // ── Tier 1: Physician lock ────────────────────────────────────────────
      const physicianLocked = await getPhysicianLockStatus(userId, true);
      if (physicianLocked) {
        return res.status(403).json({
          error: "physician_locked",
          message: oncologyDisplayCopy(
            "specialty_physician_locked",
            authReq.authUser.preferredLanguage,
          ),
        });
      }

      // ── Tier 2: Lab-value lock — preserve lab-driven conditions ─────────────
      // Measurements remain intact regardless of the member's nutrition choice.
      // Saved measurements inform recommendations; only an explicit choice
      // activates nutrition. Physician authority was checked above.

      // ── Tier 3: Self-select — apply the change ────────────────────────────
      // Multi-condition path: conditions[]
      if (conditions !== undefined) {
        if (!Array.isArray(conditions)) return res.status(400).json({ error: "conditions must be an array" });
        // Both runtimes validate legacy retention against the locked
        // authoritative row, never against client claims.
        if (conditions.includes("alpha-gal-syndrome")) {
          const [alphaGal] = await db.select({ profile: users.alphaGalProfile })
            .from(users).where(eq(users.id, userId)).limit(1);
          if (!alphaGal?.profile?.profileComplete) {
            return res.status(409).json({
              error: "alpha_gal_profile_required",
              message: "Complete and save Alpha-gal details before activating this allergy protocol.",
            });
          }
        }
        if (conditions.includes("pregnancy-support")) {
          const [pregnancy] = await db.select({ stage: users.pregnancyStage })
            .from(users).where(eq(users.id, userId)).limit(1);
          if (!pregnancy?.stage) {
            return res.status(409).json({
              error: "pregnancy_setup_required",
              message: "Choose a pregnancy support stage before activating this protocol.",
            });
          }
        }
        // Persist the explicit selection, never automatically activate raw lab signals.
        const merged = Array.from(new Set<string>(conditions));
        const saved = await saveConsumerSpecialtySupport(userId, merged, oncologySupport, oncologyEnabled);
        return res.json({ ok: true, specialtyConditions: saved.conditions, specialtyCondition: saved.conditions[0] ?? null, oncologySupportContext: saved.context });
      }
      if (condition === "pregnancy-support") {
        const [pregnancy] = await db.select({ stage: users.pregnancyStage })
          .from(users).where(eq(users.id, userId)).limit(1);
        if (!pregnancy?.stage) {
          return res.status(409).json({
            error: "pregnancy_setup_required",
            message: "Choose a pregnancy support stage before activating this protocol.",
          });
        }
      }
      if (condition === "alpha-gal-syndrome") {
        const [alphaGal] = await db.select({ profile: users.alphaGalProfile })
          .from(users).where(eq(users.id, userId)).limit(1);
        if (!alphaGal?.profile?.profileComplete) {
          return res.status(409).json({
            error: "alpha_gal_profile_required",
            message: "Complete and save Alpha-gal details before activating this allergy protocol.",
          });
        }
      }

      // Single-condition path: backward compat
      // Validate against the locked row, preserving established support settings.
      const baseArray = condition ? [condition] : [];
      const newArray = Array.from(new Set(baseArray));
      const saved = await saveConsumerSpecialtySupport(userId, newArray, oncologySupport, oncologyEnabled);
      return res.json({ ok: true, specialtyCondition: saved.conditions[0] ?? null, specialtyConditions: saved.conditions, oncologySupportContext: saved.context });
    } catch (error: any) {
      if (error instanceof ConsumerOncologyError) {
        const displayKeys: Record<string, OncologyDisplayKey> = {
          invalid_oncology_selection: "invalid_oncology_selection",
          invalid_oncology_profile: "invalid_oncology_profile",
          physician_locked: "physician_locked",
          unverified_oncology_owner: "unverified_oncology_owner",
          clinical_review_required: "clinical_review_required",
          user_not_found: "user_not_found",
        };
        const displayKey = error.displayKey ??
          (Object.prototype.hasOwnProperty.call(displayKeys, error.code)
            ? displayKeys[error.code]
            : undefined);
        const preference =
          (req as AuthenticatedRequest).authUser?.preferredLanguage;

        return res.status(error.status).json({
          error: error.code,
          message: displayKey
            ? oncologyDisplayCopy(displayKey, preference)
            : error.message,
        });
      }
      console.error("[specialty-condition PATCH]", error);
      res.status(500).json({ error: "Failed to save specialty condition" });
    }
  });

  // PUT /api/pro/thyroid-type/:userId
  // ProCare: physician assigns or clears the thyroid subtype for a client.
  // Narrows the Thyroid Support protocol to subtype-specific guidance at generation time.
  app.put("/api/pro/thyroid-type/:userId", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const physicianId = authReq.authUser.id;
      const clientUserId = req.params.userId;
      if (authReq.authUser.professionalRole !== "physician") {
        return res.status(403).json({ error: "Physician role required" });
      }
      try {
        const { verifyPhysicianClientAccess } = await import("./services/procareAccessService");
        if (!(await verifyPhysicianClientAccess(physicianId, clientUserId))) {
          return res.status(403).json({ error: "No active physician relationship for this client" });
        }
        const { clinicalFunctionNeedsLicense, LICENSE_REQUIRED_MESSAGE } = await import("./services/licenseGate");
        if (await clinicalFunctionNeedsLicense(physicianId, authReq.authUser.professionalRole)) {
          return res.status(403).json({ code: "LICENSE_REQUIRED", error: LICENSE_REQUIRED_MESSAGE });
        }
      } catch (error) {
        const { handleOrgIsolationError } = await import("./lib/orgIsolation");
        if (handleOrgIsolationError(error, res)) return;
        throw error;
      }
      const ALLOWED_TYPES = ["hypothyroid", "hyperthyroid", "hashimotos"];
      const { thyroidType } = req.body;
      if (thyroidType != null && !ALLOWED_TYPES.includes(thyroidType)) return res.status(400).json({ error: "Invalid thyroid subtype." });
      const value = thyroidType === null || thyroidType === undefined
        ? null
        : ALLOWED_TYPES.includes(thyroidType) ? thyroidType : null;

      await db.transaction(async tx => {
        const [current] = await tx.select({ id: users.id }).from(users)
          .where(eq(users.id, clientUserId)).for("update").limit(1);
        if (!current) throw new Error("Clinical profile unavailable.");
        await tx.update(users).set({ thyroidType: value }).where(eq(users.id, clientUserId));
        const { recordClinicalProtocolDecision } = await import("./services/clinicalProtocolProvenance");
        await recordClinicalProtocolDecision(tx, clientUserId, "thyroid-support",
          value ? "accepted" : "removed", "physician");
      });
      console.log(`[pro/thyroid-type] Physician ${physicianId} set thyroidType → ${value ?? "cleared"} for user ${clientUserId}`);
      res.json({ ok: true, thyroidType: value });
    } catch (error: any) {
      console.error("[pro/thyroid-type PUT]", error);
      res.status(500).json({ error: "Failed to update thyroid type" });
    }
  });

  // PUT /api/pro/hormone-optimization/:userId
  // ProCare: physician assigns or removes Hormone Optimization for a client.
  // Adds or removes "hormone-optimization" from the client's specialtyConditions.
  app.put("/api/pro/hormone-optimization/:userId", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const physicianId = authReq.authUser.id;
      const clientUserId = req.params.userId;
      const { active } = req.body;
      if (authReq.authUser.professionalRole !== "physician") {
        return res.status(403).json({ error: "Physician role required" });
      }
      try {
        const { verifyPhysicianClientAccess } = await import("./services/procareAccessService");
        if (!(await verifyPhysicianClientAccess(physicianId, clientUserId))) {
          return res.status(403).json({ error: "No active physician relationship for this client" });
        }
        const { clinicalFunctionNeedsLicense, LICENSE_REQUIRED_MESSAGE } = await import("./services/licenseGate");
        if (await clinicalFunctionNeedsLicense(physicianId, authReq.authUser.professionalRole)) {
          return res.status(403).json({ code: "LICENSE_REQUIRED", error: LICENSE_REQUIRED_MESSAGE });
        }
      } catch (error) {
        const { handleOrgIsolationError } = await import("./lib/orgIsolation");
        if (handleOrgIsolationError(error, res)) return;
        throw error;
      }

      if (typeof active !== "boolean") return res.status(400).json({ error: "An explicit active boolean is required." });
      const next = await db.transaction(async tx => {
        const [clientRow] = await tx.select({
          specialtyConditions: users.specialtyConditions, specialtyCondition: users.specialtyCondition,
        }).from(users).where(eq(users.id, clientUserId)).for("update").limit(1);
        if (!clientRow) throw new Error("Clinical profile unavailable.");
        const { changeClinicalProtocols } = await import("@shared/clinicalProtocolIdentity");
        const conditions = changeClinicalProtocols([
          ...(clientRow.specialtyConditions ?? []), ...(clientRow.specialtyCondition ? [clientRow.specialtyCondition] : []),
        ], "hormone-optimization", active ? "accepted" : "removed");
        await tx.update(users).set({ specialtyConditions: conditions, specialtyCondition: conditions[0] ?? null })
          .where(eq(users.id, clientUserId));
        const { recordClinicalProtocolDecision } = await import("./services/clinicalProtocolProvenance");
        await recordClinicalProtocolDecision(tx, clientUserId, "hormone-optimization",
          active ? "accepted" : "removed", "physician");
        return conditions;
      });

      console.log(`[pro/hormone-optimization] Physician ${physicianId} ${active ? "assigned" : "removed"} hormone-optimization for user ${clientUserId}`);
      res.json({ ok: true, active: !!active, specialtyConditions: next });
    } catch (error: any) {
      console.error("[pro/hormone-optimization PUT]", error);
      res.status(500).json({ error: "Failed to update hormone optimization directive" });
    }
  });

  // PATCH /api/user/thyroid-type
  // Saves the user's thyroid condition subtype ('hypothyroid' | 'hyperthyroid' | 'hashimotos' | null).
  // Narrows the Thyroid Support protocol to subtype-specific guidance blocks at generation time.
  app.patch("/api/user/thyroid-type", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { getPhysicianLockStatus: thyroidAuthorityLocked } = await import("./services/labProtocolOwnership");
      if (await thyroidAuthorityLocked(userId, true)) {
        return res.status(403).json({ code: "clinical_review_required", error: "Your care team must review changes to physician-directed thyroid settings." });
      }
      const ALLOWED_TYPES = ["hypothyroid", "hyperthyroid", "hashimotos"];
      const { thyroidType } = req.body;
      if (thyroidType != null && !ALLOWED_TYPES.includes(thyroidType)) return res.status(400).json({ error: "Invalid thyroid subtype." });
      const value = thyroidType === null || thyroidType === undefined
        ? null
        : ALLOWED_TYPES.includes(thyroidType) ? thyroidType : null;
      await db.transaction(async tx => {
        const [current] = await tx.select({ id: users.id }).from(users)
          .where(eq(users.id, userId)).for("update").limit(1);
        if (!current) throw new Error("Clinical profile unavailable.");
        if (await thyroidAuthorityLocked(userId, true)) throw new Error("Clinical authority changed. Your care team must review this change.");
        await tx.update(users).set({ thyroidType: value }).where(eq(users.id, userId));
        const { recordClinicalProtocolDecision } = await import("./services/clinicalProtocolProvenance");
        await recordClinicalProtocolDecision(tx, userId, "thyroid-support",
          value ? "accepted" : "removed", "self");
      });
      console.log(`[thyroid-type] User ${userId} set → ${value ?? "cleared"}`);
      res.json({ ok: true, thyroidType: value });
    } catch (error: any) {
      console.error("[thyroid-type PATCH]", error);
      res.status(500).json({ error: "Failed to save thyroid type" });
    }
  });

  // PATCH /api/user/thyroid-medication
  // Saves the name/dosage of the user's thyroid medication (e.g. "Levothyroxine 50mcg").
  // Free-text field; no normalization — stored verbatim for physician review.
  app.patch("/api/user/thyroid-medication", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { medication } = req.body;
      const value = typeof medication === "string" ? medication.trim() || null : null;
      await db.update(users).set({ thyroidMedication: value } as any).where(eq(users.id, userId));
      console.log(`[thyroid-medication] User ${userId} set → ${value ?? "cleared"}`);
      res.json({ ok: true, thyroidMedication: value });
    } catch (error: any) {
      console.error("[thyroid-medication PATCH]", error);
      res.status(500).json({ error: "Failed to save thyroid medication" });
    }
  });

  // PATCH /api/user/alpha-gal-profile
  // Persists the user's Alpha-gal Syndrome clinical sub-profile (dairyTolerance,
  // gelatinRestriction, severeReactionHistory, diagnosisStatus) to the alphaGalProfile JSONB column.
  // Does NOT touch healthConditions — activation/deactivation is controlled via specialtyConditions.
  // Profile data is preserved even when the condition is deactivated so the user doesn't lose
  // their clinical answers if they accidentally uncheck Alpha-gal.
  app.patch("/api/user/alpha-gal-profile", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { profile } = req.body;
      if (await getPhysicianLockStatus(userId)) {
        return res.status(403).json({
          error: "physician_locked",
          message: "Your clinical profile is controlled by your physician and cannot be changed here.",
        });
      }

      if (!profile || typeof profile !== "object") {
        return res.status(400).json({ error: "profile object is required" });
      }

      const VALID_DIAGNOSIS = ["diagnosed", "being_evaluated", "no"];
      const VALID_TOLERANCE = ["yes", "no", "unsure"];

      const validProfile = {
        diagnosisStatus: VALID_DIAGNOSIS.includes(profile.diagnosisStatus) ? profile.diagnosisStatus : "no",
        dairyTolerance: VALID_TOLERANCE.includes(profile.dairyTolerance) ? profile.dairyTolerance : "unsure",
        gelatinRestriction: VALID_TOLERANCE.includes(profile.gelatinRestriction) ? profile.gelatinRestriction : "unsure",
        severeReactionHistory: VALID_TOLERANCE.includes(profile.severeReactionHistory) ? profile.severeReactionHistory : "unsure",
        profileComplete: true,
        activatedAt: typeof profile.activatedAt === "string" ? profile.activatedAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await db.update(users)
        .set({ alphaGalProfile: validProfile } as any)
        .where(eq(users.id, userId));

      console.log(`[alpha-gal-profile] User ${userId} profile saved (diagnosis=${validProfile.diagnosisStatus})`);
      res.json({ ok: true, alphaGalProfile: validProfile });
    } catch (error: any) {
      console.error("[alpha-gal-profile PATCH]", error);
      res.status(500).json({ error: "Failed to save Alpha-gal profile" });
    }
  });

  // Retire former physician authority without deleting patient history.
  app.delete("/api/user/physician-protocol/oncology", requireAuth, async (req: any, res) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.authUser.id;
    const preference = authReq.authUser.preferredLanguage;

    try {
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"procare-client:" + userId}))`);

        const [user] = await tx.select({
          isProCare: users.isProCare,
          context: users.oncologySupportContext,
        }).from(users).where(eq(users.id, userId)).for("update").limit(1);

        if (!user) return { status: 404, key: "user_not_found" } as const;

        if (user.isProCare) {
          return { status: 403, key: "physician_locked" } as const;
        }

        const context = user.context;

        if (!context || (context.source === "self" && !context.locked)) {
          return { status: 200 } as const;
        }

        if (context.source !== "physician" || !context.updatedBy) {
          return { status: 409, key: "unverified_oncology_owner" } as const;
        }

        const activeLinks = await tx.select({ id: clientLinks.id })
          .from(clientLinks)
          .where(and(
            eq(clientLinks.clientUserId, userId),
            eq(clientLinks.active, true),
          )).limit(1);

        const activeMemberships = await tx.select({ id: studioMemberships.id })
          .from(studioMemberships)
          .where(and(
            eq(studioMemberships.clientUserId, userId),
            eq(studioMemberships.status, "active"),
          )).limit(1);

        const activeCareTeam = await tx.select({ id: careTeamMember.id })
          .from(careTeamMember)
          .where(and(
            eq(careTeamMember.userId, userId),
            eq(careTeamMember.proUserId, context.updatedBy),
            eq(careTeamMember.status, "active"),
          )).limit(1);

        if (activeLinks.length || activeMemberships.length || activeCareTeam.length) {
          return { status: 403, key: "physician_locked" } as const;
        }

        const transition = retireOncologyPhysicianAuthority(
          context, context.updatedBy, new Date().toISOString(),
        );

        if (!transition.changed) {
          return { status: 409, key: "unverified_oncology_owner" } as const;
        }

        await tx.update(users)
          .set({ oncologySupportContext: transition.context })
          .where(eq(users.id, userId));

        return { status: 200 } as const;
      });

      if (result.status !== 200) {
        return res.status(result.status).json({
          error: result.key === "physician_locked" ? "PHYSICIAN_LOCKED" : result.key,
          message: oncologyDisplayCopy(result.key, preference),
        });
      }

      return res.json({ ok: true });
    } catch (error: any) {
      console.error("[physician-protocol/oncology DELETE]", error);
      return res.status(500).json({
        error: "update_failed",
        message: oncologyDisplayCopy("update_failed", preference),
      });
    }
  });

  // User profile update endpoint - saves onboarding/profile data
  // CRITICAL: This is the single source of truth for allergies, dietary restrictions, etc.
  app.put("/api/users/profile", requireAuth, async (req: any, res) => {
    const _startMs = Date.now();
    const _step = req.body?.fromOnboarding ? (req.body?._step || "unknown_onboarding_step") : "settings";
    try {
      const validation = validateProfilePayload(req.body);
      if (!validation.valid) {
        console.warn(`[profile] 400 validation_failed — step: ${_step}, missing: ${validation.missing?.join(", ")}`);
        return res.status(400).json({
          error: `Profile payload missing required fields: ${validation.missing?.join(", ")}`,
          code: "VALIDATION_FAILED",
          step: _step,
        });
      }

      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      console.log(`[profile] PUT start — userId: ${userId}, step: ${_step}, fields: ${Object.keys(req.body).filter(k => k !== 'fromOnboarding' && k !== '_step').join(", ")}`);
      
      const {
        firstName,
        lastName,
        nickname,
        email,
        age,
        height,
        weight,
        weightUnit,
        activityLevel,
        fitnessGoal,
        dietaryRestrictions,
        allergies,
        healthConditions,
        dislikedFoods,
        likedFoods,
        medicalConditions,
        preferredBuilder,
        flavorPreference,
        heatPreference,
        sweetenerPreferences,
        avoidedFoods,
        palateSpiceTolerance,
        palateSeasoningIntensity,
        palateFlavorStyle,
        goalType,
        goalTarget,
        goalTimelineWeeks,
        goalStartDate,
        cuisinePreference,
        cuisineIntensity,
        performanceOverlay,
        performanceControlMode,
        fontSizePreference,
        narrationSpeedPreference,
        timezone,
        timezoneChangeConfirmed,
      } = req.body;
      
      // Build update object with only provided fields
      const updateData: any = {};
      if (firstName !== undefined) updateData.firstName = firstName;
      if (lastName !== undefined) updateData.lastName = lastName;
      if (nickname !== undefined) updateData.nickname = nickname;
      if (email !== undefined && email.trim()) {
        const { accountEmailUniquenessEnabled } = await import("./services/accountEmailUniqueness");
        if (accountEmailUniquenessEnabled()) {
          // Email is login identity, not an ordinary profile field. Use the MFA-reviewed
          // identity-change route until mailbox-verification self-service is available.
          const [identityOwner] = await db.select({ email: users.email }).from(users)
            .where(eq(users.id, userId)).limit(1);
          if (!identityOwner || email.trim().toLowerCase() !== identityOwner.email.trim().toLowerCase()) {
            return res.status(409).json({
              code: "EMAIL_CHANGE_VERIFICATION_REQUIRED",
              error: "Email changes require verified account-identity review. Your current sign-in email has not changed.",
            });
          }
        } else {
          updateData.email = email.trim();
        }
      }
      // Keep display name in sync with firstName/lastName
      if (firstName !== undefined || lastName !== undefined) {
        const [currentUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        const newFirst = firstName !== undefined ? firstName : (currentUser?.firstName || '');
        const newLast = lastName !== undefined ? lastName : (currentUser?.lastName || '');
        updateData.name = [newFirst, newLast].filter(Boolean).join(' ');
      }
      if (age !== undefined) updateData.age = age;
      if (height !== undefined) updateData.height = height;
      if (weight !== undefined) {
        // users.weight is ALWAYS stored in kg.
        // parseWeightToKg() requires an explicit weightUnit — no silent unit
        // assumptions that could corrupt the column with a raw lbs value.
        const { parseWeightToKg } = await import("./lib/weightUnit");
        const parsed = parseWeightToKg(weight, weightUnit);
        if (!parsed.ok) {
          const { status, error, code } = parsed as { ok: false; status: number; error: string; code: string };
          return res.status(status).json({ error, code });
        }
        updateData.weight = parsed.weightKg;
      }
      if (activityLevel !== undefined) updateData.activityLevel = activityLevel;
      if (fitnessGoal !== undefined) updateData.fitnessGoal = fitnessGoal;
      if (dietaryRestrictions !== undefined) updateData.dietaryRestrictions = dietaryRestrictions;
      if (medicalConditions !== undefined) updateData.medicalConditions = medicalConditions;
      if (preferredBuilder !== undefined) updateData.preferredBuilder = preferredBuilder;
      if (flavorPreference !== undefined) updateData.flavorPreference = flavorPreference;
      if (heatPreference !== undefined) updateData.heatPreference = heatPreference;
      if (sweetenerPreferences !== undefined) {
        // Normalize legacy vocabulary (old onboarding stored "sugar"/"avoid"/"monk-fruit")
        const normalizeSweetener = (v: string): string => {
          if (v === "sugar") return "regular_sugar";
          if (v === "avoid") return "avoid_sweeteners";
          if (v === "monk-fruit") return "monk_fruit";
          return v;
        };
        const normalizedPrefs = (sweetenerPreferences as string[]).map(normalizeSweetener);
        updateData.sweetenerPreferences = normalizedPrefs;
        // Bridge to AI-facing columns so every generator sees the user's choices
        if (normalizedPrefs.includes("avoid_sweeteners")) {
          updateData.preferredSweeteners = [];
          updateData.avoidSweeteners = ["all sweeteners"];
        } else if (normalizedPrefs.length > 0) {
          updateData.preferredSweeteners = normalizedPrefs;
          updateData.avoidSweeteners = normalizedPrefs.includes("regular_sugar")
            ? []
            : ["white sugar", "brown sugar", "cane sugar", "raw sugar", "granulated sugar",
               "demerara sugar", "turbinado sugar", "coconut sugar", "powdered sugar",
               "agave", "agave nectar", "maple syrup", "corn syrup", "molasses"];
        } else {
          updateData.preferredSweeteners = [];
          updateData.avoidSweeteners = [];
        }
      }
      if (avoidedFoods !== undefined) updateData.avoidedFoods = avoidedFoods;
      if (palateSpiceTolerance !== undefined) updateData.palateSpiceTolerance = palateSpiceTolerance;
      if (palateSeasoningIntensity !== undefined) updateData.palateSeasoningIntensity = palateSeasoningIntensity;
      if (palateFlavorStyle !== undefined) updateData.palateFlavorStyle = palateFlavorStyle;
      if (goalType !== undefined) updateData.goalType = goalType;
      if (goalTarget !== undefined) updateData.goalTarget = goalTarget;
      if (goalTimelineWeeks !== undefined) updateData.goalTimelineWeeks = goalTimelineWeeks;
      if (goalStartDate !== undefined) updateData.goalStartDate = goalStartDate ? new Date(goalStartDate) : null;
      if (cuisinePreference !== undefined) updateData.cuisinePreference = cuisinePreference;
      if (cuisineIntensity !== undefined) updateData.cuisineIntensity = cuisineIntensity;
      if (performanceOverlay !== undefined) updateData.performanceOverlay = performanceOverlay;
      if (performanceControlMode !== undefined) updateData.performanceControlMode = performanceControlMode;
      if (fontSizePreference !== undefined) {
        if (!["standard", "large", "xl"].includes(fontSizePreference)) {
          return res.status(400).json({
            error: "Invalid font size preference",
            code: "INVALID_FONT_SIZE_PREFERENCE",
          });
        }
        updateData.fontSizePreference = fontSizePreference;
      }
      if (narrationSpeedPreference !== undefined) {
        if (!["0.75", "1.0", "1.25", "1.5"].includes(narrationSpeedPreference)) {
          return res.status(400).json({
            error: "Invalid narration speed preference",
            code: "INVALID_NARRATION_SPEED_PREFERENCE",
          });
        }
        updateData.narrationSpeedPreference = narrationSpeedPreference;
      }
      if (timezone !== undefined) {
        if (!isValidIanaTimezone(timezone)) {
          return res.status(400).json({
            error: "Invalid IANA timezone",
            code: "INVALID_TIMEZONE",
          });
        }
        if (timezoneChangeConfirmed !== true) {
          return res.status(400).json({
            error: "Timezone changes require explicit confirmation",
            code: "TIMEZONE_CONFIRMATION_REQUIRED",
          });
        }
        updateData.timezone = timezone;
        updateData.timezoneUpdatedAt = new Date();
      }
      
      if (allergies !== undefined) {
        const [currentUser] = await db.select({
          allergies: users.allergies,
          safetyPinHash: users.safetyPinHash,
          onboardingCompletedAt: users.onboardingCompletedAt,
        })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        
        const currentAllergies = (currentUser?.allergies || []).sort().join(",");
        const newAllergies = (Array.isArray(allergies) ? allergies : []).sort().join(",");
        
        const authorizedOnboardingBootstrap =
          isOnboardingAllergyBootstrapAuthorized(
            req.body.fromOnboarding,
            currentUser?.onboardingCompletedAt,
          );
        if (currentAllergies !== newAllergies && currentUser?.safetyPinHash && !authorizedOnboardingBootstrap) {
          const allergyEditToken = req.body.allergyEditToken;
          if (!allergyEditToken) {
            return res.status(403).json({ 
              error: "Allergy changes require PIN verification",
              code: "ALLERGY_PIN_REQUIRED"
            });
          }
          
          const tokenValidation = validateAllergyEditToken(allergyEditToken, userId);
          if (!tokenValidation.valid) {
            return res.status(403).json({ 
              error: tokenValidation.error || "Invalid or expired allergy edit token",
              code: "ALLERGY_TOKEN_INVALID"
            });
          }
        }
        
        updateData.allergies = allergies;
      }
      if (healthConditions !== undefined) updateData.healthConditions = healthConditions;
      if (dislikedFoods !== undefined) updateData.dislikedFoods = dislikedFoods;
      if (likedFoods !== undefined) updateData.likedFoods = likedFoods;
      
      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({ error: "No fields to update" });
      }
      
      const [updatedUser] = await db.update(users)
        .set(updateData)
        .where(eq(users.id, userId))
        .returning();
      
      if (!updatedUser) {
        return res.status(404).json({ error: "User not found" });
      }

      // Drizzle's .set() silently drops columns whose TS type is narrower than the
      // runtime updateData object. Write preferred_sweeteners + avoid_sweeteners
      // via raw SQL so the AI-facing columns are always populated from the bridge.
      // IMPORTANT: pass as a PostgreSQL array literal string (e.g. "{equal,splenda}")
      // not a JS array — Drizzle sql`` expands arrays into individual bind params
      // which breaks the ::text[] cast syntax.
      if (updateData.preferredSweeteners !== undefined) {
        const preferredArr = updateData.preferredSweeteners as string[];
        const avoidArr = (updateData.avoidSweeteners ?? []) as string[];
        const toPgLiteral = (arr: string[]) =>
          `{${arr.map(v => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`;
        const preferredLiteral = toPgLiteral(preferredArr);
        const avoidLiteral = toPgLiteral(avoidArr);
        await db.execute(
          sql`UPDATE users SET preferred_sweeteners = ${preferredLiteral}::text[], avoid_sweeteners = ${avoidLiteral}::text[] WHERE id = ${userId}`
        );
        console.log(`🍯 [sweetener-bridge] wrote preferred=${preferredLiteral} avoid=${avoidLiteral}`);
      }
      
      console.log(`✅ [profile] PUT success — userId: ${userId}, step: ${_step}, fields: ${Object.keys(updateData).join(", ")}, durationMs: ${Date.now() - _startMs}`);

      // Invalidate the cached profile so the very next GET sees fresh data.
      try {
        const { invalidatePrefix: invPfx } = await import("./services/queryCache");
        invPfx(`profile:${userId}`);
      } catch (_) {}

      res.json({
        success: true,
        message: "Profile updated successfully",
      });
    } catch (error: any) {
      console.error(`[profile] PUT error — step: ${_step}, durationMs: ${Date.now() - _startMs}, error: ${error?.message || error}`);
      res.status(500).json({ error: "Failed to update user profile", code: "SERVER_ERROR" });
    }
  });

  // Meal builder selection endpoint - starts trial (one-time only)
  // Uses x-auth-token header for secure authentication
  app.post("/api/user/select-meal-builder", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { selectedMealBuilder } = req.body;
      
      if (!selectedMealBuilder) {
        return res.status(400).json({ error: "selectedMealBuilder is required" });
      }
      
      const validBuilders = ["weekly", "diabetic", "glp1", "anti_inflammatory", "beach_body"];
      if (!validBuilders.includes(selectedMealBuilder)) {
        return res.status(400).json({ error: "Invalid meal builder selection" });
      }
      
      // First check if user exists and if trial already started
      const [existingUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      
      if (!existingUser) {
        return res.status(404).json({ error: "User not found" });
      }
      
      // Update the selected meal builder — no trial granted
      const [user] = await db.update(users)
        .set({ selectedMealBuilder, activeBoard: selectedMealBuilder })
        .where(eq(users.id, userId))
        .returning();

      res.json({
        success: true,
        selectedMealBuilder: user.selectedMealBuilder,
      });
    } catch (error: any) {
      console.error("Error selecting meal builder:", error);
      res.status(500).json({ error: "Failed to save meal builder selection" });
    }
  });

  // Get builder switch status (remaining switches, can switch, etc.)
  app.get("/api/user/builder-switch-status", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const status = await getBuilderSwitchStatus(userId);
      res.json(status);
    } catch (error: any) {
      console.error("Error getting builder switch status:", error);
      res.status(500).json({ error: "Failed to get builder switch status" });
    }
  });

  // Oncology Support Intent — captured during onboarding or settings
  // User-facing only: does NOT activate any clinical protocol.
  // Stores intent + timestamp for future professional follow-up surfacing.
  app.patch("/api/user/oncology-support-intent", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { intent } = req.body as { intent: "own_provider" | "request_support" | "self_directed" | null };
      const validIntents = ["own_provider", "request_support", "self_directed", null];
      if (!validIntents.includes(intent)) {
        return res.status(400).json({ error: "Invalid intent value" });
      }
      await db.update(users).set({
        oncologySupportIntent: intent ?? null,
        oncologySupportIntentSetAt: intent ? new Date() : null,
        needsProfessionalFollowup: intent === "request_support",
      } as any).where(eq(users.id, userId));
      console.log(`[oncology-support-intent] User ${userId} updated`);
      res.json({ ok: true, intent });
    } catch (error: any) {
      console.error("[oncology-support-intent PATCH]", error);
      res.status(500).json({ error: "Failed to save intent" });
    }
  });

  // Update meal builder selection (for settings) - ENFORCES 3 SWITCHES PER 12 MONTHS
  // Uses x-auth-token header for secure authentication
  app.patch("/api/user/meal-builder", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { selectedMealBuilder } = req.body;
      
      if (!selectedMealBuilder) {
        return res.status(400).json({ error: "selectedMealBuilder is required" });
      }
      
      const validBuilders = ["weekly", "diabetic", "glp1", "anti_inflammatory", "beach_body", "general_nutrition", "performance_competition"];
      if (!validBuilders.includes(selectedMealBuilder)) {
        return res.status(400).json({ error: "Invalid meal builder selection" });
      }
      
      const result = await attemptBuilderSwitch(userId, selectedMealBuilder);
      
      if (!result.success) {
        return res.status(403).json({
          success: false,
          error: result.error,
          switchStatus: result.status,
        });
      }
      
      res.json({
        success: true,
        selectedMealBuilder,
        switchStatus: result.status,
      });
    } catch (error: any) {
      console.error("Error updating meal builder:", error);
      res.status(500).json({ error: "Failed to update meal builder" });
    }
  });

  // ===== Verified Clinical Builder Assignment =====
  // Professional reassignment requires verified clinical authority.
  app.post("/api/pro/assign-builder", requireAuth, requirePremiumAccess, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const trainerId = authReq.authUser.id;
      const { clientId, builder } = req.body;
      
      if (!clientId || !builder) {
        return res.status(400).json({ error: "clientId and builder are required" });
      }

      if (!isValidBuilder(builder)) {
        return res.status(400).json({ error: `Invalid builder. Must be one of: ${VALID_BUILDERS.join(", ")}` });
      }
      
      const [trainer] = await db.select({ role: users.role, professionalRole: users.professionalRole }).from(users).where(eq(users.id, trainerId)).limit(1);
      const isCoachOrAdmin = ["admin", "coach"].includes(trainer?.role || "");
      const isTrainerPro = ["trainer", "physician"].includes(trainer?.professionalRole || "");
      if (!trainer || (!isCoachOrAdmin && !isTrainerPro)) {
        return res.status(403).json({ error: "Only coaches and admins can assign pro builders" });
      }

      const { canReadClinicalProtocolIndicators } = await import("./routes/effectiveClinicalProtocols");
      if (trainerId === clientId || !await canReadClinicalProtocolIndicators(trainerId, clientId)) {
        return res.status(403).json({ error: "An exact active client relationship is required." });
      }
      // Assigned builder changes are clinical management operations.
      // Trainers may open the client's active builder, but may not replace it.
      const { verifyClinicalAccess } = await import("./utils/verifyClinicalAccess");
      const [space] = await db.select({ type: studios.type }).from(studios)
        .where(eq(studios.ownerUserId, trainerId)).limit(1);
      if (trainer.professionalRole !== "physician" || space?.type !== "clinic" ||
          !await verifyClinicalAccess(trainerId, clientId)) {
        return res.status(403).json({ error: "Verified physician clinical authority is required." });
      }

      const result = await assignBuilder(trainerId, clientId, builder);

      console.log(`[Pro Builder] Trainer ${trainerId} assigned ${builder} to client ${clientId}`);
      
      res.json({
        success: true,
        clientId: result.clientId,
        assignedBuilder: result.activeBoard,
      });
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: "Client not found" });
      }
      console.error("Error assigning pro builder:", error);
      res.status(500).json({ error: "Failed to assign pro builder" });
    }
  });

  // ===== MPM SafetyGuard PIN System + preflight check =====
  // Extracted to server/routes/safetyRoutes.ts so prod.ts can mount the same router.
  {
    const { default: safetyRouter } = await import("./routes/safetyRoutes");
    app.use("/api", safetyRouter);
  }

  // Complete onboarding - marks user as having completed extended onboarding
  // V2: Validates safety profile (name, allergies, medical conditions, flavor, builder, PIN)
  // Macros are collected AFTER onboarding in macro calculator
  // Trial starts here, not on builder selection
  app.post("/api/user/complete-onboarding", requireAuth, async (req: any, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.authUser.id;
      const { onboardingMode } = req.body;
      
      const [existingUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!existingUser) {
        return res.status(404).json({ error: "User not found" });
      }

      // IDEMPOTENCY: if onboarding is already complete, return current state without re-stamping
      if (existingUser.onboardingCompletedAt) {
        return res.json({
          success: true,
          alreadyCompleted: true,
          onboardingCompletedAt: existingUser.onboardingCompletedAt.toISOString(),
          onboardingMode: existingUser.onboardingMode,
          preferredBuilder: existingUser.preferredBuilder,
        });
      }
      
      // SERVER-SIDE VALIDATION: firstName must exist
      if (!existingUser.firstName) {
        return res.status(400).json({ 
          error: "Cannot complete onboarding without a name",
          code: "MISSING_NAME"
        });
      }
      
      // SERVER-SIDE VALIDATION: medicalConditions must be explicitly set
      if (!existingUser.medicalConditions || existingUser.medicalConditions.length === 0) {
        return res.status(400).json({ 
          error: "Cannot complete onboarding without setting medical conditions",
          code: "MISSING_MEDICAL_CONDITIONS"
        });
      }
      
      // SERVER-SIDE VALIDATION: flavorPreference must be set
      if (!existingUser.flavorPreference) {
        return res.status(400).json({ 
          error: "Cannot complete onboarding without setting flavor preference",
          code: "MISSING_FLAVOR_PREFERENCE"
        });
      }
      
      // SERVER-SIDE VALIDATION: preferredBuilder must be set
      if (!existingUser.preferredBuilder && !existingUser.selectedMealBuilder && !existingUser.activeBoard) {
        return res.status(400).json({ 
          error: "Cannot complete onboarding without selecting a meal builder",
          code: "MISSING_BUILDER"
        });
      }
      
      // SERVER-SIDE VALIDATION: Safety PIN must be set
      if (!existingUser.safetyPinHash) {
        return res.status(400).json({ 
          error: "Cannot complete onboarding without setting a safety PIN",
          code: "MISSING_SAFETY_PIN"
        });
      }
      
      const validModes = ['independent', 'procare'];
      const resolvedMode = onboardingMode && validModes.includes(onboardingMode) 
        ? (onboardingMode as 'independent' | 'procare')
        : 'independent';
      
      // Approved subscription policy: standard consumer registration receives a
      // Free membership, never an automatic 7-day trial on onboarding completion.
      // Any legitimate pre-existing trial (explicitly authorized pilot, client
      // access, admin/clinic grant, or existing customer trial) is preserved
      // untouched on the user row.
      const now = new Date();

      const [user] = await db.update(users)
        .set({
          onboardingCompletedAt: now,
          onboardingMode: resolvedMode,
          selectedMealBuilder: existingUser.preferredBuilder || existingUser.selectedMealBuilder,
        })
        .where(eq(users.id, userId))
        .returning();

      res.json({
        success: true,
        onboardingCompletedAt: user.onboardingCompletedAt?.toISOString(),
        onboardingMode: user.onboardingMode,
        preferredBuilder: user.preferredBuilder,
        trialEndsAt: user.trialEndsAt?.toISOString() ?? null,
        trialStartedAt: user.trialStartedAt?.toISOString() ?? null,
        trialSource: user.trialSource ?? null,
      });
    } catch (error: any) {
      console.error("Error completing onboarding:", error);
      res.status(500).json({ error: "Failed to complete onboarding" });
    }
  });

  // Recipe routes
  app.get("/api/recipes", async (req, res) => {
    try {
      const { dietaryRestrictions, mealType, tags } = req.query;
      const filters: any = {};

      if (dietaryRestrictions) {
        filters.dietaryRestrictions = (dietaryRestrictions as string).split(',');
      }
      if (mealType) {
        filters.mealType = mealType as string;
      }
      if (tags) {
        filters.tags = (tags as string).split(',');
      }

      const recipes = await storage.getRecipes(filters);
      res.json(recipes);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/recipes/:id", async (req, res) => {
    try {
      const recipe = await storage.getRecipe(req.params.id);
      if (!recipe) {
        return res.status(404).json({ message: "Recipe not found" });
      }
      res.json(recipe);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/recipes/search/:query", async (req, res) => {
    try {
      const recipes = await storage.searchRecipes(req.params.query);
      res.json(recipes);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Meal plan routes
  app.get("/api/meal-plans/:userId", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const plans = await db.select().from(mealPlans).where(eq(mealPlans.userId, authUserId));
      res.json(plans);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // POST /api/meal-plans route moved to mealPlanArchive.routes.ts to handle AI meal plan acceptance

  app.post("/api/meal-plans/generate", requireAuth, async (req, res) => {
    try {
      return res.json(await generateCanonicalWeeklyMealPlan({
        userId: getAuthUserId(req), weeks: req.body?.weeks,
        mealsPerDay: req.body?.mealsPerDay, snacksPerDay: req.body?.snacksPerDay,
        targets: req.body?.targets, dietOverride: typeof req.body?.diet === "string" ? req.body.diet : undefined,
        correlationId: (req as any).id,
      }));
    } catch (error: any) {
      const typed = error instanceof WeeklyMealGenerationError ? error : null;
      res.status(typed?.status ?? 500).json({ error: typed?.code ?? error.message });
    }
  });

  app.patch("/api/meal-plans/:id", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      const { id: _ignoredId, userId: _ignoredUserId, ...updates } = req.body ?? {};
      const [mealPlan] = await db
        .update(mealPlans)
        .set(updates)
        .where(and(
          eq(mealPlans.id, req.params.id),
          eq(mealPlans.userId, authUserId),
        ))
        .returning();
      if (!mealPlan) {
        return res.status(404).json({ message: "Meal plan not found" });
      }
      res.json(mealPlan);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Meal log routes
  app.get("/api/meal-logs/:userId", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { startDate, endDate } = req.query;
      const start = startDate ? new Date(startDate as string) : undefined;
      const end = endDate ? new Date(endDate as string) : undefined;

      const mealLogs = await storage.getMealLogs(authUserId, start, end);
      res.json(mealLogs);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // DEBUG ENDPOINTS - Remove after troubleshooting
  app.get("/api/debug/db", async (_req, res) => {
    try {
      const result = await db.execute(sql`select current_database() as db, version() as version`);
      res.json({ 
        database: result.rows[0],
        env: process.env.NODE_ENV,
        hasDbUrl: !!process.env.DATABASE_URL
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/debug/tables", async (_req, res) => {
    try {
      const result = await db.execute(sql`
        select table_name 
        from information_schema.tables
        where table_schema='public'
          and table_name in ('food_logs','meal_logs','users','biometrics','vitals_bp')
        order by table_name
      `);
      res.json({ tables: result.rows });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/meal-logs", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const mealLogData = insertMealLogSchema.parse({ ...req.body, userId: authUserId });
      const mealLog = await storage.createMealLog(mealLogData);
      res.json(mealLog);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  // Glycemic settings routes
  app.get("/api/glycemic-settings", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.query.userId && String(req.query.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const settings = await storage.getUserGlycemicSettings(authUserId);
      res.json(settings || {});
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/glycemic-settings", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const settingsData = insertUserGlycemicSettingsSchema.parse({
        ...req.body,
        glycemicPreferencesConfigured: true,
        userId: authUserId
      });
      const settings = await storage.createOrUpdateGlycemicSettings(settingsData);
      res.json(settings);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.put("/api/glycemic-settings", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const settingsData = insertUserGlycemicSettingsSchema.parse({
        ...req.body,
        glycemicPreferencesConfigured: true,
        userId: authUserId
      });
      const settings = await storage.createOrUpdateGlycemicSettings(settingsData);
      res.json(settings);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  // Barcode API routes
  app.get("/api/barcode/:code", async (req, res) => {
    try {
      const { code } = req.params;
      console.log(`🔍 Barcode lookup request: ${code}`);

      const { lookupBarcode } = await import("./services/barcodeService");
      const food = await lookupBarcode(code);

      if (!food) {
        console.log(`❌ Product not found: ${code}`);
        return res.status(404).json({ 
          error: "Product not found",
          message: `No product found for barcode: ${code}`,
          suggestions: [
            "Verify the barcode is correct",
            "Try scanning again", 
            "Add this product manually"
          ]
        });
      }

      // Transform to expected format for frontend
      const response: Record<string, any> = {
        food_id: food.id,
        barcode: food.barcode,
        name: food.name,
        brand: food.brand,
        serving_sizes: food.servingSizes,
        nutr_per_serving: food.nutrPerServing,
        verified: food.verified,
        source: food.source
      };

      // ── Nutrition Decision Engine (NDE) check ─────────────────────────────
      // Optionally enrich the barcode response with today's nutrition strategy
      // so the scanner UI can flag conflicts without blocking the lookup.
      // Works for any logged-in user without requiring the route to be auth-gated.
      // barcodeUserId hoisted so the Phase 4A event emission below can reference it.
      let barcodeUserId: string | null = null;
      try {
        // Mirror requireAuth's token/session extraction — non-blocking
        const token = req.headers["x-auth-token"] as string | undefined;
        const sessionUserId = (req as any).session?.userId as string | undefined;

        if (token) {
          const tokenUser = await findUserByValidAuthToken(token);
          if (tokenUser) barcodeUserId = String(tokenUser.id);
        } else if (sessionUserId) {
          barcodeUserId = String(sessionUserId);
        }

        if (barcodeUserId) {
          const [u] = await db.select({
            weeklyTrainingSchedule:    (users as any).weeklyTrainingSchedule,
            performanceProtocolConfig: (users as any).performanceProtocolConfig,
            dailyCalorieTarget:        users.dailyCalorieTarget,
            dailyCarbsTarget:          users.dailyCarbsTarget,
            dailyStarchyCarbsTarget:   (users as any).dailyStarchyCarbsTarget,
            dailyFibrousCarbsTarget:   (users as any).dailyFibrousCarbsTarget,
            dailyProteinTarget:        users.dailyProteinTarget,
            dailyFatTarget:            users.dailyFatTarget,
            timezone:                  (users as any).timezone,
          } as any).from(users).where(eq(users.id, barcodeUserId)).limit(1);

          const schedule = (u as any)?.weeklyTrainingSchedule;
          const config   = (u as any)?.performanceProtocolConfig;

          if (schedule && config) {
            const baseCarbsG = (u as any)?.dailyCarbsTarget ?? 200;
            const rawStarchy = (u as any)?.dailyStarchyCarbsTarget;
            const rawFibrous = (u as any)?.dailyFibrousCarbsTarget;
            const state = await resolveDailyNutritionState({
              userId: barcodeUserId,
              schedule,
              config,
              baseline: {
                calories:      (u as any)?.dailyCalorieTarget ?? 2000,
                proteinG:      (u as any)?.dailyProteinTarget ?? 150,
                carbsG:        baseCarbsG,
                fatG:          (u as any)?.dailyFatTarget ?? 65,
                starchyCarbsG: rawStarchy != null ? Number(rawStarchy) : Math.round(baseCarbsG * 0.7),
                fibrousCarbsG: rawFibrous != null ? Number(rawFibrous) : Math.round(baseCarbsG * 0.3),
              },
              timezone:          ((u as any)?.timezone as string | null) ?? "America/Chicago",
              performanceActive: true,
            });

            if (state.scheduleConfigured) {
              // Classify the product's starchy carb load
              const carbsG   = food.nutrPerServing.carbs_g ?? 0;
              const fiberG   = food.nutrPerServing.fiber_g ?? 0;
              const netStarchyG = Math.max(0, carbsG - fiberG);
              const isSignificantStarch = netStarchyG > 8;

              const conflicts =
                isSignificantStarch &&
                (state.starchPolicy === "zero" || state.starchyBudgetExhausted);

              response.ndeSummary = {
                starchPolicy:          state.starchPolicy,
                starchyBudgetExhausted: state.starchyBudgetExhausted,
                scheduleConfigured:    true,
                dayLabel:              (state as any).dayLabel ?? null,
                productNetStarchyG:    netStarchyG,
                conflicts,
                ...(conflicts && {
                  conflictNote: state.starchyBudgetExhausted
                    ? `Today's starchy carb budget is exhausted. This product adds ~${Math.round(netStarchyG)}g of starchy carbs.`
                    : `Today is a no-starch day. This product contains ~${Math.round(netStarchyG)}g of starchy carbs per serving.`,
                  suggestions: [
                    "Look for a protein-forward alternative",
                    "Choose a fibrous vegetable-based option",
                    "Log a smaller portion if the meal is already planned",
                  ],
                }),
              };
            }
          }
        }
      } catch {
        // NDE check is non-blocking — product data still returned on error
      }

      console.log(`✅ Product found: ${food.name} from ${food.source}`);
      res.json(response);

      // ── Phase 3B / 4A: emit product_scan_completed engagement event ──────────
      // Fire-and-forget after response is sent — never blocks the lookup
      if (barcodeUserId) {
        const { emitActivityEvent } = await import("./services/coaching/activityEvents");
        emitActivityEvent({
          ownerUserId: barcodeUserId,
          eventType: "product_scan_completed",
          eventClass: "engagement",
          sourceFeature: "smart_scan",
          entityType: "product",
          entityId: String(code),
          metadata: { productName: food.name, brand: food.brand ?? null, found: true },
        }).catch((err: Error) => console.error("[ActivityEvents] product_scan_completed:", err.message));
      }
    } catch (error: any) {
      console.error(`❌ Barcode lookup error:`, error);
      res.status(500).json({ 
        error: "Lookup failed",
        message: error.message 
      });
    }
  });

  // Shopping list add route removed

  // Food diary routes for barcode scanning
  app.post("/api/diary/log", requireAuth, async (req, res) => {
    try {
      const { 
        user_id = "1", 
        date_local, 
        meal_slot, 
        food_id, 
        barcode, 
        serving_label, 
        servings = 1 
      } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (String(user_id) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      console.log(`📝 Diary log request:`, { user_id, date_local, meal_slot, food_id, servings });

      if (!date_local || !meal_slot || !food_id || !barcode) {
        return res.status(400).json({ 
          error: "Missing required fields",
          required: ["date_local", "meal_slot", "food_id", "barcode"]
        });
      }

      const { logFood } = await import("./services/barcodeService");
      const result = await logFood({
        userId: authUserId,
        dateLocal: date_local,
        mealSlot: meal_slot,
        foodId: food_id,
        barcode,
        servingLabel: serving_label,
        servings: parseFloat(servings)
      });

      console.log(`✅ Food logged successfully for ${authUserId}`);
      res.json(result);
    } catch (error: any) {
      console.error(`❌ Diary log error:`, error);
      res.status(500).json({ 
        error: "Failed to log food",
        message: error.message 
      });
    }
  });

  app.get("/api/diary/:user_id/:date_local", requireAuth, async (req, res) => {
    try {
      const { user_id, date_local } = req.params;
      if (user_id !== (req as AuthenticatedRequest).authUser.id) {
        return res.status(403).json({ error: "Forbidden" });
      }
      console.log(`📊 Getting diary for ${user_id} on ${date_local}`);

      // TODO: Query database when schema is available
      // For now, return empty structure
      const entries: any[] = [];

      // Group by meal slot
      const grouped = entries.reduce((acc: any, entry: any) => {
        if (!acc[entry.mealSlot]) acc[entry.mealSlot] = [];
        acc[entry.mealSlot].push(entry);
        return acc;
      }, {} as Record<string, any[]>);

      // Calculate totals
      const { getDayTotals } = await import("./services/barcodeService");
      const totals = await getDayTotals((req as AuthenticatedRequest).authUser.id, date_local);

      res.json({
        entries: grouped,
        totals
      });
    } catch (error: any) {
      console.error("Get diary error:", error);
      res.status(500).json({ error: "Failed to get diary entries" });
    }
  });

  // Food search route for manual entry
  app.get("/api/foods/search", async (req, res) => {
    try {
      const { q: query, limit = 10 } = req.query;

      if (!query || typeof query !== 'string') {
        return res.status(400).json({ 
          error: "Query parameter required",
          message: "Provide ?q=search_term" 
        });
      }

      console.log(`🔍 Food search: "${query}"`);

      const { searchFoods } = await import("./services/barcodeService");
      const foods = await searchFoods(query, parseInt(limit as string));

      console.log(`✅ Found ${foods.length} foods for "${query}"`);
      res.json({ 
        query,
        results: foods,
        count: foods.length
      });
    } catch (error: any) {
      console.error(`❌ Food search error:`, error);
      res.status(500).json({ 
        error: "Search failed",
        message: error.message 
      });
    }
  });

  // Add new food route for unknown barcodes
  app.post("/api/foods/add", async (req, res) => {
    try {
      const { 
        barcode, 
        name, 
        brand, 
        serving_label, 
        serving_grams, 
        nutrition 
      } = req.body;

      console.log(`➕ Adding new food: ${name}`);

      if (!barcode || !name || !serving_label || !serving_grams || !nutrition) {
        return res.status(400).json({ 
          error: "Missing required fields",
          required: ["barcode", "name", "serving_label", "serving_grams", "nutrition"]
        });
      }

      const { addNewFood } = await import("./services/barcodeService");
      const food = await addNewFood({
        barcode,
        name,
        brand,
        servingLabel: serving_label,
        servingGrams: serving_grams,
        nutrition
      });

      console.log(`✅ New food added: ${food.name}`);
      res.json(food);
    } catch (error: any) {
      console.error(`❌ Add food error:`, error);
      res.status(500).json({ 
        error: "Failed to add food",
        message: error.message 
      });
    }
  });

  // Shopping List CRUD Routes - all removed

  // Shopping list bulk operations removed

  // Shopping list generation from meal plan removed

  // Weekly meal plan generation route for Step 5
  app.post("/api/users/:userId/meal-plan/generate", requireAuth, async (req, res) => {
    const authUserId = (req as AuthenticatedRequest).authUser.id;
    if (req.params.userId !== authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const userId = authUserId;
    const {
      diet,
      planDuration,
      mealsPerDay,
      snacksPerDay,
      selectedIngredients,
    } = req.body;

    try {
      const plan = await generateWeeklyMeals({
        userId,
        days: planDuration,
        mealTypes: ["breakfast", "lunch", "dinner", ...(snacksPerDay > 0 ? ["snack"] : [])] as any[],
        dietaryRestrictions: diet ? [diet] : [],
        allergies: [],
        medicalFlags: [],
        selectedIngredients: selectedIngredients || [],
      });

      res.status(200).json({ success: true, plan });
    } catch (error) {
      console.error("Error generating plan:", error);
      res.status(500).json({ success: false, error: "Failed to generate plan" });
    }
  });

  // Meal Planning Feature Routes
  // ⚠️ LEGACY — /api/craving-creator/generate is a WMC2 adapter stub.
  // Active client pages call /api/meals/craving-creator (line ~5015) instead.
  // This path ignores dietOverride and always uses user?.dietaryRestrictions.
  // Do NOT add new callers; route for eventual removal when WMC2 is retired.
  app.post("/api/craving-creator/generate", async (req, res) => {
    return res.status(410).json({
      status: "unable_to_generate",
      reasonCode: "legacy_craving_route_disabled",
      retryable: false,
      message: "This legacy generator is no longer available. Use the authenticated meal creator.",
    });
  });

  // ⚠️ LEGACY — same as /generate above. No active client caller.
  app.post("/api/craving-creator/regenerate", async (req, res) => {
    return res.status(410).json({
      status: "unable_to_generate",
      reasonCode: "legacy_craving_route_disabled",
      retryable: false,
      message: "This legacy generator is no longer available. Use the authenticated meal creator.",
    });
  });

  // 🔒🔒🔒 CRAVING CREATOR API LOCKDOWN - DO NOT MODIFY
  // Add the missing endpoint that the frontend expects
  app.post("/api/generate-craving-meal", requireAuth, requireProAccess, requireMacroProfile, async (req, res) => {
    try {
      const { craving, userId, medicalProfile, userCategories, generateImages, maxMeals } = req.body;

      console.log(`🎯 Generate Craving Meal: ${craving} for user ${userId}`);

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      if (userId && craving) {
        const safetyCheck = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: craving }, "generate-craving-meal", {
          correlationId: (req as any).id
        });
        if (safetyCheck.result === "BLOCKED") {
          console.log(`🚫 [SAFETY] Blocked request; result=${safetyCheck.result}; blockedTermCount=${safetyCheck.blockedTerms.length}; correlationId=${(req as any).id}`);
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
      }

      // Use the medical-aware craving creator service
      const { generateCravingMealWithProfile } = await import("./services/generators/cravingCreatorWrapped");

      const result = await generateCravingMealWithProfile(
        userId || "00000000-0000-0000-0000-000000000001",
        craving,
        {
          medicalProfile,
          generateImages: generateImages !== false,
          maxMeals: maxMeals || 3
        }
      );

      const {
        isClinicalRestrictionViolationError,
        toClinicalViolationResponse,
        validateLegacyMealPlanDelivery,
      } = await import("./services/legacySafetyContainment");
      try {
        await validateLegacyMealPlanDelivery({
          userId: (req as AuthenticatedRequest).authUser?.id || userId,
          meals: Array.isArray((result as any)?.meals) ? (result as any).meals : [],
          surface: "legacy_generate_craving_meal",
        });
      } catch (validationErr) {
        if (isClinicalRestrictionViolationError(validationErr)) {
          return res.status(validationErr.status).json(toClinicalViolationResponse(validationErr));
        }
        throw validationErr;
      }

      res.json(result);
    } catch (error) {
      const { isClinicalRestrictionViolationError, toClinicalViolationResponse } = await import("./services/legacySafetyContainment");
      if (isClinicalRestrictionViolationError(error)) {
        return res.status(error.status).json(toClinicalViolationResponse(error));
      }
      console.error("Generate craving meal failed:", error);
      res.status(500).json({ error: "Failed to generate meal" });
    }
  });

  const cravingCreatorHandler = async (req: any, res: any) => {
    // An advisory acknowledgement is a one-action authorization. Keep it reserved
    // until this request has actually fulfilled, so a transient context/generation
    // failure does not make the user repeat the acknowledgement.
    let reservedAdvisoryOverrideToken: string | null = null;
    let advisoryOverrideFulfilled = false;
    try {
      const { targetMealType, cravingInput: rawCravingInput, dietaryRestrictions, dietOverride, servings = 1, safetyMode, overrideToken, governanceOverrideToken, governanceDecision, strictMode, generationMode, dietAdaptOverride, userDietOverride, cultureOverride, kitchenSlug, skipImages, createDishIntent: rawCreateDishIntent } = req.body;
      const normalizedTargetMealType =
        targetMealType === "snacks"
          ? "snack"
          : ["breakfast", "lunch", "dinner", "snack"].includes(targetMealType)
            ? targetMealType
            : "lunch";
      const normalizedGenerationMode: "meal" | "recipe" | "auto" =
        generationMode === "recipe" || generationMode === "meal"
          ? generationMode
          : "auto";

      // Adaptation block is built AFTER user is fetched (so we know their actual diet).
      // Start with the raw input — the safety check at line 3441 runs on clean input.
      let cravingInput = rawCravingInput;

      // Fix A: Resolve authenticated user from session/token (server-authoritative).
      // Never rely solely on client-sent userId — client may not send it at all.
      let userId: string | undefined = (req.session as any)?.userId as string | undefined;
      if (!userId) {
        const token = req.headers["x-auth-token"] as string | undefined;
        if (token) {
          try {
            const tokenUser = await findUserByValidAuthToken(token);
            if (tokenUser) userId = tokenUser.id;
          } catch { /* non-fatal */ }
        }
      }
      // serverAuthUserId: session or token identity ONLY — never body-supplied.
      // Used exclusively for GLP-1 resolve to prevent IDOR (body userId can name
      // any account; resolving GLP-1/PHI for it would expose sensitive health data).
      const serverAuthUserId: string | undefined = userId;
      const requestedCreator = req.body.humanFoodCreator;
      const humanFoodCreator: import("@shared/humanFoodContext").HumanFoodCreator =
        requestedCreator === "create_a_dish"
          ? "create_a_dish"
          : requestedCreator === "sushi_creator"
            ? "sushi_creator"
            : "craving_creator";
      // Culinary authority is Craving-only; it never changes safety/diet/slot resolution.
      const cravingSelection = humanFoodCreator === "craving_creator"
        ? resolveCravingSelection(req.body.cravingCategory, req.body.cookMethod, rawCravingInput)
        : undefined;
      const cravingCategoryPrompt = humanFoodCreator === "craving_creator"
        ? buildCravingCategoryPrompt(req.body.cravingCategory) : "";
      if (humanFoodCreator === "craving_creator" && req.body.cravingCategory && !cravingCategoryPrompt) {
        console.warn("[CravingCreator] Unsupported optional category ignored; existing food request preserved.");
      }
      const logCreateDishAcceptance = (details: Record<string, unknown>) => {
        if (
          process.env.NODE_ENV === "development" &&
          humanFoodCreator === "create_a_dish"
        ) {
          console.log("[CreateDishAcceptance]", {
            correlationId: (req as any).id,
            ...details,
          });
        }
      };
      if (!serverAuthUserId) {
        return res.status(401).json({
          success: false,
          code: "HUMAN_FOOD_CONTEXT_AUTH_REQUIRED",
          error: "Authentication is required to resolve food context.",
        });
      }
      const { getOneTouchDiet } = await import("./services/oneTouch/internalRequest");
      const { withOneTouchDiet, mutableProfileStyles } = await import("./services/oneTouch/dietAuthority");
      const delegatedDiet = getOneTouchDiet(req);
      let requestDietOverride =
        humanFoodCreator === "create_a_dish"
          ? delegatedDiet
          : delegatedDiet ??
            (typeof dietOverride === "string"
              ? dietOverride
              : typeof dietaryRestrictions === "string"
                ? dietaryRestrictions
                : null);
      const { createHumanFoodRequestScope } = await import("./services/humanFoodContext/requestScope");
      const { buildCreatorHumanFoodPrompt } = await import("./services/humanFoodContext/adapters");
      const {
        recordRejectedHumanFoodCandidate,
        buildRejectedCandidatePrompt,
      } = await import("./services/humanFoodContext/requestExecutionState");
      let _overriddenAvoidances: string[] = [];
      let _overriddenDietaryIdentities: string[] = [];
      let _overriddenRequestedFoods: string[] = [];
      if (governanceOverrideToken) {
        const advisoryToken = claimAdvisoryOverrideToken(
          governanceOverrideToken,
          serverAuthUserId,
          rawCravingInput || "",
          humanFoodCreator === "create_a_dish" ? "create-dish" : humanFoodCreator,
        );
        if (!advisoryToken) {
          return res.status(403).json({
            success: false,
            code: "FOOD_GOVERNANCE_OVERRIDE_INVALID",
            message: "This acknowledgement expired or does not match the current food request. Please review the recommendation again.",
          });
        }
        reservedAdvisoryOverrideToken = governanceOverrideToken;
        try {
          await logSafetyOverride(
            serverAuthUserId,
            rawCravingInput || "",
            advisoryToken.reasonCode,
            "create-dish",
            `User acknowledged advisory avoidance for ${advisoryToken.matchedTerm}`,
            (req as any).id,
          );
          _overriddenRequestedFoods = [advisoryToken.matchedTerm];
          if (advisoryToken.reasonCode.startsWith("avoidance:")) {
            _overriddenAvoidances = [advisoryToken.matchedTerm];
          } else if (advisoryToken.reasonCode.startsWith("dietary_identity:")) {
            _overriddenDietaryIdentities = [advisoryToken.reasonCode.slice("dietary_identity:".length)];
            requestDietOverride = "omnivore";
          }
          const { emitActivityEvent } = await import("./services/coaching/activityEvents");
          emitActivityEvent({
            ownerUserId: serverAuthUserId,
            eventType: "advisory_override_chosen",
            eventClass: "engagement",
            sourceFeature: humanFoodCreator === "create_a_dish" ? "create_a_dish" : "craving_creator",
            entityType: "food_decision",
            entityId: (req as any).id,
            metadata: {
              ruleCategory: advisoryToken.reasonCode.split(":")[0],
              reasonCode: advisoryToken.reasonCode,
              enforcementLevel: "advisory",
              requestedFood: advisoryToken.matchedTerm,
              overrideOccurred: true,
              consumptionConfirmed: false,
              correlationId: (req as any).id,
            },
          }).catch(error => console.error("[FoodGovernance] Override event failed:", error));
        } catch (auditError) {
          rollbackAdvisoryOverrideToken(governanceOverrideToken);
          reservedAdvisoryOverrideToken = null;
          console.error("[FoodGovernance] Advisory audit insert failed:", auditError);
          return res.status(503).json({
            success: false,
            code: "FOOD_GOVERNANCE_AUDIT_FAILED",
            message: "We couldn't record your acknowledgement, so the saved avoidance remains active.",
          });
        }
      }

      const createDishMeaningV1Enabled =
        humanFoodCreator === "create_a_dish" &&
        (await import("./services/createDish/resolveFoodMeaning")).createDishMeaningEnabled();
      let createDishMeaningV1: import("@shared/foodMeaning").FoodMeaningV1 | null = null;
      let prevalidatedCreateDishIntent: import("@shared/createDishIngredientExpansion").CreateDishIntent | null = null;
      let effectiveRequestCuisine: string | null =
        typeof cultureOverride === "string" && cultureOverride.trim()
          ? cultureOverride.trim()
          : null;
      if (createDishMeaningV1Enabled && rawCreateDishIntent != null) {
        try {
          const { resolveCreateDishFoodMeaning } = await import("./services/createDish/resolveFoodMeaning");
          const resolvedMeaning = await resolveCreateDishFoodMeaning(
            rawCreateDishIntent, cultureOverride, [],
          );
          prevalidatedCreateDishIntent = resolvedMeaning.intent;
          createDishMeaningV1 = resolvedMeaning.meaning;
          effectiveRequestCuisine = resolvedMeaning.meaning.cuisine?.source === "semantic_inference"
            ? null : resolvedMeaning.meaning.cuisine?.value ?? null;
        } catch (error) {
          console.warn("[CreateDishMeaning] request could not be resolved", {
            reason: error instanceof Error ? error.message : "unknown",
          });
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: "create_dish_semantic_classification_unresolved",
            message: "We couldn't verify what this dish request means. Please clarify the dish or cuisine and try again.",
          });
        }
      } else if (humanFoodCreator === "create_a_dish" && rawCreateDishIntent != null) {
        try {
          const { resolveCreateDishCuisineAuthority } = await import(
            "./services/createDish/createDishIntent"
          );
          effectiveRequestCuisine = resolveCreateDishCuisineAuthority(
            cultureOverride,
            rawCreateDishIntent,
          );
        } catch {
          // Full Create a Dish intent validation below returns the typed request error.
        }
      }
      const humanFoodRequestScope = createHumanFoodRequestScope({
        actorUserId: serverAuthUserId,
        subjectUserId: serverAuthUserId,
        creator: humanFoodCreator,
        correlationId: (req as any).id,
        dietOverride: requestDietOverride,
        cuisine: effectiveRequestCuisine,
        cuisineIntensity: typeof req.body.cuisineIntensity === "string" ? req.body.cuisineIntensity : null,
      });
      let humanFoodContext = await humanFoodRequestScope.resolve();
      if (_overriddenAvoidances.length > 0) {
        const overridden = new Set(_overriddenAvoidances.map(value => value.trim().toLowerCase()));
        humanFoodContext = {
          ...humanFoodContext,
          safety: {
            ...humanFoodContext.safety,
            avoidedFoods: humanFoodContext.safety.avoidedFoods.filter(
              value => !overridden.has(value.trim().toLowerCase()),
            ),
            dislikedFoods: humanFoodContext.safety.dislikedFoods.filter(
              value => !overridden.has(value.trim().toLowerCase()),
            ),
          },
        };
      }
      const humanFoodExecutionState = humanFoodRequestScope.executionState;
      if (humanFoodContext.status === "review_required" || humanFoodContext.status === "blocked") {
        return res.status(409).json({
          success: false,
          code: "HUMAN_FOOD_CONTEXT_UNRESOLVED",
          status: humanFoodContext.status,
          message: humanFoodContext.notices[0] || "Required food context could not be resolved safely.",
        });
      }
      cravingInput = `${cravingInput || ""}\n\n${buildCreatorHumanFoodPrompt(humanFoodCreator, humanFoodContext, humanFoodExecutionState)}`.trim();
      if (cravingCategoryPrompt) cravingInput += `\n\n${cravingCategoryPrompt}`;
      if (_overriddenAvoidances.length > 0) {
        cravingInput += `\n\n[ACKNOWLEDGED ADVISORY OVERRIDE: Include the explicitly requested ${_overriddenAvoidances.join(", ")}. This overrides only the matching saved avoidance for this request. All allergies, dietary identities, clinical limits, and other protections remain active.]`;
      }
      if (_overriddenDietaryIdentities.length > 0) {
        cravingInput += `\n\n[ACKNOWLEDGED DIETARY IDENTITY OVERRIDE: The user consciously chose ${_overriddenRequestedFoods.join(", ")} for this request. Include only that specifically requested conflicting food while preserving all allergies, clinical limits, avoidances, and other protections. This request does not prove consumption.]`;
      }

      // ── Load protocol envelope (single DB query — drives all enforcement) ──
      const profileProtocolEnvelope = userId
        ? (await loadUserProtocolEnvelope(userId)) ?? buildGuestEnvelope()
        : buildGuestEnvelope();
      let diabetesAttempt: import("./services/diabetesGenerationSnapshot").DiabetesGenerationAttempt | undefined;
      let attemptProtocolEnvelope = profileProtocolEnvelope;
      if (profileProtocolEnvelope.hasDiabetes && userId) {
        try {
          const { resolveDiabetesGenerationAttempt } = await import("./services/diabetesGenerationSnapshot");
          diabetesAttempt = await resolveDiabetesGenerationAttempt(userId);
          attemptProtocolEnvelope = await loadUserProtocolEnvelope(
            userId,
            undefined,
            { diabetesAttempt },
          ) ?? profileProtocolEnvelope;
        } catch {
          return res.status(503).json({
            success: false,
            code: "DIABETES_CONTEXT_UNAVAILABLE",
            error: "Your diabetic generation context could not be verified. No meal options were generated; please retry.",
          });
        }
      }
      // A delegated choice replaces only the primary dietary preference for
      // this invocation. Never change the saved envelope, allergies, medical
      // limits, avoidances, or the manual Creator's existing behavior.
      const protocolEnvelope = withOneTouchDiet(attemptProtocolEnvelope, delegatedDiet);

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      let dietAdapted = false;
      let dietNotice = "";
      // Declared here so it survives the safety block scope and reaches generation + filtering.
      // Allergen-specific only — one authorized ingredient's enforcement is suspended per request.
      // All other allergies, GLP-1, diabetic, dietary identity, and protocol rules remain active.
      let _overriddenAllergens: string[] = [];
      if (userId && rawCravingInput && safetyMode !== "ALLERGEN_ADAPT") {
        // Scan only the user's request. cravingInput already contains the internal
        // Human Food context at this point, including foods it instructs the model
        // to avoid; scanning that enrichment makes the safety layer match itself.
        const safetyCheck = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: rawCravingInput }, "meals-craving-creator", {
          safetyMode: safetyMode || "STRICT",
          overrideToken: overrideToken,
          ignoredAvoidances: _overriddenAvoidances,
          ignoredDietaryRestrictions: delegatedDiet
            ? [..._overriddenDietaryIdentities, ...mutableProfileStyles(profileProtocolEnvelope)]
            : _overriddenDietaryIdentities,
          correlationId: (req as any).id
        });
        if (safetyCheck.result === "BLOCKED") {
          console.log(`🚫 [SAFETY] Blocked craving request; blockedTermCount=${safetyCheck.blockedTerms.length}; correlationId=${(req as any).id}`);
          return res.status(400).json({
            success: false,
            error: safetyCheck.message,
            safetyBlocked: true,
            blockedTerms: safetyCheck.blockedTerms,
            suggestion: safetyCheck.suggestion,
            allergyConflict: safetyCheck.allergyConflict ?? null,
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
        if (safetyCheck.result === "ADVISORY") {
          if (governanceDecision === "accept_alternative") {
            dietAdapted = safetyCheck.reasonCode?.startsWith("dietary_identity:") === true;
            dietNotice = safetyCheck.message;
            const { emitActivityEvent } = await import("./services/coaching/activityEvents");
            emitActivityEvent({
              ownerUserId: serverAuthUserId,
              eventType: "recommended_alternative_accepted",
              eventClass: "engagement",
              sourceFeature: humanFoodCreator === "create_a_dish" ? "create_a_dish" : "craving_creator",
              entityType: "food_decision",
              entityId: (req as any).id,
              metadata: {
                ruleCategory: safetyCheck.reasonCode?.split(":")[0],
                reasonCode: safetyCheck.reasonCode,
                enforcementLevel: "advisory",
                requestedFood: safetyCheck.requestedFood,
                overrideOccurred: false,
                consumptionConfirmed: false,
                correlationId: (req as any).id,
              },
            }).catch(error => console.error("[FoodGovernance] Alternative event failed:", error));
          } else {
            return res.status(409).json({
              success: false,
              status: "advisory",
              code: "FOOD_GOVERNANCE_DECISION_REQUIRED",
              message: safetyCheck.message,
              suggestion: safetyCheck.suggestion,
              reasonCode: safetyCheck.reasonCode,
              enforcementLevel: safetyCheck.enforcementLevel,
              overrideAllowed: safetyCheck.overrideAllowed,
              requestedFood: safetyCheck.requestedFood,
              recommendedAlternative: safetyCheck.recommendedAlternative,
            });
          }
        }
        if (safetyCheck.overriddenAllergen) {
          _overriddenAllergens = [safetyCheck.overriddenAllergen];
          console.log(`[AllergyOverride] Request-scoped override active; correlationId=${safetyCheck.correlationId}`);
        }
      } else if (safetyMode === "ALLERGEN_ADAPT") {
        console.log(`[AllergenAdapt] Allergen pre-check skipped — DAL adaptation mode active; correlationId=${(req as any).id}`);
      }

      // Validate servings (1-10)
      const validatedServings = Math.max(1, Math.min(10, parseInt(servings) || 1));

      const startTime = Date.now();
      console.log("🔥 CRAVING ROUTE HIT", startTime);
      console.log("🎯 Craving creator request:", { targetMealType: normalizedTargetMealType, servings: validatedServings, correlationId: (req as any).id });

      // Get user data for medical personalization
      let user = null;
      if (userId) {
        try {
          const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
          user = dbUser || null;
        } catch (error) {
          console.log("Could not fetch user for meal personalization:", error);
        }
      }

      // ── Resolve effective primary dietary identity (early — used by DAL + generator) ─
      // builder dietOverride REPLACES profile diet (replacement, not merge).
      // Allergies, medical, specialty, and religious rules are enforced separately
      // by the protocol envelope — they are never affected by this resolver.
      const _resolvedPrimaryDiet: string[] = humanFoodContext.diet.effective.slice();
      const _authorizedDietaryIdentityOverride = _overriddenDietaryIdentities.length > 0;
      const _authorizedCreateDishDietOverride =
        humanFoodCreator === "create_a_dish" && _authorizedDietaryIdentityOverride;
      const _effectiveSkipAdaptableConflicts =
        dietAdaptOverride === true ||
        _authorizedDietaryIdentityOverride ||
        (humanFoodCreator !== "create_a_dish" && userDietOverride === true);
      if (requestDietOverride) {
        console.log(`🔀 [CRAVING] Authoritative diet override: "${requestDietOverride}" replaces profile diet`);
      }

      // ── Build diet-aware adaptation / override block ──────────────────────
      // NOW we know the user's actual diet — build the right block, never
      // cross-contaminating carnivore with pareve, vegan with meat, etc.
      if (dietAdaptOverride === true && !_authorizedDietaryIdentityOverride) {
        const userDietRestrictions = (user?.dietaryRestrictions as string[]) || [];
        const chefDiet = getPrimaryDiet(userDietRestrictions);
        // Keep the authoritative Human Food Context and any request-scoped
        // acknowledgement in the prompt. Rebuilding from raw input here used to
        // silently discard both before generation and downstream retries.
        cravingInput = `${cravingInput}\n\n${buildChefAdaptationBlock(chefDiet)}`;
      } else if (
        _authorizedDietaryIdentityOverride ||
        (humanFoodCreator !== "create_a_dish" && userDietOverride === true)
      ) {
        cravingInput = `${cravingInput}\n\n[USER DIET SOFT OVERRIDE: The user has explicitly chosen to include this food despite their dietary preference. You MUST include the specifically requested ingredient exactly as requested. If it is a starchy food (potato, rice, bread, pasta), serve it as a controlled side portion (no more than ½ cup or 4 oz) — not the main base of the meal. Adjust all surrounding ingredients to maintain as much dietary alignment as possible. Do NOT add any additional high-carb or conflicting foods beyond what the user explicitly requested.]`;
      }

      // ── GLP-1 canonical context — pre-generation ─────────────────────────
      // Uses serverAuthUserId (session/token only — never body userId) to prevent
      // IDOR: a caller cannot resolve or receive GLP-1 context for another user.
      let _cravingGlp1Targets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | undefined;
      if (serverAuthUserId) {
        try {
          const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
          const glp1Ctx = await resolveGLP1GlobalContext(
            serverAuthUserId!,
            new Date().toISOString().split("T")[0],
            normalizedTargetMealType,
          );
          if (glp1Ctx.isActive) {
            if (!glp1Ctx.resolvedTargets) {
              console.error("🚫 [GLP-1/CravingCreator] Active context returned without resolved targets.");
              return res.status(503).json({
                status: "review_required",
                reasonCode: "glp1_context_unavailable",
                retryable: true,
                message: "We couldn't safely verify your current GLP-1 meal targets. Please try again shortly.",
              });
            }
            _cravingGlp1Targets = glp1Ctx.resolvedTargets;
            console.log(
              `💊 [GLP-1/CravingCreator] Active — sources=[${glp1Ctx.activationSources.join(",")}]` +
              (_cravingGlp1Targets
                ? ` [${_cravingGlp1Targets.resolvedMealCalories}kcal / ` +
                  `${_cravingGlp1Targets.targetProteinGrams}g prot / ` +
                  `${_cravingGlp1Targets.maximumToleratedFatGrams}g fat-ceiling]`
                : " [baseline targets]"),
            );
          }
        } catch (err) {
          console.error("🚫 [GLP-1/CravingCreator] Context resolution failed closed:", err);
          return res.status(503).json({
            status: "review_required",
            reasonCode: "glp1_context_unavailable",
            retryable: true,
            message: "We couldn't safely verify your current GLP-1 meal targets. Please try again shortly.",
          });
        }
      }

      // 🎲 VARIETY ENGINE: Always generate 3 distinct options (Layers 1-4)
      const { generateCravingMealOptions, generateSingleCompliantFallback, verifyCravingMealOptions, getVarietyEmptyFailureKind } = await import("./services/unifiedMealPipeline");

      // ── Dish Adaptation Layer (Phase 3) ──────────────────────────────────
      // Decompose the requested dish and cross-reference its components with
      // the user's active guardrails, producing an identity anchor + explicit
      // adaptation directives injected into generation. LRU-cached by
      // dish + guardrail IDs — repeated requests make no extra LLM call.
      const { getDishAdaptationDirective, buildGuardrailContext } = await import("./services/dishAdaptation/dishAdaptationLayer");
      // When a builder diet override is active, use it as the sole dietary identity
      // in the guardrail context so a vegan profile doesn't reject a keto meal the
      // user explicitly requested. Without override, merge envelope + profile as before.
      const _dalDietIdentity = _authorizedDietaryIdentityOverride
        ? _resolvedPrimaryDiet
        : _resolvedPrimaryDiet.length > 0
          ? _resolvedPrimaryDiet
          : [...protocolEnvelope.dietaryIdentity, ...((user?.dietaryRestrictions as string[]) || [])];
      const _dalGuardrailCtx = buildGuardrailContext({
        dietaryIdentity: _dalDietIdentity,
        glp1Active: !!_cravingGlp1Targets,
        allergies: protocolEnvelope.allergies,
        overriddenAllergens: _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
      });
      let _dishDirective: import("./services/dishAdaptation/types").DishAdaptationDirective | null = null;
      try {
        _dishDirective = await getDishAdaptationDirective(
          createDishMeaningV1?.concept.canonicalName ?? rawCravingInput ?? "",
          _dalGuardrailCtx,
          "first_pass",
        );
      } catch (dalErr) {
        console.warn("⚠️ [DAL] Directive build failed — generation proceeds unenriched:", dalErr);
      }

      // _resolvedPrimaryDiet already incorporates the override (computed after user load).
      const bodyDietRestrictions = _resolvedPrimaryDiet.slice();

      let validatedCreateDishIntent: import("@shared/createDishIngredientExpansion").CreateDishIntent | null = null;
      let createDishContract: import("./services/createDish/dishContract").CreateDishContract | undefined;
      let enforceRequestedDishIdentity = true;
      if (humanFoodCreator === "create_a_dish" && rawCreateDishIntent != null) {
        try {
          const {
            revalidateCreateDishIntent,
            buildCreateDishIntentPrompt,
            buildCreateDishIntentDishSubject,
            isBroadIngredientOnlyCreateDishIntent,
          } = await import(
            "./services/createDish/createDishIntent"
          );
          if (prevalidatedCreateDishIntent) {
            const cuisine = prevalidatedCreateDishIntent.cuisine;
            validatedCreateDishIntent = {
              ...await revalidateCreateDishIntent(
                { ...prevalidatedCreateDishIntent, cuisine: null },
                protocolEnvelope.allergies ?? [],
              ),
              cuisine,
            };
          } else {
            validatedCreateDishIntent = await revalidateCreateDishIntent(
              rawCreateDishIntent, protocolEnvelope.allergies ?? [],
            );
          }
          if (
            effectiveRequestCuisine &&
            validatedCreateDishIntent.cuisine !== effectiveRequestCuisine
          ) {
            validatedCreateDishIntent = {
              ...validatedCreateDishIntent,
              cuisine: effectiveRequestCuisine,
            };
          }
          enforceRequestedDishIdentity = !isBroadIngredientOnlyCreateDishIntent(
            validatedCreateDishIntent,
          );
          cravingInput = `${cravingInput}\n\n${buildCreateDishIntentPrompt(validatedCreateDishIntent, createDishMeaningV1)}`;
          const resolved = validatedCreateDishIntent.resolvedCombination;
          if (resolved.form || resolved.texture || resolved.flavor) {
            _dishDirective = await getDishAdaptationDirective(
              createDishMeaningV1?.concept.canonicalName ??
                buildCreateDishIntentDishSubject(validatedCreateDishIntent),
              _dalGuardrailCtx,
              "first_pass",
            );
            logCreateDishAcceptance({
              stage: "intent_revalidated",
              ingredientId: validatedCreateDishIntent.ingredient.canonicalId,
              formId: resolved.form?.id ?? null,
              textureId: resolved.texture?.id ?? null,
              flavorId: resolved.flavor?.id ?? null,
              dalConstrainedByIntent: true,
            });
          }
          const { resolveCreateDishContract } = await import("./services/createDish/dishContract");
          if (createDishMeaningV1) {
            const { enrichFoodMeaning } = await import("./services/createDish/resolveFoodMeaning");
            createDishMeaningV1 = enrichFoodMeaning(createDishMeaningV1, _dishDirective);
          }
          createDishContract = resolveCreateDishContract(validatedCreateDishIntent, _dishDirective, createDishMeaningV1);
          if (createDishMeaningV1?.concept.kind === "prepared_dish") {
            const { authorizeCreateDishFormAdaptation } = await import("./services/createDish/formAdaptation");
            const adapted = authorizeCreateDishFormAdaptation(
              createDishContract, _dishDirective, _resolvedPrimaryDiet,
              validatedCreateDishIntent.resolvedCombination.selectionSource.form === "user_selected",
            );
            createDishContract = adapted.contract;
            _dishDirective = adapted.directive;
          }
        } catch (intentError) {
          console.warn("[CreateDishIntent] rejected invalid or tampered intent", intentError);
          return res.status(400).json({
            status: "invalid_request",
            reasonCode: "invalid_create_dish_intent",
            message: "Your preparation choices changed or are no longer available. Please review them and try again.",
          });
        }
      }

      // ── Route-level oncology injection ────────────────────────────────────
      // The variety engine does its own DB query for specialtyCondition, but the
      // route already has the full user object — use it as a reliable upstream
      // source so the pipeline never has to guess. If oncology is active, add
      // 'oncology-support' to bodyDietRestrictions so the merged array in the
      // pipeline triggers the overlay even if the inner DB query misses it.
      const _routeSpecialtyCondition = (user as any)?.specialtyCondition ?? null;
      const _routeOncologyCtx = (user as any)?.oncologySupportContext as { enabled?: boolean } | null ?? null;
      const _routeOncologyActive =
        _routeSpecialtyCondition === 'oncology-support' ||
        _routeOncologyCtx?.enabled === true;
      if (_routeOncologyActive && !bodyDietRestrictions.includes('oncology-support')) {
        bodyDietRestrictions.push('oncology-support');
        console.log(`🎗️ [CRAVING ROUTE] Oncology injected into diet restrictions (source: ${_routeSpecialtyCondition === 'oncology-support' ? 'specialtyCondition' : 'oncologySupportContext'})`);
      }

      const excludeMeals: string[] = Array.isArray(req.body.excludeMeals)
        ? req.body.excludeMeals
            .filter((e: unknown): e is string => typeof e === 'string' && e.trim().length > 0)
            .slice(0, 9)  // allow up to 3 rounds × 3 cards
        : [];

      // A safe dish request still needs a positive instruction to replace
      // traditional allergens, not merely a precheck that lets it through.
      // The profile and protocol are server-resolved; a PIN only exempts its
      // precisely authorized allergen for this single request.
      const activeCreatorAllergies = protocolEnvelope.allergies.filter(allergy =>
        !_overriddenAllergens.some(authorized => allergenKeysMatch(allergy, authorized)));
      if (activeCreatorAllergies.length > 0) {
        const { buildAllergenAdaptPromptBlock } = await import("./services/allergyGuardrails");
        cravingInput = `${cravingInput}\n${buildAllergenAdaptPromptBlock(activeCreatorAllergies, rawCravingInput || "")}`;
      }

      const mealOptions = (await generateCravingMealOptions(
        cravingInput || "something delicious",
        normalizedTargetMealType,
        userId,
        bodyDietRestrictions,
        excludeMeals,
        strictMode === true,
        normalizedGenerationMode,
        effectiveRequestCuisine ?? undefined,
        _cravingGlp1Targets,
        _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
        _dishDirective,
        skipImages === true,   // fastMode — gpt-4o-mini + 1500 tokens on Try 3 More path
        humanFoodExecutionState,
        _overriddenAvoidances,
        _overriddenDietaryIdentities,
        humanFoodCreator === "create_a_dish" || cravingCategoryPrompt ? rawCravingInput : undefined,
        createDishContract,
        undefined,
        diabetesAttempt,
        cravingSelection,
        { allowRecipePreview: req.body.acceptsRecipePreview === true && !String(humanFoodCreator).startsWith("create_a_dish") },
      )) ?? [];

      if (humanFoodCreator === "create_a_dish") {
        logCreateDishAcceptance({
          stage: "model_candidates",
          count: mealOptions?.length ?? 0,
        });
      }

      if (mealOptions.length === 0 && humanFoodCreator !== "create_a_dish") {
        const emptyFailureKind = getVarietyEmptyFailureKind(mealOptions);
        if (!cravingSelection && emptyFailureKind === "generation_format_error") {
          console.warn(`[CravingCreator] Variety engine returned 0 options — technical formatting/specification failure (generation_format_error)`);
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: "generation_format_error",
            retryable: true,
            message: "We had trouble formatting the recipe measurements and nutrition details. Please try generating again — your recipe and settings are still intact.",
            suggestedActions: [
              "Tap Generate again to retry with your saved recipe and settings",
            ],
          });
        }
        if (!cravingSelection && emptyFailureKind === "nutrition_unreconciled") {
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: "nutrition_unreconciled",
            retryable: true,
            message: "We couldn't verify this recipe's nutrition against its ingredients, so we didn't show it. Your recipe and settings are still here.",
          });
        }
        const hasGlp1    = _cravingGlp1Targets != null;
        const hasAllergy = (protocolEnvelope.allergies || []).length > 0;
        const hasDiet    = bodyDietRestrictions.length > 0;
        const reasonCode = cravingSelection ? "craving_selection_unfulfilled" : hasGlp1 ? "constraint_conflict" : "empty_variety_output";
        const suggestedActions: string[] = [
          `Try rephrasing — for example "light ${rawCravingInput || "dish"}" or adding a cooking style`,
          hasDiet    ? `Temporarily removing your ${bodyDietRestrictions[0]} filter may open more options` : "Add more detail: cuisine style, cooking method, or specific ingredients",
          hasAllergy ? "Check your allergy settings for any restrictions that might conflict with this dish" : "Try a simpler, more familiar dish name",
        ];
        console.warn(`[CravingCreator] Variety engine returned 0 options — returning typed failure (${reasonCode})`);
        return res.status(422).json({
          status: "unable_to_generate",
          reasonCode,
          message: cravingSelection
            ? "We couldn't verify recipes that preserve your selected food category and cooking method under your current food protections. Try another preparation or clarify your craving; no unrelated substitute was returned."
            : `We couldn't find any ${rawCravingInput ? `"${rawCravingInput}"` : ""} options that meet your current settings.${hasGlp1 ? " Your GLP‑1 targets may be significantly limiting what can be generated." : ""} Try adjusting your request or simplifying your description.`,
          suggestedActions,
        });
      }

      // ── BGL-aware diabetic carb gate (Recipe Maker / craving-creator) ──────
      // When the user is diabetic, filter out options whose carb count exceeds
      // the glucose-state-aware ceiling. Uses the same thresholds as
      // diabeticValidator so the Diabetic Hub and Recipe Maker enforce the same
      // clinical rules (high-risk BGL 300 → 15g ceiling, not a flat 35g).
      //
      // Low/low-normal glucose: ceiling is RELAXED (user needs carbs) — options
      // are passed through regardless of carb count.
      // No glucose reading: falls back to the standard 35g diabetic cap.
      // Non-diabetic users: gate is bypassed entirely.
      const _attemptBglState = diabetesAttempt
        ? diabetesAttempt.snapshot.bglBucket === "low" ? "low"
          : diabetesAttempt.snapshot.bglBucket === "elevated" ? "elevated"
            : diabetesAttempt.snapshot.bglBucket === "high" ? "high-risk"
              : diabetesAttempt.snapshot.bglBucket === "unavailable" ? undefined
                : "in-range"
        : protocolEnvelope.diabeticGlucoseState;
      const _bglCarbCeiling =
        _attemptBglState === "high-risk" ? 15
        : _attemptBglState === "elevated" ? 25
        : _attemptBglState === "low" ? 45
        : 35;
      const _bglCarbTolerance = 10;
      const passesDiabeticGlucoseGate = (meal: any): boolean => {
        if (!diabetesAttempt) return true;
        if (_attemptBglState === "low" || _attemptBglState === "low-normal") return true;
        const carbs = meal.carbs ?? meal.nutrition?.carbs ?? null;
        return carbs != null && Number(carbs) <= _bglCarbCeiling + _bglCarbTolerance;
      };
      let _bglGatedOptions = [...mealOptions];
      if (protocolEnvelope.hasDiabetes && mealOptions.length > 0) {
        const _bglState = _attemptBglState;
        _bglGatedOptions = mealOptions.filter((m: any) => {
          const carbs = m.carbs ?? m.nutrition?.carbs ?? null;
          // Low/low-normal: don't filter down — pass all
          if (_bglState === "low" || _bglState === "low-normal") return true;
          // Unknown carbs at elevated/high-risk: fail-closed
          if (carbs == null) return false;
          return Number(carbs) <= _bglCarbCeiling + _bglCarbTolerance;
        });
        if (_bglGatedOptions.length < mealOptions.length) {
          console.warn(
            `🩸 [BGL Gate/CravingCreator] ${mealOptions.length - _bglGatedOptions.length} option(s) ` +
            `exceeded ${_bglCarbCeiling}g carb ceiling (glucoseState=${_bglState ?? "none"}) — ` +
            `${_bglGatedOptions.length} remain`,
          );
        }
        // BGL gate eliminated every option — this is a clinical constraint
        // outcome, not a generation failure. Before blocking, attempt ONE
        // targeted reformulation pass: same dish, same constraints (allergies,
        // diet, cultural grounding, variety memory all flow through the same
        // pipeline call), plus an explicit numeric carb ceiling. The clinical
        // guardrail itself is NOT weakened — retry output is revalidated
        // against the exact same ceiling before being served.
        if (_bglGatedOptions.length === 0 && mealOptions.length > 0 && humanFoodCreator !== "create_a_dish") {
          mealOptions.forEach((candidate: any) =>
            recordRejectedHumanFoodCandidate(humanFoodExecutionState, candidate)
          );
          const _bglEffectiveCeiling = _bglCarbCeiling + _bglCarbTolerance;
          console.warn(
            `🩸 [BGL Gate/CravingCreator] All options exceeded ${_bglCarbCeiling}g ceiling — ` +
            `attempting one targeted low-carb reformulation (≤${_bglCarbCeiling}g per serving)`,
          );
          let _bglRetrySucceeded = false;
          try {
            // Solve for the actual numeric ceiling — no ingredient-type
            // assumptions ("gluten-free"/"sugar-free" do not guarantee low carb).
            const _bglRetryClause =
              ` [CLINICAL CARB CONSTRAINT — the user's current blood glucose state requires each serving to contain ${_bglCarbCeiling}g of total carbohydrates or less. Keep this the SAME dish the user asked for (do not replace it with a different food); reformulate its ingredients and portions so total carbs per serving are at or below ${_bglCarbCeiling}g while preserving the dish's identity, flavor profile, and all other dietary constraints. ${buildRejectedCandidatePrompt(humanFoodExecutionState)}]`;
            const _bglRetryOptions = await generateCravingMealOptions(
              `${cravingInput}${_bglRetryClause}`,
              normalizedTargetMealType,
              userId,
              bodyDietRestrictions,
              excludeMeals,
              strictMode === true,
              normalizedGenerationMode,
              effectiveRequestCuisine ?? undefined,
              _cravingGlp1Targets,
              _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
              _dishDirective,
              skipImages === true,
              humanFoodExecutionState,
              _overriddenAvoidances,
              _overriddenDietaryIdentities,
              undefined, // This retry runs only for Craving/Sushi, not Create a Dish.
              createDishContract,
              undefined,
              diabetesAttempt,
              cravingSelection,
            );
            if (_bglRetryOptions && _bglRetryOptions.length > 0) {
              // Revalidate against the SAME ceiling — the guardrail is never bypassed.
              const _bglRetryCompliant = _bglRetryOptions.filter((m: any) => {
                const carbs = m.carbs ?? m.nutrition?.carbs ?? null;
                if (carbs == null) return false; // fail-closed on unknown carbs
                return Number(carbs) <= _bglEffectiveCeiling;
              });
              if (_bglRetryCompliant.length > 0) {
                console.log(
                  `🩸 [BGL Gate/CravingCreator] Reformulation succeeded — ` +
                  `${_bglRetryCompliant.length} compliant option(s) at ≤${_bglCarbCeiling}g ceiling`,
                );
                _bglGatedOptions = _bglRetryCompliant;
                _bglRetrySucceeded = true;
              } else {
                console.warn(`🩸 [BGL Gate/CravingCreator] Reformulation still exceeded the ${_bglCarbCeiling}g ceiling`);
              }
            }
          } catch (bglRetryErr) {
            console.error("🩸 [BGL Gate/CravingCreator] Reformulation retry error:", bglRetryErr);
          }

          if (!_bglRetrySucceeded) {
            // Both the original pass and the single reformulation failed —
            // block with a plain-language clinical explanation.
            const _bglDishLabel = (rawCravingInput || "").trim() || "this dish";
            return res.status(422).json({
              error: "BGL_CLINICAL_BLOCK",
              reasonCode: "bgl_carb_ceiling",
              clinicalBlock: true,
              title: "Your blood glucose needs a different version",
              message: `Your current glucose setting requires meals with ${_bglCarbCeiling}g of carbs or less. We tried creating a lower-carb version of ${_bglDishLabel} but couldn't produce one that met your current nutrition safeguards. You can try another craving, or update your glucose information if your reading has changed.`,
              carbCeiling: _bglCarbCeiling,
              suggestedActions: [
                "Try another craving",
                "Update your glucose information if your reading has changed",
              ],
            });
          }
        }
      }

      // ── Post-generation protocol scan (ingredient + instruction level) ──────
      // Uses the protocol envelope to filter any options that still violated the
      // user's dietary identity, avoidances, or procedural rules after generation.
      // This is the universal safety net — covers ingredients, hidden terms,
      // combination violations, AND forbidden instruction phrases.
      //
      // When a builder diet override is active, we substitute dietaryIdentity in the
      // envelope so the filter does NOT re-reject keto meals because the envelope
      // still says the profile is vegan. Allergies, medical, avoidances, procedural
      // rules are never changed — only the primary diet identity is swapped.
      //
      // CreateDishPage sends `dietaryRestrictions: "keto"` (not `dietOverride`) when
      // the diet-override toggle is on, so the condition must also trigger on
      // dietaryRestrictions — not just the explicit dietOverride body field.
      const _overrideDietActive =
        _authorizedDietaryIdentityOverride ||
        Boolean(delegatedDiet) ||
        (_resolvedPrimaryDiet.length > 0 && humanFoodCreator !== "create_a_dish" && (dietOverride || dietaryRestrictions));
      const _filterDietaryIdentity = _resolvedPrimaryDiet;
      const _filterEnvelope = delegatedDiet
        ? protocolEnvelope
        : _overrideDietActive
          ? { ...protocolEnvelope, dietaryIdentity: _filterDietaryIdentity, procedural: deriveProcedureRules(_filterDietaryIdentity) }
          : protocolEnvelope;
      const _identityResults: Array<{ mealName: string; result: import("./services/dishAdaptation/types").DishIdentityResult }> = [];
      // ── ALLERGEN_ADAPT requested-dish exemption (computed once, used by BOTH
      // the universal protocol filter below AND the Phase 3 scan) ─────────────
      // Without threading this into filterMealsByProtocol, a shellfish-free
      // gumbo is stripped for its own name before Phase 3 ever sees it, and the
      // retry dies the same way — producing a spurious allergen_adaptation_failed.
      let _adaptExemptTerms: Set<string> | undefined;
      if (safetyMode === "ALLERGEN_ADAPT" && protocolEnvelope.allergies.length > 0) {
        try {
          const { getRequestedDishExemptTerms } = await import("./services/allergyGuardrails");
          const terms = getRequestedDishExemptTerms(rawCravingInput || "", protocolEnvelope.allergies).map(t => t.toLowerCase());
          if (terms.length > 0) {
            _adaptExemptTerms = new Set(terms);
            console.log(`[AllergenAdapt] Requested-dish exemption active for protocol filter + Phase 3 scan: ${terms.join(", ")}`);
          }
        } catch (exErr) {
          console.warn("[AllergenAdapt] Failed to compute requested-dish exemption:", exErr);
        }
      }
      const cleanOptions = filterMealsByProtocol(_bglGatedOptions, _filterEnvelope, {
        generatorName: "craving_creator",
        skipAdaptableConflicts: _effectiveSkipAdaptableConflicts,
        overriddenAllergens: _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
        exemptDishNameTerms: _adaptExemptTerms,
        dishIdentity: {
          requestedDish: enforceRequestedDishIdentity ? rawCravingInput || "" : "",
          directive: _dishDirective,
          results: _identityResults,
        },
      });

      if (cleanOptions.length === 0 && _bglGatedOptions.length > 0 && humanFoodCreator !== "create_a_dish") {
        if (_cravingGlp1Targets) {
          console.error("🚫 [GLP-1/CravingCreator] Protocol filtering removed every clinically validated option; refusing unvalidated emergency fallback.");
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: "glp1_compliance_retry_exhausted",
            retryable: true,
            message: "We couldn't safely adapt this dish to your current GLP-1 targets and dietary protections. Try a lighter preparation or a smaller portion.",
          });
        }
        console.warn(`⚠️ [ProtocolEnvelope] ALL options violated protocol — attempting emergency compliant fallback`);
        // Fallback directive carries MORE explicit dish-identity language, not less.
        let _fallbackDirective: import("./services/dishAdaptation/types").DishAdaptationDirective | null = null;
        try {
          _fallbackDirective = await getDishAdaptationDirective(rawCravingInput || "", _dalGuardrailCtx, "fallback");
        } catch { /* proceed unenriched */ }
        // When a diet override is active, the fallback must also target the override
        // diet — not the profile's stored diet. Same replacement semantics as generation.
        // Use _overrideDietActive (already computed) so this stays in sync with _filterEnvelope.
        const _fallbackDietIdentity = _overrideDietActive
          ? _filterEnvelope.dietaryIdentity
          : protocolEnvelope.dietaryIdentity;
        const fallbackMeal = await generateSingleCompliantFallback(
          cravingInput || "something delicious",
          normalizedTargetMealType,
          _fallbackDietIdentity,
          {
            overriddenAllergens: _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
            storedAllergies: protocolEnvelope.allergies,
            dishDirective: _fallbackDirective,
            preferredLanguage: protocolEnvelope.preferredLanguage,
          },
        );
        // HARD INVARIANT: never return a silently substituted dish. Validate
        // the fallback's identity too — a catastrophic deviation is treated as
        // failure, not served.
        let fallbackIdentityOk = true;
        if (fallbackMeal && rawCravingInput) {
          try {
            const { validateDishIdentity } = await import("./services/dishAdaptation/dishIdentityValidator");
            const fbIdentity = validateDishIdentity(rawCravingInput, fallbackMeal, _fallbackDirective ?? _dishDirective);
            _identityResults.push({ mealName: fallbackMeal.name ?? "(fallback)", result: fbIdentity });
            if (fbIdentity.catastrophicDeviation) {
              fallbackIdentityOk = false;
              console.error(`🚫 [DishIdentity] Fallback "${fallbackMeal.name}" is not "${rawCravingInput}" — rejecting instead of silently substituting`);
            }
          } catch (e) {
            console.warn("⚠️ [DishIdentity] Fallback validation error — keeping fallback:", e);
          }
        }
        if (fallbackMeal && fallbackIdentityOk) {
          console.log(`✅ [ProtocolEnvelope] Emergency fallback succeeded: "${fallbackMeal.name}"`);
          cleanOptions.push(fallbackMeal);
        } else {
          console.error(`❌ [ProtocolEnvelope] Emergency fallback also failed — returning enforcement error`);
          // If dish identity was the failure mode, say so explicitly — never a silent generic plate.
          const _catastrophic = _identityResults.filter(r => r.result.catastrophicDeviation);
          if (_catastrophic.length > 0 || !fallbackIdentityOk) {
            const conflictSummary = (_dishDirective?.conflicts ?? [])
              .map(c => `${c.component} (${c.guardrail})`)
              .join(", ");
            return res.status(400).json({
              error: "DISH_IDENTITY_FAILURE",
              dishIdentityFailure: true,
              message: `We couldn't find a way to make ${rawCravingInput} within your current constraints${conflictSummary ? ` — the conflicts were: ${conflictSummary}` : ""}. Rather than serve you a different meal, we're being upfront: try adjusting your request or your safety settings.`,
              conflicts: _dishDirective?.conflicts ?? [],
              retryable: true,
            });
          }
          return res.status(400).json({
            error: "AVOIDANCE_VIOLATION_ALL_OPTIONS",
            message: "All generated options contained ingredients or instructions that conflict with your dietary protocol. Please try a different dish or adjust your craving description.",
            retryable: true,
          });
        }
      }

      if (cleanOptions.length < _bglGatedOptions.length) {
        console.log(`⚠️ [ProtocolEnvelope] Removed ${_bglGatedOptions.length - cleanOptions.length} violating option(s) — serving ${cleanOptions.length} clean option(s)`);
      }

      let scannedOptions = cleanOptions;

      // ── Phase 3: Post-adaptation allergen scan (ALLERGEN_ADAPT mode only) ────
      // When the user chose "Make it safe for me", the DAL adapted the dish but
      // the LLM may still include hidden allergen derivatives (shrimp paste, fish
      // sauce, shellfish broth). Scan each option and exclude any that leaked.
      if (safetyMode === "ALLERGEN_ADAPT" && protocolEnvelope.allergies.length > 0) {
        try {
          const { scanMealsForAllergenViolations, buildRetryExclusionClause } = await import("./services/allergyGuardrails");
          // Requested-dish exemption: adaptation intentionally keeps the dish's
          // name ("gumbo", "pad thai"), so the pure dish-name term matching the
          // user's request is exempt from the scan. Every ingredient/derivative
          // term remains scanned across name, ingredients, instructions, and
          // description — see getRequestedDishExemptTerms for the strict rules.
          // (_adaptExemptTerms was computed once above, before the universal
          //  protocol filter, and is shared with filterMealsByProtocol.)
          // First-pass scan — delegates to the canonical exported function so tests
          // cover exactly this code path (no reimplementation in test files).
          const firstPassResult = scanMealsForAllergenViolations(scannedOptions, protocolEnvelope.allergies, _adaptExemptTerms);
          const safeAdaptedOptions = firstPassResult.safe;
          const _allDetectedViolations = firstPassResult.violations;
          firstPassResult.unsafe.forEach(meal => {
            const sample = Array.from(_allDetectedViolations).slice(0, 3).join(', ');
            console.warn(`⚠️ [ALLERGEN-ADAPT SCAN] "${meal.name}" has hidden allergen traces: ${sample} — excluded`);
          });
          if (safeAdaptedOptions.length === 0 && scannedOptions.length > 0 && humanFoodCreator !== "create_a_dish") {
            scannedOptions.forEach((candidate: any) =>
              recordRejectedHumanFoodCandidate(humanFoodExecutionState, candidate)
            );
            // ── Intelligent retry: use the specific detected violation terms as explicit
            // exclusions so the LLM cannot repeat the same mistake. One retry only.
            const detectedViolationList = Array.from(_allDetectedViolations).slice(0, 12);
            console.log(`[AllergenAdapt] First-pass all failed — detected: ${detectedViolationList.join(", ")}. Attempting targeted retry.`);
            let retrySucceeded = false;
            try {
              const retryExclusionClause = buildRetryExclusionClause(
                _allDetectedViolations,
                buildRejectedCandidatePrompt(humanFoodExecutionState),
              );
              const retryInput = `${cravingInput}${retryExclusionClause}`;
              const retryOptions = await generateCravingMealOptions(
                retryInput,
                normalizedTargetMealType,
                userId,
                bodyDietRestrictions,
                excludeMeals,
                strictMode === true,
                normalizedGenerationMode,
                effectiveRequestCuisine ?? undefined,
                _cravingGlp1Targets,
                _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
                _dishDirective,
                skipImages === true,
                humanFoodExecutionState,
                _overriddenAvoidances,
                _overriddenDietaryIdentities,
                undefined, // Allergen retry excludes Create a Dish above.
                createDishContract,
                undefined,
                diabetesAttempt,
                cravingSelection,
              );
              if (retryOptions && retryOptions.length > 0) {
                const retryResult = scanMealsForAllergenViolations(
                  retryOptions,
                  protocolEnvelope.allergies,
                  _adaptExemptTerms,
                );
                const retrySafe = retryResult.safe;
                if (retrySafe.length > 0) {
                  console.log(`[AllergenAdapt] Targeted retry succeeded — ${retrySafe.length} safe option(s) produced`);
                  scannedOptions = retrySafe;
                  retrySucceeded = true;
                } else {
                  console.error(`❌ [ALLERGEN-ADAPT SCAN] Targeted retry also failed — allergen traces still present`);
                }
              }
            } catch (retryErr) {
              console.error(`❌ [ALLERGEN-ADAPT SCAN] Retry generation error:`, retryErr);
            }

            if (!retrySucceeded) {
              // Both attempts failed. Return a typed, structured error — never the generic allergy handler.
              const _requestedDish = rawCravingInput || "";
              const _allergenNames = protocolEnvelope.allergies;
              console.error(`❌ [ALLERGEN-ADAPT SCAN] Both attempts failed for "${_requestedDish}" — returning typed adaptation failure`);
              return res.status(422).json({
                status: "unable_to_generate",
                reasonCode: "allergen_adaptation_failed",
                requestedDish: _requestedDish,
                allergens: _allergenNames,
                detectedTerms: detectedViolationList,
                retryAttempted: true,
                originalWithPinAvailable: true,
                message: `We couldn't create a ${_allergenNames.join(" and ")}-free version of "${_requestedDish}" that passed your allergy protection checks (two attempts made). Your allergy protection is still fully active.`,
                suggestedActions: [
                  `Try a variation that adapts more cleanly — for example, a ${_allergenNames.join(" and ")}-free version of a related dish`,
                  `Use your Safety PIN to make the original preparation if you are certain it is safe for you`,
                ],
              });
            }
          } else if (safeAdaptedOptions.length < scannedOptions.length) {
            console.log(`[ALLERGEN-ADAPT SCAN] Filtered ${scannedOptions.length - safeAdaptedOptions.length} unsafe option(s) — serving ${safeAdaptedOptions.length} safe adapted option(s)`);
            scannedOptions = safeAdaptedOptions;
          }
        } catch (scanErr) {
          console.error('[ALLERGEN-ADAPT SCAN] Scan error (non-fatal):', scanErr);
          if (humanFoodCreator === "create_a_dish") {
            // A failed allergy scan is not evidence of a safe final choice.
            scannedOptions = [];
          }
        }
      }

      // Creator System 2-pass transformation — applied AFTER all safety/protocol filters.
      // Kept as one reusable request-local function so a bounded universal repair
      // receives the same final transformation before it is revalidated.
      const applyFinalCreatorTransformation = async (options: any[]): Promise<any[]> => {
        if (user && !_cravingGlp1Targets) {
          try {
          const { resolveActiveSystem } = await import("./services/creatorSystems/resolver");
          const { applyCreatorTransformation } = await import("./services/creatorSystems/applyCreatorTransformation");
          const { resolveKitchenSystem } = await import("./services/creatorSystems/resolveKitchenSystem");

          let creatorSystem = resolveActiveSystem(user);

          // Kitchen overlay: kitchen slug takes priority over user's personal active system
          if (kitchenSlug && typeof kitchenSlug === "string" && kitchenSlug.trim()) {
            const kitchenSystem = await resolveKitchenSystem(kitchenSlug.trim());
            if (kitchenSystem) {
              creatorSystem = kitchenSystem;
              console.log(`[Kitchen] Style overlay applied: ${kitchenSlug}`);
            } else {
              console.warn(`[Kitchen] Slug "${kitchenSlug}" not found or inactive — falling back to user system`);
            }
          }

          if (creatorSystem.id !== "default") {
            return await Promise.all(
              options.map(meal => applyCreatorTransformation(meal, creatorSystem, "meal"))
            );
          }
          } catch (err) {
            console.error("[CreatorSystem] Transformation failed in craving-creator — using base options:", err);
          }
        } else if (user && _cravingGlp1Targets) {
          console.log("[CreatorSystem] Skipped for GLP-1-active request so no unvalidated transformation runs after the clinical gate.");
        }
        return options;
      };
      scannedOptions = await applyFinalCreatorTransformation(scannedOptions);

      // ── Stage 2C universal final-validation gate ───────────────────────────
      // Every candidate-producing branch above converges here: initial output,
      // BGL/allergen retries, emergency fallback, and creator transformation.
      // A repair is generated at most once, with the same immutable context and
      // request-local rejection state, then passes through protocol/clinical
      // filtering, creator transformation, and this validator again.
      const { validateHumanFoodCandidate } = await import("./services/humanFoodContext/finalValidation");
      const { validateMealForDiet: validateFinalMealForDiet } = await import("./services/guardrails/index");
      const {
        perServingNumber,
        toPerServingNutrition,
      } = await import("./services/humanFoodContext/servingNutrition");
      const candidateComplianceEvidence = (meal: any, servingDivisor = 1) => {
        const protocolProof = scanGeneratedOutput(meal, _filterEnvelope, {
          generatorName: "craving_creator_final_evidence",
          skipAdaptableConflicts: _effectiveSkipAdaptableConflicts,
          overriddenAllergens: _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
          exemptDishNameTerms: _adaptExemptTerms,
        });
        const carbs = perServingNumber(
          meal.nutrition?.carbs ?? meal.carbs,
          servingDivisor,
        );
        const glucoseState = protocolEnvelope.diabeticGlucoseState;
        const carbCeiling = glucoseState === "high-risk" ? 15
          : glucoseState === "elevated" ? 25
          : glucoseState === "low" ? 45
          : 35;
        const diabetesCompliant = protocolEnvelope.hasDiabetes
          ? protocolProof.passed && (
              glucoseState === "low" ||
              glucoseState === "low-normal" ||
              (carbs != null && Number(carbs) <= carbCeiling + 10)
            )
          : undefined;
        const glp1Compliant = _cravingGlp1Targets
          ? validateFinalMealForDiet({
              name: meal.name,
              ingredients: meal.ingredients ?? [],
              instructions: meal.instructions,
              macros: {
                calories: perServingNumber(
                  meal.nutrition?.calories ?? meal.calories,
                  servingDivisor,
                ),
                protein: perServingNumber(
                  meal.nutrition?.protein ?? meal.protein,
                  servingDivisor,
                ),
                carbs,
                fat: perServingNumber(
                  meal.nutrition?.fat ?? meal.fat,
                  servingDivisor,
                ),
              },
            } as any, "glp1", undefined, normalizedTargetMealType === "snack", _cravingGlp1Targets).isValid
          : undefined;
        return {
          protocolCompliant: protocolProof.passed,
          diabetesCompliant,
          glp1Compliant,
        };
      };
      const toFinalValidationCandidate = (meal: any, servingDivisor = 1) => {
        const complianceEvidence = candidateComplianceEvidence(
          meal,
          servingDivisor,
        );
        return ({
        ...meal,
        category: meal.category ?? meal.mealType ?? normalizedTargetMealType,
        nutrition: toPerServingNutrition(meal, servingDivisor),
        evidence: {
          ...(meal.evidence ?? {}),
          sourceType: "generated_recipe",
          ingredientEvidence: "structured_generation",
          preparationEvidence: "structured_generation",
          nutritionEvidence: "structured_generation",
          dietaryIdentityCompliant: complianceEvidence.protocolCompliant,
          clinicalDirectivesCompliant:
            humanFoodContext.safety.healthConditions.length > 0
              ? complianceEvidence.protocolCompliant
              : undefined,
          glp1Compliant: complianceEvidence.glp1Compliant,
          diabetesCompliant: complianceEvidence.diabetesCompliant,
        },
        });
      };
      const runFinalValidation = (meal: any, servingDivisor = 1) => validateHumanFoodCandidate(
        toFinalValidationCandidate(meal, servingDivisor),
        humanFoodContext,
        {
          enforceIngredientSpecifications: true,
          preferredLanguage: protocolEnvelope.preferredLanguage,
          requestedDish: enforceRequestedDishIdentity ? rawCravingInput || "" : "",
          requestedCategory: normalizedTargetMealType,
          dishDirective: _dishDirective,
          executionState: humanFoodExecutionState,
        },
      );

      const { enforceFinalCreatorCandidates } = await import(
        "./services/humanFoodContext/enforceFinalCreatorCandidates"
      );
      const finalEnforcement = await enforceFinalCreatorCandidates({
        candidates: scannedOptions,
        validate: runFinalValidation,
        // For Create a Dish, all additional generation belongs to the single
        // bounded final-choice process, not this independent repair loop.
        repair: humanFoodCreator === "create_a_dish" ? undefined : async (repairInstructions: string[]) => {
          try {
          const repairClause = repairInstructions.join(" ");
          const repairOptions = await generateCravingMealOptions(
            `${cravingInput}\n\n[UNIVERSAL FINAL-VALIDATION REPAIR — ONE ATTEMPT ONLY]\n${repairClause}`,
            normalizedTargetMealType,
            userId,
            bodyDietRestrictions,
            excludeMeals,
            strictMode === true,
            normalizedGenerationMode,
            effectiveRequestCuisine ?? undefined,
            _cravingGlp1Targets,
            _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
            _dishDirective,
            skipImages === true,
            humanFoodExecutionState,
            _overriddenAvoidances,
            _overriddenDietaryIdentities,
            undefined, // The final repair callback is only for Craving/Sushi.
            createDishContract,
            undefined,
            diabetesAttempt,
            cravingSelection,
          );
          const protocolSafeRepairs = filterMealsByProtocol(repairOptions ?? [], _filterEnvelope, {
            generatorName: "craving_creator_final_repair",
            skipAdaptableConflicts: _effectiveSkipAdaptableConflicts,
            overriddenAllergens: _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
            exemptDishNameTerms: _adaptExemptTerms,
            dishIdentity: {
              requestedDish: enforceRequestedDishIdentity ? rawCravingInput || "" : "",
              directive: _dishDirective,
              results: _identityResults,
            },
          });
          const clinicallySafeRepairs = protocolEnvelope.hasDiabetes
            ? protocolSafeRepairs.filter((meal: any) => {
                const carbs = meal.carbs ?? meal.nutrition?.carbs;
                const state = protocolEnvelope.diabeticGlucoseState;
                const ceiling = state === "high-risk" ? 15 : state === "elevated" ? 25 : state === "low" ? 45 : 35;
                return (state === "low" || state === "low-normal") || (carbs != null && Number(carbs) <= ceiling + 10);
              })
            : protocolSafeRepairs;
            return await applyFinalCreatorTransformation(clinicallySafeRepairs);
          } catch (repairError) {
            console.error("[HumanFoodFinalValidation] Bounded repair failed:", repairError);
            return [];
          }
        },
      });

      // Never leak a blocked/review/repairable candidate. If no final candidate
      // passes, return the strongest typed outcome observed.
      if (finalEnforcement.accepted.length === 0 && humanFoodCreator !== "create_a_dish") {
        const strongest = finalEnforcement.validations.find(({ result }) => result.outcome === "blocked")
          ?? finalEnforcement.validations.find(({ result }) => result.outcome === "review_required")
          ?? finalEnforcement.validations.find(({ result }) => result.outcome === "repairable");
        const outcome = strongest?.result.outcome ?? "blocked";
        const findings = strongest?.result.findings ?? [];
        const { buildCreateDishValidationOutcome } = await import(
          "./services/humanFoodContext/createDishOutcome"
        );
        return res.status(outcome === "review_required" ? 409 : 422).json({
          status: outcome,
          code: outcome === "review_required"
            ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
            : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
          retryable: false,
          message: outcome === "review_required"
            ? "We couldn't verify enough evidence to return this food safely."
            : "We couldn't produce a version that passed your final food protections.",
          findings,
          outcome: buildCreateDishValidationOutcome(outcome, findings),
          authoritativeContextFingerprint: humanFoodContext.internalFingerprint,
        });
      }
      scannedOptions = finalEnforcement.accepted;
      if (humanFoodCreator === "create_a_dish") {
        logCreateDishAcceptance({
          stage: "human_food_survivors",
          count: scannedOptions.length,
        });
      }

      let createDishIntentFailureDetail: string | undefined;
      if (validatedCreateDishIntent && scannedOptions.length > 0) {
        const {
          applyCreateDishIntentWithSoftFallback,
          buildCreateDishIntentPrompt,
          evaluateCreateDishIntentEvidence,
          buildCreateDishIntentRepairInstructions,
        } = await import("./services/createDish/createDishIntent");
        const intentResolution = applyCreateDishIntentWithSoftFallback(
          scannedOptions, validatedCreateDishIntent, createDishContract, createDishMeaningV1,
        );
        const { initialEvidence } = intentResolution;
        const initialIntentSurvivors = initialEvidence
          .filter(({ evidence }) => evidence.passed)
          .map(({ meal }) => meal);
        logCreateDishAcceptance({
          stage: "intent_evidence",
          candidates: scannedOptions.length,
          survivors: initialIntentSurvivors.length,
          failures: initialEvidence.map(({ evidence }) => evidence.failedDimensions),
          repairAttempted: initialIntentSurvivors.length === 0 && humanFoodCreator !== "create_a_dish",
        });

        if (intentResolution.survivors.length > 0) {
          validatedCreateDishIntent = intentResolution.effectiveIntent;
          scannedOptions = intentResolution.survivors;
          if (intentResolution.relaxedSystemSelections) {
            logCreateDishAcceptance({
              stage: "intent_relaxed",
              candidates: initialEvidence.length,
              survivors: intentResolution.survivors.length,
              relaxedSystemSelections: true,
            });
          }
        } else {
          const failedDimensions = Array.from(new Set(
            initialEvidence.flatMap(({ evidence }) => evidence.failedDimensions),
          ));
          const requiredCore = createDishMeaningV1?.concept.kind === "prepared_dish"
            ? `components and form of ${createDishContract?.requestedDish}`
            : createDishContract?.leafVessel
            ? "lettuce leaves used as the wrap vessel"
            : createDishContract?.namedCore && createDishContract.namedFamily === "salad"
              ? createDishContract.namedCore
              : validatedCreateDishIntent.ingredient.canonicalName;
          createDishIntentFailureDetail = failedDimensions.includes("ingredient")
            ? `the defining ${requiredCore} in the recipe`
            : `the requested ${failedDimensions.join(", ")} preparation`;
          if (humanFoodCreator === "create_a_dish") {
            // The final-choice controller owns the two available replacement
            // calls; do not spend an uncounted intent-repair call here.
            scannedOptions = [];
          } else {
          try {
            const repairInstructions = buildCreateDishIntentRepairInstructions(
              validatedCreateDishIntent,
              failedDimensions,
              createDishContract!,
            );
            const intentRepairOptions = await generateCravingMealOptions(
              `${cravingInput}\n\n[CREATE A DISH INTENT REPAIR — ONE ATTEMPT ONLY]\n` +
              `${repairInstructions}\n` +
              `${buildCreateDishIntentPrompt(validatedCreateDishIntent, createDishMeaningV1)}\n` +
              `Repair only those fixed dimensions. Do not change the user's selections or any safety, nutrition, clinical, allergy, avoidance, Cooking Method, or Cuisine requirement.`,
              normalizedTargetMealType,
              userId,
              bodyDietRestrictions,
              excludeMeals,
              true,
              normalizedGenerationMode,
              effectiveRequestCuisine ?? undefined,
              _cravingGlp1Targets,
              _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
              _dishDirective,
              skipImages === true,
              humanFoodExecutionState,
              _overriddenAvoidances,
              _overriddenDietaryIdentities,
              rawCravingInput,
              createDishContract,
              undefined,
              diabetesAttempt,
              cravingSelection,
            );
            const protocolSafeIntentRepairs = filterMealsByProtocol(
              intentRepairOptions ?? [],
              _filterEnvelope,
              {
                generatorName: "create_dish_intent_repair",
                skipAdaptableConflicts: _effectiveSkipAdaptableConflicts,
                overriddenAllergens: _overriddenAllergens.length > 0
                  ? _overriddenAllergens
                  : undefined,
                exemptDishNameTerms: _adaptExemptTerms,
                dishIdentity: {
                  requestedDish: enforceRequestedDishIdentity ? rawCravingInput || "" : "",
                  directive: _dishDirective,
                  results: _identityResults,
                },
              },
            );
            const transformedIntentRepairs = await applyFinalCreatorTransformation(
              protocolSafeIntentRepairs,
            );
            scannedOptions = transformedIntentRepairs.filter((meal: any) =>
              runFinalValidation(meal).outcome === "pass" &&
              evaluateCreateDishIntentEvidence(meal, validatedCreateDishIntent!, createDishContract, createDishMeaningV1).passed
            );
            logCreateDishAcceptance({
              stage: "intent_repair",
              modelCandidates: intentRepairOptions?.length ?? 0,
              protocolSurvivors: protocolSafeIntentRepairs.length,
              finalSurvivors: scannedOptions.length,
              repairAttempted: true,
            });
          } catch (intentRepairError) {
            scannedOptions = [];
            logCreateDishAcceptance({
              stage: "intent_repair",
              finalSurvivors: 0,
              repairAttempted: true,
              outcome: "failed",
            });
          }
          }
        }
      }

      // A bounded intent repair can still leave no candidates. This is not a
      // post-format validation failure (there is no failed meal to inspect).
      if (scannedOptions.length === 0 && humanFoodCreator !== "create_a_dish") {
        return res.status(422).json({
          status: "unable_to_generate",
          reasonCode: validatedCreateDishIntent
            ? "create_dish_intent_not_preserved"
            : "no_candidates_survived",
          retryable: true,
          message: validatedCreateDishIntent
            ? `We couldn't verify ${createDishIntentFailureDetail ?? "the defining dish requirements"} for ${createDishContract?.requestedDish ?? rawCravingInput} together with all your food protections, even after a corrective attempt. Try another preparation or description.`
            : "We couldn't produce a meal that passed your food protections. Please try another request.",
        });
      }

      // Format and optionally scale each option. The response nutrition object
      // represents total recipe nutrition for validatedServings; canonical
      // person-specific validation converts it back to per-serving nutrition.
      const { formatCreatorRecipe } = await import("./services/formatCreatorRecipe");
      const formatCreatorOption = (meal: any) => {
        const { complianceSection, dietClassification } = buildMealComplianceBundle(
          meal, protocolEnvelope, { isChefAdapted: dietAdapted }
        );
        const formatted: any = {
          id: meal.id,
          name: meal.name,
          description: meal.description,
          ...formatCreatorRecipe(meal, validatedServings),
          instructions: meal.instructions,
          medicalBadges: meal.medicalBadges || [],
          imageUrl: meal.imageUrl,
          evidence: meal.evidence,
          complianceSection,
          dietClassification,
          ...(() => {
            const ingNames = (meal.ingredients || []).map((i: any) => i.name || i.item || "").filter(Boolean);
            const mealText = `${meal.name || ""} ${meal.description || ""} ${ingNames.join(" ")}`;
            const badge = computeAlphaGalBadge(mealText, ingNames, (user as any)?.healthConditions || []);
            return badge ? { alphaGalBadge: badge } : {};
          })(),
        };
        return formatted;
      };
      let formattedOptions = scannedOptions.map(formatCreatorOption);

      // Formatting/scaling changes ingredient quantities and nutrition totals.
      // Revalidate that exact final payload before any image work or response.
      const postFormatResults = formattedOptions.map((meal: any) => ({
        meal,
        result: runFinalValidation(meal, validatedServings),
      }));
      const postFormatFailures = postFormatResults.filter(
        ({ result }) => result.outcome !== "pass",
      );
      for (const [failureIndex, failure] of postFormatFailures.entries()) {
        logCreateDishAcceptance({
          stage: "post_format_validation_failed",
          candidateId: failure.meal.id ?? `candidate-${failureIndex + 1}`,
          servingCount: validatedServings,
          nutritionRepresentation: "total_recipe",
          reasonCodes: failure.result.findings.map((finding) => finding.code),
        });
      }
      formattedOptions = postFormatResults
        .filter(({ result }) => result.outcome === "pass")
        .map(({ meal }) => meal);
      if (formattedOptions.length === 0 && humanFoodCreator !== "create_a_dish" && !cravingSelection) {
        const postFormatFailure =
          postFormatFailures.find(({ result }) => result.outcome === "blocked")
          ?? postFormatFailures.find(({ result }) => result.outcome === "review_required")
          ?? postFormatFailures.find(({ result }) => result.outcome === "repairable")
          ?? postFormatFailures[0];
        const outcome = postFormatFailure.result.outcome;
        const { buildCreateDishValidationOutcome } = await import(
          "./services/humanFoodContext/createDishOutcome"
        );
        return res.status(outcome === "review_required" ? 409 : 422).json({
          status: outcome,
          code: outcome === "review_required"
            ? "HUMAN_FOOD_FINAL_REVIEW_REQUIRED"
            : "HUMAN_FOOD_FINAL_VALIDATION_FAILED",
          retryable: false,
          message: "The final formatted food did not pass universal validation.",
          findings: postFormatFailure.result.findings,
          outcome: buildCreateDishValidationOutcome(
            outcome,
            postFormatFailure.result.findings,
          ),
          authoritativeContextFingerprint: humanFoodContext.internalFingerprint,
        });
      }

      if (validatedCreateDishIntent) {
        const { mealHonorsCreateDishIntent } = await import(
          "./services/createDish/createDishIntent"
        );
        formattedOptions = formattedOptions.filter((meal: any) =>
          mealHonorsCreateDishIntent(meal, validatedCreateDishIntent!, createDishContract, createDishMeaningV1),
        );
        if (formattedOptions.length === 0 && humanFoodCreator !== "create_a_dish") {
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: "create_dish_intent_not_preserved",
            message: `We couldn't verify the requested dish and preparation for ${createDishContract?.requestedDish ?? rawCravingInput} after final food validation. Try changing one choice or use Surprise Me.`,
          });
        }
      }

      // Release only consistent final recipes, including fallback and repaired
      // output. Existing final-choice budgets may refill rejected candidates.
      const { isPreparedRecipe } = await import("./services/recipePreparationValidator");
      formattedOptions = formattedOptions.filter(isPreparedRecipe);

      if (cravingSelection) {
        // Fallbacks, repairs and formatted payloads must preserve the same
        // category/method and meaningful variety; titles cannot grant release.
        formattedOptions = await verifyCravingMealOptions(formattedOptions, cravingSelection);
      }

      if (humanFoodCreator === "create_a_dish" || cravingSelection) {
        const { fillFinalCreateDishChoices, releaseCreateDishReplacementBatch } = await import("./services/createDish/finalChoices");
        const cravingRecipeSignature = cravingSelection
          ? (await import("./services/craving/categorySelection")).cravingRecipeSignature : undefined;
        const { mealHonorsCreateDishIntent } = await import("./services/createDish/createDishIntent");
        const { scanMealsForAllergenViolations } = await import("./services/allergyGuardrails");
        // The original and replacement candidates share these request-resolved
        // authorities. A replacement never reinterprets the dish or relaxes an
        // explicit selection just because another recipe was rejected.
        const finalIntent = validatedCreateDishIntent;
        const finalContract = createDishContract;
        const finalMeaning = createDishMeaningV1;
        const cravingAcceptedChoices = [...formattedOptions];
        // A shortfall caused by nutrition figures never buys a replacement call.
        const nutritionDropped = Number((mealOptions as any)?.nutritionRejectedCount ?? 0);
        let nutritionShortfall = nutritionDropped > 0 && formattedOptions.length + nutritionDropped >= 3;
        const passesBglGate = (meal: any): boolean => {
          if (!protocolEnvelope.hasDiabetes) return true;
          return passesDiabeticGlucoseGate(meal);
        };
        const releaseReplacementBatch = async (candidates: any[], signal?: AbortSignal): Promise<any[]> => {
          // These are the same ordered gates the first generation traverses:
          // clinical carb limit, protocol + dish identity, adaptation allergen
          // scan, creator transformation, Human Food, culinary intent, then
          // formatted/served Human Food and culinary intent once more.
          const released = await releaseCreateDishReplacementBatch(candidates, {
            clinical: passesBglGate,
            protocol: (clinical: any[]) => filterMealsByProtocol(clinical, _filterEnvelope, {
              generatorName: "craving_creator_final_choice",
              skipAdaptableConflicts: _effectiveSkipAdaptableConflicts,
              overriddenAllergens: _overriddenAllergens.length ? _overriddenAllergens : undefined,
              exemptDishNameTerms: _adaptExemptTerms,
              dishIdentity: {
                requestedDish: enforceRequestedDishIdentity ? rawCravingInput || "" : "",
                directive: _dishDirective,
                results: _identityResults,
              },
            }),
            allergen: (protocolSafe: any[]) =>
              safetyMode === "ALLERGEN_ADAPT" && protocolEnvelope.allergies.length
                ? scanMealsForAllergenViolations(protocolSafe, protocolEnvelope.allergies, _adaptExemptTerms).safe
                : protocolSafe,
            transform: applyFinalCreatorTransformation,
            humanFood: (meal: any) => runFinalValidation(meal).outcome === "pass",
            dishIntent: (meal: any) =>
              !finalIntent || mealHonorsCreateDishIntent(meal, finalIntent, finalContract, finalMeaning),
            format: formatCreatorOption,
            finalFood: (meal: any) => runFinalValidation(meal, validatedServings).outcome === "pass",
            finalDishIntent: (meal: any) =>
              !finalIntent || mealHonorsCreateDishIntent(meal, finalIntent, finalContract, finalMeaning),
          });
          for (const candidate of candidates) {
            if (!released.some((meal: any) => meal.name === candidate.name)) {
              recordRejectedHumanFoodCandidate(humanFoodExecutionState, candidate);
            }
          }
          logCreateDishAcceptance({
            stage: "final_choice_refill_validation",
            candidates: candidates.length,
            survivors: released.length,
          });
          if (!cravingSelection) return released;
          const categoryVerified = await verifyCravingMealOptions(released, cravingSelection, cravingAcceptedChoices, signal);
          cravingAcceptedChoices.push(...categoryVerified);
          return categoryVerified;
        };

        // Cap extra work by both the original request clock and a refill-only
        // allowance. Only already verified options survive an exhausted budget.
        const choiceResult = await fillFinalCreateDishChoices({
          initial: formattedOptions,
          signature: cravingSelection ? cravingRecipeSignature : undefined,
          initialCandidates: mealOptions,
          excludedNames: excludeMeals,
          maxRefillCalls: 2,
          deadlineAt: Math.min(startTime + 100_000, Date.now() + 45_000),
          generate: async (_call, excludedNames, signal) => {
            if (nutritionShortfall) return [];
            const replacements = await generateCravingMealOptions(
              `${cravingInput}\n\n[${cravingSelection ? "CRAVING CATEGORY" : "CREATE A DISH"} FINAL CHOICE REFILL] ` +
              `Produce meaningfully distinct dishes preserving the same culinary intent under the unchanged ` +
              `person-specific protections and fixed user selections. Previous recipes did ` +
              `not all pass final food and dish validation. ${buildRejectedCandidatePrompt(humanFoodExecutionState)}`,
              normalizedTargetMealType,
              userId,
              bodyDietRestrictions,
              excludedNames,
              true,
              normalizedGenerationMode,
              effectiveRequestCuisine ?? undefined,
              _cravingGlp1Targets,
              _overriddenAllergens.length > 0 ? _overriddenAllergens : undefined,
              _dishDirective,
              skipImages === true,
              humanFoodExecutionState,
              _overriddenAvoidances,
              _overriddenDietaryIdentities,
              rawCravingInput,
              finalContract,
              signal,
              diabetesAttempt,
              cravingSelection,
            );
            if (Number((replacements as any)?.nutritionRejectedCount ?? 0) > 0) nutritionShortfall = true;
            return replacements ?? [];
          },
          validate: releaseReplacementBatch,
        });
        formattedOptions = choiceResult.choices;
        logCreateDishAcceptance({
          stage: "final_choices",
          count: formattedOptions.length,
          refillCalls: choiceResult.refillCalls,
          timedOut: choiceResult.timedOut,
        });
        if (formattedOptions.length === 0) {
          return res.status(422).json({
            status: "unable_to_generate",
            reasonCode: cravingSelection ? "craving_selection_unfulfilled" : "create_dish_no_verified_choices",
            retryable: true,
            message: cravingSelection
              ? "We couldn't verify recipes matching your selected category and cooking method under your food protections. Please try another preparation; no unrelated substitute was returned."
              : "We couldn't verify a version of this dish that meets your food protections and preserves the requested dish. Please try another preparation.",
          });
        }
      }

      // ── Unified Image Pipeline: generate permanent imageUrls in parallel before responding ─
      // Matches the architecture used by /api/meals/generate and /api/meals/fridge-rescue.
      // All images are generated concurrently — no sequential spinner per card.
      // Callers using useMealImages already guard on meal.imageUrl and will skip the
      // secondary client-side fetch automatically when imageUrl is present here.
      //
      // skipImages=true: caller (Try 3 More / inspiration route) has already
      // indicated it doesn't need images in this response — skip the pipeline
      // entirely to shave ~2-3 s off the round-trip.
      const imagedOptions = skipImages === true ? formattedOptions : await (async () => {
        try {
          const { generateMealImageUnified, normalizeMealTypeToSourceType } = await import('./services/mealImageGenerator');
          const sourceType = normalizeMealTypeToSourceType(normalizedTargetMealType);
          return await Promise.all(
            formattedOptions.map(async (meal: any) => {
              if (meal.imageUrl) return meal; // already cached — skip generation
              const ingNames = (meal.ingredients || [])
                .map((i: any) => (typeof i === 'string' ? i : i?.name || i?.item || ''))
                .filter(Boolean);
              try {
                const toImageDimension = (
                  option: { id?: string; label?: string } | null | undefined,
                ): { id: string; label: string } | null =>
                  option?.id && option?.label
                    ? { id: option.id, label: option.label }
                    : null;
                const createDishContext = validatedCreateDishIntent
                  ? {
                      canonicalIngredient: validatedCreateDishIntent.ingredient.canonicalName,
                      form: toImageDimension(validatedCreateDishIntent.resolvedCombination.form),
                      texture: toImageDimension(validatedCreateDishIntent.resolvedCombination.texture),
                      flavor: toImageDimension(validatedCreateDishIntent.resolvedCombination.flavor),
                    }
                  : undefined;
                const imageUrl = await generateMealImageUnified(
                  meal.name,
                  ingNames,
                  sourceType,
                  undefined,
                  createDishContext,
                );
                if (validatedCreateDishIntent) {
                  logCreateDishAcceptance({
                    stage: "image_final",
                    candidateId: meal.id ?? `candidate-${formattedOptions.indexOf(meal) + 1}`,
                    servingCount: validatedServings,
                    nutritionRepresentation: "total_recipe",
                    foodSemanticMutation: "none",
                    generated: Boolean(imageUrl),
                    fallback: imageUrl?.startsWith("/images/fallback/") ?? false,
                  });
                }
                return imageUrl ? { ...meal, imageUrl } : meal;
              } catch { return meal; } // image failure is non-fatal — meal still usable
            })
          );
        } catch { return formattedOptions; } // pipeline failure non-fatal
      })();
      // Image processing only adds image metadata. Food semantics were already
      // checked by canonical final validation with the requested serving count,
      // so a second independent food validator here would reinterpret totals.
      // ─────────────────────────────────────────────────────────────────────────────────────
      const glucoseValidatedOptions = diabetesAttempt
        ? imagedOptions.filter(passesDiabeticGlucoseGate)
        : imagedOptions;
      if (diabetesAttempt && glucoseValidatedOptions.length === 0) {
        return res.status(422).json({
          error: "BGL_CLINICAL_BLOCK",
          reasonCode: "bgl_carb_ceiling",
          clinicalBlock: true,
          title: "Your blood glucose needs a different version",
          message: `Your current diabetic protocol requires meals with ${_bglCarbCeiling}g of carbs or less. We couldn't produce a final option that met this requirement. Please try another craving.`,
          carbCeiling: _bglCarbCeiling,
        });
      }
      const responseOptions = diabetesAttempt
        ? glucoseValidatedOptions.map((meal: any) => ({
            ...meal,
            diabeticMemory: diabetesAttempt!.snapshot,
          }))
        : glucoseValidatedOptions;

      console.log("✅ CRAVING ROUTE COMPLETE", Date.now(), `(${Date.now() - startTime}ms)`);
      console.log(`🍽️ Variety engine: ${imagedOptions.map((m: any) => m.name).join(" | ")}`);
      if (humanFoodCreator === "create_a_dish") {
        logCreateDishAcceptance({
          stage: "meals_returned",
          count: imagedOptions.length,
        });
      }

      // Record metrics for health endpoint
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/craving-creator', 'ai' as any, Date.now() - startTime);

      res.json({
        meals: responseOptions.map((meal: any) => meal.recipePreview ? asRecipePreview(meal) : meal),
        generationSource: 'ai',
        ...(cravingSelection && {
          culinarySelection: {
            category: cravingSelection.category ?? null,
            cookingMethod: cravingSelection.cookingMethod ?? null,
            verifiedChoices: responseOptions.length,
            status: responseOptions.length === 3 ? "fulfilled" : "partial",
          },
        }),
        outcome: {
          type: dietAdapted ? "REQUEST_ADAPTED" : "REQUEST_FULFILLED",
          governingReasonCode: dietAdapted ? "DIETARY_IDENTITY_ADAPTATION" : null,
          explanation: dietAdapted ? dietNotice : null,
          requestedDishPreserved:
            enforceRequestedDishIdentity &&
            responseOptions.length > 0 &&
            responseOptions.every((meal: any) =>
              _identityResults.some(
                ({ mealName, result }) =>
                  mealName === meal.name && result.passed,
              ) &&
              meal?.evidence?.dishIdentityPreserved === true &&
              runFinalValidation(meal, validatedServings).findings.every(
                (finding: any) => finding.code !== "dish_identity_lost",
              ),
            ),
          ingredientsOrPreparationAdapted: dietAdapted,
          alternativesAvailable: false,
        },
        ...(dietAdapted && { dietAdapted: true, dietNotice })
      });
      // The response is now fully validated and fulfilled. The finally block
      // consumes the reservation; every prior return/throw restores it.
      advisoryOverrideFulfilled = true;
    } catch (error: any) {
      console.error("❌ Craving creator error:", error);
      if (Number.isInteger(error?.status)) {
        return res.status(error.status).json({
          status: "unable_to_generate",
          reasonCode: error.code || "human_food_context_error",
          message: error.message,
          ...(Array.isArray(error.violations) ? { violations: error.violations } : {}),
          ...(error.retryable === true ? { retryable: true } : {}),
        });
      }
      // Classify known transient failures into a typed response the client can act on.
      // Unknown / truly unexpected errors still surface a reasonCode so the UI can
      // display something useful instead of a blank card or raw stack trace.
      const msg: string = error?.message || "";
      const reasonCode =
        msg.includes("json") || msg.includes("parse") || msg.includes("JSON")
          ? "json_parse_failure"
          : msg.includes("model") || msg.includes("refusal") || msg.includes("sorry")
          ? "model_refusal"
          : "generation_error";
      return res.status(422).json({
        status: "unable_to_generate",
        reasonCode,
        message: "Something went wrong while generating your meal options. Please try again — if the problem persists, try simplifying your request.",
        suggestedActions: [
          "Try again — the issue may be temporary",
          "Simplify your request (e.g. just 'chicken stir fry' instead of a detailed description)",
          "Adjust your dietary settings if they may be creating an impossible combination",
        ],
      });
    } finally {
      if (reservedAdvisoryOverrideToken) {
        if (advisoryOverrideFulfilled) {
          commitAdvisoryOverrideToken(reservedAdvisoryOverrideToken);
        } else {
          rollbackAdvisoryOverrideToken(reservedAdvisoryOverrideToken);
        }
      }
    }
  };
  app.post("/api/meals/craving-creator", cravingCreatorHandler);
  app.use("/api/one-touch-create", oneTouchCreateRouter());

  // NEW: Onboarding-enforced meal generation routes
  app.post("/api/meals/craving-creator-enforced", async (req, res) => {
    try {
      const { userId, cravingInput, overrides } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "userId required for onboarding enforcement" });
      }

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      if (cravingInput) {
        const safetyCheck = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: cravingInput }, "meals-craving-creator-enforced", {
          correlationId: (req as any).id
        });
        if (safetyCheck.result === "BLOCKED") {
          console.log(`🚫 [SAFETY] Blocked enforced craving for user ${userId}: ${safetyCheck.blockedTerms.join(", ")}`);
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
      }

      console.log("🛡️ Generating craving meal with medical validation for:", userId);

      const result = await generateCravingMealWithProfile(userId, cravingInput, overrides);
      const meal = result.meals[0];
      const safetyProfile = await loadSafetyProfile(userId);
      if (!safetyProfile || !meal?.ingredients?.length) {
        return res.status(503).json({
          success: false, error: "The generated recipe could not be verified for ingredient safety.",
        });
      }
      const finalSafety = validateGeneratedMeal({
        name: meal.title,
        ingredients: meal.ingredients,
        instructions: Array.isArray(meal.instructions) ? meal.instructions : meal.instructions ? [meal.instructions] : [],
      }, safetyProfile);
      if (finalSafety.result === "BLOCKED") {
        return res.status(422).json({
          success: false, safetyBlocked: true,
          error: "The generated recipe contains an ingredient that conflicts with your allergy profile.",
        });
      }

      const {
        isClinicalRestrictionViolationError,
        toClinicalViolationResponse,
        validateLegacyMealDelivery,
      } = await import("./services/legacySafetyContainment");
      await validateLegacyMealDelivery({
        userId,
        meal,
        surface: "legacy_craving_creator_enforced",
      });

      console.log("✅ Medical badges applied:", result.meals[0]?.badges);
      res.json({ 
        meal: result.meals[0],
        constraints: result.constraints,
        medicalBadges: result.meals[0]?.badges || []
      });
    } catch (error: any) {
      const { isClinicalRestrictionViolationError, toClinicalViolationResponse } = await import("./services/legacySafetyContainment");
      if (isClinicalRestrictionViolationError(error)) {
        return res.status(error.status).json(toClinicalViolationResponse(error));
      }
      console.error("❌ Enforced craving creator error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/meal-plans/generate-enforced", requireAuth, async (req, res) => {
    try {
      const { userId, overrides } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!userId) {
        return res.status(400).json({ error: "userId required for onboarding enforcement" });
      }
      if (String(userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      console.log("🛡️ Generating weekly meal plan with medical validation for:", userId);

      const meals = await generateWeeklyMeals({
        userId: authUserId,
        mealTypes: ["breakfast", "lunch", "dinner"],
        dietaryRestrictions: [],
        allergies: [],
        medicalFlags: [],
      });

      const { validateLegacyMealPlanDelivery } = await import("./services/legacySafetyContainment");
      await validateLegacyMealPlanDelivery({
        userId: authUserId,
        meals,
        surface: "legacy_meal_plans_generate_enforced",
      });

      console.log("✅ Generated", meals.length, "meals with medical badges");
      res.json({ 
        meals: meals,
        totalMedicalBadges: meals.reduce((total: number, meal: any) => total + (meal.badges?.length || 0), 0)
      });
    } catch (error: any) {
      const { isClinicalRestrictionViolationError, toClinicalViolationResponse } = await import("./services/legacySafetyContainment");
      if (isClinicalRestrictionViolationError(error)) {
        return res.status(error.status).json(toClinicalViolationResponse(error));
      }
      console.error("❌ Enforced weekly meal plan error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // 🗑️ REMOVED: Duplicate fridge-rescue route (conflicts with line 253)
  // This old route was returning {meal: firstMeal} instead of {meals: allMeals}

  // Testosterone support meal plan generation
  app.post("/api/users/:userId/testosterone-meal-plan", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const userId = authUserId;
      const { testosteroneLevel, activityLevel } = req.body;

      // Get user data for medical personalization
      let user = null;
      if (userId) {
        try {
          const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
          user = dbUser || null;
        } catch (error) {
          console.log("Could not fetch user for testosterone meal personalization:", error);
        }
      }

      const { generateTestosteroneSupportMeals } = await import("./services/testosteroneNutritionGenerator");
      const mealPlan = await generateTestosteroneSupportMeals({
        testosteroneLevel: parseInt(testosteroneLevel) || 500,
        activityLevel: activityLevel || "moderate",
        user: user || undefined
      });

      // Add ingredients from all generated meals to shopping list
      for (const meal of mealPlan.meals) {
        if (meal.ingredients) {
          const convertedIngredients = meal.ingredients.map(ing => ({
            name: ing.name,
            amount: parseFloat(ing.amount) || 1,
            unit: ing.unit,
            notes: ""
          }));
          // TODO: Implement shopping list service integration
          console.log("Would add testosterone support ingredients to shopping list:", convertedIngredients);
        }
      }

      console.log("💪 Testosterone support meal plan generated:", mealPlan.meals.length, "meals");
      console.log("🏥 Medical badges:", mealPlan.meals.reduce((total, meal) => total + meal.medicalBadges.length, 0));

      res.json(mealPlan);
    } catch (error: any) {
      console.error("❌ Testosterone meal plan error:", error);
      res.status(500).json({ error: "Failed to generate testosterone support meal plan" });
    }
  });

  // Pregnancy meal plan generation
  app.post("/api/users/:userId/pregnancy-meal-plan", async (req, res) => {
    return res.status(410).json({
      error: "This endpoint is no longer available",
      code: "ENDPOINT_RETIRED",
    });
  });

  // Holiday Feast route removed - handled by dedicated router

  // Legacy route removed - using dedicated router

  // Family recipe parsing endpoint
  app.post("/api/holiday-family-recipe", async (req, res) => {
    try {
      const { name, description, userId } = req.body;

      if (!name || !description) {
        return res.status(400).json({ 
          message: "Recipe name and description are required" 
        });
      }

      const { parseFamilyRecipe } = await import("./services/familyRecipeParser");
      const parsedRecipe = await parseFamilyRecipe({ name, description });

      console.log("👨‍👩‍👧‍👦 Family recipe parsed:", parsedRecipe.name);
      console.log("🛒 Ingredients for shopping list:", parsedRecipe.ingredients.length);

      res.json(parsedRecipe);
    } catch (error: any) {
      console.error("❌ Family recipe parsing error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Image generation endpoint
  app.post("/api/generate-image", requireAuth, requireActiveAccess, async (req, res) => {
    try {
      const { name, type, ingredients } = req.body;
      if (!name || !type) {
        return res.status(400).json({ error: 'Name and type are required' });
      }
      const { generateMealImageUnified } = await import("./services/mealImageGenerator");
      const sourceType = type === "beverage" ? "beverage" : "meal";
      let imageFailureCode: string | undefined;
      const imageUrl = await generateMealImageUnified(name, ingredients ?? [], sourceType,
        undefined, undefined, {
          lookupOnly: req.body?.generationIntent !== "initial",
          onFailure: code => { imageFailureCode = code; },
        });
      if (imageUrl && !imageFailureCode) {
        res.json({ imageUrl });
      } else {
        res.status(503).json({ imageUrl: null, imageFailureCode, error: 'The original image is unavailable. No replacement was generated.' });
      }
    } catch (error) {
      console.error('Image generation endpoint error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Per-meal image endpoint — called by client after user selects a specific meal.
  // DO NOT call image generation directly — uses generateMealImageUnified only.
  app.post("/api/meals/generate-image", requireAuth, createApiRateLimit(), async (req, res) => {
    try {
      const { mealName, ingredients = [], mealType, sourceType, pediatricContext } = req.body;
      if (!mealName) return res.status(400).json({ error: "mealName is required" });
      const { generateMealImageUnified, normalizeMealTypeToSourceType } = await import("./services/mealImageGenerator");
      const { pediatricImageContextSchema, recipeImageStatus } = await import("../shared/pediatricMealImage");
      const parsedPediatric = pediatricContext === undefined
        ? undefined : pediatricImageContextSchema.safeParse(pediatricContext);
      if (parsedPediatric && !parsedPediatric.success) {
        return res.status(400).json({ imageUrl: null, code: "INVALID_PEDIATRIC_IMAGE_CONTEXT" });
      }
      // Resolve effective sourceType: explicit sourceType wins; fall back to mealType mapping.
      // This ensures mealType:"restaurant" → sourceType:"meal" so food meals never fall through
      // to the undefined/classifier path and share cache entries with beverages.
      const resolvedSourceType = sourceType ?? normalizeMealTypeToSourceType(mealType);
      const hasPediatric = pediatricContext && typeof pediatricContext === "object" && pediatricContext.stage;
      console.log(`🖼️ IMAGE PIPELINE START: ${mealName} (mealType: ${mealType ?? 'none'}, sourceType: ${sourceType ?? 'none'} → resolved: ${resolvedSourceType ?? 'classifier'}${hasPediatric ? `, pediatric:${pediatricContext.stage}` : ''})`);
      const ingredientNames = (ingredients as any[]).map((i: any) =>
        typeof i === "string" ? i : (i.name || i.item || "")
      ).filter(Boolean);
      if (req.body?.generationIntent !== "initial") {
        let imageFailureCode: string | undefined;
        const imageUrl = await generateMealImageUnified(
          mealName, ingredientNames, resolvedSourceType,
          parsedPediatric?.success ? parsedPediatric.data : undefined, undefined,
          { lookupOnly: true, onFailure: code => { imageFailureCode = code; } },
        );
        return res.json({
          imageUrl: imageFailureCode ? null : imageUrl,
          imageStatus: imageFailureCode ? "unavailable" : recipeImageStatus(imageUrl),
          ...(imageFailureCode ? { imageFailureCode, message: "The original image could not be retrieved. No replacement was generated." } : {}),
        });
      }
      // This duplicate registration is retained for deployments that initialize
      // routes.ts without the shared meals router. Bind image recreation to the
      // authenticated user's server-resolved glucose context just as the shared
      // endpoint does; never accept a caller's claimed allowlist.
      const { createHumanFoodRequestScope } = await import("./services/humanFoodContext/requestScope");
      const { validateHumanFoodCandidate } = await import("./services/humanFoodContext/finalValidation");
      const imageFoodScope = createHumanFoodRequestScope({
        actorUserId: getAuthUserId(req),
        subjectUserId: getAuthUserId(req),
        creator: "recipe_maker",
        correlationId: (req as any).id,
        actionRequest: mealName,
        authorizationAction: "recipe_maker",
      });
      const imageFoodContext = await imageFoodScope.resolve();
      if (imageFoodContext.status === "blocked" || imageFoodContext.status === "review_required") {
        return res.status(409).json({ error: "Food context could not be resolved safely.", code: "HUMAN_FOOD_CONTEXT_UNRESOLVED" });
      }
      if (imageFoodContext.diabetesFoodPreferences?.preferencesConfigured && ingredientNames.length === 0) {
        return res.status(422).json({ error: "Ingredients are required to safely recreate this image.", code: "IMAGE_INGREDIENTS_REQUIRED_FOR_GLUCOSE_VALIDATION" });
      }
      const imageValidation = validateHumanFoodCandidate({
        name: mealName,
        ingredients: ingredientNames,
        evidence: {
          sourceType: "generated_recipe",
          ingredientEvidence: "structured_generation",
          preparationEvidence: "structured_generation",
          nutritionEvidence: "structured_generation",
        },
      }, imageFoodContext);
      const glucoseFinding = imageValidation.findings.find((finding) =>
        finding.dimension === "glucose_food_preference",
      );
      if (glucoseFinding) {
        return res.status(422).json({ error: glucoseFinding.message, code: "GLUCOSE_PRODUCE_NOT_ALLOWED" });
      }
      let imageFailureCode: string | undefined;
      const imageUrl = await generateMealImageUnified(
        mealName,
        ingredientNames,
        resolvedSourceType,
        parsedPediatric?.success ? parsedPediatric.data : undefined,
        undefined, { onFailure: code => { imageFailureCode = code; } },
      );
      res.json({
        imageUrl: imageFailureCode ? null : imageUrl,
        imageStatus: imageFailureCode ? "unavailable" : recipeImageStatus(imageUrl),
        ...(imageFailureCode ? { imageFailureCode } : {}),
      });
    } catch (err: any) {
      console.error("❌ /api/meals/generate-image error:", err);
      res.status(500).json({ error: "Image generation failed" });
    }
  });

  // Weekly meal calendar endpoint
  app.post("/api/meals/weekly", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const { userId, generateAll = true } = req.body;

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      // Weekly meals don't have user input text, but we still load the profile
      // to ensure allergies are passed to the generator

      // Get user data for medical personalization
      let user = null;
      if (userId) {
        try {
          const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
          user = dbUser || null;
        } catch (error) {
          console.log("Could not fetch user for weekly meals:", error);
        }
      }

      const generatedMeals = await generateWeeklyMeals({
        userId: userId || "1", 
        days: 7,
        mealTypes: ["breakfast", "lunch", "dinner"],
        dietaryRestrictions: user?.dietaryRestrictions || [],
        allergies: user?.allergies || [],
        medicalFlags: user?.healthConditions || []
      });

      console.log(`📅 Weekly meal plan generated: ${generatedMeals.length} meals — inlining images`);

      const { generateMealImageUnified, normalizeMealTypeToSourceType } = await import("./services/mealImageGenerator");
      const mealsWithImages = await Promise.all(
        generatedMeals.map(async (meal: any) => {
          try {
            const ingredientNames = (meal.ingredients || []).map((i: any) =>
              typeof i === "string" ? i : (i.name || i.item || "")
            ).filter(Boolean);
            const sourceType = normalizeMealTypeToSourceType(meal.mealType || "dinner");
            const imageUrl = await generateMealImageUnified(meal.name, ingredientNames, sourceType);
            return { ...meal, imageUrl };
          } catch {
            return meal;
          }
        })
      );

      res.json({ meals: mealsWithImages });
    } catch (error: any) {
      console.error("❌ Weekly meals error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Kids meal generation endpoint - uses kidsLunchboxV1 for kid-friendly meals
  // NOTE: This route is also defined in index.ts (takes precedence before Vite middleware)
  app.post("/api/meals/kids", async (req, res) => {
    try {
      const { preferences, userId, servings = 1, allergies = [] } = req.body;
      const startTime = Date.now();

      console.log("🧒 KIDS ROUTE (routes.ts): Generating kid-friendly meal for:", preferences);

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      if (userId && preferences) {
        const safetyCheck = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: preferences }, "meals-kids", {
          correlationId: (req as any).id
        });
        if (safetyCheck.result === "BLOCKED") {
          console.log(`🚫 [SAFETY] Blocked kids meal for user ${userId}: ${safetyCheck.blockedTerms.join(", ")}`);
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
      }

      // Use stable kids lunchbox generator with proper kid-friendly catalog
      const { kidsLunchboxV1Generate } = await import("./services/kidsLunchboxV1");
      
      const result = await kidsLunchboxV1Generate({
        favorites: preferences || "",
        allergies: allergies
      });
      
      if (!result.meal) {
        throw new Error("Failed to generate kids meal");
      }
      
      // Transform to canonical meal format with nutrition object
      const generatedMeal = {
        id: `kids-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: result.meal.name,
        description: result.meal.description,
        ingredients: result.meal.ingredients.map((ing: any) => ({
          name: ing.name,
          quantity: String(ing.amount),
          unit: ing.unit
        })),
        instructions: result.meal.instructions,
        nutrition: result.meal.nutrition,
        medicalBadges: [],
        imageUrl: result.meal.imageUrl || "/images/cravings/chicken-tenders.jpg",
        servingSize: servings > 1 ? `${servings} servings` : "1 serving",
        cookingTime: result.meal.prepTime
      };

      // 🚨 POST-GENERATION VALIDATION: Ensure catalog meal doesn't contain user allergens
      if (userId) {
        const { loadSafetyProfile, validateGeneratedMeal: validateMeal } = await import('./services/safetyProfileService');
        const profile = await loadSafetyProfile(userId);
        if (profile) {
          const mealForValidation = {
            name: generatedMeal.name,
            description: generatedMeal.description,
            ingredients: generatedMeal.ingredients.map((i: any) => i.name),
            instructions: Array.isArray(generatedMeal.instructions) ? generatedMeal.instructions : [generatedMeal.instructions]
          };
          const validation = validateMeal(mealForValidation, profile);
          if (validation.result === 'BLOCKED') {
            console.log(`🚫 [POST-GENERATION] Blocked kids meal "${generatedMeal.name}" for user ${userId}: ${validation.blockedTerms.join(', ')}`);
            return res.status(400).json({
              success: false,
              error: `This meal contains ${validation.blockedTerms[0]} which conflicts with your allergy profile. Please try a different preference.`,
              safetyBlocked: true,
              blockedTerms: validation.blockedTerms,
              suggestion: validation.suggestion
            });
          }
        }
      }

      console.log("🧒 Kids meal generated:", generatedMeal.name);
      console.log("📊 Generation source: kids-catalog");

      // Record metrics for health endpoint (deterministic source)
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/kids', 'catalog', Date.now() - startTime);

      res.json({ meal: generatedMeal });
    } catch (error: any) {
      console.error("❌ Kids meal error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Hey AI Meal Creator endpoint - uses unifiedMealPipeline for stability
  app.post("/api/meals/ai-creator", async (req, res) => {
    try {
      const { cravingInput, userId } = req.body;
      const startTime = Date.now();

      console.log("🤖 AI meal creator request:", { cravingInput, userId });

      // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
      if (userId && cravingInput) {
        const safetyCheck = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: cravingInput }, "meals-ai-creator", {
          correlationId: (req as any).id
        });
        if (safetyCheck.result === "BLOCKED") {
          console.log(`🚫 [SAFETY] Blocked ai-creator for user ${userId}: ${safetyCheck.blockedTerms.join(", ")}`);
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
      }

      // Resolve GLP-1 targets for this user before generation so cache/template
      // and AI paths all enforce the same clinical constraints.
      // Always uses req.authUser.id — never the body userId — to prevent
      // cross-user clinical context loading.
      let aiCreatorGlp1Targets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | undefined;
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const authId = String((req as AuthenticatedRequest).authUser?.id ?? userId ?? "");
        if (authId) {
          const glp1Ctx = await resolveGLP1GlobalContext(authId, new Date().toISOString().split("T")[0], "lunch");
          if (glp1Ctx.isActive && glp1Ctx.resolvedTargets) {
            aiCreatorGlp1Targets = glp1Ctx.resolvedTargets;
          }
        }
      } catch (_err) { /* non-fatal — generation proceeds without GLP-1 overlay */ }

      // Use unified pipeline (deterministic: cache → templates → fallback)
      const { generateCravingMealUnified } = await import("./services/unifiedMealPipeline");
      
      const result = await generateCravingMealUnified(
        cravingInput || "something delicious",
        "lunch",
        userId,
        undefined,
        false,
        undefined,
        aiCreatorGlp1Targets
      );
      
      if (!result.success || !result.meal) {
        throw new Error("Failed to generate meal");
      }
      
      const generatedMeal: any = {
        id: result.meal.id,
        name: result.meal.name,
        description: result.meal.description,
        ingredients: result.meal.ingredients,
        instructions: result.meal.instructions,
        nutrition: {
          calories: result.meal.calories,
          protein: result.meal.protein,
          carbs: result.meal.carbs,
          fat: result.meal.fat
        },
        medicalBadges: result.meal.medicalBadges || [],
        imageUrl: result.meal.imageUrl,
        servingSize: "1 serving"
      };

      // ── Part 5 — Final Consistency Check ─────────────────────────────────
      // Verify meal name matches diet before sending to client.
      // Catches anything the AI prompt missed.
      if (userId) {
        try {
          const [aiCreatorUserRow] = await db
            .select({ dietaryRestrictions: users.dietaryRestrictions })
            .from(users).where(eq(users.id, userId)).limit(1);
          const aiCreatorDiet = getPrimaryDiet((aiCreatorUserRow?.dietaryRestrictions as string[]) || []);
          if (aiCreatorDiet) {
            const ingNames = (result.meal.ingredients || []).map((ing: any) =>
              typeof ing === "string" ? ing : ing?.name || ""
            );
            const sanitized = sanitizeMealName(generatedMeal.name, aiCreatorDiet, ingNames);
            if (sanitized !== generatedMeal.name) {
              console.log(`✏️ [ConsistencyCheck/ai-creator] "${generatedMeal.name}" → "${sanitized}" (${aiCreatorDiet})`);
              generatedMeal.name = sanitized;
            }
          }
        } catch { }
      }

      console.log("🤖 AI meal creator generated:", generatedMeal.name);
      console.log("📊 Generation source:", result.source);

      // Record metrics for health endpoint
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/ai-creator', result.source as any, Date.now() - startTime);

      res.json({ meal: generatedMeal });
    } catch (error: any) {
      console.error("❌ AI meal creator error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Single meal regeneration endpoint - uses unifiedMealPipeline for stability
  app.post("/api/meals/one/regenerate", async (req, res) => {
    try {
      const { userId, targetMealType, dietaryRestrictions = [], allergies = [], medicalFlags = [], avoidNames = [] } = req.body;
      const startTime = Date.now();

      console.log("🔄 Single meal regeneration request:", { targetMealType, userId });

      // Resolve GLP-1 targets before regeneration — same clinical constraints
      // must apply here as in any other generation surface.
      let regenGlp1Targets: import("./services/glp1/resolveGLP1MealTargets").ResolvedGLP1Targets | undefined;
      try {
        const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
        const authId = String((req as AuthenticatedRequest).authUser?.id ?? userId ?? "");
        if (authId) {
          const mType = (targetMealType === 'breakfast' || targetMealType === 'lunch' || targetMealType === 'dinner' || targetMealType === 'snack') ? targetMealType : 'lunch';
          const glp1Ctx = await resolveGLP1GlobalContext(authId, new Date().toISOString().split("T")[0], mType);
          if (glp1Ctx.isActive && glp1Ctx.resolvedTargets) {
            regenGlp1Targets = glp1Ctx.resolvedTargets;
          }
        }
      } catch (_err) { /* non-fatal */ }

      // Use unified pipeline (deterministic: cache → templates → fallback)
      const { generateCravingMealUnified } = await import("./services/unifiedMealPipeline");
      
      const result = await generateCravingMealUnified(
        "something delicious", // Generic craving for regeneration
        targetMealType || "lunch",
        userId,
        undefined,
        false,
        undefined,
        regenGlp1Targets
      );
      
      if (!result.success || !result.meal) {
        throw new Error("Failed to regenerate meal");
      }
      
      const generatedMeal: any = {
        id: result.meal.id,
        name: result.meal.name,
        description: result.meal.description,
        ingredients: result.meal.ingredients,
        instructions: result.meal.instructions,
        nutrition: {
          calories: result.meal.calories,
          protein: result.meal.protein,
          carbs: result.meal.carbs,
          fat: result.meal.fat
        },
        medicalBadges: result.meal.medicalBadges || [],
        imageUrl: result.meal.imageUrl,
        servingSize: "1 serving"
      };

      // ── Part 5 — Final Consistency Check ─────────────────────────────────
      if (userId) {
        try {
          const [regenUserRow] = await db
            .select({ dietaryRestrictions: users.dietaryRestrictions })
            .from(users).where(eq(users.id, userId)).limit(1);
          const regenDiet = getPrimaryDiet((regenUserRow?.dietaryRestrictions as string[]) || []);
          if (regenDiet) {
            const ingNames = (result.meal.ingredients || []).map((ing: any) =>
              typeof ing === "string" ? ing : ing?.name || ""
            );
            const sanitized = sanitizeMealName(generatedMeal.name, regenDiet, ingNames);
            if (sanitized !== generatedMeal.name) {
              console.log(`✏️ [ConsistencyCheck/regen] "${generatedMeal.name}" → "${sanitized}" (${regenDiet})`);
              generatedMeal.name = sanitized;
            }
          }
        } catch { }
      }

      console.log("🔄 Single meal regenerated:", generatedMeal.name);
      console.log("📊 Generation source:", result.source);

      // Record metrics for health endpoint
      const { recordGeneration } = await import("./services/aiHealthMetrics");
      recordGeneration('/api/meals/one/regenerate', result.source as any, Date.now() - startTime);

      res.json({ ok: true, data: generatedMeal });
    } catch (error: any) {
      console.error("❌ Single meal regeneration error:", error);
      res.status(500).json({ ok: false, error: error.message });
    }
  });


  app.post("/api/meals/potluck", async (req, res) => {
    try {
      const { userId, servingsNeeded, eventType, selectedDishName } = req.body;

      // Get user data for medical personalization
      let user = null;
      if (userId) {
        try {
          const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
          user = dbUser || null;
        } catch (error) {
          console.log("Could not fetch user for potluck personalization:", error);
        }
      }

      // Use stable meal generator for potluck meals
      const generatedMeal = await generateCravingMeal(
        "dinner",
        `potluck ${selectedDishName} for ${servingsNeeded} servings at ${eventType}`,
        {
          userId: userId || "1",
          mealTypes: ["dinner"],
          dietaryRestrictions: user?.dietaryRestrictions || [],
          allergies: user?.allergies || [],
          medicalFlags: user?.healthConditions || []
        }
      );

      const { validateLegacyMealDelivery } = await import("./services/legacySafetyContainment");
      await validateLegacyMealDelivery({
        userId: (req as AuthenticatedRequest).authUser?.id || userId,
        meal: generatedMeal,
        surface: "legacy_potluck",
        mealType: "dinner",
      });

      // Add ingredients to shopping list
      if (generatedMeal.ingredients) {
        // TODO: Implement shopping list service integration
        console.log("Would add potluck meal ingredients to shopping list:", generatedMeal.ingredients);
      }

      console.log("🥘 Potluck generated meal:", generatedMeal.name);
      console.log("🏥 Medical badges:", generatedMeal.medicalBadges.length);

      res.json({ meal: generatedMeal });
    } catch (error: any) {
      const { isClinicalRestrictionViolationError, toClinicalViolationResponse } = await import("./services/legacySafetyContainment");
      if (isClinicalRestrictionViolationError(error)) {
        return res.status(error.status).json(toClinicalViolationResponse(error));
      }
      console.error("❌ Potluck error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // NOTE: Restaurant routes (/api/restaurants/guide, /api/restaurants/analyze-menu) 
  // are now handled by the dedicated router in server/routes/restaurants.ts
  // mounted at app.use("/api/restaurants", ...) in server/index.ts
  // Duplicate handlers removed to fix production 404 errors

  // Meal Reminder API Routes
  app.post("/api/users/:userId/reminders", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const reminderData = insertMealReminderSchema.parse({
        ...req.body,
        userId: authUserId
      });

      const reminder = await storage.createMealReminder(reminderData);

      // Schedule the reminder
      await reminderService.scheduleReminder(reminder.id);

      res.json(reminder);
    } catch (error: any) {
      console.error("Failed to create meal reminder:", error);
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/users/:userId/reminders", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.params.userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const reminders = await storage.getMealReminders(authUserId);
      res.json(reminders);
    } catch (error: any) {
      console.error("Failed to get meal reminders:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/users/:userId/reminders/:reminderId", requireAuth, async (req, res) => {
    try {
      const { userId, reminderId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // Verify the reminder belongs to the user
      const reminders = await storage.getMealReminders(authUserId);
      const reminder = reminders.find(r => r.id === reminderId);

      if (!reminder) {
        return res.status(404).json({ message: "Reminder not found" });
      }

      // Cancel the scheduled reminder
      reminderService.cancelReminder(reminderId);

      // Delete from storage
      const deleted = await storage.deleteMealReminder(reminderId);

      if (deleted) {
        res.json({ message: "Reminder cancelled successfully" });
      } else {
        res.status(500).json({ message: "Failed to delete reminder" });
      }
    } catch (error: any) {
      console.error("Failed to delete meal reminder:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/users/:userId/reminders/:reminderId", requireAuth, async (req, res) => {
    try {
      const { userId, reminderId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // Verify the reminder belongs to the user
      const reminders = await storage.getMealReminders(authUserId);
      const reminder = reminders.find(r => r.id === reminderId);

      if (!reminder) {
        return res.status(404).json({ message: "Reminder not found" });
      }

      // Ownership and identity fields cannot be reassigned by an edit.
      const { userId: _owner, id: _id, ...changes } = req.body ?? {};
      const updatedReminder = await storage.updateMealReminder(reminderId, changes);

      if (updatedReminder) {
        // Cancel old reminder and schedule new one
        reminderService.cancelReminder(reminderId);
        if (updatedReminder.reminderEnabled && updatedReminder.isActive) {
          await reminderService.scheduleReminder(reminderId);
        }

        res.json(updatedReminder);
      } else {
        res.status(500).json({ message: "Failed to update reminder" });
      }
    } catch (error: any) {
      console.error("Failed to update meal reminder:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Debug endpoint to list all scheduled reminders
  app.get("/api/debug/reminders", requireAuth, async (req, res) => {
    try {
      if (!(req as AuthenticatedRequest).authUser.isAdmin) {
        return res.status(403).json({ error: "Admin access required" });
      }
      const scheduledReminders = reminderService.getScheduledReminders();
      res.json({
        totalScheduled: scheduledReminders.length,
        reminders: scheduledReminders
      });
    } catch (error: any) {
      console.error("Failed to get debug reminders:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Meal notifications endpoint
  app.put("/api/meals/:mealId/notifications", requireAuth, async (req, res) => {
    try {
      const { mealId } = req.params;
      const { enabled, leadTimeMinutes } = req.body || {};
      const update: any = {};

      if (typeof enabled === "boolean") {
        update.notificationsEnabled = enabled;
      }
      if (leadTimeMinutes === null || typeof leadTimeMinutes === "number") {
        update.notificationLeadTimeMin = leadTimeMinutes;
      }

      const owned = and(eq(meals.id, mealId), eq(meals.userId, (req as AuthenticatedRequest).authUser.id));
      const [meal] = await db.select({ id: meals.id }).from(meals).where(owned).limit(1);
      if (!meal) return res.status(404).json({ error: "Meal not found" });

      await db.update(meals).set(update).where(owned);
      return res.json({ ok: true });
    } catch (error: any) {
      console.error("Failed to update meal notifications:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Alcohol recommendations endpoint (handles both old format and new beer pairing format)
  app.post("/api/recommendations/alcohol", async (req, res) => {
    try {
      const { envelope: alcoholEnvelope } = await resolveRecommendationProtocolContext(req);
      const alcoholProtocolBlock = enforceBeforeGenerate(alcoholEnvelope, { generatorName: "alcohol_recommendations" }).combined;
      // Check if this is the new beer pairing format
      const { type, mealType, cuisine, mainIngredient, occasion, priceRange, preferences, abvRange } = req.body;

      if (type === "beer" && mealType) {
        // New beer pairing format - use OpenAI
        if (!process.env.OPENAI_API_KEY) {
          return res.status(500).json({ ok: false, error: "OpenAI API key not configured" });
        }

        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

        // Build the prompt for beer pairing
        const flavorBias = preferences?.flavorBias || "balanced";
        const calorieConscious = preferences?.calorieConscious || false;
        const abvMin = abvRange?.min || 4.0;
        const abvMax = abvRange?.max || 8.0;

        const prompt = `You are an expert beer sommelier and cicerone. Provide 3 beer pairing recommendations for the following meal:
${alcoholProtocolBlock ? `\n${alcoholProtocolBlock}\n` : ""}

Meal Type: ${mealType}
${cuisine ? `Cuisine: ${cuisine}` : ''}
${mainIngredient ? `Main Ingredient: ${mainIngredient}` : ''}
${occasion ? `Occasion: ${occasion}` : ''}
${priceRange ? `Price Range: ${priceRange}` : ''}
Flavor Preference: ${flavorBias}
${calorieConscious ? 'Prefer lower calorie options' : ''}
ABV Range: ${abvMin}% - ${abvMax}%

Provide recommendations in JSON format with the following structure:
{
  "recommendations": [
    {
      "name": "Beer name",
      "style": "Beer style (e.g., IPA, Stout, Lager)",
      "abv": 5.5,
      "ibu": 35,
      "brewery": "Example Brewery (optional)",
      "region": "Region (optional)",
      "glassware": "Recommended glass type",
      "servingTemp": "Serving temperature (e.g., 45-50°F)",
      "calories": 150,
      "pairingReason": "Why this beer pairs well with the meal",
      "notes": ["Flavor note 1", "Flavor note 2", "Flavor note 3"],
      "alternatives": [
        {"name": "Alternative beer 1", "style": "Style"},
        {"name": "Alternative beer 2", "style": "Style"}
      ]
    }
  ]
}`;

        const completion = await openai.chat.completions.create({
          model: "gpt-4o",
          messages: [
            {
              role: "system",
              content: "You are an expert beer sommelier and cicerone providing beer pairing recommendations. Always respond with valid JSON."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          response_format: { type: "json_object" },
          temperature: 0.7
        });

        const result = JSON.parse(completion.choices[0].message.content || '{"recommendations": []}');
        for (const recommendation of Array.isArray(result.recommendations) ? result.recommendations : []) {
          const scan = scanRecommendationOutput(recommendation, alcoholEnvelope, "alcohol_recommendations");
          if (!scan.passed) {
            return res.status(400).json({ error: "PROTOCOL_VIOLATION", message: scan.message, retryable: true });
          }
        }

        return res.json({
          ok: true,
          recommendations: result.recommendations
        });
      }

      // Old format - use existing services
      const { category, goal, pairing, taste, userProfile } = req.body;

      if (!category) {
        return res.status(400).json({ error: "Category is required" });
      }

      const {
        generateWineRecommendation,
        generateLiquorRecommendation,
        generateBeerRecommendation,
        generateMocktailRecommendation,
        generateMixerRecommendation,
        generateCigarRecommendation,
        generateWeaningRecommendation
      } = await import("./services/alcoholRecommendations");

      let recommendation;

      switch (category.toLowerCase()) {
        case 'wine':
          recommendation = await generateWineRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'liquor':
          recommendation = await generateLiquorRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'beer':
          recommendation = await generateBeerRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'mocktail':
          recommendation = await generateMocktailRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'mixer':
          recommendation = await generateMixerRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'cigar':
          recommendation = await generateCigarRecommendation(goal, pairing, taste, userProfile);
          break;
        case 'weaning':
          recommendation = await generateWeaningRecommendation(goal, pairing, taste, userProfile);
          break;
        default:
          return res.status(400).json({ error: "Invalid category" });
      }

      const alcoholScan = scanRecommendationOutput(recommendation, alcoholEnvelope, "alcohol_recommendations");
      if (!alcoholScan.passed) {
        return res.status(400).json({ error: "PROTOCOL_VIOLATION", message: alcoholScan.message, retryable: true });
      }

      // Generate image for the recommendation
      try {
        const { generateMealImageUnified } = await import("./services/mealImageGenerator");
        const imageUrl = await generateMealImageUnified(
          recommendation.name,
          [],
          'beverage'
        );

        if (imageUrl) {
          recommendation.imageUrl = imageUrl;
        }
      } catch (error) {
        console.error(`Failed to generate image for ${recommendation.name}:`, error);
      }

      res.json(recommendation);
    } catch (error) {
      console.error("Alcohol recommendation error:", error);
      res.status(500).json({ error: "Failed to generate recommendation" });
    }
  });

  // Kids Veggie Explorer API routes
  app.get("/api/kids/veggie-explorer/veggies", async (req, res) => {
    try {
      const { db } = await import("./db");
      const { kidsVegetablesCatalog } = await import("@shared/schema");

      // Check if catalog is empty and seed it
      const existingVeggies = await db.select().from(kidsVegetablesCatalog);
      if (existingVeggies.length === 0) {
        const veggieData = [
          {
            id: "broccoli",
            name: "Broccoli",
            kidFriendlyName: "Green Power Trees",
            colorCategory: "green",
            funFact: "Broccoli has more vitamin C than an orange!",
            recommendedIntro: "Try with melted cheese or ranch dip.",
            imageUrl: "🥦"
          },
          {
            id: "carrots",
            name: "Carrots",
            kidFriendlyName: "X-Ray Vision Carrots",
            colorCategory: "orange",
            funFact: "Carrots were originally purple! Orange ones were created in the 1600s.",
            recommendedIntro: "Start with baby carrots and hummus.",
            imageUrl: "🥕"
          },
          {
            id: "bell-peppers",
            name: "Bell Peppers",
            kidFriendlyName: "Rainbow Rings",
            colorCategory: "multi",
            funFact: "Red peppers are just green peppers that stayed on the plant longer!",
            recommendedIntro: "Try sweet red peppers cut into strips.",
            imageUrl: "🫑"
          },
          {
            id: "sweet-potato",
            name: "Sweet Potato",
            kidFriendlyName: "Orange Treasure",
            colorCategory: "orange",
            funFact: "Sweet potatoes are packed with vitamin A for healthy eyes!",
            recommendedIntro: "Bake into crispy fries with a pinch of cinnamon.",
            imageUrl: "🍠"
          },
          {
            id: "cucumber",
            name: "Cucumber",
            kidFriendlyName: "Cool Crunchers",
            colorCategory: "green",
            funFact: "Cucumbers are 96% water - like eating a healthy drink!",
            recommendedIntro: "Slice into rounds with a sprinkle of salt.",
            imageUrl: "🥒"
          },
          {
            id: "cherry-tomatoes",
            name: "Cherry Tomatoes",
            kidFriendlyName: "Pop Berries",
            colorCategory: "red",
            funFact: "Tomatoes are actually fruits, not vegetables!",
            recommendedIntro: "Start with sweet cherry varieties.",
            imageUrl: "🍅"
          }
        ];

        await db.insert(kidsVegetablesCatalog).values(veggieData);
      }

      const veggies = await db.select().from(kidsVegetablesCatalog);
      res.json({ data: veggies });
    } catch (error) {
      console.error("Error loading veggie catalog:", error);
      res.status(500).json({ error: "Failed to load vegetables" });
    }
  });

  app.post("/api/kids/veggie-explorer/log", async (req, res) => {
    try {
      const { userId, vegetableId, portionStage, tryMethod } = req.body;

      if (!userId || !vegetableId || !portionStage || !tryMethod) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const { db } = await import("./db");
      const { kidsVeggieExplorer } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");

      // Check if user has already tried this vegetable
      const [existingEntry] = await db
        .select()
        .from(kidsVeggieExplorer)
        .where(and(
          eq(kidsVeggieExplorer.userId, userId),
          eq(kidsVeggieExplorer.vegetableId, vegetableId)
        ));

      if (existingEntry) {
        // Update existing entry
        await db
          .update(kidsVeggieExplorer)
          .set({
            tries: existingEntry.tries + 1,
            lastPortionStage: portionStage,
            lastTryMethod: tryMethod,
            updatedAt: new Date()
          })
          .where(eq(kidsVeggieExplorer.id, existingEntry.id));
      } else {
        // Create new entry
        await db.insert(kidsVeggieExplorer).values({
          userId,
          vegetableId,
          tries: 1,
          lastPortionStage: portionStage,
          lastTryMethod: tryMethod
        });
      }

      // Calculate XP points (more points for bigger portions)
      const pointsMap: Record<string, number> = {
        "Tiny Taste": 5,
        "Half Bite": 10,
        "Full Bite": 15,
        "Small Serving": 25,
        "Grown-Up Serving": 50
      };
      const points = pointsMap[portionStage] || 10;

      res.json({ ok: true, points });
    } catch (error) {
      console.error("Error logging veggie try:", error);
      res.status(500).json({ error: "Failed to log try" });
    }
  });

  app.get("/api/kids/veggie-explorer/:userId/progress", requireAuth, async (req, res) => {
    try {
      const { userId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { db } = await import("./db");
      const { kidsVeggieExplorer, kidsVegetablesCatalog } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");

      const progress = await db
        .select({
          vegetableId: kidsVeggieExplorer.vegetableId,
          tries: kidsVeggieExplorer.tries,
          lastPortionStage: kidsVeggieExplorer.lastPortionStage,
          lastTryMethod: kidsVeggieExplorer.lastTryMethod,
          veggieName: kidsVegetablesCatalog.kidFriendlyName,
          colorCategory: kidsVegetablesCatalog.colorCategory
        })
        .from(kidsVeggieExplorer)
        .leftJoin(kidsVegetablesCatalog, eq(kidsVeggieExplorer.vegetableId, kidsVegetablesCatalog.id))
        .where(eq(kidsVeggieExplorer.userId, authUserId));

      res.json({ data: progress });
    } catch (error) {
      console.error("Error loading veggie progress:", error);
      res.status(500).json({ error: "Failed to load progress" });
    }
  });

  // Meal Logging API Routes
  app.post("/api/meal-logs", requireAuth, async (req, res) => {
    try {
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (req.body?.userId && String(req.body.userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      // Transform date if it's a string
      const transformedBody = {
        ...req.body,
        userId: authUserId,
        date: req.body.date ? new Date(req.body.date) : new Date()
      };

      const mealLogData = insertMealLogSchema.parse(transformedBody);
      const mealLog = await storage.createMealLog(mealLogData);
      console.log("✅ Meal logged successfully:", mealLog.id);
      res.json(mealLog);
    } catch (error: any) {
      console.error("❌ Failed to log meal:", error);
      res.status(400).json({ error: "Failed to log meal", details: error.message });
    }
  });

  app.get("/api/meal-logs/:userId", requireAuth, async (req, res) => {
    try {
      const { userId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { startDate, endDate } = req.query;

      const mealLogs = await storage.getMealLogs(
        authUserId,
        startDate ? new Date(startDate as string) : undefined,
        endDate ? new Date(endDate as string) : undefined
      );

      res.json(mealLogs);
    } catch (error: any) {
      console.error("❌ Failed to get meal logs:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Shopping List API Routes - all removed

  // Shopping list by userId route removed - all shopping functionality eliminated

  // All shopping list routes removed - complete elimination

  // Shopping list clear-all and consolidate routes removed

  // Add ingredients from meal plan to shopping list

  // AI-powered shopping list analysis endpoint

  // Export shopping list as CSV

  // Helper function to get meal ingredients database
function getMealIngredientsDatabase() {
  return {
    "Grilled Chicken & Quinoa Bowl": [
      { item: "Chicken breast", amount: 6, unit: "oz" },
      { item: "Quinoa", amount: 1, unit: "cup" },
      { item: "Mixed vegetables", amount: 2, unit: "cups" },
      { item: "Olive oil", amount: 2, unit: "tbsp" }
    ],
    "Salmon Avocado Salad": [
      { item: "Salmon fillet", amount: 5, unit: "oz" },
      { item: "Avocado", amount: 1, unit: "whole" },
      { item: "Mixed greens", amount: 3, unit: "cups" },
      { item: "Cherry tomatoes", amount: 1, unit: "cup" },
      { item: "Cucumber", amount: 0.5, unit: "cup" }
    ],
    "Turkey Meatballs with Sweet Potato": [
      { item: "Ground turkey", amount: 5, unit: "oz" },
      { item: "Sweet potato", amount: 1, unit: "large" },
      { item: "Onion", amount: 0.5, unit: "whole" },
      { item: "Garlic", amount: 2, unit: "cloves" },
      { item: "Breadcrumbs", amount: 0.25, unit: "cup" }
    ],
    "Greek Yogurt Parfait": [
      { item: "Greek yogurt", amount: 1, unit: "cup" },
      { item: "Berries", amount: 0.5, unit: "cup" },
      { item: "Granola", amount: 0.25, unit: "cup" },
      { item: "Honey", amount: 1, unit: "tbsp" }
    ],
    "Lemon Herb Cod": [
      { item: "Cod fillet", amount: 6, unit: "oz" },
      { item: "Lemon", amount: 1, unit: "whole" },
      { item: "Fresh herbs", amount: 2, unit: "tbsp" },
      { item: "Brown rice", amount: 0.5, unit: "cup" }
    ],
    "Beef Stir Fry": [
      { item: "Beef strips", amount: 5, unit: "oz" },
      { item: "Broccoli", amount: 1, unit: "cup" },
      { item: "Bell peppers", amount: 1, unit: "cup" },
      { item: "Soy sauce", amount: 2, unit: "tbsp" },
      { item: "Sesame oil", amount: 1, unit: "tsp" }
    ]
  };
}


  // Daily Motivation API endpoint  
  app.get("/api/ai/daily-motivation", async (req, res) => {
    try {
      const { userId = "1", name = "friend", seed = "default" } = req.query;
      const today = new Date().toDateString();

      const openai = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      });

      const prompt = `Generate a personalized, uplifting daily motivation quote for ${name}. Make it encouraging about their health and wellness journey. Keep it under 50 words and make it inspiring.`;

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 50,
        temperature: 0.7,
        seed: (seed as string).split('').reduce((a, b) => { a = ((a << 5) - a) + b.charCodeAt(0); return a & a; }, 0) // Convert seed to number
      });

      const personalizedQuote = response.choices[0].message.content?.trim();

      res.json({ 
        quote: personalizedQuote || "Every healthy choice you make today builds the strong, vibrant future you deserve.",
        date: today,
        personalized: true
      });

    } catch (error) {
      console.error("Error generating daily motivation:", error);
      // Fallback to a generic motivational quote if OpenAI fails
      const fallbackQuotes = [
        "Every healthy choice you make today builds the strong, vibrant future you deserve.",
        "Your wellness journey is unique and beautiful - celebrate every small victory.",
        "Nourish your body with intention, fuel your dreams with determination.",
        "Progress over perfection - every step forward counts in your health journey.",
        "You have the power to transform your health one meal, one choice at a time."
      ];

      const today = new Date().toDateString();
      const dailyIndex = Math.abs(today.split('').reduce((a, b) => a + b.charCodeAt(0), 0)) % fallbackQuotes.length;

      res.json({ 
        quote: fallbackQuotes[dailyIndex],
        date: today,
        personalized: false
      });
    }
  });

  // Intelligent Mental Health Support AI endpoint
  app.post("/api/ai/mental-health-support", async (req, res) => {
    try {
      const { message, context, userId = "1" } = req.body;

      // Mental health support - simplified response for now
      // TODO: Implement full mental health service
      const supportResponse = `Thank you for sharing. I'm here to support you. Remember that taking care of your mental health is just as important as your physical health.`;

      const result = {
        response: supportResponse,
        conversation: {
          id: `conv-${Date.now()}`
        }
      };

      console.log(`🧠 Intelligent mental health support provided for user: ${userId}`);

      res.json({
        response: result.response,
        timestamp: new Date().toISOString(),
        context: context,
        conversationId: result.conversation.id
      });
    } catch (error: any) {
      console.error("❌ Mental health support error:", error);
      res.status(500).json({ 
        message: "I'm experiencing some technical difficulties right now, but I want you to know that reaching out shows real strength. Please try again in a moment, or consider speaking with a trusted friend or professional if you need immediate support."
      });
    }
  });

  // Get conversation history endpoint
  app.get("/api/mental-health/history/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      // TODO: Implement conversation history
      const conversations: any[] = [];
      res.json({ conversations });
    } catch (error: any) {
      console.error("❌ Error fetching conversation history:", error);
      res.status(500).json({ message: "Failed to fetch conversation history" });
    }
  });

  // Rate conversation endpoint
  app.post("/api/mental-health/rate/:conversationId", async (req, res) => {
    try {
      const { conversationId } = req.params;
      const { rating } = req.body;
      // TODO: Implement conversation rating
      console.log(`Rating conversation ${conversationId}: ${rating}`);
      res.json({ success: true });
    } catch (error: any) {
      console.error("❌ Error rating conversation:", error);
      res.status(500).json({ message: "Failed to rate conversation" });
    }
  });

  // Voice transcription endpoint using OpenAI Whisper
  const upload = multer({ storage: multer.memoryStorage() });

  app.post('/api/voice/transcribe', upload.single('audio'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No audio file provided' });
      }

      if (!process.env.OPENAI_API_KEY) {
        return res.status(503).json({ error: 'OpenAI API key not configured' });
      }

      console.log('🎤 Transcribing audio file...');

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // Convert buffer to file-like object for OpenAI
      const audioFile = new File([req.file.buffer as unknown as BlobPart], 'audio.wav', { type: 'audio/wav' });

      const transcription = await openai.audio.transcriptions.create({
        file: audioFile,
        model: 'whisper-1',
      });

      console.log('✅ Transcription result:', transcription.text);
      res.json({ transcript: transcription.text });
    } catch (error) {
      console.error('❌ Transcription error:', error);
      res.status(500).json({ error: 'Failed to transcribe audio' });
    }
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Test SMS endpoint for verification
  // ──────────────────────────────────────────────────────────────────────────────
  app.post("/api/test-sms", ...developmentTestOnly, async (req, res) => {
    try {
      const { message } = req.body;
      // A test text can only go to the administrator's own verified number.
      const phone = await phoneState((req as AuthenticatedRequest).authUser.id);
      const phoneNumber = phone.phoneVerified ? phone.phoneE164 : null;

      if (!phoneNumber || !message) {
        return res.status(400).json({ error: "A verified phone number on your account and a message are required" });
      }

      // Import SMS service
      const { sendSMS } = await import("./smsService");

      console.log(`🧪 Testing SMS notification`);
      const success = await sendSMS(phoneNumber, message);

      if (success) {
        res.json({ success: true, message: "SMS sent successfully" });
      } else {
        res.status(500).json({ success: false, error: "Failed to send SMS" });
      }
    } catch (error: any) {
      console.error("❌ Test SMS error:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Voice command parsing endpoint
  app.post('/api/voice/parse', requireAuth, requireActiveAccess, async (req, res) => {
    try {
      const { transcript } = req.body;
      if (!transcript) {
        return res.status(400).json({ error: 'Transcript required' });
      }

      console.log('🎯 Parsing voice command:', transcript);

      // Import and use the voice command parser
      const { VoiceCommandParser } = await import('./voiceCommandParser.js');
      const parser = new VoiceCommandParser();

      const result = await parser.parseCommand(transcript, '1'); // TODO: Get actual user ID from session
      console.log('✅ Voice command parsed:', result);

      res.json(result);
    } catch (error) {
      console.error('❌ Voice parsing error:', error);
      res.status(500).json({ 
        action: 'error',
        speech: "I'm sorry, I didn't understand that. Could you try again?",
        error: 'Failed to parse voice command' 
      });
    }
  });

  // Voice meal logging endpoint - directly logs meals with time parsing
  app.post('/api/voice/log-meal', requireAuth, async (req, res) => {
    try {
      // The meal is logged to the signed-in account. A supplied userId is ignored.
      const userId = (req as AuthenticatedRequest).authUser.id;
      const { transcript } = req.body;
      if (!transcript) {
        return res.status(400).json({ error: 'Transcript required' });
      }

      console.log('🍽️ Voice meal logging:', transcript);

      // Use the same time parsing logic as in meal logs
      const parseTimeFromTextToToday = (text: string, today = new Date()): Date | null => {
        const twelve = text.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([AaPp][Mm])\b/);
        if (twelve) {
          let hour = parseInt(twelve[1], 10);
          const minute = twelve[2] ? parseInt(twelve[2], 10) : 0;
          const ampm = twelve[3].toLowerCase();
          if (ampm === "pm" && hour !== 12) hour += 12;
          if (ampm === "am" && hour === 12) hour = 0;
          const d = new Date(today);
          d.setHours(hour, minute, 0, 0);
          return d;
        }
        const twentyFour = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
        if (twentyFour) {
          const hour = parseInt(twentyFour[1], 10);
          const minute = parseInt(twentyFour[2], 10);
          const d = new Date(today);
          d.setHours(hour, minute, 0, 0);
          return d;
        }
        const loose = text.match(/\bat\s*(1[0-2]|0?[1-9])\s*([AaPp][Mm])\b/);
        if (loose) {
          let hour = parseInt(loose[1], 10);
          const ampm = loose[2].toLowerCase();
          if (ampm === "pm" && hour !== 12) hour += 12;
          if (ampm === "am" && hour === 12) hour = 0;
          const d = new Date(today);
          d.setHours(hour, 0, 0, 0);
          return d;
        }
        return null;
      }

      // Parse time from the transcript
      const parsedTime = parseTimeFromTextToToday(transcript);
      const mealTime = parsedTime || new Date();

      // Extract meal description from transcript
      let description = transcript.trim();

      // If description is too short, use the original transcript
      if (description.length < 10) {
        description = transcript;
      }

      // Save to database using the same logic as regular meal logs
      const dateString = mealTime.toISOString().split('T')[0];
      const hour = mealTime.getHours();
      let mealSlot = "snack";
      if (hour >= 6 && hour < 11) mealSlot = "breakfast";
      else if (hour >= 11 && hour < 16) mealSlot = "lunch";
      else if (hour >= 16 && hour < 22) mealSlot = "dinner";

      const [newMealLog] = await db
        .insert(mealLogsEnhanced)
        .values({
          userId,
          customName: description,
          date: dateString,
          mealSlot,
          source: "manual"
        })
        .returning();

      console.log('✅ Voice meal logged:', newMealLog);

      // Format response time for speech
      const timeStr = mealTime.toLocaleTimeString('en-US', { 
        hour: 'numeric', 
        minute: '2-digit',
        hour12: true 
      });

      const speechResponse = parsedTime 
        ? `Perfect! I've logged your meal at ${timeStr}. ${description}`
        : `Got it! I've logged your meal for right now: ${description}`;

      res.json({
        action: 'mealLogged',
        speech: speechResponse,
        data: {
          mealLog: newMealLog,
          parsedTime: parsedTime ? timeStr : null
        }
      });

    } catch (error) {
      console.error('❌ Voice meal logging error:', error);
      res.status(500).json({ 
        action: 'error',
        speech: "Sorry, I couldn't log your meal right now. Please try again.",
        error: 'Failed to log meal from voice command' 
      });
    }
  });

  // Glycemic settings routes
  app.post("/api/glycemic-settings", async (req, res) => {
    try {
      const { bloodGlucose, preferredCarbs, defaultPortion } = req.body;
      const userId = "1"; // TODO: Get from session/auth

      await saveGlycemicSettings({
        userId,
        bloodGlucose,
        preferredCarbs: preferredCarbs || [],
        defaultPortion: defaultPortion || 1.0
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to save glycemic settings:", error);
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  app.get("/api/glycemic-settings", async (req, res) => {
    try {
      const userId = "1"; // TODO: Get from session/auth
      const settings = await getGlycemicSettings(userId);
      res.json(settings || { bloodGlucose: null, preferredCarbs: [], defaultPortion: 1.0 });
    } catch (error) {
      console.error("Failed to load glycemic settings:", error);
      res.status(500).json({ error: "Failed to load settings" });
    }
  });

  // Water logs routes — canonical mount in server/index.ts

  // POST /api/meal-plan-archive - Direct route to avoid Vite middleware interference
  app.post("/api/meal-plan-archive", requireAuth, async (req, res) => {
    try {
      console.log("🎯 MEAL PLAN ARCHIVE ROUTE HIT DIRECTLY!");
      const userId = (req as AuthenticatedRequest).authUser.id;

      console.log("Received meal plan archive request");

      // Create archive entry with correct aiMealPlanArchive schema structure
      const mealPlanData = {
        userId,
        title: req.body.title || "AI Generated Meal Plan",
        dietOverride: req.body.dietOverride || null,
        durationDays: req.body.durationDays || 7,
        mealsPerDay: req.body.mealsPerDay || 3,
        snacksPerDay: req.body.snacksPerDay || 0,
        selectedIngredients: req.body.selectedIngredients || [],
        schedule: req.body.schedule || [],
        slots: req.body.slots || [],
        status: req.body.status || "accepted"
      };

      console.log("Mapped meal plan data:", JSON.stringify(mealPlanData, null, 2));

      const [newPlan] = await db
        .insert(aiMealPlanArchive)
        .values(mealPlanData)
        .returning();

      console.log("Successfully created meal plan:", newPlan.id);
      res.status(201).json(newPlan);
    } catch (error) {
      console.error("Error creating meal plan:", error);
      console.error("Request body:", req.body);

      if (error instanceof Error) {
        console.error("Error message:", error.message);
        console.error("Error stack:", error.stack);
      }

      res.status(400).json({ 
        error: "Failed to create meal plan",
        details: error instanceof Error ? error.message : String(error),
        requestBody: req.body
      });
    }
  });

  // Import and mount meal plan archive routes (keeping original as backup)
  const mealPlanArchiveRoutes = (await import("./routes/mealPlanArchive.routes")).default;
  app.use("/api", mealPlanArchiveRoutes);

  // Import and mount phone verification routes
  const phoneRouter = (await import("./routes/phone")).default;
  const twilioInboundRouter = (await import("./routes/twilioInbound")).default;
  app.use("/api", phoneRouter);
  app.use("/api", twilioInboundRouter);

  // Barcode Scanner API - Open Food Facts integration
  app.get("/api/barcode/:code", async (req, res) => {
    try {
      const { code } = req.params;
      console.log(`🔍 Looking up barcode: ${code}`);

      // Validate barcode format (basic check)
      if (!code || code.length < 8) {
        return res.status(400).json({ error: "Invalid barcode format" });
      }

      // Call Open Food Facts API
      const response = await fetch(`https://world.openfoodfacts.org/api/v0/product/${code}.json`);
      const data = await response.json();

      if (!data || data.status === 0) {
        return res.status(404).json({ error: "Product not found" });
      }

      const product = data.product;

      // Extract nutrition data (per 100g by default)
      const nutriments = product.nutriments || {};
      const serving = product.serving_size || "100g";

      // Calculate serving size multiplier
      let servingMultiplier = 1;
      const servingMatch = serving.match(/(\d+(?:\.\d+)?)/);
      if (servingMatch && product.serving_size) {
        servingMultiplier = parseFloat(servingMatch[1]) / 100;
      }

      const foodData = {
        name: product.product_name || product.generic_name || "Unknown Product",
        brand: product.brands || undefined,
        servingDesc: serving,
        calories: nutriments["energy-kcal_100g"] ? Math.round(nutriments["energy-kcal_100g"] * servingMultiplier) : null,
        protein: nutriments["proteins_100g"] ? Math.round(nutriments["proteins_100g"] * servingMultiplier * 10) / 10 : null,
        carbs: nutriments["carbohydrates_100g"] ? Math.round(nutriments["carbohydrates_100g"] * servingMultiplier * 10) / 10 : null,
        fat: nutriments["fat_100g"] ? Math.round(nutriments["fat_100g"] * servingMultiplier * 10) / 10 : null
      };

      console.log(`✅ Found product: ${foodData.name} - ${foodData.calories || 'N/A'} kcal`);
      res.json(foodData);

    } catch (error: any) {
      console.error("❌ Barcode lookup error:", error);
      res.status(500).json({ error: "Failed to lookup product", details: error.message });
    }
  });

  // Meal Log API - Enhanced version with barcode support
  app.post("/api/meal-log", requireAuth, async (req, res) => {
    try {
      const { userId, localDate, mealSlot, barcode, servings, customName } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!userId || !localDate || !mealSlot) {
        return res.status(400).json({ error: "Missing required fields: userId, localDate, mealSlot" });
      }
      if (String(userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      console.log(`🍽️ Adding meal log entry: ${userId} | ${localDate} | ${mealSlot} | barcode: ${barcode}`);

      let calories = 0, protein = 0, carbs = 0, fat = 0, fiber = 0, sodium = 0, sugar = 0;
      let source = "manual";
      let name = customName || "Manual Entry";

      // If barcode provided, fetch nutrition data
      if (barcode) {
        try {
          const response = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`);
          const data = await response.json();

          if (data && data.status === 1) {
            const product = data.product;
            const servingSize = servings || 1;

            name = product.product_name || product.generic_name || `Product ${barcode}`;
            source = "barcode";

            // Calculate nutrition values per serving
            const nutriments = product.nutriments || {};
            calories = (nutriments["energy-kcal_100g"] || 0) * servingSize;
            protein = (nutriments["proteins_100g"] || 0) * servingSize;
            carbs = (nutriments["carbohydrates_100g"] || 0) * servingSize;
            fat = (nutriments["fat_100g"] || 0) * servingSize;
            fiber = (nutriments["fiber_100g"] || 0) * servingSize;
            sodium = (nutriments["sodium_100g"] || 0) * servingSize * 1000; // Convert g to mg
            sugar = (nutriments["sugars_100g"] || 0) * servingSize;

            console.log(`✅ Found nutrition data: ${name} - ${Math.round(calories)} kcal`);
          }
        } catch (barcodeError) {
          console.error("Barcode lookup failed, using manual entry:", barcodeError);
        }
      }

      // Insert meal log entry
      const [mealLog] = await db
        .insert(mealLogsEnhanced)
        .values({
          userId: authUserId,
          date: localDate,
          mealSlot,
          source,
          barcode: barcode || null,
          customName: customName || null,
          servings: String(servings || 1),
          calories: String(Math.round(calories)),
          protein: String(Math.round(protein * 10) / 10),
          carbs: String(Math.round(carbs * 10) / 10),
          fat: String(Math.round(fat * 10) / 10),
          fiber: String(Math.round(fiber * 10) / 10),
          sodium: String(Math.round(sodium)),
          sugar: String(Math.round(sugar * 10) / 10),
        })
        .returning();

      console.log(`✅ Meal log entry created: ${mealLog.id}`);
      res.status(201).json(mealLog);

    } catch (error: any) {
      console.error("❌ Meal log creation error:", error);
      res.status(500).json({ error: "Failed to create meal log entry", details: error.message });
    }
  });

  // GLP-1 Meal Log API - accepts pre-calculated nutrition data
  app.post("/api/meal-log/glp1", requireAuth, async (req, res) => {
    try {
      const { userId, localDate, mealSlot, mealName, servings, nutrition } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!userId || !localDate || !mealSlot || !mealName || !nutrition) {
        return res.status(400).json({ error: "Missing required fields: userId, localDate, mealSlot, mealName, nutrition" });
      }
      if (String(userId) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      console.log(`[GLP-1 meal log] userId=${userId} date=${localDate} slot=${mealSlot}`);

      // Use pre-calculated nutrition data from GLP-1 meals
      const calories = Math.round(nutrition.calories * servings);
      const protein = Math.round(nutrition.protein * servings * 10) / 10;
      const carbs = Math.round(nutrition.carbs * servings * 10) / 10;
      const fat = Math.round(nutrition.fat * servings * 10) / 10;

      // Insert meal log entry
      const [mealLog] = await db
        .insert(mealLogsEnhanced)
        .values({
          userId: authUserId,
          date: localDate,
          mealSlot,
          source: "glp1_meals",
          barcode: null,
          customName: mealName,
          servings: String(servings),
          calories: String(calories),
          protein: String(protein),
          carbs: String(carbs),
          fat: String(fat),
          fiber: String(0),
          sodium: String(0),
          sugar: String(0),
        })
        .returning();

      console.log(`✅ GLP-1 meal log entry created: ${mealLog.id}`);
      res.status(201).json(mealLog);

    } catch (error: any) {
      console.error("❌ GLP-1 meal log creation error:", error);
      res.status(500).json({ error: "Failed to create GLP-1 meal log entry", details: error.message });
    }
  });

  // ==== BARCODE SCANNING API ENDPOINTS (MyFitnessPal-Style) ====

  // 1. Lookup barcode - main scanning endpoint
  app.get("/api/barcode/:code", async (req, res) => {
    try {
      const { code } = req.params;

      if (!code) {
        return res.status(400).json({ error: "Barcode is required" });
      }

      const { lookupBarcode } = await import("./services/barcodeService");
      const food = await lookupBarcode(code);

      if (!food) {
        return res.status(404).json({ 
          notFound: true,
          message: "Product not found",
          barcode: code 
        });
      }

      // Return normalized food data
      res.json({
        food_id: food.id,
        barcode: food.barcode,
        name: food.name,
        brand: food.brand,
        serving_sizes: food.servingSizes,
        nutr_per_serving: food.nutrPerServing,
        verified: food.verified,
        source: food.source
      });
    } catch (error) {
      console.error("Barcode lookup error:", error);
      res.status(500).json({ error: "Failed to lookup barcode" });
    }
  });

  // 2. Log food entry to diary
  app.post("/api/diary/log", requireAuth, async (req, res) => {
    try {
      const { user_id, date_local, meal_slot, food_id, barcode, serving_label, servings } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      // Validation
      if (!user_id || !date_local || !meal_slot || !food_id || !serving_label || servings === undefined) {
        return res.status(400).json({ error: "Missing required fields" });
      }
      if (String(user_id) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      if (!["breakfast", "lunch", "dinner", "snack"].includes(meal_slot)) {
        return res.status(400).json({ error: "Invalid meal slot" });
      }

      if (servings < 0.1 || servings > 10) {
        return res.status(400).json({ error: "Invalid servings amount" });
      }

      const { logFood } = await import("./services/barcodeService");
      const result = await logFood({
        userId: authUserId,
        dateLocal: date_local,
        mealSlot: meal_slot,
        foodId: food_id,
        barcode,
        servingLabel: serving_label,
        servings: Number(servings)
      });

      res.json({
        entry: result.entry,
        totals: result.totals,
        message: `Added to ${meal_slot} · ${result.totals.kcal} kcal`
      });
    } catch (error: any) {
      console.error("Food logging error:", error);
      res.status(500).json({ error: error.message || "Failed to log food" });
    }
  });

  // 3. Add new food (when barcode not found)
  app.post("/api/foods", async (req, res) => {
    try {
      const { barcode, name, brand, serving_label, serving_grams, nutrition } = req.body;

      if (!barcode || !name || !serving_label || !serving_grams || !nutrition) {
        return res.status(400).json({ error: "Missing required fields for food creation" });
      }

      if (!nutrition.kcal || !nutrition.protein_g || !nutrition.carbs_g || !nutrition.fat_g) {
        return res.status(400).json({ error: "Basic nutrition information required" });
      }

      const { addNewFood } = await import("./services/barcodeService");
      const food = await addNewFood({
        barcode,
        name,
        brand,
        servingLabel: serving_label,
        servingGrams: Number(serving_grams),
        nutrition
      });

      res.json({
        food_id: food.id,
        barcode: food.barcode,
        name: food.name,
        brand: food.brand,
        serving_sizes: food.servingSizes,
        nutr_per_serving: food.nutrPerServing,
        verified: food.verified,
        source: food.source
      });
    } catch (error) {
      console.error("Add food error:", error);
      res.status(500).json({ error: "Failed to add new food" });
    }
  });

  // 4. Get day totals for nutrition dashboard
  app.get("/api/diary/totals", requireAuth, async (req, res) => {
    try {
      const { user_id, date_local } = req.query;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!user_id || !date_local) {
        return res.status(400).json({ error: "user_id and date_local are required" });
      }
      if (String(user_id) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const { getDayTotals } = await import("./services/barcodeService");
      const totals = await getDayTotals(authUserId, String(date_local));

      res.json(totals);
    } catch (error) {
      console.error("Day totals error:", error);
      res.status(500).json({ error: "Failed to get day totals" });
    }
  });

  // 5. Delete diary entry (for undo functionality)
  app.delete("/api/diary/:entry_id", requireAuth, async (req, res) => {
    try {
      const { entry_id } = req.params;
      const { user_id, date_local } = req.body;
      const authUserId = (req as AuthenticatedRequest).authUser.id;

      if (!entry_id) {
        return res.status(400).json({ error: "Entry ID is required" });
      }
      if (user_id && String(user_id) !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const { db } = await import("./db");
      const { foodDiary } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");

      // Ownership is enforced by the mutation predicate to prevent TOCTOU access.
      await db.delete(foodDiary).where(and(
        eq(foodDiary.id, entry_id),
        eq(foodDiary.userId, authUserId)
      ));

      // Return updated totals if user info provided
      if (user_id && date_local) {
        const { getDayTotals } = await import("./services/barcodeService");
        const totals = await getDayTotals(authUserId, date_local);
        res.json({ success: true, totals });
      } else {
        res.json({ success: true });
      }
    } catch (error) {
      console.error("Delete diary entry error:", error);
      res.status(500).json({ error: "Failed to delete diary entry" });
    }
  });

  // 6. Get user's food diary for a specific date
  app.get("/api/diary/:user_id/:date_local", requireAuth, async (req, res) => {
    try {
      const { user_id, date_local } = req.params;
      if (user_id !== (req as AuthenticatedRequest).authUser.id) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const { db } = await import("./db");
      const { foodDiary } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");

      const entries = await db
        .select()
        .from(foodDiary)
        .where(
          and(
            eq(foodDiary.userId, (req as AuthenticatedRequest).authUser.id),
            eq(foodDiary.dateLocal, date_local)
          )
        )
        .orderBy(foodDiary.createdAt);

      // Group by meal slot
      const grouped = entries.reduce((acc, entry) => {
        if (!acc[entry.mealSlot]) {
          acc[entry.mealSlot] = [];
        }
        acc[entry.mealSlot].push(entry);
        return acc;
      }, {} as Record<string, any[]>);

      // Calculate totals
      const { getDayTotals } = await import("./services/barcodeService");
      const totals = await getDayTotals((req as AuthenticatedRequest).authUser.id, date_local);

      res.json({
        entries: grouped,
        totals
      });
    } catch (error) {
      console.error("Get diary error:", error);
      res.status(500).json({ error: "Failed to get diary entries" });
    }
  });

  app.post("/api/apply-guidance", async (req, res) => {
    try {
      const { name, goal, struggle, commitment } = req.body;

      const trimmedName = typeof name === "string" ? name.trim() : "";
      const trimmedGoal = typeof goal === "string" ? goal.trim() : "";
      const trimmedStruggle = typeof struggle === "string" ? struggle.trim() : "";

      if (!trimmedName || !trimmedGoal || !trimmedStruggle || typeof commitment !== "boolean") {
        return res.status(400).json({ error: "Missing required fields: name, goal, struggle, commitment" });
      }

      const emailHtml = `
        <h2>New Personal Guidance Application</h2>
        <p><strong>Name:</strong> ${trimmedName}</p>
        <p><strong>Primary Goal:</strong> ${trimmedGoal}</p>
        <p><strong>Biggest Struggle:</strong> ${trimmedStruggle}</p>
        <p><strong>6-Month Commitment Acknowledged:</strong> ${commitment ? "Yes" : "No"}</p>
        <hr />
        <p><em>Submitted at ${new Date().toISOString()}</em></p>
      `;

      const emailSent = await sendEmail({
        to: "support@myperfectmeals.ai",
        subject: `Personal Guidance Application from ${trimmedName}`,
        html: emailHtml,
        text: `New Personal Guidance Application\n\nName: ${trimmedName}\nGoal: ${trimmedGoal}\nStruggle: ${trimmedStruggle}\nCommitment: ${commitment ? "Yes" : "No"}\n\nSubmitted at ${new Date().toISOString()}`,
      });

      if (!emailSent) {
        console.error(`❌ Failed to send Personal Guidance notification email for ${trimmedName}`);
        return res.status(500).json({ error: "Failed to send application notification" });
      }

      console.log(`✅ Personal Guidance application received from ${trimmedName}`);
      res.status(200).json({ success: true });
    } catch (error) {
      console.error("❌ Personal Guidance application error:", error);
      res.status(500).json({ error: "Failed to process application" });
    }
  });

  const httpServer = createServer(app);
  // Recipe action routes
  app.post("/api/recipes/:id/save", requireAuth, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const recipeId = req.params.id;

      // For now, just return success - in production this would save to a favorites table
      console.log(`Saving recipe ${recipeId} for user ${userId}`);

      res.json({ success: true });
    } catch (error) {
      console.error("Error saving recipe:", error);
      res.status(500).json({ error: "Failed to save recipe" });
    }
  });

  app.post("/api/recipes/:id/add-to-week", requireAuth, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const recipeId = req.params.id;
      const { day, slot } = req.body;

      if (!day || !slot) {
        return res.status(400).json({ error: "day and slot required" });
      }

      console.log(`Adding recipe ${recipeId} to weekly plan for user ${userId} on day ${day} in slot ${slot}`);

      // Import the weekly plan repository functions
      const { getWeeklyPlan, upsertWeeklyPlan } = require("./db/repo.weeklyPlan");

      // Get current weekly plan or create a new one
      let currentPlan = await getWeeklyPlan(userId);
      let planData = currentPlan?.plan || {
        meals: Array(7).fill(null).map((_, i) => ({
          day: i + 1,
          breakfast: null,
          lunch: null,
          dinner: null,
          snack: null
        }))
      };

      // Find the recipe in our data sources to get full details
      const { breakfastMeals } = require("../client/src/data/breakfastMealsData");

      let recipeData = null;
      let templateData = null;

      // Look for the recipe in breakfast meals
      for (const meal of breakfastMeals) {
        if (meal.id === recipeId || meal.slug === recipeId) {
          recipeData = meal;
          // Default to classic template, but could be extended to handle specific template selection
          templateData = meal.templates.classic;
          break;
        }
      }

      if (!recipeData) {
        return res.status(404).json({ error: "Recipe not found" });
      }

      // Create the meal entry for the weekly plan
      const mealEntry = {
        id: recipeData.id,
        slug: recipeData.slug,
        name: templateData.name,
        description: templateData.description,
        image: recipeData.image,
        type: slot,
        servings: recipeData.baseServings,
        ingredients: templateData.ingredients,
        instructions: templateData.instructions,
        healthBadges: templateData.healthBadges,
        addedAt: new Date().toISOString()
      };

      // Update the specific day and slot
      const dayIndex = day - 1;
      if (dayIndex >= 0 && dayIndex < 7) {
        planData.meals[dayIndex][slot] = mealEntry;
      }

      // Calculate basic nutrition totals (simplified)
      let totalCalories = 0;
      let totalProtein = 0;
      let totalCarbs = 0;
      let totalFat = 0;

      planData.meals.forEach((dayMeals: any) => {
        Object.values(dayMeals).forEach((meal: any) => {
          if (meal && typeof meal === 'object' && meal.id) {
            // Basic estimation - in production this would use proper nutrition data
            totalCalories += 400; // rough estimate per meal
            totalProtein += 20;
            totalCarbs += 50;
            totalFat += 15;
          }
        });
      });

      const planParams = {
        lastUpdated: new Date().toISOString(),
        version: "1.0",
        source: "manual_add"
      };

      // Save the updated plan to database
      await upsertWeeklyPlan(userId, planData, planParams);

      const updatedPlan = {
        weeks: [{
          days: planData.meals.map((dayMeals: any) => ({
            day: dayMeals.day,
            meals: {
              breakfast: dayMeals.breakfast,
              lunch: dayMeals.lunch,
              dinner: dayMeals.dinner,
              snack: dayMeals.snack
            }
          }))
        }]
      };

      const planMeta = {
        source: "TEMPLATE_PICKER",
        service: "user_selection",
        totalCalories,
        totalProtein,
        totalCarbs,
        totalFat
      };

      console.log(`✅ Successfully added ${recipeData.name} to ${slot} on day ${day}`);

      res.json({ 
        success: true, 
        plan: updatedPlan, 
        meta: planMeta,
        message: `${recipeData.name} added to weekly plan successfully` 
      });
    } catch (error) {
      console.error("Error adding recipe to week:", error);
      res.status(500).json({ error: "Failed to add recipe to weekly plan" });
    }
  });

  // Send current weekly plan to macros
  app.post("/api/macros/from-current", async (req, res) => {
    try {
      const userId = "00000000-0000-0000-0000-000000000001"; // Default user ID

      console.log(`Computing macros from current plan for user ${userId}`);

      // For now, return mock totals - in production this would:
      // 1. Load meal_plans_current for user
      // 2. Compute totals from all meals in the plan
      // 3. Return daily and weekly totals

      const mockTotals = {
        daily: Array(7).fill(null).map((_, i) => ({
          day: i + 1,
          calories: 1800 + Math.floor(Math.random() * 400),
          protein: 120 + Math.floor(Math.random() * 40),
          carbs: 180 + Math.floor(Math.random() * 60),
          fat: 60 + Math.floor(Math.random() * 20),
          fiber: 25 + Math.floor(Math.random() * 10)
        })),
        weekly: {
          calories: 14000,
          protein: 980,
          carbs: 1400,
          fat: 490,
          fiber: 210
        }
      };

      res.json({ 
        success: true, 
        totals: mockTotals
      });
    } catch (error) {
      console.error("Error computing macros from current plan:", error);
      res.status(500).json({ error: "Failed to compute macros" });
    }
  });

  // Cultural Cuisines recipes
  app.post('/api/cultural-cuisines/recipes', async (req, res) => {
    try {
      const { cuisineCode, menuSlug, name, servings, ingredients, instructions, photo_url } = req.body;

      if (!name || !ingredients || !instructions) {
        return res.status(400).json({ error: 'Missing required fields: name, ingredients, or instructions' });
      }

      const recipe = {
        id: `cultural_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`,
        cuisineCode: cuisineCode || 'general',
        menuSlug: menuSlug || null,
        name,
        servings: Number(servings) || 4,
        ingredients,
        instructions,
        photo_url: photo_url || null,
        createdAt: new Date().toISOString()
      };

      console.log('✅ Cultural recipe created:', recipe);
      res.status(201).json(recipe);
    } catch (error) {
      console.error('❌ Error creating cultural recipe:', error);
      res.status(500).json({ error: 'Failed to create recipe' });
    }
  });

  // User Meal Preferences API endpoints for Cafeteria Setup
  app.get("/api/user-meal-prefs/:userId", requireAuth, async (req, res) => {
    try {
      const { userId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const [prefs] = await db
        .select()
        .from(userMealPrefs)
        .where(eq(userMealPrefs.userId, authUserId));

      if (!prefs) {
        // Return default preferences if none exist
        return res.json({
          userId: authUserId,
          goal: "maint",
          likes: [],
          avoid: [],
          vegOptOut: false,
          updatedAt: new Date().toISOString()
        });
      }

      res.json(prefs);
    } catch (error) {
      console.error("Error fetching user meal preferences:", error);
      res.status(500).json({ error: "Failed to fetch user preferences" });
    }
  });

  app.put("/api/user-meal-prefs/:userId", requireAuth, async (req, res) => {
    try {
      const { userId } = req.params;
      const authUserId = (req as AuthenticatedRequest).authUser.id;
      if (userId !== authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const validatedData: any = insertUserMealPrefsSchema.parse({
        ...req.body,
        userId: authUserId,
        updatedAt: new Date(),
      });

      const [updatedPrefs] = await db
        .insert(userMealPrefs)
        .values(validatedData)
        .onConflictDoUpdate({
          target: userMealPrefs.userId,
          set: {
            goal: validatedData.goal,
            likes: validatedData.likes,
            avoid: validatedData.avoid,
            vegOptOut: validatedData.vegOptOut,
            updatedAt: validatedData.updatedAt,
          },
        })
        .returning();

      res.json(updatedPrefs);
    } catch (error) {
      console.error("Error updating user meal preferences:", error);
      res.status(500).json({ error: "Failed to update user preferences" });
    }
  });

  // ── Canonical active-protocol state ────────────────────────────────────────
  // Single endpoint the client reads to decide which protocol badge to show.
  // Server-resolved: calls resolveGLP1GlobalContext (same resolver used by every
  // food-generation surface) so the badge always matches what the AI actually
  // received — not what the client guesses from selectedMealBuilder.
  app.get("/api/nutrition/active-protocol", requireAuth, async (req, res) => {
    try {
      const userId = String((req as any).user?.id ?? "");
      if (!userId) return res.status(400).json({ error: "Not authenticated" });

      const today = new Date().toISOString().split("T")[0];

      // Resolve GLP-1 state via canonical resolver
      const { resolveGLP1GlobalContext } = await import("./services/glp1/resolveGLP1GlobalContext");
      const glp1Ctx = await resolveGLP1GlobalContext(userId, today, "lunch");

      // Performance mode from user profile column
      const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      const performanceActive = !!((dbUser as any)?.performanceModeEnabled);

      return res.json({
        glp1Active: glp1Ctx.isActive,
        performanceActive,
        activationSources: glp1Ctx.activationSources,
        resolvedTargets: glp1Ctx.isActive ? glp1Ctx.resolvedTargets : null,
      });
    } catch (err: any) {
      console.error("[active-protocol]", err);
      return res.status(500).json({ error: "Failed to resolve protocol state" });
    }
  });

  app.post("/api/generate-weekly-plan", requireAuth, requireActiveAccess, requireMacroProfile, async (req, res) => {
    try {
      const { userId, weeks = 1, mealsPerDay = 3, snacksPerDay = 1 } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "userId is required" });
      }

      // 🚨 SAFETY INTELLIGENCE LAYER: Load user's allergy profile
      // Weekly plan uses templates so we don't have user input to check,
      // but the profile is used for filtering generated meals
      
      // Fetch user preferences
      const [userPrefs] = await db
        .select()
        .from(userMealPrefs)
        .where(eq(userMealPrefs.userId, userId));

      // Generate a simple meal plan using existing logic
      const generatedPlan = generateQuickMeals(weeks, mealsPerDay, snacksPerDay);

      // Apply user preferences if available
      let filteredPlan = generatedPlan;
      const avoid = userPrefs?.avoid ?? [];
      if (avoid.length > 0) {
        filteredPlan = generatedPlan.filter(meal => 
          !avoid.some(avoidItem => 
            meal.name.toLowerCase().includes(avoidItem.toLowerCase())
          )
        );
      }

      res.json({
        success: true,
        plan: filteredPlan,
        preferences: userPrefs || null,
        generatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error generating weekly meal plan:", error);
      res.status(500).json({ error: "Failed to generate meal plan" });
    }
  });

  // Helper function to generate quick meals for Plan Builder (fast, no complex logic)
  function generateQuickMeals(weeks: number, mealsPerDay: number, snacksPerDay: number) {
    const quickMeals = [
      { name: "Avocado Toast with Eggs", type: "breakfast", calories: 380, protein: 18, time: "07:00" },
      { name: "Greek Yogurt Parfait", type: "breakfast", calories: 320, protein: 20, time: "07:00" },
      { name: "Oatmeal with Berries", type: "breakfast", calories: 290, protein: 12, time: "07:00" },
      { name: "Grilled Chicken Salad", type: "lunch", calories: 450, protein: 35, time: "12:00" },
      { name: "Turkey Sandwich", type: "lunch", calories: 420, protein: 28, time: "12:00" },
      { name: "Quinoa Bowl", type: "lunch", calories: 380, protein: 22, time: "12:00" },
      { name: "Salmon with Vegetables", type: "dinner", calories: 520, protein: 42, time: "18:30" },
      { name: "Chicken Stir Fry", type: "dinner", calories: 480, protein: 38, time: "18:30" },
      { name: "Beef and Broccoli", type: "dinner", calories: 460, protein: 35, time: "18:30" },
      { name: "Mixed Nuts", type: "snack", calories: 180, protein: 6, time: "15:30" },
      { name: "Protein Smoothie", type: "snack", calories: 220, protein: 25, time: "15:30" },
      { name: "Apple with Peanut Butter", type: "snack", calories: 190, protein: 8, time: "15:30" }
    ];

    const meals = [];
    const totalDays = weeks * 7;

    for (let day = 0; day < totalDays; day++) {
      let mealId = 1;

      // Add main meals
      const breakfast = quickMeals.filter(m => m.type === 'breakfast')[day % 3];
      const lunch = quickMeals.filter(m => m.type === 'lunch')[day % 3];
      const dinner = quickMeals.filter(m => m.type === 'dinner')[day % 3];

      meals.push(
        { ...breakfast, id: mealId++, day, scheduledTime: breakfast.time },
        { ...lunch, id: mealId++, day, scheduledTime: lunch.time },
        { ...dinner, id: mealId++, day, scheduledTime: dinner.time }
      );

      // Add snacks
      for (let snack = 0; snack < snacksPerDay; snack++) {
        const snackMeal = quickMeals.filter(m => m.type === 'snack')[snack % 3];
        meals.push({ ...snackMeal, id: mealId++, day, scheduledTime: snackMeal.time });
      }
    }

    return meals;
  }

  // Helper function to generate sample meals for Plan Builder (backup function)
  function generateSampleMeals(weeks: number, mealsPerDay: number, snacksPerDay: number) {
    const sampleMeals = [
      { id: 1, name: "Avocado Toast with Eggs", type: "breakfast", calories: 380, protein: 18 },
      { id: 2, name: "Greek Yogurt Parfait", type: "breakfast", calories: 320, protein: 20 },
      { id: 3, name: "Oatmeal with Berries", type: "breakfast", calories: 290, protein: 12 },
      { id: 4, name: "Grilled Chicken Salad", type: "lunch", calories: 450, protein: 35 },
      { id: 5, name: "Turkey Sandwich", type: "lunch", calories: 420, protein: 28 },
      { id: 6, name: "Quinoa Bowl", type: "lunch", calories: 380, protein: 22 },
      { id: 7, name: "Salmon with Vegetables", type: "dinner", calories: 520, protein: 42 },
      { id: 8, name: "Chicken Stir Fry", type: "dinner", calories: 480, protein: 38 },
      { id: 9, name: "Beef and Broccoli", type: "dinner", calories: 460, protein: 35 },
      { id: 10, name: "Mixed Nuts", type: "snack", calories: 180, protein: 6 },
      { id: 11, name: "Protein Smoothie", type: "snack", calories: 220, protein: 25 },
      { id: 12, name: "Apple with Peanut Butter", type: "snack", calories: 190, protein: 8 }
    ];

    const meals = [];
    const totalDays = weeks * 7;

    for (let day = 0; day < totalDays; day++) {
      // Add breakfast, lunch, dinner
      const breakfast = sampleMeals.filter(m => m.type === 'breakfast')[day % 3];
      const lunch = sampleMeals.filter(m => m.type === 'lunch')[day % 3];
      const dinner = sampleMeals.filter(m => m.type === 'dinner')[day % 3];

      meals.push(
        { ...breakfast, day, scheduledTime: "07:00" },
        { ...lunch, day, scheduledTime: "12:00" },
        { ...dinner, day, scheduledTime: "18:30" }
      );

      // Add snacks
      for (let snack = 0; snack < snacksPerDay; snack++) {
        const snackMeal = sampleMeals.filter(m => m.type === 'snack')[snack % 3];
        meals.push({ ...snackMeal, day, scheduledTime: "15:30" });
      }
    }

    return meals;
  }

  // Helper function to categorize ingredients
  function categorizeIngredient(ingredient: string): string {
    const nonDairyMilkRe = /\b(almond|oat|soy|coconut|cashew|pea)\s*milk\b/;
    const nonDairyButterRe = /\b(peanut|almond|cashew|sunflower|apple|pumpkin)\s*butter\b/;
    const halfAndHalfRe = /\bhalf[\s&-]+and[\s&-]+half\b|half[\s-]*&[\s-]*half/;
    const produce = ['berries', 'avocado', 'vegetables', 'bell peppers', 'broccoli', 'sweet potato'];
    const protein = ['chicken', 'salmon', 'yogurt', 'eggs'];
    const dairy = ['yogurt', 'milk', 'cheese', 'butter', 'cream', 'ghee'];
    const pantry = ['quinoa', 'granola', 'olive oil', 'honey'];

    const lowerIngredient = ingredient.toLowerCase();

    const isNonDairy = nonDairyMilkRe.test(lowerIngredient) || nonDairyButterRe.test(lowerIngredient);

    if (produce.some(item => lowerIngredient.includes(item))) return 'Produce';
    if (protein.some(item => lowerIngredient.includes(item))) return 'Protein';
    if (!isNonDairy && (dairy.some(item => lowerIngredient.includes(item)) || halfAndHalfRe.test(lowerIngredient))) return 'Dairy & Eggs';
    if (pantry.some(item => lowerIngredient.includes(item))) return 'Pantry';

    return 'Other';
  }

  // Helper function to consolidate duplicate ingredients
  function consolidateIngredients(items: Array<{name: string, amount: string, unit: string, category: string, checked: boolean}>) {
    const consolidated = new Map();

    items.forEach(item => {
      const key = `${item.name}-${item.unit}`;
      if (consolidated.has(key)) {
        const existing = consolidated.get(key);
        // Simple consolidation - just add amounts if they're numbers
        const existingAmount = parseFloat(existing.amount) || 0;
        const newAmount = parseFloat(item.amount) || 0;
        if (existingAmount && newAmount) {
          existing.amount = (existingAmount + newAmount).toString();
        }
      } else {
        consolidated.set(key, { ...item });
      }
    });

    return Array.from(consolidated.values());
  }

  // Diabetic meal board persistence (simple localStorage-like API)
  const diabeticMealBoards = new Map<string, any>();

  app.get("/api/diabetic-meal-board", requireAuth, requireEssentialAccess, (req: any, res) => {
    const userId = req.authUser?.id || "default";
    const saved = diabeticMealBoards.get(userId);
    res.json(saved || { plan: {} });
  });

  app.post("/api/diabetic-meal-board", requireAuth, requireEssentialAccess, (req: any, res) => {
    const userId = req.authUser?.id || "default";
    const { plan } = req.body;
    diabeticMealBoards.set(userId, { plan });
    res.json({ success: true });
  });

  // Wine Pairing AI endpoint
  app.post("/api/ai/wine-pairing", async (req, res) => {
    try {
      const { mealType, cuisine, mainIngredient, occasion, priceRange, preferences } = req.body;

      if (!mealType) {
        return res.status(400).json({ error: "Meal type is required" });
      }

      // Check if OpenAI API key is available
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({ error: "OpenAI API key not configured" });
      }

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // ── Protocol envelope enforcement ─────────────────────────────────────
      const { userId, envelope: winePairingEnvelope } = await resolveRecommendationProtocolContext(req);
      const winePairingProtocolBlock = enforceBeforeGenerate(winePairingEnvelope, { generatorName: 'wine_pairing' }).combined;

      // Build the prompt for wine pairing
      const prompt = `You are an expert sommelier. Provide 3 wine pairing recommendations for the following meal:
${winePairingProtocolBlock ? `\n${winePairingProtocolBlock}\n` : ""}
Meal Type: ${mealType}
${cuisine ? `Cuisine: ${cuisine}` : ''}
${mainIngredient ? `Main Ingredient: ${mainIngredient}` : ''}
${occasion ? `Occasion: ${occasion}` : ''}
${priceRange ? `Price Range: ${priceRange}` : ''}
${preferences ? `Additional Preferences: ${preferences}` : ''}

Provide recommendations in JSON format with the following structure:
{
  "recommendations": [
    {
      "wineName": "Suggested wine name",
      "wineType": "Red/White/Rosé/Sparkling",
      "varietal": "Grape varietal (e.g., Cabernet Sauvignon, Chardonnay)",
      "region": "Wine region",
      "vintageRange": "Recommended vintage years",
      "priceRange": "Price range",
      "flavorProfile": "Description of flavor notes",
      "pairingReason": "Why this wine pairs well with the meal",
      "servingTemp": "Recommended serving temperature",
      "glassType": "Recommended glass type",
      "alternatives": ["Alternative wine 1", "Alternative wine 2"]
    }
  ]
}`;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "system",
            content: "You are an expert sommelier providing wine pairing recommendations. Always respond with valid JSON."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.7
      });

      const result = JSON.parse(completion.choices[0].message.content || '{"recommendations": []}');
      for (const recommendation of Array.isArray(result.recommendations) ? result.recommendations : []) {
        const scan = scanRecommendationOutput(recommendation, winePairingEnvelope, "wine_pairing");
        if (!scan.passed) {
          return res.status(400).json({ error: "PROTOCOL_VIOLATION", message: scan.message, retryable: true });
        }
      }

      res.json({
        id: `wine-pairing-${Date.now()}`,
        userId,
        mealType,
        cuisine,
        mainIngredient,
        occasion,
        priceRange,
        preferences,
        recommendations: result.recommendations,
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      console.error("Wine pairing error:", error);
      res.status(500).json({ error: "Failed to generate wine pairing recommendations" });
    }
  });

  // Bourbon & Spirits Pairing AI endpoint
  app.post("/api/ai/bourbon-spirits-pairing", async (req, res) => {
    try {
      const { mealType, cuisine, mainIngredient, occasion, priceRange, preferences } = req.body;

      if (!mealType) {
        return res.status(400).json({ error: "Meal type is required" });
      }

      // Check if OpenAI API key is available
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({ error: "OpenAI API key not configured" });
      }

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // ── Protocol envelope enforcement ─────────────────────────────────────
      const { userId, envelope: bourbonEnvelope } = await resolveRecommendationProtocolContext(req);
      const bourbonProtocolBlock = enforceBeforeGenerate(bourbonEnvelope, { generatorName: 'bourbon_spirits_pairing' }).combined;

      // Build the prompt for bourbon/spirits pairing
      const prompt = `You are an expert master distiller and spirits connoisseur. Provide a premium bourbon or spirits pairing recommendation for the following meal:
${bourbonProtocolBlock ? `\n${bourbonProtocolBlock}\n` : ""}
Meal Type: ${mealType}
${cuisine ? `Cuisine: ${cuisine}` : ''}
${mainIngredient ? `Main Ingredient: ${mainIngredient}` : ''}
${occasion ? `Occasion: ${occasion}` : ''}
${priceRange ? `Price Range: ${priceRange}` : ''}
${preferences ? `Additional Preferences: ${preferences}` : ''}

Provide a single BEST recommendation in JSON format with the following structure:
{
  "spiritName": "Specific bourbon or spirit name",
  "spiritType": "Bourbon/Rye Whiskey/Scotch/Irish Whiskey",
  "ageStatement": "Age or maturation info",
  "distilleryRegion": "Distillery location",
  "proofABV": "Proof and ABV",
  "priceRange": "Price range",
  "flavorProfile": "Detailed flavor notes and tasting profile",
  "pairingReason": "Why this spirit pairs perfectly with this specific meal",
  "servingSuggestion": "How to serve (neat, rocks, etc.)",
  "glassType": "Recommended glass type",
  "alternatives": ["Alternative spirit 1", "Alternative spirit 2", "Alternative spirit 3"]
}`;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "system",
            content: "You are an expert master distiller and spirits connoisseur providing bourbon and spirits pairing recommendations. Always respond with valid JSON."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.7
      });

      const result = JSON.parse(completion.choices[0].message.content || '{}');
      const bourbonScan = scanRecommendationOutput(result, bourbonEnvelope, "bourbon_spirits_pairing");
      if (!bourbonScan.passed) {
        return res.status(400).json({ error: "PROTOCOL_VIOLATION", message: bourbonScan.message, retryable: true });
      }

      res.json({
        id: `bourbon-pairing-${Date.now()}`,
        userId,
        mealType,
        cuisine,
        mainIngredient,
        occasion,
        priceRange,
        preferences,
        recommendation: result,
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      console.error("Bourbon/spirits pairing error:", error);
      res.status(500).json({ error: "Failed to generate bourbon/spirits pairing recommendation" });
    }
  });

  // Meal Pairing AI endpoint (reverse pairing: drink → meal)
  app.post("/api/ai/meal-pairing", async (req, res) => {
    try {
      const { drinkType, specificDrink, mealPreference, cookingTime, servings } = req.body;

      if (!drinkType || !specificDrink) {
        return res.status(400).json({ error: "Drink type and specific drink are required" });
      }

      // Check if OpenAI API key is available
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({ error: "OpenAI API key not configured" });
      }

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // ── Protocol envelope enforcement ─────────────────────────────────────
      const { userId, envelope: mealPairingEnvelope } = await resolveRecommendationProtocolContext(req);
      const mealPairingProtocolBlock = enforceBeforeGenerate(mealPairingEnvelope, { generatorName: 'meal_pairing' }).combined;

      // Build the prompt for meal pairing
      const prompt = `You are an expert chef and sommelier. Create the PERFECT meal recipe that pairs beautifully with this drink:
${mealPairingProtocolBlock ? `\n${mealPairingProtocolBlock}\n` : ""}

Drink Category: ${drinkType}
Specific Drink: ${specificDrink}
${mealPreference ? `Meal Style: ${mealPreference}` : ''}
${cookingTime ? `Cooking Time: ${cookingTime}` : ''}
${servings ? `Servings: ${servings}` : 'Servings: 2'}

Provide a single exceptional meal recommendation in JSON format with the following structure:
{
  "mealName": "Creative, appealing meal name",
  "mealType": "Appetizer/Main Course/Dessert",
  "cookingTime": "Total time to prepare",
  "servings": ${servings || 2},
  "ingredients": [
    "Ingredient 1 with quantity",
    "Ingredient 2 with quantity"
  ],
  "instructions": [
    "Step 1",
    "Step 2"
  ],
  "nutritionHighlights": "Brief nutrition summary",
  "pairingReason": "Why this meal pairs perfectly with ${specificDrink}",
  "servingSuggestion": "Plating and serving recommendations",
  "alternatives": ["Alternative meal 1", "Alternative meal 2", "Alternative meal 3"]
}`;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "system",
            content: "You are an expert chef and sommelier providing meal pairing recommendations for specific drinks. Always respond with valid JSON."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.8
      });

      const result = JSON.parse(completion.choices[0].message.content || '{}');

      // ── Post-gen scan (meal-pairing generates a real recipe with ingredients) ──
      const mealPairingScan = scanGeneratedOutput(
        { name: result.mealName, ingredients: result.ingredients, instructions: result.instructions },
        mealPairingEnvelope,
        { generatorName: 'meal_pairing' }
      );
      if (!mealPairingScan.passed) {
        console.log(`🚫 [MEAL-PAIRING] Post-gen protocol violation: ${mealPairingScan.message}`);
        return res.status(400).json({ error: "PROTOCOL_VIOLATION", message: mealPairingScan.message, retryable: true });
      }

      res.json({
        id: `meal-pairing-${Date.now()}`,
        userId,
        drinkType,
        specificDrink,
        mealPreference,
        cookingTime,
        servings,
        recommendation: result,
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      console.error("Meal pairing error:", error);
      res.status(500).json({ error: "Failed to generate meal pairing recommendation" });
    }
  });


  // Affiliate program - secure email verification endpoint
  app.post("/api/affiliates/verify-email", (req, res) => {
    const { email } = req.body;

    if (!email || typeof email !== "string") {
      return res.status(400).json({ eligible: false, error: "Invalid email" });
    }

    // Server-side allowlist (NEVER expose this to the client)
    const AFFILIATE_ALLOWLIST = (process.env.AFFILIATE_ALLOWLIST || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const isEligible = AFFILIATE_ALLOWLIST.includes(email.toLowerCase());

    res.json({ eligible: isEligible });
  });

  // Daily Nutrition Prescription — shared resolver for all builders
  const { default: prescriptionRoutes } = await import("./routes/prescriptionRoutes");
  app.use("/api/prescription", prescriptionRoutes);

  // Daily Nutrition State — canonical per-date state (prescription + consumed + planned + remaining)
  // Single authority for every meal builder (#690). Replaces client-side macro calculators.
  const { default: nutritionStateRoutes } = await import("./routes/nutritionState");
  app.use("/api/nutrition-state", nutritionStateRoutes);

  // Bug Reports — authenticated in-app diagnostic submission
  const { default: bugReportsRoutes } = await import("./routes/bugReports");
  app.use("/api/bug-reports", bugReportsRoutes);

  // Mount routes
  app.use("/api", mealPlansRoutes);
  app.use("/api", mealLogsRoutes);
  app.use("/api", macroLogsRoutes);
  // --- Logs & biometrics routes (no styling changes, just mounts) ---
  app.use("/api", alcoholLogRoutes);              // alcohol routes expect "/api/..." internally
  app.use("/api/glucose-logs", glucoseLogRoutes); // <-- FIX: mount glucose router at explicit path
  app.use("/api/biometrics", biometricsRoutes);
  app.use("/api/locked-days", lockedDaysRouter);
  // Deleted: glp1ShotsRoutes route

  // Mount glp1Shots routes
  app.use("/api", glp1ShotsRoutes); // Mounted glp1ShotsRoutes here
  
  // Mount GLP-1 profile routes
  app.use("/api/glp1", glp1Routes);

  // Mount diabetes routes (glucose logging, profile)
  app.use("/api/diabetes", requireAuth, diabetesRouter);

  // Public image serve for companion dog photos — must be before the global requireAuth guard below.
  // <img src> requests cannot send custom headers, so these are served without auth.
  // Security: UUIDs are cryptographically unguessable; images are not sensitive PII.
  app.get("/api/companion/profiles/:profileId/images/:imageId/serve", async (req, res) => {
    try {
      const [img] = await db
        .select({ imageUrl: companionProfileImages.imageUrl })
        .from(companionProfileImages)
        .where(eq(companionProfileImages.id, req.params.imageId))
        .limit(1);
      if (!img?.imageUrl) return res.status(404).json({ error: "Image not found" });
      const match = img.imageUrl.match(/^data:([^;]+);base64,(.+)$/s);
      if (!match) return res.status(422).json({ error: "Invalid image format" });
      const [, mime, b64] = match;
      const buf = Buffer.from(b64, "base64");
      res.set({
        "Content-Type": mime,
        "Content-Length": String(buf.length),
        "Cache-Control": "private, max-age=86400",
      });
      return res.end(buf);
    } catch {
      return res.status(500).json({ error: "Failed to serve image" });
    }
  });

  // Mount body composition routes (body fat tracking)
  // requireAuth is applied per-route inside bodyComposition.ts — not here.
  app.use("/api", bodyCompositionRoutes);

  // Add meal boards routes
  // Agreements must stay above the meal-board router: its router-level Essential
  // gate applies to every later /api request, which blocked new applicants.
  const legalRoutes = (await import("./routes/legalRoutes")).default;
  app.use("/api/legal", legalRoutes);
  const mealBoardsRoutes = (await import("./routes/mealBoards")).default;
  app.use("/api", mealBoardsRoutes);

  // Pro shared board routes (coach/physician ↔ client board access)
  // requirePhase2Training: passes non-professionals (clients accessing their own boards)
  // through unaffected; blocks untrained professionals from reading client data.
  const proBoardRoutes = (await import("./routes/proBoardRoutes")).default;
  // requireProCareAccess gates all professional-facing routes on actual ProCare subscription.
  // Cert completion (requirePhase1Cert / requirePhase2Training) is a separate, layered gate.
  // Neither gate substitutes for the other — both must pass independently.
  // Keep training ahead of every broad /api/pro mount. Express runs middleware
  // on prefix matches even when the mounted router has no matching handler, so
  // placing this later causes unrelated Studio gates to intercept completion.
  app.use("/api/pro/training", requireAuth, requireMfa, procareTrainingRouter);

  // Client self-service relationship routes must be registered before every
  // broad /api/pro professional gate, which otherwise intercepts clients with
  // a 403 before these handlers can run.
  const procareClientRoutes = (await import("./routes/procareClientRoutes")).default;
  app.use("/api/pro", requireAuth, requireMfa, procareClientRoutes);

  app.use("/api/pro/board", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, proBoardRoutes);

  const proWeekBoardRoutes = (await import("./routes/proWeekBoard")).default;
  app.use("/api/pro", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, proWeekBoardRoutes);

  const proBiometricsRoutes = (await import("./routes/proBiometricsRoutes")).default;
  app.use("/api/pro", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, proBiometricsRoutes);

  const proProgramHistoryRoutes = (await import("./routes/proProgramHistory")).default;
  app.use("/api/pro", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, proProgramHistoryRoutes);

  const workspaceRoutes = (await import("./routes/workspaceRoutes")).default;
  app.use("/api/pro/workspace", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, workspaceRoutes);

  const proTabletRoutes = (await import("./routes/proTabletRoutes")).default;
  app.use("/api/pro/tablet", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, proTabletRoutes);

  const clientTabletRoutes = (await import("./routes/clientTabletRoutes")).default;
  app.use("/api/client/tablet", requireAuth, clientTabletRoutes);

  // Consumer relationship management is Pro-or-higher. Provider Studio access
  // remains independently protected by requireProCareAccess on /api/pro and
  // /api/studios; this mount must not grant professional workspace access.
  app.use("/api/care-team", requireAuth, requireMfa, requireProAccess, careTeamRoutes);
  app.use("/api/pro", requireAuth, requireMfa, requireProCareAccess, procareRoutes);
  // requireAuth is applied per-route inside clinicalInterventionsRouter —
  // do NOT add it here at the bare /api prefix (blocks login and all other public endpoints).
  app.use("/api", clinicalInterventionsRouter);
  app.use("/api/studios", requireAuth, requireMfa, requireProCareAccess, requirePhase1Cert, requirePhase2Training, studioRoutes);
  const cycleProtocolRoutes = (await import("./routes/cycleProtocolRoutes")).default;
  // requireAuth is applied per-route inside cycleProtocolRoutes —
  // do NOT add it here at the bare /api prefix (blocks login and all other public endpoints).
  app.use("/api", cycleProtocolRoutes);

  app.use("/api/founders", foundersRoutes);
  app.use("/api/physician-reports", requireAuth, requireMfa, requirePremiumAccess, physicianReportsRoutes);
  app.use("/api/professionals", availabilityRouter);
  app.use("/api", availabilityRouter);
  app.use("/api", userPreferencesRouter);

  // Mount builder plans routes
  app.use(builderPlansRoutes);

  // NOTE: Stripe webhook and checkout routers are mounted in index.ts (before express.json)
  // Do NOT mount them here — they require specific middleware ordering.

  // ── Saved Meals / Favorites ──────────────────────────────────────
  const crypto = await import("crypto");
  const developmentRecipePackages = process.env.NODE_ENV !== "production";

  function mealSignature(
    title: string,
    sourceType: string,
    macros?: { calories?: number; protein?: number; carbs?: number; fat?: number },
    bglBucket?: string,
    packageId?: string,
  ): string {
    const identity = savedMealFavoriteKey(title, sourceType, packageId);
    const raw = packageId ? identity
      : `${identity}|${macros?.calories ?? 0}|${macros?.protein ?? 0}|${macros?.carbs ?? 0}|${macros?.fat ?? 0}|${bglBucket ?? ""}`;
    return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 64);
  }

  app.post("/api/saved-meals/toggle", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;

      const { title, sourceType, mealData } = req.body;
      if (!title || !mealData) return res.status(400).json({ error: "title and mealData required" });

      const diabeticMemory = mealData?.diabeticMemory as {
        generatedBglMgdl?: number; glucoseContext?: string; protocolTypeLabel?: string; bglBucket?: string;
      } | undefined;

      // Treat as diabetic-builder meal if sourceType OR builderType signals it.
      // bglBucket may be absent for users without a recent glucose reading, but the
      // meal still came from the diabetic builder and must be categorized accordingly.
      const isDiabeticBuilderMeal =
        sourceType === "diabetic" ||
        (mealData?.builderType as string | undefined) === "diabetic";

      const macros = mealData.nutrition || { calories: mealData.calories, protein: mealData.protein, carbs: mealData.carbs, fat: mealData.fat };
      const packageId = developmentRecipePackages ? readRecipePackage(mealData)?.id : undefined;
      const hash = mealSignature(title, sourceType || "unknown", macros, diabeticMemory?.bglBucket, packageId);

      const existing = await db.select().from(savedMealsTable).where(
        and(eq(savedMealsTable.userId, String(userId)), eq(savedMealsTable.signatureHash, hash))
      ).limit(1);

      if (existing.length > 0) {
        const removedId = existing[0].id;
        // Best-effort: remove translations (non-fatal if table not yet created)
        try {
          await db.execute(sql`
            DELETE FROM meal_translations WHERE saved_meal_id = ${removedId}::uuid
          `);
        } catch (txErr: any) {
          console.warn("[savedMeals/toggle] Translation cleanup skipped:", txErr.message);
        }
        await db.delete(savedMealsTable).where(eq(savedMealsTable.id, removedId));
        return res.json({ saved: false, id: null });
      }

      // ── Canonical media lifecycle gate ───────────────────────────────────
      // processMealImageForSave routes all images through MediaAssetService:
      //   • already-permanent → wrapped in media_assets record, passed through
      //   • base64 / temp URL → uploaded to Object Storage, resized variants created
      //   • upload failure   → media_assets record with status='failed', imageUrl=null
      // HARD RULE: base64 is NEVER written to Postgres.
      let finalMealData: any = { ...mealData };
      let finalMediaAssetId: string | null = null;
      try {
        const imgResult = await processMealImageForSave(mealData.imageUrl, title.trim());
        if (imgResult.imagePending && !imgResult.imageUrl) {
          console.warn(
            `[savedMeals/toggle] Image processing pending/failed for "${title}" — saving with null imageUrl. mediaAssetId: ${imgResult.mediaAssetId}`
          );
        }
        finalMealData = { ...finalMealData, imageUrl: imgResult.imageUrl };
        finalMediaAssetId = imgResult.mediaAssetId;
      } catch (imgErr) {
        console.error(
          `[savedMeals/toggle] processMealImageForSave threw for "${title}" — saving with null imageUrl. Error:`,
          imgErr
        );
        finalMealData = { ...finalMealData, imageUrl: null };
      }

      const [row] = await db.insert(savedMealsTable).values({
        userId: String(userId),
        title: title.trim(),
        sourceType: sourceType || "unknown",
        signatureHash: hash,
        mealData: finalMealData,
        ...(finalMediaAssetId ? { mediaAssetId: finalMediaAssetId } : {}),
        ...(isDiabeticBuilderMeal ? {
          savedFromDiabeticBuilder: true,
          ...(diabeticMemory?.bglBucket ? {
            generatedBglMgdl: diabeticMemory.generatedBglMgdl ?? null,
            glucoseContext: diabeticMemory.glucoseContext ?? null,
            protocolType: diabeticMemory.protocolTypeLabel ?? null,
            bglBucket: diabeticMemory.bglBucket,
          } : {}),
        } : {}),
      }).returning();

      // Phase 3B: emit engagement event — meal saved to favorites
      emitActivityEvent({
        ownerUserId: String(userId),
        eventType: "meal_saved",
        eventClass: "engagement",
        sourceFeature: "meal_builder",
        entityType: "meal",
        entityId: String(row.id),
        metadata: { title: title.trim(), sourceType: sourceType || "unknown" },
      }).catch((err) => console.error("[ActivityEvents]", err.message));

      return res.json({ saved: true, id: row.id });
    } catch (error) {
      console.error("Error toggling saved meal:", error);
      res.status(500).json({ error: "Failed to toggle saved meal" });
    }
  });

  // GET /api/saved-meals/check — lightweight key list for "is this meal saved?" checks
  // MUST be defined BEFORE /:id so Express doesn't treat "check" as a UUID param.
  app.get("/api/saved-meals/check", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;

      const rows = await db.select({
        title: savedMealsTable.title, sourceType: savedMealsTable.sourceType,
        recipePackageId: developmentRecipePackages
          ? sql<string | null>`${savedMealsTable.mealData}->'recipePackage'->>'id'`
          : sql<null>`NULL`,
      })
        .from(savedMealsTable)
        .where(eq(savedMealsTable.userId, String(userId)));

      res.json(rows.map(r => savedMealFavoriteKey(r.title, r.sourceType, r.recipePackageId ?? undefined)));
    } catch (error) {
      console.error("Error checking saved meals:", error);
      res.status(500).json({ error: "Failed to check saved meals" });
    }
  });

  // GET /api/saved-meals/:id — full detail for a single saved meal (expanded view)
  app.get("/api/saved-meals/:id", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const mealId = req.params.id;

      const [row] = await db
        .select({
          id:                       savedMealsTable.id,
          userId:                   savedMealsTable.userId,
          title:                    savedMealsTable.title,
          sourceType:               savedMealsTable.sourceType,
          signatureHash:            savedMealsTable.signatureHash,
          mealData:                 savedMealsTable.mealData,
          createdAt:                savedMealsTable.createdAt,
          savedFromDiabeticBuilder: savedMealsTable.savedFromDiabeticBuilder,
          generatedBglMgdl:         savedMealsTable.generatedBglMgdl,
          glucoseContext:           savedMealsTable.glucoseContext,
          protocolType:             savedMealsTable.protocolType,
          bglBucket:                savedMealsTable.bglBucket,
          mediaAssetId:             savedMealsTable.mediaAssetId,
          assetThumbnailUrl:        mediaAssetsTable.thumbnailUrl,
          assetDisplayUrl:          mediaAssetsTable.displayUrl,
          assetStatus:              mediaAssetsTable.status,
          assetProcessingError:     mediaAssetsTable.processingError,
        })
        .from(savedMealsTable)
        .leftJoin(mediaAssetsTable, eq(savedMealsTable.mediaAssetId, mediaAssetsTable.id))
        .where(and(eq(savedMealsTable.id, mealId), eq(savedMealsTable.userId, String(userId))))
        .limit(1);

      if (!row) return res.status(404).json({ error: "Meal not found" });

      const md = row.mealData as any;
      const { assetProcessingError, ...detail } = row;
      const { thumbnailUrl, displayUrl } = savedMealImageUrls({ ...detail, assetProcessingError });

      return res.json({
        ...detail,
        mealData: { ...md, imageUrl: displayUrl },
        thumbnailUrl,
        displayUrl,
        mediaStatus: row.assetStatus ?? (thumbnailUrl ? "legacy" : "none"),
      });
    } catch (error) {
      console.error("Error fetching saved meal detail:", error);
      return res.status(500).json({ error: "Failed to fetch meal detail" });
    }
  });

  // GET /api/saved-meals — paginated list with canonical media URLs
  app.get("/api/saved-meals", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const t0 = Date.now();

      // ── Pagination ─────────────────────────────────────────────────────────
      const page  = Math.max(1, parseInt(String(req.query.page  ?? "1"),  10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "20"), 10) || 20));
      const offset = (page - 1) * limit;

      // ── Count + paginated rows in parallel ─────────────────────────────────
      const countPromise = db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(savedMealsTable)
        .where(eq(savedMealsTable.userId, String(userId)));

      const rowsPromise = db
        .select({
          id:                       savedMealsTable.id,
          userId:                   savedMealsTable.userId,
          title:                    savedMealsTable.title,
          sourceType:               savedMealsTable.sourceType,
          signatureHash:            savedMealsTable.signatureHash,
          mealData:                 savedMealsTable.mealData,
          createdAt:                savedMealsTable.createdAt,
          savedFromDiabeticBuilder: savedMealsTable.savedFromDiabeticBuilder,
          generatedBglMgdl:         savedMealsTable.generatedBglMgdl,
          glucoseContext:           savedMealsTable.glucoseContext,
          protocolType:             savedMealsTable.protocolType,
          bglBucket:                savedMealsTable.bglBucket,
          mediaAssetId:             savedMealsTable.mediaAssetId,
          assetThumbnailUrl:        mediaAssetsTable.thumbnailUrl,
          assetDisplayUrl:          mediaAssetsTable.displayUrl,
          assetStatus:              mediaAssetsTable.status,
          assetProcessingError:     mediaAssetsTable.processingError,
        })
        .from(savedMealsTable)
        .leftJoin(mediaAssetsTable, eq(savedMealsTable.mediaAssetId, mediaAssetsTable.id))
        .where(eq(savedMealsTable.userId, String(userId)))
        .orderBy(desc(savedMealsTable.createdAt))
        .limit(limit)
        .offset(offset);

      // ── Daily nutrition state (starch-policy annotation, 1-second hard timeout) ──
      let savedMealDailyState: {
        starchPolicy: string;
        starchyBudgetExhausted: boolean;
        scheduleConfigured: boolean;
      } | null = null;
      try {
        const [userForState] = await db
          .select({
            weeklyTrainingSchedule:    (users as any).weeklyTrainingSchedule,
            performanceProtocolConfig: (users as any).performanceProtocolConfig,
            dailyCalorieTarget:        users.dailyCalorieTarget,
            dailyProteinTarget:        users.dailyProteinTarget,
            dailyCarbsTarget:          users.dailyCarbsTarget,
            dailyFatTarget:            users.dailyFatTarget,
            dailyStarchyCarbsTarget:   (users as any).dailyStarchyCarbsTarget,
            dailyFibrousCarbsTarget:   (users as any).dailyFibrousCarbsTarget,
            timezone:                  (users as any).timezone,
          } as any)
          .from(users)
          .where(eq(users.id, String(userId)))
          .limit(1);

        const schedule = (userForState as any)?.weeklyTrainingSchedule;
        const config   = (userForState as any)?.performanceProtocolConfig;
        if (schedule && config) {
          const baseCarbsG = (userForState as any)?.dailyCarbsTarget ?? 200;
          const rawStarchy = (userForState as any)?.dailyStarchyCarbsTarget ?? null;
          const rawFibrous = (userForState as any)?.dailyFibrousCarbsTarget ?? null;
          const stateOrTimeout = await Promise.race<any>([
            resolveDailyNutritionState({
              userId:            String(userId),
              schedule,
              config,
              baseline: {
                calories:      (userForState as any)?.dailyCalorieTarget ?? 2000,
                proteinG:      (userForState as any)?.dailyProteinTarget ?? 150,
                carbsG:        baseCarbsG,
                fatG:          (userForState as any)?.dailyFatTarget ?? 65,
                starchyCarbsG: rawStarchy !== null ? Number(rawStarchy) : Math.round(baseCarbsG * 0.7),
                fibrousCarbsG: rawFibrous !== null ? Number(rawFibrous) : Math.round(baseCarbsG * 0.3),
              },
              timezone:          ((userForState as any)?.timezone as string | null) ?? "America/Chicago",
              performanceActive: true,
            }),
            new Promise(resolve => setTimeout(() => resolve(null), 1000)),
          ]);
          if (stateOrTimeout) {
            savedMealDailyState = {
              starchPolicy:           stateOrTimeout.starchPolicy,
              starchyBudgetExhausted: stateOrTimeout.starchyBudgetExhausted,
              scheduleConfigured:     stateOrTimeout.scheduleConfigured,
            };
          }
        }
      } catch {
        // Non-fatal — saved meals still returned without day-mismatch annotation
      }

      // ── Resolve paginated rows + total in parallel ─────────────────────────
      const [[{ count: total }], rows] = await Promise.all([countPromise, rowsPromise]);

      // ── Starch terms for day-mismatch annotation ───────────────────────────
      const STARCH_SIGNAL_TERMS = [
        "rice", "pasta", "bread", "potato", "potatoes", "oats", "oatmeal",
        "corn", "tortilla", "noodle", "noodles", "couscous", "quinoa", "barley",
        "farro", "wheat", "flour", "bagel", "pita", "roll", "bun",
        "spaghetti", "penne", "linguine", "fettuccine", "ramen", "udon", "soba",
        "polenta", "grits", "macaroni", "mashed", "sweet potato", "yam",
      ];
      const shouldFlagStarch =
        savedMealDailyState?.scheduleConfigured &&
        (savedMealDailyState?.starchPolicy === "zero" || savedMealDailyState?.starchyBudgetExhausted);

      // ── Build canonical response ───────────────────────────────────────────
      const meals = rows.map((r: any) => {
        const md = r.mealData as any;

        const {
          thumbnailUrl: effectiveThumbnailUrl,
          displayUrl: effectiveDisplayUrl,
        } = savedMealImageUrls(r);

        // Day-mismatch starch check
        let dayMismatchNote: string | null = null;
        let dayMismatchPolicy: string | null = null;
        if (shouldFlagStarch) {
          const savedStarchyG = Number(md?.starchyCarbs ?? md?.starchyCarbsG ?? 0);
          let hasStarch = savedStarchyG > 5;
          if (!hasStarch) {
            const textToScan = [
              r.title,
              md?.description ?? "",
              ...(Array.isArray(md?.ingredients)
                ? md.ingredients.map((i: any) =>
                    typeof i === "string" ? i : (i?.name ?? i?.item ?? "")
                  )
                : []),
            ].join(" ").toLowerCase();
            hasStarch = STARCH_SIGNAL_TERMS.some(t => textToScan.includes(t));
          }
          if (hasStarch) {
            const policyLabel = savedMealDailyState?.starchyBudgetExhausted
              ? "today's starchy carb budget is exhausted"
              : "today is a no-starch day";
            dayMismatchNote   = `This meal was saved on a different nutrition day. ${policyLabel[0].toUpperCase() + policyLabel.slice(1)} — it may not fit today's strategy.`;
            dayMismatchPolicy = savedMealDailyState?.starchPolicy ?? null;
          }
        }

        // In the list response, mealData.imageUrl is replaced by the canonical
        // effectiveDisplayUrl so downstream code that reads d?.imageUrl still works.
        const listMealData = { ...md, imageUrl: effectiveDisplayUrl };

        return {
          id:                       r.id,
          userId:                   r.userId,
          title:                    r.title,
          sourceType:               r.sourceType,
          signatureHash:            r.signatureHash,
          mealData:                 listMealData,
          createdAt:                r.createdAt,
          savedAt:                  r.createdAt,
          savedFromDiabeticBuilder: r.savedFromDiabeticBuilder,
          generatedBglMgdl:         r.generatedBglMgdl,
          glucoseContext:           r.glucoseContext,
          protocolType:             r.protocolType,
          bglBucket:                r.bglBucket,
          mediaAssetId:             r.mediaAssetId,
          thumbnailUrl:             effectiveThumbnailUrl,
          displayUrl:               effectiveDisplayUrl,
          mediaStatus:              (r.assetStatus ?? (effectiveThumbnailUrl ? "legacy" : "none")) as string,
          dayMismatchNote,
          dayMismatchPolicy,
        };
      });

      const hasMore = (total as number) > page * limit;
      console.log(`[saved-meals] page=${page} limit=${limit} total=${total} hasMore=${hasMore} elapsed=${Date.now() - t0}ms`);

      res.json({ meals, total, page, limit, hasMore });
    } catch (error) {
      console.error("Error listing saved meals:", error);
      res.status(500).json({ error: "Failed to list saved meals" });
    }
  });

  app.delete("/api/saved-meals/:id", requireAuth, requireEssentialAccess, async (req, res) => {
    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const mealId = req.params.id;

      // Verify the meal belongs to this user before deleting
      const [existing] = await db
        .select({ id: savedMealsTable.id })
        .from(savedMealsTable)
        .where(and(eq(savedMealsTable.id, mealId), eq(savedMealsTable.userId, String(userId))))
        .limit(1);

      if (!existing) {
        // Nothing to delete (or not owned by user) — still return success
        return res.json({ success: true });
      }

      // Best-effort: remove translations (non-fatal if table not yet created)
      try {
        await db.execute(sql`
          DELETE FROM meal_translations WHERE saved_meal_id = ${mealId}::uuid
        `);
      } catch (txErr: any) {
        console.warn("[savedMeals/delete] Translation cleanup skipped:", txErr.message);
      }

      // Delete the meal itself
      await db.delete(savedMealsTable).where(eq(savedMealsTable.id, mealId));

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting saved meal:", error);
      res.status(500).json({ error: "Failed to delete saved meal" });
    }
  });

  // ── Saved-meal translation (content translation layer, not i18n) ───────────
  // GET  /api/saved-meals/:id/translation?locale=zh
  //   → Returns cached translation (instant) or generates + caches on first call.
  //   → 204 when locale is English — no translation needed.
  //   → 403 if the meal belongs to another user.
  app.get("/api/saved-meals/:id/translation", requireAuth, requireEssentialAccess, async (req, res) => {
    const locale = ((req.query.locale as string) || "").split("-")[0].toLowerCase();
    if (!locale || locale === "en") return res.status(204).send();

    try {
      const userId = (req as AuthenticatedRequest).authUser.id;
      const { id } = req.params;

      const [meal] = await db
        .select({ title: savedMealsTable.title, mealData: savedMealsTable.mealData, userId: savedMealsTable.userId })
        .from(savedMealsTable)
        .where(eq(savedMealsTable.id, id))
        .limit(1);

      if (!meal) return res.status(404).json({ error: "Meal not found" });
      if (meal.userId !== String(userId)) return res.status(403).json({ error: "Forbidden" });

      const { translateMeal } = await import("./services/mealTranslationService");
      const translation = await translateMeal(id, locale, meal.title, meal.mealData);
      return res.json(translation);
    } catch (err: any) {
      console.error("[meal-translation] GET error:", err.message);
      return res.status(500).json({ error: "Translation failed" });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // UNIFIED ROUTE BLOCK — all routes from index.ts that were missing from
  // registerRoutes. Adding them here ensures dev AND prod are always in sync.
  // ─────────────────────────────────────────────────────────────────────────
  const { default: mealsRouterShared } = await import("./routes/meals");
  app.use("/api/meals", mealsRouterShared);

  const { default: getawayRouterShared } = await import("./routes/getaway");
  app.use("/api/getaway", requireAuth, requireProAccess, getawayRouterShared);

  const { default: myPerfectBeginningRouter } = await import("./routes/my-perfect-beginning");
  app.use("/api/my-perfect-beginning", requireAuth, myPerfectBeginningRouter);

  const { default: gatheringsRouterShared } = await import("./routes/gatherings");
  app.use("/api/gatherings", requireAuth, requireProAccess, gatheringsRouterShared);

  // ⚠️ LEGACY router — mounts /api/craving-creator/{generate,log,...}.
  // No active client page calls these paths; all UI uses /api/meals/craving-creator.
  // Does NOT implement the dietOverride replacement contract (uses profile diet only).
  // Guarded by requireAuth + requireProAccess. Keep until WMC2 adapter is retired.
  const { default: cravingCreatorRouterShared } = await import("./routes/craving-creator");
  app.use("/api/craving-creator", requireAuth, requireProAccess, cravingCreatorRouterShared);

  const { default: createDishExpansionRouter } = await import("./routes/createDishExpansion");
  app.use("/api/create-a-dish", createDishExpansionRouter);

  const { default: breakfastRouterShared } = await import("./routes/breakfast");
  app.use("/api/breakfast", breakfastRouterShared);

  const { default: lunchRouterShared } = await import("./routes/lunch");
  app.use("/api/lunch", lunchRouterShared);

  const { default: dinnerRouterShared } = await import("./routes/dinner");
  app.use("/api/dinner", dinnerRouterShared);

  const { default: snacksRouterShared } = await import("./routes/snacks");
  app.use("/api/snacks", snacksRouterShared);

  const { default: gamesRouterShared } = await import("./routes/games");
  app.use("/api/games", gamesRouterShared);

  const { testimonialsRouter: testimonialsRouterShared } = await import("./routes/testimonials");
  app.use("/api/testimonials", testimonialsRouterShared);

  const { default: fitlifeRouterShared } = await import("./routes/fitlife");
  app.use("/api/fitlife", fitlifeRouterShared);

  const { default: mybestlifeRouterShared } = await import("./routes/mybestlife");
  app.use("/api/my-best-life", mybestlifeRouterShared);

  const { default: triviaRouterShared } = await import("./routes/trivia");
  app.use("/api/trivia", triviaRouterShared);

  const { default: challengeRoutesShared } = await import("./routes/challenges");
  app.use("/api/challenges", challengeRoutesShared);

  const { templateRouter: templateRouterShared } = await import("./routes/mealTemplates");
  app.use("/api/meal-templates", templateRouterShared);

  const { default: chefPairingsRouterShared } = await import("./routes/chef-pairings");
  app.use("/api/ai/chef-pairings", requireAuth, requireProAccess, chefPairingsRouterShared);

  const { default: studioGeneratorRouterShared } = await import("./routes/studioGenerator");
  app.use("/api/studio", requireAuth, requireProAccess, studioGeneratorRouterShared);

  const { default: dessertCreatorRouterShared } = await import("./routes/dessert-creator");
  app.use("/api/meals/dessert-creator", requireAuth, requireProAccess, dessertCreatorRouterShared);

  const { default: beverageCreatorRouterShared } = await import("./routes/beverage-creator");
  app.use("/api/meals/beverage-creator", requireAuth, requireProAccess, beverageCreatorRouterShared);

  const { default: foodLogsRouterShared } = await import("./routes/foodLogs");
  app.use("/api", foodLogsRouterShared);

  const { default: alcoholRouterShared } = await import("./routes/alcohol");
  app.use("/api", alcoholRouterShared);

  const { default: glycemicRouterShared } = await import("./routes/glycemic");
  app.use("/api", glycemicRouterShared);

  const { default: mealSummarizeRouterShared } = await import("./routes/mealSummarize");
  app.use("/api", mealSummarizeRouterShared);

  const { default: shoppingListRouterShared } = await import("./routes/shoppingList");
  app.use("/api", shoppingListRouterShared);

  const { shoppingPreviewRouter: shoppingPreviewRouterShared, shoppingRouter: shoppingRouterShared } = await import("./routes/shoppingListV2");
  app.use("/api/shopping-list-v2", shoppingPreviewRouterShared);
  app.use("/api/shopping-list-v2", shoppingRouterShared);

  const { default: waterLogsRouterShared } = await import("./routes/waterLogs");
  app.use("/api", waterLogsRouterShared);

  const { default: hydrationRouterShared } = await import("./routes/hydration");
  app.use("/api", hydrationRouterShared);

  const { default: wmc2LogRouterShared } = await import("./routes/wmc2Log");
  app.use("/api", wmc2LogRouterShared);

  const { default: wmc2TelemetryRouterShared } = await import("./routes/wmc2Telemetry");
  app.use("/api", wmc2TelemetryRouterShared);

  const { default: wmc2EnhancedRouterShared } = await import("./routes/wmc2Enhanced");
  app.use("/api", wmc2EnhancedRouterShared);

  const { default: mealEngineRouterShared } = await import("./routes/mealEngine.routes");
  app.use("/api", mealEngineRouterShared);

  const { default: weeklyPlanRoutesShared } = await import("./routes/weeklyPlan.routes");
  app.use("/api", weeklyPlanRoutesShared);

  const { default: mealScheduleRouterShared } = await import("./routes/mealSchedule");
  app.use("/api", mealScheduleRouterShared);

  const { default: notifyRouterShared } = await import("./routes/notify");
  app.use("/api", notifyRouterShared);

  const { default: notifyAckRouterShared } = await import("./routes/notifyAck");
  app.use("/api", notifyAckRouterShared);

  const { default: timePresetsRouterShared } = await import("./routes/timePresets");
  app.use("/api", timePresetsRouterShared);

  const { default: notifyRegisterRouterShared } = await import("./routes/notify.register");
  app.use("/api", notifyRegisterRouterShared);

  const { default: notifyTestRouterShared } = await import("./routes/notify.test");
  app.use("/api", notifyTestRouterShared);

  const { default: quickTestRouterShared } = await import("./routes/notify.quicktest");
  app.use("/api", quickTestRouterShared);

  const { default: quickTestEnhancedRouterShared } = await import("./routes/notify.quicktest.enhanced");
  app.use("/api", quickTestEnhancedRouterShared);

  const { default: adherenceRouterShared } = await import("./routes/adherence");
  app.use("/api", adherenceRouterShared);

  const { default: notifyExtrasRouterShared } = await import("./routes/notifyExtras");
  app.use("/api", notifyExtrasRouterShared);

  const { default: cookingTutorialsRouterShared } = await import("./routes/cookingTutorials.routes");
  app.use("/api", cookingTutorialsRouterShared);

  const { default: preferencesRouterShared } = await import("./routes/preferences");
  app.use("/api", preferencesRouterShared);

  const { userMealPrefsRouter: userMealPrefsRouterShared } = await import("./routes/userMealPrefs");
  app.use("/api/user-prefs/meals", userMealPrefsRouterShared);

  const { default: manualMacrosRouterShared } = await import("./routes/manualMacros");
  app.use("/api", manualMacrosRouterShared);

  const { default: patternAlertsRouter } = await import("./routes/patternAlerts");
  app.use("/api", patternAlertsRouter);

  const { default: clinicalLabsRouterShared } = await import("./routes/clinicalLabs");
  const { requireClinicalLabsAccess } = await import("./middleware/requireClinicalLabsAccess");
  app.use("/api/biometrics/labs", requireAuth, requireClinicalLabsAccess, clinicalLabsRouterShared);

  const { default: translateRouterShared } = await import("./routes/translate");
  app.use("/api/translate", requireAuth, requireActiveAccess, translateRouterShared);

  const { default: restaurantRoutesShared, debugRouter: restaurantDebugRouterShared } = await import("./routes/restaurants");
  const { resolveCuisineMiddleware: resolveCuisineShared } = await import("./middleware/resolveCuisineMiddleware");
  // Dev-only debug endpoint: mounted before requireProAccess so any authenticated
  // user (no paid plan required) can query provider provenance in development.
  app.use("/api/restaurants/debug", requireAuth, restaurantDebugRouterShared);
  app.use("/api/restaurants", requireAuth, requireProAccess, resolveCuisineShared, restaurantRoutesShared);

  const { default: buffetRouterShared } = await import("./routes/buffet");
  app.use("/api/buffet", requireAuth, buffetRouterShared);

  const { default: mealPlanRoutesV1Shared } = await import("./routes/mealPlans.routes");
  app.use("/api/meal-plan", mealPlanRoutesV1Shared);
  app.use("/api/meal-plans", mealPlanRoutesV1Shared);

  const { default: abTestingMealPlansRouterShared } = await import("./routes/mealPlans");
  app.use(abTestingMealPlansRouterShared);

  // Check-in schedules
  const { default: checkInSchedulesRouter } = await import("./routes/checkInSchedules");
  app.use("/api/check-in-schedules", checkInSchedulesRouter);

  // Companion Nutrition Intelligence (My Perfect Pets)
  const { default: companionNutritionRouter } = await import("./routes/companion-nutrition");
  app.use("/api/companion", companionNutritionRouter);

  const CRITICAL_ROUTES = [
    "/api/biometrics",
    "/api/ai-quota",
    "/api/meals",
    "/api/user",
    "/api/tts",
    "/api/saved-meals",
    "/api/care-team",
    "/api/legal",
    "/api/founders",
    "/api/glp1",
    "/api/diabetes",
  ];

  const stack = app._router?.stack || [];
  console.log("📋 [ROUTE AUDIT] Critical route parity check:");
  for (const route of CRITICAL_ROUTES) {
    const found = stack.some((layer: any) => {
      if (layer.route?.path && typeof layer.route.path === "string" && (layer.route.path === route || layer.route.path.startsWith(route + "/"))) return true;
      if (layer.name === "router" && layer.regexp) {
        const src = layer.regexp.source;
        const routeEscaped = route.replace(/\//g, "\\/");
        if (src.includes(routeEscaped) || src === `^${routeEscaped}\\/?(?=\\/|$)`) return true;
        const prefix = route.replace(/^\/api\//, "");
        if (src.includes(`\\/api\\/${prefix}`)) return true;
      }
      return false;
    });
    if (found) {
      console.log(`  ✅ ${route}`);
    } else {
      console.log(`  ❌ MISSING ${route}`);
    }
  }

  return httpServer;
}
