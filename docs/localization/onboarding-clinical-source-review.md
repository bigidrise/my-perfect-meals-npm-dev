# Onboarding clinical source reconciliation

Reviewed November 25, 2026.

Eight historical clinical references retain their English wording
in the bound thyroid, hormone and oncology rich-text resources.
The exact English and Spanish paragraphs are fingerprinted.
This establishes source ownership, not clinical certification
or approval of medical translations.

The founder authorized retirement of the obsolete pregnancy
text reference at historical line 823. My Perfect Pregnancy
remains a planned feature. Its availability restrictions,
Coming Soon designation, current disclaimers, clinical
safeguards and future development are preserved.

Historical pregnancy wording was superseded in commit 3913b1419.
Do not restore obsolete guidance merely to satisfy the scanner.

All registry identities remain intact. The six existing Learn
and Edit Profile clinical holds remain unresolved and protected.
No clinical wording, application functionality, physician
authority or pregnancy availability is changed by this review.


## December 13, 2026 — Renewed onboarding source review

Reviewed changes to account-safe health persistence, oncology selection
and pregnancy page presentation. Pregnancy page visibility is separate
from customer activation, which remains paused. Pregnancy Coach remains
disabled. Existing pregnancy settings and pause guidance are preserved.

The thyroid, hormone and oncology rich-text bindings remain intact.
Oncology read-only controls retain disabled states and callback guards.
The existing health-save error is routed through localized presentation.

Clinical regression verification: 24 suites, 442 tests passed.
Outdated oncology test selectors were updated for the existing pill
buttons without changing application enforcement.

This renewal concerns source ownership only, not clinical certification
or approval of new medical guidance. All resource fingerprints,
registry identities, dispositions and thirteen existing holds remain
unchanged.


## December 17, 2026 — PR #504 renewed onboarding source fingerprint

Reviewed commits `a8f7511fb`, `c8c9016f4`, `d54a9b0e0`, and `c218644e5` on
`client/src/pages/OnboardingV3.tsx` (`7065871c...` → `ea0102b6...`).
Changes concern `SHOW_ONCOLOGY_ONBOARDING_STEP = false` (already present in
`origin/production` per founder pause request), cuisine normalization (`Soul Food`
and custom cuisines), and post-onboarding `returnTo` routing.

The retired pregnancy wording (`@823`) remains absent. All three `<Trans>`
rich-text bindings (`onboarding:thyroidGuidanceRich`, `onboarding:hormoneGuidanceRich`,
`onboarding:oncologyGuidanceRich`) and all six EN/ES resource SHA-256 fingerprints
remain unchanged. Only `sourceSha256` is renewed; no new clinical wording approval
is granted.


## PR #531 — Founder-approved cuisine validation source renewal

- Source: `client/src/pages/OnboardingV3.tsx`
- Reviewed commit: `00b22fd11`
- Previous SHA-256: `0ea5aa43d71c2f9a712c8b3a099878d6652ced284b227413032daf8c41502471`
- Reviewed SHA-256: `1476bea8c393d7e5efe1b665c9ad2edac77581f046bfe3c352c406dab904eed0`
- Existing dispositions retained: 9
- Review: Cuisine input validation and normalization only.
  Existing clinical wording, resource fingerprints, registry
  identities and safeguards remain unchanged.

Source ownership review only; not clinical certification.
