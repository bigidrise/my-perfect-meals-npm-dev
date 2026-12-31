# Implementation plan: one authority for nutrition logging

Status: **approved direction, not implemented.** No database migration and no
change to the server's carbohydrate classification rule have been made.

## Decisions (31 December 2026)

1. Calculated nutrition estimates are not verified measurements.
2. An unknown carbohydrate classification never becomes a fabricated zero or verified starch.
3. A blank manual entry means unknown. A typed zero is a real zero.
4. Each food and meal entry is kept individually; daily summaries are aggregated from them.
5. Historical records are preserved.
6. Clinical safety enforcement is separate from recorded nutrition values.

## What happens today

`server/services/macroLogService.ts` (`writeMacroLog`) uses a supplied starchy
value, else total − fibrous, else treats all carbs as starchy
(`conservative_fallback`).

Where today's behaviour conflicts with the decisions (found by reading the code):

| Behaviour | Conflicts with |
|---|---|
| Builder "log day" (General, Metabolic, Diabetic, Anti-Inflammatory, Weekly) sends `0 / 0` for an unknown split | 2 |
| The fallback stores unknown carbs in the starch column | 2, 6 |
| Board item, locked day, quick add, `macro-logs` and legacy biometrics paths default missing values to 0. Not all callers were traced. | 2, 3 |
| Manual entry and the restaurant/travel confirm screen turn blank or missing into 0 | 3 |
| Same-day entries from one source are added into one row | 4 |
| Nutrient columns are `NOT NULL` | 2, 3 |
| Some routes insert into `macro_logs` directly | one authority |

## Data model

Every nutrient is a number or `null` (`null` = unknown).

**New table of individual entries** (one row per food or meal logged, never merged):

| Field | Meaning |
|---|---|
| `calories`, `protein`, `fat`, `total_carbs`, `fiber`, `alcohol` | nullable |
| `starch`, `fibrous` | nullable, only when a basis exists |
| `basis` (per value group) | `label`, `user_entered`, `recipe_estimate`, `ingredient_estimate`, `calculated`, `unknown` |
| `source`, `meal_type`, `logged_at`, `board_item_reference`, client request id | identity, duplicate protection |

Only `label` and `user_entered` count as verified. Everything calculated or
estimated is stored and shown as an estimate.

Carbs not covered by `starch` + `fibrous` are **unclassified**, derived as
total − starch − fibrous. Fiber stays separate from fibrous carbs.

**Daily summaries** are computed from entries. Each total carries a count of
entries where that value is unknown, so a day can be shown as incomplete.

## Clinical enforcement

A separate, computed value used only for limits and safeguards:

    enforced_starch = known starch + unclassified carbs

It is never written back as recorded or verified starch. It equals today's
conservative result for a fully unknown split, so limits do not loosen.

When **total carbs** are unknown, no arithmetic is safe: the day is marked
incomplete and clinical surfaces must say so instead of showing remaining
allowance as if complete. The wording and blocking behaviour need clinical review
before release.

## Historical records

- `macro_logs` is kept unchanged and read for dates before the cutover.
- No backfill, inference or reclassification.
- Legacy values are shown with basis `unknown`; legacy starch keeps counting against limits as today.
- Summaries read either legacy rows or entries for a given write, never both, to avoid double counting.

## Phases (each needs its own approval)

| Phase | Work | Schema | Changes numbers |
|---|---|---|---|
| 1 | One server write function and one client request builder; all routes use it; no behaviour change. Characterisation tests per path. | no | no |
| 2 | Stop `0 / 0` and blank-to-0: send `null`. | no | **yes**: more carbs count as starch where the split is unknown |
| 3 | Add the entries table (additive). Write entries and legacy rows together; compare totals. | **yes** | no |
| 4 | Read summaries and enforcement from entries; show estimates, unclassified and incomplete days in English and Spanish. | no | display |
| 5 | Retire the merged-row write after sign-off. | no | no |

Phase 2 alone cannot satisfy decision 2, because the current server rule files
unknown carbs as starch. That rule changes only in phase 3–4, when recorded and
enforced values have separate homes.

Development and Production share one database, so phase 3 needs release
approval even for Development.

## Verification per phase

- Isolated disposable database only; never the shared database.
- Cases: unknown, typed zero, estimate, label, mixed day, duplicate submission, legacy day, timezone day boundary.
- Enforcement totals before and after must not decrease for the same inputs.

## Still open

- Is a restaurant confirm screen value that the member did not edit an estimate (proposed) or user-entered?
- How should clinical surfaces behave on an incomplete day?
