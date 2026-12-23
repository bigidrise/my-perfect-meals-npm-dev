import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Copy,
  Download,
  CheckCircle2,
  Loader2,
  QrCode,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";

interface PartnerProfile {
  hasPartnerAccount: boolean;
  partnerName?: string;
  promoCode?: string | null;
  promoCodeSecondary?: string | null;
  customerDiscount?: number | null;
  referralUrl?: string | null;
  brandingMode?: string;
  status?: string;
  scope?: "personal" | "organization";
  commercialAuthorized?: boolean;
  commercialCode?: string;
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <button
      onClick={copy}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-medium transition-colors active:scale-[0.97]"
    >
      {copied ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {copied ? t("referralTools.copied") : (label ?? t("referralTools.copy"))}
    </button>
  );
}

export default function ReferralTools(
  { scope }: { scope?: "personal" | "organization" }
) {
  const scopeQuery = scope ? `?scope=${scope}` : "";
  const { toast } = useToast();
  const { t } = useTranslation();
  const [profile, setProfile] = useState<PartnerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    setLoading(true);
    setProfile(null);
    setLoadError(null);
    setQrSrc(null);
    setQrLoading(false);

    async function loadProfile() {
      try {
        const res = await fetch(apiUrl(`/api/marketing-center/profile${scopeQuery}`), {
          headers: getAuthHeaders(),
          credentials: "include",
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(typeof body?.code === "string" ? body.code : "PROFILE_LOAD_FAILED");
        }
        const data: PartnerProfile = await res.json();
        if (controller.signal.aborted) return;
        if ((data.scope !== "personal" && data.scope !== "organization") || (scope && data.scope !== scope)) {
          throw new Error("INVALID_AFFILIATE_SCOPE");
        }
        setProfile(data);
        setLoading(false);
        if (data.commercialAuthorized === true && data.hasPartnerAccount && (data.referralUrl || data.promoCode)) {
          setQrLoading(true);
          try {
            const qr = await fetch(apiUrl(`/api/marketing-center/qr?format=png&scope=${data.scope}`), {
              headers: getAuthHeaders(),
              credentials: "include",
              signal: controller.signal,
            });
            if (qr.ok) {
              const blob = await qr.blob();
              if (!controller.signal.aborted) {
                objectUrl = URL.createObjectURL(blob);
                setQrSrc(objectUrl);
              }
            }
          } catch {
            // QR preview failure does not block referral tools.
          } finally {
            if (!controller.signal.aborted) setQrLoading(false);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : "PROFILE_LOAD_FAILED");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadProfile();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [scope, scopeQuery]);

  async function downloadQr(format: "png" | "svg") {
    if (profile?.commercialAuthorized !== true || (profile.scope !== "personal" && profile.scope !== "organization")) return;
    try {
      const response = await fetch(
        apiUrl(`/api/marketing-center/qr?format=${format}&download=1&scope=${profile.scope}`),
        {
          headers: getAuthHeaders(),
          credentials: "include",
        },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const objectUrl = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `referral-qr.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
      toast({ description: t("referralTools.downloading", { format: format.toUpperCase() }) });
    } catch {
      toast({
        variant: "destructive",
        description: t("referralTools.downloadFailed"),
      });
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-5 w-5 text-orange-400 animate-spin" />
      </div>
    );
  }

  if (loadError || !profile?.hasPartnerAccount || profile.commercialAuthorized !== true) {
    const message = loadError
      ? t(`affiliateErrors.${loadError}`, { defaultValue: t("referralTools.loadFailed") })
      : profile?.commercialCode
        ? t(`affiliateErrors.${profile.commercialCode}`, { defaultValue: t("referralTools.activationRequired") })
        : t("referralTools.activationRequired");
    return (
      <div className="rounded-2xl bg-black/40 border border-white/10 p-5 text-center">
        <QrCode className="h-8 w-8 text-orange-400 mx-auto mb-3" />
        <p className="text-white font-semibold text-base mb-2">{t("referralTools.unavailable")}</p>
        <p className="text-white text-sm leading-relaxed">{message}</p>
      </div>
    );
  }

  const hasAnyTool = profile.promoCode || profile.referralUrl;

  return (
    <div className="space-y-4">
      {/* Promo Code */}
      {profile.promoCode && (
        <div className="rounded-2xl bg-black/40 border border-white/10 p-5">
          <p className="text-xs text-white uppercase tracking-wider font-semibold mb-2">
            {t("referralTools.promoCode")}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-2xl font-bold text-white tracking-wider">
              {profile.promoCode}
            </span>
            <CopyButton text={profile.promoCode} label={t("referralTools.copyCode")} />
          </div>
          {profile.customerDiscount != null && (
            <p className="text-xs text-orange-300/80 mt-2">
              {t("referralTools.customerDiscount", { discount: profile.customerDiscount })}
            </p>
          )}

        </div>
      )}

      {/* Referral Link */}
      {profile.referralUrl && (
        <div className="rounded-2xl bg-black/40 border border-white/10 p-5">
          <p className="text-xs text-white uppercase tracking-wider font-semibold mb-2">
            {t("referralTools.referralLink")}
          </p>
          <p className="text-sm text-white break-all mb-3 font-mono leading-relaxed">
            {profile.referralUrl}
          </p>
          <CopyButton text={profile.referralUrl} label={t("referralTools.copyLink")} />

        </div>
      )}

      {/* QR Code */}
      {(profile.referralUrl || profile.promoCode) && (
        <div className="rounded-2xl bg-black/40 border border-white/10 p-5">
          <p className="text-xs text-white uppercase tracking-wider font-semibold mb-3">
            {t("referralTools.qrCode")}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            {/* Preview */}
            <div className="w-32 h-32 rounded-xl bg-white flex items-center justify-center flex-shrink-0 overflow-hidden">
              {qrLoading ? (
                <Loader2 className="h-6 w-6 text-gray-400 animate-spin" />
              ) : qrSrc ? (
                <img
                  src={qrSrc}
                  alt={t("referralTools.qrAlt")}
                  className="w-full h-full object-contain p-1"
                />
              ) : (
                <QrCode className="h-10 w-10 text-gray-300" />
              )}
            </div>

            {/* Downloads */}
            <div className="flex-1 flex flex-col gap-2">
              <button
                onClick={() => downloadQr("png")}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-orange-500/20 border border-orange-500/30 text-orange-300 text-xs font-semibold hover:bg-orange-500/30 transition-colors active:scale-[0.97]"
              >
                <Download className="h-3.5 w-3.5" />
                {t("referralTools.downloadPng")}
              </button>
              <button
                onClick={() => downloadQr("svg")}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/10 border border-white/15 text-white text-xs font-semibold hover:bg-white/15 transition-colors active:scale-[0.97]"
              >
                <Download className="h-3.5 w-3.5" />
                {t("referralTools.downloadSvg")}
              </button>

            </div>
          </div>

        </div>
      )}

      {!hasAnyTool && (
        <div className="text-center py-8">
          <p className="text-white text-sm">{t("referralTools.noTools")}</p>

        </div>
      )}
    </div>
  );
}
