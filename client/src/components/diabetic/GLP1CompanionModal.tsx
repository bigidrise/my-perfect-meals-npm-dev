import { DisclosureChevron } from "@/components/ui/disclosure-chevron";
import { useState } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useLocation } from "wouter";
import { Pill, ExternalLink} from "lucide-react";
import { PillButton } from "@/components/ui/pill-button";
import ShotTrackerPanel from "@/pages/glp1/ShotTrackerPanel";
import { useGLP1Profile } from "@/hooks/useGLP1";
import { useAuth } from "@/contexts/AuthContext";
import { ModalCloseButton } from "@/components/ui/modal-close-button";

interface GLP1CompanionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GLP1CompanionModal({ isOpen, onClose }: GLP1CompanionModalProps) {
  const { t } = useConsumerCopy();
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { data: glp1Profile } = useGLP1Profile();
  const [showGuardrails, setShowGuardrails] = useState(false);

  if (!isOpen) return null;

  const g = glp1Profile?.guardrails;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-gradient-to-b from-black/90 to-black/95 border border-orange-500/30 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex flex-wrap sm:flex-nowrap items-center gap-3 px-5 py-4 border-b border-white/10 bg-black/80 backdrop-blur-lg rounded-t-2xl sm:rounded-t-2xl">
          <div className="flex items-center gap-2 flex-1 min-w-0 basis-full sm:basis-auto">
            <Pill className="h-5 w-5 text-orange-400 shrink-0" />
            <div>
              <h2 className="text-white font-bold text-base leading-tight">{t("diabeticHub.companionTitle")}</h2>
              <p className="text-orange-300 text-xs">{t("diabeticHub.companionActive")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PillButton
              onClick={() => { onClose(); setLocation("/glp1-hub"); }}
              variant="emerald"
            >
              <ExternalLink className="w-3 h-3 mr-1" />
              {t("diabeticHub.companionFullHub")}
            </PillButton>
            <div className="flex flex-col items-center gap-1">
              <ModalCloseButton
                onClick={onClose}
              />
              <span className="text-xs sm:text-xs text-white">{t("diabeticHub.companionClose")}</span>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* Protocol stack notice */}
          <div className="rounded-xl border border-orange-500/25 bg-orange-500/8 px-4 py-3 space-y-1">
            <p className="text-sm text-white leading-relaxed">
              {t("diabeticHub.companionStackNotice")}
            </p>
          </div>

          {/* GLP-1 Guardrail Summary (collapsible) */}
          {g && (
            <section className="bg-white/5 border border-white/10 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowGuardrails(!showGuardrails)}
                className="w-full px-4 py-3 flex items-center justify-between text-white"
              >
                <span className="text-sm font-semibold">{t("diabeticHub.companionGuardrails")}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-white">
                    {showGuardrails ? t("diabeticHub.companionHide") : t("diabeticHub.companionViewLimits")}
                  </span>
                  {showGuardrails
                    ? <DisclosureChevron expanded />
                    : <DisclosureChevron />
                  }
                </div>
              </button>

              {showGuardrails && (
                <div className="px-4 pb-4 grid grid-cols-2 gap-3">
                  {[
                    { label: t("diabeticHub.companionMaxMealVolume"), value: g.maxMealVolumeMl ? `${g.maxMealVolumeMl} mL` : "—" },
                    { label: t("diabeticHub.companionProteinMin"), value: g.proteinMinG ? t("diabeticHub.companionGramsPerMeal", { value: g.proteinMinG }) : "—" },
                    { label: t("diabeticHub.companionFatMax"), value: g.fatMaxG ? t("diabeticHub.companionGramsPerMeal", { value: g.fatMaxG }) : "—" },
                    { label: t("diabeticHub.companionFiberMin"), value: g.fiberMinG ? t("diabeticHub.companionGramsPerDay", { value: g.fiberMinG }) : "—" },
                    { label: t("diabeticHub.companionHydrationGoal"), value: g.hydrationMinMl ? `${g.hydrationMinMl} mL` : "—" },
                    { label: t("diabeticHub.companionMealsPerDay"), value: g.mealsPerDay ? String(g.mealsPerDay) : "—" },
                  ].map(({ label, value }) => (
                    <div key={label} className="bg-black/30 rounded-lg px-3 py-2">
                      <div className="text-xs sm:text-xs text-white uppercase tracking-wide mb-0.5">{label}</div>
                      <div className="text-sm text-white font-medium">{value}</div>
                    </div>
                  ))}
                  <div className="col-span-2 flex flex-wrap gap-2 pt-1">
                    {g.slowDigestOnly && (
                      <span className="text-sm px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/25 text-teal-300">
                        {t("diabeticHub.companionSlowDigest")}
                      </span>
                    )}
                    {g.limitCarbonation && (
                      <span className="text-sm px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/25 text-blue-300">
                        {t("diabeticHub.companionNoCarbonation")}
                      </span>
                    )}
                    {g.limitAlcohol && (
                      <span className="text-sm px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/25 text-amber-300">
                        {t("diabeticHub.companionLimitAlcohol")}
                      </span>
                    )}
                  </div>
                  <div className="col-span-2 mt-1">
                    <PillButton
                      onClick={() => { onClose(); setLocation("/glp1-hub"); }}
                      variant="emerald"
                    >
                      {t("diabeticHub.companionEditGuardrails")}
                    </PillButton>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Shot Tracker */}
          <section className="bg-black/50 border border-orange-500/20 rounded-xl p-4">
            <h3 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
              <Pill className="h-4 w-4 text-orange-400" />
              {t("diabeticHub.companionShotTracker")}
            </h3>
            {user?.id ? (
              <ShotTrackerPanel
                userId={user.id.toString()}
                onClose={onClose}
              />
            ) : (
              <p className="text-white text-sm">{t("diabeticHub.companionLoading")}</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
