import { evaluateWholeFoodCandidate, fromScratchComponentGuidance, withSubstitutionNotice } from "../services/wholeFoodStandard";
import { scanGeneratedOutput, buildGuestEnvelope } from "../services/protocolEnvelope";

const rows = (...names: string[]) => names.map(name => ({ name, quantity: "1", unit: "oz" }));
const homemade: any = {
  name: "Pepperoni Pizza",
  ingredients: rows("all-purpose flour", "instant yeast", "tomato", "ground turkey", "smoked paprika", "fennel seed"),
  instructions: ["For the turkey pepperoni-style topping, mix the turkey with the spices and bake thin rounds.", "Top the pizza and bake."],
};
const blocked = (meal: any) => evaluateWholeFoodCandidate(meal).shouldBlock;
const passes = (meal: any, extra: object) =>
  scanGeneratedOutput(meal, { ...buildGuestEnvelope(), ...extra } as any, { generatorName: "test" }).passed;

describe("from-scratch components keep the requested dish", () => {
  it("accepts a made pepperoni-style topping under the dish's own name", () => {
    expect(blocked(homemade)).toBe(false);
  });

  it("treats a component made in an earlier step as made, not bought", () => {
    expect(blocked({ ...homemade, instructions: [...homemade.instructions, "Arrange the prepared pepperoni-style slices."] })).toBe(false);
  });

  it("reads an ingredient's purpose note as a purpose, not a product", () => {
    expect(blocked({ ...homemade, ingredients: [...homemade.ingredients, { name: "firm tofu", notes: "crumbled for pepperoni-style topping" }] })).toBe(false);
  });

  it("reads a comparison in the directions as a comparison, not a product", () => {
    expect(blocked({ ...homemade, instructions: ["Shape the seasoned turkey into rounds to resemble pepperoni."] })).toBe(false);
  });

  it.each([
    ["a listed pepperoni-style product", { ...homemade, ingredients: rows("flour", "pepperoni-style slices") }],
    ["a listed packaged pepperoni", { ...homemade, ingredients: rows("flour", "pepperoni") }],
    ["a listed packaged turkey pepperoni", { ...homemade, ingredients: rows("flour", "turkey pepperoni") }],
    ["a product named only in an ingredient note", { ...homemade, ingredients: [{ name: "topping", notes: "pepperoni" }] }],
    ["store-bought in the directions", { ...homemade, instructions: [...homemade.instructions, "Add store-bought pepperoni."] }],
    ["an unlisted pepperoni added in the directions", { ...homemade, instructions: ["Top with pepperoni and bake."] }],
    ["only the dish name claiming homemade", { name: "Homemade Pepperoni Pizza", ingredients: rows("flour"), instructions: ["Make the homemade pizza with pepperoni."] }],
    ["a menu item with no recipe", { name: "Pepperoni Pizza" }],
    ["a packaged product", { ...homemade, isPackagedProduct: true }],
    ["a restaurant item", { ...homemade, preparationEvidence: "unknown" }],
  ])("still rejects %s", (_label, meal) => {
    expect(blocked(meal)).toBe(true);
  });

  it.each([
    ["Homemade Chicken Nuggets", ["chicken breast", "breadcrumbs"]],
    ["Homemade Protein Bar", ["rolled oats", "peanut butter"]],
    ["Chilaquiles", ["corn tortillas", "salsa verde"]],
  ])("accepts %s made from ingredients", (name, names) => {
    expect(blocked({ name, ingredients: rows(...names), instructions: ["Shape chicken nuggets, protein bar or tortilla chips and bake."] })).toBe(false);
  });

  // Being homemade never removes a mandatory rule.
  it.each([
    ["a shellfish allergy", { allergies: ["shellfish"] }, "shrimp"],
    ["a dairy allergy", { allergies: ["dairy"] }, "mozzarella cheese"],
    ["a vegan diet", { dietaryIdentity: ["vegan"] }, "ground turkey"],
    ["a vegetarian diet", { dietaryIdentity: ["vegetarian"] }, "ground beef"],
    ["a halal diet", { dietaryIdentity: ["halal"] }, "ground pork"],
    ["a kosher diet", { dietaryIdentity: ["kosher"] }, "pork fat"],
    ["a pork avoidance", { avoidances: ["pork"] }, "pork shoulder"],
    ["a halal diet with a packaged pepperoni", { dietaryIdentity: ["halal"] }, "pepperoni"],
  ])("keeps %s", (_label, envelope, ingredient) => {
    expect(passes({ ...homemade, ingredients: [...homemade.ingredients, ...rows(ingredient)] }, envelope)).toBe(false);
  });

  it("accepts a source-named topping where pork is not allowed, but not an unnamed one", () => {
    const named = { ...homemade, name: "Turkey Pepperoni-Style Pizza", ingredients: rows("flour", "ground turkey") };
    named.description = withSubstitutionNotice(named, "pepperoni pizza");
    expect(passes(named, { avoidances: ["pork"] })).toBe(true);
    // The dish name is still read by the pork rule.
    expect(passes({ ...named, name: "Pepperoni Pizza" }, { avoidances: ["pork"] })).toBe(false);
    expect(passes({ ...named, instructions: ["Make the pepperoni-style topping."] }, { avoidances: ["pork"] })).toBe(false);
  });

  it("directs generation only when the member asked for the food", () => {
    expect(fromScratchComponentGuidance("pepperoni pizza from scratch")).toContain("pepperoni-style");
    expect(fromScratchComponentGuidance("pepperoni pizza", ["vegan"])).toContain("plant-based cheese");
    expect(fromScratchComponentGuidance("pepperoni pizza", ["keto"])).not.toContain("plant-based cheese");
    expect(fromScratchComponentGuidance("pizza sin peperoni")).toBe("");
    expect(fromScratchComponentGuidance("pizza without pepperoni")).toBe("");
    expect(fromScratchComponentGuidance("insalata di peperoni")).toBe("");
    expect(fromScratchComponentGuidance("margherita pizza")).toBe("");
  });

  it("says what the topping really is", () => {
    expect(withSubstitutionNotice(homemade, "pepperoni pizza")).toContain("not a packaged cured meat");
    expect(withSubstitutionNotice({ ingredients: rows("tofu"), instructions: ["Bake."] }, "pepperoni pizza"))
      .toContain("different topping");
    expect(withSubstitutionNotice(homemade, "pizza de peperoni", "es")).toContain("desde cero");
    expect(withSubstitutionNotice({ description: "Fresh." }, "margherita pizza")).toBe("Fresh.");
  });
});
