import React from "react";

interface CarbSplitSubtextProps {
  starchy: number | string;
  fibrous: number | string;
  compact?: boolean;
}

/**
 * Shared starchy / fibrous carbohydrate breakdown rendered inside the Carbs
 * macro tile across meal and beverage cards. Uses explicit stacked labels
 * ("Starch" / "Fibrous") instead of "S" / "F" shorthand so users immediately
 * understand each number.
 */
export function CarbSplitSubtext({
  starchy,
  fibrous,
  compact = false,
}: CarbSplitSubtextProps) {
  const starchyDisplay = typeof starchy === "number" ? Number(starchy.toFixed(1)) : starchy;
  const fibrousDisplay = typeof fibrous === "number" ? Number(fibrous.toFixed(1)) : fibrous;

  return (
    <div
      className={
        compact
          ? "mt-1 flex items-center justify-center gap-2 leading-tight"
          : "mt-1.5 flex items-center justify-center gap-2.5 leading-tight"
      }
    >
      <div className="flex flex-col items-center">
        <span className={compact ? "text-[11px] font-semibold text-amber-300" : "text-xs font-semibold text-amber-300"}>
          {starchyDisplay}
        </span>
        <span className="text-[10px] font-normal text-white/75">Starch</span>
      </div>
      <span className="text-white/30 text-xs">/</span>
      <div className="flex flex-col items-center">
        <span className={compact ? "text-[11px] font-semibold text-green-300" : "text-xs font-semibold text-green-300"}>
          {fibrousDisplay}
        </span>
        <span className="text-[10px] font-normal text-white/75">Fibrous</span>
      </div>
    </div>
  );
}
