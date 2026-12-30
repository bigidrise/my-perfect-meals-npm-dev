/**
 * Startup lock for the Development project (preview and published Development).
 * It refuses to start on any database other than the authorized isolated one,
 * or without Stripe test credentials. Actual Production is a different Replit
 * project and is not evaluated here.
 *
 * Projects are told apart by platform identity, never by NODE_ENV: published
 * Development runs with the same NODE_ENV and deployment flags as Production.
 *
 * Pure checks only. No imports that connect, schedule or send anything.
 */
import { createHash } from "node:crypto";

type Env = Record<string, string | undefined>;

export const DEVELOPMENT_PROJECT_ID = "379eabec-1527-4de0-99b0-f3d40f5cfdad";
export const PUBLISHED_DEVELOPMENT_HOST = "my-perfect-meals-npm-dev-1.replit.app";
export const AUTHORIZED_DEVELOPMENT_ENDPOINT = "ep-ancient-rain-ahi6gqas";

/** Disposable databases on this workspace's own machine, used by two sandbox apps. */
const LOCAL_SANDBOX_URLS = new Set([
  "postgresql://runner@127.0.0.1:55432/mpm_shopping_founder_isolated",
  "postgresql://runner@127.0.0.1:55432/mpm_billing_sandbox_isolated",
]);

export function isDevelopmentProject(env: Env): boolean {
  return env.REPL_ID === DEVELOPMENT_PROJECT_ID ||
    (env.REPLIT_DOMAINS ?? "").split(",").some(domain => domain.trim().toLowerCase() === PUBLISHED_DEVELOPMENT_HOST);
}

function parse(value: string): URL | null {
  try { return new URL(value); } catch { return null; }
}

function isAuthorizedEndpoint(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  const [endpoint] = host.split(".");
  return ["postgres:", "postgresql:"].includes(url.protocol) &&
    (endpoint === AUTHORIZED_DEVELOPMENT_ENDPOINT || endpoint === `${AUTHORIZED_DEVELOPMENT_ENDPOINT}-pooler`) &&
    host.endsWith(".neon.tech") &&
    // Options such as host= or options=endpoint= redirect the connection elsewhere.
    [...url.searchParams.keys()].every(key => key === "sslmode" || key === "channel_binding");
}

/**
 * The browser tests and the boot check start the app on a test database that
 * their launcher has already verified (see docs/test-database-safety.md).
 */
function isApprovedTestDatabase(env: Env): boolean {
  const value = env.DATABASE_URL;
  if (!value || value !== env.TEST_DATABASE_URL || (env.TEST_DATABASE_MARKER ?? "").length < 32) return false;
  const url = parse(value);
  if (!url) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "").replace(/^([^.]+)-pooler\./, "$1.");
  const approval = createHash("sha256")
    .update(`${host}:${Number(url.port || 5432)}/${decodeURIComponent(url.pathname.slice(1))}:${decodeURIComponent(url.username)}`)
    .digest("hex");
  return env.TEST_DATABASE_APPROVAL === approval;
}

/**
 * Names where a refused DATABASE_URL points: host and database name only.
 * A password containing / ? or # splits the URL in the wrong place and leaves
 * an @ behind, so nothing is shown in that case.
 */
function describeRefusedDatabase(value: string): string {
  const url = parse(value);
  const database = url?.pathname.slice(1) ?? "";
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
      !/^[a-z0-9.-]+$/i.test(url.hostname) || !/^[a-z0-9_-]{1,63}$/i.test(database) ||
      `${url.search}${url.hash}`.includes("@")) {
    return "The received value is not a readable postgresql:// URL, so none of it is shown.";
  }
  const options = [...url.searchParams.keys()].some(key => key !== "sslmode" && key !== "channel_binding")
    ? " It also has connection options other than sslmode and channel_binding, which are not allowed."
    : "";
  return `Received host "${url.hostname}", database "${database}".${options}`;
}

/** Problems that must stop startup. Never includes any configured value. */
export function developmentEnvironmentProblems(env: Env): string[] {
  if (!isDevelopmentProject(env)) return [];
  const published = Boolean(env.REPLIT_DEPLOYMENT);
  const problems: string[] = [];

  const database = env.DATABASE_URL ?? "";
  const url = parse(database);
  const allowedDatabase = Boolean(url && isAuthorizedEndpoint(url)) ||
    (!published && (LOCAL_SANDBOX_URLS.has(database) || isApprovedTestDatabase(env)));
  if (!allowedDatabase) {
    problems.push(`DATABASE_URL is ${database ? "not" : "missing; it must be"} the authorized Development endpoint (${AUTHORIZED_DEVELOPMENT_ENDPOINT}).` +
      (database ? ` ${describeRefusedDatabase(database)}` : ""));
  }

  if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? "")) {
    problems.push("STRIPE_SECRET_KEY must be a Stripe test key.");
  }
  if (env.VITE_STRIPE_PUBLISHABLE_KEY && !env.VITE_STRIPE_PUBLISHABLE_KEY.startsWith("pk_test_")) {
    problems.push("VITE_STRIPE_PUBLISHABLE_KEY must be a Stripe test key.");
  }
  for (const [name, value] of Object.entries(env)) {
    if (/^(sk|rk|pk)_live_/.test(value ?? "")) problems.push(`${name} holds a live Stripe key.`);
  }
  if (env.STRIPE_LIVE_BILLING_OWNER === "production") {
    problems.push("STRIPE_LIVE_BILLING_OWNER must not claim Production billing in Development.");
  }
  return problems;
}

export function developmentRefusalMessage(env: Env): string | null {
  const problems = developmentEnvironmentProblems(env);
  if (!problems.length) return null;
  const context = env.REPLIT_DEPLOYMENT ? "published Development app" : "Development preview";
  return `[environment-safety] REFUSED to start the ${context}. Nothing was connected or started.\n- ${problems.join("\n- ")}`;
}
