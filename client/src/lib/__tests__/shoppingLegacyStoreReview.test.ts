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
  await Promise.resolve(); await Promise.resolve();
  expect(bodies("POST")[0].items[0]).toMatchObject({ quantity: "to taste", quantityReview: true });
  const item = useShoppingListStore.getState().items[0];
  expect(item).toMatchObject({ quantity: 0, serverId: "server-new" });
  useShoppingListStore.getState().updateItem(item.id, { quantity: 2 });
  expect(useShoppingListStore.getState().items[0].quantityReview).toBeUndefined();
  expect(bodies("PATCH")).toEqual([{ quantity: "2", unit: "" }]);
});
