# PR #528 interface text ownership review, December 31, 2026

One entry per item, tied to the exact file contents. No file or folder is exempted. A change to a listed file requires review again.

| File | Value | Disposition | Reason |
| --- | --- | --- | --- |
| client/src/components/copilot/CopilotPageExplanations.ts | Creator & Brand Studio | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Explore custom culinary systems and branded beverage integrations. | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Chef Studio Application | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Review the Chef Studio service before starting your application. | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Chef Studio Setup | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Provide information about your culinary identity and proposed studio. | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Creator Studio Workspace | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/copilot/CopilotPageExplanations.ts | Work with your approved creator profile and saved meal catalog. | non-target | Copilot page explanation data. Copilot is paused and its button is not mounted; localizing it is outside this release. |
| client/src/components/kitchen/ChefRecipeReview.tsx | t(`chefCatalog.errors.${error}`, { defaultValue: t("chefCatalog.failed") }) | bounded-connection | Keys are chefCatalog.errors.<server code>, all defined in EN and ES; any other code falls back to chefCatalog.failed. |
| client/src/components/kitchen/ChefRewardfulSetup.tsx | t(`chefRewardful.${status}`) | bounded-connection | Status is one of five typed values, each defined under chefRewardful in EN and ES. |
| client/src/pages/creator/CreatorStudioPage.tsx | t(`chefStudioTraining.${topic}.title`) | bounded-connection | Topic comes from a fixed six-item list; every title and description exists under chefStudioTraining in EN and ES. |
| client/src/pages/creator/CreatorStudioPage.tsx | t(`chefStudioTraining.${topic}.description`) | bounded-connection | Topic comes from a fixed six-item list; every title and description exists under chefStudioTraining in EN and ES. |
| client/src/pages/kitchen/SignatureKitchenPage.tsx | t(`signatureKitchenGuide.${key}.title`) | bounded-connection | Key comes from a fixed five-item list; every title and text exists under signatureKitchenGuide in EN and ES. |
| client/src/pages/kitchen/SignatureKitchenPage.tsx | t(`signatureKitchenGuide.${key}.text`) | bounded-connection | Key comes from a fixed five-item list; every title and text exists under signatureKitchenGuide in EN and ES. |
| server/services/coaching/capabilityRegistry.ts | On Shopping List, choose Product Scan and photograph a product label to check it against the current nutrition goals and health profile. | non-target | Capability description supplied to the coaching model as context, not interface copy. |
| server/services/devTestJourneyService.ts | Chef Kitchen Customer | non-target | Name of a synthetic Development test persona, test fixture data. |
| server/services/snackCompatibilityRepair.ts | Cardiac protocol restricts added salt ("{{expression}}"); preserve flavor using compatible seasonings. | non-target | Internal validation record used as a repair instruction to the model; wording is unchanged by this entry. |
| shared/chefLaunchEligibility.ts | Provide a public profile URL for the selected platform. | non-target | Server schema message; the setup page shows its own translated chefLaunchEligibility.invalid text instead. |
