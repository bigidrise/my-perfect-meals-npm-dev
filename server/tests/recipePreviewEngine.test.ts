// Recipe Maker engine with a stubbed model: bounded repair and preview rules.
jest.mock("../services/mealImageGenerator", () => ({ generateMealImageUnified: jest.fn(async () => ""), normalizeMealTypeToSourceType: () => "meal" }));
jest.mock("../lib/auditLog", () => ({ auditLog: jest.fn(), logAudit: jest.fn(), writeAuditLog: jest.fn() }));
jest.mock("../storage", () => ({ storage: {} }));
// The profile read is unavailable here; the preloaded envelope stands in. Writes are ignored.
jest.mock("../db", () => {
  const write: any = new Proxy(() => write, { get: (_t, key) => (key === "then" ? (done: any) => done([]) : write) });
  return { db: { select: () => { throw new Error("no db"); }, insert: () => write, update: () => write } };
});
const calls: number[] = [];
let response: string[] = [];
jest.mock("openai", () => ({ __esModule: true, default: class { chat = { completions: { create: async () => { calls.push(1); return { choices: [{ message: { content: response[Math.min(calls.length - 1, response.length - 1)] } }] }; } } }; } }));
import { generateCravingMealOptions, getVarietyEmptyFailureKind } from "../services/unifiedMealPipeline";
import { buildGuestEnvelope } from "../services/protocolEnvelope";
const option = (name: string, unit = "cup", calories = 100) => ({ name, description: "Pizza.", ingredients: [
  { name: "almond flour", quantity: "1", unit: "cup" }, { name: "butter", quantity: "1", unit }, { name: "cream cheese", notes: "full-fat", quantity: "2", unit: "oz" }, { name: "house pizza seasoning", quantity: "1", unit: "tsp" } ],
  instructions: ["Mix the dough and knead.", "Bake at 450F for 12 minutes."], calories, protein: 3, carbs: 10, starchyCarbs: 8, fibrousCarbs: 2, fat: 2 });
const body = (unit: string, calories: number) => JSON.stringify({ options: ["Pizza A", "Pizza B", "Pizza C"].map(n => option("Margherita " + n, unit, calories)) });
async function run(extra: any, allow: boolean) {
  calls.length = 0;
  const env = { ...buildGuestEnvelope(), ...extra } as any;
  return generateCravingMealOptions("margherita pizza", "dinner", "tester", [], [], false, "recipe", undefined, undefined, undefined, null as any, false, undefined, undefined, undefined, "margherita pizza", undefined, undefined, undefined, undefined, { preloadedEnvelope: env, allowRecipePreview: allow });
}
it.each([
  ["repairs formatting then offers a preview when figures stay wrong", ["slices", "cup"], {}, true, 1, true, null],
  ["never previews to a client that did not ask", ["cup"], {}, false, 0, false, "nutrition_unreconciled"],
  ["never previews against a cardiac limit", ["cup"], { medicalHardLimits: ["cardiac"] }, true, 0, false, "nutrition_unreconciled"],
  ["reports a formatting failure as formatting", ["slices"], {}, true, 0, false, "generation_format_error"],
] as const)("%s", async (_label, units, extra, allow, count, preview, kind) => {
  response = units.map(unit => body(unit, 100));
  const result: any = await run(extra, allow);
  expect(result).toHaveLength(count);
  expect(result[0]?.recipePreview === true).toBe(preview);
  expect(getVarietyEmptyFailureKind(result)).toBe(kind);
  expect(calls.length).toBeLessThanOrEqual(3);
});
