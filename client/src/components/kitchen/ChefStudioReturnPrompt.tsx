import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ReturnPromptCard } from "@/components/ReturnPromptCard";
import { useAuth } from "@/contexts/AuthContext";
import { endChefStudioTrip, onChefStudioCompletion, readChefStudioTrip, isCustomerKitchenRoute } from "@/lib/chefStudioTrip";
import { getPlanAddReturnNotice, subscribePlanAddReturnNotice } from "@/lib/planAddReturnNotice";

// Reaching a Studio page means the chef is back; the dashboard or sign-in means
// they chose to leave.
const ENDS_TRIP = /^\/(business-center\/creator-studio|creator-studio|creator\/|dashboard|auth|welcome)/;

/** Offered on each new page of a trip that began in Chef Studio, and on completion. */
export function ChefStudioReturnPrompt() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const [location, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  // Meal-plan confirmations take the same corner and take priority.
  const planNotice = useSyncExternalStore(subscribePlanAddReturnNotice, getPlanAddReturnNotice, () => null);

  useEffect(() => {
    const ends = ENDS_TRIP.test(location) ||
      isCustomerKitchenRoute(location);
    if (ends) endChefStudioTrip();
    setOpen(!ends);
  }, [location]);

  useEffect(() => onChefStudioCompletion(() => setOpen(true)), []);

  const trip = loading ? null : readChefStudioTrip(user?.id);
  if (
    !trip || !open || planNotice ||
    ENDS_TRIP.test(location) ||
    isCustomerKitchenRoute(location)
  ) return null;

  const customerTrip = isCustomerKitchenRoute(trip.route);

  const goBack = () => {
    endChefStudioTrip();
    setOpen(false);
    setLocation(trip.route);
  };

  return (
    <ReturnPromptCard
      testId="chef-studio-return-prompt"
      label={t(customerTrip
        ? "signatureKitchenCustomer.returnTitle"
        : "chefStudioReturn.title")}
      returnLabel={t(customerTrip
        ? "signatureKitchenCustomer.returnButton"
        : "chefStudioReturn.return")}
      stayLabel={t("chefStudioReturn.stay")}
      onReturn={goBack}
      onStay={() => setOpen(false)}
    />
  );
}
