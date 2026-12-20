/**
 * Verified help entry points, not navigation permission or executable handoffs.
 * These facts are injected only through Development platform knowledge.
 */
export const PLATFORM_HELP_KNOWLEDGE = {
  shopping: {
    entryPoint: "Open Shopping List from the dashboard or navigation.",
    route: "/shopping-list-v2",
    access: "Essential access; Grocery Store Coach separately requires the grocery_coach entitlement (Pro) or existing FULL_ACCESS.",
    controls: [
      "Grocery Store Coach is a labeled control on Shopping List. It opens a sheet, not another page. Find a Product uses onboarding and the personal nutrition profile to find three suitable product recommendations to buy. Build a Meal (also called Create a Meal) generates a meal and its grocery list.",
      "Product Scan is a separate labeled control on Shopping List. It opens the product-label capture dialog to evaluate an actual product against the authorized profile, explain suitability and potentially recommend three alternatives.",
      "Saved Groceries opens saved products, distinct from saved meal recipes in Favorites.",
      "Shopping List supports meal/date-derived needs and a separate My List for personal additions, checked items, barcode lookup, voice additions and grocery export.",
    ],
    limits: [
      "Do not promise live retailer stock, completed checkout or automatic purchases.",
      "Product Scan label analysis, barcode lookup and Recipe Maker are different tools. Product Scan is not a button on every builder.",
      "The three approved shopping workflow destinations open only Shopping List. Tell the member which control and tab to select. No approved subsection deep link, automatic dialog/tab opening, product prefill or request transfer exists. Recommendations require permission before a button; explicit named-feature requests use the existing direct-request validation.",
    ],
  },
  recipeMaker: {
    entryPoint: "On the dashboard, tap the Recipe Maker card.",
    route: null,
    access: "Essential or higher; existing paid-access checks and food safeguards apply.",
    controls: [
      "The card opens the existing Recipe Maker capture dialog, not a standalone Recipe Maker route.",
      "Choose Photo uploads a saved dish photo, screenshot or recipe image. Camera captures a dish or recipe image. The source can be inspiration for a new personalized recreation.",
      "From Scratch opens editable written recipe entry. Type or paste ingredients, quantities and preparation instructions, or use Dictate recipe on supported devices.",
      "Review the text, continue to the existing customization options, then generate up to three personalized recipe versions. Members can save their selected versions to Favorites.",
      "The four-step Recipe Maker walkthrough explains How It Works, Choose Photo, Camera and From Scratch.",
      "Product Scan is for product-label evaluation, not capturing a recipe. MacroScan in Biometrics estimates food nutrition, not the Recipe Maker capture workflow.",
    ],
    limits: [
      "Written and pasted recipes are accepted inside From Scratch, not directly through Ask Chef. Do not invent a Recipe Maker URL, automatic modal opening or recipe-transfer contract.",
      "A photograph is not evidence of every ingredient or exact quantity. Describe photo results as personalized recreations, not exact copies.",
      "Recipe Maker applies existing nutrition and food protections. Do not promise three valid results when constraints prevent generation or guarantee that every original ingredient can be retained.",
      "Chef does not adapt, generate or save the recipe in chat. Do not claim that a chef's recipe will be publicly shared or distributed automatically.",
    ],
  },
  sources: {
    entryPoint: "The dashboard has a Sources & Medical Information card. It opens the existing sources dialog; Info triggers on applicable surfaces may also say View sources and methodology.",
    route: null,
    access: "Existing member-facing information controls; no clinical privileges or entitlement granted.",
    purpose: "Explains sources, methodology and the concepts informing platform features. The App Library also has Medical & Nutrition Sources documentation.",
    limits: [
      "General documentation is not proof that a specific recommendation, diagnosis or nutrient target is medically validated.",
      "Never invent a citation, source URL or claim that a reference supports a particular answer without verified claim-level evidence. Be honest when that evidence is unavailable.",
      "No approved Chef button or direct Sources-dialog route exists.",
    ],
  },
  tutorialsAndGuides: {
    entryPoint: "On applicable builder pages, look in the upper action-control area for Builder Tutorial, beneath its play control.",
    routes: ["/general-nutrition-builder/build", "/tutorials", "/learn"],
    access: "Each builder retains assigned-builder, onboarding and subscription guards. Documentation does not unlock a builder.",
    controls: [
      "The General Nutrition build page has Builder Tutorial among its upper action controls. It opens the existing tutorial video in a new tab.",
      "The weekly meal board and Performance Nutrition meal board also use the Builder Tutorial control. Some creators use tutorial controls with their own labels; do not claim every page has Builder Tutorial.",
      "Tutorial Hub is an existing page; some tutorial entries are Coming Soon. App Library is the member-facing name of the Learn page.",
      "The General Nutrition header receives an internal tour callback but does not render a Guide button. Do not confuse that callback or Guided Journey content with a visible Guide control.",
      "Page-level Guide controls are specific to their page, not universal. For example, Guide in a professional client folder opens that folder tour; it is not a general member builder control. Do not send ordinary members to professional tools.",
    ],
    limits: ["Describe the controls actually verified for that page. Do not invent a Guide button on the current page or claim to know which page the member is viewing. Ask which page if it matters.", "No Chef navigation buttons to Tutorial Hub or App Library are approved in this task."],
  },
  copilot: {
    entryPoint: "Where present, the floating Flame Chef/chef-cap help control sits near the lower-right corner and opens Copilot's page explanation.",
    route: null,
    access: "Available page explanations depend on the current page and existing help system; not new feature access.",
    controls: [
      "Tap the floating control to open or close its help sheet. Its content is contextual to the page.",
      "The help sheet includes an Autoplay On/Off control. This is existing Copilot help, separate from the Ask Chef conversation.",
    ],
    limits: ["Do not promise identical help controls or explanations on every page, automatic navigation, or a new voice conversation. No standalone Copilot destination or Chef handoff is approved."],
  },
} as const;
