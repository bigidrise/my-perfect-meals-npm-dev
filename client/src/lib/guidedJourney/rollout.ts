import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";

/**
 * The guided setup journey runs in the Development preview and in builds of the
 * Development project (published Development). It stays off everywhere else,
 * including Production, until the owner approves that release.
 *
 * The build decides, with the same project rule the server uses, so that no
 * Development address is shipped in the browser bundle. See client/vite.config.ts.
 */
declare const __DEVELOPMENT_PROJECT_BUILD__: boolean | undefined;
const developmentProjectBuild =
  typeof __DEVELOPMENT_PROJECT_BUILD__ !== "undefined" && __DEVELOPMENT_PROJECT_BUILD__ === true;

export function guidedSetupEnabled(development: boolean, developmentBuild: boolean): boolean {
  return development || developmentBuild;
}
export const GUIDED_SETUP_ENABLED = guidedSetupEnabled(IS_DEVELOPMENT, developmentProjectBuild);
