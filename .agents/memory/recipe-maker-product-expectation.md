---
name: Recipe Maker product expectation
description: User-stated requirement for Recipe Maker generation reliability.
---

The user stated: “Recipe Maker needs to make recipes no matter what,” including with GLP-1.

**Why:** The user stated this requirement after two failed Recipe Maker attempts.

**How to apply:** Use this as the product expectation when assessing Recipe Maker generation and recovery behavior.

The user also requires preserving the requested food identity while adapting ingredients and portions to the selected nutrition plan, without weakening applicable medical, allergy, or dietary restrictions.

**Why:** The user supplied this direction and confirmed that the identity-preserving correction, with safeguards retained, was the correction they wanted.

**How to apply:** Do not replace a named pastry with a generic protein bowl merely to produce an option. Report a genuine unresolved restriction rather than claiming every food can be generated.

Ingredient forms, quantities, and preparation must agree in English and
Spanish. Never silently convert dried ingredients into cooked ingredients, or
vice versa, without accounting for quantity and nutrition differences.

**Why:** The user explicitly required this recipe-accuracy rule after
dried-versus-canned lentil inconsistencies.

**How to apply:** Preserve source ingredient notes and quantities, use shared
deterministic validation with existing bounded retries, and reject unresolved
inconsistencies rather than guessing conversion factors or altering clinical
calculations. This accuracy check never replaces dietary or safety validation.

Category recognition and numeric compliance alone do not prove that a recipe passes its complete clinical validation.

**Why:** A low-fat pastry fixture still failed an established ingredient rule. A mocked category handoff would have missed that limitation.

**How to apply:** Test representative ingredients with the actual clinical validator and negative controls. Do not rename ingredients or mock acceptance just to make a recovery test pass.

Recipe Maker reliability must be checked with unmodified provider outputs as
well as controlled fixtures; successful dish recognition is not proof that the
ingredient and single-serving generation contracts work.

**Why:** A corrected dish classifier still left real tacos and muffins unable
to generate. Good fixtures concealed conflicting counted-egg guidance,
unsupported counts for tortillas, and batch quantities presented as one serving.

**How to apply:** Keep generation instructions aligned with existing validators,
use specific feedback inside the existing bounded retry, and exercise the real
candidate preflight with no account persistence. Do not fix the mismatch by
relaxing measurement evidence, guessing conversions, or increasing retry loops.

GLP-1 medication use alone should not universally prohibit a requested pastry; assess portions, ingredients, composition, individual tolerability, and applicable clinical restrictions.

**Why:** The user explicitly stated this product requirement when asking for a separate review of the existing pastry restriction.

**How to apply:** Verify the clinical basis of a restriction before recommending a policy change. Keep that review separate from recipe-formatting corrections, and preserve genuine safety requirements.

Recipe Maker's active inputs remain Choose Photo and Camera; hide Speak and Type reversibly, without changing Companion product scanning or other creators. Development may also show the requested disabled From Scratch pill.

**Why:** The user said the photo workflow works better and that Craving and the other creators already cover non-photo creation.

**How to apply:** Keep the photo-based recipe workflow intact. The founder subsequently requested a matching From Scratch placeholder, not a working recipe-generation pathway. Keep that pill inactive until explicitly authorized to implement it. Do not restore Speak/Type or remove shared scanning functionality during unrelated modal changes.
