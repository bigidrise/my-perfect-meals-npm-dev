import { readFileSync } from "node:fs";
import path from "node:path";
import {
  developmentEnvironmentProblems, developmentRefusalMessage,
  DEVELOPMENT_PROJECT_ID, PUBLISHED_DEVELOPMENT_HOST,
} from "../bootstrap/developmentEnvironmentGate";

const safety = require("../../scripts/database-safety/target.cjs");

const authorized = "postgresql://u:secretpw@ep-ancient-rain-ahi6gqas-pooler.c-3.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const preview = {
  REPL_ID: DEVELOPMENT_PROJECT_ID, NODE_ENV: "development",
  DATABASE_URL: authorized, STRIPE_SECRET_KEY: "sk_test_fixture", VITE_STRIPE_PUBLISHABLE_KEY: "pk_test_fixture",
};
const published = { ...preview, NODE_ENV: "production", REPLIT_DEPLOYMENT: "1", REPLIT_DOMAINS: PUBLISHED_DEVELOPMENT_HOST };

describe.each([["preview", preview], ["published Development", published]])("%s", (_label, base) => {
  it("starts on the authorized endpoint with test credentials", () => {
    expect(developmentEnvironmentProblems(base)).toEqual([]);
    expect(developmentEnvironmentProblems({ ...base, DATABASE_URL: authorized.replace("-pooler", "") })).toEqual([]);
  });

  test.each<[string, Record<string, string>]>([
    ["no database", { DATABASE_URL: "" }],
    ["another Neon endpoint", { DATABASE_URL: authorized.replace("ep-ancient-rain-ahi6gqas", "ep-other-branch-abc12345") }],
    ["a lookalike endpoint", { DATABASE_URL: authorized.replace("ahi6gqas", "ahi6gqas2") }],
    ["the name on a foreign domain", { DATABASE_URL: "postgresql://u@ep-ancient-rain-ahi6gqas.example.com/neondb" }],
    ["the name only in the password", { DATABASE_URL: "postgresql://u:ep-ancient-rain-ahi6gqas@shared.neon.tech/neondb" }],
    ["a redirected host", { DATABASE_URL: `${authorized}&host=shared.neon.tech` }],
    ["a redirected Neon endpoint", { DATABASE_URL: `${authorized}&options=endpoint%3Dep-other` }],
    ["an unreadable URL", { DATABASE_URL: "neondb" }],
    ["no Stripe key", { STRIPE_SECRET_KEY: "" }],
    ["a live secret key", { STRIPE_SECRET_KEY: "sk_live_fixture" }],
    ["a live restricted key", { STRIPE_SECRET_KEY: "rk_live_fixture" }],
    ["a live publishable key", { VITE_STRIPE_PUBLISHABLE_KEY: "pk_live_fixture" }],
    ["a live key under another name", { SOME_OTHER_KEY: "sk_live_fixture" }],
    ["a Production billing claim", { STRIPE_LIVE_BILLING_OWNER: "production" }],
  ])("refuses %s", (_name, change) => {
    expect(developmentEnvironmentProblems({ ...base, ...change }).length).toBeGreaterThan(0);
  });

  it("names only the refused host and database", () => {
    const message = developmentRefusalMessage({ ...base, DATABASE_URL: "postgresql://someuser:secretpw@helium:5432/heliumdb?sslmode=disable", STRIPE_SECRET_KEY: "sk_live_fixture" })!;
    expect(message).toContain('Received host "helium", database "heliumdb".');
    expect(message).not.toMatch(/someuser|secretpw|5432|sslmode=|sk_live_fixture/);
  });

  test.each([
    "postgresql://someuser:12/secretpw@shared.neon.tech/neondb",
    "postgresql://someuser:12#secretpw@shared.neon.tech/neondb",
    "postgresql://someuser:12?secretpw@shared.neon.tech/neondb",
    "psql 'postgresql://someuser:secretpw@shared.neon.tech/neondb'",
    "sk_live_secretpw",
  ])("shows nothing from an unreadable value (%#)", value => {
    const message = developmentRefusalMessage({ ...base, DATABASE_URL: value })!;
    expect(message).toContain("none of it is shown");
    expect(message).not.toMatch(/someuser|secretpw|shared\.neon/);
  });
});

describe("telling the projects apart", () => {
  const production = {
    REPL_ID: "00000000-production-project", NODE_ENV: "production", REPLIT_DEPLOYMENT: "1",
    REPLIT_DOMAINS: "app.example.com", DATABASE_URL: "postgresql://u@ep-live.neon.tech/neondb", STRIPE_SECRET_KEY: "sk_live_fixture",
  };

  it("leaves actual Production alone, including its live credentials", () => {
    expect(developmentEnvironmentProblems(production)).toEqual([]);
    expect(developmentEnvironmentProblems({ ...production, REPLIT_DOMAINS: `x-${PUBLISHED_DEVELOPMENT_HOST}` })).toEqual([]);
  });

  it("recognizes Development by either identity, whatever NODE_ENV says", () => {
    const unsafe = { NODE_ENV: "production", REPLIT_DEPLOYMENT: "1", STRIPE_SECRET_KEY: "sk_live_fixture" };
    expect(developmentEnvironmentProblems({ ...unsafe, REPL_ID: DEVELOPMENT_PROJECT_ID }).length).toBeGreaterThan(0);
    expect(developmentEnvironmentProblems({ ...unsafe, REPLIT_DOMAINS: `a.replit.dev,${PUBLISHED_DEVELOPMENT_HOST}` }).length).toBeGreaterThan(0);
  });
});

describe("existing local and test launchers", () => {
  const local = "postgresql://runner@127.0.0.1:55432/mpm_shopping_founder_isolated";
  const testUrl = "postgresql://tester@isolated.invalid/mpm_test";
  const approved = { DATABASE_URL: testUrl, TEST_DATABASE_URL: testUrl, TEST_DATABASE_MARKER: "m".repeat(40),
    TEST_DATABASE_APPROVAL: safety.fingerprint(safety.parseTarget(testUrl)) };

  it("allows the two local sandboxes and an approved test database in preview only", () => {
    for (const change of [{ DATABASE_URL: local }, { DATABASE_URL: local.replace("shopping_founder", "billing_sandbox") }, approved]) {
      expect(developmentEnvironmentProblems({ ...preview, ...change })).toEqual([]);
      expect(developmentEnvironmentProblems({ ...published, ...change }).length).toBeGreaterThan(0);
    }
  });

  it("refuses other local databases and unapproved test databases", () => {
    for (const change of [
      { DATABASE_URL: "postgresql://runner@127.0.0.1:5432/neondb" },
      { ...approved, TEST_DATABASE_APPROVAL: "wrong" },
      { ...approved, TEST_DATABASE_MARKER: "" },
    ]) expect(developmentEnvironmentProblems({ ...preview, ...change }).length).toBeGreaterThan(0);
  });
});

describe("entry points", () => {
  test.each(["server/index.ts", "server/prod.ts"])("%s runs the lock before anything else", file => {
    const source = readFileSync(path.resolve(__dirname, "../..", file), "utf8");
    expect(source.match(/^import .*$/m)![0]).toBe('import "./bootstrap/enforceEnvironmentSafety";');
  });
});
