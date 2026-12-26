import { defineConfig, devices } from "@playwright/test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
// Browser tests drive a real backend, so they start their own on a verified
// isolated test database. A server that is already running cannot be checked.
const { assertIsolatedTestDatabase } = require("./scripts/database-safety/verify.cjs");
const { sanitizeEnvironment } = require("./scripts/database-safety/target.cjs");
if (process.env.E2E_BASE_URL) {
  throw new Error("REFUSED: E2E_BASE_URL points at a server whose database cannot be verified.");
}
const { url: testDatabaseUrl } = assertIsolatedTestDatabase(process.env);
const serverEnv = sanitizeEnvironment({ ...process.env } as Record<string, string>);
const e2ePort = "5055";

export default defineConfig({
  testDir: "client/e2e",
  timeout: 30_000,
  retries: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${e2ePort}`,
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: `http://localhost:${e2ePort}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...serverEnv,
      DATABASE_URL: testDatabaseUrl,
      PORT: e2ePort,
      DEVELOPMENT_SAFE_RESTART: "true",
      SKIP_DEVELOPMENT_ACCOUNT_MAINTENANCE: "true",
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});