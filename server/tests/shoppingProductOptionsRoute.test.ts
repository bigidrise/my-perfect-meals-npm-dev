/** @jest-environment node */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { canonicalShoppingIngredient } from "../../shared/shoppingProductSelection";
import { boundedPreviousProductKeys } from "../../shared/productRefresh";
import { groceryChoiceKey } from "../services/groceryChoiceMemory";
import { approvedProductDiscoveryEnabled } from "../../shared/productDiscoveryCapability";

// Exercise the real route registration/handler with synthetic dependencies only.
function productionRoute(mode = "production", deployment?: string) {
  const handlers = new Map<string, Function>();
  const shopping = jest.fn().mockResolvedValue({ catalogMatches: [], searched: 0 });
  const generic = jest.fn().mockResolvedValue({ catalogMatches: [] });
  const legacy = jest.fn().mockResolvedValue({ advice: [] });
  const memory = { read: jest.fn().mockResolvedValue({ shownNames: ["Synthetic Oil"], preferredName: null }),
    prefer: jest.fn().mockResolvedValue(undefined) };
  const router = { post: (path: string, handler: Function) => handlers.set(path, handler) };
  const source = readFileSync("server/routes/groceryCoach.ts", "utf8");
  const { code } = transformSync(source, {
    loader: "ts", format: "cjs", supported: { "dynamic-import": false },
  });
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, console,
    process: { env: { NODE_ENV: mode, REPLIT_DEPLOYMENT: deployment } },
    require: (name: string) => {
      if (name === "express") return { Router: () => router };
      if (name.endsWith("/productDiscoveryCapability")) return { approvedProductDiscoveryEnabled };
      if (name.endsWith("/shoppingProductSelection")) return { canonicalShoppingIngredient };
      if (name.endsWith("/productRefresh")) return { boundedPreviousProductKeys };
      if (name.endsWith("/findShoppingProductRecommendationsDevelopment")) {
        return { findShoppingProductRecommendationsDevelopment: shopping };
      }
      if (name.endsWith("/findProductDevelopment")) return {
        findProductDevelopment: generic,
        ProductSubjectContextUnavailableError: class extends Error {},
      };
      if (name.endsWith("/productAdvisor")) return {
        getProductAdvisorEngine: () => ({ buildCartRecommendations: legacy }),
      };
      if (name.endsWith("/groceryChoiceMemory")) return {
        groceryChoiceKey, developmentGroceryChoiceStore: async () => memory,
      };
      return {};
    },
  });
  async function request(body: Record<string, unknown>, authenticated = true, path = "/product-advisor") {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    await handlers.get(path)!({
      body, authUser: authenticated ? { id: "synthetic-owner" } : undefined,
    }, res);
    return res;
  }
  return { request, shopping, generic, legacy, memory };
}

const input = {
  mode: "find_product", ingredients: ["olive oil"],
  shoppingIngredient: { originalName: "olive oil", requirements: [] },
};

test("explicit new-options requests reach the lookup without changing the ingredient", async () => {
  const f = productionRoute("development");
  await f.request({
    ...input,
    findNewOptions: true,
    previousProductKeys: ["product-a", "product-b", "product-c", "product-d"],
  });
  expect(f.shopping).toHaveBeenCalledWith("synthetic-owner", input.shoppingIngredient, {
    useSharedWorkflow: true,
    findNewOptions: true,
    previousProductKeys: ["product-a", "product-b", "product-c"],
  });
});

test("only an authenticated owner's previously shown name can become a usual choice", async () => {
  const f = productionRoute("development");
  const body = { query: "olive oil", productName: "Synthetic Oil", userId: "foreign-owner" };
  expect((await f.request(body, false, "/product-preference")).status).toHaveBeenCalledWith(401);
  expect((await f.request({ ...body, productName: "Unseen Oil" }, true, "/product-preference")).status).toHaveBeenCalledWith(409);
  await f.request(body, true, "/product-preference");
  expect(f.memory.prefer).toHaveBeenCalledTimes(1);
  expect(f.memory.prefer).toHaveBeenCalledWith("synthetic-owner", groceryChoiceKey("olive oil"), "olive oil", "Synthetic Oil");
  expect((await productionRoute().request(body, true, "/product-preference")).status).toHaveBeenCalledWith(404);
});

test.each([
  ["development", undefined],
  ["production", undefined],
  ["development", "1"],
  ["production", "1"],
])("Shopping dispatches the shared workflow: %s / %s", async (mode, deployment) => {
  const f = productionRoute(mode, deployment);
  const res = await f.request(input);
  expect(f.shopping).toHaveBeenCalledWith("synthetic-owner", input.shoppingIngredient, {
    useSharedWorkflow: true,
  });
  expect(f.generic).not.toHaveBeenCalled();
  expect(f.legacy).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ catalogMatches: [] }));
});

test("Production Product Options still requires authentication", async () => {
  const f = productionRoute();
  const res = await f.request(input, false);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(f.shopping).not.toHaveBeenCalled();
});

test.each([
  { ...input, shoppingIngredient: null },
  { ...input, shoppingIngredient: { originalName: "milk", requirements: [] } },
  { ...input, ingredients: ["olive oil", "milk"] },
])("Production rejects invalid or substituted original ingredients", async body => {
  const f = productionRoute();
  const res = await f.request(body);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(f.shopping).not.toHaveBeenCalled();
  expect(f.legacy).not.toHaveBeenCalled();
});

test.each([
  ["development", undefined], ["production", undefined],
  ["development", "1"], ["production", "1"],
])("generic catalog discovery uses the governed path: %s / %s", async (mode, deployment) => {
  const f = productionRoute(mode, deployment);
  await f.request({ mode: "find_product", ingredients: ["olive oil"] });
  expect(f.shopping).not.toHaveBeenCalled();
  expect(f.generic).toHaveBeenCalledWith("synthetic-owner", "olive oil");
  expect(f.legacy).not.toHaveBeenCalled();
});

test("generic Production catalog lookup preserves authentication and bounded input", async () => {
  const f = productionRoute();
  expect((await f.request({ mode: "find_product", ingredients: ["cheese"] }, false)).status).toHaveBeenCalledWith(401);
  expect((await f.request({ mode: "find_product", ingredients: ["cheese", "milk"] })).status).toHaveBeenCalledWith(400);
  expect(f.generic).not.toHaveBeenCalled();
  expect(f.legacy).not.toHaveBeenCalled();
});

test("ordinary meal advisor dispatch remains separate from explicit product discovery", async () => {
  const f = productionRoute();
  await f.request({ ingredients: ["olive oil"] });
  expect(f.generic).not.toHaveBeenCalled();
  expect(f.legacy).toHaveBeenCalledWith("synthetic-owner", ["olive oil"], undefined);
});
