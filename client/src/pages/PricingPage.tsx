import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useLocation } from "wouter";
import PlannedFeaturesNotice from "@/components/coming-soon/PlannedFeaturesNotice";
import { useOrgBranding } from "@/hooks/useOrgBranding";
import { useOrgFlag } from "@/contexts/OrgContext";
import { motion } from "framer-motion";
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { localizePricingText } from "@/i18n/pricingDisplay";
import { apiUrl } from "@/lib/resolveApiBase";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Check,
  ArrowLeft,
  CreditCard,
  Apple,
  RefreshCw,
  ExternalLink,
  Loader2,
} from "lucide-react";
import AffiliateOnPricing from "@/components/AffiliateOnPricing";
import { PLAN_SKUS, getPlansByGroup } from "@/data/planSkus";
import {
  getDisplayFeaturesForTier,
  IOS_DISPLAY_FEATURES,
} from "@shared/planFeatures";
import {
  startCheckout,
  changePersonalSubscriptionPlan,
  cancelPersonalSubscriptionAtPeriodEndClient,
  fetchAuthoritativeBillingSummary,
  type AuthoritativeBillingSummary,
  IOS_BLOCK_ERROR,
  SUBSCRIPTION_ALREADY_ACTIVE,
} from "@/lib/checkout";
import { getAuthHeaders } from "@/lib/auth";
import {
  isIosNativeShell,
  IOS_PAYMENT_MESSAGE,
  openAppleSubscriptions,
} from "@/lib/platform";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { restorePurchases, purchaseProduct } from "@/lib/storekit";
import { IOS_PRODUCTS, type IosProduct } from "@/lib/iosProducts";
import type { LookupKey } from "@/data/planSkus";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { syncPurchaseRequiredFlag } from "@/lib/purchaseRequired";

export default function PricingPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user, refreshUser } = useAuth();
  const { supportEmail, supportUrl } = useOrgBranding();
  const showMarketplace = useOrgFlag("partnerMarketplace");

  const consumerPlans = getPlansByGroup("consumer");
  const familyPlans = getPlansByGroup("family");
  const proPlans = getPlansByGroup("pro");

  const [purchasingProduct, setPurchasingProduct] = useState<string | null>(
    null,
  );
  const [restoringPurchases, setRestoringPurchases] = useState(false);
  const [billingSummary, setBillingSummary] = useState<AuthoritativeBillingSummary | null>(null);
  const [cancelingPersonal, setCancelingPersonal] = useState(false);
  const [submittingPlanSku, setSubmittingPlanSku] = useState<string | null>(null);
  const [canceledAccessThrough, setCanceledAccessThrough] = useState<string | null>(null);
  const billingRequestSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const { i18n } = useTranslation();
  const isEs = (i18n.resolvedLanguage || i18n.language || "").toLowerCase().startsWith("es");
  const pricingText = (value: string | undefined) => localizePricingText(value, isEs);
  const billingActionInFlight = cancelingPersonal || submittingPlanSku !== null;

  useEffect(() => {
    // Immediately clear previous account's billing & cancellation state on any account switch
    // and invalidate any in-flight asynchronous responses belonging to a prior account.
    billingRequestSeqRef.current += 1;
    const requestSeq = billingRequestSeqRef.current;
    const requestUserId = user?.id ?? null;
    setBillingSummary(null);
    setCanceledAccessThrough(null);
    setCancelingPersonal(false);
    setSubmittingPlanSku(null);

    if (!requestUserId || requestUserId.startsWith("guest-") || isIosNativeShell()) {
      return;
    }
    fetchAuthoritativeBillingSummary().then((summary) => {
      if (
        billingRequestSeqRef.current === requestSeq &&
        activeUserIdRef.current === requestUserId
      ) {
        setBillingSummary(summary);
      }
    });
  }, [user?.id]);

  async function handleCancelPersonalSubscription() {
    if (billingActionInFlight) return;
    const requestUserId = user?.id ?? null;
    const requestSeq = billingRequestSeqRef.current;
    setCancelingPersonal(true);
    try {
      const result = await cancelPersonalSubscriptionAtPeriodEndClient();
      if (
        activeUserIdRef.current !== requestUserId ||
        billingRequestSeqRef.current !== requestSeq
      ) {
        return;
      }
      if (result.canceledAtPeriodEnd) {
        const expIso = result.accessThroughAt
          ? new Date(result.accessThroughAt * 1000).toISOString()
          : null;
        setCanceledAccessThrough(expIso);
        const formatted = result.accessThroughAt
          ? new Date(result.accessThroughAt * 1000).toLocaleDateString(isEs ? "es-US" : "en-US", {
              year: "numeric",
              month: "long",
              day: "numeric",
            })
          : null;
        toast({
          title: isEs ? "Cancelación programada" : "Cancellation scheduled",
          description: formatted
            ? isEs
              ? `Mantendrás tu acceso pagado hasta el ${formatted}. Después pasarás al plan Gratis sin perder tu cuenta ni tus datos.`
              : `You will keep paid access through ${formatted}, then transition to Free without deleting your account or saved data.`
            : isEs
              ? "Las renovaciones futuras se detuvieron. Tu cuenta y datos permanecen intactos."
              : "Future renewals have been stopped. Your account and saved data remain intact.",
        });
        const refreshed = await fetchAuthoritativeBillingSummary();
        if (
          refreshed &&
          activeUserIdRef.current === requestUserId &&
          billingRequestSeqRef.current === requestSeq
        ) {
          setBillingSummary(refreshed);
        }
      }
    } catch (err: any) {
      if (activeUserIdRef.current === requestUserId) {
        toast({
          title: isEs ? "No se pudo cancelar la suscripción" : "Unable to cancel subscription",
          description: err?.message || (isEs ? "Revisa la configuración de facturación." : "Please review billing settings."),
          variant: "destructive",
        });
      }
    } finally {
      if (activeUserIdRef.current === requestUserId) {
        setCancelingPersonal(false);
      }
    }
  }

  const [procareRole, setProcareRole] = useState<"trainer" | "physician">(
    () => (localStorage.getItem("procare_role") as "trainer" | "physician" | null) || "trainer"
  );

  const procareRolePlans = procareRole === "trainer"
    ? proPlans.filter((p) => p.sku.startsWith("mpm_trainer_"))
    : proPlans.filter((p) => p.sku.startsWith("mpm_physician_"));

  const planFromUrl = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search).get("plan") as LookupKey | null)
    : null;

  const requiredFromUrl = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("required") === "true"
    : false;

  useEffect(() => {
    // A normal visit (including the Hydration Center upgrade link) must not
    // inherit a stale purchase-required redirect from an earlier checkout
    // flow. Without this cleanup, the app can keep sending the user back to
    // /pricing after they leave it.
    syncPurchaseRequiredFlag(requiredFromUrl);
  }, [requiredFromUrl]);

  useEffect(() => {
    if (!planFromUrl || isIosNativeShell()) return;
    if (user && !user.id.startsWith("guest-")) {
      document.getElementById(`pricing-plan-${planFromUrl}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      sessionStorage.setItem("mpm_pending_plan", planFromUrl);
      setLocation("/welcome");
    }
  }, [planFromUrl, user?.id]);

  async function handleIosPurchase(product: IosProduct) {
    setPurchasingProduct(product.productId);
    try {
      const result = await purchaseProduct(product.internalSku);
      if (result.success) {
        toast({
          title: pricingText("Purchase Successful"),
          description:
            pricingText("Your subscription is now active. Enjoy premium features!"),
        });
        setLocation("/dashboard");
      } else if (result.error !== "Purchase cancelled") {
        toast({
          title: pricingText("Purchase Failed"),
          description: result.error || pricingText("Please try again."),
          variant: "destructive",
        });
      }
    } catch (e: any) {
      toast({
        title: pricingText("Purchase Error"),
        description: e.message || pricingText("Please try again."),
        variant: "destructive",
      });
    } finally {
      setPurchasingProduct(null);
    }
  }

  async function handleRestorePurchases() {
    setRestoringPurchases(true);
    try {
      const results = await restorePurchases();
      const successful = results.filter((r) => r.success);
      if (successful.length > 0) {
        toast({
          title: pricingText("Purchases Restored"),
          description: pricingText("Your subscription has been restored successfully."),
        });
        setLocation("/dashboard");
      } else {
        toast({
          title: pricingText("No Purchases Found"),
          description: pricingText("No previous purchases were found to restore."),
        });
      }
    } catch (e: any) {
      toast({
        title: pricingText("Restore Failed"),
        description: e.message || pricingText("Please try again."),
        variant: "destructive",
      });
    } finally {
      setRestoringPurchases(false);
    }
  }

  if (isIosNativeShell()) {
    const planKey = user?.planLookupKey || "";
    const hasIosSubscription =
      !!planKey &&
      IOS_PRODUCTS.some((product) =>
        product.planLookupKeys.some((sku) => sku === planKey),
      );

    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen bg-gradient-to-br from-black/60 via-orange-900 to-black/80 pb-safe-nav"
      >
        <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/10 backdrop-blur-none border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 py-3 flex items-center gap-3">
            <Button
              onClick={() =>
                user ? setLocation("/dashboard") : setLocation("/welcome")
              }
              className="bg-black/10 hover:bg-black/50 text-white rounded-xl border border-white/10 backdrop-blur-none flex items-center gap-1.5 px-2.5 h-9 flex-shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="text-xs font-medium"><BackNavigationLabel /></span>
            </Button>
            <h1 className="text-lg font-bold text-white">{pricingText("Subscription")}</h1>
          </div>
        </div>
        </MobileHeaderGuard>

        <div
          className="max-w-md mx-auto px-6 text-white"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 5rem)" }}
        >
          <PlannedFeaturesNotice />
          {hasIosSubscription && (
            <div className="bg-lime-500/20 border border-lime-500/30 rounded-xl p-4 mb-6 text-center">
              <p className="text-lime-400 font-medium text-sm">
                {pricingText("Active Subscription")}
              </p>
              <p className="text-white text-lg font-bold mt-1">
                {planKey
                  .replace(/_/g, " ")
                  .replace("mpm ", "")
                  .replace(" monthly", "")}
              </p>
            </div>
          )}

          <div className="space-y-4 mb-6">
            <h2 className="text-xl font-bold text-center mb-4">
              {pricingText("Choose Your Plan")}
            </h2>

            <div
              className={`bg-black/40 backdrop-blur-lg border rounded-xl p-5 ${
                !planKey || planKey === "mpm_free"
                  ? "border-lime-400/50 ring-1 ring-lime-400/30"
                  : "border-white/15"
              }`}
            >
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-white font-bold text-lg">{isEs ? "Gratis" : "Free"}</h3>
                  <p className="text-white/80 text-sm">{isEs ? "$0/mes" : "$0/mo"}</p>
                </div>
                {(!planKey || planKey === "mpm_free") && (
                  <Badge className="bg-lime-500/80 text-white text-xs">
                    {pricingText("Current")}
                  </Badge>
                )}
              </div>
              <ul className="text-white/80 text-xs space-y-1.5 mb-4">
                {getDisplayFeaturesForTier("free").map((label, fi) => (
                  <li key={fi} className="flex items-center gap-1.5">
                    <Check className="w-3 h-3 text-lime-400" />
                    {pricingText(label)}
                  </li>
                ))}
              </ul>
              <Button
                onClick={() => setLocation("/dashboard")}
                disabled={!planKey || planKey === "mpm_free"}
                className={`w-full ${
                  !planKey || planKey === "mpm_free"
                    ? "bg-lime-500/20 text-lime-300 border border-lime-500/30 cursor-not-allowed"
                    : "bg-white/10 hover:bg-white/20 text-white border border-white/20"
                }`}
              >
                {!planKey || planKey === "mpm_free"
                  ? pricingText("Current Plan")
                  : pricingText("Start Free")}
              </Button>
            </div>

            {IOS_PRODUCTS.map((product) => {
              const displayPrice = `$${product.price.toFixed(2)}/${isEs ? "mes" : "mo"}`;
              const isPurchasing = purchasingProduct === product.productId;
              const isPremium = product.internalSku === "mpm_premium";
              const isCurrentPlan = product.planLookupKeys.some(
                (sku) => sku === planKey,
              );

              return (
                <div
                  key={product.productId}
                  className={`bg-black/40 backdrop-blur-lg border rounded-xl p-5 ${
                    isPremium
                      ? "border-orange-400/50 ring-1 ring-orange-400/30"
                      : "border-white/15"
                  }`}
                >
                  <div className="flex justify-between items-start mb-3">
                    <div>
                      <h3 className="text-white font-bold text-lg">
                        {pricingText(product.label)}
                      </h3>
                      <p className="text-white/80 text-sm">{displayPrice}</p>
                    </div>
                    {isCurrentPlan ? (
                      <Badge className="bg-lime-500/80 text-white text-xs">
                        {pricingText("Current")}
                      </Badge>
                    ) : isPremium ? (
                      <Badge className="bg-orange-500/80 text-white text-xs">
                        {pricingText("Most Popular")}
                      </Badge>
                    ) : null}
                  </div>

                  <ul className="text-white/80 text-xs space-y-1.5 mb-4">
                    {(
                      IOS_DISPLAY_FEATURES[
                        product.internalSku === "mpm_basic"
                          ? "basic"
                          : product.internalSku === "mpm_premium"
                            ? "premium"
                            : "ultimate"
                      ] || []
                    ).map((label, fi) => (
                      <li key={fi} className="flex items-center gap-1.5">
                        <Check className="w-3 h-3 text-lime-400" />
                        {pricingText(label)}
                      </li>
                    ))}
                  </ul>

                  <Button
                    onClick={() => handleIosPurchase(product)}
                    disabled={isCurrentPlan || isPurchasing}
                    className={`w-full ${
                      isCurrentPlan
                        ? "bg-lime-500/20 text-lime-300 border border-lime-500/30 cursor-not-allowed"
                        : isPremium
                          ? "bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-semibold"
                          : "bg-white/10 hover:bg-white/20 text-white border border-white/20"
                    }`}
                  >
                    {isPurchasing ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        {pricingText("Processing...")}
                      </>
                    ) : isCurrentPlan ? (
                      "Current Plan"
                    ) : (
                      <>
                        <Apple className="w-4 h-4 mr-2" />
                        {pricingText("Subscribe with Apple")}
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>

          <div className="bg-black/40 backdrop-blur-lg border border-white/15 rounded-2xl p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto bg-white/10 rounded-full flex items-center justify-center">
              <Apple className="w-7 h-7 text-white" />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-bold text-white">
                {pricingText("Manage Your Subscription")}
              </h2>
              <p className="text-white/80 text-sm leading-relaxed">
                {pricingText("Subscriptions are managed securely through Apple. Tap below to view, upgrade, or cancel your subscription.")}
              </p>
            </div>

            <Button
              onClick={async () => {
                try {
                  await openAppleSubscriptions();
                } catch (e) {
                  console.error(
                    "[Pricing] Failed to open manage subscriptions:",
                    e,
                  );
                  toast({
                    title: pricingText("Unable to open subscriptions"),
                    description:
                      pricingText("Please go to Settings > Apple ID > Subscriptions to manage your plan."),
                    variant: "destructive",
                  });
                }
              }}
              className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20"
            >
              <ExternalLink className="w-4 h-4 mr-2" />
              {pricingText("Open Apple Subscriptions")}
            </Button>

            <Button
              onClick={handleRestorePurchases}
              disabled={restoringPurchases}
              variant="ghost"
              className="w-full text-white/80 hover:text-white hover:bg-white/5"
            >
              {restoringPurchases ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {pricingText("Restoring...")}
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  {pricingText("Restore Purchases")}
                </>
              )}
            </Button>
          </div>

          <div className="mt-8 mb-6">
            <h2 className="text-lg font-bold text-center mb-4">
              {pricingText("More Ways to Use My Perfect Meals")}
            </h2>
            <p className="text-white/80 text-xs text-center mb-4">
              {pricingText("Need more than a solo subscription? My Perfect Meals also offers family plans and organization tools for teams and care providers.")}
            </p>
            <div className="space-y-3">
              {showMarketplace && (
              <div className="bg-black/40 backdrop-blur-lg border border-white/15 rounded-xl p-4">
                <h3 className="text-white font-bold text-base mb-1">{pricingText("ProCare Coaching")}</h3>
                <p className="text-white/80 text-xs mb-3">
                  {pricingText("Some people don't struggle with nutrition knowledge. They struggle with decisions in the moment. ProCare connects you with a real coach inside the My Perfect Meals system so you're not left guessing when real life happens.")}
                </p>
                <ul className="text-white/80 text-xs space-y-1 mb-3">
                  <li>{pricingText("• Direct messaging with your coach")}</li>
                  <li>{pricingText("• Guidance before food decisions, not after mistakes")}</li>
                  <li>{pricingText("• Adjust meals and macros when life changes")}</li>
                  <li>{pricingText("• Support when stress, travel, or cravings hit")}</li>
                </ul>
                <Button
                  onClick={() => setLocation("/procare-info")}
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20 text-sm"
                >
                  {pricingText("Learn More")}
                </Button>
              </div>
              )}
              <div className="bg-black/40 backdrop-blur-lg border border-white/15 rounded-xl p-4">
                <h3 className="text-white font-bold text-base mb-1">{pricingText("Family Plans")}</h3>
                <p className="text-white/80 text-xs mb-3">
                  {pricingText("Every household is different. My Perfect Meals Family Plans give each person their own personalized nutrition profile while keeping the whole household coordinated — from weekly meal planning to smart shopping lists built around everyone's needs.")}
                </p>
                <ul className="text-white/80 text-xs space-y-1 mb-3">
                  <li>{pricingText("• Personalized profiles for up to 4 household members")}</li>
                  <li>{pricingText("• Shared meal planning and smart shopping lists")}</li>
                  <li>{pricingText("• Individual macro tracking and dietary preferences")}</li>
                  <li>{pricingText("• Parental controls and family-friendly meal generation")}</li>
                </ul>
                <Button
                  onClick={() => setLocation("/family-info")}
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20 text-sm"
                >
                  {pricingText("Learn More")}
                </Button>
              </div>
              {showMarketplace && (
              <div className="bg-black/40 backdrop-blur-lg border border-amber-500/30 rounded-xl p-4 ring-1 ring-amber-500/20">
                <h3 className="text-amber-300 font-bold text-base mb-1">{pricingText("MPM Personal Guidance")}</h3>
                <p className="text-white/80 text-xs mb-3">
                  {pricingText("Some people don't just want guidance. They want someone experienced helping them structure the entire system. MPM Personal Guidance connects you directly with the founder of My Perfect Meals for structured, in-app coaching and ongoing adjustments.")}
                </p>
                <ul className="text-white/80 text-xs space-y-1 mb-3">
                  <li>{pricingText("• Direct async messaging with the founder")}</li>
                  <li>{pricingText("• Personalized meal board setup and calibration")}</li>
                  <li>{pricingText("• Long-term nutrition structure and accountability")}</li>
                  <li>{pricingText("• Coaching built directly into the My Perfect Meals system")}</li>
                </ul>
                <Button
                  onClick={() => setLocation("/personal-guidance-info")}
                  className="w-full h-auto min-h-10 whitespace-normal leading-snug bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-sm"
                >
                  {pricingText("See How Personal Guidance Works")}
                </Button>
              </div>
              )}
            </div>
          </div>

          <div className="pt-6 space-y-3 text-center">
            <Button
              onClick={() =>
                user ? setLocation("/dashboard") : setLocation("/welcome")
              }
              variant="ghost"
              className="text-white/80 hover:text-white"
            >
              {pricingText("Continue to App")}
            </Button>

            <p className="text-white/80 text-xs">
              Need help?{" "}
              <a
                href={supportUrl}
                className="text-lime-400 underline"
              >
                {supportEmail}
              </a>
            </p>
            <p className="text-white/80 text-xs">
              <a
                href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/80 underline hover:text-white/80"
              >
                Terms of Use (EULA)
              </a>
              {" · "}
              <button
                onClick={() => window.location.href = "/privacy-policy"}
                className="text-white/80 underline hover:text-white/80"
              >
                {pricingText("Privacy Policy")}
              </button>
            </p>
          </div>
        </div>
      </motion.div>
    );
  }

  const handleBackNavigation = () => {
    if (user) {
      setLocation("/dashboard");
    } else {
      setLocation("/welcome");
    }
  };

  const handleSelectPlan = async (sku: LookupKey) => {
    if (billingActionInFlight) return;
    if (!user || user.id.startsWith("guest-")) {
      sessionStorage.setItem("mpm_pending_plan", sku);
      setLocation("/welcome");
      return;
    }
    const requestUserId = user.id;
    const requestSeq = billingRequestSeqRef.current;
    setSubmittingPlanSku(sku);
    try {
      await startCheckout(sku, { context: "pricing_page" });
    } catch (error) {
      if (
        activeUserIdRef.current !== requestUserId ||
        billingRequestSeqRef.current !== requestSeq
      ) {
        return;
      }
      if ((error as any)?.code === IOS_BLOCK_ERROR) {
        toast({ ...IOS_PAYMENT_MESSAGE, variant: "default" });
        return;
      }
      if ((error as any)?.code === SUBSCRIPTION_ALREADY_ACTIVE) {
        if ((error as any)?.canChangePlan === true) {
          try {
            const changed = await changePersonalSubscriptionPlan(sku);
            if (
              activeUserIdRef.current !== requestUserId ||
              billingRequestSeqRef.current !== requestSeq
            ) {
              return;
            }
            if (changed) {
              toast({
                title: isEs ? "Suscripción existente actualizada" : "Existing subscription updated",
                description: isEs
                  ? "No se creó una suscripción duplicada. Tus cambios de membresía ya están verificados."
                  : "No new subscription was created. Your membership change has been verified.",
              });
              // Stay here: this page is where the plan is managed. Reload it so
              // the new plan shows.
              const [refreshed] = await Promise.all([
                fetchAuthoritativeBillingSummary(),
                refreshUser(),
              ]);
              if (
                refreshed &&
                activeUserIdRef.current === requestUserId &&
                billingRequestSeqRef.current === requestSeq
              ) {
                setBillingSummary(refreshed);
              }
            }
          } catch (changeError: any) {
            if (activeUserIdRef.current === requestUserId) {
              toast({
                title: isEs ? "El cambio de plan requiere revisión" : "Plan change needs review",
                description: changeError.message,
                variant: "destructive",
              });
            }
          }
          return;
        }
        toast({
          title: isEs ? "Suscripción ya activa" : "Subscription already active",
          description: isEs
            ? "Tu suscripción está confirmada. Tu plan y las opciones de facturación están en la página de Precios."
            : "Your payment is confirmed. Your plan and billing options are on the Pricing page.",
        });
        setLocation((error as any)?.billingPath || "/pricing");
        return;
      }
      toast({
        title: isEs ? "Error de pago" : "Checkout Error",
        description: isEs
          ? "No se pudo iniciar el proceso de pago. Inténtalo de nuevo."
          : "Failed to start checkout. Please try again.",
        variant: "destructive",
      });
    } finally {
      if (activeUserIdRef.current === requestUserId) {
        setSubmittingPlanSku(null);
      }
    }
  };

  const personalAliases: Record<string, string> = { mpm_basic_monthly: "mpm_basic", mpm_basic_plan_999: "mpm_basic", mpm_premium_monthly: "mpm_premium", mpm_premium_beta_monthly: "mpm_premium", mpm_upgrade_monthly: "mpm_premium", mpm_upgrade_beta_monthly: "mpm_premium", mpm_premium_plan_1999: "mpm_premium", mpm_ultimate_monthly: "mpm_ultimate", mpm_ultimate_plan_2999: "mpm_ultimate", mpm_family_base_monthly: "mpm_family_base", mpm_family_all_upgrade_monthly: "mpm_family_premium", mpm_family_all_premium_monthly: "mpm_family_premium", mpm_family_all_ultimate_monthly: "mpm_family_ultimate" };
  // Use authoritative billing summary when available; never infer a paid Clinical
  // personal subscription from effective platform access (e.g. Studio/Organization/pilot).
  const recordedPersonalPlan = billingSummary
    ? billingSummary.personal.purchasedPlanKey
    : user?.personalSubscriptionStatus === "active"
      ? user.personalPlanLookupKey
      : null;
  const currentPersonalPlan = recordedPersonalPlan ? (personalAliases[recordedPersonalPlan] ?? recordedPersonalPlan) : null;
  const isCurrentPersonalPlan = (sku: string) => currentPersonalPlan === sku;
  const isVerifiedFree =
    billingSummary !== null &&
    billingSummary.personal.billingState === "free" &&
    !billingSummary.studio.includesFullPersonalAccess &&
    !billingSummary.organization.includesFullPersonalAccess;
  const hasIncludedProfessionalPersonalAccess =
    Boolean(billingSummary?.studio.includesFullPersonalAccess || billingSummary?.organization.includesFullPersonalAccess) &&
    !currentPersonalPlan;
  const effectivePaidThroughIso =
    canceledAccessThrough ||
    (billingSummary?.personal.billingState === "ending" ? billingSummary.personal.paidThrough : null);
  const canSwitchPersonalToFree =
    !isIosNativeShell() &&
    Boolean(currentPersonalPlan) &&
    !effectivePaidThroughIso &&
    (billingSummary ? billingSummary.personal.canCancelAtPeriodEnd : false);
  const isCurrentStudioPlan = (sku: string) =>
    billingSummary ? billingSummary.studio.purchasedPlanKey === sku : false;
  const isCurrentOrgPlan =
    billingSummary?.organization.purchasedPlanKey === "clinical_business_monthly";

  const getButtonText = (sku: string): string => {
    const currentPlan = currentPersonalPlan;

    if (currentPlan === sku) {
      return "Current Plan";
    }

    if (!currentPlan) {
      return "Select Plan";
    }

    // Define tier hierarchy for consumer plans
    const consumerTiers: Record<string, number> = {
      mpm_basic: 1,
      mpm_premium: 2,
      mpm_ultimate: 3,
      mpm_basic_plan_999: 1,
      mpm_premium_plan_1999: 2,
      mpm_ultimate_plan_2999: 3,
      mpm_upgrade_monthly: 2,
      mpm_upgrade_beta_monthly: 2,
      mpm_basic_monthly: 1,
      mpm_premium_monthly: 2,
      mpm_premium_beta_monthly: 2, // Same tier as upgrade
      mpm_ultimate_monthly: 3,
      mpm_procare_monthly: 4,
    };

    // Define tier hierarchy for family plans
    const familyTiers: Record<string, number> = {
      mpm_family_base: 1,
      mpm_family_base_monthly: 1,
      mpm_family_premium: 2,
      mpm_family_all_upgrade_monthly: 2,
      mpm_family_all_premium_monthly: 2,
      mpm_family_ultimate: 3,
      mpm_family_all_ultimate_monthly: 3,
    };

    const currentTier = consumerTiers[currentPlan] || familyTiers[currentPlan];
    const targetTier = consumerTiers[sku] || familyTiers[sku];

    // Different plan types (consumer vs family) can't be compared
    const isConsumerPlan = (plan: string) => plan in consumerTiers;
    const isFamilyPlan = (plan: string) => plan in familyTiers;

    if (isConsumerPlan(currentPlan) && isFamilyPlan(sku)) {
      return "Switch to Family";
    }

    if (isFamilyPlan(currentPlan) && isConsumerPlan(sku)) {
      return "Switch to Individual";
    }

    // Same plan type comparison
    if (currentTier !== undefined && targetTier !== undefined) {
      if (targetTier > currentTier) {
        return "Upgrade";
      } else if (targetTier < currentTier) {
        return "Downgrade";
      }
    }

    return "Select Plan";
  };

  const freeFeatures = getDisplayFeaturesForTier("free");
  const basicFeatures = getDisplayFeaturesForTier("basic");
  const premiumFeatures = getDisplayFeaturesForTier("premium");
  const ultimateFeatures = getDisplayFeaturesForTier("ultimate");

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="min-h-screen bg-gradient-to-br from-black/60 via-orange-900 to-black/80 pb-safe-nav"
    >
      {/* Fixed Black Glass Navigation Banner */}
      <div
        className="fixed top-0 left-0 right-0 z-50 bg-black/10 backdrop-blur-none border-b border-white/10"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-4 py-3 flex items-center gap-3">
          <Button
            onClick={handleBackNavigation}
            className="bg-black/10 hover:bg-black/50 text-white rounded-xl border border-white/10 backdrop-blur-none flex items-center gap-1.5 px-2.5 h-9 flex-shrink-0"
            data-testid="button-back"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-xs font-medium"><BackNavigationLabel /></span>
          </Button>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            {pricingText("Subscription")}
          </h1>
        </div>
      </div>

      {/* Main Content */}
      <div
        className="max-w-6xl mx-auto px-4 text-white space-y-8"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
      >
        <PlannedFeaturesNotice />
        <div className="rounded-2xl border border-orange-300/20 bg-black/30 px-5 py-4 text-center shadow-lg backdrop-blur-lg">
          <p className="font-semibold text-white">
            {pricingText("Know what you want? Build it. Not sure what you want? Pick from My Perfect Menu.")}
          </p>
          <p className="mt-1 text-sm text-white/80">
            {pricingText("Both personalized meal-creation paths are included with Essential and above.")}
          </p>
        </div>

        {hasIncludedProfessionalPersonalAccess && (
          <div className="rounded-2xl border border-blue-400/35 bg-blue-950/40 px-5 py-4 text-center shadow-lg backdrop-blur-lg">
            <p className="font-semibold text-blue-200">
              {isEs
                ? "Tu suscripción pagada de Studio u Organización ya incluye acceso personal completo a la plataforma."
                : "Your paid Studio or Organization subscription already includes full personal platform access."}
            </p>
            <p className="mt-1 text-xs text-white/75">
              {isEs
                ? "No necesitas comprar una suscripción personal adicional."
                : "No separate personal subscription is required."}
            </p>
          </div>
        )}

        {/* Free Tier Card */}
        <div className="mb-2">
          <Card
            className={`relative bg-black/30 backdrop-blur-lg text-white shadow-xl ${
              isVerifiedFree
                ? "border-2 border-orange-400/60 ring-2 ring-orange-400/40"
                : "border border-white/15"
            }`}
            data-testid="plan-card-free"
          >
            {isVerifiedFree && (
              <Badge className="absolute top-3 right-3 bg-orange-600/80 text-white backdrop-blur-sm border border-white/10">
                {isEs ? "Plan Actual" : "Current Plan"}
              </Badge>
            )}
            <CardHeader className="pb-4">
              <div className="space-y-2">
                <h3 className="text-xl font-bold">{isEs ? "Gratis" : "Free"}</h3>
                <p className="text-sm text-white/80">
                  {isEs ? "Explora la aplicación a tu propio ritmo" : "Explore the app at your own pace"}
                </p>
                <p className="text-lg font-semibold">{isEs ? "$0.00 / mes" : "$0.00 / month"}</p>
              </div>
            </CardHeader>
            <Separator className="bg-white/10" />
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {freeFeatures.map((label, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-green-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white">{pricingText(label)}</span>
                  </div>
                ))}
              </div>
            </CardContent>
            <Separator className="bg-white/10" />
            <div className="p-6 space-y-3">
              {effectivePaidThroughIso ? (
                <div className="rounded-xl border border-amber-400/35 bg-amber-950/35 px-4 py-3 text-center">
                  <p className="text-sm font-semibold text-amber-200">
                    {isEs
                      ? `Cambio a Gratis programado — acceso pagado activo hasta el ${new Date(effectivePaidThroughIso).toLocaleDateString("es-US", { year: "numeric", month: "long", day: "numeric" })}`
                      : `Switch to Free scheduled — paid access active through ${new Date(effectivePaidThroughIso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`}
                  </p>
                  <p className="text-xs text-white/75 mt-1">
                    {isEs
                      ? "Tu cuenta, preferencias e historial se mantendrán intactos al finalizar el período pagado."
                      : "Your account, saved preferences, and historical data will remain intact when your paid period ends."}
                  </p>
                </div>
              ) : canSwitchPersonalToFree ? (
                <Button
                  onClick={handleCancelPersonalSubscription}
                  disabled={billingActionInFlight}
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/25 font-semibold"
                  size="lg"
                  data-testid="button-cancel-personal-to-free"
                >
                  {cancelingPersonal ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {isEs ? "Programando cancelación..." : "Scheduling cancellation..."}
                    </>
                  ) : isEs ? (
                    "Cambiar a Gratis en la renovación"
                  ) : (
                    "Switch to Free at Renewal"
                  )}
                </Button>
              ) : (
                <p className="text-xs text-white/80 text-center">
                  {isEs
                    ? "Actualiza en cualquier momento para desbloquear generación de comidas con IA, constructores y más."
                    : "Upgrade anytime to unlock AI meal generation, builders, and more."}
                </p>
              )}
            </div>
          </Card>
        </div>

        {/* Consumer Plans Grid */}
        <div className="mb-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {consumerPlans.map((plan) => {
              const features =
                plan.sku === "mpm_basic"
                  ? basicFeatures
                  : plan.sku === "mpm_premium"
                    ? premiumFeatures
                    : ultimateFeatures;

              return (
                <Card
                  key={plan.sku}
                  className={`relative h-full bg-black/30 backdrop-blur-lg text-white shadow-xl ${
                    isCurrentPersonalPlan(plan.sku)
                      ? "border-2 border-orange-400/60 ring-2 ring-orange-400/40"
                      : "border border-white/15"
                  }`}
                  id={`pricing-plan-${plan.sku}`}
                  data-testid={`plan-card-${plan.sku}`}
                >
                  {plan.badge && (
                    <Badge className="absolute top-3 right-3 bg-orange-600/80 text-white backdrop-blur-sm border border-white/10">
                      {pricingText(plan.badge)}
                    </Badge>
                  )}

                  <CardHeader className="pb-4">
                    <div className="space-y-2">
                      <h3 className="text-xl font-bold">{pricingText(plan.label)}</h3>
                      <p className="text-sm text-white/80">{pricingText(plan.blurb)}</p>
                      <p className="text-lg font-semibold">
                        ${plan.price.toFixed(2)} / {isEs ? "mes" : "month"}
                      </p>
                    </div>
                  </CardHeader>

                  <Separator className="bg-white/10" />

                  <CardContent className="pt-6">
                    <div className="space-y-3">
                      {features.map((label, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-green-400 mt-0.5 flex-shrink-0" />
                          <span className="text-sm text-white">{pricingText(label)}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>

                  <Separator className="bg-white/10" />

                  <div className="p-6">
                    <Button
                      className={`w-full ${
                        plan.badge
                          ? "bg-white/10 hover:bg-white/15 border border-white/20 text-white"
                          : "bg-white/5 hover:bg-white/10 border border-white/20 text-white"
                      }`}
                      size="lg"
                      onClick={() => handleSelectPlan(plan.sku)}
                      disabled={isCurrentPersonalPlan(plan.sku) || billingActionInFlight}
                      data-testid={`button-select-${plan.sku}`}
                    >
                      {pricingText(getButtonText(plan.sku))}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Family Plans Section */}
        <div className="mb-12">
          <h2 className="text-xl font-bold mb-6 text-center">{pricingText("Family Plans")}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {familyPlans.map((plan) => (
              <Card
                key={plan.sku}
                className={`relative h-full bg-black/30 backdrop-blur-lg text-white shadow-xl ${isCurrentPersonalPlan(plan.sku) ? "border-2 border-orange-400/60 ring-2 ring-orange-400/40" : "border border-white/15"}`}
                id={`pricing-plan-${plan.sku}`}
                  data-testid={`plan-card-${plan.sku}`}
              >
                {plan.badge && (
                  <Badge className="absolute top-3 right-3 bg-blue-600/80 text-white backdrop-blur-sm border border-white/10">
                    {pricingText(plan.badge)}
                  </Badge>
                )}

                <CardHeader className="pb-4">
                  <div className="space-y-2">
                    <h3 className="text-xl font-bold">{pricingText(plan.label)}</h3>
                    <p className="text-sm text-white/80">{pricingText(plan.blurb)}</p>
                    <p className="text-lg font-semibold">
                      ${plan.price.toFixed(2)} / {isEs ? "mes" : "month"}
                    </p>
                    {plan.supportingText && (
                      <p className="text-xs text-white/80">
                        {pricingText(plan.supportingText)}
                      </p>
                    )}
                  </div>
                </CardHeader>

                <Separator className="bg-white/10" />

                <CardContent className="pt-6">
                  <div className="space-y-3">
                    {plan.features?.map((label, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-green-400 mt-0.5 flex-shrink-0" />
                        <span className="text-sm text-white">{pricingText(label)}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>

                <Separator className="bg-white/10" />

                <div className="p-6">
                  <Button
                    className="w-full bg-white/5 hover:bg-white/10 border border-white/20 text-white"
                    size="lg"
                    onClick={() => handleSelectPlan(plan.sku)}
                    disabled={isCurrentPersonalPlan(plan.sku) || billingActionInFlight}
                    data-testid={`button-select-${plan.sku}`}
                  >
                    {pricingText(getButtonText(plan.sku))}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* More Ways to Use */}
        <div className="mb-12">
          <h2 className="text-xl font-bold mb-6 text-center">
            {pricingText("More Ways to Use My Perfect Meals")}
          </h2>
          <p className="text-white/80 text-sm text-center mb-6 max-w-2xl mx-auto">
            {pricingText("Need more than a solo subscription? My Perfect Meals also offers family plans and organization tools for teams and care providers.")}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {showMarketplace && (
            <Card className="relative bg-black/30 backdrop-blur-lg border border-white/15 text-white shadow-xl overflow-hidden">
              <img
                src="/images/procare-chef.png"
                alt="ProCare Coaching"
                className="w-full h-40 object-cover"
              />
              <CardContent className="pt-4 pb-5 space-y-2">
                <h3 className="text-lg font-bold">{pricingText("ProCare Coaching")}</h3>
                <p className="text-white/80 text-sm">
                  {pricingText("Some people don't struggle with nutrition knowledge. They struggle with decisions in the moment. ProCare connects you with a real coach inside the My Perfect Meals system so you're not left guessing when real life happens.")}
                </p>
                <ul className="text-white/80 text-sm space-y-1 mt-2">
                  <li>{pricingText("• Direct messaging with your coach")}</li>
                  <li>{pricingText("• Guidance before food decisions, not after mistakes")}</li>
                  <li>{pricingText("• Adjust meals and macros when life changes")}</li>
                  <li>{pricingText("• Support when stress, travel, or cravings hit")}</li>
                </ul>
                <Button
                  onClick={() => setLocation("/procare-info")}
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20"
                >
                  {pricingText("Learn More")}
                </Button>
              </CardContent>
            </Card>
            )}
            <Card className="relative bg-black/30 backdrop-blur-lg border border-white/15 text-white shadow-xl overflow-hidden">
              <img
                src="/images/family-chef.png"
                alt="Family Plan"
                className="w-full h-40 object-cover"
              />
              <CardContent className="pt-4 pb-5 space-y-2">
                <h3 className="text-lg font-bold">{pricingText("Family Plans")}</h3>
                <p className="text-white/80 text-sm">
                  {pricingText("Every household is different. My Perfect Meals Family Plans give each person their own personalized nutrition profile while keeping the whole household coordinated — from weekly meal planning to smart shopping lists built around everyone's needs.")}
                </p>
                <ul className="text-white/80 text-sm space-y-1 mt-2">
                  <li>{pricingText("• Personalized profiles for up to 4 household members")}</li>
                  <li>{pricingText("• Shared meal planning and smart shopping lists")}</li>
                  <li>{pricingText("• Individual macro tracking and dietary preferences")}</li>
                  <li>{pricingText("• Parental controls and family-friendly meal generation")}</li>
                </ul>
                <Button
                  onClick={() => setLocation("/family-info")}
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20"
                >
                  {pricingText("Learn More")}
                </Button>
        </CardContent>
        </Card>

        {showMarketplace && (
        <Card className="relative bg-black/30 backdrop-blur-lg border border-amber-500/30 text-white shadow-xl overflow-hidden ring-1 ring-amber-500/20">
            <img
              src="/images/personal-guidance-chef.png"
              alt="MPM Personal Guidance"
              className="w-full h-40 object-cover"
            />
            <CardContent className="pt-4 pb-5 space-y-2">
              <h3 className="text-lg font-bold text-amber-300">{pricingText("MPM Personal Guidance")}</h3>
              <p className="text-white/80 text-sm">
                {pricingText("Some people don't just want guidance. They want someone experienced helping them structure the entire system. MPM Personal Guidance connects you directly with the founder of My Perfect Meals for structured, in-app coaching and ongoing adjustments.")}
              </p>
              <ul className="text-white/80 text-sm space-y-1 mt-2">
                <li>{pricingText("• Direct async messaging with the founder")}</li>
                <li>{pricingText("• Personalized meal board setup and calibration")}</li>
                <li>{pricingText("• Long-term nutrition structure and accountability")}</li>
                <li>{pricingText("• Coaching built directly into the My Perfect Meals system")}</li>
              </ul>
              <Button
                onClick={() => setLocation("/personal-guidance-info")}
                className="w-full h-auto min-h-10 whitespace-normal leading-snug bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30"
              >
                {pricingText("See How Personal Guidance Works")}
              </Button>
            </CardContent>
          </Card>
        )}

        </div>
        </div>

        {/* ProCare Professional Plans */}
        <div id="procare-professional" className="mb-10 scroll-mt-24">
            <div className="text-center mb-6">
              <div className="inline-flex items-center gap-2 bg-blue-600/20 border border-blue-500/30 rounded-full px-4 py-2 mb-4">
                <span className="text-blue-300 text-sm font-semibold tracking-wide uppercase">
                  {pricingText("ProCare Professional")}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-white">{pricingText("Coaching & Clinical Plans")}</h2>
              <p className="text-white/80 text-sm mt-2 max-w-lg mx-auto">
                {pricingText("Built for trainers, coaches, and physicians managing clients inside My Perfect Meals.")}
              </p>
              <div className="flex justify-center gap-2 mt-4">
                <button
                  onClick={() => setProcareRole("trainer")}
                  className={`px-5 py-2 rounded-full text-sm font-semibold border transition-colors ${procareRole === "trainer" ? "bg-blue-600 text-white border-blue-500" : "bg-white/5 text-white/80 border-white/15"}`}
                >
                  {pricingText("Trainer / Coach")}
                </button>
                <button
                  onClick={() => setProcareRole("physician")}
                  className={`px-5 py-2 rounded-full text-sm font-semibold border transition-colors ${procareRole === "physician" ? "bg-blue-600 text-white border-blue-500" : "bg-white/5 text-white/80 border-white/15"}`}
                >
                  {pricingText("Physician / Medical")}
                </button>
              </div>
              <p className="text-white/80 text-xs mt-3 max-w-lg mx-auto">
                {procareRole === "trainer"
                  ? pricingText("Select the plan that matches the number of clients you manage. You can upgrade any time.")
                  : pricingText("Select the plan that fits your practice size. Includes full patient nutrition management tools.")}
              </p>
            </div>

            <div className={`grid gap-5 ${procareRolePlans.length <= 2 ? "grid-cols-1 md:grid-cols-2 max-w-2xl mx-auto" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"}`}>
              {procareRolePlans.map((plan) => {
                const isCurrentPlan = isCurrentStudioPlan(plan.sku);
                const isMostPopular = !!plan.badge;
                return (
                  <Card
                    key={plan.sku}
                    className={`relative h-full backdrop-blur-lg text-white shadow-xl flex flex-col ${
                      isMostPopular
                        ? "bg-blue-900/40 border-2 border-blue-400/60 ring-2 ring-blue-400/30"
                        : "bg-black/30 border border-white/15"
                    }`}
                  >
                    {isMostPopular && (
                      <Badge className="absolute top-3 right-3 bg-blue-500/80 text-white backdrop-blur-sm border border-white/10">
                        {pricingText(plan.badge)}
                      </Badge>
                    )}
                    {isCurrentPlan && (
                      <Badge className="absolute top-3 left-3 bg-lime-500/80 text-white backdrop-blur-sm border border-white/10">
                        {pricingText("Current")}
                      </Badge>
                    )}

                    <CardHeader className="pb-4">
                      <div className="space-y-1">
                        <h3 className={`text-lg font-bold ${isMostPopular ? "pt-4" : ""}`}>{pricingText(plan.label)}</h3>
                        {plan.clients && (
                          <p className="text-blue-300 text-sm font-medium">
                            {isEs ? "Hasta" : "Up to"} {plan.clients} {procareRole === "trainer" ? (isEs ? "clientes" : "clients") : (isEs ? "pacientes" : "patients")}
                          </p>
                        )}
                        <p className="text-2xl font-bold text-white mt-2">
                          ${plan.price % 1 === 0 ? plan.price.toFixed(0) : plan.price.toFixed(2)}
                          <span className="text-sm font-normal text-white/80"> {pricingText("/ month")}</span>
                        </p>
                        <p className="text-xs text-white/80">{pricingText(plan.blurb)}</p>
                      </div>
                    </CardHeader>

                    <Separator className="bg-white/10" />

                    <CardContent className="pt-5 flex-1">
                      <div className="space-y-2.5">
                        {plan.features?.map((feat, fi) => (
                          <div key={fi} className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0" />
                            <span className="text-sm text-white/90">{pricingText(feat)}</span>
                          </div>
                        ))}
                      </div>
                    </CardContent>

                    <Separator className="bg-white/10" />

                    <div className="p-5">
                      <Button
                        className={`w-full font-semibold ${
                          isCurrentPlan
                            ? "bg-lime-500/20 text-lime-300 border border-lime-500/30 cursor-not-allowed"
                            : isMostPopular
                              ? "bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white"
                              : "bg-white/10 hover:bg-white/20 text-white border border-white/20"
                        }`}
                        size="lg"
                        disabled={isCurrentPlan}
                        onClick={() => !isCurrentPlan && handleSelectPlan(plan.sku)}
                      >
                        {pricingText(isCurrentPlan ? "Current Plan" : "Subscribe")}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>

        {/* Organization Section */}
        <div className="mb-12">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 bg-blue-600/20 border border-blue-500/30 rounded-full px-4 py-2 mb-4">
              <span className="text-blue-300 text-sm font-semibold tracking-wide uppercase">
                {pricingText("Organization")}
              </span>
            </div>
            <h2 className="text-2xl font-bold text-white">{pricingText("Organization / Business Suite")}</h2>
            <p className="text-white/80 text-sm mt-2 max-w-xl mx-auto">
              {pricingText("A flat-rate Organization plan for managing clients and inviting your professional team.")}
            </p>
          </div>

          <div className="max-w-lg mx-auto">
            <Card
              className={`relative bg-black/30 backdrop-blur-lg text-white shadow-xl ${
                isCurrentOrgPlan
                  ? "border-2 border-orange-400/60 ring-2 ring-orange-400/40"
                  : "border border-blue-500/30"
              }`}
              data-testid="plan-card-clinical_business_monthly"
            >
              <CardHeader className="pb-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-bold">{pricingText("Organization")}</h3>
                    <div className="flex items-center gap-2">
                      {isCurrentOrgPlan && (
                        <Badge className="bg-lime-500/80 text-white border border-white/10">
                          {isEs ? "Plan Actual" : "Current Plan"}
                        </Badge>
                      )}
                      <Badge className="bg-blue-600/80 text-white border border-blue-400/30">{pricingText("Business Suite")}</Badge>
                    </div>
                  </div>
                  <p className="text-blue-300 text-sm font-medium">{pricingText("Flat-rate organization management")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold">$44.99</span>
                    <span className="text-white text-sm">{pricingText("/ month")}</span>
                  </div>
                  <p className="text-white text-xs">
                    {pricingText("Includes organization management, client invitations, and professional team invitations")}
                  </p>
                </div>
              </CardHeader>

              <Separator className="bg-white/10" />

              <CardContent className="pt-5">
                <div className="mb-5 bg-blue-600/10 border border-blue-500/20 rounded-xl px-3 py-2.5">
                  <p className="text-blue-200/80 text-xs leading-relaxed">
                    {pricingText("Invite clients to 7-, 14-, or 30-day complimentary access. Invited professionals receive a one-time 30-day introductory entitlement and then need another valid entitlement for ongoing professional access.")}
                  </p>
                </div>

                {/* Features */}
                <div className="space-y-2.5">
                  {[
                    "Includes full Clinical app access & ProCare Studio for the organization owner",
                    "50/50 Founding Partner Referral Program unlocked on paid activation",
                    "Organization tools for client and team management",
                    "Clinical Lab Results Integration",
                    "Care Team Access (physician & trainer)",
                    "Performance Nutrition Builder",
                    "Clinical Advisory System",
                    "Centralized business billing",
                    "Add and manage team members",
                    "All Pro & Essential features included",
                  ].map((feat, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0" />
                      <span className="text-sm text-white/90">{pricingText(feat)}</span>
                    </div>
                  ))}
                </div>
              </CardContent>

              <Separator className="bg-white/10" />

              <div className="p-5">
                <button
                  className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  onClick={() => setLocation("/business/start")}
                >
                  {pricingText("Start Your Organization")}
                </button>
                <p className="text-white/80 text-xs text-center mt-2">
                  {pricingText("Start with organization setup and your onboarding pilot. No payment is required today.")}
                </p>
              </div>
            </Card>
          </div>
        </div>

        {/* Signature Kitchen Section */}
        <div className="mb-12">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 bg-amber-600/20 border border-amber-500/30 rounded-full px-4 py-2 mb-4">
              <span className="text-amber-300 text-sm font-semibold tracking-wide uppercase">
                Signature Kitchen
              </span>
            </div>
            <h2 className="text-2xl font-bold text-white">{pricingText("Bring Your Brand Into the App")}</h2>
            <p className="text-white/80 text-sm mt-2 max-w-xl mx-auto">
              {pricingText("Your name, your recipes, your kitchen — built into My Perfect Meals. Creators, chefs, and coaches use Signature Kitchen to reach users at the moment they're deciding what to eat.")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {/* Starter */}
            <Card className="relative bg-black/30 backdrop-blur-lg border border-white/15 text-white shadow-xl flex flex-col">
              <CardHeader className="pb-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">{pricingText("Starter")}</h3>
                  <p className="text-white/80 text-sm">{pricingText("Get your kitchen in the app and start building your audience.")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold">$99</span>
                    <span className="text-white/80 text-sm">{pricingText("/ month")}</span>
                  </div>
                </div>
              </CardHeader>
              <Separator className="bg-white/10" />
              <CardContent className="pt-5 flex-1 space-y-2.5">
                {[
                  "Your kitchen, your name, your recipes in the app",
                  "Up to 10 featured recipes",
                  "Basic brand profile (photo, bio, links)",
                  "Monthly analytics snapshot",
                ].map((f, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white/90">{pricingText(f)}</span>
                  </div>
                ))}
              </CardContent>
              <Separator className="bg-white/10" />
              <div className="p-5">
                <Button
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold"
                  onClick={() => window.open("https://forms.gle/5Nd1MBYTrWaRKRQk6", "_blank", "noopener,noreferrer")}
                >
                  {pricingText("Get Started")}
                </Button>
              </div>
            </Card>

            {/* Pro */}
            <Card className="relative bg-black/40 backdrop-blur-lg border-2 border-amber-400/50 ring-2 ring-amber-400/20 text-white shadow-xl flex flex-col">
              <Badge className="absolute top-3 right-3 bg-amber-500/80 text-white backdrop-blur-sm border border-white/10">
                {pricingText("Most Popular")}
              </Badge>
              <CardHeader className="pb-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">Pro</h3>
                  <p className="text-white/80 text-sm">{pricingText("Full brand integration with priority placement and deeper analytics.")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold text-amber-300">$199</span>
                    <span className="text-white/80 text-sm">{pricingText("/ month")}</span>
                  </div>
                </div>
              </CardHeader>
              <Separator className="bg-white/10" />
              <CardContent className="pt-5 flex-1 space-y-2.5">
                {[
                  "Everything in Starter",
                  "Up to 30 featured recipes",
                  "Full brand integration (colors, assets, story)",
                  "Priority placement in discovery",
                  "Quarterly analytics report",
                ].map((f, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white/90">{pricingText(f)}</span>
                  </div>
                ))}
              </CardContent>
              <Separator className="bg-white/10" />
              <div className="p-5">
                <Button
                  className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-black font-semibold"
                  onClick={() => window.open("https://forms.gle/5Nd1MBYTrWaRKRQk6", "_blank", "noopener,noreferrer")}
                >
                  {pricingText("Get Started")}
                </Button>
              </div>
            </Card>

            {/* Partner */}
            <Card className="relative bg-black/30 backdrop-blur-lg border border-white/15 text-white shadow-xl flex flex-col">
              <CardHeader className="pb-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">{pricingText("Partner")}</h3>
                  <p className="text-white/80 text-sm">{pricingText("Full co-branded kitchen with onboarding placement and dedicated support.")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold">$499</span>
                    <span className="text-white/80 text-sm">{pricingText("/ month")}</span>
                  </div>
                </div>
              </CardHeader>
              <Separator className="bg-white/10" />
              <CardContent className="pt-5 flex-1 space-y-2.5">
                {[
                  "Everything in Pro",
                  "Unlimited featured recipes",
                  "Full co-branded kitchen experience",
                  "Featured in onboarding and meal suggestions",
                  "Dedicated account support",
                  "Optional rev-share on plan upgrades you drive",
                ].map((f, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white/90">{pricingText(f)}</span>
                  </div>
                ))}
              </CardContent>
              <Separator className="bg-white/10" />
              <div className="p-5">
                <Button
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold"
                  onClick={() => window.open("https://forms.gle/5Nd1MBYTrWaRKRQk6", "_blank", "noopener,noreferrer")}
                >
                  {pricingText("Get Started")}
                </Button>
              </div>
            </Card>
          </div>

          <p className="text-center text-white/80 text-sm mt-6">
            {pricingText("Looking for a full brand integration or enterprise deal?")}{" "}
            <a
              href="https://forms.gle/5Nd1MBYTrWaRKRQk6"
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-400 underline hover:text-amber-300"
            >
              {pricingText("Contact us.")}
            </a>
          </p>
        </div>


        <section
          data-testid="chef-launch-pricing"
          className="mb-12 space-y-5"
        >
          <div className="text-center">
            <h2 className="text-2xl font-bold text-white">
              {isEs ? "Estudio de chefs — Carrera hacia los 100" : "Chef Studio — Race to 100"}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Card className="bg-black/40 border-orange-500/40 text-white flex flex-col">
              <CardHeader className="space-y-3">
                <h3 className="text-xl font-semibold">
                  {isEs ? "Membresía del chef" : "Chef Studio Membership"}
                </h3>

                <p className="text-3xl font-bold">
                  $44.99
                  <span className="text-sm font-normal">
                    {isEs ? " / mes" : " / month"}
                  </span>
                </p>

                <p className="text-sm text-white/90">
                  {isEs
                    ? "Para creadores culinarios aprobados. Sin costo de desarrollo personalizado para participar."
                    : "For approved culinary creators. No custom-build fee to participate."}
                </p>
              </CardHeader>

              <CardContent className="flex-1 space-y-2">
                {(isEs ? [
                  "Estudio de chef personalizado",
                  "Colección de recetas",
                  "Membresía personal de My Perfect Meals",
                  "Recursos de marketing y herramientas de referidos",
                  "50% de comisión sobre pagos elegibles durante 48 meses",
                  "Mínimo de 5.000 seguidores y aprobación"
                ] : [
                  "Your personalized Chef Studio",
                  "Manage your published recipe collection",
                  "Personal My Perfect Meals membership",
                  "Marketing and referral resources",
                  "50% commission on qualifying payments for 48 months",
                  "Minimum 5,000 followers and approval"
                ]).map(label => (
                  <div key={label} className="flex gap-2 items-start">
                    <Check className="h-4 w-4 text-orange-400 shrink-0 mt-1" />
                    <span className="text-sm">{label}</span>
                  </div>
                ))}
              </CardContent>

              <div className="p-5">
                <Button
                  onClick={() => setLocation(
                    user && !user.id.startsWith("guest-")
                      ? "/business-center/creator-studio"
                      : "/creator-studio"
                  )}
                  className="w-full h-auto min-h-11 py-3 whitespace-normal bg-orange-600 font-semibold"
                >
                  {isEs ? "Explorar y solicitar acceso" : "Explore Chef Studio & Apply"}
                </Button>
              </div>
            </Card>

            <Card className="bg-black/40 border-white/20 text-white flex flex-col">
              <CardHeader className="space-y-3">
                <h3 className="text-xl font-semibold">
                  {isEs ? "Seguidores del chef — Pro" : "Chef's Followers — Pro"}
                </h3>

                <p className="text-3xl font-bold">
                  $29.99
                  <span className="text-sm font-normal">
                    {isEs ? " / mes" : " / month"}
                  </span>
                </p>
              </CardHeader>

              <CardContent className="flex-1 space-y-2">
                {(isEs ? [
                  "Explora la colección publicada de tu chef",
                  "Personaliza las recetas con tu perfil nutricional",
                  "Guarda tus comidas favoritas",
                  "Todas las funciones existentes de Pro"
                ] : [
                  "Explore your chef's published recipe library",
                  "Personalize recipes to your nutrition profile",
                  "Save your favorite meals",
                  "All existing Pro features"
                ]).map(label => (
                  <div key={label} className="flex gap-2 items-start">
                    <Check className="h-4 w-4 text-green-400 shrink-0 mt-1" />
                    <span className="text-sm">{label}</span>
                  </div>
                ))}
              </CardContent>

              <div className="p-5">
                <Button
                  onClick={() => document
                    .getElementById("pricing-plan-mpm_premium")
                    ?.scrollIntoView({
                      behavior: "smooth",
                      block: "center"
                    })
                  }
                  className="w-full h-auto min-h-11 py-3 whitespace-normal"
                >
                  {isEs ? "Ver membresía Pro" : "View Pro Membership"}
                </Button>
              </div>
            </Card>
          </div>
        </section>

        {/* Creator Studio */}
        <div className="mb-12">
          <div className="text-center mb-6">
            <h2 className="text-xl font-bold text-white">Creator Studio</h2>
            <p className="text-white/80 text-sm mt-1">{pricingText("We build your system — your style, your identity, inside My Perfect Meals.")}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Card className="relative bg-orange-950/20 backdrop-blur-lg border border-orange-500/30 text-white shadow-xl flex flex-col">
              <CardHeader className="pb-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">Chef Studio</h3>
                  <p className="text-white/80 text-sm">{pricingText("Turn your cooking identity into a system your audience can use.")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold">$2,500</span>
                    <span className="text-white/80 text-sm">{pricingText("full build")}</span>
                  </div>
                  <p className="text-orange-300/70 text-xs">{pricingText("$1,250 deposit to start · $1,250 on delivery")}</p>
                </div>
              </CardHeader>
              <Separator className="bg-white/10" />
              <CardContent className="pt-5 flex-1 space-y-2.5">
                {[
                  "Your studio name & identity in the platform",
                  "Your techniques & flavors power the AI",
                  "Your signature meal catalog for your audience",
                  "Product code for your community",
                  "Reviewed and built by our team",
                ].map((f, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-orange-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white/90">{pricingText(f)}</span>
                  </div>
                ))}
              </CardContent>
              <Separator className="bg-white/10" />
              <div className="p-5">
                <Button
                  className="w-full bg-orange-600 hover:bg-orange-500 text-white font-semibold"
                  onClick={() => setLocation(user && !user.id.startsWith("guest-") ? "/business-center/creator-studio" : "/creator-studio")}
                >
                  {pricingText("Start Your Build")}
                </Button>
              </div>
            </Card>

            <Card className="relative bg-black/30 backdrop-blur-lg border border-white/15 text-white shadow-xl flex flex-col">
              <CardHeader className="pb-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">Brand Beverage Studio</h3>
                  <p className="text-white/80 text-sm">{pricingText("Put your branded products into the supplement and beverage experience.")}</p>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-2xl font-bold">{pricingText("Custom")}</span>
                  </div>
                  <p className="text-white/80 text-xs">{pricingText("Contact us for pricing")}</p>
                </div>
              </CardHeader>
              <Separator className="bg-white/10" />
              <CardContent className="pt-5 flex-1 space-y-2.5">
                {[
                  "Your product names replace generic ingredients",
                  "Branded supplement recommendations",
                  "Your labels throughout the nutrition experience",
                  "Faster setup — no deep kitchen build",
                  "Reviewed and integrated by our team",
                ].map((f, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-white/90">{pricingText(f)}</span>
                  </div>
                ))}
              </CardContent>
              <Separator className="bg-white/10" />
              <div className="p-5">
                <Button
                  className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold"
                  onClick={() => window.open("https://forms.gle/5Nd1MBYTrWaRKRQk6", "_blank", "noopener,noreferrer")}
                >
                  {pricingText("Get in Touch")}
                </Button>
              </div>
            </Card>
          </div>
          <p className="text-center text-white/80 text-xs mt-5">
            {pricingText("Not self-serve. Every application is reviewed and built by our team before activation.")}
          </p>
        </div>

        {/* Affiliate Panel */}
        <div className="mb-12">
          <AffiliateOnPricing />
        </div>

        {/* Apple App Store Compliance Section */}
        <div className="mb-12 space-y-6">
          {/* Subscription Terms - Apple Required */}
          <div className="bg-black/30 backdrop-blur-lg border border-white/10 rounded-xl p-4 text-center space-y-3">
            <p className="text-white/90 text-sm font-bold">
              {pricingText("Start Free. Upgrade When You're Ready.")}
            </p>
            <p className="text-white/80 text-xs leading-relaxed">
              {pricingText("My Perfect Meals includes a free tier with Ask Chef, Fridge Rescue, Macro Calculator, MacroScan, Biometrics Tracking, Copilot Voice Guidance, and Daily Journal. Paid plans unlock the full platform — AI meal builders, weekly planning, specialty hubs, and more.")}
            </p>
            <p className="text-white/80 text-xs leading-relaxed">
              {pricingText("Unlock full access with a subscription: Essential – $19.99/month · Pro – $29.99/month · Clinical – $44.99/month")}
            </p>
            <p className="text-white/80 text-xs leading-relaxed">
              {pricingText("Payment will be charged to your account at confirmation of purchase. Subscriptions automatically renew unless canceled at least 24 hours before the end of the current billing period. Your account will be charged for renewal within 24 hours prior to the end of the current period. You can manage or cancel your subscription in your account settings.")}
            </p>
            <div className="flex justify-center gap-4 text-xs">
              <button
                onClick={() => setLocation("/terms")}
                className="text-lime-400 underline hover:text-lime-300"
              >
                {pricingText("Terms of Service")}
              </button>
              <button
                onClick={() => window.location.href = "/privacy-policy"}
                className="text-lime-400 underline hover:text-lime-300"
              >
                {pricingText("Privacy Policy")}
              </button>
            </div>
          </div>

          {/* Restore Purchases */}
          <div className="text-center">
            <button
              onClick={async () => {
                if (!user?.email) {
                  toast({
                    title: pricingText("Sign In Required"),
                    description: pricingText("Please sign in to restore your purchases."),
                    variant: "destructive",
                  });
                  return;
                }

                toast({
                  title: pricingText("Checking Subscription..."),
                  description: pricingText("Looking up your account..."),
                });

                try {
                  const response = await fetch(
                    apiUrl("/api/stripe/subscription-status"),
                    {
                      headers: {
                        ...getAuthHeaders(),
                      },
                    },
                  );

                  if (response.ok) {
                    const data = await response.json();
                    if (data.hasActiveSubscription) {
                      toast({
                        title: pricingText("Subscription Found!"),
                        description: isEs ? `Tu suscripción ${data.planName || ""} está activa. Actualizando...` : `Your ${data.planName || "subscription"} is active. Refreshing...`,
                      });
                      window.location.reload();
                    } else {
                      toast({
                        title: pricingText("No Active Subscription"),
                        description:
                          pricingText("No active subscription found for your account."),
                      });
                    }
                  } else {
                    toast({
                      title: pricingText("Subscription Restored"),
                      description:
                        pricingText("If you have an active subscription, it has been synced to your account."),
                    });
                  }
                } catch (error) {
                  toast({
                    title: pricingText("Restore Complete"),
                    description: pricingText("Your subscription status has been refreshed."),
                  });
                }
              }}
              className="text-white/80 text-sm underline hover:text-white/80 transition-colors"
            >
              {pricingText("Restore Purchases")}
            </button>
          </div>

          {/* Apple App Store Compliance Section */}
          <div className="mb-12 space-y-6">
            <div className="bg-black/30 backdrop-blur-lg border border-white/10 rounded-xl p-4 text-center space-y-3">
              <p className="text-white/90 text-sm font-bold">
                {pricingText("Start Free. Upgrade When You're Ready.")}
              </p>
              <p className="text-white/80 text-xs leading-relaxed">
                {pricingText("My Perfect Meals includes a free tier with Ask Chef, Fridge Rescue, Macro Calculator, MacroScan, Biometrics Tracking, Copilot Voice Guidance, and Daily Journal. Paid plans unlock the full platform — AI meal builders, weekly planning, specialty hubs, and more.")}
              </p>
              <p className="text-white/80 text-xs leading-relaxed">
                {pricingText("Unlock full access with a subscription: Essential – $19.99/month · Pro – $29.99/month · Clinical – $44.99/month")}
              </p>
              <p className="text-white/80 text-xs leading-relaxed">
                {pricingText("Payment will be charged to your account at confirmation of purchase. Subscriptions automatically renew unless canceled at least 24 hours before the end of the current billing period. Your account will be charged for renewal within 24 hours prior to the end of the current period. You can manage or cancel your subscription in your account settings.")}
              </p>
            </div>
          </div>

          {/* Support Contact */}
          <p className="text-white/80 text-xs text-center">
            Need help? Contact us at{" "}
            <a
              href={supportUrl}
              className="text-lime-400 underline hover:text-lime-300"
            >
              {supportEmail}
            </a>
          </p>
          <p className="text-white/80 text-xs text-center mt-2">
            <a
              href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/80 underline hover:text-white/80"
            >
              Terms of Use (EULA)
            </a>
            {" · "}
            <button
              onClick={() => window.location.href = "/privacy-policy"}
              className="text-white/80 underline hover:text-white/80"
            >
              {pricingText("Privacy Policy")}
            </button>
          </p>
        </div>
      </div>
    </motion.div>
  );
}
