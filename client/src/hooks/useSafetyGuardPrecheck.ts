import { useState, useCallback, useRef, MutableRefObject } from "react";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders, isNativePlatform } from "@/lib/auth";
import { SafetyAlertState, EMPTY_SAFETY_ALERT } from "@/components/SafetyGuardBanner";
import { isGuestMode } from "@/lib/guestMode";

export interface DietAdaptPayload {
  matchedTerms: string[];
  message: string;
  suggestion?: string;
  diet: string;
}

export interface AllergyConflictPayload {
  type: "conflict_adaptable" | "conflict_identity_collapse";
  allergens: string[];
  matchedTerms: string[];
  dishName: string;
}

interface PreflightResult {
  result: "SAFE" | "BLOCKED" | "AMBIGUOUS" | "DIET_ADAPT" | "ADVISORY";
  blockedTerms: string[];
  blockedCategories: string[];
  ambiguousTerms: string[];
  message: string;
  suggestion?: string;
  allergyConflict?: AllergyConflictPayload | null;
  diet?: string;
  reasonCode?: string;
  enforcementLevel?: "advisory" | "hard_block";
  overrideAllowed?: boolean;
  requestedFood?: string;
  recommendedAlternative?: string;
}

interface UseSafetyGuardPrecheckResult {
  checking: boolean;
  alert: SafetyAlertState;
  checkSafety: (input: string, builderId?: string, guestAllergies?: string[]) => Promise<boolean>;
  clearAlert: () => void;
  setAlert: (alert: SafetyAlertState) => void;
  setOverrideToken: (token: string) => void;
  overrideToken: string | undefined;
  hasActiveOverride: boolean;
  governanceOverrideToken: string | undefined;
  clearGovernanceOverrideToken: () => void;
  acknowledgeAdvisory: (input: string, builderId?: string, reasonCode?: string) => Promise<boolean>;
  dietAdaptPayload: MutableRefObject<DietAdaptPayload | null>;
  /** Set when a BLOCKED result includes an allergyConflict payload.
   *  Cleared after the modal is handled (user picks an option or cancels). */
  allergyConflictPayload: MutableRefObject<AllergyConflictPayload | null>;
  /** Restores the SafetyGuardBanner BLOCKED state for "Make the original" flow. */
  restoreBlockedAlert: () => void;
}

export function useSafetyGuardPrecheck(): UseSafetyGuardPrecheckResult {
  const [checking, setChecking] = useState(false);
  const [alert, setAlert] = useState<SafetyAlertState>(EMPTY_SAFETY_ALERT);
  const [overrideToken, setOverrideTokenState] = useState<string | undefined>();
  const [governanceOverrideToken, setGovernanceOverrideToken] = useState<string | undefined>();

  // Ref so callers can read synchronously right after checkSafety() resolves
  const dietAdaptPayload = useRef<DietAdaptPayload | null>(null);

  // Allergen conflict payload — set when BLOCKED has an allergyConflict.
  // Lets the page show AllergyConflictModal instead of SafetyGuardBanner.
  const allergyConflictPayload = useRef<AllergyConflictPayload | null>(null);
  // Saved blocked alert so "Make the original" can restore the banner + PIN button.
  const blockedAlertRef = useRef<SafetyAlertState | null>(null);

  const checkSafety = useCallback(async (input: string, builderId: string = "preflight", guestAllergies?: string[]): Promise<boolean> => {
    if (!input.trim()) {
      return true;
    }

    if (overrideToken || governanceOverrideToken) {
      return true;
    }

    setChecking(true);
    
    try {
      const isGuest = isGuestMode();
      // This signals that a browser expects its cookie session to be used.
      // It is never identity evidence: the server must resolve the session.
      // Native requests already present their bearer token. Avoid adding a
      // browser-only header that a cross-origin native preflight may reject.
      const expectsAuthentication = !isGuest && !isNativePlatform() &&
        Boolean(window.localStorage.getItem("mpm_current_user"));
      
      const response = await fetch(apiUrl("/api/safety-check"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(expectsAuthentication ? { "x-safety-auth-intent": "authenticated" } : {}),
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({ 
          input, 
          builderId,
          ...(isGuest && guestAllergies && guestAllergies.length > 0 ? { guestAllergies } : {})
        })
      });

      if (response.status === 401) {
        setAlert({
          ...EMPTY_SAFETY_ALERT,
          show: true,
          result: "AMBIGUOUS",
          message: "Your sign-in session has expired. Please sign in again before creating food.",
        });
        return false;
      }
      if (!response.ok) {
        console.warn("[SafetyGuard] Preflight check failed, allowing generation");
        return true;
      }

      const data: PreflightResult = await response.json();

      if (data.result === "SAFE") {
        setAlert(EMPTY_SAFETY_ALERT);
        dietAdaptPayload.current = null;
        allergyConflictPayload.current = null;
        return true;
      }

      // DIET_ADAPT: diet conflict — do NOT block here.
      // SafetyGuard hands this off to DietGuard to show the proper
      // action modal ("Let Chef Adapt It" / "Continue Anyway").
      // The caller reads dietAdaptPayload.current synchronously after checkSafety resolves.
      if (data.result === "DIET_ADAPT") {
        setAlert(EMPTY_SAFETY_ALERT);
        allergyConflictPayload.current = null;
        // Prefer the canonical dietary identifier.
        // Retain compatibility with older English API responses.
        const structuredDiet =
          typeof data.diet === "string" ? data.diet.trim() : "";
        const legacyDiet =
          data.message.match(/^Your request conflicts with your (.+?) diet$/i)?.[1]?.trim();
        const diet = structuredDiet || legacyDiet || "";
        dietAdaptPayload.current = {
          matchedTerms: data.blockedTerms ?? [],
          message: data.message,
          suggestion: data.suggestion,
          diet,
        };
        return true;
      }

      // BLOCKED with allergyConflict — intercept for AllergyConflictModal.
      // Store the conflict payload and the blocked banner state so the caller
      // can show the modal and optionally restore the banner for "Make original".
      if (data.result === "BLOCKED" && data.allergyConflict) {
        dietAdaptPayload.current = null;
        allergyConflictPayload.current = data.allergyConflict;
        blockedAlertRef.current = {
          show: true,
          result: "BLOCKED",
          blockedTerms: data.blockedTerms,
          blockedCategories: data.blockedCategories,
          ambiguousTerms: data.ambiguousTerms,
          message: data.message,
          suggestion: data.suggestion,
        };
        // Do NOT set the banner alert — AllergyConflictModal will appear instead
        return false;
      }

      // BLOCKED or AMBIGUOUS — show SafetyGuardBanner, stop generation
      dietAdaptPayload.current = null;
      allergyConflictPayload.current = null;
      setAlert({
        show: true,
        result: data.result as "SAFE" | "BLOCKED" | "AMBIGUOUS" | "ADVISORY",
        blockedTerms: data.blockedTerms,
        blockedCategories: data.blockedCategories,
        ambiguousTerms: data.ambiguousTerms,
        message: data.message,
        suggestion: data.suggestion,
        reasonCode: data.reasonCode,
        enforcementLevel: data.enforcementLevel,
        overrideAllowed: data.overrideAllowed,
        requestedFood: data.requestedFood,
        recommendedAlternative: data.recommendedAlternative,
      });

      return false;
    } catch (error) {
      console.error("[SafetyGuard] Preflight check error:", error);
      return true;
    } finally {
      setChecking(false);
    }
  }, [overrideToken, governanceOverrideToken]);

  const acknowledgeAdvisory = useCallback(async (
    input: string,
    builderId: string = "preflight",
    explicitReasonCode?: string,
  ): Promise<boolean> => {
    const reasonCode = explicitReasonCode ?? alert.reasonCode;
    if (!reasonCode) {
      return false;
    }
    if (!explicitReasonCode && (
      alert.result !== "ADVISORY" ||
      alert.enforcementLevel !== "advisory" ||
      alert.overrideAllowed !== true
    )) {
      return false;
    }
    try {
      const response = await fetch(apiUrl("/api/food-governance/acknowledge"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ input, builderId, reasonCode }),
      });
      if (!response.ok) return false;
      const data = await response.json();
      if (!data.governanceOverrideToken) return false;
      setGovernanceOverrideToken(data.governanceOverrideToken);
      setAlert(EMPTY_SAFETY_ALERT);
      return true;
    } catch (error) {
      console.error("[FoodGovernance] Advisory acknowledgement failed:", error);
      return false;
    }
  }, [alert]);

  const clearAlert = useCallback(() => {
    setAlert(EMPTY_SAFETY_ALERT);
  }, []);

  const clearGovernanceOverrideToken = useCallback(() => {
    setGovernanceOverrideToken(undefined);
  }, []);

  const setOverrideToken = useCallback((token: string) => {
    setOverrideTokenState(token);
    setAlert(EMPTY_SAFETY_ALERT);
    allergyConflictPayload.current = null;
  }, []);

  /** Restores the SafetyGuardBanner in BLOCKED state so the user can enter the Safety PIN.
   *  Call this when the user chooses "Make the original" from AllergyConflictModal. */
  const restoreBlockedAlert = useCallback(() => {
    if (blockedAlertRef.current) {
      setAlert(blockedAlertRef.current);
      allergyConflictPayload.current = null;
      blockedAlertRef.current = null;
    }
  }, []);

  return {
    checking,
    alert,
    checkSafety,
    clearAlert,
    setAlert,
    setOverrideToken,
    overrideToken,
    hasActiveOverride: !!overrideToken || !!governanceOverrideToken,
    governanceOverrideToken,
    clearGovernanceOverrideToken,
    acknowledgeAdvisory,
    dietAdaptPayload,
    allergyConflictPayload,
    restoreBlockedAlert,
  };
}
