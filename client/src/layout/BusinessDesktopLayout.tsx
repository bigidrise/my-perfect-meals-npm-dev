import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Building2,
  CircleGauge,
  GraduationCap,
  Handshake,
  LayoutDashboard,
  Megaphone,
} from "lucide-react";
import DesktopHeader from "./DesktopHeader";
import { useOrganizationRequired } from "./useOrganizationRequired";
import { preloadBusinessDashboardChunk } from "@/lib/businessDashboardCache";

export const BUSINESS_NAV = [
  {
    path: "/business-center/partners",
    label: "routeTitles.partnerPrograms",
    icon: Handshake,
    alsoMatches: ["/business-center", "/business-center/creator-studio", "/business-center/creator-studio/start", "/business-center/creator-studio/setup", "/business-center/creator-studio/workspace"],
  },
  {
    path: "/business-organizations",
    label: "businessNavigation.organizations",
    icon: Building2,
  },
  {
    path: "/business-dashboard",
    label: "routeTitles.organizationDashboard",
    icon: CircleGauge,
  },
  {
    path: "/org-success-center",
    label: "businessNavigation.successCenter",
    icon: Handshake,
  },
  {
    path: "/business-center/academy",
    label: "routeTitles.academy",
    icon: GraduationCap,
  },
  {
    path: "/business-center/promotions",
    label: "routeTitles.promotions",
    icon: Megaphone,
  },
] as const;

export default function BusinessDesktopLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [location] = useLocation();
  const { t } = useTranslation();
  const organization = useOrganizationRequired();

  return (
    <div className="flex h-screen overflow-hidden bg-neutral-950 text-white">
      <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-black">
        <div className="border-b border-white/10 px-5 py-5">
          <div className="text-lg font-bold tracking-tight">
            My Perfect Meals
          </div>
          <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-orange-400">
            {t("businessNavigation.suite")}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4">
          <div data-walkthrough-target="business-navigation" className="space-y-1">
          {BUSINESS_NAV.map((item) => {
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
                onMouseEnter={path === "/business-dashboard" ? preloadBusinessDashboardChunk : undefined}
                onFocus={path === "/business-dashboard" ? preloadBusinessDashboardChunk : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active
                    ? "bg-orange-500/15 font-medium text-orange-400"
                    : "text-white/60 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t(label)}
              </Link>
            );
          })}
          </div>
        </nav>

        <div className="border-t border-white/10 p-3">
          <Link
            href="/more"
            data-walkthrough-target="business-personal-space"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-blue-300 bg-blue-500/10 border border-blue-500/30 shadow-[0_0_14px_rgba(59,130,246,0.18)] transition-colors hover:bg-blue-500/20 hover:text-blue-200"
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            {t("nav.more")}
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <DesktopHeader />
        <main className="relative flex-1 overflow-y-auto">{children}</main>
      </div>
      {organization.modal}
    </div>
  );
}