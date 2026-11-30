import {
  formatProductBenefitNumber,
  presentProductNutritionalBenefits,
} from "@/lib/productBenefitPresentation";
import type { ProductNutritionalBenefit } from "@shared/productNutritionalBenefits";

const provenance = (identityKey: string, sourceRecordId: string) => ({
  source: "manufacturer" as const,
  sourceRecordId,
  observedAt: "2026-01-01T00:00:00.000Z",
  identityKey,
  exactVariantMatch: true,
});

function benefit(overrides: Record<string, unknown> = {}): ProductNutritionalBenefit {
  return {
    version: "product-benefit.v1",
    productKey: "candidate-key",
    nutrient: "sodium",
    direction: "lower",
    priority: {
      subjectFingerprint: "resolved-subject",
      guidance: "Lower sodium",
      origins: [{ kind: "protocol", id: "cardiac-support", label: "Cardiac Support protocol" }],
    },
    evidence: {
      factIds: ["candidate-sodium"],
      provenance: [provenance("candidate-key", "label-candidate")],
    },
    comparison: {
      productKey: "reference-key",
      productName: "Reference Sauce",
      factIds: ["reference-sodium"],
      provenance: [provenance("reference-key", "label-reference")],
      basis: "per_100g",
      unit: "mg",
      value: 100,
      referenceValue: 300,
    },
    ...overrides,
  } as ProductNutritionalBenefit;
}

test("calculates deterministic absolute and percentage differences with authorized attribution", () => {
  const [presented] = presentProductNutritionalBenefits([benefit()], "candidate-key");
  expect(presented).toMatchObject({
    amount: 200,
    percentage: 66.7,
    referenceName: "Reference Sauce",
    originLabel: "Cardiac Support protocol",
    labelKey: "Lower sodium",
  });
  expect(formatProductBenefitNumber(66.7, "es-MX")).toBe("66,7");
});

test("limits display to two benefits and suppresses mismatched identities or invalid evidence", () => {
  const mismatched = benefit({
    comparison: {
      ...benefit().comparison,
      provenance: [provenance("different-reference", "foreign-record")],
    },
  });
  const noIdentity = benefit({
    evidence: { factIds: ["candidate-sodium"], provenance: [] },
  });
  const malformed = benefit({
    comparison: { ...benefit().comparison, value: Number.NaN },
  });
  const threeValid = ["sodium", "fiber", "protein"].map((nutrient, index) => benefit({
    nutrient,
    comparison: { ...benefit().comparison, unit: nutrient === "sodium" ? "mg" : "g" },
    evidence: {
      factIds: [`candidate-${index}`],
      provenance: [provenance("candidate-key", `candidate-${index}`)],
    },
  }));

  expect(presentProductNutritionalBenefits(
    [mismatched, noIdentity, malformed, ...threeValid], "candidate-key",
  )).toHaveLength(2);
});

test("suppresses rounded-zero differences and invalid comparisons without converting bases", () => {
  const roundedToZero = benefit({
    comparison: { ...benefit().comparison, value: 99.999, referenceValue: 100 },
  });
  const unequalBasis = benefit({
    comparison: { ...benefit().comparison, basis: "per_serving" },
  });
  const invalidUnit = benefit({
    comparison: { ...benefit().comparison, unit: "g" },
  });
  const oppositeDirection = benefit({
    comparison: { ...benefit().comparison, value: 400, referenceValue: 300 },
  });

  expect(presentProductNutritionalBenefits(
    [roundedToZero, unequalBasis, invalidUnit, oppositeDirection], "candidate-key",
  )).toEqual([]);
});

test("omits the percentage when the reference denominator is zero and uses neutral attribution fallback", () => {
  const item = benefit({
    direction: "higher",
    priority: { subjectFingerprint: "resolved-subject", guidance: "Increase protein" },
    nutrient: "protein",
    comparison: { ...benefit().comparison, unit: "g", value: 2, referenceValue: 0 },
  });
  expect(presentProductNutritionalBenefits([item], "candidate-key")[0]).toMatchObject({
    amount: 2,
    percentage: null,
    originLabel: null,
  });
});
