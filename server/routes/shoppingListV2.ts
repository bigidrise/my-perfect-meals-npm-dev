import { Router } from "express";
import { createMealShoppingSelectionsRouter } from "./mealShoppingSelections";
import { db } from "../db";
import { shoppingListItems, shoppingListSources } from "@shared/schema";
import { mealShoppingItems, convertShoppingAmount } from "../services/shopping-list/commit-items";
import { storedShoppingAmount } from "@shared/shoppingAmount";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../middleware/requireAuth";
import { shoppingProductOptionsServerEnabled } from "../services/shopping-list/productOptionsGate";
import { getAuthUserId } from "../utils/getAuthUserId";
import { getLanguageInstruction } from "../utils/languageInstruction";
import { shoppingMetadataDevelopment, developmentItemPatch, metadataInputFailure, developmentMealCommit, developmentMealIngredients, developmentIngredientFields, aggregateDevelopmentShoppingItems } from "../services/shopping-list/metadataPersistence";

type MealInput = any;

export const shoppingPreviewRouter = Router();

export const shoppingRouter = Router();
shoppingRouter.use(createMealShoppingSelectionsRouter({
  authenticate: requireAuth,
  enabled: () => process.env.MEAL_SHOPPING_TRANSFERS_ENABLED === "true",
  pool: async () => (await import("../db")).pool,
}));

shoppingPreviewRouter.post("/preview", async (req: any, res: any) => {
  try {
    const { meals } = req.body as { meals: MealInput[] };
    
    if (!Array.isArray(meals) || meals.length === 0) {
      return res.status(400).json({ error: "meals array is required" });
    }

    const items = shoppingMetadataDevelopment()
      ? aggregateDevelopmentShoppingItems(developmentMealIngredients(meals).map(i => ({ ...i, ...developmentIngredientFields(i) })))
      : mealShoppingItems(meals).map(({ sources, ...item }) => ({
          ...item, quantity: item.quantityReview ?? item.quantity,
          ...(item.quantityReview !== undefined ? { quantityReview: true } : {}),
          sourceMeal: sources[0].mealName, sourceMeals: [...new Set(sources.map(s => s.mealName))],
        }));
    
    res.json(items);
  } catch (error: any) {
    if (metadataInputFailure(error, res)) return;
    console.error("Error previewing shopping list:", error);
    res.status(500).json({ error: "Failed to preview shopping list" });
  }
});

shoppingRouter.post("/commit", requireAuth, async (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);

    if (shoppingMetadataDevelopment()) return await developmentMealCommit(req, res, db, userId!);

    const { meals } = req.body as { meals: MealInput[] };
    
    if (!Array.isArray(meals) || meals.length === 0) {
      return res.status(400).json({ error: "meals array is required" });
    }

    // Validate every ingredient of every meal before the first read or write.
    mealShoppingItems(meals);

    const mealIds = meals.map(m => m.mealId || m.id).filter(Boolean);
    const existingSources = !mealIds.length ? [] : await db.query.shoppingListSources.findMany({
      where: (sources, { eq, inArray, and, exists }) =>
        and(
          inArray(sources.mealId, mealIds),
          exists(
            db.select().from(shoppingListItems).where(
              and(
                eq(shoppingListItems.id, sources.itemId),
                eq(shoppingListItems.userId, userId)
              )
            )
          )
        )
    });

    const existingMealIds = new Set(existingSources.map(s => s.mealId));
    const newMeals = meals.filter(m => !existingMealIds.has(m.mealId || m.id));

    if (newMeals.length === 0) {
      return res.json({ message: "Meals already in shopping list", itemsAdded: 0 });
    }

    const itemsAdded = await db.transaction(async tx => {
      let added = 0;
      for (const item of mealShoppingItems(newMeals)) {
        // Only measured amounts are added into an existing row.
        const sameName = item.quantityReview !== undefined ? [] : await tx.query.shoppingListItems.findMany({
          where: (items, { eq, and }) => and(
            eq(items.userId, userId),
            eq(items.name, item.name)
          )
        });
        const match = sameName.map(row => ({
          row, held: storedShoppingAmount(row.quantity),
          added: convertShoppingAmount(item.quantity, item.unit, (row.unit || "").trim().toLowerCase()),
        })).find(value => value.held !== null && value.added !== null);

        let itemId: string;
        if (match) {
          await tx.update(shoppingListItems)
            .set({ quantity: String(match.held! + match.added!) })
            .where(and(eq(shoppingListItems.id, match.row.id), eq(shoppingListItems.userId, userId)));
          itemId = match.row.id;
        } else {
          const [newItem] = await tx.insert(shoppingListItems).values({
            userId,
            name: item.name,
            quantity: item.quantityReview ?? String(item.quantity),
            unit: item.unit,
            category: item.category,
            scopeType: 'week',
            scopeKey: newMeals[0]?.day || 'current',
            sourceBuilder: newMeals[0]?.generator || 'manual',
            checked: false,
          }).returning();
          itemId = newItem.id;
          added++;
        }

        for (const source of item.sources) {
          if (source.mealId) await tx.insert(shoppingListSources).values({
            userId, itemId, ...source, mealId: source.mealId,
          });
        }
      }
      return added;
    });

    res.json({ message: "Items added to shopping list", itemsAdded });
  } catch (error: any) {
    if (metadataInputFailure(error, res)) return;
    console.error("Error committing to shopping list:", error);
    res.status(500).json({ error: "Failed to commit to shopping list" });
  }
});

shoppingRouter.get("/", requireAuth, async (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);

    const items = await db.query.shoppingListItems.findMany({
      where: (items, { eq }) => eq(items.userId, userId),
      with: {
        sources: true,
      },
      orderBy: (items, { asc }) => [asc(items.category), asc(items.name)],
    });

    res.json({
      items: await (await import("../services/productDiscovery/productProfileAssessment"))
        .currentShoppingAssessments(userId!, items),
      ...(shoppingProductOptionsServerEnabled() ? { shoppingMetadataVersion: 1, ownerUserId: userId } : {}),
    });
  } catch (error: any) {
    console.error("Error fetching shopping list:", error);
    res.status(500).json({ error: "Failed to fetch shopping list" });
  }
});

shoppingRouter.patch("/:id", requireAuth, async (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);
    const { id } = req.params;
    let updates: any;

    const existing = await db.query.shoppingListItems.findFirst({
      where: (items, { eq, and }) => and(
        eq(items.id, id),
        eq(items.userId, userId)
      ),
    });

    if (!existing) {
      return res.status(404).json({ error: "Item not found" });
    }

    if (!shoppingProductOptionsServerEnabled() && req.body?.ingredientMetadata &&
        existing.ingredientMetadata?.selectedProduct?.source?.source === "Product Scan by-name guidance") {
      return res.status(400).json({
        error: "Grocery Coach ingredient association cannot be replaced by an item edit"
      });
    }
    if (!shoppingProductOptionsServerEnabled() && req.body?.ingredientMetadata) {
      return res.status(403).json({ error: "Structured shopping product selections are not enabled" });
    }
    // Every edit passes the strict field allowlist and quantity check.
    updates = developmentItemPatch(req.body, existing);
    if (!Object.keys(updates).length) return res.status(400).json({ error: "No editable fields provided" });
    if (req.body?.ingredientMetadata) {
      // The selection was validated above.
    }
    else if (existing.ingredientMetadata?.selectedProduct?.source?.source === "Product Scan by-name guidance") {
      // Quantity/check edits cannot replace the original ingredient or its
      // historical product association. Catalog selection remains disabled.
      if (Object.keys(req.body).some(key => !["quantity", "unit", "checked", "category"].includes(key))) {
        return res.status(400).json({ error: "Grocery Coach ingredient association cannot be replaced by an item edit" });
      }
    }

    const writeItem = async (database: typeof db) => { await database.update(shoppingListItems)
      .set(updates)
      .where(and(
        eq(shoppingListItems.id, id),
        eq(shoppingListItems.userId, userId)
      )); };
    const selected = updates.ingredientMetadata?.selectedProduct;
    if (process.env.NODE_ENV === "development" && selected &&
        JSON.stringify(selected) !== JSON.stringify(existing.ingredientMetadata?.selectedProduct)) {
      // Persist only an explicit, already-validated selection, atomically with
      // the item change. A mere lookup or quantity edit is never a preference.
      const { groceryChoiceKey } = await import("../services/groceryChoiceMemory");
      const { createGroceryChoiceMemoryStore } = await import("../services/groceryChoiceMemoryStore");
      await db.transaction(async tx => {
        await writeItem(tx as unknown as typeof db);
        const original = updates.ingredientMetadata.ingredient;
        const name = selected.brand && !selected.name.toLowerCase().startsWith(selected.brand.toLowerCase())
          ? `${selected.brand} ${selected.name}` : selected.name;
        await createGroceryChoiceMemoryStore(tx).prefer(userId, groceryChoiceKey(original.originalName, original), original.originalName, name);
      });
    } else {
      await writeItem(db);
    }

    const updated = await db.query.shoppingListItems.findFirst({
      where: (items, { eq, and }) => and(eq(items.id, id), eq(items.userId, userId)),
      with: { sources: true },
    });

    if (!updated) return res.status(409).json({ error: "This shopping item changed. Please reload your list." });
    const [currentItem] = await (await import("../services/productDiscovery/productProfileAssessment"))
      .currentShoppingAssessments(userId!, [updated]);
    res.json({ item: currentItem });
  } catch (error: any) {
    if (metadataInputFailure(error, res)) return;
    console.error("Error updating shopping list item:", error);
    res.status(500).json({ error: "Failed to update item" });
  }
});

shoppingRouter.delete("/:id", requireAuth, async (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);
    const { id } = req.params;

    const existing = await db.query.shoppingListItems.findFirst({
      where: (items, { eq, and }) => and(
        eq(items.id, id),
        eq(items.userId, userId)
      ),
    });

    if (!existing) {
      return res.status(404).json({ error: "Item not found" });
    }

    await db.delete(shoppingListItems)
      .where(and(eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId)));

    res.json({ message: "Item deleted" });
  } catch (error: any) {
    console.error("Error deleting shopping list item:", error);
    res.status(500).json({ error: "Failed to delete item" });
  }
});

shoppingRouter.delete("/", requireAuth, async (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);

    await db.delete(shoppingListItems)
      .where(eq(shoppingListItems.userId, userId));

    res.json({ message: "Shopping list cleared" });
  } catch (error: any) {
    console.error("Error clearing shopping list:", error);
    res.status(500).json({ error: "Failed to clear shopping list" });
  }
});

shoppingRouter.post("/parse-voice", requireAuth, async (req: any, res: any) => {
  try {
    const { transcript } = req.body;
    if (!transcript?.trim()) {
      return res.status(400).json({ error: "transcript required" });
    }

    const rawLang = req.authUser?.preferredLanguage || "auto";
    const langInstruction = getLanguageInstruction(rawLang);

    const OpenAI = (await import("openai")).default;
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: `${langInstruction ? langInstruction + "\n\n" : ""}You are a shopping list parser. Extract every distinct shopping item from the user's spoken text.

Return a JSON object with an "items" array. Each item has:
- "name": the product name, capitalized naturally. Include brand names if mentioned (e.g. "Great Value Honey Roasted Peanuts", "Sprite Zero Sugar", "Kleenex").
- "quantity": a positive number (1 if no amount is mentioned), or null if the amount mentioned is a range or unclear
- "quantityText": only when quantity is null, the amount exactly as spoken
- "unit": the unit string (e.g. "pack", "box", "bottle", "bag", "can", "lb", "oz") — empty string "" if just a count

Rules:
- "a six pack of Sprite" → name: "Sprite Zero Sugar", quantity: 6, unit: "pack" (NOT 1 six-pack)
- "two boxes of Kleenex" → name: "Kleenex", quantity: 2, unit: "box"
- Ignore filler words like "I want", "I need", "can you add", "also get me", "oh and"
- If an amount is ambiguous, use quantity: null and quantityText; never guess a number
- Never return an empty items array — if you cannot parse anything, return your best guess

Only return valid JSON.`,
        },
        {
          role: "user",
          content: transcript,
        },
      ],
      response_format: { type: "json_object" },
    });

    const raw = JSON.parse(response.choices[0].message.content || "{}");
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray(raw.items)
      ? raw.items
      : [];

    res.json({ items: items.filter((item: any) => String(item?.name || "").trim()).map((item: any) => {
      const amount = typeof item.quantity === "number" || typeof item.quantity === "string"
        ? storedShoppingAmount(item.quantity) : null;
      const base = { name: String(item.name).trim(), unit: String(item.unit || "") };
      return amount !== null ? { ...base, quantity: amount } : {
        ...base, quantity: 0, quantityReview: String(item.quantityText || item.quantity || "").slice(0, 120),
      };
    }) });
  } catch (error: any) {
    console.error("parse-voice error:", error);
    res.status(500).json({ error: "Failed to parse voice transcript" });
  }
});

export default shoppingRouter;
