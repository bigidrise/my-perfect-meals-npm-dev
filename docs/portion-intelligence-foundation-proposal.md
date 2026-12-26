# Portion Intelligence Foundation — Proposal

Status: proposal only. No portion behavior has changed. Needs founder approval.

## What exists today

| Need | Existing piece |
|---|---|
| Ingredient composition | `server/data/canonicalIngredients.json` (97 entries) and `usdaIngredientSnapshot.json` |
| Grams from a written quantity | `server/services/recipeIngredientMeasurement.ts`, `shared/ingredientMeasurements.ts` |
| US / metric display | `shared/units.ts` |
| Raw vs cooked | `shared/ingredientSpecificationStandard.ts`; separate dry and cooked catalog entries |
| Macro baseline (goal, activity, meals per day) | `server/services/macroCalculatorEngine.ts` |
| Daily prescription and clinical overlays | `server/services/prescriptionResolver.ts`, `resolveGLP1MealTargets.ts` |
| Per-meal budget | `computeNextMealBudget` (`nutritionBudget.ts`, used by `chefBudgetService.ts`) |
| Explicit nutrient requests | `server/services/requestedMealMacros.ts` (Create With Chef only) |

## Conflicts to remove

- `server/data/portion_guides.ts` (used to fill missing amounts) says 150 g chicken and 170 g beef, with no raw or cooked basis.
- "Chicken Breast (4 oz)" is 35 g protein in `cafeteriaPresets.ts` and 30 g in `competitionMealCatalog.ts`. Raw USDA composition gives about 25 g.
- Two generation prompts in `unifiedMealPipeline.ts` hard-code ounces; they need checking against the metric preference.
- No parser was found for an explicit food weight ("6 oz of salmon") as distinct from a nutrient amount.
- No stored "more protein" preference was found in the places searched.

## Proposed architecture: one authority

1. `shared/portionReferences.ts` — data only, keyed by the existing canonical ingredient id: grams, state (raw, dry, cooked, as sold), and count unit where one applies.
2. `server/services/portionAuthority.ts` — one resolver. It computes no composition of its own; it reuses the catalog, the gram resolver and `shared/units.ts`.

Precedence, highest first:

1. Allergy, safety and physician-prescribed limits.
2. Explicit food weight in the request ("6 oz salmon"): use that weight.
3. Explicit nutrient amount ("40 g protein"): solve the food weight from composition.
4. Personal per-meal budget from the prescription (targets, meals per day, activity, goal, clinical context, later a protein preference).
5. Reference portion: the flexible starting point.

When a higher rule overrides a request, say so. When composition or raw/cooked basis is unknown, keep the quantity and do not adjust it. No cooking-yield conversion.

## Proposed reference portions

USDA values come from our stored snapshot. USDA supplies composition, not portion sizes: the sizes are proposals, apart from the two founder examples. They are not clinical recommendations.

| Food | US | Metric | State | kcal | Protein | Carbs | Fat |
|---|---|---|---|---|---|---|---|
| Chicken breast (founder) | 4 oz | 115 g | raw | 136 | 26 | 0 | 3 |
| Red meat: 90% lean ground beef (founder size) | 3 oz | 85 g | raw | 150 | 17 | 0 | 9 |
| Chicken thigh | 4 oz | 115 g | raw | 137 | 22 | 0 | 5 |
| Ground turkey | 4 oz | 115 g | raw | 168 | 22 | 0 | 9 |
| Salmon (farmed Atlantic) | 4 oz | 115 g | raw | 236 | 23 | 0 | 15 |
| Cod | 4 oz | 115 g | raw | 93 | 20 | 0 | 1 |
| Shrimp | 4 oz | 115 g | raw | 96 | 23 | 0 | 1 |
| Firm tofu | 4 oz | 115 g | raw | 163 | 20 | 3 | 10 |
| Eggs | 2 large | 2 large | count | 143 | 13 | 1 | 10 |
| Nonfat Greek yogurt | 6 oz | 170 g | as sold | 104 | 18 | 6 | 1 |
| White rice | 4 oz | 115 g | cooked | 147 | 3 | 32 | 0 |
| Brown rice | 4 oz | 115 g | cooked | 139 | 3 | 29 | 1 |
| Quinoa | 4 oz | 115 g | cooked | 136 | 5 | 24 | 2 |
| Pasta | 4 oz | 115 g | cooked | 179 | 7 | 35 | 1 |
| Oats | 1.5 oz | 40 g | dry | 161 | 6 | 29 | 3 |
| Potato | 5 oz | 140 g | raw | 109 | 3 | 25 | 0 |
| Sweet potato | 5 oz | 140 g | raw | 122 | 2 | 29 | 0 |
| Canned black beans | 4 oz | 115 g | as sold | 103 | 7 | 19 | 0 |
| Olive oil | 1 tbsp | 15 ml | as sold | 119 | 0 | 0 | 14 |
| Almonds | 1 oz | 30 g | as sold | 164 | 6 | 6 | 14 |
| Avocado | 2 oz | 55 g | raw | 91 | 1 | 5 | 8 |

Nutrient values are calculated at the US weight (1 tbsp oil taken as 13.5 g). Metric sizes are rounded, not exact conversions.

Not in the catalog yet: whole red-meat cuts (sirloin and others) and pork. Adding them needs USDA data, which means an external request and your approval.

## Implementation plan

1. Data and resolver with fixtures. Nothing calls it.
2. Compare its answers with current output on saved fixtures; report differences.
3. Adopt in one creator (Create With Chef) behind review, then the others.
4. Retire the conflicting guides and presets.
5. Add personalization inputs one at a time, starting with meals per day.

Historical saved meals are never recalculated.

## Decisions needed

1. Are the founder examples (4 oz chicken, 3 oz red meat) raw or cooked? The table assumes raw.
2. Approve or edit the other sizes.
3. Approve fetching USDA data for red-meat cuts and pork.
