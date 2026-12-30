import { Button } from "@/components/ui/button";
import { Sparkles, Star, UtensilsCrossed } from "lucide-react";
import { useLocation } from "wouter";
import { CreateWithChefButton } from "@/components/CreateWithChefButton";
import { SnackCreatorButton } from "@/components/SnackCreatorButton";
import { PillButton } from "@/components/ui/pill-button";
import { AddOwnMealButton } from "@/components/pickers/AddOwnMealButton";
import { FEATURES } from "@/featureFlags";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

type MealSlot = "breakfast" | "lunch" | "dinner" | "snacks" | "meal4" | "meal5" | "meal6";

interface GlobalMealActionBarProps {
  slot: MealSlot;
  onCreateWithAI: () => void;
  onCreateWithChef: () => void;
  onSnackCreator?: () => void;
  onSave: (meal: any) => void;
  onImageReady?: (mealId: string, imageUrl: string) => void;
  onLogSnack?: () => void;
  onFavorites?: () => void;
  disabled?: boolean;
  showCreateWithChef?: boolean;
  showSnackCreator?: boolean;
  showLogSnack?: boolean;
  /** Day shown on the Builder; Menu uses it with the slot as the destination. */
  menuDateISO?: string;
  /** Performance Builder ideas are created for one session, so they need it up front. */
  menuNeedsSession?: boolean;
}

export function GlobalMealActionBar({
  slot,
  onCreateWithAI,
  onCreateWithChef,
  onSnackCreator,
  onSave,
  onImageReady,
  onLogSnack,
  onFavorites,
  disabled = false,
  showCreateWithChef = true,
  showSnackCreator = true,
  showLogSnack = false,
  menuDateISO,
  menuNeedsSession = false,
}: GlobalMealActionBarProps) {
  const { t } = useConsumerCopy();
  const [, setLocation] = useLocation();
  const isSnackSlot = slot === "snacks";
  const isMealSlot = slot === "breakfast" || slot === "lunch" || slot === "dinner" || slot === "meal4" || slot === "meal5" || slot === "meal6";

  return (
    <div className="flex gap-1.5 sm:gap-2 flex-shrink-0" data-walkthrough-target={isSnackSlot ? "builder-snacks" : undefined}>
      {FEATURES.showCreateWithAI && isMealSlot && (
        <Button
          size="sm"
          variant="ghost"
          className="text-white/80 hover:bg-black/50 border border-pink-400/30 text-xs font-medium flex items-center gap-1 flash-border"
          onClick={onCreateWithAI}
          disabled={disabled}
          data-wt="wmb-create-ai-button"
        >
          <Sparkles className="h-3 w-3" />
          {t("Create with AI")}
        </Button>
      )}

      {showSnackCreator && isSnackSlot && onSnackCreator && (
        <SnackCreatorButton
          onClick={onSnackCreator}
          disabled={disabled}
        />
      )}

      {showCreateWithChef && isMealSlot && (
        <div data-walkthrough-target="builder-with-chef" className="flex">
          <CreateWithChefButton
            onClick={onCreateWithChef}
            disabled={disabled}
          />
        </div>
      )}

      {onFavorites && (
        <div className="inline-flex flex-col items-center gap-1" data-walkthrough-target={isMealSlot ? "builder-favorites" : undefined}>
          <PillButton
            onClick={onFavorites}
            disabled={disabled}
            title={t("Pick from My Favorites")}
            active={true}
            variant="rose"
            className="px-3"
          >
            <Star className="h-3 w-3 fill-white text-white" />
          </PillButton>
          <span className="text-xs font-semibold text-white/70 tracking-wide whitespace-nowrap">{t("Favorites")}</span>
        </div>
      )}

      <div className="flex" data-walkthrough-target={isMealSlot ? "builder-describe" : undefined}>
        <AddOwnMealButton
          slot={slot}
          onSave={onSave}
          onImageReady={onImageReady}
          variant="icon"
          disabled={disabled}
        />
      </div>

      <div className="inline-flex flex-col items-center gap-1">
        <PillButton
          onClick={() => setLocation(menuDateISO
            ? menuNeedsSession
              ? `/foods-i-enjoy?destinationDate=${menuDateISO}&destinationSlot=${slot}`
              : `/foods-i-enjoy?menuDate=${menuDateISO}&menuSlot=${slot}`
            : "/foods-i-enjoy")}
          disabled={disabled}
          title={t("Open My Perfect Menu")}
          aria-label={t("Open My Perfect Menu")}
          active={true}
          variant="violet"
          className="px-3"
          data-testid={`button-menu-${slot}`} data-walkthrough-target={isMealSlot ? "builder-menu" : undefined}
        >
          <UtensilsCrossed className="h-3 w-3" />
        </PillButton>
        <span className="text-xs font-semibold text-white/70 tracking-wide whitespace-nowrap">{t("Menu")}</span>
      </div>

      {showLogSnack && isSnackSlot && onLogSnack && (
        <Button
          size="sm"
          variant="ghost"
          className="text-white/70 hover:bg-white/10 text-xs font-medium"
          onClick={onLogSnack}
          disabled={disabled}
        >
          {t("📸 Log Snack")}
        </Button>
      )}
    </div>
  );
}
