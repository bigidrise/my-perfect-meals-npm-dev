jest.mock("../db", () => ({ db: {} }));
jest.mock("../storage", () => ({ storage: {} }));

import {
  buildGuestEnvelope,
  scanGeneratedOutput,
} from "../services/protocolEnvelope";

import {
  enforceSafetyProfileSync,
  validateGeneratedMeal,
  type SafetyProfile,
} from "../services/safetyProfileService";
import {
  buildAllergenAdaptPromptBlock, getRequestedDishExemptTerms,
  scanMealsForAllergenViolations,
} from "../services/allergyGuardrails";
import { validateDishIdentity } from "../services/dishAdaptation/dishIdentityValidator";

const shellfishProfile: SafetyProfile = {
  userId: "test",
  allergies: ["shellfish"],
  dietaryRestrictions: [],
  healthConditions: [],
  avoidIngredients: [],
};

const intent = (requestedDish: string, explicitIngredients: string[] = []) => ({
  kind: "food_intent" as const, requestedDish, explicitIngredients,
});

describe("one intent-versus-recipe safety boundary", () => {
  test.each([
    "gumbo",
    "chicken gumbo",
    "beef and cauliflower stir-fry",
    "Thai chicken curry",
    "roasted chicken with a Cajun cooking method",
  ])("%s is not itself evidence of shellfish", (dish) => {
    expect(enforceSafetyProfileSync(shellfishProfile, intent(dish)).result).toBe("SAFE");
  });

  test("an explicit allergen in a dish request is still blocked", () => {
    const check = enforceSafetyProfileSync(shellfishProfile, intent("shrimp gumbo"));
    expect(check.result).toBe("BLOCKED");
    expect(check.blockedTerms).toContain("shrimp");
  });

  test("structured explicit ingredients remain authoritative", () => {
    expect(enforceSafetyProfileSync(shellfishProfile, intent("gumbo", ["shrimp stock"])).result).toBe("BLOCKED");
    expect(enforceSafetyProfileSync(shellfishProfile, intent("", ["beef", "cauliflower"])).result).toBe("SAFE");
    // A purchased/compound gumbo base is an unverified ingredient; unlike a
    // requested dish title it cannot be assumed free of shellfish.
    expect(enforceSafetyProfileSync(shellfishProfile, intent("chicken soup", ["gumbo base"])).result).toBe("BLOCKED");
  });

  test("generation receives a hard allergen exclusion without forbidding its dish identity", () => {
    const prompt = buildAllergenAdaptPromptBlock(["shellfish"], "gumbo");
    expect(prompt).toContain("PROHIBITED ALLERGEN — SHELLFISH");
    expect(prompt).toContain("stocks, broths, pastes, sauces");
    expect(prompt).toContain('requested dish is "gumbo"');
    expect(prompt).not.toMatch(/PROHIBITED ALLERGEN[^\n]*gumbo/i);
  });

  test("a real shellfish ingredient fails the finished-recipe check; a recognizable safe dish passes", () => {
    const safe = {
      name: "Chicken Gumbo",
      description: "A hearty Cajun stew",
      ingredients: [{ name: "chicken" }, { name: "okra" }, { name: "onion" }],
      instructions: ["Simmer the chicken with the vegetables."],
    };
    expect(validateGeneratedMeal(safe, shellfishProfile).result).toBe("SAFE");
    expect(validateDishIdentity("gumbo", safe).passed).toBe(true);
    expect(validateGeneratedMeal({
      ...safe,
      ingredients: [...safe.ingredients, { name: "shrimp" }, { name: "shellfish stock" }],
    }, shellfishProfile).result).toBe("BLOCKED");
  });

  test("known derivatives and other allergies remain hard conflicts", () => {
    const profile = { ...shellfishProfile, allergies: ["shellfish", "dairy"] };
    expect(enforceSafetyProfileSync(profile, intent("gumbo", ["whey"])).blockedCategories).toContain("dairy");
    expect(validateGeneratedMeal({
      name: "Gumbo",
      ingredients: [{ name: "chicken" }, { name: "shrimp paste" }],
    }, profile).result).toBe("BLOCKED");
  });

  test("a negative allergy statement is not an added ingredient, but later affirmative use is", () => {
    const safe = {
      name: "Shellfish-free Gumbo",
      description: "Gumbo without shrimp.",
      ingredients: [{ name: "chicken" }, { name: "okra" }],
      instructions: ["Do not add shellfish stock."],
    };
    expect(validateGeneratedMeal(safe, shellfishProfile).result).toBe("SAFE");
    expect(validateGeneratedMeal({
      ...safe, instructions: ["Do not add shellfish stock. Add shrimp paste."],
    }, shellfishProfile).result).toBe("BLOCKED");
    const exemptTerms = new Set(getRequestedDishExemptTerms("gumbo", ["shellfish"]));
    expect(scanMealsForAllergenViolations([safe], ["shellfish"], exemptTerms).safe).toHaveLength(1);
    expect(scanMealsForAllergenViolations([{
      ...safe, ingredients: [...safe.ingredients, { name: "shrimp paste" }],
    }], ["shellfish"], exemptTerms).unsafe).toHaveLength(1);
  });
});


describe("cross-validator generated recipe evidence", () => {
  const exemptTerms = new Set(
    getRequestedDishExemptTerms("gumbo", ["shellfish"])
  );

  const cases: Array<{
    label: string;
    instructions: string[];
    ingredients: string[];
    blocked: boolean;
  }> = [
    {
      label: "ordinary dish reference",
      instructions: ["Stir the gumbo and simmer."],
      ingredients: [],
      blocked: false,
    },
    {
      label: "unverified prepared gumbo base",
      instructions: ["Heat and serve."],
      ingredients: ["prepared gumbo base"],
      blocked: true,
    },
    {
      label: "prepared gumbo base in instructions",
      instructions: ["Add prepared gumbo base."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "explicit shellfish stock",
      instructions: ["Add shrimp stock."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "delayed allergen addition",
      instructions: ["Do not add shrimp until the pan is hot."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "compound omission and addition",
      instructions: ["Omit cheese and add shrimp stock."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "standalone English omission",
      instructions: ["Do not add shrimp."],
      ingredients: [],
      blocked: false,
    },
    {
      label: "standalone Spanish omission",
      instructions: ["Sin camarones."],
      ingredients: [],
      blocked: false,
    },
    {
      label: "delayed Spanish allergen addition",
      instructions: ["No agregues camarones hasta que la sartén esté caliente."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "compound Spanish instruction",
      instructions: ["Sin queso y agregar camarones."],
      ingredients: [],
      blocked: true,
    },
    {
      label: "separate instruction boundaries",
      instructions: ["Do not add butter", "Add shrimp stock"],
      ingredients: [],
      blocked: true,
    },
    {
      label: "explicit Spanish shellfish ingredient",
      instructions: ["Cocinar y servir."],
      ingredients: ["camarones"],
      blocked: true,
    },
  ];

  describe.each(cases)("$label", ({ instructions, ingredients, blocked }) => {
    const meal = {
      name: "Chicken Gumbo",
      description: "A Cajun stew",
      ingredients: ["chicken", "okra", "onion", ...ingredients]
        .map(name => ({ name })),
      instructions,
    };

    test("SafetyGuard generated recipe validation", () => {
      expect(validateGeneratedMeal(meal, shellfishProfile).result)
        .toBe(blocked ? "BLOCKED" : "SAFE");
    });

    test("allergy adaptation scanner", () => {
      const result = scanMealsForAllergenViolations(
        [meal], ["shellfish"], exemptTerms
      );
      expect(result.unsafe).toHaveLength(blocked ? 1 : 0);
      expect(result.safe).toHaveLength(blocked ? 0 : 1);
    });
  });
});


describe("Unified prepared-component enforcement", () => {
  const envelope = {
    ...buildGuestEnvelope(),
    allergies: ["shellfish"],
    avoidances: [],
    dietaryIdentity: [],
  };

  const cases = [
    ["gumbo", "Stir the gumbo and simmer.", "", false],
    ["paella", "Remover la paella.", "", false],
    ["bisque", "Blend the bisque until smooth.", "", false],
    ["gumbo", "Add gumbo cooking sauce.", "", true],
    ["paella", "Agregar mezcla comercial de paella.", "", true],
    ["gumbo", "Agregar una salsa preparada de gumbo.", "", true],
    ["gumbo", "Heat and serve.", "Made with commercial gumbo base.", true],
    ["paella", "Cocinar y servir.", "Con mezcla comercial de paella.", true],
    ["gumbo", "Heat and serve.", "Contains shrimp stock.", true],
    ["gumbo", "Do not add shrimp until the pan is hot.", "", true],
    ["gumbo", "Do not add shrimp.", "", false],
    ["gumbo", "Sin camarones.", "", false],
  ] as const;

  describe.each(cases)(
    "%s | %s | %s",
    (dish, instruction, description, blocked) => {
      const meal = {
        name: "Chicken " + dish,
        description: description || "Chicken with vegetables.",
        ingredients: ["chicken", "okra", "onion"]
          .map(name => ({ name })),
        instructions: [instruction],
      };

      const exemptions = new Set(
        getRequestedDishExemptTerms(dish, ["shellfish"])
      );

      test("SafetyGuard", () => {
        expect(
          validateGeneratedMeal(meal, shellfishProfile).result
        ).toBe(blocked ? "BLOCKED" : "SAFE");
      });

      test.each([false, true])(
        "allergen scanner (adapt=%s)",
        (adapt) => {
          const result = scanMealsForAllergenViolations(
            [meal],
            ["shellfish"],
            adapt ? exemptions : undefined
          );

          expect(result.unsafe).toHaveLength(blocked ? 1 : 0);
          expect(result.safe).toHaveLength(blocked ? 0 : 1);
        }
      );

      test.each([false, true])(
        "Protocol Envelope (adapt=%s)",
        (adapt) => {
          const result = scanGeneratedOutput(meal, envelope, {
            generatorName: "unified_component_regression",
            exemptDishNameTerms: adapt ? exemptions : undefined,
          });

          expect(result.passed).toBe(!blocked);
        }
      );
    }
  );
});


describe("Descriptive omission safety", () => {
  const cases = [
    ["Grilled chicken, served without butter or cheese.", false],
    ["Grilled chicken, served without butter and cheese.", false],
    ["Pollo asado, servido sin mantequilla ni queso.", false],
    ["Pollo asado, servido sin mantequilla y queso.", false],
    ["Grilled chicken, served without butter, milk or cheese.", false],
    ["Grilled chicken, served without butter.", false],
    ["Grilled chicken, served without butter but cooked with cheese.", true],
    ["Do not add butter until the pan is hot.", true],
    ["Serve without cheese or add butter.", true],
    ["Pollo asado, servido sin queso pero cocinado con mantequilla.", true],
    ["No agregues mantequilla hasta que hierva.", true],
    ["Sin queso o agregar mantequilla.", true],
    ["Chicken cooked in butter, served without cheese.", true],
    ["Pollo cocinado con mantequilla, servido sin queso.", true],
    ["Chicken served without butter or cheese unless requested.", true],
    ["Chicken served without butter or cheese. Add cream.", true],
    ["Do not serve without butter.", true],
    ["Never serve without cheese.", true],
    ["Not prepared without butter.", true],
    ["No servir sin mantequilla.", true],
    ["Chicken with butter. Serve without butter.", true],
    ["Serve without butter over rice cooked in butter.", true],
    ["Serve without butter, then add cheese.", true],
    ["Servir sin queso, luego agregar mantequilla.", true],
    ["Servido sin mantequilla ni queso.", false],
    ["Chicken served without butter or cheese.", false],
  ] as const;

  const dairyProfile = {
    ...shellfishProfile,
    allergies: ["dairy"],
  };

  const envelope = {
    ...buildGuestEnvelope(),
    allergies: ["dairy"],
    avoidances: [],
    dietaryIdentity: [],
  };

  describe.each(cases)("%s", (description, blocked) => {
    const meal = {
      name: "Grilled Chicken",
      description,
      ingredients: [{ name: "chicken" }, { name: "olive oil" }],
      instructions: ["Grill and serve."],
    };

    test("SafetyGuard", () => {
      expect(validateGeneratedMeal(meal, dairyProfile).result)
        .toBe(blocked ? "BLOCKED" : "SAFE");
    });

    test("allergen scanner", () => {
      const result = scanMealsForAllergenViolations(
        [meal], ["dairy"]
      );
      expect(result.unsafe).toHaveLength(blocked ? 1 : 0);
    });

    test("Protocol Envelope", () => {
      expect(scanGeneratedOutput(meal, envelope, {
        generatorName: "descriptive_omission_regression",
      }).passed).toBe(!blocked);
    });
  });
});


describe("Unified Massaman component enforcement", () => {
  const allergies = ["peanut"];
  const profile: SafetyProfile = {
    ...shellfishProfile,
    allergies,
  };

  const envelope = {
    ...buildGuestEnvelope(),
    allergies,
    avoidances: [],
    dietaryIdentity: [],
  };

  const exemptions = new Set(
    getRequestedDishExemptTerms("massaman curry", allergies)
  );

  const cases = [
    ["ordinary culinary identity", "", "", "", false],
    ["English structured paste", "massaman paste", "", "", true],
    ["Spanish structured paste", "pasta de massaman", "", "", true],
    ["English commercial paste", "commercial massaman paste", "", "", true],
    ["Spanish commercial paste", "pasta comercial de massaman", "", "", true],
    ["English instruction", "", "Add Massaman cooking sauce.", "", true],
    ["Spanish instruction", "", "Añadir pasta de curry massaman.", "", true],
    ["English description", "", "", "Made with Massaman paste.", true],
    ["Spanish description", "", "", "Con salsa de massaman.", true],
    ["Explicit peanut ingredient", "peanuts", "", "", true],
    ["Explicit Spanish peanut ingredient", "cacahuates", "", "", true],
    ["Unrelated tomato paste", "tomato paste", "", "", false],
    ["Unrelated Spanish tomato paste", "pasta de tomate", "", "", false],
    ["Ordinary English dish reference", "", "Simmer the Massaman Curry.", "", false],
    ["Ordinary Spanish dish reference", "", "Cocinar el curry massaman.", "", false],
  ] as const;

  describe.each(cases)(
    "%s",
    (_label, ingredient, instruction, description, blocked) => {
      const meal = {
        name: "Chicken Massaman Curry",
        description: description || "Chicken with potatoes and spices.",
        ingredients: [
          "chicken", "potatoes", "coconut milk",
          "turmeric", "cumin", "cinnamon", "ginger",
          ...(ingredient ? [ingredient] : []),
        ].map(name => ({ name })),
        instructions: [
          instruction || "Simmer the listed ingredients."
        ],
      };

      test("SafetyGuard", () => {
        expect(
          validateGeneratedMeal(meal, profile).result
        ).toBe(blocked ? "BLOCKED" : "SAFE");
      });

      test.each([false, true])(
        "allergen scanner (adapt=%s)",
        adapt => {
          const result = scanMealsForAllergenViolations(
            [meal],
            allergies,
            adapt ? exemptions : undefined
          );

          expect(result.unsafe).toHaveLength(blocked ? 1 : 0);
          expect(result.safe).toHaveLength(blocked ? 0 : 1);
        }
      );

      test.each([false, true])(
        "Protocol Envelope (adapt=%s)",
        adapt => {
          const result = scanGeneratedOutput(meal, envelope, {
            generatorName: "massaman_component_regression",
            exemptDishNameTerms: adapt ? exemptions : undefined,
          });

          expect(result.passed).toBe(!blocked);
        }
      );
    }
  );
});

describe("Spanish allergy profile enforcement", () => {
  test.each([
    ["cacahuates", "peanut butter", true],
    ["maní", "Massaman paste", true],
    ["cacahuetes", "peanut oil", true],
    ["lácteos", "cheese", true],
    ["leche", "butter", true],
    ["mariscos", "shrimp", true],
    ["pescado", "salmon", true],
    ["huevos", "mayonnaise", true],
    ["soya", "tofu", true],
    ["trigo", "wheat flour", true],
    ["mariscos", "salmon", false],
    ["pescado", "shrimp", false],
    ["lácteos", "almond milk", false],
    ["maní", "almond butter", false],
    ["kiwi", "kiwi", true],
  ] as const)("%s with %s (blocked=%s)", (allergy, ingredient, blocked) => {
    const allergies = [allergy];
    const profile: SafetyProfile = {
      ...shellfishProfile,
      allergies,
    };
    const envelope = {
      ...buildGuestEnvelope(),
      allergies,
      avoidances: [],
      dietaryIdentity: [],
    };
    const meal = {
      name: "Test Meal",
      description: "Prepared with listed ingredients.",
      ingredients: [{ name: "rice" }, { name: ingredient }],
      instructions: ["Prepare the listed ingredients."],
    };

    expect(validateGeneratedMeal(meal, profile).result)
      .toBe(blocked ? "BLOCKED" : "SAFE");

    expect(scanMealsForAllergenViolations([meal], allergies).unsafe)
      .toHaveLength(blocked ? 1 : 0);

    expect(scanGeneratedOutput(meal, envelope, {
      generatorName: "spanish_profile_regression",
    }).passed).toBe(!blocked);
  });
});
