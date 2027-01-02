import {
  chefRecipeEquipmentSchema,
  type ChefAuthoredRecipe,
  type ChefCatalogTextRecipe,
  CHEF_CATALOG_TEXT_LIMIT,
} from "./chefAuthoredRecipe";
import { z } from "zod";
import { readRecipePackage } from "./recipePackage";
import { resolveRecipeYield, resolveNutritionDivisor } from "./recipeServingContract";
import { canLogNutrition, preciseNutrient, readNutrient } from "./knownNutrition";

const text = z.string().trim().min(1).max(12000);

const ingredientSchema = z.union([
  text,
  z.object({
    item: text,
    amount: z.number().finite().nonnegative(),
    unit: z.string().max(100),
    notes: text.optional(),
  }),
]);

const recipeSchema = z.object({
  name: text,
  servings: z.number().finite().positive().max(10000),
  ingredients: z.array(ingredientSchema).min(1).max(300),
  instructions: z.union([
    text,
    z.array(text).min(1).max(300),
  ]),
  imageUrl: z.string().max(2000).optional(),
  equipment: chefRecipeEquipmentSchema.optional(),
  nutritionPerServing: z.object({
    calories: z.number().finite().nonnegative(),
    protein: z.number().finite().nonnegative(),
    carbs: z.number().finite().nonnegative(),
    fat: z.number().finite().nonnegative(),
  }).optional(),
});

const pastedRecipeSchema = recipeSchema.extend({
  format: z.literal("original-text"),
  ingredients: z.array(ingredientSchema).length(0),
  instructions: z.string()
    .max(CHEF_CATALOG_TEXT_LIMIT)
    .refine(value => Boolean(value.trim())),
});

export const chefRecipeSourceSchema = z.object({
  version: z.literal(1),
  kind: z.literal("chef-recipe-source"),
  title: text,
  recipes: z.array(z.union([
    pastedRecipeSchema,
    recipeSchema.extend({ format: z.undefined().optional() }),
  ])).min(1).max(30),
  preparationGuide: z.object({
    title: text,
    sections: z.array(z.object({
      heading: text,
      text,
    })).max(100),
  }).optional(),
});

export type ChefRecipeSource =
  z.infer<typeof chefRecipeSourceSchema>;

// Creators store ingredients as {name, quantity}; the catalog uses {item, amount}.
// A quantity that is not a plain number is kept as written, never guessed.
function projectIngredient(value: any) {
  if (!value || typeof value !== "object" || value.item) return value;
  const item = String(value.name ?? "").trim();
  if (!item) return value;
  const quantity = String(value.amount ?? value.quantity ?? "").trim();
  const unit = String(value.unit ?? "").trim();
  const notes = String(value.notes ?? "").trim();
  const amount = Number(quantity);
  if (quantity && Number.isFinite(amount) && amount >= 0) {
    return { item, amount, unit, ...(notes ? { notes } : {}) };
  }
  return [quantity, unit, item, notes].filter(Boolean).join(" ");
}

// Public picture addresses only; never data URLs or other private references.
function projectImage(value: unknown) {
  return typeof value === "string" && /^(https:\/\/|\/(?!\/))/.test(value) &&
    value.length <= 2000 ? value : undefined;
}

// Omitted unless every figure is recorded; unknown is never shown as zero.
function projectNutrition(meal: Record<string, any>, servings?: number) {
  const divisor = meal.nutritionBasis === "per-serving"
    ? resolveNutritionDivisor(meal)
    : servings;
  if (!divisor || !canLogNutrition(meal)) return undefined;
  const protein = readNutrient(meal, "protein")!;
  const carbs = readNutrient(meal, "carbs")!;
  const fat = readNutrient(meal, "fat")!;
  const calories = readNutrient(meal, "calories") ?? protein * 4 + carbs * 4 + fat * 9;
  const one = (key: string, value: number) => preciseNutrient(meal, key, value / divisor);
  return {
    calories: one("calories", calories), protein: one("protein", protein),
    carbs: one("carbs", carbs), fat: one("fat", fat),
  };
}

function projectRecipe(
  meal: Record<string, any>,
  fallbackTitle?: string,
  fallbackYield?: number,
) {
  const servings = resolveRecipeYield(meal, fallbackYield);
  const equipment = chefRecipeEquipmentSchema.safeParse(meal.equipment);
  return recipeSchema.parse({
    name: meal.name || meal.title || fallbackTitle,
    servings,
    imageUrl: projectImage(meal.imageUrl),
    equipment: equipment.success ? equipment.data : undefined,
    nutritionPerServing: projectNutrition(meal, servings),
    ingredients: Array.isArray(meal.ingredients)
      ? meal.ingredients.map(projectIngredient)
      : meal.ingredients,
    instructions: meal.instructions ?? meal.cookingInstructions,
  });
}

// Create a publishable culinary snapshot without exposing the
// underlying personal saved-meal record or clinical metadata.
export function buildChefRecipeSource(
  title: string,
  mealData: unknown,
): ChefRecipeSource {
  if (!mealData || typeof mealData !== "object") {
    throw new Error("Recipe data is missing");
  }

  const data = mealData as Record<string, any>;

  if (data.recipePackage != null) {
    const packageData = readRecipePackage(data);

    if (!packageData || !packageData.meals.length) {
      throw new Error("Recipe package requires review");
    }

    return chefRecipeSourceSchema.parse({
      version: 1,
      kind: "chef-recipe-source",
      title,
      recipes: packageData.meals.map(meal =>
        projectRecipe(meal, undefined, packageData.servings)
      ),
      preparationGuide: packageData.preparationGuide,
    });
  }

  return chefRecipeSourceSchema.parse({
    version: 1,
    kind: "chef-recipe-source",
    title,
    recipes: [projectRecipe(data, title)],
  });
}


export function buildChefAuthoredRecipeSource(
  recipe: ChefAuthoredRecipe | ChefCatalogTextRecipe
): ChefRecipeSource {
  if ("originalText" in recipe) {
    return chefRecipeSourceSchema.parse({
      version: 1,
      kind: "chef-recipe-source",
      title: recipe.title,
      recipes: [{
        name: recipe.title,
        servings: recipe.servings,
        format: "original-text",
        ingredients: [],
        instructions: recipe.originalText,
      }],
    });
  }

  if (!("ingredients" in recipe)) {
    throw new Error("Invalid authored recipe");
  }

  return chefRecipeSourceSchema.parse({
    version: 1,
    kind: "chef-recipe-source",
    title: recipe.title,
    recipes: [{
      name: recipe.title,
      servings: recipe.servings,
      ingredients: recipe.ingredients.map(projectIngredient),
      instructions: recipe.instructions,
      equipment: recipe.equipment,
    }],
  });
}
