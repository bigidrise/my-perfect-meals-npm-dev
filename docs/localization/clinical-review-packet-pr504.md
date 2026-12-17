# Clinical Review Packet — PR #504 Unresolved Clinical Obligations

Status: **UNRESOLVED — NO CLINICAL WORDING APPROVED**

This packet documents the **5 additional unresolved clinical obligations** restored alongside the **13 original unresolved clinical holds** in `docs/localization/clinical-registry.json`. None of these 18 entries have been approved, cleared, or converted into approved clinical wording.

---

## 1. Original 13 Unresolved Clinical Holds (Preserved Intact)

- `client/src/components/SafetyGuardToggle.tsx`: `safetyguardtoggle.allergy_protection_disabled_for`, `safetyguardtoggle.allergy_protection`
- `client/src/components/SafetyPinModal.tsx`: `safetypinmodal.temporarily_disable_allergy_protection`, `safetypinmodal.allergy_protection_turns_back`, `safetypinmodal.medical_and_clinical_rules`, `safetypinmodal.allergy_protection_remains_enabled`
- `client/src/pages/Learn.tsx`: `learn.realtime_diabetic_meal_adjustment`, `learn.glucoseguard_is_for_diabetics`, `learn.starch_guard_is_about`
- `client/src/pages/lifestyle/ChefsKitchenPage.tsx`: `chefskitchenpage.medical_safety`
- `client/src/pages/profile/EditProfilePage.tsx`: `editprofilepage.protocol_controlled_by_your_2`, `editprofilepage.metabolic_medication_support_nutritional`, `editprofilepage.not_a_substitute_for_4`

---

## 2. Five Additional Unresolved Clinical Obligations

### A. Pregnancy Symptom Support — Icon-vs-Text Ownership Question
- **Registry identity:** `client/src/pages/MyPerfectPregnancyPage.tsx:397` `#myperfectpregnancypage.symptom_support_nausea_heartburn`
- **Historical English:** `"✓ Symptom support: nausea, heartburn, fatigue"`
- **Current English (`translation:pregnancyPage.paywallSymptoms`):** `"Symptom support: nausea, heartburn, fatigue"`
- **Current Spanish (`translation:pregnancyPage.paywallSymptoms`):** `"Apoyo para síntomas: náuseas, acidez y fatiga"`
- **Rendered context:** Paywall feature bullet rendered via `t("pregnancyPage.paywallSymptoms")` where the leading `✓` character moved from the text string into a UI icon/bullet; structured symptom cards are also rendered at lines 71–85.
- **Proposed review decision:** Confirm whether stripping the decorative `✓` prefix into a UI icon qualifies as an exact localization ownership transfer (hash-bound `localized-display-owner` on `translation:pregnancyPage.paywallSymptoms`) or requires clinical review.

### B. GlucoseGuard Explainer Modal — In-Range Meal Description (Substantive Clinical Wording Change)
- **Registry identity:** `client/src/components/GlucoseGuardExplainerModal.tsx:41` `#glucoseguardexplainermodal.balanced_diabeticfriendly_meal_moderate`
- **Historical English:** `"Balanced diabetic-friendly meal. Moderate, quality complex carbohydrates to maintain good control."` (with `carbRange: "20–35g carbs"`)
- **Current English (`f0ba78f9c`, line 35):** `"Balanced meals may include appropriate portions of preferred carbohydrates."`
- **Current Spanish:** Translated via `useConsumerCopy()` / `GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES`.
- **Rendered context:** `GLUCOSE_LEVELS` card for `"In-Range Glucose"` (`Within your target range`).
- **Proposed review decision:** Hold for qualified clinical review. Numeric carbohydrate ranges and "diabetic-friendly" wording were removed; cannot be approved as a localization move.

### C. GlucoseGuard Explainer Modal — Blood Glucose Reading Phrase (Substantive Clinical Wording Change)
- **Registry identity:** `client/src/components/GlucoseGuardExplainerModal.tsx:207` `#glucoseguardexplainermodal.most_recent_blood_glucose`
- **Historical English:** `"most recent blood glucose reading"`
- **Current English / Spanish:** Rewritten during `f0ba78f9c` across `GlucoseGuardExplainerModal.tsx` and `glucoseGuardScripts.ts` (`GLUCOSE_GUARD_EXPLANATION_SCRIPT` / `_ES`).
- **Proposed review decision:** Hold for qualified clinical review alongside item B.

### D. ConsumerWelcome Medical Disclaimer — Medical Conditions & Medications Fragment
- **Registry identity:** `client/src/pages/ConsumerWelcome.tsx:120` `#consumerwelcome.if_you_have_any`
- **Historical English:** `"If you have any medical conditions or take medications"`
- **Current English (`ConsumerWelcome.tsx:112`, via `useConsumerCopy()`):** `"**Medical care:** Always consult a qualified healthcare provider before changing your diet or medications — especially if you have medical conditions, food allergies or intolerances, or are pregnant or breastfeeding. Never ignore professional medical advice, and seek immediate care for emergencies."`
- **Rendered context:** Red `MEDICAL DISCLAIMER` card bullet 1, rendered via `renderApprovedEmphasis(t(...))`.
- **Proposed review decision:** Hold for qualified clinical/legal wording review (substantive consolidation in `e42521094`).

### E. ConsumerWelcome Medical Disclaimer — No Medical Advice / Treatment Fragment
- **Registry identity:** `client/src/pages/ConsumerWelcome.tsx:154` `#consumerwelcome.this_app_does_not`
- **Historical English:** `"This app does not provide medical advice or treatment"`
- **Current English (`ConsumerWelcome.tsx:107` & `:136`, via `useConsumerCopy()`):**
  - Line 107: `"My Perfect Meals is not a medical service, is not FDA-approved, and does not diagnose, treat, cure, or prevent any disease."`
  - Line 136 (acceptance checkbox): `"I accept the medical disclaimer and understand this app does not replace professional medical advice"`
- **Rendered context:** Red `MEDICAL DISCLAIMER` card lead paragraph and required pre-onboarding acceptance checkbox.
- **Proposed review decision:** Hold for qualified clinical/legal wording review alongside item D.
