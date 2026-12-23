# Production Functionality Parity: Read-only Audit Checkpoint

Date: 2026-12-02. Source revision: `f05e969f3a9b4f7777ce0cea62e5ebc3acc71ec3`.

**Status: source inventory and risk review delivered; founder approval is required before implementing the registry, detector, or gate. This is not a clean parity result, a safety certification, or Production release approval.**

## Scope and evidence

The working tree was clean at the start. A one-off offline inventory examined 4,113 tracked code/configuration files from 5,224 tracked files and identified 1,297 lexical matching lines in 358 files. Matches include comments and tests, not only executable restrictions.

| Candidate-file role | Files |
| --- | ---: |
| Main application source | 166 |
| Test evidence | 149 |
| Tooling/configuration | 35 |
| Separate mockup artifact | 3 |
| Documentation/snapshots | 5 |

The [complete candidate-file index](../generated-artifacts/production-parity/source-inventory.md) records all 358 files, line references, review classifications, and caller leads. This is an ignored workspace audit artifact, supplied separately for download, not an installed detector. Ignored generated evidence contains per-file hashes, exact matching lines, and direct-import references. A separate heuristic review found 74 test files with potentially relevant Production/deployment expectations; that is **not** a count of incorrect tests.

Searches covered `NODE_ENV`, `REPLIT_DEPLOYMENT`, Vite DEV/PROD/MODE and staging flags, and common environment-parameter comparisons. Additional searches checked dynamic environment access, native debug predicates, indirect capability helpers, and selected callers. Ninety-four tracked iOS/Android files were searched for the specified native/debug predicates; no native runtime was built or exercised.

No application modules, external services, databases, live accounts, or Production endpoints were invoked. No provider credentials were read. No app/server restart, builds, runtime tests, migrations, or release operations were performed. Only report files and ignored audit evidence were created.

### Interpretation rules

- **Infrastructure:** an inspected operational/configuration difference, not permission to bypass product or safety requirements.
- **Documented hold:** repository instructions or project approval context document an experimental/release boundary; central exception evidence, owner and expiry may still be missing. This label does not create a new approved exception.
- **Unintended-restriction candidate:** connected customer behavior differs; a valid temporary founder exception has not been established by this audit.
- **Safety discrepancy:** environment changes evidence resolution, validation, or a clinically relevant response. This establishes a source difference, not a demonstrated customer injury or a newly introduced regression.
- **Unresolved:** insufficient intent, approval, caller or runtime evidence. An unknown never becomes approved.

## Priority findings and customer effects

### 1. Restaurant and nearby-meal validation differ

**Classification: safety discrepancy; the restaurant-cuisine correction has a documented Development review hold.**

- [Nearby-meal route](../server/routes/mealFinder.ts#L170-L190) and [service](../server/services/mealFinderService.ts#L350-L377) enforce verified-ingredient refusal only in Development. The shared [evidence predicate](../server/services/foodCompositionEvidence.ts#L8-L22) covers allergies, Alpha-gal and active pregnancy context. Other validation layers still exist; this is not a claim that Production has no allergy enforcement.
- [Restaurant Guide](../server/routes/restaurants.ts#L605-L635) adds a diabetes post-filter only in Development and applies different GLP-1 missing-nutrient handling and nested-meal normalization. [Response projection](../server/routes/restaurants.ts#L668-L678) also differs.
- The [cuisine frontend gate](../client/src/pages/SocialRestaurantGuide.tsx#L86), [archetype fallback](../server/services/restaurantCuisineArchetype.ts#L286-L291), and [generator context](../server/services/away-from-home/generateMenuItemRecommendations.ts#L242) distinguish Development from other runtimes.
- Most importantly, [the AI generator's rejection/error fallback](../server/services/restaurantMealGeneratorAI.ts#L364-L378) returns no result in Development but calls the imported legacy generator outside it. [That fallback](../server/services/restaurantMealGenerator.ts#L97-L177) constructs three fixed meal records and generates their images, without the newer final protocol scan. The [additional post-transform safety scan](../server/services/restaurantMealGeneratorAI.ts#L1045-L1077) is also Development-only. Earlier validators do execute in both modes; the specific concern is the different fallback and final boundaries, not a claim that every Production path is unvalidated. This is a source-proven failure-path discrepancy, not proof the currently published build took that path.

Required next evidence: equivalent strict-profile and unknown-ingredient fixtures through both effective routes, nested/flat menu records, glucose states, missing fat values, and EN/ES response contracts. Do not automatically release the held correction or relax verification to achieve parity.

### 2. Current GLP-1 evidence and profile flows differ

**Classification: safety discrepancy and staged cutover requiring explicit review.**

[Current meal authority](../server/services/glp1/currentMealAuthority.ts#L8-L47) reads current sources in unpublished Development but falls back to legacy activation detection outside that mode, unless an explicit strict-owner scope is supplied. This reaches the [protocol envelope](../server/services/protocolEnvelope.ts#L1120-L1144) and multiple nutrition/context consumers. [Profile and onboarding](../client/src/pages/OnboardingV3.tsx#L364-L423), [current-use queries](../client/src/hooks/useGLP1CurrentUse.ts#L12), and [Diabetic Hub](../client/src/pages/physician/DiabeticHub.tsx#L108) also differ.

This must not be confused with optional GLP-1 support overlays, which have an independent explicit freeze. [Released Anti-Inflammatory support](../server/services/healthProtocols/developmentFoodSupports.ts#L10-L33) already has a separate, environment-independent path.

Required evidence: current/ended medication and verified-provider sources, legacy flags, household versus owner identity, provider authority, read failures, existing support preservation and EN/ES. No health-state write or source migration is authorized by this audit.

### 3. Strict-owner restrictions are not a universal ownership defect

**Classification: documented experimental boundary; preserve it.**

[Strict-owner resolution](../server/services/strictOwnerProtocolResolution.ts#L20-L44) explicitly describes a disconnected, no-save server-only entry. [Owner assertions](../server/services/nutritionResolutionContext.ts#L92-L101) reject unsupported runtimes rather than silently accepting another identity. The root resolver has no connected application caller in the source search. Its purpose is separate from established request authentication and ownership safeguards.

The [Pairing advisor policy](../server/services/pairingAdvisor/policy.ts#L6-L9) and existing Pairing foundation are similarly held. Do not enable these to make an environment scan green. Dynamic/external callers remain a stated static-analysis limitation.

### 4. Grocery core parity is corrected; surrounding work remains staged

**Classification: approved shared core plus unresolved surrounding restrictions, preserved for the existing phased review.**

- [Shared core capability](../shared/productDiscoveryCapability.ts) is environment-independent; published Production verification remains pending.
- [Metadata frontend gate](../client/src/lib/shoppingMetadataGate.ts#L8-L10), [server persistence](../server/services/shopping-list/metadataPersistence.ts#L12), and [two Shopping store implementations](../client/src/stores/shoppingListStore.ts#L264) differ.
- [Preference route](../server/routes/groceryCoach.ts#L695), [choice-memory reads](../server/services/groceryChoiceMemory.ts#L46), [reassessment](../server/services/productDiscovery/productProfileAssessment.ts#L40), and [stable profile references](../server/services/productDiscovery/shoppingSelectionBridge.ts#L52) remain environment-dependent.
- [Translation availability](../client/src/lib/ingredientAnalysisTranslationGate.ts#L2) is still Development-only.
- [Carbohydrate repair](../server/services/groceryCoachCarbRepair.ts#L54) and [saved/result review fields](../server/services/mealCardFinalizer.ts#L303-L335) differ. This is a nutrition/contract discrepancy distinct from catalog retrieval.
- [Weekly-board handoff](../server/routes/weekBoard.ts#L1163-L1173) preserves Grocery Coach's carbohydrate categories only in Development; other modes call the legacy classifier. Test known zero and unknown categories rather than assuming both representations are interchangeable.
- [Existing barcode lookup](../server/routes/biometricsRoutes.ts#L777-L806) tries an additional lookup path in Development before the common fallback. This is an existing pathway, not a proposal to introduce scanning.

Grocery Phases 2–5 are separate approved-scope checkpoints. This task neither implements them nor replaces their live UI review.

### 5. Professional workflows contain connected restrictions

**Classification: customer-facing staging with unresolved exception evidence; starch settings have clinical/nutrition relevance.**

- [Professional request frontend](../client/src/lib/professionalOnboarding.ts#L6), [onboarding API](../server/routes/professionalOnboardingRoutes.ts#L15), and [credential reviewer API](../server/routes/professionalIdentityReviewRoutes.ts#L19) close in Production/deployment mode. These gates affect identity/application workflows; they must not be removed without reviewing credential clearance and legal/role authority.
- [Studio starch preferences](../server/routes/procareRoutes.ts#L69-L75) pass a Development-only predicate into the [router's 404 gate](../server/routes/studioStarchPreferences.ts#L43-L46). The physician/trainer UI uses the shared starch component. This is not a finding that all professional access is disabled.
- [Clinical directive review](../client/src/components/pro/ClinicalDirectiveReviewPanel.tsx#L32) is hidden outside approved Development context.

Required evidence: active care relationship, physician/trainer differences, organization/client isolation, current consent and credentials, saved starch count/timing, denial states, and API/UI availability. Existing MFA, ProCare and training guards remain mandatory.

### 6. Saved recipe packages, creator choices and Menu differ

**Classification: unintended-restriction candidates or staged capabilities whose exception evidence needs review.**

- [Recipe-package availability](../client/src/lib/recipePackageGate.ts#L2) gates Favorites, Saved Meal reopening and Gatherings preparation-guide payloads. [Server recipe-package handling](../server/routes.ts#L11171) also distinguishes Production.
- [Menu/One-Touch frontend availability](../client/src/lib/oneTouchAvailability.ts#L5) and [server opt-in](../server/routes/oneTouchCreate.ts#L23-L33) are independent. Several creator Surprise Me controls also use direct DEV checks, so one flag alone does not establish end-to-end availability.
- [Create a Dish semantic interpretation](../server/services/createDish/resolveFoodMeaning.ts#L15-L18) is Development plus explicit opt-in only.
- [Menu occasion policy](../server/services/myPerfectMenu/occasionSuitability.ts#L5-L10) affects [context freshness](../server/services/myPerfectMenu/contextStamp.ts#L54-L58), [partial-choice behavior and schemas](../server/services/myPerfectMenu/generationReliability.ts#L16-L32). Snack partial-choice availability is an important already-shared exception; the whole Menu must not be labeled disabled in Production.
- [Menu return navigation](../client/src/pages/MyPerfectMenu.tsx#L494) chooses a different builder target depending on the Development helper.

Required evidence: save/reopen whole packages without regeneration; retain prior choices and ingredient identities; preserve dietary authority; equivalent category/date/subject semantics; correct diabetic return destination; no change to manual Creator versus Menu ownership.

### 7. Ask Chef is released, but context and recovery improvements differ

**Classification: released core plus connected enhancement restrictions needing approval review.**

[Ask Chef's shared release predicate](../shared/coaching/askChefRelease.ts#L1-L9) enables the conversation in both Development and Production. It must not be mistaken for a Production-disabled feature.

However, [member evidence](../server/services/coaching/coachingContext.ts#L166-L274), [navigation recovery](../server/services/coaching/conciergeNavigationState.ts#L69), [conversation repairs](../server/services/coaching/conciergeConversation.ts#L404), [instruction additions](../server/services/coaching/conciergeInstructions.ts#L113-L116), and [verified handoff guidance](../server/services/coaching/verifiedNavigation.ts#L141-L157) contain Development-dependent behavior. Existing tests explicitly preserve some differences.

[Automated Feature Intelligence](../server/services/coaching/featureIntelligence.ts#L11) is a different capability with a documented separate activation boundary. Offline discovery records are leads, never release or clinical authority. Do not activate automated intelligence while correcting ordinary conversation parity.

Required evidence: evidence freshness, timezone and current-day prescription behavior; truthful EN/ES knowledge; single-consent navigation/recovery; no entitlement bypass; safety/clinical boundaries and fallback/provider limits.

### 8. Image recovery and provider behavior differ

**Classification: customer-visible behavior and expense/reliability discrepancy; release intent unresolved.**

[Image provider timeout handling](../server/services/mealImageGenerator.ts#L1082-L1084) uses an SDK abort/retry limit in Development but an outer timeout outside it. A timeout wrapper alone does not establish that upstream provider work was cancelled.

[Pediatric restoration](../client/src/pages/lifestyle/MyPerfectBeginningCreateMealPage.tsx#L1844-L1856) can take a legacy restore-triggered generation path outside Development. Development builder cards pass additional [recovery scope](../client/src/pages/pro/GeneralNutritionBuilder.tsx#L1100), and [pediatric recovery](../server/services/pediatric/savedImageRecovery.ts#L12) is separately gated.

Required evidence: no restore-triggered generation where prohibited, preservation of finalized assets, correct subject/week/date identity, request deduplication, bounded cancellation/retries, provider-failure behavior and no unauthorized paid calls. Storage bucket/credential isolation itself is legitimate infrastructure and must remain intact.

### 9. Hydration, Oncology, Pregnancy and demos require distinct holds

**Classification: documented clinical/experimental staging or unresolved approval detail, not a blanket removal list.**

- [Hydration numeric policy activation](../server/services/hydration/hydrationCenterService.ts#L141-L150) becomes inactive in Production; [route review controls](../server/routes/hydration.ts#L122) also differ. Existing water logging must not be conflated with numeric-guidance activation.
- [Oncology review visibility](../shared/oncologyDevelopmentGate.ts#L8-L9), symptom projection and [client gate](../client/src/lib/oncologyDevelopmentGate.ts#L6-L9) preserve an explicit review boundary. Some Oncology environment expressions only alter a prompt heading, not the underlying ingredient rules.
- [Pregnancy/Coming Soon presentation](../client/src/lib/developmentComingSoon.ts#L2-L3) and isolated [Demo Studio runtime authority](../client/src/demo-studio/runtimeAuthority.ts) have existing holds.
- [Development Studio loading](../client/src/lib/developmentStudioLoading.ts#L2) has a separately documented review/release boundary.

Required decision: confirm each exact held capability, owner, approval evidence and review criteria. Never treat a parent feature's approval as approval for every clinical sub-capability.

### 10. Entry, guidance, training and business paths need an exception inventory

**Classification: connected customer-facing restrictions; intent varies and remains unresolved where no exact approval was established.**

[Entry readability](../client/src/styles/entryReadabilityGate.ts#L5), [training explanations](../client/src/lib/trainingExplanationDevelopmentGate.ts#L2), and the broadly reused [Development routing/helper flag](../client/src/lib/developmentAuthRoutes.ts#L3) affect account entry, onboarding, guided help and business activation/return behavior. [Guided Journey](../server/routes/guidedJourney.ts#L6-L22) itself is a self-inspection endpoint, not an authorization engine.

[Business pilot delivery](../server/services/businessPilotDeliveryService.ts#L68) is suppressed in Production, [reusable partner campaign issuance](../server/services/businessPartnerPilotService.ts#L15-L21) is Development-only, and [founding Rewardful policy](../server/services/organizationRewardfulPolicy.ts#L13-L18) differs. These must be reviewed independently of already-released paid organization and invitation flows. Do not automatically enable grants, delivery or referral writes.

## Legitimate differences and false-positive controls

Inspected examples that must not be mass-replaced:

- [Database environment label](../server/db.ts#L35), [Sentry sampling](../server/lib/sentry.ts#L16-L17), [nutrition timing logs](../server/services/nutritionSummary/loadSelfSummary.ts#L80), [Fridge raw-response logs](../server/services/fridgeRescueGenerator.ts#L436), and [scan timing logs](../server/services/ingredientScanService.ts#L1132).
- [Session cookie transport policy](../server/lib/sessionSecurity.ts), [CSRF origin configuration](../server/lib/csrfProtection.ts), [rate-limit configuration](../server/middleware/rateLimit.ts#L12), [live billing authority](../server/services/stripeRuntimePolicy.ts), and [canonical bucket selection](../server/services/mealImageBucket.ts). Configuration differences still need equivalent security outcomes.
- [Startup maintenance guards](../server/bootstrap/developmentStartupMaintenance.ts), safe preview bootstrap, explicit release-migration controls, dev-seeding endpoints and isolated test harnesses.
- Internal onboarding-skip/guest-debug helpers and [test enrollment](../server/routes/coaching.ts#L529-L547) are bypass/fixture tools, not completed customer features to expose in Production. [Beverage alternatives](../server/routes/beverage-creator.ts#L1230) have a separate held rollout; the Dessert route's `isDev` branch is logging, not disabled recipe generation.
- [Product diagnostics](../server/services/productDiscovery/productDiscoveryDiagnostics.ts#L68) require an explicit unpublished Development opt-in. The existing diagnostic tests are appropriate examples of Production-disabled assertions.
- [Snack repair's helper](../server/services/snackCompatibilityRepair.ts#L3-L8) gates diagnostic/no-save infrastructure; its comment and callers distinguish it from ordinary repairs. Do not disable a production repair merely because an imported helper contains “Development.”
- Unreferenced legacy or experimental files remain unresolved unless reachability/retirement is established. Zero static importers does not authorize deletion.

## Test expectations requiring review

No tests were changed or executed in this audit.

| Existing contract | Interpretation |
| --- | --- |
| [Shared Grocery runtime matrix](../server/tests/productDiscoveryRuntimeParity.test.ts) | Positive foundation; preserves safety and environment-independent discovery. |
| [Production metadata omitted](../server/tests/shoppingMetadataFoundation.test.ts#L263-L286) | Explicitly protects the old lossy behavior. Review within the separate Grocery phase, not by deleting assertions here. |
| [Creator Surprise Me hidden](../client/src/lib/__tests__/creatorSurpriseMe.test.tsx#L183-L186) | Explicit Production absence; exception/release intent needs confirmation. |
| [Menu requires Production opt-in](../server/tests/oneTouchCreateSafety.test.ts#L12-L18) | Two-sided activation contract; preserve until reviewed with both callers. |
| [GLP-1 writes rejected](../server/tests/memberGLP1CurrentUse.test.ts#L126-L132) | Clinical cutover restriction, not an assertion to reverse automatically. |
| [Chef recovery disabled](../server/tests/chefNavigationRecovery.test.ts#L180-L186) | Explicitly prevents Production history-based recovery; review intended availability. |
| [Menu stamp differs](../server/tests/myPerfectMenuContextStamp.test.ts#L39-L50) | Explicit environment divergence in cache validity, not parity proof. |
| [Semantic interpretation default-off](../server/tests/createDishFoodMeaning.test.ts#L40-L49) | Default-off experiment contract; confirm approval before changing. |
| [Diagnostic opt-in](../server/tests/productDiscoveryFoundation.test.ts#L1130-L1137) | Appropriate infrastructure restriction. |
| [Anti-Inflammatory published runtime](../server/tests/antiInflammatoryPublishedRuntime.test.ts) | Useful released-versus-frozen capability split to reuse, not flatten. |

The prior Grocery verification run found 11 Spanish protocol-output failures and reproduced the same failures on its untouched baseline. That is **historical test evidence, not a test run performed by this audit**. These remain known safety findings and must not be suppressed or classified as passes.

## Existing release enforcement gaps

1. [Pre-push route comparison](../scripts/validate.sh#L262-L300) is a string/mount warning, not a fail-closed behavioral check of effective Production routes. Broad router mounts and deliberately internal endpoints make a naïve hard-fail replacement unsafe.
2. [Translation-check failure handling](../scripts/validate.sh#L227-L258) increments failures only for recognized output markers. An unrelated nonzero scanner failure has no unconditional failure branch in this block. Record this as an enforcement gap; do not modify it under the audit approval.
3. [Recipe Maker CI parity](../.github/workflows/recipe-maker-production-parity.yml) is narrow and path-triggered. It is not a global required parity gate.
4. [Existing release checks](../scripts/release-check.sh#L87-L122) already build client/server and run strict safety and reviewed root-type checks. [Production support markers](../scripts/check-anti-inflammatory-production-build.mjs) protect a released slice but do not execute the full compiled application.
5. [Pre-publication bundle checks](../scripts/pre-publish-validate.sh#L454-L468) warn when the build directory is absent; source and artifact/receipt binding needs review. Existing storage, modal, credential and branch safeguards must remain mandatory.
6. A CI workflow alone does not prove merge blocking. Repository-administrator confirmation of the required status check and branch rules is outstanding; no remote settings were inspected or changed.

## Proposed implementation after founder review

Keep the existing architecture and implement a reporting/enforcement layer, not a second feature or access engine:

1. A typed registry of capability identity, intended availability, held sub-capabilities, approval evidence, owner, review/expiry, test coverage and separate compiled/published status. Unresolved entries stay unresolved and block release; they do not silently enable or disable runtime functionality.
2. A deterministic, cross-file environment-restriction detector using syntax and caller/alias analysis. This audit's lexical script is **not** that detector and must not be installed as a mandatory gate.
3. A reusable parity command comparing capabilities, allow/block/review decisions and response contracts under Development, Production and deployment configurations, using fixed synthetic inputs and no external calls.
4. An isolated actual-compiled-application stage. Use a sanitized child environment, blocked outbound access, synthetic adapters and protection from startup maintenance. Reuse existing isolation primitives only within newly approved scope; do not repurpose a running founder test environment. If safe execution cannot be established, return a blocker instead of importing Production against shared data.
5. Fail-closed integration in existing validation, release and pre-publication workflows, retaining strict type/localization/safety rules and fresh build/source-bound evidence.
6. A separate published-workflow checklist and founder/repository-admin action to require the CI check. No release or remote configuration change is included in this approval request.

### Affected implementation areas, not changed by this audit

Existing: `package.json`, `scripts/validate.sh`, `scripts/pre-publish-validate.sh`, `scripts/release-check.sh`, the current safety/type/localization contracts and relevant CI workflows. Reuse offline Feature Intelligence identifiers and discovery leads without activating its live integration.

Proposed additions: `shared/featureReleaseRegistry.ts`, `scripts/production-parity/`, `.github/workflows/production-parity.yml`, and focused registry/detector/gate tests. The audit classifications are not approved registry exceptions.

Required tests include missing/expired approvals, stale or wrong-build receipts, environment aliases, legitimate infrastructure and clinical holds, crashes/nonzero exits, deliberate behavior mismatches, blocked network/database access, compiled route availability, human/companion and professional-client isolation, EN/ES, unknown evidence and clinical conflicts. Safety checks must not be removed to make environments agree.

### Effort and decisions

Retain approximately **4–8 engineering days as a provisional remaining foundation estimate**, not a delivery promise. The largest uncertainties are safe full-compiled execution and the number of unresolved exception/coverage decisions. Feature-specific repairs, exhaustive live-device acceptance and actual publication are excluded; revise the estimate if the founder expands the first coverage tranche.

Decisions required before implementation:

- Approve or revise the registry/detector/gate foundation scope; no automatic feature releases or fixes.
- Confirm that unresolved restrictions and safety discrepancies block release rather than being grandfathered as approved.
- Review held sub-capabilities individually; keep Grocery phase approvals and other explicit clinical/experimental holds separate.
- Identify the repository administrator for the later required-CI-check configuration.

## Limits and stopping point

All findings describe this Development source revision, not the currently running published Production build. Static imports cannot prove complete reachability; dynamic configuration, external settings, provider evidence, aliases outside the searched patterns, native behavior and exact founder approval provenance remain gaps.

No full build, runtime regression, authenticated UI journey, native iOS/Android test or post-publication check was run. Existing assertions and startup protections remain unchanged. The audit delivers a reviewable inventory and priorities, not complete behavioral coverage of every candidate.

**Stopped at the mandatory founder checkpoint. The registry, detector and gate have not been implemented. The overall task remains incomplete pending that approval and subsequent implementation/verification.**
