/**
 * First import of any test or verification script that uses the database.
 * Exits before the application database module is loaded unless a verified
 * isolated test database is configured.
 */
const { assertIsolatedTestDatabase } = require("./verify.cjs");
const { sanitizeEnvironment } = require("./target.cjs");
const guard = require("./socketGuard.cjs");

try {
  const { url, target } = assertIsolatedTestDatabase(process.env);
  sanitizeEnvironment(process.env);
  guard.authorize({ host: target.host, port: target.port });
  process.env.DATABASE_URL = url;
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
