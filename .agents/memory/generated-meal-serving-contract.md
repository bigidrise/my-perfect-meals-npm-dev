---
name: Generated meal serving contract
description: Defines serving semantics and the post-image validation boundary for generated meal options.
---

Generated nutrition begins as one-serving values. Response formatting scales nutrition and ingredient quantities to total-recipe values for the requested serving count. Person-specific validation must convert those totals back to per-serving values with the same serving count before applying per-serving limits.

Every multi-serving Creator, including Craving Creator and Fridge Rescue, must scale cooking ingredients for the whole recipe but display nutrition explicitly for one serving. Favorites retains the recipe count and full ingredient quantities. Add to Macros always acknowledges exactly one serving, never the whole batch.

**Why:** The user explicitly expanded this rule from Grocery Coach to all multi-serving Creators and called out Fridge Rescue.

**How to apply:** Use one consistent per-serving snapshot for the card and logging; preserve recipe totals and serving count in saved data, and never multiply an already normalized macro payload by the batch size.

Generated options are independent candidates. Canonical validation removes invalid candidates and preserves valid ones; the batch fails only when no valid candidate remains.

Image generation and storage may add image metadata or URLs but must not mutate food semantics. Do not rerun an independent food validator after this metadata-only boundary.

**Why:** A legacy post-image validator interpreted scaled multi-serving totals as per-serving nutrition and rejected an otherwise validated batch after its images were complete.

**How to apply:** Reuse the canonical serving-aware final validator anywhere nutrition is evaluated, pass serving count explicitly, log privacy-safe reason codes at validation boundaries, and never introduce a second nutrition-rule implementation after image processing.

## Builder display versus consumption authority

Serving-aware Builder display corrections are read-only. A planned meal is not evidence that food was eaten, and fixing display totals must not rewrite recipes, prescriptions, or logged clinical consumption.

**Why:** The founder requested consistent card, top-summary, and footer nutrition while explicitly preserving saved records, macro targets, clinical rules, and generation behavior. The displayed board can contain additional numbered meal slots beyond breakfast, lunch, and dinner.

**How to apply:** Keep planned portions separate from the server's logged-intake authority. Preserve source-backed carbohydrate categories, label the existing ingredient estimator as estimated, and visibly report ambiguous serving evidence rather than repairing saved data or inventing precision.
## Supplied recipes sent to a generator

Send one serving's amounts when handing an existing recipe to a generator, with its own yield as the requested servings.

**Why:** Generators produce one serving and the response multiplies it, so whole-batch amounts risk being scaled twice. A chef's authored original never goes through a generator or a nutrition profile.
