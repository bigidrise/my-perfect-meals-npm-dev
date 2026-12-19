import { useConsumerCopy } from "@/i18n/useConsumerCopy";
// client/src/components/shopping/GroceryExportModal.tsx
// Grocery export modal — one item per retailer search.
//
// Pipeline:
//   store items
//     → buildConsolidatedItems()   (normalize + aggregate by normalizedName)
//     → getRetailQuantity()        (convert to human grocery units)
//     → render tappable rows

import { useState, useMemo } from "react";
import { ExternalLink, X, ShoppingCart, Check } from "lucide-react";
import {
  getGroceryRetailers,
  GroceryRetailerId,
  normalizeForRetailerSearch,
  retailerSearchName,
} from "@/lib/groceryRetailers";
import { shoppingRetailerIdentity } from "@/lib/shoppingRetailerIdentity";
import { groceryProductLabel } from "@/lib/savedGroceryRecommendation";
import { shoppingProductActionsDevelopmentEnabled } from "@/lib/shoppingProductActionsGate";
import type { ShoppingListItem } from "@/stores/shoppingListStore";
import { buildConsolidatedItems } from "@/lib/shoppingConsolidation";
import { getRetailQuantity, usesUsRetailEstimates } from "@/lib/retailIntelligence";
import { formatQuantity } from "@/lib/formatQuantity";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { useTranslation } from "react-i18next";
import "./GroceryExportModal.css";

// ── Props ─────────────────────────────────────────────────────────────────────

interface GroceryExportModalProps {
  items: ShoppingListItem[];
  defaultRetailerId?: GroceryRetailerId;
  countryCode?: string;
  onClose: () => void;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function GroceryExportModal({
  items,
  defaultRetailerId = "walmart",
  countryCode = "US",
  onClose,
}: GroceryExportModalProps) {
  const { t } = useConsumerCopy();
  const { t: shoppingT } = useTranslation("shoppingTransfer");
  const measurementSystem = useMeasurementSystem();
  const [activeRetailerId, setActiveRetailerId] =
    useState<GroceryRetailerId>(defaultRetailerId);
  const [opened, setOpened] = useState<Set<string>>(new Set());

  // Consolidation: normalize + deduplicate + sum quantities
  const consolidated = useMemo(
    () => buildConsolidatedItems(items, { excludeChecked: true }),
    [items],
  );

  const regionalRetailers = getGroceryRetailers(countryCode);
  const activeRetailer = regionalRetailers.find(
    (r) => r.id === activeRetailerId,
  ) ?? regionalRetailers[0];

  function handleItemClick(id: string) {
    setOpened((prev) => new Set([...prev, id]));
  }

  const openedCount = consolidated.filter((i) => opened.has(i.id)).length;

  if (!activeRetailer) return null;

  return (
    <div
      data-shop-online-modal
      className="shop-online-modal fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="shop-online-panel w-full max-w-lg bg-gradient-to-b from-black/95 via-gray-900 to-black border border-orange-500/20 rounded-t-3xl shadow-2xl flex flex-col overflow-hidden max-h-[88vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-orange-400" />
            <div>
              <div className="text-white font-bold text-base leading-tight">
                {t("Shop Online")}
              </div>
              <div className="text-white/80 text-xs mt-0.5">
                {t(consolidated.length === 1 ? "{{count}} item ready" : "{{count}} items ready", { count: consolidated.length })}
                {openedCount > 0 && (
                  <span className="text-orange-400 ml-1">
                    {t("· {{count}} searched", { count: openedCount })}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={t("Close Shop Online")}
            className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Retailer tabs — single scrollable row, never wraps */}
        <div
          className="shop-online-retailers px-4 pb-3 flex gap-2 overflow-x-auto flex-shrink-0"
          style={{ scrollbarWidth: "none" }}
        >
          {regionalRetailers.map((retailer) => (
            <button
              key={retailer.id}
              onClick={() => setActiveRetailerId(retailer.id)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition-all whitespace-nowrap flex-shrink-0 ${
                activeRetailer.id === retailer.id
                  ? "bg-orange-600 border-orange-500 text-white"
                  : "bg-white/10 border-white/15 text-white/60"
              }`}
            >
              {retailer.name}
            </button>
          ))}
        </div>

        {/* Divider */}
        <div className="h-px bg-white/10 mx-4 flex-shrink-0" />

        {/* Hint */}
        <div className="px-5 py-2.5 flex-shrink-0">
          <p className="text-white text-sm">
            {t("Tap each item to search on {{retailer}} — one at a time for accurate results.", { retailer: activeRetailer.name })}
          </p>
        </div>

        {/* Item list */}
        <div className="shop-online-items flex-1 min-h-0 overflow-y-auto px-4 pb-4 flex flex-col gap-1.5">
          {consolidated.length === 0 ? (
            <div className="text-center py-10 text-white/40 text-sm">
              {t("No items to export. Add items to your list first.")}
            </div>
          ) : (
            consolidated.map((item) => {
              const selected = shoppingProductActionsDevelopmentEnabled ? item.ingredientMetadata?.selectedProduct : undefined;
              const productName = selected ? shoppingRetailerIdentity(selected) : item.name;
              const displayName = selected
                ? groceryProductLabel({ productName: selected.name, brand: selected.brand }) : item.name;
              const searchOptions = selected ? { preserveProductIdentity: true } : undefined;
              const url = activeRetailer.buildItemUrl(productName, searchOptions);
              const wasOpened = opened.has(item.id);
              const searchName = selected ? retailerSearchName(productName, searchOptions) : normalizeForRetailerSearch(item.name);

              // Retail quantity: human shopping language (e.g. "1 lb", "1 bag")
              const qty = usesUsRetailEstimates(countryCode, measurementSystem)
                ? getRetailQuantity(item)
                : item.requiredAmounts.map(amount =>
                    formatQuantity(amount.quantity, amount.unit, measurementSystem)).join(" + ");
              const needed = shoppingProductActionsDevelopmentEnabled
                ? item.requiredAmounts.map(amount =>
                    formatQuantity(amount.quantity, amount.unit, measurementSystem)).join(" + ")
                : "";

              return (
                <a
                  key={item.id}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleItemClick(item.id)}
                  className={`shop-online-item w-full flex items-center gap-3 rounded-xl px-4 py-3 border transition-all ${
                    wasOpened
                      ? "bg-white/5 border-white/10 opacity-70"
                      : "bg-white/10 border-white/15 active:bg-orange-600/20"
                  }`}
                >
                  {/* Status icon */}
                  <div
                    className={`w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center ${
                      wasOpened ? "bg-orange-600/40" : "bg-white/15 border border-white/20"
                    }`}
                  >
                    {wasOpened ? (
                      <Check className="h-3.5 w-3.5 text-orange-300" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5 text-white" />
                    )}
                  </div>

                  {/* Item info */}
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-sm font-medium leading-tight truncate ${
                        wasOpened ? "text-white/75" : "text-white"
                      }`}
                    >
                      {displayName}
                    </div>
                    {!shoppingProductActionsDevelopmentEnabled && !selected && searchName !== item.name.toLowerCase().trim() && (
                      <div className="text-white/75 text-xs mt-0.5 truncate">
                        searching: &ldquo;{searchName}&rdquo;
                      </div>
                    )}
                    {needed && (
                      <div className="text-orange-400 text-sm mt-0.5 font-medium">
                        {shoppingT("quantityNeeded", { quantity: needed })}
                      </div>
                    )}
                    {qty && (
                      <div className="text-orange-400 text-sm mt-0.5 font-medium">
                        {shoppingProductActionsDevelopmentEnabled
                          ? shoppingT("quantityBuy", { quantity: qty }) : qty}
                      </div>
                    )}
                  </div>

                  {/* Category badge */}
                  {item.category && item.category !== "Other" && (
                    <div className="text-white text-xs font-medium bg-white/15 border border-white/20 px-2.5 py-0.5 rounded-full flex-shrink-0">
                      {item.category}
                    </div>
                  )}
                </a>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/10 flex-shrink-0">
          <p className="text-white/80 text-xs leading-tight text-center">
            {t("Each item opens a separate search on the retailer's site. My Perfect Meals does not process payments or handle delivery.")}
          </p>
        </div>
      </div>
    </div>
  );
}
