import type { GetawayAvailability, GetawayLocalizedMessage } from "@shared/getawayAvailability";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { getawayProtectedEnglish, resolveGetawayLocalizedMessage } from "@shared/getawayProtectedMessages";
import { usePreferenceDisplay } from "@/lib/preferenceDisplay";

export default function GetawayAvailabilityNotice({ availability }: {
  availability: GetawayAvailability;
}) {
  const { t, i18n } = useConsumerCopy();
  const { getCuisinePreferenceDisplay, getDietPreferenceDisplay } = usePreferenceDisplay();
  const language = (i18n.resolvedLanguage || i18n.language || "en")
    .split("-")[0].toLowerCase();

  const legacySummary = () => {
    if (language === "en") return availability.summary;

    switch (availability.status) {
      case "location_required":
        return t("getawayAvailability.locationRequired");
      case "listings_found":
        return t("getawayAvailability.legacyListingsFound");
      case "no_matches_found":
        return t("getawayAvailability.legacyNoMatches");
      default:
        return t("getawayAvailability.legacyUnavailable");
    }
  };
  const cuisine = availability.preferences.cuisine;
  const preferences = [
    ...(cuisine ? [getCuisinePreferenceDisplay(cuisine)] : []),
    ...availability.preferences.diets
      .filter(diet => diet.trim())
      .map(diet => getDietPreferenceDisplay(diet)),
  ];

  const preferenceLabel = preferences.join(" · ") ||
    t("getawayAvailability.defaultPreferences");

  const localizeMessage = (
    message: GetawayLocalizedMessage | undefined,
    fallback: string,
  ): string => {
    if (!message) return fallback;

    const location = message.params?.location;
    const items = message.params?.items;

    switch (message.key) {
      case "getawayAvailability.locationRequired":
        return t("getawayAvailability.locationRequired", { defaultValue: fallback });

      case "getawayAvailability.menuUnverified":
        return t("getawayAvailability.menuUnverified", { defaultValue: fallback });

      case "getawayAvailability.menuOutdated":
        return t("getawayAvailability.menuOutdated", { defaultValue: fallback });

      case "getawayAvailability.menuNoConfirmedItems":
        return t("getawayAvailability.menuNoConfirmedItems", { defaultValue: fallback });

      case "getawayAvailability.listingsUnavailable":
        return typeof location === "string" && location.trim()
          ? t("getawayAvailability.listingsUnavailable", { location, defaultValue: fallback })
          : fallback;

      case "getawayAvailability.searchUnavailable":
        return typeof location === "string" && location.trim()
          ? t("getawayAvailability.searchUnavailable", { location, defaultValue: fallback })
          : fallback;

      case "getawayAvailability.noMatches":
        return typeof location === "string" && location.trim()
          ? t("getawayAvailability.noMatches", {
              location, preferences: preferenceLabel, defaultValue: fallback,
            })
          : fallback;

      case "getawayAvailability.noMatchesWithAlternatives":
        return typeof location === "string" && location.trim()
          ? t("getawayAvailability.noMatchesWithAlternatives", {
              location, preferences: preferenceLabel, defaultValue: fallback,
            })
          : fallback;

      case "getawayAvailability.listingsFound":
        return typeof location === "string" && location.trim()
          ? t("getawayAvailability.listingsFound", {
              location, preferences: preferenceLabel, defaultValue: fallback,
            })
          : fallback;

      case "getawayAvailability.menuCandidates":
        return typeof items === "string" && items.trim()
          ? resolveGetawayLocalizedMessage(
              language,
              { key: "getawayAvailability.menuCandidates", params: { items } },
              getawayProtectedEnglish["getawayAvailability.menuCandidates"].replace("{{items}}", () => items),
            )
          : fallback;

      default:
        return fallback;
    }
  };

  const showSummary = availability.status !== "listings_found" || availability.restaurants.length === 0;

  return (
    <section
      aria-label={t("Possible dining listings")}
      className="rounded-2xl border border-orange-500/20 bg-black/40 px-4 py-4"
    >
      <h3 className="text-base lg:text-sm font-bold text-white">{t("Possible dining listings")}</h3>
      <p className="mt-1 text-sm lg:text-xs leading-relaxed text-amber-100/80">
        {t("Location and menu need confirmation.")}
      </p>
      {showSummary && (
        <p className="mt-3 text-base lg:text-sm leading-relaxed text-white">{localizeMessage(availability.summaryMessage, legacySummary())}</p>
      )}

      {preferences.length > 0 && (
        <p className="mt-2 text-sm lg:text-xs text-white">
          {t("Preferences considered: {{preferences}}", { preferences: preferences.join(" · ") })}
        </p>
      )}

      {availability.restaurants.length > 0 && (
        <ul className="mt-3 divide-y divide-white/10">
          {availability.restaurants.map((restaurant, index) => {
            const isRepetitiveUnverifiedNote =
              restaurant.menuStatus === "unverified" &&
              restaurant.menuMessage?.key === "getawayAvailability.menuUnverified";
            const showMenuNote = !isRepetitiveUnverifiedNote && Boolean(restaurant.menuNote || restaurant.menuMessage);
            return (
              <li key={`${restaurant.name}-${index}`} className="py-3 first:pt-0 last:pb-0">
                <p className="text-base lg:text-sm font-semibold text-white">{restaurant.name}</p>
                {restaurant.address && (
                  <p className="mt-0.5 text-sm lg:text-xs text-white">{restaurant.address}</p>
                )}
                {showMenuNote && (
                  <p className="mt-1 text-sm lg:text-xs leading-relaxed text-orange-100/75">
                    {localizeMessage(
                      restaurant.menuMessage,
                      language === "en"
                        ? restaurant.menuNote
                        : resolveGetawayLocalizedMessage(
                            language,
                            { key: "getawayAvailability.legacyMenuNotice" },
                            getawayProtectedEnglish["getawayAvailability.legacyMenuNotice"],
                          ),
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
