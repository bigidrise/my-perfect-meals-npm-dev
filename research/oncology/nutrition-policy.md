# My Perfect Meals Oncology Nutrition Policy

Policy version: MPM-ONCOLOGY-POLICY-v0.1-PROPOSED
Product status: Proposed
Clinical review: Pending
Runtime authorization: Not granted

## 1. Architecture

- Establish one centralized Oncology Engine.
- Use the canonical database-backed oncology profile.
- Resolve oncology guidance through the shared nutrition context.
- Distribute resolved guidance through the existing protocol envelope.
- Prevent independent or conflicting oncology logic across features.
- Preserve household profile isolation.

## 2. Clinical profile

Support independent structured fields for:

- Cancer type and anatomical location.
- Disease status.
- Current treatment status.
- Multiple concurrent treatment modalities.
- Treatment-related symptoms.
- Nutritional intake concerns.
- Unintended weight changes.
- Hydration concerns.
- Reported immune status.
- Clinician-directed nutrition restrictions.
- Clinician-directed hydration restrictions.

Unknown information must remain unknown.
Never infer a diagnosis or treatment status.

## 3. Decision authority

Resolve recommendations in accordance with:

- Mandatory clinical safety requirements.
- Verified clinician-directed prescriptions and restrictions.
- Allergies and intolerances.
- Dietary identity and explicit dietary restrictions.
- Concurrent medical conditions.
- Nutritional adequacy and reported nutritional risk.
- Treatment-related symptoms and individual tolerance.
- Hydration safety.
- Personal food and cuisine preferences.
- Long-term nutritional optimization.

Conflicting mandatory requirements must trigger review.
Never silently override a mandatory safety restriction.

## 4. Macro-first nutrition

- Preserve the existing macro-first architecture.
- Preserve protein, carbohydrate and fat calculations.
- Preserve the starchy and fibrous carbohydrate distinction.
- Protect nutritional adequacy and muscle preservation.
- Do not automatically impose energy restriction.
- Distinguish intentional from unintended weight loss.
- Do not infer individualized macro prescriptions from cancer type.
- Preserve verified clinician-directed macro prescriptions.
- Refer unresolved nutritional risk for clinical assessment.

## 5. Symptom-responsive nutrition

- Resolve symptoms individually and collectively.
- Distinguish constipation from diarrhea.
- Distinguish dry mouth, mouth sores and swallowing difficulties.
- Adapt food texture, preparation and portion guidance.
- Adapt fiber guidance to individual tolerance.
- Adapt meal frequency and nutrient density when appropriate.
- Do not impose universal added sugar or refined starch prohibitions.
- Do not impose mandatory therapeutic ingredients.
- Do not claim that foods treat cancer or prevent recurrence.
- Do not weaken existing safeguards without evidence review.

## 6. Hydration integration

- Automatically indicate active Oncology Nutrition Support.
- Display relevant treatment and symptom information.
- Provide the approved What do you need today interaction.
- Preserve all four existing hydration categories.
- Preserve standard and athletic Beverage Creator handoffs.
- Resolve current clinical context at the receiving endpoint.
- Never independently prescribe fluid or electrolyte quantities.
- Preserve clinician-directed fluid restrictions.
- Preserve existing authorized hydration numeric safety boundaries.
- Protect sensitive medical information in handoff tokens.

## 7. Platform integration

Evaluate and integrate applicable oncology guidance across:

- Meal builders and meal generators.
- Weekly meal planning.
- Lifestyle meal creators.
- Beverage Creator.
- Athletic Beverage Creator.
- My Perfect Hydration Center.
- Restaurant and food discovery tools.
- Product Scan and Grocery Coach.
- Shopping recommendations.
- Ask Chef educational guidance.
- ProCare professional workspaces.

Use the shared engine rather than duplicate clinical rules.
Preserve each feature's existing responsibilities.
Grocery-specific implementation remains outside the current task.

## 8. Clinical ownership and persistence

- Distinguish patient-reported information from clinician prescriptions.
- Preserve verified physician authority.
- Preserve patient-reported history when clinical relationships end.
- Do not automatically transfer former clinician prescriptions.
- Prevent unauthorized modification of clinician-owned records.
- Preserve appropriate historical information when support is disabled.

## 9. Internationalization

- Use language-independent identifiers.
- Centralize user-facing translations.
- Support English and Spanish.
- Prepare for additional languages.
- Localize generated guidance, errors and validation messages.
- Preserve language preferences across all connected features.

## 10. Runtime parity

- Approved functionality must behave equivalently in Development and Production.
- Remove obsolete oncology development-only restrictions during approved implementation.
- Preserve legitimate infrastructure and explicitly authorized clinical safety restrictions.
- Require automated regression testing.
- Require live Development workflow verification.
- Require release readiness verification before publication.

## 11. Evidence governance

Canonical evidence registry:
research/oncology/sources.json

- Every clinical rule must reference supporting evidence.
- Verify source accuracy, currency and population applicability.
- Record evidence limitations.
- Distinguish research, clinical review and runtime authorization.
- Do not activate unreviewed clinical recommendations.
- Do not claim clinical validation without documented approval.

This policy is a proposed engineering and clinical governance framework.
It does not authorize individualized medical nutrition prescriptions.
