# Release Typecheck Baseline

## Reviewed location-only refresh — 2026-11-16

The founder approved preparing the reviewed meal-discovery fixes for Production
runtime, resolving the reported release-check mismatch, and pushing GitHub `dev`.
The strict compiler still reports **109 existing diagnostics**. No diagnostic was
added, removed, filtered, suppressed, or changed in message, code, or column.

Source review and a fresh complete compiler capture established exactly two
line relocations:

| Source | Reviewed former location → current location | Diagnostic |
| --- | --- | --- |
| `client/src/pages/SocialRestaurantGuide.tsx` | `(565,55)` → `(608,55)` | Existing TS2322 recipe-filter callback inference |
| `client/src/pages/SocialFindMeals.tsx` | `(389,58)` → `(393,58)` | Existing TS2322 recipe-filter callback inference |

Reconstructing only those two former locations in the fresh, sorted, complete
109-diagnostic array reproduces the prior reviewed SHA-256 exactly:
`23386276a3c69dcf737e7a0b96d41142a7d66e5ce6aaae8e2d790cbd9e244af9`.
The current unmodified diagnostic array hashes to
`f35815894759a318412b3c26a05fed54432b0335d5ae4f84158ce144c2ca0133`.

Only fingerprint metadata was refreshed after this equivalence proof. The
compiler settings, strict safety slice, validator and acceptance rules remain
unchanged. A passing reviewed-debt gate is **not** a clean repository-wide type
check or evidence of authenticated live model generation.

## Reviewed integration refresh — 2026-10-31

The owner conditionally authorized an integration-branch refresh only after exact
historical comparison demonstrated legitimate fixes and no newly introduced
diagnostics. That condition was verified against the preserved Production source:

| Set | Count | SHA-256 |
| --- | ---: | --- |
| Historical Production | 120 | `283431248046ac278862cc53df08c7c583c71f9bb878f957a7380333358ab87f` |
| Reviewed integration | 118 | `a7f4fc91dbc777d1e4bcf367f76d03e38691d59d7be32770b3edf88465f0f717` |

Two TS2367 diagnostics were removed by equivalent simplifications of redundant
`label_review` comparisons in `ProductCatalogChoices` and `ShoppingProductPicker`.
Three existing diagnostics moved down two lines because of imports in
`SocialFindMeals` and `SocialRestaurantGuide`. No new diagnostic or changed full
message was found. Source-diff mapping and reconstruction reproduce the exact
historical fingerprint, including multiplicities.

Only count/fingerprint metadata changed. Compiler settings, diagnostic extraction,
and the validator's exact-match acceptance rule are unchanged. The Production
branch itself was not changed.

Complete original compiler outputs, the original baseline, source-location and
predicate-equivalence proofs are retained in
[`release-reviews/final-integration-gate-2026-10-31/`](release-reviews/final-integration-gate-2026-10-31/).

The repository-wide `npm run check` remains strict and is intentionally kept
outside the release build path until its historical contract debt is remediated.
The current reviewed diagnostic set is fingerprinted in
`scripts/release-typecheck-baseline.json`.

`npm run check:release-types` always runs the strict root compiler with the
same modern, non-incremental settings as `npm run check`. It passes only when:

1. the root check is clean; or
2. every root diagnostic exactly matches the committed reviewed baseline.

This means a new error cannot be hidden by the existing debt. A changed
diagnostic set—whether its total rises, falls, or stays the same—fails the
release check until the focused change has been reviewed and the fingerprint
has been deliberately refreshed.

The release check also runs the clean strict safety slice
(`npm run check:safety-types`) and both production build targets. Add a
safety-sensitive surface to `tsconfig.safety-check.json` before relying on it
for release validation.

## Reviewed metadata refresh — 2026-10-09

This Development-only refresh changes baseline metadata, not application code,
compiler configuration, diagnostic filtering, or the validator's acceptance rule.
Before editing the baseline, a fresh execution of the unchanged validator's root
compiler produced exactly the previously investigated diagnostic array, including
messages, locations, and multiplicities.

| Reviewed set | Count | SHA-256 of sorted diagnostic lines joined with LF |
| --- | ---: | --- |
| Previous baseline | 131 | `825f53e3cc39de1a1b197d3baafbe3ea115fc39ec598581f70a7d770d036231a` |
| Current baseline | 121 | `50e798581cf3afd89a08f1384f21a92592b7935248b0719e97dab3961c03f83b` |

### Ten removed diagnostics

These diagnostics were already absent in the investigated source snapshots.
No source changes were made as part of this metadata refresh.

| Source and former location | Code | Removed diagnostic |
| --- | --- | --- |
| `client/src/components/NewLogToMacrosButton.tsx(25,9)` | TS2353 | `fibrousCarbs` was not a known property of `MacroLogInput`. |
| `client/src/pages/SushiCreator.tsx(1436,61)` | TS2339 | `starchyCarbs` was missing from the nutrition object type. |
| `client/src/pages/SushiCreator.tsx(1436,82)` | TS2339 | `starchyCarbs` was missing from `MealData`. |
| `client/src/pages/SushiCreator.tsx(1437,61)` | TS2339 | `fibrousCarbs` was missing from the nutrition object type. |
| `client/src/pages/SushiCreator.tsx(1437,82)` | TS2339 | `fibrousCarbs` was missing from `MealData`. |
| `client/src/pages/craving-creator.tsx(1796,61)` | TS2339 | `starchyCarbs` was missing from the nutrition object type. |
| `client/src/pages/craving-creator.tsx(1796,82)` | TS2339 | `starchyCarbs` was missing from `MealData`. |
| `client/src/pages/craving-creator.tsx(1797,61)` | TS2339 | `fibrousCarbs` was missing from the nutrition object type. |
| `client/src/pages/craving-creator.tsx(1797,82)` | TS2339 | `fibrousCarbs` was missing from `MealData`. |
| `client/src/pages/fridge-rescue.tsx(552,79)` | TS2322 | `unknown` was not assignable to the recipe-description object type. |

### Four existing diagnostic relocations

Each diagnostic below retains its source path, column, code, and full message;
only its line number changed.

| Source | Previous → current location | Unchanged diagnostic |
| --- | --- | --- |
| `client/src/layout/AppLayout.tsx` | `(56,11)` → `(57,11)` | TS2339: `isAuthenticated` does not exist on `AuthContextType`. |
| `client/src/pages/lifestyle/GatheringsPage.tsx` | `(68,10)` → `(69,10)` | TS2300: Duplicate identifier `useCopilotPageExplanation`. |
| `client/src/pages/lifestyle/GatheringsPage.tsx` | `(90,3)` → `(91,3)` | TS2300: Duplicate identifier `imageUrl`. |
| `client/src/pages/lifestyle/GatheringsPage.tsx` | `(113,3)` → `(114,3)` | TS2300: Duplicate identifier `imageUrl`. |

All other diagnostic lines match exactly. This is not a count-based allowance:
any nonempty unreviewed set still fails even when its count is at or below 121.
The strict root compiler still reports the 121 reviewed diagnostics; passing the
release baseline gate does not mean the repository-wide compiler is clean.

### Post-refresh Development validation

- The complete `npm run release-check` targeted the Development preview domain:
  client build, server build, strict safety typecheck, and root fingerprint gate
  all passed. Its final summary was **11 passed, 2 warnings, 0 failed**.
- All ten relevant Jest suites passed: **268 passed, 0 failed, 0 skipped**.
  The standalone Human Food Context contract also completed successfully.
- The byte-for-byte unchanged validator was exercised in an isolated temporary
  directory using the captured root compiler output and a real compiler-produced
  TS2322 (`number` assigned to `string`) from a separate temporary probe file.
  The unchanged 121-diagnostic control passed. Adding the new diagnostic failed
  at 122 total; replacing an existing diagnostic failed at 121 total; removing
  two existing diagnostics and adding the new one failed at 120 total. These
  rejection scenarios did not change application files or compiler configuration.
- Both release-script warnings were unauthenticated meal POST probes without an
  Origin header. A Development follow-up probe confirmed
  `403 CSRF_ORIGIN_REJECTED` without Origin and `401 AUTH_REQUIRED` with the
  matching Development Origin. The release script was not modified; its two
  warnings remain visible rather than being suppressed or counted as passes.
- Additional non-failing tool warnings remain: stale Browserslist data, mixed
  static/dynamic imports, large client chunks/server output, deprecated ts-jest
  options, and Jest's configured forced exit for open connection handles.

The baseline mismatch is resolved. Development validation passes with the
documented smoke-probe warnings and 121 reviewed root diagnostics still present.
This is not a claim of a clean root compiler, authenticated live AI generation,
or Production verification. No database/account changes, push, Production
changes, or publishing were performed.

## December 3, 2026 — Grocery product intelligence reconciliation

Owner explicitly authorized the fingerprint-only correction following
manual historical-source and current-source diagnostic comparison.

- Historical source examined: `db0cdae09`.
- Diagnostic count: 103 historical and 103 current.
- Location-normalized diagnostic comparison: zero added or removed
  diagnostic entries, including multiplicities.
- Existing TS2459 diagnostic in QuickLogMacrosButton.tsx moved from
  line 5 to line 6, column 15.
- Existing TS2322 diagnostic in SocialRestaurantGuide.tsx moved from
  line 616 to line 618, column 55.

Previously recorded fingerprint:
`4e41d794c5e4a3fbcb74619c61a882c0f2a729363549f7e04477fea9b4cbe900`

Historical source fingerprint reproduced in the current environment:
`20bfc316792d50359c733c49c0b7df563d633d69a414bdb1a5f413eef12e6bdf`

Authorized current fingerprint:
`df62948f873fdf3eb06fdb9a9b43960a6375dc9d3c0984d91b155fd5c9dc478a`

Limitation: the previously recorded historical fingerprint was not
reproduced exactly. Its discrepancy remains unexplained. The owner
authorized the correction based on the historical-source comparison
and unchanged location-normalized diagnostic set, not an exact
reconstruction of the previously recorded fingerprint.

Only diagnosticsSha256 was changed. Diagnostic count, compiler
configuration, validator, diagnostic extraction, and acceptance
requirements were not changed. No diagnostics were suppressed.

The unchanged release-type validator subsequently passed with exactly
103 diagnostics, including after the product assessment runtime-parity
corrections and regression tests.

Temporary investigation evidence:
- `/tmp/mpm-approved-typecheck.log`
- `/tmp/mpm-release-typecheck-corrected.log`

These temporary files are not durable repository artifacts.

This reconciliation does not establish a clean root TypeScript build,
authorize future baseline refreshes, or authorize Production release.

### 2026-12-08 — Reviewed location-only fingerprint refresh

- Diagnostic count remains 103.
- SocialRestaurantGuide.tsx TS2322 relocated from (618,55) to (620,55) following shared cuisine localization integration.
- All diagnostic messages, codes, columns and multiplicities remain unchanged.
- Previous fingerprint reproduced exactly by reversing the single line relocation.
- Previous SHA-256: 02c5256f3a9999fda0604464d31cffe24f971965c1c7d5deb77d62eb1feca41e
- Updated SHA-256: 33a817283858ec13137337861737ff19400a4f0ff4c227414c547e89de77bb06
- Compiler configuration and release validator remain unchanged.
- Read-only investigation duration: 529 seconds.


### December 9, 2026 — Getaways localization line displacement

The reviewed diagnostic count remains 103.

An added localization resolver import in
client/src/pages/SocialRestaurantGuide.tsx moved the existing
TS2322 diagnostic from line 620:55 to 621:55.

Read-only investigation confirmed zero added, removed,
or changed diagnostic messages. Reversing only that line
displacement reproduced the previous SHA-256 exactly.

Previous fingerprint: 33a817283858ec13137337861737ff19400a4f0ff4c227414c547e89de77bb06

Current fingerprint: 3d6c8fd1ec58044a5f2c8a8e7d06bc104d5bcbafc67a6689c217c9f28ecf0880

Investigation duration: 173 seconds.
No additional TypeScript debt accepted.
