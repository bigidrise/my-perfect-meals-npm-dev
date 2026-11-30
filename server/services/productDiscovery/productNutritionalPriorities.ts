import { PRODUCT_BENEFIT_NUTRIENTS, type ProductBenefitNutrient, type ProductBenefitOrigin } from "../../../shared/productNutritionalBenefits";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { PREGNANCY_CUSTOMER_AVAILABLE } from "../../../shared/pregnancyAvailability";

export interface ShoppingPrioritySource {
  authority: "provider" | "clinical" | "general";
  guidance: string;
  origins?: ProductBenefitOrigin[];
}
const aliases: Record<ProductBenefitNutrient, string> = {
  sodium: "sodium", saturated_fat: "saturated fats?", added_sugars: "added sugars?",
  total_sugars: "total sugars?", fiber: "(?:fiber|fibre)", protein: "proteins?",
  fat: "(?:total fats?|dietary fats?|fats?)", carbs: "(?:carbohydrates?|carbs?)", calories: "(?:calories|caloric|energy)",
  monounsaturated_fat: "monounsaturated fat", polyunsaturated_fat: "polyunsaturated fat",
  potassium: "potassium", phosphorus: "phosphorus", calcium: "calcium", iron: "iron",
  magnesium: "magnesium", zinc: "zinc", folate: "folate", vitamin_d: "vitamin d",
  omega3: "omega 3", ala: "ala", epa: "epa", dha: "dha",
};
const situational = /\b(?:pre\s*workout|post\s*workout|before (?:training|exercise|a? ?workout)|after (?:training|exercise|a? ?workout)|rest days?|training days?|timed around|pre\s*training|post\s*training|fuel demand|training load|recovery demand|training phase|carb cycle|refeed|peak week|meet week|race (?:day|prep)|event day|competition|contest|fight prep|weight cut|symptoms?|nausea|vomiting|diarrhea|constipation|gi sensitivity|digestive tolerance|during (?:a |the )?(?:flare|treatment)|24\s*h(?:ours?)? before)\b/i;
const rank = { general: 1, clinical: 2, provider: 3 } as const;

/** Interpretation of already-authorized text, not a clinical rule or activation
 * engine. Situational instructions remain in the envelope, not general Shopping
 * objectives. Both ranking and benefit labels must use this exact resolver.
 */
export function resolveProductNutritionalPriorities(subject: ProductSubjectSnapshot) {
  if (subject.status !== "resolved" || (subject.pregnancyActive && !PREGNANCY_CUSTOMER_AVAILABLE)) return [];
  const sources: ShoppingPrioritySource[] = subject.shoppingPrioritySources
    ? [...subject.shoppingPrioritySources]
    : (subject.shoppingGuidance ?? []).map(guidance => ({ authority: "general", guidance }));
  if (subject.dietaryIdentity.some(d => /^(?:low[ _-]?carb|keto)$/i.test(d)))
    sources.push({ authority: "general", guidance: "Lower carbohydrates (stored dietary identity).",
      origins: [{ kind: "goal", id: "low-carb-diet", label: "Low-carbohydrate diet" }] });
  const output: { nutrient: ProductBenefitNutrient; direction: "lower" | "higher"; guidance: string; authorityRank: number; origins: ProductBenefitOrigin[] }[] = [];
  for (const nutrient of Object.keys(PRODUCT_BENEFIT_NUTRIENTS) as ProductBenefitNutrient[]) {
    const mentions = new RegExp(`\\b${aliases[nutrient]}\\b`);
    let highest = 0, uncertain = false;
    const directions = new Set<"lower" | "higher">(), evidence = new Set<string>();
    const origins = new Map<string, ProductBenefitOrigin>();
    for (const source of sources) {
      // A competition phase is not an everyday shopping objective, even when
      // subsequent bullet lines omit the phase name.
      if (/competition|contest|peak week|meet week|daily.*tolerance|symptom|digestive tolerance/i.test(source.guidance.trim().split("\n")[0])) continue;
      let situationalSection = false;
      for (const line of source.guidance.split("\n")) {
        const textLine = line.trim().replace(/^[-*•]\s*/, "").replace(/[-_]/g, " ");
        if (/^[^:]{2,90}:\s*$/.test(textLine)) situationalSection = situational.test(textLine);
        if (situationalSection) continue;
        // Decimal nutrient floors must remain intact (e.g. 1.8 g/kg protein).
        for (const sentence of textLine.split(/(?<!\d)[.!?](?!\d)|[;]/)) {
          let text = sentence.toLowerCase().replace(/[-_]/g, " ");
          if (situational.test(text)) continue;
          if (nutrient === "fat") text = text.replace(/\b(?:saturated|monounsaturated|polyunsaturated) fats?\b/g, "");
          if (!mentions.test(text)) continue;
          const sentenceNegated = /\b(?:not|don't|without|no need|unrestricted|depending|unless|if|may|as directed)\b/.test(text);
          let inherited: ("lower" | "higher")[] = [];
          let inheritedAmbiguity = false;
          for (const clause of text.split(/\band\b|,/)) {
            // Fat composition is not a quantity objective, even in a sentence
            // saying "increase healthy fats". Keep explicit total-fat goals.
            if (nutrient === "fat" && /\b(?:healthy|unsaturated|quality)\b/.test(clause) &&
                !/\b(?:total|dietary) fats?\b/.test(clause)) continue;
            if ((nutrient === "carbs" && /\b(?:complex|whole grain|glycemic|quality)\b/.test(clause) ||
                 nutrient === "fat" && /\b(?:healthy|unsaturated|quality)\b/.test(clause)) &&
                !/\b(?:increase|reduce|lower|limit|minimum|at least|floor)\b/.test(clause)) continue;
            const current: ("lower" | "higher")[] = [];
            const ambiguous = sentenceNegated || /\b(?:moderate|moderately|maintain|maintenance|balanced|adequate)\b/.test(clause) &&
              !/\b(?:minimum|at least|floor)\b|≥/.test(clause);
            const directional = clause.replace(/\bavoid\s+high\b/g, "limit");
            if (/\b(?:lower|low|reduce|reduced|reduction|limit|restrict|minimize)\b/.test(directional)) current.push("lower");
            if (/\b(?:higher|high|increase|increased|more|prioritize|minimum|at least|floor|priority nutrients?)\b|[≥]/.test(directional)) current.push("higher");
            if (current.length) { inherited = current; inheritedAmbiguity = ambiguous; }
            else if (ambiguous) inheritedAmbiguity = true;
            if (!mentions.test(clause) || (!inherited.length && !ambiguous && !inheritedAmbiguity)) continue;
            const authority = rank[source.authority];
            if (authority < highest) continue;
            if (authority > highest) { highest = authority; directions.clear(); evidence.clear(); origins.clear(); uncertain = false; }
            if (ambiguous || inheritedAmbiguity || /\b(?:but|while|whereas)\b/.test(clause)) uncertain = true;
            else for (const direction of inherited) {
              directions.add(direction); evidence.add(sentence.trim());
              for (const origin of source.origins ?? []) origins.set(`${origin.kind}:${origin.id}`, origin);
            }
          }
        }
      }
    }
    if (!uncertain && directions.size === 1)
      output.push({ nutrient, direction: [...directions][0], guidance: [...evidence].join("; "), authorityRank: highest,
        origins: [...origins.values()] });
  }
  return output.sort((a, b) => b.authorityRank - a.authorityRank);
}
