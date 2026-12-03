import { consumerSpanish } from "./consumerJourney";

/** Resolve display attribution only; preserve original authoritative evidence. */
export function productAttributionLabel(
  originLabel: string | null | undefined,
  locale = "en",
): string | null {
  if (typeof originLabel !== "string" || !originLabel.trim()) return null;
  const label = originLabel.trim();
  if (locale.toLowerCase().startsWith("es") &&
      !Object.prototype.hasOwnProperty.call(consumerSpanish, label)) return null;
  return label;
}
