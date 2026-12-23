/**
 * Platform-wide structural translation integrity.
 *
 * These checks do not certify semantic or clinical accuracy.
 * They do not authorize translations or modify clinical enforcement.
 */

export type TranslationRisk =
  | "informational"
  | "evidence"
  | "safety_warning"
  | "clinical_boundary";

/**
 * Platform-wide three-tier protected translation governance:
 * - tier_1_informational_evidence: informational copy & evidence disclosures
 * - tier_2_safety_outcomes_thresholds: pre-authored safety warnings, clinical
 *   restrictions, and numerical thresholds (enhanced independent linguistic
 *   verification in Development; qualified human review tracked for Production)
 * - tier_3_care_boundary_legal: care-boundary / legal scope disclaimers, plus
 *   unregistered/unknown/modified keys (fail closed)
 */
export type TranslationTier =
  | "tier_1_informational_evidence"
  | "tier_2_safety_outcomes_thresholds"
  | "tier_3_care_boundary_legal";

/**
 * Translation verification is separate from clinical source authority.
 * A verification record never authorizes changes to clinical rules.
 */
export type TranslationVerificationType =
  | "clinical_translation_review"
  | "faithful_translation_integrity";

export type TranslationReviewerRole =
  | "ai_assisted_linguistic_assessment"
  | "ai_assisted_enhanced_linguistic_verification"
  | "linguistic_reviewer"
  | "clinical_linguistic_reviewer";

export interface IndependentVerificationEvidence {
  backTranslation: string;
  polarityAndNegationPreserved: true;
  glossaryVerified: true;
  secondPassReviewer: string;
}

export interface TranslationVerificationRecord {
  version: 1;
  messageKey: string;
  locale: string;
  verificationType: TranslationVerificationType;
  risk: TranslationRisk;
  tier?: TranslationTier;
  sourceSha256: string;
  translationSha256: string;
  reviewer: string;
  reviewerRole: TranslationReviewerRole;
  reviewedAt: string;
  semanticFidelityConfirmed: true;
  verificationScope?: "development_only" | "production_ready";
  productionHumanReviewRequired?: boolean;
  independentVerification?: IndependentVerificationEvidence;
}

export type TranslationIntegrityIssue =
  | "empty_source"
  | "empty_translation"
  | "stale_source"
  | "placeholder_mismatch"
  | "malformed_placeholder"
  | "invalid_protected_token"
  | "protected_token_mismatch";

export interface TranslationIntegrityInput {
  sourceText: string;
  recordedSourceText: string;
  translation: string;
  protectedTokens?: readonly string[];
}

export interface TranslationIntegrityResult {
  valid: boolean;
  issues: TranslationIntegrityIssue[];
}

export function translationPlaceholders(text: string): string[] {
  return Array.from(
    text.matchAll(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g),
    match => match[1],
  ).sort();
}

export function hasMalformedPlaceholders(text: string): boolean {
  const remaining = text.replace(
    /\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g,
    "",
  );
  return /[{}]/.test(remaining);
}

export function hasMatchingTranslationPlaceholders(
  source: string,
  translation: string,
): boolean {
  if (
    hasMalformedPlaceholders(source) ||
    hasMalformedPlaceholders(translation)
  ) return false;

  const expected = translationPlaceholders(source);
  const actual = translationPlaceholders(translation);

  return expected.length === actual.length &&
    expected.every((name, index) => name === actual[index]);
}

/**
 * Counts exact protected tokens without matching substrings
 * inside larger words or numerical values.
 */
export function countProtectedToken(
  text: string,
  token: string,
): number {
  if (!token.trim()) return 0;

  const escaped = token.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );

  const numericStart = /^\d/.test(token);
  const leftBoundary = numericStart
    ? "(?<![\\p{L}\\p{N}.,+\\-−])"
    : "(?<![\\p{L}\\p{N}])";

  const pattern = new RegExp(
    `${leftBoundary}${escaped}(?![\\p{L}\\p{N}])`,
    "gu",
  );

  return Array.from(text.matchAll(pattern)).length;
}

export function validateTranslationIntegrity(
  input: TranslationIntegrityInput,
): TranslationIntegrityResult {
  const issues: TranslationIntegrityIssue[] = [];

  if (!input.sourceText.trim()) issues.push("empty_source");
  if (!input.translation.trim()) issues.push("empty_translation");

  if (input.recordedSourceText !== input.sourceText) {
    issues.push("stale_source");
  }

  if (
    hasMalformedPlaceholders(input.sourceText) ||
    hasMalformedPlaceholders(input.translation)
  ) {
    issues.push("malformed_placeholder");
  } else if (!hasMatchingTranslationPlaceholders(
    input.sourceText,
    input.translation,
  )) {
    issues.push("placeholder_mismatch");
  }

  for (const token of new Set(input.protectedTokens ?? [])) {
    if (!token.trim()) {
      issues.push("invalid_protected_token");
      continue;
    }

    const expected = countProtectedToken(input.sourceText, token);
    const actual = countProtectedToken(input.translation, token);

    if (expected === 0) {
      issues.push("invalid_protected_token");
    } else if (expected !== actual) {
      issues.push("protected_token_mismatch");
    }
  }

  return { valid: issues.length === 0, issues };
}
