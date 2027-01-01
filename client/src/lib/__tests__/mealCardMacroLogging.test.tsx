/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { MealCard } from "@/components/MealCard";

jest.mock("wouter", () => ({ useLocation: () => ["/fixture", jest.fn()], useSearch: () => "" }));
const mockPost = jest.fn().mockResolvedValue({});
jest.mock("@/lib/api", () => ({ post: (...args: unknown[]) => mockPost(...args), get: jest.fn() }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("@/hooks/useTranslatedMeal", () => ({ useTranslatedMeal: () => ({ data: null, isFetching: false }) }));
jest.mock("@/hooks/useMeasurementSystem", () => ({ useMeasurementSystem: () => "us" }));
jest.mock("@/components/MealCardActions", () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
  MealCardAction: ({ children }: any) => <>{children}</>,
}));
jest.mock("@/components/FavoriteButton", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/AddToMealPlanButton", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ProtocolVisibilityPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/MealRefinementSheet", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/MealRefinementPanel", () => ({ MealRefinementPanel: () => null }));
jest.mock("@/components/DiabetesProtocolIndicator", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ui/MealImageSlot", () => ({ MealImageSlot: () => null }));

const one = { calories: 300, protein: 35, carbs: 20, fat: 8, starchyCarbs: 15, fibrousCarbs: 5 };
const times = (n: number) => Object.fromEntries(Object.entries(one).map(([k, v]) => [k, v * n]));
const card = (meal: Record<string, unknown>) => render(
  <MealCard date="2026-12-31" slot="dinner" onUpdated={() => {}}
    meal={{ id: "m", name: "Test meal", ingredients: [], ...meal } as any} />,
);
async function logged(label = "Log Macros") {
  fireEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
  return mockPost.mock.calls[0][1];
}
const expected = { kcal: 300, protein: 35, carbs: 20, fat: 8, starchyCarbs: 15, fibrousCarbs: 5 };

afterEach(async () => { cleanup(); mockPost.mockClear(); localStorage.clear(); await i18n.changeLanguage("en"); });

describe.each([1, 2, 4, 6])("a %i-serving recipe on a real meal card", n => {
  it("logs one serving from recipe totals", async () => {
    card({ servings: n, nutrition: times(n) });
    expect(await logged()).toMatchObject(expected);
  });
  it("does not divide per-serving nutrition again", async () => {
    card({ servings: 1, recipeServings: n, consumedServings: 1, nutritionBasis: "per-serving", nutrition: one });
    expect(await logged()).toMatchObject(expected);
  });
});

it("logs an unrecorded carb split as unknown, not zero", async () => {
  card({ servings: 2, nutrition: { calories: 600, protein: 70, carbs: 40, fat: 16 } });
  expect(await logged()).toMatchObject({ carbs: 20, starchyCarbs: null, fibrousCarbs: null });
});

const full: Record<string, number> = { ...one };

describe.each([["absent", undefined], ["null", null]] as const)("one %s value", (_label, blank) => {
  it.each(["protein", "carbs", "fat"])("offers no logging when %s is unknown", key => {
    card({ servings: 1, nutrition: { ...full, [key]: blank } });
    expect(screen.queryByRole("button", { name: "Log Macros" })).not.toBeInTheDocument();
  });
  // Existing rule: calories are arithmetic once all three macros are recorded.
  it("works calories out from the recorded macros", async () => {
    card({ servings: 1, nutrition: { ...full, calories: blank } });
    expect(await logged()).toMatchObject({ kcal: 35 * 4 + 20 * 4 + 8 * 9, protein: 35, carbs: 20, fat: 8 });
  });
});

it.each([
  ["protein", { protein: 0 }, { protein: 0 }],
  ["fat", { fat: 0 }, { fat: 0 }],
  ["carbs with a recorded split", { carbs: 0, starchyCarbs: 0, fibrousCarbs: 0 }, { carbs: 0, starchyCarbs: 0, fibrousCarbs: 0 }],
  ["starchy carbs", { starchyCarbs: 0, fibrousCarbs: 20 }, { starchyCarbs: 0, fibrousCarbs: 20 }],
])("logs a recorded zero: %s", async (_name, change, result) => {
  card({ servings: 1, nutrition: { ...full, ...change } });
  expect(await logged()).toMatchObject(result);
});

it("logs a zero split for a zero-carb meal without a recorded split", async () => {
  card({ servings: 1, nutrition: { calories: 212, protein: 35, carbs: 0, fat: 8 } });
  expect(await logged()).toMatchObject({ carbs: 0, starchyCarbs: 0, fibrousCarbs: 0 });
});

it("logs a recorded all-zero item as zero", async () => {
  card({ servings: 1, nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0 } });
  expect(await logged()).toMatchObject({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
});

it("works in Spanish", async () => {
  await i18n.changeLanguage("es");
  card({ servings: 4, nutrition: times(4) });
  expect(await logged("Registrar macros")).toMatchObject(expected);
  expect(await screen.findByText("Registrado ✓")).toBeInTheDocument();
});
