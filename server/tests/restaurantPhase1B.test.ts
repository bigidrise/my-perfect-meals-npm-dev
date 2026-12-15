/**
 * Phase 1B: Restaurant Intelligence and Customer Experience Correction
 *
 * Covers classification parity (The Cheesecake Factory broad-category guard),
 * dynamic culinary reasoning, explicit craving precedence over protein variety,
 * allergy-aware restaurant recommendations (exclude incompatible foods, not customers),
 * complete final safety boundary across howToOrder / modifications / swaps / buffetItems
 * without falsely blocking omission phrases ("no peanuts", "sin mariscos"),
 * physician / Alpha-gal / pregnancy / diabetic enforcement, bilingual EN/ES notices,
 * portion-range & Spanish unit parsing, macro-calorie sanity checks, and
 * personalized medicalWaiterScript preservation across fresh, cached, and translated flows.
 */

const mockCreate = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}));

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn(async () => null),
}));

import fs from "fs";
import path from "path";
import { classifyRestaurantArchetype } from "../services/restaurantCuisineArchetype";
import {
  buildRestaurantVerificationNotice,
  buildRestaurantVerificationPromptRule,
  localizeAllergenList,
  mergeRestaurantVerificationScript,
  requiresVerifiedIngredientEvidence,
} from "../services/foodCompositionEvidence";
import {
  extractActionableOrderingSafetyText,
  extractSwapReplacement,
  generateRestaurantMealsAI,
  stripOmissionPhrases,
} from "../services/restaurantMealGeneratorAI";
import { bindRestaurantServing } from "../../shared/restaurantServing";
import {
  localizedRestaurantCuisineNote,
  restaurantCuisineNote,
  restaurantMealHonorsCuisine,
  type RestaurantCuisineContext,
} from "../../shared/restaurantCuisine";
import { getawayRestaurantCards } from "../../shared/getawayRestaurantMeals";
import { buildGuestEnvelope, type UserProtocolEnvelope } from "../services/protocolEnvelope";

function makeEnvelope(overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope {
  return {
    ...buildGuestEnvelope(),
    userId: "phase1b-test-user",
    ...overrides,
  };
}

function mockAiMeals(meals: any[]) {
  mockCreate.mockResolvedValueOnce({
    choices: [{ message: { content: JSON.stringify({ meals }) } }],
  });
}

const VALID_CHICKEN_PLATE = {
  name: "Herb-Grilled Chicken Breast with Steamed Broccoli",
  description: "Lean grilled chicken breast seasoned with herbs alongside steamed broccoli and a light lemon drizzle.",
  calories: 430,
  protein: 44,
  starchyCarbs: 14,
  fibrousCarbs: 10,
  fat: 14,
  reason: "Supports steady energy and satiety with lean protein and fiber.",
  modifications: "Ask for no shellfish or peanuts on the grill and olive oil instead of butter.",
  ingredients: ["chicken breast", "broccoli", "olive oil", "lemon", "herbs"],
  buffetItems: [
    { food: "Grilled chicken breast", portion: "6 oz cooked", note: "grilled on clean surface" },
    { food: "Steamed broccoli", portion: "1-2 cups", note: "no butter" },
    { food: "Olive oil drizzle", portion: "1 tbsp", note: "on the side" },
  ],
  portionGuidance: "Suggested quantities and nutrition are estimates for this entire plate, including sides and sauces.",
  portionStatus: "complete",
  portionReason: "",
  menuAnchorItem: "Herb-Grilled Chicken",
  howToOrder: {
    askFor: "Herb-Grilled Chicken Breast with steamed broccoli",
    modify: ["no peanuts", "without shellfish", "olive oil on the side"],
    swap: ["mashed potatoes → extra steamed broccoli"],
  },
  medicalWaiterScript: "",
};

describe("Phase 1B — Restaurant Classification & Parity", () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    mockCreate.mockReset();
  });

  test("1. The Cheesecake Factory is NOT classified as cafe in Development or Production", () => {
    for (const env of ["development", "production"] as const) {
      process.env.NODE_ENV = env;
      const result = classifyRestaurantArchetype("The Cheesecake Factory", [
        "restaurant",
        "bakery",
        "cafe",
        "food",
        "point_of_interest",
      ]);
      expect(result.archetype.id).not.toBe("cafe");
      expect(result.archetype.label).not.toMatch(/cafe|coffee shop/i);
    }
  });

  test("Genuine cafe / coffee shop venues still classify as cafe", () => {
    const coffeeShop = classifyRestaurantArchetype("Blue Bottle Coffee", ["cafe", "coffee_shop", "food"]);
    expect(coffeeShop.archetype.id).toBe("cafe");
    const bakeryCafe = classifyRestaurantArchetype("Corner Bakery Cafe", ["restaurant", "bakery", "cafe"]);
    expect(bakeryCafe.archetype.id).toBe("cafe");
  });

  test("2. Saved Indian cuisine preference visiting an American restaurant allows chicken recommendations", () => {
    const ctx: RestaurantCuisineContext = {
      saved: "indian",
      explicit: null,
      observed: "american",
      displayLanguage: "en",
      note: null,
    };
    expect(restaurantCuisineNote(ctx)).toContain("rather than inventing indian dishes");
    expect(restaurantMealHonorsCuisine({ name: "Herb-Grilled Chicken Breast" }, ctx)).toBe(true);
  });
});

describe("Phase 1B — Generation Prompt, Allergy Suitability & Complete Safety Boundary", () => {
  const originalEnv = process.env.NODE_ENV;
  const originalKey = process.env.OPENAI_API_KEY;
  beforeEach(() => {
    process.env.NODE_ENV = "development";
    process.env.OPENAI_API_KEY = "test-key";
    mockCreate.mockReset();
  });
  afterAll(() => {
    process.env.NODE_ENV = originalEnv;
    process.env.OPENAI_API_KEY = originalKey;
  });

  test("3. Explicit chicken request takes precedence over random protein variety instructions", async () => {
    mockAiMeals([VALID_CHICKEN_PLATE]);
    const envelope = makeEnvelope();
    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      cravingContext: "chicken",
      user: { id: "u1", preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    expect(meals).toHaveLength(1);
    const sentPrompt = String(mockCreate.mock.calls[0]?.[0]?.messages?.[1]?.content ?? "");
    expect(sentPrompt).toContain('specifically craving "chicken"');
    expect(sentPrompt).not.toContain("Focus on different protein sources (chicken, fish, beef, turkey, plant-based)");
    expect(sentPrompt).not.toContain("keeps you full without a spike");
    expect(meals[0].reason).not.toContain("Processing classification is uncertain");
  });

  test("4 & 5. Shellfish-allergic customer receives compatible chicken and finfish recommendations with confirmation script", async () => {
    const salmonPlate = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Atlantic Salmon with Asparagus",
      description: "Grilled salmon fillet with roasted asparagus and lemon.",
      ingredients: ["salmon", "asparagus", "olive oil", "lemon"],
      buffetItems: [
        { food: "Grilled salmon fillet", portion: "6 oz cooked" },
        { food: "Roasted asparagus", portion: "1 cup" },
      ],
      howToOrder: {
        askFor: "Grilled Atlantic Salmon with asparagus",
        modify: ["no shellfish", "clean grill"],
        swap: ["butter → olive oil"],
      },
    };
    mockAiMeals([VALID_CHICKEN_PLATE, salmonPlate]);
    const envelope = makeEnvelope({ allergies: ["shellfish"] });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "Coastal Seafood Grill",
      cuisine: "Seafood",
      user: { id: "u1", allergies: ["shellfish"], preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    expect(meals.map((m) => m.name)).toEqual([
      "Herb-Grilled Chicken Breast with Steamed Broccoli",
      "Grilled Atlantic Salmon with Asparagus",
    ]);
    for (const meal of meals) {
      expect(meal.medicalWaiterScript).toMatch(/shellfish/i);
      expect(meal.medicalWaiterScript).toMatch(/shared fryers|cross-contact/i);
    }
  });

  test("5b. Shellfish-allergic user ordering Tilapia is NOT falsely blocked by Tell Your Server allergy script", async () => {
    const tilapiaMeal = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Tilapia with Lemon Herb Sauce",
      description: "Grilled tilapia fillet with lemon, olive oil, and steamed vegetables.",
      ingredients: ["tilapia fillet", "lemon", "olive oil", "herbs", "broccoli"],
      modifications: "Ask for olive oil instead of butter and confirm no shellfish cross-contact.",
      medicalWaiterScript:
        "I have a shellfish allergy. Please confirm ingredients, sauces, cooking oils, and shared fryers/grills are free of shellfish.",
      howToOrder: {
        askFor: "Grilled Tilapia with steamed broccoli",
        modify: ["no shellfish cross-contact", "olive oil on the side"],
        swap: ["mashed potatoes → steamed broccoli"],
      },
    };
    mockAiMeals([tilapiaMeal]);
    const envelope = makeEnvelope({ allergies: ["shellfish"] });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "Unknown",
      cravingContext: "Tilapia",
      user: { id: "u1", allergies: ["shellfish"], preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe("Grilled Tilapia with Lemon Herb Sauce");
    expect(meals[0].medicalWaiterScript).toMatch(/shellfish/i);
  });

  test("6 & 8. Peanut-containing sauces, oils, and proposed swaps are blocked, while omission directives are allowed", async () => {
    const swapIntroducesPeanutOil = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Chicken with Stir-Fried Greens",
      howToOrder: {
        askFor: "Grilled Chicken with Stir-Fried Greens",
        modify: ["sauce on the side"],
        swap: ["butter → peanut oil"],
      },
    };
    const hiddenSataySauce = {
      ...VALID_CHICKEN_PLATE,
      name: "Chicken Skewers with Satay Dipping Sauce",
      description: "Grilled chicken skewers served with rich satay sauce.",
      ingredients: ["chicken breast", "satay sauce", "cucumber"],
    };
    mockAiMeals([swapIntroducesPeanutOil, hiddenSataySauce, VALID_CHICKEN_PLATE]);
    const envelope = makeEnvelope({ allergies: ["peanuts"] });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "Bistro Grille",
      cuisine: "American",
      user: { id: "u1", allergies: ["peanuts"], preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    // Both peanut-oil swap and satay sauce dish are blocked; clean chicken plate
    // with "no peanuts" omission directive passes!
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(VALID_CHICKEN_PLATE.name);
  });

  test("7. Multiple simultaneous allergies remain enforced", async () => {
    const dairyDish = {
      ...VALID_CHICKEN_PLATE,
      name: "Chicken Alfredo with Parmesan Cream",
      ingredients: ["chicken breast", "heavy cream", "parmesan cheese", "pasta"],
    };
    const shrimpDish = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Shrimp Salad",
      ingredients: ["shrimp", "mixed greens", "olive oil"],
    };
    mockAiMeals([dairyDish, shrimpDish, VALID_CHICKEN_PLATE]);
    const envelope = makeEnvelope({ allergies: ["shellfish", "peanuts", "dairy"] });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: "u1", allergies: ["shellfish", "peanuts", "dairy"], preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(VALID_CHICKEN_PLATE.name);
  });

  test("9. Physician-assigned restrictions (oncology / clinical protocol) retain precedence", async () => {
    const restrictedDish = {
      ...VALID_CHICKEN_PLATE,
      name: "Chicken with Bacon",
      description: "Grilled chicken with bacon topping.",
      ingredients: ["chicken", "bacon", "broccoli"],
    };
    mockAiMeals([restrictedDish, VALID_CHICKEN_PLATE]);
    const envelope = makeEnvelope({
      oncologySupportContext: {
        enabled: true,
        source: "physician",
        assignedBy: "physician-1",
      } as any,
      providerInterventions: [
        {
          conditionKey: "oncology",
          severity: "high",
          notes: "Physician-assigned oncology food safety restrictions active",
          escalationFlag: false,
          activatedAt: new Date().toISOString(),
        },
      ],
    });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "American Bistro",
      cuisine: "American",
      user: { id: "u1", preferredLanguage: "en" } as any,
      protocolEnvelope: envelope,
      skipImages: true,
    });
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(VALID_CHICKEN_PLATE.name);
  });

  test("10. Alpha-gal and pregnancy safeguards remain enforced with confirmation scripts", async () => {
    const beefPlate = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Sirloin Steak",
      ingredients: ["beef sirloin", "broccoli"],
    };
    mockAiMeals([beefPlate, VALID_CHICKEN_PLATE]);
    const alphaGalEnvelope = makeEnvelope({
      alphaGalContext: { active: true, severity: "strict" } as any,
      dietaryIdentity: ["alpha-gal"],
    });
    const alphaGalMeals = await generateRestaurantMealsAI({
      restaurantName: "Steakhouse",
      cuisine: "American",
      user: { id: "u1", alphaGalProfile: { active: true }, preferredLanguage: "en" } as any,
      protocolEnvelope: alphaGalEnvelope,
      skipImages: true,
    });
    expect(alphaGalMeals).toHaveLength(1);
    expect(alphaGalMeals[0].name).toBe(VALID_CHICKEN_PLATE.name);
    expect(alphaGalMeals[0].medicalWaiterScript).toMatch(/mammalian/i);

    const rawSushi = {
      ...VALID_CHICKEN_PLATE,
      name: "Raw Tuna Sashimi Plate",
      description: "Fresh raw tuna sashimi with soy sauce.",
      ingredients: ["raw tuna", "soy sauce"],
    };
    mockAiMeals([rawSushi, VALID_CHICKEN_PLATE]);
    const pregnancyEnvelope = makeEnvelope({
      pregnancySupportContext: { active: true, stage: "trimester-2" } as any,
    });
    const pregnancyMeals = await generateRestaurantMealsAI({
      restaurantName: "Modern Kitchen",
      cuisine: "American",
      user: { id: "u1", preferredLanguage: "en" } as any,
      protocolEnvelope: pregnancyEnvelope,
      skipImages: true,
    });
    expect(pregnancyMeals).toHaveLength(1);
    expect(pregnancyMeals[0].name).toBe(VALID_CHICKEN_PLATE.name);
    expect(pregnancyMeals[0].medicalWaiterScript).toMatch(/fully cooked|pasteurized/i);
  });

  test("11. Diabetic restrictions reject high-glycemic sides while permitting compliant grilled chicken", async () => {
    const potatoDish = {
      ...VALID_CHICKEN_PLATE,
      name: "Grilled Chicken with Mashed Potatoes",
      ingredients: ["chicken breast", "mashed potatoes", "gravy"],
      starchyCarbs: 45,
      fibrousCarbs: 3,
      calories: 560,
    };
    mockAiMeals([potatoDish, VALID_CHICKEN_PLATE]);
    const diabeticEnvelope = makeEnvelope({
      hasDiabetes: true,
      diabeticGlucoseState: "elevated",
    });
    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: "u1", healthConditions: ["type 2 diabetes"], preferredLanguage: "en" } as any,
      protocolEnvelope: diabeticEnvelope,
      skipImages: true,
    });
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(VALID_CHICKEN_PLATE.name);
  });

  test("14. Macro-calorie sanity check rejects wildly contradictory nutrition without extra AI calls", async () => {
    const impossibleMacros = {
      ...VALID_CHICKEN_PLATE,
      name: "Broken Macro Chicken",
      calories: 120,
      protein: 50,
      starchyCarbs: 40,
      fibrousCarbs: 10,
      fat: 30, // Atwater = 670 kcal vs 120 kcal
    };
    mockAiMeals([impossibleMacros, VALID_CHICKEN_PLATE]);
    const meals = await generateRestaurantMealsAI({
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      user: { id: "u1", preferredLanguage: "en" } as any,
      protocolEnvelope: makeEnvelope(),
      skipImages: true,
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe(VALID_CHICKEN_PLATE.name);
  });
});

describe("Phase 1B — Actionable Ordering Helpers, Bilingual Notices, Portions & Cached Guidance", () => {
  test("stripOmissionPhrases and extractSwapReplacement preserve added/replacement foods and ignore omitted allergens", () => {
    expect(stripOmissionPhrases("no peanuts and add peanut oil")).toContain("peanut oil");
    expect(stripOmissionPhrases("sin mariscos pero agregar salsa de camarón")).toContain("camarón");
    expect(stripOmissionPhrases("no peanuts, without shellfish, olive oil on the side")).toBe("olive oil on the side");
    expect(stripOmissionPhrases("sin mariscos, sin cacahuates, aceite de oliva")).toBe("aceite de oliva");
    expect(extractSwapReplacement("butter → peanut oil")).toBe("peanut oil");
    expect(extractSwapReplacement("olive oil instead of butter")).toBe("olive oil");
    const extracted = extractActionableOrderingSafetyText({
      modifications: "Ask for no peanuts, grilled with sesame oil",
      howToOrder: {
        askFor: "Grilled Chicken",
        modify: ["no shellfish", "sauce on the side"],
        swap: ["fries → sweet potato"],
      },
    });
    expect(extracted.orderingText).not.toMatch(/peanuts|shellfish|fries/i);
    expect(extracted.orderingText).toMatch(/sesame oil/i);
    expect(extracted.orderingText).toMatch(/sweet potato/i);
  });

  test("13. English & Spanish verification notices localize allergen names cleanly", () => {
    const envelope = makeEnvelope({ allergies: ["shellfish", "peanuts", "tree nuts"] });
    expect(requiresVerifiedIngredientEvidence(envelope)).toBe(true);
    expect(localizeAllergenList(envelope.allergies, "es")).toBe(
      "mariscos, cacahuates (maní), frutos secos",
    );
    const esNotice = buildRestaurantVerificationNotice(envelope, "es")!;
    expect(esNotice).toContain("mariscos");
    expect(esNotice).toContain("cacahuates (maní)");
    expect(esNotice).toContain("frutos secos");
    expect(esNotice).toMatch(/freidoras|contacto cruzado/i);
    const merged = mergeRestaurantVerificationScript("Tengo alergia severa.", envelope, "es")!;
    expect(merged).toContain("Tengo alergia severa.");
    expect(merged).toContain("mariscos");
  });

  test("16 & 17. Reconciled verification prompt distinguishes confirmed menu items from suggested orders", () => {
    const envelope = makeEnvelope({ allergies: ["shellfish"] });
    const confirmedPrompt = buildRestaurantVerificationPromptRule(envelope, true);
    expect(confirmedPrompt).toContain("confirmed menu items");
    expect(confirmedPrompt).toContain("Exclude incompatible foods, not the customer");
    const fallbackPrompt = buildRestaurantVerificationPromptRule(envelope, false);
    expect(fallbackPrompt).toContain("suggested orders");
    expect(fallbackPrompt).not.toContain("Only recommend real, supported menu options");
  });

  test("14. Portion parser accepts practical ranges & Spanish units and removes technical model jargon", () => {
    const meal = { name: "Pollo a la parrilla", calories: 420, protein: 42, carbs: 18, fat: 14 };
    const completeEn = bindRestaurantServing(
      {
        buffetItems: [
          { food: "Grilled chicken breast", portion: "5-6 oz cooked" },
          { food: "Steamed vegetables", portion: "1-2 cups" },
        ],
      },
      meal,
    )!;
    expect(completeEn.status).toBe("complete");
    expect(completeEn.buffetItems).toHaveLength(2);

    const completeEs = bindRestaurantServing(
      {
        buffetItems: [
          { food: "Pechuga de pollo", portion: "6 onzas" },
          { food: "Brócoli al vapor", portion: "2 tazas" },
          { food: "Aceite de oliva", portion: "1 cucharada" },
        ],
      },
      meal,
    )!;
    expect(completeEs.status).toBe("complete");
    expect(completeEs.buffetItems).toHaveLength(3);

    const omitted = bindRestaurantServing(undefined, meal)!;
    expect(omitted.status).toBe("model_omitted");
    expect(omitted.portionGuidance).toMatch(/limited recommendation/i);
    expect(omitted.portionGuidance).not.toMatch(/the model did not supply/i);
  });

  test("12. Personalized medicalWaiterScript survives Getaway adaptation and Restaurant Guide cache normalization", () => {
    const script = "Confirm with restaurant staff that this dish contains no shellfish ingredients.";
    const cards = getawayRestaurantCards({
      compositionEvidence: "unverified",
      selectedVenue: { destinationName: "Resort" },
      restaurantName: "The Cheesecake Factory",
      cuisine: "American",
      recommendations: [
        {
          id: "m1",
          name: "Herb-Grilled Chicken",
          calories: 430,
          protein: 44,
          carbs: 24,
          fat: 14,
          medicalWaiterScript: script,
        },
      ],
    });
    expect(cards[0].recommendation.medicalWaiterScript).toBe(script);

    const guideSource = fs.readFileSync(
      path.join(process.cwd(), "client/src/pages/SocialRestaurantGuide.tsx"),
      "utf-8",
    );
    expect(guideSource).toContain("medicalWaiterScript");
    expect(guideSource).toContain('data-testid="restaurant-waiter-script"');
    const esNote = localizedRestaurantCuisineNote(
      { saved: "indian", explicit: null, observed: "american", displayLanguage: "es" },
      "es",
    );
    expect(esNote).toContain("india");
    expect(esNote).toContain("estadounidense");
  });
});
