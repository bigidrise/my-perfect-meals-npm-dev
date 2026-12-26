# Parent's Corner and Child Meal Generation: Production Containment Plan

Date: December 25, 2026. Plan only. Nothing here has been released.

## What the live app probably does today
Based on the local copy of the `production` branch (commit of December 23). The published app itself was not contacted or checked.

- Parent's Corner questions are **not** paused. The card is hidden, but the page address and endpoint work.
- The child meal routes are identical to Development.

## Child meal generation: findings from code reading (not reproduced)

| Route (`/api/my-perfect-beginning`) | Uses | Gaps found |
|---|---|---|
| `POST /meal-options` (three ideas) | gpt-4o-mini | No under-6-months, PKU or feeding-tube block. Medical conditions (for example celiac or diabetes) are not sent to the model. No check of the returned ideas. Allergy names only. No route-specific rate limit |
| `POST /create-dish` (one child) | gpt-4o and an image | Has under-6-months, PKU and feeding-tube blocks, a food-request pre-check, output scan and final validation. Relies on expired evidence records |
| `POST /create-dish` (two or more children) | gpt-4o and an image | The PKU and feeding-tube blocks are skipped, and the route does not read the resolver's hard-stop result. No other block for them was found |
| `POST /create-dish` (no child profile) | gpt-4o and an image | Age and allergies come from the request |
| `POST /generated-meals` (save) | Database | Verifies child and signed attribution, scans again |

Access: these routes require sign-in; no plan-tier check was found on the server.

**Most serious:** a child with PKU or a feeding tube can apparently get ideas from `/meal-options`, and recipes in multi-child mode.

## Stage 1: pause Parent's Corner (ready in Development)
Take only:
- `shared/parentsCornerAvailability.ts`
- the pause in `server/routes/myPerfectBeginning.ts`
- the notice in `client/src/components/my-perfect-beginning/ParentsCorner.tsx`
- `server/tests/parentsCornerPause.test.ts`

The two existing files differ from `production` only by this change.

1. Branch from current `production`; copy those four changes only. Do not merge `dev`, which holds unrelated work (including step A).
2. Run the 3 pause tests and the release type gate on that branch.
3. Founder reviews the pull request into `production`, then merges.
4. Follow the November 4 deployment cheat sheet, including `scripts/pre-publish-validate.sh`, then publish.
5. Verify signed in with a test account: a question shows the pause notice in English and Spanish; saved conversations still load.

Rollback: revert that commit and publish. No schema or data changes.

## Stage 2: child meal generation (Option A built in Development; not released)
The table above describes the code before this fix, which is what `production` still has.

Also found while fixing: saved allergies could be lost. The profile page saves an allergy name, while single-child recipes read a different field and family recipes skipped plain names.

Built:
- Under-6-months (stage or birth date), PKU and feeding-tube blocks on `/meal-options` and `/create-dish`, for every selected child, before any AI call.
- Saved allergies of every selected child are applied by the server. Request values can add restrictions, not remove them.
- Meal ideas receive medical conditions and feeding notes. Ideas, recipes and suggested sides that contain an excluded food are removed or rejected, including gluten for celiac disease.
- Side recipes carry the selected children. Block messages are in English and Spanish.

Limits: the check matches food words; it is not a clinical clearance. Other conditions (for example diabetes) are sent to the model but not independently checked. No-profile mode still takes age and allergies from the request. A clinician should still review conditions and expired records.

Patch: `docs/patches/2-child-meal-safety.patch`. It applies to current `production` alone; its 23 tests passed on a copy of `production` with the patch applied. The screen was not checked signed in.

## Releasing (after founder approval)
1. Branch from current `production`; apply `docs/patches/1-parents-corner-pause.patch` and `docs/patches/2-child-meal-safety.patch` (independent; either order). Do not merge `dev`.
2. Run the pause tests, the child safety tests and the release type gate on that branch.
3. Review the pull request into `production`, merge, then follow the deployment cheat sheet and publish.
4. Verify signed in with synthetic test profiles.

Rollback: revert the commit and publish. No schema or data changes.
