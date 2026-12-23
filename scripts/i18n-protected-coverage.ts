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
import {
  pregnancyApprovedTranslations,
  pregnancyProtectedEnglish,
} from "../shared/pregnancyProtectedMessages";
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

const englishCatalog: Readonly<Record<string, string>> = {
  ...getawayProtectedEnglish,
  ...pregnancyProtectedEnglish,
};

const manifestPaths = [
  "docs/localization/clinical-review/ask-chef-getaway.es.review.json",
  "docs/localization/clinical-review/getaway-shared-evidence.es.review.json",
  "docs/localization/clinical-review/getaway-availability.es.review.json",
  "docs/localization/clinical-review/getaway-restaurant-safety.es.review.json",
  "docs/localization/clinical-review/pregnancy.es.review.json",
];

const entries: ManifestEntry[] = manifestPaths.flatMap(path =>
  JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8")).entries,
);

const runtimeEs = {
  ...(getawayApprovedTranslations.es ?? {}),
  ...(pregnancyApprovedTranslations.es ?? {}),
};
const registeredPolicies = listRegisteredProtectedTranslationPolicies();

const summary = {
  totalCatalogKeys: Object.keys(englishCatalog).length,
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

const seenKeys = new Set<string>();

for (const entry of entries) {
  const key = entry.key;
  const sourceText = englishCatalog[key];

  if (seenKeys.has(key)) {
    summary.verificationFailures.push({
      key,
      issues: ["duplicate_manifest_entry"],
    });
    continue;
  }

  seenKeys.add(key);

  if (
    typeof sourceText !== "string" ||
    !registeredPolicies[key] ||
    registeredPolicies[key].sourceText !== sourceText ||
    entry.sourceText !== sourceText
  ) {
    summary.verificationFailures.push({
      key,
      issues: ["missing_policy_or_source_mismatch"],
    });
    continue;
  }
  const policy = getProtectedTranslationPolicy(key, sourceText);
  const bucket = summary.byTier[policy.tier];
  bucket.total++;

  const isActive = Object.prototype.hasOwnProperty.call(runtimeEs, key);
  if (isActive) bucket.activeEs++;

  if (isActive) {
    const runtime = (
      runtimeEs as Readonly<Record<string, {
        sourceText: string;
        translation: string;
        reviewer: string;
        reviewedAt: string;
      }>>
    )[key];

    const issues: string[] = [];

    if (entry.status !== "approved") {
      issues.push("active_translation_not_approved");
    }

    if (!entry.verification) {
      issues.push("active_translation_missing_verification");
    }

    if (runtime.sourceText !== sourceText) {
      issues.push("runtime_source_mismatch");
    }

    if (runtime.translation !== entry.proposedTranslation) {
      issues.push("runtime_translation_mismatch");
    }

    if (
      runtime.reviewer !== entry.reviewer ||
      runtime.reviewedAt !== entry.reviewedAt
    ) {
      issues.push("runtime_review_metadata_mismatch");
    }

    if (issues.length > 0) {
      summary.verificationFailures.push({ key, issues });
    }
  }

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

for (const key of Object.keys(runtimeEs)) {
  if (
    !Object.prototype.hasOwnProperty.call(englishCatalog, key) ||
    !seenKeys.has(key)
  ) {
    summary.verificationFailures.push({
      key,
      issues: ["runtime_translation_without_catalog_or_manifest"],
    });
  }
}

for (const key of Object.keys(englishCatalog)) {
  if (!seenKeys.has(key)) {
    summary.verificationFailures.push({
      key,
      issues: ["missing_manifest_entry"],
    });
  }
}

console.log("=== MPM Protected Translation Coverage Report (es) ===");
console.log(`Manifest candidates:   ${entries.length}`);
console.log(`Pending candidates:    ${entries.filter(e => e.status === "pending").length}`);
console.log(`Catalog keys:          ${summary.totalCatalogKeys}`);
console.log(`Registered policies:   ${summary.totalRegisteredPolicies}`);
console.log(`Runtime active (es):   ${summary.runtimeActiveEs}/${summary.totalCatalogKeys}`);
console.log(`Verified valid (es):   ${summary.verifiedValidEs}/${summary.totalCatalogKeys}`);
console.log(`Verification failures: ${summary.verificationFailures.length}`);
const registeredKeys = Object.keys(registeredPolicies);
const catalogKeys = new Set(Object.keys(englishCatalog));
const uncatalogedKeys = registeredKeys.filter(
  key => !catalogKeys.has(key),
);

console.log("\nPlatform Registration Coverage:");
console.log(`Registered policy inventory: ${registeredKeys.length}`);
console.log(`Current catalog coverage:    ${catalogKeys.size}`);
console.log(`Awaiting catalog coverage:   ${uncatalogedKeys.length}`);

const pendingByDomain: Record<string, number> = {};
for (const key of uncatalogedKeys) {
  const domain = key.split(".")[0];
  pendingByDomain[domain] = (pendingByDomain[domain] ?? 0) + 1;
}

for (const [domain, count] of Object.entries(pendingByDomain).sort()) {
  console.log(`  - ${domain}: ${count} registered outside current catalog`);
}

console.log("\nCoverage by Feature:");

const domains = [
  { name: "Getaways", catalog: getawayProtectedEnglish },
  { name: "Pregnancy", catalog: pregnancyProtectedEnglish },
];

for (const domain of domains) {
  const keys = Object.keys(domain.catalog);
  const keySet = new Set(keys);
  const candidates = entries.filter(e => keySet.has(e.key));
  const pending = candidates.filter(e => e.status === "pending").length;
  const active = keys.filter(key =>
    Object.prototype.hasOwnProperty.call(runtimeEs, key)
  ).length;

  console.log(
    `  - ${domain.name}: catalog ${keys.length} | candidates ${candidates.length} | pending ${pending} | runtime catalog ${active}`,
  );
}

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
