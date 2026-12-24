import { developmentMealIngredients } from "./metadataPersistence";

export type MealShoppingSource = {
  mealId?: string; mealName: string; generator: string; day?: string; slot?: string; qty: string; unit: string;
};
export type MealShoppingItem = {
  name: string; quantity: number; unit: string; category: string; sources: MealShoppingSource[];
};

/**
 * V2 preview and commit for runtimes without structured metadata. Names are kept
 * as written (no food is renamed or merged with a different one) and only
 * identical units are added together. Throws before anything is written.
 */
export function mealShoppingItems(meals: any[]): MealShoppingItem[] {
  const items = new Map<string, MealShoppingItem>();
  for (const meal of meals) {
    for (const ingredient of developmentMealIngredients([meal])) {
      const unit = ingredient.unit.trim().toLowerCase();
      const key = `${ingredient.name.trim().toLowerCase()}|${unit}`;
      const item: MealShoppingItem = items.get(key) || {
        name: ingredient.name.trim(), quantity: 0, unit, category: ingredient.category, sources: [],
      };
      item.quantity += ingredient.quantity!;
      item.sources.push({
        mealId: ingredient.recipeId, mealName: ingredient.recipeName || "Meal", generator: ingredient.source,
        day: meal.day, slot: meal.slot, qty: String(ingredient.quantity), unit,
      });
      items.set(key, item);
    }
  }
  return [...items.values()];
}
