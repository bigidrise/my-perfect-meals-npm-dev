// Isolated ProCare test environment. Fixed local targets only; no fallback to DATABASE_URL.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

export const root = resolve(".local/procare-test");
export const dataDirectory = resolve(root, "postgres");
export const database = "mpm_procare_test";
export const dbPort = 55433;
export const appPort = 5090; // existing .replit mapping: external 3002
export const externalPort = 3002;
export const databaseUrl = `postgresql://runner@127.0.0.1:${dbPort}/${database}`;
export const pgBin = "/nix/store/zfa3fwa7v21vqrczp7mlyvh0nyc5nm1z-postgresql-17.12/bin";
export const accounts = {
  physician: "sandboxtester2026@proton.me",
  patient: "myperfectmeals@gmail.com",
  spare: "mpmsandboxtest2026@proton.me",
};

export function assertNotPublished() {
  if (["1", "true"].includes(process.env.REPLIT_DEPLOYMENT ?? "")) {
    throw new Error("The ProCare test environment cannot run in a published deployment.");
  }
}

export function testOrigin() {
  const domain = process.env.REPLIT_DEV_DOMAIN?.trim();
  if (!domain?.endsWith(".replit.dev")) throw new Error("A Development hostname is required.");
  return `https://${domain}:${externalPort}`;
}

const blanked = /^(AWS_|STRIPE_|REWARDFUL_|TWILIO_|VAPID_|SENTRY_|ELEVENLABS_|VITE_SENTRY|VITE_STRIPE|VITE_ELEVENLABS|PG)|^(S3_BUCKET_NAME|DEFAULT_OBJECT_STORAGE_BUCKET_ID|PUBLIC_OBJECT_SEARCH_PATHS|PRIVATE_OBJECT_DIR|GITHUB_TOKEN|GOOGLE_PLACES_API_KEY|REPLIT_DB_URL|NEXT_PUBLIC_APP_URL|VITE_IS_PRODUCTION_PROJECT|MPM_TESTER_EMAILS|MPM_ADMIN_EMAILS)$/;

/** Empty strings (not deletion) so dotenv cannot refill a blanked value. */
export function testEnvironment() {
  assertNotPublished();
  const env = Object.fromEntries(Object.entries(process.env)
    .map(([key, value]) => [key, blanked.test(key) ? "" : value]));
  const origin = testOrigin();
  return {
    ...env,
    NODE_ENV: "development", PORT: String(appPort),
    DATABASE_URL: databaseUrl, PGHOST: "127.0.0.1", PGPORT: String(dbPort),
    PGDATABASE: database, PGUSER: "runner", PGPASSWORD: "",
    APP_ORIGIN: origin, PUBLIC_APP_URL: origin, APP_URL: origin, NEXT_PUBLIC_APP_URL: origin,
    STRIPE_SECRET_KEY: process.env.STRIPE_SANDBOX_SECRET_KEY?.startsWith("sk_test_") ? process.env.STRIPE_SANDBOX_SECRET_KEY : "sk_test_disabled",
    VITE_STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY?.startsWith("pk_test_") ? process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY : "",
    SESSION_SECRET: localSecret(),
    BILLING_ENFORCED: "false",
    DEVELOPMENT_SAFE_RESTART: "true", SKIP_DEVELOPMENT_ACCOUNT_MAINTENANCE: "true",
    IMAGE_DEVELOPMENT_ACTIVATION: "approved-flare",
    MPM_VITE_CACHE_DIR: resolve(root, "vite-cache"),
  };
}

/** Test sessions must not be valid anywhere else. */
function localSecret() {
  const file = resolve(root, "session-secret");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(file, crypto.randomUUID() + crypto.randomUUID(), { mode: 0o600 });
  }
  return fs.readFileSync(file, "utf8");
}

export function run(command, args, options = {}) {
  const result = spawnSync(resolve(pgBin, command), args, { encoding: "utf8", ...options });
  if (result.status !== 0) throw new Error(`${command} failed: ${(result.stderr || result.stdout || "").slice(0, 2000)}`);
  return result.stdout;
}

export function startPostgres() {
  assertNotPublished();
  if (!fs.existsSync(resolve(dataDirectory, "PG_VERSION"))) {
    fs.mkdirSync(root, { recursive: true });
    run("initdb", ["-D", dataDirectory, "-U", "runner", "--auth=trust", "-E", "UTF8"]);
  }
  // A container restart leaves a lock file whose PID may now belong to another process.
  const lock = resolve(dataDirectory, "postmaster.pid");
  if (fs.existsSync(lock)) {
    const pid = fs.readFileSync(lock, "utf8").split("\n")[0];
    let owner = "";
    try { owner = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8"); } catch {}
    if (owner.includes(dataDirectory)) return;
    fs.rmSync(lock);
  }
  run("pg_ctl", ["-D", dataDirectory, "-l", resolve(root, "postgres.log"), "-w",
    "-o", `-h 127.0.0.1 -p ${dbPort} -k ${root}`, "start"], { stdio: "ignore" });
}

export async function connectTestDatabase() {
  const client = new pg.Client({ host: "127.0.0.1", port: dbPort, user: "runner", database });
  await client.connect();
  const { rows } = await client.query("SELECT current_setting('data_directory') AS directory");
  if (rows[0].directory !== dataDirectory) {
    await client.end();
    throw new Error("Isolation identity verification failed.");
  }
  return client;
}
