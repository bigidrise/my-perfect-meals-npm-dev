import { ingredientMeasurementUnit } from "./ingredientMeasurementUnits";
import { parseMeasurementNumber } from "./units";

/**
 * Universal Ingredient Specification Standard.
 *
 * Identification requirements for generated human-food recipes.
 * Not a nutrition calculator, clinical clearance engine, or
 * authorization to substitute ingredients.
 */
export const INGREDIENT_SPEC_VERSION = 1 as const;

export interface IngredientSpecContext {
  sourceType: "generated_recipe" | "external_food" | "unknown";
  pediatric?: boolean;
  sodiumSensitive?: boolean;
  potassiumOrRenalSensitive?: boolean;
  sugarSensitive?: boolean;
  language?: "en" | "es";
}

export interface IngredientSpecInput {
  name: string;
  amount?: string | number;
  quantity?: string | number;
  unit?: string;
  notes?: string;
  preparationNote?: string;
}

export type IngredientSpecFindingCode =
  | "meat_species_missing"
  | "ground_meat_ratio_missing"
  | "ground_meat_ratio_invalid"
  | "ground_poultry_identity_missing"
  | "meat_cut_missing"
  | "poultry_skin_state_missing"
  | "meat_bone_state_missing"
  | "meat_trim_state_missing"
  | "meat_weight_basis_missing"
  | "dairy_fat_spec_missing"
  | "staple_form_missing"
  | "ingredient_form_conflict"
  | "canned_drain_state_missing"
  | "oil_measurement_missing";

export interface IngredientSpecificationFinding {
  ingredientIndex: number;
  ingredientName: string;
  code: IngredientSpecFindingCode;
  outcome: "repairable";
  repairHint: string;
}

/**
 * Only positively identified generated recipes are eligible.
 * Unknown provenance is not treated as generated food.
 */
export function appliesIngredientSpecification(
  context: IngredientSpecContext,
): boolean {
  return context.sourceType === "generated_recipe";
}

/** Identification guidance only; existing clinical authority remains binding. */
export function buildIngredientSpecificationPromptBlock(
  context: IngredientSpecContext,
): string {
  if (!appliesIngredientSpecification(context)) return "";

  const spanish = context.language === "es";

  const rules = spanish ? [
    "ESTÁNDAR DE ESPECIFICACIÓN DE INGREDIENTES:",
    "Identifica los ingredientes con precisión sin cambiar los alimentos solicitados.",
    "Incluye estas especificaciones directamente en el campo \"name\" (o \"notes\") de cada ingrediente, no solo en las instrucciones.",
    "Carnes molidas: especifica la especie, la proporción de carne magra y grasa (ambos porcentajes deben sumar 100) y si el peso es crudo o cocido (por ejemplo: \"carne molida de res cruda 93% magra / 7% grasa\").",
    "Aves molidas: identifica si proceden de pechuga, muslo o mezcla de carne, además de la proporción de grasa y si el peso es crudo o cocido (por ejemplo: \"pechuga de pavo molida cruda 93% magra / 7% grasa\").",
    "Cortes enteros: identifica el corte específico, el estado de la grasa externa y si el peso corresponde al alimento crudo o cocido.",
    "Aves enteras o en cortes: identifica el corte, con piel o sin piel, con hueso o sin hueso, y si el peso es crudo o cocido.",
    "Si el peso excluye la grasa externa o los huesos, indica cómo retirarlos antes de pesar.",
    "Lácteos: especifica el tipo y contenido de grasa (por ejemplo: entera, baja en grasa, sin grasa, 2%) cuando afecte la composición nutricional.",
    "Arroz, pasta, cereales y legumbres: especifica si la cantidad es seca, cocida o enlatada.",
    "Para ingredientes enlatados cuyo líquido pueda desecharse, especifica si el peso es escurrido o incluye el líquido.",
    "Aceites y grasas de cocción: proporciona cantidades positivas y unidades medibles.",
    "Mantén las cantidades y las instrucciones coherentes con la forma indicada.",
    "No inventes valores nutricionales ni factores de conversión.",
    "Respeta las preferencias, alergias y restricciones clínicas existentes.",
  ] : [
    "INGREDIENT SPECIFICATION STANDARD:",
    "Identify ingredients precisely without changing the requested foods.",
    "Include these specifications directly in each ingredient's \"name\" (or \"notes\") field, not only in cooking instructions.",
    "Ground meats: specify the species, lean-to-fat ratio (both percentages must total 100), and whether the listed weight is raw or cooked (for example: \"raw 93% lean / 7% fat ground beef\").",
    "Ground poultry: identify breast, thigh, or mixed meat, the lean-to-fat ratio, and whether the listed weight is raw or cooked (for example: \"raw 93% lean / 7% fat ground turkey breast\").",
    "Whole meat cuts: identify the specific cut, external fat trim state, and whether the listed weight is raw or cooked.",
    "Whole poultry and poultry cuts: identify the cut, skin-on or skinless, bone-in or boneless, and whether the listed weight is raw or cooked.",
    "When the listed weight excludes external fat or bones, explain how to remove them before weighing.",
    "Dairy: specify the type and fat content (for example: whole milk, 2%, low-fat, nonfat, full-fat) when nutritionally relevant.",
    "Rice, pasta, grains and legumes: specify whether the quantity is dry, cooked or canned.",
    "For canned ingredients with discardable packing liquid, specify drained weight or weight including liquid.",
    "Cooking oils and fats: provide positive quantities and measurable units.",
    "Keep quantities and preparation instructions consistent with the specified ingredient form.",
    "Do not invent nutrition values or conversion factors.",
    "Respect existing preferences, allergies and clinical restrictions.",
  ];

  if (context.pediatric) {
    rules.push(spanish
      ? "En recetas pediátricas, identifica los ingredientes sin imponer restricciones de grasa para adultos."
      : "For pediatric recipes, identify ingredients without imposing adult fat restrictions.");
  }

  if (context.sodiumSensitive) {
    rules.push(spanish
      ? "Cuando la política clínica vigente lo requiera, especifica variantes adecuadas de sodio, sin asumir que la etiqueta demuestra cumplimiento."
      : "When existing clinical policy requires it, specify appropriate sodium variants without treating a label claim as proof of compliance.");
  }

  if (context.sugarSensitive) {
    rules.push(spanish
      ? "Cuando corresponda según la política clínica vigente, distingue los azúcares añadidos de los azúcares totales."
      : "When relevant under existing clinical policy, distinguish added sugars from total sugars.");
  }

  if (context.potassiumOrRenalSensitive) {
    rules.push(spanish
      ? "No introduzcas sustitutos de sal con potasio sin la autorización clínica correspondiente."
      : "Do not introduce potassium-based salt substitutes without appropriate clinical authorization.");
  }

  return rules.join("\n");
}

function normalizeSpecText(value: string): string {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const GROUND_MEAT = /\b(?:ground|minced|molid[oa]s?|picad[oa]s?)\b/;
const POULTRY = /\b(?:chicken|turkey|duck|goose|quail|pollo|pavo|pato|ganso|codorniz)\b/;
const MEAT = /\b(?:beef|pork|lamb|veal|bison|venison|res|cerdo|cordero|ternera|bisonte|venado)\b/;
const POULTRY_SOURCE = /\b(?:breast|thigh|mixed meat|mixed cuts|pechuga|muslo|mezcla de carne|mezcla de cortes)\b/;

/**
 * Formats bare ground-meat ratios like "93/7" or "85/15" into package-style
 * labels ("93% lean / 7% fat", or Spanish "93% magra / 7% grasa") while
 * remaining strictly idempotent and leaving non-ground-meat fractions untouched.
 */
export function formatGroundMeatLeanRatio(
  name: string,
  language?: "en" | "es",
): string {
  if (!name) return name;
  const norm = normalizeSpecText(name);
  if (!GROUND_MEAT.test(norm) || (!MEAT.test(norm) && !POULTRY.test(norm))) {
    return name;
  }
  const isSpanish = language
    ? language === "es"
    : /\b(?:molid[oa]s?|picad[oa]s?|res|cerdo|cordero|ternera|pollo|pavo|pechuga|muslo)\b/.test(norm);

  return name.replace(
    /\b(\d{2})\s*%?\s*\/\s*(\d{1,2})%?\b(?!\s*(?:lean|fat|magr[oa]|grasa))/gi,
    (full, leanStr: string, fatStr: string) => {
      const lean = Number(leanStr);
      const fat = Number(fatStr);
      if (!Number.isFinite(lean) || !Number.isFinite(fat) || lean < 50 || fat <= 0 || lean + fat !== 100) {
        return full;
      }
      return isSpanish
        ? `${lean}% magra / ${fat}% grasa`
        : `${lean}% lean / ${fat}% fat`;
    },
  );
}

function groundMeatRatio(
  text: string,
): "valid" | "missing" | "invalid" {
  const ratios = [...text.matchAll(
    /([+-]?\d+(?:[.,]\d+)?)\s*%?\s*\/\s*([+-]?\d+(?:[.,]\d+)?)\s*%?/g
  )];

  const lean = [...text.matchAll(
    /([+-]?\d+(?:[.,]\d+)?)\s*%\s*(?:lean|magr[oa])/g
  )];

  const fat = [...text.matchAll(
    /([+-]?\d+(?:[.,]\d+)?)\s*%\s*(?:fat|grasa)\b/g
  )];

  const number = (value: string) =>
    Number(value.replace(",", "."));

  const candidates: Array<[number, number]> =
    ratios.map(match => [
      number(match[1]), number(match[2])
    ]);

  if (lean.length && fat.length) {
    for (const l of lean) {
      for (const f of fat) {
        candidates.push([number(l[1]), number(f[1])]);
      }
    }
  }

  if (!candidates.length) {
    if (lean.length) {
      for (const match of lean) {
        const value = number(match[1]);
        candidates.push([value, 100 - value]);
      }
    } else if (fat.length) {
      for (const match of fat) {
        const value = number(match[1]);
        candidates.push([100 - value, value]);
      }
    } else {
      return "missing";
    }
  }

  const [firstLean, firstFat] = candidates[0];

  if (candidates.some(([l, f]) =>
    !Number.isFinite(l) ||
    !Number.isFinite(f) ||
    l <= 0 || l > 100 ||
    f < 0 || f >= 100 ||
    Math.abs(l + f - 100) > 1e-8 ||
    l !== firstLean || f !== firstFat
  )) return "invalid";

  if (lean.some(match => number(match[1]) !== firstLean) ||
      fat.some(match => number(match[1]) !== firstFat)) {
    return "invalid";
  }

  return "valid";
}

function validateGroundMeatSpecification(
  identity: string,
  text: string,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  if (!GROUND_MEAT.test(identity)) return;
  if (PREPARED_MEAT_PRODUCT.test(identity)) return;
  if (!MEAT.test(identity) && !POULTRY.test(identity)) {
    if (!/\b(?:meat|carne)\b/.test(text)) return;
    report("meat_species_missing");
    // Continue below so lean-to-fat ratio is also reported in the same pass.
  }

  const ratio = groundMeatRatio(text);

  if (ratio === "missing") {
    report("ground_meat_ratio_missing");
  } else if (ratio === "invalid") {
    report("ground_meat_ratio_invalid");
  }

  if (POULTRY.test(identity) && !POULTRY_SOURCE.test(text)) {
    report("ground_poultry_identity_missing");
  }
}

const MEAT_CUT = /\b(?:sirloin|tenderloin|filet mignon|ribeye|rib eye|round|flank|skirt|brisket|chuck|short ribs?|spare ribs?|loin|shoulder|shank|leg|porterhouse|t-bone|solomillo|lomo|filete de costilla|falda|costillas?|paleta|pierna|pecho|chambarete)\b/;

const POULTRY_CUT = /\b(?:breasts?|thighs?|drumsticks?|wings?|legs?|whole|pechugas?|muslos?|alas?|piernas?|enter[oa])\b/;

const SKIN_STATE = /\b(?:skinless|skin[- ]on|with skin|without skin|sin piel|con piel)\b/;

const BONE_STATE = /\b(?:boneless|bone[- ]in|with bone|without bone|deshuesad[oa]s?|sin hueso|con hueso)\b/;

const TRIM_STATE = /\b(?:untrimmed|trimmed|external fat removed|visible fat removed|fat cap intact|fat cap retained|separable lean only|sin grasa visible|sin grasa externa|grasa externa retirada|con grasa externa|grasa externa intacta)\b/;

const RAW_WEIGHT = /\b(?:raw|uncooked|before cooking|crud[oa]s?|sin cocinar|antes de cocinar)\b/;

const COOKED_WEIGHT = /\b(?:cooked|after cooking|cocid[oa]s?|cocinad[oa]s?|despues de cocinar)\b/;

const PREPARED_MEAT_PRODUCT = /\b(?:broth|stock|bouillon|sausage|bacon|ham|salami|pepperoni|jerky|deli meat|caldo|salchicha|tocino|jamon|chorizo)\b/;

function validateWholeMeatSpecification(
  identity: string,
  text: string,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  if (PREPARED_MEAT_PRODUCT.test(identity)) return;
  const unidentifiedWholeMeat =
    /\b(?:steak|roast|bistec|filete de carne)\b/.test(identity) &&
    !/\b(?:tuna|salmon|fish|swordfish|cauliflower|mushroom|tofu|vegetable|vegetables|atun|pescado|coliflor|hongos|verduras)\b/.test(identity);
  const unidentifiedGroundMeat =
    GROUND_MEAT.test(identity) && /\b(?:meat|carne)\b/.test(text);

  if (!MEAT.test(identity) && !POULTRY.test(identity)) {
    if (!unidentifiedWholeMeat && !unidentifiedGroundMeat) return;
    report("meat_species_missing");
    // Continue below so weight basis, cut, and trim state are all reported
    // in the same validation pass instead of being concealed until retry.
  }

  const raw = RAW_WEIGHT.test(text);
  const cooked = COOKED_WEIGHT.test(text);

  if (!raw && !cooked) {
    report("meat_weight_basis_missing");
  } else if (raw && cooked) {
    report("ingredient_form_conflict");
  }

  if (GROUND_MEAT.test(identity)) return;

  if (POULTRY.test(identity)) {
    const skinless = /\b(?:skinless|without skin|sin piel)\b/.test(text);
    const skinOn = /\b(?:skin[- ]on|with skin|con piel)\b/.test(text);
    const boneless = /\b(?:boneless|without bone|deshuesad[oa]s?|sin hueso)\b/.test(text);
    const boneIn = /\b(?:bone[- ]in|with bone|con hueso)\b/.test(text);

    if ((skinless && skinOn) || (boneless && boneIn)) {
      report("ingredient_form_conflict");
    }

    if (!POULTRY_CUT.test(text)) {
      report("meat_cut_missing");
    }

    if (!SKIN_STATE.test(text)) {
      report("poultry_skin_state_missing");
    }

    if (!BONE_STATE.test(text)) {
      report("meat_bone_state_missing");
    }

    return;
  }

  if (!MEAT_CUT.test(text)) {
    report("meat_cut_missing");
  }

  const trimmed = /\b(?:trimmed|external fat removed|visible fat removed|separable lean only|sin grasa visible|sin grasa externa|grasa externa retirada)\b/.test(text);
  const retained = /\b(?:untrimmed|fat cap intact|fat cap retained|con grasa externa|grasa externa intacta)\b/.test(text);

  if (trimmed && retained) {
    report("ingredient_form_conflict");
  }

  if (!TRIM_STATE.test(text)) {
    report("meat_trim_state_missing");
  }
}

const VARIABLE_FAT_DAIRY = /\b(?:milk|yogurt|yoghurt|cottage cheese|cream cheese|ricotta|sour cream|leche|yogur|requeson|queso crema|crema agria)\b/;

const NON_DAIRY = /\b(?:almond|soy|soya|oat|coconut|cashew|plant-based|almendra|avena|coco|vegetal|anacardo)\b/;

const DAIRY_FAT_SPEC = /\b(?:whole milk|whole fat|full[- ]fat|reduced[- ]fat|low[- ]fat|nonfat|fat[- ]free|skim|part[- ]skim|enter[oa]|descremad[oa]|semidescremad[oa]|baj[oa] en grasa|sin grasa)\b|(?:\b\d+(?:[.,]\d+)?\s*%)/;

const STAPLE = /\b(?:rice|pasta|noodles|lasagna|lasagne|spaghetti|macaroni|quinoa|barley|bulgur|couscous|lentils?|chickpeas?|beans?|arroz|fideos|lasana|espaguetis?|cebada|lentejas?|garbanzos?|frijoles?|alubias?|judias?)\b/;

const STAPLE_EXCLUSION = /\b(?:green beans|string beans|coffee beans|cocoa beans|vanilla beans|rice flour|rice vinegar|rice milk|bean sprouts|bean flour|harina|vinagre|ejotes|judias verdes|brotes)\b/;

const DRY_FORM = /\b(?:dry|dried|uncooked|sec[oa]s?|sin cocinar)\b/;

const CANNED_FORM = /\b(?:canned|tinned|enlatad[oa]s?|en conserva)\b/;

const DRAINED_FORM = /\b(?:drained|escurrid[oa]s?)\b/;

const UNDRAINED_FORM = /\b(?:undrained|not drained|un[- ]drained|with liquid|including liquid|sin escurrir|no escurrid[oa]s?|con liquido)\b/;

function validateDairySpecification(
  identity: string,
  text: string,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  if (!VARIABLE_FAT_DAIRY.test(identity)) return;
  if (NON_DAIRY.test(identity)) return;

  const fatText = text.replace(
    /\b\d+(?:[.,]\d+)?\s*%\s*(?:organic|natural|pure|organico|organica|puro|pura)\b/g,
    ""
  );
  const invalidPercentage = [...fatText.matchAll(
    /\b(\d+(?:[.,]\d+)?)\s*%/g
  )].some(match => Number(match[1].replace(",", ".")) > 100);

  if (invalidPercentage || !DAIRY_FAT_SPEC.test(fatText)) {
    report("dairy_fat_spec_missing");
  }
}

function validateStapleSpecification(
  identity: string,
  text: string,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  if (!STAPLE.test(identity)) return;
  if (STAPLE_EXCLUSION.test(identity)) return;

  const dry = DRY_FORM.test(text);
  const cooked = COOKED_WEIGHT.test(text);
  const canned = CANNED_FORM.test(text);

  if (!dry && !cooked && !canned) {
    report("staple_form_missing");
  }

  if (dry && (cooked || canned)) {
    report("ingredient_form_conflict");
  }
}

const DRAINABLE_CANNED_FOOD = /\b(?:beans?|chickpeas?|lentils?|peas|corn|tuna|salmon|sardines?|mackerel|olives?|frijoles?|alubias?|garbanzos?|lentejas?|guisantes?|maiz|atun|salmon|sardinas?|caballa|aceitunas?)\b/;

function validateCannedSpecification(
  identity: string,
  text: string,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  if (!CANNED_FORM.test(text)) return;
  if (!DRAINABLE_CANNED_FOOD.test(identity)) return;

  const undrained = UNDRAINED_FORM.test(text);
  const drained = DRAINED_FORM.test(
    text.replace(new RegExp(UNDRAINED_FORM.source, "g"), "")
  );

  if (!drained && !undrained) {
    report("canned_drain_state_missing");
  } else if (drained && undrained) {
    report("ingredient_form_conflict");
  }
}

const COOKING_FAT = /^(?:(?:extra[- ]virgin|virgin|refined|unrefined|pure|organic|unsalted|salted|melted)\s+)*(?:(?:olive|avocado|coconut|vegetable|canola|sesame|sunflower|peanut|grapeseed|corn|soybean)\s+oil|cooking oil|oil|butter|ghee|lard|shortening|aceite(?: de (?:oliva|aguacate|coco|canola|sesamo|girasol|maiz|soya|cacahuate))?|mantequilla|manteca)(?:\s*\([^)]*\))?$/;

const COOKING_FAT_UNITS = new Set([
  "g", "kg", "mg", "oz", "lb",
  "ml", "l", "tsp", "tbsp", "cup", "fl oz",
]);

function validateCookingFatSpecification(
  ingredient: IngredientSpecInput,
  report: (code: IngredientSpecFindingCode) => void,
): void {
  const identity = normalizeSpecText(ingredient.name)
    .replace(/[,;].*$/, "")
    .replace(/\s+(?:for cooking|for frying|for sauteing|as needed|divided|para cocinar|para freir|segun sea necesario)$/, "")
    .trim();

  if (!COOKING_FAT.test(identity)) return;

  const quantity = ingredient.quantity ?? ingredient.amount;
  const parsed = quantity === undefined
    ? null
    : parseMeasurementNumber(quantity);

  const unit = ingredientMeasurementUnit(ingredient.unit ?? "");

  const conflictingAmounts =
    ingredient.quantity !== undefined &&
    ingredient.amount !== undefined &&
    parseMeasurementNumber(ingredient.quantity) !==
      parseMeasurementNumber(ingredient.amount);

  if (
    parsed === null ||
    !Number.isFinite(parsed) ||
    parsed <= 0 ||
    !COOKING_FAT_UNITS.has(unit) ||
    conflictingAmounts
  ) {
    report("oil_measurement_missing");
  }
}

const REPAIR_HINTS: Record<
  IngredientSpecFindingCode,
  { en: string; es: string }
> = {
  meat_species_missing: {
    en: "Identify the meat species.",
    es: "Identifica la especie de la carne.",
  },
  ground_meat_ratio_missing: {
    en: "Specify the lean-to-fat ratio.",
    es: "Especifica la proporción de carne magra y grasa.",
  },
  ground_meat_ratio_invalid: {
    en: "Provide a consistent lean-to-fat ratio totaling 100.",
    es: "Proporciona una proporción coherente que sume 100.",
  },
  ground_poultry_identity_missing: {
    en: "Identify breast, thigh or mixed poultry meat.",
    es: "Identifica pechuga, muslo o mezcla de carne de ave.",
  },
  meat_cut_missing: {
    en: "Identify the specific meat cut (e.g., sirloin, tenderloin, ribeye, flank, loin, breast, thigh).",
    es: "Identifica el corte específico de carne (p. ej., solomillo, lomo, falda, filete de costilla, pechuga, muslo; no uses solo 'bistec').",
  },
  poultry_skin_state_missing: {
    en: "Specify whether the poultry includes skin.",
    es: "Especifica si la carne de ave incluye piel.",
  },
  meat_bone_state_missing: {
    en: "Specify whether the cut includes bones.",
    es: "Especifica si el corte incluye huesos.",
  },
  meat_trim_state_missing: {
    en: "Specify whether external fat is removed or retained.",
    es: "Especifica si se retira o conserva la grasa externa.",
  },
  meat_weight_basis_missing: {
    en: "Specify whether the listed weight is raw or cooked.",
    es: "Especifica si el peso corresponde al alimento crudo o cocido.",
  },
  dairy_fat_spec_missing: {
    en: "Specify the dairy fat content or variant.",
    es: "Especifica el contenido de grasa o la variante del lácteo.",
  },
  staple_form_missing: {
    en: "Specify whether the ingredient is dry, cooked or canned.",
    es: "Especifica si el ingrediente está seco, cocido o enlatado.",
  },
  ingredient_form_conflict: {
    en: "Resolve contradictory ingredient specifications.",
    es: "Resuelve las especificaciones contradictorias del ingrediente.",
  },
  canned_drain_state_missing: {
    en: "Specify whether the quantity includes packing liquid.",
    es: "Especifica si la cantidad incluye el líquido de conserva.",
  },
  oil_measurement_missing: {
    en: "Provide a positive quantity and measurable unit.",
    es: "Proporciona una cantidad positiva y una unidad medible.",
  },
};

/**
 * Returns identification findings without modifying ingredients.
 * An empty result is not proof of clinical or nutritional compliance.
 */
export function validateIngredientSpecifications(
  ingredients: readonly IngredientSpecInput[],
  context: IngredientSpecContext,
): IngredientSpecificationFinding[] {
  if (!appliesIngredientSpecification(context)) return [];

  const findings: IngredientSpecificationFinding[] = [];
  const language = context.language === "es" ? "es" : "en";

  ingredients.forEach((ingredient, ingredientIndex) => {
    const text = normalizeSpecText(ingredient.name);
    const specificationNotes = normalizeSpecText(ingredient.notes ?? "");
    const specificationText = [text, specificationNotes]
      .filter(Boolean)
      .join(" ");
    const plantBasedAlternative =
      /\b(?:plant[- ]based|vegan|meatless|vegetarian|vegano|vegana|vegetariano|vegetariana|carne vegetal)\b/.test(text);
    const reported = new Set<IngredientSpecFindingCode>();

    const report = (code: IngredientSpecFindingCode) => {
      if (reported.has(code)) return;
      reported.add(code);

      findings.push({
        ingredientIndex,
        ingredientName: ingredient.name,
        code,
        outcome: "repairable",
        repairHint: REPAIR_HINTS[code][language],
      });
    };

    if (!plantBasedAlternative) {
      validateGroundMeatSpecification(text, specificationText, report);
      validateWholeMeatSpecification(text, specificationText, report);
    }
    validateDairySpecification(text, specificationText, report);
    validateStapleSpecification(text, specificationText, report);
    validateCannedSpecification(text, specificationText, report);
    validateCookingFatSpecification(ingredient, report);
  });

  return findings;
}
