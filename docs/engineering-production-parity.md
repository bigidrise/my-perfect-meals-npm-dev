# Permanent Engineering Policy: Development-to-Production Functionality Parity

## Authority and current status

This is the shared My Perfect Meals engineering policy for manual Shell work, the main Agent, task agents, and other developers. It applies to every change, including one-line changes.

The policy is effective immediately. The proposed platform-wide Production Parity Gate, release registry, and restriction detector are **not implemented or verified yet**. This document does not claim they already enforce the policy.

Development is where we build and test. Production is where customers receive approved functionality. A completed customer-facing feature must not remain Development-only unless the founder explicitly approves that restriction. Implementation approval, release approval, and evidence of a successful published release are separate.

## Equivalent functionality, separate infrastructure

Given equivalent authorized users, profiles, requests, and deterministic provider evidence, approved functionality must have equivalent availability, safety decisions, and response contracts across supported runtimes.

| Must remain functionally equivalent | Legitimate environment differences |
| --- | --- |
| Approved customer-facing features and meal generation | Database connections and infrastructure |
| Allergy, dietary, religious, avoidance, and clinical enforcement | API credentials and test payment environments |
| Personalization and nutritional calculations | Logging and monitoring |
| Product discovery and verification | Isolated fixtures and test adapters |
| English and Spanish support | Explicitly founder-approved temporary experiments |
| Account ownership, professional authority, and entitlement enforcement | Scaling and other operational configuration |

Equivalent functionality does not mean every user receives identical access or identical food. Existing profile, role, ownership, subscription, clinical, and human/companion boundaries remain authoritative.

Never automatically remove environment checks. Investigate their callers and downstream effects first. Classify each restriction as legitimate infrastructure, a founder-approved experiment, an unintended Production restriction, or a safety discrepancy. An unresolved finding stays unresolved; it must not be silently approved.

## Required engineering workflow

**Investigate → Implement → Verify → Confirm Production parity → Obtain release approval → Release → Verify live.**

Before implementation, inspect shared dependencies, environment restrictions, downstream workflows, and tests that may enforce the wrong expectation. Preserve ongoing work; do not stash, revert, overwrite, or silently include unrelated changes.

During implementation, prefer shared architecture to duplicate environment-specific business rules. Preserve existing functionality and use incremental live Development UI checkpoints. When guiding the founder through manual Shell work, provide commands one at a time.

Verification must cover applicable functionality, allergy enforcement, dietary restrictions, clinical protocols, personalization, localization, nutritional calculations, product verification, and response contracts. Include expected denials and unknown-evidence outcomes, not only successful requests. Unknown evidence is never approval.

Use deterministic fixtures, fixed clocks, and mocked external services wherever practical. Test isolation must prevent real customer writes, accidental paid provider calls, automatic migrations, seeding, and background maintenance. Separate workspaces do not establish database isolation.

Record which checks were source inspection, fixture tests, compiled-runtime tests, or live customer-workflow verification. Report unavailable checks as outstanding, not passed. Match automated checks to the changed surface; documentation-only work requires document/link consistency checks rather than claims that unchanged runtime behavior was retested.

## Required parity and release evidence

The planned gate must compare equivalent functional expectations under:

1. Development preview.
2. Production-mode runtime.
3. Deployment mode.
4. The actual compiled Production application.
5. The published application after an explicitly approved release.

Source tests, bundled helper tests, static capability checks, and healthy HTTP responses are useful evidence but do not substitute for full compiled-application or authenticated workflow verification. Published Development testing does not establish customer-facing Production verification.

A functional mismatch, safety discrepancy, unapproved customer-facing restriction, unrecognized check failure, or missing required evidence blocks release. Do not weaken safety, localization, branch protection, compiler acceptance, existing regression assertions, or release gates to obtain a pass. Existing reviewed type-debt acceptance rules remain unchanged.

## Registry and exceptions

The proposed centralized registry must record intended availability separately from implementation, release approval, and verified Production status. Source presence, a feature-discovery label, passing mocked tests, or a release timestamp alone does not prove a capability reached customers.

Any temporary customer-facing environment restriction requires:

- A stable capability identity and affected UI/API surfaces.
- A documented reason and exact environment, role, and feature scope.
- Explicit founder approval and its reviewable evidence.
- An accountable owner and release criteria.
- A review date or expiry appropriate to the restriction.
- Required parity tests and a clearly recorded Production-verification status.

Missing, stale, or expired exception approval requires review and blocks release; it must never automatically activate a held feature. Preserve existing authorized experiments, clinical holds, and staged rollouts until separately reviewed.

## Feature release checklist

Use this checklist for each affected feature. Check an item only with evidence; document any genuinely inapplicable item and its reason.

- [ ] Feature works in Development.
- [ ] Equivalent functionality is verified in Production mode.
- [ ] English and Spanish are verified.
- [ ] Safety enforcement is verified across environments.
- [ ] Applicable automated regression tests pass.
- [ ] The Production build is verified.
- [ ] The live Development workflow is tested.
- [ ] The founder explicitly approves the release.
- [ ] The published Production workflow is verified.

A feature is not finished simply because it works in Development. Release completion requires evidence that approved functionality works for customers in Production.

## Release control and post-publication verification

Follow the [authoritative deployment procedure](DEPLOYMENT_CHEAT_SHEET_NOVEMBER_4.md), existing [release-type gate](release-typecheck-baseline.md), and [engineering safety rules](agent-rules.md). This policy authorizes no commits, pushes, merges, synchronization, migrations, deployment, or publication.

After an approved publication, verify the intended build identity and actual affected customer workflows, including English/Spanish behavior, applicable role and safety decisions, navigation, error handling, and save/reload behavior where relevant. Use explicitly approved test identities and data for write flows; never use customer records as fixtures. Record limitations, failures, and rollback decisions rather than declaring completion from a health endpoint alone.

Any new audit or gate implementation requires its own approved scope. Its audit findings do not authorize unrelated feature repairs or activation.
