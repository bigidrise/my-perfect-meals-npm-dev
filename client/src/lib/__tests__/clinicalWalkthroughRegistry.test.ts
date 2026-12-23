import { readFileSync } from "fs";
import * as ts from "typescript";
import { getPageWalkthrough } from "../walkthrough/pageWalkthroughRegistry";
import en from "../../i18n/locales/en.json";
import es from "../../i18n/locales/es.json";

const pages = [
  ["/diabetic-hub", "client/src/pages/physician/DiabeticHub.tsx"],
  ["/glp1-hub", "client/src/pages/physician/GLP1Hub.tsx"],
  ["/performance", "client/src/pages/TrainingNutritionHub.tsx"],
  ["/diabetic/training", "client/src/pages/TrainingNutritionHub.tsx"],
  ["/glp1/training", "client/src/pages/TrainingNutritionHub.tsx"],
  ["/anti-inflammatory/training", "client/src/pages/TrainingNutritionHub.tsx"],
  ["/general-nutrition/training", "client/src/pages/TrainingNutritionHub.tsx"],
  ["/foods-i-enjoy", "client/src/pages/MyPerfectMenu.tsx"],
  ["/my-biometrics", "client/src/pages/my-biometrics.tsx"],
  ["/saved-meals", "client/src/pages/SavedMeals.tsx"],
  ["/more", "client/src/pages/More.tsx"],
  ["/hydration", "client/src/pages/HydrationCenter.tsx"],
  ["/business-center", "client/src/pages/PartnerProgramsHub.tsx"],
  ["/business-center/partners", "client/src/pages/PartnerProgramsHub.tsx"],
  ["/business-center/founding-partner", "client/src/pages/FoundingPartnerProgram.tsx"],
  ["/business-dashboard", "client/src/pages/BusinessDashboard.tsx"],
  ["/business/dashboard", "client/src/pages/BusinessDashboard.tsx"],
] as const;

function lookup(catalog: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) =>
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)[part]
      : undefined, catalog);
}

describe("Clinical, training and menu page walkthroughs", () => {
  it.each(pages)(
    "%s has valid bilingual steps and actual JSX targets",
    (route, filename) => {
      const walkthrough = getPageWalkthrough(route);
      expect(walkthrough).not.toBeNull();

      const targets = new Set<string>();
      const filenames: string[] = [
        filename,
        "client/src/components/ui/HowThisWorksLink.tsx"
      ];

      if (filename.endsWith("PartnerProgramsHub.tsx")) {
        filenames.push(
          "client/src/components/partnerships/PartnershipsLandingView.tsx",
          "client/src/layout/BusinessDesktopLayout.tsx",
          "client/src/layout/BusinessMobileLayout.tsx"
        );
      }

      if (route === "/hydration") {
        filenames.push("client/src/components/HydrationFourDoorPanels.tsx");
      }

      if (route === "/more") {
        filenames.push(
          "client/src/components/StudioAccessCard.tsx",
          "client/src/components/OrganizationAccessCard.tsx"
        );
      }

      if (route === "/saved-meals") {
        filenames.push("client/src/components/SavedMealRow.tsx");
      }

      if (route === "/my-biometrics") {
        filenames.push(
          "client/src/components/biometrics/MacroConsistencyTimeline.tsx",
          "client/src/components/biometrics/ClinicalLabsCard.tsx",
          "client/src/components/biometrics/TherapeuticNutritionCard.tsx"
        );
      }

      for (const file of filenames) {
        const source = ts.createSourceFile(
          file,
          readFileSync(file, "utf8"),
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TSX
        );



        function visit(node: ts.Node) {
          if (ts.isJsxAttributes(node)) {
            const attributes = node.properties.filter(
              (entry): entry is ts.JsxAttribute =>
                ts.isJsxAttribute(entry) &&
                entry.name.getText(source) === "data-walkthrough-target"
            );

            // One spotlight marker per individual JSX element.
            expect(attributes.length).toBeLessThanOrEqual(1);

            for (const attr of attributes) {
              if (attr.initializer && ts.isStringLiteral(attr.initializer)) {
                targets.add(attr.initializer.text);
              }
            }
          }
          ts.forEachChild(node, visit);
        }

        visit(source);

        if (file.endsWith("HydrationFourDoorPanels.tsx")) {
          const text = source.getFullText();
          expect(text).toContain(
            'data-walkthrough-target={walkthroughTarget}'
          );
          const mappedTargets = [
            ...text.matchAll(/walkthroughTarget: "([^"]+)"/g)
          ].map(match => match[1]);

          expect(mappedTargets).toHaveLength(4);
          expect(new Set(mappedTargets).size).toBe(4);

          for (const target of mappedTargets) {
            targets.add(target);
          }
        }

        if (file.endsWith("FoundingPartnerProgram.tsx")) {
          const text = source.getFullText();
          expect(text).toContain(
            'data-walkthrough-target={partner.walkthroughTarget}'
          );
          const mappedTargets = [
            ...text.matchAll(/walkthroughTarget: "([^"]+)"/g)
          ].map(match => match[1]);
          expect(mappedTargets).toHaveLength(3);
          expect(new Set(mappedTargets).size).toBe(3);
          for (const target of mappedTargets) {
            targets.add(target);
          }
        }
      }

      expect(walkthrough!.steps.length).toBeGreaterThan(0);
      expect(walkthrough!.steps[0].id).toBe("how-it-works");
      expect(walkthrough!.steps.filter(s => s.id === "how-it-works")).toHaveLength(1);
      expect(new Set(walkthrough!.steps.map(s => s.id)).size)
        .toBe(walkthrough!.steps.length);

      for (const step of walkthrough!.steps) {
        expect(targets.has(step.id)).toBe(true);

        for (const key of [step.titleKey, step.descriptionKey]) {
          const english = lookup(en.walkthrough, key);
          const spanish = lookup(es.walkthrough, key);

          expect(typeof english).toBe("string");
          expect(typeof spanish).toBe("string");
          expect(String(english).trim()).not.toBe("");
          expect(String(spanish).trim()).not.toBe("");
          expect(spanish).not.toBe(english);
        }
      }
    }
  );

  it("shares walkthrough identities across Business Suite route aliases", () => {
    expect(getPageWalkthrough("/business-center"))
      .toBe(getPageWalkthrough("/business-center/partners"));
    expect(getPageWalkthrough("/business-dashboard"))
      .toBe(getPageWalkthrough("/business/dashboard"));
  });

  it("shares training instructions while retaining distinct page identities", () => {
    const tours = pages
      .filter(([, filename]) => filename.endsWith("TrainingNutritionHub.tsx"))
      .map(([route]) => getPageWalkthrough(route)!);

    expect(new Set(tours.map(tour => tour.id)).size).toBe(tours.length);

    for (const tour of tours) {
      expect(tour.steps).toEqual(tours[0].steps);
    }
  });
});

describe("Partner & Revenue Center walkthroughs", () => {
  const route = "/business-center/affiliate/dashboard";
  const variants = [
    "personal-setup",
    "organization-setup",
    "personal-active",
    "organization-active",
  ] as const;

  const source = readFileSync(
    "client/src/pages/AffiliateDashboard.tsx",
    "utf8"
  );

  it.each(variants)("%s has valid bilingual walkthrough targets", variant => {
    const tour = getPageWalkthrough(route, variant);

    expect(tour).not.toBeNull();
    expect(tour!.id).toBe(`partner-revenue-${variant}`);
    expect(tour!.steps.length).toBeGreaterThan(0);
    expect(new Set(tour!.steps.map(step => step.id)).size)
      .toBe(tour!.steps.length);

    for (const step of tour!.steps) {
      expect(source).toContain(`data-walkthrough-target="${step.id}"`);

      for (const key of [step.titleKey, step.descriptionKey]) {
        expect(typeof lookup(en.walkthrough, key)).toBe("string");
        expect(typeof lookup(es.walkthrough, key)).toBe("string");
        expect(lookup(en.walkthrough, key)).not.toBe(
          lookup(es.walkthrough, key)
        );
      }
    }
  });

  it("tracks setup and active tours independently for each account scope", () => {
    const tours = variants.map(variant => getPageWalkthrough(route, variant)!);

    expect(new Set(tours.map(tour => tour.id)).size).toBe(4);

    for (const [index, tour] of tours.entries()) {
      const targets = tour.steps.map(step => step.id);

      if (variants[index].endsWith("-setup")) {
        expect(targets).toContain("revenue-get-started");
        expect(targets).toContain("revenue-setup");
        expect(targets).not.toContain("revenue-payouts");
      } else {
        expect(targets).toContain("revenue-payouts");
        expect(targets).toContain("revenue-referral");
        expect(targets).not.toContain("revenue-setup");
      }

      expect(targets.includes("revenue-offers"))
        .toBe(variants[index] === "organization-active");
    }
  });

  it("waits for the loaded account stage before offering a tour", () => {
    expect(getPageWalkthrough(route)).toBeNull();
    expect(getPageWalkthrough(route, "invalid")).toBeNull();
    expect(source).toContain("data-partner-revenue-tour={revenueTourVariant}");
    expect(source).toContain("data-walkthrough-target={walkthroughTarget}");
    expect(source).toContain("<WalkthroughPageButton />");
  });
});
