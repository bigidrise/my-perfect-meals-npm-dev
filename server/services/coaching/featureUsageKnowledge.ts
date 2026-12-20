import type { CoachDestinationId } from "../../../shared/coaching/navigation";

interface FeatureUsageKnowledge {
  descriptionInput: string;
  controls: string[];
  generationAction: string;
  notes: string[];
  suitability?: Omit<FeatureSuitability, "verifiedSources">;
}

interface FeatureSuitability {
  purpose: string;
  suitableNeeds: string[];
  notFor: string[];
  informationNeeded: string[];
  offerWhen: string;
  deferWhen: string;
  safetyBoundaries: string[];
  relatedFeatures: string[];
  verifiedSources: string[];
}

/**
 * Verified interface facts, not tutorial scripts or new handoff contracts.
 * Sources are the existing creator pages named below. Deliberately omit controls
 * that have not been reviewed; the model must not fill gaps by guessing.
 */
export const FEATURE_USAGE_KNOWLEDGE: Partial<Record<CoachDestinationId, FeatureUsageKnowledge>> = {
  grocery_find_product: {
    descriptionInput: "In Shopping List, select Grocery Store Coach, then Find a Product. Enter the kind of grocery product you want to buy.",
    controls: ["Find a Product is a tab inside Grocery Store Coach, not Product Scan.", "Text and voice input remain owned by Grocery Coach."],
    generationAction: "Submit the request there for three personalized product recommendations using onboarding and the member's nutrition profile.",
    notes: ["Chef opens only Shopping List and must explain these next steps. No automatic tab opening or prefill.", "Existing Pro access and product safeguards govern results. Never invent products, evidence, availability or medical suitability to reach three options."],
  },
  product_scan: {
    descriptionInput: "In Shopping List, select Product Scan and capture the actual grocery product you want evaluated.",
    controls: ["Product Scan is separate from Grocery Store Coach's Find a Product tab."],
    generationAction: "Scan the product there for profile-based evaluation, an explanation of suitability and potentially three alternative products.",
    notes: ["Chef opens only Shopping List, not the scan dialog. No automatic scan or transfer.", "The existing product workflow owns label evidence, nutrition checks and alternatives; Chef must not perform that evaluation in chat."],
  },
  grocery_create_meal: {
    descriptionInput: "In Shopping List, select Grocery Store Coach, then Build a Meal (also called Create a Meal). Describe the meal help you want.",
    controls: ["Build a Meal and Find a Product are separate tabs in the same Coach sheet."],
    generationAction: "Request the meal there to generate a meal and corresponding grocery list.",
    notes: ["Chef opens only Shopping List, not the Coach sheet or its meal tab. No automatic generation or request transfer.", "Existing Pro access, profile and food safeguards remain authoritative."],
  },
  // client/src/pages/lifestyle/MyPerfectGetaway.tsx
  my_perfect_getaway: {
    descriptionInput: "Search location or venue, or choose one of the Tap & Go destinations.",
    controls: ["A matched catalog venue can offer a location or dining-area picker.", "Uncertain locations can be refined and searched again."],
    generationAction: "Follow the location prompts to request personalized food guidance.",
    notes: ["Only select a location or dining area if offered; not every venue has a picker. Suggestions are not verified current menus, ingredients, preparation, availability or nutrition.", "No Chef destination-prefill handoff exists."],
  },
  // client/src/pages/MyPerfectMenu.tsx (the /foods-i-enjoy route)
  my_perfect_menu: {
    descriptionInput: "Pick an idea type: Breakfast, Lunch, Dinner or Snack.",
    controls: ["Choose from the personalized ideas.", "Try 3 More requests different ideas.", "How It Works explains the workflow."],
    generationAction: "Choose an idea and follow the destination's date and meal-slot prompts to create it in the existing builder.",
    notes: ["The destination owns builder resolution, planning and generation; Chef does not select a builder or transfer a planning request."],
  },
  // client/src/pages/Builders.tsx
  meal_builders: {
    descriptionInput: "Review the builder choices on the Meal Builders landing page.",
    controls: ["Choose an available builder card; eligibility and setup can restrict choices."],
    generationAction: "Continue through the selected builder's own setup and meal workflow.",
    notes: ["Do not select or activate a specialized clinical builder for the member, bypass onboarding, or promise locked access."],
  },
  // client/src/pages/SocialRestaurantGuide.tsx
  restaurant_guide: {
    descriptionInput: "Follow the guided ordering flow, beginning with what you are craving.",
    controls: ["The introduction leads into the craving field.", "Later steps collect the restaurant and ZIP code."],
    generationAction: "Follow the guided prompts to request restaurant meal guidance.",
    notes: ["Do not promise Chef has transferred a craving or restaurant. Actual menu availability and accommodations require confirmation with the restaurant."],
  },
  // client/src/pages/SocialFindMeals.tsx
  find_meals_near_me: {
    descriptionInput: "Follow the guided flow, describe the meal you are craving, and enter a ZIP code or use the location control.",
    controls: ["Location sharing can fill the ZIP code.", "The existing price filter is optional."],
    generationAction: "Submit the meal search, then review personalized meal cards for up to three nearby restaurants, with up to two meals per restaurant.",
    notes: ["Location permission may be required. Cuisine-based suggestions do not verify current menu offerings. Favorites, Add to Meal Plan and the Biometrics handoff are available on meal cards; consumption is not logged automatically.",
      "Restaurant discovery is verified; dedicated ice cream shop, bar or grocery-store discovery is not verified. Explain that limit instead of promising comprehensive specialty-shop coverage."],
  },
  // client/src/pages/MyPerfectBuffetPage.tsx
  my_perfect_buffet: {
    descriptionInput: "Describe the foods actually available in the What's at the buffet? field, by typing or using its voice control.",
    controls: ["Add by category is optional.", "Build My Plates requests plate options."],
    generationAction: "Use Build My Plates after entering the available buffet foods.",
    notes: ["The member reviews the options and logs what they actually ate; opening this page does not log consumption."],
  },
  // client/src/pages/lifestyle/GatheringsPage.tsx
  my_perfect_gatherings: {
    descriptionInput: "Start with What's the occasion? and choose the gathering situation.",
    controls: ["The form changes with the selected situation.", "Servings and additional notes are available."],
    generationAction: "Follow the situation-specific form before using the page's creation action.",
    notes: ["Do not invent a universal sequence or promise Chef transferred event details. The destination owns food creation and safety checks."],
  },
  // client/src/pages/craving-creator.tsx
  craving_creator: {
    descriptionInput: "A craving-description text area accepts typing or the existing voice input.",
    controls: [
      "Servings selector: 1 through 10 recipe servings.",
      "Cooking method is optional: Stovetop, Oven, Air Fryer, Grill, Slow Cooker or No-Cook. Selecting the active option again clears it.",
      "Craving Category is optional and has a Clear control.",
      "Diet and cuisine controls; Custom Dietary Restrictions is shown when an explicit diet override is not active.",
      "Flavor Preference uses personal palate preferences or neutral seasoning for others.",
      "Ingredient Control / Keep It Simple controls whether complementary ingredients may be added to what was listed.",
    ],
    generationAction: "Use the Create action beneath the form when ready; the destination performs generation and its safety checks.",
    notes: [
      "Describe the desired craving; Chef does not need to collect every optional control before opening this feature.",
      "Servings describe recipe yield, not a medical portion prescription.",
      "Safety controls and alerts are not instructions to disable protections. Never recommend bypassing an allergy, glucose or clinical warning to generate food.",
    ],
  },
  // client/src/pages/lifestyle/CreateDishPage.tsx
  create_a_dish: {
    descriptionInput: "The dish-description field is editable, including the reviewed idea transferred from Chef.",
    controls: ["Servings selector.", "Cooking preferences and optional notes.", "Ingredient Control / Keep It Simple."],
    generationAction: "Create My Dish starts the destination's creation workflow.",
    notes: ["Review or edit a transferred idea before creating. Opening the page does not automatically generate food."],
  },
  // client/src/pages/fridge-rescue.tsx
  fridge_rescue: {
    descriptionInput: "The ingredient field accepts the ingredients the member already has and wants to use.",
    controls: ["Optional Cooking method choices.", "Servings choices.", "Keep It Simple ingredient control."],
    generationAction: "The page's generation action uses the entered ingredients and selected preferences.",
    notes: ["Enter ingredients on the destination; Chef has no approved ingredient-prefill handoff. Do not promise that missing ingredients will be bought or pantry inventory updated."],
  },
  // client/src/pages/BeverageCreator.tsx
  beverage_creator: {
    descriptionInput: "Describe the drink in the free-text field, or use the drink-type and flavor controls.",
    controls: [
      "Drink Type includes Cocktail and Dive Bar alongside ordinary drink types.",
      "Flavor selector and optional Additional Notes.",
      "Serving Size offers single, two drinks, pitcher or party-batch choices.",
      "Optional Dietary Requirements.",
    ],
    generationAction: "The page's drink-creation action starts beverage generation.",
    notes: ["Description versus selector requirements are validated by the page; do not insist every selector must be filled when a description is provided.", "No ordinary Chef drink-prefill contract exists; do not reuse Hydration's tokens."],
  },
  // client/src/pages/AthleteBeverageCreator.tsx
  athlete_beverage_creator: {
    descriptionInput: "Describe a performance drink in the free-text field.",
    controls: ["Performance Goal, Drink Type and Flavor selectors.", "Optional Additional Notes.", "Serving Size and Dietary Requirements controls."],
    generationAction: "Create My Drink starts the destination's beverage workflow.",
    notes: ["The page validates required inputs. Performance Goal is about the drink's purpose, not permission to invent personal electrolyte, fluid or macro targets."],
  },
  // client/src/pages/HydrationCenter.tsx and components/HydrationFourDoorPanels.tsx
  hydration_center: {
    descriptionInput: "Open My Perfect Hydration Center, then choose the section that matches your need. Chef opens the Hub, not a preselected section.",
    controls: [
      "Today's Hydration: select a beverage, log a quick-add or custom amount, and review total fluids and plain water in the member's account measurement units.",
      "Everyday Hydration: use practical barrier-based suggestions or Create a Hydration Beverage. Direct beverage creation does not require optional preference consent or a selected barrier.",
      "Athletic Hydration: supply activity context for practical support and an optional Athlete Beverage Creator handoff, not a fluid-replacement formula.",
      "Sick-Day Hydration: select what makes fluids difficult, review tolerability guidance and heed warning signs. This may help with difficulty tolerating fluids, not every report of nausea.",
      "Liquid Nutrition Support: enter only the explicit temporary liquid-diet instructions received. User-entered instructions remain unverified; Creator handoffs require complete, active, professionally verified instructions.",
      "Hydration Preferences: expand to review optional barriers, flavor, temperature and carbonation preferences, then explicitly consent and save or opt out.",
      "Hydration History: expand to review today's entries or the 7-day and 30-day recorded totals.",
      "Learn about hydration: expand for reviewed sources, educational resources and detailed instructions. The page walkthrough introduces all eight main areas.",
    ],
    generationAction: "Hydration Center does not itself generate recipes. Its existing Everyday/Athletic Creator links can lead to beverage creation, which still requires the member's action in the destination.",
    notes: [
      "For making a regular shake, Beverage Creator is more appropriate. A shake is not automatically suitable for nausea or a prescribed liquid diet, and hydration is not a replacement for necessary nutrition.",
      "Chef does not transfer symptoms, prefill requests, select a section, activate protocols or manufacture Hydration handoff tokens. Current access and destination safeguards still apply.",
      "Do not invent fluid/electrolyte prescriptions or comprehensive medication checks. Preserve current clinical instructions; necessary medical assessment or urgent care takes priority over navigation.",
    ],
  },
  // client/src/pages/CravingDessertCreator.tsx
  dessert_creator: {
    descriptionInput: "Describe the dessert or use the dessert-type and flavor controls.",
    controls: [
      "Dessert-type and flavor selections; cake-specific controls appear for the appropriate cake selection.",
      "Additional Notes for requested details.",
      "Recipe yield describes how much the whole recipe makes, not how much one person eats.",
      "Optional Dietary Requirements.",
    ],
    generationAction: "Use the destination's dessert-creation action when ready.",
    notes: ["Yield options depend on the chosen dessert. Do not invent a universal serving range or instruct one person to eat an entire recipe."],
  },
};

/**
 * Development-only review of three existing features, not a routing engine.
 * These are source-verified capability facts and judgment guidance, never
 * medical eligibility, consent, or permission to navigate.
 */
const DEVELOPMENT_DRINK_SUITABILITY = {
  beverage_creator: {
    purpose: "Create ordinary beverage recipes for enjoyment, variety or a chosen drink, including smoothies, protein shakes, milkshakes, coffee, mocktails, cocktails and low-sugar drink requests.",
    suitableNeeds: ["Ordinary beverage recipe creation for personal preparation or to show a bartender. Prefer Beverage Creator for ordinary drinks, including cocktails, shakes and smoothies."],
    notFor: ["Assessing impaired food or fluid tolerance, prescribing liquid nutrition, treating illness, or calculating hydration targets.", "Athlete Beverage Creator is the specialized choice for pre-workout and performance-specific formulation; ordinary protein shakes overlap."],
    informationNeeded: ["Whether the member wants a personalized drink recipe rather than advice, existing menu ordering or product discovery, only if unresolved.", "Whether a circumstance affecting intake leaves a material safety or usefulness question unresolved; a drink format alone does not settle that."],
    offerWhen: "Offer naturally when ordinary beverage creation is useful and relevant uncertainty is resolved. A useful nutrition answer may include a suitable offer; not every answer needs one.",
    deferWhen: "A shake proposed as a way to cope with difficulty eating or drinking does not by itself establish ordinary beverage creation as the next step. Address the concern and any material uncertainty or necessary care before offering a recipe tool.",
    safetyBoundaries: ["The destination runs current dietary, allergy and clinical checks; a requested shake is not automatically tolerable or nutritionally adequate.", "Low-sugar controls do not guarantee sugar-free output. No medication-specific treatment or new personal targets."],
    relatedFeatures: ["Hydration Center may help an established fluid-intake barrier, not every symptom or drink mention.", "Athlete Beverage Creator serves actual performance-oriented drink creation."],
    verifiedSources: ["client/src/pages/BeverageCreator.tsx", "server/routes/beverage-creator.ts"],
  },
  athlete_beverage_creator: {
    purpose: "Create performance-oriented beverage recipes for training, endurance or recovery; not an individualized hydration prescription.",
    suitableNeeds: ["A member wants to prepare a protein shake, smoothie, pre-workout drink, post-workout recovery shake or other performance beverage."],
    notFor: ["Alcoholic beverage creation; use Beverage Creator for cocktails.", "Fluid-intake tracking, personalized sweat-loss replacement, electrolyte dosing, or treatment of symptoms."],
    informationNeeded: ["Whether the goal is performance beverage creation or help managing hydration around activity, only if context has not settled it.", "The destination collects drink, flavor, serving and preference details; Chef need not interview for all of them."],
    offerWhen: "A clear recovery-shake or other performance drink creation request can receive a natural offer without a detour through Hydration Center. Ordinary protein shakes and smoothies also fit as alternative uses; prefer Beverage Creator unless performance formulation or member preference favors this workflow.",
    deferWhen: "For difficulty staying hydrated during activity, first consider Athletic Hydration support rather than assuming a recipe request. Defer any offer while a material safety question or necessary care remains.",
    safetyBoundaries: ["Preset macro ranges and electrolyte language in the form are recipe directions, not measured individual requirements or fluid-replacement calculations.", "Current destination dietary, allergy, clinical and access safeguards still apply."],
    relatedFeatures: ["Hydration Center's Athletic Hydration section organizes activity timing, type, optional duration and environment, and can hand off to this Creator.", "Beverage Creator and Athlete Beverage Creator overlap on protein shakes and smoothies. Explain the difference when both fit."],
    verifiedSources: ["client/src/pages/AthleteBeverageCreator.tsx", "client/src/components/HydrationFourDoorPanels.tsx", "server/routes/beverage-creator.ts"],
  },
  hydration_center: {
    purpose: "Support fluid intake and practical hydration barriers through Everyday Hydration, Athletic Hydration, Sick-Day Hydration and organization of explicit temporary liquid-diet instructions.",
    suitableNeeds: ["Fluid tracking or practical barriers, including low appetite.", "Difficulty staying hydrated around activity.", "Difficulty tolerating fluids while unwell, when support is appropriate alongside any required care.", "Organizing temporary liquid-diet instructions the member actually received."],
    notFor: ["Ordinary drink creation alone.", "Designing a specialized medical liquid-nutrition plan simply because someone struggles to eat.", "Diagnosis, treatment, comprehensive medication checks or independently prescribed fluid/electrolyte targets."],
    informationNeeded: ["Which underlying fluid-intake or instruction-organization need is present; nausea alone does not establish a hydration goal.", "Clarify food versus fluid tolerance or existing instructions only when it materially changes the next useful recommendation; do not assume a liquid diet was prescribed."],
    offerWhen: "Offer when a verified section addresses the established need and conversational readiness permits it. For long-workout hydration difficulties, Athletic Hydration can be the initial fit; a recovery-shake recipe request instead fits Athlete Beverage Creator.",
    deferWhen: "Prioritize useful coaching, material clarification and necessary medical follow-up over navigation. Do not automatically swap Beverage Creator for Hydration Center after a symptom mention, or repeat an earlier offer after circumstances change.",
    safetyBoundaries: ["Sick-Day Hydration has basic tolerability suggestions and warning signs, not a detailed symptom-adaptive treatment plan.", "Liquid Nutrition Support preserves existing instructions; user confirmation is not professional verification. Creator eligibility requires complete, active, professionally verified instructions; do not promise a complete professional verification workflow or a liquid recipe button.", "No comprehensive medication checks or newly activated pregnancy-specific guidance; preserve existing care instructions and current availability restrictions.", "Necessary care is never delayed for a question, Hub visit or drink recipe."],
    relatedFeatures: ["Everyday support can lead to Beverage Creator and Athletic support can lead to Athlete Beverage Creator through the Hub's own signed handoffs.", "Chef opens the Hub only: no section selection, symptom transfer, protocol activation or manufactured handoff tokens."],
    verifiedSources: ["client/src/pages/HydrationCenter.tsx", "client/src/components/HydrationFourDoorPanels.tsx", "server/services/hydration/hydrationHubService.ts", "shared/hydration/fourDoor.ts", "shared/pregnancyAvailability.ts"],
  },
} satisfies Partial<Record<CoachDestinationId, FeatureSuitability>>;

/** Source-reviewed activity distinctions; never keyword routing or new access. */
const DEVELOPMENT_FOOD_SUITABILITY = {
  my_perfect_getaway: {
    purpose: "Explore food decisions across a travel destination or venue, including cruise-wide dining options.",
    suitableNeeds: ["General cruise food planning or exploration across airports, theme parks, resorts and other supported travel venues."],
    notFor: ["Overriding a clearly stated immediate task simply because a cruise or travel is mentioned.", "Assuming general venue dining guidance includes My Perfect Buffet's actual-food plate-selection workflow, restaurant ordering or automatic internal navigation."],
    informationNeeded: ["Whether the member needs general travel-dining exploration or help with an immediate food activity, only if unresolved. Venue and any offered dining-area choices belong to the destination."],
    offerWhen: "Travel-wide food planning is the actual goal. Use the exact verified label My Perfect Getaway, not an invented plural feature or route.",
    deferWhen: "For foods actually present at a buffet, consider My Perfect Buffet; for ordering at a selected restaurant, Restaurant Assistant; for restaurant discovery, Find Meals Near Me. Do not repeat an earlier travel offer after the immediate task changes.",
    safetyBoundaries: ["Chef's approved destination and outer page require Clinical access; internal page or API checks do not relax that boundary. Existing dietary, allergy, clinical and physician safeguards remain authoritative.", "Travel suggestions and venue/zone information do not verify current menus, stock or accommodations. Chef transfers no venue, zone, cruise or symptom context and does not open an internal workflow."],
    relatedFeatures: ["My Perfect Buffet handles selecting food from actual buffet offerings, including on a cruise.", "Restaurant Assistant and Find Meals Near Me address the immediate restaurant activity rather than the broad travel circumstance."],
    verifiedSources: ["client/src/pages/lifestyle/MyPerfectGetaway.tsx", "server/routes/getaway.ts", "client/src/components/Router.tsx", "shared/coaching/navigation.ts"],
  },
  my_perfect_buffet: {
    purpose: "Choose plates from foods actually available at a buffet, including a cruise buffet.",
    suitableNeeds: ["The member is about to eat at a buffet and wants help choosing among the available foods."],
    notFor: ["Cruise-wide venue exploration, finding a restaurant, ordering at a selected restaurant, or inventing foods available at the buffet."],
    informationNeeded: ["Whether the member is selecting from an actual buffet, only if unresolved. The destination collects What's at the buffet? or optional category entries; Chef need not collect every food before recommending it."],
    offerWhen: "Actual buffet-food selection is clear, even when the broader context is a cruise, holiday or other event. Do not detour through My Perfect Getaway.",
    deferWhen: "A cruise or event mention alone does not establish buffet dining. Ask one activity question only if needed; do not repeat an already answered distinction.",
    safetyBoundaries: ["Existing Pro access, dietary, allergy, clinical and physician safeguards remain authoritative. Food names and estimated nutrition are not verified allergen clearance or guaranteed buffet availability.", "Build My Plates starts the existing plate-recommendation workflow. Chef has no food-list prefill, automatic plate generation, consumption logging or transfer from Getaway."],
    relatedFeatures: ["My Perfect Getaway explores general travel dining, not an assumed container for every cruise activity.", "Restaurant Assistant serves a chosen restaurant; Find Meals Near Me serves restaurant discovery."],
    verifiedSources: ["client/src/pages/MyPerfectBuffetPage.tsx", "server/routes/buffet.ts", "client/src/components/Router.tsx", "shared/coaching/navigation.ts"],
  },
  craving_creator: {
    purpose: "Satisfy an immediate personal sweet or savory food craving, often a smaller or individually portioned choice, including chicken nuggets, dessert treats, shakes and smoothies.",
    suitableNeeds: ["A chosen personal craving to prepare, including one, two or several recipe servings."],
    notFor: ["A complete cake or pie, an explicitly chosen family-dinner recipe, full occasion planning or restaurant discovery. Dedicated sushi and beverage creators provide more specialized preparation workflows."],
    informationNeeded: ["Personal craving versus a complete dessert or shared meal, only when genuinely unresolved. Do not collect exact servings to choose the feature."],
    offerWhen: "Personal craving and preparation intent are clear. Multiple servings do not disqualify a craving; use occasion=snack for this workflow, including sweet cravings and personal shake or smoothie cravings.",
    deferWhen: "A food name or generic dessert wish alone may leave intent unclear. Ask one useful distinction, then use the answer without a fixed question count.",
    safetyBoundaries: ["The current form offers 1–10 recipe servings; this is a UI range, not a routing threshold or a single-serving restriction.", "Existing dietary, allergy, clinical and physician safeguards remain authoritative. No general Chef prefill or automatic generation."],
    relatedFeatures: ["Dessert Creator makes a full dessert; Create a Dish serves a chosen dish or family meal. My Perfect Gatherings plans the full occasion, not every holiday food."],
    verifiedSources: ["client/src/pages/craving-creator.tsx", "server/services/coaching/conciergeGoal.ts", "shared/coaching/navigation.ts"],
  },
  dessert_creator: {
    purpose: "Create a complete dessert such as a whole cake, pie or shareable dessert recipe.",
    suitableNeeds: ["A whole apple pie, cake, or complete dessert to share with family or at an event."],
    notFor: ["Automatically handling every sweet craving or planning an entire holiday meal."],
    informationNeeded: ["Personal treat versus full dessert, only if not already clear. Serving count may inform intent but is never the sole routing rule."],
    offerWhen: "The member explicitly wants a complete dessert; a whole pie or cake request needs no repeated size question, even when it is for a holiday.",
    deferWhen: "An unspecified dessert wish still needs a useful intent distinction; do not interrogate for the destination's category, flavor, yield or dietary inputs.",
    safetyBoundaries: ["Yield options depend on dessert type, not a universal portion range. A whole recipe is not an instruction for one person to consume it.", "Existing diet, allergy and clinical validation applies; no Chef recipe generation or general request transfer."],
    relatedFeatures: ["Craving Creator serves personal sweet or savory cravings, including multiple servings. My Perfect Gatherings serves complete occasion meals."],
    verifiedSources: ["client/src/pages/CravingDessertCreator.tsx", "server/services/coaching/conciergeGoal.ts", "shared/coaching/navigation.ts"],
  },
  my_perfect_gatherings: {
    purpose: "Plan a complete food experience or multi-course meal for a gathering, holiday or group occasion.",
    suitableNeeds: ["A complete Thanksgiving or Christmas dinner, cookout, birthday celebration, reunion or dinner party when the full occasion is the task."],
    notFor: ["A single Thanksgiving side dish, a single holiday pie, or ordinary family-dish preparation merely because a group or holiday is mentioned."],
    informationNeeded: ["The complete occasion versus one dish or dessert, only if unresolved. The destination collects its situation-specific details and serving size."],
    offerWhen: "The member clearly wants help with the whole occasion; do not ask for courses, cuisine or guest count before offering the verified destination.",
    deferWhen: "A holiday word alone does not establish an occasion-planning goal. Choose the dish or dessert creator when that is the actual task.",
    safetyBoundaries: ["The page has What's the occasion?, situation-specific forms, Serving size and Create My Experience; do not invent universal cuisine or dietary-override controls.", "Profile dietary information and existing dietary, allergy, clinical and physician safeguards govern generation. No general Chef request transfer or automatic generation."],
    relatedFeatures: ["Create a Dish handles a chosen dish; Dessert Creator handles a complete dessert. Group size alone does not select Gatherings."],
    verifiedSources: ["client/src/pages/lifestyle/GatheringsPage.tsx", "server/routes/gatherings.ts", "shared/coaching/navigation.ts"],
  },
  sushi_creator: {
    purpose: "Create personalized sushi recipes for personal preparation or to show a restaurant sushi chef.",
    suitableNeeds: ["Creating personalized sushi, rolls or nigiri for personal preparation or preparation by a restaurant sushi chef."],
    notFor: ["Finding a sushi restaurant, choosing existing menu items, or assuming recipe creation from a sushi preference alone."],
    informationNeeded: ["Personalized sushi creation versus restaurant discovery or existing menu selection, only when unresolved."],
    offerWhen: "Personalized sushi creation is established, regardless of who will prepare it. Do not collect recipe inputs before offering it.",
    deferWhen: "A sushi craving alone leaves the activity unresolved. Distinguish recipe creation, restaurant discovery and existing menu selection only as needed.",
    safetyBoundaries: ["The form has a sushi description, optional Dietary Preference, Number of Servings (1–10), Flavor Preference and Create My Sushi. Do not invent cuisine controls.", "Existing recipe, allergy, dietary, clinical and access safeguards remain authoritative; no general Chef prefill or promise that raw fish is universally safe."],
    relatedFeatures: ["Find Meals Near Me discovers restaurants; Restaurant Assistant helps choose food at an already selected restaurant."],
    verifiedSources: ["client/src/pages/SushiCreator.tsx", "server/services/coaching/conciergeGoal.ts", "shared/coaching/navigation.ts"],
  },
  restaurant_guide: {
    purpose: "Help choose what to order at a restaurant the member has already selected.",
    suitableNeeds: ["Ordering sushi or another meal at an identified restaurant, not finding somewhere to eat."],
    notFor: ["Sushi preparation, recipe creation, or discovery when no restaurant has been selected."],
    informationNeeded: ["Whether the restaurant is already chosen, only if unresolved. The destination collects craving, restaurant and ZIP inputs."],
    offerWhen: "Restaurant-ordering intent and a chosen restaurant are clear; do not repeat a home-versus-restaurant question.",
    deferWhen: "If the goal is to find a restaurant, consider Find Meals Near Me instead. Food names alone establish neither destination.",
    safetyBoundaries: ["Existing nutrition, allergy, clinical and access checks apply. Confirm current menu items and accommodations with the restaurant; guidance is not guaranteed menu or allergen verification.", "No Chef location/craving transfer, automatic search, order placement or purchase."],
    relatedFeatures: ["Find Meals Near Me discovers restaurants; Sushi Creator designs personalized sushi recipes."],
    verifiedSources: ["client/src/pages/SocialRestaurantGuide.tsx", "shared/coaching/navigation.ts"],
  },
  find_meals_near_me: {
    purpose: "Discover nearby restaurants and suggested meals when the member wants somewhere to eat.",
    suitableNeeds: ["Finding a sushi restaurant or another restaurant when none is selected."],
    notFor: ["Personalized sushi recipe creation, ordering at an already chosen restaurant, grocery discovery or guaranteed specialty-store coverage."],
    informationNeeded: ["Discovery versus ordering at a selected restaurant, only if unresolved. ZIP/location and optional filters belong to the destination."],
    offerWhen: "A restaurant-discovery request is clear. Do not ask whether the member wants to cook when they already asked to find a restaurant.",
    deferWhen: "An unexplained sushi craving may require a making-versus-eating-out distinction. Use prior answers rather than restarting discovery.",
    safetyBoundaries: ["Suggestions do not verify live menus, stock or accommodations; preserve dietary, allergy, clinical and access safeguards.", "No Chef location/craving transfer, automatic search or completed order. Existing search is restaurant-filtered, not guaranteed dedicated-shop coverage."],
    relatedFeatures: ["Restaurant Assistant serves ordering at a selected restaurant; Sushi Creator supports personalized recipe creation."],
    verifiedSources: ["client/src/pages/SocialFindMeals.tsx", "shared/coaching/navigation.ts"],
  },
  create_a_dish: {
    purpose: "Create standalone recipes for a chosen dish or meal, including alternative shake and smoothie creation, without requiring a meal plan.",
    suitableNeeds: ["Preparation help for a particular dish, such as making chicken soup; the activity, not the food name, establishes fit."],
    notFor: ["Planning what groceries to purchase for a meal, product discovery, product-label evaluation, or choosing restaurant food.", "Prefer dedicated creators for matching cravings, desserts, sushi and drinks. Preserve supported alternative uses without treating capabilities as mutually exclusive."],
    informationNeeded: ["Whether the goal is preparing a dish or shopping for a meal, only if unresolved in the member's words and history.", "The destination collects servings and preparation preferences; do not interview for these before offering it."],
    offerWhen: "A chosen dish and preparation intent are sufficient for a relevant offer. Do not divert a clear cooking request to Grocery Store Coach or ask a shopping question already answered.",
    deferWhen: "Clarify only a genuinely unresolved activity or destination choice, and prioritize necessary care or safety concerns.",
    safetyBoundaries: ["Existing recipe, dietary, allergy, clinical and physician safeguards remain authoritative.", "The approved handoff carries only a member-grounded editable idea; opening does not generate food or grant access."],
    relatedFeatures: ["Grocery Store Coach > Build a Meal serves grocery-shopping meal planning.", "Find a Product discovers groceries to buy; Product Scan evaluates an actual product."],
    verifiedSources: ["client/src/pages/lifestyle/CreateDishPage.tsx", "server/routes.ts", "server/services/coaching/conciergeGoal.ts", "shared/coaching/navigation.ts"],
  },
  grocery_create_meal: {
    purpose: "Grocery Store Coach > Build a Meal helps plan a meal and the ingredients to purchase, with a generated meal and corresponding shopping list.",
    suitableNeeds: ["Grocery shopping or planning what to purchase for a meal, including a named dish when shopping is the actual goal."],
    notFor: ["Merely wanting to prepare a chosen dish without a shopping goal.", "Finding a packaged product, scanning a label, or generating a weekly meal board."],
    informationNeeded: ["Whether the member needs meal-shopping help rather than dish preparation, only if context has not settled it.", "How many people? and the meal request are entered in the destination; Chef need not collect them first."],
    offerWhen: "Recommend when the member's shopping or purchase-planning goal is clear; the exact UI tab is Build a Meal, not Create a Meal.",
    deferWhen: "Do not infer grocery shopping from soup or another food mention. Ask one activity question only when needed; use prior answers.",
    safetyBoundaries: ["Existing Pro access, authorized nutrition context, dietary, allergy, clinical and final food validation remain authoritative.", "Chef opens Shopping List only: no automatic Coach sheet, tab selection, request transfer, list writes or meal generation."],
    relatedFeatures: ["Create a Dish serves a chosen dish preparation request.", "Find a Product is the other Grocery Store Coach tab; Product Scan is separate."],
    verifiedSources: ["client/src/components/shopping/GroceryStoreCoachSheet.tsx", "client/src/i18n/locales/en.json", "server/routes/groceryCoach.ts", "server/routes.ts", "shared/coaching/navigation.ts"],
  },
  grocery_find_product: {
    purpose: "Grocery Store Coach > Find a Product discovers grocery products to buy using the member's onboarding and nutrition profile.",
    suitableNeeds: ["Locating or choosing a type of grocery product while shopping or planning a purchase."],
    notFor: ["Evaluating the label of an actual product the member has or is considering; that is Product Scan.", "Preparing a recipe, meal-shopping planning, or verifying live retailer inventory."],
    informationNeeded: ["Discovery of something to buy versus evaluation of an actual product, only if genuinely unresolved.", "The member enters the product request in Find a Product; Chef does not collect every product detail."],
    offerWhen: "The goal is grocery product discovery, not merely a food or brand mention. Explain that the member opens Grocery Store Coach and selects Find a Product after arriving in Shopping List.",
    deferWhen: "Clarify discovery versus label evaluation only when needed. Do not replace a clear meal or dish request with product search.",
    safetyBoundaries: ["Grocery Store Coach's Pro entry and the product endpoint's active-access, current-profile and evidence safeguards still apply.", "The workflow seeks three suitable recommendations; never invent products to reach three, guarantee medical suitability or promise stock. No Chef product prefill or automatic tab opening."],
    relatedFeatures: ["Build a Meal plans a meal and ingredients to purchase.", "Product Scan is a separate Shopping List control for actual-product evaluation."],
    verifiedSources: ["client/src/components/shopping/GroceryStoreCoachSheet.tsx", "client/src/i18n/locales/en.json", "server/routes/biometricsRoutes.ts", "shared/coaching/navigation.ts"],
  },
} satisfies Partial<Record<CoachDestinationId, FeatureSuitability>>;

const DEVELOPMENT_FEATURE_SUITABILITY = {
  fridge_rescue: {
    purpose: "Discover meals using ingredients the member already has.",
    suitableNeeds: ["Use existing groceries, leftovers or pantry ingredients to discover something to prepare."],
    notFor: ["A specific chosen dish, grocery purchase planning or restaurant ordering."],
    informationNeeded: ["Whether the member wants to use food already at home or is willing to shop for additional ingredients, only when unclear. Do not collect an ingredient inventory in Ask Chef."],
    offerWhen: "The member wants to prepare food using what is already available at home, without shopping.",
    deferWhen: "Clarify the intended activity if the member has not established what they want to accomplish.",
    safetyBoundaries: ["No automatic ingredient transfer, inventory updates or meal generation. Existing food safeguards apply."],
    relatedFeatures: ["Create a Dish prepares a chosen dish. My Perfect Menu discovers personalized meal ideas without requiring existing ingredients."],
    verifiedSources: ["client/src/pages/fridge-rescue.tsx"],
  },
  my_perfect_menu: {
    purpose: "Discover personalized meal or snack ideas when the member wants meal inspiration.",
    suitableNeeds: ["Explore personalized meal ideas before choosing a dish. Completing an idea uses the existing meal-plan placement workflow."],
    notFor: ["Ingredient-led discovery, a specific recipe request or direct meal-board management."],
    informationNeeded: ["Whether personalized meal inspiration is the intended activity, rather than ordinary hunger, ingredient-led discovery, chosen dish preparation or direct meal planning."],
    offerWhen: "The member wants personalized meal inspiration before selecting a meal.",
    deferWhen: "Clarify whether the member wants ideas, a chosen dish or direct meal planning.",
    safetyBoundaries: ["The destination owns builder resolution, generation and safety checks. No automatic plan changes."],
    relatedFeatures: ["Meal Builders supports direct meal planning. Fridge Rescue uses available ingredients. Create a Dish prepares a chosen dish."],
    verifiedSources: ["client/src/pages/MyPerfectMenu.tsx"],
  },
  meal_builders: {
    purpose: "Create and organize meals directly within the member's assigned meal builder.",
    suitableNeeds: ["Plan meals for a day or week, populate meal slots or continue an existing meal plan. Create With Chef inside the builder supports chosen dishes and beverages within meal slots."],
    notFor: ["Selecting an unauthorized clinical builder or generating an isolated lifestyle recipe outside the meal board."],
    informationNeeded: ["Whether the member wants direct meal planning or personalized inspiration, only when unclear."],
    offerWhen: "The member has established an actual meal-planning goal. Do not infer meal planning from wanting to eat or prepare a single dish or shake.",
    deferWhen: "Clarify the planning objective when genuinely unresolved.",
    safetyBoundaries: ["Existing builder assignment, eligibility, clinical and physician safeguards remain authoritative. Chef opens the landing page only."],
    relatedFeatures: ["My Perfect Menu provides personalized inspiration before adding a meal to the plan. Create a Dish handles standalone recipe preparation."],
    verifiedSources: ["client/src/pages/Builders.tsx"],
  },
  ...DEVELOPMENT_DRINK_SUITABILITY,
  ...DEVELOPMENT_FOOD_SUITABILITY,
};

export function getFeatureUsageKnowledge(environment: string | undefined) {
  const knowledge = { ...FEATURE_USAGE_KNOWLEDGE };
  knowledge.my_perfect_menu = {
    descriptionInput: "Choose Breakfast, Lunch, Dinner or Snack; Snack distinguishes food-style and dessert-style ideas.",
    controls: ["Three personalized text-based ideas, not three meal photographs.", "Choose This selects an idea.",
      "Add to Plan asks for a date and Meal 1–6 or Snack after choosing an idea. An empty-slot click starts creation; an occupied regular slot uses Replace and Create.",
      "Try 3 More replaces the current ideas after confirmation."],
    generationAction: "Complete and add the chosen meal to the selected date/slot, then open the appropriate Meal Builder.",
    notes: ["Performance & Competition requires date and intended slot before generating ideas.",
      "The destination owns subject, effective builder, generation and safety. Chef transfers none of these inputs.",
      "The member may create more meals in the builder or use its My Perfect Menu return control after arriving through Menu.",
      "Do not promise the builder automatically focuses the selected day. Save finished recipes to Favorites to keep them before replacing or deleting planned meals."],
  };
  knowledge.meal_builders = {
    ...FEATURE_USAGE_KNOWLEDGE.meal_builders!,
    descriptionInput: "Open your assigned builder from the Meal Builders landing page.",
    controls: ["Open your assigned builder; existing eligibility and setup rules still apply.",
      ...(environment === "development" ? [
        "Watch Builder Tutorial at the top of the assigned builder for a walkthrough. Remind the member on every builder handoff; this is separate from a Hub Tutorial.",
      ] : []),
      "Inside the member's builder, choose a day and desired Meal 1–6 slot, then use that slot's Create With Chef controls.",
      "Continue creating meals in additional slots. Save Plan saves the board."],
    generationAction: "Use the existing Open Meal Builders button to open the landing page, then open your assigned builder, choose a day and meal slot, and select Create With Chef.",
    notes: [...FEATURE_USAGE_KNOWLEDGE.meal_builders!.notes,
      "Ordinary members generally have one assigned builder; administrators may have access to multiple builders. Do not imply members can freely select a preferred builder or infer administrator authority.",
      "Create With Chef is inside a Meal Builder, not the separate Create a Dish feature or an approved standalone Chef destination.",
      "Chef opens the Meal Builders landing page only, not a chosen builder, day or slot. Do not claim exact onboarding or Macro Calculator completion."],
  };
  knowledge.sushi_creator = {
    descriptionInput: "Choose a Sushi Style; Describe your sushi is an optional text field for additional detail.",
    controls: ["Sushi Style: Roll, Nigiri, Sashimi, Sushi Bowl or Chef's Choice.",
      "Optional Dietary Preference.", "Number of Servings: 1–10 recipe servings.", "Flavor Preference."],
    generationAction: "Create My Sushi starts the destination's creation workflow.",
    notes: ["The destination owns recipe generation and food safeguards. No general Chef sushi prefill or automatic generation.",
      "Do not invent cuisine or Stovetop/Oven controls for Sushi Creator."],
  };
  knowledge.create_a_dish = {
    ...FEATURE_USAGE_KNOWLEDGE.create_a_dish!,
    controls: ["Servings selector.", "Optional diet and cuisine overrides for this recipe, not saved-profile changes.",
      "Cooking method choices include Stovetop and Oven.", "Cooking preferences and optional notes.",
      "Ingredient Control / Keep It Simple."],
  };
  // Correct member-facing terminology only in this authorized Development review.
  knowledge.grocery_create_meal = {
    ...FEATURE_USAGE_KNOWLEDGE.grocery_create_meal!,
    descriptionInput: "In Shopping List, select Grocery Store Coach, then Build a Meal. Describe the meal you want shopping help with.",
  };
  for (const id of Object.keys(DEVELOPMENT_FEATURE_SUITABILITY) as Array<keyof typeof DEVELOPMENT_FEATURE_SUITABILITY>) {
    // Source evidence is maintained here, not sent to the conversation model.
    const { verifiedSources: _sources, ...suitability } = DEVELOPMENT_FEATURE_SUITABILITY[id];
    knowledge[id] = { ...knowledge[id]!, suitability };
  }
  return knowledge;
}
