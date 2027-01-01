---
name: Development test harness and safe restart
description: Why Dev Navigator journeys and newly added schema can fail in Development.
---

- The Development app starts with safe restart, which skips startup migrations. New columns can be missing from the Development database after a merge.
- The billing write guard rejects paid subscription state. The founder approved one exception only: Chef Studio harness accounts, requiring both an authorized harness request and the exact account being created. An email suffix alone must never authorize a write.
- Other harness journeys, and resetting a journey (account deletion), are not covered by that exception.

**How to apply:** Do not widen the exception without approval. To exercise harness flows without an operator login, mount the real routes against a throwaway copy of the Development schema.
- Test accounts also need a saved age, height and weight, or the browser route guard sends them to the Macro Calculator. Server responses alone do not show this; check harness flows by real browser navigation.
- The shell has NODE_ENV=production, so installing a package prunes dev dependencies. Run `npm install --include=dev` afterwards and confirm nothing is missing.
- A throwaway test server built from registerRoutes lacks the CSRF layer and some routers mounted only in the entrypoints (kitchens, admin kitchens); mount them or failures there are artifacts.
- The billing guard also rejects every delete on users/businesses, even of zero rows. Harness reset has its own grant for verified disposable IDs; journeys are in memory, so a server restart hides the Reset button.
