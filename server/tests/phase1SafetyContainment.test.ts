import fs from "node:fs";
import path from "node:path";

const mockLoadUserProtocolEnvelope = jest.fn();
const mockScanGeneratedOutput = jest.fn();
const mockEnsureHubsRegistered = jest.fn();
const mockResolveMultiHubCoupling = jest.fn();
const mockValidateMealForActiveHubs = jest.fn();
const mockValidateOncologyMealSafety = jest.fn();

jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: (...args: unknown[]) => mockLoadUserProtocolEnvelope(...args),
  scanGeneratedOutput: (...args: unknown[]) => mockScanGeneratedOutput(...args),
}));

jest.mock("../services/hubCoupling", () => ({
  ensureHubsRegistered: (...args: unknown[]) => mockEnsureHubsRegistered(...args),
  resolveMultiHubCoupling: (...args: unknown[]) => mockResolveMultiHubCoupling(...args),
  validateMealForActiveHubs: (...args: unknown[]) => mockValidateMealForActiveHubs(...args),
  ProtocolConflictError: class ProtocolConflictError extends Error {},
}));

jest.mock("../services/guardrails/validators/oncologySupportValidator", () => ({
  validateOncologyMealSafety: (...args: unknown[]) => mockValidateOncologyMealSafety(...args),
}));

import {
  ClinicalRestrictionViolationError,
  isClinicalRestrictionViolationError,
  toClinicalViolationResponse,
  validateLegacyMealDelivery,
  validateLegacyMealPlanDelivery,
} from "../services/legacySafetyContainment";

function makeEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    userId: "synthetic-user-001",
    dietaryIdentity: [],
    allergies: [],
    medicalHardLimits: [],
    medicalOptimization: [],
    avoidances: [],
    preferences: [],
    hasDiabetes: false,
    oncologySupportContext: null,
    ...overrides,
  };
}

describe("Phase 1 — Mandatory Safety Enforcement and Legacy Bypass Containment", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnsureHubsRegistered.mockResolvedValue(undefined);
    mockScanGeneratedOutput.mockReturnValue({ passed: true, violations: [] });
    mockResolveMultiHubCoupling.mockResolvedValue({
      primaryHubType: null,
      primaryCoupling: null,
      activeHubTypes: [],
      couplings: [],
      combinedPromptFragment: null,
    });
    mockValidateMealForActiveHubs.mockReturnValue({
      isValid: true,
      violations: [],
      warnings: [],
      combinedFixHint: "",
    });
    mockValidateOncologyMealSafety.mockReturnValue({ isValid: true, violations: [], warnings: [] });
  });

  describe("1. Legacy Craving Creator & Diabetic Carb Limit Containment", () => {
    it("rejects an over-limit diabetic meal with 422 DIABETIC_CARB_LIMIT_EXCEEDED", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({ hasDiabetes: true, medicalHardLimits: ["type 2 diabetes"] }),
      );
      mockResolveMultiHubCoupling.mockResolvedValue({
        primaryHubType: "diabetic",
        primaryCoupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } },
        activeHubTypes: ["diabetic"],
        couplings: [{ hubType: "diabetic", coupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } } }],
        combinedPromptFragment: null,
      });
      mockValidateMealForActiveHubs.mockReturnValue({
        isValid: false,
        violations: [{ hubType: "diabetic", rule: "diabetic_carb_ceiling", severity: "hard", message: "Carbs (54g) exceed per-meal limit (30g)" }],
        warnings: [],
        combinedFixHint: "Reduce carbs under 30g",
      });

      await expect(
        validateLegacyMealDelivery({
          userId: "synthetic-diabetic-user",
          meal: {
            name: "Chana Masala with Basmati Rice",
            ingredients: [{ name: "chickpeas", quantity: "1", unit: "cup" }],
            carbs: 54,
            calories: 480,
            protein: 18,
            fat: 12,
          },
          surface: "legacy_craving_creator",
          mealType: "dinner",
        }),
      ).rejects.toMatchObject({
        code: "DIABETIC_CARB_LIMIT_EXCEEDED",
        status: 422,
        retryable: true,
      });
    });

    it("throws typed ClinicalRestrictionViolationError in stableMealGenerator instead of returning over-limit fallback", () => {
      const src = fs.readFileSync(
        path.resolve(__dirname, "../services/stableMealGenerator.ts"),
        "utf8",
      );
      expect(src).not.toContain("using lowest-carb option");
      expect(src).toContain('"DIABETIC_CARB_LIMIT_EXCEEDED"');
      expect(src).toContain('"GLP1_GUARDRAIL_EXCEEDED"');
      expect(src).toContain('"ANTI_INFLAMMATORY_VIOLATION"');
    });
  });

  describe("2. Alternate Mounted Endpoints Cannot Bypass Mandatory Validation", () => {
    it("wires validateLegacyMealDelivery / validateLegacyMealPlanDelivery into every legacy craving & meal-engine route", () => {
      const cravingRoute = fs.readFileSync(
        path.resolve(__dirname, "../routes/craving-creator.ts"),
        "utf8",
      );
      const mealEngineRoute = fs.readFileSync(
        path.resolve(__dirname, "../routes/mealEngine.routes.ts"),
        "utf8",
      );
      const mealEngineSvc = fs.readFileSync(
        path.resolve(__dirname, "../services/mealEngineService.ts"),
        "utf8",
      );
      const routesTs = fs.readFileSync(
        path.resolve(__dirname, "../routes.ts"),
        "utf8",
      );

      expect(cravingRoute).toContain("validateLegacyMealDelivery");
      expect(mealEngineRoute).toContain('surface: "meal_engine_generate"');
      expect(mealEngineRoute).toContain('surface: "meal_engine_weekly_plan"');
      expect(mealEngineRoute).toContain('surface: "meal_engine_weekly_fallback"');
      expect(mealEngineRoute).toContain('surface: "meal_engine_plan_fallback"');
      expect(mealEngineRoute).toContain('surface: "meal_engine_potluck"');
      expect(mealEngineRoute).toContain('surface: "meal_engine_fridge_rescue"');
      expect(mealEngineSvc).toContain('surface: "meal_engine_weekly_fallback"');
      expect(routesTs).toContain('surface: "legacy_generate_craving_meal"');
      expect(routesTs).toContain('surface: "legacy_craving_creator_enforced"');
      expect(routesTs).toContain('surface: "legacy_meal_plans_generate_enforced"');
      expect(routesTs).toContain('surface: "legacy_potluck"');
    });
  });

  describe("3. Legacy Weekly Fallback Meals Cannot Bypass Mandatory Restrictions", () => {
    it("blocks a static weekly fallback meal violating combined vegan + peanut allergy + diabetic constraints", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({
          dietaryIdentity: ["vegan"],
          allergies: ["peanut"],
          hasDiabetes: true,
          medicalHardLimits: ["type 2 diabetes", "cardiac"],
        }),
      );
      mockScanGeneratedOutput.mockReturnValue({
        passed: false,
        message: "Contains non-vegan ingredient (chicken breast) and allergen (peanut).",
      });

      await expect(
        validateLegacyMealPlanDelivery({
          userId: "synthetic-combined-user",
          meals: [
            {
              name: "Mediterranean Chicken Bowl",
              ingredients: [
                { item: "Chicken breast", amount: 6, unit: "oz" },
                { item: "Crushed peanuts", amount: 1, unit: "tbsp" },
              ],
              nutrition: { calories: 485, protein_g: 42, carbs_g: 45, fat_g: 22 },
            },
          ],
          surface: "meal_engine_weekly_fallback",
        }),
      ).rejects.toMatchObject({
        code: "PROTOCOL_SAFETY_VIOLATION",
        status: 422,
      });
    });
  });

  describe("4. Diet Guard, Starch Guard, and Oncology Exhaustion in Unified Pipeline", () => {
    const pipelineSrc = fs.readFileSync(
      path.resolve(__dirname, "../services/unifiedMealPipeline.ts"),
      "utf8",
    );

    it("fails closed on mandatory Diet Guard exhaustion instead of suppressing badges", () => {
      expect(pipelineSrc).not.toContain("compliance unresolvable after ${attemptCount} attempts — badge suppressed");
      expect(pipelineSrc).not.toContain("Craving regeneration still non-compliant for ${cravingPrimaryDiet} — badge suppressed");
      expect(pipelineSrc).not.toContain("Snack ${snackPrimaryDiet} compliance unresolvable — badge suppressed");
    });

    it("fails closed on mandatory clinical Starch Guard exhaustion while preserving non-clinical advisory behavior", () => {
      expect(pipelineSrc).toContain("const mandatoryClinicalCarbRestriction =");
      expect(pipelineSrc).toContain("Mandatory clinical starch restriction unresolvable after ${attemptCount} attempts — failing closed");
      expect(pipelineSrc).toContain("Advisory vegetarian/vegan starch stacking unresolvable after ${attemptCount} attempts — continuing as advisory");
    });

    it("enforces mandatory Oncology blocked-ingredient validation on snacks while preserving advisory quality fallback", () => {
      expect(pipelineSrc).toContain("const snackOncologySafety = validateOncologyMealSafety(");
      expect(pipelineSrc).toContain("[ONCOLOGY SNACK GUARD] Unsafe snack could not be fixed");
      // Advisory quality score fallback remains preserved after mandatory safety passes
      expect(pipelineSrc).toContain('qualityStatus = "snack_fallback_safe"');
    });

    it("blocks oncology-prohibited ingredients in legacy delivery containment", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({
          oncologySupportContext: { enabled: true, symptoms: ["nausea"] },
          medicalHardLimits: ["oncology"],
        }),
      );
      mockValidateOncologyMealSafety.mockReturnValue({
        isValid: false,
        violations: ["raw sprouts"],
        warnings: [],
      });

      await expect(
        validateLegacyMealDelivery({
          userId: "synthetic-oncology-user",
          meal: {
            name: "Garden Sprout Wrap",
            ingredients: [{ name: "raw alfalfa sprouts", quantity: "1", unit: "cup" }],
            calories: 260,
            protein: 14,
            carbs: 22,
            fat: 9,
          },
          surface: "legacy_craving_creator",
        }),
      ).rejects.toMatchObject({
        code: "ONCOLOGY_SAFETY_VIOLATION",
        status: 422,
      });
    });
  });

  describe("5. Compatible Meals Succeed & Unavailable Validation Fails Closed", () => {
    it("allows a compliant combined-protocol meal (Indian + vegan + diabetic + peanut allergy)", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({
          dietaryIdentity: ["vegan"],
          allergies: ["peanut"],
          hasDiabetes: true,
          medicalHardLimits: ["type 2 diabetes", "cardiac"],
        }),
      );
      mockResolveMultiHubCoupling.mockResolvedValue({
        primaryHubType: "diabetic",
        primaryCoupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } },
        activeHubTypes: ["diabetic"],
        couplings: [{ hubType: "diabetic", coupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } } }],
        combinedPromptFragment: null,
      });
      mockValidateMealForActiveHubs.mockReturnValue({
        isValid: true,
        violations: [],
        warnings: [],
        combinedFixHint: "",
      });

      await expect(
        validateLegacyMealDelivery({
          userId: "synthetic-indian-vegan-diabetic",
          meal: {
            name: "Spiced Palak Tofu with Cauliflower Rice",
            ingredients: [
              { name: "extra-firm tofu", quantity: "6", unit: "oz" },
              { name: "spinach", quantity: "2", unit: "cup" },
              { name: "cauliflower rice", quantity: "1", unit: "cup" },
            ],
            calories: 340,
            protein: 28,
            carbs: 18,
            fat: 14,
          },
          surface: "legacy_craving_creator",
          mealType: "dinner",
        }),
      ).resolves.toBeUndefined();
    });

    it("fails closed (503 MANDATORY_VALIDATION_UNAVAILABLE) when nutrition values are missing or invalid for a numeric clinical hub", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({ hasDiabetes: true, medicalHardLimits: ["type 2 diabetes"] }),
      );
      mockResolveMultiHubCoupling.mockResolvedValue({
        primaryHubType: "diabetic",
        primaryCoupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } },
        activeHubTypes: ["diabetic"],
        couplings: [{ hubType: "diabetic", coupling: { context: null, guardrails: { hubType: "diabetic", carbCeiling: 30 }, promptFragment: { userPromptAddition: "", priority: 100 } } }],
        combinedPromptFragment: null,
      });

      await expect(
        validateLegacyMealDelivery({
          userId: "synthetic-diabetic-missing-macros",
          meal: {
            name: "Unverified Carb Dish",
            ingredients: [{ name: "rice", quantity: "1", unit: "cup" }],
            // calories, protein, carbs, fat intentionally omitted — must NOT default to 0g compliant!
          },
          surface: "legacy_craving_creator",
          mealType: "dinner",
        }),
      ).rejects.toMatchObject({
        code: "MANDATORY_VALIDATION_UNAVAILABLE",
        status: 503,
        violations: ["missing_or_invalid_nutrition_evidence"],
      });
    });

    it("fails closed (503 MANDATORY_VALIDATION_UNAVAILABLE) when protocol envelope cannot be loaded", async () => {
      mockLoadUserProtocolEnvelope.mockRejectedValue(new Error("DB timeout"));

      let caught: unknown;
      try {
        await validateLegacyMealDelivery({
          userId: "synthetic-user-db-down",
          meal: { name: "Test Meal", ingredients: [{ name: "chicken", quantity: "5", unit: "oz" }] },
          surface: "legacy_craving_creator",
        });
      } catch (err) {
        caught = err;
      }

      expect(isClinicalRestrictionViolationError(caught)).toBe(true);
      const typed = caught as ClinicalRestrictionViolationError;
      expect(typed.status).toBe(503);
      expect(typed.code).toBe("MANDATORY_VALIDATION_UNAVAILABLE");
      expect(toClinicalViolationResponse(typed)).toMatchObject({
        status: "review_required",
        reasonCode: "mandatory_validation_unavailable",
        retryable: true,
      });
    });

    it("fails closed (503 MANDATORY_VALIDATION_UNAVAILABLE) when hub validation throws", async () => {
      mockLoadUserProtocolEnvelope.mockResolvedValue(
        makeEnvelope({ hasDiabetes: true, medicalHardLimits: ["type 2 diabetes"] }),
      );
      mockResolveMultiHubCoupling.mockRejectedValue(new Error("Hub resolver failed"));

      await expect(
        validateLegacyMealDelivery({
          userId: "synthetic-user-hub-down",
          meal: { name: "Test Meal", ingredients: [{ name: "tofu", quantity: "5", unit: "oz" }] },
          surface: "meal_engine_weekly_fallback",
        }),
      ).rejects.toMatchObject({
        code: "MANDATORY_VALIDATION_UNAVAILABLE",
        status: 503,
      });
    });
  });
});
