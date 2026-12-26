/** Mandatory child meal restrictions. Synthetic profiles; AI, database and images are mocked. */
const mockAiCreate = jest.fn();
const mockLoad = jest.fn();
const mockDbExecute = jest.fn();
const mockImage = jest.fn();

jest.mock("openai", () => ({ __esModule: true, default: jest.fn(() => ({ chat: { completions: { create: mockAiCreate } } })) }));
jest.mock("../db", () => ({ db: { execute: mockDbExecute } }));
jest.mock("../services/imageLifecycle", () => ({ processMealImageForSave: jest.fn() }));
jest.mock("../services/pediatric/recipeImage", () => ({ generatePediatricRecipeImage: mockImage }));
jest.mock("../services/pediatric/authoritativeChildAccess", () => ({
  loadOwnedActiveChildProfile: mockLoad, loadOwnedActiveChildProfiles: jest.fn(async () => []),
}));
jest.mock("../services/pediatric/pediatricResolver", () => ({
  resolvePediatricContextFromInput: jest.fn(async () => null),
}));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.authUser = { id: "parent", preferredLanguage: req.headers["x-lang"] ?? "en" }; next();
  },
}));

import express from "express";
import request from "supertest";
import createDish from "../routes/my-perfect-beginning";
import profileRouter from "../routes/myPerfectBeginning";
import {
  childHardStop, childMealRestrictions, childMealViolations, savedChildAllergies,
} from "../services/pediatric/childMealSafetyGate";

const id = (n: number) => `${n}`.repeat(8) + "-1111-4111-8111-111111111111";
const child = (n: number, extra: Record<string, unknown> = {}) => ({
  id: id(n), user_id: "parent", name: `Child${n}`, age_stage: "preschool", date_of_birth: "2022-01-01",
  allergies: [], allergy_details: [], medical_conditions: [], feeding_concerns: [], feeding_ability: {},
  dietary_preferences: [], dislikes: [], sensory_issues: [], ...extra,
});
let profiles: Record<string, any> = {};
const app = express();
app.use(express.json());
app.use("/api", createDish);
app.use("/api", profileRouter);

const reply = (value: unknown) => ({ choices: [{ message: { content: JSON.stringify(value) } }] });
const recipe = (ingredient: string) => reply({
  recipeName: "Soft Rice Bowl", ageStageSuitability: "preschool",
  ingredients: [{ name: ingredient, quantity: "1 cup" }], instructions: ["Cook until soft."],
  servingGuidance: "Small bowl.", textureAndChokingPreparation: "Soft pieces.", allergenAlerts: [],
  whyThisVersionIsBetter: "Simple.", serveSuggestion: "Serve warm.", funPresentationIdea: "Use a bright bowl.",
});

beforeEach(() => {
  jest.clearAllMocks();
  profiles = {};
  mockLoad.mockImplementation(async (_owner: string, childId: string) => profiles[childId] ?? null);
  // The route's own profile queries return the same synthetic rows.
  mockDbExecute.mockImplementation(async (query: any) => {
    const text = JSON.stringify(query);
    return { rows: Object.values(profiles).filter(p => text.includes(p.id)) };
  });
  mockImage.mockResolvedValue({ imageUrl: "https://example.test/meal.jpg", imageGeneration: {} });
});

describe("hard stops", () => {
  const now = new Date("2026-12-25T00:00:00Z");
  test.each([
    ["early_infant", { age_stage: "early_infant" }],
    ["early_infant", { age_stage: "beginning_foods", date_of_birth: "2026-09-01" }],
    ["pku", { medical_conditions: ["PKU"] }],
    ["pku", { medical_conditions: ["Phenylketonuria"] }],
    ["g_tube", { feeding_ability: { hasFeedingTube: true } }],
    ["g_tube", { g_tube: true }],
  ])("%s from %j", (expected, extra) => {
    expect(childHardStop([child(1), child(2, extra)], "preschool", now)).toBe(expected);
  });

  test("does not block an ordinary child or a six-month-old", () => {
    expect(childHardStop([child(1, { medical_conditions: ["Eczema", "Hearing tubes"] })], "preschool", now)).toBeNull();
    expect(childHardStop([child(1, { age_stage: "beginning_foods", date_of_birth: "2026-06-20" })], undefined, now)).toBeNull();
  });
});

describe("restrictions", () => {
  test("saved detailed and listed allergies are both kept, and preferences stay preferences", () => {
    const saved = savedChildAllergies(child(1, {
      allergies: ["Milk", "Kiwi", "Peas"],
      allergy_details: [{ allergen: "Milk", severity: "confirmed_allergy" }, { allergen: "Peas", severity: "preference_avoidance" }],
    }));
    expect(saved.map(a => [a.customAllergenName ?? a.allergenId, a.severity])).toEqual([
      ["milk", "confirmed_allergy"], ["Peas", "preference_avoid"], ["Kiwi", "confirmed_allergy"],
    ]);
  });

  const restrictions = childMealRestrictions([
    child(1, { allergies: ["Milk"] }), child(2, { allergies: ["Egg", "Tree Nuts"], medical_conditions: ["Celiac disease"] }),
  ]);
  test.each(["cheddar cheese", "scrambled eggs", "chopped walnuts", "wheat bread", "pearl barley"])("rejects %s", food => {
    expect(childMealViolations({ name: "Bowl", ingredients: [food] }, restrictions).length).toBeGreaterThan(0);
  });
  test("keeps clearly labelled substitutes and safe foods", () => {
    expect(childMealViolations({
      name: "Dairy-Free Rice Bowl",
      ingredients: ["dairy-free cheese", "oat milk", "rice noodles", "egg-free mayo", "soft carrots"],
    }, restrictions)).toEqual([]);
  });
});

describe("routes", () => {
  const options = () => request(app).post("/api/meal-options");

  test("meal ideas are blocked before AI for PKU, including a second selected child", async () => {
    profiles = { [id(1)]: child(1), [id(2)]: child(2, { medical_conditions: ["PKU"] }) };
    const res = await options().set("x-lang", "es").send({ childProfileId: id(1), childProfileIds: [id(1), id(2)], foodRequest: "pasta" });
    expect(res.body).toMatchObject({ blocked: true, blockReason: "pku", options: [] });
    expect(res.body.educationMessage).toContain("fenilcetonuria");
    expect(mockAiCreate).not.toHaveBeenCalled();
  });

  test.each([["feeding tube", { feeding_ability: { hasFeedingTube: true } }], ["infant", { age_stage: "early_infant" }]])(
    "meal ideas are blocked before AI for %s", async (_label, extra) => {
      profiles = { [id(1)]: child(1, extra) };
      expect((await options().send({ childProfileId: id(1), foodRequest: "pasta" })).body.blocked).toBe(true);
      expect(mockAiCreate).not.toHaveBeenCalled();
    });

  test("meal ideas get conditions and every child's allergies, and unsafe ideas are removed", async () => {
    profiles = { [id(1)]: child(1, { medical_conditions: ["Celiac disease"] }), [id(2)]: child(2, { allergies: ["Peanut"] }) };
    mockAiCreate.mockResolvedValue(reply({ options: [
      { id: "1", name: "Peanut Noodles", description: "With peanut sauce" },
      { id: "2", name: "Chicken and Rice", description: "Soft and simple" },
    ] }));
    const res = await options().send({ childProfileId: id(1), childProfileIds: [id(1), id(2)], foodRequest: "noodles" });
    expect(res.body.options.map((o: any) => o.id)).toEqual(["2"]);
    const prompt = mockAiCreate.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("peanut");
    expect(prompt).toContain("celiac disease");
  });

  const generate = (body: Record<string, unknown>) =>
    request(app).post("/api/create-dish").send({ ageStage: "preschool", foodRequest: "rice bowl", ...body });

  test.each([["pku", { medical_conditions: ["PKU"] }], ["g_tube", { feeding_ability: { hasFeedingTube: true } }]])(
    "multi-child recipes are blocked before AI for %s", async (reason, extra) => {
      profiles = { [id(1)]: child(1), [id(2)]: child(2, extra) };
      const res = await generate({ childProfileIds: [id(1), id(2)] });
      expect(res.body).toMatchObject({ blocked: true, blockReason: reason });
      expect(mockAiCreate).not.toHaveBeenCalled();
      expect(mockImage).not.toHaveBeenCalled();
    });

  test("an unresolved child is never silently dropped", async () => {
    profiles = { [id(1)]: child(1) };
    expect((await generate({ childProfileIds: [id(1), "not-a-child"] })).status).toBe(404);
    expect((await generate({ childProfileIds: [id(1), id(3)] })).status).toBe(404);
    expect(mockAiCreate).not.toHaveBeenCalled();
  });

  test("a saved allergy reaches the recipe prompt and an unsafe recipe is not returned", async () => {
    profiles = { [id(1)]: child(1, { allergy_details: [{ allergen: "Milk", severity: "confirmed_allergy" }] }) };
    mockAiCreate.mockResolvedValue(recipe("cheddar cheese"));
    const res = await generate({ childProfileId: id(1), allergies: [] });
    expect(JSON.stringify(mockAiCreate.mock.calls[0][0].messages).toLowerCase()).toContain("milk");
    expect(res.status).toBe(409);
    expect(mockImage).not.toHaveBeenCalled();
  });

  test("an age-compatible safe recipe for two children is still returned", async () => {
    profiles = { [id(1)]: child(1, { allergies: ["Milk"] }), [id(2)]: child(2, { allergies: ["Egg"] }) };
    mockAiCreate.mockResolvedValue(recipe("soft cooked rice"));
    const res = await generate({ childProfileIds: [id(1), id(2)] });
    expect(res.status).toBe(200);
    expect(res.body.recipe.recipeName).toBe("Soft Rice Bowl");
  });
});
