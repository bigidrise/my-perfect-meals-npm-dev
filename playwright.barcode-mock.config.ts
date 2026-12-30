import { defineConfig, devices } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { REFUSED_URL } = require("./scripts/database-safety/target.cjs");

if (process.env.E2E_BASE_URL) {
  throw new Error("REFUSED: External servers are not allowed for mocked barcode tests.");
}

if (process.env.DATABASE_URL && process.env.DATABASE_URL !== REFUSED_URL) {
  throw new Error("REFUSED: Database credentials are not allowed for mocked barcode tests.");
}

const baseURL = "http://127.0.0.1:5056";

export default defineConfig({
  testDir: "client/e2e",
  testMatch: "**/barcode-camera-database-badge.spec.ts",
  timeout: 30_000,
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    headless: true,
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm exec --no -- vite --config vite.barcode-mock.config.ts",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: REFUSED_URL,
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
