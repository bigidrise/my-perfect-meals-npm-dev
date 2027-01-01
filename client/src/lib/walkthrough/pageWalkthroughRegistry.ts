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

const sharedVideoTutorialStep: WalkthroughStep = {
  id: "how-it-works",
  target: '[data-walkthrough-target="how-it-works"]',
  titleKey: "sharedVideoTutorial.title",
  descriptionKey: "sharedVideoTutorial.description",
};

export const recipeMakerModalWalkthrough: PageWalkthrough = {
  id: "recipe-maker-modal",
  version: 3,
  steps: [
    {
      ...sharedVideoTutorialStep,
      id: "recipe-modal-video",
      target: '[data-walkthrough-target="recipe-modal-video"]',
    },
    ...[
    "recipe-modal-gallery",
    "recipe-modal-camera",
    "recipe-modal-scratch",
  ].map(id => ({
    id,
    target: `[data-walkthrough-target="${id}"]`,
    titleKey: `recipeMakerModal.${id}.title`,
    descriptionKey: `recipeMakerModal.${id}.description`,
  })),
  ],
};

const dashboardTargets = [
  "quick-start",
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
] as const;

export const dashboardWalkthrough: PageWalkthrough = {
  id: "dashboard",
  version: 1,
  steps: [
    sharedVideoTutorialStep,
    ...dashboardTargets.map(id => ({
      id,
      target: `[data-walkthrough-target="${id}"]`,
      titleKey: `dashboard.${id}.title`,
      descriptionKey: `dashboard.${id}.description`,
    })),
  ],
};


function makeWalkthrough(
  id: string,
  section: string,
  targets: readonly string[],
  version = 1,
): PageWalkthrough {
  return {
    id,
    version,
    steps: [
      sharedVideoTutorialStep,
      ...targets.map(target => ({
        id: target,
        target: `[data-walkthrough-target="${target}"]`,
        titleKey: `${section}.${target}.title`,
        descriptionKey: `${section}.${target}.description`,
      })),
    ],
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

function trainingScheduleWalkthrough(id: string): PageWalkthrough {
  return makeWalkthrough(id, "trainingSchedule", [
    "training-macro-setup",
    "training-track",
    "training-update-setup",
    "training-weekly-schedule",
    "training-selected-day",
    "training-macro-targets",
    "training-remaining",
    "training-strategy",
    "training-view-mode",
    "training-performance-factors",
    "training-meal-influence",
    "training-launch-builder",
  ]);
}

const businessCenterWalkthrough = makeWalkthrough("business-center", "businessCenter", [
    "business-navigation",
    "business-personal-space",
    "business-affiliate",
    "business-creator-studio",
    "business-professional",
    "business-founding",
    "business-additional",
    "business-education",
    "business-consultation",
]);

const organizationDashboardWalkthrough = makeWalkthrough("organization-dashboard", "organizationDashboard", [
    "org-workspace",
    "org-invitations",
    "org-revenue",
    "org-business-name",
    "org-team",
    "org-success",
    "org-policies",
    "org-member-welcome",
    "org-member-training",
    "org-member-studio",
], 2);

function studioWalkthrough(
  id: string,
  section: string,
  targets: readonly string[],
): PageWalkthrough {
  const tour = makeWalkthrough(id, section, targets);
  return {
    ...tour,
    steps: tour.steps.filter(step => step.id !== "how-it-works"),
  };
}

const studioPortalTargets = [
  "studio-portal-checkins",
  "studio-portal-inbox",
  "studio-portal-client-list",
  "studio-portal-status",
  "studio-portal-open",
  "studio-portal-archive",
  "studio-portal-archived",
] as const;

const studioTrainerDashboardWalkthrough = studioWalkthrough(
  "studio-trainer-client-dashboard", "studioTrainerDashboard", [
    "studio-client-overview",
    "studio-client-health",
    "studio-client-life-plan",
    "studio-client-activity",
    "studio-client-hydration",
    "studio-client-composition",
    "studio-client-weight",
    "studio-client-macros",
    "studio-client-save-targets",
    "studio-client-meal-mode",
    "studio-client-training",
    "studio-client-protocols",
    "studio-client-checkin",
  ],
);

const studioClinicianDashboardWalkthrough = studioWalkthrough(
  "studio-clinician-client-dashboard", "studioClinicianDashboard", [
    "clinician-overview",
    "clinician-protocols",
    "clinician-labs",
    "clinician-life-plan",
    "clinician-activity",
    "clinician-hydration",
    "clinician-interventions",
    "clinician-directive-review",
    "clinician-composition",
    "clinician-weight",
    "clinician-macros",
    "clinician-save-targets",
    "clinician-context",
    "clinician-builder",
    "clinician-open-builder",
    "clinician-followup",
  ],
);

const studioCareTeamTargets = [
  "studio-workspace-navigation",
  "studio-workspace-switch",
  "studio-care-navigation",
  "studio-pro-portal-navigation",
  "studio-care-explore",
  "studio-care-availability",
  "studio-care-open",
  "studio-care-invite",
];

const pageWalkthroughs: Record<string, PageWalkthrough> = {
  "/pro/clients": studioWalkthrough(
    "studio-trainer-pro-portal", "studioProPortal", studioPortalTargets,
  ),
  "/pro/physician-clients": studioWalkthrough(
    "studio-physician-pro-portal", "studioProPortal", studioPortalTargets,
  ),
  "/care-team/trainer": studioWalkthrough(
    "studio-trainer-care-team", "studioCareTeam", studioCareTeamTargets,
  ),
  "/care-team/physician": studioWalkthrough(
    "studio-physician-care-team", "studioCareTeam", studioCareTeamTargets,
  ),
  "/hydration": makeWalkthrough("hydration", "hydration", [
    "hydration-tracker",
    "hydration-door-everyday",
    "hydration-door-athletic",
    "hydration-door-sick_day",
    "hydration-door-liquid_nutrition",
    "hydration-preferences",
    "hydration-history",
    "hydration-learning",
  ]),
  "/business-center": businessCenterWalkthrough,
  "/business-center/partners": businessCenterWalkthrough,
  "/business-center/creator-studio": makeWalkthrough(
    "creator-brand-studio",
    "creatorStudio",
    [
      "creator-studio-chef",
      "creator-studio-beverage",
      "creator-studio-review",
    ],
  ),
  "/business-center/founding-partner": makeWalkthrough(
    "founding-partner",
    "foundingPartner",
    [
      "founding-standard",
      "founding-business",
      "founding-white-label",
      "founding-benefits",
    ]
  ),
  "/business-dashboard": organizationDashboardWalkthrough,
  "/business/dashboard": organizationDashboardWalkthrough,
  "/more": makeWalkthrough("more", "more", [
    "more-academy",
    "more-tips",
    "more-household",
    "more-workspace",
    "more-provider",
    "more-favorites",
    "more-organization",
    "more-business",
    "more-client-access",
    "more-procare-connected",
    "more-procare-connect",
    "more-studio-access",
    "more-security",
  ]),
  "/saved-meals": makeWalkthrough("favorites", "favorites", [
    "favorites-open",
    "favorites-actions",
    "favorites-empty",
  ]),
  "/my-biometrics": makeWalkthrough("biometrics", "biometrics", [
    "biometrics-today",
    "biometrics-scan",
    "biometrics-describe",
    "biometrics-manual",
    "biometrics-add",
    "biometrics-consistency",
    "biometrics-body-stats",
    "biometrics-composition",
    "biometrics-labs",
    "biometrics-therapeutic",
  ]),
  "/foods-i-enjoy": makeWalkthrough("my-perfect-menu", "myPerfectMenu", [
    "menu-purpose",
    "menu-active-builder",
    "menu-food-style",
    "menu-how-it-works",
    "menu-performance-destination",
    "menu-choose-idea",
    "menu-try-more",
    "menu-placement",
  ]),
  "/performance": trainingScheduleWalkthrough("performance-hub"),
  "/diabetic/training": trainingScheduleWalkthrough("diabetic-training"),
  "/glp1/training": trainingScheduleWalkthrough("metabolic-training"),
  "/anti-inflammatory/training": trainingScheduleWalkthrough("anti-inflammatory-training"),
  "/general-nutrition/training": trainingScheduleWalkthrough("general-training"),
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
  "/macro-counter": {
    id: "macro-calculator",
    version: 1,
    steps: [
      "macro-maintenance-details",
      "macro-maintenance-targets",
      "macro-maintenance-update",
      "macro-maintenance-recalculate",
    ].map(id => ({
      id,
      target: `[data-walkthrough-target="${id}"]`,
      titleKey: `macroMaintenance.${id}.title`,
      descriptionKey: `macroMaintenance.${id}.description`,
    })),
  },
  "/dashboard": dashboardWalkthrough,
  "/builders": builderSelectionWalkthrough,
  "/diabetic-builder": builderEntryWalkthrough("diabetic-entry"),
  "/glp1-builder": builderEntryWalkthrough("metabolic-entry"),
  "/anti-inflammatory-builder": builderEntryWalkthrough("anti-inflammatory-entry"),
  "/general-nutrition-builder": builderEntryWalkthrough("general-nutrition-entry"),
};

const partnerRevenueWalkthroughs = new Map<string, PageWalkthrough>(
  ["personal-setup", "organization-setup", "personal-active", "organization-active"].map(variant => {
    const active = variant.endsWith("-active");
    const targets = active
      ? [
          "revenue-scope",
          "revenue-referral",
          "revenue-promo",
          "revenue-qr",
          ...(variant.startsWith("organization") ? ["revenue-offers"] : []),
          "revenue-analytics",
          "revenue-payouts",
          "revenue-terms",
        ]
      : ["revenue-scope", "revenue-get-started", "revenue-setup", "revenue-terms"];

    const tour = makeWalkthrough(`partner-revenue-${variant}`, "partnerRevenue", targets);
    return [variant, {
      ...tour,
      steps: tour.steps.filter(step => step.id !== "how-it-works"),
    }] as const;
  })
);

export function getPageWalkthrough(
  path: string,
  partnerRevenueVariant?: string | null,
): PageWalkthrough | null {
  if (/^\/pro\/clients\/[^/]+\/trainer$/.test(path)) {
    return studioTrainerDashboardWalkthrough;
  }
  if (/^\/pro\/clients\/[^/]+\/clinician$/.test(path)) {
    return studioClinicianDashboardWalkthrough;
  }
  if (path === "/business-center/affiliate/dashboard") {
    return partnerRevenueWalkthroughs.get(partnerRevenueVariant ?? "") ?? null;
  }
  return pageWalkthroughs[path] ?? null;
}
