import fs from "fs";
import path from "path";
import {
  disableOrganizationQuickStartAutoOpen,
  clearOrganizationQuickStartJourney,
  readOrganizationQuickStartJourney,
  shouldAutoOpenOrganizationQuickStart,
  startOrganizationQuickStartJourney,
} from "../../client/src/hooks/useOrganizationQuickStart";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("Organization Quick Start guide contract", () => {
  const hub = read("client/src/pages/OrganizationHub.tsx");
  const modal = read("client/src/components/business/OrganizationQuickStartModal.tsx");
  const english = JSON.parse(read("client/src/i18n/locales/en.json"));
  const spanish = JSON.parse(read("client/src/i18n/locales/es.json"));
  const guideCopy = JSON.stringify(english.organizationQuickStart);
  const hook = read("client/src/hooks/useOrganizationQuickStart.ts");
  const returnControl = read("client/src/components/business/OrganizationQuickStartReturn.tsx");
  const router = read("client/src/components/Router.tsx");

  test("Organization Hub and Quick Start have complete bilingual catalogs", () => {
    function flatten(value: Record<string, any>, prefix = ""): Record<string, string> {
      return Object.fromEntries(
        Object.entries(value).flatMap(([key, item]) => {
          const name = prefix ? `${prefix}.${key}` : key;
          return typeof item === "object" && item !== null
            ? Object.entries(flatten(item, name))
            : [[name, item]];
        })
      );
    }

    for (const section of ["organizationHub", "organizationQuickStart"]) {
      const en = flatten(english[section]);
      const es = flatten(spanish[section]);

      expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());

      for (const key of Object.keys(en)) {
        expect(typeof es[key]).toBe("string");
        expect(es[key].trim().length).toBeGreaterThan(0);
        expect(es[key].match(/\\{\\{.*?\\}\\}/g) ?? [])
          .toEqual(en[key].match(/\\{\\{.*?\\}\\}/g) ?? []);

        if (key !== "roles.coach") {
          expect(es[key]).not.toBe(en[key]);
        }
      }
    }

    expect(Object.keys(english.organizationQuickStart.steps)).toHaveLength(7);
    expect(Object.keys(spanish.organizationQuickStart.steps)).toHaveLength(7);

    for (const role of [
      "owner", "admin", "billing_admin", "member",
      "coach", "trainer", "physician", "nurse", "staff", "unknown",
    ]) {
      expect(english.organizationHub.roles[role]).toBeTruthy();
      expect(spanish.organizationHub.roles[role]).toBeTruthy();
    }
  });

  test("Quick Start renders translated content while preserving stable keys", () => {
    expect(modal).toContain('title={tr("title")}');
    expect(modal).toContain('{tr(step.title)}');
    expect(modal).toContain('{tr(step.description)}');
    expect(modal).toContain('{tr(step.action)}');
    expect(modal).toContain('key={step.title}');
    expect(modal).toContain('tr("disableAutoOpen")');
    expect(modal).toContain('tr("closeGuide")');
    expect(modal).toContain('tr("continueHere")');
    expect(modal).toContain('tr("step", { number: index + 1 })');
    expect(hub).toContain('organizationQuickStart.title');
    expect(hub).toContain('organizationQuickStart.openLabel');
    expect(hub).toContain('tr("location", { count: organization.locations.length })');

    for (const [stepKey, step] of Object.entries(english.organizationQuickStart.steps)) {
      for (const field of Object.keys(step as object)) {
        expect(modal).toContain(`steps.${stepKey}.${field}`);
      }
    }
  });

  function memoryStorage() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
  }

  test("every hub entry auto-opens until that user disables automatic opening", () => {
    const persistent = memoryStorage();
    expect(shouldAutoOpenOrganizationQuickStart("user-a", persistent)).toBe(true);
    expect(shouldAutoOpenOrganizationQuickStart("user-a", persistent)).toBe(true);
    expect(shouldAutoOpenOrganizationQuickStart("user-b", persistent)).toBe(true);
  });

  test("disabling future automatic opening affects only that user", () => {
    const persistent = memoryStorage();
    const nextSession = memoryStorage();
    disableOrganizationQuickStartAutoOpen("user-a", persistent);
    expect(shouldAutoOpenOrganizationQuickStart("user-a", persistent)).toBe(false);
    expect(shouldAutoOpenOrganizationQuickStart("user-b", persistent)).toBe(true);
    expect(hook).toContain("ORGANIZATION_QUICK_START_VERSION");
    expect(hook).toContain("organizationQuickStart.v${ORGANIZATION_QUICK_START_VERSION}::${userId}");
    expect(hub).toContain("useOrganizationQuickStart(user?.id)");
  });

  test("automatic opening can be disabled while manual reopening remains visible", () => {
    expect(hook).toContain("disableOrganizationQuickStartAutoOpen(userId, localStorage)");
    expect(hub).toContain('data-testid="organization-quick-start-open"');
    expect(hub).toContain("onClick={() => quickStart.open()}");
    expect(hub).not.toContain("onClick={quickStart.open}");
    expect(modal).toContain('data-testid="organization-quick-start-disable-auto"');
    expect(guideCopy).toContain("Don't open automatically again");
  });

  test("opening or closing the guide cannot mutate organization state or pilot timing", () => {
    expect(hook).not.toContain("fetch(");
    expect(modal).not.toContain("fetch(");
    expect(modal).not.toContain("/api/");
    expect(guideCopy).toContain("never starts, restarts, or extends the pilot");
  });

  test("content reflects personal Academy and organization-owned Partner & Revenue", () => {
    expect(guideCopy).toContain("Academy teaches each person");
    expect(guideCopy).toContain("It does not activate Partner & Revenue");
    expect(guideCopy).toContain("Partner & Revenue belongs to the organization");
    expect(guideCopy).toContain("exact existing Rewardful affiliate ID");
    expect(guideCopy).toContain("organization's own business contact information");
  });

  test("contractor, staff, client, referral, and Studio relationships stay distinct", () => {
    expect(guideCopy).toContain("Internal staff work for the organization");
    expect(guideCopy).toContain("External delegated contractors can administer it without owning it");
    expect(guideCopy).toContain("Clients and customers remain separate");
    expect(guideCopy).toContain("referrals do not automatically become Studio clients");
  });

  test("only registered current destinations are linked", () => {
    for (const route of [
      "/business-dashboard",
      "/business-center/academy",
      "/business-center/affiliate/dashboard",
      "/care-team",
    ]) {
      expect(modal).toContain(`route: "${route}"`);
    }
  });

  test("journey context survives refresh and is isolated by user and organization", () => {
    const session = memoryStorage();
    startOrganizationQuickStartJourney(session, {
      userId: "user-a",
      organizationId: "organization-a",
      originStep: 1,
      continuationStep: 2,
      destinationPath: "/business-dashboard",
    }, 1_000);

    expect(readOrganizationQuickStartJourney(
      session,
      "user-a",
      "organization-a",
      "/business-dashboard",
      2_000,
    )?.continuationStep).toBe(2);
    expect(readOrganizationQuickStartJourney(session, "user-b", "organization-a", undefined, 2_000)).toBeNull();
    expect(readOrganizationQuickStartJourney(session, "user-a", "organization-b", undefined, 2_000)).toBeNull();
    expect(readOrganizationQuickStartJourney(
      session,
      "user-a",
      "organization-a",
      "/business-center/academy",
      2_000,
    )).toBeNull();
  });

  test("stopping the guide clears journey context without marking work complete", () => {
    const session = memoryStorage();
    const journey = startOrganizationQuickStartJourney(session, {
      userId: "user-a",
      organizationId: "organization-a",
      originStep: 2,
      continuationStep: 3,
      destinationPath: "/business-center/academy",
    }, 1_000);
    expect(journey).not.toHaveProperty("completedSteps");
    expect(journey).not.toHaveProperty("role");
    expect(journey).not.toHaveProperty("authorized");
    clearOrganizationQuickStartJourney(session, "user-a", "organization-a");
    expect(readOrganizationQuickStartJourney(session, "user-a", "organization-a")).toBeNull();
  });

  test("temporary return control requires journey marker and active organization match", () => {
    expect(router).toContain("<OrganizationQuickStartReturn />");
    expect(returnControl).toContain('params.get("organizationQuickStart")');
    expect(returnControl).toContain('fetch("/api/business/workspace/active"');
    expect(returnControl).toContain("activeOrganizationId === markedOrganizationId");
    expect(returnControl).toContain('data-testid="organization-quick-start-return"');
    expect(returnControl).toContain("Return to Organization Quick Start");
  });

  test("return reopens at the continuation step and explicit close clears the journey", () => {
    expect(hub).toContain('params.get("organizationQuickStartReturn")');
    expect(hub).toContain("quickStart.open(journey.continuationStep)");
    expect(hub).toContain("clearOrganizationQuickStartJourney(sessionStorage");
    expect(modal).toContain("continuationStep: Math.min(originStep + 1");
    expect(guideCopy).toContain("Continue here");
  });
});