import { z } from "zod";

/** Culinary search hints, never evidence of identity, compatibility or nutrition. */
const researchCategory = z.string().trim().min(2).max(80).refine(value =>
  !/^(?:unbranded culinary food category|unbranded search category|specific unbranded search wording)$/i.test(value),
  "Research requires an actual food category, not prompt placeholder text.");
export const productScanResearchSchema = z.object({
  category: researchCategory,
  purpose: z.enum(["drink", "cooking", "baking", "other", "unknown"]),
  form: z.enum(["liquid", "ready_to_eat", "dry", "as_prepared", "unknown"]),
  alternatives: z.array(z.object({
    category: researchCategory,
    substitutionFor: z.string().trim().max(100),
  })).max(3),
  searchPaths: z.array(z.object({
    stage: z.enum(["category", "variant", "nutrition", "substitute"]),
    category: researchCategory,
    substitutionFor: z.string().trim().max(100),
  })).max(5).optional(),
});
export type ProductScanResearch = z.infer<typeof productScanResearchSchema>;

export const productScanGradeEvidenceSchema = z.object({
  basis: z.enum(["nutrition", "ingredients"]),
  nutrients: z.array(z.enum(["calories", "protein", "carbs", "fat", "saturated_fat", "sodium", "added_sugars", "total_sugars", "fiber"])).max(9),
  ingredients: z.array(z.string().trim().min(1).max(150)).max(8),
  limitations: z.string().trim().min(1).max(500),
});
export type ProductScanGradeEvidence = z.infer<typeof productScanGradeEvidenceSchema>;
export function parseProductScanGradeEvidence(value: unknown) {
  const parsed = productScanGradeEvidenceSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export interface ProductScanSearchAttempt {
  stage: string;
  category: string;
  provider: string;
  inspected: number;
  evaluated: number;
  exclusions: { product: string; reason: string }[];
  stopReason: string;
  failure?: string;
}
export interface ProductScanSearchReport {
  target: 3;
  returned: number;
  attempts: ProductScanSearchAttempt[];
  stopReason: "target_reached" | "paths_exhausted" | "budget_exhausted" | "provider_unavailable" | "profile_unavailable";
  unattemptedPaths: string[];
}

export function parseProductScanResearch(value: unknown): ProductScanResearch | undefined {
  const parsed = productScanResearchSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const PRODUCT_SCAN_RESEARCH_PROMPT = `
PRODUCT SCAN PERSONAL-FIT GRADING:
For Product Scan, the letter is PERSONAL FIT with this person's saved requirements,
not a nutrition-only score. These rules specialize any nutrition-only wording in
the base prompt. Use the same profile-backed reasons for the grade and alternatives.
A = strong fit with applicable requirements and supported goals.
B = fits the requirements with a minor, evidence-supported nutritional tradeoff.
C = meaningful drawback against established guidance, without a confirmed hard conflict.
D = a confirmed allergy, mandatory dietary or established clinical-rule conflict.
A confirmed declared allergen or dietary conflict must not receive A/B/C because
its nutrient profile is favorable. State the exact food and applicable requirement.
A definite ingredient conflict can support D without a complete Nutrition Facts panel.
Do not turn taste dislikes, missing evidence, condition names, medications or
unresolved thresholds into a medical prohibition or D.
Never invent medication interactions or claim comprehensive medication review.
Without enough original-product evidence for a meaningful assessment, return an
empty alignmentGrade and explain precisely what is missing. Never default to B.
Keep every independent safety warning. An A is not a guarantee of medical safety.
With any grade return "productScanGradeEvidence":
{"basis":"nutrition|ingredients","nutrients":["exact nutrient keys actually used"],
"ingredients":["exact declared ingredients actually used"],
"limitations":"Explain missing information and the limited scope; never claim safety clearance."}.
For nutrition cite only measured nutrients actually supplied; for an ingredient
conflict cite actual declared ingredients. Unsupported grades must remain empty.
The final response JSON MUST include productScanGradeEvidence at the ROOT, beside
alignmentGrade, gradeReason, scoreCards and productScanResearch (not nested inside
another object). Use null when no grade is supported. For an ingredient-only grade
explicitly use basis "ingredients", nutrients [], and the actual ingredient strings.
PRODUCT SCAN RESEARCH (search intent only, never safety or nutrition evidence):
Return a "productScanResearch" object:
{"category":"","purpose":"drink|cooking|baking|other|unknown",
"form":"liquid|ready_to_eat|dry|as_prepared|unknown",
"alternatives":[]}
Fill category with the actual edible food group, not a description of this schema.
Never copy example/placeholder wording as a search term. If the actual category
cannot be identified, use null for productScanResearch.
Recognize the actual food and intended culinary use, not just the exact brand/title.
Preserve preparation state: canned beans are not dried beans, beverage milk is not
canned cooking cream. For ordinary nutritional improvement search the same food
category; do not invent nutrient thresholds. If actual ingredients conflict with a
stored mandatory dietary identity or allergy, propose up to three functional
substitute categories and put the exact stored allergy/diet label in substitutionFor.
Consider ALL other allergies and restrictions when proposing categories.
These are retrieval hints only; every real product requires independent verification.
Do not put brand suggestions, nutritional claims or product approvals in this object.
Also include up to five "searchPaths" entries in productScanResearch:
{"stage":"category|variant|nutrition|substitute","category":"specific unbranded search wording",
"substitutionFor":"exact active mandatory restriction label, or empty"}.
Plan progressive same-category brands, suitable variants, supported nutritional
optimization, and relevant functional substitutes. An appropriate comparable brand
is valid even without numerical superiority. Use the actual food and full profile,
not a fixed substitution table. Do not invent restrictions or numerical limits.
`;
