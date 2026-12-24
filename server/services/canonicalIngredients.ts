/**
 * One ingredient identity table for English and Spanish names.
 * Compositions are a snapshot of the matching USDA FoodData Central records
 * (scripts/nutrition/build-usda-snapshot.py); reading them makes no API call.
 */
import catalog from "../data/canonicalIngredients.json";
import snapshot from "../data/usdaIngredientSnapshot.json";
import type { IngredientComposition } from "./productDiscovery/usdaIngredientAdapter";

export interface CanonicalIngredient {
  id: string;
  usda: string;
  carbSource: IngredientComposition["carbSource"];
  portionForm?: string;
  en: string[];
  es: string[];
}

export const CANONICAL_INGREDIENTS = catalog as CanonicalIngredient[];

export const normalizeIngredientName = (value: string) => value
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

const byName = new Map<string, CanonicalIngredient>();
for (const entry of CANONICAL_INGREDIENTS) {
  for (const name of [...entry.en, ...entry.es]) byName.set(normalizeIngredientName(name), entry);
}

// Preparation words that do not change which food is weighed.
const NEUTRAL = /^(?:raw|fresh|crud[oa]s?|fresc[oa]s?)\s+|\s+(?:raw|fresh|crud[oa]s?|fresc[oa]s?|chopped|diced|minced|sliced|picad[oa]s?|troceado|en cubos|en rodajas)$/;
// States whose composition differs: match only an identity that names them.
const ALTERED = /\b(cooked|boiled|roasted|fried|grilled|baked|canned|cocid[oa]s?|hervid[oa]s?|asad[oa]s?|frit[oa]s?|rostizad[oa]s?|enlatad[oa]s?|en lata)\b/;

export function canonicalIngredient(row: { name?: unknown; notes?: unknown; preparationNote?: unknown } | string): CanonicalIngredient | null {
  const value = typeof row === "string" ? { name: row } : row;
  let name = normalizeIngredientName(
    String(value?.name ?? "").replace(/\(\s*(?:raw|crud[oa]s?)[^)]*\)/gi, ""));
  let found = byName.get(name);
  while (!found && NEUTRAL.test(name)) {
    name = name.replace(NEUTRAL, "").trim();
    found = byName.get(name);
  }
  if (!found) return null;
  const described = normalizeIngredientName(`${value.notes ?? ""} ${value.preparationNote ?? ""}`);
  if (ALTERED.test(described) && !ALTERED.test(name)) return null;
  return found;
}

export function canonicalComposition(entry: CanonicalIngredient): IngredientComposition | null {
  const record = (snapshot as Record<string, any>)[entry.usda];
  if (!record) return null;
  return {
    fdcId: record.fdcId, description: entry.usda, dataType: record.dataType,
    retrievedAt: record.retrievedAt, macrosPer100g: record.macrosPer100g,
    portions: record.portions, carbSource: entry.carbSource, portionForm: entry.portionForm,
  };
}
