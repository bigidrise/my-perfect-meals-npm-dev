import { FoodMeaningV1Schema, resolveExplicitProteinFoodMeanings } from "../../shared/foodMeaning";
import { proteinSourceIngredientText } from "../../shared/semanticDietaryIngredients";
import { scanForHiddenDietaryViolations, violatesDietaryConstraints } from "../services/allergyGuardrails";
import { buildGuestEnvelope, enforceBeforeGenerate, filterMealsByProtocol, scanGeneratedOutput } from "../services/protocolEnvelope";
import { enforceSafetyProfileSync } from "../services/safetyProfileService";

jest.mock("../db", () => ({ db: {} }));

const originalEnv = process.env.NODE_ENV;
beforeEach(() => { process.env.NODE_ENV = "development"; });
afterEach(() => {
  if (originalEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalEnv;
});

const meal = (protein: string) => ({
  name: "Scrambled eggs, turkey bacon, hash",
  ingredients: [{ name: "eggs" }, { item: protein }, "potatoes", "olive oil"],
  instructions: ["Scramble the eggs and cook the listed ingredients."],
});
const envelope = () => ({ ...buildGuestEnvelope(), avoidances: ["pork"] });
const profile = (dietaryRestrictions: string[] = [], allergies: string[] = []) => ({
  userId: "fixture-only", dietaryRestrictions, allergies,
  healthConditions: [], avoidIngredients: [],
});

describe("Development protein-source FoodMeaning", () => {
  test.each(["turkey bacon", "beef bacon", "chicken sausage", "turkey sausage", "beef ham"])(
    "preserves %s as an explicit compound identity before applying pork rules", ingredient => {
      const identities = resolveExplicitProteinFoodMeanings(ingredient);
      expect(identities).toHaveLength(1);
      expect(FoodMeaningV1Schema.parse(identities[0].meaning).concept.canonicalName).toBe(ingredient);
      expect(scanForHiddenDietaryViolations(ingredient, [], ["pork"])).toEqual([]);
      expect(violatesDietaryConstraints(ingredient, ["no pork"]).violates).toBe(false);
      expect(enforceSafetyProfileSync(profile(["no pork"]), ingredient).result).toBe("SAFE");
    },
  );

  test.each(["pork bacon", "pork sausage", "pork belly", "lard", "pancetta", "prosciutto"])(
    "continues blocking actual pork: %s", ingredient => {
      expect(scanForHiddenDietaryViolations(ingredient, [], ["pork"]).length).toBeGreaterThan(0);
      expect(scanGeneratedOutput(meal(ingredient), envelope()).passed).toBe(false);
    },
  );

  test.each(["bacon", "sausage", "turkey-flavored bacon", "turkey\nbacon", `turkey${" ".repeat(500)}bacon`])(
    "does not grant permission for an unspecified source: %s", ingredient => {
      const result = scanForHiddenDietaryViolations(ingredient, [], ["pork"]);
      expect(result.length).toBeGreaterThan(0);
      expect(result.some(violation => /no specified meat source/.test(violation.reason))).toBe(true);
      expect(scanGeneratedOutput(meal(ingredient), envelope()).passed).toBe(false);
    },
  );

  test.each([
    "turkey bacon and pork fat", "beef bacon with pork casing",
    "turkey bacon | pork bacon", "turkey bacon and regular bacon",
    "beef and pork bacon",
  ])("keeps mixed or separate forbidden ingredients visible: %s", ingredient => {
    expect(scanForHiddenDietaryViolations(ingredient, [], ["pork"]).length).toBeGreaterThan(0);
  });

  test("a turkey-bacon title never sanitizes a pork ingredient", () => {
    expect(scanGeneratedOutput(meal("pork bacon"), envelope()).passed).toBe(false);
  });

  test("direct product avoidance and red-meat avoidance remain independent", () => {
    expect(scanForHiddenDietaryViolations("turkey bacon", [], ["bacon"]).length).toBeGreaterThan(0);
    expect(scanForHiddenDietaryViolations("chicken sausage", [], ["sausage"]).length).toBeGreaterThan(0);
    expect(scanForHiddenDietaryViolations("beef bacon", [], ["red meat"]).length).toBeGreaterThan(0);
    expect(enforceSafetyProfileSync(profile(["no red meat"]), "beef bacon").result).toBe("DIET_ADAPT");
  });

  test.each(["vegan", "vegetarian", "pescatarian"])("does not make turkey bacon compatible with %s", diet => {
    expect(violatesDietaryConstraints("turkey bacon", [diet]).violates).toBe(true);
    expect(scanGeneratedOutput(meal("turkey bacon"), {
      ...envelope(), dietaryIdentity: [diet],
    }).passed).toBe(false);
  });

  test("allergy scanning still examines the original ingredients and derivatives", () => {
    const result = scanGeneratedOutput(meal("turkey bacon, peanut oil"), {
      ...envelope(), allergies: ["peanut"],
    });
    expect(result.passed).toBe(false);
    expect(result.violations.some(v => v.category.startsWith("allergy:"))).toBe(true);
    expect(enforceSafetyProfileSync(profile(["no pork"], ["peanut"]), "turkey bacon with peanut oil").result).toBe("BLOCKED");
  });

  test("kosher meat/dairy and halal alcohol safeguards remain active", () => {
    expect(scanForHiddenDietaryViolations("turkey bacon and dairy cheese", ["kosher"])
      .some(v => v.term === "meat + dairy combination")).toBe(true);
    expect(scanForHiddenDietaryViolations("turkey bacon and wine", ["halal"]).length).toBeGreaterThan(0);
  });

  test("source spans never conceal other ingredients or interpret chicken-fried steak as chicken", () => {
    expect(proteinSourceIngredientText("Turkey-Bacon | pork fat | chicken fried steak"))
      .toBe("turkey | pork fat | chicken fried steak");
  });

  test.each(["create_with_chef", "craving_creator", "create_a_dish"])(
    "%s shared output gate accepts qualified bacon but rejects actual and unknown pork sources", generatorName => {
      for (const protein of ["turkey bacon", "beef bacon"]) {
        const result = scanGeneratedOutput(meal(protein), envelope(), { generatorName });
        expect(result.violations.filter(v => v.category === "pork")).toEqual([]);
        expect(result.passed).toBe(true);
      }
      for (const protein of ["pork bacon", "bacon"]) {
        expect(scanGeneratedOutput(meal(protein), envelope(), { generatorName }).passed).toBe(false);
      }
    },
  );

  test("the shared creator filtering adapter preserves permitted candidates only", () => {
    const result = filterMealsByProtocol(
      [meal("turkey bacon"), meal("beef bacon"), meal("pork bacon"), meal("bacon")],
      envelope(), { generatorName: "craving_creator" },
    );
    expect(result).toHaveLength(2);
    expect(result.map(candidate => candidate.ingredients[1])).toEqual([
      { item: "turkey bacon" }, { item: "beef bacon" },
    ]);
  });

  test("the generation prompt distinguishes protein identity without weakening other rules", () => {
    const result = enforceBeforeGenerate(envelope(), { generatorName: "create_with_chef" });
    expect(result.combined).toContain("FOOD IDENTITY — PROTEIN SOURCE");
    expect(result.combined).toContain("does not override");
  });

  test("Production enforces the same protein-source dietary protections", () => {
    process.env.NODE_ENV = "production";

    for (const ingredient of ["turkey bacon", "beef bacon", "chicken sausage"]) {
      expect(scanForHiddenDietaryViolations(ingredient, [], ["pork"])).toEqual([]);
      expect(enforceSafetyProfileSync(profile(["no pork"]), ingredient).result).toBe("SAFE");
      expect(scanGeneratedOutput(meal(ingredient), envelope()).passed).toBe(true);
    }

    for (const ingredient of ["pork bacon", "pork sausage", "bacon", "sausage", "turkey bacon with pork fat"]) {
      expect(scanForHiddenDietaryViolations(ingredient, [], ["pork"]).length).toBeGreaterThan(0);
      expect(scanGeneratedOutput(meal(ingredient), envelope()).passed).toBe(false);
    }

    expect(scanForHiddenDietaryViolations("turkey bacon", [], ["bacon"]).length).toBeGreaterThan(0);
    expect(enforceBeforeGenerate(envelope(), { generatorName: "create_with_chef" }).combined)
      .toContain("FOOD IDENTITY — PROTEIN SOURCE");
  });
});

describe("Spanish explicit protein-source FoodMeaning", () => {
  test.each([
    ["tocino de pavo", "turkey", "turkey bacon"],
    ["salchicha de pollo", "chicken", "chicken sausage"],
    ["jamón de pavo", "turkey", "turkey ham"],
    ["jamon de pavo", "turkey", "turkey ham"],
    ["tocino de res", "beef", "beef bacon"],
    ["chorizo de pavo", "turkey", "turkey chorizo"],
    ["tocino de cerdo", "pork", "pork bacon"],
    ["salchicha de cerdo", "pork", "pork sausage"],
  ])("recognizes %s as an explicit protein identity",
    (ingredient, source, canonicalName) => {
      const identities =
        resolveExplicitProteinFoodMeanings(ingredient);

      expect(identities).toHaveLength(1);
      expect(identities[0].proteinSource).toBe(source);
      expect(identities[0].meaning.concept.canonicalName)
        .toBe(canonicalName);
      expect(identities[0].meaning.originalText)
        .toBe(ingredient);
      expect(identities[0].meaning.concept.source)
        .toBe("semantic_inference");
    }
  );

  test.each([
    "tocino",
    "salchicha",
    "jamón",
    "tocino sabor a pavo",
    "tocino de\npavo",
    `tocino de${" ".repeat(500)}pavo`,
  ])("does not infer an unspecified protein source: %s",
    ingredient => {
      expect(resolveExplicitProteinFoodMeanings(ingredient))
        .toEqual([]);
    }
  );

  test("preserves separate ingredients and mixed languages", () => {
    expect(proteinSourceIngredientText(
      "tocino de pavo | pork fat | chicken sausage"
    )).toBe("turkey | pork fat | chicken");
  });

  test("preserves additional Spanish pork ingredients", () => {
    expect(proteinSourceIngredientText(
      "tocino de pavo con grasa de cerdo"
    )).toBe("turkey con grasa de cerdo");
  });
});

describe("Bilingual protein-source boundary protection", () => {
  test.each([
    ["panceta de pavo", "turkey"],
    ["salchichas de pollo", "chicken"],
    ["jamón de vacuno", "beef"],
    ["chorizo de ternera", "veal"],
    ["salchicha de cordero", "lamb"],
    ["jamón de pato", "duck"],
    ["tocino de puerco", "pork"],
    ["TOCINO DE PAVO", "turkey"],
  ])("recognizes additional explicit vocabulary: %s",
    (ingredient, source) => {
      const identities =
        resolveExplicitProteinFoodMeanings(ingredient);

      expect(identities).toHaveLength(1);
      expect(identities[0].proteinSource).toBe(source);
      expect(identities[0].start).toBe(0);
      expect(identities[0].end).toBe(ingredient.length);
    }
  );

  test.each([
    "turkey chorizo de cerdo",
    "chicken salami de puerco",
    "pork chorizo de pavo",
    "beef pepperoni de cerdo",
  ])("preserves ambiguous overlapping identities: %s",
    ingredient => {
      expect(resolveExplicitProteinFoodMeanings(ingredient))
        .toEqual([]);

      expect(proteinSourceIngredientText(ingredient))
        .toBe(ingredient);
    }
  );

  test("preserves independent non-overlapping identities", () => {
    expect(proteinSourceIngredientText(
      "turkey bacon | salchicha de pollo | tocino de cerdo"
    )).toBe("turkey | chicken | pork");
  });
});
