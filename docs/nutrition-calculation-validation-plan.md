# Nutrition Calculation Integrity: Coverage and Validation Plan

Date: December 25, 2026. Step N1 has since been done; see `docs/nutrition-reference-results.md`. The plan below was written before it, by code reading only, so "not found" means not found in the places searched.

## 1. What exists

| Need | Existing piece | State |
|---|---|---|
| Ingredient composition | `server/data/canonicalIngredients.json` (97, English and Spanish), `usdaIngredientSnapshot.json` | Calories, protein, carbs, fat only in reconciliation |
| Quantity to grams | `services/recipeIngredientMeasurement.ts` | Exact for weight; volume and count only from a matching USDA portion; refuses guesses |
| Recalculation | `services/recipeNutritionReconciliation.ts` | Replaces AI numbers only when every ingredient resolves |
| Per-serving math | `services/recipeNutritionMath.ts`, `shared/recipeNutritionContract.ts` | Full precision; used only by `mealCompletionPipeline.ts` |
| Ingredient scaling | `services/servingScaling.ts` | Scales numeric quantities; text such as "to taste" is unchanged |
| US and metric | `shared/units.ts`, `shared/ingredientMeasurements.ts` | Preference separate from country and language |
| Shopping yield | `client/src/lib/mealShoppingApi.ts`, `shoppingConsolidation.ts` | Carries recipe yield |
| Country simulation | Dev Test panel, "India Preset" (`devTestHarnessRoutes.ts`) | Disposable test accounts only |
| Tests | For example `recipeNutritionReconciliation`, `recipeNutritionUsda`, `recipeIngredientMeasurement`, `servingScaling`, `servingNutrition.contract` | Exist; not run here |

### Where recalculation is referenced
- Yes: unified meal pipeline, Fridge Rescue, Dessert Creator, Beverage Creator, meal refinement, Menu recipe completion.
- No direct reference: child meals, Grocery Coach, gatherings, inspiration, performance nutrition, holiday feast, restaurant and away-from-home, several older generators. Whether a later step covers any of them was not traced.

## 2. Gaps against the requirements

1. **AI numbers are still shown.** If one ingredient cannot be resolved, the model's figures are kept after a consistency check (`consistency_checked_estimate`). Calorie-to-macro agreement does not prove accuracy.
2. **Early rounding.** Reconciliation rounds per serving to whole numbers. Multiplying back up can drift, more at 8 or 12 servings.
3. **Serving basis.** Recipe-total and per-serving values both travel through the app. Fridge Rescue's basis is ambiguous above one serving.
4. **Raw and cooked.** Meat and fish records are raw. Rice, pasta and quinoa have dry and cooked records. There are no yield or edible-to-purchase factors, and none should be invented.
5. **Frying oil** absorbed cannot be calculated, so fried dishes stay estimates.
6. **Uneven dishes** (layered biryani, discarded marinade or frying oil) have no representation.
7. **Indian ingredients.** The table has no paneer, lentils, chickpeas, ghee, plain whole yogurt, basmati, ginger, turmeric, garam masala or chili. The sample dishes would fall back to AI estimates.
8. **Portion defaults** in `portion_guides.ts` have no raw or cooked basis (see the portion proposal).

## 3. Rules for the work
- One calculator: extend reconciliation and the math module; no second engine.
- Unknown stays unknown: show known subtotals marked incomplete.
- Keep full precision; round only on screen.
- Store one serving basis: recipe total plus yield; derive per serving once.
- Physical weight and nutrient grams are separate fields.

## 4. Validation

### Independent reference
Each dish has a fixed ingredient list with weights and preparation state, calculated by hand from cited composition records, not by our calculator. A registered dietitian checks them.

### Proposed pass rule (founder decision)
- Conversions, totals and serving division: exact, within floating-point tolerance.
- Per serving, each of calories, protein, carbs and fat within 5% of reference, or 25 kcal / 2 g for small values.
- Report every nutrient and dish, not only an average. Report incomplete dishes as incomplete, not as passes.

### Scaling
Servings 1, 2, 4, 6, 8, 12: ingredients, measurements, recipe totals and shopping quantities scale together; per serving stays the same. Check save, Favorites, meal plan, shopping, share and log for double multiplying or dividing.

### Indian cuisine
| Dish | Main checks |
|---|---|
| Chicken tikka masala | Raw chicken weight, yogurt marinade kept or discarded, cream and ghee |
| Dal tadka | Dry versus cooked lentils, added water, tempering fat counted |
| Palak paneer | Paneer record, raw versus wilted spinach, vegetarian |
| Chicken biryani | Dry versus cooked basmati, layered distribution, yield |

Each: US and metric, with country set to US and to India independently; authentic name and ingredients; dietary and allergen compatibility (dairy); purchase quantities. Use saved fixture recipes, no AI. Country was seen to affect measurement and product market; its effect on recipe content was not checked.

## 5. Phases

| Phase | Work | Rough time (mine) |
|---|---|---|
| N1 | Reference fixtures and gap tests, offline | 20–30 minutes |
| N2 | Precision, serving basis, scaling through save, shop and log | 30–60 minutes |
| N3 | Add missing ingredient records | 20–40 minutes after approval |
| N4 | Connect uncovered generators, one at a time | 45–90 minutes |
| N5 | Screen check with country simulation, both unit systems | 20–40 minutes |

Reference review by a dietitian is extra and not estimated.

### Test budget for N1 and N2 (maximum 100 runs, five suites)
Conversions 18; aggregation and incomplete data 16; scaling across six sizes 24; save/shop/log basis 14; Indian fixtures 8. Total 80, leaving 20 for reruns.

## 6. Blockers and decisions
1. Missing ingredient records need requests to USDA FoodData Central: approval required.
2. USDA may lack a suitable record for some foods such as paneer (not checked). Another source would need your choice and a licence check.
3. Approve the pass rule above, and name a dietitian reviewer.
4. When an ingredient is unresolved: keep showing a labelled AI estimate, or show only an incomplete subtotal?
5. Dessert Creator has tests that require accepting AI totals; change that contract?
6. Start with N1?

Separate: child meal safety is corrected in Development and not yet released (`docs/parents-corner-production-containment-plan.md`).
