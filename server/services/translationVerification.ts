import { createHash } from "node:crypto";
import {
  validateTranslationIntegrity,
  type TranslationRisk,
} from "../../shared/translationIntegrity";

export interface TranslationVerificationInput {
  messageKey: string;
  locale: string;
  risk: TranslationRisk;
  sourceText: string;
  translation: string;
  protectedTokens?: readonly string[];
  record: unknown;
}

export function translationSha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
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
    record.verificationType !== "clinical_translation_review" &&
    record.verificationType !== "faithful_translation_integrity"
  ) issues.push("invalid_verification_type");

  if (
    record.reviewerRole !== "ai_assisted_linguistic_assessment" &&
    record.reviewerRole !== "linguistic_reviewer" &&
    record.reviewerRole !== "clinical_linguistic_reviewer"
  ) issues.push("invalid_reviewer_role");

  const requiresClinicalExpertise =
    input.risk === "safety_warning" ||
    input.risk === "clinical_boundary" ||
    record.verificationType === "clinical_translation_review";

  if (
    requiresClinicalExpertise &&
    record.reviewerRole !== "clinical_linguistic_reviewer"
  ) issues.push("clinical_expertise_required");

  if (
    typeof record.reviewer !== "string" ||
    !record.reviewer.trim()
  ) {
    issues.push("missing_reviewer");
  } else if (
    record.reviewerRole === "ai_assisted_linguistic_assessment" &&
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

  issues.push(...integrity.issues);

  return { valid: issues.length === 0, issues };
}
