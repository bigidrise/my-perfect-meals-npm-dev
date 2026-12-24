# MyPerfectMeals

MyPerfectMeals is a full-stack TypeScript application providing AI-powered meal generation, dietary tracking, and biometric monitoring for personalized nutrition management.

## Run & Operate

**Required Environment Variables**:
- `COACH_JEN_USER_ID`, `COACH_JEN_STUDIO_ID` (for each coach)
- `ONCOLOGY_SUPPORT_V1` (default: active, set to "off" to disable)
- `MACRO_AUDIT` (set to `true` for macro debug logging)
- `BILLING_ENFORCED` — set to `"true"` to activate real paywalls. While unset/false, everyone gets PAID_FULL (pre-launch mode). This is the master launch switch — no code deploy needed.
- `PHASE2_GATE_ENABLED` — set to `"true"` to enforce the Phase 2 ProCare Training gate on the server and client. While unset/false, all professionals pass through freely. Flip to `"true"` only after Phase 2 content ships AND the grandfather migration has run (the migration is idempotent and runs automatically on every boot).
- `MPM_TESTER_EMAILS` — comma-separated list of emails that get `isTester=true` on signup. Empty = no testers (post-launch default).
- ~~`TESTER_PROGRAM_ACTIVE`~~ — **REPLACED** by `BILLING_ENFORCED` + `MPM_TESTER_EMAILS`. Do not use.

**Commands**:
- `npm run dev`: Starts the development server.
- `npm run build`: Builds the application for production.
- `npm run typecheck`: Runs TypeScript type checking.
- `drizzle-kit push:pg`: Pushes Drizzle schema changes to PostgreSQL.
- `npm run validate`: Full pre-push validation (TypeScript, core files, auth safety, i18n interpolation, server boot).
- `npm run validate:i18n`: Standalone translation interpolation quality scan — checks every locale for `{{variable}}` mismatches against the English baseline. Exits non-zero if any mismatch is found; run before every release to prevent interpolation bugs from shipping. Report written to `docs/localization/value-quality-report.json`.

## Stack

- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, Radix UI, shadcn/ui, Wouter
- **Backend**: Express.js (Node.js 20)
- **Database**: PostgreSQL
- **ORM**: Drizzle ORM
- **AI**: OpenAI API
- **Payments**: Stripe
- **Email**: Resend
- **SMS**: Twilio
- **Push Notifications**: VAPID
- **iOS Purchases**: `@squareetlabs/capacitor-subscriptions`

## Where things live

- **DB Schema**: `server/db/schema/*` & `shared/schema.ts`
- **API Routes**: `server/routes.ts`, `server/routes/*`
- **UI Components**: `client/src/components/*`
- **Pages**: `client/src/pages/*`
- **Client Config**: `client/src/config/*`
- **Server Config**: `server/config/*`
- **Shared Utilities/Types**: `shared/*`
- **Coach Registry (Frontend)**: `client/src/config/coaches.ts`
- **Coach Registry (Backend)**: `server/config/coaches.ts`
- **Legal Documents**: `shared/legalDocuments.ts`
- **Plan Features/Access Tiers**: `shared/planFeatures.ts`
- **Professional Builder Map**: `client/src/lib/professionalBuilderMap.ts`

## Architecture decisions

- **Free-first model**: Users can access basic features, with a `hasActivePaidSubscription(user)` check gating advanced functionality.
- **Protocol Envelope & 4-Layer Constraint Hierarchy**: All AI generation flows use `server/services/protocolEnvelope.ts` to assemble a `UserProtocolEnvelope` and enforce a strict hierarchy: (1) Medical, (2) Dietary Identity, (3) Cultural/Cuisine Preference, (4) Behavioral Preference.
- **Macro Truth Contract**: `server/services/guardrails/macroTruthContract.ts` ensures that macro values are never invented (null=unknown, 0=known zero) and are only rejected or regenerated, never mutated.
- **Slug-based Coaching System**: New coaches are added by updating config files and environment variables; no code changes required for coach onboarding.
- **Creator System Layer (Branded Kitchens)**: Allows chefs/coaches to customize meal generation output styling (name, description, instructions) via `creator_system_configs` in the DB, without affecting core medical/dietary guardrails.
- **Hydration evidence and discovery**: Every source used by the Hydration Formula & Numeric Safety Policy must be captured in a structured, versioned evidence record containing title, organization/author, publication date, URL or citation, supported rule, evidence level, population scope, and the Hydration policy version informed. The approved evidence registry must feed the Resources page. When Hydration is user-ready, register it in the App Library with its description, purpose, supported use cases, safety boundaries, and Hydration Center link.

## Product

- AI-powered meal generation (Create a Dish, Chef's Kitchen, Snack Creator, Beverage Creator, Craving Creator, Fridge Rescue, Meal Planner, Holiday Feast).
- Detailed dietary and biometric tracking.
- Personalized meal plans with clinical mode support (e.g., Anti-Inflammatory, Oncology Support).
- Professional coaching platform with client management and communication tools.
- Multi-course meal generator for ultimate experiences (e.g., Holiday meals).
- Freemium model with "show but lock" for paid features.

## User preferences

- **NEVER use radio buttons.** The app uses a pill button system for all selection inputs. Always use pill buttons instead of radio buttons, no exceptions.
- **Info/action trigger buttons: always use `PillButton`.** Import from `@/components/ui/pill-button`. This is the standard button style for ALL info triggers, labels, small action buttons, and selection chips across the entire app. NEVER substitute a circular icon button, ghost button, or custom inline button where a pill is appropriate.
- **Page color theme**: Accent colors are orange (e.g., `text-orange-400`, `bg-orange-600`). NEVER use purple gradients or purple accents on any page.
- **Feature page backgrounds (global standard)**: All lifestyle/creator feature pages (Craving Creator, Dessert Creator, Sushi Creator, Wine Pairing, Fridge Rescue, Beverage Creator, etc.) use a **thematic photo background** with a `linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40))` dark overlay. The main card on each page is `bg-black/10 backdrop-blur-lg`. Do NOT use the old orange gradient (`from-black/60 via-orange-600 to-black/80`) on these pages. Pages without a dedicated photo background (e.g. settings, onboarding) may keep solid dark backgrounds.
- **NEVER use hover-dependent UI.** No hover states that reveal text, change meaning, or make content readable. Mobile has no hover. All buttons must be fully visible and readable without any interaction. No `variant="outline"` white/invisible ghost buttons — use solid backgrounds (`bg-orange-600`, `bg-white/10`, etc.) with visible text at all times.
- Dismissible UI must follow the `mpm.dismiss.<featureName>` localStorage pattern (see Dismissible UI Pattern below).
- **NEVER use `client/src/pages/onboarding-standalone.tsx`** for onboarding changes. The ONLY active onboarding is `client/src/pages/OnboardingV3.tsx`.
- When mentioning "Chef's Kitchen," confirm if `CreateDishPage` (creation) or `ChefsKitchenPage` (walkthrough) is intended.
- Never store coach user IDs on the frontend. Always use slug only.

## Gotchas

- **DEAD CODE**: `client/src/pages/onboarding-standalone.tsx` is dead code; do not use or modify.
- **Onboarding**: All onboarding changes must target `client/src/pages/OnboardingV3.tsx`.
- **UI Element Confusion**: Carefully distinguish between "Create a Dish" (`CreateDishPage`), "Chef's Kitchen" (`ChefsKitchenPage`), "Create With Chef" (modal `CreateWithChefModal.tsx`), "Snack Creator" (modal `SnackCreatorModal.tsx`), and "Beverage Creator" (`BeverageCreator.tsx`).
- **Clinical Safety Overrides**: User preferences (e.g., heat preference) are automatically capped or overridden by clinical safety rules for users with specific medical conditions.
- **Macro Truth Enforcement**: The `Macro Truth Contract` (v1.0) explicitly prevents AI from inventing macro values and blocks macro injection for specific diet types.
- **Oncology Support**: `oncology_support_context` is physician-assigned and not public-facing; the separate `oncology_support_intent` captures user onboarding intent only. Hard-blocked ingredients are enforced at prompt and post-generation. No treatment claims are allowed.
- **Coach Enrollment**: No one enters the Pro Portal queue without completed payment.
- **"Bold & Flavorful" Slug**: The internal slug `bold-spicy` remains unchanged despite display name updates.

## Permanent Engineering Policy — Development-to-Production Functionality Parity

The [permanent engineering policy](docs/engineering-production-parity.md) is mandatory for manual Shell work, all Agents, and other developers, including one-line changes. Development is a testing environment, not an exclusive destination for completed customer-facing functionality. Approved features must operate equivalently in Development and Production unless the founder explicitly approves a documented temporary restriction.

Investigate shared dependencies and existing restrictions before editing; preserve ongoing work, English/Spanish behavior, safety, and incremental live UI checkpoints. Use deterministic automated regression tests and verify Production-mode behavior and the actual compiled build before release. Investigate and classify restrictions; never remove them automatically or weaken existing safety, localization, branch protection, or release gates. Release approval remains explicit, and published workflow verification is required before declaring a release complete.

The platform-wide parity gate, release registry, and restriction detector are proposed work, not existing automated enforcement. Follow the policy's nine-item release checklist and exception requirements; documentation of the policy is not implementation of those systems.

## Permanent Engineering Standard — Nutrition Intelligence and Decision Transparency

The [Permanent Nutrition Intelligence and Decision Transparency Standard](docs/nutrition-intelligence-decision-transparency-standard.md) governs all food, product, dining, and ProCare workflows across My Perfect Meals.

- **Practical accuracy target:** Aim for approximately 95–96% engineering nutritional accuracy (an engineering quality target, never a guaranteed or independently verified accuracy claim); correct material discrepancies without blocking meal completion over unrealistic precision.
- **Adapt rather than reject:** Follow **Understand → Personalize → Generate → Validate → Correct → Explain → Deliver**. Combine overlapping dietary, cultural, allergy, glucose, GLP-1, clinical, and physician requirements using existing Builders, Hubs, and clinical activation architecture (no redesign). Preserve mandatory safety validation; never manufacture a safety clearance.
- **Decision transparency:** When a meal, ingredient, product, or preparation method is meaningfully modified for the user's requirements, explain what changed and why using actual resolved authority and validated decisions (suggested heading: **Why Chef Made It This Way**), reusing shared explanation mechanisms rather than creating competing per-feature systems, and preserving decision rationale for authorized ProCare review.
- **Guardrail discipline:** Maintain EN/ES compatibility and Development-to-Production parity; test overlapping requirements; never add restrictive validators without evaluating cumulative impact on meal completion; never modify existing customer accounts during development or testing.

## MPM Development Completion Standard

### Preview and Published Development parity

Any feature approved for implementation must function in both Development preview and Published Development. Production mode is not the same as the customer-facing Production workspace. Do not use `import.meta.env.DEV`, `NODE_ENV`, or `REPLIT_DEPLOYMENT` as blanket restrictions on approved release features. Explicit product gates remain appropriate for Coming Soon, unfinished clinical capabilities, and staged rollouts; do not lift unrelated gates.

The release workflow is Development preview → Published Development testing → GitHub/Production workspace review → explicit Published Production release. Production-mode verification is mandatory before declaring a feature release-ready. The release check includes compiled Anti-Inflammatory UI/API checks and isolated production-mode authorization, persistence, prompt and validation contracts. Protect real member records throughout testing; separate workspaces do not imply separate underlying data.

**Mandatory:** No feature is finished until its navigation, mobile layout, iOS safe areas, and affected platform integrations have been verified. Apply this standard to every feature addition, removal, rename, navigation change, setting change, or workflow modification, and to affected frontend interfaces. Report unavailable verification explicitly; it remains outstanding, not a pass.

1. **Platform impact assessment.** Mark each area **Applicable**, **Not Applicable**, or **Requires Follow-up**, with a brief reason and any required update:
   - Copilot knowledge, explanations, and actions
   - Ask Chef knowledge, navigation, and handoffs
   - App Library
   - My Perfect Meals Academy
   - Onboarding and first-use guidance
   - Dashboard shortcuts
   - Profile and settings
   - Subscription entitlements and access controls
   - Navigation routes and deep links
   - Notifications and reminders
   - Help text, error messages, and translations
   - Clinical, dietary, and account-ownership safeguards

   Reuse the existing [Feature Impact System](docs/feature-impact-system.md) report for overlapping areas rather than creating duplicate reports. Do not automatically edit unrelated systems.

2. **Navigation and 404 prevention.** Verify every affected button, link, menu item, shortcut, Copilot action, Ask Chef handoff, and App Library entry. Confirm the destination exists, activate the actual control, confirm the correct page opens, and confirm the intended action is available. Use automated click-through tests for critical workflows; route registration or source inspection alone is not successful verification. Check relevant authentication, onboarding, subscription, and professional-role states, including expected access denial. Detect Not Found pages, unintended redirects, and broken back navigation.

3. **Responsive and iOS verification.** Check every affected frontend interface on desktop, tablet, and narrow mobile, plus iOS safe-area behavior, header/bottom-navigation clearance, horizontal overflow, modal visibility and scrolling, and keyboard/touch interactions. Explicitly identify which component owns safe-area insets and scrolling. Reuse existing layouts; do not duplicate inset padding or unnecessarily introduce scroll containers. Follow the [Responsive UI Regression Guard](docs/responsive-ui-regression-guard.md), including its minimal-blast-radius rule. Browser viewport tests do not substitute for native iOS device/simulator verification; if unavailable, report native iOS behavior as **unverified**.

4. **Functional and safety verification.** Verify applicable save, reload, edit, remove, error, authorization, and persistence behavior. Preserve clinical safeguards, allergies, dietary rules, provider authority, subscription access, and account boundaries. Follow existing [security rules](docs/agent-rules.md#security), [authentication rules](docs/agent-rules.md#async-auth--sub-router-safety-rule), and the [Clinical Build Checklist](docs/CLINICAL_BUILD_CHECKLIST.md) where applicable.

5. **Completion report.** Every completed frontend or feature task must state: files changed; affected platform systems reviewed and their statuses; navigation verification; responsive verification; iOS safe-area verification or explicitly unverified status; tests run and results; remaining limitations; and a Production readiness assessment. Distinguish inspection, mocked/fixture-based tests, and real end-to-end/persistence verification. Never claim functionality was verified solely because it was inspected or mocked. Unresolved required verification or follow-up prevents an unqualified completion/Production-ready claim.

6. **Existing gates remain mandatory.** Use the existing [testing rules](docs/agent-rules.md#testing), [smoke-test gates](docs/agent-rules.md#smoke-test-gate), responsive checks, and [release-type gate](docs/release-typecheck-baseline.md). Do not weaken gates, change compiler acceptance rules, or refresh type-check baselines merely to obtain a pass. Development completion does not authorize a merge, deployment, publishing, migration, or Production changes; honor the task's approval boundary.

**Phase 2 static navigation check:** `npm run validate:navigation` and `npm run test:navigation-check` run in Development pre-push validation. See [scope and limitations](docs/navigation-validation.md). Static route matches do not replace critical-workflow click-through or native iOS verification.

## Before Every GitHub Push — Pre-Push Checklist

The pre-push validation runs **automatically** via a git pre-push hook whenever you run `git push`. You no longer need to remember to run it manually.

**First-time setup** (run once after cloning):
```bash
bash scripts/install-hooks.sh
```

This installs `.git/hooks/pre-push`, which calls `bash scripts/validate.sh` before every push. The validation takes ~15–20 seconds and checks that critical server files are present, no raw fetch() calls are hitting auth-protected routes, and the server boots cleanly.

If the hook is not yet installed, you can still run validation manually:
```bash
npm run validate
```

Pre-push validation does **not** replace the [release-type gate](docs/release-typecheck-baseline.md) or the Development Completion Standard above. Existing TypeScript debt is accepted only under the reviewed release-type baseline rules, not as a blanket exemption. A passing pre-push check alone does not establish feature completion or release readiness; if it fails, fix the issues first.

**Emergency bypass** — skip the hook only when absolutely necessary:
```bash
git push --no-verify
```

**Full deploy sequence (do not deviate):**
The founder's [November 4 deployment cheat sheet](docs/DEPLOYMENT_CHEAT_SHEET_NOVEMBER_4.md) is the authoritative human procedure. The guarded push helper is an optional Development convenience, not a replacement for founder approval or publishing.
1. Make all changes in dev space only
2. `npm run validate` — must pass
3. Review and commit changes manually. From clean local `dev`, use `npm run push`; it only pushes local `dev` to GitHub `dev`, validates without startup, and refuses divergence.
4. On GitHub: open a PR targeting `production`; obtain founder review and approval before merging. No automatic merge or publication.
5. Follow the founder's November 4 deployment cheat sheet for Production synchronization. Stop on dirty files, local-only commits, a wrong branch, or divergence; never use an unqualified pull or automatic reset.
6. **Run `bash scripts/pre-publish-validate.sh`** — must pass before clicking Publish.
   Checks that production points at the correct storage bucket (not the dev bucket),
   DATABASE_URL is a prod host, all critical secrets are set, storage and DB are reachable,
   and the built client bundle contains no dev URLs. Exit non-zero = do NOT publish.
7. Click Publish in Replit
8. Confirm production is healthy: check `/api/health` in browser
9. Record the verified release SHA in Development through review, not a Production-local commit.
   **If production is broken after publish:** follow `ROLLBACK.md` — do not improvise.

**If production breaks after a pull:**
Open `LAST_STABLE.md`, copy the last known-good commit hash, and run in the production shell:
```bash
git reset --hard <commit-hash>
```

**Never:**
- Edit files directly in the production space (except emergency hotfixes)
- Push without running `npm run validate` first
- Run rebase or create local merge commits in Production — normal synchronization must be an approved fast-forward or stop

## User Preferences

- **Text on dark backgrounds must always be legible.** Every background in this app is dark. Never use `text-gray-500`, `text-gray-600`, `text-muted-foreground`, `text-zinc-500`, `text-slate-500`, or any mid-gray Tailwind class expecting it to be readable — it won't be. For secondary/supporting text use `text-gray-300` or lighter. For body/paragraph text use `text-white/80` or `text-gray-200`. The CSS variable `--muted-foreground` in the dark theme is set to 78% lightness — use `text-muted-foreground` freely, it is now visible.

- **Loading speed:** where safe, prefetch and reuse information instead of requesting it again. Follow `docs/performance-loading-standard.md`, including its safeguards.

## Pointers

- **Agent Rules**: `docs/agent-rules.md`
- **Baseline Status**: `BASELINE_STATUS.md`
- **Change Log**: `CHANGE_LOG.md`
- **Last Stable Deploy**: `LAST_STABLE.md`
- **Dismissible UI Pattern**: _Populate as you build_
- **Golden Path Checklist**: _Populate as you build_
## Permanent Development Policy — Cost Control, Testing Discipline and Scope Management

**Founder directive for all current and future assignments.** Exceptions need the founder's explicit authorization. Where another section of this file or `docs/agent-rules.md` calls for broader testing than the limits below, ask before running it.

### 1. Development scope

- Perform only the work explicitly assigned by the founder.
- Do not independently expand assignments.
- Do not initiate unrelated audits, refactoring, optimization, cleanup or architecture investigations.
- If an unrelated defect is discovered, report it for future consideration.
- If a critical security, clinical safety or data integrity issue is discovered, immediately notify the founder and request direction.
- Do not turn a small correction into a platform-wide development project.

### 2. Testing discipline

Testing must be proportional to the actual modification.

- Run targeted tests covering the changed functionality and directly affected dependencies.
- Use the smallest meaningful regression test group.
- Do not automatically run hundreds or thousands of tests for a targeted correction.
- Do not run the entire test suite without explicit founder authorization.
- Request approval before running more than 100 test cases or 10 test suites in a single assignment.
- If additional testing is necessary, explain why and provide the estimated scope before proceeding.
- Do not repeatedly run identical tests when the relevant code has not changed.
- Do not repeatedly investigate previously documented baseline failures unless the current assignment affects them.
- Do not spend time correcting unrelated historical test warnings.

These limits do not authorize skipping necessary security, clinical safety or nutrition integrity verification. If sufficient verification exceeds the authorized scope, stop and request approval.

### 3. OpenAI and external API expenses

Zero unauthorized paid testing.

- Do not perform paid live AI generation tests without explicit founder approval.
- Do not generate meal images to test nutritional calculations, ingredient quantities, macro accuracy, response parsing or meal card functionality.
- Use mocked responses, captured responses, deterministic fixtures and existing test data.
- Do not repeatedly regenerate meals to investigate the same defect.
- Do not use paid AI services when deterministic calculations or existing test infrastructure can verify the behavior.
- Do not introduce additional paid APIs, subscriptions or external services without approval.

Before requesting authorization for live testing, report:

- Why live testing is necessary.
- Why deterministic testing is insufficient.
- Number of expected API requests.
- Model or service being used.
- Estimated cost.
- Whether image generation is involved.

Wait for explicit approval.

### 4. Retry limitations

- Do not repeatedly retry unsuccessful AI requests without investigating the failure.
- Stop immediately when insufficient credits, billing restrictions or quota exhaustion are reported.
- Do not automatically switch to another paid model or service.
- Do not consume additional credits attempting to reproduce an already confirmed defect without approval.
- Preserve existing authorized customer-facing retry policies unless specifically assigned to modify them.

### 5. Time management

- Inspect only the files and dependencies necessary to complete the assignment.
- Reuse previous investigation findings instead of rediscovering established architecture.
- Avoid repetitive searches, redundant validation and unnecessary application restarts.
- If the assignment becomes more complex than initially expected, stop and explain the blocker.
- Do not continue indefinitely attempting alternative solutions without founder direction.
- If a task is expected to exceed approximately 10 minutes, provide an estimated scope and request authorization before undertaking the extended work.

### 6. Verification levels

**Level 1 — Small correction**

Targeted source inspection, directly relevant tests and diff validation.

**Level 2 — Interconnected correction**

Focused regression tests covering the changed functionality and affected dependencies, within the authorized testing limits.

**Level 3 — Release verification**

Broader regression testing, integration testing, TypeScript validation, security verification and applicable manual testing.

Level 3 requires explicit founder authorization. It is not the default for every development assignment.

### 7. Mandatory stop conditions

Stop and report when:

- The assigned correction is complete.
- The authorized tests have passed.
- Additional paid testing becomes necessary.
- Additional testing exceeds the authorized scope.
- A new architectural decision is required.
- An unrelated defect is discovered that requires separate work.
- A dependency prevents completion.
- API credits are exhausted.
- The assignment requires significant expansion.

Do not automatically begin another phase.

### 8. Completion reports

Keep reports concise and actionable.

Include:

- What was wrong.
- What was corrected.
- Files changed.
- Tests performed and results.
- Paid API requests made.
- Estimated API expenses, if applicable.
- Remaining blockers.
- Decisions requiring founder approval.

Do not repeat lengthy historical reports unless requested.

### 9. Existing platform protections

This policy does not weaken or override:

- SafetyGuard.
- Allergy protection.
- Clinical and physician restrictions.
- Nutritional accuracy requirements.
- Account isolation.
- Authentication and authorization.
- Customer data protection.
- English and Spanish localization.
- International measurement requirements.
- Existing Development and Production isolation.

Do not modify existing customer accounts or data.

Do not commit, push, merge, deploy or publish without founder authorization. Report any automatic platform checkpoints.

### 10. Permanent enforcement

Apply this policy to every future MPM development assignment unless the founder explicitly authorizes an exception.

When uncertain whether additional work is necessary, ask rather than spend.

The objective is efficient, accurate, secure and financially responsible development.

**Complete the assignment. Verify the correction. Report the results. Stop.**
