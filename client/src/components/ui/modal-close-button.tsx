import { forwardRef, type ButtonHTMLAttributes } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** The one close control for pop-ups: a small red "Close" pill. */
export const ModalCloseButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function ModalCloseButton({ className, children: _children, ...props }, ref) {
    const { t } = useTranslation();
    return (
      <button
        ref={ref}
        type="button"
        {...props}
        className={cn(
          "!min-h-0 !min-w-0 inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-red-400/60 bg-red-600 px-3 py-1 text-[11px] font-semibold leading-4 text-white touch-manipulation active:scale-95 disabled:pointer-events-none disabled:opacity-50",
          className,
        )}
      >
        {t("common.close")}
      </button>
    );
  },
);
