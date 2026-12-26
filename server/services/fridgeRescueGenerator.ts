import { applyIngredientNutritionWhenComplete, reconcileRecipeNutrition, recipeTotalServingFields } from "./recipeNutritionReconciliation";
import { resolveMeasurementSystem } from "@shared/units";
import OpenAI from 'openai';
import { getLanguageInstruction } from '../utils/languageInstruction';
import { fridgeRescueDisplayCopy } from "../utils/fridgeRescueDisplayCopy";
import { getMeasurementPromptBlock } from '../../shared/units';
import { buildPalateSection, PalatePreferences, buildStrictModeBlock } from './promptBuilder';
import { getBaselineMacroPrompt } from './guardrails/promptPolicyGate';
import { resolveAICarbsStrict, safeMacroValue } from './guardrails/macroTruthContract';
import { verifyGeneratedIngredients } from './generatedIngredientAdapter';
import { buildIngredientSpecificationPromptBlock, validateIngredientSpecifications } from '../../shared/ingredientSpecificationStandard';
import { resolveRequestLanguagePreference } from '../utils/languageInstruction';
import { buildDietPromptBlock, violatesDietaryConstraints } from './allergyGuardrails';
import { enforceBeforeGenerate, UserProtocolEnvelope } from './protocolEnvelope';
import { derivePreferenceProfile, buildBehavioralMemoryPromptSection } from './behavioralMemoryService';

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

// Robust content extraction for OpenAI responses
type AnyObj = Record<string, any>;

function safeString(x: any): string | null {
  if (!x) return null;
  if (typeof x === "string") return x.trim() || null;
  return null;
}

function tryJson(str: string | null): AnyObj | null {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch {
    // try to salvage first {...} block
    const m = str.match(/\{[\s\S]*\}/);
    if (m) {
      try { return JSON.parse(m[0]); } catch {}
    }
    return null;
  }
}

// Handles Chat Completions, tool_calls, Responses API, and content arrays
function extractAiText(raw: AnyObj): { text?: string; argsJson?: AnyObj; hint?: string } {
  // 1) Responses API (latest) — output_text shortcut
  const outputText = safeString(raw?.output_text);
  if (outputText) return { text: outputText, hint: "responses.output_text" };

  // 2) Classic chat: message.content as string
  const choice = raw?.choices?.[0];
  const msg = choice?.message ?? raw?.message ?? null;

  const direct = safeString(msg?.content);
  if (direct) return { text: direct, hint: "message.content:string" };

  // 3) content parts array (Assistants/Responses-like shape)
  const parts = Array.isArray(msg?.content) ? msg.content : null;
  if (parts && parts.length) {
    // find first text-bearing part
    for (const p of parts) {
      if (typeof p === "string" && p.trim()) return { text: p.trim(), hint: "message.content:string[] part" };
      if (p?.type === "text" && safeString(p?.text?.value)) {
        return { text: p.text.value, hint: "message.content[part].text.value" };
      }
      if (p?.type === "output_text" && safeString(p?.text)) {
        return { text: p.text, hint: "message.content[part].output_text" };
      }
    }
  }

  // 4) Function/tool call arguments (JSON-as-string)
  const tool = Array.isArray(msg?.tool_calls) ? msg.tool_calls[0] : null;
  const toolArgs = safeString(tool?.function?.arguments);
  if (toolArgs) {
    const parsed = tryJson(toolArgs);
    return { argsJson: parsed ?? undefined, text: parsed ? JSON.stringify(parsed) : toolArgs, hint: "tool_calls[0].function.arguments" };
  }

  // 5) Legacy function_call
  const fnArgs = safeString(msg?.function_call?.arguments);
  if (fnArgs) {
    const parsed = tryJson(fnArgs);
    return { argsJson: parsed ?? undefined, text: parsed ? JSON.stringify(parsed) : fnArgs, hint: "message.function_call.arguments" };
  }

  return {};
}

interface FridgeRescueMeal {
  id: string;
  name: string;
  description: string;
  ingredients: Array<{
    name: string;
    quantity: string;
    unit: string;
    preparationNote?: string;
  }>;
  instructions: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  cookingTime: string;
  difficulty: 'Easy' | 'Medium';
  imageUrl?: string;
  nutritionVerification?: "consistency_checked_estimate" | "ingredient_reconciled" | "incomplete";
  nutritionPrecise?: unknown;
  nutritionKnown?: unknown;
  servings?: number;
  recipeYield?: number;
  shoppingRecipeYield?: number;
  nutritionBasis?: "recipe-total";
  shoppingQuantityBasis?: "recipe_total";
  servingSize?: string;
  perServingNutrition?: Record<"calories" | "protein" | "carbs" | "fat" | "starchyCarbs" | "fibrousCarbs", number>;
  medicalBadges: Array<{
    id: string;
    label: string;
    description: string;
    color: string;
    textColor: string;
    category: 'metabolic' | 'digestive' | 'cardiovascular' | 'allergies' | 'fitness' | 'dietary';
  }>;
}

interface FridgeRescueRequest {
  fridgeItems: string[];
  preferredLanguage?: string;
  user?: any;
  servings?: number;
  macroTargets?: {
    protein_g?: number;
    fibrous_carbs_g?: number;
    starchy_carbs_g?: number;
    fat_g?: number;
  };
  skipPalate?: boolean;
  palatePrefs?: PalatePreferences;
  strictMode?: boolean;
  /** Protocol envelope — when provided, replaces the loose diet block with full
   *  ingredient + combination + instruction-level enforcement. */
  protocolEnvelope?: UserProtocolEnvelope;
  /** Optional additive builder guidance block to append after protocol enforcement. */
  builderBlock?: string;
  /** Measurement system preference — drives ingredient unit format in the prompt. */
  measurementSystem?: "imperial" | "metric";
  /** Development completion requests only the remaining slots. */
  count?: number;
  excludedMeals?: string[];
}

// Medical condition compatibility checker - using correct badge format
function getMedicalBadges(meal: any, userConditions: string[] = []): Array<{
  id: string;
  label: string;
  description: string;
  color: string;
  textColor: string;
  category: 'metabolic' | 'digestive' | 'cardiovascular' | 'allergies' | 'fitness' | 'dietary';
}> {
  if (!meal || !userConditions || userConditions.length === 0) {
    return [];
  }

  const badges = [];
  const mealName = (meal?.name || "").toLowerCase();
  const description = (meal?.description || "").toLowerCase();
  const ingredients = (meal?.ingredients || []).map((i: any) => (i.name || "").toLowerCase()).join(" ");

  // Diabetes check
  if (userConditions.includes("diabetes") || userConditions.includes("type 2 diabetes")) {
    const diabeticFriendly = meal.carbs <= 30 && !mealName.includes("sweet") && !description.includes("sugar") && !ingredients.includes("sugar");
    badges.push({
      id: "diabetes",
      label: "Diabetes Safe",
      description: diabeticFriendly ? "Low carbohydrate content suitable for diabetes" : "Higher carbs - monitor glucose",
      color: diabeticFriendly ? "border-green-200 bg-green-50" : "border-yellow-200 bg-yellow-50",
      textColor: diabeticFriendly ? "text-green-700" : "text-yellow-700",
      category: "metabolic" as const
    });
  }

  // Hypertension check
  if (userConditions.includes("hypertension") || userConditions.includes("high blood pressure")) {
    const lowSodium = !mealName.includes("fried") && !description.includes("salty") && !ingredients.includes("salt");
    badges.push({
      id: "hypertension",
      label: "Heart Healthy",
      description: lowSodium ? "Low sodium preparation suitable for hypertension" : "May contain higher sodium - monitor intake",
      color: lowSodium ? "border-green-200 bg-green-50" : "border-yellow-200 bg-yellow-50",
      textColor: lowSodium ? "text-green-700" : "text-yellow-700",
      category: "cardiovascular" as const
    });
  }

  // Heart disease check
  if (userConditions.includes("heart disease") || userConditions.includes("cardiovascular")) {
    const heartHealthy = meal.fat <= 15 && (mealName.includes("grilled") || mealName.includes("steamed") || mealName.includes("baked"));
    badges.push({
      id: "heart",
      label: "Low Fat",
      description: heartHealthy ? "Low fat cooking method good for heart health" : "Consider lower fat preparation methods",
      color: heartHealthy ? "border-green-200 bg-green-50" : "border-yellow-200 bg-yellow-50",
      textColor: heartHealthy ? "text-green-700" : "text-yellow-700",
      category: "cardiovascular" as const
    });
  }

  return badges;
}

export async function generateFridgeRescueMeals(request: FridgeRescueRequest): Promise<FridgeRescueMeal[]> {
  const { fridgeItems, user, servings = 2, macroTargets, skipPalate, palatePrefs, strictMode = false, protocolEnvelope, builderBlock,
    measurementSystem = protocolEnvelope?.measurementSystem ?? resolveMeasurementSystem(user?.measurementSystem, user?.countryCode),
  } = request;
  const requestedCount = Math.max(1, Math.min(3, Math.trunc(request.count || 3)));
  const yieldCount = Number(servings);
  const recipeServings = Number.isInteger(yieldCount) && yieldCount >= 1 ? yieldCount : 2;
  const excludedMealBlock = request.excludedMeals?.length
    ? `\nDo not repeat these already accepted meals or rename the same recipe: ${JSON.stringify(request.excludedMeals)}\n`
    : "";
  const userConditions = user?.healthConditions || [];
  
  // 🎨 PALATE PREFERENCES: Build flavor guidance section
  let palateGuidance = "\nFLAVOR STYLE: Use light, neutral seasoning suitable for serving to guests or family.";
  if (!skipPalate) {
    // Check if palate preferences were passed directly
    if (palatePrefs) {
      palateGuidance = `\nFLAVOR PREFERENCES: ${buildPalateSection(palatePrefs)}`;
      console.log(`🎨 [FRIDGE] Using provided palate preferences`);
    } else if (user?.palateSpiceTolerance || user?.palateSeasoningIntensity || user?.palateFlavorStyle) {
      // Extract from user object if available
      const userPalatePrefs: PalatePreferences = {
        palateSpiceTolerance: user.palateSpiceTolerance,
        palateSeasoningIntensity: user.palateSeasoningIntensity,
        palateFlavorStyle: user.palateFlavorStyle,
      };
      palateGuidance = `\nFLAVOR PREFERENCES: ${buildPalateSection(userPalatePrefs)}`;
      console.log(`🎨 [FRIDGE] Loaded palate preferences from user profile`);
    }
  } else {
    console.log(`🎨 [FRIDGE] Palate preferences skipped - using neutral seasoning for shared meal`);
  }
  
  // Safety check for fridgeItems
  if (!fridgeItems || !Array.isArray(fridgeItems) || fridgeItems.length === 0) {
    console.error("❌ Invalid fridgeItems provided:", fridgeItems);
    throw new Error("fridgeItems is required and must be a non-empty array");
  }
  
  console.log(`🧊 Generating fridge rescue meals with ingredients: ${fridgeItems.join(', ')}`);
  if (macroTargets) {
    const targets = [];
    if (macroTargets.protein_g) targets.push(`${macroTargets.protein_g}g protein`);
    if (macroTargets.fibrous_carbs_g) targets.push(`${macroTargets.fibrous_carbs_g}g fibrous carbs`);
    if (macroTargets.starchy_carbs_g) targets.push(`${macroTargets.starchy_carbs_g}g starchy carbs`);
    if (macroTargets.fat_g) targets.push(`${macroTargets.fat_g}g fat`);
    console.log(`🎯 Macro targets requested: ${targets.join(', ')}`);
  }

  const medicalConditionsText = userConditions.length > 0 ? 
    `\n\nIMPORTANT: The user has these medical conditions: ${userConditions.join(", ")}. Ensure all meal recommendations are safe and appropriate for these conditions.` : "";

  // ── PROTOCOL ENFORCEMENT BLOCK ────────────────────────────────────────────
  // If a protocol envelope was passed from the route, use it to build the full
  // enforcement block (ingredient + combination + procedural/instruction level).
  // Otherwise fall back to the loose diet block from user.dietaryRestrictions
  // (which is typically empty since the route didn't used to pass it).
  let fridgeEnforcementBlock = '';
  if (protocolEnvelope) {
    const promptBlock = enforceBeforeGenerate(protocolEnvelope, {
      generatorName: 'fridge_rescue',
    });
    fridgeEnforcementBlock = promptBlock.combined;
    if (promptBlock.hasRestrictions) {
      console.log(`🔒 [FRIDGE] Protocol enforcement active: identity=[${protocolEnvelope.dietaryIdentity.join(',')}] allergies=[${protocolEnvelope.allergies.join(',')}] avoidances=[${protocolEnvelope.avoidances.length} items]`);
    }
  } else {
    // Legacy fallback — rarely populated since route passed no dietaryRestrictions
    const userDietaryRestrictions = user?.dietaryRestrictions || [];
    fridgeEnforcementBlock = buildDietPromptBlock(userDietaryRestrictions as string[]);
    if (fridgeEnforcementBlock) {
      console.log(`🥗 [FRIDGE] Fallback diet block: ${userDietaryRestrictions.join('|')}`);
    }
  }

  // ── Append active builder guidance (additive, after protocol) ─────────────
  if (builderBlock) {
    fridgeEnforcementBlock = fridgeEnforcementBlock
      ? `${fridgeEnforcementBlock}\n\n${builderBlock}`
      : builderBlock;
    console.log(`🏗️ [FRIDGE] Builder guidance appended to enforcement block`);
  }

  // 🎯 Add macro targeting instructions if targets provided
  const macroTargetingText = macroTargets ? `
🎯 CRITICAL MACRO TARGETING REQUIREMENT:
The user is in contest prep mode and needs EXACT macro targets for this meal:
${macroTargets.protein_g ? `- Target Protein: ${macroTargets.protein_g}g (±5g tolerance)\n` : ''}${macroTargets.fibrous_carbs_g ? `- Target Fibrous Carbs: ${macroTargets.fibrous_carbs_g}g (±5g tolerance)\n` : ''}${macroTargets.starchy_carbs_g ? `- Target Starchy Carbs: ${macroTargets.starchy_carbs_g}g (±5g tolerance)\n` : ''}${macroTargets.fat_g ? `- Target Fat: ${macroTargets.fat_g}g (±5g tolerance)\n` : ''}
YOU MUST:
1. Calculate ingredient quantities precisely to hit these exact macro targets
2. Stay within ±5g tolerance for each specified macro
3. Use FIBROUS carbs (vegetables) and STARCHY carbs (rice, potatoes) separately if both targets are provided
4. Prioritize hitting protein target first, then carbs, then fat if trade-offs needed
5. Adjust portion sizes and ingredient amounts to achieve exact macros
6. Return the ACTUAL calculated macros in your response

IMPORTANT: 
- Fibrous carbs = vegetables, leafy greens, broccoli, cauliflower, peppers, etc.
- Starchy carbs = rice, potatoes, sweet potatoes, bread, pasta, oats, etc.
- If only one carb target is provided, use appropriate sources

EXAMPLE: If target is 50g protein + 30g starchy carbs, your meal MUST have 45-55g protein and 25-35g starchy carbs.

This is for athlete meal planning - precision is critical for contest preparation.
` : "";

  // ── Behavioral memory: soft preference hints ───────────────────────────────
  let fridgeBehavioralMemorySection = "";
  const fridgeUserId = user?.id as string | undefined;
  if (fridgeUserId) {
    try {
      const behavioralProfile = await derivePreferenceProfile(fridgeUserId);
      if (behavioralProfile) {
        fridgeBehavioralMemorySection = buildBehavioralMemoryPromptSection(behavioralProfile, {
            activeConstraints: protocolEnvelope ?? null,
          });
        console.log(`🧠 [BehavioralMemory/Fridge] Profile loaded — ${behavioralProfile.auditMeta.evidenceCount} signals`);
      }
    } catch (err) {
      console.warn("⚠️ [BehavioralMemory/Fridge] Could not derive preference profile:", err);
    }
  }

  const specificationContext = {
    sourceType: "generated_recipe" as const,
    language: resolveRequestLanguagePreference(request.preferredLanguage) === "es" ? "es" as const : "en" as const,
  };
  const ingredientSpecificationBlock = buildIngredientSpecificationPromptBlock(specificationContext);
  const fridgeLangInstruction = getLanguageInstruction(request.preferredLanguage);
  const displayCopy = fridgeRescueDisplayCopy(request.preferredLanguage, fridgeItems);
  const ingredientControlRules = strictMode
    ? `- Use ONLY the ingredients provided - do not add any others
- If those ingredients cannot honestly support the requested cuisine, do not substitute an unrelated cuisine`
    : `- Keep the supplied ingredients as the foundation of every meal
- You MAY add reasonable complementary pantry ingredients such as safe seasonings, aromatics, herbs, sauces, and acids needed to make the requested cuisine authentic
- Do not replace the supplied ingredients with an unrelated recipe`;
  const prompt = `${fridgeLangInstruction ? fridgeLangInstruction + "\n\n" : ""}You are a creative chef helping someone make meals with limited ingredients from their fridge.
${fridgeEnforcementBlock ? `\n${fridgeEnforcementBlock}\n` : ""}${fridgeBehavioralMemorySection ? `\n${fridgeBehavioralMemorySection}\n` : ""}${strictMode ? `\n${buildStrictModeBlock(fridgeItems.join(", "))}\n` : ""}
TASK: Create ${requestedCount} different, realistic meals using ONLY these ingredients: ${fridgeItems.join(', ')}${excludedMealBlock}
Each meal is one recipe that makes ${recipeServings} serving${recipeServings > 1 ? 's' : ''}. Ingredient quantities are for the whole recipe.
Every nutrition number in the JSON is the TOTAL for the whole recipe. The nutrition ranges and macro targets given here are per serving: multiply them by ${recipeServings}.
${macroTargetingText}
${palateGuidance}

${getBaselineMacroPrompt({ builderType: "fridge_rescue", dietType: "fridge_rescue" })}

${ingredientSpecificationBlock}

- Ingredient notes must identify the recipe-required ingredient specification.
- Do not claim that the user's existing food has a verified fat ratio, preparation state, or product variant unless supplied by the user.
- Include preparationNote when preparation before weighing or cooking is necessary.
- Keep ingredient names, notes, and preparation instructions in the requested response language.
- Follow the requested measurement system rather than copying example units.


RULES:
${ingredientControlRules}
- Create actual meal names (not just ingredient lists)
- Each meal should be simple and cookable
- Provide realistic cooking instructions
- Include basic nutritional estimates
- Make each meal distinctly different from the others
${macroTargets ? '- ADJUST ingredient quantities precisely to hit the exact macro targets specified above within ±5g tolerance' : '- Ensure each meal meets the BASELINE MACRO REQUIREMENTS above'}

${medicalConditionsText}

INGREDIENT MEASUREMENT RULES (NON-NEGOTIABLE):
Every ingredient MUST use a precise, measurable quantity. No vague units. No guessing.
- Proteins: use measurable weight in the requested measurement system. Specify species, cut, applicable fat ratio, skin/bone state, and raw or cooked weight basis.
- Potatoes / yams / sweet potatoes: use measurable weight in g or oz — e.g. {"name": "sweet potato", "amount": 5, "unit": "oz"} (NEVER "1 potato" or "each")
- Rice / grains / pasta: explicitly identify dry or cooked form and use a compatible measured quantity — e.g. {"name": "cooked rice", "amount": 4, "unit": "oz"}
- Eggs: MUST include size — e.g. {"name": "large eggs", "amount": 3, "unit": "whole"} (NEVER just "2 eggs")
- Garlic: ALWAYS cloves — e.g. {"name": "garlic", "amount": 4, "unit": "cloves"} (NEVER "units", "each", or "medium")
- Onions / shallots: ALWAYS cup — e.g. {"name": "diced yellow onion", "amount": 1, "unit": "cup"} (NEVER "1 medium onion")
- Dense vegetables (broccoli, asparagus, green beans): g or oz — e.g. {"name": "broccoli florets", "amount": 4, "unit": "oz"}
- Leafy greens: cup — e.g. {"name": "mixed greens", "amount": 3, "unit": "cup"}
- Light vegetables (zucchini, spinach, peppers when sliced): cup — e.g. {"name": "sliced zucchini", "amount": 1, "unit": "cup"}
- Whole peppers used as vessels (stuffed): whole — e.g. {"name": "bell peppers", "amount": 4, "unit": "whole"}
- Oils / condiments / sauces: tbsp or tsp — e.g. {"name": "olive oil", "amount": 1, "unit": "tbsp"}
- Liquids (milk, broth, beverages): ml, cup or fl oz — e.g. {"name": "chicken broth", "amount": 8, "unit": "fl oz"}
- Spices / seasonings: tsp — e.g. {"name": "garlic powder", "amount": 0.5, "unit": "tsp"}
FORBIDDEN UNITS — NEVER use: "each", "piece", "pieces", "serving", "servings", "handful", "unit", "units", "medium", "large", "small" as a unit
${getMeasurementPromptBlock(measurementSystem)}

CARB CLASSIFICATION RULES (CRITICAL):
- starchyCarbs: Energy-dense carbs from rice, pasta, bread, potatoes, grains, beans, corn, peas
- fibrousCarbs: Volume-dense carbs from vegetables, leafy greens, broccoli, cauliflower, peppers, tomatoes, cucumbers
- Both are measured in grams
- Vegetables ARE carbs (fibrous) - never return 0 for fibrousCarbs if vegetables are present

FORMAT: Return as JSON object:
{
  "meals": [
    {
      "name": "Creative meal name (not just ingredient list)",
      "description": "Brief 1-2 sentence description",
      "ingredients": [{"name": "chicken breast", "amount": 6, "unit": "oz", "notes": "raw, boneless, skinless", "preparationNote": "Remove any remaining skin or bones before weighing."}, {"name": "olive oil", "amount": 1, "unit": "tbsp"}],
      "instructions": "Step-by-step cooking instructions as single string",
      "calories": number (${macroTargets ? 'calculated from hitting macro targets' : '200-500 range'}),
      "protein": number (${macroTargets?.protein_g ? `${macroTargets.protein_g}±5 grams - MUST hit this target` : '10-40 grams'}),
      "starchyCarbs": number (${macroTargets?.starchy_carbs_g ? `${macroTargets.starchy_carbs_g}±5 grams - energy carbs from grains/potatoes` : '10-30 grams from starches'}),
      "fibrousCarbs": number (${macroTargets?.fibrous_carbs_g ? `${macroTargets.fibrous_carbs_g}±5 grams - volume carbs from vegetables` : '10-30 grams from vegetables'}),
      "fat": number (${macroTargets?.fat_g ? `${macroTargets.fat_g}±5 grams - MUST hit this target` : '5-25 grams'}),
      "cookingTime": "X minutes",
      "difficulty": "Easy or Medium"
    }
  ]
}

Remember: The user's Fridge Rescue foundation is: ${fridgeItems.join(', ')}.
${strictMode ? "Do not add any ingredient not listed." : "Complementary pantry additions are allowed, but the listed food must remain the foundation."}`;

  try {
    console.log("🤖 Making OpenAI API call with GPT-5...");
    const response = await getOpenAI().chat.completions.create({
      model: "gpt-4o", // Using GPT-4o for better reliability in content generation
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      max_tokens: 2000, // GPT-4o uses max_tokens
    });
    console.log("✅ OpenAI API call successful");
    
    // Debug shape analysis
    const dbg = {
      hasOutputText: Boolean((response as any)?.output_text),
      hasChoices: Array.isArray(response?.choices),
      msgType: typeof response?.choices?.[0]?.message?.content,
      partsLen: Array.isArray(response?.choices?.[0]?.message?.content) ? response.choices[0].message.content.length : 0,
      hasToolCalls: Array.isArray(response?.choices?.[0]?.message?.tool_calls),
      hasFnCall: Boolean(response?.choices?.[0]?.message?.function_call),
    };
    console.log("[FRIDGE:AI][SHAPE]", dbg);

    const { text, argsJson, hint } = extractAiText(response);
    console.log("[FRIDGE:AI][EXTRACT]", { hint, textLen: text?.length ?? 0, hasArgsJson: Boolean(argsJson) });

    if (!text && !argsJson) {
      console.error("[FRIDGE:AI][NO-CONTENT]", JSON.stringify(dbg));
      throw new Error("No content received from OpenAI (shape unsupported)");
    }

    const content = text ?? (argsJson ? JSON.stringify(argsJson) : null);
    if (!content) {
      throw new Error("No parseable content received from OpenAI");
    }

    if (process.env.NODE_ENV !== "production") {
      console.log("🤖 OpenAI fridge rescue response received, parsing...");
      console.log("🧠 Raw OpenAI response content:", content);
    }
    
    let responseData;
    try {
      // Use safer parsing to extract JSON even if wrapped in text
      const jsonStart = content.indexOf('{');
      const jsonEnd = content.lastIndexOf('}');
      if (jsonStart === -1 || jsonEnd === -1) {
        throw new Error("No JSON object found in response");
      }
      const jsonString = content.substring(jsonStart, jsonEnd + 1);
      console.log("🔍 Extracted JSON string:", jsonString);
      responseData = JSON.parse(jsonString);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("❌ Failed to parse OpenAI JSON:", message);
      throw new Error("Invalid OpenAI format");
    }

    // Add pre-check before processing meals
    if (!responseData || !Array.isArray(responseData.meals)) {
      console.error("❌ Unexpected OpenAI format:", responseData);
      throw new Error("OpenAI did not return valid meals array");
    }

    const meals = responseData.meals;
    console.log("✅ Found", meals.length, "meals in response");

    const processedMeals: FridgeRescueMeal[] = [];
    let nutritionRejected = 0;
    
    for (let index = 0; index < meals.length; index++) {
      const meal = meals[index];
      console.log(`🔍 Processing meal ${index + 1}:`, meal);
      
      // Guard against undefined meals
      if (!meal) {
        console.warn(`⚠️ Meal ${index + 1} is undefined, skipping`);
        continue;
      }
      
      // Validate original measurements before any presentation conversion.
      const verifiedIngredients = verifyGeneratedIngredients(meal.ingredients);
      if (!verifiedIngredients) {
        throw new Error("FRIDGE_RESCUE_INVALID_MEASUREMENTS");
      }

      const mealIngredients = verifiedIngredients.map(ingredient => ({
        name: ingredient.name,
        quantity: String(ingredient.quantity),
        unit: ingredient.unit,
        ...(ingredient.preparationNote
          ? { preparationNote: ingredient.preparationNote }
          : {}),
      }));

      const specificationFindings = validateIngredientSpecifications(
        mealIngredients,
        specificationContext,
      );
      if (specificationFindings.length > 0) {
        console.warn("[FRIDGE] Incomplete ingredient specifications:",
          specificationFindings.map(finding => finding.code));
        continue;
      }

      // Correct the whole-recipe numbers from the ingredients before judging them.
      const reconciled: any = { ingredients: mealIngredients };
      const ingredientBased = applyIngredientNutritionWhenComplete(reconciled);
      if (ingredientBased) Object.assign(meal, reconciled, { ingredients: meal.ingredients });

      // Preserve supplied nutrition, including genuine zero values.
      const calories = safeMacroValue(meal.calories);
      const protein = safeMacroValue(meal.protein);
      const fat = safeMacroValue(meal.fat);
      const totalCarbs = resolveAICarbsStrict(meal);
      const starchyCarbs = safeMacroValue(meal.starchyCarbs);
      const fibrousCarbs = safeMacroValue(meal.fibrousCarbs);

      if (
        calories === null ||
        protein === null ||
        fat === null ||
        totalCarbs === null ||
        starchyCarbs === null ||
        fibrousCarbs === null
      ) {
        throw new Error("FRIDGE_RESCUE_INVALID_NUTRITION");
      }

      const splitTotal = starchyCarbs + fibrousCarbs;
      if (
        !Number.isFinite(splitTotal) ||
        Math.abs(splitTotal - totalCarbs) > 0.1
      ) {
        throw new Error("FRIDGE_RESCUE_INCONSISTENT_CARBS");
      }

      // Without complete ingredient data, the estimate must still agree with its
      // own macros and with what the known ingredients supply.
      const totals = { calories, protein, carbs: totalCarbs, fat, starchyCarbs, fibrousCarbs };
      const check = reconcileRecipeNutrition({ ...totals, ingredients: mealIngredients }, 1);
      if (check.status === "inconsistent") {
        console.warn("[FRIDGE] Excluding meal with inconsistent nutrition:", check.reasons.join("; "));
        nutritionRejected++;
        continue;
      }
      // Per-serving values are divided once from the unrounded batch calculation.
      const precise = ingredientBased ? reconciled.nutritionPrecise.recipe : null;
      const serving = recipeTotalServingFields(
        precise ? { ...totals, nutritionPrecise: { recipe: precise } } : totals, recipeServings);
      const yielded = Math.max(1, recipeServings);
      const share = (values: any) => Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, Number(value) / yielded]));

      const processedMeal: FridgeRescueMeal = {
        id: `fridge-rescue-${index}-${Date.now()}`,
        name: meal.name || displayCopy.missingName(index + 1),
        description: meal.description || displayCopy.missingDescription,
        ingredients: mealIngredients,
        instructions: meal.instructions || displayCopy.missingInstructions,
        calories,
        protein,
        carbs: totalCarbs,
        fat,
        starchyCarbs: starchyCarbs,
        fibrousCarbs: fibrousCarbs,
        cookingTime: meal.cookingTime || displayCopy.minutes(20),
        difficulty: meal.difficulty || "Easy",
        medicalBadges: getMedicalBadges({ ...meal, ...serving.perServingNutrition }, userConditions),
        ...serving,
        nutritionVerification: ingredientBased ? "ingredient_reconciled"
          : check.nutritionState === "estimated" ? "consistency_checked_estimate" : "incomplete",
        ...(precise ? { nutritionPrecise: { servings: yielded, recipe: precise, perServing: share(precise) } } : {}),
        ...(!ingredientBased && check.status !== "ingredient_based"
          ? { nutritionKnown: { ...check.known, servings: yielded, perServing: share(check.known.recipe) } } : {}),
      };

      processedMeals.push(processedMeal);
    }

    // Images are generated client-side in parallel — return meals immediately
    console.log("✅ Fridge rescue meals generated — images will hydrate client-side");
    // Lets the caller avoid paying to replace a meal rejected only for its numbers.
    Object.defineProperty(processedMeals, "nutritionRejectedCount", { value: nutritionRejected, enumerable: false });
    if (!processedMeals.length) {
      throw new Error(nutritionRejected ? "FRIDGE_RESCUE_UNVERIFIED_NUTRITION" : "FRIDGE_RESCUE_EMPTY_RESULT");
    }
    return processedMeals;

  } catch (error: any) {
    console.error('OpenAI API error for fridge rescue meals:', error);
    
    // Allow the unified pipeline to evaluate its guarded fallback.
    // Never manufacture ingredient measurements or nutrition here.
    throw error;
  }
}