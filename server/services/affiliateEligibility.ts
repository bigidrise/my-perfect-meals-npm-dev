import { db } from "../db";
import { users } from "../../shared/schema";
import { studios } from "../db/schema/studio";
import { eq } from "drizzle-orm";

export type EligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: "no_provider_account" | "studio_inactive" | "license_not_verified" | "no_studio" };

const APPROVED_PROFESSIONAL_ROLES = new Set([
  "trainer",
  "physician",
  "dietitian",
  "nurse_practitioner",
]);

/**
 * Checks professional/provider eligibility for the Business & Coaching track.
 *
 * When `organizationId` is supplied, any professional-verification waiver is
 * evaluated STRICTLY against that exact authorized organization — never from
 * other organizations the user belongs to. When no `organizationId` is supplied,
 * verification fails closed (`verificationRequired = true`).
 */
export async function checkBusinessAffiliateEligibility(
  userId: string,
  organizationId?: string | null,
): Promise<EligibilityResult> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!user || !(user as any).isProCare) {
    return { eligible: false, reason: "no_provider_account" };
  }

  const professionalRole = (user as any).professionalRole as string | null;
  if (!professionalRole || !APPROVED_PROFESSIONAL_ROLES.has(professionalRole)) {
    return { eligible: false, reason: "no_provider_account" };
  }

  const [studio] = await db
    .select()
    .from(studios)
    .where(eq(studios.ownerUserId, String(userId)))
    .limit(1);

  if (!studio) {
    return { eligible: false, reason: "no_studio" };
  }

  if (studio.status !== "active") {
    return { eligible: false, reason: "studio_inactive" };
  }

  const verificationRequired = await isProfessionalVerificationRequiredForOrganization(organizationId);
  if (verificationRequired) {
    if (professionalRole === "physician" && studio.verificationStatus !== "verified") {
      return { eligible: false, reason: "license_not_verified" };
    }
  }

  return { eligible: true };
}

/**
 * Strictly scoped to the single authorized organization being evaluated.
 * Never allows a verification exception in Organization A to waive credential
 * verification in Organization B or outside an organization context.
 *
 * Provenance guard: ordinary self-service organization managers cannot waive
 * mandatory commercial credential verification via self-service flags — only
 * platform-provisioned enterprise / white-label organizations may carry an
 * explicit verification waiver.
 */
const PLATFORM_GOVERNED_ORG_TYPES = new Set(["enterprise", "white_label"]);

async function isProfessionalVerificationRequiredForOrganization(
  organizationId?: string | null,
): Promise<boolean> {
  if (!organizationId) return true;
  try {
    const { loadOrgContext } = await import("../lib/orgContext");
    const org = await loadOrgContext(organizationId);
    if (
      org.featureFlags.requireProfessionalVerification === false &&
      PLATFORM_GOVERNED_ORG_TYPES.has(org.organizationType)
    ) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

type IneligibleReason = "no_provider_account" | "studio_inactive" | "license_not_verified" | "no_studio";

export function eligibilityErrorMessage(reason: IneligibleReason): string {
  switch (reason) {
    case "no_provider_account":
      return "You must have an approved provider account before enrolling in the Business & Coaching Affiliate Program.";
    case "studio_inactive":
      return "Your provider account is not yet active. Please complete your provider setup.";
    case "license_not_verified":
      return "Your license verification is pending. Professional Affiliate enrollment requires approved license verification.";
    case "no_studio":
      return "Your provider account setup is incomplete. Please finish setting up your professional account.";
  }
}
