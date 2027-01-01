import { z } from "zod";
import { readRecipePackage } from "./recipePackage";
import { resolveRecipeYield } from "./recipeServingContract";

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
});

export const chefRecipeSourceSchema = z.object({
  version: z.literal(1),
  kind: z.literal("chef-recipe-source"),
  title: text,
  recipes: z.array(recipeSchema).min(1).max(30),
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

function projectRecipe(
  meal: Record<string, any>,
  fallbackTitle?: string,
  fallbackYield?: number,
) {
  return recipeSchema.parse({
    name: meal.name || meal.title || fallbackTitle,
    servings: resolveRecipeYield(meal, fallbackYield),
    ingredients: meal.ingredients,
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
