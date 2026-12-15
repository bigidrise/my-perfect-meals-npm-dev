/**
 * Strip omission/negation directives from ordering instructions or modifications
 * so an instruction to omit an allergen ("no peanuts", "without shellfish",
 * "sin mariscos") is NOT mistaken for an instruction to consume it, while
 * keeping any added or replacement foods intact for safety validation.
 */
export function stripOmissionPhrases(text: string): string {
  if (!text) return "";
  return text
    // Never let an omission clause swallow a subsequent positive food action.
    .replace(/\s+(?:(?:and|but|then|y|pero|luego)\s+)?(?=(?:add|use|include|serve|top|finish|cook|grill|fry|dress|replace|swap|substitute|añad\w*|agreg\w*|usar?|utiliz\w*|servir|con)\b)/gi, ", ")
    .replace(/\s+(?:with|in)\s+(?=[^,;.]*\b(?:oil|sauce|butter|dressing|broth)\b)/gi, ", ")
    .replace(
      /\b(?:confirm\s+no|ask\s+for\s+no|ask\s+to\s+(?:omit|remove|hold|skip)|instead\s+of|en\s+lugar\s+de|en\s+vez\s+de|no|without|hold(?:\s+the)?|omit(?:\s+the)?|remove(?:\s+the)?|skip(?:\s+the)?|avoid(?:\s+all|\s+any)?|free\s+of|sin(?:\s+ingredientes\s+de)?|evitar?|excluir)\s+[^,;.()]+/gi,
      " ",
    )
    .replace(/\s*[,;]+\s*(?:[,;]+\s*)*/g, ", ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extract only the consumed/replacement side of a swap instruction
 * (e.g. "butter → peanut oil" => "peanut oil", "olive oil instead of butter" => "olive oil").
 */
export function extractSwapReplacement(swap: string): string {
  const trimmed = swap.trim();
  if (!trimmed) return "";

  // Evaluate every independent instruction so later substitutions
  // cannot conceal earlier replacement or added ingredients.
  const clauses = trimmed.split(/[,;\n]+/);

  return clauses
    .map((clause) => {
      const text = clause.trim();
      if (!text) return "";

      const arrowParts = text.split(/\s*(?:→|->|=>)\s*/);
      if (arrowParts.length >= 2) {
        return arrowParts
          .slice(1)
          .map(stripOmissionPhrases)
          .filter(Boolean)
          .join(", ");
      }

      const replaceMatch = text.match(/^(?:swap|replace|substitute|trade|cambiar?)\s+.+?\s+(?:for|with|to|por|con)\s+(.+)/i);
      if (replaceMatch?.[1]) {
        return stripOmissionPhrases(replaceMatch[1]);
      }

      // The existing omission parser removes "instead of" clauses
      // while preserving subsequent recognized positive food actions.
      return stripOmissionPhrases(text);
    })
    .filter(Boolean)
    .join(", ");
}

/**
 * Collect all actionable food-related text from ordering instructions,
 * modifications, and structured `howToOrder` fields (askFor, modify, swap)
 * after stripping omission/negation directives.
 */
export function extractActionableOrderingSafetyText(meal: {
  modifications?: string;
  medicalWaiterScript?: string;
  howToOrder?: { askFor?: string; modify?: string[]; swap?: string[] };
}): { orderingText: string; orderingItems: string[] } {
  const items: string[] = [];
  if (meal.modifications) {
    const cleaned = extractSwapReplacement(meal.modifications);
    if (cleaned) items.push(cleaned);
  }
  // Do NOT scan medicalWaiterScript as consumed ingredients: it is the
  // customer's allergy/clinical verification disclaimer to the server
  // (e.g. "I have a shellfish allergy. Please confirm...") and scanning it
  // causes false positives that block safe dishes for allergic users.
  if (meal.howToOrder?.askFor) {
    const cleaned = stripOmissionPhrases(meal.howToOrder.askFor);
    if (cleaned) items.push(cleaned);
  }
  if (Array.isArray(meal.howToOrder?.modify)) {
    for (const mod of meal.howToOrder.modify) {
      if (typeof mod === "string") {
        const cleaned = stripOmissionPhrases(mod);
        if (cleaned) items.push(cleaned);
      }
    }
  }
  if (Array.isArray(meal.howToOrder?.swap)) {
    for (const swap of meal.howToOrder.swap) {
      if (typeof swap === "string") {
        const replacement = extractSwapReplacement(swap);
        if (replacement) items.push(replacement);
      }
    }
  }
  return {
    orderingText: items.join(" "),
    orderingItems: items,
  };
}

