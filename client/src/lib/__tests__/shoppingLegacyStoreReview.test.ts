/** @jest-environment jsdom */
// The Production list store (the Development one has its own tests).
import { useShoppingListStore } from "@/stores/shoppingListStore";
import { apiRequest } from "@/lib/apiRequest";
import { buildConsolidatedItems } from "@/lib/shoppingConsolidation";

jest.mock("@/lib/developmentRuntimeFlag", () => ({ isDevelopmentRuntime: false }));
jest.mock("@/lib/shoppingMetadataGate", () => ({ shoppingMetadataEnabled: false }));
jest.mock("@/lib/apiRequest", () => ({ apiRequest: jest.fn() }));
const request = apiRequest as jest.Mock;
const bodies = (method: string) => request.mock.calls.filter(c => c[1]?.method === method).map(c => JSON.parse(c[1].body));
const server = (rows: any[]) => request.mockImplementation(async (_url, init) =>
  init?.method ? { items: [{ id: "server-new" }] } : { items: rows });
beforeEach(() => { request.mockReset(); localStorage.clear(); useShoppingListStore.setState({ items: [], isHydrating: false }); });

test("unreadable saved amounts load for review, not as one, and are never summed", async () => {
  server([
    { id: "a", name: "pepper", quantity: "to taste", unit: "" },
    { id: "b", name: "pepper", quantity: "2", unit: "" },
    { id: "c", name: "salt", quantity: "0", unit: "" },
  ]);
  await useShoppingListStore.getState().hydrate();
  const items = useShoppingListStore.getState().items;
  expect(items.map(i => [i.id, i.quantity, i.quantityReview])).toEqual([["a", 0, "to taste"], ["b", 2, undefined], ["c", 0, "0"]]);
  expect(buildConsolidatedItems(items)).toHaveLength(3);
  expect(bodies("PATCH")).toEqual([]); // nothing is rewritten on load
});

test("new unresolved items are sent as words, and resolving one saves the amount", async () => {
  server([]);
  useShoppingListStore.getState().addItems([{ name: "black pepper", quantity: 0, unit: "", quantityReview: "to taste" }]);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(bodies("POST")[0].items[0]).toMatchObject({ quantity: "to taste", quantityReview: true });
  const item = useShoppingListStore.getState().items[0];
  expect(item).toMatchObject({ quantity: 0, serverId: "server-new" });
  useShoppingListStore.getState().updateItem(item.id, { quantity: 2 });
  expect(useShoppingListStore.getState().items[0].quantityReview).toBeUndefined();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(bodies("PATCH")).toEqual([{ quantity: "2", unit: "" }]);
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const calls = () => request.mock.calls.filter(c => c[1]?.method)
  .map(c => [c[1].method, c[0], c[1].body ? JSON.parse(c[1].body) : undefined]);
const path = (id: string) => `/api/shopping-list-v2/${id}`;
const load = async (rows: any[]) => { server(rows); await useShoppingListStore.getState().hydrate(); request.mockClear(); };
const row = (id: string, extra: any = {}) => ({ id, name: "milk", quantity: "1", unit: "cup", checked: false, ...extra });

test("name, amount, unit, category and check state are all saved, changed fields only", async () => {
  await load([row("a")]);
  const store = useShoppingListStore.getState();
  store.updateItem("a", { name: "oat milk" });
  store.updateItem("a", { quantity: 2 });
  store.updateItem("a", { unit: "l" });
  store.updateItem("a", { category: "Pantry" });
  store.toggleItem("a");
  store.updateItem("a", { name: "oat milk" }); // unchanged
  store.updateItem("a", { quantity: -1 });     // never saved
  await settle();
  expect(calls()).toEqual([
    ["PATCH", path("a"), { name: "oat milk" }],
    ["PATCH", path("a"), { quantity: "2", unit: "cup" }],
    ["PATCH", path("a"), { quantity: "2", unit: "l" }],
    ["PATCH", path("a"), { category: "Pantry" }],
    ["PATCH", path("a"), { checked: true }],
  ]);
});

test("check all and delete through the list view are saved", async () => {
  await load([row("a"), row("b", { name: "eggs", unit: "" })]);
  const { items, replaceItems } = useShoppingListStore.getState();
  replaceItems(items.map(i => ({ ...i, isChecked: true })));
  replaceItems(useShoppingListStore.getState().items.filter(i => i.id !== "b"));
  await settle();
  expect(calls()).toEqual([
    // b was removed before its check state was sent, so only the delete goes.
    ["PATCH", path("a"), { checked: true }], ["DELETE", path("b"), undefined],
  ]);
});

test("a line combined from two rows keeps one total and deletes both when removed", async () => {
  await load([row("a"), row("b")]);
  expect(useShoppingListStore.getState().items).toHaveLength(1);
  useShoppingListStore.getState().updateItem("a", { quantity: 3 });
  await settle();
  expect(calls()).toEqual([["PATCH", path("a"), { quantity: "3", unit: "cup" }], ["DELETE", path("b"), undefined]]);
  await load([row("c"), row("d")]);
  useShoppingListStore.getState().removeItem("c");
  await settle();
  expect(calls().map(c => c.slice(0, 2))).toEqual([["DELETE", path("c")], ["DELETE", path("d")]]);
});

test("an edit or delete made while a row is being created reaches that row", async () => {
  server([]);
  const store = useShoppingListStore.getState();
  store.addItems([{ name: "rice", quantity: 1, unit: "cup" }]);
  const id = useShoppingListStore.getState().items[0].id;
  store.updateItem(id, { quantity: 4 });
  await settle();
  expect(calls().slice(1)).toEqual([["PATCH", path("server-new"), { quantity: "4", unit: "cup" }]]);
  useShoppingListStore.setState({ items: [] });
  request.mockClear();
  store.addItems([{ name: "rice", quantity: 1, unit: "cup" }]);
  store.removeItem(useShoppingListStore.getState().items[0].id);
  await settle();
  expect(calls().map(c => c[0])).toEqual(["POST", "DELETE"]);
});

test("a rejected edit is rolled back and reported", async () => {
  await load([row("a")]);
  request.mockRejectedValue(new Error("403"));
  useShoppingListStore.getState().updateItem("a", { quantity: 9 });
  await settle();
  expect(useShoppingListStore.getState().items[0].quantity).toBe(1);
  expect(useShoppingListStore.getState().lastSyncError).toContain("403");
});
