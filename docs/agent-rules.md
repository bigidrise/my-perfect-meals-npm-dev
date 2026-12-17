# Agent Safety Rules — My Perfect Meals

These rules are mandatory for all agents working on this codebase.

## Permanent Engineering Parity Policy

The [Development-to-Production Functionality Parity policy](engineering-production-parity.md) applies equally to manual Shell work, every Agent, and other developers, including one-line changes. Investigate first, preserve existing work and safety, verify equivalent approved behavior in Development and Production mode, and obtain explicit release approval. Feature gates must reflect documented founder-approved staging rather than silently making completed functionality Development-only.

Follow the policy's exception requirements and nine-item release checklist. Its platform-wide automated gate, registry, and restriction detector remain proposed until separately implemented and verified; this instruction does not activate held features or authorize release operations.

## Permanent Nutrition Intelligence & Decision Transparency Standard

The [Permanent Nutrition Intelligence and Decision Transparency Standard](nutrition-intelligence-decision-transparency-standard.md) is mandatory for all food, product, dining, and ProCare work:

- **Adapt rather than reject** (**Understand → Personalize → Generate → Validate → Correct → Explain → Deliver**): preserve mandatory safety validation while prioritizing reliable meal completion (~95–96% engineering accuracy target, not a guaranteed claim) and culinary identity across overlapping dietary and clinical requirements.
- **Explain actual system decisions** (suggested customer heading: **Why Chef Made It This Way**) from resolved authority and validated food decisions, reusing shared explanation infrastructure and preserving rationale for authorized ProCare review. Never invent unsupported medical claims, percentages, or comparisons.
- **Do not introduce additional restrictive validators** without evaluating their cumulative impact on meal completion, and do not redesign existing Builders, Hubs, or clinical activation architecture.

## Routing

- Routes must only be mounted inside `server/routes.ts` via `registerRoutes(app)`.
- Never mount routes in `server/index.ts` or `server/prod.ts` unless they require specific middleware ordering (e.g., Stripe webhooks that need raw body parsing before `express.json()`).
- Never remove an existing endpoint without explicit user approval and an audit of all callers (frontend, iOS, Android).
- All endpoints must begin with `/api/`.

## Security

- Never expose external API keys (OpenAI, ElevenLabs, Stripe, Twilio, etc.) to the client. All third-party calls must be proxied through server endpoints.
- All user-data endpoints must use `requireAuth` + `getAuthUserId(req)`.
- Delegated endpoints (coach/client flows) must use `assertSelfOrProAccess`.

## UI Rules

- Never use radio buttons. Use pill buttons only.
- Never use hover-dependent UI. All buttons must be fully visible and readable without any interaction.
- No `variant="outline"` white/invisible ghost buttons. Use solid backgrounds (`bg-orange-600`, `bg-white/10`, etc.) with visible text.
- Page color theme: black/orange gradient (`from-black/60 via-orange-600 to-black/80`). Never use purple.
- Dismissible UI must use the `mpm.dismiss.<featureName>` localStorage pattern.

## Change Discipline

- One change set, one purpose. No bonus refactors or "while I'm here" edits.
- Only touch files listed in the scope of the requested change.
- Do exactly what is asked. Do not rewrite, restructure, or "improve" components that were not part of the request.
- All new features must use `PhaseGate` for phased rollout.

## Feature Gating & Tester Program

- `TESTER_PROGRAM_ACTIVE` flag controls tester bypass. Set in 3 files: `client/src/lib/subscriptionCheck.ts`, `server/lib/accessTier.ts`, `server/routes/auth.session.ts`. All 3 must be flipped together.
- While `TESTER_PROGRAM_ACTIVE = true`, users with `is_tester = true` get full paid access, and all new signups auto-get `is_tester = true`.
- `freetest@myperfectmeals.com` is the only account with `is_tester = false` — used to test the free-tier experience.
- Free tier features: Only Fridge Rescue (1/day) and macro tools are functional for free users.
- All other features are visible but locked with `useFreeLock` hook and `UpgradeLockModal`.
- Do not flip `TESTER_PROGRAM_ACTIVE` to `false` without explicit user approval — this is the launch switch.

## Database

- Never change primary key ID column types.
- Schema changes must preserve existing data.
- Use `npm run db:push` to sync schema, never manual SQL migrations.

## Testing

- After any change, verify the app compiles and starts without errors.
- Check deployment logs after publishing for 404s, 500s, or missing routes.
- The route audit log at startup must show all critical routes as mounted.

## Async Auth / Sub-Router Safety Rule

**Any route mounted as `app.use(path, asyncMiddleware, router)` is unsafe.**

Express v4 does not await async middleware Promises when chained with a sub-router in `app.use`. The sub-router can begin executing before the async middleware's DB queries complete, leaving `req.authUser` undefined in handlers.

**Required pattern — add `requireAuth` as the FIRST `router.use()` inside every protected sub-router:**

```typescript
// Inside the sub-router file:
router.use(requireAuth); // guarantees req.authUser before any handler runs
```

The app-level mount (`app.use(path, requireAuth, router)`) may remain for defense-in-depth but CANNOT be relied on alone.

**Additionally:** Never trust `req.body.userId` or `req.params.userId` for identity on write operations. Always use `(req as AuthenticatedRequest).authUser.id`.

## Feature Impact Assessment (Mandatory)

Before marking any feature complete, read `.local/skills/feature-impact/SKILL.md` and
emit a Feature Completion Report covering all 12 areas defined in
`docs/feature-impact-system.md`.

This applies to every new feature, enhancement, or user-facing change. It does NOT
apply to typo fixes, pure CSS tweaks, or dependency bumps.

A feature with unresolved ⚠️ items is NOT production-ready. Deferred items must be
explicitly named and the deferral reason stated.

## Smoke Test Gate

Before marking any change "done" that touches the following surfaces, a smoke test MUST pass:

- Auth / user identity
- Diabetes routes
- ProCare / studio access
- Saved meals / favorites
- Subscriptions / billing

No smoke test = not done. The smoke test for diabetes lives at `scripts/smoke-diabetes.sh`.
