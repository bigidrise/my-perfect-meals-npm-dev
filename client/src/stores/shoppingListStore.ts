import { create, type UseBoundStore, type StoreApi } from 'zustand';
import { persist } from 'zustand/middleware';
import { classifyIngredient, normalizeIngredientName } from '@/utils/ingredientClassifier';
import { normalizeIngredient } from '@shared/ingredientNormalizer';
import { shoppingRequestRow, storedShoppingAmount } from '@shared/shoppingAmount';
import type { IngredientCategory } from '@/data/ingredientCategories';
import { apiRequest } from '@/lib/apiRequest';
import type { ShoppingIngredientMetadata } from '@shared/shoppingIngredientMetadata';
import { groceryCoachProductMetadata, parseIngredientMetadata } from '@shared/shoppingIngredientMetadata';
import { shoppingMetadataEnabled } from '@/lib/shoppingMetadataGate';
import { createDevelopmentShoppingListStore } from './developmentShoppingListStore';
import { isDevelopmentRuntime } from '@/lib/developmentRuntimeFlag';

// ── Cross-unit conversion tables ──────────────────────────────────────────────
const VOLUME_TO_ML: Record<string, number> = {
  ml: 1, milliliter: 1, milliliters: 1,
  tsp: 4.929, teaspoon: 4.929, teaspoons: 4.929,
  tbsp: 14.787, tablespoon: 14.787, tablespoons: 14.787,
  'fl oz': 29.574, 'fluid oz': 29.574, 'fluid ounce': 29.574,
  cup: 236.588, cups: 236.588,
  pt: 473.176, pint: 473.176, pints: 473.176,
  qt: 946.353, quart: 946.353, quarts: 946.353,
  l: 1000, liter: 1000, liters: 1000, litre: 1000, litres: 1000,
};

const WEIGHT_TO_G: Record<string, number> = {
  g: 1, gram: 1, grams: 1,
  oz: 28.3495, ounce: 28.3495, ounces: 28.3495,
  lb: 453.592, lbs: 453.592, pound: 453.592, pounds: 453.592,
  kg: 1000, kilogram: 1000, kilograms: 1000,
};

function getUnitType(unit: string): 'volume' | 'weight' | 'count' {
  const u = (unit || '').toLowerCase().trim();
  if (VOLUME_TO_ML[u] !== undefined) return 'volume';
  if (WEIGHT_TO_G[u] !== undefined) return 'weight';
  return 'count';
}

function convertUnit(quantity: number, fromUnit: string, toUnit: string): number | null {
  const from = (fromUnit || '').toLowerCase().trim();
  const to = (toUnit || '').toLowerCase().trim();
  if (from === to) return quantity;
  if (VOLUME_TO_ML[from] !== undefined && VOLUME_TO_ML[to] !== undefined) {
    return (quantity * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to];
  }
  if (WEIGHT_TO_G[from] !== undefined && WEIGHT_TO_G[to] !== undefined) {
    return (quantity * WEIGHT_TO_G[from]) / WEIGHT_TO_G[to];
  }
  return null;
}

function findMergeable(
  items: ShoppingListItem[],
  normalizedName: string,
  unit: string,
): number {
  const u = (unit || '').toLowerCase().trim();
  const exact = items.findIndex(
    e => e.quantityReview === undefined && !e.ingredientMetadata && e.normalizedName === normalizedName && (e.unit || '').toLowerCase().trim() === u,
  );
  if (exact !== -1) return exact;
  const incomingType = getUnitType(unit);
  if (incomingType === 'count') return -1;
  return items.findIndex(
    e => e.quantityReview === undefined && !e.ingredientMetadata && e.normalizedName === normalizedName && getUnitType(e.unit) === incomingType,
  );
}

export interface UniversalIngredient {
  name: string;
  quantity: number;
  unit: string;
  notes?: string;
  sourceMeals?: string[];
  category?: IngredientCategory;
  ingredientMetadata?: ShoppingIngredientMetadata;
  productKey?: string;
  originalText?: string;
  recipeId?: string;
  recipeName?: string;
  /** Set when the amount is unresolved; quantity is then 0 and not a count. */
  quantityReview?: string;
}

export interface ShoppingListItem {
  quantityReview?: string;
  id: string;
  /** DB UUID — present once this item has been synced to the server */
  serverId?: string;
  /** Every DB row combined into this line, when there is more than one. */
  serverIds?: string[];
  /** Stable Saved Grocery identity; absent for ingredient-only list rows. */
  productKey?: string;
  ingredientMetadata?: ShoppingIngredientMetadata;
  name: string;
  normalizedName: string;
  /** Number of persisted ingredient rows represented by this store item. */
  sourceRowCount?: number;
  quantity: number;
  unit: string;
  category: IngredientCategory;
  isPantryStaple: boolean;
  isChecked: boolean;
  notes?: string;
  sourceMeals?: string[];
}

export interface ShoppingListStore {
  /** Present only in the isolated Development cache. */
  ownerId?: string;
  /** Set when an edit could not be saved; not persisted. */
  lastSyncError?: string | null;
  items: ShoppingListItem[];
  /** True while the initial server fetch is in progress */
  isHydrating: boolean;
  /**
   * Monotonically-increasing counter bumped every time clearAll fires.
   * hydrate() captures it at start and bails before its final set() if it changed,
   * preventing a concurrent hydrate from overwriting a clear.
   * Not persisted.
   */
  _clearGen: number;
  addItem: (item: Omit<ShoppingListItem, 'id' | 'isChecked' | 'normalizedName' | 'category' | 'isPantryStaple'> & { category?: IngredientCategory }) => void;
  addItems: (items: UniversalIngredient[]) => void;
  toggleItem: (id: string) => void;
  removeItem: (id: string) => void;
  clearChecked: () => void;
  clearAll: () => Promise<void>;
  updateItem: (id: string, updates: Partial<ShoppingListItem>) => void;
  replaceItems: (items: ShoppingListItem[]) => void;
  /**
   * Fetch grocery list from server, deduplicate, merge with local-only items,
   * and push any local-only items up to the server.
   * Runs on every shopping list page open — server is always the source of truth.
   */
  hydrate: () => Promise<void>;
  getGroupedByCategory: () => Record<IngredientCategory, ShoppingListItem[]>;
  getFilteredItems: (excludePantryStaples: boolean) => ShoppingListItem[];
}

const generateId = () => `item_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

function normalizeUnit(quantity: number, unit: string): { quantity: number; unit: string } {
  const u = unit.toLowerCase().trim();
  if ((u === 'tsp' || u === 'teaspoon' || u === 'teaspoons') && quantity >= 3) {
    return normalizeUnit(quantity / 3, 'tbsp');
  }
  if ((u === 'tbsp' || u === 'tablespoon' || u === 'tablespoons') && quantity >= 16) {
    return normalizeUnit(quantity / 16, 'cup');
  }
  if (u === 'oz' && quantity >= 16) {
    return { quantity: quantity / 16, unit: 'lb' };
  }
  return { quantity, unit };
}

function normalizeForAggregation(name: string, quantity: number, unit: string) {
  const canonicalName = normalizeIngredient(name);
  const { quantity: normQty, unit: normUnit } = normalizeUnit(quantity, unit);
  const classified = classifyIngredient(canonicalName);
  return {
    canonicalName,
    normalizedName: classified.normalizedName,
    normQty,
    normUnit,
    category: classified.category,
    isPantryStaple: classified.isPantryStaple,
  };
}

// canMerge kept for migration compatibility
const canMerge = (a: ShoppingListItem, b: { normalizedName: string; unit: string }): boolean => {
  return a.normalizedName === b.normalizedName && a.unit.toLowerCase() === b.unit.toLowerCase();
};

function mergeIntoExisting(
  existingQty: number,
  existingUnit: string,
  incomingQty: number,
  incomingUnit: string,
): { quantity: number; unit: string } {
  const converted = convertUnit(incomingQty, incomingUnit, existingUnit);
  if (converted !== null) {
    return normalizeUnit(existingQty + converted, existingUnit);
  }
  return normalizeUnit(existingQty + incomingQty, existingUnit);
}

/** Map a raw server DB row to the client ShoppingListItem shape */
function mapServerItem(si: any): ShoppingListItem {
  const classified = classifyIngredient(si.name || '');
  return {
    id: si.id,
    serverId: si.id,
    productKey: si.productKey ?? undefined,
    ingredientMetadata: parseIngredientMetadata(si.ingredientMetadata),
    name: si.name || '',
    normalizedName: classified.normalizedName,
    // An unreadable saved value is shown for review, never as one.
    quantity: storedShoppingAmount(si.quantity) ?? 0,
    ...(storedShoppingAmount(si.quantity) === null ? { quantityReview: String(si.quantity ?? '') } : {}),
    unit: si.unit || '',
    category: (si.category as IngredientCategory) || classified.category,
    isPantryStaple: classified.isPantryStaple,
    isChecked: Boolean(si.checked),
    notes: si.notes ?? undefined,
    sourceMeals: si.sources?.map((s: any) => s.mealName).filter(Boolean) ?? undefined,
  };
}

/**
 * Deduplicate an array of server items by normalizedName + unit (sum quantities).
 * The server can have multiple rows for the same ingredient — normalize them first.
 */
function deduplicateServerItems(items: ShoppingListItem[]): ShoppingListItem[] {
  const deduped: ShoppingListItem[] = [];
  for (const si of items) {
    const existingIdx = deduped.findIndex(
      e =>
        si.quantityReview === undefined && e.quantityReview === undefined &&
        !si.ingredientMetadata && !e.ingredientMetadata &&
        (si.productKey && e.productKey
          ? e.productKey === si.productKey
          : !si.productKey && !e.productKey &&
        (
          e.normalizedName === si.normalizedName &&
          (e.unit || '').toLowerCase() === (si.unit || '').toLowerCase()
        )),
    );
    if (existingIdx !== -1) {
      deduped[existingIdx] = {
        ...deduped[existingIdx],
        quantity: deduped[existingIdx].quantity + si.quantity,
        sourceRowCount: (deduped[existingIdx].sourceRowCount ?? 1) + (si.sourceRowCount ?? 1),
        serverIds: [...rowIds(deduped[existingIdx]), ...rowIds(si)],
        // Only mark checked if ALL duplicates are checked
        isChecked: deduped[existingIdx].isChecked && si.isChecked,
      };
    } else {
      deduped.push(si);
    }
  }
  return deduped;
}

/**
 * POST items to the server and return the server-assigned rows.
 * Callers MUST chain .then() to assign serverId back to local items —
 * without this, delete will never fire a server DELETE.
 */
async function serverPost(items: ShoppingListItem[]): Promise<Array<{ id: string; name: string; unit: string }>> {
  if (items.length === 0) return [];
  try {
    const data = await apiRequest('/api/shopping-list', {
      method: 'POST',
      body: JSON.stringify({
        items: items.map(shoppingRequestRow),
        scopeType: 'adhoc',
        scopeKey: 'cross-device',
      }),
    });
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
}

const rowIds = (item: ShoppingListItem): string[] =>
  item.serverIds ?? (item.serverId ? [item.serverId] : []);
const EDITABLE = ['name', 'quantity', 'unit', 'category', 'isChecked'] as const;

/** Sends only what changed. `item` is the line as it stands now, with its row IDs. */
async function serverEdit(item: ShoppingListItem, before: ShoppingListItem, after: ShoppingListItem) {
  const [primary, ...extras] = rowIds(item);
  if (!primary) return; // Not saved yet; the first save carries the current values.
  const shared: Record<string, unknown> = {};
  if (after.name !== before.name) shared.name = after.name;
  if (after.category !== before.category) shared.category = after.category;
  if (after.isChecked !== before.isChecked) shared.checked = after.isChecked;
  const amount: Record<string, unknown> = {};
  const counted = after.quantityReview === undefined && after.quantity > 0;
  if (after.quantity !== before.quantity || after.unit !== before.unit) {
    if (counted) Object.assign(amount, { quantity: String(after.quantity), unit: after.unit });
    else if (after.unit !== before.unit) amount.unit = after.unit;
  }
  const patch = (id: string, body: object) => apiRequest(`/api/shopping-list-v2/${id}`, {
    method: 'PATCH', body: JSON.stringify(body),
  });
  const first = { ...shared, ...amount };
  if (Object.keys(first).length) await patch(primary, first);
  // The entered amount is the line's total, so its other rows are removed.
  const combined = amount.quantity !== undefined;
  for (const id of extras) {
    if (combined) await apiRequest(`/api/shopping-list-v2/${id}`, { method: 'DELETE' });
    else if (Object.keys(shared).length) await patch(id, shared);
  }
}

async function serverDelete(ids: string[]) {
  for (const id of ids) await apiRequest(`/api/shopping-list-v2/${id}`, { method: 'DELETE' });
}

export const useShoppingListStore: UseBoundStore<StoreApi<ShoppingListStore>> = isDevelopmentRuntime ? createDevelopmentShoppingListStore() : create<ShoppingListStore>()(
  persist(
    (set, get) => {
    // Writes run in order, so an edit made while a row is still being created
    // reaches that row once its ID is known.
    let writes: Promise<void> = Promise.resolve();
    const enqueue = (action: () => Promise<unknown>, rollback?: () => void) => {
      writes = writes.then(async () => { await action(); }).catch((error: unknown) => {
        rollback?.();
        set({ lastSyncError: `${Date.now()}:${error instanceof Error ? error.message : 'Shopping save failed'}` });
      });
    };
    const saveEdit = (before: ShoppingListItem, after: ShoppingListItem) => {
      if (EDITABLE.every(field => before[field] === after[field])) return;
      enqueue(async () => {
        const current = get().items.find(i => i.id === after.id);
        if (!current) return;
        await serverEdit(current, before, after);
        const amountSaved = after.quantityReview === undefined &&
          (after.quantity !== before.quantity || after.unit !== before.unit);
        if (amountSaved && rowIds(current).length > 1) {
          set({ items: get().items.map(i => i.id === after.id
            ? { ...i, serverIds: undefined, sourceRowCount: undefined } : i) });
        }
      }, () => set({
        items: get().items.map(i => i.id !== after.id ? i : {
          ...i, ...Object.fromEntries(EDITABLE.filter(f => before[f] !== after[f] && i[f] === after[f])
            .map(f => [f, before[f]])),
          ...(before.quantityReview !== undefined && i.quantity === after.quantity
            ? { quantityReview: before.quantityReview, quantity: before.quantity } : {}),
        }),
      }));
    };
    const remove = (removed: ShoppingListItem[]) => {
      // A row still being created is deleted by the save that receives its ID.
      for (const item of removed) {
        if (!item.serverId) continue;
        enqueue(() => serverDelete(rowIds(item)), () => {
          if (!get().items.some(i => i.id === item.id)) set({ items: [...get().items, item] });
        });
      }
    };
    const create = (created: ShoppingListItem[]) => {
      const localIds = created.map(i => i.id);
      const genAtPost = get()._clearGen;
      const sent = serverPost(created);
      enqueue(async () => {
        const serverItems = await sent;
        // Deleted or cleared while saving: remove what just landed on the server.
        const orphaned = serverItems.map((row, n) =>
          row?.id && (get()._clearGen !== genAtPost || !get().items.some(i => i.id === localIds[n])) ? row.id : '')
          .filter(Boolean);
        set({ items: get().items.map(i => {
          const n = localIds.indexOf(i.id);
          return n >= 0 && serverItems[n]?.id ? { ...i, serverId: serverItems[n].id } : i;
        }) });
        await serverDelete(orphaned);
      });
    };
    return {
      items: [],
      isHydrating: false,
      lastSyncError: null,
      _clearGen: 0,

      // ── HYDRATE ────────────────────────────────────────────────────────────
      /**
       * Fetch from server on every shopping list page open.
       * Server is source of truth. Local cache is merged in for items not yet on server.
       * Only blocked if a hydration is already in progress.
       *
       * Bug-fix: captures _clearGen at entry and bails before any final set() if
       * clearAll() fired while we were awaiting — prevents a concurrent hydrate from
       * overwriting a freshly-cleared list.
       */
      hydrate: async () => {
        if (get().isHydrating) return;
        set({ isHydrating: true });
        const genAtStart = get()._clearGen;

        try {
          await writes; // Never read over an edit that is still saving.
          const { items: serverItems } = await apiRequest('/api/shopping-list-v2/') as { items: any[] };

          // Bail if clearAll() fired while we were waiting for the network
          if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }

          // Map and deduplicate server rows (server can have multiple rows per ingredient)
          const rawServer: ShoppingListItem[] = serverItems.map(mapServerItem);
          const dedupedServer = deduplicateServerItems(rawServer);

          // Merge local-only items (no serverId = never been pushed to server)
          const localItems = get().items;
          const merged = [...dedupedServer];
          const localOnly: ShoppingListItem[] = [];

          for (const local of localItems) {
            if (local.serverId) continue; // already on server, skip

            const serverIdx = merged.findIndex(
              s =>
                s.quantityReview === undefined && local.quantityReview === undefined &&
                !s.ingredientMetadata && !local.ingredientMetadata && (s.productKey && local.productKey
                  ? s.productKey === local.productKey
                  : !s.productKey && !local.productKey &&
                    s.normalizedName === local.normalizedName &&
                    (s.unit || '').toLowerCase() === (local.unit || '').toLowerCase()),
            );

            if (serverIdx !== -1) {
              // Same ingredient on server — sum quantities (dedup rule)
              merged[serverIdx] = {
                ...merged[serverIdx],
                quantity: merged[serverIdx].quantity + local.quantity,
              };
            } else {
              localOnly.push(local);
            }
          }

          // Push local-only items to server so other devices can see them
          if (localOnly.length > 0) {
            // Bail if clearAll fired while we were checking local items
            if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }
            try {
              await apiRequest('/api/shopping-list', {
                method: 'POST',
                body: JSON.stringify({
                  items: localOnly.map(shoppingRequestRow),
                  scopeType: 'adhoc',
                  scopeKey: 'cross-device',
                }),
              });

              // Bail if clearAll fired while we were posting
              if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }

              // Re-fetch to get server UUIDs for all items (including just-pushed ones)
              try {
                const { items: refreshed } = await apiRequest('/api/shopping-list-v2/') as { items: any[] };
                if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }
                const all = deduplicateServerItems(refreshed.map(mapServerItem));
                set({ items: all, isHydrating: false });
                return;
              } catch {
                // Re-fetch failed — fall through to merged state
              }
            } catch {
              // Push failed — show merged with local items (no serverIds for those)
            }
            if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }
            set({ items: [...merged, ...localOnly], isHydrating: false });
            return;
          }

          if (get()._clearGen !== genAtStart) { set({ isHydrating: false }); return; }
          set({ items: dedupedServer, isHydrating: false });
        } catch {
          // Fail open — keep local state so the user can still use the list offline
          set({ isHydrating: false });
        }
      },

      // ── MUTATIONS ─────────────────────────────────────────────────────────

      /**
       * Add a single item locally and immediately write to server.
       * If an identical item exists, merge quantities and PATCH the server item.
       */
      addItem: (item) => {
        let created: ShoppingListItem | null = null;
        let merged: [ShoppingListItem, ShoppingListItem] | null = null;
        set((state) => {
          // For manually-entered items (category: "Other"), skip ingredient normalization
          // so that brand names like "Planters cashews" are preserved verbatim and never
          // collapsed into an existing "cashews" entry via deduplication.
          const isManualEntry = item.category === 'Other';
          const rawName = item.name.trim();
          let canonicalName: string, normalizedName: string, normQty: number, normUnit: string, category: IngredientCategory, isPantryStaple: boolean;
          if (isManualEntry) {
            const nu = normalizeUnit(item.quantity, item.unit);
            canonicalName = rawName;
            normalizedName = rawName.toLowerCase();
            normQty = nu.quantity;
            normUnit = nu.unit;
            category = 'Other';
            isPantryStaple = false;
          } else {
            ({ canonicalName, normalizedName, normQty, normUnit, category, isPantryStaple } =
              normalizeForAggregation(item.name, item.quantity, item.unit));
          }

          const metadata = groceryCoachProductMetadata(item.ingredientMetadata, item.name);
          const existingIndex = metadata || item.quantityReview !== undefined
            ? -1 : findMergeable(state.items, normalizedName, normUnit);

          if (existingIndex !== -1) {
            const updated = [...state.items];
            const existing = updated[existingIndex];
            const { quantity: finalQty, unit: finalUnit } = mergeIntoExisting(
              existing.quantity, existing.unit, normQty, normUnit,
            );
            updated[existingIndex] = {
              ...existing,
              quantity: finalQty,
              unit: finalUnit,
              sourceMeals: item.sourceMeals
                ? [...(existing.sourceMeals || []), ...item.sourceMeals]
                : existing.sourceMeals,
              notes: item.notes
                ? `${existing.notes || ''}${existing.notes ? ', ' : ''}${item.notes}`
                : existing.notes,
            };
            merged = [existing, updated[existingIndex]];
            return { items: updated };
          }

          const newEntry: ShoppingListItem = {
            ...item,
            ...(metadata ? { ingredientMetadata: metadata } : {}),
            id: generateId(),
            name: canonicalName,
            normalizedName,
            quantity: normQty,
            unit: normUnit,
            category: item.category || category,
            isPantryStaple,
            isChecked: false,
          };
          created = newEntry;
          return { items: [...state.items, newEntry] };
        });

        // Server sync — assign serverId back so future deletes work
        const createdItem = created as ShoppingListItem | null;
        if (createdItem) create([createdItem]);
        const change = merged as [ShoppingListItem, ShoppingListItem] | null;
        if (change) saveEdit(...change);
      },

      /**
       * Add multiple items locally and immediately write new ones to server.
       * Merged items (quantity updates) trigger a server PATCH.
       */
      addItems: (newItems) => {
        const toPost: ShoppingListItem[] = [];
        const merged = new Map<string, [ShoppingListItem, ShoppingListItem]>();

        set((state) => {
          const updatedItems = [...state.items];

          newItems.forEach((newItem) => {
            const metadata = groceryCoachProductMetadata(newItem.ingredientMetadata, newItem.name);
            const { canonicalName, normalizedName, normQty, normUnit, category, isPantryStaple } =
              normalizeForAggregation(newItem.name,
                newItem.quantityReview !== undefined ? 0 : newItem.quantity || 1, newItem.unit || '');

            const existingIndex = metadata || newItem.quantityReview !== undefined
              ? -1 : findMergeable(updatedItems, normalizedName, normUnit);

            if (existingIndex !== -1) {
              const existing = updatedItems[existingIndex];
              const { quantity: finalQty, unit: finalUnit } = mergeIntoExisting(
                existing.quantity, existing.unit, normQty, normUnit,
              );
              updatedItems[existingIndex] = {
                ...existing,
                quantity: finalQty,
                unit: finalUnit,
                notes: newItem.notes
                  ? `${existing.notes || ''}${existing.notes ? ', ' : ''}${newItem.notes}`
                  : existing.notes,
                sourceMeals: newItem.sourceMeals
                  ? [...(existing.sourceMeals || []), ...newItem.sourceMeals]
                  : existing.sourceMeals,
              };
              if (!toPost.some(i => i.id === existing.id)) {
                merged.set(existing.id, [merged.get(existing.id)?.[0] ?? existing, updatedItems[existingIndex]]);
              } else toPost[toPost.findIndex(i => i.id === existing.id)] = updatedItems[existingIndex];
            } else {
              const newEntry: ShoppingListItem = {
                id: generateId(),
                name: metadata ? newItem.name : canonicalName,
                normalizedName,
                quantity: metadata ? newItem.quantity : normQty,
                unit: metadata ? newItem.unit : normUnit,
                ...(metadata ? { ingredientMetadata: metadata } : {}),
                ...(newItem.quantityReview !== undefined ? { quantityReview: newItem.quantityReview } : {}),
                category: newItem.category || category,
                isPantryStaple,
                isChecked: false,
                notes: newItem.notes,
                sourceMeals: newItem.sourceMeals,
              };
              updatedItems.push(newEntry);
              toPost.push(newEntry);
            }
          });

          return { items: updatedItems };
        });

        // Server sync — assign serverIds back so future deletes work
        if (toPost.length > 0) create(toPost);
        merged.forEach(change => saveEdit(...change));
      },

      /** Optimistic toggle + server PATCH. Rolls back locally if the save fails. */
      toggleItem: (id) => {
        const item = get().items.find(i => i.id === id);
        if (item) get().updateItem(id, { isChecked: !item.isChecked });
      },

      /** Optimistic remove + server DELETE. Re-inserts if the delete fails. */
      removeItem: (id) => {
        const item = get().items.find(i => i.id === id);
        if (!item) return;
        set((state) => ({ items: state.items.filter((i) => i.id !== id) }));
        remove([item]);
      },

      /** Optimistic clear-checked + server DELETE for each checked row. */
      clearChecked: () => {
        const checked = get().items.filter(i => i.isChecked);
        set((state) => ({ items: state.items.filter((i) => !i.isChecked) }));
        remove(checked);
      },

      /**
       * Optimistic clear-all + server DELETE all. Full list restore on failure.
       *
       * Bug-fixes applied:
       * 1. Always fires server DELETE — previously gated on `hadServerItems` which is
       *    false when items were just added and serverPost hasn't resolved yet, so the
       *    server kept items and hydrate brought them back.
       * 2. Bumps _clearGen so any concurrent hydrate() bails before its final set().
       * 3. Adds getAuthHeaders() — the DELETE was the only fetch in this store missing it.
       * 4. Checks res.ok — fetch() only rejects on network error, not 4xx/5xx, so a
       *    silent 401/500 previously left the server list intact while wiping the local
       *    state; now we restore on any non-OK response.
       */
      clearAll: async () => {
        const prevItems = get().items;
        set({ items: [], _clearGen: get()._clearGen + 1 });

        try {
          await apiRequest('/api/shopping-list-v2/', {
            method: 'DELETE',
          });
        } catch {
          set({ items: prevItems });
        }
      },

      updateItem: (id, updates) => {
        const current = get().items.find((item) => item.id === id);
        if (!current) return;
        const resolved = current.quantityReview !== undefined && Number(updates.quantity) > 0;
        const next: ShoppingListItem = {
          ...current, ...updates, id: current.id,
          ...(updates.name !== undefined && updates.name !== current.name
            ? { normalizedName: classifyIngredient(updates.name).normalizedName } : {}),
          ...(resolved ? { quantityReview: undefined } : {}),
        };
        // An empty name or a non-positive amount is never saved over a real one.
        if (!next.name.trim() || (next.quantityReview === undefined && !(next.quantity > 0))) return;
        set((state) => ({ items: state.items.map((item) => item.id === id ? next : item) }));
        saveEdit(current, next);
      },

      replaceItems: (items) => {
        const previous = get().items;
        set({ items });
        const next = new Map(items.map(i => [i.id, i]));
        remove(previous.filter(i => !next.has(i.id)));
        for (const before of previous) {
          const after = next.get(before.id);
          if (after) saveEdit(before, after);
        }
      },

      getGroupedByCategory: () => {
        const items = get().items;
        const grouped: Record<IngredientCategory, ShoppingListItem[]> = {
          Produce: [],
          Meat: [],
          'Plant Proteins': [],
          'Dairy & Eggs': [],
          'Grains & Packaged': [],
          Pantry: [],
          Frozen: [],
          Bakery: [],
          Other: []
        };

        items.forEach(item => {
          const category = item.category || 'Other';
          if (grouped[category]) {
            grouped[category].push(item);
          } else {
            grouped.Other.push(item);
          }
        });

        return grouped;
      },

      getFilteredItems: (excludePantryStaples: boolean) => {
        const items = get().items;
        if (!excludePantryStaples) return items;
        return items.filter(item => !item.isPantryStaple);
      }
    };
    },
    {
      name: 'shopping-list-storage',
      version: 4,
      // Only persist items — isHydrating is ephemeral session state
      partialize: (state) => ({ items: state.items }), // _clearGen is intentionally excluded — it's a session-only counter
      migrate: (persistedState: any, version: number) => {
        if (version < 2) {
          const oldItems = persistedState?.items || [];
          const migratedItems = oldItems.map((item: any) => {
            const classified = classifyIngredient(item.name || '');
            return {
              ...item,
              id: item.id || generateId(),
              normalizedName: classified.normalizedName,
              category: item.category || classified.category,
              isPantryStaple: classified.isPantryStaple,
              isChecked: item.isChecked || false
            };
          });
          return { ...persistedState, items: migratedItems };
        }
        if (version < 3) {
          const oldItems = persistedState?.items || [];
          const migratedItems = oldItems.map((item: any) => ({
            ...item,
            category: item.category === 'Dairy' ? 'Dairy & Eggs' : item.category
          }));
          return { ...persistedState, items: migratedItems };
        }
        if (version < 4) {
          const plantProteinNames = ['tofu', 'tempeh', 'seitan', 'edamame', 'nutritional yeast', 'nooch', 'tvp', 'jackfruit'];
          const oldItems = persistedState?.items || [];
          const migratedItems = oldItems.map((item: any) => {
            const n = (item.name || '').toLowerCase();
            const isPlant = plantProteinNames.some(p => n.includes(p));
            return {
              ...item,
              category: isPlant ? 'Plant Proteins' : item.category
            };
          });
          return { ...persistedState, items: migratedItems };
        }
        return persistedState as ShoppingListStore;
      }
    }
  )
);
