import type { UserProtocolEnvelope } from "../protocolEnvelope";
import type { ProductBenefitOrigin } from "../../../shared/productNutritionalBenefits";
import { activeProductProtocols, PRODUCT_PROTOCOL_LABELS } from "./productAnalysisContext";

/** Identify the existing block's own header, AND require resolved activation.
 * Incidental references in another protocol's advice never create attribution.
 */
export function productGuidanceOrigins(guidance: string, envelope: UserProtocolEnvelope): ProductBenefitOrigin[] {
  const heading = guidance.trim().split("\n")[0].replace(/^[^\p{L}]+/u, "").toLowerCase();
  const headers: [RegExp, string][] = [
    [/^cardiac\b/, "cardiac"], [/^anti[- ]inflammatory\b/, "anti-inflammatory"],
    [/^(?:renal|kidney)\b/, "renal"], [/^glp[- ]?1\b/, "glp1"],
    [/^diabet(?:es|ic)\b/, "diabetes"], [/^metabolic recovery\b/, "metabolic-recovery"],
    [/^performance nutrition\b/, "performance-nutrition"],
    [/^hormone optimization\b/, "hormone-optimization"], [/^oncology\b/, "oncology-support"],
    [/^liver\b/, "liver-support"], [/^menopause\b/, "menopause"],
    [/^perimenopause\b/, "perimenopause"],
  ];
  const active = activeProductProtocols(envelope);
  const id = headers.find(([pattern, id]) => pattern.test(heading) && active.has(id))?.[1];
  const label = id === "diabetes" ? "Diabetes Support"
    : id && Object.prototype.hasOwnProperty.call(PRODUCT_PROTOCOL_LABELS, id)
      ? PRODUCT_PROTOCOL_LABELS[id]
      : undefined;
  return id && label ? [{ kind: "protocol", id, label }] : [];
}
