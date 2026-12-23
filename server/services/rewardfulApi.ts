import {
  isSimulatedRewardfulAffiliateId,
  shouldSimulateRewardfulForEmail,
  simulateCreateRewardfulAffiliate,
  simulateGetRewardfulAffiliateByEmail,
  simulateGetRewardfulAffiliateById,
  simulateGetRewardfulMagicLink,
  simulateGetRewardfulStatus,
} from "./devRewardfulSimulator";

const REWARDFUL_API_BASE = "https://api.getrewardful.com/v1";
export const REWARDFUL_REQUEST_TIMEOUT_MS = 15000;

export type RewardfulApiErrorCode =
  | "REWARDFUL_INVALID_IDENTIFIER"
  | "REWARDFUL_NOT_FOUND"
  | "REWARDFUL_AUTH_ERROR"
  | "REWARDFUL_RATE_LIMITED"
  | "REWARDFUL_PROVIDER_ERROR"
  | "REWARDFUL_TIMEOUT"
  | "REWARDFUL_NETWORK_ERROR"
  | "REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP";

export function isAllowedActivationState(state: unknown): state is "active" | "pending" {
  return state === "active" || state === "pending";
}

export class RewardfulApiError extends Error {
  readonly code: RewardfulApiErrorCode;
  readonly status: number | null;
  readonly operation: string;

  constructor(operation: string, code: RewardfulApiErrorCode, status: number | null = null) {
    super(
      status !== null
        ? `Rewardful ${operation} failed (${code}, HTTP ${status}).`
        : `Rewardful ${operation} failed (${code}).`,
    );
    this.name = "RewardfulApiError";
    this.operation = operation;
    this.code = code;
    this.status = status;
  }
}

export class RewardfulAffiliateConflictError extends Error {
  readonly code = "REWARDFUL_ACTIVATION_REJECTED";

  constructor() {
    super("Rewardful rejected activation. Verified reconciliation is required.");
    this.name = "RewardfulAffiliateConflictError";
  }
}

function basicAuth(): string {
  const secret = process.env.REWARDFUL_API_SECRET ?? "";
  return "Basic " + Buffer.from(`${secret}:`).toString("base64");
}

function assertSafeIdentifier(value: string, label: string): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed || trimmed.length > 256 || /[\r\n\0/\\]/.test(trimmed)) {
    throw new RewardfulApiError(label, "REWARDFUL_INVALID_IDENTIFIER", 400);
  }
  return encodeURIComponent(trimmed);
}

function classifyHttpStatus(status: number): RewardfulApiErrorCode {
  if (status === 404) return "REWARDFUL_NOT_FOUND";
  if (status === 401 || status === 403) return "REWARDFUL_AUTH_ERROR";
  if (status === 429) return "REWARDFUL_RATE_LIMITED";
  return "REWARDFUL_PROVIDER_ERROR";
}

async function rewardfulFetch(
  operation: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: {
        Authorization: basicAuth(),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(REWARDFUL_REQUEST_TIMEOUT_MS),
    });
  } catch (err: any) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new RewardfulApiError(operation, "REWARDFUL_TIMEOUT", null);
    }
    throw new RewardfulApiError(operation, "REWARDFUL_NETWORK_ERROR", null);
  }
}

export interface RewardfulAffiliate {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  state: "active" | "pending" | "disabled" | "suspicious";
  links: Array<{ id: string; url: string; token: string }>;
  campaign: { id: string; name: string };
}

export async function getRewardfulCampaign(campaignId: string) {
  const encodedId = assertSafeIdentifier(campaignId, "getCampaign");
  const res = await rewardfulFetch(
    "getCampaign",
    `${REWARDFUL_API_BASE}/campaigns/${encodedId}`,
  );
  if (!res.ok) {
    throw new RewardfulApiError("getCampaign", classifyHttpStatus(res.status), res.status);
  }
  return res.json() as Promise<{
    id: string;
    name: string;
    reward_type: string;
    commission_percent: number;
    max_commission_period_months: number | null;
  }>;
}

async function postRewardfulAffiliate(
  operation: string,
  params: {
    firstName: string;
    lastName: string;
    email: string;
    campaignId: string;
  },
): Promise<Response> {
  const body = new URLSearchParams({
    first_name: params.firstName,
    last_name: params.lastName,
    email: params.email,
    campaign_id: params.campaignId,
  });
  return rewardfulFetch(operation, `${REWARDFUL_API_BASE}/affiliates`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
}

/**
 * Creates a personal Rewardful affiliate.
 * NEVER automatically attaches an existing external account by email on 422.
 * NEVER includes raw external response bodies in exceptions or logs.
 */
export async function createRewardfulAffiliate(params: {
  firstName: string;
  lastName: string;
  email: string;
  campaignId: string;
}): Promise<RewardfulAffiliate> {
  if (shouldSimulateRewardfulForEmail(params.email)) {
    return simulateCreateRewardfulAffiliate(params);
  }
  const res = await postRewardfulAffiliate("createAffiliate", params);

  if (res.status === 422) {
    throw new RewardfulAffiliateConflictError();
  }

  if (!res.ok) {
    throw new RewardfulApiError("createAffiliate", classifyHttpStatus(res.status), res.status);
  }

  return res.json() as Promise<RewardfulAffiliate>;
}

/**
 * Organization activation must never reconcile a duplicate by email because one
 * operator may manage multiple independent organizations.
 */
export async function createOrganizationRewardfulAffiliate(params: {
  firstName: string;
  lastName: string;
  email: string;
  campaignId: string;
}): Promise<RewardfulAffiliate> {
  if (shouldSimulateRewardfulForEmail(params.email)) {
    return simulateCreateRewardfulAffiliate(params);
  }
  const res = await postRewardfulAffiliate("createOrganizationAffiliate", params);
  if (res.status === 422) throw new RewardfulAffiliateConflictError();
  if (!res.ok) {
    throw new RewardfulApiError(
      "createOrganizationAffiliate",
      classifyHttpStatus(res.status),
      res.status,
    );
  }
  return res.json() as Promise<RewardfulAffiliate>;
}

/**
 * Looks up a Rewardful affiliate by email.
 *
 * Security invariants:
 * - Distinguishes provider/auth/timeout errors (throws RewardfulApiError) from legitimate missing records (returns null).
 * - Verifies exact case-insensitive email match on returned records.
 * - Rejects multiple matching accounts or paginated/incomplete result sets (throws REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP).
 * - NEVER authorizes account attachment based on email matching alone.
 */
export async function getRewardfulAffiliateByEmail(email: string): Promise<RewardfulAffiliate | null> {
  const normalized = String(email ?? "").trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new RewardfulApiError("getAffiliateByEmail", "REWARDFUL_INVALID_IDENTIFIER", 400);
  }
  if (shouldSimulateRewardfulForEmail(normalized)) {
    return simulateGetRewardfulAffiliateByEmail(normalized);
  }
  const res = await rewardfulFetch(
    "getAffiliateByEmail",
    `${REWARDFUL_API_BASE}/affiliates?email=${encodeURIComponent(normalized)}`,
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new RewardfulApiError("getAffiliateByEmail", classifyHttpStatus(res.status), res.status);
  }
  const payload = (await res.json()) as {
    data?: RewardfulAffiliate[];
    pagination?: { next_page?: number | null; total_pages?: number | null; total_count?: number | null };
    meta?: { next_page?: number | null; total_pages?: number | null; total_count?: number | null };
  };
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const pagination = payload?.pagination ?? payload?.meta;
  const hasMorePages = Boolean(
    pagination &&
      ((pagination.next_page != null && pagination.next_page > 1) ||
        (pagination.total_pages != null && pagination.total_pages > 1) ||
        (pagination.total_count != null && pagination.total_count > rows.length)),
  );
  if (hasMorePages) {
    throw new RewardfulApiError("getAffiliateByEmail", "REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP", 409);
  }
  const exactMatches = rows.filter(
    (item) => typeof item?.email === "string" && item.email.trim().toLowerCase() === normalized,
  );
  if (exactMatches.length > 1) {
    throw new RewardfulApiError("getAffiliateByEmail", "REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP", 409);
  }
  return exactMatches[0] ?? null;
}

/**
 * Strict lookup by exact Rewardful affiliate ID for authorized recovery.
 * Distinguishes 404 (not found -> returns null) from auth, rate-limit,
 * timeout, network, and 5xx provider errors (throws RewardfulApiError).
 */
export async function fetchRewardfulAffiliateStrict(
  affiliateId: string,
): Promise<RewardfulAffiliate | null> {
  if (isSimulatedRewardfulAffiliateId(affiliateId)) {
    return simulateGetRewardfulAffiliateById(affiliateId);
  }
  const encodedId = assertSafeIdentifier(affiliateId, "getAffiliate");
  const res = await rewardfulFetch(
    "getAffiliate",
    `${REWARDFUL_API_BASE}/affiliates/${encodedId}`,
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new RewardfulApiError("getAffiliate", classifyHttpStatus(res.status), res.status);
  }
  return res.json() as Promise<RewardfulAffiliate>;
}

export async function getRewardfulAffiliate(affiliateId: string): Promise<RewardfulAffiliate | null> {
  try {
    return await fetchRewardfulAffiliateStrict(affiliateId);
  } catch {
    return null;
  }
}

export async function validateRewardfulReferralForAffiliate(
  referralId: string,
  affiliateId: string,
): Promise<boolean> {
  if (!referralId || !affiliateId || !process.env.REWARDFUL_API_SECRET) return false;
  try {
    const params = new URLSearchParams({
      affiliate_id: affiliateId,
      limit: "100",
    });
    const res = await rewardfulFetch(
      "validateReferral",
      `${REWARDFUL_API_BASE}/referrals?${params.toString()}`,
    );
    if (!res.ok) return false;
    const payload = await res.json() as { data?: Array<{ id?: string }> };
    return Boolean(payload.data?.some((referral) => referral.id === referralId));
  } catch {
    return false;
  }
}

const SUPPORTED_REWARDFUL_STATES = new Set(["active", "pending", "disabled", "suspicious"]);

/**
 * Validates a Rewardful SSO magic link URL against Rewardful's documented contract:
 * - Must be an absolute `https:` URL with no embedded username/password.
 * - Hostname must be `getrewardful.com`, a subdomain of `.getrewardful.com`,
 *   or explicitly listed in `REWARDFUL_PORTAL_ALLOWED_HOSTS` (comma-separated).
 */
export function validateRewardfulSsoUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  const extraHosts = (process.env.REWARDFUL_PORTAL_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const isTrustedHost =
    host === "getrewardful.com" ||
    host.endsWith(".getrewardful.com") ||
    extraHosts.includes(host);

  if (!isTrustedHost) return null;
  return parsed.toString();
}

/**
 * Generates a one-time Rewardful SSO magic link.
 *
 * Security invariants (Block 4C-8):
 * - Separates external verification from SSO minting: FIRST fetches and verifies
 *   exact external affiliate identity AND strictly `state === "active"`.
 * - NEVER mints SSO for `pending`, `disabled`, `suspicious`, unknown, or missing accounts.
 * - Validates documented SSO response contract `{ sso: { url }, affiliate: { id } }`:
 *   requires `data.affiliate?.id === affiliateId` and a verified HTTPS trusted host in `data.sso?.url`.
 * - NEVER accepts unverified arbitrary fallback `data.url`.
 * - Fails closed (returns null) on any provider error, identity mismatch, or invalid URL.
 */
export async function getRewardfulMagicLink(affiliateId: string): Promise<string | null> {
  try {
    const expectedId = String(affiliateId ?? "").trim();
    if (!expectedId) return null;

    if (isSimulatedRewardfulAffiliateId(expectedId)) {
      return validateRewardfulSsoUrl(simulateGetRewardfulMagicLink(expectedId));
    }

    // 1. Verify exact external identity and strictly active state BEFORE requesting SSO.
    const verified = await fetchRewardfulAffiliateStrict(expectedId);
    if (!verified || verified.id !== expectedId || verified.state !== "active") {
      return null;
    }

    // 2. Request one-time SSO link only after verified active state.
    const encodedId = assertSafeIdentifier(expectedId, "getMagicLink");
    const res = await rewardfulFetch(
      "getMagicLink",
      `${REWARDFUL_API_BASE}/affiliates/${encodedId}/sso`,
    );
    if (!res.ok) return null;

    // Documented Rewardful contract: { sso: { url, expires }, affiliate: { id, email } }
    const data = (await res.json()) as {
      sso?: { url?: unknown; expires?: unknown };
      affiliate?: { id?: unknown };
    };
    if (typeof data?.affiliate?.id !== "string" || data.affiliate.id.trim() !== expectedId) {
      return null;
    }
    return validateRewardfulSsoUrl(data?.sso?.url);
  } catch {
    return null;
  }
}

export interface RewardfulAffiliateStatus {
  id: string;
  emailConfirmed: boolean;
  signedIn: boolean;
  state: "active" | "pending" | "disabled" | "suspicious";
  portalUrl: string;
}

/**
 * Retrieves read-only Rewardful affiliate status WITHOUT minting an SSO link.
 * Status retrieval is strictly separated from SSO generation so unverified or
 * non-active accounts never trigger one-time SSO tokens.
 */
export async function getRewardfulAffiliateStatus(
  affiliateId: string,
): Promise<RewardfulAffiliateStatus | null> {
  try {
    const expectedId = String(affiliateId ?? "").trim();
    if (!expectedId) return null;
    if (isSimulatedRewardfulAffiliateId(expectedId)) {
      return simulateGetRewardfulStatus(expectedId);
    }
    const affiliate = (await fetchRewardfulAffiliateStrict(expectedId)) as
      | (RewardfulAffiliate & {
          email_confirmed_at?: string | null;
          confirmed_at?: string | null;
          signed_in_at?: string | null;
          sign_in_count?: number | null;
        })
      | null;

    if (!affiliate || affiliate.id !== expectedId) return null;
    if (!SUPPORTED_REWARDFUL_STATES.has(affiliate.state)) return null;

    return {
      id: affiliate.id,
      emailConfirmed: Boolean(affiliate.email_confirmed_at || affiliate.confirmed_at),
      signedIn: Boolean(affiliate.signed_in_at || (affiliate.sign_in_count ?? 0) > 0),
      state: affiliate.state,
      portalUrl: "",
    };
  } catch {
    return null;
  }
}

export interface RewardfulHistoricalCommission {
  id: string;
  amountCents: number;
  currency: string;
  state: string;
  createdAt: string | null;
  paidAt: string | null;
  dueAt: string | null;
}

export interface RewardfulHistoricalPayout {
  id: string;
  amountCents: number;
  currency: string;
  state: string;
  createdAt: string | null;
  paidAt: string | null;
}

export type RewardfulHistoricalLedgerResult =
  | {
      available: true;
      currency: string;
      totals: {
        earnedCents: number;
        pendingCents: number;
        dueCents: number;
        paidCents: number;
        totalPaidOutCents: number;
      };
      commissions: RewardfulHistoricalCommission[];
      payouts: RewardfulHistoricalPayout[];
    }
  | {
      available: false;
      code: string;
      reason: string;
    };

/**
 * Retrieves read-only historical commissions and payouts for an exact Rewardful
 * affiliate ID using Rewardful's documented `affiliate_id` filter.
 *
 * Security & accuracy invariants:
 * - Strictly read-only: NEVER mints SSO, NEVER mutates external accounts, NEVER returns referral URLs/tokens.
 * - Verifies returned affiliate identity on expanded records when present; fails closed on mismatch.
 * - Fails closed (`available: false`) on missing credentials, provider errors, timeouts, or malformed payloads.
 *   NEVER substitutes fabricated zero balances when Rewardful data cannot be retrieved.
 */
export async function getRewardfulHistoricalLedger(
  affiliateId: string,
): Promise<RewardfulHistoricalLedgerResult> {
  const expectedId = String(affiliateId ?? "").trim();
  if (!expectedId) {
    return {
      available: false,
      code: "REWARDFUL_INVALID_IDENTIFIER",
      reason: "No verified Rewardful account identifier is linked to this organization.",
    };
  }
  if (isSimulatedRewardfulAffiliateId(expectedId)) {
    return {
      available: false,
      code: "REWARDFUL_SIMULATED_ACCOUNT",
      reason: "Historical Rewardful commission and payout records are not available for simulated accounts.",
    };
  }
  if (!process.env.REWARDFUL_API_SECRET) {
    return {
      available: false,
      code: "REWARDFUL_NOT_CONFIGURED",
      reason: "Rewardful historical ledger service is currently unavailable.",
    };
  }

  try {
    const encodedId = assertSafeIdentifier(expectedId, "getHistoricalLedger");
    const [commissionsRes, payoutsRes] = await Promise.all([
      rewardfulFetch(
        "listCommissions",
        `${REWARDFUL_API_BASE}/commissions?affiliate_id=${encodedId}&limit=100&expand[]=sale`,
      ),
      rewardfulFetch(
        "listPayouts",
        `${REWARDFUL_API_BASE}/payouts?affiliate_id=${encodedId}&limit=100&expand[]=affiliate`,
      ),
    ]);

    if (!commissionsRes.ok || !payoutsRes.ok) {
      const failedStatus = !commissionsRes.ok ? commissionsRes.status : payoutsRes.status;
      return {
        available: false,
        code: classifyHttpStatus(failedStatus),
        reason: "Historical commission and payout records could not be retrieved from Rewardful right now.",
      };
    }

    const commissionsPayload = (await commissionsRes.json()) as { data?: unknown };
    const payoutsPayload = (await payoutsRes.json()) as { data?: unknown };
    if (!Array.isArray(commissionsPayload?.data) || !Array.isArray(payoutsPayload?.data)) {
      return {
        available: false,
        code: "REWARDFUL_INVALID_RESPONSE",
        reason: "Rewardful returned an unexpected response format for historical records.",
      };
    }

    const commissions: RewardfulHistoricalCommission[] = [];
    for (const raw of commissionsPayload.data as Array<Record<string, any>>) {
      const returnedAffiliateId =
        raw?.affiliate?.id ??
        raw?.sale?.referral?.affiliate?.id ??
        raw?.affiliate_id ??
        null;
      if (returnedAffiliateId && String(returnedAffiliateId).trim() !== expectedId) {
        return {
          available: false,
          code: "REWARDFUL_IDENTITY_MISMATCH",
          reason: "Historical commission records could not be verified for this organization account.",
        };
      }
      const amountCents = typeof raw?.amount === "number" && Number.isFinite(raw.amount) ? raw.amount : 0;
      commissions.push({
        id: String(raw?.id ?? ""),
        amountCents,
        currency: typeof raw?.currency === "string" && raw.currency.trim() ? raw.currency.toUpperCase() : "USD",
        state: typeof raw?.state === "string" ? raw.state.toLowerCase() : "unknown",
        createdAt: typeof raw?.created_at === "string" ? raw.created_at : null,
        paidAt: typeof raw?.paid_at === "string" ? raw.paid_at : null,
        dueAt: typeof raw?.due_at === "string" ? raw.due_at : null,
      });
    }

    const payouts: RewardfulHistoricalPayout[] = [];
    for (const raw of payoutsPayload.data as Array<Record<string, any>>) {
      const returnedAffiliateId = raw?.affiliate?.id ?? raw?.affiliate_id ?? null;
      if (returnedAffiliateId && String(returnedAffiliateId).trim() !== expectedId) {
        return {
          available: false,
          code: "REWARDFUL_IDENTITY_MISMATCH",
          reason: "Historical payout records could not be verified for this organization account.",
        };
      }
      const amountCents = typeof raw?.amount === "number" && Number.isFinite(raw.amount) ? raw.amount : 0;
      payouts.push({
        id: String(raw?.id ?? ""),
        amountCents,
        currency: typeof raw?.currency === "string" && raw.currency.trim() ? raw.currency.toUpperCase() : "USD",
        state: typeof raw?.state === "string" ? raw.state.toLowerCase() : "unknown",
        createdAt: typeof raw?.created_at === "string" ? raw.created_at : null,
        paidAt: typeof raw?.paid_at === "string" ? raw.paid_at : null,
      });
    }

    let pendingCents = 0;
    let dueCents = 0;
    let paidCents = 0;
    let earnedCents = 0;
    for (const c of commissions) {
      if (c.state === "voided") continue;
      earnedCents += c.amountCents;
      if (c.state === "pending") pendingCents += c.amountCents;
      else if (c.state === "due") dueCents += c.amountCents;
      else if (c.state === "paid") paidCents += c.amountCents;
    }

    let totalPaidOutCents = 0;
    for (const p of payouts) {
      if (p.state === "paid") totalPaidOutCents += p.amountCents;
    }

    const currency = commissions[0]?.currency ?? payouts[0]?.currency ?? "USD";

    return {
      available: true,
      currency,
      totals: {
        earnedCents,
        pendingCents,
        dueCents,
        paidCents,
        totalPaidOutCents,
      },
      commissions,
      payouts,
    };
  } catch (err: any) {
    return {
      available: false,
      code: err instanceof RewardfulApiError ? err.code : "REWARDFUL_PROVIDER_ERROR",
      reason: "Historical commission and payout records could not be retrieved from Rewardful right now.",
    };
  }
}
