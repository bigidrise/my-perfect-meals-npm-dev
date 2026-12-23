---
name: Product evidence authority
description: Authority boundary for internal packaged-product discovery before customer-facing integration.
---

**Current founder requirement:** One consistent product-recommendation safety standard must cover Grocery Coach, Find Product, Product Scan, Shopping List options and other grocery callers. Honor current dietary identity, allergies, avoided foods, medical nutrition needs and physician restrictions; identify the actual product and evaluate its evidence. Known conflicts are rejected; insufficient evidence is never verified compatibility. This supersedes any earlier allowance to describe unresolved products as suitable merely because they received a Profile-Matched Pick label.

**Why:** The founder explicitly clarified that the goal is shared recommendation safety across grocery features, not just Shopping warning cleanup. Cardiac soy-sauce advice should use existing medical guidance and actual sodium evidence; shrimp allergens and dietary conflicts must be excluded everywhere.

**How to apply:** Investigate and report the smallest reusable corrections before changing safety logic. Preserve ordinary shopping intent separately from suitability, reassess relevant profile changes, and never invent clinical thresholds.

**Standing development scope:** "Our only active development priority is completing and verifying the My Perfect Meals Shopping List functionality." Cover Grocery Coach, Find Product, Product Scan and Shopping List Product Options. Recommendations should help the client using their current dietary preferences, allergies, foods to avoid, medical needs, lab-work needs and protocols. English/Spanish corrections within these Shopping workflows are authorized; do not work on unrelated localization, Beverage Creator, Recipe Maker or other queued tasks. Keep unfinished Beverage work preserved separately. Development only; no commits, pushes, merges or deployments without explicit approval. Do not automatically start another task when this work finishes.

**Why:** The user explicitly limited active work to the complete grocery recommendation and Shopping List workflow.

**How to apply:** Keep verification and corrections within that workflow. Reuse applicable existing customer/physician guidance rather than rebuilding the clinical system or inventing new limits. Useful qualified recommendations are distinct from unsupported compatibility claims; known conflicts remain rejected.

**Rule:** Treat subject resolution, reviewed product-rule policy, and exact source evidence as separate gates. A condition name, support toggle, legacy provider prompt, or evidence template cannot itself create an executable clinical packaged-product restriction. An exact barcode record observed now establishes source identity, not current formulation; never transfer its observation date to its ingredient or nutrition facts. Unknown fact freshness and rule-specific thresholds remain unresolved rather than receiving convenience defaults. Product Scan's by-name or scanned-label verdict is not a catalog eligibility decision.

**Why:** MPM's established food rules are spread across the envelope, daily planning, Human Food, and shadow clinical authority. A correct evidence reducer can still produce incorrect safety claims if its caller invents who the subject is or what threshold applies. The Human Food Context fingerprint includes a fresh generation-chain ID and timestamps on every resolution; comparing fingerprints from two healthy reads caused a false “profile could not be verified” error. A universal unresolved identity-freshness policy made every Development catalog card say “check the label,” even for people with no active hard rule; exact record identity and formulation age are different questions. USDA publication/retrieval dates do not prove a current package formulation, and its public DEMO_KEY is rate-limited. Open Food Facts search can return irrelevant hits even for a specific query; its index is not package evidence. Product Scan's full-analysis prompt assumes a verified scanned label; catalog ingredients do not satisfy that premise. Development and Production share clinical data, so isolated tests must not be mistaken for live policy approval.

**How to apply:** Resolve the subject again for the actual decision, but never compare separate Human Food Context fingerprints for equality; compare only the safety-relevant search intent built from the first read and use the later resolved subject for all candidate decisions and commentary.

**Shared Development standard:** Every specific branded product presented as compatible must use the same exact-product checks against the customer's current requirements. An unresolved rule or insufficient evidence remains unknown, not a Profile-Matched compatibility claim. Useful source-backed comparisons and explicit shopping references may remain available without implying approval.

**Why:** The user approved one consistent verification standard across Grocery Coach, Find Product, Product Scan alternatives and Shopping List Product Options, rather than a second, less strict recommendation layer. They want useful personalization, not impossible guarantees about a changing physical package or a new clinical engine.

**How to apply:** Reject known conflicts and distinguish missing customer authority, missing product evidence and missing applicable rules. Never claim allergen absence, current-package clearance or daily low-carb compliance from catalog facts. A saved shopping identity and historical assessment are not current compatibility; retain identity, quantities, recipe provenance and original evidence when reassessment is needed. Do not use per-request generation identifiers to invalidate an unchanged safety context.

Product records must preserve original statements, serving basis, market/variant, source, observation and retrieval dates; AI suggestions and the legacy barcode `verified` boolean do not count as proof. For Open Food Facts fallback, filter index hits against the requested food and US market, then fetch the exact barcode and recheck identity before using any fact. Keep catalog interpretation fact-cited, bound to the exact subject decision, and non-decisional; never pass catalog text as a verified scanned label. Search past rejected or unverifiable candidates within a bounded budget, and never call an unresolved case eligible.

## Nutritional grading is separate from product clearance

A supported A–D nutritional alignment grade must not imply allergy, medical or current-package compatibility. Category alternatives do not establish a grade for the category. By-name grading needs evidence for the actual named product, not a different matching ingredient or brand.

**Presentation rule:** The founder requires the original compact A–D grade, differentiated Chef verdict and four visible Kids/Adults/Your Diet/Your Goal cards. Cards may give useful nutritional education without asserting package or household safety. Supporting detail remains collapsed; safety restrictions remain visible.

**Why:** The founder requested restoration of useful historical assessments, not repeated insufficient-evidence messages or the historical unsupported product facts.

**How to apply:** Keep a concise supported grade reason distinct from the purchase verdict. Any retained comparative claim needs its actual defensible reference; personalized suitability does not require one. Attribute only to resolved originating guidance. Healthy-fat composition is not authority to increase total fat. Document clinical-significance policy questions rather than inventing new thresholds.

Useful personalized category guidance is a successful analysis without an A–D grade. Independent catalog checks can succeed when personalized analysis fails; that fallback must not imply that personalized nutritional alignment was established.

**Why:** The founder explicitly requested useful Product Scan grades while preserving unknown compatibility and all known conflicts, then distinguished reliable category guidance from both grades and successful catalog fallback.

**How to apply:** Assess nutritional evidence and compatibility separately, retain explicit uncertainty, and preserve the facts supplied to the assessment. Do not manufacture a grade when evidence is absent or changes. Do not discard validated category guidance solely because exact-product evidence is unavailable. Use catalog-check wording, not a personalized alignment claim, when personalized analysis is unavailable.

## Category discovery does not prove named-product retrieval

Public catalog search may return a product for a generic category yet fail to return that same product when its displayed brand and name are searched.

**Why:** Real-provider checks exposed this difference even when category discovery returned useful options. Provider search ranking and brand/name representation are not exact-identity lookups.

**How to apply:** Verify named-product retrieval independently. Preserve full requested identity during relevance checks, treat search leads as non-authoritative, and report unresolved retrieval rather than broadening eligibility or inventing a grade.

## Practical recommendation priorities

My Perfect Meals is baseline nutritional guidance, not an exhaustive search for the healthiest product. Be strict about safety and explicit dietary requirements, flexible about nutritional optimization, and practical about everyday choices. One or two reasonable branded options are enough; never force three.

**Why:** The founder explicitly distinguished strict requirements from supported optimization and personal preferences. Added sugar is not an automatic prohibition; a condition name alone cannot establish a nutrient cutoff. Catalog retrieval is not a Profile-Matched nutritional advantage.

**How to apply:** Reuse existing subject, protocol and evidence checks. Compare available like-for-like evidence against actual supported guidance before soft preferences and brand variety. Preserve unknown certification and compatibility, original manufacturer values, concise cards and expandable Product Details. Do not add grading or detailed explanations as part of selection corrections.

## Nutritional benefit labels

The founder's clarified direction is identifiable commercial products with concise personalized suitability, not comparative superiority. Products need not beat another brand or optimize every priority. Primary recommendations should not depend on percentages or arbitrary reference products; defective comparisons must not continue affecting ranking. Keep supported factual nutrition in Product Details.

**Why:** The founder wants customers to know what actual product to buy and why it reasonably fits them: “Not perfect, better.” Generic ingredients are appropriate for meal generation, not substitutes for identifiable brands/products in Find Product or Find Brands.

**How to apply:** Reuse existing catalog identity, profile authority, safety, qualitative guidance and shared presentation. Be flexible about optimization, strict about mandatory dietary identity, allergies and established clinical restrictions. Retain commercial variants, quantities, Details, shopping and saving actions, and English/Spanish runtime parity. The clarification authorizes investigation/planning only until implementation approval.

Omit unsupported, negligible, conflicting or paused-context benefits. Keep missing micronutrients unknown, preserve ALA/EPA/DHA identities and source units, and never infer “No added sugar” from an absent or rounded-zero field. Retain existing safety warnings, current-label review and collapsed original Product Details.

**Rule:** Ranking and benefit labels share interpretation of general authorized priorities. Pre/post-workout, rest-day, competition-phase and temporary symptom/tolerance guidance must not become everyday shopping objectives. Maintenance or moderation alone does not mean nutrient reduction. Profile indicators describe explicit resolved identities, not incidental words in another protocol's guidance.

**Why:** Hands-on review found Lower Fiber from situational performance text and Lower Calories without a general calorie-reduction goal; keyword-derived profile chips also obscured the distinction between actual protocols and references to them.

**How to apply:** Preserve provider precedence, hard safety gates and shadow separation. Keep exact scanned identity separate from category discovery; exclude reliable same-product identities without excluding generic requests. Protect full commercial names and original evidence, not generic food words, during explanation translation. Category taxonomy is food classification, never suitability.