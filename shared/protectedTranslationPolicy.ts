import type { TranslationRisk, TranslationTier } from "./translationIntegrity";

export interface ProtectedTranslationPolicyDefinition {
  readonly risk: TranslationRisk;
  readonly tier: TranslationTier;
  readonly sourceText: string;
  readonly protectedTokens: readonly string[];
  readonly glossaryTerms?: readonly string[];
  readonly productionHumanReviewRequired: boolean;
}

export interface ProtectedTranslationPolicy extends ProtectedTranslationPolicyDefinition {
  readonly registered: boolean;
}

const t1 = (
  risk: "informational" | "evidence",
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk,
  tier: "tier_1_informational_evidence",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: false,
});

const t2 = (
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk: "safety_warning",
  tier: "tier_2_safety_outcomes_thresholds",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: true,
});

const t3 = (
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk: "clinical_boundary",
  tier: "tier_3_care_boundary_legal",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: true,
});

/**
 * Authoritative platform-wide three-tier protected translation policy registry.
 *
 * Classification belongs to the message owner, not the translation record.
 * Unregistered, unknown, or source-modified messages ALWAYS fail closed to
 * Tier 3 (clinical_boundary, registered: false), requiring clinical_linguistic_reviewer.
 * This policy never modifies clinical enforcement, thresholds, or physician authority.
 */
const policies: Record<string, ProtectedTranslationPolicyDefinition> = {
  // Tier 1: Informational & Evidence Disclosures (34 Getaways / Away-From-Home keys)
  "getaway.menu_evidence_notice": t1("evidence", "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.", { glossaryTerms: ["allergy"] }),
  "getaway.profile_protocol_intro": t1("informational", "Get picks matched to your health profile, goals, and any medical protocols"),
  "getawayvenuemeals.profile_evidence_intro": t1("evidence", "Enter the restaurant or dining concept you intend to visit. Its presence and current menu are not independently verified. Your saved nutrition profile applies."),
  "getawayvenuemeals.menu_ingredient_evidence": t1("evidence", "Menu items were found. Complete ingredients and clinical nutrient compliance remain unverified."),
  "getawayvenuemeals.cuisine_evidence": t1("evidence", "Cuisine-based meal suggestions, not a confirmed current menu."),
  "getawayvenuemeals.nutrition_evidence_footer": t1("evidence", "Nutrition refers to one serving; estimates are labeled on the cards. Confirm availability and preparation with the venue."),
  "getaway.ingredientCaution": t1("evidence", "Full restaurant ingredients are unverified. These are practical dining suggestions, not confirmation of Anti-Inflammatory compliance. Ask about preparation, sauces and substitutions.", { glossaryTerms: ["anti_inflammatory"] }),
  "awayFromHome.disclosure.official": t1("evidence", "Based on published nutrition. May vary by location, customization, or preparation."),
  "awayFromHome.disclosure.estimated": t1("evidence", "Estimates are based on typical preparation and serving size."),
  "awayFromHome.disclosure.mixed": t1("evidence", "Based on published nutrition with requested modifications applied."),
  "getaway.processingUncertain": t1("evidence", "Processing classification is uncertain because venue ingredients and preparation were not verified."),
  "getaway.nutritionUnavailable": t1("informational", "Nutrition guidance is temporarily unavailable. Please try again."),
  "getaway.safetyUnavailable": t1("informational", "Your food safety information could not be verified. No food was generated; please retry."),
  "getaway.clinicalUnavailable": t1("informational", "Clinical guidance temporarily unavailable. Please try again."),
  "getaway.glp1TargetsUnavailable": t1("informational", "GLP-1 clinical targets temporarily unavailable. Please try again.", { glossaryTerms: ["glp1"] }),
  "getaway.restaurantCompositionEstimated": t1("evidence", "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant."),
  "getaway.restaurantCompositionUnverified": t1("evidence", "Menu items were found, but complete ingredients, preparation, and clinical nutrient compliance were not verified. Confirm details with the restaurant."),
  "restaurantPortions.clinicalVerificationNotice": t1("evidence", "Restaurant ingredients, preparation, and nutrition are not fully verified. Nutrition numbers are estimates, not proof of clinical compliance; confirm details with the restaurant."),
  "getawayAvailability.menuCandidates": t1("evidence", "Published chain-menu candidates: {{items}}. Ingredients, clinical suitability and availability at this outlet still need confirmation."),
  "getawayAvailability.legacyMenuNotice": t1("evidence", "Saved menu information requires confirmation. Ask the restaurant about current availability, ingredients, preparation and suitability for your dietary and clinical requirements."),
  "restaurant.foodContextUnresolved": t1("informational", "Food context could not be resolved safely."),
  "restaurant.acknowledgementExpired": t1("informational", "This acknowledgement expired or does not match the current food request. Please review the recommendation again."),
  "restaurant.safetyInformationUnavailable": t1("informational", "Your active food-safety information is unavailable. Please try again."),
  "restaurant.recommendationsUnavailable": t1("evidence", "Suitable meal recommendations could not be verified. Please try again or confirm ingredients with the restaurant."),
  "restaurant.unverifiedSuggestions": t1("evidence", "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant."),
  "restaurant.menuCompositionUnverified": t1("evidence", "Menu items were found. Complete ingredients, preparation and clinical nutrient compliance were not verified."),
  "restaurant.processingUncertain.ai": t1("evidence", "Processing classification is uncertain because restaurant ingredients and preparation were not verified."),
  "restaurant.processingUncertain.verifiedMenu": t1("evidence", "Processing classification is uncertain because restaurant ingredients and preparation were not verified."),
  "getaway.rejectedChoices": t1("informational", "No meal suggestions passed the checks for this request. {{reasons}}"),
  "wholeFood.clearProductPattern": t1("informational", "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used."),
  "wholeFood.industrialAdditives": t1("informational", "Multiple industrial additive markers suggest an ultra-processed formulation."),
  "wholeFood.undocumentedPurpose": t1("informational", "A processed nutrition product was identified without a documented matching need."),
  "wholeFood.packagedProductPattern": t1("informational", "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used."),
  "wholeFood.preserveDishIdentity": t1("informational", "Preserve the dish identity and required nutrition purpose while using a stronger practical form."),

  // Tier 2: Pre-Authored Safety Outcomes, Restrictions & Thresholds (29 keys)
  "getaway.dietaryConflict": t2("A suggested food conflicts with your required dietary pattern ({{reasons}})."),
  "getaway.allergyConflict": t2("A suggested food contains a known allergy term ({{allergens}}).", { glossaryTerms: ["allergy"] }),
  "getaway.preparationConflict": t2("Preparation conflicts with your active rules: \"{{phrase}}\"."),
  "getaway.glp1FatCeiling": t2("A meal's estimated fat ({{fat}} g) exceeds your active GLP-1 per-meal limit ({{limit}} g).", { protectedTokens: ["g"], glossaryTerms: ["glp1"] }),
  "getaway.alphaGalIngredientEvidence": t2("Ingredient details are required to verify this food against the active Alpha-gal allergy.", { glossaryTerms: ["alpha_gal", "allergy"] }),
  "getaway.pregnancyIngredientEvidence": t2("Ingredient details are required to verify pregnancy food safety.", { glossaryTerms: ["pregnancy"] }),
  "restaurant.verifiedIngredientsUnavailable": t2("This restaurant has no verified menu ingredients for your active food-safety restrictions. Ask the venue for complete ingredients or choose a restaurant with verified details."),
  "restaurant.menuIngredientsIncomplete": t2("This restaurant menu does not provide complete verified ingredients for your active food-safety restrictions. Confirm details with the venue."),
  "restaurant.alphaGalEvidenceUnavailable": t2("The restaurant's complete ingredients and preparation have not been verified for Alpha-gal.", { glossaryTerms: ["alpha_gal"] }),
  "restaurant.glucoseProduceAdvisory": t2("Restaurant ingredient details were not verified. Ask to use only your approved glucose-state fruits and vegetables, and do not assume unlisted produce is suitable.", { glossaryTerms: ["glucose"] }),
  "thyroid.hardBlock": t2("Hard block: {{label}}"),
  "thyroid.pseudoscience": t2("Pseudoscientific claim detected: {{label}}"),
  "thyroid.iodineSupplement": t2("Iodine supplement (kelp/seaweed supplement)"),
  "thyroid.alcohol": t2("Alcohol"),
  "thyroid.energyDrink": t2("Energy drink"),
  "thyroid.sodaEnergyDrink": t2("Soda / energy drink"),
  "thyroid.deepFried": t2("Deep fried preparation"),
  "thyroid.fastFood": t2("Fast food"),
  "thyroid.detoxClaim": t2("'thyroid detox' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.cleanseClaim": t2("'thyroid cleanse' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.healClaim": t2("'heal your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.reverseHashimotoClaim": t2("'reverse Hashimoto's' claim", { glossaryTerms: ["hashimoto"] }),
  "thyroid.boostClaim": t2("'boost your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.cureClaim": t2("'cure thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.healingProtocolClaim": t2("'thyroid healing protocol' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.fixClaim": t2("'fix your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.naturalTreatmentClaim": t2("'naturally treat thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.superfoodClaim": t2("'thyroid superfood' wellness trope", { glossaryTerms: ["thyroid"] }),

  // Tier 3: Care-Boundary & Legal/Medical Scope Disclaimers (2 registered keys)
  "coachbubble.professional_boundary_notice": t3("These are suggestions to help you make an informed choice right now. If you're working with a coach, dietitian, or physician, please follow their guidance and check with them about concerns or changes to your nutrition or health plan."),
  "getaway.pregnancyPause": t3("My Perfect Pregnancy — Coming Soon in Clinical. Existing Pregnancy settings are preserved. Daily calorie and macro targets are not pregnancy-adjusted. Breastfeeding/postpartum-specific automated guidance is paused; follow your healthcare provider's advice.", { glossaryTerms: ["my_perfect_pregnancy", "clinical_brand", "pregnancy"] }),

  // Pregnancy: protected medical and physician-authority boundaries
  "pregnancy.coachDisclaimer": t3("Pregnancy Coach provides nutrition education only — not medical advice. Always follow your OB/GYN or midwife's guidance."),
  "pregnancy.foodSafetyDisclaimer": t3("Food safety guidance is based on FDA, CDC, EPA, and ACOG guidelines. When in doubt about a specific food, consult your OB/GYN or midwife.", { protectedTokens: ["FDA", "CDC", "EPA", "ACOG"] }),
  "pregnancy.physicianLocked": t3("Pregnancy support is controlled by your physician and cannot be changed here."),
  "pregnancy.setupDisclaimer": t3("My Perfect Pregnancy provides general nutrition education and food-structure support only. It is not a substitute for your OB/GYN, midwife, or registered dietitian. Always follow your healthcare provider's recommendations first.", { glossaryTerms: ["my_perfect_pregnancy"] }),

  // Pregnancy: existing core food-safety statements
  "pregnancy.alwaysAvoid.alcohol": t2("Alcohol — zero tolerance (no safe amount)"),
  "pregnancy.alwaysAvoid.rawFish": t2("Raw fish, sushi, sashimi, raw shellfish"),
  "pregnancy.alwaysAvoid.rawEggs": t2("Raw or soft-boiled eggs"),
  "pregnancy.alwaysAvoid.deliMeats": t2("Deli meats / cold cuts (unless heated to 165°F)", {"protectedTokens": ["165°F"]}),
  "pregnancy.alwaysAvoid.smokedSeafood": t2("Refrigerated smoked salmon / lox"),
  "pregnancy.alwaysAvoid.unpasteurizedDairy": t2("Unpasteurized dairy and soft cheeses (brie, camembert, queso fresco, gorgonzola)", {"glossaryTerms": ["pasteurized_unpasteurized"]}),
  "pregnancy.alwaysAvoid.rawSprouts": t2("Raw sprouts (listeria risk)", {"glossaryTerms": ["listeria"]}),
  "pregnancy.alwaysAvoid.highMercuryFish": t2("High-mercury fish: shark, swordfish, king mackerel, tilefish, bigeye tuna", {"glossaryTerms": ["mercury"]}),

  // Pregnancy: mercury, listeria and cheese guidance
  "pregnancy.mercury.preferredHeading": t2("✓ Preferred (2–3 servings/week safe)", {"protectedTokens": ["2–3"]}),
  "pregnancy.mercury.limitHeading": t2("⚠ Limit (max 6 oz/week)", {"protectedTokens": ["6 oz"]}),
  "pregnancy.mercury.avoidHeading": t2("✗ Avoid entirely"),
  "pregnancy.listeria.deliMeats": t2("Deli meats — heat to 165°F (steaming hot) before eating", {"protectedTokens": ["165°F"]}),
  "pregnancy.listeria.pates": t2("Refrigerated pâtés and meat spreads"),
  "pregnancy.listeria.softCheeses": t2("Soft cheeses made with unpasteurized milk", {"glossaryTerms": ["pasteurized_unpasteurized"]}),
  "pregnancy.listeria.smokedSeafood": t2("Refrigerated smoked seafood"),
  "pregnancy.listeria.rawSprouts": t2("Raw sprouts (alfalfa, bean, clover, radish)"),
  "pregnancy.listeria.milkJuice": t2("Unpasteurized milk and juice", {"glossaryTerms": ["pasteurized_unpasteurized"]}),
  "pregnancy.safeCheesesHeading": t2("✓ Safe Cheeses (Pasteurized)", {"glossaryTerms": ["pasteurized_unpasteurized"]}),
  "pregnancy.safeCheeses": t2("Cheddar, mozzarella, Swiss, Parmesan, Colby, American, pasteurized ricotta, pasteurized cottage cheese, cream cheese, hard cheeses in general.", {"glossaryTerms": ["pasteurized_unpasteurized"]}),
  "pregnancy.mercury.preferredFish": t2("Salmon · Sardines · Trout · Tilapia · Cod · Catfish · Shrimp · Canned light tuna"),
  "pregnancy.mercury.limitFish": t2("Albacore tuna · Halibut · Mahi-mahi · Grouper"),
  "pregnancy.mercury.avoidFish": t2("Shark · Swordfish · King mackerel · Tilefish · Bigeye tuna · Orange roughy · Marlin"),

  // Pregnancy: stage-specific nutritional guidance
  "pregnancy.stage.trying-to-conceive.calorieNote": t2("Maintain your current calorie intake — focus on nutrient quality.", {"protectedTokens": []}),
  "pregnancy.stage.trying-to-conceive.nutrients": t2("Folate / Folic Acid (400–800 mcg/day) · Iron · Omega-3 DHA · Antioxidants (vitamins C & E) · Choline", {"protectedTokens": ["400–800 mcg", "Omega-3"]}),
  "pregnancy.stage.trying-to-conceive.avoidFoods": t2("High-mercury fish (shark, swordfish, king mackerel) · Alcohol · Excessive caffeine", {"protectedTokens": [], "glossaryTerms": ["mercury"]}),
  "pregnancy.stage.trimester-1.calorieNote": t2("No extra calories needed yet — focus on folate and iron quality.", {"protectedTokens": []}),
  "pregnancy.stage.trimester-1.nutrients": t2("Folate / Folic Acid (600–800 mcg) · Iron (27mg) · Vitamin B6 (1.9mg) · Choline · Vitamin C", {"protectedTokens": ["600–800 mcg", "27mg", "B6", "1.9mg"]}),
  "pregnancy.stage.trimester-1.avoidFoods": t2("Raw fish & sushi · Raw or soft-boiled eggs · Deli meats · Soft unpasteurized cheeses · High-mercury fish · Alcohol", {"protectedTokens": [], "glossaryTerms": ["mercury", "pasteurized_unpasteurized"]}),
  "pregnancy.stage.trimester-2.calorieNote": t2("+340 calories above your pre-pregnancy baseline.", {"protectedTokens": ["+340"]}),
  "pregnancy.stage.trimester-2.nutrients": t2("Protein (75–100g/day) · Calcium (1,000mg) · Vitamin D (600 IU) · Magnesium · Fiber (25–35g)", {"protectedTokens": ["75–100g", "1,000mg", "600", "25–35g"], "glossaryTerms": ["iu"]}),
  "pregnancy.stage.trimester-2.avoidFoods": t2("Raw fish & sushi · Raw or soft-boiled eggs · Deli meats · Soft unpasteurized cheeses · High-mercury fish · Alcohol", {"protectedTokens": [], "glossaryTerms": ["mercury", "pasteurized_unpasteurized"]}),
  "pregnancy.stage.trimester-3.calorieNote": t2("+450 calories above your pre-pregnancy baseline.", {"protectedTokens": ["+450"]}),
  "pregnancy.stage.trimester-3.nutrients": t2("DHA Omega-3 (200–300mg) · Iron (27mg) · Choline (450mg) · Vitamin K · Potassium", {"protectedTokens": ["Omega-3", "200–300mg", "27mg", "450mg"]}),
  "pregnancy.stage.trimester-3.avoidFoods": t2("Raw fish & sushi · High-mercury fish · Deli meats · Excess sodium · Large heavy meals · Alcohol", {"protectedTokens": [], "glossaryTerms": ["mercury"]}),
  "pregnancy.stage.breastfeeding.calorieNote": t2("+500 calories above your pre-pregnancy baseline.", {"protectedTokens": ["+500"]}),
  "pregnancy.stage.breastfeeding.nutrients": t2("Protein (71g/day) · Calcium (1,000mg) · Iodine (290 mcg) · DHA (200–300mg) · Vitamin D (600 IU)", {"protectedTokens": ["71g", "1,000mg", "290 mcg", "200–300mg", "600"], "glossaryTerms": ["iu"]}),
  "pregnancy.stage.breastfeeding.avoidFoods": t2("Alcohol (passes into breast milk) · High-mercury fish · Excess caffeine", {"protectedTokens": [], "glossaryTerms": ["mercury"]}),
  "pregnancy.stage.postpartum.calorieNote": t2("Return to pre-pregnancy maintenance. Do not restrict — crash dieting disrupts hormones and recovery. If breastfeeding, add +500 calories.", {"protectedTokens": ["+500"]}),
  "pregnancy.stage.postpartum.nutrients": t2("Fiber (25–35g/day — gut restoration, estrogen clearance) · Complex carbs — whole grains, legumes, starchy veg (keep them in) · Protein (80–100g/day — tissue repair, collagen rebuilding) · Omega-3 fats — salmon, walnuts, chia (anti-inflammatory) · Vitamin C + Zinc (collagen & skin elasticity) · Iron (replenish birth blood loss)", {"protectedTokens": ["25–35g", "80–100g", "Omega-3"], "glossaryTerms": ["anti_inflammatory"]}),
  "pregnancy.stage.postpartum.avoidFoods": t2("Refined sugar & ultra-processed foods (drive inflammation) · Excess sodium (prolongs swelling) · Alcohol (disrupts hormone recovery) · Extreme diets — carnivore, keto, very low carb (contraindicated postpartum)", {"protectedTokens": []}),

  // Pregnancy: stage-specific symptom support
  "pregnancy.stage.trimester-1.symptom.nausea": t2("Ginger tea, bland crackers, small frequent meals, bananas, B6-rich foods"),
  "pregnancy.stage.trimester-1.symptom.fatigue": t2("Iron + vitamin C pairs (spinach + lemon), complex carbs, whole grains"),
  "pregnancy.stage.trimester-1.symptom.food-aversions": t2("Mild, familiar foods — plain grains, soft proteins, cool or room-temperature options"),
  "pregnancy.stage.trimester-2.symptom.heartburn": t2("Avoid acidic/spicy/fried foods, eat smaller meals, oatmeal, bananas, yogurt"),
  "pregnancy.stage.trimester-2.symptom.constipation": t2("Prunes, chia seeds, oats, vegetables, beans — pair with plenty of water"),
  "pregnancy.stage.trimester-3.symptom.swelling": t2("Low-sodium meals, potassium-rich foods (banana, sweet potato, avocado, spinach)"),
  "pregnancy.stage.trimester-3.symptom.shortness-of-breath": t2("Smaller, lighter meals — avoid bloating foods; high-nutrient-density, small portions"),
  "pregnancy.stage.trimester-3.symptom.fatigue": t2("Iron + vitamin C at the same meal; complex carbs; avoid high-sugar foods"),

  // Pregnancy: shared ingredient-validator safety messages
  "pregnancy.validator.alcohol": t2("Alcohol — zero tolerance during pregnancy (no safe amount established)", {"protectedTokens": [], "glossaryTerms": ["pregnancy"]}),
  "pregnancy.validator.rawSeafood": t2("Raw seafood — listeria and foodborne illness risk during pregnancy", {"protectedTokens": [], "glossaryTerms": ["listeria", "pregnancy"]}),
  "pregnancy.validator.highMercuryFish": t2("High-mercury fish — avoid during pregnancy (FDA/EPA guidance)", {"protectedTokens": ["FDA/EPA"], "glossaryTerms": ["mercury", "pregnancy"]}),
  "pregnancy.validator.deliMeats": t2("Deli meats — listeria risk; heat to 165°F before eating during pregnancy", {"protectedTokens": ["165°F"], "glossaryTerms": ["listeria", "pregnancy"]}),
  "pregnancy.validator.unpasteurized": t2("Unpasteurized products — listeria risk during pregnancy", {"protectedTokens": [], "glossaryTerms": ["pasteurized_unpasteurized", "listeria", "pregnancy"]}),
  "pregnancy.validator.rawEggs": t2("Raw eggs — salmonella risk; use pasteurized eggs during pregnancy", {"protectedTokens": [], "glossaryTerms": ["salmonella", "pasteurized_unpasteurized", "pregnancy"]}),
  "pregnancy.validator.softCheese": t2("Soft cheese — verify pasteurized before consuming during pregnancy (listeria risk)", {"protectedTokens": [], "glossaryTerms": ["pasteurized_unpasteurized", "listeria", "pregnancy"]}),

  // Pregnancy: informational stage and service messages
  "pregnancy.stage.trying-to-conceive.focus": t1("informational", "Optimizing nutrient stores before conception", {"protectedTokens": []}),
  "pregnancy.stage.trimester-1.focus": t1("informational", "Neural tube development · Weeks 1–13", {"protectedTokens": ["1–13"]}),
  "pregnancy.stage.trimester-2.focus": t1("informational", "Rapid fetal growth · Weeks 14–27", {"protectedTokens": ["14–27"]}),
  "pregnancy.stage.trimester-3.focus": t1("informational", "Brain development · Iron reserves · Weeks 28–40", {"protectedTokens": ["28–40"]}),
  "pregnancy.stage.breastfeeding.focus": t1("informational", "Milk production · Infant nourishment", {"protectedTokens": []}),
  "pregnancy.stage.postpartum.focus": t1("informational", "Recovery · Body recomposition · Hormone support · Strength", {"protectedTokens": []}),
  "pregnancy.status.notAuthenticated": t1("informational", "Not authenticated"),
  "pregnancy.status.bootstrapFailed": t1("informational", "Failed to load bootstrap data"),
  "pregnancy.status.messagesRequired": t1("informational", "messages array required"),
  "pregnancy.status.messageRequired": t1("informational", "Message required"),
  "pregnancy.status.clinicalRequired": t1("informational", "This feature requires a Clinical subscription", { glossaryTerms: ["clinical_brand"] }),
  "pregnancy.status.coachUnavailable": t1("informational", "Pregnancy Coach is temporarily unavailable."),
  "pregnancy.status.setupFailed": t1("informational", "Failed to save pregnancy setup"),
  "pregnancy.status.deactivateFailed": t1("informational", "Failed to deactivate pregnancy support"),
  "pregnancy.adaptation.overview": t2("My Perfect Pregnancy is not just a reference guide. When you activate it and set your stage, these rules run automatically across every meal generator — you don't set them per builder."),
  "pregnancy.adaptation.foodSafety": t2("Raw fish, mercury-heavy fish, deli meats, unpasteurized cheeses, and alcohol are blocked in every builder simultaneously — Create a Dish, Grocery Coach, Restaurant Guide, Fridge Rescue, Meal Board, and more."),
  "pregnancy.adaptation.nutrients": t2("The app prioritizes what your body needs right now. First trimester: folate and iron. Second: protein and calcium. Third: DHA and choline. Postpartum and breastfeeding have their own separate protocols."),
  "pregnancy.adaptation.symptoms": t2("The symptoms you set above change what the AI builds for you. Nausea: ginger, B6, bland foods, cool options. Heartburn: no acidic or fried ingredients. Swelling: low sodium, more potassium. Fatigue: iron-rich, complex carbs."),
  "pregnancy.adaptation.protocols": t2("If you also have Thyroid Support, Cardiac Support, or any other condition active, both protocols run at once. The strictest rule from either always wins."),
  "pregnancy.status.wholeFoodRejected": t2("Unable to provide a food recommendation that meets the Whole-Food Standard."),
  "pregnancy.status.invalidStage": t1("informational", "Invalid stage"),
};

/**
 * Allows any feature domain to register its authoritative protected translation
 * policies into the shared platform registry without creating a new engine.
 * Existing keys cannot be silently overwritten with a different definition.
 */
export function registerProtectedTranslationPolicies(
  domainPolicies: Readonly<Record<string, ProtectedTranslationPolicyDefinition>>,
): void {
  for (const [key, def] of Object.entries(domainPolicies)) {
    if (Object.prototype.hasOwnProperty.call(policies, key)) {
      const existing = policies[key];
      if (
        existing.sourceText !== def.sourceText ||
        existing.risk !== def.risk ||
        existing.tier !== def.tier
      ) {
        throw new Error(
          `Protected translation policy conflict for key "${key}".`,
        );
      }
      continue;
    }
    policies[key] = def;
  }
}

export function listRegisteredProtectedTranslationPolicies(): Readonly<
  Record<string, ProtectedTranslationPolicyDefinition>
> {
  return { ...policies };
}

export function getProtectedTranslationPolicy(
  messageKey: string,
  sourceText: string,
): ProtectedTranslationPolicy {
  const policy = Object.prototype.hasOwnProperty.call(
    policies,
    messageKey,
  ) ? policies[messageKey] : undefined;

  if (policy && policy.sourceText === sourceText) {
    return { ...policy, registered: true };
  }

  return {
    risk: "clinical_boundary",
    tier: "tier_3_care_boundary_legal",
    sourceText,
    protectedTokens: [],
    productionHumanReviewRequired: true,
    registered: false,
  };
}
