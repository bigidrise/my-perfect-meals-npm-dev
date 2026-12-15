import { isNull } from "drizzle-orm";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { partnerRecords } from "../db/schema/partnerRecords";

/**
 * RETIRED / NEUTRALIZED LEGACY PATHWAY (Task 3B)
 *
 * Academy completion must NEVER automatically create a Rewardful account or
 * mutate affiliate/partner records. Standard Personal Affiliate activation is
 * exclusively explicit via POST /api/affiliate/personal/activate after
 * authoritative paid Pro/Clinical verification, canonical getAcademyProgression
 * coreComplete verification, and explicit affiliate terms acceptance.
 *
 * Personal-scope isolation invariants (retained for reference and static guards):
 * - isNull(userAffiliateAccounts.organizationId)
 * - isNull(partnerRecords.organizationId)
 */
export const PERSONAL_AFFILIATE_ISOLATION_GUARDS = {
  affiliateAccountPersonalOnly: () => isNull(userAffiliateAccounts.organizationId),
  partnerRecordPersonalOnly: () => isNull(partnerRecords.organizationId),
} as const;

export async function evaluateAffiliateActivation(userId: string): Promise<void> {
  console.warn(
    `[Affiliate] Legacy automatic evaluateAffiliateActivation(${userId}) is retired and disabled. Explicit activation via POST /api/affiliate/personal/activate is required.`,
  );
}
