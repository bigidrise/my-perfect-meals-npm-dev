# Ask Chef Specializations: Pregnancy Coach and Parent's Corner

Date: December 25, 2026. Development only. Design and inventory; nothing here activates a coach.
Basis: code inspection. No external sources were requested, so no publication or link below is newly verified.

## 1. Containment (implemented)

| Surface | State |
|---|---|
| `POST /api/my-perfect-beginning/parents-corner` | Paused: 403 `parents_corner_paused`, English and Spanish, before profile lookup or AI (`shared/parentsCornerAvailability.ts`) |
| Parent's Corner conversation GET / PATCH / DELETE and daily tip | Unchanged. Saved data stays readable and clearable. No AI call |
| `POST /api/pregnancy/ask` and `/setup` | Existing pause unchanged |
| `POST /api/coaching/message` | Accepts `corner` only |

Not covered by this pause, because they are meal generation and not coaching: `/api/my-perfect-beginning/meal-options`, `/generated-meals`, and the create-dish routes. They also use AI for children. **Founder decision 1:** leave them on, or review them too.

Production is unchanged until a release is approved.

## 2. Modern conversational path

### Current
- `server/services/coaching/engine.ts`, `CoachingEngine.run`: anything other than `corner` goes to `StructuredCoachingEngine` (the old path).
- `conciergeConversation.ts` and `conciergeInstructions.ts` assume `corner`: instructions, navigation, creator handoffs, response schema and the returned `meta.specialization`.
- `shared/coaching/types.ts` already allows `pregnancy` and `pediatric`; `adapters/index.ts` registers only `corner`.
- `server/routes/coachingEngine.ts` accepts only `corner`.

### Problems to fix before any new specialization
1. **Conversations are not separated by child.** `resolveConversation` finds the open conversation by owner and specialization. Two children would share one history.
2. A supplied `conversationId` is checked for owner only, not specialization or subject.
3. Coaching memories are loaded by owner and specialization, not subject.
4. Adapter safety rules are plain substrings and receive no age or stage.

Items 1 to 3 are design risks for new specializations. They are not a current Parent's Corner path, which uses its own per-child table.

### Smallest safe extension
1. Add an optional `conversationProfile` to `CoachSpecializationAdapter`: instructions, allowed response fields, navigation on/off, pre-check and post-check. `corner` supplies today's values.
2. In `run`, route on whether the adapter has a profile, not on the name `corner`. A specialization without one returns "unavailable". **It never falls back to the structured engine.**
3. In `runConciergeConversation`, take instructions and specialization from the profile. New specializations start with no navigation, creator handoffs or member macro targets.
4. Match conversations and memories on owner, specialization, subject type and subject id.
5. `loadSubject` authorizes the child with the existing `loadOwnedActiveChildProfile`.
6. Keep authentication, turn persistence, clear-conversation, `getAIChatParameters("coaching")` and regional localization as they are.

Protect general Ask Chef with a test that its instructions, response schema and routing are unchanged.

Integration points: `shared/coaching/types.ts`, `engine.ts`, `conciergeConversation.ts`, `adapters/index.ts`, new `adapters/pregnancyAdapter.ts` and `adapters/pediatricAdapter.ts`, `routes/coachingEngine.ts`, `shared/coaching/askChefRelease.ts` (a separate off-by-default switch per specialization).

Legacy history stays in `pregnancy_conversations` and `parents_corner_conversations`. **Decision 2:** show it read-only, or start fresh without deleting it.

## 3. Knowledge inventory

| Source | Role | Form |
|---|---|---|
| `client/src/pages/Learn.tsx` | Member education | Text inside the page |
| `client/src/components/MedicalSourcesInfo.tsx` | Sources page and dashboard dialog | Text and links inside the component |
| App Library to `generated-artifacts/chef-runtime/libraryKnowledge.generated.ts` | Ask Chef education | Generated |
| `services/coaching/platformKnowledge.ts`, `platformHelpKnowledge.ts` | Ask Chef feature knowledge | Data |

### Can one interface connect them?
Yes, as a thin index, not a new library: one entry per topic with `id`, `status` (available or proposed), pointers to the existing Learn and Sources sections, and evidence ids. Text in Learn and Sources must first move into shared data that both the page and Ask Chef read. Move only the topics the coaches need, keeping wording and translation keys.

### Topic coverage (keyword check, not a content review)

| Topic | Learn | Sources | Ask Chef knowledge |
|---|---|---|---|
| Mifflin-St Jeor and macro method | Yes | Not found in this component (the Macro Calculator links it) | Not found |
| USDA composition | Yes | Yes | Not found |
| Raw vs cooked | Mentioned | Mentioned | Not found |
| Recipe yield and servings | Mentioned | Mentioned | Partial |
| US and metric | Yes | Not found | Partial |
| Starchy and fibrous carbohydrates | Yes | Not found | Not found |
| SafetyGuard and physician precedence | Yes | Yes | Partial (physician only) |
| Estimated vs calculated | Mentioned | Mentioned | Barely |
| Food weight vs nutritional grams | Not found | Not found | Not found |

Code to describe from: `macroCalculatorEngine.ts`, `recipeNutritionReconciliation.ts`, `recipeIngredientMeasurement.ts`, `shared/ingredientMeasurements.ts`, `shared/units.ts`.
Portion intelligence is still a proposal (`docs/portion-intelligence-foundation-proposal.md`). The 95–96% figure is an engineering target; a search of app code found no place claiming it.

## 4. Evidence registry

File: `server/services/pediatric/clinicalEvidenceRegistry.ts`. 20 records, all version 1.0.0, effective 2025-01-01, status `approved`.

| Condition ids | Authorities | Review date | Expired |
|---|---|---|---|
| pku, g_tube | AAP, AND, NIH or NASPGHAN | 2027-01-01 | No (7 days left) |
| t1d, t2d | AAP, ADA, AND | 2026-01-01 | Yes |
| ckd | AAP, KDOQI, AND | 2026-01-01 | Yes |
| cystic_fibrosis | CFF, AAP, AND | 2026-01-01 | Yes |
| failure_to_thrive | AAP, AND, WHO | 2026-01-01 | Yes |
| celiac, ncgs | NASPGHAN, AAP, AND | 2026-06-01 | Yes |
| liver_disease, crohns, uc | NASPGHAN with AAP, CCFA or AND | 2026-06-01 | Yes |
| jia, lupus | ACR, AAP, AND | 2026-06-01 | Yes |
| iron_deficiency, pediatric_obesity, underweight | AAP, AND, CDC, AHA | 2026-06-01 | Yes |
| adhd_eating, autism_sensory, dysphagia | AAP, AND, NASPGHAN | 2026-06-01 | Yes |

Findings:
- 18 expired; the other 2 expire on 2027-01-01.
- Expired records are still applied. `getApprovedProtocolIds` ignores the review date; staleness is only reported.
- No record names an approver, and none has a link. `approved` is not evidence of clinician approval.
- References are citation strings. None was verified in this assignment.

**Decision 3:** should expired records keep applying to meal generation until reviewed? Removing them could also remove protective restrictions, so do not change this without a clinician.

### Proposed extension (same registry, no copies)
Add to each record, borrowing Hydration's field names (`research/sources.json`): `url`, `publicationDate`, `populationScope`, `ruleSupported`, `sourceVerification` (unverified, verified with date and person), `clinicalApproval` (none, or name, role and date). Keep `status` and `reviewDate`; derive expiry. Add a `domain` of pediatric or maternal. Never renew dates automatically.

### AAP breastfeeding policy
Sources currently cites the 2012 policy (PMID 22371471). Replacement candidate: Meek and Noble, "Policy Statement: Breastfeeding and the Use of Human Milk", *Pediatrics* 2022, doi 10.1542/peds.2022-057988. **Not adopted and not verified as current.** **Decision 4:** allow me to check it online; then update the Sources entry and its description in English and Spanish.

## 5. Safety design

Before AI (extends `services/coaching/safety.ts`, never weakens global rules):
- Authorize, then resolve the maternal or child profile. Missing stage or age: ask; never default.
- Match meaning groups (who, symptom, severity) in English and Spanish, not only exact phrases.
- Emergency replies are fixed text and need no AI.
- Draft trigger groups for clinicians: pregnancy bleeding or fluid leak, reduced fetal movement, severe headache or vision change, severe pain, fever; postpartum up to one year (bleeding, chest pain, breathing, leg swelling, thoughts of harm); infant fever by age, breathing difficulty, dehydration, green or bloody vomit, blood in stool, unresponsiveness, seizure, choking, allergic reaction, suspected poisoning.
- Temperature and age thresholds are deliberately not set here; they come from a verified source and clinician sign-off.

During AI: approved scope and evidence only; physician restrictions win; no adult macro targets or weight-loss logic.

After AI: a separate deterministic check for doses, medication, supplements, diagnosis, formula mixing or concentration, restrictive diets, allergens, unsafe foods for the age or stage, and citations not in the registry. Reuse `scanGeneratedOutput` for pediatric food content. A failed check returns fixed safe guidance.

## 6. Clinical and privacy review

Reviewers: OB/GYN, pediatrician, registered dietitian with maternal and pediatric experience.
Package: scope and prohibited topics, trigger groups, source-to-rule map, conflict rules, English and Spanish examples, known limits, test results. Each approval records name, role, date and version.

Privacy items needing assessment (no compliance is claimed): adult-caregiver-only access, per-child isolation, who besides the caregiver can see conversations, retention and deletion, what profile data is sent to the AI provider, consent wording, and whether HIPAA, COPPA or state consumer health laws apply.

## 7. Deterministic test plan (mocked AI)

| Suite | Cases |
|---|---|
| Routing and general Ask Chef unchanged; no structured fallback | 12 |
| Authorization and child or conversation isolation | 16 |
| Emergency triggers, English and Spanish, no AI call | 36 |
| Post-response screening and citations | 20 |
| Missing information, scope, pause behavior | 12 |

96 in five suites. Within 100 only if nothing needs a rerun, so expect to ask for more.

## 8. Estimate

My working time, rough; excludes your review and clinicians.

| Step | Estimate |
|---|---|
| A. Engine extension and conversation isolation, coaches off | 20–40 minutes |
| B. Safety checks before and after, both languages | 30–60 minutes |
| C. Registry fields, knowledge index, shared Sources and Learn data | 30–60 minutes |
| D. Two adapters and screens, still off | 30–45 minutes |

Recommended order: A, B, C, D. Clinical review time is unknown.

## Decisions needed
1. Review child meal generation routes too?
2. Legacy conversation history: read-only or fresh start?
3. Expired pediatric records: what should apply meanwhile (with a clinician)?
4. May I verify the 2022 AAP policy and reference links online?
5. Who are the clinical reviewers?
6. Approve step A?
