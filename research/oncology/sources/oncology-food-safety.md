# Oncology Food Safety and Immunocompromised Patients

## Source metadata

- Source ID: ONC-FDA-FOOD-SAFETY
- Organization: US Food and Drug Administration
- Evidence type: Federal food safety guidance
- Population: People with weakened immune systems, including certain cancer patients
- URL: https://www.fda.gov/consumers/consumer-information-audience/people-risk-foodborne-illness
- Clinical review status: Pending
- Runtime authorization: Not granted

## Evidence findings

- Certain cancers and treatments can weaken immune defenses.
- Immunocompromised individuals face increased foodborne illness risk.
- Raw or undercooked animal products can present increased risk.
- Unpasteurized milk and juices can present increased risk.
- Raw sprouts can present increased risk.
- Safe food handling, preparation and storage are important.
- Properly washed produce can remain part of a varied diet.
- Individual clinical instructions must guide additional restrictions.

## Proposed MPM rule mapping

- ONC-IMMUNE-STATUS
- ONC-FOOD-SAFETY
- ONC-SAFE-PREPARATION
- ONC-PASTEURIZATION
- ONC-CLINICIAN-RESTRICTIONS

## Implementation boundaries

- Do not assume every oncology patient is immunocompromised.
- Do not infer immune status solely from cancer location or treatment.
- Distinguish confirmed immune suppression from unknown immune status.
- Preserve clinician-directed food safety restrictions.
- Apply appropriate preparation guidance to meals and beverages.
- Do not impose a blanket prohibition on fresh produce.
- Do not impose an unsupported universal neutropenic diet.
- Preserve allergies, dietary identity and concurrent medical safeguards.
- Resolve food safety requirements centrally through the Oncology Engine.
- Apply resolved requirements across all relevant platform features.
- Use language-independent rule identifiers.
- Support English, Spanish and future locale expansion.
- Approved functionality must operate in Development and Production.

## Evidence limitations

General food safety guidance does not establish individual immune status.
Additional oncology-specific clinical guidance requires review.
The source URL and individual rule mappings require final verification.

All proposed software rules require clinical review before runtime authorization.
