import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { X, Shield } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { PillButton } from "@/components/ui/pill-button";

interface SafetyGuardToggleProps {
  safetyEnabled: boolean;
  onSafetyChange: (enabled: boolean, overrideToken?: string) => void;
  disabled?: boolean;
  /** The specific allergen(s) the user is overriding — passed from AllergyConflictModal so the token carries the real allergen name, not a generic placeholder. */
  allergenContext?: string[];
}

export function SafetyGuardToggle({
  safetyEnabled,
  onSafetyChange,
  disabled = false,
  allergenContext,
}: SafetyGuardToggleProps) {
  const [showPinEntry, setShowPinEntry] = useState(false);
  const [pin, setPin] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const { t } = useTranslation();

  useEffect(() => {
    if (!showPinEntry) {
      setPin("");
      setError(null);
    }
  }, [showPinEntry]);

  const handleToggleClick = () => {
    if (disabled) return;
    
    if (safetyEnabled) {
      setShowPinEntry(true);
    } else {
      onSafetyChange(true);
    }
  };

  const handlePinSubmit = async () => {
    if (pin.length < 4) {
      setError(t("safetyGuard.pinMinimum"));
      return;
    }

    setIsVerifying(true);
    setError(null);

    try {
      // Use the specific allergen from AllergyConflictModal if available so the
      // override token carries "shellfish" (etc.) rather than the generic placeholder.
      // This is what lets scanGeneratedOutput suppress the right violations later.
      const allergenForToken =
        allergenContext && allergenContext.length > 0
          ? allergenContext[0]
          : "user-override";

      const data = await apiRequest("/api/safety-pin/verify-override", {
        method: "POST",
        body: JSON.stringify({
          pin,
          allergen: allergenForToken,
          mealRequest:
            allergenContext && allergenContext.length > 0
              ? `Safety override requested for: ${allergenContext.join(", ")}`
              : "Safety override requested",
        }),
      });

      toast({
        title: t("safetyGuard.overrideActivated"),
        description: t("safetyGuard.overrideDescription"),
        variant: "default",
      });
      setShowPinEntry(false);
      setPin("");
      onSafetyChange(false, data.overrideToken);
    } catch (err: any) {
      const msg = typeof err?.message === "string" ? err.message : "";
      const lockoutSeconds = msg.match(/wait\s+(\d+)\s+seconds/i);
      const attempts = msg.match(/(\d+)\s+attempts? remaining|attempts? remaining\s*:\s*(\d+)/i);
      if (lockoutSeconds) {
        setError(t("safetyGuard.lockedSeconds", {
          seconds: Number(lockoutSeconds[1]),
        }));
      } else if (attempts) {
        setError(t("safetyGuard.attemptsRemaining", {
          count: Number(attempts[1] ?? attempts[2]),
        }));
      } else if (msg.includes("locked") || msg.includes("Too many")) {
        setError(t("safetyGuard.locked"));
      } else if (msg.includes("No Safety PIN set")) {
        setError(t("safetyGuard.noPin"));
      } else if (msg.includes("Incorrect")) {
        setError(t("safetyGuard.incorrectPin"));
      } else {
        setError(t("safetyGuard.verifyFailed"));
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleKeyPress = (digit: string) => {
    if (pin.length < 4) {
      setPin(prev => prev + digit);
      setError(null);
    }
  };

  const handleBackspace = () => {
    setPin(prev => prev.slice(0, -1));
    setError(null);
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        {/* Label */}
        <div className="flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-green-400" />
          <span className="text-xs text-white/70 font-medium">
            <span className="text-green-400/80">{t("safetyGuard.allergyProtection")}</span>
          </span>
        </div>
        
        {/* Toggle Button */}
        <PillButton
          disabled={disabled}
          onClick={handleToggleClick}
          active={safetyEnabled}
          aria-label={safetyEnabled ? t("safetyGuard.activeAria") : t("safetyGuard.overriddenAria")}
        >
          {safetyEnabled ? t("safetyGuard.overrideProtection") : t("safetyGuard.protectionOverridden")}
        </PillButton>
      </div>

      {showPinEntry && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="bg-gray-900 border border-white/20 rounded-2xl p-6 w-80 max-w-[90vw]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-orange-400" />
                <h3 className="text-lg font-semibold text-white">{t("safetyGuard.overrideProtection")}</h3>
              </div>
              <button
                onClick={() => setShowPinEntry(false)}
                className="text-white/60 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-white/70 mb-4">
              {t("safetyGuard.enterOverridePin")}
            </p>

            <div className="flex justify-center gap-2 mb-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`w-10 h-12 rounded-lg border-2 flex items-center justify-center text-xl font-bold
                    ${i < pin.length ? "border-green-500 bg-green-500/20 text-white" : "border-white/30 bg-black/20"}`}
                >
                  {i < pin.length ? "•" : ""}
                </div>
              ))}
            </div>

            {error && (
              <p className="text-red-400 text-sm text-center mb-3">{error}</p>
            )}

            <div className="grid grid-cols-3 gap-2 mb-4">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={key === "" || isVerifying}
                  onClick={() => {
                    if (key === "⌫") handleBackspace();
                    else if (key !== "") handleKeyPress(key);
                  }}
                  className={`h-12 rounded-lg text-xl font-medium transition
                    ${key === "" ? "invisible" : ""}
                    ${key === "⌫" ? "bg-red-600/30 text-red-300 hover:bg-red-600/50" : "bg-white/10 text-white hover:bg-white/20"}
                    ${isVerifying ? "opacity-50" : ""}`}
                >
                  {key}
                </button>
              ))}
            </div>

            <button
              onClick={handlePinSubmit}
              disabled={pin.length < 4 || isVerifying}
              className="w-full py-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isVerifying ? t("safetyGuard.verifying") : t("safetyGuard.confirmOverride")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
