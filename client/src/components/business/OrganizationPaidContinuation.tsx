import { useState, useRef, useLayoutEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { getAuthHeaders } from "@/lib/auth";
import { navigateOrganizationCheckout } from "@/lib/organizationCheckoutNavigation";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import type { OrganizationPriceQuote } from "../../../../server/services/organizationCheckoutConsent";

type ContinuationError =
  | {
      kind: "translation";
      key:
        | "organizationPaidContinuation.quoteUnavailable"
        | "organizationPaidContinuation.invalidCheckout"
        | "organizationPaidContinuation.invalidRecovery"
        | "businessApiErrors.fallbacks.billing";
    }
  | {
      kind: "api";
      payload: unknown;
    };

function isVerifiedOrganizationQuote(
  value: unknown
): value is OrganizationPriceQuote {
  if (!value || typeof value !== "object") return false;

  const quote = value as Partial<OrganizationPriceQuote>;

  return (
    typeof quote.priceId === "string" &&
    /^price_[A-Za-z0-9]+$/.test(quote.priceId) &&
    Number.isInteger(quote.unitAmount) &&
    quote.unitAmount === 4499 &&
    quote.currency === "usd" &&
    quote.interval === "month" &&
    quote.intervalCount === 1 &&
    quote.termsVersion === "organization-monthly-v1"
  );
}

function verifiedStripeCheckoutUrl(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith("https://checkout.stripe.com/") ||
    /[\s\\\x00-\x1f\x7f]/.test(value)
  ) return null;

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.hostname !== "checkout.stripe.com" ||
      url.port !== "" ||
      url.username !== "" ||
      url.password !== "" ||
      url.pathname === "/"
    ) return null;

    return url.href;
  } catch {
    return null;
  }
}

function verifiedBillingRecoveryUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const match = value.match(
    /^\/business-dashboard\?checkout=success&session_id=(cs_(?:test|live)_[A-Za-z0-9]+)$/
  );

  if (!match || match[0] !== value) return null;

  return value;
}

export default function OrganizationPaidContinuation({
  businessId,
}: {
  businessId: string;
}) {
  const { user, loading } = useAuth();

  if (loading || !user?.id || !businessId) return null;

  return (
    <OrganizationSubscriptionReview
      key={JSON.stringify([user.id, businessId])}
      businessId={businessId}
    />
  );
}

function OrganizationSubscriptionReview({
  businessId,
}: {
  businessId: string;
}) {
  const { t, i18n } = useTranslation();
  const displayLocale = (i18n.resolvedLanguage || i18n.language || "en")
    .toLowerCase().startsWith("es") ? "es-US" : "en-US";

  const [quote, setQuote] = useState<OrganizationPriceQuote | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [continuingChoice, setContinuingChoice] = useState<"mpm_premium" | "mpm_basic" | "free">(() => {
    try {
      const saved = sessionStorage.getItem(`mpm.orgContinuationChoice.${businessId}`);
      if (saved === "mpm_basic" || saved === "free" || saved === "mpm_premium") return saved;
    } catch {
      // Ignore storage errors
    }
    return "mpm_premium";
  });
  const selectContinuingChoice = (choice: "mpm_premium" | "mpm_basic" | "free") => {
    setContinuingChoice(choice);
    try {
      sessionStorage.setItem(`mpm.orgContinuationChoice.${businessId}`, choice);
    } catch {
      // Ignore storage errors
    }
  };
  const [error, setError] = useState<ContinuationError | null>(null);
  const errorMessage = error
    ? error.kind === "translation"
      ? t(error.key)
      : localizeBusinessApiError(error.payload, t, "billing")
    : "";
  const [busy, setBusy] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, []);

  function beginRequest() {
    if (!mountedRef.current || requestRef.current) return null;

    const controller = new AbortController();

    requestRef.current = controller;
    setBusy(true);
    setError(null);

    return controller;
  }

  function isCurrent(controller: AbortController) {
    return (
      mountedRef.current &&
      requestRef.current === controller &&
      !controller.signal.aborted
    );
  }

  function finishRequest(controller: AbortController) {
    if (!isCurrent(controller)) return;

    requestRef.current = null;
    setBusy(false);
  }

  async function review() {
    const controller = beginRequest();

    if (!controller) return;

    setAccepted(false);
    setQuote(null);

    try {
      const response = await fetch(
        `/api/stripe/checkout/business/quote?businessId=${encodeURIComponent(businessId)}`,
        {
          credentials: "include",
          headers: getAuthHeaders(),
          cache: "no-store",
          signal: controller.signal,
        }
      );

      const data = await response.json();

      if (!isCurrent(controller)) return;

      if (!response.ok) {
        setError({ kind: "api", payload: data });
        return;
      }

      if (!isVerifiedOrganizationQuote(data)) {
        setError({
          kind: "translation",
          key: "organizationPaidContinuation.quoteUnavailable",
        });
        return;
      }

      setQuote(data);

    } catch {
      if (isCurrent(controller)) {
        setError({
          kind: "translation",
          key: "organizationPaidContinuation.quoteUnavailable",
        });
      }
    } finally {
      finishRequest(controller);
    }
  }

  async function checkout() {
    if (
      busy ||
      !accepted ||
      !isVerifiedOrganizationQuote(quote)
    ) return;

    const controller = beginRequest();

    if (!controller) return;

    let navigating = false;

    try {
      const response = await fetch("/api/stripe/checkout/business", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        signal: controller.signal,
        body: JSON.stringify({
          businessId,
          seats: 1,
          billingConsent: {
            accepted: true,
            priceId: quote.priceId,
            termsVersion: quote.termsVersion,
          },
        }),
      });

      const data = await response.json();

      if (!isCurrent(controller)) return;

      if (!response.ok) {
        if (data?.recoveryUrl !== undefined) {
          const recoveryUrl =
            response.status === 409 &&
            data.code === "BILLING_VERIFICATION_PENDING"
              ? verifiedBillingRecoveryUrl(data.recoveryUrl)
              : null;

          if (!recoveryUrl) {
            setAccepted(false);
            setError({
              kind: "translation",
              key: "organizationPaidContinuation.invalidRecovery",
            });
            return;
          }

          navigateOrganizationCheckout(recoveryUrl);
          navigating = true;
          return;
        }

        setAccepted(false);

        if (response.status >= 500) {
          setError({
            kind: "translation",
            key: "businessApiErrors.fallbacks.billing",
          });
        } else {
          setError({ kind: "api", payload: data });
        }

        return;
      }

      const checkoutUrl = verifiedStripeCheckoutUrl(data?.url);

      if (!checkoutUrl) {
        setAccepted(false);
        setError({
          kind: "translation",
          key: "organizationPaidContinuation.invalidCheckout",
        });
        return;
      }

      navigateOrganizationCheckout(checkoutUrl);
      navigating = true;

    } catch {
      if (isCurrent(controller)) {
        setAccepted(false);
        setError({
          kind: "translation",
          key: "businessApiErrors.fallbacks.billing",
        });
      }
    } finally {
      if (!navigating) {
        finishRequest(controller);
      }
    }
  }

  const price = quote ? new Intl.NumberFormat(displayLocale, {
    style: "currency", currency: quote.currency.toUpperCase(),
  }).format(quote.unitAmount / 100) : "";
  return (
    <section
      aria-label={t("organizationPaidContinuation.title")}
      className="space-y-4 rounded-xl border border-orange-500/30 p-4 text-left"
    >
      <h3 className="text-lg font-bold text-white">
        {t("organizationPaidContinuation.title")}
      </h3>

      <p className="text-sm leading-relaxed text-white/85">
        {t("organizationPaidContinuation.description")}
      </p>

      {!quote ? (
        <button
          type="button"
          disabled={busy}
          onClick={review}
          className="w-full rounded-xl bg-orange-600 p-3 font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? t("organizationPaidContinuation.reviewing")
            : t("organizationPaidContinuation.reviewPrice")}
        </button>
      ) : (
        <>
          <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-4">
            <p className="text-xl font-bold text-orange-200 break-words">
              {t("organizationPaidContinuation.monthlyPrice", { price })}
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="font-semibold text-white">
              {t("organizationPaidContinuation.includedTitle")}
            </h4>

            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-white/85">
              <li>{t("organizationPaidContinuation.ownerAccess")}</li>
              <li>{t("organizationPaidContinuation.studioAccess")}</li>
              <li>{t("organizationPaidContinuation.organizationManagement")}</li>
              <li>{t("organizationPaidContinuation.partnerAccess")}</li>
              <li>{t("organizationPaidContinuation.foundingPartner")}</li>
              <li>{t("organizationPaidContinuation.noDuplicateSubscription")}</li>
            </ul>

            <p className="text-sm leading-relaxed text-white/80">
              {t("organizationPaidContinuation.teamAccess")}
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-white/20 bg-white/5 p-4">
            <h4 className="font-semibold text-white">
              {t("organizationPaidContinuation.billingTitle")}
            </h4>

            <p className="text-sm leading-relaxed text-white/85">
              {t("organizationPaidContinuation.billingDescription")}
            </p>

            <p className="text-sm leading-relaxed text-white/85">
              {t("organizationPaidContinuation.renewal")}
            </p>

            <p className="text-sm leading-relaxed text-white/85">
              {t("organizationPaidContinuation.noAutomaticConversion")}
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-white/20 bg-white/5 p-4" data-testid="enrollment-continuing-membership">
            <h4 className="font-semibold text-white">
              {t("organizationAccess.enrollmentContinuationTitle")}
            </h4>
            <p className="text-xs leading-relaxed text-white/80">
              {t("organizationAccess.enrollmentContinuationBody")}
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { key: "mpm_premium", label: t("organizationAccess.planPro"), price: t("organizationAccess.planProPrice"), rec: true },
                  { key: "mpm_basic", label: t("organizationAccess.planEssential"), price: t("organizationAccess.planEssentialPrice"), rec: false },
                  { key: "free", label: t("organizationAccess.planFree"), price: t("organizationAccess.planFreePrice"), rec: false },
                ] as const
              ).map((opt) => {
                const selected = continuingChoice === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => selectContinuingChoice(opt.key)}
                    data-testid={`enrollment-continuation-${opt.key}`}
                    aria-pressed={selected}
                    className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                      selected
                        ? "bg-orange-600 text-white border border-orange-400"
                        : "bg-black/60 text-white/90 border border-white/25 hover:bg-white/15"
                    }`}
                  >
                    {opt.label} · {opt.price}
                    {opt.rec ? ` (${t("organizationAccess.planRecommended")})` : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-white/20 p-3 text-sm leading-relaxed text-white/90">
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy}
              onChange={e => setAccepted(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-orange-500"
            />
            <span>
              {t("organizationPaidContinuation.consent")}
            </span>
          </label>

          <button
            type="button"
            disabled={!accepted || busy}
            onClick={checkout}
            className="w-full rounded-xl bg-orange-600 p-3 font-semibold text-white disabled:opacity-50"
          >
            {busy
              ? t("organizationPaidContinuation.openingCheckout")
              : t("organizationPaidContinuation.continueCheckout")}
          </button>
        </>
      )}

      {errorMessage && (
        <p role="alert" className="text-sm leading-relaxed text-red-200 break-words">
          {errorMessage}
        </p>
      )}

      <p className="text-sm leading-relaxed text-white/80">
        {t("organizationPaidContinuation.declineContinuation")}
      </p>
    </section>
  );
}
