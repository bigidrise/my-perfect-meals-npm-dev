// server/services/holidayFeastService.ts
import OpenAI from "openai";
import { generateMealImageUnified } from "./mealImageGenerator";
import {
  appendWholeFoodStandardPrompt,
} from "./wholeFoodStandard";
import type { WholeFoodDecision } from "./wholeFoodStandard";
import {
  buildGuestEnvelope,
  enforceBeforeGenerate,
  scanGeneratedOutput,
} from "./protocolEnvelope";
import type { UserProtocolEnvelope } from "./protocolEnvelope";
import {
  validateMealForActiveHubs,
  type ResolvedHubEntry,
} from "./hubCoupling";
import type { UnifiedMeal } from "./unifiedMealPipeline";

let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!_openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is required");
    }
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _openai;
}

export type MealOut = {
  name: string;
  description?: string;
  course: "appetizers" | "mainDishes" | "sideDishes" | "desserts";
  servings: number;
  ingredients: { name: string; quantity?: number; unit?: string; prep?: string }[];
  instructions: string[];
  nutrition?: { calories?: number; protein?: number; carbs?: number; fat?: number };
  imagePrompt?: string;
  imageUrl?: string;
  wholeFoodDecision?: WholeFoodDecision;
};

export type HolidayFeastInput = {
  occasion: string;
  servings: number;
  counts: {
    appetizers: number;
    mainDishes: number;
    sideDishes: number;
    desserts: number;
  };
  dietaryRestrictions?: string[];
  cuisineType?: string;
  budgetLevel?: "low" | "moderate" | "high";
  familyRecipe?: {
    name: string;
    ingredients?: { name: string; quantity?: number; unit?: string; prep?: string }[];
    mealType?: "appetizer" | "main" | "side" | "dessert";
    servings?: number;
    instructions?: string[];
  };
  protocolEnvelope?: UserProtocolEnvelope;
  protocolBlock?: string;
};

export type HolidayFeastOutput = {
  feast: MealOut[];
  recipes: MealOut[];
  colorTheme: { primary: string; secondary: string; accent: string };
};

export class HolidayFeastCompletenessError extends Error {
  readonly code = "HOLIDAY_FEAST_COMPLETENESS_UNMET";

  constructor(
    public readonly expectedCounts: HolidayFeastInput["counts"],
    public readonly actualCounts: HolidayFeastInput["counts"],
  ) {
    super("Holiday feast generation could not produce every requested course after a corrective attempt.");
    this.name = "HolidayFeastCompletenessError";
  }
}

export function evaluateHolidayFeastDishes(
  dishes: MealOut[],
  envelope: UserProtocolEnvelope,
  recommendationSurface = "holiday_feast",
  multiHubCouplings: ResolvedHubEntry[] = [],
): MealOut[] {
  return dishes.flatMap((dish) => {
    // Protocol scan is deliberately first: dietary identity, allergy,
    // intolerance, medical, and procedural failures always outrank WFS.
    const protocolScan = scanGeneratedOutput(dish, envelope, {
      generatorName: recommendationSurface,
    });
    const wholeFoodDecision = protocolScan.wholeFoodDecision;
    const safetyViolations = protocolScan.violations.filter(
      (violation) => violation.category !== "whole-food-standard",
    );
    const hasProtocolViolation =
      safetyViolations.length > 0 ||
      protocolScan.instructionViolations.length > 0 ||
      (!protocolScan.passed && !wholeFoodDecision?.shouldBlock);
    if (hasProtocolViolation) {
      console.warn(`[HolidayFeast] Excluding "${dish.name}" for protocol violation: ${protocolScan.message}`);
      return [];
    }
    if (multiHubCouplings.length > 0) {
      const dishAny = dish as any;
      const normalizedDish = {
        id: String(dishAny.id ?? "holiday-dish"),
        name: dish.name,
        description: dish.description,
        ingredients: dish.ingredients,
        instructions: dish.instructions,
        calories: Number(dishAny.calories ?? dishAny.nutrition?.calories ?? Number.NaN),
        protein: Number(dishAny.protein ?? dishAny.nutrition?.protein ?? Number.NaN),
        carbs: Number(dishAny.carbs ?? dishAny.nutrition?.carbs ?? Number.NaN),
        fat: Number(dishAny.fat ?? dishAny.nutrition?.fat ?? Number.NaN),
        servings: dish.servings,
      } as unknown as UnifiedMeal;
      const hubResult = validateMealForActiveHubs(normalizedDish, multiHubCouplings);
      if (!hubResult.isValid) {
        console.warn(`[HolidayFeast] Excluding "${dish.name}" for active clinical hub violation: ${hubResult.violations.map((v) => `[${v.hubType}] ${v.message}`).join("; ")}`);
        return [];
      }
    }
    if (!wholeFoodDecision) {
      console.warn(`[HolidayFeast] Excluding "${dish.name}" because central WFS evaluation was unavailable.`);
      return [];
    }
    if (wholeFoodDecision.shouldBlock) {
      console.warn(`[HolidayFeast] Excluding "${dish.name}" under ${wholeFoodDecision.policyVersion}: ${wholeFoodDecision.reason}`);
      return [];
    }
    return [{ ...dish, wholeFoodDecision }];
  });
}

export async function generateHolidayFeast(input: HolidayFeastInput): Promise<HolidayFeastOutput> {
  const { occasion, servings, counts, dietaryRestrictions = [], cuisineType, budgetLevel = "moderate", familyRecipe } = input;
  const protocolEnvelope = input.protocolEnvelope ?? buildGuestEnvelope();
  const protocolBlock = input.protocolBlock ?? enforceBeforeGenerate(
    protocolEnvelope,
    { generatorName: "holiday_feast" },
  ).combined;

  const systemPrompt = appendWholeFoodStandardPrompt(
    `You are a professional chef specializing in holiday feast planning. Create delicious, practical recipes with accurate nutrition estimates. Respond ONLY with valid JSON.

${protocolBlock}`,
    { recommendationSurface: "holiday_feast" },
  );

  const userPrompt = `Create a ${occasion} feast menu for ${servings} guests.

Required dishes:
- ${counts.appetizers} appetizers
- ${counts.mainDishes} main dishes  
- ${counts.sideDishes} side dishes
- ${counts.desserts} desserts

${dietaryRestrictions.length > 0 ? `Dietary restrictions: ${dietaryRestrictions.join(", ")}` : ""}
${cuisineType ? `Cuisine preference: ${cuisineType}` : ""}
Budget level: ${budgetLevel}

Respond with this exact JSON structure:
{
  "feast": [
    {
      "name": "Dish Name",
      "description": "Brief description",
      "course": "appetizers|mainDishes|sideDishes|desserts",
      "ingredients": [
        {"name": "ingredient", "quantity": 1, "unit": "cup", "prep": "chopped"}
      ],
      "instructions": ["Step 1", "Step 2"],
      "nutrition": {"calories": 250, "protein": 12, "carbs": 30, "fat": 8},
      "imagePrompt": "food photography prompt for this dish"
    }
  ]
}`;

  const resp = await getOpenAI().chat.completions.create({
    model: "gpt-4o",
    temperature: 0.7,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ],
  });

  const raw = resp.choices?.[0]?.message?.content || "{}";
  
  console.log("🔍 Raw GPT Response:");
  console.log("Length:", raw.length);
  
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
    console.log("✅ JSON parsed successfully");
  } catch (parseError: any) {
    console.error("❌ JSON parsing failed:", parseError.message);
    const cleaned = raw.trim().replace(/^[^{]*/, '').replace(/[^}]*$/, '');
    try {
      parsed = JSON.parse(cleaned);
      console.log("✅ Cleaned JSON parsed successfully");
    } catch (cleanError) {
      throw new Error(`Model returned invalid JSON: ${parseError.message}`);
    }
  }

  const normalizeUnit = (u?: string) => {
    if (!u) return undefined;
    const key = u.toLowerCase();
    const map: Record<string, string> = {
      grams: "g", g: "g",
      kilogram: "kg", kilograms: "kg", kg: "kg",
      ounce: "oz", ounces: "oz", oz: "oz",
      pound: "lb", pounds: "lb", lb: "lb", lbs: "lb",
      teaspoon: "tsp", teaspoons: "tsp", tsp: "tsp",
      tablespoon: "tbsp", tablespoons: "tbsp", tbsp: "tbsp",
      cup: "cup", cups: "cup",
      milliliter: "ml", milliliters: "ml", ml: "ml",
      liter: "l", liters: "l", l: "l",
      piece: "piece", pieces: "piece",
    };
    return map[key] || u;
  };

  const roundTenth = (n?: number) =>
    typeof n === "number" && isFinite(n) ? Math.round(n * 10) / 10 : undefined;

  const coerceDish = (d: any): MealOut => ({
    name: String(d.name ?? "Untitled Dish"),
    description: d.description ? String(d.description) : undefined,
    course: (["appetizers", "mainDishes", "sideDishes", "desserts"].includes(d.course)
      ? d.course
      : "sideDishes") as MealOut["course"],
    servings,
    ingredients: Array.isArray(d.ingredients)
      ? d.ingredients.map((ing: any) => ({
          name: String(ing.name ?? ""),
          quantity: roundTenth(ing.quantity),
          unit: normalizeUnit(ing.unit),
          prep: ing.prep ? String(ing.prep) : undefined,
        }))
      : [],
    instructions: Array.isArray(d.instructions)
      ? d.instructions.map((s: any) => String(s))
      : [],
    nutrition: d.nutrition
      ? {
          calories: d.nutrition.calories ? Math.round(Number(d.nutrition.calories)) : undefined,
          protein: d.nutrition.protein ? Math.round(Number(d.nutrition.protein)) : undefined,
          carbs: d.nutrition.carbs ? Math.round(Number(d.nutrition.carbs)) : undefined,
          fat: d.nutrition.fat ? Math.round(Number(d.nutrition.fat)) : undefined,
        }
      : undefined,
    imagePrompt: d.imagePrompt ? String(d.imagePrompt) : undefined,
  });

  const countCourses = (dishes: MealOut[]): HolidayFeastInput["counts"] => ({
    appetizers: dishes.filter(d => d.course === "appetizers").length,
    mainDishes: dishes.filter(d => d.course === "mainDishes").length,
    sideDishes: dishes.filter(d => d.course === "sideDishes").length,
    desserts: dishes.filter(d => d.course === "desserts").length,
  });
  const isComplete = (actual: HolidayFeastInput["counts"]) =>
    actual.appetizers === counts.appetizers &&
    actual.mainDishes === counts.mainDishes &&
    actual.sideDishes === counts.sideDishes &&
    actual.desserts === counts.desserts;

  let feast = evaluateHolidayFeastDishes(
    Array.isArray(parsed.feast) ? parsed.feast.map(coerceDish) : [],
    protocolEnvelope,
  );
  let actualCounts = countCourses(feast);

  // WFS selection can correctly remove an unsuitable generated dish. Never
  // silently turn that into a shorter feast: make one fully constrained
  // corrective generation attempt using the same central WFS system prompt.
  if (!isComplete(actualCounts)) {
    console.warn("⚠️ Holiday feast incomplete after generation/WFS selection; requesting one corrective full menu.");
    try {
      const correctivePrompt = `${userPrompt}

CORRECTIVE REGENERATION — REQUIRED:
The previous menu was incomplete after deterministic quality selection. Return a complete replacement menu with EXACTLY ${counts.appetizers} appetizers, ${counts.mainDishes} main dishes, ${counts.sideDishes} side dishes, and ${counts.desserts} desserts. Do not omit a requested course. Respond with the same JSON structure only.`;
      const correctiveResponse = await getOpenAI().chat.completions.create({
        model: "gpt-4o",
        temperature: 0.5,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: correctivePrompt },
        ],
      });
      const correctiveRaw = correctiveResponse.choices?.[0]?.message?.content || "{}";
      const correctiveParsed = JSON.parse(correctiveRaw);
      feast = evaluateHolidayFeastDishes(
        Array.isArray(correctiveParsed.feast)
          ? correctiveParsed.feast.map(coerceDish)
          : [],
        protocolEnvelope,
      );
      actualCounts = countCourses(feast);
    } catch (error) {
      console.warn("⚠️ Holiday feast corrective regeneration failed:", error);
    }
  }

  if (!isComplete(actualCounts)) {
    throw new HolidayFeastCompletenessError(counts, actualCounts);
  }

  console.log("🔍 Expected counts:", counts);
  console.log("🔍 Actual counts:", actualCounts);
  console.log("🔍 Total dishes generated:", feast.length);
  
  let recipes: MealOut[] = [];
  if (familyRecipe?.name) {
    recipes.push({
      name: familyRecipe.name,
      description: "Family recipe",
      course:
        familyRecipe.mealType === "appetizer"
          ? "appetizers"
          : familyRecipe.mealType === "main"
            ? "mainDishes"
            : familyRecipe.mealType === "side"
              ? "sideDishes"
              : "desserts",
      servings: input.servings,
      ingredients: (familyRecipe.ingredients || []).map((i) => ({
        name: i.name,
        quantity: i.quantity,
        unit: i.unit ? normalizeUnit(i.unit) : undefined,
        prep: i.prep,
      })),
      instructions: familyRecipe.instructions || [],
      nutrition: undefined,
      imagePrompt: `${familyRecipe.name}, plated holiday style`,
    });
  }
  recipes = evaluateHolidayFeastDishes(
    recipes,
    protocolEnvelope,
    "holiday_feast_family_recipe",
  );

  console.log(`🎨 Generating images for ${feast.length} dishes...`);
  
  for (const dish of feast) {
    if (dish.imagePrompt) {
      console.log(`🎨 Generating image for: ${dish.name}`);
      (dish as any).imageUrl = await generateMealImageUnified(
        dish.name,
        (dish as any).ingredients || [],
        'meal'
      );
      console.log(`✅ Generated image for: ${dish.name}`);
    }
  }

  const colorTheme = paletteForOccasion(occasion);

  return { feast, recipes, colorTheme };
}

function paletteForOccasion(occasion: string) {
  const o = occasion.toLowerCase();
  if (o.includes("thanks"))
    return { primary: "#EA580C", secondary: "#F59E0B", accent: "#16A34A" };
  if (o.includes("christ"))
    return { primary: "#DC2626", secondary: "#16A34A", accent: "#B91C1C" };
  if (o.includes("hallow"))
    return { primary: "#EA580C", secondary: "#7E22CE", accent: "#0EA5E9" };
  if (o.includes("easter"))
    return { primary: "#EC4899", secondary: "#8B5CF6", accent: "#22C55E" };
  if (o.includes("new year"))
    return { primary: "#F59E0B", secondary: "#10B981", accent: "#EF4444" };
  if (o.includes("hanukkah"))
    return { primary: "#2563EB", secondary: "#60A5FA", accent: "#1E3A8A" };
  if (o.includes("fourth") || o.includes("independence") || o.includes("july"))
    return { primary: "#1D4ED8", secondary: "#DC2626", accent: "#F3F4F6" };
  return { primary: "#059669", secondary: "#10B981", accent: "#34D399" };
}
