jest.mock("../db", () => ({ db: {} }));
jest.mock("../storage", () => ({ storage: {} }));

import {
  preCheckRequest,
  validateMealSafety,
  scanMealsForAllergenViolations,
} from "../services/allergyGuardrails";

import {
  buildGuestEnvelope,
  scanGeneratedOutput,
} from "../services/protocolEnvelope";

import {
  enforceSafetyProfileSync,
} from "../services/safetyProfileService";

const allergyCases = [
  ["peanuts", "peanuts", "cacahuates"],
  ["peanuts", "peanut butter", "mantequilla de maní"],
  ["shellfish", "shrimp", "camarones"],
  ["shellfish", "shrimp", "camarón"],
  ["dairy", "milk", "leche"],
  ["dairy", "cheese", "queso"],
  ["eggs", "eggs", "huevos"],
  ["fish", "salmon", "salmón"],
  ["wheat", "wheat", "trigo"],
  ["soy", "soy", "soja"],
  ["tree nuts", "almonds", "almendras"],
];

const profile = (
  allergies: string[] = [],
  dietaryRestrictions: string[] = [],
) => ({
  userId: "bilingual-test-fixture",
  allergies,
  dietaryRestrictions,
  healthConditions: [],
  avoidIngredients: [],
});

const meal = (food: string) => ({
  name: "Test meal",
  description: "",
  ingredients: [{ name: food }],
  instructions: [],
});

const cases = allergyCases.flatMap(([allergy, en, es]) => [
  [allergy, "en", en],
  [allergy, "es", es],
]);

describe("Bilingual allergen enforcement", () => {
  test.each(cases)(
    "SafetyGuard blocks %s / %s / %s",
    (allergy, language, food) => {
      expect(
        enforceSafetyProfileSync(profile([allergy]), food).result,
      ).toBe("BLOCKED");
    },
  );

  test.each(cases)(
    "Protocol output gate blocks %s / %s / %s",
    (allergy, language, food) => {
      const result = scanGeneratedOutput(
        meal(food),
        { ...buildGuestEnvelope(), allergies: [allergy] },
        { generatorName: "bilingual-regression" },
      );
      expect(result.passed).toBe(false);
    },
  );

  test.each(cases)(
    "Allergen adaptation rejects %s / %s / %s",
    (allergy, language, food) => {
      const result = scanMealsForAllergenViolations(
        [meal(food)],
        [allergy],
      );
      expect(result.unsafe).toHaveLength(1);
      expect(result.safe).toHaveLength(0);
    },
  );
});

describe("Bilingual request and meal validation", () => {
  test.each(cases)(
    "Request protection blocks %s / %s / %s",
    (allergy, language, food) => {
      expect(
        preCheckRequest(food, profile([allergy])).blocked,
      ).toBe(true);
    },
  );

  test.each(cases)(
    "Generated meal validation rejects %s / %s / %s",
    (allergy, language, food) => {
      expect(
        validateMealSafety(meal(food), profile([allergy])).safe,
      ).toBe(false);
    },
  );
});
