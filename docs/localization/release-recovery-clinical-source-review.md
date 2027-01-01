# Targeted clinical source-integrity review

This review covers the 14 previously identified source-integrity mismatches
only. It is not medical certification, clinical translation approval, or
permission to remove registry entries. No medical advice, Spanish clinical
translation, safety enforcement, physician precedence, or feature gate was
changed by this recovery.

## Two source-encoding corrections

The two `MedicalSourcesInfo.tsx` entries at stored lines 190 and 836 protected
`GI Symptom Management — Reflux &amp; Diarrhea`. The former JSX entity rendered
an ampersand; the current source-key translation call uses the literal string
`GI Symptom Management — Reflux & Diarrhea`, which renders the same English.

Only these two entries' source text was normalized from the JSX entity to the
literal ampersand, in both the grouped and flat registry representations.
No source copy or translation was edited. Keys, categories, entry counts,
source files and other registry metadata remain unchanged. This is a
source-serialization repair, not approval of a clinical wording change.
The medical title and the rest of `MedicalSourcesInfo.tsx` remain unchanged.

## Historical review of the remaining twelve mismatches

Stored line numbers below identify the existing registry entries, not current
source positions. This table records the initial review. The bounded approval
and current disposition are recorded below; all registry identities are retained.

| Source and stored line | Protected text | Finding and disposition |
| --- | --- | --- |
| `AcademyLandingPage.tsx:551` | Clinical Deep Dives | The entire Coming Soon Specialize section was removed in the existing Academy cleanup. No active replacement for this heading. Keep registry entry pending controlled retirement approval. |
| `AcademyLandingPage.tsx:565` | Diabetes Nutrition | Topic chip removed with that section. Do not reintroduce the retired product section merely to satisfy the scanner; keep entry pending retirement approval. |
| `AcademyLandingPage.tsx:566` | GLP-1 Support | Topic chip removed with that section. Keep entry pending retirement approval; do not change active GLP-1 behavior. |
| `Learn.tsx:1363` | Real-time diabetic meal adjustment | Existing GlucoseGuard documentation now says “Glucose-aware meal context across the platform.” This is a substantive product/clinical claim change, not a translation or encoding fix. Hold for clinical/source-owner reconciliation. |
| `Learn.tsx:1369` | GlucoseGuard is for diabetics only. It reads your actual blood glucose level (mg/dL) from the Diabetic Hub and adjusts meal generation based on your current glucose state. | Existing replacement describes glucose awareness across meal builders and creation tools. Do not restore an older claim or approve a newer claim automatically. Hold exact wording for qualified review. |
| `Learn.tsx:1382` | Starch Guard is about weight management and limiting high-glycemic carbs. GlucoseGuard is about real-time glucose monitoring for diabetics. Most users don | The registry originally captured a truncated apostrophe-delimited fragment. The current full paragraph also substantively changes the distinction to logged glucose context across the platform. Truncation does not justify approving the replacement. Hold. |
| `academy/AcademyHome.tsx:39` | Diabetes Nutrition | Existing Academy cleanup removed the unused SPECIALIZE array. Keep entry pending controlled retirement approval. |
| `academy/AcademyHome.tsx:40` | GLP-1 Support | Removed from the same unused array. Keep entry pending controlled retirement approval. |
| `physician/DiabeticMenuBuilder.tsx:1216` | Diabetes Hub | Navigation now resolves `diabeticBuilder.backLabel`; the exact English value “Diabetes Hub” remains in `locales/en.json`, with Spanish in the corresponding catalog. This is moved source ownership, not changed medical advice. Keep entry until the controlled registry process can verify dictionary ownership rather than insert a dead literal/comment. |
| `profile/EditProfilePage.tsx:1165` | Protocol Controlled by Your Physician | Existing replacement says “Clinical Protocol Review Required” and covers physician-directed or earlier assignments. Exact old text also remains in the English dictionary but is not the current banner. Hold the changed claim for source-owner/clinical review; do not alter lock enforcement. |
| `profile/EditProfilePage.tsx:1339` | Metabolic Medication Support — Nutritional Guidance Only | Existing health-protocol cutover replaced this with “Existing GLP-1 meal-generation guidance.” Hold the changed product/clinical explanation; preserve current activation and physician restrictions. |
| `profile/EditProfilePage.tsx:1341` | not a substitute for your prescribing doctor's guidance | Removed with the older GLP-1 explanation, whose numeric/clinical claims were replaced by a legacy-setting explanation and instruction to follow the clinician. Do not silently restore the old paragraph or certify the replacement. Hold for qualified review. |

## Evidence and limits

Git history identifies the Academy removal in `e7d713478`, GlucoseGuard
documentation replacement in `7a0aaab96`, physician-banner replacement in
`ba8da4e60`, and GLP-1 explanation replacement in `09b4732a4`. These references
establish provenance, not clinical approval.

No registry regeneration was promoted into the candidate. A separate generator
execution in an ignored output directory confirms that the workflow's generator
still builds; its newly generated registry is not the reviewed authority and
must not replace the protected candidate registry.

## Founder-approved bounded source reconciliation

The founder subsequently approved final bounded release-gate corrections,
including controlled retirement of obsolete references and exact source
ownership, while explicitly withholding approval of the six substantive
clinical explanations.

`release-source-dispositions.json` records exactly five already-removed Academy
references as retired and the unchanged Diabetes Hub navigation label as
dictionary-owned. It does not delete registry entries, regenerate the registry,
translate clinical prose, or approve clinical claims. Each disposition is tied
to its exact registry identity, source text and full current source-file SHA-256.
Any source change requires renewed review. A reintroduced retired literal fails;
dictionary ownership requires the exact English value, a Spanish value and a
recognized, bound translation call. Ordinary active component coverage is unchanged.

### Six explanations still held, unchanged

| Current location | Current wording | Why qualified review is still required |
| --- | --- | --- |
| `client/src/pages/Learn.tsx:1431` | Glucose-aware meal context across the platform | The feature-scope claim replaced a narrower diabetic adjustment claim; provenance is not clinical approval. |
| `client/src/pages/Learn.tsx:1437` | GlucoseGuard is a glucose-awareness feature available across the platform's meal builders and creation tools. When you log a blood glucose reading, the app can show your latest reading and pass that glucose context into meal generation. | Requires confirmation of actual supported surfaces and a clear distinction between logged context, monitoring and treatment. |
| `client/src/pages/Learn.tsx:1450` | Starch Guard is about weight management and limiting high-glycemic carbs. GlucoseGuard is about displaying and using logged glucose context across the platform. The two features can work together when a user's profile supports them. | Substantive replacement of the protected Starch Guard/GlucoseGuard distinction, despite the old registry's truncated apostrophe fragment. |
| `client/src/pages/profile/EditProfilePage.tsx:1364–1366` | Clinical Protocol Review Required — Your clinical settings include physician-directed or earlier clinical assignments. Contact your care team for review before changing them. | The banner now covers physician-directed and earlier assignments. A reviewer must confirm the explanation accurately describes authority/lock behavior. |
| `client/src/pages/profile/EditProfilePage.tsx:1571` | Existing GLP-1 meal-generation guidance | Changed explanation of a legacy medication-related setting; its meaning needs qualified/source-owner reconciliation. |
| `client/src/pages/profile/EditProfilePage.tsx:1572–1573` | This older profile setting currently affects meal generation, including alongside a Diabetic Builder. It does not prove current medication use. Your separate nutrition support choice below does not yet change today's meals. Follow your clinician's guidance where applicable. | Replaced an older prescribing-clinician disclaimer and related guidance; review must confirm medication identity, builder interaction, support-choice semantics and disclaimer adequacy. |

No disposition is granted to these six entries. They continue to fail clinical
source-integrity validation. The aggregate guard's other protected/dynamic
findings also remain subject to their existing review requirements.


## December 13, 2026 — Renewed Diabetes Hub source review

Compared the previously fingerprinted source with the current source.
Changes concern builder navigation dates and meal-board persistence.
The protected Diabetes Hub label remains bound to diabeticBuilder.backLabel.
Only its source fingerprint is renewed. No clinical wording or resource
approval is expanded.


## December 17, 2026 — PR #504 renewed source ownership & commercial dispositions

Founder-authorized release recovery review covering:

1. **Renewed source fingerprints (existing retired dispositions only):**
   - `client/src/pages/AcademyLandingPage.tsx`: `130db594...` → `0dc71889...` (commit `586628e99` added `AffiliateAcademyNextStepCard` and renamed "modules" to "lessons"; all 3 retired Coming Soon headings remain absent).
   - `client/src/pages/academy/AcademyHome.tsx`: `a5f30006...` → `d89fb7d2...` (commits `a8f7511fb`, `586628e99` added affiliate card, auth/YouTube/return-to plumbing, and renamed "modules" to "lessons"; both retired headings remain absent).
   - `client/src/pages/physician/DiabeticMenuBuilder.tsx`: unchanged (`8542cb9c...`).
2. **Authorized localization ownership transfers (no new clinical wording approval):**
   - `client/src/pages/MyPerfectPregnancyPage.tsx` (`Clinical Plan Required`) → `translation:pregnancyPage.clinicalRequired` (exact EN/ES verified, direct bound `t()` call at line 560).
   - `client/src/pages/PartnerProgramsHub.tsx` and `client/src/pages/PublicPartnersHub.tsx` (`Healthcare & Clinical Partnerships`) → delegated ownership verified against `client/src/components/partnerships/PartnershipsLandingView.tsx` (`translation:partnershipsLanding.additional.healthcare`, hash-bound import + render + bound `t()` call).
3. **Authorized commercial wording dispositions (pricing, billing logic, and entitlements unchanged):**
   - `client/src/pages/BusinessDashboard.tsx` (`owns the client relationship...`) → exact verbatim wording retained in `translation:businessDashboard.organizationPolicies.organizationResponsibility` (EN/ES SHA-256 fingerprinted, bound `t()` call at line 1634).
   - `client/src/components/business/OrganizationPaidContinuation.tsx` (`Covers this Organization's business tools...`) → controlled retirement of obsolete historical billing copy superseded by approved Organization subscription coverage wording.

All 13 original clinical holds and 5 additional unresolved clinical obligations
(see `docs/localization/clinical-review-packet-pr504.md`) were subsequently
reviewed by the founder on December 17, 2026:
- **Group A (#1–8):** Authorized as hash-bound `localized-display-owner`
  transfers (`SafetyGuardToggle.tsx` ×2, `SafetyPinModal.tsx` ×4,
  `ChefsKitchenPage.tsx` ×1, `MyPerfectPregnancyPage.tsx` ×1).
- **Group B (#9–16):** Authorized controlled `retired` dispositions for
  superseded historical wording (`Learn.tsx` ×3, `EditProfilePage.tsx` ×3,
  `GlucoseGuardExplainerModal.tsx` ×2) after reviewing exact Production EN/ES
  wording and bilingual narration.
- **Items #17–18 (`ConsumerWelcome.tsx`):** Authorized controlled `retired`
  dispositions for the two superseded historical disclaimer fragments, citing
  the existing founder-approved 12-section EN/ES record in
  `client/src/i18n/approvedConsumerOnboarding.ts` (commit `e42521094`).
  Current EN/ES disclaimers and clinical safeguards are preserved unchanged.
  This records founder authorization of source dispositions only and does not
  claim independent legal or clinical certification.


## December 21, 2026 — Organization dashboard layout review

- Source: `client/src/pages/BusinessDashboard.tsx`
- Baseline: `3a4ef1e63`
- Previous SHA-256: `43b7f55b6a9cf904edc22ef207bc57550560d734484e14087cbeac99c261b70f`
- Reviewed SHA-256: `4e25008ccbe00cab17c727cc6560a3ef409f8aaa5399baad4fe101356b2f82b4`
- Partner & Revenue Center and education callout moved verbatim.
- Organization-specific access dropdown added using an existing localization key.
- Existing bound `t()` call and protected EN/ES resource fingerprints independently verified unchanged.
- No change to protected wording, client ownership policy, clinical authority, or commercial entitlements.
- Existing localized-display-owner disposition retained; no new wording approval claimed.

## December 22, 2026 — Partner Programs layout source renewal

- Source: `client/src/pages/PartnerProgramsHub.tsx`
- Previously reviewed source: `a6c2349fe`
- Change: header positioning and walkthrough control layout only.
- Existing delegated PartnershipsLandingView fingerprint unchanged.
- Existing exact EN/ES heading resource values unchanged.
- Current source matches GitHub Production.
- No new clinical wording approval or clinical certification is claimed.


## December 22, 2026 — Studio source review

- Redundant physician-managed tooltip removed.
- Existing visible medical authorization warning preserved.
- Development isolation notice localized in English and Spanish.
- Explicit exclusion of live patient data, credentials and billing preserved.
- These are source and presentation reviews, not independent clinical certification.

## December 22, 2026 — Business Dashboard performance source renewal

- Source: `client/src/pages/BusinessDashboard.tsx`
- Previously reviewed baseline: `ed6922169`
- Previous SHA-256: `4e25008ccbe00cab17c727cc6560a3ef409f8aaa5399baad4fe101356b2f82b4`
- Current SHA-256: `f963f1455025f5b69bc3d3f3283d8bb44957f32f93a63ca0e9e107a3ddc59c5d`
- Source changes concern dashboard caching and request performance.
- Exact protected EN/ES resource values and fingerprints verified unchanged.
- Existing translation binding verified unchanged.
- Existing wording approval retained. No new clinical certification claimed.


## December 30, 2026 — Academy Home source renewal

- Source: `client/src/pages/academy/AcademyHome.tsx`
- Previously reviewed baseline: `a0a8fea7b`
- Previous SHA-256: `ce5dd8cf4f9643c21368d9193c8264cc1cadcc119a23025f706c99ba57fc7aae`
- Reviewed SHA-256: `43668bba795ddc10a2864c03f8ac9836a4e10c760f24f36c2596d86fbd84b2e8`
- Changes limited to replacing AcademyBackButton with a native
  button while preserving the translated label and destination.
- Both historical retired phrases remain absent.
- Both retired dispositions and registry identities retained.
- No new clinical wording approval or clinical certification claimed.


## December 30, 2026 — Eight-file source renewal

Limited renewal of existing source dispositions.
No new clinical wording approval or independent clinical certification.

### `client/src/pages/physician/DiabeticMenuBuilder.tsx`
- Approved baseline: `322597ff4883a4ef058490dca7305be315fd43dd`
- Previous SHA-256: `b86f9c8a740bec93a12a61e434934d069acef7c75c19d4efc876b0d0302ce4bf`
- Reviewed SHA-256: `a345fce62bd8a612ba1c073ab95cbabc485e9b11afa16935b97e6fd283ea20b1`
- Existing dispositions retained: 1
- Review: Nutrition logging and locked-day action changes. Existing protected navigation wording unchanged. Missing-calorie fallback identified for separate correction.

### `client/src/pages/OnboardingV3.tsx`
- Approved baseline: `5a3c5a28ae17e63decccc13455630b62f9f200a8`
- Previous SHA-256: `16b53a9bf67a7058b2ac9701361a7a28044f85054613076627fc76f7a25f66c1`
- Reviewed SHA-256: `0ea5aa43d71c2f9a712c8b3a099878d6652ced284b227413032daf8c41502471`
- Existing dispositions retained: 9
- Review: Guided Setup rollout configuration changed. Protected disclaimer text and rich-text bindings unchanged.

### `client/src/components/SafetyGuardToggle.tsx`
- Approved baseline: `902223b2098b775e3e8e895be637d0940ff5e7cb`
- Previous SHA-256: `b7823bbbec440b1eeb292d07fc0ca79783e2a1341a1c60bd8784b4b958c4bd76`
- Reviewed SHA-256: `6353cffbedf528e40552080e2f8a9d884143ff672d325255ec53ac7b54abc9a1`
- Existing dispositions retained: 2
- Review: Shared localized modal close control adopted. Existing close handler and protected wording preserved.

### `client/src/pages/Learn.tsx`
- Approved baseline: `6e734c1a7390242909a61c1d7bf21ab485e87ee2`
- Previous SHA-256: `2f88ea94e9713a3bc110ab7d32044c90e690de8897cb92f3cc7ca693fca72f22`
- Reviewed SHA-256: `d09efebe7d3c6fd5492e1e0a827a00c1805cf834f0327159ceb1e47343eff0ae`
- Existing dispositions retained: 3
- Review: Macro Calculator and body-composition educational descriptions revised. Existing retired clinical dispositions retained. No new wording or Spanish localization approval granted.

### `client/src/components/GlucoseGuardExplainerModal.tsx`
- Approved baseline: `f0ba78f9c2dee8674b2a161878a6f66b6206f3bb`
- Previous SHA-256: `23dcb2590dc4c4d0814e374e074f44458672605d80ef580b4689db22f2c6b935`
- Reviewed SHA-256: `c695c4c1e5b14f5d9b0ef742cfcdae60e34480ad3a33a3d67abb57c172279a53`
- Existing dispositions retained: 2
- Review: Shared modal close control adopted. Existing close handler and narration references preserved.

### `client/src/components/diabetic/GLP1CompanionModal.tsx`
- Approved baseline: `94872bdd358f2540e4eb44937d3e53d4dee6b205`
- Previous SHA-256: `7c285c3f13f0428211119ee3b5983e26cf3ee133e91e40784ca3db670fd80427`
- Reviewed SHA-256: `ac64f9403883e52ab126916481cdd24fc97436a24404e8e8f64e25482f1e3b84`
- Existing dispositions retained: 2
- Review: Shared modal close control adopted. Existing protected wording and close handler preserved.

### `client/src/components/diabetic/GlycemicSettingsModal.tsx`
- Approved baseline: `94872bdd358f2540e4eb44937d3e53d4dee6b205`
- Previous SHA-256: `e6cc2d7f2d030af6eca4423f1d7169f29f1bbe7c94dec3dca0bc886308027dff`
- Reviewed SHA-256: `00d6cb90e85f47161a9dab3c48c70663ecbd01a45de42a70d93ec7b85314305a`
- Existing dispositions retained: 3
- Review: Shared modal close control adopted. Existing accessibility label, close handler and protected wording preserved.

### `client/src/pages/pro/TrainerClientDashboard.tsx`
- Approved baseline: `483fbc2872b6ca1e4e72163dcf639c2392b7bfac`
- Previous SHA-256: `44cee241266bda0ac65afbc5e550d1ce85542039c22e0ba5e57cb56c1ad1fdc9`
- Reviewed SHA-256: `aaa2a174f92a2cc65a489f19278b235a1b9162d905b8319ebdd341000bb5c391`
- Existing dispositions retained: 1
- Review: Professional body-composition request moved to authenticated professional-authorized read-only endpoint. Existing retired clinical disposition retained.

## December 31, 2026 renewal (founder approved, PR #528)

Source review only, with English and Spanish wording unchanged from Production. This is not clinical certification.

### `client/src/pages/academy/AcademyHome.tsx`
- Previous SHA-256: `43668bba795ddc10a2864c03f8ac9836a4e10c760f24f36c2596d86fbd84b2e8`
- Reviewed SHA-256: `4a6584b925373e614465a70f08c986693134452749a6c92419f8a8c3f218e5e8`
- Dispositions renewed: academyhome.diabetes_nutrition, academyhome.glp1_support
- Change reviewed: header layout and back button only.

### `client/src/pages/physician/DiabeticMenuBuilder.tsx`
- Previous SHA-256: `a345fce62bd8a612ba1c073ab95cbabc485e9b11afa16935b97e6fd283ea20b1`
- Reviewed SHA-256: `8c2f446c29fa8291f9eefa7dbe975ed6cb8bf8262de447df538791bddc3fa778`
- Dispositions renewed: diabeticmenubuilder.diabetes_hub
- Change reviewed: generated-meal nutrition handoff and image save order only.

### `client/src/components/partnerships/PartnershipsLandingView.tsx`
- Previous SHA-256: `8a9c2fac5ecbb86b5d55fca4a9e84b36ff6aad3e25ca9d4230bce3375371a657`
- Reviewed SHA-256: `3629eb6e33013a56f9cb8e2eb66423a01da5844a4c3aace2ac0b90fd54b23967`
- Dispositions renewed: partnerprogramshub.healthcare_clinical_partnerships, publicpartnershub.healthcare_clinical_partnerships
- Change reviewed: added a Creator & Brand Studio card.

### `client/src/pages/lifestyle/ChefsKitchenPage.tsx`
- Previous SHA-256: `47c07a3c58e35f3593bd8b2b1ae3aeadc7af1169c774d59337b4c4dcdd959010`
- Reviewed SHA-256: `0b0427d0aa4c70631d068669612f3e7978e9a69914e9940b3f5096c439a9f872`
- Dispositions renewed: chefskitchenpage.medical_safety
- Change reviewed: passed the generated meal to the card as its source.

### `client/src/pages/Learn.tsx`
- Previous SHA-256: `d09efebe7d3c6fd5492e1e0a827a00c1805cf834f0327159ceb1e47343eff0ae`
- Reviewed SHA-256: `256fbf29488a7f4b0277eea0a43242ede3b7ef667b4bc63e349a8445642e2457`
- Dispositions renewed: learn.realtime_diabetic_meal_adjustment, learn.glucoseguard_is_for_diabetics, learn.starch_guard_is_about
- Change reviewed: updated one Creator Studio navigation path.

### `client/src/pages/physician/DiabeticHub.tsx`
- Previous SHA-256: `539a942a563fe6d82c8a68cbb53924cc4661d7474809b512f42bfe80f4e0df5a`
- Reviewed SHA-256: `95a56e66d4532c784e527ece9793a91a34bc8ac358e117791eddc9994fef4bfa`
- Dispositions renewed: diabetichub.lowgi_meals_built_for
- Change reviewed: changed one profile link destination.


## PR #531 — Founder-approved cuisine validation source renewal

- Source: `client/src/pages/profile/EditProfilePage.tsx`
- Reviewed commit: `00b22fd11`
- Previous SHA-256: `1b2649a36e617f1dfee97b458c43c90b08f4cb7473e37486bb37545e059823b0`
- Reviewed SHA-256: `8b5784b829ca92d2c7e82645a43bb2f7b942cbda2a7087f1666a0b24cc523dd2`
- Existing dispositions retained: 3
- Review: Cuisine input validation and normalization only.
  Existing clinical wording, resource fingerprints, registry
  identities and safeguards remain unchanged.

Source ownership review only; not clinical certification.
