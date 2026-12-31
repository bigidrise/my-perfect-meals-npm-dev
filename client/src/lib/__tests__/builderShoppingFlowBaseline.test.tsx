/** @jest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import BuilderShoppingBar from "@/components/BuilderShoppingBar";
import ShoppingAggregateBar from "@/components/ShoppingAggregateBar";
import { createDevelopmentShoppingListStore } from "@/stores/developmentShoppingListStore";
import { recipeIngredientTransfer } from "@/lib/shoppingIngredientTransfer";
import { DESKTOP_CONTENT_BAR } from "@/lib/desktopContentBar";
let mockShopping: any;
let mockDesktop = false;
jest.mock("@/hooks/useMealShopping", () => ({ useMealShopping: () => mockShopping }));

let mockStore: ReturnType<typeof createDevelopmentShoppingListStore>;
const mockNavigate = jest.fn();
const mockToast = jest.fn();
jest.mock("wouter", () => ({ useLocation: () => ["/weekly-meal-board", mockNavigate] }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => mockDesktop }));
jest.mock("@/lib/shoppingMetadataGate", () => ({ shoppingMetadataEnabled: true }));
jest.mock("@/stores/shoppingListStore", () => ({
  useShoppingListStore: { getState: () => mockStore.getState() },
}));
jest.mock("@/lib/apiRequest", () => ({ apiRequest: () => { throw new Error("Live API forbidden"); } }));
jest.mock("@/lib/boardApi", () => ({
  getDayLists: (board: any, day: string) => board.days[day] || { breakfast: [], lunch: [], dinner: [], snacks: [] },
}));
jest.mock("@/hooks/useWeekBoardCache", () => ({
  useWeekBoardCache: () => ({ getWeek: () => null, setWeek: jest.fn(), invalidateWeeks: jest.fn() }),
}));
jest.mock("@/lib/activeBuilderNs", () => ({ getActiveBuilderNs: () => null }));
jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (p: string) => p }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/utils/dateRange", () => ({
  getRolling7Days: () => ["2026-11-09", "2026-11-10", "2026-11-11"],
}));
jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock("@capacitor/share", () => ({ Share: { share: jest.fn() } }));

let rows: any[];
let serial: number;
const clone = (value: any) => JSON.parse(JSON.stringify(value));
beforeEach(() => {
  mockDesktop = false;
  mockShopping = { available: false, checked: true, legacyAllowed: true, pending: false, message: "", result: null };
  localStorage.clear();
  localStorage.setItem("userId", "synthetic-builder-audit");
  rows = [];
  serial = 0;
  jest.clearAllMocks();
  global.fetch = jest.fn(() => { throw new Error("Network forbidden"); });
  mockStore = createDevelopmentShoppingListStore(jest.fn(async (url: string, init: RequestInit = {}) => {
    if (!init.method) return { items: clone(rows), shoppingMetadataVersion: 1, ownerUserId: "synthetic-builder-audit" };
    const body = JSON.parse(String(init.body));
    if (init.method === "POST" && url === "/api/shopping-list") {
      const items = body.items.map((i: any) => ({ ...clone(i), id: `audit-${++serial}`, userId: "synthetic-builder-audit" }));
      rows.push(...items);
      return { items: clone(items) };
    }
    if (init.method === "PATCH") {
      const item = rows.find(i => url === `/api/shopping-list-v2/${i.id}`);
      if (!item) throw new Error("Unknown synthetic shopping row");
      Object.assign(item, clone(body));
      return { item: clone(item) };
    }
    throw new Error(`Unexpected synthetic request ${url}`);
  }));
});
const meal = (id: string, quantity: number | string, servings = 3) => ({
  id, name: id, servings, ingredients: [{ name: "chicken breast", quantity, unit: "lb" }],
});
test("Create a Dish desktop footer stays inside the content column", () => {
  mockDesktop = true;
  const { container } = render(<ShoppingAggregateBar
    ingredients={[{ name: "rice", qty: 1, unit: "cup" }]}
    aboveBottomNav />);
  const style = (container.firstElementChild as HTMLElement).style;
  expect(DESKTOP_CONTENT_BAR.left).toBe("calc(240px + max(44px, (100vw - 1300px) / 2))");
  expect(DESKTOP_CONTENT_BAR.right).toBe("calc(max(44px, (100vw - 1300px) / 2))");
  expect(style.left).not.toBe("240px");
  expect(style.right).not.toBe("0px");
  expect(style.transform).toBe("");
  expect(style.bottom).toBe("0px");
});
test("Create a Dish mobile footer clears bottom navigation and the device safe area", () => {
  const { container } = render(<ShoppingAggregateBar
    ingredients={[{ name: "rice", qty: 1, unit: "cup" }]}
    aboveBottomNav />);
  const style = (container.firstElementChild as HTMLElement).style;
  expect(style.bottom).toBe("calc(var(--bottom-nav-height, 64px) + var(--safe-bottom, 0px))");
  expect(style.left).toBe("0px");
  expect(style.right).toBe("0px");
  expect(style.transform).toBe("");
});
const empty = () => ({ breakfast: [], lunch: [], dinner: [], snacks: [] });
function board() {
  return { days: {
    "2026-11-09": { ...empty(), lunch: [meal("recipe-a", 2)] },
    "2026-11-10": { ...empty(), dinner: [meal("recipe-b", 2)] },
    "2026-11-11": { ...empty(), dinner: [meal("not-selected", 9)] },
  } } as any;
}
test("existing builder selects multiple days, combines 2 lb + 2 lb, and persists only selected meals", async () => {
  render(<BuilderShoppingBar board={board()} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-choose-days-shopping"));
  fireEvent.click(screen.getByRole("button", { name: /11\/9/ }));
  fireEvent.click(screen.getByRole("button", { name: /11\/10/ }));
  fireEvent.click(screen.getByTestId("button-confirm-days-shopping"));
  await mockStore.getState().hydrate();
  expect(rows).toHaveLength(1);
  expect(Number(rows[0].quantity)).toBe(4);
  expect(mockStore.getState().items[0].quantity).toBe(4);
  expect(mockNavigate).toHaveBeenCalledWith("/shopping-list-v2");
});
test("recipe-total ingredients are not multiplied again by the meal's three servings", async () => {
  render(<BuilderShoppingBar board={board()} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-send-day-shopping"));
  await mockStore.getState().hydrate();
  expect(Number(rows[0].quantity)).toBe(2);
});
test("a six-serving recipe already scaled to 4 lb transfers 4 lb, not 24 lb", async () => {
  const adjusted = board();
  adjusted.days["2026-11-09"].lunch = [meal("scaled-recipe", 4, 6)];
  render(<BuilderShoppingBar board={adjusted} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-send-day-shopping"));
  await mockStore.getState().hydrate();
  expect(Number(rows[0].quantity)).toBe(4);
});
test.each(["1/2", "½", "1 1/2"])("shared preparation and real Development store preserve fraction %s", async q => {
  const prepared = recipeIngredientTransfer({ name: "flour", quantity: q, unit: "cup" }, { id: "fraction", name: "Fraction" });
  mockStore.getState().addItems([{ name: prepared.name, quantity: prepared.qty!, unit: prepared.unit, ingredientMetadata: prepared.ingredientMetadata }]);
  await mockStore.getState().hydrate();
  expect(Number(rows[0].quantity)).toBe(q === "1 1/2" ? 1.5 : .5);
});
test("different recipes preserve previous groceries and incompatible weight/volume units stay separate", async () => {
  mockStore.getState().addItems([
    { name: "chicken breast", quantity: 2, unit: "lb" },
    { name: "chicken breast", quantity: 16, unit: "oz" },
    { name: "chicken breast", quantity: 1, unit: "cup" },
    { name: "apples", quantity: 3, unit: "" },
  ]);
  await mockStore.getState().hydrate();
  expect(mockStore.getState().items.find(i => i.unit === "lb")?.quantity).toBe(3);
  expect(mockStore.getState().items.find(i => i.unit === "cup")?.quantity).toBe(1);
  expect(mockStore.getState().items.find(i => i.name === "apples")?.quantity).toBe(3);
});
test.each([["1/2", .5], ["¾", .75], ["0,5", .5], ["1 ½", 1.5]] as const)(
  "aggregate bar sends %s cup as %s, never as one", async (qty, expected) => {
    render(<ShoppingAggregateBar ingredients={[{ name: "flour", qty, unit: "cup" }]} />);
    fireEvent.click(screen.getByTestId("button-go-to-shopping-list"));
    await mockStore.getState().hydrate();
    expect(Number(rows[0].quantity)).toBe(expected);
  });
test.each([0, -1, Number.POSITIVE_INFINITY, "1/0"])(
  "an invalid amount (%p) adds nothing from the aggregate or builder bar", async bad => {
    const view = render(<ShoppingAggregateBar ingredients={[
      { name: "rice", qty: 1, unit: "cup" }, { name: "salt", qty: bad as any },
    ]} />);
    fireEvent.click(screen.getByTestId("button-go-to-shopping-list"));
    expect(screen.getByRole("status").textContent).toMatch(/Review ingredient names and quantities/);
    view.unmount();
    const meals = board();
    meals.days["2026-11-09"].lunch[0].ingredients.push({ name: "salt", quantity: bad });
    render(<BuilderShoppingBar board={meals} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
    fireEvent.click(screen.getByTestId("button-send-day-shopping"));
    await mockStore.getState().hydrate();
    expect(rows).toHaveLength(0);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
test.each([["to taste", "to taste"], ["2 to 3", "2 to 3"], [undefined, ""]] as const)(
  "an unresolved amount (%p) keeps the measured ingredients and is saved for review", async (amount, saved) => {
    const meals = board();
    meals.days["2026-11-09"].lunch[0].ingredients.push({ name: "black pepper", quantity: amount });
    render(<BuilderShoppingBar board={meals} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
    fireEvent.click(screen.getByTestId("button-send-day-shopping"));
    await mockStore.getState().hydrate();
    expect(rows.map(r => [r.name, r.quantity, r.quantityReview])).toEqual([
      ["chicken breast", 2, undefined], ["black pepper", saved, true],
    ]);
    expect(mockToast.mock.calls[0][0].description).toContain("need an amount");
    const pepper = mockStore.getState().items.find(i => i.name === "black pepper")!;
    expect(pepper.quantity).toBe(0);
    mockStore.getState().updateItem(pepper.id, { isChecked: true });
    mockStore.getState().updateItem(pepper.id, { quantity: 1, unit: "tsp" });
    await mockStore.getState().hydrate();
    expect(rows[1]).toMatchObject({ quantity: "1", unit: "tsp", checked: true });
    expect(mockStore.getState().items.find(i => i.name === "black pepper")!.quantityReview).toBeUndefined();
  });
test("ounces, pounds and their long names consolidate; cups stay separate", async () => {
  mockStore.getState().addItems([
    { name: "ground beef", quantity: 1, unit: "pound" },
    { name: "ground beef", quantity: 8, unit: "ounces" },
    { name: "ground beef", quantity: 1, unit: "cup" },
  ]);
  await mockStore.getState().hydrate();
  const items = mockStore.getState().items;
  expect(items).toHaveLength(2);
  expect(items.find(i => i.unit === "pound")?.quantity).toBeCloseTo(1.5, 4);
  expect(items.find(i => i.unit === "cup")?.quantity).toBe(1);
});
test("characterization: repeated current builder sends add again; Phase 2 must supply repeat protection", async () => {
  render(<BuilderShoppingBar board={board()} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-send-day-shopping"));
  await mockStore.getState().hydrate();
  fireEvent.click(screen.getByTestId("button-send-day-shopping"));
  await mockStore.getState().hydrate();
  expect(Number(rows[0].quantity)).toBe(4); // Known gap, deliberately unchanged here.
});
test("activated builder bulk uses stable selected recipes and waits for acknowledgement", async () => {
  let acknowledge: (value: any) => void = () => undefined;
  mockShopping = { ...mockShopping, available: true, send: jest.fn(() => new Promise(resolve => { acknowledge = resolve; })) };
  render(<BuilderShoppingBar board={board()} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-choose-days-shopping"));
  fireEvent.click(screen.getByRole("button", { name: /11\/9/ }));
  fireEvent.click(screen.getByRole("button", { name: /11\/10/ }));
  fireEvent.click(screen.getByTestId("button-confirm-days-shopping"));
  expect(mockShopping.send.mock.calls[0][0].map((s: any) => s.selectionId)).toEqual(["recipe:recipe-a", "recipe:recipe-b"]);
  expect(mockShopping.send.mock.calls[0][0][0].ingredients[0].quantity).toBe(2);
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  acknowledge({ committed: true });
  await screen.findByTestId("button-send-day-shopping");
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mockNavigate).toHaveBeenCalledWith("/shopping-list-v2");
  expect(rows).toHaveLength(0); // No second legacy/optimistic add.
});
test("activated whole-menu transfer uses the same identities and original fractions as its cards", async () => {
  mockShopping = { ...mockShopping, available: true, send: jest.fn(async () => ({ committed: true })) };
  render(<ShoppingAggregateBar recipes={[meal("course-a", "1/2"), meal("course-b", 2)]}
    ingredients={[{ name: "preparsed display quantity", qty: 99 }]} source="Gatherings" />);
  fireEvent.click(screen.getByTestId("button-go-to-shopping-list"));
  expect(mockShopping.send.mock.calls[0][0].map((s: any) => s.selectionId)).toEqual(["recipe:course-a", "recipe:course-b"]);
  expect(mockShopping.send.mock.calls[0][0][0].ingredients[0].quantity).toBe("1/2");
  expect(rows).toHaveLength(0);
});
test("unacknowledged builder save never reports success or navigates", async () => {
  mockShopping = { ...mockShopping, available: true, send: jest.fn(async () => null) };
  render(<BuilderShoppingBar board={board()} activeDayISO="2026-11-09" currentWeekStartISO="2026-11-09" />);
  fireEvent.click(screen.getByTestId("button-send-day-shopping"));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  expect(rows).toHaveLength(0);
});
