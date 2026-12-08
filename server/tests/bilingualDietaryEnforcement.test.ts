jest.mock("../db", () => ({ db: {} }));
jest.mock("../storage", () => ({ storage: {} }));

import {
  violatesDietaryConstraints,
  scanForHiddenDietaryViolations,
} from "../services/allergyGuardrails";

describe("Bilingual dietary identity enforcement", () => {
  test.each([
    ["vegan", "Grilled chicken"],
    ["vegan", "Pollo a la parrilla"],
    ["vegan", "Queso"],
    ["vegan", "Huevos"],
    ["vegan", "Leche de vaca"],
    ["vegetarian", "Grilled pork"],
    ["vegetarian", "Carne de cerdo"],
    ["vegetarian", "Camarones"],
    ["pescatarian", "Grilled chicken"],
    ["pescatarian", "Pollo a la parrilla"],
  ])("rejects %s conflict: %s", (diet, food) => {
    expect(
      violatesDietaryConstraints(food, [diet]).violates
    ).toBe(true);
  });

  test.each([
    ["vegan", "Almond milk"],
    ["vegan", "Leche de almendras"],
    ["vegan", "Leche de avena"],
    ["vegan", "Leche de soja"],
    ["vegan", "Mantequilla de mani"],
    ["vegan", "Arroz con verduras"],
    ["vegetarian", "Queso"],
    ["vegetarian", "Huevos"],
    ["pescatarian", "Grilled salmon"],
    ["pescatarian", "Salmon a la parrilla"],
    ["pescatarian", "Salmón a la parrilla"],
    ["pescatarian", "Camarones"],
  ])("does not falsely reject %s: %s", (diet, food) => {
    expect(
      violatesDietaryConstraints(food, [diet]).violates
    ).toBe(false);
  });
});

describe("Bilingual religious dietary enforcement", () => {
  test.each([
    ["halal", "Pork"],
    ["halal", "Carne de cerdo"],
    ["kosher", "Shrimp"],
    ["kosher", "Camarones"],
  ])("rejects %s conflict: %s", (diet, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [diet]).length
    ).toBeGreaterThan(0);
  });
});

describe("Bilingual explicit food avoidance", () => {
  test.each([
    ["pork", "Pork lard"],
    ["pork", "Manteca de cerdo"],
    ["no red meat", "Beef"],
    ["no red meat", "Carne de res"],
  ])("honors avoidance %s: %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });
});
