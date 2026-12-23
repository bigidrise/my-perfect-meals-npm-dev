import {
  createProtectedMessageResolver,
  getSafeLocalizedUnavailableMessage,
} from "../../shared/protectedTranslationResolver";
import {
  getProtectedTranslationPolicy,
  registerProtectedTranslationPolicies,
} from "../../shared/protectedTranslationPolicy";
import { validateGlossaryCompliance } from "../../shared/protectedTranslationGlossary";
import {
  translationSha256,
  validateTranslationVerification,
} from "../services/translationVerification";

/**
 * Demonstrates platform-wide reuse of the three-tier protected translation
 * architecture by a non-Getaways feature domain (e.g., Meal Builder / Grocery Coach)
 * without duplicating any translation engine, glossary, or verification code.
 */
describe("Platform-wide three-tier protected translation reuse", () => {
  const demoEnglish = {
    "demoFeature.sodiumLimit":
      "Estimated sodium ({{sodium}} mg) exceeds your active GLP-1 meal limit ({{limit}} mg).",
    "demoFeature.unverifiedLabel":
      "Nutrition label details are unverified. Confirm with product packaging.",
    "demoFeature.careBoundary":
      "This is general nutritional guidance. Follow your physician's clinical plan.",
  } as const;

  type DemoKey = keyof typeof demoEnglish;

  beforeAll(() => {
    registerProtectedTranslationPolicies({
      "demoFeature.sodiumLimit": {
        risk: "safety_warning",
        tier: "tier_2_safety_outcomes_thresholds",
        sourceText: demoEnglish["demoFeature.sodiumLimit"],
        protectedTokens: ["mg"],
        glossaryTerms: ["glp1"],
        productionHumanReviewRequired: true,
      },
      "demoFeature.unverifiedLabel": {
        risk: "evidence",
        tier: "tier_1_informational_evidence",
        sourceText: demoEnglish["demoFeature.unverifiedLabel"],
        protectedTokens: [],
        productionHumanReviewRequired: false,
      },
      "demoFeature.careBoundary": {
        risk: "clinical_boundary",
        tier: "tier_3_care_boundary_legal",
        sourceText: demoEnglish["demoFeature.careBoundary"],
        protectedTokens: [],
        productionHumanReviewRequired: true,
      },
    });
  });

  test("second feature reuses shared resolver, policy, and glossary without a new engine", () => {
    const approved = {
      es: {
        "demoFeature.sodiumLimit": {
          sourceText: demoEnglish["demoFeature.sodiumLimit"],
          translation:
            "El sodio estimado ({{sodium}} mg) supera tu límite activo de GLP-1 por comida ({{limit}} mg).",
          reviewer: "AI-assisted enhanced linguistic verification (Development testing)",
          reviewedAt: "2026-12-09T17:00:00.000Z",
        },
        "demoFeature.unverifiedLabel": {
          sourceText: demoEnglish["demoFeature.unverifiedLabel"],
          translation:
            "Los detalles de la etiqueta nutricional no se han verificado. Confírmalos en el envase del producto.",
          reviewer: "AI-assisted linguistic assessment",
          reviewedAt: "2026-12-09T17:00:00.000Z",
        },
      },
    } as const;

    const resolver = createProtectedMessageResolver<DemoKey>({
      domain: "demoFeature",
      englishCatalog: demoEnglish,
      approvedCatalog: approved,
    });

    expect(
      resolver.resolve(
        "es",
        { key: "demoFeature.sodiumLimit", params: { sodium: 900, limit: 600 } },
        "English fallback",
      ),
    ).toBe(
      "El sodio estimado (900 mg) supera tu límite activo de GLP-1 por comida (600 mg).",
    );

    expect(
      resolver.resolve(
        "es",
        { key: "demoFeature.unverifiedLabel" },
        "English fallback",
      ),
    ).toBe(
      "Los detalles de la etiqueta nutricional no se han verificado. Confírmalos en el envase del producto.",
    );

    // Unverified Tier 3 entry can return safe localized unavailability notice when requested
    expect(
      resolver.resolve(
        "es",
        { key: "demoFeature.careBoundary" },
        demoEnglish["demoFeature.careBoundary"],
        { onUnverified: "safe_unavailable" },
      ),
    ).toBe(getSafeLocalizedUnavailableMessage("es"));
  });

  test("Tier 2 enhanced verification requires Development scope, Production human review flag, and independent evidence", () => {
    const sourceText = demoEnglish["demoFeature.sodiumLimit"];
    const translation =
      "El sodio estimado ({{sodium}} mg) supera tu límite activo de GLP-1 por comida ({{limit}} mg).";
    const policy = getProtectedTranslationPolicy("demoFeature.sodiumLimit", sourceText);

    const validResult = validateTranslationVerification({
      messageKey: "demoFeature.sodiumLimit",
      locale: "es",
      risk: policy.risk,
      tier: policy.tier,
      policyRegistered: policy.registered,
      sourceText,
      translation,
      protectedTokens: policy.protectedTokens,
      glossaryTerms: policy.glossaryTerms,
      record: {
        version: 1,
        messageKey: "demoFeature.sodiumLimit",
        locale: "es",
        verificationType: "faithful_translation_integrity",
        risk: "safety_warning",
        tier: "tier_2_safety_outcomes_thresholds",
        sourceSha256: translationSha256(sourceText),
        translationSha256: translationSha256(translation),
        reviewer: "AI-assisted enhanced linguistic verification (Development testing)",
        reviewerRole: "ai_assisted_enhanced_linguistic_verification",
        reviewedAt: "2026-12-09T17:00:00.000Z",
        semanticFidelityConfirmed: true,
        verificationScope: "development_only",
        productionHumanReviewRequired: true,
        independentVerification: {
          backTranslation:
            "Estimated sodium ({{sodium}} mg) exceeds your active GLP-1 per-meal limit ({{limit}} mg).",
          polarityAndNegationPreserved: true,
          glossaryVerified: true,
          secondPassReviewer: "AI-assisted independent semantic cross-check",
        },
      },
    });
    expect(validResult).toEqual({ valid: true, issues: [] });

    // Dropping Production human-review flag or independent evidence fails closed
    const missingFlag = validateTranslationVerification({
      messageKey: "demoFeature.sodiumLimit",
      locale: "es",
      risk: policy.risk,
      tier: policy.tier,
      policyRegistered: policy.registered,
      sourceText,
      translation,
      protectedTokens: policy.protectedTokens,
      glossaryTerms: policy.glossaryTerms,
      record: {
        version: 1,
        messageKey: "demoFeature.sodiumLimit",
        locale: "es",
        verificationType: "faithful_translation_integrity",
        risk: "safety_warning",
        tier: "tier_2_safety_outcomes_thresholds",
        sourceSha256: translationSha256(sourceText),
        translationSha256: translationSha256(translation),
        reviewer: "AI-assisted enhanced linguistic verification",
        reviewerRole: "ai_assisted_enhanced_linguistic_verification",
        reviewedAt: "2026-12-09T17:00:00.000Z",
        semanticFidelityConfirmed: true,
        verificationScope: "production_ready",
        productionHumanReviewRequired: false,
      },
    });
    expect(missingFlag.valid).toBe(false);
    expect(missingFlag.issues).toEqual(
      expect.arrayContaining([
        "development_scope_required_for_ai_higher_risk",
        "production_human_review_flag_required",
        "independent_verification_evidence_required",
      ]),
    );
  });

  test("unregistered or unknown protected messages fail closed and cannot use AI-assisted verification", () => {
    const unknownSource = "Unregistered clinical warning for GLP-1.";
    const unknownTranslation = "Advertencia clínica no registrada para GLP-1.";
    const policy = getProtectedTranslationPolicy("unregistered.secretRule", unknownSource);

    expect(policy.registered).toBe(false);
    expect(policy.tier).toBe("tier_3_care_boundary_legal");
    expect(policy.risk).toBe("clinical_boundary");

    const result = validateTranslationVerification({
      messageKey: "unregistered.secretRule",
      locale: "es",
      risk: policy.risk,
      tier: policy.tier,
      policyRegistered: policy.registered,
      sourceText: unknownSource,
      translation: unknownTranslation,
      record: {
        version: 1,
        messageKey: "unregistered.secretRule",
        locale: "es",
        verificationType: "faithful_translation_integrity",
        risk: "clinical_boundary",
        tier: "tier_3_care_boundary_legal",
        sourceSha256: translationSha256(unknownSource),
        translationSha256: translationSha256(unknownTranslation),
        reviewer: "AI-assisted enhanced linguistic verification",
        reviewerRole: "ai_assisted_enhanced_linguistic_verification",
        reviewedAt: "2026-12-09T17:00:00.000Z",
        semanticFidelityConfirmed: true,
        verificationScope: "development_only",
        productionHumanReviewRequired: true,
        independentVerification: {
          backTranslation: unknownSource,
          polarityAndNegationPreserved: true,
          glossaryVerified: true,
          secondPassReviewer: "Pass 2",
        },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContain("clinical_expertise_required");
  });

  test("centralized glossary catches missing protected clinical terms", () => {
    expect(
      validateGlossaryCompliance(
        "Check ingredients for Alpha-gal allergy.",
        "Revisa los ingredientes para tu alergia alimentaria.",
        "es",
        ["alpha_gal", "allergy"],
      ),
    ).toEqual({ valid: false, missingTermIds: ["alpha_gal"] });
  });
});
