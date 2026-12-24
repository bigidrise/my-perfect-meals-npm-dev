import "openai/shims/node";
import OpenAI from "openai";
import { requireGeneratedMacro } from "../services/guardrails/macroTruthContract";
import { reconcileRecipeNutrition } from "../services/recipeNutritionReconciliation";
import { normalizeGeneratedIngredientRows, validateGeneratedIngredientMeasurements } from "../services/calorieEstimator";
import { keepsSelectedFrozenDessert, menuSelectedTitle, selectedRecipeName } from "../services/selectedFoodTitle";
import { mealVerificationFailure } from "../services/mealVerificationFailure";
import { aiQuotaFailureCount, installOpenAIQuotaGuard, isAiQuotaError } from "../lib/openaiQuotaGuard";

describe("zero, missing and invalid are different", () => {
  it("keeps a real zero", () => {
    expect([requireGeneratedMacro(0), requireGeneratedMacro("0")]).toEqual([0, 0]);
  });
  it.each([undefined, null, "", "12g", -1, NaN])("refuses %p instead of inventing a value", value => {
    expect(() => requireGeneratedMacro(value)).toThrow(/missing or invalid/);
  });
  it("accepts an unknown value only for a preview whose numbers are removed", () => {
    expect(requireGeneratedMacro(undefined, true)).toBe(0);
  });
});

const lookupNone = () => null;
const estimate = (over: Record<string, unknown>) => reconcileRecipeNutrition(
  { calories: 100, protein: 0, carbs: 25, fat: 0, ingredients: [{ name: "x", quantity: 1, unit: "cup" }], ...over },
  1, { lookup: lookupNone });

describe("total carbohydrate", () => {
  it("is calculated from USDA fruit records, frozen forms included", () => {
    const result = reconcileRecipeNutrition({ calories: 150, protein: 2, carbs: 8, fat: 6, ingredients: [
      { name: "frozen banana slices", quantity: "1", unit: "cup" },
      { name: "frozen strawberries", quantity: "1", unit: "cup" },
    ] }, 1);
    expect(result).toMatchObject({ status: "ingredient_based", nutrition: { carbs: 48, starchyCarbs: 0, fibrousCarbs: 48, fat: 1 } });
  });
  it("accepts zero fat and zero carbohydrate as real values", () => {
    expect(estimate({}).status).toBe("model_estimate");
    expect(estimate({ protein: 25, carbs: 0 }).status).toBe("model_estimate");
  });
  it("treats a missing value as missing, not zero", () => {
    expect(estimate({ fat: undefined })).toMatchObject({ status: "inconsistent", reasons: ["missing fat"] });
  });
  it("rejects a split larger than the total but allows unclassified carbohydrate", () => {
    expect(estimate({ starchyCarbs: 25, fibrousCarbs: 25 }).status).toBe("inconsistent");
    expect(estimate({ starchyCarbs: 0, fibrousCarbs: 10 }).status).toBe("model_estimate");
  });
  it("still rejects calories that the macros cannot explain", () => {
    expect(estimate({ calories: 290, carbs: 15 }).status).toBe("inconsistent");
  });
});

describe("generated measurements", () => {
  it("reads 'cup slices' as a cup of sliced food", () => {
    const [row] = normalizeGeneratedIngredientRows([{ name: "frozen banana", quantity: "1", unit: "cup slices" }]) as any[];
    expect(row).toEqual({ name: "frozen banana slices", quantity: "1", unit: "cup" });
    expect(validateGeneratedIngredientMeasurements([row])).toBe(true);
  });
  it("accepts a size count only where USDA weighs that size", () => {
    expect(validateGeneratedIngredientMeasurements([{ name: "banana", quantity: "1", unit: "medium" }])).toBe(true);
    expect(validateGeneratedIngredientMeasurements([{ name: "quinoa", quantity: "1", unit: "medium" }])).toBe(false);
    expect(validateGeneratedIngredientMeasurements([{ name: "banana", quantity: "1", unit: "handful" }])).toBe(false);
  });
});

describe("selected dessert identity", () => {
  const title = "Strawberry Banana Frozen Dessert";
  const frozen = (name: string) => ({ name, instructions: ["Freeze until scoopable."], ingredients: [{ name: "banana" }] });
  it("keeps the picked title over a rename", () => {
    expect(selectedRecipeName(title, frozen("Strawberry Banana Frozen Delight"))).toBe(title);
  });
  it.each(["Strawberry Banana Smoothie Bowl", "Banana Pudding"])("does not disguise %s", name => {
    expect(keepsSelectedFrozenDessert(title, frozen(name))).toBe(false);
    expect(selectedRecipeName(title, frozen(name))).toBe(name);
  });
  it("requires a frozen preparation", () => {
    expect(keepsSelectedFrozenDessert(title, { name: "Fruit Delight", instructions: "Serve warm." })).toBe(false);
  });
  it("reads a title only from the Menu's own context", () => {
    expect(menuSelectedTitle("Title: Anything")).toBeNull();
  });
});

describe("OpenAI credit exhaustion (mocked, no paid request)", () => {
  installOpenAIQuotaGuard(OpenAI);
  const run = async (code: string) => {
    let calls = 0;
    const client = new OpenAI({ apiKey: "sk-test", maxRetries: 2, fetch: (async () => {
      calls++;
      return new (require("node-fetch").Response)(JSON.stringify({ error: { code, message: code } }),
        { status: 429, headers: { "content-type": "application/json", "retry-after-ms": "1" } });
    }) as any });
    const error = await client.chat.completions.create({ model: "m", messages: [] }).catch(e => e);
    return { calls, error };
  };
  it("sends one request and no retries", async () => {
    const before = aiQuotaFailureCount();
    const { calls, error } = await run("insufficient_quota");
    expect(calls).toBe(1);
    expect(isAiQuotaError(error)).toBe(true);
    expect(aiQuotaFailureCount()).toBe(before + 1);
  });
  it("leaves ordinary rate limits retrying", async () => {
    const { calls, error } = await run("rate_limit_exceeded");
    expect(calls).toBe(3);
    expect(isAiQuotaError(error)).toBe(false);
  });
  it.each([["en", "temporarily unavailable"], ["es", "no está disponible temporalmente"]])("explains it in %s", (language, text) => {
    const failure = mealVerificationFailure({ code: "AI_SERVICE_UNAVAILABLE" }, language);
    expect(failure.status).toBe(503);
    expect(failure.error).toContain(text);
    expect(failure.error).not.toMatch(/OpenAI|quota|credit|429/i);
  });
});
