---
name: Localization language policy
description: Founder requirements for Auto language intent, Spanish completeness, and evidence-led localization scope.
---

Auto is a persistent user choice that follows the current device language, not permission to overwrite the account with a detected explicit language.

**Why:** The founder explicitly required proper Auto handling without persisting Auto as an explicit language.

**How to apply:** Preserve Auto when adding generation-language propagation, session restoration, or new language selectors. Keep the resolved display language separate from the saved choice.

The product goal is a consistent Spanish experience across every applicable supported area without requiring English to navigate. Complete the existing localization system rather than replacing it.

**Why:** The founder accepted the architecture audit and authorized phased completion, with clinical wording reviewed separately.

**How to apply:** Keep interface, generated content, professional workflows, and delivery channels within their approved phase. Never interpret an interface phase as authorization to change clinical or nutrition rules.

Every page in the platform must have back controls in the selected interface language, including named parent destinations, not just a corrected example page.

**Why:** The user repeated that fixing the Diabetic Builder alone was insufficient and explicitly required every page.

**How to apply:** Cover shared headers, individual pages, desktop/mobile variants and accessible back labels. Preserve destinations and callbacks; translate ordinary navigation without expanding clinical wording approval.

Current release customer-selectable languages are only Automatic, English and Español. Automatic supports only English/Spanish, with English fallback for other device languages. Unsupported saved languages display English without rewriting their account value. Preserve dormant language definitions, resources and code for future activation.

**Why:** The founder explicitly limited current release choices to EN/ES and required the smallest change to the existing Language page and system, not another selector, engine or page.

**How to apply:** Keep language separate from measurement/country. Filter customer choices through existing preference resolution, retain raw saved unsupported intent until an explicit user selection, and describe interface language rather than AI alone. Keep an accurate incomplete-Spanish footer until coverage is verified. Report overlap with measurement or Spanish tasks before editing overlapping code; never weaken release checks.

For newly scoped consumer copy, an additive English/Spanish namespace with ordinary English fallback is preferable to filling sibling locales with untranslated placeholders.

**Why:** The approved scope preserves every existing catalog value and explicitly excludes paid completion of other languages; a parity workaround must not misrepresent translation coverage.

**How to apply:** Keep legacy catalog gates intact, verify new namespace parity and interpolation separately, and explicitly disclose that legacy JSON scanners do not measure the additive namespace.

The first-time Spanish experience must begin before login or registration by automatically detecting Spanish on the device, without requiring an account, saved preference or manual language selection.

**Why:** The founder identified this as the original device experience problem and explicitly required it not be lost in broader localization work.

**How to apply:** Include fresh-session Spanish-device checks on public entry, login and registration alongside English fallback and explicit-language-choice checks.

Hardcoded-string scanner results are candidates, not confirmed customer defects.

**Why:** The founder specifically said not to chase scanner findings blindly and to prioritize text actually visible to customers.

**How to apply:** Verify visibility and meaning before extracting strings; preserve product names and identifiers and distinguish static evidence from browser/provider verification.

Before reporting missing translations, resolve imported helper aliases, the caller's namespace and plural resource forms; distinguish a missing English value from a missing Spanish value.

**Why:** A bare-key or helper-name scan can falsely classify connected consumer phrases and plural messages as missing, and a Spanish-only entry is not an untranslated-Spanish defect.

**How to apply:** Treat initial lookups as candidates until source ownership and actual resource resolution are reconciled. Keep dictionary presence separate from runtime visibility and semantic approval.

Connect new additive catalogs and custom translation helpers to the static
localization guard in the same change, including its historical comparison path.

**Why:** Runtime-connected catalogs can otherwise stop the guard at registration,
while unrecognized helpers can be misclassified despite working translations.

**How to apply:** Add explicit, nonexecuting registrations and regression fixtures.
Require connected files, tolerate genuinely unconnected historical modules, and
retain protected-wording review. A repaired scan is not a cleared findings queue.

Required first-run consent gates cannot be treated as optional untranslated exceptions when claiming a Spanish consumer journey is complete.

**Why:** Translating headings and buttons still makes a Spanish-speaking new user read and accept English; clinical/legal review requirements block completion rather than remove the gate from scope.

**How to apply:** Prepare exact Spanish wording for explicit approval without activating unapproved clinical/legal copy. Keep the task incomplete until the required explanation and acknowledgments are translated and their existing checkbox behavior is verified.

The founder approved the revised 32-section English/Spanish onboarding comparison for Development implementation only. Preserve both required consent checkboxes, the onboarding route, all medical/AI disclosures and current clinical safeguards; no Production deployment is authorized.

**Why:** The founder explicitly approved this bounded wording after the side-by-side source-fidelity review.

**How to apply:** This approval is for onboarding copy, not broader clinical language or medical/legal certification. Changes to the approved disclosure/acknowledgment meanings need renewed approval.

Keep the application-wide localization inventory as a separate task. Do not begin additional translation work until the founder reviews that inventory and authorizes the next scope.

**Why:** The founder requested a customer-surface inventory that distinguishes actual text from scanner candidates and identifies shared fixes, rather than assuming a centralized language engine translates every feature.

**How to apply:** Include routes, features, modals, sheets, menus, notifications, shared components and mobile/desktop variants. Report broad phase scope separately from measured coverage; connect future languages through the existing architecture.

Finish the read-only application-wide localization inventory before translating individual pages. Keep measurement repairs separate from broad translation work, and reuse the existing measurement infrastructure rather than building another system.

**Why:** The founder reviewed the international audit and explicitly selected inventory-first work, with measurement findings reserved for a separate, carefully tested repair.

**How to apply:** Map untranslated pages and shared text owners without application-code changes or paid AI services. Return shared-first priorities for review; do not combine unit or nutrition changes with translation implementation.

After reviewing the completed inventory, the founder selected a Development-only next scope: shared food components, Recipe Maker, Create a Dish, Grocery Coach and shopping, with a permanent new-interface-text localization check established before implementation.

**Why:** The founder wants shared-first reuse and prevention of newly introduced English interface text, not another broad inventory or a separate Spanish application.

**How to apply:** Use the existing EN/ES architecture, preserve English, verify desktop/mobile and report protected content for separate approval. Keep clinical/legal wording, server messages, measurement repairs and broader Business Center/ProCare expansion separate; never weaken existing release checks.

Copilot and voice-service removal require a reviewed dependency audit and explicit approval; localization work alone does not authorize disconnecting narration.

**Why:** The founder requested the smallest safe way to remove unnecessary ElevenLabs narration while preserving essential text features and accessibility, and explicitly required review before removal.

**How to apply:** Distinguish narration, microphone input, transcription, browser speech, recorded media and text-based Copilot functionality. Propose a bounded shutdown separately; do not treat deleting a voice secret as an approved implementation.

Once the founder authorizes an existing localization sequence, implement that sequence rather than reopening planning or creating duplicate tasks.

**Why:** The founder explicitly directed, “Proceed with implementation, not another planning cycle.”

**How to apply:** Execute the authorized prerequisites and scope directly. A narrowly required approval or a genuine verification blocker is not permission to redesign the sequence or expand its scope.

Anonymous welcome/login screens must retain the non-sensitive local UI language
choice; only a verified account supplies a replacement account preference.

**Why:** The targeted founder-reported correction demonstrated that anonymous
startup reset explicit Spanish to Auto, making translated public screens revert
to English on an English/default-English browser. This was not missing welcome
or login resources. The founder required explicit Spanish across public screens
and Auto to remain a stored intent.

**How to apply:** Preserve language hint storage independently of authentication
status, without treating the hint as identity or permission. Keep verified
account switching authoritative, fresh Spanish-device detection intact, and
Auto distinct from its resolved EN/ES display language.

A missing language on a temporary login/MFA identity is unknown, not an
authoritative choice of Auto.

**Why:** The real login-to-profile handoff briefly changed explicit Spanish to
device English (and explicit English to device Spanish) before the canonical
profile restored it. Anonymous hint retention alone did not prevent this.

**How to apply:** Retain startup intent through incomplete login identities.
Apply explicit EN/ES/Auto from the hydrated profile before paint; do not add a
timeout, delay authentication, or promote the routing cache into profile
authority merely to prevent the language flash.

Medical-reference localization must preserve official study titles, authors,
journal citations, PMIDs, institution names and external URLs as authoritative
metadata. Approved Spanish display titles and descriptions are presentation
only; protected clinical explanations require qualified approval.

**Why:** The founder requested one centralized EN/ES presentation, not a separate
Spanish resource system, and explicitly separated translated explanations from
authoritative source records and clinical behavior.

**How to apply:** Reuse existing locale and clinical-review infrastructure,
retain canonical citations alongside any approved display title, preserve link
behavior, and never assume external websites will display Spanish or control
the user's browser translation.

Structured builder localization proceeds in bounded groups: shared components
and General Nutrition first, then verification and a report before any
additional builder's page-specific localization.

**Why:** The founder ended one-screen-at-a-time fixes but explicitly required
approval before expansion; shared-component inheritance alone does not
authorize another builder's page-owned copy.

**How to apply:** Reuse the completed inventory and EN/ES architecture, finish
the current group's checks, identify remaining English/protected wording and
stop for approval. Keep Medical Resources implementation separate. Builder
coverage includes selection/entry screens and open shared modals, not only
meal boards; report those states explicitly rather than treating shared-card
translation as full-builder completion.

For later feature groups, finish the founder-selected batch and stop for their
visual review before starting the next group.

**Why:** The founder explicitly requested completing one batch, checking how it
looks, and only then moving to the next.

**How to apply:** Implement and verify the approved group directly. Do not turn
the review pause into another planning round or start a broader batch.

The long-term requirement is a plug-and-play multilingual architecture across
consumer features, builders, creators, meal cards, modals, Academy, ProCare,
professional studios, Business Center and shared navigation. Future languages
must enter through centralized resources and validation, not rewritten pages,
duplicate meal cards, separate language pages or per-page language switches.

**Why:** The founder explicitly stated this platform-wide architectural
requirement while approving a bounded four-builder ordinary-interface batch.

**How to apply:** Keep new interface copy connected to the existing shared
localization infrastructure. Broad architectural coverage is a long-term
requirement, not authorization to localize more features or activate languages.
Preserve authored/history content and distinguish interface translation from
AI-generated recipe language.

Server-supplied, application-authored display labels and cached built-in quotes
are still interface localization work, not automatically exempt original records.

**Why:** The founder found English in the Nutrition Life Plan's protocol/cuisine/
goal/priority labels and journal interface after earlier localization corrections.

**How to apply:** Reconcile every visible phrase in supplied screenshots. Use
closed, source-owned display maps for system labels; preserve actual journal
prose, medication records and unknown professional wording. State remaining
clinical/legal holds explicitly rather than claiming a fully Spanish screen.

The founder approved exactly six Training Schedule explanation translations for
Development: the three Power Training bullets, plus low-fuel, high-recovery and
power-adaptation meal-influence paragraphs. Other explanatory branches remain held.

**Why:** The founder explicitly selected “Approve for Development” after reviewing
the complete six-paragraph Spanish proposal.

**How to apply:** Preserve that exact wording and the Development-only boundary;
do not infer approval for other advice, nutrition changes or Production activation.

Support-strip headings and condition display names are explicitly in localization
scope across all meal builders, including Clinical Supports and Hormonal & Metabolic.

**Why:** The founder identified these same English sections across the builders
and requested that all of them be translated, not just the example page.

**How to apply:** Localize display names without altering canonical condition keys,
activation, indicator colors or clinical rules. This does not approve advice prose.

The founder approved Development-only Spanish display of generated ingredient/
product-analysis explanations, including verdicts, personalized bullets,
comparison reasons and availability text. Product names, numerical claims,
grades, safety decisions and saved originals must remain unchanged.

**Why:** The founder explicitly approved extending the interface correction to
generated explanations, while preserving the existing safety-validation authority.

**How to apply:** Keep translation presentation-only and use the existing translation
service. Do not request Spanish upstream of English-sensitive clinical checks,
replace saved evidence, regenerate an assessment merely to translate it, or infer
Production approval. Built-in profile-factor names are ordinary display labels
and should resolve directly from shared resources without requiring an AI call.

Biometrics localization covers the entire experience, including expanded lab
work, therapeutic medication rows, pop-up modals and problems reported after
someone changes their lab work—not only the labels shown in screenshots.

**Why:** The founder explicitly repeated the full-page scope and specifically
included lab-change warnings and problem messages.

**How to apply:** Complete the Development presentation scope while preserving
canonical measurements, doses, saved names, clinical decisions and safeguards.

The founder requires Spanish throughout the entire Macro Calculator, including
all reachable pop-ups and conditional states, not only its visible main labels.

**Why:** The founder repeated, “the entire macro calculator,” when redirecting
work back to this feature.

**How to apply:** Include guided and returning-user paths, expanded panels,
educational/source dialogs, validation, notifications and save confirmations.
Keep canonical measurements, nutrition calculations and stored records unchanged.

Edit Profile localization belongs in the normal release path, not behind a new
Development-only switch. Reuse existing catalogs so another language does not
require revisiting each profile control.

**Why:** The founder explicitly rejected Development-only restrictions for this
localization and asked for catalog-based extensibility.

**How to apply:** Keep display text separate from canonical identifiers and
personal text. Preserve independent clinical availability holds. Authorization
to implement localization is not authorization to publish or change infrastructure.

Platform-wide protected translations follow a reusable three-tier policy: Tier 1 (informational/evidence disclosures) uses single-pass AI-assisted linguistic verification; Tier 2 (pre-authored safety outcomes, restrictions, and numerical thresholds) and registered Tier 3 (care-boundary/legal disclaimers) use enhanced independent linguistic verification (exact source SHA-256, placeholder/token integrity, centralized glossary, back-translation, polarity/negation preservation, and second-pass review) for Development testing while preserving qualified human review requirements before Production release. Unregistered, unknown, or source-modified keys always fail closed to clinical linguistic review.

**Why:** The founder adopted this as a platform-wide architectural policy after reviewing the safety risk of English-only fallback for non-English users and distinguishing faithful translation of existing authoritative outputs from authoring medical guidance.

**How to apply:** Reuse the shared protected translation policy registry, centralized glossary, shared resolver (including safe localized unavailability fallback), coverage report, and feature-localization workflow for every feature rather than creating per-feature translation engines. Routine faithful translations do not require repeated founder wording approval; escalate genuine ambiguities, policy changes, or unresolved safety concerns. Never claim human or clinical credentials on AI-assisted verification records, and never modify clinical algorithms, thresholds, allergy enforcement, or physician authority.

## Keep new text translatable

Every new customer-facing string goes through the shared translation catalogs, never a component-local language dictionary.

**Why:** the owner wants adding a language to be a catalog addition, not code changes.

**How to apply:** ship Spanish with the text. Note that the code-based catalogs cover only English and Spanish; other locales have JSON files only, so a new language still needs those catalogs added and Spanish-only code checks generalised.
