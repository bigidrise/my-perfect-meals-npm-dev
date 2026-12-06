import { LogMacrosLabel } from "@/components/LogMacrosLabel";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { TrendingUp, RotateCcw, Plus, Loader2, Undo2, Check } from "lucide-react";
import type { MealTemplateBase } from "@/data/models";
import ReplacePicker from "./ReplacePicker";
import { buildMacroLogEntryFromMeal } from "@/utils/macros";
import { deriveSplitCarbs } from "@/utils/ingredientClassifier";
import { useAuth } from "@/contexts/AuthContext";
import { canLogMealToMacros, markMealLogged, fingerprintMeal } from "@/lib/macroLogGuard";

interface MealCardFooterProps {
  meal: MealTemplateBase;
  servings: number;
  onReplace: (newMeal: MealTemplateBase) => void;
  onLog?: () => Promise<void>;
  source: "template" | "preset" | "craving" | "fridge" | "kids";
  disabled?: boolean;
}

export default function MealCardFooter({
  meal,
  servings,
  onReplace,
  onLog,
  source,
  disabled = false
}: MealCardFooterProps) {
  const [isReplacePickerOpen, setIsReplacePickerOpen] = useState(false);
  const [isLogging, setIsLogging] = useState(false);
  const [isLogged, setIsLogged] = useState(false);
  const [lastReplacedMeal, setLastReplacedMeal] = useState<MealTemplateBase | null>(null);
  const [showUndo, setShowUndo] = useState(false);
  const { toast } = useToast();
  const { user } = useAuth();

  const userId = user?.id || "";
  const mealGuardId = meal.id || fingerprintMeal(
    meal.name || "meal",
    meal.nutritionPerServing?.calories ?? 0,
    meal.nutritionPerServing?.protein ?? 0,
  );

  useEffect(() => {
    if (!canLogMealToMacros(userId, mealGuardId)) {
      setIsLogged(true);
    }
  }, [userId, mealGuardId]);

  const handleLogToMacros = async () => {
    if (!meal.nutritionPerServing || isLogging || isLogged) return;
    
    setIsLogging(true);
    try {
      if (onLog) {
        await onLog();
      } else {
        // Default logging behavior - POST to database API
        const scaledCarbs = Math.round(meal.nutritionPerServing.carbs * servings);

        // Prefer stored split carbs on the nutrition object; derive from
        // ingredients using the same classifier the server uses if absent.
        const storedStarchy = meal.nutritionPerServing.starchyCarbs;
        const storedFibrous = meal.nutritionPerServing.fibrousCarbs;
        const hasSplit = typeof storedStarchy === "number" && typeof storedFibrous === "number"
          && (storedStarchy > 0 || storedFibrous > 0);

        const { starchyCarbs, fibrousCarbs } = hasSplit
          ? { starchyCarbs: Math.round(storedStarchy! * servings), fibrousCarbs: Math.round(storedFibrous! * servings) }
          : deriveSplitCarbs(meal.ingredients ?? [], scaledCarbs);

        const logEntry = {
          loggedAt: new Date().toISOString(),
          mealType: meal.mealType || "snack",
          kcal: Math.round(meal.nutritionPerServing.calories * servings),
          protein: Math.round(meal.nutritionPerServing.protein * servings),
          carbs: scaledCarbs,
          fat: Math.round(meal.nutritionPerServing.fat * servings),
          starchyCarbs,
          fibrousCarbs,
          source: source === "template" ? "plan" : source,
          mealId: meal.id,
        };
        
        // POST to the canonical macro logging endpoint
        const { post } = await import("@/lib/api");
        const result = await post("/api/macros/log", logEntry);
        console.log("✅ Meal logged successfully:", result);
        
        // Emit the macros:updated event for dashboard refresh
        window.dispatchEvent(new CustomEvent('macros:updated', { 
          detail: logEntry 
        }));
      }
      
      markMealLogged(userId, mealGuardId);
      setIsLogged(true);
      toast({
        title: "Logged to Macros!",
        description: `${meal.name} (${servings} serving${servings !== 1 ? 's' : ''}) added to your daily tracking.`,
        variant: "default",
      });
    } catch (error) {
      console.error("❌ Failed to log meal:", error);
      toast({
        title: "Logging Failed",
        description: "Could not add meal to macro tracking. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLogging(false);
    }
  };

  const handleReplace = (newMeal: MealTemplateBase) => {
    setLastReplacedMeal(meal);
    onReplace(newMeal);
    setShowUndo(true);
    
    toast({
      title: "Meal Replaced!",
      description: `Replaced with ${newMeal.name}`,
      variant: "default",
    });

    // Auto-hide undo after 10 seconds
    setTimeout(() => setShowUndo(false), 10000);
  };

  const handleUndo = () => {
    if (lastReplacedMeal) {
      onReplace(lastReplacedMeal);
      setLastReplacedMeal(null);
      setShowUndo(false);
      
      toast({
        title: "Undo Complete",
        description: `Restored ${lastReplacedMeal.name}`,
        variant: "default",
      });
    }
  };

  const handleAddFromCravingCreator = () => {
    const returnUrl = encodeURIComponent(window.location.pathname);
    window.location.href = `/craving-creator-landing?return=${returnUrl}&context=add`;
  };

  const scaledNutrition = meal.nutritionPerServing ? {
    calories: Math.round(meal.nutritionPerServing.calories * servings),
    protein: Math.round(meal.nutritionPerServing.protein * servings),
    carbs: Math.round(meal.nutritionPerServing.carbs * servings),
    fat: Math.round(meal.nutritionPerServing.fat * servings)
  } : null;

  const hasNutrition = !!scaledNutrition;

  return (
    <>
      <div className="space-y-3">
        {/* Undo Banner */}
        {showUndo && lastReplacedMeal && (
          <div className="bg-orange-500/20 border border-orange-500/30 rounded-lg p-2 flex items-center justify-between">
            <span className="text-white text-sm">
              Meal replaced. 
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={handleUndo}
              className="bg-orange-500/20 border-orange-500/50 text-white hover:bg-orange-500/30 text-xs"
            >
              <Undo2 className="h-3 w-3 mr-1" />
              Undo
            </Button>
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-3 gap-2 overflow-hidden">
          {/* Log to Macros */}
          <Button
            size="sm"
            onClick={handleLogToMacros}
            disabled={!hasNutrition || isLogging || isLogged || disabled}
            className={`${isLogged ? "bg-emerald-500" : "bg-green-600 hover:bg-green-700"} text-white disabled:opacity-60 disabled:cursor-not-allowed text-xs overflow-hidden text-ellipsis whitespace-nowrap`}
          >
            {isLogged ? (
              <><Check className="h-3 w-3 mr-1" />Logged</>
            ) : isLogging ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <><TrendingUp className="h-3 w-3 mr-1" /><LogMacrosLabel /></>
            )}
          </Button>

          {/* Replace */}
          <Button
            size="sm"
            onClick={() => setIsReplacePickerOpen(true)}
            disabled={disabled}
            className="bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50 disabled:cursor-not-allowed text-xs overflow-hidden text-ellipsis whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3 mr-1" />
            Replace
          </Button>

          {/* Add From Craving Creator */}
          <Button
            size="sm"
            onClick={handleAddFromCravingCreator}
            disabled={disabled}
            className="bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 disabled:cursor-not-allowed text-xs overflow-hidden text-ellipsis whitespace-nowrap"
          >
            <Plus className="h-3 w-3 mr-1" />
            Add
          </Button>
        </div>
      </div>

      {/* Replace Picker Modal */}
      <ReplacePicker
        isOpen={isReplacePickerOpen}
        onClose={() => setIsReplacePickerOpen(false)}
        onSelect={handleReplace}
        servings={servings}
        currentArchetype={meal.archetype}
        currentMealType={meal.mealType}
      />
    </>
  );
}