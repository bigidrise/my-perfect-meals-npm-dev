import type { UserProtocolEnvelope } from "./protocolEnvelope";

/**
 * Names, flavor notes, and restaurant menu listings are not complete ingredient
 * labels. These active profiles require verified ingredients before a product
 * or venue recommendation can be cleared.
 */
export function requiresVerifiedIngredientEvidence(envelope: UserProtocolEnvelope): boolean {
  const alphaGalMentioned = [
    ...envelope.dietaryIdentity,
    ...envelope.medicalHardLimits,
    ...envelope.medicalOptimization,
    ...(envelope.conditionGuidanceBlocks ?? []),
  ].some((value) => /alpha[\s-]*gal/i.test(value));
  const pregnancy = envelope.pregnancySupportContext;
  return Boolean(
    envelope.alphaGalContext?.active ||
    alphaGalMentioned ||
    envelope.allergies.length > 0 ||
    (pregnancy?.active && /^trimester-[123]$/.test(pregnancy.stage)),
  );
}

function isAlphaGalActive(envelope: UserProtocolEnvelope): boolean {
  if (envelope.alphaGalContext?.active) return true;
  return [
    ...envelope.dietaryIdentity,
    ...envelope.medicalHardLimits,
    ...envelope.medicalOptimization,
    ...(envelope.conditionGuidanceBlocks ?? []),
  ].some((value) => /alpha[\s-]*gal/i.test(value));
}

function isActivePregnancyTrimester(envelope: UserProtocolEnvelope): boolean {
  const pregnancy = envelope.pregnancySupportContext;
  return Boolean(pregnancy?.active && /^trimester-[123]$/.test(pregnancy.stage));
}

/**
 * Concise, profile-grounded product caution. Mentions Alpha-Gal, pregnancy,
 * allergens, or medical restrictions ONLY when actually active in the user's
 * resolved envelope. Never manufactures a safety clearance.
 */
export function buildPersonalizedProductCaution(envelope: UserProtocolEnvelope): string {
  const hasAllergies = envelope.allergies.length > 0;
  const hasAlphaGal = isAlphaGalActive(envelope);
  const hasPregnancy = isActivePregnancyTrimester(envelope);
  const hasClinical =
    envelope.medicalHardLimits.length > 0 ||
    (envelope.providerInterventions?.length ?? 0) > 0;

  if (!hasAllergies && !hasAlphaGal && !hasPregnancy) {
    return "Check the current ingredient list, nutrition label, and serving size before choosing.";
  }

  const checks: string[] = ["the current ingredient label"];
  if (hasAllergies || hasAlphaGal) checks.push("allergen and cross-contact statements");
  if (hasAlphaGal) checks.push("your Alpha-Gal restrictions");
  if (hasPregnancy) checks.push("your pregnancy safety requirements");
  if (hasClinical) checks.push("your active medical requirements");

  const joined =
    checks.length === 1
      ? checks[0]
      : checks.length === 2
        ? `${checks[0]} and ${checks[1]}`
        : `${checks.slice(0, -1).join(", ")}, and ${checks[checks.length - 1]}`;

  return `Check ${joined} before buying.`;
}

const SPANISH_ALLERGEN_LABELS: Record<string, string> = {
  shellfish: "mariscos",
  crustacean: "crustáceos",
  crustaceans: "crustáceos",
  mollusk: "moluscos",
  mollusks: "moluscos",
  peanut: "cacahuate (maní)",
  peanuts: "cacahuates (maní)",
  "tree nut": "fruto seco",
  "tree nuts": "frutos secos",
  treenut: "fruto seco",
  treenuts: "frutos secos",
  nuts: "frutos secos",
  dairy: "lácteos",
  milk: "leche",
  egg: "huevo",
  eggs: "huevos",
  wheat: "trigo",
  gluten: "gluten",
  soy: "soya",
  soya: "soya",
  soybean: "soya",
  soybeans: "soya",
  fish: "pescado",
  finfish: "pescado",
  sesame: "ajonjolí (sésamo)",
  mustard: "mostaza",
  celery: "apio",
  sulfites: "sulfitos",
  lupin: "altramuz",
  corn: "maíz",
  "alpha-gal": "carne de mamífero (alfa-gal)",
};

export function localizeAllergenList(
  allergies: string[],
  language: "en" | "es" = "en",
): string {
  if (language !== "es") return allergies.join(", ");
  return allergies
    .map((raw) => {
      const normalized = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
      return SPANISH_ALLERGEN_LABELS[normalized] ?? raw.trim();
    })
    .join(", ");
}

/**
 * Concise, actionable, bilingual confirmation guidance for restaurant and
 * externally prepared recommendations when full kitchen/menu ingredient
 * verification is unavailable. Never represents an unverified restaurant meal
 * as guaranteed safe.
 */
export function buildRestaurantVerificationNotice(
  envelope: UserProtocolEnvelope | undefined,
  language: "en" | "es" = "en",
): string | null {
  if (!envelope) return null;
  const parts: string[] = [];
  const es = language === "es";

  if (envelope.allergies.length > 0) {
    const list = localizeAllergenList(envelope.allergies, language);
    parts.push(
      es
        ? `Confirma con el personal del restaurante que este platillo no contiene ingredientes de ${list} (incluidas salsas, aderezos y aceites) y se prepara sin freidoras ni equipo compartido para evitar el contacto cruzado.`
        : `Confirm with restaurant staff that this dish contains no ${list} ingredients (including sauces, dressings, and cooking oils) and is prepared without shared fryers or shared equipment to avoid cross-contact.`,
    );
  }

  if (isAlphaGalActive(envelope)) {
    parts.push(
      es
        ? "Confirma con el personal del restaurante que este platillo no contiene carne de mamífero, caldo, sebo, gelatina ni derivados ocultos de mamíferos y evita el contacto cruzado."
        : "Confirm with restaurant staff that this dish contains no mammalian meat, broth, tallow, gelatin, or hidden mammalian-derived ingredients and avoids cross-contact.",
    );
  }

  if (isActivePregnancyTrimester(envelope)) {
    parts.push(
      es
        ? "Confirma con el personal del restaurante que todas las carnes, mariscos y huevos estén completamente cocidos a temperaturas seguras y que los lácteos y salsas sean pasteurizados."
        : "Confirm with restaurant staff that all meats, seafood, and eggs are fully cooked to safe temperatures and any dairy or sauces are pasteurized.",
    );
  }

  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * Prompt-level guidance for restaurant meal suitability evaluation so AI
 * excludes known allergens/incompatible ingredients, suggests practical
 * modifications, and never claims an unverified restaurant dish is guaranteed safe.
 */
export function buildRestaurantVerificationPromptRule(
  envelope: UserProtocolEnvelope | undefined,
  hasConfirmedMenu: boolean = false,
): string {
  if (!envelope || !requiresVerifiedIngredientEvidence(envelope)) return "";
  const rules: string[] = [
    "\nRESTAURANT SUITABILITY & VERIFICATION BOUNDARY (CRITICAL):",
    "- Exclude incompatible foods, not the customer. A restaurant that also serves an allergen (for example, shellfish) can still offer compatible dishes (such as chicken or compatible finfish) when they fit the customer's complete safety profile.",
    "- Exclude any dish containing known allergens or incompatible ingredients, and watch for hidden allergens in sauces, dressings, marinades, broths, cooking oils (e.g., peanut oil, sesame oil, fish sauce, oyster sauce, satay, pesto), toppings, and preparation methods.",
    "- Evaluate every proposed substitution or modification (in modifications, howToOrder.modify, and howToOrder.swap) against the customer's complete safety profile so a swap never introduces an allergen or restricted ingredient.",
    hasConfirmedMenu
      ? "- Distinguish confirmed menu items (from the provided official menu) from requested modifications. Phrase modifications as requests to ask restaurant staff and NEVER claim an unconfirmed modification is available."
      : "- Treat recommendations as suggested orders based on the restaurant's identity and cuisine — NOT confirmed current menu offerings. Phrase modifications as requests to ask restaurant staff (e.g., ask for sauce on the side, ask for a clean grill/pan, ask for olive oil instead of butter) and NEVER claim an unconfirmed dish or modification is guaranteed available.",
    "- Include shared fryer, shared grill/equipment, and cross-contact confirmation guidance where applicable. NEVER represent an unverified restaurant meal as 'guaranteed safe', '100% allergen-free', or 'completely free of cross-contact'.",
  ];
  if (envelope.allergies.length > 0) {
    rules.push(`- Active allergies to strictly exclude: ${envelope.allergies.join(", ")}.`);
  }
  if (isAlphaGalActive(envelope)) {
    rules.push("- Active Alpha-gal restriction: strictly exclude beef, pork, lamb, venison, gelatin, tallow, lard, beef/pork broth, and hidden mammalian-derived ingredients.");
  }
  if (isActivePregnancyTrimester(envelope)) {
    rules.push("- Active pregnancy food-safety restriction: strictly exclude raw/undercooked meat, seafood, or eggs, high-mercury fish, unpasteurized dairy/soft cheeses, and alcohol.");
  }
  return rules.join("\n");
}

/**
 * Appends concise restaurant staff confirmation guidance to a validated
 * restaurant meal's waiter script without duplicating existing text.
 */
export function mergeRestaurantVerificationScript(
  existingScript: string | undefined,
  envelope: UserProtocolEnvelope | undefined,
  language: "en" | "es" = "en",
): string | undefined {
  const notice = buildRestaurantVerificationNotice(envelope, language);
  if (!notice) return existingScript;
  const trimmed = existingScript?.trim() || "";
  if (!trimmed) return notice;
  if (trimmed.includes(notice)) return trimmed;
  return `${trimmed} ${notice}`;
}