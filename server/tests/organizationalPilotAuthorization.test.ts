import fs from "fs";
import path from "path";

const root = process.cwd();
const service = fs.readFileSync(
  path.join(root, "server/services/organizationalPilotAuthorizationService.ts"),
  "utf8",
);
const routes = fs.readFileSync(path.join(root, "server/routes/businessRoutes.ts"), "utf8");
const auth = fs.readFileSync(path.join(root, "server/routes/auth.session.ts"), "utf8");
const more = fs.readFileSync(path.join(root, "client/src/pages/More.tsx"), "utf8");
const businessCard = fs.readFileSync(path.join(root, "client/src/lib/businessCardState.ts"), "utf8");
const organizationHub = fs.readFileSync(path.join(root, "client/src/pages/OrganizationHub.tsx"), "utf8");
const english = JSON.parse(fs.readFileSync(path.join(root, "client/src/i18n/locales/en.json"), "utf8"));
const spanish = JSON.parse(fs.readFileSync(path.join(root, "client/src/i18n/locales/es.json"), "utf8"));
const setup = fs.readFileSync(path.join(root, "client/src/pages/BusinessSetup.tsx"), "utf8");
const premier = fs.readFileSync(path.join(root, "server/services/premierPilotReconciliation.ts"), "utf8");
const effectiveAccess = fs.readFileSync(path.join(root, "server/services/effectiveAccess.ts"), "utf8");
const orgAdminMiddleware = fs.readFileSync(path.join(root, "server/middleware/requireProOrOrgAdmin.ts"), "utf8");

describe("organizational pilot Champion authorization contract", () => {
  test("claim authorization is bound to the account's unique normalized email", () => {
    expect(service).toContain("resolveEmailIdentityForUser(input.userId)");
    expect(service).toContain("locked.normalizedChampionEmail !== normalizedUserEmail");
    expect(service).toContain('"EMAIL_MISMATCH"');
  });

  test("claim tokens are random and only their SHA-256 hashes are stored", () => {
    expect(service).toContain('crypto.randomBytes(32).toString("hex")');
    expect(service).toContain('crypto.createHash("sha256")');
    expect(service).toContain("claimTokenHash");
  });

  test("claiming is transactional and serializes the authorization", () => {
    expect(service).toContain("db.transaction(async (tx)");
    expect(service).toContain("pg_advisory_xact_lock");
    expect(service).toContain('eq(organizationalPilotAuthorizations.status, "approved")');
  });

  test("same-user replay is idempotent while a different user cannot replay it", () => {
    expect(service).toContain('locked.status === "claimed"');
    expect(service).toContain("locked.claimedByUserId !== input.userId");
    expect(service).toContain("alreadyClaimed: true");
  });

  test("claim creates a Preparing pilot with no personal or shared clock", () => {
    expect(service).toContain('status: "preparing"');
    expect(service).toContain("pilotStartAt: null");
    expect(service).toContain("pilotEndAt: null");
  });

  test("authorized capacities are copied server-side rather than accepted from setup input", () => {
    expect(service).toContain("seatLimit: locked.professionalCapacity");
    expect(service).toContain("clientCapacity: locked.clientCapacity");
    expect(routes).toContain("updateClaimedChampionSetup");
    expect(routes).not.toMatch(/updateClaimedChampionSetup\([\s\S]{0,200}(professionalCapacity|clientCapacity)/);
  });

  test("Champion authority creates owner/admin management without paid-plan state", () => {
    expect(service).toContain('role: "admin"');
    expect(service).toContain('plan: "organizational_pilot"');
    expect(service).not.toMatch(/stripe|planLookupKey|trialStartedAt|trialEndsAt/i);
  });

  test("Champion claim does not automatically create pilot participation or entitlement", () => {
    expect(service).not.toContain("insert(organizationalPilotParticipants)");
    expect(service).not.toContain('participantRole: "champion"');
    expect(service).toContain('status: "preparing"');
  });

  test("new Champion signup suppresses the personal signup trial", () => {
    expect(auth).toContain("isValidPilotAuthorizationSignup");
    expect(auth).toContain("&& !isValidPilotAuthorizationSignup");
  });

  test("Organization entry preserves exact pending authorization and owner/admin requirements", () => {
    expect(service).toContain("normalizedChampionEmail, normalizedEmail");
    expect(service).toContain('inArray(businessMembers.role, ["owner", "admin"])');
    expect(businessCard).toContain("/api/business/workspaces");
    expect(businessCard).toContain('workspace.action === "setup"');
    expect(businessCard).toContain('state: "pilot-ready"');
    expect(businessCard).toContain('destination: "/business-organizations"');
    expect(more).toContain("resolveBusinessCardState");
    expect(more).toContain("setLocation(businessCardView.destination)");
    expect(organizationHub).toContain("/api/business/workspaces");
    expect(organizationHub).toContain("authorizationId");
    expect(setup).toContain("item.authorizationId === pilotAuthorizationId");
    expect(setup).toContain('item.action === "setup"');
    expect(setup).toContain("validatePilot(authorized)");
  });

  test("pilot setup is non-Stripe and preserves fixed capacities", () => {
    expect(setup).toContain('/api/business/pilot-setup');
    expect(setup).toContain('t("businessSetup.approvedLimits")');
    expect(typeof english.businessSetup.approvedLimits).toBe("string");
    expect(typeof spanish.businessSetup.approvedLimits).toBe("string");
    expect(english.businessSetup.approvedLimits.trim()).not.toBe("");
    expect(spanish.businessSetup.approvedLimits.trim()).not.toBe("");
    expect(spanish.businessSetup.approvedLimits).not.toBe(english.businessSetup.approvedLimits);
    expect(setup).toContain("professionalCapacity: authorized.professionalCapacity");
    expect(setup).toContain("clientCapacity: authorized.clientCapacity");
    expect(setup).toContain("accessVerified && verifiedCapacity && pilotSetup");
    expect(english.businessSetup.approvedLimits).toContain("cannot be increased here");
    expect(spanish.businessSetup.approvedLimits).toContain("No puedes aumentar aquí");

    const submitStart = setup.indexOf("async function handleSubmit(");
    expect(submitStart).toBeGreaterThanOrEqual(0);

    const branchStart = setup.indexOf("if (pilotMode)", submitStart);
    expect(branchStart).toBeGreaterThan(submitStart);

    const branchEnd = setup.indexOf("let workspace = workspaceRecoveryRef.current", branchStart);
    expect(branchEnd).toBeGreaterThan(branchStart);

    const pilotBranch = setup.slice(branchStart, branchEnd);
    expect(pilotBranch).toContain('fetch("/api/business/pilot-setup"');
    expect(pilotBranch).toContain('method: "PATCH"');
    expect(pilotBranch).toContain("body: JSON.stringify({ name })");
    expect(pilotBranch).toContain('setLocation("/business-dashboard")');
    expect(pilotBranch.trim()).toMatch(/return;\s*}\s*$/);
    expect(pilotBranch).not.toMatch(/stripe|checkout|professionalCapacity|clientCapacity/i);

    const submitEnd = setup.indexOf("<form onSubmit={handleSubmit}", branchEnd);
    expect(submitEnd).toBeGreaterThan(branchEnd);

    const creationBranch = setup.slice(branchEnd, submitEnd);
    expect(creationBranch).toContain('"/api/business/pilot-organizations"');
    expect(creationBranch).toMatch(/authorizationId: pilotAuthorizationId,\s*creationRequestId,\s*}/);
    expect(creationBranch).not.toMatch(/stripe|checkout/i);
  });

  test("ordinary participant invitation API still rejects Champion escalation", () => {
    expect(routes).toContain('"CHAMPION_AUTHORIZATION_REQUIRED"');
  });

  test("Premier reconciliation uses exactly five Nurses with Allison in both separate authorities", () => {
    expect(premier).toContain('organizationName: "Premier Health"');
    expect(premier).toContain('professionalCapacity: 5');
    expect(premier).toContain('clientCapacity: 30');
    expect(premier).toContain('participantRole: "nurse"');
    expect(premier).toContain('participantRole: "nurse",');
    expect(premier).toContain('championEmail: "apate@pwlindy.com"');
    expect(premier).toContain('pilotStartAt: new Date("2026-09-01T00:00:00-05:00")');
    expect(premier).toContain('pilotEndAt: new Date("2026-10-01T00:00:00-05:00")');
    expect(premier).not.toContain("insert(users)");
  });

  test("Premier reconciliation preserves existing identities and creates pending invites only for missing users", () => {
    expect(premier).toContain("resolveEmailIdentityForEmail");
    expect(premier).toContain("createOrganizationalPilotInvitation");
    expect(premier).toContain('state: "pending"');
    expect(premier).not.toMatch(/password|trialStartedAt|trialEndsAt|stripe/i);
  });

  test("pilot commercial access does not imply ProCare or Business administration", () => {
    expect(effectiveAccess).toContain('membership.plan === "organizational_pilot"');
    expect(effectiveAccess).toContain("pilotFullAccess");
    expect(effectiveAccess).toContain("!isOrganizationalPilotBusiness");
    expect(orgAdminMiddleware).toContain('inArray(businessMembers.role, ["owner", "admin"])');
    expect(orgAdminMiddleware).toContain("eq(businessMembers.userId,");
    expect(orgAdminMiddleware).toContain('eq(businessMembers.status, "active")');
    expect(orgAdminMiddleware).not.toContain("pilotFullAccess");
  });
});