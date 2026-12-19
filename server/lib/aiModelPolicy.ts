import type OpenAI from "openai";

/**
 * Central My Perfect Meals AI model policy.
 * Model selection is independent of clinical and nutrition safety.
 */

export const AI_MODELS = {
  coaching: "gpt-6.2-sol",
  mealGeneration: "gpt-6.1-terra",
  vision: "gpt-6.1-terra",
  background: "gpt-6-luna",
  advancedReasoning: "gpt-6.3-astra",
  imageGeneration: "gpt-image-2.5-flare-2026-09-08",
} as const;

export const AI_TEXT_POLICY = {
  coaching: { model: AI_MODELS.coaching, reasoningEffort: "low" },
  mealGeneration: { model: AI_MODELS.mealGeneration, reasoningEffort: "low" },
  vision: { model: AI_MODELS.vision, reasoningEffort: "low" },
  background: { model: AI_MODELS.background, reasoningEffort: "none" },
} as const;

export type AITextWorkload = keyof typeof AI_TEXT_POLICY;

export function getAITextPolicy(workload: AITextWorkload) {
  return AI_TEXT_POLICY[workload];
}

/**
 * Compatible Chat Completions parameters for each AI workload.
 * Prompts, safety validation and response handling remain caller-owned.
 */
export function getAIChatParameters(
  workload: AITextWorkload,
  options: {
    temperature?: number;
    maxCompletionTokens?: number;
  } = {},
) {
  const policy = getAITextPolicy(workload);

  return {
    model: policy.model,
    reasoning_effort: policy.reasoningEffort as
      OpenAI.Chat.ChatCompletionCreateParamsNonStreaming["reasoning_effort"],
    ...(policy.reasoningEffort === "none" &&
    options.temperature !== undefined
      ? { temperature: options.temperature }
      : {}),
    ...(options.maxCompletionTokens !== undefined
      ? { max_completion_tokens: options.maxCompletionTokens }
      : {}),
  };
}

export function isRetiringTextModel(model: string): boolean {
  return /^gpt-(4o|4o-mini|4[.]1|4[.]1-mini)(-[0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(model);
}
