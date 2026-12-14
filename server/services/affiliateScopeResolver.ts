import { db } from "../db";
import { and, eq, isNull } from "drizzle-orm";
import type { AuthenticatedRequest } from "../middleware/requireAuth";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { resolveActiveWorkspace, WorkspaceContextError } from "./organizationWorkspaceService";
import { affiliateAccountScope } from "./organizationPartnerRevenueService";

export function sessionSelection(req: any) {
  return req.session?.activeOrganizationId && req.session?.activeLocationId
    ? {
        organizationId: req.session.activeOrganizationId as string,
        locationId: req.session.activeLocationId as string,
      }
    : null;
}

/**
 * Read-only organization affiliate retrieval.
 * NEVER provisions partner/affiliate shells on read paths.
 */
export async function getOrganizationAffiliateAccountReadOnly(req: any) {
  const userId = (req as AuthenticatedRequest).authUser.id;
  const workspace = await resolveActiveWorkspace(userId, sessionSelection(req));
  const [account] = await db
    .select()
    .from(userAffiliateAccounts)
    .where(affiliateAccountScope(workspace.organizationId))
    .limit(1);
  return { userId, workspace, account: account ?? null };
}

export async function getPersonalAffiliateAccount(userId: string) {
  const accounts = await db
    .select()
    .from(userAffiliateAccounts)
    .where(and(
      eq(userAffiliateAccounts.userId, userId),
      isNull(userAffiliateAccounts.organizationId),
    ))
    .limit(2);

  if (accounts.length > 1) {
    throw createScopeError(
      "Personal affiliate account requires verification.",
      "ACTIVATION_RECONCILIATION_REQUIRED",
      409,
    );
  }

  return accounts[0] ?? null;
}

export function createScopeError(message: string, code: string, status: number) {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

/**
 * Strict scope resolver:
 * - scope=personal → ONLY authenticated user's personal account
 * - scope=organization → ONLY authorized organization workspace (never falls back to personal)
 * - invalid scope → 400 INVALID_AFFILIATE_SCOPE
 * - omitted scope (legacy navigation compatibility) → read-only organization workspace;
 *   falls back to personal ONLY when the user has NO_AUTHORIZED_WORKSPACE (never swallows DB/auth/selection errors)
 */
export async function resolveAffiliateContext(req: any) {
  const userId = (req as AuthenticatedRequest).authUser.id;
  const rawScope = req.query?.scope;
  const requestedScope = rawScope == null ? "" : String(rawScope).trim().toLowerCase();

  if (requestedScope && requestedScope !== "personal" && requestedScope !== "organization") {
    throw createScopeError(
      "Invalid affiliate scope. Must be 'personal' or 'organization'.",
      "INVALID_AFFILIATE_SCOPE",
      400,
    );
  }

  if (requestedScope === "personal") {
    const account = await getPersonalAffiliateAccount(userId);
    return { scope: "personal" as const, userId, workspace: null, account };
  }

  if (requestedScope === "organization") {
    const org = await getOrganizationAffiliateAccountReadOnly(req);
    return { scope: "organization" as const, ...org };
  }

  // Omitted scope (legacy navigation): try read-only organization workspace,
  // falling back to personal ONLY when no authorized organization exists.
  try {
    const org = await getOrganizationAffiliateAccountReadOnly(req);
    return { scope: "organization" as const, ...org };
  } catch (err: any) {
    const isNoWorkspace =
      err instanceof WorkspaceContextError &&
      err.code === "NO_AUTHORIZED_WORKSPACE";
    if (isNoWorkspace) {
      const account = await getPersonalAffiliateAccount(userId);
      return { scope: "personal" as const, userId, workspace: null, account };
    }
    throw err;
  }
}
