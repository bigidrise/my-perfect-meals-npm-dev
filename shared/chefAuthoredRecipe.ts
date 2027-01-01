import { z } from "zod";
import { readShoppingQuantity, prepareShoppingRecipeIngredient } from "./shoppingRecipeIngredient";

/** A recipe exactly as a chef wrote it. Nothing here is generated or adapted. */
export const chefRecipeEquipmentSchema = z.array(
  z.string().trim().min(1).max(200)
).max(40);

export const chefAuthoredRecipeSchema = z.object({
  equipment: chefRecipeEquipmentSchema.optional(),
  title: z.string().trim().min(1).max(200),
  servings: z.number().int().min(1).max(100),
  ingredients: z.array(z.object({
    quantity: z.string().trim().max(40),
    unit: z.string().trim().max(40),
    name: z.string().trim().min(1).max(200),
    notes: z.string().trim().max(200).optional(),
  }).strict()).min(1).max(100),
  instructions: z.array(z.string().trim().min(1).max(2000)).min(1).max(100),
}).strict();

export type ChefAuthoredRecipe = z.infer<typeof chefAuthoredRecipeSchema>;

const amountText = (value: number) => String(Math.round(value * 1000) / 1000);

/**
 * One catalog ingredient (whole-recipe amount) restated for a single serving,
 * because recipe generation works per serving and multiplies afterwards.
 * An amount that cannot be read is left as written and labelled as the total.
 */
export function perServingIngredientLine(
  ingredient: string | { item: string; amount: number; unit: string; notes?: string },
  servings: number,
): string {
  const join = (parts: Array<string | undefined>) => parts.filter(Boolean).join(" ");
  if (typeof ingredient !== "string") {
    return join([amountText(ingredient.amount / servings), ingredient.unit, ingredient.item, ingredient.notes]);
  }
  if (servings === 1) return ingredient;
  const read = prepareShoppingRecipeIngredient(ingredient);
  const original = read.ingredientMetadata.contributions[0]?.quantity;
  const amount = readShoppingQuantity(original);
  // "2-3 cloves" or "salt to taste" has no single amount to divide.
  if (amount === undefined || !read.name) return `${ingredient} (amount for the whole recipe)`;
  return join([amountText(amount / servings), read.unit, read.name]);
}

// An extracted draft may be incomplete. The chef must review it before saving.
export const chefRecipeDraftSchema = z.object({
  equipment: chefRecipeEquipmentSchema.optional(),
  title: z.string().max(200),
  servings: z.number().int().min(1).max(100).nullable(),
  ingredients: z.array(z.object({
    quantity: z.string().max(40),
    unit: z.string().max(40),
    name: z.string().max(200),
    notes: z.string().max(200),
  }).strict()).max(100),
  instructions: z.array(z.string().max(2000)).max(100),
}).strict();

export type ChefRecipeDraft = z.infer<typeof chefRecipeDraftSchema>;

export const chefRecipeExtractionInputSchema = z.object({
  inputType: z.enum(["text", "voice", "camera", "upload"]),
  content: z.string().max(30000).optional(),
  imageBase64: z.string().max(4000000)
    .regex(new RegExp("^data:image/jpeg;base64,[A-Za-z0-9+/=]+$"))
    .optional(),
}).strict().refine(value =>
  value.inputType === "camera" || value.inputType === "upload"
    ? Boolean(value.imageBase64)
    : Boolean(value.content?.trim())
);
