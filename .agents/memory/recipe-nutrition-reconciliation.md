---
name: Recipe nutrition reconciliation
description: How generated recipe nutrition is checked, and what it does not prove.
---

- One ingredient identity table serves English and Spanish; reconciliation reads a committed USDA snapshot, never a live API. Rebuild the snapshot with the script in scripts/nutrition; never type numbers by hand.
  **Why:** founder forbids invented USDA data, paid providers, unbounded calls and duplicate per-language calculators.
- Arithmetic agreement is only "consistency_checked_estimate". Neither status is clinical clearance.
- Dessert Creator has existing tests that require accepting model totals without a USDA lookup. Wiring reconciliation there breaks that contract, so it needs a founder decision.
