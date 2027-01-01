import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Switch, Route, useLocation } from "wouter";
import ChefConversationEntry from "./coaching/ChefConversationEntry";
import { isChefConversationEnabled } from "@/lib/chefCornerExperience";
import { BUILDER_MAP, type BuilderKey } from "@/lib/builderMap";
const GeneralNutritionBuilder = lazy(() => import("@/pages/pro/GeneralNutritionBuilder"));
const GeneralNutritionBuilderEntry = lazy(() => import("@/pages/pro/GeneralNutritionBuilderEntry"));
const GeneralNutritionTrainingPage = lazy(() => import("@/pages/GeneralNutritionTrainingPage"));
const DiabeticTrainingPage = lazy(() => import("@/pages/DiabeticTrainingPage"));
const DiabeticBuilderEntry = lazy(() => import("@/pages/physician/DiabeticBuilderEntry"));
const GLP1TrainingPage = lazy(() => import("@/pages/GLP1TrainingPage"));
const GLP1BuilderEntry = lazy(() => import("@/pages/physician/GLP1BuilderEntry"));
const AntiInflammatoryTrainingPage = lazy(() => import("@/pages/AntiInflammatoryTrainingPage"));
const AntiInflammatoryBuilderEntry = lazy(() => import("@/pages/physician/AntiInflammatoryBuilderEntry"));
import ScrollRestorer from "@/components/ScrollRestorer";
import BottomNav from "@/components/BottomNav";
import { withPageErrorBoundary } from "@/components/PageErrorBoundary";
import { withGate } from "@/components/GatedRoute";
const ABTestingDemo = lazy(() => import("@/pages/ABTestingDemo"));
import { FEATURES } from "@/utils/features";
import ComingSoon from "@/pages/ComingSoon";
import StudioBottomNav from "@/components/pro/StudioBottomNav";
import { OrganizationQuickStartReturn } from "@/components/business/OrganizationQuickStartReturn";
import { isBusinessPilotOrganizationEntry } from "@/lib/businessPilotEntrance";
import { useAuth } from "@/contexts/AuthContext";
import { useOrg } from "@/contexts/OrgContext";
import { useToast } from "@/hooks/use-toast";
import { hasActivePaidSubscription, isProOrAbove, isClinicalOrAbove, isActualProPlanOrAbove, canAccessMealBuilders, canAccessAskChef } from "@/lib/subscriptionCheck";
import { apiRequest } from "@/lib/queryClient";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { openRouteUpgrade } from "@/lib/routeUpgrade";
import { purchasedPlanIncludesFeature } from "@/lib/entitlements";
import {
  createProfessionalLegalRecoveryUrl,
  type ProfessionalLegalRecoveryAction,
} from "@/lib/professionalLegalRecovery";
import { getDemoContext } from "@/lib/demoProfessional";
import { isDemoGrantCurrent } from "@shared/demoProfessional";
import { isDevelopmentFounderPilotRoute } from "@/lib/developmentFounderPilotRoute";
import { developmentStudioLoadingEnabled } from "@/lib/developmentStudioLoading";
import { beginStudioNavigation, isStudioTransitionRoute, preloadStudioPage, preloadStudioDemoPage } from "@/lib/studioTransition";
import { DevelopmentStudioGuard, StudioTransitionPanel } from "@/components/pro/DevelopmentStudioGuard";
import { isOriginalDevelopmentStudioPath } from "@/lib/developmentPhysicianStudio";
const DevelopmentPhysicianStudio = lazy(() => import("@/components/pro/DevelopmentPhysicianStudio"));

const PilotProgramAdmin = lazy(() => import("@/pages/PilotProgramAdmin"));
const BusinessDashboard = lazy(() => import("@/pages/BusinessDashboard"));
const OrganizationHub = lazy(() => import("@/pages/OrganizationHub"));

// DEV-ONLY: responsive modal bounds test harness.
// Static import (no lazy) so the module is compiled into the main bundle and
// renders immediately on the first navigation — no Vite cold-compile or HMR
// cycle, which is what caused waitForSelector to time out in Playwright tests.
// ModalBoundsTestPage itself lazy-imports InspirationCaptureModal internally,
// so that heavy component is never in the production bundle.
// In production Vite replaces import.meta.env.DEV with `false`; Rollup
// tree-shakes the reference because it is only used inside dead code.
import ModalBoundsTestPage from "@/pages/ModalBoundsTestPage";

const COACHING_ADMIN_USER_ID = "6796ce88-dff8-4336-adcb-e53986830f3f";

function getFeatureNameFromPath(path: string): string {
  const map: Record<string, string> = {
    "/foods-i-enjoy": "My Perfect Menu",
    "/coach-corner": "Ask Chef",
    "/saved-meals": "Saved Meals",
    "/shopping-list-v2": "Shopping List",
    "/craving-creator": "Craving Creator",
    "/dessert-creator": "Dessert Creator",
    "/beverages": "Beverage Creator",
    "/sushi-creator": "Sushi Creator",
    "/social-hub": "Restaurant Guide",
    "/companion": "My Perfect Pets",
    "/companion/dogs": "My Perfect Pets — Dogs",
    "/gatherings": "My Perfect Gatherings",
    "/pairings": "Chef Pairings",
    "/pairings-hub": "Chef Pairings Hub",
    "/wine-list-helper": "Wine & Spirits Hub",
    "/reduce-drinking": "Mindful Drinking Plan",
    "/fast-food-guide": "Fast Food Guide",
    "/restaurant-finder": "Find Meals Near Me",
  };
  for (const [prefix, name] of Object.entries(map)) {
    if (path === prefix || path.startsWith(prefix + "/")) return name;
  }
  return undefined as unknown as string;
}

function CoachingAdminGate({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  if (!user) return null;
  if (user.id !== COACHING_ADMIN_USER_ID) {
    setLocation("/");
    return null;
  }
  return <Component />;
}

function AdminGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  if (!user) return null;
  if (!(user as any).isAdmin) {
    setLocation("/");
    return null;
  }
  return <Component />;
}


function BuilderAccessGuard({ builderKey, component: Component }: { builderKey: BuilderKey; component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !hasActivePaidSubscription(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "essential", featureName: getFeatureNameFromPath(location) }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  if (user.id === COACHING_ADMIN_USER_ID || (user as any).builderSwitchUnlimited) return <Component />;
  const active = user.activeBoard as BuilderKey | null | undefined;
  if (!active) {
    return <Component />;
  }
  if (active !== builderKey) {
    const correctRoute = BUILDER_MAP[active]?.clientRoute;
    setLocation(correctRoute || "/select-builder");
    return null;
  }
  return <Component />;
}

function PaywallGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !hasActivePaidSubscription(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "essential", featureName: getFeatureNameFromPath(location) }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  return <Component />;
}

function AskChefGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  return canAccessAskChef(user) ? <Component /> : null;
}

function ProGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !isProOrAbove(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "pro", featureName: getFeatureNameFromPath(location) }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  return <Component />;
}

function MealBuildersGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !canAccessMealBuilders(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "meal-builders", featureName: "Meal Builder Exchange" }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  return <Component />;
}

function ActualProGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !isActualProPlanOrAbove(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "pro", featureName: getFeatureNameFromPath(location) }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  return <Component />;
}

function ClinicalGuard({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const isBlocked = !!user && !isClinicalOrAbove(user);

  useEffect(() => {
    if (isBlocked) {
      openRouteUpgrade(location, setLocation, () =>
        requestUpgrade({ requiredTier: "clinical", featureName: getFeatureNameFromPath(location) }),
      );
    }
  }, [isBlocked, location, setLocation, requestUpgrade]);

  if (!user || isBlocked) return null;
  return <Component />;
}

const PROCARE_CERT_POLL_MS = 5 * 60 * 1000; // 5 minutes

function ProCareStudioGuard({ component }: { component: React.ComponentType }) {
  const [location] = useLocation();
  return developmentStudioLoadingEnabled && isStudioTransitionRoute(location)
    ? <DevelopmentStudioGuard component={component} />
    : <LegacyProCareStudioGuard component={component} />;
}

function LegacyProCareStudioGuard({ component: Component }: { component: React.ComponentType }) {
  const { t } = useConsumerCopy();
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const [studioAccess, setStudioAccess] = useState<"checking" | "available" | "disconnected" | "denied" | "error">("checking");
  const [certChecked, setCertChecked] = useState(false);
  const [certified, setCertified] = useState(false);
  const [legalChecked, setLegalChecked] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [legalError, setLegalError] = useState(false);
  const [legalRetry, setLegalRetry] = useState(0);
  const certifiedRef = useRef(false);
  const { org, isLoading: orgLoading } = useOrg();
  const requireAcademy = org.featureFlags.requireAcademy !== false; // default: true
  const { requestUpgrade } = useUpgradeModal();

  useEffect(() => {
    let active = true;
    setStudioAccess("checking");
    if (!user?.id) return () => { active = false; };
    apiRequest("/api/business/workspace/studio-access")
      .then((result: any) => {
        if (!active) return;
        const disconnected = result?.studioAccess?.canReconnectAddon === true;
        setStudioAccess(disconnected ? "disconnected" : canEnterStudio(result?.studioAccess) ? "available" : "denied");
        if (disconnected) setLocation("/more");
      })
      .catch(() => {
        if (active) setStudioAccess("error");
      });
    return () => { active = false; };
  }, [user?.id, setLocation]);

  useEffect(() => {
    if (!user?.professionalRole || user.professionalRole === "business") {
      setLegalAccepted(true);
      setLegalChecked(true);
      return;
    }

    let active = true;
    setLegalChecked(false);
    setLegalAccepted(false);
    setLegalError(false);
    const flow = user.professionalRole === "physician" ? "physician" : "professional";
    Promise.all([
      apiRequest("/api/legal/status?flow=attestation"),
      apiRequest(`/api/legal/status?flow=${flow}`),
    ])
      .then(([attestation, professional]: any[]) => {
        if (!active) return;
        const accepted = attestation?.allAccepted === true && professional?.allAccepted === true;
        setLegalAccepted(accepted);
        setLegalChecked(true);
        if (!accepted) {
          setLocation(createProfessionalLegalRecoveryUrl(
            location,
            "professional-workspace",
            user.id,
          ));
        }
      })
      .catch(() => {
        if (!active) return;
        // Unknown is not consent. Keep the workspace hidden and offer a retry.
        setLegalAccepted(false);
        setLegalError(true);
        setLegalChecked(true);
      });

    return () => {
      active = false;
    };
  }, [user?.id, user?.professionalRole, location, setLocation, legalRetry]);

  // When any /api/pro/* call returns PRO_REQUIRED (e.g. trial expired), show
  // a clear upgrade prompt so professionals aren't left with a blank error.
  useEffect(() => {
    const handleProRequired = () => {
      requestUpgrade({ requiredTier: "pro", featureName: "ProCare Studio" });
    };
    window.addEventListener("mpm:pro-required", handleProRequired);
    return () => window.removeEventListener("mpm:pro-required", handleProRequired);
  }, [requestUpgrade]);

  const verifyCert = useCallback(
    (isInitial: boolean) => {
      if (!user) return;
      // Admin accounts bypass all certification gates
      if (user.isAdmin) {
        setCertified(true);
        certifiedRef.current = true;
        if (isInitial) setCertChecked(true);
        return;
      }
      if (!user.professionalRole || user.professionalRole === "business") {
        // No practitioner role (or business-only): not subject to ProCare cert checks
        setCertified(true);
        certifiedRef.current = true;
        if (isInitial) setCertChecked(true);
        return;
      }
      // Org policy bypass: if org has waived Academy requirement, grant immediate access
      if (!requireAcademy) {
        setCertified(true);
        certifiedRef.current = true;
        if (isInitial) setCertChecked(true);
        return;
      }
      apiRequest("/api/certifications/phase1-status")
        .then((res: any) => {
          const phase1Complete = res?.phase1Complete === true;
          const proCareCertificationComplete =
            res?.proCareCertificationComplete === true;
          if (!phase1Complete) {
            setCertified(false);
            certifiedRef.current = false;
            // Route directly into the certification flow, not the launchpad
            setLocation("/professional-onboarding-bridge");
          } else if (
            user?.phase2GateEnabled &&
            !proCareCertificationComplete
          ) {
            setCertified(false);
            certifiedRef.current = false;
            // Phase 1 done, Phase 2 required — go directly into Phase 2
            setLocation("/certifications/procare_certification");
          } else {
            setCertified(true);
            certifiedRef.current = true;
          }
          if (isInitial) setCertChecked(true);
        })
        .catch(() => {
          if (isInitial) {
            setCertified(false);
            certifiedRef.current = false;
            setLocation("/professional-onboarding-bridge");
            setCertChecked(true);
          }
          // On polling errors, keep current state — don't kick out on transient failures
        });
    },
    [user?.id, user?.phase2GateEnabled, requireAcademy]
  );

  // Wait for org config to load before making cert decision to avoid premature redirects
  useEffect(() => {
    if (orgLoading || !legalChecked || !legalAccepted) return;
    setCertChecked(false);
    setCertified(false);
    certifiedRef.current = false;
    verifyCert(true);
  }, [user?.id, orgLoading, legalChecked, legalAccepted]);

  // Periodic re-verification while the page stays open
  useEffect(() => {
    // Business accounts have no practitioner certification to poll
    if (!user?.professionalRole || user?.professionalRole === "business") return;
    const intervalId = setInterval(() => {
      verifyCert(false);
    }, PROCARE_CERT_POLL_MS);
    return () => clearInterval(intervalId);
  }, [user?.id, verifyCert]);

  if (studioAccess === "error") return <p role="alert">{t("Studio access could not be verified. Please refresh and try again.")}</p>;
  if (legalError) return <div role="alert">{t("Professional agreements could not be verified.")} <button onClick={() => setLegalRetry(value => value + 1)}>{t("Retry")}</button></div>;
  if (studioAccess === "denied") return <p role="alert">{t("Studio access is not authorized or ready. Recognizing a workspace does not grant patient access.")}</p>;
  if (studioAccess !== "available" || !certChecked || !legalChecked) return null;
  if (!certified || !legalAccepted) return null;
  return <Component />;
}
// Plan Builder Pages
// DELETED: PlanBuilderTurbo, PlanBuilderHub, CompetitionBeachbodyBoard
import Builders from "@/pages/Builders";
import WeeklyMealBoard from "@/pages/WeeklyMealBoard";
import BeachBodyMealBoard from "@/pages/BeachBodyMealBoard";
import MacroCounter from "@/pages/MacroCalculator";
// DELETED: AdultBeverageHubPage, HealthyKidsMeals, KidsMealsHub, ToddlersMealsHub
import LifestyleLandingPage from "@/pages/LifestyleLandingPage"; // Renamed from EmotionAIHub
import { isPublicMarketingRoute } from "@/lib/publicRoutePolicy";
import GLP1MealsTracking from "@/pages/GLP1MealsTracking";
import { canEnterStudio } from "@shared/studioAccess";

// New Simple Plan page
// Page imports
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import DashboardNew from "@/pages/DashboardNew";
import FoodsIEnjoy from "@/pages/FoodsIEnjoy";
import MyPerfectMenu from "@/pages/MyPerfectMenu";
import Learn from "@/pages/Learn";
import PrivacySecurity from "@/pages/privacy";
import PrivacyPolicy from "@/pages/PrivacyPolicy";
import TermsOfService from "@/pages/TermsOfService";
import DeleteAccount from "@/pages/DeleteAccount";
// Onboarding V3 - active onboarding (OnboardingV3 is the ONLY onboarding — do not reference onboarding-standalone.tsx)
import OnboardingV3 from "@/pages/OnboardingV3";
import ExtendedOnboarding from "@/pages/onboarding/ExtendedOnboarding";
import Welcome from "@/pages/Welcome";
import GuestBuilder from "@/pages/GuestBuilder";
import Auth from "@/pages/Auth";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import PricingPage from "@/pages/PricingPage";
import ApplyGuidance from "@/pages/ApplyGuidance";
import MealBuilderSelection from "@/pages/MealBuilderSelection";
import CheckoutSuccess from "@/pages/CheckoutSuccess";
import FamilyInfoPage from "@/pages/FamilyInfoPage";
import HouseholdProfilesPage from "@/pages/HouseholdProfilesPage";
import ProCareInfoPage from "@/pages/ProCareInfoPage";
import PersonalGuidanceInfoPage from "@/pages/PersonalGuidanceInfoPage";
import AdminModerationPage from "@/pages/admin-moderation";
import ChefKitchensAdmin from "@/pages/admin/ChefKitchensAdmin";
import SignatureKitchenPage from "@/pages/kitchen/SignatureKitchenPage";
import SignatureKitchenHubPage from "@/pages/kitchen/SignatureKitchenHubPage";
import ConsumerWelcome from "@/pages/ConsumerWelcome";
import ProCareWelcome from "@/pages/procare/ProCareWelcome";
import ProCareIdentity from "@/pages/procare/ProCareIdentity";
import ProCareAttestation from "@/pages/procare/ProCareAttestation";
import ProCareRewards from "@/pages/procare/ProCareRewards";
import ProLaunchpad from "@/pages/procare/ProLaunchpad";
import ProfessionalOnboardingBridge from "@/pages/procare/ProfessionalOnboardingBridge";
import CertifiedProfessionalUnlock from "@/pages/procare/CertifiedProfessionalUnlock";
// DELETED: CommunityTestPage, CommunityPage (no page component exists)

// Additional component imports
// DELETED: MealPlanningHubRevised (comprehensive-meal-planning-revised)
const CravingCreator = lazy(() => import("@/pages/craving-creator"));
const FridgeRescuePage = lazy(() => import("@/pages/fridge-rescue"));
import {
  BreakfastMealsHub,
  LunchMealsHub,
  DinnerMealsHub,
  SnacksMealsHub,
} from "@/features/meals/MealHubFactory";

// DELETED: GameHub, AlcoholHub, WhyVsWhat

// Dashboard navigation pages
import TutorialHub from "@/pages/TutorialHub";
import MyBiometrics from "@/pages/my-biometrics";
const LazyHydrationCenter = lazy(() => import("@/pages/HydrationCenter"));
const HydrationCenter = () => {
  const { t } = useConsumerCopy();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const { requestUpgrade } = useUpgradeModal();
  const hasAccess = purchasedPlanIncludesFeature(user, "hydration_center");
  const requestHydrationUpgrade = useCallback(() => {
    requestUpgrade({
      requiredTier: "pro",
      featureName: t("My Perfect Hydration Center"),
      valueMessage: "Build hydration support around your activity, nutrition context, preferences, barriers, and verified professional guidance—without relying on a generic one-size-fits-all water target.",
    });
  }, [requestUpgrade]);

  useEffect(() => {
    if (user && !hasAccess) requestHydrationUpgrade();
  }, [hasAccess, requestHydrationUpgrade, user]);

  if (!user) return null;
  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-sky-950 to-slate-950 px-4 py-10 text-white">
        <div className="mx-auto max-w-lg rounded-2xl border border-white/15 bg-black/35 p-6 text-center shadow-2xl backdrop-blur-xl">
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-sky-200">{t("Pro feature")}</p>
          <h1 className="mt-2 text-2xl font-bold">{t("My Perfect Hydration Center")}</h1>
          <p className="mt-3 text-sm leading-relaxed text-white/80">
            Basic fluid tracking remains available in Biometrics. Pro unlocks personalized hydration support for activity, nutrition context, barriers, and verified professional guidance.
          </p>
          <button
            type="button"
            onClick={requestHydrationUpgrade}
            className="mt-6 w-full rounded-xl bg-orange-600 px-4 py-3 font-semibold text-white active:bg-orange-700"
            data-testid="hydration-upgrade-button"
          >
            View Pro Plans
          </button>
          <button
            type="button"
            onClick={() => setLocation("/my-biometrics")}
            className="mt-2 w-full rounded-xl bg-white/10 px-4 py-3 font-semibold text-white active:bg-white/20"
          >
            <BackNavigationLabel label="Back to Biometrics" />
          </button>
        </div>
      </div>
    );
  }

  return (
  <Suspense
    fallback={
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-sky-950 to-slate-950 px-4 py-8 text-white">
        <div className="mx-auto max-w-5xl space-y-4">
          <div>
            <h1 className="text-xl font-semibold">{t("My Perfect Hydration Center")}</h1>
            <p className="mt-1 text-sm text-white/70">{t("Track fluids, solve barriers, see what helps")}</p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-slate-950/55 p-5">
            <p className="text-xs uppercase tracking-[.2em] text-white/70">{t("Choose a Hydration door")}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {["Everyday Hydration", "Athletic Hydration", "Sick-Day Hydration", "Liquid Nutrition Support"].map((title) => (
                <div key={title} className="rounded-xl border border-white/15 bg-white/[.04] p-3">
                  <p className="text-sm font-semibold text-white">{title}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    }
  >
    <LazyHydrationCenter />
  </Suspense>
  );
};
import BodyComposition from "@/pages/biometrics/body-composition";
import Sleep from "@/pages/biometrics/sleep";
import GetInspiration from "@/pages/GetInspiration";

// DELETED: All non-MVP pages (hubs, specialty features, etc.)

// ✅ NEW: Unified Food Logging
// import FoodLogToday from "@/pages/FoodLogToday"; // TEMPORARILY DISABLED - File missing
// import FoodLogHistory from "@/pages/FoodLogHistory"; // TEMPORARILY DISABLED - File missing

// DELETED: WomensHealthHub, WomensHealthHubEducational, MensHealthHubEducational, WellnessHub, DailyJournalPage

// Shopping List (core MVP feature)
import ShoppingListMasterView from "@/pages/ShoppingListMasterView";

// Pro Portal (core MVP feature)
const CareTeam = lazy(() => import("@/pages/CareTeam"));
const PhysicianCareTeam = lazy(() => import("@/pages/care-team/PhysicianCareTeam"));
const TrainerCareTeam = lazy(() => import("@/pages/care-team/TrainerCareTeam"));
const PhysicianPortal = lazy(() => import("@/pages/pro/PhysicianPortal"));
const DemoPhysicianWorkspace = lazy(() => import("@/pages/pro/DemoPhysicianWorkspace"));
const MorePage = lazy(() => import("@/pages/More"));
const TipsStrategiesPage = lazy(() => import("@/pages/TipsStrategiesPage"));
const ProPortal = lazy(() => import("@/pages/ProPortal"));
const ProClients = lazy(() => import("@/pages/pro/ProClients"));
const ProClientsPhysician = lazy(() => import("@/pages/pro/ProClientsPhysician"));
const ProClientDashboard = lazy(() => import("@/pages/pro/ProClientDashboard"));
const TrainerClientDashboard = lazy(() => import("@/pages/pro/TrainerClientDashboard"));
const ClinicianClientDashboard = lazy(() => import("@/pages/pro/ClinicianClientDashboard"));
const ProClientNutritionPlan = lazy(() => import("@/pages/ProClientNutritionPlan"));
const ProBoardViewer = lazy(() => import("@/pages/pro/ProBoardViewer"));
const WorkspaceShell = lazy(() => import("@/pages/pro/WorkspaceShell"));
const PerformanceCompetitionBuilder = lazy(() => import("@/pages/pro/PerformanceCompetitionBuilder"));

// Physician Hub Pages
const DiabeticHub = lazy(() => import("@/pages/physician/DiabeticHub"));
const DiabeticMenuBuilder = lazy(() => import("@/pages/physician/DiabeticMenuBuilder"));
const GLP1Hub = lazy(() => import("@/pages/physician/GLP1Hub"));
const GLP1MealBuilder = lazy(() => import("@/pages/physician/GLP1MealBuilder"));
const AntiInflammatoryMenuBuilder = lazy(() => import("@/pages/physician/AntiInflammatoryMenuBuilder"));

// Creator Studio pages
const CreatorStartPage = lazy(() => import("@/pages/creator/CreatorStartPage"));
const CreatorSetupPage = lazy(() => import("@/pages/creator/CreatorSetupPage"));
const CreatorStudioPage = lazy(() => import("@/pages/creator/CreatorStudioPage"));
const CreatorStudioLanding = lazy(() => import("@/pages/creator/CreatorStudioLanding"));

// Craving pages
const ChefsKitchenPage = lazy(() => import("@/pages/lifestyle/ChefsKitchenPage"));
const CreateDishPage = lazy(() => import("@/pages/lifestyle/CreateDishPage"));
const GatheringsPage = lazy(() => import("@/pages/lifestyle/GatheringsPage"));
const MyPerfectGetaway = lazy(() => import("@/pages/lifestyle/MyPerfectGetaway"));
const MyPerfectBeginningPage = lazy(() => import("@/pages/lifestyle/MyPerfectBeginningPage"));
const MyPerfectBeginningStub = lazy(() => import("@/pages/lifestyle/MyPerfectBeginningStub"));
const MyPerfectBeginningCreateMealPage = lazy(() => import("@/pages/lifestyle/MyPerfectBeginningCreateMealPage"));
const MyPerfectBeginningProfilePage = lazy(() => import("@/pages/lifestyle/MyPerfectBeginningProfilePage"));
const MyPerfectPregnancyPage = lazy(() => import("@/pages/MyPerfectPregnancyPage"));
const TrainingNutritionHub = lazy(() => import("@/pages/TrainingNutritionHub"));
const PerformanceNutritionSetupPage = lazy(() => import("@/pages/PerformanceNutritionSetupPage"));
const CravingCreatorLanding = lazy(() => import("@/pages/CravingCreatorLanding"));
const SushiCreator = lazy(() => import("@/pages/SushiCreator"));
const BeverageCreatorHub = lazy(() => import("@/pages/BeverageCreatorHub"));
const AthleteBeverageCreator = lazy(() => import("@/pages/AthleteBeverageCreator"));
const CravingDessertCreator = lazy(() => import("@/pages/CravingDessertCreator"));
const BeverageCreator = lazy(() => import("@/pages/BeverageCreator"));
const ChefPairings = lazy(() => import("@/pages/ChefPairings"));
const PairingsHub = lazy(() => import("@/pages/lifestyle/PairingsHub"));
const PairingsAI = lazy(() => import("@/pages/lifestyle/PairingsAI"));
const DrinkAdvisorComingSoon = lazy(() => import("@/pages/lifestyle/DrinkAdvisorComingSoon"));
const WineListHelper = lazy(() => import("@/pages/lifestyle/WineListHelper"));
const ReduceDrinkingPlan = lazy(() => import("@/pages/lifestyle/ReduceDrinkingPlan"));
// DELETED: CravingPresets
// RETIRED: CravingStudio, DessertStudio, FridgeRescueStudio — moved to client/src/legacy/studio-retired/
import EditProfilePage from "@/pages/profile/EditProfilePage";
import CoachingPreferencesPage from "@/pages/profile/CoachingPreferencesPage";
import LanguagePreferencesPage from "@/pages/profile/LanguagePreferencesPage";
const SavedMeals = lazy(() => import("@/pages/SavedMeals"));

// DELETED: AlcoholHubLanding, AlcoholLeanAndSocial, AlcoholSmartSips, MocktailsLowCalMixers, AlcoholLog
// DELETED: BeerPairing, BourbonSpirits, MealPairingAI, WinePairing (replaced by /lifestyle/pairings-ai)
const WeaningOffTool = lazy(() => import("@/pages/weaning-off-tool"));

// Socializing Hub pages
const SocializingHub = lazy(() => import("@/pages/SocializingHub"));
const SocialFindMeals = lazy(() => import("@/pages/SocialFindMeals"));
const SocialRestaurantGuide = lazy(() => import("@/pages/SocialRestaurantGuide"));
const FastFoodGuidePage = lazy(() => import("@/pages/FastFoodGuidePage"));
const RestaurantFinderPage = lazy(() => import("@/pages/RestaurantFinderPage"));
const MyPerfectBuffetPage = lazy(() => import("@/pages/MyPerfectBuffetPage"));

// Founders page
const FoundersPage = lazy(() => import("@/pages/Founders"));
const CoachesComingSoon = lazy(() => import("@/pages/CoachesComingSoon"));
const BusinessCenter = lazy(() => import("@/pages/BusinessCenter"));
import { BusinessSuiteGate } from "@/components/BusinessSuiteGate";
const BusinessCenterSection = lazy(() => import("@/pages/BusinessCenterSection"));
const PartnerCenter = lazy(() => import("@/pages/PartnerCenter"));
const PromotionsHub = lazy(() => import("@/pages/business/PromotionsHub"));
const PromoRedemption = lazy(() => import("@/pages/PromoRedemption"));
const BusinessOfferJoinPage = lazy(() => import("@/pages/BusinessOfferJoinPage"));
const AdminCampaignManager = lazy(() => import("@/pages/admin/AdminCampaignManager"));
const BugReportsDashboard = lazy(() => import("@/pages/admin/BugReportsDashboard"));
const AcademyLandingPage = lazy(() => import("@/pages/AcademyLandingPage"));
const PartnerProgramsHub = lazy(() => import("@/pages/PartnerProgramsHub"));
const HowPartnershipsWork = lazy(() => import("@/pages/HowPartnershipsWork"));
const PartnerManagement = lazy(() => import("@/pages/PartnerManagement"));
const FoundingPartnerProgram = lazy(() => import("@/pages/FoundingPartnerProgram"));
const FoundingAffiliatePage = lazy(() => import("@/pages/FoundingAffiliatePage"));
const IndustryPartnerships = lazy(() => import("@/pages/IndustryPartnerships"));
const WhiteLabelSolutions = lazy(() => import("@/pages/WhiteLabelSolutions"));
const PublicPartnersHub = lazy(() => import("@/pages/PublicPartnersHub"));
const PublicHealthcarePartnerships = lazy(() => import("@/pages/PublicHealthcarePartnerships"));
const AffiliateOpportunities = lazy(() => import("@/pages/AffiliateOpportunities"));
const AffiliatePathPage = lazy(() => import("@/pages/AffiliatePathPage"));
const AffiliateProgramOverview = lazy(() => import("@/pages/AffiliateProgramOverview"));
const AffiliateDashboard = lazy(() => import("@/pages/AffiliateDashboard"));
const RewardfulConnectionConfirm = lazy(() => import("@/pages/RewardfulConnectionConfirm"));
const CertificationDashboard = lazy(() => import("@/pages/certification/CertificationDashboard"));
const CertificationLesson = lazy(() => import("@/pages/certification/CertificationLesson"));
const CertificationQuiz = lazy(() => import("@/pages/certification/CertificationQuiz"));
const CertificationComplete = lazy(() => import("@/pages/certification/CertificationComplete"));
const CertificationCertificateView = lazy(() => import("@/pages/certification/CertificationCertificateView"));
const AcademyHome = lazy(() => import("@/pages/academy/AcademyHome"));
const PlatformMasteryDashboard = lazy(() => import("@/pages/academy/PlatformMasteryDashboard"));
const PlatformMasteryComplete = lazy(() => import("@/pages/academy/PlatformMasteryComplete"));
const LessonReader = lazy(() => import("@/pages/academy/LessonReader"));
const LearningHub = lazy(() => import("@/pages/learning/LearningHub"));
const PlatformCertDashboard = lazy(() => import("@/pages/learning/PlatformCertDashboard"));
const PlatformCertVideo = lazy(() => import("@/pages/learning/PlatformCertVideo"));
const PlatformCertQuiz = lazy(() => import("@/pages/learning/PlatformCertQuiz"));
const PlatformCertComplete = lazy(() => import("@/pages/learning/PlatformCertComplete"));
const UpdatesInbox = lazy(() => import("@/pages/learning/UpdatesInbox"));
const AdminCertifications = lazy(() => import("@/pages/admin/AdminCertifications"));

// SimpleWalkthroughDemo quarantined - replaced by Quick Tour system

// DELETED: AffiliatesPage

// Vitals Logger - Creating a placeholder for this route
const MyPerfectBeginning = lazy(() => import("@/pages/lifestyle/MyPerfectBeginning"));
const VitalsLogger = () => <div>Vitals Logger - Coming Soon</div>;

// Supplement Hub imports
// REMOVED: SupplementHubLanding (landing page not used - Copilot now routes to /supplement-hub directly)
const SupplementHub = lazy(() => import("@/pages/supplement-hub"));
const SupplementEducationPage = lazy(() => import("@/pages/supplement-education"));

// Companion Nutrition Intelligence (My Perfect Pets)
const PetsHub = lazy(() => import("@/pages/PetsHub"));
const CompanionNutritionHub = lazy(() => import("@/pages/CompanionNutritionHub"));
const DogProfileSetup = lazy(() => import("@/pages/companion/DogProfileSetup"));
const CompanionMealGenerator = lazy(() => import("@/pages/companion/CompanionMealGenerator"));
const DogIngredientScanner = lazy(() => import("@/pages/companion/DogIngredientScanner"));
const CatNutritionHub = lazy(() => import("@/pages/companion/CatNutritionHub"));
const CatIngredientScanner = lazy(() => import("@/pages/companion/CatIngredientScanner"));
const CatProfileSetup = lazy(() => import("@/pages/companion/CatProfileSetup"));

// Admin Dashboard
const AdminDashboard = lazy(() => import("@/pages/AdminDashboard"));

import { COACHES_CORNER_ENABLED } from "@/features/coachCornerFlag";

// Wrapper components for Performance Competition Builder boards
const PerformanceCompetitionBuilderStandalone = (_props: any) => (
  <PerformanceCompetitionBuilder mode="athlete" />
);
const PerformanceCompetitionBuilderProCare = (_props: any) => (
  <PerformanceCompetitionBuilder mode="procare" />
);

const SafeOnboarding = withPageErrorBoundary(OnboardingV3, "Onboarding");
const SafeOnboardingV2 = withPageErrorBoundary(OnboardingV3, "Onboarding V2");
const SafeDashboard = withPageErrorBoundary(DashboardNew, "Dashboard");
const SafeMacroCounter = withPageErrorBoundary(MacroCounter, "Macro Counter");
const SafeMyBiometrics = withPageErrorBoundary(MyBiometrics, "My Biometrics");
const SafeBiometrics = withPageErrorBoundary(MyBiometrics, "Biometrics");
const SafeBodyComposition = withPageErrorBoundary(BodyComposition, "Body Composition");
const SafeSleep = withPageErrorBoundary(Sleep, "Sleep Tracking");
const SafeWeeklyMealBoard = withPageErrorBoundary(WeeklyMealBoard, "Weekly Meal Board");
const SafeBuilders = withPageErrorBoundary(Builders, "Builders");
const SafeShoppingList = withPageErrorBoundary(ShoppingListMasterView, "Shopping List");
const SafeMore = withPageErrorBoundary(MorePage, "More");
const SafeTips = withPageErrorBoundary(TipsStrategiesPage, "Tips");
const SafeCareTeam = withPageErrorBoundary(CareTeam, "Care Team");
const SafePhysicianCareTeam = withPageErrorBoundary(PhysicianCareTeam, "Physician Care Team");
const SafeTrainerCareTeam = withPageErrorBoundary(TrainerCareTeam, "Trainer Care Team");
const SafeProPortal = withPageErrorBoundary(ProPortal, "Pro Portal");
const SafeProClients = withPageErrorBoundary(ProClients, "Pro Clients");
const SafeProClientsPhysician = withPageErrorBoundary(ProClientsPhysician, "Physician Clients");
const SafeProClientDashboard = withPageErrorBoundary(ProClientDashboard, "Client Dashboard");
const SafeTrainerClientDashboard = withPageErrorBoundary(TrainerClientDashboard, "Trainer Dashboard");
const SafeClinicianClientDashboard = withPageErrorBoundary(ClinicianClientDashboard, "Clinician Dashboard");
const SafeProClientNutritionPlan = withPageErrorBoundary(ProClientNutritionPlan, "Client Nutrition Life Plan");
const SafeProBoardViewer = withPageErrorBoundary(ProBoardViewer, "Pro Board Viewer");
const SafeWorkspaceShell = withPageErrorBoundary(WorkspaceShell, "Client Workspace");
const SafeDiabeticHub = withPageErrorBoundary(DiabeticHub, "Diabetic Hub");
const SafeDiabeticMenuBuilder = withPageErrorBoundary(DiabeticMenuBuilder, "Diabetic Menu Builder");
const SafeGLP1Hub = withPageErrorBoundary(GLP1Hub, "Metabolic Medication Hub");
const SafeGLP1MealBuilder = withPageErrorBoundary(GLP1MealBuilder, "Metabolic Medication Builder");
const SafeAntiInflammatoryMenuBuilder = withPageErrorBoundary(AntiInflammatoryMenuBuilder, "Anti-Inflammatory Menu Builder");

const GuardedProPortal = () => <ProCareStudioGuard component={SafeProPortal} />;
const GuardedProClients = () => <ProCareStudioGuard component={SafeProClients} />;
const GuardedProClientsPhysician = () => <ProCareStudioGuard component={SafeProClientsPhysician} />;
const DemoPhysicianWorkspaceRoute = () => <DemoPhysicianWorkspace />;
const PhysicianPortalRoute = () => <PhysicianPortal />;
const GuardedWorkspaceShell = () => <ProCareStudioGuard component={SafeWorkspaceShell} />;
const GuardedProClientDashboard = () => <ProCareStudioGuard component={SafeProClientDashboard} />;
const GuardedProClientNutritionPlan = () => <ProCareStudioGuard component={SafeProClientNutritionPlan} />;
const GuardedTrainerClientDashboard = () => <ProCareStudioGuard component={SafeTrainerClientDashboard} />;
const GuardedClinicianClientDashboard = () => <ProCareStudioGuard component={SafeClinicianClientDashboard} />;
const GuardedProBoardViewer = () => <ProCareStudioGuard component={SafeProBoardViewer} />;
function GuardedCareTeam() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const isProfessional =
    user?.professionalRole === "trainer" ||
    user?.professionalRole === "physician" ||
    user?.professionalRole === "dietitian" ||
    user?.professionalRole === "nurse_practitioner";

  useEffect(() => {
    if (!user || isProfessional) return;
    // Consumer invite links historically target /care-team?code=... . Keep
    // consumers out of the professional Studio surface and move the code into
    // the role-aware relationship flow on More instead.
    setLocation(`/more${window.location.search}`);
  }, [user, isProfessional, setLocation]);

  if (!user || !isProfessional) return null;
  return <ProCareStudioGuard component={SafeCareTeam} />;
}
const GuardedPhysicianCareTeam = () => <ProCareStudioGuard component={SafePhysicianCareTeam} />;
const GuardedTrainerCareTeam = () => <ProCareStudioGuard component={SafeTrainerCareTeam} />;
// Stable module-level wrappers for ProCare client builder routes.
// These MUST stay at module scope — never defined inline inside JSX.
// An inline () => <ProCareStudioGuard /> creates a new reference on every Router render,
// which causes Wouter to unmount/remount the entire subtree (restarting cert checks + board loads).
const GuardedProGeneralNutritionBuilder = () => <ProCareStudioGuard component={GeneralNutritionBuilder} />;
const GuardedProPerformanceCompetitionBuilder = () => <ProCareStudioGuard component={PerformanceCompetitionBuilderProCare} />;
const GuardedProDiabeticBuilder = () => <ProCareStudioGuard component={SafeDiabeticMenuBuilder} />;
const GuardedProGLP1Builder = () => <ProCareStudioGuard component={SafeGLP1MealBuilder} />;
const GuardedProAntiInflammatoryBuilder = () => <ProCareStudioGuard component={SafeAntiInflammatoryMenuBuilder} />;
const GuardedProWeeklyBuilder = () => <ProCareStudioGuard component={SafeWeeklyMealBoard} />;
const GuardedProBeachBodyBuilder = () => <ProCareStudioGuard component={BeachBodyMealBoard} />;
const GuardedWeeklyMealBoard = () => <BuilderAccessGuard builderKey="weekly" component={SafeWeeklyMealBoard} />;
const GuardedMyPerfectMenu = () => <PaywallGuard component={MyPerfectMenu} />;
const ChefHome = lazy(() => import("@/pages/CoachsCorner"));
const ChefWelcome = lazy(() => import("@/pages/CoachCornerWelcome"));
const ChefIntake = lazy(() => import("@/pages/CoachCornerIntake"));
const ChefComplete = lazy(() => import("@/pages/CoachCornerComplete"));
const ChefProgressSlowed = lazy(() => import("@/pages/CoachCornerProgressSlowed"));
const ChefTired = lazy(() => import("@/pages/CoachCornerTired"));
const GuardedChefHome = () => <AskChefGuard component={ChefHome} />;
const GuardedChefWelcome = () => <AskChefGuard component={isChefConversationEnabled() ? ChefConversationEntry : ChefWelcome} />;
const GuardedChefIntake = () => <AskChefGuard component={isChefConversationEnabled() ? ChefConversationEntry : ChefIntake} />;
const GuardedChefComplete = () => <AskChefGuard component={isChefConversationEnabled() ? ChefConversationEntry : ChefComplete} />;
const GuardedChefProgressSlowed = () => <AskChefGuard component={ChefProgressSlowed} />;
const GuardedChefTired = () => <AskChefGuard component={ChefTired} />;
const GuardedShoppingList = () => <PaywallGuard component={SafeShoppingList} />;
const GuardedBeachBodyBuilder = () => <BuilderAccessGuard builderKey="beach_body" component={BeachBodyMealBoard} />;
const GuardedAntiInflammatoryBuilder = () => <BuilderAccessGuard builderKey="anti_inflammatory" component={SafeAntiInflammatoryMenuBuilder} />;
const GuardedGeneralNutritionBuilderEntry = () => <BuilderAccessGuard builderKey="general_nutrition" component={GeneralNutritionBuilderEntry} />;
const GuardedGeneralNutritionBuilder = () => <BuilderAccessGuard builderKey="general_nutrition" component={GeneralNutritionBuilder} />;
const GuardedPerformanceBuilder = () => <ClinicalGuard component={PerformanceCompetitionBuilderStandalone} />;
const GuardedPerformanceHub = () => <ClinicalGuard component={TrainingNutritionHub} />;
const GuardedPerformanceSetup = () => <ClinicalGuard component={PerformanceNutritionSetupPage} />;
const GuardedGeneralNutritionTraining = () => <ClinicalGuard component={GeneralNutritionTrainingPage} />;
const GuardedDiabeticTraining = () => <ClinicalGuard component={DiabeticTrainingPage} />;
const GuardedGLP1Training = () => <ClinicalGuard component={GLP1TrainingPage} />;
const GuardedAntiInflammatoryTraining = () => <ClinicalGuard component={AntiInflammatoryTrainingPage} />;
const GuardedDiabeticBuilder = () => <BuilderAccessGuard builderKey="diabetic" component={SafeDiabeticMenuBuilder} />;
const GuardedGLP1Builder = () => <BuilderAccessGuard builderKey="glp1" component={SafeGLP1MealBuilder} />;
const GuardedSavedMeals = () => <PaywallGuard component={SavedMeals} />;
const GuardedMealBuilderSelection = () => <MealBuildersGuard component={MealBuilderSelection} />;
const GuardedBuilders = () => <MealBuildersGuard component={SafeBuilders} />;
const GuardedCravingCreator = () => <ProGuard component={CravingCreator} />;
const GuardedCravingCreatorLanding = () => <ProGuard component={CravingCreatorLanding} />;
const GuardedCravingDesserts = () => <ProGuard component={CravingDessertCreator} />;
const GuardedBeverageCreator = () => <ProGuard component={BeverageCreator} />;
const GuardedBeverageCreatorHub = () => <ProGuard component={BeverageCreatorHub} />;
const GuardedSushiCreator = () => <ProGuard component={SushiCreator} />;
const GuardedGatheringsPage = () => <ProGuard component={GatheringsPage} />;
const GuardedGetaway = () => <ClinicalGuard component={MyPerfectGetaway} />;
const GuardedPregnancy = () => <ClinicalGuard component={MyPerfectPregnancyPage} />;
const GuardedChefPairings = () => <ProGuard component={ChefPairings} />;
const GuardedPairingsHub = () => <ProGuard component={PairingsHub} />;
const GuardedPairingsAI = () => <ProGuard component={PairingsAI} />;
const GuardedWineListHelper = () => <ProGuard component={WineListHelper} />;
const GuardedReduceDrinkingPlan = () => <ProGuard component={ReduceDrinkingPlan} />;
const GuardedPetsHub = () => <ProGuard component={PetsHub} />;
const GuardedCompanionHub = () => <ProGuard component={CompanionNutritionHub} />;
const GuardedDogProfileSetup = () => <ProGuard component={DogProfileSetup} />;
const GuardedCompanionMealGenerator = () => <ProGuard component={CompanionMealGenerator} />;
const GuardedDogIngredientScanner = () => <ProGuard component={DogIngredientScanner} />;

const GuardedCatIngredientScanner = () => <ProGuard component={CatIngredientScanner} />;
const GuardedCatNutritionHub = () => <ProGuard component={CatNutritionHub} />;
const GuardedCatProfileSetup = () => <ProGuard component={CatProfileSetup} />;
const GuardedSocializingHub = () => <ProGuard component={SocializingHub} />;
const GuardedSocialFindMeals = () => <ProGuard component={SocialFindMeals} />;
const GuardedSocialRestaurantGuide = () => <ProGuard component={SocialRestaurantGuide} />;
const GuardedFastFoodGuidePage = () => <ProGuard component={FastFoodGuidePage} />;
const GuardedRestaurantFinderPage = () => <ProGuard component={RestaurantFinderPage} />;
const GuardedMyPerfectBuffetPage = () => <ProGuard component={MyPerfectBuffetPage} />;
const GuardedMyPerfectBeginning = () => <ProGuard component={MyPerfectBeginningPage} />;
const GuardedMyPerfectBeginningStub = () => <ProGuard component={MyPerfectBeginningStub} />;
const GuardedMyPerfectBeginningProfile = () => <ProGuard component={MyPerfectBeginningProfilePage} />;

// Stable module-level wrappers for Business Suite gated routes.
// These MUST stay at module scope — never defined inline inside JSX.
// An inline () => <BusinessSuiteGate /> creates a new component type on every Router
// render, which causes Wouter to unmount/remount the active page on every auth refresh
// (profile load, refreshUser, navigation), resetting all local state and scroll position.
const GatedBusinessCenter = () => <BusinessSuiteGate><BusinessCenter /></BusinessSuiteGate>;
const GatedAffiliateDashboard = () => <BusinessSuiteGate><AffiliateDashboard /></BusinessSuiteGate>;
const GatedAffiliateProgramOverview = () => <BusinessSuiteGate><AffiliateProgramOverview /></BusinessSuiteGate>;
const GatedAffiliateOpportunities = () => <BusinessSuiteGate><AffiliateOpportunities /></BusinessSuiteGate>;
const GatedAffiliatePathPage = () => <BusinessSuiteGate><AffiliatePathPage /></BusinessSuiteGate>;
const GatedCertificationComplete = () => <BusinessSuiteGate><CertificationComplete /></BusinessSuiteGate>;
const GatedCertificationCertificateView = () => <BusinessSuiteGate><CertificationCertificateView /></BusinessSuiteGate>;
const GatedCertificationQuiz = () => <BusinessSuiteGate><CertificationQuiz /></BusinessSuiteGate>;
const GatedCertificationLesson = () => <BusinessSuiteGate><CertificationLesson /></BusinessSuiteGate>;
const GatedCertificationDashboard = () => <BusinessSuiteGate><CertificationDashboard /></BusinessSuiteGate>;
const GatedPartnerProgramsHub = () => <BusinessSuiteGate><PartnerProgramsHub /></BusinessSuiteGate>;
const GatedCreatorStudioLanding = () => <BusinessSuiteGate><CreatorStudioLanding /></BusinessSuiteGate>;
const GatedCreatorStudioStart = () => <BusinessSuiteGate><CreatorStartPage /></BusinessSuiteGate>;
const GatedCreatorStudioSetup = () => <BusinessSuiteGate><CreatorSetupPage /></BusinessSuiteGate>;
const GatedCreatorStudioWorkspace = () => <BusinessSuiteGate><CreatorStudioPage /></BusinessSuiteGate>;
const GatedPartnerManagement = () => <BusinessSuiteGate><PartnerManagement /></BusinessSuiteGate>;
const GatedHowPartnershipsWork = () => <BusinessSuiteGate><HowPartnershipsWork /></BusinessSuiteGate>;
const GatedFoundingPartnerProgram = () => <BusinessSuiteGate><FoundingPartnerProgram /></BusinessSuiteGate>;
const GatedFoundingAffiliatePage = () => <BusinessSuiteGate><FoundingAffiliatePage /></BusinessSuiteGate>;
const GatedAcademyLandingPage = () => <BusinessSuiteGate><AcademyLandingPage /></BusinessSuiteGate>;
const GatedIndustryPartnerships = () => <BusinessSuiteGate><IndustryPartnerships /></BusinessSuiteGate>;
const GatedPublicHealthcarePartnerships = () => <BusinessSuiteGate><PublicHealthcarePartnerships /></BusinessSuiteGate>;
const GatedWhiteLabelSolutions = () => <BusinessSuiteGate><WhiteLabelSolutions /></BusinessSuiteGate>;
const GatedBusinessCenterSection = () => <BusinessSuiteGate><BusinessCenterSection /></BusinessSuiteGate>;
const GatedPartnerCenter = () => <BusinessSuiteGate><PartnerCenter /></BusinessSuiteGate>;

// Stable module-level wrappers for AdminGuard routes — must stay at module scope.
const GuardedAdminCertifications = () => <AdminGuard component={AdminCertifications} />;
const GuardedAdminCampaignManager = () => <AdminGuard component={AdminCampaignManager} />;
const GuardedBugReportsDashboard = () => <AdminGuard component={BugReportsDashboard} />;

function LegacyProCareTrainingRedirect() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    setLocation("/certifications/procare_certification");
  }, [setLocation]);

  return null;
}

function LegacyDiabetesSupportRedirect() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    setLocation("/diabetic-hub", { replace: true });
  }, [setLocation]);

  return null;
}

export default function Router() {
  const { t } = useConsumerCopy();
  const [location, setLocation] = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const guardRedirectedRef = useRef(false);
  const isDesktopView = useIsDesktop();
  const [founderProbe, setFounderProbe] = useState<{ accountId: string; authority: boolean } | null>(null);
  const studioTiming = useMemo(() => beginStudioNavigation(location), [location, user?.id]);
  useEffect(() => {
    if (!studioTiming) return;
    // Code only; neither page is mounted and no protected page data is prefetched.
    preloadStudioPage(location).then(() => studioTiming.codeLoaded("professional", "ready"))
      .catch(() => studioTiming.codeLoaded("professional", "error"));
    preloadStudioDemoPage(location).then(() => studioTiming.codeLoaded("demo", "ready"))
      .catch(() => studioTiming.codeLoaded("demo", "error"));
  }, [location, studioTiming]);

  useEffect(() => {
    if (!import.meta.env.DEV || authLoading) return;
    const accountId = user?.id ?? "";
    if (!accountId) {
      setFounderProbe({ accountId: "", authority: false });
      return;
    }
    let active = true;
    setFounderProbe(null);
    getDemoContext().then(result => {
      if (!active) return;
      const grant = result.grant;
      const current = isDemoGrantCurrent(grant);
      setFounderProbe({
        accountId,
        authority: grant.userId === accountId &&
          grant.authority === "development_founder" &&
          grant.lifetime === "permanent_founder" &&
          grant.expiresAt === null &&
          current,
      });
    }).catch(() => {
      if (active) setFounderProbe({ accountId, authority: false });
    });
    return () => { active = false; };
  }, [authLoading, user?.id]);

  const founderIsCurrentAccount = Boolean(user?.id && founderProbe?.accountId === user.id);
  const isFounderDevelopmentSession = import.meta.env.DEV && founderIsCurrentAccount && founderProbe?.authority === true;
  // Unlike pilot authority, page selection does not require an active grant.
  // Expired/revoked/unavailable demo authority must show the original guard's
  // denial, not quietly substitute a different Physician interface again.
  const isOriginalPhysicianStudio = import.meta.env.DEV &&
    user?.developmentPhysicianStudioInterface === "original";
  const isFounderPilotRoute = isDevelopmentFounderPilotRoute(
    import.meta.env.DEV, isFounderDevelopmentSession, location,
  );
  const authRoutes = ["/auth", "/welcome", "/login", "/signup", "/forgot-password", "/reset-password", "/logout", "/signout", "/auth/logout"];
  const isAuthRoute = authRoutes.includes(location);

  useEffect(() => {
    const handleProfessionalLegalRequired = (event: Event) => {
      if (!user?.isProCare || !user.professionalRole || user.professionalRole === "business") return;
      const detail = (event as CustomEvent<{
        returnTo?: string;
        action?: ProfessionalLegalRecoveryAction;
      }>).detail;
      setLocation(createProfessionalLegalRecoveryUrl(
        detail?.returnTo || location,
        detail?.action || "professional-workspace",
        user.id,
      ));
    };
    window.addEventListener(
      "mpm:professional-legal-required",
      handleProfessionalLegalRequired,
    );
    return () => window.removeEventListener(
      "mpm:professional-legal-required",
      handleProfessionalLegalRequired,
    );
  }, [location, setLocation, user?.id, user?.isProCare, user?.professionalRole]);

  // Add fallback protection
  if (!location) {
    return <DashboardNew />;
  }

  // Pages where BottomNav should NOT appear (pre-login/onboarding pages only)
  const hideBottomNavRoutes = [
    "/demo-physician",
    "/",
    "/auth",
    "/login",
    "/welcome",
    "/guest-builder",
    "/guest-suite",
    "/forgot-password",
    "/reset-password",
    "/rewardful/connect/confirm",
    "/onboarding",
    "/onboarding-v2",
    "/pricing",
    "/checkout/success",
    "/consumer-welcome",
    "/procare-welcome",
    "/procare-identity",
    "/procare-rewards",
    "/procare-attestation",
    "/pro-launchpad",
    "/professional-dashboard",
    "/professional-onboarding-bridge",
    "/procare-certified",
    "/procare-training",
    "/procare-info",
    "/family-info",
    "/personal-guidance-info",
    "/performance/setup",
    "/coach-corner/welcome",
    "/coach-corner/intake",
    "/coach-corner/complete",
    "/coach-corner/home",
    "/coach-corner/progress-slowed",
    "/coach-corner/tired",
    "/my-perfect-beginning/parents-corner",
    "/lifestyle/my-perfect-beginning/parents-corner",
    "/business/start",
    "/business/setup",
    "/business/join",
    "/activate/business-pilot",
  ];

  const loading = authLoading;
  const shouldShowBottomNav =
    (user?.operatingStatus !== "demo_only" || isOriginalPhysicianStudio) &&
    !hideBottomNavRoutes.includes(location) &&
    !location.startsWith("/join/clinic") &&
    !location.startsWith("/join/business-offer") &&
    !location.startsWith("/business-center") &&
    location !== "/partners" &&
    !location.startsWith("/partners/") &&
    !(location === "/academy" && !user) &&
    location !== "/business-dashboard" &&
    location !== "/business/dashboard" &&
    location !== "/business-organizations" &&
    location !== "/org-success-center";

  const isClinicianUser =
    user?.role === "coach" ||
    user?.role === "trainer" ||
    user?.role === "physician" ||
    user?.professionalRole === "trainer" ||
    user?.professionalRole === "physician";

  const isInPersonalBuilder =
    location === "/general-nutrition-builder" ||
    location === "/general-nutrition-builder/build" ||
    location === "/performance-competition-builder";

  const isInClinicWorkspace =
    location.startsWith("/care-team") ||
    location.startsWith("/pro-portal") ||
    location.startsWith("/pro/");

  const showClinicianNav = isClinicianUser && isInClinicWorkspace && !isInPersonalBuilder;

  // Routes that DON'T require onboarding or macro completion
  const ungatedRoutes = [
    "/demo-physician",
    "/lifestyle/ai-pairing-advisor",
    // Dev-only responsive regression harnesses — never gated in development
    ...(import.meta.env.DEV
      ? ["/test-modal-bounds", "/__modal-test__", "/__sheet-test__", "/rewardful/connect/confirm"]
      : []),
    "/", "/auth", "/welcome", "/login", "/signup",
    "/guest-builder", "/guest-suite",
    "/forgot-password", "/reset-password", "/pilot/activate",
    "/onboarding", "/onboarding-v2", "/onboarding/extended",
    "/pricing", "/paywall", "/apply-guidance",
    "/checkout/success",
    "/consumer-welcome", "/procare-welcome", "/procare-identity", "/procare-rewards", "/procare-attestation", "/pro-launchpad", "/professional-dashboard", "/professional-onboarding-bridge", "/procare-certified", "/procare-training",
    "/trainer-welcome", "/physician-welcome",
    "/procare-info", "/family-info", "/personal-guidance-info",
    "/privacy", "/privacy-policy", "/terms", "/delete-account",
    "/m", // shared meal links
    "/partners",
    "/profile", "/settings",
    "/home",
    "/business/join",
    "/join/clinic",
    "/activate/business-pilot",
    "/business/start",
    "/business-dashboard",
    "/business/setup",
  ];

  const isUngatedRoute =
    isPublicMarketingRoute(location) ||
    ungatedRoutes.some(r => location === r || location.startsWith(r + "/"));
  const isMacroRoute = location === "/macro-counter" || location.startsWith("/macro-counter");

  const isProfessionalUser =
    user?.professionalRole === "trainer" ||
    user?.professionalRole === "physician" ||
    user?.professionalRole === "business";

  // Onboarding + Macro route guards with toast feedback
  useEffect(() => {
    if (loading || !user || isUngatedRoute || isMacroRoute || isFounderPilotRoute) return;
    // Only a short-lived, account-bound More navigation continuation skips
    // personal onboarding. Every Organization API retains its existing gates.
    if (isBusinessPilotOrganizationEntry(sessionStorage, import.meta.env.DEV, location, user.id)) return;
    if (user.id.startsWith("guest-") || user.isTester) return;
    if (guardRedirectedRef.current) return;

    // Professionals (trainers, physicians) are never subject to consumer guards.
    // They have their own onboarding path and do not need a macro profile to use the app.
    if (isProfessionalUser) return;

    // Guard 0: Purchase-required mode — set when user arrives via /pricing?required=true
    // Keeps the user on the pricing page until they have an active paid subscription.
    const purchaseRequired = localStorage.getItem("mpm_purchase_required") === "true";
    if (purchaseRequired) {
      if (hasActivePaidSubscription(user)) {
        localStorage.removeItem("mpm_purchase_required");
      } else {
        guardRedirectedRef.current = true;
        setLocation("/pricing?required=true");
        setTimeout(() => { guardRedirectedRef.current = false; }, 1000);
        return;
      }
    }

    // Guard 1: Onboarding must be complete (only for paid consumers)
    if (hasActivePaidSubscription(user) && !user.onboardingCompletedAt) {
      guardRedirectedRef.current = true;
      toast({
        title: t("Almost there!"),
        description: "Let's finish setting up your safety profile first.",
      });
      setLocation("/onboarding");
      setTimeout(() => { guardRedirectedRef.current = false; }, 1000);
      return;
    }

    // Guard 2: Macro profile must be complete (age, height, weight required — consumers only)
    const hasMacroProfile = user.hasSavedMacroProfile === true || (user.age && user.height && user.weight);
    const hasLocalMacroSettings = (() => {
      try {
        const s = localStorage.getItem("macro_calculator_settings");
        if (!s) return false;
        const p = JSON.parse(s);
        return p.age && (p.heightFt || p.heightCm) && (p.weightLbs || p.weightKg);
      } catch { return false; }
    })();
    // Allow intentional navigation from Macro Calculator to Biometrics Lab Values
    // so users can enter medication & lab details before finishing macro targets.
    const isBiometricsLabEntryFromCalculator =
      location === "/my-biometrics" &&
      typeof window !== "undefined" &&
      (() => {
        const sp = new URLSearchParams(window.location.search);
        return sp.get("section") === "labs" || sp.get("from") === "macro-calculator";
      })();

    if (!hasMacroProfile && !hasLocalMacroSettings && !isBiometricsLabEntryFromCalculator) {
      guardRedirectedRef.current = true;
      toast({
        title: t("One more step"),
        description: t("We need your macro profile to generate accurate meals."),
      });
      setLocation("/macro-counter?from=onboarding");
      setTimeout(() => { guardRedirectedRef.current = false; }, 1000);
      return;
    }
  }, [location, user, loading, isProfessionalUser, isFounderPilotRoute]);

  // The recognized Development founder uses the ORIGINAL Physician routes and
  // their existing guards. This is presentation only: server demo restrictions,
  // role checks, client authorization and clinical readiness remain unchanged.

  if (
    import.meta.env.DEV &&
    user &&
    !authLoading &&
    !isAuthRoute &&
    (!founderProbe || founderProbe.accountId !== user.id)
  ) {
    if (isStudioTransitionRoute(location)) {
      return <StudioTransitionPanel title={t("Opening your Studio workspace")} detail="Resolving secure workspace access…" />;
    }
    return <div className="min-h-[100dvh] grid place-items-center bg-[#201c19] text-white/75 text-sm">{t("Resolving secure workspace…")}</div>;
  }

  // Do not mount/cache-render a live professional page while redirecting.
  // Other restricted accounts and Production retain the isolated demo shell.
  if (!authLoading && user?.operatingStatus === "demo_only" && !isAuthRoute && !isFounderPilotRoute && !isOriginalPhysicianStudio) {
    return <Suspense fallback={developmentStudioLoadingEnabled
      ? <StudioTransitionPanel title={t("Opening your Clinic workspace")} detail="Preparing the page…" />
      : <p role="status">{t("Loading isolated demo workspace…")}</p>}><DemoPhysicianWorkspace /></Suspense>;
  }
  // The marker chooses original pages, never permission. This adapter verifies
  // the server-issued local authority on every navigation, and cannot mount a
  // live-data page. The ordinary live Studio guards remain unchanged.
  if (!authLoading && user && isOriginalPhysicianStudio && isOriginalDevelopmentStudioPath(location)) {
    return <Suspense fallback={<StudioTransitionPanel title="Opening your Physician Studio" />}>
      <DevelopmentPhysicianStudio key={`${user.id}|${location}`} />
    </Suspense>;
  }
  return (
    <>
      <ScrollRestorer />
      <Suspense
        fallback={
          developmentStudioLoadingEnabled && isStudioTransitionRoute(location)
          ? <StudioTransitionPanel title={t("Opening your Studio workspace")} detail="Preparing the page…" />
          : <div className="min-h-screen flex items-center justify-center bg-black text-white/60 text-sm">
            Loading...
          </div>
        }
      >
      <Switch>
        {/* Root route — AppRouter handles redirect to /welcome, /onboarding, or /dashboard */}
        <Route path="/">{() => null}</Route>
        {/* Dev-only: responsive modal bounds test harness — static import, not lazy */}
        {import.meta.env.DEV && (
          <Route path="/test-modal-bounds" component={ModalBoundsTestPage} />
        )}
        {/* Public shared meal preview — no auth required */}
        <Route path="/m/:shareToken" component={lazy(() => import("@/pages/SharedMealPage"))} />
        {/* Core Routes */}
        <Route path="/welcome" component={Welcome} />
        <Route path="/guest-builder" component={GuestBuilder} />
        <Route path="/guest-suite" component={GuestBuilder} />
        <Route path="/home" component={Home} />
        <Route path="/auth" component={Auth} />
        <Route path="/login" component={Auth} />
        <Route path="/join/clinic" component={lazy(() => import("@/pages/ClinicPilotJoinPage"))} />
        <Route path="/join/business-offer" component={BusinessOfferJoinPage} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/pilot/activate" component={lazy(() => import("@/pages/PilotActivation"))} />
        <Route path="/pricing" component={PricingPage} />
        <Route path="/apply-guidance" component={() => <CoachingAdminGate component={ApplyGuidance} />} />
        <Route path="/paywall" component={PricingPage} />
        <Route path="/select-builder" component={GuardedMealBuilderSelection} />
        <Route path="/onboarding/extended" component={ExtendedOnboarding} />
        <Route path="/checkout/success" component={CheckoutSuccess} />
        <Route path="/billing/success" component={CheckoutSuccess} />
        <Route path="/activate/business-pilot" component={lazy(() => import("@/pages/BusinessPilotActivation"))} />
        <Route path="/business/start" component={lazy(() => import("@/pages/BusinessStart"))} />
        <Route path="/business/setup" component={lazy(() => import("@/pages/BusinessSetup"))} />
        <Route path="/business/dashboard" component={BusinessDashboard} />
        <Route path="/business-dashboard" component={BusinessDashboard} />
        <Route path="/business-organizations" component={OrganizationHub} />
        <Route path="/business/join" component={lazy(() => import("@/pages/BusinessInviteAccept"))} />
        <Route path="/org-success-center" component={lazy(() => import("@/pages/OrganizationSuccessCenter"))} />
        <Route path="/family-info" component={FamilyInfoPage} />
        <Route path="/household-profiles" component={HouseholdProfilesPage} />
        <Route path="/procare-info" component={ProCareInfoPage} />
        <Route path="/personal-guidance-info" component={PersonalGuidanceInfoPage} />
        <Route path="/admin-moderation" component={AdminModerationPage} />
        <Route path="/admin/professional-requests" component={lazy(() => import("@/pages/admin/ProfessionalIdentityRequests"))} />
        {import.meta.env.DEV && <Route path="/demo-physician" component={isOriginalPhysicianStudio ? GuardedProClientsPhysician : DemoPhysicianWorkspaceRoute} />}
        <Route path="/admin/chef-kitchens" component={ChefKitchensAdmin} />
        <Route path="/admin/pilots">
          <PilotProgramAdmin showDevelopmentMfaStatus={isFounderPilotRoute} />
        </Route>
        <Route path="/kitchens" component={SignatureKitchenHubPage} />
        <Route path="/kitchen/:slug" component={SignatureKitchenPage} />
        <Route path="/consumer-welcome" component={ConsumerWelcome} />
        <Route path="/procare-welcome" component={ProCareWelcome} />
        <Route path="/trainer-welcome" component={ProCareWelcome} />
        <Route path="/physician-welcome" component={ProCareWelcome} />
        <Route path="/procare-identity" component={ProCareIdentity} />
        <Route path="/procare-rewards" component={ProCareRewards} />
        <Route path="/procare-attestation" component={ProCareAttestation} />
        <Route path="/pro-launchpad" component={ProLaunchpad} />
        <Route path="/professional-dashboard" component={ProLaunchpad} />
        <Route path="/professional-onboarding-bridge" component={ProfessionalOnboardingBridge} />
        <Route path="/procare-certified" component={CertifiedProfessionalUnlock} />
        <Route path="/procare-training" component={LegacyProCareTrainingRedirect} />
        <Route path="/ace-profile" component={lazy(() => import("@/pages/AceProfilePage"))} />
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/welcome" component={GuardedChefWelcome} />}
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/intake" component={GuardedChefIntake} />}
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/complete" component={GuardedChefComplete} />}
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/home" component={GuardedChefHome} />}
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/progress-slowed" component={GuardedChefProgressSlowed} />}
        {COACHES_CORNER_ENABLED && <Route path="/coach-corner/tired" component={GuardedChefTired} />}
        {/* DELETED: CommunityTestPage, CommunityPage routes */}
        <Route path="/onboarding" component={SafeOnboarding} />
        <Route path="/onboarding-v2" component={SafeOnboardingV2} />
        <Route path="/dashboard" component={SafeDashboard} />
        <Route path="/foods-i-enjoy" component={GuardedMyPerfectMenu} />
        <Route path="/foods-i-enjoy/preferences" component={FoodsIEnjoy} />
        <Route path="/tutorials" component={TutorialHub} />
        <Route path="/learn" component={Learn} />
        <Route path="/get-inspiration" component={GetInspiration} />
        <Route path="/privacy" component={PrivacySecurity} />
        <Route path="/privacy-policy" component={PrivacyPolicy} />
        <Route path="/terms" component={TermsOfService} />
        <Route path="/delete-account" component={DeleteAccount} />
        {/* Profile Edit Page */}
        <Route path="/profile" component={EditProfilePage} />
        <Route path="/coaching-preferences" component={CoachingPreferencesPage} />
        <Route path="/language-preferences" component={LanguagePreferencesPage} />
        <Route path="/saved-meals" component={GuardedSavedMeals} />
        {/* DELETED: AffiliatesPage, FoundersPage, FoundersSubmit, Changelog routes */}
        {/* DELETED: MealPlanning, LowGlycemicCarbPage, AiMealCreatorPage, MealPlanningHubRevised routes */}
        <Route path="/lifestyle" component={LifestyleLandingPage} />
        {/* Creator Studio — all routes open to all users */}
        <Route path="/creator-studio" component={CreatorStudioLanding} />
        <Route path="/creator/start" component={CreatorStartPage} />
        <Route path="/creator/setup" component={CreatorSetupPage} />
        <Route path="/creator/studio" component={CreatorStudioPage} />
        {/* DELETED: /healthy-kids-meals, /kids-meals, /toddler-meals routes (Phase 1 cleanup) */}
        <Route path="/glp1-meals-tracking" component={GLP1MealsTracking} />
        <Route path="/lifestyle/my-perfect-pregnancy" component={GuardedPregnancy} />
        <Route path="/lifestyle/my-perfect-beginning" component={GuardedMyPerfectBeginning} />
        <Route path="/lifestyle/my-perfect-beginning/create-meal" component={lazy(() => import("@/pages/lifestyle/MyPerfectBeginningCreateMealPage"))} />
        <Route path="/lifestyle/my-perfect-beginning/parents-corner" component={lazy(() => import("@/pages/MyPerfectBeginningParentsCorner"))} />
        <Route path="/my-perfect-beginning/parents-corner" component={lazy(() => import("@/pages/MyPerfectBeginningParentsCorner"))} />
        <Route path="/lifestyle/my-perfect-beginning/profile" component={GuardedMyPerfectBeginningProfile} />
        <Route path="/lifestyle/my-perfect-beginning/journey" component={GuardedMyPerfectBeginningStub} />
        <Route path="/lifestyle/my-perfect-beginning/better-favorites" component={GuardedMyPerfectBeginningStub} />
        <Route path="/lifestyle/my-perfect-beginning/lunchbox" component={GuardedMyPerfectBeginningStub} />
        <Route path="/lifestyle/my-perfect-beginning/nutrition-support" component={GuardedMyPerfectBeginningStub} />
        <Route path="/lifestyle/my-perfect-beginning/growth" component={GuardedMyPerfectBeginningStub} />
        <Route path="/performance" component={GuardedPerformanceHub} />
        <Route path="/performance/setup" component={GuardedPerformanceSetup} />
        <Route path="/general-nutrition/training" component={GuardedGeneralNutritionTraining} />
        <Route path="/diabetic-builder" component={DiabeticBuilderEntry} />
        <Route path="/glp1-builder" component={GLP1BuilderEntry} />
        <Route path="/anti-inflammatory-builder" component={AntiInflammatoryBuilderEntry} />
        <Route path="/diabetic/training" component={GuardedDiabeticTraining} />
        <Route path="/glp1/training" component={GuardedGLP1Training} />
        <Route path="/anti-inflammatory/training" component={GuardedAntiInflammatoryTraining} />
        <Route path="/lifestyle/my-perfect-getaway" component={GuardedGetaway} />
        <Route path="/lifestyle/my-perfect-gatherings" component={GuardedGatheringsPage} />
        <Route path="/lifestyle/ultimate-experiences" component={GuardedGatheringsPage} />
        <Route path="/lifestyle/chefs-kitchen" component={withGate(ChefsKitchenPage, 'chefsKitchen')} />
        <Route path="/lifestyle/create-a-dish" component={withGate(CreateDishPage, 'chefsKitchen')} />
        <Route path="/lifestyle/beverage-creator" component={GuardedBeverageCreator} />
        <Route path="/lifestyle/beverage-hub" component={GuardedBeverageCreatorHub} />
        <Route path="/lifestyle/athlete-beverage-creator" component={AthleteBeverageCreator} />
        <Route path="/lifestyle/sushi-creator" component={GuardedSushiCreator} />
        <Route path="/sushi-creator" component={GuardedSushiCreator} />
        <Route path="/lifestyle/chef-pairings" component={GuardedChefPairings} />
        <Route path="/lifestyle/pairings-hub" component={GuardedPairingsHub} />
        <Route path="/lifestyle/ai-pairing-advisor" component={DrinkAdvisorComingSoon} />
        <Route path="/lifestyle/pairings-ai" component={GuardedPairingsAI} />
        <Route path="/lifestyle/wine-list-helper" component={GuardedWineListHelper} />
        <Route path="/lifestyle/reduce-drinking-plan" component={GuardedReduceDrinkingPlan} />
        <Route path="/craving-creator" component={GuardedCravingCreator} />
        <Route path="/fridge-rescue" component={FridgeRescuePage} />
        {/* Companion Nutrition Intelligence (My Perfect Pets) — Pro+ */}
        <Route path="/companion" component={GuardedPetsHub} />
        <Route path="/companion/dogs" component={GuardedCompanionHub} />
        <Route path="/companion/setup" component={GuardedDogProfileSetup} />
        <Route path="/companion/setup/:id" component={GuardedDogProfileSetup} />
        <Route path="/companion/generator" component={GuardedCompanionMealGenerator} />
        <Route path="/companion/scanner" component={GuardedDogIngredientScanner} />
        <Route path="/companion/cats" component={GuardedCatNutritionHub} />
        <Route path="/companion/cat-setup" component={GuardedCatProfileSetup} />
        <Route path="/companion/cat-setup/:id" component={GuardedCatProfileSetup} />
        <Route path="/companion/cat-generator" component={GuardedCompanionMealGenerator} />
        <Route path="/companion/cat-scanner" component={GuardedCatIngredientScanner} />
        <Route path="/ab-testing-demo" component={ABTestingDemo} />
        {/* DELETED: HolidayFeastPlannerPage, MealFinderPage, BreakfastMealsHub, LunchMealsHub, DinnerMealsHub, SnacksMealsHub, CulturalCuisinesPage, VegetableFiberInfo, PotluckPlanner, RestaurantGuide (old) routes */}
        {/* Socializing Hub Routes — Pro+ */}
        <Route path="/social-hub" component={GuardedSocializingHub} />
        <Route path="/social-hub/find" component={GuardedSocialFindMeals} />
        <Route path="/social-hub/restaurant-guide" component={GuardedSocialRestaurantGuide} />
        <Route path="/social-hub/fast-food" component={GuardedFastFoodGuidePage} />
        <Route path="/social-hub/restaurant-finder" component={GuardedRestaurantFinderPage} />
        <Route path="/my-perfect-buffet" component={GuardedMyPerfectBuffetPage} />
        {/* DELETED: SmartWeekBuilder, AdultBeverageHubPage routes */}
        <Route path="/macro-counter" component={SafeMacroCounter} />
        {/* DELETED: All kids meal routes, all alcohol hub routes */}
        <Route path="/my-biometrics" component={SafeMyBiometrics} />
        <Route path="/hydration" component={HydrationCenter} />
        {/* Biometric sub-pages */}
        <Route path="/biometrics" component={SafeBiometrics} />
        <Route path="/biometrics/body-composition" component={SafeBodyComposition} />
        <Route path="/biometrics/sleep" component={SafeSleep} />
        {/* ✅ NEW: Unified Food Logging Routes */}
        {/* <Route path="/food" component={FoodLogToday} /> */}{" "}
        {/* TEMPORARILY DISABLED - File missing */}
        {/* <Route path="/food/history" component={FoodLogHistory} /> */}{" "}
        {/* TEMPORARILY DISABLED - File missing */}
        {/* 🔄 REDIRECTS: Old meal logging URLs to new unified system */}
        <Route path="/meal-log/history">
          {() => {
            window.location.href = "/my-biometrics";
            return null;
          }}
        </Route>
        <Route path="/meal-log">
          {() => {
            window.location.href = "/my-biometrics";
            return null;
          }}
        </Route>
        {/* DELETED: WellnessHub, DailyJournalPage, WomensHealthHubEducational, MensHealthHubEducational routes */}
        {/* DELETED: Redirects to deleted hormone hub pages */}
        {/* DELETED: InspirationJournal, DailyJournal, WeeklyNewsletter, TrackWater routes */}
        {/* DELETED: All meal planning hub pages, specialty routes: MasterShoppingList, VoiceSettings, SimplePlanPage, SupplementHub, LabValueSupport, LearnToCook, KidsMealsHub, BloodSugarHub, BodyComposition, CycleTracking, Calendar, SupplementEducation, SuccessStories, DailySummary, WinePairing, MealPairingAI, UpgradePage, WellnessCompanion, StressEatingSolution, PlanBuilderHub */}
        {/* Cafeteria Setup route: show page if enabled; otherwise Coming Soon */}
        <Route path="/cafeteria-setup">
          <ComingSoon
            title={t("Cafeteria Setup")}
            blurb="We'll auto-generate meals from your onboarding preferences here."
            hint={t("For now, use Add from Menu or Fridge Rescue.")}
            ctaLabel="Open Weekly Meal Board"
            ctaHref="/weekly-meal-board"
          />
        </Route>
        {/* DELETED: TemplateHub route */}
        <Route path="/weekly" component={GuardedWeeklyMealBoard} />
        {/* DELETED: PlanBuilderTurbo, ProteinPlannerPage, PlanBuilderHub, CompetitionBeachbodyBoard routes */}
        <Route path="/builders" component={GuardedBuilders} />
        <Route path="/planner">{() => { window.location.replace("/builders"); return null; }}</Route>
        <Route path="/weekly-meal-board" component={GuardedWeeklyMealBoard} />
        <Route path="/beach-body-meal-board" component={GuardedBeachBodyBuilder} />
        {/* Legacy redirects - redirect Classic Builder to Weekly Meal Board */}
        <Route path="/plan-builder/classic" component={SafeWeeklyMealBoard} />
        <Route path="/builder/classic" component={SafeWeeklyMealBoard} />
        {/* DELETED: PlanBuilderTurbo route */}
        {/* DELETED: CravingHub, CravingPresetsPage, SearchPage, PhysicianReportView, SmartMenuBuilder routes */}
        {/* DELETED: GLP1Hub, GLP1MealBuilder, SpecialtyDietsHub, HormonePresetDetail, HormonePreviewWeeklyBoard, ToughDayCompanion, DiabetesSupport routes */}
        {/* Health Support Routes */}
        {/* Meal Log History Route */}
        {/* <Route path="/meal-log-history" component={MealLogHistoryPage} /> */}{" "}
        {/* TEMPORARILY DISABLED - File missing */}
        {/* Shopping List Routes */}
        <Route path="/shopping-list-v2" component={GuardedShoppingList} />
        <Route path="/shopping-list" component={GuardedShoppingList} />
        {/* ProCare Feature Routes (ProCare Cover → Care Team → Pro Portal → Client Dashboard → Performance & Competition Builder) */}
        <Route path="/more" component={SafeMore} />
        <Route path="/tips" component={SafeTips} />
        <Route path="/pro/physician" component={PhysicianPortalRoute} />
        <Route path="/care-team" component={GuardedCareTeam} />
        <Route path="/care-team/physician" component={GuardedPhysicianCareTeam} />
        <Route path="/care-team/trainer" component={GuardedTrainerCareTeam} />
        <Route path="/pro-portal" component={GuardedProPortal} />
        <Route path="/pro" component={() => { const [, go] = useLocation(); useEffect(() => { go("/pro-portal"); }, []); return null; }} />
        <Route path="/pro/clients" component={GuardedProClients} />
        <Route path="/pro/physician-clients" component={GuardedProClientsPhysician} />
        <Route path="/pro/workspace/:clientId" component={GuardedWorkspaceShell} />
        <Route path="/pro/clients/:id" component={GuardedProClientDashboard} />
        <Route path="/pro/clients/:id/nutrition-life-plan" component={GuardedProClientNutritionPlan} />
        <Route path="/pro/clients/:id/trainer" component={GuardedTrainerClientDashboard} />
        <Route path="/pro/clients/:id/clinician" component={GuardedClinicianClientDashboard} />
        <Route path="/pro/clients/:clientId/board/:program" component={GuardedProBoardViewer} />
        <Route path="/pro-client-dashboard" component={GuardedProClientDashboard} />
        <Route
          path="/performance-competition-builder"
          component={GuardedPerformanceBuilder}
        />
        <Route
          path="/general-nutrition-builder"
          component={GuardedGeneralNutritionBuilderEntry}
        />
        <Route
          path="/general-nutrition-builder/build"
          component={GuardedGeneralNutritionBuilder}
        />
        <Route
          path="/pro/performance-competition-builder"
          component={GuardedPerformanceBuilder}
        />
        <Route path="/pro/clients/:id/general-nutrition-builder" component={GuardedProGeneralNutritionBuilder} />
        <Route path="/pro/clients/:id/performance-competition-builder" component={GuardedProPerformanceCompetitionBuilder} />
        <Route path="/pro/clients/:id/diabetic-builder" component={GuardedProDiabeticBuilder} />
        <Route path="/pro/clients/:id/glp1-builder" component={GuardedProGLP1Builder} />
        <Route path="/pro/clients/:id/anti-inflammatory-builder" component={GuardedProAntiInflammatoryBuilder} />
        <Route path="/pro/clients/:id/kidney-disease-builder" component={GuardedProAntiInflammatoryBuilder} />
        <Route path="/pro/clients/:id/heart-failure-builder" component={GuardedProAntiInflammatoryBuilder} />
        <Route path="/pro/clients/:id/liver-disease-builder" component={GuardedProAntiInflammatoryBuilder} />
        <Route path="/pro/clients/:id/weekly-builder" component={GuardedProWeeklyBuilder} />
        <Route path="/pro/clients/:id/beach-body-builder" component={GuardedProBeachBodyBuilder} />
        {/* Physician Hub Routes (Diabetic, GLP-1, Medical Diets, Clinical Lifestyle) */}
        <Route path="/diabetic-hub" component={SafeDiabeticHub} />
        <Route path="/diabetes-support" component={LegacyDiabetesSupportRedirect} />
        <Route path="/diabetic-menu-builder" component={GuardedDiabeticBuilder} />
        <Route path="/glp1-hub" component={SafeGLP1Hub} />
        <Route path="/glp1-meal-builder" component={GuardedGLP1Builder} />
        <Route path="/anti-inflammatory-menu-builder" component={GuardedAntiInflammatoryBuilder} />
        {/* Craving Creator Routes */}
        <Route
          path="/craving-creator-landing"
          component={GuardedCravingCreatorLanding}
        />
        <Route path="/craving-desserts" component={GuardedCravingDesserts} />
        {/* RETIRED: /craving-studio, /dessert-studio, /fridge-rescue-studio — Studio features decommissioned */}
        {/* DELETED: /craving-presets, /alcohol-hub, /alcohol/lean-and-social, /alcohol-smart-sips, /mocktails-low-cal-mixers, /alcohol-log (Phase 1 cleanup) */}
        {/* DELETED: /beer-pairing, /bourbon-spirits, /meal-pairing-ai, /wine-pairing (replaced by /lifestyle/pairings-ai) */}
        <Route path="/weaning-off-tool" component={WeaningOffTool} />
        <Route path="/emotion-ai" component={LifestyleLandingPage} />
        {/* Founders Route */}
        <Route path="/founders" component={FoundersPage} />
        <Route path="/coaches" component={CoachesComingSoon} />
        {/* Business Center — Pro+ gate applied to every route */}
        <Route path="/business-center" component={GatedBusinessCenter} />
        {/* LMS / Learning & Certification System */}
        <Route path="/learning" component={LearningHub} />
        <Route path="/certifications/updates" component={UpdatesInbox} />
        <Route path="/certifications/:certType/complete" component={PlatformCertComplete} />
        <Route path="/certifications/:certType/video/:slug" component={PlatformCertVideo} />
        <Route path="/certifications/:certType/quiz/:slug" component={PlatformCertQuiz} />
        <Route path="/certifications/:certType" component={PlatformCertDashboard} />
        {/* Admin */}
        <Route path="/admin/certifications" component={GuardedAdminCertifications} />
        {/* Affiliate Program — overview gates path selection */}
        <Route path="/rewardful/connect/confirm" component={RewardfulConnectionConfirm} />
        <Route path="/business-center/affiliate/dashboard" component={GatedAffiliateDashboard} />
        <Route path="/business-center/affiliate" component={GatedAffiliateProgramOverview} />
        <Route path="/business-center/affiliate/choose" component={GatedAffiliateOpportunities} />
        <Route path="/business-center/affiliate/social" component={GatedAffiliatePathPage} />
        <Route path="/business-center/affiliate/coaching" component={GatedAffiliatePathPage} />
        <Route path="/business-center/affiliate/:pathId/certification/complete" component={GatedCertificationComplete} />
        <Route path="/business-center/affiliate/:pathId/certification/view" component={GatedCertificationCertificateView} />
        <Route path="/business-center/affiliate/:pathId/certification/:moduleId/quiz" component={GatedCertificationQuiz} />
        <Route path="/business-center/affiliate/:pathId/certification/:moduleId" component={GatedCertificationLesson} />
        <Route path="/business-center/affiliate/:pathId/certification" component={GatedCertificationDashboard} />
        <Route path="/business-center/partners" component={GatedPartnerProgramsHub} />
        <Route path="/business-center/creator-studio/start" component={GatedCreatorStudioStart} />
        <Route path="/business-center/creator-studio/setup" component={GatedCreatorStudioSetup} />
        <Route path="/business-center/creator-studio/workspace" component={GatedCreatorStudioWorkspace} />
        <Route path="/business-center/creator-studio" component={GatedCreatorStudioLanding} />
        <Route path="/business-center/partners/manage" component={GatedPartnerManagement} />
        <Route path="/business-center/how-partnerships-work" component={GatedHowPartnershipsWork} />
        <Route path="/business-center/founding-affiliate" component={GatedFoundingAffiliatePage} />
        <Route path="/business-center/founding-business" component={GatedFoundingAffiliatePage} />
        <Route path="/business-center/founding-partner" component={GatedFoundingPartnerProgram} />
        <Route path="/business-center/academy" component={GatedAcademyLandingPage} />
        <Route path="/academy">{() => <AcademyHome />}</Route>
        <Route path="/academy/platform-mastery/complete" component={PlatformMasteryComplete} />
        <Route path="/academy/platform-mastery/lesson/:lessonId" component={LessonReader} />
        <Route path="/academy/platform-mastery" component={PlatformMasteryDashboard} />
        <Route path="/business-center/industry" component={GatedIndustryPartnerships} />
        <Route path="/business-center/healthcare" component={GatedPublicHealthcarePartnerships} />
        <Route path="/business-center/white-label" component={GatedWhiteLabelSolutions} />
        <Route path="/business-center/partnerships" component={GatedBusinessCenterSection} />
        <Route path="/partner-center" component={GatedPartnerCenter} />
        {/* Promotion Engine */}
        <Route path="/business-center/promotions" component={PromotionsHub} />
        <Route path="/join/promo/:token" component={PromoRedemption} />
        <Route path="/join/kitchen/:slug"
          component={lazy(() => import("@/pages/kitchen/ChefKitchenInvitation"))} />
        <Route path="/join/studio" component={lazy(() => import("@/pages/JoinStudio"))} />
        <Route path="/admin/campaigns" component={GuardedAdminCampaignManager} />
        <Route path="/admin/bug-reports" component={GuardedBugReportsDashboard} />
        {/* Public partner pages — no login required */}
        <Route path="/partners" component={PublicPartnersHub} />
        <Route path="/partners/founding" component={FoundingPartnerProgram} />
        <Route path="/partners/founding-business" component={FoundingAffiliatePage} />
        <Route path="/partners/industry" component={IndustryPartnerships} />
        <Route path="/partners/healthcare" component={PublicHealthcarePartnerships} />
        <Route path="/partners/white-label" component={WhiteLabelSolutions} />
        {/* Supplement Hub Routes */}
        {/* REMOVED: /supplement-hub-landing route (landing page not used - Copilot routes to /supplement-hub directly) */}
        <Route path="/supplement-hub" component={SupplementHub} />
        <Route
          path="/supplement-education"
          component={SupplementEducationPage}
        />
        {/* Admin Dashboard — role-checked on both server and client */}
        <Route path="/admin" component={AdminDashboard} />
        {import.meta.env.DEV && (
          <>
            {/* Modal regression-guard test harness — development only */}
            <Route path="/__modal-test__" component={lazy(() => import("@/pages/ModalTestHarness"))} />
            {/* Sheet/Drawer regression-guard test harness — development only */}
            <Route path="/__sheet-test__" component={lazy(() => import("@/pages/SheetTestHarness"))} />
          </>
        )}
        {/* 404 fallback */}
        <Route component={NotFound} />
      </Switch>
      </Suspense>
      <OrganizationQuickStartReturn />
      {!isDesktopView && shouldShowBottomNav && !showClinicianNav && <BottomNav />}
      {!isDesktopView && showClinicianNav && <StudioBottomNav />}
    </>
  );
}

// Additive exports only: the isolated Development runtime reuses these exact
// components and their existing guards. Normal routes and guards are unchanged.
export {
  SafeOnboarding, SafeDashboard, SafeMacroCounter, GuardedBuilders,
  GuardedMealBuilderSelection, LifestyleLandingPage, SafeMore,
  GuardedCravingCreatorLanding, GuardedBeverageCreatorHub,
};
