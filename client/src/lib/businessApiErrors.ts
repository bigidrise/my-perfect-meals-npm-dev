import type { TFunction } from "i18next";

export type BusinessErrorContext =
  | "general"
  | "workspace"
  | "policy"
  | "teamInvite"
  | "clientInvite"
  | "batchInvite"
  | "removeMember"
  | "cancelInvite"
  | "resendInvite"
  | "saveName"
  | "organizationSetup"
  | "rewardful"
  | "billing"
  | "invitationAccept"
  | "clinicLink"
  | "memberAccounting"
  | "studioRenewal"
  | "studioCheckout"
  | "studioAttachment"
  | "organizationRenewal"
  | "organizationCheckout"
  | "organizationAttachment";

const legacyMessageKeys: Readonly<Record<string, string>> = {
  "Authentication required.": "AUTH_REQUIRED",
  "Valid email required.": "INVALID_EMAIL",
  "Invalid role.": "INVALID_ROLE",
  "No business account found.": "NO_BUSINESS_ACCOUNT",
  "Business subscription is not active.": "BUSINESS_INACTIVE",
  "Member not found.": "MEMBER_NOT_FOUND",
  "Member not found in this organization.": "MEMBER_NOT_FOUND",
  "Cannot remove the business owner.": "CANNOT_REMOVE_OWNER",
  "Only the organization owner can remove an admin member.": "OWNER_REQUIRED_TO_REMOVE_ADMIN",
  "This person is already a member of your business.": "ALREADY_MEMBER",
  "Invitation not found.": "INVITATION_NOT_FOUND",
  "Invite not found or already used.": "INVITATION_NOT_FOUND_OR_USED",
  "Invitation not found or already used.": "INVITATION_NOT_FOUND_OR_USED",
  "This invitation has expired.": "INVITATION_EXPIRED",
  "This invitation is no longer valid.": "INVITATION_NOT_PENDING",
  "Invitation is no longer pending.": "INVITATION_NOT_PENDING",
  "This invitation has already been used.": "INVITATION_ALREADY_USED",
  "Business name must be at least 2 characters.": "INVALID_BUSINESS_NAME",
  "Organization not found.": "ORGANIZATION_NOT_FOUND",
  "Business has no linked organization.": "ORGANIZATION_LINK_MISSING",
  "At least one policy flag must be provided.": "POLICY_FLAG_REQUIRED",
  "Not authenticated.": "NOT_AUTHENTICATED",
  "Business administrator access required.": "BUSINESS_ADMIN_REQUIRED",
  "Server error.": "SERVER_ERROR",
};

const operationLegacyMessageKeys: Partial<Record<
  BusinessErrorContext,
  Readonly<Record<string, string>>
>> = {
  "studioRenewal": {
    "Studio billing changes are not available.": "STUDIO_BILLING_UNAVAILABLE"
  },
  "studioCheckout": {
    "Stripe billing is not configured.": "STUDIO_CHECKOUT_UNAVAILABLE",
    "Verified Studio billing is not enabled.": "STUDIO_CHECKOUT_UNAVAILABLE",
    "Studio checkout requires test-mode Stripe in Development.": "STUDIO_CHECKOUT_UNAVAILABLE",
    "Studio setup could not be verified. Please try again.": "STUDIO_SETUP_UNVERIFIED",
    "Studio already has current paid access.": "STUDIO_ALREADY_PAID",
    "Studio billing identity needs review before reconnecting.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Previous Studio billing could not be verified for reconnect.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Previous Studio subscription identity is ambiguous.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Previous Studio Stripe ownership is ambiguous.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Studio billing is not initialized; contact support.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Studio and Personal billing identities overlap. No checkout was started; contact support for review.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Your previous Studio plan needs review before reconnecting. No new checkout was started.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Studio Stripe customer ownership needs review before checkout.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Existing Studio Stripe customer metadata is ambiguous; contact support before checkout.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "A different Stripe customer is already attached to this Studio.": "STUDIO_BILLING_IDENTITY_REVIEW",
    "Saved Studio checkout identity needs manual review; do not pay again.": "STUDIO_CHECKOUT_UNBOUND",
    "Saved Studio checkout cannot be verified; do not start another payment.": "STUDIO_CHECKOUT_UNBOUND"
  },
  "studioAttachment": {
    "No Studio is attached to this account.": "STUDIO_NOT_ATTACHED",
    "This Studio has billing or a checkout in progress. Use its separate renewal controls; no access was changed.": "STUDIO_ATTACHMENT_BILLING_CONFLICT",
    "This Studio's status needs review before changing access.": "STUDIO_ATTACHMENT_REVIEW",
    "Studio access changed during this request. Refresh and try again.": "STUDIO_ATTACHMENT_CHANGED"
  },
  "organizationRenewal": {
    "Organization billing changes are not available.": "ORGANIZATION_BILLING_UNAVAILABLE"
  },
  "organizationCheckout": {
    "Stripe billing is not configured.": "ORGANIZATION_CHECKOUT_UNAVAILABLE"
  },
  "organizationAttachment": {
    "Organization not found for this owner.": "ORGANIZATION_OWNER_NOT_FOUND",
    "This Organization is not active. Its billing or access needs review.": "ORGANIZATION_ATTACHMENT_REVIEW",
    "Organization workspace linkage needs review. No access was changed.": "ORGANIZATION_LINKAGE_REVIEW",
    "Organization ownership needs review. No access was changed.": "ORGANIZATION_OWNERSHIP_REVIEW"
  }
};

function ownValue(
  record: Readonly<Record<string, string>>,
  key: string
): string | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

export function localizeBusinessApiError(
  error: unknown,
  t: TFunction,
  context: BusinessErrorContext = "general"
): string {
  const payload =
    typeof error === "object" && error !== null
      ? error as Record<string, unknown>
      : {};

  const code =
    typeof payload.code === "string" &&
    /^[A-Z][A-Z0-9_]{0,100}$/.test(payload.code)
      ? payload.code
      : undefined;

  const message =
    typeof error === "string"
      ? error
      : typeof payload.error === "string"
        ? payload.error
        : typeof payload.message === "string"
          ? payload.message
          : "";

  const candidates: string[] = [];

  const scopedMessages = operationLegacyMessageKeys[context];
  const workspaceOperation = scopedMessages !== undefined;

  const legacyCode = !code
    ? (
        (scopedMessages
          ? ownValue(scopedMessages, message.trim())
          : undefined)
        ?? ownValue(legacyMessageKeys, message.trim())
      )
    : undefined;

  const resolvedCode = code ?? legacyCode;

  if (resolvedCode) {
    const wrongWorkspace =
      (context.startsWith("studio") &&
        resolvedCode.startsWith("ORGANIZATION_")) ||
      (context.startsWith("organization") &&
        resolvedCode.startsWith("STUDIO_"));

    const ambiguousWorkspaceError =
      workspaceOperation && resolvedCode === "SERVER_ERROR";

    if (!wrongWorkspace && !ambiguousWorkspaceError) {
      candidates.push(
        `businessApiErrors.operations.${context}.${resolvedCode}`,
        `businessApiErrors.codes.${resolvedCode}`
      );
    }
  }

  candidates.push(
    `businessApiErrors.fallbacks.${context}`,
    "businessApiErrors.fallbacks.general"
  );

  for (const key of candidates) {
    const translated = t(key, { defaultValue: "" });

    if (
      typeof translated === "string" &&
      translated.trim() &&
      translated !== key
    ) {
      return translated;
    }
  }

  return t("common.error");
}
