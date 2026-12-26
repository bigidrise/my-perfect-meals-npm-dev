/**
 * My Perfect Meals Whole-Food Standard
 *
 * One shared, versioned nutrition-quality policy for every human-food
 * recommendation surface. NOVA-style processing concepts are an input, not a
 * verdict: useful processed foods remain appropriate, purposeful nutrition
 * products require context, and unknown composition remains uncertain.
 */

export const WHOLE_FOOD_STANDARD_VERSION = "wfs-v1";
export const WHOLE_FOOD_PROMPT_MARKER = "WHOLE-FOOD STANDARD — WFS-V1";

export type WholeFoodClassification =
  | "preferred"
  | "appropriate"
  | "substitute_when_practical"
  | "purposeful_exception"
  | "uncertain";

export type WholeFoodPurpose =
  | "clinical"
  | "hypoglycemia"
  | "performance"
  | "accessibility"
  | "inadequate_intake"
  | "clinician_directed";

export interface WholeFoodCandidate {
  name?: string;
  description?: string;
  ingredients?: Array<string | { name?: string; item?: string }>;
  instructions?: string | string[];
  /** Set by product/label surfaces when the candidate is a packaged product. */
  isPackagedProduct?: boolean;
  /** Verified label text, when available. */
  ingredientLabel?: string[];
  /** Restaurant recipes are uncertain unless ingredients/preparation are verified. */
  preparationEvidence?: "verified" | "unknown";
}

export interface WholeFoodPolicyContext {
  purposes?: WholeFoodPurpose[];
  recommendationSurface?: string;
  /** True only when a reasonable stronger substitute is known to be available. */
  practicalAlternativeAvailable?: boolean;
  /** Required before a processed nutrition product can use a purpose exception. */
  purposefulNeed?: string;
}

export type WholeFoodReasonCode =
  | "WHOLE_OR_MINIMALLY_PROCESSED"
  | "USEFUL_PROCESSED_FOOD"
  | "UPF_PRODUCT_PATTERN"
  | "UPF_ADDITIVE_PATTERN"
  | "PURPOSEFUL_NUTRITION_EXCEPTION"
  | "INSUFFICIENT_CLASSIFICATION_EVIDENCE";

export interface WholeFoodDecision {
  policyVersion: typeof WHOLE_FOOD_STANDARD_VERSION;
  classification: WholeFoodClassification;
  confidence: "high" | "medium" | "low";
  reasonCode: WholeFoodReasonCode;
  reason: string;
  matchedTerms: string[];
  shouldSubstitute: boolean;
  shouldBlock: boolean;
  exceptionPurpose?: WholeFoodPurpose;
}

const PREFERRED_TERMS = [
  "fresh fruit", "fresh berries", "apple", "banana", "orange", "berries",
  "vegetable", "broccoli", "spinach", "kale", "carrot", "tomato",
  "beans", "lentils", "chickpeas", "egg", "chicken", "turkey", "beef",
  "salmon", "tuna", "fish", "shrimp", "oats", "quinoa", "brown rice",
  "sweet potato", "potato", "nuts", "seeds", "avocado", "olive oil",
];

const APPROPRIATE_PROCESSED_TERMS = [
  "frozen vegetables", "frozen fruit", "canned beans", "canned chickpeas",
  "canned lentils", "canned tuna", "canned salmon", "plain yogurt",
  "greek yogurt", "tofu", "tempeh", "nut butter", "peanut butter",
  "whole grain bread", "whole-grain bread", "whole wheat bread",
  "rolled oats", "cheese", "tomato paste", "unsweetened plant milk",
];

const NON_EXEMPTABLE_UPF_PRODUCT_TERMS = [
  "packaged snack cake", "snack cakes", "candy bar", "cheese puffs",
  "sugary soda", "soft drink", "frozen pizza", "instant noodle cup",
  "instant noodles seasoning packet", "processed cheese sauce",
  "packaged frosted cookie", "frosted toaster pastry",
  "toaster pastry", "chicken nuggets", "hot dog", "bologna",
  "energy drink", "sweetened breakfast cereal", "sugary cereal",
  "packaged cookies", "packaged chips",
];

const CONTEXTUAL_UPF_PRODUCT_TERMS = [
  "potato chips", "tortilla chips", "corn chips", "instant noodles",
  "processed meat", "deli meat", "pepperoni", "salami",
  "meal replacement shake", "protein shake", "protein bar",
  "sports drink", "electrolyte drink", "glucose gel", "glucose tablets",
  "oral nutrition supplement",
];

const PURPOSEFUL_PRODUCT_TERMS: Array<{
  term: string;
  purposes: WholeFoodPurpose[];
}> = [
  { term: "glucose gel", purposes: ["hypoglycemia", "performance"] },
  { term: "glucose tablets", purposes: ["hypoglycemia"] },
  { term: "oral nutrition supplement", purposes: ["clinical", "inadequate_intake", "clinician_directed"] },
  { term: "meal replacement shake", purposes: ["clinical", "accessibility", "inadequate_intake", "clinician_directed"] },
  { term: "protein shake", purposes: ["performance", "accessibility", "inadequate_intake"] },
  { term: "protein bar", purposes: ["performance", "accessibility", "inadequate_intake"] },
  { term: "sports drink", purposes: ["performance", "hypoglycemia"] },
  { term: "electrolyte drink", purposes: ["performance", "clinical", "clinician_directed"] },
];

const UPF_ADDITIVE_TERMS = [
  "high fructose corn syrup", "hydrogenated oil", "partially hydrogenated",
  "artificial flavor", "artificial colour", "artificial color",
  "modified food starch", "polysorbate", "sodium benzoate",
  "potassium sorbate", "carboxymethylcellulose", "maltodextrin",
];

function normalizeCandidate(candidate: WholeFoodCandidate): string {
  const ingredients = (candidate.ingredients ?? []).map((ingredient) =>
    typeof ingredient === "string"
      ? ingredient
      : ingredient.name ?? ingredient.item ?? "",
  );
  const instructions = Array.isArray(candidate.instructions)
    ? candidate.instructions
    : [candidate.instructions ?? ""];
  return [
    candidate.name ?? "",
    candidate.description ?? "",
    ...(candidate.ingredientLabel ?? []),
    ...ingredients,
    ...instructions,
  ].join(" ").toLowerCase().replace(/\s+/g, " ").trim();
}

function matched(text: string, terms: string[]): string[] {
  return terms.filter((term) => text.includes(term));
}

/** Products that a recipe can only contain by buying them or by deliberately making a version. */
const CURED_PRODUCT_TERMS = new Set(["pepperoni", "salami", "bologna", "hot dog", "processed meat", "deli meat"]);
const BOUGHT = "(?:store[- ]bought|packaged|pre[- ]?packaged|ready[- ]made|bagged|deli[- ]sliced|comprad[oa]s?)";

function escapeTerm(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The preparation itself says this component is being made, not opened. */
function describesMadeVersion(text: string, term: string): boolean {
  const t = escapeTerm(term);
  return new RegExp(
    `${t}[- ]style|estilo ${t}|(?:home[- ]?made|house[- ]made|from[- ]scratch) (?:(?:turkey|beef|chicken|vegan) )?${t}(?! (?:pizza|sandwich|calzone|roll))`,
  ).test(text);
}

/**
 * Text that counts as evidence of a packaged product.
 *
 * A recipe with its own ingredient list and method is judged by what has to be
 * bought, so a dish name ("Pepperoni Pizza", "Homemade Chicken Nuggets") is not
 * by itself a product. Menus, labels, packaged items and free text have no such
 * list, so all of their text still counts.
 */
function productEvidence(candidate: WholeFoodCandidate, allText: string): (term: string) => boolean {
  const rows = (candidate.ingredients ?? []).map((row: any) =>
    typeof row === "string" ? row : [row.name ?? row.item, row.notes, row.preparationNote].filter(Boolean).join(" "),
  ).join(" | ").toLowerCase();
  const method = [candidate.instructions ?? ""].flat().map(String).join(" ").toLowerCase();
  const isRecipe = rows.trim() !== "" && method.trim() !== "" && !candidate.isPackagedProduct &&
    !candidate.ingredientLabel?.length && candidate.preparationEvidence !== "unknown";
  if (!isRecipe) return (term) => allText.includes(term);
  // "shape into rounds to resemble pepperoni" compares; it does not add a product.
  const used = (term: string) => method.replace(new RegExp(
    `(?:resembl\\w+|mimic\\w*|imitat\\w+|shaped like|similar to) (?:(?:a|the|classic|traditional) )?${escapeTerm(term)}`, "g"), "");
  // "tofu, crumbled for pepperoni-style topping" says what an ingredient is for.
  const listed = (term: string) => rows.replace(new RegExp(
    `\\bfor (?:the )?(?:[a-z-]+ )?${escapeTerm(term)}[- ]style(?: (?:topping|slices|seasoning))?`, "g"), "").includes(term);
  return (term) => listed(term) ||
    new RegExp(`${BOUGHT} (?:[a-z-]+ )?${escapeTerm(term)}`).test(method) ||
    (CURED_PRODUCT_TERMS.has(term) && used(term).includes(term) && !describesMadeVersion(method, term));
}

const REQUESTED_CURED_FOOD = /\b(pepperoni|salami)\b|\b(?<=pizza de )peperoni\b/i;

/** The cured food a member asked for, unless they asked to leave it out. */
function requestedCuredFood(request: string): string | null {
  const match = REQUESTED_CURED_FOOD.exec(request);
  if (!match) return null;
  if (/\b(?:no|without|hold the|sin)\s+(?:\w+\s+)?(?:pepperoni|peperoni|salami)\b/i.test(request)) return null;
  return match[0].toLowerCase() === "salami" ? "salami" : "pepperoni";
}

/** Extra generation direction so the requested food stays in the dish. */
export function fromScratchComponentGuidance(request: string, dietaryIdentity: string[] = []): string {
  const food = requestedCuredFood(request);
  if (!food) return "";
  // The vegan check reads every word, so the wording matters as much as the food.
  const veganWording = dietaryIdentity.some(diet => diet.trim().toLowerCase() === "vegan")
    ? `\n- VEGAN WORDING: every time, in ingredients and every direction, write "plant-based cheese" in full (including "until the plant-based cheese melts") and never a cheese variety name. Never write "cheese" or "${food}" on its own, and never "resembling ${food}".`
    : "";
  return `REQUESTED COMPONENT — KEEP THE DISH: the member asked for ${food}. Do not replace it with plain chicken, tofu, sausage or vegetables.
Make a ${food}-style topping from scratch and call it "${food}-style" in the directions.
- Never list "${food}" itself as an ingredient and never use a packaged cured product. List every component of the topping by its own name with an exact measurement.
- Choose a base that satisfies every dietary, allergy, cultural and clinical rule above. Those rules override this direction.
- When those rules allow meat, make the topping from meat. Use a plant base only when a rule requires it.
- Name ground poultry completely, for example "raw ground turkey breast, 93% lean".
- If pork is not allowed, write the permitted source every single time you use the word, in the dish name, description and every direction ("Turkey ${food}-style Pizza", "turkey ${food}-style slices").
- Do not compare the topping with the product: never write "to resemble ${food}" or "to mimic ${food}". Say "thin ${food}-style rounds".
- The directions must cover seasoning and shaping the topping, cooking it safely, assembling the dish and baking it.
- If no version is compatible, say plainly that the topping is a different food and do not call it ${food}.${veganWording}`;
}

/**
 * Says what the topping really is. Returns the description unchanged when the
 * request did not name a cured food or the recipe lists a product by that name.
 */
export function withSubstitutionNotice(
  meal: { name?: string; description?: string; ingredients?: any[]; instructions?: string | string[] },
  request: string,
  language?: string,
): string {
  const description = meal.description ?? "";
  const food = requestedCuredFood(request);
  if (!food) return description;
  const rows = JSON.stringify(meal.ingredients ?? []).toLowerCase();
  const method = [meal.instructions ?? ""].flat().map(String).join(" ").toLowerCase();
  if (rows.includes(food) && !describesMadeVersion(rows, food)) return description;
  const made = describesMadeVersion(`${meal.name ?? ""} ${description} ${method} ${rows}`.toLowerCase(), food);
  const spanish = language?.toLowerCase().startsWith("es");
  // No food names here: later dietary scans read the description too, and an
  // unqualified name would be read as the product itself.
  const notice = made
    ? spanish
      ? "La cobertura se prepara desde cero con los ingredientes indicados; no es un embutido envasado."
      : "The topping is made from scratch from the listed ingredients; it is not a packaged cured meat."
    : spanish
      ? "Esta versión usa una cobertura distinta a la solicitada."
      : "This version uses a different topping from the one you asked for.";
  return description.includes(notice) ? description : `${description} ${notice}`.trim();
}

export function evaluateWholeFoodCandidate(
  candidate: WholeFoodCandidate,
  context: WholeFoodPolicyContext = {},
): WholeFoodDecision {
  const text = normalizeCandidate(candidate);
  const purposes = new Set(context.purposes ?? []);
  // A recipe's shake identity is not evidence of a processed nutrition product.
  // Retain product rules when a shake is an ingredient, appears in label evidence,
  // or the caller explicitly identifies the candidate as a packaged product.
  const proteinShakeProductEvidence = candidate.isPackagedProduct === true ||
    normalizeCandidate({
      ingredients: candidate.ingredients,
      ingredientLabel: candidate.ingredientLabel,
    }).includes("protein shake");
  const isProduct = productEvidence(candidate, text);
  const matchesProduct = (term: string) =>
    isProduct(term) && (term !== "protein shake" || proteinShakeProductEvidence);

  const productMatches = NON_EXEMPTABLE_UPF_PRODUCT_TERMS.filter(isProduct);
  if (productMatches.length > 0) {
    const shouldBlock = context.practicalAlternativeAvailable !== false;
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "substitute_when_practical",
      confidence: "high",
      reasonCode: "UPF_PRODUCT_PATTERN",
      reason: "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used.",
      matchedTerms: productMatches,
      shouldSubstitute: shouldBlock,
      shouldBlock,
    };
  }

  const additiveMatches = matched(text, UPF_ADDITIVE_TERMS);
  const purposefulProduct = PURPOSEFUL_PRODUCT_TERMS.find((product) =>
    matchesProduct(product.term),
  );
  const exceptionPurpose = purposefulProduct?.purposes.find((purpose) =>
    purposes.has(purpose),
  );
  const hasDocumentedPurpose = Boolean(exceptionPurpose && context.purposefulNeed?.trim());

  if (additiveMatches.length >= 2 && !hasDocumentedPurpose) {
    const shouldBlock = context.practicalAlternativeAvailable !== false;
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "substitute_when_practical",
      confidence: "medium",
      reasonCode: "UPF_ADDITIVE_PATTERN",
      reason: "Multiple industrial additive markers suggest an ultra-processed formulation.",
      matchedTerms: additiveMatches,
      shouldSubstitute: shouldBlock,
      shouldBlock,
    };
  }

  if (purposefulProduct && hasDocumentedPurpose && exceptionPurpose) {
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "purposeful_exception",
      confidence: additiveMatches.length >= 2 ? "medium" : "high",
      reasonCode: "PURPOSEFUL_NUTRITION_EXCEPTION",
      reason: `This processed nutrition product is justified for ${exceptionPurpose.replaceAll("_", " ")} use: ${context.purposefulNeed}.`,
      matchedTerms: [purposefulProduct.term, ...additiveMatches],
      shouldSubstitute: false,
      shouldBlock: false,
      exceptionPurpose,
    };
  }

  const contextualProductMatches = CONTEXTUAL_UPF_PRODUCT_TERMS.filter(matchesProduct);
  if (contextualProductMatches.length > 0 || (candidate.isPackagedProduct && additiveMatches.length > 0)) {
    const shouldBlock = context.practicalAlternativeAvailable !== false;
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "substitute_when_practical",
      confidence: contextualProductMatches.length > 0 ? "high" : "medium",
      reasonCode: additiveMatches.length > 0 ? "UPF_ADDITIVE_PATTERN" : "UPF_PRODUCT_PATTERN",
      reason: purposefulProduct
        ? "A processed nutrition product was identified without a documented matching need."
        : "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
      matchedTerms: [...contextualProductMatches, ...additiveMatches],
      shouldSubstitute: shouldBlock,
      shouldBlock,
    };
  }

  const appropriateMatches = matched(text, APPROPRIATE_PROCESSED_TERMS);
  if (candidate.preparationEvidence === "unknown") {
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "uncertain",
      confidence: "low",
      reasonCode: "INSUFFICIENT_CLASSIFICATION_EVIDENCE",
      reason: "Restaurant ingredients and preparation were not verified, so processing classification remains uncertain.",
      matchedTerms: [],
      shouldSubstitute: false,
      shouldBlock: false,
    };
  }
  if (appropriateMatches.length > 0) {
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "appropriate",
      confidence: "high",
      reasonCode: "USEFUL_PROCESSED_FOOD",
      reason: "This is a nutritionally useful processed food, not a product that should be rejected merely because it was processed.",
      matchedTerms: appropriateMatches,
      shouldSubstitute: false,
      shouldBlock: false,
    };
  }

  if (candidate.isPackagedProduct && (candidate.ingredientLabel?.length ?? 0) === 0) {
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "uncertain",
      confidence: "low",
      reasonCode: "INSUFFICIENT_CLASSIFICATION_EVIDENCE",
      reason: "This packaged product cannot be classified confidently without a verified ingredient label.",
      matchedTerms: [],
      shouldSubstitute: false,
      shouldBlock: false,
    };
  }

  const preferredMatches = matched(text, PREFERRED_TERMS);
  if (preferredMatches.length >= 2) {
    return {
      policyVersion: WHOLE_FOOD_STANDARD_VERSION,
      classification: "preferred",
      confidence: "medium",
      reasonCode: "WHOLE_OR_MINIMALLY_PROCESSED",
      reason: "The recommendation is anchored by recognizable whole or minimally processed foods.",
      matchedTerms: preferredMatches,
      shouldSubstitute: false,
      shouldBlock: false,
    };
  }

  return {
    policyVersion: WHOLE_FOOD_STANDARD_VERSION,
    classification: "uncertain",
    confidence: "low",
    reasonCode: "INSUFFICIENT_CLASSIFICATION_EVIDENCE",
    reason: "There is not enough reliable ingredient or preparation evidence to claim a processing classification.",
    matchedTerms: [],
    shouldSubstitute: false,
    shouldBlock: false,
  };
}

export function buildWholeFoodStandardPrompt(
  context: WholeFoodPolicyContext = {},
): string {
  const purposes = context.purposes?.length
    ? `Potentially relevant purposes: ${context.purposes.join(", ")}. A processed product is an exception only when it directly serves one of these purposes.`
    : "No purposeful processed-product exception has been established.";

  return `
${WHOLE_FOOD_PROMPT_MARKER} — ALWAYS-ON PLATFORM NUTRITION QUALITY POLICY:
- Prefer recognizable whole and minimally processed foods.
- Appropriate processed foods are allowed and must not be rejected merely for being processed: frozen produce, canned beans or fish, plain yogurt, tofu, minimally processed cheese, nut butter, and appropriate whole-grain products.
- When a clearly ultra-processed product has a practical, nutritionally stronger alternative that preserves the requested dish, culture, accessibility, and nutrition purpose, use the stronger alternative.
- Do not turn culturally authentic food into a generic Western health-food substitute. Preserve dish identity and culturally essential ingredients; improve product form only when practical.
- Clinical safety, allergies, authorized medical nutrition, dietary identity, GLP-1 tolerance, hypoglycemia treatment, and legitimate performance fueling always take precedence.
- Learned tastes and convenience preferences may choose among compliant options but cannot authorize an ultra-processed default.
- If product ingredients or restaurant preparation are unknown, label the classification uncertain internally; never invent processing certainty.
- Purposeful exceptions include clinically directed products, hypoglycemia treatment, performance fuel, accessibility support, and inadequate-intake support when genuinely required.
${purposes}`.trim();
}

export function appendWholeFoodStandardPrompt(
  prompt: string,
  context: WholeFoodPolicyContext = {},
): string {
  if (prompt.includes(WHOLE_FOOD_PROMPT_MARKER)) return prompt;
  return `${prompt}\n\n${buildWholeFoodStandardPrompt(context)}`;
}
