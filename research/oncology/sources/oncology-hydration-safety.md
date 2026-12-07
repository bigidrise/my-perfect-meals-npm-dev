# Oncology Hydration and Fluid Safety

## Source metadata

- Source ID: ONC-HYDRATION-NCI-ACS
- Organizations: National Cancer Institute and American Cancer Society
- Evidence type: Clinical patient education and symptom management guidance
- Population: People affected by cancer and cancer treatment
- Clinical review status: Pending
- Runtime authorization: Not granted

## Supporting sources

- https://www.cancer.gov/about-cancer/treatment/side-effects/diarrhea
- https://www.cancer.gov/about-cancer/treatment/side-effects/nausea-vomiting
- https://www.cancer.gov/about-cancer/treatment/side-effects/nutrition
- https://www.cancer.org/cancer/side-effects/eating-problems/fluids-and-dehydration.html

## Evidence findings

- Gastrointestinal fluid losses can cause dehydration and electrolyte disturbances.
- Reduced oral intake and swallowing difficulties can increase dehydration risk.
- Smaller, frequent drinks may improve tolerance.
- Beverage temperature and composition should reflect individual tolerance.
- Electrolyte replacement requires consideration of clinical circumstances.
- Kidney disease and other concurrent conditions can complicate hydration management.
- Inability to retain fluids requires prompt clinical attention.
- Severe dehydration symptoms require emergency assessment.

## Proposed MPM rule mapping

- ONC-HYDRATION-SUPPORT
- ONC-FLUID-LOSS-RISK
- ONC-BEVERAGE-TOLERANCE
- ONC-ELECTROLYTE-AUTHORITY
- ONC-FLUID-RESTRICTION
- ONC-SWALLOWING-SAFETY
- ONC-CLINICAL-ESCALATION

## Hydration Center integration

- Automatically display active Oncology Nutrition Support.
- Display relevant reported treatment and symptom context.
- Present the approved What do you need today interaction.
- Preserve the existing four hydration categories.
- Preserve existing standard and athletic Beverage Creator handoffs.
- Re-resolve current clinical context at the receiving endpoint.
- Do not duplicate oncology decision logic inside the Hydration Center.
- Do not include sensitive oncology history in URL handoff tokens.
- Do not automatically increase fluid targets based on cancer status.
- Preserve clinician-directed fluid and electrolyte restrictions.
- Preserve cardiac, renal, diabetic and other applicable medical safeguards.
- Never invent electrolyte doses or therapeutic rehydration formulas.
- Do not allow athletic optimization to override clinical safety.
- Route concerning symptoms to appropriate clinical or emergency guidance.
- Preserve existing hydration logging and tracking functionality.
- Support English, Spanish and future locale expansion.
- Approved functionality must operate in Development and Production.

## Evidence limitations

These resources support practical education and safety boundaries.
They do not establish an individualized numerical hydration prescription.
Existing separately authorized hydration numeric policy restrictions remain intact.

All proposed software rules require clinical review before runtime authorization.
