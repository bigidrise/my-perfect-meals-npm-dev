import { parseQuantity } from "../quantityParser";
import { parseMeasurementNumber } from "@shared/units";

describe("Canonical quantity parser integration", () => {
  test.each([
    ["1/2", 0.5],
    ["3/4", 0.75],
    ["1,5", 1.5],
    ["2 1/2", 2.5],
    ["2½", 2.5],
    ["⅕", 0.2],
    ["⅖", 0.4],
    ["⅗", 0.6],
    ["⅘", 0.8],
    ["⅙", 1 / 6],
    ["⅚", 5 / 6],
    ["2⅚", 2 + 5 / 6],
    ["0", 0],
    [0, 0],
    [6, 6],
    ["170", 170],
  ])("preserves quantity %s", (input, expected) => {
    expect(parseQuantity(input)).toBeCloseTo(expected, 10);
    expect(parseMeasurementNumber(input)).toBeCloseTo(expected, 10);
  });

  test.each([
    "",
    "abc",
    "to taste",
    "1/0",
    "2 1/0",
    "1-2",
    "1,000",
    "-1",
    -1,
    Infinity,
    -Infinity,
    NaN,
  ])("rejects invalid ingredient quantity %s", input => {
    expect(parseQuantity(input)).toBeNaN();
  });
});
