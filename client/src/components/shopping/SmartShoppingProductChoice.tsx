import { ProductVerificationWarnings } from "./ProductVerificationWarnings";
import { useState } from "react";
import type { ShoppingListItem } from "@/stores/shoppingListStore";
import { catalogProductLabel, packagedProductEligibility } from "@/lib/groceryCoachPackagedIngredients";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { shoppingProductActionsDevelopmentEnabled } from "@/lib/shoppingProductActionsGate";

interface Props {
  item: ShoppingListItem;
  enabled: boolean;
  hasAccess: boolean;
  loading?: boolean;
  onChoose: () => void;
  onUpgrade: () => void;
  onClear: () => Promise<void>;
}

/** A secondary, historical retail choice; the recipe ingredient remains primary. */
export default function SmartShoppingProductChoice({ item, enabled, hasAccess, loading = false, onChoose, onUpgrade, onClear }: Props) {
  const { t } = useConsumerCopy();
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const coachChoice = item.ingredientMetadata?.selectedProduct?.source.source === "Product Scan by-name guidance";
  if (!enabled && !coachChoice) return null;
  const originalName = item.ingredientMetadata?.ingredient.originalName || item.name;
  if (!packagedProductEligibility(originalName, enabled ? { surface: "smart_shopping" } : {}).eligible) return null;
  const product = item.ingredientMetadata?.selectedProduct;
  // Origin, not a brand or catalog source, determines whether Coach already
  // completed selection. Mixed recipe rows retain their existing controls.
  const contributions = item.ingredientMetadata?.contributions ?? [];
  const coachSelectedProduct = !!product && contributions.length > 0 &&
    contributions.every(contribution => contribution.source === "grocery_coach");
  const showChoiceActions = enabled && !coachSelectedProduct;
  const label = product
    ? catalogProductLabel({ brand: product.brand || "", name: product.name })
    : "";
  const isShoppingReference = product?.selectionKind === "unverified_shopping_reference";

  async function clearChoice() {
    if (clearing) return;
    setClearing(true);
    setError("");
    try { await onClear(); }
    catch { setError("Could not confirm the complete clear. Some source rows may already be cleared; refresh before retrying."); }
    finally { setClearing(false); }
  }
  function beginChoose() {
    if (loading) return;
    if (hasAccess) onChoose();
    else onUpgrade();
  }

  if (shoppingProductActionsDevelopmentEnabled && product) return <div className="shopping-product-choice mt-1">
    {(isShoppingReference || product.assessment.status === "review_required") && (
      <div className="mb-1 space-y-1 text-xs text-amber-100/80">
        <p className="font-medium">{isShoppingReference
          ? t("Shopping reference — Unverified")
          : t("Saved with review required")}</p>
        <p>{t("Not medical or restricted-diet clearance.")}</p>
        <ProductVerificationWarnings
          warnings={product.assessment.unresolvedRequirements}
        />
        <p>{t("Historical shopping choice; not a current safety assessment")}</p>
      </div>
    )}
    <div className="flex items-center gap-2 text-xs">
      {showChoiceActions && <button type="button" onClick={beginChoose} disabled={loading} aria-busy={loading} className="shopping-product-choice-action rounded-md border border-white/15 px-2 py-1 text-white/80">{loading ? <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-orange-200/30 border-t-orange-200 animate-spin" />
          {t("Finding brands…")}
        </span> : t("Change")}</button>}
      {showChoiceActions && <button type="button" disabled={clearing || loading} onClick={() => void clearChoice()} className="shopping-product-choice-action rounded-md border border-white/15 px-2 py-1 text-white/80">{clearing ? t("Clearing…") : t("Clear")}</button>}
    </div>
    {error && <p role="alert" className="mt-1 text-xs text-red-200">{t("Could not confirm the complete clear. Some source rows may already be cleared; refresh before retrying.")}</p>}
  </div>;

  return (
    <div className="shopping-product-choice mt-1">
      {product ? (
        <div className="shopping-product-choice-details flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-orange-100/80">
          {isShoppingReference
            ? <span className="shopping-product-choice-label font-semibold text-amber-100">{t("Shopping reference — Unverified")}</span>
            : <span className="shopping-product-choice-label font-medium">{label}</span>}
          {isShoppingReference && <span className="text-orange-50/85">{label}
            {product.variant ? ` · ${product.variant}` : ""}
            {product.packageDescription
              ? ` · ${product.packageDescription}`
              : product.retailQuantity !== undefined
                ? ` · ${product.retailQuantity}${product.servingDescription ? ` ${product.servingDescription}` : ""}`
                : ""}
          </span>}
          {!isShoppingReference && product.assessment.status === "review_required" && <span className="text-amber-100/75">{t("Saved with review required")}</span>}
          {isShoppingReference && <>
            <span className="basis-full text-amber-100/75">{t("Not medical or restricted-diet clearance.")}</span>
            <div className="basis-full">
              <ProductVerificationWarnings
                warnings={product.assessment.unresolvedRequirements}
              />
            </div>
          </>}
          <span className="text-white/40">{t("Historical shopping choice; not a current safety assessment")}</span>
          {showChoiceActions && <button type="button" onClick={beginChoose} disabled={loading} aria-busy={loading} className="shopping-product-choice-action rounded-md border border-white/15 px-2 py-1 text-[11px] text-white/70 hover:bg-white/10">{loading ? <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-orange-200/30 border-t-orange-200 animate-spin" />
          {t("Finding brands…")}
        </span> : t("Change")}</button>}
          {showChoiceActions && <button type="button" disabled={clearing || loading} onClick={() => void clearChoice()} className="shopping-product-choice-action rounded-md border border-white/15 px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 disabled:opacity-50">{clearing ? t("Clearing…") : t("Clear")}</button>}
        </div>
      ) : (
        <button type="button" onClick={beginChoose} disabled={loading} aria-busy={loading} className="shopping-product-options-button rounded-md border border-orange-200/25 bg-orange-200/[0.06] px-2 py-1 text-[11px] font-medium text-orange-100/90 hover:bg-orange-200/10">
          {loading ? <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-orange-200/30 border-t-orange-200 animate-spin" />
            {t("Finding brands…")}
          </span> : t("Find Brands")}
        </button>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-200">{t("Could not confirm the complete clear. Some source rows may already be cleared; refresh before retrying.")}</p>}
    </div>
  );
}
