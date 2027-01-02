import { ChevronLeft, ChevronRight } from "lucide-react";

export function WeekNavigationChevron({
  direction,
}: {
  direction: "left" | "right";
}) {
  const Icon = direction === "left"
    ? ChevronLeft
    : ChevronRight;

  return (
    <Icon
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-orange-400"
      strokeWidth={2.5}
    />
  );
}

export const WEEK_NAVIGATION_BUTTON_STYLES =
  "inline-flex items-center justify-center shrink-0 !min-h-[44px] !min-w-[44px] !p-0 !rounded-full !bg-transparent !border-0 !shadow-none !animate-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400";
