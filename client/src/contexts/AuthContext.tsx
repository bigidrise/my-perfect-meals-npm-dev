import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  ReactNode,
  useCallback,
} from "react";

import { syncDevicePush } from "@/lib/devicePush";
import { User, getCurrentUser, getAuthHeaders, clearAuthToken, setCachedUser } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import i18n, { resolveI18nLang } from "@/i18n";
import { storeLanguagePreference } from "@/i18n/languagePreference";
import { useTranslation } from "react-i18next";
import { isGuestMode, getGuestSession } from "@/lib/guestMode";
import { setUserContext, clearUserContext } from "@/lib/sentry";
import { refreshClinicalProtocols } from "@/hooks/useEffectiveClinicalProtocols";
import { clearNutritionCache } from "@/hooks/nutritionStateCache";
import { isPublicMarketingRoute } from "@/lib/publicRoutePolicy";
import { buildAuthUrl, isReturnableDestination } from "@/lib/safeReturnTo";
import { createSingleFlight } from "@/lib/singleFlight";
import { DEVELOPMENT_AUTH_PUBLIC_PATHS } from "@/lib/developmentAuthRoutes";
import { assertIsolatedDemoRuntime } from "@/demo-studio/runtimeAuthority";
import { assertSyntheticIdentity } from "@/demo-studio/authority";

interface AuthContextType {
  user: User | null;
  setUser: (user: User | null) => void;
  loading: boolean;
  refreshUser: (options?: { fresh?: boolean }) => Promise<User | null>;
  initializationError?: boolean;
  retryInitialization?: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

function WakingUpScreen() {
  const { t } = useTranslation();
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999,
      background: "linear-gradient(135deg, #000 0%, #1a0a00 50%, #000 100%)",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: "20px",
    }}>
      <img src="/icons/chef.png?v=2026b" alt={t("common.loading")} style={{ width: "80px", height: "80px" }} />
      <p style={{ color: "#f97316", fontSize: "16px", fontWeight: 600, margin: 0 }}>
        {t("localeFoundation.wakingUp")}
      </p>
      <p style={{ color: "rgba(255,255,255,0.45)", fontSize: "13px", margin: 0, textAlign: "center", maxWidth: "260px" }}>
        {t("localeFoundation.startupHint")}
      </p>
    </div>
  );
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [initializationError, setInitializationError] = useState(false);
  const [initializationAttempt, setInitializationAttempt] = useState(0);
  const retryInitialization = useCallback(() => setInitializationAttempt(attempt => attempt + 1), []);
  const [isSlowStart, setIsSlowStart] = useState(false);
  const slowStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasFinishedInitialLoad = useRef(false);
  const profileRefreshSingleFlight = useRef(createSingleFlight<User | null>());

  const fetchFreshUser = useCallback(async (expectedAccountId?: string): Promise<User | null> => {
    const startingAccountId = getCurrentUser()?.id ?? null;
    const assertSameAccount = () => {
      if ((getCurrentUser()?.id ?? null) !== startingAccountId) throw new Error("transient:account-changed");
    };
    try {
      console.log("📡 [AuthContext] Refreshing user...");
      const response = await fetch(apiUrl(`/api/user/profile`), {
        headers: { ...getAuthHeaders() },
        credentials: "include",
        cache: "no-store",
      });

      assertSameAccount();
      if (response.ok) {
        const userData = await response.json();
        assertSameAccount();

        if (expectedAccountId !== undefined &&
            userData.id !== expectedAccountId) {
          throw new Error("transient:account-refresh-unverified");
        }

        const updatedUser: User = {
          id: userData.id,
          email: userData.email,
          name: userData.username || userData.firstName,
          entitlements: userData.entitlements || [],
          planLookupKey: userData.planLookupKey,
          personalPlanLookupKey: userData.personalPlanLookupKey,
          personalSubscriptionStatus: userData.personalSubscriptionStatus,
          personalClinicalReconciliationEndsAt: userData.personalClinicalReconciliationEndsAt ?? null,
          selectedMealBuilder: userData.selectedMealBuilder,
          isTester: userData.isTester || false,
          accessTier: userData.accessTier || "FREE",
          profilePhotoUrl: userData.profilePhotoUrl || null,
          role: userData.role || "client",
          isProCare: userData.isProCare || false,
          activeBoard: userData.activeBoard || null,
          builderSwitchUnlimited: userData.builderSwitchUnlimited || false,
          onboardingCompletedAt: userData.onboardingCompletedAt || null,
          hasSavedMacroProfile: userData.hasSavedMacroProfile === true,
          firstName: userData.firstName || null,
          lastName: userData.lastName || null,
          nickname: userData.nickname || null,
          timezone: userData.timezone || null,
          timezoneUpdatedAt: userData.timezoneUpdatedAt || null,
          professionalCategory: userData.professionalCategory || null,
          credentialType: userData.credentialType || null,
          credentialBody: userData.credentialBody || null,
          credentialNumber: userData.credentialNumber || null,
          credentialYear: userData.credentialYear || null,
          attestationText: userData.attestationText || null,
          professionalRole: userData.professionalRole || null,
          operatingStatus: userData.operatingStatus === "demo_only" ? "demo_only" : null,
          developmentPhysicianStudioInterface: userData.developmentPhysicianStudioInterface === "original" ? "original" : undefined,
          procareEntryPath: userData.procareEntryPath || null,
          attestedAt: userData.attestedAt || null,
          procareTrainingCompleted: userData.procareTrainingCompleted || false,
          phase2GateEnabled: userData.phase2GateEnabled || false,
          proCareEligible: userData.proCareEligible ?? false,
          monetizationEligible: userData.monetizationEligible ?? false,
          age: userData.age || null,
          height: userData.height || null,
          weight: userData.weight || null,
          activityLevel: userData.activityLevel || null,
          fitnessGoal: userData.fitnessGoal || null,
          allergies: userData.allergies || [],
          dietaryRestrictions: userData.dietaryRestrictions || [],
          fontSizePreference: userData.fontSizePreference || "standard",
          narrationSpeedPreference: userData.narrationSpeedPreference || "1.0",
          medicalConditions: userData.medicalConditions || [],
          preferredBuilder: userData.preferredBuilder || null,
          flavorPreference: userData.flavorPreference || null,
          heatPreference: userData.heatPreference || null,
          sweetenerPreferences: userData.sweetenerPreferences || [],
          palateSpiceTolerance: userData.palateSpiceTolerance || null,
          palateSeasoningIntensity: userData.palateSeasoningIntensity || null,
          palateFlavorStyle: userData.palateFlavorStyle || null,
          avoidedFoods: userData.avoidedFoods || [],
          goalType: userData.goalType ?? null,
          goalTarget: userData.goalTarget ?? null,
          goalTimelineWeeks: userData.goalTimelineWeeks ?? null,
          goalStartDate: userData.goalStartDate ?? null,
          hasAllergyPin: userData.hasAllergyPin || false,
          studioMembership: userData.studioMembership || null,
          dailyCalorieTarget: userData.dailyCalorieTarget ?? null,
          dailyProteinTarget: userData.dailyProteinTarget ?? null,
          dailyCarbsTarget: userData.dailyCarbsTarget ?? null,
          dailyStarchyCarbsTarget: userData.dailyStarchyCarbsTarget ?? null,
          dailyFibrousCarbsTarget: userData.dailyFibrousCarbsTarget ?? null,
          dailyFatTarget: userData.dailyFatTarget ?? null,
          oncologySupportIntent: userData.oncologySupportIntent ?? null,
          specialtyCondition: userData.specialtyCondition ?? null,
          specialtyConditions: (userData.specialtyConditions as string[]) ?? [],
          labDrivenConditions: (userData.labDrivenConditions as string[]) ?? [],
          physicianLocked: userData.physicianLocked ?? false,
          thyroidMedication: userData.thyroidMedication ?? null,
          oncologySupportContext: userData.oncologySupportContext ?? null,
          alphaGalProfile: (userData as any).alphaGalProfile ?? null,
          activeSystem: userData.activeSystem || null,
          isCreator: userData.isCreator || false,
          creatorDisplayName: userData.creatorDisplayName || null,
          defaultStarchMealsPerDay: userData.defaultStarchMealsPerDay ?? null,
          starchDistributionStrategy: userData.starchDistributionStrategy ?? null,
          clinicalContextResponse: userData.clinicalContextResponse ?? null,
          clinicalContextCategories: (userData.clinicalContextCategories as string[]) ?? [],
          cuisinePreference: userData.cuisinePreference || null,
          cuisineIntensity: userData.cuisineIntensity || null,
          isAdmin: userData.isAdmin || false,
          availabilityStatus: userData.availabilityStatus ?? null,
          backAt: userData.backAt ?? null,
          measurementSystem: userData.measurementSystem || "auto",
          countryCode: userData.countryCode || "US",
          preferredLanguage: userData.preferredLanguage || "auto",
          pregnancyStage: userData.pregnancyStage ?? null,
          pregnancyDueDate: userData.pregnancyDueDate ?? null,
          pregnancySupportContext: userData.pregnancySupportContext ?? null,
          performanceContext: userData.performanceContext ?? null,
          competitionPrepContext: userData.competitionPrepContext ?? null,
          activeProtocolTrack: userData.activeProtocolTrack ?? null,
          weeklyTrainingSchedule: userData.weeklyTrainingSchedule ?? null,
          performanceProtocolConfig: userData.performanceProtocolConfig ?? null,
          performanceModeEnabled: (userData as any).performanceModeEnabled ?? false,
          trialEndsAt: userData.trialEndsAt ?? null,
          trialStartedAt: (userData as any).trialStartedAt ?? null,
          trialSource: (userData as any).trialSource ?? null,
          trialAccessType: (userData as any).trialAccessType ?? null,
          isTrialActive: (userData as any).isTrialActive ?? false,
          daysRemaining: (userData as any).daysRemaining ?? 0,
          trialTier: (userData as any).trialTier ?? null,
          sponsoredByBusinessId: userData.sponsoredByBusinessId ?? null,
          sponsoredByBusinessName: userData.sponsoredByBusinessName ?? null,
          recentlyRemovedFromBusiness: userData.recentlyRemovedFromBusiness ?? null,
          activeClientAccess: userData.activeClientAccess ?? null,
        };
        if (userData.weeklyTrainingSchedule && userData.performanceProtocolConfig) {
          const uid = String(updatedUser.id);
          localStorage.setItem(`mpm.perfProtocol.${uid}`, JSON.stringify({
            schedule: userData.weeklyTrainingSchedule,
            config: userData.performanceProtocolConfig,
            enabled: (userData as any).performanceModeEnabled ?? false,
          }));
        }
        if (userData.oncologySupportIntent) {
          localStorage.setItem("mpm:oncologySupportIntent", userData.oncologySupportIntent);
        } else {
          localStorage.removeItem("mpm:oncologySupportIntent");
        }
        setUser(updatedUser);
        refreshClinicalProtocols();
        setInitializationError(false);
        setCachedUser(updatedUser);
        setUserContext(String(updatedUser.id), updatedUser.email);
        console.log("✅ [AuthContext] User refreshed");
        return updatedUser;
      } else if (response.status === 401) {
        // Definitive auth rejection — token is invalid or revoked
        console.warn("⚠️ [AuthContext] Refresh rejected (auth):", response.status);
        return null;
      } else if (response.status === 403) {
        // Authenticated but unauthorized for this response. Preserve the
        // session; feature authorization must never be treated as logout.
        console.warn("⚠️ [AuthContext] Refresh rejected (authorization) — keeping cached user");
        throw new Error("transient:403");
      } else {
        // Transient server error (5xx) or unexpected status — do NOT sign out.
        // Preserve the cached user so the app keeps working through brief outages.
        console.warn(
          "⚠️ [AuthContext] Refresh failed with transient status:",
          response.status,
          "— keeping cached user",
        );
        throw new Error(`transient:${response.status}`);
      }
    } catch (error: any) {
      if (error?.message?.startsWith("transient:")) throw error;
      // Network-level failure (fetch threw) — also transient, do NOT sign out
      console.error("❌ [AuthContext] Refresh network error — keeping cached user:", error);
      throw error;
    }
  }, []);

  const refreshUser = useCallback(
    (options?: { fresh?: boolean }): Promise<User | null> => {
      if (!options?.fresh) {
        return profileRefreshSingleFlight.current.run(fetchFreshUser);
      }

      const expectedAccountId = getCurrentUser()?.id ?? null;

      return profileRefreshSingleFlight.current.runFresh(async () => {
        if (!expectedAccountId || getCurrentUser()?.id !== expectedAccountId) {
          throw new Error("transient:account-changed");
        }

        const account = await fetchFreshUser(expectedAccountId);

        if (getCurrentUser()?.id !== expectedAccountId ||
            account?.id !== expectedAccountId) {
          throw new Error("transient:account-refresh-unverified");
        }

        return account;
      });
    },
    [fetchFreshUser],
  );

  // Show "Waking up…" screen if initial auth check takes > 2 seconds.
  // Only fires once on mount — not on subsequent refreshes.
  useEffect(() => {
    slowStartTimerRef.current = setTimeout(() => {
      if (!hasFinishedInitialLoad.current) {
        setIsSlowStart(true);
      }
    }, 2000);
    return () => {
      if (slowStartTimerRef.current) clearTimeout(slowStartTimerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleUserUpdated = () => {
      console.log("📡 [AuthContext] mpm:user-updated received — refreshing");
      refreshUser().catch(() => {});
    };
    window.addEventListener("mpm:user-updated", handleUserUpdated);
    return () => window.removeEventListener("mpm:user-updated", handleUserUpdated);
  }, [refreshUser]);

  // When any API call is rejected with a plan-gate code (PRO_REQUIRED, etc.),
  // the user's subscription has been downgraded since their last profile fetch.
  // Refresh immediately so ProActionLock and plan-aware UI update on the next
  // render — one page navigation at most, no logout required.
  useEffect(() => {
    const handlePlanDowngraded = () => {
      console.log("📡 [AuthContext] mpm:plan-downgraded received — refreshing user plan");
      refreshUser().catch(() => {});
    };
    window.addEventListener("mpm:plan-downgraded", handlePlanDowngraded);
    return () => window.removeEventListener("mpm:plan-downgraded", handlePlanDowngraded);
  }, [refreshUser]);

  // This browser's notifications follow the signed-in account. Unverified
  // sessions (loading or unreachable) are left alone.
  useEffect(() => {
    if (loading || initializationError) return;
    void syncDevicePush(user && !user.id.startsWith("guest-") ? user.id : null);
  }, [user?.id, loading, initializationError]);

  // Resolve before paint; never expose a new account in the prior account's locale.
  // Anonymous/partial login identities retain startup intent until the profile supplies a language.
  useLayoutEffect(() => {
    if (!user || user.preferredLanguage == null) return;
    const preference = user?.preferredLanguage || "auto";
    storeLanguagePreference(preference);
    const lang = resolveI18nLang(preference);
    if (i18n.language !== lang) {
      void i18n.changeLanguage(lang);
    }
  }, [user?.id, user?.preferredLanguage, loading, initializationError]);

  // On app resume (tab becomes visible after being hidden), re-probe the session
  // if it has been more than 5 minutes since the last successful refresh.
  // A 401 from the probe means the token was revoked while the app was in background.
  useEffect(() => {
    let lastProbeTime = Date.now();
    const PROBE_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

    const handleVisibilityResumed = async () => {
      // MFA login has only a pending challenge, not a full authenticated
      // session. Do not treat that expected state as an expired login.
      if (["/auth", "/login", "/welcome"].includes(window.location.pathname)) return;
      if (Date.now() - lastProbeTime < PROBE_INTERVAL_MS) return;
      lastProbeTime = Date.now();
      try {
        const res = await fetch(apiUrl("/api/auth/session"), {
          headers: { ...getAuthHeaders() },
          credentials: "include",
        });
        if (res.status === 401) {
          console.warn("⚠️ [AuthContext] Session probe on resume → 401 — signing out");
          setUser(null);
          localStorage.removeItem("mpm_current_user");
          localStorage.removeItem("userId");
          localStorage.removeItem("isAuthenticated");
          clearAuthToken();
          clearUserContext();
          clearNutritionCache();
          window.location.href = "/auth";
        }
      } catch {
        // Network error on probe — app may be offline, keep session
      }
    };

    window.addEventListener("mpm:visibility-resumed", handleVisibilityResumed);
    return () => window.removeEventListener("mpm:visibility-resumed", handleVisibilityResumed);
  }, []);

  // When a background polling loop receives a 401/403, the token was invalidated
  // while the component was still alive (e.g. after server-side logout without a
  // full page reload).  Sign out immediately so the stale polling stops and the
  // user is returned to the login page.
  useEffect(() => {
    const handlePollingAuthRejected = (event: Event) => {
      console.warn("⚠️ [AuthContext] mpm:polling-auth-rejected — token invalidated, signing out");
      setUser(null);
      localStorage.removeItem("mpm_current_user");
      localStorage.removeItem("userId");
      localStorage.removeItem("isAuthenticated");
      clearAuthToken();
      clearUserContext();
      clearNutritionCache();
      const reason =
        event instanceof CustomEvent && event.detail?.reason === "session_expired"
          ? "session_expired"
          : null;
      window.location.href = reason ? `/auth?reason=${reason}` : "/auth";
    };
    window.addEventListener("mpm:polling-auth-rejected", handlePollingAuthRejected);
    return () => window.removeEventListener("mpm:polling-auth-rejected", handlePollingAuthRejected);
  }, []);

  useEffect(() => {
    const initializeAuth = async () => {
      setLoading(true);
      setInitializationError(false);
      const unavailable = () => {
        // A routing cache is not proof of a session. Keep credentials intact for
        // retry, but expose no account identity while verification is unavailable.
        setUser(null);
        setInitializationError(true);
        setLoading(false);
        setIsSlowStart(false);
        hasFinishedInitialLoad.current = true;
      };
      const supersededByAccountChange = (error: unknown) => {
        if ((error as Error)?.message !== "transient:account-changed") return false;
        // The old request owns neither the new identity nor its error state.
        setLoading(false);
        setIsSlowStart(false);
        hasFinishedInitialLoad.current = true;
        return true;
      };
      let currentUser = getCurrentUser();
      const appleReviewFullAccess =
        localStorage.getItem("appleReviewFullAccess") === "true";

      // The routing cache is not the session. A valid httpOnly cookie survives
      // localStorage clearing; recover only from the authenticated profile API.
      let restoredFromServer = false;
      if (!currentUser && !appleReviewFullAccess && !isGuestMode()) {
        try {
          currentUser = await refreshUser();
          restoredFromServer = !!currentUser;
        } catch (error) {
          if (supersededByAccountChange(error)) return;
          console.warn("⚠️ [AuthContext] Initial session could not be restored");
          unavailable();
          return;
        }
      }

      if (currentUser && !currentUser.id.startsWith("guest-")) {
        try {
          const freshUser = restoredFromServer ? currentUser : await refreshUser();
          if (!freshUser) {
            // null = definitive 401: token is revoked — sign out
            console.log("⚠️ [AuthContext] Token rejected by server — signing out");
            setUser(null);
            localStorage.removeItem("mpm_current_user");
            localStorage.removeItem("userId");
            localStorage.removeItem("isAuthenticated");
            clearAuthToken();
            clearUserContext();
            clearNutritionCache();
            if (window.location.pathname !== "/auth" && window.location.pathname !== "/login" && window.location.pathname !== "/welcome" &&
                window.location.pathname !== "/lifestyle/ai-pairing-advisor" &&
                !DEVELOPMENT_AUTH_PUBLIC_PATHS.includes(window.location.pathname)) {
              window.location.href = "/auth";
            }
          }
        } catch (error) {
          if (supersededByAccountChange(error)) return;
          console.warn("⚠️ [AuthContext] Initial profile verification unavailable");
          unavailable();
          return;
        }
      } else if (appleReviewFullAccess) {
        const demoUser: User = {
          id: "00000000-0000-0000-0000-000000000001",
          email: "reviewer@apple.com",
          name: "Apple Reviewer",
          entitlements: ["FULL_ACCESS"],
          planLookupKey: "premium",
          selectedMealBuilder: "weekly",
          isTester: true,
          profilePhotoUrl: null,
          role: "admin",
          isProCare: false,
          activeBoard: "weekly",
          onboardingCompletedAt: new Date().toISOString(),
        };
        setUser(demoUser);
        setCachedUser(demoUser);
      } else if (isGuestMode()) {
        const guestSession = getGuestSession();
        const guestUser: User = {
          id: guestSession?.sessionId || `guest-${Date.now()}`,
          email: "guest@myperfectmeals.com",
          name: "Guest",
          entitlements: ["GUEST_ACCESS"],
          planLookupKey: null,
          selectedMealBuilder: "weekly",
          isTester: false,
          profilePhotoUrl: null,
          role: "client",
          isProCare: false,
          activeBoard: "weekly",
        };
        setUser(guestUser);
      } else {
        console.log("⚠️ [AuthContext] No valid auth - clearing state");
        setUser(null);
        localStorage.removeItem("mpm_current_user");
        localStorage.removeItem("userId");
        localStorage.removeItem("isAuthenticated");
        clearAuthToken();
        clearUserContext();
        clearNutritionCache();
        const publicPaths = [
          "/login",
          "/welcome",
          "/auth",
          "/forgot-password",
          "/reset-password",
          "/pricing",
          "/privacy",
          "/guest-builder",
          "/guest-suite",
          "/consumer-welcome",
          "/procare-welcome",
          "/procare-identity",
          "/procare-attestation",
          "/founders",
          "/affiliates",
          "/delete-account",
          "/terms",
          "/privacy-policy",
          "/partners",
          "/business/start",
          "/join/clinic",
          "/join/studio",
          "/lifestyle/ai-pairing-advisor",
          "/m", // shared meal links
          ...DEVELOPMENT_AUTH_PUBLIC_PATHS,
        ];
        const isPublicPath =
          window.location.pathname === "/academy" ||
          isPublicMarketingRoute(window.location.pathname) ||
          publicPaths.some(p => window.location.pathname === p || window.location.pathname.startsWith(p + "/"));
        if (!isPublicPath) {
          const fullTarget = `${window.location.pathname}${window.location.search || ""}`;
          if (isReturnableDestination(fullTarget)) {
            window.location.href = buildAuthUrl({ mode: "login", returnTo: fullTarget });
          } else {
            window.location.href = "/welcome";
          }
        }
      }

      hasFinishedInitialLoad.current = true;
      setIsSlowStart(false);
      setLoading(false);
    };

    initializeAuth();
  }, [refreshUser, initializationAttempt]);

  return (
    <AuthContext.Provider value={{ user, setUser, loading: loading || initializationError, refreshUser, initializationError, retryInitialization }}>
      {loading && isSlowStart && <WakingUpScreen />}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

/**
 * Additive provider seam for the opaque, sandboxed Development demo frame only.
 * Does not mount AuthProvider, restore a session, mint a token, or fetch a profile.
 * The normal AuthProvider and useAuth paths above are intentionally unchanged.
 */
export function IsolatedDemoAuthProvider({
  user, onChange, readUser, children,
}: {
  user: User;
  onChange: (user: User) => void;
  readUser: () => User;
  children: ReactNode;
}) {
  assertIsolatedDemoRuntime();
  assertSyntheticIdentity(user);
  const setDemoUser = (next: User | null) => {
    assertSyntheticIdentity(next);
    onChange(next!);
  };
  return (
    <AuthContext.Provider value={{
      user, loading: false, setUser: setDemoUser,
      refreshUser: async () => {
        const current = readUser();
        assertSyntheticIdentity(current);
        return current;
      },
    }}>
      {children}
    </AuthContext.Provider>
  );
}
