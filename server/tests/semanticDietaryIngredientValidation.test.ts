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
