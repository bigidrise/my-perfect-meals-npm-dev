/* Runs before each test file's imports. */
const suites = require("./integrationSuites.cjs");
const { evaluateTarget } = require("../../../scripts/database-safety/target.cjs");

const testPath = String(expect.getState().testPath || "").replace(/\\/g, "/");
if (suites.some(suite => testPath.endsWith(`/${suite}`)) && evaluateTarget(process.env).allowed) {
  const { assertIsolatedTestDatabase } = require("../../../scripts/database-safety/verify.cjs");
  const { url, target } = assertIsolatedTestDatabase({ ...process.env });
  require("../../../scripts/database-safety/socketGuard.cjs").authorize({ host: target.host, port: target.port });
  process.env.DATABASE_URL = url;
}
