# Nutrition Reference Recipes: Results

Date: December 25, 2026. Development only. This is not evidence of platform-wide accuracy.

## Phase N3: seven USDA records added (December 25, 2026)
Same 60 cases and unchanged reference values, calculated with MPM's own catalog, not injected records.

Added: green beans 169961, raw lentils 172420, raw mature chickpeas 173756, ghee 171314, ground turmeric 172231, raw ginger root 169231, plain whole-milk yogurt 171284. Dry legumes match only names that say dry or raw. Ghee converts by weight only.

| 60 runs | Calculated | Estimated | Incomplete |
|---|---|---|---|
| | 60 | 0 | 0 |

The 3 recipes holding garam masala, paneer or basmati are incomplete and outside these 60.

| Agreement (runs passing of 60; 4% and 5% identical) | Calories | Protein | Carbs | Fat | All four |
|---|---|---|---|---|---|
| Whole recipe, unrounded | 60 | 60 | 60 | 60 | 60 |
| Per serving, unrounded | 60 | 60 | 60 | 60 | 60 |
| Per serving, calories whole and grams one decimal | 60 | 60 | 60 | 60 | 60 |
| Per serving, all whole numbers (old card fields) | 60 | 60 | 60 | 36 | 36 |

Serving sizes 1, 2, 4, 6, 8 and 12: 10 of 10 each. US and metric: 30 of 30 each. One-decimal display resolves all 24 presentation failures. Mobile readability was not checked signed in.

These 60 runs are five recipes, and the added records were chosen to cover them. This is not a platform accuracy figure.

## Phase N3: how often recipes are incomplete
`npx tsx scripts/nutrition/measure-incomplete-frequency.ts`

| Set | Calculated | Estimated | Incomplete |
|---|---|---|---|
| General meal builders | 1 | 0 | 5 |
| Cook from Scratch | 2 | 0 | 4 |
| Craving Creator | 2 | 0 | 4 |
| Dessert Creator | 1 | 0 | 5 |
| Fridge Rescue | 1 | 0 | 5 |
| Indian cuisine | 0 | 0 | 6 |
| Mixed dishes, sauces and seasonings | 0 | 0 | 6 |
| **Synthetic total (42)** | **7** | **0** | **35** |
| Ingredient lists from existing test files (82) | 5 | 0 | 77 |

The synthetic recipes were written for this measurement, not captured from the generators. Test-file lists include deliberately odd inputs. Neither predicts the rate for real customers, but both show it is high.

Unresolved ingredient rows: 214 not matched in the catalog (including naming and preparation variants), 32 matched but the amount could not be converted.
- Frequent unmatched: chicken thighs, chili powder, garam masala, pasta, cauliflower, erythritol, canned chickpeas, all-purpose wheat flour, ground beef (no fat level), cumin seeds.
- Frequent unconvertible: cups or spoons with no usable USDA measure (broccoli, blueberries, oats, chia, ghee), USDA measures that disagree (lime juice tablespoon), preparation-dependent (brown sugar), counted pieces (avocado, tomato slices).

---

## Phase N2: after the corrections (December 25, 2026)
Same reference recipes and expected values. 60 runs; 4% and 5% gave the same results.

| All four nutrients pass | Before | After |
|---|---|---|
| MPM as it is, screen values | 12 of 60 (20%) | 36 of 60 (60%) |
| MPM as it is, unrounded values | not available | 36 of 60 (60%) |
| Reference records supplied, unrounded | not available | 60 of 60 |
| Reference records supplied, whole-number screen values | 12 of 60 | 36 of 60 (fat rounding only) |

- Each nutrient: MPM as it is passes calories, protein, carbs and fat in 36 of 60.
- The other 24 runs are chicken with green beans and dal: those ingredients are not in MPM's data, which was not changed.
- The three recipes with an unverified ingredient are still excluded and are now returned as incomplete or estimated.
- One harness correction: with reference records, the onion now uses the catalog's declared "chopped" cup, as MPM's own data already did. The first report's statement that MPM refused 1/4 cup onion was wrong. The refused amounts in MPM were teaspoon and millilitre butter and millilitre soy sauce.

### Rules added
- **Calculated:** every ingredient has USDA evidence.
- **Estimated:** unmatched ingredients have a measurable amount, could supply at most 25% of the calories, and can physically explain the AI's figures. These limits (1.5 g per ml ceiling, 25%) are engineering choices awaiting founder approval.
- **Incomplete:** anything else. The meal is labelled, matched-ingredient subtotals are kept, and logging is withheld. The "Estimated" rule above was removed in Phase N3; see `docs/nutrition-confidence-integration.md`.
- USDA cup or spoon weights that depend on an unstated preparation are refused.

---

## First results (before Phase N2)

## Method
- 8 reference recipes, 5 complete and 3 with an ingredient lacking a verified record.
- Expected values are plain arithmetic on USDA records fetched directly from USDA, not MPM output. Weights are raw or dry unless stated.
- Complete recipes run at 1, 2, 4, 6, 8, 12 servings in US and metric: 60 runs.
- Pass: per serving within 4% or 5%. Near zero (under 50 kcal or 5 g): within 5 kcal or 0.5 g.
- No dietitian has reviewed the references.

## Results
| Measure | MPM as it is | Same arithmetic, reference records supplied |
|---|---|---|
| Runs calculated from ingredients | 12 of 60 | 24 of 60 |
| Calories, protein, carbs each pass (4% and 5%) | 12 of 60 | 24 of 60 |
| Fat passes (4% and 5%) | 12 of 60 | 12 of 60 |
| All four pass | 12 of 60 (20%) | 12 of 60 (20%) |

4% and 5% gave the same results. A run that could not be calculated counts as not passing. Every run MPM calculated from its own data passed. The 3 incomplete recipes are not in these figures.

Correct: gram and ounce conversions; aggregation and per-serving math before rounding, at every yield; linear ingredient scaling; raw and cooked rice kept apart; an unmatched ingredient never produces a "calculated" label.

## Defects
1. **Common cup, spoon and ml amounts are refused:** 1 cup green beans, 1/4 cup onion, 1/4 cup yogurt (USDA words the cup as "cup, chopped" and similar), 1 tsp or ml butter, ml soy sauce (two USDA portions differ by rounding).
2. **One refused or unknown ingredient drops the whole calculation.** Known values are not kept.
3. **A wrong but internally consistent AI estimate is accepted** (tested 40% high).
4. **Early rounding:** whole-number values drift from the recipe total at 12 servings, and put fat outside 5% for chicken and rice (9 vs 9.5 g) and dal (6 vs 5.6 g).
5. **Missing from MPM's ingredient data:** green beans, lentils, chickpeas, ghee, turmeric, paneer, whole-milk yogurt, ginger, basmati, garam masala.
6. **No "incomplete" state is returned.** The engine reports only calculated, estimate or inconsistent, so the three-state policy is not implemented.

## USDA research
17 of 20 requests used (7 rejected by USDA because of how the query was sent).

| Ingredient | Record | Per 100 g: kcal / protein / carbs / fat |
|---|---|---|
| Green beans, raw | 169961 | 31 / 1.83 / 6.97 / 0.22 |
| Lentils, raw | 172420 | 352 / 24.63 / 63.35 / 1.06 |
| Chickpeas, raw mature seeds | 173756 | 378 / 20.47 / 62.95 / 6.04 |
| Ghee (no household portion) | 171314 | 900 / 0 / 0 / 100 |
| Turmeric, ground | 172231 | 312 / 9.68 / 67.14 / 3.25 |
| Ginger root, raw | 169231 | 80 / 1.82 / 17.77 / 0.75 |
| Yogurt, plain, whole milk | 171284 | 61 / 3.47 / 4.66 / 3.25 |
| Paneer (survey record), **held** | 2705740 | 299 / 15.9 / 22.5 / 15.5 |

Basmati and garam masala: no exact record found, so no substitute was used. Paneer's carbohydrate looks implausibly high and needs a dietitian or another source. None of these were added to MPM's ingredient data.

Files: `server/tests/nutritionReferenceFixtures.test.ts`, `server/tests/fixtures/`, `scripts/nutrition/build-reference-fixtures.py`.
