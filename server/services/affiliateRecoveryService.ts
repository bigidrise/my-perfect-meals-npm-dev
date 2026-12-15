import { and, eq, isNull, sql } from "drizzle-orm";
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
  validateApprovedRewardfulCampaign,
} from "./organizationRewardfulPolicy";
import {
  fetchRewardfulAffiliateStrict,
  getRewardfulCampaign,
  isAllowedActivationState,
  type RewardfulAffiliate,
} from "./rewardfulApi";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AffiliateRecoveryScope = "personal" | "organization";
export type AffiliateRecoveryMode = "interrupted_activation" | "historical_repair";

export type AffiliateRecoveryInput = {
  actorUserId: string;
  accountId: number;
  scope: AffiliateRecoveryScope;
  ownerUserId: string;
  organizationId?: string | null;
  mode: AffiliateRecoveryMode;
  activationOperationId: string;
  agreementAcceptanceId: string;
  rewardfulAffiliateId: string;
  recoveryReason: string;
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
  mode: "interrupted_activation";
  activationOperationId: string;
  agreementAcceptanceId: string;
  previousState: "reconciliation_required";
  newState: "active" | "pending";
  rewardfulAffiliateId: string;
  recoveredAt: Date;
};

type CommissionTerms = {
  name: string;
  commissionRate: number;
  commissionMonths: number;
};

function parseCommissionTerms(raw: unknown): CommissionTerms | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const commissionRate = Number(obj.commissionRate);
  const commissionMonths = Number(obj.commissionMonths);
  if (
    !name ||
    !Number.isFinite(commissionRate) ||
    commissionRate <= 0 ||
    commissionRate > 100 ||
    !Number.isInteger(commissionMonths) ||
    commissionMonths <= 0
  ) {
    return null;
  }
  return { name, commissionRate, commissionMonths };
}

function termsEqual(a: CommissionTerms | null, b: CommissionTerms | null): boolean {
  if (!a || !b) return false;
  return (
    a.name === b.name &&
    a.commissionRate === b.commissionRate &&
    a.commissionMonths === b.commissionMonths
  );
}

function matchesExactScope(
  details: Record<string, unknown> | null | undefined,
  expected: {
    scope: AffiliateRecoveryScope;
    accountId?: number;
    organizationId: string | null;
  },
): boolean {
  if (!details || typeof details !== "object") return false;
  if (details.scope !== expected.scope) return false;
  if (expected.accountId !== undefined && Number(details.accountId) !== expected.accountId) {
    return false;
  }
  const orgId = details.organizationId ?? null;
  return orgId === expected.organizationId;
}

/**
 * Canonical MFA-protected administrative reconciliation recovery service.
 *
 * Security invariants (TASK 3B-112):
 * - Caller MUST already be authorized through canonical `requireAuth` + `requireAdmin` (MFA).
 * - Permits recovery ONLY when `rewardfulState === "reconciliation_required"` and `rewardfulAffiliateId === null`.
 * - Rejects `setup_in_progress` regardless of age (elapsed time never proves an external call stopped).
 * - Keeps `historical_repair` suspended.
 * - Requires exact matching durable evidence for `activationOperationId` AND `agreementAcceptanceId`:
 *   1. `affiliate_activation_claimed`
 *   2. `affiliate_external_identity_received`
 *   3. `affiliate_activation_reconciliation_required`
 *   4. `affiliate_agreement_accepted` + exact `user_document_acceptance` UUID row
 * - Arbitrary admin notes, externalEvidenceReference, email matches, or timestamps NEVER authorize recovery.
 * - Queries exact operation/acceptance evidence (never an arbitrary latest-50 log window).
 * - Validates external Rewardful identity, email, campaign terms, and state (`active` or `pending` only; preserves `pending`).
 * - Uses DB row locking (`.for("update")`) + conditional UPDATE + unique index — no session advisory locks.
 * - Never creates a new external affiliate, never resets to `not_activated`, never fabricates agreement/activation dates.
 */
export async function recoverAffiliateAccount(
  input: AffiliateRecoveryInput,
): Promise<AffiliateRecoveryResult> {
  const now = input.now ?? new Date();
  const actorUserId = String(input.actorUserId ?? "").trim();
  const ownerUserId = String(input.ownerUserId ?? "").trim();
  const activationOperationId = String(input.activationOperationId ?? "").trim();
  const agreementAcceptanceId = String(input.agreementAcceptanceId ?? "").trim();
  const rewardfulAffiliateId = String(input.rewardfulAffiliateId ?? "").trim();
  const recoveryReason = String(input.recoveryReason ?? "").trim();

  if (!actorUserId) {
    throw new AffiliateRecoveryError("Authenticated administrator is required.", "ADMIN_REQUIRED", 403);
  }
  if (input.mode === "historical_repair") {
    throw new AffiliateRecoveryError(
      "Historical affiliate recovery is currently suspended pending separate authorization.",
      "HISTORICAL_RECOVERY_SUSPENDED",
      409,
    );
  }
  if (input.mode !== "interrupted_activation") {
    throw new AffiliateRecoveryError("Unsupported recovery mode.", "INVALID_RECOVERY_MODE", 400);
  }
  if (!Number.isInteger(input.accountId) || input.accountId <= 0) {
    throw new AffiliateRecoveryError("Exact affiliate accountId is required.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (input.scope !== "personal" && input.scope !== "organization") {
    throw new AffiliateRecoveryError("Recovery scope must be 'personal' or 'organization'.", "INVALID_AFFILIATE_SCOPE", 400);
  }
  if (!ownerUserId) {
    throw new AffiliateRecoveryError("Exact account ownerUserId is required.", "INVALID_RECOVERY_TARGET", 400);
  }
  const organizationId =
    input.scope === "organization" ? String(input.organizationId ?? "").trim() : null;
  if (input.scope === "organization" && !organizationId) {
    throw new AffiliateRecoveryError("Organization recovery requires an exact organizationId.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (input.scope === "personal" && input.organizationId != null) {
    throw new AffiliateRecoveryError("Personal recovery cannot include an organizationId.", "INVALID_RECOVERY_TARGET", 400);
  }
  if (!UUID_REGEX.test(activationOperationId)) {
    throw new AffiliateRecoveryError(
      "A valid activationOperationId UUID is required for reconciliation recovery.",
      "ACTIVATION_OPERATION_ID_REQUIRED",
      400,
    );
  }
  if (!UUID_REGEX.test(agreementAcceptanceId)) {
    throw new AffiliateRecoveryError(
      "A valid agreementAcceptanceId UUID is required for reconciliation recovery.",
      "AGREEMENT_ACCEPTANCE_ID_REQUIRED",
      400,
    );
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

  // 1. Fetch external Rewardful account strictly by exact ID and validate state + campaign.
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
  if (!isAllowedActivationState(verified.state)) {
    throw new AffiliateRecoveryError(
      "External Rewardful account is in a disallowed state for recovery.",
      "REWARDFUL_INVALID_ACCOUNT_STATE",
      409,
    );
  }
  if (!verified.campaign?.id) {
    throw new AffiliateRecoveryError(
      "External Rewardful account is missing campaign identity.",
      "REWARDFUL_CAMPAIGN_MISMATCH",
      409,
    );
  }

  let verifiedCampaign: Awaited<ReturnType<typeof getRewardfulCampaign>>;
  try {
    verifiedCampaign = await getRewardfulCampaign(verified.campaign.id);
  } catch (err: any) {
    throw new AffiliateRecoveryError(
      "Could not verify external Rewardful campaign terms.",
      err?.code ?? "REWARDFUL_PROVIDER_ERROR",
      502,
    );
  }

  const verifiedState: "active" | "pending" = verified.state;

  // 2. Execute all evidence checks, locks, uniqueness checks, updates, and audit
  //    atomically inside a single database transaction (no session advisory locks).
  return db.transaction(async (tx) => {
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

    // Recovery is permitted ONLY from reconciliation_required (never setup_in_progress, regardless of age).
    if (account.rewardfulState !== "reconciliation_required") {
      throw new AffiliateRecoveryError(
        "Only affiliate accounts in reconciliation_required state may be recovered.",
        "ACCOUNT_NOT_IN_RECOVERABLE_STATE",
        409,
      );
    }

    // Enforce global external Rewardful identity uniqueness across personal AND organization accounts.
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

    // 3. Query EXACT operation evidence by activationOperationId (never a latest-N log window).
    const operationLogs = await tx
      .select()
      .from(partnerActivityLog)
      .where(sql`${partnerActivityLog.details}->>'activationOperationId' = ${activationOperationId}`);

    // Reject if this operation already completed activation or recovery, or if another
    // incompatible activation/recovery completed for this exact affiliate account.
    const accountConflictLogs = await tx
      .select({
        id: partnerActivityLog.id,
        action: partnerActivityLog.action,
        details: partnerActivityLog.details,
      })
      .from(partnerActivityLog)
      .where(sql`(${partnerActivityLog.details}->>'accountId') = ${String(account.id)}`);

    const hasConflictingCompletionOrOperation = accountConflictLogs.some((row) => {
      const d = (row.details ?? {}) as Record<string, unknown>;
      const rowOpId = typeof d.activationOperationId === "string" ? d.activationOperationId.trim() : "";
      if (
        row.action === "personal_rewardful_created" ||
        row.action === "organization_rewardful_created" ||
        row.action === "affiliate_account_recovered"
      ) {
        return true;
      }
      if (
        row.action === "affiliate_activation_claimed" &&
        rowOpId &&
        rowOpId !== activationOperationId
      ) {
        return true;
      }
      return false;
    });

    if (hasConflictingCompletionOrOperation) {
      throw new AffiliateRecoveryError(
        "Conflicting activation or recovery evidence exists for this affiliate account.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    const claimLogs = operationLogs.filter((r) => r.action === "affiliate_activation_claimed");
    const identityLogs = operationLogs.filter((r) => r.action === "affiliate_external_identity_received");
    const reconciliationLogs = operationLogs.filter(
      (r) => r.action === "affiliate_activation_reconciliation_required",
    );

    if (claimLogs.length !== 1 || identityLogs.length !== 1 || reconciliationLogs.length !== 1) {
      throw new AffiliateRecoveryError(
        "Complete, unambiguous durable activation evidence (claim, external identity receipt, and reconciliation event) is required for this operation.",
        "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
        409,
      );
    }

    const claimLog = claimLogs[0];
    const identityLog = identityLogs[0];
    const reconciliationLog = reconciliationLogs[0];

    const claimTime = new Date(claimLog.createdAt).getTime();
    const identityTime = new Date(identityLog.createdAt).getTime();
    const reconciliationTime = new Date(reconciliationLog.createdAt).getTime();

    if (
      !Number.isFinite(claimTime) ||
      !Number.isFinite(identityTime) ||
      !Number.isFinite(reconciliationTime) ||
      claimTime > identityTime ||
      identityTime > reconciliationTime ||
      claimLog.id >= identityLog.id ||
      identityLog.id >= reconciliationLog.id
    ) {
      throw new AffiliateRecoveryError(
        "Activation evidence chronology is inconsistent.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    const claimDetails = (claimLog.details ?? {}) as Record<string, unknown>;
    const identityDetails = (identityLog.details ?? {}) as Record<string, unknown>;
    const reconciliationDetails = (reconciliationLog.details ?? {}) as Record<string, unknown>;

    const expectedScope = { scope: input.scope, accountId: account.id, organizationId };
    if (
      !matchesExactScope(claimDetails, expectedScope) ||
      !matchesExactScope(identityDetails, expectedScope) ||
      !matchesExactScope(reconciliationDetails, expectedScope)
    ) {
      throw new AffiliateRecoveryError(
        "Activation evidence does not match the exact affiliate account, scope, and organization.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    // Verify accepting actor consistency across claim, identity receipt, and reconciliation logs.
    // Note: For organization scope, the accepting manager may differ from account.userId.
    const acceptingActorUserId = String(claimLog.actorId ?? "").trim();
    if (
      !acceptingActorUserId ||
      claimLog.userId !== acceptingActorUserId ||
      identityLog.userId !== acceptingActorUserId ||
      identityLog.actorId !== acceptingActorUserId ||
      reconciliationLog.userId !== acceptingActorUserId ||
      reconciliationLog.actorId !== acceptingActorUserId
    ) {
      throw new AffiliateRecoveryError(
        "Activation operation evidence has inconsistent actor provenance.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }
    if (input.scope === "personal" && acceptingActorUserId !== ownerUserId) {
      throw new AffiliateRecoveryError(
        "Personal affiliate activation evidence must belong to the account owner.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    // Verify exact agreementAcceptanceId UUID bound to the activation claim.
    if (String(claimDetails.agreementAcceptanceId ?? "").trim() !== agreementAcceptanceId) {
      throw new AffiliateRecoveryError(
        "Provided agreementAcceptanceId does not match the activation claim.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    // Verify external identity receipt & reconciliation event match exact Rewardful affiliate ID.
    const loggedExternalId = String(identityDetails.externalAffiliateId ?? "").trim();
    const reconExternalId = reconciliationDetails.externalAffiliateId
      ? String(reconciliationDetails.externalAffiliateId).trim()
      : null;
    if (
      loggedExternalId !== verified!.id ||
      reconExternalId !== verified!.id
    ) {
      throw new AffiliateRecoveryError(
        "Provided Rewardful affiliate ID conflicts with recorded external identity evidence.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    const expectedCampaignId = String(claimDetails.campaignId ?? "").trim();
    const recordedEmail = String(claimDetails.contactEmail ?? "").trim().toLowerCase();
    const recordedDocType = String(claimDetails.agreementDocumentType ?? "").trim();
    const recordedVersion = Number(claimDetails.agreementVersion);
    const recordedAcceptedAtStr = String(claimDetails.agreementAcceptedAt ?? "").trim();
    const recordedAcceptedAt = recordedAcceptedAtStr ? new Date(recordedAcceptedAtStr) : null;
    const claimedTerms = parseCommissionTerms(claimDetails.commissionTerms);

    const expectedDoc =
      input.scope === "personal"
        ? PERSONAL_AFFILIATE_AGREEMENT
        : ORGANIZATION_AFFILIATE_AGREEMENT;

    if (
      !expectedCampaignId ||
      String(identityDetails.expectedCampaignId ?? "").trim() !== expectedCampaignId ||
      String(identityDetails.returnedCampaignId ?? "").trim() !== expectedCampaignId ||
      !recordedEmail ||
      recordedDocType !== expectedDoc.documentType ||
      recordedVersion !== expectedDoc.version ||
      !recordedAcceptedAt ||
      !Number.isFinite(recordedAcceptedAt.getTime()) ||
      !claimedTerms
    ) {
      throw new AffiliateRecoveryError(
        "Recorded activation intent is incomplete or malformed.",
        "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
        409,
      );
    }

    // 4. Retrieve exact legal agreement acceptance by UUID and verify its corresponding audit row.
    const [docAcceptance] = await tx
      .select()
      .from(userDocumentAcceptance)
      .where(eq(userDocumentAcceptance.id, agreementAcceptanceId))
      .limit(1);

    if (
      !docAcceptance ||
      docAcceptance.userId !== acceptingActorUserId ||
      docAcceptance.documentType !== expectedDoc.documentType ||
      docAcceptance.version !== expectedDoc.version ||
      !docAcceptance.acceptedAt ||
      new Date(docAcceptance.acceptedAt).getTime() !== recordedAcceptedAt.getTime()
    ) {
      throw new AffiliateRecoveryError(
        "Exact legal agreement acceptance record could not be verified.",
        "AFFILIATE_AGREEMENT_EVIDENCE_REQUIRED",
        409,
      );
    }

    const agreementAuditRows = await tx
      .select()
      .from(partnerActivityLog)
      .where(
        and(
          eq(partnerActivityLog.action, "affiliate_agreement_accepted"),
          sql`${partnerActivityLog.details}->>'agreementAcceptanceId' = ${agreementAcceptanceId}`,
        ),
      );

    if (agreementAuditRows.length !== 1) {
      throw new AffiliateRecoveryError(
        "Corresponding durable affiliate_agreement_accepted audit record was not found or is ambiguous.",
        "AFFILIATE_AGREEMENT_EVIDENCE_REQUIRED",
        409,
      );
    }

    const agreementAudit = agreementAuditRows[0];

    const agreementAuditTime = new Date(agreementAudit.createdAt).getTime();

    if (
      !Number.isFinite(agreementAuditTime) ||
      agreementAuditTime > claimTime ||
      agreementAudit.id >= claimLog.id
    ) {
      throw new AffiliateRecoveryError(
        "Agreement evidence chronology is inconsistent.",
        "AFFILIATE_AGREEMENT_EVIDENCE_REQUIRED",
        409,
      );
    }
    const agreementDetails = (agreementAudit.details ?? {}) as Record<string, unknown>;
    const agreedTerms = parseCommissionTerms(agreementDetails.commissionTerms);
    const auditAcceptedAt = agreementDetails.acceptedAt
      ? new Date(String(agreementDetails.acceptedAt))
      : null;

    if (
      agreementAudit.actorId !== acceptingActorUserId ||
      agreementAudit.userId !== acceptingActorUserId ||
      !matchesExactScope(agreementDetails, { scope: input.scope, organizationId }) ||
      String(agreementDetails.documentType ?? "") !== expectedDoc.documentType ||
      Number(agreementDetails.agreementVersion) !== expectedDoc.version ||
      !auditAcceptedAt ||
      auditAcceptedAt.getTime() !== recordedAcceptedAt.getTime() ||
      !termsEqual(agreedTerms, claimedTerms)
    ) {
      throw new AffiliateRecoveryError(
        "Agreement audit evidence conflicts with the activation claim.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }

    // 5. Verify external Rewardful email and campaign terms across all 4 sources.
    const verifiedEmail = String(verified!.email ?? "").trim().toLowerCase();
    if (!verifiedEmail || verifiedEmail !== recordedEmail) {
      throw new AffiliateRecoveryError(
        "External Rewardful email does not match the contact email recorded at activation.",
        "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT",
        409,
      );
    }
    if (verified!.campaign.id !== expectedCampaignId) {
      throw new AffiliateRecoveryError(
        "External Rewardful campaign does not match the approved campaign recorded at activation.",
        "REWARDFUL_CAMPAIGN_MISMATCH",
        409,
      );
    }

    let lockedPartnerId: number | null = null;
    if (input.scope === "organization") {
      const recordedPartnerRecordId = Number(claimDetails.partnerRecordId);
      if (!Number.isInteger(recordedPartnerRecordId) || recordedPartnerRecordId <= 0) {
        throw new AffiliateRecoveryError(
          "Activation claim is missing the exact organization partnerRecordId.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      const [partner] = await tx
        .select()
        .from(partnerRecords)
        .where(
          and(
            eq(partnerRecords.id, recordedPartnerRecordId),
            eq(partnerRecords.organizationId, organizationId!),
          ),
        )
        .for("update");

      if (!partner) {
        throw new AffiliateRecoveryError(
          "Exact organization partner record recorded at activation was not found.",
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
      if (
        !policy.approved ||
        policy.campaignId !== expectedCampaignId ||
        !termsEqual(policy.terms, claimedTerms)
      ) {
        throw new AffiliateRecoveryError(
          "Organization commission policy does not match the approved activation terms.",
          "COMMISSION_TERMS_PENDING_APPROVAL",
          409,
        );
      }

      try {
        validateApprovedRewardfulCampaign(verifiedCampaign, {
          id: expectedCampaignId,
          name: policy.terms.name,
          commissionRate: policy.terms.commissionRate,
          commissionMonths: policy.terms.commissionMonths,
        });
      } catch {
        throw new AffiliateRecoveryError(
          "Verified Rewardful campaign does not match approved organization commission terms.",
          "REWARDFUL_CAMPAIGN_MISMATCH",
          409,
        );
      }

      lockedPartnerId = partner.id;

      // Preserve existing agreement dates, external creation dates, and negotiated terms.
      // Never fabricate missing rewardfulCreatedAt; recovery timestamp is recorded separately in audit log.
      const updatedPartners = await tx
        .update(partnerRecords)
        .set({
          rewardfulAffiliateId: verified!.id,
          commissionRate: sql`COALESCE(${partnerRecords.commissionRate}, ${policy.terms.commissionRate})`,
          commissionMonths: sql`COALESCE(${partnerRecords.commissionMonths}, ${policy.terms.commissionMonths})`,
          referralCampaignName: sql`COALESCE(${partnerRecords.referralCampaignName}, ${policy.terms.name})`,
          acceptedAt: sql`COALESCE(${partnerRecords.acceptedAt}, ${recordedAcceptedAt.toISOString()}::timestamptz)`,
          contactEmail: sql`COALESCE(${partnerRecords.contactEmail}, ${verified!.email})`,
          status: verifiedState === "active" ? "active" : "setup_in_progress",
          updatedAt: now,
        })
        .where(
          and(
            eq(partnerRecords.id, partner.id),
            eq(partnerRecords.organizationId, organizationId!),
          ),
        )
        .returning({ id: partnerRecords.id });

      if (
        updatedPartners.length !== 1 ||
        updatedPartners[0].id !== partner.id
      ) {
        throw new AffiliateRecoveryError(
          "Exact organization partner update could not be confirmed.",
          "ORGANIZATION_PARTNER_REVIEW_REQUIRED",
          409,
        );
      }
    } else {
      const configuredStandardCampaignId = process.env.REWARDFUL_CAMPAIGN_ID ?? "";
      if (!configuredStandardCampaignId || expectedCampaignId !== configuredStandardCampaignId) {
        throw new AffiliateRecoveryError(
          "Recorded personal campaign does not match the approved standard affiliate campaign.",
          "REWARDFUL_CAMPAIGN_MISMATCH",
          409,
        );
      }
      if (!termsEqual(STANDARD_AFFILIATE_CAMPAIGN_TERMS, claimedTerms)) {
        throw new AffiliateRecoveryError(
          "Personal activation terms do not match approved 30% / 24-month standard terms.",
          "REWARDFUL_CAMPAIGN_MISMATCH",
          409,
        );
      }
      try {
        validateApprovedRewardfulCampaign(verifiedCampaign, {
          id: expectedCampaignId,
          name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name,
          commissionRate: STANDARD_AFFILIATE_CAMPAIGN_TERMS.commissionRate,
          commissionMonths: STANDARD_AFFILIATE_CAMPAIGN_TERMS.commissionMonths,
        });
      } catch {
        throw new AffiliateRecoveryError(
          "Verified Rewardful campaign does not match approved 30% / 24-month personal terms.",
          "REWARDFUL_CAMPAIGN_MISMATCH",
          409,
        );
      }
    }

    // 6. Conditionally update the exact account — preserve pending without promoting to active,
    //    and do NOT fabricate activatedAt if it was not already set.
    const link = verified!.links?.[0];
    const [updated] = await tx
      .update(userAffiliateAccounts)
      .set({
        rewardfulAffiliateId: verified!.id,
        rewardfulState: verifiedState,
        rewardfulReferralUrl: link?.url ?? null,
        rewardfulReferralToken: link?.token ?? null,
        rewardfulCampaignId: verified!.campaign.id,
        updatedAt: now,
      })
      .where(
        and(
          eq(userAffiliateAccounts.id, account.id),
          isNull(userAffiliateAccounts.rewardfulAffiliateId),
          eq(userAffiliateAccounts.rewardfulState, "reconciliation_required"),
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

    // 7. Atomically record successful recovery with separate recoveredAt timestamp.
    await tx.insert(partnerActivityLog).values({
      userId: ownerUserId,
      actorId: actorUserId,
      action: "affiliate_account_recovered",
      details: {
        activationOperationId,
        agreementAcceptanceId,
        acceptingActorUserId,
        scope: input.scope,
        mode: "interrupted_activation",
        accountId: account.id,
        organizationId,
        partnerRecordId: lockedPartnerId,
        rewardfulAffiliateId: verified!.id,
        rewardfulCampaignId: verified!.campaign.id,
        previousState: "reconciliation_required",
        newState: verifiedState,
        recoveredAt: now.toISOString(),
        recoveryReason,
        commissionTerms: claimedTerms,
      },
    });

    return {
      account: updated,
      scope: input.scope,
      mode: "interrupted_activation",
      activationOperationId,
      agreementAcceptanceId,
      previousState: "reconciliation_required",
      newState: verifiedState,
      rewardfulAffiliateId: verified!.id,
      recoveredAt: now,
    };
  });
}
