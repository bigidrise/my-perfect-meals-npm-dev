import { formatProductNutrientDisplay } from "./productNutrientDisplay";

/** Display-only nutrient rounding; source values remain unchanged. */
export function formatCatalogNutrient(raw: string, locale = "en"): string {
  if (!raw.trim()) return raw;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return raw;
  return formatProductNutrientDisplay(value, locale);
}

/**
 * Translate only the application's catalog wrapper/known nutrient labels.
 * Product names, declarations, numeric strings and record evidence stay intact.
 * null means this is not owned catalog copy; existing generic rendering applies.
 */
export function shoppingCatalogPresentation(source: string, t: (key: string) => string, locale = "en"): string | null {
  if (
    source === "Retailer availability is not verified. Search for this exact brand and product." ||
    source === "Product details not fully verified."
  ) return t(source);
  const wrapper = source.match(/^Catalog (ingredient declaration|nutrition) \((usda_branded|open_food_facts|USDA|USDA Branded|USDA FoodData Central|Open Food Facts)\): ([\s\S]*)$/);
  if (!wrapper) return null;
  let evidence = wrapper[3];
  if (wrapper[1] === "nutrition") {
    const nutrient = evidence.match(/^(.+): ([-+\d.eE]+) (g|mg|kcal) per (100g|100ml) \((USDA exact record|USDA record|OFF record)\)$/);
    if (nutrient) {
      const names: Record<string, string> = {
        "Energy": "Energy", "energy-kcal": "Energy", "energy-kcal_100g": "Energy", "Protein": "Protein",
        "proteins": "Protein", "proteins_100g": "Protein", "Total lipid (fat)": "Total fat", "fat": "Total fat", "fat_100g": "Total fat",
        "Carbohydrate, by difference": "Carbohydrate, by difference", "carbohydrates": "Carbohydrates", "carbohydrates_100g": "Carbohydrates",
        "Sodium, Na": "Sodium", "sodium": "Sodium", "sodium_100g": "Sodium",
        "Fiber, total dietary": "Fiber",
        "Dietary fiber": "Fiber", "Fiber": "Fiber",
        "fiber": "Fiber", "fiber_100g": "Fiber",
        "Sugars, total including NLEA": "Total sugar",
        "Sugars, total": "Total sugar",
        "Total sugars": "Total sugar", "Sugars": "Total sugar",
        "sugars": "Total sugar", "sugars_100g": "Total sugar",
        "Sugars, added": "Added sugar",
        "added-sugars": "Added sugar",
        "added-sugars_100g": "Added sugar",
        "Fatty acids, total saturated": "Saturated fat",
        "Saturated fat": "Saturated fat",
        "saturated-fat": "Saturated fat",
        "saturated-fat_100g": "Saturated fat",

      };
      // Only recognized application-owned renderings receive translated labels.
      if (names[nutrient[1]]) evidence = `${t(names[nutrient[1]])}: ${formatCatalogNutrient(nutrient[2], locale)} ${nutrient[3]} ${t("per")} ${nutrient[4]} (${t(nutrient[5])})`;
    }
  }
  return `${t(wrapper[1] === "nutrition" ? "Catalog nutrition" : "Catalog ingredient declaration")} (${wrapper[2]}): ${evidence}`;
}

/** Normalize uppercase catalog titles for display only. */
export function formatCatalogProductName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(
    /(^|[\s-])([a-z])/g,
    (_match, separator: string, letter: string) => `${separator}${letter.toUpperCase()}`
  );
}

/** Sentence punctuation is not part of an explicitly generic shopping name.
 * Callers must not apply this to commercial product identities or declarations.
 */
export function genericShoppingActionName(name: string, categoryGuidance = false): string {
  return categoryGuidance ? name.trim().replace(/[.!?;:]+$/u, "").trim() : name;
}
