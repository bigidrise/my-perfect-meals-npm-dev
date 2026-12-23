---
name: Tests can write the shared database
description: Running the whole server test folder created records in the shared Development/Production database.
---
Some integration tests use the application DATABASE_URL, which is the shared database, and leave rows behind.

**Why:** A full-folder run created test accounts, businesses and pilots there, and also hung.

**How to apply:** Run selected test files with DATABASE_URL pointed at an unreachable address; database tests should start their own disposable PostgreSQL.
