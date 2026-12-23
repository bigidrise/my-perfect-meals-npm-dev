import type {
  ProductCandidate,
  ProductEvidenceProvenance,
  ApprovedProductEvidenceSource,
} from "../../../shared/productCandidateContract";
import type {
  ProductDietaryIdentity,
  ProductDietaryGuidance,
} from "../../../shared/productDietaryGuidance";
import { INGREDIENTS } from "../../../shared/catalog/ingredients.catalog";

export type DietaryGuidanceStatus =
  | "appears_compatible"
  | "incompatible"
  | "insufficient_information";

export interface DietaryDeclarationAssessment {
  status: DietaryGuidanceStatus;
  matchedIngredients: string[];
}

function normalize(value: string): string {
  return value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim();
}

const LAND_ANIMAL = /\b(beef|veal|pork|ham|bacon|lamb|mutton|chicken|turkey|duck|goose|venison|meat|lard|tallow|schmaltz|animal rennet|carne|res|cerdo|pollo|pavo|cordero|tocino|jamon|cuajo animal)\b/i;

const SEAFOOD = /\b(fish|salmon|tuna|anchov(?:y|ies)|cod|tilapia|sardines?|shellfish|shrimp|prawns?|crab|lobster|oysters?|clams?|mussels?|pescado|atun|camaron|camarones|anchoas|bacalao|mariscos)\b/i;

const ANIMAL_DERIVED = /\b(gelatin|gelatina|collagen|colageno)\b/i;

const INSECT_DERIVED = /\b(carmine|carmin|cochineal|cochinilla|e120)\b/i;

const VEGAN_EXCLUSIONS = /\b(milk|butter|cream|cheese|yogurt|yoghurt|whey|casein|caseinate|milkfat|butterfat|ghee|lactose|eggs?|albumen|honey|beeswax|parmesan|leche|mantequilla|crema|queso|huevos?|caseina|lactosa|miel|suero|parmesano)\b/i;

const AMBIGUOUS = /\b(natural flavors?|natural flavourings?|flavou?rings?|rennet|enzymes?|glycerin|glycerol|mono(?:glycerides)?|diglycerides|e471|shortening|vitamin d3|lecithin|broth|stock|sabores naturales|aromas naturales|cuajo|enzimas|glicerina|caldo|lecitina|vitamina d3)\b/i;

const PLANT_COMPOUND = /\b(?:(?:almond|oat|soy|coconut|cashew|rice|hemp|pea) milk|(?:peanut|almond|cashew|cocoa|sunflower) butter|(?:soy|sunflower) lecithin|leche de (?:almendras|avena|soja|soya|coco|arroz)|mantequilla de (?:mani|cacahuate|almendras|cacao)|lecitina de (?:soja|soya|girasol))\b/gi;

const QUALIFIED_CLAIM = /\b(?:vegan|plant[ -]?based|non[ -]?dairy|dairy[ -]?free|imitation|meat[ -]?free|vegano|vegana|vegetal|sin lacteos)\b/i;

const PLANT_INGREDIENT = /^(?:(?:durum )?wheat (?:semolina|flour)|semolina|wheat|flour|rice|brown rice|white rice|black beans|beans|pinto beans|kidney beans|chickpeas|lentils|oats|water|salt|sea salt|niacin|iron|thiamin mononitrate|riboflavin|folic acid|olive oil|canola oil|sunflower oil|soy protein|sugar|tofu|tempeh|seitan|arroz|agua|sal|azucar|frijoles negros|frijoles|harina de trigo|aceite de oliva|tomates?|cebollas?|ajo|papas|patatas|__plant_compound__)$/i;

const VEGETARIAN_INGREDIENT = /^(?:eggs?|milk|butter|cream|yogurt|yoghurt|huevos?|leche|mantequilla|crema)$/i;

const PESCATARIAN_INGREDIENT = /^(?:tuna|salmon|cod|tilapia|sardines?|shrimp|prawns?|crab|lobster|atun|bacalao)$/i;

// Reuse only categories representing basic plant foods.
// A starch, fat, protein or grain category alone does not establish origin.
const BASIC_PLANT_FOODS = new Set(
  INGREDIENTS.filter(item =>
    ["fruit", "fibrous-carb", "legume"].includes(item.category)
  ).map(item => normalize(item.name))
);

function recognizedPlantIngredient(value: string): boolean {
  if (PLANT_INGREDIENT.test(value)) return true;
  if (BASIC_PLANT_FOODS.has(value)) return true;
  const singular = value.replace(/ies$/, "y").replace(/s$/, "");
  return BASIC_PLANT_FOODS.has(singular) ||
    /^(?:potatoes|potato|tomatoes|onions|garlic)$/.test(value);
}

/** Informational ingredient guidance only.
 * Never establishes allergy, clinical, certification or package clearance.
 */
export function assessDietaryDeclaration(
  dietaryIdentity: string,
  declaration: string,
): DietaryDeclarationAssessment {
  const diet = normalize(dietaryIdentity);
  const unknown: DietaryDeclarationAssessment = {
    status: "insufficient_information",
    matchedIngredients: [],
  };

  if (!["vegan", "vegetarian", "pescatarian"].includes(diet) ||
      !declaration.trim()) return unknown;

  const original = normalize(declaration);

  const precaution = /\b(may contain|traces of|manufactured|processed in|puede contener|trazas de|elaborado en)\b/i;
  const precautionIndex = original.search(precaution);
  const declared = precautionIndex >= 0
    ? original.slice(0, precautionIndex)
    : original;

  const normalized = declared.replace(
    PLANT_COMPOUND, "__plant_compound__"
  );

  const exclusions = [
    LAND_ANIMAL,
    INSECT_DERIVED,
    ...(diet !== "pescatarian" ? [SEAFOOD, ANIMAL_DERIVED] : []),
    ...(diet === "vegan" ? [VEGAN_EXCLUSIONS] : []),
  ];

  const segments = normalized.split(/[,;]/)
    .map(value => value.trim()).filter(Boolean);

  const conflicts = segments
    .filter(value => !QUALIFIED_CLAIM.test(value) &&
      !/\b(free from|does not contain|contains no|no added|without|sin)\b/i.test(value))
    .flatMap(value => exclusions.map(pattern => value.match(pattern)?.[0]))
    .filter((value): value is string => !!value);

  if (conflicts.length) {
    return {
      status: "incompatible",
      matchedIngredients: [...new Set(conflicts)],
    };
  }

  if (precautionIndex >= 0 ||
      QUALIFIED_CLAIM.test(normalized) ||
      AMBIGUOUS.test(normalized) ||
      ANIMAL_DERIVED.test(normalized) ||
      /\b(free from|does not contain|contains no|no added|without|sin)\b/i.test(normalized)) {
    return unknown;
  }

  const ingredients = segments.map(value => value.replace(/\.$/, "").trim());

  if (!ingredients.length) return unknown;

  const recognized = ingredients.every(ingredient =>
    recognizedPlantIngredient(ingredient) ||
    (diet !== "vegan" && VEGETARIAN_INGREDIENT.test(ingredient)) ||
    (diet === "pescatarian" && PESCATARIAN_INGREDIENT.test(ingredient))
  );

  return recognized
    ? {
        status: "appears_compatible",
        matchedIngredients: declaration.split(/[,;]/).map(value => value.trim()),
      }
    : unknown;
}


const APPROVED_DIETARY_SOURCES = new Set<string>([
  "usda_branded",
  "open_food_facts",
  "manufacturer",
  "current_package_label",
]);

/**
 * Bind informational guidance to exact commercial product evidence.
 * Never changes eligibility, clinical rules or allergy protection.
 */
export function assessProductDietaryGuidance(
  candidate: ProductCandidate,
  dietaryIdentities: readonly string[],
): ProductDietaryGuidance[] {
  const identity = candidate.identity;

  function validProvenance(p: ProductEvidenceProvenance): boolean {
    return !!p &&
      APPROVED_DIETARY_SOURCES.has(p.source) &&
      !!p.sourceRecordId?.trim() &&
      p.identityKey === identity.key &&
      p.exactVariantMatch === true &&
      (!p.barcode || p.barcode === identity.barcode) &&
      (!p.market || !identity.market || p.market === identity.market) &&
      p.captureConfidence !== "low" &&
      (p.source !== "current_package_label" ||
        p.captureConfidence === "high");
  }

  const diets = [...new Set(dietaryIdentities.map(normalize))]
    .filter((diet): diet is ProductDietaryIdentity =>
      ["vegan", "vegetarian", "pescatarian"].includes(diet));

  const identityConfirmed =
    identity.match === "exact_variant" &&
    !!identity.key?.trim() &&
    !!identity.name?.trim() &&
    !!identity.brand?.trim() &&
    !!identity.variant?.trim() &&
    validProvenance(identity.provenance);

  const declarations = candidate.facts.filter(
    fact => fact.kind === "ingredients"
  );

  const validDeclarations = identityConfirmed
    ? declarations.filter(fact =>
        !!fact.id?.trim() &&
        !!fact.statement?.trim() &&
        validProvenance(fact.provenance))
    : [];

  const evidence = validDeclarations.map(fact => ({
    factId: fact.id,
    source: fact.provenance.source as ApprovedProductEvidenceSource,
    sourceRecordId: fact.provenance.sourceRecordId,
    statement: fact.statement,
    completeness: fact.completeness,
    observedAt: fact.provenance.observedAt,
  }));

  return diets.map(dietaryIdentity => {
    const assessments = validDeclarations.map(fact =>
      assessDietaryDeclaration(dietaryIdentity, fact.statement));

    let status: ProductDietaryGuidance["status"] =
      "insufficient_information";

    if (assessments.some(result =>
        result.status === "incompatible")) {
      status = "incompatible";
    } else if (
      assessments.length > 0 &&
      validDeclarations.length === declarations.length &&
      validDeclarations.every(fact =>
        fact.completeness !== "partial" &&
        (fact.provenance.source !== "current_package_label" ||
          fact.completeness === "complete")) &&
      new Set(validDeclarations.map(fact =>
        normalize(fact.statement)
          .replace(/\s+/g, " ")
          .replace(/\s*([,;])\s*/g, "$1")
          .replace(/\.$/, "")
      )).size === 1 &&
      !candidate.research?.some(record =>
        record.result === "evidence_conflict" ||
        record.result === "identity_mismatch") &&
      assessments.every(result =>
        result.status === "appears_compatible")
    ) {
      status = "appears_compatible";
    }

    return {
      productKey: identity.key,
      dietaryIdentity,
      status,
      evidence,
    };
  });
}
