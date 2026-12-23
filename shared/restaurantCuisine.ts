/** Restaurant-specific culinary intent. This is not a clinical/safety contract. */
export interface RestaurantCuisineContext {
  saved: string | null;
  explicit: string | null;
  observed: string | null;
  displayLanguage: string;
  note: string | null;
}

export function normalizeRestaurantCuisine(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase().replace(/[_/–—-]+/g, " ").replace(/\s+/g, " ");
  if (!text || ["unknown", "unsure", "auto", "none", "not set", "other"].includes(text)) return null;
  const aliases: Record<string, string> = {
    "chinese american": "chinese-american", "american chinese": "chinese-american",
    "american casual": "american", "fast casual american": "american",
    "bbq american smokehouse": "american", "burger": "american",
    "japanese sushi": "japanese",
  };
  return aliases[text] || text;
}

export function restaurantCuisineNote(context: Omit<RestaurantCuisineContext, "note">): string | null {
  const { saved, explicit, observed } = context;
  if (explicit && observed && explicit !== observed) {
    return `You requested ${explicit} cuisine, but this restaurant is classified as ${observed}. We cannot confirm matching dishes here. Choose another restaurant or change the cuisine for this request. Your profile has not been changed.`;
  }
  if (!explicit && saved && observed && saved !== observed) {
    return `Your saved cuisine preference is ${saved}. This restaurant is classified as ${observed}, so recommendations stay within its menu rather than inventing ${saved} dishes. You can choose another restaurant or request a different cuisine.`;
  }
  if (!observed) return "This restaurant's cuisine could not be verified. Any suggestions are unverified ideas, not confirmation of its current menu. Confirm availability and ingredients with the venue.";
  return null;
}

const SPANISH_CUISINE_LABELS: Record<string, string> = {
  "american": "estadounidense",
  "soul food": "afroamericana (Soul Food)",
  "mexican": "mexicana",
  "italian": "italiana",
  "indian": "india",
  "chinese": "china",
  "chinese-american": "chino-estadounidense",
  "japanese": "japonesa",
  "mediterranean": "mediterránea",
  "thai": "tailandesa",
  "korean": "coreana",
  "middle eastern": "de Oriente Medio",
  "greek": "griega",
  "french": "francesa",
  "caribbean": "caribeña",
  "vietnamese": "vietnamita",
  "ethiopian": "etíope",
  "fast food burger": "hamburguesería de comida rápida",
  "fast casual mexican": "comida mexicana informal",
  "fast food mexican": "comida rápida mexicana",
  "fast food chicken": "comida rápida especializada en pollo",
  "fast casual american": "comida estadounidense informal",
  "burger": "hamburguesería",
  "sandwich sub": "sandwichería",
  "cafe coffee shop": "cafetería",
  "bbq american smokehouse": "barbacoa estadounidense",
  "american casual": "comida estadounidense informal",
  "buffet style dining": "bufé",
  "buffet": "bufé",
};

/** Display translation only; never changes culinary intent. */
export function getSpanishCuisineDisplay(value: string): string {
  return Object.prototype.hasOwnProperty.call(SPANISH_CUISINE_LABELS, value)
    ? SPANISH_CUISINE_LABELS[value]
    : value;
}

export function localizedRestaurantCuisineNote(
  context: Omit<RestaurantCuisineContext, "note">,
  language: string,
): string | null {
  if (language.split("-")[0].toLowerCase() !== "es") {
    return restaurantCuisineNote(context);
  }

  const { saved, explicit, observed } = context;

  const label = getSpanishCuisineDisplay;

  if (explicit && observed && explicit !== observed) {
    return `Solicitaste cocina ${label(explicit)}, pero este restaurante está clasificado como ${label(observed)}. No podemos confirmar que haya platos que coincidan con tu solicitud. Elige otro restaurante o cambia el tipo de cocina para esta solicitud. Tu perfil no se ha modificado.`;
  }

  if (!explicit && saved && observed && saved !== observed) {
    return `Tu preferencia culinaria guardada es ${label(saved)}. Este restaurante está clasificado como ${label(observed)}, por lo que las recomendaciones respetan su menú en lugar de inventar platos de cocina ${label(saved)}. Puedes elegir otro restaurante o solicitar un tipo de cocina diferente.`;
  }

  if (!observed) {
    return "No se pudo verificar el tipo de cocina de este restaurante. Las sugerencias son ideas no verificadas, no una confirmación de su menú actual. Confirma la disponibilidad y los ingredientes con el establecimiento.";
  }

  return null;
}

export function restaurantCuisinePrompt(context?: RestaurantCuisineContext): string {
  if (!context) return "";
  return [
    "RESTAURANT CUISINE AUTHORITY (never overrides allergies, dietary or physician-directed restrictions):",
    `Saved cuisine guidance: ${context.saved || "not set"} (soft preference only).`,
    `Explicit cuisine for this action: ${context.explicit || "not set"}.`,
    `Observed restaurant cuisine: ${context.observed || "unknown; do not infer American"}.`,
    "An explicit action takes precedence over saved cuisine, but never invent dishes unsupported by this restaurant.",
    "Chinese and Chinese-American are distinct. Never silently substitute one for the other.",
    context.explicit
      ? `Each returned meal/selection MUST include a cuisine field equal to "${context.explicit}". Return no recommendations if this cannot be satisfied. Do not relabel a foreign dish to claim compliance.`
      : "Use the saved preference where the actual restaurant supports it, without excluding the user's choice of a different restaurant.",
    context.note || "",
  ].filter(Boolean).join("\n");
}

// Bounded contradictions supplement (not replace) the model's structured cuisine
// declaration. They are deliberately not a claim of independent authenticity.
const unmistakableDishFamilies: Array<[RegExp, string[]]> = [
  [/\b(?:cheeseburger|hamburger|hot dog|turkey club|caesar salad|mac(?:aroni)? and cheese)\b/i, ["american"]],
  [/\b(?:burrito|quesadilla|enchilada)\b/i, ["mexican"]],
  [/\b(?:spaghetti carbonara|fettuccine alfredo|lasagna)\b/i, ["italian"]],
  [/\b(?:sashimi|nigiri)\b/i, ["japanese"]],
];

export function restaurantMealHonorsCuisine(meal: any, context?: RestaurantCuisineContext): boolean {
  if (!context?.explicit) return true;
  const candidate = meal?.meal && typeof meal.meal === "object" ? meal.meal : meal;
  const declared = normalizeRestaurantCuisine(meal?.cuisine ?? candidate?.cuisine);
  if (declared !== context.explicit) return false;
  const name = String(candidate?.name ?? "");
  if (context.explicit === "chinese" && (/\b(?:rou jia mo|roujiamo)\b/i.test(name) || /肉夹馍/.test(name))) {
    return true; // "Chinese hamburger" is also a legitimate translation of rou jia mo.
  }
  return !unmistakableDishFamilies.some(([pattern, cuisines]) =>
    pattern.test(name) && !cuisines.includes(context.explicit!));
}

export interface RestaurantResultContext {
  owner: string;
  saved: string | null;
  explicit: string | null;
}

export function restaurantResultContextMatches(
  previous: RestaurantResultContext | undefined,
  current: RestaurantResultContext,
): boolean {
  return Boolean(previous && previous.owner === current.owner &&
    normalizeRestaurantCuisine(previous.saved) === normalizeRestaurantCuisine(current.saved) &&
    normalizeRestaurantCuisine(previous.explicit) === normalizeRestaurantCuisine(current.explicit));
}
