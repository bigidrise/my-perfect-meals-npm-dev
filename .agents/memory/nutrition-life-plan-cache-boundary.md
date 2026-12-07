---
name: Nutrition Life Plan cache boundary
description: Why dashboard baseline targets and day context have distinct freshness and day semantics.
---

The dashboard's macro pills are saved baseline targets, never Performance effective-day or remaining targets. Cache the stable plan separately from hydration, glucose, pregnancy week, care-team notices, and today's Performance description. Preserve the existing self-summary authorization and clinical envelope rather than substituting specialist endpoints for the changing fields.

**Why:** A combined zero-freshness request delayed baseline display behind day-specific work, while using a specialist endpoint would change access and target semantics. The current Performance description uses the server-local weekday; changing that clock while splitting the API could silently alter what day the user sees.

**How to apply:** When adding plan mutations, classify whether they change saved baseline authority, day context, both, or neither. Keep baseline revalidation bounded for external changes. Treat a future user-timezone change as a separate reviewed behavior change, not as a cache optimization.

The founder wants the Dashboard Life Plan section, title, and layout to appear immediately, with member-specific information populated independently afterward. Never show invented nutrition numbers or another member's cached information while waiting.

The founder confirmed that this immediate-section approach worked perfectly and asked for the same first-render behavior for the Dashboard's “Welcome back” header.

**Why:** The founder explicitly authorized the smallest Development-only first-render correction for visibly delayed Dashboard rendering, without changing nutrition calculations, member-specific caching, API contracts, or clinical guardrails.

**How to apply:** Keep static presentation separate from personalized-data readiness, retain truthful loading/error/empty states, and never infer approval for broader caching changes, relaxed freshness, or Production release.

Saved baseline macro pills may render from the current verified self-profile while the full self-summary is pending. This is a display-only projection of the same stored baseline targets, including an explicitly saved starch/fiber split, not a second target resolver.

**Why:** The founder reported that an immediately visible Life Plan shell was not sufficient: the actual macro values still appeared late. Profile verification already obtains those saved targets before the full summary finishes.

**How to apply:** Require completed account verification, prefer the full summary whenever available, and retain error/empty behavior. Never invent numbers or splits, read an unverified localStorage snapshot, seed clinical summary fields, or use the signed-in professional's macros in a provided-client view. This narrow fast path does not relax cache freshness or authorize changes to clinical target semantics.