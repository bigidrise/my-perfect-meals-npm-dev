import { parseMeasurementNumber } from "./units";
import { ingredientMeasurementUnit } from "./ingredientMeasurementUnits";
export { ingredientMeasurementUnit } from "./ingredientMeasurementUnits";


/** Literal measurement aliases only. This is not safety or nutrition clearance. */
export function ingredientMeasurementName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\bclaras? de huevo\b/g, "egg whites")
    .replace(/\byemas? de huevo\b/g, "egg yolks")
    .replace(/\bhuevos?\b/g, "eggs")
    .replace(/\b(grandes?|grande)\b/g, "large")
    .replace(/\bmedian[oa]s?\b/g, "medium")
    .replace(/\bpequen[oa]s?\b/g, "small")
    .replace(/\b(liquidas?|liquidos?)\b/g, "liquid")
    .replace(/\ben polvo\b/g, "powdered")
    .replace(/\b(sustituto|reemplazo) de\b/g, "substitute")
    .trim();
}

export function freshEggPart(name: string): "whole" | "white" | "yolk" | null {
  const text = ingredientMeasurementName(name);
  if (!/\beggs?\b/.test(text) ||
      /\b(noodles?|eggplant|powder|powdered|dried|substitute|replacer|mix)\b/.test(text)) return null;
  return /\bwhites?\b/.test(text) ? "white" : /\byolks?\b/.test(text) ? "yolk" : "whole";
}

export const EGG_COUNT_UNITS = new Set([
  "egg", "eggs", "whole", "large", "medium", "small", "jumbo", "extra-large", "xl",
  "each", "count", "piece", "pieces", "white", "whites", "yolk", "yolks",
]);

export function hasEggSize(name: string, unit = ""): boolean {
  return /\b(large|medium|small|jumbo|extra[- ]large|xl)\b/.test(ingredientMeasurementName(name)) ||
    /^(large|medium|small|jumbo|extra-large|xl)$/.test(ingredientMeasurementUnit(unit));
}

/** Approximate fresh edible portion, for the existing plausibility/sanity gates only. */
export function approximateEggGrams(name: string, quantity: string, rawUnit: string): number | null {
  const part = freshEggPart(name);
  const amount = parseMeasurementNumber(quantity);
  if (!part || amount === null || amount <= 0) return null;
  const unit = ingredientMeasurementUnit(rawUnit);
  if (EGG_COUNT_UNITS.has(unit)) {
    const text = `${ingredientMeasurementName(name)} ${unit}`;
    const large = part === "white" ? 33 : part === "yolk" ? 17 : 50;
    const scale = /\bjumbo\b/.test(text) ? 63 / 50
      : /\b(extra[- ]large|xl)\b/.test(text) ? 56 / 50
      : /\bmedium\b/.test(text) ? 44 / 50 : /\bsmall\b/.test(text) ? 38 / 50 : 1;
    return amount * large * scale;
  }
  const grams: Record<string, number> = {
    g: 1, kg: 1000, oz: 28.3495, lb: 453.592,
    ml: 1, cup: 240, tbsp: 15, tsp: 5, "fl oz": 29.5735,
  };
  return Object.prototype.hasOwnProperty.call(grams, unit) ? amount * grams[unit] : null;
}


// Shared supplement identification for measurement handling only.
const PROTEIN_POWDER_PATTERN = /\b(protein\s+powder|whey\s+protein|casein\s+protein|plant[- ]based\s+protein|vegan\s+protein|pea\s+protein|soy\s+protein|rice\s+protein|collagen\s+powder|collagen\s+peptides|pre[- ]workout|creatine|bcaa|mass\s+gainer|weight\s+gainer|supplement\s+powder|protein\s+shake\s+powder|prote[ií]na\s+en\s+polvo|prote[ií]na\s+de\s+suero|creatina|pre[- ]?entrenamiento|col[aá]geno\s+en\s+polvo|p[eé]ptidos\s+de\s+col[aá]geno|suplemento\s+en\s+polvo)\b/i;

export function isProteinPowder(name: string): boolean {
  return PROTEIN_POWDER_PATTERN.test(name);
}


/**
 * Approximate count-based culinary measurements for plausibility checks.
 * Exact ingredient identity is required. This is not clinical clearance
 * or a verified nutrient-composition calculation.
 */
export function approximateWholeIngredientGrams(
  name: string,
  quantity: string | number,
  rawUnit: string,
): number | null {
  const amount = parseMeasurementNumber(quantity);
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;

  const unit = ingredientMeasurementUnit(rawUnit);
  const text = ingredientMeasurementName(name);

  const sizes = Array.from(new Set(
    `${text} ${unit}`.match(/\b(small|medium|large)\b/g) ?? []
  ));
  if (sizes.length > 1) return null;

  const size = sizes[0] ?? "medium";
  const identity = text
    .replace(/\b(small|medium|large|whole|entero|entera|enteros|enteras|fresh|fresco|fresca|raw|crudo|cruda|crudos|crudas|ripe|maduro|madura|organic|organico|organica)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const produce: ReadonlyArray<{
    pattern: RegExp;
    grams: readonly [number, number, number];
  }> = [
    { pattern: /^(eggplants?|aubergines?|berenjenas?)$/, grams: [200, 350, 550] },
    { pattern: /^(?:(?:red|yellow|white|sweet|purple|vidalia|spanish) )?onions?$|^cebollas?(?: (?:rojas?|blancas?|amarillas?|moradas?|dulces?))?$/, grams: [70, 110, 150] },
    { pattern: /^(?:(?:roma|plum|vine|heirloom|beefsteak|red|green) )?(?:tomatoes?|tomato)$|^tomates?(?: (?:roma|rojos?|verdes?))?$/, grams: [90, 125, 180] },
    { pattern: /^(?:(?:red|green|yellow|orange|sweet) )?bell peppers?$|^pimientos?(?: (?:rojos?|verdes?|amarillos?|naranjas?|dulces?))?$/, grams: [75, 120, 165] },
    { pattern: /^(?:(?:russet|red|white|yellow|yukon gold|idaho|gold|baking) )?(?:potatoes?|potato)$|^(?:papas?|patatas?)(?: (?:rojas?|blancas?|amarillas?))?$/, grams: [130, 175, 300] },
    { pattern: /^(?:(?:green|yellow) )?(?:zucchinis?|calabacines?|calabacin)$/, grams: [120, 195, 320] },
    { pattern: /^(?:(?:orange|rainbow) )?carrots?$|^zanahorias?$/, grams: [50, 60, 75] },
    { pattern: /^(?:hass )?avocados?$|^aguacates?(?: hass)?$/, grams: [100, 150, 200] },
    { pattern: /^(lemons?|limones?|limon)$/, grams: [45, 60, 85] },
    { pattern: /^(limes?|limas?)$/, grams: [35, 45, 65] },
    { pattern: /^(?:(?:red|green|gala|fuji|honeycrisp|granny smith|pink lady) )?apples?$|^manzanas?(?: (?:rojas?|verdes?))?$/, grams: [150, 180, 220] },
    { pattern: /^(bananas?|platanos?)$/, grams: [100, 118, 140] },
    { pattern: /^(?:(?:green|red|thai|serrano|bird's eye) )?(?:chil(?:i|e|ies|es)|chili peppers?|chile peppers?|jalapenos?|serranos?)$|^chiles?(?: (?:verdes?|rojos?|serranos?|jalapenos?))?$/, grams: [10, 15, 25] },
    { pattern: /^(shallots?|chalotas?|escalonias?)$/, grams: [20, 35, 50] },
    { pattern: /^(scallions?|green onions?|spring onions?|cebollin(?:es)?|cebollas? de verdeo)$/, grams: [10, 15, 25] },
    { pattern: /^(?:(?:english|persian|hothouse|seedless|green) )?cucumbers?$|^pepinos?(?: (?:ingleses?|persas?))?$/, grams: [150, 220, 300] },
    { pattern: /^(?:(?:red|daikon) )?radishes?$|^rabanos?$/, grams: [10, 15, 25] },
    { pattern: /^(?:(?:orange|garnet|jewel|white|japanese) )?(?:sweet potatoes?|sweet potato)$|^(?:camotes?|batatas?)$/, grams: [115, 160, 250] },
  ];

  if (["whole", "small", "medium", "large", "each", "count", "piece", "pieces"].includes(unit)) {
    const match = produce.find(entry => entry.pattern.test(identity));
    if (match) {
      const index = size === "small" ? 0 : size === "large" ? 2 : 1;
      const grams = amount * match.grams[index];
      return Number.isFinite(grams) ? grams : null;
    }
  }

  const spices: ReadonlyArray<{
    units: readonly string[];
    pattern: RegExp;
    grams: number;
  }> = [
    { units: ["pod", "pods", "each"], pattern: /^(cardamom(?: pods?)?|cardamomo)$/, grams: 0.2 },
    { units: ["clove", "cloves", "each"], pattern: /^(cloves?|clavos? de olor)$/, grams: 0.15 },
    { units: ["stick", "sticks", "each"], pattern: /^(cinnamon(?: sticks?)?|canela(?: en rama)?)$/, grams: 2.5 },
    { units: ["leaf", "leaves", "each"], pattern: /^(bay leaf|bay leaves|laurel|hojas? de laurel)$/, grams: 0.2 },
    { units: ["leaf", "leaves", "each"], pattern: /^(curry leaves?|curry leaf|hojas? de curry|kaffir lime leaves?|makrut lime leaves?|hojas? de lima kaffir)$/, grams: 0.2 },
    { units: ["leaf", "leaves", "each"], pattern: /^(basil|mint|oregano|albahaca|menta|hierbabuena|oregano)(?: leaves?)?$|^hojas? de (?:albahaca|menta|hierbabuena|oregano)$/, grams: 0.3 },
    { units: ["leaf", "leaves", "each"], pattern: /^(sage|shiso|epazote|salvia)(?: leaves?)?$|^hojas? de (?:salvia|shiso|epazote)$/, grams: 0.5 },
    { units: ["clove", "cloves", "each"], pattern: /^(garlic(?: cloves?)?|ajo|dientes? de ajo)$/, grams: 3 },
    { units: ["star", "stars", "each"], pattern: /^(star anise|anis estrellado)$/, grams: 1 },
    { units: ["pinch", "thread", "threads", "strand", "strands"], pattern: /^(saffron(?: (?:threads?|strands?))?|azafran(?: en hebras?)?)$/, grams: 0.1 },
    { units: ["stalk", "stalks", "each"], pattern: /^(lemongrass(?: stalks?)?|hierba de limon|zacate de limon)$/, grams: 15 },
  ];

  const match = spices.find(entry =>
    entry.units.includes(unit) && entry.pattern.test(identity)
  );
  if (match) {
    const grams = amount * match.grams;
    return Number.isFinite(grams) ? grams : null;
  }

  // Standard USDA/FoodData Central reference weights for unambiguous culinary
  // sliced/counted items. Explicitly excludes vague "piece" on cheeses/meats.
  const countedPortions: ReadonlyArray<{
    units: readonly string[];
    pattern: RegExp;
    grams: number | readonly [number, number, number];
  }> = [
    // Turkey bacon & pork bacon strips/slices (USDA standard cooked/lean slice ~15g)
    {
      units: ["slice"],
      pattern: /^(?:(?:uncured|low[- ]sodium|lean|smoked|crispy|cooked|raw)\s+)*(?:turkey\s+bacon|pork\s+bacon|bacon|tocino(?:\s+de\s+pavo)?)$/,
      grams: 15,
    },
    // Bread & toast slices (USDA standard slice ~30g; note "whole" is stripped above)
    {
      units: ["slice"],
      pattern: /^(?:(?:wheat|grain|sourdough|rye|multigrain|ezekiel|sprouted|gluten[- ]free|keto|low[- ]carb|white|brioche|oat|seeded)\s+)*(?:bread|toast|pan(?:\s+integral|\s+de\s+molde|\s+tostado)?)$/,
      grams: 30,
    },
    // Deli meat slices (1 oz / 28g standard slice — slice unit ONLY)
    {
      units: ["slice"],
      pattern: /^(?:(?:lean|low[- ]sodium|oven[- ]roasted|smoked|sliced|deli|uncured)\s+)*(?:turkey(?:\s+breast)?|chicken(?:\s+breast)?|ham|roast\s+beef|pastrami|salami|prosciutto|jamon(?:\s+de\s+pavo)?|pechuga\s+de\s+pavo)$/,
      grams: 28,
    },
    // Cheese slices (1 oz / 28g standard slice — slice unit ONLY, never "piece")
    {
      units: ["slice"],
      pattern: /^(?:(?:low[- ]fat|reduced[- ]fat|part[- ]skim|sharp|mild|aged|sliced|vegan|dairy[- ]free)\s+)*(?:cheddar|mozzarella|swiss|provolone|american|pepper\s+jack|monterey\s+jack|gouda|muenster|colby|havarti|cheese|queso)(?:\s+cheese)?$/,
      grams: 28,
    },
    // Sausage links & patties (USDA standard ~45g per link/patty)
    {
      units: ["link", "patty"],
      pattern: /^(?:(?:lean|cooked|raw|breakfast|italian|smoked|plant[- ]based|vegan)\s+)*(?:turkey|chicken|pork|beef|veggie|plant[- ]based)?\s*(?:sausage|salchicha)s?$/,
      grams: 45,
    },
    // Pitas, English muffins & bagels (USDA small/medium/large)
    {
      units: ["whole", "small", "medium", "large", "each"],
      pattern: /^(?:(?:wheat|grain|gluten[- ]free|sourdough|multigrain|plain)\s+)*(?:pita(?:\s+bread)?|english\s+muffin|bagel|pan\s+pita)s?$/,
      grams: [45, 60, 90],
    },
    // Pancakes & waffles
    {
      units: ["whole", "small", "medium", "large", "each"],
      pattern: /^(?:(?:wheat|oat|protein|buttermilk|gluten[- ]free|banana|blueberry)\s+)*(?:pancake|waffle|hotcake)s?$/,
      grams: [35, 55, 75],
    },
  ];

  const portionMatch = countedPortions.find(entry =>
    entry.units.includes(unit) && entry.pattern.test(identity)
  );
  if (!portionMatch) return null;

  const perUnit = Array.isArray(portionMatch.grams)
    ? portionMatch.grams[size === "small" ? 0 : size === "large" ? 2 : 1]
    : (portionMatch.grams as number);
  const grams = amount * perUnit;
  return Number.isFinite(grams) ? grams : null;
}
