# Proposal: one authority for nutrition logging

Status: **for review. Nothing described here is implemented.** The server's
carbohydrate classification rule is unchanged.

## What happens today

`server/services/macroLogService.ts` (`writeMacroLog`) classifies carbs:

1. A supplied starchy value is used as given, including 0.
2. Otherwise, if fibrous carbs are known (or derived from fiber), starch = total − fibrous.
3. Otherwise all carbs are starchy (`conservative_fallback`).

Problems found by reading the code:

| Problem | Effect |
|---|---|
| Builder "log day" (General, Metabolic, Diabetic, Anti-Inflammatory, Weekly) sends `0 / 0` for an unknown split | Rule 3 is skipped. Carbs count as neither starchy nor fibrous. |
| Saved board item, locked day, quick add, `macro-logs` and legacy biometrics routes default missing values to 0 | Unknown is stored as zero. The last four write paths' callers were not all traced. |
| Some routes insert into `macro_logs` directly | The shared rule does not apply to them. |
| Restaurant/travel confirm screen prefills 0 | Unknown is logged as zero unless edited. |
| Same-day entries from one source are added into one row | The row keeps the first entry's `classification_source`, and an unknown cannot be told apart from 0 afterwards. |
| All nutrient columns are `NOT NULL` | The database cannot record "unknown". |

## Proposed model

Every nutrient is a number or `null`. `0` means a recorded zero; `null` means unknown.

Recorded facts (what we actually know):

| Field | Meaning |
|---|---|
| `total_carbs` | As today |
| `starch_recorded` | Starch with a stated basis |
| `fibrous_recorded` | Fibrous carbs with a stated basis |
| `carbs_unclassified` | Total minus the two above |
| `split_basis` | `user_entered`, `product_label`, `recipe_source`, `ingredient_estimate`, `unknown` |

"Verified starch" must not include a fallback. Whether recipe and ingredient
estimates count as verified is a decision below; the basis is stored either way,
so an estimate is never presented as a measurement.

Fiber stays separate from fibrous carbs.

## Clinical enforcement stays separate

The existing `starchy_carbs` column keeps its meaning as the **enforcement
value**: what counts against starch limits.

    enforced_starch = starch_recorded + carbs_unclassified

For a fully unknown split this equals today's conservative result, so budgets,
clinical limits and every current reader keep working. Recorded classification
is used for display and reporting only. No clinical threshold changes.

## One write path

- All routes call one server function. No route inserts into `macro_logs` itself.
- One shared client function builds the request. It never turns a missing value into 0.
- Meal-sourced logs with unknown protein, carbs or fat are rejected on the server, matching today's button rule.
- Calories may be calculated from three known macros and are marked as calculated.
- Because rows are merged per day, each row also counts entries with an unknown split, so a day total can say it is incomplete. (Alternative: one row per entry. Larger change.)

## Data and release

- Additive, nullable columns only.
- Existing rows stay as they are, basis `unknown`. No backfill or inference.
- Development and Production share one database, so the schema change needs its own release approval.
- New labels (for example "Unclassified carbs") ship in English and Spanish.

## Suggested order

1. Stop the builders sending `0 / 0` (send `null`). No schema change. **This raises logged starch for meals without a split**, so it needs your approval.
2. Route every write through the one server function, without changing results.
3. Add the columns and record basis.
4. Show recorded and unclassified carbs.

## Decisions for review

1. Do recipe or ingredient estimates count as verified starch?
2. Should step 1 ship ahead of the rest?
3. In manual entry, is a blank field 0 (today) or unknown?
4. Merge per day with an incomplete count, or one row per entry?
