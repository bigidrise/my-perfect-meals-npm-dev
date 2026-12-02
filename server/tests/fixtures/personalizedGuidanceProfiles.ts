import { AsyncLocalStorage } from "node:async_hooks";

export const guidanceProfiles = [
  { id: "general", values: { goalType: "maintain" } },
  { id: "performance", values: { goalType: "gain", fitnessGoal: "muscle_gain" } },
  { id: "metabolic", values: { goalType: "maintain", medicalOptimization: ["Metabolic recovery"] } },
  { id: "hormone", values: { goalType: "maintain", medicalOptimization: ["Hormone optimization", "Testosterone replacement therapy"] } },
  { id: "combined", values: { goalType: "gain", fitnessGoal: "muscle_gain", medicalOptimization: ["Metabolic recovery", "Hormone optimization", "Testosterone replacement therapy"] } },
] as const;
export const guidanceProfileContext = new AsyncLocalStorage<(typeof guidanceProfiles)[number]>();
