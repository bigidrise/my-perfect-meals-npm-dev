import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { ArrowLeft } from "lucide-react";

interface AcademyBackButtonProps {
  onClick: () => void;
  label?: string;
  className?: string;
  /** On-page orange text link, without a background or border. */
  plain?: boolean;
  "data-testid"?: string;
}

/**
 * Shared top-level navigation control for Academy and certification pages.
 * Keep this inline with the Business Suite's dark, compact navigation style.
 */
export function AcademyBackButton({
  onClick,
  label = "Back",
  className = "",
  plain = false,
  "data-testid": dataTestId,
}: AcademyBackButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={dataTestId}
      className={plain
        ? `inline-flex items-center gap-1.5 bg-transparent py-2 text-sm font-medium text-orange-400 active:scale-[0.98] ${className}`
        : `inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-white bg-black/60 hover:bg-black/80 border border-white/20 backdrop-blur-sm transition-colors shadow-lg active:scale-[0.98] ${className}`}
    >
      <ArrowLeft className="h-4 w-4" />
      <BackNavigationLabel label={label} />
    </button>
  );
}