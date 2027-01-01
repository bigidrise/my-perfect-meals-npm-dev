export interface PrivilegedMfaAuthority {
  email: string | null;
}

const REQUIRED_MFA_EMAILS = new Set(["bigidrise@gmail.com"]);

/**
 * Founder-approved testing exception: no code prompt in the one Development
 * workspace named by DEV_MFA_SKIP_REPL_ID. Anything else, including other
 * workspaces and every published deployment, still requires MFA.
 */
export function isMfaSkippedForDevelopmentWorkspace(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.NODE_ENV === "development"
    && !env.REPLIT_DEPLOYMENT
    && !!env.REPL_ID
    && env.DEV_MFA_SKIP_REPL_ID === env.REPL_ID;
}

/**
 * MFA is currently mandatory only for explicitly allowlisted accounts.
 */
export function requiresPrivilegedMfa(authority: PrivilegedMfaAuthority): boolean {
  if (isMfaSkippedForDevelopmentWorkspace()) return false;
  const email = authority.email?.trim().toLowerCase();
  return email != null && REQUIRED_MFA_EMAILS.has(email);
}
