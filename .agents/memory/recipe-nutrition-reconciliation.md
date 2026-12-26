---
name: Recipe nutrition reconciliation
description: How generated recipe nutrition is checked, and what it does not prove.
---

- One ingredient identity table serves English and Spanish; reconciliation reads a committed USDA snapshot, never a live API. Rebuild the snapshot with the script in scripts/nutrition; never type numbers by hand.
  **Why:** founder forbids invented USDA data, paid providers, unbounded calls and duplicate per-language calculators.
- Arithmetic agreement is only "consistency_checked_estimate". Neither status is clinical clearance.
- Dessert Creator has existing tests that require accepting model totals without a USDA lookup. Wiring reconciliation there breaks that contract, so it needs a founder decision.
- A nutrition mismatch never buys another model call. Regeneration also hides behind shortfall logic (strict retry, final repair, exclude-list refill, final-choice refill), not only explicit nutrition retries; check those when adding a generator.
  **Why:** founder cost policy.
- Fridge Rescue's serving basis is ambiguous above one serving (prompt says scale all; server clinical check reads values as per serving; client divides recipe totals). Resolve that before ingredient-based replacement there.
