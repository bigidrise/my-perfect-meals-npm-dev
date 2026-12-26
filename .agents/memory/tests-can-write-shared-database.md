---
name: Tests can write the shared database
description: An earlier full test run wrote to the shared Development/Production database; tests now refuse unverified databases.
---
A full test-folder run once left test accounts, businesses and pilots in the shared database. A fail-closed guard now refuses database connections from tests unless an isolated test database is verified (see docs/test-database-safety.md).

**Why:** Development and Production share one database.

**How to apply:** A new integration test must be added to the integration suite list. Never loosen the guard or create its marker in the application database. The Development app has a startup lock: only the authorized isolated Neon endpoint and Stripe test keys. Published Development runs with Production flags, so tell the two apart by project identity, never NODE_ENV.
