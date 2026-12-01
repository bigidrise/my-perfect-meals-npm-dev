import { catalogAssessmentPresentation } from "../catalogAssessmentPresentation";

const matched = {
  evidenceStatus: "eligible",
  recommendationStatus: "profile_matched_pick",
};

describe("catalog assessment presentation", () => {
  test("supported profile match retains current-label caution", () => {
    expect(catalogAssessmentPresentation(matched)).toEqual({
      label: "Profile-Matched Pick · check current label",
      matched: true,
    });
  });

  test("unverified brand evidence prevents an endorsed match", () => {
    expect(catalogAssessmentPresentation(matched, false)).toEqual({
      label: "Check Current Label",
      matched: false,
    });
  });

  test.each(["needs_verification", "unknown", undefined])(
    "ineligible or missing evidence cannot support a match: %s",
    evidenceStatus => {
      expect(catalogAssessmentPresentation({
        ...matched, evidenceStatus,
      })).toEqual({
        label: "Check Current Label",
        matched: false,
      });
    },
  );

  test.each(["review", "unknown", undefined])(
    "missing or unsupported recommendation cannot support a match: %s",
    recommendationStatus => {
      expect(catalogAssessmentPresentation({
        ...matched, recommendationStatus,
      })).toEqual({
        label: "Check Current Label",
        matched: false,
      });
    },
  );

  test("profile review overrides a previous match", () => {
    expect(catalogAssessmentPresentation({
      ...matched, needsProfileReview: true,
    })).toEqual({
      label: "Needs profile review",
      matched: false,
    });
  });

  test("unresolved product policy overrides a previous match", () => {
    expect(catalogAssessmentPresentation({
      ...matched, policyUnresolved: true,
    })).toEqual({
      label: "Profile-guided option · product rule not cleared",
      matched: false,
    });
  });

  test("profile review takes precedence when both warnings apply", () => {
    expect(catalogAssessmentPresentation({
      ...matched,
      needsProfileReview: true,
      policyUnresolved: true,
    })).toEqual({
      label: "Needs profile review",
      matched: false,
    });
  });

  test("empty assessment defaults to label verification", () => {
    expect(catalogAssessmentPresentation({})).toEqual({
      label: "Check Current Label",
      matched: false,
    });
  });

  test("assessment presentation does not mutate product evidence", () => {
    const product = Object.freeze({
      ...matched, needsProfileReview: true,
    });
    catalogAssessmentPresentation(product);
    expect(product).toEqual({
      ...matched, needsProfileReview: true,
    });
  });
});
