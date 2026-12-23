/** @jest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import ProductCatalogChoices from "@/components/shopping/ProductCatalogChoices";
import SmartShoppingProductChoice from "@/components/shopping/SmartShoppingProductChoice";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

let mockLanguage = "en";
let mockDevelopmentActions = false;

jest.mock("@/lib/shoppingProductActionsGate", () => ({
  get shoppingProductActionsDevelopmentEnabled() {
    return mockDevelopmentActions;
  },
}));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "offline-shopping-localization" } }) }));
jest.mock("react-i18next", () => {
  const instance = jest.requireActual("i18next").createInstance();
  const { consumerEnglish, consumerSpanish } = jest.requireActual("@/i18n/consumerJourney");
  instance.init({
    initImmediate: false, fallbackLng: "en", interpolation: { escapeValue: false },
    resources: {
      en: { translation: jest.requireActual("@/i18n/locales/en.json"), consumerJourney: consumerEnglish },
      es: { translation: jest.requireActual("@/i18n/locales/es.json"), consumerJourney: consumerSpanish },
    },
  });
  return { ...jest.requireActual("react-i18next"), useTranslation: (namespace = "translation") => ({
    t: instance.getFixedT(mockLanguage, namespace), i18n: instance,
  }) };
});
jest.mock("@/components/biometrics/IngredientAnalysisTranslation", () => ({
  IngredientAnalysisText: ({ text }: { text: string }) => <span>{text}</span>,
  useIngredientAnalysisTranslationContext: () => ({
    provided: true,
    text: (source: string) => source,
  }),
}));

const phrases = [
  ["Review product identity and label evidence", "Revisar la identidad del producto y la información de la etiqueta"],
  ["Catalog candidate only — not confirmed as the exact recommended variant.", "Solo es una opción del catálogo; no se ha confirmado que sea la variante exacta recomendada."],
  ["Choose for My List", "Elegir para mi lista"],
  ["Shopping reference — Unverified", "Referencia de compra sin verificar"],
  ["Unresolved review items", "Aspectos pendientes de revisión"],
  ["Cancel shopping reference", "Cancelar referencia de compra"],
  ["Saved with review required", "Guardado con revisión pendiente"],
  ["Why Find a Product suggested it · knowledge-based guidance", "Por qué Buscar un producto lo sugirió · orientación basada en conocimientos"],
  ["Shopping", "Compras"],
  ["Confirm recipe yield", "Confirmar rendimiento"],
  ["Total recipe yield: 1 serving", "Rendimiento total de la receta: 1 porción"],
  ["Whole-recipe nutrition totals", "Totales nutricionales de toda la receta"],
  ["Ingredient amounts for the full recipe", "Cantidades de ingredientes para toda la receta"],
  ["How many servings does the original recipe make?", "¿Cuántas porciones rinde la receta original?"],
  ["These are shopping references, not medical approval. Check the package label before you buy.", "Estas son referencias de compra, no una aprobación médica. Revisa la etiqueta del envase antes de comprar."],
  ["No identifiable product with a supported shopping action was found. Your ingredient and saved choice are unchanged.", "No se encontró ningún producto identificable con una opción de compra disponible. Tu ingrediente y tu selección guardada no han cambiado."],
];
function CopyProbe() {
  const { t } = useConsumerCopy();
  return <>{phrases.map(([english]) => <p key={english}>{t(english)}</p>)}</>;
}
function RecipeYieldProbe() {
  const { t } = useConsumerCopy();
  return <p>{t("Total recipe yield: {{count}} servings", { count: 3 })}</p>;
}
beforeEach(() => { mockLanguage = "en"; mockDevelopmentActions = false; });

test("all eight source-owned connections preserve English and resolve Spanish with the real catalog", () => {
  const view = render(<CopyProbe />);
  for (const [english] of phrases) expect(screen.getByText(english)).toBeInTheDocument();
  mockLanguage = "es";
  view.rerender(<CopyProbe />);
  for (const [english, spanish] of phrases) {
    expect(screen.getByText(spanish)).toBeInTheDocument();
    expect(screen.queryByText(english)).not.toBeInTheDocument();
  }
});

test("the recipe serving label interpolates the same authoritative count in English and Spanish", () => {
  const view = render(<RecipeYieldProbe />);
  expect(screen.getByText("Total recipe yield: 3 servings")).toBeVisible();
  mockLanguage = "es";
  view.rerender(<RecipeYieldProbe />);
  expect(screen.getByText("Rendimiento total de la receta: 3 porciones")).toBeVisible();
});

test("Spanish catalog explanation preserves product evidence and the exact selected object", () => {
  mockLanguage = "es";
  const select = jest.fn();
  const product: any = {
    productKey: "offline-product", brand: "Untranslated Brand", name: "Untranslated Product",
    shoppingDisplay: "selectable", shoppingSelection: { eligible: true, selection: {} },
    recommendationExplanation: { whyBetter: ["Original provider reason"], targetCriteria: "Original provider criteria" },
    ingredients: "Original package ingredients",
  };
  render(<ProductCatalogChoices compactShopping products={[product]} onSelect={select} />);
  expect(screen.getByText("Opciones de compra")).toBeInTheDocument();
  expect(screen.queryByText(phrases[7][1])).not.toBeInTheDocument();
  expect(screen.getByText("Untranslated Brand Untranslated Product")).toBeInTheDocument();
  expect(screen.getByText("Original provider reason")).toBeInTheDocument();
  expect(screen.getByText("Original provider criteria")).toBeInTheDocument();
  expect(screen.queryByText("Original package ingredients")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Elegir esta opción" }));
  expect(select).toHaveBeenCalledWith(product);
});

test.each([false, true])("Spanish saved-choice row keeps the product name and clear action without review paragraphs; reference=%s", reference => {
  mockLanguage = "es";
  const clear = jest.fn().mockResolvedValue(undefined);
  const item: any = {
    name: "olive oil",
    ingredientMetadata: {
      ingredient: { originalName: "olive oil", requirements: [] },
      selectedProduct: {
        name: "Original Oil", brand: "Original Brand", source: { source: "synthetic catalog" },
        selectionKind: reference ? "unverified_shopping_reference" : undefined,
        assessment: { status: "review_required", unresolvedRequirements: ["Original unresolved evidence"] },
      },
    },
  };
  render(<SmartShoppingProductChoice item={item} enabled hasAccess onChoose={jest.fn()} onUpgrade={jest.fn()} onClear={clear} />);
  expect(screen.queryByText(reference ? phrases[3][1] : phrases[6][1])).not.toBeInTheDocument();
  expect(screen.getByText("Original Brand Original Oil")).toBeInTheDocument();
  expect(screen.queryByText("Not medical or restricted-diet clearance.")).not.toBeInTheDocument();
  expect(screen.queryByText(/Original unresolved evidence/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
  expect(clear).toHaveBeenCalledTimes(1);
});

test("Spanish standard catalog preserves package evidence and exact selection", () => {
  mockLanguage = "es";
  const select = jest.fn();
  const product: any = {
    productKey: "offline-standard-product",
    brand: "Original Brand",
    name: "Original Product",
    source: "Original source",
    sourceRecordId: "original-record",
    evidenceStatus: "eligible",
    recommendationStatus: "profile_matched_pick",
    verificationMessage: "Original verification evidence",
    ingredients: "Original package ingredients",
    serving: "30 g",
    shoppingSelection: { eligible: true, selection: {} },
  };

  render(<ProductCatalogChoices products={[product]} onSelect={select} />);

  expect(screen.getByText("Original Brand Original Product")).toBeInTheDocument();
  expect(screen.getByText(/Original package ingredients/)).toBeInTheDocument();
  expect(screen.getByText("Original verification evidence")).toBeInTheDocument();
  expect(screen.getByText("Porción del catálogo: 30 g (no es la cantidad de la receta)")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Elegir para la compra" }));
  expect(select).toHaveBeenCalledWith(product);
});

test.each(["en", "es"])("Development saved-product actions resolve in %s", async language => {
  mockLanguage = language;
  mockDevelopmentActions = true;
  const choose = jest.fn();
  const clear = jest.fn().mockResolvedValue(undefined);

  const item: any = {
    name: "olive oil",
    ingredientMetadata: {
      ingredient: { originalName: "olive oil", requirements: [] },
      selectedProduct: {
        name: "Original Oil",
        brand: "Original Brand",
        source: { source: "synthetic catalog" },
        assessment: { status: "review_required", unresolvedRequirements: [] },
      },
    },
  };

  render(<SmartShoppingProductChoice item={item} enabled hasAccess onChoose={choose} onUpgrade={jest.fn()} onClear={clear} />);

  fireEvent.click(screen.getByRole("button", { name: language === "es" ? "Cambiar" : "Change" }));
  expect(choose).toHaveBeenCalledTimes(1);

  const { act } = jest.requireActual("@testing-library/react");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: language === "es" ? "Borrar" : "Clear" }));
  });
  expect(clear).toHaveBeenCalledTimes(1);
});
