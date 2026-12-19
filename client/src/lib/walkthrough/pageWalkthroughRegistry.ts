export interface WalkthroughStep {
  id: string;
  target: string;
  titleKey: string;
  descriptionKey: string;
}

export interface PageWalkthrough {
  id: string;
  version: number;
  steps: readonly WalkthroughStep[];
}

const dashboardTargets = [
  "quick-start",
  "how-it-works",
  "ask-chef",
  "messages",
  "daily-summary",
  "my-perfect-menu",
  "hydration",
  "shopping-list",
  "recipe-maker",
  "macro-calculator",
  "biometrics",
  "card-saved-meals",
  "card-inspiration",
  "medical-sources",
  "meal-builders",
] as const;

export const dashboardWalkthrough: PageWalkthrough = {
  id: "dashboard",
  version: 1,
  steps: dashboardTargets.map(id => ({
    id,
    target: `[data-walkthrough-target="${id}"]`,
    titleKey: `dashboard.${id}.title`,
    descriptionKey: `dashboard.${id}.description`,
  })),
};


function makeWalkthrough(
  id: string,
  section: string,
  targets: readonly string[],
): PageWalkthrough {
  return {
    id,
    version: 1,
    steps: targets.map(target => ({
      id: target,
      target: `[data-walkthrough-target="${target}"]`,
      titleKey: `${section}.${target}.title`,
      descriptionKey: `${section}.${target}.description`,
    })),
  };
}

export const builderSelectionWalkthrough = makeWalkthrough(
  "builders",
  "builderSelection",
  [
    "builder-selection-diabetic",
    "builder-selection-glp1",
    "builder-selection-anti_inflammatory",
    "builder-selection-general_nutrition",
  ],
);

function builderEntryWalkthrough(id: string): PageWalkthrough {
  return makeWalkthrough(id, "builderEntry", [
    "builder-build-today",
    "builder-training-schedule",
  ]);
}

function builderBoardWalkthrough(id: string): PageWalkthrough {
  return makeWalkthrough(id, "builderBoard", [
    "builder-week-navigation",
    "builder-days",
    "builder-starch",
    "builder-clinical-supports",
    "builder-hormonal-supports",
    "builder-macro-summary",
    "builder-save-plan",
    "builder-duplicate",
    "builder-with-chef",
    "builder-favorites",
    "builder-describe",
    "builder-menu",
    "builder-snacks",
    "builder-daily-targets",
    "builder-remaining",
  ]);
}

const pageWalkthroughs: Record<string, PageWalkthrough> = {
  "/diabetic-hub": makeWalkthrough("diabetic-hub", "diabeticHub", [
    "diabetic-hub-launch",
    "diabetic-hub-menu",
    "diabetic-hub-training",
    "diabetic-hub-companion",
    "diabetic-hub-symptoms",
    "diabetic-hub-guardrails",
    "diabetic-hub-preset",
    "diabetic-hub-save",
    "diabetic-hub-glycemic",
    "diabetic-hub-log",
    "diabetic-hub-trend",
  ]),
  "/glp1-hub": makeWalkthrough("glp1-hub", "glp1Hub", [
    "glp1-hub-symptoms",
    "glp1-hub-launch",
    "glp1-hub-menu",
    "glp1-hub-training",
    "glp1-hub-medical-note",
    "glp1-hub-shot-tracker",
    "glp1-hub-guardrails",
    "glp1-hub-preset",
    "glp1-hub-save",
  ]),
  "/diabetic-menu-builder": builderBoardWalkthrough("diabetic-board"),
  "/glp1-meal-builder": builderBoardWalkthrough("metabolic-board"),
  "/anti-inflammatory-menu-builder": builderBoardWalkthrough("anti-inflammatory-board"),
  "/general-nutrition-builder/build": builderBoardWalkthrough("general-nutrition-board"),
  "/performance-competition-builder": builderBoardWalkthrough("performance-board"),
  "/dashboard": dashboardWalkthrough,
  "/builders": builderSelectionWalkthrough,
  "/diabetic-builder": builderEntryWalkthrough("diabetic-entry"),
  "/glp1-builder": builderEntryWalkthrough("metabolic-entry"),
  "/anti-inflammatory-builder": builderEntryWalkthrough("anti-inflammatory-entry"),
  "/general-nutrition-builder": builderEntryWalkthrough("general-nutrition-entry"),
};

export function getPageWalkthrough(path: string): PageWalkthrough | null {
  return pageWalkthroughs[path] ?? null;
}
