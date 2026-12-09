import {
  getawayProtectedEnglish,
  getawayApprovedTranslations,
  resolveGetawayLocalizedMessage,
  type ApprovedGetawayTranslation,
} from "../../shared/getawayProtectedMessages";

const key = "getaway.glp1FatCeiling" as const;
const source = getawayProtectedEnglish[key];
const fallback = "Original English clinical warning.";
const message = { key, params: { fat: 20, limit: 12 } };

const approved: ApprovedGetawayTranslation = {
  sourceText: source,
  translation: "Límite GLP-1: {{limit}} g. Grasa estimada: {{fat}} g.",
  reviewer: "Synthetic test reviewer",
  reviewedAt: "2026-12-08",
};

function catalog(overrides: Partial<ApprovedGetawayTranslation> = {}) {
  return { es: { [key]: { ...approved, ...overrides } } };
}

describe("Protected Getaway localization", () => {
  it("retains English when no approved translation exists in a catalog", () => {
    expect(resolveGetawayLocalizedMessage("es", message, fallback, { es: {} }))
      .toBe(fallback);
  });

  it("resolves verified Tier 1, Tier 2, and Tier 3 Spanish Getaways translations in Development", () => {
    expect(
      resolveGetawayLocalizedMessage("es", message, fallback),
    ).toBe(
      "La cantidad estimada de grasa de una comida (20 g) supera tu límite activo de grasa por comida para GLP-1 (12 g).",
    );
    expect(
      resolveGetawayLocalizedMessage(
        "es",
        { key: "getaway.menu_evidence_notice" },
        getawayProtectedEnglish["getaway.menu_evidence_notice"],
      ),
    ).toBe(
      "Ideas de comidas orientativas, no platos de un menú verificado. No se han verificado los restaurantes, los platos, los ingredientes, la preparación, la disponibilidad ni la información nutricional. Confírmalo con el personal del establecimiento, especialmente si tienes alergias o requisitos clínicos.",
    );
    expect(
      resolveGetawayLocalizedMessage(
        "es",
        { key: "getaway.ingredientCaution" },
        getawayProtectedEnglish["getaway.ingredientCaution"],
      ),
    ).toBe(
      "No se ha verificado la lista completa de ingredientes del restaurante. Estas son sugerencias prácticas para comer fuera, no una confirmación de que cumplan con el protocolo antiinflamatorio. Pregunta por la preparación, las salsas y las sustituciones.",
    );
    expect(
      resolveGetawayLocalizedMessage(
        "en",
        { key: "getaway.menu_evidence_notice" },
        getawayProtectedEnglish["getaway.menu_evidence_notice"],
      ),
    ).toBe(getawayProtectedEnglish["getaway.menu_evidence_notice"]);
  });

  it.each(["en", "en-US", "fr", "it", "constructor", "__proto__"])(
    "retains English for unsupported or English locale %s",
    language => {
      expect(resolveGetawayLocalizedMessage(language, message, fallback, catalog()))
        .toBe(fallback);
    },
  );

  it.each(["es", "es-MX", "es-ES"])(
    "renders approved translations for %s with reordered parameters",
    language => {
      expect(resolveGetawayLocalizedMessage(language, message, fallback, catalog()))
        .toBe("Límite GLP-1: 12 g. Grasa estimada: 20 g.");
    },
  );

  it.each([
    { sourceText: "Outdated English source" },
    { reviewer: "" },
    { reviewer: "   " },
    { reviewedAt: "" },
    { translation: "" },
    { translation: "Grasa estimada: {{fat}} g." },
    { translation: "{{fat}} {{limit}} {{unexpected}}" },
    { translation: "{{fat}} {{fat}} {{limit}}" },
    { translation: "{{fat}} {{limit}} {{broken" },
    { translation: "{{fat}} {{limit}} getaway.glp1FatCeiling" },
  ])("rejects invalid approval or translation: %j", overrides => {
    expect(resolveGetawayLocalizedMessage("es", message, fallback, catalog(overrides)))
      .toBe(fallback);
  });

  it.each([
    { fat: 20 },
    { fat: "", limit: 12 },
    { fat: "   ", limit: 12 },
    { fat: NaN, limit: 12 },
    { fat: Infinity, limit: 12 },
  ])("rejects invalid interpolation parameters: %j", params => {
    expect(resolveGetawayLocalizedMessage(
      "es", { key, params }, fallback, catalog(),
    )).toBe(fallback);
  });

  it("preserves valid zero-valued parameters", () => {
    expect(resolveGetawayLocalizedMessage(
      "es", { key, params: { fat: 0, limit: 12 } }, fallback, catalog(),
    )).toBe("Límite GLP-1: 12 g. Grasa estimada: 0 g.");
  });

  it.each(["unknown.message", "constructor", "__proto__", "toString"])(
    "preserves the fallback for unknown message key %s",
    unknownKey => {
      expect(resolveGetawayLocalizedMessage(
        "es", { key: unknownKey }, fallback, catalog(),
      )).toBe(fallback);
    },
  );

  it("requires approved nested thyroid labels", () => {
    const thyroidKey = "thyroid.hardBlock" as const;
    const labelKey = "thyroid.alcohol" as const;
    const thyroidMessage = {
      key: thyroidKey,
      params: { labelKey },
    };

    const thyroidEntry: ApprovedGetawayTranslation = {
      ...approved,
      sourceText: getawayProtectedEnglish[thyroidKey],
      translation: "Restricción: {{label}}",
    };

    const labelEntry: ApprovedGetawayTranslation = {
      ...approved,
      sourceText: getawayProtectedEnglish[labelKey],
      translation: "Alcohol",
    };

    expect(resolveGetawayLocalizedMessage(
      "es", thyroidMessage, fallback,
      { es: { [thyroidKey]: thyroidEntry } },
    )).toBe(fallback);

    expect(resolveGetawayLocalizedMessage(
      "es", thyroidMessage, fallback,
      { es: {
        [thyroidKey]: thyroidEntry,
        [labelKey]: labelEntry,
      } },
    )).toBe("Restricción: Alcohol");
  });
});
