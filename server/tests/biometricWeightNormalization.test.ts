import {
  calculateDailySummaries,
  normalizeWeightToKg,
} from "../services/biometricsService";
import type { BiometricSample } from "../../shared/biometricsSchema";

function sample(
  value: number,
  unit: string,
  time = "2026-12-18T12:00:00Z",
): BiometricSample {
  return {
    id: "synthetic-sample",
    userId: "synthetic-user",
    provider: "test",
    deviceId: null,
    type: "weight",
    value,
    unit,
    startTime: new Date(time),
    endTime: new Date(time),
    sourceRecordId: null,
    createdAt: new Date(time),
  };
}

describe("International biometric weight integrity", () => {
  test.each(["lb", "lbs", "LB"])(
    "normalizes %s to kilograms exactly once",
    (unit) => {
      expect(normalizeWeightToKg(176.3698, unit))
        .toBeCloseTo(80, 3);
    },
  );

  test("preserves original kilogram precision", () => {
    expect(normalizeWeightToKg(80.75, "kg")).toBe(80.75);
  });

  test("equivalent metric and imperial samples produce equivalent summaries", () => {
    const metric = calculateDailySummaries([sample(80, "kg")])
      .get("2026-12-18");
    const imperial = calculateDailySummaries([sample(176.3698, "lb")])
      .get("2026-12-18");

    expect(metric?.weight).toBe(80);
    expect(imperial?.weight).toBeCloseTo(80, 3);
    expect(metric?.weightUnit).toBe("kg");
    expect(imperial?.weightUnit).toBe("kg");
  });

  test("retains newest valid measurement from descending records", () => {
    const result = calculateDailySummaries([
      sample(80, "kg", "2026-12-18T18:00:00Z"),
      sample(190, "lb", "2026-12-18T08:00:00Z"),
    ]).get("2026-12-18");

    expect(result?.weight).toBe(80);
    expect(result?.weightUnit).toBe("kg");
  });

  test.each([
    [80, "unknown"],
    [80, "cm"],
    [-80, "kg"],
    [0, "kg"],
    [NaN, "kg"],
    [Infinity, "lb"],
  ])("rejects invalid weight %s %s", (value, unit) => {
    const result = calculateDailySummaries([
      sample(value, unit),
    ]).get("2026-12-18");

    expect(result?.weight).toBeNull();
    expect(result?.weightUnit).toBeNull();
  });

  test("invalid newest sample does not hide earlier valid weight", () => {
    const result = calculateDailySummaries([
      sample(80, "unknown", "2026-12-18T18:00:00Z"),
      sample(79.5, "kg", "2026-12-18T08:00:00Z"),
    ]).get("2026-12-18");

    expect(result?.weight).toBe(79.5);
  });

  test("normalization does not mutate historical records", () => {
    const original = sample(176.3698, "lb");
    calculateDailySummaries([original]);

    expect(original.value).toBe(176.3698);
    expect(original.unit).toBe("lb");
  });
});
