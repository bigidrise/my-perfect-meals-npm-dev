import { ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMealShopping } from "@/hooks/useMealShopping";
import { canonicalShoppingRecipe, shoppingAccount } from "@/lib/mealShoppingApi";
import { selectionForRecipe, stableShoppingJson } from "@shared/mealShoppingSelection";
import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { sendSavedMealToShopping } from "@/lib/savedMealShopping";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { useToast } from "@/hooks/use-toast";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import GroceryCoachShoppingQuantityReview from "@/components/shopping/GroceryCoachShoppingQuantityReview";
import { applyGroceryCoachShoppingQuantities, groceryCoachQuantityIssues } from "@/lib/groceryCoachShoppingQuantities";
import type { ShoppingSelection } from "@shared/mealShoppingSelection";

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
  const canonical = canonicalShoppingRecipe(recipe, options?.recipeYield);
  const reviewKey = stableShoppingJson([shoppingAccount(), source, canonical]);
  const [reviewOpenKey, setReviewOpenKey] = useState("");
  const [reviewed, setReviewed] = useState<{ key: string; recipe: any } | null>(null);
  const shoppingRecipe = reviewed?.key === reviewKey ? reviewed.recipe : canonical;
  const { selection, reason } = selectionForRecipe(shoppingRecipe, source, {
    ...options, asListed: addAndView,
    // Only the direct save can keep an unresolved amount for later review.
    allowReview: addAndView && !transfer.available,
  });
  const issues = source === "grocery-coach" && addAndView && (!transfer.available || reason ===
    "Review ingredient names and quantities; unknown/to-taste amounts cannot be transferred.")
    ? groceryCoachQuantityIssues(shoppingRecipe) : [];
  const canReview = issues.length > 0;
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
  async function onShopping(confirmedSelection?: ShoppingSelection) {
    if (!available || lock.current) return;
    if (!confirmedSelection && canReview) { setReviewOpenKey(reviewKey); return; }
    const toSend = confirmedSelection || selection;
    if (!toSend) return;
    const sentSignature = stableShoppingJson(toSend);
    lastSent.current = sentSignature;
    if (!addAndView) { void transfer.send([toSend], update); return; }
    lock.current = true; setSaving(true); setError("");
    try {
      let alreadyAdded = false;
      if (transfer.available) {
        const response = await transfer.send([toSend], update);
        if (!response?.committed) return;
      } else {
        alreadyAdded = (await sendSavedMealToShopping(toSend, shoppingMetadataEnabled)).alreadyAdded;
      }
      savedSignature.current = sentSignature;
      toast({ title: t(alreadyAdded ? "Already on Shopping List" : "Saved to Shopping List"),
        description: alreadyAdded ? t("{{recipe}} is already included; quantities were not added again.", { recipe: toSend.recipeName })
          : t("{{recipe}} ingredients were added.", { recipe: toSend.recipeName }) });
      setLocation(source === "CreateDishPage" ? "/shopping-list-v2" : "/shopping-list-v2?from=saved-meals");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Shopping was not saved. Please try again.");
    } finally {
      lock.current = false; setSaving(false);
    }
  }
  return <div data-meal-action="shopping" className="min-w-0">
    <Button type="button" className="w-full min-h-[44px]" disabled={pending || !available || !selection && !canReview || addAndView && savedSignature.current === signature}
      aria-label={`${t(label)}: ${recipe?.name || recipe?.recipeName || recipe?.title || t("recipe")}`}
      title={reason || availabilityReason ? t(reason || availabilityReason!) : undefined}
      onClick={() => { void onShopping(); }}>
      <ShoppingCart className="h-4 w-4 mr-1 shrink-0" />{t(label)}
    </Button>
    {(reason || error || !available && transfer.checked && availabilityReason || lastResultCurrent && transfer.message) &&
      <p role="status" className="mt-2 text-sm text-gray-300 break-words">
        {t(error || (canReview ? "Review ingredient amounts for Shopping." : reason)
          || !available && availabilityReason || (lastResultCurrent ? transfer.message : "") || "")}
      </p>}
    {canReview && reviewOpenKey === reviewKey && <GroceryCoachShoppingQuantityReview
      key={reviewKey} issues={issues} allowBlank={!transfer.available} onCancel={() => setReviewOpenKey("")}
      onConfirm={answers => {
        try {
          const corrected = applyGroceryCoachShoppingQuantities(shoppingRecipe, answers, !transfer.available);
          const result = selectionForRecipe(corrected, source, { ...options, asListed: addAndView, allowReview: !transfer.available });
          if (!result.selection) throw new Error(result.reason);
          setReviewed({ key: reviewKey, recipe: corrected });
          setReviewOpenKey("");
          void onShopping(result.selection);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Review ingredient amounts for Shopping.");
        }
      }} />}
  </div>;
}
