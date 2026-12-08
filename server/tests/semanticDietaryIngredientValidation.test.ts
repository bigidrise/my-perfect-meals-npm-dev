import { validateDietaryRestriction } from "../services/guardrails/validators/dietaryRestrictionValidator";
import {
  maskNonAnimalDietaryCompounds,
  structuredIngredientText,
} from "../../shared/semanticDietaryIngredients";

describe("semantic dietary ingredient validation", () => {
  it("gives dish titles no ingredient-presence authority", () => {
    const result = validateDietaryRestriction({
      name: "Strawberry Vegan Ice Cream",
      ingredients: [
        { name: "strawberries" },
        { name: "coconut milk" },
        { name: "cashew cream" },
        { name: "maple syrup" },
      ],
    }, "vegan");

    expect(result.isValid).toBe(true);
  });

  it.each([
    "almond milk",
    "oat milk",
    "coconut milk",
    "cashew cream",
    "coconut cream",
    "peanut butter",
    "vegan butter",
    "vegan cream cheese",
  ])("classifies %s as a qualified non-animal compound", (ingredient) => {
    const masked = maskNonAnimalDietaryCompounds(ingredient);
    expect(masked).not.toMatch(/\b(milk|cream|butter|cheese)\b/);
  });

  it.each([
    "dairy cream",
    "heavy cream",
    "cow's milk",
    "dairy butter",
    "cream cheese",
  ])("does not hide an actual dairy ingredient: %s", (ingredient) => {
    const result = validateDietaryRestriction({
      name: "Vegan-labelled dessert",
      ingredients: [{ name: ingredient }],
    }, "vegan");
    expect(result.isValid).toBe(false);
  });

  it("extracts only structured ingredient evidence, not title or description text", () => {
    expect(structuredIngredientText([
      { name: "coconut milk" },
      { item: "strawberries" },
    ])).toBe("coconut milk | strawberries");
  });
});
describe("Bilingual plant compound evidence preservation", () => {
  test.each([
    ["almond milk", "almond"],
    ["leche de almendras", "almond"],
    ["peanut butter", "peanut"],
    ["mantequilla de mani", "peanut"],
    ["coconut cream", "coconut"],
    ["crema de coco", "coconut"],
    ["soy milk", "soy"],
    ["leche de soja", "soy"],
    ["rice milk", "rice"],
    ["leche de arroz", "rice"],
    ["oat milk", "oat"],
    ["leche de avena", "oat"],
  ])("preserves plant source evidence in %s",
    (ingredient, source) => {
      const masked = maskNonAnimalDietaryCompounds(ingredient);

      expect(masked).toMatch(
        new RegExp(`\\b${source}\\b`, "i")
      );

      expect(masked).not.toMatch(
        /\b(milk|cream|butter|cheese|leche|crema|mantequilla|queso)\b/i
      );
    }
  );

  test.each([
    ["almond milk with cow's milk", "milk"],
    ["leche de almendras con leche de vaca", "leche"],
    ["coconut cream with heavy cream", "cream"],
    ["crema de coco con crema de leche", "crema"],
    ["peanut butter with dairy butter", "butter"],
    ["mantequilla de mani con mantequilla de leche", "mantequilla"],
  ])("preserves independent animal evidence in %s",
    (ingredient, animalTerm) => {
      const masked = maskNonAnimalDietaryCompounds(ingredient);

      expect(masked).toMatch(
        new RegExp(`\\b${animalTerm}\\b`, "i")
      );
    }
  );
});

describe("Plant compound ingredient boundary protection", () => {
  test.each([
    ["almond\nmilk", "milk"],
    ["coconut\ncream", "cream"],
    ["peanut\nbutter", "butter"],
    ["almond | milk", "milk"],
    ["coconut, cream", "cream"],
    ["leche de\nalmendras", "leche"],
    ["crema de\ncoco", "crema"],
    ["mantequilla de\nmani", "mantequilla"],
    ["leche de | almendras", "leche"],
    ["crema de, coco", "crema"],
  ])("preserves separate ingredient evidence in %j",
    (ingredient, animalTerm) => {
      const masked = maskNonAnimalDietaryCompounds(ingredient);

      expect(masked).toMatch(
        new RegExp(`\\b${animalTerm}\\b`, "i")
      );
    }
  );
});

describe("Downstream bilingual dietary restriction enforcement", () => {
  test.each([
    "yogurt",
    "yogur",
    "queso",
    "leche de vaca",
    "leche sin lactosa",
    "queso sin lactosa",
    "yogur con almendras",
    "yogur de leche de vaca",
    "almond milk with cow's milk",
    "leche de almendras con leche de vaca",
  ])("rejects animal-derived ingredients for vegan diets: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "vegan");

      expect(result.isValid).toBe(false);
      expect(result.blockedIngredients).toContain(ingredient);
    }
  );

  test.each([
    "almond milk",
    "leche de almendras",
    "coconut cream",
    "crema de coco",
    "soy milk",
    "leche de soja",
    "almond yogurt",
    "yogur de almendras",
    "soy cheese",
    "queso de soja",
    "vegan cheese",
    "queso vegano",
  ])("accepts explicitly qualified plant alternatives: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "vegan");

      expect(result.isValid).toBe(true);
      expect(result.blockedIngredients).toHaveLength(0);
    }
  );

  test.each([
    "coconut milk",
    "leche de coco",
    "rice milk",
    "leche de arroz",
    "soy milk",
    "leche de soja",
  ])("retains prohibited plant evidence for carnivore diets: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "carnivore");

      expect(result.isValid).toBe(false);
      expect(result.blockedIngredients).toContain(ingredient);
    }
  );

  test.each([
    ["vegetarian", "chicken"],
    ["vegetarian", "pollo"],
    ["vegetarian", "shrimp"],
    ["vegetarian", "camaron"],
    ["pescatarian", "beef"],
    ["pescatarian", "carne de res"],
    ["pescatarian", "pork"],
    ["pescatarian", "cerdo"],
  ] as const)("enforces %s restrictions against %s",
    (diet, ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, diet);

      expect(result.isValid).toBe(false);
      expect(result.blockedIngredients).toContain(ingredient);
    }
  );

  test.each([
    ["vegetarian", "yogurt"],
    ["vegetarian", "yogur"],
    ["vegetarian", "cheese"],
    ["vegetarian", "queso"],
    ["pescatarian", "salmon"],
    ["pescatarian", "salmón"],
  ] as const)("preserves permitted %s ingredients: %s",
    (diet, ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, diet);

      expect(result.isValid).toBe(true);
      expect(result.blockedIngredients).toHaveLength(0);
    }
  );
});

describe("Bilingual plant qualifier safety boundaries", () => {
  test.each([
    "vegan cheese",
    "plant-based yogurt",
    "dairy-free milk",
    "queso vegano",
    "yogur vegetal",
    "leche vegetal",
    "crema vegana",
  ])("accepts declared plant alternatives for vegan diets: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "vegan");

      expect(result.isValid).toBe(true);
    }
  );

  test.each([
    "almond yogurt with cow's milk",
    "yogur de almendras con leche de vaca",
    "vegan cheese with butter",
    "queso vegano con mantequilla",
    "queso de soja con leche",
    "yogur vegetal con crema",
    "queso sin lactosa",
    "yogur con almendras",
  ])("preserves separate animal-product evidence: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "vegan");

      expect(result.isValid).toBe(false);
      expect(result.blockedIngredients).toContain(ingredient);
    }
  );

  test.each([
    "vegan cheese",
    "plant-based yogurt",
    "queso vegano",
    "yogur vegetal",
    "leche vegetal",
  ])("rejects explicitly plant-based products for carnivore diets: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "carnivore");

      expect(result.isValid).toBe(false);
    }
  );
});

describe("Bilingual singular and plural plant-source enforcement", () => {
  test.each([
    "almond milk",
    "leche de almendras",
    "oat milk",
    "leche de avena",
    "walnut butter",
    "mantequilla de nueces",
    "cashew cheese",
    "queso de anacardos",
    "pistachio milk",
    "leche de pistachos",
    "pecan",
    "pacana",
    "pea",
    "peas",
  ])("rejects prohibited plant sources for carnivore diets: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "carnivore");

      expect(result.isValid).toBe(false);
      expect(result.blockedIngredients).toContain(ingredient);
    }
  );

  test.each([
    "beef",
    "carne de res",
    "eggs",
    "huevos",
    "butter",
    "mantequilla",
    "dairy-free beef broth",
    "dairy-free eggs",
  ])("preserves existing carnivore compatibility: %s",
    (ingredient) => {
      const result = validateDietaryRestriction({
        name: "Test meal",
        ingredients: [{ name: ingredient }],
      }, "carnivore");

      expect(result.isValid).toBe(true);
      expect(result.blockedIngredients).toHaveLength(0);
    }
  );
});
