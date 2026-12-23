import {
  createProtectedMessageResolver,
  type ProtectedCatalog,
} from "./protectedTranslationResolver";

/**
 * Registered Pregnancy source messages.
 * Pending translations remain in the review manifest
 * until the required verification is completed.
 */
export const pregnancyProtectedEnglish = {
  "pregnancy.setupDisclaimer": "My Perfect Pregnancy provides general nutrition education and food-structure support only. It is not a substitute for your OB/GYN, midwife, or registered dietitian. Always follow your healthcare provider's recommendations first.",
  "pregnancy.coachDisclaimer": "Pregnancy Coach provides nutrition education only — not medical advice. Always follow your OB/GYN or midwife's guidance.",
  "pregnancy.foodSafetyDisclaimer": "Food safety guidance is based on FDA, CDC, EPA, and ACOG guidelines. When in doubt about a specific food, consult your OB/GYN or midwife.",
  "pregnancy.physicianLocked": "Pregnancy support is controlled by your physician and cannot be changed here.",
  "pregnancy.alwaysAvoid.alcohol": "Alcohol — zero tolerance (no safe amount)",
  "pregnancy.alwaysAvoid.rawFish": "Raw fish, sushi, sashimi, raw shellfish",
  "pregnancy.alwaysAvoid.rawEggs": "Raw or soft-boiled eggs",
  "pregnancy.alwaysAvoid.deliMeats": "Deli meats / cold cuts (unless heated to 165°F)",
  "pregnancy.alwaysAvoid.smokedSeafood": "Refrigerated smoked salmon / lox",
  "pregnancy.alwaysAvoid.unpasteurizedDairy": "Unpasteurized dairy and soft cheeses (brie, camembert, queso fresco, gorgonzola)",
  "pregnancy.alwaysAvoid.rawSprouts": "Raw sprouts (listeria risk)",
  "pregnancy.alwaysAvoid.highMercuryFish": "High-mercury fish: shark, swordfish, king mackerel, tilefish, bigeye tuna",
  "pregnancy.mercury.preferredHeading": "✓ Preferred (2–3 servings/week safe)",
  "pregnancy.mercury.limitHeading": "⚠ Limit (max 6 oz/week)",
  "pregnancy.mercury.avoidHeading": "✗ Avoid entirely",
  "pregnancy.mercury.preferredFish": "Salmon · Sardines · Trout · Tilapia · Cod · Catfish · Shrimp · Canned light tuna",
  "pregnancy.mercury.limitFish": "Albacore tuna · Halibut · Mahi-mahi · Grouper",
  "pregnancy.mercury.avoidFish": "Shark · Swordfish · King mackerel · Tilefish · Bigeye tuna · Orange roughy · Marlin",
  "pregnancy.listeria.deliMeats": "Deli meats — heat to 165°F (steaming hot) before eating",
  "pregnancy.listeria.pates": "Refrigerated pâtés and meat spreads",
  "pregnancy.listeria.softCheeses": "Soft cheeses made with unpasteurized milk",
  "pregnancy.listeria.smokedSeafood": "Refrigerated smoked seafood",
  "pregnancy.listeria.rawSprouts": "Raw sprouts (alfalfa, bean, clover, radish)",
  "pregnancy.listeria.milkJuice": "Unpasteurized milk and juice",
  "pregnancy.safeCheesesHeading": "✓ Safe Cheeses (Pasteurized)",
  "pregnancy.safeCheeses": "Cheddar, mozzarella, Swiss, Parmesan, Colby, American, pasteurized ricotta, pasteurized cottage cheese, cream cheese, hard cheeses in general.",
  "pregnancy.stage.trying-to-conceive.calorieNote": "Maintain your current calorie intake — focus on nutrient quality.",
  "pregnancy.stage.trying-to-conceive.nutrients": "Folate / Folic Acid (400–800 mcg/day) · Iron · Omega-3 DHA · Antioxidants (vitamins C & E) · Choline",
  "pregnancy.stage.trying-to-conceive.avoidFoods": "High-mercury fish (shark, swordfish, king mackerel) · Alcohol · Excessive caffeine",
  "pregnancy.stage.trimester-1.calorieNote": "No extra calories needed yet — focus on folate and iron quality.",
  "pregnancy.stage.trimester-1.nutrients": "Folate / Folic Acid (600–800 mcg) · Iron (27mg) · Vitamin B6 (1.9mg) · Choline · Vitamin C",
  "pregnancy.stage.trimester-1.avoidFoods": "Raw fish & sushi · Raw or soft-boiled eggs · Deli meats · Soft unpasteurized cheeses · High-mercury fish · Alcohol",
  "pregnancy.stage.trimester-2.calorieNote": "+340 calories above your pre-pregnancy baseline.",
  "pregnancy.stage.trimester-2.nutrients": "Protein (75–100g/day) · Calcium (1,000mg) · Vitamin D (600 IU) · Magnesium · Fiber (25–35g)",
  "pregnancy.stage.trimester-2.avoidFoods": "Raw fish & sushi · Raw or soft-boiled eggs · Deli meats · Soft unpasteurized cheeses · High-mercury fish · Alcohol",
  "pregnancy.stage.trimester-3.calorieNote": "+450 calories above your pre-pregnancy baseline.",
  "pregnancy.stage.trimester-3.nutrients": "DHA Omega-3 (200–300mg) · Iron (27mg) · Choline (450mg) · Vitamin K · Potassium",
  "pregnancy.stage.trimester-3.avoidFoods": "Raw fish & sushi · High-mercury fish · Deli meats · Excess sodium · Large heavy meals · Alcohol",
  "pregnancy.stage.breastfeeding.calorieNote": "+500 calories above your pre-pregnancy baseline.",
  "pregnancy.stage.breastfeeding.nutrients": "Protein (71g/day) · Calcium (1,000mg) · Iodine (290 mcg) · DHA (200–300mg) · Vitamin D (600 IU)",
  "pregnancy.stage.breastfeeding.avoidFoods": "Alcohol (passes into breast milk) · High-mercury fish · Excess caffeine",
  "pregnancy.stage.postpartum.calorieNote": "Return to pre-pregnancy maintenance. Do not restrict — crash dieting disrupts hormones and recovery. If breastfeeding, add +500 calories.",
  "pregnancy.stage.postpartum.nutrients": "Fiber (25–35g/day — gut restoration, estrogen clearance) · Complex carbs — whole grains, legumes, starchy veg (keep them in) · Protein (80–100g/day — tissue repair, collagen rebuilding) · Omega-3 fats — salmon, walnuts, chia (anti-inflammatory) · Vitamin C + Zinc (collagen & skin elasticity) · Iron (replenish birth blood loss)",
  "pregnancy.stage.postpartum.avoidFoods": "Refined sugar & ultra-processed foods (drive inflammation) · Excess sodium (prolongs swelling) · Alcohol (disrupts hormone recovery) · Extreme diets — carnivore, keto, very low carb (contraindicated postpartum)",
  "pregnancy.stage.trimester-1.symptom.nausea": "Ginger tea, bland crackers, small frequent meals, bananas, B6-rich foods",
  "pregnancy.stage.trimester-1.symptom.fatigue": "Iron + vitamin C pairs (spinach + lemon), complex carbs, whole grains",
  "pregnancy.stage.trimester-1.symptom.food-aversions": "Mild, familiar foods — plain grains, soft proteins, cool or room-temperature options",
  "pregnancy.stage.trimester-2.symptom.heartburn": "Avoid acidic/spicy/fried foods, eat smaller meals, oatmeal, bananas, yogurt",
  "pregnancy.stage.trimester-2.symptom.constipation": "Prunes, chia seeds, oats, vegetables, beans — pair with plenty of water",
  "pregnancy.stage.trimester-3.symptom.swelling": "Low-sodium meals, potassium-rich foods (banana, sweet potato, avocado, spinach)",
  "pregnancy.stage.trimester-3.symptom.shortness-of-breath": "Smaller, lighter meals — avoid bloating foods; high-nutrient-density, small portions",
  "pregnancy.stage.trimester-3.symptom.fatigue": "Iron + vitamin C at the same meal; complex carbs; avoid high-sugar foods",
  "pregnancy.validator.alcohol": "Alcohol — zero tolerance during pregnancy (no safe amount established)",
  "pregnancy.validator.rawSeafood": "Raw seafood — listeria and foodborne illness risk during pregnancy",
  "pregnancy.validator.highMercuryFish": "High-mercury fish — avoid during pregnancy (FDA/EPA guidance)",
  "pregnancy.validator.deliMeats": "Deli meats — listeria risk; heat to 165°F before eating during pregnancy",
  "pregnancy.validator.unpasteurized": "Unpasteurized products — listeria risk during pregnancy",
  "pregnancy.validator.rawEggs": "Raw eggs — salmonella risk; use pasteurized eggs during pregnancy",
  "pregnancy.validator.softCheese": "Soft cheese — verify pasteurized before consuming during pregnancy (listeria risk)",
  "pregnancy.stage.trying-to-conceive.focus": "Optimizing nutrient stores before conception",
  "pregnancy.stage.trimester-1.focus": "Neural tube development · Weeks 1–13",
  "pregnancy.stage.trimester-2.focus": "Rapid fetal growth · Weeks 14–27",
  "pregnancy.stage.trimester-3.focus": "Brain development · Iron reserves · Weeks 28–40",
  "pregnancy.stage.breastfeeding.focus": "Milk production · Infant nourishment",
  "pregnancy.stage.postpartum.focus": "Recovery · Body recomposition · Hormone support · Strength",
  "pregnancy.status.notAuthenticated": "Not authenticated",
  "pregnancy.status.bootstrapFailed": "Failed to load bootstrap data",
  "pregnancy.status.messagesRequired": "messages array required",
  "pregnancy.status.messageRequired": "Message required",
  "pregnancy.status.clinicalRequired": "This feature requires a Clinical subscription",
  "pregnancy.status.coachUnavailable": "Pregnancy Coach is temporarily unavailable.",
  "pregnancy.status.setupFailed": "Failed to save pregnancy setup",
  "pregnancy.status.deactivateFailed": "Failed to deactivate pregnancy support",
  "pregnancy.adaptation.overview": "My Perfect Pregnancy is not just a reference guide. When you activate it and set your stage, these rules run automatically across every meal generator — you don't set them per builder.",
  "pregnancy.adaptation.foodSafety": "Raw fish, mercury-heavy fish, deli meats, unpasteurized cheeses, and alcohol are blocked in every builder simultaneously — Create a Dish, Grocery Coach, Restaurant Guide, Fridge Rescue, Meal Board, and more.",
  "pregnancy.adaptation.nutrients": "The app prioritizes what your body needs right now. First trimester: folate and iron. Second: protein and calcium. Third: DHA and choline. Postpartum and breastfeeding have their own separate protocols.",
  "pregnancy.adaptation.symptoms": "The symptoms you set above change what the AI builds for you. Nausea: ginger, B6, bland foods, cool options. Heartburn: no acidic or fried ingredients. Swelling: low sodium, more potassium. Fatigue: iron-rich, complex carbs.",
  "pregnancy.adaptation.protocols": "If you also have Thyroid Support, Cardiac Support, or any other condition active, both protocols run at once. The strictest rule from either always wins.",
  "pregnancy.status.wholeFoodRejected": "Unable to provide a food recommendation that meets the Whole-Food Standard.",
  "pregnancy.status.invalidStage": "Invalid stage"
} as const;

export type PregnancyProtectedMessageKey =
  keyof typeof pregnancyProtectedEnglish;

export const pregnancyApprovedTranslations:
  ProtectedCatalog<PregnancyProtectedMessageKey> = {
    es: {
  "pregnancy.stage.trying-to-conceive.focus": {
    "sourceText": "Optimizing nutrient stores before conception",
    "translation": "Optimización de las reservas de nutrientes antes de la concepción",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.stage.trimester-1.focus": {
    "sourceText": "Neural tube development · Weeks 1–13",
    "translation": "Desarrollo del tubo neural · Semanas 1–13",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.stage.trimester-2.focus": {
    "sourceText": "Rapid fetal growth · Weeks 14–27",
    "translation": "Crecimiento fetal rápido · Semanas 14–27",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.stage.trimester-3.focus": {
    "sourceText": "Brain development · Iron reserves · Weeks 28–40",
    "translation": "Desarrollo cerebral · Reservas de hierro · Semanas 28–40",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.stage.breastfeeding.focus": {
    "sourceText": "Milk production · Infant nourishment",
    "translation": "Producción de leche materna · Nutrición del bebé",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.stage.postpartum.focus": {
    "sourceText": "Recovery · Body recomposition · Hormone support · Strength",
    "translation": "Recuperación · Recomposición corporal · Apoyo hormonal · Fuerza",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.notAuthenticated": {
    "sourceText": "Not authenticated",
    "translation": "No has iniciado sesión",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.bootstrapFailed": {
    "sourceText": "Failed to load bootstrap data",
    "translation": "No se pudieron cargar los datos iniciales",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.messagesRequired": {
    "sourceText": "messages array required",
    "translation": "Se requiere una lista de mensajes",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.messageRequired": {
    "sourceText": "Message required",
    "translation": "Se requiere un mensaje",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.clinicalRequired": {
    "sourceText": "This feature requires a Clinical subscription",
    "translation": "Esta función requiere una suscripción Clinical",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.coachUnavailable": {
    "sourceText": "Pregnancy Coach is temporarily unavailable.",
    "translation": "El Asistente de Embarazo no está disponible por el momento.",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.setupFailed": {
    "sourceText": "Failed to save pregnancy setup",
    "translation": "No se pudo guardar la configuración del embarazo",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.deactivateFailed": {
    "sourceText": "Failed to deactivate pregnancy support",
    "translation": "No se pudo desactivar el apoyo para el embarazo",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  },
  "pregnancy.status.invalidStage": {
    "sourceText": "Invalid stage",
    "translation": "Etapa no válida",
    "reviewer": "AI-assisted linguistic assessment",
    "reviewedAt": "2026-12-10T02:02:34.856Z"
  }
},
  };

export const pregnancyProtectedResolver =
  createProtectedMessageResolver({
    domain: "pregnancy",
    englishCatalog: pregnancyProtectedEnglish,
    approvedCatalog: pregnancyApprovedTranslations,
    rawKeyPrefixes: ["pregnancy."],
  });
