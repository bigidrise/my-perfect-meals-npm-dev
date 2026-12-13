import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import WelcomeGate from "./WelcomeGate";
import { SessionVerificationRecovery } from "./SessionVerificationRecovery";
import { Route } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";
import { isGuestMode, isGuestAllowedRoute } from "@/lib/guestMode";
import { hasActivePaidSubscription, isProOrAbove } from "@/lib/subscriptionCheck";
import { isExactPublicMarketingRoute } from "@/lib/publicRoutePolicy";
import AppLayout from "@/layout/AppLayout";
import BusinessWorkspaceLayout from "@/layout/BusinessWorkspaceLayout";
import { isInAuthenticatedBusinessWorkspace } from "@/lib/businessWorkspaceRouting";
import { isBusinessPilotOrganizationEntry } from "@/lib/businessPilotEntrance";
import {
  buildAuthUrl,
  isBusinessIntentPath,
  savePostOnboardingReturnTo,
} from "@/lib/safeReturnTo";

interface AppRouterProps {
  children: React.ReactNode;
}

const PROFESSIONAL_ROUTE_PREFIXES = [
  "/care-team",
  "/pro-portal",
  "/pro/",
];

const PUBLIC_ROUTES = ["/welcome", "/auth", "/forgot-password", "/reset-password", "/pilot/activate", "/join/clinic", "/join/business-offer", "/guest-builder", "/guest-suite", "/guest", "/pricing", "/privacy", "/privacy-policy", "/terms", "/terms-of-service", "/affiliates", "/founders", "/procare-welcome", "/trainer-welcome", "/physician-welcome", "/procare-identity", "/procare-rewards", "/procare-attestation", "/consumer-welcome", "/more", "/delete-account", "/procare-info", "/family-info", "/personal-guidance-info", "/partners", "/business/start", "/business/setup", "/business/join", "/business-dashboard", "/business/dashboard", "/checkout/success", "/billing/success", "/org-success-center", "/m"];

function isPublicAppRoute(path: string): boolean {
  const devRoutes = IS_DEVELOPMENT
    ? ["/test-modal-bounds", "/__modal-test__", "/__sheet-test__", "/rewardful/connect/confirm"]
    : [];
  return (
    path === "/academy" ||
    path === "/lifestyle/ai-pairing-advisor" ||
    (IS_DEVELOPMENT && path === "/activate/business-pilot") ||
    path === "/login" ||
    isExactPublicMarketingRoute(path) ||
    [...PUBLIC_ROUTES, ...devRoutes].some(
      route => path === route || path.startsWith(route + "/"),
    )
  );
}

function isInProfessionalWorkspace(path: string): boolean {
  return PROFESSIONAL_ROUTE_PREFIXES.some(prefix => path.startsWith(prefix));
}

function hasMacroProfile(user: any): boolean {
  if (user?.hasSavedMacroProfile === true) return true;
  if (user?.age && user?.height && user?.weight) return true;
  try {
    const s = localStorage.getItem("macro_calculator_settings");
    if (!s) return false;
    const p = JSON.parse(s);
    return !!(p.age && (p.heightFt || p.heightCm) && (p.weightLbs || p.weightKg));
  } catch {
    return false;
  }
}

function isProfessional(user: any): boolean {
  return (
    user?.professionalRole === "trainer" ||
    user?.professionalRole === "physician" ||
    user?.professionalRole === "business"
  );
}

export default function AppRouter({ children }: AppRouterProps) {
  const [location, setLocation] = useLocation();
  const [showWelcomeGate, setShowWelcomeGate] = useState(false);
  const { t } = useTranslation();
  const { user, loading: sessionLoading, initializationError, retryInitialization } = useAuth();
  const loading = sessionLoading || !!initializationError;
  const isPublicRoute = useMemo(() => isPublicAppRoute(location), [location]);

  const shouldShowBottomNav = useMemo(() => {
    const hideOnRoutes = [
      "/auth",
      "/login",
      "/welcome",
      "/onboarding",
      "/forgot-password",
      "/reset-password",
      "/pilot/activate",
      "/join/clinic",
      "/checkout-success",
      "/pricing",
      "/paywall",
      "/affiliates",
      "/founders",
      "/privacy",
      "/admin-moderation",
      "/procare-info",
      "/family-info",
      "/personal-guidance-info"
    ];
    
    return !hideOnRoutes.some(route => location.startsWith(route));
  }, [location]);

  const isAppleReviewMode = useMemo(() => {
    return localStorage.getItem("appleReviewFullAccess") === "true";
  }, []);

  const needsOnboarding = useMemo(() => {
    if (isAppleReviewMode) return false;
    if (loading) return null;
    if (!user) return false;
    if (user.role === "admin") return false;
    if (user.id.startsWith("guest-")) return false;
    if (isProfessional(user)) return false;
    if (user.studioMembership || user.hasStudioMembership) return false;
    if (!hasActivePaidSubscription(user)) return false;
    return !user.onboardingCompletedAt;
  }, [user, loading, isAppleReviewMode]);

  const isPaidUser = useMemo(() => {
    if (!user) return false;
    return hasActivePaidSubscription(user);
  }, [user]);

  function getPersonalDestination(): string {
    if (hasMacroProfile(user)) return "/dashboard";
    return "/macro-counter";
  }

  useEffect(() => {
    const isAuthenticated = !!user && !user.id.startsWith("guest-");
    const welcomeGateDoneThisSession = sessionStorage.getItem("mpm.welcomeGateDone") === "true";
    const skipWelcomeGate = localStorage.getItem("mpm.skipWelcomeGate") === "true";

    if (location.startsWith("/onboarding") || location.startsWith("/macro-counter")) {
      return;
    }

    if (loading && !isPublicRoute) {
      return;
    }

    if (isAuthenticated && needsOnboarding === true && !isPublicRoute) {
      if (isBusinessIntentPath(location)) {
        const fullTarget = `${location}${window.location.search || ""}`;
        savePostOnboardingReturnTo(fullTarget);
      }
      console.log("[AppRouter] Paid user needs onboarding — redirecting to /onboarding");
      setLocation("/onboarding");
      return;
    }

    const inProWorkspace = isInProfessionalWorkspace(location) || localStorage.getItem("mpm_active_space") === "workspace";
    // Business and professional users have their own onboarding paths — never show them the consumer WelcomeGate
    const isBusinessOrPro = user ? isProfessional(user) : false;
    if (
      isAuthenticated &&
      !isPublicRoute &&
      !inProWorkspace &&
      !isBusinessOrPro &&
      !isAppleReviewMode &&
      !welcomeGateDoneThisSession &&
      !skipWelcomeGate &&
      needsOnboarding === false &&
      !loading
    ) {
      setShowWelcomeGate(true);
      return;
    }

    if (location === "/") {
      if (!isAuthenticated) {
        setLocation("/welcome");
        return;
      }

      if (needsOnboarding === null) {
        return;
      }

      if (needsOnboarding === true) {
        setLocation("/onboarding");
        return;
      }

      const destination = getPersonalDestination();
      setLocation(destination);
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      }, 100);
      return;
    }
    
    const guestModeActive = isGuestMode();
    const guestCanAccess = guestModeActive && isGuestAllowedRoute(location);
    
    if (!isAuthenticated && !isPublicRoute && !guestCanAccess) {
      if (isBusinessIntentPath(location)) {
        const fullTarget = `${location}${window.location.search || ""}`;
        setLocation(buildAuthUrl({ mode: "login", returnTo: fullTarget }));
      } else if (guestModeActive && isGuestAllowedRoute(window.location.pathname)) {
        setLocation("/guest-builder");
      } else {
        setLocation("/welcome");
      }
    }
  }, [location, setLocation, needsOnboarding, loading, isPaidUser, isAppleReviewMode, isPublicRoute, user]);

  if (loading && !isPublicRoute) {
    if (initializationError) return <SessionVerificationRecovery onRetry={retryInitialization} />;
    return (
      <div
        className="flex h-[100dvh] w-full flex-col items-center justify-center bg-black"
        data-testid="authenticated-startup-loading"
      >
        <img
          src="/icons/chef.png?v=2026b"
          alt=""
          className="mb-4 h-20 w-20"
        />
        <p className="text-sm text-white/60">{t("common.loading")}</p>
      </div>
    );
  }

  if (
    !user && !isPublicRoute &&
    !(isGuestMode() && isGuestAllowedRoute(location))
  ) {
    // The redirect effect runs after render. Never mount protected children in
    // the intermediate render following a definitive session rejection.
    return null;
  }

  if (
    showWelcomeGate &&
    location !== "/lifestyle/ai-pairing-advisor" &&
    !(IS_DEVELOPMENT && location === "/activate/business-pilot") &&
    !isBusinessPilotOrganizationEntry(sessionStorage, IS_DEVELOPMENT, location, user?.id) &&
    !location.startsWith("/join/clinic") &&
    !location.startsWith("/join/business-offer")
  ) {
    return (
      <WelcomeGate
        onComplete={() => {
          setShowWelcomeGate(false);
          const destination = getPersonalDestination();
          setLocation(destination);
        }}
      />
    );
  }

  if (location.startsWith("/join/clinic")) {
    return <>{children}</>;
  }
  if (
    location.startsWith("/join/business-offer") ||
    (IS_DEVELOPMENT && location.startsWith("/rewardful/connect/confirm"))
  ) {
    return <>{children}</>;
  }
  if (isInAuthenticatedBusinessWorkspace(location)) {
    return (
      <BusinessWorkspaceLayout>
        {children}
      </BusinessWorkspaceLayout>
    );
  }

  return (
    <AppLayout>
      {children}
    </AppLayout>
  );
}
