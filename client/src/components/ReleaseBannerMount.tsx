import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import {
  claimSilentSignInRefresh,
  isSignInEntry,
} from "@/lib/silentSignInRefresh";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation } from "wouter";
import { useReleaseNotice } from "@/hooks/useReleaseNotice";
import { UpdateBanner } from "@/components/UpdateBanner";

// Account entry/setup only. Ordinary tools, pricing and guest features retain
// their existing release/refresh behavior.
const ACCOUNT_ENTRY_PATHS = [
  "/auth", "/login", "/signup", "/logout", "/signout",
  "/welcome", "/forgot-password", "/reset-password",
  "/onboarding", "/onboarding-v2", "/select-builder",
  "/consumer-welcome", "/procare-welcome", "/trainer-welcome", "/physician-welcome",
  "/procare-identity", "/procare-attestation", "/professional-onboarding-bridge",
  "/pilot/activate", "/activate/business-pilot",
  "/join", "/business/start", "/business/setup",
  "/partners",
];

export function suppressReleaseBanner(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  if (pathname === "/academy") return true;
  return ACCOUNT_ENTRY_PATHS.some(route => pathname === route || pathname.startsWith(`${route}/`));
}

export function ReleaseBannerMount() {
  const [location] = useLocation();
  const { user, loading } = useAuth();
  const {
    pending,
    deferred,
    releaseNotes,
    releaseId,
    runningBuildVersion,
    latestBuildVersion,
    checkForUpdate,
  } = useReleaseNotice(user?.id);

  const previousLocation = useRef<string | null>(null);

  useEffect(() => {
    const previous = previousLocation.current;

    // Rechecking a manifest while someone is using the app must
    // never trigger a refresh in the middle of their work.
    if (previous === location) return;

    previousLocation.current = location;

    if (isSignInEntry(location)) {
      void checkForUpdate?.();
      return;
    }

    if (!previous) return;

    try {
      const shouldRefresh = claimSilentSignInRefresh({
        previousPath: previous,
        nextPath: location + window.location.search + window.location.hash,
        authenticated: Boolean(user?.id && !loading && !user.id.startsWith("guest-")),
        native: Capacitor.isNativePlatform(),
        runningVersion: runningBuildVersion,
        latestVersion: latestBuildVersion,
        storage: window.sessionStorage,
      });

      if (shouldRefresh) window.location.reload();
    } catch {
      // Version checking must never prevent sign-in.
    }
  }, [
    location,
    user?.id,
    loading,
    runningBuildVersion,
    latestBuildVersion,
    checkForUpdate,
  ]);
  if (loading || suppressReleaseBanner(location)) return null;

  // A signed-in account may have unread release notes even when its
  // bundle already matches the current customer release.
  return (
    <UpdateBanner
      key={user?.id ? `account:${user.id}` : "guest"}
      show={pending && !deferred}
      accountId={user?.id}
      releaseNotes={releaseNotes}
      releaseId={releaseId}
    />
  );
}
