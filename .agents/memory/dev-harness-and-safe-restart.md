---
name: Development test harness and safe restart
description: Why Dev Navigator journeys and newly added schema can fail in Development.
---

- The Development app starts with safe restart, which skips startup migrations. New columns can be missing from the Development database after a merge.
- The Development billing write guard rejects inserts that carry paid subscription state, which includes the test harness's simulated paid accounts. The harness reports only a generic message because the guard's error code is not a SQL state.

**How to apply:** Check both before treating a Development-only failure as a product bug. Changing the guard or running a migration needs the founder's approval.
