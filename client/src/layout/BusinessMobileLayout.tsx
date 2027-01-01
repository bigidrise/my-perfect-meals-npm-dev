import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { preloadBusinessDashboardChunk } from "@/lib/businessDashboardCache";
import {
  Building2,
  CircleGauge,
  GraduationCap,
  Handshake,
  LayoutDashboard,
  LogOut,
} from "lucide-react";
import { useOrganizationRequired } from "./useOrganizationRequired";

type ActiveWorkspace = {
  organizationName?: string;
  locationName?: string;
};

const MOBILE_BUSINESS_NAV = [
  { path: "/business-center/partners", label: "businessNavigation.partners", icon: Handshake, alsoMatches: ["/business-center", "/business-center/creator-studio", "/business-center/creator-studio/start", "/business-center/creator-studio/setup", "/business-center/creator-studio/workspace"] },
  { path: "/business-organizations", label: "businessNavigation.organizations", icon: Building2 },
  { path: "/business-dashboard", label: "businessNavigation.dashboard", icon: CircleGauge },
  { path: "/org-success-center", label: "businessNavigation.success", icon: Handshake },
  { path: "/business-center/academy", label: "routeTitles.academy", icon: GraduationCap },
] as const;

function titleForRoute(path: string): string {
  if (path === "/business-organizations") return "businessNavigation.organizationHub";
  if (path === "/business-dashboard" || path === "/business/dashboard") {
    return "routeTitles.organizationDashboard";
  }
  if (path === "/org-success-center") return "businessNavigation.successCenter";
  if (path.startsWith("/business-center/academy")) return "routeTitles.academy";
  if (path === "/business-center/creator-studio" || path.startsWith("/business-center/creator-studio/")) return "routeTitles.creatorBrandStudio";
  if (path === "/business-center" || path.startsWith("/business-center/partners")) return "routeTitles.partnerPrograms";
  if (path.startsWith("/business-center/promotions")) return "routeTitles.promotions";
  if (path.startsWith("/business-center/affiliate")) return "businessNavigation.partnerRevenue";
  return "businessNavigation.suite";
}

export default function BusinessMobileLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [location] = useLocation();
  const { t } = useTranslation();
  const organization = useOrganizationRequired();
  const [workspace, setWorkspace] = useState<ActiveWorkspace | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/business/workspace/active", {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active) setWorkspace(payload?.workspace ?? null);
      })
      .catch(() => {
        if (active) setWorkspace(null);
      });
    return () => {
      active = false;
    };
  }, [location]);

  const contextLabel = useMemo(() => {
    if (!workspace?.organizationName) return t("businessNavigation.workspace");
    return workspace.locationName
      ? `${workspace.organizationName} · ${workspace.locationName}`
      : workspace.organizationName;
  }, [workspace, t]);

  return (
    <div
      className="business-mobile-shell min-h-screen bg-neutral-950 text-white"
      data-testid="business-mobile-layout"
      style={{
        "--business-safe-top": "env(safe-area-inset-top, 0px)",
      } as CSSProperties}
    >
      <header
        className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-black/90 backdrop-blur-xl"
        style={{ paddingTop: "var(--business-safe-top)" }}
      >
        <div className="flex h-14 items-center gap-3 px-4">
          <Link
            href="/business-organizations"
            onClick={organization.guard("/business-organizations")}
            className="rounded-lg p-2 text-orange-400 transition-colors active:bg-white/10"
            aria-label={t("businessNavigation.switchOrganization")}
          >
            <Building2 className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 text-sm font-bold leading-tight">{t(titleForRoute(location))}</h1>
            <p className="truncate text-[11px] text-white/50">{contextLabel}</p>
          </div>
          <Link
            href="/more"
            data-walkthrough-target="business-personal-space"
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-2 text-xs font-semibold text-blue-300 shadow-[0_0_14px_rgba(59,130,246,0.18)] transition-colors active:bg-blue-500/20"
            aria-label={t("nav.more")}
          >
            <LogOut className="h-4 w-4" />
            {t("nav.more")}
          </Link>
        </div>
      </header>

      <main
        className="min-h-screen"
        style={{
          paddingTop: "calc(var(--business-safe-top) + 3.5rem)",
          paddingBottom: "calc(var(--safe-bottom) + 4.75rem)",
        }}
        data-testid="business-mobile-content"
      >
        {children}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-black/95 backdrop-blur-xl"
        style={{ paddingBottom: "var(--safe-bottom)" }}
        aria-label={t("businessNavigation.navigation")}
        data-testid="business-mobile-navigation"
      >
        <div data-walkthrough-target="business-navigation" className="grid h-16 grid-cols-5">
          {MOBILE_BUSINESS_NAV.map((item) => {
            const { path, label, icon: Icon } = item;
            const alsoMatches: readonly string[] =
              "alsoMatches" in item ? item.alsoMatches : [];
            const active =
              location === path ||
              location.startsWith(`${path}/`) ||
              alsoMatches.includes(location);
            return (
              <Link
                key={path}
                href={path}
                onClick={organization.guard(path)}
                onTouchStart={path === "/business-dashboard" ? preloadBusinessDashboardChunk : undefined}
                onFocus={path === "/business-dashboard" ? preloadBusinessDashboardChunk : undefined}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 px-0.5 text-[10px] tracking-tight font-medium transition-colors ${
                  active ? "text-orange-400" : "text-white/50"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="h-5 w-5" />
                <span className="max-w-full truncate">{t(label)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      {organization.modal}
    </div>
  );
}