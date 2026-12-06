---
name: Release typecheck gate
description: Policy for the release-check type-validation layers — safety slice, fingerprinted baseline, and build targets.
---

## Rule

### Avoid externally timing out the root baseline check

Run the root baseline checker with enough time to finish, preferably as a
background command if its duration is uncertain. An external hard timeout can
interrupt its cleanup of the temporary generated build-version module and lock.

**Why:** A bounded foreground run was terminated before its cleanup completed.

**How to apply:** Report interrupted checks as unverified, confirm no compiler
process remains, and clear only the stale temporary lock after confirming its
owner exited. Do not guess or overwrite pre-existing generated-module contents.

### Founder release-preparation freeze

The current approved candidate is frozen for controlled release preparation, not immediate publication. No new features or unrelated fixes; the chamomile/ham title issue stays outside this release. Additional macro-display work requires an actual defect demonstrated by final testing.

**Why:** The founder explicitly said to stop adding work and establish the remaining TypeScript gate before approving the build.

**How to apply:** Investigate gate differences without silently expanding the frozen application/test scope or refreshing its baseline. Present any necessary correction for founder review. Account for the existing Production Git divergence before promotion rather than repeating a blind fast-forward pull.

`npm run release-check` enforces four validation layers before any server smoke test:

1. Client production build (`npm run build:client`) — must exit 0.
2. Server production build (`npm run build:server`) — must exit 0.
3. Strict safety typecheck (`npm run check:safety-types`) against `tsconfig.safety-check.json` — must exit 0.
4. Root diagnostic fingerprint (`npm run check:release-types`) — passes when the root `tsc` check is either clean or produces a set that **exactly** matches the reviewed baseline in `scripts/release-typecheck-baseline.json`.

**Why:** Pre-existing TS debt must never allow a new error to be silently absorbed. Any change to the diagnostic set — rising, falling, or just a rewording — fails the gate and requires deliberate baseline refresh after review. The fingerprint also includes source line and column positions, so inserting unrelated UI lines can fail the gate despite unchanged error types and messages.

**How to refresh the baseline:** Re-run `node scripts/check-release-type-baseline.mjs` after making a focused debt-reduction change. The script will print the new fingerprint; manually update `scripts/release-typecheck-baseline.json` with the new count and sha256 values after reviewing the diff. For location-only changes, first map current diagnostic locations through the source diff to their former positions and confirm the reconstructed set exactly hashes to the prior reviewed fingerprint; only then update the baseline. Never infer equivalence from an unchanged diagnostic count alone.

**Safety slice:** Add any new safety-sensitive surface to `tsconfig.safety-check.json` before relying on the release check for that surface.

Approval of one exact fingerprint does not cover a later fingerprint, even when
subsequent authorized UI imports only move existing diagnostic locations.

**Why:** The founder explicitly bounded approval to an exact hash change; source
positions remain part of the unchanged release-check contract.

**How to apply:** Finish the authorized batch, compare complete diagnostic
messages and source positions, and obtain any additional exact refresh approval.
Do not normalize the checker or treat the earlier approval as open-ended.

## Interrupted checks

A tool timeout does not guarantee validator cleanup. Confirm the compiler and
validator have exited and inspect temporary validation state before retrying;
never treat a timeout as a completed typecheck or unlock a live validator.

**Why:** An interrupted combined check left the release validator's workspace
lock behind, causing the next invocation to report another check running even
though the earlier processes had exited.

**How to apply:** Keep expensive root validation separate from earlier checks
when their combined duration risks the tool limit. Clear only confirmed orphaned
temporary state; keep the reviewed diagnostic baseline unchanged unless its
delta has actually been reconciled.

## Diagnostic display-order drift

Literal-union ordering inside a compiler error message can change even when the diagnosed source and semantic error are unchanged.

**Why:** A reviewed-source snapshot reconstructed the reviewed diagnostic fingerprint, while the current output differed in the ordering of two literal union members in an unchanged legacy fixture, separately from a genuine additional type error.

**How to apply:** Compare complete diagnostic output and source history when attributing a fingerprint delta. Distinguish the real additional error from message-format drift, but keep the raw gate and baseline intact. Do not edit unrelated legacy behavior merely to force a particular diagnostic display order.

When pairing identical diagnostic messages across snapshots, preserve
multiplicities and match independently diff-mapped source positions, not the
lexical ordering of compiler output.

**Why:** Duplicate legacy errors at line 112 sort before line 40; pairing their
normalized messages by output order falsely appeared to move unrelated errors.

**How to apply:** Prove unchanged source lines and old-to-current positions for
every duplicate before treating a fingerprint change as location-only. This
comparison must never normalize or weaken the actual release gate.

## AI smoke-test gate (section 7 of release-check.sh)

## Interrupted-check lock boundary

An interrupted release-type check can leave a temporary lock after its compiler process has ended.

**Why:** The lock prevented a later check even though no owning check or compiler was running.

**How to apply:** Verify the owning processes are absent before removing only the stale temporary lock. Never clear a running check's lock or change the reviewed diagnostic baseline merely to get past a failed gate.

### Full-root compiler memory

Historical snapshots must include all imported code outside the root
tsconfig's include directories, including scripts and configuration, not only the listed source trees.

**Why:** TypeScript follows imports into root Vite configuration; omitting that
file introduces artificial missing-module diagnostics into an otherwise matching
source snapshot.

**How to apply:** Include imported root configuration and reproduce the exact
historical fingerprint before treating the snapshot as authoritative evidence.

Use a 4 GB Node heap for full-root historical diagnostic comparisons in this workspace, rather than the smaller heap used for isolated policy checks.

**Why:** A 1.5 GB heap exhausted memory before returning diagnostics; a 4 GB heap reproduced the reviewed fingerprint from a temporary historical source snapshot.

**How to apply:** Run snapshot comparisons sequentially outside the workspace with identical dependencies and stable build-version exports. Treat heap exhaustion as a failed investigation, never as zero TypeScript errors.

### Temporary evidence lifetime

Temporary compiler-comparison files may disappear when the execution environment is recreated between tool calls, even when earlier background completion notices remain available.

**Why:** Separate capture/read attempts lost the reviewed diagnostic evidence during an environment continuation.

**How to apply:** Capture both compiler outputs, verify the reviewed fingerprint, and compare full messages and multiplicities within one command. Return the comparison before proceeding; do not approve a baseline from a truncated failure preview.

Sends an unauthenticated POST to `/api/meals/generate`. Correct response is 401 (gate reachable and auth-protected). Accepts 401/400/200 — timing-based checks are wrong here because unauthenticated probes return immediately.

## Retain full diagnostics on the first gate run

Retain complete compiler stdout/stderr when diagnosing a fingerprint mismatch, not only the release gate's failure preview.

**Why:** The gate prints only the first 80 output lines; legacy client errors can hide a newly introduced server error and force another expensive root compile just to identify it.

**How to apply:** Run the actual validator unchanged while capturing its compiler subprocess output to a temporary file (a Node spawnSync wrapper with syncBuiltinESMExports can do this). Keep its stable build-version handling and exact baseline comparison intact. Never suppress the new diagnostic or replace the reviewed fingerprint.

## Reviewed source is not necessarily the baseline-changing commit

Do not assume that a commit carrying an approved fingerprint contains exactly
the source that produced the reviewed compiler output.

**Why:** A baseline-changing commit also contained a later duplicate dictionary
property that was absent from the approved output. Replaying that commit
therefore added a diagnostic, despite identical compiler and dependency inputs.

**How to apply:** Preserve the original replay. Verify source files against Git,
record any authentic earlier-blob reconstruction explicitly, and require the
unchanged historical gate to reproduce the approved fingerprint. Compare its
complete output with the original reviewed capture when available; never drop
a diagnostic from raw compiler output to manufacture that agreement.

## Locked-day target snapshot rule

`onSaveDay` in builder pages must snapshot the same prescription-derived targets the RemainingMacrosFooter displays — **not** `getMacroTargets()` (localStorage cache). localStorage can be absent or stale. Use `prescription?.caloriesTarget` etc. directly, and guard with `if (!prescription || nutritionStateLoading) return` before the lockDay call.

## Do not interrupt the release type gate

Run the release type gate after the coherent source batch and let it finish rather than stopping it to restart during edits.

**Why:** Interrupting a background run can bypass its cleanup, leaving an exclusive temporary lock and temporary generated-build metadata behind even when no compiler remains.

**How to apply:** Wait for the existing run. If an interrupted run left a stale lock, first verify that neither the gate nor its compiler is alive; never disable the gate or remove a live run's lock.

## Published frontend evidence

Check the routed component's emitted chunk, not only the HTML entry script,
when proving a feature survived Production compilation.

**Why:** A small bootstrap entry can dynamically load the application and its
route chunks; absence of a feature marker there produced false-negative checks.

**How to apply:** Identify the build output from its actual configuration and
trace the relevant emitted route chunks. Keep compile-time checks separate from
claims about authenticated browser behavior.
