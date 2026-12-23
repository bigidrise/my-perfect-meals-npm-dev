# Universal Nutrition Protocol Contract

## Status

Phase 1: Offline foundation only.

This contract does not activate clinical protocols, authorize
recommendations, change customer behavior, or replace existing engines.

## Permanent Development Standard

My Perfect Meals shall maintain a centralized, versioned nutrition
protocol architecture.

Once the shared resolution layer and capability adapters are operational:

- New nutrition protocols must register through the shared contract.
- New nutrition features must consume the standardized resolved context.
- Existing feature adapters must not require condition-specific rewrites
  merely because another protocol is registered.
- Exceptions require explicit architectural review and founder approval.
- English and Spanish support is mandatory.
- Development and Production must maintain functional and safety parity.

## Architecture

Protocol definitions
    -> Registration and reference validation
    -> Authenticated subject and clinical authority resolution
    -> Deterministic personalized protocol resolution
    -> Shared resolved nutrition context
    -> Existing nutrition engines and capability adapters
    -> Final output validation

Only the definition contract and offline registration validation
are implemented in Phase 1.

## Existing Infrastructure

Reuse rather than replace:

- HealthProtocol and HealthProtocolSource identities.
- ExactFoodDirective and existing nutrient-unit validation.
- Clinical directive records and review decisions.
- Existing clinical authority and subject resolution.
- Protocol Envelope and Human Food Context.
- Existing nutrition prescription resolution.
- Unified Meal Pipeline and Stable Meal Generator.
- Hydration modifier registry and resolver.
- Existing pediatric and product evidence governance.

The shadow clinical authority reconciliation system remains inactive.
Registration must not change its activation gate or effective food state.

## Protocol Definition Requirements

Each definition declares:

- Stable protocol identity and version.
- Profile schema and field ownership references.
- Supported subjects and activation source classifications.
- Evidence and review metadata.
- Classified rules and registered effect references.
- English and Spanish localization references.
- Required validation checks and contract test suites.

Condition names alone are not enforceable food rules.

Research status does not constitute clinical approval.

## Authority and Evidence

Registration validates structure and supplied reference consistency.

It does not authenticate clinical reviewers, verify source evidence,
recompute approved content hashes, or grant runtime authority.

Before runtime activation, trusted approval provenance, actual content
integrity, evidence applicability, review currency, and handler
compatibility must be independently verified.

The current reference catalog is an offline validation interface.
It is not a trusted clinical authority store.

## Future Deterministic Resolution

Resolution must:

- Identify the actual authenticated nutrition subject.
- Prevent household members from inheriting another person's directives.
- Preserve allergies, dietary restrictions and verified provider authority.
- Distinguish mandatory requirements from guidance and optimization.
- Intersect compatible mandatory constraints.
- Detect incompatible requirements without silently choosing between them.
- Preserve nutrient units and per-serving versus per-day scope.
- Treat missing evidence and unresolved authority as unknown.
- Never derive numeric prescriptions from diagnosis names alone.
- Never delegate clinical authority or conflict resolution to AI.

Protocol-specific guidance must not bypass existing safety protections.

## Future Capability Adapters

Adapters are organized by capability rather than individual condition.

### Recipe and Meal Generation

Consume resolved requirements, adaptation guidance and adequacy policies.
Validate final ingredients, quantities and applicable nutrient constraints.

### Product Evaluation

Consume relevant resolved requirements while preserving existing
product-specific identity, evidence and freshness policies.

### Dining and Restaurant Guidance

Apply relevant requirements without claiming verification when
restaurant ingredient or nutrition evidence is unavailable.

### Coaching and Education

Explain applicable guidance and unresolved limitations.
Do not independently prescribe or override clinical authority.

### Macro and Nutrition Prescription

Use the existing prescription resolver.
Preserve authority, adequacy, nutrient scope and conflict handling.
Avoid duplicate prescription persistence.

### Hydration

Use existing hydration registry definitions and resolver.
Do not introduce a parallel hydration engine or infer numeric
fluid and electrolyte prescriptions from condition names.

## Final Output Validation

Future integrations must validate applicable requirements across
initial generation, retries, fallback paths, cached results and
subsequent modifications.

Prompt instructions alone do not constitute deterministic enforcement.

Unsupported capabilities and unresolved mandatory requirements must
be surfaced rather than silently ignored.

## Localization

All customer-facing explanations, validation messages and protocol
labels must support English and Spanish.

Stable reason identifiers must remain independent of display language.
The architecture must support additional languages in the future.

Phase 1 validates localization references only.
Actual translation content is not introduced by this phase.

## Phase 1 Boundaries

- No live protocol registrations.
- No clinical recommendation changes.
- No new medical prescriptions.
- No database migrations.
- No customer interface changes.
- No changes to existing runtime integrations.
- No activation of shadow clinical authority.
- No deployment or publication.

Synthetic oncology and liver fixtures demonstrate contract reuse only.
They are not approved medical protocols.

Existing oncology work must remain intact.

## Future Implementation Sequence

1. Universal nutrition protocol contract.
2. Shared profile rendering, with oncology as the first integration.
3. Deterministic subject-specific protocol resolution.
4. Shared capability adapters and final output validation.
5. Clinical, localization and release verification.
6. Liver Support extensibility demonstration.

Each phase requires investigation, explicit scope approval,
automated verification and applicable live workflow testing.
