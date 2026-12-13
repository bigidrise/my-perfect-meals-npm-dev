/**
 * Deterministic bilingual food recognition.
 *
 * Recognition vocabulary only. This module does not authorize meals,
 * modify ingredients, grant overrides, or replace safety enforcement.
 *
 * Recognition is independent of the selected interface language.
 */

const FOOD_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "peanut": ["cacahuate", "cacahuete", "mani"],
  "peanuts": ["cacahuates", "cacahuetes", "manies", "manis"],
  "peanut butter": [
    "mantequilla de mani",
    "mantequilla de cacahuate",
    "mantequilla de cacahuete",
    "crema de cacahuate",
    "crema de cacahuete",
    "crema de mani",
  ],
  "shrimp": ["camaron", "camarones", "gamba", "gambas"],
  "prawn": ["langostino", "langostinos"],
  "crab": ["cangrejo", "cangrejos", "jaiba", "jaibas"],
  "lobster": ["langosta", "langostas"],
  "clam": ["almeja", "almejas"],
  "mussel": ["mejillon", "mejillones"],
  "oyster": ["ostra", "ostras", "ostion", "ostiones"],
  "scallop": ["vieira", "vieiras"],
  "squid": ["calamar", "calamares"],
  "octopus": ["pulpo", "pulpos"],
  "shellfish": ["marisco", "mariscos"],
  "fish": ["pescado", "pescados"],
  "salmon": ["salmon"],
  "tuna": ["atun"],
  "cod": ["bacalao"],
  "hake": ["merluza"],
  "crayfish": ["cangrejo de rio", "cangrejos de rio"],
  "trout": ["trucha", "truchas"],
  "sardine": ["sardina", "sardinas"],
  "anchovy": ["anchoa", "anchoas", "boqueron", "boquerones"],
  "milk": ["leche"],
  "condensed milk": ["leche condensada"],
  "evaporated milk": ["leche evaporada"],
  "dairy": ["lacteo", "lacteos"],
  "cheese": ["queso", "quesos"],
  "cream cheese": ["queso crema"],
  "butter": ["mantequilla"],
  "cream": ["crema", "nata"],
  "whey": ["suero de leche", "lactosuero"],
  "casein": ["caseina"],
  "lactose": ["lactosa"],
  "yogurt": ["yogur", "yogures"],
  "egg": ["huevo"],
  "eggs": ["huevos"],
  "egg white": ["clara de huevo", "claras de huevo"],
  "egg yolk": ["yema de huevo", "yemas de huevo"],
  "mayonnaise": ["mayonesa"],
  "almond": ["almonds", "almendra", "almendras"],
  "almonds": ["almond", "almendra", "almendras"],
  "walnut": ["walnuts", "nuez", "nueces"],
  "walnuts": ["walnut", "nuez", "nueces"],
  "cashew": ["cashews", "anacardo", "anacardos", "marañon", "marañones", "maranon", "maranones"],
  "cashews": ["cashew", "anacardo", "anacardos", "marañon", "marañones", "maranon", "maranones"],
  "pistachio": ["pistachios", "pistacho", "pistachos"],
  "pistachios": ["pistachio", "pistacho", "pistachos"],
  "hazelnut": ["avellana", "avellanas"],
  "pecan": ["pecans", "pacana", "pacanas", "pecana", "pecanas"],
  "pecans": ["pecan", "pacana", "pacanas", "pecana", "pecanas"],
  "pine nut": ["piñon", "piñones", "pinon", "pinones"],
  "chestnut": ["castaña", "castañas", "castana", "castanas"],
  "soy": ["soja", "soya"],
  "wheat": ["trigo"],
  "barley": ["cebada"],
  "rye": ["centeno"],
  "sesame": ["sesamo", "ajonjoli"],
  "mustard": ["mostaza"],
  "celery": ["apio"],
  "corn": ["maiz"],
  "chicken": ["pollo", "gallina"],
  "turkey": ["pavo"],
  "beef": ["carne de res", "carne de vacuno", "carne de bovino"],
  "pork": ["cerdo", "carne de cerdo", "puerco", "chancho", "cochino"],
  "lamb": ["cordero"],
  "veal": ["ternera"],
  "duck": ["pato"],
  "venison": ["venado"],
  "bison": ["bisonte"],
  "rabbit": ["conejo"],
  "quail": ["codorniz"],
  "bacon": ["tocino", "panceta"],
  "ham": ["jamon"],
  "sausage": ["salchicha", "salchichas", "salchichon", "salchichones"],
  "pepperoni": ["peperoni"],
  "lard": ["manteca de cerdo", "grasa de cerdo"],
  "pork fat": ["grasa de cerdo", "grasa de puerco"],
  "bone broth": ["caldo de huesos"],
  "gelatin": ["gelatina"],
  apple: ["apples", "manzana", "manzanas"],
  apples: ["apple", "manzana", "manzanas"],
  manzana: ["apple", "apples", "manzanas"],
  manzanas: ["apple", "apples", "manzana"],
  "oat": ["oats", "avena"],
  "oats": ["oat", "avena"],
  "coconut": ["coco"],
  "rice": ["arroz"],
  "pea": ["peas", "guisante", "guisantes", "chicharo", "chicharos", "arveja", "arvejas"],
  "peas": ["pea", "guisante", "guisantes", "chicharo", "chicharos", "arveja", "arvejas"],
  "hemp": ["cáñamo", "cañamo", "canamo"],
  "sunflower": ["girasol"],
  "pumpkin": ["calabaza"],
  "flax": ["linaza"],
};

/**
 * Fold case and acute accents for recognition.
 * Preserve Spanish n-tilde as a distinct letter.
 */
export function normalizeFoodRecognitionText(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[áéíóúü]/g, letter =>
      ({ "á": "a", "é": "e", "í": "i",
         "ó": "o", "ú": "u", "ü": "u" })[letter] ?? letter
    )
    .trim();
}

/**
 * Return known aliases without removing the original term.
 * No category inference or authorization is performed.
 */
export function expandFoodRecognitionTerms(
  terms: readonly string[],
): string[] {
  const expanded = new Set<string>();

  for (const term of terms) {
    expanded.add(term);
    const key = normalizeFoodRecognitionText(term);

    if (Object.prototype.hasOwnProperty.call(FOOD_ALIASES, key)) {
      for (const alias of FOOD_ALIASES[key]) {
        expanded.add(alias);
      }
    }
  }

  return Array.from(expanded);
}

/**
 * Match complete food terms using Unicode-aware boundaries.
 * Recognition only: callers retain responsibility for compound
 * ingredients, negation, dietary context and authorization.
 */
/**
 * Bidirectional culinary recognition for identity and intent consumers.
 * Existing safety recognition expansion remains unchanged.
 * Aliases establish recognition, not ingredient or safety authorization.
 */
const CULINARY_COMPONENT_GROUPS: readonly (readonly string[])[] = [
  ["lasagna", "lasagne", "lasaña"],
  ["pasta sheets", "lasagna sheets", "laminas de pasta", "laminas de lasaña"],
  ["ground beef", "minced beef", "carne molida de res", "carne picada de res", "carne picada de vacuno"],
  ["tomato sauce", "salsa de tomate"],
  ["tomato", "tomatoes", "tomate", "tomates"],
  ["cottage cheese", "queso cottage"],
  ["parmesan", "parmesano"],
  ["ricotta", "queso ricotta"],
  ["spinach", "espinaca", "espinacas"],
  ["onion", "onions", "cebolla", "cebollas"],
  ["garlic", "ajo"],
  ["basil", "albahaca"],
  ["parsley", "perejil"],
  ["layers", "capas"],
  ["layered", "en capas"],
  ["creamy", "cremoso", "cremosa"],
  ["savory", "salado", "salada"],
  ["lettuce", "lechuga"],
  ["potato", "potatoes", "papa", "papas", "patata", "patatas"],
  ["pasta", "pasta"],
  ["salad", "ensalada"],
  ["stew", "estofado", "guiso"],
  ["soup", "sopa"],
  ["stock", "caldo"],
  ["okra", "quimbombo"],
];

export function expandCulinaryRecognitionTerms(
  terms: readonly string[],
): string[] {
  const expanded = new Set<string>(expandFoodRecognitionTerms(terms));
  for (const term of terms) {
    const normalized = normalizeFoodRecognitionText(term);
    for (const group of CULINARY_COMPONENT_GROUPS) {
      if (group.some(alias => normalizeFoodRecognitionText(alias) === normalized)) {
        group.forEach(alias => expanded.add(alias));
      }
    }
  }
  for (const term of terms) {
    const normalized = normalizeFoodRecognitionText(term);
    if (!normalized) continue;
    for (const [canonical, aliases] of Object.entries(FOOD_ALIASES)) {
      if (aliases.some(alias =>
        normalizeFoodRecognitionText(alias) === normalized
      )) {
        expanded.add(canonical);
      }
    }
  }
  return Array.from(expanded);
}

export function normalizeCulinaryWords(value: string): string {
  return normalizeFoodRecognitionText(value)
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function containsFoodRecognitionTerm(
  text: string,
  term: string,
): boolean {
  const normalizedText = normalizeFoodRecognitionText(text);
  const normalizedTerm = normalizeFoodRecognitionText(term);

  if (!normalizedTerm) return false;

  const escaped = normalizedTerm.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );

  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}\\p{M}_])${escaped}(?![\\p{L}\\p{N}\\p{M}_])`,
    "u",
  );

  return pattern.test(normalizedText);
}

/**
 * Explicit Spanish plant compound recognition.
 *
 * Produces a recognition-only view compatible with existing
 * English compound masking rules. Original ingredients remain
 * unchanged. Unrecognized compounds remain visible.
 */
const SPANISH_PLANT_SOURCES: Readonly<Record<string, string>> = {
  "almendra": "almond",
  "almendras": "almond",
  "soja": "soy",
  "soya": "soy",
  "avena": "oat",
  "coco": "coconut",
  "arroz": "rice",
  "anacardo": "cashew",
  "anacardos": "cashew",
  "marañon": "cashew",
  "marañones": "cashew",
  "mani": "peanut",
  "cacahuate": "peanut",
  "cacahuates": "peanut",
  "cacahuete": "peanut",
  "cacahuetes": "peanut",
  "avellana": "hazelnut",
  "avellanas": "hazelnut",
  "pistacho": "pistachio",
  "pistachos": "pistachio",
  "nuez": "walnut",
  "nueces": "walnut",
  "girasol": "sunflower",
};

export function normalizeSpanishPlantCompounds(
  value: string,
): string {
  const text = normalizeFoodRecognitionText(value);

  const sources = Object.keys(SPANISH_PLANT_SOURCES)
    .sort((a, b) => b.length - a.length)
    .join("|");

  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}\\p{M}_])(leche|mantequilla|crema|queso|yogur|yogurt)[ \\t]+de[ \\t]+(${sources})(?![\\p{L}\\p{N}\\p{M}_])`,
    "gu",
  );

  const products: Record<string, string> = {
    leche: "milk",
    mantequilla: "butter",
    crema: "cream",
    queso: "cheese",
    yogur: "yogurt",
    yogurt: "yogurt",
  };

  return text
    .replace(
      /(?<![\p{L}\p{N}\p{M}_])mantequilla[ \t]+de[ \t]+manzanas?(?![\p{L}\p{N}\p{M}_])/gu,
      "apple butter",
    )
    .replace(pattern, (_, product, source) =>
    `${SPANISH_PLANT_SOURCES[source]} ${products[product]}`
  );
}
