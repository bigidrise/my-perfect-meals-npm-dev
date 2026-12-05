import { z } from "zod";

/** Culinary search hints, never evidence of identity, compatibility or nutrition. */
export const productScanResearchSchema = z.object({
  category: z.string().trim().min(2).max(80),
  purpose: z.enum(["drink", "cooking", "baking", "other", "unknown"]),
  form: z.enum(["liquid", "ready_to_eat", "dry", "as_prepared", "unknown"]),
  alternatives: z.array(z.object({
    category: z.string().trim().min(2).max(80),
    substitutionFor: z.string().trim().max(100),
  })).max(3),
});
export type ProductScanResearch = z.infer<typeof productScanResearchSchema>;

export function parseProductScanResearch(value: unknown): ProductScanResearch | undefined {
  const parsed = productScanResearchSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const PRODUCT_SCAN_RESEARCH_PROMPT = `
PRODUCT SCAN GRADING:
An A/B/C/D nutrition grade is NOT allergy, dietary or clinical clearance.
Assess nutritional evidence separately; do not lower a nutritional grade solely
because a nutritionally favorable food contains this person's allergen.
Keep the conflict in the Chef verdict, diet card and explicit restriction text.
If the supplied nutrition evidence is insufficient, return an empty alignmentGrade.
PRODUCT SCAN RESEARCH (search intent only, never safety or nutrition evidence):
Return a "productScanResearch" object:
{"category":"unbranded culinary food category","purpose":"drink|cooking|baking|other|unknown",
"form":"liquid|ready_to_eat|dry|as_prepared|unknown",
"alternatives":[{"category":"unbranded search category","substitutionFor":""}]}
Recognize the actual food and intended culinary use, not just the exact brand/title.
Preserve preparation state: canned beans are not dried beans, beverage milk is not
canned cooking cream. For ordinary nutritional improvement search the same food
category; do not invent nutrient thresholds. If actual ingredients conflict with a
stored mandatory dietary identity or allergy, propose up to three functional
substitute categories and put the exact stored allergy/diet label in substitutionFor.
Consider ALL other allergies and restrictions when proposing categories.
These are retrieval hints only; every real product requires independent verification.
Do not put brand suggestions, nutritional claims or product approvals in this object.
`;
