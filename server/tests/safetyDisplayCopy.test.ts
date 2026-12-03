import type { SafetyAssessment } from "../services/safetyProfileService";
import { safetyDisplayCopy } from "../utils/safetyDisplayCopy";
import { SPANISH_DISH_WARNINGS } from "../utils/safetyDishWarnings";
import {
  getSpanishAllergenDisplay,
  getSpanishDietDisplay,
} from "../utils/safetyDisplayLabels";

function assessment(
  overrides: Partial<SafetyAssessment> = {}
): SafetyAssessment {
  return {
    result: "SAFE",
    blockedTerms: [],
    blockedCategories: [],
    ambiguousTerms: [],
    message: "Original English message",
    suggestion: "Original suggestion",
    recommendedAlternative: "Original alternative",
    ...overrides,
  };
}

describe("Safety display localization", () => {
  it("preserves English display copy", () => {
    const input = assessment({
      result: "BLOCKED",
      blockedTerms: ["peanuts"],
      blockedCategories: ["peanuts"],
    });

    expect(safetyDisplayCopy(input, "en")).toEqual({
      message: input.message,
      suggestion: input.suggestion,
      recommendedAlternative: input.recommendedAlternative,
    });
  });

  it("translates blocked allergy warnings without changing enforcement", () => {
    const input = assessment({
      result: "BLOCKED",
      blockedTerms: ["peanuts"],
      blockedCategories: ["peanuts"],
      reasonCode: "allergy:peanuts",
      enforcementLevel: "hard_block",
      overrideAllowed: false,
    });

    const before = JSON.stringify(input);
    const display = safetyDisplayCopy(input, "es");

    expect(display.message).toContain("Alerta de seguridad");
    expect(display.message).toContain("Cacahuetes");
    expect(display.message).toContain("no se puede generar");
    expect(display.suggestion).toBe(input.suggestion);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("contains all 25 existing dish warning identifiers", () => {
    expect(Object.keys(SPANISH_DISH_WARNINGS).sort()).toEqual([
      "jambalaya", "paella", "seafood", "stir fry",
      "thai", "pad thai", "fried rice", "curry",
      "massaman", "satay", "noodles", "ramen",
      "sushi", "gumbo", "bisque", "chowder",
      "ceviche", "tempura", "dan dan", "kung pao",
      "laksa", "pho", "baklava", "tiramisu",
      "cheesecake",
    ].sort());
  });

  it.each(Object.entries(SPANISH_DISH_WARNINGS))(
    "localizes the ambiguous dish warning for %s",
    (dish, warning) => {
      const input = assessment({
        result: "AMBIGUOUS",
        ambiguousTerms: [dish.toUpperCase()],
      });

      const display = safetyDisplayCopy(input, "es");

      expect(display.message).toContain("Advertencia:");
      expect(display.message).toContain(warning);
      expect(display.message).toContain("perfil de alergias");
      expect(display.suggestion).toBe(input.suggestion);
      expect(input.result).toBe("AMBIGUOUS");
    }
  );

  it("preserves unknown dish warnings", () => {
    const input = assessment({
      result: "AMBIGUOUS",
      ambiguousTerms: ["unknown custom dish"],
    });

    expect(safetyDisplayCopy(input, "es").message)
      .toBe(input.message);
  });

  it("localizes saved food avoidance advisories", () => {
    const input = assessment({
      result: "ADVISORY",
      reasonCode: "avoidance:garlic",
      requestedFood: "garlic",
      overrideAllowed: true,
    });

    const display = safetyDisplayCopy(input, "es");

    expect(display.message).toContain("deseas evitar");
    expect(display.message).toContain("Ajo");
    expect(display.suggestion).toContain("continúa");
    expect(input.reasonCode).toBe("avoidance:garlic");
  });

  it("localizes dietary identity advisories", () => {
    const input = assessment({
      result: "ADVISORY",
      reasonCode: "dietary_identity:vegan",
      requestedFood: "steak",
      overrideAllowed: true,
    });

    const display = safetyDisplayCopy(input, "es");

    expect(display.message).toContain("Vegana");
    expect(display.message).toContain("steak");
    expect(input.reasonCode).toBe("dietary_identity:vegan");
  });

  it("localizes dietary adaptation using the canonical diet", () => {
    const input = assessment({
      result: "DIET_ADAPT",
      diet: "keto",
    });

    const display = safetyDisplayCopy(input, "es");

    expect(display.message).toContain("Cetogénica");
    expect(display.suggestion).toContain("compatible");
    expect(input.diet).toBe("keto");
  });

  it("preserves unrecognized safety assessments", () => {
    const input = assessment();

    expect(safetyDisplayCopy(input, "es").message)
      .toBe(input.message);
  });

  it.each([
    ["shellfish", "Mariscos"],
    ["milk", "Leche"],
    ["lactose_intolerance", "Intolerancia a la lactosa"],
    ["soybeans", "Soja"],
    ["garlic", "Ajo"],
    ["unknown ingredient", "unknown ingredient"],
  ])("displays allergen %s as %s", (input, expected) => {
    expect(getSpanishAllergenDisplay(input)).toBe(expected);
  });

  it.each([
    ["vegan", "Vegana"],
    ["keto", "Cetogénica"],
    ["pescatarian", "Pescetariana"],
    ["unknown diet", "unknown diet"],
  ])("displays diet %s as %s", (input, expected) => {
    expect(getSpanishDietDisplay(input)).toBe(expected);
  });
});
