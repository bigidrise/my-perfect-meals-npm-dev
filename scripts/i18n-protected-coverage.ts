/**
 * Platform-wide Protected Translation Coverage & Readiness Report.
 *
 * Usage:
 *   npm run report:protected-i18n
 *
 * Inspects registered protected translation policies and review manifests,
 * reporting coverage by tier, locale, verification role, and Production
 * qualified human-review readiness. Read-only; modifies zero files.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  getProtectedTranslationPolicy,
  listRegisteredProtectedTranslationPolicies,
} from "../shared/protectedTranslationPolicy";
import {
  getawayApprovedTranslations,
  getawayProtectedEnglish,
} from "../shared/getawayProtectedMessages";
import { validateTranslationVerification } from "../server/services/translationVerification";

interface ManifestEntry {
  key: string;
  sourceText: string;
  proposedTranslation: string;
  status: string;
  reviewer: string | null;
  reviewedAt: string | null;
  verification?: {
    tier?: string;
    risk?: string;
    reviewerRole?: string;
    verificationScope?: string;
    productionHumanReviewRequired?: boolean;
  };
}

const manifestPaths = [
  "docs/localization/clinical-review/ask-chef-getaway.es.review.json",
  "docs/localization/clinical-review/getaway-shared-evidence.es.review.json",
  "docs/localization/clinical-review/getaway-availability.es.review.json",
  "docs/localization/clinical-review/getaway-restaurant-safety.es.review.json",
];

const entries: ManifestEntry[] = manifestPaths.flatMap(path =>
  JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8")).entries,
);

const runtimeEs = getawayApprovedTranslations.es ?? {};
const registeredPolicies = listRegisteredProtectedTranslationPolicies();

const summary = {
  totalCatalogKeys: Object.keys(getawayProtectedEnglish).length,
  totalRegisteredPolicies: Object.keys(registeredPolicies).length,
  runtimeActiveEs: Object.keys(runtimeEs).length,
  verifiedValidEs: 0,
  verificationFailures: [] as Array<{ key: string; issues: string[] }>,
  byTier: {
    tier_1_informational_evidence: { total: 0, activeEs: 0, prodHumanReviewPending: 0 },
    tier_2_safety_outcomes_thresholds: { total: 0, activeEs: 0, prodHumanReviewPending: 0 },
    tier_3_care_boundary_legal: { total: 0, activeEs: 0, prodHumanReviewPending: 0 },
  } as Record<string, { total: number; activeEs: number; prodHumanReviewPending: number }>,
};

for (const entry of entries) {
  const key = entry.key as keyof typeof getawayProtectedEnglish;
  const sourceText = getawayProtectedEnglish[key];
  const policy = getProtectedTranslationPolicy(key, sourceText);
  const bucket = summary.byTier[policy.tier];
  bucket.total++;

  const isActive = Object.prototype.hasOwnProperty.call(runtimeEs, key);
  if (isActive) bucket.activeEs++;

  if (entry.verification) {
    const check = validateTranslationVerification({
      messageKey: key,
      locale: "es",
      risk: policy.risk,
      tier: policy.tier,
      policyRegistered: policy.registered,
      sourceText,
      translation: entry.proposedTranslation,
      protectedTokens: policy.protectedTokens,
      glossaryTerms: policy.glossaryTerms,
      record: entry.verification,
    });
    if (check.valid) {
      summary.verifiedValidEs++;
    } else {
      summary.verificationFailures.push({ key, issues: check.issues });
    }
    if (
      policy.productionHumanReviewRequired &&
      entry.verification.reviewerRole !== "clinical_linguistic_reviewer"
    ) {
      bucket.prodHumanReviewPending++;
    }
  } else if (policy.productionHumanReviewRequired) {
    bucket.prodHumanReviewPending++;
  }
}

console.log("=== MPM Protected Translation Coverage Report (es) ===");
console.log(`Catalog keys:          ${summary.totalCatalogKeys}`);
console.log(`Registered policies:   ${summary.totalRegisteredPolicies}`);
console.log(`Runtime active (es):   ${summary.runtimeActiveEs}/${summary.totalCatalogKeys}`);
console.log(`Verified valid (es):   ${summary.verifiedValidEs}/${summary.totalCatalogKeys}`);
console.log(`Verification failures: ${summary.verificationFailures.length}`);
console.log("\nBreakdown by Tier:");
for (const [tier, stats] of Object.entries(summary.byTier)) {
  console.log(
    `  - ${tier}: active ${stats.activeEs}/${stats.total} | Production human review pending: ${stats.prodHumanReviewPending}`,
  );
}

if (summary.verificationFailures.length > 0) {
  console.error("\nVerification failures detected:");
  for (const f of summary.verificationFailures) {
    console.error(`  - ${f.key}: ${f.issues.join(", ")}`);
  }
  process.exit(1);
}
