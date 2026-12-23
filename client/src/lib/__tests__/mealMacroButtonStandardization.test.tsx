/** @jest-environment jsdom */
import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import fs from "fs";
import path from "path";
import ts from "typescript";
import { LogMacrosLabel } from "@/components/LogMacrosLabel";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";

let mockLanguage = "en";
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

function source(file: string) {
  return fs.readFileSync(path.join(process.cwd(), "client/src", file), "utf8");
}

test.each([
  ["en", "Log Macros", en],
  ["es", "Registrar macros", es],
] as const)("macro labels use the approved %s wording", (language, label, catalog) => {
  mockLanguage = language;
  render(<button><LogMacrosLabel /></button>);
  expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
  expect(catalog.savedMeals.addToMacros).toBe(label);
  expect(catalog.chefsKitchen.addToMacros).toBe(label);
  expect(catalog.findMeals.addMacros).toBe(label);
});

test("only the Buffet branch receives the existing dark macro-button colors", () => {
  const file = source("components/away-from-home/AwayFromHomeMealCard.tsx");
  const parsed = ts.createSourceFile("card.tsx", file, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && node.name.getText(parsed) === "className" &&
        node.initializer && ts.isJsxExpression(node.initializer) &&
        node.initializer.expression?.getText(parsed).includes('logOnly\n')) {
      expression = node.initializer.expression;
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  expect(expression).toBeDefined();
  // Evaluate the actual class expression, not a separate test-only copy.
  const classFor = new Function("logOnly", `return (${expression!.getText(parsed)});`);
  const buffet = classFor(true).split(/\s+/);
  const other = classFor(false).split(/\s+/);
  const standard = source("components/meal/GeneratedMealCard.tsx");
  for (const token of ["bg-gradient-to-r", "from-zinc-900", "via-zinc-800", "to-black",
    "hover:from-zinc-800", "hover:via-zinc-700", "hover:to-zinc-900", "border-white/30", "text-white"]) {
    expect(buffet).toContain(token);
    expect(standard).toContain(token);
  }
  expect(buffet).not.toContain("bg-orange-600");
  expect(other).toContain("bg-orange-600");
  expect(other).not.toContain("bg-gradient-to-r");
  for (const token of ["w-full", "py-3", "rounded-xl", "font-semibold", "text-sm"]) {
    expect(buffet).toContain(token);
    expect(other).toContain(token);
  }
  expect(file).toContain('onClick={logOnly ? handleDirectLog : () => setConfirmOpen(true)}');
  expect(file).toContain('t("Log or Add to Plan")');
});

const literalLabelSites = [
  "components/LogToMacrosButton.tsx", "components/NewLogToMacrosButton.tsx",
  "components/TemplateMealCard.tsx", "components/meal/GeneratedMealCard.tsx",
  "components/away-from-home/MacroConfirmSheet.tsx", "components/MealCardFooter.tsx",
  "components/meal-calendar/MealCardButtons.tsx",
  "pages/BeverageCreator.tsx", "pages/AthleteBeverageCreator.tsx",
  "pages/SushiCreator.tsx", "pages/CravingDessertCreator.tsx", "pages/craving-creator.tsx",
  "pages/lifestyle/ChefsKitchenPage.tsx",
];

test.each(literalLabelSites)("%s has no obsolete literal JSX macro label", file => {
  const parsed = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const oldLabels: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isJsxText(node) || ts.isStringLiteral(node)) &&
        /^(Add to Macros|Add Your Macros|Log to Macros)$/.test(node.text.trim())) {
      oldLabels.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  expect(oldLabels).toEqual([]);
});
