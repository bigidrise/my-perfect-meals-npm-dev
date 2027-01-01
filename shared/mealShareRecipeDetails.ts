import { z } from "zod";

const recipeLine = z.string().trim().min(1).max(4000);
const nutrient = z.number().finite().nonnegative().max(10000);

export const mealShareRecipeDetailsSchema = z.object({
  version: z.literal(1),
  servings: z.number().finite().positive().max(10000).optional(),
  ingredients: z.array(recipeLine).max(300),
  instructions: z.array(recipeLine).max(300),
  starchyCarbs: nutrient.optional(),
  fibrousCarbs: nutrient.optional(),
});

export type MealShareRecipeDetails =
  z.infer<typeof mealShareRecipeDetailsSchema>;
