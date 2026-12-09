import { createHash } from "node:crypto";
import {
  validateTranslationIntegrity,
  type TranslationRisk,
  type TranslationTier,
} from "../../shared/translationIntegrity";
import { validateGlossaryCompliance } from "../../shared/protectedTranslationGlossary";

export interface TranslationVerificationInput {
  messageKey: string;
  locale: string;
  risk: TranslationRisk;
  tier?: TranslationTier;
  /** False when the key is unregistered/unknown/modified in authoritative policy. */
  policyRegistered?: boolean;
  sourceText: string;
  translation: string;
  protectedTokens?: readonly string[];
  glossaryTerms?: readonly string[];
  record: unknown;
}

export function translationSha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function isAiAssistedRole(role: unknown): boolean {
  return (
    role === "ai_assisted_linguistic_assessment" ||
    role === "ai_assisted_enhanced_linguistic_verification"
  );
}

export function validateTranslationVerification(
  input: TranslationVerificationInput,
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];

  if (
    !input.record ||
    typeof input.record !== "object" ||
    Array.isArray(input.record)
  ) {
    return { valid: false, issues: ["missing_verification_record"] };
  }

  const record = input.record as Record<string, unknown>;

  if (record.version !== 1) issues.push("unsupported_version");

  if (
    !input.messageKey.trim() ||
    record.messageKey !== input.messageKey
  ) issues.push("message_identity_mismatch");

  if (
    !input.locale.trim() ||
    record.locale !== input.locale
  ) issues.push("locale_mismatch");

  const validRisks = [
    "informational",
    "evidence",
    "safety_warning",
    "clinical_boundary",
  ];

  if (
    !validRisks.includes(input.risk) ||
    record.risk !== input.risk
  ) issues.push("risk_mismatch");

  if (
    input.tier !== undefined &&
    record.tier !== undefined &&
    record.tier !== input.tier
  ) issues.push("tier_mismatch");

  if (
    record.verificationType !== "clinical_translation_review" &&
    record.verificationType !== "faithful_translation_integrity"
  ) issues.push("invalid_verification_type");

  if (
    record.reviewerRole !== "ai_assisted_linguistic_assessment" &&
    record.reviewerRole !== "ai_assisted_enhanced_linguistic_verification" &&
    record.reviewerRole !== "linguistic_reviewer" &&
    record.reviewerRole !== "clinical_linguistic_reviewer"
  ) issues.push("invalid_reviewer_role");

  const isHigherRisk =
    input.risk === "safety_warning" ||
    input.risk === "clinical_boundary";

  const isUnregisteredFallback = input.policyRegistered === false;

  if (record.verificationType === "clinical_translation_review") {
    if (record.reviewerRole !== "clinical_linguistic_reviewer") {
      issues.push("clinical_expertise_required");
    }
  } else if (isHigherRisk) {
    if (isUnregisteredFallback) {
      // Unregistered/unknown/modified protected keys ALWAYS fail closed to clinical_linguistic_reviewer.
      if (record.reviewerRole !== "clinical_linguistic_reviewer") {
        issues.push("clinical_expertise_required");
      }
    } else if (
      record.reviewerRole !== "clinical_linguistic_reviewer" &&
      record.reviewerRole !== "ai_assisted_enhanced_linguistic_verification"
    ) {
      issues.push("clinical_expertise_required");
    } else if (
      record.reviewerRole === "ai_assisted_enhanced_linguistic_verification"
    ) {
      // Enhanced AI-assisted verification for Tier 2 / registered Tier 3 is strictly
      // Development-scoped and must preserve Production human-review tracking plus
      // explicit independent verification evidence (back-translation, negation, glossary).
      if (record.verificationScope !== "development_only") {
        issues.push("development_scope_required_for_ai_higher_risk");
      }
      if (record.productionHumanReviewRequired !== true) {
        issues.push("production_human_review_flag_required");
      }
      const evidence = record.independentVerification as
        | Record<string, unknown>
        | undefined;
      if (
        !evidence ||
        typeof evidence !== "object" ||
        Array.isArray(evidence) ||
        typeof evidence.backTranslation !== "string" ||
        !evidence.backTranslation.trim() ||
        evidence.polarityAndNegationPreserved !== true ||
        evidence.glossaryVerified !== true ||
        typeof evidence.secondPassReviewer !== "string" ||
        !evidence.secondPassReviewer.trim()
      ) {
        issues.push("independent_verification_evidence_required");
      }
    }
  }

  if (
    typeof record.reviewer !== "string" ||
    !record.reviewer.trim()
  ) {
    issues.push("missing_reviewer");
  } else if (
    isAiAssistedRole(record.reviewerRole) &&
    /\b(?:md|do|rn|rd|dr\.|doctor|physician|certified medical translator)\b/i.test(
      record.reviewer,
    )
  ) {
    issues.push("invalid_ai_reviewer_claim");
  }

  if (
    typeof record.reviewedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(
      record.reviewedAt
    ) ||
    !Number.isFinite(Date.parse(record.reviewedAt)) ||
    new Date(record.reviewedAt).toISOString() !== record.reviewedAt ||
    Date.parse(record.reviewedAt) > Date.now()
  ) issues.push("invalid_review_date");

  if (record.semanticFidelityConfirmed !== true) {
    issues.push("semantic_verification_missing");
  }

  if (record.sourceSha256 !== translationSha256(input.sourceText)) {
    issues.push("source_fingerprint_mismatch");
  }

  if (record.translationSha256 !== translationSha256(input.translation)) {
    issues.push("translation_fingerprint_mismatch");
  }

  const integrity = validateTranslationIntegrity({
    sourceText: input.sourceText,
    recordedSourceText: input.sourceText,
    translation: input.translation,
    protectedTokens: input.protectedTokens,
  });

  if (!integrity.valid) {
    issues.push(...integrity.issues);
  }

  const glossary = validateGlossaryCompliance(
    input.sourceText,
    input.translation,
    input.locale,
    input.glossaryTerms,
  );

  if (!glossary.valid) {
    issues.push("glossary_term_mismatch");
  }

  return { valid: issues.length === 0, issues };
}
