import { useAuth } from "@/contexts/AuthContext";
import type { ConsolidatedItem } from "@/lib/shoppingConsolidation";
import { formatQuantity } from "@/lib/formatQuantity";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { getRetailQuantity, usesUsRetailEstimates } from "@/lib/retailIntelligence";
import { useTranslation } from "react-i18next";

/** Requirements are stored measurements; retail suggestions never replace them. */
export function ShoppingQuantity({ item }: { item: ConsolidatedItem }) {
  const { t } = useTranslation("shoppingTransfer");
  const system = useMeasurementSystem();
  const amounts = item.requiredAmounts ?? [{ quantity: item.quantity, unit: item.unit }];
  const needed = amounts.map(a => formatQuantity(a.quantity, a.unit, system)).join(" + ");
  const { user } = useAuth();
  const buy = usesUsRetailEstimates(user?.countryCode ?? "US", system)
    ? getRetailQuantity(item)
    : null;
  if (item.quantityReview !== undefined) {
    const words = [item.quantityReview, item.unit].filter(Boolean).join(" ");
    return <div className="shopping-quantity text-amber-300 text-xs shrink-0 max-w-[11rem] text-right break-words">
      <div>{t("quantityReview")}</div>
      {words && <div className="text-white/70">“{words}”</div>}
    </div>;
  }
  return <div className="shopping-quantity text-white/70 text-xs shrink-0 max-w-[11rem] text-right">
    <div>{t("quantityNeeded", { quantity: needed || t("quantityReview") })}</div>
    {buy && <div title={t("quantityEstimateHint")}>
      {t("quantityBuy", { quantity: buy })} <span className="text-white/50">{t("quantityEstimate")}</span>
    </div>}
    {item.mergedCount > 1 && <div className="text-white/50">{t("quantityCombined", { count: item.mergedCount })}</div>}
  </div>;
}
