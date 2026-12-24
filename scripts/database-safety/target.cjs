/**
 * Decides whether a configured test database may be contacted at all.
 * Pure functions: no network, no database driver.
 *
 * A target is never trusted because of NODE_ENV, a workspace name or a word in
 * its hostname. It needs an explicit URL, an approval of that exact target, and
 * a marker that already exists inside the database (see verify.cjs).
 */
const { createHash } = require("node:crypto");

/** Inert value given to tests in place of the application database. */
const REFUSED_URL = "postgresql://database-access-refused@127.0.0.1:1/refused";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

function normalizeHost(host) {
  return host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
    // A Neon pooled and direct endpoint are the same database.
    .replace(/^([^.]+)-pooler\./, "$1.");
}

/** Returns null unless every part of the destination is stated exactly once. */
function parseTarget(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) return null;
  const database = url.pathname.slice(1);
  if (!url.hostname || !url.username || !database || database.includes("/")) return null;
  // Query parameters such as ?host= or ?port= silently redirect the connection.
  const keys = [...url.searchParams.keys()];
  if (keys.some(key => key !== "sslmode" && key !== "channel_binding")) return null;
  if (url.hostname.includes("%") || url.hostname.includes(",")) return null;
  return {
    host: normalizeHost(url.hostname),
    rawHost: url.hostname.replace(/^\[|\]$/g, ""),
    port: Number(url.port || 5432),
    database: decodeURIComponent(database),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    sslmode: url.searchParams.get("sslmode"),
  };
}

const endpointKey = target =>
  `${LOOPBACK.has(target.host) ? "loopback" : target.host}:${target.port}`;

function fingerprint(target) {
  return createHash("sha256")
    .update(`${target.host}:${target.port}/${target.database}:${target.user}`)
    .digest("hex");
}

/** Endpoints the application itself is configured to use. No credentials. */
function applicationEndpoints(env) {
  const found = new Set((env.MPM_APP_DATABASE_ENDPOINTS || "").split(",").filter(Boolean));
  let unreadable = false;
  for (const [name, value] of Object.entries(env)) {
    if (name === "TEST_DATABASE_URL" || !value || value === REFUSED_URL) continue;
    if (name !== "DATABASE_URL" && !/^postgres(ql)?:\/\//i.test(value)) continue;
    const target = parseTarget(value);
    if (target) found.add(endpointKey(target));
    else {
      try { found.add(endpointKey({ host: normalizeHost(new URL(value).hostname), port: Number(new URL(value).port || 5432) })); }
      catch { unreadable = true; }
    }
  }
  if (env.PGHOST) found.add(endpointKey({ host: normalizeHost(env.PGHOST), port: Number(env.PGPORT || 5432) }));
  return { endpoints: [...found], unreadable };
}

/** Static checks only. Passing here permits the read-only marker check, nothing else. */
function evaluateTarget(env) {
  const refuse = reason => ({ allowed: false, reason });
  if (!env.TEST_DATABASE_URL) return refuse("missing: TEST_DATABASE_URL is not set");
  const target = parseTarget(env.TEST_DATABASE_URL);
  if (!target) return refuse("ambiguous: TEST_DATABASE_URL must state one user, host, port and database, with no redirecting options");
  const app = applicationEndpoints(env);
  if (app.unreadable) return refuse("ambiguous: the application database setting cannot be read, so it cannot be compared");
  if (app.endpoints.includes(endpointKey(target))) return refuse("shared: the test target is the application database server");
  if (env.TEST_DATABASE_APPROVAL !== fingerprint(target)) return refuse("unauthorized: TEST_DATABASE_APPROVAL does not approve this exact target");
  if (!env.TEST_DATABASE_MARKER || env.TEST_DATABASE_MARKER.length < 32) return refuse("unauthorized: TEST_DATABASE_MARKER of at least 32 characters is required");
  return { allowed: true, target };
}

/** Removes every application database setting from a test process environment. */
function sanitizeEnvironment(env) {
  const app = applicationEndpoints(env);
  for (const name of Object.keys(env)) {
    if (name === "TEST_DATABASE_URL") continue;
    if (/^PG[A-Z_]+$/.test(name) || /^postgres(ql)?:\/\//i.test(env[name] || "")) delete env[name];
  }
  // Set rather than delete, so a .env loader cannot put the real value back.
  env.DATABASE_URL = REFUSED_URL;
  env.MPM_APP_DATABASE_ENDPOINTS = app.endpoints.join(",");
  return env;
}

module.exports = {
  REFUSED_URL, LOOPBACK, normalizeHost, parseTarget, endpointKey, fingerprint,
  applicationEndpoints, evaluateTarget, sanitizeEnvironment,
};
