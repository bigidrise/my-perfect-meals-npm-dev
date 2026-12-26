# Nutrition Confidence: Policy State and Remaining Integration

Date: December 25, 2026. Phase N3. Development only.

## Estimate rule: removed, not adopted
Phase N2 treated an AI figure as "estimated" when every unmatched ingredient had a measurable amount (mass, millilitres at a 1.5 g/ml ceiling, pinch or dash at 1 g), could supply at most 25% of the reported calories at 9 kcal/g, and could physically explain the difference from the known subtotal.

The intent was to tolerate small seasonings. The limits are not nutrition evidence: they bound what is possible, not what is true. The founder did not approve them, and the code has been removed. No ingredient currently has a documented estimate record, so **the engine never returns "estimated"**. The state is reserved for when such evidence exists.

Current behaviour: calculated, or incomplete. Incomplete cards show a warning and the matched-ingredient subtotal, dashes instead of the AI totals, and no log button. The AI figures stay in the data so existing clinical, physician, allergy and cultural checks see what they saw before. Day totals add only the matched subtotal and are marked incomplete.

## Display standard (under evaluation)
Calories whole; protein, carbohydrate, fat, starchy and fibrous to one decimal. Calculations use the unrounded values. Older card fields still hold whole numbers, with the unrounded calculation stored beside them.

Still whole or unformatted: the quick-log handoff from creator pages to Biometrics, meal option previews, restaurant and some board summaries.

## Paths that do not apply the confidence check
From a source search; not each was traced for whether it is still in use.

| Path | Current behaviour | Needed |
|---|---|---|
| `mealRefinementEngine` (3 places) | Labels every refined meal "estimate" | Run reconciliation on the refined ingredients with a known serving basis |
| `applyRefinedMealNutrition`, undeclared basis (`routes/mealRefinement`) | Calorie/macro agreement only, "estimate" | Declare recipe total or per serving, then reconcile |
| Gatherings, Holiday Feast | AI figures | Pass ingredients and yield through reconciliation; carry the evidence fields |
| Inspiration, Performance Nutrition, Menu recipe generator | AI figures or partial | Same |
| Restaurant, away-from-home, buffet | No recipe ingredient weights | A separate "estimated from a menu" label; do not call these calculated |
| Grocery Coach, product and photo scanning | Product or image evidence | Own evidence labels; not a recipe calculation |
| Child meals | No numeric recalculation | Decide whether numbers should be shown at all |
| `universalMealGenerator`, `intelligentMealGenerator`, `stableMealGenerator` | AI figures | Confirm whether live before any work |

Each integration needs: ingredient rows with amounts and units, one declared serving basis, the evidence fields preserved through saving, and the incomplete display. No platform-wide refactor is proposed.

## Ingredient sources: future research
Where USDA coverage is insufficient (paneer, basmati, garam masala and other international foods), consider authoritative national or international composition databases, for example India's Indian Food Composition Tables. Check licence, preparation states and measurement evidence first. No other database is implemented.
