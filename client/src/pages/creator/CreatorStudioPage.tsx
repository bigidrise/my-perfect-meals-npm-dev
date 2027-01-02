import type { ChefRecipeDraft } from "@shared/chefAuthoredRecipe";
import StudioMarketingCenter from "@/components/business/StudioMarketingCenter";
import ChefRewardfulSetup from "@/components/kitchen/ChefRewardfulSetup";
import { makeChefKitchenCode, chefKitchenInvitationPath } from "@shared/chefKitchenCode";
import { ChefRecipeReview } from "@/components/kitchen/ChefRecipeReview";
import InspirationCaptureModal from "@/components/InspirationCaptureModal";
import { ChefRecipeEditor } from "@/components/kitchen/ChefRecipeEditor";
import { hasActivePaidSubscription } from "@/lib/subscriptionCheck";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { ChefStudioMarquee } from "@/components/kitchen/ChefStudioMarquee";
import ChefStudioBranding from "@/components/dashboard/ChefStudioBranding";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { ChefHat, Sparkles, BookOpen, Plus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { startChefStudioTrip } from "@/lib/chefStudioTrip";

interface CatalogMeal {
  id: string;
  title: string;
  description: string | null;
  isPublished: boolean;
  createdAt: string;
}

interface CreatorProfile {
  creatorCategory?: string;
  isVisible?: boolean;
  isActive?: boolean;
  displayName: string;
  bio?: string | null;
  type: string;
  slug: string;
  catalogMeals: CatalogMeal[];
}

// Colors copied from each feature's own card (Lifestyle hub and Dashboard).
const featureGlow = {
  dish: "radial-gradient(120% 120% at 50% 0%, rgba(251,146,60,0.75), rgba(239,68,68,0.35), rgba(0,0,0,0))",
  favorites: "radial-gradient(120% 120% at 50% 0%, rgba(244,63,94,0.5), rgba(244,63,94,0.25), rgba(0,0,0,0))",
  recipe: "radial-gradient(120% 120% at 50% 0%, rgba(203,213,225,0.5), rgba(203,213,225,0.25), rgba(0,0,0,0))",
  craving: "radial-gradient(120% 120% at 50% 0%, rgba(168,85,247,0.6), rgba(236,72,153,0.35), rgba(0,0,0,0))",
};

function FeatureGlow({ color }: { color: string }) {
  return <div aria-hidden className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: color }} />;
}

// Chef Studio leads with Cook from Scratch. The generator cards stay wired up
// but hidden; set to true to show them again.
const SHOW_GENERATOR_CARDS = false;

export default function CreatorStudioPage() {
  const { t } = useTranslation();
  const [location, setLocation] = useLocation();
  const businessEntry = location.startsWith("/business-center/creator-studio");
  const { user } = useAuth();
  const { requestUpgrade } = useUpgradeModal();
  const [recipeMakerOpen, setRecipeMakerOpen] = useState(false);
  const [recipeEditorOpen, setRecipeEditorOpen] = useState(false);
  const [catalogEditorOpen, setCatalogEditorOpen] = useState(false);
  const [chefDraft, setChefDraft] = useState<ChefRecipeDraft | null>(null);

  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const leaveStudio = () => startChefStudioTrip(user?.id, location);

  useEffect(() => {
    document.title = "Creator Studio — My Perfect Meals";
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  useEffect(() => {
    if (!user?.isCreator) return;
    fetch(apiUrl("/api/creator/me"), { headers: getAuthHeaders() })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data) setProfile(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user]);

  if (!user?.isCreator) {
    setLocation(businessEntry ? "/business-center/creator-studio/start" : "/creator/start");
    return null;
  }

  const displayName = profile?.displayName || user.creatorDisplayName || "Your Studio";
  const catalogMeals = profile?.catalogMeals || [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="min-h-screen bg-gradient-to-br from-black via-orange-950/20 to-black pb-24"
    >
      <div className="px-4 max-w-lg mx-auto" style={{ paddingTop: "max(3rem, calc(env(safe-area-inset-top, 0px) + 12px))" }}>

        <div className="relative mb-3 overflow-hidden rounded-2xl border border-orange-500/20">
          <ChefStudioMarquee displayName={displayName} />
        </div>
        <div className="mb-6">
          <div className="flex items-center gap-2">
            <ChefHat className="h-4 w-4 text-orange-400" />
            <span className="text-xs text-orange-300 font-medium uppercase tracking-wider">Creator Studio</span>
          </div>
          {profile?.bio && (
            <p className="mt-2 text-sm text-white/90 whitespace-pre-wrap break-words">
              {profile.bio}
            </p>
          )}
        </div>



        {profile && (
          <ChefStudioBranding
            key={profile.slug}
            displayName={profile.displayName}
            bio={profile.bio}
            onSaved={branding => {
              setProfile(current => current
                ? { ...current, ...branding }
                : current
              );
            }}
          />
        )}

        {profile?.isActive && (
          profile.creatorCategory === "chef_kitchen" ||
          profile.type === "chef" ||
          profile.type === "baker"
        ) && (
          <button
            type="button"
            onClick={() => {
              if (!hasActivePaidSubscription(user)) {
                requestUpgrade({
                  requiredTier: "essential",
                  featureName: "Recipe Catalog",
                });
                return;
              }
              setCatalogEditorOpen(true);
            }}
            className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl p-4 text-sm font-semibold text-white border border-teal-300/50 transition-all hover:brightness-110"
          style={{ backgroundImage: "radial-gradient(ellipse at center, rgba(255,255,255,0.20), transparent 70%), linear-gradient(100deg, #064e3b, #0f766e, #064e3b)", boxShadow: "0 0 16px rgba(45,212,191,0.25)" }}
          >
            <Plus className="h-5 w-5" />
            {t("chefDirectRecipe.title")}
          </button>
        )}

        <div className="relative mb-4">
        <FeatureGlow color={featureGlow.recipe} />
        <section className="relative rounded-xl border border-[#CBD5E1]/30 bg-gradient-to-r from-black via-[#1d1f22] to-black p-4 space-y-3">
          <BookOpen className="h-6 w-6 text-[#CBD5E1]" />
          <div>
            <h2 className="text-2xl font-bold leading-tight text-white">
              {t("chefWorkspace.cookFromScratch")}
            </h2>
            <p className="mt-1 text-xs font-medium uppercase tracking-wider text-[#CBD5E1]">
              {t("chefWorkspace.recipeMakerLabel")}
            </p>
          </div>
          <p className="text-sm text-gray-200">
            {t("chefWorkspace.recipeMakerDescription")}
          </p>

          <button
            type="button"
            onClick={() => {
              if (!hasActivePaidSubscription(user)) {
                requestUpgrade({
                  requiredTier: "essential",
                  featureName: "Recipe Maker",
                });
                return;
              }
              setRecipeMakerOpen(true);
            }}
            className="w-full rounded-lg bg-slate-600 px-3 py-3 text-white font-semibold text-sm"
          >
            {t("chefWorkspace.startCookFromScratch")}
          </button>
        </section>
        </div>

          <div className="relative mb-4">
          <FeatureGlow color={featureGlow.favorites} />
          <div className="relative h-full rounded-xl border border-rose-500/30 bg-gradient-to-r from-black via-rose-950/30 to-black p-4 space-y-3">
            <BookOpen className="h-6 w-6 text-rose-400" />
            <h2 className="font-semibold text-white">
              {t("chefWorkspace.favorites")}
            </h2>
            <p className="text-sm text-gray-200">
              {t("chefWorkspace.favoritesDescription")}
            </p>
            <button
              type="button"
              onClick={() => { leaveStudio(); setLocation(
                `/saved-meals?from=${encodeURIComponent(location)}`
              ); }}
              className="w-full rounded-lg bg-rose-700 px-3 py-3 text-white font-semibold text-sm"
            >
              {t("chefWorkspace.openFavorites")}
            </button>
          </div>
          </div>

        {SHOW_GENERATOR_CARDS && (
        <div className="mb-4">
          <div className="relative">
          <FeatureGlow color={featureGlow.dish} />
          <div className="relative h-full rounded-xl border border-orange-400/30 bg-gradient-to-r from-black via-orange-950/40 to-black p-4 space-y-3">
            <ChefHat className="h-6 w-6 text-orange-400" />
            <h2 className="font-semibold text-white">
              {t("chefWorkspace.createDish")}
            </h2>
            <p className="text-sm text-gray-200">
              {t("chefWorkspace.createDishDescription")}
            </p>
            <button
              type="button"
              disabled={!profile?.slug}
              onClick={() => { if (!profile?.slug) return; leaveStudio(); setLocation(
                `/lifestyle/create-a-dish?kitchen=${encodeURIComponent(profile.slug)}`
              ); }}
              className="w-full rounded-lg bg-orange-600 px-3 py-3 text-white font-semibold text-sm disabled:opacity-50"
            >
              {t("chefWorkspace.startCreating")}
            </button>
          </div>
          </div>
        </div>
        )}

        {catalogEditorOpen && (
          <ChefRecipeEditor
            open={catalogEditorOpen}
            onOpenChange={setCatalogEditorOpen}
            initialDraft={{
              title: "",
              servings: null,
              ingredients: [],
              instructions: [],
              equipment: [],
            }}
            onCatalogSaved={entry => {
              setProfile(current => current ? {
                ...current,
                catalogMeals: [
                  entry,
                  ...current.catalogMeals.filter(item => item.id !== entry.id),
                ],
              } : current);
            }}
          />
        )}

        {chefDraft && recipeEditorOpen && <ChefRecipeEditor
          open={recipeEditorOpen}
          initialDraft={chefDraft}
          onAnother={() => {
            setRecipeEditorOpen(false);
            setRecipeMakerOpen(true);
          }}
          onOpenChange={setRecipeEditorOpen}
          onOpenFavorites={() => { setRecipeEditorOpen(false); leaveStudio(); setLocation(
            `/saved-meals?from=${encodeURIComponent(location)}`
          ); }}
        />}

        {recipeMakerOpen && <InspirationCaptureModal
          open={recipeMakerOpen}
          onOpenChange={setRecipeMakerOpen}
          onChefDraft={draft => {
            setChefDraft(draft);
            setRecipeMakerOpen(false);
            setRecipeEditorOpen(true);
          }}
        />}



        {profile?.isActive && profile.isVisible && (
          profile.creatorCategory === "chef_kitchen" ||
          profile.type === "chef" ||
          profile.type === "baker"
        ) && makeChefKitchenCode(profile.slug) && (
          <section
            data-testid="chef-kitchen-sharing"
            className="rounded-xl border border-orange-500/30 bg-black/60 p-4 mb-4 space-y-3"
          >
            <h2 className="text-base font-semibold text-white">
              {t("chefKitchenSharing.heading")}
            </h2>

            <p className="text-sm text-white">
              {t("chefKitchenSharing.description")}
            </p>

            <label className="block text-sm font-semibold text-orange-300">
              {t("chefKitchenSharing.productCode")}
              <input
                readOnly
                value={makeChefKitchenCode(profile.slug) || ""}
                onFocus={event => event.currentTarget.select()}
                className="mt-2 w-full rounded-lg bg-white/10 border border-white/20 p-3 text-white font-mono"
              />
            </label>

            <label className="block text-sm font-semibold text-orange-300">
              {t("chefKitchenSharing.invitationLink")}
              <input
                readOnly
                value={new URL(
                  chefKitchenInvitationPath(profile.slug),
                  window.location.origin
                ).href}
                onFocus={event => event.currentTarget.select()}
                className="mt-2 w-full rounded-lg bg-white/10 border border-white/20 p-3 text-white text-sm"
              />
            </label>

            <p className="text-sm text-white">
              {t("chefKitchenSharing.attribution")}
            </p>
          </section>
        )}

        {profile && (
          profile.type === "chef" ||
          profile.type === "baker"
        ) && (
          <details
            data-testid="chef-studio-training"
            data-walkthrough-target="chef-studio-training"
            className="rounded-xl border border-orange-500/30 bg-black/60 p-4 mb-4 text-white"
          >
            <summary className="cursor-pointer text-base font-semibold">
              {t("chefStudioTraining.heading")}
            </summary>

            <div className="mt-4 space-y-4">
              <p className="text-sm leading-relaxed">
                {t("chefStudioTraining.intro")}
              </p>

              {[
                "setup",
                "import",
                "publish",
                "personalize",
                "referrals",
                "marketing"
              ].map(topic => (
                <section
                  key={topic}
                  className="border-t border-white/15 pt-3"
                >
                  <h3 className="font-semibold text-orange-300 text-sm mb-1">
                    {t(`chefStudioTraining.${topic}.title`)}
                  </h3>
                  <p className="text-sm text-white leading-relaxed">
                    {t(`chefStudioTraining.${topic}.description`)}
                  </p>
                </section>
              ))}
            </div>
          </details>
        )}


        {profile?.isActive && (
          profile.creatorCategory === "chef_kitchen" ||
          profile.type === "chef" ||
          profile.type === "baker"
        ) && <ChefRewardfulSetup />}


        {profile?.isActive && (
          profile.creatorCategory === "chef_kitchen" ||
          profile.type === "chef" ||
          profile.type === "baker"
        ) && <StudioMarketingCenter />}

        {/* Section 1 — Create in your style */}
        {SHOW_GENERATOR_CARDS && (
        <div className="relative mb-4">
        <FeatureGlow color={featureGlow.craving} />
        <div className="relative bg-gradient-to-r from-black via-purple-950/30 to-black border border-pink-400/30 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="h-4 w-4 text-orange-400" />
            <h2 className="text-sm font-semibold text-white">Create in Your Style</h2>
          </div>
          <p className="text-xs text-white/60 mb-4 leading-relaxed">
            Generate meals through the Craving Creator — every result is styled to your system's techniques, flavors, and voice.
          </p>
          <button
            onClick={() => { leaveStudio(); setLocation("/craving-creator-landing"); }}
            className="flex w-full items-center justify-center gap-2 px-3 py-3 rounded-lg bg-purple-700 active:bg-purple-800 text-white text-sm font-semibold transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Open Craving Creator
          </button>
        </div>
        </div>
        )}

        {/* Section 2 — Saved Meals */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <BookOpen className="h-4 w-4 text-orange-400" />
            <h2 className="text-sm font-semibold text-white">{t("chefWorkspace.catalogTitle")}</h2>
            {catalogMeals.length > 0 && (
              <span className="ml-auto text-xs text-white/40">{catalogMeals.length} meal{catalogMeals.length !== 1 ? "s" : ""}</span>
            )}
          </div>

          {loading ? (
            <div className="py-8 text-center text-white/30 text-sm">Loading…</div>
          ) : catalogMeals.length === 0 ? (
            <div className="py-8 text-center">
              <div className="p-3 rounded-xl bg-white/5 w-fit mx-auto mb-3">
                <Plus className="h-5 w-5 text-white/30" />
              </div>
              <p className="text-sm text-white/50 font-medium mb-1">{t("chefWorkspace.catalogEmpty")}</p>
              <p className="text-xs text-white/30 leading-relaxed max-w-[220px] mx-auto">
                {t("chefWorkspace.catalogHint")}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {catalogMeals.map(meal => (
                <div key={meal.id} className="flex items-start gap-3 p-3 rounded-lg bg-white/5 border border-white/10">
                  <div className="p-1.5 rounded-md bg-orange-500/20 flex-shrink-0 mt-0.5">
                    <ChefHat className="h-3 w-3 text-orange-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white break-words">{meal.title}</p>
                    {!meal.isPublished && (
                      <ChefRecipeReview
                        draftId={meal.id}
                        onPublished={() => setProfile(previous =>
                          previous ? {
                            ...previous,
                            catalogMeals: previous.catalogMeals.map(item =>
                              item.id === meal.id
                                ? { ...item, isPublished: true }
                                : item
                            )
                          } : previous
                        )}
                      />
                    )}

                    <p className="text-xs text-orange-300 mt-1">
                      {meal.isPublished ? t("chefWorkspace.catalogEntry") : t("chefWorkspace.privateDraft")}
                    </p>
                    {meal.description && (
                      <p className="text-xs text-white/50 mt-0.5 line-clamp-2">{meal.description}</p>
                    )}
                    <p className="text-[10px] text-white/30 mt-1">
                      {new Date(meal.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </motion.div>
  );
}
