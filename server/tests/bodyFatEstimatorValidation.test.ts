import { estimateBodyFatHybrid } from "../../shared/bodyFatEstimation";

const valid = {
  weightKg: 85,
  heightCm: 180,
  waistCm: 90,
  age: 40,
  sex: "male" as const,
};

describe("Body fat estimator input validation", () => {
  test("valid inputs produce a finite estimate", () => {
    const result = estimateBodyFatHybrid(valid);
    expect(result).not.toBeNull();
    expect(Number.isFinite(result)).toBe(true);
  });

  for (const field of [
    "weightKg", "heightCm", "waistCm", "age"
  ] as const) {
    test.each([NaN, Infinity, -Infinity, 0, -1])(
      `rejects invalid ${field}: %s`,
      value => {
        expect(
          estimateBodyFatHybrid({ ...valid, [field]: value })
        ).toBeNull();
      }
    );
  }

  test("rejects unsupported sex input", () => {
    expect(
      estimateBodyFatHybrid({ ...valid, sex: "invalid" as any })
    ).toBeNull();
  });
});
