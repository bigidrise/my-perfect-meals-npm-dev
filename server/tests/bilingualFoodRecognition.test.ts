import {
  normalizeFoodRecognitionText,
  expandFoodRecognitionTerms,
  containsFoodRecognitionTerm,
  normalizeSpanishPlantCompounds,
} from "../../shared/bilingualFoodRecognition";

describe("Bilingual food recognition", () => {
  test.each([
    ["MANÍ", "mani"],
    ["Camarón", "camaron"],
    ["Salmón", "salmon"],
    ["Atún", "atun"],
    ["Lácteos", "lacteos"],
    ["Marañón", "marañon"],
    ["Piñón", "piñon"],
    ["Castaña", "castaña"],
    ["Cáñamo", "cañamo"],
    ["  TRIGO  ", "trigo"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeFoodRecognitionText(input)).toBe(expected);
  });

  test.each([
    ["peanut", "cacahuate"],
    ["peanut", "cacahuete"],
    ["peanut", "mani"],
    ["peanuts", "cacahuates"],
    ["peanut butter", "mantequilla de mani"],
    ["shrimp", "camaron"],
    ["shrimp", "camarones"],
    ["shrimp", "gambas"],
    ["milk", "leche"],
    ["cheese", "queso"],
    ["eggs", "huevos"],
    ["salmon", "salmon"],
    ["wheat", "trigo"],
    ["soy", "soja"],
    ["soy", "soya"],
    ["almonds", "almendras"],
    ["cashew", "marañon"],
    ["pine nut", "piñon"],
    ["chestnut", "castaña"],
  ])("expands %s to include %s", (english, spanish) => {
    const terms = expandFoodRecognitionTerms([english]);
    expect(terms).toContain(english);
    expect(terms).toContain(spanish);
  });

  test("preserves unknown original terms", () => {
    expect(expandFoodRecognitionTerms(["custom ingredient"]))
      .toEqual(["custom ingredient"]);
  });

  test("does not duplicate recognition terms", () => {
    const terms = expandFoodRecognitionTerms(["peanut", "peanut"]);
    expect(terms.length).toBe(new Set(terms).size);
  });

  test("keeps fish and shellfish recognition distinct", () => {
    expect(expandFoodRecognitionTerms(["fish"]))
      .not.toContain("mariscos");
    expect(expandFoodRecognitionTerms(["shellfish"]))
      .not.toContain("pescado");
  });

  test("does not equate peanuts with tree nuts", () => {
    expect(expandFoodRecognitionTerms(["peanut"]))
      .not.toContain("almendra");
    expect(expandFoodRecognitionTerms(["almond"]))
      .not.toContain("mani");
  });

  test("does not mutate the original vocabulary", () => {
    const original = Object.freeze(["milk", "peanut"]);
    expandFoodRecognitionTerms(original);
    expect(original).toEqual(["milk", "peanut"]);
  });
});

describe("Unicode-aware food recognition matching", () => {
  test.each([
    ["Camarón", "camaron"],
    ["SALMÓN", "salmon"],
    ["Mantequilla de maní", "mani"],
    ["Arroz con camarones", "camarones"],
    ["Chicken with queso", "queso"],
    ["Leche de almendras", "almendras"],
    ["Aceite de ajonjolí", "ajonjoli"],
    ["Marañón", "marañon"],
    ["(trigo)", "trigo"],
    ["pollo, queso, arroz", "queso"],
    ["2% milk", "2% milk"],
    ["cacahuates", "cacahuates"],
  ])("recognizes %s using %s", (text, term) => {
    expect(containsFoodRecognitionTerm(text, term)).toBe(true);
  });

  test.each([
    ["shellfish", "fish"],
    ["eggplant", "egg"],
    ["butternut", "butter"],
    ["cacahuates", "cacahuate"],
    ["quesadilla", "queso"],
    ["manifiesto", "mani"],
    ["lechuga", "leche"],
    ["pollo", ""],
    ["mariscos", "mar"],
    ["salmonella", "salmon"],
    ["piñones", "piñon"],
    ["abc", ".*"],
  ])("does not falsely match %s using %s", (text, term) => {
    expect(containsFoodRecognitionTerm(text, term)).toBe(false);
  });
});

describe("Spanish plant compound recognition", () => {
  test.each([
    ["leche de almendras", "almond milk"],
    ["leche de soja", "soy milk"],
    ["leche de soya", "soy milk"],
    ["leche de avena", "oat milk"],
    ["leche de coco", "coconut milk"],
    ["leche de arroz", "rice milk"],
    ["leche de anacardos", "cashew milk"],
    ["leche de marañón", "cashew milk"],
    ["mantequilla de maní", "peanut butter"],
    ["mantequilla de cacahuate", "peanut butter"],
    ["mantequilla de cacahuete", "peanut butter"],
    ["crema de almendras", "almond cream"],
    ["LECHE DE AVELLANAS", "hazelnut milk"],
    ["leche de pistachos", "pistachio milk"],
    ["mantequilla de nueces", "walnut butter"],
  ])("recognizes %s as %s", (input, expected) => {
    expect(normalizeSpanishPlantCompounds(input)).toBe(expected);
  });

  test.each([
    ["leche de vaca", "leche de vaca"],
    ["leche de cabra", "leche de cabra"],
    ["mantequilla de leche", "mantequilla de leche"],
    ["crema de leche", "crema de leche"],
    ["leche de origen desconocido", "leche de origen desconocido"],
    ["leche de almendras con leche de vaca",
      "almond milk con leche de vaca"],
    ["mantequilla de maní con leche",
      "peanut butter con leche"],
    ["leche de soja y queso",
      "soy milk y queso"],
    ["leche de almendras y camarones",
      "almond milk y camarones"],
    ["leche de almendrasextra",
      "leche de almendrasextra"],
  ])("preserves independent or unknown evidence in %s",
    (input, expected) => {
      expect(normalizeSpanishPlantCompounds(input)).toBe(expected);
  });

  test("preserves the original ingredient record", () => {
    const ingredient = Object.freeze({
      name: "Leche de almendras",
      quantity: 200,
      unit: "ml",
    });

    expect(normalizeSpanishPlantCompounds(ingredient.name))
      .toBe("almond milk");

    expect(ingredient).toEqual({
      name: "Leche de almendras",
      quantity: 200,
      unit: "ml",
    });
  });

  test("compound recognition is idempotent", () => {
    const once = normalizeSpanishPlantCompounds(
      "Leche de almendras y mantequilla de maní"
    );

    expect(normalizeSpanishPlantCompounds(once)).toBe(once);
  });
});

describe("Expanded bilingual dietary vocabulary", () => {
  test.each([
    ["beef", "carne de bovino"],
    ["pork", "chancho"],
    ["pork", "cochino"],
    ["pork", "carne de puerco"],
    ["chicken", "carne de pollo"],
    ["turkey", "carne de pavo"],
    ["duck", "pato"],
    ["venison", "venado"],
    ["bison", "bisonte"],
    ["rabbit", "conejo"],
    ["quail", "codorniz"],
    ["chicken", "gallina"],
    ["hake", "merluza"],
    ["tilapia", "tilapia"],
    ["crayfish", "cangrejo de rio"],
    ["chorizo", "chorizo"],
    ["salami", "salami"],
    ["pepperoni", "peperoni"],
    ["sausage", "salchichon"],
    ["lard", "grasa de cerdo"],
    ["pork fat", "grasa de cerdo"],
    ["pork fat", "grasa de puerco"],
    ["bone broth", "caldo de huesos"],
    ["condensed milk", "leche condensada"],
    ["evaporated milk", "leche evaporada"],
    ["cream cheese", "queso crema"],
    ["yogurt", "yogurt"],
    ["yogurt", "yogur"],
  ])("recognizes %s using %s", (english, spanish) => {
    const terms = expandFoodRecognitionTerms([english]);

    expect(terms.some(term =>
      containsFoodRecognitionTerm(spanish, term)
    )).toBe(true);
  });

  test.each([
    ["beef", "carne molida"],
    ["beef", "filete"],
    ["pork", "chorizo"],
    ["pork", "salchicha"],
    ["pork", "gelatina"],
    ["pork", "manteca"],
    ["beef", "caldo de huesos"],
    ["beef", "grasa animal"],
    ["fish", "mariscos"],
    ["shrimp", "pescado"],
    ["milk", "leche de origen desconocido"],
  ])("does not infer an unsupported source: %s / %s",
    (english, spanish) => {
      const terms = expandFoodRecognitionTerms([english]);

      if (english === "milk") {
        expect(terms).not.toContain(spanish);
      } else {
        expect(terms.some(term =>
          containsFoodRecognitionTerm(spanish, term)
        )).toBe(false);
      }
    }
  );
});

describe("Regional vocabulary precision", () => {
  test.each([
    ["crayfish", "cangrejos de río"],
    ["sausage", "salchichones"],
    ["cream cheese", "queso crema"],
  ])("recognizes %s using %s", (english, spanish) => {
    expect(expandFoodRecognitionTerms([english]).some(term =>
      containsFoodRecognitionTerm(spanish, term)
    )).toBe(true);
  });

  test("does not classify every spreadable cheese as cream cheese", () => {
    expect(expandFoodRecognitionTerms(["cream cheese"]).some(term =>
      containsFoodRecognitionTerm("queso de untar", term)
    )).toBe(false);
  });

  test("preserves general cheese recognition for spreadable cheese", () => {
    expect(expandFoodRecognitionTerms(["cheese"]).some(term =>
      containsFoodRecognitionTerm("queso de untar", term)
    )).toBe(true);
  });
});

describe("Shared multilingual culinary normalization", () => {
  test.each([
    ["Mediterranean pasta", "mediterranean pasta"],
    ["Cajun gumbo", "cajun gumbo"],
    ["Lasaña de res", "lasaña de res"],
    ["Pollo al limón", "pollo al limon"],
    ["  Carne   molida  ", "carne molida"],
    ["Chicken, breast!", "chicken breast"],
    ["93/7", "93 7"],
  ])("normalizes %s without losing culinary identity", async (input, expected) => {
    const { normalizeCulinaryWords } = await import("../../shared/bilingualFoodRecognition");
    expect(normalizeCulinaryWords(input)).toBe(expected);
  });

  test("preserves the distinction between ñ and n", async () => {
    const { normalizeCulinaryWords } = await import("../../shared/bilingualFoodRecognition");
    expect(normalizeCulinaryWords("piña")).not.toBe(normalizeCulinaryWords("pina"));
  });

  test("recognizes chicken in both language directions", async () => {
    const { expandCulinaryRecognitionTerms } = await import("../../shared/bilingualFoodRecognition");
    expect(expandCulinaryRecognitionTerms(["chicken"])).toContain("pollo");
    expect(expandCulinaryRecognitionTerms(["pollo"])).toContain("chicken");
  });
});
