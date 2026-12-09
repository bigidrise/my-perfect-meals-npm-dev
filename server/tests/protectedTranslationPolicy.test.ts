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

  test("unclassified GLP-1 warning retains clinical review", () => {
    expect(
      getProtectedTranslationPolicy(
        "getaway.glp1FatCeiling",
        getawayProtectedEnglish["getaway.glp1FatCeiling"],
      ).risk,
    ).toBe("clinical_boundary");
  });
});
