import { buildBiometricSeries } from "@/lib/biometricsCalendar";
import { formatISOInTZ } from "@/utils/midnight";

describe("International biometrics calendar", () => {
  const instant = new Date("2026-12-19T01:27:00Z");
  const indiaToday = formatISOInTZ(instant, "Asia/Kolkata");

  test("India advances independently of the Texas device", () => {
    expect(indiaToday).toBe("2026-12-19");
    expect(formatISOInTZ(instant, "America/Chicago"))
      .toBe("2026-12-18");
  });

  test.each([7, 30, 90, 180, 365])(
    "%i-day graph ends on the account calendar day",
    days => {
      const series = buildBiometricSeries([], indiaToday, days, 1);
      expect(series).toHaveLength(days);
      expect(series[days - 1].date).toBe("2026-12-19");
      expect(series.every(row => row.metricAvg === null)).toBe(true);
    }
  );

  test("missing measurements never become zero", () => {
    const series = buildBiometricSeries([
      { date: "2026-12-17", value: 160 },
      { date: "2026-12-19", value: 162 },
    ], indiaToday, 3, 0);

    expect(series).toEqual([
      { date: "2026-12-17", metricAvg: 160 },
      { date: "2026-12-18", metricAvg: null },
      { date: "2026-12-19", metricAvg: 162 },
    ]);
  });

  test("existing daily averaging precision is preserved", () => {
    const history = [
      { date: "2026-12-19", value: 160.2 },
      { date: "2026-12-19", value: 161.2 },
    ];
    expect(buildBiometricSeries(history, indiaToday, 1, 0)[0].metricAvg)
      .toBe(161);
    expect(buildBiometricSeries(history, indiaToday, 1, 1)[0].metricAvg)
      .toBe(160.7);
  });

  test("historical calendar dates do not shift", () => {
    const history = Object.freeze([
      Object.freeze({ date: "2026-12-18T12:00:00Z", value: 160 }),
    ]);
    expect(buildBiometricSeries(history, indiaToday, 2, 0))
      .toEqual([
        { date: "2026-12-18", metricAvg: 160 },
        { date: "2026-12-19", metricAvg: null },
      ]);
  });

  test("leap-day calendar continuity is preserved", () => {
    expect(buildBiometricSeries([], "2028-03-01", 3, 1)
      .map(row => row.date))
      .toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });
});

describe("Biometrics measurement precision", () => {
  test.each([75, 75.25, 72.65, 96.125])(
    "preserves %s kg through conversion and graph calculation",
    kg => {
      const lbs = kg / 0.45359237;
      const series = buildBiometricSeries(
        [{ date: "2026-12-19", value: lbs }],
        "2026-12-19", 1, null
      );
      expect(series[0].metricAvg).toBe(lbs);
      expect(series[0].metricAvg! * 0.45359237)
        .toBeCloseTo(kg, 10);
    }
  );

  test("preserves fractional imperial weight", () => {
    const series = buildBiometricSeries(
      [{ date: "2026-12-19", value: 165.75 }],
      "2026-12-19", 1, null
    );
    expect(series[0].metricAvg).toBe(165.75);
  });

  test("preserves unrounded daily averages", () => {
    const series = buildBiometricSeries([
      { date: "2026-12-19", value: 165.25 },
      { date: "2026-12-19", value: 165.50 },
    ], "2026-12-19", 1, null);
    expect(series[0].metricAvg).toBe(165.375);
  });
});
