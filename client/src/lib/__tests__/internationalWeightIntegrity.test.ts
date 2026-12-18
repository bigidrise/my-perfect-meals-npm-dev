import fs from "fs";
import path from "path";
import { parseWeightToLbs } from "@shared/units";

const read = (file: string) =>
  fs.readFileSync(path.resolve(process.cwd(), file), "utf8");

const calculator = read("client/src/pages/MacroCalculator.tsx");
const biometrics = read("client/src/pages/my-biometrics.tsx");
const routes = read("server/routes/biometricsRoutes.ts");
const demo = read("client/src/demo-studio/adapter.ts");

describe("International weight pathway contracts", () => {
  test("guided calculator submits the active weight and matching unit", () => {
    expect(calculator).toContain(
      'const weightValue = units === "imperial" ? weightLbs : weightKg;'
    );
    expect(calculator).toContain(
      'body: JSON.stringify({ value: weightValue, unit: units === "imperial" ? "lb" : "kg", localDate: today })'
    );
  });

  test("standard calculator submits the active weight and matching unit", () => {
    expect(calculator).toMatch(
      /const weight\s*=\s*units === "imperial" \? weightLbs : weightKg;/
    );
    expect(calculator).toMatch(
      /value: weight,\s*unit: units === "imperial" \? "lb" : "kg",\s*localDate,/
    );
  });

  test("guided weight synchronization uses authenticated local-date submission", () => {
    expect(calculator).toMatch(
      /const today = new Date\(\)\.toLocaleDateString\("en-CA"\);\s*const res = await fetch\(apiUrl\("\/api\/biometrics\/weight"\), \{\s*method: "POST",\s*credentials: "include",/
    );
  });

  test("biometrics comparison respects the saved prescription unit", () => {
    expect(biometrics).toContain(
      'const baseline = settings.units === "metric"'
    );
    expect(biometrics).toContain(
      'parseWeightToLbs(String(settings.weightKg ?? ""), "metric")'
    );
    expect(biometrics).toContain(
      'parseWeightToLbs(String(settings.weightLbs ?? ""), "imperial")'
    );
  });

  test.each([
    ["80", "176.36995"],
    ["70.5", "155.42602"],
    ["100", "220.46244"],
  ])("equivalent weights %s kg and %s lb remain equivalent", (kg, lb) => {
    expect(parseWeightToLbs(kg, "metric"))
      .toBeCloseTo(parseWeightToLbs(lb, "imperial")!, 2);
  });

  test("metric comparison preserves the existing three-pound threshold", () => {
    const baseline = parseWeightToLbs("80", "metric")!;
    const smallChange = parseWeightToLbs("80.5", "metric")!;
    const largerChange = parseWeightToLbs("82", "metric")!;

    expect(Math.round(Math.abs(smallChange - baseline))).toBeLessThan(3);
    expect(Math.round(Math.abs(largerChange - baseline))).toBeGreaterThanOrEqual(3);
  });

  test("latest biometric API explicitly normalizes weight", () => {
    expect(routes).toContain(
      "normalizeWeightToKg(latestWeight[0].value, latestWeight[0].unit)"
    );
    expect(routes).toContain("weightUnit: latestWeight[0]");
  });

  test("summary API exposes the normalized weight unit", () => {
    expect(routes).toContain("weightUnit: todayData?.weightUnit ?? null");
  });

  test("demo response exposes the same canonical weight unit", () => {
    expect(demo).toContain(
      'weightUnit: user().weight ? "kg" : null'
    );
  });
});
