import { formatCatalogProductName, genericShoppingActionName } from "@/lib/shoppingCatalogPresentation";
import { commercialAlternativeNames } from "@/lib/ingredientAnalysisTranslation";
import { motion, AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import type { CatalogProductEvidence } from '@shared/catalogProductMatch';
import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ChevronDown, ChevronUp, ScanLine, ShoppingBag, Bookmark, ShoppingCart, Check } from 'lucide-react';
import type { IngredientScanResult, ScoreVerdict, OutcomeVerdict, BetterAlternative } from '@/lib/photoIngredientCapture';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useQuery } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import RecommendedProductActions from '@/components/shopping/RecommendedProductActions';
import { ProductRecommendationExplanation } from '@/components/shopping/ProductRecommendationExplanation';
import { ProductNutritionalBenefitLabels } from '@/components/shopping/ProductNutritionalBenefitLabels';
import { groceryProductLabel, recommendationIdentity, recommendationProductKey } from '@/lib/savedGroceryRecommendation';
import { scanSavePayload, restoreSavedAnalysis, type SavedAnalysisKind } from '@/lib/savedGroceryAnalysis';
import { isCompleteIngredientAnalysis } from '@shared/ingredientAnalysisSnapshot';
import { useAuth } from '@/contexts/AuthContext';
import { PillButton } from '@/components/ui/pill-button';
import { distinctAnalysisText, primaryAnalysisPoints, visibleAnalysisRestrictions } from '@/lib/ingredientAnalysisPresentation';
import { useConsumerCopy } from '@/i18n/useConsumerCopy';
import { IngredientAnalysisTranslation, IngredientAnalysisText, IngredientAnalysisTranslationStatus, useIngredientAnalysisTranslationContext } from './IngredientAnalysisTranslation';
import { ProductScanAssessmentText } from './ProductScanAssessmentText';
import { ProductPersonalFitReason } from './ProductPersonalFitReason';
import { parsePersonalFitAssessment } from '@shared/productPersonalFit';

interface Props {
  /** Original human recommendation reasons; undefined preserves other presentations. */
  savedRecommendationReasons?: string[];
  savedAnalysisAction?: import("react").ReactNode;
  savedRestriction?: string;
  savedAnalysisKind?: SavedAnalysisKind;
  saveSource?: "scanner" | "grocery-coach";
  savedContext?: import("react").ReactNode;
  hideSaveAction?: boolean;
  hideLegacyScoreCards?: boolean;
  hideCategoryAssessment?: boolean;
  /** Optional context-specific actions for existing recommendation cards. */
  renderRecommendationAction?: (alternative: BetterAlternative, index: number) => ReactNode;
  /** Optional context surrounding the shared recommendation cards. */
  recommendationHeader?: ReactNode;
  observationsInDetails?: boolean;
  recommendationFooter?: ReactNode;
  /** Optional presentation when no analysis result is available. */
  emptyResultContent?: ReactNode;
  emptyResultTitle?: string;
  open: boolean;
  /** Render existing results inside Grocery Coach's scrollable sheet. */
  embedded?: boolean;
  result: IngredientScanResult | null;
  onClose: () => void;
  onRescan?: () => void;
  /** Shopping List context: add a specific named product directly to the list */
  onAddProduct?: (name: string, catalogProduct?: CatalogProductEvidence) => boolean | void | Promise<boolean | void>;
  /** Shopping List context: legacy fallback — show "Add to List" action button */
  onAddAnyway?: () => void;
  /** Shopping List context: show "Save Scan" action button */
  onSaveForReview?: () => void;
  /**
   * Called when a by-name analysis replaces the initial result (front-label fallback).
   * Allows the parent to update its authoritative result so Save, Last Analysis card,
   * and active scan state all reflect what the user sees in the sheet.
   */
  onResultRefined?: (result: IngredientScanResult) => void;
  /** Companion context: show companion header badge instead of default header */
  companionName?: string | null;
}

const GRADE_CONFIG = {
  A: { color: 'text-emerald-400', bg: 'bg-emerald-500/20 border-emerald-500/40', descKey: 'ingredientSheet.grade.a', glow: 'shadow-emerald-500/20' },
  B: { color: 'text-lime-400', bg: 'bg-lime-500/20 border-lime-500/40', descKey: 'ingredientSheet.grade.b', glow: 'shadow-lime-500/20' },
  C: { color: 'text-amber-400', bg: 'bg-amber-500/20 border-amber-500/40', descKey: 'ingredientSheet.grade.c', glow: 'shadow-amber-500/20' },
  D: { color: 'text-rose-400', bg: 'bg-rose-500/20 border-rose-500/40', descKey: 'ingredientSheet.grade.d', glow: 'shadow-rose-500/20' },
};

const VERDICT_CONFIG = {
  buy: { bg: 'bg-emerald-500/15 border-emerald-500/30', color: 'text-emerald-400', labelKey: 'ingredientSheet.verdict.buy' },
  caution: { bg: 'bg-amber-500/15 border-amber-500/30', color: 'text-amber-400', labelKey: 'ingredientSheet.verdict.caution' },
  skip: { bg: 'bg-rose-500/15 border-rose-500/30', color: 'text-rose-400', labelKey: 'ingredientSheet.verdict.skip' },
};

const OUTCOME_CONFIG: Record<OutcomeVerdict, { bg: string; border: string; badgeBg: string; badgeText: string; label: string }> = {
  supports:  { bg: 'bg-emerald-500/10', border: 'border-emerald-500/25', badgeBg: 'bg-emerald-500/20', badgeText: 'text-emerald-300', label: '✓' },
  caution:   { bg: 'bg-amber-500/10',   border: 'border-amber-500/25',   badgeBg: 'bg-amber-500/20',   badgeText: 'text-amber-300',   label: '⚠' },
  conflicts: { bg: 'bg-rose-500/10',    border: 'border-rose-500/25',    badgeBg: 'bg-rose-500/20',    badgeText: 'text-rose-300',    label: '✕' },
  neutral:   { bg: 'bg-white/5',        border: 'border-white/10',       badgeBg: 'bg-white/10',       badgeText: 'text-white/40',    label: '—' },
};

const PROTOCOL_ICONS: Record<string, string> = {
  'blood-glucose':      '🩸',
  'fiber':              '🌾',
  'protein':            '💪',
  'satiety':            '⚖️',
  'digestive':          '🫁',
  'sodium':             '🧂',
  'heart':              '❤️',
  'kidney':             '🫘',
  'inflammation':       '🔥',
  'ingredient-quality': '✨',
  'thyroid':            '🦋',
  'iodine':             '⚗️',
  'hormone':            '⚡',
  'immune':             '🛡️',
  'overall-nutrition':  '🥗',
  'diet-compat':        '🥗',
  'goal-alignment':     '🎯',
  'caloric-balance':    '⚖️',
  'caloric-support':    '🔋',
  'recovery':           '🔄',
};

const LEGACY_SCORE_BG: Record<ScoreVerdict, string> = {
  thumbsUp: 'bg-emerald-500/15 border-emerald-500/25',
  thumbsDown: 'bg-rose-500/15 border-rose-500/25',
  neutral: 'bg-white/5 border-white/10',
};

const FLAG_DOT = { ok: 'bg-emerald-400', watch: 'bg-amber-400', avoid: 'bg-rose-400' };

function LegacyScoreIcon({ verdict }: { verdict: ScoreVerdict }) {
  if (verdict === 'thumbsUp') return <span className="text-2xl shrink-0">👍</span>;
  if (verdict === 'thumbsDown') return <span className="text-2xl shrink-0">👎</span>;
  return <span className="text-2xl shrink-0">🤔</span>;
}

function Section({ title, items, icon }: { title: string; items: string[]; icon: string }) {
  if (!items.length) return null;
  return (
    <div className="mb-4">
      <p className="text-sm font-bold uppercase tracking-wide text-white mb-2">{icon} {title}</p>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="text-sm text-white leading-relaxed flex items-start gap-2">
            <span className="text-white mt-0.5 shrink-0">•</span>
            <span className="min-w-0 break-words"><IngredientAnalysisText text={item} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IngredientDecoder({ items }: { items: IngredientScanResult['ingredientDecoder'] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  if (!items || items.length === 0) return null;
  return (
    <div className="mb-4">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between mb-2">
        <p className="text-xs font-bold uppercase tracking-wide text-white/40">🔬 {t('ingredientSheet.decoder.title')}</p>
        {open ? <ChevronUp className="w-3.5 h-3.5 text-white/25" /> : <ChevronDown className="w-3.5 h-3.5 text-white/25" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="space-y-2">
              {items.map((item, i) => (
                <div key={i} className="rounded-lg bg-white/5 border border-white/8 px-3 py-2.5 flex items-start gap-2.5">
                  <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${FLAG_DOT[item.flag]}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-white/85"><IngredientAnalysisText text={item.name} /></p>
                    <p className="text-xs text-white/55 leading-snug mt-0.5"><IngredientAnalysisText text={item.plain} /></p>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-white/25 mt-2 pl-1">
              {t('ingredientSheet.decoder.legend')}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProtocolImpactSummary({ cards }: { cards: IngredientScanResult['outcomeCards'] }) {
  const { t } = useTranslation();
  if (!cards || cards.length === 0) return null;
  const alignsWith = cards.filter(c => c.verdict === 'supports');
  const watchFor   = cards.filter(c => c.verdict === 'conflicts' || c.verdict === 'caution');
  if (alignsWith.length === 0 && watchFor.length === 0) return null;

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4 mb-4 space-y-3">
      {alignsWith.length > 0 && (
        <div>
          <p className="text-xs font-bold text-emerald-400/80 uppercase tracking-wide mb-2">{t('ingredientSheet.alignsWith')}</p>
          <ul className="space-y-1">
            {alignsWith.map(c => (
              <li key={c.protocolKey} className="flex items-center gap-2 text-sm text-white/75">
                <span className="text-emerald-400 text-xs font-bold shrink-0">✓</span>
                <span><IngredientAnalysisText text={c.label} /></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {watchFor.length > 0 && (
        <div>
          <p className="text-xs font-bold text-amber-400/80 uppercase tracking-wide mb-2">{t('ingredientSheet.watchFor')}</p>
          <ul className="space-y-2">
            {watchFor.map(c => (
              <li key={c.protocolKey} className="flex items-start gap-2 text-sm">
                <span className={`text-xs font-bold shrink-0 mt-0.5 ${c.verdict === 'conflicts' ? 'text-rose-400' : 'text-amber-400'}`}>
                  {c.verdict === 'conflicts' ? '✕' : '⚠'}
                </span>
                <span>
                  <span className="text-white/80"><IngredientAnalysisText text={c.label} /></span>
                  {c.reason && <span className="text-white/45"> — <IngredientAnalysisText text={c.reason} /></span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function OutcomeCardsGrid({ cards }: { cards: IngredientScanResult['outcomeCards'] }) {
  const { t } = useTranslation();
  if (!cards || cards.length === 0) return null;
  return (
    <div className="mb-5">
      <p className="text-xs font-bold uppercase tracking-wide text-white mb-2">{t('ingredientSheet.howItScores')}</p>
      <div className="grid grid-cols-2 gap-3">
        {cards.map((card) => {
          const cfg = OUTCOME_CONFIG[card.verdict];
          const icon = PROTOCOL_ICONS[card.protocolKey] ?? '📊';
          return (
            <div key={card.protocolKey} className={`min-w-0 break-words rounded-xl border p-3 ${cfg.bg} ${cfg.border}`}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="min-w-0 text-sm font-semibold text-white leading-snug">{icon} <IngredientAnalysisText text={card.label} /></span>
                <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full shrink-0 ml-1 ${cfg.badgeBg} ${cfg.badgeText}`}>
                  {cfg.label}
                </span>
              </div>
              {card.reason && (
                <p className="text-sm text-white leading-relaxed"><IngredientAnalysisText text={card.reason} /></p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { ProductDietaryGuidance } from "@/components/shopping/ProductDietaryGuidance";

export function BetterAlternativesSection({
  alternatives,
  branded,
  verdictLevel,
  onAddToList,
  query,
  educationalFooter,
  source,
  subjectKind,
  showEvidenceNote = true,
  renderAction,
  badgeLabel,
  cardTestId,
  highlightAvailability = false,
  observationsInDetails = false,
  personalizedAnalysisAvailable = true,
}: {
  alternatives: BetterAlternative[];
  branded?: boolean;
  verdictLevel?: string;
  onAddToList?: (name: string, catalogProduct?: CatalogProductEvidence) => boolean | void | Promise<boolean | void>;
  query: string;
  educationalFooter: string;
  source?: "scanner" | "grocery-coach";
  subjectKind?: string;
  showEvidenceNote?: boolean;
  /** Optional presentation adapter. When supplied, replaces both shared actions. */
  renderAction?: (alternative: BetterAlternative, index: number) => ReactNode;
  /** Adapter-specific neutral heading; default Coach presentation stays unchanged. */
  badgeLabel?: string;
  /** Stable identities for context-specific catalog cards; no change to scan actions. */
  cardTestId?: (alternative: BetterAlternative, index: number) => string;
  /** Shopping-only contrast correction; other scan/Coach callers stay unchanged. */
  highlightAvailability?: boolean;
  observationsInDetails?: boolean;
  /** Catalog checks may succeed independently of personalized AI analysis. */
  personalizedAnalysisAvailable?: boolean;
}) {
  const { t: consumerT } = useConsumerCopy();
  const { user } = useAuth();
  const translationContext = useIngredientAnalysisTranslationContext();
  const { t } = useTranslation();
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const addedKeysRef = useRef<Set<string>>(new Set());
  const addIdentity = (alt: BetterAlternative) =>
    alt.productKey ? `catalog:${alt.productKey}` : recommendationProductKey(recommendationIdentity(alt));
  const pendingAddKeys = useRef<Set<string>>(new Set());
  const [pendingAdds, setPendingAdds] = useState<Set<string>>(new Set());
  if (!alternatives || alternatives.length === 0) return null;

  const unverifiedCatalog = alternatives.some(alternative => alternative.evidenceStatus === "needs_verification");
  const catalogBacked = alternatives.every(alternative => !!alternative.productKey);
  const headingText = catalogBacked || unverifiedCatalog || !personalizedAnalysisAvailable ? consumerT("Catalog Product Options") : verdictLevel === 'buy'
    ? (branded ? `🏆 ${t('ingredientSheet.alternatives.alsoWorthKnowing')}` : `🏆 ${t('ingredientSheet.alternatives.evenBetter')}`)
    : `🛒 ${t('ingredientSheet.alternatives.betterOptions')}`;

  async function handleAdd(name: string, key: string, catalogProduct?: CatalogProductEvidence) {
    if (!onAddToList || pendingAddKeys.current.has(key) || addedKeysRef.current.has(key)) return;
    pendingAddKeys.current.add(key);
    setPendingAdds(new Set(pendingAddKeys.current));
    try {
      if (await (catalogProduct ? onAddToList(name, catalogProduct) : onAddToList(name)) === false) return;
      addedKeysRef.current.add(key);
      setAddedKeys(new Set(addedKeysRef.current));
      setTimeout(() => {
        addedKeysRef.current.delete(key);
        setAddedKeys(new Set(addedKeysRef.current));
      }, 2000);
    } catch {
      // A failed addition must not display successful confirmation.
    } finally {
      pendingAddKeys.current.delete(key);
      setPendingAdds(new Set(pendingAddKeys.current));
    }
  }

  const content = (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-bold text-white/80">{headingText}</p>
        {(catalogBacked || verdictLevel !== 'buy' || unverifiedCatalog || !personalizedAnalysisAvailable) && (
          <span className="text-[10px] font-semibold text-orange-400 bg-orange-500/15 border border-orange-500/25 rounded-full px-2 py-0.5 uppercase tracking-wide">
            {unverifiedCatalog ? consumerT("Product details not fully verified.")
              : catalogBacked || !personalizedAnalysisAvailable
                ? badgeLabel ?? consumerT("Catalog checks only")
                : badgeLabel ?? t('ingredientSheet.alternatives.profileMatched')}
          </span>
        )}
      </div>
      <div className="space-y-2.5">
        {alternatives.map((alt, i) => (
          <article key={cardTestId?.(alt, i) ?? addIdentity(alt)} data-testid={cardTestId?.(alt, i)} className="rounded-xl border border-orange-500/25 bg-orange-500/8 p-3.5">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">{commercialAlternativeNames(alt).length || branded
                  ? formatCatalogProductName(groceryProductLabel(recommendationIdentity(alt)))
                  : <IngredientAnalysisText text={alt.category} />}</p>
                <ProductDietaryGuidance guidance={alt.dietaryGuidance ?? alt.catalogProduct?.dietaryGuidance} productKey={alt.productKey} />
                <ProductNutritionalBenefitLabels benefits={alt.nutritionalBenefits} productKey={alt.productKey} />
              </div>
              {!renderAction && onAddToList && (
                <button
                  disabled={pendingAdds.has(addIdentity(alt)) || addedKeys.has(addIdentity(alt))}
                  aria-busy={pendingAdds.has(addIdentity(alt))}
                  onClick={() => handleAdd(
                    groceryProductLabel(recommendationIdentity(alt)),
                    addIdentity(alt),
                    alt.catalogProduct?.productKey === alt.productKey ? alt.catalogProduct : undefined
                  )}
                  className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                    addedKeys.has(addIdentity(alt))
                      ? 'bg-emerald-500/20 border border-emerald-500/30 text-emerald-300'
                      : 'bg-orange-600/80 border border-orange-500/50 text-white'
                  }`}
                >
                  {addedKeys.has(addIdentity(alt))
                    ? <><Check className="w-3 h-3" /> {t('ingredientSheet.added')}</>
                    : <><ShoppingCart className="w-3 h-3" /> {t('ingredientSheet.add')}</>
                  }
                </button>
              )}
            </div>
            <ProductRecommendationExplanation
              whyBetter={alt.whyBetter}
              targetCriteria={alt.targetCriteria}
              marker="📍 "
              highlightAvailability={highlightAvailability}
              observationsInDetails={observationsInDetails}
              nutritionalBenefits={alt.nutritionalBenefits}
              nutritionalObservations={alt.nutritionalObservations}
              productKey={alt.productKey}
              productCategory={alt.catalogProduct?.category}
              productName={alt.productName ?? alt.category}
              personalFitComparison={alt.personalFitComparison}
              nutritionStatements={alt.catalogProduct?.productKey === alt.productKey ? alt.catalogProduct?.nutrition?.map(fact => fact.statement) : undefined}
            />
            {renderAction
              ? renderAction(alt, i)
              : <RecommendedProductActions alternative={alt} catalogProduct={alt.catalogProduct?.productKey === alt.productKey ? alt.catalogProduct : undefined} query={query} educationalFooter={educationalFooter} source={source} subjectKind={subjectKind} />}
          </article>
        ))}
      </div>
      {showEvidenceNote && <p className="text-[10px] text-white/20 mt-2 pl-1">
        {branded
          ? t('ingredientSheet.alternatives.brandedNote')
          : t('ingredientSheet.alternatives.categoryNote')}
      </p>}
    </div>
  );

  if (translationContext.provided) return content;

  return (
    <IngredientAnalysisTranslation
      open={true}
      owner={user?.id ?? null}
      result={null}
      extra={alternatives.flatMap(alt => [...alt.whyBetter, alt.targetCriteria,
        ...(!commercialAlternativeNames(alt).length && !branded ? [alt.category] : [])])}
      extraNames={alternatives.flatMap(commercialAlternativeNames)}
    >
      <IngredientAnalysisTranslationStatus />
      {content}
    </IngredientAnalysisTranslation>
  );
}

function ProfileFactorsSection({ factors }: { factors: string[] }) {
  const { t } = useTranslation();
  if (!factors || factors.length === 0) return null;
  return (
    <div className="rounded-xl border border-orange-500/20 bg-orange-500/6 p-3.5 mb-4">
      <p className="text-[10px] font-bold uppercase tracking-wide text-orange-400/70 mb-2">
        {t('ingredientSheet.profileFactorsHeading')}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {factors.map((factor, i) => (
          <span
            key={i}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/80 bg-white/8 border border-white/15 rounded-full px-2.5 py-1"
          >
            <span className="text-orange-400 text-[10px]">✓</span>
            <IngredientAnalysisText text={factor} />
          </span>
        ))}
      </div>
    </div>
  );
}

function LegacyScoreCardsGrid({ scoreCards, analysisProfile, personalFit }: {
  scoreCards: IngredientScanResult['scoreCards'];
  analysisProfile: string[];
  personalFit?: IngredientScanResult["personalFitAssessment"];
}) {
  const { t } = useTranslation();
  const SCORE_CARDS_META = [
    { key: 'kids' as const, labelKey: 'ingredientSheet.scoreCards.kids', icon: '🧒' },
    { key: 'adults' as const, labelKey: 'ingredientSheet.scoreCards.adults', icon: '🧑' },
    { key: 'diet' as const, labelKey: 'ingredientSheet.scoreCards.diet', icon: '🥗' },
    { key: 'fitnessGoal' as const, labelKey: 'ingredientSheet.scoreCards.goal', icon: '🎯' },
  ];
  return (
    <div className="mb-5">
      <p className="text-xs font-bold uppercase tracking-wide text-white mb-2">{t('ingredientSheet.howItScoresForYou')}</p>
      <div className="grid grid-cols-2 gap-3" data-testid="product-scan-score-grid">
        {SCORE_CARDS_META.map(({ key, labelKey, icon }) => {
          const card = scoreCards[key];
          if (!card) return null;
          return (
            <div key={key} className={`min-w-0 break-words rounded-xl border p-3 ${LEGACY_SCORE_BG[card.verdict]}`}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="min-w-0 text-sm font-semibold text-white leading-snug">{icon} {t(labelKey)}</span>
                <LegacyScoreIcon verdict={card.verdict} />
              </div>
              {card.reason && (
                <p className="text-sm text-white leading-relaxed">{key === "diet" && personalFit?.grade === "D"
                  ? <ProductPersonalFitReason assessment={personalFit} analysisProfile={analysisProfile} />
                  : <ProductScanAssessmentText text={card.reason} analysisProfile={analysisProfile} />}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const LAB_CONDITION_KEYWORDS = [
  'diabetes', 'glp-1', 'hypertension', 'cardiac', 'renal',
  'anti-inflammatory', 'oncology', 'thyroid', 'hashimoto', 'hormone',
];

function hasLabRelevantCondition(items: string[]): boolean {
  const joined = items.join(' ').toLowerCase();
  return LAB_CONDITION_KEYWORDS.some((kw) => joined.includes(kw));
}

function BarcodeDatabaseBadge({ resolvedFromDb, resolvedName }: { resolvedFromDb: boolean; resolvedName?: string }) {
  const { t } = useTranslation();
  if (resolvedFromDb) {
    return (
      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 mb-4 flex items-center gap-2.5">
        <span className="text-emerald-400 text-base shrink-0">✓</span>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-emerald-300">{t('ingredientSheet.barcode.dbMatch')}</p>
          {resolvedName && (
            <p className="text-[11px] text-white/40 leading-tight truncate">{resolvedName}</p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3.5 py-2.5 mb-4 flex items-center gap-2.5">
      <span className="text-amber-400 text-base shrink-0">≈</span>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold text-amber-300">{t('ingredientSheet.barcode.notInDb')}</p>
        <p className="text-[11px] text-white/40 leading-tight">
          {t('ingredientSheet.barcode.notFound')}
        </p>
      </div>
    </div>
  );
}
type AnalysisMethod = 'by_name' | 'by_label' | 'full_product_advisor';
const TIER_CONFIG: Record<AnalysisMethod, { labelKey: string; dot: string; border: string; bg: string; text: string }> = {
  by_name:             { labelKey: 'ingredientSheet.tier.quick',    dot: 'bg-amber-400',   border: 'border-amber-500/25',   bg: 'bg-amber-500/8',   text: 'text-amber-300' },
  by_label:            { labelKey: 'ingredientSheet.tier.verified', dot: 'bg-sky-400',     border: 'border-sky-500/25',     bg: 'bg-sky-500/8',     text: 'text-sky-300' },
  full_product_advisor:{ labelKey: 'ingredientSheet.tier.full',     dot: 'bg-emerald-400', border: 'border-emerald-500/25', bg: 'bg-emerald-500/8', text: 'text-emerald-300' },
};

function ConfidenceTierBadge({ method, productName, productNameMissing, onScanLabel }: {
  method: AnalysisMethod;
  productName?: string;
  productNameMissing?: boolean;
  onScanLabel?: () => void;
}) {
  const { t } = useTranslation();
  const cfg = TIER_CONFIG[method] ?? TIER_CONFIG.by_label;
  let sublabel = '';
  if (method === 'by_name') sublabel = t('ingredientSheet.tier.subKnowledge');
  else if (method === 'by_label' && productName) sublabel = t('ingredientSheet.tier.subLabelScanned', { name: productName });
  else if (method === 'by_label' && productNameMissing) sublabel = t('ingredientSheet.tier.subProductUnknown');
  else if (method === 'by_label') sublabel = t('ingredientSheet.tier.subLabel');
  else sublabel = t('ingredientSheet.tier.subFull');

  return (
    <div className={`rounded-xl border ${cfg.border} ${cfg.bg} px-3.5 py-2.5 mb-4 flex items-center justify-between gap-2`}>
      <div className="flex items-center gap-2.5">
        <span className={`w-2 h-2 rounded-full shrink-0 ${cfg.dot}`} />
        <div>
          <p className={`text-xs font-bold ${cfg.text}`}>{t(cfg.labelKey)}</p>
          <p className="text-[11px] text-white/40 leading-tight">{sublabel}</p>
        </div>
      </div>
      {method === 'by_name' && onScanLabel && (
        <button onClick={onScanLabel} className="text-[11px] text-orange-400 font-semibold shrink-0 active:opacity-70 transition-opacity">
          {t('ingredientSheet.scanLabelUp')}
        </button>
      )}
      {method === 'full_product_advisor' && (
        <span className="text-[11px] text-emerald-400 font-semibold shrink-0">{t('ingredientSheet.highestConfidence')}</span>
      )}
    </div>
  );
}

// ── What Matters Most For You ─────────────────────────────────────────────────
function WhatMattersMostSection({ items }: { items: string[] }) {
  const { t } = useTranslation();
  if (!items || items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-orange-500/25 bg-orange-500/6 p-4 mb-4">
      <p className="text-xs font-bold uppercase tracking-wide text-orange-400 mb-3">{t('ingredientSheet.simple.matters', { defaultValue: "What Matters for You" })}</p>
      <ul className="space-y-2.5">
        {items.slice(0, 3).map((item, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0 mt-1.5" />
            <p className="text-sm text-white/85 leading-snug"><IngredientAnalysisText text={item} /></p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AnalysisProfileSection({ items }: { items: string[] }) {
  const { t } = useTranslation();

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4 mb-3">
      <p className="text-xs font-bold uppercase tracking-wide text-orange-400/80 mb-2">
        {t('ingredientSheet.analysisProfile.heading')}
      </p>
      {items.length > 0 ? (
        <>
          <p className="text-[11px] text-white/40 mb-2.5">{t('ingredientSheet.analysisProfile.basedOn')}</p>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {items.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-white/70 bg-white/8 border border-white/12 rounded-full px-2.5 py-1"
              >
                <span className="text-orange-400 text-[10px] font-bold">✓</span>
                <IngredientAnalysisText text={item} />
              </span>
            ))}
          </div>

          <p className="text-[10px] text-white/25 leading-relaxed border-t border-white/8 pt-2.5">
            {t('ingredientSheet.analysisProfile.disclaimer')}
          </p>
        </>
      ) : (
        <p className="text-xs text-white/45 leading-relaxed">
          {t('ingredientSheet.analysisProfile.emptyState')}
        </p>
      )}
    </div>
  );
}

export function IngredientIntelligenceSheet({ open, embedded = false, result, onClose, onRescan, onAddProduct, onAddAnyway, onSaveForReview, onResultRefined, companionName, saveSource = "scanner", savedContext, savedRestriction, savedAnalysisKind, savedAnalysisAction, savedRecommendationReasons, hideSaveAction = false, hideLegacyScoreCards = false, hideCategoryAssessment = false, renderRecommendationAction, recommendationHeader, observationsInDetails = false, recommendationFooter, emptyResultContent, emptyResultTitle }: Props) {
  const { user } = useAuth();
  const owner = user?.id ?? null;
  const saveSession = useRef({ owner, result });
  if (saveSession.current.owner !== owner || saveSession.current.result !== result) saveSession.current = { owner, result };
  const savingSession = useRef<object | null>(null);
  const { t } = useConsumerCopy();
  const { toast } = useToast();
  const [byNameLoading, setByNameLoading] = useState(false);
  const [byNameResult, setByNameResult] = useState<IngredientScanResult | null>(null);
  const saveResult = byNameResult ?? result;
  const [savingGrocery, setSavingGrocery] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    setByNameResult(null);
    setByNameLoading(false);
    setDetailsOpen(false);
    setSavingGrocery(false);
    setSaveError("");
  }, [result, open, owner]);

  // Fetch the full saved-groceries list via React Query so any invalidation
  // (e.g. a delete from the Saved Groceries page) is picked up immediately.
  const { data: savedGroceriesData } = useQuery<{ items: any[]; supportsSavedAnalysisAttachment?: boolean }>({
    queryKey: ['/api/saved-groceries', owner],
    queryFn: () => apiRequest('/api/saved-groceries'),
    enabled: open && !hideSaveAction && !!owner && !!result?.productName,
    staleTime: 0,
  });

  // Derive savedGroceryId from the cached list whenever the result or list changes
  const savedGroceryItem = (savedGroceriesData?.items ?? []).find((item: any) => {
    const barcode = saveResult?.barcode?.trim();
    if (barcode && item.barcode) return item.barcode === barcode;
    return groceryProductLabel(item).toLowerCase() === saveResult?.productName?.toLowerCase();
  });
  const savedGroceryId = savedGroceryItem?.id ?? null;
  const hasSavedAnalysis = isCompleteIngredientAnalysis(savedGroceryItem?.productMeta?.analysisSnapshot);
  const canAttachAnalysis = savedGroceriesData?.supportsSavedAnalysisAttachment === true &&
    !!savedGroceryItem?.analysisRevision && isCompleteIngredientAnalysis(saveResult);

  // Invalidate saved-groceries when this tab regains visibility so a cross-tab
  // save is reflected as soon as the user switches back (recovery path).
  useEffect(() => {
    if (!open || hideSaveAction || !result?.productName) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        queryClient.invalidateQueries({ queryKey: ['/api/saved-groceries'] });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [open, hideSaveAction, result?.productName]);

  // Listen for saves/unsaves broadcast from other tabs via BroadcastChannel and
  // invalidate the React Query cache so this tab updates immediately.
  useEffect(() => {
    if (!open || hideSaveAction || !result?.productName) return;
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('mpm:grocery-saved');
    channel.onmessage = () => {
      queryClient.invalidateQueries({ queryKey: ['/api/saved-groceries'] });
    };
    return () => channel.close();
  }, [open, hideSaveAction, result?.productName]);

  async function handleSaveToGroceries() {
    if (!owner || !activeResult?.productName || savingSession.current === saveSession.current) return;
    const session = saveSession.current;
    // Viewing an existing snapshot is local restoration, not regeneration or removal.
    if (savedGroceryItem && hasSavedAnalysis) {
      setByNameResult({ ...activeResult, ...restoreSavedAnalysis(savedGroceryItem) });
      return;
    }
    if (savedGroceryItem && !canAttachAnalysis) return;
    savingSession.current = session;
    setSavingGrocery(true);
    setSaveError("");
    try {
      const barcode = result?.barcode?.trim() || undefined;
      let data = savedGroceryItem ? { item: savedGroceryItem, created: false, supportsSavedAnalysisAttachment: true }
        : await apiRequest<{ item?: any; created?: boolean; supportsSavedAnalysisAttachment?: boolean }>('/api/saved-groceries', {
        method: 'POST',
        body: JSON.stringify(scanSavePayload({ ...activeResult, barcode: barcode || activeResult.barcode }, saveSource, companionName ?? undefined)),
        headers: { 'Content-Type': 'application/json' },
      });
      if (saveSession.current !== session) return;
      // Also handle a concurrent first save: POST returns the authoritative existing row.
      if (data.created === false && data.item && !isCompleteIngredientAnalysis(data.item.productMeta?.analysisSnapshot) &&
          isCompleteIngredientAnalysis(activeResult)) {
        if (!data.supportsSavedAnalysisAttachment || !data.item.analysisRevision) {
          throw new Error("Reopen this product before updating its saved analysis.");
        }
        const updated = await apiRequest<{ item: any }>(`/api/saved-groceries/${data.item.id}/analysis-snapshot`, {
          method: 'PATCH',
          body: JSON.stringify({
            expectedAnalysisRevision: data.item.analysisRevision,
            analysis: { ...activeResult, barcode: barcode || activeResult.barcode },
            subjectKind: companionName ? "companion" : "human",
          }),
          headers: { 'Content-Type': 'application/json' },
        });
        data = { ...data, item: { ...data.item, ...updated.item } };
      }
      if (saveSession.current !== session) return;
      if (data.item) queryClient.setQueryData<{ items: any[] }>(['/api/saved-groceries', owner], previous => ({
        ...previous, items: [...(previous?.items ?? []).filter(item => item.id !== data.item.id), data.item],
      }));
      queryClient.invalidateQueries({ queryKey: ['/api/saved-groceries', owner] });
      try { new BroadcastChannel('mpm:grocery-saved').postMessage(null); } catch { /* unavailable */ }
      toast({
        title: data?.created === false ? t('ingredientSheet.toast.alreadySaved') : t('ingredientSheet.toast.savedTitle'),
        description: t('ingredientSheet.toast.savedDesc', { name: activeResult.productName }),
      });
    } catch {
      if (saveSession.current !== session) return;
      setSaveError(t('ingredientSheet.simple.saveUnconfirmed', { defaultValue: "Saving could not be confirmed. Reopen Saved Groceries to check the current result; no newer analysis was intentionally replaced." }));
      queryClient.invalidateQueries({ queryKey: ['/api/saved-groceries', owner] });
      toast({ title: t('ingredientSheet.toast.saveFailTitle'), description: t('ingredientSheet.toast.tryAgain'), variant: 'destructive' });
    } finally {
      if (savingSession.current === session) savingSession.current = null;
      if (saveSession.current === session) setSavingGrocery(false);
    }
  }

  async function handleRemoveFromGroceries() {
    if (!owner || !savedGroceryId || savingSession.current === saveSession.current) return;
    const session = saveSession.current;
    savingSession.current = session; setSavingGrocery(true); setSaveError("");
    try {
      await apiRequest(`/api/saved-groceries/${savedGroceryId}`, { method: 'DELETE' });
      if (saveSession.current !== session) return;
      queryClient.invalidateQueries({ queryKey: ['/api/saved-groceries', owner] });
      try { new BroadcastChannel('mpm:grocery-saved').postMessage(null); } catch { /* unavailable */ }
      toast({ title: t('ingredientSheet.toast.removedTitle'), description: t('ingredientSheet.toast.removedDesc', { name: activeResult!.productName }) });
    } catch {
      if (saveSession.current === session) setSaveError(t('ingredientSheet.toast.removeFailTitle'));
    } finally {
      if (savingSession.current === session) savingSession.current = null;
      if (saveSession.current === session) setSavingGrocery(false);
    }
  }

  async function handleAddProduct(name: string, catalogProduct?: CatalogProductEvidence) {
    if (!onAddProduct) return false;
    const displayName = genericShoppingActionName(name,
      activeResult?.categoryGuidance && name === activeResult.productName);
    try {
      if (await (catalogProduct ? onAddProduct(displayName, catalogProduct) : onAddProduct(displayName)) === false) return false;
      toast({ title: t('ingredientSheet.toast.addedToList'), description: displayName });
      return true;
    } catch {
      toast({
        title: t('ingredientSheet.toast.addFailTitle'),
        variant: "destructive",
      });
      return false;
    }
  }

  const activeResult = byNameResult ?? result;
  const personalFit = parsePersonalFitAssessment(activeResult?.personalFitAssessment);
  const grade = activeResult && !activeResult.gradeUnavailable && !activeResult.categoryGuidance &&
    !activeResult.productNameMissing && savedAnalysisKind !== "recommendation"
    && ((!activeResult.gradeKind && !activeResult.personalFitAssessment) || (personalFit?.status === "assessed" &&
      personalFit.grade === activeResult.alignmentGrade))
    ? GRADE_CONFIG[activeResult.alignmentGrade] ?? null : null;
  const verdictCfg = activeResult ? VERDICT_CONFIG[activeResult.verdictLevel ?? 'caution'] : null;
  const hasOutcomeCards = !!(activeResult?.outcomeCards && activeResult.outcomeCards.length > 0);
  const isByName = activeResult?.analysisMethod === 'by_name';
  // The caller chooses discovery presentation; an empty or conflicting result
  // must not switch grocery discovery back into the full Product Scan UI.
  const catalogDiscoveryOnly = hideCategoryAssessment;
  const isSavedRecommendation = savedAnalysisKind === "recommendation" && savedRecommendationReasons !== undefined;
  const showFrontLabelChoice = !savedAnalysisKind && !!(result?.isFrontLabel && !byNameResult && !byNameLoading);

  const handleAnalyzeByName = async () => {
    if (!result?.productName) return;
    setByNameLoading(true);
    try {
      const data = await apiRequest('/api/biometrics/ingredient-scan-by-name', {
        method: 'POST',
        body: JSON.stringify({ productName: result.productName, ...(!catalogDiscoveryOnly ? { productScan: true } : {}) }),
        headers: { 'Content-Type': 'application/json' },
      }) as { ok: boolean; result: IngredientScanResult };
      if (data.ok && data.result) {
        setByNameResult(data.result);
        // Propagate the refined result to the parent so Save, Last Analysis card,
        // and active scan state all reflect the same grade the user sees here.
        onResultRefined?.(data.result);
      }
    } catch {
      // silently fail — user can retry
    } finally {
      setByNameLoading(false);
    }
  };

  return (
    <IngredientAnalysisTranslation open={open && !companionName} owner={owner} result={activeResult}
      extra={[...(savedRecommendationReasons ?? []), savedRestriction ?? ""]}>
    <AnimatePresence>
      {open && (result || emptyResultContent) && (
        <>
          {!embedded && <motion.div
            key="overlay"
            className="fixed inset-0 bg-black/70 z-40"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />}
          <motion.div
            key="sheet"
            role={embedded ? undefined : "dialog"}
            aria-label={embedded ? undefined : t('ingredientSheet.header.intelligence')}
            className={embedded ? "w-full" : "fixed bottom-0 left-0 right-0 z-50 rounded-t-2xl bg-gradient-to-b from-gray-950 to-black border-t border-white/10 max-h-[90vh] overflow-y-auto"}
            initial={{ y: embedded ? 0 : '100%' }} animate={{ y: 0 }} exit={{ y: embedded ? 0 : '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          >
            <div className="px-4 pt-10 pb-8 max-w-lg mx-auto">
              <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-5" />

              {/* Header */}
              <div className="flex items-center gap-3 mb-4">
                <img
                  src="/icons/ChefMascotLogo.png"
                  alt="Chef"
                  className="w-24 h-24 rounded-full object-cover border-2 border-orange-500/40"
                />
                <div className="flex-1">
                  <p className="text-xs text-orange-400 font-bold uppercase tracking-wide">
                    {companionName ? t('ingredientSheet.header.companionScan') : t('ingredientSheet.header.intelligence')}
                  </p>
                  <h2 className="text-white font-bold text-base leading-tight">
                    {result?.productName || emptyResultTitle || t('ingredientSheet.header.notIdentified')}
                  </h2>
                  {companionName ? (
                    <div className="mt-1 inline-flex items-center gap-1 bg-orange-600/20 border border-orange-500/30 rounded-full px-2 py-0.5">
                      <span className="text-[10px]">🐾</span>
                      <span className="text-orange-300 text-[10px] font-semibold">{t('ingredientSheet.header.scanningFor', { name: companionName })}</span>
                    </div>
                  ) : result?.productName && !catalogDiscoveryOnly ? (
                    <p className="text-[11px] text-white/35 mt-0.5">
                      {isSavedRecommendation
                        ? saveSource === "grocery-coach"
                          ? t('ingredientSheet.simple.savedFromCoach', { defaultValue: "Saved from Grocery Coach" })
                          : t('ingredientSheet.simple.savedRecommendation', { defaultValue: "Saved recommendation" })
                        : showFrontLabelChoice ? t('ingredientSheet.header.frontLabelDetected') : isByName ? t('ingredientSheet.header.byNameAnalysis') : t('ingredientSheet.header.fullAnalysis')}
                    </p>
                  ) : null}
                </div>
                <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!result && emptyResultContent}

              {/* ── PATH 1: Front label detected — show two-path choice ── */}
              {showFrontLabelChoice && result && (
                <motion.div className="space-y-3" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  {/* Product detected card */}
                  <div className="rounded-2xl border border-orange-500/30 bg-orange-500/8 p-5 text-center">
                    <div className="text-3xl mb-2">📦</div>
                    <p className="text-[11px] text-orange-400 font-bold uppercase tracking-wide mb-1">{t('ingredientSheet.header.frontLabelDetected')}</p>
                    <p className="text-base font-bold text-white leading-snug">{result.productName}</p>
                  </div>

                  {/* Primary CTA */}
                  <button
                    onClick={handleAnalyzeByName}
                    className="w-full p-4 rounded-2xl bg-orange-600 text-white font-bold text-base active:scale-[0.98] transition-transform"
                  >
                    {t('ingredientSheet.analyzeThisProduct')}
                  </button>

                  {/* Secondary CTA */}
                  {onRescan && (
                    <button
                      onClick={onRescan}
                      className="w-full p-3.5 rounded-2xl bg-white/8 border border-white/15 text-white/65 font-medium text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                    >
                      <ScanLine className="w-4 h-4" />
                      {t('ingredientSheet.scanIngredientsLabel')}
                    </button>
                  )}

                  {/* Disclaimer */}
                  <p className="text-[11px] text-white/30 text-center leading-relaxed px-2 pt-1">
                    {t('ingredientSheet.analyzeDisclaimer')}
                  </p>
                </motion.div>
              )}

              {/* ── PATH 2: Loading by-name analysis ── */}
              {byNameLoading && result && (
                <motion.div
                  className="flex flex-col items-center justify-center gap-4 py-16"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                >
                  <div className="w-10 h-10 border-2 border-orange-400/40 border-t-orange-400 rounded-full animate-spin" />
                  <div className="text-center">
                    <p className="text-sm font-semibold text-white">{t('ingredientSheet.analyzing', { name: result.productName })}</p>
                    <p className="text-xs text-white/40 mt-1">{t('ingredientSheet.checkingProfile')}</p>
                  </div>
                </motion.div>
              )}

              {/* ── PATH 3: Full result (back-label scan or completed by-name analysis) ── */}
              {!showFrontLabelChoice && !byNameLoading && activeResult && (
                <>
                  <IngredientAnalysisTranslationStatus />
                  {savedAnalysisKind && savedAnalysisKind !== "full" && !isSavedRecommendation && (
                    <section className="rounded-xl border border-white/20 bg-white/5 p-3.5 mb-4">
                      <p className="text-sm font-semibold text-white">
                        {savedAnalysisKind === "recommendation" ? "Saved recommendation" : "Saved historical analysis"}
                      </p>
                      <p className="text-xs text-white/70 mt-1">
                        {savedAnalysisKind === "recommendation"
                          ? "These are the recommendation reasons and criteria saved for this product. A separate Product Scan grade was not saved."
                          : "Only information retained with this older product is shown. Historical details not saved at the time are unavailable."}
                      </p>
                    </section>
                  )}
                  {isSavedRecommendation && <>
                    <Section title={t('ingredientSheet.simple.whyRecommended', { defaultValue: "Why It Was Recommended" })}
                      items={distinctAnalysisText(savedRecommendationReasons.length ? savedRecommendationReasons : [activeResult.overallSummary])} icon="" />
                    {savedAnalysisAction}
                  </>}
                  {!catalogDiscoveryOnly && <p className="text-sm text-white leading-relaxed mb-4" data-testid="analysis-source">
                    {isSavedRecommendation
                      ? t('ingredientSheet.simple.recommendationSource', { defaultValue: "Recommendation based on product knowledge. Check the current label for exact ingredients and nutrition." })
                      : isByName
                      ? t('ingredientSheet.simple.byName', { defaultValue: "By-name analysis · Label not verified. Check the current label." })
                      : t('ingredientSheet.simple.byLabel', { defaultValue: "Ingredient-label analysis · Evidence as recorded at analysis." })}
                  </p>}

                  {/* Scan quality warning */}
                  {!isByName && !activeResult.isFrontLabel && activeResult.ocrConfidenceLow && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 mb-4 flex items-start gap-2.5">
                      <span className="text-base shrink-0 mt-0.5">⚠️</span>
                      <div>
                        <p className="text-xs font-semibold text-amber-300 mb-0.5">{t('ingredientSheet.lowQuality.title')}</p>
                        <p className="text-[11px] text-white/50 leading-snug">{t('ingredientSheet.lowQuality.body')}</p>
                      </div>
                    </div>
                  )}

                  {/* Product name missing — scan completeness prompt */}
                  {!isByName && activeResult.productNameMissing && (
                    <div className="rounded-xl border border-sky-500/25 bg-sky-500/8 p-3.5 mb-4 flex items-start gap-2.5">
                      <span className="text-base shrink-0 mt-0.5">💡</span>
                      <div>
                        <p className="text-xs font-semibold text-sky-300 mb-0.5">{t('ingredientSheet.labelFound.title')}</p>
                        <p className="text-[11px] text-white/50 leading-snug">{t('ingredientSheet.labelFound.body')}</p>
                      </div>
                    </div>
                  )}

                  {/* Grade banner — only shown when a grade was actually calculated */}
                  {!catalogDiscoveryOnly && (activeResult.fallbackUsed && !personalFit?.grade && (!savedAnalysisKind || savedAnalysisKind === "full") ? (
                    <div className="rounded-2xl border border-white/15 bg-white/5 p-4 mb-3 flex items-start gap-3">
                      <div className="text-2xl shrink-0">🔍</div>
                      <div>
                        <p className="font-bold text-sm text-white/80">{activeResult.analysisMethod === "by_name"
                          ? t("Personalized analysis unavailable") : t('ingredientSheet.incomplete.title')}</p>
                        <p className="text-xs text-white/45 mt-1 leading-snug">
                          {activeResult.analysisMethod === "by_name"
                            ? t("Catalog options, when available, are separate from personalized nutritional analysis.")
                            : activeResult.ocrConfidenceLow
                            ? t('ingredientSheet.incomplete.lowImage')
                            : t('ingredientSheet.incomplete.needMore')}
                        </p>
                      </div>
                    </div>
                  ) : grade ? (
                    <div className={`rounded-2xl border p-4 mb-3 flex items-center gap-4 ${grade.bg} shadow-lg ${grade.glow}`}>
                      <div className={`text-6xl shrink-0 font-black leading-none ${grade.color}`}>{activeResult.alignmentGrade}</div>
                      <div className="min-w-0 break-words">
                        <p className="font-bold text-lg text-white">{t(personalFit
                          ? `productPersonalFit.grades.${personalFit.grade}` : grade.descKey)}</p>
                        <p className="mt-1 text-sm text-white leading-relaxed">{t(personalFit
                          ? "productPersonalFit.notice" : "productScanNutritionGradeNotice")}</p>
                        {(activeResult as IngredientScanResult & { gradeReason?: string }).gradeReason?.trim() &&
                          <p className="text-sm text-white mt-1 leading-relaxed">
                            {personalFit ? <ProductPersonalFitReason assessment={personalFit} analysisProfile={activeResult.analysisProfile} />
                              : <ProductScanAssessmentText text={(activeResult as IngredientScanResult & { gradeReason?: string }).gradeReason!} analysisProfile={activeResult.analysisProfile} />}
                          </p>}
                        {activeResult.productScanGradeEvidence?.limitations && (
                          <p className="mt-1 text-sm text-white leading-relaxed">
                            <IngredientAnalysisText text={activeResult.productScanGradeEvidence.limitations} />
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (!savedAnalysisKind || savedAnalysisKind === "full") && !activeResult.fallbackUsed ? (
                    <p className="text-sm text-white leading-relaxed mb-4" data-testid="product-scan-missing-grade">
                      {personalFit ? <ProductPersonalFitReason assessment={personalFit} analysisProfile={activeResult.analysisProfile} />
                        : t('ingredientSheet.simple.noGrade', { defaultValue: "A grade is not available from the information provided." })}
                    </p>
                  ) : null)}

                  {catalogDiscoveryOnly && !activeResult.betterAlternatives?.length && (
                    <p className="text-sm text-white/80 mb-3" role="status" data-testid="catalog-empty">
                      {t('groceryDiscoveryEmpty')}
                    </p>
                  )}
                  {/* Chef verdict */}
                  {!catalogDiscoveryOnly && verdictCfg && activeResult.verdict && (
                    <div className={`rounded-xl border p-3.5 mb-4 flex items-start gap-3 ${verdictCfg.bg}`}>
                      <img src="/icons/ChefMascotLogo.png" alt="" className="w-7 h-7 rounded-full shrink-0 mt-0.5 border border-orange-500/30" />
                      <div className="min-w-0 break-words">
                        <p className="text-sm text-white font-bold uppercase tracking-wide mb-1">
                          {t(verdictCfg.labelKey)}
                        </p>
                        <p className="text-base text-white leading-relaxed">{personalFit?.grade === "D"
                          ? <ProductPersonalFitReason assessment={personalFit} analysisProfile={activeResult.analysisProfile} />
                          : <ProductScanAssessmentText text={activeResult.verdict} analysisProfile={activeResult.analysisProfile} />}</p>
                      </div>
                    </div>
                  )}
                  {savedAnalysisKind === "recommendation" && !isSavedRecommendation && !activeResult.verdict && (
                    <Section title={t('ingredientSheet.simple.recommendation', { defaultValue: "Saved recommendation reasons and criteria" })}
                      items={distinctAnalysisText([activeResult.overallSummary, ...activeResult.ingredientConsiderations])} icon="" />
                  )}
                  {!isSavedRecommendation && savedAnalysisAction}

                  {/* Hard restrictions remain visible even when supporting analysis is collapsed. */}
                  <Section title={t('ingredientSheet.simple.restrictions', { defaultValue: "Important for You" })}
                    items={visibleAnalysisRestrictions(isSavedRecommendation
                      ? { ...activeResult, ingredientConsiderations: savedRecommendationReasons }
                      : catalogDiscoveryOnly ? { ...activeResult, verdict: "", whatMattersMost: [] } : activeResult)} icon="" />
                  {savedRestriction && <p className="text-sm text-amber-200 mb-4"><IngredientAnalysisText text={savedRestriction} /></p>}

                  {/* Four existing, differentiated assessments stay visible above alternatives. */}
                  {!catalogDiscoveryOnly && !hideLegacyScoreCards && activeResult.scoreCards &&
                    <LegacyScoreCardsGrid scoreCards={activeResult.scoreCards} analysisProfile={activeResult.analysisProfile} personalFit={personalFit} />}

                  {recommendationHeader}

                  {/* Better Product Options — always shown immediately after verdict */}
                  {!catalogDiscoveryOnly && activeResult.productScanAlternativeOutcome &&
                    activeResult.productScanAlternativeOutcome !== "available" && (
                    <p role="status" className="text-sm text-white/80" data-testid="product-scan-alternative-status">
                      {t(`productScanAlternatives.${activeResult.productScanAlternativeOutcome}`)}
                    </p>
                  )}
                  {!catalogDiscoveryOnly && activeResult.productScanSearchReport &&
                    activeResult.productScanSearchReport.returned < 3 && (
                    <details className="my-3 rounded-xl border border-orange-500/30 p-3 text-sm text-gray-200"
                      data-testid="product-scan-search-report">
                      <summary className="cursor-pointer text-orange-300">
                        {t("productScanSearch.summary", { count: activeResult.productScanSearchReport.returned })}
                      </summary>
                      <p className="mt-2">{t(`productScanSearch.${activeResult.productScanSearchReport.stopReason}`)}</p>
                      {activeResult.productScanSearchReport.attempts.map((attempt, index) => (
                        <div key={`${attempt.provider}-${index}`} className="mt-3 border-t border-white/15 pt-2">
                          <p>{attempt.category} · {attempt.provider}</p>
                          <p>{t("productScanSearch.attempt", { inspected: attempt.inspected, evaluated: attempt.evaluated })}</p>
                          <p>{t(`productScanSearch.${attempt.stopReason}`, { defaultValue: attempt.stopReason })}</p>
                          {attempt.failure && <p>{t("productScanSearch.failure", {
                            reason: t(`productScanSearch.reasons.${attempt.failure}`, { defaultValue: attempt.failure }),
                          })}</p>}
                          {attempt.exclusions.map((exclusion, n) => (
                            <p key={n} className="mt-1 text-xs text-gray-200">
                              {exclusion.product}: <IngredientAnalysisText text={t(`productScanSearch.reasons.${exclusion.reason}`, { defaultValue: exclusion.reason })} />
                            </p>
                          ))}
                        </div>
                      ))}
                      {!!activeResult.productScanSearchReport.unattemptedPaths.length && (
                        <p className="mt-2">{t("productScanSearch.unattempted")} {activeResult.productScanSearchReport.unattemptedPaths.join(", ")}</p>
                      )}
                    </details>
                  )}
                  <BetterAlternativesSection
                    alternatives={activeResult.betterAlternatives ?? []}
                    query={activeResult.productName}
                    educationalFooter={activeResult.educationalFooter}
                    source={saveSource}
                    subjectKind={companionName ? "companion" : "human"}
                    showEvidenceNote={false}
                    branded={isByName || activeResult.analysisMethod === 'full_product_advisor'}
                    verdictLevel={activeResult.verdictLevel}
                    personalizedAnalysisAvailable={!activeResult.fallbackUsed}
                    onAddToList={onAddProduct ? handleAddProduct : undefined}
                    renderAction={renderRecommendationAction}
                    observationsInDetails={observationsInDetails}
                  />

                  {recommendationFooter}

                  {!catalogDiscoveryOnly && <PillButton aria-expanded={detailsOpen} aria-controls="ingredient-analysis-details" onClick={() => setDetailsOpen(value => !value)}>
                    {t('ingredientSheet.simple.details', { defaultValue: "More Analysis Details" })}
                    {detailsOpen ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
                  </PillButton>}
                  {!catalogDiscoveryOnly && detailsOpen && <div id="ingredient-analysis-details" className="mt-4" data-testid="analysis-details">
                  {activeResult.resolvedFromDb !== undefined && <BarcodeDatabaseBadge resolvedFromDb={activeResult.resolvedFromDb} resolvedName={activeResult.resolvedName} />}
                  {/* Original expanded information stays intact and optional. */}
                  <ProfileFactorsSection factors={activeResult.profileFactorsUsed ?? []} />
                  <WhatMattersMostSection items={primaryAnalysisPoints(activeResult)} />

                  {/* Overall coach summary */}
                  {!primaryAnalysisPoints(activeResult).includes(activeResult.overallSummary) && <div className="rounded-xl border border-white/10 bg-white/5 p-4 mb-4">
                    <p className="text-sm text-white/85 leading-relaxed"><IngredientAnalysisText text={activeResult.overallSummary} /></p>
                  </div>}

                  {/* Protocol Impact summary */}
                  {hasOutcomeCards && <ProtocolImpactSummary cards={activeResult.outcomeCards} />}

                  {/* Protocol Outcome Cards grid */}
                  {hasOutcomeCards && <OutcomeCardsGrid cards={activeResult.outcomeCards} />}

                  {/* Analysis profile — moved to bottom as reference info */}
                  <AnalysisProfileSection items={activeResult.analysisProfile ?? []} />

                  {/* Plain English Decoder */}
                  <IngredientDecoder items={activeResult.ingredientDecoder ?? []} />

                  {/* Ingredient sections */}
                  <Section title={t('ingredientSheet.sections.considerations')} items={activeResult.ingredientConsiderations} icon="🔍" />
                  <Section title={t('ingredientSheet.sections.mayNotAlign')} items={activeResult.mayNotAlignWith} icon="⚠️" />
                  <Section title={t('ingredientSheet.sections.worksWellFor')} items={activeResult.betterFor} icon="✓" />
                  <Section title={t('ingredientSheet.sections.familyNotes')} items={activeResult.householdNotes} icon="🏠" />
                  <Section title={t('ingredientSheet.simple.allPoints', { defaultValue: "Original personalized points" })} items={distinctAnalysisText(activeResult.whatMattersMost ?? [], primaryAnalysisPoints(activeResult))} icon="" />
                  {activeResult.educationalFooter && <p className="text-xs text-white/65 mt-3"><IngredientAnalysisText text={activeResult.educationalFooter} /></p>}
                  {savedContext}

                  {/* Detected ingredients (collapsed) — back-label path only */}
                  {!isByName && activeResult.extractedIngredients.length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-bold uppercase tracking-wide text-white/40 mb-2">📋 {t('ingredientSheet.detectedIngredients')}</p>
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3 max-h-24 overflow-y-auto">
                        <p className="text-xs text-white/40 leading-relaxed">
                          {activeResult.extractedIngredients.join(', ')}
                        </p>
                      </div>
                    </div>
                  )}
                  </div>}

                  {/* Quick Analysis: scan label upgrade CTA */}
                  {isByName && onRescan && (
                    <button
                      onClick={onRescan}
                      className="w-full mt-2 mb-4 p-3.5 rounded-2xl bg-orange-600/15 border border-orange-500/30 text-orange-300 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                    >
                      <ScanLine className="w-4 h-4" />
                      {t('ingredientSheet.scanForVerified')}
                    </button>
                  )}

                  {/* Shopping context action buttons */}
                  {(onAddProduct || onAddAnyway || onSaveForReview) && (
                    <div className="space-y-2 mt-2 mb-4">
                      {/* Direct add — uses productName, no typing required */}
                      {onAddProduct && activeResult.productName && (
                        <button
                          onClick={() => handleAddProduct(activeResult.productName)}
                          className="w-full flex items-center justify-center gap-2 bg-orange-600 rounded-2xl py-3.5 text-white font-semibold text-sm active:scale-[.98] transition-transform"
                        >
                          <ShoppingCart className="w-4 h-4" />
                          {t('ingredientSheet.addNamedToList', { name: activeResult.productName })}
                        </button>
                      )}
                      {/* Legacy fallback: no productName but onAddAnyway exists */}
                      {!onAddProduct && onAddAnyway && (
                        <>
                          <button
                            onClick={onAddAnyway}
                            className="w-full flex items-center justify-center gap-2 bg-orange-600 rounded-2xl py-3.5 text-white font-semibold text-sm active:scale-[.98] transition-transform"
                          >
                            <ShoppingBag className="w-4 h-4" />
                            {t('ingredientSheet.addToList')}
                          </button>
                        </>
                      )}
                      {onSaveForReview && (
                        <button
                          onClick={onSaveForReview}
                          className="w-full flex items-center justify-center gap-1.5 bg-white/8 border border-white/10 rounded-xl py-3 text-white/70 text-sm"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          {t('ingredientSheet.saveScan')}
                        <span className="text-[10px]">{t("Temporary history on this device; not Saved Groceries")}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Save to Groceries */}
                  {!hideSaveAction && activeResult.productName && (
                    <div className="mt-2 mb-4">
                      <button
                        onClick={handleSaveToGroceries}
                        disabled={savingGrocery || !owner || (!!savedGroceryId && !hasSavedAnalysis && !canAttachAnalysis)}
                        className={`w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold border transition-all active:scale-[.98] ${
                          savedGroceryId
                            ? 'bg-orange-500/15 border-orange-500/30 text-orange-300'
                            : 'bg-white/6 border-white/12 text-white/60 hover:border-white/20 hover:text-white/80'
                        } ${savingGrocery ? 'opacity-60 pointer-events-none' : ''}`}
                      >
                        <Bookmark
                          className="w-4 h-4"
                          fill={savedGroceryId ? 'currentColor' : 'none'}
                        />
                        {hasSavedAnalysis
                          ? t('ingredientSheet.simple.viewSaved', { defaultValue: "View Saved Analysis" })
                          : savedGroceryId && canAttachAnalysis
                            ? t('ingredientSheet.simple.updateSaved', { defaultValue: "Update Saved Analysis" })
                            : savedGroceryId ? t('ingredientSheet.savedToGroceries') : t('ingredientSheet.saveToGroceries')}
                      </button>
                      {savedGroceryId && <button type="button" disabled={savingGrocery} onClick={handleRemoveFromGroceries}
                        className="w-full mt-2 rounded-xl py-3 text-sm text-red-300 border border-red-400/25 disabled:opacity-50">
                        {t('ingredientSheet.simple.removeSaved', { defaultValue: "Remove from Saved Groceries" })}
                      </button>}
                      {saveError && <p role="alert" className="text-sm text-amber-200 mt-2">{saveError}</p>}
                    </div>
                  )}

                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
    </IngredientAnalysisTranslation>
  );
}
