import { useReleaseNotice } from "@/hooks/useReleaseNotice";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import React from "react";
import { Settings } from "lucide-react";

interface HubControlIconProps {
  size?: "sm" | "md" | "lg";
  accountId?: string;
}

export function HubControlIcon({ size = "md", accountId }: HubControlIconProps) {
  const { pending } = useReleaseNotice(accountId);
  const { t } = useConsumerCopy();
  const wrapperSize =
    size === "sm" ? "h-8 w-8" : size === "lg" ? "h-14 w-14" : "h-11 w-11";
  const iconSize =
    size === "sm" ? "h-4 w-4" : size === "lg" ? "h-7 w-7" : "h-5 w-5";

  return (
    <div
      className={[
        wrapperSize,
        "relative",
        "rounded-full",
        "bg-orange-500/10",
        "border",
        "border-orange-500/25",
        "backdrop-blur-lg",
        "flex",
        "items-center",
        "justify-center",
        "shadow-[0_0_20px_rgba(0,0,0,0.65)]",
      ].join(" ")}
    >
      <Settings className={`${iconSize} text-orange-400`} strokeWidth={1.9} />
      {pending && (
        <span
          data-testid="hub-release-indicator"
          className="absolute -top-0.5 -right-0.5 flex h-3 w-3"
        >
          <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-red-600" />
          <span className="sr-only">{t("What's new")}</span>
        </span>
      )}
    </div>
  );
}
