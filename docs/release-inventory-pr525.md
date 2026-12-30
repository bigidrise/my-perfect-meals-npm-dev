# Release Inventory: Pull Request #525 and Safety Pull Request #526

Prepared December 30, 2026. Nothing has been merged, synchronized or published.

#525 holds 53 commits and 364 files that `production` (commit d066b9edb) does not have. It is unchanged and preserved.

**How to read "applies cleanly":** the group's commits apply to current `production` (documentation and agent files ignored). It does **not** mean the group was tested, type checked or reviewed there.

## Ready for your review

| Item | State |
|---|---|
| Child meal safety blocks and Parent's Corner pause (#526) | 10 files, no database changes. 73 targeted tests passed on the branch. Adds no type diagnostics. Screens not checked signed in |

## Completed in Development, possible separate releases (each still needs its own tests and review)

| Group | Commits | Applies cleanly | Database | Before release |
|---|---|---|---|---|
| Founding Partner and Business Start copy, organization requirement prompt | 95b268174, 974a56c82, f3f26a0ec, 30453442a | Yes | None | Localization check, signed-in look |
| Sheet and profile styling, medical sources text | f4980980c, 2035b171d | Yes | None | Visual check |
| Expanded dietary restriction guardrails | 10ee27a62 | Yes | None | Its safety tests; these can block more foods |
| Meal board slot guidance | af5da2a43 | Yes | None | Board tests |
| Ask Chef history limited to the member's own conversations | a7a7e4659 | Yes | None (uses existing columns; confirm in Production) | Isolation tests. Also carries unused child-coach scaffolding |
| Development startup lock and test database isolation | dbf2690bd, 83b8e169e, 50f7a1edb | Yes | None | Confirm it cannot stop a Production start. Changes what the barcode browser check needs (below) |
| Getting Started card change only | b3e5fc73e | Yes, alone | None | Depends on the wider Getting Started rollout |

## Completed or partly complete, not separable yet

| Group | Why |
|---|---|
| Body composition and macro calculator | Conflicts with `production`. **Database change** |
| Getting Started rollout | Conflicts. Intended for Development only so far |
| Thin liquid calorie estimate fix | Conflicts; depends on earlier work |
| Shopping list and coach changes | Conflicts with `production` |
| Pregnancy setup dialog | Pregnancy visibility is on a safety hold. Do not release |
| Client component cleanup (997791952, 52 files) and remaining small edits | Not assessed |

## Unfinished: do not release

| Item | Why |
|---|---|
| Nutrition Foundation (all phases) | 35 of 42 synthetic recipes and 77 of 82 test-file lists were incomplete, which blocks logging. Some generators skip the check. Screens not checked signed in |
| Parent's Corner specialization architecture | Foundation only; coaching stays off |

Groups not listed above (menu, recipe capture and smaller fixes) have not been assessed.

## Database changes in #525
- `ALTER TYPE scan_method ADD VALUE IF NOT EXISTS 'Calculator Estimate'`, with a schema and validation change. It runs at Production server start (`server/prod.ts`). I did not find it in `server/index.ts`. Adding an enum value is not easily reversed, and Development and Production have shared one database, so check what is already applied before release.

No other migration files are in the difference.

## Failed checks: causes

### Localization (#525): 54 failures
Run the way GitHub runs it for a pull request, current `production` and #526 have **0**. All 54 come from #525's branch:
- 49 protected clinical or safety strings changed or removed without clinical review. Most: OnboardingV3 (9), AcademyLandingPage (5), SafetyPinModal (4).
- 1 clinical source (AcademyHome) needs renewed review.
- 3 new components are not in the per-file baseline (IncompleteNutritionNotice, RecipePreviewDetails, modal-close-button).
- 1 new interface text check, with 25 findings (20 need review, 5 are interface findings).

The failures on pushes to `production` are a separate thing: a push compares against an older starting point, where the Studio wording approved on December 22 counts as unreleased.

### Camera barcode badge (#525)
The route tests pass (5 of 5). The browser step stops before any test: `REFUSED: E2E_BASE_URL points at a server whose database cannot be verified.` The database safety lock added in 50f7a1edb refuses the address the GitHub workflow still sets. The workflow was not updated to match. The check also failed on many earlier pull requests, before that lock; those causes were not investigated. #526 does not trigger it.

Fix direction (not made): give the workflow an isolated test database that the lock accepts. Do not remove the lock.

### Release type gate
The recorded baseline (103 diagnostics, set December 14 at 7c0e1d7d6) reproduces exactly. Current `production` no longer matches it, and #526 matches `production` exactly. Against the baseline, `production` has:
- 1 added: `Router.tsx` (`businessEntry` route component type).
- 1 replaced: `WhiteLabelSolutions.tsx` (old TS2339 gone, new TS2352).
- 1 reworded: `LanguagePreferencesPage.tsx` (language list order in the message).
- 1 removed: `AppLayout.tsx` (`isAuthenticated`).
- 11 that only moved lines.

#525 has the same set with more lines moved. Baseline not changed. To clear it: fix the Router and WhiteLabel diagnostics, then approve a reviewed refresh for the moved lines.

## Remaining blockers
- **#526:** your approval; GitHub check result; signed-in check; the inherited type gate, which the written release steps require to pass.
- **#525:** clinical wording review, localization baseline and interface text, barcode workflow, type gate, database change review, nutrition coverage, signed-in checks.
