import {
  AI_MODELS,
  AI_TEXT_POLICY,
  getAITextPolicy,
  getAIChatParameters,
  isRetiringTextModel,
} from "../lib/aiModelPolicy";

describe("Central AI model policy", () => {
  test("all three coaching experiences can use the shared model", () => {
    expect(getAITextPolicy("coaching").model).toBe("gpt-6.2-sol");
  });

  test("meal generation and vision use Terra", () => {
    expect(getAITextPolicy("mealGeneration").model).toBe("gpt-6.1-terra");
    expect(getAITextPolicy("vision").model).toBe("gpt-6.1-terra");
  });

  test("background tasks use Luna", () => {
    expect(getAITextPolicy("background")).toEqual({
      model: "gpt-6-luna",
      reasoningEffort: "none",
    });
  });

  test("existing image generation model is preserved", () => {
    expect(AI_MODELS.imageGeneration)
      .toBe("gpt-image-2.5-flare-2026-09-08");
  });

  test.each([
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-4.1",
    "gpt-4.1-mini",
    "gpt-4o-2024-08-06",
    "gpt-4o-mini-2024-07-18",
    "gpt-4.1-2025-04-14",
    "gpt-4.1-mini-2025-04-14",
  ])("detects retiring text model %s", model => {
    expect(isRetiringTextModel(model)).toBe(true);
  });

  test("active workload policies contain no retiring text models", () => {
    for (const policy of Object.values(AI_TEXT_POLICY)) {
      expect(isRetiringTextModel(policy.model)).toBe(false);
    }
  });
});

describe("GPT request parameter compatibility", () => {
  test.each(["coaching", "mealGeneration", "vision"] as const)(
    "%s omits temperature and uses reasoning-compatible limits",
    workload => {
      const params = getAIChatParameters(workload, {
        temperature: 0.4,
        maxCompletionTokens: 2000,
      });

      expect(params.reasoning_effort).toBe("low");
      expect(params.max_completion_tokens).toBe(2000);
      expect(params).not.toHaveProperty("temperature");
      expect(params).not.toHaveProperty("max_tokens");
    }
  );

  test("background workloads retain supported temperature", () => {
    expect(getAIChatParameters("background", {
      temperature: 0.1,
      maxCompletionTokens: 300,
    })).toEqual({
      model: AI_MODELS.background,
      reasoning_effort: "none",
      temperature: 0.1,
      max_completion_tokens: 300,
    });
  });

  test("unspecified optional parameters remain omitted", () => {
    expect(getAIChatParameters("coaching")).not.toHaveProperty(
      "max_completion_tokens"
    );
  });
});
