/** @jest-environment jsdom */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import SmartShoppingProductChoice from "@/components/shopping/SmartShoppingProductChoice";
import { groceryCoachStandaloneProductMetadata } from "@/lib/groceryCoachShoppingTransfer";
import type { ShoppingListItem } from "@/stores/shoppingListStore";

let mockLanguage = "en";
let mockCompactActions = true;
jest.mock("@/lib/shoppingProductActionsGate", () => ({
  get shoppingProductActionsDevelopmentEnabled() { return mockCompactActions; },
}));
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

const catalogProduct = {
  productKey: "synthetic-noodles", name: "Lasagna Noodles", brand: "Synthetic Brand",
  source: "Synthetic catalog", sourceRecordId: "fixture-noodles",
  barcode: null, ingredients: "Whole wheat", serving: "56 g", catalogDate: null,
  evidenceStatus: "needs_verification" as const, recommendationStatus: "review" as const,
  verificationMessage: "Check the current label.",
  nutrition: [{ statement: "Protein: 7 g per serving", source: "Synthetic catalog" }],
  allergenInformation: [],
};

function row(origin: "coach" | "meal" | "mixed" | "unknown", selected = true): ShoppingListItem {
  const ingredientMetadata = groceryCoachStandaloneProductMetadata("lasagna noodles", catalogProduct);
  if (origin === "meal") ingredientMetadata.contributions[0].source = "meal_card";
  if (origin === "mixed") ingredientMetadata.contributions.push({
    ...ingredientMetadata.contributions[0], id: "meal-contribution", source: "meal_card",
  });
  if (origin === "unknown") ingredientMetadata.contributions = [];
  if (!selected) ingredientMetadata.selectedProduct = null;
  return { id: "fixture-row", name: "lasagna noodles", quantity: 1, unit: "box",
    isChecked: false, ingredientMetadata } as ShoppingListItem;
}

beforeEach(() => {
  mockLanguage = "en";
  mockCompactActions = true;
  global.fetch = jest.fn(() => { throw new Error("Unexpected network request"); });
});

describe.each(["en", "es"])("product-origin controls in %s", language => {
  beforeEach(() => { mockLanguage = language; });
  const labels = () => language === "es"
    ? { change: "Cambiar", clear: "Borrar" }
    : { change: "Change", clear: "Clear" };

  test.each([true, false])("Coach choices hide both controls with compact presentation %s", compact => {
    mockCompactActions = compact;
    const item = row("coach");
    const before = JSON.stringify(item);
    const choose = jest.fn(), clear = jest.fn();
    render(<SmartShoppingProductChoice item={item} enabled hasAccess
      onChoose={choose} onClear={clear} onUpgrade={jest.fn()} />);
    expect(screen.queryByRole("button", { name: labels().change })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: labels().clear })).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(JSON.stringify(item)).toBe(before);
    expect(choose).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each(["meal", "mixed", "unknown"] as const)(
    "%s rows retain Change and Clear even with the same selected brand", async origin => {
      const choose = jest.fn(), clear = jest.fn().mockResolvedValue(undefined);
      render(<SmartShoppingProductChoice item={row(origin)} enabled hasAccess
        onChoose={choose} onClear={clear} onUpgrade={jest.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: labels().change }));
      expect(choose).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: labels().clear }));
      await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  test("an unselected meal ingredient retains its product-options action", () => {
    const choose = jest.fn();
    render(<SmartShoppingProductChoice item={row("meal", false)} enabled hasAccess
      onChoose={choose} onClear={jest.fn()} onUpgrade={jest.fn()} />);
    fireEvent.click(screen.getByRole("button"));
    expect(choose).toHaveBeenCalledTimes(1);
  });
});
