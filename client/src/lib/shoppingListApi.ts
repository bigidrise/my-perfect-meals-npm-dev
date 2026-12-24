import { prepareShoppingRecipeIngredient, readShoppingQuantity } from "@shared/shoppingRecipeIngredient";
import { parseQuantity } from "./quantityParser";
import { apiRequest } from "./apiRequest";
import type { ShoppingIngredientMetadata } from "@shared/shoppingIngredientMetadata";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { makeIngredientMetadata } from "@shared/shoppingIngredientMetadata";
import { recipeIngredientTransfer } from "./shoppingIngredientTransfer";
import { assertShoppingMetadataEndpoint } from "./shoppingMetadataTransport";

export type ShoppingScope = {
  type: "day" | "week" | "adhoc";
  key: string;
};

export type ShoppingItemInput = {
  name: string;
  quantity?: number | string;
  unit?: string;
  category?: string;
  source?: string;
  weekStartIso?: string;
  ingredientMetadata?: ShoppingIngredientMetadata;
};

/**
 * Core function: Send items to shopping list
 */
export async function sendToShoppingList(
  items: ShoppingItemInput[],
  options?: {
    scope?: ShoppingScope;
    multiplier?: number;
    sourceBuilder?: string;
  }
) {
  const { scope, sourceBuilder } = options || {};
  
  // Validate every quantity before making any shopping request.
  const validatedItems = items.map(item => {
    const source = sourceBuilder || item.source || "manual";
    const quantity =
      item.quantity == null && source === "manual"
        ? 1
        : item.quantity == null
          ? Number.NaN
          : parseQuantity(item.quantity);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error("Review ingredient names and quantities before adding to Shopping.");
    }

    return { ...item, quantity };
  });

  const formattedItems = validatedItems.map(item => ({
    name: item.name,
    quantity: item.quantity,
    unit: item.unit || null,
    category: item.category || null,
    source: sourceBuilder || item.source || "manual",
    ...(shoppingMetadataEnabled ? {
      ingredientMetadata: makeIngredientMetadata({
        name: item.name, quantity: item.quantity, unit: item.unit || "",
        source: sourceBuilder || item.source,
        ingredientMetadata: item.ingredientMetadata,
      }),
    } : {}),
  }));

  console.log(`🛒 Sending ${formattedItems.length} items to shopping list`);

  if (shoppingMetadataEnabled) {
    assertShoppingMetadataEndpoint(await apiRequest("/api/shopping-list-v2/"), localStorage.getItem("userId"));
  }
  const data = await apiRequest("/api/shopping-list", {
    method: "POST",
    body: JSON.stringify({
      items: formattedItems,
      scopeType: scope?.type || "adhoc",
      scopeKey: scope?.key || "inbox",
    }),
  });

  window.dispatchEvent(new Event("shopping:updated"));
  return data;
}

/**
 * Get shopping list items
 */
export async function getShoppingList(scope?: ShoppingScope) {
  const scopeType = scope?.type || "adhoc";
  const scopeKey = scope?.key || "inbox";
  
  const data = await apiRequest(
    `/api/shopping-list?scopeType=${scopeType}&scopeKey=${scopeKey}`,
    { method: "GET" }
  );

  return data;
}

/**
 * Update item checked status
 */
export async function setItemChecked(id: string, checked: boolean) {
  const data = await apiRequest(`/api/shopping-list/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ checked }),
  });

  window.dispatchEvent(new Event("shopping:updated"));
  return data;
}

/**
 * Delete a shopping list item
 */
export async function deleteShoppingItem(id: string) {
  const data = await apiRequest(`/api/shopping-list/${id}`, {
    method: "DELETE",
  });

  window.dispatchEvent(new Event("shopping:updated"));
  return data;
}

/**
 * Clear all items in a scope
 */
export async function clearShoppingList(scope?: ShoppingScope) {
  const scopeType = scope?.type || "adhoc";
  const scopeKey = scope?.key || "inbox";
  
  const data = await apiRequest(
    `/api/shopping-list?scopeType=${scopeType}&scopeKey=${scopeKey}`,
    { method: "DELETE" }
  );

  window.dispatchEvent(new Event("shopping:updated"));
  return data;
}

// Resolve recipe quantities without inventing missing amounts.
function extractQuantityAndUnit(ing: any): {
  name: string;
  quantity: number;
  unit: string;
} {
  const prepared = prepareShoppingRecipeIngredient(ing);

  const original = typeof ing === "string"
    ? prepared.ingredientMetadata.contributions[0]?.quantity
    : ing?.quantity ?? ing?.qty ?? ing?.amount ?? ing?.amountOz;

  const quantity = readShoppingQuantity(original);

  if (
    typeof prepared.name !== "string" ||
    !prepared.name.trim() ||
    quantity == null ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  ) {
    throw new Error(
      "Review ingredient names and quantities before adding to Shopping."
    );
  }

  return {
    name: prepared.name.trim(),
    quantity,
    unit: prepared.unit ||
      (ing?.amountOz != null ? "oz" : ""),
  };
}

/**
 * Helper: Send meals with ingredients to shopping list
 */
export async function sendMealsToShopping(
  meals: any[],
  options: {
    scope: ShoppingScope;
    multiplier?: number;
    sourceBuilder?: string;
    strategy?: "replace_scope" | "merge";
  }
) {
  const { scope, multiplier = 1, sourceBuilder } = options;

  const allIngredients: ShoppingItemInput[] = meals.flatMap((meal) =>
    (meal.ingredients || []).map((ing: any) => {
      const { name, quantity, unit } = extractQuantityAndUnit(ing);
      return {
        name,
        quantity: quantity * multiplier,
        unit,
        category: typeof ing === "string" ? "" : ing.category || "",
        ...(shoppingMetadataEnabled ? {
          ingredientMetadata: recipeIngredientTransfer(ing, {
            id: meal.id || meal.mealId, name: meal.name, source: sourceBuilder,
          }).ingredientMetadata,
        } : {}),
      };
    })
  );

  if (allIngredients.length === 0) {
    console.log("⚠️ No ingredients to add to shopping list");
    return { ok: true, added: 0 };
  }

  return sendToShoppingList(allIngredients, { scope, sourceBuilder });
}

/**
 * Helper: Add weekly meal board meals to shopping
 */
export async function addMealsToShopping(weekStartISO: string, meals: any[]) {
  return sendMealsToShopping(meals, {
    scope: { type: "week", key: weekStartISO },
    sourceBuilder: "weekly-meal-board",
  });
}

/**
 * Helper: Merge shopping items (legacy format support)
 */
export async function mergeShoppingItems(
  items: Array<{ item: string; qty: number; unit?: string }>,
  source: string
) {
  const formattedItems = items.map((item) => ({
    name: item.item,
    quantity: item.qty,
    unit: item.unit || "",
  }));

  return sendToShoppingList(formattedItems, {
    scope: { type: "adhoc", key: "inbox" },
    sourceBuilder: source,
  });
}
