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
    const list = envelope.allergies.join(", ");
    parts.push(
      es
        ? `Confirma con el personal del restaurante que este platillo no contiene ingredientes de ${list} y se prepara sin equipo compartido ni contacto cruzado.`
        : `Confirm with restaurant staff that this dish contains no ${list} ingredients and is prepared without shared equipment or cross-contact.`,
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
): string {
  if (!envelope || !requiresVerifiedIngredientEvidence(envelope)) return "";
  const rules: string[] = [
    "\nRESTAURANT SUITABILITY & VERIFICATION BOUNDARY (CRITICAL):",
    "- Exclude any dish containing known allergens or incompatible ingredients for this customer's active restrictions.",
    "- Only recommend real, supported menu options. Do NOT invent menu items or claim a restaurant offers modifications that have not been confirmed — phrase modifications as requests to ask restaurant staff (e.g., ask for sauce on the side, ask for separate grill/pan, ask for oil instead of butter).",
    "- Clearly treat unverified restaurant options as requiring staff confirmation. NEVER represent an unverified restaurant meal as 'guaranteed safe', '100% allergen-free', or 'completely free of cross-contact'.",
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