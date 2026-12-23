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

test.each(["en", "es"])("cooking oil prioritizes fat composition with sensible rounding and skips zero protein/carbs in %s", async language => {
  await i18n.changeLanguage(language);
  render(<ProductNutrientSummary
    productKey="avocado-oil"
    category="en:vegetable-oils, en:avocado-oils"
    productName="Avocado Oil"
    statements={[
      "Catalog nutrition (Open Food Facts): carbohydrates: 0 g per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): proteins: 0 g per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): fat: 100 g per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): energy-kcal: 857.142857142857 kcal per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): saturated-fat: 14.2857142857143 g per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): monounsaturated-fat: 71.4285714285714 g per 100g (OFF record)",
      "Catalog nutrition (Open Food Facts): polyunsaturated-fat: 14.2857142857143 g per 100g (OFF record)",
    ]}
  />);
  const summary = screen.getByTestId("product-nutrient-summary");
  expect(summary.querySelectorAll("li")).toHaveLength(3);
  expect(summary).toHaveTextContent(language === "es" ? "Grasas monoinsaturadas: 71,4 g" : "Monounsaturated fat: 71.4 g");
  expect(summary).toHaveTextContent(language === "es" ? "Grasas saturadas: 14,3 g" : "Saturated fat: 14.3 g");
  expect(summary).toHaveTextContent(language === "es" ? "Grasas poliinsaturadas: 14,3 g" : "Polyunsaturated fat: 14.3 g");
  expect(summary).not.toHaveTextContent(/Protein|Proteína|Carbohydrates|Carbohidratos/i);
  expect(summary).not.toHaveTextContent(/71\.4285|14\.2857|857\.1428/);
});

test("broth prioritizes sodium rounded to whole mg", async () => {
  await i18n.changeLanguage("en");
  render(<ProductNutrientSummary
    productKey="chicken-broth"
    productName="Organic Chicken Broth"
    statements={[
      "Catalog nutrition (USDA): Sodium, Na: 342.8 mg per 100ml (USDA record)",
      "Catalog nutrition (USDA): Protein: 2.1 g per 100ml (USDA record)",
      "Catalog nutrition (USDA): Energy: 15.4 kcal per 100ml (USDA record)",
      "Catalog nutrition (USDA): Carbohydrate, by difference: 0.4 g per 100ml (USDA record)",
    ]}
  />);
  const summary = screen.getByTestId("product-nutrient-summary");
  const items = Array.from(summary.querySelectorAll("li")).map(li => li.textContent);
  expect(items[0]).toContain("Sodium: 343 mg per 100 mL");
  expect(items[1]).toContain("Protein: 2.1 g per 100 mL");
  expect(items[2]).toContain("Calories: 15 kcal per 100 mL");
});
