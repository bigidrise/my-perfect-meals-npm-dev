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

## Stage 2: child meal generation (needs a founder decision; not built)
- **Option A (recommended): narrow blocks.** Apply the under-6-months, PKU and feeding-tube blocks to `/meal-options` and to multi-child `/create-dish`. Keeps the feature for everyone else. Does not fix condition handling in meal ideas.
- **Option B: pause `/meal-options` only.** The page can generate directly through `/create-dish`; confirm that on screen first. Multi-child still needs the block.
- **Option C: pause all child meal generation.** Safest, removes the feature.

Test in Development with mocked AI and synthetic profiles, then release the same way as Stage 1. A clinician should still review conditions, expired records and no-profile mode.
