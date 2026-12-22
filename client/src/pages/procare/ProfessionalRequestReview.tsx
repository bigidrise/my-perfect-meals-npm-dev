import { useState } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { useProfessionalOnboarding } from "@/hooks/useProfessionalOnboarding";
import { professionalRequestsEnabled } from "@/lib/professionalOnboarding";
import { isAwaitingLicense } from "@shared/professionalOnboarding";

// Status shown only when a submitted application did not establish the role.
// Review records and tooling stay server-side and in Admin.
export default function ProfessionalRequestReview() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const { t } = useTranslation();
  const status = useProfessionalOnboarding(user?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = status.data?.request;
  const awaitingLicense = isAwaitingLicense(request, status.data?.currentAuthorizedRole);

  async function resumeCorrection() {
    setBusy(true); setError("");
    try { await status.resume(); navigate("/procare-identity"); }
    catch { setError(t("procareOnboarding.loadError")); }
    finally { setBusy(false); }
  }

  const view = !professionalRequestsEnabled ? "unavailable"
    : awaitingLicense ? "awaitingLicense"
    : request?.state === "needs_correction" ? "needsCorrection"
    : request?.state === "rejected" ? "rejected" : "received";

  return (
    <div className="min-h-screen bg-black text-white px-4 pt-16 pb-24">
      <div className="max-w-lg mx-auto space-y-4">
        {professionalRequestsEnabled && status.isLoading ? <p role="status">{t("procareOnboarding.loading")}</p> : <>
          <h1 className="text-2xl font-bold">{t(`procareOnboarding.status.${view}.title`)}</h1>
          <p role="status" className="text-white/80">{t(`procareOnboarding.status.${view}.body`)}</p>
          {request?.decisionReason && (view === "needsCorrection" || view === "rejected") &&
            <p className="text-white/80">{request.decisionReason}</p>}
          {(error || status.error) && <p role="alert" className="text-red-300">{error || t("procareOnboarding.loadError")}</p>}
          {view === "awaitingLicense" && <>
            <Button className="w-full bg-orange-600 text-white" onClick={() => navigate("/professional-onboarding-bridge")}>{t("procareOnboarding.continueTraining")}</Button>
            <Button className="w-full bg-white/10 text-white" onClick={() => navigate("/procare-identity")}>{t("procareOnboarding.addLicense")}</Button>
          </>}
          {view === "needsCorrection" && <Button className="w-full bg-orange-600 text-white" disabled={busy} onClick={resumeCorrection}>{t("procareOnboarding.editDetails")}</Button>}
          {view !== "awaitingLicense" && <Button className="w-full bg-white/10 text-white" onClick={() => navigate("/more")}>{t("procareOnboarding.returnToAccount")}</Button>}
        </>}
      </div>
    </div>
  );
}
