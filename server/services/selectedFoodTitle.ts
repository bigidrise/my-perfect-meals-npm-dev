/**
 * The dish a customer picked in My Perfect Menu keeps its own title. Renaming
 * the recipe ("Frozen Delight") is not a reason to lose it.
 */
import { protectedFoodIdentityLabel } from "../../shared/foodIdentity";
import { validateDishIdentity, type GeneratedMealLike } from "./dishAdaptation/dishIdentityValidator";

const FROZEN_PREPARATION = /\b(freez\w*|frozen|churn\w*|congel\w*|helad[oa])\b/i;
// A different format hiding under the frozen title.
const OTHER_FORMAT = /\b(smoothie|shake|milkshake|juice|bowl|parfait|pudding|mousse|custard|cake|pie|tart|crisp|bars?|bites|cookies?|batido|licuado|jugo|tazon|pastel|galletas?)\b/i;

export function menuSelectedTitle(generationContext?: string | null): string | null {
  if (!generationContext?.startsWith("My Perfect Menu selected concept.")) return null;
  const title = generationContext.match(/^Title: (.+)$/m)?.[1]?.trim();
  return title && title.length <= 120 ? title : null;
}

/**
 * Whether a generated frozen dessert is still the selected one even though its
 * name does not say "ice cream". Ingredient, allergy and protocol checks are
 * unaffected; this only decides the recipe's identity.
 */
export function keepsSelectedFrozenDessert(
  title: string | null,
  meal: { name?: string | null; instructions?: string | string[] | null },
): boolean {
  if (!title || protectedFoodIdentityLabel(title) !== "ice cream" || OTHER_FORMAT.test(title)) return false;
  const name = meal.name ?? "";
  const nameIdentity = protectedFoodIdentityLabel(name);
  if (OTHER_FORMAT.test(name) || (nameIdentity && nameIdentity !== "ice cream")) return false;
  const method = Array.isArray(meal.instructions) ? meal.instructions.join(" ") : meal.instructions ?? "";
  return FROZEN_PREPARATION.test(method);
}

/**
 * The recipe takes the selected title only when the generated recipe already
 * qualifies as that dish. Otherwise its own name stays, so later identity
 * checks judge what was actually made.
 */
export function selectedRecipeName(
  title: string | null,
  meal: GeneratedMealLike,
): string {
  const generated = meal.name ?? "";
  if (!title) return generated;
  if (keepsSelectedFrozenDessert(title, meal)) return title;
  // A format or food family the title never named is a different dish.
  const otherFormat = generated.match(OTHER_FORMAT)?.[0].toLowerCase();
  const identity = protectedFoodIdentityLabel(generated);
  if ((otherFormat && !title.toLowerCase().includes(otherFormat)) ||
      (identity && identity !== protectedFoodIdentityLabel(title))) return generated;
  return validateDishIdentity(title, meal).passed ? title : generated;
}
