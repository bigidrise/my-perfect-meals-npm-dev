import { readFileSync } from "fs";
import en from "../../i18n/locales/en.json";
import es from "../../i18n/locales/es.json";

const read = (path: string) => readFileSync(path, "utf8");

describe("Shared Academy entrances", () => {
  const router = read("client/src/components/Router.tsx");
  const businessEntry = read("client/src/pages/AcademyLandingPage.tsx");
  const academy = read("client/src/pages/academy/AcademyHome.tsx");

  it("preserves both routes and the Business Suite access gate", () => {
    expect(router).toContain(
      '<Route path="/academy" component={AcademyHome} />'
    );
    expect(router).toContain(
      '<Route path="/business-center/academy" component={GatedAcademyLandingPage} />'
    );
    expect(router).toContain(
      '<BusinessSuiteGate><AcademyLandingPage /></BusinessSuiteGate>'
    );
  });

  it("uses one Academy interface rather than two implementations", () => {
    expect(businessEntry).toContain(
      'import AcademyHome from "@/pages/academy/AcademyHome"'
    );
    expect(businessEntry).toContain("<AcademyHome businessEntry />");
    expect(businessEntry).not.toContain("apiRequest");
    expect(businessEntry).not.toContain("One lesson. One source of truth.");
    expect(academy).not.toContain("One lesson. One source of truth.");
  });

  it("retains professional onboarding and contextual return navigation", () => {
    expect(academy).toContain("businessEntry && !isCoreCertified");
    expect(academy).toContain('setLocation("/professional-onboarding-bridge")');
    expect(academy).toContain('setLocation("/business-center/partners")');
    expect(academy).toContain('setLocation("/more")');
    expect(academy).toContain('progression?.summary?.coreComplete');
  });

  it("provides bilingual learning and certification guidance", () => {
    const keys = [
      "intro", "learningMode", "certificationGuide", "affiliateNote",
      "partnerPrograms", "startLearning", "continueLearning"
    ] as const;

    for (const key of keys) {
      expect(en.academyLearningHome[key].trim()).not.toBe("");
      expect(es.academyLearningHome[key].trim()).not.toBe("");
      expect(en.academyLearningHome[key]).not.toBe(es.academyLearningHome[key]);
    }
  });

  it("localizes all nine lessons and three certification phases", () => {
    const english = en.academyLearningHome;
    const spanish = es.academyLearningHome;

    expect(Object.keys(english.lessons)).toHaveLength(9);
    expect(Object.keys(spanish.lessons)).toEqual(Object.keys(english.lessons));
    expect(Object.keys(english.certifications)).toHaveLength(3);
    expect(Object.keys(spanish.certifications)).toEqual(
      Object.keys(english.certifications)
    );
  });
});
