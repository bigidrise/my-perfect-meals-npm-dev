---
name: Clinical protocol repair governance
description: Founder-required condition coverage, indicator preservation, and clinical authority boundaries.
---

Clinical protocol authority and synchronization work must cover all 17 founder-listed conditions, including the thyroid subtypes, menopause, perimenopause, and Metabolic Recovery. Preserve the existing 14 indicator designs, colors, and groupings. Inspect Hormone Optimization, Pregnancy, and legacy GLP-1 rather than automatically adding new indicators.

**Why:** The founder explicitly expanded the repair beyond the initial primary-condition list and prohibited cosmetic redesign or accidental condition merging.

**How to apply:** Report each condition separately. Distinguish identity/activation tests, actual guidance tests, source inspection, and authenticated screen verification. Do not claim end-to-end coverage from helper or source-string tests.

Account owners always retain self-edit access to their medical conditions and clinical protocols (`selfModificationBlocked: false`), even when connected to a Studio, trainer, or physician. Preserve provenance classification (`kind`) without blocking the client from editing their own account.

**Why:** The founder explicitly decided on 2026-12-10 that clients own their accounts and should never be locked out of editing their medical conditions or protocols because a Studio, trainer, or physician is connected.

**How to apply:** Keep `evaluateClinicalProtocolAuthority` returning `selfModificationBlocked: false` while preserving `kind` for provenance/audit visibility. Preserve distinct liver, thyroid, and metabolic identities. Do not invent clinical guidance or thresholds to fill a missing mapping, and do not activate paused clinical features merely to satisfy coverage.

Metabolic Support and Metabolic Stress are advisory-only unless an existing verified, clinically appropriate protocol is established for Metabolic Support. Never map either automatically to Metabolic Recovery. Inflammation Support may offer the existing optional Anti-Inflammatory workflow only if the live implementation establishes that relationship; a shadow-registry mapping is insufficient.

**Why:** The founder approved these product-level safety decisions and continuation of the repair.

**How to apply:** Preserve measurements and recommendation records, show non-diagnostic explanations, and expose no unsupported activation action, active indicator, builder change, specialty mutation, or claim of applied nutritional adjustment. Keep supported recommendations and physician restrictions intact.
