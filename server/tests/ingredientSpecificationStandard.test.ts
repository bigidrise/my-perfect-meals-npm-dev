import {
  appliesIngredientSpecification,
  buildIngredientSpecificationPromptBlock,
  formatGroundMeatLeanRatio,
  validateIngredientSpecifications,
  type IngredientSpecInput,
  type IngredientSpecContext,
} from "../../shared/ingredientSpecificationStandard";

const generated: IngredientSpecContext = {
  sourceType: "generated_recipe",
  language: "en",
};

function codes(ingredient: IngredientSpecInput) {
  return validateIngredientSpecifications(
    [ingredient], generated
  ).map(finding => finding.code);
}

describe("Universal ingredient specification standard", () => {
  test("formats bare ground-meat ratios into package-style lean/fat labels idempotently (EN & ES)", () => {
    expect(formatGroundMeatLeanRatio("raw 93/7 ground turkey breast"))
      .toBe("raw 93% lean / 7% fat ground turkey breast");
    expect(formatGroundMeatLeanRatio("raw 85/15 ground beef (seasoned with salt and pepper)"))
      .toBe("raw 85% lean / 15% fat ground beef (seasoned with salt and pepper)");
    expect(formatGroundMeatLeanRatio("Ground Beef (93/7)"))
      .toBe("Ground Beef (93% lean / 7% fat)");
    expect(formatGroundMeatLeanRatio("carne molida de res cruda 93/7"))
      .toBe("carne molida de res cruda 93% magra / 7% grasa");
    const formatted = formatGroundMeatLeanRatio("raw 93% lean / 7% fat ground turkey breast");
    expect(formatted).toBe("raw 93% lean / 7% fat ground turkey breast");
    expect(codes({ name: formatted })).toEqual([]);
    expect(formatGroundMeatLeanRatio("1/2 cup bell peppers")).toBe("1/2 cup bell peppers");
  });

  test.each([
    "raw 93/7 ground beef",
    "raw 80/20 ground beef",
    "raw 93% lean ground beef",
    "raw 7% fat ground beef",
    "raw 99/1 ground turkey breast",
    "carne molida de res cruda 90/10",
    "raw boneless skinless chicken breast",
    "raw boneless skin-on duck breast",
    "raw beef sirloin, external fat removed",
    "raw pork tenderloin, trimmed",
    "raw beef ribeye, untrimmed",
    "whole milk",
    "2% milk",
    "full-fat Greek yogurt",
    "low-fat cottage cheese",
    "leche entera",
    "yogur descremado",
    "dry whole wheat lasagna noodles",
    "cooked brown rice",
    "garbanzos secos",
    "garbanzos cocidos",
    "canned drained chickpeas",
    "canned undrained chickpeas",
    "garbanzos enlatados sin escurrir",
    "canned tuna with liquid",
    "canned tomato puree",
    "chicken broth",
    "turkey bacon",
    "green beans",
    "rice flour",
    "ground black pepper",
    "vegan ground beef",
    "almond milk",
    "peanut butter",
  ])("accepts specified or exempt ingredient: %s", name => {
    expect(codes({ name })).toEqual([]);
  });

  test.each([
    ["lean ground beef", "ground_meat_ratio_missing"],
    ["raw 93/10 ground beef", "ground_meat_ratio_invalid"],
    ["raw 110% lean ground beef", "ground_meat_ratio_invalid"],
    ["raw 93/7 ground beef 80/20", "ground_meat_ratio_invalid"],
    ["raw 93/7 ground beef 20% fat", "ground_meat_ratio_invalid"],
    ["raw 93/7 ground turkey", "ground_poultry_identity_missing"],
    ["ground meat", "meat_species_missing"],
    ["steak", "meat_species_missing"],
    ["chicken", "meat_cut_missing"],
    ["raw boneless chicken breast", "poultry_skin_state_missing"],
    ["raw skinless chicken breast", "meat_bone_state_missing"],
    ["raw beef sirloin", "meat_trim_state_missing"],
    ["boneless skinless chicken breast", "meat_weight_basis_missing"],
    ["raw cooked chicken breast", "ingredient_form_conflict"],
    ["raw skinless skin-on chicken breast", "ingredient_form_conflict"],
    ["raw boneless bone-in chicken breast", "ingredient_form_conflict"],
    ["raw beef sirloin trimmed untrimmed", "ingredient_form_conflict"],
    ["Greek yogurt", "dairy_fat_spec_missing"],
    ["cottage cheese", "dairy_fat_spec_missing"],
    ["whole wheat lasagna noodles", "staple_form_missing"],
    ["dry cooked rice", "ingredient_form_conflict"],
    ["canned chickpeas", "canned_drain_state_missing"],
    ["canned drained undrained beans", "ingredient_form_conflict"],
    ["garbanzos enlatados", "canned_drain_state_missing"],
  ])("flags %s with %s", (name, expected) => {
    expect(codes({ name })).toContain(expected);
  });

  test.each([
    { name: "avocado oil", quantity: 2, unit: "tbsp" },
    { name: "olive oil", quantity: "1/2", unit: "tsp" },
    { name: "butter", amount: 10, unit: "g" },
    { name: "aceite de oliva", amount: 15, unit: "ml" },
  ])("accepts measured cooking fat: %j", ingredient => {
    expect(codes(ingredient)).toEqual([]);
  });

  test.each([
    { name: "olive oil" },
    { name: "olive oil", quantity: "as needed" },
    { name: "avocado oil", quantity: 1, unit: "drizzle" },
    { name: "butter", quantity: 0, unit: "tbsp" },
    { name: "butter", quantity: -1, unit: "g" },
    { name: "olive oil", quantity: Infinity, unit: "ml" },
    { name: "olive oil", quantity: 2, amount: 3, unit: "tbsp" },
  ])("flags unmeasured cooking fat: %j", ingredient => {
    expect(codes(ingredient)).toContain("oil_measurement_missing");
  });

  test("accepts structured ingredient specification notes", () => {
    expect(codes({
      name: "chicken breast",
      notes: "raw, boneless, skinless",
    })).toEqual([]);
  });

  test("detects contradictions between name and notes", () => {
    expect(codes({
      name: "raw chicken breast",
      notes: "cooked, boneless, skinless",
    })).toContain("ingredient_form_conflict");
  });

  test("does not treat cooking instructions as weight evidence", () => {
    expect(codes({
      name: "boneless skinless chicken breast",
      preparationNote: "Cook until fully cooked",
    })).toContain("meat_weight_basis_missing");
  });

  test.each(["external_food", "unknown"] as const)(
    "does not apply generated recipe checks to %s",
    sourceType => {
      const context = { sourceType };
      expect(appliesIngredientSpecification(context)).toBe(false);
      expect(buildIngredientSpecificationPromptBlock(context)).toBe("");
      expect(validateIngredientSpecifications(
        [{ name: "ground beef" }], context
      )).toEqual([]);
    }
  );

  test("preserves original ingredients without mutation", () => {
    const ingredients = Object.freeze([
      Object.freeze({ name: "lean ground beef", quantity: 12, unit: "oz" }),
      Object.freeze({ name: "lasagna noodles", quantity: 4, unit: "oz" }),
    ]);

    const before = JSON.stringify(ingredients);
    const findings = validateIngredientSpecifications(ingredients, generated);

    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].ingredientName).toBe("lean ground beef");
    expect(JSON.stringify(ingredients)).toBe(before);
  });

  test("pediatric context does not impose adult lean preferences", () => {
    const context = { ...generated, pediatric: true };
    expect(validateIngredientSpecifications(
      [{ name: "raw 80/20 ground beef" }], context
    )).toEqual([]);

    expect(buildIngredientSpecificationPromptBlock(context))
      .toContain("without imposing adult fat restrictions");
  });

  test("provides Spanish guidance and repair messages", () => {
    const context = { ...generated, language: "es" as const };

    expect(buildIngredientSpecificationPromptBlock(context))
      .toContain("ESTÁNDAR DE ESPECIFICACIÓN DE INGREDIENTES");

    expect(validateIngredientSpecifications(
      [{ name: "arroz" }], context
    )[0].repairHint).toContain("Especifica");
  });

  test("preserves existing clinical authority", () => {
    const prompt = buildIngredientSpecificationPromptBlock({
      ...generated,
      sodiumSensitive: true,
      sugarSensitive: true,
      potassiumOrRenalSensitive: true,
    });

    expect(prompt).toContain("existing clinical policy");
    expect(prompt).toContain("added sugars from total sugars");
    expect(prompt).toContain("potassium-based salt substitutes");
    expect(prompt).toContain("without appropriate clinical authorization");
  });

  test("does not duplicate findings for one ingredient", () => {
    const findings = codes({
      name: "raw cooked skinless skin-on chicken breast",
    });
    expect(new Set(findings).size).toBe(findings.length);
  });
});

describe("Ingredient specification recognition edge cases", () => {
  test.each([
    "tuna steak",
    "salmon steak",
    "cauliflower steak",
    "tofu steak",
    "roast vegetables",
    "filete de atun",
    "bistec de coliflor",
  ])("does not impose land-meat rules on %s", name => {
    expect(codes({ name })).toEqual([]);
  });

  test.each([
    "raw -93/7 ground beef",
    "raw 93/-7 ground beef",
    "raw -93% lean ground beef",
    "raw -7% fat ground beef",
  ])("rejects negative ratios: %s", name => {
    expect(codes({ name })).toContain("ground_meat_ratio_invalid");
  });

  test.each([
    "100% organic Greek yogurt",
    "100% natural cottage cheese",
    "200% milk",
    "yogur 100% natural",
  ])("rejects unrelated or invalid dairy percentages: %s", name => {
    expect(codes({ name })).toContain("dairy_fat_spec_missing");
  });

  test.each([
    "olive oil, for cooking",
    "extra virgin olive oil, divided",
    "avocado oil for frying",
    "aceite de oliva para cocinar",
    "butter, as needed",
  ])("requires measurable cooking fat: %s", name => {
    expect(codes({ name })).toContain("oil_measurement_missing");
  });

  test("unrelated notes do not change ingredient identity", () => {
    expect(codes({
      name: "zucchini",
      notes: "serve with chicken and rice",
    })).toEqual([]);
  });

  test("unrelated notes cannot exempt actual ground meat", () => {
    expect(codes({
      name: "raw ground beef",
      notes: "serve with chicken broth",
    })).toContain("ground_meat_ratio_missing");
  });

  test("measured oil remains valid with descriptive qualifiers", () => {
    expect(codes({
      name: "olive oil, divided",
      quantity: 2,
      unit: "tbsp",
    })).toEqual([]);
  });

  test("Spanish repair messages preserve correct accents", () => {
    const findings = validateIngredientSpecifications(
      [{ name: "carne molida de res cruda" }],
      { ...generated, language: "es" }
    );

    expect(findings.find(
      finding => finding.code === "ground_meat_ratio_missing"
    )?.repairHint).toContain("proporción");
  });

  test("reports all missing whole-meat specifications in a single pass for 'sirloin steak'", () => {
    const found = codes({ name: "sirloin steak" });
    expect(found).toEqual(
      expect.arrayContaining([
        "meat_species_missing",
        "meat_weight_basis_missing",
        "meat_trim_state_missing",
      ])
    );
    expect(found).not.toContain("meat_cut_missing");
    expect(codes({ name: "raw trimmed beef sirloin steak" })).toEqual([]);
  });

  test("reports species, cut, weight basis, and trim state simultaneously for bare 'steak' and Spanish 'bistec'", () => {
    const expectedAllFour = [
      "meat_species_missing",
      "meat_weight_basis_missing",
      "meat_cut_missing",
      "meat_trim_state_missing",
    ];
    expect(codes({ name: "steak" })).toEqual(expect.arrayContaining(expectedAllFour));

    const esFindings = validateIngredientSpecifications(
      [{ name: "bistec" }],
      { ...generated, language: "es" }
    );
    expect(esFindings.map(f => f.code)).toEqual(expect.arrayContaining(expectedAllFour));
    expect(esFindings.every(f => f.repairHint.length > 0)).toBe(true);
  });

  test("reports species and trim state simultaneously for 'raw lean sirloin steak'", () => {
    const found = codes({ name: "raw lean sirloin steak" });
    expect(found).toEqual(
      expect.arrayContaining(["meat_species_missing", "meat_trim_state_missing"])
    );
    expect(found).not.toContain("meat_weight_basis_missing");
    expect(found).not.toContain("meat_cut_missing");
  });

  test("reports species, ratio, and weight basis simultaneously for 'ground meat' and 'carne molida'", () => {
    const expected = [
      "meat_species_missing",
      "ground_meat_ratio_missing",
      "meat_weight_basis_missing",
    ];
    expect(codes({ name: "ground meat" })).toEqual(expect.arrayContaining(expected));

    const esFindings = validateIngredientSpecifications(
      [{ name: "carne molida" }],
      { ...generated, language: "es" }
    );
    expect(esFindings.map(f => f.code)).toEqual(expect.arrayContaining(expected));
  });

  test.each([
    "cauliflower steak",
    "tuna steak",
    "tofu steak",
    "mushroom steak",
  ])("exempts non-meat steak %s from meat species checks", name => {
    expect(codes({ name })).toEqual([]);
  });
});
