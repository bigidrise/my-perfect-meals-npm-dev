import {
  formatProductBenefitNumber,
  presentProductNutritionalBenefits,
  presentProductNutritionalObservations,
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
  expect(formatProductBenefitNumber(66.7, "es-MX")).toBe("66.7");
  expect(formatProductBenefitNumber(66.7, "es-ES")).toBe("66,7");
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

function observation(overrides: Record<string, unknown> = {}): import("@shared/productNutritionalBenefits").ProductNutritionalObservation {
  return {
    version: "product-observation.v1",
    productKey: "candidate-key",
    nutrient: "sodium",
    direction: "lower",
    priority: benefit().priority,
    evidence: benefit().evidence,
    measurement: { basis: "per_100g", unit: "mg", value: 100 },
    ...overrides,
  } as import("@shared/productNutritionalBenefits").ProductNutritionalObservation;
}

test("presents individual measurements without comparative claims", () => {
  const item = observation();
  expect(presentProductNutritionalObservations([item], "candidate-key")).toEqual([
    { observation: item, originLabel: "Cardiac Support protocol" },
  ]);
});

test("suppresses observations already represented by valid benefits", () => {
  expect(presentProductNutritionalObservations(
    [observation()], "candidate-key", [benefit()],
  )).toEqual([]);
});

test("invalid comparative evidence does not suppress a valid observation", () => {
  expect(presentProductNutritionalObservations(
    [observation()], "candidate-key", [benefit({ evidence: {} })],
  )).toHaveLength(1);
});

test("rejects observations with mismatched identity or unsupported provenance", () => {
  expect(presentProductNutritionalObservations([
    observation({ productKey: "different-product" }),
    observation({ evidence: { factIds: [], provenance: [] } }),
    observation({ evidence: {
      factIds: ["foreign-fact"],
      provenance: [provenance("different-product", "foreign-record")],
    } }),
  ], "candidate-key")).toEqual([]);
});

test("rejects invalid measurement values, units and bases", () => {
  expect(presentProductNutritionalObservations([
    observation({ measurement: { basis: "per_100g", unit: "mg", value: -1 } }),
    observation({ measurement: { basis: "per_100g", unit: "mg", value: NaN } }),
    observation({ measurement: { basis: "per_100g", unit: "g", value: 100 } }),
    observation({ measurement: { basis: "per_serving", unit: "mg", value: 100 } }),
  ], "candidate-key")).toEqual([]);
});

test("suppresses duplicate observations of the same nutrient", () => {
  expect(presentProductNutritionalObservations(
    [observation(), observation()], "candidate-key",
  )).toHaveLength(1);
});

test("rejects null and malformed comparative benefit entries", () => {
  expect(presentProductNutritionalBenefits(
    [null, undefined, {}, 42, "invalid"] as any, "candidate-key",
  )).toEqual([]);
});

test("rejects non-array comparative benefit payloads", () => {
  for (const payload of [null, {}, 42, "invalid"]) {
    expect(presentProductNutritionalBenefits(
      payload as any, "candidate-key",
    )).toEqual([]);
  }
});

test("rejects malformed subject fingerprints", () => {
  for (const fingerprint of [null, 42, {}, "", " "]) {
    expect(presentProductNutritionalBenefits([
      benefit({
        priority: { ...benefit().priority, subjectFingerprint: fingerprint },
      }),
    ], "candidate-key")).toEqual([]);
  }
});

test("rejects malformed comparison names and identifiers", () => {
  for (const value of [null, 42, {}, "", " "]) {
    expect(presentProductNutritionalBenefits([
      benefit({ comparison: { ...benefit().comparison, productName: value } }),
      benefit({ comparison: { ...benefit().comparison, productKey: value } }),
    ], "candidate-key")).toEqual([]);
  }
});

test("rejects unsupported and inherited nutrient identifiers", () => {
  expect(presentProductNutritionalBenefits(
    ["unknown", "constructor", "__proto__", "toString"].map(nutrient =>
      benefit({ nutrient }),
    ), "candidate-key",
  )).toEqual([]);
});

test("uses neutral attribution when comparative origins are malformed", () => {
  for (const origins of [{}, 42, "invalid", [null, {}, 42]]) {
    const result = presentProductNutritionalBenefits([
      benefit({ priority: { ...benefit().priority, origins } }),
    ], "candidate-key");
    expect(result).toHaveLength(1);
    expect(result[0].originLabel).toBeNull();
  }
});

test("preserves valid observations despite malformed comparative payloads", () => {
  for (const payload of [null, {}, "invalid", [null, {}, 42]]) {
    expect(presentProductNutritionalObservations(
      [observation()], "candidate-key", payload as any,
    )).toHaveLength(1);
  }
});

test("rejects malformed product identifiers across both presentation paths", () => {
  for (const key of [null, 42, {}, "", " "]) {
    expect(presentProductNutritionalBenefits([benefit()], key as any)).toEqual([]);
    expect(presentProductNutritionalObservations([observation()], key as any)).toEqual([]);
  }
});

test("rejects malformed nutrient objects across both presentation paths", () => {
  for (const nutrient of [null, 42, {}, [], { toString: null }]) {
    expect(presentProductNutritionalBenefits(
      [benefit({ nutrient })], "candidate-key",
    )).toEqual([]);
    expect(presentProductNutritionalObservations(
      [observation({ nutrient })], "candidate-key",
    )).toEqual([]);
  }
});

test("rejects comparisons below the shared significance thresholds", () => {
  const insignificant = [
    benefit({
      comparison: { ...benefit().comparison, value: 99.5, referenceValue: 100 },
    }),
    benefit({
      comparison: { ...benefit().comparison, value: 95, referenceValue: 100 },
    }),
  ];
  expect(presentProductNutritionalBenefits(
    insignificant, "candidate-key",
  )).toEqual([]);
});

test("accepts comparisons meeting the shared significance boundary", () => {
  expect(presentProductNutritionalBenefits([
    benefit({
      comparison: { ...benefit().comparison, value: 90, referenceValue: 100 },
    }),
  ], "candidate-key")).toHaveLength(1);
});

test("duplicate comparative benefits do not consume additional nutrient slots", () => {
  const protein = benefit({
    nutrient: "protein",
    direction: "higher",
    comparison: {
      ...benefit().comparison, unit: "g", value: 10, referenceValue: 5,
    },
  });
  const result = presentProductNutritionalBenefits(
    [benefit(), benefit(), protein], "candidate-key",
  );
  expect(result).toHaveLength(2);
  expect(result.map(item => item.labelKey)).toEqual([
    "Lower sodium", "Higher protein",
  ]);
});

test("insignificant comparative benefits do not suppress valid observations", () => {
  const insignificant = benefit({
    comparison: { ...benefit().comparison, value: 95, referenceValue: 100 },
  });
  expect(presentProductNutritionalObservations(
    [observation()], "candidate-key", [insignificant],
  )).toHaveLength(1);
});

test("product benefit measurements share the catalog precision standard", () => {
  expect(formatProductBenefitNumber(12.5)).toBe("12.5");
  expect(formatProductBenefitNumber(2.0833333333333)).toBe("2.1");
  expect(formatProductBenefitNumber(4.1666666666667)).toBe("4.2");
  expect(formatProductBenefitNumber(0.004)).toBe("0.004");
  expect(formatProductBenefitNumber(0)).toBe("0");
});
