import fs from "node:fs";
import path from "node:path";
import { getPageWalkthrough } from "../walkthrough/pageWalkthroughRegistry";

const read = (file: string) =>
  fs.readFileSync(path.resolve(file), "utf8");

const page = read("client/src/pages/care-team/TrainerCareTeam.tsx");
const sidebar = read("client/src/layout/DesktopLayout.tsx");

describe("Trainer Studio Care Team walkthrough", () => {
  const expected = [
    "studio-workspace-navigation",
    "studio-workspace-switch",
    "studio-care-navigation",
    "studio-pro-portal-navigation",
    "studio-care-explore",
    "studio-care-availability",
    "studio-care-open",
    "studio-care-invite",
  ];

  test("registers the professional walkthrough in the approved order", () => {
    const tour = getPageWalkthrough("/care-team/trainer");
    expect(tour?.steps.map(step => step.id)).toEqual(expected);
  });

  test("does not register the professional tour on consumer Care Team", () => {
    expect(getPageWalkthrough("/care-team")).toBeNull();
  });

  test("all steps point to actual page or sidebar targets", () => {
    const tour = getPageWalkthrough("/care-team/trainer");
    expect(tour).not.toBeNull();

    for (const step of tour!.steps) {
      expect(page + sidebar).toContain(
        `data-walkthrough-target="${step.id}"`
      );
    }
  });

  test.each(["en", "es"])(
    "provides every walkthrough title and description in %s",
    language => {
      const locale = JSON.parse(read(
        `client/src/i18n/locales/${language}.json`
      ));

      const tour = getPageWalkthrough("/care-team/trainer")!;

      for (const step of tour.steps) {
        for (const key of [step.titleKey, step.descriptionKey]) {
          const value = key.split(".").reduce(
            (object, segment) => object?.[segment],
            locale.walkthrough
          );
          expect(typeof value).toBe("string");
          expect(value.trim().length).toBeGreaterThan(0);
        }
      }
    }
  );

  test("uses the centralized page walkthrough without the legacy quick tour", () => {
    expect(page).toContain("<WalkthroughPageButton />");
    expect(page).not.toContain("<QuickTourModal");
    expect(page).not.toContain("<QuickTourButton");
  });
});
