jest.mock("../db", () => ({ db: {} }));
jest.mock("../storage", () => ({ storage: {} }));

import {
  violatesDietaryConstraints,
  scanForHiddenDietaryViolations,
  classifyKosherMealCategory,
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
    ["red meat", "Beef"],
    ["red meat", "Carne de res"],
  ])("honors avoidance %s: %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });
});


describe("Bilingual kosher meal classification", () => {
  test.each([
    ["Chicken", "meat"],
    ["Pollo", "meat"],
    ["Beef", "meat"],
    ["Carne de res", "meat"],
    ["Cheese", "dairy"],
    ["Queso", "dairy"],
    ["Milk", "dairy"],
    ["Leche de vaca", "dairy"],
    ["Almond milk", "pareve"],
    ["Leche de almendras", "pareve"],
    ["Leche de avena", "pareve"],
    ["Queso vegano", "pareve"],
  ])("classifies %s as %s", (food, category) => {
    expect(classifyKosherMealCategory(food)).toBe(category);
  });

  test.each([
    "Chicken with cheese",
    "Pollo con queso",
    "Beef with butter",
    "Carne de res con mantequilla",
  ])("detects meat and dairy mixing: %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["kosher"])
        .some(v => v.term === "meat + dairy combination")
    ).toBe(true);
  });

  test.each([
    "Chicken with almond milk",
    "Pollo con leche de almendras",
    "Beef with oat milk",
    "Carne de res con leche de avena",
    "Chicken with vegan cheese",
    "Pollo con queso vegano",
  ])("does not falsely detect meat and dairy mixing: %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["kosher"])
        .some(v => v.term === "meat + dairy combination")
    ).toBe(false);
  });
});


describe("Semantic personal avoidance preservation", () => {
  test.each([
    ["peanuts", "Peanut butter"],
    ["peanuts", "Mantequilla de maní"],
    ["peanuts", "Mantequilla de cacahuate"],
    ["almonds", "Almond milk"],
    ["almonds", "Leche de almendras"],
    ["oats", "Oat milk"],
    ["oats", "Leche de avena"],
    ["cashews", "Cashew butter"],
    ["cashews", "Mantequilla de anacardos"],
  ])("preserves %s avoidance in %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });

  test.each([
    "Almond milk",
    "Leche de almendras",
    "Oat milk",
    "Leche de avena",
    "Peanut butter",
    "Mantequilla de maní",
    "Vegan cheese",
    "Queso vegano",
  ])("does not falsely reject vegan alternative: %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["vegan"])
    ).toHaveLength(0);
  });
});


describe("Legacy compound compatibility", () => {
  test.each([
    "Apple butter",
    "Almond-milk",
    "Oat-milk",
    "Soy-milk",
    "Peanut-butter",
    "Cashew-butter",
    "Sunflower-butter",
    "Pumpkin-butter",
  ])("preserves vegan compatibility for %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["vegan"])
    ).toHaveLength(0);
  });

  test.each([
    ["apples", "Apple butter"],
    ["almonds", "Almond-milk"],
    ["oats", "Oat-milk"],
    ["peanuts", "Peanut-butter"],
    ["cashews", "Cashew-butter"],
  ])("preserves %s avoidance in %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });

  test.each([
    "Apple butter | Dairy butter",
    "Almond-milk | Cow milk",
    "Peanut-butter | Cream",
    "Oat-milk | Cheese",
  ])("retains separate animal dairy evidence in %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["vegan"]).length
    ).toBeGreaterThan(0);
  });
});


describe("Spanish apple compound compatibility", () => {
  test.each([
    "Mantequilla de manzana",
    "Mantequilla de manzanas",
  ])("recognizes vegan-compatible compound %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["vegan"])
    ).toHaveLength(0);
  });

  test.each([
    ["apple", "Mantequilla de manzana"],
    ["apples", "Mantequilla de manzanas"],
    ["manzana", "Apple butter"],
    ["manzanas", "Apple butter"],
  ])("preserves bilingual avoidance %s in %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });

  test.each([
    "Mantequilla de manzana | Mantequilla de leche",
    "Mantequilla de manzana | Leche de vaca",
    "Mantequilla de manzana | Queso",
    "Crema de manzana",
    "Apple cream",
  ])("retains dairy restriction checks for %s", food => {
    expect(
      scanForHiddenDietaryViolations(food, ["vegan"]).length
    ).toBeGreaterThan(0);
  });
});


describe("Direct product avoidance preservation", () => {
  test.each([
    ["almond milk", "Almond milk"],
    ["peanut butter", "Peanut butter"],
    ["apple butter", "Apple butter"],
    ["oat milk", "Oat milk"],
    ["leche de almendras", "Leche de almendras"],
    ["mantequilla de manzana", "Mantequilla de manzana"],
  ])("honors direct product avoidance %s in %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });

  test.each([
    ["almond milk", "Almonds"],
    ["peanut butter", "Peanuts"],
    ["apple butter", "Apple"],
    ["oat milk", "Oats"],
    ["milk", "Almond milk"],
    ["butter", "Peanut butter"],
    ["milk", "Leche de almendras"],
    ["butter", "Mantequilla de manzana"],
  ])("does not broaden avoidance %s to %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance])
    ).toHaveLength(0);
  });

  test.each([
    ["almond milk", "Leche de almendras"],
    ["leche de almendras", "Almond milk"],
    ["apple butter", "Mantequilla de manzana"],
    ["mantequilla de manzana", "Apple butter"],
  ])("honors bilingual product avoidance %s in %s", (avoidance, food) => {
    expect(
      scanForHiddenDietaryViolations(food, [], [avoidance]).length
    ).toBeGreaterThan(0);
  });
});


describe("Primary carnivore semantic enforcement", () => {
  test.each([
    "Vegan cheese",
    "Plant-based yogurt",
    "Queso vegano",
    "Queso vegetal",
    "Yogur vegetal",
    "Leche vegetal",
    "Almond milk",
    "Leche de almendras",
    "Oat milk",
    "Leche de avena",
    "Peanut butter",
    "Mantequilla de mani",
    "Apple butter",
    "Mantequilla de manzana",
    "Soy milk",
    "Leche de soja",
    "Vegan butter",
    "Mantequilla vegana",
  ])("rejects plant products: %s", (food) => {
    expect(
      violatesDietaryConstraints(food, ["carnivore"]).violates
    ).toBe(true);
  });

  test.each([
    "Beef steak",
    "Chicken breast",
    "Salmon",
    "Eggs",
    "Butter",
    "Cheese",
    "Carne de res",
    "Pechuga de pollo",
    "Huevos",
    "Mantequilla",
    "Queso",
    "Salt",
  ])("preserves existing animal-food compatibility: %s", (food) => {
    expect(
      violatesDietaryConstraints(food, ["carnivore"]).violates
    ).toBe(false);
  });
});


describe("Religious explanation preservation", () => {
  test.each([
    ["kosher", "Lard", "lard"],
    ["halal", "Gelatin", "gelatin"],
    ["halal", "Lard", "lard"],
    ["halal", "Wine", "wine"],
    ["halal", "Beer", "beer"],
    ["halal", "Rum", "rum"],
    ["halal", "Brandy", "brandy"],
    ["kosher", "Manteca de cerdo", "lard"],
    ["halal", "Gelatina", "gelatin"],
    ["halal", "Manteca de cerdo", "lard"],
  ])("preserves specific %s explanation for %s", (diet, food, term) => {
    const violations = scanForHiddenDietaryViolations(food, [diet], []);
    const matches = violations.filter(v => v.term === term);

    expect(matches).toHaveLength(1);
    expect(matches[0].category).toBe(diet);
    expect(matches[0].reason).not.toContain(
      "conflicts with the active"
    );
  });

  test.each([
    ["kosher", "Pork", "pork"],
    ["kosher", "Shrimp", "shrimp"],
    ["halal", "Pork", "pork"],
    ["halal", "Carne de cerdo", "pork"],
    ["kosher", "Camarones", "shrimp"],
  ])("preserves direct %s enforcement for %s", (diet, food, term) => {
    const violations = scanForHiddenDietaryViolations(food, [diet], []);

    expect(
      violations.some(v => v.term === term && v.category === diet)
    ).toBe(true);
  });
});


describe("Dietary enforcement environment parity", () => {
  test.each([
    "Bacon",
    "Sausage",
    "Salami",
    "Pepperoni",
    "Chorizo",
    "Ham",
    "Tocino",
    "Salchicha",
    "Jamón",
  ])("preserves equivalent pork avoidance guidance for %s", (food) => {
    const originalEnvironment = process.env.NODE_ENV;

    try {
      process.env.NODE_ENV = "development";
      const development = scanForHiddenDietaryViolations(
        food, [], ["pork"]
      );

      process.env.NODE_ENV = "production";
      const production = scanForHiddenDietaryViolations(
        food, [], ["pork"]
      );

      process.env.NODE_ENV = "test";
      const testing = scanForHiddenDietaryViolations(
        food, [], ["pork"]
      );

      expect(development.length).toBeGreaterThan(0);
      expect(production).toEqual(development);
      expect(testing).toEqual(development);

      expect(
        production.some(v =>
          v.reason.includes("Specify a permitted non-pork source")
        )
      ).toBe(true);
    } finally {
      if (originalEnvironment === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalEnvironment;
      }
    }
  });
});
