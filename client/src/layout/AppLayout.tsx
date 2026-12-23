import { ReactNode } from "react";
import { useLocation } from "wouter";
import DesktopLayout from "./DesktopLayout";
import MobileLayout from "./MobileLayout";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useAuth } from "@/contexts/AuthContext";

const FULL_SCREEN_ROUTES = [
  "/welcome",
  "/auth",
  "/login",
  "/onboarding",
  "/onboarding-v2",
  "/onboarding-legacy",
  "/forgot-password",
  "/reset-password",
  "/pilot/activate",
  "/guest-builder",
  "/guest-suite",
  "/guest",
  "/procare-identity",
  "/procare-attestation",
  "/consumer-welcome",
  "/checkout/success",
  "/affiliates",
  "/join/promo",
];

const UNAUTHENTICATED_FULL_SCREEN_ROUTES: string[] = [
  "/partners",
  "/academy",
];

const STUDIO_ROUTE_PREFIXES = ["/pro/", "/care-team", "/pro-portal"];

function shouldUseDesktopLayout(): boolean {
  const host = window.location.hostname;
  if (host === "app.myperfectmeals.com" || host === "app.myperfectmeals.ai") return true;
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host.endsWith(".replit.dev")) return true;
  if (host.endsWith(".replit.app")) return true;
  return false;
}

function isStudioRoute(path: string): boolean {
  return STUDIO_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function isProfessional(user: any): boolean {
  return (
    user?.professionalRole === "trainer" ||
    user?.professionalRole === "physician"
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const isDesktop = useIsDesktop();
  const desktopDomain = shouldUseDesktopLayout();
  const { user } = useAuth();
  const isAuthenticated = Boolean(user && !user.id?.startsWith("guest-"));

  const isFullScreen = FULL_SCREEN_ROUTES.some(
    (r) => location === r || location.startsWith(r + "/")
  );

  const isUnauthFullScreen =
    !isAuthenticated &&
    UNAUTHENTICATED_FULL_SCREEN_ROUTES.some(
      (r) => location === r || location.startsWith(r + "/")
    );

  if (!isDesktop || isFullScreen || isUnauthFullScreen || !desktopDomain) {
    return <MobileLayout>{children}</MobileLayout>;
  }

  return <DesktopLayout>{children}</DesktopLayout>;
}
