/**
 * Regression tests — Dish Identity Preservation
 *
 * Covers the four-stage cascade that caused "strawberry cheesecake" to become
 * a green salad after going through cultural grounding + image retry:
 *
 * Stage 1: Cultural grounding must not replace the requested dish family.
 * Stage 2: validateVarietyOption must reject wrong-dish responses.
 * Stage 3: Image validator must catch dish-category substitutions.
 * Stage 4: Retry prompt must name a positive target, not only exclusions.
 *
 * Tests are pure unit tests against exported helpers — no network calls.
 */

// ── Jest module stubs ────────────────────────────────────────────────────────
// unifiedMealPipeline imports mealImageGenerator which pulls in the full
// object-storage stack. Stub it so module load succeeds in a test environment.
jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
}));
jest.mock("../storage", () => ({ storage: {} }));
jest.mock("../db", () => ({ db: {} }));

import { describe, it, expect } from "@jest/globals";
import { __varietyTestables } from "../services/unifiedMealPipeline";

const { validateVarietyOption } = __varietyTestables;

describe("Recipe Maker photo-description dish classification", () => {
  const photoDescription = "Breakfast tacos. Scrambled eggs, sautéed spinach, " +
    "crumbled feta cheese, low carb tortillas. Serve this delicious mixture " +
    "for a nutritious start to your day.";

  it.each([
    photoDescription,
    `Recipe: ${photoDescription}`,
    "Scrambled egg and spinach tacos. Perfect for a satisfying start to your day.",
  ])("keeps tacos instead of matching tart inside start: %s", input => {
    const family = __varietyTestables.extractDishFamily(input);
    const category = __varietyTestables.inferCravingCategory(input, "breakfast");
    expect(family).toBe("taco");
    expect(category).not.toBe("dessert");
    expect(validateVarietyOption(makeOpt("Spinach Breakfast Tacos"), category, family, [])).toBe(true);
    expect(validateVarietyOption(makeOpt("Lemon Tart"), category, family, [])).toBe(false);
  });

  it.each([
    ["A recipe for tofu tacos, a nutritious start", "taco"],
    ["Chicken pie", "pie"],
    ["Strawberry tarts", "tart"],
    ["Chocolate brownies", "brownie"],
    ["Toasted sandwiches", "sandwich"],
    ["Ice cream", "ice cream"],
  ])("retains actual dish nouns and plurals: %s", (input, expected) => {
    expect(__varietyTestables.extractDishFamily(input)).toBe(expected);
  });

  it("does not classify ordinary descriptive prose as dessert", () => {
    expect(__varietyTestables.inferCravingCategory("A nutritious start with tofu tacos", "breakfast")).toBe("meal");
    expect(__varietyTestables.inferCravingCategory("A recipe for chickpea tacos", "breakfast")).toBe("meal");
    expect(__varietyTestables.inferCravingCategory("Lemon tarts", "breakfast")).toBe("dessert");
  });

  it("retains diet rejection independently of corrected dish matching", () => {
    expect(validateVarietyOption(
      makeOpt("Chicken Breakfast Tacos"), "meal",
      __varietyTestables.extractDishFamily(photoDescription), ["vegan"],
    )).toBe(false);
  });
});

describe("selected Menu commitment uses the existing fixed-intent prompt branch", () => {
  const commitment = "Szechuan Beef\n[CREATE A DISH — HARD CULINARY INTENT]\n" +
    "Every candidate must list beef sirloin, broccoli, bell peppers, snow peas, Szechuan peppercorns, soy sauce, garlic, ginger.";

  it("restricts the meal prompt without changing ordinary manual variety", () => {
    const fixed = __varietyTestables.buildVarietyPrompt(
      commitment, "lunch", "meal", "stir-fry", "", [], "",
    );
    expect(fixed).toContain("preserving every fixed Create a Dish form/cut, texture, and flavor requirement");
    expect(fixed).not.toContain("different preparations, textures, flavors, or proteins");
    expect(fixed).not.toContain("Different preparation method, texture or format");
    expect(fixed).toContain(commitment);
    const manual = __varietyTestables.buildVarietyPrompt(
      "stir-fry", "lunch", "meal", "stir-fry", "", [], "",
    );
    expect(manual).toContain("different preparations, textures, flavors, or proteins");
  });

  it("restricts the recipe prompt and retains ordinary manual variety separately", () => {
    const fixed = __varietyTestables.buildRecipeVarietyPrompt(
      commitment, "lunch", "stir-fry", "", [], "",
    );
    expect(fixed).toContain("preserving every fixed Create a Dish form/cut, texture, and flavor requirement");
    expect(fixed).not.toContain("Preparation methods (baked vs pan-fried vs stovetop)");
    expect(fixed).toContain(commitment);
    const manual = __varietyTestables.buildRecipeVarietyPrompt(
      "stir-fry", "lunch", "stir-fry", "", [], "",
    );
    expect(manual).toContain("Preparation methods (baked vs pan-fried vs stovetop)");
  });
});

describe("Create a Dish named identity in the variety engine", () => {
  const contract = {
    requestedDish: "potato salad", definingIngredient: "Potato",
    ingredientId: "potato", namedFamily: "salad" as const,
    namedCore: "potato", leafVessel: false, physicalForm: "composed salad",
    definingComponents: ["potatoes"], adaptableComponents: ["dressing"],
    conflicts: [], cuisine: null,
  };

  it("keeps the broad family without imposing generic leafy/grain salad structure", () => {
    expect(__varietyTestables.extractDishFamily("potato salad")).toBe("salad");
    const prompt = __varietyTestables.buildVarietyPrompt(
      "potato salad", "lunch", "meal", "salad", "", [], "", "", false, "", "", "imperial", contract,
    );
    expect(prompt).toContain('Core dish to stay within: "potato salad"');
    expect(prompt).toContain("do NOT require a leafy-green or grain base");
    expect(prompt).not.toContain("Every option must be built on a leafy green or grain base");
    const generic = __varietyTestables.buildVarietyPrompt(
      "salad", "lunch", "meal", "salad", "", [], "",
    );
    expect(generic).toContain("Every option must be built on a leafy green or grain base");
  });

  it("preserves a named dish in recipe mode and cuisine guidance", () => {
    const prompt = __varietyTestables.buildRecipeVarietyPrompt(
      "potato salad", "lunch", "salad", "", [], "", "", false, "", "", "imperial", contract,
    );
    expect(prompt).toContain('Core dish: "potato salad"');
    const cuisine = __varietyTestables.buildCuisineGroundingBlock("Japanese", contract);
    expect(cuisine).toContain('requested "potato salad"');
    expect(cuisine).toContain("Do not replace the requested dish");
    expect(__varietyTestables.buildCuisineGroundingBlock("Japanese")).toContain("CULTURAL GROUNDING");
  });

  it("requires lettuce leaves as the wrap vessel for a named lettuce wrap", () => {
    const prompt = __varietyTestables.buildVarietyPrompt(
      "lettuce wraps", "lunch", "meal", "wrap", "", [], "", "", false, "", "", "imperial",
      { ...contract, requestedDish: "lettuce wraps", namedFamily: "wrap", namedCore: "lettuce", leafVessel: true },
    );
    expect(prompt).toContain("use actual lettuce leaves as the vessel");
    expect(prompt).not.toContain("Every option must be enclosed in a tortilla");
  });
});

// ─── helpers ────────────────────────────────────────────────────────────────

/** Minimal valid variety option object */
function makeOpt(name: string, description = "", category = "dessert") {
  return { name, description, category, ingredients: [], macros: {} };
}

// ─── 1. Synonym map — cheesecake ────────────────────────────────────────────

describe("validateVarietyOption — cheesecake dish family", () => {
  const dish = "cheesecake";
  const cat = "dessert";
  const diet: string[] = [];

  it("accepts an option whose name contains 'cheesecake'", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Cheesecake"), cat, dish, diet)).toBe(true);
  });

  it("accepts 'no-bake cheesecake' as an approved synonym", () => {
    expect(validateVarietyOption(makeOpt("No-Bake Cheesecake Parfait"), cat, dish, diet)).toBe(true);
  });

  it("accepts 'cheesecake mousse' as an approved synonym", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Cheesecake Mousse"), cat, dish, diet)).toBe(true);
  });

  it("accepts 'cheesecake cup' as an approved synonym", () => {
    expect(validateVarietyOption(makeOpt("Mini Cheesecake Cups"), cat, dish, diet)).toBe(true);
  });

  it("accepts 'cheese cake' (two words) as an approved synonym", () => {
    expect(validateVarietyOption(makeOpt("Classic Cheese Cake Slice"), cat, dish, diet)).toBe(true);
  });

  // These were the bug: cultural grounding was producing nut-spread substitutes
  // and 'cashew cream' / 'cream cheese' were broad enough to pass the old validator.
  it("REJECTS 'Strawberry Cashew Cheese Delight' — not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Cashew Cheese Delight"), cat, dish, diet)).toBe(false);
  });

  it("REJECTS 'Strawberry Almond Cheese Spread' — not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Almond Cheese Spread"), cat, dish, diet)).toBe(false);
  });

  it("REJECTS 'Strawberry Macadamia Cheese Spread' — not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Macadamia Cheese Spread"), cat, dish, diet)).toBe(false);
  });

  it("REJECTS 'Cream Cheese Dip with Strawberries' — standalone cream cheese is not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Cream Cheese Dip with Strawberries"), cat, dish, diet)).toBe(false);
  });

  it("REJECTS 'Cashew Cream Delight' — cashew cream alone is not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Cashew Cream Delight"), cat, dish, diet)).toBe(false);
  });
});

// ─── 2. Synonym map — smoothie / burger / steak (regression guard) ──────────

describe("validateVarietyOption — other dish families (regression guard)", () => {
  it("accepts 'shake' as a smoothie synonym", () => {
    expect(validateVarietyOption(makeOpt("Strawberry Protein Shake"), "beverage", "smoothie", [])).toBe(true);
  });

  it("accepts 'smash' as a burger synonym", () => {
    expect(validateVarietyOption(makeOpt("Smash Burger"), "lunch", "burger", [])).toBe(true);
  });

  it("REJECTS a salad when dish family is burger", () => {
    expect(validateVarietyOption(makeOpt("Grilled Chicken Salad"), "lunch", "burger", [])).toBe(false);
  });

  it("accepts 'ribeye' as a steak synonym", () => {
    expect(validateVarietyOption(makeOpt("Garlic Ribeye"), "dinner", "steak", [])).toBe(true);
  });
});

// ─── 3. Diet compliance guards ───────────────────────────────────────────────

describe("validateVarietyOption — diet compliance", () => {
  it("REJECTS a cheesecake option with 'chicken' in the name when vegan", () => {
    expect(
      validateVarietyOption(
        makeOpt("Cheesecake with Chicken Crumble"),
        "dessert",
        "cheesecake",
        ["vegan"]
      )
    ).toBe(false);
  });

  it("REJECTS a cheesecake option with 'butter' in the name when vegan", () => {
    expect(
      validateVarietyOption(
        makeOpt("Butter Cheesecake Tart"),
        "dessert",
        "cheesecake",
        ["vegan"]
      )
    ).toBe(false);
  });

  it("accepts a vegan cheesecake with no animal products in name/desc", () => {
    expect(
      validateVarietyOption(
        makeOpt("Strawberry Cheesecake", "Made with coconut cream and cashew base"),
        "dessert",
        "cheesecake",
        ["vegan"]
      )
    ).toBe(true);
  });

  // Note: The vegan check is on name+description only; if "cream cheese" appears
  // in the name without 'cheesecake' the dish family check fails first (correct).
  it("passes vegan check when 'cheesecake' is in name and no animal terms present", () => {
    expect(
      validateVarietyOption(
        makeOpt("No-Bake Cheesecake Mousse", "Tofu-based creamy filling"),
        "dessert",
        "cheesecake",
        ["vegan"]
      )
    ).toBe(true);
  });
});

// ─── 4. Nut-allergy safety (dish family takes priority) ─────────────────────
// validateVarietyOption is a name/desc validator only; actual nut filtering
// happens in allergyGuardrails. These tests confirm the validator doesn't
// accidentally allow wrong-dish substitutes through the synonym map.

describe("validateVarietyOption — nut names do not create false cheesecake synonyms", () => {
  it("REJECTS 'Almond Cheese Tart' — no cheesecake keyword", () => {
    expect(validateVarietyOption(makeOpt("Almond Cheese Tart"), "dessert", "cheesecake", [])).toBe(false);
  });

  it("REJECTS 'Pistachio Cheese Spread' — not a cheesecake", () => {
    expect(validateVarietyOption(makeOpt("Pistachio Cheese Spread"), "dessert", "cheesecake", [])).toBe(false);
  });

  it("accepts 'Almond Cheesecake Bars' — contains 'cheesecake'", () => {
    expect(validateVarietyOption(makeOpt("Almond Cheesecake Bars"), "dessert", "cheesecake", [])).toBe(true);
  });
});

// ─── 5. Short / generic dish families (length guard) ────────────────────────

describe("validateVarietyOption — short dishFamily names skip the family check", () => {
  it("accepts any option when dishFamily is 3 chars or fewer (too ambiguous to validate)", () => {
    // e.g. "pie" is 3 chars — skips family check
    expect(validateVarietyOption(makeOpt("Strawberry Tart"), "dessert", "pie", [])).toBe(true);
  });
});
