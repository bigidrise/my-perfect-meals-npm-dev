import { useAuth } from "@/contexts/AuthContext";
import { startChefStudioTrip } from "@/lib/chefStudioTrip";
import { ChefStudioMarquee } from "@/components/kitchen/ChefStudioMarquee";
import { ChefPublishedRecipeButton } from "@/components/kitchen/ChefRecipeReview";
import { useTranslation } from "react-i18next";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect } from "react";
import { useLocation, useRoute } from "wouter";
import { motion } from "framer-motion";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { PillButton } from "@/components/ui/pill-button";
import {
  ChefHat, Sparkles, BookOpen,
} from "lucide-react";

type KitchenProfile = {
  slug: string;
  displayName: string;
  bio: string | null;
  logoUrl: string | null;
  heroImageUrl: string | null;
  brandingImageUrl: string | null;
  isFeatured: boolean;
  isActive: boolean;
  isAdmin: boolean;
  creatorCategory: string;
  cuisineTypes: string[];
  flavorProfiles: string[];
  techniques: string[];
  primaryColor: string | null;
  accentColor: string | null;
};

type SignatureItem = {
  hasReviewedRecipe?: boolean;
  id: string;
  kind: "dish" | "sauce" | "beverage" | "snack" | "recipe";
  title: string;
  subtitle: string | null;
  description: string | null;
  mediaUrl: string | null;
  tags: string[];
  techniques: string[];
  isFeatured: boolean;
};

type CollectionItem = {
  id: string;
  kind: string;
  title: string;
  subtitle: string | null;
  mediaUrl: string | null;
};

type SignatureCollection = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  coverMediaUrl: string | null;
  isFeatured: boolean;
  items: CollectionItem[];
};

function FeatureGlow({ color }: { color: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70"
      style={{ background: color }}
    />
  );
}

export default function SignatureKitchenPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [, params] = useRoute<{ slug: string }>("/kitchen/:slug");
  const slug = params?.slug ?? "";
  const [kitchen, setKitchen] = useState<KitchenProfile | null>(null);
  const [items, setItems] = useState<SignatureItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [alphabetical, setAlphabetical] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState("");
  const [collections, setCollections] = useState<SignatureCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!slug) return;
    setCatalogOpen(false);
    setSelectedCollection("");
    setCatalogSearch("");
    setNotFound(false);
    setItems([]);
    setCollections([]);
    window.scrollTo({ top: 0, behavior: "instant" });

    const load = async () => {
      setLoading(true);
      try {
        const [profileRes, itemsRes, collectionsRes] = await Promise.all([
          fetch(apiUrl(`/api/kitchens/${slug}`), { headers: getAuthHeaders() }),
          fetch(apiUrl(`/api/kitchens/${slug}/items`), { headers: getAuthHeaders() }),
          fetch(apiUrl(`/api/kitchens/${slug}/collections`), { headers: getAuthHeaders() }),
        ]);

        if (!profileRes.ok) { setNotFound(true); return; }
        const data = await profileRes.json();
        setKitchen(data);
        document.title = `${data.displayName} | My Perfect Meals`;

        if (itemsRes.ok) {
          const itemsData = await itemsRes.json();
          setItems(itemsData.items ?? []);
        }
        if (collectionsRes.ok) {
          const collData = await collectionsRes.json();
          setCollections(collData.collections ?? []);
        }
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-white/40 text-sm">Loading kitchen…</div>
      </div>
    );
  }

  if (notFound || !kitchen) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 px-4">
        <ChefHat className="h-12 w-12 text-white/20" />
        <p className="text-white/40 text-sm text-center">This kitchen isn't available yet.</p>
        <PillButton onClick={() => setLocation("/lifestyle")}><BackNavigationLabel label="Back to Lifestyle" /></PillButton>
      </div>
    );
  }

  const publishedRecipes = items.filter(
    item => item.hasReviewedRecipe
  );

  const selected = collections.find(
    collection => collection.id === selectedCollection
  );

  const allItems = publishedRecipes.filter(item =>
    (!selected || selected.items.some(entry => entry.id === item.id)) &&
    item.title.toLowerCase().includes(
      catalogSearch.trim().toLowerCase()
    )
  ).sort((a, b) =>
    alphabetical
      ? a.title.localeCompare(b.title)
      : Number(b.isFeatured) - Number(a.isFeatured)
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="min-h-screen bg-gradient-to-br from-black via-orange-950/20 to-black pb-24"
    >
      <div className="px-4 pt-12 max-w-lg mx-auto">

        <div className="relative mb-4 overflow-hidden rounded-2xl border border-orange-500/20">
          <ChefStudioMarquee displayName={kitchen.displayName} />
        </div>

        {kitchen.isAdmin && !kitchen.isActive && (
          <div className="mb-4 rounded-xl bg-amber-500/10 border border-amber-400/30 px-4 py-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
            <p className="text-sm text-amber-300">
              {t("signatureKitchenCustomer.preview")}
            </p>
          </div>
        )}

        {kitchen.bio && (
          <p className="mb-4 text-sm text-white/90 whitespace-pre-wrap">
            {kitchen.bio}
          </p>
        )}

        <details
          data-walkthrough-target="signature-kitchen-guide"
          className="mb-4 rounded-xl p-4 bg-black/50 border border-orange-500/25"
        >
          <summary className="cursor-pointer text-white font-semibold">
            {t("signatureKitchenGuide.heading")}
          </summary>
          <ol className="mt-3 list-decimal pl-5 space-y-2 text-sm text-gray-200">
            {["step1", "step2", "step3", "step4"].map(key => (
              <li key={key}>
                {t(`signatureKitchenCustomer.${key}`)}
              </li>
            ))}
          </ol>
        </details>

        <div className="relative mb-4">
          <FeatureGlow color="radial-gradient(120% 120% at 50% 0%, rgba(251,146,60,0.5), rgba(239,68,68,0.25), transparent)" />

          <section className="relative rounded-xl border border-orange-400/30 bg-gradient-to-r from-black via-orange-950/40 to-black p-4 space-y-3">
            <BookOpen className="h-6 w-6 text-orange-300" />

            <h2 className="font-semibold text-white">
              {t("signatureKitchenCustomer.catalog")}
            </h2>

            <p className="text-sm text-gray-200">
              {t("signatureKitchenCustomer.description")}
            </p>

            <button
              type="button"
              aria-expanded={catalogOpen}
              onClick={() => setCatalogOpen(value => !value)}
              className="w-full rounded-lg bg-orange-600 px-3 py-3 text-white font-semibold text-sm"
            >
              {t(catalogOpen
                ? "signatureKitchenCustomer.closeCatalog"
                : "signatureKitchenCustomer.openCatalog")}
            </button>

            {catalogOpen && (
              <div className="space-y-3 pt-2">
                {publishedRecipes.length > 0 ? (
                  <>
                    {collections.length > 0 && (
                      <select
                        aria-label={t("signatureKitchenCustomer.catalog")}
                        value={selectedCollection}
                        onChange={e => setSelectedCollection(e.target.value)}
                        className="w-full rounded-lg bg-black border border-white/20 p-3 text-sm text-white"
                      >
                        <option value="">
                          {t("signatureKitchenCustomer.allRecipes")}
                        </option>
                        {collections.map(collection => (
                          <option key={collection.id} value={collection.id}>
                            {collection.title}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex gap-2">
                      <input
                        aria-label={t("chefCatalog.search")}
                        placeholder={t("chefCatalog.search")}
                        value={catalogSearch}
                        onChange={e => setCatalogSearch(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg bg-black border border-white/20 p-3 text-sm text-white"
                      />
                      <button
                        type="button"
                        aria-pressed={alphabetical}
                        onClick={() => setAlphabetical(value => !value)}
                        className="rounded-lg border border-white/20 px-3 text-sm text-white"
                      >
                        {alphabetical ? t("chefCatalog.featured") : "A–Z"}
                      </button>
                    </div>

                    {allItems.length === 0 && (
                      <p className="text-sm text-gray-200">
                        {t("chefCatalog.noMatches")}
                      </p>
                    )}

                    {allItems.map(item => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-white/15 bg-black/50 p-3"
                      >
                        <p className="text-white font-semibold text-sm">
                          {item.title}
                        </p>
                        <ChefPublishedRecipeButton
                          slug={slug}
                          itemId={item.id}
                        />
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="text-sm text-gray-200 py-3">
                    {t("signatureKitchenCustomer.empty")}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="relative mb-4">
          <FeatureGlow color="radial-gradient(120% 120% at 50% 0%, rgba(244,63,94,0.5), rgba(244,63,94,0.25), rgba(0,0,0,0))" />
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
              onClick={() => {
                startChefStudioTrip(
                  user?.id,
                  `/kitchen/${slug}`
                );
                setLocation("/saved-meals");
              }}
              className="w-full rounded-lg bg-rose-700 px-3 py-3 text-white font-semibold text-sm"
            >
              {t("chefWorkspace.openFavorites")}
            </button>
          </div>
        </div>

      </div>
    </motion.div>
  );
}
