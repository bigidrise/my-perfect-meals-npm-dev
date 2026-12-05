/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { apiRequest } from "@/lib/queryClient";
import { ingredientAnalysisCopy, translateIngredientAnalysisCopy } from "@/lib/ingredientAnalysisTranslation";
import { IngredientAnalysisTranslation, IngredientAnalysisText, IngredientAnalysisTranslationStatus } from "@/components/biometrics/IngredientAnalysisTranslation";
import type { IngredientScanResult } from "@/lib/photoIngredientCapture";

let mockEnabled = true;
jest.mock("@/lib/ingredientAnalysisTranslationGate", () => ({
  get ingredientAnalysisTranslationEnabled() { return mockEnabled; },
}));
jest.mock("@/lib/queryClient", () => ({ apiRequest: jest.fn() }));

const source = "Only 100mg sodium compared with 480mg in Ragú.";
const spanish = "Solo 100mg de sodio frente a 480mg en Ragú.";
const fixture = {
  productName: "Ragú", alignmentGrade: "C", verdictLevel: "caution", analysisMethod: "by_name",
  verdict: source, overallSummary: "Check the current label.", educationalFooter: "",
  betterAlternatives: [{ category: "Rao's Sauce", brand: "Rao's", productName: "Sauce", whyBetter: [source], targetCriteria: "Available at Walmart." }],
  scoreCards: {}, outcomeCards: [], ingredientDecoder: [], extractedIngredients: [],
  highRiskFindings: [], ingredientConsiderations: [], whatMattersMost: [source],
} as unknown as IngredientScanResult;
test("scan grade limitations and research reasons join the existing translation batch", () => {
  const result = ingredientAnalysisCopy({ ...fixture,
    productScanGradeEvidence: { basis: "ingredients", nutrients: [], ingredients: ["Tomatoes"],
      limitations: "Ingredient-profile assessment only; nutritional measurements are unavailable." },
    productScanSearchReport: { target: 3, returned: 0, stopReason: "paths_exhausted", unattemptedPaths: [],
      attempts: [{ stage: "category", category: "pasta sauce", provider: "usda_branded", inspected: 1,
        evaluated: 1, stopReason: "paths_exhausted",
        exclusions: [{ product: "Commercial Brand Sauce", reason: "The ingredient declaration is unavailable." }] }] },
  });
  expect(result.texts).toContain("Ingredient-profile assessment only; nutritional measurements are unavailable.");
  expect(result.texts).toContain("The ingredient declaration is unavailable.");
  expect(result.names).toContain("Commercial Brand Sauce");
});
test("nutritional benefit metadata adds no text or requests to inference translation", () => {
  const original = ingredientAnalysisCopy(fixture);
  const enriched = ingredientAnalysisCopy({ ...fixture, betterAlternatives: fixture.betterAlternatives.map(alt => ({
    ...alt, nutritionalBenefits: [{ version: "product-benefit.v1", nutrient: "sodium", direction: "lower",
      productKey: "exact", priority: { subjectFingerprint: "private-fingerprint", guidance: "Lower sodium" },
      evidence: { factIds: ["fact"], provenance: [] }, comparison: {
        productKey: "reference", productName: "Reference name", factIds: ["reference-fact"], provenance: [],
        basis: "per_100g", unit: "mg", value: 100, referenceValue: 300,
      } }],
  })) });
  expect(enriched).toEqual(original);
  expect(enriched.texts.join(" ")).not.toMatch(/Lower sodium|private-fingerprint|Reference name/);
});
function translation(content: Record<string, string>) {
  return Object.fromEntries(Object.entries(content).map(([key, value]) => [key,
    key === "translationStatus" ? "Traducción completa"
      : value.replace("Only ", "Solo ").replace(" sodium compared with ", " de sodio frente a ")
        .replace(" in ", " en ").replace("Check the current label.", "Revisa la etiqueta actual.")
        .replace("Available at Walmart.", "Disponible en Walmart.")]));
}
beforeEach(async () => {
  jest.clearAllMocks();
  mockEnabled = true;
  await i18n.changeLanguage("es");
  (apiRequest as jest.Mock).mockImplementation(async (url, options) => {
    if (url !== "/api/translate" || options.method !== "POST") throw new Error("Unexpected fixture request");
    const body = JSON.parse(options.body);
    expect(body.targetLanguage).toBe("es");
    return translation(body.content);
  });
});
afterEach(cleanup);

function view(owner: string | null = "fixture-owner", result = fixture, open = true) {
  return <IngredientAnalysisTranslation open={open} owner={owner} result={result} extra={[]}>
    <IngredientAnalysisTranslationStatus />
    <p data-testid="verdict"><IngredientAnalysisText text={result.verdict} /></p>
    <button onClick={() => apiRequest("/fixture/save-original", { method: "POST", body: JSON.stringify(result) })}>Save original</button>
  </IngredientAnalysisTranslation>;
}

test("translation preserves numbers, units and identities without translating authority fields", async () => {
  const before = JSON.stringify(fixture);
  const copy = ingredientAnalysisCopy(fixture);
  const request = jest.fn(async content => translation(content));
  const result = await translateIngredientAnalysisCopy(copy.texts, copy.names, request);
  expect(result[source]).toBe(spanish);
  expect(result["Available at Walmart."]).toBe("Disponible en Walmart.");
  expect(JSON.stringify(request.mock.calls)).not.toContain("100mg");
  expect(JSON.stringify(request.mock.calls)).not.toContain("480mg");
  expect(JSON.stringify(request.mock.calls)).not.toContain("Ragú");
  expect(copy.texts).not.toContain("caution");
  expect(copy.texts).not.toContain("by_name");
  expect(copy.texts).not.toContain("Rao's Sauce");
  expect(JSON.stringify(fixture)).toBe(before);
});

test.each([
  ["Peanut butter", "Mantequilla de cacahuate"],
  ["Honey", "Miel"], ["Olive oil", "Aceite de oliva"], ["Salad dressing", "Aderezo para ensalada"],
])("generic %s translates while exact commercial names and numeric evidence remain unchanged", async (food, translatedFood) => {
  const original = {
    ...fixture, productName: food, categoryGuidance: true, extractedIngredients: [food],
    verdict: `${food}: compare 5g with Jif Creamy Peanut Butter.`,
    ingredientDecoder: [{ name: food, plain: `${food}: 5g.`, flag: "ok" as const }],
    betterAlternatives: [
      { category: "Jif Creamy Peanut Butter", brand: "Jif", productName: "Creamy Peanut Butter",
        productKey: "exact-jif", whyBetter: [`${food}: compare 5g.`], targetCriteria: "Check the current label." },
      { category: food, whyBetter: [`Compare ${food}.`], targetCriteria: "" },
    ],
  };
  const before = JSON.stringify(original), copy = ingredientAnalysisCopy(original);
  expect(copy.names).not.toContain(food);
  expect(copy.names).not.toContain("Creamy Peanut Butter");
  expect(copy.names).toContain("Jif Creamy Peanut Butter");
  expect(copy.texts).toContain(food);
  const translated = await translateIngredientAnalysisCopy(copy.texts, copy.names, async content =>
    Object.fromEntries(Object.entries(content).map(([key, value]) => [key,
      key === "translationStatus" ? "Traducción completa" : value.replaceAll(food, translatedFood)])));
  expect(translated[original.verdict]).toBe(`${translatedFood}: compare 5g with Jif Creamy Peanut Butter.`);
  expect(translated[food]).toBe(translatedFood);
  expect(JSON.stringify(original)).toBe(before);
});

test("the screenshot's built-in profile chips translate immediately without any provider request", async () => {
  const labels = ["Performance Nutrition Protocol", "Testosterone Replacement Therapy", "Diabetes Management"];
  const result = { ...fixture, verdict: "", overallSummary: "", betterAlternatives: [], whatMattersMost: [],
    profileFactorsUsed: labels, analysisProfile: labels };
  const rendered = render(<IngredientAnalysisTranslation open owner="fixture-owner" result={result} extra={[]}>
    {labels.map(text => <IngredientAnalysisText key={text} text={text} />)}
  </IngredientAnalysisTranslation>);
  expect(rendered.container).toHaveTextContent("Protocolo de nutrición para el rendimiento");
  expect(rendered.container).toHaveTextContent("Terapia de reemplazo de testosterona");
  expect(rendered.container).toHaveTextContent("Control de la diabetes");
  expect(apiRequest).not.toHaveBeenCalled();
  expect(result.profileFactorsUsed).toEqual(labels);
  await act(async () => { await i18n.changeLanguage("en"); });
  labels.forEach(label => expect(rendered.container).toHaveTextContent(label));
  expect(apiRequest).not.toHaveBeenCalled();
});

test.each([
  ["missing fact", (value: any) => { value.text0 = value.text0.replace("__MPM_KEEP_0__", ""); }],
  ["duplicated fact", (value: any) => { value.text0 += " __MPM_KEEP_0__"; }],
  ["invented quantity", (value: any) => { value.text0 += " 25mg"; }],
  ["missing field", (value: any) => { delete value.text0; }],
  ["extra field", (value: any) => { value.changedGrade = "A"; }],
  ["non-string", (value: any) => { value.text0 = 42; }],
  ["legacy parse fallback", (value: any) => { value.translationStatus = "Translation complete"; }],
])("rejects a translation with %s", async (_name, corrupt) => {
  await expect(translateIngredientAnalysisCopy([source], ["Ragú"], async content => {
    const response = translation(content); corrupt(response); return response;
  })).rejects.toThrow();
});

test("includes assembled restrictions without changing which restrictions are shown", () => {
  const result = { ...fixture, highRiskFindings: [{ ingredientName: "Soy", reason: "Avoid for this allergy." }] } as IngredientScanResult;
  expect(ingredientAnalysisCopy(result).texts).toContain("Soy: Avoid for this allergy.");
  expect(result.highRiskFindings[0].reason).toBe("Avoid for this allergy.");
});

test("Spanish display uses the existing endpoint and keeps save payloads canonical", async () => {
  render(view());
  await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent(spanish));
  expect(screen.getByRole("status")).toHaveTextContent("Traducción del análisis original.");
  // The provider translates text nodes, not its children's data or callbacks.
  (apiRequest as jest.Mock).mockResolvedValueOnce({});
  screen.getByRole("button", { name: "Save original" }).click();
  const saved = JSON.parse((apiRequest as jest.Mock).mock.calls.find(([url]) => url === "/fixture/save-original")[1].body);
  expect(saved).toEqual(fixture);
  expect(saved.verdict).toBe(source);
});

test.each(["en", "disabled", "closed", "signed-out"])("%s never starts translation processing", async mode => {
  if (mode === "en") await i18n.changeLanguage("en");
  if (mode === "disabled") mockEnabled = false;
  render(view(mode === "signed-out" ? null : "fixture-owner", fixture, mode !== "closed"));
  expect(screen.getByTestId("verdict")).toHaveTextContent(source);
  expect(apiRequest).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("switching back to English immediately restores original text and caches only this owner's translation", async () => {
  render(view());
  await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent(spanish));
  const calls = (apiRequest as jest.Mock).mock.calls.length;
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(screen.getByTestId("verdict")).toHaveTextContent(source);
  await act(async () => { await i18n.changeLanguage("es"); });
  await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent(spanish));
  expect(apiRequest).toHaveBeenCalledTimes(calls);
});

test("provider failures visibly retain original text and retry only translation", async () => {
  (apiRequest as jest.Mock).mockRejectedValueOnce(new Error("Synthetic unavailable provider"));
  render(view());
  await screen.findByText("La traducción del análisis no está disponible. Se muestra el texto original.");
  expect(screen.getByTestId("verdict")).toHaveTextContent(source);
  screen.getByRole("button", { name: "Reintentar traducción" }).click();
  await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent(spanish));
  expect((apiRequest as jest.Mock).mock.calls.every(([url]) => url === "/api/translate")).toBe(true);
});

test("a previous owner's late translation cannot appear after account switching", async () => {
  let finish!: (copy: unknown) => void;
  let firstContent!: Record<string, string>;
  (apiRequest as jest.Mock).mockImplementationOnce((_url, options) => {
    firstContent = JSON.parse(options.body).content;
    return new Promise(resolve => { finish = resolve; });
  });
  const rendered = render(view());
  rendered.rerender(view("other-owner", { ...fixture, verdict: "Check the current label." }));
  await screen.findByText("Revisa la etiqueta actual.");
  await act(async () => { finish(translation(firstContent)); });
  expect(screen.getByTestId("verdict")).toHaveTextContent("Revisa la etiqueta actual.");
  expect(screen.queryByText(spanish)).not.toBeInTheDocument();
});

test("catalog declarations allow ingredient translation while preserving numeric facts", async () => {
  const declaration = "Catalog ingredient declaration (USDA): HONEY, 100g";
  const identity = "FIRST STREET HONEY";
  const result = await translateIngredientAnalysisCopy(
    [declaration, identity],
    ["HONEY", identity],
    async content => ({
      text0: content.text0.replace("HONEY", "MIEL"),
      text1: content.text1,
      translationStatus: "Traducción completa",
    })
  );
  expect(result[declaration]).toContain("MIEL");
  expect(result[declaration]).toContain("100g");
  expect(result[identity]).toBe(identity);
});

test("non-catalog analysis retains existing ingredient protections", async () => {
  const source = "Avoid HONEY.";
  const result = await translateIngredientAnalysisCopy(
    [source],
    ["HONEY"],
    async content => ({
      text0: content.text0.replace("Avoid", "Evitar"),
      translationStatus: "Traducción completa",
    })
  );
  expect(result[source]).toBe("Evitar HONEY.");
});

test("fixed product verification messages translate without AI requests", async () => {
  const { productVerificationSpanish } = await import("@/i18n/productVerificationCopy");
  const messages = Object.keys(productVerificationSpanish);
  const rendered = render(
    <IngredientAnalysisTranslation open owner="fixture-owner" result={null} extra={messages}>
      {messages.map(text => <IngredientAnalysisText key={text} text={text} />)}
    </IngredientAnalysisTranslation>
  );

  expect(messages).toHaveLength(62);
  for (const text of messages) {
    const translated = productVerificationSpanish[text];
    expect(translated.trim()).not.toBe("");
    expect(translated).not.toBe(text);
    expect(rendered.container).toHaveTextContent(translated);
  }
  expect(ingredientAnalysisCopy(null, messages).texts).toEqual([]);
  expect(apiRequest).not.toHaveBeenCalled();

  await act(async () => { await i18n.changeLanguage("en"); });

  for (const text of messages) {
    expect(rendered.container).toHaveTextContent(text);
  }
  expect(apiRequest).not.toHaveBeenCalled();
});

test("fixed verification messages translate outside the analysis provider", () => {
  render(<IngredientAnalysisText text="Applicable product verification rules aren't available. Compatibility is unknown." />);
  expect(screen.getByText("Las reglas de verificación aplicables al producto no están disponibles. Se desconoce su compatibilidad.")).toBeInTheDocument();
  expect(apiRequest).not.toHaveBeenCalled();
});

test("Spanish presentation translation never sends or mutates structured catalog evidence", async () => {
  const catalogProduct = {
    productKey: "private-catalog-key",
    name: "Rao's Sauce",
    brand: "Rao's",
    barcode: "000111222333",
    ingredients: "Original catalog ingredient declaration",
    serving: "125 g",
    catalogDate: "2026-12-01",
    source: "Open Food Facts",
    sourceRecordId: "private-source-record",
    evidenceStatus: "needs_verification" as const,
    recommendationStatus: "review" as const,
    verificationMessage: "Original evidence warning",
    nutrition: [
      { statement: "Original nutrition evidence 7g", source: "Open Food Facts" },
    ],
    allergenInformation: [
      { statement: "Original allergen evidence", source: "Open Food Facts" },
    ],
  };

  const original = {
    ...fixture,
    betterAlternatives: fixture.betterAlternatives.map(alt => ({
      ...alt,
      productKey: catalogProduct.productKey,
      catalogProduct,
    })),
  };

  const before = JSON.stringify(original);
  const copy = ingredientAnalysisCopy(original);
  const request = jest.fn(async content => translation(content));
  const translated = await translateIngredientAnalysisCopy(
    copy.texts, copy.names, request
  );

  expect(translated[source]).toBe(spanish);

  const outbound = JSON.stringify(request.mock.calls);

  for (const protectedValue of [
    catalogProduct.productKey,
    catalogProduct.barcode,
    catalogProduct.sourceRecordId,
    catalogProduct.ingredients,
    catalogProduct.verificationMessage,
    catalogProduct.nutrition[0].statement,
    catalogProduct.allergenInformation[0].statement,
  ]) {
    expect(outbound).not.toContain(protectedValue);
  }

  expect(JSON.stringify(original)).toBe(before);
});
