/**
 * SharePanel — Desktop fallback share modal
 *
 * Shown when navigator.share is unavailable (Chrome/Firefox on Mac/Windows).
 * Provides: Copy Link, Email, Copy Recipe text.
 */

import { useState } from "react";
import { Copy, Mail, FileText, Check, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalCloseButton } from "@/components/ui/modal-close-button";

interface SharePanelProps {
  open: boolean;
  onClose: () => void;
  shareUrl: string | null;
  mealName: string;
  shareText: string; // full formatted recipe text
}

export default function SharePanel({ open, onClose, shareUrl, mealName, shareText }: SharePanelProps) {
  const [copiedLink, setCopiedLink]   = useState(false);
  const [copiedRecipe, setCopiedRecipe] = useState(false);
  const { t } = useTranslation();
  const [emailOptionsOpen, setEmailOptionsOpen] = useState(false);
  const [emailLaunchAttempted, setEmailLaunchAttempted] = useState(false);

  if (!open) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl ?? "");
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // fallback: select + execCommand
      const el = document.createElement("textarea");
      el.value = shareUrl ?? "";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const copyRecipe = async () => {
    const full = shareText;
    try {
      await navigator.clipboard.writeText(full);
      setCopiedRecipe(true);
      setTimeout(() => setCopiedRecipe(false), 2000);
    } catch {
      const el = document.createElement("textarea");
      el.value = full;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedRecipe(true);
      setTimeout(() => setCopiedRecipe(false), 2000);
    }
  };

  // Both open the person's own app with the whole recipe filled in.
  const emailShare = () => {
    setEmailLaunchAttempted(true);
    window.location.href = `mailto:?subject=${encodeURIComponent(mealName)}&body=${encodeURIComponent(shareText)}`;
  };

  const webEmailShare = (provider: "gmail" | "outlook") => {
    const subject = encodeURIComponent(mealName);
    const body = encodeURIComponent(shareText);

    const url = provider === "gmail"
      ? `https://mail.google.com/mail/?view=cm&fs=1&tf=cm&su=${subject}&body=${body}`
      : `https://outlook.live.com/mail/deeplink/compose?subject=${subject}&body=${body}`;

    window.open(url, "_blank", "noopener,noreferrer");
  };

  const textShare = () => {
    window.location.href = `sms:?&body=${encodeURIComponent(shareText)}`;
  };

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      {/* Panel */}
      <div
        className="w-full sm:max-w-sm bg-neutral-900 border border-white/10 rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-white font-semibold text-base">{t("mealShare.title")}</h2>
          <ModalCloseButton
            onClick={onClose}
          />
        </div>
        <p className="text-white/50 text-sm mb-5 truncate">{mealName}</p>

        {/* Share link display */}
        {shareUrl && (
          <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 mb-4">
            <span className="text-white/50 text-xs truncate flex-1">{shareUrl}</span>
          </div>
        )}

        {/* Actions */}
        <div className="space-y-2">
          <ShareAction
            icon={<Mail className="w-4 h-4" />}
            label={t("mealShare.email")}
            onClick={() => setEmailOptionsOpen(value => !value)}
          />

          {emailOptionsOpen && (
            <div className="rounded-xl border border-white/15 bg-white/5 p-3 space-y-2">
              <ShareAction
                icon={<Mail className="w-4 h-4" />}
                label={t("mealShare.defaultEmailApp")}
                onClick={emailShare}
              />
              <ShareAction
                icon={<Mail className="w-4 h-4" />}
                label={t("mealShare.gmailWeb")}
                onClick={() => webEmailShare("gmail")}
              />
              <ShareAction
                icon={<Mail className="w-4 h-4" />}
                label={t("mealShare.outlookWeb")}
                onClick={() => webEmailShare("outlook")}
              />
              {emailLaunchAttempted && (
                <p role="status" className="text-sm text-white leading-relaxed">
                  {t("mealShare.emailLaunchStatus")}
                </p>
              )}

              <details className="rounded-lg border border-white/15 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-orange-300">
                  {t("mealShare.emailSetupHelp")}
                </summary>

                <div className="mt-3 space-y-3 text-sm text-white">
                  <p>{t("mealShare.emailSetupMac")}</p>
                  <p>{t("mealShare.emailSetupWindows")}</p>
                </div>
              </details>

              <p className="text-sm text-white leading-relaxed">
                {t("mealShare.emailFallback")}
              </p>
            </div>
          )}
          <ShareAction icon={<MessageSquare className="w-4 h-4" />} label={t("mealShare.textMessage")} onClick={textShare} />
          <ShareAction
            icon={copiedRecipe ? <Check className="w-4 h-4 text-green-400" /> : <FileText className="w-4 h-4" />}
            label={copiedRecipe ? t("mealShare.recipeCopied") : t("mealShare.copyRecipe")}
            onClick={copyRecipe}
            highlight={copiedRecipe}
          />
          {shareUrl && (
            <ShareAction
              icon={copiedLink ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
              label={copiedLink ? t("mealShare.linkCopied") : t("mealShare.copyLink")}
              onClick={copyLink}
              highlight={copiedLink}
            />
          )}
        </div>

        <Button
          variant="ghost"
          className="w-full mt-4 text-white/40 hover:text-white/60 text-sm"
          onClick={onClose}
        >
          {t("mealShare.cancel")}
        </Button>
      </div>
    </div>
  );
}

function ShareAction({
  icon,
  label,
  onClick,
  highlight,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  highlight?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border transition-all text-left ${
        highlight
          ? "bg-green-500/10 border-green-500/30 text-green-300"
          : "bg-white/5 border-white/10 text-white/80 hover:bg-white/10 hover:border-white/20"
      }`}
    >
      <span className={highlight ? "text-green-400" : "text-white/50"}>{icon}</span>
      <span className="text-sm font-medium">{label}</span>
    </button>
  );
}
