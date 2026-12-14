import type { CheckoutLookupKey } from "@shared/planFeatures";
import { isIosNativeShell } from "@/lib/platform";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import {
  purchaseProduct as iosPurchase,
  isStoreKitAvailable,
} from "@/lib/storekit";

export const IOS_BLOCK_ERROR = "IOS_APP_EXTERNAL_PAYMENTS_BLOCKED";
export const SUBSCRIPTION_ALREADY_ACTIVE = "SUBSCRIPTION_ALREADY_ACTIVE";

const pendingCheckoutPlans = new Set<string>();

export interface CheckoutOptions {
  customerEmail?: string;
  context?: string;
}

function getRewardfulReferral(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const rw = (window as any).rewardful;
    if (typeof rw !== "function") return null;
    let referralId: string | null = null;
    rw("referral", (r: string | null) => {
      referralId = r || null;
    });
    return referralId || null;
  } catch {
    return null;
  }
}

function getCurrentUser() {
  try {
    const raw =
      localStorage.getItem("mpm_current_user") || localStorage.getItem("user");

    if (!raw) return null;

    return JSON.parse(raw);
  } catch (err) {
    console.error("[Checkout] Failed to parse user from localStorage", err);
    return null;
  }
}

export async function startCheckout(
  priceLookupKey: CheckoutLookupKey,
  opts?: CheckoutOptions,
) {
  if (pendingCheckoutPlans.has(priceLookupKey)) {
    const pendingError = new Error("Checkout is already being started.");
    (pendingError as any).code = "CHECKOUT_ALREADY_PENDING";
    throw pendingError;
  }
  pendingCheckoutPlans.add(priceLookupKey);
  // iOS native shell handling
  if (isIosNativeShell()) {
    try {
      const storeKitAvailable = await isStoreKitAvailable();

      if (storeKitAvailable) {
        const result = await iosPurchase(priceLookupKey);

        if (!result.success) {
          throw new Error(result.error || "Purchase failed");
        }

        return { success: true, method: "storekit" };
      }
    } catch (storeKitError: any) {
      console.error("[Checkout] StoreKit error:", storeKitError);

      throw new Error(
        storeKitError?.message ||
          "In-app purchase temporarily unavailable. Please try again.",
      );
    }

    const error = new Error(
      "Stripe checkout is unavailable inside the iOS app.",
    );
    (error as any).code = IOS_BLOCK_ERROR;
    throw error;
  }

  try {
    const user = getCurrentUser();

    if (!user?.id) {
      throw new Error("Please log in to checkout");
    }

    const rewardfulReferralId = getRewardfulReferral();

    // Pick up any discount promo code stored by the Promotion Engine redemption flow
    const pendingStripePromoCodeId = sessionStorage.getItem("pendingStripePromoCodeId") || undefined;
    if (pendingStripePromoCodeId) {
      sessionStorage.removeItem("pendingStripePromoCodeId");
      console.log("[Checkout] Promo code pre-applied from Promotion Engine:", pendingStripePromoCodeId);
    }

    const checkoutBody: Record<string, unknown> = {
      priceLookupKey,
      context: opts?.context || "unknown",
    };

    if (rewardfulReferralId) {
      checkoutBody.rewardfulReferralId = rewardfulReferralId;
      console.log("[Checkout] Rewardful referral captured:", rewardfulReferralId);
    }

    if (pendingStripePromoCodeId) {
      checkoutBody.stripePromoCodeId = pendingStripePromoCodeId;
    }

    const response = await fetch(apiUrl("/api/stripe/checkout"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify(checkoutBody),
    });

    const data = await response.json();

    if (!response.ok) {
      const checkoutError = new Error(data?.error || "Checkout failed");
      (checkoutError as any).code = data?.code;
      (checkoutError as any).billingPath = data?.billingPath;
      (checkoutError as any).canChangePlan = data?.canChangePlan === true;
      throw checkoutError;
    }

    if (!data?.url) {
      throw new Error("Checkout session did not return a URL");
    }

    const checkoutUrl = data.url;

    // handle iframe vs top window safely
    if (window.self !== window.top) {
      window.open(checkoutUrl, "_blank", "noopener,noreferrer");
    } else {
      window.location.assign(checkoutUrl);
    }
  } catch (error) {
    console.error("[Checkout Error]", error);
    throw error;
  } finally {
    pendingCheckoutPlans.delete(priceLookupKey);
  }
}

import i18n from "@/i18n";

function isSpanishLocale(): boolean {
  try {
    const lang =
      i18n?.resolvedLanguage ||
      i18n?.language ||
      (typeof document !== "undefined" ? document.documentElement.lang : "") ||
      (typeof navigator !== "undefined" ? navigator.language : "") ||
      "en";
    return lang.toLowerCase().startsWith("es");
  } catch {
    return false;
  }
}

function localizedPlanChangeError(code: string | undefined, fallback: string | undefined, es: boolean): string {
  switch (code) {
    case "BILLING_UPGRADE_PAYMENT_FAILED":
      return es
        ? "No se pudo completar el pago de la actualización. Tu suscripción y acceso actuales permanecen sin cambios."
        : "The upgrade payment could not be completed. Your current subscription and access remain unchanged.";
    case "BILLING_UPGRADE_AUTHENTICATION_REQUIRED":
      return es
        ? "Tu banco requiere autenticación adicional antes de completar esta actualización. Tu plan actual sigue activo."
        : "Your bank requires additional payment authentication before this upgrade can be completed. Your current plan remains active.";
    case "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED":
      return es
        ? "Los créditos por cambio a un plan menor solo están disponibles después de que se haya pagado el período de facturación actual."
        : "Downgrade credits are only available after the current billing period has been paid.";
    case "BILLING_DUPLICATE_CREDIT_BLOCKED":
      return es
        ? "Ya se aplicó un crédito por cambio a un plan menor en este período de facturación."
        : "A downgrade credit has already been issued for this billing period.";
    case "BILLING_CREDIT_EXCEEDS_PAID_VALUE":
      return es
        ? "El crédito propuesto excede el monto pagado verificado para este período de facturación."
        : "The proposed downgrade credit exceeds the verified paid value for the current billing period.";
    case "BILLING_QUOTE_CHANGED":
      return es
        ? "El monto prorrateado cambió desde tu vista previa. Revisa una nueva vista previa antes de confirmar."
        : "The prorated amount changed since your preview. Review a fresh preview before confirming.";
    case "BILLING_PREVIEW_INCOMPLETE":
      return es
        ? "La vista previa de facturación de Stripe está incompleta. Se requiere revisión de facturación."
        : "Stripe billing preview evidence was incomplete. Billing review is required.";
    case "BILLING_UPGRADE_PAYMENT_UNVERIFIED":
      return es
        ? "No se pudo verificar el pago de la actualización. Tu acceso actual permanece sin cambios."
        : "Upgrade payment could not be verified. Your current access remains unchanged.";
    case "BILLING_ENTITLEMENT_SYNC_PENDING":
      return es
        ? "Tu cambio de plan fue registrado, pero la sincronización de tu membresía necesita verificación. No vuelvas a pagar."
        : "Your plan change was recorded, but membership access synchronization needs verification. Do not pay again.";
    case "BILLING_RENEWAL_CHANGED":
    case "BILLING_PREVIEW_STALE":
    case "BILLING_PLAN_CHANGE_EXPIRED":
      return es
        ? "La vista previa del cambio de plan venció o tu suscripción se renovó. Revisa una nueva vista previa antes de confirmar."
        : "This plan-change preview expired or your subscription renewed. Review a fresh preview before confirming.";
    case "BILLING_PLAN_CHANGE_PENDING":
      return es
        ? "Otro cambio de plan necesita verificación antes de continuar. No realices otro pago."
        : "Another plan change needs verification before continuing. Do not pay again.";
    default:
      return (
        fallback ||
        (es
          ? "Los cambios de plan requieren revisión de facturación. No realices otro pago."
          : "Plan changes require billing review. Do not pay again.")
      );
  }
}

/** Explicit consent changes the existing contract; it never falls back to a new Checkout. */
export async function changePersonalSubscriptionPlan(sku: CheckoutLookupKey): Promise<boolean> {
  const es = isSpanishLocale();
  if (isIosNativeShell()) {
    throw new Error(
      es
        ? "Administra las suscripciones del App Store a través de Apple."
        : "Manage App Store subscriptions through Apple.",
    );
  }
  const locale = es ? "es-US" : "en-US";
  const send = async (path: string, body: object) => {
    const response = await fetch(apiUrl(`/api/stripe/plan-change/${path}`), {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(localizedPlanChangeError(data?.code, data?.error, es));
    }
    return data;
  };
  const preview = await send("preview", { sku });
  const fmt = (cents: number) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: preview.currency || "usd" }).format(cents / 100);
  const monthly = fmt(preview.monthlyAmount);
  const renewal = new Date(preview.nextRenewalAt * 1000).toLocaleDateString(locale);
  const disclosureText = es && preview.disclosureEs ? preview.disclosureEs : preview.disclosure;

  const summaryLines: string[] = [];
  if (preview.changeType === "upgrade") {
    summaryLines.push(
      es
        ? `¿Actualizar tu suscripción existente a ${monthly}/mes?`
        : `Upgrade your existing subscription to ${monthly}/month?`,
    );
    summaryLines.push(
      es
        ? `Cargo prorrateado inmediato hoy: ${fmt(preview.amountDueNow ?? 0)}`
        : `Immediate prorated charge today: ${fmt(preview.amountDueNow ?? 0)}`,
    );
  } else if (preview.changeType === "downgrade") {
    summaryLines.push(
      es
        ? `¿Cambiar tu suscripción existente a ${monthly}/mes?`
        : `Change your existing subscription to ${monthly}/month?`,
    );
    summaryLines.push(
      es
        ? `Crédito aplicado a tu próxima factura: ${fmt(preview.creditToNextInvoice ?? 0)} (sin cobro hoy)`
        : `Credit toward your next invoice: ${fmt(preview.creditToNextInvoice ?? 0)} ($0 due today)`,
    );
  } else {
    summaryLines.push(
      es
        ? `¿Cambiar tu suscripción existente a ${monthly}/mes?`
        : `Change your existing subscription to ${monthly}/month?`,
    );
  }

  const promptMessage = es
    ? `${summaryLines.join("\n")}\n\n${disclosureText}\n\nPróxima renovación: ${renewal}. No se creará una suscripción nueva.`
    : `${summaryLines.join("\n")}\n\n${disclosureText}\n\nNext renewal: ${renewal}. No new subscription will be created.`;

  if (!window.confirm(promptMessage)) {
    return false;
  }
  await send("confirm", { operationId: preview.operationId, acceptedDisclosure: true });
  return true;
}

export interface AuthoritativeBillingSummary {
  personal: {
    purchasedPlanKey: string | null;
    billingState: "active" | "ending" | "expired" | "free" | "needs_review" | "unverified";
    paidThrough: string | null;
    cancelAtPeriodEnd: boolean;
    canChangePlan: boolean;
    canCancelAtPeriodEnd: boolean;
  };
  studio: {
    purchasedPlanKey: string | null;
    studioId: string | null;
    billingState: "active" | "ending" | "expired" | "none" | "needs_review";
    paidThrough: string | null;
    includesFullPersonalAccess: boolean;
  };
  organization: {
    purchasedPlanKey: string | null;
    businessId: string | null;
    billingState: "active" | "ending" | "expired" | "none" | "needs_review";
    paidThrough: string | null;
    includesFullPersonalAccess: boolean;
  };
  effectiveAccess: {
    planLookupKey: string | null;
    accessSource: "personal" | "studio" | "organization" | "pilot" | "sponsored" | "free" | "unverified";
  };
}

export async function fetchAuthoritativeBillingSummary(): Promise<AuthoritativeBillingSummary | null> {
  try {
    const response = await fetch(apiUrl("/api/stripe/billing-summary"), {
      method: "GET",
      credentials: "include",
      headers: { ...getAuthHeaders() },
    });
    if (!response.ok) return null;
    return (await response.json()) as AuthoritativeBillingSummary;
  } catch {
    return null;
  }
}

/**
 * Cancels a Personal/Family Stripe subscription at period end without deleting the account
 * or historical data. Preserves paid access through the current paid billing period.
 */
export async function cancelPersonalSubscriptionAtPeriodEndClient(): Promise<{
  canceledAtPeriodEnd: boolean;
  accessThroughAt?: number;
}> {
  const es = isSpanishLocale();
  if (isIosNativeShell()) {
    throw new Error(
      es
        ? "Administra o cancela las suscripciones del App Store a través de Apple."
        : "Manage or cancel App Store subscriptions through Apple.",
    );
  }
  const confirmMsg = es
    ? "¿Cancelar las renovaciones futuras de tu suscripción personal? Mantendrás tu acceso pagado hasta el final del período actual, y tu cuenta y datos guardados permanecerán intactos."
    : "Stop future renewal charges on your personal subscription? You will keep paid access through the end of your current billing period, and your account and saved data will remain intact.";
  if (!window.confirm(confirmMsg)) {
    return { canceledAtPeriodEnd: false };
  }
  const response = await fetch(apiUrl("/api/stripe/plan-change/cancel"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ acceptedCancellation: true }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(localizedPlanChangeError(data?.code, data?.error, es));
  }
  return {
    canceledAtPeriodEnd: Boolean(data?.canceledAtPeriodEnd),
    accessThroughAt: data?.accessThroughAt,
  };
}

export async function openCustomerPortal(
  _customerId: string,
  returnUrl?: string,
) {
  if (isIosNativeShell()) {
    const error = new Error(
      "Customer portal is unavailable inside the iOS app.",
    );
    (error as any).code = IOS_BLOCK_ERROR;
    throw error;
  }

  try {
    const response = await fetch(apiUrl("/api/stripe/create-portal-session"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify({
        returnUrl: returnUrl || window.location.href,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data?.error || "Portal failed");
    }

    if (!data?.url) {
      throw new Error("Portal session did not return a URL");
    }

    const portalUrl = data.url;

    if (window.self !== window.top) {
      window.open(portalUrl, "_blank", "noopener,noreferrer");
    } else {
      window.location.assign(portalUrl);
    }
  } catch (error) {
    console.error("[Portal Error]", error);
    throw error;
  }
}
