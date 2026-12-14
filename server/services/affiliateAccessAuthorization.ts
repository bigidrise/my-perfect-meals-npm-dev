import type { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { checkPersonalAffiliateCommercialEligibility } from "./personalAffiliateEligibility";
import { checkOrganizationCommercialEligibility } from "./organizationCommercialEligibility";
import { getAcademyProgression } from "./academyProgression";

export type AffiliateCommercialScope = "personal" | "organization";

export type AffiliateCommercialAction =
  | "view_referral_credentials"
  | "issue_sso_link"
  | "sync_link"
  | "send_invite";

export type AffiliateWorkspaceContext = {
  organizationId: string;
  organizationRole: string;
  organizationRelationshipType?: string;
};

export type AffiliateCommercialAuthorizationInput = {
  scope: AffiliateCommercialScope;
  userId: string;
  account: typeof userAffiliateAccounts.$inferSelect | null;
  workspace?: AffiliateWorkspaceContext | null;
  action: AffiliateCommercialAction;
  now?: Date;
};

export type AffiliateCommercialAuthorizationResult =
  | {
      authorized: true;
      scope: AffiliateCommercialScope;
      accountId: number;
      rewardfulAffiliateId: string;
      rewardfulState: "active";
      code: "AUTHORIZED";
      reason: string;
    }
  | {
      authorized: false;
      scope: AffiliateCommercialScope;
      status: number;
      code: string;
      reason: string;
    };

const RESTRICTED_REWARDFUL_STATES = new Set(["deleted", "disabled", "suspicious"]);

/**
 * Centralized server-side authorization for active affiliate commercial actions
 * and usable referral credential exposure.
 *
 * Security invariants (Task 3B — Block 4C-8):
 * - Separates read-only account status/historical data from revenue-generating actions.
 * - Having a linked `rewardfulAffiliateId` NEVER by itself establishes authorization.
 * - Requires exact account identity + authenticated scope + manager role (for org)
 *   + strictly `rewardfulState === "active"` + live canonical commercial eligibility
 *   (including Academy core certification for active commercial representatives).
 * - Never uses deprecated verification bypasses.
 */
export async function authorizeAffiliateCommercialAction(
  input: AffiliateCommercialAuthorizationInput,
): Promise<AffiliateCommercialAuthorizationResult> {
  const { scope, userId, account, workspace, now } = input;

  if (!userId?.trim()) {
    return {
      authorized: false,
      scope,
      status: 401,
      code: "AUTH_REQUIRED",
      reason: "Authentication is required to access affiliate commercial features.",
    };
  }

  if (scope === "organization") {
    if (!workspace?.organizationId?.trim()) {
      return {
        authorized: false,
        scope,
        status: 404,
        code: "NO_AUTHORIZED_WORKSPACE",
        reason: "An active authorized organization workspace is required.",
      };
    }
    if (!["owner", "admin"].includes(workspace.organizationRole)) {
      return {
        authorized: false,
        scope,
        status: 403,
        code: "ORGANIZATION_MANAGER_REQUIRED",
        reason: "Organization owner or administrator access is required.",
      };
    }
    if (!account || account.organizationId !== workspace.organizationId) {
      return {
        authorized: false,
        scope,
        status: 404,
        code: "AFFILIATE_ACCOUNT_NOT_FOUND",
        reason: "No affiliate account was found for this organization.",
      };
    }
  } else {
    if (!account || account.organizationId !== null || account.userId !== userId) {
      return {
        authorized: false,
        scope,
        status: 404,
        code: "AFFILIATE_ACCOUNT_NOT_FOUND",
        reason: "No personal affiliate account was found.",
      };
    }
  }

  const state = account.rewardfulState ?? "not_activated";
  if (state === "deleted") {
    return {
      authorized: false,
      scope,
      status: 403,
      code: "AFFILIATE_ACCOUNT_DELETED",
      reason: "This affiliate account has been deleted or disconnected.",
    };
  }
  if (RESTRICTED_REWARDFUL_STATES.has(state)) {
    return {
      authorized: false,
      scope,
      status: 403,
      code: "AFFILIATE_ACCOUNT_RESTRICTED",
      reason: "Active referral tools are unavailable for this affiliate account.",
    };
  }
  if (state === "reconciliation_required") {
    return {
      authorized: false,
      scope,
      status: 409,
      code: "ACTIVATION_RECONCILIATION_REQUIRED",
      reason: "Affiliate activation requires verification before commercial tools can be used.",
    };
  }
  if (state === "pending") {
    return {
      authorized: false,
      scope,
      status: 403,
      code: "AFFILIATE_PENDING_CONFIRMATION",
      reason: "Your affiliate account is pending external confirmation before referral tools are enabled.",
    };
  }
  if (state === "setup_in_progress") {
    return {
      authorized: false,
      scope,
      status: 409,
      code:
        scope === "organization"
          ? "ORGANIZATION_REWARDFUL_SETUP_ALREADY_STARTED"
          : "PERSONAL_AFFILIATE_ACTIVATION_IN_PROGRESS",
      reason: "Affiliate activation is currently in progress.",
    };
  }
  if (!account.rewardfulAffiliateId || state !== "active") {
    return {
      authorized: false,
      scope,
      status: 403,
      code: "AFFILIATE_NOT_ACTIVE",
      reason: "An active affiliate account is required for this action.",
    };
  }

  // Re-verify current commercial eligibility (never rely solely on linked external ID).
  if (scope === "organization") {
    const orgEligibility = await checkOrganizationCommercialEligibility(
      workspace!.organizationId,
      { now },
    );
    if (!orgEligibility.eligible) {
      return {
        authorized: false,
        scope,
        status: 403,
        code: orgEligibility.code,
        reason: orgEligibility.reason,
      };
    }

    const progression = await getAcademyProgression(userId);
    if (progression?.summary?.coreComplete !== true) {
      return {
        authorized: false,
        scope,
        status: 403,
        code: "ACADEMY_INCOMPLETE",
        reason: "Complete My Perfect Meals Academy Phase 1 and Phase 2 before using organization affiliate commercial tools.",
      };
    }
  } else {
    const personalEligibility = await checkPersonalAffiliateCommercialEligibility(userId, {
      includeAcademy: true,
      verifyLiveStripe: true,
    });
    if (!personalEligibility.activationEligible) {
      return {
        authorized: false,
        scope,
        status: 403,
        code: personalEligibility.code,
        reason: personalEligibility.reason,
      };
    }
  }

  return {
    authorized: true,
    scope,
    accountId: account.id,
    rewardfulAffiliateId: account.rewardfulAffiliateId,
    rewardfulState: "active",
    code: "AUTHORIZED",
    reason: "Affiliate account is active and commercially authorized.",
  };
}
