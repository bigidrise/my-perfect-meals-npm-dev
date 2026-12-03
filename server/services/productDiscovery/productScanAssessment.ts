import type { IngredientScanResult, ScanScoreCards } from "../ingredientScanService";
import type { UserProtocolEnvelope } from "../protocolEnvelope";
import { activeProductProtocols } from "./productAnalysisContext";
import { UnsupportedProductMedicalClaim } from "../productMedicalClaimPolicy";

/** Reject newly generated claims of active protocols, not general education.
 * Uses existing resolved identities; never activates or changes a protocol.
 */
export function assertAuthorizedProductContext(value: unknown, envelope: UserProtocolEnvelope | null) {
  if (!envelope) return;
  const active = activeProductProtocols(envelope);
  const protocols: [string, string][] = [
    ["hormone-optimization", "hormone optimization"],
    ["anti-inflammatory", "anti[ -]inflammatory (?:support|protocol|diet)"],
    ["cardiac", "cardiac (?:support|protocol)"],
    ["renal", "renal (?:support|protocol)"],
    ["metabolic-recovery", "metabolic recovery"],
    ["performance-nutrition", "performance nutrition"],
  ];
  const inspect = (node: unknown): void => {
    if (typeof node === "string") {
      for (const [id, name] of protocols) {
        if (!active.has(id) && new RegExp(`\\byour (?:active |current )?${name}\\b`, "i").test(node))
          throw new UnsupportedProductMedicalClaim();
      }
    } else if (Array.isArray(node)) node.forEach(inspect);
    else if (node && typeof node === "object") Object.values(node).forEach(inspect);
  };
  inspect(value);
}

export function conciseGradeReason(reason: unknown, summary: string): string {
  const value = typeof reason === "string" && reason.trim() ? reason.trim() : summary.trim();
  // Preserve decimal measurements when taking the first sentence.
  return value.split(/(?<=[.!?])\s+(?=[A-Z])/)[0].slice(0, 280);
}

/** Educational cards are not package/household medical clearance. Missing
 * model reasons get distinct factual checks rather than four repeated warnings.
 */
export function educationalScanCards(
  result: IngredientScanResult, envelope: UserProtocolEnvelope | null, conflict: boolean, useModelReasons = true,
): ScanScoreCards {
  const defaults: ScanScoreCards = {
    kids: { verdict: "neutral", reason: "Compare added sugar and portion size; children's needs vary." },
    adults: { verdict: "neutral", reason: "Compare sodium, fiber and protein on the same serving basis." },
    diet: { verdict: conflict ? "thumbsDown" : "neutral", reason: conflict
      ? "A known conflict with your food requirements was found."
      : envelope?.dietaryIdentity?.length
        ? "Check the complete ingredient declaration against your saved dietary requirements."
        : "No specific dietary pattern is recorded; package ingredients still need review." },
    fitnessGoal: { verdict: "neutral", reason: envelope?.goalType === "lose"
      ? "Consider energy and portion size within your weight-loss goal."
      : envelope?.goalType === "gain"
        ? "Consider protein and energy within your muscle-gain goal."
        : envelope?.goalType === "maintain"
          ? "Consider portions and meal balance within your maintenance goal."
          : "A nutritional goal is needed for an individual goal assessment." },
  };
  for (const key of Object.keys(defaults) as (keyof ScanScoreCards)[]) {
    const card = result.scoreCards?.[key];
    const blanketClearance = /\b(?:safe for|suitable for all|allergen.free|medically approved|fully compatible)\b/i;
    if (useModelReasons && card?.reason?.trim() && !/compatibility has not been confirmed/i.test(card.reason) &&
        !blanketClearance.test(card.reason) && ["thumbsUp", "thumbsDown", "neutral"].includes(card.verdict))
      defaults[key] = { ...card };
  }
  if (conflict) defaults.diet = {
    verdict: "thumbsDown", reason: "A known conflict with your food requirements was found.",
  };
  return defaults;
}
