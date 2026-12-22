# Studio translation ownership review

December 22, 2026.

Scope: bounded translation connections only. No clinical wording approval, access changes, or localization threshold changes.

- `client/src/lib/businessCardState.ts`: `t("more.businessCard.recoveryDescription")`
  Business card presentation receives a typed TFunction and resolves a fixed bilingual recovery-description resource.
- `client/src/lib/businessCardState.ts`: `t("more.businessCard.openHub")`
  Business card presentation receives a typed TFunction and resolves a fixed bilingual organization navigation label.
- `client/src/pages/procare/ProCareAttestation.tsx`: `t(`procareOnboarding.roles.${professionalRole}`)`
  Display-only translation selection for canonical practitioner role names. It does not authorize or assign professional access.
- `client/src/pages/procare/ProfessionalRequestReview.tsx`: `t(`procareOnboarding.status.${view}.title`)`
  View is bounded to unavailable, needsCorrection, rejected and received. Translation selects the corresponding status heading.
- `client/src/pages/procare/ProfessionalRequestReview.tsx`: `t(`procareOnboarding.status.${view}.body`)`
  View is bounded to unavailable, needsCorrection, rejected and received. Translation selects the corresponding status description.
