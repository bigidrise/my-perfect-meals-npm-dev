# Performance loading standard

Founder standard, December 22, 2026: where it is safe, reuse information instead
of requesting it again, across My Perfect Meals.

Apply it when building or changing a screen:

1. Load a likely next screen's data and code in the background.
2. Show a valid saved copy at once and refresh it behind the scenes.
3. Do not save a choice that has not changed.
4. Run independent requests in parallel.

Safeguards, always:

- A saved copy is for display only. The server still authorizes every request.
- Key copies by user and by every scope that changes the data (such as
  organization and location). Expire them and clear them at sign-out.
- Drop a copy when the server says access is gone, and ignore late responses
  after sign-out or a selection change.
- Never serve stale data where it could affect safety decisions: allergies,
  clinical targets, glucose, entitlements or billing state.

First use: `client/src/lib/businessDashboardCache.ts`. Other screens have not
been converted; do each one as its own measured change.
