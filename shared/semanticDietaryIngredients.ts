/**
 * Semantic normalization for dietary compound concepts.
 *
 * This is intentionally separate from general token normalization:
 * "milk", "cream", "butter", "cheese", and "yogurt" are animal-product evidence only
 * when they are the actual ingredient concept, not merely the head word of a
 * qualified plant compound. The food category "ice cream" is also not proof
 * that dairy cream is present in a raw dish request.
 */
import { resolveExplicitProteinFoodMeanings } from "./foodMeaning";
import { normalizeSpanishPlantCompounds } from "./bilingualFoodRecognition";

/**
 * A source restriction evaluates the species of an explicitly qualified
 * product. Other terms (including separately listed pork or pork fat) remain
 * visible. Do not use this view for allergies or direct product avoidances.
 */
export function proteinSourceIngredientText(value: string): string {
  const identities = resolveExplicitProteinFoodMeanings(value);
  let result = "";
  let offset = 0;
  for (const identity of identities) {
    result += value.slice(offset, identity.start) + identity.proteinSource;
    offset = identity.end;
  }
  return result + value.slice(offset);
}

// ── Plant alternatives named after the food they replace ─────────────────────
// Used only by plant-based, religious-source and pork rules. Never by allergy,
// clinical, processing-quality or direct "I avoid sausage" checks.

export const PLANT_ANALOGUE_MARKER = "__plant_analogue__";

const MEAT_AND_FISH_HEADS =
  "pulled pork|ground beef|ground meat|sausages?|pepperoni|salami|chorizo|bacon|hot[ -]dogs?|ham|deli meats?|pork|beef|meatballs?|meat|chicken|turkey|duck|steak|fish|shrimp|prawns?|crab|lobster|scallops?|calamari|anchov(?:y|ies)|gelatine?|lard";
// Sauces whose plant versions carry no egg or dairy, so "vegetarian" also settles them for vegans.
const PLANT_SAUCE_HEADS = "fish sauce|oyster sauce|worcestershire(?: sauce)?";
const VEGAN_ONLY_HEADS = "caesar dressing|mayonnaise|mayo|eggs?|honey";
const HEAD_MODIFIERS = "(?:(?:italian|breakfast|smoked|spicy|hot|mild|sweet|ground|sliced|deli|crumbled)[ \\t]+){0,2}";
const NOT_NEGATED = "(?<!\\b(?:non|not)[ -])\\b";

/** Established plant foods named "<plant> <meat>". Any other pairing stays unresolved. */
const PLANT_NAMED_PAIRS: Array<[string, string]> = [
  ["coconut|mushroom|shiitake|eggplant|carrot|rice paper|tempeh|tofu|seitan|soy", "bacon"],
  ["tofu|tempeh|seitan|soy|lentil|chickpea|black bean", "pepperoni|sausages?|chorizo"],
  ["jackfruit", "pulled pork"],
];

/**
 * Removes meat and animal-product words that an ingredient itself declares to be
 * plant based ("vegan sausage", "coconut bacon"). The plant source stays visible.
 */
export function maskPlantAnalogues(value: string, rule: string): string {
  const vegan = rule === "vegan";
  const qualifier = vegan ? "(?:vegan|plant[ -]based)" : "(?:vegan|vegetarian|plant[ -]based|meatless|meat[ -]free|soy[ -]based)";
  const heads = vegan ? `${MEAT_AND_FISH_HEADS}|${PLANT_SAUCE_HEADS}|${VEGAN_ONLY_HEADS}` : `${MEAT_AND_FISH_HEADS}|${PLANT_SAUCE_HEADS}|caesar dressing`;
  const replace = (text: string, pattern: string, replacement: string) =>
    text.replace(new RegExp(pattern, "gi"), replacement);

  // A spice blend named for the food it flavours is not that food.
  let text = replace(value, "\\b(?:sausage|pepperoni|chorizo)[ -](seasoning|spices?|spice blend)\\b", "$1");
  text = replace(text, `${NOT_NEGATED}${qualifier}[ \\t]+${HEAD_MODIFIERS}(?:${PLANT_SAUCE_HEADS}|${heads})\\b`, PLANT_ANALOGUE_MARKER);
  if (vegan) text = replace(text, `${NOT_NEGATED}vegetarian[ \\t]+(?:${PLANT_SAUCE_HEADS})\\b`, PLANT_ANALOGUE_MARKER);
  text = replace(text, "(?<![\\p{L}])(?:salchichas?|chorizo|tocino|jam[oó]n|carne|pollo)[ \\t]+(?:vegan[oa]s?|a base de plantas" +
    (vegan ? "" : "|vegetarian[oa]s?") + ")(?![\\p{L}])", PLANT_ANALOGUE_MARKER);
  // Must be the whole item: "mushroom bacon soup" may contain real bacon.
  for (const [plants, meats] of PLANT_NAMED_PAIRS) {
    text = replace(text, `\\b(${plants})[ \\t]+(?:${meats})(?=(?:[ \\t]+(?:bits|strips|crumbles?|flakes|slices|chips))?[ \\t]*(?:$|[|,.;:()\\n]))`, `$1 ${PLANT_ANALOGUE_MARKER}`);
  }
  if (!vegan) text = replace(text, "\\bmeat[ -]free\\b", PLANT_ANALOGUE_MARKER);
  return text;
}

const REFERENCE_HEADS = [
  "pulled pork", "sausages?", "pepperoni", "salami", "chorizo", "bacon", "hot[ -]dogs?", "ham", "meatballs?", "meat",
  "chicken", "beef", "cheese", "mozzarella", "parmesan", "milk", "cream", "butter", "mayonnaise", "mayo", "eggs?",
  "fish sauce", "oyster sauce",
];
const PLANT_BASES = "jackfruit|mushrooms?|tofu|tempeh|seitan|eggplant|coconut|soy|textured vegetable protein|lentils?|chickpeas?|beans?|wheat gluten";
const SOURCE_BASES = `${PLANT_BASES}|turkey|chicken|beef|lamb|duck`;
const COMPARISON = "(?:resembl\\w+|mimic\\w*|imitat\\w+|shaped like|looks like|tastes like|similar to|take on|version of|twist on)";

/**
 * Lets directions and titles refer to what the ingredient list really holds.
 * Nothing is excused unless the listed ingredients settle it:
 *  - every listed form of the food is compatible, and the text says "the sausage"; or
 *  - the food is not listed at all, a permitted base is, and the text says
 *    "sausage-style" or "to resemble sausage".
 * `isCompatible` answers for a single listed ingredient.
 */
export function maskReferencesToListedFoods(
  text: string,
  listed: string[],
  options: { plantOnly: boolean; isTitle?: boolean; comparable: (value: string) => string },
): string {
  const rows = listed.map(row => String(row ?? "").toLowerCase()).filter(Boolean);
  if (!rows.length) return text;
  const hasBase = new RegExp(`\\b(?:${options.plantOnly ? PLANT_BASES : SOURCE_BASES})\\b`, "i")
    .test(rows.join(" | "));
  let result = text;
  const bases = options.plantOnly ? PLANT_BASES : SOURCE_BASES;
  for (const head of REFERENCE_HEADS) {
    // "Melt the cheese" refers to a listed mozzarella as much as to a listed cheese.
    const family = head === "cheese" ? "cheese|mozzarella|parmesan|cheddar|feta" : head;
    const mention = new RegExp(`\\b(?:${family})\\b`, "i");
    const holding = rows.filter(row => mention.test(row));
    if (holding.some(row => mention.test(options.comparable(row)))) continue;
    if (holding.length) {
      const reference = options.isTitle
        ? `\\b(?:${head})\\b`
        : `(?<=\\b(?:the|remaining|reserved|your)[ \\t]+(?:(?:cooked|sliced|crumbled|melted|${PLANT_BASES})[ \\t]+){0,2})(?:${head})\\b`;
      result = result.replace(new RegExp(reference, "gi"), PLANT_ANALOGUE_MARKER);
    }
    if (hasBase) {
      // "Pepperoni-style" or "to resemble pulled pork" counts only when the same
      // direction names the base it is made from.
      const shaped = `(?:(?:${head})[ -]style\\b|${COMPARISON}[ \\t]+(?:(?:a|the|classic|traditional)[ \\t]+)?(?:${head})\\b)`;
      const nearBase = new RegExp(
        `\\b(?:${bases})\\b[^|.;!?\\n]{0,80}?\\b${shaped}|\\b${shaped}[^|.;!?\\n]{0,80}?\\b(?:${bases})\\b`, "i");
      if (nearBase.test(result)) result = result.replace(new RegExp(`\\b${shaped}`, "gi"), PLANT_ANALOGUE_MARKER);
    }
  }
  // "Jackfruit Pulled Pork Tacos" over a list that holds jackfruit and no pork.
  for (const [plants, meats] of PLANT_NAMED_PAIRS) {
    result = result.replace(new RegExp(`\\b(${plants})[ \\t]+(?:${meats})\\b`, "gi"), (match, plant) => {
      const listedPlant = rows.some(row => row.includes(plant.toLowerCase()));
      const listedMeat = rows.some(row => new RegExp(`\\b(?:${meats})\\b`, "i").test(options.comparable(row)));
      return listedPlant && !listedMeat ? `${plant} ${PLANT_ANALOGUE_MARKER}` : match;
    });
  }
  return result;
}

const PROTEIN_SOURCE_RULES = ["pork", "no pork", "no red meat", "kosher", "halal", "kosher-halal"];
const PLANT_BASED_RULES = ["vegan", "vegetarian", "pescatarian"];

/** Apply explicit protein-source and plant-alternative identity consistently
 * across runtimes. Never use this normalization for allergies or direct product
 * avoidances. `listed` is the recipe's ingredient list, when there is one. */
export function foodMeaningDietaryText(
  text: string,
  rule: string,
  listed?: string[],
  options?: { isTitle?: boolean },
): string {
  const key = rule.trim().toLowerCase();
  const sourceRule = PROTEIN_SOURCE_RULES.includes(key);
  if (!sourceRule && !PLANT_BASED_RULES.includes(key)) return text;
  const comparable = (value: string): string => {
    let result = maskPlantAnalogues(maskNonAnimalDietaryCompounds(value.toLowerCase()), key);
    if (!sourceRule) return result;
    result = proteinSourceIngredientText(result);
    // A declared halal or kosher product is not an unspecified pork product.
    // It is still not verified as certified.
    const declared = key === "kosher" ? "kosher" : key === "halal" ? "halal" : null;
    return declared
      ? result.replace(new RegExp(`\\b${declared}(?:[ -]certified)?[ \\t]+(?:sausages?|pepperoni|salami|chorizo|bacon|hot[ -]dogs?|bologna)\\b`, "gi"), "__declared_product__")
      : result;
  };
  const view = comparable(text);
  return listed?.length
    ? maskReferencesToListedFoods(view, listed, { plantOnly: !sourceRule, isTitle: options?.isTitle, comparable })
    : view;
}

/**
 * Plant foods a member can ask for by name. For requests only: the recipe that
 * results is still judged on its ingredient list.
 */
export function maskPlantNamedRequest(value: string): string {
  return value
    .replace(/(?<!\b(?:non|not)[ -])\b(coconut)[ \t]+bacon\b(?![ -]wrapped)/gi, `$1 ${PLANT_ANALOGUE_MARKER}`)
    .replace(/\b(jackfruit)[ \t]+pulled pork\b/gi, `$1 ${PLANT_ANALOGUE_MARKER}`)
    .replace(/\b(tofu|tempeh|seitan|soy)[ \t]+(?:bacon|sausages?|pepperoni|chorizo)\b/gi, `$1 ${PLANT_ANALOGUE_MARKER}`);
}

/**
 * Internal recognition marker for explicitly declared plant products.
 * Not ingredient evidence, allergen certification, or prompt vocabulary.
 */
export const EXPLICIT_PLANT_PRODUCT_MARKER =
  "__explicit_plant_product__";

export function hasExplicitPlantProduct(value: string): boolean {
  return maskNonAnimalDietaryCompounds(value)
    .includes(EXPLICIT_PLANT_PRODUCT_MARKER);
}

export function maskNonAnimalDietaryCompounds(value: string): string {
  const plantSources =
    "(?:almond|banana|cashew|cocoa|coconut|flax|hazelnut|hemp|macadamia|nut|oat|pea|peanut|pistachio|pumpkin|quinoa|rice|seed|sesame|soy|sunflower|tiger[ -]?nut|walnut)";
  const explicitPlantQualifier =
    "(?:plant[ -]?based|vegan)";
  const dairyAbsenceQualifier =
    "(?:dairy[ -]?free|non[ -]?dairy)";

  const cheeseVariety = "(?:mozzarella|parmesan|cheddar|feta|ricotta|gouda|provolone)(?:[ \\t]+cheese)?";
  return normalizeSpanishPlantCompounds(value)
    .replace(/\boyster[ \t-]+(mushrooms?)\b/gi, "$1")
    .replace(
      new RegExp(`(?<!\\b(?:non|not)[ -])\\b${explicitPlantQualifier}[ \\t]+${cheeseVariety}\\b`, "gi"),
      EXPLICIT_PLANT_PRODUCT_MARKER,
    )
    .replace(
      new RegExp(`\\b${dairyAbsenceQualifier}[ \\t]+${cheeseVariety}\\b`, "gi"),
      "__non_dairy_compound__",
    )
    .replace(/\bapple[ \t-]+butter\b/gi, "apple")
    .replace(
      new RegExp(`\\b(${plantSources})[ \\t]+cream[ \\t]+cheese\\b`, "gi"),
      "$1",
    )
    .replace(
      new RegExp(`\\b(${plantSources})[ \\t-]+(milk|cream|butter|cheese|yogurt|yoghurt)\\b`, "gi"),
      "$1",
    )
    .replace(
      new RegExp(`\\b${explicitPlantQualifier}[ \\t]+cream[ \\t]+cheese\\b`, "gi"),
      EXPLICIT_PLANT_PRODUCT_MARKER,
    )
    .replace(
      new RegExp(`\\b${explicitPlantQualifier}[ \\t]+(milk|cream|butter|cheese|yogurt|yoghurt)\\b`, "gi"),
      EXPLICIT_PLANT_PRODUCT_MARKER,
    )
    .replace(
      new RegExp(`\\b${dairyAbsenceQualifier}[ \\t]+cream[ \\t]+cheese\\b`, "gi"),
      "__non_dairy_compound__",
    )
    .replace(
      new RegExp(`\\b${dairyAbsenceQualifier}[ \\t]+(milk|cream|butter|cheese|yogurt|yoghurt)\\b`, "gi"),
      "__non_dairy_compound__",
    )
    .replace(
      /\b(?:queso[ \t]+crema|leche|crema|mantequilla|queso|yogur|yogurt)[ \t]+(?:vegano|vegana|vegetal)\b/gi,
      EXPLICIT_PLANT_PRODUCT_MARKER,
    );
}

/**
 * Raw requests describe desired food identity, not a verified ingredient list.
 * Mask category compounds here only; never apply this function to generated
 * structured ingredients.
 */
export function maskFoodIntentDietaryCompounds(value: string): string {
  return maskNonAnimalDietaryCompounds(value)
    .replace(/\bice[\s-]+cream\b/gi, "__frozen_dessert_concept__");
}

export function structuredIngredientText(
  ingredients: Array<string | { name?: string; item?: string }> | undefined,
  ingredientLabel: string[] = [],
): string {
  return [
    ...(ingredients ?? []).map((ingredient) =>
      typeof ingredient === "string"
        ? ingredient
        : ingredient.name ?? ingredient.item ?? "",
    ),
    ...ingredientLabel,
  ].filter(Boolean).join(" | ");
}