import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { endChefStudioTrip, onChefStudioCompletion, readChefStudioTrip } from "@/lib/chefStudioTrip";
import { getPlanAddReturnNotice, subscribePlanAddReturnNotice } from "@/lib/planAddReturnNotice";

// Reaching a Studio page means the chef is back; the dashboard or sign-in means
// they chose to leave.
const ENDS_TRIP = /^\/(business-center\/creator-studio|creator-studio|creator\/|dashboard|auth|welcome)/;

/** Same two-choice card as "Added to Meal Plan", for trips that began in Chef Studio. */
export function ChefStudioReturnPrompt() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const [location, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  // Meal-plan confirmations take the same corner and take priority.
  const planNotice = useSyncExternalStore(subscribePlanAddReturnNotice, getPlanAddReturnNotice, () => null);

  useEffect(() => {
    setOpen(false);
    if (ENDS_TRIP.test(location)) endChefStudioTrip();
  }, [location]);

  useEffect(() => onChefStudioCompletion(() => setOpen(true)), []);

  const trip = loading ? null : readChefStudioTrip(user?.id);
  if (!trip || planNotice || ENDS_TRIP.test(location)) return null;

  const goBack = () => {
    endChefStudioTrip();
    setOpen(false);
    setLocation(trip.route);
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-3 z-[89] flex justify-start sm:right-auto sm:left-4"
      style={{ bottom: "calc(var(--bottom-nav-height, 64px) + var(--safe-bottom, 0px) + 12px)" }}
    >
      {open ? (
        <section
          aria-label={t("chefStudioReturn.title")}
          className="pointer-events-auto w-fit max-w-full rounded-xl border border-white/20 bg-black/95 p-4 text-white shadow-xl backdrop-blur-xl sm:max-w-[390px]"
          data-testid="chef-studio-return-prompt"
        >
          <p role="status" className="mb-3 text-sm font-semibold text-white">{t("chefStudioReturn.title")}</p>
          <div className="flex flex-wrap items-stretch gap-2">
            <button type="button" onClick={goBack}
              className="min-h-11 flex-1 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-green-400">
              {t("chefStudioReturn.return")}
            </button>
            <button type="button" onClick={() => setOpen(false)}
              className="min-h-11 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-red-400">
              {t("chefStudioReturn.stay")}
            </button>
          </div>
        </section>
      ) : (
        <button type="button" onClick={() => setOpen(true)} data-testid="chef-studio-return-pill"
          className="pointer-events-auto min-h-11 rounded-full border border-orange-500/70 bg-black/95 px-4 py-2 text-sm font-semibold text-orange-300 shadow-xl">
          ← {t("chefStudioReturn.return")}
        </button>
      )}
    </div>
  );
}
