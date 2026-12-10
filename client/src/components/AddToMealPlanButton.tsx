import { useState } from "react";
import { useLocation } from "wouter";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { CalendarPlus, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { invalidateBoardCacheForWeek } from "@/lib/boardStorage";
import { buildPlanDestinationUrl } from "@/lib/activeBuilderNs";
import { useMealPlanDestinationAuthority } from "@/hooks/useMealPlanDestinationAuthority";
import { groceryCoachCatalogEnabled } from "@/lib/groceryCoachCatalogGate";
import { useFreeLock } from "@/hooks/useFreeLock";
import { UpgradeLockModal } from "@/components/upgrade/UpgradeLockModal";
import {
  MealPlanDestinationPicker,
  type MealPlanDestination,
} from "@/components/MealPlanDestinationPicker";

interface AddToMealPlanButtonProps {
  meal: any;
  onSuccess?: () => void;
}

export default function AddToMealPlanButton({ meal, onSuccess }: AddToMealPlanButtonProps) {
  const { t } = useConsumerCopy();
  const [, setLocation] = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const { isFree, showLockModal, lockMessage, guardAction, closeLockModal } = useFreeLock();

  const authority = useMealPlanDestinationAuthority();

  if (!meal) return null;

  const openPicker = (event: React.MouseEvent) => {
    event.stopPropagation();
    guardAction(t("Add meals to your weekly plan and track your nutrition with Essential."), () => {
      setIsOpen(true);
      void authority.refresh().catch(error => {
        console.error("Failed to refresh destination authority:", error);
      });
    });
  };

  const addToSelectedDestination = async (destination: MealPlanDestination) => {
    if (
      !authority.ready ||
      destination.builderType !== authority.namespace ||
      destination.householdProfileId !== authority.householdProfileId ||
      destination.builderKey !== authority.builderKey
    ) return;

    setIsAdding(true);
    try {
      const response = await fetch(apiUrl("/api/weekly-board/add-meal"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          destinationAuthority: "assigned-builder",
          dateISO: destination.dateISO,
          slot: destination.slot,
          ...(destination.householdProfileId
            ? {
                householdProfileId: destination.householdProfileId,
                mpmBuilderKey: destination.builderKey,
              }
            : { bt: destination.builderType }),
          meal: {
            id: meal.id,
            name: meal.name || meal.title,
            title: meal.name || meal.title,
            description: meal.description,
            imageUrl: meal.imageUrl,
            ingredients: meal.ingredients,
            instructions: meal.instructions,
            calories: meal.calories || meal.nutrition?.calories,
            protein: meal.protein || meal.nutrition?.protein,
            carbs: meal.carbs || meal.nutrition?.carbs,
            fat: meal.fat || meal.nutrition?.fat,
            starchyCarbs: meal.starchyCarbs ?? meal.nutrition?.starchyCarbs,
            fibrousCarbs: meal.fibrousCarbs ?? meal.nutrition?.fibrousCarbs,
            cookingTime: meal.cookingTime,
            difficulty: meal.difficulty,
            medicalBadges: meal.medicalBadges || [],
            builderType: meal.builderType,
            ...(groceryCoachCatalogEnabled && meal.groceryCoachNutritionHandoff ? {
              groceryCoachNutritionHandoff: true,
              sourceType: "grocery-coach",
              nutrition: meal.nutrition,
              nutritionBasis: meal.nutritionBasis,
              servings: meal.servings,
              recipeServings: meal.recipeServings,
              carbohydrateReview: meal.carbohydrateReview,
            } : {}),
          },
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409 || response.status === 503) {
          await authority.refresh().catch(error => {
            console.error("Failed to refresh destination authority:", error);
          });
        }
        throw new Error(result.error || "Failed to add meal");
      }

      const expectedNamespace = destination.householdProfileId
        ? `household:${destination.householdProfileId}:${destination.builderType}`
        : destination.builderType;

      if (
        result.success !== true ||
        result.subjectId !== authority.subjectId ||
        result.boardNamespace !== expectedNamespace ||
        result.dateISO !== destination.dateISO ||
        result.slot !== destination.slot
      ) {
        throw new Error("Meal destination could not be confirmed.");
      }

      invalidateBoardCacheForWeek(result.weekStartISO);
      window.dispatchEvent(new CustomEvent("mpm:board-slot-added", {
        detail: {
          weekStartISO: result.weekStartISO,
          dateISO: result.dateISO,
          slot: result.slot,
          updatedDay: result.updatedDay,
          boardNamespace: result.boardNamespace,
        },
      }));
      window.dispatchEvent(new CustomEvent("show-toast", {
        detail: {
          title: result.wasOccupied ? t("Meal Replaced!") : t("Added to Meal Plan!"),
          description: t("{{name}} was added to your plan.", { name: meal.name || meal.title }),
        },
      }));
      setIsOpen(false);
      onSuccess?.();
      const targetUrl = buildPlanDestinationUrl(
        result.boardNamespace,
        result.dateISO || destination.dateISO,
        result.slot || destination.slot,
      );
      setLocation(targetUrl);
    } catch (error) {
      console.error("Failed to add meal to plan:", error);
      window.dispatchEvent(new CustomEvent("show-toast", {
        detail: {
          title: t("Error"),
          description: t("Failed to add meal to your plan. Please try again."),
          variant: "destructive",
        },
      }));
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        className={`flex-1 text-xs shadow-md transition-all duration-200 hover:shadow-lg active:scale-95 ${
          isFree ? "bg-green-600/50 text-white/60" : "bg-green-600 text-white hover:bg-green-700"
        }`}
        onClick={openPicker}
      >
        <CalendarPlus className="mr-1 h-4 w-4" />
        {t("Add to Plan")}
        {isFree && <Lock className="ml-1 h-3 w-3 opacity-60" />}
      </Button>
      <MealPlanDestinationPicker
        open={isOpen}
        onOpenChange={setIsOpen}
        title={meal.name || meal.title}
        busy={isAdding}
        busyLabel={t("Adding…")}
        authorityRequired
        authorityReady={authority.ready}
        authoritySubjectId={authority.subjectId}
        authorityLoading={authority.loading}
        onRetryAuthority={authority.refresh}
        resolvedNamespace={authority.namespace}
        householdProfileId={authority.householdProfileId}
        builderKey={authority.builderKey}
        onSelect={addToSelectedDestination}
      />
      <UpgradeLockModal open={showLockModal} onClose={closeLockModal} message={lockMessage} />
    </>
  );
}