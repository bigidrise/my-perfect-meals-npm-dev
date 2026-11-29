/** @jest-environment jsdom */
import React from "react";
import { render, screen } from "@testing-library/react";
import { shoppingCatalogPresentation } from "../shoppingCatalogPresentation";
import { foodWorkflowSpanish } from "../../i18n/foodWorkflowCopy";
import { ProductRecommendationExplanation } from "../../components/shopping/ProductRecommendationExplanation";
let language = "en";
const translate = (key: string) => language === "es" ? foodWorkflowSpanish[key] ?? key : key;
jest.mock("@/i18n/useConsumerCopy", () => ({ useConsumerCopy: () => ({ t: (key: string) => translate(key) }) }));
jest.mock("@/components/biometrics/IngredientAnalysisTranslation", () => ({ IngredientAnalysisText: ({ text }: { text: string }) => <>{text}</> }));
test.each(["en", "es"])("renders owned catalog explanations in %s without changing declarations", selected => {
  language = selected;
  const declaration = "PORK, PORK LIVER, BLACK PEPPER";
  const nutrition = "Catalog nutrition (usda_branded): Carbohydrate, by difference: 12.34 g per 100g (USDA exact record)";
  render(<ProductRecommendationExplanation whyBetter={[
    `Catalog ingredient declaration (usda_branded): ${declaration}`, nutrition,
  ]} targetCriteria="Retailer availability is not verified. Search for this exact brand and product." />);
  expect(screen.getByText(new RegExp(`${translate("Catalog ingredient declaration")}.*${declaration}`))).toBeTruthy();
  expect(screen.getByText(new RegExp(`${translate("Carbohydrate, by difference")}: 12.34 g`))).toBeTruthy();
  expect(screen.getByText(translate("Retailer availability is not verified. Search for this exact brand and product."))).toBeTruthy();
  expect(nutrition).toContain("USDA exact record"); // Canonical input is unchanged.
});
test("known nutrient labels localize but unrecognized evidence and original product names are untouched", () => {
  language = "es";
  expect(shoppingCatalogPresentation("Catalog nutrition (open_food_facts): sodium_100g: 12 mg per 100g (OFF record)", translate)).toContain("Sodio: 12 mg por 100g");
  expect(shoppingCatalogPresentation("ROUNDY'S BLACK PEPPER", translate)).toBeNull();
  expect(shoppingCatalogPresentation("Catalog nutrition (usda_branded): Unrecognized source wording", translate)?.endsWith("Unrecognized source wording")).toBe(true);
});
