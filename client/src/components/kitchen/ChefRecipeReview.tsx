import { perServingIngredientLine } from "@shared/chefAuthoredRecipe";
import InspirationCaptureModal from "@/components/InspirationCaptureModal";
import { useAuth } from "@/contexts/AuthContext";
import { hasActivePaidSubscription } from "@/lib/subscriptionCheck";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import type { ChefRecipeSource } from "@shared/chefRecipeSource";
import {
  Dialog, DialogContent, DialogTitle
} from "@/components/ui/dialog";

// Not a chefCatalog.errors key, so it displays the translated general failure.
const UNKNOWN_ERROR_CODE = "FAILED";

function RecipeBody({
  source,
  onPersonalize,
}: {
  source: ChefRecipeSource;
  onPersonalize?: (
    recipe: ChefRecipeSource["recipes"][number]
  ) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-5 text-white break-words">
      <h3 className="text-lg font-semibold">{source.title}</h3>

      {source.recipes.map((recipe, index) =>
        recipe.format === "original-text" ? (
          <section key={index} className="space-y-3">
            <p className="text-sm whitespace-pre-wrap">
              {recipe.instructions}
            </p>

            {onPersonalize && (
              <button
                type="button"
                onClick={() => onPersonalize(recipe)}
                className="w-full rounded-xl bg-orange-600 p-3 text-sm font-semibold text-white"
              >
                {t("chefCatalog.personalize")}
              </button>
            )}
          </section>
        ) : (
        <section key={index} className="space-y-3">
          <h4 className="font-semibold">{recipe.name}</h4>
          <p className="text-sm">
            {t("chefCatalog.servings", { count: recipe.servings })}
          </p>

          {recipe.imageUrl && (
            <img src={apiUrl(recipe.imageUrl)} alt={recipe.name}
              className="w-full rounded-xl object-cover aspect-[16/10]" />
          )}

          {recipe.nutritionPerServing && (
            <div className="space-y-2">
              <h5 className="font-semibold text-orange-300">
                {t("chefCatalog.nutritionPerServing")}
              </h5>
              <dl className="grid grid-cols-4 gap-2 text-center text-sm">
                {(["calories", "protein", "carbs", "fat"] as const).map(key => (
                  <div key={key} className="rounded-lg border border-white/15 p-2">
                    <dd className="font-semibold">
                      {Math.round(recipe.nutritionPerServing![key])}{key === "calories" ? "" : "g"}
                    </dd>
                    <dt className="text-xs text-gray-200">{t(`chefCatalog.${key}`)}</dt>
                  </div>
                ))}
              </dl>
            </div>
          )}

          <h5 className="font-semibold text-orange-300">
            {t("chefCatalog.ingredients")}
          </h5>
          <p className="text-xs text-gray-200">
            {t("chefCatalog.wholeRecipeAmounts", { count: recipe.servings })}
          </p>

          <ul className="space-y-1 text-sm">
            {recipe.ingredients.map((ingredient, i) => (
              <li key={i}>
                {typeof ingredient === "string"
                  ? ingredient
                  : [
                      ingredient.amount,
                      ingredient.unit,
                      ingredient.item,
                      ingredient.notes
                    ].filter(v => v !== undefined && v !== "").join(" ")}
              </li>
            ))}
          </ul>

          {!!recipe.equipment?.length && (
            <div className="space-y-2">
              <h5 className="font-semibold text-orange-300">
                {t("chefCatalog.equipment")}
              </h5>
              <ul className="list-disc pl-5 space-y-1 text-sm">
                {recipe.equipment.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <h5 className="font-semibold text-orange-300">
            {t("chefCatalog.instructions")}
          </h5>

          {Array.isArray(recipe.instructions) ? (
            <ol className="list-decimal pl-5 space-y-2 text-sm">
              {recipe.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm whitespace-pre-wrap">
              {recipe.instructions}
            </p>
          )}
          {onPersonalize && (
            <button
              type="button"
              onClick={() => onPersonalize(recipe)}
              className="w-full rounded-xl bg-orange-600 p-3 text-sm font-semibold text-white"
            >
              {t("chefCatalog.personalize")}
            </button>
          )}
        </section>
      ))}

      {source.preparationGuide && (
        <section className="space-y-3">
          <h4 className="font-semibold">
            {source.preparationGuide.title}
          </h4>

          {source.preparationGuide.sections.map((section, i) => (
            <div key={i}>
              <h5 className="font-semibold">{section.heading}</h5>
              <p className="text-sm whitespace-pre-wrap">
                {section.text}
              </p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export function ChefRecipeReview({
  draftId, onPublished
}: {
  draftId: string;
  onPublished: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<ChefRecipeSource | null>(null);
  const [fingerprint, setFingerprint] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(publish: boolean) {
    if (busy || (publish && (!source || !confirmed))) return;

    setBusy(true);
    setError("");

    if (!publish) {
      setOpen(true);
      setSource(null);
      setConfirmed(false);
      setFingerprint("");
    }

    try {
      const response = await fetch(
        apiUrl(`/api/creator/catalog/${draftId}/review`),
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders()
          },
          body: JSON.stringify(
            publish
              ? {
                  action: "publish",
                  fingerprint,
                  confirmOwnership: true
                }
              : { action: "preview" }
          )
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setError(data.code || "FAILED");

        if (data.code === "RECIPE_CHANGED_REVIEW_AGAIN") {
          setSource(null);
          setFingerprint("");
          setConfirmed(false);
        }

        return;
      }

      if (publish) {
        setOpen(false);
        onPublished();
      } else {
        setSource(data.source);
        setFingerprint(data.fingerprint);
      }

    } catch {
      setError(UNKNOWN_ERROR_CODE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => submit(false)}
        className="mt-3 w-full rounded-lg border border-orange-500/40 p-3 text-sm font-semibold text-orange-300"
      >
        {t("chefCatalog.review")}
      </button>

      <Dialog
        open={open}
        onOpenChange={value => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto bg-black text-white border-orange-500/30">
          <DialogTitle>{t("chefCatalog.review")}</DialogTitle>

          {error && (
            <p role="alert" className="text-sm text-orange-300">
              {t(`chefCatalog.errors.${error}`, {
                defaultValue: t("chefCatalog.failed")
              })}
            </p>
          )}

          {busy && <p>{t("common.loading")}</p>}

          {!source && !busy && (
            <button
              onClick={() => submit(false)}
              className="rounded-lg border border-white/20 p-3"
            >
              {t("chefCatalog.reload")}
            </button>
          )}

          {source && (
            <>
              <RecipeBody source={source} />

              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={e => setConfirmed(e.target.checked)}
                  className="mt-1 shrink-0"
                />
                {t("chefCatalog.confirm")}
              </label>

              <button
                disabled={!confirmed || busy}
                onClick={() => submit(true)}
                className="bg-orange-600 rounded-xl p-3 font-semibold disabled:opacity-50"
              >
                {t("chefCatalog.publish")}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ChefPublishedRecipeButton({
  slug, itemId
}: {
  slug: string;
  itemId: string;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { requestUpgrade } = useUpgradeModal();

  const [preparedRecipe, setPreparedRecipe] =
    useState<string | null>(null);

  const [preparedServings, setPreparedServings] = useState<number>();

  const [profileRequired, setProfileRequired] = useState(false);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<ChefRecipeSource | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [chefName, setChefName] = useState("");

  function personalize(
    recipe: ChefRecipeSource["recipes"][number],
    authorName = chefName
  ) {
    if (!hasActivePaidSubscription(user)) {
      setOpen(false);

      requestUpgrade({
        requiredTier: "essential",
        featureName: "Recipe Maker",
      });

      return;
    }

    if (!user?.onboardingCompletedAt) {
      setProfileRequired(true);
      return;
    }

    if (recipe.format === "original-text") {
      setOpen(false);
      setPreparedServings(recipe.servings);
      setPreparedRecipe(recipe.instructions);
      return;
    }

    // Recipe generation works per serving, so send one serving's amounts.
    const ingredients = recipe.ingredients.map(ingredient =>
      perServingIngredientLine(ingredient, recipe.servings)
    );

    const instructions = Array.isArray(recipe.instructions)
      ? recipe.instructions.join("\n")
      : recipe.instructions;

    const text = [
      `Original recipe: ${recipe.name}`,
      `Signature Kitchen: ${authorName}`,
      `The whole recipe makes ${recipe.servings} servings. Amounts below are already divided.`,
      "",
      "Ingredients for ONE serving (do not divide these again):",
      ...ingredients,
      "",
      "Cooking instructions:",
      instructions,
      ...(recipe.equipment?.length
        ? ["", "Equipment:", ...recipe.equipment]
        : []),
    ].join("\n");

    setOpen(false);
    setPreparedServings(recipe.servings);
    setPreparedRecipe(text);
  }

  async function load() {
    setOpen(true);
    setBusy(true);
    setError(false);
    setProfileRequired(false);
    setSource(null);

    try {
      const response = await fetch(
        apiUrl(`/api/kitchens/${encodeURIComponent(slug)}/items/${itemId}`),
        {
          credentials: "include",
          headers: getAuthHeaders()
        }
      );

      if (!response.ok) throw new Error();

      const data = await response.json();
      setSource(data.source);
      setChefName(data.chefName);

      // Ordinary catalog entries contain one reviewed recipe.
      // Open Recipe Maker directly without another confirmation.
      if (data.source?.recipes?.length === 1) {
        personalize(data.source.recipes[0], data.chefName);
      }

    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={load}
        className="mt-2 w-full rounded-lg bg-orange-600 px-2 py-3 text-sm font-semibold text-white"
      >
        {t("signatureKitchenCustomer.cookThis")}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto bg-black text-white border-orange-500/30">
          <DialogTitle>
            {chefName || t("chefCatalog.view")}
          </DialogTitle>

          {busy && <p>{t("common.loading")}</p>}

          {error && (
            <p role="alert">{t("chefCatalog.failed")}</p>
          )}

          {source && (
            <>
              <RecipeBody
                source={source}
                onPersonalize={personalize}
              />

              {profileRequired && (
                <p role="alert" className="text-sm text-orange-200">
                  {t("chefCatalog.profileRequired")}
                </p>
              )}
              <p className="text-sm text-orange-200">
                {t("chefCatalog.original")}
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>

      {preparedRecipe !== null && (
        <InspirationCaptureModal
          open={true}
          initialRecipeText={preparedRecipe}
          initialServings={preparedServings}
          onOpenChange={value => {
            if (!value) setPreparedRecipe(null);
          }}
        />
      )}
    </>
  );
}
