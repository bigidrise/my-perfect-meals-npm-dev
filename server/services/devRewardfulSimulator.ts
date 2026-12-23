import crypto from "crypto";
import {
  extractJourneyIdFromEmail,
  isDevTestHarnessEnabled,
  isDisposableDevTestEmail,
} from "./devTestGuard";
import type { RewardfulAffiliate, RewardfulAffiliateStatus } from "./rewardfulApi";

export const DEV_REWARDFUL_ID_PREFIX = "dev_rf_";

interface SimulatedRewardfulRecord {
  affiliate: RewardfulAffiliate;
  emailConfirmed: boolean;
  signedIn: boolean;
  journeyId: string | null;
}

const byId = new Map<string, SimulatedRewardfulRecord>();
const byEmail = new Map<string, string>();

export function isSimulatedRewardfulAffiliateId(affiliateId: string | null | undefined): boolean {
  if (!isDevTestHarnessEnabled()) return false;
  return typeof affiliateId === "string" && affiliateId.trim().startsWith(DEV_REWARDFUL_ID_PREFIX);
}

export function shouldSimulateRewardfulForEmail(email: string | null | undefined): boolean {
  if (!isDevTestHarnessEnabled()) return false;
  return isDisposableDevTestEmail(email);
}

export function simulateCreateRewardfulAffiliate(params: {
  firstName: string;
  lastName: string;
  email: string;
  campaignId: string;
}): RewardfulAffiliate {
  const normalizedEmail = params.email.trim().toLowerCase();
  const shortId = crypto.randomBytes(6).toString("hex");
  const id = `${DEV_REWARDFUL_ID_PREFIX}${shortId}`;
  const token = `devref_${shortId}`;
  const affiliate: RewardfulAffiliate = {
    id,
    first_name: params.firstName || "Test",
    last_name: params.lastName || "Affiliate",
    email: normalizedEmail,
    state: "active",
    links: [
      {
        id: `dev_link_${shortId}`,
        url: `https://myperfectmeals.com/?via=${token}`,
        token,
      },
    ],
    campaign: {
      id: params.campaignId || "dev_simulated_campaign",
      name: "MPM Simulated Partner Campaign (DEV)",
    },
  };

  byId.set(id, {
    affiliate,
    emailConfirmed: true,
    signedIn: false,
    journeyId: extractJourneyIdFromEmail(normalizedEmail),
  });
  byEmail.set(normalizedEmail, id);
  return affiliate;
}

export function simulateGetRewardfulAffiliateByEmail(email: string): RewardfulAffiliate | null {
  if (!isDevTestHarnessEnabled()) return null;
  const id = byEmail.get(email.trim().toLowerCase());
  if (!id) return null;
  return byId.get(id)?.affiliate ?? null;
}

export function simulateGetRewardfulAffiliateById(affiliateId: string): RewardfulAffiliate | null {
  if (!isSimulatedRewardfulAffiliateId(affiliateId)) return null;
  return byId.get(affiliateId.trim())?.affiliate ?? null;
}

export function simulateGetRewardfulStatus(affiliateId: string): RewardfulAffiliateStatus | null {
  if (!isSimulatedRewardfulAffiliateId(affiliateId)) return null;
  const record = byId.get(affiliateId.trim());
  if (!record) return null;
  return {
    id: record.affiliate.id,
    emailConfirmed: record.emailConfirmed,
    signedIn: record.signedIn,
    state: record.affiliate.state,
    portalUrl: "",
  };
}

export function simulateGetRewardfulMagicLink(affiliateId: string): string | null {
  if (!isSimulatedRewardfulAffiliateId(affiliateId)) return null;
  const record = byId.get(affiliateId.trim());
  if (!record || record.affiliate.state !== "active") return null;
  record.signedIn = true;
  return `https://dev-simulated.getrewardful.com/sso?affiliate=${encodeURIComponent(record.affiliate.id)}&simulated=1`;
}

export function clearSimulatedRewardfulForJourney(journeyId?: string | null): number {
  if (!isDevTestHarnessEnabled()) return 0;
  let removed = 0;
  for (const [id, record] of Array.from(byId.entries())) {
    if (!journeyId || record.journeyId === journeyId) {
      byId.delete(id);
      if (byEmail.get(record.affiliate.email) === id) {
        byEmail.delete(record.affiliate.email);
      }
      removed++;
    }
  }
  return removed;
}
