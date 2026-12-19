import { createHash } from "node:crypto";
import type { ProductCandidate } from "../../../shared/productCandidateContract";
import { normalizeProductEvidence, type ProductEvidenceAdapter } from "./productEvidenceAdapters";
import { createUsdaBrandedAdapter } from "./usdaBrandedAdapter";
import { createOpenFoodFactsSearchAdapter } from "./openFoodFactsSearchAdapter";
import { catalogProviderFetch } from "./catalogProviderFetch";
import { resolveProductMarketCountry } from "../../../shared/regionalConfig";

const normalize = (value: string) => value.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Ignore punctuation/accents, not words identifying a different brand/variant. */
export function matchesOriginalProduct(name: string, candidate: ProductCandidate): boolean {
  const query = normalize(name), brand = normalize(candidate.identity.brand);
  return candidate.identity.match === "exact_variant" && !!brand &&
    ` ${query} `.includes(` ${brand} `) &&
    [candidate.identity.name, `${candidate.identity.brand} ${candidate.identity.name}`]
      .some(value => normalize(value) === query);
}

export function originalProductFingerprint(candidate: ProductCandidate): string {
  return createHash("sha256").update(JSON.stringify({
    identity: candidate.identity, facts: candidate.facts,
  })).digest("hex");
}

/** Original-product facts are assessment evidence only. They must not disappear
 * merely because that product is unsuitable, or become a selectable alternative. */
export async function findOriginalProductEvidence(
  name: string, adapters?: readonly ProductEvidenceAdapter[],
  country: unknown = "US",
): Promise<ProductCandidate | undefined> {
  if (!name.trim() || name.length > 80) return;
  const query = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim();
  const marketCountry = resolveProductMarketCountry(country);
  const providers = adapters ?? [
    ...(marketCountry === "US" ? [
      createUsdaBrandedAdapter(catalogProviderFetch, { broadenRetrieval: true }),
    ] : []),
    ...(marketCountry ? [
      createOpenFoodFactsSearchAdapter(catalogProviderFetch, 1, 25, marketCountry),
    ] : []),
  ];
  const deadline = Date.now() + 12_000;
  let inspected = 0;
  for (const provider of providers) {
    if (Date.now() >= deadline || inspected >= 16) break;
    try {
      const page = await provider.search({ requestedFood: query, purpose: "unknown",
        searchCategories: [{ category: query, preservesPurpose: true, adaptationReasonRequirementIds: [] }],
      }, null, 8);
      for (const reference of page.references.slice(0, 8)) {
        if (Date.now() >= deadline || inspected++ >= 16) break;
        try {
          const candidate = normalizeProductEvidence(await provider.read(reference));
          if (matchesOriginalProduct(name, candidate) &&
              candidate.facts.some(fact => fact.kind === "ingredients" && fact.statement.trim())) return candidate;
        } catch { /* Invalid/unavailable evidence does not identify the original. */ }
      }
    } catch { /* Try the other existing provider without inventing an identity. */ }
  }
}
