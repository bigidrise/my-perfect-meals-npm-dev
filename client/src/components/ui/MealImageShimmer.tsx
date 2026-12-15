import { cn } from "@/lib/utils";

interface MealImageShimmerProps {
  className?: string;
  label?: string;
}

/**
 * Shared diagonal light-sweep shimmer for all meal, beverage, and restaurant
 * image cards while an image is generating or decoding.
 *
 * Uses `.mpm-image-shimmer` (independent of global `.animate-pulse` suppression)
 * and keeps `animate-pulse` as a semantic marker for existing regression tests.
 */
export function MealImageShimmer({
  className,
  label = "Loading image…",
}: MealImageShimmerProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn(
        "mpm-image-shimmer animate-pulse relative overflow-hidden",
        className,
      )}
    >
      <span className="sr-only">{label}</span>
    </div>
  );
}
