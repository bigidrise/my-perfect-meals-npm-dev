import fs from "fs";
import path from "path";

const root = process.cwd();
const more = fs.readFileSync(
  path.join(root, "client/src/pages/More.tsx"),
  "utf8",
);
const setup = fs.readFileSync(
  path.join(root, "client/src/pages/BusinessSetup.tsx"),
  "utf8",
);
const start = fs.readFileSync(
  path.join(root, "client/src/pages/BusinessStart.tsx"),
  "utf8",
);
const dashboard = fs.readFileSync(
  path.join(root, "client/src/pages/BusinessDashboard.tsx"),
  "utf8",
);
const businessRoutes = fs.readFileSync(
  path.join(root, "server/routes/businessRoutes.ts"),
  "utf8",
);
const emailService = fs.readFileSync(
  path.join(root, "server/services/emailService.ts"),
  "utf8",
);
const checkout = fs.readFileSync(
  path.join(root, "server/routes/stripeCheckout.ts"),
  "utf8",
);
const mfaPolicy = fs.readFileSync(
  path.join(root, "server/lib/privilegedMfaPolicy.ts"),
  "utf8",
);

const paidContinuation = fs.readFileSync(
  path.join(root, "client/src/components/business/OrganizationPaidContinuation.tsx"),
  "utf8",
);

const en = JSON.parse(
  fs.readFileSync(path.join(root, "client/src/i18n/locales/en.json"), "utf8"),
);
const es = JSON.parse(
  fs.readFileSync(path.join(root, "client/src/i18n/locales/es.json"), "utf8"),
);

describe("Business Suite owner-first journey", () => {
  test("More gives users without an organization the $44.99 Business Suite front door", () => {
    expect(more).toContain('data-testid="card-business-suite"');
    expect(more).toContain("INITIAL_BUSINESS_CARD_STATE");
    expect(more).toContain("businessCardView.destination");
    expect(more).not.toContain('businessCard?.status === "active" ? "/business-dashboard" : "/business/start"');
  });

  test("Business Suite explains the full client journey in English and Spanish", () => {
    expect(start).toContain('t("businessStart.title")');
    expect(start).toContain('t("businessStart.description")');

    for (const id of ["setup", "pilot", "invite", "existing", "new", "connected"]) {
      expect(start).toContain(`id: "${id}"`);

      for (const field of ["title", "description"]) {
        const english = en.businessStart.journey[id][field];
        const spanish = es.businessStart.journey[id][field];

        expect(typeof english).toBe("string");
        expect(typeof spanish).toBe("string");
        expect(english.trim()).not.toBe("");
        expect(spanish.trim()).not.toBe("");
        expect(spanish).not.toBe(english);
      }
    }

    expect(start).toContain('setLocation("/business/setup")');
    expect(start).toContain('setLocation("/business-dashboard")');
    expect(start).toContain('setLocation(user ? "/business-center/partners" : "/")');
  });

  test("client invitation durations are exactly 7, 14, or 30 days on both sides", () => {
    expect(dashboard).toContain('{["7", "14", "30"].map');
    expect(dashboard).not.toMatch(/"60"|"90"|clientCustomDays|clientTrialOption === "custom"/);
    expect(businessRoutes).toContain("const CLIENT_TRIAL_DURATIONS = [7, 14, 30] as const");
    expect(businessRoutes).toContain("isAllowedClientTrialDuration(days)");
    expect(businessRoutes).toContain("isAllowedClientTrialDuration(trialDays)");
  });

  test("invitation email converges existing and new users on one acceptance", () => {
    expect(emailService).toContain("Already have My Perfect Meals?");
    expect(emailService).toContain("Sign in with your existing account");
    expect(emailService).toContain("New to My Perfect Meals?");
    expect(emailService).toContain("Both paths connect you");
    expect(emailService).toContain("escapeEmailHtml");
    expect(emailService).toContain("safeEmailSubject");
  });

  test("organization setup precedes separately authorized paid continuation", () => {
    const createIndex = setup.indexOf('"/api/business/create-org"');
    const selectIndex = setup.indexOf('fetch("/api/business/workspace/select"');

    expect(createIndex).toBeGreaterThan(-1);
    expect(selectIndex).toBeGreaterThan(createIndex);
    expect(setup).toContain("createData.paymentRequired !== false");
    expect(setup).toContain('setLocation("/business-dashboard")');
    expect(setup).not.toContain('fetch("/api/stripe/checkout/business"');
    expect(setup).not.toContain("JSON.stringify({ seats:");

    const continuationIndex = paidContinuation.indexOf("async function checkout()");
    const checkoutIndex = paidContinuation.indexOf(
      'fetch("/api/stripe/checkout/business"',
      continuationIndex,
    );

    expect(continuationIndex).toBeGreaterThan(-1);
    expect(checkoutIndex).toBeGreaterThan(continuationIndex);

    const guard = paidContinuation.slice(continuationIndex, checkoutIndex);
    expect(guard).toContain("!accepted");
    expect(guard).toContain("!isVerifiedOrganizationQuote(quote)");
    expect(paidContinuation).toContain("seats: 1");
    expect(paidContinuation).toContain("billingConsent:");
    expect(paidContinuation).toContain("priceId: quote.priceId");
    expect(paidContinuation).toContain("termsVersion: quote.termsVersion");

    expect(checkout).toContain("clientRequestedQuantity !== 1");
    expect(checkout).toContain("const requestedSeats = 1");
    expect(checkout).toContain("quantity: requestedSeats");
    expect(checkout).toContain('getTrustedCheckoutPlan("clinical_business_monthly")');
  });

  test("MFA enrollment failures provide the appropriate Account Security action", () => {
    expect(setup).toContain('setErr({ kind: "api", payload: createData })');

    const securityAction = setup.match(
      /errorCode === "MFA_ENROLLMENT_REQUIRED"[\s\S]*?<\/button>/,
    );

    expect(securityAction).not.toBeNull();
    expect(securityAction![0]).toContain('setLocation("/more")');
    expect(securityAction![0]).toContain('t("businessSetup.openAccountSecurity")');

    expect(mfaPolicy).toContain("requiresPrivilegedMfa");
    expect(mfaPolicy).not.toMatch(/professionalRole|business|organization/i);
  });

  test("organization revenue links explicitly preserve organization scope", () => {
    const destination =
      'setLocation("/business-center/affiliate/dashboard?scope=organization&from=business")';

    expect(dashboard.split(destination).length - 1).toBe(4);
  });

  test("the owner journey never changes training, clients, or paid access locally", () => {
    const frontDoor = more.slice(
      more.indexOf("{/* Business Suite"),
      more.indexOf("{/* Business education"),
    );

    expect(frontDoor).not.toMatch(
      /procareTrainingCompleted|client_links|planLookupKey|stripeSubscriptionId/,
    );
  });
});