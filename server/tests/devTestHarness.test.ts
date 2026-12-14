jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: jest.fn().mockResolvedValue({ data: { id: "real-resend-id" }, error: null }),
    },
  })),
}));

jest.mock("../db", () => ({
  db: {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

import express from "express";
import request from "supertest";
import { LOOKUP_KEY_TO_TIER } from "@shared/planFeatures";
import {
  DEV_TEST_EMAIL_DOMAIN,
  DEV_TEST_ORIGIN_COOKIE,
  buildDisposableDevTestEmail,
  encodeDevTestOriginToken,
  isDevTestHarnessEnabled,
  isDisposableDevTestEmail,
  verifyDevTestOriginToken,
} from "../services/devTestGuard";
import {
  clearDevEmails,
  listDevEmails,
  setDevEmailCaptureAllEnabled,
  tryCaptureDevEmail,
} from "../services/devEmailInbox";
import {
  clearSimulatedRewardfulForJourney,
  isSimulatedRewardfulAffiliateId,
  shouldSimulateRewardfulForEmail,
} from "../services/devRewardfulSimulator";
import {
  createRewardfulAffiliate,
  fetchRewardfulAffiliateStrict,
  getRewardfulAffiliateByEmail,
  getRewardfulMagicLink,
  validateRewardfulSsoUrl,
} from "../services/rewardfulApi";
import { DEV_CANONICAL_SUBSCRIPTION_OPTIONS } from "../services/devTestJourneyService";

const originalNodeEnv = process.env.NODE_ENV;
const originalDeployment = process.env.REPLIT_DEPLOYMENT;
const originalProdProject = process.env.VITE_IS_PRODUCTION_PROJECT;

function setDevEnv() {
  process.env.NODE_ENV = "development";
  delete process.env.REPLIT_DEPLOYMENT;
  delete process.env.VITE_IS_PRODUCTION_PROJECT;
}

function restoreEnv() {
  process.env.NODE_ENV = originalNodeEnv;
  if (originalDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
  else process.env.REPLIT_DEPLOYMENT = originalDeployment;
  if (originalProdProject === undefined) delete process.env.VITE_IS_PRODUCTION_PROJECT;
  else process.env.VITE_IS_PRODUCTION_PROJECT = originalProdProject;
}

describe("Development Test Harness — Security, Isolation, Email Inbox & Simulators", () => {
  afterEach(() => {
    setDevEnv();
    clearDevEmails();
    setDevEmailCaptureAllEnabled(false);
    clearSimulatedRewardfulForJourney();
    restoreEnv();
  });

  describe("1. Strict Production Fail-Closed Guards", () => {
    test("disables harness in production, test, and deployed runtimes", () => {
      process.env.NODE_ENV = "production";
      expect(isDevTestHarnessEnabled()).toBe(false);

      process.env.NODE_ENV = "test";
      expect(isDevTestHarnessEnabled()).toBe(false);

      setDevEnv();
      expect(isDevTestHarnessEnabled()).toBe(true);

      process.env.REPLIT_DEPLOYMENT = "1";
      expect(isDevTestHarnessEnabled()).toBe(false);

      process.env.REPLIT_DEPLOYMENT = "true";
      expect(isDevTestHarnessEnabled()).toBe(false);
    });

    test("devTestHarnessRouter returns 404 in Production even if mounted directly", async () => {
      const { devTestHarnessRouter } = await import("../routes/devTestHarnessRoutes");
      const app = express();
      app.use(express.json());
      app.use("/api/dev-test", devTestHarnessRouter);

      process.env.NODE_ENV = "production";
      const res = await request(app).get("/api/dev-test/status");
      expect(res.status).toBe(404);

      setDevEnv();
      process.env.REPLIT_DEPLOYMENT = "1";
      const deployedRes = await request(app).get("/api/dev-test/status");
      expect(deployedRes.status).toBe(404);
    });

    test("email capture and Rewardful simulation always fail closed outside Development", () => {
      process.env.NODE_ENV = "production";
      const testEmail = buildDisposableDevTestEmail("abc123", "primary");
      expect(tryCaptureDevEmail({ to: testEmail, subject: "Test", html: "<p>Hi</p>" })).toBeNull();
      expect(shouldSimulateRewardfulForEmail(testEmail)).toBe(false);
      expect(isSimulatedRewardfulAffiliateId("dev_rf_abc123")).toBe(false);
    });
  });

  describe("2. Disposable Identity & Signed Founder Origin Cookie Isolation", () => {
    test("strictly distinguishes disposable test emails from real customer emails", () => {
      const disposable = buildDisposableDevTestEmail("f00ba4", "primary");
      expect(disposable).toBe(`devtest.f00ba4.primary@${DEV_TEST_EMAIL_DOMAIN}`);
      expect(isDisposableDevTestEmail(disposable)).toBe(true);
      expect(isDisposableDevTestEmail("real.customer@gmail.com")).toBe(false);
      expect(isDisposableDevTestEmail("coach@myperfectmeals.com")).toBe(false);
      expect(isDisposableDevTestEmail(`@${DEV_TEST_EMAIL_DOMAIN}`)).toBe(false);
      expect(isDisposableDevTestEmail("")).toBe(false);
    });

    test("verifies valid signed origin cookie and rejects tampered tokens", () => {
      setDevEnv();
      const token = encodeDevTestOriginToken({
        founderUserId: "founder-1",
        issuedAt: Date.now(),
        activeJourneyId: "j1234",
      });
      const verified = verifyDevTestOriginToken(token);
      expect(verified?.founderUserId).toBe("founder-1");
      expect(verified?.activeJourneyId).toBe("j1234");

      // Tamper with payload or signature
      expect(verifyDevTestOriginToken(`${token}x`)).toBeNull();
      expect(verifyDevTestOriginToken("not-a-valid-token")).toBeNull();

      // Fails closed in Production even with a validly signed token
      process.env.NODE_ENV = "production";
      expect(verifyDevTestOriginToken(token)).toBeNull();
    });

    test("rejects unauthorized (non-founder) requests in Development with 403", async () => {
      setDevEnv();
      const { devTestHarnessRouter } = await import("../routes/devTestHarnessRoutes");
      const app = express();
      app.use(express.json());
      app.use("/api/dev-test", devTestHarnessRouter);

      const res = await request(app)
        .get("/api/dev-test/status")
        .set("Cookie", `${DEV_TEST_ORIGIN_COOKIE}=tampered.value`);
      expect(res.status).toBe(403);
    });
  });

  describe("3. Development Email Inspector (EN & ES Capture, Links, Workflows, Reset Isolation)", () => {
    test("captures EN and ES emails, extracts links, infers workflows, and clears per journey", () => {
      setDevEnv();
      const j1Email = buildDisposableDevTestEmail("j111", "primary");
      const j2Email = buildDisposableDevTestEmail("j222", "client1");

      const enCaptured = tryCaptureDevEmail({
        to: j1Email,
        subject: "Your Free Trial has started — My Perfect Meals",
        html: `<p>Welcome! <a href="https://app.myperfectmeals.ai/onboarding">Start Onboarding</a></p>`,
      });
      expect(enCaptured?.data.id).toMatch(/^dev-email-/);

      const esCaptured = tryCaptureDevEmail({
        to: j2Email,
        subject: "¡Hola! Tu invitación de Academia y certificación está lista",
        html: `<p>Bienvenida a la academia. Haz clic para comenzar tu certificación: <a href="https://app.myperfectmeals.ai/academy">Ir a la Academia</a></p>`,
      });
      expect(esCaptured?.data.id).toMatch(/^dev-email-/);

      // Real customer emails are NOT captured unless capture-all is explicitly enabled
      expect(
        tryCaptureDevEmail({
          to: "real-customer@example.com",
          subject: "Real email",
          html: "<p>Should not capture by default</p>",
        }),
      ).toBeNull();

      const all = listDevEmails();
      expect(all).toHaveLength(2);

      const esOnly = listDevEmails({ language: "es" });
      expect(esOnly).toHaveLength(1);
      expect(esOnly[0].workflow).toBe("academy");
      expect(esOnly[0].links).toEqual([
        { href: "https://app.myperfectmeals.ai/academy", label: "Ir a la Academia" },
      ]);

      const enOnly = listDevEmails({ language: "en" });
      expect(enOnly).toHaveLength(1);
      expect(enOnly[0].workflow).toBe("registration_trial");
      expect(enOnly[0].journeyId).toBe("j111");

      // Clearing j111 preserves j222
      const cleared = clearDevEmails("j111");
      expect(cleared).toBe(1);
      expect(listDevEmails()).toHaveLength(1);
      expect(listDevEmails()[0].journeyId).toBe("j222");
    });
  });

  describe("4. Isolated Rewardful Simulator (Zero External Network Calls)", () => {
    test("simulates affiliate creation, lookup, and SSO link locally without calling fetch", async () => {
      setDevEnv();
      const fetchSpy = jest.spyOn(global, "fetch");
      const testEmail = buildDisposableDevTestEmail("aff99", "primary");

      const created = await createRewardfulAffiliate({
        firstName: "Test",
        lastName: "Creator",
        email: testEmail,
        campaignId: "camp_dev",
      });

      expect(created.id).toMatch(/^dev_rf_/);
      expect(created.email).toBe(testEmail);
      expect(created.state).toBe("active");
      expect(created.links[0].url).toContain("?via=devref_");

      const byEmail = await getRewardfulAffiliateByEmail(testEmail);
      expect(byEmail?.id).toBe(created.id);

      const byId = await fetchRewardfulAffiliateStrict(created.id);
      expect(byId?.id).toBe(created.id);

      const ssoUrl = await getRewardfulMagicLink(created.id);
      expect(ssoUrl).toBeTruthy();
      expect(validateRewardfulSsoUrl(ssoUrl)).toBe(ssoUrl);

      // Zero external HTTP calls were made to Rewardful
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();

      // Journey cleanup removes simulated Rewardful record
      const removed = clearSimulatedRewardfulForJourney("aff99");
      expect(removed).toBe(1);
      expect(await getRewardfulAffiliateByEmail(testEmail)).toBeNull();
    });
  });

  describe("5. Canonical Subscription Catalog Integrity", () => {
    test("every Dev Tool subscription option maps to a canonical key in shared/planFeatures.ts", () => {
      expect(DEV_CANONICAL_SUBSCRIPTION_OPTIONS.length).toBeGreaterThanOrEqual(10);
      for (const option of DEV_CANONICAL_SUBSCRIPTION_OPTIONS) {
        expect(LOOKUP_KEY_TO_TIER[option.lookupKey]).toBeDefined();
      }
    });

    test("simulated consumer start_at_academy starting state uses Free membership, never an unauthorized 7-day trial", () => {
      const fs = require("fs") as typeof import("fs");
      const path = require("path") as typeof import("path");
      const serviceSource = fs.readFileSync(
        path.resolve(__dirname, "../services/devTestJourneyService.ts"),
        "utf-8",
      );
      const academyStart = serviceSource.indexOf('if (params.startingPoint === "start_at_academy")');
      const activatedStart = serviceSource.indexOf("// start_activated", academyStart);
      expect(academyStart).toBeGreaterThan(0);
      expect(activatedStart).toBeGreaterThan(academyStart);
      const academyBlock = serviceSource.slice(academyStart, activatedStart);
      expect(academyBlock).not.toContain('billingState = "trialing"');
      expect(academyBlock).toContain('planLookupKey = "mpm_free"');
      expect(academyBlock).toContain('billingState = "free"');
    });
  });
});
