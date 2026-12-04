import type {
  ProductCandidate,
  ProductEligibilityDecision,
  ProductHardRequirement,
  ProductRuleAssessment,
  ProductSearchIntent,
} from "../../../shared/productCandidateContract";
import {
  evaluateProductCandidate,
  isWellFormedProductSearchIntent,
  productCandidateSignature,
} from "./evaluateProductCandidate";
import {
  canonicalGtin,
  normalizeProductEvidence,
  type ProductEvidenceAdapter,
} from "./productEvidenceAdapters";
import { InvalidProductNutritionError } from "../../../shared/productNutritionIntegrity";
import { catalogFailureKind, type CatalogFailureKind } from "./catalogProviderFetch";
import {
  resolveProductRulePolicy,
  type ProductRuleEvidenceRegistry,
  type UnresolvedProductRule,
} from "./ruleEvidenceRegistry";
import {
  resolveProductSubjectAuthority,
  type ProductSubjectRequest,
  type ProductSubjectSnapshot,
  type ProductSubjectSources,
} from "./subjectAuthority";

import type { ProductDiscoveryDiagnosticSink } from "./productDiscoveryDiagnostics";
import { boundedPreviousProductKeys } from "../../../shared/productRefresh";

export interface ProductRuleAssessor {
  /** Only a trusted server validator may make a claim; no AI proofs. */
  assess(input: {
    candidate: ProductCandidate;
    requirement: ProductHardRequirement;
    subjectId: string;
  }): Promise<Pick<ProductRuleAssessment, "outcome" | "factIds" | "reason">>;
}

/** Safe default until governed rule-specific validators exist. */
export const unimplementedProductAssessor: ProductRuleAssessor = {
  async assess() {
    return {
      outcome: "unknown", factIds: [],
      reason: "A trusted product-specific validator is not installed.",
    };
  },
};

export interface ProductDiscoveryResult {
  status: "authority_unresolved" | "complete" | "search_exhausted";
  unresolved: UnresolvedProductRule[];
  qualified: ProductEligibilityDecision[];
  needsVerification: ProductEligibilityDecision[];
  /** Internal evidence-bound records; never expose a catalog match as a recommendation. */
  evaluatedCandidates: { candidate: ProductCandidate; decision: ProductEligibilityDecision }[];
  rejectedCount: number;
  inspectedCount: number;
  sourceFailures: { source: string; sourceRecordId?: string; reason: string; kind?: CatalogFailureKind; stage?: "search" | "exact" | "enrichment" }[];
  diagnostics: {
    references: number; retrieved: number; exactIdentitiesVerified: number; relevanceExcluded: number;
    duplicates: number; knownConflicts: number; verificationRejected: number; refreshExcluded: number;
    providers: Record<string, { pages: number; references: number; retrieved: number; failures: number }>;
  };
  successfulSearchPages: number;
  knownConflicts: { productKey: string; reason: string }[];
  subject?: ProductSubjectSnapshot;
}

export async function discoverProductCandidates(input: {
  subject: ProductSubjectRequest;
  intent: ProductSearchIntent;
  sources: ProductSubjectSources;
  registry: ProductRuleEvidenceRegistry;
  adapters: readonly ProductEvidenceAdapter[];
  assessor?: ProductRuleAssessor;
  /** Development catalog-lead mode: search despite unresolved policy, but never qualify. */
  allowUnresolvedLeads?: boolean;
  /** Existing deterministic safety screen may reject known conflicts, never assert a pass. */
  knownConflict?: (candidate: ProductCandidate, subject: Awaited<ReturnType<typeof resolveProductSubjectAuthority>>) => string | null;
  /** Development presentation gate may downgrade an otherwise eligible lead, never upgrade one. */
  minimumEvidence?: (candidate: ProductCandidate) => string | null;
  evaluatedAt: string;
  /** Live exact-record reads occur after the initial policy snapshot. */
  useCurrentEvaluationTime?: boolean;
  maxCandidates: number;
  maxPages: number;
  targetCount: number;
  /** Limit expensive enrichment to candidates actually presented after known conflicts. */
  maxEvaluatedCandidates?: number;
  /** Additional source-lead relevance filter; cannot establish eligibility. */
  acceptCandidate?: (candidate: ProductCandidate) => boolean;
  /** Request-scoped presentation exclusions; never eligibility evidence. */
  previousProductKeys?: readonly string[];
  onSubjectResolved?: (milliseconds: number) => void;
  diagnosticSink?: ProductDiscoveryDiagnosticSink;
}): Promise<ProductDiscoveryResult> {
  const { maxCandidates, maxPages, targetCount } = input;
  if (![maxCandidates, maxPages, targetCount].every((value) =>
    Number.isInteger(value) && value > 0) ||
    maxCandidates > 100 || maxPages > 20 || targetCount > maxCandidates ||
    !input.adapters.length || new Set(input.adapters.map((adapter) => adapter.source)).size !== input.adapters.length) {
    throw new Error("Product discovery requires distinct providers and bounded positive search limits.");
  }
  const subjectStarted = performance.now();
  const subject = await resolveProductSubjectAuthority(input.subject, input.sources);
  input.onSubjectResolved?.(performance.now() - subjectStarted);
  const policy = resolveProductRulePolicy(subject, input.registry, input.evaluatedAt);
  const result: ProductDiscoveryResult = {
    status: "authority_unresolved",
    unresolved: policy.unresolved,
    qualified: [],
    needsVerification: [],
    evaluatedCandidates: [],
    rejectedCount: 0,
    inspectedCount: 0,
    sourceFailures: [],
    diagnostics: { references: 0, retrieved: 0, exactIdentitiesVerified: 0, relevanceExcluded: 0, duplicates: 0,
      knownConflicts: 0, verificationRejected: 0, refreshExcluded: 0, providers: {} },
    successfulSearchPages: 0,
    knownConflicts: [],
    subject,
  };
  // Never search as if an unresolved subject or hard policy were unrestricted.
  if ((!policy.context.resolved || policy.context.policyStatus !== "resolved") &&
      (!input.allowUnresolvedLeads || !policy.context.resolved)) return result;
  if (!isWellFormedProductSearchIntent(input.intent, policy.context.activeHardRestrictionIds)) {
    throw new Error("Product search intent does not preserve the requested purpose.");
  }
  const assessor = input.assessor ?? unimplementedProductAssessor;
  const seen = new Set<string>();
  const previousProductKeys = new Set(
    boundedPreviousProductKeys(input.previousProductKeys),
  );

  // Commercial identity exclusions are request-local presentation rules.
  // Never use them to merge evidence or establish product eligibility.
  const commercialIdentity = (market?: string, barcode?: string): string | null => {
    const normalizedMarket = market?.trim().toUpperCase();
    const gtin = barcode ? canonicalGtin(barcode) : null;
    if (!normalizedMarket || normalizedMarket === "UNKNOWN-MARKET" || !gtin) return null;
    return JSON.stringify([normalizedMarket, gtin]);
  };

  const previousCommercialIdentities = new Set<string>();
  for (const key of previousProductKeys) {
    try {
      const parts = key.split(":").map(part => decodeURIComponent(part));
      if (parts.length !== 6 ||
          !["usda_branded", "open_food_facts", "manufacturer", "current_package_label"].includes(parts[0])) continue;
      const identity = commercialIdentity(parts[2], parts[3]);
      if (identity) previousCommercialIdentities.add(identity);
    } catch {
      // Malformed client keys cannot establish a commercial identity.
    }
  }

  const previouslyDisplayed = (candidate: ProductCandidate): boolean => {
    if (previousProductKeys.has(candidate.identity.key)) return true;
    const identity = commercialIdentity(candidate.identity.market, candidate.identity.barcode);
    return identity !== null && previousCommercialIdentities.has(identity);
  };
  const emitDiagnostic: ProductDiscoveryDiagnosticSink = (event) => {
    try {
      input.diagnosticSink?.(event);
    } catch {
      // Diagnostics must never interrupt product discovery.
    }
  };
  let pages = 0;
  let lastSearchedProvider: string | undefined;
  outer: for (const adapter of input.adapters) {
    const metrics = result.diagnostics.providers[adapter.source] = { pages: 0, references: 0, retrieved: 0, failures: 0 };
    let cursor: string | null = null;
    const visitedCursors = new Set<string>();
    do {
      if (pages >= maxPages || result.inspectedCount >= maxCandidates ||
          (input.maxEvaluatedCandidates !== undefined &&
            result.evaluatedCandidates.length >= input.maxEvaluatedCandidates) ||
          result.qualified.length >= targetCount) { emitDiagnostic({ provider: lastSearchedProvider ?? adapter.source, reason: result.qualified.length >= targetCount ? "target_reached" : result.inspectedCount >= maxCandidates ? "candidate_budget_exhausted" : input.maxEvaluatedCandidates !== undefined && result.evaluatedCandidates.length >= input.maxEvaluatedCandidates ? "evaluation_budget_exhausted" : "page_budget_exhausted" }); break outer; }
      if (cursor !== null) {
        if (visitedCursors.has(cursor)) throw new Error("Evidence provider repeated its pagination cursor.");
        visitedCursors.add(cursor);
      }
      if (metrics.pages === 0) emitDiagnostic({ provider: adapter.source, reason: "provider_started" });
      lastSearchedProvider = adapter.source;
      let page;
      try {
        page = await adapter.search(input.intent, cursor, Math.min(
          maxCandidates - result.inspectedCount, 25,
        ));
      } catch (error) {
        metrics.failures++;
        emitDiagnostic({ provider: adapter.source, reason: "provider_search_failed" });
        result.sourceFailures.push({
          source: adapter.source, reason: "Product source search was unavailable.",
          kind: catalogFailureKind(error), stage: "search",
        });
        break;
      }
      pages++;
      result.successfulSearchPages++;
      metrics.pages++;
      metrics.references += page.references.length;
      result.diagnostics.references += page.references.length;
      if (page.references.length > 25) throw new Error("Evidence provider exceeded the requested page size.");
      for (const reference of page.references) {
        if (result.inspectedCount >= maxCandidates || result.qualified.length >= targetCount ||
            (input.maxEvaluatedCandidates !== undefined &&
              result.evaluatedCandidates.length >= input.maxEvaluatedCandidates)) { emitDiagnostic({ provider: adapter.source, reason: result.qualified.length >= targetCount ? "target_reached" : result.inspectedCount >= maxCandidates ? "candidate_budget_exhausted" : input.maxEvaluatedCandidates !== undefined && result.evaluatedCandidates.length >= input.maxEvaluatedCandidates ? "evaluation_budget_exhausted" : "page_budget_exhausted" }); break outer; }
        if (reference.source !== adapter.source || !reference.sourceRecordId.trim()) {
          throw new Error("Evidence provider returned a mismatched source reference.");
        }
        result.inspectedCount++;
        const candidateOrdinal = result.inspectedCount;
        let record;
        try {
          record = await adapter.read(reference);
        } catch (error) {
          metrics.failures++;
          emitDiagnostic({ provider: adapter.source, reason: "candidate_read_failed", candidateOrdinal, sourceRecordId: /^(open_food_facts|usda_branded)$/.test(adapter.source) && /^[0-9]{1,14}$/.test(reference.sourceRecordId) ? reference.sourceRecordId : undefined });
          result.sourceFailures.push({
            source: adapter.source, sourceRecordId: reference.sourceRecordId,
            reason: "Exact source product record could not be retrieved.",
            kind: catalogFailureKind(error), stage: "exact",
          });
          continue;
        }
        metrics.retrieved++;
        emitDiagnostic({ provider: adapter.source, reason: "candidate_retrieved", candidateOrdinal, sourceRecordId: /^(open_food_facts|usda_branded)$/.test(adapter.source) && /^[0-9]{1,14}$/.test(reference.sourceRecordId) ? reference.sourceRecordId : undefined });
        result.diagnostics.retrieved++;
        if (record.source !== reference.source || record.sourceRecordId !== reference.sourceRecordId) {
          throw new Error("Evidence provider returned a different source record.");
        }
        let candidate: ProductCandidate;
        try {
          candidate = normalizeProductEvidence(record);
        } catch (error) {
          if (!(error instanceof InvalidProductNutritionError)) throw error;
          emitDiagnostic({ provider: adapter.source, reason: "invalid_nutrition", candidateOrdinal });
          result.diagnostics.verificationRejected++;
          result.sourceFailures.push({ source: adapter.source, stage: "exact",
            kind: "invalid_response", reason: error.message });
          continue;
        }
        if (input.acceptCandidate && !input.acceptCandidate(candidate)) { result.diagnostics.relevanceExcluded++; emitDiagnostic({ provider: adapter.source, reason: "relevance_excluded", candidateOrdinal }); continue; }
        if (previouslyDisplayed(candidate)) {
          result.diagnostics.refreshExcluded++;
          continue;
        }
        // Never combine facts from separate source versions or conflicting
        // variants merely because the barcode or display name is similar.
        const signature = productCandidateSignature(candidate);
        if (seen.has(signature)) { result.diagnostics.duplicates++; emitDiagnostic({ provider: adapter.source, reason: "duplicate_candidate", candidateOrdinal }); continue; }
        seen.add(signature);
        const conflict = input.knownConflict?.(candidate, subject);
        if (conflict) {
          emitDiagnostic({ provider: adapter.source, reason: "known_conflict", candidateOrdinal });
          result.rejectedCount++;
          result.diagnostics.knownConflicts++;
          result.knownConflicts.push({ productKey: candidate.identity.key, reason: conflict });
          continue;
        }
        if (adapter.enrich) {
          try {
            const enriched = await adapter.enrich(reference, record);
            if (enriched.source !== reference.source ||
                enriched.sourceRecordId !== reference.sourceRecordId ||
                enriched.barcode !== record.barcode ||
                enriched.market !== record.market) {
              throw new Error("Enrichment changed product identity.");
            }
            record = enriched;
            candidate = normalizeProductEvidence(record);
          } catch (error) {
            if (error instanceof InvalidProductNutritionError) {
              emitDiagnostic({ provider: adapter.source, reason: "invalid_nutrition", candidateOrdinal });
              result.diagnostics.verificationRejected++;
              result.sourceFailures.push({ source: adapter.source, stage: "enrichment",
                kind: "invalid_response", reason: error.message });
              continue; // Invalid exact nutrition must never fall back to a valid search snapshot.
            }
            emitDiagnostic({ provider: adapter.source, reason: "enrichment_failed", candidateOrdinal });
            metrics.failures++;
            result.sourceFailures.push({
              source: adapter.source, sourceRecordId: reference.sourceRecordId,
              reason: "Exact product research failed; catalog facts were retained.",
              kind: catalogFailureKind(error), stage: "enrichment",
            });
          }
        }
        if (record.identityObservedAt && record.research?.some(step =>
          step.result === "matched" && (step.phase === "detail" || step.phase === "barcode_lookup"))) {
          result.diagnostics.exactIdentitiesVerified++;
        }
        for (const step of record.research ?? []) {
          if (step.result === "identity_mismatch") emitDiagnostic({ provider: step.source, reason: "identity_mismatch", candidateOrdinal });
          if (step.result === "unavailable") emitDiagnostic({ provider: step.source, reason: "enrichment_failed", candidateOrdinal });
          if (step.result !== "unavailable" || !step.failureKind) continue;
          metrics.failures++;
          result.sourceFailures.push({
            source: step.source, stage: "enrichment", kind: step.failureKind,
            reason: "Exact product research failed; catalog facts were retained.",
          });
        }
        // Exact-record enrichment must not invalidate the original
        // culinary relevance decision.
        if (adapter.enrich && input.acceptCandidate && !input.acceptCandidate(candidate)) {
          result.diagnostics.relevanceExcluded++;
          emitDiagnostic({ provider: adapter.source, reason: "relevance_excluded", candidateOrdinal });
          continue;
        }
        if (previouslyDisplayed(candidate)) {
          result.diagnostics.refreshExcluded++;
          continue;
        }
        const enrichedConflict = input.knownConflict?.(candidate, subject);
        if (enrichedConflict) {
          emitDiagnostic({ provider: adapter.source, reason: "known_conflict", candidateOrdinal });
          result.rejectedCount++;
          result.diagnostics.knownConflicts++;
          result.knownConflicts.push({ productKey: candidate.identity.key, reason: enrichedConflict });
          continue;
        }
        const enrichedSignature = productCandidateSignature(candidate);
        const assessments: ProductRuleAssessment[] = [];
        for (const requirement of policy.context.hardRequirements) {
          const assessment = await assessor.assess({
            candidate, requirement, subjectId: subject.subjectId,
          });
          assessments.push({
            ...assessment,
            requirementId: requirement.id,
            subjectId: subject.subjectId,
            contextFingerprint: policy.context.contextFingerprint,
            policyVersion: policy.context.policyVersion,
            candidateSignature: enrichedSignature,
          });
        }
        let decision = evaluateProductCandidate(candidate, input.useCurrentEvaluationTime
          ? { ...policy.context, evaluatedAt: new Date().toISOString() }
          : policy.context, assessments);
        if (decision.status === "eligible" && input.minimumEvidence) {
          const missing = input.minimumEvidence(candidate);
          if (missing) decision = {
            ...decision,
            status: "needs_verification",
            presentation: "check_the_label",
            reasons: [{ code: "evidence_missing", detail: missing }],
            ranking: [],
            continueDiscovery: true,
          };
        }
        result.evaluatedCandidates.push({ candidate, decision });
        emitDiagnostic({ provider: adapter.source, candidateOrdinal, reason: decision.status === "eligible" ? "candidate_qualified" : decision.status === "needs_verification" ? "verification_required" : "policy_rejected" });
        if (decision.status === "eligible") result.qualified.push(decision);
        else if (decision.status === "needs_verification") result.needsVerification.push(decision);
        else {
          result.rejectedCount++;
          if (decision.reasons.some(reason => reason.code === "hard_conflict")) result.diagnostics.knownConflicts++;
          else result.diagnostics.verificationRejected++;
        }
      }
      cursor = page.nextCursor;
    } while (cursor !== null);
    if (cursor === null && result.qualified.length >= targetCount && adapter === input.adapters[input.adapters.length - 1]) {
      emitDiagnostic({ provider: adapter.source, reason: result.qualified.length >= targetCount ? "target_reached" : result.inspectedCount >= maxCandidates ? "candidate_budget_exhausted" : input.maxEvaluatedCandidates !== undefined && result.evaluatedCandidates.length >= input.maxEvaluatedCandidates ? "evaluation_budget_exhausted" : "page_budget_exhausted" });
    }
    if (cursor === null && metrics.pages > 0 && !result.sourceFailures.some(failure => failure.source === adapter.source && failure.stage === "search")) emitDiagnostic({ provider: adapter.source, reason: "provider_exhausted" });
  }
  result.status = result.qualified.length >= targetCount ? "complete" : "search_exhausted";
  return result;
}