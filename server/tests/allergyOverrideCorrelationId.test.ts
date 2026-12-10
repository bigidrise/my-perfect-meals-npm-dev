/**
 * allergyOverrideCorrelationId.test.ts
 *
 * Integration tests that confirm allergy override audit rows for
 * dessert-creator and beverage-creator carry a non-null correlation_id
 * matching the request's req.id when a Safety PIN override is used.
 *
 * Strategy
 * --------
 * - The safety enforcement path (enforceSafetyProfile, claimOverrideToken,
 *   logSafetyOverride, commitOverrideToken) runs against the REAL database —
 *   nothing in that chain is mocked.
 * - A real test user with a peanut allergy and a known Safety PIN is seeded
 *   before each test and torn down after each test.
 * - verifyPinAndIssueOverrideToken is called to produce a live override token,
 *   exactly as the client would do before submitting the generation request.
 * - Middleware injects a unique request correlation ID and req.authUser so the
 *   routes can read the correlation ID they must thread into the audit call.
 * - Only the generation-side dependencies (OpenAI, protocol envelope, GLP-1,
 *   ACE, image generator, etc.) are mocked — they are irrelevant to the
 *   audit-row assertion and would add network latency / require API keys.
 * - After each route call the test queries safety_override_audit_logs directly
 *   and asserts correlation_id matches the individual request ID.
 *
 * Run: node scripts/test-allergy-audit-isolated.mjs
 */

// ── Generation-side mocks (must be declared before imports) ───────────────────

// Auth middleware — bypass access checks, inject authUser
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.authUser = { id: (req as any).__testUserId ?? "", planLookupKey: "mpm_ultimate" };
    next();
  },
  AuthenticatedRequest: {},
}));

jest.mock("../middleware/requireActiveAccess", () => ({
  requireActiveAccess: (_req: any, _res: any, next: any) => next(),
}));

// Protocol envelope — return a minimal guest envelope; not under test here
const GUEST_ENVELOPE = {
  userId: null,
  dietaryIdentity: [],
  allergies: [],
  medicalHardLimits: [],
  medicalOptimization: [],
  avoidances: [],
  preferences: [],
  procedural: {},
  cuisinePreference: null,
  cuisineIntensity: "balanced",
  diabeticGuidance: null,
  hasDiabetes: false,
  diabeticGlucoseState: null,
  conditionGuidanceBlocks: [],
  glp1DailyTolerance: null,
  thyroidSupport: false,
  thyroidMedication: null,
  thyroidType: null,
  hormoneOptimization: false,
  measurementSystem: "imperial",
  fitnessGoal: null,
  goalType: null,
  goalTarget: null,
  performanceOverlay: "standard",
  performanceControlMode: "self_guided",
  pregnancySupport: false,
  pregnancySupportContext: null,
  carbCycleContext: null,
  performanceNutrition: false,
  performanceContext: null,
  performanceLayer: null,
  dailyNutritionState: null,
  therapeuticSupport: false,
  therapeuticSupportContext: null,
  selectedMealBuilder: null,
  preferredLanguage: null,
  flavorPreference: null,
  heatPreference: null,
  palateSpiceTolerance: null,
  palateSeasoningIntensity: null,
  palateFlavorStyle: null,
  providerInterventions: [],
  interventionPatientSummary: [],
};

jest.mock("../services/protocolEnvelope", () => ({
  buildGuestEnvelope: jest.fn(() => ({ ...GUEST_ENVELOPE })),
  loadUserProtocolEnvelope: jest.fn().mockResolvedValue({ ...GUEST_ENVELOPE }),
  loadGenerationProtocolEnvelope: jest.fn(async () => ({ ...GUEST_ENVELOPE })),
  enforceBeforeGenerate: jest.fn(() => ({ combined: "", blocks: [] })),
  scanGeneratedOutput: jest.fn(() => ({
    passed: true,
    message: "",
    violations: [],
    instructionViolations: [],
  })),
  buildMealComplianceBundle: jest.fn(() => ({
    complianceSection: null,
    dietClassification: "standard",
  })),
}));

jest.mock("../services/nutritionContext/getActiveNutritionContext", () => ({
  getActiveNutritionContext: jest.fn().mockResolvedValue({
    envelope: { ...GUEST_ENVELOPE },
    combinedBlock: "",
    diet: [],
    medical: [],
    builder: null,
  }),
}));

jest.mock("../services/humanFoodContext/requestScope", () => ({
  createHumanFoodRequestScope: jest.fn((input: any) => {
    if (typeof input.correlationId !== "string" || !input.correlationId.trim()) {
      throw new Error("Missing request correlation ID in audit test");
    }
    return {
    executionState: { rejectedCandidateSignatures: [] },
    completeAuthorization: jest.fn().mockResolvedValue(undefined),
    releaseAuthorization: jest.fn().mockResolvedValue(undefined),
    resolve: jest.fn().mockResolvedValue({
      version: "human-food-context.v1",
      status: "resolved",
      creator: input.creator,
      actorUserId: input.actorUserId,
      subjectUserId: input.subjectUserId,
      generationChainId: "audit-fixture-chain",
      correlationId: input.correlationId,
      resolvedAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T00:05:00.000Z",
      diet: {
        stored: [],
        effective: [],
        source: "unavailable",
        requestOverride: null,
        adaptationOutcome: "not_needed",
      },
      flavor: Object.fromEntries(
        ["heat", "seasoningIntensity", "broadFlavor", "flavorStyle", "cuisine", "cuisineIntensity", "spiceComplexity"]
          .map((key) => [key, { value: null, source: "unavailable", available: false }]),
      ),
      safety: {
        allergies: [],
        avoidedFoods: [],
        dislikedFoods: [],
        healthConditions: [],
      },
      authorization: {
        status: "none",
        action: null,
        reservationId: null,
        waivers: [],
      },
      nutrition: null,
      behavior: null,
      foodsIEnjoy: { explicit: [], legacyLikes: [] },
      sweeteners: { preferred: [], avoided: [] },
      diabetesFoodPreferences: null,
      gaps: [],
      notices: [],
      blockedReasons: [],
      internalFingerprint: "audit-fixture-context",
    }),
    };
  }),
}));

jest.mock("../services/glp1/resolveGLP1GlobalContext", () => ({
  resolveGLP1GlobalContext: jest.fn().mockResolvedValue({
    isActive: false,
    resolvedTargets: null,
  }),
}));

jest.mock("../services/ace/buildAcePromptBlock", () => ({
  buildAcePromptBlock: jest.fn().mockResolvedValue(null),
}));

jest.mock("../services/guardrails/beverageMedicalRules", () => ({
  buildBeveragePromptBlocks: jest.fn(() => ""),
  containsAlcoholContent: jest.fn(() => false),
  validateBeverageOutput: jest.fn(() => ({
    passed: true,
    violations: [],
    retryHint: "",
  })),
  attemptBeverageAutoFix: jest.fn(() => null),
}));

jest.mock("../services/hydration/liquidNutritionProtocolService", () => ({
  getCurrentLiquidNutritionProtocol: jest.fn().mockResolvedValue(null),
}));

jest.mock("../utils/languageInstruction", () => ({
  getLanguageInstruction: jest.fn(() => ""),
}));

jest.mock("../services/behavioralMemoryService", () => ({
  derivePreferenceProfile: jest.fn().mockResolvedValue(null),
  buildBehavioralMemoryPromptSection: jest.fn(() => ""),
}));

jest.mock("../services/creatorSystems/resolveCreatorSystemForUser", () => ({
  resolveCreatorSystemForUser: jest.fn().mockResolvedValue({ system: "standard" }),
}));

jest.mock("../services/creatorSystems/applyCreatorTransformation", () => ({
  applyCreatorTransformation: jest.fn(async (meal: any) => meal),
}));

jest.mock("../services/coaching/activityEvents", () => ({
  emitActivityEvent: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
}));

jest.mock("../services/medicalBadges", () => ({
  computeMedicalBadges: jest.fn(() => []),
  computeAlphaGalBadge: jest.fn(() => null),
}));

jest.mock("../services/ingredientNormalizer", () => ({
  normalizeIngredients: jest.fn((ingredients: any[]) => ingredients),
}));

jest.mock("../services/allergyGuardrails", () => {
  const real = jest.requireActual("../services/allergyGuardrails");
  return {
    ...real,
    resolveDietCategoryStrategy: jest.fn(() => ({
      conflictLevel: "none",
      effectiveCategory: "smoothie",
      requestedCategory: "smoothie",
      coachingBlock: "",
    })),
  };
});

jest.mock("../services/promptBuilder", () => ({
  buildPalateSection: jest.fn(() => ""),
  buildStrictModeBlock: jest.fn(() => ""),
  buildSweetenerAllowlistBlock: jest.fn(() => ""),
  resolveSweetenerAllowlist: jest.fn(() => ({ preferred: [], avoidAll: false })),
}));

jest.mock("../utils/chefAdaptationBlock", () => ({
  buildChefAdaptationBlock: jest.fn(() => ""),
}));

jest.mock("../services/guardrails", () => ({
  validateMealForDiet: jest.fn(() => ({ isValid: true, violations: [] })),
}));

// OpenAI — preserve the identity and physical form requested by each route.
function mockMealForPrompt(prompt: string) {
  const normalized = prompt.toLowerCase();

  // Test-only culinary decomposition response.
  // Preserve the real dish adaptation and conflict resolution services.
  if (
    normalized.includes("you are a culinary analyst") &&
    normalized.includes("definingcomponents") &&
    normalized.includes("adaptablecomponents")
  ) {
    const requestedDish = normalized.match(/for the dish "([^"]+)"/)?.[1];

    if (!requestedDish) {
      throw new Error("Missing requested dish in decomposition fixture");
    }

    const isPie = requestedDish.includes("pie");
    const isCake = requestedDish.includes("cake");
    const isMilkshake = requestedDish.includes("milkshake");

    const decomposition = isPie
      ? {
          definingComponents: ["peanut butter", "pie crust", "set filling"],
          adaptableComponents: ["sweetener", "crust ingredients", "filling ingredients"],
          dishForm: "sliceable pie with crust and set filling",
        }
      : isCake
        ? {
            definingComponents: ["peanut butter", "cake batter", "baked crumb"],
            adaptableComponents: ["sweetener", "flour", "added fat"],
            dishForm: "sliceable baked cake",
          }
        : isMilkshake
          ? {
              definingComponents: ["peanut butter", "creamy base", "blended texture"],
              adaptableComponents: ["milk base", "sweetener", "flavoring"],
              dishForm: "thick blended milkshake",
            }
          : {
              definingComponents: ["peanut butter", "blended base", "smooth texture"],
              adaptableComponents: ["fruit", "liquid base", "sweetener"],
              dishForm: "blended smoothie",
            };

    return JSON.stringify(decomposition);
  }

  const isCake = normalized.includes("peanut butter cake");
  const isPie = normalized.includes("peanut butter pie");
  const isMilkshake = normalized.includes("peanut butter milkshake");
  const meal = isCake
    ? {
        name: "Peanut Butter Cake",
        category: "cake",
        description: "A sliceable peanut butter cake with a tender crumb.",
        ingredients: [{ name: "peanut butter", amount: "2", unit: "tbsp" }],
        instructions: "Bake in a cake pan until set, then slice.",
        servingSize: "1 serving",
      }
    : isPie
      ? {
          name: "Peanut Butter Pie",
          category: "pie",
          description: "A sliceable peanut butter pie in a crisp pie crust.",
          ingredients: [
            { name: "peanut butter", amount: "2", unit: "tbsp" },
            { name: "pie crust", amount: "4", unit: "oz" },
          ],
          instructions: "Fill the pie crust, chill until set, then slice.",
          servingSize: "1 serving",
        }
      : isMilkshake
        ? {
            name: "Peanut Butter Milkshake",
            category: "milkshake",
            description: "A thick blended peanut butter milkshake.",
            ingredients: [{ name: "peanut butter", amount: "2", unit: "tbsp" }],
            instructions: "Blend until thick and creamy.",
            servingSize: "1 drink",
          }
        : {
            name: "Peanut Butter Smoothie",
            category: "smoothie",
            description: "A blended peanut butter smoothie.",
            ingredients: [
              { name: "peanut butter", amount: "2", unit: "tbsp" },
              { name: "banana", amount: "4", unit: "oz" },
            ],
            instructions: "Blend everything until smooth.",
            servingSize: "1 drink",
          };
  return JSON.stringify({
    ...meal,
    servings: 1,
    nutrition: { calories: 250, protein: 8, carbs: 35, starchyCarbs: 20, fat: 6 },
    perServingNutrition: { calories: 250, protein: 8, carbs: 35, starchyCarbs: 20, fat: 6 },
    reasoning: "Test.",
    imageUrl: "",
  });
}

jest.mock("openai", () => {
  const MockOpenAI = jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn().mockImplementation(async ({ messages }: any) => {
          const prompt = messages?.map((message: any) => message.content).join("\n") ?? "";
          return {
            choices: [{ message: { content: mockMealForPrompt(prompt) } }],
          };
        }),
      },
    },
  }));
  return { __esModule: true, default: MockOpenAI };
});

jest.mock("../bootstrap/developmentStartupMaintenance", () => ({
  startupMaintenanceEnabled: () => false,
}));

// ── Imports ───────────────────────────────────────────────────────────────────

import "./allergyIsolation.setup";
import { randomUUID } from "crypto";
import request from "supertest";
import express, { Request, Response, NextFunction } from "express";
import { eq, and } from "drizzle-orm";
import { db, pool } from "../db";
import { users, safetyOverrideAuditLogs } from "../../shared/schema";
import {
  setUserPin,
  verifyPinAndIssueOverrideToken,
} from "../services/safetyPinService";

// ── Constants ─────────────────────────────────────────────────────────────────

const TEST_PIN = "4219";

// ── DB test user fixtures ─────────────────────────────────────────────────────

let testUserId: string;
let dessertRouter: express.Router;
let beverageRouter: express.Router;

async function seedTestUser(uid: string): Promise<void> {
  await db.insert(users).values({
    id: uid,
    username: `test-allergy-override-${uid.slice(0, 8)}`,
    email: `allergy-override-${uid.slice(0, 8)}@test.invalid`,
    password: "hashed-placeholder",
    plan: "basic",
    allergies: ["peanut"],
  });
  await setUserPin(uid, TEST_PIN);
}

async function teardownTestUser(uid: string): Promise<void> {
  await db
    .delete(safetyOverrideAuditLogs)
    .where(eq(safetyOverrideAuditLogs.userId, uid));
  await db.delete(users).where(eq(users.id, uid));
}

// ── App factories ─────────────────────────────────────────────────────────────

/**
 * Injects req.id (the correlation ID) and req.__testUserId so the auth
 * middleware shim can set req.authUser.id to the correct test user.
 */
function makeCorrelationMiddleware(userId: string, correlationId: string) {
  return (req: any, _res: any, next: any) => {
    req.id = correlationId;
    req.__testUserId = userId;
    req.authUser = { id: userId, planLookupKey: "mpm_ultimate" };
    next();
  };
}

async function buildDessertApp(userId: string, correlationId: string) {
  const app = express();
  app.use(express.json());
  app.use(makeCorrelationMiddleware(userId, correlationId));
  app.use("/api/dessert-creator", dessertRouter);
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) res.status(500).json({ error: "internal" });
  });
  return app;
}

async function buildBeverageApp(userId: string, correlationId: string) {
  const app = express();
  app.use(express.json());
  app.use(makeCorrelationMiddleware(userId, correlationId));
  app.use("/api/beverage-creator", beverageRouter);
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) res.status(500).json({ error: "internal" });
  });
  return app;
}

// ── Helper: fetch the exact audit row for a request ────────────────────────

async function getRequestAuditRow(userId: string, correlationId: string) {
  const rows = await db
    .select()
    .from(safetyOverrideAuditLogs)
    .where(and(
      eq(safetyOverrideAuditLogs.userId, userId),
      eq(safetyOverrideAuditLogs.correlationId, correlationId),
    ));

  expect(rows).toHaveLength(1);
  return rows[0] ?? null;
}

// ── Suite ─────────────────────────────────────────────────────────────────────

describe("Allergy override audit — correlationId end-to-end (real DB)", () => {
  beforeAll(async () => {
    process.env.OPENAI_API_KEY = "test-mock-only-not-a-real-key";
    dessertRouter = (await import("../routes/dessert-creator")).default;
    beverageRouter = (await import("../routes/beverage-creator")).default;
  }, 60000);

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    testUserId = randomUUID();
    await seedTestUser(testUserId);
  });

  afterEach(async () => {
    if (testUserId) {
      await teardownTestUser(testUserId);
      testUserId = "";
    }
  });

  // ── dessert-creator ─────────────────────────────────────────────────────────

  describe("POST /api/dessert-creator — Safety PIN override", () => {
    it("writes an audit row with a non-null correlation_id matching req.id", async () => {
      // Issue a real override token — exactly as the client does after PIN entry
      const tokenResult = await verifyPinAndIssueOverrideToken(
        testUserId,
        TEST_PIN,
        "peanut",
        "peanut butter pie",
      );
      expect(tokenResult.success).toBe(true);
      const overrideToken = tokenResult.overrideToken!;

      const correlationId = `allergy-audit-${randomUUID()}`;
      const app = await buildDessertApp(testUserId, correlationId);

      const res = await request(app)
        .post("/api/dessert-creator")
        .send({
          userId: testUserId,
          dessertCategory: "pie",
          flavorFamily: "peanut-butter",
          specificDessert: "peanut butter pie",
          servingSize: "single",
          safetyMode: "CUSTOM_AUTHENTICATED",
          overrideToken,
        });

      // Route must succeed — override token is valid, audit insert should pass
      expect(res.status).toBe(200);

      // Query the real DB for the audit row
      const auditRow = await getRequestAuditRow(testUserId, correlationId);
      expect(auditRow).not.toBeNull();
      expect(auditRow!.correlationId).toBe(correlationId);
      expect(auditRow!.builderId).toBe("dessert-creator");
      expect(auditRow!.allergenTriggered).toBe("peanut");
    });
  });

  // ── beverage-creator ────────────────────────────────────────────────────────

  describe("POST /api/beverage-creator — Safety PIN override", () => {
    it("writes an audit row with a non-null correlation_id matching req.id", async () => {
      const tokenResult = await verifyPinAndIssueOverrideToken(
        testUserId,
        TEST_PIN,
        "peanut",
        "peanut butter smoothie",
      );
      expect(tokenResult.success).toBe(true);
      const overrideToken = tokenResult.overrideToken!;

      const correlationId = `allergy-audit-${randomUUID()}`;
      const app = await buildBeverageApp(testUserId, correlationId);

      const res = await request(app)
        .post("/api/beverage-creator")
        .send({
          beverageCategory: "smoothie",
          flavorFamily: "berry",
          specificDrink: "peanut butter smoothie",
          servingSize: "single",
          safetyMode: "CUSTOM_AUTHENTICATED",
          overrideToken,
        });

      expect(res.status).toBe(200);

      const auditRow = await getRequestAuditRow(testUserId, correlationId);
      expect(auditRow).not.toBeNull();
      expect(auditRow!.correlationId).toBe(correlationId);
      expect(auditRow!.builderId).toBe("beverage-creator");
      expect(auditRow!.allergenTriggered).toBe("peanut");
    });
  });

  // ── Both routes: correlationId is non-null and a string ────────────────────

  describe("correlationId shape contract", () => {
    it("dessert-creator audit row has a string correlationId, not null or undefined", async () => {
      const tokenResult = await verifyPinAndIssueOverrideToken(
        testUserId,
        TEST_PIN,
        "peanut",
        "peanut cake",
      );
      expect(tokenResult.success).toBe(true);

      const correlationId = `allergy-audit-${randomUUID()}`;
      const app = await buildDessertApp(testUserId, correlationId);
      const res = await request(app)
        .post("/api/dessert-creator")
        .send({
          userId: testUserId,
          dessertCategory: "cake",
          flavorFamily: "peanut-butter",
          specificDessert: "peanut butter cake",
          servingSize: "single",
          safetyMode: "CUSTOM_AUTHENTICATED",
          overrideToken: tokenResult.overrideToken,
        });

      expect(res.status).toBe(200);

      const auditRow = await getRequestAuditRow(testUserId, correlationId);
      expect(auditRow).not.toBeNull();
      expect(typeof auditRow!.correlationId).toBe("string");
      expect(auditRow!.correlationId).toBe(correlationId);
      expect(auditRow!.builderId).toBe("dessert-creator");
      expect(auditRow!.allergenTriggered).toBe("peanut");
    });

    it("beverage-creator audit row has a string correlationId, not null or undefined", async () => {
      const tokenResult = await verifyPinAndIssueOverrideToken(
        testUserId,
        TEST_PIN,
        "peanut",
        "peanut milkshake",
      );
      expect(tokenResult.success).toBe(true);

      const correlationId = `allergy-audit-${randomUUID()}`;
      const app = await buildBeverageApp(testUserId, correlationId);
      const res = await request(app)
        .post("/api/beverage-creator")
        .send({
          beverageCategory: "milkshake",
          flavorFamily: "chocolate",
          specificDrink: "peanut butter milkshake",
          servingSize: "single",
          safetyMode: "CUSTOM_AUTHENTICATED",
          overrideToken: tokenResult.overrideToken,
        });

      expect(res.status).toBe(200);

      const auditRow = await getRequestAuditRow(testUserId, correlationId);
      expect(auditRow).not.toBeNull();
      expect(typeof auditRow!.correlationId).toBe("string");
      expect(auditRow!.correlationId).toBe(correlationId);
      expect(auditRow!.builderId).toBe("beverage-creator");
      expect(auditRow!.allergenTriggered).toBe("peanut");
    });
  });
});
