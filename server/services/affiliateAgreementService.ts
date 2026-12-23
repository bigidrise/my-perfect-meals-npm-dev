import { db } from "../db";
import { userDocumentAcceptance } from "../db/schema/legal";
import { partnerActivityLog } from "../db/schema/partnerActivityLog";

export const PERSONAL_AFFILIATE_AGREEMENT = {
  documentType: "personal_affiliate_agreement",
  version: 1,
} as const;

export const ORGANIZATION_AFFILIATE_AGREEMENT = {
  documentType: "organization_affiliate_agreement",
  version: 1,
} as const;

export type AffiliateAgreementAcceptanceInput = {
  actorUserId: string;
  scope: "personal" | "organization";
  organizationId?: string | null;
  agreementVersion?: number;
  commissionTerms: {
    name: string;
    commissionRate: number;
    commissionMonths: number;
  };
  ipAddress?: string | null;
  userAgent?: string | null;
  acceptedAt?: Date;
};

type InsertExecutor = Pick<typeof db, "insert">;

/**
 * Durably records explicit affiliate agreement acceptance BEFORE any external
 * Rewardful account creation call.
 *
 * Writes to both `user_document_acceptance` (reusing existing legal acceptance
 * schema) and `partner_activity_log` (recording scope, organization, version,
 * timestamp, and exact commission terms).
 *
 * Intentionally does NOT swallow errors: any persistence failure MUST prevent
 * external Rewardful activation.
 */
export async function recordAffiliateAgreementAcceptance(
  executor: InsertExecutor,
  input: AffiliateAgreementAcceptanceInput,
): Promise<{ acceptanceId: string; acceptedAt: Date; documentType: string; version: number }> {
  if (!input.actorUserId?.trim()) {
    throw new Error("Affiliate agreement requires an authenticated actor.");
  }

  if (input.scope !== "personal" && input.scope !== "organization") {
    throw new Error("Invalid affiliate agreement scope.");
  }

  if (input.scope === "organization" && !input.organizationId?.trim()) {
    throw new Error("Organization affiliate agreement requires an organization.");
  }

  if (input.scope === "personal" && input.organizationId != null) {
    throw new Error("Personal affiliate agreement cannot include an organization.");
  }

  const terms = input.commissionTerms;

  if (
    !terms?.name?.trim() ||
    !Number.isFinite(terms.commissionRate) ||
    terms.commissionRate <= 0 ||
    terms.commissionRate > 100 ||
    !Number.isInteger(terms.commissionMonths) ||
    terms.commissionMonths <= 0
  ) {
    throw new Error("Invalid affiliate commission terms.");
  }

  const acceptedAt = input.acceptedAt ?? new Date();

  if (!Number.isFinite(acceptedAt.getTime())) {
    throw new Error("Invalid affiliate agreement acceptance timestamp.");
  }
  const descriptor =
    input.scope === "personal"
      ? PERSONAL_AFFILIATE_AGREEMENT
      : ORGANIZATION_AFFILIATE_AGREEMENT;
  if (
    input.agreementVersion !== undefined &&
    input.agreementVersion !== descriptor.version
  ) {
    throw new Error("Unsupported affiliate agreement version.");
  }

  const version = descriptor.version;

  const [acceptance] = await executor.insert(userDocumentAcceptance).values({
    userId: input.actorUserId,
    documentType: descriptor.documentType,
    version,
    acceptedAt,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  }).returning({ id: userDocumentAcceptance.id });

  if (!acceptance?.id) {
    throw new Error("Affiliate agreement acceptance identity could not be recorded.");
  }

  await executor.insert(partnerActivityLog).values({
    userId: input.actorUserId,
    actorId: input.actorUserId,
    action: "affiliate_agreement_accepted",
    details: {
      scope: input.scope,
      organizationId: input.organizationId ?? null,
      agreementAcceptanceId: acceptance.id,
      documentType: descriptor.documentType,
      agreementVersion: version,
      acceptedAt: acceptedAt.toISOString(),
      commissionTerms: input.commissionTerms,
    },
  });

  return {
    acceptanceId: acceptance.id,
    acceptedAt,
    documentType: descriptor.documentType,
    version,
  };
}
