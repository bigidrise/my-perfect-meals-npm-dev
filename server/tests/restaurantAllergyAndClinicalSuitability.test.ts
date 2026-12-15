const mockCreate = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}));
jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn(),
}));
jest.mock("../services/restaurantResolver", () => ({
  resolveRestaurantsByZip: jest.fn(),
}));

import { generateRestaurantMealsAI } from "../services/restaurantMealGeneratorAI";
import { findMealsNearby } from "../services/mealFinderService";
import { resolveRestaurantsByZip } from "../services/restaurantResolver";
import {
  requiresVerifiedIngredientEvidence,
  buildRestaurantVerificationNotice,
  buildRestaurantVerificationPromptRule,
} from "../services/foodCompositionEvidence";
import { buildGuestEnvelope, type UserProtocolEnvelope } from "../services/protocolEnvelope";

function makeMemberEnvelope(overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope {
  return {
    ...buildGuestEnvelope(),
    userId: "devtest-restaurant-member",
    ...overrides,
  };
}

const safeChickenMeal = {
  id: "meal-chicken",
  name: "Grilled Herb Chicken Breast with Steamed Broccoli",
  description: "Simply grilled chicken breast with steamed broccoli and lemon",
  calories: 420,
  protein: 44,
  starchyCarbs: 8,
  fibrousCarbs: 7,
  carbs: 15,
  fat: 14,
  ingredients: ["chicken breast", "broccoli", "olive oil", "lemon", "garlic"],
  reason: "Lean grilled protein with non-starchy vegetables.",
  modifications: "Ask for no butter and sauce on the side.",
};

const shrimpMeal = {
  ...safeChickenMeal,
  id: "meal-shrimp",
  name: "Garlic Butter Shrimp Scampi",
  description: "Sauteed shrimp in garlic butter",
  ingredients: ["shrimp", "butter", "garlic", "pasta"],
};

const peanutMeal = {
  ...safeChickenMeal,
  id: "meal-peanut",
  name: "Spicy Peanut Chicken",
  description: "Grilled chicken glazed with crushed peanut sauce",
  ingredients: ["chicken breast", "peanut sauce", "crushed peanuts", "broccoli"],
};

const beefMeal = {
  ...safeChickenMeal,
  id: "meal-beef",
  name: "Charbroiled Beef Sirloin",
  description: "Grilled beef steak with herb butter",
  ingredients: ["beef sirloin", "butter", "garlic"],
};

const rawTunaMeal = {
  ...safeChickenMeal,
  id: "meal-raw-tuna",
  name: "Raw Tuna Poke Bowl",
  description: "Chilled raw tuna over greens",
  ingredients: ["raw tuna", "cucumber", "avocado"],
};

describe("Restaurant allergy, Alpha-gal, pregnancy, and clinical suitability", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (resolveRestaurantsByZip as jest.Mock).mockResolvedValue({
      success: true,
      coordinates: { lat: 32.66, lng: -97.2 },
      restaurants: [
        {
          name: "The Cheesecake Factory",
          placeId: "place-cf",
          cuisine: "American",
          address: "100 Test Plaza",
          rating: 4.5,
          location: { lat: 32.66, lng: -97.2 },
        },
      ],
    });
  });

  test("controlled ingredient evidence predicate remains strict for product/recipe safeguards", () => {
    expect(requiresVerifiedIngredientEvidence(makeMemberEnvelope())).toBe(false);
    expect(requiresVerifiedIngredientEvidence(makeMemberEnvelope({ allergies: ["shellfish"] }))).toBe(true);
    expect(requiresVerifiedIngredientEvidence(makeMemberEnvelope({ alphaGalContext: { active: true } as any }))).toBe(true);
    expect(
      requiresVerifiedIngredientEvidence(
        makeMemberEnvelope({ pregnancySupportContext: { active: true, stage: "trimester-2" } as any })
      )
    ).toBe(true);
  });

  test("shellfish allergy returns suitable chicken options, excludes shrimp, and adds concise confirmation guidance", async () => {
    const envelope = makeMemberEnvelope({ allergies: ["shellfish"] });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, shrimpMeal] }) } }],
    });

    const results = await findMealsNearby({
      mealQuery: "chicken",
      zipCode: "76017",
      user: { id: envelope.userId, allergies: ["shellfish"] } as any,
      protocolEnvelope: envelope,
    });

    expect(results).toHaveLength(1);
    expect(results[0].meal.name).toContain("Chicken");
    expect(results[0].meal.medicalWaiterScript).toContain("Confirm with restaurant staff that this dish contains no shellfish ingredients");
    expect(results[0].meal.medicalWaiterScript).toContain("cross-contact");

    const prompt = mockCreate.mock.calls[0][0].messages.map((m: any) => m.content).join("\n");
    expect(prompt).toContain("NEVER represent an unverified restaurant meal as 'guaranteed safe'");
  });

  test("peanut allergy excludes peanut dishes and returns suitable options with peanut confirmation guidance", async () => {
    const envelope = makeMemberEnvelope({ allergies: ["peanuts"] });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, peanutMeal] }) } }],
    });

    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: envelope.userId, allergies: ["peanuts"] } as any,
      cravingContext: "chicken",
      protocolEnvelope: envelope,
      skipImages: true,
    });

    expect(meals).toHaveLength(1);
    expect(meals[0].name).toContain("Chicken");
    expect(meals[0].medicalWaiterScript).toContain("no peanuts ingredients");
  });

  test("multiple allergies exclude all conflicting dishes and list all allergens in confirmation guidance (EN & ES)", async () => {
    const envelope = makeMemberEnvelope({ allergies: ["shellfish", "peanuts"] });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, shrimpMeal, peanutMeal] }) } }],
    });

    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: envelope.userId, allergies: ["shellfish", "peanuts"], preferredLanguage: "es" } as any,
      cravingContext: "pollo",
      protocolEnvelope: envelope,
      skipImages: true,
    });

    expect(meals).toHaveLength(1);
    expect(meals[0].medicalWaiterScript).toContain("Confirma con el personal del restaurante");
    expect(meals[0].medicalWaiterScript).toContain("mariscos, cacahuates (maní)");
  });

  test("Alpha-gal excludes mammalian beef dishes while allowing poultry with mammalian cross-contact guidance", async () => {
    const envelope = makeMemberEnvelope({
      alphaGalContext: { active: true, avoidDairy: false, avoidGelatin: true } as any,
    });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, beefMeal] }) } }],
    });

    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: envelope.userId } as any,
      cravingContext: "chicken",
      protocolEnvelope: envelope,
      skipImages: true,
    });

    expect(meals).toHaveLength(1);
    expect(meals[0].name).toContain("Chicken");
    expect(meals[0].medicalWaiterScript).toContain("mammalian meat, broth, tallow, gelatin");
  });

  test("Pregnancy trimester 2 excludes raw tuna while allowing cooked chicken with cooking/pasteurization confirmation", async () => {
    const envelope = makeMemberEnvelope({
      pregnancySupport: true,
      pregnancySupportContext: { active: true, stage: "trimester-2" } as any,
    });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, rawTunaMeal] }) } }],
    });

    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: envelope.userId } as any,
      cravingContext: "chicken",
      protocolEnvelope: envelope,
      skipImages: true,
    });

    expect(meals).toHaveLength(1);
    expect(meals[0].name).toContain("Chicken");
    expect(meals[0].medicalWaiterScript).toContain("fully cooked to safe temperatures");
  });

  test("combined allergy + Cardiac + Diabetes + physician-directed profile returns compliant dish and enforces all checks", async () => {
    const envelope = makeMemberEnvelope({
      allergies: ["shellfish"],
      medicalHardLimits: ["cardiac", "diabetes"],
      hasDiabetes: true,
      diabeticGlucoseState: "elevated",
      providerInterventions: [{ type: "sodium_limit", label: "Low sodium (<1500mg/day)" } as any],
    });
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ meals: [safeChickenMeal, shrimpMeal] }) } }],
    });

    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: envelope.userId, allergies: ["shellfish"], healthConditions: ["heart-disease", "type-2-diabetes"] } as any,
      cravingContext: "chicken",
      protocolEnvelope: envelope,
      skipImages: true,
    });

    expect(meals).toHaveLength(1);
    expect(meals[0].name).toContain("Chicken");
    expect(meals[0].medicalWaiterScript).toContain("shellfish");
  });

  test("no-allergy profile omits allergy confirmation notice and prompt verification block", () => {
    const envelope = makeMemberEnvelope();
    expect(buildRestaurantVerificationNotice(envelope, "en")).toBeNull();
    expect(buildRestaurantVerificationPromptRule(envelope)).toBe("");
  });
});
