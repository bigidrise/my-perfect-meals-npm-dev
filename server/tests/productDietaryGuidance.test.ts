import type {
  ProductCandidate,
  ProductEvidenceProvenance,
} from "../../shared/productCandidateContract";
import {
  assessProductDietaryGuidance,
} from "../services/productDiscovery/productDietaryGuidance";
import { assessDietaryDeclaration } from "../services/productDiscovery/productDietaryGuidance";

describe("Product dietary ingredient guidance", () => {
  test.each([
    ["vegan", "Durum wheat semolina, niacin, iron, thiamin mononitrate, riboflavin, folic acid"],
    ["vegan", "Black beans, water, salt"],
    ["vegan", "Rice, water"],
    ["vegan", "Almond milk, water, salt"],
    ["vegetarian", "Wheat flour, eggs, milk"],
    ["pescatarian", "Tuna, water, salt"],
  ])("%s: provides qualified guidance for %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("appears_compatible");
  });

  test.each([
    ["vegan", "Wheat flour, eggs"],
    ["vegan", "Milk, sugar"],
    ["vegan", "Wheat flour, butter"],
    ["vegan", "Soy protein, whey"],
    ["vegan", "Sugar, gelatin"],
    ["vegetarian", "Chicken broth, rice"],
    ["vegetarian", "Anchovies, olive oil"],
    ["pescatarian", "Beef broth, rice"],
    ["pescatarian", "Pork fat, beans"],
  ])("%s: identifies a conflict in %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("incompatible");
  });

  test.each([
    ["vegan", ""],
    ["vegan", "Natural flavors"],
    ["vegan", "Mono and diglycerides"],
    ["vegetarian", "Cheese, unspecified rennet"],
    ["vegan", "Ingredients unavailable"],
    ["vegan", "Unrecognized ingredient"],
    ["vegan", "Almond milk, natural flavors"],
    ["kosher", "Rice, water"],
  ])("%s: preserves uncertainty for %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("insufficient_information");
  });
});


describe("Expanded dietary declaration coverage", () => {
  test.each([
    ["vegan", "Frijoles negros, agua, sal"],
    ["vegan", "Arroz, agua, sal"],
    ["vegan", "Leche de almendras, agua, sal"],
    ["vegan", "Tomatoes, onions, garlic, olive oil"],
    ["vegan", "Tofu, water, salt"],
    ["vegan", "Peanut butter, salt"],
    ["vegan", "Soy lecithin, cocoa butter, sugar"],
    ["vegan", "Sunflower lecithin, sugar"],
    ["vegan", "Potatoes, olive oil, salt"],
    ["vegetarian", "Huevos, leche, sal"],
    ["pescatarian", "Atún, agua, sal"],
  ])("%s recognizes supported ingredients: %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("appears_compatible");
  });

  test.each([
    ["vegan", "Harina de trigo, huevos"],
    ["vegan", "Leche, azúcar"],
    ["vegan", "Mantequilla, sal"],
    ["vegan", "Rice, milk powder"],
    ["vegan", "Wheat flour, parmesan"],
    ["vegetarian", "Arroz, caldo de pollo"],
    ["vegetarian", "Rice, animal rennet"],
    ["vegetarian", "Rice, E120"],
    ["pescatarian", "Frijoles, grasa de cerdo"],
    ["pescatarian", "Rice, schmaltz"],
    ["vegan", "Almond milk, whey"],
    ["vegan", "Wheat flour (wheat, eggs), salt"],
  ])("%s recognizes explicit conflicts: %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("incompatible");
  });

  test.each([
    ["vegan", "Vegan cheese"],
    ["vegan", "Plant-based butter"],
    ["vegan", "Non-dairy cream"],
    ["vegan", "Natural flavors, rice"],
    ["vegan", "Sabores naturales, arroz"],
    ["vegan", "Bread"],
    ["vegan", "Pasta"],
    ["vegan", "Protein shake"],
    ["vegan", "Rice, E471"],
    ["vegan", "Rice, vitamin D3"],
    ["vegetarian", "Cheese, enzymes"],
    ["vegetarian", "Broth, rice"],
    ["pescatarian", "Gelatin, water"],
    ["vegan", "Rice. May contain milk."],
  ])("%s preserves unresolved ingredient uncertainty: %s", (diet, ingredients) => {
    expect(assessDietaryDeclaration(diet, ingredients).status)
      .toBe("insufficient_information");
  });
});


describe("Source-bound dietary guidance", () => {
  const provenance: ProductEvidenceProvenance = {
    source: "usda_branded",
    sourceRecordId: "record-1",
    observedAt: "2026-12-01T00:00:00Z",
    identityKey: "product-1",
    exactVariantMatch: true,
    barcode: "0123456789012",
    market: "US",
  };

  function candidate(
    statement = "Black beans, water, salt",
    overrides: Partial<ProductEvidenceProvenance> = {},
  ): ProductCandidate {
    return {
      identity: {
        key: "product-1",
        name: "Black Beans",
        brand: "Test Brand",
        variant: "Original",
        barcode: "0123456789012",
        market: "US",
        match: "exact_variant",
        provenance: { ...provenance },
      },
      facts: [{
        id: "ingredient-1",
        kind: "ingredients",
        statement,
        completeness: "unknown",
        provenance: { ...provenance, ...overrides },
      }],
    };
  }

  function status(product: ProductCandidate) {
    return assessProductDietaryGuidance(
      product, ["vegan"]
    )[0].status;
  }

  test("supports exact catalog evidence", () => {
    expect(status(candidate())).toBe("appears_compatible");
  });

  test("preserves original evidence", () => {
    const result = assessProductDietaryGuidance(
      candidate(), ["vegan"]
    )[0];

    expect(result.productKey).toBe("product-1");
    expect(result.evidence[0]).toEqual({
      factId: "ingredient-1",
      source: "usda_branded",
      sourceRecordId: "record-1",
      statement: "Black beans, water, salt",
      completeness: "unknown",
      observedAt: provenance.observedAt,
    });
  });

  test("recognizes prohibited ingredients", () => {
    expect(status(candidate("Black beans, pork fat")))
      .toBe("incompatible");
  });

  test("explicit conflicts take precedence", () => {
    const product = candidate();
    product.facts = [
      ...product.facts,
      ...candidate("Pork fat").facts.map(fact => ({
        ...fact, id: "ingredient-2",
      })),
    ];
    expect(status(product)).toBe("incompatible");
  });

  test("missing declarations preserve uncertainty", () => {
    const product = candidate();
    product.facts = [];
    expect(status(product)).toBe("insufficient_information");
  });

  test("partial declarations preserve uncertainty", () => {
    const product = candidate();
    product.facts[0].completeness = "partial";
    expect(status(product)).toBe("insufficient_information");
  });

  test("partial evidence can identify explicit conflicts", () => {
    const product = candidate("Pork fat");
    product.facts[0].completeness = "partial";
    expect(status(product)).toBe("incompatible");
  });

  test.each([
    { identityKey: "different-product" },
    { exactVariantMatch: false },
    { barcode: "9999999999999" },
    { market: "GB" },
    { sourceRecordId: "" },
    { source: "model_suggestion" },
    { source: "user_entered" },
    { captureConfidence: "low" },
    { source: "current_package_label", captureConfidence: "unknown" },
  ] as Partial<ProductEvidenceProvenance>[])(
    "preserves uncertainty for invalid provenance: %j",
    overrides => {
      expect(status(candidate(
        "Black beans, water, salt", overrides
      ))).toBe("insufficient_information");
    },
  );

  test("uncertain product identity", () => {
    const product = candidate();
    product.identity.match = "uncertain";
    expect(status(product)).toBe("insufficient_information");
  });

  test("conflicting research", () => {
    const product = candidate();
    product.research = [{
      source: "open_food_facts",
      result: "evidence_conflict",
    }];
    expect(status(product)).toBe("insufficient_information");
  });

  test("mixed valid and invalid evidence", () => {
    const product = candidate();
    product.facts = [
      ...product.facts,
      ...candidate("Rice, water", {
        identityKey: "different-product",
      }).facts.map(fact => ({
        ...fact, id: "ingredient-2",
      })),
    ];
    expect(status(product)).toBe("insufficient_information");
  });

  test("independent dietary identities", () => {
    expect(assessProductDietaryGuidance(
      candidate("Tuna, water, salt"),
      ["vegan", "vegetarian", "pescatarian"],
    ).map(result => result.status)).toEqual([
      "incompatible",
      "incompatible",
      "appears_compatible",
    ]);
  });

  test("deduplicates dietary identities", () => {
    expect(assessProductDietaryGuidance(
      candidate(), ["vegan", "Vegan", " VEGAN "]
    )).toHaveLength(1);
  });

  test("preserves unsupported dietary identities", () => {
    expect(assessProductDietaryGuidance(
      candidate(), ["kosher", "halal"]
    )).toEqual([]);
  });

  test("different compatible declarations preserve uncertainty", () => {
    const product = candidate();
    product.facts = [
      ...product.facts,
      ...candidate("Rice, water, salt").facts.map(fact => ({
        ...fact, id: "ingredient-2",
      })),
    ];
    expect(status(product)).toBe("insufficient_information");
  });

  test("equivalent declarations tolerate formatting differences", () => {
    const product = candidate();
    product.facts = [
      ...product.facts,
      ...candidate("BLACK BEANS, WATER, SALT.").facts.map(fact => ({
        ...fact, id: "ingredient-2",
      })),
    ];
    expect(status(product)).toBe("appears_compatible");
  });

  test("package label with unknown completeness preserves uncertainty", () => {
    const product = candidate("Black beans, water, salt", {
      source: "current_package_label",
      captureConfidence: "high",
    });
    expect(status(product)).toBe("insufficient_information");
  });

  test("complete high-confidence package label supports guidance", () => {
    const product = candidate("Black beans, water, salt", {
      source: "current_package_label",
      captureConfidence: "high",
    });
    product.facts[0].completeness = "complete";
    expect(status(product)).toBe("appears_compatible");
  });

  test("incomplete package label can identify explicit conflicts", () => {
    const product = candidate("Pork fat", {
      source: "current_package_label",
      captureConfidence: "high",
    });
    expect(status(product)).toBe("incompatible");
  });

  test("no dietary identity means no assessment", () => {
    expect(assessProductDietaryGuidance(
      candidate(), []
    )).toEqual([]);
  });
});
