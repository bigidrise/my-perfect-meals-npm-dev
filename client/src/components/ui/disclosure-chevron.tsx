import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface DisclosureChevronProps {
  expanded?: boolean;
  className?: string;
}

/** Shared MPM visual standard for expandable sections. */
export function DisclosureChevron({
  expanded = false,
  className,
}: DisclosureChevronProps) {
  return (
    <ChevronDown
      aria-hidden="true"
      strokeWidth={2.5}
      className={cn(
        "h-5 w-5 shrink-0 text-orange-400 transition-transform duration-200",
        expanded && "rotate-180",
        className
      )}
    />
  );
}
