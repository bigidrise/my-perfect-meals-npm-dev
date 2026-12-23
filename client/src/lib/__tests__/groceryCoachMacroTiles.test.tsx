/** @jest-environment jsdom */

import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { consumerEnglish, consumerSpanish } from "@/i18n/consumerJourney";
import React from "react";
import { act, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { GroceryCoachMacroTiles } from "@/components/shopping/GroceryCoachMacroTiles";
import { groceryCoachCarbBreakdown } from "@shared/groceryCoachCarbs";

const macros = { calories: 680, protein: 75, carbs: 60, fat: 12, starchyCarbs: 48, fibrousCarbs: 12 };
it("shows six distinct tiles, using the recipe's fibrous carbs rather than dietary fiber", () => {
  render(<GroceryCoachMacroTiles macros={{ ...macros, ...{ fiber: 99 } }} />);
  const grid = screen.getByTestId("grocery-coach-macro-grid");
  expect(grid.children).toHaveLength(6);
  expect(within(screen.getByText("Total Carbs").parentElement!).getByText("60g")).toBeInTheDocument();
  expect(within(screen.getByText("Fibrous Carbs").parentElement!).getByText("12g")).toBeInTheDocument();
  expect(screen.getByText("Starchy Carbs")).toBeInTheDocument();
  expect(screen.getByText("Fat")).toBeInTheDocument();
});
it("keeps two shrinkable columns with equally sized carbohydrate tiles", () => {
  render(<GroceryCoachMacroTiles macros={macros} />);
  expect(screen.getByTestId("grocery-coach-macro-grid").style.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");
  expect(screen.getByText("Fibrous Carbs").parentElement!.style.gridColumn).toBe("");
});
it("preserves an explicit zero and does not invent values for older meals", () => {
  const view = render(<GroceryCoachMacroTiles macros={{ ...macros, fibrousCarbs: 0 }} />);
  expect(within(screen.getByText("Fibrous Carbs").parentElement!).getByText("0g")).toBeInTheDocument();
  view.rerender(<GroceryCoachMacroTiles macros={{ ...macros, fibrousCarbs: undefined }} />);
  expect(within(screen.getByText("Fibrous Carbs").parentElement!).getByText("—")).toBeInTheDocument();
  expect(screen.getByText(/breakdown partly unavailable/)).toBeInTheDocument();
});
it.each([
  { fibrousCarbs: -1 },
  { fibrousCarbs: NaN },
  { fibrousCarbs: 61 },
  { starchyCarbs: 50, fibrousCarbs: 20 },
])("does not display an invalid or inconsistent breakdown: %o", override => {
  expect(groceryCoachCarbBreakdown({ ...macros, ...override }).fibrousCarbs).toBeNull();
});

it("displays fractional nutrition without rounding to whole grams", () => {
  render(<GroceryCoachMacroTiles macros={{
    calories: 300, protein: 35.25, carbs: 20.33,
    fat: 8.33, starchyCarbs: 15, fibrousCarbs: 5.33,
  }} />);
  for (const [label, value] of [
    ["Protein", "35.25g"],
    ["Total Carbs", "20.33g"],
    ["Fat", "8.33g"],
    ["Starchy Carbs", "15g"],
    ["Fibrous Carbs", "5.33g"],
  ]) {
    expect(within(screen.getByText(label).parentElement!)
      .getByText(value)).toBeInTheDocument();
  }
});

it.each([1, 2, 4, 6])("displays confirmed recipe yield of %i servings", servings => {
  render(<GroceryCoachMacroTiles macros={macros}
    servings={servings} perServingConfirmed />);
  expect(screen.getByText(servings === 1
    ? "Total recipe yield: 1 serving"
    : `Total recipe yield: ${servings} servings`
  )).toBeInTheDocument();
  expect(screen.getByText("Nutrition per serving")).toBeInTheDocument();
});

it("does not claim a recipe yield when serving metadata is missing", () => {
  render(<GroceryCoachMacroTiles macros={macros} />);
  expect(screen.queryByText(/Total recipe yield:/)).not.toBeInTheDocument();
  expect(screen.queryByText("Nutrition per serving")).not.toBeInTheDocument();
  expect(screen.getByText("Nutrition serving basis needs review.")).toBeInTheDocument();
});

it("keeps confirmed recipe yield separate from unconfirmed nutrition basis", () => {
  render(<GroceryCoachMacroTiles macros={macros} servings={4} />);
  expect(screen.getByText("Total recipe yield: 4 servings")).toBeInTheDocument();
  expect(screen.getByText("Nutrition serving basis needs review.")).toBeInTheDocument();
});


const nutritionTestLanguage = createInstance();

beforeAll(async () => {
  await nutritionTestLanguage.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    defaultNS: "consumerJourney",
    ns: ["consumerJourney"],
    keySeparator: false,
    nsSeparator: false,
    resources: {
      en: { consumerJourney: consumerEnglish },
      es: { consumerJourney: consumerSpanish },
    },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
});

it("renders all six nutrition labels and serving information in Spanish", async () => {
  await act(async () => { await nutritionTestLanguage.changeLanguage("es"); });
  try {
    render(<GroceryCoachMacroTiles macros={{
      calories: 300,
      protein: 35.25,
      carbs: 20.33,
      fat: 8.33,
      starchyCarbs: 15,
      fibrousCarbs: 5.33,
    }} servings={4} perServingConfirmed />);

    for (const label of [
      "Calories", "Protein", "Total Carbs",
      "Fat", "Starchy Carbs", "Fibrous Carbs",
    ]) {
      const translated = nutritionTestLanguage.t(label);
      expect(translated).not.toBe(label);
      expect(screen.getByText(translated)).toBeInTheDocument();
    }

    expect(screen.getByText(
      "Rendimiento total de la receta: 4 porciones"
    )).toBeInTheDocument();

    expect(screen.getByText(
      "Información nutricional por porción"
    )).toBeInTheDocument();

    expect(screen.getByText("35.25g")).toBeInTheDocument();
    expect(screen.getByText("20.33g")).toBeInTheDocument();
    expect(screen.getByText("5.33g")).toBeInTheDocument();
  } finally {
    await act(async () => { await nutritionTestLanguage.changeLanguage("en"); });
  }
});

it("renders unconfirmed serving information in Spanish", async () => {
  await act(async () => { await nutritionTestLanguage.changeLanguage("es"); });
  try {
    render(<GroceryCoachMacroTiles macros={macros} />);

    expect(screen.getByText(
      "Es necesario revisar la base de las porciones nutricionales."
    )).toBeInTheDocument();

    expect(screen.queryByText(
      "Información nutricional por porción"
    )).not.toBeInTheDocument();
  } finally {
    await act(async () => { await nutritionTestLanguage.changeLanguage("en"); });
  }
});
