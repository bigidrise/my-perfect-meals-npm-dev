import { translateProductVerificationWarning as translate } from "@/i18n/productVerificationCopy";

describe("Product verification warning localization", () => {
  test("preserves original English warnings", () => {
    const source = "Required ingredients (peanut) evidence is incomplete or unavailable.";
    expect(translate(source, "en")).toBe(source);
  });

  test("localizes historical assessment codes", () => {
    expect(translate("current_profile_reassessment_required", "en"))
      .toBe("Current profile reassessment required.");
    expect(translate("current_profile_reassessment_required", "es"))
      .toBe("Se requiere una nueva evaluación del perfil actual.");
    expect(translate("customer_profile_unavailable", "es"))
      .toBe("El perfil actual del cliente no está disponible.");
    expect(translate("current_profile_and_label_review", "es"))
      .toBe("Se requiere revisar el perfil actual y la etiqueta del envase.");
  });

  test.each([
    ["ingredients", "ingredientes"],
    ["declared_allergens", "alérgenos declarados"],
    ["precautionary_allergens", "advertencias sobre alérgenos"],
    ["nutrition", "información nutricional"],
    ["certification", "certificación"],
    ["processing", "procesamiento"],
  ])("localizes %s evidence without changing its target", (kind, label) => {
    const source = `Required ${kind} (test target) evidence is incomplete or unavailable.`;
    expect(translate(source, "es-MX"))
      .toBe(`La evidencia requerida sobre ${label} (test target) está incompleta o no está disponible.`);
  });

  test("localizes combined restriction warnings", () => {
    const source = "Reviewed checks aren't available for your allergy requirements (peanut) and the foods you avoid (shellfish) and your dietary requirements (vegan). This does not mean the product contains a restricted ingredient.";
    expect(translate(source, "es")).toBe(
      "No hay verificaciones revisadas disponibles para tus requisitos relacionados con alergias (peanut) y los alimentos que evitas (shellfish) y tus requisitos dietéticos (vegan). Esto no significa que el producto contenga un ingrediente restringido."
    );
  });

  test("preserves multiword restriction values", () => {
    const source = "Reviewed checks aren't available for the foods you avoid (macaroni and cheese). This does not mean the product contains a restricted ingredient.";
    expect(translate(source, "es")).toBe(
      "No hay verificaciones revisadas disponibles para los alimentos que evitas (macaroni and cheese). Esto no significa que el producto contenga un ingrediente restringido."
    );
  });

  test("localizes combined fixed warnings", () => {
    expect(translate(
      "Product verification is incomplete. Your current food profile could not be confirmed.",
      "es"
    )).toBe(
      "La verificación del producto está incompleta. No se pudo confirmar tu perfil alimentario actual."
    );
  });

  test("never suppresses an unfamiliar warning", () => {
    const source = "Unrecognized safety warning.";
    expect(translate(source, "es")).toBe(source);
  });
});
