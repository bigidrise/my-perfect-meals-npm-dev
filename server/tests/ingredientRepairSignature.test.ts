import {
  humanFoodCandidateSignature,
  createHumanFoodRequestExecutionState,
  recordRejectedHumanFoodCandidate,
  buildRejectedCandidatePrompt,
} from "../services/humanFoodContext/requestExecutionState";

describe("Ingredient repair signature integrity", () => {
  const recipe = {
    name: "Beef Lasagna",
    ingredients: [
      { name: "ground beef", quantity: "12", unit: "oz" },
      { name: "avocado oil", quantity: "2", unit: "tbsp" },
    ],
  };

  it("recognizes identical recipes", () => {
    expect(humanFoodCandidateSignature(recipe)).toBe(
      humanFoodCandidateSignature(JSON.parse(JSON.stringify(recipe)))
    );
  });

  it.each([
    { name: "raw 93/7 ground beef" },
    { quantity: "10" },
    { amount: 10 },
    { unit: "g" },
    { notes: "raw 93/7" },
    { preparationNote: "weigh before cooking" },
  ])("recognizes changed ingredient metadata: %j", (change) => {
    const corrected = {
      ...recipe,
      ingredients: [
        { ...recipe.ingredients[0], ...change },
        recipe.ingredients[1],
      ],
    };

    expect(humanFoodCandidateSignature(corrected)).not.toBe(
      humanFoodCandidateSignature(recipe)
    );
  });

  it("ignores capitalization and whitespace differences", () => {
    const formatted = {
      ...recipe,
      name: "  BEEF   LASAGNA ",
      ingredients: [
        { name: "GROUND  BEEF", quantity: "12", unit: "OZ" },
        recipe.ingredients[1],
      ],
    };

    expect(humanFoodCandidateSignature(formatted)).toBe(
      humanFoodCandidateSignature(recipe)
    );
  });

  it("detects corrections beyond the previous signature limit", () => {
    const ingredients = Array.from({ length: 20 }, (_, i) => ({
      name: `ingredient ${i}`,
      quantity: "1",
      unit: "oz",
    }));

    const original = { name: "Recipe", ingredients };
    const corrected = {
      ...original,
      ingredients: [
        ...ingredients.slice(0, -1),
        { ...ingredients[19], quantity: "2" },
      ],
    };

    expect(humanFoodCandidateSignature(corrected)).not.toBe(
      humanFoodCandidateSignature(original)
    );
  });

  it("retains only three unique rejected signatures", () => {
    const state = createHumanFoodRequestExecutionState();

    for (let i = 0; i < 5; i++) {
      const candidate = { ...recipe, name: `Recipe ${i}` };
      recordRejectedHumanFoodCandidate(state, candidate);
      recordRejectedHumanFoodCandidate(state, candidate);
    }

    expect(state.rejectedCandidateSignatures).toHaveLength(3);
  });

  it("keeps rejected-candidate prompt content bounded", () => {
    const state = createHumanFoodRequestExecutionState();

    recordRejectedHumanFoodCandidate(state, {
      ...recipe,
      name: "x".repeat(2000),
    });

    expect(buildRejectedCandidatePrompt(state).length)
      .toBeLessThan(400);
  });
});
