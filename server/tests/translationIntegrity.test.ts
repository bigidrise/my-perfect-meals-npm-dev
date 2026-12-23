import {
  validateTranslationIntegrity,
  hasMatchingTranslationPlaceholders,
  hasMalformedPlaceholders,
} from "../../shared/translationIntegrity";

describe("Universal translation integrity", () => {
  const source = "Estimated amount: {{amount}} g.";

  const validate = (
    translation: string,
    recordedSourceText = source,
    sourceText = source,
  ) => validateTranslationIntegrity({
    sourceText,
    recordedSourceText,
    translation,
  });

  test("accepts structurally valid Spanish translation", () => {
    expect(validate("Cantidad estimada: {{amount}} g."))
      .toEqual({ valid: true, issues: [] });
  });

  test("supports future languages without feature-specific logic", () => {
    expect(validate("Quantité estimée : {{amount}} g.").valid)
      .toBe(true);
    expect(validate("Quantità stimata: {{amount}} g.").valid)
      .toBe(true);
  });

  test("rejects empty source", () => {
    expect(validate("Texto", "", "").issues)
      .toContain("empty_source");
  });

  test.each(["", " ", "\n"])(
    "rejects empty translation: %j",
    translation => {
      expect(validate(translation).issues)
        .toContain("empty_translation");
    },
  );

  test("rejects stale source identity", () => {
    expect(validate(
      "Cantidad estimada: {{amount}} g.",
      "Previous amount: {{amount}} g.",
    ).issues).toContain("stale_source");
  });

  test.each([
    "Cantidad estimada.",
    "Cantidad estimada: {{quantity}} g.",
    "Cantidad estimada: {{amount}} {{extra}} g.",
    "Cantidad estimada: {{amount}} {{amount}} g.",
  ])("rejects placeholder mismatch: %s", translation => {
    expect(validate(translation).issues)
      .toContain("placeholder_mismatch");
  });

  test.each([
    "{{amount",
    "amount}}",
    "{{ amount }}",
    "{{}}",
    "{{{amount}}}",
    "{amount}",
    "${amount}",
  ])("rejects invalid placeholder syntax: %s", text => {
    expect(hasMatchingTranslationPlaceholders(
      "{{amount}}", text,
    )).toBe(false);
  });

  test("permits language-specific placeholder ordering", () => {
    expect(hasMatchingTranslationPlaceholders(
      "{{amount}} exceeds {{limit}}",
      "El límite de {{limit}} es inferior a {{amount}}",
    )).toBe(true);
  });

  test("preserves repeated placeholder counts", () => {
    expect(hasMatchingTranslationPlaceholders(
      "{{amount}} and {{amount}}",
      "{{amount}}",
    )).toBe(false);
  });

  test("detects unresolved double braces", () => {
    expect(hasMalformedPlaceholders("{{ amount }}"))
      .toBe(true);
  });

  test("structural validity is not semantic certification", () => {
    expect(validate("Unrelated text: {{amount}} g.").valid)
      .toBe(true);
  });
});


describe("Protected translation tokens", () => {
  const validate = (
    sourceText: string,
    translation: string,
    protectedTokens: string[],
  ) => validateTranslationIntegrity({
    sourceText,
    recordedSourceText: sourceText,
    translation,
    protectedTokens,
  });

  test("preserves clinical identifiers", () => {
    expect(validate(
      "GLP-1 guidance",
      "Orientación sobre GLP-1",
      ["GLP-1"],
    ).valid).toBe(true);
  });

  test("rejects altered clinical identifiers", () => {
    expect(validate(
      "GLP-1 guidance",
      "Orientación sobre GLP-2",
      ["GLP-1"],
    ).issues).toContain("protected_token_mismatch");
  });

  test("preserves scientific references", () => {
    expect(validate(
      "Clinical evidence (PMID 22466475)",
      "Evidencia clínica (PMID 22466475)",
      ["PMID 22466475"],
    ).valid).toBe(true);
  });

  test("preserves numerical quantities and units", () => {
    expect(validate(
      "Limit: 15 g",
      "Límite: 15 g",
      ["15 g"],
    ).valid).toBe(true);
  });

  test.each([
    "50 g",
    "15 mg",
    "115 g",
    "15 grams",
    "1.15 g",
    "1,15 g",
    "-15 g",
    "+15 g",
    "−15 g",
  ])(
    "rejects altered quantity or unit: %s",
    value => {
      expect(validate(
        "Limit: 15 g",
        `Límite: ${value}`,
        ["15 g"],
      ).valid).toBe(false);
    },
  );

  test("accepts valid quantities following punctuation", () => {
    expect(validate(
      "Limit: 15 g.",
      "Límite: 15 g.",
      ["15 g"],
    ).valid).toBe(true);
  });

  test("preserves parameter-to-unit association", () => {
    expect(validate(
      "Fat: {{fat}} g. Limit: {{limit}} g.",
      "Límite: {{limit}} g. Grasa: {{fat}} g.",
      ["{{fat}} g", "{{limit}} g"],
    ).valid).toBe(true);
  });

  test("rejects changed dynamic measurement units", () => {
    expect(validate(
      "Fat: {{fat}} g. Limit: {{limit}} g.",
      "Grasa: {{fat}} mg. Límite: {{limit}} g.",
      ["{{fat}} g", "{{limit}} g"],
    ).valid).toBe(false);
  });

  test("rejects missing protected token in source", () => {
    expect(validate(
      "Clinical guidance",
      "Orientación clínica",
      ["GLP-1"],
    ).issues).toContain("invalid_protected_token");
  });

  test("rejects empty protected tokens", () => {
    expect(validate(
      "Clinical guidance",
      "Orientación clínica",
      [""],
    ).issues).toContain("invalid_protected_token");
  });

  test("rejects duplicated protected identifiers", () => {
    expect(validate(
      "GLP-1 guidance",
      "Orientación GLP-1 GLP-1",
      ["GLP-1"],
    ).valid).toBe(false);
  });

  test("rejects misleading identifier substrings", () => {
    expect(validate(
      "GLP-1 guidance",
      "Orientación GLP-10",
      ["GLP-1"],
    ).valid).toBe(false);
  });
});
