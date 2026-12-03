# Recipe Maker serving and Favorites Shopping repair

## Scope and behavior

- Requested servings are carried as numeric recipe yield, with recipe-total
  ingredient and nutrition bases. The existing creator scaling is applied once.
- Recipe Maker previews label yield and whole-recipe nutrition. Favorites show
  known yield, per-serving nutrition, and full-recipe ingredient amounts.
- Recipe Maker capture/save snapshots preserve customization and serving data.
  Save signatures include recipe content/yield so an older Favorite lacking
  metadata is not silently returned in place of a newly generated recipe.
- Reopening persisted results restores servings, adaptation, protein, preparation,
  and cuisine choices for subsequent requests.
- Removed the extra serving-count input and confirmation button from Shopping.
  Historical saved recipes can use the explicit `as_listed` transfer basis,
  which stores no invented yield and applies no scaling. Unknown ingredient
  quantities remain blocked; explicit scaling still requires a known yield.
- Existing structured-transfer activation, aggregate-endpoint fallback,
  acknowledgements, ownership, receipts, rollback, and repeat protection remain.
- No migration, real-member mutation, paid-provider request, publication,
  commit, push, or merge was performed. Only the main Development workflow was
  restarted with its existing safe-restart and account-maintenance flags.

## Changed files

Runtime:
- `client/src/components/InspirationCaptureModal.tsx`
- `client/src/components/MealShoppingAction.tsx`
- `client/src/components/SavedMealRow.tsx`
- `client/src/i18n/foodWorkflowCopy.ts`
- `client/src/lib/mealMacroSnapshot.ts`
- `shared/mealShoppingSelection.ts`
- `shared/recipeMakerCustomization.ts`
- `server/routes.ts`
- `server/routes/inspiration.ts`
- `server/services/formatCreatorRecipe.ts`
- `server/services/servingScaling.ts`

Verification:
- `client/src/lib/__tests__/mealShoppingFlow.test.tsx`
- `client/src/lib/__tests__/shoppingReleaseLocalization.test.tsx`
- `scripts/tests/meal-shopping-transfers.isolated.mjs`
- `server/tests/inspirationCaptureExtractedDescription.test.ts`
- `server/tests/recipeMakerCorrections.test.ts`
- `server/tests/recipeMakerServingContinuity.test.ts`
- `server/tests/servingScaling.test.ts`

This report and the existing meal-card shopping policy memory were also updated.

## Verification and limits

- **182 tests across 10 targeted Jest suites passed**, counting the latest result
  per suite, not repeat executions. Includes counts 1/2/3/4/6, mocked capture/save,
  JSON restoration, canonical macro handoffs, structured and aggregate Shopping,
  missing-yield legacy cards, and real English/Spanish translation interpolation.
- **31 isolated PostgreSQL/WASM checks passed**, including real SQL persistence,
  durable repeat receipts, rollback, owner separation, no double scaling, and
  the compiled production-mode Shopping router. The application database was
  not used for these checks.
- Strict root TypeScript: **103 diagnostics before and 103 after**, with no new
  diagnostic messages. The compiler and reviewed baseline were not weakened or
  refreshed. This is not a clean type check or a passing release-baseline claim.
- Production-mode Vite client and esbuild server builds passed using temporary
  output directories. The client check did not copy the public asset directory.
  No production server was launched.
- Development startup safety tests passed. The restarted application served
  `/api/health` and `/saved-meals` with HTTP 200 on port 5000.
- Actual Favorites click handlers were exercised in React tests with mocked
  network and navigation. Authenticated live generation/save/reload/navigation
  on the shared database was **not** exercised. No new AI calls were introduced.
- Desktop/tablet/mobile wrapping and unchanged inset/scroll ownership were
  inspected, not interactively verified on signed-in pages. The screenshot
  browser did not reach an authenticated card. Native iOS remains **unverified**.
  Recipe Maker retains its existing dialog scroll container and inner safe-area
  padding; Saved Meals retains page-owned header insets. No inset/container added.
- Existing Jest React `act` and ts-jest configuration deprecation warnings remain.

## Platform impact assessment

| Area | Status | Assessment |
| --- | --- | --- |
| Backend/core | Applicable | Serving serialization and existing transfer validation changed; no new endpoints or migrations. |
| Copilot | Not applicable | Paused; no knowledge or action activation. |
| Ask Chef | Not applicable | Existing feature correction; no new navigation or handoff. |
| App Library | Not applicable | Existing feature and routes retained. |
| Academy/certification | Not applicable | No new learning workflow or professional authority. |
| Onboarding/first use | Not applicable | Existing pre-generation choices retained, not replaced. |
| Dashboard shortcuts | Not applicable | Existing Recipe Maker entry retained. |
| Profile/settings | Not applicable | No preferences or saved profile targets changed. |
| Entitlements | Applicable | Existing authentication/access and activation checks preserved; isolated checks cover denial. |
| Navigation/deep links | Applicable | Existing Favorites-to-Shopping path tested with mocked navigation; signed-in click-through outstanding. |
| Notifications/reminders | Not applicable | No behavior changed. |
| Help/errors/translations | Applicable | Serving/basis labels translated in English/Spanish; unwanted yield-entry controls removed. |
| Clinical/diet/ownership | Applicable | No governance or clinical calculations changed; canonical evidence, ownership and fail-closed quantities preserved. |
| Release notes/pro tips | Requires follow-up | No customer release or automatic educational prompt was activated; assess only with release approval. |

## Production readiness

Implemented and automatically verified in Development, **not approved for
Production release**. Required before Production: authorized signed-in end-to-end
verification on isolated records, responsive card review, native iOS review,
and the existing release gates. Older unquantified ingredients are not guessed
or silently accepted; this repair does not regenerate or alter historical meals.

## Follow-up: breakfast taco photo rejected during generation

Both reported Development requests reached the variety engine with two servings.
Before and after Anti-Inflammatory was switched off, the engine logged
`category=meal; dish=tart`, then returned zero accepted options and HTTP 422.
The extracted photo descriptions contained breakfast tacos and the phrase
“start to your day.” The dish-family extractor used substring matching, so
`tart` inside `start` won before `taco`. Its existing identity check then required
the wrong dish family. This failure was upstream of recipe-total formatting.
Raw provider candidates were not logged, so this establishes a deterministic
classification defect, not proof that every candidate passed every other check.

Changes:
- `server/services/unifiedMealPipeline.ts`: match complete dish nouns and their
  regular plurals, not fragments inside other words; similarly bound tart/pie
  dessert detection. Keep noun priority, genuine dish identity validation,
  clinical/allergy/diet validation, retry budgets and provider calls unchanged.
- `server/tests/craving-creator-dish-identity.test.ts`: add photo-description,
  plural, category, wrong-dish and vegan rejection regression cases.
- This existing report records the follow-up without duplicating impact reports.

Verification:
- 124 tests passed across five suites: dish identity (38), Recipe Maker
  corrections (34), serving continuity (14), capture/save routing (23), and
  Try 3 More restoration (15).
- Tests ran with no database/provider credentials, and mocked storage, database,
  image and provider boundaries where imported. Capture/save routing is fixture
  HTTP verification, not a live account or live model generation.
- Initial new tests required exposing the category helper through the existing
  test-only exports. One test invocation also included a nonexistent server path
  for the client Try 3 More suite; that suite was located and run successfully
  at its actual client path. Neither setup failure was counted as a pass.
- Production server bundle compiled successfully to temporary output; no
  published runtime was modified or executed.
- Full-root TypeScript still reports 103 existing diagnostics (compiler exit 2).
  Compared with the preceding serving-repair check, the diagnostic multiset
  is unchanged after removing source positions. No compiler configuration,
  baseline or acceptance gate was changed; this is not a clean type-check pass.
- Development restarted using its unchanged safe-start command; health HTTP 200.
  A narrow mobile screenshot reached the loading splash only, not Recipe Maker.
  Authenticated live generation, signed-in click-through, responsive recipe
  review and native iOS remain unverified.

Platform assessment from the preceding table still applies. This follow-up
changes backend dish classification only: no UI, routes, navigation, settings,
entitlements, translations, curriculum, notifications, or assistant knowledge
changed. Clinical/dietary safeguards are applicable and preserved; new negative
tests exercise existing wrong-dish and vegan rejection. Safe-area and scroll
ownership are unchanged. Production readiness remains **not approved** pending
the existing live verification and release gates. No account settings or saved
recipes were changed, and no additional AI calls were introduced.

## Follow-up: correctly recognized tacos and muffins still rejected

The subsequent Development logs showed `dish=taco` and `dish=muffin`, each
returning zero accepted candidates before serving formatting. The preceding
classifier fix was present, but was not sufficient for successful generation.
Those member requests did not log individual preflight reasons, so their exact
provider payloads cannot be reconstructed.

### Reproduced cause and correction

No-save, real-model diagnostics used synthetic dish descriptions, the actual
prompt builders, and the unchanged measurement/sanity/preparation validators.
No account context, database, image provider, save endpoint or member recipe was
used. Both categories reproduced rejection:

- Taco candidates used `each` for tortillas and unsized `eggs`. Tortilla counts
  are unsupported by the existing generated-measurement validator; counted
  fresh eggs require a named size.
- Muffins also supplied batch-sized flour/sugar quantities while the generation
  stage expects one serving. Those quantities failed existing sanity limits.
- The shared measurement examples used unsized eggs, while another creator
  instruction prohibited `each` altogether. A generic retry repeated the
  incomplete guidance instead of identifying failed ingredient rows.

The correction is specific to the two variety prompt builders. It preserves
shared unit guidance, lean-cut defaults and the supplement scoop exception, but
aligns egg examples with required size evidence, asks for measured mass/volume
for non-egg counts, and explicitly keeps ingredients **and** nutrition at one
serving until the server scales the selected yield. The existing retry receives
bounded, row-specific measurement feedback. No quantities are repaired after
generation; invalid outputs remain rejected. No validator, clinical rule,
allergen rule, model, token limit, retry count or runtime provider call was added
or relaxed.

Candidate preflight now logs aggregate stage counts and reason codes only:
invalid generated measurements, implausible individual-serving quantities, or
preparation inconsistency. The new diagnostic does not log photo text, ingredient
rows, profile information or account identifiers.

### Files and verification

Changed in this follow-up:
- `server/services/unifiedMealPipeline.ts`
- `server/tests/recipeMakerMeasurementRecovery.test.ts`
- `.agents/memory/recipe-maker-product-expectation.md`
- This existing report.

307 unique tests passed across ten suites, using credential-free child test
environments and a synthetic OpenAI key for the mocked client. Coverage includes
real generator/retry/normalization logic, observed invalid measurements, recovery
to verified measurements, three-serving serialization, valid-candidate survival
alongside malformed output, fail-closed exhaustion, existing GLP-1 rejection, ingredient integrity,
preparation consumers, dish identity and capture/save routing. Tests do not
replace authenticated live account verification. An initial assertion assumed a
metric-only explanatory sentence existed in the imperial source; it was corrected
to assert the actual shared contract; the final recovery suite has eight passing tests.

Six explicit real-provider diagnostic calls were made in total during this
investigation, separate from automated tests and normal runtime requests. The
final source-extracted generation attempt returned three taco candidates and
three muffin candidates, each passing the unchanged measurement, quantity
sanity, and preparation checks on the initial attempt. These synthetic checks
did **not** exercise the founder's complete clinical profile, the photo scanner,
Favorites persistence, or signed-in browser controls. They are evidence of
ingredient-contract recovery, not final personalized clinical clearance.

The production-mode server bundle compiled to temporary output. The full-root
TypeScript comparison during this repair reported the same 103 pre-existing
diagnostics (compiler exit 2), unchanged after source-position normalization.
No baseline or compiler gates were changed. A final short-circuit guard preserving
malformed-candidate rejection was additionally checked by the recovery/consumer
suites and the final production bundle; the full-root compiler was not repeated
after that guard. Development was safely restarted with the final source using
its unchanged safe-start command; health returned HTTP 200. The narrow dashboard
screenshot showed the loading splash, not an authenticated Recipe Maker.

The previous platform-impact assessment remains applicable: backend/core and
clinical/dietary safeguards are applicable; no public UI, navigation, settings,
entitlements, notifications, translations, assistant knowledge, Academy or
onboarding changes were made. Existing modal safe-area and scroll ownership are
unchanged. Signed-in navigation, responsive recipe rendering and native iOS
remain unverified. Production readiness remains **not approved**. No real member
recipes or account settings were changed, and nothing was committed, pushed,
merged, published or deployed.

## Follow-up: Create a Dish Shopping and Grocery Coach quantity recovery

The owner reported two distinct Shopping failures and authorized fixing both
in Development. Neither correction activates the guarded selection-transfer
system or executes a shared-database migration.

### Causes and changes

- Create a Dish's individual card used only the newer guarded transfer path.
  It now opts into the same existing-endpoint, add-and-view behavior as Favorites.
  A confirmed save precedes navigation to `/shopping-list-v2`; the selected
  recipe alone is transferred, with its original serving multiplier. Other
  creators' activation policy is unchanged.
- Grocery Coach's saved cards could contain a quantity such as `to taste`.
  Shopping correctly rejects unquantified requirements. Instead of permanently
  disabling Shopping for a named ingredient, Grocery Coach Favorites can now
  open an explicit quantity review for only the unresolved rows.
- Nothing is sent on opening or cancelling that review. Confirmation requires a
  positive numeric amount and a unit, then runs the unchanged whole-selection
  validator. Known ingredient amounts are retained, no ingredient is omitted,
  and unknown recipe yield remains unknown. The correction affects only the
  shopping requirement, not the saved recipe, servings, nutrition or clinical
  validity. Missing ingredient identity still fails closed.
- The quantity-review context is scoped to the current account and recipe.
  Metadata retains ingredient requirements and product evidence while the
  current shopping contribution records the explicitly confirmed amount.
- Grocery Coach's existing generation prompt now explicitly asks for measurable
  full-recipe amounts in both owned and needed ingredients, including herbs and
  garnishes. This instruction reduces incomplete future output but does not
  guarantee model compliance; quantity validation and recovery remain necessary.
  No additional AI call or automatic repair/retry loop was added.

### Files

- `client/src/components/MealShoppingAction.tsx`
- `client/src/pages/lifestyle/CreateDishPage.tsx`
- `client/src/components/shopping/GroceryCoachShoppingQuantityReview.tsx`
- `client/src/lib/groceryCoachShoppingQuantities.ts`
- `client/src/i18n/consumerFeatureCopy.ts`
- `server/routes/groceryCoach.ts`
- `client/src/lib/__tests__/mealShoppingFlow.test.tsx`
- `client/src/lib/__tests__/groceryCoachShoppingQuantities.test.ts`
- This existing report.

### Verification

- **94 offline tests passed across four suites**, including the shared shopping
  flow, quantity recovery, inherited card actions, and Recipe Maker serving
  continuity. Tests use synthetic records and mocked transport; live network
  access is forbidden. They do not establish live database persistence.
- Clicked the actual shared Shopping control in DOM tests: inactive transfers
  use the existing endpoint; navigation waits for acknowledgement; quantity
  review requires confirmation; cancellation sends nothing; changing accounts
  closes review; all recipe ingredients retain their amounts without double
  scaling. Existing repeat protection, save failures, canonical translations
  and professional-workspace exclusion remain covered by the shared suite.
- Targeted English/Spanish resource tests passed for the new review copy and
  interpolation variables. Actual Spanish screen rendering remains unverified.
- Full root TypeScript comparison: **103 diagnostics before and after**, exit 2.
  Diagnostic messages/codes/files/multiplicities match after ignoring source
  positions. No baseline, compiler option, suppression or acceptance rule changed.
  This is not a clean root check or an approved release gate.
- Production-mode Vite client build and esbuild server bundle passed.
  The first client build invocation used the wrong working directory and failed
  to locate `index.html`; the project's actual client-directory build then passed.
  Existing chunk-size/Browserslist warnings remain.
- Development restarted once using its unchanged safe-start workflow.
  Startup logs confirmed migrations, seeding and background maintenance were
  suppressed. Development health returned HTTP 200. No live account shopping
  writes were performed for verification.
- `/saved-meals`, `/lifestyle/create-a-dish` and `/shopping-list-v2` route
  registrations were inspected. DOM click tests cover the transport and
  navigation callback, not authenticated route rendering or real back navigation.
- The 390×844 app-preview capture showed the unauthenticated loading splash,
  not the changed card or review dialog. Signed-in desktop/tablet/mobile layout,
  keyboard/touch interaction and live persistence remain **unverified**.
- The new review reuses the existing Radix dialog portal/focus behavior and
  leaves page/header/navigation safe-area ownership unchanged. Its dialog
  content owns its single scrolling region, limited to 80dvh, with horizontal
  margins and stacked narrow-screen fields. Native iOS safe areas, keyboard
  resizing and device behavior are **unverified**, not passed by source inspection.

### Platform impact assessment

| Area | Status | Assessment |
| --- | --- | --- |
| Backend/core | Applicable | One prompt instruction; no new routes, migrations or provider calls. |
| Copilot knowledge/actions | Not Applicable | Paused; no activation or assistant actions added. |
| Ask Chef knowledge/navigation/handoffs | Not Applicable | Existing destinations unchanged; no new assistant capability. |
| App Library | Not Applicable | Repair inside existing tools, not a new product entry. |
| Academy | Not Applicable | No course or tutorial behavior changed. |
| Onboarding/first-use | Not Applicable | No onboarding changes; recovery is local to the affected card. |
| Dashboard shortcuts | Not Applicable | No shortcut or dashboard change. |
| Profile/settings | Not Applicable | No preferences, protocols or stored recipes rewritten. |
| Subscription/access | Applicable | Existing auth, capability and professional-role boundaries retained. |
| Navigation/deep links | Requires Follow-up | Existing route registration and mocked click navigation verified; signed-in route/back behavior outstanding. |
| Notifications/reminders | Not Applicable | No notification/reminder changes. |
| Help/errors/translations | Applicable | Local review instructions and matching English/Spanish resources tested. |
| Clinical/dietary/ownership | Applicable | No policy or validator relaxed; explicit shopping amounts do not revalidate recipe nutrition. |
| Responsive/native | Requires Follow-up | Existing layouts reused; live viewport and native verification outstanding. |

**Production readiness is not approved.** Source corrections and automated
checks are complete in Development; authenticated customer-facing acceptance,
actual affected-card persistence, responsive review and native iOS remain
outstanding. No Production changes, commits, pushes, merges, publishing or
deployment were performed.
