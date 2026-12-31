/**
 * ShareRecipeButton
 *
 * Sharing priority:
 *  1. Native app (Capacitor)  → @capacitor/share → native iOS/Android share sheet
 *  2. Web + navigator.share   → Web Share API    → native macOS/mobile sheet
 *  3. Desktop fallback        → SharePanel modal → Copy Link / Email / Copy Recipe
 *
 * Before sharing, calls POST /api/meals/share to create a public preview link.
 * If the current user is an active Rewardful affiliate, the server automatically
 * appends ?via=TOKEN so attribution survives the signup → checkout journey.
 */

import { buildShareText, shareNutrition, projectSharedRecipeDetails } from "@/lib/shareRecipeText";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Share2, Lock } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { useTranslation } from "react-i18next";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import SharePanel from "@/components/SharePanel";

interface ShareRecipeButtonProps {
  recipe: {
    name: string;
    description?: string;
    nutrition?: {
      calories?: number | null;
      protein?: number | null;
      carbs?: number | null;
      fat?: number | null;
    };
    ingredients?: Array<{ name: string; amount?: string | number; quantity?: string | number; unit?: string }>;
    instructions?: string[] | string;
    image?: string;
  };
  /** The full meal, for servings and per-serving nutrition. */
  source?: any;
  className?: string;
  locked?: boolean;
  onLockedClick?: () => void;
}

export default function ShareRecipeButton({
  recipe,
  source,
  className,
  locked,
  onLockedClick,
}: ShareRecipeButtonProps) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [shareUrl, setShareUrl]   = useState<string | null>(null);
  const [sharing, setSharing]     = useState(false);

  const measurementSystem = useMeasurementSystem();
  const { t, i18n } = useTranslation();

  if (!recipe) return null;

  const title       = recipe.name || "My Perfect Meal";
  const description = recipe.description || "";

  const labels = {
    calories: t("mealShare.calories"),
    protein: t("mealShare.protein"),
    carbs: t("mealShare.carbs"),
    starchyCarbs: t("mealShare.starchyCarbs"),
    fibrousCarbs: t("mealShare.fibrousCarbs"),
    fat: t("mealShare.fat"),
    nutrition: t("mealShare.nutrition"),
    ingredients: t("mealShare.ingredients"),
    instructions: t("mealShare.instructions"),
    link: t("mealShare.link"),
    servings: (total: number) => t("mealShare.servings", { total }),
  };
  const shareText = (url?: string | null) => buildShareText({
    recipe, source, url, labels, measurementSystem, language: i18n.resolvedLanguage || i18n.language,
  });

  // ─── Create a public share link ───────────────────────────────────────────
  async function getOrCreateShareUrl(): Promise<string | null> {
    if (shareUrl) return shareUrl;

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...((await getAuthHeaders()) as Record<string, string>),
      };

      const { values } = shareNutrition(recipe, source);
      const body: Record<string, unknown> = {
        mealName:        title,
        mealDescription: description || undefined,
        mealImage:       recipe.image || source?.imageUrl || undefined,
        calories:        values.calories,
        protein:         values.protein,
        carbs:           values.carbs,
        fat:             values.fat,
        recipeDetails: projectSharedRecipeDetails(
          recipe,
          source,
          measurementSystem,
          i18n.resolvedLanguage || i18n.language,
        ),
      };

      const res = await fetch(apiUrl("/api/meals/share"), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const data = await res.json();
        const url = typeof data.shareUrl === "string" &&
          data.shareUrl.startsWith("https://")
          ? data.shareUrl
          : null;
        setShareUrl(url);
        return url;
      }
    } catch (err) {
      console.error("[ShareRecipeButton] Failed to create share URL:", err);
    }

    // No link is better than one that doesn't open the meal; the text still has the recipe.
    return null;
  }

  // ─── Main handler ─────────────────────────────────────────────────────────
  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();

    if (locked) {
      onLockedClick?.();
      return;
    }

    if (sharing) return;
    setSharing(true);

    try {
      const url      = await getOrCreateShareUrl();
      const text     = shareText(url);

      if (Capacitor.isNativePlatform()) {
        // ① Native iOS/Android share sheet. The text already ends with the link;
        // passing it separately makes some apps send only the link.
        await Share.share({ title, text, dialogTitle: t("mealShare.title") });
        return;
      }

      // ② Phones and tablets: the browser's share sheet. Computers get our panel,
      // which always offers email and text message.
      if (window.matchMedia?.("(pointer: coarse)").matches && navigator.share) {
        try {
          await navigator.share({ title, text });
          return;
        } catch (err: any) {
          if (err?.name === "AbortError") return;
        }
      }

      // ③ Desktop fallback — open our own share panel
      setPanelOpen(true);
    } finally {
      setSharing(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        className={`flex-1 text-xs bg-blue-600 hover:bg-blue-700 text-white shadow-md hover:shadow-lg active:scale-95 transition-all duration-200 ${className || ""}`}
        onClick={handleShare}
        disabled={sharing}
      >
        {locked ? <Lock className="h-3 w-3 mr-1" /> : <Share2 className="h-4 w-4 mr-1" />}
        {sharing ? t("mealShare.sharing") : t("mealShare.button")}
      </Button>

      {panelOpen && (
        <SharePanel
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          shareUrl={shareUrl}
          mealName={title}
          shareText={shareText(shareUrl)}
        />
      )}
    </>
  );
}
