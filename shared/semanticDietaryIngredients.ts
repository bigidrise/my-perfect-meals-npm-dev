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

  return normalizeSpanishPlantCompounds(value)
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