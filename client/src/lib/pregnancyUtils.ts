import { derivePregnancyStage } from "@shared/pregnancyStage";

export interface PregnancyStatus {
  stage: string;
  weekOfPregnancy: number | null;
  label: string;
  emoji: string;
  nextMilestone: string | null;
  dueDate: string | null;
  symptoms: string[];
  trackingMode: string;
  isBreastfeeding: boolean;
}

export const PREGNANCY_STAGE_META: Record<string, { label: string; emoji: string }> = {
  "trying-to-conceive": { label: "Trying to Conceive", emoji: "🌸" },
  "trimester-1":        { label: "First Trimester",    emoji: "🌱" },
  "trimester-2":        { label: "Second Trimester",   emoji: "🌿" },
  "trimester-3":        { label: "Third Trimester",    emoji: "🌺" },
  "breastfeeding":      { label: "Breastfeeding",      emoji: "🤱" },
  "postpartum":         { label: "Postpartum",         emoji: "🩷" },
};

type MilestoneTranslator = (key: string, count?: number) => string;

function computeNextMilestone(
  week: number,
  stage: string,
  translate?: MilestoneTranslator,
): string | null {
  if (stage === "trimester-1") {
    const w = 14 - week;
    if (w <= 0) return null;
    return translate ? translate("pregnancyPage.secondTrimester", w) : `Second Trimester begins in ${w} week${w === 1 ? "" : "s"}`;
  }
  if (stage === "trimester-2") {
    const w = 28 - week;
    if (w <= 0) return null;
    return translate ? translate("pregnancyPage.thirdTrimester", w) : `Third Trimester begins in ${w} week${w === 1 ? "" : "s"}`;
  }
  if (stage === "trimester-3") {
    const w = 40 - week;
    if (w <= 0) return translate ? translate("pregnancyPage.dueAnyDay") : "Due any day";
    return translate ? translate("pregnancyPage.dueIn", w) : `Due in ${w} week${w === 1 ? "" : "s"}`;
  }
  return null;
}

export function derivePregnancyStatus(user: any, translate?: MilestoneTranslator): PregnancyStatus | null {
  if (!user) return null;
  const rawStage: string | null = user.pregnancyStage ?? null;
  if (!rawStage) return null;

  const ctx = user.pregnancySupportContext ?? {};
  const rawDueDate: string | null = user.pregnancyDueDate ?? null;
  const trackingMode: string = ctx.trackingMode ?? "manual";

  const { resolvedStage, weekOfPregnancy } = derivePregnancyStage(rawStage, rawDueDate, trackingMode);

  const meta = PREGNANCY_STAGE_META[resolvedStage] ?? PREGNANCY_STAGE_META["trimester-2"];
  const nextMilestone =
    weekOfPregnancy !== null ? computeNextMilestone(weekOfPregnancy, resolvedStage, translate) : null;

  return {
    stage: resolvedStage,
    weekOfPregnancy,
    label: meta.label,
    emoji: meta.emoji,
    nextMilestone,
    dueDate: rawDueDate,
    symptoms: ctx.symptoms ?? [],
    trackingMode,
    isBreastfeeding: ctx.isBreastfeeding ?? false,
  };
}
