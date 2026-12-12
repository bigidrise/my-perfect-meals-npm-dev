import {
  normalizeRecipeIngredientIdentity,
  resolveRecipeIngredientIdentity,
} from "../services/recipeIngredientIdentity";

describe("Preparation-aware recipe ingredient identity", () => {
  test.each([
    "boiled unsalted chickpeas",
    "cooked unsalted chickpeas",
    "chickpeas cooked without salt",
    "chickpeas, cooked, without salt",
    "cooked unsalted garbanzo beans",
    "garbanzos cocidos sin sal",
    "garbanzos hervidos sin sal",
  ])("recognizes explicitly unsalted chickpeas: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)?.preparation)
      .toBe("cooked_unsalted");
  });

  test.each([
    "chickpeas",
    "garbanzos",
    "cooked chickpeas",
    "garbanzos cocidos",
    "canned chickpeas",
    "canned drained chickpeas",
    "quinoa",
    "avocado",
    "milk",
    "butter",
    "eggs",
    "",
    "unknown ingredient",
  ])("does not invent preparation evidence: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)).toBeNull();
  });

  test.each([
    "dry chickpeas",
    "dried chickpeas",
    "dry garbanzo beans",
    "garbanzos secos",
  ])("preserves dry chickpea identity: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)?.preparation)
      .toBe("dry");
  });

  test.each([
    "cooked quinoa",
    "quinoa, cooked",
    "quinoa cocida",
    "quinua cocida",
  ])("preserves cooked quinoa identity: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)?.sourceDescription)
      .toBe("Quinoa, cooked");
  });

  test.each([
    "dry quinoa",
    "uncooked quinoa",
    "quinoa seca",
    "quinua seca",
  ])("preserves uncooked quinoa identity: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)?.sourceDescription)
      .toBe("Quinoa, uncooked");
  });

  test.each([
    "raw avocado",
    "avocado flesh",
    "aguacate crudo",
    "pulpa de aguacate",
  ])("recognizes edible avocado identity: %s", name => {
    expect(resolveRecipeIngredientIdentity(name)?.preparation)
      .toBe("raw_edible_flesh");
  });

  test("normalizes capitalization and whitespace", () => {
    expect(normalizeRecipeIngredientIdentity("  COOKED   QUINOA  "))
      .toBe("cooked quinoa");
  });

  test("never substitutes dry composition for cooked composition", () => {
    const dry = resolveRecipeIngredientIdentity("dry chickpeas");
    const cooked = resolveRecipeIngredientIdentity("cooked unsalted chickpeas");

    expect(dry).not.toBeNull();
    expect(cooked).not.toBeNull();
    expect(dry?.sourceDescription).not.toBe(cooked?.sourceDescription);
  });

  test("does not discard conflicting preparation descriptors", () => {
    expect(resolveRecipeIngredientIdentity("cooked quinoa with butter"))
      .toBeNull();
    expect(resolveRecipeIngredientIdentity("salted cooked chickpeas"))
      .toBeNull();
  });
});
