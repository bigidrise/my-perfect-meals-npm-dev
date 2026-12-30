import { readFileSync } from "node:fs";
import ts from "typescript";
import { consumerSpanish } from "@/i18n/consumerJourney";
import { MEAL_BUILDER_GUIDANCE } from "@shared/mealBuilderGuidance";

// Every Getting Started phrase belongs in the shared catalog, so a new language
// is one more catalog rather than another round of code changes.
const files = ["lib/guidedJourney/dashboardModel", "lib/guidedJourney/explanation", "lib/guidedJourney/workflow",
  "hooks/useGuidedJourneyDashboard", "components/dashboard/GettingStartedCardView",
  "components/guided/GuidedJourneyExplanation", "components/guided/GuidedWorkflowNextStep",
  "components/guided/GuidedMealBoard", "components/guided/BuilderGuidanceTour"];

test("every Getting Started phrase has Spanish", () => {
  const { macroCalculatorSpanish } = jest.requireActual("@/i18n/macroCalculatorCopy");
  const missing: string[] = [];
  for (const file of files) {
    const path = "client/src/" + file + (file.startsWith("components") ? ".tsx" : ".ts");
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      const text = ts.isStringLiteralLike(node) || ts.isJsxText(node) ? node.text.trim() : "";
      // Sentences and labels: capitalised, with a space, and not a CSS class list.
      if (/^[A-Z][^/]* /.test(text) && !(text in consumerSpanish) && !(text in macroCalculatorSpanish)
        && !(node.parent && ts.isNewExpression(node.parent)) && !node.parent?.getText().startsWith("console.")) {
        missing.push(file + ": " + text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  for (const builder of Object.values(MEAL_BUILDER_GUIDANCE)) {
    if (!(builder.name in consumerSpanish)) missing.push(builder.name);
  }
  expect(missing).toEqual([]);
});
