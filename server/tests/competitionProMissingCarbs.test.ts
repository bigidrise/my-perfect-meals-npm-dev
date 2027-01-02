import { competitionProHubModule } from "../services/hubCoupling/hubModules/competitionPro";
import type { UnifiedMeal } from "../services/unifiedMealPipeline";
import type { HubGuardrails } from "../services/hubCoupling/types";

jest.mock("../db", () => ({ db: {} }));

const fixture = (carbs: number | null): UnifiedMeal => ({
  name: "Validation fixture",
  description: "",
  calories: 100,
  protein: 10,
  fat: 5,
  carbs,
  ingredients: [],
} as UnifiedMeal);

const guardrails: HubGuardrails = {
  hubType: "competition-pro",
  carbCeiling: 30,
};

describe("Competition carbohydrate validation", () => {
  test.each([null, NaN, Infinity, -1])(
    "rejects unavailable or invalid carbohydrate data: %s",
    (carbs) => {
      const result = competitionProHubModule.validate(
        fixture(carbs), guardrails
      );
      expect(result.isValid).toBe(false);
      expect(result.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            rule: "carb_data_unavailable",
            severity: "hard",
          }),
        ])
      );
      expect(result.fixHint).toContain("recalculate");
    }
  );

  test("preserves the existing ceiling violation", () => {
    const result = competitionProHubModule.validate(
      fixture(31), guardrails
    );
    expect(result.isValid).toBe(false);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "carb_ceiling",
          severity: "hard",
          actualValue: 31,
        }),
      ])
    );
  });

  test.each([0, 30])("accepts valid boundary values: %s", (carbs) => {
    expect(
      competitionProHubModule.validate(
        fixture(carbs), guardrails
      ).isValid
    ).toBe(true);
  });

  test("does not silently ignore an explicitly configured zero ceiling", () => {
    expect(
      competitionProHubModule.validate(
        fixture(1), { ...guardrails, carbCeiling: 0 }
      ).isValid
    ).toBe(false);
  });
});
