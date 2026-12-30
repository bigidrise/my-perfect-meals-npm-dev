import { asRecipePreview, recipePreviewPermitted } from "../services/recipeNutritionReconciliation";

const envelope = { hasDiabetes: false, medicalHardLimits: [] as string[], medicalOptimization: ["weight loss"] };
const allowed = { accepted: true, envelope, numericClinicalAuthority: false };

describe("recipe preview without verified nutrition", () => {
  it("is allowed only for a client that can show it and nothing needing a number", () => {
    expect(recipePreviewPermitted(allowed)).toBe(true);
  });

  it.each([
    ["a client that did not ask", { accepted: false }],
    ["unknown protections", { envelope: null }],
    ["diabetes", { envelope: { ...envelope, hasDiabetes: true } }],
    ["a medical hard limit", { envelope: { ...envelope, medicalHardLimits: ["cardiac"] } }],
    ["a specialist protocol", { envelope: { ...envelope, resolvedProtocolIds: ["renal"] } }],
    ["a specialty condition", { envelope: { ...envelope, specialty: "oncology-support" } }],
    ["GLP-1 or diabetes targets", { numericClinicalAuthority: true }],
    ["requested macro targets", { requestedTargets: true }],
  ])("is refused with %s", (_label, override) => {
    expect(recipePreviewPermitted({ ...allowed, ...override })).toBe(false);
  });

  it("leaves no number that could be shown or logged", () => {
    const preview: any = asRecipePreview({
      name: "Pizza", ingredients: [{ name: "flour" }], calories: 280, protein: 8, carbs: 6, fat: 24,
      starchyCarbs: 4, fibrousCarbs: 2, nutrition: { calories: 560 }, perServingNutrition: { calories: 280 },
      medicalBadges: [{ label: "Low carb" }],
    });
    expect(preview).toEqual({
      name: "Pizza", ingredients: [{ name: "flour" }], medicalBadges: [],
      recipePreview: true, nutritionVerification: "unavailable",
    });
  });
});
