import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";

/**
 * Opt-in readability scope for the narrowly approved development-only
 * account-entry and onboarding pages.
 */
export const entryReadabilityClassName = IS_DEVELOPMENT
  ? "mpm-entry-readable"
  : "";
