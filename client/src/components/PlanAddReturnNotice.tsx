import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { useProClient } from "@/contexts/ProClientContext";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { ReturnPromptCard } from "@/components/ReturnPromptCard";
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
    <ReturnPromptCard
      testId="plan-add-return-notice"
      label={t("Added to Meal Plan!")}
      status={notice.wasReplaced ? t("Meal Replaced!") : t("Added to Meal Plan!")}
      returnLabel={t("Return to {{feature}}", {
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
      stayLabel={t("Stay Here")}
      onReturn={returnToSource}
      onStay={clearPlanAddReturnNotice}
    />
  );
}
