# Test database safety

Development and Production currently share one database. Tests therefore refuse
to connect to it, and refuse any database that has not been verified.

## What is enforced

- Jest removes the application database settings before any test process starts.
- Any PostgreSQL connection from a Jest process, or a Node process it starts, is
  refused unless that exact destination was authorized. This is detected from the
  PostgreSQL protocol, not from the hostname.
- Only the files listed in `server/tests/databaseSafety/integrationSuites.cjs`
  may use a test database. All other files cannot connect.
- Disposable clusters are authorized by their own private socket only.
- Browser tests, the `npm run validate` boot check and the database
  verification scripts require the same verified test database.

## Configuring an isolated test database

All three values are required. None is set by default.

1. `TEST_DATABASE_URL`: a database on a **different server** from the
   application database, with user, host and database stated in the URL.
2. `TEST_DATABASE_APPROVAL`: approval of that exact target. After reviewing
   where it points, print the value with
   `node scripts/database-safety/verify.cjs --fingerprint`.
3. `TEST_DATABASE_MARKER`: a random string of at least 32 characters that also
   exists inside the test database. The owner of the test database creates it
   there, once, by hand:

```sql
CREATE TABLE public.mpm_test_database_marker (token text PRIMARY KEY);
INSERT INTO public.mpm_test_database_marker VALUES ('<the same random string>');
```

**Never create the marker table in the application database.** Its absence there
is what stops a mistaken or aliased address from passing. Do not copy it into a
database cloned from, or into, customer data.

Verification only reads the marker inside a read-only transaction.

## Not covered

- Manual tools run by hand that are not listed above (migration, backfill and
  install scripts).
- HTTP smoke scripts that call a running server: they use whatever database that
  server uses.
- Database access tunnelled over HTTPS to a server other than the application
  database server.

## Development startup lock

The application in this project (preview and published Development) refuses to
start unless `DATABASE_URL` is the authorized Neon endpoint
`ep-ancient-rain-ahi6gqas` and the Stripe keys are test keys. Actual Production
is a different Replit project and is not affected. The two local sandbox apps
and a verified test database are accepted in preview only.

The rules are in `server/bootstrap/developmentEnvironmentGate.ts`. A copy of
this project gets a new project ID and is not covered until the ID is added.
To remove the lock, revert its commit.
