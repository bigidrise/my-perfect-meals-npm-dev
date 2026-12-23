---
name: Grocery Coach meal-card workflow
description: Automatic Favorites/card continuity and the limited packaged-product discovery boundary.
---

Grocery Coach must automatically turn a recommendation into a complete meal card with recipe, ingredients, instructions, and nutrition, save it to Favorites, and preserve the card reference and generation status when reopening.

**Why:** The user confirmed that losing the card connection while retaining the recommendation is a regression, not the intended workflow. A missing UI reference does not prove the underlying Favorite was never saved.

**How to apply:** Restore recommendation and card state together. Interrupted generation needs a safe recovery action without duplicate Favorites. Refinement may remain secondary, but must not replace the primary card workflow. Keep this repair separate from the Chef macro correction; do not rebuild Grocery Coach or change its recommendation engine.

## Packaged-product discovery boundary

Both Find a Product and Build a Meal's ingredient-level Find Products/Find Brands
use the product-options-only presentation: retain the Chef avatar, Ingredient
Intelligence heading, requested food and complete product cards, but hide the
top-level by-name assessment, grade, Chef verdict, Important for You and scores.
Product Scan and specific-product assessments retain their full presentation.

**Why:** The founder explicitly requested parity between the two Coach discovery
entry points; they are proposing products, not assessing a product already chosen.

**How to apply:** Reuse the existing caller-selected assessment visibility setting.
Do not change generation, classification, evidence, product-card warnings or safety
rules to achieve this presentation.

Empty recommendations, incomplete verification and conflicting assessments must
never switch grocery discovery back to legacy Product Scan panels. Explain an
empty result concisely without guessing exclusion reasons; retain safety notices.

**Why:** The founder explicitly authorized restoring the simplified interface
after a conditional fallback brought back the removed assessment panels.

**How to apply:** Treat discovery presentation as caller intent, independent of
verdict or product count; test empty and conflicting results in English and Spanish.

Build a Meal and Find a Product share sourced catalog discovery, but ordinary ingredients do not need brand recommendations. Meal-row lookups must be user-initiated for eligible ingredients to buy, not automatic across the recipe or owned ingredients. Approved core product discovery must operate equivalently across Development and Production runtimes; implementation stays in Development and publication requires separate explicit approval.

**Why:** The founder explicitly clarified that Development is the testing environment, not the exclusive destination for completed customer-facing discovery. The user requested useful packaged-product choices without rebuilding generation, weakening profile restrictions, changing servings, or implying that choosing a brand medically revalidates the finished meal.

**How to apply:** Preserve the original ingredient amount, unit, servings, and meal/card workflow. Display evidence and unresolved review needs with each choice, keep lookup errors local, and retain exact product identity and review qualifications when carrying a choice into shopping.

## Layout and food-identification scope

Approval for Grocery Coach mobile layout corrections covers both Build a Meal and Find a Product. The separate conversational food-identification and knowledge improvement remains deferred.

**Why:** The founder explicitly separated the layout repairs in both modes from changes to how the coach identifies or reasons about food.

**How to apply:** Do not use layout approval or Production synchronization as authorization to change classification, knowledge, prompts, evidence policy, or clinical rules.

## Shopping options presentation

Product cards in Find a Product, Build a Meal, Shopping List and Product Scan must show actual protein and carbohydrate amounts with their measurement basis. Do not show comparative green badges, differences, percentages, reference-product names or vague nutritional-priority attribution above Product Details. Keep other supporting information inside Product Details; preserve safety warnings and shopping actions.

**Why:** The founder explicitly chose “Protein: 11.3 g per 100 g” and carbohydrate amounts over “higher protein,” comparative differences and “relevant to your nutritional priorities.”

**How to apply:** Reuse one product-card nutrient summary across all four workflows. Localize English/Spanish numbers and labels, retain known zero, omit unavailable evidence rather than inventing numbers, and never change eligibility, ranking or calculations for display. Product Scan's separate full assessment remains intact.

## Product Scan's distinct purpose

Product Scan's intended A/B/C/D grade is a personal-fit assessment of the actual
scanned product against the person's allergies, medications, dietary preferences
and active clinical protocols, including blood-work-informed protocols. Explain
why, then seek three better commercial alternatives using those same reasons,
even when the original product is acceptable. The grade is advisory: people can
still choose what they buy. The other three grocery workflows discover products
from a general ingredient or category request.

**Why:** The founder explicitly distinguished assessing one scanned product and
comparing alternatives from generic three-choice product discovery, then clarified
that a nutrition-only letter is not the intended overall personalized assessment.

**How to apply:** Keep scanned-product assessment and alternative discovery
separate. A card-summary simplification must not remove Product Scan's grading
or comparison purpose. Grades do not override allergy, dietary or clinical
restrictions, and missing evidence must not become invented measurements or
unverified recommendations. This product intent is not proof of comprehensive
medication-interaction coverage; verify established rules before claiming it.
Changes to grading meaning do not authorize weakening existing safeguards or
changing purchase controls.

Product Scan may explain evidence-supported comparisons or mandatory dietary
substitutions inside Product Details; its primary cards keep the approved actual
protein/carbohydrate summaries. This is not permission to restore comparative
ranking or legacy assessment panels in generic grocery discovery.

**Why:** The founder authorized a Product-Scan-only correction and explicitly
required preserving the other grocery workflows. Culinary examples illustrate
open-ended reasoning, not a fixed substitution list.

**How to apply:** Treat semantic category suggestions as retrieval hints only.
Keep real catalog verification and the complete current profile authoritative.
When a captured package supports nutrition comparisons, use its measurements,
not a randomly selected catalog peer or model recollection.

Historical nutrition letters and fresh personal-fit grades have different
meanings. Never silently turn an old saved nutrition A into allergy, diet or
clinical approval. A confirmed declared conflict controls the fresh grade even
without unrelated numeric facts; unknown requirements are not a fabricated D.

**Why:** The founder approved personal-fit grading after learning that the former
nutrition-only contract could preserve A alongside a milk-allergy conflict.

**How to apply:** Preserve the assessment's meaning when saving/restoring it.
Use an explicit new assessment to apply the newer meaning. Recorded medications
without supported interaction review must not receive favorable overall clearance;
an independently confirmed food conflict can still justify D.

Use the same established current-profile ingredient checks for the original and
for alternatives during discovery, before unsuitable candidates consume the
three choices. Feed individual declared ingredients into those checks, not an
entire comma-delimited declaration as one ingredient.

**Why:** Catalog-only selection missed the optional Anti-Inflammatory conflicts
found by the original's validator; combined declarations could also conceal a
secondary sugar conflict from ingredient-level interpretation.

**How to apply:** Reuse canonical validators without creating new clinical rules,
changing generic discovery or treating missing evidence as a positive conflict.
Research fields must contain actual culinary intent, never copied schema
placeholder wording; structural JSON validity alone does not establish that.

Diagnose catalog shortfalls by replaying the same source-record identities and
actual request wording before substituting a broader search.

**Why:** A successful generic search can retrieve entirely different records and
conceal the rejection that caused the user's empty result.

**How to apply:** Separate retrieval, culinary relevance, source-data integrity
and personal suitability. A relevance rejection is not evidence that the product
failed the person's allergy, dietary or clinical requirements.

## Product Scan restoration constraints

Preserve the current Product Scan architecture and improved discovery, dietary intelligence and verification. Historical commits are customer-experience references only, not permission to restore older engines, prompts or filtering. Every completed scan must actively target three appropriate alternatives, including when the original is aligned; an appropriate equivalent choice need not prove numerical superiority. Exhaust reasonable supported paths and explain shortfalls without inventing products.

**Why:** The founder explicitly required targeted functional restoration, an initial read-only wiring investigation and a proposed implementation before proceeding.

**How to apply:** Keep scan assessment separate from simplified grocery discovery. Preserve approved protein/carbohydrate cards, safety, English/Spanish parity and the live Development approval checkpoint; no Performance Nutrition reactivation or publication.

Do not make source-backed assessment depend solely on an optional model-generated transcription object when explicit nutrition text is already supplied. Independently validate literal source rows and units; model omissions are not proof that the input lacked evidence. Never infer missing measurements or default a failed assessment to B.

**Why:** A live model returned a grade and real catalog alternatives but omitted auxiliary transcription metadata, causing a supported grade to be hidden.

**How to apply:** Use the existing assessment engine, bind its grade to independently validated available evidence, and distinguish fresh assessments from restored historical results. Keep unsupported or ambiguous evidence unresolved.

Verify Product Scan through the assessment path actually dispatched by its UI; a passing full-text assessment is not proof of front-label/by-name grade restoration.

**Why:** The founder's fresh scan still had no grade through the by-name path after a different live text-input path passed.

**How to apply:** Identify the real request and its grade-suppression flags before claiming restoration or asking the founder to scan again. Treat working alternative selection separately from evidence for the original product.

Original-product grade evidence must be separate from eligible shopping alternatives. An unsuitable product must remain assessable; its assessment evidence never makes it a selectable recommendation.

**Why:** Restricting the grading context to already-eligible alternatives removes the very original product that needs a negative assessment. Passing full provider taxonomy/fact objects to the model also changed retrieval intent; concise declared ingredients/nutrient statements preserve its purpose.

**How to apply:** Bind grades to the independently matched original identity and source evidence, using the existing assessment call. Preserve original-source attribution and current-label uncertainty; do not borrow another brand's facts or weaken alternative eligibility.

Product Scan explanations should name the ingredients and explain their conflict with the person's eating requirements in ordinary language, not expose validator jargon such as “Blocked ingredient.”

**Why:** The founder found that wording confusing and asked for an understandable explanation of soybean oil and sugar in the active plan, not a universal claim that the ingredients are unhealthy.

**How to apply:** Preserve original evidence and independent allergy/medical warnings. Name a particular plan only when its attribution is established; otherwise explain the person's food-requirement conflict without guessing. Keep readability changes scoped to the requested panel rather than changing app-wide font preferences without approval.

## Shopping product actions

Shopping List rows containing an already-selected Grocery Coach product must hide
Change and Clear. Keep deletion, quantities, completion, identity and evidence.
Meal-originated rows retain product-selection controls, including selected brands.
Reuse reliable contribution provenance; do not infer origin from a brand name or
create a separate product system.

**Why:** The founder clarified that Grocery Coach already completed the choice;
customers can delete that item and select another through Coach.

**How to apply:** Scope this to Coach-origin selected products. Preserve existing
meal-card behavior and mixed meal contributions.

Shopping product options need two distinct explicit actions: save the product to the Saved Groceries library reached from the top of the Shopping List, and choose the product to populate the current generic shopping ingredient with the person's product choice.

Saving must not replace the shopping-list selection; choosing must not require saving first. Chosen identity must survive Online Shopping and retailer handoff through existing genuine links or retailer searches, without invented URLs or silent substitution.

**Why:** The founder clarified that showing three product names without either action does not deliver the planned shopping workflow.

**How to apply:** Diagnose and verify library bookmarking separately from shopping-row selection. Shared card appearance alone is not proof that either action is connected; preserve the established evidence and review distinctions.



## Smart Grocery List foundation approval boundary

The user approved Development-only shopping-list foundation work: preserve original ingredient qualifications and recipe quantities, persist optional structured product choices, and prevent incompatible qualifiers or different selected products from merging. Preserve generic shopping behavior and account isolation.

**Why:** The user wants reliable transfer, consolidation, saving, and restoration before connecting product-selection UI.

**How to apply:** No new selection UI, AI/catalog lookups, recommendation algorithms, prompts, clinical rules, or ranking changes. Inspect persistence first and stop for separate approval before any required migration or destructive change. No real customer data changes, GitHub push, or Production deployment. Use focused synthetic tests for transfer, identity, qualifiers, persistence, hydration, and consolidation.

## Mobile composer reference

The mobile Make a Meal input should match Find a Product: a large full-width text box above a separate row with voice on the left and send on the right.

**Why:** The founder compared the two mobile views and explicitly chose Find a Product as the reference because Make a Meal was bunched onto one line.

**How to apply:** Preserve that reference when changing the Grocery Coach mobile composer; keep the existing text, voice and submission behavior.
