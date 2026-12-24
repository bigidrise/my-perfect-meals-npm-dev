import { boundedPreviousProductKeys } from "@shared/productRefresh";
import { MeasurementQuantity } from "@/components/MeasurementQuantity";
import { catalogAssessmentPresentation } from "@/lib/catalogAssessmentPresentation";
import { ProductDietaryGuidance } from "./ProductDietaryGuidance";
import { ProductNutrientSummary } from "./ProductNutrientSummary";
import { ProductNutritionalBenefitDetails } from "./ProductNutritionalBenefitDetails";
import { genericShoppingActionName } from "@/lib/shoppingCatalogPresentation";
import { ProductRecommendationExplanation } from "./ProductRecommendationExplanation";
import { CatalogClassificationAttribution } from "./CatalogClassificationAttribution";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChefHat,
  Send,
  ShoppingCart,
  RefreshCw,
  CheckCircle2,
  Clock,
  Users,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  Sparkles,
  XCircle,
  Loader2,
  BookmarkCheck,
  Bookmark,
  AlertTriangle,
  ArrowLeftRight,
  Wand2,
  RotateCcw,
  PackageSearch,
} from "lucide-react";
import { useConsumerCopy as useTranslation, useFoodCategoryLabels } from "@/i18n/useConsumerCopy";
import { isProductVerificationCopy } from "@/i18n/productVerificationCopy";
import MealRefinementSheet from "@/components/MealRefinementSheet";
import VoiceInputButton from "@/components/voice/VoiceInputButton";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { PillButton } from "@/components/ui/pill-button";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { get, post } from "@/lib/api";
import { useShoppingListStore } from "@/stores/shoppingListStore";
import type { UniversalIngredient } from "@/stores/shoppingListStore";
import { GroceryCoachMacroTiles, type GroceryCoachMacros } from "./GroceryCoachMacroTiles";
import { mealMacroSnapshot } from "@/lib/mealMacroSnapshot";
import { resolveRecipeYield, resolveNutritionBasis } from "@shared/recipeServingContract";
import { groceryCoachCatalogEnabled } from "@/lib/groceryCoachCatalogGate";
import { packagedProductEligibility, recipeShoppingQuantity } from "@/lib/groceryCoachPackagedIngredients";
import { classifyShoppingAmount } from "@shared/shoppingAmount";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { groceryCoachSelectedProductMetadata, groceryCoachStandaloneProductMetadata } from "@/lib/groceryCoachShoppingTransfer";
import MealIngredientBrands from "./MealIngredientBrands";
import type { ShoppingCatalogDecision } from "@shared/shoppingProductSelection";
import { IngredientIntelligenceSheet } from "@/components/biometrics/IngredientIntelligenceSheet";
import type { IngredientScanResult } from "@/lib/photoIngredientCapture";
import { useGroceryCoachViewport } from "./useGroceryCoachViewport";
import "./GroceryStoreCoachSheet.css";

type Phase = "idle" | "loading" | "result";

interface ShoppingListItem {
  item: string;
  quantity: string;
  unit: string;
  category: string;
}

interface CoachResult {
  carbohydrateReview?: import("@shared/groceryCoachCarbReview").GroceryCoachCarbReview;
  meal: { name: string; description: string; prepTime: string; servings: number };
  reasoning: string[];
  macros: GroceryCoachMacros;
  ownedIngredients: Array<{ item: string; quantity: string; unit: string }>;
  shoppingList: ShoppingListItem[];
  followUpSuggestions: string[];
  servingCount: number;
  /** Present when both generation attempts failed the post-gen protocol scan.
   * Coach-voice warning the user should read before acting on this recommendation. */
  protocolWarning?: string;
  /** Human-readable violation summary from the protocol scan — shown inside the warning banner. */
  ndeSummary?: string;
}

type CardPhase = "idle" | "generating" | "ready" | "failed";

interface MealCardRef {
  id: string;
  imageUrl: string | null;
  destination: string;
  title: string;
}

interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

interface BrandRecommendation {
  brand: string;
  rank: 1 | 2 | 3;
  grade?: "A" | "B" | "C";
  reason: string;
  evidenceStatus?: "verified" | "unverified";
  verificationMessage?: string;
  wholeFoodNote?: string;
  catalogProduct?: CatalogProductMatch;
}

interface AvoidRecommendation {
  brand: string;
  reason: string;
}

interface UsualPick {
  brand: string;
  reason: string;
}

interface IngredientAdvice {
  ingredient: string;
  category: string;
  recommended: BrandRecommendation[];
  avoid: AvoidRecommendation[];
  /** Saved-grocery match in this category — pinned above alternatives. */
  usualPick?: UsualPick | null;
}

interface ProductAdviceResult {
  advice: IngredientAdvice[];
  profileUsed: string[];
  store?: string;
  catalogNotice?: string;
  catalogMatches?: {
    nutritionalBenefits?: import("@shared/productNutritionalBenefits").ProductNutritionalBenefit[];
    nutritionalObservations?: import("@shared/productNutritionalBenefits").ProductNutritionalObservation[];
    productKey: string;
    name: string;
    brand: string;
    barcode: string | null;
    ingredients: string | null;
    serving: string | null;
    catalogDate: string | null;
    source: string;
    sourceRecordId: string;
    evidenceStatus: "eligible" | "needs_verification";
    recommendationStatus: "profile_matched_pick" | "review";
    verificationMessage: string;
    needsProfileReview?: boolean;
    policyUnresolved?: boolean;
    research?: { source: string; result: string; phase?: string }[];
    nutrition?: { statement: string; source: string }[];
    allergenInformation?: { statement: string; source: string }[];
    dietaryGuidance?: import("@shared/productDietaryGuidance").ProductDietaryGuidance[];
  profileInsight?: string;
    recommendationExplanation?: { whyBetter: string[]; targetCriteria: string };
    recommendationIdentityVerified?: boolean;
    variant?: string;
    packageSize?: string;
    shoppingReference?: import("@shared/shoppingProductSelection").ShoppingProductReference;
    shoppingSelection?: ShoppingCatalogDecision;
    shoppingDisplay?: "selectable" | "label_review" | "hidden";
    shoppingCaution?: string;
    mandatorySafetyUnresolved?: boolean;
    category?: string;
  }[];
  sourceFailures?: string[];
  catalogSearchAvailable?: boolean;
  excludedReasons?: string[];
}

export type CatalogProductMatch = NonNullable<ProductAdviceResult["catalogMatches"]>[number];

interface SwapSuggestion {
  item: string;
  reason: string;
  quantity?: string;
  unit?: string;
}

interface SwapResult {
  coachSuggestion: SwapSuggestion;
  savedOption: SwapSuggestion | null;
  alternatives: SwapSuggestion[];
  protocolNote: string | null;
}

type CoachMode = "meal" | "product";
type ProductPhase = "idle" | "loading" | "result";

interface ProductSearchSession {
  query: string;
  advice: ProductAdviceResult;
  analysis?: IngredientScanResult;
  savedAt: number;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

const QUICK_STARTS = [
  "What's for dinner tonight?",
  "Give me something high-protein",
  "I need something quick",
  "Family-friendly meal",
  "Something diabetic-friendly",
  "Heart-healthy option",
];

const LOADING_MESSAGES = [
  "Checking your health profile…",
  "Finding the right meal for you…",
  "Scaling ingredient quantities…",
  "Building your shopping list…",
  "Personalizing your recommendation…",
];

const RANK_MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

/**
 * Returns true when the saved advice no longer covers all items in the current
 * shopping list — e.g. after a swap changed an ingredient.
 * @internal exported for unit tests
 */
export function isAdviceStale(
  advice: { advice: Array<{ ingredient: string }> },
  shoppingList: Array<{ item: string }>,
): boolean {
  const covered = new Set(advice.advice.map((a) => a.ingredient.toLowerCase()));
  return !shoppingList.every((s) => covered.has(s.item.toLowerCase()));
}

/** Stable product key — must stay in sync with server/routes/savedGroceries.ts */
export function computeClientProductKey(brand: string, ingredient: string): string {
  const b = brand.toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = ingredient.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `name::${b}::${n}`;
}

function catalogSavedKey(product: CatalogProductMatch): string {
  return product.barcode?.trim()
    ? `upc::${product.barcode.trim()}`
    : computeClientProductKey(product.brand, product.name);
}

/**
 * Merges the two ingredient buckets returned by the Grocery Coach into a single
 * ShoppingListItem array suitable for the Product Advisor.
 *
 * - shoppingList: items the user still needs to buy
 * - ownedIngredients: items the model assumed the user already has at home
 *
 * Both buckets are sent to the advisor so Smart Cart returns brand picks for
 * every ingredient in the recipe, not just the ones flagged as "needs buying".
 * Owned items are assigned category "Other" because the model does not produce
 * category metadata for them.
 */
export function buildAllIngredients(data: {
  shoppingList?: ShoppingListItem[];
  ownedIngredients?: Array<{ item: string; quantity: string; unit: string }>;
}): ShoppingListItem[] {
  return [
    ...(data.shoppingList ?? []),
    ...(data.ownedIngredients ?? []).map((o) => ({
      ...o,
      category: "Other" as const,
    })),
  ];
}

/**
 * Pure swap transformation applied when the user taps "Use This".
 *
 * Replaces the targeted shopping-list item with the selected swap suggestion.
 * All other items are returned unchanged. Nothing is mutated until this
 * function is called — the overlay just selects; this commit makes it real.
 *
 * @internal exported for unit tests
 */
export function applySwapToShoppingList(
  shoppingList: ShoppingListItem[],
  target: Pick<ShoppingListItem, "item" | "category">,
  selected: Pick<SwapSuggestion, "item" | "quantity" | "unit">,
): ShoppingListItem[] {
  return shoppingList.map((s) =>
    s.item === target.item && s.category === target.category
      ? {
          ...s,
          item: selected.item,
          quantity: selected.quantity ?? s.quantity,
          unit: selected.unit ?? s.unit,
        }
      : s,
  );
}

/**
 * Resolves the display name for one shopping-list item.
 * When the user has picked a brand for that ingredient, the brand name is
 * returned; otherwise the original generic ingredient name is returned.
 *
 * @internal exported for unit tests
 */
export function resolveItemName(
  itemName: string,
  pickedBrands: Map<string, { brand: string }>,
): string {
  const pick = pickedBrands.get(itemName.toLowerCase());
  return pick ? pick.brand : itemName;
}
const GRADE_COLOR: Record<string, string> = {
  A: "rgba(16,185,129,0.9)",
  B: "rgba(251,191,36,0.9)",
  C: "rgba(249,115,22,0.9)",
};

function BrandAssessmentBadge({ brand }: { brand: BrandRecommendation }) {
  const { t } = useTranslation();
  const product = brand.catalogProduct;
  const assessment = product
    ? catalogAssessmentPresentation(product, brand.evidenceStatus === "verified")
    : undefined;
  const matched = assessment?.matched === true;

  const label = assessment
    ? t(assessment.label)
    : brand.evidenceStatus === "unverified" || !brand.grade
      ? t("Scan to verify")
      : brand.grade;

  const color = product
    ? matched ? "#d1d5db" : "#fb923c"
    : brand.evidenceStatus === "unverified" || !brand.grade
      ? "#fb923c"
      : GRADE_COLOR[brand.grade] ?? "#fb923c";

  return (
    <span style={{
      padding: "1px 7px",
      borderRadius: 999,
      fontSize: 11,
      fontWeight: 700,
      background: "rgba(255,255,255,0.06)",
      color,
      border: "1px solid rgba(255,255,255,0.15)",
    }}>
      {label}
    </span>
  );
}


const MACRO_CATEGORY_ORDER = [
  "Produce", "Meat", "Plant Proteins", "Dairy & Eggs",
  "Grains & Packaged", "Pantry", "Frozen", "Other",
];

function groupByCategory(items: ShoppingListItem[]): Record<string, ShoppingListItem[]> {
  const groups: Record<string, ShoppingListItem[]> = {};
  for (const item of items) {
    const cat = item.category || "Other";
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(item);
  }
  return groups;
}

// hint: Logic changed on both sides. Requires understanding intent of each change.
export default function GroceryStoreCoachSheet({ open, onOpenChange }: Props) {
  const viewport = useGroceryCoachViewport(open);
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation("shopping");
  const categoryLabels = useFoodCategoryLabels();
  const quickStartLabels = [
    t("What's for dinner tonight?"), t("Give me something high-protein"),
    t("I need something quick"), t("Family-friendly meal"),
    // Condition-specific prompts require separate wording approval.
    QUICK_STARTS[4], QUICK_STARTS[5],
  ];
  const loadingLabels: Record<string, string> = {
    [LOADING_MESSAGES[1]]: t("Finding the right meal for you…"),
    [LOADING_MESSAGES[2]]: t("Scaling ingredient quantities…"),
    [LOADING_MESSAGES[3]]: t("Building your shopping list…"),
    [LOADING_MESSAGES[4]]: t("Personalizing your recommendation…"),
  };
  const addItems = useShoppingListStore((s) => s.addItems);
  const addItem = useShoppingListStore((s) => s.addItem);
  const [, setLocation] = useLocation();

  // Scope the session key to the authenticated user so sessions are never shared across accounts.
  const SESSION_KEY = useMemo(
    () => `grocery-coach-session:${user?.id ?? "guest"}`,
    [user?.id]
  );

  const [phase, setPhase] = useState<Phase>("idle");
  const [servingCount, setServingCount] = useState(1);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<CoachResult | null>(null);
  const [conversation, setConversation] = useState<ConversationMessage[]>([]);
  const [loadingMsg, setLoadingMsg] = useState(LOADING_MESSAGES[0]);
  const [addedToList, setAddedToList] = useState(false);
  const [listExpanded, setListExpanded] = useState(true);
  const [cartExpanded, setCartExpanded] = useState(true);

  const [cardPhase, setCardPhase] = useState<CardPhase>("idle");
  const [mealCard, setMealCard] = useState<MealCardRef | null>(null);

  const [productAdvice, setProductAdvice] = useState<ProductAdviceResult | null>(null);
  const [advisorLoading, setAdvisorLoading] = useState(false);
  // Saved groceries — keys of items the user has already saved
  const [savedProductKeys, setSavedProductKeys] = useState<Set<string>>(new Set());
  const [savingKey, setSavingKey] = useState<string | null>(null);
  // Smart Cart "show saved only" toggle
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  // Smart Cart picks — one brand selected per ingredient for this shopping trip
  // key = ingredient name (lowercase), value = the chosen BrandRecommendation
  const [pickedBrands, setPickedBrands] = useState<Map<string, BrandRecommendation>>(new Map());
  // Per-ingredient swap state
  const [swapTarget, setSwapTarget] = useState<ShoppingListItem | null>(null);
  const [swapResult, setSwapResult] = useState<SwapResult | null>(null);
  const [swapLoading, setSwapLoading] = useState(false);
  const [swapCustom, setSwapCustom] = useState("");
  const [swapCustomLoading, setSwapCustomLoading] = useState(false);
  const [swapSelected, setSwapSelected] = useState<SwapSuggestion | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  // Meal refinement state
  const [refineOpen, setRefineOpen] = useState(false);
  const [preRefinedResult, setPreRefinedResult] = useState<CoachResult | null>(null);

  // ── Find a Product mode ──────────────────────────────────────────────────────
  const [mode, setMode] = useState<CoachMode>("meal");
  const [productPhase, setProductPhase] = useState<ProductPhase>("idle");
  const [productQuery, setProductQuery] = useState("");
  const [productSearch, setProductSearch] = useState<ProductSearchSession | null>(null);
  // Tracks which PRODUCT_SESSION_KEY the current in-memory `productSearch` was loaded/created under.
  // The persist effect checks this before writing so a mid-transition render can never write
  // user A's productSearch under user B's key (mirrors the resultOwnerKey pattern for meals).
  const [productSearchOwnerKey, setProductSearchOwnerKey] = useState<string | null>(null);
  const [productError, setProductError] = useState<string | null>(null);
  const [productAddedKeys, setProductAddedKeys] = useState<Set<string>>(new Set());
  const productAddedKeysRef = useRef<Set<string>>(new Set());

  const resetProductAddedKeys = useCallback(() => {
    productAddedKeysRef.current.clear();
    setProductAddedKeys(new Set());
  }, []);

  // Same session-restore pattern as the meal result, scoped per user.
  const PRODUCT_SESSION_KEY = useMemo(
    // By-name analyses must not restore older catalog or brand-advisor results.
    () => `grocery-coach-product-search:by-name:${user?.id ?? "guest"}`,
    [user?.id]
  );

  // Tracks which SESSION_KEY the current in-memory `result` was loaded under.
  // The save effect compares this to SESSION_KEY before writing; a mismatch means
  // we're mid-transition (user just changed) and the stale result must not be
  // persisted under the new user's key.
  const [resultOwnerKey, setResultOwnerKey] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const loadingInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Session generation token ─────────────────────────────────────────────────
  // Incremented every time SESSION_KEY changes (user login / account switch).
  // Every async callback captures this value before its first `await` and
  // discards the response if the token no longer matches — preventing in-flight
  // requests initiated for user A from landing in user B's session.
  const sessionGenRef = useRef(0);
  const productGenerationRef = useRef(0);
  const standaloneProductSequence = useRef(0);
  const cardRequestSequence = useRef(0);
  const cardInFlight = useRef<{ key: string; generation: number; sequence: number } | null>(null);

  // ── Session persistence ──────────────────────────────────────────────────────
  // Restore from localStorage whenever SESSION_KEY changes (user login / account switch).
  // resultOwnerKey is cleared FIRST so the save effect below sees a mismatch
  // (null !== SESSION_KEY) in the same render cycle and refuses to write the
  // prior account's result under the new user's key.
  useEffect(() => {
    sessionGenRef.current += 1; // invalidate all in-flight async requests for the old key
    cardRequestSequence.current += 1;
    cardInFlight.current = null;
    setCardPhase("idle");
    setMealCard(null);
    setResultOwnerKey(null); // ← clear before state so save effect detects transition
    setResult(null);
    setPreRefinedResult(null);
    setConversation([]);
    setProductAdvice(null); // clear prior user's advice alongside result/conversation
    setPickedBrands(new Map()); // ← always clear picks; only restored below when this user's payload has entries
    setPhase("idle");
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const session = JSON.parse(raw) as {
        result?: CoachResult;
        preRefinedResult?: CoachResult;
        conversation?: ConversationMessage[];
        productAdvice?: ProductAdviceResult;
        pickedBrandsEntries?: Array<[string, BrandRecommendation]>;
        cardPhase?: CardPhase;
        mealCard?: MealCardRef;
        savedAt?: number;
      };
      // Expire after 24 h
      if (!session.savedAt || Date.now() - session.savedAt > 24 * 60 * 60 * 1000) {
        localStorage.removeItem(SESSION_KEY);
        return;
      }
      if (session.result) {
        setResult(session.result);
        if (session.cardPhase === "ready" && session.mealCard?.id) {
          setMealCard(session.mealCard);
          setCardPhase("ready");
        } else {
          // A reload may have interrupted a save, or this is a legacy session
          // without a card reference. Recovery must not assume nothing was saved.
          setCardPhase("failed");
        }
        if (session.preRefinedResult) setPreRefinedResult(session.preRefinedResult);
        if (session.pickedBrandsEntries?.length) {
          setPickedBrands(new Map(groceryCoachCatalogEnabled
            ? session.pickedBrandsEntries.filter(([, pick]: [string, BrandRecommendation]) => pick.catalogProduct)
            : session.pickedBrandsEntries));
        }
        setResultOwnerKey(SESSION_KEY); // result now belongs to this user's key
        setPhase("result");

        if (!groceryCoachCatalogEnabled && session.productAdvice?.advice?.length) {
          // Verify the saved advice still covers the same ingredients as the
          // restored shopping list. If a swap changed the list since the advice
          // was generated, re-fetch rather than showing stale picks.
          const allIng = buildAllIngredients(session.result);
          if (!isAdviceStale(session.productAdvice, allIng)) {
            setProductAdvice(session.productAdvice);
          } else {
            // Stale — silently re-fetch in the background
            fetchProductAdvice(allIng);
          }
        } else if (!groceryCoachCatalogEnabled && buildAllIngredients(session.result).length) {
          // No saved advice — fetch now so Smart Cart isn't empty
          fetchProductAdvice(buildAllIngredients(session.result));
        }
      }
      if (session.conversation?.length) {
        setConversation(session.conversation);
      }
    } catch {}
  }, [SESSION_KEY]); // re-run on user change, not just mount

  // Save active session — but ONLY when the result belongs to the current user's key.
  // If resultOwnerKey !== SESSION_KEY we are mid-transition; writing would persist
  // a prior account's data under the new user's storage key.
  useEffect(() => {
    if (result && resultOwnerKey === SESSION_KEY) {
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify({
          result,
          cardPhase,
          mealCard: mealCard ?? undefined,
          preRefinedResult: preRefinedResult ?? undefined,
          conversation,
          productAdvice: productAdvice ?? undefined,
          pickedBrandsEntries: pickedBrands.size > 0 ? Array.from(pickedBrands.entries()) : undefined,
          savedAt: Date.now(),
        }));
      } catch {}
    }
  }, [result, cardPhase, mealCard, preRefinedResult, conversation, productAdvice, pickedBrands, SESSION_KEY, resultOwnerKey]);

  useEffect(() => {
    if (!open) {
      // Reset transient UI state only.
      // result / conversation / phase are intentionally preserved so the user
      // returns to their meal when they reopen the sheet.
      setInput("");
      setAddedToList(false);
      setListExpanded(true);
      setCartExpanded(true);
      // productAdvice preserved intentionally — Smart Cart repopulates on reopen.
      setAdvisorLoading(false);
      // pickedBrands intentionally preserved — picks survive sheet close/reopen
      // within the same session (persisted in localStorage alongside the result).
      setSavedProductKeys(new Set());
      setSavingKey(null);
      setSavingKey(null);
      setShowSavedOnly(false);
      setSwapTarget(null);
      setSwapResult(null);
      setSwapLoading(false);
      setSwapCustom("");
      setSwapCustomLoading(false);
      setSwapSelected(null);
      setSwapError(null);
      standaloneProductSequence.current += 1;
      // Preserve completed product results across ordinary sheet close/reopen.
      // Cancel unfinished searches without restoring outdated assessments.
      setProductPhase(previous => previous === "loading" ? "idle" : previous);
      setProductError(null);
      if (loadingInterval.current) clearInterval(loadingInterval.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (phase === "loading") {
      let idx = 0;
      setLoadingMsg(LOADING_MESSAGES[0]);
      loadingInterval.current = setInterval(() => {
        idx = (idx + 1) % LOADING_MESSAGES.length;
        setLoadingMsg(LOADING_MESSAGES[idx]);
      }, 1400);
    } else {
      if (loadingInterval.current) clearInterval(loadingInterval.current);
    }
    return () => { if (loadingInterval.current) clearInterval(loadingInterval.current); };
  }, [phase]);

  // Restore Find-a-Product session (same 24h pattern as meal results).
  // productSearchOwnerKey is cleared FIRST so the persist effect below sees a mismatch
  // (null !== PRODUCT_SESSION_KEY) in the same render cycle and refuses to write the
  // prior account's productSearch under the new user's key.
  useEffect(() => {
    setProductSearchOwnerKey(null); // ← clear before state so persist effect detects transition
    setProductSearch(null);
    setProductQuery("");
    setProductError(null);
    resetProductAddedKeys();
    setProductPhase("idle");
    try {
      const raw = localStorage.getItem(PRODUCT_SESSION_KEY);
      if (!raw) return;
      const session = JSON.parse(raw) as ProductSearchSession;
      if (!session.savedAt || Date.now() - session.savedAt > 24 * 60 * 60 * 1000) {
        localStorage.removeItem(PRODUCT_SESSION_KEY);
        return;
      }
      if (typeof session.query === "string" && session.query.trim()) {
        // Restore search intent only; never restore actionable assessments.
        setProductQuery(session.query);
        localStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify({
          query: session.query,
          savedAt: session.savedAt,
        }));
      }
    } catch {}
  }, [PRODUCT_SESSION_KEY]);

  // Persist Find-a-Product session — ONLY when the result belongs to the current user's key.
  // If productSearchOwnerKey !== PRODUCT_SESSION_KEY we are mid-transition; writing would
  // persist a prior account's data under the new user's storage key.
  useEffect(() => {
    if (productSearch && productSearchOwnerKey === PRODUCT_SESSION_KEY) {
      try {
        localStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify({
          query: productSearch.query,
          savedAt: productSearch.savedAt,
        }));
      } catch {}
    }
  }, [productSearch, PRODUCT_SESSION_KEY, productSearchOwnerKey]);

  useEffect(() => {
    const invalidateProductAssessments = () => {
      productGenerationRef.current += 1;
      setProductSearchOwnerKey(null);
      setProductSearch(null);
      setProductPhase("idle");
      setProductError(null);
      resetProductAddedKeys();
      setProductAdvice(null);
      setPickedBrands(previous => new Map(Array.from(previous.entries()).map(([key, pick]): [string, BrandRecommendation] => {
        const message = "This earlier assessment does not establish compatibility with your current profile.";
        return [key, {
          ...pick,
          evidenceStatus: "unverified",
          reason: message,
          verificationMessage: message,
          wholeFoodNote: undefined,
          catalogProduct: pick.catalogProduct ? {
            ...pick.catalogProduct,
            evidenceStatus: "needs_verification",
            recommendationStatus: "review",
            needsProfileReview: true,
            verificationMessage: message,
            nutritionalBenefits: undefined,
            nutritionalObservations: undefined,
            dietaryGuidance: undefined,
            profileInsight: undefined,
            recommendationExplanation: undefined,
            shoppingSelection: undefined,
            shoppingDisplay: "label_review",
            shoppingCaution: message,
          } : undefined,
        }];
      })));
      setAdvisorLoading(false);
      try { localStorage.removeItem(PRODUCT_SESSION_KEY); } catch {}
    };
    const events = ["mpm:conditionsUpdated", "mpm:dietaryUpdated", "mpm:therapeuticUpdated", "mpm:targetsUpdated"];
    events.forEach(event => window.addEventListener(event, invalidateProductAssessments));
    return () => events.forEach(event => window.removeEventListener(event, invalidateProductAssessments));
  }, [PRODUCT_SESSION_KEY]);

  const handleProductSearch = useCallback(async (queryOverride?: string, findNewOptions = false) => {
    const query = (queryOverride ?? productQuery).trim();
    if (!query) return;
    const productGen = productGenerationRef.current;
    const requestSequence = ++standaloneProductSequence.current;
    const gen = sessionGenRef.current; // capture before first await
    setProductPhase("loading");
    setProductError(null);
    setProductQuery(query);
    setProductSearch(null);
    setProductSearchOwnerKey(null);
    try {
      localStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify({
        query,
        savedAt: Date.now(),
      }));
    } catch {}
    if (!findNewOptions) resetProductAddedKeys();
    try {
      const data = await post("/api/biometrics/ingredient-scan-by-name", { productName: query,
        ...(findNewOptions ? {
          findNewOptions: true,
          previousProductKeys: boundedPreviousProductKeys(
            productSearch?.query === query && productSearch.analysis
              ? productSearch.analysis.betterAlternatives.map(product => product.productKey)
              : [],
          ),
        } : {}) });
      if (sessionGenRef.current !== gen || productGenerationRef.current !== productGen || standaloneProductSequence.current !== requestSequence) return; // identity changed — discard
      if (data?.error) throw new Error(data.error);
      if (data?.ok && data?.result?.analysisMethod === "by_name" &&
          Array.isArray(data.result.betterAlternatives) &&
          data.result.betterAlternatives.length > 0 &&
          (!data.result.fallbackUsed ||
            (data.result.catalogBackedAlternatives === true &&
              data.result.gradeUnavailable === true))) {
        setProductSearch({ query, analysis: data.result, advice: { advice: [], profileUsed: [] }, savedAt: Date.now() });
        setProductSearchOwnerKey(PRODUCT_SESSION_KEY); // stamp ownership so persist effect may write
        setProductPhase("result");
      } else if (
        findNewOptions &&
        productSearch?.query === query &&
        data?.ok === true &&
        data?.result?.analysisMethod === "by_name" &&
        data.result.catalogLookupOutcome === "no_additional_options" &&
        Array.isArray(data.result.betterAlternatives) &&
        data.result.betterAlternatives.length === 0
      ) {
        setProductError("No additional product options were found.");
        setProductPhase("idle");
      } else {
        setProductError(
          data?.result?.fallbackUsed
              ? isProductVerificationCopy(data.result.overallSummary)
                ? data.result.overallSummary : t("findProduct.errorGeneric")
              : t("findProduct.noResults"));
        setProductPhase("idle");
      }
    } catch (e: any) {
      if (sessionGenRef.current !== gen || productGenerationRef.current !== productGen || standaloneProductSequence.current !== requestSequence) return;
      // ApiError.message contains the entire HTTP response body; never show
      // that raw JSON in the Coach. A missing product label is not a retryable
      // outage, while unresolved clinical context still needs its own message.
      let serverMsg: string | null = null;
      if (typeof e?.status === "number" && typeof e?.body === "string") {
        try {
          const body = JSON.parse(e.body);
          if (body?.code === "PRODUCT_INGREDIENTS_UNVERIFIED") {
            serverMsg = t("findProduct.verificationRequired");
          } else if (typeof body?.error === "string") {
            serverMsg = body.error;
          }
        } catch {
          // HTML/invalid responses get the generic error, not a raw API dump.
        }
      } else if (typeof e?.message === "string" && !/failed to fetch/i.test(e.message)) {
        serverMsg = e.message;
      }
      setProductError(serverMsg || t("findProduct.errorGeneric"));
      setProductPhase("idle");
    }
  }, [productQuery, productSearch, t, PRODUCT_SESSION_KEY]);

  const handleCompareAnother = useCallback(() => {
    standaloneProductSequence.current += 1;
    try { localStorage.removeItem(PRODUCT_SESSION_KEY); } catch {}
    setProductSearch(null);
    setProductSearchOwnerKey(null); // clear ownership so persist effect doesn't write stale data
    setProductQuery("");
    setProductError(null);
    resetProductAddedKeys();
    setProductPhase("idle");
  }, [PRODUCT_SESSION_KEY]);

  const handleProductAddToList = useCallback((brand: string, ingredient: string, notify = true) => {
    brand = genericShoppingActionName(brand,
      productSearch?.analysis?.categoryGuidance === true && brand === productSearch.analysis.productName);
    const key = computeClientProductKey(brand, ingredient);
    if (productAddedKeysRef.current.has(key)) return false;
    productAddedKeysRef.current.add(key);
    try {
      addItems([{
        name: brand,
        quantity: 1,
        unit: "",
        sourceMeals: [t("findProduct.tabFindProduct")],
        ...(shoppingMetadataEnabled && productSearch?.analysis ? {
          ingredientMetadata: groceryCoachStandaloneProductMetadata(brand,
            { name: brand, byNameAnalysis: productSearch.analysis }),
        } : {}),
      }]);
    } catch (error) {
      productAddedKeysRef.current.delete(key);
      throw error;
    }
    setProductAddedKeys((prev) => new Set(Array.from(prev).concat(key)));
    const generation = sessionGenRef.current;
    void post("/api/grocery-coach/product-preference", { query: productSearch?.query ?? ingredient, productName: brand }).catch(() => {
      if (sessionGenRef.current === generation) toast({ title: t("Your item was added, but your usual choice could not be remembered.") });
    });
    if (notify) toast({ title: t("findProduct.added") });
    return true;
  }, [addItems, toast, t, productSearch]);

  const handleCatalogAddToList = useCallback((product: import("@shared/catalogProductMatch").CatalogProductEvidence, notify = true) => {
    const key = `catalog:${product.productKey}`;
    if (productAddedKeysRef.current.has(key)) return false;
    productAddedKeysRef.current.add(key);
    const label = product.name.toLowerCase().startsWith(product.brand.toLowerCase())
      ? product.name : `${product.brand} ${product.name}`;
    // The list stores names, not barcode identities. Keep the UPC outside
    // parentheses: list hydration strips parenthetical text for deduplication.
    const name = `${label}${product.barcode ? ` · UPC ${product.barcode}` : ""}`;
    try {
      addItem({
        name, quantity: 1, unit: "", category: "Other",
        sourceMeals: [t("findProduct.tabFindProduct")],
        ...(shoppingMetadataEnabled ? {
          ingredientMetadata: groceryCoachStandaloneProductMetadata(name, product),
        } : {}),
      });
    } catch (error) {
      productAddedKeysRef.current.delete(key);
      throw error;
    }
    setProductAddedKeys((prev) => new Set([...prev, key]));
    if (notify) toast({ title: t("findProduct.added"), description: name });
    return true;
  }, [addItem, toast, t]);

  const handleCatalogSave = useCallback(async (product: CatalogProductMatch) => {
    const key = catalogSavedKey(product);
    if (savedProductKeys.has(key) || savingKey) return;
    const generation = sessionGenRef.current;
    setSavingKey(key);
    try {
      const response = await post("/api/saved-groceries", {
        productName: product.name,
        brand: product.brand,
        barcode: product.barcode || undefined,
        category: productSearch?.query || "Other",
        source: "grocery-coach",
        productMeta: {
          ingredients: product.ingredients ? [product.ingredients] : [],
          nutrition: product.nutrition ?? [],
          allergenInformation: product.allergenInformation ?? [],
          catalogSource: product.source,
          sourceRecordId: product.sourceRecordId,
          catalogDate: product.catalogDate,
          evidenceStatus: product.evidenceStatus,
          recommendationStatus: product.recommendationStatus,
          verificationMessage: product.verificationMessage,
        },
      });
      if (sessionGenRef.current !== generation) return;
      if (response?.item?.productKey !== key) throw new Error("Saved product identity did not match.");
      setSavedProductKeys((previous) => new Set([...previous, key]));
      try { new BroadcastChannel("mpm:grocery-saved").postMessage(null); } catch {}
      toast({ title: t("findProduct.saved"), description: `${product.brand} · ${product.name}` });
    } catch {
      if (sessionGenRef.current === generation) {
        toast({ title: t("Could not save grocery"), description: t("Please try again."), variant: "destructive" });
      }
    } finally {
      if (sessionGenRef.current === generation) setSavingKey(null);
    }
  }, [savedProductKeys, savingKey, productSearch?.query, toast, t]);

  const fetchProductAdvice = useCallback(async (shoppingList: ShoppingListItem[]) => {
    if (groceryCoachCatalogEnabled) return;
    if (!shoppingList.length) return;
    const productGen = productGenerationRef.current;
    const gen = sessionGenRef.current; // capture before first await
    setAdvisorLoading(true);
    setProductAdvice(null);
    setPickedBrands(new Map());
    try {
      const ingredients = shoppingList.map((s) => s.item);
      const data = await post("/api/grocery-coach/product-advisor", { ingredients });
      if (sessionGenRef.current !== gen || productGenerationRef.current !== productGen) return; // identity changed while in-flight — discard
      if (data?.advice?.length) {
        setProductAdvice(data as ProductAdviceResult);
      }
    } catch {
    } finally {
      if (sessionGenRef.current === gen && productGenerationRef.current === productGen) setAdvisorLoading(false);
    }
  }, []);

  // ── Saved Groceries helpers ──────────────────────────────────────────────────
  const fetchSavedKeys = useCallback(async () => {
    const generation = sessionGenRef.current;
    try {
      const data = await get<{ items: Array<{ productKey: string }> }>("/api/saved-groceries");
      if (generation !== sessionGenRef.current) return;
      const keys = new Set<string>((data.items ?? []).map((i) => i.productKey));
      setSavedProductKeys(keys);
    } catch {
      // Non-critical — bookmarks just won't pre-fill
    }
  }, []);

  // Refresh saved keys whenever product advice loads so bookmarks are accurate
  useEffect(() => {
    if (productAdvice || productSearch) fetchSavedKeys();
  }, [productAdvice, productSearch, fetchSavedKeys]);

  const handleSaveGrocery = useCallback(async (
    ingredient: string,
    category: string,
    brand: BrandRecommendation,
  ) => {
    const productKey = computeClientProductKey(brand.brand, ingredient);
    const generation = sessionGenRef.current;
    if (savedProductKeys.has(productKey) || savingKey === productKey) return;
    setSavingKey(productKey);
    try {
      await post("/api/saved-groceries", {
        productName: ingredient,
        brand: brand.brand,
        category,
        source: "grocery-coach",
        productMeta: {
          ingredient,
          brand: brand.brand,
          rank: brand.rank,
          grade: !brand.catalogProduct && brand.evidenceStatus === "verified" ? brand.grade : undefined,
          reason: brand.reason,
          evidenceStatus: brand.evidenceStatus ?? "unverified",
          verificationMessage: brand.verificationMessage,
          wholeFoodNote: brand.wholeFoodNote,
        },
      });
      if (generation !== sessionGenRef.current) return;
      setSavedProductKeys((prev) => new Set(Array.from(prev).concat(productKey)));
    } catch {
      // Silently fail — user can tap again
    } finally {
      setSavingKey(null);
    }
  }, [savedProductKeys, savingKey]);

  const sendMessage = useCallback(async (msg: string) => {
    if (!msg.trim()) return;
    const userMsg = msg.trim();
    const gen = sessionGenRef.current; // capture before first await
    setInput("");
    setPhase("loading");
    setAddedToList(false);
    setProductAdvice(null);
    setPickedBrands(new Map());
    setShowSavedOnly(false);
    setPreRefinedResult(null);

    const newConvo: ConversationMessage[] = [
      ...conversation,
      { role: "user", content: userMsg },
    ];

    try {
      const data = await post("/api/grocery-coach/recommend", {
        message: userMsg,
        conversationHistory: conversation,
        servingCount,
      });

      if (sessionGenRef.current !== gen) return; // identity changed — discard

      if (data?.error) throw new Error(data.error);

      const assistantSummary = `Recommended: ${data.meal?.name || "a meal"}`;
      setConversation([...newConvo, { role: "assistant", content: assistantSummary }]);
      const coachResult = data as CoachResult;
      setResult(coachResult);
      setResultOwnerKey(SESSION_KEY);
      setPhase("result");
      setListExpanded(true);
      setCartExpanded(true);
      setCardPhase("generating");
      setMealCard(null);

      // Trigger card generation immediately — non-blocking to the recommendation display
      finalizeCard(coachResult);

      // Build the combined ingredient list — shoppingList (items to buy) +
      // ownedIngredients (items the model assumed the user already has) — so the
      // Product Advisor returns brand picks for every ingredient in the recipe,
      // not just the ones flagged as "needs buying".  The edge case of an empty
      // shoppingList with non-empty ownedIngredients is covered: the guard inside
      // fetchProductAdvice checks the combined length, not shoppingList alone.
      const allIngredients = buildAllIngredients(data);
      if (!groceryCoachCatalogEnabled && allIngredients.length) {
        fetchProductAdvice(allIngredients);
      }
    } catch (err: any) {
      if (sessionGenRef.current !== gen) return; // identity changed — suppress error UI
      setPhase("idle");
      let errorMessage = err?.message || "Please try again.";
      if (err?.status === 422) {
        errorMessage = "This meal could not be verified against your current nutrition and safety settings. Try a different meal.";
        try {
          const details = JSON.parse(err.body);
          const explanations: Record<string, string> = {
            projected_calorie_budget_exceeded: "This serving exceeds the calories remaining for today.",
            projected_carb_budget_exceeded: "This serving exceeds the carbohydrates remaining for today.",
            projected_fat_budget_exceeded: "This serving exceeds the fat allowance remaining for today.",
            consumed_starch_budget_exhausted: "Today's starchy carbohydrate allowance is already used up.",
            starchy_carb_budget_exceeded: "This serving exceeds the starchy carbohydrate allowance remaining for today.",
            verified_starchy_carbs_missing: "The coach could not verify this meal's starchy carbohydrate content.",
          };
          const messages = Array.isArray(details.findings)
            ? details.findings.map((finding: string) => explanations[finding] ??
                (finding.startsWith("forbidden_ingredient:") ? "This meal includes an ingredient your current profile does not allow." : null)).filter(Boolean)
            : [];
          if (messages.length) errorMessage = [...new Set(messages)].join(" ");
          else if (typeof details.error === "string" && !/^[A-Z_]+$/.test(details.error)) errorMessage = details.error;
        } catch { /* Keep the safe, readable fallback for malformed error responses. */ }
      }
      toast({
        title: err?.status === 422 ? "Meal needs adjustment" : "Coach unavailable",
        description: errorMessage,
        variant: "destructive",
      });
      setConversation(newConvo.slice(0, -1));
    }
  }, [conversation, servingCount, toast, fetchProductAdvice]);

  const handleNewSession = useCallback(() => {
    sessionGenRef.current += 1;
    cardRequestSequence.current += 1;
    cardInFlight.current = null;
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    setPhase("idle");
    setResult(null);
    setPreRefinedResult(null);
    setResultOwnerKey(null);
    setConversation([]);
    setInput("");
    setAddedToList(false);
    setListExpanded(true);
    setCartExpanded(true);
    setCardPhase("idle");
    setMealCard(null);
    setProductAdvice(null);
    setAdvisorLoading(false);
    setPickedBrands(new Map());
    setSavedProductKeys(new Set());
    setSavingKey(null);
    setShowSavedOnly(false);
    setSwapTarget(null);
    setSwapResult(null);
    setSwapLoading(false);
    setSwapCustom("");
    setSwapCustomLoading(false);
    setSwapSelected(null);
    setSwapError(null);
  }, [SESSION_KEY]);

  const handlePickBrand = useCallback((ingredient: string, brand: BrandRecommendation) => {
    setPickedBrands((prev) => togglePickedBrand(prev, ingredient, brand));
  }, []);

  const handleAddToList = useCallback(() => {
    if (!result?.shoppingList?.length) return;
    if (groceryCoachCatalogEnabled && result.shoppingList.some(s =>
      pickedBrands.get(s.item.toLowerCase())?.catalogProduct && recipeShoppingQuantity(s.quantity) === null
    )) {
      toast({ title: t("Recipe quantity needs review"), description: t("A selected product has an unspecified recipe amount. Clear that shopping choice before adding the list; no package quantity has been invented.") });
      return;
    }
    if ([...result.shoppingList, ...(result.ownedIngredients ?? [])].some(s => !classifyShoppingAmount(s.quantity))) {
      toast({ title: t("Recipe quantity needs review"), description: t("Review ingredient names and quantities before adding to Shopping.") });
      return;
    }
    const mealName = result.meal?.name || "Grocery Coach";
    // Build list — wherever the user picked a brand, substitute it for the generic.
    const toItems = (arr: Array<{ item: string; quantity: string; unit: string }>): UniversalIngredient[] =>
      arr.map((s) => ({
        name: resolveItemName(s.item, pickedBrands),
        quantity: groceryCoachCatalogEnabled && pickedBrands.get(s.item.toLowerCase())?.catalogProduct
          ? recipeShoppingQuantity(s.quantity)! : classifyShoppingAmount(s.quantity)!.quantity,
        ...(classifyShoppingAmount(s.quantity)!.reviewText !== undefined
          ? { quantityReview: classifyShoppingAmount(s.quantity)!.reviewText } : {}),
        unit: s.unit || "",
        sourceMeals: [mealName],
        ...(groceryCoachCatalogEnabled && pickedBrands.get(s.item.toLowerCase())?.catalogProduct ? {
          notes: `For ${s.item}: ${s.quantity} ${s.unit}; ${result.servingCount || result.meal?.servings || 1} servings. Catalog shopping choice only; check current label. ${pickedBrands.get(s.item.toLowerCase())!.catalogProduct!.source} record ${pickedBrands.get(s.item.toLowerCase())!.catalogProduct!.sourceRecordId}; UPC ${pickedBrands.get(s.item.toLowerCase())!.catalogProduct!.barcode || "unavailable"}. ${pickedBrands.get(s.item.toLowerCase())!.catalogProduct!.verificationMessage} Finished meal not medically revalidated.`,
          ...(shoppingMetadataEnabled ? {
            name: s.item,
            ingredientMetadata: groceryCoachSelectedProductMetadata(
              s, pickedBrands.get(s.item.toLowerCase())!.catalogProduct!,
              { id: mealCard?.id, name: mealName },
            ),
          } : {}),
        } : {}),
      }));
    let allItems: UniversalIngredient[];
    try {
      allItems = [
        ...toItems(result.shoppingList),
        ...toItems(result.ownedIngredients ?? []),
      ];
    } catch (error) {
      if (!shoppingMetadataEnabled) throw error;
      toast({ title: t("Shopping choice needs review"), description: t("The chosen product information couldn't be preserved. Nothing was added; refresh the choice before trying again.") });
      return;
    }
    addItems(allItems);
    setAddedToList(true);
    const reviewCount = allItems.filter(item => item.quantityReview !== undefined).length;
    const pickedCount = pickedBrands.size;
    const desc = pickedCount > 0
      ? t("{{count}} items added — {{brands}} with your brand selection.", { count: allItems.length, brands: pickedCount })
      : t("{{count}} items added.", { count: allItems.length });
    toast({ title: t("Added to shopping list!"), description: reviewCount
      ? `${desc} ${t("{{count}} need an amount. Review them on your list.", { count: reviewCount })}` : desc });
  }, [result, pickedBrands, addItems, toast, mealCard?.id, t]);

  const finalizeCard = useCallback(async (coachResult: CoachResult) => {
    const gen = sessionGenRef.current; // capture before first await
    const key = JSON.stringify(coachResult);
    if (cardInFlight.current?.key === key && cardInFlight.current.generation === gen) return;
    const sequence = ++cardRequestSequence.current;
    cardInFlight.current = { key, generation: gen, sequence };
    setCardPhase("generating");
    setMealCard(null);
    try {
      const data = await post("/api/grocery-coach/finalize-card", {
        recommendation: coachResult,
      });
      if (sessionGenRef.current !== gen || cardRequestSequence.current !== sequence) return;
      if (data?.status === "ready" && data?.id) {
        if (groceryCoachCatalogEnabled && data.carbohydrateReview && data.carbohydrateBreakdown) {
          setResult(current => current ? {
            ...current,
            macros: { ...current.macros, ...data.carbohydrateBreakdown },
            carbohydrateReview: data.carbohydrateReview,
          } : current);
        }
        setMealCard({
          id: data.id,
          imageUrl: data.imageUrl ?? null,
          destination: data.destination ?? `/saved-meals?mealId=${data.id}`,
          title: data.title ?? coachResult.meal?.name ?? "Your Meal",
        });
        setCardPhase("ready");
      } else {
        setCardPhase("failed");
      }
    } catch {
      if (sessionGenRef.current === gen && cardRequestSequence.current === sequence) {
        setCardPhase("failed");
      }
    } finally {
      if (cardInFlight.current?.sequence === sequence) cardInFlight.current = null;
    }
  }, []);

  const handleGenerateAnother = useCallback(() => {
    sendMessage("Give me a different option");
  }, [sendMessage]);

  // ── Per-ingredient swap ───────────────────────────────────────────────────────
  const handleSwapRequest = useCallback(async (item: ShoppingListItem, customRequest?: string) => {
    const gen = sessionGenRef.current; // capture before first await
    setSwapTarget(item);
    setSwapResult(null);
    setSwapSelected(null);
    setSwapError(null);
    if (customRequest !== undefined) {
      setSwapCustomLoading(true);
    } else {
      setSwapCustom("");
      setSwapLoading(true);
    }
    try {
      const remaining = result?.shoppingList
        .filter((s) => s.item !== item.item)
        .map((s) => s.item) ?? [];
      const data = await post<SwapResult>("/api/grocery-coach/swap-ingredient", {
        ingredientToReplace: item.item,
        itemCategory: item.category,
        mealName: result?.meal?.name,
        mealDescription: result?.meal?.description,
        remainingIngredients: remaining,
        ...(customRequest ? { userRequest: customRequest } : {}),
      });
      if (sessionGenRef.current !== gen) return; // identity changed — discard
      setSwapResult(data);
      setSwapSelected(data.coachSuggestion);
    } catch (err: any) {
      if (sessionGenRef.current !== gen) return;
      setSwapError(err?.message || "Could not get suggestions. Please try again.");
    } finally {
      if (sessionGenRef.current === gen) {
        setSwapLoading(false);
        setSwapCustomLoading(false);
      }
    }
  }, [result]);

  const handleConfirmSwap = useCallback(() => {
    if (!swapTarget || !swapSelected) return;
    const changed = (prev: CoachResult | null): CoachResult | null => {
      if (!prev) return prev;
      return {
        ...prev,
        shoppingList: applySwapToShoppingList(prev.shoppingList, swapTarget, swapSelected),
        ...(groceryCoachCatalogEnabled ? { carbohydrateReview: {
          version: 1 as const, status: "unresolved" as const, reason: "ingredients_changed",
        } } : {}),
      };
    };
    if (groceryCoachCatalogEnabled && result) {
      const updated = changed(result)!;
      setResult(updated);
      finalizeCard(updated);
    } else setResult(changed);
    setResultOwnerKey(SESSION_KEY); // result still belongs to this user's session
    // Clear any brand pick for the swapped-out ingredient so the summary bar
    // count stays accurate and hides when no active picks remain.
    setPickedBrands((prev) => applySwapToPickedBrands(prev, swapTarget.item));
    const replaced = swapTarget.item;
    const chosen = swapSelected.item;
    setSwapTarget(null);
    setSwapResult(null);
    setSwapSelected(null);
    setSwapCustom("");
    toast({ title: t("Ingredient replaced!"), description: `${replaced} → ${chosen}` });
  }, [swapTarget, swapSelected, toast, result, finalizeCard, t]);

  const handleSubmit = useCallback(() => {
    sendMessage(input);
  }, [input, sendMessage]);

  const groupedList = result ? groupByCategory(result.shoppingList || []) : {};
  const sortedCategories = MACRO_CATEGORY_ORDER.filter((c) => groupedList[c]);
  const otherCategories = Object.keys(groupedList).filter((c) => !MACRO_CATEGORY_ORDER.includes(c));

  const hasAdvice = productAdvice && productAdvice.advice.length > 0;
  const avoidList = productAdvice?.advice.flatMap((a) => a.avoid) ?? [];

  const portal = open ? createPortal(
    <>
      {/* Backdrop */}
      <div
        style={{ position: "fixed", inset: 0, zIndex: 9998, background: "rgba(0,0,0,0.7)" }}
        onClick={() => onOpenChange(false)}
      />

      {/* Panel — backdrop is full-viewport; panel is centered to the app's 896px column */}
      <div
        className="grocery-coach-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("Grocery Store Coach")}
        data-testid="grocery-coach-sheet"
        data-compact-viewport={!!viewport && viewport.height < 480}
        style={{
          ...({ "--coach-viewport-height": viewport ? `${viewport.height}px` : "100dvh",
            "--coach-viewport-top": viewport ? `${viewport.top}px` : "0px" } as React.CSSProperties),
          position: "fixed",
          bottom: 0,
          left: "50%",
          transform: "translateX(-50%)",
          width: "100%",
          maxWidth: 896,
          minWidth: 0,
          boxSizing: "border-box",
          overflow: "hidden",
          zIndex: 9999,
          maxHeight: "92dvh",
          display: "flex",
          flexDirection: "column",
          background: "linear-gradient(to bottom, #0d0d0d, #111111)",
          borderTop: "1px solid rgba(249,115,22,0.3)",
          borderLeft: "1px solid rgba(249,115,22,0.3)",
          borderRight: "1px solid rgba(249,115,22,0.3)",
          borderRadius: "16px 16px 0 0",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Header ── */}
        <div className="grocery-coach-header" style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 16px 12px", borderBottom: "1px solid rgba(255,255,255,0.08)", flexShrink: 0 }}>
          <div style={{ padding: 8, borderRadius: 12, background: "rgba(234,88,12,0.2)", border: "1px solid rgba(249,115,22,0.3)" }}>
            <ChefHat style={{ width: 20, height: 20, color: "#fb923c" }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: "white", fontWeight: 700, fontSize: 15, lineHeight: 1.2 }}>{t("Grocery Store Coach")}</div>
            <div className="grocery-coach-subtitle" style={{ color: "rgba(255,255,255,0.5)", fontSize: 12 }}>{t("Decide what to make. Know what to buy.")}</div>
          </div>
          {((mode === "meal" && result) ||
            (mode === "product" && productPhase === "result" && productSearch)) && (
            <button
              onClick={mode === "product" ? handleCompareAnother : handleNewSession}
              title={t("Start a new session")}
              style={{ padding: "5px 10px", borderRadius: 8, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.45)", fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
            >
              {t("New")}
            </button>
          )}
          <button
            onClick={() => onOpenChange(false)}
            aria-label={t("Close")}
            style={{ padding: 8, borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        {/* ── Scrollable body ── */}
        <div className="grocery-coach-body" data-testid="grocery-coach-body" style={{ flex: 1, minWidth: 0, overflowY: "auto", overflowX: "hidden", overflowWrap: "anywhere", overscrollBehavior: "contain", minHeight: 0 }}>
          <div className="grocery-coach-help flex justify-end px-4 pt-4">
            <HowThisWorksLink featureKey="groceryStoreCoach" labelKey="tutorialControl.howItWorks" />
          </div>

          {/* ── Mode tabs: Build a Meal | Find a Product ── */}
          {/* Always visible so users can switch modes from any state —
              meal state is preserved when toggling (sections are gated on `mode`). */}
          {(
            <div className="grocery-coach-modes" style={{ display: "flex", gap: 8, padding: "14px 16px 0" }}>
              {([
                { key: "meal" as CoachMode, label: t("findProduct.tabBuildMeal"), Icon: ChefHat },
                { key: "product" as CoachMode, label: t("findProduct.tabFindProduct"), Icon: PackageSearch },
              ]).map(({ key, label, Icon }) => (
                <button
                  key={key}
                  onClick={() => setMode(key)}
                  data-testid={`tab-${key === "meal" ? "build-meal" : "find-product"}`}
                  style={{
                    flex: 1, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                    padding: "11px 0", borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: "pointer",
                    background: mode === key ? "rgba(234,88,12,0.2)" : "rgba(255,255,255,0.04)",
                    border: mode === key ? "1px solid rgba(249,115,22,0.5)" : "1px solid rgba(255,255,255,0.1)",
                    color: mode === key ? "#fb923c" : "rgba(255,255,255,0.5)",
                  }}
                >
                  <Icon style={{ width: 15, height: 15 }} />
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* ── FIND A PRODUCT mode ── */}
          {mode === "product" && (
            <div style={{ padding: productPhase === "idle" ? 0 : 16, display: "flex", flexDirection: "column", gap: 16 }}>

              {productPhase === "loading" && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "56px 0", color: "rgba(255,255,255,0.6)" }}>
                  <Loader2 style={{ width: 28, height: 28, color: "#fb923c", animation: "spin 1s linear infinite" }} />
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{t("findProduct.searching")}</span>
                </div>
              )}

              {productPhase === "result" && productSearch && (
                <>
                  <div style={{ color: "#fb923c", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                    {t("findProduct.resultsFor", { query: productSearch.query })}
                  </div>

                  {productSearch.analysis && (
                    <IngredientIntelligenceSheet
                      embedded
                      open
                      result={productSearch.analysis}
                      hideCategoryAssessment
                      observationsInDetails
                      saveSource="grocery-coach"
                      onClose={handleCompareAnother}
                      onAddProduct={(name, catalogProduct) => catalogProduct
                        ? handleCatalogAddToList(catalogProduct, false)
                        : handleProductAddToList(name, productSearch.query, false)}
                    />
                  )}

                  {/* Protocol badges */}
                  {productSearch.advice.profileUsed.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {productSearch.advice.profileUsed.map((p) => (
                        <span key={p} style={{ padding: "3px 10px", borderRadius: 999, background: "rgba(234,88,12,0.15)", border: "1px solid rgba(249,115,22,0.25)", color: "#fb923c", fontSize: 11, fontWeight: 600 }}>
                          {p}
                        </span>
                      ))}
                    </div>
                  )}

                  {productSearch.advice.catalogMatches && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ padding: "11px 13px", borderRadius: 10, background: "rgba(251,146,60,0.1)", border: "1px solid rgba(251,146,60,0.28)", color: "#fdba74", fontSize: 12, lineHeight: 1.5 }}>
                        {productSearch.advice.catalogNotice || "Product decisions use sourced catalog evidence; verify important package details before choosing."}
                      </div>
                      {!!productSearch.advice.excludedReasons?.length && (
                        <div style={{ color: "#fca5a5", fontSize: 12, lineHeight: 1.5 }}>
                          {productSearch.advice.excludedReasons.length} product(s) excluded for a known conflict: {productSearch.advice.excludedReasons.join(" ")}
                        </div>
                      )}
                      {productSearch.advice.catalogMatches.map((product) => (
                        <div key={product.productKey} data-testid="catalog-product-match"
                          style={{ padding: "12px 14px", borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.12)" }}>
                          <div style={{ color: "white", fontWeight: 700, fontSize: 14 }}>{product.brand} · {product.name}</div>
                          <ProductDietaryGuidance guidance={product.dietaryGuidance} productKey={product.productKey} />
                          <ProductNutrientSummary statements={product.nutrition?.map(fact => fact.statement)} observations={product.nutritionalObservations} benefits={product.nutritionalBenefits} productKey={product.productKey} />
                           <div style={{ color: catalogAssessmentPresentation(product).matched ? "#d1d5db" : "#fb923c", fontSize: 11, fontWeight: 700, marginTop: 5 }}>
                             {t(catalogAssessmentPresentation(product).label)}
                          </div>
                          <details className="mt-2 rounded-lg border border-white/10 p-2">
                          <summary className="cursor-pointer text-xs font-medium text-orange-300">{t("Product Details")}</summary>
                          <CatalogClassificationAttribution />
                          <ProductNutritionalBenefitDetails benefits={product.nutritionalBenefits} productKey={product.productKey} />
                          <div style={{ color: "white", fontSize: 12, marginTop: 7, lineHeight: 1.45 }}>
                            {product.ingredients ? <>{t("Catalog ingredients:")} {product.ingredients}</> : t("Ingredient declaration unavailable.")}
                          </div>
                          {product.nutrition?.length ? (
                            <div style={{ color: "white", fontSize: 11, marginTop: 7, lineHeight: 1.45 }}>
                              {t("Source nutrition:")} {product.nutrition.map((fact) => fact.statement).join(" · ")}
                            </div>
                          ) : null}
                          {product.allergenInformation?.length ? (
                            <div style={{ color: "white", fontSize: 11, marginTop: 7, lineHeight: 1.45 }}>
                              {t("Catalog allergen declarations:")} {product.allergenInformation.map((fact) =>
                                `${fact.statement.replace(/\ben:/g, "")} (${fact.source === "open_food_facts" ? "Open Food Facts" : "USDA"})`
                              ).join(" · ")}
                            </div>
                          ) : null}
                          {product.profileInsight && (
                            <div style={{ color: "white", fontSize: 12, marginTop: 8, lineHeight: 1.45 }}>
                               {catalogAssessmentPresentation(product).matched ? t("Why this pick: ") : t("Why compare this choice: ")}
                              {t(product.profileInsight)}
                            </div>
                          )}
                          {product.research?.length ? (
                            <div style={{ color: "white", fontSize: 11, marginTop: 7 }}>
                              {t("Sources checked:")} {product.research.map((step) =>
                                `${step.source === "usda_branded" ? "USDA" : "Open Food Facts"} ${step.phase?.replace("_", " ") ?? "lookup"}: ${step.result.replace("_", " ")}`
                              ).join(" · ")}
                            </div>
                          ) : null}
                          <div style={{ color: "white", fontSize: 11, marginTop: 7, lineHeight: 1.5 }}>
                            {product.serving ? t("Serving: {{serving}} · ", { serving: product.serving }) : ""}
                            {product.barcode ? `GTIN/UPC: ${product.barcode} · ` : ""}
                            {product.source} #{product.sourceRecordId}
                            {product.catalogDate ? t(" · Source identity date (not formulation date): {{date}}", { date: product.catalogDate }) : ""}
                          </div>
                          </details>
                          <div style={{ color: "#fdba74", fontSize: 11, marginTop: 8, lineHeight: 1.4 }}>{t(product.verificationMessage)}</div>
                          <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <PillButton
                              active={savedProductKeys.has(catalogSavedKey(product))}
                              variant="amber"
                              onClick={() => handleCatalogSave(product)}
                              disabled={savedProductKeys.has(catalogSavedKey(product)) || !!savingKey}
                            >
                              {savedProductKeys.has(catalogSavedKey(product))
                                ? t("findProduct.saved")
                                : savingKey === catalogSavedKey(product)
                                  ? t("findProduct.saving") : t("Save to Groceries")}
                            </PillButton>
                            <PillButton
                              active={productAddedKeys.has(`catalog:${product.productKey}`)}
                              variant="amber"
                              onClick={() => handleCatalogAddToList(product)}
                              disabled={productAddedKeys.has(`catalog:${product.productKey}`)}
                            >
                              {productAddedKeys.has(`catalog:${product.productKey}`)
                                ? t("findProduct.added") : t("findProduct.addToList")}
                            </PillButton>
                          </div>
                          <div>
                             {product.recommendationStatus === "review" && (
                              <div style={{ color: "#fdba74", fontSize: 11, marginTop: 5 }}>
                                Adding to your list does not resolve the product or current-label checks above.
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {productSearch.advice.advice.map((a) => (
                    <div key={a.ingredient} style={{ display: "flex", flexDirection: "column", gap: 10 }}>

                      {/* Your usual pick — pinned above alternatives */}
                      {a.usualPick && (
                        <div>
                          <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                            ★ {t("findProduct.usualPick")}
                          </div>
                          <div
                            data-testid="card-usual-pick"
                            style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", borderRadius: 12, background: "rgba(249,115,22,0.1)", border: "1px solid rgba(249,115,22,0.4)" }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ color: "white", fontWeight: 700, fontSize: 14, marginBottom: 3 }}>{a.usualPick.brand}</div>
                              <div style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, lineHeight: 1.4 }}>{a.usualPick.reason}</div>
                            </div>
                            <PillButton
                              variant="amber"
                              active={productAddedKeys.has(computeClientProductKey(a.usualPick.brand, a.ingredient))}
                              onClick={() => handleProductAddToList(a.usualPick!.brand, a.ingredient)}
                              style={{ flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }}
                            >
                              {productAddedKeys.has(computeClientProductKey(a.usualPick.brand, a.ingredient))
                                ? t("findProduct.added")
                                : t("findProduct.addToList")}
                            </PillButton>
                          </div>
                        </div>
                      )}

                      {/* Ranked alternatives */}
                      <div>
                        {a.usualPick && (
                          <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                            {t("findProduct.alternatives")}
                          </div>
                        )}
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {a.recommended.map((brand) => {
                            const pKey = computeClientProductKey(brand.brand, a.ingredient);
                            const isSaved = savedProductKeys.has(pKey);
                            const isSaving = savingKey === pKey;
                            const isAdded = productAddedKeys.has(pKey);
                            return (
                              <div
                                key={brand.brand}
                                style={{
                                  display: "flex", alignItems: "flex-start", gap: 10,
                                  padding: "10px 12px", borderRadius: 10,
                                  background: !brand.catalogProduct && brand.rank === 1 ? "rgba(16,185,129,0.08)" : "rgba(255,255,255,0.04)",
                                  border: !brand.catalogProduct && brand.rank === 1 ? "1px solid rgba(16,185,129,0.2)" : "1px solid rgba(255,255,255,0.07)",
                                }}
                              >
                                <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0, marginTop: 1 }}>
                                  {brand.catalogProduct ? "•" : RANK_MEDAL[brand.rank] ?? "•"}
                                </span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3, flexWrap: "wrap" }}>
                                    <div>
                                      <span style={{ color: "white", fontWeight: 600, fontSize: 14 }}>{brand.brand}</span>
                                      <ProductDietaryGuidance guidance={brand.catalogProduct?.dietaryGuidance} productKey={brand.catalogProduct?.productKey} />
                                    </div>
                                    <BrandAssessmentBadge brand={brand} />
                                  </div>
                                  {brand.catalogProduct
                                    ? <ProductRecommendationExplanation whyBetter={[
                                      ...(brand.catalogProduct.ingredients ? [`Catalog ingredient declaration (${brand.catalogProduct.source}): ${brand.catalogProduct.ingredients}`] : []),
                                      ...(brand.catalogProduct.nutrition ?? []).map(f => `Catalog nutrition (${brand.catalogProduct!.source}): ${f.statement}`),
                                    ]} targetCriteria="" nutritionalBenefits={brand.catalogProduct.nutritionalBenefits} nutritionalObservations={brand.catalogProduct.nutritionalObservations} productKey={brand.catalogProduct.productKey} />
                                    : <div style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, lineHeight: 1.4, marginBottom: 8 }}>
                                      {brand.reason}
                                    </div>}
                                  {brand.wholeFoodNote && (
                                    <div style={{ color: "rgba(251,191,36,0.8)", fontSize: 11, lineHeight: 1.4, marginBottom: 6 }}>
                                      {brand.wholeFoodNote}
                                    </div>
                                  )}
                                  {brand.verificationMessage && (
                                    <div style={{ color: "rgba(255,255,255,0.42)", fontSize: 11, lineHeight: 1.4, marginBottom: 8 }}>
                                      {t(brand.verificationMessage)}
                                    </div>
                                  )}
                                  <div style={{ display: "flex", gap: 6 }}>
                                    <PillButton
                                      active={isSaved}
                                      variant="amber"
                                      onClick={() => handleSaveGrocery(a.ingredient, a.category, brand)}
                                      disabled={isSaved || isSaving}
                                    >
                                      {isSaved ? t("findProduct.saved") : isSaving ? t("findProduct.saving") : t("findProduct.save")}
                                    </PillButton>
                                    <PillButton
                                      active={isAdded}
                                      variant="amber"
                                      onClick={() => handleProductAddToList(brand.brand, a.ingredient)}
                                      disabled={isAdded}
                                    >
                                      {isAdded ? t("findProduct.added") : t("findProduct.addToList")}
                                    </PillButton>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Avoid */}
                      {a.avoid.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {a.avoid.map((av) => (
                            <div key={av.brand} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 12px", borderRadius: 10, background: "rgba(239,68,68,0.07)", border: "1px solid rgba(239,68,68,0.18)" }}>
                              <XCircle style={{ width: 15, height: 15, color: "#ef4444", flexShrink: 0, marginTop: 1 }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 600, fontSize: 13 }}>{av.brand}</span>
                                <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 12 }}> — {av.reason}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}


                </>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">

            {/* ── IDLE ── */}
            {mode === "meal" && phase === "idle" && (
              <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                style={{ padding: 16, display: "flex", flexDirection: "column", gap: 20, paddingBottom: 16 }}
              >
                <div>
                  <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                    {t("How many people?")}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                    <button
                      onClick={() => setServingCount((n) => Math.max(1, n - 1))}
                      disabled={servingCount <= 1}
                      style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", display: "flex", alignItems: "center", justifyContent: "center", opacity: servingCount <= 1 ? 0.3 : 1, cursor: servingCount <= 1 ? "not-allowed" : "pointer" }}
                    >
                      <Minus style={{ width: 14, height: 14 }} />
                    </button>
                    <div style={{ flex: 1, textAlign: "center" }}>
                      <div style={{ color: "white", fontWeight: 700, fontSize: 28 }}>{servingCount}</div>
                      <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, marginTop: 2 }}>
                        {servingCount === 1 ? t("Just me") : servingCount === 2 ? t("2 people") : t("{{count}} people", { count: servingCount })}
                      </div>
                    </div>
                    <button
                      onClick={() => setServingCount((n) => Math.min(12, n + 1))}
                      disabled={servingCount >= 12}
                      style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", display: "flex", alignItems: "center", justifyContent: "center", opacity: servingCount >= 12 ? 0.3 : 1, cursor: servingCount >= 12 ? "not-allowed" : "pointer" }}
                    >
                      <Plus style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        onClick={() => setServingCount(n)}
                        style={{
                          flex: 1, padding: "8px 0", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
                          background: servingCount === n ? "#ea580c" : "rgba(255,255,255,0.05)",
                          color: servingCount === n ? "white" : "rgba(255,255,255,0.5)",
                          border: servingCount === n ? "1px solid #f97316" : "1px solid rgba(255,255,255,0.1)",
                        }}
                      >
                        {n === 1 ? t("Me") : n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                    {t("Quick start")}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {QUICK_STARTS.map((chip, index) => (
                      <button
                        key={chip}
                        onClick={() => sendMessage(chip)}
                        style={{ padding: "8px 12px", borderRadius: 999, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontSize: 13, cursor: "pointer" }}
                      >
                        {quickStartLabels[index]}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── LOADING ── */}
            {mode === "meal" && phase === "loading" && (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "80px 16px", gap: 20 }}
              >
                <div style={{ position: "relative" }}>
                  <div style={{ width: 64, height: 64, borderRadius: "50%", background: "rgba(234,88,12,0.2)", border: "2px solid rgba(249,115,22,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <ChefHat style={{ width: 28, height: 28, color: "#fb923c" }} />
                  </div>
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                    style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid transparent", borderTopColor: "#f97316" }}
                  />
                </div>
                <motion.div key={loadingMsg} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
                  style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, textAlign: "center", fontWeight: 500 }}
                >
                  {loadingLabels[loadingMsg] || loadingMsg}
                </motion.div>
              </motion.div>
            )}

            {/* ── RESULT ── */}
            {mode === "meal" && phase === "result" && result && (
              <motion.div key="result" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                style={{ padding: 16, display: "flex", flexDirection: "column", gap: 16, paddingBottom: 16 }}
              >
                {/* Meal card */}
                <div style={{ borderRadius: 12, background: "rgba(234,88,12,0.12)", border: "1px solid rgba(249,115,22,0.3)", padding: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <div style={{ color: "#fb923c", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                      {t("Tonight's Recommendation")}
                    </div>
                    {cardPhase === "ready" && (
                      <div style={{ display: "flex", alignItems: "center", gap: 5, background: "rgba(5,150,105,0.18)", border: "1px solid rgba(52,211,153,0.35)", borderRadius: 999, padding: "3px 9px" }}>
                        <BookmarkCheck style={{ width: 12, height: 12, color: "#34d399", flexShrink: 0 }} />
                        <span style={{ color: "#34d399", fontSize: 11, fontWeight: 600 }}>{t("Saved to Favorites")}</span>
                      </div>
                    )}
                  </div>
                  <div style={{ color: "white", fontWeight: 700, fontSize: 20, lineHeight: 1.2, marginBottom: 8 }}>
                    {result.meal?.name || t("Your Personalized Meal")}
                  </div>
                  <div style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, lineHeight: 1.5, marginBottom: 12 }}>
                    {result.meal?.description}
                  </div>
                  <div style={{ display: "flex", gap: 16, marginBottom: 12 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, color: "rgba(255,255,255,0.5)", fontSize: 13 }}>
                      <Clock style={{ width: 14, height: 14, flexShrink: 0 }} />
                      {result.meal?.prepTime || t("~30 min")}
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, color: "rgba(255,255,255,0.5)", fontSize: 13 }}>
                      <Users style={{ width: 14, height: 14, flexShrink: 0 }} />
                      {result.servingCount || result.meal?.servings || 1}{" "}
                      {(result.servingCount || result.meal?.servings || 1) === 1 ? t("serving") : t("servings")}
                    </span>
                  </div>
                  {/* Undo refinement row */}
                  {preRefinedResult && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", borderRadius: 8, background: "rgba(139,92,246,0.12)", border: "1px solid rgba(139,92,246,0.3)", marginBottom: 10 }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 6, color: "#a78bfa", fontSize: 12, fontWeight: 600 }}>
                        <Wand2 style={{ width: 12, height: 12 }} />
                        {t("Showing refined version")}
                      </span>
                      <button
                        onClick={() => { setResult(preRefinedResult); setResultOwnerKey(SESSION_KEY); setPreRefinedResult(null); }}
                        style={{ display: "flex", alignItems: "center", gap: 5, color: "#a78bfa", fontSize: 12, fontWeight: 600, background: "none", border: "none", cursor: "pointer" }}
                      >
                        <RotateCcw style={{ width: 11, height: 11 }} />
                        {t("Restore original")}
                      </button>
                    </div>
                  )}
                </div>

                {/* ── Card generation status ── */}
                {cardPhase === "generating" && (
                  <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", padding: "14px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                    <Loader2 style={{ width: 16, height: 16, color: "#fb923c", flexShrink: 0, animation: "spin 1s linear infinite" }} />
                    <span style={{ color: "rgba(255,255,255,0.6)", fontSize: 14 }}>{t("Creating your personalized recipe card…")}</span>
                  </div>
                )}

                {cardPhase === "ready" && mealCard && (
                  <div style={{ borderRadius: 12, background: "rgba(5,150,105,0.1)", border: "1px solid rgba(52,211,153,0.3)", padding: 16 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                      <CheckCircle2 style={{ width: 18, height: 18, color: "#34d399", flexShrink: 0 }} />
                      <span style={{ color: "#34d399", fontWeight: 700, fontSize: 15 }}>{t("Recipe Ready")}</span>
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.7)", fontSize: 13, lineHeight: 1.55, marginBottom: 14 }}>
                      {t("Your Grocery Coach created a complete meal card and saved it to")} <span style={{ color: "white", fontWeight: 600 }}>{t("Favorites")}</span>{t(". It includes the recipe, cooking instructions, nutrition details, and your full shopping list.")}
                    </div>
                    <button
                      onClick={() => { onOpenChange(false); setLocation(mealCard.destination); }}
                      style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "13px 0", borderRadius: 10, background: "rgba(52,211,153,0.2)", border: "1px solid rgba(52,211,153,0.4)", color: "#34d399", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
                    >
                      <BookmarkCheck style={{ width: 16, height: 16, flexShrink: 0 }} />
                      {t("View Meal Card")}
                    </button>
                  </div>
                )}

                {(cardPhase === "failed" || cardPhase === "idle") && result && (
                  <div style={{ borderRadius: 12, background: "rgba(239,68,68,0.07)", border: "1px solid rgba(239,68,68,0.2)", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <AlertTriangle style={{ width: 16, height: 16, color: "#f87171", flexShrink: 0, marginTop: 1 }} />
                      <span style={{ color: "rgba(255,255,255,0.65)", fontSize: 13, lineHeight: 1.45 }}>
                        {t("Your recommendation is ready. Recover its saved meal card or finish creating it. An existing Favorite will be reused, not duplicated.")}
                      </span>
                    </div>
                    <button
                      onClick={() => { setCardPhase("generating"); finalizeCard(result); }}
                      style={{ width: "100%", padding: "12px 14px", borderRadius: 8, background: "rgba(249,115,22,0.18)", border: "1px solid rgba(249,115,22,0.4)", color: "#fb923c", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
                    >
                      {t("Create or Recover Meal Card")}
                    </button>
                  </div>
                )}

                {/* Refinement remains secondary to creating/recovering the card. */}
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    onClick={() => setRefineOpen(true)}
                    style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, background: "transparent", border: "1px solid rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.65)", fontSize: 12, cursor: "pointer" }}
                  >
                    <Wand2 style={{ width: 12, height: 12 }} />
                    {t("Refine Meal")}
                  </button>
                </div>

                {/* Macros */}
                {result.macros && (
                  <GroceryCoachMacroTiles macros={mealMacroSnapshot(result)} servings={resolveRecipeYield(result)} perServingConfirmed={resolveNutritionBasis(result) === "per-serving" || (resolveNutritionBasis(result) === "recipe-total" && (resolveRecipeYield(result) ?? 0) >= 1)}
                    showReview={groceryCoachCatalogEnabled} review={result.carbohydrateReview}
                    ingredients={[...(result.ownedIngredients ?? []), ...(result.shoppingList ?? [])]} />
                )}

                {/* Why This Fits You */}
                {result.reasoning?.length > 0 && (
                  <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", padding: 16 }}>
                    <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>
                      {t("Why This Fits You")}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {result.reasoning.map((r, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 14, color: "rgba(255,255,255,0.8)" }}>
                          <CheckCircle2 style={{ width: 16, height: 16, color: "#fb923c", flexShrink: 0, marginTop: 1 }} />
                          <span style={{ lineHeight: 1.4 }}>{r}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Shopping list */}
                {result.shoppingList?.length > 0 && (
                  <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", overflow: "hidden" }}>
                    <button
                      onClick={() => setListExpanded((v) => !v)}
                      style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <ShoppingCart style={{ width: 16, height: 16, color: "#fb923c" }} />
                        <span style={{ color: "white", fontWeight: 600, fontSize: 14 }}>{t("Shopping List")}</span>
                        <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>({result.shoppingList.length} {t("items)")}</span>
                      </div>
                      {listExpanded
                        ? <ChevronUp style={{ width: 16, height: 16, color: "rgba(255,255,255,0.4)" }} />
                        : <ChevronDown style={{ width: 16, height: 16, color: "rgba(255,255,255,0.4)" }} />
                      }
                    </button>

                    <AnimatePresence initial={false}>
                      {listExpanded && (
                        <motion.div
                          initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }}
                          transition={{ duration: 0.2 }}
                          style={{ overflow: "hidden" }}
                        >
                          <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 16 }}>
                            {[...sortedCategories, ...otherCategories].map((cat) => (
                              <div key={cat}>
                                <div style={{ color: "rgba(251,146,60,0.7)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                                  {categoryLabels[cat] || cat}
                                </div>
                                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                                  {groupedList[cat].map((s, i) => (
                                    <div key={`${SESSION_KEY}:${JSON.stringify(result)}:${i}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 14, padding: "2px 0" }}>
                                      <span style={{ color: "rgba(255,255,255,0.85)", lineHeight: 1.3, flex: 1, minWidth: 0 }}>{s.item}</span>
                                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                                        <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 12 }}><MeasurementQuantity amount={s.quantity} unit={s.unit} /></span>
                                        <button
                                          onClick={() => handleSwapRequest(s)}
                                          title={t("Replace {{item}}", { item: s.item })}
                                          style={{
                                            display: "flex", alignItems: "center", gap: 4,
                                            padding: "3px 8px", borderRadius: 999,
                                            border: "1px solid rgba(255,255,255,0.12)",
                                            background: "rgba(255,255,255,0.05)",
                                            color: "rgba(255,255,255,0.4)",
                                            fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                                          }}
                                        >
                                          <ArrowLeftRight style={{ width: 10, height: 10 }} />
                                          {t("Replace")}
                                        </button>
                                      </div>
                                      {packagedProductEligibility(s.item).eligible && (
                                        <MealIngredientBrands
                                          ingredient={s}
                                          servings={result.servingCount || result.meal?.servings || 1}
                                          selectedLabel={pickedBrands.get(s.item.toLowerCase())?.brand}
                                          onAddProduct={(name, analysis, catalogProduct) => {
                                            const quantity = recipeShoppingQuantity(s.quantity);
                                            if (quantity === null) {
                                              throw new Error("Review the recipe amount before adding this product.");
                                            }
                                            addItems([{
                                              name: s.item, quantity, unit: s.unit || "",
                                              sourceMeals: [result.meal?.name || "Grocery Coach"],
                                              notes: `Shopping suggestion: ${name}. For ${s.item}: ${s.quantity} ${s.unit}; ${result.servingCount || result.meal?.servings || 1} servings. Check the current label; not allergy or medical safety clearance. Finished meal not medically revalidated.`,
                                              ingredientMetadata: groceryCoachSelectedProductMetadata(
                                                s, catalogProduct ?? { name, byNameAnalysis: analysis },
                                                { id: mealCard?.id, name: result.meal?.name || "Grocery Coach" },
                                              ),
                                            }]);
                                          }}
                                          onSelect={() => setPickedBrands(prev => {
                                            const next = new Map(prev);
                                            next.delete(s.item.toLowerCase());
                                            return next;
                                          })}
                                        />
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* ── Owned / Already-have ingredients ── */}
                {/* Only rendered when the user explicitly told the coach they already own
                    these items. The prompt instructs the AI never to assume ownership — so
                    this section should only appear when the user said e.g. "I have salmon
                    at home already". If no owned items were mentioned, this block is hidden. */}
                {result.ownedIngredients?.length > 0 && (
                  <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", overflow: "hidden" }}>
                    <div style={{ padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <CheckCircle2 style={{ width: 15, height: 15, color: "rgba(255,255,255,0.35)", flexShrink: 0 }} />
                        <span style={{ color: "rgba(255,255,255,0.5)", fontWeight: 600, fontSize: 13 }}>
                          {t("You mentioned having")}
                        </span>
                        <span style={{ color: "rgba(255,255,255,0.3)", fontSize: 12 }}>({result.ownedIngredients.length} {result.ownedIngredients.length === 1 ? t("item") : t("items")})</span>
                      </div>
                      <p style={{ margin: "4px 0 0 23px", color: "rgba(255,255,255,0.28)", fontSize: 11, lineHeight: 1.4 }}>
                        {t("These are ingredients you told the coach you already have at home — they won't be added to your shopping list.")}
                      </p>
                    </div>
                    <div style={{ padding: "10px 16px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
                      {result.ownedIngredients.map((o, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                          <span style={{ color: "rgba(255,255,255,0.55)", lineHeight: 1.3 }}>{o.item}</span>
                          <span style={{ color: "rgba(255,255,255,0.3)", fontSize: 12, flexShrink: 0 }}><MeasurementQuantity amount={o.quantity} unit={o.unit} /></span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── Product Advisor / Smart Cart ── */}
                {(advisorLoading || hasAdvice) && (
                  <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(249,115,22,0.2)", overflow: "hidden" }}>

                    {/* Header row */}
                    {(() => {
                      const hasSavedInCart = hasAdvice && productAdvice!.advice.some((a) =>
                        a.recommended.some((b) => savedProductKeys.has(computeClientProductKey(b.brand, a.ingredient)))
                      );
                      return (
                        <div style={{ display: "flex", alignItems: "center" }}>
                          <button
                            onClick={() => setCartExpanded((v) => !v)}
                            style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <Sparkles style={{ width: 16, height: 16, color: "#fb923c" }} />
                              <span style={{ color: "white", fontWeight: 600, fontSize: 14 }}>{t("Smart Cart")}</span>
                              {advisorLoading && (
                                <div style={{ display: "flex", alignItems: "center", gap: 6, color: "rgba(255,255,255,0.4)", fontSize: 12 }}>
                                  <Loader2 style={{ width: 12, height: 12, animation: "spin 1s linear infinite" }} />
                                  {t("Finding best brands…")}
                                </div>
                              )}
                              {hasAdvice && !advisorLoading && (
                                <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>
                                  ({productAdvice!.advice.length} {productAdvice!.advice.length === 1 ? t("ingredient") : t("ingredients")})
                                </span>
                              )}
                            </div>
                            {!advisorLoading && (
                              cartExpanded
                                ? <ChevronUp style={{ width: 16, height: 16, color: "rgba(255,255,255,0.4)" }} />
                                : <ChevronDown style={{ width: 16, height: 16, color: "rgba(255,255,255,0.4)" }} />
                            )}
                          </button>
                          {hasSavedInCart && !advisorLoading && (
                            <button
                              onClick={(e) => { e.stopPropagation(); setShowSavedOnly((v) => !v); }}
                              title={showSavedOnly ? t("Show all ingredients") : t("Show saved favorites only")}
                              style={{
                                flexShrink: 0, display: "flex", alignItems: "center", gap: 5,
                                margin: "0 12px 0 0", padding: "5px 10px", borderRadius: 999,
                                border: showSavedOnly ? "1px solid rgba(249,115,22,0.5)" : "1px solid rgba(255,255,255,0.12)",
                                background: showSavedOnly ? "rgba(249,115,22,0.18)" : "rgba(255,255,255,0.05)",
                                color: showSavedOnly ? "#fb923c" : "rgba(255,255,255,0.45)",
                                fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                              }}
                            >
                              <BookmarkCheck style={{ width: 12, height: 12, flexShrink: 0 }} />
                              {t("Saved only")}
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    <AnimatePresence initial={false}>
                      {cartExpanded && hasAdvice && !advisorLoading && (
                        <motion.div
                          initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }}
                          transition={{ duration: 0.25 }}
                          style={{ overflow: "hidden" }}
                        >
                          <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 20 }}>

                            {/* Protocol badges */}
                            {productAdvice!.profileUsed.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {productAdvice!.profileUsed.map((p) => (
                                  <span
                                    key={p}
                                    style={{ padding: "3px 10px", borderRadius: 999, background: "rgba(234,88,12,0.15)", border: "1px solid rgba(249,115,22,0.25)", color: "#fb923c", fontSize: 11, fontWeight: 600 }}
                                  >
                                    {p}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Personalization banner + per-ingredient brand cards */}
                            <SmartCartAdviceBody
                              advice={showSavedOnly
                                ? productAdvice!.advice.filter((a) =>
                                    a.recommended.some((b) => savedProductKeys.has(computeClientProductKey(b.brand, a.ingredient)))
                                  )
                                : productAdvice!.advice
                              }
                              savedProductKeys={savedProductKeys}
                              savingKey={savingKey}
                              onSave={handleSaveGrocery}
                              pickedBrands={pickedBrands}
                              onPick={handlePickBrand}
                            />

                            {/* Summary avoid block */}
                            {avoidList.length === 0 && (
                              <div style={{ color: "rgba(255,255,255,0.35)", fontSize: 12, textAlign: "center", fontStyle: "italic" }}>
                                No common brands flagged for your protocol — the recommendations above are your best picks.
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* ── Protocol warning banner — shown when both scan attempts failed ── */}
                {result.protocolWarning && (
                  <div style={{
                    borderRadius: 12,
                    background: "rgba(234,179,8,0.1)",
                    border: "1px solid rgba(234,179,8,0.4)",
                    padding: 16,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <AlertTriangle style={{ width: 18, height: 18, color: "#facc15", flexShrink: 0, marginTop: 1 }} />
                      <span style={{ color: "#fef08a", fontWeight: 700, fontSize: 14 }}>Health Protocol Notice</span>
                    </div>
                    <p style={{ color: "rgba(254,240,138,0.85)", fontSize: 13, lineHeight: 1.5, margin: 0 }}>
                      {result.protocolWarning}
                    </p>
                    {result.ndeSummary && (
                      <p style={{ color: "rgba(254,240,138,0.55)", fontSize: 12, lineHeight: 1.4, margin: 0, fontStyle: "italic" }}>
                        {result.ndeSummary}
                      </p>
                    )}
                  </div>
                )}

                {/* Action buttons */}
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {/* Add all generic items */}
                  <button
                    onClick={handleAddToList}
                    disabled={addedToList}
                    style={{
                      width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                      padding: "16px 0", borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: addedToList ? "default" : "pointer", border: "none",
                      background: addedToList ? "rgba(5,150,105,0.2)" : "#ea580c",
                      color: addedToList ? "#34d399" : "white",
                    }}
                  >
                    {addedToList ? (
                      <><CheckCircle2 style={{ width: 20, height: 20 }} /> {t("Added to List!")}</>
                    ) : (
                      <><ShoppingCart style={{ width: 20, height: 20 }} /> {t("Add All to Shopping List")}</>
                    )}
                  </button>

                  {/* Picked-brand summary — shown when the user has selected ≥1 brand */}
                  {pickedBrands.size > 0 && (
                    <div data-testid="picked-brands-summary" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 10, background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.2)" }}>
                      <CheckCircle2 style={{ width: 14, height: 14, color: "#34d399", flexShrink: 0 }} />
                      <span style={{ color: "#34d399", fontSize: 12, fontWeight: 600 }}>
                        {t("smartCart.brandsSummary", { count: pickedBrands.size })}
                      </span>
                    </div>
                  )}

                  <button
                    onClick={handleGenerateAnother}
                    style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "14px 0", borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
                  >
                    <RefreshCw style={{ width: 16, height: 16 }} />
                    {t("Try a Different Meal")}
                  </button>
                </div>

                {/* Refine chips */}
                {result.followUpSuggestions?.length > 0 && (
                  <div>
                    <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                      {t("Refine this recommendation")}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {result.followUpSuggestions.map((chip) => (
                        <button
                          key={chip}
                          onClick={() => sendMessage(chip)}
                          style={{ padding: "8px 12px", borderRadius: 999, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.6)", fontSize: 13, cursor: "pointer" }}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}

          </AnimatePresence>
        </div>

        {/* The product composer shares the existing non-scrolling footer boundary.
            Results still belong to the single scrollable body above. */}
        {mode === "product" && productPhase === "idle" && (
          <div className="grocery-coach-product-footer" style={{ flexShrink: 0, minWidth: 0, padding: 16, overflowWrap: "anywhere" }}>
            <label htmlFor="grocery-coach-product-query" style={{ display: "block", color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
              {t("findProduct.inputLabel")}
            </label>
            <div className="grocery-coach-composer flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end" data-testid="product-search-composer">
              <textarea
                className="grocery-coach-product-input"
                id="grocery-coach-product-query"
                rows={3}
                wrap="soft"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleProductSearch(); } }}
                placeholder={t("findProduct.inputPlaceholder")}
                data-testid="input-find-product"
                style={{
                  flex: 1, minWidth: 0, width: "100%", maxWidth: "100%", boxSizing: "border-box",
                  whiteSpace: "pre-wrap", overflowWrap: "anywhere", overflowX: "hidden",
                  padding: "12px 14px", borderRadius: 12,
                  background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)",
                  color: "white", fontSize: 16, outline: "none",
                }}
              />
              <div className="grocery-coach-product-actions flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0" data-testid="product-search-actions">
                <VoiceInputButton value={productQuery} onChange={setProductQuery} mode="replace" label={t("findProduct.voiceStart")} className="min-w-0" />
                <button
                  className="grocery-coach-send flex-1 sm:flex-none"
                  onClick={() => handleProductSearch()}
                  disabled={!productQuery.trim()}
                  aria-label={t("findProduct.tabFindProduct")}
                  data-testid="button-product-search"
                  style={{
                    minHeight: 48, padding: "12px 16px", borderRadius: 12, border: "none",
                    background: productQuery.trim() ? "#ea580c" : "rgba(255,255,255,0.1)",
                    color: productQuery.trim() ? "white" : "rgba(255,255,255,0.3)",
                    cursor: productQuery.trim() ? "pointer" : "not-allowed",
                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  }}
                >
                  <Send style={{ width: 16, height: 16, flexShrink: 0 }} />
                  <span className="grocery-coach-product-label">{t("findProduct.tabFindProduct")}</span>
                </button>
              </div>
            </div>
            {productError && (
              productError === "No additional product options were found." ? (
                <div role="status" className="mt-3 rounded-xl border border-white/20 bg-white/5 p-3 text-sm text-white/80">
                  {t(productError)}
                </div>
              ) : (
                <div role="alert" style={{ marginTop: 12, maxHeight: "15dvh", overflowY: "auto", padding: "12px 14px", borderRadius: 12, background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171", fontSize: 13, lineHeight: 1.45 }}>
                  {isProductVerificationCopy(productError) ? t(productError) : productError}
                </div>
              )
            )}
          </div>
        )}

        {/* ── Sticky input footer (meal mode only) ── */}
        {mode === "meal" && phase !== "loading" && (
          <div className="grocery-coach-meal-footer" style={{
            flexShrink: 0,
            borderTop: "1px solid rgba(255,255,255,0.08)",
            padding: "12px 16px",
            paddingBottom: "max(12px, env(safe-area-inset-bottom))",
            background: "#0d0d0d",
          }}>
            {phase === "idle" && (
              <div className="grocery-coach-composer-caption" style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                {t("Or describe what you're feeling")}
              </div>
            )}
            {phase === "result" && (
              <div className="grocery-coach-composer-caption" style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                {t("Refine this recommendation")}
              </div>
            )}
            <div className="grocery-coach-composer flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end" data-testid="meal-request-composer">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSubmit(); } }}
                placeholder={
                  phase === "idle"
                    ? t("e.g. I have no idea what I want for dinner…")
                    : t("Make it cheaper… faster… vegetarian…")
                }
                rows={3}
                aria-label={phase === "idle" ? t("Or describe what you're feeling") : t("Refine this recommendation")}
                data-testid="input-meal-request"
                style={{
                  flex: 1,
                  minWidth: 0,
                  width: "100%",
                  maxWidth: "100%",
                  boxSizing: "border-box",
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 12,
                  padding: "12px 14px",
                  color: "white",
                  fontSize: 16,
                  resize: "vertical",
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  overflowX: "hidden",
                  outline: "none",
                  fontFamily: "inherit",
                }}
              />
              <div className="grocery-coach-product-actions flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0" data-testid="meal-request-actions">
                <VoiceInputButton
                  value={input}
                  onChange={setInput}
                  label={t("Describe your meal needs by voice")}
                  className="shrink-0"
                />
                <button
                  className="grocery-coach-send flex-1 sm:flex-none"
                  aria-label={t("Send message")}
                  onClick={handleSubmit}
                  disabled={!input.trim()}
                  data-testid="button-meal-request-send"
                  style={{
                    minHeight: 48, padding: "12px 16px",
                    borderRadius: 12,
                    background: input.trim() ? "#ea580c" : "rgba(255,255,255,0.1)",
                    border: "none",
                    color: input.trim() ? "white" : "rgba(255,255,255,0.3)",
                    cursor: input.trim() ? "pointer" : "not-allowed",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    flexShrink: 0,
                  }}
                >
                  <Send style={{ width: 16, height: 16 }} />
                  <span>{t("Send message")}</span>
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* ── Ingredient Swap Modal ─────────────────────────────────────────────
           Absolute overlay covering the full panel so the meal result stays
           mounted underneath. Coach suggests; user taps "Use This" to confirm. */}
      {swapTarget && (
        <div style={{
          position: "fixed", bottom: 0, left: 0, right: 0, margin: "0 auto",
          width: "100%", maxWidth: 896, maxHeight: "92dvh",
          zIndex: 10000,
          background: "linear-gradient(to bottom, #0d0d0d, #111111)",
          borderTop: "1px solid rgba(249,115,22,0.3)",
          borderLeft: "1px solid rgba(249,115,22,0.3)",
          borderRight: "1px solid rgba(249,115,22,0.3)",
          borderRadius: "16px 16px 0 0",
          display: "flex", flexDirection: "column", overflow: "hidden",
        }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 16px 12px", borderBottom: "1px solid rgba(255,255,255,0.08)", flexShrink: 0 }}>
            <button
              onClick={() => { setSwapTarget(null); setSwapResult(null); setSwapError(null); setSwapCustom(""); }}
              style={{ padding: 8, borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer", display: "flex" }}
            >
              <X style={{ width: 18, height: 18 }} />
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "white", fontWeight: 700, fontSize: 15 }}>{t("Replace")} {swapTarget.item}</div>
              <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>{t("Coach keeps the rest of your meal")}</div>
            </div>
          </div>

          {/* Scrollable content */}
          <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            {swapLoading && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "48px 0", color: "rgba(255,255,255,0.5)" }}>
                <Loader2 style={{ width: 28, height: 28, color: "#fb923c", animation: "spin 1s linear infinite" }} />
                <span style={{ fontSize: 14 }}>{t("Finding the best replacement…")}</span>
              </div>
            )}
            {swapError && !swapLoading && (
              <div style={{ padding: 14, borderRadius: 12, background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171", fontSize: 14 }}>
                {swapError}
              </div>
            )}
            {swapResult && !swapLoading && (
              <>
                {swapResult.protocolNote && (
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "10px 12px", borderRadius: 10, background: "rgba(234,179,8,0.1)", border: "1px solid rgba(234,179,8,0.3)" }}>
                    <AlertTriangle style={{ width: 14, height: 14, color: "#facc15", flexShrink: 0, marginTop: 2 }} />
                    <span style={{ color: "#fef08a", fontSize: 12, lineHeight: 1.4 }}>{swapResult.protocolNote}</span>
                  </div>
                )}
                <div>
                  <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                    {t("Coach's Best Pick")}
                  </div>
                  <SwapOptionCard
                    suggestion={swapResult.coachSuggestion}
                    selected={swapSelected?.item === swapResult.coachSuggestion.item}
                    onSelect={() => setSwapSelected(swapResult!.coachSuggestion)}
                    accent="#10b981"
                  />
                </div>
                {swapResult.savedOption && (
                  <div>
                    <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                      {t("★ From Your Saved Groceries")}
                    </div>
                    <SwapOptionCard
                      suggestion={swapResult.savedOption}
                      selected={swapSelected?.item === swapResult.savedOption.item}
                      onSelect={() => setSwapSelected(swapResult!.savedOption!)}
                      accent="#f97316"
                    />
                  </div>
                )}
                {swapResult.alternatives.length > 0 && (
                  <div>
                    <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                      {t("Other Options")}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {swapResult.alternatives.map((alt) => (
                        <SwapOptionCard
                          key={alt.item}
                          suggestion={alt}
                          selected={swapSelected?.item === alt.item}
                          onSelect={() => setSwapSelected(alt)}
                          accent="rgba(255,255,255,0.3)"
                        />
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                    {t("Or Type What You Want")}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      value={swapCustom}
                      onChange={(e) => setSwapCustom(e.target.value)}
                      placeholder={t("e.g. brown rice, zucchini noodles…")}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && swapCustom.trim()) {
                          handleSwapRequest(swapTarget!, swapCustom.trim());
                        }
                      }}
                      style={{
                        flex: 1, padding: "10px 12px", borderRadius: 10,
                        background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)",
                        color: "white", fontSize: 14, outline: "none",
                      }}
                    />
                    <VoiceInputButton
                      value={swapCustom}
                      onChange={setSwapCustom}
                      disabled={swapCustomLoading}
                      label={t("Describe your preferred swap by voice")}
                      className="shrink-0"
                    />
                    <button
                      onClick={() => { if (swapCustom.trim()) handleSwapRequest(swapTarget!, swapCustom.trim()); }}
                      disabled={!swapCustom.trim() || swapCustomLoading}
                      style={{
                        padding: "10px 14px", borderRadius: 10, border: "none",
                        background: "rgba(249,115,22,0.8)", color: "white",
                        fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center",
                        cursor: (!swapCustom.trim() || swapCustomLoading) ? "not-allowed" : "pointer",
                        opacity: (!swapCustom.trim() || swapCustomLoading) ? 0.5 : 1,
                      }}
                    >
                      {swapCustomLoading
                        ? <Loader2 style={{ width: 14, height: 14, animation: "spin 1s linear infinite" }} />
                        : t("Ask Coach")
                      }
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Confirm/cancel footer */}
          {(swapResult || swapError) && !swapLoading && (
            <div style={{ padding: 16, borderTop: "1px solid rgba(255,255,255,0.08)", flexShrink: 0, display: "flex", gap: 8 }}>
              <button
                onClick={() => { setSwapTarget(null); setSwapResult(null); setSwapError(null); setSwapCustom(""); }}
                style={{ flex: 1, padding: "14px 0", borderRadius: 12, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                {t("Cancel")}
              </button>
              {swapResult && (
                <button
                  onClick={handleConfirmSwap}
                  disabled={!swapSelected}
                  style={{
                    flex: 2, padding: "14px 0", borderRadius: 12, border: "none",
                    background: swapSelected ? "#ea580c" : "rgba(255,255,255,0.1)",
                    color: swapSelected ? "white" : "rgba(255,255,255,0.3)",
                    fontSize: 14, fontWeight: 700,
                    cursor: swapSelected ? "pointer" : "default",
                  }}
                >
                  {t("Use This")}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </>,
    document.body
  ) : null;

  return (
    <>
      {portal}
      {result && (
        <MealRefinementSheet
          open={refineOpen}
          onOpenChange={setRefineOpen}
          meal={{
            name: result.meal?.name,
            description: result.meal?.description,
            ingredients: [
              ...(result.ownedIngredients ?? []).map((i) => ({ name: i.item, quantity: i.quantity, unit: i.unit })),
              ...(result.shoppingList ?? []).map((i) => ({ name: i.item, quantity: i.quantity, unit: i.unit, category: i.category })),
            ],
            nutrition: result.macros,
            servings: result.servingCount || result.meal?.servings || 1,
            prepTime: result.meal?.prepTime,
          }}
          existingMeal={result}
          freeformEndpoint="/api/refinement/freeform-preview"
          builderType="grocery-coach"
          onRefined={(refined) => {
            if (!preRefinedResult) setPreRefinedResult(result);
            // Compute the merged result upfront so we can pass it to finalizeCard.
            // The freeform endpoint returns updatedMeal in the same CoachResult shape.
            // If it has the Grocery Coach fields (shoppingList + meal), apply them directly.
            let mergedResult: CoachResult | null = null;
            if (refined && (refined.shoppingList !== undefined || refined.meal !== undefined)) {
              mergedResult = result
                ? { ...result, ...(refined as Partial<CoachResult>) }
                : null;
            } else {
              // Fallback: standard meal shape from the old endpoint
              if (result) {
                mergedResult = {
                  ...result,
                  meal: {
                    ...result.meal,
                    name: refined.name ?? result.meal.name,
                    description: refined.description ?? result.meal.description,
                  },
                  macros: refined.nutrition ?? result.macros,
                  shoppingList: Array.isArray(refined.ingredients)
                    ? refined.ingredients.map((i: any) => ({
                        item: typeof i === "string" ? i : (i.name ?? i.item ?? ""),
                        quantity: typeof i === "string" ? "1" : String(i.quantity ?? i.amount ?? "1"),
                        unit: typeof i === "string" ? "" : (i.unit ?? ""),
                        category: typeof i === "string" ? "Other" : (i.category ?? "Other"),
                      }))
                    : result.shoppingList,
                };
              }
            }
            if (mergedResult) {
              if (groceryCoachCatalogEnabled) mergedResult = {
                ...mergedResult, carbohydrateReview: {
                  version: 1, status: "unresolved", reason: "ingredients_changed",
                },
              };
              setResult(mergedResult);
              setResultOwnerKey(SESSION_KEY); // refined result still belongs to this user
              // Regenerate the Favorites card with the refined meal data so the
              // saved card reflects the updated name, description, ingredients,
              // and macros — not the original pre-refinement version.
              setCardPhase("generating");
              setMealCard(null);
              finalizeCard(mergedResult);
            }
          }}
        />
      )}
    </>
  );
}

// ── SwapOptionCard — selectable replacement card inside the swap modal ────────
function SwapOptionCard({
  suggestion, selected, onSelect, accent,
}: {
  suggestion: SwapSuggestion;
  selected: boolean;
  onSelect: () => void;
  accent: string;
}) {
  return (
    <button
      onClick={onSelect}
      style={{
        width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 12, cursor: "pointer",
        background: selected ? `${accent}18` : "rgba(255,255,255,0.04)",
        border: selected ? `1px solid ${accent}55` : "1px solid rgba(255,255,255,0.08)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <div style={{
          width: 14, height: 14, borderRadius: "50%", flexShrink: 0,
          border: `2px solid ${selected ? accent : "rgba(255,255,255,0.2)"}`,
          background: selected ? accent : "transparent",
        }} />
        <span style={{ color: "white", fontWeight: 600, fontSize: 14 }}>{suggestion.item}</span>
        {suggestion.quantity && (
          <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>
            · <MeasurementQuantity amount={suggestion.quantity} unit={suggestion.unit} />
          </span>
        )}
      </div>
      <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 12, lineHeight: 1.4, paddingLeft: 22 }}>
        {suggestion.reason}
      </div>
    </button>
  );
}

export function SmartCartAdviceBody({
  advice,
  savedProductKeys,
  savingKey,
  onSave,
  pickedBrands,
  onPick,
}: SmartCartAdviceBodyProps) {
  const { t } = useTranslation("shopping");
  const hasSavedItems = advice.some((a) =>
    a.recommended.some((b) => savedProductKeys.has(computeClientProductKey(b.brand, a.ingredient)))
  );

  return (
    <>
      {/* Personalization banner — shown when ≥1 saved favorite is in results */}
      {hasSavedItems && (
        <div
          data-testid="personalization-banner"
          style={{
            display: "flex", alignItems: "center", gap: 8,
            padding: "8px 12px", borderRadius: 8,
            background: "rgba(249,115,22,0.08)",
            border: "1px solid rgba(249,115,22,0.2)",
          }}
        >
          <span style={{ fontSize: 14 }}>★</span>
          <span style={{ color: "#fb923c", fontSize: 12, fontWeight: 600 }}>
            {t("Personalized from your Saved Groceries")}
          </span>
        </div>
      )}

      {/* Per-ingredient advice */}
      {advice.map((a) => (
        <div key={a.ingredient}>
          <div style={{ color: "rgba(251,146,60,0.7)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>
            {a.ingredient}
          </div>

          {/* Recommended brands */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {a.recommended.map((brand) => {
              const pKey = computeClientProductKey(brand.brand, a.ingredient);
              const isSaved = savedProductKeys.has(pKey);
              const isSaving = savingKey === pKey;
              return (
                <div
                  key={brand.brand}
                  style={{
                    display: "flex", alignItems: "flex-start", gap: 10,
                    padding: "10px 12px", borderRadius: 10,
                    background: !brand.catalogProduct && brand.rank === 1 ? "rgba(16,185,129,0.08)" : "rgba(255,255,255,0.04)",
                    border: !brand.catalogProduct && brand.rank === 1 ? "1px solid rgba(16,185,129,0.2)" : "1px solid rgba(255,255,255,0.07)",
                  }}
                >
                  <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0, marginTop: 1 }}>
                    {brand.catalogProduct ? "•" : RANK_MEDAL[brand.rank] ?? "•"}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3, flexWrap: "wrap" }}>
                      <span style={{ color: "white", fontWeight: 600, fontSize: 14 }}>{brand.brand}</span>
                      <BrandAssessmentBadge brand={brand} />
                      {isSaved && (
                        <span
                          data-testid={`saved-badge-${brand.brand}`}
                          style={{
                            padding: "1px 7px", borderRadius: 999, fontSize: 11, fontWeight: 700,
                            background: "rgba(249,115,22,0.15)",
                            color: "#fb923c",
                            border: "1px solid rgba(249,115,22,0.35)",
                          }}
                        >
                          {t("★ Saved")}
                        </span>
                      )}
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, lineHeight: 1.4 }}>
                      {brand.reason}
                    </div>
                    <ProductDietaryGuidance guidance={brand.catalogProduct?.dietaryGuidance} productKey={brand.catalogProduct?.productKey} />
                    {brand.wholeFoodNote && (
                      <div style={{ color: "rgba(251,191,36,0.8)", fontSize: 11, lineHeight: 1.4, marginTop: 6 }}>
                        {brand.wholeFoodNote}
                      </div>
                    )}
                    {brand.verificationMessage && (
                      <div style={{ color: "rgba(255,255,255,0.42)", fontSize: 11, lineHeight: 1.4, marginTop: 6 }}>
                        {t(brand.verificationMessage)}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }}>
                    {/* Pick — selects this brand for the current shopping trip */}
                    {(() => {
                      const isPicked = pickedBrands.get(a.ingredient.toLowerCase())?.brand === brand.brand;
                      return (
                        <PillButton
                          active={isPicked}
                          variant="emerald"
                          onClick={() => onPick(a.ingredient, brand)}
                          style={{ minWidth: 72 }}
                        >
                          {isPicked ? t("smartCart.picked") : t("smartCart.pick")}
                        </PillButton>
                      );
                    })()}
                    {/* Save — remembers this product in Saved Groceries for future sessions */}
                    <PillButton
                      active={isSaved}
                      variant="amber"
                      onClick={() => onSave(a.ingredient, a.category, brand)}
                      disabled={isSaved || isSaving}
                      style={{ minWidth: 72 }}
                    >
                      {isSaved ? t("Saved ✓") : isSaving ? t("Saving…") : t("Save")}
                    </PillButton>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Avoid */}
          {a.avoid.length > 0 && (
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              {a.avoid.map((av) => (
                <div
                  key={av.brand}
                  style={{
                    display: "flex", alignItems: "flex-start", gap: 10,
                    padding: "8px 12px", borderRadius: 10,
                    background: "rgba(239,68,68,0.07)",
                    border: "1px solid rgba(239,68,68,0.18)",
                  }}
                >
                  <XCircle style={{ width: 15, height: 15, color: "#ef4444", flexShrink: 0, marginTop: 1 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 600, fontSize: 13 }}>{av.brand}</span>
                    <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 12 }}> — {av.reason}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

interface SmartCartAdviceBodyProps {
  advice: IngredientAdvice[];
  savedProductKeys: Set<string>;
  savingKey: string | null;
  onSave: (ingredient: string, category: string, brand: BrandRecommendation) => void;
  pickedBrands: Map<string, BrandRecommendation>;
  onPick: (ingredient: string, brand: BrandRecommendation) => void;
}

/**
 * Pure helper that removes the brand pick for a swapped-out ingredient.
 *
 * When the user accepts a swap via "Use This", the old ingredient name is no
 * longer in the shopping list. Its key in pickedBrands must be removed so the
 * summary bar count reflects only active picks and can hide when the count
 * reaches zero.
 *
 * Returns the same Map instance when the key was not present (no allocation).
 *
 * @internal exported for unit tests
 */
export function applySwapToPickedBrands<T>(
  pickedBrands: Map<string, T>,
  swappedOutItem: string,
): Map<string, T> {
  const key = swappedOutItem.toLowerCase();
  if (!pickedBrands.has(key)) return pickedBrands;
  const next = new Map(pickedBrands);
  next.delete(key);
  return next;
}

/**
 * Pure reducer for the pickedBrands Map.
 * Tapping the same brand a second time removes the pick (toggle-off).
 * Tapping a different brand replaces the existing pick.
 *
 * @internal exported for unit tests
 */
export function togglePickedBrand<T extends { brand: string }>(
  prev: Map<string, T>,
  ingredient: string,
  brand: T,
): Map<string, T> {
  const next = new Map(prev);
  const key = ingredient.toLowerCase();
  if (next.get(key)?.brand === brand.brand) {
    next.delete(key);
  } else {
    next.set(key, brand);
  }
  return next;
}
