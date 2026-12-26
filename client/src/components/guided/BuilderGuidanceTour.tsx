import { useEffect, useLayoutEffect, useState, type ComponentProps } from "react";
import { GUIDED_SETUP_ENABLED } from "@/lib/guidedJourney/rollout";
import { MEAL_BUILDER_GUIDANCE, type GuidedMealBuilderKey } from "@shared/mealBuilderGuidance";
import { guidanceInteractionBlocked, observeGuidanceInteractions } from "@/lib/guidedJourney/presentation";
import { QuickTourModal } from "./QuickTourModal";
import { GuidedJourneyExplanation } from "./GuidedJourneyExplanation";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

type Props = ComponentProps<typeof QuickTourModal> & {
  builderKey: GuidedMealBuilderKey;
  professionalClient?: boolean;
  useIntroduction?: boolean;
};

export function BuilderGuidanceTour({ builderKey, professionalClient = false, useIntroduction = true, ...tour }: Props) {
  const { t } = useConsumerCopy();
  const [detailed, setDetailed] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [blocked, setBlocked] = useState(() => GUIDED_SETUP_ENABLED && guidanceInteractionBlocked());
  useLayoutEffect(() => {
    if (!GUIDED_SETUP_ENABLED || !useIntroduction || !tour.isOpen || detailed) return;
    const update = () => setBlocked(guidanceInteractionBlocked());
    update();
    return observeGuidanceInteractions(update);
  }, [tour.isOpen, detailed, useIntroduction]);
  useEffect(() => {
    if (!tour.isOpen) { setDetailed(false); setDontShowAgain(false); }
  }, [tour.isOpen]);
  if (!GUIDED_SETUP_ENABLED || !useIntroduction || detailed) return <QuickTourModal {...tour} />;
  const definition = MEAL_BUILDER_GUIDANCE[builderKey];
  const close = () => tour.onClose(dontShowAgain);
  return <GuidedJourneyExplanation
    open={tour.isOpen && !blocked}
    busy={false}
    model={{
      stageId: "saved_meal_plan",
      title: professionalClient ? t("Let's Build Your Client's Meals") : t("Let's Create Your First Meal"),
      indicator: professionalClient ? t("Professional Client Builder Guide") : t("Optional"),
      description: professionalClient
        ? t("You are working in {{builder}} for the selected client. Use the existing meal controls to create or select a meal, then add it to the client's day and meal slot. The client's saved targets and applicable protocols remain in charge—not your personal setup.", { builder: t(definition.name) })
        : t("Use the existing meal controls in {{builder}} to create or select a meal, then add it to a day and meal slot. You can duplicate meals or days using the board's existing controls. When ready, use the existing grocery tools to shop for your plan.", { builder: t(definition.name) }),
      builderName: t(definition.name),
      primaryLabel: t("Continue in Builder"), secondaryLabel: t("Close & Pause"),
      canPerform: true, activityNotice: null,
    }}
    onPrimary={close} onSecondary={close} onClose={close}
    extraContent={<div className="space-y-4"><button type="button" onClick={() => setDetailed(true)}
      className="min-h-10 text-sm font-semibold text-teal-300 underline underline-offset-4 hover:text-teal-200">
      {t("Read the Full Builder Guide")}
    </button>
    <label className="flex w-full items-center gap-2 text-sm text-white/80">
      <input type="checkbox" checked={dontShowAgain} onChange={event => setDontShowAgain(event.target.checked)}
        className="h-4 w-4 accent-teal-500" />
      {t("Don't show this builder explanation again")}
    </label></div>}
  />;
}
