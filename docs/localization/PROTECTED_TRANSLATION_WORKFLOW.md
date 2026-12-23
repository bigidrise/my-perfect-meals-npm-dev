# Platform-Wide Protected Translation Workflow

This workflow defines how any current or future My Perfect Meals feature adopts the three-tier protected translation architecture without creating a separate translation engine.

## Core Principles

1. **One authoritative clinical & safety engine:** Clinical algorithms, thresholds, diagnoses, allergy enforcement, and physician authority remain strictly in authoritative backend/shared code. Translation changes presentation only.
2. **Three risk-proportionate tiers:**
   - **Tier 1 (`tier_1_informational_evidence`)** — Informational UI copy and evidence/availability disclosures (`informational` / `evidence`). Eligible for single-pass AI-assisted linguistic assessment (`ai_assisted_linguistic_assessment`) under `faithful_translation_integrity`.
   - **Tier 2 (`tier_2_safety_outcomes_thresholds`)** — Pre-authored safety warnings, clinical/dietary restriction outcomes, and numerical thresholds (`safety_warning`). Eligible for Development testing via enhanced independent linguistic verification (`ai_assisted_enhanced_linguistic_verification` with back-translation, polarity/negation check, glossary lock, and second-pass review), with `productionHumanReviewRequired: true` preserved for Production release.
   - **Tier 3 (`tier_3_care_boundary_legal`)** — Care-boundary and legal/medical scope disclaimers (`clinical_boundary`), plus **all unregistered, unknown, or source-modified keys** which automatically fail closed (`registered: false`, requiring `clinical_linguistic_reviewer`).
3. **Honest provenance:** AI-assisted verification is always recorded under an explicit AI-assisted role and never claims human or clinical credentials.
4. **Safe fallback:** Runtime resolution fails closed on stale sources, broken placeholders, protected token drift, glossary mismatches, or raw-key leaks — returning either the caller's fallback or a verified localized unavailability message (`getSafeLocalizedUnavailableMessage`).

## Six-Step Feature Localization Workflow

### Step 1: Discovery
- Identify user-facing strings in the feature that communicate evidence limitations, safety outcomes, numerical thresholds, or clinical/care boundaries.
- Keep ordinary UI chrome in standard consumer i18n (`useConsumerCopy` / `en.json` + `es.json`).
- Extract protected messages into a typed English catalog for the feature domain.

### Step 2: Policy Registration & Glossary Alignment
- Register each protected key's authoritative `sourceText`, `tier`, `risk`, `protectedTokens` (e.g., units/numbers), and `glossaryTerms` via `registerProtectedTranslationPolicies` in `shared/protectedTranslationPolicy.ts`.
- Add any new high-precision terms to `shared/protectedTranslationGlossary.ts` rather than duplicating regexes per feature.

### Step 3: Translation & Manifest Recording
- Author faithful target-locale translations in the feature's review manifest (`docs/localization/clinical-review/<feature>.<locale>.review.json`).
- Preserve all `{{placeholders}}`, numerical values, units, negation, and safety obligations verbatim.

### Step 4: Cryptographic & Linguistic Verification
- Compute exact SHA-256 hashes of the authoritative English source and target translation (`translationSha256`).
- For Tier 2 and registered Tier 3 keys, complete enhanced independent verification (`backTranslation`, `polarityAndNegationPreserved: true`, `glossaryVerified: true`, `secondPassReviewer`) and set `verificationScope: "development_only"` and `productionHumanReviewRequired: true`.
- Validate every record with `validateTranslationVerification`.

### Step 5: Runtime Activation
- Instantiate a shared resolver with `createProtectedMessageResolver` from `shared/protectedTranslationResolver.ts` (zero custom validation code needed).
- Populate the feature's approved runtime catalog with verified entries matching the manifest's `sourceText`, `translation`, `reviewer`, and `reviewedAt`.
- Routine faithful translations do not require repeated founder wording approval; escalate genuine ambiguities, policy changes, or unresolved safety concerns.

### Step 6: Regression Testing & Coverage Reporting
- Add manifest-to-runtime binding tests using `validateTranslationVerification` + `getProtectedTranslationPolicy`.
- Run:
  - `npm run check:translation-verification`
  - `npm run report:protected-i18n`
  - `npm run check:safety-types && npm run check:release-types`
- Before Production promotion, complete qualified human review for all Tier 2 / Tier 3 entries flagged `productionHumanReviewRequired: true`.
