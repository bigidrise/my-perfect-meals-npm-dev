import { Heart, Lock } from "lucide-react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useToggleSavedMeal, useSavedMealsCheck, isMealSaved } from "@/hooks/useSavedMeals";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useState, useEffect } from "react";
import { useMealShopping } from "@/hooks/useMealShopping";
import { withShoppingProvenance } from "@/lib/mealShoppingApi";
import { useAuth } from "@/contexts/AuthContext";
import { hasActivePaidSubscription } from "@/lib/subscriptionCheck";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { readRecipePackage } from "@shared/recipePackage";
import { recipePackagesEnabled } from "@/lib/recipePackageGate";

interface FavoriteButtonProps {
  title: string;
  sourceType: string;
  mealData: any;
  className?: string;
  size?: number;
  /** An explicit Save control must not remove an already-saved package. */
  saveOnly?: boolean;
  showLabel?: boolean;
  disabled?: boolean;
}

export default function FavoriteButton({ title, sourceType, mealData, className = "", size = 20, saveOnly = false, showLabel = false, disabled = false }: FavoriteButtonProps) {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { requestUpgrade } = useUpgradeModal();
  const toggle = useToggleSavedMeal();
  const shopping = useMealShopping();
  const { data: keys } = useSavedMealsCheck();
  const [optimisticSaved, setOptimisticSaved] = useState<boolean | null>(null);

  const isFree = !hasActivePaidSubscription(user);
  const packageId = recipePackagesEnabled ? readRecipePackage(mealData)?.id : undefined;

  useEffect(() => {
    setOptimisticSaved(null);
  }, [keys, packageId]);

  const serverSaved = isMealSaved(keys, title, sourceType, packageId);
  const saved = optimisticSaved !== null ? optimisticSaved : serverSaved;

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();

    if (isFree) {
      requestUpgrade({ requiredTier: "essential", featureName: "Saved Meals" });
      return;
    }
    if (disabled || (packageId && toggle.isPending) || (saveOnly && saved)) return;

    const willBeSaved = !saved;
    setOptimisticSaved(willBeSaved);

    toggle.mutate(
      { title, sourceType, mealData: shopping.available ? withShoppingProvenance(mealData, sourceType) : mealData },
      {
        onSuccess: (result) => {
          toast({
            title: result.saved
              ? t("savedMeals.mealSaved", "Saved to Favorites")
              : t("savedMeals.mealRemoved", "Removed from Favorites"),
            description: result.saved
              ? t("savedMeals.addedToFavorites", { name: title, defaultValue: `"${title}" was added to your favorites.` })
              : t("savedMeals.removedFromFavorites", { name: title, defaultValue: `"${title}" was removed from favorites.` }),
            ...(result.saved ? {
              action: (
                <ToastAction
                  altText={t("savedMeals.viewFavorites", "View Favorites")}
                  onClick={() => setLocation("/saved-meals")}
                >
                  {t("savedMeals.viewFavorites", "View Favorites")}
                </ToastAction>
              ),
            } : {}),
          });
        },
        onError: () => {
          setOptimisticSaved(null);
          toast({ title: t("common.error"), description: t("savedMeals.couldNotUpdateFavorites") });
        },
      }
    );
  };

  return (
    <button
      onClick={handleToggle}
      disabled={disabled || (!!packageId && toggle.isPending)}
      className={`p-1.5 rounded-lg transition-colors ${showLabel ? "inline-flex items-center gap-2 rounded-full" : "inline-flex flex-col items-center gap-0.5"} ${isFree ? "text-white/30" : saved ? "text-red-500" : "text-white/50"} active:scale-[0.98] relative shrink-0 ${className}`}
      aria-label={isFree ? t("savedMeals.upgradeToSave", "Upgrade to save favorites") : saved ? (saveOnly ? t("savedMeals.savedToFavorites", "Saved to Favorites") : t("savedMeals.removeFromFavorites", "Remove from favorites")) : t("savedMeals.saveToFavorites", "Save to favorites")}
    >
      <span className="relative inline-flex items-center justify-center">
        <Heart
          style={{ width: size, height: size }}
          fill={!isFree && saved ? "currentColor" : "none"}
          strokeWidth={2.5}
          stroke={isFree ? "#9ca3af" : saved ? "currentColor" : "#ef4444"}
        />
        {isFree && (
          <Lock
            className="absolute -bottom-0.5 -right-0.5 text-orange-400/70"
            style={{ width: size * 0.5, height: size * 0.5 }}
          />
        )}
      </span>
      {showLabel ? (
        <span className="text-sm">{saved ? t("savedMeals.savedToFavorites", "Saved to Favorites") : t("savedMeals.saveToFavorites", "Save to Favorites")}</span>
      ) : (
        <span className={`text-[10px] font-medium leading-none ${isFree ? "text-white/40" : "text-white/80"}`}>
          {t("more:favoritesTitle", "Favorites")}
        </span>
      )}
    </button>
  );
}
