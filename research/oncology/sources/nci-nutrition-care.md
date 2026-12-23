# NCI Nutrition in Cancer Care (PDQ)

## Source metadata

- Source ID: ONC-NCI-PDQ
- Organization: National Cancer Institute
- Evidence type: Reviewed clinical evidence summary
- Audience: Health professionals
- URL: https://www.cancer.gov/about-cancer/treatment/side-effects/appetite-loss/nutrition-hp-pdq
- Supporting patient resource: https://www.cancer.gov/about-cancer/treatment/side-effects/nutrition
- Clinical review status: Pending
- Runtime authorization: Not granted

## Relevant source sections

- Impediments to Adequate Nutrition
- Tumor-Induced Effects on Nutrition Status
- Treatment-Induced Effects on Nutrition Status
- Behavioral strategies for symptom management

## Evidence findings

- Nutritional needs vary with tumor location, treatment and individual tolerance.
- Treatment-related symptoms differ between patients.
- Reduced appetite may benefit from smaller, nutrient-dense meals.
- Constipation and diarrhea require distinct dietary strategies.
- Oral discomfort, swallowing difficulties and altered taste require individualized food adaptations.
- Treatment-related fluid losses warrant attention to hydration.
- Certain treatments can increase foodborne infection risk.
- Hormonal treatments may introduce different weight-management considerations.

## Proposed MPM rule mapping

- ONC-CANCER-LOCATION
- ONC-TREATMENT-CONTEXT
- ONC-SYMPTOM-TOLERANCE
- ONC-NUTRITION-ADEQUACY
- ONC-HYDRATION-SUPPORT
- ONC-FOOD-SAFETY
- ONC-SWALLOWING-SAFETY

## Implementation boundaries

- Never assume symptoms solely from cancer location or treatment.
- Support multiple concurrent treatments and symptoms.
- Distinguish diarrhea from constipation.
- Distinguish dry mouth from mouth sores and swallowing difficulties.
- Preserve clinician-directed texture and fluid restrictions.
- Refer swallowing difficulties and significant nutritional deterioration for clinical assessment.
- Never infer electrolyte doses or individualized fluid prescriptions.
- Preserve allergy, dietary identity and concurrent medical safeguards.
- Resolve conflicting guidance centrally before generating recommendations.
- Use language-independent identifiers and centralized translation catalogs.
- Support English, Spanish and future locale expansion.
- Approved functionality must operate in Development and Production.

All proposed rules require clinical review before runtime authorization.
