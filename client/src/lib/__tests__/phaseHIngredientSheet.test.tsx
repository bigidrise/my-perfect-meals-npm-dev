/** @jest-environment jsdom */
import React from "react";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import i18n from "@/i18n";
import { IngredientIntelligenceSheet } from "@/components/biometrics/IngredientIntelligenceSheet";
import type { IngredientScanResult } from "@/lib/photoIngredientCapture";
import MealIngredientBrands from "@/components/shopping/MealIngredientBrands";
import { post } from "@/lib/api";
import { apiRequest } from "@/lib/queryClient";
import { productScanBlockedIngredients } from "@/lib/ingredientAnalysisPresentation";
import type { PersonalFitAssessment } from "@shared/productPersonalFit";
jest.mock("@/lib/api", () => ({ post: jest.fn() }));
jest.mock("@/lib/queryClient", () => ({ apiRequest: jest.fn(), queryClient: { invalidateQueries: jest.fn() } }));
jest.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: { items: [] } }) }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("@/lib/ingredientAnalysisTranslationGate", () => ({ ingredientAnalysisTranslationEnabled: false }));
jest.mock("@/components/shopping/RecommendedProductActions", () => ({ __esModule: true, default: () => null }));

const fixture = (extra: Partial<IngredientScanResult> = {}): IngredientScanResult => ({
  alignmentGrade: "A", gradeReason: "Supplied sodium supports your current nutrition guidance.",
  gradeUnavailable: false, productName: "Example Sauce", overallSummary: "Supporting educational analysis.",
  verdict: "Compare portions for your next meal.", verdictLevel: "buy",
  scoreCards: {
    kids: { verdict: "neutral", reason: "Children's portion needs vary." },
    adults: { verdict: "thumbsUp", reason: "The measured sodium supports meal planning." },
    diet: { verdict: "neutral", reason: "Review the complete declaration." },
    fitnessGoal: { verdict: "neutral", reason: "Consider portions for maintenance." },
  }, outcomeCards: [], analysisProfile: [], betterAlternatives: [], ingredientDecoder: [],
  ingredientConsiderations: ["Check the current label for allergens."], mayNotAlignWith: [], betterFor: [],
  householdNotes: [], educationalFooter: "Educational information, not medical clearance.",
  extractedIngredients: [], highRiskFindings: [], ocrConfidenceLow: false, fallbackUsed: false,
  isFrontLabel: false, productNameMissing: false, analysisMethod: "by_name",
  profileFactorsUsed: [], whatMattersMost: [], ...extra,
});

const personalAssessment = (grade: PersonalFitAssessment["grade"] = "D"): PersonalFitAssessment => ({
  version:"personal-fit.v1",grade,status:grade ? "assessed":"needs_information",
  reasonCode:grade === "D" ? "confirmed_conflict" : grade ? "supported_fit":"original_product",
  reason:grade === "D" ? "Contains milk, which conflicts with your milk allergy." : "Verified product evidence supports the assessment.",
  requirements:grade === "D" ? [{category:"allergy:milk",term:"milk",reason:"Confirmed milk allergy."}]:[],
  nutrientFocus:[],medicationCoverage:"established_profile_rules_only",
});
test.each(["en","es"])("new personal-fit D displays its actual allergy reason consistently in %s", async language => {
  await i18n.changeLanguage(language);
  const assessment=personalAssessment();
  render(<IngredientIntelligenceSheet open embedded result={fixture({
    gradeKind:"personal_fit_v1",personalFitAssessment:assessment,alignmentGrade:"D",
    gradeReason:assessment.reason,verdict:assessment.reason,verdictLevel:"skip",
  })} onClose={()=>{}} />);
  expect(screen.getByText("D")).toBeTruthy();
  expect(screen.getByText(language === "es" ? "No cumple tus requisitos":"Conflicts with your requirements")).toBeTruthy();
  expect(screen.getAllByText(language === "es"
    ? "Contiene leche, lo que entra en conflicto con tu alergia a la leche."
    : "Contains milk, which conflicts with your milk allergy.")).toHaveLength(3);
  expect(screen.queryByText("A nutrition grade is not allergy, dietary or medical safety clearance.")).toBeNull();
});
test.each(["A","B","C"] as const)("new personal-fit %s keeps a visible letter and the versioned meaning", grade => {
  const assessment=personalAssessment(grade);
  render(<IngredientIntelligenceSheet open embedded result={fixture({
    gradeKind:"personal_fit_v1",personalFitAssessment:assessment,alignmentGrade:grade,
  })} onClose={()=>{}} />);
  expect(screen.getByText(grade)).toBeTruthy();
  expect(screen.getByText(/Medication interactions are not comprehensively checked/)).toBeTruthy();
});
test.each(["en","es"])("missing original facts explain the absent personal-fit letter in %s", async language => {
  await i18n.changeLanguage(language);
  render(<IngredientIntelligenceSheet open embedded result={fixture({
    gradeKind:"personal_fit_v1",personalFitAssessment:personalAssessment(null),gradeUnavailable:true,
  })} onClose={()=>{}} />);
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.getByTestId("product-scan-missing-grade").textContent).toMatch(language === "es"
    ? /marca y el nombre exactos/ : /exact brand and product name/);
});
test("a personal-fit marker without valid assessment metadata cannot expose an old default letter", () => {
  render(<IngredientIntelligenceSheet open embedded result={fixture({gradeKind:"personal_fit_v1"})} onClose={()=>{}} />);
  expect(screen.queryByText("A")).toBeNull();
});
test("same-concern comparison qualifications stay inside Product Details", () => {
  render(<IngredientIntelligenceSheet open embedded result={fixture({
    gradeKind:"personal_fit_v1",personalFitAssessment:personalAssessment("C"),alignmentGrade:"C",
    betterAlternatives:[{
      category:"Source Brand Sauce",whyBetter:["Catalog nutrition (usda): Protein: 2 g per 100 g"],
      targetCriteria:"Check the current label.",
      personalFitComparison:{version:"personal-fit.v1",status:"improvement_not_established",nutrients:[]},
    }],
  })} onClose={()=>{}} />);
  const qualification=screen.getByTestId("personal-fit-comparison");
  expect(qualification.textContent).toMatch(/improvement on the original concern was not established/);
  expect(qualification.closest("details")).not.toBeNull();
});
afterEach(cleanup);
beforeEach(async () => { await i18n.changeLanguage("en"); });
test.each(["en","es"])("front-label Analyze This Product renders the returned by-name grade and existing options in %s", async language => {
  await i18n.changeLanguage(language);
  const alternatives = [1,2,3].map(id=>({
    category:`Verified Sauce ${id}`,productKey:`sauce-${id}`,whyBetter:[],targetCriteria:"Check the current label.",
    evidenceStatus:"eligible" as const,
  }));
  (apiRequest as jest.Mock).mockReset().mockResolvedValue({ok:true,result:fixture({
    productName:"Ragú Old World Style Traditional Sauce",alignmentGrade:"C",
    gradeReason:"The original catalog declaration contains soybean oil and sugar.",
    gradeUnavailable:false,analysisMethod:"by_name",verdictLevel:"skip",
    betterAlternatives:alternatives,catalogBackedAlternatives:true,
  })});
  const {container}=render(<IngredientIntelligenceSheet open embedded onClose={()=>{}} result={fixture({
    productName:"Ragú Old World Style Traditional Sauce",isFrontLabel:true,gradeUnavailable:true,
  })} />);
  fireEvent.click(screen.getByRole("button",{name:i18n.t("ingredientSheet.analyzeThisProduct")}));
  await waitFor(()=>expect(container.querySelector(".text-6xl")?.textContent).toBe("C"));
  expect(apiRequest).toHaveBeenCalledWith("/api/biometrics/ingredient-scan-by-name",expect.objectContaining({
    body:JSON.stringify({productName:"Ragú Old World Style Traditional Sauce",productScan:true}),
  }));
  for(const alternative of alternatives) expect(screen.getByText(alternative.category)).toBeTruthy();
});
test.each(["en", "es"])("Product Scan shows translated research feedback and keeps a favorable grade separate from a restriction in %s", async language => {
  await i18n.changeLanguage(language);
  const { rerender } = render(<IngredientIntelligenceSheet open embedded result={fixture({
    analysisMethod: "by_label", verdictLevel: "skip", verdict: "Contains milk: conflicts with your milk allergy.",
    productScanAlternativeOutcome: "insufficient_evidence",
  })} onClose={() => {}} />);
  expect(screen.getByText("A")).toBeTruthy();
  expect(screen.getByText("Contains milk: conflicts with your milk allergy.")).toBeTruthy();
  expect(screen.getByText(language === "es"
    ? "Una calificación nutricional no confirma la seguridad frente a alergias ni la idoneidad dietética o médica."
    : "A nutrition grade is not allergy, dietary or medical safety clearance.")).toBeTruthy();
  expect(screen.getByTestId("product-scan-alternative-status").textContent).toMatch(language === "es"
    ? /suficiente información nutricional/ : /enough comparable nutrition evidence/);
  rerender(<IngredientIntelligenceSheet open embedded hideCategoryAssessment result={fixture({
    productScanAlternativeOutcome: "insufficient_evidence",
  })} onClose={() => {}} />);
  expect(screen.queryByTestId("product-scan-alternative-status")).toBeNull();
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.queryByText(/\bKids$/)).toBeNull();
});
test.each(["A", "B", "C", "D"] as const)("shows the original %s banner and four cards without expanding details", grade => {
  const { container } = render(<IngredientIntelligenceSheet open embedded result={fixture({ alignmentGrade: grade })} onClose={() => {}} />);
  expect(screen.getByText(grade)).toBeTruthy();
  expect(screen.getByText(/\bKids$/)).toBeTruthy();
  expect(screen.getByText(/\bAdults$/)).toBeTruthy();
  expect(screen.getByText(/\bYour Diet$/)).toBeTruthy();
  expect(screen.getByText(/\bYour Goal$/)).toBeTruthy();
  expect(screen.getByText("Check the current label for allergens.")).toBeTruthy();
  expect(container.querySelector("#ingredient-analysis-details")).toBeNull();
});
test.each(["en", "es"])("keeps the scan assessment readable without hiding grade, restrictions or score cards in %s", async language => {
  await i18n.changeLanguage(language);
  const result = fixture({
    alignmentGrade: "D",
    verdictLevel: "skip",
    verdict: "Blocked ingredient: SOYBEAN OIL. Blocked ingredient: SUGAR.",
    gradeReason: "Contains soybean oil, which conflicts with the active protocol.",
    productScanGradeEvidence: {
      limitations: "Current package not verified.",
    } as IngredientScanResult["productScanGradeEvidence"],
  });
  const { container } = render(<IngredientIntelligenceSheet open embedded result={result} onClose={() => {}} />);
  expect(container.querySelector(".text-6xl")?.textContent).toBe("D");
  expect(screen.getByText(i18n.t("ingredientSheet.grade.d")).classList.contains("text-white")).toBe(true);
  for (const text of [
    i18n.t("productScanNutritionGradeNotice"),
    result.gradeReason!,
    result.productScanGradeEvidence!.limitations!,
  ]) {
    const paragraph = screen.getByText(text).closest("p")!;
    expect(paragraph.classList.contains("text-sm")).toBe(true);
    expect(paragraph.classList.contains("text-white")).toBe(true);
  }
  const verdictCopy = i18n.t("productScanBlockedIngredient", {
    count: 2, ingredients: language === "es" ? "aceite de soja y azúcar" : "soybean oil and sugar",
  });
  expect(screen.getByText(verdictCopy).closest("p")!.classList.contains("text-base")).toBe(true);
  const grid = screen.getByTestId("product-scan-score-grid");
  expect(grid.classList.contains("grid-cols-2")).toBe(true);
  expect(grid.children).toHaveLength(4);
  for (const card of Array.from(grid.children)) {
    expect(card.classList.contains("min-w-0")).toBe(true);
    expect(card.classList.contains("break-words")).toBe(true);
    for (const text of [card.querySelector("span")!, card.querySelector("p")!]) {
      expect(text.classList.contains("text-sm")).toBe(true);
      expect(text.classList.contains("text-white")).toBe(true);
    }
  }
  expect(screen.getByText("Check the current label for allergens.")).toBeTruthy();
});
test.each(["en", "es"])("explains ingredient conflicts in plain language without changing the assessment in %s", async language => {
  await i18n.changeLanguage(language);
  const rawReason = "Blocked ingredient: SOYBEAN OIL Blocked ingredient: SUGAR";
  const result = fixture({
    analysisProfile: ["Anti-inflammatory protocol"], verdict: rawReason, verdictLevel: "skip",
    scoreCards: { ...fixture().scoreCards, diet: { verdict: "thumbsDown", reason: rawReason } },
  });
  const { rerender } = render(<IngredientIntelligenceSheet open embedded result={result} onClose={() => {}} />);
  const ingredients = language === "es" ? "aceite de soja y azúcar" : "soybean oil and sugar";
  expect(screen.getAllByText(i18n.t("productScanBlockedAntiInflammatory", { ingredients, count: 2 }))).toHaveLength(2);
  expect(screen.queryByText(rawReason)).toBeNull();
  expect(result.verdict).toBe(rawReason);
  expect(result.scoreCards.diet?.reason).toBe(rawReason);
  rerender(<IngredientIntelligenceSheet open embedded result={{
    ...result, analysisProfile: ["Anti-inflammatory protocol", "Liver support"],
  }} onClose={() => {}} />);
  expect(screen.getAllByText(i18n.t("productScanBlockedIngredient", { ingredients, count: 2 }))).toHaveLength(2);
});
test.each([
  "Contains milk: conflicts with your milk allergy.",
  "Blocked ingredient: SOYBEAN OIL. Do not use if you have a soy allergy.",
  "Blocked ingredient: SUGAR. Medical review is required.",
])("does not paraphrase or erase separate safety warnings: %s", warning => {
  expect(productScanBlockedIngredients(warning)).toBeNull();
  render(<IngredientIntelligenceSheet open embedded result={fixture({ verdict: warning })} onClose={() => {}} />);
  expect(screen.getByText(warning)).toBeTruthy();
});
test.each([
  ["Blocked ingredient: SOYBEAN OIL Blocked ingredient: SUGAR", ["soybean oil", "sugar"]],
  ["Blocked ingredient: SOYBEAN OIL. Blocked ingredient: SUGAR.", ["soybean oil", "sugar"]],
  ["Blocked ingredient: SUGAR; Blocked ingredient: SUGAR", ["sugar"]],
])("recognizes only complete legacy ingredient lists: %s", (text, names) => {
  expect(productScanBlockedIngredients(text as string)).toEqual(names);
});
test("scan-specific substitution rationale stays inside Product Details, not the simple nutrient summary", () => {
  const rationale = "Product Scan rationale: Functional alternative to review for your milk requirement; not safety clearance.";
  render(<IngredientIntelligenceSheet open embedded result={fixture({
    betterAlternatives: [{ category: "Oat Milk", whyBetter: [rationale,
      "Catalog nutrition (usda_branded): Protein: 3.3 g per 100ml",
      "Catalog nutrition (usda_branded): Carbohydrate, by difference: 5 g per 100ml"],
      targetCriteria: "Check the current label." }],
  })} onClose={() => {}} />);
  expect(screen.getByText(rationale).closest("details")).toBeTruthy();
});
test.each([
  ["buy", "Chef says: Go for it!"], ["caution", "Chef says: Just a heads up..."],
  ["skip", "Chef says: Maybe think twice"],
] as const)("restores the %s Chef heading", (verdictLevel, heading) => {
  render(<IngredientIntelligenceSheet open embedded result={fixture({ verdictLevel })} onClose={() => {}} />);
  expect(screen.getByText(heading)).toBeTruthy();
});
test.each([
  { categoryGuidance: true }, { gradeUnavailable: true }, { productNameMissing: true },
])("never fabricates a visible category/unknown grade: %j", extra => {
  render(<IngredientIntelligenceSheet open embedded result={fixture(extra)} onClose={() => {}} />);
  expect(screen.queryByText("A")).toBeNull();
});
test("saved recommendations do not acquire a scan grade or invented historical cards", () => {
  render(<IngredientIntelligenceSheet open embedded savedAnalysisKind="recommendation" hideLegacyScoreCards result={fixture()} onClose={() => {}} />);
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.queryByText(/\bKids$/)).toBeNull();
});
test("original grade and Chef copy localizes into Spanish", async () => {
  await i18n.changeLanguage("es");
  render(<IngredientIntelligenceSheet open embedded result={fixture()} onClose={() => {}} />);
  expect(screen.getByText("Excelente alineación")).toBeTruthy();
  expect(screen.getByText("El chef dice: ¡Adelante!")).toBeTruthy();
});

const catalogFixture = (extra: Partial<IngredientScanResult> = {}) => fixture({ categoryGuidance: true, gradeUnavailable: true, catalogBackedAlternatives: true, productName: "pasta sauce", verdictLevel: "caution", betterAlternatives: [{ category: "Example Brand Pasta Sauce", productKey: "catalog-test-product", whyBetter: [], targetCriteria: "Check the current package.", evidenceStatus: "needs_verification" }], ...extra });

test.each(["en", "es"])("simplifies catalog presentation in %s while retaining restrictions", async language => {
  await i18n.changeLanguage(language);
  const { container } = render(<IngredientIntelligenceSheet open embedded hideCategoryAssessment result={catalogFixture()} onClose={() => {}} />);
  expect(screen.getByText("pasta sauce")).toBeTruthy();
  expect(screen.getByText("Example Brand Pasta Sauce")).toBeTruthy();
  expect(container.querySelector("[data-testid=analysis-source]")).toBeNull();
  expect(container.querySelector("[aria-controls=ingredient-analysis-details]")).toBeNull();
  expect(screen.queryByTestId("catalog-caution")).toBeNull();
  expect(screen.getByText("Check the current label for allergens.")).toBeTruthy();
});

const discoveryStates: Partial<IngredientScanResult>[] = [
  { verdictLevel: "skip" },
  { verdictLevel: "buy" },
  { verdictLevel: "caution" },
  { categoryGuidance: false },
  { gradeUnavailable: false },
  { catalogBackedAlternatives: false },
  { betterAlternatives: [] },
  { analysisMethod: "by_label" },
  { verdictLevel: "skip", ingredientConsiderations: ["Avoid milk: conflicts with your vegan diet."] },
  { catalogBackedAlternatives: false, betterAlternatives: [] },
];
test.each(["en", "es"].flatMap(language => discoveryStates.map(extra => ({ language, extra }))))("keeps discovery presentation regardless of assessment fields: %j", async ({ language, extra }) => {
  await i18n.changeLanguage(language);
  const { container } = render(<IngredientIntelligenceSheet open embedded hideCategoryAssessment result={catalogFixture(extra)} onClose={() => {}} />);
  expect(container.querySelector("[data-testid=analysis-source]")).toBeNull();
  expect(container.querySelector("[aria-controls=ingredient-analysis-details]")).toBeNull();
  expect(screen.queryByText("Children's portion needs vary.")).toBeNull();
  expect(screen.queryByText("The measured sodium supports meal planning.")).toBeNull();
  expect(screen.queryByText("Review the complete declaration.")).toBeNull();
  expect(screen.queryByText("Consider portions for maintenance.")).toBeNull();
  expect(screen.queryByText(/Chef says:|El chef dice:/)).toBeNull();
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.getByText(extra.ingredientConsiderations?.[0] ?? "Check the current label for allergens.")).toBeTruthy();
  if (extra.betterAlternatives?.length === 0) {
    expect(screen.getByTestId("catalog-empty").textContent).toBe(i18n.t("groceryDiscoveryEmpty"));
  } else {
    expect(screen.getByText("Example Brand Pasta Sauce")).toBeTruthy();
    expect(screen.queryByTestId("catalog-empty")).toBeNull();
  }
});

test("default Product Scan presentation remains unchanged", () => {
  const { container } = render(<IngredientIntelligenceSheet open embedded result={catalogFixture()} onClose={() => {}} />);
  expect(container.querySelector("[data-testid=analysis-source]")).not.toBeNull();
  expect(container.querySelector("[aria-controls=ingredient-analysis-details]")).not.toBeNull();
});

test.each(["en", "es"])("scan shortfalls explain actual research paths without changing discovery screens in %s", async language => {
  await i18n.changeLanguage(language);
  const result = fixture({
    productScanGradeEvidence: { basis: "ingredients", nutrients: [], ingredients: ["Tomatoes"],
      limitations: "Ingredient-profile assessment only; nutrient measurements are unavailable." },
    productScanSearchReport: { target: 3, returned: 0, stopReason: "provider_unavailable",
      unattemptedPaths: ["low sodium pasta sauce (usda_branded)"],
      attempts: [{ category: "pasta sauce", stage: "category", provider: "usda_branded",
        inspected: 1, evaluated: 0, stopReason: "provider_unavailable", failure: "rate_limited",
        exclusions: [{ product: "Example Sauce", reason: "culinary_purpose_or_form_mismatch" }] }] },
  });
  const { rerender } = render(<IngredientIntelligenceSheet open embedded result={result} onClose={() => {}} />);
  const report = screen.getByTestId("product-scan-search-report");
  expect(report.textContent).toContain(i18n.t("productScanSearch.summary", { count: 0 }));
  expect(report.textContent).toContain(i18n.t("productScanSearch.provider_unavailable"));
  expect(report.textContent).toContain(i18n.t("productScanSearch.reasons.rate_limited"));
  expect(report.textContent).toContain(i18n.t("productScanSearch.reasons.culinary_purpose_or_form_mismatch"));
  expect(report.textContent).toContain("usda_branded");
  expect(screen.getByText(result.productScanGradeEvidence!.limitations)).toBeTruthy();
  rerender(<IngredientIntelligenceSheet open embedded hideCategoryAssessment result={result} onClose={() => {}} />);
  expect(screen.queryByTestId("product-scan-search-report")).toBeNull();
  expect(screen.queryByText("A")).toBeNull();
});

test.each(["en", "es"])("Build a Meal preserves catalog options without legacy conflict assessment in %s", async language => {
  await i18n.changeLanguage(language);
  const result = catalogFixture({
    productName: "Mozzarella cheese",
    categoryGuidance: false, gradeUnavailable: false, alignmentGrade: "A", verdictLevel: "skip",
    betterAlternatives: catalogFixture().betterAlternatives.map(product => ({
      ...product, category: "Example Brand Mozzarella",
    })),
  });
  const before = JSON.stringify(result);
  (post as jest.Mock).mockResolvedValueOnce({ ok: true, result });
  const onAddProduct = jest.fn();
  const { container } = render(<MealIngredientBrands
    ingredient={{ item: "Mozzarella cheese", quantity: "2", unit: "cups" }}
    servings={2} onSelect={jest.fn()} onAddProduct={onAddProduct}
  />);
  fireEvent.click(screen.getByRole("button", { name: "Find brands" }));
  await waitFor(() => expect(screen.getByText("Example Brand Mozzarella")).toBeTruthy());
  expect(screen.getByText("Mozzarella cheese")).toBeTruthy();
  expect(container.querySelector("[data-testid=analysis-source]")).toBeNull();
  expect(container.querySelector("[aria-controls=ingredient-analysis-details]")).toBeNull();
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.getByText("Check the current label for allergens.")).toBeTruthy();
  expect(screen.queryByText(/Chef says:|El chef dice:/)).toBeNull();
  expect(post).toHaveBeenLastCalledWith("/api/biometrics/ingredient-scan-by-name", {
    productName: "Mozzarella cheese",
  });
  expect(JSON.stringify(result)).toBe(before);
  expect(onAddProduct).not.toHaveBeenCalled();
});

test.each(["en", "es"])("Build a Meal empty catalog results keep simplified presentation in %s", async language => {
  await i18n.changeLanguage(language);
  const result = catalogFixture({
    productName: "Mozzarella cheese",
    betterAlternatives: [],
  });
  (post as jest.Mock).mockResolvedValueOnce({ ok: true, result });
  const onAddProduct = jest.fn();
  const { container } = render(<MealIngredientBrands
    ingredient={{ item: "Mozzarella cheese", quantity: "2", unit: "cups" }}
    servings={2} onSelect={jest.fn()} onAddProduct={onAddProduct}
  />);
  fireEvent.click(screen.getByRole("button", { name: "Find brands" }));
  await waitFor(() => expect(screen.getByText("Check the current label for allergens.")).toBeTruthy());
  expect(container.querySelector("[aria-controls=ingredient-analysis-details]")).toBeNull();
  expect(screen.queryByText("Compare portions for your next meal.")).toBeNull();
  expect(screen.getByTestId("catalog-empty").textContent).toBe(i18n.t("groceryDiscoveryEmpty"));
  expect(onAddProduct).not.toHaveBeenCalled();
});
