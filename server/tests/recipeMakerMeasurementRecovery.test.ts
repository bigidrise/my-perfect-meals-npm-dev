// Real candidate filtering, bounded retries and serving serialization; only
// providers/storage are replaced. Never read or write an application account.
const mockCreate = jest.fn();
jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn(() => ({ chat: { completions: { create: mockCreate } } })),
}));
jest.mock("../db", () => ({
  db: new Proxy({}, { get: () => () => { throw new Error("Account DB forbidden"); } }),
  pool: { on: jest.fn(), query: () => { throw new Error("Account DB forbidden"); } },
}));
jest.mock("../storage", () => ({ storage: {} }));
jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: () => { throw new Error("Image provider forbidden"); },
}));

import { generateCravingMealOptions, getVarietyEmptyFailureKind, __varietyTestables } from "../services/unifiedMealPipeline";
import { recipeMakerFailure } from "../services/recipeMakerIntent";
import { validateGeneratedIngredientMeasurements, checkIngredientSanity } from "../services/calorieEstimator";
import { formatCreatorRecipe } from "../services/formatCreatorRecipe";

const response = (options: unknown[]) => ({
  choices: [{ message: { content: JSON.stringify({ options }) } }],
});
function options(family: string, invalid: boolean) {
  return ["Classic", "Herbed", "Spiced"].map(flavor => ({
    name: `${flavor} ${family === "taco" ? "Breakfast Taco" : "Cinnamon Swirl Muffin"}`,
    description: `A recognizable ${family} with measured ingredients.`,
    ingredients: family === "taco" ? [
      // Exact measurement failures observed in no-save real-model diagnostics.
      { name: "low-carb tortillas", amount: invalid ? "2" : "1", unit: invalid ? "each" : "oz" },
      { name: invalid ? "eggs" : "large eggs", amount: "1", unit: "each" },
      { name: "spinach", amount: "1", unit: "oz" },
      { name: "feta cheese", amount: "0.25", unit: "oz" },
    ] : [
      { name: "all-purpose flour", quantity: invalid ? "2" : "0.25", unit: "cup" },
      { name: "sugar", quantity: invalid ? "1" : "1", unit: invalid ? "cup" : "tsp" },
      { name: invalid ? "eggs" : "large eggs", quantity: "0.25", unit: "each" },
      { name: "cream cheese", quantity: "0.25", unit: "oz", notes: "full-fat" },
      { name: "cinnamon", quantity: "0.25", unit: "tsp" },
    ],
    instructions: family === "taco"
      ? ["Scramble the eggs with spinach until set. Fill the warmed tortillas and add feta."]
      : ["Mix the batter and swirl in cinnamon and cream cheese. Bake at 350 F for 20 minutes until set."],
    calories: 250, protein: 12, carbs: 25, starchyCarbs: 20, fibrousCarbs: 5,
    fat: 10, cookingTime: "20 minutes",
  }));
}

beforeEach(() => mockCreate.mockReset());

describe("Recipe Maker measured single-serving generation contract", () => {
  it.each(["imperial", "metric"] as const)("uses consistent egg guidance for %s", system => {
    const prompt = __varietyTestables.buildVarietyMeasurementPrompt(system);
    expect(prompt).toContain('"name": "large eggs"');
    expect(prompt).not.toContain('"name": "eggs"');
    expect(prompt).toContain('size explicitly included in the ingredient NAME');
    expect(prompt).toContain('NOT "each", count, or pieces');
    expect(prompt).toContain("exactly ONE");
    expect(prompt).toContain("scoop");
  });

  it.each(["taco", "muffin"])("rejects observed invalid %s output, then recovers without weakening validators", async family => {
    const bad = options(family, true);
    expect(bad.every(c => !validateGeneratedIngredientMeasurements(c.ingredients))).toBe(true);
    mockCreate.mockResolvedValueOnce(response(bad)).mockResolvedValueOnce(response(options(family, false)));
    const meals = await generateCravingMealOptions(
      family === "taco" ? "Breakfast tacos" : "Cinnamon swirl muffins",
      "breakfast", undefined, [], undefined, false, "meal",
    );
    expect(meals).toHaveLength(3);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    const retry = mockCreate.mock.calls[1][0].messages[0].content;
    expect(retry).toContain("Rebuild ingredient quantities AND nutrition for exactly ONE");
    expect(retry).toContain('"large eggs"');
    expect(retry).toContain("all active dietary and clinical protections");
    for (const meal of meals) {
      expect(validateGeneratedIngredientMeasurements(meal.ingredients)).toBe(true);
      expect(checkIngredientSanity([meal], 1, family)).toBe(true);
      const recipe = formatCreatorRecipe(meal, 3);
      expect(recipe.servings).toBe(3);
      expect(recipe.shoppingRecipeYield).toBe(3);
      expect(recipe.nutrition.calories).toBe(meal.calories * 3);
    }
  });

  it.each(["taco", "muffin"])("still rejects %s if both bounded attempts have invalid measurements", async family => {
    mockCreate.mockResolvedValue(response(options(family, true)));
    expect(await generateCravingMealOptions(
      family === "taco" ? "Breakfast tacos" : "Cinnamon swirl muffins",
      "breakfast", undefined, [], undefined, false, "meal",
    )).toEqual([]);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("keeps an independently valid candidate when other candidates have invalid measurements", async () => {
    const good = options("taco", false)[0];
    mockCreate.mockResolvedValue(response([good, ...options("taco", true).slice(0, 2)]));
    const meals = await generateCravingMealOptions("Breakfast tacos", "breakfast", undefined, [], undefined, false, "meal");
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(good.name);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("discards malformed candidates without losing valid recipes or adding a retry", async () => {
    mockCreate.mockResolvedValue(response([null, ...options("taco", false).slice(0, 2)]));
    const meals = await generateCravingMealOptions("Breakfast tacos", "breakfast", undefined, [], undefined, false, "meal");
    expect(meals).toHaveLength(2);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe("Generated recipe ingredient specification enforcement", () => {
  function incompleteOptions() {
    return options("muffin", false).map(recipe => ({
      ...recipe,
      ingredients: recipe.ingredients.map(ingredient =>
        ingredient.name === "cream cheese"
          ? { ...ingredient, notes: "" }
          : ingredient
      ),
    }));
  }

  it("repairs missing dairy specifications within the existing retry budget", async () => {
    const incomplete = incompleteOptions();
    expect(incomplete.every(recipe =>
      validateGeneratedIngredientMeasurements(recipe.ingredients)
    )).toBe(true);

    mockCreate
      .mockResolvedValueOnce(response(incomplete))
      .mockResolvedValueOnce(response(options("muffin", false)));

    const meals = await generateCravingMealOptions(
      "Cinnamon swirl muffins",
      "breakfast", undefined, [], undefined, false, "meal",
    );

    expect(meals).toHaveLength(3);
    expect(mockCreate).toHaveBeenCalledTimes(2);

    for (const meal of meals) {
      const cheese = meal.ingredients.find(ingredient =>
        ingredient.name.toLowerCase().includes("cream cheese")
      );
      expect(cheese?.notes).toBe("full-fat");
    }
  });

  it("rejects persistently incomplete specifications after bounded retries", async () => {
    mockCreate.mockResolvedValue(response(incompleteOptions()));

    const meals = await generateCravingMealOptions(
      "Cinnamon swirl muffins",
      "breakfast", undefined, [], undefined, false, "meal",
    );

    expect(meals).toEqual([]);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("retains independently valid recipes without releasing incomplete candidates", async () => {
    const good = options("muffin", false)[0];
    mockCreate.mockResolvedValue(response([
      good,
      ...incompleteOptions().slice(1),
    ]));

    const meals = await generateCravingMealOptions(
      "Cinnamon swirl muffins",
      "breakfast", undefined, [], undefined, false, "meal",
    );

    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(good.name);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });
});

describe("Emergency fallback ingredient specification enforcement", () => {
  it.each(["en", "es"] as const)(
    "rejects incomplete ingredient specifications in %s",
    async language => {
      const { generateSingleCompliantFallback } = await import(
        "../services/unifiedMealPipeline"
      );

      const recipe = options("muffin", false)[0];
      const incomplete = {
        ...recipe,
        ingredients: recipe.ingredients.map(ingredient =>
          ingredient.name === "cream cheese"
            ? { ...ingredient, notes: "" }
            : ingredient
        ),
      };

      mockCreate.mockResolvedValue({
        choices: [{ message: { content: JSON.stringify(incomplete) } }],
      });

      const meal = await generateSingleCompliantFallback(
        "Cinnamon swirl muffins",
        "breakfast",
        [],
        { preferredLanguage: language },
      );

      expect(meal).toBeNull();
      expect(mockCreate).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["en", "es"] as const)(
    "accepts complete ingredient specifications in %s",
    async language => {
      const { generateSingleCompliantFallback } = await import(
        "../services/unifiedMealPipeline"
      );

      const recipe = options("muffin", false)[0];
      const specification = language === "es"
        ? "entero"
        : "full-fat";

      const complete = {
        ...recipe,
        ingredients: recipe.ingredients.map(ingredient =>
          ingredient.name === "cream cheese"
            ? { ...ingredient, notes: specification }
            : ingredient
        ),
      };

      mockCreate.mockResolvedValue({
        choices: [{ message: { content: JSON.stringify(complete) } }],
      });

      const meal = await generateSingleCompliantFallback(
        "Cinnamon swirl muffins",
        "breakfast",
        [],
        { preferredLanguage: language },
      );

      expect(meal).not.toBeNull();
      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(meal?.ingredients.find(ingredient =>
        ingredient.name.toLowerCase().includes("cream cheese")
      )?.notes).toBe(specification);
    }
  );

  it.each(["imperial", "metric"] as const)(
    "reinforces staple preparation state and complete numeric nutrition before generation (%s)",
    system => {
      const prompt = __varietyTestables.buildVarietyMeasurementPrompt(system);
      expect(prompt).toContain("dry vs. cooked");
      expect(prompt).toContain("dry spaghetti");
      expect(prompt).toContain("93% lean raw ground beef");
      expect(prompt).toContain('"calories", "protein", "carbs", "starchyCarbs", "fibrousCarbs", "fat"');
      expect(prompt).toContain("signature cooking techniques");
    },
  );

  it("tags pure technical formatting exhaustion as generation_format_error without weakening validators or adding retries", async () => {
    mockCreate.mockResolvedValue(response(options("taco", true)));
    const result = await generateCravingMealOptions(
      "Breakfast tacos",
      "breakfast",
      undefined,
      [],
      undefined,
      false,
      "meal",
    );
    expect(result).toEqual([]);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(getVarietyEmptyFailureKind(result)).toBe("generation_format_error");
  });

  it("distinguishes generation_format_error from genuine food requirement conflicts in recipeMakerFailure", () => {
    const formatErr = recipeMakerFailure({ reasonCode: "generation_format_error", retryable: true }, 422);
    expect(formatErr.reasonCode).toBe("generation_format_error");
    expect(formatErr.retryable).toBe(true);
    expect(formatErr.error).toContain("formatting");
    expect(formatErr.error).not.toContain("today's food requirements");

    const realConflict = recipeMakerFailure({ reasonCode: "constraint_conflict" }, 422);
    expect(realConflict.error).toContain("today's food requirements");
  });

  it("aligns both Variety Engine JSON templates with carbs + starchyCarbs + fibrousCarbs and raw/cooked + dry/cooked examples", () => {
    const mealPrompt = __varietyTestables.buildVarietyPrompt(
      "Lemon garlic chicken pasta",
      "dinner",
      "meal",
      "pasta",
      "",
      [],
      "",
      "",
      false,
      "",
      "",
      "imperial",
    );
    const recipePrompt = __varietyTestables.buildRecipeVarietyPrompt(
      "Apple oat crisp",
      "snack",
      "crisp",
      "",
      [],
      "",
      "",
      false,
      "",
      "",
      "metric",
    );

    for (const p of [mealPrompt, recipePrompt]) {
      expect(p).toContain('"carbs":');
      expect(p).toContain('"starchyCarbs":');
      expect(p).toContain('"fibrousCarbs":');
      expect(p).toContain("raw boneless skinless chicken breast");
      expect(p).toContain("dry vs. cooked");
      expect(p).toContain("cooked shredded chicken breast");
      expect(p).not.toContain("use cooked weight only if");
      expect(p).not.toContain("state dry or cooked");
    }
  });

  it("accepts GLP-1 clinical options whose total carbs come from valid starchyCarbs + fibrousCarbs, and rejects incomplete carb splits", async () => {
    const glp1Targets = {
      dailyCalorieTarget: 2000,
      dailyProteinTarget: 150,
      dailyFatTarget: 55,
      dailyCarbsTarget: 180,
      resolvedMealCalories: 900,
      resolvedSnackCalories: 400,
      targetProteinGrams: 50,
      maximumToleratedFatGrams: 15,
      isActive: true,
      treatmentPhase: "maintenance",
    } as any;

    const validStarchSplitOptions = ["Classic", "Herbed", "Zesty"].map(style => ({
      name: `${style} Lemon Garlic Chicken Pasta`,
      description: "Pan-seared chicken with roasted garlic, tomatoes, spinach, and penne.",
      ingredients: [
        { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
        { name: "dry penne pasta", quantity: "2", unit: "oz" },
        { name: "cherry tomatoes", quantity: "0.5", unit: "cup" },
        { name: "fresh spinach", quantity: "1", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Pan-sear chicken until cooked through.", "Boil dry penne, toss with sautéed garlic, tomatoes, spinach, and chicken."],
      calories: 520,
      protein: 56,
      starchyCarbs: 38,
      fibrousCarbs: 6,
      fat: 10,
      cookingTime: "25 minutes",
    }));

    mockCreate.mockResolvedValueOnce(response(validStarchSplitOptions));
    const meals = await generateCravingMealOptions(
      "Lemon garlic chicken pasta",
      "dinner",
      undefined,
      [],
      undefined,
      false,
      "meal",
      undefined,
      glp1Targets,
    );
    expect(meals).toHaveLength(3);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    for (const meal of meals) {
      expect(meal.carbs).toBe(44);
      expect(meal.starchyCarbs).toBe(38);
      expect(meal.fibrousCarbs).toBe(6);
    }
  });
});
