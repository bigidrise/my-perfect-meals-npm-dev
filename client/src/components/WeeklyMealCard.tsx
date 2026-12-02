import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
// client/src/components/WeeklyMealCard.tsx
// Updated to match Fridge Rescue meal card exactly
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
// getMealFallbackImage removed in Phase 1 — image failures show neutral placeholder, never another food
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChefHat, Clock, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import HealthBadgesPopover from "./badges/HealthBadgesPopover";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import DietStyleBadge from "@/components/DietStyleBadge";
import BuilderSourcePill from "@/components/BuilderSourcePill";
import { getClinicalCoachingLine } from "@/utils/clinicalCoachingLine";
import { MealRefinementPanel } from "@/components/MealRefinementPanel";
import { MealImageSlot } from "@/components/ui/MealImageSlot";
import { groceryCoachCatalogEnabled } from "@/lib/groceryCoachCatalogGate";
import { GroceryCoachCarbStatus } from "@/components/shopping/GroceryCoachMacroTiles";
import { formatCookingTemperatureText } from "@shared/units";

interface WeeklyMealCardProps {
  dateISO: string;
  slot: "breakfast" | "lunch" | "dinner" | "snack";
  meal: any;
  time?: string;
  onRegenerate?: (slot: string, mealType: string) => Promise<void>;
  builderType?: string;
  /**
   * When provided (along with dayISO as a real YYYY-MM-DD), shows the
   * component-swap Refine panel. Identifies the weekly board for this meal.
   */
  weekStartISO?: string;
  /** Called after a successful component swap so the board can be refreshed. */
  onRefined?: () => void;
}

function convertToAmericanUnits(
  quantity: number | string,
  unit: string,
  ingredientName: string,
): { quantity: string; unit: string } {
  const numQuantity =
    typeof quantity === "string" ? parseFloat(quantity) : quantity;
  if (isNaN(numQuantity)) return { quantity: String(quantity), unit };

  const name = ingredientName.toLowerCase();

  if (unit?.toLowerCase() === "g" || unit?.toLowerCase() === "grams") {
    if (
      name.includes("chicken") ||
      name.includes("beef") ||
      name.includes("pork") ||
      name.includes("turkey") ||
      name.includes("fish") ||
      name.includes("salmon") ||
      name.includes("shrimp") ||
      name.includes("meat") ||
      name.includes("steak") ||
      name.includes("bacon") ||
      name.includes("ham") ||
      name.includes("sausage") ||
      name.includes("cheese") ||
      name.includes("butter")
    ) {
      const ounces = numQuantity / 28.35;
      if (ounces >= 16) {
        const pounds = ounces / 16;
        return {
          quantity: pounds >= 1 ? pounds.toFixed(1) : pounds.toFixed(2),
          unit: "lb",
        };
      }
      return {
        quantity: ounces >= 1 ? ounces.toFixed(1) : ounces.toFixed(2),
        unit: "oz",
      };
    }
  }

  if (unit?.toLowerCase() === "ml" || unit?.toLowerCase() === "milliliters") {
    if (
      name.includes("milk") ||
      name.includes("cream") ||
      name.includes("oil") ||
      name.includes("broth") ||
      name.includes("stock") ||
      name.includes("juice") ||
      name.includes("water") ||
      name.includes("sauce") ||
      name.includes("vinegar")
    ) {
      const flOz = numQuantity / 29.57;
      if (flOz >= 32) {
        const cups = flOz / 8;
        return { quantity: cups.toFixed(1), unit: "cups" };
      }
      return {
        quantity: flOz >= 1 ? flOz.toFixed(1) : flOz.toFixed(2),
        unit: "fl oz",
      };
    }
  }

  return { quantity: String(quantity), unit };
}

export default function WeeklyMealCard({
  dateISO,
  slot,
  meal,
  time,
  onRegenerate,
  builderType,
  weekStartISO,
  onRefined,
}: WeeklyMealCardProps) {
  const { t: translateHeading } = useHeadingCopy();
  const measurementSystem = useMeasurementSystem();
  const [regenerating, setRegenerating] = useState(false);
  const [instructionsExpanded, setInstructionsExpanded] = useState(false);
  
  const title = meal?.name || "Meal";
  const description = meal?.description || "";
  const imageUrl = meal?.imageUrl;
  const ingredients = meal?.ingredients || [];
  const cookingTime = meal?.cookingTime || "15 min";
  const difficulty = meal?.difficulty || "Easy";
  const medicalBadges = meal?.medicalBadges || [];
  
  // Normalize instructions - handle string, array of strings, and array of {step: string} objects
  const rawInstructions = meal?.instructions || "";
  let instructions = "";
  if (Array.isArray(rawInstructions)) {
    instructions = rawInstructions.map((item, idx) => {
      if (typeof item === "string") {
        return `${idx + 1}. ${item}`;
      } else if (item && typeof item === "object" && item.step) {
        return `${idx + 1}. ${item.step}`;
      }
      return "";
    }).filter(Boolean).join(" ");
  } else {
    instructions = String(rawInstructions || "");
  }
  
  const nutrition = meal?.nutrition || {
    calories: meal?.calories || 0,
    protein: meal?.protein || 0,
    carbs: meal?.carbs || 0,
    fat: meal?.fat || 0
  };
  const starchyCarbs = (meal?.nutrition as any)?.starchyCarbs || (meal as any)?.starchyCarbs || 0;
  const fibrousCarbs = (meal?.nutrition as any)?.fibrousCarbs || (meal as any)?.fibrousCarbs || 0;
  const developmentGrocery = groceryCoachCatalogEnabled && meal?.groceryCoachNutritionHandoff === true;

  const handleRegenerate = async () => {
    if (!onRegenerate) return;
    setRegenerating(true);
    try {
      await onRegenerate(slot, meal?.mealType || slot);
    } catch (error) {
      console.error("Failed to regenerate meal:", error);
    }
    setRegenerating(false);
  };

  return (
    <Card className="overflow-hidden bg-black/30 backdrop-blur-lg border border-white/20 shadow-xl flex flex-col h-full">
      {/* Image with badges - exactly like Fridge Rescue */}
      <div className="relative">
        <MealImageSlot
          imageUrl={imageUrl}
          mealName={title}
          ingredients={meal?.ingredients}
          mediaAssetId={meal?.mediaAssetId}
          boardTarget={weekStartISO ? {
            weekStartISO,
            dateISO,
            slot,
            mealId: meal?.id,
            builderType,
          } : undefined}
          height="h-48"
          className="!mb-0 !rounded-none"
        />
        <div className="absolute top-3 left-3">
          <Badge
            variant={difficulty === "Easy" ? "default" : "secondary"}
            className="bg-white/10 border border-white/20 text-white"
          >
            <ChefHat className="h-3 w-3 mr-1" />
            {difficulty}
          </Badge>
        </div>
        <div className="absolute top-3 right-3">
          <Badge variant="outline" className="bg-white">
            <Clock className="h-3 w-3 mr-1" />
            {cookingTime}
          </Badge>
        </div>
      </div>

      {/* Coaching line */}
      <div className="px-4 pt-3 pb-0">
        <p className="text-xs text-white/55 leading-relaxed border-l-2 border-white/20 pl-2.5">
          {getClinicalCoachingLine(builderType || meal?.builderType)}
        </p>
      </div>

      <CardHeader className="pb-3">
        <CardTitle className="text-lg text-white">{title}</CardTitle>
        <div className="flex flex-wrap items-center gap-1 mt-1">
          <DietStyleBadge />
          <BuilderSourcePill source={builderType || meal?.builderType} />
        </div>
        {description && (
          <CardDescription className="text-sm text-white/80">
            {description}
          </CardDescription>
        )}
      </CardHeader>

      <CardContent className="space-y-4 flex-1 flex flex-col">
        {/* Medical Badges - exactly like Fridge Rescue */}
        {medicalBadges && medicalBadges.length > 0 && (
          <div className="flex items-center gap-2">
            <HealthBadgesPopover
              badges={medicalBadges.map((b: any) => b.badge || b.label || b.id || b.condition)}
            />
            <h3 className="font-semibold text-white text-sm">{translateHeading("Medical Safety")}</h3>
          </div>
        )}

        {/* Nutrition Grid - exactly like Fridge Rescue */}
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="bg-white/10 backdrop-blur-sm border border-white/20 p-2 rounded-md">
            <div className="text-sm font-bold text-green-400">
              {nutrition?.calories || 0}
            </div>
            <div className="text-xs text-white/70">Cal</div>
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/20 p-2 rounded-md">
            <div className="text-sm font-bold text-blue-400">
              {nutrition?.protein || 0}g
            </div>
            <div className="text-xs text-white/70">Protein</div>
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/20 p-2 rounded-md">
            <div className="text-sm font-bold text-orange-400">
              {nutrition?.carbs || 0}g
            </div>
            <div className="text-xs text-white/70">Carbs</div>
            {(developmentGrocery || starchyCarbs > 0 || fibrousCarbs > 0) && (
              <div className="text-[10px] mt-0.5">
                <span className="text-amber-400">{developmentGrocery ? meal.nutrition?.starchyCarbs ?? "—" : starchyCarbs}S</span>
                <span className="text-white/40"> / </span>
                <span className="text-green-400">{developmentGrocery ? meal.nutrition?.fibrousCarbs ?? "—" : fibrousCarbs}F</span>
              </div>
            )}
            {developmentGrocery && <GroceryCoachCarbStatus review={meal.carbohydrateReview} ingredients={meal.ingredients} />}
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/20 p-2 rounded-md">
            <div className="text-sm font-bold text-purple-400">
              {nutrition?.fat || 0}g
            </div>
            <div className="text-xs text-white/70">Fat</div>
          </div>
        </div>

        {/* Ingredients - exactly like Fridge Rescue */}
        {ingredients && ingredients.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-white">{translateHeading("Ingredients:")}</h4>
            <ul className="text-xs text-white/80 space-y-1">
              {ingredients.slice(0, 4).map((ingredient: any, i: number) => {
                if (typeof ingredient === "string") {
                  return (
                    <li key={i} className="flex items-start">
                      <span className="text-green-400 mr-1">•</span>
                      <span><IngredientDisplay ingredient={ingredient} legacyText={ingredient} /></span>
                    </li>
                  );
                }

                const converted = convertToAmericanUnits(
                  ingredient.quantity || ingredient.amount || "",
                  ingredient.unit || "",
                  ingredient.name || ingredient.item || "",
                );

                return (
                  <li key={i} className="flex items-start">
                    <span className="text-green-400 mr-1">•</span>
                    <span>
                      <IngredientDisplay
                        ingredient={ingredient}
                        legacyText={`${converted.quantity} ${converted.unit} ${ingredient.name || ingredient.item || ""}`.trim()}
                      />
                    </span>
                  </li>
                );
              })}
              {ingredients.length > 4 && (
                <li className="text-xs text-white/60">
                  + {ingredients.length - 4} more...
                </li>
              )}
            </ul>
          </div>
        )}

        {/* Cooking Instructions - exactly like Fridge Rescue */}
        {instructions && (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-white">{translateHeading("Instructions:")}</h4>
            <div className="text-xs text-white/80">
              {instructions.length > 120 ? (
                <div>
                  <p className="mb-2">
                    {instructionsExpanded
                      ? formatCookingTemperatureText(instructions, measurementSystem)
                      : `${formatCookingTemperatureText(instructions, measurementSystem).substring(0, 120)}...`}
                  </p>
                  <button
                    onClick={() => setInstructionsExpanded(!instructionsExpanded)}
                    className="flex items-center gap-1 text-green-400 hover:text-green-300 text-xs font-medium"
                  >
                    {instructionsExpanded ? (
                      <>
                        <ChevronUp className="h-3 w-3" />
                        Show Less
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3 w-3" />
                        Show More
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <p>{formatCookingTemperatureText(instructions, measurementSystem)}</p>
              )}
            </div>
          </div>
        )}

        {/* Regenerate Button */}
        {onRegenerate && (
          <Button
            onClick={handleRegenerate}
            disabled={regenerating}
            className="w-full bg-white/10 backdrop-blur-sm hover:bg-white/20 border border-white/20 text-white text-sm mt-auto"
            size="sm"
          >
            <RefreshCw className={`h-3 w-3 mr-2 ${regenerating ? 'animate-spin' : ''}`} />
            {regenerating ? 'Regenerating...' : 'Regenerate Meal'}
          </Button>
        )}

        {/* Refinement Panel — shown in day mode when weekStartISO is supplied.
            dateISO must be a real YYYY-MM-DD (not "board") for refinement to be
            available; slot coords resolved server-side from the weekly board. */}
        {weekStartISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO) && (
          <MealRefinementPanel
            weekStartISO={weekStartISO}
            dayISO={dateISO}
            slot={slot === "snack" ? "snacks" : slot}
            mealId={String(meal?.id ?? "")}
            onRefined={onRefined}
          />
        )}
      </CardContent>
    </Card>
  );
}
