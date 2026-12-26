import { scanForHiddenDietaryViolations, violatesDietaryConstraints } from "../services/allergyGuardrails";
import { validateDietaryRestriction, type DietaryMode } from "../services/guardrails/validators/dietaryRestrictionValidator";
import { evaluateRelationshipRules } from "../services/guardrails/rules/culturalRules";
import { enforceSafetyProfileSync } from "../services/safetyProfileService";
import { detectDietConflicts } from "../../client/src/utils/dietGuardClassifier";
import { buildComplianceSection, buildDietClassification, buildGuestEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";

jest.mock("../db", () => ({ db: {} }));

const recipe = (name: string, ingredients: string[], instructions: string[] = ["Cook the listed ingredients."]) => ({
  name, ingredients: ingredients.map(n => ({ name: n })), instructions,
});
const scan = (meal: ReturnType<typeof recipe>, extra: Record<string, unknown>) =>
  // The separate packaged-food quality rule is not under test here.
  scanGeneratedOutput(meal, { ...buildGuestEnvelope(), ...extra } as any, { generatorName: "fixture" })
    .violations.every(v => v.category === "whole-food-standard");
const diet = (meal: ReturnType<typeof recipe>, identity: string) => scan(meal, { dietaryIdentity: [identity] });

const plantPizza = recipe("Vegan Sausage Pizza", ["pizza dough", "tomato sauce", "plant-based mozzarella", "vegan sausage"],
  ["Crumble the sausage over the sauce.", "Melt the cheese and serve."]);
const coconutBacon = recipe("Coconut Bacon BLT", ["coconut bacon", "lettuce", "tomato", "sourdough bread"],
  ["Toast the bread, then layer the bacon with lettuce and tomato."]);
const jackfruit = recipe("Jackfruit Pulled Pork Tacos", ["young jackfruit", "barbecue spice", "corn tortillas", "cabbage"],
  ["Shred the jackfruit to resemble pulled pork and serve."]);
const oyster = recipe("Vegetable Stir-Fry", ["vegetarian oyster sauce", "broccoli", "oyster mushrooms", "rice"],
  ["Toss the vegetables with the oyster sauce."]);
const parmesan = recipe("Dairy-Free Pesto", ["basil", "dairy-free parmesan", "olive oil", "pine nuts"]);
const compatible = [plantPizza, coconutBacon, jackfruit, oyster, parmesan];

describe("compatible alternatives are not rejected for their names", () => {
  test.each(["vegan", "vegetarian", "halal", "kosher", "kosher-halal"])("%s recipes pass the output scan", identity => {
    for (const meal of compatible) expect([meal.name, diet(meal, identity)]).toEqual([meal.name, true]);
  });

  it("keeps the requested dish and cuisine name and ingredients untouched", () => {
    const before = JSON.stringify(jackfruit);
    diet(jackfruit, "vegan");
    expect(JSON.stringify(jackfruit)).toBe(before);
  });

  test.each(["vegan", "vegetarian", "pescatarian"] as DietaryMode[])("%s structured validator accepts them", mode => {
    for (const meal of compatible) expect([meal.name, validateDietaryRestriction(meal, mode).violations]).toEqual([meal.name, []]);
  });

  it("honours a no-pork avoidance", () => {
    for (const meal of compatible) expect([meal.name, scan(meal, { avoidances: ["pork"] })]).toEqual([meal.name, true]);
  });

  test.each([
    "turkey pepperoni", "turkey Italian sausage", "beef hot dog", "beef short ribs", "chicken breakfast sausage",
  ])("accepts the named source in %s for halal and kosher", ingredient => {
    const meal = recipe("Dinner", [ingredient, "potatoes", "olive oil"]);
    expect([diet(meal, "halal"), diet(meal, "kosher")]).toEqual([true, true]);
  });

  it("accepts a declared halal or kosher sausage only under that rule", () => {
    expect(diet(recipe("Dinner", ["halal sausage", "rice"]), "halal")).toBe(true);
    expect(diet(recipe("Dinner", ["kosher salami", "rye bread"]), "kosher")).toBe(true);
    expect(diet(recipe("Dinner", ["kosher sausage", "rice"]), "halal")).toBe(false);
    expect(diet(recipe("Dinner", ["sausage", "kosher salt"]), "kosher")).toBe(false);
  });

  it("does not read a plant sausage as meat for the kosher meat and dairy rule", () => {
    expect(diet(recipe("Pizza", ["dough", "mozzarella cheese", "vegan sausage"]), "kosher")).toBe(true);
    expect(evaluateRelationshipRules("", ["vegan sausage", "mozzarella cheese"], "Pizza", ["kosher"])).toEqual([]);
  });

  test.each([
    [["kale", "olive oil"], "Kale Salad"], [["chicken drumsticks", "salt"], "Roast Drumsticks"],
    [["beef hamburger patty", "bun"], "Hamburger"], [["portobello mushrooms", "rice vinegar"], "Stout-Free Stew"],
  ])("does not match a banned word inside another word: %s", (ingredients, name) => {
    const rules = evaluateRelationshipRules("", ingredients as string[], name as string, ["halal"])
      .filter(v => v.rule.id !== "halal-alcohol-block" || !name.includes("Stout"));
    expect(rules).toEqual([]);
  });
});

describe("prohibited and ambiguous ingredients stay blocked", () => {
  test.each(["pepperoni", "salami", "chorizo", "sausage", "Italian sausage", "hot dog", "bacon", "ham", "prosciutto",
    "pork pepperoni", "turkey and pork sausage", "mushroom bacon gravy", "pepperoni-style pork"])("halal and kosher reject %s", ingredient => {
    const meal = recipe("Pizza", ["dough", "tomato sauce", ingredient]);
    expect([diet(meal, "halal"), diet(meal, "kosher")]).toEqual([false, false]);
  });

  test.each([
    ["vegan", "vegetarian sausage"], ["vegan", "vegetarian cheese"], ["vegan", "vegetarian mayonnaise"],
    ["vegan", "non-vegan sausage"], ["vegetarian", "oyster sauce"], ["vegetarian", "vegetable oyster sauce"],
    ["vegetarian", "sausage"], ["vegan", "mozzarella"], ["kosher", "oyster sauce"],
  ])("%s rejects unproven %s", (identity, ingredient) => {
    expect(diet(recipe("Bowl", ["rice", ingredient]), identity)).toBe(false);
  });

  it("does not let one plant item excuse a real one", () => {
    expect(diet(recipe("Pizza", ["vegan sausage", "pork sausage"], ["Scatter the sausage."]), "halal")).toBe(false);
    expect(diet(recipe("Pizza", ["vegan sausage", "sausage"], ["Scatter the sausage."]), "vegetarian")).toBe(false);
    expect(diet(recipe("Pizza", ["vegan sausage", "dough"], ["Add pork sausage."]), "halal")).toBe(false);
    expect(diet(recipe("Pizza", ["vegan sausage", "dough"], ["Add bacon."]), "vegetarian")).toBe(false);
  });

  it("does not trust a dish name over the ingredients", () => {
    expect(diet(recipe("Jackfruit Pulled Pork", ["jackfruit", "pulled pork"]), "halal")).toBe(false);
    expect(diet(recipe("Coconut Bacon BLT", ["coconut", "bacon"]), "vegetarian")).toBe(false);
    expect(diet(recipe("Vegan Sausage Rolls", ["puff pastry", "sausage"]), "vegan")).toBe(false);
    expect(diet(recipe("Tacos", ["corn tortillas", "salsa"], ["Add pulled pork."]), "halal")).toBe(false);
  });

  it("accepts a sausage spice blend and a lentil sausage", () => {
    for (const identity of ["vegetarian", "halal", "kosher"]) {
      expect(diet(recipe("Bowl", ["lentils", "sausage seasoning"]), identity)).toBe(true);
    }
    expect(diet(recipe("Bowl", ["black bean chorizo", "rice"]), "vegan")).toBe(true);
  });

  it("does not excuse a style phrase that names no base", () => {
    expect(diet(recipe("Pizza", ["dough", "ground turkey"], ["Make the pepperoni-style topping."]), "halal")).toBe(false);
  });

  it("still blocks a homemade pepperoni-style topping made from pork", () => {
    expect(diet(recipe("Pepperoni Pizza", ["dough", "ground pork", "paprika"], ["Make pepperoni-style rounds."]), "halal")).toBe(false);
  });

  it("accepts a homemade pepperoni-style topping made from turkey", () => {
    expect(diet(recipe("Pepperoni Pizza", ["dough", "tomato", "ground turkey", "paprika"],
      ["Mix the turkey with paprika and bake pepperoni-style rounds."]), "halal")).toBe(true);
  });
});

describe("allergy, avoidance and labelling protections", () => {
  it("still applies allergies to plant alternatives", () => {
    expect(scan(recipe("Pizza", ["vegan sausage", "soy protein"]), { dietaryIdentity: ["vegan"], allergies: ["soy"] })).toBe(false);
    expect(scan(coconutBacon, { allergies: ["gluten"] })).toBe(false);
    expect(scan(parmesan, { allergies: ["tree nuts"] })).toBe(false);
    expect(scan(recipe("Stir-Fry", ["vegetarian oyster sauce", "oyster sauce", "rice"]), { allergies: ["shellfish"] })).toBe(false);
  });

  it("still honours a direct avoidance of the food itself", () => {
    expect(scan(plantPizza, { avoidances: ["sausage"] })).toBe(false);
  });

  it("does not excuse plant foods for carnivore", () => {
    expect(violatesDietaryConstraints("vegan sausage", ["carnivore"]).violates).toBe(true);
    expect(validateDietaryRestriction(plantPizza, "carnivore").isValid).toBe(false);
  });

  it("never states that halal or kosher certification was verified", () => {
    for (const identity of ["halal", "kosher"]) {
      const section = buildComplianceSection(recipe("Chicken Bowl", ["chicken", "rice"]), { ...buildGuestEnvelope(), dietaryIdentity: [identity] } as any);
      expect(section?.whyThisComplies).toContain("certification is not verified");
    }
  });

  it("marks a turkey pepperoni recipe pork free and a plain one not", () => {
    const envelope = { ...buildGuestEnvelope(), dietaryIdentity: ["halal"] } as any;
    expect(buildDietClassification(recipe("Pizza", ["turkey pepperoni"]), envelope)?.halalFlags?.porkFree).toBe(true);
    expect(buildDietClassification(recipe("Pizza", ["pepperoni"]), envelope)?.halalFlags?.porkFree).toBe(false);
  });

  it("keeps the hidden-ingredient blocks", () => {
    for (const hidden of ["gelatin", "lard", "white wine"]) {
      expect(scanForHiddenDietaryViolations(hidden, ["halal"]).length).toBeGreaterThan(0);
    }
  });
});

describe("requests made by plant name", () => {
  const request = (rule: string, text: string) => enforceSafetyProfileSync({
    userId: "fixture", allergies: [], dietaryRestrictions: [rule], healthConditions: [], avoidIngredients: [],
  } as any, text).result;

  test.each(["vegan", "vegetarian", "halal", "kosher"])("%s is not asked to adapt them", rule => {
    for (const text of ["coconut bacon BLT", "jackfruit pulled pork tacos", "tofu sausage scramble", "vegan sausage pizza"]) {
      expect([text, request(rule, text)]).toEqual([text, "SAFE"]);
    }
  });

  test.each(["vegan", "halal", "kosher"])("%s still adapts the real thing", rule => {
    for (const text of ["bacon BLT", "pulled pork tacos", "coconut bacon-wrapped pork"]) {
      expect([text, request(rule, text)]).toEqual([text, "DIET_ADAPT"]);
    }
  });

  it("applies the same names in the browser pre-check", () => {
    for (const rule of ["halal", "kosher", "vegan"] as const) {
      expect(detectDietConflicts("coconut bacon BLT", rule).hasConflict).toBe(false);
      expect(detectDietConflicts("bacon BLT", rule).hasConflict).toBe(true);
    }
    expect(detectDietConflicts("Kale salad with drumsticks", "halal").hasConflict).toBe(false);
  });
});
