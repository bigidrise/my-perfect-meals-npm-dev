import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useProClient } from "@/contexts/ProClientContext";
import { useToast } from "@/hooks/use-toast";
import { publishPlanAddReturnNotice } from "@/lib/planAddReturnNotice";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { CalendarPlus, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { invalidateBoardCacheForWeek } from "@/lib/boardStorage";
import { buildPlanDestinationUrl } from "@/lib/activeBuilderNs";
import { useMealPlanDestinationAuthority } from "@/hooks/useMealPlanDestinationAuthority";
import { normalizeMealPlanNutrition } from "@shared/mealPlanNutritionTransfer";
import { groceryCoachPlanHandoff } from "@/lib/groceryCoachPlanHandoff";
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
  const { user } = useAuth();
  const { isProCareMode } = useProClient();
  const { toast } = useToast();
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
      !user?.id ||
      isProCareMode ||
      !authority.subjectId ||
      !authority.ready ||
      destination.builderType !== authority.namespace ||
      destination.householdProfileId !== authority.householdProfileId ||
      destination.builderKey !== authority.builderKey
    ) return;

    const ownerId = user.id;
    const subjectId = authority.subjectId;
    const sourceRoute = window.location.pathname + window.location.search;

    setIsAdding(true);
    try {
      const normalized = meal.sourceType === "grocery-coach"
        ? groceryCoachPlanHandoff(meal)
        : normalizeMealPlanNutrition(meal);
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
            ...normalized,
            ...normalized.nutrition,
            servingSize: meal.servingSize,
            mediaAssetId: meal.mediaAssetId,
            cookingTime: meal.cookingTime,
            difficulty: meal.difficulty,
            medicalBadges: meal.medicalBadges || [],
            builderType: meal.builderType,
            sourceType: meal.sourceType,
            carbohydrateReview: "carbohydrateReview" in normalized
              ? normalized.carbohydrateReview : meal.carbohydrateReview,
            groceryCoachNutritionHandoff: meal.sourceType === "grocery-coach"
              ? true : meal.groceryCoachNutritionHandoff,
            shoppingQuantityBasis: meal.shoppingQuantityBasis,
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
      setIsOpen(false);
      onSuccess?.();
      const targetUrl = buildPlanDestinationUrl(
        result.boardNamespace,
        result.dateISO || destination.dateISO,
        result.slot || destination.slot,
      );
      publishPlanAddReturnNotice({
        sourceRoute,
        destinationRoute: targetUrl,
        ownerId,
        subjectId,
        wasReplaced: result.wasOccupied === true,
      });
      setLocation(targetUrl);
    } catch (error) {
      console.error("Failed to add meal to plan:", error);
      toast({
        title: t("Error"),
        description: t("Failed to add meal to your plan. Please try again."),
        variant: "destructive",
      });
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