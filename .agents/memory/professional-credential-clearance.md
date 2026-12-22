---
name: Professional license policy
description: Founder wants physician sign-up identical to trainer sign-up; license numbers are recorded, never verified, and only patient access waits for one.
---
Every professional gets the declared role at sign-up with no application, review or holding screen. A self-declared clinician without a license number cannot invite or manage patients; it can be added later. Accounts that already held a clinical role are not subject to that rule. Changing an existing role still goes to review.

**Why:** The founder rejected a more elaborate approval and waiting-state design as overbuilt: "duplicate the trainer's studio". One existing physician had an active patient and no license number, so the rule must not apply retroactively.

**How to apply:** Do not add physician-only onboarding steps. Never label a recorded license "verified". The account profile is briefly cached server-side, so any write that grants a role or license must clear it, or the client acts on the old account.
