/** @jest-environment jsdom */
import { formatCatalogNutrient, formatCatalogProductName } from "@/lib/shoppingCatalogPresentation";

import React from "react";
import { render, screen } from "@testing-library/react";
import { shoppingCatalogPresentation } from "../shoppingCatalogPresentation";
import { foodWorkflowSpanish } from "../../i18n/foodWorkflowCopy";
import { ProductRecommendationExplanation } from "../../components/shopping/ProductRecommendationExplanation";
let language = "en";
const translate = (key: string) => language === "es" ? foodWorkflowSpanish[key] ?? key : key;
jest.mock("@/i18n/useConsumerCopy", () => ({ useConsumerCopy: () => ({ t: (key: string) => translate(key), i18n: { language } }) }));
let mockTranslatedCopy: Record<string, string> = {};
jest.mock("@/components/biometrics/IngredientAnalysisTranslation", () => ({
  IngredientAnalysisText: ({ text }: { text: string }) => <>{text}</>,
  useIngredientAnalysisTranslationContext: () => ({
    text: (source: string) => mockTranslatedCopy[source] ?? source,
  }),
}));

beforeEach(() => {
  mockTranslatedCopy = {};
});
test.each(["en", "es"])("renders owned catalog explanations in %s without changing declarations", selected => {
  language = selected;
  const declaration = "PORK, PORK LIVER, BLACK PEPPER";
  const nutrition = "Catalog nutrition (usda_branded): Carbohydrate, by difference: 12.34 g per 100g (USDA exact record)";
  render(<ProductRecommendationExplanation whyBetter={[
    `Catalog ingredient declaration (usda_branded): ${declaration}`, nutrition,
  ]} targetCriteria="Retailer availability is not verified. Search for this exact brand and product." />);
  expect(screen.getByText(new RegExp(`${translate("Catalog ingredient declaration")}.*${declaration}`))).toBeTruthy();
  expect(screen.getByText(new RegExp(`${translate("Carbohydrate, by difference")}: ${selected === "es" ? "12,3" : "12\\.3"} g`))).toBeTruthy();
  expect(screen.getByText(translate("Retailer availability is not verified. Search for this exact brand and product."))).toBeTruthy();
  expect(nutrition).toContain("USDA exact record"); // Canonical input is unchanged.
});
test("known nutrient labels localize but unrecognized evidence and original product names are untouched", () => {
  language = "es";
  expect(shoppingCatalogPresentation("Catalog nutrition (open_food_facts): sodium_100g: 12 mg per 100g (OFF record)", translate)).toContain("Sodio: 12 mg por 100g");
  expect(shoppingCatalogPresentation("ROUNDY'S BLACK PEPPER", translate)).toBeNull();
  expect(shoppingCatalogPresentation("Catalog nutrition (usda_branded): Unrecognized source wording", translate)?.endsWith("Unrecognized source wording")).toBe(true);
});

test("localizes human-readable Open Food Facts nutrition", () => {
  language = "es";
  const source = "Catalog nutrition (Open Food Facts): carbohydrates: 0 g per 100g (OFF record)";
  const result = shoppingCatalogPresentation(source, translate);
  expect(result).toContain(translate("Catalog nutrition"));
  expect(result).toContain(translate("Carbohydrates"));
  expect(result).toContain("0 g por 100g");
  expect(result).toContain("Open Food Facts");
  expect(result).toContain("Registro de OFF");
});

test("displays translated ingredients and preserves the original declaration", () => {
  language = "es";
  const source = "Catalog ingredient declaration (Open Food Facts): Water, vinegar, mustard seed, salt.";
  const translated = "Declaración de ingredientes del catálogo (Open Food Facts): Agua, vinagre, semillas de mostaza, sal.";
  mockTranslatedCopy[source] = translated;
  render(<ProductRecommendationExplanation whyBetter={[source]} targetCriteria="" />);
  expect(screen.getByText(translated)).toBeTruthy();
  expect(screen.getByText(/Declaración original del catálogo:/)).toBeTruthy();
  expect(screen.getByText(/Water, vinegar, mustard seed, salt/)).toBeTruthy();
});

test("preserves original ingredients when dynamic translation is unavailable", () => {
  language = "es";
  const source = "Catalog ingredient declaration (Open Food Facts): Water, vinegar, mustard seed, salt.";
  render(<ProductRecommendationExplanation whyBetter={[source]} targetCriteria="" />);
  expect(screen.getByText(/Declaración de ingredientes del catálogo/)).toBeTruthy();
  expect(screen.getByText(/Water, vinegar, mustard seed, salt/)).toBeTruthy();
});

test("catalog nutrient values use readable display precision", () => {
  expect(formatCatalogNutrient("80.9523809523809")).toBe("81");
  expect(formatCatalogNutrient("24.783333333")).toBe("24.8");
  expect(formatCatalogNutrient("5.678923")).toBe("5.7");
  expect(formatCatalogNutrient("0.35234")).toBe("0.4");
  expect(formatCatalogNutrient("0.004")).toBe("0.004");
  expect(formatCatalogNutrient("0")).toBe("0");
});

test("uppercase product titles are normalized for display", () => {
  expect(formatCatalogProductName("FIRST STREET HONEY")).toBe("First Street Honey");
  expect(formatCatalogProductName("ORGANIC PURE HONEY")).toBe("Organic Pure Honey");
  expect(formatCatalogProductName("Sasse's Apiary Pure Honey")).toBe("Sasse's Apiary Pure Honey");
});

test.each(["en", "es"])("collapses catalog evidence and places unverified notice inside Product Details in %s", selected => {
  language = selected;
  const reason = "Lower sodium supports your cardiac nutrition goals.";
  const warning = "Product details not fully verified. Compatibility is not confirmed.";
  const evidence = "Catalog ingredient declaration (Open Food Facts): Water, vinegar, salt.";
  const { container } = render(
    <ProductRecommendationExplanation
      whyBetter={[reason, evidence]}
      targetCriteria={warning}
    />
  );
  const details = container.querySelector("details")!;
  expect(details).not.toBeNull();
  expect(details.open).toBe(false);
  expect(screen.getByText(translate("Product Details"))).toBeTruthy();
  expect(details.contains(screen.getByText(reason))).toBe(false);
  const notice = screen.getByText(translate("Product details not fully verified."));
  expect(details.contains(notice)).toBe(true);
  expect(notice.className).toContain("text-white");
  expect(details.textContent).toContain("Water, vinegar, salt.");
  details.open = true;
  expect(details.open).toBe(true);
  expect(container.textContent).not.toContain("✓");
});

test("does not add expandable details when only personalized reasons exist", () => {
  language = "en";
  const { container } = render(
    <ProductRecommendationExplanation
      whyBetter={["Lower sodium supports your nutrition goals."]}
      targetCriteria="Check the current package label."
    />
  );
  expect(container.querySelector("details")).toBeNull();
  expect(screen.getByText("Lower sodium supports your nutrition goals.")).toBeTruthy();
});

test("places verification notice inside Product Details in white text", () => {
  language = "en";
  const warning = "Product details not fully verified.";
  const { container } = render(
    <ProductRecommendationExplanation
      whyBetter={["Catalog nutrition (usda_branded): Sodium: 12 mg per 100g (USDA exact record)"]}
      targetCriteria={warning}
    />
  );
  const details = container.querySelector("details")!;
  expect(details.open).toBe(false);
  const notice = screen.getByText(warning);
  expect(details.contains(notice)).toBe(true);
  expect(notice.className).toContain("text-white");
  expect(container.textContent).not.toContain("✓");
});

test("catalog precision preserves fractional and trace measurements", () => {
  expect(formatCatalogNutrient("12.5")).toBe("12.5");
  expect(formatCatalogNutrient("12.96")).toBe("13");
  expect(formatCatalogNutrient("2.0833333333333")).toBe("2.1");
  expect(formatCatalogNutrient("4.1666666666667")).toBe("4.2");
  expect(formatCatalogNutrient("0.000004")).toBe("0.000004");
  expect(formatCatalogNutrient("")).toBe("");
  expect(formatCatalogNutrient("unknown")).toBe("unknown");
  expect(formatCatalogNutrient("12.5", "es-ES")).toBe("12,5");
  expect(formatCatalogNutrient("12.5", "es-MX")).toBe("12.5");
});

test.each([
  ["fiber", "2.0833333333333", "Fiber: 2.1"],
  ["sugars", "4.1666666666667", "Total sugar: 4.2"],
  ["saturated-fat", "0.35234", "Saturated fat: 0.4"],
])("formats catalog nutrient %s without modifying source evidence", (name, value, expected) => {
  const source = `Catalog nutrition (Open Food Facts): ${name}: ${value} g per 100g (OFF record)`;
  expect(shoppingCatalogPresentation(source, key => key, "en")).toContain(expected);
  expect(source).toContain(value);
});
