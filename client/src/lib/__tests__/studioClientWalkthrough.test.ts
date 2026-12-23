import fs from "node:fs";
import { getPageWalkthrough } from "../walkthrough/pageWalkthroughRegistry";

const read = (path: string) => fs.readFileSync(path, "utf8");

const cases = [
  {
    route: "/pro/clients/test-client/clinician",
    id: "studio-clinician-client-dashboard",
    page: "client/src/pages/pro/ClinicianClientDashboard.tsx",
    count: 16,
  },
  {
    route: "/pro/clients/test-client/trainer",
    id: "studio-trainer-client-dashboard",
    page: "client/src/pages/pro/TrainerClientDashboard.tsx",
    count: 13,
  },
  {
    route: "/pro/clients",
    id: "studio-trainer-pro-portal",
    page: "client/src/pages/pro/ProClients.tsx",
    count: 7,
  },
  {
    route: "/pro/physician-clients",
    id: "studio-physician-pro-portal",
    page: "client/src/pages/pro/ProClients.tsx",
    count: 7,
  },
];

describe("Studio client walkthroughs", () => {
  test.each(cases)("registers $id", ({ route, id, count, page }) => {
    const tour = getPageWalkthrough(route);
    expect(tour?.id).toBe(id);
    expect(tour?.steps).toHaveLength(count);
    expect(new Set(tour?.steps.map(step => step.id)).size).toBe(count);

    for (const step of tour!.steps) {
      expect(read(page)).toContain(
        `data-walkthrough-target="${step.id}"`
      );
    }
  });

  test.each(["en", "es"])("provides complete %s translations", language => {
    const locale = JSON.parse(
      read(`client/src/i18n/locales/${language}.json`)
    ).walkthrough;

    for (const entry of cases) {
      for (const step of getPageWalkthrough(entry.route)!.steps) {
        for (const key of [step.titleKey, step.descriptionKey]) {
          const value = key.split(".").reduce(
            (obj, part) => obj?.[part],
            locale
          );
          expect(typeof value).toBe("string");
          expect(value.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  test("uses the same dashboard tour for different client IDs", () => {
    expect(getPageWalkthrough("/pro/clients/client-a/trainer"))
      .toEqual(getPageWalkthrough("/pro/clients/client-b/trainer"));
  });

  test("does not attach trainer tour to clinician or builder routes", () => {
    expect(getPageWalkthrough("/pro/clients/client-a/clinician")?.id)
      .toBe("studio-clinician-client-dashboard");
    expect(getPageWalkthrough("/pro/clients/client-a/diabetic-builder"))
      .toBeNull();
  });

  test("preserves section help without the competing legacy page tour", () => {
    const dashboard = read(cases.find(entry => entry.id === "studio-trainer-client-dashboard")!.page);
    expect(dashboard).toContain("<WalkthroughPageButton />");
    expect(dashboard).toContain("SECTION_EXPLAINERS");
    expect(dashboard).not.toContain("quickTour.openTour");
  });
});
