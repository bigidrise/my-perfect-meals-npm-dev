import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getSafetyAllergenDisplay } from "@/lib/safetyAllergenDisplay";
import { FormModal } from "@/components/ui/universal-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Shield, Eye, EyeOff, AlertTriangle } from "lucide-react";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";

interface SafetyPinModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (overrideToken: string) => void;
  allergen: string;
  mealRequest: string;
  blockedTerm?: string;
}

export function SafetyPinModal({
  open,
  onClose,
  onSuccess,
  allergen,
  mealRequest,
  blockedTerm,
}: SafetyPinModalProps) {
  const { t } = useTranslation();
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const handleVerify = async () => {
    if (pin.length !== 4) {
      setError(t("safetyPin.errorFourDigits"));
      return;
    }

    setVerifying(true);
    setError(null);

    try {
      const response = await fetch(apiUrl("/api/safety-pin/verify-override"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({
          pin,
          allergen,
          mealRequest,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        const message = typeof data.error === "string" ? data.error : "";
        const lockout = message.match(/wait\s+(\d+)\s+seconds/i);
        const attempts = message.match(/(\d+)\s+attempts? remaining|attempts? remaining\s*:\s*(\d+)/i);

        if (lockout) {
          setError(t("safetyGuard.lockedSeconds", { seconds: Number(lockout[1]) }));
        } else if (/too many|locked/i.test(message)) {
          setError(t("safetyGuard.locked"));
        } else if (/no safety pin set/i.test(message)) {
          setError(t("safetyGuard.noPin"));
        } else if (attempts) {
          setError(t("safetyGuard.attemptsRemaining", { count: Number(attempts[1] ?? attempts[2]) }));
        } else if (/incorrect pin/i.test(message)) {
          setError(t("safetyGuard.incorrectPin"));
        } else {
          setError(t("safetyGuard.verifyFailed"));
        }
        return;
      }

      setPin("");
      onSuccess(data.overrideToken);
    } catch (err) {
      setError(t("safetyGuard.verifyRetry"));
    } finally {
      setVerifying(false);
    }
  };

  const handleClose = () => {
    setPin("");
    setError(null);
    onClose();
  };

  return (
    <FormModal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={
        <span className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5 text-orange-400" />
          </span>
          {t("safetyGuard.overrideModalTitle")}
        </span>
      }
      description={t("safetyGuard.overrideModalDescription")}
      className="bg-zinc-900 border-white/10 text-white max-w-sm"
    >
        <div className="space-y-4 pt-2">
          {/* Primary Message */}
          <p className="text-white/90 text-sm leading-relaxed">
            {t("safetyGuard.overrideExplanation")}
          </p>

          {/* Blocked term warning */}
          {blockedTerm && (
            <div className="p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/30">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-yellow-400 mt-0.5 flex-shrink-0" />
                <p className="text-yellow-200/80 text-sm">
                  {t("safetyGuard.blockedTermWarning", {
                    term: getSafetyAllergenDisplay(blockedTerm, t),
                    allergen: getSafetyAllergenDisplay(allergen, t),
                  })}
                </p>
              </div>
            </div>
          )}

          {/* Safety Clarification */}
          <div className="p-3 rounded-lg bg-black/30 border border-white/10">
            <ul className="text-white/70 text-xs space-y-1">
              <li>• {t("safetyGuard.oneMealOnly")}</li>
              <li>• {t("safetyGuard.automaticReactivation")}</li>
              <li>• {t("safetyGuard.clinicalRulesActive")}</li>
              <li>• {t("safetyGuard.intentionalCustomization")}</li>
            </ul>
          </div>

          <div>
            <label className="block text-sm font-medium text-white mb-1.5">
              {t("safetyGuard.enterFourDigitPin")}
            </label>
            <div className="relative">
              <Input
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                placeholder="● ● ● ●"
                value={pin}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "");
                  setPin(val);
                  setError(null);
                }}
                className="bg-black/40 border-white/20 text-white pr-10 text-center tracking-widest"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                aria-label={t(showPin ? "safetyPin.hidePin" : "safetyPin.showPin")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {error && (
              <p className="text-red-400 text-sm mt-1.5">
                <strong>{error}</strong>{" — "}
                {t("safetyGuard.protectionRemainsEnabled")}
              </p>
            )}

            <p className="text-white/40 text-xs mt-3 italic">
              {t("safetyGuard.safetyDisclaimer")}
            </p>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={handleClose}
              className="flex-1 border-white/20 text-white hover:bg-white/10"
            >
              {t("safetyPin.cancel")}
            </Button>
            <Button
              onClick={handleVerify}
              disabled={verifying || pin.length < 4}
              className="flex-1 bg-orange-500 hover:bg-orange-600 text-white"
            >
              {verifying ? t("safetyGuard.verifying") : t("safetyGuard.confirmContinue")}
            </Button>
          </div>
        </div>
    </FormModal>
  );
}
