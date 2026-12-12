import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { useProClient } from "@/contexts/ProClientContext";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import {
  matchesPlanAddDestination,
  getPlanAddReturnNotice,
  subscribePlanAddReturnNotice,
  clearPlanAddReturnNotice,
} from "@/lib/planAddReturnNotice";

export function PlanAddReturnNotice() {
  const { t } = useConsumerCopy();
  const { user, loading } = useAuth();
  const household = useHousehold();
  const { isProCareMode } = useProClient();
  const [location, setLocation] = useLocation();
  const search = useSearch();

  const notice = useSyncExternalStore(
    subscribePlanAddReturnNotice,
    getPlanAddReturnNotice,
    () => null,
  );

  const subjectId = household.isHousehold
    ? household.activeProfileId || user?.id
    : user?.id;

  const contextReady = !loading && !household.loading;

  const matchesSubject = Boolean(
    notice &&
    user?.id === notice.ownerId &&
    subjectId === notice.subjectId &&
    !isProCareMode
  );

  useEffect(() => {
    if (notice && contextReady && !matchesSubject) {
      clearPlanAddReturnNotice();
    }
  }, [notice, contextReady, matchesSubject]);

  if (
    !notice ||
    !contextReady ||
    !matchesSubject ||
    !matchesPlanAddDestination(notice.destinationRoute, `${location.split("?")[0]}${search ? `?${search}` : ""}`)
  ) return null;

  const returnToSource = () => {
    const route = notice.sourceRoute;
    clearPlanAddReturnNotice();
    setLocation(route);
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-3 z-[90] flex justify-end sm:left-auto sm:right-4"
      style={{
        bottom: "calc(var(--bottom-nav-height, 64px) + var(--safe-bottom, 0px) + 68px)",
      }}
    >
      <section
        aria-label={t("Added to Meal Plan!")}
        className="pointer-events-auto w-fit max-w-full rounded-xl border border-white/20 bg-black/95 p-4 text-white shadow-xl backdrop-blur-xl sm:max-w-[390px]"
        data-testid="plan-add-return-notice"
      >
        <p role="status" className="mb-3 text-sm font-semibold text-white">
          {notice.wasReplaced
            ? t("Meal Replaced!")
            : t("Added to Meal Plan!")}
        </p>
        <div className="flex flex-wrap items-stretch gap-2">
          <button
            type="button"
            onClick={returnToSource}
            className="min-h-11 flex-1 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-green-400 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {t("Return to {{feature}}", {
              feature: {
                "Athletes Beverage Creator": t("Athletes Beverage Creator"),
                "Beverage Creator": t("Beverage Creator"),
                "Chef's Kitchen": t("Chef's Kitchen"),
                "Craving Creator": t("Craving Creator"),
                "Create a Dish": t("Create a Dish"),
                "Dessert Creator": t("Dessert Creator"),
                "Fast Food": t("Fast Food"),
                "Favorites": t("Favorites"),
                "Find Meals Near Me": t("Find Meals Near Me"),
                "Fridge Rescue": t("Fridge Rescue"),
                "My Perfect Gatherings": t("My Perfect Gatherings"),
                "My Perfect Getaway": t("My Perfect Getaway"),
                "My Perfect Menu": t("My Perfect Menu"),
                "Restaurant Guide": t("Restaurant Guide"),
                "Sushi Creator": t("Sushi Creator"),
              }[notice.sourceFeature],
            })}
          </button>
          <button
            type="button"
            onClick={clearPlanAddReturnNotice}
            className="min-h-11 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-red-400 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {t("Stay Here")}
          </button>
        </div>
      </section>
    </div>
  );
}
