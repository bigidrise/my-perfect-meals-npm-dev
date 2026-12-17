/**
 * Bounded classification vocabulary derived from Open Food Facts, not a product
 * or medical database. Contains data from Open Food Facts, available under ODbL
 * 1.0: https://opendatacommons.org/licenses/odbl/1.0/
 * Source: https://github.com/openfoodfacts/openfoodfacts-server/blob/main/taxonomies/food/categories.txt
 * Verified 2026-11-30 (oils verified 2026-12-17 against Open Food Facts categories.txt).
 * This attributable subset and its adaptations remain available under ODbL.
 * No runtime taxonomy download. Tags classify food, never medical suitability.
 */
export const CATALOG_FOOD_CATEGORIES = [
  { tag: "en:peanut-butters", search: "peanut butter", aliases: ["peanut butters", "peanut paste", "peanut creme", "mantecas de cacahuete", "cremas de cacahuete", "crema de maní", "pasta de maní", "mantequilla de maní"] },
  { tag: "en:honeys", search: "honey", aliases: ["honeys", "mieles", "miel"] },
  { tag: "en:olive-oils", search: "olive oil", aliases: ["olive oils", "aceites de oliva", "aceite de oliva"] },
  { tag: "en:avocado-oils", search: "avocado oil", aliases: ["avocado oils", "aceites de aguacate", "aceite de aguacate"] },
  { tag: "en:coconut-oils", search: "coconut oil", aliases: ["coconut oils", "aceites de coco", "aceite de coco"] },
  { tag: "en:sesame-oils", search: "sesame oil", aliases: ["sesame oils", "aceites de sésamo", "aceite de sésamo", "aceite de ajonjolí"] },
  { tag: "en:sunflower-oils", search: "sunflower oil", aliases: ["sunflower oils", "aceites de girasol", "aceite de girasol"] },
  { tag: "en:canola-oils", search: "canola oil", aliases: ["canola oils", "aceites de canola", "aceite de canola"] },
  { tag: "en:salad-dressings", search: "salad dressing", aliases: ["salad dressings", "dressings", "salad sauce", "aderezos para ensaladas", "aliño"] },
  { tag: "en:yogurts", search: "yogurt", aliases: ["yogurts", "yoghourts", "yoghurts", "yogourts", "jogurts", "yogures", "yogur"] },
  { tag: "en:pasta-sauces", search: "pasta sauce", aliases: ["pasta sauces", "salsas para pastas", "salsas para pasta"] },
  { tag: "en:orange-juices", search: "orange juice", aliases: ["orange juices", "zumos de naranja", "zumos de naranjas", "zumo de naranja", "jugo de naranja"] },
] as const;
export const normalizeCatalogFoodText = (value: string) => value.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Longest specific phrase wins; "honey peanut butter" is still peanut butter.
 * This is category search vocabulary only, never proof of commercial identity. */
export function catalogFoodCategory(value: string) {
  const text = ` ${normalizeCatalogFoodText(value)} `;
  return CATALOG_FOOD_CATEGORIES.flatMap(category =>
    [category.search, ...category.aliases].flatMap(alias =>
      text.includes(` ${normalizeCatalogFoodText(alias)} `) ? [{ category, length: alias.length }] : []))
    .sort((a, b) => b.length - a.length)[0]?.category;
}

export function catalogCategorySearchVocabulary(value: string): string {
  let text = value;
  const replacements = CATALOG_FOOD_CATEGORIES.flatMap(c =>
    c.aliases.map(alias => ({ alias: normalizeCatalogFoodText(alias), search: c.search })))
    .sort((a, b) => b.alias.length - a.alias.length);
  text = normalizeCatalogFoodText(text);
  for (const { alias, search } of replacements)
    text = text.replace(new RegExp(`\\b${alias}\\b`, "g"), search);
  return text;
}

/** A broad category (meals, beverages, spreads, etc.) is never equivalence. */
export function exactCatalogCategoryTag(category: { tag: string }, tags: string | undefined) {
  return !!tags?.split(/,\s*|\s+/).includes(category.tag);
}

export type ProductCategoryNutrientKind =
  | "cooking_oil"
  | "broth_soup"
  | "sauce_condiment"
  | "nut_butter"
  | "sweetener_juice"
  | "dairy"
  | "grain_legume"
  | "general";

export type ProductSummaryNutrientKey =
  | "monounsaturated_fat"
  | "saturated_fat"
  | "polyunsaturated_fat"
  | "fat"
  | "sodium"
  | "protein"
  | "carbs"
  | "fiber"
  | "added_sugars"
  | "total_sugars"
  | "calories";

const CATEGORY_NUTRIENT_ORDER: Record<ProductCategoryNutrientKind, readonly ProductSummaryNutrientKey[]> = {
  cooking_oil: ["monounsaturated_fat", "saturated_fat", "polyunsaturated_fat", "fat", "calories"],
  broth_soup: ["sodium", "protein", "calories", "carbs", "fat"],
  sauce_condiment: ["sodium", "added_sugars", "total_sugars", "saturated_fat", "fat", "carbs", "fiber"],
  nut_butter: ["protein", "fat", "saturated_fat", "added_sugars", "fiber", "sodium", "carbs"],
  sweetener_juice: ["total_sugars", "added_sugars", "carbs", "calories"],
  dairy: ["protein", "saturated_fat", "fat", "total_sugars", "added_sugars", "carbs", "sodium"],
  grain_legume: ["fiber", "carbs", "protein", "sodium", "added_sugars"],
  general: ["protein", "carbs", "fat", "fiber", "sodium", "saturated_fat", "total_sugars", "calories"],
};

/**
 * Deterministic presentation profile selecting meaningful nutrients by product
 * category (reusing Open Food Facts tags and product names). Never alters
 * eligibility, safety screening, or underlying source values.
 */
export function productCategoryNutrientProfile(
  category?: string | null,
  productName?: string | null,
): { kind: ProductCategoryNutrientKind; nutrients: readonly ProductSummaryNutrientKey[] } {
  const tags = (category ?? "").toLowerCase();
  const name = normalizeCatalogFoodText(productName ?? "");

  if (
    /\ben:(?:vegetable-oils|avocado-oils|olive-oils|coconut-oils|sesame-oils|sunflower-oils|canola-oils|cooking-oils|vegetable-fats|fats|ghee|butters?)\b/.test(tags) ||
    /\b(?:avocado|olive|coconut|sesame|sunflower|canola|vegetable|grapeseed|safflower|peanut|walnut|flaxseed|almond|corn|soybean|cooking|frying|salad)\s+oil\b|\bghee\b|\bshortening\b|\btallow\b|\blard\b/.test(name) ||
    /\baceite\b/.test(name)
  ) {
    return { kind: "cooking_oil", nutrients: CATEGORY_NUTRIENT_ORDER.cooking_oil };
  }
  if (
    /\ben:(?:broths?|stocks?|bouillons?|soups?)\b/.test(tags) ||
    /\b(?:broth|stock|bouillon|consomme|soup|caldo|sopa)\b/.test(name)
  ) {
    return { kind: "broth_soup", nutrients: CATEGORY_NUTRIENT_ORDER.broth_soup };
  }
  if (
    /\ben:(?:pasta-sauces|salad-dressings|sauces|condiments|tomato-sauces|dressings|salsas|ketchups|mustards|vinegars|mayonnaises)\b/.test(tags) ||
    /\b(?:sauce|marinara|dressing|vinaigrette|salsa|ketchup|mustard|vinegar|marinade|glaze|teriyaki|tamari|mayonnaise|mayo|aderezo|salsa)\b/.test(name)
  ) {
    return { kind: "sauce_condiment", nutrients: CATEGORY_NUTRIENT_ORDER.sauce_condiment };
  }
  if (
    /\ben:(?:peanut-butters|nut-butters|seed-butters)\b/.test(tags) ||
    /\b(?:peanut|almond|cashew|sunflower|hazelnut|pistachio|walnut|nut|seed)\s+butter\b|\btahini\b|\b(?:crema|mantequilla|pasta)\s+de\s+(?:mani|cacahuate|cacahuete|almendra)\b/.test(name)
  ) {
    return { kind: "nut_butter", nutrients: CATEGORY_NUTRIENT_ORDER.nut_butter };
  }
  if (
    /\ben:(?:honeys|orange-juices|fruit-juices|juices|sweeteners|syrups)\b/.test(tags) ||
    /\b(?:honey|syrup|agave|molasses|juice|nectar|miel|jugo|zumo)\b/.test(name)
  ) {
    return { kind: "sweetener_juice", nutrients: CATEGORY_NUTRIENT_ORDER.sweetener_juice };
  }
  if (
    /\ben:(?:yogurts|cheeses|milks|dairies|fermented-milk-products|cottage-cheeses|ricotta)\b/.test(tags) ||
    /\b(?:yogurt|yogur|cheese|queso|milk|leche|ricotta|kefir|cottage|mozzarella|cheddar|parmesan|feta|cream)\b/.test(name)
  ) {
    return { kind: "dairy", nutrients: CATEGORY_NUTRIENT_ORDER.dairy };
  }
  if (
    /\ben:(?:breads|pastas|cereals|legumes|beans|rices|oats|tortillas|crackers)\b/.test(tags) ||
    /\b(?:bread|pasta|spaghetti|noodles|rice|oats|oatmeal|quinoa|tortilla|beans|lentils|chickpeas|cereal|crackers|granola|flour|pan|arroz|avena|frijoles)\b/.test(name)
  ) {
    return { kind: "grain_legume", nutrients: CATEGORY_NUTRIENT_ORDER.grain_legume };
  }
  return { kind: "general", nutrients: CATEGORY_NUTRIENT_ORDER.general };
}

/**
 * Filter out non-meaningful zero measurements so e.g. 0 g protein on cooking oil
 * is never surfaced as relevant to a "higher protein" priority.
 */
export function isTrivialNutrientForCategory(
  kind: ProductCategoryNutrientKind,
  nutrient: string,
  value: number,
  direction?: "lower" | "higher",
): boolean {
  if (direction === "higher" && value <= 0) return true;
  if (kind === "cooking_oil" && (nutrient === "protein" || nutrient === "carbs" || nutrient === "fiber") && value <= 0) {
    return true;
  }
  return false;
}
