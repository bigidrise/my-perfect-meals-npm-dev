const ALLERGEN_LABEL_KEYS = new Map<string, string>([
  ["shellfish", "shellfish"],
  ["fish", "fish"],
  ["dairy", "dairy"],
  ["milk", "milk"],
  ["lactose intolerance", "lactoseIntolerance"],
  ["lactose_intolerance", "lactoseIntolerance"],
  ["lactose", "lactose"],
  ["eggs", "eggs"],
  ["egg", "egg"],
  ["peanuts", "peanuts"],
  ["peanut", "peanut"],
  ["tree nuts", "treeNuts"],
  ["nuts", "nuts"],
  ["soy", "soy"],
  ["soybeans", "soy"],
  ["gluten", "gluten"],
  ["wheat", "wheat"],
  ["wheat/gluten", "wheatGluten"],
  ["sesame", "sesame"],
  ["mustard", "mustard"],
  ["celery", "celery"],
  ["sulfites", "sulfites"],
  ["corn", "corn"],
  ["nightshades", "nightshades"],
  ["alpha-gal", "alphaGal"],
  ["alpha gal", "alphaGal"],
  ["alpha-gal syndrome", "alphaGalSyndrome"],
  ["alpha gal syndrome", "alphaGalSyndrome"],
  ["garlic", "garlic"],
  ["onions", "onions"],
  ["artificial sweeteners", "artificialSweeteners"],
]);

const DIET_LABEL_KEYS = new Set([
  "keto",
  "carnivore",
  "mediterranean",
  "paleo",
  "vegan",
  "vegetarian",
  "pescatarian",
  "kosher",
  "halal",
]);

export function getSafetyAllergenKey(allergen: string): string | undefined {
  return ALLERGEN_LABEL_KEYS.get(allergen.trim().toLowerCase());
}

export function getSafetyDietKey(diet: string): string | undefined {
  const normalized = diet.trim().toLowerCase();
  return DIET_LABEL_KEYS.has(normalized) ? normalized : undefined;
}
