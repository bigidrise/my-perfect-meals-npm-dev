# Product Scan restoration — Development checkpoint

## Status and release boundary

Implemented in the Development workspace and restarted the existing application
workflow. This is a **live-testing checkpoint, not a Production-ready approval**.
No push, merge, publication, deployment, account-profile mutation or database
migration was performed. No barcode capability was added.

Checkpoint work took approximately **31 minutes**, measured from receipt of the
authorization attachment at 04:35:46 UTC on December 5, 2026 to the checked
Development state at approximately 05:06:29 UTC. Times correspond to the evening
of December 4 in America/Chicago.

## Root causes

- A later verification wrapper replaced model-proposed alternatives with catalog
  results without preserving a reliable category-based, comparative scan flow.
- Category recognition could fall back to the exact branded scanned name.
- Conflict handling conflated a nutritional grade with suitability and hid grades.
- Comparative-benefit computation had been disabled for discovery generally.
- Photo extraction requested ingredients, but not structured Nutrition Facts
  measurements. Ingredients alone cannot substantiate quantitative comparisons.

## Implementation

### Assessment and evidence

The existing vision request now also transcribes a visible Nutrition Facts panel.
Nutrient rows must contain their claimed values and units; serving normalization
requires printed mass or volume. Raw row statements and serving evidence are
retained. Unknown quantities are not replaced with zero.

The scan nutrition-grade gate requires usable energy, protein, carbohydrate,
fat and sodium measurements; shared plausibility and contradiction checks apply.
A missing panel, low-confidence capture or contradictory required measurement
does not become a fabricated A/B/C/D grade.

An independently supported nutritional grade can remain visible alongside a
separate allergy/dietary restriction and a skip verdict. Specific authoritative
conflict explanations remain visible. A missing grade no longer means that an
otherwise successful label assessment failed altogether.

### Alternative discovery

The existing analysis request returns schema-validated, unbranded culinary search
hints: food category, intended use, form and possible substitute categories.
This adds **no separate AI reasoning request**. Hints do not establish identity,
nutritional evidence, safety, medical rules or active protocols.

Substitute categories must refer to an actual stored allergy/diet/avoidance, and
the existing positive-ingredient scanner must establish an original-product
conflict before those substitution hints are used. Candidate products still pass
through existing catalog identity, ingredient, profile and clinical checks.

Up to three actual alternatives can be returned. Known conflicts remain excluded.
Products lacking necessary evidence are not promoted into verified choices.
Existing review-only/catalog-reference statuses and package warnings remain;
these are not a declaration of allergen absence or permission to consume.

Product Scan searches beyond the first acceptable products, within the existing
40-inspection, 24-evaluation and six-page budgets. Its default provider order
prioritizes USDA before OFF; the existing provider transport and rate-limit
handling remain authoritative. Partial provider failures do not pad results.

### Comparisons and presentation

Scan-specific benefits compare an alternative to the captured scanned package,
not an arbitrary catalog peer. They require a meaningful difference in an
already-authorized nutritional priority, equivalent bases and compatible food
forms/preparation. Dried-versus-canned, unknown preparation and unsupported
mass/volume conversions cannot establish an advantage.

Mandatory dietary/allergy substitutions can instead supply a supported functional
reason for reviewing a replacement. Reasons and comparison evidence stay inside
Product Details. Primary cards retain actual protein/carbohydrate amounts.
Generic discovery ranking and legacy-panel visibility were not restored.

English/Spanish messages explain insufficient evidence, unfinished provider
research, no demonstrated improvement and no appropriate verified alternatives.
A visible bilingual notice separates nutritional grades from safety clearance.

## Changed files

### Application
- `shared/productScanResearch.ts` — search-hint schema and scan-only instructions.
- `server/services/productDiscovery/productScanResearch.ts` — captured-label
  validation, search-intent projection and reference-based comparisons.
- `server/services/ingredientScanService.ts` — existing OCR/analysis integration.
- `server/services/productDiscovery/developmentGroceryVerification.ts` —
  independent assessment, scan discovery and specific restriction handling.
- `server/services/productDiscovery/findProductDevelopment.ts` — opt-in scan
  category retrieval and meaningful-alternative filtering.
- `server/services/productDiscovery/catalogShoppingOptionsDevelopment.ts` —
  typed propagation of the scan-only option.
- `server/routes/biometricsRoutes.ts` — Product Scan's explicit by-name fallback
  context; authentication/access middleware retained.
- `client/src/lib/photoIngredientCapture.ts` — typed scan-research outcomes.
- `client/src/components/biometrics/IngredientIntelligenceSheet.tsx` —
  scan-only feedback, grade notice and fallback context.
- `client/src/components/shopping/ProductRecommendationExplanation.tsx` —
  keep the scan rationale inside existing Product Details.
- `client/src/i18n/locales/en.json` and `es.json` — fixed bilingual copy.

### Verification and documentation
- `server/tests/productScanRestoration.test.ts` — 21 deterministic regressions,
  including preservation of the shared companion flow.
- `server/tests/developmentGroceryVerification.test.ts` — an ingredients-only
  fixture no longer asserts an evidence-supported nutritional grade.
- `server/tests/groceryScanReliabilityC2.test.ts` — supported-grade fixtures now
  include actual structured nutritional evidence.
- `client/src/lib/__tests__/phaseHIngredientSheet.test.tsx` — bilingual feedback,
  independent allergy/grade rendering, Details-only rationale and discovery isolation.
- `.agents/memory/grocery-coach-meal-card-workflow.md` — founder's scan-only
  comparison and shared-workflow preservation boundary.
- This checkpoint report.

## Verification results

### Deterministic tests

The directly affected ten-suite set has **318 passing tests**, verified across
the broad run and focused reruns after fixes. It includes:

- Dairy milk plus milk allergy; milk plus tree-nut allergy.
- Vegan cheese, vegetarian patties and pescatarian patties.
- Cardiac sodium and diabetic added-sugar guidance.
- Acceptable originals with demonstrated alternatives.
- Branded sauce category recognition and late-page improvements.
- Missing/contradictory nutrition, invalid serving conversion and low confidence.
- Missing catalog ingredients, rate limiting, partial availability and fewer than
  three alternatives.
- Unknown/different preparation, English/Spanish presentation and preservation of
  simplified generic discovery.
- The full photo-analysis adapter with mocked vision/model responses and real
  deterministic catalog/profile verification logic.
- Production-mode and Development-mode fixture execution with no new environment gate.

No real customer profile or shared database was used for these scenarios.
These are deterministic fixture/adapter tests, **not live camera/provider tests**.

The expanded twelve-suite run initially reported 398 passing and 32 failing
tests. Four failures concerned the new pagination fixture or old ingredients-only
grade fixtures; these were corrected and their two suites rerun: **71/71 passed**.
The remaining **28 pre-existing failures** are:

- One ordinary-product ranking expectation in `practicalProductSelection.test.ts`.
- Twenty-seven older Shopping contracts in `shoppingFindProductIntegration.test.ts`.

Both groups were reproduced by executing the same tests with the checked-in HEAD
versions of the three shared discovery modules via a temporary test transformer.
The working source was never rolled back. The temporary transformer was removed.
Their runtime policies/expectations were not rewritten to obtain a green report.
An additional companion-isolation test passed after the shared OCR scope was
explicitly restricted to human Product Scan. Across the verified current results
this is 403 passes and 28 baseline failures, not a fully green expanded suite.

### Static, integrity and runtime checks

- Release type gate: **passed against the reviewed 103-diagnostic baseline**;
  this is not a claim that the repository has zero TypeScript debt.
- `git diff --check`: passed.
- Critical-source verification: **not green**. It reports ten pre-existing
  checksum differences and the already-missing legacy `client/src/pages/Planner.tsx`.
  None of those protected files was edited; checksums were not refreshed.
- Existing safe-start Development workflow restarted successfully. Startup
  confirmed maintenance/migrations were suppressed.
- `/shopping-list-v2`: HTTP 200 after startup.
- Unauthenticated Product Scan mutation: HTTP 403; protection was not bypassed.
- Narrow mobile screenshot reached the boot/loading view only. It does not verify
  signed-in Product Scan rendering or interaction.

## Platform impact assessment

| Area | Status |
| --- | --- |
| Help text, errors and translations | Applicable; scan-only bilingual copy and tests added |
| Clinical/dietary/account safeguards | Applicable; existing catalog/profile gates retained and synthetic scenarios tested |
| Navigation/routes/deep links | No new destinations; existing page HTTP check and protected endpoint check only |
| Subscription/access controls | No entitlement changes; existing middleware retained |
| Profile/settings | No profile writes or activation changes |
| Onboarding/dashboard/notifications | Not applicable; no changes |
| App Library/Academy | No new entry or education flow introduced; no changes |
| Copilot/Ask Chef | Not applicable to this targeted correction; no activation or knowledge wiring |
| My Perfect Gatherings/builders/macros | Outside scope and unchanged |

## Remaining verification and limitations

1. **Founder live Product Scan testing and approval remain required.** Verify the
   actual camera/label, provider results and a real signed-in scan.
2. Full Nutrition Facts and ingredients must be visible/readable for supported
   nutritional grading. A front-label photo, ingredients alone or model product
   knowledge is not a substitute for missing nutritional evidence.
3. Some alternate products remain explicitly review-only where governed rules,
   current-package declarations or cross-contact evidence are unavailable.
4. No improvement is claimed when equivalent measurements/preparation cannot be
   established. No density or serving conversion is invented.
5. Provider coverage, semantic-category recognition and bounded search can yield
   fewer than three options. Availability is not retailer stock confirmation.
6. Signed-in desktop/tablet/mobile layout, keyboard/touch behavior and actual
   native iOS camera/safe areas remain **unverified**. The existing sheet still
   owns its scrolling and insets; no new scroll container or navigation was added.
7. No compiled Production build or Published Development end-to-end test was
   performed in this checkpoint. Runtime fixture parity is not compiled-build proof.
8. The 28 baseline test failures and existing source-integrity warnings prevent
   an unqualified release-ready claim.

Stop here for Development testing. No publishing or Production promotion is authorized.
