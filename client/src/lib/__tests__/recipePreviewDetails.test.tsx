/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { RecipePreviewDetails } from "@/components/RecipePreviewDetails";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/IngredientDisplay", () => ({ IngredientDisplay: ({ legacyText }: any) => <>{legacyText}</> }));

it("shows the recipe, says nutrition is unavailable, and offers no action or number", () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<RecipePreviewDetails meal={{
    name: "Pizza", ingredients: [{ name: "flour", quantity: "1", unit: "cup" }],
    instructions: ["Knead."], calories: 999,
  }} />));
  expect(host.textContent).toContain("recipePreview.note");
  expect(host.textContent).toContain("1 cup flour");
  expect(host.textContent).not.toContain("999");
  expect(host.querySelector("button")).toBeNull();
  expect(Object.keys(es.recipePreview)).toEqual(Object.keys(en.recipePreview));
  act(() => root.unmount());
});
