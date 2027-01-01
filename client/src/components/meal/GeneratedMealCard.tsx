import { isIncompleteNutrition } from "@shared/knownNutrition";
import { caloriesText, gramsText } from "@/lib/macroDisplay";
import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { MeasurementQuantity } from "@/components/MeasurementQuantity";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { formatCookingTemperatureText } from "@shared/units";
import { Sparkles, Users, Brain, ChefHat, CalendarPlus, Leaf } from "lucide-react";
import ProtocolVisibilityPanel from "@/components/ProtocolVisibilityPanel";
import { formatAmount } from "@/utils/formatAmount";
import { useLocation } from "wouter";
import { useState as useStateCard, useEffect as useEffectCard } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import ShareRecipeButton from "@/components/ShareRecipeButton";
import TranslateToggle from "@/components/TranslateToggle";
import HealthBadgesPopover from "@/components/badges/HealthBadgesPopover";
import { generateMedicalBadges, getUserMedicalProfile } from "@/utils/medicalPersonalization";
import { setQuickView } from "@/lib/macrosQuickView";
import { creatorMealNutrition } from "@/lib/mealMacroSnapshot";
import { CarbSplitSubtext } from "@/components/shared/CarbSplitSubtext";
import type { MacroSourceSlug } from "@/lib/macroSourcesConfig";
import { isFeatureEnabled } from "@/lib/productionGates";
import FavoriteButton from "@/components/FavoriteButton";
import DiabetesProtocolIndicator from "@/components/DiabetesProtocolIndicator";
import DietStyleBadge from "@/components/DietStyleBadge";
import MealClassificationPill, { type DietClassification } from "@/components/MealClassificationPill";
import BuilderSourcePill from "@/components/BuilderSourcePill";
import { getClinicalCoachingLine } from "@/utils/clinicalCoachingLine";
import { writeChefHandoffMeal } from "@/lib/safeChefHandoff";
import { MealImageSlot } from "@/components/ui/MealImageSlot";

export interface GeneratedMealData {
  id: string;
  name: string;
  description?: string;
  mealType?: string;
  ingredients: Array<{
    name: string;
    quantity?: string;
    amount?: number;
    unit?: string;
    notes?: string;
  }>;
  instructions: string[] | string;
  imageUrl?: string | null;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  nutrition?: {
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    starchyCarbs?: number;
    fibrousCarbs?: number;
  };
  medicalBadges?: string[];
  flags?: string[];
  servingSize?: string;
  servings?: number;
  reasoning?: string;
  substitutionNotes?: string[];
  /**
   * Populated by the pipeline after post-generation dietary validation.
   * true  → meal passed vegan/vegetarian/pescatarian validation (show badge)
   * false → meal failed or could not be verified (suppress badge)
   * undefined → legacy / non-vegan diet, badge shows per user preference
   */
  dietaryComplianceVerified?: boolean;
  /** Meal-level diet classification from the server (drives secondary pill). */
  dietClassification?: DietClassification | null;
  diabeticMemory?: import("@/lib/diabeticMemory").DiabeticMemoryContext;
  /** Full compliance section — prep rules, pairing guidance, why-this-complies. */
  complianceSection?: {
    statusLabel: string;
    whyThisComplies: string;
    prepRules: string[];
    pairingGuidance: string[];
  } | null;
}

interface GeneratedMealCardProps {
  generatedMeal: GeneratedMealData;
  mealToShow: GeneratedMealData;
  servings: number;
  onRestart: () => void;
  onContentUpdate?: (updated: Partial<GeneratedMealData>) => void;
  source?: string;
  macroSource?: MacroSourceSlug;
}

export default function GeneratedMealCard({
  generatedMeal,
  mealToShow,
  servings,
  onRestart,
  onContentUpdate,
  source = "unknown",
  macroSource,
}: GeneratedMealCardProps) {
  const { t: translateHeading } = useHeadingCopy();
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const measurementSystem = useMeasurementSystem();
  const userDiet: string = (user as any)?.dietaryRestrictions?.[0] || (user as any)?.dietType || "";
  const isCarnivore = userDiet === "carnivore";
  const CARNIVORE_TIPS = [
    "Higher protein intake works best when hydration is consistent.",
    "Water helps your body process increased protein and fat.",
    "Simple meals. Consistent hydration. Better results.",
  ];
  const [carnTipIdx, setCarnTipIdx] = useStateCard(0);
  useEffectCard(() => {
    if (!isCarnivore) return;
    const t = setInterval(() => setCarnTipIdx(i => (i + 1) % CARNIVORE_TIPS.length), 7000);
    return () => clearInterval(t);
  }, [isCarnivore]);

  const profile = getUserMedicalProfile(1);
  const mealForBadges = {
    name: generatedMeal.name,
    calories: generatedMeal.calories || 0,
    protein: generatedMeal.protein || 0,
    carbs: generatedMeal.carbs || 0,
    fat: generatedMeal.fat || 0,
    ingredients: generatedMeal.ingredients.map((ing) => ({
      name: ing.name,
      amount: ing.amount ?? 1,
      unit: (ing.unit ?? "serving").toLowerCase(),
    })),
  };
  const medicalBadges = generatedMeal.medicalBadges?.length
    ? generatedMeal.medicalBadges
    : generateMedicalBadges(mealForBadges as any, profile);

  const hasInstructions =
    generatedMeal.instructions &&
    (Array.isArray(generatedMeal.instructions)
      ? generatedMeal.instructions.length > 0
      : generatedMeal.instructions.length > 0);

  const handlePrepareWithChef = () => {
    if (!hasInstructions) return;

    // Strip base64/expired image URLs before storing — they can be 500KB+ and
    // crash the app with a QuotaExceededError.
    const safeImageUrl = (() => {
      const url = generatedMeal.imageUrl;
      if (!url || url.startsWith("data:") || url.includes("oaidalleapiprodscus")) return null;
      return url;
    })();

    const mealData = {
      id: generatedMeal.id || crypto.randomUUID(),
      name: generatedMeal.name,
      description: generatedMeal.description,
      mealType: generatedMeal.mealType,
      ingredients: generatedMeal.ingredients || [],
      instructions: generatedMeal.instructions,
      imageUrl: safeImageUrl,
      calories: generatedMeal.nutrition?.calories || generatedMeal.calories,
      protein: generatedMeal.nutrition?.protein || generatedMeal.protein,
      carbs: generatedMeal.nutrition?.carbs || generatedMeal.carbs,
      fat: generatedMeal.nutrition?.fat || generatedMeal.fat,
      servings: generatedMeal.servings,
      servingSize: generatedMeal.servingSize,
      medicalBadges: generatedMeal.medicalBadges || [],
      diabeticMemory: generatedMeal.diabeticMemory,
    };

    writeChefHandoffMeal(mealData);
    localStorage.setItem("mpm_chefs_kitchen_external_prepare", "true");
    localStorage.setItem("mpm_chefs_kitchen_origin", window.location.pathname);

    setLocation("/lifestyle/chefs-kitchen");
  };

  const s = Math.max(1, Math.round(generatedMeal.servings ?? servings ?? 1));

  // Derive coaching confirmation line from builder source + meal flags
  const coachingLine = (() => {
    const src = (source || "").toLowerCase();
    const flagsList = (generatedMeal.flags || []).join(" ").toLowerCase();
    return getClinicalCoachingLine(`${src} ${flagsList}`);
  })();

  const oneServing = creatorMealNutrition(generatedMeal, s);
  const perServingCalories = Math.round(oneServing.calories);
  const perServingProtein = Math.round((oneServing.protein) * 10) / 10;
  const perServingCarbs = Math.round((oneServing.carbs) * 10) / 10;
  const perServingFat = Math.round((oneServing.fat) * 10) / 10;
  const perServingStarchyCarbs = Math.round((oneServing.starchyCarbs ?? 0) * 10) / 10;
  const perServingFibrousCarbs = Math.round((oneServing.fibrousCarbs ?? 0) * 10) / 10;

  const handleAddToMacros = () => {
    setQuickView({
      protein: perServingProtein,
      carbs: perServingCarbs,
      starchyCarbs: oneServing.starchyCarbs == null ? undefined : Math.round(oneServing.starchyCarbs),
      fibrousCarbs: oneServing.fibrousCarbs == null ? undefined : Math.round(oneServing.fibrousCarbs),
      fat: perServingFat,
      calories: perServingCalories,
      dateISO: new Date().toISOString().slice(0, 10),
      mealSlot: null,
    });

    // Phase 4A: confirmed consumption event
    import("@/lib/coachEvents").then(({ emitCoachEvent }) =>
      emitCoachEvent({
        eventType: "meal_added_to_macros",
        eventClass: "consumption",
        sourceFeature: macroSource ?? "meal_builder",
        entityType: "meal",
        metadata: {
          mealName: generatedMeal?.name ?? "",
          calories: perServingCalories,
          protein: perServingProtein,
        },
      })
    );

    const url = macroSource 
      ? `/biometrics?from=${macroSource}&view=macros`
      : "/biometrics?view=macros";
    setLocation(url);
  };

  const normalizedIngredients = (generatedMeal.ingredients || []).map((ing) => ({
    name: ing.name || "",
    amount: ing.amount !== undefined ? String(ing.amount) : ing.quantity,
    unit: ing.unit,
  }));

  return (
    <div className="space-y-4">
      {/* 1. Title + Description */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Sparkles className="h-6 w-6 text-yellow-600" />
          <h3 className="text-xl font-bold text-white">
            {mealToShow.name}
          </h3>
          <FavoriteButton
            title={generatedMeal.name}
            sourceType={source || "meal-builder"}
            mealData={{ ...generatedMeal, servings: generatedMeal.servings ?? s }}
            size={22}
          />
        </div>
        <button
          onClick={onRestart}
          className="text-sm text-white/70 bg-white/10 px-3 py-1 rounded-lg transition-colors active:scale-[0.98]"
        >
          Create New
        </button>
      </div>

      <DiabetesProtocolIndicator memory={generatedMeal.diabeticMemory} />
      <div className="flex flex-wrap items-center gap-2">
        <DietStyleBadge />
        <BuilderSourcePill source={source} />
        <MealClassificationPill dietClassification={mealToShow.dietClassification} />
      </div>

      {mealToShow.description && (
        <p className="text-white/90">{mealToShow.description}</p>
      )}

      {/* 2. Image */}
      {mealToShow.imageUrl && (
        <MealImageSlot
          imageUrl={mealToShow.imageUrl}
          mealName={mealToShow.name}
          ingredients={mealToShow.ingredients}
          height="h-64"
          className="!mb-0 !rounded-lg"
        />
      )}

      {/* Coaching confirmation — answers "why should I trust this meal?" */}
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/[0.06] border border-white/10">
        <Brain className="h-3.5 w-3.5 text-white/40 shrink-0" />
        <p className="text-xs text-white/55 leading-relaxed">{coachingLine}</p>
      </div>

      {/* Carnivore hydration coaching tip — rotates every 7s */}
      {isCarnivore && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-900/20 border border-sky-400/20">
          <span className="text-sky-400 text-sm shrink-0">💧</span>
          <p className="text-xs text-sky-300/80 italic leading-relaxed">
            {CARNIVORE_TIPS[carnTipIdx]}
          </p>
        </div>
      )}

      {/* 3. Serving Size */}
      <div className="p-3 bg-black/40 backdrop-blur-md border border-white/20 rounded-lg">
        <div className="flex items-center gap-2 text-sm text-white">
          <Users className="h-4 w-4" />
          <span className="font-medium">Serving Size:</span>
          <span>
            {mealToShow.servingSize ||
              `${servings} ${servings === 1 ? "serving" : "servings"}`}
          </span>
        </div>
      </div>

      {/* 4. Macros Grid - Per Serving */}
      <p className="text-xs text-white/60 text-center">Nutrition per serving • Recipe makes {s} servings</p>
      <div className="grid grid-cols-4 gap-4 text-center">
        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
          <div className="text-lg font-bold text-white">
            {caloriesText(generatedMeal, perServingCalories)}
          </div>
          <div className="text-xs text-white">Calories</div>
        </div>
        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
          <div className="text-lg font-bold text-white">
            {gramsText(generatedMeal, perServingProtein)}
          </div>
          <div className="text-xs text-white">Protein</div>
        </div>
        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
          <div className="text-lg font-bold text-white">
            {gramsText(generatedMeal, perServingCarbs)}
          </div>
          <div className="text-xs text-white">Carbs</div>
          {!isIncompleteNutrition(generatedMeal) && (perServingStarchyCarbs > 0 || perServingFibrousCarbs > 0) && (
            <CarbSplitSubtext
              starchy={perServingStarchyCarbs}
              fibrous={perServingFibrousCarbs}
              compact
            />
          )}
        </div>
        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
          <div className="text-lg font-bold text-white">
            {gramsText(generatedMeal, perServingFat)}
          </div>
          <div className="text-xs text-white">Fat</div>
        </div>
      </div>

      {/* 5. Medical Badges */}
      {medicalBadges && medicalBadges.length > 0 && (
        <div className="flex items-center gap-3">
          <HealthBadgesPopover
            badges={medicalBadges.map((b: any) =>
              typeof b === "string"
                ? b
                : b.badge || b.id || b.condition || b.label,
            )}
          />
          <h3 className="font-semibold text-white">
            {translateHeading("Medical Safety")}
          </h3>
        </div>
      )}

      {/* 6. Ingredients */}
      {mealToShow.ingredients?.length > 0 && (
        <div>
          <h4 className="font-semibold mb-2 text-white">
            Ingredients{s > 1 ? ` (for ${s} servings)` : ""}:
          </h4>
          <ul className="text-sm text-white/80 space-y-1">
            {mealToShow.ingredients.map((ing, i) => (
              <li key={i}>
                <IngredientDisplay ingredient={ing} legacyText={<><MeasurementQuantity amount={ing.amount ?? ing.quantity} unit={ing.unit} /> {ing.name}</>} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 7. Instructions */}
      {mealToShow.instructions && (
        <div>
          <h4 className="font-semibold mb-2 text-white">
            {translateHeading("Instructions:")}
          </h4>
          <div className="text-sm text-white/80 whitespace-pre-line max-h-40 overflow-y-auto">
            {formatCookingTemperatureText(
              Array.isArray(mealToShow.instructions)
                ? mealToShow.instructions.join("\n")
                : mealToShow.instructions,
              measurementSystem
            )}
          </div>
        </div>
      )}

      {/* 8. Reasoning (if present) */}
      {mealToShow.reasoning && (
        <div>
          <h4 className="font-semibold mb-2 flex items-center gap-2 text-white">
            <Brain className="h-4 w-4" />
            Why This Works For You:
          </h4>
          <p className="text-sm text-white/80">
            {mealToShow.reasoning}
          </p>
        </div>
      )}

      {/* 8b. Smart Substitutions (if strategy made changes) */}
      {generatedMeal.substitutionNotes && generatedMeal.substitutionNotes.length > 0 && (
        <div className="bg-green-950/40 border border-green-500/20 rounded-xl p-3">
          <h4 className="font-semibold mb-2 flex items-center gap-2 text-green-300 text-sm">
            <Leaf className="h-4 w-4" />
            Smart Substitutions
          </h4>
          <ul className="space-y-1">
            {generatedMeal.substitutionNotes.map((note, i) => (
              <li key={i} className="text-xs text-green-200/80 flex items-start gap-1.5">
                <span className="mt-0.5 shrink-0 text-green-400">›</span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Protocol Visibility */}
      <ProtocolVisibilityPanel
        user={user}
        whyThisComplies={mealToShow.complianceSection?.whyThisComplies}
        reasoning={mealToShow.reasoning}
        context="meal"
      />

      {/* 9. Action Buttons - Standardized 3-Row Layout */}
      <div className="space-y-2">
        {/* Row 1: Add to Macros (full width) */}
        <button
          type="button"
          onClick={handleAddToMacros}
          className="w-full px-3 py-2 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 text-white text-center text-sm border border-white/30 shadow-sm active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-white/30"
        >
          {translateHeading("Log Macros")}
        </button>

        {/* Row 2: Add to Plan + Translate (50/50) */}
        <div className="grid grid-cols-2 gap-2">
          <AddToMealPlanButton meal={generatedMeal as any} />
          <TranslateToggle
            content={{
              name: generatedMeal.name,
              description: generatedMeal.description,
              instructions: generatedMeal.instructions,
              ingredients: generatedMeal.ingredients,
            }}
            onTranslate={(translated) => {
              if (onContentUpdate) {
                onContentUpdate({
                  name: translated.name || generatedMeal.name,
                  description: translated.description || generatedMeal.description,
                  instructions: translated.instructions || generatedMeal.instructions,
                  ingredients: (translated.ingredients as any) || generatedMeal.ingredients,
                });
              }
            }}
          />
        </div>

        {/* Row 3: Prepare with Chef + Share (50/50) - Chef's Kitchen enabled */}
        <div className="grid grid-cols-2 gap-2">
          {isFeatureEnabled('chefsKitchen') && (
            <Button
              size="sm"
              className="flex-1 bg-gradient-to-r from-red-500 via-orange-500 to-yellow-400 hover:from-red-400 hover:via-orange-400 hover:to-yellow-300 text-white font-semibold shadow-md hover:shadow-lg active:scale-[0.98] transition-all duration-200 flex items-center justify-center gap-1.5"
              onClick={handlePrepareWithChef}
              disabled={!hasInstructions}
            >
              <ChefHat className="h-4 w-4" />
              Guided Cooking
            </Button>
          )}
          <ShareRecipeButton
            source={generatedMeal}
            recipe={{
              name: generatedMeal.name,
              description: generatedMeal.description,
              nutrition: generatedMeal.nutrition,
              ingredients: normalizedIngredients,
              instructions: generatedMeal.instructions,
            }}
            className={isFeatureEnabled('chefsKitchen') ? "flex-1" : "col-span-2"}
          />
        </div>
      </div>
    </div>
  );
}
