import type { NutritionPersonalizationSummary as Summary } from "@/types/nutritionSummary";

export interface NutritionSummaryDynamicContext {
  nextDayBoundaryAt: string;
  performance: Summary["activeInputs"]["performance"];
  pregnancy: Summary["activeInputs"]["pregnancy"];
  liveMetrics: Array<{ label: string; value: string }>;
  compositeExplanation: string;
  hydration?: Summary["hydration"];
  professionalUpdates?: Summary["professionalUpdates"];
}

/** The server owns each derived field; this only recomposes explicitly owned slots. */
export function composeNutritionSummary(
  baseline: Summary,
  dynamic?: NutritionSummaryDynamicContext,
): Summary {
  if (!dynamic) return baseline;
  const stableDrivers = baseline.nutritionDrivers;
  const stableMetrics = Array.isArray(stableDrivers?.liveMetrics) ? stableDrivers.liveMetrics : [];
  const dynamicMetrics = Array.isArray(dynamic.liveMetrics) ? dynamic.liveMetrics : [];
  const liveMetrics = [
    ...stableMetrics,
    ...dynamicMetrics,
  ];
  return {
    ...baseline,
    activeInputs: {
      ...(baseline.activeInputs ?? ({} as Summary["activeInputs"])),
      performance: dynamic.performance ?? baseline.activeInputs?.performance,
      pregnancy: dynamic.pregnancy ?? baseline.activeInputs?.pregnancy,
    },
    nutritionDrivers: stableDrivers || liveMetrics.length
      ? {
          medicalConditions: Array.isArray(stableDrivers?.medicalConditions) ? stableDrivers.medicalConditions : [],
          therapeuticInputs: Array.isArray(stableDrivers?.therapeuticInputs) ? stableDrivers.therapeuticInputs : [],
          liveMetrics,
        }
      : null,
    compositeExplanation: dynamic.compositeExplanation ?? baseline.compositeExplanation,
    hydration: dynamic.hydration ?? baseline.hydration,
    professionalUpdates: dynamic.professionalUpdates ?? baseline.professionalUpdates,
  };
}