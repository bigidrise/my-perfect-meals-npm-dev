/**
 * BusinessSetup.tsx
 *
 * First-time business signup flow. Shown immediately after a user creates a
 * business account (/auth?role=business). Collects the organization name,
 * creates the organization and activates its organization-owned 30-day
 * Business pilot. No payment is required on Day 1.
 *
 * This page is intentionally ungated — the user has not yet paid.
 */
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { getAuthHeaders } from "@/lib/auth";
import { noteWorkspaceSelected } from "@/lib/businessDashboardCache";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import BusinessPilotWindowNotice from "@/components/business/BusinessPilotWindowNotice";
import { ArrowLeft, Building2, Users, ChevronRight, Loader2, CheckCircle } from "lucide-react";

export default function BusinessSetup() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { user } = useAuth();
  const pilotMode = new URLSearchParams(search).get("pilot") === "1";
  const pilotCreateMode = new URLSearchParams(search).get("pilotCreate") === "1";
  const createNewMode = new URLSearchParams(search).get("createNew") === "1";
  const pilotAuthorizationId = new URLSearchParams(search).get("pilotAuthorization");
  const isPilotSetup = pilotMode || pilotCreateMode;
  const userId = user?.id;
  const accessContext = JSON.stringify([
    userId,
    pilotMode,
    pilotCreateMode,
    pilotAuthorizationId,
    createNewMode,
  ]);

  const [accessResult, setAccessResult] = useState<{
    context: string;
    status: "verified" | "failed";
  } | null>(null);

  const [accessAttempt, setAccessAttempt] = useState(0);

  const accessVerified =
    accessResult?.context === accessContext &&
    accessResult.status === "verified";

  const accessFailed =
    accessResult?.context === accessContext &&
    accessResult.status === "failed";

  const accessChecking = !accessVerified && !accessFailed;
  const [creationAccess, setCreationAccess] = useState<"loading" | "permanent_complimentary" | "onboarding_pilot">(
    createNewMode ? "loading" : "onboarding_pilot",
  );
  const isPermanentComplimentary = creationAccess === "permanent_complimentary";

  const [orgName, setOrgName] = useState("");
  const [err, setErr] = useState<
    | { kind: "translation"; key: string }
    | { kind: "api"; payload: unknown }
    | null
  >(null);

  const errorCode =
    err?.kind === "api" &&
    err.payload !== null &&
    typeof err.payload === "object" &&
    "code" in err.payload &&
    typeof err.payload.code === "string"
      ? err.payload.code
      : null;

  const errorMessage = err
    ? err.kind === "translation"
      ? t(err.key)
      : localizeBusinessApiError(
          err.payload,
          t,
          "organizationSetup"
        )
    : null;
  const [submitting, setSubmitting] = useState(false);
  const submissionRef = useRef<{
    context: string;
    controller: AbortController;
  } | null>(null);

  const creationRequestRef = useRef<{
    context: string;
    id: string;
  } | null>(null);

  const workspaceRecoveryRef = useRef<{
    context: string;
    organizationId: string;
    locationId: string;
  } | null>(null);

  const [recoveryContext, setRecoveryContext] = useState<string | null>(null);
  const [blockedContext, setBlockedContext] = useState<string | null>(null);

  const recoveryPending = recoveryContext === accessContext;
  const recoveryBlocked = blockedContext === accessContext;

  useEffect(() => {
    setSubmitting(false);

    return () => {
      const pending = submissionRef.current;

      if (pending?.context === accessContext) {
        pending.controller.abort();
        submissionRef.current = null;
      }
    };
  }, [accessContext]);
  const [pilotSetup, setPilotSetup] = useState<{
    organizationName: string;
    professionalCapacity: number;
    clientCapacity: number;
    durationDays: number;
    pilotStatus: string;
  } | null>(null);

  const verifiedDuration =
    pilotSetup &&
    Number.isInteger(pilotSetup.durationDays) &&
    pilotSetup.durationDays >= 1 &&
    pilotSetup.durationDays <= 365
      ? pilotSetup.durationDays
      : null;

  const verifiedCapacity = Boolean(
    pilotSetup &&
    Number.isInteger(pilotSetup.professionalCapacity) &&
    pilotSetup.professionalCapacity >= 0 &&
    Number.isInteger(pilotSetup.clientCapacity) &&
    pilotSetup.clientCapacity >= 0
  );

  const timingKey = pilotCreateMode
    ? "businessSetup.managedTiming"
    : pilotMode
      ? pilotSetup?.pilotStatus === "preparing"
        ? "businessSetup.preparingTiming"
        : pilotSetup?.pilotStatus === "active"
          ? "businessSetup.activeTiming"
          : "businessSetup.authorizedTiming"
      : "businessSetup.standardTiming";

  useEffect(() => {
    let current = true;
    const controller = new AbortController();

    setAccessResult(null);
    setPilotSetup(null);
    setOrgName("");
    setErr(null);
    setCreationAccess(createNewMode ? "loading" : "onboarding_pilot");

    if (!userId) {
      return () => {
        current = false;
        controller.abort();
      };
    }

    const requestOptions: RequestInit = {
      credentials: "include",
      headers: getAuthHeaders(),
      cache: "no-store",
      signal: controller.signal,
    };

    async function readStatus(endpoint: string) {
      const response = await fetch(endpoint, requestOptions);
      if (!response.ok) throw new Error("ACCESS_UNAVAILABLE");
      return response.json();
    }

    function validatePilot(data: any) {
      if (
        !data ||
        typeof data.organizationName !== "string" ||
        data.organizationName.trim().length < 2 ||
        data.organizationName.trim().length > 80 ||
        !Number.isInteger(data.durationDays) ||
        data.durationDays < 1 ||
        data.durationDays > 365 ||
        !Number.isInteger(data.professionalCapacity) ||
        data.professionalCapacity < 0 ||
        !Number.isInteger(data.clientCapacity) ||
        data.clientCapacity < 0
      ) {
        throw new Error("PILOT_UNAVAILABLE");
      }
    }

    (async () => {
      try {
        if (pilotMode && pilotCreateMode) {
          throw new Error("PILOT_UNAVAILABLE");
        }

        if (pilotMode) {
          const data = await readStatus("/api/business/pilot-setup");
          validatePilot(data);

          if (
            data.pilotStatus !== "preparing" &&
            data.pilotStatus !== "active"
          ) {
            throw new Error("PILOT_UNAVAILABLE");
          }

          if (!current) return;
          setPilotSetup(data);
          setOrgName(data.organizationName);

        } else if (pilotCreateMode) {
          if (!pilotAuthorizationId) {
            throw new Error("PILOT_UNAVAILABLE");
          }

          const data = await readStatus("/api/business/workspaces");

          const authorized = Array.isArray(data?.workspaces)
            ? data.workspaces.find(
                (item: any) =>
                  item.authorizationId === pilotAuthorizationId &&
                  item.action === "setup"
              )
            : null;

          validatePilot(authorized);

          if (!current) return;

          setPilotSetup({
            organizationName: authorized.organizationName,
            professionalCapacity: authorized.professionalCapacity,
            clientCapacity: authorized.clientCapacity,
            durationDays: authorized.durationDays,
            pilotStatus: authorized.status,
          });

          setOrgName(authorized.organizationName);

        } else if (createNewMode) {
          const data = await readStatus(
            "/api/business/organization-creation-access"
          );

          if (
            data?.mode !== "permanent_complimentary" &&
            data?.mode !== "onboarding_pilot"
          ) {
            throw new Error("ACCESS_UNAVAILABLE");
          }

          if (data.paymentRequiredToday !== false) {
            throw new Error("ACCESS_UNAVAILABLE");
          }

          if (!current) return;
          setCreationAccess(data.mode);

        } else {
          const data = await readStatus("/api/business/check-status");

          if (!data || typeof data.exists !== "boolean") {
            throw new Error("ACCESS_UNAVAILABLE");
          }

          if (data.exists && typeof data.status !== "string") {
            throw new Error("ACCESS_UNAVAILABLE");
          }

          if (!current) return;

          if (
            data.exists &&
            data.status === "pending_billing" &&
            typeof data.name === "string"
          ) {
            setOrgName(data.name);
          }
        }

        if (!current || controller.signal.aborted) return;

        setAccessResult({
          context: accessContext,
          status: "verified",
        });

      } catch {
        if (!current || controller.signal.aborted) return;

        setAccessResult({
          context: accessContext,
          status: "failed",
        });
      }
    })();

    return () => {
      current = false;
      controller.abort();
    };
  }, [
    userId,
    pilotMode,
    pilotCreateMode,
    pilotAuthorizationId,
    createNewMode,
    accessContext,
    accessAttempt,
  ]);

  function retryAccess() {
    setAccessResult(null);
    setAccessAttempt(value => value + 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (
      submitting ||
      submissionRef.current ||
      recoveryBlocked ||
      !userId ||
      !accessVerified ||
      (isPilotSetup && (
        verifiedDuration === null ||
        !verifiedCapacity
      ))
    ) return;

    setErr(null);

    const name = orgName.trim();

    if (name.length < 2 || name.length > 80) {
      setErr({
        kind: "translation",
        key: "businessSetup.invalidName",
      });
      return;
    }

    const controller = new AbortController();

    const submission = {
      context: accessContext,
      controller,
    };

    submissionRef.current = submission;
    setSubmitting(true);

    const isCurrent = () =>
      submissionRef.current === submission &&
      !controller.signal.aborted;

    const showRecoveryError = () => {
      if (!isCurrent()) return;

      setErr({
        kind: "translation",
        key: "businessSetup.workspaceUnavailable",
      });
    };

    const requestOptions: RequestInit = {
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      signal: controller.signal,
    };

    let mutationStarted = false;

    try {
      if (pilotMode) {
        mutationStarted = true;

        const setupRes = await fetch("/api/business/pilot-setup", {
          ...requestOptions,
          method: "PATCH",
          body: JSON.stringify({ name }),
        });

        const setupData = await setupRes.json();

        if (!isCurrent()) return;

        if (!setupRes.ok) {
          setErr({ kind: "api", payload: setupData });
          return;
        }

        setLocation("/business-dashboard");
        return;
      }

      let workspace = workspaceRecoveryRef.current;

      if (workspace?.context !== accessContext) {
        workspace = null;
      }

      if (!workspace) {
        if (creationRequestRef.current?.context !== accessContext) {
          creationRequestRef.current = {
            context: accessContext,
            id: crypto.randomUUID(),
          };
        }

        const creationRequestId = creationRequestRef.current.id;

        mutationStarted = true;

        const createRes = await fetch(
          pilotCreateMode
            ? "/api/business/pilot-organizations"
            : "/api/business/create-org",
          {
            ...requestOptions,
            method: "POST",
            body: JSON.stringify(
              pilotCreateMode
                ? {
                    authorizationId: pilotAuthorizationId,
                    creationRequestId,
                  }
                : {
                    name,
                    creationRequestId,
                    creationIntent: createNewMode
                      ? "create-new"
                      : "initial-setup",
                  }
            ),
          }
        );

        const createData = await createRes.json();

        if (!isCurrent()) return;

        if (!createRes.ok) {
          setErr({ kind: "api", payload: createData });

          if (createRes.status >= 500) {
            setBlockedContext(accessContext);
            showRecoveryError();
          }

          return;
        }

        if (
          !createData ||
          (!pilotCreateMode && createData.paymentRequired !== false) ||
          typeof createData.organizationId !== "string" ||
          !createData.organizationId.trim() ||
          typeof createData.locationId !== "string" ||
          !createData.locationId.trim()
        ) {
          setBlockedContext(accessContext);
          showRecoveryError();
          return;
        }

        workspace = {
          context: accessContext,
          organizationId: createData.organizationId,
          locationId: createData.locationId,
        };

        workspaceRecoveryRef.current = workspace;
        setRecoveryContext(accessContext);
      }

      if (!isCurrent()) return;

      const selectRes = await fetch("/api/business/workspace/select", {
        ...requestOptions,
        method: "POST",
        body: JSON.stringify({
          organizationId: workspace.organizationId,
          locationId: workspace.locationId,
        }),
      });

      if (!isCurrent()) return;

      if (!selectRes.ok) {
        showRecoveryError();
        return;
      }

      noteWorkspaceSelected(user?.id, workspace.organizationId, workspace.locationId);
      workspaceRecoveryRef.current = null;
      setRecoveryContext(null);
      setLocation("/business-dashboard");

    } catch {
      if (!isCurrent()) return;

      if (
        mutationStarted &&
        workspaceRecoveryRef.current?.context !== accessContext
      ) {
        setBlockedContext(accessContext);
      }

      showRecoveryError();

    } finally {
      if (submissionRef.current === submission) {
        submissionRef.current = null;

        if (!controller.signal.aborted) {
          setSubmitting(false);
        }
      }
    }
  }


  return (
    <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">

        <button
          type="button"
          disabled={submitting}
          onClick={() => setLocation(
            createNewMode || pilotCreateMode
              ? "/business-organizations"
              : "/business/start"
          )}
          className="inline-flex items-center gap-2 rounded-xl bg-transparent px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
          data-testid="business-setup-back"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          {t(createNewMode || pilotCreateMode
            ? "businessSetup.backToHub"
            : "businessSetup.backToPilot")}
        </button>

        {/* Header */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-orange-600/20 border border-orange-500/20 mb-4">
            <Building2 className="w-8 h-8 text-orange-400" />
          </div>
          <h1 className="text-white text-2xl font-bold">{t("businessSetup.title")}</h1>
          <p className="text-white/80 text-sm mt-2">
            {user?.email && <span className="text-white/70">{user.email} · </span>}
             {isPilotSetup
               ? t("businessSetup.authorizedDescription")
               : isPermanentComplimentary
                 ? t("businessSetup.permanentDescription")
                 : t("businessSetup.standardDescription")}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">

          {/* Org name */}
          <div>
            <label htmlFor="organization-name" className="text-white/80 text-sm font-semibold block mb-1.5">
              {t("businessSetup.organizationName")}
            </label>
            <input
              className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white text-sm outline-none focus:border-orange-400 placeholder-white/60 transition-colors"
              id="organization-name"
              placeholder={t("businessSetup.namePlaceholder")}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              readOnly={pilotCreateMode}
              disabled={
                !accessVerified ||
                submitting ||
                recoveryPending ||
                recoveryBlocked
              }
              autoFocus
              maxLength={80}
            />
          </div>

          {/* Organization access or authorized pilot capacity */}
          <div>
            <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-2">
               {t(isPilotSetup ? "businessSetup.authorizedPilot" : "businessSetup.standardPilot")}
            </label>
            <div className="space-y-3">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                  <p className="text-sm font-semibold text-emerald-200">
                     {isPilotSetup
                       ? accessVerified && verifiedDuration !== null
                         ? t("businessSetup.duration", { count: verifiedDuration })
                         : t("businessSetup.durationPending")
                       : t("businessSetup.standardPilot")}
                  </p>
                  <p className="mt-1 text-2xl font-bold text-emerald-300">{t("businessSetup.noPaymentToday")}</p>
                  <p className="mt-1 text-xs text-white/80">
                     {t(timingKey)}
                  </p>
                </div>
                {isPilotSetup && accessVerified && verifiedCapacity && pilotSetup && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-4">
                      <p className="text-sm font-semibold leading-relaxed text-orange-200">
                        {t("businessSetup.professionalCapacity", {
                          count: pilotSetup.professionalCapacity,
                        })}
                      </p>
                    </div>
                    <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4">
                      <p className="text-sm font-semibold leading-relaxed text-violet-200">
                        {t("businessSetup.clientCapacity", {
                          count: pilotSetup.clientCapacity,
                        })}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            <p className="text-white/75 text-xs mt-2">
               {isPilotSetup
                 ? t("businessSetup.approvedLimits")
                 : t("businessSetup.commercialContinuation")}
            </p>
          </div>

          <BusinessPilotWindowNotice />
          {/* What's included */}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-white">
              {t("businessSetup.includedTitle")}
            </h2>
            {[
              "dashboardFeature",
              "invitationFeature",
              "partnerFeature",
            ].map((item) => (
              <div key={item} className="flex items-start gap-2">
                <CheckCircle className="w-3.5 h-3.5 text-green-400 mt-0.5 flex-shrink-0" />
                <span className="text-white/80 text-sm leading-relaxed">{t(`businessSetup.${item}`)}</span>
              </div>
            ))}
          </div>

          {accessChecking && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 p-4 text-sm text-white/90"
            >
              <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin" />
              {t("businessSetup.checkingAccess")}
            </div>
          )}

          {accessFailed && (
            <div
              role="alert"
              className="rounded-xl border border-orange-500/40 bg-orange-950/30 p-4 text-sm leading-relaxed text-orange-100"
            >
              <p>
                {t(isPilotSetup
                  ? "businessSetup.pilotUnavailable"
                  : "businessSetup.accessUnavailable")}
              </p>
              <button
                type="button"
                onClick={retryAccess}
                className="mt-3 rounded-lg border border-orange-400/60 px-4 py-2 font-semibold hover:bg-orange-500/20"
              >
                {t("common.tryAgain")}
              </button>
            </div>
          )}

          {errorMessage && (
            <div role="alert" className="bg-red-500/10 border border-red-500/40 rounded-xl px-4 py-3">
              <p className="text-red-200 text-sm leading-relaxed break-words">{errorMessage}</p>
              {errorCode === "MFA_ENROLLMENT_REQUIRED" && (
                <button
                  type="button"
                  onClick={() => setLocation("/more")}
                  className="mt-2 text-sm font-semibold text-orange-300 underline underline-offset-2"
                >
                  {t("businessSetup.openAccountSecurity")}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={
                submitting ||
                !userId ||
                !accessVerified ||
                recoveryBlocked ||
                creationAccess === "loading" ||
                orgName.trim().length < 2 ||
                orgName.trim().length > 80 ||
                (isPilotSetup && (
                  verifiedDuration === null ||
                  !verifiedCapacity
                ))
              }
            className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-base transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
              {submitting ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> {t(pilotMode || recoveryPending
                    ? "businessSetup.completingSetup"
                    : "businessSetup.creatingOrganization")}</>
            ) : (
                <><Users className="w-5 h-5" /> {t(pilotMode || recoveryPending
                    ? "businessSetup.openSuite"
                    : "businessSetup.createOrganization")} <ChevronRight className="w-4 h-4" /></>
            )}
          </button>

          <p className="text-center text-white/75 text-xs">
              {t(isPilotSetup
                ? "businessSetup.authorizedFooter"
                : isPermanentComplimentary
                  ? "businessSetup.permanentFooter"
                  : "businessSetup.standardFooter")}
          </p>
        </form>
      </div>
    </div>
  );
}
