/** @jest-environment jsdom */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { ProductNutrientSummary } from "@/components/shopping/ProductNutrientSummary";

afterEach(cleanup);

test.each(["en", "es"])("shows only actual protein and carbs with localized amounts in %s", async language => {
  await i18n.changeLanguage(language);
  render(<ProductNutrientSummary productKey="ricotta" statements={[
    "Catalog nutrition (usda_branded): Protein: 11.3333333 g per 100g (USDA exact record)",
    "Carbohydrate, by difference: 4.833333 g per 100g (USDA record)",
    "Sodium, Na: 120 mg per 100g (USDA record)",
  ]} />);
  const summary = screen.getByTestId("product-nutrient-summary");
  expect(summary.querySelectorAll("li")).toHaveLength(2);
  expect(summary).toHaveTextContent(language === "es" ? "Proteína: 11,3 g" : "Protein: 11.3 g");
  expect(summary).toHaveTextContent(language === "es" ? "Carbohidratos: 4,8 g" : "Carbohydrates: 4.8 g");
  expect(summary).toHaveTextContent("100 g");
  expect(summary).not.toHaveTextContent(/Relevant|priorit|higher|more|Supports|Sodium|sodio/i);
});

test("preserves known zero and liquid basis without inventing missing carbohydrates", async () => {
  await i18n.changeLanguage("en");
  render(<ProductNutrientSummary productKey="milk" statements={[
    "proteins_100g: 0 g per 100ml (OFF record)",
    "Carbohydrates: -1 g per 100ml (OFF record)",
  ]} />);
  expect(screen.getByTestId("product-nutrient-summary")).toHaveTextContent("Protein: 0 g per 100 mL");
  expect(screen.queryByText(/Carbohydrates/)).not.toBeInTheDocument();
});

test.each([
  ["Protein: 12 g per serving (USDA record)"],
  ["Protein: NaN g per 100g (USDA record)"],
  ["Protein: 101 g per 100g (USDA record)"],
  ["Protein: 11 g per 100g (USDA record)", "Protein: 12 g per 100g (USDA record)"],
  ["Sodium, Na: 0 mg per 100g (USDA record)"],
])("does not invent or silently choose unsupported measurements: %j", (...statements) => {
  render(<ProductNutrientSummary productKey="product" statements={statements} />);
  expect(screen.queryByTestId("product-nutrient-summary")).not.toBeInTheDocument();
});

test("requires product identity before showing catalog values", () => {
  render(<ProductNutrientSummary statements={["Protein: 11 g per 100g (USDA record)"]} />);
  expect(screen.queryByTestId("product-nutrient-summary")).not.toBeInTheDocument();
});
