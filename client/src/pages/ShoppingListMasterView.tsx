import { DisclosureChevron } from "@/components/ui/disclosure-chevron";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import "./ShoppingListResponsive.css";
import { motion } from "framer-motion";
import {
  Check,
  Edit2,
  Home,
  ShoppingCart,
  Mic,
  ListPlus,
  ExternalLink,
  ScanLine,
} from "lucide-react";
import { useLocation } from "wouter";
import TrashButton from "@/components/ui/TrashButton";
import {
  useShoppingListStore,
  ShoppingListItem,
} from "@/stores/shoppingListStore";
import { shoppingProductOptionsEnabled } from "@/lib/shoppingProductOptionsGate";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { buildConsolidatedItems, ConsolidatedItem } from "@/lib/shoppingConsolidation";
import { formatGroundMeatLeanRatio } from "@shared/ingredientSpecificationStandard";
import { Button } from "@/components/ui/button";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MACRO_SOURCES, getMacroSourceBySlug } from "@/lib/macroSourcesConfig";
import { ShoppingQuantity } from "@/components/shopping/ShoppingQuantity";
import AddOtherItems from "@/components/AddOtherItems";
import { readOtherItems, addOtherItem } from "@/stores/otherItemsStore";
import { getGroceryRetailers, type GroceryRetailerId } from "@/lib/groceryRetailers";
import GroceryExportModal from "@/components/shopping/GroceryExportModal";
import { formatQuantity } from "@/lib/formatQuantity";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { parseMeasurementNumber } from "@shared/units";
import { useAuth } from "@/contexts/AuthContext";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { isGuestMode, markStepCompleted } from "@/lib/guestMode";
import type { IngredientScanResult } from "@/lib/photoIngredientCapture";
import { apiRequest } from "@/lib/queryClient";
import { apiJSON, ApiError } from "@/lib/api";
import InspirationCaptureModal from "@/components/InspirationCaptureModal";
import GroceryStoreCoachSheet from "@/components/shopping/GroceryStoreCoachSheet";
import SavedGroceriesSheet from "@/components/shopping/SavedGroceriesSheet";
import type { SavedGroceryItem } from "@/components/shopping/SavedGroceriesSheet";
import SavedGroceryEvidenceUpdate from "@/components/shopping/SavedGroceryEvidenceUpdate";
import { IngredientIntelligenceSheet } from "@/components/biometrics/IngredientIntelligenceSheet";
import VoiceShoppingModal from "@/components/shopping/VoiceShoppingModal";
import MobileBarcodeCamera from "@/components/MobileBarcodeCamera";

import { saveProductScan, clearExpiredShoppingScans } from "@/lib/shoppingScanStorage";
import RecentScans from "@/components/shopping/RecentScans";
import { GUEST_SUITE_BRANDING } from "@/lib/guestSuiteBranding";
import { useConsumerCopy as useTranslation, useFoodCategoryLabels } from "@/i18n/useConsumerCopy";
import { ArrowLeft } from "lucide-react";
import { recordShoppingToBiometricsTransition, hasCompletedFirstLoop } from "@/lib/guestSuiteNavigator";
import { useGuestNavigationGuard } from "@/hooks/useGuestNavigationGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { isProOrAbove } from "@/lib/subscriptionCheck";
import ShoppingProductPicker from "@/components/shopping/ShoppingProductPicker";
import SmartShoppingProductChoice from "@/components/shopping/SmartShoppingProductChoice";
import { shoppingProductActionsDevelopmentEnabled } from "@/lib/shoppingProductActionsGate";
import { groceryProductLabel } from "@/lib/savedGroceryRecommendation";
import { groceryCoachCatalogEnabled } from "@/lib/groceryCoachCatalogGate";
import { shoppingIngredientFor, applyShoppingProductChoice, applyShoppingProductReference } from "@/lib/shoppingProductChoice";
import { parseShoppingProductReference } from "@shared/shoppingProductSelection";
import type { ShoppingIngredientRequest, ShoppingProductSelection } from "@shared/shoppingProductSelection";
import { ModalCloseButton } from "@/components/ui/modal-close-button";

const CATEGORY_ORDER = [
  'Produce',
  'Meat',
  'Plant Proteins',
  'Dairy & Eggs',
  'Grains & Packaged',
  'Pantry',
  'Frozen',
  'Bakery',
  'Other',
];

function sortedEntries<T>(grouped: Record<string, T>): [string, T][] {
  const entries = Object.entries(grouped);
  return entries.sort(([a], [b]) => {
    const ai = CATEGORY_ORDER.indexOf(a);
    const bi = CATEGORY_ORDER.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

export default function ShoppingListMasterView() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useTranslation("shopping");
  const categoryLabels = useFoodCategoryLabels();
  const { user } = useAuth();
  const shoppingCountry = user?.countryCode ?? "US";
  const regionalRetailers = getGroceryRetailers(shoppingCountry);
  const { requestUpgrade } = useUpgradeModal();
  const measurementSystem = useMeasurementSystem();
  const entitlements: string[] = (user as any)?.entitlements || [];
  const hasGroceryCoachAccess =
    entitlements.includes("grocery_coach") || entitlements.includes("FULL_ACCESS");
  const hasProductPickerAccess = isProOrAbove(user as any);
  
  useGuestNavigationGuard("shopping-list");

  // Extract "from" query parameter once on mount
  const [fromSlug, setFromSlug] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("from") || "";
  });

  // Subscribe to Zustand store
  const storedItems = useShoppingListStore((s) => s.items);
  const storedOwner = useShoppingListStore((s) => s.ownerId);
  const items = shoppingMetadataEnabled && storedOwner !== (user?.id || "guest") ? [] : storedItems;
  const isHydrating = useShoppingListStore((s) => s.isHydrating);
  const hydrate = useShoppingListStore((s) => s.hydrate);
  const addItem = useShoppingListStore((s) => s.addItem);
  const toggleItem = useShoppingListStore((s) => s.toggleItem);
  const removeItem = useShoppingListStore((s) => s.removeItem);
  const clearChecked = useShoppingListStore((s) => s.clearChecked);
  const clearAll = useShoppingListStore((s) => s.clearAll);
  const updateItem = useShoppingListStore((s) => s.updateItem);
  const replaceItems = useShoppingListStore((s) => s.replaceItems);

  // Guardrail 3: Hydrate from server on mount (no empty flicker — local items show immediately)
  // Also clear any shopping scans from previous days — they are session memory, not permanent archive.
  useEffect(() => {
    hydrate();
    clearExpiredShoppingScans(user?.id);
  }, [hydrate, user?.id]);

  const isDesktop = useIsDesktop();

  const [editingId, setEditingId] = useState<string | null>(null);
  
  const SHOPPING_OPTS_KEY = "shoppingList.opts.v2";
  
  const [opts, setOpts] = useState(() => {
    const defaults = {
      groupByAisle: true,
      excludePantryStaples: false,
      scopeByWeek: false,
      rounding: "none" as "friendly" | "none",
    };
    try {
      const saved = localStorage.getItem(SHOPPING_OPTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...defaults, ...parsed };
      }
    } catch {}
    return defaults;
  });
  
  const [purchasedOpen, setPurchasedOpen] = useState(true);
  const [groceryExportOpen, setGroceryExportOpen] = useState(false);
  const [groceryExportRetailer, setGroceryExportRetailer] = useState<GroceryRetailerId>("walmart");
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [shoppingSheetOpen, setShoppingSheetOpen] = useState(false);
  const [shoppingSheetResult, setShoppingSheetResult] = useState<IngredientScanResult | null>(null);
  const [evidenceTarget, setEvidenceTarget] = useState<SavedGroceryItem | null>(null);
  const [scanOwner, setScanOwner] = useState<string | null>(null);
  useEffect(() => {
    setShoppingSheetOpen(false);
    setScanModalOpen(false);
    setEvidenceTarget(null);
    setScanOwner(user?.id ?? null);
    try {
      const raw = user?.id ? localStorage.getItem(`mpm.shopping.activeScan:${user.id}`) : null;
      setShoppingSheetResult(raw ? JSON.parse(raw) : null);
    } catch { setShoppingSheetResult(null); }
  }, [user?.id]);
  const [addOtherPrefill, setAddOtherPrefill] = useState<string | undefined>(undefined);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [groceryCoachOpen, setGroceryCoachOpen] = useState(false);
  const [savedGroceriesOpen, setSavedGroceriesOpen] = useState(false);
  const [scanRefreshKey, setScanRefreshKey] = useState(0);
  const [bulkText, setBulkText] = useState("");
  const [barcodeText, setBarcodeText] = useState("");
  const [barcodeLoading, setBarcodeLoading] = useState(false);
  const [barcodeScanMode, setBarcodeScanMode] = useState<"manual" | "camera">("manual");
  const [productPickerTarget, setProductPickerTarget] = useState<{
    ids: string[];
    ingredient: ShoppingIngredientRequest;
    quantityLabel: string;
    currentSelection: ShoppingProductSelection | null;
    sessionKey: string;
  } | null>(null);
  const [productPickerLoading, setProductPickerLoading] = useState(false);
  const productPickerEnabled = shoppingProductOptionsEnabled;
  const productPickerSessionKey = `${user?.id || "guest"}:${JSON.stringify(user ?? null)}`;
  const previousProductSession = useRef(productPickerSessionKey);
  useEffect(() => {
    if (previousProductSession.current !== productPickerSessionKey) {
      previousProductSession.current = productPickerSessionKey;
      setProductPickerLoading(false);
      setProductPickerTarget(null);
    }
  }, [productPickerSessionKey]);
  useEffect(() => {
    if (!productPickerTarget) return;
    const stillSameRequest = productPickerTarget.ids.every(id => {
      const current = items.find(item => item.id === id);
      if (!current) return false;
      try {
        return JSON.stringify(shoppingIngredientFor(current)) === JSON.stringify(productPickerTarget.ingredient);
      } catch {
        return false;
      }
    });
    if (!stillSameRequest) {
      setProductPickerLoading(false);
      setProductPickerTarget(null);
    }
  }, [items, productPickerTarget]);

  const persistScan = useCallback((result: IngredientScanResult) => {
    if (!user?.id) return;
    try { localStorage.setItem(`mpm.shopping.activeScan:${user.id}`, JSON.stringify(result)); } catch {}
    setScanOwner(user.id);
    setShoppingSheetResult(result);
  }, [user?.id]);

  const clearScan = useCallback(() => {
    try { if (user?.id) localStorage.removeItem(`mpm.shopping.activeScan:${user.id}`); } catch {}
    setShoppingSheetResult(null);
  }, [user?.id]);

  /**
   * Shared barcode lookup used by BOTH the manual-entry path and the camera-scan
   * path.  Stamps `barcode`, `resolvedFromDb`, and `resolvedName` onto the result
   * before handing it to the intelligence sheet so BarcodeDatabaseBadge always
   * has the data it needs regardless of how the barcode was captured.
   */
  const lookupAndOpenBarcode = useCallback(async (barcode: string) => {
    if (!barcode || barcodeLoading) return;
    setBarcodeLoading(true);
    try {
      const data = await apiJSON(
        "/api/biometrics/ingredient-scan-by-barcode",
        {
          method: "POST",
          body: JSON.stringify({ barcode }),
          headers: { "Content-Type": "application/json" },
        },
      ) as { ok: boolean; result: IngredientScanResult; resolvedFromDb: boolean; resolvedName: string };

      if (data?.ok && data?.result && data.result.productName?.trim()) {
        // Stamp barcode + DB-resolution metadata so BarcodeDatabaseBadge renders
        // correctly regardless of whether the user typed or camera-scanned the code.
        const resultWithBarcode: IngredientScanResult = {
          ...data.result,
          barcode,
          resolvedFromDb: data.resolvedFromDb,
          resolvedName: data.resolvedName,
        };
        persistScan(resultWithBarcode);
        setBarcodeModalOpen(false);
        setBarcodeText("");
        setBarcodeScanMode("manual");
        setShoppingSheetOpen(true);
        setScanRefreshKey((k) => k + 1);
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent("walkthrough:event", {
            detail: { testId: "shopping-list-interacted", event: "interacted" },
          }));
        }, 300);
      } else {
        // Product unknown — fall back to adding by barcode note with a clear label
        addItem({
          name: `Unknown product — Barcode: ${barcode}`,
          quantity: 1,
          unit: "",
          notes: `Barcode: ${barcode}`,
        });
        setBarcodeText("");
        setBarcodeModalOpen(false);
        setBarcodeScanMode("manual");
        toast({
          title: t("Barcode {{barcode}} not found", { barcode }),
          description: t("This product isn't in our database. Try scanning the label for a photo-based lookup."),
          action: (
            <ToastAction
              altText="Scan label"
              onClick={() => setScanModalOpen(true)}
            >
              {t("Scan label")}
            </ToastAction>
          ),
        });
      }
    } catch (error) {
      let unresolvedBarcode = false;

      if (error instanceof ApiError && error.status === 404) {
        try {
          const body = JSON.parse(error.body);
          unresolvedBarcode =
            body?.ok === false &&
            body?.resolvedFromDb === false &&
            body?.unresolvedBarcode === true;
        } catch {
          // An unrelated 404 remains a lookup failure.
        }
      }

      // Preserve the barcode as an unknown product, never verified nutrition.
      addItem({
        name: `Unknown product — Barcode: ${barcode}`,
        quantity: 1,
        unit: "",
        notes: `Barcode: ${barcode}`,
      });
      setBarcodeText("");
      setBarcodeModalOpen(false);
      setBarcodeScanMode("manual");
      setBarcodeScanMode("manual");

      if (unresolvedBarcode) {
        toast({
          title: t("Barcode {{barcode}} not found", { barcode }),
          description: t("This product isn't in our database. Try scanning the label for a photo-based lookup."),
          action: (
            <ToastAction
              altText="Scan label"
              onClick={() => setScanModalOpen(true)}
            >
              {t("Scan label")}
            </ToastAction>
          ),
        });
      } else {
        toast({
          title: t("Couldn't look up product"),
          description: t("Added to your list. Check your connection and try again."),
        });
      }
    } finally {
      setBarcodeLoading(false);
    }
  }, [barcodeLoading, persistScan, addItem, toast]);

  /**
   * Test hook — allows Playwright to simulate a camera barcode scan without
   * real hardware or the BarcodeDetector API.  Wires into lookupAndOpenBarcode
   * (the same function MobileBarcodeCamera's onBarcode callback invokes) so
   * badge rendering and all downstream logic are exercised identically.
   * Only exposed when navigator.webdriver === true (Playwright automation flag).
   */
  useEffect(() => {
    if (typeof window === 'undefined' || !navigator.webdriver) return;
    (window as any).__mpmFireCameraBarcode = (code: string) => lookupAndOpenBarcode(code);
    return () => { delete (window as any).__mpmFireCameraBarcode; };
  }, [lookupAndOpenBarcode]);

  type ShoppingOpts = typeof opts;
  
  const toggleOpt = useCallback(<K extends keyof ShoppingOpts>(key: K) => {
    setOpts((prev: ShoppingOpts) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(SHOPPING_OPTS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  
  const setOptValue = useCallback(<K extends keyof ShoppingOpts>(key: K, value: ShoppingOpts[K]) => {
    setOpts((prev: ShoppingOpts) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(SHOPPING_OPTS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleShoppingScan = () => setScanModalOpen(true);

  const openProductPicker = useCallback((row: ConsolidatedItem) => {
    if (!productPickerEnabled || productPickerTarget || productPickerLoading) return;
    if (!hasProductPickerAccess) {
      requestUpgrade({ requiredTier: "pro", featureName: "Find Brands" });
      return;
    }
    const ingredient = shoppingIngredientFor(row);
    if (!ingredient) return;
    setProductPickerLoading(true);
    setProductPickerTarget({
      ids: row.allIds,
      sessionKey: productPickerSessionKey,
      ingredient,
      quantityLabel: row.quantityReview !== undefined
        ? t("Review quantity") : formatQuantity(row.quantity, row.unit, measurementSystem),
      currentSelection: row.ingredientMetadata?.selectedProduct
        ? { ingredient, product: row.ingredientMetadata.selectedProduct }
        : null,
    });
  }, [productPickerEnabled, hasProductPickerAccess, requestUpgrade, productPickerSessionKey, measurementSystem, productPickerTarget, productPickerLoading]);

  const commitProductChoice = useCallback(async (selection: ShoppingProductSelection | null, reference = false) => {
    const target = productPickerTarget;
    if (!target) throw new Error("Shopping row is no longer available");
    if (target.sessionKey !== productPickerSessionKey) throw new Error("The account or profile changed. Look up products again.");
    if (selection && !hasProductPickerAccess) throw new Error("Grocery Coach Pro access is required.");
    const targetIsCurrent = target.ids.every(id => {
      const current = items.find(item => item.id === id);
      if (!current) return false;
      try { return JSON.stringify(shoppingIngredientFor(current)) === JSON.stringify(target.ingredient); }
      catch { return false; }
    });
    if (!targetIsCurrent) {
      setProductPickerLoading(false);
      setProductPickerTarget(null);
      throw new Error("Shopping row changed before the choice could be saved");
    }
    if (reference && selection) {
      await applyShoppingProductReference(target.ids, parseShoppingProductReference(selection));
    } else await applyShoppingProductChoice(target.ids, selection);
  }, [productPickerTarget, items, productPickerSessionKey, hasProductPickerAccess]);

  const clearProductChoice = useCallback(async (row: ConsolidatedItem) => {
    await applyShoppingProductChoice(row.allIds, null);
  }, []);

  // Toggle all underlying source items at once (for consolidated rows)
  const handleToggleConsolidated = useCallback(
    (allIds: string[], currentlyChecked: boolean) => {
      const newChecked = !currentlyChecked;
      if (newChecked) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent("walkthrough:event", {
            detail: { testId: "shopping-item-checked", event: "done" },
          }));
        }, 500);
      }
      const updated = items.map((i) =>
        allIds.includes(i.id) ? { ...i, isChecked: newChecked } : i,
      );
      replaceItems(updated);
    },
    [items, replaceItems],
  );

  // Remove all underlying source items at once (for consolidated rows)
  const removeConsolidatedItem = useCallback(
    (allIds: string[]) => {
      const idSet = new Set(allIds);
      replaceItems(items.filter((i) => !idSet.has(i.id)));
    },
    [items, replaceItems],
  );

  const counts = useMemo(
    () => ({
      total: items.length,
      checked: items.filter((i) => i.isChecked).length,
    }),
    [items],
  );

  // A line made of one row is edited as stored. A combined line is edited as
  // shown, and the entry becomes that line's total.
  const editableRow = useCallback(
    (line: ConsolidatedItem) =>
      (line.allIds.length === 1 && items.find((i) => i.id === line.allIds[0])) || line,
    [items],
  );

  const saveInlineEdit = useCallback(
    (line: ConsolidatedItem, field: "quantity" | "unit" | "name", raw: string) => {
      const row = editableRow(line);
      // Leaving an unresolved amount blank simply keeps it for review.
      if (field === "quantity" && !raw.trim()) return;
      const value = field === "quantity" ? parseMeasurementNumber(raw) : raw;
      if (field === "quantity" && (value === null || Number(value) <= 0)) {
        toast({ title: t("Qty"), description: t("measurementPreferences:invalidQuantity"), variant: "destructive" });
        return;
      }
      // Leaving a field untouched never rewrites the saved value.
      if (value === row[field]) return;
      if (line.allIds.length === 1) {
        updateItem(line.allIds[0], { [field]: value });
      } else if (field === "name") {
        line.allIds.forEach((id) => updateItem(id, { name: raw }));
      } else {
        const extras = new Set(line.allIds.filter((id) => id !== line.id));
        replaceItems(items.filter((i) => !extras.has(i.id)).map((i) => i.id === line.id
          ? { ...i, quantity: line.quantity, unit: line.unit, [field]: value } : i));
      }
    },
    [editableRow, items, updateItem, replaceItems, toast, t],
  );

  const syncError = useShoppingListStore((s) => s.lastSyncError);
  useEffect(() => {
    if (syncError) toast({ title: t("Shopping was not saved. Please try again."), variant: "destructive" });
  }, [syncError, toast, t]);

  const onClearChecked = useCallback(() => {
    if (!confirm(t("Clear all checked items?"))) return;
    clearChecked();

    // Dispatch "done" event after clearing checked items (500ms debounce)
    setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "shopping-list-cleared", event: "done" },
      });
      window.dispatchEvent(event);
    }, 500);
  }, [clearChecked]);

  const onClearAll = useCallback(() => {
    if (!confirm(t("Clear entire shopping list?"))) return;
    clearAll();

    // Dispatch "done" event after clearing all items (500ms debounce)
    setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "shopping-list-cleared", event: "done" },
      });
      window.dispatchEvent(event);
    }, 500);
  }, [clearAll]);

  const onCopyToClipboard = useCallback(async () => {
    const mealItems = items
      .filter((i) => !i.isChecked)
      .map(
        (i) =>
          `• ${i.name}${i.quantityReview !== undefined
            ? ` — ${t("Review quantity")}${i.quantityReview ? ` (${i.quantityReview})` : ""}`
            : i.quantity ? ` — ${formatQuantity(i.quantity, i.unit, measurementSystem)}` : ""}`,
      );

    const otherItems = readOtherItems()
      .items.filter((i) => !i.checked)
      .map(
        (i) =>
          `• ${i.brand ? i.brand + " " : ""}${i.name} — ${i.qty} ${i.unit} (${i.category})`,
      );

    const sections = [];
    if (mealItems.length > 0) {
      sections.push(t("Meal Ingredients:") + "\n" + mealItems.join("\n"));
    }
    if (otherItems.length > 0) {
      sections.push(t("Other Items:") + "\n" + otherItems.join("\n"));
    }

    const text = sections.join("\n\n");
    const totalCount = mealItems.length + otherItems.length;

    try {
      await navigator.clipboard.writeText(text);
      toast({
        title: t("Copied to clipboard"),
        description: t("{{count}} items copied", { count: totalCount }),
      });
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      let copied = false;
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(el);
      }
      if (!copied) {
        toast({
          title: t("Unable to copy shopping list"),
          variant: "destructive",
        });
        return;
      }
      toast({
        title: t("Copied to clipboard"),
        description: t("{{count}} items copied", { count: totalCount }),
      });
    }
  }, [items, toast, t, measurementSystem]);

  // Consolidated unchecked: one row per unique ingredient, quantities summed
  const uncheckedItems = useMemo(() => {
    const base = opts.excludePantryStaples
      ? items.filter((i) => !i.isPantryStaple)
      : items;
    return buildConsolidatedItems(base, { excludeChecked: true });
  }, [items, opts.excludePantryStaples]);

  // Consolidated checked: one row per unique purchased ingredient
  const checkedItems = useMemo(() => {
    const checkedOnly = items.filter(
      (i) => i.isChecked && (!opts.excludePantryStaples || !i.isPantryStaple),
    );
    return buildConsolidatedItems(checkedOnly, { excludeChecked: false });
  }, [items, opts.excludePantryStaples]);

  const handleGroceryDelivery = useCallback((retailerId: GroceryRetailerId) => {
    const activeItems = items.filter((i) => !i.isChecked);

    if (activeItems.length === 0) {
      toast({
        title: t("No items to send"),
        description: t("Add items to your list or uncheck items you haven't bought yet."),
      });
      return;
    }

    setGroceryExportRetailer(retailerId);
    setGroceryExportOpen(true);
  }, [items, toast]);

  const parseItemsFromText = useCallback((raw: string): string[] => {
    return raw
      .split(/[\n,;]+/g)
      .map((s) => s.trim())
      .filter(Boolean);
  }, []);

  const addManyItems = useCallback(
    (raw: string) => {
      const names = parseItemsFromText(raw);
      if (!names.length) {
        toast({
          title: t("No items found"),
          description: t("Type or say at least one item name."),
        });
        return;
      }
      names.forEach((name) => {
        addItem({
          name,
          quantity: 1,
          unit: "",
        });
      });
      toast({
        title: t("Items added"),
        description: t("{{count}} items added to your shopping list.", { count: names.length }),
      });

      // Dispatch "interacted" event
      setTimeout(() => {
        const interactedEvent = new CustomEvent("walkthrough:event", {
          detail: { testId: "shopping-list-interacted", event: "interacted" },
        });
        window.dispatchEvent(interactedEvent);
      }, 300);

      // Dispatch "completed" event
      setTimeout(() => {
        const completedEvent = new CustomEvent("walkthrough:event", {
          detail: { testId: "shopping-list-completed", event: "completed" },
        });
        window.dispatchEvent(completedEvent);
      }, 500);
    },
    [addItem, parseItemsFromText, toast],
  );

  const handleVoiceConfirm = useCallback(
    (items: { name: string; quantity: number; unit: string; quantityReview?: string }[]) => {
      items.forEach(({ name, quantity, unit, quantityReview }) => {
        addItem({ name, quantity, unit: unit || "", category: "Other",
          ...(quantityReview !== undefined ? { quantityReview } : {}) });
      });
      toast({
        title: t("Items added"),
        description: items.length === 1
          ? t("{{count}} item added to your list.", { count: items.length })
          : t("{{count}} items added to your list.", { count: items.length }),
      });
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("walkthrough:event", { detail: { testId: "shopping-list-interacted", event: "interacted" } }));
      }, 300);
    },
    [addItem, toast],
  );

  const groupedUnchecked = useMemo(() => {
    if (!opts.groupByAisle) return { All: uncheckedItems };
    const map: Record<string, ConsolidatedItem[]> = {};
    for (const it of uncheckedItems) {
      const k = it.category || "Other";
      (map[k] ||= []).push(it);
    }
    return map;
  }, [uncheckedItems, opts.groupByAisle]);

  const groupedChecked = useMemo(() => {
    if (!opts.groupByAisle) return { All: checkedItems };
    const map: Record<string, ConsolidatedItem[]> = {};
    for (const it of checkedItems) {
      const k = it.category || "Other";
      (map[k] ||= []).push(it);
    }
    return map;
  }, [checkedItems, opts.groupByAisle]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="shopping-list-page min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 pb-safe-nav"
    >
      {/* Universal Safe-Area Header */}
      <MobileHeaderGuard>
      <div
        className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-8 pb-3 flex items-center gap-3">
          {/* Guest Mode: Continue to Biometrics button (only during first loop - guided tour) */}
          {isGuestMode() && !hasCompletedFirstLoop() && (
            <Button
              onClick={() => {
                markStepCompleted("shopping_viewed");
                recordShoppingToBiometricsTransition();
                // Set session marker so biometrics knows we came from shopping
                sessionStorage.setItem("mpm_guest_from_shopping", "true");
                setLocation("/my-biometrics");
              }}
              variant="ghost"
              size="sm"
              className="text-lime-400 hover:bg-lime-500/10 -ml-2"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {t("Continue to Biometrics")}
            </Button>
          )}

          {/* Title */}
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            {t("pageTitle")}
            {isHydrating && (
              <span className="text-xs font-normal text-white/50 animate-pulse">{t("syncing…")}</span>
            )}
          </h1>
        </div>
      </div>
      </MobileHeaderGuard>

      <div
        className="container mx-auto p-4 max-w-4xl space-y-4"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 5rem)" }}
      >
        <div className="flex justify-end">
          <HowThisWorksLink featureKey="smartGroceryList" labelKey="tutorialControl.howItWorks" />
        </div>
        {/* Stats */}
        <div
          data-testid="shopping-summary-card"
          className="rounded-2xl bg-white/5 border border-white/20 p-4 backdrop-blur"
        >
          <div className="text-white/70 text-sm">
            {counts.total} {t("items •")} {counts.checked} {t("checked")}
          </div>

          {/* Add Item Actions */}
          <div
            data-testid="shopping-add-buttons"
            className="mt-4 flex flex-wrap gap-2"
          >
            <Button
              data-wt="msl-voice-add-button"
              onClick={() => setVoiceModalOpen(true)}
              className="bg-black/60 border border-white/20 text-white hover:bg-black/70 text-sm"
              size="sm"
              data-testid="button-voice-add"
            >
              <Mic className="h-4 w-4 mr-2" />
              {t("Voice Add")}
            </Button>
            <Button
              hidden
              style={{ display: "none" }}
              onClick={() => {
                setBarcodeScanMode("manual");
                setBarcodeModalOpen(true);
              }}
              className="bg-black/60 border border-white/20 text-white hover:bg-black/70 text-sm"
              size="sm"
              data-testid="button-barcode-scan"
            >
              {t("Scan Barcode")}
            </Button>
            <Button
              data-wt="msl-bulk-add-button"
              onClick={() => setBulkModalOpen(true)}
              className="bg-black/60 border border-white/20 text-white hover:bg-black/70 text-sm"
              size="sm"
              data-testid="button-bulk-add"
            >
              <ListPlus className="h-4 w-4 mr-2" />
              {t("Bulk Add")}
            </Button>
          </div>

          {/* Grocery Store Coach */}
          <div className="relative mt-2">
            <div className="absolute inset-0 rounded-2xl bg-orange-500/10 blur-md scale-105" />
            <Button
              onClick={() => hasGroceryCoachAccess
                ? setGroceryCoachOpen(true)
                : requestUpgrade({ requiredTier: "pro", featureName: "Grocery Coach" })}
              className="relative w-full flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-1.5 bg-gradient-to-r from-orange-950/80 to-black/80 rounded-2xl py-3 h-auto border border-orange-500/40 text-left"
              data-testid="button-grocery-store-coach"
            >
              <span className="text-xl">🧑‍🍳</span>
              <span className="flex-1 min-w-0">
                <span className="block text-white font-semibold text-sm leading-tight">{t("Grocery Store Coach")}</span>
                <span className="hidden lg:block text-orange-300/60 text-xs mt-0.5">
                  {hasGroceryCoachAccess ? t("Recommends a meal + saves a full recipe card to Favorites.") : t("Upgrade to Pro to unlock")}
                </span>
              </span>
              <span className="bg-orange-500/20 border border-orange-400/20 rounded-lg px-2 py-0.5 text-[10px] text-orange-300 font-semibold uppercase tracking-wide flex-shrink-0">
                {hasGroceryCoachAccess ? "Pro" : "🔒 Pro"}
              </span>
              <span className="basis-full block w-full whitespace-normal px-1 text-center lg:hidden text-orange-300/60 text-xs leading-snug">
                {hasGroceryCoachAccess ? (
                  <>
                    <span className="block">{t("Recommends a meal + saves")}</span>
                    <span className="block">{t("a full recipe card to Favorites.")}</span>
                  </>
                ) : (
                  t("Upgrade to Pro to unlock")
                )}
              </span>
            </Button>
          </div>

          {/* Saved Groceries */}
          <div className="relative mt-2">
            <Button
              onClick={() => setSavedGroceriesOpen(true)}
              className="relative w-full flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-1.5 bg-gradient-to-r from-orange-900/40 to-black/60 rounded-2xl py-3 h-auto border border-orange-500/20 text-left"
              data-testid="button-saved-groceries"
            >
              <span className="text-xl">🔖</span>
              <span className="flex-1 min-w-0">
                <span className="block text-white font-semibold text-sm leading-tight">{t("Saved Groceries")}</span>
                <span className="hidden lg:block text-orange-300/50 text-xs mt-0.5">{t("Products you've saved — Coach remembers these")}</span>
              </span>
              <span className="basis-full block w-full whitespace-normal px-1 text-center lg:hidden text-orange-300/50 text-xs leading-snug">
                {t("Products you've saved — Coach remembers these")}
              </span>
            </Button>
          </div>

          {/* Smart Scan — Ingredient Intelligence */}
          <div className="relative mt-2">
              <div className="absolute inset-0 rounded-2xl bg-cyan-500/10 blur-md scale-105" />
              <Button
                onClick={handleShoppingScan}
                className="relative w-full flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-1.5 bg-gradient-to-r from-cyan-900/70 to-blue-950/80 rounded-2xl py-3 h-auto border border-cyan-500/30 text-left"
                data-testid="button-shopping-smart-scan"
              >
                <span className="text-xl">🧾</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-white font-semibold text-sm leading-tight">{t("Product Scan")}</span>
                  <span className="hidden lg:block text-cyan-300/60 text-xs leading-snug mt-0.5 whitespace-nowrap">
                    {t("Take a picture of the label — see if it’s right for you.")}
                  </span>
                </span>
                <span className="bg-cyan-500/20 border border-cyan-400/20 rounded-lg px-2 py-0.5 text-[10px] text-cyan-300 font-semibold uppercase tracking-wide flex-shrink-0">
                  {t("New")}
                </span>
                <span className="basis-full block w-full whitespace-normal px-1 text-center lg:hidden text-cyan-300/60 text-xs leading-snug">
                  {t("Take a picture of the label — see if it’s right for you.")}
                </span>
              </Button>
            </div>

          {/* Last Analysis — persists across navigation until cleared or replaced */}
          {shoppingSheetResult && !shoppingSheetOpen && (
            <div className="mt-2 rounded-2xl border border-white/10 bg-white/5 overflow-hidden">
              <div className="w-full flex items-center gap-3 px-3 pt-3 pb-2">
                {shoppingSheetResult.isFrontLabel ? (
                  /* Front-label state — no grade, just a prompt */
                  <>
                    <div className="text-2xl shrink-0">📦</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] text-white/40 font-bold uppercase tracking-wide leading-none mb-0.5">{t("Last Scan")}</p>
                      <p className="text-sm text-white font-semibold truncate leading-snug">
                        {shoppingSheetResult.productName || t("Scanned Product")}
                      </p>
                      <p className="text-xs text-amber-400 font-medium truncate leading-snug">{t("Flip to the back to scan ingredients")}</p>
                    </div>
                  </>
                ) : shoppingSheetResult.fallbackUsed ? (
                  /* Unreadable / failed scan — no grade */
                  <>
                    <div className="text-2xl shrink-0">🔍</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] text-white/40 font-bold uppercase tracking-wide leading-none mb-0.5">{t("Last Scan")}</p>
                      <p className="text-sm text-white font-semibold truncate leading-snug">
                        {shoppingSheetResult.productName || t("Scanned Product")}
                      </p>
                      <p className="text-xs text-white/40 font-medium truncate leading-snug">{t("Analysis incomplete")}</p>
                    </div>
                  </>
                ) : (
                  /* Normal result with a calculated grade */
                  <>
                    <div className={`text-2xl font-black leading-none shrink-0 ${
                      shoppingSheetResult.alignmentGrade === 'A' ? 'text-emerald-400'
                      : shoppingSheetResult.alignmentGrade === 'B' ? 'text-lime-400'
                      : shoppingSheetResult.alignmentGrade === 'C' ? 'text-amber-400'
                      : 'text-rose-400'
                    }`}>
                      {shoppingSheetResult.alignmentGrade}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] text-white/40 font-bold uppercase tracking-wide leading-none mb-0.5">{t("Last Analysis")}</p>
                      <p className="text-sm text-white font-semibold truncate leading-snug">
                        {shoppingSheetResult.productName || t("Scanned Product")}
                      </p>
                      <p className={`text-xs font-medium truncate leading-snug ${
                        shoppingSheetResult.verdictLevel === 'buy' ? 'text-emerald-400'
                        : shoppingSheetResult.verdictLevel === 'skip' ? 'text-rose-400'
                        : 'text-amber-400'
                      }`}>
                        {shoppingSheetResult.verdictLevel === 'buy' ? 'Chef says: Go for it!'
                          : shoppingSheetResult.verdictLevel === 'skip' ? 'Chef says: Maybe think twice'
                          : 'Chef says: Just a heads up…'}
                      </p>
                    </div>
                  </>
                )}
              </div>
              <div className="px-3 pb-3 flex gap-2">
                <button
                  onClick={() => setShoppingSheetOpen(true)}
                  className="flex-1 text-xs text-white/70 bg-white/5 border border-white/10 rounded-xl py-2 font-semibold active:bg-white/10"
                >
                  {t("View Last Scan")}
                </button>
                <button
                  onClick={() => { clearScan(); setScanModalOpen(true); }}
                  className="flex-1 text-xs text-cyan-300 bg-cyan-500/10 border border-cyan-500/20 rounded-xl py-2 font-semibold active:bg-cyan-500/20"
                >
                  {t("New Scan")}
                </button>
              </div>
            </div>
          )}

          {/* Recent Scans */}
          <RecentScans
              key={scanRefreshKey}
              refreshKey={scanRefreshKey}
              onReopen={(result) => {
                setShoppingSheetResult(result);
                setShoppingSheetOpen(true);
              }}
            />

          {/* Options - Group by aisle is default ON, rounding hidden */}
          <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center gap-3">
            <Button
              onClick={() => toggleOpt("excludePantryStaples")}
              aria-pressed={opts.excludePantryStaples}
              className={`text-sm px-3 py-1.5 h-auto transition-all ${
                opts.excludePantryStaples
                  ? "bg-gradient-to-r from-orange-500 to-orange-600 text-white border-orange-400/50"
                  : "bg-black/60 border border-white/20 text-white hover:bg-black/70"
              }`}
              data-testid="option-exclude-pantry"
            >
              {t("Exclude pantry staples")}
            </Button>
          </div>
        </div>
        {/* Add Other Items — feeds the Other section in the main list */}
        <AddOtherItems
          prefillName={addOtherPrefill}
          onPrefillConsumed={() => setAddOtherPrefill(undefined)}
        />
        {uncheckedItems.length > 0 && regionalRetailers.length === 0 && (
          <div className="rounded-2xl border border-orange-400/20 bg-black/40 p-4 space-y-3">
            <div className="text-white font-semibold text-base">
              {t("Shop Locally")}
            </div>
            <p className="text-white text-sm">
              {t("Copy your shopping list to use with your preferred grocery store.")}
            </p>
            <Button
              data-testid="regional-shopping-copy"
              onClick={onCopyToClipboard}
              className="w-full bg-orange-600 hover:bg-orange-700 text-white h-11"
            >
              {t("Copy Shopping List")}
            </Button>
          </div>
        )}

        {/* Order Groceries Online — all screen sizes */}
        {uncheckedItems.length > 0 && regionalRetailers.length > 0 && (
          <>
            <div className="rounded-2xl border border-orange-400/20 bg-black/40 backdrop-blur p-4 space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <div className="text-white font-semibold text-sm leading-tight">
                    {t("Order Groceries Online")}
                  </div>
                  <div className="text-white/50 text-xs mt-0.5">
                    {uncheckedItems.length} {uncheckedItems.length === 1 ? t("item") : t("items")} {t("· opens in your browser")}
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-white/30 flex-shrink-0" />
              </div>
              <div className="flex flex-col gap-2">
                {regionalRetailers.map((retailer) => (
                  <Button
                    key={retailer.id}
                    data-testid={`grocery-delivery-${retailer.id}`}
                    onClick={() => handleGroceryDelivery(retailer.id)}
                    className={`w-full ${retailer.color} border text-white h-11 text-sm font-medium`}
                  >
                    {retailer.name}
                  </Button>
                ))}
              </div>
              <p className="text-white/25 text-[10px] leading-tight">
                {t("Each item opens a separate search on the retailer's site. My Perfect Meals does not process payments or handle delivery.")}
              </p>
            </div>

          </>
        )}
        {/* Actions */}
        {(counts.checked > 0 || counts.total > 0) && (
          <div
            data-testid="shopping-clear-buttons"
            className="flex flex-wrap gap-2"
          >
            {counts.checked > 0 && (
              <Button
                onClick={onClearChecked}
                className="bg-orange-600/20 border border-orange-400/30 text-orange-200 hover:bg-orange-600/30"
                size="sm"
                data-testid="button-clear-purchased"
              >
                {t("Clear Purchased")}
              </Button>
            )}
            {counts.total > 0 && (
              <Button
                onClick={onClearAll}
                variant="destructive"
                size="sm"
                data-testid="shopping-clear-button"
              >
                {t("Clear All")}
              </Button>
            )}
          </div>
        )}
        {/* Shopping List - Unchecked Items */}
        {uncheckedItems.length === 0 && checkedItems.length === 0 ? (
          <div className="rounded-2xl bg-white/5 border border-white/20 p-12 text-center backdrop-blur">
            <ShoppingCart className="h-16 w-16 text-white/30 mx-auto mb-4" />
            <p className="text-white/60 text-lg">{t("emptyList")}</p>
            <p className="text-white/40 text-sm mt-2">
              {t("emptyListHint")}
            </p>
          </div>
        ) : (
          <div data-testid="shopping-list" className="space-y-4">
            {sortedEntries(groupedUnchecked).map(([cat, arr]) => (
              <div
                key={cat}
                className="rounded-2xl bg-white/5 border border-white/20 p-4 backdrop-blur"
              >
                <div className="shopping-category-header flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-white font-semibold">{categoryLabels[cat] || cat}</h3>
                    <span className="text-white/50 text-xs">
                      {arr.length} {t("items")}
                    </span>
                  </div>
                  <div className="shopping-category-actions flex gap-2">
                    <Button
                      size="sm"
                      className="shopping-list-control-target h-9 px-3 text-sm bg-white/10 border border-white/25 text-white active:scale-[.98]"
                      onClick={() => {
                        const updated = items.map((i) =>
                          cat === "All" || i.category === cat
                            ? { ...i, isChecked: true }
                            : i,
                        );
                        replaceItems(updated);
                      }}
                      data-testid={`button-check-all-${cat}`}
                    >
                      {t("Check all")}
                    </Button>
                    <Button
                      size="sm"
                      className="shopping-list-control-target h-9 px-3 text-sm bg-white/10 border border-white/25 text-white active:scale-[.98]"
                      onClick={() => {
                        const updated = items.map((i) =>
                          cat === "All" || i.category === cat
                            ? { ...i, isChecked: false }
                            : i,
                        );
                        replaceItems(updated);
                      }}
                      data-testid={`button-uncheck-all-${cat}`}
                    >
                      {t("Uncheck")}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  {arr.map((item, idx) => (
                    <div
                      data-testid={
                        idx === 0 && cat === sortedEntries(groupedUnchecked)[0]?.[0]
                          ? "shopping-first-item"
                          : undefined
                      }
                      data-wt="msl-item-card"
                      key={item.id}
                      className={`shopping-item-row flex items-center gap-3 p-2 rounded-lg transition-colors ${
                        item.isChecked ? "bg-white/5 opacity-50" : "bg-white/10"
                      }`}
                    >
                      <Button
                        data-wt="msl-item-checkoff"
                        onClick={() => handleToggleConsolidated((item as ConsolidatedItem).allIds, item.isChecked)}
                        aria-pressed={item.isChecked || false}
                        aria-label={item.isChecked ? t("Mark {{ingredient}} as not purchased", { ingredient: item.name }) : t("Mark {{ingredient}} as purchased", { ingredient: item.name })}
                        size="sm"
                        className={`shopping-item-check shopping-list-control-target h-8 w-8 p-0 flex-shrink-0 transition-all ${
                          item.isChecked
                            ? "bg-gradient-to-r from-orange-500 to-orange-600 text-white border-orange-400/50"
                            : "bg-black/60 border border-white/20 text-white hover:bg-black/70"
                        }`}
                        data-testid={`checkbox-bought-${item.id}`}
                      >
                        {item.isChecked && <Check className="h-4 w-4" />}
                      </Button>

                      {editingId === item.id ? (
                        <>
                          <div className="shopping-item-edit-fields">
                            <Input
                              defaultValue={item.name}
                              onBlur={(e) => {
                                saveInlineEdit(item as ConsolidatedItem, "name", e.target.value);
                                // Moving on to the amount or unit field must keep the editor open.
                                if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) {
                                  setEditingId(null);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  saveInlineEdit(item as ConsolidatedItem, "name", (e.target as HTMLInputElement).value);
                                  setEditingId(null);
                                }
                              }}
                              className="shopping-item-name-input flex-1 bg-black/30 border-white/30 text-white h-8"
                              autoFocus
                              aria-label={t("Ingredient name for {{ingredient}}", { ingredient: item.name })}
                            />
                            <div className="shopping-item-edit-amounts">
                              <Input
                                defaultValue={(item as ConsolidatedItem).quantityReview !== undefined ? "" : editableRow(item as ConsolidatedItem).quantity ?? ""}
                                onBlur={(e) => saveInlineEdit(item as ConsolidatedItem, "quantity", e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    saveInlineEdit(item as ConsolidatedItem, "quantity", (e.target as HTMLInputElement).value);
                                  }
                                }}
                                className="shopping-item-edit-quantity w-16 bg-black/30 border-white/30 text-white h-8"
                                placeholder={t("Qty")}
                                aria-label={t("Quantity for {{ingredient}}", { ingredient: item.name })}
                                data-testid={`input-qty-${item.id}`}
                              />
                              <Input
                                defaultValue={editableRow(item as ConsolidatedItem).unit ?? ""}
                                onBlur={(e) => saveInlineEdit(item as ConsolidatedItem, "unit", e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    saveInlineEdit(item as ConsolidatedItem, "unit", (e.target as HTMLInputElement).value);
                                  }
                                }}
                                className="shopping-item-edit-unit w-20 bg-black/30 border-white/30 text-white h-8"
                                placeholder={t("Unit")}
                                aria-label={t("Unit for {{ingredient}}", { ingredient: item.name })}
                                data-testid={`input-unit-${item.id}`}
                              />
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingId(null)}
                            aria-label={t("Finish editing {{ingredient}}", { ingredient: item.name })}
                            className="shopping-item-edit-save shopping-list-control-target text-white hover:bg-white/10"
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <div className="shopping-item-content min-w-0 flex-1">
                            <div className={`shopping-item-name text-white ${item.isChecked ? "line-through" : ""}`}>
                              {shoppingProductActionsDevelopmentEnabled && item.ingredientMetadata?.selectedProduct
                                ? groceryProductLabel({ productName: item.ingredientMetadata.selectedProduct.name, brand: item.ingredientMetadata.selectedProduct.brand }) : formatGroundMeatLeanRatio(item.name)}
                            </div>
                            <SmartShoppingProductChoice
                              item={item}
                              enabled={productPickerEnabled}
                              hasAccess={hasProductPickerAccess}
                              loading={productPickerLoading && !!productPickerTarget &&
                                productPickerTarget.ids.some(id => item.allIds.includes(id))}
                              onChoose={() => openProductPicker(item as ConsolidatedItem)}
                              onUpgrade={() => requestUpgrade({ requiredTier: "pro", featureName: "Find Brands" })}
                              onClear={() => clearProductChoice(item as ConsolidatedItem)}
                            />
                          </div>
                          <ShoppingQuantity item={item as ConsolidatedItem} />
                          <div className="shopping-item-actions">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingId(item.id)}
                              aria-label={t("Edit {{ingredient}}", { ingredient: item.name })}
                              title={t("Edit item")}
                              className="shopping-list-control-target text-white hover:bg-white/10"
                              data-testid={`button-edit-${item.id}`}
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                            <TrashButton
                              data-wt="msl-item-trash"
                              size="sm"
                              onClick={() => removeConsolidatedItem((item as ConsolidatedItem).allIds)}
                              confirm
                              confirmMessage="Delete this shopping list item?"
                              ariaLabel={t("Delete item")}
                              title={t("Delete item")}
                              className="shopping-list-control-target"
                              data-testid={`button-delete-${item.id}`}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Purchased Today Section */}
            {checkedItems.length > 0 && (
              <div className="rounded-2xl bg-white/5 border border-white/20 overflow-hidden backdrop-blur mt-6">
                <button
                  onClick={() => setPurchasedOpen(!purchasedOpen)}
                  className="w-full p-4 flex items-center justify-between text-white hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <Check className="h-5 w-5 text-emerald-400" />
                    <span className="font-semibold">
                      {t("Purchased Today (")}{checkedItems.length})
                    </span>
                  </div>
                  {purchasedOpen ? (
                    <DisclosureChevron expanded />
                  ) : (
                    <DisclosureChevron />
                  )}
                </button>
                {purchasedOpen && (
                  <div className="p-4 pt-0 space-y-4">
                    {sortedEntries(groupedChecked).map(([cat, arr]) => (
                      <div key={cat}>
                        <h4 className="text-white/70 text-sm font-semibold mb-2">
                          {categoryLabels[cat] || cat}
                        </h4>
                        <div className="space-y-2">
                          {arr.map((item) => (
                            <div
                              key={item.id}
                              className="shopping-item-row shopping-purchased-row flex items-center gap-3 p-2 rounded-lg bg-white/5 opacity-60"
                            >
                              <Button
                                onClick={() => handleToggleConsolidated((item as ConsolidatedItem).allIds, item.isChecked)}
                                aria-pressed={item.isChecked || false}
                                aria-label={t("Mark {{ingredient}} as not purchased", { ingredient: item.name })}
                                size="sm"
                                className="shopping-item-check shopping-list-control-target h-8 w-8 p-0 flex-shrink-0 bg-gradient-to-r from-orange-500 to-orange-600 text-white border-orange-400/50"
                                data-testid={`checkbox-purchased-${item.id}`}
                              >
                                <Check className="h-4 w-4" />
                              </Button>
                              <div className="shopping-item-content min-w-0 flex-1">
                                <div className="shopping-item-name text-white line-through">
                                  {shoppingProductActionsDevelopmentEnabled && item.ingredientMetadata?.selectedProduct
                                    ? groceryProductLabel({ productName: item.ingredientMetadata.selectedProduct.name, brand: item.ingredientMetadata.selectedProduct.brand }) : formatGroundMeatLeanRatio(item.name)}
                                </div>
                                <SmartShoppingProductChoice
                                  item={item}
                                  enabled={productPickerEnabled}
                                  hasAccess={hasProductPickerAccess}
                              loading={productPickerLoading && !!productPickerTarget &&
                                productPickerTarget.ids.some(id => item.allIds.includes(id))}
                                  onChoose={() => openProductPicker(item as ConsolidatedItem)}
                                  onUpgrade={() => requestUpgrade({ requiredTier: "pro", featureName: "Find Brands" })}
                                  onClear={() => clearProductChoice(item as ConsolidatedItem)}
                                />
                              </div>
                              <ShoppingQuantity item={item as ConsolidatedItem} />
                              <div className="shopping-item-actions">
                                <TrashButton
                                  size="sm"
                                  onClick={() => removeConsolidatedItem((item as ConsolidatedItem).allIds)}
                                  confirm
                                  confirmMessage="Delete this purchased item?"
                                  ariaLabel={t("Delete item")}
                                  title={t("Delete item")}
                                  className="shopping-list-control-target"
                                  data-testid={`button-delete-purchased-${item.id}`}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {/* Grocery Store Coach */}
        <GroceryStoreCoachSheet
          open={groceryCoachOpen}
          onOpenChange={setGroceryCoachOpen}
        />

        {/* Saved Groceries */}
        <SavedGroceriesSheet
          key={`saved-groceries:${user?.id || "signed-out"}`}
          onVerifyProduct={(item) => { setEvidenceTarget(item); setScanModalOpen(true); }}
          open={savedGroceriesOpen}
          onOpenChange={setSavedGroceriesOpen}
        />

        {/* Smart Scan — Ingredient Intake Modal */}
        <InspirationCaptureModal
          open={scanModalOpen}
          onOpenChange={setScanModalOpen}
          destination="smart-scan"
          profileType="human"
          onScanResult={(result) => {
            persistScan(result);
            setShoppingSheetOpen(true);
            setScanRefreshKey((k) => k + 1);
          }}
        />

        {/* Shopping Ingredient Intelligence Sheet */}
        <IngredientIntelligenceSheet
          key={`shopping-analysis:${user?.id || "signed-out"}`}
          open={shoppingSheetOpen && scanOwner === (user?.id ?? null)}
          observationsInDetails
          hideSaveAction={!!evidenceTarget}
          savedContext={evidenceTarget && shoppingSheetResult ? <SavedGroceryEvidenceUpdate
            key={`${user?.id}:${evidenceTarget.id}`}
            target={evidenceTarget} analysis={shoppingSheetResult}
            onCancel={() => setEvidenceTarget(null)}
            onUpdated={() => {
              setEvidenceTarget(null); setShoppingSheetOpen(false); setSavedGroceriesOpen(true);
              toast({ title: t("Label evidence updated"), description: t("Previous evidence retained. Current profile checks still apply.") });
            }}
          /> : undefined}
          result={shoppingSheetResult}
          onClose={() => setShoppingSheetOpen(false)}
          onAddProduct={(name) => {
            addItem({
              name,
              quantity: 1,
              unit: "",
              category: "Other",
            });
            toast({ title: t("Added to shopping list"), description: name });
          }}
          onResultRefined={(refined) => persistScan(refined)}
          onSaveForReview={() => {
            if (shoppingSheetResult) {
              saveProductScan({
                productName: shoppingSheetResult.productName || "Scanned Product",
                ingredients: shoppingSheetResult.extractedIngredients,
                score: shoppingSheetResult.alignmentGrade,
                gradeCalculated: !shoppingSheetResult.fallbackUsed,
                householdFlags: shoppingSheetResult.householdNotes,
                scanDate: new Date().toISOString(),
                userDecision: "saved",
                scanSource: "shopping",
                overallSummary: shoppingSheetResult.overallSummary,
                considerations: shoppingSheetResult.ingredientConsiderations,
                fullResult: JSON.stringify(shoppingSheetResult),
              }, user?.id);
            }
            setShoppingSheetOpen(false);
            setScanRefreshKey((k) => k + 1);
            toast({ title: t("Temporary scan history"), description: t("Stored for this account on this device until the daily cleanup. Use Save to Groceries for the permanent library.") });
          }}
        />

        {/* Voice Add Modal */}
        <VoiceShoppingModal
          open={voiceModalOpen}
          onClose={() => setVoiceModalOpen(false)}
          onConfirm={handleVoiceConfirm}
        />

        {/* Grocery Export Modal — one item per retailer search */}
        {groceryExportOpen && (
          <GroceryExportModal
            items={items}
            defaultRetailerId={groceryExportRetailer}
            countryCode={shoppingCountry}
            onClose={() => setGroceryExportOpen(false)}
          />
        )}
        {/* Barcode Scan Modal — camera + manual entry, both paths stamp resolvedFromDb/resolvedName */}
        {barcodeModalOpen && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div className="bg-black/90 border border-white/20 rounded-2xl p-6 w-full max-w-sm space-y-4">
              <h3 className="text-white text-xl font-semibold">{t("Scan Barcode")}</h3>
              <p className="text-white/50 text-sm -mt-2">
                {t("We'll look up the product and show you a full ingredient analysis.")}
              </p>

              {/* Mode toggle */}
              <div className="flex rounded-xl overflow-hidden border border-white/15">
                <button
                  onClick={() => setBarcodeScanMode("camera")}
                  className={`flex-1 py-2 text-sm font-semibold transition-colors ${
                    barcodeScanMode === "camera"
                      ? "bg-orange-600/70 text-white"
                      : "bg-white/5 text-white/50"
                  }`}
                >
                  <ScanLine className="inline h-3.5 w-3.5 mr-1.5 -mt-0.5" />
                  {t("Camera")}
                </button>
                <button
                  onClick={() => setBarcodeScanMode("manual")}
                  className={`flex-1 py-2 text-sm font-semibold transition-colors ${
                    barcodeScanMode === "manual"
                      ? "bg-orange-600/70 text-white"
                      : "bg-white/5 text-white/50"
                  }`}
                >
                  {t("Type Manually")}
                </button>
              </div>

              {/* Camera scan mode — MobileBarcodeCamera fires onBarcode which goes
                  through the same lookupAndOpenBarcode path as manual entry, so
                  resolvedFromDb + resolvedName are always stamped on the result. */}
              {barcodeScanMode === "camera" && (
                <div className="space-y-2">
                  <MobileBarcodeCamera
                    onBarcode={(code) => {
                      // Camera detected a barcode — run the shared lookup so the
                      // BarcodeDatabaseBadge gets the metadata it needs.
                      lookupAndOpenBarcode(code);
                    }}
                    scanIntervalMs={250}
                  />
                  {barcodeLoading && (
                    <div className="flex items-center justify-center gap-2 py-2 text-sm text-white/60">
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      {t("Looking up barcode…")}
                    </div>
                  )}
                </div>
              )}

              {/* Manual entry mode */}
              {barcodeScanMode === "manual" && (
                <Input
                  value={barcodeText}
                  onChange={(e) => setBarcodeText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && barcodeText.trim() && !barcodeLoading) {
                      e.currentTarget.blur();
                      lookupAndOpenBarcode(barcodeText.trim());
                    }
                  }}
                  placeholder={t("Type barcode number...")}
                  className="bg-black/40 border-white/30 text-white placeholder:text-white/40"
                  data-testid="input-barcode"
                  disabled={barcodeLoading}
                  autoFocus
                />
              )}

              <div className="flex justify-end gap-3">
                <Button
                  onClick={() => {
                    if (barcodeLoading) return;
                    setBarcodeModalOpen(false);
                    setBarcodeText("");
                    setBarcodeScanMode("manual");
                  }}
                  className="bg-white/10 border border-white/20 text-white"
                  disabled={barcodeLoading}
                >
                  Cancel
                </Button>

                {barcodeScanMode === "manual" && (
                  <Button
                    onClick={() => lookupAndOpenBarcode(barcodeText.trim())}
                    className="bg-orange-600/60 border border-orange-400/40 text-white hover:bg-orange-600/70 disabled:opacity-50"
                    data-testid="button-add-barcode"
                    disabled={!barcodeText.trim() || barcodeLoading}
                  >
                    {barcodeLoading ? (
                      <span className="flex items-center gap-2">
                        <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        {t("Looking up…")}
                      </span>
                    ) : (
                      t("Look Up")
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
        {/* Bulk Add Modal */}
        {bulkModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
            <div className="w-full max-w-md rounded-2xl bg-black/90 border border-white/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-white text-lg font-semibold">
                  {t("Bulk Add Items")}
                </h2>
                <ModalCloseButton
                  onClick={() => setBulkModalOpen(false)}
                />
              </div>
              <p className="text-xs text-white/70">
                {t("Type or paste one item per line, or separate items with commas:")}
              </p>
              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                rows={6}
                className="w-full rounded-xl bg-black/60 border border-white/25 text-white text-sm p-2 focus:outline-none focus:ring-1 focus:ring-white/50"
                placeholder={t("milk\neggs\nchicken breast\nspinach\nbrown rice")}
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-white hover:bg-white/10"
                  onClick={() => setBulkModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="bg-blue-600/30 border border-blue-400/40 text-blue-100 hover:bg-blue-600/40"
                  onClick={() => {
                    addManyItems(bulkText);
                    setBulkText("");
                    setBulkModalOpen(false);
                  }}
                  disabled={!bulkText.trim()}
                  data-testid="button-bulk-add-items"
                >
                  {t("Add Items")}
                </Button>
              </div>
            </div>
          </div>
        )}
        {productPickerTarget && productPickerEnabled && (
          <ShoppingProductPicker
            open
            onOpenChange={(open) => {
              if (!open) {
                setProductPickerLoading(false);
                setProductPickerTarget(null);
              }
            }}
            onLoadingChange={setProductPickerLoading}
            ingredient={productPickerTarget.ingredient}
            quantityLabel={productPickerTarget.quantityLabel}
            sessionKey={productPickerSessionKey}
            currentSelection={productPickerTarget.currentSelection}
            onCommit={commitProductChoice}
            onCommitReference={reference => commitProductChoice(reference, true)}
          />
        )}
      </div>
    </motion.div>
  );
}