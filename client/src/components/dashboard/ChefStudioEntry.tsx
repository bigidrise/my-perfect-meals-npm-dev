import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ChefHat } from "lucide-react";
import { DisclosureChevron } from "@/components/ui/disclosure-chevron";
import { useAuth } from "@/contexts/AuthContext";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";

interface StudioDestination {
  slug: string;
  name: string;
}

interface StudioAccess {
  owner: StudioDestination | null;
  kitchen: StudioDestination | null;
}

export default function ChefStudioEntry() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);

  const { data, isFetching, isError } = useQuery<StudioAccess>({
    queryKey: ["chef-studio-access", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const response = await fetch(apiUrl("/api/creator/studio-access"), {
        headers: getAuthHeaders(),
      });
      if (!response.ok) throw new Error("Studio access unavailable");
      return response.json();
    },
  });

  const enabled = !isFetching && !isError &&
    Boolean(data?.owner || data?.kitchen);

  const dashboardStudioName =
    data?.owner?.name || data?.kitchen?.name;

  const ownerView = Boolean(data?.owner);

  return (
    <div data-testid="chef-studio-dashboard-entry" className="space-y-2">
      <button
        type="button"
        disabled={!enabled}
        aria-expanded={enabled && open}
        onClick={() => setOpen(value => !value)}
        className={`w-full flex items-center gap-3 rounded-2xl border text-left text-white transition-colors ${
          enabled
            ? "min-h-[110px] bg-cover bg-center p-4 border-orange-400/70 shadow-lg shadow-orange-950/30"
            : "border-orange-500/30 bg-black/40 p-3 disabled:opacity-45"
        }`}
        style={enabled ? {
          backgroundImage:
            "linear-gradient(90deg, rgba(0,0,0,.94), rgba(0,0,0,.65), rgba(0,0,0,.35)), url('/images/kitchen-marquee-hero.jpg')"
        } : undefined}
      >
        <div className={`shrink-0 rounded-xl ${
          enabled
            ? "bg-orange-500/20 border border-orange-400/50 p-3"
            : ""
        }`}>
          <ChefHat className={`text-orange-400 ${
            enabled ? "h-7 w-7" : "h-5 w-5"
          }`} />
        </div>

        <div className="flex-1 min-w-0">
          {enabled && dashboardStudioName ? (
            <>
              <p className="text-xs font-semibold text-orange-300">
                {ownerView ? t("chefStudioAccess.ownerLabel") : t("chefStudioAccess.customerLabel")}
              </p>

              <p className="text-lg font-bold break-words">
                {dashboardStudioName}
              </p>

              <p className="mt-1 text-sm text-white">
                {ownerView ? t("chefStudioAccess.ownerHint") : t("chefStudioAccess.customerHint")}
              </p>
            </>
          ) : (
            <span className="font-semibold text-sm">
              {t("chefStudioAccess.heading")}
            </span>
          )}
        </div>

        <DisclosureChevron expanded={open && enabled} />
      </button>

      {open && enabled && (
        <div className="rounded-xl border border-white/15 bg-black/60 p-3 space-y-2">
          {data?.owner && (
            <button
              type="button"
              onClick={() => setLocation("/creator/studio")}
              className="w-full rounded-lg p-3 text-left text-white border border-teal-300/50 transition-all hover:brightness-110"
              style={{ backgroundImage: "radial-gradient(ellipse at center, rgba(255,255,255,0.20), transparent 70%), linear-gradient(100deg, #064e3b, #0f766e, #064e3b)", boxShadow: "0 0 16px rgba(45,212,191,0.25)" }}
            >
              <span className="block font-semibold">
                {t("chefStudioAccess.workspace")}
              </span>
              <span className="block text-sm">{data.owner.name}</span>
            </button>
          )}

          {data?.kitchen && (
            <button
              type="button"
              onClick={() => setLocation(
                `/kitchen/${encodeURIComponent(data.kitchen!.slug)}`
              )}
              className="w-full rounded-lg p-3 text-left text-white border border-rose-400/50 transition-all hover:brightness-110"
              style={{ backgroundImage: "radial-gradient(ellipse at center, rgba(255,255,255,0.20), transparent 70%), linear-gradient(100deg, #500724, #9f1239, #500724)", boxShadow: "0 0 16px rgba(244,63,94,0.25)" }}
            >
              <span className="block font-semibold">
                {t("chefStudioAccess.kitchen")}
              </span>
              <span className="block text-sm">{data.kitchen.name}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
