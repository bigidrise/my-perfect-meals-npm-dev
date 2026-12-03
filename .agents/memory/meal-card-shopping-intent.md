---
name: Individual meal-card shopping intent
description: Product intent for shopping from chosen recipes rather than only an entire generated menu.
---

The user wants a Shopping action on every eligible individual ingredient-backed
meal card, including Create a Dish, Gatherings and pediatric recipes. Meal
builders may hide that card action and keep their bulk shopping bars.

**Why:** A member may keep only some Gathering courses, choose a different
dessert, or reopen one recipe without wanting the whole generated menu.

**How to apply:** Preserve selection of individual finalized recipes and
compatible ingredient aggregation into the existing shopping list. Individual
and whole-menu actions must not double-count the same selection. Do not change
the original meal, macro calculations or existing safety authority.

The user suggested Shopping could occupy the Translate button's primary slot.
That suggestion is not permission to remove translated recipe content.

**Why:** The supplied requirements explicitly require equivalent ingredient and
instruction translation before removing the existing functionality.

**How to apply:** Separate a button-placement change from removal of translation;
preserve a secondary translation action until content parity is established.

The founder's intended architecture is that modifying shared meal-card actions
automatically updates every feature using the standardized card. Verify actual
consumer inheritance before Shopping implementation; do not introduce another
meal-card system.

**Why:** The founder explicitly requested architecture verification and minimum
restoration of one-source-of-truth behavior before changing Shopping.

**How to apply:** Prefer reconnecting eligible feature footers to the existing
shared action owner over creating another universal renderer. Keep existing
Add to Plan and Add to Macros behavior and retain necessary feature-specific
content and safety controls.

The founder accepted Phase 1 and authorized Phase 2 implementation in Development
only. Additive migration files may be written, but migrations must not run against
the Development/Production-shared database. Do not modify live customer shopping
lists or test persistence with real customer accounts.

**Why:** The Phase 2 authorization explicitly permits implementation while
reserving shared-database execution and release for review.

**How to apply:** Use isolated persistence and mocked requests until migration
review and approval. Preserve existing bulk shopping, clinical calculations and
safety controls. Do not push, create a PR, merge, publish or deploy before review.

Create a Dish must show the shared shopping aggregate bar whenever a finalized
meal card is visible, including a restored card, just like Craving and Dessert
Creator. On desktop it spans the full content viewport from the sidebar's right
edge to the window's right edge, flush with the bottom, exactly like Craving
Creator—not constrained to the meal-card width or floating above the bottom.
On mobile it must sit above the bottom navigator with device-safe-area spacing.

**Why:** The founder clarified that the missing Create a Dish aggregate bar was
the requested gap, explicitly emphasized both navigation layouts, and corrected
the narrower desktop version with screenshots of the full-width reference.

**How to apply:** Do not hide the footer solely because generation occurred in
an earlier visit. Preserve unverified-recipe exclusions and existing shopping
authority; layout parity does not authorize changing backend activation.

Saved Meals/Favorites cards must use the same primary action layout as creators:
full-row Add to Macros, Plan/Guided Cooking, then Share/Shopping. Removal belongs
in an icon-only trash control near the top, not among the primary actions.
Keep the full title readable and separate source/calorie metadata from it.

**Why:** The founder compared Saved Meals against Creator screenshots and
explicitly rejected the scattered actions, bottom Remove button and crowded
header.

**How to apply:** Keep one shared action-layout owner. Preserve existing
callbacks, canonical nutrition/ingredients, translation and clinical warnings.

The founder approved direct add-and-view from each Saved Meals Shopping button,
reusing the aggregate bar's existing grocery flow rather than showing another
bar. Only the chosen saved recipe is sent; confirm the save before opening the
shopping list.

**Why:** The founder explicitly chose the least invasive implementation with
minimal new code. Saved cards already exist, so the page must not automatically
aggregate the entire Favorites collection.

**How to apply:** Keep this behavior opt-in for Saved Meals. Its established
grocery endpoint remains usable without activating experimental selection
transfers elsewhere or changing shared database schemas. Preserve canonical
quantities, recipe yield, authentication and visible save failures.

The ordinary Saved Meals grocery flow must not require optional Development
ingredient metadata merely because the browser runs a Development build.

**Why:** The founder's running shopping API did not advertise that extension;
requiring it blocked an otherwise supported add-to-list operation.

**How to apply:** Use runtime-advertised metadata support, otherwise send the
established plain-ingredient contract. Save acknowledgements can use `added` or
`itemsAdded` and need not repeat the GET metadata advertisement. Keep positive
save-count checks, account checks and ingredient validation; reject unknown
advertised versions rather than sending unsupported metadata.

Meal cards and Shopping must agree on ingredient quantities, yield and servings.
The exact recipe requirement and the purchase recommendation are different
numbers, and both must be traceable. Do not redesign meal cards to fix quantities.

**Why:** The user explicitly required an end-to-end investigation of a two-serving
salmon recipe requiring 12 oz, whose Shopping purchase display showed 2.5 lb.
Getting ingredient names right was not sufficient.
The user subsequently confirmed that separating Needed from Buy, including
12 oz salmon as 0.75 lb to buy, was a significant improvement and the intended
Shopping experience.

**How to apply:** Trace the saved recipe, request, stored contributions, hydration,
aggregation and final purchase display. Apply serving scaling once. Sum only
compatible measurement dimensions; mL of vegetables are not grams without
food-specific density evidence. Do not infer fixed package minimums for
variable-weight fish. Preserve exact requirements alongside labelled purchase
estimates. Never silently delete historical additions to make totals look right.

Recipe Maker's selected people count must remain the recipe yield on its card,
in Favorites, and in Shopping. Ingredients represent the complete requested
recipe, not a single portion waiting to be multiplied again. Favorites Shopping
must not ask the member to re-enter that count.

**Why:** The founder rejected the added yield-entry controls beneath disabled
Shopping and explicitly required a three-person selection to produce and shop
the ingredients for three servings.

**How to apply:** Preserve authoritative yield and distinguish recipe-total
nutrition from per-serving nutrition throughout saving and restoration. For a
historical recipe with unknown yield, shopping its listed amounts unchanged is
different from asserting that it serves one person. Never manufacture yield,
scale unknown portions, or rewrite historical recipes to make Shopping work.
