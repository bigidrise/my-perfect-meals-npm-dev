import { developmentMealIngredients } from "./metadataPersistence";
import { shoppingRound, shoppingUnit } from "@shared/mealShoppingSelection";

export type MealShoppingSource = {
  mealId?: string; mealName: string; generator: string; day?: string; slot?: string; qty: string; unit: string;
};
export type MealShoppingItem = {
  name: string; quantity: number; unit: string; category: string; sources: MealShoppingSource[];
  quantityReview?: string;
};

/** The amount of `from` expressed in `to`, or null when the units cannot be added. */
export function convertShoppingAmount(quantity: number, from: string, to: string): number | null {
  if (from === to) return quantity;
  const a = shoppingUnit(1, from), b = shoppingUnit(1, to);
  if (a.unit !== b.unit || !["g", "ml"].includes(a.unit)) return null;
  return shoppingRound(quantity * a.factor / b.factor);
}

/**
 * V2 preview and commit for runtimes without structured metadata. Names are kept
 * as written. Mass adds to mass and volume to volume; unresolved amounts stay on
 * their own line. Throws before anything is written.
 */
export function mealShoppingItems(meals: any[]): MealShoppingItem[] {
  const items: MealShoppingItem[] = [];
  for (const meal of meals) {
    for (const ingredient of developmentMealIngredients([meal])) {
      const unit = ingredient.unit.trim().toLowerCase();
      const name = ingredient.name.trim();
      const review = ingredient.quantityReview ? String(ingredient.quantity) : undefined;
      const source: MealShoppingSource = {
        mealId: ingredient.recipeId, mealName: ingredient.recipeName || "Meal", generator: ingredient.source,
        day: meal.day, slot: meal.slot, qty: String(ingredient.quantity), unit,
      };
      const held = review === undefined ? items.find(item => item.quantityReview === undefined &&
        item.name.toLowerCase() === name.toLowerCase() &&
        convertShoppingAmount(1, unit, item.unit) !== null) : undefined;
      if (held) {
        held.quantity = shoppingRound(held.quantity + convertShoppingAmount(Number(ingredient.quantity), unit, held.unit)!);
        held.sources.push(source);
      } else {
        items.push({
          name, quantity: review === undefined ? Number(ingredient.quantity) : 0, unit,
          category: ingredient.category, sources: [source],
          ...(review !== undefined ? { quantityReview: review } : {}),
        });
      }
    }
  }
  return items;
}
