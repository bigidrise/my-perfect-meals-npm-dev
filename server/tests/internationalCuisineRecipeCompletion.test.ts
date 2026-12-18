/**
 * International Cuisine Recipe Completion Regression Suite
 *
 * Covers all 11 supported cuisines from the platform cuisine catalog:
 *   American, Soul Food, Mexican, Italian, Indian, Chinese, Japanese,
 *   Mediterranean, Thai, Korean, Middle Eastern
 *
 * Priority coverage:
 *   - Indian (8 dishes): Masala Upma, Chicken Biryani, Chole Bhature,
 *     Paneer Tikka Masala, Masoor Dal, Dal Tadka, Aloo Gobi, Palak Paneer
 *   - Soul Food (3 dishes): Smothered Turkey Wings, Black-Eyed Peas and Rice,
 *     Baked Chicken with Sweet Potatoes
 *   - Japanese (2 regression controls): Grilled Miso Salmon with Daikon Salad,
 *     Silky Black Sesame Pudding
 *
 * Verifies:
 *   1. No contradictory measurement rules in initial or retry prompts.
 *   2. Early ingredient specification feedback combined with calorie plausibility
 *      and measurement retries before burning the final attempt.
 *   3. Bounded 1-pass targeted ingredient specification repair on final attempt,
 *      with full re-verification across all original safety, allergy, measurement,
 *      sanity, plausibility, and specification gates (fail-closed if violated).
 *   4. End-to-end meal card payload creation through generateFromDescriptionUnified
 *      across EN and ES.
 */

const mockOpenAICreate = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockOpenAICreate } },
  })),
}));

jest.mock("../services/protocolEnvelope", () => {
  const actual = jest.requireActual("../services/protocolEnvelope");
  return {
    ...actual,
    loadGenerationProtocolEnvelope: jest.fn(),
  };
});

jest.mock("../services/hubCoupling", () => {
  const actual = jest.requireActual("../services/hubCoupling");
  return {
    ...actual,
    ensureHubsRegistered: jest.fn().mockResolvedValue(undefined),
    resolveMultiHubCoupling: jest.fn().mockResolvedValue({
      primaryHubType: null,
      primaryCoupling: null,
      activeHubTypes: [],
      couplings: [],
      constraintIntersection: { blockedIngredients: [], advisoryNotes: [] },
      conflicts: [],
      combinedPromptFragment: null,
    }),
  };
});

jest.mock("../services/behavioralMemoryService", () => ({
  derivePreferenceProfile: jest.fn().mockResolvedValue(null),
  buildBehavioralMemoryPromptSection: jest.fn().mockReturnValue(""),
}));

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImage: jest.fn().mockResolvedValue(null),
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
}));

jest.mock("../services/imageService", () => ({
  generateImage: jest.fn().mockResolvedValue("https://example.com/mock-meal.jpg"),
}));

import { generateFromDescriptionUnified } from "../services/unifiedMealPipeline";
import {
  buildGuestEnvelope,
  loadGenerationProtocolEnvelope,
  type UserProtocolEnvelope,
} from "../services/protocolEnvelope";
import { mealVerificationFailure } from "../services/mealVerificationFailure";
import { evaluateNutritionPlausibility } from "../services/calorieEstimator";

const mockedLoadEnvelope = loadGenerationProtocolEnvelope as jest.MockedFunction<
  typeof loadGenerationProtocolEnvelope
>;

function makeEnvelope(overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope {
  return {
    ...buildGuestEnvelope(),
    userId: "11111111-1111-4111-8111-111111111111",
    allergies: ["shellfish"],
    preferredLanguage: "en",
    ...overrides,
  };
}

function aiJson(payload: Record<string, unknown>) {
  return { choices: [{ message: { content: JSON.stringify(payload) } }] };
}

interface CuisineCase {
  cuisine: string;
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  diet?: string[];
  language?: "en" | "es";
  description: string;
  recipe: Record<string, unknown>;
}

const ALL_CUISINE_CASES: CuisineCase[] = [
  // ── INDIAN (8 priority dishes) ─────────────────────────────────────────────
  {
    cuisine: "Indian",
    mealType: "breakfast",
    description: "Masala Upma. Roasted semolina sautéed with mustard seeds, curry leaves, green chilies, and mixed vegetables.",
    recipe: {
      name: "Masala Upma",
      description: "Savory roasted semolina breakfast with curry leaves, green chilies, and vegetables.",
      ingredients: [
        { name: "dry semolina", quantity: "0.5", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "mustard seeds", quantity: "0.5", unit: "tsp" },
        { name: "curry leaves", quantity: "10", unit: "each" },
        { name: "green chilies", quantity: "2", unit: "each" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "carrot", quantity: "1", unit: "small" },
        { name: "water", quantity: "1.5", unit: "cup" },
      ],
      instructions: ["Toast dry semolina until fragrant.", "Sauté mustard seeds, curry leaves, green chilies, onion, and carrot in olive oil.", "Simmer with water and fold in semolina until fluffy."],
      calories: 380, protein: 11, starchyCarbs: 52, fibrousCarbs: 6, fat: 14, cookingTime: "20 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Indian",
    mealType: "dinner",
    description: "Chicken Biryani. Fragrant basmati rice layered with spiced chicken, cardamom pods, cinnamon stick, and saffron.",
    recipe: {
      name: "Chicken Biryani",
      description: "Fragrant basmati rice layered with spiced bone-in chicken thighs and whole spices.",
      ingredients: [
        { name: "raw bone-in skinless chicken thighs", quantity: "6", unit: "oz" },
        { name: "uncooked basmati rice", quantity: "0.5", unit: "cup" },
        { name: "plain nonfat Greek yogurt", quantity: "3", unit: "tbsp" },
        { name: "onion", quantity: "1", unit: "medium" },
        { name: "cardamom pods", quantity: "2", unit: "pods" },
        { name: "cinnamon stick", quantity: "1", unit: "stick" },
        { name: "whole cloves", quantity: "2", unit: "cloves" },
        { name: "saffron", quantity: "1", unit: "pinch" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Marinate raw bone-in skinless chicken thighs in plain nonfat Greek yogurt and spices.", "Bloom cardamom pods, cinnamon stick, whole cloves, and sliced onion in olive oil.", "Layer chicken with par-cooked basmati rice and saffron, then steam until cooked through."],
      calories: 620, protein: 42, starchyCarbs: 68, fibrousCarbs: 4, fat: 18, cookingTime: "45 minutes", difficulty: "Medium",
    },
  },
  {
    cuisine: "Indian",
    mealType: "lunch",
    description: "Chole Bhature. Spiced chickpeas served with fluffy deep-fried bread.",
    recipe: {
      name: "Chole Bhature",
      description: "Spiced chickpeas paired with crisp golden deep-fried bhature bread.",
      ingredients: [
        { name: "canned chickpeas, drained and rinsed", quantity: "1", unit: "cup" },
        { name: "all-purpose wheat flour", quantity: "0.75", unit: "cup" },
        { name: "plain low-fat yogurt", quantity: "2", unit: "tbsp" },
        { name: "tomato", quantity: "1", unit: "medium" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "garam masala", quantity: "1", unit: "tsp" },
        { name: "vegetable oil", quantity: "1.5", unit: "cup" },
      ],
      instructions: ["Simmer drained canned chickpeas with onion, tomato, and garam masala.", "Knead all-purpose wheat flour with plain low-fat yogurt and water into a soft dough.", "Roll dough and deep-fry in hot vegetable oil until puffed and golden; drain well before serving."],
      calories: 1400, protein: 24, starchyCarbs: 98, fibrousCarbs: 14, fat: 95, cookingTime: "35 minutes", difficulty: "Medium",
    },
  },
  {
    cuisine: "Indian",
    mealType: "dinner",
    description: "Paneer Tikka Masala. Charred paneer cubes simmered in a spiced tomato-onion masala sauce.",
    recipe: {
      name: "Paneer Tikka Masala",
      description: "Charred paneer in an aromatic tomato-onion masala sauce.",
      ingredients: [
        { name: "full-fat paneer cheese", quantity: "4", unit: "oz" },
        { name: "crushed tomatoes", quantity: "1", unit: "cup" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "garlic", quantity: "2", unit: "cloves" },
        { name: "plain low-fat yogurt", quantity: "2", unit: "tbsp" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "garam masala", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Marinate full-fat paneer cheese in plain low-fat yogurt and garam masala, then sear.", "Simmer onion, garlic, and crushed tomatoes in olive oil into a smooth masala sauce.", "Fold seared paneer into the sauce and simmer 5 minutes."],
      calories: 510, protein: 24, starchyCarbs: 16, fibrousCarbs: 6, fat: 36, cookingTime: "30 minutes", difficulty: "Medium",
    },
  },
  {
    cuisine: "Indian",
    mealType: "dinner",
    diet: ["vegan"],
    description: "Masoor Dal. Red lentils simmered with turmeric, ginger, garlic, and tomato.",
    recipe: {
      name: "Masoor Dal",
      description: "Comforting vegan red lentils simmered with aromatics and warm Indian spices.",
      ingredients: [
        { name: "dry red lentils", quantity: "0.5", unit: "cup" },
        { name: "tomato", quantity: "1", unit: "medium" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "garlic", quantity: "2", unit: "cloves" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "ground turmeric", quantity: "0.5", unit: "tsp" },
        { name: "water", quantity: "2", unit: "cup" },
      ],
      instructions: ["Rinse dry red lentils and simmer in water with ground turmeric until tender.", "Sauté onion and garlic in olive oil, add diced tomato, and fold into the dal."],
      calories: 440, protein: 22, starchyCarbs: 52, fibrousCarbs: 14, fat: 14, cookingTime: "30 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Indian",
    mealType: "lunch",
    diet: ["vegan"],
    description: "Dal Tadka. Yellow split lentils tempered with cumin seeds, garlic, curry leaves, and cilantro.",
    recipe: {
      name: "Dal Tadka",
      description: "Vegan yellow lentils finished with a fragrant cumin and curry-leaf tempering.",
      ingredients: [
        { name: "dry yellow split lentils", quantity: "0.5", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "cumin seeds", quantity: "1", unit: "tsp" },
        { name: "garlic", quantity: "2", unit: "cloves" },
        { name: "curry leaves", quantity: "8", unit: "leaves" },
        { name: "tomato", quantity: "1", unit: "small" },
        { name: "water", quantity: "2", unit: "cup" },
      ],
      instructions: ["Simmer dry yellow split lentils in water until soft.", "Temper cumin seeds, sliced garlic, curry leaves, and tomato in olive oil and pour over the lentils."],
      calories: 430, protein: 21, starchyCarbs: 50, fibrousCarbs: 13, fat: 14, cookingTime: "30 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Indian",
    mealType: "lunch",
    diet: ["vegan"],
    description: "Aloo Gobi. Roasted potatoes and cauliflower florets tossed with turmeric, cumin, and ginger.",
    recipe: {
      name: "Aloo Gobi",
      description: "Vegan spiced potatoes and cauliflower sautéed with whole cumin and turmeric.",
      ingredients: [
        { name: "potato", quantity: "1", unit: "medium" },
        { name: "cauliflower florets", quantity: "2", unit: "cup" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "ground turmeric", quantity: "0.5", unit: "tsp" },
        { name: "cumin seeds", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Bloom cumin seeds in olive oil and sauté diced onion.", "Add cubed potato, cauliflower florets, and ground turmeric; cook covered until tender."],
      calories: 340, protein: 9, starchyCarbs: 42, fibrousCarbs: 10, fat: 14, cookingTime: "25 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Indian",
    mealType: "dinner",
    diet: ["vegetarian"],
    description: "Palak Paneer. Velvety spiced spinach puree with seared paneer cubes.",
    recipe: {
      name: "Palak Paneer",
      description: "Vegetarian spiced spinach curry with golden seared paneer.",
      ingredients: [
        { name: "full-fat paneer cheese", quantity: "4", unit: "oz" },
        { name: "fresh baby spinach", quantity: "4", unit: "cup" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "garlic", quantity: "2", unit: "cloves" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "garam masala", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Blanch fresh baby spinach and blend into a smooth puree.", "Sauté onion, garlic, and garam masala in olive oil, stir in spinach puree, and fold in seared full-fat paneer cheese."],
      calories: 460, protein: 24, starchyCarbs: 10, fibrousCarbs: 7, fat: 35, cookingTime: "25 minutes", difficulty: "Easy",
    },
  },

  // ── SOUL FOOD (3 priority dishes) ──────────────────────────────────────────
  {
    cuisine: "Soul Food",
    mealType: "dinner",
    description: "Smothered Turkey Wings. Tender turkey wings in rich savory gravy with collard greens.",
    recipe: {
      name: "Smothered Turkey Wings",
      description: "Slow-braised bone-in skin-on turkey wings in savory onion gravy with collard greens.",
      ingredients: [
        { name: "raw bone-in skin-on turkey wings", quantity: "8", unit: "oz" },
        { name: "onion", quantity: "1", unit: "medium" },
        { name: "all-purpose wheat flour", quantity: "2", unit: "tbsp" },
        { name: "low-sodium chicken broth", quantity: "1.5", unit: "cup" },
        { name: "fresh collard greens, chopped", quantity: "2", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Brown raw bone-in skin-on turkey wings in olive oil.", "Sauté onion, whisk in all-purpose wheat flour and low-sodium chicken broth, and braise until tender.", "Simmer chopped collard greens alongside and serve with gravy."],
      calories: 590, protein: 46, starchyCarbs: 22, fibrousCarbs: 7, fat: 34, cookingTime: "60 minutes", difficulty: "Medium",
    },
  },
  {
    cuisine: "Soul Food",
    mealType: "lunch",
    description: "Black-Eyed Peas and Rice. Simmered black-eyed peas with bell pepper, onion, garlic, and long-grain rice.",
    recipe: {
      name: "Black-Eyed Peas and Rice",
      description: "Hearty Southern black-eyed peas served over fluffy white rice.",
      ingredients: [
        { name: "canned black-eyed peas, drained and rinsed", quantity: "1", unit: "cup" },
        { name: "cooked long-grain white rice", quantity: "1", unit: "cup" },
        { name: "bell pepper", quantity: "1", unit: "small" },
        { name: "onion", quantity: "1", unit: "small" },
        { name: "garlic", quantity: "2", unit: "cloves" },
        { name: "bay leaves", quantity: "1", unit: "leaf" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Sauté diced onion, bell pepper, and garlic in olive oil.", "Simmer drained canned black-eyed peas with bay leaf until flavorful and serve over cooked long-grain white rice."],
      calories: 490, protein: 16, starchyCarbs: 72, fibrousCarbs: 11, fat: 14, cookingTime: "25 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Soul Food",
    mealType: "dinner",
    description: "Baked Chicken with Sweet Potatoes. Herb-roasted bone-in chicken thighs with roasted sweet potato and green beans.",
    recipe: {
      name: "Baked Chicken with Sweet Potatoes",
      description: "Seasoned bone-in skinless chicken thighs baked alongside caramelized sweet potato.",
      ingredients: [
        { name: "raw bone-in skinless chicken thighs", quantity: "6", unit: "oz" },
        { name: "sweet potato", quantity: "1", unit: "medium" },
        { name: "fresh green beans", quantity: "1.5", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "smoked paprika", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Season raw bone-in skinless chicken thighs and cubed sweet potato with olive oil and smoked paprika.", "Bake at 400°F until chicken reaches 165°F and sweet potato is tender; roast green beans for the last 12 minutes."],
      calories: 520, protein: 38, starchyCarbs: 34, fibrousCarbs: 9, fat: 22, cookingTime: "40 minutes", difficulty: "Easy",
    },
  },

  // ── JAPANESE (2 regression controls) ───────────────────────────────────────
  {
    cuisine: "Japanese",
    mealType: "dinner",
    description: "Grilled Miso Salmon with Daikon Salad. Miso-glazed salmon fillet with crisp daikon and cucumber salad.",
    recipe: {
      name: "Grilled Miso Salmon with Daikon Salad",
      description: "Savory miso-glazed salmon served with a crisp daikon-cucumber salad.",
      ingredients: [
        { name: "raw skinless Atlantic salmon fillet", quantity: "6", unit: "oz" },
        { name: "white miso paste", quantity: "1", unit: "tbsp" },
        { name: "cucumber", quantity: "0.5", unit: "medium" },
        { name: "shredded daikon radish", quantity: "1", unit: "cup" },
        { name: "rice vinegar", quantity: "1", unit: "tbsp" },
        { name: "toasted sesame oil", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Brush raw skinless Atlantic salmon fillet with white miso paste and grill until flaky.", "Toss shredded daikon radish and sliced cucumber with rice vinegar and toasted sesame oil."],
      calories: 410, protein: 39, starchyCarbs: 6, fibrousCarbs: 5, fat: 24, cookingTime: "20 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Japanese",
    mealType: "snack",
    description: "Silky Black Sesame Pudding. Smooth chilled black sesame custard pudding.",
    recipe: {
      name: "Silky Black Sesame Pudding",
      description: "Lightly sweetened chilled Japanese black sesame pudding.",
      ingredients: [
        { name: "unsweetened soy milk", quantity: "1", unit: "cup" },
        { name: "ground black sesame seeds", quantity: "1", unit: "tbsp" },
        { name: "maple syrup", quantity: "1", unit: "tbsp" },
        { name: "unflavored gelatin powder", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Warm unsweetened soy milk and whisk in ground black sesame seeds, maple syrup, and unflavored gelatin powder.", "Chill 2 hours until silky and set."],
      calories: 210, protein: 9, starchyCarbs: 18, fibrousCarbs: 2, fat: 11, cookingTime: "15 minutes", difficulty: "Easy",
    },
  },

  // ── REMAINING 8 SUPPORTED CUISINES ─────────────────────────────────────────
  {
    cuisine: "American",
    mealType: "dinner",
    description: "Grilled Sirloin Steak with Roasted Potatoes and Broccoli.",
    recipe: {
      name: "Grilled Sirloin Steak with Roasted Potatoes and Broccoli",
      description: "Classic American seared beef sirloin with herb potatoes and broccoli.",
      ingredients: [
        { name: "raw trimmed beef sirloin steak", quantity: "6", unit: "oz" },
        { name: "potato", quantity: "1", unit: "medium" },
        { name: "broccoli florets", quantity: "2", unit: "cup" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
        { name: "rosemary", quantity: "1", unit: "sprig" },
      ],
      instructions: ["Roast cubed potato and broccoli florets with olive oil and rosemary sprig.", "Grill raw trimmed beef sirloin steak to desired doneness and rest 5 minutes."],
      calories: 540, protein: 46, starchyCarbs: 34, fibrousCarbs: 8, fat: 22, cookingTime: "30 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Mexican",
    mealType: "lunch",
    language: "es",
    description: "Tacos de Pollo Asado con jalapeños, cebolla y cilantro fresco.",
    recipe: {
      name: "Tacos de Pollo Asado",
      description: "Pechuga de pollo asada con tortillas de maíz, jalapeño y cilantro fresco.",
      ingredients: [
        { name: "pechuga de pollo cruda sin piel y sin hueso", quantity: "6", unit: "oz" },
        { name: "tortillas de maíz", quantity: "3", unit: "oz" },
        { name: "cebolla", quantity: "0.5", unit: "mediana" },
        { name: "jalapeno", quantity: "1", unit: "pequeno" },
        { name: "limon", quantity: "1", unit: "pequeno" },
        { name: "aceite de oliva", quantity: "1", unit: "cucharadita" },
      ],
      instructions: ["Asa la pechuga de pollo cruda sin piel y sin hueso con aceite de oliva.", "Sirve en tortillas de maíz con cebolla picada, jalapeño y jugo de limón."],
      calories: 460, protein: 44, starchyCarbs: 40, fibrousCarbs: 6, fat: 11, cookingTime: "20 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Italian",
    mealType: "dinner",
    description: "Pasta e Fagioli with cannellini beans, whole wheat pasta, fresh basil, and rosemary.",
    recipe: {
      name: "Pasta e Fagioli",
      description: "Hearty Italian bean and whole wheat pasta soup with fresh herbs.",
      ingredients: [
        { name: "canned cannellini beans, drained and rinsed", quantity: "1", unit: "cup" },
        { name: "dry whole wheat ditalini pasta", quantity: "2", unit: "oz" },
        { name: "crushed tomatoes", quantity: "1", unit: "cup" },
        { name: "carrot", quantity: "1", unit: "small" },
        { name: "basil", quantity: "6", unit: "leaves" },
        { name: "rosemary", quantity: "1", unit: "sprig" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Sauté diced carrot and rosemary sprig in olive oil.", "Simmer crushed tomatoes, drained cannellini beans, and dry whole wheat ditalini pasta in water until tender; finish with fresh basil leaves."],
      calories: 520, protein: 21, starchyCarbs: 72, fibrousCarbs: 15, fat: 15, cookingTime: "30 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Chinese",
    mealType: "dinner",
    description: "Ginger Scallion Steamed Cod with steamed rice and sautéed greens.",
    recipe: {
      name: "Ginger Scallion Steamed Cod",
      description: "Delicate steamed cod fillet topped with ginger, scallions, and light soy.",
      ingredients: [
        { name: "raw skinless cod fillet", quantity: "6", unit: "oz" },
        { name: "cooked jasmine rice", quantity: "1", unit: "cup" },
        { name: "scallions", quantity: "2", unit: "each" },
        { name: "grated fresh ginger", quantity: "1", unit: "tbsp" },
        { name: "low-sodium soy sauce", quantity: "1", unit: "tbsp" },
        { name: "toasted sesame oil", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Steam raw skinless cod fillet with grated fresh ginger until flaky.", "Top with sliced scallions, low-sodium soy sauce, and toasted sesame oil; serve with cooked jasmine rice."],
      calories: 410, protein: 38, starchyCarbs: 46, fibrousCarbs: 2, fat: 6, cookingTime: "20 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Mediterranean",
    mealType: "lunch",
    description: "Lemon Herb Grilled Chicken with Quinoa and Cucumber Salad.",
    recipe: {
      name: "Lemon Herb Grilled Chicken with Quinoa Salad",
      description: "Zesty grilled chicken breast paired with quinoa, cucumber, and fresh oregano.",
      ingredients: [
        { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
        { name: "cooked quinoa", quantity: "1", unit: "cup" },
        { name: "cucumber", quantity: "0.5", unit: "medium" },
        { name: "tomato", quantity: "1", unit: "small" },
        { name: "lemon", quantity: "1", unit: "small" },
        { name: "oregano", quantity: "4", unit: "leaves" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Grill raw boneless skinless chicken breast with lemon juice, oregano leaves, and olive oil.", "Serve over cooked quinoa with diced cucumber and tomato."],
      calories: 510, protein: 46, starchyCarbs: 38, fibrousCarbs: 7, fat: 18, cookingTime: "25 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Thai",
    mealType: "dinner",
    diet: ["vegan"],
    description: "Thai Lemongrass Tofu Green Curry with kaffir lime leaves and jasmine rice.",
    recipe: {
      name: "Thai Lemongrass Tofu Green Curry",
      description: "Fragrant vegan green curry simmered with lemongrass, kaffir lime leaves, and extra-firm tofu.",
      ingredients: [
        { name: "extra-firm tofu, pressed and cubed", quantity: "6", unit: "oz" },
        { name: "light canned coconut milk", quantity: "0.75", unit: "cup" },
        { name: "cooked jasmine rice", quantity: "1", unit: "cup" },
        { name: "lemongrass", quantity: "1", unit: "stalk" },
        { name: "kaffir lime leaves", quantity: "3", unit: "leaves" },
        { name: "green curry paste", quantity: "1", unit: "tbsp" },
        { name: "zucchini", quantity: "1", unit: "small" },
      ],
      instructions: ["Simmer green curry paste with light canned coconut milk, bruised lemongrass stalk, and kaffir lime leaves.", "Add cubed extra-firm tofu and sliced zucchini until tender; serve with cooked jasmine rice."],
      calories: 520, protein: 22, starchyCarbs: 52, fibrousCarbs: 6, fat: 24, cookingTime: "25 minutes", difficulty: "Easy",
    },
  },
  {
    cuisine: "Korean",
    mealType: "dinner",
    description: "Beef Bibimbap with sautéed spinach, carrot, steamed rice, and a fried egg.",
    recipe: {
      name: "Beef Bibimbap",
      description: "Korean rice bowl with seared lean beef, vegetables, and a large egg.",
      ingredients: [
        { name: "raw lean ground beef (93% lean)", quantity: "4", unit: "oz" },
        { name: "cooked short-grain white rice", quantity: "1", unit: "cup" },
        { name: "large egg", quantity: "1", unit: "large" },
        { name: "fresh baby spinach", quantity: "2", unit: "cup" },
        { name: "carrot", quantity: "1", unit: "small" },
        { name: "toasted sesame oil", quantity: "1", unit: "tsp" },
        { name: "gochujang chili paste", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Sear raw lean ground beef and sauté spinach and julienned carrot in toasted sesame oil.", "Fry large egg and assemble over cooked short-grain white rice with gochujang chili paste."],
      calories: 530, protein: 35, starchyCarbs: 54, fibrousCarbs: 5, fat: 18, cookingTime: "25 minutes", difficulty: "Medium",
    },
  },
  {
    cuisine: "Middle Eastern",
    mealType: "dinner",
    description: "Spiced Lamb and Chickpea Tagine with cinnamon stick, shallot, and fresh mint.",
    recipe: {
      name: "Spiced Lamb and Chickpea Tagine",
      description: "Aromatic slow-simmered lamb shoulder and chickpeas with cinnamon and mint.",
      ingredients: [
        { name: "raw trimmed boneless lamb shoulder", quantity: "5", unit: "oz" },
        { name: "canned chickpeas, drained and rinsed", quantity: "0.75", unit: "cup" },
        { name: "shallot", quantity: "1", unit: "medium" },
        { name: "tomato", quantity: "1", unit: "medium" },
        { name: "cinnamon stick", quantity: "1", unit: "stick" },
        { name: "mint", quantity: "6", unit: "leaves" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Brown raw trimmed boneless lamb shoulder with sliced shallot and cinnamon stick in olive oil.", "Simmer with diced tomato and drained chickpeas until tender; garnish with fresh mint leaves."],
      calories: 560, protein: 38, starchyCarbs: 28, fibrousCarbs: 8, fat: 32, cookingTime: "50 minutes", difficulty: "Medium",
    },
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockOpenAICreate.mockReset();
});

describe("International Cuisine Recipe Completion Regression", () => {

  test.each(ALL_CUISINE_CASES)(
    "completes full recipe & meal card for $cuisine — $recipe.name",
    async (tc) => {
      mockedLoadEnvelope.mockResolvedValue(
        makeEnvelope({
          dietaryIdentity: tc.diet ?? [],
          cuisinePreference: tc.cuisine,
          preferredLanguage: tc.language ?? "en",
        }),
      );
      mockOpenAICreate.mockResolvedValueOnce(aiJson(tc.recipe));

      const result = await generateFromDescriptionUnified(
        tc.description,
        tc.mealType,
        "11111111-1111-4111-8111-111111111111",
        undefined,
        undefined,
        undefined,
        false,
        true,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        tc.language ?? "en",
      );

      expect(result.success).toBe(true);
      expect(result.meal).toBeDefined();
      expect(result.meal!.name).toBeTruthy();
      expect(result.meal!.ingredients.length).toBeGreaterThan(0);
      expect(result.meal!.instructions.length).toBeGreaterThan(0);
      expect(result.meal!.calories).toBeGreaterThan(0);
      expect(mockOpenAICreate).toHaveBeenCalledTimes(1);

      // Verify initial prompt does NOT contain the old self-contradictory unit ban.
      const firstCallMessages = mockOpenAICreate.mock.calls[0][0].messages as Array<{ content: string }>;
      const promptText = firstCallMessages.map(m => m.content).join("\n");
      expect(promptText).not.toContain('"pod", "pods", "leaf", "leaves", "stick", "sticks"');
    },
  );

  test("Soul Food Smothered Turkey Wings: Gate 3 plausibility retry also sends early ingredient specification hints on Attempt 1 so Attempt 2 succeeds cleanly", async () => {
    mockedLoadEnvelope.mockResolvedValue(
      makeEnvelope({ cuisinePreference: "Soul Food" }),
    );

    // Attempt 1: under-reported calories (ratio ~0.30) AND unspecified "turkey wings"
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings in gravy.",
        ingredients: [
          { name: "turkey wings", quantity: "24", unit: "oz" },
          { name: "olive oil", quantity: "0.5", unit: "cup" },
          { name: "all-purpose wheat flour", quantity: "0.5", unit: "cup" },
          { name: "onion", quantity: "1", unit: "medium" },
        ],
        instructions: ["Brown turkey wings in olive oil and braise with onion and flour gravy."],
        calories: 600, protein: 45, starchyCarbs: 20, fibrousCarbs: 4, fat: 30,
        cookingTime: "60 minutes", difficulty: "Medium",
      }),
    );

    // Attempt 2: both calorie ratio AND specification fixed in one retry
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Tender bone-in skin-on turkey wings in savory gravy.",
        ingredients: [
          { name: "raw bone-in skin-on turkey wings", quantity: "8", unit: "oz" },
          { name: "olive oil", quantity: "1", unit: "tbsp" },
          { name: "all-purpose wheat flour", quantity: "2", unit: "tbsp" },
          { name: "onion", quantity: "1", unit: "medium" },
        ],
        instructions: ["Brown raw bone-in skin-on turkey wings in olive oil and braise with onion and flour gravy."],
        calories: 580, protein: 46, starchyCarbs: 18, fibrousCarbs: 4, fat: 32,
        cookingTime: "60 minutes", difficulty: "Medium",
      }),
    );

    const result = await generateFromDescriptionUnified(
      "Smothered Turkey Wings. Tender turkey wings in rich savory gravy.",
      "dinner",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(result.success).toBe(true);
    expect(mockOpenAICreate).toHaveBeenCalledTimes(2);
    const retryMessages = mockOpenAICreate.mock.calls[1][0].messages as Array<{ content: string }>;
    const retryPrompt = retryMessages.map(m => m.content).join("\n");
    expect(retryPrompt).toContain("NUTRITION MISMATCH");
    expect(retryPrompt).toContain("ALSO FIX INGREDIENT SPECIFICATIONS");
    expect(retryPrompt).toContain("turkey wings");
    expect(retryPrompt).toContain("Reconcile ingredient quantities, preparation instructions");
    expect(retryPrompt).toContain("Do not proportionally scale unrelated macros");
    expect(retryPrompt).toContain("Preserve all active allergy");
    expect(result.meal!.name).toBe("Smothered Turkey Wings");
    expect(result.meal!.calories).toBe(580);
    expect(result.meal!.protein).toBe(46);
    expect(result.meal!.fat).toBe(32);
    expect(result.meal!.ingredients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "raw bone-in skin-on turkey wings",
          quantity: "8",
          unit: "oz",
        }),
      ]),
    );
    expect(JSON.stringify(result.meal!.instructions)).toContain(
      "Brown raw bone-in skin-on turkey wings",
    );
  });

  test("Bounded 1-pass targeted ingredient specification repair recovers a valid meal on Attempt 2/2 and re-runs full validation", async () => {
    mockedLoadEnvelope.mockResolvedValue(
      makeEnvelope({ cuisinePreference: "Soul Food" }),
    );

    // Attempt 1: calorie plausibility fail
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings in gravy.",
        ingredients: [
          { name: "turkey wings", quantity: "24", unit: "oz" },
          { name: "olive oil", quantity: "0.5", unit: "cup" },
          { name: "onion", quantity: "1", unit: "medium" },
        ],
        instructions: ["Brown turkey wings in olive oil and braise with onion."],
        calories: 500, protein: 45, starchyCarbs: 10, fibrousCarbs: 3, fat: 30,
        cookingTime: "60 minutes", difficulty: "Medium",
      }),
    );

    // Attempt 2: calorie plausibility passes, Gate 8 contains a blocking contradictory skin specification
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings in gravy.",
        ingredients: [
          { name: "raw bone-in skinless skin-on turkey wings", quantity: "8", unit: "oz" },
          { name: "olive oil", quantity: "1", unit: "tbsp" },
          { name: "onion", quantity: "1", unit: "medium" },
        ],
        instructions: ["Brown raw bone-in skin-on turkey wings in olive oil and braise with onion."],
        calories: 540, protein: 44, starchyCarbs: 10, fibrousCarbs: 3, fat: 32,
        cookingTime: "60 minutes", difficulty: "Medium",
      }),
    );

    // Bounded targeted repair pass (1x): clarifies ONLY the flagged label, same 3 ingredients
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings in gravy.",
        ingredients: [
          { name: "raw bone-in skin-on turkey wings", quantity: "8", unit: "oz" },
          { name: "olive oil", quantity: "1", unit: "tbsp" },
          { name: "onion", quantity: "1", unit: "medium" },
        ],
        instructions: ["Brown raw bone-in skin-on turkey wings in olive oil and braise with onion."],
        calories: 540, protein: 44, starchyCarbs: 10, fibrousCarbs: 3, fat: 32,
        cookingTime: "60 minutes", difficulty: "Medium",
      }),
    );

    const result = await generateFromDescriptionUnified(
      "Smothered Turkey Wings.",
      "dinner",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(result.success).toBe(true);
    expect(mockOpenAICreate).toHaveBeenCalledTimes(3);
    const repairMessages = mockOpenAICreate.mock.calls[2][0].messages as Array<{ content: string }>;
    expect(repairMessages.map(m => m.content).join("\n")).toContain("TARGETED INGREDIENT SPECIFICATION REPAIR");
  });

  test("Targeted specification repair FAILS CLOSED if repaired recipe introduces an allergen or alters ingredient count", async () => {
    mockedLoadEnvelope.mockResolvedValue(
      makeEnvelope({ allergies: ["peanut"], cuisinePreference: "Soul Food" }),
    );

    // Attempt 1 & Attempt 2: contradictory turkey wing specifications
    const unspec = aiJson({
      name: "Smothered Turkey Wings",
      description: "Savory turkey wings.",
      ingredients: [
        { name: "raw bone-in skinless skin-on turkey wings", quantity: "8", unit: "oz" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Brown turkey wings in olive oil."],
      calories: 480, protein: 42, starchyCarbs: 2, fibrousCarbs: 0, fat: 30,
      cookingTime: "50 minutes", difficulty: "Medium",
    });
    mockOpenAICreate.mockResolvedValueOnce(unspec);
    mockOpenAICreate.mockResolvedValueOnce(unspec);

    // Targeted repair tries to smuggle peanut oil — MUST be caught by full re-verification!
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings.",
        ingredients: [
          { name: "raw bone-in skin-on turkey wings", quantity: "8", unit: "oz" },
          { name: "peanut oil", quantity: "1", unit: "tbsp" },
        ],
        instructions: ["Brown raw bone-in skin-on turkey wings in peanut oil."],
        calories: 480, protein: 42, starchyCarbs: 2, fibrousCarbs: 0, fat: 30,
        cookingTime: "50 minutes", difficulty: "Medium",
      }),
    );

    const result = await generateFromDescriptionUnified(
      "Smothered Turkey Wings.",
      "dinner",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(result.success).toBe(false);
    expect(mockOpenAICreate).toHaveBeenCalledTimes(3);
  });

  test("Exhausted Gate 8 specification failure surfaces exact user-facing details error (EN & ES)", async () => {
    mockedLoadEnvelope.mockResolvedValue(makeEnvelope({ cuisinePreference: "Soul Food" }));
    const unspec = aiJson({
      name: "Smothered Turkey Wings",
      description: "Savory turkey wings.",
      ingredients: [
        { name: "raw bone-in skinless skin-on turkey wings", quantity: "8", unit: "oz" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
      instructions: ["Brown turkey wings in olive oil."],
      calories: 480, protein: 42, starchyCarbs: 2, fibrousCarbs: 0, fat: 30,
      cookingTime: "50 minutes", difficulty: "Medium",
    });
    // All three candidates retain contradictory specifications -> fail closed
    mockOpenAICreate.mockResolvedValueOnce(unspec);
    mockOpenAICreate.mockResolvedValueOnce(unspec);
    mockOpenAICreate.mockResolvedValueOnce(unspec);

    const result = await generateFromDescriptionUnified(
      "Smothered Turkey Wings.",
      "dinner",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(result.success).toBe(false);
    expect(result.error).toBe("We couldn't verify the ingredient details. Please try again.");
    expect(mockOpenAICreate).toHaveBeenCalledTimes(3);
  });

  test("Exhausted Gate 1 measurement failure throws INGREDIENT_SANITY_RETRY_EXHAUSTED mapped to exact quantities error", async () => {
    mockedLoadEnvelope.mockResolvedValue(makeEnvelope({ cuisinePreference: "Indian" }));
    const badUnits = aiJson({
      name: "Spiced Dal",
      description: "Lentil stew.",
      ingredients: [
        { name: "dry red lentils", quantity: "0.5", unit: "cup" },
        { name: "salt", quantity: "1", unit: "to taste" },
      ],
      instructions: ["Simmer dry red lentils with salt."],
      calories: 320, protein: 18, starchyCarbs: 48, fibrousCarbs: 10, fat: 4,
      cookingTime: "25 minutes", difficulty: "Easy",
    });
    mockOpenAICreate.mockResolvedValueOnce(badUnits);
    mockOpenAICreate.mockResolvedValueOnce(badUnits);

    const result = await generateFromDescriptionUnified(
      "Spiced Dal",
      "lunch",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(result.success).toBe(false);
    expect((result as any).failureReason).toBe("ingredient_measurement");
    expect(result.error).toBe(
      "Chef couldn't verify the ingredient quantities. No meal was added. Please try again.",
    );
    expect(mealVerificationFailure({ code: "INGREDIENT_SANITY_RETRY_EXHAUSTED" }, "en").error).toBe(
      "Chef couldn't verify the ingredient quantities. No meal was added. Please try again.",
    );
    expect(mockOpenAICreate).toHaveBeenCalledTimes(2);
  });

  test.each([
    ["food identity (name)", { name: "Grilled Chicken Salad" }],
    ["ingredient quantity", {
      ingredients: [
        { name: "raw bone-in skin-on turkey wings", quantity: "4", unit: "oz" },
        { name: "olive oil", quantity: "1", unit: "tbsp" },
      ],
    }],
    ["preparation instructions", {
      instructions: ["Bake turkey wings without oil."],
    }],
    ["nutritional values", { calories: 320, fat: 12 }],
  ])(
    "Targeted specification repair FAILS CLOSED if it silently alters %s",
    async (_label, mutation) => {
      mockedLoadEnvelope.mockResolvedValue(makeEnvelope({ cuisinePreference: "Soul Food" }));
      const base = {
        name: "Smothered Turkey Wings",
        description: "Savory turkey wings.",
        ingredients: [
          { name: "raw bone-in skinless skin-on turkey wings", quantity: "8", unit: "oz" },
          { name: "olive oil", quantity: "1", unit: "tbsp" },
        ],
        instructions: ["Brown turkey wings in olive oil."],
        calories: 480, protein: 42, starchyCarbs: 2, fibrousCarbs: 0, fat: 30,
        cookingTime: "50 minutes", difficulty: "Medium",
      };
      mockOpenAICreate.mockResolvedValueOnce(aiJson(base));
      mockOpenAICreate.mockResolvedValueOnce(aiJson(base));
      mockOpenAICreate.mockResolvedValueOnce(
        aiJson({
          ...base,
          ingredients: [
            { name: "raw bone-in skin-on turkey wings", quantity: "8", unit: "oz" },
            { name: "olive oil", quantity: "1", unit: "tbsp" },
          ],
          ...mutation,
        }),
      );

      const result = await generateFromDescriptionUnified(
        "Smothered Turkey Wings.",
        "dinner",
        "11111111-1111-4111-8111-111111111111",
        undefined, undefined, undefined, false, true,
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe("We couldn't verify the ingredient details. Please try again.");
      expect(mockOpenAICreate).toHaveBeenCalledTimes(3);
    },
  );
});

describe("Cooking-medium oil vs consumed oil nutrition plausibility", () => {
  test("deep-frying immersion bath oil is distinguished from edible serving without excluding frying oil or weakening bounds", () => {
    const choleBhature = [
      { name: "canned chickpeas, drained and rinsed", quantity: "1", unit: "cup" },
      { name: "all-purpose wheat flour", quantity: "0.75", unit: "cup" },
      { name: "plain low-fat yogurt", quantity: "2", unit: "tbsp" },
      { name: "vegetable oil, for deep frying", quantity: "1.5", unit: "cup" },
    ];
    const ctx = {
      instructions: ["Roll dough and deep-fry in hot vegetable oil until puffed; drain well on paper towels."],
      description: "Chole Bhature. Spiced chickpeas served with deep-fried bhature bread.",
    };

    const realistic = evaluateNutritionPlausibility(choleBhature, 650, 1, ctx);
    expect(realistic.hasCookingMediumOil).toBe(true);
    expect(realistic.cookingMediumPerServing).toBeGreaterThan(2000);
    expect(realistic.plausible).toBe(true);

    // Catastrophic under-reporting against the edible base STILL FAILS
    const under = evaluateNutritionPlausibility(choleBhature, 100, 1, ctx);
    expect(under.plausible).toBe(false);
    expect(under.direction).toBe("under-reported");

    // Over-reporting beyond the entire pot STILL FAILS
    const over = evaluateNutritionPlausibility(choleBhature, 5000, 1, ctx);
    expect(over.plausible).toBe(false);
    expect(over.direction).toBe("over-reported");
  });

  test("universal across cuisines (Spanish churros deep-fry bath)", () => {
    const churros = [
      { name: "all-purpose wheat flour", quantity: "0.5", unit: "cup" },
      { name: "aceite vegetal para freír", quantity: "1.5", unit: "cup" },
    ];
    const res = evaluateNutritionPlausibility(churros, 380, 1, {
      instructions: ["Freír en aceite abundante hasta dorar y escurrir bien."],
    });
    expect(res.hasCookingMediumOil).toBe(true);
    expect(res.plausible).toBe(true);
  });

  test("shallow-frying counts 100% of oil (never treated as cooking medium)", () => {
    const shallow = [
      { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
      { name: "vegetable oil", quantity: "0.5", unit: "cup" },
    ];
    const res = evaluateNutritionPlausibility(shallow, 300, 1, {
      instructions: ["Shallow-fry chicken in a skillet until golden."],
    });
    expect(res.hasCookingMediumOil).toBe(false);
    expect(res.plausible).toBe(false);
    expect(res.direction).toBe("under-reported");
  });

  test("sautéing counts 100% of oil", () => {
    const saute = [
      { name: "broccoli florets", quantity: "2", unit: "cup" },
      { name: "olive oil", quantity: "0.5", unit: "cup" },
    ];
    const res = evaluateNutritionPlausibility(saute, 220, 1, {
      instructions: ["Sauté broccoli in olive oil over medium heat."],
    });
    expect(res.hasCookingMediumOil).toBe(false);
    expect(res.plausible).toBe(false);
  });

  test("oil incorporated into sauces/dressings counts 100% even at >= 100g", () => {
    const pesto = [
      { name: "dry whole wheat pasta", quantity: "2", unit: "oz" },
      { name: "olive oil, for pesto sauce", quantity: "0.75", unit: "cup" },
    ];
    const res = evaluateNutritionPlausibility(pesto, 350, 1, {
      instructions: ["Blend basil and olive oil into a smooth pesto sauce and toss with pasta."],
    });
    expect(res.hasCookingMediumOil).toBe(false);
    expect(res.plausible).toBe(false);
  });

  test("oil directly added/drizzled onto finished meals counts 100%", () => {
    const finished = [
      { name: "cooked quinoa", quantity: "1", unit: "cup" },
      { name: "extra-virgin olive oil, drizzled to finish", quantity: "0.5", unit: "cup" },
    ];
    const res = evaluateNutritionPlausibility(finished, 280, 1, {
      instructions: ["Drizzle extra-virgin olive oil directly over the finished bowl."],
    });
    expect(res.hasCookingMediumOil).toBe(false);
    expect(res.plausible).toBe(false);
  });

  test("deep-fried recipe with TWO oils classifies ONLY the frying-bath oil as cooking medium and keeps curry/sauce oil 100% in edible base", () => {
    const twoOilDeepFry = [
      { name: "canned chickpeas, drained and rinsed", quantity: "1", unit: "cup" },
      { name: "all-purpose wheat flour", quantity: "0.75", unit: "cup" },
      { name: "olive oil", quantity: "0.5", unit: "cup" }, // ~963 kcal consumed in curry/sauce!
      { name: "vegetable oil, for deep frying", quantity: "1.5", unit: "cup" }, // ~2,891 kcal frying bath
    ];
    const ctx = {
      instructions: [
        "Simmer chickpeas in olive oil with spices.",
        "Deep-fry rolled dough in hot vegetable oil and drain well.",
      ],
    };
    // edibleBase includes chickpeas + flour + 100% of olive oil (~1,470 kcal).
    // Reporting only 400 kcal (ratio ~0.27 vs edibleBase) MUST FAIL!
    const res = evaluateNutritionPlausibility(twoOilDeepFry, 400, 1, ctx);
    expect(res.hasCookingMediumOil).toBe(true);
    expect(res.baseFoodPerServing).toBeGreaterThan(1300);
    expect(res.plausible).toBe(false);
    expect(res.direction).toBe("under-reported");
  });

  test("unsupported tortilla count is corrected without losing the requested dish", async () => {
    mockedLoadEnvelope.mockResolvedValue(makeEnvelope({
      cuisinePreference: "Mexican",
    }));

    const recipe = {
      name: "Black Bean Tacos",
      description: "Black bean tacos with avocado and fresh salsa.",
      ingredients: [
        { name: "corn tortillas", quantity: "2", unit: "each" },
        { name: "canned black beans, drained and rinsed", quantity: "0.5", unit: "cup" },
        { name: "avocado", quantity: "50", unit: "g" },
        { name: "fresh tomato salsa", quantity: "2", unit: "tbsp" },
      ],
      instructions: [
        "Warm the tortillas.",
        "Fill with black beans, avocado and salsa.",
      ],
      calories: 350,
      protein: 12,
      starchyCarbs: 38,
      fibrousCarbs: 10,
      fat: 12,
      cookingTime: "15 minutes",
      difficulty: "Easy",
    };

    mockOpenAICreate.mockResolvedValueOnce(aiJson(recipe));

    mockOpenAICreate.mockResolvedValueOnce(aiJson({
      ...recipe,
      ingredients: [
        { name: "corn tortillas", quantity: "50", unit: "g" },
        ...recipe.ingredients.slice(1),
      ],
    }));

    const res = await generateFromDescriptionUnified(
      "Black Bean Tacos",
      "lunch",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(res.success).toBe(true);
    expect(mockOpenAICreate).toHaveBeenCalledTimes(2);

    const retryText = (
      mockOpenAICreate.mock.calls[1][0].messages as Array<{ content: string }>
    ).map(m => m.content).join("\\n");

    expect(retryText).toContain("2 each corn tortillas");
    expect(retryText).toContain("realistic equivalent measured quantities");
    expect(retryText).toContain("Do not repeat a rejected count or unit");
  });

  test("adjustable culinary expressions ('as needed', 'to taste', 'approximately') are never auto-invented and trigger universal starting-quantity retry guidance", async () => {
    mockedLoadEnvelope.mockResolvedValue(makeEnvelope({ cuisinePreference: "Indian" }));
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Chole Bhature",
        description: "Spiced chickpeas with bhature.",
        ingredients: [
          { name: "canned chickpeas, drained and rinsed", quantity: "1", unit: "cup" },
          { name: "water", quantity: "as needed", unit: "cup" },
          { name: "salt", quantity: "to taste", unit: "tsp" },
        ],
        instructions: ["Simmer chickpeas with water and salt."],
        calories: 450, protein: 16, starchyCarbs: 55, fibrousCarbs: 12, fat: 14,
        cookingTime: "30 minutes", difficulty: "Medium",
      }),
    );
    mockOpenAICreate.mockResolvedValueOnce(
      aiJson({
        name: "Chole Bhature",
        description: "Spiced chickpeas with bhature.",
        ingredients: [
          { name: "canned chickpeas, drained and rinsed", quantity: "1", unit: "cup" },
          { name: "water", quantity: "0.5", unit: "cup" },
          { name: "kosher salt", quantity: "0.25", unit: "tsp" },
          { name: "olive oil", quantity: "1", unit: "tbsp" },
        ],
        instructions: ["Simmer chickpeas with 0.5 cup water (adjust liquid as needed) and season to taste."],
        calories: 420, protein: 16, starchyCarbs: 52, fibrousCarbs: 12, fat: 15,
        cookingTime: "30 minutes", difficulty: "Medium",
      }),
    );

    const res = await generateFromDescriptionUnified(
      "Chole Bhature",
      "lunch",
      "11111111-1111-4111-8111-111111111111",
      undefined, undefined, undefined, false, true,
    );

    expect(res.success).toBe(true);
    expect(mockOpenAICreate).toHaveBeenCalledTimes(2);
    const retryText = (mockOpenAICreate.mock.calls[1][0].messages as Array<{ content: string }>)
      .map(m => m.content)
      .join("\n");
    expect(retryText).toContain("explicit positive numeric starting quantity");
    expect(retryText).toContain("put adjustment guidance in the preparation instructions");
  });
});
