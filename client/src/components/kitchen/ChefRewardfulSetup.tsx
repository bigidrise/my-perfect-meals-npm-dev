import { startChefStudioTrip } from "@/lib/chefStudioTrip";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { useAuth } from "@/contexts/AuthContext";

type SetupStatus =
  | "approvalRequired"
  | "membershipRequired"
  | "campaignPending"
  | "verificationPending"
  | "unavailable";

export default function ChefRewardfulSetup() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [location, setLocation] = useLocation();

  const { data, isLoading, isError } = useQuery<{
    status: SetupStatus
  }>({
    queryKey: ["chef-rewardful-status", user?.id],
    enabled: !!user?.id,
    retry: false,
    queryFn: async () => {
      const res = await fetch(
        apiUrl("/api/creator/rewardful/status"),
        { headers: getAuthHeaders() }
      );

      if (!res.ok && res.status !== 403) {
        throw new Error("Setup status unavailable");
      }

      return res.json();
    }
  });

  const status = isError
    ? "unavailable"
    : data?.status || "unavailable";

  return (
    <section
      data-testid="chef-rewardful-setup"
      data-walkthrough-target="chef-rewardful-setup"
      className="rounded-xl border border-orange-500/30 bg-black/60 p-4 mb-4 space-y-3"
    >
      <h2 className="text-base font-semibold text-white">
        {t("chefRewardful.heading")}
      </h2>

      <p className="text-sm text-white">
        {t("chefRewardful.description")}
      </p>

      <div className="rounded-lg bg-white/10 p-3">
        <p className="text-sm font-semibold text-orange-300">
          {t("chefRewardful.status")}
        </p>

        <p
          role="status"
          className="text-sm text-white mt-1"
        >
          {isLoading
            ? t("chefRewardful.loading")
            : t(`chefRewardful.${status}`)}
        </p>
      </div>

      {!isLoading && status === "membershipRequired" && (
        <button
          type="button"
          onClick={() => { startChefStudioTrip(user?.id, location); setLocation("/pricing?plan=mpm_ultimate"); }}
          className="w-full rounded-lg bg-orange-600 p-3 text-white font-semibold"
        >
          {t("chefRewardful.membership")}
        </button>
      )}

      <p className="text-sm text-white">
        {t("chefRewardful.trainingOptional")}
      </p>
    </section>
  );
}
