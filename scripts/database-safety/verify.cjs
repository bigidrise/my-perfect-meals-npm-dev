/**
 * Verifies an isolated test database. The only statements sent are a read-only
 * transaction that reads the marker. It never creates, changes or deletes.
 *
 *   node scripts/database-safety/verify.cjs                verify
 *   node scripts/database-safety/verify.cjs --fingerprint  print the approval value (no connection)
 */
const { execFileSync } = require("node:child_process");
const { evaluateTarget, parseTarget, fingerprint, LOOPBACK } = require("./target.cjs");

async function verifyMarker(client, expected) {
  await client.query("BEGIN READ ONLY");
  try {
    const { rows } = await client.query("SELECT token FROM public.mpm_test_database_marker");
    if (rows.length !== 1 || rows[0].token !== expected) throw new Error("marker does not match");
  } finally {
    await client.query("ROLLBACK");
  }
}

function sslFor(target) {
  if (target.sslmode === "disable" || (!target.sslmode && LOOPBACK.has(target.host))) return false;
  return { rejectUnauthorized: true };
}

async function probe(env) {
  const result = evaluateTarget(env);
  if (!result.allowed) throw new Error(result.reason);
  const { target } = result;
  const guard = require("./socketGuard.cjs");
  guard.authorize({ host: target.host, port: target.port });
  const { Client } = require("pg");
  const client = new Client({
    host: target.rawHost, port: target.port, database: target.database,
    user: target.user, password: target.password, ssl: sslFor(target), connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try { await verifyMarker(client, env.TEST_DATABASE_MARKER); }
  finally { await client.end(); }
}

/** Synchronous gate. Throws unless the database is configured, approved and marked. */
function assertIsolatedTestDatabase(env = process.env) {
  const result = evaluateTarget(env);
  if (!result.allowed) throw new Error(`REFUSED: no verified isolated test database (${result.reason}).`);
  try {
    execFileSync(process.execPath, [__filename], { env, stdio: "pipe", timeout: 15000 });
  } catch (error) {
    const detail = String(error.stderr || "").trim().split("\n").pop();
    throw new Error(`REFUSED: the test database failed verification (${detail || "no response"}).`);
  }
  return { url: env.TEST_DATABASE_URL, target: result.target };
}

module.exports = { verifyMarker, probe, assertIsolatedTestDatabase };

if (require.main === module) {
  if (process.argv.includes("--fingerprint")) {
    const target = parseTarget(process.env.TEST_DATABASE_URL || "");
    if (!target) { console.error("TEST_DATABASE_URL is missing or ambiguous."); process.exit(1); }
    console.log(fingerprint(target));
  } else {
    probe(process.env).catch(error => { console.error(error.message); process.exit(1); });
  }
}
