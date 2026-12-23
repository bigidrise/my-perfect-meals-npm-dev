import type { UserProtocolEnvelope } from "../protocolEnvelope";
import { normalizeClinicalProtocols } from "../../../shared/clinicalProtocolIdentity";
import { PREGNANCY_CUSTOMER_AVAILABLE } from "../../../shared/pregnancyAvailability";
import { FOOD_INCLUSION_PRIORITY_REGISTRY, type FoodInclusionPriorityId } from "../../../shared/nutritionPriorities";

// Product-only authority switch. Does not change training or meal planning.
export const PERFORMANCE_PRODUCT_GUIDANCE_ENABLED: boolean = false;

export function productConditionGuidance(
  guidance: readonly string[],
): string[] {
  return guidance.filter(block =>
    PERFORMANCE_PRODUCT_GUIDANCE_ENABLED ||
    !/^performance[\s_-]+nutrition\b/i.test(
      block.trim().replace(/^[^\p{L}]+/u, "")
    )
  );
}

/** Presentation projection only. Never scan incidental words in guidance to
 * activate a protocol; older envelopes fall back to exact stored identities. */
export function activeProductProtocols(envelope: UserProtocolEnvelope): Set<string> {
  const ids = envelope.resolvedProtocolIds ??
    normalizeClinicalProtocols([...envelope.medicalHardLimits, ...envelope.medicalOptimization]);
  return new Set([...ids,
    ...(envelope.hasDiabetes ? ["diabetes"] : []),
    ...((envelope.antiInflammatoryAuthorityActive ?? envelope.personalAntiInflammatorySupport) ? ["anti-inflammatory"] : []),
    ...(envelope.thyroidSupport ? ["thyroid-support"] : []),
    ...(envelope.hormoneOptimization ? ["hormone-optimization"] : []),
    ...(envelope.performanceNutrition ? ["performance-nutrition"] : []),
    ...(envelope.alphaGalContext?.active ? ["alpha-gal-syndrome"] : []),
  ].filter(id =>
    (id !== "pregnancy-support" || PREGNANCY_CUSTOMER_AVAILABLE) &&
    (id !== "performance-nutrition" || PERFORMANCE_PRODUCT_GUIDANCE_ENABLED)
  ));
}

export const PRODUCT_PROTOCOL_LABELS: Record<string, string> = {
  glp1: "GLP-1 protocol", cardiac: "Cardiac protocol", renal: "Renal protocol",
  "anti-inflammatory": "Anti-inflammatory protocol", "oncology-support": "Oncology protocol",
  "liver-support": "Liver support", "liver-disease": "Liver support",
  "hormone-optimization": "Hormone optimization", menopause: "Menopause support",
  perimenopause: "Perimenopause support", "metabolic-recovery": "Metabolic Recovery",
  "performance-nutrition": "Performance Nutrition", "competition-prep": "Competition Preparation",
  "alpha-gal-syndrome": "Alpha-gal support", "pregnancy-support": "Pregnancy support",
};

export function selectedProductPriorityLabels(ids: readonly FoodInclusionPriorityId[] = []) {
  return ids.flatMap(id => {
    const entry = FOOD_INCLUSION_PRIORITY_REGISTRY[id];
    return entry?.status === "active" ? [entry.label] : [];
  });
}
