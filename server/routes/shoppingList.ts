import { Router } from "express";
import { createShoppingClearHandler } from "./mealShoppingSelections";
import { db } from "../db";
import { shoppingListItems, insertShoppingListItemSchema } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../middleware/requireAuth";
import { getAuthUserId } from "../utils/getAuthUserId";
import { groceryCoachProductMetadata } from "@shared/shoppingIngredientMetadata";
import { storedShoppingAmount } from "@shared/shoppingAmount";
import { storedShoppingQuantity, shoppingQuantityFailure } from "../services/shopping-list/quantity";
import { shoppingMetadataDevelopment, developmentShoppingPost, developmentItemPatch, metadataInputFailure, aggregateDevelopmentShoppingItems } from "../services/shopping-list/metadataPersistence";

const router = Router();

// POST /shopping-list - Add items to shopping list
router.post("/shopping-list", requireAuth, async (req, res) => {
  const userId = getAuthUserId(req);
  
  const { items, scopeType = "adhoc", scopeKey = "inbox" } = req.body || {};
  
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ ok: false, message: "No items provided" });
  }
  
  try {
    if (shoppingMetadataDevelopment()) return await developmentShoppingPost(req, res, db, userId!);
    const toInsert = items.map((item: any) => ({
      userId,
      name: item.name || "",
      quantity: storedShoppingQuantity(item),
      unit: item.unit || null,
      category: item.category || null,
      scopeType,
      scopeKey,
      sourceBuilder: item.source || item.sourceBuilder || null,
      checked: false,
      ...(item.ingredientMetadata != null ? {
        ingredientMetadata: groceryCoachProductMetadata(item.ingredientMetadata, item.name || ""),
      } : {}),
    }));
    
    const inserted = await db.insert(shoppingListItems).values(toInsert).returning();
    
    return res.json({ 
      ok: true, 
      added: toInsert.length, 
      ...(toInsert.some(item => item.ingredientMetadata) ? { items: inserted } : {}),
      message: `${toInsert.length} items added to shopping list` 
    });
  } catch (error) {
      if (shoppingQuantityFailure(error, req, res)) return;
    if (metadataInputFailure(error, res)) return;
    console.error("Shopping list POST error:", error);
    return res.status(500).json({ ok: false, message: "Failed to add items" });
  }
});

// GET /shopping-list - Get user's shopping list
router.get("/shopping-list", requireAuth, async (req, res) => {
  const userId = getAuthUserId(req);
  
  const { scopeType = "adhoc", scopeKey = "inbox" } = req.query;
  
  try {
    const items = await db
      .select()
      .from(shoppingListItems)
      .where(
        and(
          eq(shoppingListItems.userId, userId),
          eq(shoppingListItems.scopeType, String(scopeType)),
          eq(shoppingListItems.scopeKey, String(scopeKey))
        )
      )
      .orderBy(shoppingListItems.createdAt);
    
    const aggregateMap = new Map<string, any>();
    
    for (const item of items) {
      const key = item.ingredientMetadata || storedShoppingAmount(item.quantity) === null ? `selected:${item.id}` : `${item.name?.toLowerCase()}|${item.unit || ''}|${item.category || ''}`;
      
      if (aggregateMap.has(key)) {
        const existing = aggregateMap.get(key);
        existing.quantity = String(storedShoppingAmount(existing.quantity)! + storedShoppingAmount(item.quantity)!);
        existing.ids.push(item.id);
      } else {
        aggregateMap.set(key, {
          name: item.name,
          unit: item.unit,
          category: item.category,
          quantity: item.quantity,
          ids: [item.id],
          checked: item.checked,
          ...(item.ingredientMetadata ? { ingredientMetadata: item.ingredientMetadata } : {}),
        });
      }
    }
    
    const aggregated = shoppingMetadataDevelopment() ? aggregateDevelopmentShoppingItems(items) : Array.from(aggregateMap.values());
    
    return res.json({ ok: true, items, aggregated });
  } catch (error) {
    console.error("Shopping list GET error:", error);
    return res.status(500).json({ ok: false, message: "Failed to fetch shopping list" });
  }
});

// PATCH /shopping-list/:id - Update item (check/uncheck)
router.patch("/shopping-list/:id", requireAuth, async (req, res) => {
  const userId = getAuthUserId(req);
  const { id } = req.params;
  const { checked } = req.body || {};
  
  try {
    if (shoppingMetadataDevelopment()) {
      const [existing] = await db.select().from(shoppingListItems).where(and(
        eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId),
      ));
      if (!existing) return res.status(404).json({ ok: false, message: "Item not found" });
      const changes = developmentItemPatch(req.body, existing);
      const [updated] = await db.update(shoppingListItems).set(changes).where(and(
        eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId),
      )).returning();
      return res.json({ ok: true, item: updated });
    }
    const [updated] = await db
      .update(shoppingListItems)
      .set({ checked: Boolean(checked) })
      .where(
        and(
          eq(shoppingListItems.id, id),
          eq(shoppingListItems.userId, userId)
        )
      )
      .returning();
    
    if (!updated) {
      return res.status(404).json({ ok: false, message: "Item not found" });
    }
    
    return res.json({ ok: true, item: updated });
  } catch (error) {
    if (metadataInputFailure(error, res)) return;
    console.error("Shopping list PATCH error:", error);
    return res.status(500).json({ ok: false, message: "Failed to update item" });
  }
});

// DELETE /shopping-list/:id - Delete item
router.delete("/shopping-list/:id", requireAuth, async (req, res) => {
  const userId = getAuthUserId(req);
  const { id } = req.params;
  
  try {
    await db
      .delete(shoppingListItems)
      .where(
        and(
          eq(shoppingListItems.id, id),
          eq(shoppingListItems.userId, userId)
        )
      );
    
    return res.json({ ok: true, message: "Item removed" });
  } catch (error) {
    console.error("Shopping list DELETE error:", error);
    return res.status(500).json({ ok: false, message: "Failed to delete item" });
  }
});

// DELETE /shopping-list - Clear all items in scope
router.delete("/shopping-list", requireAuth, createShoppingClearHandler({
  authenticate: requireAuth,
  enabled: () => process.env.MEAL_SHOPPING_TRANSFERS_ENABLED === "true",
  pool: async () => (await import("../db")).pool,
}, true));
router.delete("/shopping-list", requireAuth, async (req, res) => {
  const userId = getAuthUserId(req);
  const { scopeType = "adhoc", scopeKey = "inbox" } = req.query;
  
  try {
    await db
      .delete(shoppingListItems)
      .where(
        and(
          eq(shoppingListItems.userId, userId),
          eq(shoppingListItems.scopeType, String(scopeType)),
          eq(shoppingListItems.scopeKey, String(scopeKey))
        )
      );
    
    return res.json({ ok: true, message: "Shopping list cleared" });
  } catch (error) {
    console.error("Shopping list clear error:", error);
    return res.status(500).json({ ok: false, message: "Failed to clear list" });
  }
});

export default router;
