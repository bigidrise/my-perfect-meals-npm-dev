export type ProductDiscoveryDiagnosticReason =
  | "provider_started"
  | "provider_search_failed"
  | "provider_exhausted"
  | "candidate_retrieved"
  | "candidate_read_failed"
  | "invalid_nutrition"
  | "relevance_excluded"
  | "duplicate_candidate"
  | "known_conflict"
  | "enrichment_failed"
  | "identity_mismatch"
  | "verification_required"
  | "policy_rejected"
  | "candidate_qualified"
  | "budget_exhausted"
  | "page_budget_exhausted"
  | "candidate_budget_exhausted"
  | "evaluation_budget_exhausted"
  | "target_reached";

export interface ProductDiscoveryDiagnosticEvent {
  provider: string;
  reason: ProductDiscoveryDiagnosticReason;
  candidateOrdinal?: number;
  sourceRecordId?: string;
}

export type ProductDiscoveryDiagnosticSink = (
  event: ProductDiscoveryDiagnosticEvent
) => void;

export function createProductDiscoveryDiagnosticCollector(
  maxEvents = 500
) {
  const events: ProductDiscoveryDiagnosticEvent[] = [];
  const limit = Number.isFinite(maxEvents)
    ? Math.max(0, Math.min(1000, Math.floor(maxEvents)))
    : 500;
  let dropped = 0;

  const record: ProductDiscoveryDiagnosticSink = (event) => {
    if (events.length >= limit) {
      dropped++;
      return;
    }

    events.push({
      provider: event.provider,
      reason: event.reason,
      ...((event.provider === "open_food_facts" || event.provider === "usda_branded") && typeof event.sourceRecordId === "string" && /^[0-9]{1,14}$/.test(event.sourceRecordId) ? { sourceRecordId: event.sourceRecordId } : {}),
      ...(event.candidateOrdinal !== undefined
        ? { candidateOrdinal: event.candidateOrdinal }
        : {}),
    });
  };

  return {
    record,
    snapshot: () => ({
      events: events.map((event) => ({ ...event })),
      dropped,
    }),
  };
}

export function productDiscoveryDiagnosticsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "development" && !env.REPLIT_DEPLOYMENT && env.MPM_PRODUCT_DISCOVERY_DIAGNOSTICS === "1";
}
