import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PillButton } from "@/components/ui/pill-button";
import { getTutorialVideo, type TutorialFeature } from "@/lib/tutorialVideoRegistry";

const HOW_BUILDERS_WORK_VIDEO = "https://youtube.com/shorts/g85Pkiywrpk?feature=share";

interface HowThisWorksLinkProps {
  featureKey?: TutorialFeature;
  videoUrl?: string;
  label?: string;
  labelKey?: "tutorialControl.howItWorks";
  inline?: boolean;
  className?: string;
}

export function HowThisWorksLink({
  featureKey,
  videoUrl,
  label,
  labelKey,
  inline = false,
  className = "",
}: HowThisWorksLinkProps) {
  const { t } = useTranslation();
  const caption = labelKey
    ? t(labelKey, { defaultValue: "How It Works" })
    : label ?? t("tutorialControl.builderTutorial", { defaultValue: "Builder Tutorial" });
  const accessibleLabel = t("tutorialControl.watchTutorial", {
    label: caption, defaultValue: `Watch tutorial: ${caption}`,
  });
  // Feature-keyed links never fall back to a shared video: missing links stay
  // hidden until the correct feature-specific tutorial is supplied.
  const resolvedVideoUrl = featureKey
    ? getTutorialVideo(featureKey)
    : videoUrl ?? HOW_BUILDERS_WORK_VIDEO;
  if (!resolvedVideoUrl) return null;

  const handleClick = () => {
    window.open(resolvedVideoUrl, "_blank", "noopener,noreferrer");
  };

  if (inline) {
    return (
      <PillButton data-walkthrough-target="how-it-works"
        active
        variant="emerald"
        onClick={handleClick}
        aria-label={accessibleLabel}
        title={accessibleLabel}
        type="button"
        className={`!h-8 !min-h-0 shrink-0 gap-1.5 px-2.5 text-xs ${className}`}
      >
        <Play className="h-3 w-3 fill-white shrink-0" />
        <span className="hidden sm:inline">{caption}</span>
      </PillButton>
    );
  }

  return (
    <div className={`inline-flex shrink-0 flex-col items-center gap-1 ${className}`}>
      <PillButton data-walkthrough-target="how-it-works"
        active
        variant="emerald"
        onClick={handleClick}
        aria-label={accessibleLabel}
        title={accessibleLabel}
        type="button"
        className="!h-11 !w-11 !min-h-[44px] !min-w-[44px] shrink-0 p-0"
      >
        <Play className="h-3 w-3 fill-white" />
      </PillButton>
      <span className="hidden text-xs font-semibold text-white/70 tracking-wide sm:block">
        {caption}
      </span>
    </div>
  );
}
