/** @jest-environment jsdom */
import React from "react";
import fs from "node:fs";
import ts from "typescript";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { consumerEnglish, consumerSpanish } from "@/i18n/consumerJourney";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import { getPlanAddReturnNotice, clearPlanAddReturnNotice } from "@/lib/planAddReturnNotice";

const mockToast = jest.fn();
jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));
import ProtocolVisibilityPanel from "@/components/ProtocolVisibilityPanel";
import { PROTOCOL_MAP, DIET_MAP } from "@/lib/nutritionPersonalization";

let mockFree = false;
const mockGuard = jest.fn((_message, action) => { if (!mockFree) action(); });
jest.mock("@/hooks/useFreeLock", () => ({ useFreeLock: () => ({
  isFree: mockFree, showLockModal: false, lockMessage: "", guardAction: mockGuard, closeLockModal: jest.fn(),
}) }));
const mockNavigate = jest.fn();
const mockRefresh = jest.fn().mockResolvedValue(undefined);

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "synthetic-owner" }, loading: false }),
}));
jest.mock("@/contexts/ProClientContext", () => ({
  useProClient: () => ({ isProCareMode: false }),
}));

jest.mock("wouter", () => ({
  useLocation: () => ["/saved-meals", mockNavigate],
}));

jest.mock("@/hooks/useMealPlanDestinationAuthority", () => ({
  useMealPlanDestinationAuthority: () => ({
    ready: true,
    loading: false,
    namespace: "generalNutrition",
    subjectId: "synthetic-owner",
    builderKey: "general_nutrition",
    householdProfileId: undefined,
    refresh: mockRefresh,
  }),
}));

jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (value: string) => value }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/groceryCoachCatalogGate", () => ({ groceryCoachCatalogEnabled: false }));
jest.mock("@/components/upgrade/UpgradeLockModal", () => ({ UpgradeLockModal: () => null }));
jest.mock("@/components/MealPlanDestinationPicker", () => ({
  MealPlanDestinationPicker: ({ open, busyLabel, onSelect }: any) => open ? <div>
    <span>{busyLabel}</span>
    <button onClick={() => onSelect({ dateISO: "2026-11-18", slot: "dinner", builderType: "generalNutrition", builderKey: "general_nutrition" })}>Confirm destination</button>
  </div> : null,
}));
const instance = createInstance();
const meal = {
  id: "synthetic-localization", name: "ORIGINAL_RECIPE", calories: 480, protein: 30, carbs: 45, fat: 20,
  starchyCarbs: 25, fibrousCarbs: 20, ingredients: [{ name: "ORIGINAL_INGREDIENT", amount: 100, unit: "g" }],
  instructions: ["ORIGINAL_INSTRUCTIONS"], builderType: "general",
};
function Wrapper({ children }: { children: React.ReactNode }) {
  return <I18nextProvider i18n={instance}>{children}</I18nextProvider>;
}
beforeAll(async () => {
  await instance.use(initReactI18next).init({
    lng: "en", fallbackLng: "en", interpolation: { escapeValue: false },
    resources: { en: { consumerJourney: consumerEnglish }, es: { consumerJourney: consumerSpanish } },
  });
});
beforeEach(async () => {
  window.history.replaceState({}, "", "/saved-meals");
  clearPlanAddReturnNotice();
  mockToast.mockClear();
  mockFree = false; mockGuard.mockClear();
  mockNavigate.mockClear();
  mockRefresh.mockClear();
  await instance.changeLanguage("en");
  global.fetch = jest.fn().mockRejectedValue(new Error("Unexpected offline request"));
});
afterEach(() => { cleanup(); clearPlanAddReturnNotice(); window.history.replaceState({}, "", "/"); jest.restoreAllMocks(); });

test.each(["en", "es"])("the real Add to Plan control and outcomes use %s without changing its payload", async language => {
  await instance.changeLanguage(language);
  const success = jest.fn(), before = JSON.stringify(meal);
  (global.fetch as jest.Mock).mockResolvedValue({
    ok: true, json: async () => ({
      success: true,
      subjectId: "synthetic-owner",
      boardNamespace: "generalNutrition",
      weekStartISO: "2026-11-16",
      wasOccupied: false,
      dateISO: "2026-11-18",
      slot: "dinner",
    }),
  });
  render(<AddToMealPlanButton meal={meal} onSuccess={success} />, { wrapper: Wrapper });
  fireEvent.click(screen.getByRole("button", { name: language === "es" ? "Añadir al plan" : "Add to Plan" }));
  expect(screen.getByText(language === "es" ? "Añadiendo…" : "Adding…")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Confirm destination" }));
  await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
  const [url, options] = (global.fetch as jest.Mock).mock.calls[0];
  expect(url).toBe("/api/weekly-board/add-meal");
  expect(JSON.parse(options.body)).toMatchObject({
    dateISO: "2026-11-18", slot: "dinner", bt: "generalNutrition", destinationAuthority: "assigned-builder",
    meal: { name: meal.name, ingredients: meal.ingredients, instructions: meal.instructions,
      calories: 480, protein: 30, carbs: 45, fat: 20, starchyCarbs: 25, fibrousCarbs: 20 },
  });
  expect(getPlanAddReturnNotice()).toMatchObject({
    sourceRoute: "/saved-meals",
    sourceFeature: "Favorites",
    ownerId: "synthetic-owner",
    subjectId: "synthetic-owner",
    wasReplaced: false,
  });
  expect(mockNavigate).toHaveBeenCalledWith(
    expect.stringContaining("/general-nutrition-builder/build")
  );
  expect(JSON.stringify(meal)).toBe(before);
});

test("Spanish locked access keeps the guard and prevents any board write", async () => {
  mockFree = true;
  await instance.changeLanguage("es");
  render(<AddToMealPlanButton meal={meal} />, { wrapper: Wrapper });
  fireEvent.click(screen.getByRole("button", { name: "Añadir al plan" }));
  expect(mockGuard).toHaveBeenCalledWith("Añade comidas a tu plan semanal y registra tu nutrición con Essential.", expect.any(Function));
  expect(screen.queryByRole("button", { name: "Confirm destination" })).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([true, false])("Spanish replacement/error feedback retains its existing outcome (ok=%s)", async ok => {
  await instance.changeLanguage("es");
  const success = jest.fn();
  jest.spyOn(console, "error").mockImplementation(() => {});
  (global.fetch as jest.Mock).mockResolvedValue({ ok, json: async () => ({
    success: ok,
    subjectId: "synthetic-owner",
    boardNamespace: "generalNutrition",
    weekStartISO: "2026-11-16",
    dateISO: "2026-11-18",
    slot: "dinner",
    wasOccupied: true,
  }) });
  render(<AddToMealPlanButton meal={meal} onSuccess={success} />, { wrapper: Wrapper });
  fireEvent.click(screen.getByRole("button", { name: "Añadir al plan" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm destination" }));
  if (ok) {
    await waitFor(() => expect(getPlanAddReturnNotice()).toMatchObject({
      wasReplaced: true,
      sourceFeature: "Favorites",
    }));
    expect(success).toHaveBeenCalledTimes(1);
  } else {
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "No se pudo añadir la comida a tu plan. Inténtalo de nuevo.",
        variant: "destructive",
      })
    ));
    expect(getPlanAddReturnNotice()).toBeNull();
    expect(success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm destination" })).toBeVisible();
  }
});

test("the actual MealCard estimate paragraph follows live language and preserves numbers/evidence", async () => {
  const file = "client/src/components/MealCard.tsx";
  const tree = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let paragraph: ts.JsxElement | undefined;
  function visit(node: ts.Node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === "p" &&
      node.getText(tree).includes("Carb split estimated.")) paragraph = node;
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (!paragraph) throw new Error("Expected actual MealCard estimate paragraph");
  const code = ts.transpileModule(`return (${paragraph.getText(tree)});`, {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  const actual = new Function("React", "t", "builderSnapshot", code);
  const snapshot = { estimated: true, unclassifiedCarbs: 7.4, issues: ["ORIGINAL_EVIDENCE"] };
  const before = JSON.stringify(snapshot);
  function Paragraph() { const { t } = useConsumerCopy("mealCard"); return actual(React, t, snapshot); }
  render(<Paragraph />, { wrapper: Wrapper });
  expect(screen.getByText(/ORIGINAL_EVIDENCE/)).toHaveTextContent("Carb split estimated. 7g other/unclassified carbs.");
  await act(async () => { await instance.changeLanguage("es"); });
  expect(screen.getByText(/ORIGINAL_EVIDENCE/)).toHaveTextContent("Distribución de carbohidratos estimada. 7g de otros carbohidratos o sin clasificar.");
  expect(screen.queryByText(/Carb split estimated/)).not.toBeInTheDocument();
  expect(JSON.stringify(snapshot)).toBe(before);
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(["en", "es"])("the actual protocol panel localizes its collapsed and expanded screenshot states in %s", async language => {
  await instance.changeLanguage(language);
  const user = { specialtyConditions: ["performance-nutrition", "oncology"], dailyCalorieTarget: 1634, dailyProteinTarget: 129 };
  const before = JSON.stringify(user);
  render(<ProtocolVisibilityPanel user={user} />, { wrapper: Wrapper });
  expect(screen.getByText(language === "es" ? "Basado en" : "Built using")).toBeVisible();
  expect(screen.getByText(language === "es" ? "Rendimiento deportivo" : "Athletic Performance")).toBeVisible();
  expect(screen.getByText(language === "es" ? "1634 cal/día · 129g de proteína" : "1634 cal/day · 129g protein")).toBeVisible();
  const toggle = screen.getByRole("button", { name: language === "es" ? "Cómo se elaboró para ti" : "How This Was Built For You" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(language === "es" ? "Protocolos aplicados" : "Protocols Applied")).toBeVisible();
  expect(screen.getAllByText(language === "es" ? "Protocolo oncológico" : "Oncology Protocol")).toHaveLength(2);
  expect(screen.getByText(language === "es" ? "Nutrición para el rendimiento" : "Performance Nutrition")).toBeVisible();
  expect(screen.getByText(language === "es" ? "Alta" : "High")).toBeVisible();
  expect(screen.getByText(language === "es" ? "Moderado" : "Moderate")).toBeVisible();
  expect(screen.getByText(language === "es"
    ? "Al generar esta comida, se aplicaron todos los protocolos activos y las reglas alimentarias de tu perfil."
    : "All active protocols and dietary rules from your profile were applied when generating this meal.")).toBeVisible();
  expect(JSON.stringify(user)).toBe(before);
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([
  ["meal", "Por qué esta comida se ajusta a tu perfil"],
  ["beverage", "Por qué esta bebida se ajusta a tu perfil"],
  ["restaurant", "Por qué esta recomendación se ajusta a tu perfil"],
] as const)("the %s explanation heading follows live language without rewriting original reasoning", async (context, heading) => {
  const user = { specialtyCondition: "oncology" };
  const original = "ORIGINAL_CLINICAL_REASONING: 1634 cal/day, 129g protein.";
  render(<ProtocolVisibilityPanel user={user} context={context} reasoning={original} whyThisComplies="ORIGINAL_UNUSED_FALLBACK" />, { wrapper: Wrapper });
  fireEvent.click(screen.getByRole("button", { name: "How This Was Built For You" }));
  await act(async () => { await instance.changeLanguage("es"); });
  expect(screen.getByRole("button", { name: "Cómo se elaboró para ti" })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(heading)).toBeVisible();
  expect(screen.getByText(original)).toBeVisible();
  expect(screen.queryByText("ORIGINAL_UNUSED_FALLBACK")).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([
  ["beverage", "Al generar esta bebida, se aplicaron todos los protocolos activos y las reglas alimentarias de tu perfil."],
  ["restaurant", "Al generar esta recomendación, se aplicaron todos los protocolos activos y las reglas alimentarias de tu perfil."],
] as const)("the %s panel uses its complete Spanish fallback sentence", async (context, explanation) => {
  await instance.changeLanguage("es");
  render(<ProtocolVisibilityPanel user={{ specialtyCondition: "oncology" }} context={context} />, { wrapper: Wrapper });
  fireEvent.click(screen.getByRole("button", { name: "Cómo se elaboró para ti" }));
  expect(screen.getByText(explanation)).toBeVisible();
});

test("all canonical protocol/diet labels have Spanish display resources without changing their maps", async () => {
  const canonical = JSON.stringify({ PROTOCOL_MAP, DIET_MAP });
  const labels = new Set([
    ...Object.values(PROTOCOL_MAP).flatMap(protocol => [protocol.outcomeLabel, protocol.displayLabel]),
    ...Object.values(DIET_MAP),
  ]);
  for (const label of labels) expect(consumerSpanish[label]?.trim()).toBeTruthy();
  await instance.changeLanguage("es");
  render(<ProtocolVisibilityPanel user={{
    medicalConditions: ["oncology", "diabetes", "cardiac", "renal", "thyroid"],
    dietaryRestrictions: ["vegan", "gluten-free"],
  }} />, { wrapper: Wrapper });
  expect(screen.getByText("+3 más")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cómo se elaboró para ti" }));
  expect(screen.getByText("Identidad alimentaria")).toBeVisible();
  expect(screen.getByText(consumerSpanish.Vegan)).toBeVisible();
  expect(screen.getByText("Sin gluten")).toBeVisible();
  expect(JSON.stringify({ PROTOCOL_MAP, DIET_MAP })).toBe(canonical);
  expect(global.fetch).not.toHaveBeenCalled();
});


test.each([
  [409, "en"],
  [409, "es"],
  [503, "en"],
  [503, "es"],
] as const)("destination recovery for HTTP %s in %s", async (status, language) => {
  await instance.changeLanguage(language);

  const success = jest.fn();

  jest.spyOn(console, "error").mockImplementation(() => {});

  (global.fetch as jest.Mock).mockResolvedValue({
    ok: false,
    status,
    json: async () => ({
      error: "Destination authority unavailable",
    }),
  });

  render(
    <AddToMealPlanButton meal={meal} onSuccess={success} />,
    { wrapper: Wrapper }
  );

  fireEvent.click(screen.getByRole("button", {
    name: language === "es" ? "Añadir al plan" : "Add to Plan",
  }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole("button", {
    name: "Confirm destination",
  }));

  await waitFor(() => {
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      description: language === "es"
        ? "No se pudo añadir la comida a tu plan. Inténtalo de nuevo."
        : "Failed to add meal to your plan. Please try again.",
      variant: "destructive",
    })
  );
  expect(getPlanAddReturnNotice()).toBeNull();

  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(success).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();

  expect(screen.getByRole("button", {
    name: "Confirm destination",
  })).toBeVisible();
});
