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
