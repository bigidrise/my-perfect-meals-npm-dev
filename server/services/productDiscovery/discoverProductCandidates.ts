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
    duplicates: number; knownConflicts: number; verificationRejected: number;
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
  onSubjectResolved?: (milliseconds: number) => void;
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
      knownConflicts: 0, verificationRejected: 0, providers: {} },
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
  let pages = 0;
  outer: for (const adapter of input.adapters) {
    const metrics = result.diagnostics.providers[adapter.source] = { pages: 0, references: 0, retrieved: 0, failures: 0 };
    let cursor: string | null = null;
    const visitedCursors = new Set<string>();
    do {
      if (pages >= maxPages || result.inspectedCount >= maxCandidates ||
          (input.maxEvaluatedCandidates !== undefined &&
            result.evaluatedCandidates.length >= input.maxEvaluatedCandidates) ||
          result.qualified.length >= targetCount) break outer;
      if (cursor !== null) {
        if (visitedCursors.has(cursor)) throw new Error("Evidence provider repeated its pagination cursor.");
        visitedCursors.add(cursor);
      }
      let page;
      try {
        page = await adapter.search(input.intent, cursor, Math.min(
          maxCandidates - result.inspectedCount, 25,
        ));
      } catch (error) {
        metrics.failures++;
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
              result.evaluatedCandidates.length >= input.maxEvaluatedCandidates)) break outer;
        if (reference.source !== adapter.source || !reference.sourceRecordId.trim()) {
          throw new Error("Evidence provider returned a mismatched source reference.");
        }
        result.inspectedCount++;
        let record;
        try {
          record = await adapter.read(reference);
        } catch (error) {
          metrics.failures++;
          result.sourceFailures.push({
            source: adapter.source, sourceRecordId: reference.sourceRecordId,
            reason: "Exact source product record could not be retrieved.",
            kind: catalogFailureKind(error), stage: "exact",
          });
          continue;
        }
        metrics.retrieved++;
        result.diagnostics.retrieved++;
        if (record.source !== reference.source || record.sourceRecordId !== reference.sourceRecordId) {
          throw new Error("Evidence provider returned a different source record.");
        }
        let candidate: ProductCandidate;
        try {
          candidate = normalizeProductEvidence(record);
        } catch (error) {
          if (!(error instanceof InvalidProductNutritionError)) throw error;
          result.diagnostics.verificationRejected++;
          result.sourceFailures.push({ source: adapter.source, stage: "exact",
            kind: "invalid_response", reason: error.message });
          continue;
        }
        if (input.acceptCandidate && !input.acceptCandidate(candidate)) { result.diagnostics.relevanceExcluded++; continue; }
        // Never combine facts from separate source versions or conflicting
        // variants merely because the barcode or display name is similar.
        const signature = productCandidateSignature(candidate);
        if (seen.has(signature)) { result.diagnostics.duplicates++; continue; }
        seen.add(signature);
        const conflict = input.knownConflict?.(candidate, subject);
        if (conflict) {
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
              result.diagnostics.verificationRejected++;
              result.sourceFailures.push({ source: adapter.source, stage: "enrichment",
                kind: "invalid_response", reason: error.message });
              continue; // Invalid exact nutrition must never fall back to a valid search snapshot.
            }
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
          if (step.result !== "unavailable" || !step.failureKind) continue;
          metrics.failures++;
          result.sourceFailures.push({
            source: step.source, stage: "enrichment", kind: step.failureKind,
            reason: "Exact product research failed; catalog facts were retained.",
          });
        }
        const enrichedConflict = input.knownConflict?.(candidate, subject);
        if (enrichedConflict) {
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
  }
  result.status = result.qualified.length >= targetCount ? "complete" : "search_exhausted";
  return result;
}