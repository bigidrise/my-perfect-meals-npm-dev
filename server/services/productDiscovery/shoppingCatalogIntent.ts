import { catalogSearchVocabulary, practicalSelectionEnabled } from "./practicalProductSelection";
import { CATALOG_FOOD_CATEGORIES, catalogFoodCategory, exactCatalogCategoryTag } from "../../../shared/catalogFoodCategories";

const normalizeCatalogText = (text: string) => text.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const normalizeCatalogCategory = (text: string) => normalizeCatalogText(text)
  .replace(/\b(?:plant|vegetable) based foods and beverages\b/g, " ")
  .replace(/\s+/g, " ").trim();

/** Negative category evidence only; never establishes eligibility. */
export function shoppingCatalogCategoryContradicts(
  query: string, sourceCategory?: string,
): boolean {
  const requested = normalizeCatalogText(
    practicalSelectionEnabled() ? catalogSearchVocabulary(query) : query,
  );
  const category = normalizeCatalogCategory(sourceCategory ?? "");
  // Category evidence can contradict an apparently exact short catalog title.
  // These are general culinary roles, not product/brand-specific exclusions.
  const roles = [
    { source: /popcorn|snacks|candy|confection|chocolate|cookies|crackers|ice.creams|frozen desserts/, request: /\b(popcorn|snack|snacks|candy|chocolate|cookies?|crackers?|ice cream|dessert)\b/ },
    { source: /sushi|deli salads|cold cuts|pepperoni|salami|sausages|entrees|prepared meals/, request: /\b(sushi|roll|salad|deli|pate|salami|salame|sausage|entree|sandwich|meal|spaghetti)\b/ },
    { source: /beverages|drinks/, request: /\b(water|juice|milk|coffee|tea|drink|beverage|soda)\b/ },
    { source: /bakery|baked goods|cakes|loaves/, request: /\b(bread|loaf|cake|bakery|muffin)\b/ },
  ];

  return roles.some(role =>
    role.source.test(category) && !role.request.test(requested));
}

/** Retrieval ordering only, not a culinary or safety verdict. */
export function shoppingCatalogDirectTitleMatch(
  query: string, product: { name: string; brand?: string },
): boolean {
  const requested = normalizeCatalogText(
    practicalSelectionEnabled() ? catalogSearchVocabulary(query) : query,
  );
  const brand = normalizeCatalogText(product.brand ?? "");
  const stripBrand = (text: string) =>
    brand && text.startsWith(`${brand} `)
      ? text.slice(brand.length).trim() : text;
  const identity = (text: string) =>
    stripBrand(text).replace(/^canned /, "").trim();
  return identity(requested) === identity(normalizeCatalogText(product.name));
}

/** Conservative culinary identity, not a personal safety or nutrition verdict. */
export function shoppingCatalogPreservesIntent(
  query: string, product: { name: string; brand?: string; variant?: string; category?: string },
): boolean {
  const normalize = (text: string) => text.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = (text: string) => normalize(text).replace(/\byoghurt\b/g, "yogurt")
    .replace(/\brolled oats\b|\boatmeal\b/g, "oats").replace(/\bmarinara\b/g, "tomato sauce");
  const queryName = aliases(practicalSelectionEnabled() ? catalogSearchVocabulary(query) : query);
  const named = aliases(product.name);
  const brand = aliases(product.brand ?? "");
  // A specific brand is identity, not an extra food ingredient. Remove only
  // this record's exact brand prefix on both sides; another brand still fails.
  const requested = brand && queryName.startsWith(`${brand} `)
    ? queryName.slice(brand.length).trim() : queryName;
  const name = brand && named.startsWith(`${brand} `) ? named.slice(brand.length).trim() : named;
  if (!requested || !name) return false;
  // A broad taxonomy parent is not evidence of a beverage.
  // Preserve specific category tags and all other identity checks.
  const category = normalize(product.category ?? "")
    .replace(/\b(?:plant|vegetable) based foods and beverages\b/g, " ")
    .replace(/\s+/g, " ").trim();
  if (/\bcanned\b/.test(requested) &&
      ((/frozen|fresh|raw/.test(category) && !/canned|shelf stable/.test(category)) ||
        (!/canned|shelf stable/.test(category) && !/\bcanned\b|\bin (?:water|brine|olive oil|sunflower oil)\b/.test(name)))) return false;
  if (shoppingCatalogCategoryContradicts(requested, product.category)) return false;
  if (practicalSelectionEnabled()) {
    const role = catalogFoodCategory(requested);
    const candidateRole = catalogFoodCategory(name);
    if (role && requested === role.search && CATALOG_FOOD_CATEGORIES.some(other =>
      other.tag !== role.tag && exactCatalogCategoryTag(other, product.category))) return false;
    // Only an unqualified category request may use a standardized exact leaf.
    // Brand/variant queries retain the existing conservative word checks.
    if (role && requested === role.search && exactCatalogCategoryTag(role, product.category)) {
      const contradictoryRole = candidateRole && candidateRole.tag !== role.tag;
      const compound = /\b(?:cookie|cookies|candy|cereal|bar|bars|mayonnaise|mayo|spray|popcorn|ice cream)\b/.test(name);
      const singleOils = ["olive oil", "avocado oil", "coconut oil", "sesame oil", "sunflower oil", "canola oil"];
      const conflictingOil = singleOils.includes(role.search) && (
        /\bblend\b/.test(name) ||
        ["olive", "avocado", "coconut", "sesame", "sunflower", "canola", "soybean", "corn", "peanut", "vegetable"]
          .some(other => `${other} oil` !== role.search && new RegExp(`\\b${other}\\b`).test(name))
      );
      if (contradictoryRole || compound || conflictingOil ||
          (role.search === "orange juice" && /\b(?:drink|beverage|cocktail|soda|lemonade)\b/.test(name))) return false;
      return true;
    }
    if (role && requested === role.search && candidateRole && candidateRole.tag !== role.tag) return false;
  }
  if (practicalSelectionEnabled()) {
    if (/\b(?:loaf|cake|muffin|bar|cookie|biscuit)\b/.test(name) &&
        !/\b(?:loaf|cake|muffin|bar|cookie|biscuit)\b/.test(requested)) return false;
    // Culinary aliases establish relevance only, never safety or eligibility.
    // Recognize commercial pasta naming without accepting prepared lasagna.
    if (/^(?:lasagna|lasagne)(?: (?:noodles?|pasta|sheets?))?$/.test(requested)) {
      const pastaName = name;
      if (/\b(?:prepared meals?|entrees?|ready meals?|frozen meals?|deli)\b/.test(category) ||
          /\b(?:meat|beef|chicken|sausage|cheese|ricotta|sauce|dinner|entree|meal|prepared|stuffed|frozen)\b/.test(pastaName)) return false;
      return /\b(?:lasagna|lasagne)\b/.test(pastaName) &&
        pastaName.split(" ").every(word =>
          /^(?:lasagna|lasagne|noodle|noodles|pasta|sheet|sheets|product|egg|semolina|durum|wheat|whole|grain|oven|ready|no|boil|traditional|classic|organic|gluten|free|dry|dried|enriched|original|italian|oz|ounce|ounces|g|kg|lb|lbs|pack|\d+)$/.test(word));
    }
    const families: Record<string, RegExp> = {
      "salad dressing": /\b(?:dressing|vinaigrette)\b/,
      "yogurt": /\byogurt\b/,
      "cheese": /\b(?:cheese|cheddar|mozzarella|parmesan|feta|gouda|ricotta)\b/,
      "pasta sauce": /\b(?:pasta sauce|marinara|tomato sauce)\b/,
      "spaghetti meatballs": /\bspaghetti (?:(?:and|with) )?meatballs\b/,
      "orange juice": /\borange juice\b/,
    };
    if (requested === "spaghetti meatballs" && /\b(?:sauce|dry|frozen)\b/.test(name)) return false;
    if (requested === "orange juice" && /\b(?:drink|beverage|cocktail|soda|lemonade)\b/.test(name)) return false;
    const family = families[requested.replace(/^canned /, "")];
    if (family) return family.test(name);
  }
  const packaging = new Set(["canned", "packaged", "brand", "branded"]);
  const terms = requested.split(" ").filter(term => !packaging.has(term));
  const identity = new Set(name.split(" "));
  if (!terms.length || !terms.every(term => identity.has(term))) return false;
  // Requiring all query words is necessary but not sufficient: another food
  // noun changes the principal ingredient/culinary use. Unknown additions fail
  // closed rather than being accepted merely because the title contains it.
  const descriptors = new Set([
    ...requested.split(" "), "organic", "natural", "naturally", "all", "pure", "premium", "gourmet",
    "certified", "kosher", "non", "gmo", "fresh", "freshly", "ground", "whole",
    "fine", "finely", "coarse", "coarsely", "cracked", "chopped", "diced", "sliced",
    "frozen", "dried", "dry", "regular", "original", "plain", "smooth", "creamy",
    "thick", "style", "strained", "light", "nonfat", "lowfat", "extra", "virgin",
    "refined", "unrefined", "filtered", "unfiltered", "cold", "pressed", "expeller",
    "toasted", "cooking", "culinary", "quick", "instant", "old",
    "fashioned", "steel", "cut", "grinder", "refill", "oz", "ounce", "ounces",
    "fl", "fluid", "ml", "l", "liter", "liters",
    "g", "gram", "grams", "kg", "lb", "lbs", "pack", "count", "bottle", "jar", "tin", "pouch", "bag", "box", "canned",
    "unsweetened", "sweetened", "unsalted", "salted", "crunchy", "chunky",
  ]);
  if (/\byogurt\b/.test(requested)) ["milk", "fat", "free", "percent"].forEach(t => descriptors.add(t));
  // Packing medium is allowed for a canned ingredient, never a sauce or meal.
  if (/\bcanned\b/.test(requested)) ["in", "water", "brine", "spring", "olive", "sunflower", "oil", "chunk", "solid", "white", "light", "albacore", "skipjack", "yellowfin"].forEach(t => descriptors.add(t));
  // Recognized packing and preparation descriptions do not change
  // the principal identity of a category-supported canned ingredient.
  let identityName = name;
  if (/\bcanned\b/.test(requested) &&
      /\b(?:canned|shelf stable)\b/.test(category)) {
    if (/\bcrushed tomatoes\b/.test(requested) &&
        /\bcrushed tomatoes\b/.test(name) &&
        /\btomatoes\b/.test(category)) {
      identityName = identityName
        .replace(/\bin (?:tomato )?puree\b/g, " ")
        .replace(/\bitalian\b/g, " ");
    }
  }
  return identityName.trim().split(/\s+/).every(word =>
    descriptors.has(word) || /^\d+$/.test(word));
}
