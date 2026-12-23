import { assessProductPersonalFit, personalFitAlternatives, type PersonalFitEvidence } from "../services/productDiscovery/productPersonalFit";
import { parsePersonalFitAssessment } from "../../shared/productPersonalFit";
import type { IngredientScanResult, BetterAlternative } from "../services/ingredientScanService";
import type { UserProtocolEnvelope } from "../services/protocolEnvelope";
import { parseProductScanResearch } from "../../shared/productScanResearch";

const result = (extra: Partial<IngredientScanResult> = {}) => ({
  alignmentGrade: "A", gradeReason: "The supplied sodium measurement supports the established lower-sodium guidance.",
  gradeUnavailable: false, extractedIngredients: ["Milk"], productName: "Original Milk",
  isFrontLabel: false, productNameMissing: false, ocrConfidenceLow: false, fallbackUsed: false,
  productScanGradeEvidence: { basis: "nutrition", nutrients: ["sodium"], ingredients: [], limitations: "Current package needs review." },
  ...extra,
} as IngredientScanResult);
const evidence = (extra: Partial<PersonalFitEvidence> = {}): PersonalFitEvidence => ({
  profileVerified: true, envelope: {} as UserProtocolEnvelope, originalBound: true,
  nutritionSupported: true, unresolvedRequirements: false, ingredientViolations: [], ...extra,
});
const milkConflict = { category: "allergy:milk", term: "milk", reason: "Established milk allergy conflict." };

test.each(["A", "B", "C", "D"] as const)("a confirmed declared allergen controls model grade %s without nutrient numbers", grade => {
  const assessment = assessProductPersonalFit(result({alignmentGrade:grade,gradeUnavailable:true}), evidence({
    nutritionSupported:false,ingredientViolations:[milkConflict],
  }));
  expect(assessment.grade).toBe("D");
  expect(assessment.reason).toBe("Contains milk, which conflicts with your milk allergy.");
  expect(assessment.requirements[0]).toEqual(milkConflict);
});
test.each(["dietary:vegan", "anti-inflammatory-support", "clinical:established-rule"])(
  "an established non-allergy hard requirement controls the grade: %s", category => {
    const assessment=assessProductPersonalFit(result(),evidence({ingredientViolations:[
      {category,term:"milk",reason:"Confirmed conflict with applicable guidance."},
    ]}));
    expect(assessment.grade).toBe("D");
  });
test.each([
  {profileVerified:false},
  {originalBound:false},
])("a model or unbound warning cannot establish D: %j", flags => {
  expect(assessProductPersonalFit(result(), evidence({...flags,ingredientViolations:[milkConflict]})).grade).toBeNull();
});
test.each(["A","B","C"] as const)("retains supported personal-fit grade %s with a documented reason", grade => {
  expect(assessProductPersonalFit(result({alignmentGrade:grade}),evidence())).toMatchObject({
    grade,status:"assessed",nutrientFocus:["sodium"],medicationCoverage:"established_profile_rules_only",
  });
});
test.each([
  [{nutritionSupported:false},"nutrition"],
  [{unresolvedRequirements:true},"ingredients"],
  [{envelope:{therapeuticSupportContext:{medications:[{type:"disclosed-medication"}]}}},"medication_review"],
  [{envelope:{thyroidMedication:"disclosed-medication"}},"medication_review"],
] as const)("reports missing evidence without manufacturing a letter: %j", (flags,code) => {
  expect(assessProductPersonalFit(result(), evidence(flags as Partial<PersonalFitEvidence>))).toMatchObject({
    grade:null,status:"needs_information",reasonCode:code,
  });
});
test("an unsupported model D is unknown, never a new clinical prohibition", () => {
  expect(assessProductPersonalFit(result({alignmentGrade:"D"}),evidence()).grade).toBeNull();
});
test("an ordinary preference cannot create D", () => {
  expect(assessProductPersonalFit(result(),evidence({ingredientViolations:[
    {category:"user-avoidance",term:"cilantro",reason:"Disliked flavor."},
  ]})).grade).toBe("B");
});
test("missing allergen evidence cannot become favorable personal-fit approval", () => {
  const allergy=evidence({envelope:{allergies:["milk"]} as UserProtocolEnvelope});
  expect(assessProductPersonalFit(result(),allergy)).toMatchObject({grade:null,reasonCode:"allergy_review"});
  expect(assessProductPersonalFit(result(),{...allergy,originalCompatibilityVerified:true}).grade).toBe("A");
});
test("unverified established clinical requirements do not become favorable clinical clearance", () => {
  const clinical=evidence({envelope:{medicalHardLimits:["Established requirement"]} as UserProtocolEnvelope});
  expect(assessProductPersonalFit(result(),clinical)).toMatchObject({grade:null,reasonCode:"clinical_review"});
  expect(assessProductPersonalFit(result(),{...clinical,originalCompatibilityVerified:true}).grade).toBe("A");
});
test("versioned metadata rejects mismatched status and does not relabel historical grades", () => {
  const assessed=assessProductPersonalFit(result(),evidence());
  expect(parsePersonalFitAssessment(assessed)?.grade).toBe("A");
  expect(parsePersonalFitAssessment({...assessed,grade:null})).toBeUndefined();
  expect(parsePersonalFitAssessment({alignmentGrade:"A"})).toBeUndefined();
});
test("a copied prompt placeholder cannot become a catalog search category", () => {
  expect(parseProductScanResearch({category:"unbranded culinary food category",
    purpose:"cooking",form:"liquid",alternatives:[]})).toBeUndefined();
  expect(parseProductScanResearch({category:"pasta sauce",
    purpose:"cooking",form:"liquid",alternatives:[]})?.category).toBe("pasta sauce");
});
test("alternatives improve the SAME source-bound concern, not an unrelated nutrient or another product", () => {
  const base={category:"Option",whyBetter:[],targetCriteria:"Check current package."};
  const benefit=(nutrient:string,productKey:string)=>({nutrient,comparison:{productKey}}) as any;
  const alternatives:BetterAlternative[]=[
    {...base,category:"Protein-only option",nutritionalBenefits:[benefit("protein","original")]},
    {...base,category:"Other reference",nutritionalBenefits:[benefit("sodium","unrelated")]},
    {...base,category:"Lower-sodium option",nutritionalBenefits:[benefit("sodium","original")]},
  ];
  const assessed=assessProductPersonalFit(result({alignmentGrade:"C"}),evidence());
  const compared=personalFitAlternatives(alternatives,assessed,"original");
  expect(compared[0].category).toBe("Lower-sodium option");
  expect(compared[0].personalFitComparison?.status).toBe("supported_improvement");
  expect(compared[1].personalFitComparison?.status).toBe("improvement_not_established");
  expect(compared[2].personalFitComparison?.status).toBe("improvement_not_established");
  expect(alternatives[0].personalFitComparison).toBeUndefined();
});
