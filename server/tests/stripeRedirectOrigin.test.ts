import { resolveStripeRedirectOrigin } from "../services/stripeRedirectOrigin";

describe("resolveStripeRedirectOrigin", () => {
  it("uses verified sandbox origin when BILLING_SANDBOX_MODE=true in non-deployed runtime even if PUBLIC_APP_URL/APP_URL point elsewhere", () => {
    const origin = resolveStripeRedirectOrigin({
      BILLING_SANDBOX_MODE: "true",
      APP_ORIGIN: "https://379eabec-test.riker.replit.dev/",
      REPLIT_DEV_DOMAIN: "379eabec-test.riker.replit.dev",
      PUBLIC_APP_URL: "https://my-perfect-meals-npm-dev-1.replit.app",
      APP_URL: "https://myperfectmeals.com",
    });
    expect(origin).toBe("https://379eabec-test.riker.replit.dev");
  });

  it("ignores BILLING_SANDBOX_MODE in deployed Production runtime and preserves PUBLIC_APP_URL", () => {
    const origin = resolveStripeRedirectOrigin({
      REPLIT_DEPLOYMENT: "1",
      BILLING_SANDBOX_MODE: "true",
      APP_ORIGIN: "https://379eabec-test.riker.replit.dev",
      PUBLIC_APP_URL: "https://myperfectmeals.com",
    });
    expect(origin).toBe("https://myperfectmeals.com");
  });

  it("preserves PUBLIC_APP_URL / APP_URL precedence in normal Development when BILLING_SANDBOX_MODE is unset", () => {
    expect(
      resolveStripeRedirectOrigin({
        PUBLIC_APP_URL: "https://my-perfect-meals-npm-dev-1.replit.app",
        REPLIT_DEV_DOMAIN: "379eabec-test.riker.replit.dev",
      }),
    ).toBe("https://my-perfect-meals-npm-dev-1.replit.app");

    expect(
      resolveStripeRedirectOrigin({
        APP_URL: "https://custom-dev.example.com/",
      }),
    ).toBe("https://custom-dev.example.com");
  });

  it("rejects non-replit.dev sandbox APP_ORIGIN and falls back safely", () => {
    const origin = resolveStripeRedirectOrigin({
      BILLING_SANDBOX_MODE: "true",
      APP_ORIGIN: "https://evil.example.com",
      PUBLIC_APP_URL: "https://myperfectmeals.com",
    });
    expect(origin).toBe("https://myperfectmeals.com");
  });
});
