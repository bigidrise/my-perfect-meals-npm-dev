import {
  AUTHENTICATED_BUSINESS_WORKSPACE_ROUTES,
  isInAuthenticatedBusinessWorkspace,
} from "../businessWorkspaceRouting";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

describe("authenticated Business workspace routing", () => {
  it.each(AUTHENTICATED_BUSINESS_WORKSPACE_ROUTES)(
    "uses the Business workspace shell for %s",
    (route) => {
      expect(isInAuthenticatedBusinessWorkspace(route)).toBe(true);
    },
  );

  it.each([
    "/business-center",
    "/business-center/academy",
    "/business-center/partners/manage",
    "/business-center/promotions",
  ])("uses the Business workspace shell for %s", (route) => {
    expect(isInAuthenticatedBusinessWorkspace(route)).toBe(true);
  });

  it.each([
    "/business/start",
    "/business/setup",
    "/business/join",
    "/join/business-offer",
    "/dashboard",
  ])("does not wrap the standalone flow %s", (route) => {
    expect(isInAuthenticatedBusinessWorkspace(route)).toBe(false);
  });

  it("renders dedicated desktop and mobile Business workspace shells", () => {
    const workspaceLayout = fs.readFileSync(
      path.join(root, "client/src/layout/BusinessWorkspaceLayout.tsx"),
      "utf8",
    );
    expect(workspaceLayout).toContain("<BusinessMobileLayout>{children}</BusinessMobileLayout>");
    expect(workspaceLayout).toContain("<BusinessDesktopLayout>{children}</BusinessDesktopLayout>");
    expect(workspaceLayout).not.toContain("return <>{children}</>");
  });

  it("gives the desktop Organization Hub an explicit page title", () => {
    const desktopHeader = fs.readFileSync(
      path.join(root, "client/src/layout/DesktopHeader.tsx"),
      "utf8",
    );
    const translationCatalog = fs.readFileSync(path.join(root, "client/src/i18n/consumerFeatureCopy.ts"), "utf8");
    expect(translationCatalog).toContain('"Organizational Hub": "Centro de la organización"');
    expect(desktopHeader).toContain(
      'if (loc === "/business-organizations") return t("Organizational Hub");',
    );
  });

  it("gives the mobile shell Business navigation, safe areas, and content clearance without owning scroll", () => {
    const mobileLayout = fs.readFileSync(
      path.join(root, "client/src/layout/BusinessMobileLayout.tsx"),
      "utf8",
    );
    expect(mobileLayout).toContain('data-testid="business-mobile-navigation"');
    expect(mobileLayout).toContain('aria-label={t("businessNavigation.navigation")}');
    expect(mobileLayout).toContain(
      '"--business-safe-top": "env(safe-area-inset-top, 0px)"',
    );
    expect(mobileLayout).toContain(
      'paddingTop: "var(--business-safe-top)"',
    );
    expect(mobileLayout).toContain(
      'paddingTop: "calc(var(--business-safe-top) + 3.5rem)"',
    );
    expect(mobileLayout).toContain("var(--safe-bottom)");
    expect(mobileLayout).toContain('paddingBottom: "calc(var(--safe-bottom) + 4.75rem)"');
    expect(mobileLayout).not.toMatch(/overflow-y-(auto|scroll)/);
  });

  it("keeps public enrollment routes outside the shell and consumer bottom nav", () => {
    const router = fs.readFileSync(
      path.join(root, "client/src/components/Router.tsx"),
      "utf8",
    );
    expect(router).toContain('"/business/start"');
    expect(router).toContain('"/business/setup"');
    expect(router).toContain('"/business/join"');
    expect(router).toContain('!location.startsWith("/join/business-offer")');
  });

  it("keeps the Business Dashboard responsive-mode dependency defined", () => {
    const dashboard = fs.readFileSync(
      path.join(root, "client/src/pages/BusinessDashboard.tsx"),
      "utf8",
    );
    expect(dashboard).toContain('import { useIsDesktop } from "@/hooks/useIsDesktop"');
    expect(dashboard).toContain("const isDesktop = useIsDesktop();");
    expect(dashboard).toContain("isDesktop={isDesktop}");
  });
});

describe("Business workspace localization", () => {
  const read = (file: string) =>
    fs.readFileSync(path.join(root, file), "utf8");

  const en = JSON.parse(read("client/src/i18n/locales/en.json"));
  const es = JSON.parse(read("client/src/i18n/locales/es.json"));

  const resolve = (catalog: any, key: string) =>
    key.split(".").reduce((value, part) => value?.[part], catalog);

  it.each(["BusinessDesktopLayout", "BusinessMobileLayout"])(
    "provides English and Spanish navigation translations for %s",
    (layout) => {
      const source = read(`client/src/layout/${layout}.tsx`);
      expect(source).toContain("useTranslation()");
      expect(source).toContain("t(label)");

      const keys = [...source.matchAll(
        /"(businessNavigation|routeTitles|desktopNav)\.[A-Za-z]+"(?=[\s,;)}])/g
      )].map((match) => match[0].slice(1, -1));

      expect(keys.length).toBeGreaterThan(5);

      for (const key of new Set(keys)) {
        expect(typeof resolve(en, key)).toBe("string");
        expect(typeof resolve(es, key)).toBe("string");
        expect(resolve(es, key)).not.toBe(resolve(en, key));
      }
    },
  );

  it("maintains matching Business Navigation translation keys", () => {
    expect(Object.keys(es.businessNavigation).sort()).toEqual(
      Object.keys(en.businessNavigation).sort(),
    );
  });

  it("localizes Business Center navigation and preserves ProCare branding", () => {
    expect(es.businessCenter.title).toBe("Centro Empresarial");
    expect(es.businessCenter.pillars.partners).toBe("Programas de socios");
    expect(es.businessCenter.pillars.promotions).toBe("Promociones");
    expect(es.businessCenter.pillars.academy).toBe("Academia My Perfect Meals");
    expect(es.businessCenter.pillars.procare).toBe("ProCare");
  });
});
