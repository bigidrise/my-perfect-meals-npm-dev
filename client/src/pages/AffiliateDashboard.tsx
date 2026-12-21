import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import React, { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { BC_GRADIENT, BC_HEADER } from "@/components/BusinessCenterShell";
import { useLocation, useSearch } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft, Copy, Check, ExternalLink, Award, BarChart2,
  DollarSign, Link2, Shield, Package, Users, X, Send,
  UserPlus, Clock, RefreshCw, QrCode, Download, ChevronDown, ChevronUp,
  Smartphone, Mail, Youtube, Instagram, Presentation, Megaphone, AlertTriangle, Monitor, Calendar,
  CheckCircle, MapPin
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { usePageTitle } from "@/contexts/PageTitleContext";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { computePartnerLifecycle, LifecycleResult } from "@shared/partnerLifecycle";
import RewardfulPayoutGuidance from "@/components/business/RewardfulPayoutGuidance";
import HistoricalOrganizationRevenueView from "@/components/business/HistoricalOrganizationRevenueView";

interface AffiliateAccount {
  scope?: "personal" | "organization";
  organizationId?: string | null;
  organizationName?: string | null;
  affiliateTrack: string | null;
  requiredPhases: string;
  phase1CompletedAt: string | null;
  phase2CompletedAt: string | null;
  rewardfulState: string;
  rewardfulReferralUrl: string | null;
  rewardfulReferralToken: string | null;
  rewardfulCampaignId: string | null;
  activatedAt: string | null;
  isActive: boolean;
  hasLinkedRewardful: boolean;
  organizationRole?: string;
  organizationRelationshipType?: "internal_staff" | "external_contractor";
  canManage: boolean;
  commissionTermsStatus?: "approved_founding" | "existing_negotiated" | "pending_approval";
  academyProgression?: {
    phase1: { complete: boolean; completed: number; total: number };
    phase2: { complete: boolean; completed: number; total: number };
    specialist?: { eligible: boolean; complete: boolean };
    summary: { coreComplete: boolean };
    nextStep?: { route: string; label: string };
  } | null;
  personalEligibility?: {
    enrollmentEligible: boolean;
    code: string;
    reason: string;
  } | null;
  organizationRewardfulTerms?: {
    name: string;
    commissionRate: number;
    commissionMonths: number;
  } | null;
  organizationRewardfulLifecycle?: {
    state: "not_available" | "setup_available" | "setup_in_progress" | "reconciliation_required" | "active";
    setupAvailable: boolean;
    reason: string;
    commercialState: string | null;
  };
}

interface PartnerRecord {
  id: number;
  userId: string;
  partnerName: string | null;
  partnerTypes: string[];
  promoCode: string | null;
  customerDiscount: number | null;
  commissionRate: number | null;
  commissionMonths: number | null;
  stripePromotionCodeId: string | null;
  rewardfulAffiliateId: string | null;
  status: string;
  acceptedAt: string | null;
  rewardfulCreatedAt: string | null;
  promoCodeAssignedAt: string | null;
  orgActivatedAt: string | null;
  managedPayoutsAt: string | null;
  marketingKitReadyAt: string | null;
  campaignActiveAt: string | null;
}

interface RewardfulStatus {
  emailConfirmed: boolean;
  signedIn: boolean;
  state: string;
  portalUrl: string;
}

interface BusinessOffer {
  id: string;
  name: string;
  trialDays: number;
  status: "active" | "revoked";
  expiresAt: string | null;
  maxRedemptions: number | null;
  joinPath: string;
}

function Card({
  children,
  delay = 0,
  className = "",
  "data-testid": dataTestId,
  "data-walkthrough-target": walkthroughTarget,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  "data-testid"?: string;
  "data-walkthrough-target"?: string;
}) {
  return (
    <motion.div
      data-testid={dataTestId}
      data-walkthrough-target={walkthroughTarget}
      className={`p-5 rounded-2xl bg-white/5 border border-white/10 ${className}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-bold text-orange-400 uppercase tracking-widest mb-3">{children}</p>
  );
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function openRewardfulLoadingWindow() {
  const win = window.open("about:blank", "_blank");
  if (!win) return null;
  win.opener = null;
  win.document.title = "Opening Rewardful";
  win.document.body.innerHTML = `
    <main style="font-family:system-ui,sans-serif;max-width:520px;margin:72px auto;padding:24px;color:#18181b">
      <h1 style="font-size:22px;margin-bottom:8px">Opening Rewardful…</h1>
      <p style="color:#52525b">My Perfect Meals is preparing your secure portal link.</p>
    </main>
  `;
  return win;
}

function escapeRewardfulMessage(message: string) {
  return message.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character] ?? character);
}

function showRewardfulWindowError(win: Window | null, message: string) {
  if (!win || win.closed) return;
  win.document.title = "Rewardful is not available";
  win.document.body.innerHTML = `
    <main style="font-family:system-ui,sans-serif;max-width:520px;margin:72px auto;padding:24px;color:#18181b">
      <h1 style="font-size:22px;margin-bottom:8px">Rewardful is not available yet</h1>
      <p style="color:#52525b">${escapeRewardfulMessage(message)}</p>
      <p style="margin-top:20px;color:#71717a">You can close this tab and return to My Perfect Meals.</p>
    </main>
  `;
}

export default function AffiliateDashboard() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const historicalBusinessId = (params.get("historicalBusinessId") || "").trim();
  const fromParam = (params.get("from") || "").trim().toLowerCase();
  if (historicalBusinessId) {
    return (
      <HistoricalOrganizationRevenueView
        businessId={historicalBusinessId}
        backPath={fromParam === "more" ? "/more" : "/business-dashboard"}
      />
    );
  }
  return <AffiliateDashboardActive />;
}

function AffiliateDashboardActive() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const urlScopeParam = (searchParams.get("scope") || "").trim().toLowerCase();
  const fromParam = (searchParams.get("from") || "").trim().toLowerCase();
  const [activeScope, setActiveScope] = useState<"personal" | "organization">(
    urlScopeParam === "personal" ? "personal" : "organization",
  );
  const [hasPersonalScope, setHasPersonalScope] = useState(false);
  const [hasOrganizationScope, setHasOrganizationScope] = useState(false);
  const [account, setAccount] = useState<AffiliateAccount | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (urlScopeParam === "personal" || urlScopeParam === "organization") {
      setActiveScope(urlScopeParam);
    }
  }, [urlScopeParam]);

  const effectiveScope: "personal" | "organization" =
    account?.scope === "personal" || activeScope === "personal"
      ? "personal"
      : "organization";
  const scopeQuery =
    urlScopeParam === "organization"
      ? "?scope=organization"
      : activeScope === "personal"
        ? "?scope=personal"
        : "";

  const backTarget =
    effectiveScope === "personal" || fromParam === "affiliate"
      ? "/business-center/affiliate"
      : "/business-dashboard";
  const backLabel =
    effectiveScope === "personal" || fromParam === "affiliate"
      ? t("affiliateDashboardScope.backToAffiliate")
      : t("affiliateDashboardScope.backToBusiness");

  const handleBack = useCallback(() => {
    setLocation(backTarget);
  }, [setLocation, backTarget]);

  const handleScopeSwitch = useCallback(
    (nextScope: "personal" | "organization") => {
      setActiveScope(nextScope);
      const nextFrom = nextScope === "personal" ? "affiliate" : "business";
      setLocation(`/business-center/affiliate/dashboard?scope=${nextScope}&from=${nextFrom}`);
    },
    [setLocation],
  );
  const isDesktop = useIsDesktop();
  const [copiedDesktopUrl, setCopiedDesktopUrl] = useState(false);
  const [rewardfulStatus, setRewardfulStatus] = useState<RewardfulStatus | null>(null);
  const [partnerRecord, setPartnerRecord] = useState<PartnerRecord | null>(null);
  const [partnerLifecycle, setPartnerLifecycle] = useState<LifecycleResult | null>(null);
  const [dashboardError, setDashboardError] = useState<{ code?: string; message?: string } | null>(null);
  const [copiedPromo, setCopiedPromo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteSending, setInviteSending] = useState(false);
  const [organizationContactName, setOrganizationContactName] = useState("");
  const [organizationContactEmail, setOrganizationContactEmail] = useState("");
  const [organizationSetupError, setOrganizationSetupError] = useState<string | null>(null);
  const [termsChecks, setTermsChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [organizationSetupLoading, setOrganizationSetupLoading] = useState(false);
  const [personalActivateLoading, setPersonalActivateLoading] = useState(false);
  const [businessOffers, setBusinessOffers] = useState<BusinessOffer[]>([]);
  const [copiedOfferId, setCopiedOfferId] = useState<string | null>(null);
  const [qrOfferId, setQrOfferId] = useState<string | null>(null);

  const allTermsAccepted = termsChecks.every(Boolean);
  const toggleTermCheck = useCallback((idx: number) => {
    setTermsChecks((prev) => prev.map((v, i) => (i === idx ? !v : v)) as [boolean, boolean, boolean]);
  }, []);

  useEffect(() => {
    setTermsChecks([false, false, false]);
    setOrganizationSetupError(null);
  }, [activeScope]);

  usePageTitle(t("routeTitles.partnerRevenueCenter", { defaultValue: "Partner & Revenue Center" }));

  useEffect(() => {
    document.title = "Partner & Revenue Center | My Perfect Meals";
    let cancelled = false;
    setLoading(true);
    setDashboardError(null);
    setRewardfulStatus(null);

    let capturedDashboardError: { code?: string; message?: string } | null = null;
    Promise.all([
      apiRequest(`/api/affiliate/dashboard${scopeQuery}`).catch((err: any) => {
        capturedDashboardError = { code: err?.code, message: err?.message };
        return null;
      }),
      apiRequest("/api/affiliate/account?scope=personal").catch(() => null),
      apiRequest("/api/affiliate/account?scope=organization").catch(() => null),
      activeScope === "personal"
        ? Promise.resolve(null)
        : apiRequest("/api/partner/identity").catch(() => null),
      activeScope === "personal"
        ? Promise.resolve(null)
        : apiRequest("/api/business-offers/manage").catch(() => null),
    ]).then(([affiliateData, personalAcctRes, orgAcctRes, partnerData, offerData]) => {
      if (cancelled) return;
      const pAcct = (personalAcctRes as { account?: AffiliateAccount | null } | null)?.account ?? null;
      const oAcct = (orgAcctRes as { account?: AffiliateAccount | null } | null)?.account ?? null;
      setHasPersonalScope(Boolean(pAcct && (pAcct.scope === "personal" || pAcct.affiliateTrack || pAcct.isActive || pAcct.hasLinkedRewardful)));
      setHasOrganizationScope(Boolean(oAcct && oAcct.scope === "organization"));

      setAccount((affiliateData as AffiliateAccount | null) ?? null);
      setDashboardError(affiliateData ? null : capturedDashboardError);
      if (partnerData && (partnerData as any).partner) {
        const rec = (partnerData as any).partner as PartnerRecord;
        setPartnerRecord(rec);
        // Use server-computed lifecycle or derive locally if missing
        if ((partnerData as any).lifecycle) {
          setPartnerLifecycle((partnerData as any).lifecycle as LifecycleResult);
        } else {
          setPartnerLifecycle(computePartnerLifecycle({
            partnerTypes: rec.partnerTypes ?? [],
            acceptedAt: rec.acceptedAt,
            rewardfulCreatedAt: rec.rewardfulCreatedAt,
            rewardfulAffiliateId: rec.rewardfulAffiliateId,
            promoCode: rec.promoCode,
            promoCodeAssignedAt: rec.promoCodeAssignedAt,
            orgActivatedAt: rec.orgActivatedAt,
            managedPayoutsAt: rec.managedPayoutsAt,
            campaignActiveAt: rec.campaignActiveAt,
          }));
        }
      } else {
        setPartnerRecord(null);
        setPartnerLifecycle(null);
      }
      if ((affiliateData as AffiliateAccount | null)?.hasLinkedRewardful) {
        apiRequest(`/api/affiliate/rewardful-status${scopeQuery}`)
          .then((s) => { if (!cancelled) setRewardfulStatus(s as RewardfulStatus); })
          .catch(() => {});
      }
      if (offerData && Array.isArray((offerData as any).offers)) {
        setBusinessOffers((offerData as any).offers as BusinessOffer[]);
      } else {
        setBusinessOffers([]);
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeScope, scopeQuery]);

  const copyLink = useCallback(() => {
    if (!account?.rewardfulReferralUrl) return;
    navigator.clipboard.writeText(account.rewardfulReferralUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [account]);

  const absoluteOfferUrl = useCallback((offer: BusinessOffer) =>
    new URL(offer.joinPath, window.location.origin).toString(), []);

  const copyOfferLink = useCallback((offer: BusinessOffer) => {
    navigator.clipboard.writeText(absoluteOfferUrl(offer)).then(() => {
      setCopiedOfferId(offer.id);
      setTimeout(() => setCopiedOfferId(null), 2000);
    });
  }, [absoluteOfferUrl]);

  const downloadQR = useCallback(() => {
    if (!account?.rewardfulReferralUrl) return;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=20&data=${encodeURIComponent(account.rewardfulReferralUrl)}`;
    const a = document.createElement("a");
    a.href = qrUrl;
    a.download = `mpm-referral-qr-${account.rewardfulReferralToken ?? "code"}.png`;
    a.click();
  }, [account]);

  const resolveAffiliateError = useCallback(
    (error: any, fallback: string) => {
      const code = typeof error?.code === "string" ? error.code : typeof error?.data?.code === "string" ? error.data.code : "";
      if (code) {
        const key = `affiliateErrors.${code}`;
        const translated = t(key, { defaultValue: "" });
        if (translated && translated !== key) return translated;
      }
      return fallback;
    },
    [t],
  );

  const openPortal = useCallback(async () => {
    if (portalLoading) return;
    if (!account?.canManage) {
      toast({
        title: "Administrative access required",
        description: "Only an organization owner or delegated administrator can open Rewardful payout settings.",
        variant: "destructive",
      });
      return;
    }
    setPortalLoading(true);
    // Open the window synchronously inside the click handler so browsers
    // treat it as a user-initiated popup (not a programmatic one that gets blocked).
    const win = openRewardfulLoadingWindow();
    try {
      const data = await apiRequest(`/api/affiliate/dashboard-link${scopeQuery}`) as { url?: string };
      if (data.url && win) {
        win.location.href = data.url;
        setTimeout(() => {
          apiRequest(`/api/affiliate/rewardful-status${scopeQuery}`)
            .then((s) => setRewardfulStatus(s as RewardfulStatus))
            .catch(() => {});
        }, 3000);
      } else {
        const msg = t("affiliateErrors.REWARDFUL_SSO_UNAVAILABLE", { defaultValue: "Could not generate portal link." });
        showRewardfulWindowError(win, msg);
        toast({ title: "Unavailable", description: msg, variant: "destructive" });
      }
    } catch (error: any) {
      const description = resolveAffiliateError(error, "Failed to open portal. Try again.");
      showRewardfulWindowError(win, description);
      toast({ title: "Rewardful portal unavailable", description, variant: "destructive" });
    } finally {
      setPortalLoading(false);
    }
  }, [toast, portalLoading, account?.canManage, scopeQuery, resolveAffiliateError, t]);

  const syncLink = useCallback(async () => {
    setSyncLoading(true);
    try {
      const data = await apiRequest(`/api/affiliate/sync-link${scopeQuery}`, { method: "POST" }) as { referralUrl?: string; referralToken?: string };
      if (data.referralUrl) {
        setAccount((prev) => prev ? { ...prev, rewardfulReferralUrl: data.referralUrl!, rewardfulReferralToken: data.referralToken ?? null } : prev);
        toast({ title: "Link Synced!", description: "Your referral link has been updated." });
      } else {
        toast({ title: "Not Available Yet", description: "Rewardful hasn't generated your link yet. Check back in a few minutes.", variant: "destructive" });
      }
    } catch (error: any) {
      toast({
        title: "Sync Failed",
        description: resolveAffiliateError(error, "Could not fetch your referral link. Try again shortly."),
        variant: "destructive",
      });
    } finally {
      setSyncLoading(false);
    }
  }, [toast, scopeQuery, resolveAffiliateError]);

  const copyDesktopUrl = useCallback(() => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopiedDesktopUrl(true);
      setTimeout(() => setCopiedDesktopUrl(false), 2500);
    });
  }, []);

  const sendInvite = useCallback(async () => {
    if (!inviteName.trim() || !inviteEmail.trim()) {
      toast({ title: "Required", description: "Enter both name and email.", variant: "destructive" });
      return;
    }
    setInviteSending(true);
    try {
      await apiRequest(`/api/affiliate/send-invite${scopeQuery}`, {
        method: "POST",
        body: JSON.stringify({ name: inviteName.trim(), email: inviteEmail.trim() }),
        headers: { "Content-Type": "application/json" },
      });
      toast({ title: "Invitation Sent!", description: `We sent ${inviteName} a personal invite with your referral link.` });
      setInviteName("");
      setInviteEmail("");
      setShowInvite(false);
    } catch (error: any) {
      toast({
        title: "Send Failed",
        description: resolveAffiliateError(error, "Could not send invitation. Try again."),
        variant: "destructive",
      });
    } finally {
      setInviteSending(false);
    }
  }, [inviteName, inviteEmail, toast, scopeQuery, resolveAffiliateError]);

  const completeOrganizationRewardfulAction = useCallback(async (
    path: string,
    body: Record<string, unknown>,
  ) => {
    if (organizationSetupLoading) return;
    const contactName = String(body.contactName ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const nameParts = contactName.split(/\s+/).filter(Boolean);
    if (nameParts.length < 2) {
      setOrganizationSetupError(t("partnerOnboarding.orgContactFullNameError"));
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOrganizationSetupError(t("partnerOnboarding.orgContactEmailError"));
      return;
    }

    setOrganizationSetupError(null);
    setOrganizationSetupLoading(true);
    const win = openRewardfulLoadingWindow();
    try {
      const data = await apiRequest(path, {
        method: "POST",
        body: JSON.stringify({ ...body, contactName, email }),
        headers: { "Content-Type": "application/json" },
      }) as AffiliateAccount & { portalUrl?: string | null };
      setAccount(data);
      if (data.portalUrl && win) {
        win.location.href = data.portalUrl;
      } else if (win && !win.closed) {
        win.close();
      }
      toast({
        title: t("partnerOnboarding.setupStartedTitle"),
        description: data.portalUrl
          ? "Rewardful opened so you can complete payout setup."
          : "The organization account is linked. You can open Rewardful from this page.",
      });
    } catch (error: any) {
      const description = resolveAffiliateError(error, error?.message ?? "Review the organization information and try again.");
      if (win && !win.closed) {
        win.close();
      }
      setOrganizationSetupError(description);
      toast({
        title: "Setup could not be completed",
        description,
        variant: "destructive",
      });
    } finally {
      setOrganizationSetupLoading(false);
    }
  }, [organizationSetupLoading, toast, resolveAffiliateError, t]);

  const activatePersonalRewardful = useCallback(async () => {
    if (personalActivateLoading || !allTermsAccepted) return;
    setPersonalActivateLoading(true);
    const win = openRewardfulLoadingWindow();
    try {
      const data = await apiRequest("/api/affiliate/personal/activate", {
        method: "POST",
        body: JSON.stringify({ termsAccepted: true }),
        headers: { "Content-Type": "application/json" },
      }) as AffiliateAccount & { portalUrl?: string | null };
      setAccount(data);
      if (data.portalUrl && win) {
        win.location.href = data.portalUrl;
      } else if (win && !win.closed) {
        win.close();
      }
      toast({
        title: t("partnerOnboarding.accountActivatedTitle"),
        description: data.portalUrl
          ? "Rewardful opened so you can complete payout setup."
          : "Your personal Rewardful account is now active.",
      });
    } catch (error: any) {
      const description = resolveAffiliateError(error, error?.message ?? "Could not activate your affiliate account.");
      showRewardfulWindowError(win, description);
      toast({
        title: t("partnerOnboarding.activationFailedTitle"),
        description,
        variant: "destructive",
      });
    } finally {
      setPersonalActivateLoading(false);
    }
  }, [personalActivateLoading, allTermsAccepted, toast, resolveAffiliateError]);

  // Only display verified individual commission agreements; never present unapproved legacy partner_records defaults as active terms.
  const hasVerifiedOrgTerms =
    effectiveScope === "organization" &&
    (account?.commissionTermsStatus === "approved_founding" ||
      account?.commissionTermsStatus === "existing_negotiated") &&
    Boolean(account?.organizationRewardfulTerms);
  const commissionRate =
    effectiveScope === "personal"
      ? 30
      : hasVerifiedOrgTerms
        ? account!.organizationRewardfulTerms!.commissionRate
        : 50;
  const commissionMonths =
    effectiveScope === "personal"
      ? 24
      : hasVerifiedOrgTerms
        ? account!.organizationRewardfulTerms!.commissionMonths
        : 48;

  const needsRewardfulSetup = rewardfulStatus && (!rewardfulStatus.emailConfirmed || !rewardfulStatus.signedIn);

  if (loading) {
    return (
      <div className={`min-h-screen bg-gradient-to-br ${BC_GRADIENT} flex items-center justify-center`}>
        <div className="w-8 h-8 border-2 border-orange-400/40 border-t-orange-400 rounded-full animate-spin" />
      </div>
    );
  }

  if (!account) {
    return (
      <div className={`min-h-screen bg-gradient-to-br ${BC_GRADIENT} flex flex-col text-white`}>
        <MobileHeaderGuard>
          <div
            className={`fixed top-0 left-0 right-0 z-50 ${BC_HEADER}`}
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="px-4 py-3 flex items-center gap-3 max-w-2xl mx-auto">
              <button
                onClick={handleBack}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-xs font-medium active:scale-[0.95] transition-transform"
              >
                <ArrowLeft className="h-4 w-4" />
                <BackNavigationLabel />
              </button>
              <h1 className="text-base font-bold">{t("partnerOnboarding.centerTitle")}</h1>
            </div>
          </div>
        </MobileHeaderGuard>
        <div
          className="px-4 max-w-2xl mx-auto w-full"
          style={{ paddingTop: isDesktop ? "1.5rem" : "calc(env(safe-area-inset-top, 0px) + 5.5rem)" }}
        >
          <Card>
            <CardLabel>{t("partnerOnboarding.eyebrow")}</CardLabel>
            {(() => {
              const isWorkspaceSelectionError =
                dashboardError?.code === "WORKSPACE_SELECTION_REQUIRED" ||
                dashboardError?.code === "NO_AUTHORIZED_WORKSPACE" ||
                dashboardError?.code === "INVALID_WORKSPACE_SELECTION";
              const headline =
                effectiveScope === "personal"
                  ? t("partnerOnboarding.unableToLoadPersonal")
                  : isWorkspaceSelectionError || !dashboardError
                    ? t("partnerOnboarding.unableToLoadOrg")
                    : dashboardError.message || t("partnerOnboarding.unableToLoadOrg");
              return (
                <>
                  <p className="text-sm font-semibold text-white">{headline}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() => setLocation(effectiveScope === "personal" ? "/business-center/affiliate" : "/business-dashboard")}
                      className="rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-bold text-white"
                    >
                      {effectiveScope === "personal" ? t("affiliateDashboardScope.backToAffiliate") : t("affiliateDashboardScope.backToBusiness")}
                    </button>
                    {dashboardError && !isWorkspaceSelectionError && (
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="rounded-xl bg-white/10 px-4 py-2.5 text-xs font-bold text-white"
                      >
                        {t("partnerOnboarding.retryCta")}
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </Card>
        </div>
      </div>
    );
  }

  const organizationRewardfulLifecycle = account.organizationRewardfulLifecycle ?? {
    state: account.hasLinkedRewardful
      ? account.isActive
        ? "active" as const
        : "setup_in_progress" as const
      : "not_available" as const,
    setupAvailable: false,
    reason: "organization_lifecycle_unavailable",
    commercialState: null,
  };

  const showRevenueDashboard = account.isActive || account.hasLinkedRewardful;
  const revenueTourVariant = `${effectiveScope === "organization" ? "organization" : "personal"}-${showRevenueDashboard ? "active" : "setup"}`;

  const qrSrc = account.rewardfulReferralUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=16&color=000000&bgcolor=ffffff&data=${encodeURIComponent(account.rewardfulReferralUrl)}`
    : null;

  return (
    <>
      <motion.div
        data-partner-revenue-tour={revenueTourVariant}
        className={`min-h-screen bg-gradient-to-br ${BC_GRADIENT} pb-32 overflow-x-hidden`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
      >
        {/* Header (mobile only — desktop uses DesktopHeader) */}
        <MobileHeaderGuard>
          <div
            className={`fixed top-0 left-0 right-0 z-50 ${BC_HEADER}`}
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="px-4 py-3 flex items-center gap-3 max-w-2xl mx-auto">
              <button
                onClick={handleBack}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
              >
                <ArrowLeft className="h-4 w-4" />
                <BackNavigationLabel label={backLabel} />
              </button>
              <div className="flex-1 min-w-0">
                <h1 className="text-base font-bold text-white">{t("partnerOnboarding.centerTitle")}</h1>
                <p className="text-xs text-gray-300 truncate">
                  {account.organizationName ??
                    partnerRecord?.partnerName ??
                    (effectiveScope === "personal"
                      ? t("partnerOnboarding.affiliateDashboardFallback")
                      : t("partnerOnboarding.businessPartnerFallback"))}
                </p>
              </div>
            </div>
          </div>
        </MobileHeaderGuard>

        <div
          className="px-4 max-w-2xl mx-auto space-y-4"
          style={{ paddingTop: isDesktop ? "1.5rem" : "calc(env(safe-area-inset-top, 0px) + 5.5rem)" }}
        >

          {isDesktop && (
            <button
              onClick={handleBack}
              className="flex items-center gap-1.5 text-orange-400 text-sm font-medium mb-4"
            >
              <ArrowLeft className="h-4 w-4" />
              <BackNavigationLabel label={backLabel} />
            </button>
          )}

          <div className="flex justify-end">
            <WalkthroughPageButton />
          </div>

          {hasPersonalScope && hasOrganizationScope && (
            <div
              data-testid="affiliate-scope-switcher" data-walkthrough-target="revenue-scope"
              className="rounded-2xl bg-white/5 border border-white/15 p-3 space-y-2"
            >
              <p className="text-[11px] font-bold uppercase tracking-widest text-orange-400">
                {t("affiliateDashboardScope.switcherLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleScopeSwitch("personal")}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-colors ${
                    effectiveScope === "personal"
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  {t("affiliateDashboardScope.personalTab")}
                </button>
                <button
                  type="button"
                  onClick={() => handleScopeSwitch("organization")}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-colors ${
                    effectiveScope === "organization"
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  {t("affiliateDashboardScope.organizationTab")}
                </button>
              </div>
            </div>
          )}

          {/* ── SIMPLIFIED PARTNER & REVENUE WORKFLOW (PRE-ACTIVATION & ACTIVE) ── */}
          {(() => {
            const isPersonal = effectiveScope === "personal";
            const phase1 = account.academyProgression?.phase1;
            const phase2 = account.academyProgression?.phase2;
            const phase1Done = Boolean(phase1?.complete);
            const phase2Done = Boolean(phase2?.complete);
            const academyReady = Boolean(
              account.academyProgression?.summary?.coreComplete || (phase1Done && phase2Done),
            );
            const subscriptionVerified = isPersonal
              ? Boolean(account.personalEligibility?.enrollmentEligible ?? account.isActive)
              : organizationRewardfulLifecycle.setupAvailable || account.hasLinkedRewardful || account.isActive;
            const subscriptionVerificationPending =
              !isPersonal && organizationRewardfulLifecycle.reason === "stripe_verification_unavailable";
            const termsApproved = isPersonal
              ? true
              : account.commissionTermsStatus !== "pending_approval";
            const nextPhase1Route =
              account.academyProgression?.nextStep?.route && !phase1Done
                ? account.academyProgression.nextStep.route
                : "/academy/platform-mastery/lesson/lesson-01";

            const steps = [
              {
                key: "phase1",
                label: t("partnerOnboarding.stepPhase1"),
                done: phase1Done,
                status: phase1Done
                  ? t("partnerOnboarding.statusComplete")
                  : phase1 && phase1.completed > 0
                    ? t("partnerOnboarding.statusInProgress", { completed: phase1.completed, total: phase1.total || 9 })
                    : t("partnerOnboarding.statusNotStarted"),
              },
              {
                key: "phase2",
                label: t("partnerOnboarding.stepPhase2"),
                done: phase2Done,
                status: phase2Done
                  ? t("partnerOnboarding.statusComplete")
                  : phase2 && phase2.completed > 0
                    ? t("partnerOnboarding.statusInProgress", { completed: phase2.completed, total: phase2.total || 6 })
                    : t("partnerOnboarding.statusNotStarted"),
              },
              {
                key: "subscription",
                label: t("partnerOnboarding.stepEligibility"),
                done: subscriptionVerified,
                status: subscriptionVerified
                  ? t("partnerOnboarding.statusEligible")
                  : subscriptionVerificationPending
                    ? t("partnerOnboarding.statusVerificationPending")
                    : t("partnerOnboarding.statusActionNeeded"),
              },
            ];

            const canSubmitOrgSetup =
              !isPersonal &&
              organizationRewardfulLifecycle.state === "setup_available" &&
              account.canManage &&
              academyReady &&
              termsApproved;

            const canSubmitPersonalSetup =
              isPersonal &&
              !account.isActive &&
              !account.hasLinkedRewardful &&
              subscriptionVerified &&
              academyReady;

            const blockedReason = (() => {
              if (!phase1Done || !phase2Done) return t("partnerOnboarding.completeAcademyNotice");
              if (isPersonal) {
                return account.personalEligibility?.reason || "An active personal Pro or Clinical subscription is required before activating Rewardful.";
              }
              if (!account.canManage) {
                return "An organization owner or administrator must complete Rewardful setup.";
              }
              if (organizationRewardfulLifecycle.reason === "stripe_verification_unavailable") {
                return "Live Stripe payment verification is unavailable in this isolated runtime. Rewardful activation requires live subscription verification.";
              }
              if (organizationRewardfulLifecycle.reason === "onboarding_pilot_active") {
                return "Complete your 30-day organization pilot and qualifying paid subscription before activating Rewardful.";
              }
              if (organizationRewardfulLifecycle.state === "not_available") {
                return "An active, verified paid organization subscription (or authorized commercial arrangement) is required before activating Rewardful.";
              }
              if (!termsApproved) {
                return t("partnerOnboarding.termsPendingApprovalNotice");
              }
              return t("partnerOnboarding.setupRewardfulBlockedFooter");
            })();

            const programTitle = isPersonal
              ? t("partnerOnboarding.programStandardTitle")
              : hasVerifiedOrgTerms
                ? (account.organizationRewardfulTerms?.name || t("partnerOnboarding.programVerifiedTitle"))
                : t("partnerOnboarding.programFoundingTitle");

            return (
              <>
                {!showRevenueDashboard && (
                  <>
                    {/* 1. Get Started */}
                    <Card className="border-orange-500/30 bg-white/5" data-testid="partner-onboarding-checklist" data-walkthrough-target="revenue-get-started">
                      <CardLabel>{t("partnerOnboarding.eyebrow")}</CardLabel>
                      {!isPersonal && account.organizationName && (
                        <p className="text-base font-bold text-white mb-3" data-testid="active-organization-name">
                          {account.organizationName}
                        </p>
                      )}
                      <div className="space-y-2.5">
                        {steps.map((step) => (
                          <div
                            key={step.key}
                            className="flex items-center justify-between gap-3 rounded-xl bg-black/40 border border-white/10 px-3.5 py-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 border ${
                                  step.done
                                    ? "bg-green-500 border-green-500 text-white"
                                    : "border-orange-400/60 bg-orange-500/10"
                                }`}
                              >
                                {step.done && <Check className="h-2.5 w-2.5" />}
                              </span>
                              <span className="text-sm font-medium text-white truncate">{step.label}</span>
                            </div>
                            <span
                              className={`text-xs font-semibold shrink-0 ${
                                step.done ? "text-green-400" : "text-orange-300"
                              }`}
                            >
                              {step.status}
                            </span>
                          </div>
                        ))}
                      </div>

                      {!phase1Done && (
                        <button
                          type="button"
                          onClick={() => setLocation(nextPhase1Route)}
                          className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white active:scale-[0.98] transition-transform"
                        >
                          {t("partnerOnboarding.continuePhase1")}
                        </button>
                      )}
                      {phase1Done && !phase2Done && (
                        <button
                          type="button"
                          onClick={() => setLocation("/business-center/affiliate/marketing/certification")}
                          className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white active:scale-[0.98] transition-transform"
                        >
                          {t("partnerOnboarding.continuePhase2")}
                        </button>
                      )}
                      {isPersonal && !subscriptionVerified && hasOrganizationScope && (
                        <div
                          className="mt-4 rounded-xl border border-white/15 bg-black/40 p-3.5"
                          data-testid="personal-optional-org-notice"
                        >
                          <p className="text-xs font-semibold text-white">
                            {t("partnerOnboarding.personalOptionalForOrgTitle")}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-gray-200">
                            {t("partnerOnboarding.personalOptionalForOrgBody")}
                          </p>
                        </div>
                      )}
                      {academyReady && isPersonal && !subscriptionVerified && !hasOrganizationScope && (
                        <button
                          type="button"
                          onClick={() => setLocation("/pricing")}
                          className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white active:scale-[0.98] transition-transform"
                        >
                          {t("partnerOnboarding.upgradeToProCta")}
                        </button>
                      )}
                    </Card>

                    {/* 2. Set Up Rewardful — form always visible; submission disabled until all eligibility checks pass */}
                    <Card className="border-orange-500/30 bg-orange-500/10" data-testid="rewardful-setup-card" data-walkthrough-target="revenue-setup">
                      <CardLabel>{t("partnerOnboarding.setupRewardfulHeading")}</CardLabel>
                      <p className="text-xs leading-relaxed text-gray-200">
                        {t("partnerOnboarding.setupRewardfulIntro")}
                      </p>

                      {((!isPersonal && !canSubmitOrgSetup) || (isPersonal && !canSubmitPersonalSetup)) && (
                        <div
                          className="mt-4 rounded-xl border border-white/15 bg-black/50 p-3.5"
                          data-testid="rewardful-setup-blocker-banner"
                        >
                          <p className="text-xs font-semibold text-white">
                            {t("partnerOnboarding.activationUnavailableTitle", { defaultValue: "Rewardful is not linked yet" })}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-gray-200">{blockedReason}</p>
                        </div>
                      )}

                      {!isPersonal ? (
                        <div className="mt-4 space-y-3" data-testid="org-rewardful-setup-form">
                          <p className="text-xs font-bold uppercase tracking-wide text-orange-300">
                            Create New Rewardful Account
                          </p>
                          <div className="space-y-3">
                            <div>
                              <input
                                id="org-rewardful-contact-name"
                                value={organizationContactName}
                                onChange={(event) => {
                                  setOrganizationContactName(event.target.value);
                                  if (organizationSetupError) setOrganizationSetupError(null);
                                }}
                                autoComplete="name"
                                className="w-full rounded-xl border-2 border-orange-400/55 bg-black/65 px-3.5 py-2.5 text-sm text-white focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                              />
                              <label
                                htmlFor="org-rewardful-contact-name"
                                className="mt-1.5 block text-xs font-medium text-gray-200"
                              >
                                {t("partnerOnboarding.orgContactNameLabel")}
                              </label>
                            </div>
                            <div>
                              <input
                                id="org-rewardful-contact-email"
                                value={organizationContactEmail}
                                onChange={(event) => {
                                  setOrganizationContactEmail(event.target.value);
                                  if (organizationSetupError) setOrganizationSetupError(null);
                                }}
                                type="email"
                                autoComplete="email"
                                className="w-full rounded-xl border-2 border-orange-400/55 bg-black/65 px-3.5 py-2.5 text-sm text-white focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                              />
                              <label
                                htmlFor="org-rewardful-contact-email"
                                className="mt-1.5 block text-xs font-medium text-gray-200"
                              >
                                {t("partnerOnboarding.orgContactEmailLabel")}
                              </label>
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/15 bg-black/35 p-3.5 space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-orange-300">
                              {t("partnerOnboarding.termsHeading")}
                            </p>
                            {[
                              hasVerifiedOrgTerms
                                ? t("partnerOnboarding.termsOrgCommission", { rate: commissionRate, months: commissionMonths })
                                : t("partnerOnboarding.termsOrgPendingCommission"),
                              t("partnerOnboarding.termsMarketing"),
                              t("partnerOnboarding.termsOwnership"),
                            ].map((labelText, idx) => (
                              <label key={idx} className="flex items-start gap-2.5 text-xs text-white leading-relaxed cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={termsChecks[idx]}
                                  onChange={() => toggleTermCheck(idx)}
                                  className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
                                />
                                <span>{labelText}</span>
                              </label>
                            ))}
                          </div>
                          {organizationSetupError && (
                            <p
                              role="alert"
                              data-testid="org-rewardful-setup-error"
                              className="rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-200"
                            >
                              {organizationSetupError}
                            </p>
                          )}
                          <button
                            type="button"
                            disabled={
                              !canSubmitOrgSetup ||
                              organizationSetupLoading ||
                              !organizationContactName.trim() ||
                              !organizationContactEmail.trim() ||
                              !allTermsAccepted
                            }
                            onClick={() => completeOrganizationRewardfulAction(
                              "/api/affiliate/organization/setup",
                              {
                                contactName: organizationContactName.trim(),
                                email: organizationContactEmail.trim(),
                                termsAccepted: true,
                              },
                            )}
                            className="w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                          >
                            {organizationSetupLoading ? "Starting setup..." : "Set Up Partner & Revenue"}
                          </button>
                          <div className="border-t border-white/10 pt-3">
                            <p className="text-xs font-bold uppercase tracking-wide text-orange-300">
                              {t("partnerOnboarding.existingAccountTitle")}
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-gray-200">
                              {t("partnerOnboarding.existingAccountBody")}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3" data-testid="personal-rewardful-setup-card">
                          <div className="rounded-xl border border-white/15 bg-black/35 p-3.5 space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-orange-300">
                              {t("partnerOnboarding.termsHeading")}
                            </p>
                            {[
                              t("partnerOnboarding.termsPersonalCommission"),
                              t("partnerOnboarding.termsMarketing"),
                              t("partnerOnboarding.termsOwnership"),
                            ].map((labelText, idx) => (
                              <label key={idx} className="flex items-start gap-2.5 text-xs text-white leading-relaxed cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={termsChecks[idx]}
                                  onChange={() => toggleTermCheck(idx)}
                                  className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
                                />
                                <span>{labelText}</span>
                              </label>
                            ))}
                          </div>
                          <button
                            type="button"
                            disabled={!canSubmitPersonalSetup || personalActivateLoading || !allTermsAccepted}
                            onClick={activatePersonalRewardful}
                            className="w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                          >
                            {personalActivateLoading
                              ? t("partnerOnboarding.activating")
                              : t("partnerOnboarding.activatePersonalCta")}
                          </button>
                          <div className="border-t border-white/10 pt-3">
                            <p className="text-xs font-bold uppercase tracking-wide text-orange-300">
                              {t("partnerOnboarding.existingAccountTitle")}
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-gray-200">
                              {t("partnerOnboarding.existingAccountBody")}
                            </p>
                          </div>
                        </div>
                      )}
                    </Card>

                    {/* 3. Commission Program Summary (Verified Only) */}
                    <Card data-testid="commission-program-card" data-walkthrough-target="revenue-terms">
                      <CardLabel>{programTitle}</CardLabel>
                      <div className="grid grid-cols-2 gap-3 mt-2">
                        <div className="rounded-xl bg-black/40 border border-white/10 p-3.5">
                          <p className="text-xs text-gray-300">{t("partnerOnboarding.programCommissionLabel")}</p>
                          <p className="text-2xl font-black text-orange-400 mt-1">{commissionRate}%</p>
                        </div>
                        <div className="rounded-xl bg-black/40 border border-white/10 p-3.5">
                          <p className="text-xs text-gray-300">{t("partnerOnboarding.programDurationLabel")}</p>
                          <p className="text-2xl font-black text-white mt-1">
                            {t("partnerOnboarding.programMonthsValue", { months: commissionMonths })}
                          </p>
                        </div>
                      </div>
                      {!isPersonal && !hasVerifiedOrgTerms && (
                        <p className="mt-3 text-xs text-gray-300 leading-relaxed">
                          {t("partnerOnboarding.programSubjectToVerification")}
                        </p>
                      )}
                    </Card>
                  </>
                )}

                {!isPersonal && organizationRewardfulLifecycle.state === "setup_in_progress" && (
                  <Card className="border-orange-500/30 bg-orange-500/10">
                    <CardLabel>Rewardful setup</CardLabel>
                    <p className="text-sm font-bold text-white">Organization account linked</p>
                    <p className="mt-2 text-xs leading-relaxed text-gray-200">
                      {t("partnerOnboarding.setupInProgressBody")}
                    </p>
                    {account.hasLinkedRewardful && account.canManage && (
                      <button
                        onClick={openPortal}
                        disabled={portalLoading}
                        className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                      >
                        {portalLoading ? "Opening..." : "Open Rewardful Portal"}
                      </button>
                    )}
                  </Card>
                )}

                {needsRewardfulSetup && account.canManage && showRevenueDashboard && (
                  <Card className="border-orange-500/30 bg-orange-500/10">
                    <div className="flex items-start gap-3 mb-3">
                      <div className="h-9 w-9 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
                        <AlertTriangle className="h-4 w-4 text-orange-400" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white">Add your payout account</p>
                        <p className="text-xs text-gray-200 mt-0.5 leading-relaxed">
                          {t("partnerOnboarding.addPayoutAccountBody")}
                        </p>
                      </div>
                    </div>
                    {isDesktop ? (
                      <button
                        onClick={openPortal}
                        disabled={portalLoading}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-orange-600 text-white font-bold text-sm active:scale-[0.98] transition-all disabled:opacity-60"
                      >
                        <ExternalLink className="h-4 w-4" />
                        {portalLoading ? "Opening..." : "Open Rewardful Portal"}
                      </button>
                    ) : (
                      <button
                        onClick={copyDesktopUrl}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-white/10 text-white text-xs font-semibold active:scale-[0.98] transition-all"
                      >
                        {copiedDesktopUrl ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedDesktopUrl ? "Link Copied!" : t("partnerOnboarding.copyPageLinkDesktop")}
                      </button>
                    )}
                  </Card>
                )}

                {showRevenueDashboard && (
                  <>
                    {/* My Referral Link, Promo Code, QR Code & Organization Offers */}
                    <Card delay={0.05}>
                      <div className="flex items-center gap-3 mb-3">
                        <div className="h-8 w-8 rounded-lg bg-orange-500/20 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
                          <Link2 className="h-4 w-4 text-orange-400" />
                        </div>
                        <CardLabel>{t("partnerOnboarding.myReferralLinkLabel")}</CardLabel>
                      </div>

                      {account.rewardfulReferralUrl && (
                        <>
                          <div data-walkthrough-target="revenue-referral" className="mb-3">
                            <div className="rounded-xl bg-white/10 border border-white/10 p-3 mb-2">
                              <p className="font-mono text-xs text-gray-200 break-all leading-relaxed">
                                {account.rewardfulReferralUrl}
                              </p>
                              {account.rewardfulReferralToken && (
                                <p className="text-xs text-gray-300 mt-1.5">
                                  {t("partnerOnboarding.referralTokenLabel")}{" "}
                                  <span className="text-orange-400 font-bold">{account.rewardfulReferralToken}</span>
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={copyLink}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm transition-all active:scale-[0.97]"
                                style={{
                                  backgroundColor: copied ? "rgba(34,197,94,0.15)" : "rgb(234,88,12)",
                                  color: copied ? "rgb(74,222,128)" : "white",
                                  border: copied ? "1px solid rgba(34,197,94,0.3)" : "none",
                                }}
                              >
                                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                {copied ? "Copied!" : "Copy Link"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowInvite(true)}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 text-white font-semibold text-sm active:scale-[0.97] transition-all"
                              >
                                <Send className="h-4 w-4" />
                                {t("partnerOnboarding.inviteSomeoneCta")}
                              </button>
                            </div>
                          </div>

                          {/* My Promo Code — when assigned */}
                          {partnerRecord?.promoCode && (
                            <div data-walkthrough-target="revenue-promo" className="mb-3 pt-3 border-t border-white/10">
                              <p className="text-xs text-gray-300 mb-1.5">{t("partnerOnboarding.myPromoCodeLabel")}</p>
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-black text-orange-400 tracking-widest">{partnerRecord.promoCode}</p>
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(partnerRecord!.promoCode!).then(() => {
                                      setCopiedPromo(true);
                                      setTimeout(() => setCopiedPromo(false), 2000);
                                    });
                                  }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
                                >
                                  {copiedPromo ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
                                  {copiedPromo ? "Copied!" : "Copy"}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* My QR Code */}
                          <div data-walkthrough-target="revenue-qr" className="pt-3 border-t border-white/10">
                            <p className="text-xs text-gray-300 mb-1.5">{t("partnerOnboarding.myQrCodeLabel")}</p>
                            <button
                              onClick={() => setShowQR((v) => !v)}
                              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 text-white font-semibold text-sm active:scale-[0.97] transition-all"
                            >
                              <QrCode className="h-4 w-4" />
                              {showQR ? "Hide QR" : "Show QR Code"}
                            </button>
                          </div>

                          <AnimatePresence>
                            {showQR && qrSrc && (
                              <motion.div
                                className="mt-4 flex flex-col items-center gap-3"
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                              >
                                <div className="rounded-2xl bg-white p-3 inline-block shadow-xl border border-white/10">
                                  <img
                                    src={qrSrc}
                                    alt="Referral QR Code"
                                    className="w-48 h-48 block"
                                    loading="lazy"
                                  />
                                </div>
                                <button
                                  onClick={downloadQR}
                                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 text-white font-semibold text-sm active:scale-[0.97] transition-all"
                                >
                                  <Download className="h-4 w-4" />
                                  Download QR Code
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* Organization Offers — business accounts only */}
                          {!isPersonal && (
                            <div data-walkthrough-target="revenue-offers" className="mt-4 pt-4 border-t border-white/10">
                              <p className="text-xs font-bold text-white mb-1">Business Offer Links</p>
                              <p className="text-xs leading-relaxed text-gray-300 mb-3">
                                Reusable links that grant server-authorized complimentary access while preserving this organization’s Rewardful attribution.
                              </p>
                              {businessOffers.length > 0 ? (
                                <div className="space-y-2">
                                  {businessOffers.map((offer) => (
                                    <div key={offer.id} className="rounded-xl bg-white/5 border border-white/10 p-3">
                                      <div className="flex items-center justify-between gap-3">
                                        <div>
                                          <p className="text-sm font-bold text-white">{offer.name}</p>
                                          <p className="text-xs text-gray-300">{offer.status === "active" ? "Reusable public offer" : "Revoked"}</p>
                                        </div>
                                        <div className="flex gap-2">
                                          <button
                                            type="button"
                                            disabled={offer.status !== "active"}
                                            onClick={() => copyOfferLink(offer)}
                                            className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                          >
                                            {copiedOfferId === offer.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                            {copiedOfferId === offer.id ? "Copied" : "Copy Link"}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={offer.status !== "active"}
                                            onClick={() => setQrOfferId((current) => current === offer.id ? null : offer.id)}
                                            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                          >
                                            <QrCode className="h-3.5 w-3.5" />
                                            {qrOfferId === offer.id ? "Hide QR" : "QR Code"}
                                          </button>
                                        </div>
                                      </div>
                                      {qrOfferId === offer.id && offer.status === "active" && (
                                        <div className="mt-3 border-t border-white/10 pt-3 flex flex-col items-center gap-2">
                                          <div className="rounded-xl bg-white p-2">
                                            <img
                                              src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=16&color=000000&bgcolor=ffffff&data=${encodeURIComponent(absoluteOfferUrl(offer))}`}
                                              alt={`${offer.name} QR Code`}
                                              className="h-40 w-40"
                                              loading="lazy"
                                            />
                                          </div>
                                          <p className="text-center text-xs text-gray-300">
                                            Scans open this exact {offer.trialDays}-day Business Offer Link.
                                          </p>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="rounded-xl bg-white/5 border border-white/10 p-3 text-xs text-gray-300">
                                  {t("partnerOnboarding.noBusinessOfferLinks")}
                                </p>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </Card>

                    {/* Analytics & Commissions */}
                    <Card delay={0.1} data-testid="rewardful-analytics-card" data-walkthrough-target="revenue-analytics">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="h-8 w-8 rounded-lg bg-orange-500/20 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
                          <BarChart2 className="h-4 w-4 text-orange-400" />
                        </div>
                        <CardLabel>{t("partnerOnboarding.analyticsHeading")}</CardLabel>
                      </div>
                      <p className="text-xs text-gray-200 leading-relaxed">
                        {t("partnerOnboarding.analyticsActiveBody")}
                      </p>
                      {account.hasLinkedRewardful && account.canManage && (
                        <button
                          type="button"
                          onClick={openPortal}
                          disabled={portalLoading}
                          className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-orange-600 text-white font-bold text-xs active:scale-[0.98] transition-all disabled:opacity-60"
                        >
                          <ExternalLink className="h-4 w-4" />
                          {portalLoading ? "Opening..." : t("partnerOnboarding.openAnalyticsCta")}
                        </button>
                      )}
                    </Card>

                    {/* Get Paid */}
                    <Card delay={0.14} data-walkthrough-target="revenue-payouts">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="h-8 w-8 rounded-lg bg-orange-500/20 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
                          <ExternalLink className="h-4 w-4 text-orange-400" />
                        </div>
                        <CardLabel>Get Paid</CardLabel>
                      </div>
                      <RewardfulPayoutGuidance
                        hasLinkedRewardful={account.hasLinkedRewardful}
                        canManage={account.canManage}
                        loading={portalLoading}
                        onOpenRewardful={openPortal}
                        onOpenPartnerRevenue={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                      />
                    </Card>

                    {/* Verified Commission Summary */}
                    <Card delay={0.18} data-testid="commission-program-card" data-walkthrough-target="revenue-terms">
                      <CardLabel>{programTitle}</CardLabel>
                      <div className="grid grid-cols-2 gap-3 mt-2">
                        <div className="rounded-xl bg-black/40 border border-white/10 p-3.5">
                          <p className="text-xs text-gray-300">{t("partnerOnboarding.programCommissionLabel")}</p>
                          <p className="text-2xl font-black text-orange-400 mt-1">{commissionRate}%</p>
                        </div>
                        <div className="rounded-xl bg-black/40 border border-white/10 p-3.5">
                          <p className="text-xs text-gray-300">{t("partnerOnboarding.programDurationLabel")}</p>
                          <p className="text-2xl font-black text-white mt-1">
                            {t("partnerOnboarding.programMonthsValue", { months: commissionMonths })}
                          </p>
                        </div>
                      </div>
                    </Card>
                  </>
                )}
              </>
            );
          })()}
        </div>
      </motion.div>

      {/* Invite Someone Modal */}
      <AnimatePresence>
        {showInvite && (
          <motion.div
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => { if (e.target === e.currentTarget) setShowInvite(false); }}
          >
            <motion.div
              className="w-full max-w-sm bg-[#111] border border-orange-500/30 rounded-3xl overflow-hidden"
              initial={{ opacity: 0, y: 40, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 40, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-orange-500/20 border border-orange-500/30">
                    <Users className="h-4 w-4 text-orange-400" />
                  </div>
                  <h2 className="text-base font-bold text-white">{t("partnerOnboarding.inviteSomeoneCta")}</h2>
                </div>
                <button
                  onClick={() => setShowInvite(false)}
                  className="p-1.5 rounded-xl bg-black/40 text-white/60 active:scale-[0.95] transition-transform"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="px-5 text-xs text-white/50 leading-relaxed mb-4">
                We'll send them a personal invitation with your referral link.
              </p>

              <div className="px-5 space-y-3 pb-5">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-white/40 uppercase tracking-widest">Their Name</label>
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Jane Smith"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-sm placeholder-white/20 focus:outline-none focus:border-orange-500/50"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-white/40 uppercase tracking-widest">Their Email</label>
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="jane@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-sm placeholder-white/20 focus:outline-none focus:border-orange-500/50"
                  />
                </div>

                <button
                  onClick={sendInvite}
                  disabled={inviteSending || !inviteName.trim() || !inviteEmail.trim()}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-orange-600 text-white font-bold text-sm active:scale-[0.98] transition-all disabled:opacity-50 mt-2"
                >
                  {inviteSending ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {inviteSending ? "Sending..." : "Send Invitation"}
                </button>

                <button
                  onClick={() => setShowInvite(false)}
                  className="w-full py-2.5 text-white/40 font-medium text-sm active:scale-[0.97] transition-transform"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
