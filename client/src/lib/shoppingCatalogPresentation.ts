/**
 * Translate only the application's catalog wrapper/known nutrient labels.
 * Product names, declarations, numeric strings and record evidence stay intact.
 * null means this is not owned catalog copy; existing generic rendering applies.
 */
export function shoppingCatalogPresentation(source: string, t: (key: string) => string): string | null {
  if (source === "Retailer availability is not verified. Search for this exact brand and product.") return t(source);
  const wrapper = source.match(/^Catalog (ingredient declaration|nutrition) \((usda_branded|open_food_facts)\): ([\s\S]*)$/);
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
      };
      // Only recognized application-owned renderings receive translated labels.
      if (names[nutrient[1]]) evidence = `${t(names[nutrient[1]])}: ${nutrient[2]} ${nutrient[3]} ${t("per")} ${nutrient[4]} (${t(nutrient[5])})`;
    }
  }
  return `${t(wrapper[1] === "nutrition" ? "Catalog nutrition" : "Catalog ingredient declaration")} (${wrapper[2]}): ${evidence}`;
}
