/** @jest-environment jsdom */
import React from "react";
import { cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import TermsOfService from "@/pages/TermsOfService";

jest.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => false }));
jest.mock("wouter", () => ({ useLocation: () => ["/terms", jest.fn()] }));
afterEach(cleanup);

test("English and Spanish Terms cover the same entries", () => {
  expect(Object.keys(es.termsPage)).toEqual(Object.keys(en.termsPage));
});

test.each([["en", en], ["es", es]] as const)("%s Terms page shows the whole document", async (lang, catalog) => {
  await i18n.changeLanguage(lang);
  const { container } = render(<TermsOfService />);
  for (const [key, value] of Object.entries(catalog.termsPage)) {
    if (!key.endsWith("Web") && key !== "back") expect(container).toHaveTextContent(value);
  }
  expect(container.innerHTML).not.toMatch(/lime-|green-/);
});
