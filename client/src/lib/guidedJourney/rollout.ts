import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";

/**
 * The guided setup journey runs in the Development preview and on the published
 * Development URL. It stays off everywhere else, including Production, until
 * the owner approves that release. Must match the server's host.
 */
export const PUBLISHED_DEVELOPMENT_HOST = "my-perfect-meals-npm-dev-1.replit.app";
export function guidedSetupEnabled(development: boolean, hostname: string): boolean {
  return development || hostname === PUBLISHED_DEVELOPMENT_HOST;
}
export const GUIDED_SETUP_ENABLED = guidedSetupEnabled(
  IS_DEVELOPMENT, typeof window === "undefined" ? "" : window.location.hostname,
);
