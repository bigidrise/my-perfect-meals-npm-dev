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

export function isRetiringTextModel(model: string): boolean {
  return /^gpt-(4o|4o-mini|4[.]1|4[.]1-mini)(-[0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(model);
}
