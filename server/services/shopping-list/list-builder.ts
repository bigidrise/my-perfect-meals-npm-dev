// server/services/shopping-list/list-builder.ts
import { isPantryItem } from './pantry';
import { prepareShoppingRecipeIngredient } from '@shared/shoppingRecipeIngredient';
import { convertShoppingAmount } from './commit-items';

type Ingredient = { item: string; amount: string; unit?: string }; // from your Meal type
type Meal = {
  title: string;
  ingredients: Ingredient[];
  entryType?: 'quick' | 'recipe';
  includeInShoppingList?: boolean;
  voided?: boolean;   // marked "not used"
  voidNote?: string;  // e.g., "Replaced on 2025-09-09"
};
type WeekBoard = {
  lists: { breakfast: Meal[]; lunch: Meal[]; dinner: Meal[]; snacks: Meal[] };
};

type Qty = { amount: number; unit?: string };
type GroceryRow = { name: string; qty?: Qty; original?: string };

/** Capitalisation only. The cut, identity and raw/cooked state stay as written. */
function shoppingDisplayName(name: string): string {
  return name.trim().split(/\s+/).map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
}

export type ShoppingList = {
  pantry: string[];                 // list once, no amounts
  groceries: Array<{ name: string; quantity?: string; unit?: string; amount?: string }>; // user-facing with separate quantity/unit
};

export function buildShoppingList(week: WeekBoard, excludedItems?: string[]): ShoppingList {
  const pantrySet = new Set<string>();
  // name → rows (mass, volume and each other unit kept apart)
  const buckets: Record<string, GroceryRow[]> = {};
  const excluded = new Set(excludedItems || []);

  const allMeals: Array<Meal & { _list: 'breakfast'|'lunch'|'dinner'|'snacks' }> = [
    ...week.lists.breakfast.map(m => ({ ...m, _list: 'breakfast' as const })),
    ...week.lists.lunch.map(m => ({ ...m, _list: 'lunch' as const })),
    ...week.lists.dinner.map(m => ({ ...m, _list: 'dinner' as const })),
    ...week.lists.snacks.map(m => ({ ...m, _list: 'snacks' as const })),
  ];

  // Filter out voided meals before aggregating ingredients
  const activeMeals = allMeals.filter(m => !m?.voided);

  for (const meal of activeMeals) {
    // Skip most quick snacks unless explicitly marked for shopping list
    if (meal.entryType === 'quick' && meal.includeInShoppingList !== true) {
      continue;
    }

    for (const ing of (meal.ingredients || [])) {
      // Older boards put the whole line in item with no amount field.
      const prepared = prepareShoppingRecipeIngredient(
        String(ing.amount ?? '').trim() ? { name: ing.item, quantity: ing.amount, unit: ing.unit } : String(ing.item));
      const nameCanon = shoppingDisplayName(prepared.name || ing.item);

      // Check if this pantry item is excluded
      if (isPantryItem(nameCanon)) {
        const pantryKey = `pantry||${nameCanon}`;
        if (!excluded.has(pantryKey)) {
          pantrySet.add(nameCanon);
        }
        continue;
      }

      const rows = buckets[nameCanon] ||= [];
      if (!prepared.qty) {
        // Unresolved: keep the recipe's words and never add it up.
        const original = String(prepared.original ?? ing.amount ?? '').trim();
        rows.push({ name: nameCanon, original: original || undefined });
        continue;
      }

      const unit = (prepared.unit || String(ing.unit ?? '')).trim().toLowerCase();
      const held = rows.find(r => r.qty && convertShoppingAmount(1, unit, r.qty.unit || '') !== null);
      if (held?.qty) held.qty.amount += convertShoppingAmount(prepared.qty, unit, held.qty.unit || '')!;
      else rows.push({ name: nameCanon, qty: { amount: prepared.qty, unit } });
    }
  }

  // Flatten buckets to user-facing format with separate quantity and unit, filtering out excluded items
  const groceries: Array<{ name: string; quantity?: string; unit?: string; amount?: string }> = [];
  for (const [name, rows] of Object.entries(buckets)) {
    for (const r of rows) {
      const amount = !r.qty ? r.original :
        r.qty.unit ? `${(Math.round(r.qty.amount * 100) / 100)} ${r.qty.unit}` : 
        (Math.round(r.qty.amount * 100) / 100).toString();
      
      // Check if this grocery item is excluded
      const groceryKey = `groceries||${name}||${amount ?? ''}`;
      if (!excluded.has(groceryKey)) {
        if (!r.qty) {
          groceries.push({ name, quantity: undefined, unit: undefined, amount: r.original });
        } else {
          const qty = (Math.round(r.qty.amount * 100) / 100).toString(); // 2 decimals max
          groceries.push({ 
            name, 
            quantity: qty,
            unit: r.qty.unit || undefined,
            amount: r.qty.unit ? `${qty} ${r.qty.unit}` : qty  // Keep for backward compatibility
          });
        }
      }
    }
  }

  // Deduplicate pantry, turn into sorted array
  const pantry = Array.from(pantrySet).sort((a, b) => a.localeCompare(b));

  // Optional: sort groceries alpha by name
  groceries.sort((a, b) => a.name.localeCompare(b.name));

  return { pantry, groceries };
}
