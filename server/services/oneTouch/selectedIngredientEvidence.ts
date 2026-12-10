/**
 * A selected Menu card promises concrete foods. Match their names against
 * structured recipe ingredients, never the title or instructions. This only
 * handles grammatical variation and reviewed name equivalents, never
 * substitutions or food-safety decisions.
 */
const ABSTRACT_INGREDIENT =
  /^(?:spices?|seasonings?|herbs?|aromatics?|toppings?|condiments?|vegetables?|proteins?|produce|sauce|base|ingredients?|greens?)$/i;

export function hasConcreteSelectedIngredients(names: readonly string[]): boolean {
  return names.every(name => !ABSTRACT_INGREDIENT.test(name.trim()));
}

/**
 * DISH ideas must settle unspecified groups before making a recipe promise.
 * Normalize only category labels, not actual ingredient evidence or food
 * identity. The existing Craving Menu matching contract remains unchanged.
 */
export function hasConcreteDishIngredients(names: readonly string[]): boolean {
  return names.every(name => {
    const group = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()
      .replace(/\s+/g, " ")
      .replace(/^(?:a\s+)?(?:mix(?:ture)?|blend|assortment)\s+of\s+/i, "")
      .replace(/^(?:(?:mixed|assorted|various|fresh|frozen|dried|chopped|diced)\s+)+/i, "")
      .replace(/\s+(?:mix|mixture|blend)$/i, "")
      .replace(/^(?:mezcla|surtido|variedad)\s+de\s+/i, "")
      .replace(/(?:\s+(?:mixt[oa]s?|variad[oa]s?|fresc[oa]s?|congelad[oa]s?|picad[oa]s?|sec[oa]s?))+$/i, "");
    return hasConcreteSelectedIngredients([group]) &&
      !/^(?:verduras?|vegetales?|hortalizas?|especias?|condimentos?|hierbas?|aromaticos?|guarnicion(?:es)?|proteinas?|ingredientes?|salsas?)$/i.test(group);
  });
}

function normalizedWords(value: string): string[] {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .split(/\s+/).filter(Boolean).map(word => {
      if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
      if (word.endsWith("oes") && word.length > 4) return word.slice(0, -2);
      if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
      return word;
    });
}

/** Explicit equivalents only. Never collapse beef cuts or sauce substitutes. */
function ingredientWords(value: string): string[] {
  return normalizedWords(value).join(" ")
    .replace(/\bsichuan peppercorn\b/g, "szechuan peppercorn")
    .replace(/\bbeef top sirloin\b/g, "beef sirloin")
    .replace(/\b(?:top sirloin beef|sirloin beef)\b/g, "beef sirloin")
    .replace(/\b(?:crushed\s+)?(?:red\s+pepper|red\s+chili|red\s+chile|chile)\s+flake\b/g, "chili flake")
    .replace(/\bgreen\s+onion\b/g, "scallion")
    .replace(/\bgarbanzo\s+bean\b/g, "chickpea")
    .replace(/\bsweet\s+bell\s+pepper\b/g, "bell pepper")
    .split(" ").filter(Boolean);
}

function qualifierText(required: string, name: string): string {
  // A gluten/wheat absence claim does not negate soy sauce itself. Keep this
  // exception bounded to this reviewed food/qualifier pair: e.g. dairy-free
  // butter must not silently become proof of dairy butter. Soy-free, flavored
  // substitutes and tamari still cannot prove the selected soy sauce.
  return ingredientWords(required).join(" ") === "soy sauce"
    ? name.replace(/\b(?:gluten|wheat)[-\s]+free\b/gi, "")
    : name;
}

export function missingSelectedIngredientPositions(
  selected: readonly string[],
  recipeIngredientNames: readonly string[],
): number[] {
  return selected.flatMap((required, index) => {
    // An abstract selected item cannot be proved by a named spice or a phrase
    // in instructions. It must be made concrete before the card is offered.
    if (!hasConcreteSelectedIngredients([required])) return [index];
    const terms = ingredientWords(required);
    if (!terms.length) return [index];
    const present = recipeIngredientNames.some(name => {
      // Sirloin tip is a different cut (round), not a top-sirloin name alias.
      if (terms.join(" ") === "beef sirloin" &&
          /\b(?:sirloin[\s-]+tip|tip[\s-]+sirloin)\b/i.test(name)) return false;
      // A product advertised as "onion-free" or merely flavored with onion is
      // not evidence of onions. A named ingredient containing onion is.
      if (/\b(?:free|less|flavou?red|flavou?ring|extract|seasoning)\b/i.test(qualifierText(required, name)) &&
          !/\b(?:free|less|flavou?red|flavou?ring|extract|powder|seasoning)\b/i.test(required)) {
        return false;
      }
      // Plural selected foods (onions, tomatoes) describe the food itself, not
      // a powdered flavoring. Unqualified cocoa can legitimately be cocoa powder.
      if (/\bpowder\b/i.test(name) && /s$/i.test(required.trim())) return false;
      const words = ingredientWords(name);
      return words.some((word, start) =>
        word === terms[0] && terms.every((term, offset) => words[start + offset] === term));
    });
    return present ? [] : [index];
  });
}