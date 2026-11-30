import { ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/pill-button";
import { useMealShopping } from "@/hooks/useMealShopping";
import { canonicalShoppingRecipe, shoppingAccount } from "@/lib/mealShoppingApi";
import { selectionForRecipe, stableShoppingJson } from "@shared/mealShoppingSelection";
import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { sendSavedMealToShopping } from "@/lib/savedMealShopping";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { useToast } from "@/hooks/use-toast";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

export default function MealShoppingAction({ recipe, source, options, addAndView = false }: {
  recipe: any; source: string;
  options?: { recipeYield?: number; shoppingServings?: number; subjectKind?: "human" | "pet" };
  addAndView?: boolean;
}) {
  const transfer = useMealShopping();
  const { t } = useConsumerCopy();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const savedSignature = useRef("");
  const [yieldDraft, setYieldDraft] = useState("");
  const [confirmedYield, setConfirmedYield] = useState<{ identity: string; value: number } | null>(null);
  const recipeIdentity = String(recipe?.shoppingSelectionId || recipe?.shoppingOriginId || recipe?.id || recipe?.mealId || "");
  const yieldOptions = confirmedYield?.identity === recipeIdentity
    ? { ...options, recipeYield: confirmedYield.value } : options;
  const canonical = canonicalShoppingRecipe(recipe, yieldOptions?.recipeYield);
  const { selection, reason } = selectionForRecipe(canonical, source, yieldOptions);
  const needsYield = reason === "Confirm this recipe's original yield before Shopping.";
  const signature = stableShoppingJson(selection);
  const lastSent = useRef("");
  const lastResultCurrent = lastSent.current === signature;
  const update = lastResultCurrent && transfer.result?.committed === false;
  const available = transfer.available || addAndView && Boolean(shoppingAccount()) && transfer.checked && transfer.legacyAllowed;
  const availabilityReason = available ? undefined : transfer.reason;
  const pending = saving || transfer.pending;
  const label = pending ? "Saving…" : update ? "Update Shopping"
    : addAndView && savedSignature.current === signature ? "Added"
    : lastResultCurrent && transfer.result?.committed ? "Added" : "Shopping";
  async function onShopping() {
    if (!selection || !available || lock.current) return;
    lastSent.current = signature;
    if (!addAndView) { void transfer.send([selection], update); return; }
    lock.current = true; setSaving(true); setError("");
    try {
      let alreadyAdded = false;
      if (transfer.available) {
        const response = await transfer.send([selection], update);
        if (!response?.committed) return;
      } else {
        alreadyAdded = (await sendSavedMealToShopping(selection, shoppingMetadataEnabled)).alreadyAdded;
      }
      savedSignature.current = signature;
      toast({ title: t(alreadyAdded ? "Already on Shopping List" : "Saved to Shopping List"),
        description: alreadyAdded ? t("{{recipe}} is already included; quantities were not added again.", { recipe: selection.recipeName })
          : t("{{recipe}} ingredients were added.", { recipe: selection.recipeName }) });
      setLocation("/shopping-list-v2?from=saved-meals");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Shopping was not saved. Please try again.");
    } finally {
      lock.current = false; setSaving(false);
    }
  }
  return <div data-meal-action="shopping" className="min-w-0">
    <Button type="button" className="w-full min-h-[44px]" disabled={pending || !available || !selection || addAndView && savedSignature.current === signature}
      aria-label={`${t(label)}: ${recipe?.name || recipe?.recipeName || recipe?.title || t("recipe")}`}
      title={reason || availabilityReason ? t(reason || availabilityReason!) : undefined}
      onClick={onShopping}>
      <ShoppingCart className="h-4 w-4 mr-1 shrink-0" />{t(label)}
    </Button>
    {addAndView && needsYield && <form className="mt-2 space-y-2" onSubmit={event => {
      event.preventDefault();
      const value = Number(yieldDraft);
      if (recipeIdentity && Number.isFinite(value) && value > 0 && value <= 10000) {
        setConfirmedYield({ identity: recipeIdentity, value });
      }
    }}>
      <label className="block text-sm font-medium text-white">
        {t("How many servings does the original recipe make?")}
        <input type="number" min="0.01" max="10000" step="any" required value={yieldDraft}
          onChange={event => setYieldDraft(event.target.value)}
          className="mt-1 w-full rounded border border-white/25 bg-black/30 px-3 py-2 text-white" />
      </label>
      <p className="text-sm text-gray-300">{t("Confirm the original recipe yield. Shopping will use the listed ingredient amounts unchanged.")}</p>
      <PillButton type="submit" className="!min-h-[44px] w-full whitespace-normal bg-orange-600 border-orange-300 text-sm normal-case tracking-normal text-white">
        {t("Confirm recipe yield")}
      </PillButton>
    </form>}
    {(reason || error || !available && transfer.checked && availabilityReason || lastResultCurrent && transfer.message) &&
      <p role="status" className="mt-2 text-sm text-gray-300 break-words">
        {t(reason || error || !available && availabilityReason || (lastResultCurrent ? transfer.message : "") || "")}
      </p>}
  </div>;
}
