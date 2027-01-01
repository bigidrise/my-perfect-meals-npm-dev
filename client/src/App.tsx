import { WalkthroughProvider } from "@/contexts/WalkthroughContext";
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { PlanAddReturnNotice } from "@/components/PlanAddReturnNotice";
import { ChefStudioReturnPrompt } from "@/components/kitchen/ChefStudioReturnPrompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { OrgProvider } from "@/contexts/OrgContext";
import { FontSizeProvider } from "@/contexts/FontSizeContext";
import { NarrationSpeedProvider } from "@/contexts/NarrationSpeedContext";
import { HouseholdProvider } from "@/contexts/HouseholdContext";
import { ProClientProvider } from "@/contexts/ProClientContext";
import { UpgradeModalProvider } from "@/contexts/UpgradeModalContext";
import AppRouter from "@/components/AppRouter";
import { SessionVerificationRecovery } from "@/components/SessionVerificationRecovery";
import Router from "@/components/Router";
import { AvatarSelector } from "@/components/AvatarSelector";
import { ChefVoiceAssistant } from "@/components/ChefVoiceAssistant";
import { VoiceConcierge } from "@/components/VoiceConcierge";
import ScrollManager from "@/components/ScrollManager";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useVisibilityRefresh } from "@/hooks/useVisibilityRefresh";
import { useMacroTargetSync } from "@/hooks/useMacroTargetSync";
import { loadRewardful } from "@/lib/rewardful";
import { AudioProvider } from "@/audio/AudioProvider";
import { PageTitleProvider } from "@/contexts/PageTitleContext";
import { CopilotSystem } from "@/components/copilot/CopilotSystem";
import type { CopilotAction } from "@/components/copilot/CopilotContext";
import { setNavigationHandler, setModalHandler } from "@/components/copilot/CopilotCommandRegistry";
import { useLocation } from "wouter";
import { initNativeDemoMode } from "@/lib/auth";
import { RootViewport } from "./layouts/RootViewport";
import { setupNotificationListeners } from "@/services/mealReminderService";
import DevNavigator from "./components/DevNavigator";
import { Capacitor } from "@capacitor/core";
import { VoiceProvider } from "@/voice/VoiceProvider";
import { UpdateProvider } from "@/contexts/UpdateContext";
import { ReleaseBannerMount } from "@/components/ReleaseBannerMount";
import { TrialBanner } from "@/components/TrialBanner";
import { TrialMilestoneModal } from "@/components/TrialMilestoneModal";
import { IdleTimeoutModal } from "@/components/IdleTimeoutModal";
import MealPickerRetryHarness from "@/pages/e2e/MealPickerRetryHarness";
import { CanonicalTimezonePrompt } from "@/components/CanonicalTimezonePrompt";
import IOSMealReminderSync from "@/components/IOSMealReminderSync";

// Initialize native demo mode BEFORE React renders (for iOS preview recording)
initNativeDemoMode();

// iOS Native Safe Area Override
// When running in iOS native shell, iOS already handles safe areas.
// Set CSS variables to 0 to prevent double safe-area padding.
if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
  document.documentElement.style.setProperty("--safe-top", "0px");
  document.documentElement.style.setProperty("--safe-bottom", "0px");
  document.documentElement.style.setProperty("--safe-left", "0px");
  document.documentElement.style.setProperty("--safe-right", "0px");
}



function VisibilityRefreshMount() {
  useVisibilityRefresh();
  return null;
}

function MacroTargetSyncMount() {
  useMacroTargetSync();
  return null;
}

// Demo grants are not consumer trials, paid plans, or real-clinical readiness.
// The designated Development account uses the original provider tree and pages;
// all authorization and the server-side live-data restriction remain in place.
function DemoOperatingShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { user, loading, initializationError, retryInitialization } = useAuth();
  if (initializationError) return <SessionVerificationRecovery onRetry={retryInitialization} />;
  // Do not mount a consumer shell (and its stateful global widgets) temporarily
  // while a cookie-backed professional's operating status is still unresolved.
  if (loading) return <div role="status" className="flex min-h-[100dvh] items-center justify-center bg-black text-white">{t("common.loading")}</div>;
  const originalDevelopmentStudio = import.meta.env.DEV &&
    user?.developmentPhysicianStudioInterface === "original";
  if (user?.operatingStatus !== "demo_only" || originalDevelopmentStudio) return <>{children}</>;
  return (
    <PageTitleProvider>
      <RootViewport><Router /></RootViewport>
      <IdleTimeoutModal />
      <Toaster />
    </PageTitleProvider>
  );
}

export default function App() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    setNavigationHandler((path) => {
      console.log("🧭 Copilot navigating to:", path);
      setLocation(path);
    });

    setModalHandler((modalId) => {
      console.log("🪟 Copilot opening modal:", modalId);
    });
  }, [setLocation]);

  // Setup meal reminder notification tap handler
  useEffect(() => {
    const cleanup = setupNotificationListeners((route) => {
      console.log("🔔 Notification tap, navigating to:", route);
      setLocation(route);
    });
    return cleanup;
  }, [setLocation]);

  // One-time automatic notification permission request on iOS
  // Fires 4 seconds after first app open so the user sees the app before the prompt
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const ASKED_KEY = "mpm_notif_permission_asked";
    if (localStorage.getItem(ASKED_KEY)) return;

    const timer = setTimeout(async () => {
      try {
        const { LocalNotifications } = await import("@capacitor/local-notifications");
        const current = await LocalNotifications.checkPermissions();
        if (current.display !== "granted") {
          await LocalNotifications.requestPermissions();
        }
        localStorage.setItem(ASKED_KEY, "1");
        if (Capacitor.getPlatform() === "ios") {
          window.dispatchEvent(new Event("mpm:ios-reminders-refresh"));
        }
      } catch {
        // Silently fail — user can still enable from the Meal Reminders toggle
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Load Rewardful affiliate tracking
    const key = import.meta.env.VITE_REWARDFUL_PUBLIC_KEY as string;
    if (key) {
      loadRewardful(key);
    }
  }, []);

  const handleCopilotAction = (action: CopilotAction) => {
    switch (action.type) {
      case "navigate":
        if (action.to) {
          setLocation(action.to);
        }
        break;
      case "open-modal":
        console.log("[Copilot] Open modal:", action.id);
        // Hook into modal system when needed
        break;
      case "run-command":
        console.log("[Copilot] Run command:", action.id);
        // Hook into command bus when needed
        break;
      case "custom":
        console.log("[Copilot] Custom action:", action.payload);
        break;
    }
  };

  // Browser tests need the real pickers, but not unrelated global widgets that
  // require a complete production account. This route is unavailable outside
  // Playwright because navigator.webdriver must be true.
  const isMealPickerRetryTestRoute =
    typeof navigator !== "undefined" &&
    navigator.webdriver &&
    window.location.pathname === "/__e2e/meal-picker-retry";

  if (isMealPickerRetryTestRoute) {
    return (
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <AuthProvider>
              <UpgradeModalProvider>
                <MealPickerRetryHarness />
                <Toaster />
              </UpgradeModalProvider>
            </AuthProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <UpdateProvider>
      <DevNavigator />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <IOSMealReminderSync />
            <DemoOperatingShell>
            <CanonicalTimezonePrompt />
            <OrgProvider>
            <HouseholdProvider>
            <FontSizeProvider>
            <NarrationSpeedProvider>
            <AudioProvider>
              <VoiceProvider>
                <VisibilityRefreshMount />
                <MacroTargetSyncMount />
                <ScrollManager />
                <TrialBanner />
                <TrialMilestoneModal />
                <CopilotSystem onAction={handleCopilotAction}>
                <UpgradeModalProvider>
                <ProClientProvider>
                <PageTitleProvider>
                <RootViewport>
                  <WalkthroughProvider>
                    <AppRouter>
                      <Router />
                      <ReleaseBannerMount />
                    </AppRouter>
                  </WalkthroughProvider>
                </RootViewport>
                </PageTitleProvider>
                <AvatarSelector />
                <ChefVoiceAssistant />
                <VoiceConcierge />
                <IdleTimeoutModal />
                <PlanAddReturnNotice />
                <ChefStudioReturnPrompt />
                <Toaster />
              </ProClientProvider>
              </UpgradeModalProvider>
              </CopilotSystem>
              </VoiceProvider>
            </AudioProvider>
            </NarrationSpeedProvider>
            </FontSizeProvider>
            </HouseholdProvider>
            </OrgProvider>
            </DemoOperatingShell>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
      </UpdateProvider>
    </ErrorBoundary>
  );
}