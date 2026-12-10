import { getawayDiningScan } from "../services/getawayDiningAdvice";
import type { ProtocolScanResult } from "../services/protocolEnvelope";
const missing = { term: "ingredients", category: "anti-inflammatory-support",
  reason: "Ingredient details are required to verify optional Anti-Inflammatory support." };
const scan = (violations = [missing], instructionViolations: string[] = []): ProtocolScanResult =>
  ({ passed: false, violations, instructionViolations, message: "Fixture" });

test("only missing optional recipe evidence becomes advisory", () => {
  const result = getawayDiningScan(scan(), true);
  expect(result.scan.passed).toBe(true);
  expect(result.cautions[0]).toContain("Full restaurant ingredients are unverified");
});
test("inactive optional support does not rewrite a rejection", () => {
  expect(getawayDiningScan(scan(), false).scan.passed).toBe(false);
});
test("known optional conflicts remain blocking", () => {
  expect(getawayDiningScan(scan([{ ...missing, reason: "Contains prohibited ingredient" }]), true).scan.passed).toBe(false);
});
test.each(["allergy:milk", "alpha-gal", "pregnancy", "dietary:vegan"])("retains %s alongside missing optional evidence", category => {
  const result = getawayDiningScan(scan([missing, { term: "food", category, reason: "Actual conflict" }]), true);
  expect(result.scan.passed).toBe(false);
  expect(result.scan.violations).toEqual([{ term: "food", category, reason: "Actual conflict" }]);
});
test("preparation conflicts remain blocking", () => {
  expect(getawayDiningScan(scan([missing], ["forbidden preparation"]), true).scan.passed).toBe(false);
});
test("unclassified failures never become approvals", () => {
  expect(getawayDiningScan(scan([]), true).scan.passed).toBe(false);
});

describe("Bilingual Getaway dining cautions", () => {
  test.each(["es", "es-MX", "es-ES"])(
    "resolves verified Spanish ingredient caution while preserving scan parity for %s", language => {
      const english = getawayDiningScan(scan(), true, "en");
      const spanish = getawayDiningScan(scan(), true, language);

      expect(spanish.scan).toEqual(english.scan);
      expect(spanish.cautions).toEqual([
        "No se ha verificado la lista completa de ingredientes del restaurante. Estas son sugerencias prácticas para comer fuera, no una confirmación de que cumplan con el protocolo antiinflamatorio. Pregunta por la preparación, las salsas y las sustituciones.",
      ]);
      expect(english.cautions[0]).toContain(
        "Full restaurant ingredients are unverified"
      );
    }
  );

  test.each([
    "allergy:milk",
    "alpha-gal",
    "pregnancy",
    "dietary:vegan",
  ])("Spanish preserves mandatory restriction: %s", category => {
    const input = scan([
      missing,
      { term: "food", category, reason: "Actual conflict" },
    ]);

    const english = getawayDiningScan(input, true, "en");
    const spanish = getawayDiningScan(input, true, "es");

    expect(spanish.scan).toEqual(english.scan);
    expect(spanish.scan.passed).toBe(false);
    expect(spanish.scan.violations).toHaveLength(1);
  });

  test("Spanish preserves preparation restrictions", () => {
    const result = getawayDiningScan(
      scan([missing], ["forbidden preparation"]),
      true,
      "es"
    );
    expect(result.scan.passed).toBe(false);
  });

  test("Spanish does not waive inactive optional support", () => {
    const result = getawayDiningScan(scan(), false, "es");
    expect(result.scan.passed).toBe(false);
    expect(result.cautions).toEqual([]);
  });
});
