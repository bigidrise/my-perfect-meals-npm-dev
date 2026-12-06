import type { ShoppingDiscoveryOutcome } from "../../../shared/shoppingDiscoveryOutcome";
export type { ShoppingDiscoveryOutcome } from "../../../shared/shoppingDiscoveryOutcome";

/** Public status uses stage evidence, not HTTP 200 or a search-page count alone. */
export function shoppingDiscoveryOutcome(input: {
  eligible: number; reviewOnly: number; searched: number; rejected: number;
  catalogSearchAvailable: boolean;
  providerFailures?: readonly { kind?: string; stage?: string }[];
  discoveryDiagnostics?: {
    references: number;
    retrieved: number;
    knownConflicts?: number;
    refreshExcluded?: number;
  };
}): ShoppingDiscoveryOutcome {
  if (input.eligible) return "eligible";
  if (input.reviewOnly) return "review_only";
  const failures = input.providerFailures ?? [];
  const transportFailure = failures.some(f => ["timeout", "rate_limited", "unavailable", "invalid_response"].includes(f.kind ?? ""));
  if ((transportFailure && !input.discoveryDiagnostics?.retrieved) ||
      (!input.catalogSearchAvailable && !input.discoveryDiagnostics?.references)) {
    return failures.some(f => f.kind === "timeout") ? "provider_timeout" : "provider_unavailable";
  }
  if ((input.discoveryDiagnostics?.knownConflicts ?? input.rejected) > 0) return "profile_excluded";
  const diagnostics = input.discoveryDiagnostics;
  if (input.catalogSearchAvailable &&
      failures.length === 0 &&
      diagnostics &&
      (diagnostics.refreshExcluded ?? 0) > 0 &&
      diagnostics.refreshExcluded === diagnostics.retrieved &&
      diagnostics.retrieved === diagnostics.references) {
    return "no_additional_options";
  }
  if (input.searched || input.discoveryDiagnostics?.references) return "verification_failed";
  return "no_matches";
}

export const shoppingDiscoveryNotice: Record<ShoppingDiscoveryOutcome, string> = {
  eligible: "",
  review_only: "",
  provider_timeout: "The product catalog timed out. Please try again. Your ingredient and saved choice are unchanged.",
  provider_unavailable: "The product catalog is temporarily unavailable. Your ingredient and saved choice are unchanged.",
  no_matches: "No matching catalog products were found. Your ingredient and saved choice are unchanged.",
  no_additional_options: "No additional product options were found. Your ingredient and saved choice are unchanged.",
  verification_failed: "Catalog products were found, but their identity or required product details could not be verified. Your ingredient and saved choice are unchanged.",
  profile_excluded: "Catalog products were excluded by the current requirements. Your ingredient and saved choice are unchanged.",
};
