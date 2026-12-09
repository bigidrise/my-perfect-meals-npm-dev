import {
  getProtectedTranslationPolicy,
} from "../../shared/protectedTranslationPolicy";
import {
  getawayProtectedEnglish,
} from "../../shared/getawayProtectedMessages";

describe("Authoritative protected translation policy", () => {
  const keys = [
    "getaway.menu_evidence_notice",
    "getaway.ingredientCaution",
  ] as const;

  test.each(keys)(
    "recognizes exact authoritative evidence notice: %s",
    key => {
      const source = getawayProtectedEnglish[key];
      const policy = getProtectedTranslationPolicy(key, source);

      expect(policy.risk).toBe("evidence");
      expect(policy.sourceText).toBe(source);
    },
  );

  test.each(keys)(
    "requires higher review when source changes: %s",
    key => {
      const source = getawayProtectedEnglish[key] + " Changed.";

      expect(
        getProtectedTranslationPolicy(key, source).risk,
      ).toBe("clinical_boundary");
    },
  );

  test("unknown message retains clinical review requirement", () => {
    expect(
      getProtectedTranslationPolicy(
        "unknown.message",
        "Unknown protected statement.",
      ).risk,
    ).toBe("clinical_boundary");
  });

  test("cannot reuse classification for another message", () => {
    expect(
      getProtectedTranslationPolicy(
        "unknown.message",
        getawayProtectedEnglish["getaway.menu_evidence_notice"],
      ).risk,
    ).toBe("clinical_boundary");
  });

  test.each(["constructor", "__proto__", "toString"])(
    "rejects inherited policy identity: %s",
    key => {
      expect(
        getProtectedTranslationPolicy(key, "Test").risk,
      ).toBe("clinical_boundary");
    },
  );

  test.each([
    "coachbubble.professional_boundary_notice",
    "getaway.glp1FatCeiling",
    "getaway.allergyConflict",
    "getaway.dietaryConflict",
    "getaway.preparationConflict",
    "getaway.alphaGalIngredientEvidence",
    "getaway.pregnancyIngredientEvidence",
    "getaway.pregnancyPause",
    "restaurant.verifiedIngredientsUnavailable",
    "restaurant.menuIngredientsIncomplete",
    "restaurant.alphaGalEvidenceUnavailable",
    "restaurant.glucoseProduceAdvisory",
    "thyroid.hardBlock",
    "thyroid.pseudoscience",
  ] as const)(
    "genuine safety warning or clinical boundary retains clinical review: %s",
    key => {
      expect(
        getProtectedTranslationPolicy(
          key,
          getawayProtectedEnglish[key],
        ).risk,
      ).toBe("clinical_boundary");
    },
  );

  test.each([
    ["getaway.profile_protocol_intro", "informational"],
    ["getawayvenuemeals.profile_evidence_intro", "evidence"],
    ["getawayvenuemeals.menu_ingredient_evidence", "evidence"],
    ["getawayvenuemeals.cuisine_evidence", "evidence"],
    ["getawayvenuemeals.nutrition_evidence_footer", "evidence"],
    ["awayFromHome.disclosure.official", "evidence"],
    ["getawayAvailability.menuCandidates", "evidence"],
    ["getaway.nutritionUnavailable", "informational"],
    ["getaway.rejectedChoices", "informational"],
    ["wholeFood.clearProductPattern", "informational"],
  ] as const)(
    "classifies eligible Getaways disclosure %s as %s",
    (key, expectedRisk) => {
      const source = getawayProtectedEnglish[key];
      const policy = getProtectedTranslationPolicy(key, source);
      expect(policy.risk).toBe(expectedRisk);
      expect(policy.sourceText).toBe(source);
    },
  );
});
