import {
  translationSha256,
  validateTranslationVerification,
  type TranslationVerificationInput,
} from "../services/translationVerification";

describe("Universal translation verification", () => {
  const sourceText = "Restaurant ingredients are unverified.";
  const translation = "Los ingredientes del restaurante no se han verificado.";

  // Synthetic test fixture only. Not a real translation approval.
  const record = {
    version: 1,
    messageKey: "test.evidence",
    locale: "es",
    verificationType: "faithful_translation_integrity",
    risk: "evidence",
    sourceSha256: translationSha256(sourceText),
    translationSha256: translationSha256(translation),
    reviewer: "Synthetic test reviewer",
    reviewerRole: "linguistic_reviewer",
    reviewedAt: "2020-01-01T00:00:00.000Z",
    semanticFidelityConfirmed: true,
  };

  const validate = (
    changes: Partial<TranslationVerificationInput> = {},
  ) => validateTranslationVerification({
    messageKey: "test.evidence",
    locale: "es",
    risk: "evidence",
    sourceText,
    translation,
    record,
    ...changes,
  });

  test("accepts consistent evidence verification", () => {
    expect(validate()).toEqual({ valid: true, issues: [] });
  });

  test.each([null, undefined, [], "approved"])(
    "rejects invalid verification record: %j",
    value => {
      expect(validate({ record: value }).issues)
        .toContain("missing_verification_record");
    },
  );

  test("rejects changed authoritative source", () => {
    expect(validate({
      sourceText: "Restaurant ingredients are verified.",
    }).issues).toContain("source_fingerprint_mismatch");
  });

  test("rejects changed translated wording", () => {
    expect(validate({
      translation: "Los ingredientes están verificados.",
    }).issues).toContain("translation_fingerprint_mismatch");
  });

  test("rejects verification reuse for another message", () => {
    expect(validate({
      messageKey: "test.other",
    }).issues).toContain("message_identity_mismatch");
  });

  test("rejects verification reuse for another language", () => {
    expect(validate({
      locale: "fr",
    }).issues).toContain("locale_mismatch");
  });

  test("rejects risk classification mismatch", () => {
    expect(validate({
      risk: "safety_warning",
    }).issues).toContain("risk_mismatch");
  });

  test.each(["safety_warning", "clinical_boundary"] as const)(
    "requires clinical expertise for %s",
    risk => {
      expect(validate({
        risk,
        record: { ...record, risk },
      }).issues).toContain("clinical_expertise_required");
    },
  );

  test("accepts structurally consistent clinical verification", () => {
    expect(validate({
      risk: "clinical_boundary",
      record: {
        ...record,
        risk: "clinical_boundary",
        reviewerRole: "clinical_linguistic_reviewer",
      },
    }).valid).toBe(true);
  });

  test("clinical review requires clinical reviewer role", () => {
    expect(validate({
      record: {
        ...record,
        verificationType: "clinical_translation_review",
      },
    }).issues).toContain("clinical_expertise_required");
  });

  test("rejects unsupported verification type", () => {
    expect(validate({
      record: { ...record, verificationType: "automatic" },
    }).issues).toContain("invalid_verification_type");
  });

  test("rejects unsupported record version", () => {
    expect(validate({
      record: { ...record, version: 2 },
    }).issues).toContain("unsupported_version");
  });

  test("accepts transparent AI-assisted linguistic assessment for evidence disclosures", () => {
    expect(validate({
      risk: "evidence",
      record: {
        ...record,
        risk: "evidence",
        verificationType: "faithful_translation_integrity",
        reviewerRole: "ai_assisted_linguistic_assessment",
        reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      },
    })).toEqual({ valid: true, issues: [] });
  });

  test.each(["safety_warning", "clinical_boundary"] as const)(
    "rejects AI-assisted linguistic assessment for %s",
    risk => {
      expect(validate({
        risk,
        record: {
          ...record,
          risk,
          reviewerRole: "ai_assisted_linguistic_assessment",
          reviewer: "AI-assisted linguistic assessment",
        },
      }).issues).toContain("clinical_expertise_required");
    },
  );

  test("rejects fabricated medical credentials on AI-assisted verification records", () => {
    expect(validate({
      risk: "evidence",
      record: {
        ...record,
        risk: "evidence",
        reviewerRole: "ai_assisted_linguistic_assessment",
        reviewer: "Dr. Jane Doe, MD",
      },
    }).issues).toContain("invalid_ai_reviewer_claim");
  });

  test("rejects unsupported reviewer role", () => {
    expect(validate({
      record: { ...record, reviewerRole: "unknown" },
    }).issues).toContain("invalid_reviewer_role");
  });

  test("rejects missing reviewer identity", () => {
    expect(validate({
      record: { ...record, reviewer: " " },
    }).issues).toContain("missing_reviewer");
  });

  test.each([
    "",
    "invalid-date",
    "2020-02-30T00:00:00.000Z",
    "2999-01-01T00:00:00.000Z",
  ])("rejects invalid review timestamp: %s", reviewedAt => {
    expect(validate({
      record: { ...record, reviewedAt },
    }).issues).toContain("invalid_review_date");
  });

  test("requires explicit semantic fidelity confirmation", () => {
    expect(validate({
      record: {
        ...record,
        semanticFidelityConfirmed: false,
      },
    }).issues).toContain("semantic_verification_missing");
  });

  test("matching fingerprints cannot bypass placeholder integrity", () => {
    const sourceText = "Limit: {{limit}} g.";
    const translation = "Límite: {{amount}} g.";

    expect(validate({
      sourceText,
      translation,
      record: {
        ...record,
        sourceSha256: translationSha256(sourceText),
        translationSha256: translationSha256(translation),
      },
    }).issues).toContain("placeholder_mismatch");
  });

  test("matching fingerprints cannot bypass protected tokens", () => {
    const sourceText = "Limit: 15 g.";
    const translation = "Límite: 50 g.";

    expect(validate({
      sourceText,
      translation,
      protectedTokens: ["15 g"],
      record: {
        ...record,
        sourceSha256: translationSha256(sourceText),
        translationSha256: translationSha256(translation),
      },
    }).issues).toContain("protected_token_mismatch");
  });
});
