import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { partnerRecords } from "../db/schema/partnerRecords";
import { partnerActivityLog } from "../db/schema/partnerActivityLog";
import { userDocumentAcceptance } from "../db/schema/legal";
import {
  PERSONAL_AFFILIATE_AGREEMENT,
  ORGANIZATION_AFFILIATE_AGREEMENT,
} from "./affiliateAgreementService";
import {
  STANDARD_AFFILIATE_CAMPAIGN_TERMS,
  resolveOrganizationCommissionPolicy,
} from "./organizationRewardfulPolicy";
import {
  fetchRewardfulAffiliateStrict,
  type RewardfulAffiliate,
} from "./rewardfulApi";

/**
 * Minimum age before a `setup_in_progress` row can be treated as genuinely
 * interrupted rather than an actively running external activation request.
 * Rewardful HTTP timeout is 15s; 2 minutes provides a safe non-overlapping margin.
 */
export const INTERRUPTED_ACTIVATION_MIN_AGE_MS = 2 * 60 * 1000;

export type AffiliateRecoveryScope = "personal" | "organization";
export type AffiliateRecoveryMode = "interrupted_activation" | "historical_repair";

export type AffiliateRecoveryInput = {
  actorUserId: string;
  accountId: number;
  scope: AffiliateRecoveryScope;
  ownerUserId: string;
  organizationId?: string | null;
  mode: AffiliateRecoveryMode;
  rewardfulAffiliateId: string;
  recoveryReason: string;
  /**
   * Required ONLY when external creation timed out before
   * `affiliate_external_identity_received` could be logged, and an admin has
   * independently verified the external Rewardful ID outside email matching.
   */
  externalEvidenceReference?: string | null;
  now?: Date;
};

export class AffiliateRecoveryError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "AffiliateRecoveryError";
    this.code = code;
    this.status = status;
  }
}

export type AffiliateRecoveryResult = {
  account: typeof userAffiliateAccounts.$inferSelect;
  scope: AffiliateRecoveryScope;
  mode: AffiliateRecoveryMode;
  previousState: string | null;
  newState: string;
  rewardfulAffiliateId: string;
};

function matchesScopeDetails(
  details: Record<string, unknown> | null | undefined,
  expected: {
    scope: AffiliateRecoveryScope;
    accountId: number;
    organizationId: string | null;
  },
): boolean {
  if (!details || typeof details !== "object") return false;
  if (details.scope !== expected.scope) return false;
  if (Number(details.accountId) !== expected.accountId) return false;
  const orgId = details.organizationId ?? null;
  return orgId === expected.organizationId;
}

/**
 * Canonical authorized recovery service for BOTH personal and organization
 * affiliate accounts.
 *
 * Security invariants:
 * - Caller MUST already be authorized through canonical `requireAuth` + `requireAdmin` (with MFA).
 * - Never creates a new external Rewardful account.
 * - Never resets an uncertain activation back to `not_activated`.
 * - Never attaches an account based on email match alone.
 * - Retrieves external account strictly by its exact verified ID.
 * - Preserves existing agreement dates and negotiated commission terms.
 * - Finalizes account updates and audit records atomically under a DB advisory lock.
 */
export async function recoverAffiliateAccount(
  input: AffiliateRecoveryInput,
): Promise<AffiliateRecoveryResult> {
  const now = input.now ?? new Date();
  const actorUserId = String(input.actorUserId ?? "").trim();
  const ownerUserId = String(input.ownerUserId ?? "").trim();
  const rewardfulAffiliateId = String(input.rewardfulAffiliateId ?? "").trim();
  const recoveryReason = String(input.recoveryReason ?? "").trim();
  const externalEvidenceReference = String(input.externalEvidenceReference ?? "").trim() || null;

  if (!actorUserId) {
    throw new AffiliateRecoveryError("Authenticated administrator is required.", "ADMIN_REQUIRED", 403);
  }
  if (!Number.isInteger(input.accountId) || input.accountId <= 0) {
    throw new AffiliateRecoveryError("Exact affiliate accountId is required.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (input.scope !== "personal" && input.scope !== "organization") {
    throw new AffiliateRecoveryError("Recovery scope must be 'personal' or 'organization'.", "INVALID_AFFILIATE_SCOPE", 400);
  }
  if (input.mode !== "interrupted_activation" && input.mode !== "historical_repair") {
    throw new AffiliateRecoveryError("Recovery mode must be 'interrupted_activation' or 'historical_repair'.", "INVALID_RECOVERY_MODE", 400);
  }
  if (!ownerUserId) {
    throw new AffiliateRecoveryError("Exact account ownerUserId is required.", "INVALID_RECOVERY_TARGET", 400);
  }
  const organizationId = input.scope === "organization"
    ? String(input.organizationId ?? "").trim()
    : null;
  if (input.scope === "organization" && !organizationId) {
    throw new AffiliateRecoveryError("Organization recovery requires an exact organizationId.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (input.scope === "personal" && input.organizationId != null) {
    throw new AffiliateRecoveryError("Personal recovery cannot include an organizationId.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (!rewardfulAffiliateId) {
    throw new AffiliateRecoveryError("Exact verified rewardfulAffiliateId is required.", "REWARDFUL_AFFILIATE_ID_REQUIRED", 400);
  }
  if (recoveryReason.length < 10) {
    throw new AffiliateRecoveryError(
      "An explicit recovery reason of at least 10 characters is required.",
      "RECOVERY_REASON_REQUIRED",
      400,
    );
  }

  // 1. Fetch external Rewardful account strictly by exact ID (never by email).
  //    Distinguishes 404 (not found) from provider/auth/timeout errors.
  let verified: RewardfulAffiliate | null;
  try {
    verified = await fetchRewardfulAffiliateStrict(rewardfulAffiliateId);
  } catch (err: any) {
    throw new AffiliateRecoveryError(
      "Could not verify external Rewardful account due to provider error.",
      err?.code ?? "REWARDFUL_PROVIDER_ERROR",
      502,
    );
  }

  if (!verified || verified.id !== rewardfulAffiliateId) {
    throw new AffiliateRecoveryError(
      "No external Rewardful affiliate was found for that exact ID.",
      "REWARDFUL_AFFILIATE_NOT_FOUND",
      404,
    );
  }
  if (!verified.campaign?.id) {
    throw new AffiliateRecoveryError(
      "External Rewardful account is missing campaign identity.",
      "REWARDFUL_CAMPAIGN_MISMATCH",
      409,
    );
  }

  // 2. Execute all evidence checks, uniqueness checks, account updates, and audit
  //    logging atomically inside a locked DB transaction.
  return db.transaction(async (tx) => {
    if (typeof (tx as any).execute === "function") {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"affiliate_recovery:" + String(input.accountId)}))`,
      );
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"rewardful_id:" + rewardfulAffiliateId}))`,
      );
    }

    const accountWhere =
      input.scope === "organization"
        ? and(
            eq(userAffiliateAccounts.id, input.accountId),
            eq(userAffiliateAccounts.userId, ownerUserId),
            eq(userAffiliateAccounts.organizationId, organizationId!),
          )
        : and(
            eq(userAffiliateAccounts.id, input.accountId),
            eq(userAffiliateAccounts.userId, ownerUserId),
            isNull(userAffiliateAccounts.organizationId),
          );

    const [account] = await tx
      .select()
      .from(userAffiliateAccounts)
      .where(accountWhere)
      .for("update");

    if (!account) {
      throw new AffiliateRecoveryError(
        "Affiliate account matching the exact ID, owner, and scope was not found.",
        "RECOVERY_ACCOUNT_NOT_FOUND",
        404,
      );
    }

    if (account.rewardfulAffiliateId) {
      throw new AffiliateRecoveryError(
        "This affiliate account already has an external Rewardful account linked.",
        "AFFILIATE_ALREADY_LINKED",
        409,
      );
    }

    // Enforce global external Rewardful affiliate ID uniqueness across personal AND organization rows.
    const [existingOwner] = await tx
      .select({
        id: userAffiliateAccounts.id,
        organizationId: userAffiliateAccounts.organizationId,
      })
      .from(userAffiliateAccounts)
      .where(eq(userAffiliateAccounts.rewardfulAffiliateId, verified!.id))
      .limit(1);

    if (existingOwner && existingOwner.id !== account.id) {
      throw new AffiliateRecoveryError(
        existingOwner.organizationId
          ? "That Rewardful affiliate ID is already assigned to another organization."
          : "That Rewardful affiliate ID is already assigned to a personal affiliate account.",
        "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED",
        409,
      );
    }

    const previousState = account.rewardfulState ?? null;

    if (input.mode === "interrupted_activation") {
      // Only reconciliation_required or genuinely interrupted setup_in_progress may be recovered.
      if (previousState === "setup_in_progress") {
        const updatedMs = account.updatedAt ? new Date(account.updatedAt).getTime() : 0;
        if (!Number.isFinite(updatedMs) || now.getTime() - updatedMs < INTERRUPTED_ACTIVATION_MIN_AGE_MS) {
          throw new AffiliateRecoveryError(
            "An activation request may still be running for this account. Wait before recovering.",
            "ACTIVATION_STILL_IN_PROGRESS",
            409,
          );
        }
      } else if (previousState !== "reconciliation_required") {
        throw new AffiliateRecoveryError(
          "Only reconciliation_required or genuinely interrupted setup_in_progress accounts can use interrupted activation recovery.",
          "ACCOUNT_NOT_IN_RECOVERABLE_STATE",
          409,
        );
      }

      // Load durable activation intent & external identity logs for this exact account.
      const logs = await tx
        .select()
        .from(partnerActivityLog)
        .where(eq(partnerActivityLog.userId, ownerUserId))
        .orderBy(desc(partnerActivityLog.createdAt))
        .limit(50);

      const claimLog = logs.find(
        (entry) =>
          entry.action === "affiliate_activation_claimed" &&
          matchesScopeDetails(entry.details as Record<string, unknown>, {
            scope: input.scope,
            accountId: account.id,
            organizationId,
          }),
      );

      if (!claimLog) {
        throw new AffiliateRecoveryError(
          "Durable activation intent evidence was not found for this account.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      const claimDetails = (claimLog.details ?? {}) as Record<string, unknown>;
      const expectedCampaignId = String(claimDetails.campaignId ?? "").trim();
      const recordedEmail = String(claimDetails.contactEmail ?? "").trim().toLowerCase();
      const recordedDocType = String(claimDetails.agreementDocumentType ?? "").trim();
      const recordedVersion = Number(claimDetails.agreementVersion);
      const recordedAcceptedAtStr = String(claimDetails.agreementAcceptedAt ?? "").trim();
      const recordedAcceptedAt = recordedAcceptedAtStr ? new Date(recordedAcceptedAtStr) : null;

      const expectedDoc =
        input.scope === "personal"
          ? PERSONAL_AFFILIATE_AGREEMENT
          : ORGANIZATION_AFFILIATE_AGREEMENT;

      if (
        !expectedCampaignId ||
        !recordedEmail ||
        recordedDocType !== expectedDoc.documentType ||
        recordedVersion !== expectedDoc.version ||
        !recordedAcceptedAt ||
        !Number.isFinite(recordedAcceptedAt.getTime())
      ) {
        throw new AffiliateRecoveryError(
          "Recorded activation intent is incomplete or malformed.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      // Verify durable agreement acceptance exists in user_document_acceptance.
      const [docAcceptance] = await tx
        .select({ id: userDocumentAcceptance.id, acceptedAt: userDocumentAcceptance.acceptedAt })
        .from(userDocumentAcceptance)
        .where(
          and(
            eq(userDocumentAcceptance.userId, ownerUserId),
            eq(userDocumentAcceptance.documentType, expectedDoc.documentType),
            eq(userDocumentAcceptance.version, expectedDoc.version),
          ),
        )
        .limit(1);

      if (!docAcceptance) {
        throw new AffiliateRecoveryError(
          "Durable affiliate agreement acceptance was not found for this account.",
          "AFFILIATE_AGREEMENT_EVIDENCE_REQUIRED",
          409,
        );
      }

      // Verify external identity evidence: either logged affiliate_external_identity_received
      // matching this exact externalAffiliateId, OR explicit independent admin review reference
      // (matching email alone is NEVER sufficient).
      const identityLog = logs.find(
        (entry) =>
          entry.action === "affiliate_external_identity_received" &&
          matchesScopeDetails(entry.details as Record<string, unknown>, {
            scope: input.scope,
            accountId: account.id,
            organizationId,
          }),
      );

      if (identityLog) {
        const loggedExternalId = String((identityLog.details as Record<string, unknown>)?.externalAffiliateId ?? "").trim();
        if (loggedExternalId && loggedExternalId !== verified!.id) {
          throw new AffiliateRecoveryError(
            "Provided Rewardful affiliate ID conflicts with recorded external activation evidence.",
            "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
            409,
          );
        }
      } else if (!externalEvidenceReference) {
        throw new AffiliateRecoveryError(
          "No recorded external identity exists for this interrupted activation. Individual administrative verification with an explicit externalEvidenceReference is required.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      // Validate external campaign and recorded contact email.
      if (verified!.campaign.id !== expectedCampaignId) {
        throw new AffiliateRecoveryError(
          "External Rewardful campaign does not match the approved campaign recorded at activation.",
          "REWARDFUL_CAMPAIGN_MISMATCH",
          409,
        );
      }

      const verifiedEmail = String(verified!.email ?? "").trim().toLowerCase();
      if (!verifiedEmail || verifiedEmail !== recordedEmail) {
        throw new AffiliateRecoveryError(
          "External Rewardful email does not match the contact email recorded at activation.",
          "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
          409,
        );
      }

      // Re-validate approved commission policy for organization scope and preserve negotiated terms.
      let lockedPartnerId: number | null = null;
      if (input.scope === "organization") {
        const [partner] = await tx
          .select()
          .from(partnerRecords)
          .where(eq(partnerRecords.organizationId, organizationId!))
          .for("update");

        if (!partner) {
          throw new AffiliateRecoveryError(
            "Organization partner record was not found.",
            "ORGANIZATION_PARTNER_REVIEW_REQUIRED",
            409,
          );
        }
        if (partner.rewardfulAffiliateId && partner.rewardfulAffiliateId !== verified!.id) {
          throw new AffiliateRecoveryError(
            "Organization partner record already references a different Rewardful affiliate.",
            "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
            409,
          );
        }
        const policy = resolveOrganizationCommissionPolicy(partner);
        if (!policy.approved || policy.campaignId !== expectedCampaignId) {
          throw new AffiliateRecoveryError(
            "Organization commission terms are not approved or conflict with activation intent.",
            "COMMISSION_TERMS_PENDING_APPROVAL",
            409,
          );
        }
        lockedPartnerId = partner.id;

        await tx
          .update(partnerRecords)
          .set({
            rewardfulAffiliateId: verified!.id,
            commissionRate: sql`COALESCE(${partnerRecords.commissionRate}, ${policy.terms.commissionRate})`,
            commissionMonths: sql`COALESCE(${partnerRecords.commissionMonths}, ${policy.terms.commissionMonths})`,
            referralCampaignName: sql`COALESCE(${partnerRecords.referralCampaignName}, ${policy.terms.name})`,
            rewardfulCreatedAt: sql`COALESCE(${partnerRecords.rewardfulCreatedAt}, ${now.toISOString()}::timestamptz)`,
            acceptedAt: sql`COALESCE(${partnerRecords.acceptedAt}, ${recordedAcceptedAt.toISOString()}::timestamptz)`,
            contactEmail: sql`COALESCE(${partnerRecords.contactEmail}, ${verified!.email})`,
            status: verified!.state === "active" ? "active" : "setup_in_progress",
            updatedAt: now,
          })
          .where(eq(partnerRecords.id, partner.id));
      } else {
        // Personal scope: verify campaign matches configured standard 30%/24m campaign
        const configuredStandardCampaignId = process.env.REWARDFUL_CAMPAIGN_ID ?? "";
        if (configuredStandardCampaignId && expectedCampaignId !== configuredStandardCampaignId) {
          throw new AffiliateRecoveryError(
            "Recorded personal campaign does not match the approved standard affiliate campaign.",
            "REWARDFUL_CAMPAIGN_MISMATCH",
            409,
          );
        }
      }

      const link = verified!.links?.[0];
      const [updated] = await tx
        .update(userAffiliateAccounts)
        .set({
          rewardfulAffiliateId: verified!.id,
          rewardfulState: verified!.state,
          rewardfulReferralUrl: link?.url ?? null,
          rewardfulReferralToken: link?.token ?? null,
          rewardfulCampaignId: verified!.campaign.id,
          activatedAt: account.activatedAt ?? now,
          updatedAt: now,
        })
        .where(
          and(
            eq(userAffiliateAccounts.id, account.id),
            isNull(userAffiliateAccounts.rewardfulAffiliateId),
            sql`${userAffiliateAccounts.rewardfulState} IS NOT DISTINCT FROM ${previousState}`,
          ),
        )
        .returning();

      if (!updated) {
        throw new AffiliateRecoveryError(
          "Affiliate account state changed concurrently during recovery.",
          "AFFILIATE_ACCOUNT_STATE_CHANGED",
          409,
        );
      }

      await tx.insert(partnerActivityLog).values({
        userId: ownerUserId,
        actorId: actorUserId,
        action: "affiliate_account_recovered",
        details: {
          scope: input.scope,
          mode: input.mode,
          accountId: account.id,
          organizationId,
          partnerRecordId: lockedPartnerId,
          rewardfulAffiliateId: verified!.id,
          rewardfulCampaignId: verified!.campaign.id,
          previousState,
          newState: verified!.state,
          recoveryReason,
          externalEvidenceReference,
          commissionTerms:
            input.scope === "personal" ? STANDARD_AFFILIATE_CAMPAIGN_TERMS : claimDetails.commissionTerms ?? null,
        },
      });

      return {
        account: updated,
        scope: input.scope,
        mode: input.mode,
        previousState,
        newState: verified!.state,
        rewardfulAffiliateId: verified!.id,
      };
    }

    // ── Mode: historical_repair ─────────────────────────────────────────────
    // Preserves existing agreement dates and negotiated commission terms untouched.
    if (input.scope === "organization") {
      const [partner] = await tx
        .select()
        .from(partnerRecords)
        .where(eq(partnerRecords.organizationId, organizationId!))
        .for("update");

      if (
        !partner ||
        partner.rewardfulAffiliateId !== verified!.id ||
        !partner.acceptedAt ||
        !partner.rewardfulCreatedAt ||
        !partner.referralCampaignName ||
        partner.referralCampaignName !== verified!.campaign.name ||
        (account.rewardfulCampaignId && account.rewardfulCampaignId !== verified!.campaign.id)
      ) {
        throw new AffiliateRecoveryError(
          "Historical organization repair requires matching recorded partner identity, agreement date, and campaign evidence.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      if (
        partner.contactEmail &&
        partner.contactEmail.trim().toLowerCase() !== String(verified!.email ?? "").trim().toLowerCase()
      ) {
        throw new AffiliateRecoveryError(
          "External Rewardful email conflicts with recorded historical partner contact email.",
          "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
          409,
        );
      }

      const link = verified!.links?.[0];
      const [updated] = await tx
        .update(userAffiliateAccounts)
        .set({
          rewardfulAffiliateId: verified!.id,
          rewardfulState: verified!.state,
          rewardfulReferralUrl: link?.url ?? null,
          rewardfulReferralToken: link?.token ?? null,
          rewardfulCampaignId: verified!.campaign.id,
          activatedAt: account.activatedAt ?? partner.rewardfulCreatedAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(userAffiliateAccounts.id, account.id),
            eq(userAffiliateAccounts.organizationId, organizationId!),
            isNull(userAffiliateAccounts.rewardfulAffiliateId),
            sql`${userAffiliateAccounts.rewardfulState} IS NOT DISTINCT FROM ${previousState}`,
          ),
        )
        .returning();

      if (!updated) {
        throw new AffiliateRecoveryError(
          "Organization affiliate account state changed concurrently during historical repair.",
          "AFFILIATE_ACCOUNT_STATE_CHANGED",
          409,
        );
      }

      await tx.insert(partnerActivityLog).values({
        userId: ownerUserId,
        actorId: actorUserId,
        action: "affiliate_account_recovered",
        details: {
          scope: "organization",
          mode: "historical_repair",
          accountId: account.id,
          organizationId,
          partnerRecordId: partner.id,
          rewardfulAffiliateId: verified!.id,
          rewardfulCampaignId: verified!.campaign.id,
          previousState,
          newState: verified!.state,
          preservedAcceptedAt: partner.acceptedAt.toISOString(),
          preservedCommissionRate: partner.commissionRate,
          preservedCommissionMonths: partner.commissionMonths,
          recoveryReason,
          externalEvidenceReference,
        },
      });

      return {
        account: updated,
        scope: "organization",
        mode: "historical_repair",
        previousState,
        newState: verified!.state,
        rewardfulAffiliateId: verified!.id,
      };
    }

    // Personal historical_repair: requires durable personal agreement acceptance + recorded external ID or explicit admin evidence.
    const [docAcceptance] = await tx
      .select({ id: userDocumentAcceptance.id, acceptedAt: userDocumentAcceptance.acceptedAt })
      .from(userDocumentAcceptance)
      .where(
        and(
          eq(userDocumentAcceptance.userId, ownerUserId),
          eq(userDocumentAcceptance.documentType, PERSONAL_AFFILIATE_AGREEMENT.documentType),
        ),
      )
      .limit(1);

    if (!docAcceptance || (!externalEvidenceReference && !account.activatedAt)) {
      throw new AffiliateRecoveryError(
        "Historical personal repair requires durable agreement acceptance and verified external evidence.",
        "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
        409,
      );
    }

    if (account.rewardfulCampaignId && account.rewardfulCampaignId !== verified!.campaign.id) {
      throw new AffiliateRecoveryError(
        "External Rewardful campaign conflicts with recorded personal affiliate campaign.",
        "REWARDFUL_CAMPAIGN_MISMATCH",
        409,
      );
    }

    const link = verified!.links?.[0];
    const [updated] = await tx
      .update(userAffiliateAccounts)
      .set({
        rewardfulAffiliateId: verified!.id,
        rewardfulState: verified!.state,
        rewardfulReferralUrl: link?.url ?? null,
        rewardfulReferralToken: link?.token ?? null,
        rewardfulCampaignId: verified!.campaign.id,
        activatedAt: account.activatedAt ?? docAcceptance.acceptedAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(userAffiliateAccounts.id, account.id),
          eq(userAffiliateAccounts.userId, ownerUserId),
          isNull(userAffiliateAccounts.organizationId),
          isNull(userAffiliateAccounts.rewardfulAffiliateId),
          sql`${userAffiliateAccounts.rewardfulState} IS NOT DISTINCT FROM ${previousState}`,
        ),
      )
      .returning();

    if (!updated) {
      throw new AffiliateRecoveryError(
        "Personal affiliate account state changed concurrently during historical repair.",
        "AFFILIATE_ACCOUNT_STATE_CHANGED",
        409,
      );
    }

    await tx.insert(partnerActivityLog).values({
      userId: ownerUserId,
      actorId: actorUserId,
      action: "affiliate_account_recovered",
      details: {
        scope: "personal",
        mode: "historical_repair",
        accountId: account.id,
        organizationId: null,
        rewardfulAffiliateId: verified!.id,
        rewardfulCampaignId: verified!.campaign.id,
        previousState,
        newState: verified!.state,
        preservedAcceptedAt: docAcceptance.acceptedAt.toISOString(),
        recoveryReason,
        externalEvidenceReference,
      },
    });

    return {
      account: updated,
      scope: "personal",
      mode: "historical_repair",
      previousState,
      newState: verified!.state,
      rewardfulAffiliateId: verified!.id,
    };
  });
}
