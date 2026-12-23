import { isManifestVersionNewer } from "@/lib/releaseVersion";

// Only routine, completed sign-in destinations are eligible.
// Never interrupt onboarding, payment, invitations, or active work.
const SAFE_DESTINATIONS = new Set([
  "/",
  "/dashboard",
  "/business-dashboard",
  "/business/dashboard",
  "/business-organizations",
  "/professional-dashboard",
  "/pro/physician",
  "/pro/clients",
  "/pro/physician-clients",
  "/pro-portal",
]);

export function isSignInEntry(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  return pathname === "/auth" || pathname === "/login";
}

export function claimSilentSignInRefresh(input: {
  previousPath: string;
  nextPath: string;
  authenticated: boolean;
  native: boolean;
  runningVersion: string;
  latestVersion: string;
  storage: Pick<Storage, "getItem" | "setItem">;
}): boolean {
  if (!input.authenticated || input.native) return false;
  if (!isSignInEntry(input.previousPath)) return false;
  if (!SAFE_DESTINATIONS.has(input.nextPath)) return false;

  if (!isManifestVersionNewer(input.runningVersion, input.latestVersion)) {
    return false;
  }

  // Prevent a reload loop if the network returns an older cached bundle.
  const key = `mpm:sign-in-refresh:${input.runningVersion}:${input.latestVersion}`;

  try {
    if (input.storage.getItem(key)) return false;
    input.storage.setItem(key, "1");
    return true;
  } catch {
    // Fail safely if we cannot enforce the one-attempt guard.
    return false;
  }
}
